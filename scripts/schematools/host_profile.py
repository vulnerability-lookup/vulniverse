"""A host's own profile: ``generate_editor_schemas.py --profile-file``.

The schema and layout a host's profile file names (relative to the file)
become one ``<id>.profile.json`` for the editor's ``profiles`` property.
Host profiles get only a schema and a layout: overlays, variants and
augmenters stay with the built-in profiles.
"""

import copy
from pathlib import Path

from .errors import GenerationError
from .files import load_json_object, write_json
from .generate import build_profile, console, report_missing
from .jsontypes import JsonObject, as_dict
from .manifest import load_manifest, manifest_path

# The version of the host profile files this script writes; the editor
# refuses a file of another version. Raise it when their shape changes.
HOST_PROFILE_FORMAT_VERSION = 1

HOST_PROFILE_KEYS = {
    "id",
    "label",
    "description",
    "schema",
    "layout",
    "emptyRecord",
    "gcveExtensions",
}

GCVE_EXTENSION_RENDERER = "vulniverse-gcve-extension"


def fill_gcve_entries(schema: JsonObject, entry: JsonObject) -> list[str]:
    """Gives every x_gcve array the schema reaches through properties
    Vulniverse's GCVE entry; their dotted paths."""
    paths: list[str] = []

    def visit(node: JsonObject, prefix: str) -> None:
        for name, child in as_dict(node.get("properties")).items():
            if not isinstance(child, dict):
                continue

            path = f"{prefix}{name}"

            if name == "x_gcve":
                if child.get("type") != "array":
                    raise GenerationError(f"{path} must be an array, as in GCVE-BCP-05.")

                child["items"] = copy.deepcopy(entry)
                paths.append(path)
            else:
                visit(child, f"{path}.")

    visit(schema, "")
    return paths


def generate_host_profile(
    project_root: Path, profile_file: Path, out_directory: Path, strict: bool
) -> Path:
    """Writes ``<id>.profile.json`` to out_directory; its path."""
    config = load_json_object(profile_file)
    unknown = sorted(set(config) - HOST_PROFILE_KEYS)

    if unknown:
        raise GenerationError(
            f"{profile_file}: unknown keys {', '.join(unknown)}; "
            f"a host profile has {', '.join(sorted(HOST_PROFILE_KEYS))}."
        )

    profile_id = config.get("id")
    label = config.get("label")
    description = config.get("description")
    schema = config.get("schema")
    layout = config.get("layout")
    empty_record = config.get("emptyRecord")
    gcve_extensions = config.get("gcveExtensions", False)

    for name, value in (
        ("id", profile_id),
        ("label", label),
        ("schema", schema),
        ("layout", layout),
    ):
        if not isinstance(value, str) or not value:
            raise GenerationError(f"{profile_file}: {name} must be a non-empty string.")

    assert isinstance(profile_id, str)

    if description is not None and not isinstance(description, str):
        raise GenerationError(f"{profile_file}: description must be a string.")

    if not isinstance(empty_record, dict):
        raise GenerationError(f"{profile_file}: emptyRecord must be an object.")

    if not isinstance(gcve_extensions, bool):
        raise GenerationError(f"{profile_file}: gcveExtensions must be true or false.")

    # The id names the output file, so keep it to a safe file name.
    if profile_id.startswith(".") or not all(
        char.isalnum() or char in "._-" for char in profile_id
    ):
        raise GenerationError(f"{profile_file}: id may only use letters, digits, '.', '_' and '-'.")

    schemas_root = project_root / "schemas"

    if profile_id in load_manifest(manifest_path(schemas_root), GenerationError)["profiles"]:
        raise GenerationError(
            f"{profile_file}: {profile_id} is a built-in profile; pick another id."
        )

    editor: JsonObject = {"layout": layout}

    def prepare_gcve(loaded: JsonObject) -> dict[str, JsonObject]:
        entry = load_json_object(schemas_root / "extensions" / "gcve" / "entry.schema.json")
        entry.pop("$comment", None)
        paths = fill_gcve_entries(loaded, entry)

        if not paths:
            raise GenerationError(
                f"{profile_file}: gcveExtensions is set, but the schema has no "
                'x_gcve property; add one where the entries go, e.g. "x_gcve": '
                '{"type": "array"}.'
            )

        # The GCVE entries' own editor, unless the layout picks another.
        return {path: {"renderer": GCVE_EXTENSION_RENDERER} for path in paths}

    if gcve_extensions:
        editor["augmenters"] = ["gcve-extensions"]

    authoring_schema, ui_schema, field_paths, missing_paths = build_profile(
        profile_file.parent,
        profile_id,
        {"label": label, "baseSchema": schema, "editor": editor},
        prepare_schema=prepare_gcve if gcve_extensions else None,
        augmenter_root=schemas_root,
    )

    report_missing(profile_id, missing_paths, strict)

    output = {
        "formatVersion": HOST_PROFILE_FORMAT_VERSION,
        "id": profile_id,
        "label": label,
        **({"description": description} if description else {}),
        "schema": authoring_schema,
        "uiSchema": ui_schema,
        "fieldPaths": field_paths,
        "emptyRecord": empty_record,
        **({"gcveExtensions": True} if gcve_extensions else {}),
    }
    output_path = out_directory / f"{profile_id}.profile.json"
    write_json(output_path, output)
    console.info(f"Generated host profile {profile_id}: {output_path}")
    return output_path
