-- Daywise release preflight. Read-only metadata, no workspace records.
-- Expect zero rows after applying the release migrations to a clean branch.
WITH app_tables(name) AS (
  VALUES ('tasks'), ('task_lists'), ('user_settings'), ('vault_notes'),
         ('habits'), ('habit_checkins'), ('focus_sessions')
), app_functions(name) AS (
  VALUES ('cancel_focus_session'),
         ('complete_focus_session'),
         ('complete_task'),
         ('create_habit'),
         ('create_task'),
         ('create_task_list'),
         ('create_vault_note'),
         ('delete_habit'),
         ('delete_task'),
         ('delete_task_list'),
         ('delete_vault_note'),
         ('initialize_user_settings'),
         ('move_task_to_today'),
         ('rename_task_list'),
         ('reopen_task'),
         ('save_task_atomic'),
         ('set_habit_today'),
         ('start_focus_session'),
         ('update_habit'),
         ('update_task_details'),
         ('update_task_title'),
         ('update_user_settings'),
         ('update_vault_note')
), policy_rules AS (
  -- Compare the ownership predicates emitted by pg_policies. Review any
  -- formatting differences on a new Postgres version before accepting them.
  SELECT name, cmd,
    CASE WHEN name = 'focus_sessions' THEN 'focus' ELSE name END
      || '_' || lower(cmd) || '_own' AS policy_name,
    CASE WHEN name = 'user_settings' THEN 'user_id' ELSE 'owner_id' END AS owner_column
  FROM app_tables CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) ops(cmd)
  WHERE NOT (name IN ('user_settings','focus_sessions') AND cmd = 'DELETE')
    AND NOT (name = 'habit_checkins' AND cmd = 'UPDATE')
  UNION ALL
  SELECT 'task_lists', 'SELECT', 'task_lists_rpc_select_own', 'owner_id'
), expected_policies AS (
  SELECT name, cmd, policy_name,
    CASE WHEN policy_name = 'task_lists_select_own' THEN '{authenticated}' ELSE '{public}' END AS roles,
    CASE WHEN policy_name IN ('tasks_insert_own', 'tasks_select_own', 'task_lists_select_own', 'user_settings_select_own')
      THEN '(' || owner_column || ' = (auth.user_id())::uuid)'
      ELSE '((auth.user_id() IS NOT NULL) AND (' || owner_column || ' = (auth.user_id())::uuid))'
    END AS predicate
  FROM policy_rules
), actual_policies AS (
  SELECT tablename AS name, policyname AS policy_name, cmd, permissive, roles::text, qual, with_check
  FROM pg_policies WHERE schemaname = 'public' AND tablename IN (SELECT name FROM app_tables)
), relations AS (
  SELECT c.oid, c.relname::text AS name, c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','f')
), routines AS (
  SELECT p.*, p.proname::text AS name
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
)
SELECT 'missing table' AS issue, a.name AS object_name
FROM app_tables a LEFT JOIN relations r USING (name) WHERE r.oid IS NULL
UNION ALL
SELECT 'unexpected relation', r.name FROM relations r
WHERE NOT EXISTS (SELECT FROM app_tables a WHERE a.name = r.name)
UNION ALL
SELECT 'check ownership policy', name || '.' || policy_name
FROM expected_policies e FULL JOIN actual_policies a USING (name, policy_name)
WHERE e.cmd IS DISTINCT FROM a.cmd OR a.permissive IS DISTINCT FROM 'PERMISSIVE'
  OR e.roles IS DISTINCT FROM a.roles
  OR a.qual IS DISTINCT FROM CASE WHEN e.cmd <> 'INSERT' THEN e.predicate END
  OR a.with_check IS DISTINCT FROM CASE WHEN e.cmd IN ('INSERT','UPDATE') THEN e.predicate END
UNION ALL
SELECT 'check RLS and grants', name FROM relations
WHERE NOT relrowsecurity OR NOT relforcerowsecurity
  OR NOT has_table_privilege('authenticated', oid, 'SELECT')
  OR has_table_privilege('authenticated', oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege('authenticated', oid, 'INSERT,UPDATE,REFERENCES')
  OR has_table_privilege('anonymous', oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege('anonymous', oid, 'SELECT,INSERT,UPDATE,REFERENCES')
UNION ALL
SELECT 'missing or overloaded function', a.name FROM app_functions a
LEFT JOIN routines p USING (name) GROUP BY a.name HAVING count(p.oid) <> 1
UNION ALL
SELECT 'check function', name FROM routines p
WHERE NOT EXISTS (SELECT FROM app_functions a WHERE a.name = p.name)
  OR NOT p.prosecdef OR NOT coalesce('search_path=""' = ANY(p.proconfig), false)
  OR has_function_privilege('anonymous', p.oid, 'EXECUTE')
  OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
UNION ALL
SELECT 'schema creation granted', r.rolname FROM pg_roles r
WHERE r.rolname IN ('anonymous','authenticated') AND has_schema_privilege(r.oid, 'public', 'CREATE')
UNION ALL
SELECT 'unsafe client role', rolname FROM pg_roles
WHERE rolname IN ('anonymous','authenticated')
  AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolcanlogin)
UNION ALL
SELECT 'client owns relation', c.relname FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','f')
  AND (pg_has_role('authenticated', c.relowner, 'MEMBER')
       OR pg_has_role('anonymous', c.relowner, 'MEMBER'))
ORDER BY 1, 2;
