import {
  cve52Profile,
} from "./cve-5.2.0";

import {
  gcveBcp05Profile,
} from "./gcve-bcp-05-1.7";

import {
  osv192Profile,
} from "./osv-1.9.2";

import {
  csaf21Profile,
} from "./csaf-2.1";

import type {
  EditorProfileDefinition,
} from "./types";


export const DEFAULT_PROFILE_ID =
  "gcve-bcp-05-1.7";


export const EDITOR_PROFILES:
  EditorProfileDefinition[] = [
  cve52Profile,
  gcveBcp05Profile,
  osv192Profile,
  csaf21Profile,
];


/** The profiles one editor can open: the built-in ones, plus any its host adds. */
export interface ProfileRegistry {
  readonly profiles: readonly EditorProfileDefinition[];

  has(
    profileId: string,
  ): boolean;

  get(
    profileId: string,
  ): EditorProfileDefinition;
}


export function createProfileRegistry(
  extra: readonly EditorProfileDefinition[] = [],
): ProfileRegistry {
  const map = new Map<string, EditorProfileDefinition>();

  for (const profile of [...EDITOR_PROFILES, ...extra]) {
    if (map.has(profile.id)) {
      throw new Error(
        `Duplicate editor profile: ${profile.id}`,
      );
    }

    map.set(profile.id, profile);
  }

  const profiles = [...map.values()];

  return {
    profiles,

    has(profileId) {
      return map.has(profileId);
    },

    get(profileId) {
      const profile = map.get(profileId);

      if (!profile) {
        throw new Error(
          `Unsupported editor profile: ${profileId}`,
        );
      }

      return profile;
    },
  };
}


export const BUILTIN_PROFILE_REGISTRY =
  createProfileRegistry();


/** A built-in profile. Inside an editor, use its registry
 * (`state.profiles`), which also knows the host's profiles. */
export function getEditorProfile(
  profileId: string,
): EditorProfileDefinition {
  return BUILTIN_PROFILE_REGISTRY.get(profileId);
}
