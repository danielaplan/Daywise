-- REVIEW ONLY. Never execute without separate authorization and verified development endpoint.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$
BEGIN
  IF current_user <> 'neondb_owner' OR current_database() <> 'neondb' OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolbypassrls) THEN
    RAISE EXCEPTION 'Unexpected migration role or database';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid IN ('public.start_focus_session(integer)'::regprocedure,'public.complete_focus_session(uuid,bigint)'::regprocedure,'public.cancel_focus_session(uuid,bigint)'::regprocedure) AND proowner <> current_user::regrole) THEN
    RAISE EXCEPTION 'Unexpected function ownership';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.focus_sessions'::regclass AND relowner=current_user::regrole AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected table ownership or RLS';
  END IF;
END $$;
LOCK TABLE public.focus_sessions IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.focus_sessions WHERE target_minutes NOT BETWEEN 1 AND 120 OR target_ends_at IS DISTINCT FROM started_at + pg_catalog.make_interval(mins => target_minutes) OR status = 'running') THEN
    RAISE EXCEPTION 'Preflight failed: inconsistent duration or running session';
  END IF;
END $$;
-- Exact snapshot of all original fields; temporary and transaction-local.
CREATE TEMP TABLE focus_before ON COMMIT DROP AS SELECT * FROM public.focus_sessions;
ALTER TABLE public.focus_sessions ADD COLUMN target_seconds integer;
UPDATE public.focus_sessions SET target_seconds = target_minutes * 60;
ALTER TABLE public.focus_sessions
  ALTER COLUMN target_seconds SET NOT NULL,
  ADD CONSTRAINT focus_seconds_range CHECK (target_seconds BETWEEN 1 AND 7200),
  ADD CONSTRAINT focus_seconds_legacy_consistency CHECK (target_minutes = (target_seconds + 59) / 60),
  ADD CONSTRAINT focus_seconds_timestamp_consistency CHECK (target_ends_at = started_at + pg_catalog.make_interval(secs => target_seconds));
CREATE FUNCTION public.start_focus_session_seconds(p_target_seconds integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_owner uuid;
  v_id uuid;
  v_started timestamptz;
BEGIN
  v_owner := auth.user_id()::uuid;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_target_seconds IS NULL OR p_target_seconds NOT BETWEEN 1 AND 7200 THEN
    RAISE EXCEPTION 'Invalid focus duration' USING ERRCODE = '22023';
  END IF;
  v_started := pg_catalog.clock_timestamp();
  INSERT INTO public.focus_sessions (owner_id, target_minutes, target_seconds, status, started_at, target_ends_at)
  VALUES (v_owner, (p_target_seconds + 59) / 60, p_target_seconds, 'running', v_started,
    v_started + pg_catalog.make_interval(secs => p_target_seconds)) RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'A focus session is already running' USING ERRCODE = 'P0001';
END;
$$;
-- Gate precision API: no client execution until separately approved integration.
REVOKE ALL ON FUNCTION public.start_focus_session_seconds(integer) FROM PUBLIC, anonymous, authenticated;
CREATE OR REPLACE FUNCTION public.start_focus_session(p_target_minutes integer DEFAULT 25)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF auth.user_id() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_target_minutes IS NULL OR p_target_minutes NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Invalid focus duration' USING ERRCODE = '22023';
  END IF;
  RETURN public.start_focus_session_seconds(p_target_minutes * 60);
END;
$$;
REVOKE ALL ON FUNCTION public.start_focus_session(integer) FROM PUBLIC, anonymous, authenticated;
GRANT EXECUTE ON FUNCTION public.start_focus_session(integer) TO authenticated;
-- Verify effective grants before commit; fail closed if inherited grants exist.
DO $$
BEGIN
  IF pg_catalog.has_function_privilege('authenticated','public.start_focus_session_seconds(integer)','EXECUTE') OR pg_catalog.has_function_privilege('anonymous','public.start_focus_session_seconds(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Precision API gate failed';
  END IF;
END $$;
DO $$
BEGIN
  IF EXISTS (
    (SELECT to_jsonb(b) FROM pg_temp.focus_before b EXCEPT ALL SELECT to_jsonb(a)-'target_seconds' FROM public.focus_sessions a)
    UNION ALL
    (SELECT to_jsonb(a)-'target_seconds' FROM public.focus_sessions a EXCEPT ALL SELECT to_jsonb(b) FROM pg_temp.focus_before b)
  ) THEN RAISE EXCEPTION 'Original record preservation failed'; END IF;
  IF EXISTS (SELECT 1 FROM public.focus_sessions WHERE target_seconds IS DISTINCT FROM target_minutes*60) THEN
    RAISE EXCEPTION 'Backfill mismatch';
  END IF;
  IF pg_catalog.has_table_privilege('anonymous','public.focus_sessions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') OR pg_catalog.has_table_privilege('authenticated','public.focus_sessions','INSERT,UPDATE,DELETE,TRUNCATE') OR NOT pg_catalog.has_table_privilege('authenticated','public.focus_sessions','SELECT') THEN
    RAISE EXCEPTION 'Unexpected effective table permissions';
  END IF;
  IF pg_catalog.has_function_privilege('anonymous','public.start_focus_session(integer)','EXECUTE') OR NOT pg_catalog.has_function_privilege('authenticated','public.start_focus_session(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Legacy API permission mismatch';
  END IF;
END $$;
COMMIT;
