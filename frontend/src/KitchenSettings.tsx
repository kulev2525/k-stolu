import { Minus, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

export type KitchenProfile = {
  burners: number;
  pots: number;
  pans: number;
  oven: boolean;
};

type KitchenCount = Exclude<keyof KitchenProfile, "oven">;

const storageKey = "k-stolu:kitchen:v1";
const defaultKitchen: KitchenProfile = {
  burners: 4,
  pots: 2,
  pans: 1,
  oven: true,
};

const equipment: {
  key: KitchenCount;
  label: string;
  minimum: number;
  maximum: number;
}[] = [
  { key: "burners", label: "Конфорки", minimum: 1, maximum: 6 },
  {
    key: "pots",
    label: "Кастрюли",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  },
  {
    key: "pans",
    label: "Сковороды",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  },
];

export function loadKitchen(): KitchenProfile {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? "null",
    );
    if (!stored || typeof stored !== "object") return defaultKitchen;

    const profile = { ...defaultKitchen };
    for (const { key, minimum, maximum } of equipment) {
      const amount = (stored as Partial<KitchenProfile>)[key];
      if (
        typeof amount === "number" &&
        Number.isSafeInteger(amount) &&
        amount >= minimum &&
        amount <= maximum
      ) {
        profile[key] = amount;
      }
    }
    if ("oven" in stored && typeof stored.oven === "boolean") {
      profile.oven = stored.oven;
    }
    return profile;
  } catch {
    return defaultKitchen;
  }
}

function plural(n: number, one: string, few: string, many: string) {
  const tens = n % 100;
  const units = n % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  if (units >= 2 && units <= 4) return few;
  return many;
}

function describeKitchen({ burners, oven }: KitchenProfile) {
  const plate = `${burners} ${plural(burners, "конфорка", "конфорки", "конфорок")}`;
  return oven ? `${plate}, духовка` : `${plate}, без духовки`;
}

function describeDinnerKitchen(kitchen: KitchenProfile) {
  const { pots, pans } = kitchen;
  const cookware = [
    `${pots} ${plural(pots, "кастрюля", "кастрюли", "кастрюль")}`,
    `${pans} ${plural(pans, "сковорода", "сковороды", "сковород")}`,
  ];
  return `Для этого ужина выбраны ${[describeKitchen(kitchen), ...cookware].join(", ")}.`;
}

export function KitchenSettings({
  profile,
  dinnerKitchen,
  onSave,
}: {
  profile: KitchenProfile;
  dinnerKitchen?: KitchenProfile;
  onSave: (profile: KitchenProfile) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(profile);
  const [saveError, setSaveError] = useState(false);
  const [saved, setSaved] = useState("");

  function open() {
    setDraft(profile);
    setSaveError(false);
    setSaved("");
    dialog.current?.showModal();
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      setSaveError(true);
      return;
    }
    onSave(draft);
    setSaved(
      dinnerKitchen
        ? "Настройки сохранены для следующего ужина."
        : "Профиль кухни сохранён.",
    );
    dialog.current?.close();
  }

  return (
    <>
      <button className="kitchen-button" onClick={open} type="button">
        <span className="kitchen-label">
          {dinnerKitchen ? "Кухня этого ужина" : "Моя кухня"}
        </span>
        <span className="kitchen-summary">
          {describeKitchen(dinnerKitchen ?? profile)}
        </span>
      </button>
      <span className="visually-hidden" role="status">
        {saved}
      </span>
      <dialog
        ref={dialog}
        className="kitchen-dialog"
        aria-labelledby="kitchen-title"
      >
        <form onSubmit={save}>
          <div className="panel-heading kitchen-heading">
            <h2 id="kitchen-title">
              {dinnerKitchen ? "Кухня для следующего ужина" : "Моя кухня"}
            </h2>
            <button
              className="icon-button"
              type="button"
              aria-label="Закрыть настройки кухни"
              onClick={() => dialog.current?.close()}
            >
              <X aria-hidden="true" size={20} strokeWidth={1.75} />
            </button>
          </div>
          <p className="kitchen-description">
            {dinnerKitchen
              ? describeDinnerKitchen(dinnerKitchen)
              : "Укажите, какое оборудование есть на вашей кухне."}
          </p>
          <div className="equipment">
            {equipment.map(({ key, label, minimum, maximum }) => (
              <div
                className="equipment-row"
                key={key}
                role="group"
                aria-labelledby={`equipment-${key}`}
              >
                <span id={`equipment-${key}`}>{label}</span>
                <div className="counter">
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={`Уменьшить количество: ${label}`}
                    disabled={draft[key] <= minimum}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        [key]: Math.max(minimum, current[key] - 1),
                      }))
                    }
                  >
                    <Minus aria-hidden="true" size={18} />
                  </button>
                  <output aria-label={label}>{draft[key]}</output>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={`Увеличить количество: ${label}`}
                    disabled={draft[key] >= maximum}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        [key]: Math.min(maximum, current[key] + 1),
                      }))
                    }
                  >
                    <Plus aria-hidden="true" size={18} />
                  </button>
                </div>
              </div>
            ))}
            <label className="equipment-row">
              Духовка
              <span className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={draft.oven}
                  onChange={(event) =>
                    setDraft({ ...draft, oven: event.currentTarget.checked })
                  }
                />
                <span className="switch-track" aria-hidden="true" />
              </span>
            </label>
          </div>
          {saveError && (
            <p className="error-message" role="alert">
              Браузер не смог сохранить профиль кухни. Попробуйте ещё раз.
            </p>
          )}
          <button className="button primary-button" type="submit">
            {dinnerKitchen
              ? "Сохранить для следующего ужина"
              : "Сохранить настройки"}
          </button>
        </form>
      </dialog>
    </>
  );
}
