<script setup lang="ts">
import {
  computed,
} from "vue";

import {
  useEditorContext,
} from "../../../core/context";

import {
  formatDate,
  safeUrl,
} from "../common/utils";

import { cvssScore } from "../common/cvss-score";
import { severityClass } from "../common/tones";
import { markdownToHtml } from "../cve/supporting-media";
import { rangeEventLabel, severityTypeLabel } from "./labels";

import MetadataPreview from
  "../cve/MetadataPreview.vue";

// GCVE-BCP-05 data patch2vuln puts in database_specific.x_gcve.
import GcveEntriesPreview from
  "../gcve/GcveEntriesPreview.vue";

import SchemaValuePreview from
  "../common/SchemaValuePreview.vue";

import type {
  PreviewDate,
} from "../cve/types";


type AnyRecord = Record<string, unknown>;


const editor =
  useEditorContext();

const record =
  computed<AnyRecord>(() => {
    return (
      editor.record.value ?? {}
    ) as AnyRecord;
  });


function list(
  value: unknown,
): AnyRecord[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is AnyRecord =>
          typeof item === "object" && item !== null,
      )
    : [];
}

function strings(
  value: unknown,
): string[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is string =>
          typeof item === "string" && item !== "",
      )
    : [];
}

function text(
  value: unknown,
): string {
  return typeof value === "string" ? value : "";
}


const dates =
  computed<PreviewDate[]>(() => {
    return ([
      ["published", "Published"],
      ["modified", "Modified"],
      ["withdrawn", "Withdrawn"],
    ] as const).flatMap(([key, label]) => {
      const value =
        formatDate(record.value[key]);

      return value ? [{ label, value }] : [];
    });
  });

const aliases =
  computed(() => strings(record.value.aliases));

const related =
  computed(() => strings(record.value.related));

const upstream =
  computed(() => strings(record.value.upstream));

const severity =
  computed(() => list(record.value.severity));

const references =
  computed(() => list(record.value.references));

const credits =
  computed(() => list(record.value.credits));

// The rest of database_specific (e.g. patch2vuln's cwe_ids, capec_ids,
// ssvc); x_gcve has its own card below.
const databaseSpecific =
  computed(() => {
    const value = record.value.database_specific;

    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.entries(value).filter(([key, entry]) => key !== "x_gcve" && entry !== undefined)
      : [];
  });

function keyLabel(
  key: string,
): string {
  const words = key.replace(/_/g, " ");

  return words.charAt(0).toUpperCase() + words.slice(1);
}


const affected =
  computed(() => {
    return list(record.value.affected).map((entry) => {
      const pkg =
        (entry.package ?? {}) as AnyRecord;

      return {
        ecosystem: text(pkg.ecosystem),
        name: text(pkg.name),
        purl: text(pkg.purl),
        versions: strings(entry.versions),
        severity: list(entry.severity),
        ranges: list(entry.ranges).map((range) => ({
          type: text(range.type),
          repo: text(range.repo),
          // Each OSV event object holds exactly one of these keys.
          events: list(range.events).flatMap((event) =>
            Object.entries(event).map(
              ([kind, value]) => rangeEventLabel(kind, value),
            ),
          ),
        })),
      };
    });
  });

// OSV stores only the vector; the score is computed from it.
function describeSeverity(entry: AnyRecord) {
  const score = text(entry.score);
  const calculated = score.startsWith("CVSS:") || text(entry.type) === "CVSS_V2" ? cvssScore(score) : undefined;

  return { label: severityTypeLabel(text(entry.type), score), score, calculated };
}

const detailsHtml =
  computed(() => markdownToHtml(text(record.value.details)));
</script>


<template>
  <section>
    <header class="mb-3">
      <h2 class="h4">
        Preview
      </h2>

      <p class="text-secondary">
        A read-only rendering of the
        record as currently edited.
      </p>
    </header>

    <MetadataPreview
      :primary-identifier="
        text(record.id) || 'Unassigned identifier'
      "
      :secondary-identifier="
        text(record.schema_version)
          ? `OSV ${text(record.schema_version)}`
          : undefined
      "
      :state="record.withdrawn ? 'Withdrawn' : undefined"
      :dates="dates"
    />

    <div
      v-if="text(record.summary) || text(record.details)"
      class="card mb-4"
    >
      <div class="card-body">
        <h3
          v-if="text(record.summary)"
          class="h5"
        >
          {{ text(record.summary) }}
        </h3>

        <!-- OSV's details are Markdown; sanitized in markdownToHtml. -->
        <div
          v-if="text(record.details)"
          class="markdown-text"
          v-html="detailsHtml"
        />
      </div>
    </div>

    <div
      v-if="
        aliases.length
          || related.length
          || upstream.length
          || severity.length
      "
      class="card mb-4"
    >
      <div class="card-body">
        <dl class="row mb-0 small">
          <template
            v-for="[label, values] in ([
              ['Aliases', aliases],
              ['Related', related],
              ['Upstream', upstream],
            ] as const)"
            :key="label"
          >
            <template v-if="values.length">
              <dt class="col-sm-3 text-secondary">
                {{ label }}
              </dt>

              <dd class="col-sm-9">
                <span
                  v-for="value in values"
                  :key="value"
                  class="badge bg-body-tertiary text-body border me-1"
                >
                  {{ value }}
                </span>
              </dd>
            </template>
          </template>

          <template v-if="severity.length">
            <dt class="col-sm-3 text-secondary">
              Severity
            </dt>

            <dd class="col-sm-9">
              <div
                v-for="(entry, index) in severity"
                :key="index"
              >
                <span class="badge text-bg-secondary me-2">{{ describeSeverity(entry).label }}</span>
                <span
                  v-if="describeSeverity(entry).calculated"
                  :class="['badge me-2', severityClass(describeSeverity(entry).calculated!.severity)]"
                >{{ describeSeverity(entry).calculated!.score.toFixed(1) }}{{
                  describeSeverity(entry).calculated!.severity ? ` ${describeSeverity(entry).calculated!.severity}` : ""
                }}</span>
                <code>{{ describeSeverity(entry).score }}</code>
              </div>
            </dd>
          </template>
        </dl>
      </div>
    </div>

    <div
      v-if="affected.length"
      class="card mb-4"
    >
      <div class="card-body">
        <h3 class="h6 text-secondary text-uppercase">
          Affected packages
        </h3>

        <div
          v-for="(entry, index) in affected"
          :key="index"
          class="border-top pt-2 mt-2"
        >
          <div class="d-flex flex-wrap align-items-center gap-2">
            <span
              v-if="entry.ecosystem"
              class="badge text-bg-secondary"
            >
              {{ entry.ecosystem }}
            </span>

            <strong>{{ entry.name || "Unnamed package" }}</strong>

            <code
              v-if="entry.purl"
              class="small"
            >
              {{ entry.purl }}
            </code>
          </div>

          <ul class="small mb-1 mt-1">
            <li
              v-for="(range, rangeIndex) in entry.ranges"
              :key="rangeIndex"
            >
              <template v-if="range.type === 'GIT'">
                <span class="text-secondary">Git commits</span><span v-if="range.repo"> ({{ range.repo }})</span>:
              </template>
              {{ range.events.join(", ") || "no events" }}
            </li>

            <li v-if="entry.versions.length">
              <span class="text-secondary">Versions</span>:
              {{ entry.versions.join(", ") }}
            </li>

            <li
              v-for="(entrySeverity, severityIndex) in entry.severity"
              :key="`s${severityIndex}`"
            >
              <span class="text-secondary">{{ describeSeverity(entrySeverity).label }}: </span>
              <span
                v-if="describeSeverity(entrySeverity).calculated"
                :class="['badge me-1', severityClass(describeSeverity(entrySeverity).calculated!.severity)]"
              >{{ describeSeverity(entrySeverity).calculated!.score.toFixed(1) }}{{
                describeSeverity(entrySeverity).calculated!.severity ? ` ${describeSeverity(entrySeverity).calculated!.severity}` : ""
              }}</span>
              <code>{{ describeSeverity(entrySeverity).score }}</code>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div
      v-if="references.length"
      class="card mb-4"
    >
      <div class="card-body">
        <h3 class="h6 text-secondary text-uppercase">
          References
        </h3>

        <ul class="small mb-0">
          <li
            v-for="(reference, index) in references"
            :key="index"
          >
            <span
              v-if="text(reference.type)"
              class="badge bg-body-tertiary text-body border me-1"
            >
              {{ text(reference.type) }}
            </span>

            <a
              :href="safeUrl(reference.url)"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ text(reference.url) }}
            </a>
          </li>
        </ul>
      </div>
    </div>

    <div
      v-if="credits.length"
      class="card mb-4"
    >
      <div class="card-body">
        <h3 class="h6 text-secondary text-uppercase">
          Credits
        </h3>

        <ul class="small mb-0">
          <li
            v-for="(credit, index) in credits"
            :key="index"
          >
            {{ text(credit.name) }}
            <span
              v-if="text(credit.type)"
              class="text-secondary"
            >
              ({{ text(credit.type).toLowerCase().replace(/_/g, " ") }})
            </span>
          </li>
        </ul>
      </div>
    </div>

    <div
      v-if="databaseSpecific.length"
      class="card mb-4"
    >
      <div class="card-body">
        <h3 class="h6 text-secondary text-uppercase">
          Database specific
        </h3>

        <dl class="row mb-0 small">
          <template
            v-for="[key, value] in databaseSpecific"
            :key="key"
          >
            <dt class="col-sm-3 text-secondary">
              {{ keyLabel(key) }}
            </dt>

            <dd class="col-sm-9">
              <SchemaValuePreview :value="value" />
            </dd>
          </template>
        </dl>
      </div>
    </div>

    <GcveEntriesPreview :record="record" />
  </section>
</template>
