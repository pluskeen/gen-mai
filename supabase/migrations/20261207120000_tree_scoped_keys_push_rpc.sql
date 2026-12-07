-- 族谱内主键 / 关系约束 / 成员扩展属性 / 原子推送（增量迁移，可重复执行，可单独在 SQL Editor 执行）
--
-- 1. members / relationships 主键改为 (tree_id, id)：id 只需在族谱内唯一，
--    「复制导入」等产生的同 id 成员不再跨族谱互相覆盖
-- 2. relationships：两端成员必须属于同一族谱；同一族谱内同一条关系（两端 + 类型）不重复；不允许自己连自己
-- 3. members.attrs：成员扩展属性（jsonb 对象），以后新增成员字段无需改表
-- 4. push_tree()：整棵族谱在一个事务内写入（含乐观锁），推送中途失败整体回滚
--
-- 第 1 步会删除已经损坏、无法满足新约束的关系行（两端不在同一族谱 / 自己连自己 / 完全重复），
-- 执行前可先运行 supabase/README.md 中的「迁移前检查」查询确认数量。
-- 须先执行本文件，再发布依赖 push_tree 的前端版本。

BEGIN;

-- ── 1. 清理无法满足新约束的关系 ─────────────────────────────
DELETE FROM public.relationships r
WHERE NOT EXISTS (SELECT 1 FROM public.members m WHERE m.id = r.member_id  AND m.tree_id = r.tree_id)
   OR NOT EXISTS (SELECT 1 FROM public.members m WHERE m.id = r.related_id AND m.tree_id = r.tree_id);

DELETE FROM public.relationships WHERE member_id = related_id;

DELETE FROM public.relationships r
USING public.relationships k
WHERE r.tree_id = k.tree_id
  AND r.member_id = k.member_id
  AND r.related_id = k.related_id
  AND r.relation_type = k.relation_type
  AND r.id > k.id;

-- ── 2. 主键 / 外键改为族谱内 ────────────────────────────────
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_member_id_fkey;
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_related_id_fkey;
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_member_fkey;
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_related_fkey;
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_edge_unique;
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_not_self_check;
ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_pkey;
ALTER TABLE public.members       DROP CONSTRAINT IF EXISTS members_pkey;

ALTER TABLE public.members       ADD CONSTRAINT members_pkey       PRIMARY KEY (tree_id, id);
ALTER TABLE public.relationships ADD CONSTRAINT relationships_pkey PRIMARY KEY (tree_id, id);

ALTER TABLE public.relationships
  ADD CONSTRAINT relationships_member_fkey
  FOREIGN KEY (tree_id, member_id) REFERENCES public.members (tree_id, id) ON DELETE CASCADE;
ALTER TABLE public.relationships
  ADD CONSTRAINT relationships_related_fkey
  FOREIGN KEY (tree_id, related_id) REFERENCES public.members (tree_id, id) ON DELETE CASCADE;

ALTER TABLE public.relationships
  ADD CONSTRAINT relationships_not_self_check CHECK (member_id <> related_id);

-- 延迟到事务提交时检查：push_tree 整体替换关系时，中间状态允许暂时重复
ALTER TABLE public.relationships
  ADD CONSTRAINT relationships_edge_unique
  UNIQUE (tree_id, member_id, related_id, relation_type) DEFERRABLE INITIALLY DEFERRED;

-- 已被主键 (tree_id, id) 的前缀覆盖
DROP INDEX IF EXISTS public.members_tree_id_idx;
DROP INDEX IF EXISTS public.relationships_tree_id_idx;

-- ── 3. members.attrs ───────────────────────────────────────
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS attrs jsonb NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.members.attrs IS '成员扩展属性（jsonb 对象），新增成员字段优先放这里';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'members_attrs_object_check'
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_attrs_object_check
      CHECK (jsonb_typeof(attrs) = 'object');
  END IF;
END $$;

-- ── 4. push_tree：整棵族谱原子写入 ─────────────────────────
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
    is_deceased, avatar, phones, notes, is_spouse_member, biological_child_ids, attrs, created_at, updated_at
  )
  SELECT DISTINCT ON (m.id)
    v_tree_id, m.id, v_uid, m.name, m.gender, m.birth_date, m.death_date, m.birth_date_lunar, m.death_date_lunar,
    COALESCE(m.is_deceased, false), m.avatar, COALESCE(m.phones, '[]'), m.notes,
    COALESCE(m.is_spouse_member, false), COALESCE(m.biological_child_ids, '[]'), COALESCE(m.attrs, '{}'),
    COALESCE(m.created_at, now()), COALESCE(m.updated_at, now())
  FROM jsonb_to_recordset(COALESCE(p_members, '[]')) AS m(
    id bigint, name text, gender text, birth_date text, death_date text,
    birth_date_lunar text, death_date_lunar text, is_deceased boolean, avatar text,
    phones jsonb, notes text, is_spouse_member boolean, biological_child_ids jsonb, attrs jsonb,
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
    biological_child_ids = EXCLUDED.biological_child_ids,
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

COMMIT;
