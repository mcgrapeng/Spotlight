"""Async SQLAlchemy engine + session helpers."""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.infrastructure.config.settings import get_settings
from app.infrastructure.logging import get_logger
from app.infrastructure.persistence.models.orm import Base

log = get_logger("db")

_engine = None
_sessionmaker: async_sessionmaker[AsyncSession] | None = None

# Schema migrations, applied in order and tracked by SQLite's `user_version`.
#
# `Base.metadata.create_all` only creates MISSING tables — it never changes a
# table that already exists. So a new column on an existing table needs this
# list, or the running database keeps the old shape and every query that
# mentions the new column fails with "no such column".
#
# Each entry is (version, table, column). The column is added only when it is
# missing, so the list is safe to run against a fresh database too.
_MIGRATIONS: tuple[tuple[int, str, str], ...] = (
    # v1: favorites belong to a user (see the Favorite entity's `owner`).
    (1, "favorites", "owner"),
)

# Statements that cannot be expressed as "add a column if missing".
#
# v2: a favorite is unique per (owner, resource, cluster, namespace, name).
#
# `CREATE UNIQUE INDEX` fails if the table already holds duplicates, so the
# dedupe has to come first. It keeps the OLDEST row of each group (`MIN(id)`) —
# that is the one the UI has been showing (the frontend's `syncFavorite` takes
# the first match), so nothing the reader can see changes.
#
# Every statement is idempotent: `DELETE ... WHERE id NOT IN (SELECT MIN(id)...)`
# is a no-op once there are no duplicates, and `CREATE UNIQUE INDEX IF NOT
# EXISTS` is a no-op once the index exists. That matters because the app runs
# the whole list on every start.
_STATEMENT_MIGRATIONS: tuple[tuple[int, tuple[str, ...]], ...] = (
    (
        2,
        (
            # Keep the oldest row per (owner, resource, cluster, namespace, name).
            """
            DELETE FROM favorites
            WHERE id NOT IN (
                SELECT MIN(id) FROM favorites
                GROUP BY owner, resource_type, cluster, namespace, name
            )
            """,
            """
            CREATE UNIQUE INDEX IF NOT EXISTS uq_favorites_owner_resource
            ON favorites (owner, resource_type, cluster, namespace, name)
            """,
        ),
    ),
)


def _apply_migrations(conn) -> None:
    current = conn.execute(text("PRAGMA user_version")).scalar_one()
    for version, table, column in _MIGRATIONS:
        if version <= current:
            continue
        columns = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))}
        if column not in columns:
            conn.execute(
                text(f"ALTER TABLE {table} ADD COLUMN {column} TEXT NOT NULL DEFAULT ''")
            )
        conn.execute(text(f"PRAGMA user_version = {version}"))

    for version, statements in _STATEMENT_MIGRATIONS:
        if version <= current:
            continue
        for statement in statements:
            conn.execute(text(statement))
        conn.execute(text(f"PRAGMA user_version = {version}"))


def _ensure_sqlite_dir(url: str) -> None:
    """Create the directory a file-backed SQLite database lives in.

    Nothing else creates it: `backend/data/` is gitignored, so a fresh clone
    does not have it, and `create_async_engine` does not mkdir either — the
    first connection fails with `unable to open database file` and the whole
    app refuses to start. That is the documented quick start failing on a
    clean checkout, so it is created here rather than left to the operator.

    Only the file-backed form is touched. `:memory:` and non-SQLite URLs have
    no directory to make, and a URL we cannot parse must not turn into a
    startup error.
    """
    if not url.startswith("sqlite"):
        return
    # `sqlite+aiosqlite:///./data/app.db` → database is `./data/app.db`.
    # Three slashes is a relative path, four is absolute; both leave the path
    # in the part after the last `/` separator of the `///` marker.
    _, _, path = url.partition("///")
    path = path.split("?", 1)[0]
    if not path or path == ":memory:":
        return
    try:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    except OSError as e:  # noqa: PERF203 — read-only volume, wrong owner
        # Let the engine's own connection attempt report it: the message the
        # operator gets from SQLAlchemy names the file, which this cannot.
        log.warning("db.mkdir_failed", path=path, error=str(e))


def get_engine():
    global _engine, _sessionmaker
    if _engine is None:
        settings = get_settings()
        _ensure_sqlite_dir(settings.database_url)
        _engine = create_async_engine(settings.database_url, echo=False, future=True)
        _sessionmaker = async_sessionmaker(_engine, expire_on_commit=False)
    return _engine


def _lock_down_data_files(db_path: str | None) -> None:
    """Keep the database readable by its owner only.

    It holds the AI provider's `api_key` in the clear (only the API response
    is masked), plus the role assignments. SQLite creates the file with the
    process umask — 0644 on a normal umask — so every account on the host,
    every backup and every copied `data/` directory could read it. The
    per-session kubeconfig directories are already created 0700.
    """
    if not db_path or db_path == ":memory:":
        return
    path = Path(db_path)
    if not path.exists():
        return
    for target, mode in ((path, 0o600), (path.parent, 0o700)):
        try:
            os.chmod(target, mode)
        except OSError:
            # A read-only or foreign-owned file is not worth refusing to
            # start over; the operator has to hear about it, though.
            log.warning("db.chmod_failed", path=str(target))


async def init_db() -> None:
    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # create_all only creates missing tables; the migration list is what
        # brings an EXISTING table up to the current shape.
        await conn.run_sync(_apply_migrations)
    _lock_down_data_files(engine.url.database)


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    if _sessionmaker is None:
        get_engine()
    async with _sessionmaker() as session:  # type: ignore[misc]
        yield session


@asynccontextmanager
async def session_scope():
    """A session for startup/shutdown work (outside the request DI).

    `get_session` is the request-scoped dependency; this one is for code that
    runs around the application (seeding the built-in roles, for instance).
    """
    if _sessionmaker is None:
        get_engine()
    async with _sessionmaker() as session:  # type: ignore[misc]
        yield session
