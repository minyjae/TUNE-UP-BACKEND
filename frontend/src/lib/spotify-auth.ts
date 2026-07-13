const CLIENT_ID = process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID ?? "";
const SCOPES = "playlist-modify-public playlist-modify-private user-read-private user-read-email";

function generateRandom(length: number): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(length)))
    .map((b) => chars[b % chars.length])
    .join("");
}

async function sha256(plain: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(plain));
}

function base64UrlEncode(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function redirectToSpotifyLogin(): Promise<void> {
  const verifier = generateRandom(64);
  const challenge = base64UrlEncode(await sha256(verifier));

  sessionStorage.setItem("spotify_verifier", verifier);

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: `${window.location.origin}/callback`,
    scope: SCOPES,
    code_challenge_method: "S256",
    code_challenge: challenge,
    show_dialog: "true",
  });

  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

export async function exchangeCodeForToken(code: string): Promise<string> {
  const verifier = sessionStorage.getItem("spotify_verifier");
  if (!verifier) throw new Error("Missing code verifier");

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: "authorization_code",
      code,
      redirect_uri: `${window.location.origin}/callback`,
      code_verifier: verifier,
    }),
  });

  if (!res.ok) throw new Error("Failed to exchange Spotify code for token");
  const data = await res.json();
  sessionStorage.setItem("spotify_scope", data.scope ?? "");
  sessionStorage.removeItem("spotify_verifier");
  return data.access_token as string;
}

export function getStoredToken(): string | null {
  return sessionStorage.getItem("spotify_token");
}

export function storeToken(token: string): void {
  sessionStorage.setItem("spotify_token", token);
}

export function clearToken(): void {
  sessionStorage.removeItem("spotify_token");
}
