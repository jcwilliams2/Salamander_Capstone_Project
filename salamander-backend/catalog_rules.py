import re

TITLE_MAX = 300
AUTHOR_MAX = 300
DESCRIPTION_MIN = 50
DESCRIPTION_MAX = 10000
TAGS_MAX = 12
TAG_MAX = 40
COVER_MAX = 500
PAGES_MAX = 10000
PAGE_SIZE_DEFAULT = 25
PAGE_SIZE_MAX = 50
QUERY_MAX = 100

EDITABLE = ("title", "author", "description", "genre_tags", "cover_url", "page_count")
EMBED_FIELDS = ("title", "description")
AUDIT_ACTIONS = ("catalog.edit",)

LIST_COLUMNS = "id, title, author, isbn, cover_url, genre_tags"
DETAIL_FIELDS = ("id", "title", "author", "isbn", "genre_tags", "description", "cover_url", 
                    "page_count", "source_tier", "created_at")
LIST_FIELDS = ("id", "title", "author", "isbn", "cover_url", "genre_tags")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
_SEARCH_STRIP = re.compile(r'[,()%_\\*"]')

def is_uuid(value):
    return isinstance(value, str) and bool(UUID_RE.match(value))

def clean_text(value):
    value = str(value).replace("\r\n", "\n").replace("\r", "\n")
    return "".join(c for c in value if c == "\n" or c == "\t" or ord(c) >= 32).strip()

def clean_line(value):
    return " ".join(clean_text(value).split())

def _tags(value):
    if not isinstance(value, list):
        return None, "Tags must be a list."
    out = []
    for raw in value:
        if not isinstance(raw, str):
            return None, "Each tag must be text."
        tag = clean_line(raw).casefold()
        if not tag:
            continue
        if len(tag) > TAG_MAX:
            return None, f"Each tag must be {TAG_MAX} characters or fewer."
        if tag not in out:
            out.append(tag)
    if len(out) > TAGS_MAX:
        return None, f"Use {TAGS_MAX} tags or fewer."
    return out, None

def _cover(value):
    if value is None:
        return None, None
    if not isinstance(value, str):
        return None, "The cover link must be text."
    url = value.strip()
    if not url:
        return None, None
    if len(url) > COVER_MAX:
        return None, f"The cover link must be {COVER_MAX} characters or fewer."
    if not url.startswith("https://") or " " in url:
        return None, "The cover link must start with https:// and have no spaces."
    return url, None

def _pages(value):
    if value is None or value == "":
        return None, None
    if isinstance(value, bool) or not isinstance(value, int):
        return None, "Pages must be a whole number."
    if not 1 <= value <= PAGES_MAX:
        return None, f"Pages must be between 1 and {PAGES_MAX}."
    return value, None

def validate_changes(payload):
    if not isinstance(payload, dict) or not payload:
        return {}, {"_": "Send at least one field to change."}
    clean, errors = {}, {}
    for key, value in payload.items():
        if key not in EDITABLE:
            errors[key] = "This field can't be edited."
            continue
        if key in ("title", "author"):
            limit = TITLE_MAX if key == "title" else AUTHOR_MAX
            if not isinstance(value, str):
                errors[key] = f"The {key} must be text."
                continue
            text = clean_line(value)
            if not text:
                errors[key] = f"The {key} can't be empty."
            elif len(text) > limit:
                errors[key] = f"The {key} must be {limit} characters or fewer."
            else:
                clean[key] = text
        elif key == "description":
            if not isinstance(value, str):
                errors[key] = "The description must be text."
                continue
            text = clean_text(value)
            text = re.sub(r"[ \t]+", " ", text)
            if len(text) < DESCRIPTION_MIN:
                errors[key] = f"The description needs at least {DESCRIPTION_MIN} characters."
            elif len(text) > DESCRIPTION_MAX:
                errors[key] = f"The description must be {DESCRIPTION_MAX} characters or fewer."
            else:
                clean[key] = text
        elif key == "genre_tags":
            tags, problem = _tags(value)
            if problem:
                errors[key] = problem
            else:
                clean[key] = tags
        elif key == "cover_url":
            url, problem = _cover(value)
            if problem:
                errors[key] = problem
            else:
                clean[key] = url
        elif key == "page_count":
            pages, problem = _pages(value)
            if problem:
                errors[key] = problem
            else:
                clean[key] = pages
    return clean, errors

def changed_fields(row, clean):
    return [k for k in EDITABLE if k in clean and clean[k] != (row or {}).get(k)]

def needs_embedding(changed):
    return any(f in changed for f in EMBED_FIELDS)

def clean_query(q):
    return " ".join(_SEARCH_STRIP.sub(" ", str(q or "")).split())[:QUERY_MAX]

def clamp_page(page, page_size):
    try:
        page = int(page)
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = int(page_size)
    except (TypeError, ValueError):
        page_size = PAGE_SIZE_DEFAULT
    return max(page, 1), min(max(page_size, 1), PAGE_SIZE_MAX)

def _pick(row, fields):
    row = row or {}
    return {f: row.get(f) for f in fields}

def list_view(row):
    return _pick(row, LIST_FIELDS)

def detail_view(row):
    out = _pick(row, DETAIL_FIELDS)
    out["has_embedding"] = row.get("embedding") not in (None, [], "")
    return out

def audit_row(actor_id, actor_label, action, target_id, details=None):
    if action not in AUDIT_ACTIONS:
        raise ValueError(f"Unknown audit action: {action}")
    return {
        "actor_id": actor_id,
        "actor_label": clean_line(actor_label)[:100],
        "action": action,
        "target_type": "book",
        "target_id": str(target_id),
        "details": details or {},
    }