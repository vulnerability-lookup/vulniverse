import {
  defineComponent,
  defineCustomElement,
  h,
  onMounted,
  ref,
  watch,
} from "vue";

import VulniverseEditor from
  "./editor/VulniverseEditor.ce.vue";

import bootstrapCss from
  "./editor/styles/editor-bootstrap.scss?inline";

import editorCss from
  "./editor/styles/editor.scss?inline";

import jsonFormsCss from
  "@jsonforms/vue-vanilla/vanilla.css?inline";

const VulniverseEditorElement = defineCustomElement(
  VulniverseEditor,
  {
    styles: [
      bootstrapCss,
      jsonFormsCss,
      editorCss,
    ],
  },
);

if (!customElements.get("vulniverse-editor")) {
  customElements.define(
    "vulniverse-editor",
    VulniverseEditorElement,
  );
}

export type {
  EditorAction,
  EditorPanel,
  EditorProfile,
  EditorRepository,
  EditorDocument,
} from "./editor/contracts";

export {
  RecordValidationError,
} from "./editor/contracts";

export {
  EditorRepositoryError,
} from "./editor/core/errors";

export {
  downloadAction,
  tutorialAction,
} from "./editor/actions";

export const version = __VULNIVERSE_VERSION__;

// For a host profile's own preview of records with GCVE entries.
export {
  GcveEntriesPreview,
} from "./editor/sections/preview/gcve";

export {
  cveProgramPanel,
  cveProgramBrowserPanel,
  mlGatewayPanel,
  patch2vulnPanel,
  recordQualityPanel,
  templatesPanel,
  vulnerabilityLookupPanel,
} from "./editor/panels";

/*
 * A minimal slice of Vue's runtime, re-exported so a host that has no
 * build step of its own
*/
export {
  defineComponent,
  h,
  onMounted,
  ref,
  watch,
};
