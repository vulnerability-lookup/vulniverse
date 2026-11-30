import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { EditorProfile } from "../../contracts";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";
import { BUILTIN_PANELS } from "..";

const hostProfile: EditorProfile = {
  formatVersion: 1,
  id: "host-note-1.0",
  label: "Note",
  schema: { type: "object", properties: { title: { type: "string", title: "Title" } } },
  uiSchema: { type: "VerticalLayout", elements: [{ type: "Control", scope: "#/properties/title" }] },
  emptyRecord: { title: "" },
};

async function sidebar(profile: string): Promise<string> {
  const editor = mount(VulniverseEditor, {
    props: { repository: {} as never, profiles: [hostProfile], profile, panels: BUILTIN_PANELS },
  });
  await flushPromises();

  expect(editor.emitted("error")).toBeUndefined();
  return editor.find("nav.editor-sidebar").text();
}

describe("the built-in panels with a host's profile", () => {
  it("show only the format-independent ones, without an error", async () => {
    const nav = await sidebar("host-note-1.0");

    expect(nav).toContain("Templates");
    for (const label of ["Stats", "Vulnerability-Lookup", "CVE Program", "Record Quality", "Patch2Vuln", "ML suggestions"]) {
      expect(nav).not.toContain(label);
    }
  });

  it("still show for a built-in profile next to it", async () => {
    const nav = await sidebar("cve-5.2.0");

    for (const label of ["Templates", "Vulnerability-Lookup", "CVE Program", "Record Quality", "Patch2Vuln"]) {
      expect(nav).toContain(label);
    }
  });
});
