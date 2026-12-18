from __future__ import annotations

import base64
import hashlib
from collections.abc import Callable

import httpx
import pytest
from flask.testing import FlaskClient

from vulniverse_api.services import patch_fetch
from vulniverse_api.services.patch_fetch import (
    PatchFetchError,
    fetch_patch,
    forge_commit,
)

SHA = "a" * 40
PATCH = b"From aaaa Mon Sep 17 00:00:00 2001\n\ndiff --git a/x b/x\n"
URL = "/api/v1/patch-artifacts/fetch"


def serve(
    monkeypatch: pytest.MonkeyPatch, handler: Callable[[httpx.Request], httpx.Response]
) -> list[str]:
    requested: list[str] = []

    def record(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return handler(request)

    monkeypatch.setattr(patch_fetch, "TRANSPORT", httpx.MockTransport(record))
    return requested


def plain(
    body: bytes = PATCH,
    status: int = 200,
    media_type: str = "text/plain; charset=utf-8",
) -> httpx.Response:
    return httpx.Response(status, content=body, headers={"content-type": media_type})


@pytest.mark.parametrize(
    ("url", "patch_url", "repository", "commit"),
    [
        (
            f"https://github.com/o/r/commit/{SHA}",
            f"https://github.com/o/r/commit/{SHA}.patch",
            "https://github.com/o/r",
            SHA,
        ),
        (
            f"https://github.com/o/r/commit/{SHA.upper()}.patch?x=1#diff",
            f"https://github.com/o/r/commit/{SHA}.patch",
            "https://github.com/o/r",
            SHA,
        ),
        (
            "https://github.com/o/r/commit/abc1234",
            "https://github.com/o/r/commit/abc1234.patch",
            "https://github.com/o/r",
            None,
        ),
        (
            f"https://gitlab.com/g/sub/r/-/commit/{SHA}",
            f"https://gitlab.com/g/sub/r/-/commit/{SHA}.patch",
            "https://gitlab.com/g/sub/r",
            SHA,
        ),
        (
            f"https://codeberg.org/o/r/commit/{SHA}/",
            f"https://codeberg.org/o/r/commit/{SHA}.patch",
            "https://codeberg.org/o/r",
            SHA,
        ),
    ],
)
def test_forge_commit_urls(
    url: str, patch_url: str, repository: str, commit: str | None
) -> None:
    parsed = forge_commit(url)

    assert (parsed.patch_url, parsed.repository_url, parsed.commit_id) == (
        patch_url,
        repository,
        commit,
    )


@pytest.mark.parametrize(
    "url",
    [
        f"http://github.com/o/r/commit/{SHA}",
        f"https://github.com:8443/o/r/commit/{SHA}",
        f"https://user@github.com/o/r/commit/{SHA}",
        f"https://github.com.evil.example/o/r/commit/{SHA}",
        f"https://example.com/o/r/commit/{SHA}",
        f"https://169.254.169.254/o/r/commit/{SHA}",
        "https://github.com/o/r/pull/1",
        "https://github.com/o/r/commits/main",
        f"https://github.com/o/r/commit/{SHA}/../../x",
        f"https://gitlab.com/g/r/commit/{SHA}",
    ],
)
def test_other_urls_are_refused(url: str) -> None:
    with pytest.raises(ValueError):
        forge_commit(url)


def test_fetch_fills_the_patch_fields(monkeypatch: pytest.MonkeyPatch) -> None:
    requested = serve(monkeypatch, lambda request: plain())

    fields = fetch_patch(f"https://github.com/o/r/commit/{SHA}", embed=True)

    assert requested == [f"https://github.com/o/r/commit/{SHA}.patch"]
    assert fields["patchSha256"] == hashlib.sha256(PATCH).hexdigest()
    assert fields["sizeBytes"] == len(PATCH)
    assert fields["contentBase64"] == base64.b64encode(PATCH).decode()
    assert fields["fileName"] == "aaaaaaaaaaaa.patch"
    assert fields["mediaType"] == "text/plain"
    assert fields["downloadUrls"] == requested
    assert fields["sourceCommits"] == [
        {"commitId": SHA, "repositoryUrl": "https://github.com/o/r"}
    ]
    assert fields["capturedAt"].endswith("Z")


def test_fetch_without_embedding_or_full_commit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    serve(monkeypatch, lambda request: plain())

    fields = fetch_patch("https://github.com/o/r/commit/abc1234", embed=False)

    assert "contentBase64" not in fields
    assert "sourceCommits" not in fields


def test_redirects_stay_on_the_forge(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith(".patch"):
            return httpx.Response(302, headers={"location": "/o/r/raw/x"})
        return plain()

    serve(monkeypatch, handler)
    assert fetch_patch(f"https://github.com/o/r/commit/{SHA}", embed=False)[
        "sizeBytes"
    ] == len(PATCH)

    serve(
        monkeypatch,
        lambda request: httpx.Response(302, headers={"location": "http://10.0.0.1/x"}),
    )
    with pytest.raises(PatchFetchError, match="another host"):
        fetch_patch(f"https://github.com/o/r/commit/{SHA}", embed=False)

    serve(
        monkeypatch, lambda request: httpx.Response(302, headers={"location": "/loop"})
    )
    with pytest.raises(PatchFetchError, match="too often"):
        fetch_patch(f"https://github.com/o/r/commit/{SHA}", embed=False)


@pytest.mark.parametrize(
    ("response", "status"),
    [
        (plain(status=404), 404),
        (plain(status=429), 429),
        (plain(status=500), 502),
        (plain(b"<html>sign in</html>", media_type="text/html"), 502),
        (plain(b""), 502),
    ],
)
def test_bad_answers_fail(
    monkeypatch: pytest.MonkeyPatch, response: httpx.Response, status: int
) -> None:
    serve(monkeypatch, lambda request: response)

    with pytest.raises(PatchFetchError) as error:
        fetch_patch(f"https://github.com/o/r/commit/{SHA}", embed=False)

    assert error.value.status == status


def test_large_patches_fail(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(patch_fetch, "MAX_PATCH_BYTES", 10)
    serve(monkeypatch, lambda request: plain())

    with pytest.raises(PatchFetchError) as error:
        fetch_patch(f"https://github.com/o/r/commit/{SHA}", embed=False)

    assert error.value.status == 413


def test_endpoint_requires_login(anon_client: FlaskClient) -> None:
    assert (
        anon_client.post(
            URL, json={"url": f"https://github.com/o/r/commit/{SHA}"}
        ).status_code
        == 401
    )


def test_endpoint(client: FlaskClient, monkeypatch: pytest.MonkeyPatch) -> None:
    serve(monkeypatch, lambda request: plain())
    url = f"https://github.com/o/r/commit/{SHA}"

    response = client.post(URL, json={"url": url, "embed": True})
    assert response.status_code == 200
    assert response.get_json()["contentBase64"]

    assert (
        client.post(URL, json={"url": "https://example.com/x.patch"}).status_code == 400
    )
    assert client.post(URL, json={"url": url, "embed": "yes"}).status_code == 400
    assert client.post(URL, json={}).status_code == 400
