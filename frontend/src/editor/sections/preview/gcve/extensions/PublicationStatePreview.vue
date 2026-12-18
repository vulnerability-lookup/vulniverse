<script setup lang="ts">
import { computed } from "vue";

import { formatDate, safeUrl } from "../../common/utils";
import { anchorId, arr, jumpTo, obj, str, strings } from "./values";

// BCP-05-X-05: the handling and publication state the author states.
const props = defineProps<{
  value: unknown;
  // The x_gcve entry it belongs to: its relatedEvents are X-03 events there.
  entry: unknown;
  anchorPrefix: string;
}>();

const state = computed(() => obj(obj(props.value).x_state));
const publication = computed(() => obj(state.value.publication));
const handling = computed(() => obj(state.value.handling));
const embargo = computed(() => obj(state.value.embargo));
const next = computed(() => obj(state.value.nextTransition));

const STATUS_CLASSES: Record<string, string> = {
  published: "text-bg-success",
  scheduled: "text-bg-info",
  "not-published": "text-bg-secondary",
  withdrawn: "text-bg-warning",
  superseded: "text-bg-warning",
};

const badges = computed(() => [
  { text: str(publication.value.status), classes: STATUS_CLASSES[str(publication.value.status)] ?? "text-bg-secondary" },
  { text: str(publication.value.visibility), classes: "bg-body-tertiary text-body border" },
  { text: str(publication.value.maturity), classes: "bg-body-tertiary text-body border" },
].filter((badge) => badge.text));

const handlingIds = computed(() => new Set(
  arr(obj(obj(obj(obj(props.entry).extensions)["bcp-05-x-03"]).x_timeline).events)
    .map((event) => str(obj(event).id)),
));

function eventAnchor(id: string): string | undefined {
  return handlingIds.value.has(id) ? anchorId(props.anchorPrefix, "x03", id) : undefined;
}
</script>

<template>
  <div class="small">
    <div class="d-flex flex-wrap align-items-center gap-1 mb-1">
      <span
        v-for="badge in badges"
        :key="badge.text"
        :class="['badge', badge.classes]"
      >{{ badge.text }}</span>
      <span
        v-if="str(state.asOf)"
        class="text-secondary ms-1"
      >as of {{ formatDate(state.asOf) }}</span>
    </div>

    <div v-if="str(publication.description)">
      {{ str(publication.description) }}
    </div>

    <div v-if="str(embargo.status) && str(embargo.status) !== 'none'">
      <span class="text-secondary">Embargo: </span>
      <span :class="{ 'text-warning-emphasis fw-semibold': str(embargo.status) === 'active' }">
        {{ str(embargo.status) }}</span><template v-if="str(embargo.until)">
        until {{ formatDate(embargo.until) }}</template><template v-if="str(embargo.description)">
        — {{ str(embargo.description) }}</template>
    </div>

    <div v-if="str(handling.status)">
      <span class="text-secondary">Handling: </span>
      {{ str(handling.status) }}<template v-if="str(handling.description)">
        — {{ str(handling.description) }}</template>
    </div>

    <div v-if="str(next.scheduledAt) || str(next.targetVisibility)">
      <span class="text-secondary">Planned: </span>
      {{ str(next.targetVisibility) || "change" }}<template v-if="str(next.scheduledAt)">
        on {{ formatDate(next.scheduledAt) }}</template><template v-if="str(next.description)">
        — {{ str(next.description) }}</template>
    </div>

    <div v-if="str(state.description)">
      {{ str(state.description) }}
    </div>

    <div v-if="strings(state.relatedEvents).length">
      <span class="text-secondary">Related events: </span>
      <template
        v-for="(id, index) in strings(state.relatedEvents)"
        :key="id"
      >
        <template v-if="index">, </template>
        <a
          v-if="eventAnchor(id)"
          :href="`#${eventAnchor(id)}`"
          @click="jumpTo($event, eventAnchor(id)!)"
        >{{ id }}</a>
        <template v-else>
          {{ id }}
        </template>
      </template>
    </div>

    <ul
      v-if="[...strings(state.references), ...strings(embargo.references)].length"
      class="mb-0 ps-3"
    >
      <li
        v-for="reference in [...strings(state.references), ...strings(embargo.references)]"
        :key="reference"
      >
        <a
          v-if="safeUrl(reference)"
          :href="safeUrl(reference)"
          target="_blank"
          rel="noopener noreferrer"
        >{{ reference }}</a>
        <template v-else>
          {{ reference }}
        </template>
      </li>
    </ul>
  </div>
</template>
