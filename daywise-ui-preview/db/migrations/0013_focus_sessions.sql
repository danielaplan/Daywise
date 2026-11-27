
-- ============================================
-- DAYWISE MIGRATION 0013
-- Focus Sessions
-- Project: daywise-dev
-- Branch: development ONLY
-- ============================================

BEGIN;

-- ============================================
-- 1. FOCUS SESSION TABLE
-- ============================================

CREATE TABLE public.focus_sessions (
    id uuid PRIMARY KEY
        DEFAULT pg_catalog.gen_random_uuid(),

    owner_id uuid NOT NULL
        REFERENCES neon_auth."user"(id)
        ON DELETE CASCADE,

    target_minutes integer NOT NULL
        CHECK (target_minutes BETWEEN 1 AND 120),

    status text NOT NULL DEFAULT 'running'
        CHECK (
            status IN ('running', 'completed', 'canceled')
        ),

    started_at timestamptz NOT NULL,

    target_ends_at timestamptz NOT NULL,

    ended_at timestamptz,

    version bigint NOT NULL DEFAULT 1
        CHECK (version >= 1),

    CONSTRAINT focus_session_dates_valid
        CHECK (target_ends_at > started_at),

    CONSTRAINT focus_session_status_valid
        CHECK (
            (status = 'running' AND ended_at IS NULL)
            OR
            (
                status IN ('completed', 'canceled')
                AND ended_at IS NOT NULL
            )
        )
);

-- Only one running session per user.

CREATE UNIQUE INDEX focus_one_running_per_owner
ON public.focus_sessions (owner_id)
WHERE status = 'running';

CREATE INDEX focus_sessions_owner_history_idx
ON public.focus_sessions (
    owner_id,
    started_at DESC
);

-- ============================================
-- 2. ENABLE AND FORCE RLS
-- ============================================

ALTER TABLE public.focus_sessions
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.focus_sessions
FORCE ROW LEVEL SECURITY;

-- ============================================
-- 3. TABLE PRIVILEGES
-- ============================================

REVOKE ALL ON public.focus_sessions
FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON public.focus_sessions
TO authenticated;

-- ============================================
-- 4. OWNER-ONLY RLS POLICIES
-- ============================================

CREATE POLICY focus_select_own
ON public.focus_sessions
FOR SELECT TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY focus_insert_own
ON public.focus_sessions
FOR INSERT TO PUBLIC
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY focus_update_own
ON public.focus_sessions
FOR UPDATE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
)
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

-- ============================================
-- 5. START A FOCUS SESSION
-- ============================================

CREATE FUNCTION public.start_focus_session(
    p_target_minutes integer DEFAULT 25
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_id uuid;
    v_started timestamptz;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_target_minutes IS NULL
       OR p_target_minutes NOT BETWEEN 1 AND 120
    THEN
        RAISE EXCEPTION 'Invalid focus duration'
            USING ERRCODE = '22023';
    END IF;

    v_started := pg_catalog.clock_timestamp();

    INSERT INTO public.focus_sessions (
        owner_id,
        target_minutes,
        status,
        started_at,
        target_ends_at
    )
    VALUES (
        v_owner,
        p_target_minutes,
        'running',
        v_started,
        v_started + pg_catalog.make_interval(
            mins => p_target_minutes
        )
    )
    RETURNING id INTO v_id;

    RETURN v_id;

EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION
            'A focus session is already running'
            USING ERRCODE = 'P0001';
END;
$$;

-- ============================================
-- 6. COMPLETE A FOCUS SESSION
-- ============================================

CREATE FUNCTION public.complete_focus_session(
    p_session_id uuid,
    p_expected_version bigint
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_now timestamptz;
    v_new_version bigint;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_session_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid session or version'
            USING ERRCODE = '22023';
    END IF;

    v_now := pg_catalog.clock_timestamp();

    -- A session can only be completed when
    -- its planned duration has fully elapsed.

    UPDATE public.focus_sessions
    SET
        status = 'completed',
        ended_at = v_now,
        version = version + 1
    WHERE id = p_session_id
      AND owner_id = v_owner
      AND version = p_expected_version
      AND status = 'running'
      AND target_ends_at <= v_now
    RETURNING version INTO v_new_version;

    IF v_new_version IS NULL THEN
        RAISE EXCEPTION
            'Session changed, unavailable, or not yet finished'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_new_version;
END;
$$;

-- ============================================
-- 7. CANCEL A RUNNING FOCUS SESSION
-- ============================================

CREATE FUNCTION public.cancel_focus_session(
    p_session_id uuid,
    p_expected_version bigint
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_new_version bigint;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_session_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid session or version'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.focus_sessions
    SET
        status = 'canceled',
        ended_at = pg_catalog.clock_timestamp(),
        version = version + 1
    WHERE id = p_session_id
      AND owner_id = v_owner
      AND version = p_expected_version
      AND status = 'running'
    RETURNING version INTO v_new_version;

    IF v_new_version IS NULL THEN
        RAISE EXCEPTION 'Session changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_new_version;
END;
$$;

-- ============================================
-- 8. RESTRICT FUNCTION EXECUTION
-- ============================================

REVOKE ALL ON FUNCTION
    public.start_focus_session(integer)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.complete_focus_session(uuid,bigint)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.cancel_focus_session(uuid,bigint)
FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION
    public.start_focus_session(integer)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.complete_focus_session(uuid,bigint)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.cancel_focus_session(uuid,bigint)
TO authenticated;

COMMIT;
