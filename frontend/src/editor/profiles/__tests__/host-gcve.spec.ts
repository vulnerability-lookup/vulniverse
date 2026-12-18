/*
 * A host profile with gcveExtensions, as the generator writes it: its
 * x_gcve entries get the GCVE entries' editor, and nothing else of the
 * host's format changes.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { flushPromises, mount } from "@vue/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { EditorDocument, EditorProfile, EditorRepository } from "../../contracts";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";
import { fromHostProfile } from "../host";

const ROOT = resolve(__dirname, "../../../../..");
const folder = mkdtempSync(join(tmpdir(), "vulniverse-gcve-profile-"));
let generated: EditorProfile;

beforeAll(() => {
  const write = (name: string, value: unknown) => writeFileSync(join(folder, name), JSON.stringify(value));

  write("note.schema.json", {
    type: "object",
    properties: {
      title: { type: "string", title: "Title" },
      tags: { type: "array", title: "Tags", items: { type: "string" } },
      meta: { type: "object", properties: { x_gcve: { type: "array", title: "GCVE entries" } } },
    },
  });
  write("note.layout.json", {
    sections: [{ id: "main", label: "Main", paths: ["title", "tags", "meta.x_gcve"] }],
  });
  write("note.profile-source.json", {
    id: "gcve-note-1.0",
    label: "Note with GCVE",
    schema: "note.schema.json",
    layout: "note.layout.json",
    emptyRecord: { title: "", tags: [], meta: { x_gcve: [] } },
    gcveExtensions: true,
  });

  execFileSync("python3", [
    join(ROOT, "scripts/generate_editor_schemas.py"),
    "--profile-file", join(folder, "note.profile-source.json"),
    "--out", folder,
    "--strict",
  ], { stdio: "pipe" });

  generated = JSON.parse(readFileSync(join(folder, "gcve-note-1.0.profile.json"), "utf-8"));
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function open(profile: EditorProfile, saved: EditorDocument[] = []) {
  const repository = {
    createRecord: async (record: EditorDocument, profileId: string, isDraft: boolean) => {
      saved.push(record);
      return { identifier: "1", profile: profileId, record, isDraft };
    },
  } as unknown as EditorRepository;
  const editor = mount(VulniverseEditor, {
    props: { repository, profiles: [profile], profile: profile.id },
  });
  await flushPromises();
  expect(editor.emitted("error")).toBeUndefined();
  return editor;
}

describe("a host profile with gcveExtensions", () => {
  it("edits its x_gcve entries with the GCVE entries' editor, and saves them", async () => {
    const saved: EditorDocument[] = [];
    const editor = await open(generated, saved);

    const add = editor.findAll("button").find((button) => button.text() === "+ Add GCVE entry");
    expect(add).toBeDefined();
    await add!.trigger("click");
    await flushPromises();
    await editor.findAll("button").find((button) => button.text() === "Save")!.trigger("click");
    await flushPromises();

    expect(saved).toEqual([
      expect.objectContaining({ meta: { x_gcve: [expect.any(Object)] } }),
    ]);
  });

  it("leaves the rest of the host's format alone: its own tags get no GCVE tags input", async () => {
    const editor = await open(generated);

    expect(editor.find("[data-path='tags']").exists()).toBe(true);
    expect(editor.find("[data-path='tags'] input[list]").exists()).toBe(false);
  });

  it("is what it takes: without it, x_gcve is a plain list", async () => {
    const { gcveExtensions: _, ...plain } = generated;
    const editor = await open(plain);

    expect(editor.text()).not.toContain("+ Add GCVE entry");
  });

  it("is refused when it isn't true or false", () => {
    expect(() => fromHostProfile({ ...generated, gcveExtensions: "yes" as never }))
      .toThrow("gcveExtensions must be true or false");
  });
});
