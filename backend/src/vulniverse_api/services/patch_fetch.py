"""BCP-05-X-06 artifacts from a forge commit URL: the patch is downloaded
server-side (forges don't allow browsers to) and hashed like an uploaded
file. Only GitHub, GitLab and Codeberg, with the patch URL rebuilt from
the parsed commit, so a record can't make the server request any other
host (SSRF)."""

from __future__ import annotations

import base64
import hashlib
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

import httpx

MAX_PATCH_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 3
TIMEOUT = httpx.Timeout(20.0, connect=5.0)
PATCH_MEDIA_TYPES = frozenset({"text/plain", "text/x-patch", "text/x-diff"})

# Replaced in tests.
TRANSPORT: httpx.BaseTransport | None = None

_SEGMENT = r"[A-Za-z0-9_.-]+"
_SHA = r"([0-9a-fA-F]{7,64})"
_SUFFIX = r"(?:\.patch|\.diff)?/?"

# host -> (commit path pattern, patch path template); group 1 the
# repository path, group 2 the commit.
FORGES: dict[str, tuple[re.Pattern[str], str]] = {
    "github.com": (
        re.compile(rf"/({_SEGMENT}/{_SEGMENT})/commit/{_SHA}{_SUFFIX}"),
        "/{repository}/commit/{commit}.patch",
    ),
    # GitLab groups can nest.
    "gitlab.com": (
        re.compile(rf"/((?:{_SEGMENT}/)+{_SEGMENT})/-/commit/{_SHA}{_SUFFIX}"),
        "/{repository}/-/commit/{commit}.patch",
    ),
    "codeberg.org": (
        re.compile(rf"/({_SEGMENT}/{_SEGMENT})/commit/{_SHA}{_SUFFIX}"),
        "/{repository}/commit/{commit}.patch",
    ),
}


class PatchFetchError(Exception):
    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class ForgeCommit:
    patch_url: str
    repository_url: str
    # Only a full ID: the patch's own "From" line can name another commit
    # (GitHub's patch of a merge starts with a parent's).
    commit_id: str | None


def forge_commit(url: str) -> ForgeCommit:
    """The forge patch URL for a commit URL; ValueError for anything else."""
    parts = urlsplit(url.strip())
    forge = FORGES.get(parts.hostname or "")

    if (
        parts.scheme != "https"
        or forge is None
        or parts.port is not None
        or parts.username is not None
        or parts.password is not None
    ):
        raise ValueError("Only GitHub, GitLab and Codeberg commit URLs can be fetched.")

    pattern, template = forge
    match = pattern.fullmatch(parts.path)

    if match is None:
        raise ValueError(
            "This is not a commit URL; pull requests and branches change over time."
        )

    repository, commit = match.group(1), match.group(2).lower()
    origin = f"https://{parts.hostname}"

    return ForgeCommit(
        patch_url=origin + template.format(repository=repository, commit=commit),
        repository_url=f"{origin}/{repository}",
        commit_id=commit if len(commit) in (40, 64) else None,
    )


def _download(client: httpx.Client, url: str) -> tuple[bytes, str]:
    host = urlsplit(url).hostname

    for _ in range(MAX_REDIRECTS + 1):
        with client.stream("GET", url) as response:
            if response.is_redirect:
                target = urlsplit(
                    str(response.url.join(response.headers.get("location", "")))
                )

                # Within the forge only, so a redirect can't reach elsewhere.
                if target.scheme != "https" or target.hostname != host:
                    raise PatchFetchError("The forge redirected to another host.")

                url = target.geturl()
                continue

            if response.status_code == 404:
                raise PatchFetchError(
                    "The forge has no such commit (or the repository is private).", 404
                )

            if response.status_code == 429:
                raise PatchFetchError(
                    "The forge is rate limiting requests; try again later.", 429
                )

            if response.status_code != 200:
                raise PatchFetchError(
                    f"The forge answered with status {response.status_code}."
                )

            media_type = (
                response.headers.get("content-type", "").split(";")[0].strip().lower()
            )

            # A private GitLab repository answers with its sign-in page.
            if media_type not in PATCH_MEDIA_TYPES:
                raise PatchFetchError(
                    "The forge did not return a patch (is the repository private?)."
                )

            body = bytearray()

            for chunk in response.iter_bytes():
                body.extend(chunk)

                if len(body) > MAX_PATCH_BYTES:
                    raise PatchFetchError("The patch is larger than 5 MiB.", 413)

            if not body:
                raise PatchFetchError("The forge returned an empty patch.")

            return bytes(body), media_type

    raise PatchFetchError("The forge redirected too often.")


def fetch_patch(url: str, embed: bool) -> dict[str, Any]:
    """X-06 patch fields for a commit URL: digest, size, name, media type,
    capture time, download URL, source commit, and content if asked."""
    commit = forge_commit(url)

    try:
        with httpx.Client(
            transport=TRANSPORT,
            timeout=TIMEOUT,
            follow_redirects=False,
            headers={"User-Agent": "Vulniverse"},
        ) as client:
            body, media_type = _download(client, commit.patch_url)
    except httpx.TimeoutException as exc:
        raise PatchFetchError("The forge did not answer in time.", 504) from exc
    except httpx.HTTPError as exc:
        raise PatchFetchError("The forge could not be reached.") from exc

    digest = hashlib.sha256(body).hexdigest()
    fields: dict[str, Any] = {
        "patchSha256": digest,
        "sizeBytes": len(body),
        "fileName": f"{(commit.commit_id or digest)[:12]}.patch",
        "mediaType": media_type,
        "capturedAt": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "downloadUrls": [commit.patch_url],
    }

    if commit.commit_id:
        fields["sourceCommits"] = [
            {"commitId": commit.commit_id, "repositoryUrl": commit.repository_url}
        ]

    if embed:
        fields["contentBase64"] = base64.b64encode(body).decode("ascii")

    return fields
