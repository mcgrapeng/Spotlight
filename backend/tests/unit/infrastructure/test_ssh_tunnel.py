"""SSH 隧道插件的行为契约：隧道跟着会话生，主机密钥默认必须校验。

asyncssh 用站台模块（同 test_ai_use_cases 里 litellm 的做法）：真实连接
要一台 sshd，而这里要守的是**编排**——参数、错误映射、生命周期。
"""
from __future__ import annotations

import sys
import types
from pathlib import Path

import pytest

from app.infrastructure.auth.plugins.base import AuthError
from app.infrastructure.auth.plugins import ssh_tunnel as st


class FakeForward:
    def __init__(self) -> None:
        self.closed = False

    def get_port(self) -> int:
        return 43210

    def close(self) -> None:
        self.closed = True


class FakeConn:
    def __init__(self) -> None:
        self.closed = False
        self.forwards: list[tuple] = []

    async def forward_local_port(self, listen_host, listen_port, dest_host, dest_port):
        self.forwards.append((listen_host, listen_port, dest_host, dest_port))
        self.forward = FakeForward()
        return self.forward

    def close(self) -> None:
        self.closed = True


class FakeAsyncSSH(types.ModuleType):
    class HostKeyNotVerifiable(Exception):
        pass

    class PermissionDenied(Exception):
        pass

    def __init__(self) -> None:
        super().__init__("asyncssh")
        self.conns: list[FakeConn] = []
        self.connect_kwargs: list[dict] = []
        self.connect_error: Exception | None = None
        self.imported_keys: list[str] = []

    def import_private_key(self, pem: str):
        if "BAD" in pem:
            raise ValueError("unparsable key")
        self.imported_keys.append(pem)
        return f"key:{pem[:8]}"

    async def connect(self, host, **kwargs):
        self.connect_kwargs.append({"host": host, **kwargs})
        if self.connect_error is not None:
            raise self.connect_error
        conn = FakeConn()
        self.conns.append(conn)
        return conn


@pytest.fixture()
def fake_ssh(monkeypatch):
    fake = FakeAsyncSSH()
    monkeypatch.setitem(sys.modules, "asyncssh", fake)
    st._TUNNELS.clear()
    yield fake
    st._TUNNELS.clear()


GOOD = {
    "bastion_host": "bastion.corp:2222",
    "bastion_user": "ops",
    "bastion_key": "GOOD KEY PEM",
    "target_server": "https://10.0.0.5:6443",
    "api_token": "tok",
    "known_hosts": "bastion.corp ssh-ed25519 AAAA",
}


async def test_login_opens_a_forward_to_the_target_and_keeps_it_per_session(fake_ssh, tmp_path: Path):
    ident = await st.SshTunnelPlugin().login("alice", GOOD, tmp_path)
    assert ident.username == "alice"
    assert ident.extra["bastion"] == "ops@bastion.corp"
    # 本地端口随机，转发的目标是表单里的 API Server。
    conn = fake_ssh.conns[0]
    assert conn.forwards == [("127.0.0.1", 0, "10.0.0.5", 6443)]
    # 私钥进了内存（client_keys），没有落进会话目录。
    assert fake_ssh.imported_keys == ["GOOD KEY PEM"]
    assert list(tmp_path.iterdir()) == []
    # 主机密钥按 known_hosts 校验（默认就是校验）。
    assert fake_ssh.connect_kwargs[0]["known_hosts"] == "bastion.corp ssh-ed25519 AAAA"
    assert fake_ssh.connect_kwargs[0]["port"] == 2222


async def test_acquire_returns_a_kubeconfig_pointing_into_the_tunnel(fake_ssh, tmp_path: Path):
    plugin = st.SshTunnelPlugin()
    ident = await plugin.login("alice", GOOD, tmp_path)
    kc = await plugin.acquire(ident, "10.0.0.5:6443", tmp_path)
    text = kc.yaml.decode()
    assert "server: \"https://127.0.0.1:43210\"" in text
    assert "token: \"tok\"" in text
    # 不勾「跳过 TLS 校验」就按真实主机名校验证书，不默认降级。
    assert "tls-server-name: \"10.0.0.5\"" in text
    assert "insecure-skip-tls-verify" not in text
    assert kc.context == "10.0.0.5:6443"
    # 集群选择器拿的就是它 —— 两处必须是同一个名字，否则选不中。
    assert await plugin.list_clusters(ident, tmp_path) == [kc.context]


async def test_insecure_tls_is_explicit_never_default(fake_ssh, tmp_path: Path):
    plugin = st.SshTunnelPlugin()
    ident = await plugin.login("alice", {**GOOD, "insecure_tls": "true"}, tmp_path)
    text = (await plugin.acquire(ident, "c", tmp_path)).yaml.decode()
    assert "insecure-skip-tls-verify: true" in text
    assert "tls-server-name" not in text


async def test_host_key_is_required_unless_explicitly_skipped(fake_ssh, tmp_path: Path):
    plugin = st.SshTunnelPlugin()
    with pytest.raises(AuthError):
        await plugin.login("alice", {**GOOD, "known_hosts": ""}, tmp_path)
    # 显式跳过才放行，且连接层拿到 known_hosts=None。
    ident = await plugin.login(
        "alice",
        {**GOOD, "known_hosts": "", "insecure_host_key": "true"},
        tmp_path,
    )
    assert fake_ssh.connect_kwargs[-1]["known_hosts"] is None
    assert ident.username == "alice"


@pytest.mark.parametrize("drop", ["bastion_host", "bastion_user", "api_token", "target_server"])
async def test_missing_required_fields_is_invalid_credentials(fake_ssh, tmp_path: Path, drop: str):
    fields = {k: v for k, v in GOOD.items() if k != drop}
    with pytest.raises(AuthError) as e:
        await st.SshTunnelPlugin().login("alice", fields, tmp_path)
    assert e.value.code == "invalid_credentials"


async def test_key_or_password_at_least_one(fake_ssh, tmp_path: Path):
    fields = {**GOOD, "bastion_key": "", "bastion_password": ""}
    with pytest.raises(AuthError):
        await st.SshTunnelPlugin().login("alice", fields, tmp_path)
    # 填密码也行（跳板机常见）。
    await st.SshTunnelPlugin().login("alice", {**fields, "bastion_password": "pw"}, tmp_path)
    assert fake_ssh.connect_kwargs[-1]["password"] == "pw"


async def test_target_server_passes_the_ssrf_gate(fake_ssh, tmp_path: Path):
    with pytest.raises(AuthError):
        await st.SshTunnelPlugin().login(
            "alice", {**GOOD, "target_server": "https://169.254.169.254"}, tmp_path,
        )


async def test_bad_key_maps_to_invalid_credentials(fake_ssh, tmp_path: Path):
    with pytest.raises(AuthError) as e:
        await st.SshTunnelPlugin().login("alice", {**GOOD, "bastion_key": "BAD PEM"}, tmp_path)
    assert e.value.code == "invalid_credentials"


async def test_permission_denied_maps_to_invalid_credentials(fake_ssh, tmp_path: Path):
    fake_ssh.connect_error = FakeAsyncSSH.PermissionDenied()
    with pytest.raises(AuthError) as e:
        await st.SshTunnelPlugin().login("alice", GOOD, tmp_path)
    assert e.value.code == "invalid_credentials"


async def test_logout_closes_the_tunnel(fake_ssh, tmp_path: Path):
    plugin = st.SshTunnelPlugin()
    ident = await plugin.login("alice", GOOD, tmp_path)
    conn = fake_ssh.conns[0]
    await plugin.logout(ident, tmp_path)
    assert conn.closed and conn.forward.closed
    # 会话没了就是没了：再拿凭证要说人话，不给假 kubeconfig。
    with pytest.raises(AuthError) as e:
        await plugin.acquire(ident, "c", tmp_path)
    assert e.value.code == "unavailable"


async def test_session_eviction_closes_the_tunnel(fake_ssh, tmp_path: Path):
    """过期 / 吊销走 session._drop_locked —— 隧道必须跟着断。"""
    from app.infrastructure.auth import session as auth_session

    await st.SshTunnelPlugin().login("alice", GOOD, tmp_path)
    conn = fake_ssh.conns[0]
    # 直接走真实丢弃路径：登记一个会话再吊销它。
    s = auth_session.create_session("ssh_tunnel", st.Identity(username="alice"), ttl_seconds=60)
    s.dir.mkdir(parents=True, exist_ok=True)
    # 钩子按会话目录关闭 —— 用另一个目录模拟该会话的隧道。
    st._TUNNELS[str(s.dir)] = st._TUNNELS.pop(str(tmp_path))
    auth_session.revoke_session(s.token)
    assert conn.closed and conn.forward.closed
