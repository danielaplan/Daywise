
-- ============================================
-- DAYWISE MIGRATION 0013 VERIFICATION
-- Focus Sessions
-- Read-only security and schema verification
-- ============================================

-- ============================================
-- A. TABLE PERMISSIONS AND ROW SECURITY
-- ============================================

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
WHERE c.oid = to_regclass('public.focus_sessions');


-- ============================================
-- B. FUNCTION PERMISSIONS
-- ============================================

WITH functions(signature) AS (
    VALUES
        ('public.start_focus_session(integer)'),
        ('public.complete_focus_session(uuid,bigint)'),
        ('public.cancel_focus_session(uuid,bigint)')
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

FROM functions;


-- ============================================
-- C. OWNER-ONLY RLS POLICIES
-- ============================================

SELECT
    policyname,
    cmd,
    roles,
    qual,
    with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename = 'focus_sessions'
ORDER BY policyname;


-- ============================================
-- D. SINGLE RUNNING SESSION INDEX
-- ============================================

SELECT
    indexname,
    indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'focus_sessions'
  AND indexname = 'focus_one_running_per_owner';
