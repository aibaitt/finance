"""Servidor HTTP do Nosso Mês (biblioteca padrão, sem dependências)."""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import socket
import sys
import threading
import time
import traceback
from collections import defaultdict
from datetime import datetime
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import auth_repo
from .core import ApiError, current_month, valid_month
from .database import connect, db_path, init_db
from .expenses_repo import (
    create_expense,
    delete_expense,
    ensure_month,
    set_entry_status,
    skip_entry,
    template_detail,
    update_expense,
)
from .reports_repo import (
    bump_version,
    category_summary,
    dashboard,
    household_version,
    overview,
    set_salary,
)

ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT / "static"
COOKIE_NAME = "nm_session"
SESSION_SECONDS = 30 * 24 * 60 * 60
MAX_BODY = 128 * 1024


class SyncHub:
    """Publica mudanças por painel para as conexões SSE."""

    def __init__(self) -> None:
        self.condition = threading.Condition()
        self.state: dict[int, dict] = {}

    def publish(self, household_id: int, version: int, actor_id: int, actor_name: str, action: str) -> None:
        with self.condition:
            self.state[household_id] = {
                "version": version,
                "actor_id": actor_id,
                "actor_name": actor_name,
                "action": action,
                "at": datetime.now().isoformat(timespec="seconds"),
            }
            self.condition.notify_all()

    def latest(self, household_id: int) -> dict | None:
        with self.condition:
            return self.state.get(household_id)

    def wait(self, household_id: int, last_version: int, timeout: float = 20.0) -> dict | None:
        with self.condition:
            event = self.state.get(household_id)
            if event and event["version"] > last_version:
                return event
            self.condition.wait(timeout)
            event = self.state.get(household_id)
            if event and event["version"] > last_version:
                return event
            return None


HUB = SyncHub()

_attempts: dict[str, list[float]] = defaultdict(list)
_attempts_lock = threading.Lock()


def _rate_limited(key: str) -> bool:
    now = time.time()
    with _attempts_lock:
        recent = [t for t in _attempts[key] if now - t < 600]
        _attempts[key] = recent
        return len(recent) >= 10


def _rate_fail(key: str) -> None:
    with _attempts_lock:
        _attempts[key].append(time.time())


def _rate_clear(key: str) -> None:
    with _attempts_lock:
        _attempts.pop(key, None)


def _lan_ip() -> str | None:
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except OSError:
        return None


class Handler(BaseHTTPRequestHandler):
    server_version = "NossoMes/1.0"
    protocol_version = "HTTP/1.1"

    # ------------------------------------------------------------------ infra
    def handle_one_request(self) -> None:
        try:
            super().handle_one_request()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            self.close_connection = True

    def log_message(self, fmt: str, *args) -> None:
        message = fmt % args
        if "/api/events" in message:
            return
        print(f"  {self.address_string()}  {message}")

    def _send_headers(self, status: int, content_type: str, content_length: int | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if content_length is not None:
            self.send_header("Content-Length", str(content_length))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
            "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        )
        self.send_header("Cache-Control", "no-store")

    def _json(self, status: int, payload: dict, cookies: list[str] | None = None) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_headers(status, "application/json; charset=utf-8", len(body))
        for cookie in cookies or []:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def _error(self, error: ApiError) -> None:
        self._json(error.status, {"error": error.message, "code": error.code, **error.extra})

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ApiError(413, "Requisição muito grande.", "body_too_large")
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError(400, "Dados inválidos.", "invalid_json") from None
        if not isinstance(data, dict):
            raise ApiError(400, "Dados inválidos.", "invalid_json")
        return data

    def _token(self) -> str | None:
        raw = self.headers.get("Cookie")
        if not raw:
            return None
        cookie = SimpleCookie()
        try:
            cookie.load(raw)
        except Exception:
            return None
        morsel = cookie.get(COOKIE_NAME)
        return morsel.value if morsel else None

    def _secure_cookie(self) -> bool:
        if os.environ.get("COOKIE_SECURE") == "1":
            return True
        return (self.headers.get("X-Forwarded-Proto") or "").lower() == "https"

    def _session_cookie(self, token: str) -> str:
        value = (
            f"{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; "
            f"Max-Age={SESSION_SECONDS}"
        )
        if self._secure_cookie():
            value += "; Secure"
        return value

    @staticmethod
    def _expired_cookie() -> str:
        return f"{COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"

    def _check_mutation_guard(self) -> None:
        if self.headers.get("X-Requested-With") != "NossoMes":
            raise ApiError(403, "Requisição não autorizada.", "csrf")
        origin = self.headers.get("Origin")
        if origin:
            parsed = urlparse(origin)
            if parsed.netloc and parsed.netloc.lower() != (self.headers.get("Host") or "").lower():
                raise ApiError(403, "Origem não autorizada.", "csrf")

    def _require_user(self, conn) -> dict:
        user = auth_repo.user_from_token(conn, self._token())
        if not user:
            raise ApiError(401, "Sua sessão expirou. Entre novamente.", "unauthorized")
        return user

    def _notify(self, conn, user: dict, action: str) -> int:
        version = bump_version(conn, user["household_id"])
        HUB.publish(user["household_id"], version, user["id"], user["name"], action)
        return version

    # ------------------------------------------------------------------ roteamento
    def do_GET(self) -> None:
        self._handle("GET")

    def do_POST(self) -> None:
        self._handle("POST")

    def do_PUT(self) -> None:
        self._handle("PUT")

    def do_PATCH(self) -> None:
        self._handle("PATCH")

    def do_DELETE(self) -> None:
        self._handle("DELETE")

    def do_HEAD(self) -> None:
        self._handle("HEAD")

    def _handle(self, method: str) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parse_qs(parsed.query)
        try:
            if path.startswith("/api/"):
                self._dispatch_api(method, path, query)
            elif method in ("GET", "HEAD"):
                self._serve_static(path, head=(method == "HEAD"))
            else:
                raise ApiError(405, "Método não permitido.", "method_not_allowed")
        except ApiError as error:
            try:
                self._error(error)
            except (BrokenPipeError, ConnectionResetError):
                pass
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            traceback.print_exc()
            try:
                self._json(500, {"error": "Algo deu errado. Tente novamente.", "code": "server_error"})
            except (BrokenPipeError, ConnectionResetError):
                pass

    def _dispatch_api(self, method: str, path: str, query: dict) -> None:
        def one(name: str, default: str | None = None) -> str | None:
            values = query.get(name)
            return values[0] if values else default

        # Público
        if method == "GET" and path == "/api/health":
            self._json(200, {"ok": True})
            return
        if method == "GET" and path == "/api/meta":
            conn = connect()
            try:
                self._json(
                    200,
                    {
                        "app": "Nosso Mês",
                        "demo_available": auth_repo.demo_available(conn),
                        "current_month": current_month(),
                    },
                )
            finally:
                conn.close()
            return
        if method == "GET" and path == "/api/invite":
            conn = connect()
            try:
                self._json(200, auth_repo.invite_info(conn, one("code") or ""))
            finally:
                conn.close()
            return
        if method == "POST" and path == "/api/auth/register":
            self._check_mutation_guard()
            data = self._read_json()
            conn = connect()
            try:
                token, _ = auth_repo.register(conn, data)
                user = auth_repo.user_from_token(conn, token)
                payload = auth_repo.me_payload(conn, user)
                payload["onboarding"] = "created" if not data.get("invite_code") else "joined"
                if data.get("invite_code"):
                    version = bump_version(conn, user["household_id"])
                    HUB.publish(user["household_id"], version, user["id"], user["name"], "entrou no painel")
                self._json(201, payload, [self._session_cookie(token)])
            finally:
                conn.close()
            return
        if method == "POST" and path == "/api/auth/login":
            self._check_mutation_guard()
            data = self._read_json()
            email = str(data.get("email") or "").strip().lower()
            client = self.client_address[0]
            rate_key = f"{client}:{email}"
            if _rate_limited(rate_key):
                raise ApiError(429, "Muitas tentativas. Aguarde alguns minutos.", "rate_limited")
            conn = connect()
            try:
                try:
                    token, _ = auth_repo.login(conn, data)
                except ApiError:
                    _rate_fail(rate_key)
                    raise
                _rate_clear(rate_key)
                user = auth_repo.user_from_token(conn, token)
                self._json(200, auth_repo.me_payload(conn, user), [self._session_cookie(token)])
            finally:
                conn.close()
            return
        if method == "POST" and path == "/api/auth/logout":
            self._check_mutation_guard()
            conn = connect()
            try:
                auth_repo.logout(conn, self._token())
                self._json(200, {"ok": True}, [self._expired_cookie()])
            finally:
                conn.close()
            return

        # Autenticado
        conn = connect()
        try:
            user = self._require_user(conn)
            household_id = user["household_id"]

            if method == "GET" and path == "/api/me":
                self._json(200, auth_repo.me_payload(conn, user))
                return
            if method == "PATCH" and path == "/api/me":
                self._check_mutation_guard()
                data = self._read_json()
                self._json(200, auth_repo.update_profile(conn, user, data))
                self._notify(conn, user, "atualizou o perfil")
                return
            if method == "GET" and path == "/api/dashboard":
                month = one("month") or current_month()
                self._json(200, dashboard(conn, household_id, month))
                return
            if method == "GET" and path == "/api/categories":
                month = one("month") or current_month()
                self._json(200, category_summary(conn, household_id, month))
                return
            if method == "GET" and path == "/api/overview":
                count_raw = one("count") or "12"
                try:
                    count = int(count_raw)
                except ValueError:
                    raise ApiError(400, "Quantidade de meses inválida.", "invalid_count") from None
                self._json(200, overview(conn, household_id, one("end"), count))
                return
            if method == "PUT" and path == "/api/salaries":
                self._check_mutation_guard()
                data = self._read_json()
                result = set_salary(conn, household_id, user["id"], data)
                self._notify(conn, user, "atualizou um salário")
                self._json(200, result)
                return
            if method == "POST" and path == "/api/expenses":
                self._check_mutation_guard()
                data = self._read_json()
                template_id = create_expense(conn, household_id, user["id"], data)
                self._notify(conn, user, "cadastrou uma despesa")
                self._json(201, {"ok": True, "id": template_id})
                return
            if method == "PATCH" and path == "/api/entries-status":
                raise ApiError(404, "Rota não encontrada.", "not_found")

            match = re.fullmatch(r"/api/expenses/(\d+)", path)
            if match:
                template_id = int(match.group(1))
                if method == "GET":
                    self._json(200, template_detail(conn, household_id, template_id))
                    return
                if method == "PATCH":
                    self._check_mutation_guard()
                    data = self._read_json()
                    result = update_expense(conn, household_id, template_id, data)
                    self._notify(conn, user, "editou uma despesa")
                    self._json(200, result)
                    return
                if method == "DELETE":
                    self._check_mutation_guard()
                    mode = one("mode") or "end"
                    result = delete_expense(conn, household_id, template_id, mode)
                    action = "excluiu uma despesa" if mode == "all" else "encerrou uma recorrência"
                    self._notify(conn, user, action)
                    self._json(200, result)
                    return

            match = re.fullmatch(r"/api/entries/(\d+)", path)
            if match:
                entry_id = int(match.group(1))
                if method == "PATCH":
                    self._check_mutation_guard()
                    data = self._read_json()
                    result = set_entry_status(conn, household_id, entry_id, data.get("status"))
                    self._notify(conn, user, "atualizou um lançamento")
                    self._json(200, result)
                    return
                if method == "DELETE":
                    self._check_mutation_guard()
                    result = skip_entry(conn, household_id, entry_id)
                    self._notify(conn, user, "pulou um mês de um gasto fixo")
                    self._json(200, result)
                    return

            if method == "GET" and path == "/api/events":
                self._sse(conn, user)
                return

            raise ApiError(404, "Rota não encontrada.", "not_found")
        finally:
            conn.close()

    # ------------------------------------------------------------------ SSE
    def _sse(self, conn, user: dict) -> None:
        household_id = user["household_id"]
        base = household_version(conn, household_id)
        latest = HUB.latest(household_id)
        last_version = max(base, latest["version"] if latest else 0)
        conn.close()

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        self.close_connection = True
        self.wfile.write(b"retry: 3000\n\n")
        ready = json.dumps({"version": last_version, "user_id": user["id"]}, ensure_ascii=False)
        self.wfile.write(f"event: ready\ndata: {ready}\n\n".encode("utf-8"))
        self.wfile.flush()
        try:
            while True:
                event = HUB.wait(household_id, last_version, timeout=18)
                if event is None:
                    self.wfile.write(b": ping\n\n")
                else:
                    last_version = event["version"]
                    payload = json.dumps(event, ensure_ascii=False)
                    self.wfile.write(f"event: update\ndata: {payload}\n\n".encode("utf-8"))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return

    # ------------------------------------------------------------------ estáticos
    def _serve_static(self, path: str, head: bool = False) -> None:
        if path in ("", "/"):
            path = "/index.html"
        if path == "/manifest.webmanifest":
            file_path = STATIC_DIR / "manifest.webmanifest"
        else:
            relative = path.lstrip("/")
            file_path = (STATIC_DIR / relative).resolve()
            try:
                file_path.relative_to(STATIC_DIR.resolve())
            except ValueError:
                raise ApiError(404, "Arquivo não encontrado.", "not_found") from None
        if not file_path.is_file():
            raise ApiError(404, "Página não encontrada.", "not_found")

        content_type = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
        if file_path.suffix == ".js":
            content_type = "text/javascript; charset=utf-8"
        elif file_path.suffix in (".css",):
            content_type = "text/css; charset=utf-8"
        elif file_path.suffix == ".svg":
            content_type = "image/svg+xml"
        elif file_path.suffix == ".webmanifest":
            content_type = "application/manifest+json"
        elif file_path.suffix in (".html",):
            content_type = "text/html; charset=utf-8"
        elif file_path.suffix == ".woff2":
            content_type = "font/woff2"

        data = file_path.read_bytes()
        self._send_headers(200, content_type, len(data))
        if file_path.suffix == ".woff2":
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if not head:
            self.wfile.write(data)


class AppServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Nosso Mês — painel financeiro a dois")
    parser.add_argument("--host", default="127.0.0.1", help="Endereço de escuta (padrão: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Porta (padrão: 8765)")
    parser.add_argument("--db", help="Caminho do banco SQLite")
    args = parser.parse_args(argv)

    if args.db:
        os.environ["FINANCE_DB"] = args.db
    init_db()

    server = AppServer((args.host, args.port), Handler)
    print()
    print("  NOSSO MÊS  ·  painel financeiro a dois")
    print(f"  Banco: {db_path()}")
    print(f"  Local: http://127.0.0.1:{args.port}")
    if args.host in ("0.0.0.0", "::"):
        ip = _lan_ip()
        if ip:
            print(f"  Rede:  http://{ip}:{args.port}  (mesma rede Wi-Fi)")
    print("  Ctrl+C para encerrar")
    print()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Até mais!\n")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
