from datetime import UTC, datetime, timedelta

import pytest
from backend.main import MAX_BODY_BYTES, app
from fastapi.testclient import TestClient

client = TestClient(app)
KITCHEN = {"burners": 2, "pots": 2, "pans": 1, "oven": True}


def make_plan(*ids, kitchen=None):
    return client.post(
        "/api/plans",
        json={
            "dishes": [{"type": "catalog", "id": step_id} for step_id in ids],
            "kitchen": kitchen or KITCHEN,
        },
    )


def test_builds_plan_for_selected_recipes_and_explains_oven_order():
    response = make_plan("roasted-broccoli", "roasted-potatoes", "greek-salad")

    assert response.status_code == 200
    plan = response.json()
    assert [recipe["id"] for recipe in plan["recipes"]] == [
        "roasted-broccoli",
        "roasted-potatoes",
        "greek-salad",
    ]
    assert len(plan["steps"]) == sum(len(recipe["steps"]) for recipe in plan["recipes"])
    assert "180 °C" in plan["notes"][0] and "200 °C" in plan["notes"][0]
    assert "по очереди" in plan["notes"][0]
    assert any(step["can_start"] and step["start_seconds"] == 0 for step in plan["steps"])


@pytest.mark.parametrize(
    "ids",
    [
        ("mashed-potatoes", "chicken-cutlets", "cucumber-tomato-salad"),
        ("basmati-rice", "baked-cod", "fried-mushrooms"),
        ("chicken-noodle-soup", "grilled-cheese"),
        ("syrniki", "baked-apples"),
    ],
)
def test_dinner_plans_with_new_dishes(ids):
    response = make_plan(*ids)
    assert response.status_code == 200
    plan = response.json()
    steps = {(step["recipe_id"], step["id"]): step for step in plan["steps"]}
    assert {key[0] for key in steps} == set(ids)
    for recipe in plan["recipes"]:
        for step in recipe["steps"]:
            current = steps[recipe["id"], step["id"]]
            assert current["name"]
            if followup := step.get("immediate_followup"):
                check = steps[recipe["id"], followup]
                assert (
                    check["start_seconds"] == current["start_seconds"] + current["duration_seconds"]
                )


def test_one_pan_stays_reserved_until_zucchini_are_plated():
    response = make_plan("fried-zucchini", "cheese-omelette")

    assert response.status_code == 200
    steps = {(step["recipe_id"], step["id"]): step for step in response.json()["steps"]}
    fry = steps["fried-zucchini", "fry"]
    plate = steps["fried-zucchini", "season"]
    heat_pan = steps["cheese-omelette", "heat-pan"]
    fold = steps["cheese-omelette", "fold"]

    assert (
        plate["start_seconds"] + plate["duration_seconds"] <= heat_pan["start_seconds"]
        or fold["start_seconds"] + fold["duration_seconds"] <= fry["start_seconds"]
    )


@pytest.mark.parametrize("burners", [1, 4])
def test_beans_are_drained_immediately_in_a_dinner_with_other_active_steps(burners):
    response = make_plan(
        "fried-zucchini",
        "cheese-omelette",
        "lemon-dill-green-beans",
        kitchen={**KITCHEN, "burners": burners},
    )

    assert response.status_code == 200
    beans = {
        step["id"]: step
        for step in response.json()["steps"]
        if step["recipe_id"] == "lemon-dill-green-beans"
    }
    add = beans["add-beans"]
    cook = beans["cook-beans"]
    drain = beans["drain-beans"]
    assert cook["start_seconds"] == add["start_seconds"] + add["duration_seconds"]
    assert drain["start_seconds"] == cook["start_seconds"] + cook["duration_seconds"]
    assert beans["serve"]["start_seconds"] >= drain["start_seconds"] + drain["duration_seconds"]


def test_returns_specific_errors_for_missing_equipment_and_unknown_recipe():
    unavailable = make_plan("roasted-broccoli", "buckwheat", kitchen={**KITCHEN, "oven": False})
    assert unavailable.status_code == 409
    assert unavailable.json()["code"] == "missing_equipment"
    assert unavailable.json()["details"][0]["equipment"] == {"oven": 1}

    missing = make_plan("missing", "buckwheat")
    assert missing.status_code == 404
    assert missing.json()["code"] == "recipe_not_found"

    repeated = make_plan("buckwheat", "buckwheat")
    assert repeated.status_code == 422
    assert repeated.json()["code"] == "invalid_selection"


@pytest.mark.parametrize("active", [0, 1, 20])
def test_expands_saved_custom_dish_and_preserves_total_and_active_time(active):
    response = client.post(
        "/api/plans",
        json={
            "dishes": [
                {"type": "catalog", "id": "greek-salad"},
                {
                    "type": "custom",
                    "id": "custom:one",
                    "name": "Моё блюдо",
                    "total_minutes": 20,
                    "active_minutes": active,
                    "equipment": ["oven"],
                    "temperature_celsius": 180,
                    "instructions": {"prep": "Подготовить", "cook": "Печь", "serve": "Подать"},
                },
            ],
            "kitchen": KITCHEN,
        },
    )
    assert response.status_code == 200
    steps = response.json()["recipes"][1]["steps"]
    if active:
        assert [step["id"] for step in steps] == ["prep", "cook", "serve"]
        assert [step["depends_on"] for step in steps] == [[], ["prep"], ["cook"]]
    else:
        # Без работы руками подготовка и подача не превращаются в пустые шаги.
        assert [step["id"] for step in steps] == ["cook"]
        assert steps[0]["depends_on"] == []
    assert all(step["duration_seconds"] > 0 for step in steps)
    assert sum(step["duration_seconds"] for step in steps) == 1200
    assert sum(step["duration_seconds"] for step in steps if step["active"]) == active * 60
    cook = next(step for step in steps if step["id"] == "cook")
    assert cook["equipment"] == {"oven": 1}


def plan_with_stages(stages, equipment=("oven",), **extra):
    return client.post(
        "/api/plans",
        json={
            "dishes": [
                {"type": "catalog", "id": "greek-salad"},
                {
                    "type": "custom",
                    "id": "custom:one",
                    "name": "Моё блюдо",
                    "total_minutes": 60,
                    "active_minutes": 20,
                    "equipment": list(equipment),
                    "instructions": {"prep": "Подготовить", "cook": "Печь", "serve": "Подать"},
                    "stages": None
                    if stages is None
                    else {
                        "prep_minutes": 10,
                        "cook_minutes": 30,
                        "cook_active": False,
                        "serve_minutes": 2,
                        **stages,
                    },
                    **extra,
                },
            ],
            "kitchen": KITCHEN,
        },
    )


@pytest.mark.parametrize("stages", [None, {}])
def test_custom_dish_preserves_ingredients(stages):
    response = plan_with_stages(stages, equipment=[], ingredients=[" Яблоко, 1 шт. ", "Корица"])
    assert response.status_code == 200
    recipe = next(r for r in response.json()["recipes"] if r["id"] == "custom:one")
    assert recipe["ingredients"] == ["Яблоко, 1 шт.", "Корица"]


@pytest.mark.parametrize("ingredients", [[" "], ["я" * 201], ["Соль"] * 101])
def test_custom_dish_rejects_invalid_ingredients(ingredients):
    assert plan_with_stages({}, equipment=[], ingredients=ingredients).status_code == 422


def test_custom_dish_duration_limit_includes_turning_on_and_loading_oven():
    stages = {"preheat_minutes": 10, "prep_minutes": 10, "serve_minutes": 0}
    within_limit = plan_with_stages({**stages, "cook_minutes": 1428}, temperature_celsius=180)
    assert within_limit.status_code == 200
    too_long = plan_with_stages({**stages, "cook_minutes": 1429}, temperature_celsius=180)
    assert too_long.status_code == 422
    assert "сутки" in too_long.json()["message"]


def test_custom_dish_stages_set_exact_durations_and_preheat_runs_alongside_prep():
    response = plan_with_stages({"preheat_minutes": 12}, temperature_celsius=180)

    assert response.status_code == 200
    plan = response.json()
    steps = {step["id"]: step for step in plan["recipes"][1]["steps"]}
    assert {key: step["duration_seconds"] for key, step in steps.items()} == {
        "turn-on-oven": 30,
        "preheat": 720,
        "prep": 600,
        "load": 60,
        "cook": 1800,
        "serve": 120,
    }
    assert [key for key, step in steps.items() if not step["active"]] == ["preheat", "cook"]
    assert steps["turn-on-oven"]["name"] == "Включить духовку на 180 °C"
    assert steps["load"]["depends_on"] == ["preheat", "prep"]
    assert steps["cook"]["depends_on"] == ["load"]
    planned = {s["id"]: s for s in plan["steps"] if s["recipe_id"] == "custom:one"}
    preheat_end = planned["preheat"]["start_seconds"] + 720
    assert planned["prep"]["start_seconds"] < preheat_end <= planned["load"]["start_seconds"]


def test_custom_dish_stages_skip_empty_steps_and_allow_hands_on_cooking():
    response = plan_with_stages(
        {"prep_minutes": 0, "serve_minutes": 0, "cook_active": True}, equipment=["burner", "pan"]
    )

    assert response.status_code == 200
    assert response.json()["recipes"][1]["steps"] == [
        {
            "id": "cook",
            "name": "Печь",
            "duration_seconds": 1800,
            "active": True,
            "temperature_celsius": None,
            "equipment": {"burner": 1, "pan": 1},
            "depends_on": [],
        }
    ]


@pytest.mark.parametrize(
    ("stages", "equipment"),
    [
        ({"cook_minutes": 0}, ["oven"]),
        ({"prep_minutes": -1}, ["oven"]),
        ({"serve_minutes": 1.5}, ["oven"]),
        ({"cook_active": "yes"}, ["oven"]),
        ({"preheat_minutes": 10}, ["burner"]),
    ],
)
def test_rejects_invalid_custom_dish_stages(stages, equipment):
    extra = {"temperature_celsius": 180} if "oven" in equipment else {}
    response = plan_with_stages(stages, equipment=equipment, **extra)
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


@pytest.mark.parametrize(
    ("stages", "extra"),
    [({"preheat_minutes": 10}, {}), ({}, {"temperature_celsius": None}), (None, {})],
)
def test_custom_oven_dish_requires_a_temperature_with_or_without_preheat(stages, extra):
    response = plan_with_stages(stages, **extra)

    assert response.status_code == 422
    assert response.json()["message"] == "Укажите температуру духовки для блюда."


def test_recalculates_saved_custom_oven_steps_without_a_temperature():
    plan = plan_with_stages({"prep_minutes": 0, "serve_minutes": 0}, temperature_celsius=180).json()
    cook = plan["recipes"][1]["steps"][0]
    cook["temperature_celsius"] = None
    start = datetime(2026, 11, 20, 10, tzinfo=UTC)
    response = client.post(
        "/api/plans/recalc",
        json={
            "recipes": plan["recipes"],
            "kitchen": KITCHEN,
            "started_at": start.isoformat(),
            "now": (start + timedelta(minutes=1)).isoformat(),
            "progress": [
                {
                    "recipe_id": "custom:one",
                    "id": "cook",
                    "started_at": start.isoformat(),
                    "expected_end_at": (start + timedelta(minutes=30)).isoformat(),
                    "completed_at": None,
                }
            ],
        },
    )

    assert response.status_code == 200
    assert response.json()["recipes"][1]["steps"] == [cook]
    step = next(s for s in response.json()["steps"] if s["recipe_id"] == "custom:one")
    assert step["start_seconds"] == 0 and step["duration_seconds"] == 1800


def test_recalculation_uses_snapshot_and_preserves_actual_start_and_finish():
    plan = make_plan("buckwheat", "fried-zucchini").json()
    start = datetime(2026, 11, 20, 10, tzinfo=UTC)

    def at(seconds):
        return (start + timedelta(seconds=seconds)).isoformat()

    response = client.post(
        "/api/plans/recalc",
        json={
            "recipes": plan["recipes"],
            "kitchen": KITCHEN,
            "started_at": at(0),
            "now": at(180),
            "progress": [
                {
                    "recipe_id": "buckwheat",
                    "id": "rinse",
                    "started_at": at(0),
                    "expected_end_at": at(120),
                    "completed_at": at(150),
                },
                {
                    "recipe_id": "buckwheat",
                    "id": "boil",
                    "started_at": at(150),
                    "expected_end_at": at(750),
                    "completed_at": None,
                },
            ],
        },
    )

    assert response.status_code == 200
    steps = {(step["recipe_id"], step["id"]): step for step in response.json()["steps"]}
    assert steps["buckwheat", "rinse"]["duration_seconds"] == 150
    assert steps["buckwheat", "boil"]["start_seconds"] == 150
    assert steps["buckwheat", "boil"]["duration_seconds"] == 600
    assert steps["buckwheat", "simmer"]["start_seconds"] >= 750
    assert not steps["buckwheat", "simmer"]["can_start"]


@pytest.mark.parametrize("confirmed", [False, True])
def test_recalculation_drains_beans_after_confirmation_of_an_extended_timer(confirmed):
    recipe_id = "lemon-dill-green-beans"
    plan = make_plan(recipe_id, "greek-salad").json()
    steps = {step["id"]: step for step in plan["steps"] if step["recipe_id"] == recipe_id}
    start = datetime(2026, 11, 20, 10, tzinfo=UTC)

    def at(seconds):
        return (start + timedelta(seconds=seconds)).isoformat()

    progress = []
    for step_id in ("heat-water", "wait-for-boil", "trim-beans", "add-beans", "cook-beans"):
        step = steps[step_id]
        began = step["start_seconds"]
        end = began + step["duration_seconds"]
        progress.append(
            {
                "recipe_id": recipe_id,
                "id": step_id,
                "started_at": at(began),
                "expected_end_at": at(end),
                "completed_at": at(end),
            }
        )
    cook = steps["cook-beans"]
    extended_end = cook["start_seconds"] + cook["duration_seconds"] + 120
    now = extended_end + 10
    progress[-1]["expected_end_at"] = at(extended_end)
    progress[-1]["completed_at"] = at(now) if confirmed else None
    response = client.post(
        "/api/plans/recalc",
        json={
            "recipes": plan["recipes"],
            "kitchen": KITCHEN,
            "started_at": at(0),
            "now": at(now),
            "progress": progress,
        },
    )

    assert response.status_code == 200
    drain = next(
        step
        for step in response.json()["steps"]
        if step["recipe_id"] == recipe_id and step["id"] == "drain-beans"
    )
    assert drain["can_start"] == confirmed
    assert drain["start_seconds"] == now + (0 if confirmed else 1)


def test_synchronization_is_preserved_after_starting_and_extending_first_step():
    plan = make_plan("buckwheat", "fried-zucchini").json()
    start = datetime(2026, 11, 20, 10, tzinfo=UTC)

    assert plan["duration_seconds"] == 1380
    for extra in (0, 300):
        response = client.post(
            "/api/plans/recalc",
            json={
                "recipes": plan["recipes"],
                "kitchen": KITCHEN,
                "started_at": start.isoformat(),
                "now": start.isoformat(),
                "progress": [
                    {
                        "recipe_id": "buckwheat",
                        "id": "rinse",
                        "started_at": start.isoformat(),
                        "expected_end_at": (start + timedelta(seconds=120 + extra)).isoformat(),
                        "completed_at": None,
                    }
                ],
            },
        )
        assert response.status_code == 200
        assert response.json()["duration_seconds"] == plan["duration_seconds"] + extra


@pytest.mark.parametrize(("second_start_ms", "status"), [(899, 422), (900, 200)])
def test_subsecond_handoff_between_two_active_steps(second_start_ms, status):
    plan = make_plan("buckwheat", "fried-zucchini").json()
    start = datetime(2026, 11, 20, 10, tzinfo=UTC)

    def at(ms):
        return (start + timedelta(milliseconds=ms)).isoformat()

    response = client.post(
        "/api/plans/recalc",
        json={
            "recipes": plan["recipes"],
            "kitchen": KITCHEN,
            "started_at": at(0),
            "now": at(1000),
            "progress": [
                {
                    "recipe_id": "buckwheat",
                    "id": "rinse",
                    "started_at": at(0),
                    "expected_end_at": at(120000),
                    "completed_at": at(900),
                },
                {
                    "recipe_id": "fried-zucchini",
                    "id": "slice",
                    "started_at": at(second_start_ms),
                    "expected_end_at": at(180000),
                    "completed_at": None,
                },
            ],
        },
    )
    assert response.status_code == status
    if status == 422:
        assert response.json()["code"] == "invalid_progress"


@pytest.mark.parametrize("duration", [60, -1])
def test_rejects_invalid_recipe_snapshots(duration):
    plan = make_plan("buckwheat", "fried-zucchini").json()
    first = plan["recipes"][0]["steps"][0]
    first["depends_on"] = ["finish"]
    first["duration_seconds"] = duration
    at = datetime(2026, 11, 20, 10, tzinfo=UTC).isoformat()

    response = client.post(
        "/api/plans/recalc",
        json={
            "recipes": plan["recipes"],
            "kitchen": KITCHEN,
            "started_at": at,
            "now": at,
            "progress": [],
        },
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_rejects_too_long_ingredient_in_recipe_snapshot():
    plan = make_plan("buckwheat", "fried-zucchini").json()
    plan["recipes"][0]["ingredients"] = ["г" * 201]
    at = datetime(2026, 11, 20, 10, tzinfo=UTC).isoformat()

    response = client.post(
        "/api/plans/recalc",
        json={
            "recipes": plan["recipes"],
            "kitchen": KITCHEN,
            "started_at": at,
            "now": at,
            "progress": [],
        },
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_rejects_oversized_and_unsized_request_bodies():
    oversized = client.post(
        "/api/plans",
        content=b" " * (MAX_BODY_BYTES + 1),
        headers={"Content-Type": "application/json"},
    )
    assert oversized.status_code == 413
    assert oversized.json()["code"] == "request_too_large"

    def chunks():
        yield b"{}"

    unsized = client.post(
        "/api/plans", content=chunks(), headers={"Content-Type": "application/json"}
    )
    assert unsized.status_code == 411
    assert unsized.json()["code"] == "length_required"


def test_estimate_uses_same_kitchen_and_planner_as_the_complete_plan():
    payload = {
        "kitchen": KITCHEN,
        "dishes": [{"type": "catalog", "id": k} for k in ("cheese-omelette", "grilled-cheese")],
    }
    preview = client.post("/api/plans/estimate", json=payload).json()
    plan = client.post("/api/plans", json=payload).json()
    assert preview["duration_seconds"] == plan["duration_seconds"] == 1050
    assert preview["active_seconds"] == sum(
        s["duration_seconds"] for s in plan["steps"] if s["active"]
    )
    payload["kitchen"] = {**KITCHEN, "pans": 0}
    assert client.post("/api/plans/estimate", json=payload).status_code == 409


def test_quick_pairs_respect_the_entire_dinner_and_current_profile():
    pairs = client.post("/api/quick-dinners", json=KITCHEN).json()
    assert [p["duration_seconds"] for p in pairs] == [750, 840, 885]
    assert all("cucumber-tomato-salad" in p["ids"] for p in pairs)
    without_pan = client.post("/api/quick-dinners", json={**KITCHEN, "pans": 0}).json()
    assert without_pan == pairs[-1:]
    bare = client.post("/api/quick-dinners", json={**KITCHEN, "pans": 0, "pots": 0})
    assert bare.json() == []
