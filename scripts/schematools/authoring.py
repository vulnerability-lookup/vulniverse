"""The authoring schema: what the editor validates and renders a record with.

Built from the profile's upstream schema in five steps:

1. mark the definitions listed in ``editor.markDefinitions``,
2. pick the editor's variant (CVE's root ``oneOf`` branch "Published") or,
   without one, take the whole schema; inline every ``$ref`` either way,
3. strip nested ``$id`` values,
4. merge the profile's ``schemaOverlay`` on top and drop the fields in
   ``validation.notRequired`` from the required lists,
5. run the profile's ``editor.augmenters``.
"""

import copy
from collections.abc import Callable
from pathlib import Path

from . import gcve
from .errors import GenerationError
from .files import load_json_object
from .jsontypes import JsonObject, as_dict, require_dict, require_str, str_list
from .refs import dereference, drop_unused_definitions, strip_nested_ids

# The editor picks its validator (Ajv or Ajv2020) from the authoring
# schema's $schema. Inlined $refs leave plain draft-07 keywords for CVE and
# OSV; a profile using 2020-12-only keywords (CSAF's unevaluatedItems,
# dependentRequired) sets editor.dialect to "2020-12".
EDITOR_DIALECTS = {
    "draft-07": "http://json-schema.org/draft-07/schema#",
    "2020-12": "https://json-schema.org/draft/2020-12/schema",
}

# Added to the definitions named in editor.markDefinitions, so every inlined
# copy still says what it is: e.g. CSAF's product ID references, which the
# editor gives a picker, or which get their own title next to the $ref.
DEFINITION_MARKER = "x-vulniverse-definition"

# (authoring schema, schemas/ folder, profile), changing the schema in place.
EditorAugmenter = Callable[[JsonObject, Path, JsonObject], None]

AUGMENTERS: dict[str, EditorAugmenter] = {
    "gcve-extensions": gcve.augment,
}


def select_variant(official_schema: JsonObject, title: str) -> JsonObject:
    """The root ``oneOf`` branch titled ``title``, dereferenced."""
    variants = official_schema.get("oneOf")

    if not isinstance(variants, list):
        raise GenerationError("Official schema has no root oneOf variants.")

    for candidate in variants:
        if isinstance(candidate, dict) and candidate.get("title") == title:
            return require_dict(
                dereference(candidate, official_schema),
                "Expanded schema variant",
                GenerationError,
            )

    raise GenerationError(f"Schema variant was not found: {title}")


def expand_whole_schema(
    official_schema: JsonObject, schemas_root: Path, profile: JsonObject
) -> JsonObject:
    """The whole schema with references inlined, including ``schemaResources``."""
    resources = {
        url: load_json_object(schemas_root / path)
        for url, path in as_dict(profile.get("schemaResources")).items()
    }
    expanded = require_dict(
        dereference(official_schema, official_schema, resources=resources),
        "Expanded root schema",
        GenerationError,
    )
    drop_unused_definitions(expanded)
    return expanded


def mark_definitions(official_schema: JsonObject, names: list[str]) -> JsonObject:
    """A copy of the schema whose named ``$defs``/``definitions`` carry
    :data:`DEFINITION_MARKER`; ``dereference`` then copies the mark along."""
    marked = copy.deepcopy(official_schema)

    for name in names:
        definition = as_dict(marked.get("$defs")).get(name) or as_dict(
            marked.get("definitions")
        ).get(name)

        if not isinstance(definition, dict):
            raise GenerationError(f"editor.markDefinitions: no definition named {name!r}")

        definition[DEFINITION_MARKER] = name

    return marked


def deep_merge(base: JsonObject, overlay: JsonObject) -> JsonObject:
    """``base`` with ``overlay`` merged in; nested objects merge, not replace."""
    merged = copy.deepcopy(base)

    for key, value in overlay.items():
        existing = merged.get(key)

        if isinstance(existing, dict) and isinstance(value, dict):
            merged[key] = deep_merge(existing, value)
        else:
            merged[key] = copy.deepcopy(value)

    return merged


def apply_overlay(schema: JsonObject, schemas_root: Path, profile: JsonObject) -> JsonObject:
    overlay_config = profile.get("schemaOverlay")

    if overlay_config is None:
        return schema

    overlay_config = require_dict(overlay_config, "schemaOverlay", GenerationError)
    path = require_str(overlay_config.get("path"), "schemaOverlay.path", GenerationError)

    # Backend validation may apply the overlay to each root oneOf branch.
    # The authoring schema has already selected or expanded its root, so
    # here the overlay belongs directly on it.
    return deep_merge(schema, load_json_object(schemas_root / path))


def drop_not_required(schema: JsonObject, profile: JsonObject) -> None:
    """validation.notRequired in the manifest: dotted paths of fields the
    base schema requires but this profile doesn't (GCVE records have no
    CVE ID). Removed from the editor schema's required lists here; the
    backend drops their errors the same way (record_validation.py)."""
    for dotted in str_list(
        as_dict(profile.get("validation")).get("notRequired", []),
        "validation.notRequired",
        GenerationError,
    ):
        *parents, field = dotted.split(".")
        node: object = schema

        for part in parents:
            properties = node.get("properties") if isinstance(node, dict) else None
            node = properties.get(part) if isinstance(properties, dict) else None

        if not isinstance(node, dict):
            raise GenerationError(f"validation.notRequired: {dotted!r} isn't in the editor schema.")

        required = node.get("required")

        if isinstance(required, list):
            node["required"] = [name for name in required if name != field]


def augmenter_ids(editor_config: JsonObject) -> list[str]:
    return str_list(editor_config.get("augmenters", []), "editor.augmenters", GenerationError)


def run_augmenters(
    schema: JsonObject, schemas_root: Path, profile: JsonObject, editor_config: JsonObject
) -> None:
    for augmenter_id in augmenter_ids(editor_config):
        augmenter = AUGMENTERS.get(augmenter_id)

        if augmenter is None:
            raise GenerationError(f"Unknown editor augmenter: {augmenter_id}")

        augmenter(schema, schemas_root, profile)


def create_authoring_schema(
    profile_id: str,
    profile: JsonObject,
    schemas_root: Path,
    *,
    prepare_schema: Callable[[JsonObject], object] | None = None,
    augmenter_root: Path | None = None,
) -> JsonObject:
    """The complete authoring schema of one profile. prepare_schema changes
    the loaded base schema first; the augmenters read Vulniverse's schemas
    from augmenter_root (schemas_root by default)."""
    editor_config = require_dict(
        profile.get("editor"), f"{profile_id} editor configuration", GenerationError
    )
    official_schema = load_json_object(
        schemas_root
        / require_str(profile.get("baseSchema"), f"{profile_id} baseSchema", GenerationError)
    )
    if prepare_schema is not None:
        prepare_schema(official_schema)

    official_schema = mark_definitions(
        official_schema,
        str_list(
            editor_config.get("markDefinitions", []), "editor.markDefinitions", GenerationError
        ),
    )
    variant = editor_config.get("variant")

    if variant is None:
        schema = expand_whole_schema(official_schema, schemas_root, profile)
    else:
        variant = require_str(variant, "editor.variant", GenerationError)
        schema = select_variant(official_schema, variant)

    strip_nested_ids(schema)
    schema = apply_overlay(schema, schemas_root, profile)
    drop_not_required(schema, profile)
    run_augmenters(schema, augmenter_root or schemas_root, profile, editor_config)

    label = profile.get("label")
    label = label if isinstance(label, str) else profile_id
    variant_suffix = f" {variant}" if variant else ""

    dialect = editor_config.get("dialect", "draft-07")
    if dialect not in EDITOR_DIALECTS:
        raise GenerationError(f"{profile_id}: unknown editor.dialect {dialect!r}")

    schema["$schema"] = EDITOR_DIALECTS[dialect]
    schema["$id"] = f"https://vulniverse.invalid/schemas/{profile_id}/authoring.schema.json"
    schema["title"] = f"Vulniverse {label}{variant_suffix} authoring schema"
    return schema
