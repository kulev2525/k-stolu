import { Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { undoWindowMs } from "./cookingSession";
import type { CookingSession } from "./cookingSession";

export function UndoCompletion({
  session,
  onUndo,
}: {
  session: CookingSession;
  onUndo: () => void;
}) {
  const expiresAt = (session.undo?.at ?? 0) + undoWindowMs;
  const [visible, setVisible] = useState(() => Date.now() < expiresAt);
  useEffect(() => {
    const timer = window.setTimeout(
      () => setVisible(false),
      Math.max(0, expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  if (!visible) return null;
  return (
    <aside className="undo-step" aria-label="Последнее действие">
      <span role="status">Шаг завершён</span>
      <button className="button" type="button" onClick={onUndo}>
        <Undo2 size={17} aria-hidden="true" /> Отменить «Готово»
      </button>
    </aside>
  );
}
