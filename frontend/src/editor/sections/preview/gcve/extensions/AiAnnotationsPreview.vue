<script setup lang="ts">
import { computed } from "vue";

import { safeUrl } from "../../common/utils";
import { arr, obj, str, strings } from "./values";

// BCP-05-X-01: which parts of the record AI helped write, and how.
// Every extension preview gets value, entry and anchorPrefix (see index.ts).
defineOptions({ inheritAttrs: false });

const props = defineProps<{
  value: unknown;
}>();

const annotations = computed(() => arr(obj(props.value).ai_annotations).map(obj));

const LEVEL_CLASSES: Record<string, string> = {
  generated: "text-bg-warning",
  augmented: "text-bg-info",
  assisted: "text-bg-secondary",
};

const REVIEW_LABELS: Record<string, [string, string]> = {
  full: ["reviewed", "text-bg-success"],
  partial: ["partly reviewed", "text-bg-warning"],
  none: ["not reviewed", "text-bg-danger"],
};

function scopeOf(annotation: Record<string, unknown>): string {
  return str(annotation.scope) === "field" && str(annotation.field_name)
    ? str(annotation.field_name)
    : str(annotation.scope) === "field" ? "a field" : "the whole record";
}

function models(annotation: Record<string, unknown>) {
  return arr(annotation.models).map(obj).map((model) => ({
    text: [str(model.name), str(model.version)].filter(Boolean).join(" ")
      + (str(model.provider) ? ` (${str(model.provider)})` : ""),
    url: safeUrl(model.url),
  })).filter((model) => model.text);
}
</script>

<template>
  <ul class="list-unstyled small mb-0">
    <li
      v-for="(annotation, index) in annotations"
      :key="index"
      :class="{ 'mt-2': index }"
    >
      <div class="d-flex flex-wrap align-items-center gap-1">
        <span
          v-if="str(annotation.ai_level)"
          :class="['badge', LEVEL_CLASSES[str(annotation.ai_level)] ?? 'bg-body-tertiary text-body border']"
        >AI {{ str(annotation.ai_level) }}</span>
        <span
          v-if="REVIEW_LABELS[str(annotation.review_status)]"
          :class="['badge', REVIEW_LABELS[str(annotation.review_status)]![1]]"
        >{{ REVIEW_LABELS[str(annotation.review_status)]![0] }}</span>
        <span class="ms-1">
          <span class="text-secondary">for </span>
          <code v-if="str(annotation.scope) === 'field' && str(annotation.field_name)">{{ scopeOf(annotation) }}</code>
          <template v-else>{{ scopeOf(annotation) }}</template>
        </span>
      </div>

      <div v-if="str(annotation.description)">
        {{ str(annotation.description) }}
      </div>

      <div v-if="models(annotation).length">
        <span class="text-secondary">Models: </span>
        <template
          v-for="(model, modelIndex) in models(annotation)"
          :key="modelIndex"
        >
          <template v-if="modelIndex">, </template>
          <a
            v-if="model.url"
            :href="model.url"
            target="_blank"
            rel="noopener noreferrer"
          >{{ model.text }}</a>
          <template v-else>
            {{ model.text }}
          </template>
        </template>
      </div>

      <div v-if="strings(annotation.tags).length">
        <span
          v-for="tag in strings(annotation.tags)"
          :key="tag"
          class="badge bg-body-tertiary text-body border me-1"
        >{{ tag }}</span>
      </div>
    </li>
  </ul>
</template>
