import pytest
from backend.main import CATALOG, app, validate_catalog
from fastapi.testclient import TestClient

client = TestClient(app)


def names(response):
    return [{"id": item["id"], "name": item["name"]} for item in response.json()]


def test_lists_all_recipes():
    response = client.get("/api/recipes")

    assert response.status_code == 200
    assert names(response) == [
        {"id": "buckwheat", "name": "Гречка с маслом"},
        {"id": "fried-zucchini", "name": "Жареные кабачки"},
        {"id": "roasted-potatoes", "name": "Запечённый картофель"},
        {"id": "lemon-chicken", "name": "Куриная грудка с лимоном и тимьяном"},
        {"id": "cheese-omelette", "name": "Омлет с сыром"},
        {"id": "red-lentil-soup", "name": "Суп из красной чечевицы с морковью"},
        {"id": "spaghetti-garlic-oil", "name": "Спагетти с чесноком и оливковым маслом"},
        {"id": "greek-salad", "name": "Греческий салат с фетой"},
        {"id": "roasted-broccoli", "name": "Запечённая брокколи с лимоном"},
        {"id": "lemon-dill-green-beans", "name": "Стручковая фасоль с лимоном и укропом"},
        {"id": "boiled-dumplings", "name": "Пельмени варёные"},
        {"id": "mashed-potatoes", "name": "Картофельное пюре"},
        {"id": "chicken-cutlets", "name": "Куриные котлеты на сковороде"},
        {"id": "cucumber-tomato-salad", "name": "Салат из огурцов и помидоров"},
        {"id": "basmati-rice", "name": "Рассыпчатый рис басмати"},
        {"id": "baked-cod", "name": "Треска в духовке с лимоном"},
        {"id": "fried-mushrooms", "name": "Жареные шампиньоны с луком"},
        {"id": "chicken-noodle-soup", "name": "Куриный суп с вермишелью"},
        {"id": "syrniki", "name": "Сырники из творога"},
        {"id": "grilled-cheese", "name": "Горячий бутерброд с сыром"},
        {"id": "baked-apples", "name": "Яблоки с корицей в духовке"},
    ]


def test_matches_part_of_name_regardless_of_case():
    response = client.get("/api/recipes", params={"q": "КаБаЧ"})

    assert response.status_code == 200
    assert names(response) == [{"id": "fried-zucchini", "name": "Жареные кабачки"}]


@pytest.mark.parametrize(
    "query", ["Запеченный картофель", "  ЗАПЕЧЁННЫЙ   КАРТОФЕЛЬ ", "картоф запече\u0308н"]
)
def test_search_matches_words_in_any_order_and_keeps_original_name(query):
    response = client.get("/api/recipes", params={"q": query})
    assert names(response) == [{"id": "roasted-potatoes", "name": "Запечённый картофель"}]


def test_returns_empty_list_when_no_names_match():
    response = client.get("/api/recipes", params={"q": "борщ"})

    assert response.status_code == 200
    assert response.json() == []


def test_rejects_repeated_recipes_and_empty_steps_in_catalog():
    with pytest.raises(ValueError, match="повторяются"):
        validate_catalog((CATALOG[0], CATALOG[0]))

    step = CATALOG[0].steps[0].model_copy(update={"duration_seconds": 0})
    recipe = CATALOG[0].model_copy(update={"steps": [step]})
    with pytest.raises(ValueError, match="больше нуля"):
        validate_catalog((recipe,))
