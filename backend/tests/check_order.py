"""Run the exhaustive catalog regression separately from the fast CI tests."""

from itertools import combinations, permutations

from backend.domain.planning import (
    PlanningProblem,
    PlanValidator,
    Progress,
    Recalculator,
    Scheduler,
)
from backend.main import CATALOG


def check_catalog():
    kitchen = {"burner": 4, "pot": 2, "pan": 1, "oven": 1}
    dinners = orders = 0
    for size in (2, 3):
        for dishes in combinations(CATALOG, size):
            dinners += 1
            baseline = None
            for order in permutations(dishes):
                orders += 1
                ids = tuple(recipe.id for recipe in order)
                problem = PlanningProblem(order, kitchen)
                plan = Scheduler.build(problem)
                assert PlanValidator.check(problem, plan.intervals), ids
                ends = [
                    max(slot.end for key, slot in plan.intervals.items() if key[0] == recipe_id)
                    for recipe_id in ids
                ]
                score = (max(ends), max(ends) - min(ends))
                if baseline is not None:
                    assert score == baseline, (ids, score, baseline)
                    continue
                baseline = score
                first = min(plan.intervals, key=lambda key: plan.intervals[key].start)
                assert first in plan.startable and plan.intervals[first].start == 0, ids
                progress = {first: Progress(0, plan.intervals[first].end, None)}
                running = Recalculator.recalc(problem, progress, 0)
                assert running.intervals == plan.intervals, ids
    print(f"Checked {orders} selection orders and {dinners} dinners at startup.")


if __name__ == "__main__":
    check_catalog()
