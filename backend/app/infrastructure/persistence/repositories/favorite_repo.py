"""Async SQLAlchemy repository for Favorites."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.ports.outbound import FavoriteRepositoryPort
from app.domain.entities.ai import Favorite
from app.infrastructure.persistence.models.orm import FavoriteRow


class SQLFavoriteRepository(FavoriteRepositoryPort):
    def __init__(self, session: AsyncSession):
        self._session = session

    async def list(self, owner: str) -> list[Favorite]:
        """Only the caller's own favorites — the table is shared by every
        user of the console."""
        result = await self._session.execute(
            select(FavoriteRow)
            .where(FavoriteRow.owner == owner)
            .order_by(FavoriteRow.created_at.desc())
        )
        return [self._to_entity(r) for r in result.scalars().all()]

    async def add(self, fav: Favorite) -> Favorite:
        """Idempotent: adding a favorite that already exists returns the
        existing row instead of creating a second one.

        The UI can reach this twice for the same resource — two tabs, a
        retried request, a double click that got past the frontend's
        `favBusy` guard. Without this, the table held two rows and the
        frontend's `syncFavorite` (which takes the first match) let
        "unfavorite" delete only one of them: the star went dark while the
        favorite stayed in the list.

        `uq_favorites_owner_resource` is the backstop for the race between
        this check and the insert; the check is what makes the common case
        return a clean 200 with the existing row rather than an
        IntegrityError.
        """
        existing = await self._find(fav)
        if existing is not None:
            # The note is deliberately NOT overwritten: the caller's payload
            # carries `note: ''` (the star button has no note field), so
            # writing it back would erase a note the user typed.
            return self._to_entity(existing)

        row = FavoriteRow(
            resource_type=fav.resource_type, name=fav.name,
            namespace=fav.namespace, cluster=fav.cluster, note=fav.note,
            owner=fav.owner,
        )
        self._session.add(row)
        try:
            await self._session.commit()
        except IntegrityError:
            # Lost the race with a concurrent add. The row is there; return it.
            await self._session.rollback()
            existing = await self._find(fav)
            if existing is None:
                raise
            return self._to_entity(existing)
        await self._session.refresh(row)
        return self._to_entity(row)

    async def _find(self, fav: Favorite) -> FavoriteRow | None:
        """The one row this favorite would collide with, if it exists."""
        result = await self._session.execute(
            select(FavoriteRow).where(
                FavoriteRow.owner == fav.owner,
                FavoriteRow.resource_type == fav.resource_type,
                FavoriteRow.cluster == fav.cluster,
                FavoriteRow.namespace == fav.namespace,
                FavoriteRow.name == fav.name,
            )
        )
        return result.scalars().first()

    async def remove(self, fav_id: int, owner: str) -> bool:
        """Delete by id AND owner: guessing an id must not reach another
        user's row."""
        row = await self._session.get(FavoriteRow, fav_id)
        if row is None or row.owner != owner:
            return False
        await self._session.delete(row)
        await self._session.commit()
        return True

    @staticmethod
    def _to_entity(row: FavoriteRow) -> Favorite:
        return Favorite(
            id=row.id, resource_type=row.resource_type,  # type: ignore[arg-type]
            name=row.name, namespace=row.namespace, cluster=row.cluster, note=row.note,
            owner=row.owner, created_at=row.created_at,
        )
