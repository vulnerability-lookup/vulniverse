from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from flask.testing import FlaskClient

from vulniverse_api import app_config


@pytest.fixture(autouse=True)
def _clear_cache() -> Iterator[None]:
    app_config.load_app_config.cache_clear()
    yield
    app_config.load_app_config.cache_clear()


def test_falls_back_to_sample_file_when_real_config_absent(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    sample_path = tmp_path / "vulniverse.toml.sample"
    sample_path.write_text(
        '[panels]\n"stats" = true\n\n[actions]\n"download" = false\n',
    )

    monkeypatch.setattr(app_config, "CONFIG_PATH", tmp_path / "vulniverse.toml")
    monkeypatch.setattr(app_config, "SAMPLE_CONFIG_PATH", sample_path)

    result = app_config.load_app_config()

    assert result == {
        "server": {"mode": "local", "registration": "open", "two_factor": False},
        "features": dict(app_config.DEFAULT_FEATURES),
        "panels": {"stats": True},
        "actions": {"download": False},
        "publish_instances": {},
    }


def test_prefers_real_config_over_sample(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text('[panels]\n"vl" = false\n')
    sample_path = tmp_path / "vulniverse.toml.sample"
    sample_path.write_text('[panels]\n"vl" = true\n')

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(app_config, "SAMPLE_CONFIG_PATH", sample_path)

    result = app_config.load_app_config()

    assert result["panels"] == {"vl": False}


def test_features_default_when_not_configured(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text('[panels]\n"vl" = false\n')

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    assert result["features"] == app_config.DEFAULT_FEATURES


def test_features_override_defaults(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text("[features]\ncwe = false\ncpeProducts = false\n")

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    assert result["features"] == {
        **app_config.DEFAULT_FEATURES,
        "cwe": False,
        "cpeProducts": False,
    }


def test_unknown_feature_keys_are_ignored(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text("[features]\nmadeUpFeature = true\n")

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    assert result["features"] == app_config.DEFAULT_FEATURES


def test_panel_table_with_enabled_key_is_flattened_to_bool(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text(
        "[panels.stats]\nenabled = false\n\n"
        '[panels.patch2vuln]\nenabled = true\nexecutable = "/opt/patch2vuln.py"\n',
    )

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    # Only `enabled` is a capability; patch2vuln's own config (executable,
    # ollama_host, ...) never reaches this result.
    assert result["panels"] == {"stats": False, "patch2vuln": True}


def test_panel_table_without_enabled_key_defaults_to_true(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text('[panels.stats]\nnote = "no enabled key here"\n')

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    assert result["panels"] == {"stats": True}


def test_legacy_flat_bool_panels_still_supported(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text('[panels]\n"vl" = false\n"stats" = true\n')

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    assert result["panels"] == {"vl": False, "stats": True}


def test_empty_tables_when_neither_file_exists(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(app_config, "CONFIG_PATH", tmp_path / "vulniverse.toml")
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )

    result = app_config.load_app_config()

    assert result == {
        "server": {"mode": "local", "registration": "open", "two_factor": False},
        "panels": {},
        "actions": {},
        "publish_instances": {},
        "features": dict(app_config.DEFAULT_FEATURES),
    }


def test_capabilities_endpoint_includes_panels_and_actions(client: FlaskClient) -> None:
    response = client.get("/api/v1/capabilities")

    assert response.status_code == 200
    body = response.get_json()
    assert "panels" in body
    assert "actions" in body
    assert isinstance(body["panels"], dict)
    assert isinstance(body["actions"], dict)


def test_capabilities_endpoint_includes_configured_features(
    client: FlaskClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    real_path.write_text("[features]\ncwe = false\n")

    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)
    monkeypatch.setattr(
        app_config, "SAMPLE_CONFIG_PATH", tmp_path / "vulniverse.toml.sample"
    )
    # The client fixture already triggered create_app(), which calls
    # load_app_config() once and caches it (@lru_cache) before this
    # test's monkeypatching above — clear it so the route re-reads
    # from the path just configured.
    app_config.load_app_config.cache_clear()

    response = client.get("/api/v1/capabilities")

    assert response.status_code == 200
    features = response.get_json()["features"]

    assert features["cwe"] is False
    assert features["capec"] is True
    assert features["cpeVendors"] is True


@pytest.mark.parametrize(
    ("panels", "ok"),
    [
        ({}, True),
        ({"cve-program-browser": True, "cve-program": False}, True),
        # cve-program is on unless disabled.
        ({"cve-program-browser": True}, False),
        ({"cve-program-browser": True, "cve-program": True}, False),
    ],
)
def test_cve_services_replaces_cve_program(panels: dict[str, bool], ok: bool) -> None:
    assert (app_config.publish_panels_problem(panels) is None) is ok


def test_capabilities_report_cve_services_off_unless_enabled(
    client: FlaskClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    real_path = tmp_path / "vulniverse.toml"
    monkeypatch.setattr(app_config, "CONFIG_PATH", real_path)

    for config, expected in (
        ("", False),
        ("[panels.cve-program-browser]\nenabled = true\n", True),
    ):
        real_path.write_text(config)
        app_config.load_app_config.cache_clear()

        panels = client.get("/api/v1/capabilities").get_json()["panels"]

        assert panels["cve-program-browser"] is expected
