"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { Trophy, Gift, Stamp, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

interface RedeemPayload {
  gacha_included: number;
  extra_choice: number;
  is_full_collection: boolean;
  stamps_removed: number;
  stamps_remaining: number;
}

interface StampPayload {
  artist_name: string | null;
}

export function RedeemNotification({ userId }: { userId: string }) {
  const { t } = useI18n();
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();

    // ── Canale 1: broadcast redeem da admin ──
    const redeemChannel = supabase
      .channel(`user-notify-${userId}`)
      .on(
        "broadcast",
        { event: "redeem" },
        ({ payload }: { payload: RedeemPayload }) => {
          const p = payload;
          const prizeText = p.is_full_collection
            ? t("full_collection")
            : `${p.gacha_included} Gacha${p.extra_choice > 0 ? ` + ${p.extra_choice} ${t("extra_choice")}` : ""}`;

          toast.custom((id) => (
            <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl border border-amber-500/30"
              style={{ fontFamily: "inherit" }}>
              {/* Header gradiente ambra/oro */}
              <div style={{ background: "linear-gradient(135deg, #f59e0b 0%, #f97316 50%, #eab308 100%)" }}
                className="px-4 pt-4 pb-3 relative">
                <button
                  onClick={() => toast.dismiss(id)}
                  className="absolute top-2 right-2 rounded-full bg-black/20 p-1 hover:bg-black/30 transition-colors"
                >
                  <X className="h-3 w-3 text-white" />
                </button>
                <div className="flex items-center gap-2 mb-1">
                  <Trophy className="h-5 w-5 text-white shrink-0" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" }} />
                  <span className="text-white font-black text-base tracking-wide"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.3)" }}>
                    {t("prize_redeemed")}
                  </span>
                </div>
                <p className="text-white font-extrabold text-xl leading-tight"
                  style={{ textShadow: "0 1px 4px rgba(0,0,0,0.3)" }}>
                  {prizeText}
                </p>
              </div>
              {/* Body scuro */}
              <div className="bg-zinc-900 px-4 pb-3 pt-2.5 flex flex-col gap-1.5">
                {p.extra_choice > 0 && !p.is_full_collection && (
                  <div className="flex items-center gap-1.5">
                    <Gift className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="text-xs text-emerald-400 font-semibold">{t("ask_staff_extra")}</span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-xs border-t border-zinc-700 pt-1.5">
                  <span className="text-zinc-400">{t("stamps_removed")}</span>
                  <strong className="text-rose-400">{p.stamps_removed}</strong>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-400">{t("remaining")}</span>
                  <strong className="text-emerald-400">{p.stamps_remaining}</strong>
                </div>
              </div>
            </div>
          ), { duration: 12000 });

          router.refresh();
          window.dispatchEvent(new CustomEvent("stampsUpdated"));
        }
      )
      .subscribe();

    // ── Timbro aggiunto ──
    const showStamp = (p: StampPayload) => {
          toast.custom((id) => (
            <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl border border-emerald-500/30"
              style={{ fontFamily: "inherit" }}>
              <div style={{ background: "linear-gradient(135deg, #10b981 0%, #0d9488 50%, #06b6d4 100%)" }}
                className="px-4 pt-4 pb-3 relative">
                <button
                  onClick={() => toast.dismiss(id)}
                  className="absolute top-2 right-2 rounded-full bg-black/20 p-1 hover:bg-black/30 transition-colors"
                >
                  <X className="h-3 w-3 text-white" />
                </button>
                <div className="flex items-center gap-2 mb-1">
                  <Stamp className="h-5 w-5 text-white shrink-0" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" }} />
                  <span className="text-white font-black text-base tracking-wide"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.3)" }}>
                    {t("stamp_added")}
                  </span>
                </div>
                {p.artist_name && (
                  <p className="text-white/90 text-sm font-semibold"
                    style={{ textShadow: "0 1px 2px rgba(0,0,0,0.3)" }}>
                    {t("stand_of")} <strong className="text-white">{p.artist_name}</strong>
                  </p>
                )}
              </div>
            </div>
          ), { duration: 5000 });

          window.dispatchEvent(new CustomEvent("stampsUpdated"));
    };

    // ── Obiettivo segreto sbloccato ──
    const showSecret = (payload: { label?: string } | null) => {
          const label = payload?.label ?? "K&K";

          toast.custom((id) => (
            <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl border border-yellow-400/50"
              style={{ fontFamily: "inherit" }}>
              {/* Header oro */}
              <div style={{ background: "linear-gradient(135deg, #a16207 0%, #facc15 50%, #f59e0b 100%)" }}
                className="px-4 pt-4 pb-3 relative">
                <button
                  onClick={() => toast.dismiss(id)}
                  className="absolute top-2 right-2 rounded-full bg-black/20 p-1 hover:bg-black/30 transition-colors"
                >
                  <X className="h-3 w-3 text-white" />
                </button>
                <div className="flex items-center gap-2 mb-1">
                  <Trophy className="h-5 w-5 text-white shrink-0" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" }} />
                  <span className="text-white font-black text-base tracking-wide"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.3)" }}>
                    {t("secret_objective_unlocked")}
                  </span>
                </div>
                <p className="text-yellow-950 font-extrabold text-2xl font-black tracking-tight leading-tight">
                  {label}
                </p>
              </div>
              {/* Body scuro */}
              <div className="bg-zinc-900 px-4 pb-3 pt-2.5">
                <p className="text-yellow-300 text-xs font-semibold">✨ {t("secret_kk_unlocked")}</p>
              </div>
            </div>
          ), { duration: 10000 });

          window.dispatchEvent(new CustomEvent("stampsUpdated"));
          window.dispatchEvent(new CustomEvent("kkUnlocked"));
    };

    // ── Card in esaurimento + annunci: lette all'avvio, al ritorno sulla
    //    pagina e quando il canale 2 segnala una nuova riga (niente polling) ──
    let lowStockShown = false;
    let announcementShown = false;
    const checkNotifications = async () => {
      // Low stock (scomparsa dopo 10s)
      if (!lowStockShown) {
        const { data } = await supabase
          .from("notifications")
          .select("id, payload")
          .eq("user_id", userId)
          .eq("type", "low_stock")
          .eq("read", false)
          .order("created_at", { ascending: false })
          .limit(1);
        if (data && data.length > 0) {
          lowStockShown = true;
          const p = data[0].payload as { message?: string };
          toast.custom((id) => (
            <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl border border-red-500/30"
              style={{ fontFamily: "inherit" }}>
              <div style={{ background: "linear-gradient(135deg, #dc2626 0%, #ea580c 50%, #f59e0b 100%)" }}
                className="px-4 pt-4 pb-3 relative">
                <button
                  onClick={() => toast.dismiss(id)}
                  className="absolute top-2 right-2 rounded-full bg-black/20 p-1 hover:bg-black/30 transition-colors"
                >
                  <X className="h-3 w-3 text-white" />
                </button>
                <div className="flex items-center gap-2 mb-1">
                  <Gift className="h-5 w-5 text-white shrink-0" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" }} />
                  <span className="text-white font-black text-base tracking-wide"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.3)" }}>
                    ⚠️ ATTENZIONE
                  </span>
                </div>
                <p className="text-white font-extrabold text-sm leading-tight"
                  style={{ textShadow: "0 1px 4px rgba(0,0,0,0.3)" }}>
                  {p.message}
                </p>
              </div>
              <div className="bg-zinc-900 px-4 pb-3 pt-2.5">
                <p className="text-zinc-500 text-[10px]">Affrettatevi a ritirare le vostre card!</p>
              </div>
            </div>
          ), { duration: 10000 });
          await supabase.from("notifications").update({ read: true }).eq("id", data[0].id);
        }
      }
      // Annunci fissi (nessuna auto-dismiss)
      if (!announcementShown) {
        const { data } = await supabase
          .from("notifications")
          .select("id, payload")
          .eq("user_id", userId)
          .eq("type", "announcement")
          .eq("read", false)
          .order("created_at", { ascending: false })
          .limit(1);
        if (data && data.length > 0) {
          announcementShown = true;
          const p = data[0].payload as { title?: string; message?: string };
          toast.custom((id) => (
            <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl border border-amber-500/40"
              style={{ fontFamily: "inherit" }}>
              <div style={{ background: "linear-gradient(135deg, #b45309 0%, #f59e0b 50%, #fbbf24 100%)" }}
                className="px-4 pt-4 pb-3 relative">
                <button
                  onClick={() => toast.dismiss(id)}
                  className="absolute top-2 right-2 rounded-full bg-black/20 p-1 hover:bg-black/30 transition-colors"
                >
                  <X className="h-3 w-3 text-white" />
                </button>
                <div className="flex items-center gap-2 mb-1">
                  <Trophy className="h-5 w-5 text-white shrink-0" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" }} />
                  <span className="text-white font-black text-base tracking-wide"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.3)" }}>
                    {p.title ?? "COMUNICAZIONE"}
                  </span>
                </div>
              </div>
              <div className="bg-zinc-900 px-4 pb-4 pt-3">
                <p className="text-amber-200 text-sm font-medium leading-relaxed">{p.message}</p>
              </div>
            </div>
          ), { duration: Infinity });
          await supabase.from("notifications").update({ read: true }).eq("id", data[0].id);
        }
      }
    };
    // Una lettura alla volta, altrimenti lo stesso avviso può comparire doppio
    let queue: Promise<void> = Promise.resolve();
    const queueCheck = () => {
      queue = queue.then(checkNotifications).catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") queueCheck();
    };
    document.addEventListener("visibilitychange", onVisible);

    // ── Canale 2: un solo canale per tutte le nuove notifiche dell'utente ──
    const notificationsChannel = supabase
      .channel(`notifications-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (event) => {
          const row = event.new as { type: string; payload: unknown };
          if (row.type === "stamp") showStamp(row.payload as StampPayload);
          else if (row.type === "kk_unlock") showSecret(row.payload as { label?: string } | null);
          else if (row.type === "low_stock" || row.type === "announcement") queueCheck();
        }
      )
      // A ogni (ri)connessione recupera ciò che è arrivato nel frattempo
      .subscribe((status) => {
        if (status === "SUBSCRIBED") queueCheck();
      });

    queueCheck();

    return () => {
      supabase.removeChannel(redeemChannel);
      supabase.removeChannel(notificationsChannel);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, router]);

  return null;
}
