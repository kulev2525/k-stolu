import logging
from http.client import HTTPException as HTTPClientError
from math import ceil
from os import getenv
from pathlib import Path
from urllib.request import Request, urlopen

import yaml
from fastapi import FastAPI, HTTPException
from fastapi import Request as APIRequest
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, TypeAdapter

from .domain.planning import PlanningError, PlanningProblem, Recalculator, Scheduler
from .domain.recipes import EQUIPMENT_ORDER, Recipe
from .plan_api import CatalogDish, CreatePlanRequest, PlanResponse, RecalculatePlanRequest


class RecipeSummary(BaseModel):
    id: str
    name: str
    total_minutes: int
    active_minutes: int
    equipment: list[str]
    ingredients: list[str]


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
    )


CATALOG_PATH = Path(__file__).resolve().parents[1] / "recipes" / "catalog.yaml"
CATALOG_ADAPTER = TypeAdapter(tuple[Recipe, ...])
logger = logging.getLogger(__name__)


def validate_catalog(recipes: tuple[Recipe, ...]) -> tuple[Recipe, ...]:
    if len({recipe.id for recipe in recipes}) != len(recipes):
        raise ValueError("В каталоге повторяются идентификаторы блюд.")
    if any(step.duration_seconds == 0 for recipe in recipes for step in recipe.steps):
        raise ValueError("Длительность шага в каталоге должна быть больше нуля.")
    return recipes


LOCAL_CATALOG = validate_catalog(
    CATALOG_ADAPTER.validate_python(yaml.safe_load(CATALOG_PATH.read_text(encoding="utf-8")))
)
RECIPES = tuple(summarize(recipe) for recipe in LOCAL_CATALOG)


app = FastAPI(title="К столу")


def catalog_recipes() -> tuple[Recipe, ...]:
    url = getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not url and not key:
        return LOCAL_CATALOG

    try:
        if not url or not key:
            raise ValueError("Incomplete Supabase configuration")
        request = Request(
            f"{url}/rest/v1/recipe_catalog?select=id,name,ingredients,steps&order=id.asc",
            headers={"apikey": key, "Accept": "application/json"},
        )
        with urlopen(request, timeout=5) as response:
            return validate_catalog(CATALOG_ADAPTER.validate_json(response.read()))
    except (OSError, ValueError, HTTPClientError) as error:
        logger.warning("Supabase catalog request failed (%s)", type(error).__name__)
        raise HTTPException(status_code=503, detail="Каталог временно недоступен.") from error


def catalog_summaries() -> tuple[RecipeSummary, ...]:
    recipes = catalog_recipes()
    return RECIPES if recipes is LOCAL_CATALOG else tuple(summarize(recipe) for recipe in recipes)


@app.get("/api/recipes")
def list_recipes(q: str = "") -> list[RecipeSummary]:
    query = q.casefold()
    return [recipe for recipe in catalog_summaries() if query in recipe.name.casefold()]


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
async def planning_failure(_: APIRequest, error: PlanningError) -> JSONResponse:
    statuses = {"missing_equipment": 409, "recipe_not_found": 404, "invalid_plan": 500}
    status = statuses.get(error.code, 422)
    if status == 500:
        logger.error("Calculated plan failed validation")
    return plan_error(status, error.code, str(error), error.details)


@app.exception_handler(RequestValidationError)
async def invalid_request(request: APIRequest, error: RequestValidationError):
    if request.url.path.rstrip("/") not in {"/api/plans", "/api/plans/recalc"}:
        return await request_validation_exception_handler(request, error)
    issue = error.errors()[0]
    message = (
        issue["msg"].removeprefix("Value error, ")
        if issue["type"] == "value_error"
        else "Проверьте выбранные блюда, длительности и настройки кухни."
    )
    return plan_error(422, "invalid_input", message, {"field": list(issue["loc"])})


@app.post("/api/plans", response_model=PlanResponse)
def create_plan(request: CreatePlanRequest):
    try:
        catalog = (
            catalog_recipes()
            if any(isinstance(dish, CatalogDish) for dish in request.dishes)
            else ()
        )
    except HTTPException as error:
        return plan_error(error.status_code, "catalog_unavailable", str(error.detail))
    problem = PlanningProblem(request.resolve_recipes(catalog), request.kitchen.equipment())
    return PlanResponse.from_plan(problem, Scheduler.build(problem))


@app.post("/api/plans/recalc")
def recalculate_plan(request: RecalculatePlanRequest) -> PlanResponse:
    problem = PlanningProblem(request.recipes, request.kitchen.equipment())
    progress, now = request.timings_microseconds()
    plan = Recalculator.recalc(problem, progress, now, ticks_per_second=1_000_000)
    return PlanResponse.from_plan(problem, plan)
