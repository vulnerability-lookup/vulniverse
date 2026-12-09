import { describe, expect, it } from "vitest";

import { formatDuration } from "../utils";

describe("formatDuration", () => {
  it("shows the two largest units", () => {
    expect(formatDuration(140400)).toBe("1 d 15 h");
    expect(formatDuration(5400)).toBe("1 h 30 min");
    expect(formatDuration(2 * 86400 + 59)).toBe("2 d");
    expect(formatDuration(30)).toBe("0 min");
    expect(formatDuration(-3600)).toBe("−1 h");
  });
});
