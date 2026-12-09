import { isBooleanControl, rankWith } from "@jsonforms/core";
import { JsonForms } from "@jsonforms/vue";
import { vanillaRenderers } from "@jsonforms/vue-vanilla";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { h } from "vue";

import { BooleanSelectRenderer } from "..";

function optionsFor(schema: Record<string, unknown>): string[] {
  const form = mount(() => h(JsonForms, {
    schema: { type: "object", properties: { draft: schema } },
    uischema: { type: "Control", scope: "#/properties/draft" },
    data: {},
    renderers: [...vanillaRenderers, { tester: rankWith(10, isBooleanControl), renderer: BooleanSelectRenderer }],
  }));

  return form.findAll("option").map((option) => option.text());
}

describe("BooleanSelectRenderer", () => {
  it("offers Not set, True and False", () => {
    expect(optionsFor({ type: "boolean" })).toEqual(["Not set", "True", "False"]);
  });

  it("leaves out False when the schema only allows true", () => {
    expect(optionsFor({ type: "boolean", const: true })).toEqual(["Not set", "True"]);
  });
});
