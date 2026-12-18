import {
  computed,
  toRaw,
  watch,
} from "vue";

import type {
  Ref,
} from "vue";

import {
  RecordValidationError,
} from "../contracts";

import type {
  EditorDocument,
  EditorRepository,
  LifecycleTransition,
} from "../contracts";

import type {
  EditorState,
} from "./state";

import {
  normalizeError,
} from "./errors";

// The host gets a plain copy, not the editor's reactive record (see plainCopy).
import { createEmptyRecord, plainCopy, withGenerator } from "./record";

import {
  DEFAULT_PROFILE_ID,
} from "../profiles";

interface EditorControllerOptions {
  state: EditorState;

  repository: Readonly<Ref<EditorRepository | undefined>>;
  mode: Readonly<Ref<"create" | "edit">>;
  recordId: Readonly<Ref<string | undefined>>;
  profile: Readonly<Ref<string>>;
  // A new record's starting content, instead of an empty one.
  initialRecord?: Readonly<Ref<EditorDocument | undefined>>;

  onReady(): void;
  onLoaded(identifier: string): void;
  onDeleted(identifier: string): void;
  onError(error: Error): void;
  onDirtyChange(dirty: boolean): void;
}

function saveNotice(
  wasDraft: boolean,
  isDraft: boolean,
): string {
  if (wasDraft && !isDraft) return "Record published.";
  if (!wasDraft && isDraft) return "Record reverted to draft.";

  return isDraft ? "Draft saved." : "Record saved.";
}


export function useEditorController(
  options: EditorControllerOptions,
) {
  const {
    state,
    repository,
    mode,
    recordId,
    profile,
  } = options;

  const activeProfile = computed(
    () =>
      state.profiles.value.get(
        state.profile.value ??
          profile.value ??
          DEFAULT_PROFILE_ID,
      ),
  );

  const isRejected = computed(() => {
    if (!state.record.value) {
      return false;
    }

    return (
      activeProfile.value.rejection?.isRejected(
        state.record.value,
      ) ?? false
    );
  });

  const canDelete = computed(
    () => Boolean(repository.value?.deleteRecord),
  );

  function unknownProfile(profileId: string): Error {
    return new Error(
      `Unknown record profile: ${profileId}. It is neither built in nor one of the host's profiles.`,
    );
  }

  function reportLoadError(error: Error): void {
    state.loadError.value = error;
    options.onError(error);
  }

  async function load(): Promise<void> {
    const identifier = mode.value === "create"
      ? state.identifier.value
      : recordId.value;

    if (mode.value === "create" && !identifier) {
      state.clear();

      if (!state.profiles.value.has(profile.value)) {
        reportLoadError(unknownProfile(profile.value));
        return;
      }

      const empty = createEmptyRecord(state.profiles.value.get(profile.value));
      const initial = options.initialRecord?.value;

      state.replaceRecord(
        initial ? { ...empty, record: initial } : empty,
      );

      options.onReady();
      return;
    }

    if (!identifier) {
      const error = new Error(
        "Edit mode requires a record identifier.",
      );

      state.loadError.value = error;
      options.onError(error);

      return;
    }

    // Hosts that bind properties after inserting the element (frameworks)
    // set the repository a moment later: wait for it (see the watch below).
    if (!repository.value) {
      return;
    }

    state.loading.value = true;
    state.loadError.value = null;

    try {
      const loaded =
        await repository.value.loadRecord(
          identifier,
        );

      // Not opened in another profile's form, or saved in another format.
      if (!state.profiles.value.has(loaded.profile)) {
        reportLoadError(unknownProfile(loaded.profile));
        return;
      }

      state.replaceRecord(loaded);

      options.onLoaded(
        loaded.identifier,
      );

      options.onReady();
    } catch (error) {
      const normalized = normalizeError(
        error,
        "Unable to load vulnerability record.",
      );

      state.loadError.value = normalized;
      options.onError(normalized);
    } finally {
      state.loading.value = false;
    }
  }

  async function validate(): Promise<void> {
    if (
      !repository.value ||
      !state.record.value
    ) {
      return;
    }

    state.saving.value = true;
    state.saveError.value = null;
    state.validationSucceeded.value = false;

    try {
      const result =
        await repository.value.validateRecord(
          plainCopy(state.record.value),
          state.profile.value ??
            DEFAULT_PROFILE_ID,
        );

      state.validationErrors.value =
        result.errors;

      state.validationSucceeded.value =
        result.errors.length === 0;
    } catch (error) {
      const normalized = normalizeError(
        error,
        "Unable to validate the record.",
      );

      state.saveError.value = normalized;
      options.onError(normalized);
    } finally {
      state.saving.value = false;
    }
  }

  async function save(
    isDraft = state.isDraft.value,
    saveOptions: {
      silent?: boolean;
      notice?: string;
      // Saved instead of the editor's document; it only replaces the
      // editor's one if the save succeeds (see runTransition).
      document?: EditorDocument;
    } = {},
  ): Promise<string | null> {
    const document = saveOptions.document ?? state.record.value;

    if (
      !repository.value ||
      !document
    ) {
      return null;
    }

    state.saving.value = true;
    state.saveError.value = null;

    const wasDraft = state.isDraft.value;

    const currentProfile =
      state.profile.value ??
      DEFAULT_PROFILE_ID;

    // A transition's document (saveOptions.document) is a change too.
    const record = plainCopy(
      !state.identifier.value || state.dirty.value || saveOptions.document
        ? withGenerator(document)
        : document,
    );

    try {
      const saved =
        state.identifier.value
          ? await repository.value.updateRecord(
              state.identifier.value,
              record,
              currentProfile,
              isDraft,
            )
          : await repository.value.createRecord(
              record,
              currentProfile,
              isDraft,
            );

      state.replaceRecord(saved);
      state.validationErrors.value = [];

      if (!saveOptions.silent) {
        state.notice.value = saveOptions.notice ?? saveNotice(wasDraft, saved.isDraft);

        options.onLoaded(
          saved.identifier,
        );
      }

      return saved.identifier;
    } catch (error) {
      if (
        error instanceof
        RecordValidationError
      ) {
        state.validationErrors.value =
          error.errors;

        return null;
      }

      const normalized = normalizeError(
        error,
        "Unable to save the record.",
      );

      state.saveError.value = normalized;
      options.onError(normalized);

      return null;
    } finally {
      state.saving.value = false;
    }
  }

  async function remove(): Promise<void> {
    const currentRepository =
      repository.value;

    const identifier =
      state.identifier.value;

    if (
      !currentRepository?.deleteRecord ||
      !identifier
    ) {
      return;
    }

    state.saving.value = true;
    state.saveError.value = null;

    try {
      await currentRepository.deleteRecord(
        identifier,
      );

      state.clear();

      options.onDeleted(identifier);
    } catch (error) {
      const normalized = normalizeError(
        error,
        "Unable to delete the record.",
      );

      state.saveError.value = normalized;
      options.onError(normalized);
    } finally {
      state.saving.value = false;
    }
  }

  /**
   * A lifecycle step: save a copy of the document changed by the
   * transition's apply() (if any), with its target draft state. The
   * editor's document stays untouched until the save succeeds.
   */
  // A step's document must pass full validation even while the record
  // stays a draft (LifecycleTransition.validate); warnings don't count.
  async function passesValidation(
    document: EditorDocument,
  ): Promise<boolean> {
    if (!repository.value) {
      return false;
    }

    state.saving.value = true;
    state.saveError.value = null;

    try {
      const result = await repository.value.validateRecord(
        plainCopy(document),
        state.profile.value ?? DEFAULT_PROFILE_ID,
      );

      state.validationErrors.value = result.errors;

      return !result.errors.some((error) => error.severity !== "warning");
    } catch (error) {
      const normalized = normalizeError(
        error,
        "Unable to validate the record.",
      );

      state.saveError.value = normalized;
      options.onError(normalized);

      return false;
    } finally {
      state.saving.value = false;
    }
  }

  async function runTransition(
    transition: LifecycleTransition,
    input?: unknown,
  ): Promise<void> {
    if (!state.record.value) {
      return;
    }

    const document = transition.apply?.(
      structuredClone(toRaw(state.record.value)),
      input,
      new Date().toISOString(),
    );

    if (transition.validate && !(await passesValidation(document ?? state.record.value))) {
      return;
    }

    const isDraft = transition.targetIsDraft ?? state.isDraft.value;

    // A profile step leaves a draft unpublished: say so, as its notice
    // could read like the record was published.
    const notice = transition.notice && transition.targetIsDraft === undefined && isDraft
      ? `${transition.notice} It stays unpublished until you publish it.`
      : transition.notice;

    await save(isDraft, {
      document,
      notice,
    });
  }

  // The first repository loads the record a missing one held up (not in
  // create mode, whose empty record never waited and may be edited already).
  watch(
    repository,
    async (current, previous) => {
      if (current && !previous && !state.record.value) {
        await load();
      }
    },
  );

  watch(
    recordId,
    async (
      current,
      previous,
    ) => {
      if (current !== previous) {
        await load();
      }
    },
  );

  if (options.initialRecord) {
    watch(
      options.initialRecord,
      async () => {
        if (mode.value === "create") {
          state.clear();
          await load();
        }
      },
    );
  }

  // The host's profiles arrived (or changed) after a load failed, e.g.
  // on a profile only they define: try again. Not otherwise, so a host
  // passing a new but equal array doesn't throw away an open record.
  watch(
    state.profiles,
    async (profiles) => {
      const open = state.profile.value;

      // The host took away the open record's profile: nothing can show
      // it now. The identifier stays, so a saved record reloads once the
      // profile is back.
      if (state.record.value && open && !profiles.has(open)) {
        state.record.value = null;
        reportLoadError(unknownProfile(open));
        return;
      }

      if (state.loadError.value && !state.record.value) {
        await load();
      }
    },
  );

  // A host sets `profile` after the editor started (always so for its own
  // profiles, which only a property can pass): a new, unsaved record
  // starts over in that profile. A saved one keeps its own.
  watch(
    profile,
    async (current, previous) => {
      if (
        current !== previous &&
        mode.value === "create" &&
        !state.identifier.value
      ) {
        state.clear();
        await load();
      }
    },
  );

  watch(
    state.dirty,
    (dirty) => {
      if (dirty) {
        state.validationSucceeded.value = false;
      }

      options.onDirtyChange(dirty);
    },
  );

  return {
    isRejected,
    canDelete,

    load,
    validate,
    save,
    remove,
    runTransition,
  };
}
