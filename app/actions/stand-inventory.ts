"use server";

import { createClient } from "@/lib/supabase/server";

export interface StandInfo {
  artist_id: string;
  name: string;
  display_id: string;
  total: number;
  remaining: number;
  prize_image_url?: string | null;
}

export interface GatchaResult {
  artist_id: string;
  name: string;
  remaining: number;
  prize_image_url?: string | null;
}

export async function getAvailableStands(): Promise<StandInfo[]> {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "staff") return [];

  const { data, error } = await supabase.rpc("get_available_stands");
  if (error) {
    console.error("[getAvailableStands] rpc error:", error.message);
    return [];
  }

  const stands = (data as { artist_id: string; name: string; display_id: string; total: number; remaining: number }[]) ?? [];

  const { data: artists } = await supabase
    .from("artists")
    .select("display_id, prize_image_url")
    .in("display_id", stands.map((s) => s.artist_id));

  const imageMap = new Map(
    (artists ?? []).map((a) => [a.display_id, a.prize_image_url])
  );

  return stands.map((s) => ({
    ...s,
    prize_image_url: imageMap.get(s.artist_id) ?? null,
  }));
}

// Estrae le card dagli stand con più scorte, a caso a parità. Le extra appena
// scelte non sono ancora scalate dal database, quindi si tolgono qui dal conteggio.
export async function drawGatchaPrizes(
  count: number,
  extraIds: string[] = []
): Promise<GatchaResult[]> {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "staff") return [];

  const { data, error } = await supabase.rpc("get_available_stands");
  if (error) throw new Error(error.message);

  const rpcResults = ((data as { artist_id: string; name: string; remaining: number }[]) ?? [])
    .map(({ artist_id, name, remaining }) => ({
      artist_id,
      name,
      remaining: remaining - extraIds.filter((id) => id === artist_id).length,
      order: Math.random(),
    }))
    .filter((s) => s.remaining > 0)
    .sort((a, b) => b.remaining - a.remaining || a.order - b.order)
    .slice(0, count)
    .map(({ artist_id, name, remaining }) => ({ artist_id, name, remaining }));

  // Fetch prize images for each artist
  const artistIds = rpcResults.map((r) => r.artist_id);
  const { data: artists } = await supabase
    .from("artists")
    .select("display_id, prize_image_url")
    .in("display_id", artistIds);

  const imageMap = new Map(
    (artists ?? []).map((a) => [a.display_id, a.prize_image_url])
  );

  const results: GatchaResult[] = rpcResults.map((r) => ({
    ...r,
    prize_image_url: imageMap.get(r.artist_id) ?? null,
  }));

  // Randomizza l'ordine di visualizzazione
  const shuffled = [...results].sort(() => Math.random() - 0.5);
  return shuffled;
}
