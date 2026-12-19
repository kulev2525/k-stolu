"""Exercise every dinner a user can choose from the complete catalog."""

from itertools import combinations

import pytest
from backend.domain.planning import PlanningProblem, PlanValidator, Scheduler
from backend.main import CATALOG


@pytest.mark.parametrize("count", [2, 3])
def test_catalog_dinners_have_valid_plans_and_can_start_now(count):
    kitchen = {"burner": 4, "pot": 2, "pan": 1, "oven": 1}
    for group in combinations(CATALOG, count):
        names = [recipe.id for recipe in group]
        problem = PlanningProblem(group, kitchen)
        plan = Scheduler.build(problem)
        assert PlanValidator.check(problem, plan.intervals), names
        assert any(plan.intervals[key].start == 0 for key in plan.startable), names
