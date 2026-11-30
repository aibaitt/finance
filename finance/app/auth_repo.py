"""Autenticação, sessões, convites e membros do painel."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone

from .core import (
    ACCENTS,
    CATEGORIES,
    MAX_MEMBERS,
    ApiError,
    clean_text,
    hash_password,
    hash_token,
    new_invite_code,
    new_session_token,
    normalize_email,
    now_iso,
    safe_equal,
    validate_password,
    verify_password,
)

SESSION_DAYS = 30


def _create_session(conn: sqlite3.Connection, user_id: int) -> str:
    token, token_hash = new_session_token()
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).isoformat(timespec="seconds")
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
        (token_hash, user_id, now_iso(), expires),
    )
    return token


def _household_by_code(conn: sqlite3.Connection, code: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT * FROM households WHERE invite_code = ? COLLATE NOCASE", (code,)
    ).fetchone()


def invite_info(conn: sqlite3.Connection, code: str) -> dict:
    code = (code or "").strip().upper()
    hh = _household_by_code(conn, code) if code else None
    if not hh:
        raise ApiError(404, "Convite não encontrado. Confira o código.", "invite_not_found")
    count = conn.execute(
        "SELECT COUNT(*) AS n FROM users WHERE household_id = ?", (hh["id"],)
    ).fetchone()["n"]
    return {
        "household_name": hh["name"],
        "member_count": count,
        "full": count >= MAX_MEMBERS,
    }


def register(conn: sqlite3.Connection, data: dict) -> tuple[str, int]:
    name = clean_text(data.get("name"), "nome", 60, 2)
    email = normalize_email(data.get("email"))
    password = validate_password(data.get("password"))
    invite_code = str(data.get("invite_code") or "").strip().upper()
    desired_household = str(data.get("household_name") or "").strip()
    password_hash = hash_password(password)

    existing = conn.execute("SELECT id FROM users WHERE email = ? COLLATE NOCASE", (email,)).fetchone()
    if existing:
        raise ApiError(409, "Já existe um acesso com este e-mail. Faça login.", "email_taken")

    with conn:
        if invite_code:
            hh = _household_by_code(conn, invite_code)
            if not hh:
                raise ApiError(404, "Convite não encontrado. Confira o código.", "invite_not_found")
            members = conn.execute(
                "SELECT id FROM users WHERE household_id = ? ORDER BY id", (hh["id"],)
            ).fetchall()
            if len(members) >= MAX_MEMBERS:
                raise ApiError(409, "Este painel já tem duas pessoas. Peça um novo convite.", "household_full")
            household_id = hh["id"]
            member_count = len(members)
        else:
            household_name = clean_text(desired_household, "nome do painel", 60, 2) if desired_household else "Nosso painel"
            for _ in range(8):
                code = new_invite_code()
                if not conn.execute("SELECT 1 FROM households WHERE invite_code = ?", (code,)).fetchone():
                    break
            else:
                raise ApiError(500, "Não foi possível gerar o convite. Tente novamente.", "invite_error")
            cur = conn.execute(
                "INSERT INTO households (name, invite_code, created_at) VALUES (?, ?, ?)",
                (household_name, code, now_iso()),
            )
            household_id = int(cur.lastrowid)
            member_count = 0

        accent = ACCENTS[member_count % len(ACCENTS)]
        cur = conn.execute(
            """INSERT INTO users (household_id, name, email, password_hash, accent, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (household_id, name, email, password_hash, accent, now_iso()),
        )
        user_id = int(cur.lastrowid)
        token = _create_session(conn, user_id)
    return token, user_id


def login(conn: sqlite3.Connection, data: dict) -> tuple[str, int]:
    email = normalize_email(data.get("email"))
    password = data.get("password")
    if not isinstance(password, str) or not password:
        raise ApiError(401, "E-mail ou senha incorretos.", "invalid_credentials")

    row = conn.execute(
        "SELECT id, password_hash FROM users WHERE email = ? COLLATE NOCASE", (email,)
    ).fetchone()
    if not row or not verify_password(password, row["password_hash"]):
        raise ApiError(401, "E-mail ou senha incorretos.", "invalid_credentials")

    with conn:
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_iso(),))
        token = _create_session(conn, int(row["id"]))
    return token, int(row["id"])


def logout(conn: sqlite3.Connection, token: str | None) -> None:
    if not token:
        return
    with conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(token),))


def user_from_token(conn: sqlite3.Connection, token: str | None) -> dict | None:
    if not token:
        return None
    row = conn.execute(
        """SELECT s.expires_at, u.id, u.household_id, u.name, u.email, u.accent,
                  h.name AS household_name, h.invite_code, h.version
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           JOIN households h ON h.id = u.household_id
           WHERE s.token_hash = ?""",
        (hash_token(token),),
    ).fetchone()
    if not row:
        return None
    try:
        expires = datetime.fromisoformat(row["expires_at"])
    except ValueError:
        return None
    if expires <= datetime.now(timezone.utc):
        return None
    return dict(row)


def me_payload(conn: sqlite3.Connection, user: dict) -> dict:
    members = conn.execute(
        """SELECT id, name, email, accent FROM users
           WHERE household_id = ? ORDER BY id""",
        (user["household_id"],),
    ).fetchall()
    return {
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "accent": user["accent"],
        },
        "household": {
            "id": user["household_id"],
            "name": user["household_name"],
            "invite_code": user["invite_code"],
        },
        "members": [
            {
                "id": m["id"],
                "name": m["name"],
                "email": m["email"],
                "accent": m["accent"],
                "is_self": m["id"] == user["id"],
            }
            for m in members
        ],
        "categories": CATEGORIES,
        "max_members": MAX_MEMBERS,
    }


def update_profile(conn: sqlite3.Connection, user: dict, data: dict) -> dict:
    name = clean_text(data.get("name"), "nome", 60, 2)
    with conn:
        conn.execute("UPDATE users SET name = ? WHERE id = ?", (name, user["id"]))
    user["name"] = name
    return me_payload(conn, user)


def demo_available(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        """SELECT COUNT(*) AS n FROM users
           WHERE email IN ('ana@demo.com', 'bruno@demo.com')"""
    ).fetchone()
    return bool(row and row["n"] >= 2)


def check_invite_code(code: str) -> bool:
    return bool(code) and all(ch in "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" for ch in code.upper())
