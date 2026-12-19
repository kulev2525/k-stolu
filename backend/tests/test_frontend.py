from backend.main import RECIPES, REVISION, mount_frontend
from backend.main import app as service
from fastapi import FastAPI
from fastapi.testclient import TestClient


def test_health_identifies_active_build_and_loaded_catalog():
    client = TestClient(service)
    health = client.get("/api/health")
    assert health.headers["cache-control"] == "no-store"
    assert health.json() == {"status": "ok", "revision": REVISION, "recipes": len(RECIPES)}
    assert client.get("/").headers["cache-control"] == "no-cache"


def test_serves_built_interface_next_to_api(tmp_path):
    (tmp_path / "index.html").write_text("<title>К столу</title>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    app = FastAPI()

    @app.get("/api/ping")
    def ping():
        return {"ok": True}

    assert mount_frontend(app, tmp_path)
    client = TestClient(app)

    assert client.get("/api/ping").json() == {"ok": True}
    assert "К столу" in client.get("/").text
    assert client.get("/assets/app.js").status_code == 200
    assert client.get("/assets/missing.js").status_code == 404


def test_skips_interface_that_is_not_built(tmp_path):
    app = FastAPI()

    assert not mount_frontend(app, tmp_path)
    assert TestClient(app).get("/").status_code == 404
