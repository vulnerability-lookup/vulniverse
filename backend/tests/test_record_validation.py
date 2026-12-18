from __future__ import annotations

import copy
from typing import Any

import pytest

from vulniverse_api.services.identifiers import extract_gcve_identifier
from vulniverse_api.services.record_validation import validate_record


def minimal_cve_record() -> dict[str, Any]:
    return {
        "dataType": "CVE_RECORD",
        "dataVersion": "5.2.0",
        "cveMetadata": {
            "cveId": "CVE-2026-00001",
            "assignerOrgId": "11111111-1111-4111-9111-111111111111",
            "state": "PUBLISHED",
        },
        "containers": {
            "cna": {
                "providerMetadata": {
                    "orgId": "11111111-1111-4111-9111-111111111111",
                },
                "descriptions": [
                    {"lang": "en", "value": "A test vulnerability description."},
                ],
                "affected": [
                    {
                        "vendor": "Acme",
                        "product": "Widget",
                        "defaultStatus": "affected",
                    },
                ],
                "references": [{"url": "https://example.com/advisory"}],
            },
        },
    }


def minimal_gcve_record(**extension_overrides: Any) -> dict[str, Any]:
    record = minimal_cve_record()
    extension: dict[str, Any] = {
        "vulnId": "GCVE-0-2026-00001",
        "recordType": "creation",
    }
    extension.update(extension_overrides)
    record["containers"]["cna"]["x_gcve"] = [extension]
    return record


def error_paths(errors: list[dict[str, Any]]) -> list[list[Any]]:
    return [error["path"] for error in errors]


def test_fresh_draft_without_state_gets_published_branch_errors() -> None:
    """
    A freshly created record has no cveMetadata.state yet (the user
    hasn't set it). Both the Published and Rejected root schema
    branches fail identically on that missing discriminator, so raw
    error-count alone would favor Rejected (a structurally smaller,
    less demanding schema for an incomplete document) and report
    confusing, wrong-branch feedback like "rejectedReasons is
    required" on a record nobody intends to reject.
    """
    record = {
        "dataType": "CVE_RECORD",
        "dataVersion": "5.2.0",
        "cveMetadata": {},
        "containers": {
            "cna": {"descriptions": [], "affected": [], "references": []},
        },
    }

    errors = validate_record(record, "cve-5.2.0")
    messages = [error["message"] for error in errors]

    assert any("providerMetadata" in message for message in messages)
    assert not any("rejectedReasons" in message for message in messages)
    assert not any("do not match any of the regexes" in message for message in messages)


def test_valid_cve_record_passes() -> None:
    errors = validate_record(minimal_cve_record(), "cve-5.2.0")

    assert errors == []


def test_valid_gcve_record_passes() -> None:
    record = minimal_gcve_record(
        relationships=[
            {"destId": "CVE-2026-00002", "type": "related"},
        ]
    )

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert errors == []


def test_bad_vuln_id_pattern_fails_at_x_gcve_path() -> None:
    record = minimal_gcve_record(vulnId="not-a-valid-id")

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert errors
    assert ["containers", "cna", "x_gcve", 0, "vulnId"] in error_paths(errors)
    assert all(error["severity"] == "error" for error in errors)


def test_mandatory_relationships_by_record_type() -> None:
    record = minimal_gcve_record(recordType="update")

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert ["containers", "cna", "x_gcve", 0, "relationships"] in error_paths(errors)


def test_translation_requires_language() -> None:
    record = minimal_gcve_record(
        recordType="translation",
        relationships=[{"destId": "CVE-2026-00002", "type": "related"}],
    )

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert ["containers", "cna", "x_gcve", 0, "language"] in error_paths(errors)


def test_unknown_relationship_type_is_a_warning_not_an_error() -> None:
    record = minimal_gcve_record(
        relationships=[
            {"destId": "CVE-2026-00002", "type": "unheard-of-type"},
        ]
    )

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert errors
    assert all(error["severity"] == "warning" for error in errors)


def test_x_gcve_is_validated_at_nested_locations_too() -> None:
    record = minimal_cve_record()
    record["containers"]["cna"]["x_gcve"] = [
        {"vulnId": "not-valid", "recordType": "creation"},
    ]

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert ["containers", "cna", "x_gcve", 0, "vulnId"] in error_paths(errors)


def test_legalizing_nested_x_gcve_does_not_clobber_sibling_cna_properties() -> None:
    """
    The overlay that legalizes containers.cna.x_gcve merges into the
    compiled base-schema validator's containers.properties.cna
    dict — a naive shallow update() there (rather than a recursive
    merge) would silently replace the *entire* real cna.properties
    definition with just {x_gcve: ...}, meaning every other cna field
    (affected, descriptions, etc.) would lose its real type
    constraint and stop being checked at all. Guards against that
    regression directly, independent of test_valid_gcve_record_passes
    happening to still pass for other reasons.
    """
    record = minimal_cve_record()
    record["containers"]["cna"]["x_gcve"] = [
        {"vulnId": "GCVE-0-2026-00001", "recordType": "creation"},
    ]
    record["containers"]["cna"]["affected"] = "not-an-array"

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert ["containers", "cna", "affected"] in error_paths(errors)


def test_validate_is_exempt_from_the_login_gate(anon_client) -> None:
    response = anon_client.post(
        "/api/v1/validate",
        json={"record": minimal_cve_record(), "profile": "cve-5.2.0"},
    )

    assert response.status_code == 200
    assert response.get_json()["valid"] is True


def test_unknown_profile_is_rejected_by_the_api(client) -> None:
    response = client.post(
        "/api/v1/validate",
        json={
            "record": minimal_cve_record(),
            "profile": "not-a-real-profile",
        },
    )

    assert response.status_code == 400


def test_valid_record_is_not_mutated_by_validation() -> None:
    record = minimal_cve_record()
    original = copy.deepcopy(record)

    validate_record(record, "cve-5.2.0")

    assert record == original


def test_unknown_profile_raises_for_direct_callers() -> None:
    with pytest.raises(ValueError):
        validate_record(minimal_cve_record(), "not-a-real-profile")


def test_missing_required_field_is_reported_at_the_field() -> None:
    record = minimal_cve_record()
    del record["cveMetadata"]["cveId"]
    del record["containers"]["cna"]["references"][0]["url"]

    paths = [
        error["path"]
        for error in validate_record(record, "cve-5.2.0")
        if error["validator"] == "required"
    ]

    assert ["cveMetadata", "cveId"] in paths
    assert ["containers", "cna", "references", 0, "url"] in paths


# --- GCVE records don't need the CVE Program's IDs (validation.notRequired) ---


def gcve_only_record() -> dict[str, Any]:
    """A GCVE record as a GNA writes it: no CVE ID, no CVE Program org."""
    record = minimal_gcve_record(vulnId="GCVE-1-2026-0007", recordType="advisory")
    del record["cveMetadata"]["cveId"]
    del record["cveMetadata"]["assignerOrgId"]
    del record["containers"]["cna"]["providerMetadata"]
    return record


def test_a_gcve_record_needs_no_cve_id_assigner_or_provider() -> None:
    errors = validate_record(gcve_only_record(), "gcve-bcp-05-1.7")

    assert [e for e in errors if e.get("severity", "error") == "error"] == []


def test_a_gcve_record_still_needs_its_content() -> None:
    record = gcve_only_record()
    del record["containers"]["cna"]["affected"]

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert ["containers", "cna", "affected"] in error_paths(errors)


def test_a_cve_id_that_is_there_is_still_checked() -> None:
    record = gcve_only_record()
    record["cveMetadata"]["cveId"] = "not-a-cve-id"

    errors = validate_record(record, "gcve-bcp-05-1.7")

    assert ["cveMetadata", "cveId"] in error_paths(errors)


def test_cve_records_still_need_a_cve_id() -> None:
    record = minimal_cve_record()
    del record["cveMetadata"]["cveId"]

    errors = validate_record(record, "cve-5.2.0")

    assert ["cveMetadata", "cveId"] in error_paths(errors)


def gcve_record_with_entries(*entries: dict[str, Any]) -> dict[str, Any]:
    record = minimal_gcve_record()
    record["containers"]["cna"]["x_gcve"] = [
        {"relationships": [{"destId": "CVE-2026-00002", "type": "related"}], **entry}
        for entry in entries
    ]
    return record


@pytest.mark.parametrize(
    ("entries", "expected_path"),
    [
        (
            [
                {"vulnId": "GCVE-0-2026-00001", "recordType": "advisory"},
                {"vulnId": "GCVE-0-2026-00001", "recordType": "advisory"},
            ],
            ["containers", "cna", "x_gcve", 1, "recordType"],
        ),
        (
            [
                {"vulnId": "GCVE-0-2026-00001", "recordType": "advisory"},
                {"vulnId": "GCVE-0-2026-00002", "recordType": "update"},
            ],
            ["containers", "cna", "x_gcve", 1, "vulnId"],
        ),
        (
            [
                {"vulnId": "GCVE-0-2026-00001", "recordType": "update"},
                {"vulnId": "GCVE-0-2026-00001", "recordType": "analysis"},
            ],
            ["containers", "cna", "x_gcve"],
        ),
    ],
    ids=["two advisories", "differing vulnId", "several entries without advisory"],
)
def test_bcp05_identifier_rules_warn(
    entries: list[dict[str, Any]],
    expected_path: list[Any],
) -> None:
    errors = validate_record(gcve_record_with_entries(*entries), "gcve-bcp-05-1.7")

    assert [error["path"] for error in errors] == [expected_path]
    assert errors[0]["severity"] == "warning"


def test_bcp05_identifier_rules_accept_a_consistent_record() -> None:
    record = gcve_record_with_entries(
        {"vulnId": "GCVE-0-2026-00001", "recordType": "advisory"},
        {"vulnId": "GCVE-0-2026-00001", "recordType": "update"},
    )

    assert validate_record(record, "gcve-bcp-05-1.7") == []


def test_gcve_identifier_of_a_standalone_non_advisory_record() -> None:
    standalone = gcve_record_with_entries(
        {"vulnId": "GCVE-0-2026-00002", "recordType": "update"},
    )
    with_advisory = gcve_record_with_entries(
        {"vulnId": "GCVE-0-2026-00002", "recordType": "update"},
        {"vulnId": "GCVE-0-2026-00001", "recordType": "advisory"},
    )
    ambiguous = gcve_record_with_entries(
        {"vulnId": "GCVE-0-2026-00002", "recordType": "update"},
        {"vulnId": "GCVE-0-2026-00003", "recordType": "update"},
    )

    assert extract_gcve_identifier(standalone) == "GCVE-0-2026-00002"
    assert extract_gcve_identifier(with_advisory) == "GCVE-0-2026-00001"
    assert extract_gcve_identifier(ambiguous) is None


def x04_timeline() -> dict[str, Any]:
    # The spec's example timeline, with metrics as Vulnerability Lookup exports them.
    published = {
        "timestamp": "2026-10-03T09:00:00Z",
        "date_only": False,
        "value": "2026-10-03T11:00:00+02:00",
        "kind": "milestone",
        "label": "Published",
        "source": "Example GNA",
        "record": "GCVE-1-2026-12345",
        "field": "cveMetadata.datePublished",
        "metric_role": "disclosure",
        "metric_basis": "recorded_event",
    }
    fix = {
        "timestamp": "2026-10-05T00:00:00Z",
        "date_only": True,
        "value": "2026-10-05",
        "kind": "other",
        "label": "Vendor fix",
        "source": "Example vendor CSAF",
        "record": "EXAMPLE-SA-2026-001",
        "field": "vulnerabilities.0.remediations.0.date",
        "linked_record": True,
        "metric_role": "patch",
        "metric_basis": "recorded_event",
    }
    return {
        "metadata": {
            "vulnerability": "GCVE-1-2026-12345",
            "count": 2,
            "kinds": {"milestone": 1, "sighting": 0, "kev": 0, "other": 1},
            "linked_omitted": 0,
        },
        "data": [published, fix],
        "metrics": {
            "as_of": "2026-10-06T09:00:00Z",
            "anchors": {
                "discovery": None,
                "report": None,
                "acknowledgement": None,
                "disclosure": published,
                "exploit_publication": None,
                "exploitation": None,
                "patch": fix,
                "origin": published,
            },
            "vendor_response_time": {"available": False, "missing": ["start", "end"]},
            "disclosure_to_patch": {
                "available": True,
                "seconds": 140400,
                "hours": 39,
                "days": 1.625,
                "min_seconds": 140400,
                "max_seconds": 226800,
                "approximate": True,
                "ongoing": False,
                "order_known": True,
                "end_before_start": False,
                "start": published,
                "end": fix,
            },
        },
    }


def x05_state(**changes: Any) -> dict[str, Any]:
    state: dict[str, Any] = {
        "asOf": "2026-11-30T08:00:00Z",
        "publication": {
            "status": "published",
            "visibility": "public",
            "maturity": "draft",
        },
    }
    state.update(changes)
    return state


def test_x04_timeline_passes() -> None:
    record = minimal_gcve_record(
        extensions={"bcp-05-x-04": {"x_timeline": x04_timeline()}}
    )

    assert validate_record(record, "gcve-bcp-05-1.7") == []


def test_x04_unknown_members_and_kinds_are_accepted() -> None:
    timeline = x04_timeline()
    timeline["data"][0].update(kind="advisory", producer_note="kept")
    timeline["metadata"]["kinds"]["advisory"] = 1
    record = minimal_gcve_record(extensions={"bcp-05-x-04": {"x_timeline": timeline}})

    assert validate_record(record, "gcve-bcp-05-1.7") == []


def test_x04_metric_role_needs_a_basis() -> None:
    timeline = x04_timeline()
    del timeline["data"][1]["metric_basis"]
    record = minimal_gcve_record(extensions={"bcp-05-x-04": {"x_timeline": timeline}})

    assert validate_record(record, "gcve-bcp-05-1.7") != []


@pytest.mark.parametrize(
    "state",
    [
        x05_state(),
        x05_state(
            publication={"status": "scheduled", "visibility": "private"},
            nextTransition={
                "scheduledAt": "2026-12-10T08:00:00Z",
                "targetVisibility": "public",
            },
            embargo={"status": "active", "until": "2026-12-10T08:00:00Z"},
            handling={"status": "coordinating"},
        ),
        x05_state(
            publication={
                "status": "published",
                "visibility": "restricted",
                "maturity": "final",
            },
            nextTransition={
                "scheduledAt": "2026-12-10T08:00:00Z",
                "targetVisibility": "public",
            },
        ),
        x05_state(
            publication={"status": "withdrawn", "visibility": "public"},
            embargo={"status": "none"},
        ),
    ],
)
def test_x05_valid_states_pass(state: dict[str, Any]) -> None:
    record = minimal_gcve_record(extensions={"bcp-05-x-05": {"x_state": state}})

    assert validate_record(record, "gcve-bcp-05-1.7") == []


@pytest.mark.parametrize(
    "state",
    [
        # Publication status and visibility outside the allowed matrix.
        x05_state(publication={"status": "not-published", "visibility": "public"}),
        x05_state(publication={"status": "published", "visibility": "private"}),
        # An active embargo with public visibility.
        x05_state(embargo={"status": "active"}),
        # No embargo, yet an end time.
        x05_state(embargo={"status": "none", "until": "2026-12-10T08:00:00Z"}),
        # A scheduled private snapshot without its plan.
        x05_state(
            publication={"status": "scheduled", "visibility": "private"},
        ),
        # A plan where none is allowed.
        x05_state(
            nextTransition={
                "scheduledAt": "2026-12-10T08:00:00Z",
                "targetVisibility": "public",
            }
        ),
        x05_state(
            publication={"status": "published", "visibility": "restricted"},
            nextTransition={
                "scheduledAt": "2026-12-10T08:00:00Z",
                "targetVisibility": "restricted",
            },
        ),
    ],
)
def test_x05_invalid_states_fail(state: dict[str, Any]) -> None:
    record = minimal_gcve_record(extensions={"bcp-05-x-05": {"x_state": state}})

    assert validate_record(record, "gcve-bcp-05-1.7") != []


def x02_provenance(**changes: Any) -> dict[str, Any]:
    """The example from the BCP-05-X-02 spec (Patch2Vuln repository)."""
    provenance: dict[str, Any] = {
        "generator": "patch2vuln.py",
        "generatedAt": "2026-09-06T12:00:00Z",
        "model": "qwen3.8:27b",
        "source": "security-fix.patch",
        "patchSha256": "0" * 64,
        "patchTruncated": False,
        "commit": "0123456789abcdef",
        "subject": "Fix authorization check",
        "patches": [
            {
                "source": "security-fix.patch",
                "sourceUrl": None,
                "patchSha256": "0" * 64,
                "commit": "0123456789abcdef",
                "subject": "Fix authorization check",
            }
        ],
        "confidence": "medium",
        "assumptions": [],
        "fixSummary": "The fix enforces authorization before the operation.",
        "patchSummary": "The patch adds an authorization check.",
        "credits": [],
        "cvssRationale": "The vulnerable operation requires a low-privileged account.",
        "weaknessRationale": [
            {"cweId": "CWE-862", "rationale": "The patch adds a missing check."}
        ],
        "capecRationale": [],
        "draft": True,
    }
    provenance.update(changes)
    return provenance


def x02_errors(provenance: dict[str, Any]) -> list[dict[str, Any]]:
    record = minimal_gcve_record(
        extensions={"bcp-05-x-02": {"x_patch2vuln": provenance}}
    )
    return validate_record(record, "gcve-bcp-05-1.7")


def test_x02_spec_example_passes() -> None:
    assert x02_errors(x02_provenance()) == []


def test_x02_reviewed_output_without_draft_passes() -> None:
    provenance = x02_provenance()
    del provenance["draft"]

    assert x02_errors(provenance) == []


def test_x02_cpe_review_and_retrieval_time_pass() -> None:
    provenance = x02_provenance(
        cpeReview=[
            {
                "cpe": "cpe:2.3:a:example:widget:*:*:*:*:*:*:*:*",
                "api": "https://vulnerability.circl.lu/api/cpe",
                "status": "exact_match",
                "matches": [
                    {
                        "cpe_uri": "cpe:2.3:a:example:widget",
                        "deprecated": False,
                        "deprecated_by": [],
                    }
                ],
                "searchTruncated": False,
            },
            {
                "cpe": "cpe:2.3:a:example:other",
                "api": "x",
                "status": "unavailable",
                "error": "timeout",
            },
        ]
    )
    provenance["patches"][0]["retrievedAt"] = "2026-11-04T10:00:00Z"

    assert x02_errors(provenance) == []


@pytest.mark.parametrize(
    "changes",
    [
        {"patches": [{"source": "a.patch"}]},
        {"patches": [{"source": "a.patch", "patchSha256": "ABC"}]},
        {"cpeReview": [{"cpe": "cpe:2.3:a:x", "api": "x", "status": "maybe"}]},
        {"cpeReview": [{"cpe": "cpe:2.3:a:x", "status": "not_found"}]},
        {"draft": "yes"},
        {"draft": False},
    ],
)
def test_x02_invalid_provenance_fails(changes: dict[str, Any]) -> None:
    assert x02_errors(x02_provenance(**changes)) != []


def x06_patch(**changes: Any) -> dict[str, Any]:
    """A patch artifact in the shape of the BCP-05-X-06 spec example."""
    patch: dict[str, Any] = {
        # sha256 of the embedded b"diff\n"
        "patchSha256": "7c4604d03f399eac32a48edbb7be1710838b70c83ad0e94b60137920945d6c40",
        "sourceCommits": [
            {
                "commitId": "a" * 40,
                "repositoryUrl": "https://git.example.com/project.git",
            },
        ],
        "referenceUrls": ["https://git.example.com/project/commit/" + "a" * 40],
        "downloadUrls": ["https://downloads.example.net/fix.patch"],
        "contentBase64": "ZGlmZgo=",
        "sizeBytes": 5,
        "fileName": "fix.patch",
        "mediaType": "text/x-diff",
        "capturedAt": "2026-12-03T10:00:00Z",
        "license": "MIT",
    }
    patch.update(changes)
    return patch


def x06_errors(*patches: dict[str, Any]) -> list[Any]:
    record = minimal_gcve_record(
        extensions={"bcp-05-x-06": {"x_patchArtifacts": {"patches": list(patches)}}},
    )
    return validate_record(record, "gcve-bcp-05-1.7")


def test_x06_valid_patches_pass() -> None:
    assert x06_errors(x06_patch()) == []
    # Digest only.
    assert x06_errors({"patchSha256": "f" * 64}) == []


@pytest.mark.parametrize(
    "changes",
    [
        {"patchSha256": "A" * 64},
        {"patchSha256": "a" * 40},
        {"contentBase64": "ZGlmZgo"},
        {"contentBase64": "ZGlm\nZgo="},
        {"contentBase64": ""},
        {"sizeBytes": 0},
        {"fileName": "../fix.patch"},
        {"fileName": ".."},
        {"downloadUrls": ["ftp://downloads.example.net/fix.patch"]},
        {"downloadUrls": ["https://user:secret@downloads.example.net/fix.patch"]},
        {"referenceUrls": []},
        {"sourceCommits": [{"repositoryUrl": "https://git.example.com/project.git"}]},
    ],
)
def test_x06_invalid_patches_fail(changes: dict[str, Any]) -> None:
    assert x06_errors(x06_patch(**changes)) != []


def test_x06_needs_a_patch() -> None:
    assert x06_errors() != []


def x06_issues(
    *patches: dict[str, Any], **other_extensions: Any
) -> list[dict[str, Any]]:
    record = minimal_gcve_record(
        extensions={
            "bcp-05-x-06": {"x_patchArtifacts": {"patches": list(patches)}},
            **other_extensions,
        },
    )
    return [
        issue
        for issue in validate_record(record, "gcve-bcp-05-1.7")
        if issue["validator"] == "gcve-bcp-05-x-06"
    ]


def test_x06_matching_embedded_content_passes() -> None:
    assert x06_issues(x06_patch()) == []


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"patchSha256": "0" * 64}, "contentBase64"),
        ({"sizeBytes": 6}, "sizeBytes"),
        # Valid alphabet and padding, but spare bits set: not canonical.
        ({"contentBase64": "ZGlmZgp="}, "contentBase64"),
    ],
)
def test_x06_embedded_content_mismatch_fails(
    changes: dict[str, Any], field: str
) -> None:
    issues = x06_issues(x06_patch(**changes))

    assert [(issue["path"][-1], issue["severity"]) for issue in issues] == [
        (field, "error")
    ]


def test_x06_duplicates_fail() -> None:
    commit = {"commitId": "a" * 40}
    issues = x06_issues(
        {"patchSha256": "f" * 64, "sourceCommits": [commit, dict(commit)]},
        {"patchSha256": "f" * 64},
    )

    assert {tuple(issue["path"][-3:]) for issue in issues} == {
        (0, "sourceCommits", 1),
        ("patches", 1, "patchSha256"),
    }


def test_x06_digest_disagreeing_with_x02_warns() -> None:
    x02 = {
        "x_patch2vuln": x02_provenance(
            commit="a" * 12, patchSha256="1" * 64, patches=[]
        )
    }
    agreeing = {
        "x_patch2vuln": x02_provenance(
            commit="a" * 12, patchSha256="f" * 64, patches=[]
        )
    }
    patch = {"patchSha256": "f" * 64, "sourceCommits": [{"commitId": "a" * 40}]}

    issues = x06_issues(patch, **{"bcp-05-x-02": x02})

    assert [(issue["path"][-1], issue["severity"]) for issue in issues] == [
        ("patchSha256", "warning")
    ]
    assert x06_issues(patch, **{"bcp-05-x-02": agreeing}) == []


def test_x06_large_embedded_content_warns(monkeypatch: pytest.MonkeyPatch) -> None:
    from vulniverse_api.services import patch_artifacts

    monkeypatch.setattr(patch_artifacts, "EMBEDDED_WARNING_BYTES", 4)
    issues = x06_issues(x06_patch())

    assert [(issue["path"][-1], issue["severity"]) for issue in issues] == [
        ("contentBase64", "warning")
    ]
