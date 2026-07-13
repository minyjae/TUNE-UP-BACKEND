"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { exchangeCodeForToken, storeToken } from "@/lib/spotify-auth";

export default function CallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState("Connecting to Spotify...");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const error = params.get("error");

    if (error) {
      setStatus("Spotify login was cancelled.");
      setTimeout(() => router.replace("/"), 2000);
      return;
    }

    if (!code) {
      setStatus("Invalid callback. Redirecting...");
      setTimeout(() => router.replace("/"), 2000);
      return;
    }

    exchangeCodeForToken(code)
      .then((token) => {
        storeToken(token);
        setStatus("Connected! Redirecting...");
        router.replace("/");
      })
      .catch(() => {
        setStatus("Failed to connect Spotify. Please try again.");
        setTimeout(() => router.replace("/"), 3000);
      });
  }, [router]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-[#1DB954] mx-auto flex items-center justify-center">
          <svg className="w-5 h-5 text-white animate-spin" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
        </div>
        <p className="text-gray-600 font-medium">{status}</p>
      </div>
    </main>
  );
}
