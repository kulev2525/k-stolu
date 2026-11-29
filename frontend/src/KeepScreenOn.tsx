import { useEffect, useState } from "react";

const preferenceKey = "k-stolu:awake-session";

export function KeepScreenOn({ sessionId }: { sessionId: string }) {
  const supported = Boolean(navigator.wakeLock?.request);
  const [wanted, setWanted] = useState(() => {
    try {
      return supported && sessionStorage.getItem(preferenceKey) === sessionId;
    } catch {
      return false;
    }
  });
  const [held, setHeld] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    try {
      if (wanted) sessionStorage.setItem(preferenceKey, sessionId);
      else sessionStorage.removeItem(preferenceKey);
    } catch {
      // The switch still works when tab storage is unavailable.
    }
    if (!wanted) return;

    let live = true;
    let pending = false;
    let generation = 0;
    let lock: WakeLockSentinel | undefined;

    function stop(message: string) {
      setHeld(false);
      setWanted(false);
      setNotice(message);
    }

    async function acquire() {
      if (document.hidden || pending || (lock && !lock.released)) return;
      pending = true;
      const requestGeneration = generation;
      try {
        const granted = await navigator.wakeLock.request("screen");
        if (!live || generation !== requestGeneration) {
          await granted.release();
          return;
        }
        lock = granted;
        function released() {
          if (!live || lock !== granted) return;
          lock = undefined;
          setHeld(false);
          if (!document.hidden)
            stop("Устройство отключило режим. Его можно включить снова.");
        }
        granted.addEventListener("release", released, { once: true });
        if (granted.released) released();
        else setHeld(true);
      } catch {
        if (live && generation === requestGeneration && !document.hidden)
          stop("Браузер отклонил запрос. Экран может погаснуть.");
      } finally {
        if (generation === requestGeneration) pending = false;
      }
    }

    function relinquish() {
      generation++;
      pending = false;
      const previous = lock;
      lock = undefined;
      if (previous && !previous.released) void previous.release();
    }

    function visibilityChanged() {
      if (document.hidden) {
        relinquish();
        setHeld(false);
      } else void acquire();
    }

    void acquire();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", visibilityChanged);
      relinquish();
    };
  }, [wanted, sessionId]);

  return (
    <div className="wake-control">
      <button
        type="button"
        role="switch"
        aria-checked={held}
        className="button wake-switch"
        onClick={() => {
          if (!supported) {
            setNotice("В этом браузере удержание экрана недоступно.");
            return;
          }
          setNotice("");
          setHeld(false);
          setWanted(!wanted);
        }}
      >
        <span className="wake-track" aria-hidden="true" />
        Не гасить экран
      </button>
      <p role="status">{notice}</p>
    </div>
  );
}
