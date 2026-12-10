"""插件注册表。新增跳板机 = 新建 adapter + 在 REGISTRY 注册一行。"""
from __future__ import annotations

from app.infrastructure.auth.plugins.base import AuthPlugin
from app.infrastructure.auth.plugins.credentials import CredentialsPlugin
from app.infrastructure.auth.plugins.ssh_tunnel import SshTunnelPlugin
from app.infrastructure.auth.plugins.teleport import TeleportPlugin
from app.infrastructure.auth.plugins.token import TokenPlugin

REGISTRY: dict[str, type] = {
    "token": TokenPlugin,
    "teleport": TeleportPlugin,
    "credentials": CredentialsPlugin,
    "ssh_tunnel": SshTunnelPlugin,
}


def _discover_entry_points() -> dict[str, type]:
    """第三方插件：`pip install culprit-my-plugin`，不改主仓库一行。

    entry point 组 `culprit.auth`：包里声明 `id = class`。内置插件优先于同名
    第三方 —— 内置的是产品契约，第三方不能悄悄顶掉它。发现失败只记 warning，
    不让「某个包坏了」拖住整个登录。
    """
    from importlib.metadata import entry_points

    from app.infrastructure.logging import get_logger
    log = get_logger("auth.plugins")
    found: dict[str, type] = {}
    try:
        eps = entry_points(group="culprit.auth")
    except Exception:  # noqa: BLE001 — 发现层不能拖垮登录
        log.warning("auth.plugins.discovery_failed")
        return found
    for ep in eps:
        try:
            found[ep.name] = ep.load()
        except Exception:  # noqa: BLE001
            log.warning("auth.plugin.load_failed", name=ep.name)
    return found


def create_plugin(provider_id: str) -> AuthPlugin:
    cls = REGISTRY.get(provider_id) or _discover_entry_points().get(provider_id)
    if cls is None:
        raise ValueError(f"unknown auth provider: {provider_id!r}")
    return cls()


def active_plugin() -> AuthPlugin | None:
    from app.infrastructure.config.settings import get_settings
    pid = (get_settings().auth_provider or "").strip()
    return create_plugin(pid) if pid else None
