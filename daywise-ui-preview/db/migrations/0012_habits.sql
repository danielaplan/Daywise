
-- ============================================
-- DAYWISE MIGRATION 0012
-- Daily Habits and Check-in History
-- Project: daywise-dev
-- Branch: development ONLY
-- ============================================

BEGIN;

-- 1. CREATE HABITS TABLE

CREATE TABLE public.habits (
    id uuid PRIMARY KEY
        DEFAULT pg_catalog.gen_random_uuid(),

    owner_id uuid NOT NULL
        REFERENCES neon_auth."user"(id)
        ON DELETE CASCADE,

    name text NOT NULL,
    description text NOT NULL DEFAULT '',

    version bigint NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT pg_catalog.clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT habits_name_valid
        CHECK (
            pg_catalog.char_length(name)
                BETWEEN 1 AND 100
            AND name = pg_catalog.btrim(name)
        ),

    CONSTRAINT habits_description_valid
        CHECK (
            pg_catalog.char_length(description) <= 500
        ),

    CONSTRAINT habits_version_valid
        CHECK (version >= 1),

    CONSTRAINT habits_owner_id_unique
        UNIQUE (owner_id, id)
);

-- Prevent duplicate names for the same user.

CREATE UNIQUE INDEX habits_owner_name_unique
ON public.habits (
    owner_id,
    pg_catalog.lower(name)
);

CREATE INDEX habits_owner_created_idx
ON public.habits (
    owner_id,
    created_at DESC
);

-- 2. CREATE HABIT CHECK-IN HISTORY

CREATE TABLE public.habit_checkins (
    habit_id uuid NOT NULL,
    owner_id uuid NOT NULL,

    checkin_date date NOT NULL,

    checked_at timestamptz NOT NULL
        DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT habit_checkins_pk
        PRIMARY KEY (habit_id, checkin_date),

    CONSTRAINT habit_checkins_owner_fk
        FOREIGN KEY (owner_id, habit_id)
        REFERENCES public.habits(owner_id, id)
        ON DELETE CASCADE
);

CREATE INDEX habit_checkins_owner_date_idx
ON public.habit_checkins (
    owner_id,
    checkin_date DESC
);

-- 3. ENABLE AND FORCE ROW LEVEL SECURITY

ALTER TABLE public.habits
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.habits
FORCE ROW LEVEL SECURITY;

ALTER TABLE public.habit_checkins
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.habit_checkins
FORCE ROW LEVEL SECURITY;

-- 4. TABLE PRIVILEGES
-- Browser users can read their own records.
-- All direct writes remain blocked.

REVOKE ALL ON public.habits
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON public.habit_checkins
FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON public.habits
TO authenticated;

GRANT SELECT ON public.habit_checkins
TO authenticated;

-- 5. HABIT RLS POLICIES

CREATE POLICY habits_select_own
ON public.habits
FOR SELECT TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY habits_insert_own
ON public.habits
FOR INSERT TO PUBLIC
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY habits_update_own
ON public.habits
FOR UPDATE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
)
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY habits_delete_own
ON public.habits
FOR DELETE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

-- 6. CHECK-IN RLS POLICIES

CREATE POLICY habit_checkins_select_own
ON public.habit_checkins
FOR SELECT TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY habit_checkins_insert_own
ON public.habit_checkins
FOR INSERT TO PUBLIC
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY habit_checkins_delete_own
ON public.habit_checkins
FOR DELETE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

-- ============================================
-- 7. CREATE HABIT
-- ============================================

CREATE FUNCTION public.create_habit(
    p_name text,
    p_description text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_name text;
    v_id uuid;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    v_name := pg_catalog.btrim(p_name);

    IF v_name IS NULL
       OR pg_catalog.char_length(v_name)
           NOT BETWEEN 1 AND 100
    THEN
        RAISE EXCEPTION 'Invalid habit name'
            USING ERRCODE = '22023';
    END IF;

    IF p_description IS NULL
       OR pg_catalog.char_length(p_description) > 500
    THEN
        RAISE EXCEPTION 'Invalid description'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.habits (
        owner_id,
        name,
        description
    )
    VALUES (
        v_owner,
        v_name,
        p_description
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

-- ============================================
-- 8. EDIT HABIT
-- ============================================

CREATE FUNCTION public.update_habit(
    p_habit_id uuid,
    p_expected_version bigint,
    p_name text,
    p_description text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_name text;
    v_version bigint;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_habit_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid habit or version'
            USING ERRCODE = '22023';
    END IF;

    v_name := pg_catalog.btrim(p_name);

    IF v_name IS NULL
       OR pg_catalog.char_length(v_name)
           NOT BETWEEN 1 AND 100
    THEN
        RAISE EXCEPTION 'Invalid habit name'
            USING ERRCODE = '22023';
    END IF;

    IF p_description IS NULL
       OR pg_catalog.char_length(p_description) > 500
    THEN
        RAISE EXCEPTION 'Invalid description'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.habits
    SET
        name = v_name,
        description = p_description,
        version = version + 1,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_habit_id
      AND owner_id = v_owner
      AND version = p_expected_version
    RETURNING version INTO v_version;

    IF v_version IS NULL THEN
        RAISE EXCEPTION 'Habit changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_version;
END;
$$;

-- ============================================
-- 9. MARK OR UNMARK TODAY
-- ============================================

CREATE FUNCTION public.set_habit_today(
    p_habit_id uuid,
    p_expected_version bigint,
    p_completed boolean
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_timezone text;
    v_today date;
    v_now timestamptz;
    v_current_version bigint;
    v_new_version bigint;
    v_changed_rows integer;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_habit_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
       OR p_completed IS NULL
    THEN
        RAISE EXCEPTION 'Invalid habit request'
            USING ERRCODE = '22023';
    END IF;

    -- Read saved user timezone.

    SELECT timezone
    INTO v_timezone
    FROM public.user_settings
    WHERE user_id = v_owner;

    IF v_timezone IS NULL THEN
        RAISE EXCEPTION 'User settings not initialized'
            USING ERRCODE = '22023';
    END IF;

    v_now := pg_catalog.clock_timestamp();

    v_today := (
        v_now AT TIME ZONE v_timezone
    )::date;

    -- Lock the habit to serialize concurrent
    -- check-in changes and check its version.

    SELECT version
    INTO v_current_version
    FROM public.habits
    WHERE id = p_habit_id
      AND owner_id = v_owner
    FOR UPDATE;

    IF v_current_version IS DISTINCT FROM p_expected_version
    THEN
        RAISE EXCEPTION 'Habit changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_completed THEN

        INSERT INTO public.habit_checkins (
            habit_id,
            owner_id,
            checkin_date,
            checked_at
        )
        VALUES (
            p_habit_id,
            v_owner,
            v_today,
            v_now
        )
        ON CONFLICT (habit_id, checkin_date)
        DO NOTHING;

    ELSE

        DELETE FROM public.habit_checkins
        WHERE habit_id = p_habit_id
          AND owner_id = v_owner
          AND checkin_date = v_today;

    END IF;

    GET DIAGNOSTICS v_changed_rows = ROW_COUNT;

    IF v_changed_rows <> 1 THEN
        RAISE EXCEPTION 'Habit already in requested state'
            USING ERRCODE = 'P0001';
    END IF;

    -- Increment version exactly once.

    UPDATE public.habits
    SET
        version = version + 1,
        updated_at = v_now
    WHERE id = p_habit_id
      AND owner_id = v_owner
      AND version = p_expected_version
    RETURNING version INTO v_new_version;

    IF v_new_version IS NULL THEN
        RAISE EXCEPTION 'Habit changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_new_version;
END;
$$;

-- ============================================
-- 10. DELETE HABIT AND ITS CHECK-IN HISTORY
-- ============================================

CREATE FUNCTION public.delete_habit(
    p_habit_id uuid,
    p_expected_version bigint
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_deleted_id uuid;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_habit_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid habit or version'
            USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.habits
    WHERE id = p_habit_id
      AND owner_id = v_owner
      AND version = p_expected_version
    RETURNING id INTO v_deleted_id;

    IF v_deleted_id IS NULL THEN
        RAISE EXCEPTION 'Habit changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_deleted_id;
END;
$$;

-- ============================================
-- 11. FUNCTION PERMISSIONS
-- ============================================

REVOKE ALL ON FUNCTION
    public.create_habit(text,text)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.update_habit(uuid,bigint,text,text)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.set_habit_today(uuid,bigint,boolean)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.delete_habit(uuid,bigint)
FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION
    public.create_habit(text,text)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.update_habit(uuid,bigint,text,text)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.set_habit_today(uuid,bigint,boolean)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.delete_habit(uuid,bigint)
TO authenticated;

COMMIT;
