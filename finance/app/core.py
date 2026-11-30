"""Constantes, validações e utilidades compartilhadas."""
from __future__ import annotations

import base64
import calendar
import hashlib
import hmac
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Any

BRT = timezone(timedelta(hours=-3))

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
DATE_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

CATEGORIES: list[dict[str, str]] = [
    {"key": "mercado", "label": "Mercado"},
    {"key": "roupas", "label": "Roupas"},
    {"key": "streaming", "label": "Streaming"},
    {"key": "delivery", "label": "Delivery de Comida"},
    {"key": "telefone", "label": "Operadora de Telefone"},
    {"key": "internet", "label": "Operadora de Internet"},
    {"key": "moradia", "label": "Moradia"},
    {"key": "transporte", "label": "Transporte"},
    {"key": "saude", "label": "Saúde"},
    {"key": "educacao", "label": "Educação"},
    {"key": "lazer", "label": "Lazer"},
    {"key": "outros", "label": "Outros"},
]
CATEGORY_MAP = {c["key"]: c["label"] for c in CATEGORIES}
CATEGORY_KEYS = set(CATEGORY_MAP)

ACCENTS = ["fern", "clay", "ocean", "plum"]
MAX_MEMBERS = 2
MAX_CENTS = 10_000_000_00  # R$ 10.000.000,00
MAX_INSTALLMENTS = 60


class ApiError(Exception):
    """Erro de API com mensagem amigável em português."""

    def __init__(self, status: int, message: str, code: str = "error", **extra: Any):
        super().__init__(message)
        self.status = status
        self.message = message
        self.code = code
        self.extra = extra


def today_brt() -> date:
    return datetime.now(BRT).date()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def current_month() -> str:
    return today_brt().strftime("%Y-%m")


def valid_month(value: Any) -> str:
    if not isinstance(value, str) or not MONTH_RE.match(value):
        raise ApiError(400, "Informe um mês válido.", "invalid_month")
    year = int(value[:4])
    if year < 2000 or year > 2100:
        raise ApiError(400, "O mês precisa estar entre 2000 e 2100.", "invalid_month")
    return value


def valid_date(value: Any, field: str = "data") -> str:
    if not isinstance(value, str) or not DATE_RE.match(value):
        raise ApiError(400, f"Informe uma {field} válida.", "invalid_date")
    try:
        date.fromisoformat(value)
    except ValueError:
        raise ApiError(400, f"Informe uma {field} válida.", "invalid_date") from None
    return value


def month_add(month: str, delta: int) -> str:
    year, mon = int(month[:4]), int(month[5:7])
    index = year * 12 + (mon - 1) + delta
    new_year, new_mon = divmod(index, 12)
    return f"{new_year:04d}-{new_mon + 1:02d}"


def month_index(month: str) -> int:
    return int(month[:4]) * 12 + int(month[5:7]) - 1


def months_between(start: str, end: str) -> list[str]:
    if month_index(start) > month_index(end):
        return []
    return [month_add(start, i) for i in range(month_index(end) - month_index(start) + 1)]


def date_in_month(month: str, day: int) -> str:
    year, mon = int(month[:4]), int(month[5:7])
    last = calendar.monthrange(year, mon)[1]
    chosen = min(max(int(day), 1), last)
    return f"{year:04d}-{mon:02d}-{chosen:02d}"


def month_of_date(value: str) -> str:
    return value[:7]


def month_label(month: str) -> str:
    names = [
        "janeiro", "fevereiro", "março", "abril", "maio", "junho",
        "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
    ]
    return f"{names[int(month[5:7]) - 1]} de {month[:4]}"


def clean_text(value: Any, field: str, max_len: int = 120, min_len: int = 1) -> str:
    if not isinstance(value, str):
        raise ApiError(400, f"Preencha o campo {field}.", "invalid_field")
    text = re.sub(r"\s+", " ", value).strip()
    if len(text) < min_len:
        raise ApiError(400, f"Preencha o campo {field}.", "invalid_field")
    if len(text) > max_len:
        raise ApiError(400, f"O campo {field} pode ter até {max_len} caracteres.", "invalid_field")
    return text


def parse_cents(value: Any, field: str = "valor", allow_zero: bool = False) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(400, f"Informe um {field} válido.", "invalid_amount")
    minimum = 0 if allow_zero else 1
    if value < minimum or value > MAX_CENTS:
        raise ApiError(400, f"Informe um {field} válido.", "invalid_amount")
    return value


def parse_int(value: Any, field: str, minimum: int, maximum: int) -> int:
    if isinstance(value, bool):
        raise ApiError(400, f"Informe {field} válido.", "invalid_field")
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ApiError(400, f"Informe {field} válido.", "invalid_field") from None
    if number < minimum or number > maximum:
        raise ApiError(400, f"Informe {field} entre {minimum} e {maximum}.", "invalid_field")
    return number


def normalize_email(value: Any) -> str:
    if not isinstance(value, str):
        raise ApiError(400, "Informe um e-mail válido.", "invalid_email")
    email = value.strip().lower()
    if len(email) > 254 or not EMAIL_RE.match(email):
        raise ApiError(400, "Informe um e-mail válido.", "invalid_email")
    return email


def validate_password(value: Any) -> str:
    if not isinstance(value, str):
        raise ApiError(400, "Informe uma senha.", "invalid_password")
    if len(value) < 8:
        raise ApiError(400, "A senha precisa ter pelo menos 8 caracteres.", "invalid_password")
    if len(value) > 200:
        raise ApiError(400, "Senha muito longa.", "invalid_password")
    return value


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return "scrypt$16384$8$1${}${}".format(
        base64.b64encode(salt).decode("ascii"), base64.b64encode(digest).decode("ascii")
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt_b64, digest_b64 = stored.split("$", 5)
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
        actual = hashlib.scrypt(
            password.encode("utf-8"), salt=salt, n=int(n), r=int(r), p=int(p), dklen=len(expected)
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def new_session_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_invite_code() -> str:
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(8))


def safe_equal(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
