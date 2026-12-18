/*
 * BCP-05-X-06 patch artifacts: the digest is over the exact patch
 * bytes, never over the Base64 text or a commit ID.
 */

export async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The canonical Base64 X-06 asks for: padded, no whitespace.
const CANONICAL_BASE64 = /^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function decodeBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
  if (!text || !CANONICAL_BASE64.test(text)) {
    return undefined;
  }

  const binary = atob(text);

  // atob ignores set spare bits ("ZGlmZgp="); canonical text re-encodes to itself.
  return btoa(binary) === text ? Uint8Array.from(binary, (char) => char.charCodeAt(0)) : undefined;
}

// Base64 of a file; a data: URL avoids building a binary string by hand.
function fileBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export interface PatchFileFields {
  patchSha256: string;
  sizeBytes: number;
  fileName?: string;
  mediaType?: string;
  contentBase64?: string;
}

// The fields a patch file gives; its content only when asked to embed it.
export async function patchFieldsFromFile(file: File, embed: boolean): Promise<PatchFileFields> {
  if (!file.size) {
    throw new Error("The file is empty.");
  }

  const fields: PatchFileFields = {
    patchSha256: await sha256Hex(await file.arrayBuffer()),
    sizeBytes: file.size,
  };

  // A pasted Blob has no useful name.
  if (file.name) {
    fields.fileName = file.name;
  }

  if (file.type) {
    fields.mediaType = file.type;
  }

  if (embed) {
    fields.contentBase64 = await fileBase64(file);
  }

  return fields;
}

export type ArtifactCheck = "verified" | "mismatch" | "invalid" | "none";

/*
 * Checks embedded content against the digest and size, without any
 * fetching: "none" when there is nothing embedded to check.
 */
export async function checkEmbeddedContent(patch: Record<string, unknown>): Promise<ArtifactCheck> {
  if (typeof patch.contentBase64 !== "string") {
    return "none";
  }

  const bytes = decodeBase64(patch.contentBase64);

  if (!bytes?.length) {
    return "invalid";
  }

  if (typeof patch.sizeBytes === "number" && patch.sizeBytes !== bytes.length) {
    return "mismatch";
  }

  return await sha256Hex(bytes) === patch.patchSha256 ? "verified" : "mismatch";
}

export function valueAt(record: unknown, segments: string[]): unknown {
  return segments.reduce<unknown>(
    (value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
    record,
  );
}

/*
 * URLs of the fix references nearest to a field inside an x_gcve entry:
 * those of its container (CVE: containers.cna or an ADP), else the
 * record's own (OSV keeps x_gcve in database_specific). CVE marks them
 * with the "patch" tag, OSV with type "FIX".
 */
export function patchReferenceUrls(record: unknown, fieldPath: string): string[] {
  const segments = fieldPath.split(".");
  const gcveIndex = segments.indexOf("x_gcve");

  for (let end = gcveIndex; end >= 0; end--) {
    const references = valueAt(record, [...segments.slice(0, end), "references"]);

    if (Array.isArray(references)) {
      return [...new Set(references.flatMap((reference) => {
        const { url, tags, type } = (reference ?? {}) as Record<string, unknown>;
        const isFix = (Array.isArray(tags) && tags.includes("patch")) || type === "FIX";

        return isFix && typeof url === "string" && url ? [url] : [];
      }))];
    }
  }

  return [];
}

// A downloadable file name: no path, control or reserved characters.
export function safeFileName(name: unknown, fallback: string): string {
  // By code, not a regex range: linters reject control characters in regexes.
  const cleaned = typeof name === "string"
    ? Array.from(name, (char) => (char < " " || char === "\u007f" || '/\\<>:"|?*'.includes(char) ? "_" : char)).join("").trim()
    : "";

  return cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : fallback;
}

// shortcut: mirrors the backend's forge check (services/patch_fetch.py),
// which stays authoritative; only decides where "fetch" is offered.
const FORGE_COMMIT_URL = /^https:\/\/(github\.com|codeberg\.org)\/[\w.-]+\/[\w.-]+\/commit\/[0-9a-f]{7,64}|^https:\/\/gitlab\.com\/(?:[\w.-]+\/)+-\/commit\/[0-9a-f]{7,64}/i;

export function isForgeCommitUrl(url: string): boolean {
  return FORGE_COMMIT_URL.test(url);
}
