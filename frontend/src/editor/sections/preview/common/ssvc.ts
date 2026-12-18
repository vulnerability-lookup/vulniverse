/*
 * An SSVC assessment in the official interchange shape
 * ({ role, options: [{ "Exploitation": "none" }, …] }), as CISA's ADP
 * container and Patch2Vuln write it; null if it has no decision points.
 */
import { ssvcClass } from "./tones";

export interface SsvcPoint {
  text: string;
  tone: string;
}

export interface SsvcDecisions {
  role: string;
  points: SsvcPoint[];
}

export function ssvcDecisions(value: unknown): SsvcDecisions | null {
  const assessment = isObject(value) ? value : {};
  const options = Array.isArray(assessment.options) ? assessment.options : [];
  const points = options
    .flatMap((option) => (isObject(option) ? Object.entries(option) : []))
    .map(([point, decision]) => ({ text: `${point}: ${String(decision)}`, tone: ssvcClass(point, String(decision)) }));

  return points.length
    ? { role: typeof assessment.role === "string" ? assessment.role : "", points }
    : null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
