import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { EditorProfile } from "../../contracts";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";
import { fromHostProfile } from "../host";

const hostProfile: EditorProfile = {
  id: "host-note-1.0",
  label: "Note",
  schema: {
    type: "object",
    properties: { title: { type: "string", title: "Title" } },
  },
  uiSchema: {
    type: "VerticalLayout",
    elements: [{ type: "Control", scope: "#/properties/title" }],
  },
  emptyRecord: { title: "" },
};

describe("a host profile", () => {
  it("starts each record from a copy of its empty record", () => {
    const profile = fromHostProfile(hostProfile);
    const record = profile.createEmptyDocument();

    record.title = "changed";

    expect(profile.createEmptyDocument()).toEqual({ title: "" });
    expect(profile.fieldPaths).toEqual([]);
  });

  it.each([
    { ...hostProfile, id: "" },
    { ...hostProfile, label: undefined },
    { ...hostProfile, schema: null },
    { ...hostProfile, uiSchema: [] },
    { ...hostProfile, uiSchema: { elements: [] } },
    { ...hostProfile, emptyRecord: "{}" },
    { ...hostProfile, fieldPaths: {} },
  ])("is refused when malformed: %j", (profile) => {
    expect(() => fromHostProfile(profile as unknown as EditorProfile)).toThrow();
  });

  it("opens a new record in the editor", async () => {
    const editor = mount(VulniverseEditor, {
      props: { repository: {} as never, profiles: [hostProfile], profile: "host-note-1.0" },
    });
    await flushPromises();

    expect(editor.emitted("error")).toBeUndefined();
    expect(editor.emitted("ready")).toHaveLength(1);
    expect(editor.text()).toContain("Title");
  });

  it("reports a profile whose id clashes with a built-in one", async () => {
    const editor = mount(VulniverseEditor, {
      props: { repository: {} as never, profiles: [{ ...hostProfile, id: "cve-5.2.0" }] },
    });
    await flushPromises();

    const [[error]] = editor.emitted("error") as [[Error]];
    expect(error.message).toContain("Duplicate editor profile: cve-5.2.0");
  });
});
