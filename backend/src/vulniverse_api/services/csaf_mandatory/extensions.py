"""CSAF extensions (spec 6.1.60): every ``x_extensions`` entry must match
the generic content schema (6.1.60.1), its own extension schema (6.1.60.2)
and its extension's metadata (6.1.60.3).

6.1.60.2 and 6.1.60.3 need the extension's own files, which the document
only names by URL. Validation never fetches them: an untrusted document
would make the server request any address, and publishing would depend on
servers and files Vulniverse doesn't control. The extensions Vulniverse
knows are kept in ``schemas/extensions/csaf/registry.json`` instead, one
entry per content schema URL with the paths of its content schema and
metadata, relative to the registry. An extension not in it gets a warning
that its content wasn't checked.
"""

from __future__ import annotations

import json
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from referencing import Registry
from referencing.jsonschema import DRAFT202012

from ..profiles import SCHEMAS_ROOT
from .core import Issue, get, mandatory, select, select_all

# Where the known extensions are listed; tests point it elsewhere.
EXTENSIONS_ROOT = SCHEMAS_ROOT / "extensions" / "csaf"

_SCHEMA_URL = "https://docs.oasis-open.org/csaf/csaf/v2.1/schema/"
_UPSTREAM = SCHEMAS_ROOT / "upstream" / "csaf" / "2.1" / "json_schema"

# Each place an x_extensions array may stand, with the key the extension
# metadata gives it. The metadata still names product paths by their
# pre-2.1 name, relationships.
_LOCATIONS = (
    ("$.document.x_extensions", "$.document.x_extensions"),
    (
        "$.product_tree..branches[*].product.x_extensions",
        "$.product_tree.branches..product.x_extensions",
    ),
    (
        "$.product_tree.full_product_names[*].x_extensions",
        "$.product_tree.full_product_names[*].x_extensions",
    ),
    (
        "$.product_tree.product_paths[*].full_product_name.x_extensions",
        "$.product_tree.relationships[*].full_product_name.x_extensions",
    ),
    (
        "$.vulnerabilities[*].metrics[*].content.x_extensions",
        "$.vulnerabilities[*].metrics[*].content.x_extensions",
    ),
    ("$.vulnerabilities[*].x_extensions", "$.vulnerabilities[*].x_extensions"),
    ("$.x_extensions", "$.x_extensions"),
)
_ENTRY_PATHS = tuple(f"{location}[*]" for location, _ in _LOCATIONS)


def _load(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise TypeError(f"{path} must contain a JSON object.")
    return value


def _upstream_registry() -> Registry[Any]:
    """CSAF's extension schemas by URL, for the $refs between them."""
    return Registry().with_resources(
        (_SCHEMA_URL + name, DRAFT202012.create_resource(_load(_UPSTREAM / name)))
        for name in (
            "extension-content.json",
            "extension-metaschema.json",
            "extension-metadata.json",
        )
    )


@dataclass(frozen=True)
class KnownExtension:
    url: str
    content: Draft202012Validator
    # {metadata location key: max_occurrence}
    max_occurrence: dict[str, int]
    incompatible: frozenset[str]


@cache
def known_extensions(root: Path) -> dict[str, KnownExtension]:
    """The registry under ``root``, every file checked against CSAF's
    extension metaschema and metadata schema, so a broken entry fails
    loudly instead of passing documents."""
    registry = _upstream_registry()
    metaschema = Draft202012Validator(
        _load(_UPSTREAM / "extension-metaschema.json"), registry=registry
    )
    metadata_schema = Draft202012Validator(
        _load(_UPSTREAM / "extension-metadata.json"), registry=registry
    )
    known: dict[str, KnownExtension] = {}

    for url, entry in _load(root / "registry.json").items():
        content_schema = _load(root / entry["content"])
        metadata = _load(root / entry["metadata"])

        for validator, value, name in (
            (metaschema, content_schema, entry["content"]),
            (metadata_schema, metadata, entry["metadata"]),
        ):
            errors = [error.message for error in validator.iter_errors(value)]
            if errors:
                raise ValueError(f"CSAF extension {name}: {errors[0]}")

        if content_schema.get("$id") != url or metadata.get("extension_schema") != url:
            raise ValueError(f"CSAF extension {url}: its files name another extension.")

        known[url] = KnownExtension(
            url=url,
            content=Draft202012Validator(content_schema, registry=registry),
            max_occurrence={
                key: requirement["max_occurrence"]
                for key, requirement in metadata["requirement"].items()
            },
            incompatible=frozenset(metadata.get("incompatible_extensions", [])),
        )

    return known


def _known() -> dict[str, KnownExtension]:
    return known_extensions(EXTENSIONS_ROOT)


def _url(extension: Any) -> str | None:
    url = get(extension, "$schema")
    return url if isinstance(url, str) else None


# --- 6.1.60.1 Extension Content Schema ------------------------------------------


@cache
def _extension_content_validator() -> Draft202012Validator:
    return Draft202012Validator(
        _load(_UPSTREAM / "extension-content.json"), registry=_upstream_registry()
    )


@mandatory("6.1.60.1", "Content Schema")
def extension_content_schema(document: dict[str, Any]) -> Iterator[Issue]:
    validator = _extension_content_validator()
    for path, extension in select_all(document, _ENTRY_PATHS):
        for error in validator.iter_errors(extension):
            yield Issue(
                (*path, *error.absolute_path),
                f"extension content schema: {error.message}",
            )


# --- 6.1.60.2 Extension Schema --------------------------------------------------


@mandatory("6.1.60.2", "Extension Schema")
def extension_schema(document: dict[str, Any]) -> Iterator[Issue]:
    known = _known()
    for path, extension in select_all(document, _ENTRY_PATHS):
        url = _url(extension)
        if url is None:
            continue  # 6.1.60.1 reports it
        if url not in known:
            yield Issue(
                (*path, "$schema"),
                f"extension {url} is not known to Vulniverse: its content and "
                "metadata were not checked (6.1.60.2, 6.1.60.3)",
                severity="warning",
            )
            continue
        for error in known[url].content.iter_errors(extension):
            yield Issue(
                (*path, *error.absolute_path),
                f"extension schema {url}: {error.message}",
            )


# --- 6.1.60.3 Extension Metadata ------------------------------------------------


@mandatory("6.1.60.3", "Extension Metadata")
def extension_metadata(document: dict[str, Any]) -> Iterator[Issue]:
    known = _known()
    used: dict[str, list[tuple[Any, ...]]] = {}

    for location, key in _LOCATIONS:
        for path, entries in select(document, location):
            if not isinstance(entries, list):
                continue
            urls = [_url(entry) for entry in entries]
            counts = Counter(url for url in urls if url in known)

            for index, url in enumerate(urls):
                if url in known:
                    used.setdefault(url, []).append((*path, index))

            for url, count in counts.items():
                limit = known[url].max_occurrence.get(key, 0)
                if count > limit:
                    yield Issue(
                        path,
                        f"extension {url} is used {count} times here; its "
                        f"metadata allows {limit}",
                    )

    # Incompatible extensions must not be used in the same document; either
    # side's metadata may declare it, and both sides' entries are marked.
    for url, paths in used.items():
        conflicts = sorted(
            other
            for other in used
            if other in known[url].incompatible or url in known[other].incompatible
        )
        for path in paths if conflicts else []:
            yield Issue(
                path,
                f"extension {url} is incompatible with {', '.join(conflicts)}, "
                "also used in this document",
            )
