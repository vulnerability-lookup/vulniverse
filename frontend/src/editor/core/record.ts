import type {
  EditorDocument,
  LoadedRecord,
} from "../contracts";

import type {
  EditorProfileDefinition,
} from "../profiles";

export function createEmptyRecord(
  profile: EditorProfileDefinition,
): LoadedRecord {
  return {
    identifier: "",
    profile: profile.id,
    isDraft: true,
    record: profile.createEmptyDocument(),
  };
}

/** A plain copy of a record, which may be or hold Vue proxies: they break
 * structuredClone, postMessage and IndexedDB, and changing them would
 * change the editor's state behind its back. A record is JSON anyway. */
export function plainCopy(
  record: EditorDocument,
): EditorDocument {
  return JSON.parse(JSON.stringify(record));
}

const GENERATOR = { engine: `Vulniverse v${__VULNIVERSE_VERSION__}` };

// Names the editor in CVE/GCVE records (containers.cna.x_generator, the
// convention Vulnogram started). OSV records have no CNA container and
// are returned as they are.
export function withGenerator(
  record: EditorDocument,
): EditorDocument {
  const containers = record.containers as Record<string, unknown> | undefined;
  const cna = containers?.cna;

  if (!cna || typeof cna !== "object" || Array.isArray(cna)) {
    return record;
  }

  return {
    ...record,
    containers: {
      ...containers,
      cna: { ...cna, x_generator: GENERATOR },
    },
  };
}
