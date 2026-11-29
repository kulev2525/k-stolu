from backend.main import RECIPES, Recipe, summarize


def test_total_time_follows_longest_chain_of_steps():
    recipe = Recipe.model_validate(
        {
            "id": "x",
            "name": "Проба",
            "ingredients": ["Вода, 1 л"],
            "steps": [
                {"id": "a", "duration_seconds": 600, "active": False, "equipment": {"oven": 1}},
                {"id": "b", "duration_seconds": 300, "active": True},
                {
                    "id": "c",
                    "duration_seconds": 90,
                    "active": True,
                    "equipment": {"burner": 1, "pot": 1},
                    "depends_on": ["a", "b"],
                },
            ],
        }
    )

    summary = summarize(recipe)

    assert summary.total_minutes == 12
    assert summary.active_minutes == 7
    assert summary.equipment == ["burner", "pot", "oven"]
    assert summary.ingredients == ["Вода, 1 л"]


def test_catalog_summaries_are_filled():
    assert RECIPES
    for recipe in RECIPES:
        assert recipe.total_minutes >= recipe.active_minutes > 0
        assert recipe.ingredients
