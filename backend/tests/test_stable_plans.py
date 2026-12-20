from itertools import permutations

import pytest
from backend.domain.planning import (
    PlanningProblem,
    PlanValidator,
    Progress,
    Recalculator,
    Scheduler,
)
from backend.main import CATALOG

KITCHEN = {"burner": 4, "pot": 2, "pan": 1, "oven": 1}
BY_ID = {r.id: r for r in CATALOG}


def test_order_of_selection_does_not_change_serving_time_or_steps():
    ids = ("lemon-chicken", "cheese-omelette", "greek-salad")
    reference = None
    for order in permutations(ids):
        problem = PlanningProblem([BY_ID[key] for key in order], KITCHEN)
        plan = Scheduler.build(problem)
        if reference is None:
            reference = plan.intervals
        assert plan.intervals == reference
        assert [r.id for r in problem.recipes] == list(order)
        finish = [max(v.end for k, v in plan.intervals.items() if k[0] == name) for name in ids]
        assert max(finish) <= 44 * 60
        assert max(finish) - min(finish) <= 120


@pytest.mark.parametrize(
    "ids",
    [
        ("buckwheat", "greek-salad", "syrniki"),
        ("lemon-dill-green-beans", "mashed-potatoes", "fried-mushrooms"),
    ],
)
def test_starting_at_zero_preserves_the_preview(ids):
    problem = PlanningProblem([BY_ID[key] for key in ids], KITCHEN)
    original = Scheduler.build(problem)
    first = min(original.intervals, key=lambda k: original.intervals[k].start)
    progress = {first: Progress(0, original.intervals[first].end, None)}
    running = Recalculator.recalc(problem, progress, 0)
    assert running.intervals == original.intervals
    assert first not in running.startable
    assert PlanValidator.check(problem, running.intervals)
    later = Recalculator.recalc(problem, {first: Progress(0, progress[first].due + 300, None)}, 0)
    assert later.intervals[first].end == progress[first].due + 300
