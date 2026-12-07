/**
 * Filters a BUILTIN_PANELS/BUILTIN_ACTIONS list down to the ids
 * enabled by config/vulniverse.toml (fetched via
 * HttpRepository.getCapabilities()). An id absent from the flags —
 * no config file, or the id just isn't mentioned — defaults to
 * enabled, so a deployment with no config behaves exactly like one
 * with everything turned on, except the ids in OFF_BY_DEFAULT.
 */
// The browser-only CVE panel replaces the backend one, so only on when asked for.
const OFF_BY_DEFAULT = new Set(["cve-program-browser"]);

export function filterEnabled<T extends { id: string }>(
  items: T[],
  flags: Record<string, boolean>,
): T[] {
  return items.filter((item) => flags[item.id] ?? !OFF_BY_DEFAULT.has(item.id));
}
