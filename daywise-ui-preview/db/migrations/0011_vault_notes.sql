
-- =============================================
-- DAYWISE MIGRATION 0011
-- Secure Vault Notes
-- Target: daywise-dev / development ONLY
-- =============================================

BEGIN;

-- 1. CREATE VAULT NOTES TABLE

CREATE TABLE public.vault_notes (
    id uuid PRIMARY KEY
        DEFAULT pg_catalog.gen_random_uuid(),

    owner_id uuid NOT NULL
        DEFAULT auth.user_id()::uuid
        REFERENCES neon_auth."user"(id)
        ON DELETE CASCADE,

    title text NOT NULL,

    content text NOT NULL DEFAULT '',

    version bigint NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT pg_catalog.now(),

    updated_at timestamptz NOT NULL
        DEFAULT pg_catalog.now(),

    CONSTRAINT vault_note_title_valid
        CHECK (
            pg_catalog.char_length(title)
                BETWEEN 1 AND 200
            AND title = pg_catalog.btrim(title)
        ),

    CONSTRAINT vault_note_content_valid
        CHECK (
            pg_catalog.char_length(content) <= 20000
        ),

    CONSTRAINT vault_note_version_valid
        CHECK (version >= 1)
);

-- 2. INDEX FOR OWNER-SCOPED LISTING

CREATE INDEX vault_notes_owner_updated_idx
ON public.vault_notes (
    owner_id,
    updated_at DESC
);

-- 3. ENABLE AND FORCE RLS

ALTER TABLE public.vault_notes
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.vault_notes
FORCE ROW LEVEL SECURITY;

-- 4. TABLE PRIVILEGES
-- Authenticated users may SELECT their own notes.
-- Direct INSERT, UPDATE, DELETE stay blocked.

REVOKE ALL ON TABLE public.vault_notes
FROM PUBLIC, anonymous, authenticated;

GRANT USAGE ON SCHEMA public
TO authenticated;

GRANT SELECT ON TABLE public.vault_notes
TO authenticated;

-- 5. RLS POLICIES
-- Policies use PUBLIC so controlled SECURITY
-- DEFINER functions can operate with FORCE RLS.
-- Policies do NOT grant direct table privileges.

CREATE POLICY vault_notes_select_own
ON public.vault_notes
FOR SELECT TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY vault_notes_insert_own
ON public.vault_notes
FOR INSERT TO PUBLIC
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY vault_notes_update_own
ON public.vault_notes
FOR UPDATE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
)
WITH CHECK (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

CREATE POLICY vault_notes_delete_own
ON public.vault_notes
FOR DELETE TO PUBLIC
USING (
    auth.user_id() IS NOT NULL
    AND owner_id = auth.user_id()::uuid
);

-- =============================================
-- 6. CREATE NOTE FUNCTION
-- =============================================

CREATE FUNCTION public.create_vault_note(
    p_title text,
    p_content text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_title text;
    v_id uuid;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    v_title := pg_catalog.btrim(p_title);

    IF v_title IS NULL
       OR pg_catalog.char_length(v_title)
            NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION 'Invalid note title'
            USING ERRCODE = '22023';
    END IF;

    IF p_content IS NULL
       OR pg_catalog.char_length(p_content) > 20000
    THEN
        RAISE EXCEPTION 'Invalid note content'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.vault_notes (
        owner_id,
        title,
        content
    )
    VALUES (
        v_owner,
        v_title,
        p_content
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

-- =============================================
-- 7. UPDATE NOTE FUNCTION
-- =============================================

CREATE FUNCTION public.update_vault_note(
    p_note_id uuid,
    p_expected_version bigint,
    p_title text,
    p_content text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner uuid;
    v_title text;
    v_new_version bigint;
BEGIN
    v_owner := auth.user_id()::uuid;

    IF v_owner IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '28000';
    END IF;

    IF p_note_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid note or version'
            USING ERRCODE = '22023';
    END IF;

    v_title := pg_catalog.btrim(p_title);

    IF v_title IS NULL
       OR pg_catalog.char_length(v_title)
            NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION 'Invalid note title'
            USING ERRCODE = '22023';
    END IF;

    IF p_content IS NULL
       OR pg_catalog.char_length(p_content) > 20000
    THEN
        RAISE EXCEPTION 'Invalid note content'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.vault_notes
    SET
        title = v_title,
        content = p_content,
        version = version + 1,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_note_id
      AND owner_id = v_owner
      AND version = p_expected_version
    RETURNING version INTO v_new_version;

    IF v_new_version IS NULL THEN
        RAISE EXCEPTION 'Note changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_new_version;
END;
$$;

-- =============================================
-- 8. DELETE NOTE FUNCTION
-- =============================================

CREATE FUNCTION public.delete_vault_note(
    p_note_id uuid,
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

    IF p_note_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid note or version'
            USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.vault_notes
    WHERE id = p_note_id
      AND owner_id = v_owner
      AND version = p_expected_version
    RETURNING id INTO v_deleted_id;

    IF v_deleted_id IS NULL THEN
        RAISE EXCEPTION 'Note changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_deleted_id;
END;
$$;

-- =============================================
-- 9. RESTRICT FUNCTION EXECUTION
-- =============================================

REVOKE ALL ON FUNCTION
    public.create_vault_note(text,text)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.update_vault_note(uuid,bigint,text,text)
FROM PUBLIC, anonymous, authenticated;

REVOKE ALL ON FUNCTION
    public.delete_vault_note(uuid,bigint)
FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION
    public.create_vault_note(text,text)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.update_vault_note(uuid,bigint,text,text)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.delete_vault_note(uuid,bigint)
TO authenticated;

COMMIT;
    