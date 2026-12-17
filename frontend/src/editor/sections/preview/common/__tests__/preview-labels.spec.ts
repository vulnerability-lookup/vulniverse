import { describe, expect, it } from "vitest";

import { describeOtherMetric, versionRangeLabel, withoutRepeatedId } from "../../cve/labels";
import { markdownToHtml } from "../../cve/supporting-media";
import { rangeEventLabel, severityTypeLabel } from "../../osv/labels";
import { cvssScore } from "../cvss-score";
import { ssvcDecisions } from "../ssvc";
import { severityClass, ssvcClass, versionStatusClass } from "../tones";

describe("CVE preview labels", () => {
  it("drops an ID the description repeats", () => {
    expect(withoutRepeatedId("CWE-502", "CWE-502 Deserialization of Untrusted Data")).toBe("Deserialization of Untrusted Data");
    expect(withoutRepeatedId("CAPEC-12", "CAPEC-12: Application Metadata Discovery")).toBe("Application Metadata Discovery");
    expect(withoutRepeatedId("CWE-20", "Improper Input Validation")).toBe("Improper Input Validation");
    expect(withoutRepeatedId("CWE-20", "CWE-20")).toBe("CWE-20");
  });

  it("words version ranges", () => {
    expect(versionRangeLabel({ version: "0", lessThan: "4.1.0" })).toBe("before 4.1.0");
    expect(versionRangeLabel({ version: "2.0", lessThan: "2.15.0" })).toBe("from 2.0, before 2.15.0");
    expect(versionRangeLabel({ version: "*", lessThanOrEqual: "3.2" })).toBe("up to and including 3.2");
    expect(versionRangeLabel({ version: "1.4.2" })).toBe("1.4.2");
    expect(versionRangeLabel({})).toBe("(unspecified version)");
  });

  it("reads SSVC and KEV metrics and keeps others as text", () => {
    const ssvc = describeOtherMetric({
      type: "ssvc",
      content: { role: "CISA Coordinator", options: [{ Exploitation: "active" }, { Automatable: "yes" }] },
    });
    expect(ssvc.kind === "ssvc" && ssvc.decisions.role).toBe("CISA Coordinator");
    expect(ssvc.kind === "ssvc" && ssvc.decisions.points.map((point) => point.text)).toEqual(["Exploitation: active", "Automatable: yes"]);

    expect(describeOtherMetric({ type: "kev", content: { dateAdded: "2021-12-10", reference: "https://www.cisa.gov/kev" } }))
      .toEqual({ kind: "kev", label: "KEV", dateAdded: "2021-12-10", reference: "https://www.cisa.gov/kev" });

    expect(describeOtherMetric({ type: "unknown", content: { other: "critical" } })).toEqual({ kind: "text", label: "unknown", text: "other: critical" });
    expect(describeOtherMetric({ type: "x", content: { a: { b: 1 } } })).toEqual({ kind: "text", label: "x", text: "{\"a\":{\"b\":1}}" });
    // An SSVC entry without decision points stays visible as text.
    expect(describeOtherMetric({ type: "ssvc", content: { role: "Supplier" } }).kind).toBe("text");
    expect(ssvcDecisions(null)).toBeNull();
  });
});

describe("OSV preview labels", () => {
  it("words range events", () => {
    expect(["introduced 0", "introduced 2.13.0", "fixed 2.15.0", "last_affected 1.2"].map((event) => {
      const [kind, value] = event.split(" ");
      return rangeEventLabel(kind!, value);
    })).toEqual(["from the first version", "from 2.13.0", "fixed in 2.15.0", "up to and including 1.2"]);
  });

  it("names severity types after the CVSS version", () => {
    expect(severityTypeLabel("CVSS_V3", "CVSS:3.1/AV:N")).toBe("CVSS 3.1");
    expect(severityTypeLabel("CVSS_V2", "AV:N/AC:L")).toBe("CVSS 2.0");
    expect(severityTypeLabel("Ubuntu", "high")).toBe("Ubuntu");
  });

  it("renders Markdown details without active content", () => {
    const html = markdownToHtml("# Summary\n\n[guide](https://example.com) [bad](javascript:alert(1))\n\n<script>alert(1)</script>");

    expect(html).toContain("<h1>Summary</h1>");
    expect(html).toContain("href=\"https://example.com\"");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<script");
  });
});

describe("cvssScore", () => {
  it("scores complete vectors of every version", () => {
    expect(cvssScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H/E:H")).toEqual({ score: 10, severity: "CRITICAL" });
    expect(cvssScore("CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:L/VI:L/VA:N/SC:N/SI:N/SA:N")).toEqual({ score: 5.3, severity: "MEDIUM" });
    expect(cvssScore("AV:N/AC:L/Au:N/C:P/I:P/A:P")).toEqual({ score: 7.5 });
  });

  it("gives no score for an incomplete vector", () => {
    expect(cvssScore("CVSS:3.1/AV:N/AC:L")).toBeUndefined();
  });
});

describe("tones", () => {
  it("colours only values that carry a signal", () => {
    expect(severityClass("CRITICAL")).toBe("text-bg-danger");
    expect(severityClass("medium")).toBe("text-bg-warning");
    expect(severityClass(undefined)).toContain("bg-body-tertiary");
    expect(ssvcClass("Exploitation", "active")).toContain("danger");
    expect(ssvcClass("Exploitation", "none")).toContain("bg-body-tertiary");
    expect(ssvcClass("Technical Impact", "total")).toContain("warning");
    expect(versionStatusClass("affected")).toContain("danger");
    expect(versionStatusClass("unaffected")).toContain("success");
    expect(versionStatusClass("unknown")).toContain("bg-body-tertiary");
  });
});
