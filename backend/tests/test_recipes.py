from io import BytesIO
from urllib.error import URLError

from backend import main
from backend.main import app
from fastapi.testclient import TestClient

client = TestClient(app)


def names(response):
    return [{"id": item["id"], "name": item["name"]} for item in response.json()]


def test_lists_all_ten_recipes():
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
    ]


def test_matches_part_of_name_regardless_of_case():
    response = client.get("/api/recipes", params={"q": "КаБаЧ"})

    assert response.status_code == 200
    assert names(response) == [{"id": "fried-zucchini", "name": "Жареные кабачки"}]


def test_returns_empty_list_when_no_names_match():
    response = client.get("/api/recipes", params={"q": "борщ"})

    assert response.status_code == 200
    assert response.json() == []


def test_reads_configured_supabase_catalog(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321/")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")

    def fetch(request, *, timeout):
        assert request.full_url == (
            "http://127.0.0.1:54321/rest/v1/recipe_catalog"
            "?select=id,name,ingredients,steps&order=id.asc"
        )
        assert request.get_header("Apikey") == "sb_publishable_test"
        assert timeout > 0
        payload = """[
          {"id":"baked-apple","name":"Печёное яблоко","ingredients":["Яблоко"],"steps":[
            {"id":"bake","name":"Запечь","duration_seconds":125,"active":false,
             "temperature_celsius":180,"equipment":{"oven":1},"depends_on":[]}
          ]}
        ]"""
        return BytesIO(payload.encode())

    monkeypatch.setattr(main, "urlopen", fetch)
    response = client.get("/api/recipes", params={"q": "ЯБЛОКО"})

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": "baked-apple",
            "name": "Печёное яблоко",
            "total_minutes": 3,
            "active_minutes": 0,
            "equipment": ["oven"],
            "ingredients": ["Яблоко"],
        }
    ]


def test_unavailable_supabase_returns_503(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")

    def fetch(request, *, timeout):
        raise URLError("Connection refused")

    monkeypatch.setattr(main, "urlopen", fetch)
    response = client.get("/api/recipes")

    assert response.status_code == 503
    assert response.json() == {"detail": "Каталог временно недоступен."}
