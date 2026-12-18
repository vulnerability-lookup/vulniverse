"""BCP-05-X-06 checks a JSON Schema can't express: unique digests and
commits, embedded content matching its digest and size, and agreement
with BCP-05-X-02. Nothing is fetched, as the spec requires."""

from __future__ import annotations

import base64
import binascii
import hashlib
from typing import Any

EXTENSION_ID = "bcp-05-x-06"

# Embedded content above this is allowed, but heavy for every consumer.
EMBEDDED_WARNING_BYTES = 1024 * 1024


def _issue(path: list[Any], message: str, severity: str = "error") -> dict[str, Any]:
    return {
        "path": path,
        "schemaPath": [],
        "message": message,
        "validator": "gcve-bcp-05-x-06",
        "severity": severity,
    }


def _decode(text: str) -> bytes | None:
    """Canonical Base64 only: padded, no whitespace, zero spare bits."""
    try:
        decoded = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        return None

    return decoded if base64.b64encode(decoded).decode("ascii") == text else None


def _x02_digests_by_commit(extensions: dict[str, Any]) -> dict[str, set[str]]:
    """X-02's analysed commits (possibly abbreviated) and their digests."""
    x02 = extensions.get("bcp-05-x-02")
    provenance = x02.get("x_patch2vuln") if isinstance(x02, dict) else None

    if not isinstance(provenance, dict):
        return {}

    patches = provenance.get("patches")
    sources = [provenance, *(patches if isinstance(patches, list) else [])]
    result: dict[str, set[str]] = {}

    for source in sources:
        if not isinstance(source, dict):
            continue

        commit, digest = source.get("commit"), source.get("patchSha256")

        if isinstance(commit, str) and commit and isinstance(digest, str):
            result.setdefault(commit.lower(), set()).add(digest)

    return result


def _x02_digests_for(commit_id: str, x02: dict[str, set[str]]) -> set[str]:
    commit_id = commit_id.lower()

    # X-02 may give a short commit ID; 7 characters is Git's shortest.
    return {
        digest
        for commit, digests in x02.items()
        if len(commit) >= 7 and commit_id.startswith(commit)
        for digest in digests
    }


def patch_artifact_issues(
    extensions: dict[str, Any],
    extensions_path: list[Any],
) -> list[dict[str, Any]]:
    """Issues for one x_gcve entry's extensions. Values of the wrong type
    are left to schema validation."""
    artifacts = extensions.get(EXTENSION_ID)
    patches = (
        artifacts.get("x_patchArtifacts", {}).get("patches")
        if isinstance(artifacts, dict)
        and isinstance(artifacts.get("x_patchArtifacts"), dict)
        else None
    )

    if not isinstance(patches, list):
        return []

    base = [*extensions_path, EXTENSION_ID, "x_patchArtifacts", "patches"]
    x02 = _x02_digests_by_commit(extensions)
    issues: list[dict[str, Any]] = []
    seen_digests: dict[str, int] = {}

    for index, patch in enumerate(patches):
        if not isinstance(patch, dict):
            continue

        path = [*base, index]
        digest = patch.get("patchSha256")

        if isinstance(digest, str):
            if digest in seen_digests:
                issues.append(
                    _issue(
                        [*path, "patchSha256"],
                        f"The same digest is already listed as patch {seen_digests[digest] + 1}; "
                        "list each artifact once.",
                    )
                )
            else:
                seen_digests[digest] = index

        commits = patch.get("sourceCommits")
        seen_commits: set[tuple[str, str | None]] = set()

        for commit_index, commit in enumerate(
            commits if isinstance(commits, list) else []
        ):
            commit_id = commit.get("commitId") if isinstance(commit, dict) else None

            if not isinstance(commit_id, str):
                continue

            repository = commit.get("repositoryUrl")
            key = (commit_id, repository if isinstance(repository, str) else None)

            if key in seen_commits:
                issues.append(
                    _issue(
                        [*path, "sourceCommits", commit_index],
                        "This commit and repository are already listed for this patch.",
                    )
                )

            seen_commits.add(key)

            other = _x02_digests_for(commit_id, x02)

            if isinstance(digest, str) and other and digest not in other:
                issues.append(
                    _issue(
                        [*path, "patchSha256"],
                        f"BCP-05-X-02 gives a different digest for commit {commit_id[:12]}. "
                        "If both describe the same patch file, the digests must agree.",
                        "warning",
                    )
                )

        content = patch.get("contentBase64")

        if not isinstance(content, str):
            continue

        content_path = [*path, "contentBase64"]
        decoded = _decode(content)

        if not decoded:
            issues.append(
                _issue(
                    content_path,
                    "The embedded content is not canonical, non-empty Base64.",
                )
            )
            continue

        size = patch.get("sizeBytes")

        if (
            isinstance(size, int)
            and not isinstance(size, bool)
            and size != len(decoded)
        ):
            issues.append(
                _issue(
                    [*path, "sizeBytes"],
                    f"The embedded content is {len(decoded)} bytes, not {size}.",
                )
            )

        if isinstance(digest, str) and hashlib.sha256(decoded).hexdigest() != digest:
            issues.append(
                _issue(
                    content_path,
                    "The embedded content does not match patchSha256 (artifact verification failure).",
                )
            )

        if len(decoded) > EMBEDDED_WARNING_BYTES:
            issues.append(
                _issue(
                    content_path,
                    f"The embedded content is {len(decoded) // 1024} KiB; consider a digest with "
                    "download URLs instead.",
                    "warning",
                )
            )

    return issues
