import logging
from itertools import combinations
from math import ceil
from pathlib import Path
from typing import Literal
from unicodedata import normalize

import yaml
from fastapi import FastAPI, Request, Response
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, TypeAdapter

from .domain.planning import (
    MissingEquipment,
    NoPlanFound,
    PlanningError,
    PlanningProblem,
    Recalculator,
    Scheduler,
)
from .domain.recipes import EQUIPMENT_ORDER, Recipe
from .plan_api import CreatePlanRequest, KitchenProfile, PlanResponse, RecalculatePlanRequest

Category = Literal["Гарнир", "Самостоятельное", "Салат", "Закуска", "Суп", "Завтрак", "Десерт"]


class CatalogRecipe(Recipe):
    categories: list[Category] = Field(min_length=1)


class RecipeSummary(BaseModel):
    id: str
    name: str
    total_minutes: int
    active_minutes: int
    equipment: list[str]
    ingredients: list[str]
    categories: list[Category]


def total_seconds(recipe: Recipe) -> int:
    """Длина самой долгой цепочки шагов: столько займёт блюдо без помех."""
    steps = {step.id: step for step in recipe.steps}
    finish: dict[str, int] = {}

    def finish_of(step_id: str) -> int:
        if step_id not in finish:
            step = steps[step_id]
            start = max((finish_of(dep) for dep in step.depends_on), default=0)
            finish[step_id] = start + step.duration_seconds
        return finish[step_id]

    return max((finish_of(step_id) for step_id in steps), default=0)


def summarize(recipe: Recipe) -> RecipeSummary:
    used = {kind for step in recipe.steps for kind in step.equipment}
    return RecipeSummary(
        id=recipe.id,
        name=recipe.name,
        total_minutes=ceil(total_seconds(recipe) / 60),
        active_minutes=ceil(sum(s.duration_seconds for s in recipe.steps if s.active) / 60),
        equipment=[kind for kind in EQUIPMENT_ORDER if kind in used],
        ingredients=recipe.ingredients,
        categories=recipe.categories if isinstance(recipe, CatalogRecipe) else [],
    )


CATALOG_PATH = Path(__file__).resolve().parents[1] / "recipes" / "catalog.yaml"
CATALOG_ADAPTER = TypeAdapter(tuple[CatalogRecipe, ...])
logger = logging.getLogger(__name__)


def validate_catalog(recipes: tuple[Recipe, ...]) -> tuple[Recipe, ...]:
    if len({recipe.id for recipe in recipes}) != len(recipes):
        raise ValueError("В каталоге повторяются идентификаторы блюд.")
    if any(step.duration_seconds == 0 for recipe in recipes for step in recipe.steps):
        raise ValueError("Длительность шага в каталоге должна быть больше нуля.")
    return recipes


CATALOG = validate_catalog(
    CATALOG_ADAPTER.validate_python(yaml.safe_load(CATALOG_PATH.read_text(encoding="utf-8")))
)
RECIPES = tuple(summarize(recipe) for recipe in CATALOG)


app = FastAPI(title="К столу")
REVISION_FILE = CATALOG_PATH.parents[1] / "REVISION"
REVISION = REVISION_FILE.read_text(encoding="ascii").strip() if REVISION_FILE.is_file() else "local"


@app.get("/api/health")
def health(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"status": "ok", "revision": REVISION, "recipes": len(RECIPES)}


# Самый большой допустимый запрос — пересчёт трёх рецептов по 30 шагов — меньше 300 КБ.
MAX_BODY_BYTES = 1024 * 1024
BODY_METHODS = {"POST", "PUT", "PATCH"}


@app.middleware("http")
async def limit_body_size(request: Request, call_next):
    if request.method in BODY_METHODS:
        length = request.headers.get("content-length")
        if length is None:
            return plan_error(411, "length_required", "Запрос должен указывать размер данных.")
        if not length.isdigit() or int(length) > MAX_BODY_BYTES:
            return plan_error(413, "request_too_large", "Слишком большой запрос.")
    response = await call_next(request)
    if request.url.path in {"/", "/index.html"}:
        response.headers["Cache-Control"] = "no-cache"
    return response


def search_text(text: str) -> str:
    return normalize("NFC", text).casefold().replace("ё", "е")


@app.get("/api/recipes")
def list_recipes(q: str = "") -> list[RecipeSummary]:
    words = search_text(q).split()

    def matches(recipe: RecipeSummary) -> bool:
        name = search_text(recipe.name)
        return all(word in name for word in words)

    return list(filter(matches, RECIPES))


def plan_error(status: int, code: str, message: str, details: object = None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={
            "code": code,
            "message": message,
            "details": details,
        },
    )


@app.exception_handler(PlanningError)
async def planning_failure(_: Request, error: PlanningError) -> JSONResponse:
    statuses = {"missing_equipment": 409, "recipe_not_found": 404, "invalid_plan": 500}
    status = statuses.get(error.code, 422)
    if status == 500:
        logger.error("Calculated plan failed validation")
    return plan_error(status, error.code, str(error), error.details)


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, error: RequestValidationError):
    if request.url.path.rstrip("/") not in {
        "/api/plans",
        "/api/plans/recalc",
        "/api/plans/estimate",
        "/api/quick-dinners",
    }:
        return await request_validation_exception_handler(request, error)
    issue = error.errors()[0]
    message = (
        issue["msg"].removeprefix("Value error, ")
        if issue["type"] == "value_error"
        else "Проверьте выбранные блюда, длительности и настройки кухни."
    )
    return plan_error(422, "invalid_input", message, {"field": list(issue["loc"])})


@app.post("/api/plans")
def create_plan(request: CreatePlanRequest) -> PlanResponse:
    problem = PlanningProblem(request.resolve_recipes(CATALOG), request.kitchen.equipment())
    return PlanResponse.from_plan(problem, Scheduler.build(problem))


class Estimate(BaseModel):
    duration_seconds: int
    active_seconds: int


@app.post("/api/plans/estimate")
def estimate_plan(request: CreatePlanRequest) -> Estimate:
    # Keep background estimates separate from explicit plan creation in metrics.
    plan = create_plan(request)
    return Estimate(
        duration_seconds=plan.duration_seconds,
        active_seconds=sum(step.duration_seconds for step in plan.steps if step.active),
    )


class QuickDinner(BaseModel):
    ids: tuple[str, str]
    duration_seconds: int


@app.post("/api/quick-dinners")
def quick_dinners(kitchen: KitchenProfile) -> list[QuickDinner]:
    # The longest chain is a lower bound. Even two short recipes may need the
    # same cook or pan, so only the scheduler can decide whether a pair fits.
    limit = 15 * 60
    candidates = (r for r in CATALOG if total_seconds(r) <= limit)
    pairs = []
    for left, right in combinations(candidates, 2):
        problem = PlanningProblem((left, right), kitchen.equipment())
        try:
            plan = Scheduler.build(problem)
        except (MissingEquipment, NoPlanFound):
            continue
        duration = max(interval.end for interval in plan.intervals.values())
        if duration <= limit:
            pairs.append(QuickDinner(ids=(left.id, right.id), duration_seconds=duration))
    return sorted(pairs, key=lambda pair: pair.duration_seconds)


@app.post("/api/plans/recalc")
def recalculate_plan(request: RecalculatePlanRequest) -> PlanResponse:
    problem = PlanningProblem(request.recipes, request.kitchen.equipment())
    progress, now = request.timings_microseconds()
    plan = Recalculator.recalc(problem, progress, now, ticks_per_second=1_000_000)
    return PlanResponse.from_plan(problem, plan)


FRONTEND_DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"


def mount_frontend(target: FastAPI, directory: Path) -> bool:
    """Раздать собранный интерфейс с того же адреса, что и API.

    Маршруты /api объявлены раньше и имеют приоритет. Если интерфейс не собран,
    сервер работает только как API, как при разработке через Vite.
    """
    if not (directory / "index.html").is_file():
        return False
    target.mount("/", StaticFiles(directory=directory, html=True), name="frontend")
    return True


mount_frontend(app, FRONTEND_DIST)
