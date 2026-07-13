"""
Deezer service — fetches songs and BPM data from the Deezer public API.

All genres use artist-name search to avoid fitness/workout compilations
that flood keyword-based results.

Rate limiting: 0.12s sleep between BPM lookups keeps requests stable.
"""

import asyncio
import logging

import httpx

logger = logging.getLogger(__name__)

DEEZER_BASE = "https://api.deezer.com"

GENRES = ["kpop", "pop", "hip-hop", "rock", "edm", "electronic"]

# All genres search by real artist names — keyword search returns workout compilations.
ARTIST_BASED_GENRES: dict[str, list[str]] = {
    "hip-hop": [
        "Drake", "Kendrick Lamar", "Travis Scott", "Cardi B", "Nicki Minaj",
        "Eminem", "Jay-Z", "Kanye West", "J. Cole", "21 Savage",
        "Lil Baby", "Future", "Metro Boomin", "A$AP Rocky", "Tyler the Creator",
        "Megan Thee Stallion", "Lil Uzi Vert", "Gunna", "Young Thug", "Roddy Ricch",
        "DaBaby", "Jack Harlow", "Polo G", "Lil Durk", "NBA YoungBoy",
        "Wiz Khalifa", "Big Sean", "Chance the Rapper", "Logic", "Mac Miller",
    ],
    "electronic": [
        "Daft Punk", "Deadmau5", "Aphex Twin", "Four Tet", "Bonobo",
        "Flume", "Kaytranada", "Disclosure", "Bicep", "Jamie xx",
        "Caribou", "Nicolas Jaar", "Jon Hopkins", "Moderat", "Röyksopp",
        "Tycho", "Odesza", "Com Truise", "Boards of Canada", "The Knife",
        "Arca", "Burial", "James Blake", "FKA twigs", "Sevdaliza",
        "Floating Points", "Fred Again", "Overmono", "Peggy Gou", "Mall Grab",
    ],
    "rock": [
        "Imagine Dragons", "Arctic Monkeys", "The Killers", "Red Hot Chili Peppers", "Foo Fighters",
        "Nirvana", "Linkin Park", "Green Day", "Twenty One Pilots", "Paramore",
        "Muse", "The Strokes", "Queens of the Stone Age", "Radiohead", "Pearl Jam",
        "Metallica", "AC/DC", "Guns N' Roses", "The White Stripes", "Jack White",
        "Coldplay", "U2", "Oasis", "The Beatles", "Led Zeppelin",
        "System of a Down", "Rage Against the Machine", "Audioslave", "Soundgarden", "Alice in Chains",
    ],
    "pop": [
        "Justin Bieber", "Ariana Grande", "Taylor Swift", "Dua Lipa", "The Weeknd",
        "Ed Sheeran", "Bruno Mars", "Olivia Rodrigo", "Sabrina Carpenter", "Billie Eilish",
        "Harry Styles", "Doja Cat", "Post Malone", "Selena Gomez", "Shawn Mendes",
        "Katy Perry", "Rihanna", "Lady Gaga", "Miley Cyrus", "Camila Cabello",
        "Charlie Puth", "Sia", "Adele", "Sam Smith", "Halsey",
        "Demi Lovato", "Meghan Trainor", "Zara Larsson", "Maroon 5", "OneRepublic",
    ],
    "edm": [
        "Calvin Harris", "David Guetta", "Martin Garrix", "Tiësto", "Armin van Buuren",
        "The Chainsmokers", "Marshmello", "Kygo", "Avicii", "Swedish House Mafia",
        "Skrillex", "Diplo", "Zedd", "Hardwell", "Afrojack",
        "Alesso", "Nicky Romero", "W&W", "Dimitri Vegas & Like Mike", "Don Diablo",
        "Oliver Heldens", "Sam Feldt", "Gryffin", "Illenium", "Rezz",
        "Excision", "Subtronics", "Virtual Riot", "NGHTMRE", "Seven Lions",
    ],
    "kpop": [
        "BTS", "BLACKPINK", "NewJeans", "Stray Kids", "TWICE", "SEVENTEEN", "IVE",
        "aespa", "ENHYPEN", "LE SSERAFIM", "TXT", "(G)I-DLE", "ITZY", "NCT DREAM", "IU",
        "NCT 127", "EXO", "Red Velvet", "GOT7", "Monsta X",
        "ATEEZ", "The Boyz", "Kep1er", "NMIXX", "Zerobaseone",
        "RIIZE", "BOYNEXTDOOR", "fromis_9", "STAYC", "Billlie",
        "Taeyeon", "PSY", "BIGBANG", "2NE1",
        "Mamamoo", "Oh My Girl", "Apink", "GFRIEND", "EVERGLOW",
    ],
}

# Artist names containing these keywords are fitness compilations — skip them.
FITNESS_COMPILATION_KEYWORDS = [
    "workout", "fitness", "sport", "running", "cardio", "training",
    "exercise", "gym", "aerobic", "hiit", "bootcamp", "crossfit",
    "power music", "motivation", "hits 20", "dance hits", "pump up",
]

DEEZER_PAGE_SIZE = 100
REQUEST_DELAY_SECONDS = 0.12


def is_fitness_compilation(artist_name: str) -> bool:
    artist_lower = artist_name.lower()
    for keyword in FITNESS_COMPILATION_KEYWORDS:
        if keyword in artist_lower:
            return True
    return False


async def get_track_with_bpm(client: httpx.AsyncClient, track_id: int) -> dict | None:
    """Fetch full track details. BPM stored as None if Deezer doesn't have it.
    Returns None only for fitness compilation artists.
    """
    try:
        response = await client.get(f"{DEEZER_BASE}/track/{track_id}")
        response.raise_for_status()
        track = response.json()

        artist_name = track["artist"]["name"]
        if is_fitness_compilation(artist_name):
            logger.debug("Skipping fitness compilation artist: %r", artist_name)
            return None

        raw_bpm = track.get("bpm", 0)
        bpm = int(raw_bpm) if raw_bpm and raw_bpm > 0 else None

        return {
            "deezer_id":        track["id"],
            "title":            track["title"],
            "artist":           artist_name,
            "bpm":              bpm,
            "duration_seconds": track.get("duration", 0),
            "preview_url":      track.get("preview"),
            "cover_url":        track.get("album", {}).get("cover_medium"),
        }
    except Exception as error:
        logger.debug("Failed to get track %d: %s", track_id, error)
        return None


async def get_artist_id(client: httpx.AsyncClient, artist_name: str) -> int | None:
    try:
        response = await client.get(
            f"{DEEZER_BASE}/search/artist",
            params={"q": artist_name, "limit": 1},
        )
        response.raise_for_status()
        results = response.json().get("data", [])
        return results[0]["id"] if results else None
    except Exception as error:
        logger.warning("Deezer artist search failed (name=%r): %s", artist_name, error)
        return None


async def get_artist_top_tracks(
    client: httpx.AsyncClient,
    artist_id: int,
    limit: int = 50,
) -> list[dict]:
    try:
        response = await client.get(
            f"{DEEZER_BASE}/artist/{artist_id}/top",
            params={"limit": limit},
        )
        response.raise_for_status()
        return response.json().get("data", [])
    except Exception as error:
        logger.warning("Deezer top tracks failed (artist_id=%d): %s", artist_id, error)
        return []


async def fetch_songs_by_artist(
    client: httpx.AsyncClient,
    genre: str,
    artist_names: list[str],
    max_per_artist: int,
    seen_ids: set[int],
):
    """Yield songs by fetching each artist's top tracks from Deezer."""
    total_artists = len(artist_names)

    for index, artist_name in enumerate(artist_names, start=1):
        logger.info("[%d/%d] กำลังดึงเพลงของ %r ...", index, total_artists, artist_name)

        artist_id = await get_artist_id(client, artist_name)
        if not artist_id:
            logger.warning("[%d/%d] ไม่พบศิลปิน %r บน Deezer", index, total_artists, artist_name)
            continue

        fetch_limit = max(max_per_artist, 50)
        top_tracks = await get_artist_top_tracks(client, artist_id, limit=fetch_limit)
        songs_found_for_artist = 0

        for track in top_tracks:
            if songs_found_for_artist >= max_per_artist:
                break

            track_id = track.get("id")
            if not track_id or track_id in seen_ids:
                continue

            await asyncio.sleep(REQUEST_DELAY_SECONDS)
            song = await get_track_with_bpm(client, track_id)

            if song is not None:
                song["genre"] = genre
                seen_ids.add(track_id)
                songs_found_for_artist += 1
                yield song

        logger.info("[%d/%d] %r → เพิ่มได้ %d เพลง", index, total_artists, artist_name, songs_found_for_artist)


async def fetch_songs_for_genres(
    genres: list[str] = GENRES,
    max_per_search_term: int = 200,
    existing_ids: set[int] | None = None,
):
    """Yield song dicts one at a time across all genres.
    Caller decides when to commit (e.g. every 15s).
    """
    seen_ids = set(existing_ids) if existing_ids is not None else set()

    async with httpx.AsyncClient(timeout=15.0) as client:
        for genre in genres:
            artist_list = ARTIST_BASED_GENRES.get(genre, [])
            if not artist_list:
                logger.warning("No artist list defined for genre %r — skipping", genre)
                continue

            async for song in fetch_songs_by_artist(
                client, genre, artist_list, max_per_search_term, seen_ids
            ):
                yield song

    logger.info("Deezer fetch complete")
