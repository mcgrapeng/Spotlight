"""单进程托管前端构建产物：FastAPI 直接 serve `frontend/dist`。

「本地托管」的产品承诺不是"起两个进程"——构建之后应该只跑一个后端，
同一个端口、同一个源，CORS 和代理都不需要。

- dist 不存在（没构建过）时什么都不挂，开发形态照旧。
- API 路由优先；SPA 回退只接 GET/HEAD 的页面导航（没有后缀的请求），
  带后缀但找不到的资源是 404，不是 index.html。
- `index.html` 不缓存（发版即换 hash）；`assets/` 下的指纹文件强缓存。
"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
_INDEX = _DIST / "index.html"
_ASSETS = _DIST / "assets"


def mount_frontend(app: FastAPI) -> None:
    """Serve the built SPA from this process, if it has been built."""
    if not _INDEX.is_file():
        return

    if _ASSETS.is_dir():
        app.mount(
            "/assets",
            StaticFiles(directory=_ASSETS),
            name="spa-assets",
        )

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(request: Request, full_path: str):  # noqa: ARG001
        # 只接页面导航：API 走 v1_router（先注册），没后缀的 GET 是前端路由。
        if request.method not in ("GET", "HEAD"):
            return PlainTextResponse(status_code=405)
        path = full_path.lstrip("/")
        candidate = (_DIST / path).resolve()
        # 目录穿越（/../）落回 SPA，不泄露 dist 之外的东西。
        if not str(candidate).startswith(str(_DIST)):
            candidate = _DIST / "index.html"
        if candidate.is_file() and candidate.suffix:
            return FileResponse(candidate)
        if path and Path(path).suffix:
            return PlainTextResponse(status_code=404)
        return FileResponse(_INDEX, headers={"Cache-Control": "no-cache"})
