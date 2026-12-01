"""Host profiles from generate_editor_schemas.py --profile-file.

Run with the backend's tools: uv run --project backend pytest scripts/tests
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))

from generate_editor_schemas import (
    HOST_PROFILE_FORMAT_VERSION,
    GenerationError,
    generate_host_profile,
)

PROJECT_ROOT = SCRIPTS.parent

SCHEMA = {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "type": "object",
    "required": ["title"],
    "properties": {
        "title": {"type": "string", "title": "Title"},
        "score": {"type": "number", "title": "Score"},
    },
}

LAYOUT = {
    "sections": [
        {"id": "main", "label": "Main", "paths": ["title"]},
        {"id": "severity", "label": "Severity", "paths": ["score"]},
    ],
    "controlOptions": {"score": {"width": "short"}},
}


def host_profile(directory: Path, **overrides: Any) -> Path:
    (directory / "note.schema.json").write_text(json.dumps(SCHEMA))
    (directory / "note.layout.json").write_text(json.dumps(LAYOUT))

    config = {
        "id": "host-note-1.0",
        "label": "Note",
        "schema": "note.schema.json",
        "layout": "note.layout.json",
        "emptyRecord": {"title": ""},
        **overrides,
    }
    path = directory / "note.profile-source.json"
    path.write_text(json.dumps(config))
    return path


def test_writes_one_file_the_editor_takes_as_a_profile(tmp_path: Path) -> None:
    output = generate_host_profile(
        PROJECT_ROOT, host_profile(tmp_path), tmp_path / "out", True
    )

    profile = json.loads(output.read_text())

    assert output.name == "host-note-1.0.profile.json"
    assert list(profile) == [
        "formatVersion",
        "id",
        "label",
        "schema",
        "uiSchema",
        "fieldPaths",
        "emptyRecord",
    ]
    assert profile["formatVersion"] == HOST_PROFILE_FORMAT_VERSION
    assert profile["schema"]["properties"]["score"]["type"] == "number"
    assert [tab["label"] for tab in profile["uiSchema"]["elements"]] == [
        "Main",
        "Severity",
    ]
    assert {field["path"] for field in profile["fieldPaths"]} == {"title", "score"}
    assert profile["emptyRecord"] == {"title": ""}


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"schemaOverlay": {"path": "x.json"}}, "unknown keys schemaOverlay"),
        ({"id": ""}, "id must be a non-empty string"),
        ({"id": "../escape"}, "id may only use"),
        ({"id": "cve-5.2.0"}, "is a built-in profile"),
        ({"emptyRecord": []}, "emptyRecord must be an object"),
        ({"description": 1}, "description must be a string"),
    ],
)
def test_refuses_a_malformed_profile_file(
    tmp_path: Path, overrides: dict[str, Any], message: str
) -> None:
    with pytest.raises(GenerationError, match=message):
        generate_host_profile(
            PROJECT_ROOT, host_profile(tmp_path, **overrides), tmp_path, True
        )


def test_strict_refuses_a_layout_path_missing_from_the_schema(tmp_path: Path) -> None:
    source = host_profile(tmp_path)
    (tmp_path / "note.layout.json").write_text(
        json.dumps(
            {"sections": [{"id": "main", "label": "Main", "paths": ["title", "nope"]}]}
        )
    )

    with pytest.raises(GenerationError, match="missing paths"):
        generate_host_profile(PROJECT_ROOT, source, tmp_path / "out", True)

    assert not (tmp_path / "out").exists()


def gcve_profile(directory: Path, schema: dict[str, Any], **overrides: Any) -> Path:
    """A profile file with gcveExtensions, its schema `schema`."""
    path = host_profile(directory, gcveExtensions=True, **overrides)
    (directory / "note.schema.json").write_text(json.dumps(schema))
    (directory / "note.layout.json").write_text(
        json.dumps({"sections": [{"id": "main", "label": "Main", "paths": ["title"]}]})
    )
    return path


WITH_X_GCVE = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "meta": {
            "type": "object",
            "properties": {"x_gcve": {"type": "array", "title": "GCVE entries"}},
        },
    },
}


def controls(node: Any) -> list[dict[str, Any]]:
    if isinstance(node, dict):
        found = [node] if node.get("type") == "Control" else []
        return found + [c for value in node.values() for c in controls(value)]
    if isinstance(node, list):
        return [c for value in node for c in controls(value)]
    return []


def test_gcve_extensions_fill_the_x_gcve_placeholder(tmp_path: Path) -> None:
    output = generate_host_profile(
        PROJECT_ROOT, gcve_profile(tmp_path, WITH_X_GCVE), tmp_path / "out", True
    )

    profile = json.loads(output.read_text())
    x_gcve = profile["schema"]["properties"]["meta"]["properties"]["x_gcve"]
    entry = x_gcve["items"]["properties"]

    assert profile["gcveExtensions"] is True
    assert x_gcve["title"] == "GCVE entries"
    assert {"vulnId", "recordType", "relationships", "language"} <= set(entry)
    registry = json.loads(
        (PROJECT_ROOT / "schemas/extensions/gcve/registry.json").read_text()
    )
    assert set(entry["extensions"]["properties"]) == set(registry)
    assert any(
        field["path"].startswith("meta.x_gcve[].extensions.")
        for field in profile["fieldPaths"]
    )


def test_gcve_extensions_use_the_gcve_renderer_unless_the_layout_picks_one(
    tmp_path: Path,
) -> None:
    source = gcve_profile(tmp_path, WITH_X_GCVE)
    layout: dict[str, Any] = {
        "sections": [{"id": "gcve", "label": "GCVE", "paths": ["meta.x_gcve"]}]
    }

    def renderer() -> str | None:
        (tmp_path / "note.layout.json").write_text(json.dumps(layout))
        output = generate_host_profile(PROJECT_ROOT, source, tmp_path / "out", True)
        profile = json.loads(output.read_text())
        [control] = controls(profile["uiSchema"])
        return control.get("options", {}).get("renderer")

    assert renderer() == "vulniverse-gcve-extension"

    layout["controlOptions"] = {"meta.x_gcve": {"renderer": "something-else"}}
    assert renderer() == "something-else"


@pytest.mark.parametrize(
    ("schema", "message"),
    [
        ({"type": "object", "properties": {"title": {"type": "string"}}}, "no x_gcve"),
        (
            {"type": "object", "properties": {"x_gcve": {"type": "object"}}},
            "x_gcve must be an array",
        ),
    ],
)
def test_gcve_extensions_need_an_x_gcve_array(
    tmp_path: Path, schema: dict[str, Any], message: str
) -> None:
    with pytest.raises(GenerationError, match=message):
        generate_host_profile(
            PROJECT_ROOT, gcve_profile(tmp_path, schema), tmp_path / "out", True
        )


def test_gcve_extensions_must_be_true_or_false(tmp_path: Path) -> None:
    with pytest.raises(GenerationError, match="gcveExtensions must be true or false"):
        generate_host_profile(
            PROJECT_ROOT, host_profile(tmp_path, gcveExtensions="yes"), tmp_path, True
        )


def test_without_gcve_extensions_an_x_gcve_property_stays_as_written(
    tmp_path: Path,
) -> None:
    source = host_profile(tmp_path)
    (tmp_path / "note.schema.json").write_text(json.dumps(WITH_X_GCVE))
    (tmp_path / "note.layout.json").write_text(
        json.dumps({"sections": [{"id": "main", "label": "Main", "paths": ["title"]}]})
    )

    output = generate_host_profile(PROJECT_ROOT, source, tmp_path / "out", True)
    profile = json.loads(output.read_text())

    assert "gcveExtensions" not in profile
    assert (
        "items" not in profile["schema"]["properties"]["meta"]["properties"]["x_gcve"]
    )
