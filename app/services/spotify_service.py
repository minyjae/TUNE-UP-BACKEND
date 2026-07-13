"""
Spotify service — calls Spotify Web API on behalf of the user.

resolve_song_uris: searches Spotify for each song → returns track URIs.
The frontend then creates the playlist directly on Spotify using those URIs.

Note: POST /playlists/{id}/tracks was deprecated Feb 2026 → use /items.
"""

import logging

import httpx

from app.models.song import Song

logger = logging.getLogger(__name__)

SPOTIFY_BASE = "https://api.spotify.com/v1"


def _auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def get_current_user(client: httpx.AsyncClient, token: str) -> dict:
    """Return the authenticated user's Spotify profile (includes country)."""
    response = await client.get(f"{SPOTIFY_BASE}/me", headers=_auth_header(token))
    if response.status_code == 401:
        raise PermissionError("Spotify token expired or invalid")
    response.raise_for_status()
    user = response.json()
    logger.info("Spotify user: %s  country: %s", user.get("id"), user.get("country"))
    return user


async def search_track_uri(
    client: httpx.AsyncClient,
    title: str,
    artist: str,
    token: str,
    market: str | None = None,
) -> str | None:
    """Search Spotify for a track, return its URI or None if not found."""
    params: dict = {"q": f"track:{title} artist:{artist}", "type": "track", "limit": 1}
    if market is not None:
        params["market"] = market

    try:
        response = await client.get(
            f"{SPOTIFY_BASE}/search",
            params=params,
            headers=_auth_header(token),
        )
        if response.status_code == 401:
            raise PermissionError("Spotify token expired or invalid")
        response.raise_for_status()

        items = response.json().get("tracks", {}).get("items", [])
        if not items:
            return None

        uri = items[0]["uri"]
        return uri if uri.startswith("spotify:track:") else None

    except PermissionError:
        raise
    except Exception as error:
        logger.debug("Spotify search failed for %r by %r: %s", title, artist, error)
        return None


async def resolve_uris(token: str, songs: list[Song]) -> dict:
    """Search Spotify for each song and return their URIs.

    Returns {"uris": [...], "not_found": [...]}.
    """
    async with httpx.AsyncClient(timeout=15.0) as client:
        user = await get_current_user(client, token)
        market = user.get("country")

        found_uris: list[str] = []
        not_found: list[str] = []

        for song in songs:
            uri = await search_track_uri(client, song.title, song.artist, token, market=market)
            if uri is not None:
                found_uris.append(uri)
            else:
                not_found.append(f"{song.title} - {song.artist}")

        logger.info("Resolved %d/%d URIs (market=%s)", len(found_uris), len(songs), market)

    return {"uris": found_uris, "not_found": not_found}
