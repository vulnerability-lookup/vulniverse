<script setup lang="ts">
import { computed, inject, ref } from "vue";

import type {
  ControlElement,
} from "@jsonforms/core";

import {
  rendererProps,
  useJsonFormsControl,
} from "@jsonforms/vue";

import {
  ControlWrapper,
  useVanillaControl,
} from "@jsonforms/vue-vanilla";

import { editorStateKey } from "../../core/context/keys";
import { useEditorRepository } from "../../core/context/use-editor-repository";
import { isForgeCommitUrl, patchFieldsFromFile, patchReferenceUrls, valueAt } from "../../gcve/patch-artifacts";

const props = defineProps({
  ...rendererProps<ControlElement>(),
});

/*
 * BCP-05-X-06 patchSha256: typed in, or computed in the browser from
 * a patch file, which also fills in its size, name and media type,
 * and its Base64 content with "Embed file…". The record's patch
 * references can be linked to the artifact from here too, and when
 * the host can download patches, a forge commit's patch fetched.
 */
const jsonForms = useJsonFormsControl(props);

const {
  control,
  styles,
  isFocused,
  appliedOptions,
  controlWrapper,
  onChange,
} = useVanillaControl(
  jsonForms,
  (target: HTMLInputElement) => target.value === "" ? undefined : target.value.trim().toLowerCase(),
);

const busy = ref(false);
const error = ref("");

const state = inject(editorStateKey, null);

const patchPath = computed(() => control.value.path.split(".").slice(0, -1).join("."));

function patchField(key: string): string {
  return patchPath.value ? `${patchPath.value}.${key}` : key;
}

const linkedUrls = computed((): string[] => {
  const urls = valueAt(state?.record.value, patchField("referenceUrls").split("."));

  return Array.isArray(urls) ? urls : [];
});

const repository = useEditorRepository();

const references = computed(() => patchReferenceUrls(state?.record.value, control.value.path));

// The record's patch references this artifact doesn't link yet.
const unlinkedReferences = computed(() => references.value.filter((url) => !linkedUrls.value.includes(url)));

// Forge commits whose patch the host can fetch, linked or not (to fetch again).
const fetchableReferences = computed(() => repository.value?.fetchPatchArtifact
  ? references.value.filter(isForgeCommitUrl)
  : []);

function link(url: string): void {
  if (!linkedUrls.value.includes(url)) {
    // Copied verbatim: X-06 matches reference URLs by exact string.
    jsonForms.handleChange(patchField("referenceUrls"), [...linkedUrls.value, url]);
  }
}

async function fetchReference(url: string, embedContent: boolean): Promise<void> {
  const fetchPatch = repository.value?.fetchPatchArtifact;

  if (!fetchPatch) {
    return;
  }

  busy.value = true;
  error.value = "";

  try {
    const fields = await fetchPatch.call(repository.value, url, embedContent);

    link(url);

    // Every field is set, so nothing from an earlier file or fetch is left behind.
    for (const key of [
      "patchSha256", "sizeBytes", "fileName", "mediaType", "contentBase64",
      "capturedAt", "downloadUrls", "sourceCommits",
    ] as const) {
      jsonForms.handleChange(patchField(key), fields[key]);
    }
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "The patch could not be fetched.";
  } finally {
    busy.value = false;
  }
}

const FETCH_MODES = [
  { value: "embed", label: "Fetch and embed from" },
  { value: "digest", label: "Fetch the digest only from" },
] as const;

function onReference(event: Event): void {
  const select = event.target as HTMLSelectElement;
  const separator = select.value.indexOf(":");
  const [action, url] = [select.value.slice(0, separator), select.value.slice(separator + 1)];

  select.value = "";

  if (action === "embed" || action === "digest") {
    void fetchReference(url, action === "embed");
  } else if (action === "link") {
    link(url);
  }
}

const fileInput = ref<HTMLInputElement | null>(null);

// Set by the button that opened the file picker.
let embedFile = false;

function chooseFile(embed: boolean): void {
  embedFile = embed;
  fileInput.value?.click();
}

async function onFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];

  input.value = "";

  if (!file) {
    return;
  }

  busy.value = true;
  error.value = "";

  try {
    const fields = await patchFieldsFromFile(file, embedFile);

    // Every field is set, so nothing from an earlier file is left behind.
    for (const key of ["patchSha256", "sizeBytes", "fileName", "mediaType", "contentBase64"] as const) {
      jsonForms.handleChange(patchField(key), fields[key]);
    }
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : "The file could not be read.";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <!-- PascalCase on purpose; see BooleanSelectRenderer.vue. -->
  <ControlWrapper
    v-bind="controlWrapper"
    :styles="styles"
    :is-focused="isFocused"
    :applied-options="appliedOptions"
  >
    <div class="d-flex flex-wrap align-items-center gap-2 w-100">
      <input
        :id="control.id + '-input'"
        :class="[styles.control.input, 'font-monospace w-100']"
        :value="control.data ?? ''"
        :disabled="!control.enabled"
        spellcheck="false"
        @change="onChange"
        @focus="isFocused = true"
        @blur="isFocused = false"
      >
      <template v-if="control.enabled">
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="busy"
          @click="chooseFile(false)"
        >
          Digest from file…
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="busy"
          title="Only embed what you may redistribute, reviewed for embargoed or personal data and credentials."
          @click="chooseFile(true)"
        >
          Embed file…
        </button>
        <input
          ref="fileInput"
          type="file"
          class="d-none"
          :aria-label="`Patch file for ${control.label}`"
          @change="onFile"
        >
        <span
          v-if="busy"
          class="small text-secondary"
          role="status"
        >Working…</span>
        <select
          v-if="unlinkedReferences.length || fetchableReferences.length"
          class="form-select form-select-sm w-auto mw-100"
          :aria-label="`Patch references for ${control.label}`"
          :disabled="busy"
          @change="onReference"
        >
          <option value="">
            {{ fetchableReferences.length ? "Fetch or link a patch reference…" : "Link a patch reference…" }}
          </option>
          <!-- Embedding first, as the default: fetched patches are public. -->
          <optgroup
            v-for="mode in fetchableReferences.length ? FETCH_MODES : []"
            :key="mode.value"
            :label="mode.label"
          >
            <option
              v-for="url in fetchableReferences"
              :key="url"
              :value="`${mode.value}:${url}`"
            >
              {{ url }}
            </option>
          </optgroup>
          <optgroup
            v-if="unlinkedReferences.length"
            label="Only link"
          >
            <option
              v-for="url in unlinkedReferences"
              :key="url"
              :value="`link:${url}`"
            >
              {{ url }}
            </option>
          </optgroup>
        </select>
      </template>
    </div>
    <div
      v-if="error"
      class="small text-danger mt-1"
      role="alert"
    >
      {{ error }}
    </div>
  </ControlWrapper>
</template>
