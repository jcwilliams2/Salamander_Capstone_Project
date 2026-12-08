from datetime import date, datetime, timedelta, timezone

from overview_rules import (
    RUNS_SHOWN, USAGE_DAYS, freshness, limits_from_env, run_view, usage_views,
)

OPEN_HELP = ("open", "in_progress")
UNAVAILABLE = {"available": False}


def _count(query):
    result = query.limit(1).execute()
    return result.count if getattr(result, "count", None) is not None else len(result.data or [])

def _glance(client):
    total = _count(client.table("books").select("id", count="exact"))
    embedded = _count(client.table("books").select("id", count="exact").not_.is_("embedding", "null"))
    help_open = _count(client.table("help_messages").select("id", count="exact").in_("status", list(OPEN_HELP)))
    flags_open = _count(client.table("book_flags").select("id", count="exact").eq("status", "open"))
    return {"available": True, "books": total, "books_without_embedding": max(total - embedded, 0),
            "help_open": help_open, "reports_open": flags_open}

def _usage(client, today, environ):
    start = (today - timedelta(days=USAGE_DAYS - 1)).isoformat()
    rows = client.table("api_usage").select("day, provider, calls, failures").gte("day", start).execute().data or []
    rows_today = [r for r in rows if str(r.get("day"))[:10] == today.isoformat()]
    return {"available": True, "day": today.isoformat(), "days": USAGE_DAYS,
            "providers": usage_views(rows_today, rows, limits_from_env(environ))}

def _runs(client):
    rows = (client.table("ingestion_runs").select("*").order("started_at", desc=True)
            .limit(RUNS_SHOWN).execute().data or [])
    return {"available": True, "runs": [run_view(r) for r in rows]}

def _bestsellers(client, today):
    newest = (client.table("bestseller_rankings").select("published_date, fetched_at")
              .order("published_date", desc=True).limit(1).execute().data or [])
    fetched = (client.table("bestseller_rankings").select("fetched_at")
               .order("fetched_at", desc=True).limit(1).execute().data or [])
    published = newest[0].get("published_date") if newest else None
    return {"available": True, "latest_published": published,
            "last_fetched_at": fetched[0].get("fetched_at") if fetched else None,
            **freshness(published, today)}

def get_overview(client, today=None, environ=None, now=None):
    now = now or datetime.now(timezone.utc)
    today = today or now.date()
    out = {"generated_at": now.isoformat()}
    for name, load in (
        ("glance", lambda: _glance(client)),
        ("usage", lambda: _usage(client, today, environ)),
        ("runs", lambda: _runs(client)),
        ("bestsellers", lambda: _bestsellers(client, today)),
    ):
        try:
            out[name] = load()
        except Exception:
            out[name] = dict(UNAVAILABLE)
    return None, out