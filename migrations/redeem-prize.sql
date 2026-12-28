-- =====================================================
-- Riscatto premio in un'unica funzione (tutto o niente)
-- Esegui su Supabase SQL Editor DOPO security-hardening.sql e PRIMA del deploy.
-- Non cancella nulla: aggiunge solo la funzione redeem_prize. Si può rieseguire.
-- L'app già online continua a funzionare con le funzioni precedenti.
-- =====================================================

BEGIN;

-- Le fasce sul database devono essere quelle usate dall'app (TIERS in
-- components/admin-user-modal.tsx). Se non combaciano, si ferma senza modifiche.
DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(t.stamps::text, ', ' ORDER BY t.stamps) INTO v_missing
  FROM (VALUES
    (5, 1, 0, false), (10, 2, 1, false), (15, 4, 2, false), (20, 6, 3, false),
    (25, 8, 4, false), (30, 12, 6, false), (35, 16, 8, false), (40, 20, 10, false),
    (45, 24, 12, false), (50, NULL, NULL, true)
  ) AS t(stamps, gacha, extra, is_full)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.prizes p
    WHERE p.tier_threshold = t.stamps
      AND p.is_full_collection = t.is_full
      AND (t.is_full OR (p.gacha_included = t.gacha AND p.extra_choice = t.extra))
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Fasce premio diverse tra app e database: %', v_missing;
  END IF;
END;
$$;

-- p_tier_threshold: la fascia mostrata allo staff, per cui sono state estratte le card
-- p_cards: [{"artist_id": "A0001", "source": "extra" | "gatcha"}, ...]
CREATE OR REPLACE FUNCTION public.redeem_prize(
  p_user_id uuid,
  p_tier_threshold int,
  p_cards jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Valgono un timbro solo: stessa coppia di lib/secret-pairs.ts
  c_pair constant text[] := ARRAY['kaimy', 'kiyo'];
  v_nickname text;
  v_stamp_user text;
  v_tier prizes%ROWTYPE;
  v_stamp record;
  v_pair_ids text[];
  v_has_pair boolean;
  v_remove text[] := '{}';
  v_count int := 0;
  v_updated int;
  v_remaining int;
  v_redeem_id uuid;
  v_card record;
  v_payload jsonb;
BEGIN
  PERFORM assert_staff();

  SELECT nickname, coalesce(display_id, id::text)
  INTO v_nickname, v_stamp_user
  FROM profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utente non trovato';
  END IF;

  -- Un riscatto alla volta per utente (stesso lock di insert_redeem)
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM redeems
    WHERE user_id = p_user_id AND created_at > now() - interval '5 seconds'
  ) THEN
    RAISE EXCEPTION 'Riscatto già registrato per questo utente pochi secondi fa';
  END IF;

  SELECT * INTO v_tier FROM prizes WHERE tier_threshold = p_tier_threshold;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fascia premio non valida';
  END IF;

  -- Primo timbro attivo di ciascun membro della coppia
  SELECT array_agg(x.stamp_id) INTO v_pair_ids
  FROM (
    SELECT DISTINCT ON (lower(a.name)) s.id::text AS stamp_id
    FROM stamps s JOIN artists a ON a.display_id = s.artist_id
    WHERE s.user_id = v_stamp_user AND s.redeemed = false AND lower(a.name) = ANY (c_pair)
    ORDER BY lower(a.name), s.stamped_at, s.id
  ) x;
  v_has_pair := coalesce(cardinality(v_pair_ids), 0) = cardinality(c_pair);

  -- Timbri da usare, dal più vecchio. La coppia si usa insieme e conta uno.
  FOR v_stamp IN
    SELECT s.id::text AS id FROM stamps s
    WHERE s.user_id = v_stamp_user AND s.redeemed = false
    ORDER BY s.stamped_at, s.id
    FOR UPDATE
  LOOP
    CONTINUE WHEN v_count >= p_tier_threshold OR v_stamp.id = ANY (v_remove);
    IF v_has_pair AND v_stamp.id = ANY (v_pair_ids) THEN
      v_remove := v_remove || v_pair_ids;
    ELSE
      v_remove := array_append(v_remove, v_stamp.id);
    END IF;
    v_count := v_count + 1;
  END LOOP;

  IF v_count < p_tier_threshold THEN
    RAISE EXCEPTION 'Timbri insufficienti: ne servono %, disponibili %', p_tier_threshold, v_count;
  END IF;

  UPDATE stamps SET redeemed = true WHERE id::text = ANY (v_remove) AND redeemed = false;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> cardinality(v_remove) THEN
    RAISE EXCEPTION 'I timbri sono cambiati durante il riscatto, riprova';
  END IF;

  INSERT INTO redeems (user_id, tier_threshold, stamps_removed_count, confirmed_by)
  VALUES (p_user_id, p_tier_threshold, v_count, auth.uid())
  RETURNING id INTO v_redeem_id;

  -- Inventario: un riscatto alla volta, così due staff non prendono l'ultima card
  PERFORM pg_advisory_xact_lock(hashtextextended('stand_inventory', 0));
  IF v_tier.is_full_collection THEN
    UPDATE stand_inventory SET remaining = remaining - 1, updated_at = now() WHERE remaining > 0;
  ELSE
    FOR v_card IN
      SELECT c.artist_id, count(*)::int AS n
      FROM jsonb_to_recordset(coalesce(p_cards, '[]'::jsonb)) AS c(artist_id text, source text)
      GROUP BY c.artist_id
      ORDER BY c.artist_id
    LOOP
      UPDATE stand_inventory
      SET remaining = remaining - v_card.n, updated_at = now()
      WHERE artist_id = v_card.artist_id AND remaining >= v_card.n;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Card esaurita: %. Nessun timbro è stato usato, ripeti la selezione',
          coalesce((SELECT name FROM artists WHERE display_id = v_card.artist_id), v_card.artist_id, '?');
      END IF;
    END LOOP;

    INSERT INTO redeem_cards (redeem_id, artist_id, source)
    SELECT v_redeem_id, c.artist_id, c.source
    FROM jsonb_to_recordset(coalesce(p_cards, '[]'::jsonb)) AS c(artist_id text, source text);
  END IF;

  -- Rimanenti: stesso conteggio mostrato nell'app (coppia completa = 1)
  SELECT count(*)::int
    - (CASE WHEN count(DISTINCT lower(a.name)) FILTER (WHERE lower(a.name) = ANY (c_pair))
              = cardinality(c_pair) THEN 1 ELSE 0 END)
  INTO v_remaining
  FROM stamps s LEFT JOIN artists a ON a.display_id = s.artist_id
  WHERE s.user_id = v_stamp_user AND s.redeemed = false;

  v_payload := jsonb_build_object(
    'tier_threshold', v_tier.tier_threshold,
    'gacha_included', v_tier.gacha_included,
    'extra_choice', v_tier.extra_choice,
    'is_full_collection', v_tier.is_full_collection,
    'stamps_removed', v_count,
    'stamps_remaining', v_remaining
  );
  INSERT INTO notifications (user_id, type, payload) VALUES (p_user_id, 'redeem', v_payload);

  RETURN v_payload || jsonb_build_object('nickname', v_nickname);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.redeem_prize(uuid, int, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_prize(uuid, int, jsonb) TO authenticated;

COMMIT;

-- Verifica (sola lettura): deve restituire una riga
--   SELECT proname FROM pg_proc WHERE proname = 'redeem_prize';
