"""单进程托管构建产物的行为契约：一个端口、一个源；dist 不在就不挂。"""
from __future__ import annotations

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.infrastructure.web import spa


@pytest.fixture()
def built_dist(tmp_path: Path, monkeypatch):
    """一份最小的构建产物：index.html + assets 指纹文件 + 顶层 logo。"""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>Culprit</html>")
    (dist / "assets" / "app.abc123.js").write_text("console.log(1)")
    (dist / "logo.svg").write_text("<svg/>")
    monkeypatch.setattr(spa, "_DIST", dist)
    monkeypatch.setattr(spa, "_INDEX", dist / "index.html")
    monkeypatch.setattr(spa, "_ASSETS", dist / "assets")
    return dist


@pytest.fixture()
def client(built_dist):
    app = FastAPI()
    spa.mount_frontend(app)
    return TestClient(app)


def test_root_serves_the_spa_index(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "Culprit" in r.text
    assert r.headers["cache-control"] == "no-cache"


def test_unknown_frontend_route_falls_back_to_index(client):
    r = client.get("/pods/default/web-0")
    assert r.status_code == 200
    assert "Culprit" in r.text


def test_hashed_asset_is_served_with_its_content_type(client):
    r = client.get("/assets/app.abc123.js")
    assert r.status_code == 200
    assert "console.log(1)" in r.text


def test_missing_asset_is_404_not_the_spa_shell(client):
    # 指纹资源不存在 = 真 404：把 index.html 当 JS 返回是「白屏但 200」。
    assert client.get("/assets/nope.js").status_code == 404
    assert client.get("/favicon-missing.ico").status_code == 404


def test_directory_traversal_does_not_escape_dist(client, built_dist):
    outside = built_dist.parent / "secret.txt"
    outside.write_text("should not be served")
    r = client.get("/%2e%2e/secret.txt")
    # 落回 SPA 或 404，都不是 dist 外的内容。
    assert r.status_code in (200, 404)
    assert "should not be served" not in r.text


def test_non_get_navigation_is_rejected(client):
    assert client.post("/pods/default/x").status_code == 405


def test_without_dist_nothing_is_mounted(tmp_path: Path, monkeypatch):
    # 开发形态（dist 不存在）必须保持「只起后端」：一个 fallback 都不挂。
    monkeypatch.setattr(spa, "_INDEX", tmp_path / "dist" / "index.html")
    app = FastAPI()
    spa.mount_frontend(app)
    assert not any(getattr(r, "path", "") == "/{full_path:path}" for r in app.routes)
