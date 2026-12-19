import {
  definedProducts,
} from "../product-matrix/matrix";

/*
 * A CSAF product tree as one outline: the branches, with each combined
 * product (product path) nested under the product it is built on, then
 * the products without a branch. Groups and where else a product is used
 * are kept per product. Every row carries its editor data path.
 */

type JsonObject = Record<string, unknown>;

export interface Row {
  // The row's data path; unique, so also the row's key.
  path: string;
  kind: "branch" | "product" | "combination";
  depth: number;
  // Paths of the enclosing rows, outermost first.
  ancestors: string[];
  // Branch category, or for a combination the relation of its last step.
  type: string;
  name: string;
  productId?: string;
  // The product's full name, when it differs from the row's name.
  productName?: string;
  hasChildren: boolean;
}

export interface ChainLink {
  id: string;
  name: string;
  // Where the product is defined; absent when it isn't (6.1.1).
  path?: string;
}

export interface Chain {
  id: string;
  name: string;
  path: string;
  start: ChainLink;
  // Each relationship and the product it leads to, in order.
  steps: { relation: string; product: ChainLink }[];
  // The product it is shown under: what it is installed on or a
  // component of; for "installed with", the product that gets the addition.
  anchor: string;
}

export interface Group {
  id: string;
  summary: string;
  path: string;
  products: ChainLink[];
}

export interface Usage {
  // Combined products it takes part in (as start, step or the combined
  // product itself), groups it belongs to, and how many vulnerabilities
  // give it a product status.
  chains: string[];
  groups: string[];
  vulnerabilities: number;
}

export interface ProductStructure {
  // Branches, with combinations under their products.
  tree: Row[];
  // Full product names, with combinations under them.
  others: Row[];
  // Combinations whose anchor isn't shown above (undefined, or a loop).
  loose: Row[];
  chains: Chain[];
  groups: Group[];
  usage: Map<string, Usage>;
  // Product IDs the document uses (vulnerabilities, groups, product
  // paths) that the product tree doesn't define (6.1.1), sorted.
  undefinedIds: string[];
}

export const STATUS_KEYS = [
  "first_affected", "known_affected", "last_affected", "known_not_affected",
  "first_fixed", "fixed", "recommended", "under_investigation", "unknown",
];

// Where a document uses product IDs: product status lists, product_ids
// of remediations, threats, flags, notes, IDs and dates, metrics'
// products, and product groups.
export const REFERENCE_KEYS = new Set([...STATUS_KEYS, "product_ids", "products"]);


function collectReferences(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectReferences(item, into));
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (REFERENCE_KEYS.has(key) && Array.isArray(item)) {
        item.forEach((id) => typeof id === "string" && id && into.add(id));
      } else {
        collectReferences(item, into);
      }
    }
  }
}


export function list(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter((item): item is JsonObject => typeof item === "object" && item !== null)
    : [];
}


export function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}


export function buildStructure(advisory: JsonObject): ProductStructure {
  const tree = (advisory.product_tree ?? {}) as JsonObject;
  const defined = new Map(definedProducts(advisory).map((product) => [product.id, product]));
  const link = (id: unknown): ChainLink => {
    const key = text(id);
    const product = defined.get(key);

    return product?.path ? { id: key, name: product.name, path: product.path } : { id: key, name: key || "(no ID)" };
  };

  const chains: Chain[] = list(tree.product_paths).map((path, index) => {
    const product = (path.full_product_name ?? {}) as JsonObject;
    const start = link(path.beginning_product_reference);
    const steps = list(path.subpaths).map((subpath) => ({
      relation: text(subpath.category),
      product: link(subpath.next_product_reference),
    }));
    const last = steps[steps.length - 1];
    const beforeLast = steps.length > 1 ? steps[steps.length - 2]!.product : start;

    return {
      id: text(product.product_id),
      name: text(product.name) || text(product.product_id),
      path: `product_tree.product_paths.${index}`,
      start,
      steps,
      anchor: !last ? start.id : last.relation === "installed_with" ? beforeLast.id : last.product.id,
    };
  });

  // Combinations under the product they're anchored to, recursively (a
  // combination can itself be part of one); each is placed once.
  const byAnchor = new Map<string, Chain[]>();

  for (const chain of chains) {
    byAnchor.set(chain.anchor, [...(byAnchor.get(chain.anchor) ?? []), chain]);
  }

  const placed = new Set<string>();
  const combinationsUnder = (id: string | undefined, depth: number, ancestors: string[], into: Row[]) => {
    for (const chain of (id && byAnchor.get(id)) || []) {
      if (placed.has(chain.path)) continue;
      placed.add(chain.path);

      const row: Row = {
        path: chain.path,
        kind: "combination",
        depth,
        ancestors,
        type: chain.steps[chain.steps.length - 1]?.relation ?? "",
        name: chain.name || "(no name)",
        ...(chain.id ? { productId: chain.id } : {}),
        hasChildren: false,
      };

      into.push(row);
      const before = into.length;

      combinationsUnder(chain.id, depth + 1, [...ancestors, chain.path], into);
      row.hasChildren = into.length > before;
    }
  };

  const rows: Row[] = [];
  const walk = (branches: unknown, path: string, ancestors: string[]) => {
    list(branches).forEach((branch, index) => {
      const here = `${path}.${index}`;
      const product = (branch.product ?? {}) as JsonObject;
      const productId = text(product.product_id);
      const productName = text(product.name);
      const row: Row = {
        path: here,
        kind: "branch",
        depth: ancestors.length,
        ancestors,
        type: text(branch.category),
        name: text(branch.name) || "(no name)",
        ...(productId ? { productId } : {}),
        ...(productName && productName !== text(branch.name) ? { productName } : {}),
        hasChildren: false,
      };

      rows.push(row);
      const before = rows.length;

      walk(branch.branches, `${here}.branches`, [...ancestors, here]);
      combinationsUnder(productId, ancestors.length + 1, [...ancestors, here], rows);
      row.hasChildren = rows.length > before;
    });
  };

  walk(tree.branches, "product_tree.branches", []);

  const others: Row[] = [];

  list(tree.full_product_names).forEach((product, index) => {
    const id = text(product.product_id);
    const row: Row = {
      path: `product_tree.full_product_names.${index}`,
      kind: "product",
      depth: 0,
      ancestors: [],
      type: "full_product_name",
      name: text(product.name) || id || "(no name)",
      ...(id ? { productId: id } : {}),
      hasChildren: false,
    };

    others.push(row);
    const before = others.length;

    combinationsUnder(id, 1, [row.path], others);
    row.hasChildren = others.length > before;
  });

  const loose: Row[] = [];

  for (const chain of chains) {
    if (placed.has(chain.path)) continue;
    // Shown on its own, with whatever is built on it below.
    byAnchor.set(`\u0000${chain.path}`, [chain]);
    combinationsUnder(`\u0000${chain.path}`, 0, [], loose);
  }

  const groups: Group[] = list(tree.product_groups).map((group, index) => ({
    id: text(group.group_id),
    summary: text(group.summary),
    path: `product_tree.product_groups.${index}`,
    products: (Array.isArray(group.product_ids) ? group.product_ids : []).map(link),
  }));

  const usage = new Map<string, Usage>();
  const use = (id: string) => {
    if (!usage.has(id)) usage.set(id, { chains: [], groups: [], vulnerabilities: 0 });
    return usage.get(id)!;
  };

  for (const chain of chains) {
    for (const id of new Set([chain.id, chain.start.id, ...chain.steps.map((step) => step.product.id)])) {
      if (id) use(id).chains.push(chain.id);
    }
  }
  for (const group of groups) {
    for (const product of group.products) {
      if (product.id) use(product.id).groups.push(group.id);
    }
  }

  for (const vulnerability of list(advisory.vulnerabilities)) {
    const status = (vulnerability.product_status ?? {}) as JsonObject;
    const named = new Set(STATUS_KEYS.flatMap((key) => (Array.isArray(status[key]) ? status[key] as unknown[] : [])));

    for (const id of named) {
      if (typeof id === "string" && id) use(id).vulnerabilities += 1;
    }
  }

  const referenced = new Set<string>();

  collectReferences(advisory.vulnerabilities, referenced);
  collectReferences(tree.product_groups, referenced);
  for (const chain of chains) {
    [chain.start, ...chain.steps.map((step) => step.product)].forEach((product) => product.id && referenced.add(product.id));
  }

  return {
    tree: rows,
    others,
    loose,
    chains,
    groups,
    usage,
    undefinedIds: [...referenced].filter((id) => !defined.get(id)?.path).sort(),
  };
}
