#!/usr/bin/env python3

from __future__ import annotations

import argparse
import copy
from collections.abc import Callable
from pathlib import Path
from typing import Any

from helper.console import Console
from helper.errors import ScriptError
from helper.json import load_json_object, write_json


JsonObject = dict[str, Any]

console = Console("vulniverse-schema-generator")


class GenerationError(ScriptError):
    """Generating editor schemas failed."""


def load_gcve_extension_schemas(
    schemas_root: Path,
) -> dict[str, JsonObject]:
    registry_path = schemas_root / "extensions" / "gcve" / "registry.json"

    registry = load_json_object(registry_path)

    result: dict[
        str,
        JsonObject,
    ] = {}

    for extension_id, config in registry.items():
        if not isinstance(
            config,
            dict,
        ):
            raise GenerationError(
                f"Invalid GCVE extension configuration: {extension_id}"
            )

        schema_value = config.get("schema")

        if not isinstance(
            schema_value,
            str,
        ):
            raise GenerationError(f"{extension_id} has no schema path.")

        extension_schema = load_json_object(schemas_root / schema_value)

        # The schema is embedded below another root schema.
        extension_schema.pop(
            "$id",
            None,
        )

        extension_schema.pop(
            "$schema",
            None,
        )

        result[extension_id] = extension_schema

    return result


def write_gcve_frontend_extension_schemas(
    project_root: Path,
    schemas_root: Path,
) -> None:
    """
    Generate the frontend's profile-independent GCVE extension
    schema registry.

    The same registered extension schemas are used both when
    augmenting GCVE authoring schemas and when rendering extension
    values in the read-only preview.
    """

    extension_schemas = load_gcve_extension_schemas(schemas_root)

    output_path = (
        project_root
        / "frontend"
        / "src"
        / "generated"
        / "gcve"
        / "extension-schemas.json"
    )

    write_json(
        output_path,
        extension_schemas,
    )

    console.info("Generated GCVE extension schema bundle.")


def add_gcve_extension_schemas(
    node: Any,
    extension_schemas: dict[
        str,
        JsonObject,
    ],
) -> None:
    if isinstance(
        node,
        list,
    ):
        for item in node:
            add_gcve_extension_schemas(
                item,
                extension_schemas,
            )

        return

    if not isinstance(
        node,
        dict,
    ):
        return

    properties = node.get("properties")

    if isinstance(
        properties,
        dict,
    ):
        x_gcve = properties.get("x_gcve")

        if isinstance(
            x_gcve,
            dict,
        ):
            items = x_gcve.get("items")

            if isinstance(
                items,
                dict,
            ):
                item_properties = items.setdefault(
                    "properties",
                    {},
                )

                if isinstance(
                    item_properties,
                    dict,
                ):
                    extensions = item_properties.setdefault(
                        "extensions",
                        {
                            "type": "object",
                            "title": "GCVE extensions",
                            "properties": {},
                            "additionalProperties": True,
                        },
                    )

                    if not isinstance(
                        extensions,
                        dict,
                    ):
                        raise GenerationError(
                            "GCVE extensions schema is not an object."
                        )

                    extension_properties = extensions.setdefault(
                        "properties",
                        {},
                    )

                    if not isinstance(
                        extension_properties,
                        dict,
                    ):
                        raise GenerationError(
                            "GCVE extension properties are not an object."
                        )

                    for (
                        extension_id,
                        schema,
                    ) in extension_schemas.items():
                        extension_properties[extension_id] = copy.deepcopy(schema)

                    # Unknown future extensions must survive.
                    extensions["additionalProperties"] = True

    for child in node.values():
        add_gcve_extension_schemas(
            child,
            extension_schemas,
        )


def augment_gcve_extensions(
    authoring_schema: JsonObject,
    schemas_root: Path,
    _profile: JsonObject,
) -> None:
    extension_schemas = load_gcve_extension_schemas(schemas_root)

    add_gcve_extension_schemas(
        authoring_schema,
        extension_schemas,
    )


EditorAugmenter = Callable[
    [
        JsonObject,
        Path,
        JsonObject,
    ],
    None,
]


EDITOR_AUGMENTERS: dict[
    str,
    EditorAugmenter,
] = {
    "gcve-extensions": augment_gcve_extensions,
}


def decode_pointer_token(
    token: str,
) -> str:
    return token.replace(
        "~1",
        "/",
    ).replace(
        "~0",
        "~",
    )


def resolve_json_pointer(
    document: Any,
    pointer: str,
) -> Any:
    if pointer == "#":
        return document

    if not pointer.startswith("#/"):
        raise GenerationError(f"Only local JSON references are supported: {pointer}")

    current = document

    for raw_token in pointer[2:].split("/"):
        token = decode_pointer_token(raw_token)

        if isinstance(
            current,
            dict,
        ):
            if token not in current:
                raise GenerationError(f"Reference does not exist: {pointer}")

            current = current[token]

        elif isinstance(
            current,
            list,
        ):
            try:
                current = current[int(token)]

            except (
                ValueError,
                IndexError,
            ) as error:
                raise GenerationError(f"Invalid list reference: {pointer}") from error

        else:
            raise GenerationError(f"Reference cannot be traversed: {pointer}")

    return current


def dereference(
    node: Any,
    root: JsonObject,
    active_refs: tuple[
        str,
        ...,
    ] = (),
) -> Any:
    """
    Resolve local $ref values for the generated authoring schema.

    External references and recursive local references remain unchanged.
    """

    if isinstance(
        node,
        list,
    ):
        return [
            dereference(
                item,
                root,
                active_refs,
            )
            for item in node
        ]

    if not isinstance(
        node,
        dict,
    ):
        return copy.deepcopy(node)

    reference = node.get("$ref")

    if isinstance(
        reference,
        str,
    ):
        if not reference.startswith("#/"):
            return {
                key: dereference(
                    value,
                    root,
                    active_refs,
                )
                for key, value in node.items()
            }

        if reference in active_refs:
            return copy.deepcopy(node)

        referenced_node = resolve_json_pointer(
            root,
            reference,
        )

        expanded = dereference(
            referenced_node,
            root,
            active_refs + (reference,),
        )

        if not isinstance(
            expanded,
            dict,
        ):
            return expanded

        result = copy.deepcopy(expanded)

        for key, value in node.items():
            if key == "$ref":
                continue

            result[key] = dereference(
                value,
                root,
                active_refs,
            )

        return result

    return {
        key: dereference(
            value,
            root,
            active_refs,
        )
        for key, value in node.items()
    }


def strip_nested_ids(
    node: Any,
    *,
    is_root: bool = True,
) -> None:
    """
    Remove $id values from inlined subschemas.

    Repeated $id values in dereferenced subschemas cause AJV to report
    that one identifier resolves to multiple schemas.
    """

    if isinstance(
        node,
        list,
    ):
        for item in node:
            strip_nested_ids(
                item,
                is_root=False,
            )

        return

    if not isinstance(
        node,
        dict,
    ):
        return

    if not is_root:
        node.pop(
            "$id",
            None,
        )

    for value in node.values():
        strip_nested_ids(
            value,
            is_root=False,
        )


def select_variant(
    official_schema: JsonObject,
    title: str,
) -> JsonObject:
    variants = official_schema.get("oneOf")

    if not isinstance(
        variants,
        list,
    ):
        raise GenerationError("Official schema has no root oneOf variants.")

    for candidate in variants:
        if (
            isinstance(
                candidate,
                dict,
            )
            and candidate.get("title") == title
        ):
            expanded = dereference(
                candidate,
                official_schema,
            )

            if not isinstance(
                expanded,
                dict,
            ):
                raise GenerationError("Expanded schema variant is not an object.")

            return expanded

    raise GenerationError(f"Schema variant was not found: {title}")


def schema_for_data_path(
    schema: JsonObject,
    data_path: str,
) -> JsonObject | None:
    current: Any = schema

    if not data_path:
        return schema

    for part in data_path.split("."):
        if not isinstance(
            current,
            dict,
        ):
            return None

        properties = current.get("properties")

        if not isinstance(
            properties,
            dict,
        ):
            return None

        current = properties.get(part)

        if current is None:
            return None

    return (
        current
        if isinstance(
            current,
            dict,
        )
        else None
    )


def scope_for_data_path(
    data_path: str,
) -> str:
    parts = data_path.split(".")

    return "#/" + "/".join(
        item
        for part in parts
        for item in (
            "properties",
            part.replace(
                "~",
                "~0",
            ).replace(
                "/",
                "~1",
            ),
        )
    )


def humanize(
    value: str,
) -> str:
    result: list[str] = []

    for index, character in enumerate(value):
        if index > 0 and character.isupper() and not value[index - 1].isupper():
            result.append(" ")

        result.append(character)

    return (
        "".join(result)
        .replace(
            "_",
            " ",
        )
        .capitalize()
    )


def make_control(
    schema: JsonObject,
    data_path: str,
    control_options: dict[
        str,
        Any,
    ],
) -> JsonObject | None:
    field_schema = schema_for_data_path(
        schema,
        data_path,
    )

    if field_schema is None:
        return None

    final_part = data_path.split(".")[-1]

    title = field_schema.get("title")

    label = (
        title
        if isinstance(
            title,
            str,
        )
        else humanize(final_part)
    )

    control: JsonObject = {
        "type": "Control",
        "scope": scope_for_data_path(data_path),
        "label": label,
    }

    configured_options = control_options.get(
        data_path,
        {},
    )

    options: JsonObject = {}

    if field_schema.get("type") == "array":
        options.update(
            {
                "detail": "GENERATED",
                "showSortButtons": True,
            }
        )

    if isinstance(
        configured_options,
        dict,
    ):
        options.update(copy.deepcopy(configured_options))

    # A layout "label" names the control instead of the schema title.
    control["label"] = options.pop("label", label)

    if options:
        control["options"] = options

    return control


def property_names_at_path(
    schema: JsonObject,
    data_path: str,
) -> list[str]:
    object_schema = schema_for_data_path(
        schema,
        data_path,
    )

    if object_schema is None:
        return []

    properties = object_schema.get("properties")

    if not isinstance(
        properties,
        dict,
    ):
        return []

    return sorted(properties)


def collect_field_catalog(
    schema: JsonObject,
    path: str = "",
) -> list[JsonObject]:
    fields: list[JsonObject] = []

    properties = schema.get("properties")

    if not isinstance(
        properties,
        dict,
    ):
        return fields

    required = schema.get("required")

    required_names = (
        set(required)
        if isinstance(
            required,
            list,
        )
        else set()
    )

    for name, child in properties.items():
        if not isinstance(
            child,
            dict,
        ):
            continue

        child_path = f"{path}.{name}" if path else name

        field_type = child.get("type")

        if not isinstance(
            field_type,
            str,
        ):
            if "enum" in child:
                field_type = "string"

            elif "properties" in child:
                field_type = "object"

            elif "items" in child:
                field_type = "array"

            else:
                field_type = "unknown"

        fields.append(
            {
                "path": child_path,
                "scope": scope_for_data_path(child_path),
                "type": field_type,
                "required": name in required_names,
                "title": child.get("title"),
                "description": child.get("description"),
                "enum": child.get("enum"),
                "format": child.get("format"),
            }
        )

        if field_type == "object":
            fields.extend(
                collect_field_catalog(
                    child,
                    child_path,
                )
            )

        elif field_type == "array":
            items = child.get("items")

            if isinstance(
                items,
                dict,
            ) and (items.get("type") == "object" or "properties" in items):
                fields.extend(
                    collect_field_catalog(
                        items,
                        child_path + "[]",
                    )
                )

    return fields


def frontend_path_catalog(
    field_catalog: list[JsonObject],
) -> list[JsonObject]:
    """
    Return only scalar field information required by Templates path
    autocomplete.
    """

    return [
        {
            "path": field["path"],
            "title": field.get("title"),
            "type": field["type"],
        }
        for field in field_catalog
        if field["type"]
        not in (
            "object",
            "array",
            "unknown",
        )
    ]


def drop_not_required(
    schema: JsonObject,
    profile: JsonObject,
) -> None:
    """validation.notRequired in the manifest: dotted paths of fields the
    base schema requires but this profile doesn't (GCVE records have no
    CVE ID). Removed from the editor schema's required lists here; the
    backend drops their errors the same way (record_validation.py)."""
    validation = profile.get("validation")
    paths = validation.get("notRequired", []) if isinstance(validation, dict) else []

    for dotted in paths:
        *parents, field = str(dotted).split(".")
        node: object = schema

        for part in parents:
            properties = node.get("properties") if isinstance(node, dict) else None
            node = properties.get(part) if isinstance(properties, dict) else None

        if not isinstance(node, dict):
            raise GenerationError(
                f"validation.notRequired: {dotted!r} isn't in the editor schema."
            )

        required = node.get("required")

        if isinstance(required, list):
            node["required"] = [name for name in required if name != field]


def deep_merge(
    base: JsonObject,
    overlay: JsonObject,
) -> JsonObject:
    """
    Recursively merge an overlay without replacing sibling properties.
    """

    merged = copy.deepcopy(base)

    for key, value in overlay.items():
        existing = merged.get(key)

        if isinstance(
            existing,
            dict,
        ) and isinstance(
            value,
            dict,
        ):
            merged[key] = deep_merge(
                existing,
                value,
            )

        else:
            merged[key] = copy.deepcopy(value)

    return merged


def merge_layout(
    base: JsonObject,
    extra: JsonObject,
) -> JsonObject:
    result = copy.deepcopy(base)

    base_sections = result.get(
        "sections",
        [],
    )

    extra_sections = extra.get(
        "sections",
        [],
    )

    if not isinstance(
        base_sections,
        list,
    ) or not isinstance(
        extra_sections,
        list,
    ):
        raise GenerationError("Layout sections must be arrays.")

    result["sections"] = [
        *base_sections,
        *extra_sections,
    ]

    base_hidden = result.get(
        "hiddenPaths",
        [],
    )

    extra_hidden = extra.get(
        "hiddenPaths",
        [],
    )

    if not isinstance(
        base_hidden,
        list,
    ) or not isinstance(
        extra_hidden,
        list,
    ):
        raise GenerationError("Layout hiddenPaths must be arrays.")

    result["hiddenPaths"] = [
        *base_hidden,
        *extra_hidden,
    ]

    base_options = result.get(
        "controlOptions",
        {},
    )

    extra_options = extra.get(
        "controlOptions",
        {},
    )

    if not isinstance(
        base_options,
        dict,
    ) or not isinstance(
        extra_options,
        dict,
    ):
        raise GenerationError("Layout controlOptions must be objects.")

    result["controlOptions"] = {
        **base_options,
        **extra_options,
    }

    return result


def load_editor_layout(
    schemas_root: Path,
    editor_config: JsonObject,
) -> JsonObject:
    layout_value = editor_config.get("layout")

    if not isinstance(
        layout_value,
        str,
    ):
        raise GenerationError("Profile editor configuration has no layout.")

    layout = load_json_object(schemas_root / layout_value)

    extras = editor_config.get(
        "layoutExtras",
        [],
    )

    if not isinstance(
        extras,
        list,
    ):
        raise GenerationError("editor.layoutExtras must be an array.")

    for extra_value in extras:
        if not isinstance(
            extra_value,
            str,
        ):
            raise GenerationError("editor.layoutExtras entries must be strings.")

        extra = load_json_object(schemas_root / extra_value)

        layout = merge_layout(
            layout,
            extra,
        )

    return layout


def create_authoring_schema(
    *,
    schemas_root: Path,
    profile: JsonObject,
    official_schema: JsonObject,
    editor_config: JsonObject,
    augmenter_root: Path | None = None,
) -> tuple[
    JsonObject,
    str | None,
]:
    variant = editor_config.get("variant")

    if variant is None:
        expanded = dereference(
            official_schema,
            official_schema,
        )

        if not isinstance(
            expanded,
            dict,
        ):
            raise GenerationError("Expanded root schema is not an object.")

        # Every local $ref is inlined now.
        expanded.pop("$defs", None)
        expanded.pop("definitions", None)

        authoring_schema = expanded

    elif isinstance(
        variant,
        str,
    ):
        authoring_schema = select_variant(
            official_schema,
            variant,
        )

    else:
        raise GenerationError("editor.variant must be a string when present.")

    strip_nested_ids(authoring_schema)

    overlay_config = profile.get("schemaOverlay")

    if overlay_config is not None:
        if not isinstance(
            overlay_config,
            dict,
        ):
            raise GenerationError("schemaOverlay must be an object.")

        overlay_value = overlay_config.get("path")

        if not isinstance(
            overlay_value,
            str,
        ):
            raise GenerationError("schemaOverlay.path must be a string.")

        overlay = load_json_object(schemas_root / overlay_value)

        # Backend validation may apply the same overlay to each root
        # oneOf branch. The editor schema has already selected or
        # expanded its root, so here the overlay belongs directly on
        # the resulting authoring schema.
        authoring_schema = deep_merge(
            authoring_schema,
            overlay,
        )

    drop_not_required(
        authoring_schema,
        profile,
    )

    augmenter_ids = editor_config.get(
        "augmenters",
        [],
    )

    if not isinstance(
        augmenter_ids,
        list,
    ):
        raise GenerationError("editor.augmenters must be an array.")

    for augmenter_id in augmenter_ids:
        if not isinstance(
            augmenter_id,
            str,
        ):
            raise GenerationError("Editor augmenter IDs must be strings.")

        augmenter = EDITOR_AUGMENTERS.get(augmenter_id)

        if augmenter is None:
            raise GenerationError(f"Unknown editor augmenter: {augmenter_id}")

        augmenter(
            authoring_schema,
            augmenter_root or schemas_root,
            profile,
        )

    return (
        authoring_schema,
        variant,
    )


def build_ui_schema(
    *,
    authoring_schema: JsonObject,
    layout_config: JsonObject,
    editor_config: JsonObject,
) -> tuple[
    JsonObject,
    list[str],
]:
    sections = layout_config.get("sections")

    if not isinstance(
        sections,
        list,
    ):
        raise GenerationError("Layout sections must be an array.")

    hidden_values = layout_config.get(
        "hiddenPaths",
        [],
    )

    if not isinstance(
        hidden_values,
        list,
    ):
        raise GenerationError("Layout hiddenPaths must be an array.")

    hidden_paths = {
        value
        for value in hidden_values
        if isinstance(
            value,
            str,
        )
    }

    control_options = layout_config.get(
        "controlOptions",
        {},
    )

    if not isinstance(
        control_options,
        dict,
    ):
        raise GenerationError("Layout controlOptions must be an object.")

    categories: list[JsonObject] = []

    configured_paths: set[str] = set()

    missing_paths: list[str] = []

    for section in sections:
        if not isinstance(
            section,
            dict,
        ):
            raise GenerationError("Layout section must be an object.")

        section_id = section.get("id")

        section_label = section.get("label")

        paths = section.get("paths")

        if (
            not isinstance(
                section_id,
                str,
            )
            or not isinstance(
                section_label,
                str,
            )
            or not isinstance(
                paths,
                list,
            )
        ):
            raise GenerationError("Invalid section configuration.")

        controls: list[JsonObject] = []

        for value in paths:
            if not isinstance(
                value,
                str,
            ):
                raise GenerationError("Section paths must be strings.")

            configured_paths.add(value)

            if value in hidden_paths:
                continue

            control = make_control(
                authoring_schema,
                value,
                control_options,
            )

            if control is None:
                missing_paths.append(value)

                continue

            controls.append(control)

        if controls:
            categories.append(
                {
                    "type": "Category",
                    "id": section_id,
                    "label": section_label,
                    "elements": controls,
                }
            )

    automatic_root = editor_config.get("autoAdditionalPropertiesFrom")

    automatically_added: list[str] = []

    if automatic_root is not None:
        if not isinstance(
            automatic_root,
            str,
        ):
            raise GenerationError(
                "editor.autoAdditionalPropertiesFrom must be a string when present."
            )

        for property_name in property_names_at_path(
            authoring_schema,
            automatic_root,
        ):
            path = f"{automatic_root}.{property_name}"

            if path in configured_paths or path in hidden_paths:
                continue

            control = make_control(
                authoring_schema,
                path,
                control_options,
            )

            if control is not None:
                automatically_added.append(path)

    if automatically_added:
        controls = [
            control
            for path in automatically_added
            if (
                control := make_control(
                    authoring_schema,
                    path,
                    control_options,
                )
            )
            is not None
        ]

        categories.append(
            {
                "type": "Category",
                "id": "additional",
                "label": "Additional fields",
                "elements": controls,
            }
        )

    return (
        {
            "type": "Categorization",
            "elements": categories,
        },
        missing_paths,
    )


def resolve_profile(
    manifest: JsonObject,
    profile_id: str,
) -> JsonObject:
    profiles = manifest.get("profiles")

    if not isinstance(
        profiles,
        dict,
    ):
        raise GenerationError("manifest.json has no profiles object.")

    profile = profiles.get(profile_id)

    if not isinstance(
        profile,
        dict,
    ):
        raise GenerationError(f"Unknown schema profile: {profile_id}")

    return profile


def build_profile(
    schemas_root: Path,
    profile_id: str,
    profile: JsonObject,
    *,
    prepare_schema: Callable[[JsonObject], dict[str, JsonObject]] | None = None,
    augmenter_root: Path | None = None,
) -> tuple[JsonObject, JsonObject, list[JsonObject], list[str]]:
    """The authoring schema, UI schema and field paths of a profile, and
    the layout paths missing from its schema. Paths in the profile are
    relative to schemas_root; the augmenters read Vulniverse's schemas
    from augmenter_root (schemas_root by default). prepare_schema changes
    the loaded schema first and returns control options per path, which
    apply where the layout sets none of its own."""

    base_schema_value = profile.get("baseSchema")

    if not isinstance(
        base_schema_value,
        str,
    ):
        raise GenerationError(f"{profile_id} has no baseSchema.")

    editor_config = profile.get("editor")

    if not isinstance(
        editor_config,
        dict,
    ):
        raise GenerationError(f"{profile_id} has no editor configuration.")

    official_path = schemas_root / base_schema_value

    official_schema = load_json_object(official_path)

    default_control_options = (
        prepare_schema(official_schema) if prepare_schema is not None else {}
    )

    layout_config = load_editor_layout(
        schemas_root,
        editor_config,
    )

    if default_control_options:
        control_options = layout_config.setdefault("controlOptions", {})

        if not isinstance(control_options, dict):
            raise GenerationError("Layout controlOptions must be an object.")

        for path, defaults in default_control_options.items():
            options = control_options.setdefault(path, {})

            if not isinstance(options, dict):
                raise GenerationError(
                    f"Layout controlOptions.{path} must be an object."
                )

            for key, value in defaults.items():
                options.setdefault(key, value)

    (
        authoring_schema,
        variant,
    ) = create_authoring_schema(
        schemas_root=schemas_root,
        profile=profile,
        official_schema=official_schema,
        editor_config=editor_config,
        augmenter_root=augmenter_root,
    )

    # The editor's Ajv only speaks draft-07. Inlined $refs leave plain
    # draft-07 keywords for CVE and OSV.
    # shortcut: 2020-12-only keywords (prefixItems, unevaluated*) would be
    # ignored by the editor; switch editorAjv to Ajv2020 if a profile needs them.
    authoring_schema["$schema"] = "http://json-schema.org/draft-07/schema#"

    authoring_schema["$id"] = (
        f"https://vulniverse.invalid/schemas/{profile_id}/authoring.schema.json"
    )

    label = profile.get("label")

    if not isinstance(
        label,
        str,
    ):
        label = profile_id

    variant_suffix = f" {variant}" if variant else ""

    authoring_schema["title"] = f"Vulniverse {label}{variant_suffix} authoring schema"

    (
        ui_schema,
        missing_paths,
    ) = build_ui_schema(
        authoring_schema=authoring_schema,
        layout_config=layout_config,
        editor_config=editor_config,
    )

    field_paths = frontend_path_catalog(collect_field_catalog(authoring_schema))

    return authoring_schema, ui_schema, field_paths, missing_paths


def report_missing_paths(
    missing_paths: list[str],
    strict: bool,
) -> None:
    if not missing_paths:
        return

    console.warning("Configured layout paths were not present:")

    for path in sorted(set(missing_paths)):
        console.warning(f"  - {path}")

    if strict:
        raise GenerationError("Schema generation found missing paths.")


def generate(
    project_root: Path,
    profile_id: str,
    strict: bool,
) -> None:
    schemas_root = project_root / "schemas"

    manifest = load_json_object(schemas_root / "manifest.json")

    profile = resolve_profile(
        manifest,
        profile_id,
    )

    (
        authoring_schema,
        ui_schema,
        field_paths,
        missing_paths,
    ) = build_profile(
        schemas_root,
        profile_id,
        profile,
    )

    frontend_directory = (
        project_root / "frontend" / "src" / "generated" / "schemas" / profile_id
    )

    write_json(
        frontend_directory / "authoring.schema.json",
        authoring_schema,
    )

    write_json(
        frontend_directory / "ui.schema.json",
        ui_schema,
    )

    write_json(
        frontend_directory / "field-paths.json",
        field_paths,
    )

    editor_config = profile["editor"]

    augmenter_ids = editor_config.get(
        "augmenters",
        [],
    )

    if (
        isinstance(
            augmenter_ids,
            list,
        )
        and "gcve-extensions" in augmenter_ids
    ):
        write_gcve_frontend_extension_schemas(
            project_root,
            schemas_root,
        )

    console.info(f"Generated editor schema for {profile_id}.")

    report_missing_paths(missing_paths, strict)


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


def fill_gcve_entries(
    schema: JsonObject,
    entry: JsonObject,
) -> list[str]:
    """Gives every x_gcve array the schema reaches through properties
    Vulniverse's GCVE entry; their dotted paths."""

    paths: list[str] = []

    def visit(node: JsonObject, prefix: str) -> None:
        properties = node.get("properties")

        if not isinstance(properties, dict):
            return

        for name, child in properties.items():
            if not isinstance(child, dict):
                continue

            path = f"{prefix}{name}"

            if name == "x_gcve":
                if child.get("type") != "array":
                    raise GenerationError(
                        f"{path} must be an array, as in GCVE-BCP-05."
                    )

                child["items"] = copy.deepcopy(entry)
                paths.append(path)
            else:
                visit(child, f"{path}.")

    visit(schema, "")
    return paths


def generate_host_profile(
    project_root: Path,
    profile_file: Path,
    out_directory: Path,
    strict: bool,
) -> Path:
    """A host's own profile, from its profile file: the schema and layout
    it names (relative to the file) turned into one <id>.profile.json for
    the editor's `profiles` property. Host profiles get only a schema and
    a layout: overlays, variants and augmenters stay with the built-in
    profiles."""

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
    if not all(
        char.isalnum() or char in "._-" for char in profile_id
    ) or profile_id.startswith("."):
        raise GenerationError(
            f"{profile_file}: id may only use letters, digits, '.', '_' and '-'."
        )

    builtin = load_json_object(project_root / "schemas" / "manifest.json").get(
        "profiles", {}
    )

    if profile_id in builtin:
        raise GenerationError(
            f"{profile_file}: {profile_id} is a built-in profile; pick another id."
        )

    editor: JsonObject = {"layout": layout}

    def prepare_gcve(loaded: JsonObject) -> dict[str, JsonObject]:
        entry = load_json_object(
            project_root / "schemas" / "extensions" / "gcve" / "entry.schema.json"
        )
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

    (
        authoring_schema,
        ui_schema,
        field_paths,
        missing_paths,
    ) = build_profile(
        profile_file.parent,
        profile_id,
        {"label": label, "baseSchema": schema, "editor": editor},
        prepare_schema=prepare_gcve if gcve_extensions else None,
        augmenter_root=project_root / "schemas",
    )

    report_missing_paths(missing_paths, strict)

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


def parse_arguments() -> argparse.Namespace:
    project_root = Path(__file__).resolve().parents[1]

    parser = argparse.ArgumentParser(
        description=(
            "Generate Vulniverse editor schemas from a configured schema profile."
        )
    )

    parser.add_argument(
        "--project-root",
        type=Path,
        default=project_root,
        help=("Vulniverse repository root."),
    )

    parser.add_argument(
        "--profile",
        default=None,
        help=(
            "Profile ID from schemas/manifest.json. Defaults to currentProfiles.cve."
        ),
    )

    parser.add_argument(
        "--profile-file",
        type=Path,
        default=None,
        help=(
            "A host's own profile file (id, label, description, schema, layout, "
            "emptyRecord); writes <id>.profile.json to --out instead."
        ),
    )

    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help=("Directory for --profile-file's output."),
    )

    parser.add_argument(
        "--strict",
        action="store_true",
        help=("Fail if configured layout paths do not exist in the schema."),
    )

    return parser.parse_args()


def main() -> int:
    args = parse_arguments()

    project_root = args.project_root.expanduser().resolve()

    if args.profile_file or args.out:
        if not (args.profile_file and args.out) or args.profile:
            raise GenerationError("--profile-file needs --out, and not --profile.")

        generate_host_profile(
            project_root,
            args.profile_file.expanduser().resolve(),
            args.out.expanduser().resolve(),
            args.strict,
        )

        return 0

    if args.profile:
        profile_id = args.profile

    else:
        manifest = load_json_object(project_root / "schemas" / "manifest.json")

        current_profiles = manifest.get("currentProfiles")

        if not isinstance(
            current_profiles,
            dict,
        ):
            raise GenerationError("No currentProfiles object in manifest.")

        profile_id = current_profiles.get("cve")

        if not isinstance(
            profile_id,
            str,
        ):
            raise GenerationError("No current CVE profile configured.")

    generate(
        project_root,
        profile_id,
        args.strict,
    )

    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())

    except ScriptError as error:
        console.error(str(error))

        raise SystemExit(2)
