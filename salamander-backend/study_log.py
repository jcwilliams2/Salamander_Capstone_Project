KINDS = ("personalized", "diversity", "checkpoint")

CHECKPOINTS = (1, 2, 3, 5, 7, 10)

def history_snapshot(status_rows, vote_rows):
    votes = {r["book_id"]: r["vote"] for r in vote_rows}
    seen = {}
    for r in status_rows:
        seen[r["book_id"]] = {"b": str(r["book_id"]), "s": r["status"], "v": votes.get(r["book_id"], 0)}
    for book_id, vote in votes.items():
        if book_id not in seen:
            seen[book_id] = {"b": str(book_id), "s": None, "v": vote}
    return sorted(seen.values(), key=lambda item: item["b"])


def checkpoint_due(n_logged, already_saved):
    return n_logged in CHECKPOINTS and n_logged not in already_saved


def shown_ids(recs):
    return [str(r["id"]) for r in (recs or []) if isinstance(r, dict) and r.get("id")]


def build_impression_row(user_id, arm, kind, recs, explore, strategy, source, status_rows, vote_rows):
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {KINDS}")
    logged = history_snapshot(status_rows, vote_rows)
    return {
        "user_id": str(user_id),
        "kind": kind,
        "arm": arm,
        "explore": None if explore is None else round(float(explore), 4),
        "strategy": strategy,
        "source": source,
        "n_logged": len(logged),
        "logged": logged,
        "book_ids": shown_ids(recs),
    }