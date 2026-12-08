<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  provide,
  ref,
  shallowRef,
  toRef,
  watch,
} from "vue";

import type {
  Component,
} from "vue";

import type {
  EditorAction,
  EditorDocument,
  EditorPanel,
  EditorProfile,
  EditorRepository,
  LifecycleTransition,
  TransitionDialog,
} from "./contracts";

import {
  useEditorController,
} from "./core/controller";

import {
  editorRepositoryKey,
  editorSaveKey,
  editorStateKey,
} from "./core/context";

import {
  useEditorState,
} from "./core/state";

import EditorError from
  "./components/EditorError.vue";

import { displayIdentifier } from "./identifier";

import EditorHeader from
  "./components/EditorHeader.vue";

import EditorNavigation from
  "./components/EditorNavigation.vue";

import EditorNotifications from
  "./components/EditorNotifications.vue";

import {
  useEditorTheme,
} from "./core/theme";

import type {
  ThemePreference,
} from "./core/theme";

import EditorTutorial from
  "./tutorial/EditorTutorial.vue";

import {
  TUTORIAL_STEPS,
} from "./tutorial/steps";

import {
  BUILTIN_NAVIGATION_ITEMS,
  useEditorExtensions,
} from "./core/extensions";

import {
  BUILTIN_PROFILE_REGISTRY,
  createProfileRegistry,
  DEFAULT_PROFILE_ID,
} from "./profiles";

import {
  fromHostProfile,
} from "./profiles/host";

const props = withDefaults(
  defineProps<{
    repository?: EditorRepository;
    mode?: "create" | "edit";
    recordId?: string;
    profile?: string;
    // Create mode: the new record's content, e.g. a generated draft.
    initialRecord?: EditorDocument;
    actions?: EditorAction[];
    panels?: EditorPanel[];
    // Record formats of the host's own, next to the built-in ones.
    profiles?: EditorProfile[];
    // "auto" follows the page's data-bs-theme, else the system setting.
    theme?: ThemePreference;
  }>(),
  {
    mode: "create",
    profile: DEFAULT_PROFILE_ID,
    actions: () => [],
    panels: () => [],
    profiles: () => [],
    theme: "auto",
  },
);

const emit = defineEmits<{
  ready: [];
  loaded: [
    identifier: string,
  ];
  deleted: [
    identifier: string,
  ];
  error: [
    error: Error,
  ];
  dirtyChange: [
    dirty: boolean,
  ];
}>();

// A malformed host profile or a clashing id is reported as an error;
// the editor then offers only the built-in profiles.
const profileRegistry = computed(() => {
  try {
    return createProfileRegistry(props.profiles.map(fromHostProfile));
  } catch (error) {
    emit("error", error instanceof Error ? error : new Error(String(error)));
    return BUILTIN_PROFILE_REGISTRY;
  }
});

const state = useEditorState(profileRegistry);

const repositoryRef =
  toRef(props, "repository");

provide(
  editorStateKey,
  state,
);

provide(
  editorRepositoryKey,
  repositoryRef,
);

const controller =
  useEditorController({
    state,

    repository:
      repositoryRef,

    mode:
      toRef(props, "mode"),

    recordId:
      toRef(props, "recordId"),

    profile:
      toRef(props, "profile"),

    initialRecord:
      toRef(props, "initialRecord"),

    onReady() {
      emit("ready");
    },

    onLoaded(identifier) {
      emit(
        "loaded",
        identifier,
      );
    },

    onDeleted(identifier) {
      emit(
        "deleted",
        identifier,
      );
    },

    onError(error) {
      emit(
        "error",
        error,
      );
    },

    onDirtyChange(dirty) {
      emit(
        "dirtyChange",
        dirty,
      );
    },
  });

provide(
  editorSaveKey,
  (options) =>
    controller.save(
      undefined,
      options,
    ),
);

const activeSection = ref("editor");

// The sidebar shows only its icons; the user's choice is remembered in
// this browser. Without one, narrow screens (where the sidebar sits
// above the content) start collapsed, to a single row of icons.
const SIDEBAR_KEY = "vulniverse-sidebar-collapsed";

function storedCollapsed(): boolean {
  let stored: string | null = null;

  try {
    stored = localStorage.getItem(SIDEBAR_KEY);
  } catch {
    // Storage blocked (private mode, policy): the default below.
  }

  if (stored === "true" || stored === "false") return stored === "true";

  return window.matchMedia?.("(max-width: 768px)").matches ?? false;
}

const sidebarCollapsed = ref(storedCollapsed());

watch(sidebarCollapsed, (collapsed) => {
  try {
    localStorage.setItem(SIDEBAR_KEY, String(collapsed));
  } catch {
    // Not remembered then; it still holds for this visit.
  }
});

// Showing a field (record tree, validation error) happens in the Editor.
watch(
  () => state.reveal.value,
  (request) => {
    if (request) {
      activeSection.value = "editor";
    }
  },
);

const extensions =
  useEditorExtensions({
    state,

    activeSection,

    panels:
      toRef(props, "panels"),

    actions:
      toRef(props, "actions"),

    repository:
      repositoryRef,

    isRejected:
      controller.isRejected,

    startTutorial,

    onError(error) {
      emit(
        "error",
        error,
      );
    },
  });

const {
  visibleActions,
  visibleLifecycleTransitions,
  panelNavigationItems,
  currentSection,
  sectionProps,
  runAction,
} = extensions;


async function handleDelete(): Promise<void> {
  const identifier = state.identifier.value;

  if (
    !identifier ||
    !controller.canDelete.value
  ) {
    return;
  }

  const confirmed = window.confirm(
    `Delete ${displayIdentifier(state.vulnerabilityId.value, true)}? This cannot be undone.`,
  );

  if (!confirmed) {
    return;
  }

  await controller.remove();
}

// A profile may warn before changed content is saved (CSAF: a released
// version must not change). Lifecycle steps don't pass through here.
async function handleSave(): Promise<void> {
  const warning = state.dirty.value
    ? extensions.knownProfile.value?.saveWarning?.(extensions.context.value)
    : null;

  if (warning && !window.confirm(`${warning}\n\nSave anyway?`)) {
    return;
  }

  await controller.save();
}

// The open transition's dialog, mounted only while it asks for input.
const transitionDialog = shallowRef<Component | null>(null);
const transitionDialogRef = ref<TransitionDialog | null>(null);

const rootRef = ref<HTMLElement | null>(null);
const currentTheme = useEditorTheme(toRef(props, "theme"), rootRef);

const tutorialRef =
  ref<
    InstanceType<typeof EditorTutorial> | null
  >(null);

// The tutorial switches sections as it goes; afterwards the user is back
// where they started it.
let sectionBeforeTutorial = "editor";

function startTutorial(): void {
  sectionBeforeTutorial = activeSection.value;
  tutorialRef.value?.start();
}

async function handleTransition(
  transition: LifecycleTransition,
): Promise<void> {
  let input: unknown;

  if (transition.dialog) {
    transitionDialog.value = transition.dialog;
    await nextTick();

    try {
      input = await transitionDialogRef.value?.open(extensions.context.value);
    } finally {
      transitionDialog.value = null;
    }

    // Cancelled: nothing changes.
    if (input === null || input === undefined) {
      return;
    }
  }

  await controller.runTransition(transition, input);
}

onMounted(controller.load);
</script>

<template>
  <div
    ref="rootRef"
    class="vulniverse-editor"
    :data-bs-theme="currentTheme"
  >
    <EditorHeader
      :identifier="state.identifier.value"
      :dark="currentTheme === 'dark'"
      :vulnerability-id="state.vulnerabilityId.value"
      :profile="state.profile.value"
      :is-draft="state.isDraft.value"
      :is-rejected="controller.isRejected.value"
      :dirty="state.dirty.value"
      :loading="state.loading.value || state.saving.value"
      :load-failed="Boolean(state.loadError.value)"
      :actions="visibleActions"
      :lifecycle-transitions="visibleLifecycleTransitions"
      :can-delete="controller.canDelete.value"
      @reload="controller.load"
      @validate="controller.validate"
      @save="handleSave"
      @transition="handleTransition"
      @delete="handleDelete"
      @run-action="runAction"
    />

    <component
      :is="transitionDialog"
      v-if="transitionDialog"
      ref="transitionDialogRef"
    />

    <div
      v-if="state.loading.value"
      class="editor-status text-center text-secondary p-5"
    >
      Loading vulnerability record…
    </div>

    <EditorError
      v-else-if="state.loadError.value"
      :error="state.loadError.value"
      @retry="controller.load"
    />

    <div
      v-else-if="state.record.value"
      class="editor-layout"
      :class="{ 'is-sidebar-collapsed': sidebarCollapsed }"
    >
      <EditorNavigation
        v-model="activeSection"
        v-model:collapsed="sidebarCollapsed"
        :items="BUILTIN_NAVIGATION_ITEMS"
        :panel-items="panelNavigationItems"
      />

      <main class="editor-content">
        <component
          :is="currentSection"
          v-bind="sectionProps"
        />
      </main>

      <EditorNotifications />

      <EditorTutorial
        ref="tutorialRef"
        :steps="TUTORIAL_STEPS"
        @section="(id) => activeSection = id"
        @end="activeSection = sectionBeforeTutorial"
      />
    </div>

    <div
      v-else
      class="editor-status text-center text-secondary p-5"
    >
      {{ props.repository ? "No vulnerability record is loaded." : "Waiting for a repository…" }}
    </div>
  </div>
</template>
