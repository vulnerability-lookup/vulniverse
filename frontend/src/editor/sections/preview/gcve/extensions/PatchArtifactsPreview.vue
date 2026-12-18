<script setup lang="ts">
import { computed, ref, watchEffect } from "vue";

import { checkEmbeddedContent, safeFileName } from "../../../../gcve/patch-artifacts";
import type { ArtifactCheck } from "../../../../gcve/patch-artifacts";
import { formatDate, safeUrl } from "../../common/utils";
import { arr, obj, str, strings } from "./values";

// BCP-05-X-06: patch artifacts, embedded or as a digest only.
const props = defineProps<{
  value: unknown;
  entry: unknown;
  anchorPrefix: string;
}>();

const patches = computed(() => arr(obj(obj(props.value).x_patchArtifacts).patches).map(obj));

// Checked here, never fetched; the HTML download shows no result.
const checks = ref<ArtifactCheck[]>([]);

watchEffect(async () => {
  const list = patches.value;
  const results = await Promise.all(list.map((patch) => checkEmbeddedContent(patch).catch(() => "invalid" as const)));

  if (list === patches.value) {
    checks.value = results;
  }
});

const CHECK_BADGES: Record<ArtifactCheck, { text: string; classes: string } | undefined> = {
  verified: { text: "embedded, digest verified", classes: "text-bg-success" },
  mismatch: { text: "embedded, digest mismatch", classes: "text-bg-danger" },
  invalid: { text: "embedded, invalid Base64", classes: "text-bg-danger" },
  none: undefined,
};

function badge(patch: Record<string, unknown>, index: number) {
  if (typeof patch.contentBase64 !== "string") {
    return { text: "digest only", classes: "bg-body-tertiary text-body border" };
  }

  return CHECK_BADGES[checks.value[index] ?? "none"] ?? { text: "embedded", classes: "text-bg-info" };
}

/*
 * Only verified bytes are offered, always as octet-stream so the browser
 * saves them and never renders them (a patch may claim text/html).
 */
function downloadHref(patch: Record<string, unknown>, index: number): string | undefined {
  return checks.value[index] === "verified"
    ? `data:application/octet-stream;base64,${str(patch.contentBase64)}`
    : undefined;
}

function formatSize(value: unknown): string {
  if (typeof value !== "number") {
    return "";
  }

  return value < 1024 ? `${value} B` : `${(value / 1024).toFixed(1)} KiB`;
}

function commitText(commit: unknown): string {
  const { commitId, repositoryUrl } = obj(commit);

  return [str(commitId).slice(0, 12), str(repositoryUrl) && `in ${str(repositoryUrl)}`].filter(Boolean).join(" ");
}

const links = (patch: Record<string, unknown>) => [
  ...strings(patch.referenceUrls).map((url) => ({ url, kind: "Reference" })),
  ...strings(patch.downloadUrls).map((url) => ({ url, kind: "Download" })),
];
</script>

<template>
  <ul class="small list-unstyled mb-0">
    <li
      v-for="(patch, index) in patches"
      :key="index"
      :class="{ 'mt-2': index }"
    >
      <div class="d-flex flex-wrap align-items-center gap-1">
        <span class="fw-semibold">{{ str(patch.fileName) || `Patch ${index + 1}` }}</span>
        <span :class="['badge', badge(patch, index).classes]">{{ badge(patch, index).text }}</span>
        <span
          v-if="formatSize(patch.sizeBytes) || str(patch.mediaType)"
          class="text-secondary"
        >{{ [formatSize(patch.sizeBytes), str(patch.mediaType)].filter(Boolean).join(", ") }}</span>
        <a
          v-if="downloadHref(patch, index)"
          :href="downloadHref(patch, index)"
          :download="safeFileName(patch.fileName, `patch-${index + 1}.patch`)"
        >Download</a>
      </div>

      <div v-if="str(patch.description)">
        {{ str(patch.description) }}
      </div>

      <div v-if="arr(patch.sourceCommits).length">
        <span class="text-secondary">Commits: </span>
        {{ arr(patch.sourceCommits).map(commitText).filter(Boolean).join("; ") }}
      </div>

      <div v-if="str(patch.license) || str(patch.capturedAt)">
        <template v-if="str(patch.license)">
          <span class="text-secondary">License: </span>{{ str(patch.license) }}
        </template>
        <template v-if="str(patch.capturedAt)">
          <span class="text-secondary">{{ str(patch.license) ? " · " : "" }}Captured </span>{{ formatDate(patch.capturedAt) }}
        </template>
      </div>

      <ul
        v-if="links(patch).length"
        class="mb-0 ps-3"
      >
        <li
          v-for="link in links(patch)"
          :key="link.kind + link.url"
        >
          <span class="text-secondary">{{ link.kind }}: </span>
          <a
            v-if="safeUrl(link.url)"
            :href="safeUrl(link.url)"
            target="_blank"
            rel="noopener noreferrer"
          >{{ link.url }}</a>
          <template v-else>
            {{ link.url }}
          </template>
        </li>
      </ul>
    </li>
  </ul>
</template>
