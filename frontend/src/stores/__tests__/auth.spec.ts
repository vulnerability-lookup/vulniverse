import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/shared/errors";

import { useAuthStore } from "../auth";

const answers = new Map<string, () => Promise<unknown>>();

vi.mock("@/repositories/apiRequest", () => ({
  apiRequest: (path: string) => answers.get(path)?.() ?? Promise.reject(new Error(`unexpected ${path}`)),
}));

const localUser = {
  id: 1,
  email: "local@vulniverse.invalid",
  isAdmin: true,
  authMode: "local",
  organisations: [],
  currentOrganisationId: null,
  twoFactor: { required: false, enabled: false },
};

beforeEach(() => {
  setActivePinia(createPinia());
  answers.clear();
});

describe("loading the session", () => {
  it("takes the mode from the user", async () => {
    answers.set("/auth/mode", async () => ({ mode: "local" }));
    answers.set("/auth/me", async () => localUser);
    const auth = useAuthStore();

    await auth.fetchMe();

    expect(auth.isAuthenticated).toBe(true);
    expect(auth.isLocalMode).toBe(true);
    expect(auth.loadError).toBeNull();
  });

  it("is no error when nobody is logged in", async () => {
    answers.set("/auth/mode", async () => ({ mode: "multiuser" }));
    answers.set("/auth/me", async () => { throw new ApiError("Authentication required.", 401); });
    const auth = useAuthStore();

    await auth.fetchMe();

    expect(auth.isAuthenticated).toBe(false);
    expect(auth.isLocalMode).toBe(false);
    expect(auth.loadError).toBeNull();
  });

  it("keeps a local deployment local when the server fails to load the user", async () => {
    answers.set("/auth/mode", async () => ({ mode: "local" }));
    answers.set("/auth/me", async () => { throw new ApiError("Internal server error", 500); });
    const auth = useAuthStore();

    await expect(auth.fetchMe()).rejects.toThrow("Internal server error");

    expect(auth.isAuthenticated).toBe(false);
    expect(auth.isLocalMode).toBe(true);
    expect(auth.loadError?.message).toBe("Internal server error");
    expect(auth.initialized).toBe(true);
  });

  it("reports the failure even when the mode can't be had either", async () => {
    answers.set("/auth/mode", async () => { throw new TypeError("Failed to fetch"); });
    answers.set("/auth/me", async () => { throw new TypeError("Failed to fetch"); });
    const auth = useAuthStore();

    await expect(auth.fetchMe()).rejects.toThrow("Failed to fetch");

    expect(auth.isLocalMode).toBe(false);
    expect(auth.loadError?.message).toBe("Failed to fetch");
  });

  it("clears the failure once loading works again", async () => {
    answers.set("/auth/mode", async () => ({ mode: "local" }));
    answers.set("/auth/me", async () => { throw new ApiError("Internal server error", 500); });
    const auth = useAuthStore();
    await auth.fetchMe().catch(() => {});

    answers.set("/auth/me", async () => localUser);
    await auth.fetchMe();

    expect(auth.loadError).toBeNull();
    expect(auth.isAuthenticated).toBe(true);
  });
});
