import type { NextResponse } from "next/server";

// Timbro scansionato senza essere loggati: il token resta qui finché l'utente
// non si registra o accede, poi /auth/continue lo riprende.
export const PENDING_SCAN_COOKIE = "pending_scan";
const MAX_AGE_SECONDS = 30 * 60;
const MAX_TOKEN_LENGTH = 200;

export function setPendingScan(response: NextResponse, token: string | null | undefined) {
  const value = token?.trim();
  if (!value || value.length > MAX_TOKEN_LENGTH) return;
  response.cookies.set(PENDING_SCAN_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}
