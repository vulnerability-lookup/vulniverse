import {
  computed,
} from "vue";

import {
  ICONS,
} from "../icons";

import type {
  Component,
  Ref,
} from "vue";

import type {
  EditorAction,
  EditorContext,
  EditorPanel,
  EditorRepository,
} from "../contracts";

import type {
  EditorState,
} from "./state";

import {
  normalizeError,
} from "./errors";

import {
  resolveLifecycleTransitions,
} from "./lifecycle";

import {
  GenericPreviewSection,
  JsonSection,
  RecordTreeSection,
  SchemaFormSection,
} from "../sections";

import {
  DEFAULT_PROFILE_ID,
} from "../profiles";

import {
  linkProfiles,
} from "./context-profiles";

interface EditorExtensionsOptions {
  state: EditorState;

  activeSection: Ref<string>;

  panels: Readonly<Ref<EditorPanel[]>>;
  actions: Readonly<Ref<EditorAction[]>>;

  repository: Readonly<Ref<EditorRepository | undefined>>;

  isRejected: Readonly<Ref<boolean>>;

  // Offered to actions as EditorContext.startTutorial.
  startTutorial(): void;

  onError(error: Error): void;
}

export const BUILTIN_NAVIGATION_ITEMS = [
  {
    id: "editor",
    icon: ICONS.editor,
    label: "Editor",
  },
  {
    id: "tree",
    icon: ICONS.tree,
    label: "Tree",
  },
  {
    id: "preview",
    icon: ICONS.preview,
    label: "Preview",
  },
  {
    id: "json",
    icon: ICONS.json,
    label: "Advanced JSON",
  },
];


const BUILTIN_SECTION_COMPONENTS:
  Record<string, Component> = {
    json: JsonSection,
    editor: SchemaFormSection,
    tree: RecordTreeSection,
  };


export function useEditorExtensions(
  options: EditorExtensionsOptions,
) {
  const {
    state,
    activeSection,
    panels,
    actions,
    repository,
    isRejected,
    startTutorial,
  } = options;

  const activeProfile =
    computed(() =>
      state.profiles.value.get(
        state.profile.value ?? DEFAULT_PROFILE_ID,
      ),
    );

  const context =
    computed<EditorContext>(() => linkProfiles({
      identifier:
        state.identifier.value,

      profile:
        state.profile.value ??
        DEFAULT_PROFILE_ID,

      record:
        state.record.value ??
        {},

      isDraft:
        state.isDraft.value,

      ...(state.record.value ? { startTutorial } : {}),
    }, state.profiles.value));

  const visiblePanels =
    computed(() =>
      panels.value.filter(
        (panel) =>
          panel.isVisible?.(
            context.value,
          ) ?? true,
      ),
    );

  const panelNavigationItems =
    computed(() =>
      visiblePanels.value.map(
        (panel) => ({
          id: panel.id,
          label: panel.label,
          icon: panel.icon ?? ICONS.panel,
        }),
      ),
    );

    const sectionComponents =
    computed<
      Record<string, Component>
    >(() => {
      const profile = activeProfile.value;

      const editorComponent =
        isRejected.value && profile.rejection?.editorComponent
          ? profile.rejection.editorComponent
          : SchemaFormSection;

      const previewComponent =
        profile.previewComponent ?? GenericPreviewSection;

      return {
        ...BUILTIN_SECTION_COMPONENTS,

        editor: editorComponent,
        preview: previewComponent,

        ...Object.fromEntries(
          visiblePanels.value.map(
            (panel) => [
              panel.id,
              panel.component,
            ],
          ),
        ),
      };
    });

  const currentSection =
    computed(() =>
      sectionComponents.value[
        activeSection.value
      ] ??
      SchemaFormSection,
    );

  const sectionProps =
    computed(() => {
      const isPanel =
        visiblePanels.value.some(
          (panel) =>
            panel.id ===
            activeSection.value,
        );

      return isPanel
        ? {
            context:
              context.value,
          }
        : {};
    });

  const visibleActions =
    computed(() =>
      actions.value
        .filter(
          (action) =>
            action.isVisible?.(
              context.value,
            ) ?? true,
        )
        .map(
          (action) => ({
            id: action.id,
            label: action.label,
            icon: action.icon,
            options: action.options,

            enabled:
              action.isEnabled?.(
                context.value,
              ) ?? true,
          }),
        ),
    );

  // The active profile, or undefined while it's unknown: that is
  // reported through the error event, not thrown here.
  const knownProfile =
    computed(() =>
      state.profiles.value.has(state.profile.value ?? DEFAULT_PROFILE_ID)
        ? activeProfile.value
        : undefined,
    );

  const visibleLifecycleTransitions =
    computed(() =>
      resolveLifecycleTransitions(
        repository.value?.lifecycleTransitions,
        knownProfile.value?.lifecycleTransitions,
        knownProfile.value?.replacesDefaultTransitions,
      ).filter(
        (transition) =>
          transition.isVisible?.(
            context.value,
          ) ?? true,
      ),
    );

  async function runAction(
    actionId: string,
    option?: string,
  ): Promise<void> {
    const action =
      actions.value.find(
        (candidate) =>
          candidate.id === actionId,
      );

    if (
      !action ||
      !state.record.value
    ) {
      return;
    }

    state.saving.value = true;
    state.saveError.value = null;

    try {
      await action.run(
        context.value,
        option,
      );
    } catch (error) {
      const normalized =
        normalizeError(
          error,
          `Unable to run "${action.label}".`,
        );

      state.saveError.value =
        normalized;

      options.onError(
        normalized,
      );
    } finally {
      state.saving.value = false;
    }
  }

  return {
    context,

    visiblePanels,
    panelNavigationItems,

    currentSection,
    sectionProps,

    visibleActions,
    visibleLifecycleTransitions,
    knownProfile,

    runAction,
  };
}
