"use server";

import { randomInt } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";

// Senza caratteri ambigui (0/O, 1/l/I): lo staff la detta a voce o la mostra
const PASSWORD_CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generatePassword(length = 12): string {
  return Array.from({ length }, () => PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)]).join("");
}

export async function resetUserPassword(
  targetUserId: string
): Promise<{ success: boolean; password?: string; error?: string }> {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Non autenticato" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "staff") {
    return { success: false, error: "Permesso negato" };
  }

  // Solo visitatori: uno staff non deve poter prendere l'account di un altro staff
  const { data: target } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", targetUserId)
    .maybeSingle();

  if (target?.role !== "visitor") {
    return { success: false, error: "Reset consentito solo per gli account visitatore" };
  }

  const password = generatePassword();

  const serviceSupabase = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { error } = await serviceSupabase.auth.admin.updateUserById(targetUserId, {
    password,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true, password };
}
