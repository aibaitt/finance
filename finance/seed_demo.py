"""Cria um painel de demonstração com Ana e Bruno.

Uso:
    python seed_demo.py            # cria se ainda não existir
    python seed_demo.py --reset    # apaga e recria o painel demo
"""
from __future__ import annotations

import argparse
import sys
from datetime import timedelta

from app.core import current_month, hash_password, month_add, now_iso, today_brt
from app.database import connect, init_db
from app.expenses_repo import create_expense

DEMO_EMAILS = ("ana@demo.com", "bruno@demo.com")
DEMO_PASSWORD = "demo1234"


def seed(reset: bool = False) -> None:
    init_db()
    conn = connect()
    try:
        existing = conn.execute(
            "SELECT household_id FROM users WHERE email = ?", (DEMO_EMAILS[0],)
        ).fetchone()
        if existing:
            if not reset:
                print("Painel demo já existe. Use --reset para recriar.")
                print(f"  ana@demo.com / {DEMO_PASSWORD}")
                print(f"  bruno@demo.com / {DEMO_PASSWORD}")
                return
            conn.execute("DELETE FROM households WHERE id = ?", (existing["household_id"],))
            conn.commit()

        with conn:
            cur = conn.execute(
                "INSERT INTO households (name, invite_code, created_at) VALUES (?, ?, ?)",
                ("Casa da Ana & Bruno", "DEMO2026", now_iso()),
            )
            household_id = int(cur.lastrowid)
            password_hash = hash_password(DEMO_PASSWORD)
            ana = int(
                conn.execute(
                    """INSERT INTO users (household_id, name, email, password_hash, accent, created_at)
                       VALUES (?, 'Ana', ?, ?, 'fern', ?)""",
                    (household_id, DEMO_EMAILS[0], password_hash, now_iso()),
                ).lastrowid
            )
            bruno = int(
                conn.execute(
                    """INSERT INTO users (household_id, name, email, password_hash, accent, created_at)
                       VALUES (?, 'Bruno', ?, ?, 'clay', ?)""",
                    (household_id, DEMO_EMAILS[1], password_hash, now_iso()),
                ).lastrowid
            )

        this_month = current_month()
        today = today_brt()

        # Salários dos últimos 7 meses
        with conn:
            for offset in range(-6, 1):
                month = month_add(this_month, offset)
                ana_salary = 745000 + (offset % 3) * 15000
                bruno_salary = 612000 + (offset % 2) * 22000
                if offset == 0:
                    ana_salary, bruno_salary = 760000, 634000
                for user_id, amount in ((ana, ana_salary), (bruno, bruno_salary)):
                    conn.execute(
                        """INSERT INTO salaries
                           (household_id, user_id, month, amount_cents, updated_by, updated_at)
                           VALUES (?, ?, ?, ?, ?, ?)
                           ON CONFLICT(user_id, month) DO UPDATE SET amount_cents = excluded.amount_cents""",
                        (household_id, user_id, month, amount, ana, now_iso()),
                    )

        # Gastos fixos — começam há 8 meses
        start = month_add(this_month, -8)
        fixed = [
            ("Aluguel", 235000, "moradia", "debito", 5),
            ("Internet fibra", 12990, "internet", "debito", 12),
            ("Plano do celular", 6990, "telefone", "debito", 15),
            ("Streaming de séries", 3990, "streaming", "credito", 20),
            ("Conta de água", 9850, "moradia", "debito", 28),
        ]
        for description, amount, category, payment, day in fixed:
            create_expense(
                conn,
                household_id,
                ana,
                {
                    "kind": "fixed",
                    "description": description,
                    "amount_cents": amount,
                    "category": category,
                    "payment_method": payment,
                    "day_of_charge": day,
                    "start_month": start,
                },
            )

        # Compras e gastos únicos dos últimos meses
        for offset in range(-6, 0):
            month = month_add(this_month, offset)
            day = f"{month}-08"
            create_expense(
                conn, household_id, ana,
                {
                    "kind": "single", "description": "Mercado do mês",
                    "amount_cents": 62000 + abs(offset) * 4300,
                    "category": "mercado", "payment_method": "debito", "due_date": day,
                },
            )
            create_expense(
                conn, household_id, bruno,
                {
                    "kind": "single", "description": "Delivery de sexta",
                    "amount_cents": 7600 + abs(offset) * 900,
                    "category": "delivery", "payment_method": "credito",
                    "due_date": f"{month}-19",
                },
            )
            if offset % 2 == 0:
                create_expense(
                    conn, household_id, bruno,
                    {
                        "kind": "single", "description": "Cinema e lanches",
                        "amount_cents": 14500, "category": "lazer",
                        "payment_method": "debito", "due_date": f"{month}-24",
                    },
                )

        # Gasto único do mês atual
        create_expense(
            conn, household_id, ana,
            {
                "kind": "single", "description": "Mercado da semana",
                "amount_cents": 68435, "category": "mercado",
                "payment_method": "debito", "due_date": f"{this_month}-08",
            },
        )
        create_expense(
            conn, household_id, bruno,
            {
                "kind": "single", "description": "Jantar de quinta",
                "amount_cents": 12890, "category": "delivery",
                "payment_method": "credito", "due_date": f"{this_month}-14",
            },
        )
        create_expense(
            conn, household_id, ana,
            {
                "kind": "single", "description": "Tênis novo",
                "amount_cents": 42990, "category": "roupas",
                "payment_method": "credito", "due_date": f"{this_month}-28",
            },
        )
        create_expense(
            conn, household_id, bruno,
            {
                "kind": "single", "description": "Presente da mãe",
                "amount_cents": 18000, "category": "outros",
                "payment_method": "debito", "due_date": f"{this_month}-30",
            },
        )

        # Notebook em 10x, começou há 3 meses com 2 parcelas pagas
        create_expense(
            conn, household_id, ana,
            {
                "kind": "single", "description": "Notebook novo",
                "amount_cents": 389900, "category": "outros",
                "payment_method": "credito",
                "due_date": f"{month_add(this_month, -3)}-10",
                "installments_count": 10, "paid_installments": 2,
            },
        )
        # Roupas em 3x, começou no mês passado com 1 parcela paga
        create_expense(
            conn, household_id, bruno,
            {
                "kind": "single", "description": "Casaco de inverno",
                "amount_cents": 29990, "category": "roupas",
                "payment_method": "credito",
                "due_date": f"{month_add(this_month, -1)}-22",
                "installments_count": 3, "paid_installments": 1,
            },
        )

        # Realiza os lançamentos passados; no mês atual, deixa os mais recentes previstos.
        cutoff = (today - timedelta(days=4)).isoformat()
        with conn:
            conn.execute(
                """UPDATE expense_entries SET status = 'realizado'
                   WHERE household_id = ? AND month < ?""",
                (household_id, this_month),
            )
            conn.execute(
                """UPDATE expense_entries SET status = 'realizado'
                   WHERE household_id = ? AND month = ? AND due_date <= ?""",
                (household_id, this_month, cutoff),
            )
            conn.execute(
                """UPDATE expense_templates SET paid_installments = (
                       SELECT COUNT(*) FROM expense_entries e
                       WHERE e.template_id = expense_templates.id AND e.status = 'realizado'
                   )
                   WHERE household_id = ? AND installments_count > 1""",
                (household_id,),
            )
        print("Painel demo pronto!")
        print(f"  Ana:   ana@demo.com / {DEMO_PASSWORD}")
        print(f"  Bruno: bruno@demo.com / {DEMO_PASSWORD}")
    finally:
        conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true")
    args = parser.parse_args()
    try:
        seed(reset=args.reset)
    except Exception as exc:
        print(f"Erro ao criar demonstração: {exc}", file=sys.stderr)
        raise
