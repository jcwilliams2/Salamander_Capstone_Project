EVALUATION_ITEM_IDS = ["r1", "r2", "r3", "n1", "n2", "n3", "d1", "d2", "d3", "d4", "s1", "s2", "s3", "attn"]
PROFILE_ITEM_IDS = ["t1", "t2", "t3", "t4", "t5"]
ACCEPTED_ITEM_SETS = (
    frozenset(EVALUATION_ITEM_IDS),
    frozenset(EVALUATION_ITEM_IDS + PROFILE_ITEM_IDS),
)


def answers_are_valid(answers):
    if frozenset(answers) not in ACCEPTED_ITEM_SETS:
        return False
    return all(type(value) is int and 1 <= value <= 5 for value in answers.values())