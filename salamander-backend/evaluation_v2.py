import argparse
import csv
import gzip
import hashlib
import json
import math
import os
import platform
import sys
import time
from datetime import datetime, timezone

import numpy as np
import scipy
from scipy.stats import spearmanr, t as t_dist, ttest_rel, wilcoxon

import evaluation as ev
from collaborative import CF_SCORING, blend_alpha, blend_scores, cf_preference, rank_cf
from recommend import compute_user_centroids, explore_rerank, intra_list_distance

K = ev.K
POOL = ev.POOL
RELEVANCE = "liked"  # "liked" = the app's definition (finished or reading, not thumbs-down); "strict" = finished AND thumbs-up only
ALPHA = ev.ALPHA
PAIRS = ev.PAIRS
LEGACY = ("collab_legacy", "hybrid_legacy")
DIAG_PAIRS = [("collaborative", "collab_legacy"), ("hybrid", "hybrid_legacy"), ("collab_legacy", "content"), ("hybrid_legacy", "content")]
DEPTHS = (0, 1, 2, 5, 10)
COLD_DEPTHS = (0, 1, 2)
MIN_HIDDEN = 3
EXPLORE_GRID = (0.0, 0.35, 0.7)  # the three slider positions in exploreLevels.js: Familiar, Balanced, Adventurous
DEFAULT_EXPLORE = 0.0  # the app starts on Familiar
N_SEEDS = 20
BASE_SEED = 2026
TRAIN_READERS = 200
TEST_READERS = 300
N_PERMUTATIONS = 10_000
EXACT_LIMIT = 16
LATENT_DIM = 8
MIN_GENRE_BOOKS = 5
STATUS_SHARES = {"want_to_read": 0.15, "reading": 0.05}
DNF_SHARE_OF_REST = 0.125
FINISHED_UP, FINISHED_DOWN = 0.50, 0.10
RESULTS_ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "evaluation_runs")

SCENARIOS = {
    "A_popularity_heavy": dict(label="popularity-heavy", pop_exp=0.8, beta=1.0, genre_share=0.7),
    "B_balanced": dict(label="balanced", pop_exp=0.5, beta=1.5, genre_share=0.5),
    "C_taste_heavy": dict(label="taste-heavy", pop_exp=0.3, beta=2.0, genre_share=0.3),
}
PRIMARY = "B_balanced"


def configure(k=10, relevance="liked"):
    global K, POOL, RELEVANCE
    K, POOL, RELEVANCE = int(k), int(k) * 6, relevance


def zscore(x):
    sd = float(np.std(x))
    return (x - np.mean(x)) / sd if sd > 0 else np.zeros_like(x, dtype=float)


class World:

    def __init__(self, catalog, seed, scenario):
        self.ids = [b["id"] for b in catalog]
        self.n = len(self.ids)
        rng = np.random.default_rng([seed, 11])
        members = {}
        for i, b in enumerate(catalog):
            for g in b.get("genre_tags") or []:
                members.setdefault(g, []).append(i)
        self.genres = sorted(g for g, m in members.items() if len(m) >= MIN_GENRE_BOOKS)
        self.G = np.zeros((self.n, len(self.genres)))
        for j, g in enumerate(self.genres):
            self.G[members[g], j] = 1.0
        counts = self.G.sum(axis=0)
        self.genre_prior = np.sqrt(counts) / np.sqrt(counts).sum()
        proto = rng.standard_normal((len(self.genres), LATENT_DIM))
        tags = np.maximum(self.G.sum(axis=1, keepdims=True), 1.0)
        self.L = (self.G @ proto) / tags + 0.8 * rng.standard_normal((self.n, LATENT_DIM))
        self.pop = (rng.permutation(self.n) + 1.0) ** (-scenario["pop_exp"])
        self.scenario = scenario
        self.genre_centroids = {}

    def attach_embeddings(self, raw):
        for j, g in enumerate(self.genres):
            rows = np.flatnonzero(self.G[:, j])
            self.genre_centroids[g] = raw[rows].mean(axis=0)


def make_reader(world, rng):
    sc = world.scenario
    n_genres = len(world.genres)
    home = rng.choice(n_genres, size=min(int(rng.integers(1, 4)), n_genres), replace=False, p=world.genre_prior)
    taste = np.zeros(n_genres)
    taste[home] = rng.dirichlet(np.ones(len(home)))
    genre_aff = world.G @ taste
    latent_aff = world.L @ rng.standard_normal(LATENT_DIM) / math.sqrt(LATENT_DIM)
    aff = zscore(sc["genre_share"] * zscore(genre_aff) + (1 - sc["genre_share"]) * zscore(latent_aff))
    weight = world.pop * np.exp(sc["beta"] * np.clip(aff, -3, 3))
    n_books = min(int(rng.integers(15, 61)), world.n - 1)
    chosen = rng.choice(world.n, size=n_books, replace=False, p=weight / weight.sum())

    status = {}
    shuffled = [int(i) for i in rng.permutation(chosen)]
    n_wtr = round(STATUS_SHARES["want_to_read"] * n_books)
    n_reading = round(STATUS_SHARES["reading"] * n_books)
    for i in shuffled[:n_wtr]:
        status[i] = "want_to_read"
    for i in shuffled[n_wtr:n_wtr + n_reading]:
        status[i] = "reading"
    rest = shuffled[n_wtr + n_reading:]
    noisy = {i: aff[i] + rng.normal(0, 0.8) for i in rest}
    by_noisy = sorted(rest, key=lambda i: noisy[i])
    n_dnf = round(DNF_SHARE_OF_REST * len(rest))
    for i in by_noisy[:n_dnf]:
        status[i] = "dnf"
    finished = by_noisy[n_dnf:]
    for i in finished:
        status[i] = "finished"
    vote = {i: 0 for i in status}
    for i in by_noisy[:n_dnf]:
        vote[i] = -1 if rng.random() < 0.4 else 0
    ranked = sorted(finished, key=lambda i: noisy[i])
    n_down = round(FINISHED_DOWN * len(ranked))
    n_up = round(FINISHED_UP * len(ranked))
    for i in ranked[:n_down]:
        vote[i] = -1
    for i in ranked[len(ranked) - n_up:]:
        vote[i] = 1

    log = {world.ids[i]: (status[i], vote[i]) for i in status}
    liked = [i for i in status if cf_preference(status[i], vote[i]) > 0]
    stated = []
    for g in np.argsort(-taste)[:len(home)]:
        stated.append(world.genres[int(g)] if rng.random() < 0.9 else world.genres[int(rng.integers(n_genres))])
    strong = [i for i in status if status[i] == "finished" and vote[i] == 1]
    return {"log": log, "status": status, "vote": vote, "liked": sorted(liked), "strong": sorted(strong), "aff": aff, "stated": stated}


def make_readers(world, n, rng):
    return [make_reader(world, rng) for _ in range(n)]


def mmr(cands, rec, div, ctx, explore, k=None):
    k = K if k is None else k
    explore = min(max(float(explore), 0.0), 1.0)
    if explore == 0 or len(cands) <= k:
        return list(cands[:k])
    V = ctx.unit[cands]
    ru = rec / np.linalg.norm(rec)
    au = ru if div is None else div / np.linalg.norm(div)
    rel = V @ ru
    nov = 1.0 - V @ au
    S = V @ V.T
    alive = np.ones(len(cands), dtype=bool)
    red = np.zeros(len(cands))
    chosen = []
    for step in range(min(k, len(cands))):
        score = np.where(alive, (1 - explore) * rel + explore * (nov - red), -np.inf)
        j = int(np.argmax(score))
        chosen.append(j)
        alive[j] = False
        red = S[:, j].copy() if step == 0 else np.maximum(red, S[:, j])
    return [cands[j] for j in chosen]


def first_unread(order, seen, size=None):
    size = POOL if size is None else size
    out = []
    for i in order:
        i = int(i)
        if i not in seen:
            out.append(i)
            if len(out) == size:
                break
    return out


def user_centroids(visible, reader, ctx):
    books = [{"id": ctx.ids[i], "status": reader["status"][i], "embedding": ctx.raw[i]} for i in visible]
    feedback = {ctx.ids[i]: reader["vote"][i] for i in visible}
    return compute_user_centroids(books, feedback)


def rank_cf_legacy(prefs_by_id, model, exclude_ids, n):
    index, sim, ids = model["index"], model["sim"], model["ids"]
    liked = [(index[b], p) for b, p in prefs_by_id.items() if p > 0 and b in index]
    if not liked:
        return []
    cols = np.array([i for i, _ in liked])
    prefs = np.array([p for _, p in liked])
    block = sim[:, cols]
    den = np.abs(block).sum(axis=1)
    num = block @ prefs
    scores = np.divide(num, den, out=np.zeros_like(num), where=den > 0)
    skip = {index[b] for b in exclude_ids if b in index}
    out = []
    for i in np.argsort(-scores, kind="stable"):
        if den[i] <= 0 or i in skip:
            continue
        out.append((ids[i], float(scores[i]), None))
        if len(out) == n:
            break
    return out


def blended_pool(content_pool, content_scores, cf_ranked, ctx, alpha):
    cf_pool = [ctx.index[b] for b, _, _ in cf_ranked[:POOL]]
    cf_all = {ctx.index[b]: s for b, s, _ in cf_ranked}
    candidates = list(dict.fromkeys(content_pool + cf_pool))
    content = {i: float(content_scores[i]) for i in candidates}
    cf = {i: cf_all.get(i, 0.0) for i in candidates}
    return [i for i, _, _, _ in blend_scores(content, cf, alpha)]


def recommend_all(visible, reader, ctx, world, explore_levels, rng):
    seen = set(visible)
    out = {}
    unread = np.array([i for i in range(len(ctx.ids)) if i not in seen])
    pop_list = first_unread(ctx.pop_order, seen)[:K]
    out["popularity"] = {e: pop_list for e in explore_levels}
    random_list = [int(i) for i in rng.choice(unread, size=K, replace=False)]
    out["random"] = {e: random_list for e in explore_levels}
    true_score = np.log(world.pop) + world.scenario["beta"] * np.clip(reader["aff"], -3, 3)
    out["oracle"] = {e: [int(i) for i in unread[np.argsort(-true_score[unread], kind="stable")[:K]]] for e in explore_levels}

    if not visible:
        genre_vecs = [world.genre_centroids[g] for g in reader["stated"] if g in world.genre_centroids]
        seed_vec = np.mean(genre_vecs, axis=0)
        pool = first_unread(np.argsort(-(ctx.unit @ (seed_vec / np.linalg.norm(seed_vec))), kind="stable"), seen)
        out["content"] = {e: mmr(pool, seed_vec, None, ctx, e) for e in explore_levels}
        return out

    rec, div = user_centroids(visible, reader, ctx)
    if rec is None or np.linalg.norm(rec) == 0:
        return out
    content_scores = ctx.unit @ (rec / np.linalg.norm(rec))
    content_pool = first_unread(np.argsort(-content_scores, kind="stable"), seen)
    out["content"] = {e: mmr(content_pool, rec, div, ctx, e) for e in explore_levels}

    visible_ids = {ctx.ids[i] for i in visible}
    prefs = {ctx.ids[i]: cf_preference(reader["status"][i], reader["vote"][i]) for i in visible}
    ranked = rank_cf(prefs, ctx.model, exclude_ids=visible_ids, n=len(ctx.ids))
    cf_pool = [ctx.index[b] for b, _, _ in ranked[:POOL]]
    out["collaborative"] = {e: mmr(cf_pool, rec, div, ctx, e) for e in explore_levels}

    alpha = blend_alpha(sum(1 for p in prefs.values() if p > 0))
    ranked_old = rank_cf_legacy(prefs, ctx.model, visible_ids, len(ctx.ids))
    old_pool = [ctx.index[b] for b, _, _ in ranked_old[:POOL]]
    out["collab_legacy"] = {e: mmr(old_pool, rec, div, ctx, e) for e in explore_levels}
    if alpha == 0.0:
        out["hybrid"] = out["content"]
        out["hybrid_legacy"] = out["content"]
    else:
        pool = blended_pool(content_pool, content_scores, ranked, ctx, alpha)
        out["hybrid"] = {e: mmr(pool, rec, div, ctx, e) for e in explore_levels}
        pool_old = blended_pool(content_pool, content_scores, ranked_old, ctx, alpha)
        out["hybrid_legacy"] = {e: mmr(pool_old, rec, div, ctx, e) for e in explore_levels}
    return out


def list_diversity(lst, ctx):
    if len(lst) < 2:
        return 0.0
    V = ctx.unit[lst]
    S = V @ V.T
    return float(1.0 - S[np.triu_indices(len(lst), 1)].mean())


def score_list(lst, hidden, ctx):
    hits = len(set(lst) & hidden)
    return {
        "p": hits / K,
        "r": hits / len(hidden),
        "ndcg": ev.ndcg_at_k(lst, hidden, k=K),
        "hit": float(hits > 0),
        "ild": list_diversity(lst, ctx),
        "nov": float(np.mean([-math.log2(ctx.popularity[i]) for i in lst])) if lst else 0.0,
    }


METRICS = ("p", "r", "ndcg", "hit", "ild", "nov")


class Collector:
    def __init__(self):
        self.rows = {}
        self.coverage = {}

    def add(self, key, seed, scores, lst):
        cell = self.rows.setdefault(key, {m: [] for m in METRICS + ("seed",)})
        for m in METRICS:
            cell[m].append(scores[m])
        cell["seed"].append(seed)
        self.coverage.setdefault(key + (seed,), set()).update(lst)

    def arrays(self, key):
        return {m: np.array(v) for m, v in self.rows[key].items()}


def hidden_set(reader, visible):
    pool = reader["liked"] if RELEVANCE == "liked" else reader["strong"]
    return set(pool) - set(visible)


def run_seed(catalog, seed, scen_name, args, collector, log=print):
    sc = SCENARIOS[scen_name]
    world = World(catalog, seed, sc)
    rng = np.random.default_rng([seed, list(SCENARIOS).index(scen_name), 21])
    readers = make_readers(world, args.train_readers + args.test_readers, rng)
    train = {f"r{i}": r["log"] for i, r in enumerate(readers[:args.train_readers])}
    test = readers[args.train_readers:]
    ctx = ev.Context(catalog, train)
    world.attach_embeddings(ctx.raw)
    for d_i, depth in enumerate(DEPTHS):
        explores = EXPLORE_GRID if depth in COLD_DEPTHS else (DEFAULT_EXPLORE,)
        for r_i, reader in enumerate(test):
            liked = reader["liked"]
            if len(liked) < depth:
                continue
            pick_rng = np.random.default_rng([seed, list(SCENARIOS).index(scen_name), r_i, depth, 31])
            visible = sorted(int(i) for i in pick_rng.choice(liked, size=depth, replace=False)) if depth else []
            hidden = hidden_set(reader, visible)
            if len(hidden) < MIN_HIDDEN:
                continue
            lists = recommend_all(visible, reader, ctx, world, explores, np.random.default_rng([seed, r_i, depth, 41]))
            for strategy, by_explore in lists.items():
                for e, lst in by_explore.items():
                    collector.add((scen_name, depth, e, strategy), seed, score_list(lst, hidden, ctx), lst)
    return len(test)


def sign_flip_p(diff, n_perm=N_PERMUTATIONS, seed=BASE_SEED):
    nz = diff[diff != 0]
    k = len(nz)
    if k == 0:
        return 1.0
    observed = abs(nz.sum()) - 1e-9
    if k <= EXACT_LIMIT:
        signs = ((np.arange(2 ** k)[:, None] >> np.arange(k)) & 1) * 2 - 1
        return float(np.mean(np.abs(signs @ nz) >= observed))
    rng = np.random.default_rng(seed)
    nzf = nz.astype(np.float32)
    chunk = max(50, int(3_000_000 // k))
    hits, done = 0, 0
    while done < n_perm:
        size = min(chunk, n_perm - done)
        signs = (rng.integers(0, 2, size=(size, k), dtype=np.int8) * 2 - 1).astype(np.float32)
        hits += int(np.sum(np.abs(signs @ nzf) >= observed))
        done += size
    return (hits + 1) / (n_perm + 1)


def paired(a, b, n_pairs, seed=BASE_SEED):
    diff = np.round(a - b, 12)
    n = len(diff)
    differ = int(np.count_nonzero(diff))
    out = {"n": n, "mean_diff": float(diff.mean()) if n else 0.0, "differ": differ,
           "p": {"permutation": 1.0, "t": 1.0, "wilcoxon": 1.0}, "ci": (0.0, 0.0), "dz": 0.0}
    if differ:
        out["p"]["permutation"] = sign_flip_p(diff, seed=seed)
        p = float(ttest_rel(a, b).pvalue)
        out["p"]["t"] = p if not math.isnan(p) else 1.0
        try:
            out["p"]["wilcoxon"] = float(wilcoxon(a, b).pvalue)
        except ValueError:
            pass
        sd = float(diff.std(ddof=1)) if n > 1 else 0.0
        half = t_dist.ppf(0.975, n - 1) * sd / math.sqrt(n) if n > 1 else 0.0
        out["ci"] = (out["mean_diff"] - half, out["mean_diff"] + half)
        out["dz"] = out["mean_diff"] / sd if sd > 0 else 0.0
    out["adj"] = {t: min(1.0, p * n_pairs) for t, p in out["p"].items()}
    return out


def verdict(res):
    if res["differ"] == 0:
        return "identical lists"
    sig = {t: res["adj"][t] < ALPHA for t in res["adj"]}
    text = "significant" if sig["permutation"] else "not significant"
    if len(set(sig.values())) > 1:
        text += "; tests disagree"
    return text


CRIT_SEED_SHARE = 0.80  # a strategy must be ahead in at least this share of seeds


def seed_agreement_p(n_seeds, share=CRIT_SEED_SHARE):
    from scipy.stats import binom
    need = math.ceil(share * n_seeds)
    return need, float(binom.sf(need - 1, n_seeds, 0.5))


def wilson(k, n, z=1.96):
    if n == 0:
        return 0.0, 0.0
    p = k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return centre - half, centre + half


def decide(A, B, n_pairs):
    res = paired(A["ndcg"], B["ndcg"], n_pairs)
    wins, losses, n_seeds, mean_seed, half = seed_summary(A["ndcg"], B["ndcg"], A["seed"])
    sign = 1 if res["mean_diff"] > 0 else -1 if res["mean_diff"] < 0 else 0
    need, _ = seed_agreement_p(n_seeds)
    c_p = res["differ"] > 0 and res["adj"]["permutation"] < ALPHA
    c_ci = sign != 0 and sign * mean_seed - half > 0
    c_seeds = sign != 0 and (wins if sign > 0 else losses) >= need
    met = int(c_p) + int(c_ci) + int(c_seeds)
    side = "A" if sign > 0 else "B" if sign < 0 else None
    return {"winner": side if met == 3 else None, "leader": side, "met": met, "p": c_p, "ci": c_ci, "seeds": c_seeds,
            "need": need, "wins": wins, "losses": losses, "n_seeds": n_seeds, "mean_diff": res["mean_diff"],
            "adj_p": res["adj"]["permutation"]}


def seed_summary(arr_a, arr_b, seeds):
    per = []
    for s in sorted(set(seeds)):
        m = seeds == s
        per.append(float((arr_a[m] - arr_b[m]).mean()))
    per = np.array(per)
    half = t_dist.ppf(0.975, len(per) - 1) * per.std(ddof=1) / math.sqrt(len(per)) if len(per) > 1 else 0.0
    return int((per > 0).sum()), int((per < 0).sum()), len(per), float(per.mean()), float(half)


def strategies_at(depth):
    base = ["popularity", "random", "content"]
    return base if depth == 0 else base + ["collaborative", "hybrid", "collab_legacy", "hybrid_legacy"]


def pairs_at(depth, diagnostic=False):
    if depth == 0:
        return [("content", "popularity"), ("content", "random"), ("popularity", "random")]
    if diagnostic:
        return list(DIAG_PAIRS) if depth >= 3 else [p for p in DIAG_PAIRS if "hybrid" not in p[0]]
    return list(PAIRS) + [("content", "random")]


def cell_table(collector, scen, depth, explore, out):
    out(f"{'strategy':<14}{'n':>6}{'P@10':>8}{'R@10':>8}{'NDCG':>8}{'hit%':>7}{'cover':>8}{'novelty':>9}{'diversity':>10}")
    for s in strategies_at(depth) + ["oracle"]:
        key = (scen, depth, explore, s)
        if key not in collector.rows:
            continue
        a = collector.arrays(key)
        cov = np.mean([len(collector.coverage[key + (sd,)]) for sd in sorted(set(a["seed"]))]) / collector.n_books
        tag = {"oracle": "  (ceiling, uses the true read probability)", "collab_legacy": "  (old scorer, for comparison)",
               "hybrid_legacy": "  (old scorer, for comparison)"}.get(s, "")
        out(f"{s:<14}{len(a['p']):>6}{a['p'].mean():>8.3f}{a['r'].mean():>8.3f}{a['ndcg'].mean():>8.3f}"
            f"{100 * a['hit'].mean():>7.1f}{cov:>8.3f}{a['nov'].mean():>9.2f}{a['ild'].mean():>10.3f}{tag}")


def tests_table(collector, scen, depth, explore, out, rows_out, diagnostic=False):
    pairs = [p for p in pairs_at(depth, diagnostic) if all((scen, depth, explore, s) in collector.rows for s in p)]
    out(f"{'comparison':<34}{'metric':<7}{'mean diff':>10}{'95% CI':>20}{'differ':>8}{'perm p':>9}{'t p':>9}{'wilc p':>9}  seeds A>B / A<B   verdict")
    for metric in ("ndcg", "r"):
        for a, b in pairs:
            A = collector.arrays((scen, depth, explore, a))
            B = collector.arrays((scen, depth, explore, b))
            res = paired(A[metric], B[metric], len(pairs))
            win, loss, n_seeds, _, _ = seed_summary(A[metric], B[metric], A["seed"])
            label = {"r": "recall"}.get(metric, metric)
            out(f"{a + ' vs ' + b:<34}{label:<7}{res['mean_diff']:>+10.4f}"
                f"{'[%+.4f, %+.4f]' % res['ci']:>20}{res['differ']:>8}{res['adj']['permutation']:>9.4f}"
                f"{res['adj']['t']:>9.4f}{res['adj']['wilcoxon']:>9.4f}  {win:>3}/{loss:<3} of {n_seeds:<3}    {verdict(res)}")
            rows_out.append([scen, depth, explore, label, a, b, res["n"], round(res["mean_diff"], 6),
                             round(res["ci"][0], 6), round(res["ci"][1], 6), round(res["dz"], 4), res["differ"],
                             f"{res['adj']['permutation']:.6g}", f"{res['adj']['t']:.6g}", f"{res['adj']['wilcoxon']:.6g}",
                             len(pairs), win, loss, n_seeds, verdict(res)])


def sweep_table(collector, scen, depth, out):
    out(f"Diversity-control sweep at depth {depth}: NDCG@10 / diversity / novelty by exploration weight (same weight for every strategy)")
    out(f"{'strategy':<14}" + "".join(f"{'explore=%.2f' % e:>24}" for e in EXPLORE_GRID))
    for s in [x for x in strategies_at(depth) if x not in ("random",)]:
        cells = []
        for e in EXPLORE_GRID:
            a = collector.arrays((scen, depth, e, s))
            cells.append(f"{a['ndcg'].mean():.3f}/{a['ild'].mean():.3f}/{a['nov'].mean():.2f}")
        out(f"{s:<14}" + "".join(f"{c:>24}" for c in cells))
    out("Correlation of the exploration weight with list diversity and novelty (Spearman, over seed means):")
    for s in [x for x in strategies_at(depth) if x not in ("random", "popularity")]:
        xs, ild, nov = [], [], []
        for e in EXPLORE_GRID:
            a = collector.arrays((scen, depth, e, s))
            for sd in sorted(set(a["seed"])):
                m = a["seed"] == sd
                xs.append(e)
                ild.append(a["ild"][m].mean())
                nov.append(a["nov"][m].mean())
        r1 = spearmanr(xs, ild)[0]
        r2 = spearmanr(xs, nov)[0]
        out(f"  {s:<14}diversity rho = {r1:+.2f}   novelty rho = {r2:+.2f}")


def depth_curve(collector, scen, out):
    out(f"Mean NDCG@10 by number of liked books visible (default diversity setting {DEFAULT_EXPLORE:.2f})")
    out(f"{'strategy':<14}" + "".join(f"{('%d book%s' % (d, '' if d == 1 else 's')):>10}" for d in DEPTHS))
    for s in ["popularity", "random", "content", "collaborative", "hybrid", "collab_legacy", "hybrid_legacy", "oracle"]:
        cells = []
        for d in DEPTHS:
            key = (scen, d, DEFAULT_EXPLORE, s)
            cells.append(f"{collector.arrays(key)['ndcg'].mean():.3f}" if key in collector.rows else "n/a")
        out(f"{s:<14}" + "".join(f"{c:>10}" for c in cells))


def seed_ci_table(collector, scen, out):
    out(f"Seed-to-seed spread of NDCG@10 (mean of per-seed means, 95% interval over seeds), default diversity setting")
    out(f"{'strategy':<14}" + "".join(f"{('%d book%s' % (d, '' if d == 1 else 's')):>22}" for d in COLD_DEPTHS))
    for s in ["popularity", "content", "collaborative", "hybrid"]:
        cells = []
        for d in COLD_DEPTHS:
            key = (scen, d, DEFAULT_EXPLORE, s)
            if key not in collector.rows:
                cells.append("n/a")
                continue
            a = collector.arrays(key)
            per = np.array([a["ndcg"][a["seed"] == sd].mean() for sd in sorted(set(a["seed"]))])
            half = t_dist.ppf(0.975, len(per) - 1) * per.std(ddof=1) / math.sqrt(len(per)) if len(per) > 1 else 0.0
            cells.append(f"{per.mean():.3f} +/- {half:.3f}")
        out(f"{s:<14}" + "".join(f"{c:>22}" for c in cells))


def decision_table(collector, scen, out, rows_out, decisions):
    out("Decision rule (declared before the run): strategy A beats B on NDCG@%d only if ALL THREE hold: (1) adjusted sign-flip p < %.2f;" % (K, ALPHA))
    n_seeds = len({sd for key in collector.rows for sd in collector.rows[key]["seed"]})
    need, chance = seed_agreement_p(n_seeds)
    out(f"(2) the 95% interval over per-seed mean differences excludes zero; (3) A is ahead in at least {int(CRIT_SEED_SHARE * 100)}% of seeds "
        f"({need} of {n_seeds}; with no real difference that happens by chance with probability {chance:.4f}).")
    out(f"{'depth':<8}{'comparison':<34}{'adj p':>9}{'interval>0':>11}{'seeds ahead':>13}   result")
    for depth in DEPTHS:
        pairs = [p for p in pairs_at(depth) if all((scen, depth, DEFAULT_EXPLORE, s) in collector.rows for s in p)]
        for a, b in pairs:
            A = collector.arrays((scen, depth, DEFAULT_EXPLORE, a))
            B = collector.arrays((scen, depth, DEFAULT_EXPLORE, b))
            d = decide(A, B, len(pairs))
            if d["winner"]:
                result = f"{a if d['winner'] == 'A' else b} beats {b if d['winner'] == 'A' else a}"
            elif d["leader"] is None or d["met"] == 0:
                result = "no clear difference"
            else:
                result = f"no clear difference ({d['met']} of 3 criteria; leans {a if d['leader'] == 'A' else b})"
            ahead = d["wins"] if d["mean_diff"] >= 0 else d["losses"]
            out(f"{depth:<8}{a + ' vs ' + b:<34}{d['adj_p']:>9.4f}{('yes' if d['ci'] else 'no'):>11}{('%d/%d' % (ahead, d['n_seeds'])):>13}   {result}")
            winner_name = (a if d["winner"] == "A" else b) if d["winner"] else "none"
            decisions[(scen, depth, a, b)] = winner_name
            rows_out.append([scen, depth, a, b, winner_name, round(d["mean_diff"], 6), f"{d['adj_p']:.6g}", d["p"], d["ci"], d["seeds"],
                             ahead, d["n_seeds"], d["need"]])


def success_table(collector, scen, out, rows_out):
    out(f"Share of readers with at least one hidden liked book in their top {K} (hit rate), against the random-list rate, and how much of the")
    out("attainable relevance each strategy recovers (0 = random list, 1 = oracle that knows the true read probability), default diversity setting")
    out(f"{'depth':<8}{'strategy':<15}{'readers':>8}{'hit rate':>10}{'95% interval':>18}{'random':>9}{'above random':>14}{'recovered':>11}")
    for depth in DEPTHS:
        rnd = collector.arrays((scen, depth, DEFAULT_EXPLORE, "random"))
        orc = collector.arrays((scen, depth, DEFAULT_EXPLORE, "oracle"))
        floor_nd, ceil_nd = rnd["ndcg"].mean(), orc["ndcg"].mean()
        rnd_hit = rnd["hit"].mean()
        for s in [x for x in strategies_at(depth) if x not in LEGACY and x != "random"] + ["oracle"]:
            a = collector.arrays((scen, depth, DEFAULT_EXPLORE, s))
            n, k = len(a["hit"]), int(a["hit"].sum())
            lo, hi = wilson(k, n)
            above = lo > rnd_hit
            share = (a["ndcg"].mean() - floor_nd) / (ceil_nd - floor_nd) if ceil_nd > floor_nd else float("nan")
            out(f"{depth:<8}{s:<15}{n:>8}{100 * k / n:>9.1f}%{'[%.1f%%, %.1f%%]' % (100 * lo, 100 * hi):>18}{100 * rnd_hit:>8.1f}%"
                f"{('yes' if above else 'no'):>14}{share:>11.2f}")
            rows_out.append([scen, depth, s, n, k, round(k / n, 6), round(lo, 6), round(hi, 6), round(rnd_hit, 6), above, round(share, 4)])


def robustness_table(decisions, scenarios, out):
    out("Do the decisions hold in all generator settings? (the winner under each setting; 'none' = no clear difference)")
    out(f"{'depth':<8}{'comparison':<34}" + "".join(f"{s.split('_')[0]:>16}" for s in scenarios) + "   same in all")
    keys = sorted({(d, a, b) for (_, d, a, b) in decisions}, key=lambda k: (DEPTHS.index(k[0]), k[1], k[2]))
    for depth, a, b in keys:
        got = [decisions.get((s, depth, a, b), "n/a") for s in scenarios]
        out(f"{depth:<8}{a + ' vs ' + b:<34}" + "".join(f"{g:>16}" for g in got) + f"   {'yes' if len(set(got)) == 1 else 'NO'}")


def load_catalog():
    from recommend import get_catalog_with_embeddings
    return [b for b in get_catalog_with_embeddings() if b.get("embedding") is not None]


def save_outputs(run_dir, lines, config, collector, sig_rows, decision_rows=(), success_rows=()):
    with open(os.path.join(run_dir, "results.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    with open(os.path.join(run_dir, "config.json"), "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2)
    with open(os.path.join(run_dir, "significance_tests.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "depth", "explore", "metric", "a", "b", "readers", "mean_diff", "ci_low", "ci_high", "cohen_dz",
                    "readers_differ", "perm_adj_p", "t_adj_p", "wilcoxon_adj_p", "pairs_in_family", "seeds_a_ahead", "seeds_b_ahead",
                    "seeds", "verdict"])
        w.writerows(sig_rows)
    with open(os.path.join(run_dir, "decision_criteria.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "depth", "a", "b", "winner", "mean_diff", "adj_p", "p_below_05", "interval_excludes_zero",
                    "seed_share_met", "seeds_for_leader", "seeds", "seeds_needed"])
        w.writerows(decision_rows)
    with open(os.path.join(run_dir, "success_rates.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "depth", "strategy", "readers", "readers_with_hit", "hit_rate", "ci_low", "ci_high",
                    "random_hit_rate", "above_random", "share_of_attainable_relevance"])
        w.writerows(success_rows)
    with open(os.path.join(run_dir, "summary.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "depth", "explore", "strategy", "readers", "precision", "recall", "ndcg", "hit_rate", "coverage", "novelty", "diversity"])
        for (scen, depth, e, s), cell in sorted(collector.rows.items(), key=lambda kv: (kv[0][0], kv[0][1], kv[0][2], kv[0][3])):
            a = collector.arrays((scen, depth, e, s))
            seeds = sorted(set(a["seed"]))
            cov = np.mean([len(collector.coverage[(scen, depth, e, s, sd)]) for sd in seeds]) / collector.n_books
            w.writerow([scen, depth, e, s, len(a["p"])] + [round(float(a[m].mean()), 6) for m in ("p", "r", "ndcg", "hit")]
                       + [round(float(cov), 6), round(float(a["nov"].mean()), 4), round(float(a["ild"].mean()), 6)])
    with open(os.path.join(run_dir, "seed_level.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "depth", "explore", "strategy", "seed", "readers", "ndcg", "recall", "hit_rate"])
        for (scen, depth, e, s) in sorted(collector.rows):
            a = collector.arrays((scen, depth, e, s))
            for sd in sorted(set(a["seed"])):
                m = a["seed"] == sd
                w.writerow([scen, depth, e, s, sd, int(m.sum()), round(float(a["ndcg"][m].mean()), 6),
                            round(float(a["r"][m].mean()), 6), round(float(a["hit"][m].mean()), 6)])
    with gzip.open(os.path.join(run_dir, "per_reader_scores.csv.gz"), "wt", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "depth", "explore", "strategy", "seed", "reader_position"] + list(METRICS))
        for (scen, depth, e, s) in sorted(collector.rows):
            if e != DEFAULT_EXPLORE:
                continue
            a = collector.arrays((scen, depth, e, s))
            for i in range(len(a["p"])):
                w.writerow([scen, depth, e, s, int(a["seed"][i]), i] + [round(float(a[m][i]), 6) for m in METRICS])


def run(args):
    started = datetime.now()
    lines = []
    configure(args.k, args.relevance)

    def out(text=""):
        print(text, flush=True)
        lines.append(text)

    catalog = load_catalog()
    seeds = [BASE_SEED + i for i in range(args.seeds)]
    scenarios = list(SCENARIOS) if args.scenario == "all" else [args.scenario]
    collector = Collector()
    collector.n_books = len(catalog)

    out("T35 v2")
    out(f"Collaborative scoring in this run: {CF_SCORING}")
    out(f"Run: {started.strftime('%Y-%m-%d %H:%M:%S')} | {len(seeds)} seeds from {seeds[0]} | catalog {len(catalog)} books | K={K}")
    out("LIMITATION: every reader is simulated. The settings below differ in how strongly genre taste, hidden taste")
    out("factors and popularity drive what a reader picks. They test whether a conclusion survives a change in the")
    out("simulation's assumptions; they are not evidence about real readers. The user study is the test on real readers.")
    out(f"Per seed: {args.train_readers} training readers (the deployed app trains on 200 synthetic peers) and {args.test_readers} test readers.")
    out("Test readers show 0, 1, 2, 5 or 10 of their liked books; every other liked book is hidden and is the target.")
    if RELEVANCE == "liked":
        out("A book counts as liked as in the app: finished or reading and not given a thumbs-down (a neutral finished book counts).")
    else:
        out("ROBUSTNESS RUN: a book counts as liked only if the reader finished it AND gave it a thumbs-up (stricter than the app).")
    if K != ev.K:
        out(f"ROBUSTNESS RUN: lists have {K} books instead of {ev.K}.")
    out("Hybrid uses the app's depth-based weight, which is 0 below 3 liked books: at 0-2 books hybrid IS content ('identical lists').")
    out("At 0 books there is no history, so 'content' is the app's genre-onboarding path (the reader's stated genres).")
    out("The random row is the floor; the oracle row (ranks by the generator's true read probability: popularity weight x taste) is a ceiling and not a recommender anyone can run.")
    out("Collaborative scoring is the corrected one in collaborative.py (summed similarity x preference). collab_legacy / hybrid_legacy re-run the")
    out("scorer used until 2026-12-23 (similarity-normalised average, many tied scores) so the before/after effect can be reported.")
    out("The legacy rows are comparison rows and are kept out of the main tests.")
    out("The three exploration weights are the app's slider positions (Familiar 0, Balanced 0.35, Adventurous 0.7); the app starts on Familiar.")
    out("Collaborative filtering ignores the exploration slider in the live app; here the same re-ranker is applied to it so that")
    out("all strategies are compared at the same diversity setting.")
    out("")

    t0 = time.time()
    for scen in scenarios:
        for n_done, seed in enumerate(seeds, 1):
            run_seed(catalog, seed, scen, args, collector)
            if n_done % 5 == 0 or n_done == len(seeds):
                print(f"  {scen}: {n_done}/{len(seeds)} seeds done ({time.time() - t0:.0f}s)", flush=True)

    sig_rows, decision_rows, success_rows, decisions = [], [], [], {}
    for scen in scenarios:
        sc = SCENARIOS[scen]
        out("=" * 118)
        tag = " (PRIMARY)" if scen == PRIMARY else " (sensitivity)"
        out(f"Setting {scen}{tag}: {sc['label']} | genre share of taste {sc['genre_share']} | taste strength {sc['beta']} | popularity exponent {sc['pop_exp']}")
        out("=" * 118)
        for depth in COLD_DEPTHS:
            out()
            out(f"-- {depth} liked book{'' if depth == 1 else 's'} visible, default diversity setting (exploration weight {DEFAULT_EXPLORE:.2f}) --")
            cell_table(collector, scen, depth, DEFAULT_EXPLORE, out)
        out()
        depth_curve(collector, scen, out)
        out()
        seed_ci_table(collector, scen, out)
        out()
        success_table(collector, scen, out, success_rows)
        out()
        decision_table(collector, scen, out, decision_rows, decisions)
        out()
        out(f"Paired tests, every strategy pair at the SAME diversity setting (adjusted p = p x pairs in that cell, capped at 1; seeds A>B counts seeds whose mean favors A)")
        for depth in DEPTHS:
            settings = EXPLORE_GRID if depth in COLD_DEPTHS else (DEFAULT_EXPLORE,)
            for e in settings:
                out()
                out(f"-- {depth} liked book{'' if depth == 1 else 's'}, exploration weight {e:.2f} --")
                tests_table(collector, scen, depth, e, out, sig_rows)
        out()
        out("-- Before / after: corrected collaborative scoring vs the legacy scorer (family of 4 comparisons, default diversity setting) --")
        for depth in (1, 2, 5, 10):
            out()
            out(f"{depth} liked book{'' if depth == 1 else 's'}:")
            tests_table(collector, scen, depth, DEFAULT_EXPLORE, out, sig_rows, diagnostic=True)
        for depth in (1, 2):
            out()
            sweep_table(collector, scen, depth, out)
        out()
    if len(scenarios) > 1:
        out("=" * 118)
        robustness_table(decisions, scenarios, out)
        out()
    out(f"The permutation test uses {N_PERMUTATIONS:,} random sign flips, so its smallest possible p is about 1/{N_PERMUTATIONS + 1:,} before adjustment;")
    out("the paired t and Wilcoxon columns show how much smaller a very small p really is.")
    out("Multiple comparisons: p-values are adjusted within each cell. The paired tests treat readers as independent; readers of one seed")
    out("share a catalog and a collaborative model, so 'seeds A>B' is reported next to each test as a check that does not rely on that.")

    config = {
        "started_local": started.isoformat(timespec="seconds"),
        "seeds": seeds, "scenarios": {k: SCENARIOS[k] for k in scenarios}, "primary": PRIMARY,
        "train_readers": args.train_readers, "test_readers": args.test_readers,
        "depths": list(DEPTHS), "cold_start_depths": list(COLD_DEPTHS), "min_hidden": MIN_HIDDEN,
        "explore_grid": list(EXPLORE_GRID), "default_explore": DEFAULT_EXPLORE, "k": K, "candidate_pool": POOL,
        "permutations": N_PERMUTATIONS, "alpha": ALPHA,
        "catalog_books": len(catalog), "content_fingerprint": ev.content_fingerprint(catalog),
        "relevance": RELEVANCE, "decision_seed_share": CRIT_SEED_SHARE,
        "cf_scoring": CF_SCORING, "git_commit": ev.git_commit(), "python": platform.python_version(),
        "numpy": np.__version__, "scipy": scipy.__version__,
    }
    label = "v2" + ("" if (K == ev.K and RELEVANCE == "liked") else f"_k{K}_{RELEVANCE}")
    run_dir = ev.make_run_dir(RESULTS_ROOT, started.strftime("%Y-%m-%d_%H%M%S"), label)
    save_outputs(run_dir, lines, config, collector, sig_rows, decision_rows, success_rows)
    print(f"\n(this run was saved in {run_dir})")


def _toy_catalog(n=150, dim=16, seed=0):
    rng = np.random.default_rng(seed)
    names = ["fantasy", "mystery", "romance", "history", "science", "horror", "poetry", "travel"]
    centers = {g: rng.standard_normal(dim) for g in names}
    catalog = []
    for i in range(n):
        tags = [str(t) for t in rng.choice(names, size=int(rng.integers(1, 3)), replace=False)]
        emb = sum(centers[t] for t in tags) / len(tags) + 0.5 * rng.standard_normal(dim)
        catalog.append({"id": f"b{i:03d}", "genre_tags": tags, "embedding": emb.tolist()})
    return catalog


def selftest():
    results = []

    def check(label, ok):
        print(f" {label}: {'OK' if ok else 'FAIL'}")
        results.append(bool(ok))

    print("T35 v2: self-test of the new evaluation (no database needed)")
    configure(10, "liked")
    catalog = _toy_catalog()
    sc = SCENARIOS[PRIMARY]
    world = World(catalog, 1, sc)
    readers = make_readers(world, 60, np.random.default_rng(5))
    again = make_readers(World(catalog, 1, sc), 60, np.random.default_rng(5))
    check("the same seed gives the same simulated readers", [r["log"] for r in readers] == [r["log"] for r in again])
    check("every log uses valid statuses and votes",
          all(s in ("finished", "reading", "dnf", "want_to_read") and v in (-1, 0, 1) for r in readers for s, v in r["log"].values()))
    sizes = [len(r["log"]) for r in readers]
    check("reader histories are 15 to 60 books", min(sizes) >= 15 and max(sizes) <= 60)
    share = {s: np.mean([sum(1 for x in r["status"].values() if x == s) / len(r["status"]) for r in readers])
             for s in ("finished", "dnf", "want_to_read", "reading")}
    check("status shares are close to 70 / 10 / 15 / 5 percent",
          abs(share["finished"] - 0.70) < 0.04 and abs(share["dnf"] - 0.10) < 0.03 and abs(share["want_to_read"] - 0.15) < 0.03 and abs(share["reading"] - 0.05) < 0.03)
    fin = [r["vote"][i] for r in readers for i, s in r["status"].items() if s == "finished"]
    check("finished votes are about 50 / 40 / 10 percent up / neutral / down",
          abs(np.mean(np.array(fin) == 1) - 0.5) < 0.05 and abs(np.mean(np.array(fin) == -1) - 0.10) < 0.04)
    read_aff = np.mean([np.mean([r["aff"][i] for i in r["status"]]) for r in readers])
    check("taste matters: books a reader picked have clearly higher affinity than the catalog average", read_aff > 0.5)
    liked_aff = np.mean([np.mean([r["aff"][i] for i in r["liked"]]) for r in readers])
    dnf_aff = np.mean([np.mean([r["aff"][i] for i, s in r["status"].items() if s == "dnf"]) for r in readers if "dnf" in r["status"].values()])
    check("liked books have higher affinity than did-not-finish books", liked_aff > dnf_aff)

    train = {f"r{i}": r["log"] for i, r in enumerate(readers[:40])}
    ctx = ev.Context(catalog, train)
    world.attach_embeddings(ctx.raw)

    rng = np.random.default_rng(3)
    cands = [int(i) for i in rng.choice(len(catalog), size=40, replace=False)]
    rec, div = ctx.raw[3], ctx.raw[7] + 0.1
    ok = True
    for e in (0.0, 0.25, 0.5, 1.0):
        pool = [{"id": ctx.ids[i], "embedding": ctx.raw[i]} for i in cands]
        theirs = [c["id"] for c in explore_rerank(pool, rec, div, K, e)]
        mine = [ctx.ids[i] for i in mmr(cands, rec, div, ctx, e)]
        ok = ok and theirs == mine
    check("the vectorised exploration re-ranker returns the same lists as recommend.explore_rerank", ok)
    lst = cands[:K]
    check("list diversity matches recommend.intra_list_distance",
          abs(list_diversity(lst, ctx) - intra_list_distance([ctx.raw[i] for i in lst])) < 1e-9)

    r0 = readers[41]
    depth_hidden = []
    for depth in (0, 1, 2, 5):
        liked = r0["liked"]
        pick = np.random.default_rng(depth).choice(liked, size=depth, replace=False) if depth else []
        visible = sorted(int(i) for i in pick)
        hidden = set(liked) - set(visible)
        depth_hidden.append(not (hidden & set(visible)) and len(hidden) == len(liked) - depth and all(cf_preference(r0["status"][i], r0["vote"][i]) > 0 for i in visible))
        lists = recommend_all(visible, r0, ctx, world, (0.0, 1.0), np.random.default_rng(1))
        depth_hidden.append(all(len(set(l) & set(visible)) == 0 and len(l) == K for by_e in lists.values() for l in by_e.values()))
    check("visible books are liked, never hidden and never recommended; every list has K books", all(depth_hidden))
    l1 = recommend_all([r0["liked"][0]], r0, ctx, world, (0.0, 0.5), np.random.default_rng(1))
    check("below 3 liked books the hybrid lists are identical to the content lists",
          l1["hybrid"] == l1["content"])
    few = recommend_all([], r0, ctx, world, (0.0,), np.random.default_rng(1))
    check("with no history only popularity, random, oracle and the genre-onboarding content path run",
          set(few) == {"popularity", "random", "oracle", "content"})
    many = recommend_all(r0["liked"][:8], r0, ctx, world, (0.0, 0.5), np.random.default_rng(1))
    differs = 0
    for r in readers[40:60]:
        lists8 = recommend_all(r["liked"][:8], r, ctx, world, (0.0,), np.random.default_rng(1))
        differs += lists8["hybrid"][0.0] != lists8["content"][0.0]
    check("at 8 liked books the blend weight is above 0 and the hybrid lists differ from the content lists for most readers",
          blend_alpha(8) > 0 and differs >= 10)
    check("raising the exploration weight raises mean list diversity for the content strategy",
          np.mean([list_diversity(recommend_all(r["liked"][:5], r, ctx, world, (0.0, 1.0), np.random.default_rng(1))["content"][1.0], ctx)
                   - list_diversity(recommend_all(r["liked"][:5], r, ctx, world, (0.0, 1.0), np.random.default_rng(1))["content"][0.0], ctx)
                   for r in readers[40:55]]) > 0)

    pref8 = {ctx.ids[i]: cf_preference(r0["status"][i], r0["vote"][i]) for i in r0["liked"][:5]}
    seen8 = {ctx.ids[i] for i in r0["liked"][:5]}
    old_rank = rank_cf_legacy(pref8, ctx.model, seen8, len(ctx.ids))
    new_rank = rank_cf(pref8, ctx.model, exclude_ids=seen8, n=len(ctx.ids))
    ties_old = sum(1 for _, s, _ in old_rank if abs(s - old_rank[0][1]) < 1e-12)
    ties_new = sum(1 for _, s, _ in new_rank if abs(s - new_rank[0][1]) < 1e-12)
    check("the legacy scorer ties many books at the top and the corrected scorer does not", ties_old > 3 and ties_new <= 2)

    oracle_hits, random_hits, trials = 0.0, 0.0, 0
    for r in readers[40:60]:
        pick = sorted(int(i) for i in np.random.default_rng(9).choice(r["liked"], size=2, replace=False))
        hidden = set(r["liked"]) - set(pick)
        lists = recommend_all(pick, r, ctx, world, (0.0,), np.random.default_rng(trials))
        oracle_hits += len(set(lists["oracle"][0.0]) & hidden)
        random_hits += len(set(lists["random"][0.0]) & hidden)
        trials += 1
    check("the oracle ceiling finds clearly more hidden books than a random list", oracle_hits > 2 * max(random_hits, 1))

    orc_hits = taste_hits = pop_hits = 0
    for t, r in enumerate(readers[40:70]):
        pick = sorted(int(i) for i in np.random.default_rng(11).choice(r["liked"], size=2, replace=False))
        hidden = set(r["liked"]) - set(pick)
        lists = recommend_all(pick, r, ctx, world, (0.0,), np.random.default_rng(t))
        unread_ = np.array([i for i in range(len(ctx.ids)) if i not in set(pick)])
        taste_list = [int(i) for i in unread_[np.argsort(-r["aff"][unread_], kind="stable")[:K]]]
        orc_hits += len(set(lists["oracle"][0.0]) & hidden)
        taste_hits += len(set(taste_list) & hidden)
        pop_hits += len(set(lists["popularity"][0.0]) & hidden)
    check("the oracle ceiling finds at least as many hidden books as a taste-only ranking and as the popularity list",
          orc_hits >= taste_hits and orc_hits >= pop_hits)

    strong_ok = all(set(r["strong"]) <= set(r["liked"]) and all(r["status"][i] == "finished" and r["vote"][i] == 1 for i in r["strong"]) for r in readers)
    check("strict relevance: thumbs-up finished books are a subset of the liked books", strong_ok and any(len(r["strong"]) < len(r["liked"]) for r in readers))
    configure(10, "strict")
    rs = readers[45]
    vis = rs["liked"][:2]
    check("strict relevance hides only thumbs-up books and never a visible one",
          hidden_set(rs, vis) <= set(rs["strong"]) and not (hidden_set(rs, vis) & set(vis)))
    configure(5, "liked")
    five_lists = recommend_all(readers[41]["liked"][:3], readers[41], ctx, world, (0.0, 0.7), np.random.default_rng(1))
    check("with K = 5 every list has 5 books", all(len(l) == 5 for by_e in five_lists.values() for l in by_e.values()))
    check("with K = 5 a perfect list scores precision 1", abs(score_list(sorted(readers[41]["liked"])[:5], set(readers[41]["liked"]), ctx)["p"] - 1.0) < 1e-12)
    configure(10, "liked")

    check("Wilson interval matches the known value for 5 of 10 (0.237 to 0.763)",
          abs(wilson(5, 10)[0] - 0.2366) < 0.002 and abs(wilson(5, 10)[1] - 0.7634) < 0.002)
    need20, chance20 = seed_agreement_p(20)
    check("80% of 20 seeds is 16, and 16 or more by chance has probability 0.0059", need20 == 16 and abs(chance20 - 0.0059) < 0.0002)
    seeds10 = np.repeat(np.arange(10), 20)
    ones = {"ndcg": np.full(200, 0.5) + np.random.default_rng(1).normal(0, 0.01, 200), "seed": seeds10}
    zeros = {"ndcg": np.zeros(200), "seed": seeds10}
    d_clear = decide(ones, zeros, 6)
    check("decision rule: a clear, consistent gap is a win for A and the reverse is a win for B",
          d_clear["winner"] == "A" and decide(zeros, ones, 6)["winner"] == "B")
    check("decision rule: identical strategies give no winner", decide(zeros, zeros, 6)["winner"] is None)
    mixed = {"ndcg": np.where(np.isin(seeds10, [0, 1, 2, 3, 4]), 0.5, -0.1) + np.random.default_rng(2).normal(0, 0.01, 200), "seed": seeds10}
    d_mixed = decide(mixed, zeros, 6)
    check("decision rule: a gap that favors A in only half of the seeds is not a win even if the average is positive",
          d_mixed["winner"] is None and d_mixed["mean_diff"] > 0 and not d_mixed["seeds"])

    a = np.array([0.1, 0.2, 0.3, 0.4, 0.5, 0.0])
    res = paired(a, np.zeros(6), 1)
    check("exact sign-flip p matches the hand count (5 nonzero differences: 2 of 32)", abs(res["p"]["permutation"] - 2 / 32) < 1e-12 and res["differ"] == 5)
    same = paired(a, a, 6)
    check("identical scores give zero difference, p of 1 and the verdict 'identical lists'", same["mean_diff"] == 0 and verdict(same) == "identical lists")
    big = paired(np.array([0.5] * 300 + [0.0] * 100), np.zeros(400), 6)
    check("a large one-sided gap is significant after correction in all three tests", verdict(big) == "significant" and all(p < ALPHA for p in big["adj"].values()))
    rng = np.random.default_rng(4)
    noise = rng.normal(0, 1, 4000)
    check("pure noise is not significant in a large paired sample (all three tests)",
          min(paired(noise, np.zeros(4000), 1)["adj"].values()) > 0.01)
    wins, losses, n_seeds, mean, half = seed_summary(np.array([1, 1, 0, 0, 2, 2.0]), np.zeros(6), np.array([1, 1, 2, 2, 3, 3]))
    check("seed-level summary counts seeds in favour of A", (wins, losses, n_seeds) == (2, 0, 3))

    c = Collector()
    c.n_books = len(catalog)
    c.add(("s", 1, 0.0, "x"), 1, {m: 0.5 for m in METRICS}, [1, 2, 3])
    c.add(("s", 1, 0.0, "x"), 1, {m: 0.5 for m in METRICS}, [3, 4])
    check("coverage counts distinct books across a seed's lists", len(c.coverage[("s", 1, 0.0, "x", 1)]) == 4)

    import tempfile
    with tempfile.TemporaryDirectory() as root:
        args = argparse.Namespace(train_readers=60, test_readers=40)
        col = Collector()
        col.n_books = len(catalog)
        n = run_seed(catalog, 7, PRIMARY, args, col)
        check("one full seed runs end to end on the toy catalog", n == 40 and (PRIMARY, 0, 0.0, "popularity") in col.rows and (PRIMARY, 10, 0.0, "hybrid") in col.rows)
        sizes = {len(v["p"]) for k, v in col.rows.items() if k[1] == 2 and k[2] == 0.0}
        check("every strategy is scored on the same readers (needed for paired tests)", len(sizes) == 1)
        d = os.path.join(root, "run")
        os.makedirs(d)
        sig = []
        tests_table(col, PRIMARY, 2, 0.0, lambda *_: None, sig)
        dec, suc, decs = [], [], {}
        lines_out = []
        success_table(col, PRIMARY, lambda t="": lines_out.append(t), suc)
        decision_table(col, PRIMARY, lambda t="": lines_out.append(t), dec, decs)
        robustness_table(decs, [PRIMARY], lambda t="": lines_out.append(t))
        check("the success and decision tables run and produce rows", len(suc) > 0 and len(dec) > 0 and len(lines_out) > 10)
        save_outputs(d, ["line"], {"x": 1}, col, sig, dec, suc)
        check("a saved run holds the report, settings, tests, decisions, success rates, summary, seed-level and per-reader files",
              sorted(os.listdir(d)) == ["config.json", "decision_criteria.csv", "per_reader_scores.csv.gz", "results.txt", "seed_level.csv",
                                         "significance_tests.csv", "success_rates.csv", "summary.csv"])

    failures = results.count(False)
    print(f"\n{'PASS' if failures == 0 else 'FAIL'}: {failures} mismatches")
    return failures


def parse_args(argv):
    p = argparse.ArgumentParser()
    p.add_argument("--selftest", action="store_true")
    p.add_argument("--quick", action="store_true", help="3 seeds and a small test set, to check the setup")
    p.add_argument("--seeds", type=int, default=N_SEEDS)
    p.add_argument("--train-readers", type=int, default=TRAIN_READERS)
    p.add_argument("--test-readers", type=int, default=TEST_READERS)
    p.add_argument("--scenario", default="all", choices=["all"] + list(SCENARIOS))
    p.add_argument("--k", type=int, default=ev.K, help="list length (robustness check; default %d)" % ev.K)
    p.add_argument("--relevance", default="liked", choices=["liked", "strict"],
                   help="liked = the app's definition; strict = finished AND thumbs-up only (robustness check)")
    args = p.parse_args(argv)
    if args.quick:
        args.seeds, args.test_readers = 3, 100
    return args


if __name__ == "__main__":
    arguments = parse_args(sys.argv[1:])
    if arguments.selftest:
        sys.exit(1 if selftest() else 0)
    run(arguments)