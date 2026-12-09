
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class FavoriteRow(Base):
    __tablename__ = "favorites"

    id: Mapped[Optional[int]] = mapped_column(Integer, primary_key=True, autoincrement=True)
    resource_type: Mapped[str] = mapped_column(String(32), index=True)
    name: Mapped[str] = mapped_column(String(255), index=True)
    namespace: Mapped[str] = mapped_column(String(255), default="", index=True)
    cluster: Mapped[str] = mapped_column(String(255), default="", index=True)
    note: Mapped[str] = mapped_column(String(512), default="")
    owner: Mapped[str] = mapped_column(String(128), default="", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    # 同一个 owner 对同一个资源只能有一条收藏。
    #
    # 没有这个约束时，`POST /favorites` 重复调用会建出两行，而前端的
    # `syncFavorite` 用 `find` 只取第一条 —— 于是点星标「取消收藏」只删掉
    # 其中一条，另一条留在收藏夹里，而界面已经显示「未收藏」。
    #
    # `create_all` 只建**缺失的表**，不会给已存在的表补索引，所以这个约束
    # 还要靠 db.py 的迁移列表落到既有库上（见 _INDEX_MIGRATIONS）。
    __table_args__ = (
        UniqueConstraint(
            "owner", "resource_type", "cluster", "namespace", "name",
            name="uq_favorites_owner_resource",
        ),
    )


class AIProviderRow(Base):
    __tablename__ = "ai_providers"

    id: Mapped[Optional[int]] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), index=True)
    provider: Mapped[str] = mapped_column(String(32))
    model: Mapped[str] = mapped_column(String(128))
    api_key: Mapped[str] = mapped_column(String(512))
    api_base: Mapped[Optional[str]] = mapped_column(String(255), default=None)
    temperature: Mapped[float] = mapped_column(default=0.2)
    max_tokens: Mapped[int] = mapped_column(default=1024)
    is_default: Mapped[bool] = mapped_column(default=False, index=True)
    enabled: Mapped[bool] = mapped_column(default=True)
    extra_json: Mapped[Optional[str]] = mapped_column(String(1024), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class RoleRow(Base):
    """A named set of permission codes.

    `permissions` holds a JSON array of permission codes as TEXT: SQLite has
    no array type, and a TEXT column keeps the same schema working on the
    Postgres migration planned for v2.1.
    """

    __tablename__ = "roles"

    id: Mapped[Optional[int]] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    description: Mapped[str] = mapped_column(String(255), default="")
    permissions: Mapped[str] = mapped_column(String(1024), default="[]")
    builtin: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class AppUserRow(Base):
    """A username plus the roles granted to it.

    No credential lives here — authentication is the auth plugin's job. This
    row only records what the identity may do inside Spotlight.
    """

    __tablename__ = "app_users"

    id: Mapped[Optional[int]] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    roles: Mapped[str] = mapped_column(String(512), default="[]")
    disabled: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
