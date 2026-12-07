from collections.abc import Callable
from functools import wraps
from typing import Any, TypeVar

from flask import Blueprint, request, session
from flask_login import current_user, logout_user

from ..app_config import load_app_config
from ..services import two_factor
from ..services.ml_gateway import get_ml_gateway_config
from ..services.profiles import load_manifest

F = TypeVar("F", bound=Callable[..., Any])

api_bp = Blueprint("api_v1", __name__)

# Every other route under /api/v1 requires a logged-in session (see
# require_login below) — health is exempt for uptime monitoring, the auth
# endpoints themselves obviously can't require already being logged in,
# and validate is a stateless, read-only check of whatever document is
# posted to it (nothing stored, nothing user-specific) — exempt so the
# anonymous sandbox editor (frontend/src/pages/TryEditorPage.vue) can
# use real schema validation without requiring an account.
EXEMPT_ENDPOINTS = frozenset(
    {
        "api_v1.health",
        "api_v1.register",
        "api_v1.login",
        "api_v1.csrf_token",
        "api_v1.validate",
        # An invitation link's landing page and the register form need these
        # before an account exists; the invitation token is the secret.
        "api_v1.invitation_info",
        "api_v1.registration_mode",
        # The code step comes before the session is logged in.
        "api_v1.login_two_factor",
        # The frontend needs the mode before it knows who's logged in, and
        # also when loading that fails; it's no secret, the UI shows it.
        "api_v1.auth_mode",
    }
)

# With [server] two_factor on, an account without 2FA set up can only do
# this much until it has.
TWO_FACTOR_SETUP_ENDPOINTS = frozenset(
    {
        "api_v1.me",
        "api_v1.logout",
        "api_v1.capabilities",
        "api_v1.start_two_factor_setup",
        "api_v1.finish_two_factor_setup",
    }
)


@api_bp.before_request
def require_login() -> tuple[dict, int] | None:
    if request.endpoint in EXEMPT_ENDPOINTS:
        return None

    # A deactivated account's existing session loses access immediately,
    # not just on its next login attempt (see api/auth.py's login()).
    if current_user.is_authenticated and current_user.is_active:
        # Whether this session passed 2FA, not whether the account has it:
        # a password-only session must not profit from another one's setup.
        if two_factor.required() and not session.get(two_factor.PASSED_KEY):
            if two_factor.is_set_up(current_user):
                logout_user()
                return {"message": "Authentication required."}, 401
            if request.endpoint not in TWO_FACTOR_SETUP_ENDPOINTS:
                return {
                    "message": "Set up two-factor authentication first.",
                    "code": "TWO_FACTOR_SETUP_REQUIRED",
                }, 403
        return None

    return {"message": "Authentication required."}, 401


def require_panel(panel_id: str) -> Callable[[F], F]:
    """Gate a route behind config/vulniverse.toml's [panels.<panel_id>].

    Panels used to be UI-only: hiding a panel's button never stopped its
    routes from working, so disabling one in config didn't actually
    restrict anything — any authenticated user could still reach it
    directly. This closes that gap the same way [features] is already
    enforced in reference_data.py/cpe_search.py. A panel id absent from
    config defaults to enabled, matching the frontend's own default (see
    frontend/src/editor/enabled-extensions.ts) and capabilities' own
    "no config = everything on" behavior.
    """

    def decorator(func: F) -> F:
        @wraps(func)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            if not load_app_config()["panels"].get(panel_id, True):
                return {"message": f"The {panel_id!r} panel is disabled."}, 404

            return func(*args, **kwargs)

        return wrapper  # type: ignore[return-value]

    return decorator


@api_bp.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@api_bp.get("/capabilities")
def capabilities() -> dict:
    app_config = load_app_config()

    return {
        "apiVersion": "1.0",
        "recordProfiles": sorted(load_manifest()["profiles"]),
        "features": {
            "recordStorage": True,
            "validation": True,
            "publication": True,
            # Deprecated: kept for any existing consumer, derived from
            # the granular flags below rather than hardcoded. Nothing
            # in this codebase reads it anymore.
            "cpeSearch": (
                app_config["features"]["cpeVendors"]
                or app_config["features"]["cpeProducts"]
            ),
            "cpeProposals": False,
            **app_config["features"],
        },
        "panels": {
            **app_config["panels"],
            # Unlike other panels it needs a gateway to talk to, so it's
            # only on once one is configured, not by default.
            "ml-gateway": get_ml_gateway_config().enabled,
            # Browser-only, replacing cve-program: off unless enabled.
            "cve-program-browser": app_config["panels"].get(
                "cve-program-browser", False
            ),
        },
        "actions": app_config["actions"],
    }


from . import (  # noqa: F401
    admin,
    auth,
    cna_credentials,
    cpe_search,
    invitations,
    ml_gateway,
    organisations,
    patch2vuln,
    patch2vuln_batches,
    publish,
    records,
    reference_data,
    templates,
    validation,
)
