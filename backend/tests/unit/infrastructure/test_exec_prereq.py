"""exec 预检的行为契约：缺的插件按名字给指引，不是 SDK 的原始异常。"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

from app.infrastructure.auth.exec_prereq import check_exec_prereqs
from app.infrastructure.auth.plugins.base import AuthError

KCFG_AWS = """
users:
- name: eks
  user:
    exec:
      command: aws
      args: ["eks", "get-token"]
"""


def test_known_missing_exec_names_the_install(monkeypatch):
    monkeypatch.setattr("shutil.which", lambda _c: None)
    with pytest.raises(AuthError) as e:
        check_exec_prereqs(KCFG_AWS)
    # 人话：装了什么、装在哪，不是 SDK 的堆栈。
    assert "aws" in e.value.message
    assert "https://aws.amazon.com/cli/" in e.value.message


def test_missing_unknown_exec_names_the_binary(monkeypatch):
    monkeypatch.setattr("shutil.which", lambda _c: None)
    with pytest.raises(AuthError) as e:
        check_exec_prereqs("      command: some-tool\n")
    assert "some-tool" in e.value.message


def test_absolute_path_that_does_not_exist_is_named(tmp_path: Path):
    with pytest.raises(AuthError) as e:
        check_exec_prereqs(f"      command: {tmp_path}/not-here\n")
    assert str(tmp_path) in e.value.message


def test_relative_path_is_rejected_before_sdk_runs_it(monkeypatch, tmp_path: Path):
    # SDK 以 kubeconfig 目录为工作目录：相对路径指错地方（真 bug 教训）。
    monkeypatch.setattr("shutil.which", lambda _c: None)
    with pytest.raises(AuthError) as e:
        check_exec_prereqs("      command: ./bin/plugin\n")
    assert "绝对路径" in e.value.message


def test_available_command_passes(monkeypatch):
    monkeypatch.setattr("shutil.which", lambda _c: "/usr/bin/aws")
    check_exec_prereqs(KCFG_AWS)  # 不抛


def test_absolute_existing_path_passes(tmp_path: Path):
    exe = tmp_path / "plugin"
    exe.write_text("#!/bin/sh\n")
    exe.chmod(0o755)
    check_exec_prereqs(f"      command: {exe}\n")


def test_kubeconfig_without_exec_passes():
    check_exec_prereqs("users:\n- name: x\n  user:\n    token: t\n")
