-- REVIEW ONLY. Read-only post-migration catalog and aggregate checks.
BEGIN READ ONLY;
SELECT count(*) AS sessions,
 count(*) FILTER (WHERE target_seconds IS NULL OR target_seconds NOT BETWEEN 1 AND 7200) AS invalid_seconds,
 count(*) FILTER (WHERE target_minutes IS DISTINCT FROM (target_seconds + 59) / 60) AS legacy_mismatch,
 count(*) FILTER (WHERE target_ends_at IS DISTINCT FROM started_at + pg_catalog.make_interval(secs => target_seconds)) AS timestamp_mismatch
FROM public.focus_sessions;
SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='focus_sessions' ORDER BY ordinal_position;
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.focus_sessions'::regclass;
SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='focus_sessions';
SELECT relrowsecurity,relforcerowsecurity,relacl FROM pg_class WHERE oid='public.focus_sessions'::regclass;
SELECT policyname,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename='focus_sessions';
SELECT proname,pg_get_functiondef(p.oid),proacl FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND proname IN ('start_focus_session','start_focus_session_seconds','complete_focus_session','cancel_focus_session');
SELECT r.role_name, pg_catalog.has_function_privilege(r.role_name,'public.start_focus_session_seconds(integer)','EXECUTE') AS precision_execute, pg_catalog.has_function_privilege(r.role_name,'public.start_focus_session(integer)','EXECUTE') AS legacy_execute, pg_catalog.has_table_privilege(r.role_name,'public.focus_sessions','SELECT') AS can_select, pg_catalog.has_table_privilege(r.role_name,'public.focus_sessions','INSERT,UPDATE,DELETE,TRUNCATE') AS any_direct_write FROM (VALUES ('anonymous'),('authenticated')) r(role_name);
ROLLBACK;
