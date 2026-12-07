import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { EditorProfile } from "../../contracts";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";
import { fromHostProfile } from "../host";

const hostProfile: EditorProfile = {
  formatVersion: 1,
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

  const objects = "needs a schema, a uiSchema and an emptyRecord object";

  it.each([
    [{ ...hostProfile, id: "" }, "needs an id"],
    [{ ...hostProfile, label: undefined }, "needs a label"],
    [{ ...hostProfile, schema: null }, objects],
    [{ ...hostProfile, uiSchema: [] }, objects],
    [{ ...hostProfile, uiSchema: { elements: [] } }, "the uiSchema needs a type"],
    [{ ...hostProfile, emptyRecord: "{}" }, objects],
    [{ ...hostProfile, fieldPaths: {} }, "fieldPaths must be an array"],
  ])("is refused when malformed: %j", (profile, message) => {
    expect(() => fromHostProfile(profile as unknown as EditorProfile)).toThrow(message);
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

  it("switches a new record to a profile set after the editor started", async () => {
    const editor = mount(VulniverseEditor, { props: { repository: {} as never } });
    await flushPromises();

    // Tabs, like the GCVE form it replaces.
    const tabbed = {
      ...hostProfile,
      uiSchema: {
        type: "Categorization",
        elements: [{ ...hostProfile.uiSchema, type: "Category", label: "Main" }],
      },
    };

    await editor.setProps({ profiles: [tabbed], profile: "host-note-1.0" });
    await flushPromises();

    expect(editor.emitted("error")).toBeUndefined();
    expect(editor.text()).toContain("host-note-1.0");
    expect(editor.text()).toContain("Title");
    // The form is rebuilt for the new layout: no tabs left from GCVE.
    expect(editor.text()).not.toContain("GCVE extension");
    expect(editor.text()).not.toContain("No applicable renderer");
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
