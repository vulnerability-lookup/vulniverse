<script setup lang="ts">
import {
  RouterView,
} from "vue-router";

import AppHeader from "@/components/AppHeader.vue";
import { useAuthStore } from "@/stores/auth";

const isGithubPages =
  import.meta.env.MODE === "github-pages";

const auth = useAuthStore();

function retry(): void {
  window.location.reload();
}
</script>

<template>
  <AppHeader v-if="!isGithubPages" />
  <!-- A new record page starts over when its query (a Patch2Vuln
       candidate) changes; other pages keep their instance. -->
  <main
    v-if="auth.loadError && !auth.isAuthenticated"
    class="container py-5"
  >
    <div
      class="alert alert-danger"
      role="alert"
    >
      <h1 class="h4">
        The server isn't responding properly
      </h1>
      <p>
        Vulniverse couldn't load your session: {{ auth.loadError.message }}
      </p>
      <p class="mb-3">
        This is a problem on the server, not with your account. If it
        persists, check the backend's log.
      </p>
      <button
        type="button"
        class="btn btn-outline-danger"
        @click="retry"
      >
        Try again
      </button>
    </div>
  </main>

  <RouterView
    v-else
    v-slot="{ Component, route }"
  >
    <component
      :is="Component"
      :key="route.name === 'editor-new' ? route.fullPath : route.name"
    />
  </RouterView>
</template>
