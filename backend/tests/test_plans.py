from datetime import UTC, datetime, timedelta

import pytest
from backend.main import app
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
                    "instructions": {"prep": "Подготовить", "cook": "Печь", "serve": "Подать"},
                },
            ],
            "kitchen": KITCHEN,
        },
    )
    assert response.status_code == 200
    steps = response.json()["recipes"][1]["steps"]
    assert [step["id"] for step in steps] == ["prep", "cook", "serve"]
    assert [step["depends_on"] for step in steps] == [[], ["prep"], ["cook"]]
    assert sum(step["duration_seconds"] for step in steps) == 1200
    assert sum(step["duration_seconds"] for step in steps if step["active"]) == active * 60
    assert steps[1]["equipment"] == {"oven": 1}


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
