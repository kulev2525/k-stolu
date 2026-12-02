let audio: AudioContext | undefined;

export async function enableTimerSound() {
  if (typeof AudioContext !== "function") return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") await audio.resume();
  } catch {
    // The countdown still shows the completion prompt if audio is unavailable.
  }
}

// timer — вышло время, now — пора начинать шаг, soon — шаг начнётся через минуту
const vibration = {
  timer: [300, 120, 300, 120, 300],
  now: [200, 100, 200],
  soon: [120],
};

export function vibrate(pattern: number | number[]) {
  // В Safari на iPhone вибрации нет, остаются звук и экран.
  return navigator.vibrate?.(pattern) ?? false;
}

export function signalCook(kind: keyof typeof vibration) {
  const vibrated =
    document.visibilityState === "visible" && vibrate(vibration[kind]);
  if (audio?.state !== "running") return vibrated;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  const start = audio.currentTime;
  tone.frequency.value = kind === "soon" ? 520 : 660;
  volume.gain.setValueAtTime(0.12, start);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
  tone.connect(volume).connect(audio.destination);
  tone.start(start);
  tone.stop(start + 0.4);
  return true;
}
