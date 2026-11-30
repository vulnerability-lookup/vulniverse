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
