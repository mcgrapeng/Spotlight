"""Schema migrations: `create_all` never changes a table that already exists.

The favorites table gained an `owner` column after it had already shipped.
On a database created before that, `create_all` does nothing at all — the
table exists, so it is left alone — and every query that mentions the new
column fails with "no such column: owner". The migration list is what closes
that gap.
"""
from __future__ import annotations

from sqlalchemy import create_engine, text

from app.infrastructure.persistence.db import _apply_migrations

# The shape the favorites table had before the owner column existed.
OLD_FAVORITES = (
    "CREATE TABLE favorites ("
    "id INTEGER PRIMARY KEY AUTOINCREMENT, "
    "resource_type VARCHAR(32) NOT NULL, "
    "name VARCHAR(255) NOT NULL, "
    "namespace VARCHAR(255) NOT NULL, "
    "cluster VARCHAR(255) NOT NULL, "
    "note VARCHAR(512) NOT NULL, "
    "created_at DATETIME)"
)


def _engine_with_old_favorites(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(text(OLD_FAVORITES))
    return engine


def test_the_owner_column_is_added_to_an_existing_table(tmp_path):
    engine = _engine_with_old_favorites(tmp_path)

    with engine.begin() as conn:
        _apply_migrations(conn)
        columns = {row[1] for row in conn.execute(text("PRAGMA table_info(favorites)"))}
        version = conn.execute(text("PRAGMA user_version")).scalar_one()

    assert "owner" in columns
    assert version == 2  # v1 (owner) + v2 (unique index)


def test_the_migration_is_idempotent(tmp_path):
    """Running it twice must not raise — the app applies it on every start."""
    engine = _engine_with_old_favorites(tmp_path)

    with engine.begin() as conn:
        _apply_migrations(conn)
        _apply_migrations(conn)
        columns = {row[1] for row in conn.execute(text("PRAGMA table_info(favorites)"))}

    assert "owner" in columns


def test_existing_rows_survive_the_migration(tmp_path):
    engine = _engine_with_old_favorites(tmp_path)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO favorites (resource_type, name, namespace, cluster, note)"
                " VALUES ('pod', 'p1', 'default', 'prod', '')"
            )
        )
        _apply_migrations(conn)
        rows = conn.execute(text("SELECT name, owner FROM favorites")).all()

    assert rows == [("p1", "")]


# ── v2: a favorite is unique per (owner, resource, cluster, namespace, name) ──


def _indexes(conn) -> dict[str, bool]:
    """index name -> whether it is UNIQUE.

    `PRAGMA index_list` yields (seq, name, unique, origin, partial) — the name
    is the SECOND column, not the first.
    """
    return {row[1]: bool(row[2]) for row in conn.execute(text("PRAGMA index_list(favorites)"))}


def test_v2_creates_the_unique_index(tmp_path):
    engine = _engine_with_old_favorites(tmp_path)

    with engine.begin() as conn:
        _apply_migrations(conn)
        indexes = _indexes(conn)

    assert indexes.get("uq_favorites_owner_resource") is True


def test_v2_keeps_the_oldest_duplicate_and_drops_the_rest(tmp_path):
    """`CREATE UNIQUE INDEX` fails outright if duplicates are still there, so
    the dedupe has to run first. It keeps `MIN(id)` — the row the UI has been
    showing (the frontend's `syncFavorite` takes the first match).

    v1 has to run first: the dedupe groups by `owner`, which only exists
    after v1.
    """
    engine = _engine_with_old_favorites(tmp_path)

    with engine.begin() as conn:
        # Bring the table to the v1 shape only (no unique index yet).
        conn.execute(
            text("ALTER TABLE favorites ADD COLUMN owner TEXT NOT NULL DEFAULT ''")
        )
        conn.execute(text("PRAGMA user_version = 1"))

        for note in ("first", "second", "third"):
            conn.execute(
                text(
                    "INSERT INTO favorites"
                    " (resource_type, name, namespace, cluster, note, owner)"
                    " VALUES ('pod', 'p1', 'default', 'prod', :note, 'alice')"
                ),
                {"note": note},
            )
        # A different namespace is a different favorite — it must survive.
        conn.execute(
            text(
                "INSERT INTO favorites"
                " (resource_type, name, namespace, cluster, note, owner)"
                " VALUES ('pod', 'p1', 'kube-system', 'prod', 'other-ns', 'alice')"
            )
        )

        _apply_migrations(conn)
        rows = conn.execute(
            text("SELECT namespace, note FROM favorites ORDER BY id")
        ).all()

    assert rows == [("default", "first"), ("kube-system", "other-ns")]


def test_v2_stops_a_second_insert_of_the_same_favorite(tmp_path):
    """The point of the index: the database itself refuses the duplicate."""
    import pytest
    from sqlalchemy.exc import IntegrityError

    engine = _engine_with_old_favorites(tmp_path)
    with engine.begin() as conn:
        _apply_migrations(conn)
        conn.execute(
            text(
                "INSERT INTO favorites"
                " (resource_type, name, namespace, cluster, note, owner)"
                " VALUES ('pod', 'p1', 'default', 'prod', '', 'alice')"
            )
        )

    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO favorites"
                    " (resource_type, name, namespace, cluster, note, owner)"
                    " VALUES ('pod', 'p1', 'default', 'prod', '', 'alice')"
                )
            )


def test_v2_is_idempotent(tmp_path):
    """The app runs the whole list on every start."""
    engine = _engine_with_old_favorites(tmp_path)

    with engine.begin() as conn:
        _apply_migrations(conn)
        _apply_migrations(conn)
        _apply_migrations(conn)
        assert _indexes(conn).get("uq_favorites_owner_resource") is True
