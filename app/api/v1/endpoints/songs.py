"""
Songs endpoints
===============
GET    /songs/artists    — distinct artist names (filtered by genre)
GET    /songs/recommend  — song list (filter: BPM, genre, artists)
POST   /songs/uris       — resolve song IDs → Spotify URIs
POST   /songs/refresh    — fetch & add new songs from Deezer (keeps existing)
POST   /songs/reseed     — wipe all songs, fetch fresh from Deezer
DELETE /songs/cleanup    — delete fitness/workout compilation artists
"""

import logging
from typing import Annotated

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import delete, or_, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db
from app.db.seed import refresh_songs
from app.db.session import AsyncSessionLocal
from app.models.song import Song
from app.schemas.playlist import ResolveUrisRequest, ResolveUrisResult
from app.schemas.song import RecommendQuery, RecommendResponse, SongRead
from app.services.song_service import get_artists_by_genre, get_recommendations, get_songs_by_ids
from app.services.spotify_service import resolve_uris

router = APIRouter()
logger = logging.getLogger(__name__)

# ── Request / Response bodies ──────────────────────────────────────────────────

class ArtistsResponse(BaseModel):
    artists: list[str]


class RefreshRequest(BaseModel):
    max_per_search_term: int = 200


class RefreshStartedResponse(BaseModel):
    message: str


class CleanupResponse(BaseModel):
    deleted: int
    message: str


# Keywords that identify fitness/workout compilation artists to exclude
_FITNESS_KEYWORDS = [
    "workout", "fitness", "sport", "running", "cardio", "training",
    "exercise", "gym", "aerobic", "hiit", "bootcamp", "crossfit",
    "power music", "motivation", "hits 20", "dance hits", "pump up",
]

# ── Background task ────────────────────────────────────────────────────────────

_refresh_running = False


async def _run_refresh_in_background(max_per_search_term: int) -> None:
    global _refresh_running
    _refresh_running = True
    try:
        async with AsyncSessionLocal() as db:
            added = await refresh_songs(db, max_per_search_term=max_per_search_term)
            logger.info("Background refresh complete: added %d songs", added)
    except Exception as e:
        logger.error("Background refresh failed: %s", e)
    finally:
        _refresh_running = False

# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.get("/artists", response_model=ArtistsResponse)
async def list_artists(
    genre: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> ArtistsResponse:
    artists = await get_artists_by_genre(db, genre)
    return ArtistsResponse(artists=artists)


@router.get("/recommend", response_model=RecommendResponse)
async def recommend_songs(
    query: Annotated[RecommendQuery, Depends()],
    db: AsyncSession = Depends(get_db),
) -> RecommendResponse:
    """Return songs matching BPM range, genre, and optionally specific artists.
    Artists passed as comma-separated string: ?artists=BTS,BLACKPINK
    """
    artist_list = (
        [a.strip() for a in query.artists.split(",") if a.strip()]
        if query.artists else None
    )
    songs, total = await get_recommendations(
        db=db,
        bpm_min=query.bpm_min,
        bpm_max=query.bpm_max,
        genre=query.genre,
        limit=query.limit,
        artists=artist_list,
    )
    return RecommendResponse(total=total, songs=[SongRead.model_validate(s) for s in songs])


@router.post("/uris", response_model=ResolveUrisResult)
async def resolve_spotify_uris(
    body: ResolveUrisRequest,
    authorization: Annotated[str, Header(description="Bearer {spotify_access_token}")],
    db: AsyncSession = Depends(get_db),
) -> ResolveUrisResult:
    """Resolve internal song IDs to Spotify track URIs."""
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Spotify token")

    songs = await get_songs_by_ids(db, body.song_ids)
    if not songs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No songs found for given IDs")

    try:
        result = await resolve_uris(token=token, songs=songs)
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))
    except httpx.HTTPStatusError as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Spotify error {e.response.status_code}: {e.response.text}",
        )
    return ResolveUrisResult(**result)


@router.post("/refresh", response_model=RefreshStartedResponse)
async def refresh_song_library(
    background_tasks: BackgroundTasks,
    body: RefreshRequest = RefreshRequest(),
) -> RefreshStartedResponse:
    """Add new songs from Deezer in the background (returns immediately)."""
    if _refresh_running:
        return RefreshStartedResponse(message="Refresh กำลังทำงานอยู่แล้ว ดู log ใน terminal")
    background_tasks.add_task(_run_refresh_in_background, body.max_per_search_term)
    return RefreshStartedResponse(message=f"เริ่ม refresh แล้ว (max {body.max_per_search_term} เพลง/ศิลปิน) ดู log ใน terminal")


@router.post("/reseed", response_model=RefreshStartedResponse)
async def reseed_song_library(
    background_tasks: BackgroundTasks,
    body: RefreshRequest = RefreshRequest(),
    db: AsyncSession = Depends(get_db),
) -> RefreshStartedResponse:
    """Wipe all songs then fetch fresh from Deezer in the background (returns immediately)."""
    if _refresh_running:
        return RefreshStartedResponse(message="Refresh กำลังทำงานอยู่แล้ว ดู log ใน terminal")
    await db.execute(text("TRUNCATE songs RESTART IDENTITY"))
    await db.commit()
    background_tasks.add_task(_run_refresh_in_background, body.max_per_search_term)
    return RefreshStartedResponse(message=f"Truncate เสร็จแล้ว กำลัง reseed ใน background (max {body.max_per_search_term} เพลง/ศิลปิน)")


@router.delete("/cleanup", response_model=CleanupResponse)
async def cleanup_fitness_songs(
    db: AsyncSession = Depends(get_db),
) -> CleanupResponse:
    """Delete songs whose artist name matches fitness/workout compilation patterns."""
    conditions = [Song.artist.ilike(f"%{kw}%") for kw in _FITNESS_KEYWORDS]
    stmt = delete(Song).where(or_(*conditions))
    result = await db.execute(stmt)
    await db.commit()
    deleted = result.rowcount
    return CleanupResponse(
        deleted=deleted,
        message=f"ลบ {deleted} เพลง fitness/workout compilation ออกแล้ว",
    )
