from collections.abc import Iterable
from datetime import timedelta
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, model_validator

from .domain.planning import (
    InvalidProgress,
    Plan,
    PlanningError,
    PlanningProblem,
    Progress,
    StepKey,
)
from .domain.recipes import (
    MAX_RECIPE_STEPS,
    MAX_STEP_SECONDS,
    DishName,
    Equipment,
    Identifier,
    Ingredient,
    Instruction,
    Recipe,
    Step,
    Temperature,
)


class RecipeNotFound(PlanningError):
    code = "recipe_not_found"


class KitchenProfile(BaseModel):
    burners: int = Field(strict=True, ge=1, le=6)
    pots: int = Field(strict=True, ge=0, le=2**53 - 1)
    pans: int = Field(strict=True, ge=0, le=2**53 - 1)
    oven: bool = Field(strict=True)

    def equipment(self) -> dict[str, int]:
        return {"burner": self.burners, "pot": self.pots, "pan": self.pans, "oven": int(self.oven)}


class CatalogDish(BaseModel):
    type: Literal["catalog"]
    id: Identifier


class Instructions(BaseModel):
    prep: Instruction
    cook: Instruction
    serve: Instruction


TURN_ON_OVEN_SECONDS = 30
LOAD_OVEN_SECONDS = 60
StageMinutes = Annotated[int, Field(strict=True, ge=0, le=MAX_STEP_SECONDS // 60)]


class Stages(BaseModel):
    preheat_minutes: StageMinutes = 0
    prep_minutes: StageMinutes
    cook_minutes: int = Field(strict=True, ge=1, le=MAX_STEP_SECONDS // 60)
    cook_active: bool = Field(strict=True)
    serve_minutes: StageMinutes


class CustomDish(BaseModel):
    type: Literal["custom"]
    id: Identifier
    name: DishName
    ingredients: list[Ingredient] = Field(default_factory=list, max_length=100)
    total_minutes: int = Field(strict=True, ge=1, le=MAX_STEP_SECONDS // 60)
    active_minutes: int = Field(strict=True, ge=0, le=MAX_STEP_SECONDS // 60)
    equipment: list[Equipment] = Field(max_length=4)
    temperature_celsius: Temperature | None = None
    instructions: Instructions
    stages: Stages | None = None

    @model_validator(mode="after")
    def check_times(self):
        if self.active_minutes > self.total_minutes:
            raise ValueError("Время работы руками должно укладываться в общее время.")
        if "oven" in self.equipment and self.temperature_celsius is None:
            raise ValueError("Укажите температуру духовки для блюда.")
        if self.temperature_celsius is not None and "oven" not in self.equipment:
            raise ValueError("Температуру можно указать для блюда в духовке.")
        if self.stages and self.stages.preheat_minutes and "oven" not in self.equipment:
            raise ValueError("Разогрев можно указать для блюда в духовке.")
        if self.stages:
            stage = self.stages
            # Подготовка идёт одновременно с разогревом. Для пассивной готовки
            # в уже разогретой духовке учитываем время на загрузку блюда.
            duration = 60 * (
                max(stage.preheat_minutes, stage.prep_minutes)
                + stage.cook_minutes
                + stage.serve_minutes
            )
            if stage.preheat_minutes:
                duration += TURN_ON_OVEN_SECONDS
                if not stage.cook_active:
                    duration += LOAD_OVEN_SECONDS
            if duration > MAX_STEP_SECONDS:
                raise ValueError("Общее время приготовления блюда не должно превышать сутки.")
        return self

    def staged_recipe(self, stages: Stages) -> Recipe:
        steps: list[Step] = []
        before_cook: list[str] = []
        if stages.preheat_minutes:
            oven = {"temperature_celsius": self.temperature_celsius, "equipment": {"oven": 1}}
            steps += [
                Step(
                    id="turn-on-oven",
                    name=f"Включить духовку на {self.temperature_celsius} °C",
                    duration_seconds=TURN_ON_OVEN_SECONDS,
                    active=True,
                    **oven,
                ),
                Step(
                    id="preheat",
                    name="Дождаться разогрева духовки",
                    duration_seconds=stages.preheat_minutes * 60,
                    active=False,
                    depends_on=["turn-on-oven"],
                    **oven,
                ),
            ]
            before_cook.append("preheat")
        if stages.prep_minutes:
            steps.append(
                Step(
                    id="prep",
                    name=self.instructions.prep,
                    duration_seconds=stages.prep_minutes * 60,
                    active=True,
                )
            )
            before_cook.append("prep")
        if stages.preheat_minutes and not stages.cook_active:
            # Готовка без участия человека начинается, когда блюдо уже в духовке.
            steps.append(
                Step(
                    id="load",
                    name="Поставить блюдо в разогретую духовку",
                    duration_seconds=LOAD_OVEN_SECONDS,
                    active=True,
                    depends_on=before_cook,
                    **oven,
                )
            )
            before_cook = ["load"]
        steps.append(
            Step(
                id="cook",
                name=self.instructions.cook,
                duration_seconds=stages.cook_minutes * 60,
                active=stages.cook_active,
                temperature_celsius=self.temperature_celsius,
                equipment=dict.fromkeys(self.equipment, 1),
                depends_on=before_cook,
            )
        )
        if stages.serve_minutes:
            steps.append(
                Step(
                    id="serve",
                    name=self.instructions.serve,
                    duration_seconds=stages.serve_minutes * 60,
                    active=True,
                    depends_on=["cook"],
                )
            )
        return Recipe(id=self.id, name=self.name, ingredients=self.ingredients, steps=steps)

    def to_recipe(self) -> Recipe:
        if self.stages:
            return self.staged_recipe(self.stages)
        # Блюда, сохранённые без этапов, делятся по общему времени и работе руками.
        total = self.total_minutes * 60
        active = self.active_minutes * 60
        cook_active = active == total
        if cook_active:
            prep = serve = min(60, active // 3)
        else:
            serve = min(60, active // 2)
            prep = active - serve

        # Шаги нулевой длины не нужны: их пришлось бы подтверждать без дела.
        steps: list[Step] = []
        if prep:
            steps.append(
                Step(id="prep", name=self.instructions.prep, duration_seconds=prep, active=True)
            )
        steps.append(
            Step(
                id="cook",
                name=self.instructions.cook,
                duration_seconds=total - prep - serve,
                active=cook_active,
                temperature_celsius=self.temperature_celsius,
                equipment=dict.fromkeys(self.equipment, 1),
                depends_on=["prep"] if prep else [],
            )
        )
        if serve:
            steps.append(
                Step(
                    id="serve",
                    name=self.instructions.serve,
                    duration_seconds=serve,
                    active=True,
                    depends_on=["cook"],
                )
            )
        return Recipe(id=self.id, name=self.name, ingredients=self.ingredients, steps=steps)


DishChoice = Annotated[CatalogDish | CustomDish, Field(discriminator="type")]


class CreatePlanRequest(BaseModel):
    dishes: list[DishChoice] = Field(min_length=2, max_length=3)
    kitchen: KitchenProfile

    def resolve_recipes(self, catalog: Iterable[Recipe]) -> list[Recipe]:
        available = {recipe.id: recipe for recipe in catalog}
        recipes = []
        for choice in self.dishes:
            if isinstance(choice, CustomDish):
                recipes.append(choice.to_recipe())
            elif choice.id in available:
                recipes.append(available[choice.id])
            else:
                raise RecipeNotFound(
                    "Одно из выбранных блюд больше недоступно. Обновите выбор.",
                    {"recipe_id": choice.id},
                )
        return recipes


class StepProgress(BaseModel):
    recipe_id: Identifier
    id: Identifier
    started_at: AwareDatetime
    expected_end_at: AwareDatetime
    completed_at: AwareDatetime | None


class RecalculatePlanRequest(BaseModel):
    recipes: list[Recipe] = Field(min_length=2, max_length=3)
    kitchen: KitchenProfile
    started_at: AwareDatetime
    now: AwareDatetime
    progress: list[StepProgress] = Field(max_length=3 * MAX_RECIPE_STEPS)

    def timings_microseconds(self) -> tuple[dict[StepKey, Progress], int]:
        microsecond = timedelta(microseconds=1)

        def elapsed(instant: AwareDatetime) -> int:
            return (instant - self.started_at) // microsecond

        progress = {}
        if self.now < self.started_at:
            raise InvalidProgress("Время пересчёта раньше начала готовки.")
        for step in self.progress:
            key = (step.recipe_id, step.id)
            if (
                key in progress
                or not self.started_at <= step.started_at <= self.now
                or step.expected_end_at < step.started_at
                or (
                    step.completed_at is not None
                    and not step.started_at <= step.completed_at <= self.now
                )
            ):
                raise InvalidProgress("Проверьте время начатых и завершённых шагов.")
            progress[key] = Progress(
                elapsed(step.started_at),
                elapsed(step.expected_end_at),
                elapsed(step.completed_at) if step.completed_at is not None else None,
            )
        return progress, elapsed(self.now)


class PlannedStep(BaseModel):
    id: str
    recipe_id: str
    name: str
    start_seconds: int
    duration_seconds: int
    active: bool
    temperature_celsius: int | None
    can_start: bool


class PlanResponse(BaseModel):
    recipes: tuple[Recipe, ...]
    steps: list[PlannedStep]
    notes: list[str]
    duration_seconds: int

    @classmethod
    def from_plan(cls, problem: PlanningProblem, plan: Plan):
        steps = []
        for key in sorted(plan.intervals, key=lambda key: plan.intervals[key].start):
            step = problem.steps[key]
            interval = plan.intervals[key]
            steps.append(
                PlannedStep(
                    id=key[1],
                    recipe_id=key[0],
                    name=step.name or step.id,
                    start_seconds=interval.start,
                    duration_seconds=interval.end - interval.start,
                    active=step.active,
                    temperature_celsius=step.temperature_celsius,
                    can_start=key in plan.startable,
                )
            )
        return cls(
            recipes=problem.recipes,
            steps=steps,
            notes=oven_notes(problem, plan),
            duration_seconds=max(interval.end for interval in plan.intervals.values()),
        )


def oven_notes(problem: PlanningProblem, plan: Plan) -> list[str]:
    oven_uses = sorted(
        (use for use in problem.uses if use.kind == "oven"),
        key=lambda use: plan.intervals[use.steps[0]].start,
    )
    names = {recipe.id: recipe.name for recipe in problem.recipes}
    temperatures_by_dish: dict[str, set[int]] = {}
    sequence = []
    for use in oven_uses:
        recipe_id = use.steps[0][0]
        temperatures = {
            temperature
            for key in use.steps
            if (temperature := problem.steps[key].temperature_celsius) is not None
        }
        name = f"«{names[recipe_id]}»"
        if temperatures:
            temperatures_by_dish.setdefault(recipe_id, set()).update(temperatures)
            readings = " / ".join(f"{value} °C" for value in sorted(temperatures))
            name += f" ({readings})"
        sequence.append(name)
    if len(temperatures_by_dish) < 2 or len(set().union(*temperatures_by_dish.values())) < 2:
        return []
    order = " → ".join(sequence)
    return [f"Блюдам нужны разные температуры. Духовка используется по очереди · {order}."]
