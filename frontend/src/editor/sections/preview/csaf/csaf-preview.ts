/*
 * Read-only views of a CSAF 2.1 document for CsafPreviewSection.vue.
 * Every helper tolerates incomplete drafts: wrong types read as empty.
 */

import type { SsvcDecisions } from "../common/ssvc";
import { ssvcClass } from "../common/tones";

export type AnyRecord = Record<string, unknown>;


export function obj(
  value: unknown,
): AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as AnyRecord
    : {};
}


export function list(
  value: unknown,
): AnyRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is AnyRecord => typeof item === "object" && item !== null)
    : [];
}


export function strings(
  value: unknown,
): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item !== "")
    : [];
}


export function text(
  value: unknown,
): string {
  return typeof value === "string" ? value : "";
}


/** "known_not_affected" → "Known not affected". */
export function label(
  value: string,
): string {
  const words = value.replace(/_/g, " ");

  return words.charAt(0).toUpperCase() + words.slice(1);
}


/** "csaf_security_advisory" → "Security advisory", "csaf_vex" → "VEX". */
export function documentCategory(
  value: string,
): string {
  return label(value.replace(/^csaf_/, "")).replace(/^Vex$/, "VEX");
}


/**
 * Product statuses as the CVE preview's version statuses, for their
 * colour: affected, unaffected (not affected or fixed), or neither.
 */
export function statusTone(
  status: string,
): "affected" | "unaffected" | "" {
  if (["first_affected", "known_affected", "last_affected"].includes(status)) return "affected";
  if (["known_not_affected", "first_fixed", "fixed"].includes(status)) return "unaffected";
  return "";
}


// Spec order: affected first, then not affected, fixed, the rest.
export const PRODUCT_STATUSES = [
  "first_affected",
  "known_affected",
  "last_affected",
  "known_not_affected",
  "first_fixed",
  "fixed",
  "recommended",
  "under_investigation",
  "unknown",
] as const;


export interface Score {
  kind: string;
  value: string;
  // A CVSS rating (CRITICAL, HIGH, …), shown in its colour.
  severity: string;
  detail: string;
}


/** One line per score of a metric's content (CVSS, EPSS, severity); SSVC is ssvcOf(). */
export function scores(
  content: AnyRecord,
): Score[] {
  const result: Score[] = [];

  // Newest first; the name used while a draft has no version yet.
  for (const [key, fallback] of [["cvss_v4", "4.0"], ["cvss_v3", "3"], ["cvss_v2", "2.0"]] as const) {
    const cvss = obj(content[key]);

    if (Object.keys(cvss).length) {
      result.push({
        kind: `CVSS ${text(cvss.version) || fallback}`,
        value: cvss.baseScore === undefined ? "" : String(cvss.baseScore),
        severity: text(cvss.baseSeverity),
        detail: text(cvss.vectorString),
      });
    }
  }

  const epss = obj(content.epss);

  if (Object.keys(epss).length) {
    result.push({
      kind: "EPSS",
      value: `probability ${text(epss.probability)}`,
      severity: "",
      detail: `percentile ${text(epss.percentile)}`,
    });
  }

  if (text(content.qualitative_severity_rating)) {
    result.push({ kind: "Severity", value: "", severity: text(content.qualitative_severity_rating), detail: "" });
  }

  return result;
}


// SSVC's own decision points by key, so a selection list without names
// reads, and is coloured, like the other previews' SSVC.
const SSVC_POINTS: Record<string, { name: string; values: Record<string, string> }> = {
  E: { name: "Exploitation", values: { N: "none", P: "public poc", A: "active" } },
  A: { name: "Automatable", values: { N: "no", Y: "yes" } },
  TI: { name: "Technical Impact", values: { P: "partial", T: "total" } },
};

const NEUTRAL = ssvcClass("", "");


/** A metric's SSVC selection list as the shared SsvcPreview's badges. */
export function ssvcOf(
  content: AnyRecord,
): SsvcDecisions | null {
  const points = list(obj(content.ssvc_v2).selections).map((selection) => {
    const known = text(selection.namespace) === "ssvc" ? SSVC_POINTS[text(selection.key)] : undefined;
    const point = text(selection.name) || known?.name || text(selection.key);
    const values = list(selection.values)
      .map((value) => text(value.name) || known?.values[text(value.key)] || text(value.key))
      .filter(Boolean);
    const tone = values.map((value) => ssvcClass(point, value)).find((candidate) => candidate !== NEUTRAL);

    return { text: `${point}: ${values.join("/")}`, tone: tone ?? NEUTRAL };
  });

  return points.length ? { role: "", points } : null;
}
