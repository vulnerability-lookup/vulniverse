<script setup lang="ts">
import { computed, ref } from "vue";

import UnsavedChanges from "./UnsavedChanges.vue";

// Header-sized, light lettering for the dark theme; both made by
// scripts/make_dark_logo.py (the web component embeds its images).
import vulniverseLogo from "../../assets/vulniverse-logo-header.webp";
import vulniverseLogoDark from "../../assets/vulniverse-logo-header-dark.webp";

import { displayIdentifier } from "../identifier";

import type { LifecycleTransition } from "../contracts";

const props = defineProps<{
  // The editor's theme is dark: the logo with light lettering.
  dark: boolean;
  canDelete: boolean;
  identifier: string | null;
  vulnerabilityId: string | null;
  profile: string | null;
  isDraft: boolean;
  isRejected: boolean;
  dirty: boolean;
  loading: boolean;
  // The record couldn't be loaded: there's nothing to act on.
  loadFailed: boolean;
  actions: Array<{
    id: string;
    label: string;
    icon?: string;
    options?: { id: string; label: string }[];
    enabled: boolean;
  }>;
  lifecycleTransitions: LifecycleTransition[];
}>();

// Steps that set isDraft (Publish, Revert to draft, a host's own) only
// change where the record stands here; the others (Reject, Release…)
// change the record itself. A divider keeps the two apart.
const transitionGroups = computed(() => [
  props.lifecycleTransitions.filter((transition) => transition.targetIsDraft !== undefined),
  props.lifecycleTransitions.filter((transition) => transition.targetIsDraft === undefined),
].filter((group) => group.length > 0));

const emit = defineEmits<{
  reload: [];
  validate: [];
  save: [];
  transition: [
    transition: LifecycleTransition,
  ];
  delete: [];
  runAction: [
    id: string,
    option?: string,
  ];
}>();

// The action whose options menu is open, if any.
const openMenu = ref<string | null>(null);

function pick(actionId: string, option: string): void {
  openMenu.value = null;
  emit("runAction", actionId, option);
}

// Focus leaving the menu (Tab away, click elsewhere) closes it.
function closeOnLeave(event: FocusEvent): void {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
    openMenu.value = null;
  }
}

const TONE_CLASSES = {
  success: "btn btn-sm btn-success",
  warning: "btn btn-sm btn-outline-warning",
  danger: "btn btn-sm btn-outline-danger",
};

function transitionButtonClass(
  transition: LifecycleTransition,
): string {
  return transition.tone
    ? TONE_CLASSES[transition.tone]
    : "btn btn-sm btn-outline-primary";
}
</script>

<template>
  <header class="editor-header">
    <div class="editor-header-grid">
      <div class="editor-header-logo-slot">
        <img
          :src="dark ? vulniverseLogoDark : vulniverseLogo"
          alt="Vulniverse"
          class="editor-header-logo"
        >
      </div>

      <div
        class="editor-header-main
               d-flex flex-column flex-lg-row
               align-items-lg-center
               justify-content-between gap-3"
      >
        <div>
          <h1 class="h5 mb-1">
            {{ loadFailed ? "Record unavailable" : displayIdentifier(vulnerabilityId, Boolean(identifier)) }}
          </h1>

          <div
            class="d-flex flex-wrap
                   align-items-center gap-2"
          >
            <span
              v-if="profile"
              class="badge text-bg-secondary"
            >
              {{ profile }}
            </span>

            <span
              v-if="isDraft"
              class="badge text-bg-warning"
            >
              Draft
            </span>

            <span
              v-if="isRejected"
              class="badge text-bg-danger"
            >
              Rejected
            </span>

            <UnsavedChanges v-if="dirty" />
          </div>
        </div>

      <div
        v-if="!loadFailed"
        class="d-flex flex-wrap align-items-center gap-2"
        data-tutorial="actions"
      >
        <div
          class="btn-group"
          role="group"
          aria-label="Editor actions"
        >
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            :disabled="loading"
            title="Reload"
            @click="$emit('reload')"
          >
            <svg
              class="editor-header-icon"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            ><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" /><path d="M13.5 2.5v3h-3" /></svg>
            <span class="editor-header-label">Reload</span>
          </button>

          <button
            type="button"
            class="btn btn-sm btn-outline-primary"
            :disabled="loading"
            @click="$emit('validate')"
          >
            <svg
              class="editor-header-icon"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            ><polyline points="3 8 6.5 11.5 13 4.5" /></svg>
            Validate
          </button>
        </div>

        <div
          class="vr d-none d-md-block"
          aria-hidden="true"
        />

        <button
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="loading"
          @click="$emit('save')"
        >
          <svg
            class="editor-header-icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          ><path d="M2.5 2.5h8l3 3v8h-11z" /><path d="M5 2.5v3h4v-3M5 13.5v-4h6v4" /></svg>
          Save
        </button>

        <template
          v-for="(group, index) in transitionGroups"
          :key="index"
        >
          <div
            v-if="index > 0"
            class="vr d-none d-md-block"
            aria-hidden="true"
          />

          <button
            v-for="transition in group"
            :key="transition.id"
            type="button"
            :class="transitionButtonClass(transition)"
            :disabled="loading"
            :title="transition.label"
            @click="$emit('transition', transition)"
          >
            <svg
              v-if="transition.icon"
              class="editor-header-icon"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            ><path :d="transition.icon" /></svg>
            <span :class="{ 'editor-header-label': transition.icon }">{{ transition.label }}</span>
          </button>
        </template>

        <template v-if="actions.length">
          <div
            class="vr d-none d-md-block"
            aria-hidden="true"
          />

          <template
            v-for="action in actions"
            :key="action.id"
          >
            <div
              v-if="action.options?.length"
              class="dropdown"
              @focusout="closeOnLeave"
              @keydown.esc="openMenu = null"
            >
              <button
                type="button"
                class="btn btn-sm btn-outline-primary dropdown-toggle"
                :disabled="loading || !action.enabled"
                aria-haspopup="menu"
                :aria-expanded="openMenu === action.id"
                :title="action.label"
                @click="openMenu = openMenu === action.id ? null : action.id"
              >
                <svg
                  v-if="action.icon"
                  class="editor-header-icon"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                ><path :d="action.icon" /></svg>
                <span :class="{ 'editor-header-label': action.icon }">{{ action.label }}</span>
              </button>

              <ul
                :class="['dropdown-menu', 'dropdown-menu-end', { show: openMenu === action.id }]"
                role="menu"
              >
                <li
                  v-for="option in action.options"
                  :key="option.id"
                  role="none"
                >
                  <button
                    type="button"
                    class="dropdown-item"
                    role="menuitem"
                    @click="pick(action.id, option.id)"
                  >
                    {{ option.label }}
                  </button>
                </li>
              </ul>
            </div>

            <button
              v-else
              type="button"
              class="btn btn-sm btn-outline-primary"
              :disabled="loading || !action.enabled"
              :title="action.label"
              @click="$emit('runAction', action.id)"
            >
              <svg
                v-if="action.icon"
                class="editor-header-icon"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              ><path :d="action.icon" /></svg>
              <span :class="{ 'editor-header-label': action.icon }">{{ action.label }}</span>
            </button>
          </template>
        </template>

        <template v-if="identifier && canDelete">
          <div
            class="vr d-none d-md-block"
            aria-hidden="true"
          />

          <button
            type="button"
            class="btn btn-sm btn-outline-danger"
            :disabled="loading"
            title="Delete"
            @click="$emit('delete')"
          >
            <svg
              class="editor-header-icon"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            ><path d="M3 4h10M6 4V2.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V4M4.5 4l.5 9a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1l.5-9" /></svg>
            <span class="editor-header-label">Delete</span>
          </button>
        </template>
      </div>
    </div>
    </div>
  </header>
</template>
