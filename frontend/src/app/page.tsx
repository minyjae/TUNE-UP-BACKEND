"use client";

import { useState, useEffect } from "react";
import { getArtists, getRecommendations, createPlaylist, Song, PlaylistResult } from "@/lib/api";
import { getStoredToken, redirectToSpotifyLogin, clearToken } from "@/lib/spotify-auth";

// ─── Constants ────────────────────────────────────────────────────────────────

const GENRES = [
  { label: "Pop",        value: "pop"        },
  { label: "K-Pop",     value: "kpop"       },
  { label: "Hip-Hop",   value: "hip-hop"    },
  { label: "EDM",       value: "edm"        },
  { label: "Rock",      value: "rock"       },
  { label: "Electronic",value: "electronic" },
];

const BPM_MIN_LIMIT = 40;
const BPM_MAX_LIMIT = 250;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, "0");
  return `${minutes}:${paddedSeconds}`;
}

function getGenreLabel(value: string): string {
  const found = GENRES.find((g) => g.value === value);
  return found ? found.label : value;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function HomePage() {

  // Search filter state
  const [bpmMin, setBpmMin]             = useState(117);
  const [bpmMax, setBpmMax]             = useState(137);
  const [ignoreBpm, setIgnoreBpm]       = useState(false);
  const [genre, setGenre]               = useState("pop");
  const [allArtists, setAllArtists]     = useState<string[]>([]);
  const [artistSearch, setArtistSearch] = useState("");
  const [selectedArtists, setSelectedArtists] = useState<Set<string>>(new Set());
  const [artistsLoading, setArtistsLoading]   = useState(false);

  // Song list state
  const [songs, setSongs]         = useState<Song[]>([]);
  const [selectedSongs, setSelectedSongs] = useState<Set<number>>(new Set());
  const [showPanel, setShowPanel] = useState(false);
  const [searching, setSearching] = useState(false);

  // Playlist creation state
  const [playlistName, setPlaylistName] = useState("My Workout Mix");
  const [spotifyToken, setSpotifyToken] = useState<string | null>(null);
  const [creating, setCreating]         = useState(false);
  const [createdPlaylist, setCreatedPlaylist] = useState<PlaylistResult | null>(null);
  const [error, setError]               = useState<string | null>(null);

  // ── Effects ──────────────────────────────────────────────────────────────

  // Load Spotify token from sessionStorage on mount
  useEffect(() => {
    setSpotifyToken(getStoredToken());
  }, []);

  // When genre changes: reload artist list and clear previous artist selection
  useEffect(() => {
    setArtistsLoading(true);
    setSelectedArtists(new Set());
    setArtistSearch("");

    getArtists(genre)
      .then((artists) => setAllArtists(artists))
      .catch(() => setAllArtists([]))
      .finally(() => setArtistsLoading(false));
  }, [genre]);

  // ── BPM helpers ───────────────────────────────────────────────────────────

  // Prevent min from going below the absolute limit or above max
  function decreaseBpmMin() {
    const newValue = Math.max(BPM_MIN_LIMIT, bpmMin - 1);
    setBpmMin(newValue);
  }
  function increaseBpmMin() {
    const newValue = Math.min(bpmMax - 1, bpmMin + 1);
    setBpmMin(newValue);
  }

  // Prevent max from going above the absolute limit or below min
  function decreaseBpmMax() {
    const newValue = Math.max(bpmMin + 1, bpmMax - 1);
    setBpmMax(newValue);
  }
  function increaseBpmMax() {
    const newValue = Math.min(BPM_MAX_LIMIT, bpmMax + 1);
    setBpmMax(newValue);
  }

  // ── Artist helpers ────────────────────────────────────────────────────────

  // Artists filtered by the search box input
  const visibleArtists = allArtists.filter((artist) =>
    artist.toLowerCase().includes(artistSearch.toLowerCase())
  );

  function toggleArtist(artist: string) {
    const next = new Set(selectedArtists);
    if (next.has(artist)) {
      next.delete(artist);
    } else {
      next.add(artist);
    }
    setSelectedArtists(next);
  }

  function toggleAllArtists() {
    const allCurrentlySelected = selectedArtists.size === allArtists.length;
    if (allCurrentlySelected) {
      setSelectedArtists(new Set());
    } else {
      setSelectedArtists(new Set(allArtists));
    }
  }

  // ── Song helpers ──────────────────────────────────────────────────────────

  function toggleSong(id: number) {
    const next = new Set(selectedSongs);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedSongs(next);
  }

  function toggleAllSongs() {
    const allCurrentlySelected = songs.every((song) => selectedSongs.has(song.id));
    if (allCurrentlySelected) {
      setSelectedSongs(new Set());
    } else {
      setSelectedSongs(new Set(songs.map((song) => song.id)));
    }
  }

  function closePanel() {
    setShowPanel(false);
    setSongs([]);
    setSelectedSongs(new Set());
    setCreatedPlaylist(null);
    setError(null);
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  async function handleSearch() {
    setSearching(true);
    setError(null);
    setSelectedSongs(new Set());
    setCreatedPlaylist(null);

    try {
      const artistFilter = selectedArtists.size > 0
        ? [...selectedArtists]
        : undefined;

      const data = await getRecommendations({
        bpm_min: ignoreBpm ? undefined : bpmMin,
        bpm_max: ignoreBpm ? undefined : bpmMax,
        genre,
        artists: artistFilter,
        limit: 50,
      });

      if (data.songs.length === 0) {
        const genreLabel = getGenreLabel(genre);
        const artistNote = selectedArtists.size > 0 ? " สำหรับศิลปินที่เลือก" : "";
        const bpmNote = ignoreBpm ? "" : ` ที่ BPM ${bpmMin}–${bpmMax}`;
        setError(`ไม่พบเพลงแนว ${genreLabel}${bpmNote}${artistNote}`);
        return;
      }

      setSongs(data.songs);
      setShowPanel(true);
    } catch {
      setError("ไม่สามารถเชื่อมต่อ backend ได้ ตรวจสอบว่า server กำลังทำงานอยู่");
    } finally {
      setSearching(false);
    }
  }

  async function handleCreatePlaylist() {
    if (!spotifyToken) return;

    if (selectedSongs.size === 0) {
      setError("กรุณาเลือกเพลงอย่างน้อย 1 เพลง");
      return;
    }

    setCreating(true);
    setError(null);

    try {
      const songIds = [...selectedSongs];
      const playlist = await createPlaylist(spotifyToken, playlistName, songIds);
      setCreatedPlaylist(playlist);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("สร้าง playlist ไม่สำเร็จ");
      }
    } finally {
      setCreating(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <main className="min-h-screen bg-[#877A6A]">

      {/* ── Navbar ── */}
      <div className="sticky top-0 z-50 flex w-full h-17 bg-[#47603F] px-8 items-center justify-between">
        <p className="text-white font-bold tracking-widest uppercase text-sm">Forest-FM</p>
        {spotifyToken ? (
          <button
            onClick={() => { clearToken(); setSpotifyToken(null); }}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/20 text-white text-sm font-medium hover:bg-white/30 transition-colors"
          >
            <SpotifyIcon /> Connected · Logout
          </button>
        ) : (
          <button
            onClick={redirectToSpotifyLogin}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#1DB954] text-white text-sm font-medium hover:bg-[#1aa34a] transition-colors"
          >
            <SpotifyIcon /> Login with Spotify
          </button>
        )}
      </div>

      {/* ── Hero ── */}
      <div className="flex flex-col items-center justify-center pt-8 lg:pt-16 gap-2 px-4">
        <p className="text-[#41341F] uppercase tracking-[0.2rem] font-bold text-xs">Playlist by Tempo</p>
        <p className="text-[#241D12] text-3xl lg:text-5xl font-bold text-center">หาเพลงที่เข้ากับจังหวะของคุณ</p>
        <p className="text-[#41341F] text-sm text-center">ตั้งค่า BPM กับแนวเพลง แล้วให้ป่าเสียงคัดเพลงที่จังหวะใกล้ที่สุดมาให้</p>
      </div>

      {/* ── Main content ── */}
      <div className="flex flex-col lg:flex-row gap-8 justify-center mt-8 pb-16 items-start px-4 lg:px-0">

        {/* ── Left card: Search filters ── */}
        <div className="rounded-2xl bg-gradient-to-b from-[#2F4A2B] to-[#243A20] p-8 flex flex-col gap-4 w-full lg:w-[390px]">

          <div className="flex flex-col gap-1">
            <p className="uppercase text-[#9FBF86] tracking-[0.05rem] text-xs">Playlist Finder</p>
            <p className="font-bold text-[#EEF0E6] tracking-[0.05rem] text-2xl">ตั้งค่าการค้นหา</p>
          </div>

          {/* BPM range */}
          <div className="flex items-center justify-between">
            <p className="text-[#C7D4BA] tracking-[0.05rem] text-sm">จังหวะ · BPM</p>
            <button
              onClick={() => setIgnoreBpm((prev) => !prev)}
              className={`text-xs px-2 py-1 rounded-lg transition-colors ${
                ignoreBpm
                  ? "bg-[#8BA377]/30 text-[#8BA377]"
                  : "bg-white/10 text-[#C7D4BA] hover:bg-white/20"
              }`}
            >
              {ignoreBpm ? "ไม่กรอง BPM ✓" : "ไม่กรอง BPM"}
            </button>
          </div>
          <div className={`flex items-center gap-2 transition-opacity ${ignoreBpm ? "opacity-30 pointer-events-none" : ""}`}>

            {/* Min BPM */}
            <div className="flex-1 flex flex-col items-center gap-1 px-2 py-3 rounded-2xl bg-black/20">
              <p className="text-[#8BA377] text-xs tracking-widest uppercase">Min</p>
              <div className="flex items-center gap-2">
                <button onClick={decreaseBpmMin} className="flex items-center justify-center bg-white/20 hover:bg-white/30 w-7 h-7 rounded-lg transition-colors shrink-0">
                  <span className="text-white text-lg leading-none">−</span>
                </button>
                <input
                  type="number"
                  value={bpmMin}
                  onChange={(e) => {
                    const raw = parseInt(e.target.value, 10);
                    if (!isNaN(raw)) {
                      setBpmMin(raw);
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.max(BPM_MIN_LIMIT, Math.min(bpmMax - 1, bpmMin));
                    setBpmMin(clamped);
                  }}
                  className="font-bold text-white text-3xl w-16 text-center bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button onClick={increaseBpmMin} className="flex items-center justify-center bg-white/20 hover:bg-white/30 w-7 h-7 rounded-lg transition-colors shrink-0">
                  <span className="text-white text-lg leading-none">+</span>
                </button>
              </div>
            </div>

            <span className="text-[#8BA377] text-sm shrink-0">—</span>

            {/* Max BPM */}
            <div className="flex-1 flex flex-col items-center gap-1 px-2 py-3 rounded-2xl bg-black/20">
              <p className="text-[#8BA377] text-xs tracking-widest uppercase">Max</p>
              <div className="flex items-center gap-2">
                <button onClick={decreaseBpmMax} className="flex items-center justify-center bg-white/20 hover:bg-white/30 w-7 h-7 rounded-lg transition-colors shrink-0">
                  <span className="text-white text-lg leading-none">−</span>
                </button>
                <input
                  type="number"
                  value={bpmMax}
                  onChange={(e) => {
                    const raw = parseInt(e.target.value, 10);
                    if (!isNaN(raw)) {
                      setBpmMax(raw);
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.max(bpmMin + 1, Math.min(BPM_MAX_LIMIT, bpmMax));
                    setBpmMax(clamped);
                  }}
                  className="font-bold text-white text-3xl w-16 text-center bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button onClick={increaseBpmMax} className="flex items-center justify-center bg-white/20 hover:bg-white/30 w-7 h-7 rounded-lg transition-colors shrink-0">
                  <span className="text-white text-lg leading-none">+</span>
                </button>
              </div>
            </div>
          </div>

          {/* Genre pills */}
          <p className="text-[#C7D4BA] tracking-[0.05rem] text-sm">แนวเพลง · Genre</p>
          <div className="flex flex-wrap gap-2">
            {GENRES.map((g) => {
              const isActive = genre === g.value;
              return (
                <button
                  key={g.value}
                  onClick={() => setGenre(g.value)}
                  className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#D29A4F] text-[#231D12]"
                      : "bg-white/10 text-[#C7D4BA] hover:bg-white/20"
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>

          {/* Artist filter header */}
          <div className="flex items-center justify-between">
            <p className="text-[#C7D4BA] tracking-[0.05rem] text-sm">ศิลปิน · Artist</p>
            {allArtists.length > 0 && (
              <button onClick={toggleAllArtists} className="text-[#D29A4F] hover:text-[#c08a40] text-xs transition-colors">
                {selectedArtists.size === allArtists.length ? "ยกเลิกทั้งหมด" : "เลือกทั้งหมด"}
              </button>
            )}
          </div>

          {/* Artist search input */}
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8BA377] text-sm">🔍</span>
            <input
              type="text"
              value={artistSearch}
              onChange={(e) => setArtistSearch(e.target.value)}
              placeholder="พิมพ์ค้นหาศิลปิน..."
              className="w-full bg-black/20 text-[#EEF0E6] text-sm rounded-xl pl-9 pr-4 py-2 outline-none placeholder-white/30"
            />
          </div>

          {/* Artist pills */}
          <div className="flex flex-wrap gap-1.5 max-h-45 overflow-y-auto pr-1">
            {artistsLoading && (
              <p className="text-[#8BA377] text-xs">กำลังโหลดศิลปิน...</p>
            )}

            {!artistsLoading && visibleArtists.length === 0 && artistSearch && (
              <p className="text-[#8BA377] text-xs">ไม่พบศิลปินที่ค้นหา</p>
            )}

            {!artistsLoading && visibleArtists.length === 0 && !artistSearch && (
              <p className="text-[#8BA377] text-xs">ไม่มีศิลปินใน genre นี้</p>
            )}

            {!artistsLoading && visibleArtists.map((artist) => {
              const isSelected = selectedArtists.has(artist);
              return (
                <button
                  key={artist}
                  onClick={() => toggleArtist(artist)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    isSelected
                      ? "bg-[#D29A4F] text-[#231D12]"
                      : "bg-white/10 text-[#C7D4BA] hover:bg-white/20"
                  }`}
                >
                  {artist}
                </button>
              );
            })}
          </div>

          {selectedArtists.size > 0 && (
            <p className="text-[#8BA377] text-xs">เลือกแล้ว {selectedArtists.size} ศิลปิน</p>
          )}

          {/* Search button */}
          <button
            onClick={handleSearch}
            disabled={searching}
            className="flex items-center justify-center h-12.25 bg-[#D29A4F] hover:bg-[#c08a40] disabled:opacity-60 rounded-2xl shadow-sm shadow-[#D29A4F]/50 transition-colors mt-2"
          >
            <p className="text-[#231D12] font-bold">
              {searching
                ? "กำลังค้นหา..."
                : selectedArtists.size > 0
                  ? `ค้นหาเพลง (${selectedArtists.size} ศิลปิน) →`
                  : "ค้นหาเพลงทั้งหมด →"
              }
            </p>
          </button>

          {error && <p className="text-red-400 text-xs">{error}</p>}
        </div>

        {/* ── Right card: Song list + Playlist creation ── */}
        {showPanel && (
          <div className="rounded-2xl w-full lg:w-115 bg-[#243A20] p-6 flex flex-col gap-4">

            {/* Panel header */}
            <div className="flex items-start justify-between">
              <div>
                <p className="font-bold text-[#EEF0E6] text-xl">เพลย์ลิสต์ของคุณ</p>
                <p className="text-[#8BA377] text-xs mt-1">
                  {getGenreLabel(genre)} · {bpmMin}–{bpmMax} BPM · {songs.length} เพลง
                  {selectedArtists.size > 0 && ` · ${selectedArtists.size} ศิลปิน`}
                </p>
              </div>
              <button onClick={closePanel} className="text-[#8BA377] hover:text-white transition-colors text-lg leading-none">
                ✕
              </button>
            </div>

            {/* Select all songs checkbox */}
            <div className="flex items-center gap-2">
              <button
                onClick={toggleAllSongs}
                className="flex items-center justify-center w-5 h-5 rounded border-2 border-white/40 bg-white/10 hover:bg-white/20 transition-colors shrink-0"
              >
                {songs.length > 0 && songs.every((s) => selectedSongs.has(s.id)) && (
                  <span className="text-white text-xs leading-none">✓</span>
                )}
              </button>
              <p className="text-[#C7D4BA] text-xs">เลือกทั้งหมด ({songs.length} เพลง)</p>
            </div>

            {/* Song list */}
            <div className="flex flex-col gap-2 overflow-y-auto max-h-[360px] pr-1">
              {songs.map((song, index) => {
                const isSelected = selectedSongs.has(song.id);
                const displayNumber = String(index + 1).padStart(2, "0");

                return (
                  <div
                    key={song.id}
                    onClick={() => toggleSong(song.id)}
                    className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-colors ${
                      isSelected ? "bg-white/15" : "hover:bg-white/10"
                    }`}
                  >
                    <p className="text-[#8BA377] text-xs w-5 text-right shrink-0">{displayNumber}</p>

                    {song.cover_url ? (
                      <img src={song.cover_url} alt={song.title} className="w-9 h-9 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-white/20 shrink-0" />
                    )}

                    <div className="flex-1 min-w-0">
                      <p className="text-[#EEF0E6] text-sm font-medium truncate">{song.title}</p>
                      <p className="text-[#8BA377] text-xs truncate">{song.artist}</p>
                    </div>

                    <span className="text-xs bg-[#3D6B35] text-[#9FBF86] px-2 py-0.5 rounded-full shrink-0">
                      {song.bpm != null ? `${song.bpm} BPM` : "- BPM"}
                    </span>
                    <p className="text-[#8BA377] text-xs shrink-0">{formatDuration(song.duration_seconds)}</p>
                  </div>
                );
              })}
            </div>

            {/* Footer: playlist name + create button */}
            <div className="border-t border-white/10 pt-4 flex flex-col gap-2">
              <p className="text-[#8BA377] text-xs">{selectedSongs.size} เพลงที่เลือก</p>

              <input
                type="text"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                placeholder="ชื่อ Playlist"
                className="bg-black/20 text-[#EEF0E6] text-sm rounded-xl px-4 py-2 w-full outline-none placeholder-white/30"
              />

              {error && <p className="text-red-400 text-xs">{error}</p>}

              {/* Show open link after playlist is created */}
              {createdPlaylist && (
                <a
                  href={createdPlaylist.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center w-full py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1aa34a] text-white font-medium text-sm transition-colors"
                >
                  ✅ เปิดใน Spotify →
                </a>
              )}

              {/* Show create button if not yet created */}
              {!createdPlaylist && spotifyToken && (
                <button
                  onClick={handleCreatePlaylist}
                  disabled={creating || selectedSongs.size === 0}
                  className="w-full py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1aa34a] disabled:opacity-50 text-white font-medium text-sm transition-colors"
                >
                  {creating ? "กำลังสร้าง..." : `สร้างบน Spotify (${selectedSongs.size} เพลง)`}
                </button>
              )}

              {/* Show login prompt if not connected to Spotify */}
              {!createdPlaylist && !spotifyToken && (
                <p className="text-center text-[#8BA377] text-xs">Login Spotify เพื่อสร้าง Playlist</p>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function SpotifyIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  );
}
