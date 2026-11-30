import type {
  JsonSchema,
  UISchemaElement,
} from "@jsonforms/core";

import type {
  EditorProfile,
} from "../contracts";

import {
  COMMON_RENDERERS,
} from "../renderers";

import type {
  EditorProfileDefinition,
} from "./types";


function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}


/** A host's profile as the editor uses its own: the common renderers,
 * the generic preview, no rejection and no features (such as CNA
 * publication). Throws if the host passed something malformed. */
export function fromHostProfile(
  profile: EditorProfile,
): EditorProfileDefinition {
  const { id, label, schema, uiSchema, fieldPaths, emptyRecord } = profile;

  // Plain JavaScript hosts get no type checks, so check here.
  if (typeof id !== "string" || !id) {
    throw new Error("A host profile needs an id.");
  }

  if (typeof label !== "string" || !label) {
    throw new Error(`Host profile ${id} needs a label.`);
  }

  if (!isObject(schema) || !isObject(uiSchema) || !isObject(emptyRecord)) {
    throw new Error(`Host profile ${id} needs a schema, a uiSchema and an emptyRecord object.`);
  }

  if (typeof uiSchema.type !== "string") {
    throw new Error(`Host profile ${id}: the uiSchema needs a type, e.g. "VerticalLayout".`);
  }

  if (fieldPaths !== undefined && !Array.isArray(fieldPaths)) {
    throw new Error(`Host profile ${id}: fieldPaths must be an array.`);
  }

  // A JSON snapshot, not structuredClone: props arrive as Vue proxies,
  // which can't be cloned, and a record is JSON anyway.
  const empty = JSON.stringify(emptyRecord);

  return {
    id,
    label,
    description: profile.description ?? "",
    schema: schema as JsonSchema,
    uiSchema: uiSchema as unknown as UISchemaElement,
    fieldPaths: fieldPaths ?? [],
    createEmptyDocument: () => JSON.parse(empty),
    renderers: [...COMMON_RENDERERS],
  };
}
