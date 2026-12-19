import {
  describe,
  expect,
  it,
} from "vitest";

import {
  buildStructure,
} from "../structure";

function example(): Record<string, unknown> {
  return {
    product_tree: {
      branches: [{ category: "vendor", name: "Example", branches: [
        { category: "product_name", name: "Server", branches: [
          { category: "product_version", name: "4.2", product: { product_id: "S42", name: "Example Server 4.2" } },
        ] },
        { category: "product_name", name: "Agent", branches: [
          { category: "product_version", name: "0.8.14", product: { product_id: "A14", name: "Example Agent 0.8.14" } },
        ] },
      ] }],
      full_product_names: [{ product_id: "HF", name: "Hotfix" }],
      product_paths: [
        { beginning_product_reference: "A14", subpaths: [{ category: "installed_on", next_product_reference: "S42" }],
          full_product_name: { product_id: "A14-ON-S42", name: "Agent 0.8.14 on Server 4.2" } },
        { beginning_product_reference: "S42", subpaths: [{ category: "installed_with", next_product_reference: "HF" }],
          full_product_name: { product_id: "S42-HF", name: "Server 4.2 with hotfix" } },
        { beginning_product_reference: "GONE", subpaths: [{ category: "installed_on", next_product_reference: "NOPE" }],
          full_product_name: { product_id: "LOOSE", name: "Loose" } },
      ],
      product_groups: [{ group_id: "G1", product_ids: ["S42", "A14"] }],
    },
    vulnerabilities: [
      { product_status: { known_affected: ["A14-ON-S42"], fixed: ["S42-HF"] }, remediations: [{ category: "vendor_fix", details: "x", product_ids: ["MISSING"] }] },
    ],
  };
}

describe("buildStructure", () => {
  const structure = buildStructure(example());

  it("nests combinations under what they are installed on, or what gets the addition", () => {
    expect(structure.tree.map((row) => [row.depth, row.kind, row.productId ?? row.name])).toEqual([
      [0, "branch", "Example"],
      [1, "branch", "Server"],
      [2, "branch", "S42"],
      [3, "combination", "A14-ON-S42"],
      [3, "combination", "S42-HF"],
      [1, "branch", "Agent"],
      [2, "branch", "A14"],
    ]);
    expect(structure.tree[2]!.hasChildren).toBe(true);
    expect(structure.tree[3]).toMatchObject({ type: "installed_on", ancestors: ["product_tree.branches.0", "product_tree.branches.0.branches.0", "product_tree.branches.0.branches.0.branches.0"] });
  });

  it("keeps full product names, and combinations it can't place on their own", () => {
    expect(structure.others.map((row) => row.productId)).toEqual(["HF"]);
    expect(structure.loose.map((row) => [row.depth, row.productId])).toEqual([[0, "LOOSE"]]);
  });

  it("knows where each product is used", () => {
    expect(structure.usage.get("S42")).toEqual({ chains: ["A14-ON-S42", "S42-HF"], groups: ["G1"], vulnerabilities: 0 });
    expect(structure.usage.get("A14-ON-S42")?.vulnerabilities).toBe(1);
  });

  it("lists IDs used but not defined", () => {
    expect(structure.undefinedIds).toEqual(["GONE", "MISSING", "NOPE"]);
  });

  it("shows a loop of combinations once", () => {
    const loop = buildStructure({ product_tree: { product_paths: [
      { beginning_product_reference: "X", subpaths: [{ category: "installed_on", next_product_reference: "B" }], full_product_name: { product_id: "A", name: "A" } },
      { beginning_product_reference: "X", subpaths: [{ category: "installed_on", next_product_reference: "A" }], full_product_name: { product_id: "B", name: "B" } },
    ] } });

    expect(loop.loose.map((row) => row.productId).sort()).toEqual(["A", "B"]);
  });
});

export {
  example,
};
