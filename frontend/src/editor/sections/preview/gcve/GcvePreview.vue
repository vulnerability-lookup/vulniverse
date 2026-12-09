<script setup lang="ts">
import {
  GCVE_EXTENSION_SCHEMAS,
  extraGcveEntryEntries,
} from "../../../gcve";

import type {
  GcveOccurrence,
} from "../../../gcve";

import type {
  GcveExtension,
} from "../../../contracts";

import SchemaValuePreview from
  "../common/SchemaValuePreview.vue";

import {
  formatDate,
  formatValue,
  formatValueJson,
  isComplexValue,
  safeUrl,
} from "../common/utils";


defineProps<{
  occurrences:
    GcveOccurrence[];
}>();


function extraGcveFields(
  extension: GcveExtension,
): Array<[string, unknown]> {
  return extraGcveEntryEntries(
    extension,
  );
}


function extensionsOf(
  extension: GcveExtension,
): Record<string, unknown> {
  const extensions =
    extension.extensions;

  return (
    extensions
    && typeof extensions
      === "object"
    && !Array.isArray(
      extensions,
    )
  )
    ? (
        extensions as
          Record<string, unknown>
      )
    : {};
}


/*
 * Registered extensions get a schema-driven recursive preview.
 * Unknown extension IDs remain visible as their raw JSON value.
 */
function registeredExtensionsOf(
  extension: GcveExtension,
): Array<[string, unknown]> {
  return Object.entries(
    extensionsOf(
      extension,
    ),
  ).filter(
    ([id]) =>
      id
      in GCVE_EXTENSION_SCHEMAS,
  );
}


function unrecognizedExtensionsOf(
  extension: GcveExtension,
): Array<[string, unknown]> {
  return Object.entries(
    extensionsOf(
      extension,
    ),
  ).filter(
    ([id]) =>
      !(
        id
        in GCVE_EXTENSION_SCHEMAS
      ),
  );
}


const HANDLING_TIMELINE = "bcp-05-x-03";

type TimelineEvent = Record<string, unknown>;

function timelineOf(
  extensionValue: unknown,
): Record<string, unknown> | null {
  const timeline = (extensionValue as { x_timeline?: unknown } | null)?.x_timeline;

  return timeline && typeof timeline === "object" && !Array.isArray(timeline)
    ? timeline as Record<string, unknown>
    : null;
}


/*
 * X-03's events in time order (the form keeps the order they were
 * entered in); events without a readable timestamp come last.
 */
function handlingEvents(
  extensionId: string,
  extensionValue: unknown,
): TimelineEvent[] {
  const events = extensionId === HANDLING_TIMELINE
    ? timelineOf(extensionValue)?.events
    : undefined;

  if (!Array.isArray(events)) {
    return [];
  }

  const time = (event: TimelineEvent) => {
    const parsed = Date.parse(String(event.timestamp));

    return Number.isNaN(parsed) ? Infinity : parsed;
  };

  return events
    .filter((event): event is TimelineEvent => Boolean(event) && typeof event === "object")
    .sort((a, b) => time(a) - time(b));
}


/*
 * An event's links to entities and other events, by name where the
 * timeline's entities have one: [label, names] pairs, empty ones left out.
 */
function eventLinks(
  event: TimelineEvent,
  extensionValue: unknown,
): Array<[string, string[]]> {
  const entities = timelineOf(extensionValue)?.entities;
  const names = new Map<unknown, unknown>(
    Array.isArray(entities)
      ? entities.map((entity) => [entity?.id, entity?.name ?? entity?.id])
      : [],
  );
  const list = (value: unknown, named: boolean) => (Array.isArray(value) ? value : [])
    .map((id) => String(named ? names.get(id) ?? id : id));

  return ([
    ["By", list(event.actorRefs, true)],
    ["To", list(event.recipientRefs, true)],
    ["Refers to", list(event.referencedEvents, false)],
  ] as Array<[string, string[]]>).filter(([, ids]) => ids.length);
}


// The extension as the generic preview shows it: X-03 without the
// events the timeline above already lists. null: nothing left to show.
function remainderOf(
  extensionId: string,
  extensionValue: unknown,
): unknown {
  if (!handlingEvents(extensionId, extensionValue).length) {
    return extensionValue;
  }

  const rest = { ...timelineOf(extensionValue) };
  delete rest.events;

  return Object.keys(rest).length ? { x_timeline: rest } : null;
}


function extensionTitle(
  extensionId: string,
): string {
  const title =
    GCVE_EXTENSION_SCHEMAS[
      extensionId
    ]?.title;

  return typeof title
    === "string"
    ? title
    : extensionId;
}


function pathLabel(
  path: Array<
    string | number
  >,
): string {
  return path.length === 0
    ? "record root"
    : path.join(".");
}
</script>

<template>
  <div
    v-for="occurrence in occurrences"
    :key="
      pathLabel(
        occurrence.path
      )
    "
    class="card mb-4"
  >
    <div
      class="
        card-header
        d-flex
        align-items-center
        gap-2
      "
    >
      <span
        class="badge text-bg-secondary"
      >
        GCVE
      </span>

      <span class="fw-semibold">
        x_gcve
      </span>

      <span
        class="
          text-secondary
          small
        "
      >
        at
        {{
          pathLabel(
            occurrence.path
          )
        }}
      </span>
    </div>

    <div class="card-body">
      <div
        v-for="
          (
            extension,
            index
          ) in occurrence.extensions
        "
        :key="index"
        class="mb-3"
      >
        <div
          class="
            d-flex
            flex-wrap
            align-items-center
            gap-2
            mb-1
          "
        >
          <span class="fw-semibold">
            {{ extension.vulnId }}
          </span>

          <span
            v-if="
              extension.recordType
            "
            class="
              badge
              bg-body-tertiary text-body
              text-secondary
              border
            "
          >
            {{ extension.recordType }}
          </span>

          <span
            v-if="
              extension.language
            "
            class="
              badge
              bg-body-tertiary text-body
              text-secondary
              border
            "
          >
            {{ extension.language }}
          </span>
        </div>

        <ul
          v-if="
            extension.relationships
              ?.length
          "
          class="small mb-2"
        >
          <li
            v-for="
              (
                relationship,
                relIndex
              ) in extension.relationships
            "
            :key="relIndex"
          >
            <span
              v-if="
                relationship.srcId
              "
            >
              {{ relationship.srcId }}
            </span>
            {{ relationship.type }}
            {{ relationship.destId }}
          </li>
        </ul>

        <dl
          v-if="
            extraGcveFields(
              extension
            ).length
          "
          class="row mb-0 small"
        >
          <template
            v-for="
              [
                key,
                value,
              ] in extraGcveFields(
                extension
              )
            "
            :key="key"
          >
            <dt
              class="
                col-sm-3
                text-secondary
              "
            >
              {{ key }}
            </dt>

            <dd
              v-if="
                isComplexValue(
                  value
                )
              "
              class="col-sm-9"
            >
              <details>
                <summary
                  class="text-secondary"
                >
                  Show details
                </summary>

                <pre
                  class="
                    preview-json-value
                    mb-0
                    mt-1
                  "
                >{{ formatValueJson(value) }}</pre>
              </details>
            </dd>

            <dd
              v-else
              class="col-sm-9"
            >
              {{ formatValue(value) }}
            </dd>
          </template>
        </dl>

        <div
          v-for="
            [
              extensionId,
              extensionValue,
            ] in registeredExtensionsOf(
              extension
            )
          "
          :key="extensionId"
          class="card mt-2"
        >
          <div
            class="
              card-header
              small
              fw-semibold
            "
          >
            {{
              extensionTitle(
                extensionId
              )
            }}
          </div>

          <div class="card-body">
            <ol
              v-if="handlingEvents(extensionId, extensionValue).length"
              class="gcve-timeline small"
            >
              <li
                v-for="(event, eventIndex) in handlingEvents(extensionId, extensionValue)"
                :key="eventIndex"
              >
                <div class="text-secondary">
                  {{ formatDate(event.timestamp) ?? event.timestamp }}
                </div>

                <div>
                  <span class="fw-semibold">{{ event.type }}</span>{{
                    event.actor ? ` (${event.actor})` : ""
                  }}
                </div>

                <div v-if="event.description">
                  {{ event.description }}
                </div>

                <div
                  v-for="[label, ids] in eventLinks(event, extensionValue)"
                  :key="label"
                  class="text-secondary"
                >
                  {{ label }}: {{ ids.join(", ") }}
                </div>

                <ul
                  v-if="Array.isArray(event.references) && event.references.length"
                  class="mb-0 ps-3"
                >
                  <li
                    v-for="reference in event.references"
                    :key="String(reference)"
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

            <SchemaValuePreview
              v-if="remainderOf(extensionId, extensionValue) !== null"
              :schema="
                GCVE_EXTENSION_SCHEMAS[
                  extensionId
                ]
              "
              :value="
                remainderOf(extensionId, extensionValue)
              "
              unwrap-single-key
            />
          </div>
        </div>

        <dl
          v-if="
            unrecognizedExtensionsOf(
              extension
            ).length
          "
          class="
            row
            mb-0
            small
            mt-2
          "
        >
          <template
            v-for="
              [
                extensionId,
                extensionValue,
              ] in unrecognizedExtensionsOf(
                extension
              )
            "
            :key="extensionId"
          >
            <dt
              class="
                col-sm-3
                text-secondary
              "
            >
              extensions.{{
                extensionId
              }}
            </dt>

            <dd class="col-sm-9">
              <details>
                <summary
                  class="text-secondary"
                >
                  Show details
                </summary>

                <pre
                  class="
                    preview-json-value
                    mb-0
                    mt-1
                  "
                >{{ formatValueJson(extensionValue) }}</pre>
              </details>
            </dd>
          </template>
        </dl>
      </div>
    </div>
  </div>
</template>
