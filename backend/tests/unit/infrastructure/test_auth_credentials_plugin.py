"""Tests for the credentials plugin (user-supplied cluster credentials).

The probe is the only network call in the plugin, so every test either stubs
it or fails before it. Nothing here touches a real cluster.
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from app.infrastructure.auth.plugins import credentials as mod
from app.infrastructure.auth.plugins.base import AuthError
from app.infrastructure.auth.plugins.credentials import CredentialsPlugin
from app.infrastructure.config.settings import get_settings

KUBECONFIG = """apiVersion: v1
kind: Config
clusters:
- cluster:
    server: https://k8s.example.com:6443
  name: prod
users:
- name: admin
  user:
    token: abc
contexts:
- context:
    cluster: prod
    user: admin
  name: admin@prod
- context:
    cluster: prod
    user: admin
  name: admin@staging
current-context: admin@prod
"""

NO_CONTEXT_KUBECONFIG = """apiVersion: v1
kind: Config
clusters: []
users: []
contexts: []
"""


@pytest.fixture
def plugin() -> CredentialsPlugin:
    return CredentialsPlugin()


@pytest.fixture
def probed(monkeypatch):
    """Stub the network probe; return the dict it records into."""
    seen: dict[str, object] = {}

    def fake(path, context):
        seen["path"] = Path(path)
        seen["context"] = context

    monkeypatch.setattr(mod, "_probe", fake)
    return seen


@pytest.fixture
def session_dir(tmp_path: Path) -> Path:
    d = tmp_path / "sess"
    d.mkdir(mode=0o700)
    return d


def _fields(**over: str) -> dict[str, str]:
    base = {
        "kubeconfig": "", "server": "", "bearer_token": "",
        "cluster_user": "", "cluster_password": "", "insecure": "",
    }
    base.update(over)
    return base


# ── form ───────────────────────────────────────────────────────────────────
def test_form_offers_three_ways(plugin):
    fields = {f.name: f for f in plugin.form_fields()}
    assert set(fields) == {
        "kubeconfig", "server", "bearer_token", "cluster_user", "cluster_password", "insecure",
    }
    assert fields["kubeconfig"].type == "textarea"
    assert fields["insecure"].type == "checkbox"
    assert fields["bearer_token"].type == "password"
    # Nothing is individually required: the plugin validates the combination.
    assert not any(f.required for f in fields.values())
    assert fields["kubeconfig"].hint


# ── kubeconfig mode ─────────────────────────────────────────────────────────
async def test_kubeconfig_mode(plugin, probed, session_dir):
    identity = await plugin.login("alice", _fields(kubeconfig=KUBECONFIG), session_dir)

    assert identity.username == "alice"
    written = session_dir / "kubeconfig.yaml"
    assert written.read_text() == KUBECONFIG
    # Credentials on disk must not be world-readable.
    assert oct(os.stat(written).st_mode & 0o777) == "0o600"
    # The probe ran against the kubeconfig's own current-context.
    assert probed["context"] == "admin@prod"

    assert await plugin.list_clusters(identity, session_dir) == ["admin@prod", "admin@staging"]
    kc = await plugin.acquire(identity, "admin@staging", session_dir)
    assert kc.context == "admin@staging"
    assert kc.yaml == KUBECONFIG.encode()


async def test_kubeconfig_falls_back_to_first_context(plugin, probed, session_dir):
    no_current = KUBECONFIG.replace("current-context: admin@prod\n", "")
    await plugin.login("alice", _fields(kubeconfig=no_current), session_dir)
    assert probed["context"] == "admin@prod"


async def test_unparsable_kubeconfig_is_rejected(plugin, probed, session_dir):
    with pytest.raises(AuthError) as e:
        await plugin.login("alice", _fields(kubeconfig="this: is: not: a kubeconfig"), session_dir)
    assert e.value.code == "invalid_credentials"


async def test_kubeconfig_without_contexts_is_rejected(plugin, probed, session_dir):
    with pytest.raises(AuthError) as e:
        await plugin.login("alice", _fields(kubeconfig=NO_CONTEXT_KUBECONFIG), session_dir)
    assert e.value.code == "invalid_credentials"


async def test_acquire_rejects_unknown_context(plugin, probed, session_dir):
    identity = await plugin.login("alice", _fields(kubeconfig=KUBECONFIG), session_dir)
    with pytest.raises(AuthError) as e:
        await plugin.acquire(identity, "admin@nowhere", session_dir)
    assert e.value.code == "invalid_credentials"


# ── API Server + token / account ────────────────────────────────────────────
async def test_server_token_synthesizes_a_kubeconfig(plugin, probed, session_dir):
    identity = await plugin.login(
        "alice", _fields(server="https://k8s.example.com:6443", bearer_token="s3cret"), session_dir,
    )
    text = (session_dir / "kubeconfig.yaml").read_text()
    assert 'server: "https://k8s.example.com:6443"' in text
    assert 'token: "s3cret"' in text
    assert "insecure-skip-tls-verify" not in text
    # One context, named after the host, and it is what list_clusters returns.
    assert await plugin.list_clusters(identity, session_dir) == ["k8s.example.com:6443"]


async def test_server_basic_auth(plugin, probed, session_dir):
    identity = await plugin.login(
        "alice",
        _fields(server="k8s.example.com:6443", cluster_user="ops", cluster_password="pw"),
        session_dir,
    )
    text = (session_dir / "kubeconfig.yaml").read_text()
    assert 'username: "ops"' in text and 'password: "pw"' in text
    assert "token:" not in text
    assert await plugin.list_clusters(identity, session_dir) == ["k8s.example.com:6443"]


async def test_insecure_flag(plugin, probed, session_dir):
    await plugin.login(
        "alice",
        _fields(server="https://k8s.example.com:6443", bearer_token="t", insecure="true"),
        session_dir,
    )
    assert "insecure-skip-tls-verify: true" in (session_dir / "kubeconfig.yaml").read_text()


async def test_token_cannot_forge_yaml(plugin, probed, session_dir):
    """A token carrying YAML must not be able to add keys to the user block."""
    evil = 'x"\n    username: "root'
    await plugin.login(
        "alice", _fields(server="https://k8s.example.com:6443", bearer_token=evil), session_dir,
    )
    import yaml
    parsed = yaml.safe_load((session_dir / "kubeconfig.yaml").read_text())
    assert parsed["users"][0]["user"] == {"token": evil}


# ── combination validation ──────────────────────────────────────────────────
@pytest.mark.parametrize("fields,fragment", [
    (_fields(kubeconfig=KUBECONFIG, server="https://x"), "只能选一种"),
    (_fields(server="https://x"), "必须同时给"),
    (_fields(server="https://x", bearer_token="t", cluster_user="u"), "只能选一种"),
    (_fields(), "请粘贴 kubeconfig"),
])
async def test_rejects_bad_combinations(plugin, probed, session_dir, fields, fragment):
    with pytest.raises(AuthError) as e:
        await plugin.login("alice", fields, session_dir)
    assert e.value.code == "invalid_credentials"
    assert fragment in e.value.message
    # Nothing is written when the form itself is wrong.
    assert not (session_dir / "kubeconfig.yaml").exists()


# ── the address is user-supplied: SSRF guard ────────────────────────────────
@pytest.mark.parametrize("server", [
    "http://169.254.169.254",          # cloud metadata
    "https://169.254.169.254",
    "http://metadata.google.internal",
    "https://[fe80::1]:6443",
    "ftp://k8s.example.com",
])
async def test_rejects_unreachable_or_unsafe_addresses(plugin, probed, session_dir, server):
    with pytest.raises(AuthError) as e:
        await plugin.login("alice", _fields(server=server, bearer_token="t"), session_dir)
    assert e.value.code == "invalid_credentials"


async def test_plain_http_needs_an_operator_opt_in(plugin, probed, session_dir, monkeypatch):
    with pytest.raises(AuthError):
        await plugin.login("alice", _fields(server="http://k8s.example.com", bearer_token="t"), session_dir)

    monkeypatch.setenv("CREDENTIALS_ALLOW_HTTP", "true")
    get_settings.cache_clear()
    try:
        await plugin.login("alice", _fields(server="http://k8s.example.com", bearer_token="t"), session_dir)
    finally:
        get_settings.cache_clear()
    assert "http://k8s.example.com" in (session_dir / "kubeconfig.yaml").read_text()


# ── probe failures ─────────────────────────────────────────────────────────
async def test_rejected_credentials_are_invalid_credentials(plugin, session_dir, monkeypatch):
    from kubernetes.client.exceptions import ApiException

    def fake(path, context):
        raise ApiException(status=401, reason="Unauthorized")

    monkeypatch.setattr(mod, "_probe", fake)
    with pytest.raises(AuthError) as e:
        await plugin.login("alice", _fields(kubeconfig=KUBECONFIG), session_dir)
    assert e.value.code == "invalid_credentials"


async def test_unreachable_server_is_unavailable(plugin, session_dir, monkeypatch):
    def fake(path, context):
        raise OSError("connection refused")

    monkeypatch.setattr(mod, "_probe", fake)
    with pytest.raises(AuthError) as e:
        await plugin.login("alice", _fields(kubeconfig=KUBECONFIG), session_dir)
    # Not "wrong password": the secret may be fine, the address is not.
    assert e.value.code == "unavailable"


# ── no fallback to the operator's own kubeconfig ───────────────────────────
async def test_missing_session_kubeconfig_never_falls_back(plugin, session_dir):
    """An expired session must fail, not silently serve the host's cluster."""
    identity = mod.Identity(username="alice")
    with pytest.raises(AuthError) as e:
        await plugin.list_clusters(identity, session_dir)
    assert e.value.code == "unavailable"
    with pytest.raises(AuthError) as e:
        await plugin.acquire(identity, "admin@prod", session_dir)
    assert e.value.code == "unavailable"
