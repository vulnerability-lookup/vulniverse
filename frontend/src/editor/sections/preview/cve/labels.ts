import { type SsvcDecisions, ssvcDecisions } from "../common/ssvc";

type AnyRecord = Record<string, unknown>;

/*
 * A description without the ID in front of it, which many CNAs repeat
 * ("CWE-502 Deserialization of Untrusted Data" next to cweId CWE-502).
 */
export function withoutRepeatedId(id: unknown, text: unknown): string {
  const value = typeof text === "string" ? text : "";

  if (typeof id !== "string" || !id || !value.toLowerCase().startsWith(id.toLowerCase())) return value;

  return value.slice(id.length).replace(/^[\s:–—-]+/, "") || value;
}

/*
 * A CVE version entry in words: version + lessThan is the range
 * [version, lessThan), and "0" or "*" as the start means every version.
 */
export function versionRangeLabel(version: AnyRecord): string {
  const start = version.version === undefined ? "" : String(version.version);
  const end = version.lessThan !== undefined
    ? `before ${String(version.lessThan)}`
    : version.lessThanOrEqual !== undefined
      ? `up to and including ${String(version.lessThanOrEqual)}`
      : "";

  if (!end) return start || "(unspecified version)";

  return start && start !== "0" && start !== "*" ? `from ${start}, ${end}` : end;
}

export type OtherMetric =
  | { kind: "ssvc"; label: string; decisions: SsvcDecisions }
  | { kind: "kev"; label: string; dateAdded: string; reference: unknown }
  | { kind: "text"; label: string; text: string };

// A metrics[].other entry; SSVC and CISA KEV readably, others as text.
export function describeOtherMetric(other: AnyRecord): OtherMetric {
  const type = typeof other.type === "string" ? other.type : "Other";
  const content = other.content;
  const decisions = type.toLowerCase() === "ssvc" ? ssvcDecisions(content) : null;

  if (decisions) return { kind: "ssvc", label: "SSVC", decisions };

  if (type.toLowerCase() === "kev" && isObject(content) && typeof content.dateAdded === "string") {
    return { kind: "kev", label: "KEV", dateAdded: content.dateAdded, reference: content.reference };
  }

  if (typeof content === "string") return { kind: "text", label: type, text: content };

  const flat = isObject(content) && Object.values(content).every((value) => value === null || typeof value !== "object");

  return {
    kind: "text",
    label: type,
    text: flat
      ? Object.entries(content).map(([key, value]) => `${key}: ${String(value)}`).join(" · ")
      : JSON.stringify(content),
  };
}

function isObject(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
