"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

export interface RedeemResult {
  success: boolean;
  error?: string;
  tier_threshold?: number;
  gacha_included?: number;
  extra_choice?: number;
  is_full_collection?: boolean;
  stamps_removed?: number;
  stamps_remaining?: number;
  nickname?: string;
}

export interface RedeemCard {
  artist_id: string;
  source: "extra" | "gatcha";
}

// Tutto il riscatto (timbri, registro, card, inventario, notifica) avviene nella
// funzione redeem_prize del database: o riesce per intero o non cambia nulla.
// Il controllo che chi chiama sia staff è dentro la funzione.
export async function adminRedeem(
  userId: string,
  tierThreshold: number,
  cards: RedeemCard[]
): Promise<RedeemResult> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("redeem_prize", {
    p_user_id: userId,
    p_tier_threshold: tierThreshold,
    p_cards: cards.map(({ artist_id, source }) => ({ artist_id, source })),
  });

  if (error) {
    console.error("[adminRedeem] redeem_prize error:", error.message);
    return { success: false, error: error.message };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/users");
  revalidatePath("/protected");

  return { success: true, ...(data as Omit<RedeemResult, "success" | "error">) };
}

export async function getUserStamps(userId: string) {
  const supabase = await createClient();

  // Verifica che chi chiama sia staff
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: callerProfile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (callerProfile?.role !== "staff") return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, nickname, display_id")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) return null;

  const { data: stamps } = await supabase
    .from("stamps")
    .select("id, stamped_at, artist_id")
    .eq("user_id", profile.display_id ?? profile.id)
    .eq("redeemed", false)
    .order("stamped_at", { ascending: true });

  // Risolvi i nomi degli artisti
  const artistIds = [...new Set((stamps ?? []).map((s) => s.artist_id))];
  const { data: artists } = artistIds.length > 0
    ? await supabase
        .from("artists")
        .select("id, display_id, name")
        .in("display_id", artistIds)
    : { data: [] };

  const artistMap = new Map<string, string>();
  for (const a of artists ?? []) {
    if (a.display_id) artistMap.set(a.display_id, a.name);
    if (a.id) artistMap.set(a.id, a.name);
  }

  return {
    nickname: profile.nickname,
    stamps: (stamps ?? []).map((s) => ({
      id: s.id,
      stamped_at: s.stamped_at,
      artist_name: artistMap.get(s.artist_id) ?? s.artist_id,
    })),
  };
}
