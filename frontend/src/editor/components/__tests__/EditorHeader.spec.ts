import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import EditorHeader from "../EditorHeader.vue";
import { DEFAULT_LIFECYCLE_TRANSITIONS } from "../../core/lifecycle";
import { rejectCveTransition } from "../../profiles/cve-common";

describe("EditorHeader", () => {
  it("puts a divider between the Vulniverse steps and the record's own", () => {
    const header = mount(EditorHeader, {
      props: {
        dark: false, canDelete: false, identifier: "1", vulnerabilityId: null, profile: "cve-5.2.0",
        isDraft: true, isRejected: false, dirty: false, loading: false, loadFailed: false, actions: [],
        lifecycleTransitions: [rejectCveTransition, DEFAULT_LIFECYCLE_TRANSITIONS[0]!],
      },
    });

    // Save, then Publish, a divider, Reject.
    const row = header.find("button.btn-primary").element.parentElement!;
    const sequence = [...row.children]
      .map((child) => (child.classList.contains("vr") ? "|" : child.textContent?.trim()))
      .filter((entry) => entry === "|" || entry === "Save" || entry === "Publish" || entry === "Reject");

    expect(sequence.slice(sequence.indexOf("Save"))).toEqual(["Save", "Publish", "|", "Reject"]);
  });
});
