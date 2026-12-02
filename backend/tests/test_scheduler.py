from time import perf_counter

import pytest
from backend.domain.planning import (
    Interval,
    InvalidProgress,
    MissingEquipment,
    PlanningProblem,
    PlanValidator,
    Progress,
    Recalculator,
    Scheduler,
)
from backend.domain.recipes import Recipe, Step


def test_aligns_dish_finish_times_and_overlaps_passive_and_active_steps():
    baked = Recipe(
        id="baked",
        name="Запечённое блюдо",
        steps=[Step(id="make", duration_seconds=1200, active=False, equipment={"oven": 1})],
    )
    salad = Recipe(
        id="salad",
        name="Салат",
        steps=[Step(id="make", duration_seconds=300, active=True)],
    )
    problem = PlanningProblem([baked, salad], {"oven": 1})

    plan = Scheduler.build(problem)

    assert plan.intervals == {
        ("baked", "make"): Interval(0, 1200),
        ("salad", "make"): Interval(900, 1200),
    }


def test_one_burner_is_shared_even_when_two_pans_are_available():
    recipes = [
        Recipe(
            id=dish,
            name=dish,
            steps=[
                Step(id="fry", duration_seconds=60, active=False, equipment={"burner": 1, "pan": 1})
            ],
        )
        for dish in ("a", "b")
    ]

    one_burner = Scheduler.build(PlanningProblem(recipes, {"burner": 1, "pan": 2}))
    two_burners = Scheduler.build(PlanningProblem(recipes, {"burner": 2, "pan": 2}))

    assert set(one_burner.intervals.values()) == {Interval(0, 60), Interval(60, 120)}
    assert set(two_burners.intervals.values()) == {Interval(0, 60)}


def test_oven_stays_reserved_between_steps_and_validator_detects_a_conflict_in_the_gap():
    baked = Recipe(
        id="a",
        name="Первое блюдо",
        steps=[
            Step(id="heat", duration_seconds=5, active=False, equipment={"oven": 1}),
            Step(id="prep", duration_seconds=20, active=True),
            Step(
                id="bake",
                duration_seconds=10,
                active=False,
                equipment={"oven": 1},
                depends_on=["heat", "prep"],
            ),
        ],
    )
    other = Recipe(
        id="b",
        name="Второе блюдо",
        steps=[Step(id="bake", duration_seconds=10, active=False, equipment={"oven": 1})],
    )
    problem = PlanningProblem([baked, other], {"oven": 1})

    plan = Scheduler.build(problem).intervals
    assert PlanValidator.check(problem, plan)
    assert plan["a", "bake"].start >= max(plan["a", "heat"].end, plan["a", "prep"].end)
    assert (
        plan["b", "bake"].end <= plan["a", "heat"].start
        or plan["b", "bake"].start >= plan["a", "bake"].end
    )
    assert not PlanValidator.check(
        problem,
        {
            ("a", "heat"): Interval(0, 5),
            ("a", "prep"): Interval(0, 20),
            ("a", "bake"): Interval(20, 30),
            ("b", "bake"): Interval(5, 15),
        },
    )


def test_validator_rejects_overlap_of_active_steps_and_shortened_durations():
    problem = PlanningProblem(
        [
            Recipe(id=dish, name=dish, steps=[Step(id="prep", duration_seconds=10, active=True)])
            for dish in ("a", "b")
        ],
        {},
    )
    assert not PlanValidator.check(
        problem, {("a", "prep"): Interval(0, 10), ("b", "prep"): Interval(5, 15)}
    )
    assert not PlanValidator.check(
        problem, {("a", "prep"): Interval(0, 9), ("b", "prep"): Interval(9, 19)}
    )


def test_validator_rejects_waiting_after_a_step_with_an_immediate_followup():
    beans = Recipe(
        id="beans",
        name="Фасоль",
        steps=[
            Step(id="cook", duration_seconds=10, active=False, immediate_followup="drain"),
            Step(id="drain", duration_seconds=5, active=True, depends_on=["cook"]),
        ],
    )
    salad = Recipe(
        id="salad",
        name="Салат",
        steps=[Step(id="prep", duration_seconds=10, active=True)],
    )
    problem = PlanningProblem([beans, salad], {})
    on_time = {
        ("beans", "cook"): Interval(0, 10),
        ("beans", "drain"): Interval(10, 15),
        ("salad", "prep"): Interval(0, 10),
    }

    assert PlanValidator.check(problem, on_time)
    delayed = on_time | {("beans", "drain"): Interval(11, 16)}
    assert not PlanValidator.check(problem, delayed)


def test_reports_missing_quantity_instead_of_changing_recipe():
    problem = PlanningProblem(
        [
            Recipe(
                id=dish,
                name=dish,
                steps=[Step(id="boil", duration_seconds=10, active=False, equipment={"pot": 2})],
            )
            for dish in ("a", "b")
        ],
        {"pot": 1},
    )
    with pytest.raises(MissingEquipment) as error:
        Scheduler.build(problem)
    assert error.value.details[0]["equipment"] == {"pot": 1}


def test_recalculation_preserves_completed_steps_and_another_running_timer():
    soup = Recipe(
        id="soup",
        name="Суп",
        steps=[
            Step(id="prep", duration_seconds=10, active=True),
            Step(id="boil", duration_seconds=200, active=False, depends_on=["prep"]),
            Step(id="serve", duration_seconds=10, active=True, depends_on=["boil"]),
        ],
    )
    baked = Recipe(
        id="baked",
        name="Запечённое блюдо",
        steps=[Step(id="cook", duration_seconds=300, active=False, equipment={"oven": 1})],
    )
    problem = PlanningProblem([soup, baked], {"oven": 1})

    plan = Recalculator.recalc(
        problem,
        {
            ("soup", "prep"): Progress(0, 10, 17),
            ("soup", "boil"): Progress(17, 517, None),
            ("baked", "cook"): Progress(23, 323, None),
        },
        now=30,
    )

    assert plan.intervals[("soup", "prep")] == Interval(0, 17)
    assert plan.intervals[("soup", "boil")] == Interval(17, 517)
    assert plan.intervals[("baked", "cook")] == Interval(23, 323)
    assert plan.intervals[("soup", "serve")].start >= 517
    assert not plan.startable


def test_expiry_does_not_release_oven_and_completion_does():
    recipes = [
        Recipe(
            id=dish,
            name=dish,
            steps=[Step(id="bake", duration_seconds=100, active=False, equipment={"oven": 1})],
        )
        for dish in ("a", "b")
    ]
    problem = PlanningProblem(recipes, {"oven": 1})

    expired = Recalculator.recalc(problem, {("a", "bake"): Progress(0, 100, None)}, now=120)
    assert ("b", "bake") not in expired.startable
    assert expired.intervals[("b", "bake")].start >= 121

    confirmed = Recalculator.recalc(problem, {("a", "bake"): Progress(0, 100, 120)}, now=120)
    assert ("b", "bake") in confirmed.startable
    assert confirmed.intervals[("b", "bake")].start == 120

    with pytest.raises(InvalidProgress):
        Recalculator.recalc(
            problem,
            {("a", "bake"): Progress(0, 100, None), ("b", "bake"): Progress(110, 210, None)},
            now=120,
        )


def test_three_ten_step_dishes_are_planned_within_two_seconds():
    recipes = [
        Recipe(
            id=dish,
            name=dish,
            steps=[
                Step(
                    id=str(index),
                    duration_seconds=60,
                    active=index % 2 == 0,
                    equipment={"burner": 1},
                    depends_on=[str(index - 1)] if index else [],
                )
                for index in range(10)
            ],
        )
        for dish in ("a", "b", "c")
    ]
    problem = PlanningProblem(recipes, {"burner": 2})

    start = perf_counter()
    plan = Scheduler.build(problem)

    assert perf_counter() - start < 2
    assert PlanValidator.check(problem, plan.intervals)
