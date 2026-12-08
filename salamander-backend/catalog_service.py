from catalog_rules import (
    LIST_COLUMNS, audit_row, changed_fields, clamp_page, clean_query, detail_view,
    is_uuid, list_view, needs_embedding, validate_changes,
)

def log_audit(client, actor, action, target_id, details=None):
    try:
        entry = audit_row(actor.get("user_id"), actor.get("email", ""), action, target_id, details)
        client.table("admin_audit_log").insert(entry).execute()
        return True
    except Exception as e:
        print(f"AUDIT LOG FAILED for {action} on {target_id}: {e}")
        return False

def _load(client, book_id):
    if not is_uuid(book_id):
        return None
    try:
        rows = client.table("books").select("*").eq("id", book_id).limit(1).execute().data
    except Exception:
        return None
    return rows[0] if rows else None

def search(client, q="", page=1, page_size=None):
    page, page_size = clamp_page(page, page_size)
    term = clean_query(q)
    start = (page - 1) * page_size
    try:
        query = client.table("books").select(LIST_COLUMNS, count="exact")
        if term:
            like = f"%{term}%"
            query = query.or_(f"title.ilike.{like},author.ilike.{like},isbn.ilike.{like}")
        result = query.order("title").range(start, start + page_size - 1).execute()
    except Exception:
        return 500, "We couldn't load the catalog."
    rows = result.data or []
    total = result.count if getattr(result, "count", None) is not None else len(rows)
    return None, {"results": [list_view(r) for r in rows], "page": page,
                    "page_size": page_size, "total": total}

def get_book(client, book_id):
    row = _load(client, book_id)
    if row is None:
        return 404, "Book not found."
    return None, detail_view(row)

def update_book(client, admin, book_id, payload, build_text, embed):
    row = _load(client, book_id)
    if row is None:
        return 404, "Book not found."
    clean, errors = validate_changes(payload)
    if errors:
        return 422, errors
    changed = changed_fields(row, clean)
    if not changed:
        return None, {"book": detail_view(row), "changed": [], "re_embedded": False}

    changes = {k: clean[k] for k in changed}
    re_embedded = needs_embedding(changed)
    if re_embedded:
        title = changes.get("title", row.get("title"))
        description = changes.get("description", row.get("description"))
        try:
            vector = embed(build_text(title, description))
        except Exception:
            vector = None
        if not vector:
            return 502, "We couldn't update the search data for this book, so nothing was changed. Try again."
        changes["embedding"] = vector
    try:
        saved = client.table("books").update(changes).eq("id", book_id).execute().data
    except Exception:
        return 500, "We couldn't save the changes."
    log_audit(client, admin, "catalog.edit", book_id, {"fields": changed, "re_embedded": re_embedded})
    book = saved[0] if saved else {**row, **changes}
    return None, {"book": detail_view(book), "changed": changed, "re_embedded": re_embedded}