"""Regras de despesas: gastos fixos, únicos e compras parceladas."""
from __future__ import annotations

import sqlite3

from .core import (
    CATEGORY_KEYS,
    CATEGORY_MAP,
    MAX_INSTALLMENTS,
    ApiError,
    clean_text,
    current_month,
    date_in_month,
    month_add,
    month_index,
    month_of_date,
    months_between,
    now_iso,
    parse_cents,
    parse_int,
    today_brt,
    valid_date,
    valid_month,
)

PAYMENT_METHODS = {"credito", "debito"}


def _category(value: object) -> str:
    if not isinstance(value, str) or value not in CATEGORY_KEYS:
        raise ApiError(400, "Escolha uma categoria válida.", "invalid_category")
    return value


def _payment(value: object) -> str:
    if not isinstance(value, str) or value not in PAYMENT_METHODS:
        raise ApiError(400, "Escolha a forma de pagamento.", "invalid_payment")
    return value


def _template(conn: sqlite3.Connection, household_id: int, template_id: int) -> sqlite3.Row:
    row = conn.execute(
        "SELECT * FROM expense_templates WHERE id = ? AND household_id = ?",
        (template_id, household_id),
    ).fetchone()
    if not row:
        raise ApiError(404, "Despesa não encontrada.", "expense_not_found")
    return row


def template_detail(conn: sqlite3.Connection, household_id: int, template_id: int) -> dict:
    template = _template(conn, household_id, template_id)
    entries = conn.execute(
        """SELECT id, month, due_date, amount_cents, status, installment_index, installment_total
           FROM expense_entries WHERE template_id = ? ORDER BY due_date, id""",
        (template_id,),
    ).fetchall()
    realized = sum(1 for entry in entries if entry["status"] == "realizado")
    result = dict(template)
    result["category_label"] = CATEGORY_MAP.get(template["category"], "Outros")
    result["entries"] = [dict(entry) for entry in entries]
    result["realized_count"] = realized
    result["can_restructure"] = realized == 0
    result.pop("household_id", None)
    result.pop("created_by", None)
    return result


def _insert_entry(
    conn: sqlite3.Connection,
    household_id: int,
    template_id: int,
    month: str,
    due_date: str,
    amount_cents: int,
    status: str,
    installment_index: int = 0,
    installment_total: int = 1,
) -> None:
    stamp = now_iso()
    conn.execute(
        """INSERT OR IGNORE INTO expense_entries
           (household_id, template_id, month, due_date, amount_cents, status,
            installment_index, installment_total, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            household_id, template_id, month, due_date, amount_cents, status,
            installment_index, installment_total, stamp, stamp,
        ),
    )


def ensure_month(conn: sqlite3.Connection, household_id: int, month: str) -> None:
    """Materializa as ocorrências dos gastos fixos do mês, se faltarem."""
    templates = conn.execute(
        """SELECT * FROM expense_templates
           WHERE household_id = ? AND kind = 'fixed' AND active = 1
             AND start_month <= ?
           ORDER BY id""",
        (household_id, month),
    ).fetchall()
    created = False
    for template in templates:
        if conn.execute(
            "SELECT 1 FROM skipped_entries WHERE template_id = ? AND month = ?",
            (template["id"], month),
        ).fetchone():
            continue
        exists = conn.execute(
            "SELECT 1 FROM expense_entries WHERE template_id = ? AND month = ?",
            (template["id"], month),
        ).fetchone()
        if exists:
            continue
        day = int(template["day_of_charge"] or 1)
        _insert_entry(
            conn,
            household_id,
            int(template["id"]),
            month,
            date_in_month(month, day),
            int(template["current_amount_cents"] or 0),
            "previsto",
        )
        created = True
    if created:
        conn.commit()


def _split_installments(total_cents: int, count: int) -> list[int]:
    base = total_cents // count
    amounts = [base] * (count - 1)
    amounts.append(total_cents - sum(amounts))
    return amounts


def _installment_date(first_due_date: str, offset: int) -> tuple[str, str]:
    first_day = int(first_due_date[8:10])
    month = month_add(first_due_date[:7], offset)
    return month, date_in_month(month, first_day)


def create_expense(conn: sqlite3.Connection, household_id: int, user_id: int, data: dict) -> int:
    kind = data.get("kind")
    if kind not in ("fixed", "single"):
        raise ApiError(400, "Escolha entre gasto fixo e gasto único.", "invalid_kind")

    description = clean_text(data.get("description"), "descrição", 120, 2)
    category = _category(data.get("category"))
    payment = _payment(data.get("payment_method"))
    stamp = now_iso()

    if kind == "fixed":
        amount = parse_cents(data.get("amount_cents"))
        day = parse_int(data.get("day_of_charge"), "o dia de cobrança", 1, 31)
        start_month = valid_month(data.get("start_month") or current_month())
        if month_index(start_month) > month_index(current_month()) + 24:
            raise ApiError(400, "O início pode ser no máximo 24 meses à frente.", "invalid_start")

        with conn:
            cur = conn.execute(
                """INSERT INTO expense_templates
                   (household_id, kind, description, category, payment_method, created_by,
                    created_at, updated_at, active, day_of_charge, start_month,
                    current_amount_cents, installments_count, paid_installments)
                   VALUES (?, 'fixed', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1, 0)""",
                (household_id, description, category, payment, user_id, stamp, stamp,
                 day, start_month, amount),
            )
            template_id = int(cur.lastrowid)
            last_generated = max(start_month, current_month())
            end_month = month_add(last_generated, 12)
            for month in months_between(start_month, end_month):
                _insert_entry(
                    conn, household_id, template_id, month,
                    date_in_month(month, day), amount, "previsto",
                )
        return template_id

    # Gasto único (com ou sem parcelas)
    total = parse_cents(data.get("amount_cents"))
    due_date = valid_date(data.get("due_date") or data.get("first_due_date"), "data")
    count = parse_int(data.get("installments_count") or 1, "a quantidade de parcelas", 1, MAX_INSTALLMENTS)
    paid = parse_int(data.get("paid_installments") or 0, "as parcelas pagas", 0, count)
    if count == 1 and paid > 0:
        paid = 1

    amounts = _split_installments(total, count)
    with conn:
        cur = conn.execute(
            """INSERT INTO expense_templates
               (household_id, kind, description, category, payment_method, created_by,
                created_at, updated_at, active, total_amount_cents, installments_count,
                first_due_date, paid_installments)
               VALUES (?, 'single', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)""",
            (household_id, description, category, payment, user_id, stamp, stamp,
             total, count, due_date, paid),
        )
        template_id = int(cur.lastrowid)
        for offset in range(count):
            month, charge_date = _installment_date(due_date, offset)
            status = "realizado" if offset < paid else "previsto"
            _insert_entry(
                conn,
                household_id,
                template_id,
                month,
                charge_date,
                amounts[offset],
                status,
                0 if count == 1 else offset + 1,
                1 if count == 1 else count,
            )
    return template_id


def update_expense(
    conn: sqlite3.Connection, household_id: int, template_id: int, data: dict
) -> dict:
    template = _template(conn, household_id, template_id)
    stamp = now_iso()
    fields: list[str] = []
    values: list[object] = []

    if "description" in data:
        fields.append("description = ?")
        values.append(clean_text(data.get("description"), "descrição", 120, 2))
    if "category" in data:
        fields.append("category = ?")
        values.append(_category(data.get("category")))
    if "payment_method" in data:
        fields.append("payment_method = ?")
        values.append(_payment(data.get("payment_method")))

    if template["kind"] == "fixed":
        day = template["day_of_charge"]
        if "day_of_charge" in data:
            day = parse_int(data.get("day_of_charge"), "o dia de cobrança", 1, 31)
            fields.append("day_of_charge = ?")
            values.append(day)
        amount = template["current_amount_cents"]
        apply_from = data.get("apply_from", "now")
        if apply_from not in ("now", "next"):
            raise ApiError(400, "Escolha quando aplicar o novo valor.", "invalid_apply_from")
        if "amount_cents" in data:
            amount = parse_cents(data.get("amount_cents"))
            fields.append("current_amount_cents = ?")
            values.append(amount)
        fields.append("updated_at = ?")
        values.append(stamp)

        now_month = current_month()
        with conn:
            conn.execute(
                f"UPDATE expense_templates SET {', '.join(fields)} WHERE id = ?",
                (*values, template_id),
            )
            if "amount_cents" in data:
                effective = now_month if apply_from == "now" else month_add(now_month, 1)
                conn.execute(
                    """UPDATE expense_entries SET amount_cents = ?, updated_at = ?
                       WHERE template_id = ? AND month >= ? AND status = 'previsto'""",
                    (amount, stamp, template_id, effective),
                )
            if "day_of_charge" in data:
                for entry in conn.execute(
                    """SELECT id, month FROM expense_entries
                       WHERE template_id = ? AND month >= ? AND status = 'previsto'""",
                    (template_id, now_month),
                ).fetchall():
                    conn.execute(
                        "UPDATE expense_entries SET due_date = ?, updated_at = ? WHERE id = ?",
                        (date_in_month(entry["month"], int(day)), stamp, entry["id"]),
                    )
        return {"ok": True, "template_id": template_id}

    # Gasto único
    count = int(template["installments_count"])
    if count == 1:
        fields.append("updated_at = ?")
        values.append(stamp)
        new_amount = None
        if "amount_cents" in data:
            new_amount = parse_cents(data.get("amount_cents"))
            fields.append("total_amount_cents = ?")
            values.append(new_amount)
        new_due = None
        if "due_date" in data:
            new_due = valid_date(data.get("due_date"), "data")
            fields.append("first_due_date = ?")
            values.append(new_due)
        with conn:
            conn.execute(
                f"UPDATE expense_templates SET {', '.join(fields)} WHERE id = ?",
                (*values, template_id),
            )
            entry = conn.execute(
                "SELECT id FROM expense_entries WHERE template_id = ?", (template_id,)
            ).fetchone()
            if entry:
                if new_amount is not None:
                    conn.execute(
                        "UPDATE expense_entries SET amount_cents = ?, updated_at = ? WHERE id = ?",
                        (new_amount, stamp, entry["id"]),
                    )
                if new_due is not None:
                    conn.execute(
                        """UPDATE expense_entries
                           SET due_date = ?, month = ?, updated_at = ? WHERE id = ?""",
                        (new_due, month_of_date(new_due), stamp, entry["id"]),
                    )
        return {"ok": True, "template_id": template_id}

    # Compra parcelada
    realized = conn.execute(
        "SELECT COUNT(*) AS n FROM expense_entries WHERE template_id = ? AND status = 'realizado'",
        (template_id,),
    ).fetchone()["n"]

    new_total = int(template["total_amount_cents"])
    new_count = count
    new_first = template["first_due_date"]
    structural = False
    if "amount_cents" in data:
        value = parse_cents(data.get("amount_cents"))
        structural = structural or value != new_total
        new_total = value
    if "installments_count" in data:
        value = parse_int(data.get("installments_count"), "a quantidade de parcelas", 1, MAX_INSTALLMENTS)
        structural = structural or value != count
        new_count = value
    if "first_due_date" in data:
        value = valid_date(data.get("first_due_date"), "data da primeira parcela")
        structural = structural or value != new_first
        new_first = value
    if "due_date" in data:
        value = valid_date(data.get("due_date"), "data da primeira parcela")
        structural = structural or value != new_first
        new_first = value

    if structural and realized > 0:
        raise ApiError(
            409,
            "Não é possível alterar valor, parcelas ou data depois de registrar parcelas pagas.",
            "installments_locked",
        )

    new_paid = None
    if "paid_installments" in data:
        new_paid = parse_int(data.get("paid_installments"), "as parcelas pagas", 0, new_count)
        fields.append("paid_installments = ?")
        values.append(new_paid)

    fields.append("updated_at = ?")
    values.append(stamp)

    with conn:
        conn.execute(
            f"UPDATE expense_templates SET {', '.join(fields)} WHERE id = ?",
            (*values, template_id),
        )
        if structural:
            conn.execute("DELETE FROM expense_entries WHERE template_id = ?", (template_id,))
            amounts = _split_installments(new_total, new_count)
            for offset in range(new_count):
                month, charge_date = _installment_date(new_first, offset)
                status = "realizado" if new_paid is not None and offset < new_paid else "previsto"
                _insert_entry(
                    conn, household_id, template_id, month, charge_date,
                    amounts[offset], status,
                    0 if new_count == 1 else offset + 1,
                    1 if new_count == 1 else new_count,
                )
            conn.execute(
                "UPDATE expense_templates SET paid_installments = ?, installments_count = ?, "
                "total_amount_cents = ?, first_due_date = ? WHERE id = ?",
                (new_paid or 0, new_count, new_total, new_first, template_id),
            )
        elif new_paid is not None:
            conn.execute(
                """UPDATE expense_entries SET status = 'realizado', updated_at = ?
                   WHERE template_id = ? AND installment_index BETWEEN 1 AND ?""",
                (stamp, template_id, new_paid),
            )
            conn.execute(
                """UPDATE expense_entries SET status = 'previsto', updated_at = ?
                   WHERE template_id = ? AND installment_index > ?""",
                (stamp, template_id, new_paid),
            )
    return {"ok": True, "template_id": template_id}


def delete_expense(
    conn: sqlite3.Connection, household_id: int, template_id: int, mode: str = "end"
) -> dict:
    template = _template(conn, household_id, template_id)
    if mode not in ("end", "all"):
        raise ApiError(400, "Modo de exclusão inválido.", "invalid_mode")

    with conn:
        if mode == "all":
            conn.execute("DELETE FROM expense_templates WHERE id = ?", (template_id,))
        else:
            conn.execute(
                "UPDATE expense_templates SET active = 0, updated_at = ? WHERE id = ?",
                (now_iso(), template_id),
            )
            conn.execute(
                """DELETE FROM expense_entries
                   WHERE template_id = ? AND month >= ? AND status = 'previsto'""",
                (template_id, current_month()),
            )
    return {"ok": True, "kind": template["kind"]}


def set_entry_status(
    conn: sqlite3.Connection, household_id: int, entry_id: int, status: str
) -> dict:
    if status not in ("previsto", "realizado"):
        raise ApiError(400, "Status inválido.", "invalid_status")
    entry = conn.execute(
        """SELECT e.*, t.installments_count FROM expense_entries e
           JOIN expense_templates t ON t.id = e.template_id
           WHERE e.id = ? AND e.household_id = ?""",
        (entry_id, household_id),
    ).fetchone()
    if not entry:
        raise ApiError(404, "Lançamento não encontrado.", "entry_not_found")

    with conn:
        conn.execute(
            "UPDATE expense_entries SET status = ?, updated_at = ? WHERE id = ?",
            (status, now_iso(), entry_id),
        )
        if int(entry["installments_count"]) > 1:
            paid = conn.execute(
                """SELECT COUNT(*) AS n FROM expense_entries
                   WHERE template_id = ? AND status = 'realizado'""",
                (entry["template_id"],),
            ).fetchone()["n"]
            conn.execute(
                "UPDATE expense_templates SET paid_installments = ? WHERE id = ?",
                (paid, entry["template_id"]),
            )
    return {"ok": True, "status": status}


def skip_entry(conn: sqlite3.Connection, household_id: int, entry_id: int) -> dict:
    entry = conn.execute(
        """SELECT e.*, t.kind FROM expense_entries e
           JOIN expense_templates t ON t.id = e.template_id
           WHERE e.id = ? AND e.household_id = ?""",
        (entry_id, household_id),
    ).fetchone()
    if not entry:
        raise ApiError(404, "Lançamento não encontrado.", "entry_not_found")
    if entry["kind"] != "fixed":
        raise ApiError(400, "Só é possível pular meses de gastos fixos.", "not_fixed")
    if entry["status"] == "realizado":
        raise ApiError(409, "Um lançamento realizado não pode ser pulado.", "already_realized")
    with conn:
        conn.execute("DELETE FROM expense_entries WHERE id = ?", (entry_id,))
        conn.execute(
            "INSERT OR IGNORE INTO skipped_entries (template_id, month) VALUES (?, ?)",
            (entry["template_id"], entry["month"]),
        )
    return {"ok": True}
