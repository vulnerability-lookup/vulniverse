<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
} from "vue";

import type {
  EditorContext,
} from "../../contracts";

import {
  useEditorContext,
} from "../../core/context";

import {
  ICONS,
} from "../../icons";

import {
  STATUS_TONES,
  buildMatrix,
  cellPath,
  definedProducts,
  rowOf,
} from "../product-matrix/matrix";

import {
  addProduct,
  addToGroup,
  combine,
  createGroup,
  deleteAt,
  idsAt,
  RELATIONS,
  productDetails,
  removeFromGroup,
  removeGroups,
  renameBranch,
  renameGroup,
  setProductDetails,
  vulnerabilitiesNaming,
  vulnerabilitiesUsingGroup,
  withCombinations,
} from "./edit";

import type {
  Relation,
} from "./edit";

import {
  buildStructure,
} from "./structure";

import type {
  Chain,
  Row,
  Usage,
} from "./structure";

const props = defineProps<{
  context: EditorContext;
}>();

/*
 * Builds and edits the advisory's product tree: one outline of the
 * branches, with combined products under what they're built on, groups
 * as tags. Changes go straight into the record, like edits in the form.
 */
const editor = useEditorContext();
const record = computed(() => props.context.record as Record<string, unknown>);
const structure = computed(() => buildStructure(record.value));

const filter = ref("");
const collapsed = ref<Set<string>>(new Set());
const hovered = ref<string | null>(null);
const root = ref<HTMLElement | null>(null);

const needle = computed(() => filter.value.trim().toLowerCase());

const BRANCH_TYPES: Record<string, string> = {
  vendor: "Vendor",
  product_family: "Family",
  product_name: "Product",
  product_version: "Version",
  product_version_range: "Version range",
  architecture: "Architecture",
  platform: "Platform",
  language: "Language",
  patch_level: "Patch level",
  service_pack: "Service pack",
  host_name: "Host name",
  specification: "Specification",
};

const RELATION_LABELS: Record<Relation, string> = {
  installed_on: "installed on",
  default_component_of: "component of",
  optional_component_of: "optional component of",
  external_component_of: "external component of",
  installed_with: "installed with",
};

function typeOf(row: Row): string {
  if (row.kind === "product") return "Product";
  if (row.kind === "combination") {
    const label = RELATION_LABELS[row.type as Relation] ?? row.type.replace(/_/g, " ");

    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return BRANCH_TYPES[row.type] ?? row.type.replace(/_/g, " ");
}

// --- Overview --------------------------------------------------------

const allRows = computed(() => [...structure.value.tree, ...structure.value.others, ...structure.value.loose]);
const rowsByPath = computed(() => new Map(allRows.value.map((row) => [row.path, row])));

function iconOf(row: Row): string {
  if (row.kind === "combination") return ICONS.combined;
  return row.productId ? ICONS.product : ICONS.folder;
}

// --- Groups ----------------------------------------------------------

// The group whose products the tree shows, if any.
const activeGroup = ref<string | null>(null);
const groupName = ref("");
const confirmGroupDelete = ref(false);

const shownGroup = computed(() => (activeGroup.value && groupsById.value.get(activeGroup.value)) || null);
const shownMembers = computed(() => new Set(shownGroup.value?.products.map((product) => product.id) ?? []));

function toggleGroup(groupId: string): void {
  activeGroup.value = activeGroup.value === groupId ? null : groupId;
  groupName.value = groupsById.value.get(groupId)?.summary ?? "";
  confirmGroupDelete.value = false;
}

function saveGroupName(): void {
  if (activeGroup.value) renameGroup(record.value, activeGroup.value, groupName.value);
}

function deleteGroup(): void {
  if (activeGroup.value) removeGroups(record.value, new Set([activeGroup.value]));
  activeGroup.value = null;
}

const filtering = computed(() => Boolean(needle.value || shownGroup.value));

function shown(rows: Row[]): Row[] {
  if (!filtering.value) {
    return rows.filter((row) => !row.ancestors.some((ancestor) => collapsed.value.has(ancestor)));
  }

  const keep = new Set<string>();

  for (const row of rows) {
    const inGroup = !shownGroup.value || Boolean(row.productId && shownMembers.value.has(row.productId));
    const named = !needle.value || [row.name, row.productId, row.productName].some((value) => value?.toLowerCase().includes(needle.value));

    if (inGroup && named) {
      keep.add(row.path);
      row.ancestors.forEach((ancestor) => keep.add(ancestor));
    }
  }
  return rows.filter((row) => keep.has(row.path));
}

const sections = computed(() => [
  { key: "tree", title: "", rows: shown(structure.value.tree) },
  { key: "others", title: "Products without a branch", rows: shown(structure.value.others) },
  { key: "loose", title: "Combined products built on undefined products", rows: shown(structure.value.loose) },
].filter((section) => section.rows.length));

const isEmpty = computed(() => !allRows.value.length);
const productCount = computed(() => definedProducts(record.value).length);

function usageOf(id: string | undefined): Usage {
  return (id && structure.value.usage.get(id)) || { chains: [], groups: [], vulnerabilities: 0 };
}

const chainsById = computed(() => new Map(structure.value.chains.map((chain) => [chain.id, chain])));
const groupsById = computed(() => new Map(structure.value.groups.map((group, index) => [group.id, { ...group, index }])));

// Combinations a product is part of, other than the ones shown under it.
function alsoIn(row: Row) {
  return usageOf(row.productId).chains
    .map((id) => chainsById.value.get(id))
    .filter((chain): chain is Chain => Boolean(chain) && chain!.id !== row.productId && chain!.anchor !== row.productId);
}

// Pointing at a product highlights it, its parts if it's a combination,
// and the combinations it is part of.
const related = computed(() => {
  const id = hovered.value;

  if (!id) return new Set<string>();

  const chain = chainsById.value.get(id);
  const parts = chain ? [chain.start.id, ...chain.steps.map((step) => step.product.id)] : [];

  return new Set([id, ...parts, ...usageOf(id).chains]);
});

function toggle(row: Row): void {
  const next = new Set(collapsed.value);

  if (!next.delete(row.path)) next.add(row.path);
  collapsed.value = next;
}

function collapseAll(): void {
  collapsed.value = new Set(allRows.value.filter((row) => row.hasChildren).map((row) => row.path));
}

function reveal(path: string): void {
  editor.revealPath(path);
}

/** Scrolls the panel to a product's row, opening what hides it. */
async function goToProduct(id: string): Promise<void> {
  const row = allRows.value.find((candidate) => candidate.productId === id);

  if (!row) return;
  filter.value = "";
  collapsed.value = new Set([...collapsed.value].filter((path) => !row.ancestors.includes(path)));
  hovered.value = id;
  await nextTick();
  root.value?.querySelector(`[data-row="${CSS.escape(row.path)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
}

// --- Adding ----------------------------------------------------------

const addText = ref("");
const addError = ref("");
const addInput = ref<HTMLInputElement | null>(null);

function submitAdd(): void {
  const result = addProduct(record.value, addText.value.split("/"));

  if (result.ok) {
    addText.value = "";
    addError.value = "";
    if (result.id) void goToProduct(result.id);
  } else {
    addError.value = result.error;
  }
}

/** Starts the quick add below a branch: its names are filled in. */
function addBelow(row: Row): void {
  const names = [...row.ancestors, row.path].map((path) => rowsByPath.value.get(path)?.name ?? "");

  addText.value = `${names.join(" / ")} / `;
  addError.value = "";
  close();
  addInput.value?.focus();
  addInput.value?.scrollIntoView({ block: "nearest" });
}

// --- Editing a row ---------------------------------------------------

type Action = "rename" | "combine" | "group" | "delete";

const matrix = computed(() => buildMatrix(record.value));

const detailName = ref("");
const detailCpe = ref("");
const detailPurls = ref("");
const detailOthers = ref<string[]>([]);
const detailError = ref("");

function loadDetails(row: Row): void {
  const details = productDetails(record.value, row.path);

  detailName.value = details.name;
  detailCpe.value = details.cpe;
  detailPurls.value = details.purls.join("\n");
  detailOthers.value = details.otherHelpers;
  detailError.value = "";
}

function saveDetails(row: Row): void {
  const result = setProductDetails(record.value, row.path, {
    name: detailName.value,
    cpe: detailCpe.value,
    purls: detailPurls.value.split("\n"),
  });

  detailError.value = result.ok ? "" : result.error;
}

// The product's status in each vulnerability.
function statuses(row: Row) {
  const cells = row.productId ? rowOf(matrix.value, row.productId) : [];

  return matrix.value.vulnerabilities.map((vulnerability, index) => ({ ...vulnerability, cell: cells[index]! }));
}

const open = ref<{ path: string; action: Action | null } | null>(null);
const formError = ref("");

const renameName = ref("");
const renameType = ref("");
const relation = ref<Relation>("installed_on");
const picked = ref<Set<string>>(new Set());
const pickFilter = ref("");
const groupChoice = ref("");
const groupSummary = ref("");

function close(): void {
  open.value = null;
}

function toggleEdit(row: Row): void {
  if (open.value?.path === row.path) {
    close();
    return;
  }
  if (row.productId) loadDetails(row);
  open.value = { path: row.path, action: null };
}

function choose(row: Row, action: Action): void {
  formError.value = "";
  picked.value = new Set();
  pickFilter.value = "";
  renameName.value = row.name;
  renameType.value = row.type;
  groupChoice.value = structure.value.groups[0]?.id ?? "";
  groupSummary.value = "";
  open.value = { path: row.path, action };
}

function isOpen(row: Row, action?: Action | null): boolean {
  return open.value?.path === row.path && (action === undefined || open.value.action === action);
}

// Products to pick from: everything defined except the row's own.
function pickable(row: Row) {
  return definedProducts(record.value)
    .filter((product) => product.id !== row.productId)
    .filter((product) => !pickFilter.value.trim() || `${product.name} ${product.id}`.toLowerCase().includes(pickFilter.value.trim().toLowerCase()));
}

function pick(id: string): void {
  const next = new Set(picked.value);

  if (!next.delete(id)) next.add(id);
  picked.value = next;
}

function submitRename(row: Row): void {
  const result = renameBranch(record.value, row.path, renameName.value, renameType.value);

  if (result.ok) {
    open.value = { path: row.path, action: null };
    if (row.productId) loadDetails(row);
  } else {
    formError.value = result.error;
  }
}

function submitCombine(row: Row): void {
  if (!row.productId || !picked.value.size) {
    formError.value = "Pick at least one product.";
    return;
  }
  combine(record.value, row.productId, relation.value, [...picked.value]);
  close();
}

function submitAddToGroup(row: Row): void {
  if (row.productId && groupChoice.value) addToGroup(record.value, groupChoice.value, row.productId);
  close();
}

function submitNewGroup(row: Row): void {
  const result = createGroup(record.value, groupSummary.value, [row.productId ?? "", ...picked.value].filter(Boolean));

  if (result.ok) close();
  else formError.value = result.error;
}

function impact(row: Row) {
  const ids = idsAt(record.value, row.path);
  const all = withCombinations(record.value, ids);

  return { products: ids.length, combinations: all.size - ids.length, vulnerabilities: vulnerabilitiesNaming(record.value, all) };
}

function submitDelete(row: Row): void {
  deleteAt(record.value, row.path);
  close();
}

function leaveGroup(row: Row, groupId: string): void {
  if (row.productId) removeFromGroup(record.value, groupId, row.productId);
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
</script>

<template>
  <section
    ref="root"
    class="products-panel"
    @mouseleave="hovered = null"
  >
    <header class="mb-3">
      <h2 class="h4">
        Products
      </h2>

      <p class="text-secondary mb-0">
        Build and edit the advisory's products. Combined products sit under the product they're
        built on, groups show as tags. Point at a product to see what it's connected to; use
        <span aria-hidden="true">⋯</span> to see a product's details and status and to change it.
      </p>
    </header>

    <!-- Quick add -->
    <form
      class="mb-3"
      @submit.prevent="submitAdd"
    >
      <label
        class="form-label small fw-semibold"
        for="products-add"
      >Add a product</label>
      <div class="input-group input-group-sm products-add">
        <input
          id="products-add"
          ref="addInput"
          v-model="addText"
          type="text"
          class="form-control"
          placeholder="Vendor / Product / Version, e.g. Example Company / Example Server / 4.3"
          :aria-invalid="Boolean(addError)"
          aria-describedby="products-add-help"
        >
        <button
          type="submit"
          class="btn btn-primary"
        >
          Add
        </button>
      </div>
      <div
        id="products-add-help"
        class="form-text"
        :class="{ 'text-danger': addError }"
      >
        {{ addError || "Existing vendors and products are reused; the product ID is made for you." }}
      </div>
    </form>

    <p
      v-if="isEmpty"
      class="text-secondary"
    >
      No products yet. Add the first one above.
    </p>

    <template v-else>
      <!-- IDs used but not defined (6.1.1) -->
      <details
        v-if="structure.undefinedIds.length"
        class="alert alert-warning small"
      >
        <summary>
          <strong>{{ plural(structure.undefinedIds.length, "product ID is", "product IDs are") }} used but not defined</strong>
          (6.1.1)
        </summary>
        <div class="d-flex flex-wrap gap-1 mt-2 products-missing">
          <span
            v-for="id in structure.undefinedIds"
            :key="id"
            class="badge text-bg-danger"
          >{{ id }}</span>
        </div>
      </details>

      <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
        <input
          v-model="filter"
          type="search"
          class="form-control form-control-sm w-auto"
          placeholder="Filter products"
          aria-label="Filter products"
        >
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          :disabled="filtering"
          @click="collapsed = new Set()"
        >
          Expand all
        </button>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          :disabled="filtering"
          @click="collapseAll"
        >
          Collapse all
        </button>
        <span class="text-secondary small ms-auto">
          {{ plural(productCount, "product") }}, {{ plural(structure.groups.length, "group") }}
        </span>
      </div>

      <!-- Groups: each one filters the tree to its products -->
      <div class="d-flex flex-wrap align-items-center gap-1 mb-2">
        <span class="small fw-semibold me-1">Groups</span>
        <button
          v-for="group in structure.groups"
          :key="group.id"
          type="button"
          class="badge rounded-pill products-group products-group-button"
          :class="[`products-group-${(groupsById.get(group.id)?.index ?? 0) % 6}`, { 'products-group-active': activeGroup === group.id }]"
          :aria-pressed="activeGroup === group.id"
          :title="`${group.id}: show its products`"
          @click="toggleGroup(group.id)"
        >
          <svg
          class="products-icon"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path :d="ICONS.group" /></svg>
          {{ group.summary || group.id }}
          <span class="products-group-count">{{ group.products.length }}</span>
        </button>
        <span
          v-if="!structure.groups.length"
          class="small text-secondary"
        >
          None yet. To make one, open a product with ⋯ and choose Group….
        </span>
      </div>

      <!-- The group shown -->
      <div
        v-if="shownGroup"
        class="products-group-bar mb-2"
      >
        <form
          class="d-flex flex-wrap align-items-end gap-2"
          @submit.prevent="saveGroupName"
        >
          <div>
            <label
              class="form-label small mb-1"
              for="products-group-name"
            >Summary of {{ shownGroup.id }}</label>
            <input
              id="products-group-name"
              v-model="groupName"
              type="text"
              class="form-control form-control-sm products-wide"
            >
          </div>
          <button
            type="submit"
            class="btn btn-primary btn-sm"
          >
            Save summary
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="confirmGroupDelete ? 'btn-danger' : 'btn-outline-danger'"
            @click="confirmGroupDelete ? deleteGroup() : (confirmGroupDelete = true)"
          >
            {{ confirmGroupDelete ? "Delete it" : "Delete group…" }}
          </button>
          <button
            type="button"
            class="btn btn-outline-secondary btn-sm"
            @click="activeGroup = null"
          >
            Show all products
          </button>
        </form>
        <p class="small text-secondary mb-0 mt-2">
          Showing its {{ plural(shownGroup.products.length, "product") }}.
          {{ plural(vulnerabilitiesUsingGroup(record, shownGroup.id), "vulnerability refers", "vulnerabilities refer") }} to the group.
          <template v-if="confirmGroupDelete">
            Deleting keeps the products and removes the group, and its references in the vulnerabilities.
          </template>
        </p>
      </div>

      <p class="small text-secondary mb-2 d-flex flex-wrap align-items-center gap-3">
        <span class="d-inline-flex align-items-center gap-1"><svg
          class="products-icon"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path :d="ICONS.folder" /></svg> branch</span>
        <span class="d-inline-flex align-items-center gap-1"><svg
          class="products-icon"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path :d="ICONS.product" /></svg> product</span>
        <span class="d-inline-flex align-items-center gap-1"><svg
          class="products-icon"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path :d="ICONS.combined" /></svg> combined product</span>
        <span>Greyed: no vulnerability names it.</span>
      </p>

      <div class="table-responsive">
        <table class="table table-sm align-middle products-table">
          <thead>
            <tr>
              <th scope="col">
                Name
              </th>
              <th
                scope="col"
                class="products-col-type"
              >
                Type
              </th>
              <th
                scope="col"
                class="products-col-id"
              >
                Product ID
              </th>
              <th
                scope="col"
                class="products-col-used"
              >
                Used in
              </th>
              <th
                scope="col"
                class="products-col-actions"
              >
                <span class="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>

          <tbody
            v-for="section in sections"
            :key="section.key"
          >
            <tr
              v-if="section.title"
              class="products-section"
            >
              <th
                colspan="5"
                scope="rowgroup"
              >
                {{ section.title }}
              </th>
            </tr>

            <template
              v-for="row in section.rows"
              :key="row.path"
            >
              <tr
                :data-row="row.path"
                :class="{
                  'products-related': row.productId && related.has(row.productId),
                  'products-unused': row.productId && !usageOf(row.productId).vulnerabilities,
                }"
                @mouseenter="hovered = row.productId ?? null"
              >
                <td>
                  <span
                    class="products-name-cell"
                    :style="{ paddingLeft: `${row.depth * 1.25}rem` }"
                  >
                    <button
                      v-if="row.hasChildren && !filtering"
                      type="button"
                      class="btn btn-link btn-sm p-0 text-reset products-toggle"
                      :aria-expanded="!collapsed.has(row.path)"
                      :aria-label="`${collapsed.has(row.path) ? 'Expand' : 'Collapse'} ${row.name}`"
                      @click="toggle(row)"
                    >
                      {{ collapsed.has(row.path) ? "▸" : "▾" }}
                    </button>
                    <span
                      v-else
                      class="products-toggle"
                    />

                    <svg
                      class="products-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    ><path :d="iconOf(row)" /></svg>

                    <button
                      type="button"
                      class="btn btn-link p-0 text-reset products-link products-name"
                      :class="{ 'fw-semibold': !row.productId }"
                      :title="`${row.productName ?? row.name}: show in the editor`"
                      @click="reveal(row.path)"
                      @focus="hovered = row.productId ?? null"
                    >
                      {{ row.name }}
                    </button>
                  </span>
                </td>

                <td>
                  <span class="badge bg-body-tertiary text-body border fw-normal">{{ typeOf(row) }}</span>
                </td>

                <td class="products-id">
                  <span
                    v-if="row.productId"
                    :title="row.productId"
                  >{{ row.productId }}</span>
                </td>

                <td class="small">
                  <div
                    v-if="row.productId"
                    class="d-flex flex-wrap align-items-center gap-1"
                  >
                    <span
                      v-if="usageOf(row.productId).vulnerabilities"
                      class="text-nowrap me-1"
                    >{{ plural(usageOf(row.productId).vulnerabilities, "vulnerability", "vulnerabilities") }}</span>

                    <span
                      v-for="groupId in usageOf(row.productId).groups"
                      :key="groupId"
                      class="badge rounded-pill products-group"
                      :class="`products-group-${(groupsById.get(groupId)?.index ?? 0) % 6}`"
                      :title="`Group ${groupId}`"
                    >
                      <svg
                        class="products-icon"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      ><path :d="ICONS.group" /></svg>
                      {{ groupsById.get(groupId)?.summary || groupId }}
                      <button
                        type="button"
                        class="btn-close products-group-remove"
                        :aria-label="`Remove ${row.name} from group ${groupsById.get(groupId)?.summary || groupId}`"
                        @click="leaveGroup(row, groupId)"
                      />
                    </span>

                    <button
                      v-for="chain in alsoIn(row)"
                      :key="chain.id"
                      type="button"
                      class="btn btn-link btn-sm p-0 products-link products-also"
                      :title="`Part of ${chain.name}: go there`"
                      @click="goToProduct(chain.id)"
                      @mouseenter.stop="hovered = chain.id"
                    >
                      <svg
                        class="products-icon"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      ><path :d="ICONS.combined" /></svg>
                      <span class="text-truncate">{{ chain.name }}</span>
                    </button>
                  </div>
                </td>

                <td class="text-end">
                  <button
                    type="button"
                    class="btn btn-outline-secondary btn-sm products-more"
                    :aria-expanded="isOpen(row)"
                    :aria-label="`Edit ${row.name}`"
                    @click="toggleEdit(row)"
                  >
                    ⋯
                  </button>
                </td>
              </tr>

              <!-- Editing the row -->
              <tr
                v-if="isOpen(row)"
                class="products-edit"
              >
                <td colspan="5">
                  <div
                    class="products-edit-box"
                    :style="{ marginLeft: `${row.depth * 1.25 + 1.5}rem` }"
                    @keydown.esc="close"
                  >
                    <!-- The product's details and status -->
                    <div
                      v-if="row.productId"
                      class="row g-4 mb-3"
                    >
                      <form
                        class="col-lg-7 d-flex flex-column gap-2"
                        @submit.prevent="saveDetails(row)"
                      >
                        <div>
                          <label
                            class="form-label small fw-semibold mb-1"
                            :for="`products-full-name-${row.path}`"
                          >Full product name</label>
                          <input
                            :id="`products-full-name-${row.path}`"
                            v-model="detailName"
                            type="text"
                            class="form-control form-control-sm"
                          >
                        </div>
                        <div>
                          <label
                            class="form-label small fw-semibold mb-1"
                            :for="`products-cpe-${row.path}`"
                          >CPE</label>
                          <input
                            :id="`products-cpe-${row.path}`"
                            v-model="detailCpe"
                            type="text"
                            class="form-control form-control-sm font-monospace"
                            placeholder="cpe:2.3:a:vendor:product:version:*:*:*:*:*:*:*"
                          >
                        </div>
                        <div>
                          <label
                            class="form-label small fw-semibold mb-1"
                            :for="`products-purls-${row.path}`"
                          >PURLs, one per line</label>
                          <textarea
                            :id="`products-purls-${row.path}`"
                            v-model="detailPurls"
                            class="form-control form-control-sm font-monospace"
                            rows="2"
                            placeholder="pkg:type/namespace/name@version"
                          />
                        </div>
                        <div class="d-flex flex-wrap align-items-center gap-2">
                          <button
                            type="submit"
                            class="btn btn-primary btn-sm"
                          >
                            Save details
                          </button>
                          <span class="small text-secondary">
                            ID <span class="font-monospace">{{ row.productId }}</span> stays.
                            <template v-if="detailOthers.length">
                              Also set: {{ detailOthers.join(", ").replace(/_/g, " ") }}
                              (<button
                                type="button"
                                class="btn btn-link btn-sm p-0 align-baseline products-link"
                                @click="reveal(row.path)"
                              >edit in the editor</button>).
                            </template>
                          </span>
                        </div>
                        <p
                          v-if="detailError"
                          class="text-danger small mb-0"
                          role="alert"
                        >
                          {{ detailError }}
                        </p>
                      </form>

                      <div class="col-lg-5">
                        <div class="small fw-semibold mb-1">
                          Status per vulnerability
                        </div>
                        <p
                          v-if="!statuses(row).length"
                          class="small text-secondary mb-0"
                        >
                          The advisory has no vulnerabilities yet.
                        </p>
                        <ul
                          v-else
                          class="list-unstyled small mb-0 d-flex flex-column gap-1"
                        >
                          <li
                            v-for="vulnerability in statuses(row)"
                            :key="vulnerability.index"
                            class="d-flex align-items-center gap-2"
                          >
                            <button
                              type="button"
                              class="btn btn-link btn-sm p-0 products-link text-truncate"
                              :title="`${vulnerability.label}: show the product status in the editor`"
                              @click="reveal(cellPath(vulnerability.cell, vulnerability.index))"
                            >
                              {{ vulnerability.label }}
                            </button>
                            <span
                              v-for="group in vulnerability.cell.groups"
                              :key="group"
                              class="badge fw-normal"
                              :class="vulnerability.cell.contradicting && group !== 'Recommended' ? 'text-bg-danger' : STATUS_TONES[group]"
                            >{{ group }}</span>
                            <span
                              v-if="!vulnerability.cell.groups.length"
                              class="text-secondary"
                            >not listed</span>
                          </li>
                        </ul>
                      </div>
                    </div>

                    <div class="d-flex flex-wrap gap-1 mb-2">
                      <button
                        v-if="row.kind === 'branch'"
                        type="button"
                        class="btn btn-sm"
                        :class="isOpen(row, 'rename') ? 'btn-secondary' : 'btn-outline-secondary'"
                        @click="choose(row, 'rename')"
                      >
                        Rename branch
                      </button>
                      <button
                        v-if="row.kind === 'branch' && !row.productId"
                        type="button"
                        class="btn btn-outline-secondary btn-sm"
                        @click="addBelow(row)"
                      >
                        Add below
                      </button>
                      <button
                        v-if="row.productId"
                        type="button"
                        class="btn btn-sm"
                        :class="isOpen(row, 'combine') ? 'btn-secondary' : 'btn-outline-secondary'"
                        @click="choose(row, 'combine')"
                      >
                        Combine with…
                      </button>
                      <button
                        v-if="row.productId"
                        type="button"
                        class="btn btn-sm"
                        :class="isOpen(row, 'group') ? 'btn-secondary' : 'btn-outline-secondary'"
                        @click="choose(row, 'group')"
                      >
                        Group…
                      </button>
                      <button
                        type="button"
                        class="btn btn-outline-secondary btn-sm"
                        @click="reveal(row.path)"
                      >
                        Show in editor
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm"
                        :class="isOpen(row, 'delete') ? 'btn-danger' : 'btn-outline-danger'"
                        @click="choose(row, 'delete')"
                      >
                        Delete…
                      </button>
                    </div>

                    <!-- Rename -->
                    <form
                      v-if="isOpen(row, 'rename')"
                      class="d-flex flex-wrap align-items-end gap-2"
                      @submit.prevent="submitRename(row)"
                    >
                      <div>
                        <label
                          class="form-label small mb-1"
                          :for="`products-name-${row.path}`"
                        >Name</label>
                        <input
                          :id="`products-name-${row.path}`"
                          v-model="renameName"
                          type="text"
                          class="form-control form-control-sm products-wide"
                        >
                      </div>
                      <div>
                        <label
                          class="form-label small mb-1"
                          :for="`products-type-${row.path}`"
                        >Type</label>
                        <select
                          :id="`products-type-${row.path}`"
                          v-model="renameType"
                          class="form-select form-select-sm"
                        >
                          <option
                            v-for="(label, category) in BRANCH_TYPES"
                            :key="category"
                            :value="category"
                          >
                            {{ label }}
                          </option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        class="btn btn-primary btn-sm"
                      >
                        Save name
                      </button>
                      <p class="form-text w-100 mb-0">
                        Product names below that were made from the branch names change along; the product IDs stay.
                      </p>
                    </form>

                    <!-- Combine -->
                    <form
                      v-else-if="isOpen(row, 'combine')"
                      @submit.prevent="submitCombine(row)"
                    >
                      <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                        <span class="fw-semibold">{{ row.productName ?? row.name }}</span>
                        <label
                          class="visually-hidden"
                          :for="`products-relation-${row.path}`"
                        >Relation</label>
                        <select
                          :id="`products-relation-${row.path}`"
                          v-model="relation"
                          class="form-select form-select-sm w-auto"
                        >
                          <option
                            v-for="option in RELATIONS"
                            :key="option"
                            :value="option"
                          >
                            {{ RELATION_LABELS[option] }}
                          </option>
                        </select>
                        <span class="text-secondary">… each product you pick:</span>
                      </div>

                      <input
                        v-model="pickFilter"
                        type="search"
                        class="form-control form-control-sm mb-1 products-wide"
                        placeholder="Filter"
                        aria-label="Filter the products to pick"
                      >
                      <div class="products-pick">
                        <div
                          v-for="product in pickable(row)"
                          :key="product.id"
                          class="form-check"
                        >
                          <input
                            :id="`products-pick-${row.path}-${product.id}`"
                            class="form-check-input"
                            type="checkbox"
                            :checked="picked.has(product.id)"
                            @change="pick(product.id)"
                          >
                          <label
                            class="form-check-label"
                            :for="`products-pick-${row.path}-${product.id}`"
                          >
                            {{ product.name }}
                            <span class="products-id ms-1">{{ product.id }}</span>
                          </label>
                        </div>
                      </div>

                      <button
                        type="submit"
                        class="btn btn-primary btn-sm mt-2"
                      >
                        Add {{ plural(picked.size, "combined product") }}
                      </button>
                    </form>

                    <!-- Groups -->
                    <div
                      v-else-if="isOpen(row, 'group')"
                      class="d-flex flex-column gap-3"
                    >
                      <form
                        v-if="structure.groups.length"
                        class="d-flex flex-wrap align-items-end gap-2"
                        @submit.prevent="submitAddToGroup(row)"
                      >
                        <div>
                          <label
                            class="form-label small mb-1"
                            :for="`products-group-${row.path}`"
                          >Add to a group</label>
                          <select
                            :id="`products-group-${row.path}`"
                            v-model="groupChoice"
                            class="form-select form-select-sm"
                          >
                            <option
                              v-for="group in structure.groups"
                              :key="group.id"
                              :value="group.id"
                              :disabled="usageOf(row.productId).groups.includes(group.id)"
                            >
                              {{ group.summary || group.id }}
                            </option>
                          </select>
                        </div>
                        <button
                          type="submit"
                          class="btn btn-primary btn-sm"
                        >
                          Add to group
                        </button>
                      </form>

                      <form @submit.prevent="submitNewGroup(row)">
                        <label
                          class="form-label small mb-1"
                          :for="`products-summary-${row.path}`"
                        >New group with {{ row.productName ?? row.name }} and the products you pick</label>
                        <input
                          :id="`products-summary-${row.path}`"
                          v-model="groupSummary"
                          type="text"
                          class="form-control form-control-sm mb-1 products-wide"
                          placeholder="Summary, e.g. All Example Server versions"
                        >
                        <input
                          v-model="pickFilter"
                          type="search"
                          class="form-control form-control-sm mb-1 products-wide"
                          placeholder="Filter"
                          aria-label="Filter the products to pick"
                        >
                        <div class="products-pick">
                          <div
                            v-for="product in pickable(row)"
                            :key="product.id"
                            class="form-check"
                          >
                            <input
                              :id="`products-member-${row.path}-${product.id}`"
                              class="form-check-input"
                              type="checkbox"
                              :checked="picked.has(product.id)"
                              @change="pick(product.id)"
                            >
                            <label
                              class="form-check-label"
                              :for="`products-member-${row.path}-${product.id}`"
                            >
                              {{ product.name }}
                              <span class="products-id ms-1">{{ product.id }}</span>
                            </label>
                          </div>
                        </div>
                        <button
                          type="submit"
                          class="btn btn-primary btn-sm mt-2"
                        >
                          Create group
                        </button>
                      </form>
                    </div>

                    <!-- Delete -->
                    <div v-else-if="isOpen(row, 'delete')">
                      <p class="mb-2">
                        Deletes {{ plural(impact(row).products, "product") }}<template v-if="impact(row).combinations">
                          and {{ plural(impact(row).combinations, "combined product") }} built on them</template><template v-if="impact(row).vulnerabilities">.
                          {{ plural(impact(row).vulnerabilities, "vulnerability names", "vulnerabilities name") }} them: those
                          references, and remediations, flags and scores only about them, are removed too</template>.
                        Groups left with one product are removed.
                      </p>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        @click="submitDelete(row)"
                      >
                        Delete
                      </button>
                    </div>

                    <p
                      v-if="formError"
                      class="text-danger small mt-2 mb-0"
                      role="alert"
                    >
                      {{ formError }}
                    </p>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <p
        v-if="!sections.length"
        class="text-secondary"
      >
        No product matches.
      </p>
    </template>
  </section>
</template>
