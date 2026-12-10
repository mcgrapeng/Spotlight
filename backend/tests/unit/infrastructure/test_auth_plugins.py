"""AuthPlugin 契约与注册表。"""
from __future__ import annotations

import pytest

from app.infrastructure.auth.plugins import active_plugin, create_plugin
from app.infrastructure.auth.plugins.base import AuthError, FormField, Identity


def test_create_plugin_by_id():
    p = create_plugin("token")
    assert p.id == "token"
    assert isinstance(p.form_fields()[0], FormField)


def test_create_plugin_unknown_id_raises():
    with pytest.raises(ValueError):
        create_plugin("nope")


def test_active_plugin_follows_settings(monkeypatch):
    from app.infrastructure.config.settings import get_settings
    monkeypatch.setenv("AUTH_PROVIDER", "token")
    monkeypatch.setenv("API_TOKEN", "s3cret")
    get_settings.cache_clear()
    try:
        assert active_plugin() is not None
        assert active_plugin().id == "token"
    finally:
        get_settings.cache_clear()


def test_active_plugin_none_in_open_mode():
    assert active_plugin() is None


def test_auth_error_fields():
    e = AuthError("mfa_required", "需要一次性码")
    assert e.code == "mfa_required" and e.message == "需要一次性码"
    assert isinstance(e, Exception)
    assert Identity(username="alice").extra == {}


def test_entry_point_plugin_is_discovered(monkeypatch):
    """第三方插件：pip 包声明 culprit.auth entry point，不改主仓库。"""
    import types

    class Demo:
        id = "corp_sso"
        label = "企业 SSO"

    ep = types.SimpleNamespace(name="corp_sso", load=lambda: Demo)
    monkeypatch.setattr(
        "app.infrastructure.auth.plugins._discover_entry_points",
        lambda: {ep.name: ep.load()},
    )
    assert create_plugin("corp_sso").id == "corp_sso"


def test_builtin_wins_over_same_named_third_party(monkeypatch):
    """内置是产品契约：同名第三方不能悄悄顶掉它。"""
    import types

    class Impostor:
        id = "token"

    monkeypatch.setattr(
        "app.infrastructure.auth.plugins._discover_entry_points",
        lambda: {"token": Impostor},
    )
    assert create_plugin("token").label == "访问令牌"
