-- REVIEW ONLY. Separate authorization required for any live execution.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
 IF current_user <> 'neondb_owner' OR current_database() <> 'neondb' THEN RAISE EXCEPTION 'Unexpected target'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.focus_sessions'::regclass AND relowner=current_user::regrole AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Unexpected table security'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Unexpected role'; END IF;
 IF pg_catalog.has_function_privilege('authenticated','public.start_focus_session_seconds(integer)','EXECUTE') OR pg_catalog.has_function_privilege('anonymous','public.start_focus_session_seconds(integer)','EXECUTE') THEN RAISE EXCEPTION 'Precision gate open'; END IF;
END $$;
LOCK TABLE public.focus_sessions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.focus_sessions WHERE status='running') THEN RAISE EXCEPTION 'Running session exists'; END IF;
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid IN ('public.complete_focus_session(uuid,bigint)'::regprocedure,'public.cancel_focus_session(uuid,bigint)'::regprocedure) AND (proowner<>current_user::regrole OR NOT prosecdef)) THEN RAISE EXCEPTION 'Unexpected function security'; END IF;
END $$;
DO $$ BEGIN
 IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.cancel_focus_session(uuid,bigint)'::regprocedure)) <> 'c4971e61ecefe910597da6e18dbb4599' THEN RAISE EXCEPTION 'Baseline fingerprint mismatch: cancel_focus_session(uuid,bigint)'; END IF;
 IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.complete_focus_session(uuid,bigint)'::regprocedure)) <> '527b1c0b840ed6dd3b92e9410999f10a' THEN RAISE EXCEPTION 'Baseline fingerprint mismatch: complete_focus_session(uuid,bigint)'; END IF;
 IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.start_focus_session(integer)'::regprocedure)) <> '40342aa2ee3ecfb2b0806f25066b45b7' THEN RAISE EXCEPTION 'Baseline fingerprint mismatch: start_focus_session(integer)'; END IF;
 IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.start_focus_session_seconds(integer)'::regprocedure)) <> '2de22a4b82a3bb5d5f5a13de65c4daaa' THEN RAISE EXCEPTION 'Baseline fingerprint mismatch: start_focus_session_seconds(integer)'; END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.focus_sessions'::regclass AND relrowsecurity AND relforcerowsecurity AND relowner='neondb_owner'::regrole) THEN RAISE EXCEPTION 'RLS integrity failed'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_proc WHERE oid IN ('public.cancel_focus_session(uuid,bigint)'::regprocedure,'public.complete_focus_session(uuid,bigint)'::regprocedure,'public.start_focus_session(integer)'::regprocedure,'public.start_focus_session_seconds(integer)'::regprocedure ) AND prosecdef AND proowner='neondb_owner'::regrole AND proconfig=ARRAY['search_path=""']) <> 4 THEN RAISE EXCEPTION 'Function security failed'; END IF;
 IF NOT has_table_privilege('authenticated','public.focus_sessions','SELECT') OR has_table_privilege('anonymous','public.focus_sessions','SELECT') THEN RAISE EXCEPTION 'Read permissions failed'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['authenticated','anonymous']) r CROSS JOIN unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','REFERENCES']) p WHERE has_table_privilege(r,'public.focus_sessions',p)) THEN RAISE EXCEPTION 'Direct write permissions failed'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['authenticated','anonymous']) r CROSS JOIN unnest(ARRAY['INSERT','UPDATE','REFERENCES']) p WHERE has_any_column_privilege(r,'public.focus_sessions',p)) THEN RAISE EXCEPTION 'Column permissions failed'; END IF;
 IF has_function_privilege('anonymous','public.cancel_focus_session(uuid,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.cancel_focus_session(uuid,bigint)','EXECUTE') IS DISTINCT FROM true THEN RAISE EXCEPTION 'RPC permission failed: cancel_focus_session(uuid,bigint)'; END IF;
 IF has_function_privilege('anonymous','public.complete_focus_session(uuid,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.complete_focus_session(uuid,bigint)','EXECUTE') IS DISTINCT FROM true THEN RAISE EXCEPTION 'RPC permission failed: complete_focus_session(uuid,bigint)'; END IF;
 IF has_function_privilege('anonymous','public.start_focus_session(integer)','EXECUTE') OR has_function_privilege('authenticated','public.start_focus_session(integer)','EXECUTE') IS DISTINCT FROM true THEN RAISE EXCEPTION 'RPC permission failed: start_focus_session(integer)'; END IF;
 IF has_function_privilege('anonymous','public.start_focus_session_seconds(integer)','EXECUTE') OR has_function_privilege('authenticated','public.start_focus_session_seconds(integer)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'RPC permission failed: start_focus_session_seconds(integer)'; END IF;
 IF EXISTS (SELECT 1 FROM public.focus_sessions WHERE target_seconds NOT BETWEEN 1 AND 7200 OR target_minutes<>(target_seconds+59)/60 OR target_ends_at<>started_at+pg_catalog.make_interval(secs=>target_seconds)) THEN RAISE EXCEPTION 'Duration integrity failed'; END IF;
END $$;
CREATE TEMP TABLE lifecycle_before ON COMMIT DROP AS SELECT * FROM public.focus_sessions;
CREATE TEMP TABLE lifecycle_acl ON COMMIT DROP AS SELECT oid,proacl,proowner FROM pg_catalog.pg_proc WHERE oid IN ('public.complete_focus_session(uuid,bigint)'::regprocedure,'public.cancel_focus_session(uuid,bigint)'::regprocedure);
CREATE OR REPLACE FUNCTION public.complete_focus_session(p_session_id uuid,p_expected_version bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_owner uuid; v_end timestamptz; v_now timestamptz; v_version bigint;
BEGIN
 v_owner := auth.user_id()::uuid;
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='28000'; END IF;
 IF p_session_id IS NULL OR p_expected_version IS NULL OR p_expected_version < 1 THEN RAISE EXCEPTION 'Invalid session or version' USING ERRCODE='22023'; END IF;
 SELECT target_ends_at INTO v_end FROM public.focus_sessions WHERE id=p_session_id AND owner_id=v_owner AND version=p_expected_version AND status='running' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session changed or unavailable' USING ERRCODE='P0001'; END IF;
 v_now := pg_catalog.clock_timestamp();
 IF v_now < v_end THEN RAISE EXCEPTION 'Session transition unavailable at current time' USING ERRCODE='P0001'; END IF;
 UPDATE public.focus_sessions SET status='completed',ended_at=v_now,version=version+1 WHERE id=p_session_id AND owner_id=v_owner AND version=p_expected_version AND status='running' RETURNING version INTO v_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session changed or unavailable' USING ERRCODE='P0001'; END IF;
 RETURN v_version;
END $$;
CREATE OR REPLACE FUNCTION public.cancel_focus_session(p_session_id uuid,p_expected_version bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_owner uuid; v_end timestamptz; v_now timestamptz; v_version bigint;
BEGIN
 v_owner := auth.user_id()::uuid;
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='28000'; END IF;
 IF p_session_id IS NULL OR p_expected_version IS NULL OR p_expected_version < 1 THEN RAISE EXCEPTION 'Invalid session or version' USING ERRCODE='22023'; END IF;
 SELECT target_ends_at INTO v_end FROM public.focus_sessions WHERE id=p_session_id AND owner_id=v_owner AND version=p_expected_version AND status='running' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session changed or unavailable' USING ERRCODE='P0001'; END IF;
 v_now := pg_catalog.clock_timestamp();
 IF v_now >= v_end THEN RAISE EXCEPTION 'Session transition unavailable at current time' USING ERRCODE='P0001'; END IF;
 UPDATE public.focus_sessions SET status='canceled',ended_at=v_now,version=version+1 WHERE id=p_session_id AND owner_id=v_owner AND version=p_expected_version AND status='running' RETURNING version INTO v_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session changed or unavailable' USING ERRCODE='P0001'; END IF;
 RETURN v_version;
END $$;
DO $$ BEGIN
 IF EXISTS ((SELECT * FROM pg_temp.lifecycle_before EXCEPT ALL SELECT * FROM public.focus_sessions) UNION ALL (SELECT * FROM public.focus_sessions EXCEPT ALL SELECT * FROM pg_temp.lifecycle_before)) THEN RAISE EXCEPTION 'Record preservation failed'; END IF;
 IF EXISTS (SELECT 1 FROM pg_temp.lifecycle_acl b JOIN pg_catalog.pg_proc p USING(oid) WHERE p.proacl IS DISTINCT FROM b.proacl OR p.proowner<>b.proowner) THEN RAISE EXCEPTION 'Function privileges changed'; END IF;
 IF EXISTS (SELECT 1 FROM pg_temp.lifecycle_acl b WHERE pg_catalog.has_function_privilege('anonymous',b.oid,'EXECUTE') OR NOT pg_catalog.has_function_privilege('authenticated',b.oid,'EXECUTE')) THEN RAISE EXCEPTION 'Unexpected lifecycle permissions'; END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.focus_sessions'::regclass AND relrowsecurity AND relforcerowsecurity AND relowner='neondb_owner'::regrole) THEN RAISE EXCEPTION 'RLS integrity failed'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_proc WHERE oid IN ('public.cancel_focus_session(uuid,bigint)'::regprocedure,'public.complete_focus_session(uuid,bigint)'::regprocedure,'public.start_focus_session(integer)'::regprocedure,'public.start_focus_session_seconds(integer)'::regprocedure ) AND prosecdef AND proowner='neondb_owner'::regrole AND proconfig=ARRAY['search_path=""']) <> 4 THEN RAISE EXCEPTION 'Function security failed'; END IF;
 IF NOT has_table_privilege('authenticated','public.focus_sessions','SELECT') OR has_table_privilege('anonymous','public.focus_sessions','SELECT') THEN RAISE EXCEPTION 'Read permissions failed'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['authenticated','anonymous']) r CROSS JOIN unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','REFERENCES']) p WHERE has_table_privilege(r,'public.focus_sessions',p)) THEN RAISE EXCEPTION 'Direct write permissions failed'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['authenticated','anonymous']) r CROSS JOIN unnest(ARRAY['INSERT','UPDATE','REFERENCES']) p WHERE has_any_column_privilege(r,'public.focus_sessions',p)) THEN RAISE EXCEPTION 'Column permissions failed'; END IF;
 IF has_function_privilege('anonymous','public.cancel_focus_session(uuid,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.cancel_focus_session(uuid,bigint)','EXECUTE') IS DISTINCT FROM true THEN RAISE EXCEPTION 'RPC permission failed: cancel_focus_session(uuid,bigint)'; END IF;
 IF has_function_privilege('anonymous','public.complete_focus_session(uuid,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.complete_focus_session(uuid,bigint)','EXECUTE') IS DISTINCT FROM true THEN RAISE EXCEPTION 'RPC permission failed: complete_focus_session(uuid,bigint)'; END IF;
 IF has_function_privilege('anonymous','public.start_focus_session(integer)','EXECUTE') OR has_function_privilege('authenticated','public.start_focus_session(integer)','EXECUTE') IS DISTINCT FROM true THEN RAISE EXCEPTION 'RPC permission failed: start_focus_session(integer)'; END IF;
 IF has_function_privilege('anonymous','public.start_focus_session_seconds(integer)','EXECUTE') OR has_function_privilege('authenticated','public.start_focus_session_seconds(integer)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'RPC permission failed: start_focus_session_seconds(integer)'; END IF;
 IF EXISTS (SELECT 1 FROM public.focus_sessions WHERE target_seconds NOT BETWEEN 1 AND 7200 OR target_minutes<>(target_seconds+59)/60 OR target_ends_at<>started_at+pg_catalog.make_interval(secs=>target_seconds)) THEN RAISE EXCEPTION 'Duration integrity failed'; END IF;
END $$;
COMMIT;
