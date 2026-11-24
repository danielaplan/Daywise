
-- ============================================
-- DAYWISE MIGRATION 0012 VERIFICATION
-- Read-only database security checks
-- ============================================

-- A. Verify both tables, RLS, and permissions.

SELECT
    c.relname AS table_name,

    c.relrowsecurity AS rls_enabled,
    c.relforcerowsecurity AS rls_forced,

    has_table_privilege(
        'authenticated',
        c.oid,
        'SELECT'
    ) AS authenticated_can_select,

    has_table_privilege(
        'anonymous',
        c.oid,
        'SELECT'
    ) AS anonymous_can_select,

    has_table_privilege(
        'authenticated',
        c.oid,
        'INSERT'
    ) AS direct_insert_allowed,

    has_table_privilege(
        'authenticated',
        c.oid,
        'UPDATE'
    ) AS direct_update_allowed,

    has_table_privilege(
        'authenticated',
        c.oid,
        'DELETE'
    ) AS direct_delete_allowed

FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n
    ON n.oid = c.relnamespace

WHERE n.nspname = 'public'
  AND c.relname IN (
      'habits',
      'habit_checkins'
  )
  AND c.relkind = 'r'

ORDER BY c.relname;

-- B. Verify all four protected functions.

WITH expected_functions(signature) AS (
    VALUES
        ('public.create_habit(text,text)'),
        ('public.update_habit(uuid,bigint,text,text)'),
        ('public.set_habit_today(uuid,bigint,boolean)'),
        ('public.delete_habit(uuid,bigint)')
)
SELECT
    signature,

    pg_catalog.to_regprocedure(signature)
        IS NOT NULL AS function_exists,

    CASE
        WHEN pg_catalog.to_regprocedure(signature)
            IS NOT NULL
        THEN has_function_privilege(
            'authenticated',
            signature,
            'EXECUTE'
        )
        ELSE false
    END AS authenticated_can_execute,

    CASE
        WHEN pg_catalog.to_regprocedure(signature)
            IS NOT NULL
        THEN has_function_privilege(
            'anonymous',
            signature,
            'EXECUTE'
        )
        ELSE false
    END AS anonymous_can_execute

FROM expected_functions
ORDER BY signature;

-- C. Inspect the RLS policies.

SELECT
    tablename,
    policyname,
    cmd,
    roles,
    qual,
    with_check

FROM pg_catalog.pg_policies

WHERE schemaname = 'public'
  AND tablename IN (
      'habits',
      'habit_checkins'
  )

ORDER BY tablename, cmd, policyname;
