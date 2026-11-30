"""Consultas de painel, salários, categorias e comparativo mensal."""
from __future__ import annotations

import sqlite3

from .core import (
    CATEGORY_MAP,
    ApiError,
    current_month,
    month_add,
    month_label,
    months_between,
    parse_cents,
    parse_int,
    valid_month,
)
from .expenses_repo import ensure_month


def _entry_dict(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "template_id": row["template_id"],
        "month": row["month"],
        "due_date": row["due_date"],
        "amount_cents": row["amount_cents"],
        "status": row["status"],
        "installment_index": row["installment_index"],
        "installment_total": row["installment_total"],
        "kind": row["kind"],
        "description": row["description"],
        "category": row["category"],
        "category_label": CATEGORY_MAP.get(row["category"], "Outros"),
        "payment_method": row["payment_method"],
    }


def _entries_for_month(conn: sqlite3.Connection, household_id: int, month: str) -> list[dict]:
    rows = conn.execute(
        """SELECT e.id, e.template_id, e.month, e.due_date, e.amount_cents, e.status,
                  e.installment_index, e.installment_total, t.kind, t.description,
                  t.category, t.payment_method
           FROM expense_entries e
           JOIN expense_templates t ON t.id = e.template_id
           WHERE e.household_id = ? AND e.month = ?
           ORDER BY e.due_date ASC, e.id ASC""",
        (household_id, month),
    ).fetchall()
    return [_entry_dict(r) for r in rows]


def _members_with_salary(conn: sqlite3.Connection, household_id: int, month: str) -> list[dict]:
    rows = conn.execute(
        """SELECT u.id, u.name, u.accent, COALESCE(s.amount_cents, 0) AS salary_cents
           FROM users u
           LEFT JOIN salaries s ON s.user_id = u.id AND s.month = ?
           WHERE u.household_id = ?
           ORDER BY u.id""",
        (month, household_id),
    ).fetchall()
    return [
        {
            "user_id": r["id"],
            "name": r["name"],
            "accent": r["accent"],
            "salary_cents": r["salary_cents"],
        }
        for r in rows
    ]


def dashboard(conn: sqlite3.Connection, household_id: int, month: str) -> dict:
    month = valid_month(month)
    ensure_month(conn, household_id, month)
    members = _members_with_salary(conn, household_id, month)
    entries = _entries_for_month(conn, household_id, month)

    income = sum(m["salary_cents"] for m in members)
    total = sum(e["amount_cents"] for e in entries)
    realized = sum(e["amount_cents"] for e in entries if e["status"] == "realizado")
    forecast = sum(e["amount_cents"] for e in entries if e["status"] == "previsto")

    return {
        "month": month,
        "month_label": month_label(month),
        "members": members,
        "income_cents": income,
        "total_expenses_cents": total,
        "realized_cents": realized,
        "forecast_cents": forecast,
        "free_cents": income - total,
        "expense_count": len(entries),
        "realized_count": sum(1 for e in entries if e["status"] == "realizado"),
        "forecast_count": sum(1 for e in entries if e["status"] == "previsto"),
        "expenses": entries,
    }


def set_salary(
    conn: sqlite3.Connection, household_id: int, actor_id: int, data: dict
) -> dict:
    month = valid_month(data.get("month"))
    amount = parse_cents(data.get("amount_cents"), "salário", allow_zero=True)
    user_id = parse_int(data.get("user_id"), "a pessoa", 1, 10**9)
    member = conn.execute(
        "SELECT id FROM users WHERE id = ? AND household_id = ?", (user_id, household_id)
    ).fetchone()
    if not member:
        raise ApiError(404, "Pessoa não encontrada neste painel.", "member_not_found")

    with conn:
        conn.execute(
            """INSERT INTO salaries (household_id, user_id, month, amount_cents, updated_by, updated_at)
               VALUES (?, ?, ?, ?, ?, datetime('now'))
               ON CONFLICT(user_id, month) DO UPDATE SET
                 amount_cents = excluded.amount_cents,
                 updated_by = excluded.updated_by,
                 updated_at = excluded.updated_at""",
            (household_id, user_id, month, amount, actor_id),
        )
    return {"ok": True, "month": month, "user_id": user_id, "amount_cents": amount}


def category_summary(conn: sqlite3.Connection, household_id: int, month: str) -> dict:
    month = valid_month(month)
    ensure_month(conn, household_id, month)
    rows = conn.execute(
        """SELECT t.category, SUM(e.amount_cents) AS total, COUNT(*) AS count,
                  SUM(CASE WHEN e.status = 'realizado' THEN e.amount_cents ELSE 0 END) AS realized
           FROM expense_entries e
           JOIN expense_templates t ON t.id = e.template_id
           WHERE e.household_id = ? AND e.month = ?
           GROUP BY t.category
           ORDER BY total DESC""",
        (household_id, month),
    ).fetchall()
    grand = sum(r["total"] for r in rows)
    return {
        "month": month,
        "month_label": month_label(month),
        "total_cents": grand,
        "categories": [
            {
                "category": r["category"],
                "label": CATEGORY_MAP.get(r["category"], "Outros"),
                "total_cents": r["total"],
                "realized_cents": r["realized"],
                "count": r["count"],
                "percent": round((r["total"] / grand) * 100, 1) if grand else 0,
            }
            for r in rows
        ],
    }


def overview(conn: sqlite3.Connection, household_id: int, end: str | None, count: int = 12) -> dict:
    end = valid_month(end or current_month())
    count = parse_int(count, "a quantidade de meses", 1, 24)
    start = month_add(end, -(count - 1))
    months = months_between(start, end)
    for month in months:
        ensure_month(conn, household_id, month)

    expense_rows = conn.execute(
        """SELECT month, SUM(amount_cents) AS total,
                  SUM(CASE WHEN status = 'realizado' THEN amount_cents ELSE 0 END) AS realized
           FROM expense_entries
           WHERE household_id = ? AND month BETWEEN ? AND ?
           GROUP BY month""",
        (household_id, start, end),
    ).fetchall()
    salary_rows = conn.execute(
        """SELECT month, SUM(amount_cents) AS total FROM salaries
           WHERE household_id = ? AND month BETWEEN ? AND ?
           GROUP BY month""",
        (household_id, start, end),
    ).fetchall()
    expense_map = {r["month"]: r for r in expense_rows}
    salary_map = {r["month"]: r["total"] for r in salary_rows}

    result = []
    for month in months:
        spent = int(expense_map[month]["total"]) if month in expense_map else 0
        realized = int(expense_map[month]["realized"]) if month in expense_map else 0
        income = int(salary_map.get(month, 0))
        result.append(
            {
                "month": month,
                "label": month_label(month),
                "income_cents": income,
                "expenses_cents": spent,
                "realized_cents": realized,
                "free_cents": income - spent,
            }
        )

    total_spent = sum(m["expenses_cents"] for m in result)
    total_income = sum(m["income_cents"] for m in result)
    return {
        "start": start,
        "end": end,
        "count": count,
        "months": result,
        "total_income_cents": total_income,
        "total_expenses_cents": total_spent,
        "average_expenses_cents": round(total_spent / count) if count else 0,
    }


def household_version(conn: sqlite3.Connection, household_id: int) -> int:
    row = conn.execute("SELECT version FROM households WHERE id = ?", (household_id,)).fetchone()
    return int(row["version"]) if row else 0


def bump_version(conn: sqlite3.Connection, household_id: int) -> int:
    with conn:
        conn.execute("UPDATE households SET version = version + 1 WHERE id = ?", (household_id,))
        row = conn.execute(
            "SELECT version FROM households WHERE id = ?", (household_id,)
        ).fetchone()
    return int(row["version"]) if row else 0
