from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.song import Song


async def get_artists_by_genre(db: AsyncSession, genre: str | None) -> list[str]:
    """Return all distinct artist names in the DB, sorted A-Z.
    If genre is provided, only return artists for that genre.
    """
    query = select(Song.artist).distinct()

    if genre is not None:
        query = query.where(func.lower(Song.genre) == genre.lower())

    query = query.order_by(Song.artist)

    rows = await db.execute(query)
    return list(rows.scalars().all())


async def get_recommendations(
    db: AsyncSession,
    bpm_min: int | None,
    bpm_max: int | None,
    genre: str | None,
    limit: int,
    artists: list[str] | None = None,
) -> tuple[list[Song], int]:
    """Return songs that match the given filters, in random order.

    All filters are optional — omitting a filter means "no restriction".
    Returns (songs, total_count) where total_count is before the limit is applied.
    """
    query = select(Song)

    if bpm_min is not None:
        query = query.where(Song.bpm.is_not(None))
        query = query.where(Song.bpm >= bpm_min)
    if bpm_max is not None:
        query = query.where(Song.bpm.is_not(None))
        query = query.where(Song.bpm <= bpm_max)
    if genre is not None:
        query = query.where(func.lower(Song.genre) == genre.lower())
    if artists is not None:
        query = query.where(Song.artist.in_(artists))

    query = query.order_by(func.random()).limit(limit)

    # Count using the filtered query (before applying limit) so the caller
    # knows how many songs exist in total, not just how many were returned.
    count_query = select(func.count()).select_from(query.subquery())
    total = await db.scalar(count_query)
    total = total if total is not None else 0

    songs_result = await db.execute(query)
    songs = list(songs_result.scalars().all())

    return songs, total


async def get_songs_by_ids(db: AsyncSession, song_ids: list[int]) -> list[Song]:
    """Return songs whose internal IDs are in the given list."""
    result = await db.execute(select(Song).where(Song.id.in_(song_ids)))
    return list(result.scalars().all())
