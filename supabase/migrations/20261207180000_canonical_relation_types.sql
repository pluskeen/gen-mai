-- 关系改为与性别无关的单一存法（增量迁移，可重复执行，可单独在 SQL Editor 执行）
--
-- 亲子只存「父母 → 子女」一条（child / adopted_child），兄弟姐妹只存一条 sibling（长幼在 attrs.elderId），
-- 婚姻为 spouse / divorced / partner；父 / 母 / 兄 / 弟等称谓一律由成员性别推导。
-- 旧格式（father / son / elder_brother / remarried …）不再兼容：
--
-- 1. 清空全部族谱数据（trees 及级联的 members / relationships）
-- 2. 重建 push_tree()（不再写 biological_child_ids）
-- 3. 删除已弃用的 members.biological_child_ids
-- 4. relationships.relation_type 限定为新类型
--
-- 须先执行本文件，再发布对应前端版本；Edge Function share-tree 需同步重新部署。

BEGIN;

-- ── 1. 清空族谱数据 ────────────────────────────────────────
TRUNCATE public.trees CASCADE;

-- ── 2. 推送函数 ────────────────────────────────────────────
-- p_tree：{ id, name, kinship_mode, date_calendar, marriage_policy }
-- p_members / p_relationships：snake_case 行数组（不含 tree_id / user_id，由函数补齐）
-- p_expected_updated_at：乐观锁基准；非 NULL 且云端 updated_at 已变化时抛 SQLSTATE GM409
-- 以调用者身份执行（SECURITY INVOKER），RLS 照常生效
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
      kinship_mode    = COALESCE(p_tree->>'kinship_mode', 'default'),
      date_calendar   = COALESCE(p_tree->>'date_calendar', 'solar'),
      marriage_policy = COALESCE(p_tree->>'marriage_policy', 'plural'),
      updated_at      = now()
    WHERE id = v_tree_id AND updated_at = p_expected_updated_at
    RETURNING updated_at INTO v_updated_at;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'sync conflict' USING ERRCODE = 'GM409';
    END IF;
  ELSE
    INSERT INTO trees (id, user_id, name, kinship_mode, date_calendar, marriage_policy, updated_at)
    VALUES (
      v_tree_id, v_uid, p_tree->>'name',
      COALESCE(p_tree->>'kinship_mode', 'default'),
      COALESCE(p_tree->>'date_calendar', 'solar'),
      COALESCE(p_tree->>'marriage_policy', 'plural'),
      now()
    )
    ON CONFLICT (id) DO UPDATE SET
      name            = EXCLUDED.name,
      kinship_mode    = EXCLUDED.kinship_mode,
      date_calendar   = EXCLUDED.date_calendar,
      marriage_policy = EXCLUDED.marriage_policy,
      updated_at      = EXCLUDED.updated_at
    RETURNING updated_at INTO v_updated_at;
  END IF;

  -- members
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

  -- 待写入的关系：两端都在本次成员中、非自环；同 id / 同一条关系只取一条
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

-- ── 3. 删除已弃用列 ────────────────────────────────────────
ALTER TABLE public.members DROP COLUMN IF EXISTS biological_child_ids;

-- ── 4. 关系类型约束 ────────────────────────────────────────
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_type_check;
ALTER TABLE public.relationships
  ADD CONSTRAINT relationships_type_check
  CHECK (relation_type IN ('child', 'adopted_child', 'sibling', 'spouse', 'divorced', 'partner'));

COMMENT ON COLUMN public.relationships.attrs IS '关系附加属性：婚姻边存名分/婚序，亲子边存另一方父母/婚生性，兄弟姐妹边存长者 elderId';

COMMIT;
