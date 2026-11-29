const clock = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
});

export function clockText(timestamp: number) {
  return clock.format(timestamp);
}

export function localMinute(timestamp: number) {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function dayAndTime(timestamp: number, now: number) {
  const date = new Date(timestamp);
  const today = new Date(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day =
    date.toDateString() === today.toDateString()
      ? "сегодня"
      : date.toDateString() === tomorrow.toDateString()
        ? "завтра"
        : date.toLocaleDateString("ru-RU", {
            day: "numeric",
            month: "long",
            year: "numeric",
          });
  return `${day} в ${clockText(timestamp)}`;
}

export function elapsedClock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function durationText(seconds: number, roundToMinute = false) {
  const minutes = roundToMinute
    ? Math.ceil(seconds / 60)
    : Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  const secondsLeft = roundToMinute ? 0 : seconds % 60;
  const parts = [
    hours ? `${hours} ч` : "",
    remainder ? `${remainder} мин` : "",
    secondsLeft ? `${secondsLeft} с` : "",
  ].filter(Boolean);
  return parts.join(" ") || "0 мин";
}
