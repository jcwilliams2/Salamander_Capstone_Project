import random
from datetime import date
from bestseller_cache import latest_published, is_fresh, MAX_AGE_DAYS
from supabase_client import supabase

LANDING_CATALOG_SIZE = 16
NYT_PER_LIST = 15
LANDING_LISTS = ["combined-print-and-e-book-fiction", "combined-print-and-e-book-nonfiction",
                "young-adult-hardcover", "graphic-books-and-manga"]

MAX_AGE_BY_LIST = {"graphic-books-and-manga": 45}

LIST_LABELS = {
    "combined-print-and-e-book-fiction": "Combined Print & E-Book Fiction",
    "combined-print-and-e-book-nonfiction": "Combined Print & E-Book Nonfiction",
    "young-adult-hardcover": "Young Adult Hardcover",
    "graphic-books-and-manga": "Graphic Books and Manga",
}
NYT_ATTRIBUTION = "Data provided by The New York Times"
PUBLIC_FIELDS = ("id", "title", "author", "cover_url")

def max_age_for(list_name):
    return MAX_AGE_BY_LIST.get(list_name, MAX_AGE_DAYS)

def list_label(list_name):
    return LIST_LABELS.get(list_name) or str(list_name).replace("-", " ").title()

def _public(book):
    return {k: book.get(k) for k in PUBLIC_FIELDS}

def _has_cover(book):
    return isinstance(book.get("cover_url"), str) and bool(book["cover_url"].strip())

def pick_daily(rows, day, n=LANDING_CATALOG_SIZE, exclude_ids=()):
    skip = set(exclude_ids or ())
    pool = sorted((r for r in rows if _has_cover(r) and r["id"] not in skip), key=lambda r: r["id"])
    if n <= 0 or not pool:
        return []
    rng = random.Random(f"salamander-landing-{day.isoformat()}")
    return [_public(r) for r in rng.sample(pool, min(n, len(pool)))]

def nyt_sections(lists, books_by_id, per_list=NYT_PER_LIST):
    sections = []
    for name, published, rows in lists:
        items = []
        for r in sorted(rows, key=lambda r: r["rank"]):
            book = books_by_id.get(r.get("book_id"))
            if book:
                items.append({"rank": r["rank"], **_public(book)})
            if len(items) >= per_list:
                break
        if items:
            sections.append({"list_name": name, "label": list_label(name), "published_date": published, "books": items})
    return sections

def _all_covered_books():
    rows, start = [], 0
    while True:
        batch = (supabase.table("books").select("id, title, author, cover_url").not_.is_("cover_url", "null")
                    .order("id").range(start, start + 999).execute().data)
        rows += batch
        if len(batch) < 1000:
            return rows
        start += 1000

def landing_payload(today=None, lists=LANDING_LISTS, per_list=NYT_PER_LIST, n=LANDING_CATALOG_SIZE):
    today = today or date.today()
    cached = []
    for name in lists:
        latest = latest_published(name)
        if not latest or not is_fresh(latest, today, max_age_for(name)):
            continue
        rows = (supabase.table("bestseller_rankings").select("rank, book_id").eq("list_name", name)
                    .eq("published_date", latest).order("rank").execute().data)
        cached.append((name, latest, rows))
    wanted = list({r["book_id"] for _, _, rows in cached for r in rows if r.get("book_id")})
    books_by_id = {}
    for i in range(0, len(wanted), 100):
        for b in supabase.table("books").select("id, title, author, cover_url").in_("id", wanted[i:i + 100]).execute().data:
            books_by_id[b["id"]] = b
    sections = nyt_sections(cached, books_by_id, per_list)
    shown = {b["id"] for s in sections for b in s["books"]}
    return {
        "date": today.isoformat(),
        "catalog": pick_daily(_all_covered_books(), today, n, exclude_ids=shown),
        "nyt": {"attribution": NYT_ATTRIBUTION, "lists": sections},
    }