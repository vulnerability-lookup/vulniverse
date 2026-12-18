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


function definedProducts(advisory: JsonObject): MatrixProduct[] {
  const tree = (advisory.product_tree ?? {}) as JsonObject;
  const products = productEntries(advisory).map((entry) => ({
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
