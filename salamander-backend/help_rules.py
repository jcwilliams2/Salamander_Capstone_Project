import re

STATUSES = ("open", "in_progress", "answered", "closed")
OPEN_STATUSES = ("open", "in_progress")   # these count against the reader's limit

SUBJECT_MAX = 100
BODY_MAX = 2000
REPLY_MAX = 4000
NOTE_MAX = 2000
LABEL_MAX = 100
MAX_OPEN_PER_USER = 5

AUDIT_ACTIONS = ("help.reply", "help.status", "help.note")

PUBLIC_FIELDS = ("id", "subject", "body", "status", "admin_reply", "replied_at", "created_at")
ADMIN_FIELDS = PUBLIC_FIELDS + ("sender_label", "updated_at")
NOTE_FIELDS = ("id", "author_label", "body", "created_at")

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def clean_text(value):
    if not isinstance(value, str):
        return ""
    return _CONTROL.sub("", value).replace("\r\n", "\n").replace("\r", "\n").strip()


def clean_line(value):
    return " ".join(clean_text(value).split())


def is_uuid(value):
    return isinstance(value, str) and bool(_UUID.match(value))


def validate_new_message(subject, body):
    clean = {"subject": clean_line(subject), "body": clean_text(body)}
    errors = {}
    if not clean["subject"]:
        errors["subject"] = "Please add a short subject."
    elif len(clean["subject"]) > SUBJECT_MAX:
        errors["subject"] = f"Keep the subject under {SUBJECT_MAX} characters."
    if not clean["body"]:
        errors["body"] = "Please write your message."
    elif len(clean["body"]) > BODY_MAX:
        errors["body"] = f"Keep your message under {BODY_MAX} characters."
    return clean, errors


def _validate_long_text(value, empty_message, limit):
    text = clean_text(value)
    if not text:
        return "", empty_message
    if len(text) > limit:
        return "", f"Keep this under {limit} characters."
    return text, None


def validate_reply(value):
    return _validate_long_text(value, "Write a reply before sending.", REPLY_MAX)


def validate_note(value):
    return _validate_long_text(value, "Write a note before saving.", NOTE_MAX)


def validate_status(new, current=None):
    if new not in STATUSES:
        return "Choose a valid status."
    if new == current:
        return "The message already has that status."
    return None


def can_send(open_count):
    if open_count >= MAX_OPEN_PER_USER:
        return (
            f"You already have {MAX_OPEN_PER_USER} open messages. "
            "Please wait for a reply before sending another."
        )
    return None


def sender_label(username, email):
    label = clean_line(username) or clean_line(email)
    return label[:LABEL_MAX]


def _pick(row, fields):
    row = row or {}
    return {k: row.get(k) for k in fields}


def public_view(row):
    return _pick(row, PUBLIC_FIELDS)


def admin_view(row):
    return _pick(row, ADMIN_FIELDS)


def note_view(row):
    return _pick(row, NOTE_FIELDS)


def audit_row(actor_id, actor_label, action, target_id, details=None):
    if action not in AUDIT_ACTIONS:
        raise ValueError(f"Unknown audit action: {action}")
    return {
        "actor_id": actor_id,
        "actor_label": clean_line(actor_label)[:LABEL_MAX],
        "action": action,
        "target_type": "help_message",
        "target_id": str(target_id),
        "details": details or {},
    }