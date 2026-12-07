import type {
  EditorContext,
} from "../contracts";

import {
  BUILTIN_PROFILE_REGISTRY,
} from "../profiles";

import type {
  ProfileRegistry,
} from "../profiles";

// Actions only get the public EditorContext; the editor links each one it
// makes to its profile registry, so the download finds a host's preview.
const registries = new WeakMap<EditorContext, ProfileRegistry>();

export function linkProfiles(
  context: EditorContext,
  profiles: ProfileRegistry,
): EditorContext {
  registries.set(context, profiles);
  return context;
}

/** The registry of the editor that made `context`; else the built-in one. */
export function profilesOf(
  context: EditorContext,
): ProfileRegistry {
  return registries.get(context) ?? BUILTIN_PROFILE_REGISTRY;
}
