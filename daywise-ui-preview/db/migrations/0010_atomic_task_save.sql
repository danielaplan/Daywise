-- Daywise Migration 0010 — atomic title + details save
-- Target: daywise-dev / development branch ONLY
-- Non-destructive: keep existing edit RPCs until all clients migrate.

BEGIN;

CREATE FUNCTION public.save_task_atomic(
    p_task_id uuid,
    p_expected_version bigint,
    p_title text,
    p_description text,
    p_priority text,
    p_planned_date date,
    p_due_date date,
    p_list_id uuid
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

    IF p_task_id IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 1 THEN
        RAISE EXCEPTION 'Invalid task or version'
            USING ERRCODE = '22023';
    END IF;

    v_title := pg_catalog.btrim(p_title);
    IF v_title IS NULL
       OR pg_catalog.char_length(v_title) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'Invalid task title'
            USING ERRCODE = '22023';
    END IF;

    IF p_description IS NOT NULL
       AND pg_catalog.char_length(p_description) > 5000 THEN
        RAISE EXCEPTION 'Description is too long'
            USING ERRCODE = '22023';
    END IF;

    IF p_priority IS NULL
       OR p_priority NOT IN ('low', 'medium', 'high') THEN
        RAISE EXCEPTION 'Invalid task priority'
            USING ERRCODE = '22023';
    END IF;

    -- Reject lists belonging to another user or no longer present.
    -- Existing composite foreign key enforces same-owner assignment too.
    IF p_list_id IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM public.task_lists AS l
           WHERE l.id = p_list_id AND l.owner_id = v_owner
       ) THEN
        RAISE EXCEPTION 'Invalid list selection'
            USING ERRCODE = '22023';
    END IF;

    -- Exactly one UPDATE, one version increment, one transaction.
    -- Status and completed_at are intentionally left unchanged.
    UPDATE public.tasks
    SET title = v_title,
        description = p_description,
        priority = p_priority,
        planned_date = p_planned_date,
        due_date = p_due_date,
        list_id = p_list_id,
        version = version + 1,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_task_id
      AND owner_id = v_owner
      AND version = p_expected_version
    RETURNING version INTO v_new_version;

    IF v_new_version IS NULL THEN
        RAISE EXCEPTION 'Task changed or unavailable'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_new_version;
END;
$$;

REVOKE ALL ON FUNCTION public.save_task_atomic(
    uuid, bigint, text, text, text, date, date, uuid
) FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.save_task_atomic(
    uuid, bigint, text, text, text, date, date, uuid
) TO authenticated;

COMMIT;
