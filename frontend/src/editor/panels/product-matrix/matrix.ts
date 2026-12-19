import {
  productEntries,
} from "../vulnerability-records/merge";

/*
 * The product status of every vulnerability of a CSAF advisory, as a
 * matrix: one row per product, one cell per vulnerability. Products come
 * from the product tree (branches, full product names, product paths);
 * IDs only the status lists name are kept too, marked as undefined.
 */

type JsonObject = Record<string, unknown>;

export type StatusGroup =
  | "Affected"
  | "Not affected"
  | "Fixed"
  | "Investigating"
  | "Recommended"
  | "Unknown";

// The CSAF lists, in spec order, and how the matrix shows them.
const GROUPS: [string, StatusGroup][] = [
  ["first_affected", "Affected"],
  ["known_affected", "Affected"],
  ["last_affected", "Affected"],
  ["known_not_affected", "Not affected"],
  ["first_fixed", "Fixed"],
  ["fixed", "Fixed"],
  ["recommended", "Recommended"],
  ["under_investigation", "Investigating"],
  ["unknown", "Unknown"],
];

// What the status filter offers: the groups, and "Not listed" for a
// product a vulnerability doesn't list at all.
export type StatusFilter = StatusGroup | "Not listed";

// Signal colours as in the preview (common/tones.ts): affected red,
// fixed and not affected green, the rest neutral.
export const STATUS_TONES: Record<StatusGroup, string> = {
  "Affected": "bg-danger-subtle text-danger-emphasis border border-danger-subtle",
  "Fixed": "bg-success-subtle text-success-emphasis border border-success-subtle",
  "Not affected": "bg-success-subtle text-success-emphasis border border-success-subtle",
  "Investigating": "bg-body-tertiary text-body border",
  "Recommended": "bg-body-tertiary text-body border",
  "Unknown": "bg-body-tertiary text-body border",
};

export const STATUS_FILTERS: StatusFilter[] = [
  "Affected",
  "Fixed",
  "Not affected",
  "Investigating",
  "Recommended",
  "Unknown",
  "Not listed",
];

export interface MatrixProduct {
  id: string;
  name: string;
  // Where the product is defined, as an editor data path
  // ("product_tree.branches.0.branches.1"); absent when undefined.
  path?: string;
  // Named in a status list but not defined in the product tree (6.1.1).
  undefined?: true;
}

export interface MatrixVulnerability {
  index: number;
  label: string;
}

export interface MatrixCell {
  // Distinct groups, in spec order; empty when the product isn't listed.
  groups: StatusGroup[];
  // The CSAF lists it is in, e.g. ["known_affected"].
  lists: string[];
  // In more than one group that excludes the others (6.1.6); "Recommended"
  // goes with any of them.
  contradicting: boolean;
}

export interface Matrix {
  products: MatrixProduct[];
  vulnerabilities: MatrixVulnerability[];
  // cells[product id][vulnerability index]
  cells: Map<string, MatrixCell[]>;
}


function list(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter((item): item is JsonObject => typeof item === "object" && item !== null)
    : [];
}


function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}


function vulnerabilityLabel(vulnerability: JsonObject, index: number): string {
  return text(vulnerability.cve)
    || text(list(vulnerability.ids)[0]?.text)
    || text(vulnerability.title)
    || `Vulnerability ${index + 1}`;
}


/** The first data path defining each product ID. */
function definitionPaths(tree: JsonObject): Map<string, string> {
  const paths = new Map<string, string>();
  const add = (id: unknown, path: string) => {
    if (typeof id === "string" && id && !paths.has(id)) paths.set(id, path);
  };
  const walk = (branches: unknown, path: string) => {
    list(branches).forEach((branch, index) => {
      const here = `${path}.${index}`;

      add((branch.product as JsonObject | undefined)?.product_id, here);
      walk(branch.branches, `${here}.branches`);
    });
  };

  walk(tree.branches, "product_tree.branches");
  list(tree.full_product_names).forEach((product, index) =>
    add(product.product_id, `product_tree.full_product_names.${index}`));
  list(tree.product_paths).forEach((path, index) =>
    add((path.full_product_name as JsonObject | undefined)?.product_id, `product_tree.product_paths.${index}`));

  return paths;
}


/** Every product the tree defines, with a readable name and its definition path. */
export function definedProducts(advisory: JsonObject): MatrixProduct[] {
  const tree = (advisory.product_tree ?? {}) as JsonObject;
  const paths = definitionPaths(tree);
  const products: MatrixProduct[] = productEntries(advisory).map((entry) => ({
    id: entry.id,
    name: entry.name
      || [entry.vendor, entry.product, entry.version].filter(Boolean).join(" ")
      || entry.id,
  }));

  for (const path of list(tree.product_paths)) {
    const product = (path.full_product_name ?? {}) as JsonObject;

    if (text(product.product_id)) {
      products.push({ id: text(product.product_id), name: text(product.name) || text(product.product_id) });
    }
  }

  for (const product of products) {
    const path = paths.get(product.id);

    if (path) product.path = path;
  }

  // A product defined twice (6.1.2) is shown once.
  const seen = new Set<string>();

  return products.filter((product) => !seen.has(product.id) && seen.add(product.id));
}


export function buildMatrix(advisory: JsonObject): Matrix {
  const products = definedProducts(advisory);
  const known = new Set(products.map((product) => product.id));
  const vulnerabilities = list(advisory.vulnerabilities);
  const cells = new Map<string, MatrixCell[]>();

  const cellsOf = (id: string): MatrixCell[] => {
    if (!cells.has(id)) {
      cells.set(id, vulnerabilities.map(() => ({ groups: [], lists: [], contradicting: false })));
    }

    return cells.get(id)!;
  };

  vulnerabilities.forEach((vulnerability, index) => {
    const status = (vulnerability.product_status ?? {}) as Record<string, unknown>;

    for (const [key, group] of GROUPS) {
      for (const id of Array.isArray(status[key]) ? status[key] as unknown[] : []) {
        if (typeof id !== "string" || !id) {
          continue;
        }
        if (!known.has(id)) {
          known.add(id);
          products.push({ id, name: id, undefined: true });
        }

        const cell = cellsOf(id)[index]!;

        if (!cell.lists.includes(key)) {
          cell.lists.push(key);
        }
        if (!cell.groups.includes(group)) {
          cell.groups.push(group);
        }
      }
    }
  });

  for (const row of cells.values()) {
    for (const cell of row) {
      cell.contradicting = cell.groups.filter((group) => group !== "Recommended").length > 1;
    }
  }

  return {
    products,
    vulnerabilities: vulnerabilities.map((vulnerability, index) => ({
      index,
      label: vulnerabilityLabel(vulnerability, index),
    })),
    cells,
  };
}


/**
 * Where a cell is edited: the first status list of the vulnerability
 * naming the product, or its product status when none does.
 */
export function cellPath(cell: MatrixCell, vulnerability: number): string {
  const base = `vulnerabilities.${vulnerability}.product_status`;

  return cell.lists[0] ? `${base}.${cell.lists[0]}` : base;
}


/** The product's cells, or empty cells when no vulnerability lists it. */
export function rowOf(matrix: Matrix, id: string): MatrixCell[] {
  return matrix.cells.get(id)
    ?? matrix.vulnerabilities.map(() => ({ groups: [], lists: [], contradicting: false }));
}


/** Listed in any vulnerability; with `filters`, matching one of them in any. */
export function hasStatus(matrix: Matrix, id: string, filters?: ReadonlySet<StatusFilter>): boolean {
  return rowOf(matrix, id).some((cell) => {
    if (!filters?.size) return cell.groups.length > 0;

    return cell.groups.length
      ? cell.groups.some((group) => filters.has(group))
      : filters.has("Not listed");
  });
}


// --- Editing a cell -------------------------------------------------------

/** The statuses that exclude each other; Recommended goes with any. */
export type ExclusiveGroup = Exclude<StatusGroup, "Recommended">;

// Where a product goes when it gets a group it isn't in yet.
const PLAIN_LISTS: Record<ExclusiveGroup, string> = {
  "Affected": "known_affected",
  "Fixed": "fixed",
  "Not affected": "known_not_affected",
  "Investigating": "under_investigation",
  "Unknown": "unknown",
};


function editStatus(vulnerability: JsonObject, edit: (status: Record<string, unknown[]>) => void): void {
  const status: Record<string, unknown[]> = {};

  for (const [key, value] of Object.entries((vulnerability.product_status ?? {}) as JsonObject)) {
    if (Array.isArray(value)) status[key] = [...value];
  }
  edit(status);

  for (const key of Object.keys(status)) {
    if (!status[key]!.length) delete status[key];
  }
  if (Object.keys(status).length) {
    vulnerability.product_status = status;
  } else {
    delete vulnerability.product_status;
  }
}


/**
 * Gives the product `group` in the vulnerability, in place; null removes
 * it from every list. A product already in a list of that group (e.g.
 * first_affected for Affected) stays there; otherwise it goes into the
 * group's plain list. Recommended is kept unless the product is removed.
 */
export function setCellStatus(vulnerability: JsonObject, id: string, group: ExclusiveGroup | null): void {
  editStatus(vulnerability, (status) => {
    const keep = GROUPS.find(([key, g]) => g === group && status[key]?.includes(id))?.[0];

    for (const [key, g] of GROUPS) {
      if (key !== keep && (group === null || g !== "Recommended")) {
        status[key] = (status[key] ?? []).filter((value) => value !== id);
      }
    }
    if (group && !keep) {
      const key = PLAIN_LISTS[group];

      status[key] = [...(status[key] ?? []), id];
    }
  });
}


export function toggleRecommended(vulnerability: JsonObject, id: string): void {
  editStatus(vulnerability, (status) => {
    const listed = status.recommended?.includes(id);

    status.recommended = listed
      ? status.recommended!.filter((value) => value !== id)
      : [...(status.recommended ?? []), id];
  });
}


// Remediation categories that contradict a status (mandatory test 6.1.36,
// as backend/…/csaf_mandatory/status.py).
const CONTRADICTING_REMEDIATIONS: Record<string, ExclusiveGroup[]> = {
  workaround: ["Not affected", "Fixed"],
  mitigation: ["Not affected", "Fixed"],
  vendor_fix: ["Not affected", "Fixed"],
  optional_patch: ["Affected"],
  none_available: ["Not affected", "Fixed"],
  fix_planned: ["Fixed"],
  no_fix_planned: ["Fixed"],
};


/** Whether `item` names the product, directly or through a product group. */
function names(advisory: JsonObject, item: JsonObject, id: string): boolean {
  const ids = Array.isArray(item.product_ids) ? item.product_ids : [];
  const groupIds = Array.isArray(item.group_ids) ? item.group_ids : [];
  const groups = list((advisory.product_tree as JsonObject | undefined)?.product_groups);

  return ids.includes(id) || groups.some((group) =>
    groupIds.includes(group.group_id) && Array.isArray(group.product_ids) && group.product_ids.includes(id));
}


const AFFECTED_LISTS = ["first_affected", "known_affected", "last_affected"];

/**
 * Recommended versions have a fix (the schema's description of the list),
 * so a product both recommended and affected contradicts itself, though
 * no mandatory test covers it: recommended is in none of 6.1.6's groups.
 */
export function recommendedHint(vulnerability: JsonObject, id: string): string | null {
  const status = (vulnerability.product_status ?? {}) as Record<string, unknown>;
  const listed = (key: string) => Array.isArray(status[key]) && (status[key] as unknown[]).includes(id);

  return listed("recommended") && AFFECTED_LISTS.some(listed)
    ? "It is recommended and affected, but recommended versions have a fix."
    : null;
}


/**
 * What else in the vulnerability the new status may need: remediations
 * that contradict it (6.1.36), or in a VEX document the impact statement
 * a "not affected" product requires (6.1.27.9). The matrix only changes
 * the status; these are left to the author.
 */
export function statusHints(
  advisory: JsonObject,
  vulnerability: JsonObject,
  id: string,
  group: ExclusiveGroup,
): string[] {
  const hints: string[] = [];
  const recommended = recommendedHint(vulnerability, id);

  if (recommended) hints.push(recommended);

  const contradicting = list(vulnerability.remediations)
    .filter((remediation) =>
      CONTRADICTING_REMEDIATIONS[text(remediation.category)]?.includes(group) && names(advisory, remediation, id))
    .map((remediation) => text(remediation.category));

  if (contradicting.length) {
    hints.push(`Its remediation ${[...new Set(contradicting)].join(", ")} contradicts ${group} (6.1.36).`);
  }

  const vex = (advisory.document as JsonObject | undefined)?.category === "csaf_vex";
  const stated = [
    ...list(vulnerability.flags),
    ...list(vulnerability.threats).filter((threat) => threat.category === "impact"),
  ].some((statement) => names(advisory, statement, id));

  if (vex && group === "Not affected" && !stated) {
    hints.push("A VEX document needs a flag or impact statement for it (6.1.27.9).");
  }

  return hints;
}
