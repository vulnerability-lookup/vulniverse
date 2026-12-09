export function formatDate(
  value: unknown,
): string | null {
  if (
    typeof value !== "string"
    || value === ""
  ) {
    return null;
  }

  const date =
    new Date(value);

  return Number.isNaN(
    date.getTime(),
  )
    ? value
    : date.toLocaleString(
        undefined,
        {
          dateStyle: "medium",
          timeStyle: "short",
        },
      );
}


export function formatValue(
  value: unknown,
): string {
  return typeof value === "string"
    ? value
    : JSON.stringify(value);
}


export function isComplexValue(
  value: unknown,
): boolean {
  return (
    typeof value === "object"
    && value !== null
  );
}


export function formatValueJson(
  value: unknown,
): string {
  return JSON.stringify(
    value,
    null,
    2,
  );
}


// Records are shared between users; only ever link http(s), never
// javascript:, data: and friends.
export function safeUrl(
  value: unknown,
): string | undefined {
  return typeof value === "string" && /^https?:\/\//i.test(value)
    ? value
    : undefined;
}


/*
 * A day without a time (e.g. "2026-10-05"), as that day wherever the
 * reader is: dates alone are UTC days, so they're shown in UTC.
 */
export function formatDay(
  value: unknown,
): string | null {
  if (typeof value !== "string" || value === "") {
    return null;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
}


const DURATION_UNITS: Array<[number, string]> = [
  [86400, "d"],
  [3600, "h"],
  [60, "min"],
];

/*
 * A duration in its two largest units, e.g. "2 d 6 h", "45 min";
 * under a minute "0 min". Negative durations get a minus sign.
 */
export function formatDuration(
  seconds: number,
): string {
  const sign = seconds < 0 ? "−" : "";
  let rest = Math.round(Math.abs(seconds));
  const first = DURATION_UNITS.findIndex(([size]) => rest >= size);

  if (first === -1) {
    return `${sign}0 min`;
  }

  const parts = DURATION_UNITS.slice(first, first + 2).flatMap(([size, unit]) => {
    const count = Math.floor(rest / size);
    rest -= count * size;
    return count ? [`${count} ${unit}`] : [];
  });

  return sign + parts.join(" ");
}
