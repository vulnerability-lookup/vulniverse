/*
 * The example host profile of the docs (docs/docs/embedding/host-profile),
 * end to end: the generator still writes the committed file, and the
 * editor opens, fills and saves a record of it.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { flushPromises, mount } from "@vue/test-utils";
import { afterAll, describe, expect, it } from "vitest";

import type { EditorDocument, EditorProfile, EditorRepository } from "../../contracts";
import VulniverseEditor from "../../VulniverseEditor.ce.vue";

const ROOT = resolve(__dirname, "../../../../..");
const EXAMPLE = join(ROOT, "docs/docs/embedding/host-profile");
const read = (path: string) => JSON.parse(readFileSync(path, "utf-8"));

const profile = read(join(EXAMPLE, "advisory-note-1.0.profile.json")) as EditorProfile;
const out = mkdtempSync(join(tmpdir(), "vulniverse-host-profile-"));

afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("the example host profile", () => {
  it("is what the generator writes from its files", () => {
    execFileSync("python3", [
      join(ROOT, "scripts/generate_editor_schemas.py"),
      "--profile-file", join(EXAMPLE, "advisory-note.profile-source.json"),
      "--out", out,
      "--strict",
    ], { stdio: "pipe" });

    // If this fails, run the same command with --out docs/docs/embedding/host-profile.
    expect(read(join(out, "advisory-note-1.0.profile.json"))).toEqual(profile);
  });

  it("opens in the editor, and a record of it is saved", async () => {
    const saved: EditorDocument[] = [];
    const repository = {
      createRecord: async (record: EditorDocument, profileId: string, isDraft: boolean) => {
        saved.push(record);
        return { identifier: "1", profile: profileId, record, isDraft };
      },
    } as unknown as EditorRepository;

    const editor = mount(VulniverseEditor, {
      props: { repository, profiles: [profile], profile: "advisory-note-1.0" },
    });
    await flushPromises();

    expect(editor.emitted("error")).toBeUndefined();
    for (const tab of ["Overview", "Affected products", "References"]) {
      expect(editor.text()).toContain(tab);
    }

    await editor.find("[data-path='title'] textarea").setValue("Overflow in Widget");
    await flushPromises();
    await editor.findAll("button").find((button) => button.text() === "Save")!.trigger("click");
    await flushPromises();

    expect(saved).toEqual([
      { title: "Overflow in Widget", severity: "medium", affected: [], references: [] },
    ]);
  });
});
