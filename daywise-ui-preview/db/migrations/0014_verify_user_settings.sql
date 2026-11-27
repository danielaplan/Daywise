
-- ============================================
-- DAYWISE MIGRATION 0014 VERIFICATION
-- Read-only schema and security checks
-- ============================================

-- ============================================
-- A. TABLE SECURITY
-- ============================================

SELECT
    c.relname AS table_name,

    c.relrowsecurity AS rls_enabled,

    c.relforcerowsecurity AS rls_forced,

    has_table_privilege(
        'authenticated',
        c.oid,
        'SELECT'
    ) AS authenticated_can_read,

    has_table_privilege(
        'anonymous',
        c.oid,
        'SELECT'
    ) AS anonymous_can_read,

    has_table_privilege(
        'authenticated',
        c.oid,
        'INSERT'
    ) AS direct_insert,

    has_table_privilege(
        'authenticated',
        c.oid,
        'UPDATE'
    ) AS direct_update,

    has_table_privilege(
        'authenticated',
        c.oid,
        'DELETE'
    ) AS direct_delete,

    has_table_privilege(
        'authenticated',
        c.oid,
        'TRUNCATE'
    ) AS direct_truncate

FROM pg_catalog.pg_class AS c

WHERE c.oid =
    to_regclass('public.user_settings');


-- ============================================
-- B. FUNCTION SECURITY
-- ============================================

WITH functions(signature) AS (
    VALUES
        (
            'public.initialize_user_settings(text,smallint)'
        ),
        (
            'public.update_user_settings(text,smallint,timestamptz)'
        )
)

SELECT
    f.signature,

    p.oid IS NOT NULL AS function_exists,

    COALESCE(
        p.prosecdef,
        false
    ) AS security_definer,

    COALESCE(
        has_function_privilege(
            'authenticated',
            p.oid,
            'EXECUTE'
        ),
        false
    ) AS authenticated_can_execute,

    COALESCE(
        has_function_privilege(
            'anonymous',
            p.oid,
            'EXECUTE'
        ),
        false
    ) AS anonymous_can_execute,

    p.proconfig AS function_configuration

FROM functions AS f

LEFT JOIN pg_catalog.pg_proc AS p
    ON p.oid =
        pg_catalog.to_regprocedure(f.signature);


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
  AND tablename = 'user_settings'

ORDER BY policyname;
