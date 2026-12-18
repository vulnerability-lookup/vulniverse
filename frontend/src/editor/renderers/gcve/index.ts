import {
  and,
  formatIs,
  isStringControl,
  rankWith,
  schemaMatches,
  schemaTypeIs,
} from "@jsonforms/core";

import type {
  ControlElement,
  JsonFormsRendererRegistryEntry,
  UISchemaElement,
} from "@jsonforms/core";

import GcveExtensionRenderer from
  "./GcveExtensionRenderer.vue";

import GcveTagsRenderer from
  "./GcveTagsRenderer.vue";

import PatchDigestRenderer from
  "./PatchDigestRenderer.vue";

import {
  rendererOptionIs,
} from "../testers";


const isGcvePlainTagsControl = and(
  schemaTypeIs("array"),

  (
    uischema: UISchemaElement,
  ) => (
    (
      uischema as ControlElement
    ).scope?.endsWith(
      "/tags",
    )
    ?? false
  ),

  schemaMatches(
    (schema) => {
      const items =
        schema.items as
          | {
            type?: string;
            enum?: unknown;
            oneOf?: unknown;
          }
          | undefined;

      return Boolean(
        items
        && items.type
          === "string"
        && !items.enum
        && !items.oneOf,
      );
    },
  ),
);


/** The x_gcve entries' editor alone: what a host profile with
 * gcveExtensions gets (without the tags renderer, which takes any
 * "tags" field of the host's own format too). */
export const GCVE_EXTENSION_RENDERERS:
  JsonFormsRendererRegistryEntry[] = [
    {
      renderer:
        GcveExtensionRenderer,

      tester:
        rendererOptionIs(
          "vulniverse-gcve-extension",
        ),
    },

    {
      renderer:
        PatchDigestRenderer,

      // BCP-05-X-06 patchSha256; above the common string renderers.
      tester:
        rankWith(
          6,
          and(
            isStringControl,
            formatIs("patch-file-sha256"),
          ),
        ),
    },
  ];


export const GCVE_RENDERERS:
  JsonFormsRendererRegistryEntry[] = [
    ...GCVE_EXTENSION_RENDERERS,

    {
      renderer:
        GcveTagsRenderer,

      tester:
        rankWith(
          6,
          isGcvePlainTagsControl,
        ),
    },
  ];


export {
  GcveExtensionRenderer,
  GcveTagsRenderer,
  PatchDigestRenderer,
};
