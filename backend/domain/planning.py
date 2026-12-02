from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from graphlib import TopologicalSorter
from heapq import heappop, heappush
from itertools import permutations

from .equipment import EquipmentChecker
from .recipes import EQUIPMENT_ORDER, Recipe

StepKey = tuple[str, str]


@dataclass(frozen=True)
class Interval:
    start: int
    end: int


@dataclass(frozen=True)
class Progress:
    start: int
    due: int
    completed: int | None


@dataclass(frozen=True)
class Plan:
    intervals: dict[StepKey, Interval]
    startable: frozenset[StepKey]


@dataclass(frozen=True)
class ResourceUse:
    kind: str
    amount: int
    steps: tuple[StepKey, ...]


class PlanningError(Exception):
    code: str

    def __init__(self, message: str, details: object = None):
        super().__init__(message)
        self.details = details


class InvalidSelection(PlanningError):
    code = "invalid_selection"


class MissingEquipment(PlanningError):
    code = "missing_equipment"


class NoPlanFound(PlanningError):
    code = "no_plan_found"


class InvalidProgress(PlanningError):
    code = "invalid_progress"


class InvalidPlan(PlanningError):
    code = "invalid_plan"


class PlanningProblem:
    def __init__(self, recipes: Iterable[Recipe], equipment: Mapping[str, int]):
        self.recipes = tuple(recipes)
        self.capacity = {kind: equipment.get(kind, 0) for kind in EQUIPMENT_ORDER} | {"cook": 1}
        if not 2 <= len(self.recipes) <= 3:
            raise InvalidSelection("Выберите два или три блюда.")
        if len({recipe.id for recipe in self.recipes}) != len(self.recipes):
            raise InvalidSelection("Выберите разные блюда для одного плана.")

        self.steps = {
            (recipe.id, step.id): step for recipe in self.recipes for step in recipe.steps
        }
        self.dependencies = {
            key: tuple((key[0], parent) for parent in step.depends_on)
            for key, step in self.steps.items()
        }
        self.successors: dict[StepKey, list[StepKey]] = {key: [] for key in self.steps}
        for key, parents in self.dependencies.items():
            for parent in parents:
                self.successors[parent].append(key)

        self.immediate_followups = {
            key: (key[0], step.immediate_followup)
            for key, step in self.steps.items()
            if step.immediate_followup is not None
        }
        self.immediate_steps = set(self.immediate_followups.values())
        self.handoffs = {
            key
            for key, step in self.steps.items()
            if step.active
            and any(
                not self.steps[parent].active
                and self.steps[parent].equipment.keys() & {"burner", "oven"}
                and self.steps[parent].equipment.keys() & step.equipment.keys()
                for parent in self.dependencies[key]
            )
        }
        self.uses = tuple(self._resource_uses())
        self.uses_by_step: dict[StepKey, list[int]] = {key: [] for key in self.steps}
        for index, use in enumerate(self.uses):
            for key in use.steps:
                self.uses_by_step[key].append(index)

    def _resource_uses(self) -> Iterable[ResourceUse]:
        for key, step in self.steps.items():
            if step.active:
                yield ResourceUse("cook", 1, (key,))

        for kind in EQUIPMENT_ORDER:
            demand = {
                key: step.equipment[kind]
                for key, step in self.steps.items()
                if kind in step.equipment
            }
            previous = {
                key: [parent for parent in self.dependencies[key] if parent in demand]
                for key in demand
            }
            following: dict[StepKey, StepKey] = {}
            for key in demand:
                if key in self.immediate_followups:
                    following[key] = self.immediate_followups[key]
                    continue
                children = [child for child in self.successors[key] if child in demand]
                if len(children) == 1:
                    child = children[0]
                    if len(previous[child]) == 1 and demand[key] == demand[child]:
                        following[key] = child

            # An unbranched dependency with the same demand keeps the equipment
            # in use between steps, for example from preheating to loading the oven.
            continued = set(following.values())
            for first in demand:
                if first in continued:
                    continue
                chain = [first]
                while chain[-1] in following:
                    chain.append(following[chain[-1]])
                yield ResourceUse(kind, demand[first], tuple(chain))

    def available_at(self, intervals: Mapping[StepKey, Interval], time: int):
        held = set()
        free = self.capacity.copy()
        for index, use in enumerate(self.uses):
            first = intervals.get(use.steps[0])
            last = intervals.get(use.steps[-1])
            if first and first.start <= time and (last is None or last.end > time):
                held.add(index)
                free[use.kind] -= use.amount
        return held, free

    def can_use(self, key: StepKey, held: set[int], free: Mapping[str, int]) -> bool:
        return all(
            index in held or self.uses[index].amount <= free[self.uses[index].kind]
            for index in self.uses_by_step[key]
        )

    def check_equipment(self):
        labels = {"burner": "конфорок", "pot": "кастрюль", "pan": "сковород", "oven": "духовок"}
        shortages = []
        for recipe in self.recipes:
            required = {
                kind: max(step.equipment.get(kind, 0) for step in recipe.steps)
                for kind in EQUIPMENT_ORDER
            }
            missing = EquipmentChecker.check(required, self.capacity)
            if missing:
                shortages.append(
                    {"recipe_id": recipe.id, "recipe_name": recipe.name, "equipment": missing}
                )
        if shortages:
            summary = "; ".join(
                f"«{item['recipe_name']}» — "
                + ", ".join(
                    f"{labels[kind]} ({count})" for kind, count in item["equipment"].items()
                )
                for item in shortages
            )
            raise MissingEquipment(
                f"Не хватает оборудования. {summary}. Проверьте «Мою кухню» или замените блюдо.",
                shortages,
            )


class PlanValidator:
    @staticmethod
    def _fits_capacity(problem: PlanningProblem, intervals: Iterable[tuple[ResourceUse, Interval]]):
        changes: dict[str, Counter[int]] = {kind: Counter() for kind in problem.capacity}
        for use, interval in intervals:
            changes[use.kind][interval.start] += use.amount
            changes[use.kind][interval.end] -= use.amount
        for kind, events in changes.items():
            used = 0
            for time in sorted(events):
                used += events[time]
                if used > problem.capacity[kind]:
                    return False
        return True

    @classmethod
    def check(
        cls,
        problem: PlanningProblem,
        intervals: Mapping[StepKey, Interval],
        now: int = 0,
        fixed: Mapping[StepKey, Interval] | None = None,
    ) -> bool:
        if intervals.keys() != problem.steps.keys():
            return False
        fixed = fixed or {}
        for key, step in problem.steps.items():
            interval = intervals[key]
            if key in fixed:
                if interval != fixed[key] or not 0 <= interval.start <= interval.end:
                    return False
            elif interval.start < now or interval.end - interval.start != step.duration_seconds:
                return False
            if any(intervals[parent].end > interval.start for parent in problem.dependencies[key]):
                return False
        # A step already timed or completed by the user cannot be moved.
        for parent, followup in problem.immediate_followups.items():
            if parent not in fixed and intervals[parent].end != intervals[followup].start:
                return False
        return cls._fits_capacity(
            problem,
            (
                (use, Interval(intervals[use.steps[0]].start, intervals[use.steps[-1]].end))
                for use in problem.uses
            ),
        )

    @classmethod
    def check_history(
        cls, problem: PlanningProblem, progress: Mapping[StepKey, Progress], now: int
    ) -> bool:
        if now < 0 or progress.keys() - problem.steps.keys():
            return False
        completed = {
            key: actual.completed
            for key, actual in progress.items()
            if actual.completed is not None
        }
        for key, actual in progress.items():
            if not 0 <= actual.start <= now or actual.due < actual.start:
                return False
            if key in completed and not actual.start <= completed[key] <= now:
                return False
            if any(
                completed.get(parent, now + 1) > actual.start
                for parent in problem.dependencies[key]
            ):
                return False
        return cls._fits_capacity(
            problem,
            (
                (use, Interval(progress[use.steps[0]].start, completed.get(use.steps[-1], now + 1)))
                for use in problem.uses
                if use.steps[0] in progress
            ),
        )


def _startable(
    problem: PlanningProblem, fixed: Mapping[StepKey, Interval], now: int
) -> frozenset[StepKey]:
    held, free = problem.available_at(fixed, now)
    done = {key for key, interval in fixed.items() if interval.end <= now}
    return frozenset(
        key
        for key in problem.steps.keys() - fixed.keys()
        if all(parent in done for parent in problem.dependencies[key])
        and problem.can_use(key, held, free)
    )


def _place(
    problem: PlanningProblem,
    order: Iterable[StepKey],
    now: int,
    fixed: Mapping[StepKey, Interval],
    defer: Mapping[str, int],
    serial: bool = False,
) -> dict[StepKey, Interval] | None:
    intervals = dict(fixed)
    pending = dict.fromkeys(key for key in order if key not in fixed)
    priority = {key: rank for rank, key in enumerate(pending)}
    # Only steps with scheduled parents have a known earliest start.
    frontier: dict[StepKey, int] = {}

    def add_if_ready(key: StepKey):
        parents = problem.dependencies[key]
        if all(parent in intervals for parent in parents):
            frontier[key] = max((intervals[parent].end for parent in parents), default=0)

    for key in pending:
        add_if_ready(key)

    held, free = problem.available_at(intervals, now)
    releases: list[tuple[int, int]] = []
    for index in held:
        last = problem.uses[index].steps[-1]
        if last in intervals:
            heappush(releases, (intervals[last].end, index))
    cook_busy_until = max(
        (interval.end for key, interval in fixed.items() if problem.steps[key].active),
        default=now,
    )

    while pending:
        while releases and releases[0][0] <= now:
            _, index = heappop(releases)
            held.remove(index)
            use = problem.uses[index]
            free[use.kind] += use.amount

        recipe_id = next(iter(pending))[0] if serial else None
        # Reserve the cook when a timed step will need an immediate follow-up.
        reserved = []
        reserved_until = max(now, cook_busy_until)
        for at, key in sorted(
            (at, key) for key, at in frontier.items() if key in problem.immediate_steps
        ):
            if serial and key[0] != recipe_id:
                continue
            start = max(at, reserved_until)
            reserved_until = start + problem.steps[key].duration_seconds
            reserved.append(Interval(start, reserved_until))
        upcoming = min(
            (
                at
                for key, at in frontier.items()
                if at > now and key in problem.handoffs and (not serial or key[0] == recipe_id)
            ),
            default=None,
        )
        next_time = releases[0][0] if releases else None
        chosen = None
        best_rank = None
        for key, at in frontier.items():
            if serial and key[0] != recipe_id:
                continue
            step = problem.steps[key]
            earliest = max(at, defer.get(key[0], 0))
            followup = problem.immediate_followups.get(key)
            if followup is not None:
                duration = problem.steps[followup].duration_seconds
                finish = max(earliest + step.duration_seconds, cook_busy_until)
                for slot in reserved:
                    if finish + duration <= slot.start:
                        break
                    finish = max(finish, slot.end)
                earliest = finish - step.duration_seconds
            if earliest > now:
                if next_time is None or earliest < next_time:
                    next_time = earliest
                continue
            immediate = key in problem.immediate_steps
            handoff = key in problem.handoffs
            if (
                step.active
                and not immediate
                and reserved
                and now + step.duration_seconds > reserved[0].start
            ):
                continue
            if (
                not (handoff or immediate)
                and upcoming is not None
                and step.active
                and now + step.duration_seconds > upcoming
            ):
                continue
            rank = (
                not immediate,
                followup is None,
                not handoff,
                at if immediate or handoff else 0,
                priority[key],
            )
            if (best_rank is None or rank < best_rank) and problem.can_use(key, held, free):
                chosen, best_rank = key, rank

        if chosen is None:
            if upcoming is not None and (next_time is None or upcoming < next_time):
                next_time = upcoming
            if next_time is None:
                return None
            now = next_time
            continue

        end = now + problem.steps[chosen].duration_seconds
        intervals[chosen] = Interval(now, end)
        if problem.steps[chosen].active:
            cook_busy_until = end
        del pending[chosen]
        del frontier[chosen]
        for index in problem.uses_by_step[chosen]:
            use = problem.uses[index]
            if index not in held:
                held.add(index)
                free[use.kind] -= use.amount
            if chosen == use.steps[-1]:
                heappush(releases, (end, index))
        for child in problem.successors[chosen]:
            if child in pending:
                add_if_ready(child)
        if serial and not any(other[0] == recipe_id for other in pending):
            now = max(
                interval.end for other, interval in intervals.items() if other[0] == recipe_id
            )
    return intervals


class Scheduler:
    @staticmethod
    def _priorities(problem: PlanningProblem):
        critical: dict[StepKey, int] = {}
        for key in reversed(tuple(TopologicalSorter(problem.dependencies).static_order())):
            critical[key] = problem.steps[key].duration_seconds + max(
                (critical[child] for child in problem.successors[key]), default=0
            )
        yield sorted(problem.steps, key=lambda key: -critical[key])
        yield sorted(problem.steps, key=lambda key: (problem.steps[key].active, -critical[key]))

        def oven_temperature(recipe: Recipe) -> int:
            return min(
                (
                    step.temperature_celsius
                    for step in recipe.steps
                    if "oven" in step.equipment and step.temperature_celsius is not None
                ),
                default=351,
            )

        ids = [recipe.id for recipe in sorted(problem.recipes, key=oven_temperature)]
        for permutation in permutations(ids):
            rank = {recipe: index for index, recipe in enumerate(permutation)}
            yield sorted(problem.steps, key=lambda key: (rank[key[0]], -critical[key]))

    @classmethod
    def build(
        cls,
        problem: PlanningProblem,
        now: int = 0,
        fixed: Mapping[StepKey, Interval] | None = None,
    ) -> Plan:
        problem.check_equipment()
        fixed = fixed or {}
        started = {recipe_id for recipe_id, _ in fixed}
        best = None
        best_score = None
        rejected = False

        def consider(intervals: dict[StepKey, Interval]) -> dict[str, int]:
            nonlocal best, best_score, rejected
            finish: dict[str, int] = {}
            for (recipe_id, _), interval in intervals.items():
                finish[recipe_id] = max(finish.get(recipe_id, 0), interval.end)
            last = max(finish.values())
            score = (last - min(finish.values()), last)
            if best_score is None or score < best_score:
                if not PlanValidator.check(problem, intervals, now, fixed):
                    rejected = True
                    return {}
                best, best_score = intervals, score
            return finish

        seen_orders = set()
        for proposed in cls._priorities(problem):
            order = tuple(key for key in proposed if key not in fixed)
            if order in seen_orders:
                continue
            seen_orders.add(order)
            candidate = _place(problem, order, now, fixed, {})
            if candidate is None:
                continue
            finish = consider(candidate)
            if not finish:
                continue
            last = max(finish.values())
            first = dict.fromkeys(finish, last)
            for (recipe_id, _), interval in candidate.items():
                first[recipe_id] = min(first[recipe_id], interval.start)
            # Try serving together and just before the last hands-on step,
            # so two plating actions do not compete for the same cook.
            margin = max(
                (
                    problem.steps[key].duration_seconds
                    for key, interval in candidate.items()
                    if interval.end == last and problem.steps[key].active
                ),
                default=0,
            )
            for padding in sorted({0, margin}):
                defer = {
                    recipe_id: first[recipe_id] + last - end - padding
                    for recipe_id, end in finish.items()
                    if end < last
                    and recipe_id not in started
                    and first[recipe_id] + last - end - padding > now
                }
                if any(time > first[recipe_id] for recipe_id, time in defer.items()):
                    adjusted = _place(problem, order, now, fixed, defer)
                    if adjusted is not None:
                        consider(adjusted)

        if best is None and not fixed:
            # If greedy placement locks equipment in a circular wait, try one dish at a time.
            for recipe_order in permutations(problem.recipes):
                order = [(recipe.id, step.id) for recipe in recipe_order for step in recipe.steps]
                candidate = _place(problem, order, now, fixed, {}, serial=True)
                if candidate is not None:
                    consider(candidate)
        if best is None:
            if rejected:
                raise InvalidPlan("Ошибка расчёта плана. Попробуйте ещё раз.")
            raise NoPlanFound("Не удалось составить план для этих блюд и доступного оборудования.")
        return Plan(best, _startable(problem, fixed, now))


class Recalculator:
    @staticmethod
    def recalc(
        problem: PlanningProblem,
        progress: Mapping[StepKey, Progress],
        now: int,
        *,
        ticks_per_second: int = 1,
    ) -> Plan:
        if not PlanValidator.check_history(problem, progress, now):
            raise InvalidProgress("Начатые шаги конфликтуют. Проверьте состояние готовки.")
        # Check actual overlaps before projecting timestamps onto the plan's whole seconds.
        now_seconds = now // ticks_per_second
        fixed = {
            key: Interval(
                actual.start // ticks_per_second,
                actual.completed // ticks_per_second
                if actual.completed is not None
                else max(actual.due // ticks_per_second, now_seconds + 1),
            )
            for key, actual in progress.items()
        }
        return Scheduler.build(problem, now_seconds, fixed)
