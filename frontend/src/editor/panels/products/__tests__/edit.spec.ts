import {
  describe,
  expect,
  it,
} from "vitest";

import {
  addProduct,
  addToGroup,
  combine,
  createGroup,
  deleteAt,
  deleteProducts,
  productDetails,
  removeFromGroup,
  removeGroups,
  renameBranch,
  renameGroup,
  setProductDetails,
  vulnerabilitiesUsingGroup,
  withCombinations,
} from "../edit";

import {
  example,
} from "./structure.spec";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- JSON document

describe("addProduct", () => {
  it("reuses existing branches and creates the missing ones", () => {
    const advisory: Json = example();

    expect(addProduct(advisory, ["Example", "Server", "4.3"])).toEqual({ ok: true, id: "SERVER-4.3" });
    const server = advisory.product_tree.branches[0].branches[0];

    expect(server.branches[1]).toEqual({ category: "product_version", name: "4.3", product: { name: "Example Server 4.3", product_id: "SERVER-4.3" } });
  });

  it("starts a new vendor with vendor and product name branches", () => {
    const advisory: Json = {};

    expect(addProduct(advisory, [" Acme ", "Tool", "1.0"]).ok).toBe(true);
    expect(advisory.product_tree.branches[0]).toEqual({ category: "vendor", name: "Acme", branches: [
      { category: "product_name", name: "Tool", branches: [
        { category: "product_version", name: "1.0", product: { name: "Acme Tool 1.0", product_id: "TOOL-1.0" } },
      ] },
    ] });
  });

  it("refuses what CSAF doesn't allow, without changing anything", () => {
    const advisory: Json = example();
    const before = JSON.stringify(advisory);

    expect(addProduct(advisory, ["Example", "Server", "4.2"])).toMatchObject({ ok: false, error: expect.stringContaining("already exists") });
    expect(addProduct(advisory, ["Example", "Server", "4.2", "x"])).toMatchObject({ ok: false, error: expect.stringContaining("is a product") });
    expect(addProduct(advisory, ["Example", "Server"])).toMatchObject({ ok: false, error: expect.stringContaining("below it") });
    expect(addProduct(advisory, [" "])).toMatchObject({ ok: false });
    expect(JSON.stringify(advisory)).toBe(before);
  });

  it("never reuses an ID", () => {
    const advisory: Json = {};

    addProduct(advisory, ["A", "Tool", "1.0"]);
    expect(addProduct(advisory, ["B", "Tool", "1.0"])).toEqual({ ok: true, id: "TOOL-1.0-2" });
  });
});

describe("renaming", () => {
  it("renames a branch, and generated product names below follow", () => {
    const advisory: Json = {};

    addProduct(advisory, ["Acme", "Tool", "1.0"]);
    expect(renameBranch(advisory, "product_tree.branches.0.branches.0", "Gadget", "product_name").ok).toBe(true);

    const version = advisory.product_tree.branches[0].branches[0];

    expect(version.name).toBe("Gadget");
    expect(version.branches[0].product).toEqual({ name: "Acme Gadget 1.0", product_id: "TOOL-1.0" });
  });

  it("keeps product names written by hand", () => {
    const advisory: Json = example();
    const server = advisory.product_tree.branches[0].branches[0].branches[0].product;

    server.name = "Example Server 4.2 LTS";
    renameBranch(advisory, "product_tree.branches.0", "Example Corp", "vendor");
    expect(server.name).toBe("Example Server 4.2 LTS");
    // Made from the branch names, so it follows.
    expect(advisory.product_tree.branches[0].branches[1].branches[0].product.name).toBe("Example Corp Agent 0.8.14");
  });

});

describe("product details", () => {
  it("sets name, CPE and PURLs of any kind of product, keeping other helpers", () => {
    const advisory: Json = example();
    const branch = "product_tree.branches.0.branches.0.branches.0";

    advisory.product_tree.branches[0].branches[0].branches[0].product.product_identification_helper = { skus: ["S-1"] };
    expect(setProductDetails(advisory, branch, {
      name: "Server 4.2", cpe: "cpe:2.3:a:example:server:4.2:*:*:*:*:*:*:*", purls: ["pkg:generic/server@4.2", " ", "pkg:generic/server@4.2"],
    })).toEqual({ ok: true });
    expect(productDetails(advisory, branch)).toEqual({
      name: "Server 4.2", cpe: "cpe:2.3:a:example:server:4.2:*:*:*:*:*:*:*", purls: ["pkg:generic/server@4.2"], otherHelpers: ["skus"],
    });

    setProductDetails(advisory, "product_tree.full_product_names.0", { name: "Hotfix HF-1", cpe: "", purls: [] });
    setProductDetails(advisory, "product_tree.product_paths.0", { name: "Agent on Server", cpe: "", purls: [] });
    expect(advisory.product_tree.full_product_names[0]).toEqual({ product_id: "HF", name: "Hotfix HF-1" });
    expect(advisory.product_tree.product_paths[0].full_product_name.name).toBe("Agent on Server");
  });

  it("removes helpers that end up empty, and refuses what isn't a CPE or PURL", () => {
    const advisory: Json = example();
    const path = "product_tree.full_product_names.0";

    setProductDetails(advisory, path, { name: "Hotfix", cpe: "cpe:/a:example:hotfix", purls: [] });
    setProductDetails(advisory, path, { name: "Hotfix", cpe: "", purls: [] });
    expect(advisory.product_tree.full_product_names[0].product_identification_helper).toBeUndefined();
    expect(setProductDetails(advisory, path, { name: "Hotfix", cpe: "example:hotfix", purls: [] }).ok).toBe(false);
    expect(setProductDetails(advisory, path, { name: "Hotfix", cpe: "", purls: ["npm/x"] }).ok).toBe(false);
    expect(setProductDetails(advisory, path, { name: " ", cpe: "", purls: [] }).ok).toBe(false);
  });
});

describe("deleting", () => {
  it("finds every combination built on a product", () => {
    expect([...withCombinations(example(), ["S42"])].sort()).toEqual(["A14-ON-S42", "S42", "S42-HF"]);
  });

  it("deletes a branch with its products, combinations and references", () => {
    const advisory: Json = example();

    expect([...deleteAt(advisory, "product_tree.branches.0.branches.0")].sort()).toEqual(["A14-ON-S42", "S42", "S42-HF"]);

    const productTree = advisory.product_tree;

    // The Server branch went; Agent stays.
    expect(productTree.branches[0].branches.map((branch: Json) => branch.name)).toEqual(["Agent"]);
    expect(productTree.product_paths.map((path: Json) => path.full_product_name.product_id)).toEqual(["LOOSE"]);
    // G1 had S42 and A14: one left, so the group goes.
    expect(productTree.product_groups).toBeUndefined();
    // Both statuses named deleted products: the status goes; the remediation
    // named another product and stays.
    expect(advisory.vulnerabilities[0].product_status).toBeUndefined();
    expect(advisory.vulnerabilities[0].remediations).toHaveLength(1);
  });

  it("drops remediations and flags left without products, but keeps notes without the reference", () => {
    const advisory: Json = example();

    advisory.vulnerabilities[0].remediations.push({ category: "vendor_fix", details: "y", product_ids: ["A14"] });
    advisory.vulnerabilities[0].flags = [{ label: "component_not_present", group_ids: ["G1"] }];
    advisory.vulnerabilities[0].notes = [{ category: "details", text: "z", product_ids: ["A14"] }];
    deleteProducts(advisory, ["A14"]);

    expect(advisory.vulnerabilities[0].remediations.map((entry: Json) => entry.details)).toEqual(["x"]);
    expect(advisory.vulnerabilities[0].flags).toBeUndefined();
    expect(advisory.vulnerabilities[0].notes).toEqual([{ category: "details", text: "z" }]);
  });

  it("removes the whole branch tree when its last product goes", () => {
    const advisory: Json = { product_tree: { branches: [{ category: "vendor", name: "V", branches: [
      { category: "product_name", name: "P", product: { product_id: "P", name: "P" } },
    ] }], full_product_names: [{ product_id: "F", name: "F" }] } };

    deleteAt(advisory, "product_tree.branches.0");
    expect(advisory.product_tree).toEqual({ full_product_names: [{ product_id: "F", name: "F" }] });
  });
});

describe("combine", () => {
  it("adds one product path per product, and skips existing ones", () => {
    const advisory: Json = example();

    expect(combine(advisory, "A14", "installed_on", ["S42", "HF", "A14"])).toBe(1);
    expect(advisory.product_tree.product_paths.at(-1)).toEqual({
      beginning_product_reference: "A14",
      full_product_name: { name: "Example Agent 0.8.14 installed on Hotfix", product_id: "A14-INSTALLED-ON-HF" },
      subpaths: [{ category: "installed_on", next_product_reference: "HF" }],
    });
  });
});

describe("groups", () => {
  it("creates a group of at least two products", () => {
    const advisory: Json = example();

    expect(createGroup(advisory, "Lonely", ["S42"]).ok).toBe(false);
    expect(createGroup(advisory, "Server and hotfix", ["S42", "HF"])).toEqual({ ok: true, id: "GROUP-SERVER-AND-HOTFIX" });
    expect(advisory.product_tree.product_groups[1]).toEqual({ group_id: "GROUP-SERVER-AND-HOTFIX", summary: "Server and hotfix", product_ids: ["S42", "HF"] });
  });

  it("adds to and removes from a group; one product left removes it and its references", () => {
    const advisory: Json = example();

    advisory.vulnerabilities[0].threats = [{ category: "impact", details: "t", group_ids: ["G1"] }];
    addToGroup(advisory, "G1", "HF");
    addToGroup(advisory, "G1", "HF");
    expect(advisory.product_tree.product_groups[0].product_ids).toEqual(["S42", "A14", "HF"]);

    removeFromGroup(advisory, "G1", "HF");
    removeFromGroup(advisory, "G1", "A14");
    expect(advisory.product_tree.product_groups).toBeUndefined();
    expect(advisory.vulnerabilities[0].threats).toEqual([{ category: "impact", details: "t" }]);
  });
});

describe("managing a group", () => {
  it("renames, counts its uses, and deletes it with its references", () => {
    const advisory: Json = example();

    advisory.vulnerabilities[0].threats = [{ category: "impact", details: "t", group_ids: ["G1"] }];
    renameGroup(advisory, "G1", " Server and agent ");
    expect(advisory.product_tree.product_groups[0].summary).toBe("Server and agent");
    expect(vulnerabilitiesUsingGroup(advisory, "G1")).toBe(1);

    removeGroups(advisory, new Set(["G1"]));
    expect(advisory.product_tree.product_groups).toBeUndefined();
    expect(advisory.vulnerabilities[0].threats).toEqual([{ category: "impact", details: "t" }]);
  });
});
