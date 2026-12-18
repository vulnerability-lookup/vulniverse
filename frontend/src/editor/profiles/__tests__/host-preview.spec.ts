import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";

import { recordPage } from "../../actions/record-page";
import type { EditorContext, EditorProfile } from "../../contracts";
import { linkProfiles, profilesOf } from "../../core/context-profiles";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";
import { createProfileRegistry } from "../registry";
import { fromHostProfile } from "../host";

// Written as a host would: a `context` prop, nothing injected.
const NotePreview = defineComponent({
  props: { context: { type: Object as () => EditorContext, required: true } },
  setup(props) {
    return () => h("p", { class: "note-preview" }, `Note: ${String(props.context.record.title)}`);
  },
});

const hostProfile: EditorProfile = {
  formatVersion: 1,
  id: "host-note-1.0",
  label: "Note",
  schema: { type: "object", properties: { title: { type: "string", title: "Title" } } },
  uiSchema: { type: "VerticalLayout", elements: [{ type: "Control", scope: "#/properties/title" }] },
  emptyRecord: { title: "Hello" },
  preview: NotePreview,
};

const context = (profile: string, record: EditorContext["record"]): EditorContext =>
  ({ identifier: null, profile, record, isDraft: true });

describe("a host profile's preview", () => {
  it("is shown in the Preview section, with the record as its context", async () => {
    const editor = mount(VulniverseEditor, {
      props: { repository: {} as never, profiles: [hostProfile], profile: "host-note-1.0" },
    });
    await flushPromises();

    const previewTab = editor.findAll("button, a").find((element) => element.text() === "Preview");
    await previewTab!.trigger("click");
    await flushPromises();

    expect(editor.find(".note-preview").text()).toBe("Note: Hello");
  });

  it("is the downloaded page of a record of the profile", async () => {
    const profiles = createProfileRegistry([fromHostProfile(hostProfile)]);

    const page = await recordPage(linkProfiles(context("host-note-1.0", { title: "Saved" }), profiles), "note");

    expect(page).toContain("Note: Saved");
  });

  it("falls back to the generic preview without one", async () => {
    const { preview: _, ...withoutPreview } = hostProfile;
    const profiles = createProfileRegistry([fromHostProfile(withoutPreview)]);

    const page = await recordPage(linkProfiles(context("host-note-1.0", { title: "Saved" }), profiles), "note");

    expect(page).not.toContain("Note: Saved");
    expect(page).toContain("Saved");
  });

  it("is refused when it isn't a component", () => {
    expect(() => fromHostProfile({ ...hostProfile, preview: "NotePreview" as never })).toThrow("preview");
  });
});

describe("the context an action gets from the editor", () => {
  it("leads to the editor's profiles, so the download finds a host's preview", async () => {
    let received: EditorContext | undefined;
    const capture = { id: "capture", label: "Capture", run: async (context: EditorContext) => { received = context; } };
    const editor = mount(VulniverseEditor, {
      props: { repository: {} as never, profiles: [hostProfile], profile: "host-note-1.0", actions: [capture] },
    });
    await flushPromises();

    await editor.findAll("button").find((button) => button.text() === "Capture")!.trigger("click");
    await flushPromises();

    expect(profilesOf(received!).get("host-note-1.0").previewComponent).toBeDefined();
    expect(await recordPage(received!, "note")).toContain("Note: Hello");
  });
});

describe("the download of a context the editor didn't make", () => {
  it("uses the built-in profiles", async () => {
    await expect(recordPage(context("host-note-1.0", {}), "note")).rejects.toThrow("Unsupported editor profile");
    await expect(recordPage(context("osv-1.9.2", { id: "OSV-1" }), "osv")).resolves.toContain("OSV-1");
  });
});
