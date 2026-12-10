"""Login sessions issued after successful auth.

Every session owns a private ``0700`` directory under ``SESSIONS_ROOT``
holding the kubeconfig produced during `acquire`. Sessions are in-memory:
process restart drops all sessions (users re-login) — acceptable for an
operator console and avoids a persistence layer nobody asked for.
"""
from __future__ import annotations

import secrets
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from app.infrastructure.auth.plugins.base import Identity

COOKIE_NAME = "culprit_session"
# 会话目录必须锚在包根（…/backend/data/sessions），不能随 CWD 漂移：从仓库根
# 起 `python -m app.server` 会把真实 kubeconfig 落到 ./data 而不是 backend/data，
# 备份和权限口径都得跟着变。
SESSIONS_ROOT = Path(__file__).resolve().parents[2] / "data" / "sessions"
MAX_SESSIONS = 256
DEV_TOKEN = "dev"

_lock = Lock()


@dataclass
class Session:
    token: str
    provider_id: str
    identity: Identity
    dir: Path
    expires_at: float

    @property
    def kubeconfig_path(self) -> Path:
        return self.dir / "kubeconfig.yaml"


# shortcut: 进程内存储。单进程部署（app/server.py 只起一个 worker）下它是
# 共享状态，没问题；起多个 worker 就会变成每进程一份，同一个人的请求落到
# 不同进程会被当成「未登录」。真要多 worker 时挪进 SQLite（数据已经在那儿）。
_sessions: dict[str, Session] = {}

# 会话被丢弃时的收尾钩子（过期 / 吊销 / 淘汰 / 停机清孤儿，全部走
# _drop_locked）。登录插件在这里登记**长驻资源**的清理：SSH 隧道活在会话的
# 生命周期里，而 session.py 不知道插件的存在 —— 插件知道 session，方向只
# 有一边，所以登记动作由插件发起。
_EVICT_HOOKS: list = []  # list[Callable[[Path], None]]


def on_evict(fn) -> None:
    """Register a callable run with the session dir whenever a session dies."""
    _EVICT_HOOKS.append(fn)


def create_session(provider_id: str, identity: Identity, ttl_seconds: int) -> Session:
    SESSIONS_ROOT.mkdir(parents=True, exist_ok=True)
    token = secrets.token_urlsafe(32)
    dir_ = SESSIONS_ROOT / token
    dir_.mkdir(mode=0o700)
    s = Session(token=token, provider_id=provider_id, identity=identity,
                dir=dir_, expires_at=time.monotonic() + ttl_seconds)
    with _lock:
        while len(_sessions) >= MAX_SESSIONS:
            oldest = min(_sessions, key=lambda t: _sessions[t].expires_at)
            _drop_locked(oldest, delete_dir=True)
        _sessions[token] = s
    return s


def get_session(token: str | None) -> Session | None:
    """Resolve a session by its token — the cookie path.

    The dev session is deliberately NOT reachable here. It is the shared
    synthetic identity behind Bearer/open-mode, it has no kubeconfig of its
    own, and the K8s adapter falls back to the HOST kubeconfig for it. A
    cookie that named it would therefore hand the host's cluster credentials
    to anyone who typed "culprit_session=dev" into their browser — the
    token value is not a proof of provenance.
    """
    if not token or token == DEV_TOKEN:
        return None
    with _lock:
        s = _sessions.get(token)
        if s is None:
            return None
        if s.expires_at < time.monotonic():
            _drop_locked(token, delete_dir=True)
            return None
        return s


def revoke_session(token: str | None) -> None:
    if not token:
        return
    with _lock:
        _drop_locked(token, delete_dir=True)


def sweep_expired() -> int:
    now = time.monotonic()
    with _lock:
        dead = [t for t, s in _sessions.items() if s.expires_at < now]
        for t in dead:
            _drop_locked(t, delete_dir=True)
    return len(dead)


def purge_orphans() -> int:
    """Delete session dirs with no in-memory Session.

    Sessions live in memory only, so a restart orphans every directory under
    SESSIONS_ROOT — each holding a real kubeconfig with a long-lived token.
    Called on shutdown (all of them are orphans then) and on startup (reap
    whatever a previous run or a crash left behind).

    Single-process only, which is no loss: `_sessions` is per-process, so a
    second worker could never serve another worker's cookie anyway, and its
    startup would reap directories that worker is actively using. Run one
    worker (or put a sticky load balancer in front) if you need more.
    """
    if not SESSIONS_ROOT.is_dir():
        return 0
    with _lock:
        live = {s.dir.resolve() for s in _sessions.values()}
    removed = 0
    for child in SESSIONS_ROOT.iterdir():
        if not child.is_dir():
            continue
        try:
            if child.resolve() in live:
                continue
            shutil.rmtree(child)
            removed += 1
        except OSError:
            pass
    return removed


def dev_session() -> Session:
    with _lock:
        s = _sessions.get(DEV_TOKEN)
        if s is None:
            SESSIONS_ROOT.mkdir(parents=True, exist_ok=True)
            dir_ = SESSIONS_ROOT / DEV_TOKEN
            dir_.mkdir(mode=0o700, exist_ok=True)
            s = Session(token=DEV_TOKEN, provider_id="dev",
                        identity=Identity(username="dev"),
                        dir=dir_, expires_at=time.monotonic() + 10 * 365 * 86400)
            _sessions[DEV_TOKEN] = s
        return s


def _drop_locked(token: str, *, delete_dir: bool) -> None:
    s = _sessions.pop(token, None)
    if s is not None and delete_dir:
        for fn in _EVICT_HOOKS:
            try:
                fn(s.dir)
            except Exception:  # noqa: BLE001 — 清理钩子不许把删除本身炸掉
                pass
        shutil.rmtree(s.dir, ignore_errors=True)
