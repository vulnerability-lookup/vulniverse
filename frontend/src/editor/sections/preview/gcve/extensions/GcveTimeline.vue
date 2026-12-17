<script setup lang="ts">
import { computed } from "vue";

import { formatDate, formatDay, formatDuration, safeUrl } from "../../common/utils";
import { jumpTo } from "./values";

export interface TimelinePart {
  text: string;
  // An anchor within the preview to jump to.
  anchor?: string;
  // Shown after the text, e.g. "(later)".
  note?: string;
}

export interface TimelineItem {
  key: string;
  anchor?: string;
  timestamp: unknown;
  // The source gave a day, no time.
  dateOnly?: boolean;
  title: string;
  badge?: string;
  // After the title, e.g. the actor.
  detail?: string;
  description?: string;
  lines?: Array<{ label: string; parts: TimelinePart[] }>;
  references?: string[];
}

const props = defineProps<{
  items: TimelineItem[];
}>();

function time(item: TimelineItem): number {
  const parsed = Date.parse(String(item.timestamp));

  return Number.isNaN(parsed) ? Infinity : parsed;
}

// In time order; items without a readable timestamp last. Each with
// the time since the one before it.
const sorted = computed(() => {
  const items = [...props.items].sort((a, b) => time(a) - time(b));

  return items.map((item, index) => {
    const previous = items[index - 1];
    const gap = previous && Number.isFinite(time(item)) && Number.isFinite(time(previous))
      ? `${previous.dateOnly || item.dateOnly ? "≈ " : ""}+${formatDuration((time(item) - time(previous)) / 1000)}`
      : null;

    return { item, gap };
  });
});

function dateOf(item: TimelineItem): string {
  return (item.dateOnly ? formatDay(item.timestamp) : formatDate(item.timestamp)) ?? str(item.timestamp);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
</script>

<template>
  <ol class="gcve-timeline small">
    <li
      v-for="{ item, gap } in sorted"
      :id="item.anchor"
      :key="item.key"
    >
      <div class="text-secondary">
        {{ dateOf(item) }}
        <span
          v-if="gap"
          class="ms-1"
          title="Time since the event before"
        >({{ gap }})</span>
      </div>

      <div>
        <span
          v-if="item.badge"
          class="badge bg-body-tertiary text-body border me-1"
        >{{ item.badge }}</span>
        <span class="fw-semibold">{{ item.title }}</span>{{ item.detail ? ` (${item.detail})` : "" }}
      </div>

      <div v-if="item.description">
        {{ item.description }}
      </div>

      <div
        v-for="line in item.lines ?? []"
        :key="line.label"
        class="text-secondary"
      >
        {{ line.label }}:
        <template
          v-for="(part, index) in line.parts"
          :key="index"
        >
          <template v-if="index">, </template>
          <a
            v-if="part.anchor"
            :href="`#${part.anchor}`"
            @click="jumpTo($event, part.anchor)"
          >{{ part.text }}</a>
          <template v-else>
            {{ part.text }}
          </template>
          <span
            v-if="part.note"
            class="text-warning-emphasis"
          > ({{ part.note }})</span>
        </template>
      </div>

      <ul
        v-if="item.references?.length"
        class="mb-0 ps-3"
      >
        <li
          v-for="reference in item.references"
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
    </li>
  </ol>
</template>
