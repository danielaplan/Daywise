
-- ============================================
-- DAYWISE MIGRATION 0014
-- Protected User Settings Updates
-- Project: daywise-dev
-- Branch: development ONLY
-- ============================================

BEGIN;

-- ============================================
-- 1. OWNER-ONLY UPDATE POLICY
-- ============================================

CREATE POLICY user_settings_update_own
ON public.user_settings
FOR UPDATE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND user_id = auth.user_id()::uuid
)
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND user_id = auth.user_id()::uuid
);

-- ============================================
-- 2. KEEP DIRECT TABLE WRITES BLOCKED
-- ============================================

REVOKE INSERT, UPDATE, DELETE, TRUNCATE
ON TABLE public.user_settings
FROM PUBLIC, anonymous, authenticated;

-- Preserve authenticated owner-only reads.

GRANT SELECT ON TABLE public.user_settings
TO authenticated;

-- ============================================
-- 3. PROTECTED SETTINGS UPDATE FUNCTION
-- ============================================

CREATE FUNCTION public.update_user_settings(
    p_timezone text,
    p_week_starts_on smallint,
    p_expected_updated_at timestamptz
)
RETURNS timestamptz

LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''

AS $$
DECLARE
    v_owner uuid;
    v_updated_at timestamptz;

BEGIN

    -- Require an authenticated user.

    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    -- Validate timezone.

    IF p_timezone IS NULL
       OR pg_catalog.char_length(p_timezone)
           NOT BETWEEN 1 AND 100
       OR NOT EXISTS (
           SELECT 1
           FROM pg_catalog.pg_timezone_names AS tz
           WHERE tz.name = p_timezone
       )
    THEN
        RAISE EXCEPTION 'Invalid timezone'
            USING ERRCODE = '22023';
    END IF;

    -- Validate the first day of the week.
    --
    -- Monday    = 1
    -- Tuesday   = 2
    -- Wednesday = 3
    -- Thursday  = 4
    -- Friday    = 5
    -- Saturday  = 6
    -- Sunday    = 7

    IF p_week_starts_on IS NULL
       OR p_week_starts_on NOT BETWEEN 1 AND 7
    THEN
        RAISE EXCEPTION 'Invalid week start'
            USING ERRCODE = '22023';
    END IF;

    -- Require the timestamp from the
    -- settings record originally loaded.

    IF p_expected_updated_at IS NULL THEN
        RAISE EXCEPTION 'Expected settings timestamp required'
            USING ERRCODE = '22023';
    END IF;

    -- Update only the authenticated owner's
    -- settings, provided they have not changed
    -- since the editor was opened.

    UPDATE public.user_settings
    SET
        timezone = p_timezone,

        week_starts_on = p_week_starts_on,

        updated_at = GREATEST(
            pg_catalog.clock_timestamp(),
            updated_at + INTERVAL '1 microsecond'
        )

    WHERE user_id = v_owner
      AND updated_at = p_expected_updated_at

    RETURNING updated_at INTO v_updated_at;

    -- Reject stale or unavailable settings.

    IF v_updated_at IS NULL THEN
        RAISE EXCEPTION 'Settings changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_updated_at;

END;
$$;

-- ============================================
-- 4. FUNCTION EXECUTION PERMISSIONS
-- ============================================

REVOKE ALL ON FUNCTION
    public.update_user_settings(
        text,
        smallint,
        timestamptz
    )
FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION
    public.update_user_settings(
        text,
        smallint,
        timestamptz
    )
TO authenticated;

COMMIT;
