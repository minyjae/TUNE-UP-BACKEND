"""
Database seeding — populates the songs table from Deezer.

seed_songs   : runs once on startup; skipped if songs already exist.
refresh_songs: adds new songs without removing existing ones (called via API).

Both functions use the same "buffer + periodic commit" pattern:
songs are collected in memory and written to the DB every 15 seconds,
so the table is usable even while seeding is still in progress.
"""

import logging
import time

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.song import Song
from app.services.deezer_service import GENRES, fetch_songs_for_genres

logger = logging.getLogger(__name__)

COMMIT_INTERVAL_SECONDS = 15


# ── Shared helper ─────────────────────────────────────────────────────────────

async def _flush_buffer(db: AsyncSession, buffer: list[Song]) -> None:
    """Write buffered songs to the database and clear the buffer."""
    db.add_all(buffer)
    await db.commit()
    buffer.clear()


# ── Public functions ──────────────────────────────────────────────────────────

async def seed_songs(db: AsyncSession) -> None:
    """Populate the songs table from Deezer if it is empty.

    Skips entirely when songs already exist so restarts don't re-seed.
    Commits to the DB every COMMIT_INTERVAL_SECONDS so songs are queryable
    while fetching is still running in the background.
    """
    current_count = await db.scalar(select(func.count()).select_from(Song))
    if current_count and current_count > 0:
        logger.info("Songs already seeded (%d tracks), skipping.", current_count)
        return

    logger.info("Starting Deezer seed — committing every %ds...", COMMIT_INTERVAL_SECONDS)

    buffer: list[Song] = []
    total_saved = 0
    last_commit_time = time.monotonic()

    async for song_data in fetch_songs_for_genres(max_per_search_term=50):
        buffer.append(Song(**song_data))

        elapsed = time.monotonic() - last_commit_time
        if elapsed >= COMMIT_INTERVAL_SECONDS:
            await _flush_buffer(db, buffer)
            total_saved += len(buffer)
            logger.info("Committed %d songs (total so far: %d)", len(buffer), total_saved)
            last_commit_time = time.monotonic()

    # Commit any songs that arrived after the last timed flush
    if buffer:
        await _flush_buffer(db, buffer)
        total_saved += len(buffer)

    logger.info("Seeded %d songs from Deezer.", total_saved)


async def refresh_songs(db: AsyncSession, max_per_search_term: int = 200) -> int:
    """Fetch new songs from Deezer and add them to the database.

    Existing songs are not removed — only songs not already in the DB are added.
    Returns the number of new songs added.
    """
    existing_id_rows = await db.execute(select(Song.deezer_id))
    existing_ids = set(existing_id_rows.scalars().all())
    logger.info("Refreshing songs. Existing tracks in DB: %d", len(existing_ids))

    buffer: list[Song] = []
    total_added = 0
    last_commit_time = time.monotonic()

    async for song_data in fetch_songs_for_genres(
        genres=GENRES,
        max_per_search_term=max_per_search_term,
        existing_ids=existing_ids,
    ):
        buffer.append(Song(**song_data))

        elapsed = time.monotonic() - last_commit_time
        if elapsed >= COMMIT_INTERVAL_SECONDS:
            await _flush_buffer(db, buffer)
            total_added += len(buffer)
            logger.info("Committed %d new songs (total added: %d)", len(buffer), total_added)
            last_commit_time = time.monotonic()

    # Commit remaining songs
    if buffer:
        await _flush_buffer(db, buffer)
        total_added += len(buffer)

    logger.info("Refresh complete. Added %d new songs.", total_added)
    return total_added
