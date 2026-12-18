import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { EditorProfile, EditorRepository } from "../../contracts";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";
import { fromHostProfile, HOST_PROFILE_FORMAT_VERSION } from "../host";

const hostProfile: EditorProfile = {
  formatVersion: HOST_PROFILE_FORMAT_VERSION,
  id: "host-note-1.0",
  label: "Note",
  schema: { type: "object", properties: { title: { type: "string", title: "Title" } } },
  uiSchema: { type: "VerticalLayout", elements: [{ type: "Control", scope: "#/properties/title" }] },
  emptyRecord: { title: "" },
};

const messages = (editor: ReturnType<typeof mount>) =>
  ((editor.emitted("error") ?? []) as [Error][]).map(([error]) => error.message);

describe("a host profile's format version", () => {
  it("is the one the generator writes", () => {
    const generator = readFileSync(
      resolve(__dirname, "../../../../../scripts/schematools/host_profile.py"),
      "utf-8",
    );

    expect(generator).toMatch(new RegExp(`^HOST_PROFILE_FORMAT_VERSION = ${HOST_PROFILE_FORMAT_VERSION}$`, "m"));
  });

  it("is required, also in a profile written by hand", () => {
    const { formatVersion: _, ...unversioned } = hostProfile;

    expect(() => fromHostProfile(unversioned as EditorProfile))
      .toThrow(/has no formatVersion: generate it .* or set formatVersion: 1 if you wrote it by hand/);
  });

  it("refuses a profile from an incompatible generator, saying what to do", () => {
    expect(() => fromHostProfile({ ...hostProfile, formatVersion: HOST_PROFILE_FORMAT_VERSION + 1 }))
      .toThrow(/format 2, but this editor reads format 1: generate it again/);
  });
});

describe("an unknown profile", () => {
  it("is reported once, instead of opening a record", async () => {
    const editor = mount(VulniverseEditor, { props: { repository: {} as never, profile: "nope-1.0" } });
    await flushPromises();

    expect(messages(editor)).toEqual([
      "Unknown record profile: nope-1.0. It is neither built in nor one of the host's profiles.",
    ]);
    expect(editor.text()).toContain("Unknown record profile: nope-1.0");
    expect(editor.find("[data-path]").exists()).toBe(false);
  });

  it("opens once the host's profiles arrive", async () => {
    const editor = mount(VulniverseEditor, { props: { repository: {} as never, profile: "host-note-1.0" } });
    await flushPromises();

    await editor.setProps({ profiles: [hostProfile] });
    await flushPromises();

    expect(editor.text()).not.toContain("Unknown record profile");
    expect(editor.text()).toContain("Title");
  });

  it("is reported when the host takes it away from an open record, which reopens when it's back", async () => {
    const saved = { identifier: "7", profile: "host-note-1.0", record: { title: "Saved" }, isDraft: true };
    const repository = {
      loadRecord: async () => saved,
      createRecord: async () => saved,
    } as unknown as EditorRepository;
    const editor = mount(VulniverseEditor, {
      props: { repository, profiles: [hostProfile], profile: "host-note-1.0" },
    });
    await flushPromises();
    await editor.findAll("button").find((button) => button.text() === "Save")!.trigger("click");
    await flushPromises();

    await editor.setProps({ profiles: [] });
    await flushPromises();

    expect(messages(editor)).toEqual([expect.stringContaining("Unknown record profile: host-note-1.0")]);
    expect(editor.find("[data-path]").exists()).toBe(false);

    await editor.setProps({ profiles: [hostProfile] });
    await flushPromises();

    expect(editor.text()).toContain("7");
    expect(editor.text()).not.toContain("Unknown record profile");
    expect(editor.find("[data-path]").exists()).toBe(true);
  });

  it("is reported when the profiles that define it are refused", async () => {
    const outdated = { ...hostProfile, formatVersion: 99 };
    const editor = mount(VulniverseEditor, {
      props: { repository: {} as never, profiles: [outdated], profile: "host-note-1.0" },
    });
    await flushPromises();

    expect(messages(editor)).toEqual([
      expect.stringContaining("is in format 99"),
      expect.stringContaining("Unknown record profile: host-note-1.0"),
    ]);
  });

  it("of a saved record is reported, not opened in another profile's form", async () => {
    const repository = {
      loadRecord: async () => ({ identifier: "7", profile: "host-note-1.0", record: { title: "x" }, isDraft: true }),
    } as unknown as EditorRepository;
    const editor = mount(VulniverseEditor, { props: { repository, mode: "edit", recordId: "7" } });
    await flushPromises();

    expect(messages(editor)).toEqual([expect.stringContaining("Unknown record profile: host-note-1.0")]);
    expect(editor.find("[data-path]").exists()).toBe(false);
  });
});
