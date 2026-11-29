import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { maximumDishMinutes, phases } from "./customDishes";
import type { CustomDish } from "./customDishes";
import { isEquipment } from "./useCatalog";

const options = [
  { value: "burner", label: "Конфорка" },
  { value: "oven", label: "Духовка" },
  { value: "pot", label: "Кастрюля" },
  { value: "pan", label: "Сковорода" },
] as const;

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

  useEffect(() => {
    title.current?.focus();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const total = Number(data.get("total"));
    const active = Number(data.get("active"));
    if (!name) {
      setError("Введите название блюда.");
      const input = event.currentTarget.elements.namedItem("name");
      if (input instanceof HTMLInputElement) input.focus();
      return;
    }
    if (
      !Number.isSafeInteger(total) ||
      !Number.isSafeInteger(active) ||
      total < 1 ||
      total > maximumDishMinutes ||
      active < 0 ||
      active > total
    ) {
      setError(
        "Укажите время целыми минутами. Работа руками должна укладываться в общее время.",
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
      total_minutes: total,
      active_minutes: active,
      equipment: data.getAll("equipment").filter(isEquipment),
      ...(temperature && { temperature_celsius: Number(temperature) }),
      ingredients: [],
      instructions: {
        prep: instruction(phases[0]),
        cook: instruction(phases[1]),
        serve: instruction(phases[2]),
      },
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
            <h2 id="dish-data-title">Блюдо и время</h2>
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
          <div className="form-pair">
            <label className="form-field">
              Общее время, мин
              <input
                name="total"
                type="number"
                min="1"
                max={maximumDishMinutes}
                step="1"
                inputMode="numeric"
                required
              />
            </label>
            <label className="form-field">
              Работа руками, мин
              <input
                name="active"
                type="number"
                min="0"
                max={maximumDishMinutes}
                step="1"
                inputMode="numeric"
                required
              />
            </label>
          </div>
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
            <label className="form-field">
              Температура духовки, °C
              <input
                name="temperature"
                type="number"
                min="1"
                max="350"
                step="1"
                inputMode="numeric"
              />
            </label>
          )}
        </section>

        <section
          className="plan-panel form-panel"
          aria-labelledby="dish-steps-title"
        >
          <div className="panel-heading">
            <h2 id="dish-steps-title">Шаги</h2>
          </div>
          <p className="plan-note">
            Можно уточнить, что делаете на каждом этапе.
          </p>
          {phases.map(({ id, label, example }) => (
            <label className="form-field" key={id}>
              {label}
              <textarea
                name={id}
                rows={2}
                maxLength={500}
                placeholder={example}
              />
            </label>
          ))}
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
