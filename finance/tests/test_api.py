"""Testes de integração da API do Nosso Mês.

Execute:  python tests/test_api.py
"""
from __future__ import annotations

import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from http.cookiejar import CookieJar
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def free_port() -> int:
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


class Client:
    def __init__(self, base: str):
        self.base = base
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def request(self, method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
        body = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(self.base + path, data=body, method=method)
        req.add_header("X-Requested-With", "NossoMes")
        if body is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with self.opener.open(req, timeout=10) as response:
                raw = response.read()
                return response.status, json.loads(raw) if raw else {}
        except urllib.error.HTTPError as error:
            raw = error.read()
            return error.code, json.loads(raw) if raw else {}

    def cookie_header(self) -> str:
        return "; ".join(f"{c.name}={c.value}" for c in self.jar)

    @property
    def ok(self):
        return self

    def register(self, name: str, email: str, invite: str | None = None) -> tuple[int, dict]:
        payload = {"name": name, "email": email, "password": "senha1234"}
        if invite:
            payload["invite_code"] = invite
        else:
            payload["household_name"] = "Casa Teste"
        return self.request("POST", "/api/auth/register", payload)


def wait_server(base: str) -> None:
    for _ in range(100):
        try:
            with urllib.request.urlopen(base + "/api/health", timeout=0.5) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(0.05)
    raise RuntimeError("servidor não iniciou")


def dashboard(client: Client, month: str) -> dict:
    status, data = client.request("GET", f"/api/dashboard?month={month}")
    assert status == 200, (status, data)
    return data


def find_entry(data: dict, description: str) -> dict:
    matches = [e for e in data["expenses"] if e["description"] == description]
    assert matches, f"lançamento não encontrado: {description}"
    return matches[0]


def main() -> int:
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    temp = tempfile.mkdtemp(prefix="nosso-mes-test-")
    db = str(Path(temp) / "test.db")
    env = dict(os.environ, FINANCE_DB=db)
    process = subprocess.Popen(
        [sys.executable, "server.py", "--port", str(port), "--db", db],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.STDOUT,
    )
    try:
        wait_server(base)
        print("✓ servidor iniciado")

        # --- cadastro, convite e isolamento ---------------------------------
        ana = Client(base)
        status, data = ana.register("Ana", "ana@teste.com")
        assert status == 201 and data["household"]["name"] == "Casa Teste", (status, data)
        invite = data["household"]["invite_code"]
        assert len(data["members"]) == 1

        bruno = Client(base)
        status, data = bruno.register("Bruno", "bruno@teste.com", invite)
        assert status == 201 and len(data["members"]) == 2, (status, data)
        assert data["user"]["id"] != ana.request("GET", "/api/me")[1]["user"]["id"]

        carla = Client(base)
        status, data = carla.register("Carla", "carla@teste.com", invite)
        assert status == 409, (status, data)

        outra = Client(base)
        status, data = outra.register("Outra", "outra@teste.com")
        assert status == 201
        assert dashboard(outra, "2026-11")["income_cents"] == 0
        assert dashboard(outra, "2026-11")["expenses"] == []
        print("✓ convite com limite de 2 pessoas e isolamento entre painéis")

        status, _ = Client(base).request("GET", "/api/dashboard?month=2026-11")
        assert status == 401
        print("✓ API protegida sem sessão")

        # --- salários -------------------------------------------------------
        me = ana.request("GET", "/api/me")[1]
        ana_id = me["user"]["id"]
        bruno_id = next(m["id"] for m in me["members"] if m["email"] == "bruno@teste.com")
        status, _ = ana.request("PUT", "/api/salaries", {"user_id": ana_id, "month": "2026-11", "amount_cents": 500000})
        assert status == 200
        status, _ = bruno.request("PUT", "/api/salaries", {"user_id": bruno_id, "month": "2026-11", "amount_cents": 300000})
        assert status == 200
        # edição cruzada permitida no mesmo painel
        status, _ = ana.request("PUT", "/api/salaries", {"user_id": bruno_id, "month": "2026-11", "amount_cents": 320000})
        assert status == 200
        data = dashboard(ana, "2026-11")
        assert data["income_cents"] == 820000, data["income_cents"]
        assert len(data["members"]) == 2
        print("✓ salários por pessoa e renda total")

        # --- gasto fixo com dia 31 -----------------------------------------
        status, created = ana.request(
            "POST",
            "/api/expenses",
            {
                "kind": "fixed",
                "description": "Aluguel",
                "amount_cents": 100000,
                "category": "moradia",
                "payment_method": "debito",
                "day_of_charge": 31,
                "start_month": "2026-01",
            },
        )
        assert status == 201, (status, created)
        fixed_id = created["id"]

        feb = find_entry(dashboard(ana, "2026-02"), "Aluguel")
        assert feb["due_date"] == "2026-02-28", feb
        apr = find_entry(dashboard(ana, "2026-04"), "Aluguel")
        assert apr["due_date"] == "2026-04-30", apr
        print("✓ gasto fixo com dia 31 ajustado ao último dia do mês")

        # marca como realizada e confere preservação do valor
        status, _ = ana.request("PATCH", f"/api/entries/{apr['id']}", {"status": "realizado"})
        assert status == 200
        assert find_entry(dashboard(ana, "2026-04"), "Aluguel")["status"] == "realizado"

        status, _ = ana.request(
            "PATCH",
            f"/api/expenses/{fixed_id}",
            {"amount_cents": 120000, "apply_from": "next"},
        )
        assert status == 200
        assert find_entry(dashboard(ana, "2026-04"), "Aluguel")["amount_cents"] == 100000
        assert find_entry(dashboard(ana, "2026-11"), "Aluguel")["amount_cents"] == 100000
        assert find_entry(dashboard(ana, "2026-12"), "Aluguel")["amount_cents"] == 120000

        # aplica a partir de agora: meses previstos mudam, realizados não
        status, _ = ana.request(
            "PATCH",
            f"/api/expenses/{fixed_id}",
            {"amount_cents": 150000, "apply_from": "now"},
        )
        assert status == 200
        assert find_entry(dashboard(ana, "2026-04"), "Aluguel")["amount_cents"] == 100000
        assert find_entry(dashboard(ana, "2026-11"), "Aluguel")["amount_cents"] == 150000
        assert find_entry(dashboard(ana, "2026-12"), "Aluguel")["amount_cents"] == 150000
        assert find_entry(dashboard(ana, "2026-01"), "Aluguel")["amount_cents"] == 100000
        print("✓ reajuste do gasto fixo preserva realizado e meses anteriores")

        # pular um mês não deve ser recriado pelo ensure
        dec = find_entry(dashboard(ana, "2026-12"), "Aluguel")
        status, _ = ana.request("DELETE", f"/api/entries/{dec['id']}")
        assert status == 200
        assert all(e["description"] != "Aluguel" for e in dashboard(ana, "2026-12")["expenses"])
        print("✓ pular mês de gasto fixo")

        # --- gasto único e parcelamento ------------------------------------
        status, created = ana.request(
            "POST",
            "/api/expenses",
            {
                "kind": "single",
                "description": "Compra teste",
                "amount_cents": 10000,
                "category": "roupas",
                "payment_method": "credito",
                "due_date": "2026-09-10",
                "installments_count": 3,
                "paid_installments": 1,
            },
        )
        assert status == 201, (status, created)
        inst_id = created["id"]
        total_seen = 0
        all_amounts = []
        for month, expected in (("2026-09", 3333), ("2026-10", 3333), ("2026-11", 3334)):
            entry = find_entry(dashboard(ana, month), "Compra teste")
            assert entry["amount_cents"] == expected, (month, entry)
            assert entry["installment_index"] in (1, 2, 3)
            assert entry["installment_total"] == 3
            all_amounts.append(entry["amount_cents"])
            total_seen += entry["amount_cents"]
            if month == "2026-09":
                assert entry["status"] == "realizado"
            else:
                assert entry["status"] == "previsto"
        assert total_seen == 10000 and sum(all_amounts) == 10000
        print("✓ parcelamento com ajuste da última parcela e primeira paga")

        status, data = ana.request(
            "PATCH", f"/api/expenses/{inst_id}", {"installments_count": 4}
        )
        assert status == 409, (status, data)
        print("✓ bloqueio de alteração estrutural após parcela paga")

        # categoria e comparativo
        status, cats = ana.request("GET", "/api/categories?month=2026-11")
        assert status == 200
        total_cats = sum(c["total_cents"] for c in cats["categories"])
        assert total_cats == cats["total_cents"]
        assert cats["total_cents"] == dashboard(ana, "2026-11")["total_expenses_cents"]

        status, ov = ana.request("GET", "/api/overview?end=2026-11&count=12")
        assert status == 200 and len(ov["months"]) == 12
        assert ov["months"][-1]["month"] == "2026-11"
        print("✓ visões por categoria e por mês")

        # --- tempo real -----------------------------------------------------
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        conn.request(
            "GET",
            "/api/events",
            headers={"Cookie": bruno.cookie_header(), "Accept": "text/event-stream"},
        )
        response = conn.getresponse()
        assert response.status == 200
        ready = b""
        for _ in range(6):
            line = response.fp.readline()
            ready += line
            if b"event: ready" in ready:
                break
        assert b"event: ready" in ready, ready
        # Bruno recebe a alteração feita por Ana
        status, _ = ana.request(
            "PUT", "/api/salaries", {"user_id": ana_id, "month": "2026-11", "amount_cents": 510000}
        )
        assert status == 200
        deadline = time.time() + 8
        found = False
        while time.time() < deadline:
            line = response.fp.readline()
            if not line:
                break
            if b"update" in line:
                found = True
                break
        conn.close()
        assert found, "evento SSE não recebido"
        print("✓ sincronização em tempo real por SSE")

        # --- isolamento de escrita -----------------------------------------
        ana_fixed_list = dashboard(ana, "2026-11")["expenses"]
        assert ana_fixed_list
        status, _ = outra.request(
            "PATCH", f"/api/entries/{ana_fixed_list[0]['id']}", {"status": "realizado"}
        )
        assert status == 404
        print("✓ conta de outro painel não altera lançamentos")

        print("\nTodos os testes passaram.")
        return 0
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()


if __name__ == "__main__":
    sys.exit(main())
