from datetime import datetime, timezone

from help_rules import (
    OPEN_STATUSES,
    STATUSES,
    admin_view,
    audit_row,
    can_send,
    is_uuid,
    note_view,
    public_view,
    sender_label,
    validate_new_message,
    validate_note,
    validate_reply,
    validate_status,
)

LIST_LIMIT_READER = 50
LIST_LIMIT_ADMIN = 100


def _now():
    return datetime.now(timezone.utc).isoformat()


def log_audit(client, actor, action, target_id, details=None):
    try:
        entry = audit_row(actor.get("user_id"), actor.get("email", ""), action, target_id, details)
        client.table("admin_audit_log").insert(entry).execute()
        return True
    except Exception as exc:
        print(f"AUDIT LOG FAILED for {action} on {target_id}: {exc}")
        return False


def _load_message(client, message_id):
    if not is_uuid(message_id):
        return None
    try:
        rows = client.table("help_messages").select("*").eq("id", message_id).limit(1).execute().data
    except Exception:
        return None
    return rows[0] if rows else None


# ---- reader side -------------------------------------------------------------

def create_message(client, user_id, username, email, subject, body):
    if not user_id:
        return 401, "Please log in again."
    clean, errors = validate_new_message(subject, body)
    if errors:
        return 422, errors
    try:
        open_rows = (
            client.table("help_messages")
            .select("id")
            .eq("user_id", user_id)
            .in_("status", list(OPEN_STATUSES))
            .execute()
            .data
        )
    except Exception:
        return 500, "We couldn't send your message. Please try again."
    problem = can_send(len(open_rows or []))
    if problem:
        return 429, problem
    row = {
        "user_id": user_id,
        "sender_label": sender_label(username, email),
        "subject": clean["subject"],
        "body": clean["body"],
        "status": "open",
    }
    try:
        saved = client.table("help_messages").insert(row).execute().data
    except Exception:
        return 500, "We couldn't send your message. Please try again."
    return None, public_view(saved[0])


def list_mine(client, user_id):
    if not user_id:
        return 401, "Please log in again."
    try:
        rows = (
            client.table("help_messages")
            .select("*")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(LIST_LIMIT_READER)
            .execute()
            .data
        )
    except Exception:
        return 500, "We couldn't load your messages."
    return None, [public_view(r) for r in rows or []]


# ---- admin side --------------------------------------------------------------

def admin_list(client, status=None):
    if status is not None and status not in STATUSES:
        return 422, "Choose a valid status."
    try:
        query = client.table("help_messages").select("*")
        if status:
            query = query.eq("status", status)
        rows = query.order("created_at", desc=True).limit(LIST_LIMIT_ADMIN).execute().data
    except Exception:
        return 500, "We couldn't load messages."
    return None, [admin_view(r) for r in rows or []]


def admin_get(client, message_id):
    row = _load_message(client, message_id)
    if row is None:
        return 404, "Message not found."
    try:
        notes = (
            client.table("help_message_notes")
            .select("*")
            .eq("message_id", message_id)
            .order("created_at")
            .execute()
            .data
        )
    except Exception:
        return 500, "We couldn't load the notes."
    return None, {"message": admin_view(row), "notes": [note_view(n) for n in notes or []]}


def reply(client, admin, message_id, text):
    row = _load_message(client, message_id)
    if row is None:
        return 404, "Message not found."
    clean, problem = validate_reply(text)
    if problem:
        return 422, problem
    now = _now()
    changes = {
        "admin_reply": clean,
        "status": "answered",
        "replied_by": admin["user_id"],
        "replied_at": now,
        "updated_at": now,
    }
    try:
        saved = client.table("help_messages").update(changes).eq("id", message_id).execute().data
    except Exception:
        return 500, "We couldn't save the reply."
    log_audit(client, admin, "help.reply", message_id,
              {"from": row.get("status"), "to": "answered", "reply_chars": len(clean)})
    return None, admin_view(saved[0] if saved else {**row, **changes})


def set_status(client, admin, message_id, new_status):
    row = _load_message(client, message_id)
    if row is None:
        return 404, "Message not found."
    problem = validate_status(new_status, row.get("status"))
    if problem:
        return 422, problem
    changes = {"status": new_status, "updated_at": _now()}
    try:
        saved = client.table("help_messages").update(changes).eq("id", message_id).execute().data
    except Exception:
        return 500, "We couldn't change the status."
    log_audit(client, admin, "help.status", message_id, {"from": row.get("status"), "to": new_status})
    return None, admin_view(saved[0] if saved else {**row, **changes})


def add_note(client, admin, message_id, text):
    row = _load_message(client, message_id)
    if row is None:
        return 404, "Message not found."
    clean, problem = validate_note(text)
    if problem:
        return 422, problem
    entry = {
        "message_id": message_id,
        "author_id": admin["user_id"],
        "author_label": admin.get("email", ""),
        "body": clean,
    }
    try:
        saved = client.table("help_message_notes").insert(entry).execute().data
    except Exception:
        return 500, "We couldn't save the note."
    log_audit(client, admin, "help.note", message_id, {"note_chars": len(clean)})
    return None, note_view(saved[0])