<script setup lang="ts">
import { computed } from "vue";

import { formatDate, safeUrl } from "../../common/utils";

import GcveTimeline from "./GcveTimeline.vue";
import type { TimelineItem, TimelinePart } from "./GcveTimeline.vue";
import { anchorId, arr, jumpTo, obj, str, strings } from "./values";

// BCP-05-X-03: the author's handling and disclosure timeline.
// Every extension preview gets value, entry and anchorPrefix (see index.ts).
defineOptions({ inheritAttrs: false });

const props = defineProps<{
  value: unknown;
  anchorPrefix: string;
}>();

const timeline = computed(() => obj(obj(props.value).x_timeline));
const entities = computed(() => arr(timeline.value.entities).map(obj));
const events = computed(() => arr(timeline.value.events).map(obj));

const names = computed(() => new Map(
  entities.value.map((entity) => [str(entity.id), str(entity.name) || str(entity.id)]),
));

const times = computed(() => new Map(
  events.value.map((event) => [str(event.id), Date.parse(str(event.timestamp))]),
));

function entityParts(ids: unknown): TimelinePart[] {
  return strings(ids).map((id) => ({ text: names.value.get(id) ?? id }));
}

// Links to the events referred to; flags an unknown one, and one
// dated after the event that refers to it.
function eventParts(event: Record<string, unknown>): TimelinePart[] {
  const own = Date.parse(str(event.timestamp));

  return strings(event.referencedEvents).map((id) => {
    const target = times.value.get(id);
    const note = target === undefined
      ? "not in this timeline"
      : target > own ? "later" : undefined;

    return { text: id, anchor: target === undefined ? undefined : eventAnchor(id), note };
  });
}

function eventAnchor(id: string): string {
  return anchorId(props.anchorPrefix, "x03", id);
}

const ASSESSMENT_CLASSES: Record<string, string> = {
  applicable: "text-bg-warning",
  "potentially-applicable": "text-bg-info",
};

// Regulatory assessments (e.g. EU-CRA) and their notifications.
const regulatory = computed(() => arr(timeline.value.regulatory).map(obj).map((entry) => ({
  entry,
  notifications: arr(entry.notifications).map(obj),
})));

// " — submitted Oct 3, 2026 (due …) via CRA-SRP, ref. 42"
function notificationSummary(notification: Record<string, unknown>): string {
  const parts = [
    str(notification.status),
    str(notification.submittedAt) ? formatDate(notification.submittedAt) : "",
    str(notification.dueAt) ? `(due ${formatDate(notification.dueAt)})` : "",
    str(notification.channel) ? `via ${str(notification.channel)}` : "",
  ].filter(Boolean).join(" ");
  const reference = str(notification.reference) ? `, ref. ${str(notification.reference)}` : "";

  return parts || reference ? ` — ${parts}${reference}` : "";
}

// Submitted after its deadline.
function isLate(notification: Record<string, unknown>): boolean {
  const due = Date.parse(str(notification.dueAt));
  const submitted = Date.parse(str(notification.submittedAt));

  return !Number.isNaN(due) && !Number.isNaN(submitted) && submitted > due;
}

const items = computed<TimelineItem[]>(() => events.value.map((event, index) => ({
  key: `${index}-${str(event.id)}`,
  anchor: str(event.id) ? eventAnchor(str(event.id)) : undefined,
  timestamp: event.timestamp,
  title: str(event.type) || "event",
  detail: str(event.actor) || undefined,
  description: str(event.description) || undefined,
  lines: [
    { label: "By", parts: entityParts(event.actorRefs) },
    { label: "To", parts: entityParts(event.recipientRefs) },
    { label: "Refers to", parts: eventParts(event) },
  ].filter((line) => line.parts.length),
  references: strings(event.references),
})));
</script>

<template>
  <GcveTimeline
    v-if="items.length"
    :items="items"
  />

  <div
    v-if="regulatory.length"
    class="small mb-2"
  >
    <div class="text-secondary">
      Regulatory:
    </div>

    <div
      v-for="({ entry, notifications }, index) in regulatory"
      :key="index"
      class="ms-3 mb-1"
    >
      <div>
        <span class="fw-semibold">{{ str(entry.framework) || "framework" }}</span>{{
          str(entry.jurisdiction) ? ` (${str(entry.jurisdiction)})` : ""
        }}
        <span
          v-if="str(entry.assessment)"
          :class="['badge ms-1', ASSESSMENT_CLASSES[str(entry.assessment)] ?? 'bg-body-tertiary text-body border']"
        >{{ str(entry.assessment) }}</span>
      </div>

      <div
        v-if="str(entry.trigger) || str(entry.awarenessAt)"
        class="text-secondary"
      >
        <template v-if="str(entry.trigger)">
          Trigger: {{ str(entry.trigger) }}
        </template>
        <template v-if="str(entry.trigger) && str(entry.awarenessAt)">
          ·
        </template>
        <template v-if="str(entry.awarenessAt)">
          aware since {{ formatDate(entry.awarenessAt) }}
        </template>
      </div>

      <ul
        v-if="notifications.length"
        class="mb-0 ps-3"
      >
        <li
          v-for="(notification, notificationIndex) in notifications"
          :key="notificationIndex"
        >
          <span class="fw-semibold">{{ str(notification.type) || "notification" }}</span>{{
            notificationSummary(notification)
          }}<span
            v-if="isLate(notification)"
            class="text-warning-emphasis"
          > (late)</span>
          <div
            v-if="str(notification.triggerEvent)"
            class="text-secondary"
          >
            Triggered by:
            <a
              v-if="times.has(str(notification.triggerEvent))"
              :href="`#${eventAnchor(str(notification.triggerEvent))}`"
              @click="jumpTo($event, eventAnchor(str(notification.triggerEvent)))"
            >{{ str(notification.triggerEvent) }}</a>
            <template v-else>
              {{ str(notification.triggerEvent) }}
            </template>
          </div>
          <div
            v-if="str(notification.basis)"
            class="text-secondary"
          >
            Basis: {{ str(notification.basis) }}
          </div>
          <div v-if="str(notification.notes)">
            {{ str(notification.notes) }}
          </div>
        </li>
      </ul>

      <div v-if="str(entry.notes)">
        {{ str(entry.notes) }}
      </div>
    </div>
  </div>

  <div
    v-if="entities.length"
    class="small"
  >
    <div class="text-secondary">
      Entities:
    </div>

    <ul class="mb-0 ps-3">
      <li
        v-for="(entity, index) in entities"
        :key="index"
      >
        <span class="fw-semibold">{{ str(entity.name) || str(entity.id) }}</span>{{
          str(entity.category) ? ` (${str(entity.category)})` : ""
        }}{{
          str(entity.description) ? `: ${str(entity.description)}` : ""
        }}
        <template
          v-for="reference in strings(entity.references)"
          :key="reference"
        >
          <a
            v-if="safeUrl(reference)"
            class="ms-1"
            :href="safeUrl(reference)"
            target="_blank"
            rel="noopener noreferrer"
          >{{ reference }}</a>
          <span
            v-else
            class="ms-1"
          >{{ reference }}</span>
        </template>
      </li>
    </ul>
  </div>
</template>
