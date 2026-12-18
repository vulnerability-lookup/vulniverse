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
import { patchFieldsFromFile, patchReferenceUrls, valueAt } from "../../gcve/patch-artifacts";

const props = defineProps({
  ...rendererProps<ControlElement>(),
});

/*
 * BCP-05-X-06 patchSha256: typed in, or computed in the browser from
 * a patch file, which also fills in its size, name and media type,
 * and its Base64 content when asked to embed it. The record's patch
 * references can be linked to the artifact from here too.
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

const state = inject(editorStateKey, null);

const patchPath = computed(() => control.value.path.split(".").slice(0, -1).join("."));

function patchField(key: string): string {
  return patchPath.value ? `${patchPath.value}.${key}` : key;
}

const linkedUrls = computed((): string[] => {
  const urls = valueAt(state?.record.value, patchField("referenceUrls").split("."));

  return Array.isArray(urls) ? urls : [];
});

// The record's patch references this artifact doesn't link yet.
const unlinkedReferences = computed(() => patchReferenceUrls(state?.record.value, control.value.path)
  .filter((url) => !linkedUrls.value.includes(url)));

function linkReference(event: Event): void {
  const select = event.target as HTMLSelectElement;

  if (select.value) {
    // Copied verbatim: X-06 matches reference URLs by exact string.
    jsonForms.handleChange(patchField("referenceUrls"), [...linkedUrls.value, select.value]);
  }

  select.value = "";
}

const embed = ref(false);
const busy = ref(false);
const error = ref("");
const fileInput = ref<HTMLInputElement | null>(null);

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
    const fields = await patchFieldsFromFile(file, embed.value);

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
    <div class="d-flex flex-wrap align-items-center gap-2">
      <input
        :id="control.id + '-input'"
        :class="[styles.control.input, 'font-monospace flex-grow-1']"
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
          @click="fileInput?.click()"
        >
          {{ busy ? "Computing…" : "Compute from file…" }}
        </button>
        <input
          ref="fileInput"
          type="file"
          class="d-none"
          :aria-label="`Patch file for ${control.label}`"
          @change="onFile"
        >
        <div class="form-check mb-0">
          <input
            :id="control.id + '-embed'"
            v-model="embed"
            class="form-check-input"
            type="checkbox"
          >
          <label
            class="form-check-label small"
            :for="control.id + '-embed'"
            title="Only embed what you may redistribute, reviewed for embargoed or personal data and credentials."
          >Embed content</label>
        </div>
        <select
          v-if="unlinkedReferences.length"
          class="form-select form-select-sm w-auto mw-100"
          :aria-label="`Link a patch reference to ${control.label}`"
          @change="linkReference"
        >
          <option value="">
            Link a patch reference…
          </option>
          <option
            v-for="url in unlinkedReferences"
            :key="url"
            :value="url"
          >
            {{ url }}
          </option>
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
