<script setup lang="ts">
import {
  computed,
  reactive,
  ref,
  shallowRef,
  watch,
} from "vue";

import type {
  CveRecord,
} from "../../contracts";

import {
  useEditorContext,
  useEditorSave,
} from "../../core/context";

import {
  upstreamDifferences,
} from "./upstream-diff";

import {
  CveServicesError,
  getCveIdState,
  getCveRecord,
  publishCna,
  rejectCve,
  reserveCveId,
  verifyCredentials,
} from "./cve-services";

import type {
  CveIdState,
  CveServicesCredentials,
} from "./cve-services";

/*
 * Publishing to the CVE Program from the browser alone, for hosts without
 * a backend (CVEProgramPanel.vue goes through the host's repository). No
 * state of its own: the CVE ID is the record's cveMetadata.cveId, its
 * status is asked from CVE Services.
 */
const editor = useEditorContext();
const requestSave = useEditorSave();

// shortcut: the key sits in sessionStorage (readable by any script on the page) until the tab closes.
const STORAGE_KEY = "vulniverse:cve-services";

function storedCredentials(): CveServicesCredentials | null {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as CveServicesCredentials | null;
  } catch {
    return null;
  }
}

const credentials = ref(storedCredentials());
const form = reactive<CveServicesCredentials>({ environment: "test", org: "", user: "", key: "" });

const signingIn = ref(false);
const signInError = ref<string | null>(null);

// Checked before keeping them: a wrong key fails here, not at the first reserve.
async function signIn(): Promise<void> {
  const entered = { ...form, org: form.org.trim(), user: form.user.trim(), key: form.key.trim() };
  signingIn.value = true;
  signInError.value = null;

  try {
    await verifyCredentials(entered);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entered));
    credentials.value = entered;
    form.key = "";
  } catch (err) {
    signInError.value = err instanceof CveServicesError && err.status === 401
      ? "CVE Services refused these credentials."
      : err instanceof Error ? err.message : "Signing in failed.";
  } finally {
    signingIn.value = false;
  }
}

const isProduction = computed(() => credentials.value?.environment === "production");
const cveId = computed(() => (editor.record.value as CveRecord | null)?.cveMetadata?.cveId?.trim() || null);

const state = ref<CveIdState | null>(null);
const published = shallowRef<CveRecord | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

function signOut(): void {
  sessionStorage.removeItem(STORAGE_KEY);
  credentials.value = null;
  state.value = null;
  error.value = null;
}

async function run(action: (c: CveServicesCredentials) => Promise<void>): Promise<void> {
  if (!credentials.value || loading.value) {
    return;
  }

  loading.value = true;
  error.value = null;

  try {
    await action(credentials.value);
  } catch (err) {
    error.value = err instanceof CveServicesError && err.status === 401
      ? "CVE Services refused the credentials (the key may have been reset). Sign out and sign in again."
      : err instanceof Error ? err.message : "The request failed.";
  } finally {
    loading.value = false;
  }
}

/** The ID's state, and the published record to compare with. */
async function check(c: CveServicesCredentials): Promise<void> {
  state.value = null;
  published.value = null;

  if (!cveId.value) {
    return;
  }

  state.value = await getCveIdState(c, cveId.value);
  published.value = state.value === "PUBLISHED" ? await getCveRecord(c, cveId.value) : null;
}

// Not on cveId: typing an ID would ask on every keystroke ("Check" does).
watch(credentials, () => run(check), { immediate: true });
// A state shown for another ID would offer the wrong action.
watch(cveId, () => {
  state.value = null;
  published.value = null;
});

const differences = computed(() =>
  published.value && editor.record.value
    ? upstreamDifferences(editor.record.value as CveRecord, published.value)
    : null);

function confirmProduction(what: string): boolean {
  return !isProduction.value || window.confirm(`${what} on the production CVE Program? This is public.`);
}

function reserve(): Promise<void> {
  return run(async (c) => {
    const id = await reserveCveId(c, new Date().getFullYear());
    const record = editor.record.value as CveRecord;
    record.cveMetadata ??= {};
    record.cveMetadata.cveId = id;
    // Saved right away: the ID is reserved upstream whether or not the record keeps it.
    await requestSave();
    await check(c);
  });
}

function publish(): Promise<void> {
  const id = cveId.value;
  const cna = (editor.record.value as CveRecord | null)?.containers?.cna;

  if (!id || !cna) {
    error.value = "The record has no CNA container to publish.";
    return Promise.resolve();
  }

  if (!confirmProduction(`Publish ${id}`)) {
    return Promise.resolve();
  }

  // Records hold Vue proxies after form edits; send plain JSON.
  const container = JSON.parse(JSON.stringify(cna)) as typeof cna;

  return run(async (c) => {
    await publishCna(c, id, container, state.value !== "RESERVED");
    await check(c);
  });
}

const showRejectForm = ref(false);
const rejectReason = ref("");

function reject(): Promise<void> {
  const id = cveId.value;
  const reason = rejectReason.value.trim();

  if (!id || !reason || !confirmProduction(`Reject ${id}`)) {
    return Promise.resolve();
  }

  return run(async (c) => {
    await rejectCve(c, id, reason, state.value === "PUBLISHED");
    showRejectForm.value = false;
    rejectReason.value = "";
    await check(c);
  });
}

const STATE_TEXT: Record<CveIdState, { title: string; tone: string }> = {
  RESERVED: { title: "Reserved, not published yet", tone: "primary" },
  PUBLISHED: { title: "Published", tone: "success" },
  REJECTED: { title: "Rejected", tone: "danger" },
};

const publishLabel = computed(() => ({
  RESERVED: "Publish",
  PUBLISHED: "Publish update",
  REJECTED: "Publish again",
}[state.value ?? "RESERVED"]));
</script>

<template>
  <div class="p-3">
    <!-- Credentials: kept in this tab only -->
    <form
      v-if="!credentials"
      class="d-grid gap-2"
      @submit.prevent="signIn"
    >
      <p class="small text-secondary mb-1">
        Sign in with your CVE Services account. The key stays in this browser tab
        and goes only to CVE Services.
      </p>
      <div>
        <label
          for="cve-services-environment"
          class="form-label small mb-1"
        >Environment</label>
        <select
          id="cve-services-environment"
          v-model="form.environment"
          class="form-select form-select-sm"
        >
          <option value="test">
            Test (cveawg-test.mitre.org)
          </option>
          <option value="production">
            Production (cveawg.mitre.org)
          </option>
        </select>
      </div>
      <div>
        <label
          for="cve-services-org"
          class="form-label small mb-1"
        >CNA short name</label>
        <input
          id="cve-services-org"
          v-model="form.org"
          class="form-control form-control-sm"
          autocomplete="organization"
          required
        >
      </div>
      <div>
        <label
          for="cve-services-user"
          class="form-label small mb-1"
        >User</label>
        <input
          id="cve-services-user"
          v-model="form.user"
          class="form-control form-control-sm"
          autocomplete="username"
          required
        >
      </div>
      <div>
        <label
          for="cve-services-key"
          class="form-label small mb-1"
        >API key</label>
        <input
          id="cve-services-key"
          v-model="form.key"
          type="password"
          class="form-control form-control-sm"
          autocomplete="current-password"
          required
        >
      </div>
      <div
        v-if="signInError"
        class="alert alert-danger small mb-0"
        role="alert"
      >
        {{ signInError }}
      </div>
      <div>
        <button
          type="submit"
          class="btn btn-primary btn-sm"
          :disabled="signingIn"
        >
          {{ signingIn ? "Signing in…" : "Sign in" }}
        </button>
      </div>
    </form>

    <template v-else>
      <div class="d-flex flex-wrap align-items-center gap-2 small mb-3">
        <span
          class="badge"
          :class="isProduction ? 'text-bg-danger' : 'text-bg-secondary'"
        >{{ isProduction ? "Production" : "Test" }}</span>
        <span class="text-secondary">{{ credentials.user }} · {{ credentials.org }}</span>
        <button
          type="button"
          class="btn btn-link btn-sm text-secondary text-decoration-none ms-auto"
          @click="signOut"
        >
          Sign out
        </button>
      </div>

      <div
        v-if="error"
        class="alert alert-danger small"
        role="alert"
      >
        {{ error }}
      </div>

      <!-- No CVE ID on the record yet -->
      <div v-if="!cveId">
        <p class="small text-secondary">
          This record has no CVE ID. Reserve one, or enter one your CNA already holds.
        </p>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="loading"
          @click="reserve"
        >
          Reserve a CVE ID
        </button>
      </div>

      <template v-else>
        <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
          <code>{{ cveId }}</code>
          <span
            v-if="state"
            class="badge"
            :class="`text-bg-${STATE_TEXT[state].tone}`"
          >{{ STATE_TEXT[state].title }}</span>
          <span
            v-else-if="loading"
            class="small text-secondary"
          >Checking…</span>
          <button
            type="button"
            class="btn btn-link btn-sm text-decoration-none ms-auto"
            :disabled="loading"
            @click="run(check)"
          >
            {{ state ? "Check again" : "Check status" }}
          </button>
        </div>

        <div
          v-if="differences"
          class="small mb-3"
        >
          <span
            v-if="!differences.length"
            class="text-success"
          >Matches the published version.</span>
          <details v-else>
            <summary class="text-warning-emphasis">
              Differs from the published version:
              {{ differences.length }} {{ differences.length === 1 ? "field" : "fields" }}
            </summary>
            <ul class="list-unstyled mt-2 mb-0">
              <li
                v-for="difference in differences"
                :key="difference.path"
              >
                <button
                  type="button"
                  class="btn btn-link btn-sm p-0 text-decoration-none"
                  @click="editor.revealPath(difference.path)"
                >
                  <code>{{ difference.path }}</code>
                </button>
              </li>
            </ul>
          </details>
        </div>

        <div
          v-if="state"
          class="d-flex flex-wrap gap-2"
        >
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="loading"
            @click="publish"
          >
            {{ publishLabel }}
          </button>
          <button
            v-if="state !== 'REJECTED'"
            type="button"
            class="btn btn-outline-danger btn-sm"
            :disabled="loading"
            :aria-expanded="showRejectForm"
            @click="showRejectForm = !showRejectForm"
          >
            Reject…
          </button>
        </div>

        <div
          v-if="showRejectForm"
          class="mt-3"
        >
          <label
            for="cve-services-reject-reason"
            class="form-label small"
          >Why is {{ cveId }} rejected? (public)</label>
          <textarea
            id="cve-services-reject-reason"
            v-model="rejectReason"
            class="form-control form-control-sm mb-2"
            rows="2"
          />
          <button
            type="button"
            class="btn btn-danger btn-sm"
            :disabled="!rejectReason.trim() || loading"
            @click="reject"
          >
            Reject {{ cveId }}
          </button>
        </div>
      </template>
    </template>
  </div>
</template>
