import { describe, expect, it } from "vitest";

import { documentCategory, label, scores, ssvcOf, statusTone } from "../csaf-preview";

describe("scores", () => {
  it("lists CVSS (newest first), EPSS and qualitative severity; SSVC goes to ssvcOf", () => {
    expect(scores({
      cvss_v3: { version: "3.1", baseScore: 6.1, baseSeverity: "MEDIUM", vectorString: "CVSS:3.1/AV:L" },
      cvss_v4: { version: "4.0", baseScore: 9.3, baseSeverity: "CRITICAL", vectorString: "CVSS:4.0/AV:N" },
      epss: { probability: "0.0009", percentile: "0.38" },
      qualitative_severity_rating: "high",
      ssvc_v2: { timestamp: "2024-01-01T00:00:00Z", selections: [{ key: "E", values: [{ key: "A" }] }] },
    })).toEqual([
      { kind: "CVSS 4.0", value: "9.3", severity: "CRITICAL", detail: "CVSS:4.0/AV:N" },
      { kind: "CVSS 3.1", value: "6.1", severity: "MEDIUM", detail: "CVSS:3.1/AV:L" },
      { kind: "EPSS", value: "probability 0.0009", severity: "", detail: "percentile 0.38" },
      { kind: "Severity", value: "", severity: "high", detail: "" },
    ]);
  });

  it("tolerates incomplete drafts", () => {
    expect(scores({ cvss_v3: {} })).toEqual([]);
    expect(scores({ cvss_v2: { baseScore: 7.5 } })).toEqual([{ kind: "CVSS 2.0", value: "7.5", severity: "", detail: "" }]);
  });
});

describe("label", () => {
  it("humanizes CSAF enum values", () => {
    expect(label("known_not_affected")).toBe("Known not affected");
  });
});


describe("ssvcOf", () => {
  it("names SSVC's own decision points and colours the values that raise priority", () => {
    const decisions = ssvcOf({
      ssvc_v2: {
        selections: [
          { namespace: "ssvc", key: "E", version: "1.1.0", values: [{ key: "A" }] },
          { namespace: "ssvc", key: "A", version: "2.0.0", values: [{ key: "N" }] },
          { namespace: "x_example.test#own", key: "Q", name: "Queue", version: "1.0.0", values: [{ key: "F", name: "Fast" }] },
        ],
      },
    });

    expect(decisions?.points.map((point) => point.text)).toEqual(["Exploitation: active", "Automatable: no", "Queue: Fast"]);
    expect(decisions?.points[0]!.tone).toMatch(/danger/);
    expect(decisions?.points[1]!.tone).not.toMatch(/danger|warning/);
  });

  it("is null without selections", () => {
    expect(ssvcOf({})).toBeNull();
    expect(ssvcOf({ ssvc_v2: { selections: [] } })).toBeNull();
  });
});

describe("statusTone and documentCategory", () => {
  it("groups product statuses into affected and unaffected", () => {
    expect(statusTone("known_affected")).toBe("affected");
    expect(statusTone("fixed")).toBe("unaffected");
    expect(statusTone("known_not_affected")).toBe("unaffected");
    expect(statusTone("under_investigation")).toBe("");
  });

  it("reads document categories as words", () => {
    expect(documentCategory("csaf_security_advisory")).toBe("Security advisory");
    expect(documentCategory("csaf_vex")).toBe("VEX");
    expect(documentCategory("my_own")).toBe("My own");
  });
});
