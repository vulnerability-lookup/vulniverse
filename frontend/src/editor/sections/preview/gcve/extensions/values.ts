/*
 * Defensive readers for extension values: a preview shows drafts, so
 * any member may be missing or of the wrong type.
 */

export type Values = Record<string, unknown>;

export function obj(value: unknown): Values {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Values
    : {};
}

export function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function str(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

export function strings(value: unknown): string[] {
  return arr(value).map(str).filter(Boolean);
}

// An id usable in an HTML id/href.
export function anchorId(...parts: string[]): string {
  return parts.join("-").replace(/[^A-Za-z0-9_-]/g, "_");
}

/*
 * Scroll to an anchor inside the editor. The link keeps its #href for
 * the downloaded HTML page (no scripts there); here the editor may be in
 * a shadow root, and a plain #hash would go to the host page's router.
 */
export function jumpTo(event: MouseEvent, id: string): void {
  const root = (event.currentTarget as Element | null)?.getRootNode() as Document | ShadowRoot | undefined;
  const target = root?.getElementById(id);

  if (target) {
    event.preventDefault();
    target.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}
