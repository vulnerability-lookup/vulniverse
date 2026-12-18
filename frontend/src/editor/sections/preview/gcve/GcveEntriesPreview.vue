<script setup lang="ts">
/*
 * A record's GCVE-BCP-05 entries (every x_gcve list in it, wherever it
 * is), as GCVE and OSV records preview them. Exported for a host
 * profile's own preview: h(GcveEntriesPreview, { record }). Shows
 * nothing when the record has none.
 */
import {
  computed,
} from "vue";

import {
  findXGcveOccurrences,
} from "../../../gcve";

import GcvePreview from
  "./GcvePreview.vue";

const props = defineProps<{
  record: unknown;
}>();

const occurrences = computed(
  () => findXGcveOccurrences(props.record),
);
</script>

<template>
  <GcvePreview :occurrences="occurrences" />
</template>
