<script setup lang="ts">
import { computed } from "vue";

import { GCVE_EXTENSION_SCHEMAS } from "../../../../gcve";
import { formatDate, formatDuration } from "../../common/utils";
import GcveTimeline from "./GcveTimeline.vue";
import type { TimelineItem } from "./GcveTimeline.vue";
import { arr, obj, str } from "./values";

// BCP-05-X-04: a timeline aggregated by a tool such as
// Vulnerability-Lookup, with duration metrics.
// Every extension preview gets value, entry and anchorPrefix (see index.ts).
defineOptions({ inheritAttrs: false });

const props = defineProps<{
  value: unknown;
}>();

const timeline = computed(() => obj(obj(props.value).x_timeline));
const metadata = computed(() => obj(timeline.value.metadata));
const metrics = computed(() => obj(timeline.value.metrics));

const kinds = computed(() => Object.entries(obj(metadata.value.kinds))
  .filter(([, count]) => typeof count === "number" && count > 0)
  .map(([kind, count]) => `${count} ${kind}`)
  .join(", "));

const items = computed<TimelineItem[]>(() => arr(timeline.value.data).map(obj).map((event, index) => {
  const role = str(event.metric_role);

  return {
    key: String(index),
    timestamp: event.timestamp,
    dateOnly: event.date_only === true,
    title: str(event.label) || "event",
    badge: str(event.kind) || undefined,
    description: str(event.content) || undefined,
    lines: [
      { label: "Source", parts: [{ text: str(event.source) }] },
      {
        label: event.linked_record === true ? "Linked record" : "Record",
        parts: [{ text: [str(event.record), str(event.field)].filter(Boolean).join(" · ") }],
      },
      { label: "Counts as", parts: [{ text: role }] },
    ].filter((line) => line.parts[0]!.text),
    references: str(event.url) ? [str(event.url)] : [],
  };
}));

// The metric members as the schema lists them; any others the tool adds after.
const METRIC_SCHEMA = obj(obj(obj(obj(obj(GCVE_EXTENSION_SCHEMAS["bcp-05-x-04"]).properties).x_timeline).properties).metrics);
const METRIC_TITLES = Object.fromEntries(
  Object.entries(obj(METRIC_SCHEMA.properties)).map(([key, schema]) => [key, str(obj(schema).title) || key]),
);
const NOT_METRICS = new Set(["as_of", "anchors"]);

const rows = computed(() => Object.entries(metrics.value)
  .filter(([key, metric]) => !NOT_METRICS.has(key) && typeof metric === "object" && metric !== null)
  .map(([key, raw]) => ({ key, title: METRIC_TITLES[key] ?? key.replace(/_/g, " "), metric: obj(raw) })));

const available = computed(() => rows.value.filter(({ metric }) => metric.available === true));
const unavailable = computed(() => rows.value.filter(({ metric }) => metric.available !== true));

function duration(metric: Record<string, unknown>): string {
  return typeof metric.seconds === "number"
    ? `${metric.approximate === true ? "≈ " : ""}${formatDuration(metric.seconds)}`
    : "?";
}

function range(metric: Record<string, unknown>): string | null {
  const { min_seconds: min, max_seconds: max } = metric;

  return metric.approximate === true && typeof min === "number" && typeof max === "number"
    ? `${formatDuration(min)} – ${formatDuration(max)}`
    : null;
}

function endpoints(metric: Record<string, unknown>): string {
  return [obj(metric.start).label, obj(metric.end).label].map(str).filter(Boolean).join(" → ");
}

function missing(metric: Record<string, unknown>): string {
  const ends = arr(metric.missing).map(str).filter(Boolean);

  return ends.length ? `no ${ends.join(" or ")}` : "";
}
</script>

<template>
  <p class="small text-secondary mb-2">
    <template v-if="str(metrics.as_of)">
      As of {{ formatDate(metrics.as_of) }}.
    </template>
    <template v-if="items.length">
      {{ items.length }} event{{ items.length === 1 ? "" : "s" }}<template v-if="kinds">: {{ kinds }}</template>.
    </template>
    <span
      v-if="typeof metadata.linked_omitted === 'number' && metadata.linked_omitted > 0"
      class="text-warning-emphasis"
    >
      {{ metadata.linked_omitted }} linked record(s) were too large to include.
    </span>
  </p>

  <table
    v-if="available.length"
    class="table table-sm small mb-2"
  >
    <tbody>
      <tr
        v-for="{ key, title, metric } in available"
        :key="key"
      >
        <th
          scope="row"
          class="fw-normal text-secondary"
        >
          {{ title }}
        </th>
        <td class="text-nowrap">
          <span :title="range(metric) ?? undefined">{{ duration(metric) }}</span>
          <span
            v-if="metric.ongoing === true"
            class="badge bg-body-tertiary text-body border ms-1"
          >ongoing</span>
        </td>
        <td>
          {{ endpoints(metric) }}
          <span
            v-if="range(metric)"
            class="text-secondary"
          > (between {{ range(metric) }})</span>
          <span
            v-if="metric.end_before_start === true"
            class="text-warning-emphasis"
          > (ends before it starts)</span>
        </td>
      </tr>
    </tbody>
  </table>

  <p
    v-if="unavailable.length"
    class="small text-secondary mb-2"
  >
    Not available:
    <template
      v-for="({ key, title, metric }, index) in unavailable"
      :key="key"
    >
      <template v-if="index">; </template>
      {{ title }}<template v-if="missing(metric)"> ({{ missing(metric) }})</template>
    </template>
  </p>

  <GcveTimeline
    v-if="items.length"
    :items="items"
  />
</template>
