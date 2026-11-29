from graphlib import CycleError, TopologicalSorter
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

EQUIPMENT_ORDER = ("burner", "pot", "pan", "oven")
Equipment = Literal["burner", "pot", "pan", "oven"]
Quantity = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
DishName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Instruction = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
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


class Recipe(BaseModel):
    id: Identifier
    name: DishName
    ingredients: list[str] = Field(default_factory=list, max_length=100)
    steps: list[Step] = Field(min_length=1, max_length=MAX_RECIPE_STEPS)

    @model_validator(mode="after")
    def check_dependencies(self):
        graph = {step.id: step.depends_on for step in self.steps}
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
        return self
