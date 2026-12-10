"""
一个自定义认证插件的骨架 —— 一个文件，五个方法。

把它装进你的包，然后在 `pyproject.toml` 里声明 entry point：

    [project.entry-points."culprit.auth"]
    "corp_sso" = "corp_auth:CORPAuthPlugin"

`pip install .` 之后 `AUTH_PROVIDER=corp_sso` 就能用它，不用改主仓库一行。
契约的逐方法说明与错误码表见 `docs/plugin-auth.md`。
"""
from __future__ import annotations

from pathlib import Path
from typing import Mapping

from app.infrastructure.auth.plugins.base import (
    AuthError,
    FormField,
    Identity,
    Kubeconfig,
)


class CorpAuthPlugin:
    # 出现在登录页「认证方式」里的名字；id 是 AUTH_PROVIDER 里写的值。
    id = "corp_sso"
    label = "企业 SSO"

    def form_fields(self) -> list[FormField]:
        # 登录表单按这里声明的字段动态生成。type 支持
        # text / password / otp / textarea / checkbox。
        return [
            FormField(name="corp_user", label="企业账号"),
            FormField(name="corp_password", label="密码", type="password"),
        ]

    async def login(self, username: str, fields: Mapping[str, str], session_dir: Path) -> Identity:
        """验证身份，返回这个用户的身份。

        验证不了就抛 AuthError(code, message)：
        - invalid_credentials → 登录页显示「用户名或密码错误」（400）
        - unavailable → 503（登录页给重试）
        session_dir 是这个会话的私有目录（0700）：要存的秘密放这里。
        """
        user = fields.get("corp_user", "").strip()
        password = fields.get("corp_password", "")
        if not user or not password:
            raise AuthError("invalid_credentials", "请输入账号与密码")
        # 这里去调你们的 SSO / LDAP / OIDC 校验……
        return Identity(username=username, extra={"source": "corp_sso"})

    async def list_clusters(self, identity: Identity, session_dir: Path) -> list[str]:
        """登录后这个用户能看到哪些集群（context 名列表）。"""
        return ["prod", "staging"]

    async def acquire(self, identity: Identity, cluster: str, session_dir: Path) -> Kubeconfig:
        """给选中的集群产出 kubeconfig（写进会话私有目录的就是它）。"""
        if cluster not in ("prod", "staging"):
            raise AuthError("invalid_credentials", "没有这个集群")
        # 换成你们实际产出 kubeconfig 的方式：签发短凭证、拿服务账号……
        raise AuthError("unavailable", "示例插件：请在这里接入真实的 kubeconfig 签发")

    async def logout(self, identity: Identity, session_dir: Path) -> None:
        """登出收尾：吊销你们那边签发的凭证（本地会话目录由产品自动清）。"""
        return None
