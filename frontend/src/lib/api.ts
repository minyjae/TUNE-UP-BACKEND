const API = process.env.NEXT_PUBLIC_API_URL ?? "";

export interface Song {
  id: number;
  deezer_id: number;
  title: string;
  artist: string;
  bpm: number | null;
  genre: string;
  duration_seconds: number;
  preview_url: string | null;
  cover_url: string | null;
}

export interface RecommendResponse {
  total: number;
  songs: Song[];
}

export interface PlaylistResult {
  playlist_id: string;
  name: string;
  url: string;
  total_tracks: number;
  not_found: string[];
}

export async function getArtists(genre?: string): Promise<string[]> {
  const query = new URLSearchParams();
  if (genre) query.set("genre", genre);
  const res = await fetch(`${API}/api/v1/songs/artists?${query}`);
  if (!res.ok) throw new Error(`Failed to fetch artists: ${res.status}`);
  const data = await res.json();
  return data.artists as string[];
}

export async function getRecommendations(params: {
  bpm_min?: number;
  bpm_max?: number;
  genre?: string;
  artists?: string[];
  limit?: number;
}): Promise<RecommendResponse> {
  const query = new URLSearchParams();
  if (params.bpm_min != null) query.set("bpm_min", String(params.bpm_min));
  if (params.bpm_max != null) query.set("bpm_max", String(params.bpm_max));
  if (params.genre) query.set("genre", params.genre);
  if (params.artists && params.artists.length > 0) query.set("artists", params.artists.join(","));
  if (params.limit != null) query.set("limit", String(params.limit));

  const res = await fetch(`${API}/api/v1/songs/recommend?${query}`);
  if (!res.ok) throw new Error(`Failed to fetch songs: ${res.status}`);
  return res.json();
}

const SPOTIFY_API = "https://api.spotify.com/v1";

export async function createPlaylist(
  spotifyToken: string,
  name: string,
  songIds: number[]
): Promise<PlaylistResult> {
  // 1. Resolve Spotify URIs via our backend
  const uriRes = await fetch(`${API}/api/v1/songs/uris`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${spotifyToken}`,
    },
    body: JSON.stringify({ song_ids: songIds }),
  });
  if (!uriRes.ok) {
    const err = await uriRes.json().catch(() => ({}));
    throw new Error(err.detail ?? `Failed to resolve URIs: ${uriRes.status}`);
  }
  const { uris, not_found }: { uris: string[]; not_found: string[] } = await uriRes.json();

  // 2. Create playlist directly on Spotify (frontend → Spotify, no backend proxy)
  const headers = {
    Authorization: `Bearer ${spotifyToken}`,
    "Content-Type": "application/json",
  };

  const plRes = await fetch(`${SPOTIFY_API}/me/playlists`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name, public: false, description: "Created by TUNE-UP" }),
  });
  if (!plRes.ok) {
    const err = await plRes.json().catch(() => ({}));
    throw new Error(err.error?.message ?? `Failed to create playlist: ${plRes.status}`);
  }
  const { id: playlist_id, external_urls } = await plRes.json();

  // Small delay to ensure playlist propagates across Spotify's servers
  await new Promise((r) => setTimeout(r, 800));

  // 3. Add tracks in batches of 100 (Spotify's limit per request)
  if (uris.length > 0) {
    for (let i = 0; i < uris.length; i += 100) {
      const batch = uris.slice(i, i + 100);
      const addRes = await fetch(`${SPOTIFY_API}/playlists/${playlist_id}/items`, {
        method: "POST",
        headers,
        body: JSON.stringify({ uris: batch }),
      });
      if (!addRes.ok) {
        const raw = await addRes.text().catch(() => "");
        const err = JSON.parse(raw || "{}");
        throw new Error(
          `${err.error?.message ?? "Failed to add items"} (${addRes.status})${err.error?.reason ? " — " + err.error.reason : ""}`,
        );
      }
    }
  }

  return {
    playlist_id,
    name,
    url: external_urls.spotify,
    total_tracks: uris.length,
    not_found,
  };
}
