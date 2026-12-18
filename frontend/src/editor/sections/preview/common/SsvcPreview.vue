<script setup lang="ts">
import type { SsvcDecisions } from "./ssvc";

// The decision points of an SSVC assessment as badges, after its role.
defineProps<{
  decisions: SsvcDecisions;
}>();
</script>

<template>
  <span class="d-inline-flex flex-wrap align-items-center gap-1">
    <span
      v-if="decisions.role"
      class="text-secondary me-1"
    >{{ decisions.role }}</span>
    <span
      v-for="point in decisions.points"
      :key="point.text"
      :class="['badge fw-normal', point.tone]"
    >{{ point.text }}</span>
  </span>
</template>
