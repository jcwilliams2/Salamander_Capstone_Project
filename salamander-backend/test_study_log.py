import json

from study_log import CHECKPOINTS, build_impression_row, checkpoint_due, history_snapshot, shown_ids
from survey_items import EVALUATION_ITEM_IDS, PROFILE_ITEM_IDS, answers_are_valid


def full(ids, value=3):
    return {i: value for i in ids}


def test_old_fourteen_item_answers_are_accepted():
    assert answers_are_valid(full(EVALUATION_ITEM_IDS))


def test_nineteen_item_answers_are_accepted():
    assert answers_are_valid(full(EVALUATION_ITEM_IDS + PROFILE_ITEM_IDS))


def test_partial_profile_answers_are_rejected():
    assert not answers_are_valid(full(EVALUATION_ITEM_IDS + PROFILE_ITEM_IDS[:3]))


def test_missing_evaluation_item_is_rejected():
    assert not answers_are_valid(full(EVALUATION_ITEM_IDS[1:] + PROFILE_ITEM_IDS))


def test_unknown_item_is_rejected():
    assert not answers_are_valid({**full(EVALUATION_ITEM_IDS), "zz": 3})


def test_out_of_range_values_are_rejected():
    bad = full(EVALUATION_ITEM_IDS + PROFILE_ITEM_IDS)
    for value in (0, 6, -1):
        assert not answers_are_valid({**bad, "t1": value})


def test_true_is_not_accepted_as_an_answer():
    assert not answers_are_valid({**full(EVALUATION_ITEM_IDS), "r1": True})


def test_snapshot_merges_statuses_and_votes():
    status = [{"book_id": "b2", "status": "finished"}, {"book_id": "b1", "status": "want_to_read"}]
    votes = [{"book_id": "b2", "vote": 1}, {"book_id": "b3", "vote": -1}]
    assert history_snapshot(status, votes) == [
        {"b": "b1", "s": "want_to_read", "v": 0},
        {"b": "b2", "s": "finished", "v": 1},
        {"b": "b3", "s": None, "v": -1},
    ]


def test_snapshot_of_a_new_reader_is_empty():
    assert history_snapshot([], []) == []


def test_snapshot_does_not_change_its_inputs():
    status = [{"book_id": "b1", "status": "finished"}]
    votes = [{"book_id": "b1", "vote": 1}]
    history_snapshot(status, votes)
    assert status == [{"book_id": "b1", "status": "finished"}] and votes == [{"book_id": "b1", "vote": 1}]


def test_shown_ids_keep_order_and_skip_entries_without_an_id():
    recs = [{"id": "x"}, {"title": "no id"}, {"id": "y"}, None, {"id": ""}]
    assert shown_ids(recs) == ["x", "y"]
    assert shown_ids(None) == []


def test_row_records_the_list_the_setting_and_the_history():
    row = build_impression_row("u1", "A", "personalized", [{"id": "x"}, {"id": "y"}], 0.35, "hybrid", "model",
                               [{"book_id": "b1", "status": "finished"}], [{"book_id": "b1", "vote": 1}])
    assert row == {"user_id": "u1", "kind": "personalized", "arm": "A", "explore": 0.35, "strategy": "hybrid",
                   "source": "model", "n_logged": 1, "logged": [{"b": "b1", "s": "finished", "v": 1}],
                   "book_ids": ["x", "y"]}


def test_row_for_the_diversity_list_has_no_explore_value():
    row = build_impression_row("u1", "B", "diversity", [{"id": "x"}], None, None, None, [], [])
    assert row["explore"] is None and row["n_logged"] == 0 and row["logged"] == []


def test_row_can_be_saved_as_json():
    row = build_impression_row("u1", "B", "personalized", [{"id": "x"}], 0.7, "hybrid", "genre_seed", [], [])
    assert json.loads(json.dumps(row)) == row


def test_checkpoints_are_the_agreed_counts():
    assert CHECKPOINTS == (1, 2, 3, 5, 7, 10)


def test_checkpoint_is_due_at_each_agreed_count():
    for n in (1, 2, 3, 5, 7, 10):
        assert checkpoint_due(n, set())


def test_checkpoint_is_not_due_between_counts():
    for n in (0, 4, 6, 8, 9, 11, 25):
        assert not checkpoint_due(n, set())


def test_checkpoint_is_not_due_twice_for_the_same_count():
    assert not checkpoint_due(3, {3})
    assert checkpoint_due(3, {1, 2})


def test_checkpoint_row_is_accepted_and_keeps_the_history_count():
    row = build_impression_row("u1", "A", "checkpoint", [{"id": "x"}], 0.35, "hybrid", "model",
                               [{"book_id": "b1", "status": "finished"}], [])
    assert row["kind"] == "checkpoint" and row["n_logged"] == 1 and row["book_ids"] == ["x"]


def test_unknown_kind_is_refused():
    try:
        build_impression_row("u1", "A", "other", [], 0.0, "hybrid", "model", [], [])
    except ValueError:
        return
    raise AssertionError("expected ValueError")


if __name__ == "__main__":
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_")]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f" {name}: OK")
        except AssertionError as e:
            failed += 1
            print(f" {name}: FAIL {e}")
    print(f"\n{'PASS' if not failed else 'FAIL'}: {failed} failures of {len(tests)}")
    raise SystemExit(1 if failed else 0)