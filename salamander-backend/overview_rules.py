from datetime import date

PROVIDERS = (
    ("nyt", "New York Times Books", "NYT_DAILY_LIMIT", 500),
    ("google_books", "Google Books", "GOOGLE_BOOKS_DAILY_LIMIT", 1000),
    ("isbndb", "ISBNdb", "ISBNDB_DAILY_LIMIT", 5000),
    ("open_library", "Open Library", "OPEN_LIBRARY_DAILY_LIMIT", None),
)
WARN_AT = 0.7 
MAX_AGE_DAYS = 21 
RUNS_SHOWN = 10
USAGE_DAYS = 7
ERROR_SHOWN = 200

def _positive_int(value):
    try:
        n = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None

def limits_from_env(environ):
    out = {}
    for key, _label, env_name, default in PROVIDERS:
        configured = _positive_int((environ or {}).get(env_name))
        out[key] = configured if configured is not None else default
    return out

def usage_level(calls, limit):
    if limit is None:
        return "untracked"
    if calls >= limit:
        return "over"
    return "warn" if calls >= WARN_AT * limit else "ok"

def usage_percent(calls, limit):
    if not limit:
        return None
    return min(999, int(round(100 * calls / limit)))

def usage_views(rows_today, rows_week, limits):
    today = {r.get("provider"): r for r in rows_today or []}
    week = {}
    for r in rows_week or []:
        week[r.get("provider")] = week.get(r.get("provider"), 0) + int(r.get("calls") or 0)
    out = []
    for key, label, _env, _default in PROVIDERS:
        row = today.get(key) or {}
        calls = int(row.get("calls") or 0)
        limit = limits.get(key)
        out.append({
            "provider": key,
            "label": label,
            "calls": calls,
            "failures": int(row.get("failures") or 0),
            "limit": limit,
            "percent": usage_percent(calls, limit),
            "level": usage_level(calls, limit),
            "week_calls": week.get(key, 0),
        })
    return out

def freshness(latest_published, today, max_age=MAX_AGE_DAYS):
    try:
        published = date.fromisoformat(str(latest_published)[:10])
    except (TypeError, ValueError):
        return {"status": "none", "days_old": None}
    days = (today - published).days
    return {"status": "fresh" if days <= max_age else "stale", "days_old": max(days, 0)}

def run_view(row):
    row = row or {}
    seconds = None
    try:
        from datetime import datetime
        a = datetime.fromisoformat(str(row.get("started_at")).replace("Z", "+00:00"))
        b = datetime.fromisoformat(str(row.get("finished_at")).replace("Z", "+00:00"))
        seconds = max(0, int((b - a).total_seconds()))
    except (TypeError, ValueError):
        seconds = None
    error = row.get("error")
    return {
        "id": row.get("id"),
        "source": row.get("source"),
        "started_at": row.get("started_at"),
        "finished_at": row.get("finished_at"),
        "duration_seconds": seconds,
        "ok": row.get("ok"),
        "summary": row.get("summary") if isinstance(row.get("summary"), dict) else {},
        "error": str(error)[:ERROR_SHOWN] if error else None,
    }