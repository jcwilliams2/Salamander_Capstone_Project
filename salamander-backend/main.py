import os
import secrets
import re
from fastapi import FastAPI, HTTPException, Header, Depends, Body, BackgroundTasks
from admin_access import authorize, permissions_for, bearer_token
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from datetime import date, datetime, timezone
import help_service
import catalog_service
import overview_service
from collections import Counter
from collaborative import recommend_with_strategy
from recommend import (zero_history_recommend, build_genre_centroids, 
                        no_preference_fallback, 
                        personalized_recommend, invalidate_user_centroids,
                        diversity_suggestions, genre_seed_recommend,
                        get_user_centroids, get_user_books_with_feedback,
                        get_catalog_with_embeddings, DIVERSITY_STATUSES, 
                        diversity_score)
from bestseller_cache import cached_bestsellers
from diversity_digest import (digest_due, build_findings, unseen_digest,
                                DIGEST_PICKS, FREQUENCIES, DEFAULT_FREQUENCY,
                                frequency_options, validate_frequency, days_for)
from search import (search_catalog, browse_catalog, attach_user_state,
                    filter_catalog, list_genres)
from catalog_request import find_external_matches, add_requested_book, RequestLimitError
from reading_goals import (validate_goal, validate_year, compute_pace, finished_count_for_year,
                            next_started_at, average_days_to_finish)
from reading_dates import apply_date_edit
from reading_progress import validate_progress, progress_after_status_change
from library import sort_library
from landing import landing_payload
from monthly_summary import (summarize_month, finished_in_month, previous_month, month_counts,
                                first_month, month_range, goal_progress, validate_month, validate_tz_offset)
from book_detail import BOOK_COLUMNS, shape_book, tag_affinity, attach_reader_state
from explain import explain_book, catalog_similarities
from compare import compare_books, book_vector
from ingest import genre_support, embedding_model, generate_embedding, build_embedding_text
from book_flags import validate_flag, MAX_OPEN_FLAGS
from survey_items import answers_are_valid
from study_log import CHECKPOINTS, build_impression_row, checkpoint_due, history_snapshot
from themes import shared_themes, contrast_themes
from auth_login import looks_like_email, find_email_for_username, password_login
from supabase_client import supabase

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in ["http://localhost:5173", os.environ.get("FRONTEND_ORIGIN")] if o],
    allow_methods=["*"],
    allow_headers=["*"],
)

# precompute centroids once at startup
genre_centroids = build_genre_centroids()

def require(permission: str):
    def dependency(authorization: str | None = Header(default=None)):
        status, result = authorize(supabase, authorization, permission)
        if status is not None:
            raise HTTPException(status_code=status, detail=result)
        return result
    return dependency

def current_reader(authorization: str | None = Header(default=None)):
    token = bearer_token(authorization)
    if not token:
        raise HTTPException(status_code=401, detail="Please log in again.")
    try:
        user = supabase.auth.get_user(token).user
    except Exception:
        user = None
    if not user:
        raise HTTPException(status_code=401, detail="Please log in again.")
    meta = getattr(user, "user_metadata", None) or {}
    return {"user_id": user.id, "email": user.email or "", "username": meta.get("username", "")}

def _result(outcome):
    code, payload = outcome
    if code is not None:
        raise HTTPException(status_code=code, detail=payload)
    return payload

@app.get("/health")
def health():
    return {"status": "ok", "environment": os.environ.get("APP_ENV", "production")}

@app.get("/admin/me")
def admin_me(admin: dict = Depends(require("overview.read"))):
    return {
        "user_id": admin["user_id"],
        "email": admin["email"],
        "role": admin["role"],
        "permissions": permissions_for(admin["role"]),
    }

class HelpMessageIn(BaseModel):
    subject: str = ""
    body: str = ""

class HelpReplyIn(BaseModel):
    reply: str = ""

class HelpStatusIn(BaseModel):
    status: str = ""

class HelpNoteIn(BaseModel):
    note: str = ""

@app.post("/help-messages")
def send_help_message(data: HelpMessageIn, who: dict = Depends(current_reader)):
    return _result(help_service.create_message(
        supabase, who["user_id"], who["username"], who["email"], data.subject, data.body))

@app.get("/help-messages/mine")
def my_help_messages(who: dict = Depends(current_reader)):
    return _result(help_service.list_mine(supabase, who["user_id"]))

@app.get("/admin/help")
def admin_help_list(status: str | None = None, admin: dict = Depends(require("help.read"))):
    return _result(help_service.admin_list(supabase, status))

@app.get("/admin/help/{message_id}")
def admin_help_get(message_id: str, admin: dict = Depends(require("help.read"))):
    return _result(help_service.admin_get(supabase, message_id))

@app.post("/admin/help/{message_id}/reply")
def admin_help_reply(message_id: str, data: HelpReplyIn, admin: dict = Depends(require("help.reply"))):
    return _result(help_service.reply(supabase, admin, message_id, data.reply))

@app.post("/admin/help/{message_id}/status")
def admin_help_status(message_id: str, data: HelpStatusIn, admin: dict = Depends(require("help.reply"))):
    return _result(help_service.set_status(supabase, admin, message_id, data.status))

@app.post("/admin/help/{message_id}/notes")
def admin_help_note(message_id: str, data: HelpNoteIn, admin: dict = Depends(require("help.notes"))):
    return _result(help_service.add_note(supabase, admin, message_id, data.note))

@app.get("/admin/catalog")
def admin_catalog_list(q: str = "", page: int = 1, page_size: int = 25, admin: dict = Depends(require("catalog.edit"))):
    return _result(catalog_service.search(supabase, q, page, page_size))

@app.get("/admin/catalog/{book_id}")
def admin_catalog_get(book_id: str, admin: dict = Depends(require("catalog.edit"))):
    return _result(catalog_service.get_book(supabase, book_id))

@app.patch("/admin/catalog/{book_id}")
def admin_catalog_edit(book_id: str, changes: dict = Body(...), admin: dict = Depends(require("catalog.edit"))):
    return _result(catalog_service.update_book(supabase, admin, book_id, changes, build_embedding_text, generate_embedding))

@app.get("/admin/overview")
def admin_overview(admin: dict = Depends(require("overview.read"))):
    return _result(overview_service.get_overview(supabase, environ=os.environ))

class OnboardingRequest(BaseModel):
    selected_genres: list[str] | None = None
    seed_book_ids: list[str] | None = None

@app.post("/recommendations/onboarding")
def get_onboarding_recommendations(request: OnboardingRequest):
    seed_books = None
    if request.seed_book_ids:
        result = supabase.table("books").select("id, title, embedding").in_("id", request.seed_book_ids).execute()
        seed_books = result.data

    recommendations = zero_history_recommend(
        selected_genres=request.selected_genres,
        seed_books=seed_books,
        genre_centroids=genre_centroids,
        n=10
    )
    return {"recommendations": recommendations}

@app.get("/recommendations/returning-no-history")
def get_returning_user_feed():
    return {"recommendations": no_preference_fallback(15)}

class FeedbackRequest(BaseModel):
    user_id: str
    book_id: str
    vote: int

@app.post("/feedback")
def record_feedback(request: FeedbackRequest, background_tasks: BackgroundTasks):
    result = supabase.table("feedback").upsert({
        "user_id": request.user_id,
        "book_id": request.book_id,
        "vote": request.vote,
    }, on_conflict="user_id,book_id").execute()
    invalidate_user_centroids(request.user_id)
    background_tasks.add_task(log_checkpoint, request.user_id)
    return {"success": True}

class LoginRequest(BaseModel):
    identifier: str
    password: str
    captcha_token: str

LOGIN_FAILURE_STATUS = {"invalid": 401, "captcha": 400, "unconfirmed": 403, "rate_limited": 429, "other": 502}

@app.post("/auth/login")
def login(request: LoginRequest):
    identifier = request.identifier.strip()
    email = identifier if looks_like_email(identifier) else find_email_for_username(supabase, identifier)
    if email is None:
        raise HTTPException(status_code=401, detail="invalid")

    api_key = os.environ.get("SUPABASE_ANON_KEY") or os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    ok, result = password_login(os.environ["SUPABASE_URL"], api_key, email, request.password, request.captcha_token)
    if not ok:
        raise HTTPException(status_code=LOGIN_FAILURE_STATUS.get(result, 502), detail=result)
    return result

class ReadingStatusRequest(BaseModel):
    user_id: str
    book_id: str
    status: str

@app.post("/reading-status")
def update_reading_status(request: ReadingStatusRequest, background_tasks: BackgroundTasks):
    now = datetime.now(timezone.utc).isoformat()
    existing_rows = (supabase.table("reading_status")
                        .select("status, started_at, finished_at, progress_percent, current_page")
                        .eq("user_id", request.user_id).eq("book_id", request.book_id)
                        .execute().data)
    existing = existing_rows[0] if existing_rows else {}
    percent, page = progress_after_status_change(existing.get("status"), request.status,
                                                    existing.get("progress_percent"), existing.get("current_page"))
    row = {
        "user_id": request.user_id,
        "book_id": request.book_id,
        "status": request.status,
        "updated_at": now,
        "finished_at": None,
        "started_at": next_started_at(existing.get("status"), existing.get("started_at"), request.status, now),
        "progress_percent": percent,
        "current_page": page,
    }
    if request.status == "finished":
        row["finished_at"] = existing.get("finished_at") or now
    supabase.table("reading_status").upsert(row, on_conflict="user_id,book_id").execute()
    invalidate_user_centroids(request.user_id)
    background_tasks.add_task(log_checkpoint, request.user_id)
    return {"success": True}

class ReadingProgressRequest(BaseModel):
    user_id: str
    book_id: str
    percent: int | None = None
    page: int | None = None

@app.post("/reading-progress")
def update_reading_progress(request: ReadingProgressRequest):
    rows = (supabase.table("reading_status").select("status")
                .eq("user_id", request.user_id).eq("book_id", request.book_id).execute().data)
    if not rows:
        raise HTTPException(status_code=404, detail="That book isn't in your reading log.")
    if rows[0]["status"] != "reading":
        raise HTTPException(status_code=409, detail="Progress can only be set for a book you're reading.")
    books = supabase.table("books").select("page_count").eq("id", request.book_id).execute().data
    page_count = books[0].get("page_count") if books else None
    try:
        percent, page = validate_progress(request.percent, request.page, page_count)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    (supabase.table("reading_status").update({"progress_percent": percent, "current_page": page})
        .eq("user_id", request.user_id).eq("book_id", request.book_id).execute())
    return {"progress_percent": percent, "current_page": page, "page_count": page_count}

class BookFlagRequest(BaseModel):
    user_id: str
    book_id: str
    kind: str = "page_count"
    suggested_pages: int | None = None
    note: str | None = None

@app.post("/book-flags")
def flag_book(request: BookFlagRequest):
    try:
        kind, pages, note = validate_flag(request.kind, request.suggested_pages, request.note)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    try:
        found = supabase.table("books").select("id").eq("id", request.book_id).execute().data
    except Exception:
        found = []
    if not found:
        raise HTTPException(status_code=404, detail="Book not found.")
    now = datetime.now(timezone.utc).isoformat()
    existing = (supabase.table("book_flags").select("id, status").eq("user_id", request.user_id).eq("book_id", request.book_id)
                    .eq("kind", kind).execute().data)
    if existing:
        if existing[0]["status"] != "open":
            raise HTTPException(status_code=409, detail="We've already reviewed your report for this book.")
        (supabase.table("book_flags").update({"suggested_pages": pages, "note": note, "updated_at": now})
            .eq("id", existing[0]["id"]).execute())
        return {"flagged": True, "updated": True}
    open_flags = (supabase.table("book_flags").select("id").eq("user_id", request.user_id).eq("status", "open")
                    .execute().data)
    if len(open_flags) >= MAX_OPEN_FLAGS:
        raise HTTPException(status_code=429, detail="You've reached the limit while your other reports are reviewed.")
    supabase.table("book_flags").insert({"user_id": request.user_id, "book_id": request.book_id, "kind": kind,
                    "suggested_pages": pages, "note": note}).execute()
    return {"flagged": True, "updated": False}

@app.get("/reading-stats/{user_id}")
def reading_stats(user_id: str):
    rows = supabase.table("reading_status").select("book_id, status, finished_at").eq("user_id", user_id).execute().data
    status_counts = Counter(r["status"] for r in rows)

    votes = supabase.table("feedback").select("vote").eq("user_id", user_id).execute().data
    vote_counts = Counter(v["vote"] for v in votes)

    history_ids = [r["book_id"] for r in rows if r["status"] in ("finished", "reading", "dnf")]
    genre_counts = Counter()
    for i in range(0, len(history_ids), 100):
        chunk = history_ids[i:i + 100]
        books = supabase.table("books").select("genre_tags").in_("id", chunk).execute().data
        for b in books:
            for g in b.get("genre_tags") or []:
                genre_counts[g] += 1

    finished_at = sorted(
        r["finished_at"] for r in rows
        if r["status"] == "finished" and r.get("finished_at")
    )
    
    return {
        "status_counts": {s: status_counts.get(s, 0) for s in ("finished", "reading", "dnf", "want_to_read")},
        "vote_counts": {"up": vote_counts.get(1, 0), "down": vote_counts.get(-1, 0)},
        "genres": [{"genre": g, "count": c} for g, c in genre_counts.most_common(8)],
        "finished_at": finished_at,
    }

@app.get("/recent-finished/{user_id}")
def recent_finished(user_id: str, limit: int = 3):
    limit = max(1, min(limit, 12))
    rows = (supabase.table("reading_status")
            .select("book_id, finished_at")
            .eq("user_id", user_id)
            .eq("status", "finished")
            .not_.is_("finished_at", "null")
            .order("finished_at", desc=True)
            .limit(limit)
            .execute()
            .data
    )
    if not rows:
        return {"books": []}
    ids = [r["book_id"] for r in rows]
    books = supabase.table("books").select("id, title, author, cover_url").in_("id", ids).execute().data
    by_id = {b["id"]: b for b in books}
    return {
        "books": [
            {**by_id[r["book_id"]], "finished_at": r["finished_at"]}
            for r in rows
            if r["book_id"] in by_id
        ]
    }

@app.get("/currently-reading/{user_id}")
def currently_reading(user_id: str):
    rows = (supabase.table("reading_status").select("book_id, started_at, progress_percent, current_page")
                .eq("user_id", user_id).eq("status", "reading").execute().data)
    if not rows:
        return {"books": []}
    rows.sort(key=lambda r: r.get("started_at") or "", reverse=True)
    ids = [r["book_id"] for r in rows]
    books = (supabase.table("books").select("id, title, author, cover_url, page_count").in_("id", ids).execute().data)
    by_id = {b["id"]: b for b in books}
    return {"books": [
        {**by_id[r["book_id"]], "started_at": r["started_at"], "progress_percent": r.get("progress_percent"), 
            "current_page": r.get("current_page")}
        for r in rows if r["book_id"] in by_id
    ]}

@app.get("/want-to-read/{user_id}")
def want_to_read_list(user_id: str):
    rows = (supabase.table("reading_status").select("book_id, updated_at")
            .eq("user_id", user_id).eq("status", "want_to_read")
            .order("updated_at", desc=True).execute().data)
    if not rows:
        return {"results": []}
    ids = [r["book_id"] for r in rows]
    books = (supabase.table("books").select("id, title, author, cover_url, genre_tags")
            .in_("id", ids).execute().data)
    by_id = {b["id"]: b for b in books}
    ordered = [by_id[i] for i in ids if i in by_id]
    return {"results": attach_user_state(ordered, user_id)}

class DeleteStatusRequest(BaseModel):
    user_id: str
    book_id: str

@app.delete("/reading-status")
def delete_reading_status(request: DeleteStatusRequest):
    supabase.table("reading_status").delete().eq("user_id", request.user_id).eq("book_id", request.book_id).execute()
    invalidate_user_centroids(request.user_id)
    return {"success": True}

class ReadingDatesRequest(BaseModel):
    user_id: str
    book_id: str
    started_on: str | None = None
    finished_on: str | None = None
    today: str | None = None

@app.post("/reading-dates")
def edit_reading_dates(request: ReadingDatesRequest):
    sent = getattr(request, "model_fields_set", getattr(request, "__fields_set__", set()))
    edit = {k: getattr(request, k) for k in ("started_on", "finished_on") if k in sent}
    try:
        day = date.fromisoformat(request.today) if request.today else datetime.now(timezone.utc).date()
    except ValueError:
        raise HTTPException(status_code=400, detail="today must be a date like 2026-10-31.")
    rows = (supabase.table("reading_status").select("status, started_at, finished_at")
                .eq("user_id", request.user_id).eq("book_id", request.book_id).execute().data)
    if not rows:
        raise HTTPException(status_code=404, detail="That book isn't in your reading log.")
    row = rows[0]
    try:
        changes = apply_date_edit(row["status"], row.get("started_at"), row.get("finished_at"), edit, day)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if changes:
        (supabase.table("reading_status").update(changes)
            .eq("user_id", request.user_id).eq("book_id", request.book_id).execute())
    return {"started_at": changes.get("started_at", row.get("started_at")),
            "finished_at": changes.get("finished_at", row.get("finished_at"))}

@app.get("/reading-log/{user_id}")
def reading_log(user_id: str):
    rows = (supabase.table("reading_status").select("book_id, started_at, finished_at")
                .eq("user_id", user_id).eq("status", "finished")
                .order("finished_at", desc=True).execute().data)
    by_id = {}
    ids = [r["book_id"] for r in rows]
    for i in range(0, len(ids), 100):
        chunk = ids[i:i + 100]
        for b in supabase.table("books").select("id, title, author, cover_url").in_("id", chunk).execute().data:
            by_id[b["id"]] = b
    return {"books": [
        {**by_id[r["book_id"]], "started_at": r["started_at"], "finished_at": r["finished_at"]}
        for r in rows if r["book_id"] in by_id
    ]}

@app.get("/library/{user_id}")
def library(user_id: str, sort: str = "status"):
    rows = (supabase.table("reading_status").select("book_id, status, added_at, progress_percent, current_page")
                .eq("user_id", user_id).execute().data)
    by_id = {}
    ids = [r["book_id"] for r in rows]
    for i in range(0, len(ids), 100):
        chunk = ids[i: i + 100]
        for b in supabase.table("books").select("id, title, author, cover_url, page_count").in_("id", chunk).execute().data:
            by_id[b["id"]] = b
    items = [{**by_id[r["book_id"]], "status": r["status"], "added_at": r["added_at"],
                "progress_percent": r.get("progress_percent"), "current_page": r.get("current_page")}
                for r in rows if r["book_id"] in by_id]
    try:
        ordered = sort_library(items, sort)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"sort": sort, "total": len(ordered), "books": ordered}

@app.get("/monthly-summary/{user_id}")
def monthly_summary(user_id: str, today: str | None = None, tz_offset: int = 0,
                    year: int | None = None, month: int | None = None):
    try:
        day = date.fromisoformat(today) if today else datetime.now(timezone.utc).date()
        validate_year(day.year)
    except ValueError:
        raise HTTPException(status_code=400, detail="today must be a date like 2026-11-03.")
    try:
        validate_tz_offset(tz_offset)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if (year is None) != (month is None):
        raise HTTPException(status_code=400, detail="Send both your year and month, or neither.")
    try:
        if year is None:
            year, month = previous_month(day.year, day.month)
        validate_year(year)
        validate_month(month)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if (year, month) > (day.year, day.month):
        raise HTTPException(status_code=400, detail="That month hasn't happened yet.")

    rows = (supabase.table("reading_status").select("book_id, status, started_at, finished_at, added_at")
            .eq("user_id", user_id).execute().data)
    finished = [r for r in rows if r["status"] == "finished"]
    in_month = [r for r in finished if finished_in_month(r, year, month, tz_offset)]
    by_id = {}
    votes = {}
    ids = [r["book_id"] for r in in_month]
    for i in range(0, len(ids), 100):
        chunk = ids[i: i + 100]
        for b in supabase.table("books").select("id, title, author, cover_url, genre_tags").in_("id", chunk).execute().data:
            by_id[b["id"]] = b
        for v in supabase.table("feedback").select("book_id, vote").eq("user_id", user_id).in_("book_id", chunk).execute().data:
            votes[v["book_id"]] = v["vote"]
    items = [{**by_id[r["book_id"]], **r, "vote": votes.get(r["book_id"])} for r in in_month if r["book_id"] in by_id]
    
    goal_rows = (supabase.table("reading_goals").select("goal")
                    .eq("user_id", user_id).eq("year", year).execute().data)
    goal = goal_rows[0]["goal"] if goal_rows else None

    result = summarize_month(items, year, month, tz_offset)
    result["months"] = month_counts(finished, tz_offset)
    result["range"] = month_range(first_month(rows, tz_offset), (year, month), (day.year, day.month))
    result["goal_progress"] = goal_progress(goal, finished, year, month, tz_offset)
    return result

@app.get("/books/{book_id}")
def book_detail(book_id: str, user_id: str | None = None):
    try:
        rows = supabase.table("books").select(BOOK_COLUMNS).eq("id", book_id).execute().data
    except Exception:
        rows = []
    if not rows:
        raise HTTPException(status_code=404, detail="Book not found.")
    row = rows[0]
    book = shape_book(
        row,
        support=genre_support(row.get("raw_subjects")),
        affinity=tag_affinity(row.get("embedding"), row.get("genre_tags") or [], genre_centroids),
    )
    if not user_id:
        return book
    status_rows = (supabase.table("reading_status").select("status, progress_percent, current_page")
                    .eq("user_id", user_id).eq("book_id", book_id).execute().data)
    vote_rows = (supabase.table("feedback").select("vote").eq("user_id", user_id)
                    .eq("book_id", book_id).execute().data)
    return attach_reader_state(book,
                                status_rows[0] if status_rows else None,
                                vote_rows[0] if vote_rows else None)

def embed_many(texts):
    return embedding_model.encode(list(texts))

def _avoid_words(*books):
    text = " ".join(f"{b.get('title') or ''} {b.get('author') or ''}" for b in books)
    return re.findall(r"[A-Za-z]+", text)

@app.get("/explain/{book_id}")
def explain_any_book(book_id: str, user_id: str):
    try:
        rows = supabase.table("books").select(BOOK_COLUMNS).eq("id", book_id).execute().data
    except Exception:
        rows = []
    if not rows:
        raise HTTPException(status_code=404, detail="Book not found.")
    row = rows[0]
    ranked = shape_book(
        row,
        support=genre_support(row.get("raw_subjects")),
        affinity=tag_affinity(row.get("embedding"), row.get("genre_tags") or [], genre_centroids),
    ).get("genre_tags", [])

    user_books, feedback = get_user_books_with_feedback(user_id)
    rec_centroid, _div, _cached = get_user_centroids(user_id)
    sims = catalog_similarities(rec_centroid, get_catalog_with_embeddings) if rec_centroid is not None else None
    
    def themes_for(anchor_id):
        found = supabase.table("books").select("title, author, description").eq("id", anchor_id).execute().data
        other = found[0] if found else {}
        return shared_themes(row.get("description"), other.get("description"), embed_many,
                                avoid=_avoid_words(row, other))

    def contrast_for():
        return contrast_themes(row.get("description"), rec_centroid, embed_many, avoid=_avoid_words(row))

    return explain_book(row, user_books, feedback, rec_centroid, sims, tags=ranked[:4],
                            themes_for=themes_for, contrast_for=contrast_for)

def ranked_tags(row):
    return shape_book(
        row,
        support=genre_support(row.get("raw_subjects")),
        affinity=tag_affinity(row.get("embedding"), row.get("genre_tags") or [], genre_centroids),
    ).get("genre_tags", [])

@app.get("/compare")
def compare_two_books(a: str, b: str):
    if a == b:
        raise HTTPException(status_code=400, detail="Pick two different books.")
    try:
        rows = supabase.table("books").select(BOOK_COLUMNS).in_("id", [a, b]).execute().data
    except Exception:
        rows = []
    by_id = {r["id"]: r for r in rows}
    if a not in by_id or b not in by_id:
        raise HTTPException(status_code=404, detail="Book not found.")
    row_a, row_b = dict(by_id[a]), dict(by_id[b])
    row_a["genre_tags"], row_b["genre_tags"] = ranked_tags(row_a)[:4], ranked_tags(row_b)[:4]
    vec_a, vec_b = book_vector(row_a), book_vector(row_b)
    sims_a = catalog_similarities(vec_a, get_catalog_with_embeddings) if vec_a is not None else None
    sims_b = catalog_similarities(vec_b, get_catalog_with_embeddings) if vec_b is not None else None

    def themes():
        return shared_themes(row_a.get("description"), row_b.get("description"), embed_many,
                                avoid=_avoid_words(row_a, row_b))
    
    return compare_books(row_a, row_b, sims_a, sims_b, themes_fn=themes)

DIGEST_COLUMNS = "id, created_at, findings, seen_at"

class DigestFrequencyRequest(BaseModel):
    user_id: str
    frequency: str

def get_digest_frequency(user_id):
    try:
        rows = supabase.table("profiles").select("digest_frequency").eq("id", user_id).execute().data
    except Exception:
        return DEFAULT_FREQUENCY
    value = rows[0].get("digest_frequency") if rows else None
    return value if value in FREQUENCIES else DEFAULT_FREQUENCY

@app.get("/digest-settings/{user_id}")
def digest_settings(user_id: str):
    return {"frequency": get_digest_frequency(user_id), "options": frequency_options()}

@app.post("/digest-settings")
def set_digest_frequency(request: DigestFrequencyRequest):
    try:
        frequency = validate_frequency(request.frequency)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    result = supabase.table("profiles").update({"digest_frequency": frequency}).eq("id", request.user_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="No profile found for this user")
    return {"frequency": frequency}

def make_digest_findings(user_id, previous_score):
    user_books, _ = get_user_books_with_feedback(user_id)
    eligible = [b for b in user_books if b.get("status") in DIVERSITY_STATUSES]
    score = diversity_score(eligible)
    if score is None:
        return None
    picks = diversity_suggestions(user_id, n=DIGEST_PICKS)
    return build_findings(score, previous_score, picks, len(eligible))

@app.get("/digest/{user_id}")
def get_digest(user_id: str):
    rows = (supabase.table("diversity_digests").select(DIGEST_COLUMNS).eq("user_id", user_id)
                .order("created_at", desc=True).limit(1).execute().data)
    latest = rows[0] if rows else None
    if digest_due(latest["created_at"] if latest else None, days=days_for(get_digest_frequency(user_id))):
        previous = ((latest or {}).get("findings") or {}).get("score")
        findings = make_digest_findings(user_id, previous)
        if findings:
            created = supabase.table("diversity_digests").insert(
                {"user_id": user_id, "findings": findings}).execute().data
            if created:
                latest = created[0]
    return {"digest": unseen_digest(latest)}

class DigestSeenRequest(BaseModel):
    user_id: str

@app.post("/digest/{digest_id}/seen")
def mark_digest_seen(digest_id: str, request: DigestSeenRequest):
    try:
        updated = (supabase.table("diversity_digests")
                    .update({"seen_at": datetime.now(timezone.utc).isoformat()})
                    .eq("id", digest_id).eq("user_id", request.user_id).execute().data)
    except Exception:
        updated = []
    if not updated:
        raise HTTPException(status_code=404, detail="Digest not found.")
    return {"success": True}

class DigestReopenRequest(BaseModel):
    user_id: str

@app.post("/digest/reopen")
def reopen_digest(request: DigestReopenRequest):
    rows = (supabase.table("diversity_digests").select("id").eq("user_id", request.user_id)
                .order("created_at", desc=True).limit(1).execute().data)
    if not rows:
        raise HTTPException(status_code=404, detail="No digest yet.")
    supabase.table("diversity_digests").update({"seen_at": None}).eq("id", rows[0]["id"]).execute()
    return {"success": True}

@app.get("/user-onboarding-status/{user_id}")
def check_onboarding_status(user_id: str):
    result = supabase.table("profiles").select("onboarding_completed").eq("id", user_id).execute()
    if not result.data:
        return {"onboarding_completed": False}
    return {"onboarding_completed": result.data[0].get("onboarding_completed", False)}

class CompleteOnboardingRequest(BaseModel):
    user_id: str
    selected_genres: list[str] | None = None

@app.post("/complete-onboarding")
def mark_onboarding_complete(request: CompleteOnboardingRequest):
    update = {"onboarding_completed": True}
    if request.selected_genres is not None:
        update["onboarding_genres"] = request.selected_genres
    result = supabase.table("profiles").update(update).eq("id", request.user_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="No profile found for this user")
    return {"success": True}

class ThemeRequest(BaseModel):
    user_id: str
    theme: str

THEME_ID = re.compile(r"[a-z][A-Za-z0-9]{1,30}")

@app.get("/user-settings/{user_id}")
def get_user_settings(user_id: str):
    rows = supabase.table("profiles").select("theme").eq("id", user_id).execute().data
    return {"theme": rows[0]["theme"] if rows else "light"}

@app.post("/user-settings/theme")
def set_theme(request: ThemeRequest):
    if not THEME_ID.fullmatch(request.theme):
        raise HTTPException(status_code=400, detail="Invalid theme name.")
    result = supabase.table("profiles").update({"theme": request.theme}).eq("id", request.user_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="No profile found for this user")
    return {"theme": request.theme}

class GoalRequest(BaseModel):
    user_id: str
    year: int
    goal: int | None = None

@app.get("/reading-goal/{user_id}")
def get_reading_goal(user_id: str, year: int | None = None):
    try:
        year = validate_year(year) if year is not None else datetime.now(timezone.utc).year
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    rows = (supabase.table("reading_goals").select("goal")
                .eq("user_id", user_id).eq("year", year).execute().data)
    return {"year": year, "goal": rows[0]["goal"] if rows else None}

@app.post("/reading-goal")
def set_reading_goal(request: GoalRequest):
    try:
        year = validate_year(request.year)
        goal = validate_goal(request.goal)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not supabase.table("profiles").select("id").eq("id", request.user_id).execute().data:
        raise HTTPException(status_code=404, detail="No profile found for this user")
    if goal is None:
        supabase.table("reading_goals").delete().eq("user_id", request.user_id).eq("year", year).execute()
    else:
        supabase.table("reading_goals").upsert(
            {"user_id": request.user_id, "year": year, "goal": goal,
             "updated_at": datetime.now(timezone.utc).isoformat()},
            on_conflict="user_id,year",
        ).execute()
    return {"year": year, "goal": goal}

@app.get("/reading-pace/{user_id}")
def reading_pace(user_id: str, today: str | None = None):
    try:
        day = date.fromisoformat(today) if today else datetime.now(timezone.utc).date()
        validate_year(day.year)
    except ValueError:
        raise HTTPException(status_code=400, detail="today must be a date like 2026-10-30.")
    goal_rows = (supabase.table("reading_goals").select("goal")
                    .eq("user_id", user_id).eq("year", day.year).execute().data)
    goal = goal_rows[0]["goal"] if goal_rows else None
    finished_rows = (supabase.table("reading_status").select("started_at, finished_at")
                        .eq("user_id", user_id).eq("status", "finished").execute().data)
    finished = finished_count_for_year([r["finished_at"] for r in finished_rows], day.year)
    return {"year": day.year, "goal": goal, "finished": finished,
            "pace": compute_pace(goal, finished, day),
            "time_to_finish": average_days_to_finish(finished_rows)}

@app.get("/landing")
def landing(today: str | None = None):
    try:
        day = date.fromisoformat(today) if today else date.today()
    except ValueError:
        raise HTTPException(status_code=400, detail="today must look like 2026-11-23")
    return landing_payload(day)

STUDY_AUTO_EXPLORE = 0.35
STUDY_PILOT = os.environ.get("STUDY_PILOT") == "1"

def get_study_arm(user_id):
    rows = supabase.table("participant_assignments").select("arm").eq("user_id", user_id).execute().data
    return rows[0]["arm"] if rows else None

def choose_arm():
    if STUDY_PILOT:
        arms = [r["arm"] for r in supabase.table("participant_assignments").select("arm").execute().data]
        return "A" if arms.count("A") <= arms.count("B") else "B"
    return secrets.choice(["A", "B"])

@app.get("/study/arm/{user_id}")
def study_arm(user_id: str):
    arm = get_study_arm(user_id)
    if not arm:
        supabase.table("participant_assignments").upsert(
            {"user_id": user_id, "arm": choose_arm()},
            on_conflict="user_id",
            ignore_duplicates=True,
        ).execute()
        arm = get_study_arm(user_id)
    return {"arm": arm, "explore": STUDY_AUTO_EXPLORE}

def genre_seed_feed(user_id, n, explore):
    rows = supabase.table("profiles").select("onboarding_genres").eq("id", user_id).execute().data
    genres = (rows[0].get("onboarding_genres") if rows else None) or []
    if not genres:
        return None
    logged = [r["book_id"] for r in supabase.table("reading_status").select("book_id").eq("user_id", user_id).execute().data]
    return genre_seed_recommend(genres, genre_centroids, n=n, explore=explore, exclude_ids=logged)

STUDY_MIN_RATED = 10

def count_rated(user_id):
    votes = {r["book_id"] for r in supabase.table("feedback").select("book_id").eq("user_id", user_id).execute().data}
    statuses = {r["book_id"] for r in supabase.table("reading_status").select("book_id").eq("user_id", user_id).execute().data}
    return len(votes | statuses)

@app.get("/study/progress/{user_id}")
def study_progress(user_id: str):
    done = bool(supabase.table("survey_responses").select("user_id").eq("user_id", user_id).execute().data)
    return {"rated": count_rated(user_id), "required": STUDY_MIN_RATED, "survey_done": done}

class SurveyRequest(BaseModel):
    user_id: str
    answers: dict[str, int]

@app.post("/study/survey")
def submit_survey(request: SurveyRequest):
    assigned = supabase.table("participant_assignments").select("assigned_at").eq("user_id", request.user_id).execute().data
    if not assigned:
        raise HTTPException(status_code=403, detail="Not a study participant.")
    if not answers_are_valid(request.answers):
        raise HTTPException(status_code=400, detail="Please answer every question.")
    if supabase.table("survey_responses").select("user_id").eq("user_id", request.user_id).execute().data:
        raise HTTPException(status_code=409, detail="Your survey has already been submitted.")

    started = datetime.fromisoformat(assigned[0]["assigned_at"].replace("Z", "+00:00"))
    seconds = int((datetime.now(timezone.utc) - started).total_seconds())
    try:
        supabase.table("survey_responses").insert({
            "user_id": request.user_id,
            "answers": request.answers,
            "attention_passed": request.answers["attn"] == 4,
            "rated_count": count_rated(request.user_id),
            "session_seconds": seconds,
        }).execute()
    except Exception:
        raise HTTPException(status_code=409, detail="Your survey has already been submitted.")
    return {"success": True}

def logged_book_ids(user_id):
    return [r["book_id"] for r in supabase.table("reading_status").select("book_id").eq("user_id", user_id).execute().data]

def log_impression(user_id, arm, kind, recs, explore, strategy, source):
    try:
        status_rows = supabase.table("reading_status").select("book_id, status").eq("user_id", user_id).execute().data
        vote_rows = supabase.table("feedback").select("book_id, vote").eq("user_id", user_id).execute().data
        supabase.table("study_impressions").insert(
            build_impression_row(user_id, arm, kind, recs, explore, strategy, source, status_rows, vote_rows)
        ).execute()
    except Exception as e:
        print(f"study impression not logged: {e}")

def feed_with_source(user_id, explore, strategy):
    source = "model"
    recs = recommend_with_strategy(user_id, n=12, explore=explore, strategy=strategy)
    if not recs:
        source = "genre_seed"
        recs = genre_seed_feed(user_id, n=12, explore=explore)
    if not recs:
        source = "fallback"
        recs = no_preference_fallback(15, exclude_ids=logged_book_ids(user_id))
    return recs, source

def log_checkpoint(user_id):
    try:
        arm = get_study_arm(user_id)
        if not arm:
            return
        status_rows = supabase.table("reading_status").select("book_id, status").eq("user_id", user_id).execute().data
        vote_rows = supabase.table("feedback").select("book_id, vote").eq("user_id", user_id).execute().data
        n_logged = len(history_snapshot(status_rows, vote_rows))
        if n_logged not in CHECKPOINTS:
            return
        saved = {r["n_logged"] for r in (supabase.table("study_impressions").select("n_logged")
                    .eq("user_id", user_id).eq("kind", "checkpoint").execute().data)}
        if not checkpoint_due(n_logged, saved):
            return
        recs, source = feed_with_source(user_id, STUDY_AUTO_EXPLORE, "hybrid")
        supabase.table("study_impressions").insert(
            build_impression_row(user_id, arm, "checkpoint", recs, STUDY_AUTO_EXPLORE, "hybrid", source,
                                    status_rows, vote_rows)
        ).execute()
    except Exception as e:
        print(f"study checkpoint not logged: {e}")

@app.get("/recommendations/personalized/{user_id}")
def get_personalized_feed(user_id: str, background_tasks: BackgroundTasks, explore: float = 0.0, strategy: str = "hybrid"):
    arm = get_study_arm(user_id)
    if arm == "A":
        explore = STUDY_AUTO_EXPLORE
    source = "model"
    recs = recommend_with_strategy(user_id, n=12, explore=explore, strategy=strategy)
    if not recs:
        source = "genre_seed"
        recs = genre_seed_feed(user_id, n=12, explore=explore)
    if not recs:
        source = "fallback"
        recs = no_preference_fallback(15, exclude_ids=logged_book_ids(user_id))
    if arm:
        background_tasks.add_task(log_impression, user_id, arm, "personalized", recs, explore, strategy, source)
    return {"recommendations": recs}

@app.get("/recommendations/diversity/{user_id}")
def get_diversity_feed(user_id: str, background_tasks: BackgroundTasks):
    suggestions = diversity_suggestions(user_id, n= 8)
    arm = get_study_arm(user_id)
    if arm:
        background_tasks.add_task(log_impression, user_id, arm, "diversity", suggestions, None, None, "diversity")
    return {"suggestions": suggestions}

@app.get("/catalog/search")
def catalog_search(q: str = "", user_id: str | None = None):
    return {"results": attach_user_state(search_catalog(q), user_id)}

@app.get("/catalog/browse")
def catalog_browse(page: int = 1, page_size: int = 24, user_id: str | None = None):
    page_size = min(max(page_size, 1), 60)
    books, total = browse_catalog(page, page_size)
    return {"results": attach_user_state(books, user_id), "page": max(page, 1), "total": total}

@app.get("/catalog/filter")
def catalog_filter(genres: str, q: str = "", page: int = 1, page_size: int = 24, user_id: str | None = None):
    page, page_size = max(page, 1), min(max(page_size, 1), 60)
    books, total = filter_catalog(q, genres, page, page_size)
    return {"results": attach_user_state(books, user_id), "page": page, "total": total}

@app.get("/catalog/genres")
def catalog_genres():
    return {"genres": list_genres()}

@app.get("/catalog/lookup")
def catalog_lookup(q: str):
    matches = find_external_matches(q)
    return {"candidates": matches, "candidate": matches[0] if matches else None}

class CatalogRequest(BaseModel):
    user_id: str
    isbn: str

@app.post("/catalog/request")
def request_catalog_book(request: CatalogRequest):
    try:
        return add_requested_book(request.user_id, request.isbn)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RequestLimitError as e:
        raise HTTPException(status_code=429, detail=str(e))