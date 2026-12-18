from __future__ import annotations

from flask import request

from ..services import patch_fetch
from . import api_bp


@api_bp.post("/patch-artifacts/fetch")
def fetch_patch_artifact():
    """BCP-05-X-06 fields for a forge commit URL (see services/patch_fetch)."""
    body = request.get_json(silent=True)
    url = body.get("url") if isinstance(body, dict) else None
    embed = body.get("embed", False) if isinstance(body, dict) else False

    if not isinstance(url, str) or not url.strip() or len(url) > 2048:
        return {"message": "url must be a commit URL"}, 400

    if not isinstance(embed, bool):
        return {"message": "embed must be a boolean"}, 400

    try:
        return patch_fetch.fetch_patch(url, embed)
    except ValueError as exc:
        return {"message": str(exc)}, 400
    except patch_fetch.PatchFetchError as exc:
        return {"message": str(exc)}, exc.status
