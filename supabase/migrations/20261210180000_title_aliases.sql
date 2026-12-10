-- 家谱称谓别名 title_aliases；移除 kinship_mode（增量迁移，可重复执行）

BEGIN;

ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS title_aliases jsonb NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.trees.title_aliases IS '按 relationCode 的家谱称谓别名';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trees_title_aliases_object_check'
  ) THEN
    ALTER TABLE public.trees
      ADD CONSTRAINT trees_title_aliases_object_check
      CHECK (jsonb_typeof(title_aliases) = 'object');
  END IF;
END $$;

ALTER TABLE public.trees DROP COLUMN IF EXISTS kinship_mode;

CREATE OR REPLACE FUNCTION public.set_trees_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  content_changed boolean;
BEGIN
  content_changed :=
       OLD.name IS DISTINCT FROM NEW.name
    OR OLD.title_aliases IS DISTINCT FROM NEW.title_aliases
    OR OLD.marriage_policy IS DISTINCT FROM NEW.marriage_policy
    OR OLD.user_id IS DISTINCT FROM NEW.user_id
    OR NEW.updated_at IS DISTINCT FROM OLD.updated_at;

  IF content_changed THEN
    IF NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at THEN
      NEW.updated_at := now();
    END IF;
  ELSE
    NEW.updated_at := OLD.updated_at;
  END IF;

  RETURN NEW;
END;
$$;

-- p_tree：{ id, name, title_aliases, date_calendar, marriage_policy }
CREATE OR REPLACE FUNCTION public.push_tree(
  p_tree                jsonb,
  p_members             jsonb,
  p_relationships       jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_tree_id    text := p_tree->>'id';
  v_updated_at timestamptz;
  v_member_ids bigint[];
  v_rels       jsonb;
  v_rel_ids    bigint[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF v_tree_id IS NULL OR v_tree_id = '' THEN
    RAISE EXCEPTION 'tree id is required' USING ERRCODE = '22023';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    UPDATE trees SET
      name            = p_tree->>'name',
      title_aliases   = COALESCE(p_tree->'title_aliases', '{}'::jsonb),
      date_calendar   = COALESCE(p_tree->>'date_calendar', 'solar'),
      marriage_policy = COALESCE(p_tree->>'marriage_policy', 'plural'),
      updated_at      = now()
    WHERE id = v_tree_id AND updated_at = p_expected_updated_at
    RETURNING updated_at INTO v_updated_at;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'sync conflict' USING ERRCODE = 'GM409';
    END IF;
  ELSE
    INSERT INTO trees (id, user_id, name, title_aliases, date_calendar, marriage_policy, updated_at)
    VALUES (
      v_tree_id, v_uid, p_tree->>'name',
      COALESCE(p_tree->'title_aliases', '{}'::jsonb),
      COALESCE(p_tree->>'date_calendar', 'solar'),
      COALESCE(p_tree->>'marriage_policy', 'plural'),
      now()
    )
    ON CONFLICT (id) DO UPDATE SET
      name            = EXCLUDED.name,
      title_aliases   = EXCLUDED.title_aliases,
      date_calendar   = EXCLUDED.date_calendar,
      marriage_policy = EXCLUDED.marriage_policy,
      updated_at      = EXCLUDED.updated_at
    RETURNING updated_at INTO v_updated_at;
  END IF;

  INSERT INTO members (
    tree_id, id, user_id, name, gender, birth_date, death_date, birth_date_lunar, death_date_lunar,
    is_deceased, avatar, phones, notes, is_spouse_member, attrs, created_at, updated_at
  )
  SELECT DISTINCT ON (m.id)
    v_tree_id, m.id, v_uid, m.name, m.gender, m.birth_date, m.death_date, m.birth_date_lunar, m.death_date_lunar,
    COALESCE(m.is_deceased, false), m.avatar, COALESCE(m.phones, '[]'), m.notes,
    COALESCE(m.is_spouse_member, false), COALESCE(m.attrs, '{}'),
    COALESCE(m.created_at, now()), COALESCE(m.updated_at, now())
  FROM jsonb_to_recordset(COALESCE(p_members, '[]')) AS m(
    id bigint, name text, gender text, birth_date text, death_date text,
    birth_date_lunar text, death_date_lunar text, is_deceased boolean, avatar text,
    phones jsonb, notes text, is_spouse_member boolean, attrs jsonb,
    created_at timestamptz, updated_at timestamptz
  )
  WHERE m.id IS NOT NULL
  ORDER BY m.id
  ON CONFLICT (tree_id, id) DO UPDATE SET
    name                 = EXCLUDED.name,
    gender               = EXCLUDED.gender,
    birth_date           = EXCLUDED.birth_date,
    death_date           = EXCLUDED.death_date,
    birth_date_lunar     = EXCLUDED.birth_date_lunar,
    death_date_lunar     = EXCLUDED.death_date_lunar,
    is_deceased          = EXCLUDED.is_deceased,
    avatar               = EXCLUDED.avatar,
    phones               = EXCLUDED.phones,
    notes                = EXCLUDED.notes,
    is_spouse_member     = EXCLUDED.is_spouse_member,
    attrs                = EXCLUDED.attrs,
    updated_at           = EXCLUDED.updated_at;

  v_member_ids := ARRAY(
    SELECT (e->>'id')::bigint FROM jsonb_array_elements(COALESCE(p_members, '[]')) e WHERE e->>'id' IS NOT NULL
  );

  v_rels := COALESCE((
    SELECT jsonb_agg(to_jsonb(y))
    FROM (
      SELECT DISTINCT ON (x.member_id, x.related_id, x.relation_type) x.*
      FROM (
        SELECT DISTINCT ON (r.id) r.*
        FROM jsonb_to_recordset(COALESCE(p_relationships, '[]')) AS r(
          id bigint, member_id bigint, related_id bigint, relation_type text, attrs jsonb, created_at timestamptz
        )
        WHERE r.id IS NOT NULL
          AND r.member_id = ANY (v_member_ids)
          AND r.related_id = ANY (v_member_ids)
          AND r.member_id <> r.related_id
        ORDER BY r.id
      ) x
      ORDER BY x.member_id, x.related_id, x.relation_type, x.id
    ) y
  ), '[]');
  v_rel_ids := ARRAY(SELECT (e->>'id')::bigint FROM jsonb_array_elements(v_rels) e);

  DELETE FROM relationships
  WHERE tree_id = v_tree_id AND id <> ALL (v_rel_ids);

  DELETE FROM members
  WHERE tree_id = v_tree_id AND id <> ALL (v_member_ids);

  INSERT INTO relationships (tree_id, id, user_id, member_id, related_id, relation_type, attrs, created_at)
  SELECT v_tree_id, r.id, v_uid, r.member_id, r.related_id, r.relation_type,
         COALESCE(r.attrs, '{}'), COALESCE(r.created_at, now())
  FROM jsonb_to_recordset(v_rels) AS r(
    id bigint, member_id bigint, related_id bigint, relation_type text, attrs jsonb, created_at timestamptz
  )
  ON CONFLICT (tree_id, id) DO UPDATE SET
    member_id     = EXCLUDED.member_id,
    related_id    = EXCLUDED.related_id,
    relation_type = EXCLUDED.relation_type,
    attrs         = EXCLUDED.attrs;

  RETURN v_updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.push_tree(jsonb, jsonb, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.push_tree(jsonb, jsonb, jsonb, timestamptz) TO authenticated;

COMMIT;