import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { maximumDishMinutes, phases, stageTotals } from "./customDishes";
import type { CustomDish, Stages } from "./customDishes";
import { isEquipment } from "./useCatalog";

const options = [
  { value: "burner", label: "Конфорка" },
  { value: "oven", label: "Духовка" },
  { value: "pot", label: "Кастрюля" },
  { value: "pan", label: "Сковорода" },
] as const;

function OvenTemperatureField() {
  return (
    <label className="form-field">
      Температура духовки, °C
      <input
        name="temperature"
        type="number"
        min="1"
        max="350"
        step="1"
        inputMode="numeric"
        required
      />
    </label>
  );
}

export function SavedDishTemperature({
  dish,
  onSave,
}: {
  dish: CustomDish;
  onSave: (dish: CustomDish) => boolean;
}) {
  const [error, setError] = useState("");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const selectDish = form
      .closest("li")
      ?.querySelector<HTMLButtonElement>(".recipe");
    const temperature = Number(new FormData(form).get("temperature"));
    if (onSave({ ...dish, temperature_celsius: temperature })) {
      requestAnimationFrame(() => selectDish?.focus());
    } else {
      setError("Браузер не смог сохранить температуру. Попробуйте ещё раз.");
    }
  }

  return (
    <form
      className="recipe-details"
      aria-label={`Температура для блюда «${dish.name}»`}
      onSubmit={save}
    >
      <OvenTemperatureField />
      <button className="button" type="submit">
        Сохранить температуру
      </button>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

type Minutes = Record<"preheat" | "prep" | "cook" | "serve", string>;

/** Пустые этапы кроме готовки считаются нулевыми. null — время указано неверно. */
function readStages(
  minutes: Minutes,
  usesOven: boolean,
  cookActive: boolean,
): Stages | null {
  const stages: Stages = {
    preheat_minutes: usesOven ? Number(minutes.preheat) : 0,
    prep_minutes: Number(minutes.prep),
    cook_minutes: Number(minutes.cook),
    cook_active: cookActive,
    serve_minutes: Number(minutes.serve),
  };
  const times = [
    stages.preheat_minutes,
    stages.prep_minutes,
    stages.cook_minutes,
    stages.serve_minutes,
  ];
  return times.every((time) => Number.isSafeInteger(time) && time >= 0) &&
    stages.cook_minutes >= 1 &&
    stageTotals(stages).total <= maximumDishMinutes
    ? stages
    : null;
}

export function CustomDishForm({
  onBack,
  onSave,
}: {
  onBack: () => void;
  onSave: (dish: CustomDish) => boolean;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState("");
  const [usesOven, setUsesOven] = useState(false);
  const [cookActive, setCookActive] = useState(false);
  const [minutes, setMinutes] = useState<Minutes>({
    preheat: "10",
    prep: "",
    cook: "",
    serve: "1",
  });
  const stages = readStages(minutes, usesOven, cookActive);
  const totals = stages && stageTotals(stages);

  function minutesField(
    id: keyof Minutes,
    label: string,
    least = 0,
    phase = "",
  ) {
    return (
      <label className="form-field form-minutes">
        <span>
          {label}
          {phase && <span className="visually-hidden">: {phase}</span>}
        </span>
        <input
          name={`${id}-minutes`}
          type="number"
          min={least}
          max={maximumDishMinutes}
          step="1"
          inputMode="numeric"
          required={least > 0}
          placeholder="0"
          value={minutes[id]}
          onChange={(event) =>
            setMinutes({ ...minutes, [id]: event.currentTarget.value })
          }
        />
      </label>
    );
  }

  useEffect(() => {
    title.current?.focus();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    if (!name) {
      setError("Введите название блюда.");
      const input = event.currentTarget.elements.namedItem("name");
      if (input instanceof HTMLInputElement) input.focus();
      return;
    }
    if (!stages || !totals) {
      setError(
        "Укажите время этапов целыми минутами. Готовка занимает хотя бы минуту, всё блюдо — не больше суток.",
      );
      return;
    }

    const instruction = (phase: (typeof phases)[number]) =>
      String(data.get(phase.id) ?? "").trim() || phase.example;
    const temperature = data.get("temperature");
    const idBytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(idBytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const dish: CustomDish = {
      id: `custom:${id}`,
      name,
      total_minutes: totals.total,
      active_minutes: totals.active,
      equipment: data.getAll("equipment").filter(isEquipment),
      ...(temperature && { temperature_celsius: Number(temperature) }),
      ingredients: [],
      instructions: {
        prep: instruction(phases[0]),
        cook: instruction(phases[1]),
        serve: instruction(phases[2]),
      },
      stages,
    };
    if (!onSave(dish))
      setError("Браузер не смог сохранить блюдо. Попробуйте ещё раз.");
  }

  return (
    <main className="shell page plan-page">
      <button className="button plan-back" type="button" onClick={onBack}>
        <ArrowLeft size={18} aria-hidden="true" />К выбору блюд
      </button>
      <div className="intro screen-intro">
        <h1 ref={title} tabIndex={-1}>
          Своё блюдо
        </h1>
        <p>Добавьте рецепт в каталог на этом устройстве.</p>
      </div>

      <form className="dish-form" onSubmit={save} onChange={() => setError("")}>
        <section
          className="plan-panel form-panel"
          aria-labelledby="dish-data-title"
        >
          <div className="panel-heading">
            <h2 id="dish-data-title">Блюдо и оборудование</h2>
          </div>
          <label className="form-field">
            Название блюда
            <input
              name="name"
              required
              maxLength={100}
              placeholder="Например, омлет с зеленью"
            />
          </label>
          <fieldset className="form-equipment">
            <legend>Оборудование</legend>
            <div>
              {options.map(({ value, label }) => (
                <label key={value}>
                  <input
                    name="equipment"
                    type="checkbox"
                    value={value}
                    onChange={
                      value === "oven"
                        ? (event) => setUsesOven(event.currentTarget.checked)
                        : undefined
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {usesOven && (
            <div className="form-pair">
              <OvenTemperatureField />
              {minutesField("preheat", "Разогрев, мин")}
            </div>
          )}
        </section>

        <section
          className="plan-panel form-panel"
          aria-labelledby="dish-steps-title"
        >
          <div className="panel-heading">
            <h2 id="dish-steps-title">Этапы и время</h2>
          </div>
          <p className="plan-note">
            Подготовка и подача требуют ваших рук. Если этап не нужен, поставьте
            0.
          </p>
          {phases.map(({ id, label, example }) => (
            <div className="form-stage" key={id}>
              <div className="form-stage-row">
                <label className="form-field">
                  {label}
                  <textarea
                    name={id}
                    rows={2}
                    maxLength={500}
                    placeholder={example}
                  />
                </label>
                {minutesField(id, "Минуты", id === "cook" ? 1 : 0, label)}
              </div>
              {id === "cook" && (
                <div
                  className="form-choice"
                  role="group"
                  aria-label="Во время готовки"
                >
                  {[false, true].map((hands) => (
                    <button
                      type="button"
                      key={String(hands)}
                      aria-pressed={cookActive === hands}
                      onClick={() => setCookActive(hands)}
                    >
                      {hands ? "Нужны руки" : "Готовится само"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          <p className="form-total" role="status">
            {totals
              ? `Всего около ${totals.total} мин, из них руками ${totals.active} мин`
              : "Укажите время готовки, и здесь появится итог."}
          </p>
        </section>

        <div className="form-actions">
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <button className="button primary-button" type="submit">
            Сохранить блюдо
          </button>
        </div>
      </form>
    </main>
  );
}
