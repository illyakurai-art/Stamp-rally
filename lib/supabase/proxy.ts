import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasEnvVars } from "../utils";
import { setPendingScan } from "../pending-scan";

export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;
  request.headers.set("x-pathname", pathname);
  let supabaseResponse = NextResponse.next({ request });

  // Cache-control per risorse non-sensibili
  if (
    pathname === "/mappa.webp" ||
    pathname.startsWith("/mappa-") ||
    pathname === "/map-icon.svg" ||
    pathname === "/nfc-icon.svg" ||
    pathname === "/favicon.ico" ||
    pathname.startsWith("/_next/")
  ) {
    supabaseResponse.headers.set(
      "Cache-Control",
      "public, max-age=3600, s-maxage=86400, stale-while-revalidate=31536000"
    );
  }

  // Se le env vars non sono impostate, salta il proxy check
  if (!hasEnvVars) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;

  // --- Redirect utenti non autenticati verso sign-up ---
  if (
    !user &&
    pathname !== "/" &&
    !pathname.startsWith("/auth") &&
    !pathname.startsWith("/api") &&
    !pathname.startsWith("/admin/login") &&
    pathname !== "/privacy" &&
    pathname !== "/mappa"
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/sign-up";
    if (pathname === "/scan/go") {
      // Conserva la scansione: il timbro arriva dopo registrazione o login
      url.search = "?scan=1"; // mostra l'avviso "timbro in attesa"
      const response = NextResponse.redirect(url);
      setPendingScan(response, request.nextUrl.searchParams.get("token"));
      return response;
    }
    return NextResponse.redirect(url);
  }

  // --- Logica basata sul ruolo per utenti autenticati ---
  if (user) {
    // Legge il ruolo solo da app_metadata (iniettato dall'hook).
    // Mai da user_metadata: l'utente può modificarlo da solo.
    let role = user.app_metadata?.role ?? null;

    // Fallback: se il ruolo non è ancora presente nel JWT (es. vecchio login attivo),
    // interroghiamo il database solo se l'utente sta navigando una rotta protetta.
    if (!role && (
      pathname.startsWith("/admin") ||
      pathname.startsWith("/protected") ||
      pathname === "/"
    )) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.sub)
        .maybeSingle();
      role = profile?.role ?? null;
    }

    // Definiamo i livelli di autorizzazione abilitati alla sezione admin
    const hasAdminAccess = role === "admin" || role === "staff";

    if (hasAdminAccess && pathname === "/") {
      const url = request.nextUrl.clone();
      url.pathname = "/admin";
      return NextResponse.redirect(url);
    }

    if (hasAdminAccess && pathname.startsWith("/admin/login")) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin";
      return NextResponse.redirect(url);
    }

    if (!hasAdminAccess && pathname.startsWith("/admin") && !pathname.startsWith("/admin/login")) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.searchParams.set("error", "unauthorized");
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
