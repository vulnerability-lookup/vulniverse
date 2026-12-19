import {
  definedProducts,
} from "../product-matrix/matrix";

import {
  list,
  STATUS_KEYS,
  text,
} from "./structure";

/*
 * Changes to a CSAF product tree, made in place on the record. Product
 * IDs are generated once and never change, so renaming touches nothing
 * else; deleting removes every reference to what it deletes, and keeps
 * the tree valid (no empty lists, groups of at least two).
 */

type JsonObject = Record<string, unknown>;

export type EditResult = { ok: true; id?: string } | { ok: false; error: string };

// Branch categories by depth for the quick add: vendor, product, version.
const CATEGORY_BY_DEPTH = ["vendor", "product_name"];
const DEEPER_CATEGORY = "product_version";

export const RELATIONS = [
  "installed_on",
  "default_component_of",
  "optional_component_of",
  "external_component_of",
  "installed_with",
] as const;

export type Relation = typeof RELATIONS[number];

// Lists under a vulnerability whose entries say nothing without a product
// (6.1.29 remediations, 6.1.32 flags, metrics need products): such an
// entry goes when its last product does. Others only lose the reference.
const NEEDS_PRODUCTS = new Set(["remediations", "flags", "metrics", "first_known_exploitation_dates"]);


function tree(advisory: JsonObject): JsonObject {
  if (!advisory.product_tree || typeof advisory.product_tree !== "object") {
    advisory.product_tree = {};
  }
  return advisory.product_tree as JsonObject;
}


function at(advisory: JsonObject, path: string): JsonObject | undefined {
  let value: unknown = advisory;

  for (const key of path.split(".")) {
    value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  }
  return value && typeof value === "object" ? value as JsonObject : undefined;
}


function slug(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9.]+/g, "-").replace(/^-+|-+$/g, "") || "PRODUCT";
}


/** A product or group ID made from the text, unused in the document. */
export function uniqueId(advisory: JsonObject, base: string): string {
  const taken = new Set([
    ...definedProducts(advisory).map((product) => product.id),
    ...list(tree(advisory).product_groups).map((group) => text(group.group_id)),
  ]);
  const id = slug(base);
  let candidate = id;

  for (let n = 2; taken.has(candidate); n += 1) {
    candidate = `${id}-${n}`;
  }
  return candidate;
}


/**
 * Adds a product from its branch names, e.g. ["Example Company",
 * "Example Server", "4.2"]: existing branches with those names are
 * reused, missing ones created (vendor, product name, then versions).
 */
export function addProduct(advisory: JsonObject, segments: string[]): EditResult {
  const names = segments.map((segment) => segment.trim()).filter(Boolean);

  if (!names.length) {
    return { ok: false, error: "Enter a name, e.g. Vendor / Product / Version." };
  }

  // Check the whole way first, so a refused add changes nothing.
  let level = list(tree(advisory).branches);

  for (const [depth, name] of names.entries()) {
    const branch = level.find((candidate) => text(candidate.name) === name);

    if (!branch) break;
    if (branch.product && depth < names.length - 1) {
      return { ok: false, error: `“${name}” is a product, so nothing can go below it.` };
    }
    if (depth === names.length - 1) {
      return branch.product
        ? { ok: false, error: `“${names.join(" / ")}” already exists.` }
        : { ok: false, error: `“${name}” already has entries below it: add one more level.` };
    }
    level = list(branch.branches);
  }

  let holder = tree(advisory);

  for (const [depth, name] of names.entries()) {
    if (!Array.isArray(holder.branches)) holder.branches = [];
    const branches = holder.branches as JsonObject[];
    let branch = branches.find((candidate) => text(candidate.name) === name);

    if (!branch) {
      branch = { category: CATEGORY_BY_DEPTH[depth] ?? DEEPER_CATEGORY, name };
      branches.push(branch);
    }
    holder = branch;
  }

  const id = uniqueId(advisory, names.slice(-2).join(" "));

  holder.product = { name: names.join(" "), product_id: id };
  return { ok: true, id };
}


/** The names of the branches down to the one at the path, outermost first. */
function branchNames(advisory: JsonObject, path: string): string[] {
  const parts = path.split(".");
  const names: string[] = [];

  // product_tree.branches.0 / .branches.1 / …: every second part is an index.
  for (let end = 3; end <= parts.length; end += 2) {
    names.push(text(at(advisory, parts.slice(0, end).join("."))?.name));
  }
  return names;
}


/**
 * Renames the branch at the path and sets its category. Full product
 * names below it that were made from the branch names follow along;
 * names written by hand stay.
 */
export function renameBranch(advisory: JsonObject, path: string, name: string, category: string): EditResult {
  const branch = at(advisory, path);
  const wanted = name.trim();

  if (!branch) return { ok: false, error: "That branch no longer exists." };
  if (!wanted) return { ok: false, error: "Enter a name." };

  const before = branchNames(advisory, path);
  const after = [...before.slice(0, -1), wanted];
  const follow = (node: JsonObject, old: string[], fresh: string[]) => {
    const product = node.product as JsonObject | undefined;

    if (product && text(product.name) === old.join(" ")) product.name = fresh.join(" ");
    for (const child of list(node.branches)) {
      follow(child, [...old, text(child.name)], [...fresh, text(child.name)]);
    }
  };

  follow(branch, before, after);
  branch.name = wanted;
  branch.category = category;
  return { ok: true };
}


/** The full_product_name at the path: a branch's product, a full product name, or a product path's. */
export function productAt(advisory: JsonObject, path: string): JsonObject | undefined {
  const entry = at(advisory, path);
  const product = path.includes("product_paths") ? entry?.full_product_name
    : path.includes("full_product_names") ? entry
      : entry?.product;

  return product && typeof product === "object" ? product as JsonObject : undefined;
}


export interface ProductDetails {
  name: string;
  cpe: string;
  purls: string[];
}

export function productDetails(advisory: JsonObject, path: string): ProductDetails & { otherHelpers: string[] } {
  const product = productAt(advisory, path) ?? {};
  const helper = (product.product_identification_helper ?? {}) as JsonObject;

  return {
    name: text(product.name),
    cpe: text(helper.cpe),
    purls: (Array.isArray(helper.purls) ? helper.purls : []).map(text).filter(Boolean),
    otherHelpers: Object.keys(helper).filter((key) => key !== "cpe" && key !== "purls"),
  };
}


/**
 * Sets the product's full name, CPE and PURLs; empty ones are removed.
 * Other identification helpers (hashes, SKUs …) stay as they are.
 */
export function setProductDetails(advisory: JsonObject, path: string, details: ProductDetails): EditResult {
  const product = productAt(advisory, path);
  const name = details.name.trim();
  const cpe = details.cpe.trim();
  const purls = [...new Set(details.purls.map((purl) => purl.trim()).filter(Boolean))];

  if (!product) return { ok: false, error: "That product no longer exists." };
  if (!name) return { ok: false, error: "Enter a name." };
  if (cpe && !/^cpe:(2\.3:|\/)/.test(cpe)) return { ok: false, error: "A CPE starts with cpe:2.3: (or cpe:/ for CPE 2.2)." };

  const badPurl = purls.find((purl) => !purl.startsWith("pkg:"));

  if (badPurl) return { ok: false, error: `“${badPurl}” is not a PURL: they start with pkg:.` };

  const helper = { ...(product.product_identification_helper ?? {}) as JsonObject };

  if (cpe) helper.cpe = cpe;
  else delete helper.cpe;
  if (purls.length) helper.purls = purls;
  else delete helper.purls;

  product.name = name;
  if (Object.keys(helper).length) product.product_identification_helper = helper;
  else delete product.product_identification_helper;
  return { ok: true };
}


/** The product IDs defined at the path: a branch's whole subtree, or one product. */
export function idsAt(advisory: JsonObject, path: string): string[] {
  const entry = at(advisory, path);

  if (!entry) return [];
  if (path.includes("product_paths")) return [text((entry.full_product_name as JsonObject | undefined)?.product_id)].filter(Boolean);
  if (path.includes("full_product_names")) return [text(entry.product_id)].filter(Boolean);

  const ids: string[] = [];
  const collect = (node: JsonObject) => {
    const id = text((node.product as JsonObject | undefined)?.product_id);

    if (id) ids.push(id);
    list(node.branches).forEach(collect);
  };

  collect(entry);
  return ids;
}


/** The IDs plus every combined product built on any of them, transitively. */
export function withCombinations(advisory: JsonObject, ids: Iterable<string>): Set<string> {
  const all = new Set(ids);
  const paths = list(tree(advisory).product_paths);

  for (let grew = true; grew;) {
    grew = false;
    for (const path of paths) {
      const id = text((path.full_product_name as JsonObject | undefined)?.product_id);
      const parts = [path.beginning_product_reference, ...list(path.subpaths).map((step) => step.next_product_reference)];

      if (id && !all.has(id) && parts.some((part) => all.has(text(part)))) {
        all.add(id);
        grew = true;
      }
    }
  }
  return all;
}


/** How many vulnerabilities give any of the products a status. */
export function vulnerabilitiesNaming(advisory: JsonObject, ids: Set<string>): number {
  return list(advisory.vulnerabilities).filter((vulnerability) => {
    const status = (vulnerability.product_status ?? {}) as JsonObject;

    return STATUS_KEYS.some((key) => Array.isArray(status[key]) && (status[key] as unknown[]).some((id) => ids.has(text(id))));
  }).length;
}


function without(value: unknown, gone: Set<string>): unknown[] {
  return Array.isArray(value) ? value.filter((id) => !gone.has(text(id))) : [];
}


// Removes the product and group IDs from every list in the vulnerabilities.
function scrubVulnerabilities(advisory: JsonObject, products: Set<string>, groups: Set<string>): void {
  for (const vulnerability of list(advisory.vulnerabilities)) {
    const status = vulnerability.product_status as JsonObject | undefined;

    if (status && typeof status === "object") {
      for (const key of STATUS_KEYS) {
        if (!Array.isArray(status[key])) continue;
        status[key] = without(status[key], products);
        if (!(status[key] as unknown[]).length) delete status[key];
      }
      if (!Object.keys(status).length) delete vulnerability.product_status;
    }

    for (const [key, value] of Object.entries(vulnerability)) {
      if (key === "product_status" || !Array.isArray(value)) continue;

      const kept = list(value).filter((entry) => {
        const referred = ["product_ids", "products", "group_ids"].some((field) => Array.isArray(entry[field]) && (entry[field] as unknown[]).length);

        for (const field of ["product_ids", "products", "group_ids"]) {
          if (!Array.isArray(entry[field])) continue;
          entry[field] = without(entry[field], field === "group_ids" ? groups : products);
          if (!(entry[field] as unknown[]).length) delete entry[field];
        }

        const stillRefers = ["product_ids", "products", "group_ids"].some((field) => field in entry);

        return !(referred && !stillRefers && NEEDS_PRODUCTS.has(key));
      });

      if (kept.length !== value.length) {
        if (kept.length) vulnerability[key] = kept;
        else delete vulnerability[key];
      }
    }
  }
}


/** Removes the groups and every reference to them. */
export function removeGroups(advisory: JsonObject, gone: Set<string>): void {
  if (!gone.size) return;

  const product = tree(advisory);
  const kept = list(product.product_groups).filter((group) => !gone.has(text(group.group_id)));

  if (kept.length) product.product_groups = kept;
  else delete product.product_groups;
  scrubVulnerabilities(advisory, new Set(), gone);
}


/**
 * Deletes the products and everything built on them (combined products),
 * and removes them from groups and vulnerabilities. Branches left
 * without products go too; groups left with fewer than two products are
 * removed. Returns the IDs that were deleted.
 */
export function deleteProducts(advisory: JsonObject, ids: Iterable<string>): Set<string> {
  const gone = withCombinations(advisory, ids);
  const product = tree(advisory);

  const prune = (branches: JsonObject[]): JsonObject[] => branches.filter((branch) => {
    if (branch.product) return !gone.has(text((branch.product as JsonObject).product_id));
    if (!Array.isArray(branch.branches)) return true;
    branch.branches = prune(list(branch.branches));
    return (branch.branches as JsonObject[]).length > 0;
  });

  const keep = (key: string, entries: JsonObject[]) => {
    if (entries.length) product[key] = entries;
    else delete product[key];
  };

  if (Array.isArray(product.branches)) keep("branches", prune(list(product.branches)));
  if (Array.isArray(product.full_product_names)) {
    keep("full_product_names", list(product.full_product_names).filter((entry) => !gone.has(text(entry.product_id))));
  }
  if (Array.isArray(product.product_paths)) {
    keep("product_paths", list(product.product_paths).filter((entry) => !gone.has(text((entry.full_product_name as JsonObject | undefined)?.product_id))));
  }

  const smallGroups = new Set<string>();

  for (const group of list(product.product_groups)) {
    group.product_ids = without(group.product_ids, gone);
    if ((group.product_ids as unknown[]).length < 2) smallGroups.add(text(group.group_id));
  }

  scrubVulnerabilities(advisory, gone, new Set());
  removeGroups(advisory, smallGroups);
  return gone;
}


/** Deletes what is defined at the path: a branch with its subtree, or one product. */
export function deleteAt(advisory: JsonObject, path: string): Set<string> {
  const ids = idsAt(advisory, path);

  if (ids.length) return deleteProducts(advisory, ids);

  // A branch without products (not valid, but possible): just drop it.
  const parts = path.split(".");
  const parent = at(advisory, parts.slice(0, -1).join("."));

  if (Array.isArray(parent)) parent.splice(Number(parts[parts.length - 1]), 1);
  return new Set();
}


function nameOf(advisory: JsonObject, id: string): string {
  return definedProducts(advisory).find((product) => product.id === id)?.name ?? id;
}


/**
 * Combines the product with each of the others: one product path each,
 * e.g. "Agent 0.8.14 installed on Server 4.2". Existing combinations
 * are skipped. Returns how many were added.
 */
export function combine(advisory: JsonObject, id: string, relation: Relation, others: string[]): number {
  const product = tree(advisory);
  const paths = Array.isArray(product.product_paths) ? product.product_paths as JsonObject[] : [];
  let added = 0;

  for (const other of others) {
    const exists = paths.some((path) => text(path.beginning_product_reference) === id
      && list(path.subpaths).length === 1
      && text(list(path.subpaths)[0]!.category) === relation
      && text(list(path.subpaths)[0]!.next_product_reference) === other);

    if (other === id || exists) continue;

    const words = relation.replace(/_/g, " ");

    paths.push({
      beginning_product_reference: id,
      full_product_name: {
        name: `${nameOf(advisory, id)} ${words} ${nameOf(advisory, other)}`,
        product_id: uniqueId(advisory, `${id} ${words} ${other}`),
      },
      subpaths: [{ category: relation, next_product_reference: other }],
    });
    product.product_paths = paths;
    added += 1;
  }
  return added;
}


/** A new group of at least two products. */
export function createGroup(advisory: JsonObject, summary: string, ids: string[]): EditResult {
  const members = [...new Set(ids)];

  if (members.length < 2) return { ok: false, error: "A group needs at least two products." };

  const product = tree(advisory);
  const id = uniqueId(advisory, `GROUP ${summary || members.join(" ")}`);

  product.product_groups = [
    ...list(product.product_groups),
    { group_id: id, ...(summary.trim() ? { summary: summary.trim() } : {}), product_ids: members },
  ];
  return { ok: true, id };
}


export function addToGroup(advisory: JsonObject, groupId: string, id: string): void {
  const group = list(tree(advisory).product_groups).find((candidate) => text(candidate.group_id) === groupId);

  if (group && !without(group.product_ids, new Set()).includes(id)) {
    group.product_ids = [...without(group.product_ids, new Set()), id];
  }
}


/** Takes the product out of the group; a group left with one product is removed. */
export function removeFromGroup(advisory: JsonObject, groupId: string, id: string): void {
  const group = list(tree(advisory).product_groups).find((candidate) => text(candidate.group_id) === groupId);

  if (!group) return;
  group.product_ids = without(group.product_ids, new Set([id]));
  if ((group.product_ids as unknown[]).length < 2) removeGroups(advisory, new Set([groupId]));
}


export function renameGroup(advisory: JsonObject, groupId: string, summary: string): void {
  const group = list(tree(advisory).product_groups).find((candidate) => text(candidate.group_id) === groupId);

  if (!group) return;
  if (summary.trim()) group.summary = summary.trim();
  else delete group.summary;
}


/** How many vulnerabilities refer to the group (in group_ids). */
export function vulnerabilitiesUsingGroup(advisory: JsonObject, groupId: string): number {
  const uses = (value: unknown): boolean => Array.isArray(value)
    ? value.some(uses)
    : Boolean(value) && typeof value === "object" && Object.entries(value as JsonObject).some(([key, item]) =>
      key === "group_ids" ? Array.isArray(item) && item.includes(groupId) : uses(item));

  return list(advisory.vulnerabilities).filter(uses).length;
}
