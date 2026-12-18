<script setup lang="ts">
import {
  computed,
  ref,
} from "vue";

import type {
  EditorContext,
} from "../../contracts";

import {
  useEditorContext,
} from "../../core/context";

import {
  STATUS_FILTERS,
  buildMatrix,
  cellPath,
  hasStatus,
  rowOf,
} from "./matrix";

import type {
  MatrixCell,
  MatrixProduct,
  StatusFilter,
  StatusGroup,
} from "./matrix";

const props = defineProps<{
  context: EditorContext;
}>();

/*
 * Which product has which status in which vulnerability, read-only.
 * Whichever side has fewer entries becomes the columns, so a large
 * advisory grows downwards; the button swaps them.
 */
const editor = useEditorContext();

const matrix = computed(() => buildMatrix(props.context.record as Record<string, unknown>));

const filter = ref("");
const hideEmpty = ref(true);
const swapped = ref<boolean | null>(null);
// Products with one of these statuses in any vulnerability; none: all.
const statuses = ref<Set<StatusFilter>>(new Set());
const filtersOpen = ref(false);

function toggleStatus(status: StatusFilter): void {
  const next = new Set(statuses.value);

  if (!next.delete(status)) {
    next.add(status);
  }
  statuses.value = next;
}

// Filters that differ from the defaults, counted on the toggle.
const activeFilters = computed(() =>
  (filter.value.trim() ? 1 : 0) + statuses.value.size + (hideEmpty.value ? 0 : 1));

function resetFilters(): void {
  filter.value = "";
  statuses.value = new Set();
  hideEmpty.value = true;
}

const products = computed<MatrixProduct[]>(() => {
  const needle = filter.value.trim().toLowerCase();

  return matrix.value.products.filter((product) =>
    (!statuses.value.size || hasStatus(matrix.value, product.id, statuses.value))
    && (!hideEmpty.value || hasStatus(matrix.value, product.id))
    && (!needle || `${product.name} ${product.id}`.toLowerCase().includes(needle)));
});

// Products as rows unless there are fewer of them than vulnerabilities;
// counted before filtering, so the table doesn't turn while filtering.
const productsAsRows = computed(() =>
  swapped.value ?? matrix.value.products.length >= matrix.value.vulnerabilities.length);

// Signal colours as in the preview (common/tones.ts): affected red,
// fixed and not affected green, the rest neutral.
const TONES: Record<StatusGroup, string> = {
  "Affected": "bg-danger-subtle text-danger-emphasis border border-danger-subtle",
  "Fixed": "bg-success-subtle text-success-emphasis border border-success-subtle",
  "Not affected": "bg-success-subtle text-success-emphasis border border-success-subtle",
  "Investigating": "bg-body-tertiary text-body border",
  "Recommended": "bg-body-tertiary text-body border",
  "Unknown": "bg-body-tertiary text-body border",
};

function cell(productId: string, vulnerability: number): MatrixCell {
  return rowOf(matrix.value, productId)[vulnerability]!;
}

function cellTitle(cell: MatrixCell): string {
  const where = cell.lists.length
    ? `${cell.lists.join(", ")}${cell.contradicting ? " (contradicting)" : ""}`
    : "Not listed in this vulnerability";

  return `${where}. Click to edit it in the vulnerability's product status.`;
}

function reveal(path: string): void {
  editor.revealPath(path);
}

function showVulnerability(index: number): void {
  reveal(`vulnerabilities.${index}`);
}
</script>

<template>
  <section>
    <header class="mb-3">
      <h2 class="h4">
        Product matrix
      </h2>

      <p class="text-secondary">
        The product status of each vulnerability. Click a vulnerability, a product
        or a cell to edit it in the editor.
      </p>
    </header>

    <p
      v-if="!matrix.vulnerabilities.length"
      class="text-secondary"
    >
      The advisory has no vulnerabilities yet.
    </p>

    <template v-else>
      <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          :aria-expanded="filtersOpen"
          aria-controls="product-matrix-filters"
          @click="filtersOpen = !filtersOpen"
        >
          <span aria-hidden="true">{{ filtersOpen ? "▾" : "▸" }}</span>
          Filters
          <span
            v-if="activeFilters"
            class="badge text-bg-primary ms-1"
          >{{ activeFilters }}</span>
        </button>

        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="swapped = !productsAsRows"
        >
          Swap rows and columns
        </button>

        <span class="text-secondary small ms-auto">
          {{ products.length }} of {{ matrix.products.length }} products,
          {{ matrix.vulnerabilities.length }} vulnerabilities
        </span>
      </div>

      <div
        v-show="filtersOpen"
        id="product-matrix-filters"
        class="card card-body mb-3"
      >
        <div class="row g-3">
          <div class="col-md-5">
            <label
              class="form-label small fw-semibold"
              for="product-matrix-filter"
            >Product name or ID</label>
            <input
              id="product-matrix-filter"
              v-model="filter"
              type="search"
              class="form-control form-control-sm"
              placeholder="e.g. openshift"
            >
          </div>

          <fieldset class="col-md-7">
            <legend class="form-label small fw-semibold mb-1">
              Status in at least one vulnerability
            </legend>
            <div class="d-flex flex-wrap gap-1">
              <button
                v-for="status in STATUS_FILTERS"
                :key="status"
                type="button"
                class="btn btn-sm"
                :class="statuses.has(status) ? 'btn-secondary' : 'btn-outline-secondary'"
                :aria-pressed="statuses.has(status)"
                @click="toggleStatus(status)"
              >
                {{ status }}
              </button>
            </div>
            <div class="form-text">
              None selected shows every status. "Not listed": a vulnerability
              doesn't name the product at all.
            </div>
          </fieldset>
        </div>

        <div class="d-flex flex-wrap align-items-center gap-3 mt-3">
          <div class="form-check mb-0">
            <input
              id="product-matrix-hide-empty"
              v-model="hideEmpty"
              class="form-check-input"
              type="checkbox"
            >
            <label
              class="form-check-label"
              for="product-matrix-hide-empty"
            >Hide products no vulnerability lists</label>
          </div>

          <button
            type="button"
            class="btn btn-link btn-sm ms-auto"
            :disabled="!activeFilters"
            @click="resetFilters"
          >
            Reset filters
          </button>
        </div>
      </div>

      <p
        v-if="!products.length"
        class="text-secondary"
      >
        No product matches.
      </p>

      <div
        v-else
        class="product-matrix table-responsive border rounded"
      >
        <table class="table table-sm align-middle mb-0">
          <thead>
            <tr>
              <th scope="col">
                {{ productsAsRows ? "Product" : "Vulnerability" }}
              </th>

              <template v-if="productsAsRows">
                <th
                  v-for="vulnerability in matrix.vulnerabilities"
                  :key="vulnerability.index"
                  scope="col"
                >
                  <button
                    type="button"
                    class="btn btn-link btn-sm p-0 fw-semibold text-nowrap"
                    title="Show this vulnerability in the editor"
                    @click="showVulnerability(vulnerability.index)"
                  >
                    {{ vulnerability.label }}
                  </button>
                </th>
              </template>

              <template v-else>
                <th
                  v-for="product in products"
                  :key="product.id"
                  scope="col"
                  class="product-name fw-normal small"
                  :title="product.id"
                >
                  <button
                    v-if="product.path"
                    type="button"
                    class="btn btn-link p-0 text-start text-reset matrix-link"
                    title="Show where this product is defined"
                    @click="reveal(product.path)"
                  >
                    {{ product.name }}
                  </button>
                  <template v-else>
                    {{ product.name }}
                  </template>
                  <span
                    v-if="product.undefined"
                    class="badge text-bg-danger ms-1"
                  >not defined</span>
                </th>
              </template>
            </tr>
          </thead>

          <tbody v-if="productsAsRows">
            <tr
              v-for="product in products"
              :key="product.id"
            >
              <th
                scope="row"
                class="product-name fw-normal"
                :title="product.id"
              >
                <button
                  v-if="product.path"
                  type="button"
                  class="btn btn-link p-0 text-start text-reset matrix-link"
                  title="Show where this product is defined"
                  @click="reveal(product.path)"
                >
                  {{ product.name }}
                </button>
                <template v-else>
                  {{ product.name }}
                </template>
                <span
                  v-if="product.undefined"
                  class="badge text-bg-danger ms-1"
                >not defined</span>
              </th>

              <td
                v-for="vulnerability in matrix.vulnerabilities"
                :key="vulnerability.index"
                :title="cellTitle(cell(product.id, vulnerability.index))"
              >
                <button
                  type="button"
                  class="btn btn-link p-0 text-reset text-decoration-none matrix-link"
                  @click="reveal(cellPath(cell(product.id, vulnerability.index), vulnerability.index))"
                >
                  <template v-if="cell(product.id, vulnerability.index).groups.length">
                    <span
                      v-for="group in cell(product.id, vulnerability.index).groups"
                      :key="group"
                      class="badge me-1"
                      :class="cell(product.id, vulnerability.index).contradicting ? 'text-bg-danger' : TONES[group]"
                    >{{ group }}</span>
                  </template>
                  <span
                    v-else
                    class="text-secondary"
                  >—</span>
                </button>
              </td>
            </tr>
          </tbody>

          <tbody v-else>
            <tr
              v-for="vulnerability in matrix.vulnerabilities"
              :key="vulnerability.index"
            >
              <th scope="row">
                <button
                  type="button"
                  class="btn btn-link btn-sm p-0 fw-semibold text-nowrap"
                  title="Show this vulnerability in the editor"
                  @click="showVulnerability(vulnerability.index)"
                >
                  {{ vulnerability.label }}
                </button>
              </th>

              <td
                v-for="product in products"
                :key="product.id"
                :title="cellTitle(cell(product.id, vulnerability.index))"
              >
                <button
                  type="button"
                  class="btn btn-link p-0 text-reset text-decoration-none matrix-link"
                  @click="reveal(cellPath(cell(product.id, vulnerability.index), vulnerability.index))"
                >
                  <template v-if="cell(product.id, vulnerability.index).groups.length">
                    <span
                      v-for="group in cell(product.id, vulnerability.index).groups"
                      :key="group"
                      class="badge me-1"
                      :class="cell(product.id, vulnerability.index).contradicting ? 'text-bg-danger' : TONES[group]"
                    >{{ group }}</span>
                  </template>
                  <span
                    v-else
                    class="text-secondary"
                  >—</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
/* Header row and first column stay in view while scrolling. */
.product-matrix {
  max-height: 70vh;
}

.product-matrix thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--bs-body-bg);
}

.product-matrix tbody th,
.product-matrix thead th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--bs-body-bg);
}

.product-matrix thead th:first-child {
  z-index: 3;
}

/* Product names can be long ("… as a component of …"): wrap them. */
/* Links that read as the table's own text, underlined on hover. */
.matrix-link {
  font-size: inherit;
  text-decoration: none;
}

.matrix-link:hover {
  text-decoration: underline;
}

.product-matrix .product-name {
  min-width: 12rem;
  max-width: 28rem;
}
</style>
