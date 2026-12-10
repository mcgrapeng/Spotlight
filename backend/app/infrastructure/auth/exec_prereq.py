"""kubeconfig 里 exec 插件的登录前预检。

exec 凭据链能跑通（tests/integration/test_k8s_exec_credential_chain.py 真跑过
一个假插件），但「插件二进制必须在服务端 PATH 上」这件事从来没人告诉读者 ——
缺 aws / gcloud 时他会看到一个 SDK 原始异常，而不是一句能照做的指引。

预检在登录的探测之前：不报「连不上」，而报「服务端没有 X，请安装」。
"""
from __future__ import annotations

import os
from pathlib import Path

from app.infrastructure.auth.plugins.base import AuthError

_KNOWN_EXEC = {
    "aws": "AWS CLI（EKS）",
    "aws-iam-authenticator": "aws-iam-authenticator（EKS）",
    "gke-gcloud-auth-plugin": "gke-gcloud-auth-plugin（GKE）",
    "gcloud": "gcloud CLI（GKE）",
    "kubelogin": "kubelogin（AKS）",
    "tsh": "Teleport tsh",
}

_INSTALL_URL = {
    "aws": "https://aws.amazon.com/cli/",
    "aws-iam-authenticator": "https://github.com/kubernetes-sigs/aws-iam-authenticator",
    "gke-gcloud-auth-plugin": "https://cloud.google.com/kubernetes-engine/docs/how-to/cluster-access-for-kubectl#install_plugin",
    "gcloud": "https://cloud.google.com/sdk/docs/install",
    "kubelogin": "https://azure.github.io/kubelogin/",
    "tsh": "https://goteleport.com/docs/installation/",
}


def _exec_commands(kubeconfig_text: str) -> list[str]:
    """Collect every user.exec.command in the pasted kubeconfig.

    逐行扫而不是整 YAML 解析：粘贴进来的 kubeconfig 是原文（不改写），
    这里只是找 exec 块，YAML 的本事不该扩到所有行。
    """
    out: list[str] = []
    for line in kubeconfig_text.splitlines():
        stripped = line.strip()
        if not stripped.startswith("command:"):
            continue
        cmd = stripped[len("command:"):].strip().strip("'\"")
        if cmd:
            out.append(cmd)
    return out


def check_exec_prereqs(kubeconfig_text: str) -> None:
    """Raise a human-actionable AuthError when an exec plugin is missing.

    - command 必须是**绝对路径或 PATH 里找得到**：SDK 会用 kubeconfig 的目录
      当 CWD（见 test_k8s_exec_credential_chain.py），一个相对路径会指到
      错误的地方。
    - 缺的二进制按名字给安装地址，而不是 SDK 的原始错误。
    """
    for cmd in _exec_commands(kubeconfig_text):
        base = os.path.basename(cmd)
        if not os.path.isabs(cmd):
            # PATH 里找；找不到就看它像不像一个文件路径（相对路径在
            # kubeconfig 的目录里解析，会指错地方）。
            from shutil import which
            if which(cmd):
                continue
            name = _KNOWN_EXEC.get(base, base)
            url = _INSTALL_URL.get(base)
            if os.sep in cmd:
                raise AuthError(
                    "invalid_credentials",
                    f"exec 插件命令要用绝对路径（SDK 以 kubeconfig 目录为工作目录）：{cmd}",
                )
            raise AuthError(
                "invalid_credentials",
                f"服务端找不到 exec 插件 {base}（{name}）。"
                + (f"请先安装：{url}" if url else "请先安装后再登录。"),
            )
        if not os.path.exists(cmd):
            raise AuthError(
                "invalid_credentials",
                f"exec 插件路径不存在：{cmd}",
            )
