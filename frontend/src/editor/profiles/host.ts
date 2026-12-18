import {
  defineComponent,
  h,
  markRaw,
} from "vue";

import type {
  Component,
} from "vue";

import type {
  JsonSchema,
  UISchemaElement,
} from "@jsonforms/core";

import {
  useEditorContext,
} from "../core/context";

import type {
  EditorProfile,
} from "../contracts";

import {
  COMMON_RENDERERS,
  GCVE_EXTENSION_RENDERERS,
} from "../renderers";

import type {
  EditorProfileDefinition,
} from "./types";


function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}


// The host profile files this editor reads; scripts/schematools/host_profile.py
// writes the same number (HOST_PROFILE_FORMAT_VERSION) into each.
export const HOST_PROFILE_FORMAT_VERSION = 1;


/** A host's preview as the editor's own previews are used: they read
 * the editor's state, a host's gets it as a `context` prop. */
function hostPreview(
  component: Component,
): Component {
  return markRaw(defineComponent({
    name: "HostProfilePreview",

    setup() {
      const editor = useEditorContext();

      return () => h(component, {
        context: {
          identifier: editor.identifier.value,
          profile: editor.profile.value ?? "",
          record: editor.record.value ?? {},
          isDraft: editor.isDraft.value,
        },
      });
    },
  }));
}


/** A host's profile as the editor uses its own: the common renderers,
 * its preview or the generic one, the GCVE entries' editor with
 * gcveExtensions, no rejection and no features (such as CNA
 * publication). Throws if the host passed something malformed. */
export function fromHostProfile(
  profile: EditorProfile,
): EditorProfileDefinition {
  const { id, label, schema, uiSchema, fieldPaths, emptyRecord } = profile;

  // Plain JavaScript hosts get no type checks, so check here.
  if (typeof id !== "string" || !id) {
    throw new Error("A host profile needs an id.");
  }

  const { formatVersion } = profile;

  // Without it, a profile of an older format would be read as the current
  // one and render wrongly, with no error.
  if (formatVersion === undefined) {
    throw new Error(
      `Host profile ${id} has no formatVersion: generate it with `
      + "scripts/generate_editor_schemas.py, or set formatVersion: "
      + `${HOST_PROFILE_FORMAT_VERSION} if you wrote it by hand.`,
    );
  }

  if (formatVersion !== HOST_PROFILE_FORMAT_VERSION) {
    throw new Error(
      `Host profile ${id} is in format ${String(formatVersion)}, but this editor reads `
      + `format ${HOST_PROFILE_FORMAT_VERSION}: generate it again with this Vulniverse `
      + "version's scripts/generate_editor_schemas.py.",
    );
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

  const { preview, gcveExtensions } = profile;

  if (gcveExtensions !== undefined && typeof gcveExtensions !== "boolean") {
    throw new Error(`Host profile ${id}: gcveExtensions must be true or false.`);
  }

  if (preview !== undefined && (typeof preview !== "object" && typeof preview !== "function")) {
    throw new Error(`Host profile ${id}: preview must be a component.`);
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
    renderers: [...COMMON_RENDERERS, ...(gcveExtensions ? GCVE_EXTENSION_RENDERERS : [])],
    ...(preview ? { previewComponent: hostPreview(preview) } : {}),
  };
}
