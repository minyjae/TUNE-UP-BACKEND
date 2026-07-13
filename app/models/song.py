from sqlalchemy import BigInteger
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Song(Base):
    __tablename__ = "songs"

    id: Mapped[int] = mapped_column(primary_key=True)
    deezer_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    title: Mapped[str]
    artist: Mapped[str]
    bpm: Mapped[int | None] = mapped_column(index=True, nullable=True)
    genre: Mapped[str] = mapped_column(index=True)
    duration_seconds: Mapped[int]
    preview_url: Mapped[str | None]
    cover_url: Mapped[str | None]
