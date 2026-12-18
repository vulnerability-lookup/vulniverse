import { describe, expect, it } from "vitest";

import { buildMatrix, cellPath, hasStatus, rowOf } from "../matrix";

const advisory = {
  product_tree: {
    branches: [{
      category: "vendor",
      name: "Example",
      branches: [{
        category: "product_name",
        name: "Product A",
        branches: [
          { category: "product_version", name: "1.0", product: { product_id: "A1", name: "Product A 1.0" } },
          { category: "product_version", name: "2.0", product: { product_id: "A2", name: "" } },
        ],
      }],
    }],
    full_product_names: [{ product_id: "B1", name: "Product B 1.0" }],
    product_paths: [{
      beginning_product_reference: "B1",
      full_product_name: { product_id: "P1", name: "Product B 1.0 installed on Product A 1.0" },
      subpaths: [{ category: "installed_on", next_product_reference: "A1" }],
    }],
  },
  vulnerabilities: [
    {
      cve: "CVE-2026-10001",
      product_status: { known_affected: ["A1"], fixed: ["A2"], recommended: ["A2"], known_not_affected: ["B1"] },
    },
    {
      ids: [{ system_name: "GCVE", text: "GCVE-1-2026-00002" }],
      product_status: { known_affected: ["A1", "GONE"], fixed: ["A1"] },
    },
    {},
  ],
};

describe("buildMatrix", () => {
  const matrix = buildMatrix(advisory);

  it("lists tree, full-name and path products, then undefined IDs", () => {
    expect(matrix.products).toEqual([
      { id: "A1", name: "Product A 1.0", path: "product_tree.branches.0.branches.0.branches.0" },
      { id: "A2", name: "Example Product A 2.0", path: "product_tree.branches.0.branches.0.branches.1" },
      { id: "B1", name: "Product B 1.0", path: "product_tree.full_product_names.0" },
      { id: "P1", name: "Product B 1.0 installed on Product A 1.0", path: "product_tree.product_paths.0" },
      { id: "GONE", name: "GONE", undefined: true },
    ]);
  });

  it("labels vulnerabilities by CVE, other ID, or position", () => {
    expect(matrix.vulnerabilities.map((vulnerability) => vulnerability.label))
      .toEqual(["CVE-2026-10001", "GCVE-1-2026-00002", "Vulnerability 3"]);
  });

  it("groups the status lists and marks contradictions", () => {
    expect(rowOf(matrix, "A1").map((cell) => cell.groups)).toEqual([["Affected"], ["Affected", "Fixed"], []]);
    expect(rowOf(matrix, "A1")[1]!.contradicting).toBe(true);

    // Recommended goes with a fixed product.
    expect(rowOf(matrix, "A2")[0]).toEqual({
      groups: ["Fixed", "Recommended"],
      lists: ["fixed", "recommended"],
      contradicting: false,
    });
  });

  it("knows products no vulnerability lists", () => {
    expect(hasStatus(matrix, "P1")).toBe(false);
    expect(hasStatus(matrix, "B1")).toBe(true);
    expect(rowOf(matrix, "P1").every((cell) => cell.groups.length === 0)).toBe(true);
  });

  it("filters by status in any vulnerability", () => {
    const fixed = new Set(["Fixed"] as const);
    const withFixed = matrix.products.filter((product) => hasStatus(matrix, product.id, fixed));

    expect(withFixed.map((product) => product.id)).toEqual(["A1", "A2"]);
    expect(hasStatus(matrix, "B1", new Set(["Affected", "Not affected"] as const))).toBe(true);
    expect(hasStatus(matrix, "B1", new Set())).toBe(true);
  });

  it("filters products a vulnerability doesn't list", () => {
    const notListed = new Set(["Not listed"] as const);

    // B1 is missing from the second vulnerability, A1 only from the empty third.
    expect(hasStatus(matrix, "B1", notListed)).toBe(true);
    expect(hasStatus(matrix, "A1", notListed)).toBe(true);
    expect(hasStatus(buildMatrix({ ...advisory, vulnerabilities: advisory.vulnerabilities.slice(0, 2) }), "A1", notListed))
      .toBe(false);
  });

  it("links a cell to its first status list, or to the product status", () => {
    expect(cellPath(rowOf(matrix, "A2")[0]!, 0)).toBe("vulnerabilities.0.product_status.fixed");
    expect(cellPath(rowOf(matrix, "B1")[1]!, 1)).toBe("vulnerabilities.1.product_status");
  });
});
