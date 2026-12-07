import { describe, expect, it } from "vitest";

import { filterEnabled } from "../enabled-extensions";

const items = [{ id: "templates" }, { id: "cve-program" }, { id: "cve-program-browser" }];

describe("filterEnabled", () => {
  it("keeps unmentioned ids, except the browser-only CVE panel", () => {
    expect(filterEnabled(items, {}).map((item) => item.id)).toEqual(["templates", "cve-program"]);
  });

  it("follows the flags", () => {
    expect(filterEnabled(items, { "cve-program": false, "cve-program-browser": true }).map((item) => item.id))
      .toEqual(["templates", "cve-program-browser"]);
  });
});
