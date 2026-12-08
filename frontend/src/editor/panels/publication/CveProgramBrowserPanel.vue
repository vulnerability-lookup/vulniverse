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
  getIdQuota,
  listReservedCveIds,
  publishCna,
  rejectCve,
  reserveCveId,
  verifyCredentials,
} from "./cve-services";

import type {
  CveIdState,
  CveServicesCredentials,
  IdQuota,
  ReservedCveId,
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

// The org's view: how many IDs it may still reserve, and the reserved ones.
const quota = ref<IdQuota | null>(null);
const reserved = ref<{ ids: ReservedCveId[]; more: boolean } | null>(null);

function signOut(): void {
  sessionStorage.removeItem(STORAGE_KEY);
  credentials.value = null;
  state.value = null;
  quota.value = null;
  reserved.value = null;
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

async function loadOrg(c: CveServicesCredentials): Promise<void> {
  [quota.value, reserved.value] = await Promise.all([getIdQuota(c), listReservedCveIds(c)]);
}

// Not on cveId: typing an ID would ask on every keystroke ("Check" does).
watch(credentials, () => run(async (c) => {
  await Promise.all([check(c), loadOrg(c)]);
}), { immediate: true });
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
    await Promise.all([check(c), loadOrg(c)]);
  });
}

// Other records may hold some of them already: without a backend, nothing tracks that.
const otherReserved = computed(() =>
  reserved.value?.ids.filter((entry) => entry.cve_id !== cveId.value) ?? []);

const reservedSearch = ref("");
const reservedYear = ref("");
const idYear = (id: string) => id.split("-")[1] ?? "";
const reservedYears = computed(() =>
  [...new Set(otherReserved.value.map((entry) => idYear(entry.cve_id)))].sort().reverse());
const shownReserved = computed(() => {
  const search = reservedSearch.value.trim().toUpperCase();
  return otherReserved.value.filter((entry) =>
    entry.cve_id.includes(search) && (!reservedYear.value || idYear(entry.cve_id) === reservedYear.value));
});

function useReserved(id: string): Promise<void> {
  const record = editor.record.value as CveRecord;
  record.cveMetadata ??= {};
  record.cveMetadata.cveId = id;
  return run(check);
}

function formatDate(value: string | undefined): string {
  const date = new Date(value ?? "");
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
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
    // The ID no longer counts as reserved, in the list or the quota.
    await Promise.all([check(c), loadOrg(c)]);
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
    // The ID no longer counts as reserved, in the list or the quota.
    await Promise.all([check(c), loadOrg(c)]);
  });
}

const STATE_TEXT: Record<CveIdState, { title: string; tone: string }> = {
  RESERVED: { title: "Reserved, not published yet", tone: "primary" },
  PUBLISHED: { title: "Published", tone: "success" },
  REJECTED: { title: "Rejected", tone: "danger" },
};

const publishLabel = computed(() => ({
  // Not just "Publish": the editor's header has one (draft → final, locally).
  RESERVED: "Publish to the CVE Program",
  PUBLISHED: "Publish update",
  REJECTED: "Publish again",
}[state.value ?? "RESERVED"]));
</script>

<template>
  <div class="p-3">
    <!-- Credentials: kept in this tab only -->
    <form
      v-if="!credentials"
      class="card"
      style="max-width: 26rem"
      aria-labelledby="cve-services-signin-title"
      @submit.prevent="signIn"
    >
      <div class="card-header">
        <h3
          id="cve-services-signin-title"
          class="h6 mb-0"
        >
          Sign in to CVE Services
        </h3>
      </div>
      <div class="card-body d-grid gap-3">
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
      </div>
      <div class="card-footer d-flex align-items-center gap-3">
        <button
          type="submit"
          class="btn btn-primary btn-sm text-nowrap"
          :disabled="signingIn"
        >
          {{ signingIn ? "Signing in…" : "Sign in" }}
        </button>
        <span class="small text-secondary">
          The key stays in this browser tab and goes only to CVE Services.
        </span>
      </div>
    </form>

    <div
      v-else
      class="d-grid gap-3"
    >
      <!-- Account -->
      <div class="card">
        <div class="card-body d-flex flex-wrap align-items-center gap-2 small py-2">
          <span
            class="badge"
            :class="isProduction ? 'text-bg-danger' : 'text-bg-secondary'"
          >{{ isProduction ? "Production" : "Test" }}</span>
          <span>{{ credentials.user }} · <strong>{{ credentials.org }}</strong></span>
          <span
            v-if="quota"
            class="text-secondary"
          >{{ quota.available }} of {{ quota.id_quota }} IDs left to reserve</span>
          <button
            type="button"
            class="btn btn-outline-secondary btn-sm ms-auto"
            @click="signOut"
          >
            Sign out
          </button>
        </div>
      </div>

      <div
        v-if="error"
        class="alert alert-danger small mb-0"
        role="alert"
      >
        {{ error }}
      </div>

      <!-- This record -->
      <section
        class="card"
        aria-labelledby="cve-services-record-title"
      >
        <div class="card-header">
          <h3
            id="cve-services-record-title"
            class="h6 mb-0"
          >
            This record
          </h3>
        </div>
        <div class="card-body">
          <template v-if="!cveId">
            <p class="small text-secondary">
              This record has no CVE ID. Reserve a new one, pick one {{ credentials.org }}
              has reserved below, or enter one your CNA already holds.
            </p>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="loading || quota?.available === 0"
              @click="reserve"
            >
              Reserve a CVE ID
            </button>
          </template>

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
                class="btn btn-outline-secondary btn-sm ms-auto"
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
        </div>
      </section>

      <!-- The org's reserved IDs -->
      <section
        v-if="otherReserved.length"
        class="card"
        aria-labelledby="cve-services-reserved-title"
      >
        <div class="card-header d-flex justify-content-between align-items-baseline gap-2">
          <h3
            id="cve-services-reserved-title"
            class="h6 mb-0"
          >
            Reserved by {{ credentials.org }}
          </h3>
          <span class="small text-secondary">not published yet; another record may already use one</span>
        </div>
        <div class="d-flex gap-2 px-3 py-2 border-bottom">
          <input
            v-model="reservedSearch"
            type="search"
            class="form-control form-control-sm"
            placeholder="Search CVE IDs"
            aria-label="Search reserved CVE IDs"
          >
          <select
            v-model="reservedYear"
            class="form-select form-select-sm w-auto"
            aria-label="Filter reserved CVE IDs by year"
          >
            <option value="">
              All years
            </option>
            <option
              v-for="year in reservedYears"
              :key="year"
              :value="year"
            >
              {{ year }}
            </option>
          </select>
        </div>
        <div
          class="overflow-auto"
          style="max-height: 24rem"
        >
          <table class="table table-sm table-hover align-middle small mb-0">
            <thead class="sticky-top">
              <tr>
                <th
                  scope="col"
                  class="ps-3"
                >
                  CVE ID
                </th>
                <th scope="col">
                  Reserved
                </th>
                <th
                  v-if="!cveId"
                  scope="col"
                  class="pe-3"
                >
                  <span class="visually-hidden">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="entry in shownReserved"
                :key="entry.cve_id"
              >
                <td class="ps-3">
                  <code>{{ entry.cve_id }}</code>
                </td>
                <td class="text-secondary">
                  {{ formatDate(entry.reserved) }}
                </td>
                <td
                  v-if="!cveId"
                  class="text-end pe-3"
                >
                  <button
                    type="button"
                    class="btn btn-outline-primary btn-sm"
                    :disabled="loading"
                    :aria-label="`Use ${entry.cve_id} for this record`"
                    @click="useReserved(entry.cve_id)"
                  >
                    Use for this record
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="!shownReserved.length"
            class="small text-secondary text-center my-3"
          >
            No reserved IDs match.
          </p>
        </div>
        <div
          v-if="reserved?.more"
          class="card-footer small text-secondary"
        >
          Only the first 500 are listed.
        </div>
      </section>
    </div>
  </div>
</template>
