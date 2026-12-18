"""Mandatory test 6.1.27.13 (Corresponding Affected Products) against the
reference implementation's own test cases: Secvisogram's csaf-validator-lib,
tests/csaf_2_1/mandatoryTest_6_1_27_13.js (commit b5b3b88), rewritten as
data. Each case lists the pointers of the expected errors, as there.
"""

from __future__ import annotations

from typing import Any

import pytest

from vulniverse_api.services.csaf_mandatory import REGISTRY
from vulniverse_api.services.csaf_mandatory.core import pointer

FIXED = "/vulnerabilities/0/product_status/fixed/0"
FIRST_FIXED = "/vulnerabilities/0/product_status/first_fixed/0"


def names(*ids: str) -> list[dict[str, str]]:
    return [{"name": product_id, "product_id": product_id} for product_id in ids]


def leaf(category: str, name: str, product_id: str) -> dict[str, Any]:
    return {"category": category, "name": name, "product": {"product_id": product_id}}


def group(category: str, name: str, *branches: dict[str, Any]) -> dict[str, Any]:
    return {"category": category, "name": name, "branches": list(branches)}


def path(
    beginning: str, product_id: str | None, *subpaths: tuple[str, str | None]
) -> Any:
    result: dict[str, Any] = {"beginning_product_reference": beginning}
    if product_id is not None:
        result["full_product_name"] = {"name": product_id, "product_id": product_id}
    if subpaths:
        result["subpaths"] = [
            {"category": category}
            | ({"next_product_reference": reference} if reference else {})
            for category, reference in subpaths
        ]
    return result


PRODUCT_A = group(
    "product_name",
    "Product A",
    leaf("product_version", "3.0", "A1"),
    leaf("product_version", "3.1", "A2"),
)
PRODUCT_B = group(
    "product_name",
    "Product B",
    leaf("product_version", "2.0", "B1"),
    leaf("product_version", "2.1", "B2"),
)
APP = group(
    "product_name",
    "App",
    leaf("product_version", "1.0", "APP1"),
    leaf("product_version", "2.0", "APP2"),
)

# (name, product_tree, product_status, expected error pointers)
CASES: list[tuple[str, dict[str, Any], dict[str, Any], list[str]]] = [
    (
        "fixed product without definition is skipped",
        {},
        {"fixed": ["UNDEFINED"]},
        [],
    ),
    (
        "paths differing in more than one component",
        {
            "branches": [PRODUCT_A, PRODUCT_B],
            "product_paths": [
                path("C0", "P1", ("installed_on", "B1"), ("installed_on", "A1")),
                path("C0", "P2", ("installed_on", "B2"), ("installed_on", "A2")),
            ],
        },
        {"fixed": ["P2"], "known_affected": ["P1"]},
        [FIXED],
    ),
    (
        "nested installed_with resolves to the leading path",
        {
            "full_product_names": names("HOTFIX1"),
            "product_paths": [
                path("APP1", "BASE1", ("installed_on", "HOST1")),
                path(
                    "APP1",
                    "FULL1",
                    ("installed_on", "HOST1"),
                    ("installed_with", "HOTFIX1"),
                ),
            ],
        },
        {"first_fixed": ["HOTFIX1"], "known_affected": ["BASE1"]},
        [],
    ),
    (
        "nested installed_with without the leading path affected",
        {
            "full_product_names": names("HOTFIX1"),
            "product_paths": [
                path("APP1", "BASE1", ("installed_on", "HOST1")),
                path(
                    "APP1",
                    "FULL1",
                    ("installed_on", "HOST1"),
                    ("installed_with", "HOTFIX1"),
                ),
            ],
        },
        {"first_fixed": ["HOTFIX1"], "known_affected": ["APP1"]},
        [FIRST_FIXED],
    ),
    (
        "unrelated top-level leaves",
        {
            "branches": [
                leaf("product_name", "Product A", "PA"),
                leaf("product_name", "Product B", "PB"),
            ]
        },
        {"fixed": ["PA"], "known_affected": ["PB"]},
        [FIXED],
    ),
    (
        "product_name leaf and a sibling product_version leaf",
        {
            "branches": [
                group(
                    "vendor",
                    "Vendor",
                    leaf("product_name", "Sibling Product", "SIB"),
                    group(
                        "product_name",
                        "Product A",
                        leaf("product_version", "1.0", "PA1"),
                    ),
                )
            ]
        },
        {"fixed": ["PA1"], "known_affected": ["SIB"]},
        [FIXED],
    ),
    (
        "cyclic product paths without affected products",
        {
            "product_paths": [
                path("A", "PA", ("installed_on", "PB")),
                path("B", "PB", ("installed_on", "PA")),
            ]
        },
        {"fixed": ["PA"], "known_affected": []},
        [FIXED],
    ),
    (
        "fixed product is the combined installed_with path",
        {"product_paths": [path("APP4", "FULL4", ("installed_with", "HOTFIX4"))]},
        {"fixed": ["FULL4"], "known_affected": ["APP4"]},
        [],
    ),
    (
        "exactly one subpath differs, by corresponding versions",
        {
            "branches": [PRODUCT_A],
            "product_paths": [
                path("B1", "P1", ("installed_on", "A1")),
                path("B1", "P2", ("installed_on", "A2")),
            ],
        },
        {"fixed": ["P2"], "known_affected": ["P1"]},
        [],
    ),
    (
        "affected product is the combined installed_with path",
        {
            "full_product_names": names("APP6"),
            "product_paths": [path("APP6", "FULL6", ("installed_with", "HOTFIX6"))],
        },
        {"fixed": ["APP6"], "known_affected": ["FULL6"]},
        [],
    ),
    (
        "nested installed_with without a defined leading product",
        {
            "full_product_names": names("HOTFIX7"),
            "product_paths": [
                path(
                    "APP7",
                    "FULL7",
                    ("installed_on", "HOST7"),
                    ("installed_with", "HOTFIX7"),
                )
            ],
        },
        {"fixed": ["HOTFIX7"], "known_affected": ["UNRELATED7"]},
        [FIXED],
    ),
    (
        "path without product id is ignored, missing subpaths are empty",
        {
            "full_product_names": names("OTHER", "BEGIN"),
            "product_paths": [
                path("BEGIN", None, ("installed_on", "OTHER")),
                path("BEGIN", "NOSUB"),
            ],
        },
        {"fixed": ["NOSUB"], "known_affected": ["OTHER"]},
        [FIXED],
    ),
    (
        "same-length candidate with other subpaths is no leading product",
        {
            "full_product_names": names("APP", "HOST", "HOST2", "HOTFIX"),
            "product_paths": [
                path(
                    "APP",
                    "FULL",
                    ("installed_on", "HOST"),
                    ("installed_with", "HOTFIX"),
                ),
                path("APP", "OTHER", ("installed_on", "HOST2")),
            ],
        },
        {"fixed": ["HOTFIX"], "known_affected": ["OTHER"]},
        [FIXED],
    ),
    (
        "fixed product's installed_with path has no defined leading product",
        {
            "full_product_names": names("APP", "HOST", "HOTFIX", "UNRELATED"),
            "product_paths": [
                path(
                    "APP",
                    "FULL",
                    ("installed_on", "HOST"),
                    ("installed_with", "HOTFIX"),
                )
            ],
        },
        {"fixed": ["FULL"], "known_affected": ["UNRELATED"]},
        [FIXED],
    ),
    (
        "affected installed_with path, fixed product unrelated to its leading product",
        {
            "full_product_names": names("APP", "HOTFIX", "UNRELATED"),
            "product_paths": [path("APP", "FULL", ("installed_with", "HOTFIX"))],
        },
        {"fixed": ["UNRELATED"], "known_affected": ["FULL"]},
        [FIXED],
    ),
    (
        "fixed product corresponds to the affected path's leading product",
        {
            "branches": [APP],
            "full_product_names": names("HOTFIX"),
            "product_paths": [path("APP1", "FULL", ("installed_with", "HOTFIX"))],
        },
        {"fixed": ["APP2"], "known_affected": ["FULL"]},
        [],
    ),
    (
        "subpath without next_product_reference",
        {
            "full_product_names": names("BEGIN", "NEXT"),
            "product_paths": [
                path("BEGIN", "PA", ("installed_on", None)),
                path("BEGIN", "PB", ("installed_on", "NEXT")),
            ],
        },
        {"fixed": ["PA"], "known_affected": ["PB"]},
        [FIXED],
    ),
    (
        "cyclic product paths with an affected product",
        {
            "full_product_names": names("A", "B"),
            "product_paths": [
                path("A", "PA", ("installed_on", "PB")),
                path("B", "PB", ("installed_on", "PA")),
            ],
        },
        {"fixed": ["PA"], "known_affected": ["PB"]},
        [FIXED],
    ),
    (
        "paths with a different number of subpaths",
        {
            "full_product_names": names("BEGIN", "HOST", "HOST2"),
            "product_paths": [
                path("BEGIN", "PA", ("installed_on", "HOST")),
                path(
                    "BEGIN", "PB", ("installed_on", "HOST"), ("installed_on", "HOST2")
                ),
            ],
        },
        {"fixed": ["PA"], "known_affected": ["PB"]},
        [FIXED],
    ),
    (
        "top-level installed_with without the beginning product affected",
        {
            "full_product_names": names("HOTFIX2"),
            "product_paths": [path("APP2", "FULL2", ("installed_with", "HOTFIX2"))],
        },
        {"first_fixed": ["HOTFIX2"], "known_affected": []},
        [FIRST_FIXED],
    ),
]


def run(document: Any) -> list[str]:
    return [
        pointer(issue.path)
        for issue in REGISTRY["6.1.27.13"].run(document)
        if issue.severity == "error"
    ]


@pytest.mark.parametrize(
    ("product_tree", "product_status", "expected"),
    [
        pytest.param(tree, status, expected, id=name)
        for name, tree, status, expected in CASES
    ],
)
def test_reference_cases(
    product_tree: dict[str, Any], product_status: dict[str, Any], expected: list[str]
) -> None:
    document = {
        "document": {"category": "csaf_security_advisory"},
        "product_tree": product_tree,
        "vulnerabilities": [{"product_status": product_status}],
    }
    assert run(document) == expected


def test_only_security_advisories_and_well_formed_documents() -> None:
    status = {"vulnerabilities": [{"product_status": {"fixed": ["X"]}}]}
    assert run({"document": "invalid json", **status}) == []
    assert run({"document": {"category": "csaf_vex"}, **status}) == []
    assert (
        run(
            {
                "document": {"category": "csaf_security_advisory"},
                "vulnerabilities": [{}],
            }
        )
        == []
    )
