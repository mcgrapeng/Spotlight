"""集群凭证插件：用户从登录表单提供自己的集群凭证，不经过堡垒机。

三种形态（三选一）：
- 粘贴完整 kubeconfig —— 证书、token、exec 插件、basic auth 都能表达
- API Server + Bearer Token
- API Server + 账号密码（basic auth）

隔离与安全：
- 凭证只落在会话目录（0700）里的 ``kubeconfig.yaml``（0600）。不进数据库、
  不进日志、不经任何 API 返回。会话目录在登出 / 孤儿清理时整个删掉。
- **绝不回退到服务端自己的 kubeconfig**：那会让用户以为在看自己的集群，
  实际看到的是运维的 admin 集群。
- 登录时就真连一次 API Server（``/version`` —— ``system:authenticated``
  都能读），凭证错了当场报错，而不是进去之后看到一片 401。
- 用户能填任意地址，后端会替他去请求 —— 所以只收 http/https，拒掉
  link-local 与云 metadata 目标；明文 http 需要运维显式打开。
"""
from __future__ import annotations

import asyncio
import json
import os
import re
from pathlib import Path
from typing import Mapping
from urllib.parse import urlparse

from app.infrastructure.auth.plugins.base import (
    AuthError, FormField, Identity, Kubeconfig,
)
from app.infrastructure.auth.exec_prereq import check_exec_prereqs
from app.infrastructure.config.settings import get_settings
from app.infrastructure.logging import get_logger

log = get_logger("auth.credentials")

_KUBECONFIG_FILE = "kubeconfig.yaml"

#: 云 metadata 就在 link-local 段里（169.254.169.254），IPv6 是 fe80::/10。
_LINK_LOCAL_V4 = re.compile(r"^169\.254\.")
_LINK_LOCAL_V6 = re.compile(r"^fe[89ab]", re.IGNORECASE)
_METADATA_HOSTS = frozenset({"metadata.google.internal", "metadata", "instance-data"})

#: ClusterSelectIn 允许的字符集；合成 context 名时把其余字符换成 '-'。
_UNSAFE_CONTEXT_CHARS = re.compile(r"[^A-Za-z0-9._@:/-]")

_TRUTHY = frozenset({"1", "true", "on", "yes"})


def _yaml_scalar(value: str) -> str:
    """A YAML-safe scalar. json.dumps emits a double-quoted string, and YAML's
    double-quoted style understands the same escapes (\\" \\\\ \\n \\t \\uXXXX) —
    so a token containing a newline cannot forge extra YAML keys."""
    return json.dumps(value, ensure_ascii=False)


def _context_name(raw: str) -> str:
    """A context name ClusterSelectIn accepts (must start alphanumeric)."""
    out = _UNSAFE_CONTEXT_CHARS.sub("-", raw).strip("-")
    if not out or not out[0].isalnum():
        out = f"cluster-{out}" if out else "cluster"
    return out[:120]


def _validate_server(raw: str) -> str:
    url = raw.strip()
    if "://" not in url:
        url = f"https://{url}"
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise AuthError("invalid_credentials", "API Server 地址必须是 http(s) 地址")
    if parsed.scheme == "http" and not get_settings().credentials_allow_http:
        raise AuthError("invalid_credentials", "服务端不允许明文 http，请改用 https")
    host = (parsed.hostname or "").lower()
    if not host:
        raise AuthError("invalid_credentials", "API Server 地址缺少主机名")
    # shortcut: literal addresses only — a hostname that resolves to
    # 169.254.169.254 still passes. Upgrade to a resolve-then-check (and accept
    # the TOCTOU window) if this ever fronts an untrusted user base.
    if _LINK_LOCAL_V4.match(host) or _LINK_LOCAL_V6.match(host) or host in _METADATA_HOSTS:
        raise AuthError("invalid_credentials", "该地址不允许连接")
    return url.rstrip("/")


def _synth_kubeconfig(
    server: str, *, token: str, user: str, password: str, insecure: bool,
    tls_server_name: str = "", context_name: str = "",
) -> tuple[bytes, str]:
    """A one-context kubeconfig for the API-Server forms.

    `tls_server_name` keeps certificate verification honest when the
    connection lands somewhere other than the URL host (the SSH tunnel's
    127.0.0.1): the client verifies the cert against the real name.
    `context_name` names the context after the thing the reader thinks in
    (the target cluster) when the server URL is machinery like 127.0.0.1.
    """
    name = context_name or _context_name(urlparse(server).netloc)
    cluster, user_name = "culprit-credentials", "culprit-credentials"
    lines = [
        "apiVersion: v1",
        "kind: Config",
        "clusters:",
        "- cluster:",
        f"    server: {_yaml_scalar(server)}",
    ]
    if insecure:
        lines.append("    insecure-skip-tls-verify: true")
    elif tls_server_name:
        lines.append(f"    tls-server-name: {_yaml_scalar(tls_server_name)}")
    lines += [f"  name: {cluster}", "users:", f"- name: {user_name}", "  user:"]
    if token:
        lines.append(f"    token: {_yaml_scalar(token)}")
    else:
        lines.append(f"    username: {_yaml_scalar(user)}")
        lines.append(f"    password: {_yaml_scalar(password)}")
    lines += [
        "contexts:",
        "- context:",
        f"    cluster: {cluster}",
        f"    user: {user_name}",
        f"  name: {name}",
        f"current-context: {name}",
    ]
    return ("\n".join(lines) + "\n").encode(), name


def _write_private(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    os.chmod(path, 0o600)


def _contexts(path: Path) -> tuple[list[str], str | None]:
    """Context names + the current one, parsed from the file itself.

    Deliberately not the SDK's ``list_kube_config_contexts``: that helper
    raises ConfigException when the file has no ``current-context``, which is a
    perfectly usable kubeconfig — the caller just picks the first context. The
    probe below still loads it through the SDK, so a malformed cluster/user
    reference fails there rather than here.
    """
    import yaml

    try:
        doc = yaml.safe_load(path.read_text())
    except Exception as exc:  # noqa: BLE001 — any parse failure is one outcome
        raise ValueError("unparsable kubeconfig") from exc
    if not isinstance(doc, dict):
        raise ValueError("kubeconfig is not a mapping")
    names = [
        c["name"]
        for c in (doc.get("contexts") or [])
        if isinstance(c, dict) and isinstance(c.get("name"), str) and c["name"]
    ]
    current = doc.get("current-context")
    return names, current if current in names else None


def _probe(path: Path, context: str) -> None:
    """Blocking: load the kubeconfig and read ``/version``."""
    from kubernetes import client, config as _kconfig
    _kconfig.load_kube_config(config_file=str(path), context=context)
    client.VersionApi().get_code(
        _request_timeout=get_settings().k8s_request_timeout,
    )


def _classify(exc: Exception) -> AuthError:
    from kubernetes.client.exceptions import ApiException
    from kubernetes.config.config_exception import ConfigException

    if isinstance(exc, ApiException) and exc.status in (401, 403):
        return AuthError("invalid_credentials", "凭证无效，或没有访问该集群的权限")
    if isinstance(exc, ConfigException):
        return AuthError("invalid_credentials", "kubeconfig 无法解析或缺少可用凭证")
    # Connection refused / TLS / DNS / timeout: the address or the network is
    # wrong, not necessarily the secret. `unavailable` maps to 503, which the
    # login page renders as a retryable failure rather than "wrong password".
    return AuthError("unavailable", "连不上 API Server，请检查地址与网络")


class CredentialsPlugin:
    id = "credentials"
    label = "集群凭证"

    def form_fields(self) -> list[FormField]:
        return [
            FormField(
                name="kubeconfig", label="kubeconfig", type="textarea",
                required=False,
                hint="三选一：粘贴完整 kubeconfig；或填 API Server + Token；或 API Server + 账号密码",
            ),
            FormField(name="server", label="API Server 地址", type="text", required=False),
            # Named `bearer_token`, not `token`: the frontend keys its own field
            # labels by name, and the token plugin's `token` means the console's
            # access token — a different thing entirely.
            FormField(name="bearer_token", label="Bearer Token", type="password", required=False),
            FormField(name="cluster_user", label="集群账号", type="text", required=False),
            FormField(name="cluster_password", label="集群密码", type="password", required=False),
            FormField(
                name="insecure", label="跳过 TLS 证书校验", type="checkbox",
                required=False, hint="自签证书的集群才需要勾选",
            ),
        ]

    async def login(self, username: str, fields: Mapping[str, str], session_dir: Path) -> Identity:
        raw_kubeconfig = fields.get("kubeconfig") or ""
        kubeconfig = raw_kubeconfig.strip()
        server = (fields.get("server") or "").strip()
        token = (fields.get("bearer_token") or "").strip()
        cluster_user = (fields.get("cluster_user") or "").strip()
        cluster_password = fields.get("cluster_password") or ""
        insecure = (fields.get("insecure") or "").strip().lower() in _TRUTHY

        if kubeconfig and (server or token or cluster_user or cluster_password):
            raise AuthError("invalid_credentials", "kubeconfig 与 API Server 方式只能选一种")

        path = session_dir / _KUBECONFIG_FILE
        if kubeconfig:
            # Written verbatim: the user's YAML is the credential, and rewriting
            # it (even just whitespace) is a way to get it subtly wrong.
            _write_private(path, raw_kubeconfig.encode())
        elif server:
            if token and (cluster_user or cluster_password):
                raise AuthError("invalid_credentials", "Token 与账号密码只能选一种")
            if not token and not (cluster_user and cluster_password):
                raise AuthError("invalid_credentials", "填了 API Server 就必须同时给 Token，或账号 + 密码")
            data, _name = _synth_kubeconfig(
                _validate_server(server), token=token,
                user=cluster_user, password=cluster_password, insecure=insecure,
            )
            _write_private(path, data)
        else:
            raise AuthError(
                "invalid_credentials",
                "请粘贴 kubeconfig，或填写 API Server + Token / 账号密码",
            )

        try:
            names, current = _contexts(path)
        except Exception as exc:
            log.warning("credentials.contexts.failed", error=type(exc).__name__)
            raise AuthError("invalid_credentials", "kubeconfig 无法解析") from None
        if not names:
            raise AuthError("invalid_credentials", "kubeconfig 里没有可用的 context")

        # exec 凭据（EKS / GKE / AKS / Teleport）登录前先预检：缺的插件按名字
        # 报安装指引，而不是让读者看一个 SDK 原始异常。相对路径在这里拦下 ——
        # SDK 用 kubeconfig 目录当 CWD，相对路径会指错地方。
        if kubeconfig:
            check_exec_prereqs(raw_kubeconfig)

        try:
            await asyncio.to_thread(_probe, path, current or names[0])
        except AuthError:
            raise
        except Exception as exc:
            # The message must not carry the exception text: a kubeconfig parse
            # error can quote the file, and this endpoint is unauthenticated.
            log.warning("credentials.probe.failed", error=type(exc).__name__)
            raise _classify(exc) from None
        return Identity(username=username)

    async def list_clusters(self, identity: Identity, session_dir: Path) -> list[str]:
        path = session_dir / _KUBECONFIG_FILE
        if not path.exists():
            raise AuthError("unavailable", "会话凭证已失效，请重新登录")
        try:
            names, _current = _contexts(path)
        except Exception:
            raise AuthError("unavailable", "读取会话 kubeconfig 失败") from None
        return names

    async def acquire(self, identity: Identity, cluster: str, session_dir: Path) -> Kubeconfig:
        path = session_dir / _KUBECONFIG_FILE
        if not path.exists():
            raise AuthError("unavailable", "会话凭证已失效，请重新登录")
        try:
            names, _current = _contexts(path)
        except Exception:
            raise AuthError("unavailable", "读取会话 kubeconfig 失败") from None
        if cluster not in names:
            raise AuthError("invalid_credentials", "该 kubeconfig 里没有这个 context")
        return Kubeconfig(yaml=path.read_bytes(), context=cluster)

    async def logout(self, identity: Identity, session_dir: Path) -> None:
        # The session directory (and the kubeconfig in it) is removed by the
        # session store; nothing of ours lives outside it.
        return None
