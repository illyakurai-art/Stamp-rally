-- =====================================================
-- Security hardening
-- Esegui su Supabase SQL Editor (idempotente, tutto in una transazione:
-- se un passo fallisce non cambia nulla).
--
-- PRIMA di eseguirla, salva le definizioni attuali delle funzioni:
--   SELECT pg_get_functiondef(p.oid) FROM pg_proc p
--   JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname = 'public' AND p.prokind = 'f';
-- =====================================================

BEGIN;

-- 1. PROFILES: un utente poteva fare UPDATE del proprio role a 'staff'.
--    Dal client restano scrivibili solo id e nickname (servono all'upsert della
--    dashboard); la RLS continua a limitarli alla propria riga.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.profiles FROM anon, authenticated;
GRANT INSERT (id, nickname), UPDATE (id, nickname) ON public.profiles TO authenticated;

-- 2. STAMPS: un utente poteva inserirsi i timbri senza passare da add_stamp
--    (niente token, niente cooldown, niente blocco rally).
DROP POLICY IF EXISTS "Users can insert own stamps" ON public.stamps;

-- 3. Controllo ruolo unico per le funzioni riservate allo staff
CREATE OR REPLACE FUNCTION public.assert_staff()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('staff', 'admin')
  ) THEN
    RAISE EXCEPTION 'Permesso negato' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- 4. Funzioni SECURITY DEFINER che chiunque avesse un account poteva chiamare
CREATE OR REPLACE FUNCTION public.insert_redeem(
  p_user_id uuid,
  p_tier_threshold int,
  p_stamps_removed_count int,
  p_confirmed_by uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM assert_staff();

  -- Serializza i riscatti dello stesso utente, altrimenti il controllo
  -- dei 5 secondi può essere superato da due richieste contemporanee
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  IF EXISTS (
    SELECT 1 FROM redeems
    WHERE user_id = p_user_id
      AND created_at > now() - interval '5 seconds'
  ) THEN
    RAISE EXCEPTION 'Redeem già in corso per questo utente, attendere qualche secondo';
  END IF;

  -- confirmed_by è sempre chi chiama, non un valore scelto dal client
  INSERT INTO redeems (user_id, tier_threshold, stamps_removed_count, confirmed_by)
  VALUES (p_user_id, p_tier_threshold, p_stamps_removed_count, auth.uid());
END;
$$;

CREATE OR REPLACE FUNCTION public.decrement_all_inventory()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM assert_staff();
  UPDATE stand_inventory SET remaining = remaining - 1 WHERE remaining > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_stand_cards(p_artist_ids text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id text;
BEGIN
  PERFORM assert_staff();
  FOREACH v_id IN ARRAY coalesce(p_artist_ids, '{}') LOOP
    UPDATE stand_inventory
    SET remaining = LEAST(remaining + 1, total),
        updated_at = now()
    WHERE artist_id = v_id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_stand_cards(p_artist_ids text[], p_counts int[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  i int;
BEGIN
  PERFORM assert_staff();
  FOR i IN 1..coalesce(array_length(p_artist_ids, 1), 0) LOOP
    -- Un conteggio negativo aumenterebbe le scorte
    IF p_counts[i] IS NULL OR p_counts[i] < 1 THEN
      RAISE EXCEPTION 'Quantità non valida per stand %', p_artist_ids[i];
    END IF;

    UPDATE stand_inventory
    SET remaining = remaining - p_counts[i],
        updated_at = now()
    WHERE artist_id = p_artist_ids[i]
      AND remaining >= p_counts[i];

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Card non disponibili per stand %', p_artist_ids[i];
    END IF;
  END LOOP;
END;
$$;

-- Accettava l'id di un altro utente e restituiva un ID anche se non lo salvava
CREATE OR REPLACE FUNCTION public.fix_missing_display_id(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_display_id text;
BEGIN
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Permesso negato' USING ERRCODE = '42501';
  END IF;

  UPDATE profiles
  SET display_id = 'U' || lpad(nextval('public.user_id_seq')::text, 4, '0')
  WHERE id = p_user_id AND display_id IS NULL;

  SELECT display_id INTO v_display_id FROM profiles WHERE id = p_user_id;
  RETURN v_display_id;
END;
$$;

-- 5. Permessi di esecuzione. In Postgres ogni funzione nuova è eseguibile da
--    tutti (PUBLIC), quindi il solo GRANT ad authenticated non basta.
DO $$
DECLARE
  f text;
BEGIN
  -- Solo utenti loggati (il controllo staff è dentro la funzione)
  FOREACH f IN ARRAY ARRAY[
    'public.insert_redeem(uuid,int,int,uuid)',
    'public.decrement_all_inventory()',
    'public.restore_stand_cards(text[])',
    'public.redeem_stand_cards(text[],int[])',
    'public.fix_missing_display_id(uuid)'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;

  -- Nessun client: usate da pg_cron, da altre funzioni o non più usate dall'app.
  -- get_map_state e get_redeem_preview leggevano i timbri di qualsiasi utente.
  FOREACH f IN ARRAY ARRAY[
    'public.assert_staff()',
    'public.notify_low_stock()',
    'public.purge_old_notifications()',
    'public.get_map_state(uuid)',
    'public.get_redeem_preview(uuid)',
    'public.confirm_redeem(uuid)',
    'public.get_stamp_counts_by_users(text[])',
    'public.get_stamp_counts_by_artists(text[])'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    END IF;
  END LOOP;

  -- 6. Le view girano con i permessi del proprietario e ignorano la RLS
  FOREACH f IN ARRAY ARRAY[
    'public.stats_export',
    'public.redeem_stats_export',
    'public.stamp_history_by_stand'
  ] LOOP
    IF to_regclass(f) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', f);
    END IF;
  END LOOP;
END;
$$;

COMMIT;

-- =====================================================
-- Verifiche (sola lettura)
-- =====================================================
-- Chi è staff? Controlla che siano tutte persone che conosci:
--   SELECT display_id, nickname, role, created_at FROM profiles WHERE role <> 'visitor';
-- Policy attive:
--   SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public';
-- Tabelle senza RLS (deve essere vuoto):
--   SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity;
