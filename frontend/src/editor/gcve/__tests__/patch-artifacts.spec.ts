import { describe, expect, it } from "vitest";

import { checkEmbeddedContent, decodeBase64, isForgeCommitUrl, patchFieldsFromFile, patchReferenceUrls, safeFileName, sha256Hex } from "../patch-artifacts";

describe("patch artifacts (BCP-05-X-06)", () => {
  it("hashes the bytes, not their Base64", async () => {
    const digest = await sha256Hex(new TextEncoder().encode("diff\n"));

    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).not.toBe(await sha256Hex(new TextEncoder().encode("ZGlmZgo=")));
  });

  it("accepts only canonical Base64", () => {
    expect(Array.from(decodeBase64("ZGlmZgo=") ?? [])).toEqual(Array.from(new TextEncoder().encode("diff\n")));
    expect(decodeBase64("ZGlmZgo")).toBeUndefined();
    expect(decodeBase64("ZGlmZgp=")).toBeUndefined();
    expect(decodeBase64("ZGlm\nZgo=")).toBeUndefined();
    expect(decodeBase64("")).toBeUndefined();
  });

  it("fills a patch from a file, embedding only when asked", async () => {
    const file = new File(["diff\n"], "fix.patch", { type: "text/x-diff" });
    const digest = await sha256Hex(new TextEncoder().encode("diff\n"));

    expect(await patchFieldsFromFile(file, false)).toEqual({
      patchSha256: digest,
      sizeBytes: 5,
      fileName: "fix.patch",
      mediaType: "text/x-diff",
    });
    expect((await patchFieldsFromFile(file, true)).contentBase64).toBe("ZGlmZgo=");
    await expect(patchFieldsFromFile(new File([], "empty.patch"), false)).rejects.toThrow("The file is empty.");
  });

  it("checks embedded content against digest and size", async () => {
    const patchSha256 = await sha256Hex(new TextEncoder().encode("diff\n"));

    expect(await checkEmbeddedContent({ patchSha256 })).toBe("none");
    expect(await checkEmbeddedContent({ patchSha256, contentBase64: "ZGlmZgo=", sizeBytes: 5 })).toBe("verified");
    expect(await checkEmbeddedContent({ patchSha256, contentBase64: "ZGlmZgo=", sizeBytes: 6 })).toBe("mismatch");
    expect(await checkEmbeddedContent({ patchSha256: "0".repeat(64), contentBase64: "ZGlmZgo=" })).toBe("mismatch");
    expect(await checkEmbeddedContent({ patchSha256, contentBase64: "ZGlmZgo" })).toBe("invalid");
  });

  it("finds the fix references of the entry's own container", () => {
    const cve = {
      references: [{ url: "https://record.example/fix", tags: ["patch"] }],
      containers: {
        cna: {
          references: [
            { url: "https://cna.example/fix", tags: ["patch", "x_extra"] },
            { url: "https://cna.example/fix", tags: ["patch"] },
            { url: "https://cna.example/advisory", tags: ["vendor-advisory"] },
          ],
        },
        adp: [{ references: [{ url: "https://adp.example/fix", tags: ["patch"] }] }],
      },
    };
    const field = (container: string) => `${container}.x_gcve.0.extensions.bcp-05-x-06.x_patchArtifacts.patches.0.patchSha256`;

    expect(patchReferenceUrls(cve, field("containers.cna"))).toEqual(["https://cna.example/fix"]);
    expect(patchReferenceUrls(cve, field("containers.adp.0"))).toEqual(["https://adp.example/fix"]);

    // OSV keeps x_gcve in database_specific and its references at the top.
    const osv = { references: [{ type: "FIX", url: "https://osv.example/fix" }, { type: "WEB", url: "https://osv.example" }] };
    expect(patchReferenceUrls(osv, field("database_specific"))).toEqual(["https://osv.example/fix"]);
    expect(patchReferenceUrls({}, field("containers.cna"))).toEqual([]);
  });

  it("makes safe download names", () => {
    expect(safeFileName("fix.patch", "x")).toBe("fix.patch");
    expect(safeFileName("../etc/passwd", "x")).toBe(".._etc_passwd");
    expect(safeFileName("a\u0000b:c", "x")).toBe("a_b_c");
    expect(safeFileName("..", "x")).toBe("x");
    expect(safeFileName(undefined, "x")).toBe("x");
  });

  it("offers fetching only for forge commit URLs", () => {
    for (const url of [
      "https://github.com/o/r/commit/abc1234",
      "https://gitlab.com/g/sub/r/-/commit/abc1234",
      "https://codeberg.org/o/r/commit/abc1234.patch",
    ]) {
      expect(isForgeCommitUrl(url)).toBe(true);
    }
    for (const url of [
      "https://github.com/o/r/pull/1",
      "https://example.com/o/r/commit/abc1234",
      "https://github.com.evil.example/o/r/commit/abc1234",
      "http://github.com/o/r/commit/abc1234",
    ]) {
      expect(isForgeCommitUrl(url)).toBe(false);
    }
  });
});
