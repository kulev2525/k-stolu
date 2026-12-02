from graphlib import CycleError, TopologicalSorter
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

EQUIPMENT_ORDER = ("burner", "pot", "pan", "oven")
Equipment = Literal["burner", "pot", "pan", "oven"]
Quantity = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
DishName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Instruction = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Ingredient = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Temperature = Annotated[int, Field(strict=True, gt=0, le=350)]
MAX_RECIPE_STEPS = 30
MAX_STEP_SECONDS = 24 * 60 * 60


class Step(BaseModel):
    id: Identifier
    name: Instruction | None = None
    duration_seconds: int = Field(strict=True, ge=0, le=MAX_STEP_SECONDS)
    active: bool
    temperature_celsius: Temperature | None = None
    equipment: dict[Equipment, Quantity] = Field(default_factory=dict)
    depends_on: list[Identifier] = Field(default_factory=list, max_length=MAX_RECIPE_STEPS - 1)
    immediate_followup: Identifier | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class Recipe(BaseModel):
    id: Identifier
    name: DishName
    ingredients: list[Ingredient] = Field(default_factory=list, max_length=100)
    steps: list[Step] = Field(min_length=1, max_length=MAX_RECIPE_STEPS)

    @model_validator(mode="after")
    def check_dependencies(self):
        steps = {step.id: step for step in self.steps}
        graph = {key: step.depends_on for key, step in steps.items()}
        if len(graph) != len(self.steps):
            raise ValueError("В рецепте повторяются шаги.")
        if any(len(deps) != len(set(deps)) for deps in graph.values()):
            raise ValueError("В рецепте повторяются зависимости шага.")
        if any(dependency not in graph for deps in graph.values() for dependency in deps):
            raise ValueError("В рецепте указана зависимость от отсутствующего шага.")
        try:
            TopologicalSorter(graph).prepare()
        except CycleError as error:
            raise ValueError("В рецепте есть цикл зависимостей.") from error
        for step in self.steps:
            if step.immediate_followup is None:
                continue
            followup = steps.get(step.immediate_followup)
            if (
                step.active
                or followup is None
                or not followup.active
                or followup.depends_on != [step.id]
                or followup.equipment != step.equipment
            ):
                raise ValueError(
                    "Сразу после пассивного шага можно запланировать активный шаг "
                    "с тем же оборудованием и без других зависимостей."
                )
        return self
