"""SQL semantics of the favorites repository."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import update

from app.domain.entities.ai import Favorite
from app.infrastructure.persistence.models.orm import FavoriteRow
from app.infrastructure.persistence.repositories.favorite_repo import SQLFavoriteRepository
from tests.fakes import in_memory_session


def _fav(name: str = "p", owner: str = "alice", **overrides) -> Favorite:
    base = dict(
        id=None, resource_type="pod", name=name, namespace="ns",
        cluster="prod", note="", owner=owner,
    )
    base.update(overrides)
    return Favorite(**base)


async def test_add_round_trips_every_field():
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        saved = await repo.add(_fav(note="look here"))
        assert saved.id is not None
        listed = await repo.list("alice")
        assert len(listed) == 1
        f = listed[0]
        assert (f.resource_type, f.name, f.namespace, f.cluster, f.note) == (
            "pod", "p", "ns", "prod", "look here",
        )
        assert f.owner == "alice"
        assert f.created_at is not None


async def test_list_puts_the_newest_favorite_first():
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        older = await repo.add(_fav(name="older"))
        await repo.add(_fav(name="newer"))
        # Second-resolution timestamps can tie; pin the ordering input.
        await session.execute(
            update(FavoriteRow).where(FavoriteRow.id == older.id)
            .values(created_at=datetime(2020, 1, 1))
        )
        await session.commit()
        assert [f.name for f in await repo.list("alice")] == ["newer", "older"]


async def test_list_returns_only_the_owners_favorites():
    """The favorites table is shared by every user of the console."""
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        await repo.add(_fav(name="mine", owner="alice"))
        await repo.add(_fav(name="theirs", owner="bob"))
        assert [f.name for f in await repo.list("alice")] == ["mine"]
        assert [f.name for f in await repo.list("bob")] == ["theirs"]


async def test_remove_only_reaches_the_owners_row():
    """Guessing an id must not reach another user's favorite."""
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        bobs = await repo.add(_fav(name="bobs", owner="bob"))
        assert await repo.remove(bobs.id, "alice") is False
        assert [f.name for f in await repo.list("bob")] == ["bobs"]
        assert await repo.remove(bobs.id, "bob") is True


async def test_remove_reports_whether_a_row_was_deleted():
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        saved = await repo.add(_fav())
        assert await repo.remove(saved.id, "alice") is True
        assert await repo.list("alice") == []
        assert await repo.remove(saved.id, "alice") is False
        assert await repo.remove(999, "alice") is False


# 重复收藏是幂等的，不是建出第二行。
#
# 没有这层保护时，两个标签页 / 一次重试 / 一次绕过前端 `favBusy` 的双击，
# 都会让表里多一行；而前端的 `syncFavorite` 用 `find` 只取第一条，于是点
# 「取消收藏」只删掉其中一条 —— 星标灭了，收藏夹里还留着。
async def test_adding_the_same_favorite_twice_keeps_one_row():
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        first = await repo.add(_fav())
        second = await repo.add(_fav())

        assert second.id == first.id
        assert len(await repo.list("alice")) == 1


async def test_a_re_add_does_not_erase_the_note():
    """The star button sends `note: ''`. Writing that back on a re-add would
    erase a note the user typed on the Favorites page."""
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        await repo.add(_fav(note="the one that OOMs"))
        again = await repo.add(_fav(note=""))

        assert again.note == "the one that OOMs"
        assert (await repo.list("alice"))[0].note == "the one that OOMs"


async def test_the_same_name_in_another_namespace_is_a_different_favorite():
    """The uniqueness key includes namespace and cluster — `default/nginx`
    exists in nearly every cluster, and each is its own favorite."""
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        await repo.add(_fav(namespace="default"))
        await repo.add(_fav(namespace="kube-system"))
        await repo.add(_fav(cluster="staging"))

        assert len(await repo.list("alice")) == 3


async def test_another_owner_may_favorite_the_same_resource():
    async with in_memory_session() as session:
        repo = SQLFavoriteRepository(session)
        await repo.add(_fav(owner="alice"))
        await repo.add(_fav(owner="bob"))

        assert len(await repo.list("alice")) == 1
        assert len(await repo.list("bob")) == 1
