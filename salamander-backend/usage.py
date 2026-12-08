import re
from datetime import datetime, timezone
import requests

PROVIDER_RE = re.compile(r"^[a-z][a-z_]{0,29}$")
ERROR_MAX = 300

def _client(client):
    if client is not None:
        return client
    from supabase_client import supabase
    return supabase

def record_call(provider, failed=False, client=None):
    if not isinstance(provider, str) or not PROVIDER_RE.match(provider):
        return False
    try:
        _client(client).rpc("bump_api_usage", {"p_provider": provider, "p_failed": bool(failed)}).execute()
        return True
    except Exception as exc:
        print(f"USAGE COUNT FAILED for {provider}: {type(exc).__name__}")
        return False

def is_failure(status_code):
    return status_code == 429 or status_code >= 500

def tracked_get(provider, url, _get=None, _record=None, **kwargs):
    get = _get or requests.get
    record = _record or record_call
    try:
        resp = get(url, **kwargs)
    except Exception:
        record(provider, True)
        raise
    record(provider, is_failure(resp.status_code))
    return resp

def record_run(source, started_at, finished_at, ok, summary=None, error=None, client=None):
    if not isinstance(source, str) or not PROVIDER_RE.match(source):
        return False
    row = {
        "source": source,
        "started_at": _iso(started_at),
        "finished_at": _iso(finished_at),
        "ok": bool(ok),
        "summary": summary if isinstance(summary, dict) else {},
        "error": (str(error)[:ERROR_MAX] if error else None),
    }
    try:
        _client(client).table("ingestion_runs").insert(row).execute()
        return True
    except Exception as exc:
        print(f"RUN LOG FAILED for {source}: {type(exc).__name__}")
        return False

def _iso(value):
    if isinstance(value, datetime):
        return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()
    return value