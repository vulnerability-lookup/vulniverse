from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from flask import Flask

from .app_config import (
    REGISTRATION_MODES,
    load_app_config,
    publish_instances_problem,
    publish_panels_problem,
)
from .auth.identity import init_auth
from .extensions import csrf, db, login_manager, migrate


def create_app(
    test_config: dict[str, Any] | None = None,
) -> Flask:
    # A no-op if no .env file exists (e.g. production, where the real
    # environment is expected to already carry these) — see
    # https://vulnerability-lookup.github.io/vulniverse/docs/setup/production/
    load_dotenv()

    app = Flask(
        __name__,
        instance_relative_config=True,
    )

    app_config = load_app_config()

    mode = app_config["server"]["mode"]

    if mode not in {"local", "multiuser"}:
        raise RuntimeError(f"Invalid Vulniverse deployment mode: {mode}")

    registration = app_config["server"]["registration"]

    if registration not in REGISTRATION_MODES:
        raise RuntimeError(
            f"Invalid [server] registration: {registration!r}"
            f" (one of {', '.join(REGISTRATION_MODES)})"
        )

    problem = publish_panels_problem(app_config["panels"]) or publish_instances_problem(
        app_config["publish_instances"]
    )
    if problem:
        raise RuntimeError(f"Invalid config: {problem}")

    instance_path = Path(app.instance_path)
    instance_path.mkdir(parents=True, exist_ok=True)

    database_path = instance_path / "vulniverse.sqlite"

    secret_key = os.environ.get("SECRET_KEY")

    if not secret_key and test_config is None:
        raise RuntimeError(
            "SECRET_KEY environment variable is not set. Copy "
            "backend/.env.example to backend/.env and fill it in "
            "(see https://vulnerability-lookup.github.io/vulniverse/docs/setup/production/).",
        )

    cna_encryption_key = os.environ.get("CNA_CREDENTIAL_ENCRYPTION_KEY")

    if not cna_encryption_key and test_config is None:
        raise RuntimeError(
            "CNA_CREDENTIAL_ENCRYPTION_KEY environment variable is not "
            'set. Generate one with `python -c "from cryptography.fernet '
            'import Fernet; print(Fernet.generate_key().decode())"` and '
            "set it in backend/.env (see https://vulnerability-lookup.github.io/vulniverse/docs/setup/production/).",
        )

    app.config.from_mapping(
        SECRET_KEY=secret_key or "development-only-change-me",
        CNA_CREDENTIAL_ENCRYPTION_KEY=cna_encryption_key,
        SQLALCHEMY_DATABASE_URI=os.environ.get(
            "DATABASE_URL",
            f"sqlite:///{database_path}",
        ),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        VULNIVERSE_MODE=mode,
        VULNIVERSE_REGISTRATION=registration,
        VULNIVERSE_TWO_FACTOR=app_config["server"]["two_factor"],
        VULNIVERSE_PUBLISH_INSTANCES=app_config["publish_instances"],
    )

    if test_config:
        app.config.update(test_config)

    db.init_app(app)
    migrate.init_app(app, db)
    login_manager.init_app(app)
    csrf.init_app(app)

    # Ensure models are registered with SQLAlchemy and Alembic.
    from . import models  # noqa: F401
    from .api import api_bp
    from .cli import register_cli

    init_auth()

    app.register_blueprint(
        api_bp,
        url_prefix="/api/v1",
    )

    register_cli(app)

    return app
