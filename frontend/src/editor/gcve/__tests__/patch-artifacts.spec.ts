import { describe, expect, it } from "vitest";

import { checkEmbeddedContent, decodeBase64, patchFieldsFromFile, sha256Hex } from "../patch-artifacts";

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
    await expect(patchFieldsFromFile(new File([], "empty.patch"), false)).rejects.toThrow();
  });

  it("checks embedded content against digest and size", async () => {
    const patchSha256 = await sha256Hex(new TextEncoder().encode("diff\n"));

    expect(await checkEmbeddedContent({ patchSha256 })).toBe("none");
    expect(await checkEmbeddedContent({ patchSha256, contentBase64: "ZGlmZgo=", sizeBytes: 5 })).toBe("verified");
    expect(await checkEmbeddedContent({ patchSha256, contentBase64: "ZGlmZgo=", sizeBytes: 6 })).toBe("mismatch");
    expect(await checkEmbeddedContent({ patchSha256: "0".repeat(64), contentBase64: "ZGlmZgo=" })).toBe("mismatch");
    expect(await checkEmbeddedContent({ patchSha256, contentBase64: "ZGlmZgo" })).toBe("invalid");
  });
});
