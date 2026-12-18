import {
  CVSS2_METRICS,
  CVSS3_METRICS,
  CVSS4_ENVIRONMENTAL_METRICS,
  CVSS4_METRICS,
  CVSS4_SUPPLEMENTAL_METRICS,
  CVSS4_THREAT_METRICS,
  calculateCvss2BaseScore,
  calculateCvss3BaseScore,
  calculateCvss4BaseScore,
  parseVectorString,
  severityFor3x,
} from "../../../renderers/common/cvss/cvss-calculator";

import type { MetricDefinition } from "../../../renderers/common/cvss/cvss-calculator";

export interface CvssScore {
  score: number;
  severity?: string;
}

/*
 * The base score of a CVSS vector, for formats that only store the
 * vector (OSV). Undefined unless every base metric is in the vector:
 * the parser would fill the gaps with defaults and give a wrong score.
 */
export function cvssScore(vector: string): CvssScore | undefined {
  const version = /^CVSS:(3\.0|3\.1|4\.0)\//.exec(vector)?.[1];
  const base: MetricDefinition[] = version === "4.0" ? CVSS4_METRICS : version ? CVSS3_METRICS : CVSS2_METRICS;
  const keys = new Set(vector.split("/").map((part) => part.split(":")[0]));

  if (!base.every((metric) => keys.has(metric.key))) return undefined;

  if (version === "4.0") {
    const all = [...CVSS4_METRICS, ...CVSS4_THREAT_METRICS, ...CVSS4_ENVIRONMENTAL_METRICS, ...CVSS4_SUPPLEMENTAL_METRICS];
    const score = calculateCvss4BaseScore(parseVectorString(all, vector));
    return { score, severity: severityFor3x(score) };
  }

  if (version) {
    const score = calculateCvss3BaseScore(parseVectorString(CVSS3_METRICS, vector), version as "3.0" | "3.1");
    return { score, severity: severityFor3x(score) };
  }

  // CVSS 2.0 has no severity ratings in its specification.
  return { score: calculateCvss2BaseScore(parseVectorString(CVSS2_METRICS, vector)) };
}
