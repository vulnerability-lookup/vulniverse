import { describe, expect, it } from "vitest";

import { createProfileRegistry, EDITOR_PROFILES } from "..";
import type { EditorProfileDefinition } from "..";

const extra = { ...EDITOR_PROFILES[0], id: "host-1.0" } as EditorProfileDefinition;

describe("a profile registry", () => {
  it("holds the built-in profiles, then the extra ones", () => {
    const registry = createProfileRegistry([extra]);

    expect(registry.profiles.map(({ id }) => id)).toEqual([
      ...EDITOR_PROFILES.map(({ id }) => id),
      "host-1.0",
    ]);
    expect(registry.get("host-1.0")).toBe(extra);
  });

  it("refuses a profile whose id is already taken", () => {
    const clash = { ...extra, id: "cve-5.2.0" };

    expect(() => createProfileRegistry([clash])).toThrow("Duplicate editor profile");
    expect(() => createProfileRegistry([extra, extra])).toThrow("Duplicate editor profile");
  });

  it("refuses an unknown profile id", () => {
    expect(() => createProfileRegistry().get("host-1.0")).toThrow("Unsupported editor profile");
  });
});
