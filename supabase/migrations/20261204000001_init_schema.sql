-- ============================================================
-- 全量初始化（可重复执行）
-- 丢弃旧业务表后，按当前代码重建 schema。
-- 在 Supabase Dashboard → SQL Editor 一次性执行本文件即可。
--
-- 不含：anon 直读分享策略（已改 Edge Function share-tree）
-- 不含：admin_accounts / admin_operation_logs（旧管理端残留，本仓库不再维护）
-- 不含：members.bio / birth_year / death_year（已废弃，统一用 notes + birth_date/death_date）
-- ============================================================

-- ── 清理旧对象 ───────────────────────────────────────────────
DROP TABLE IF EXISTS public.relationships CASCADE;
DROP TABLE IF EXISTS public.members CASCADE;
DROP TABLE IF EXISTS public.trees CASCADE;
DROP TABLE IF EXISTS public.feedback CASCADE;

DROP FUNCTION IF EXISTS public.set_trees_updated_at() CASCADE;
DROP FUNCTION IF EXISTS public.push_tree(jsonb, jsonb, jsonb, timestamptz);
DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;

-- ── trees ────────────────────────────────────────────────────
CREATE TABLE public.trees (
  id                      text        PRIMARY KEY,
  user_id                 uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name                    text        NOT NULL,
  title_aliases           jsonb       NOT NULL DEFAULT '{}'
                          CONSTRAINT trees_title_aliases_object_check
                          CHECK (jsonb_typeof(title_aliases) = 'object'),
  date_calendar           text        NOT NULL DEFAULT 'solar'
                          CHECK (date_calendar IN ('solar', 'lunar')),
  marriage_policy         text        NOT NULL DEFAULT 'plural'
                          CONSTRAINT trees_marriage_policy_check
                          CHECK (marriage_policy IN ('plural', 'monogamy')),
  -- 只读分享（由 Edge Function share-tree 消费；前端经 RLS 仅所有者可改）
  share_token             text        UNIQUE,
  share_expires_at        timestamptz,
  hidden_fields           text[]      NOT NULL DEFAULT '{}',
  share_password_hash     text,
  share_failed_attempts   integer     NOT NULL DEFAULT 0,
  share_blocked_until     timestamptz,
  share_access_count      integer     NOT NULL DEFAULT 0,
  share_last_accessed_at  timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.trees.title_aliases IS '按 relationCode 的家谱称谓别名';
COMMENT ON COLUMN public.trees.date_calendar IS '族谱日期显示/输入偏好：solar=公历，lunar=农历';
COMMENT ON COLUMN public.trees.marriage_policy IS '婚姻制度：plural=允许多段并存，monogamy=严格一夫一妻';
COMMENT ON COLUMN public.trees.share_token IS '只读分享 token；NULL 表示未开启分享';
COMMENT ON COLUMN public.trees.share_expires_at IS '分享过期时间；NULL 表示永久';
COMMENT ON COLUMN public.trees.hidden_fields IS '分享时隐藏字段，如 phones/birthDate/notes';
COMMENT ON COLUMN public.trees.share_password_hash IS '分享访问密码 SHA-256 hex；NULL 表示无密码';
COMMENT ON COLUMN public.trees.updated_at IS '族谱数据版本时间戳；分享元数据变更不应抬高此值';

CREATE INDEX trees_user_id_idx ON public.trees (user_id);

ALTER TABLE public.trees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "trees_owner_all"
  ON public.trees FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── members ──────────────────────────────────────────────────
-- id 由客户端生成数字（bigint），只需在族谱内唯一，主键为 (tree_id, id)
CREATE TABLE public.members (
  id                    bigint      NOT NULL,
  tree_id               text        NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  user_id               uuid        NOT NULL REFERENCES auth.users(id)   ON DELETE CASCADE,
  name                  text,
  gender                text,
  birth_date            text,
  death_date            text,
  birth_date_lunar      text,   -- 农历出生原文兜底
  death_date_lunar      text,   -- 农历去世原文兜底
  is_deceased           boolean     NOT NULL DEFAULT false,
  avatar                text,
  phones                jsonb       NOT NULL DEFAULT '[]',
  notes                 text,
  is_spouse_member      boolean     NOT NULL DEFAULT false,
  attrs                 jsonb       NOT NULL DEFAULT '{}'
                        CONSTRAINT members_attrs_object_check
                        CHECK (jsonb_typeof(attrs) = 'object'),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT members_pkey PRIMARY KEY (tree_id, id)
);

COMMENT ON COLUMN public.members.birth_date_lunar IS '农历出生原文兜底（与 birth_date 公历并存）';
COMMENT ON COLUMN public.members.death_date_lunar IS '农历去世原文兜底（与 death_date 公历并存）';
COMMENT ON COLUMN public.members.attrs IS '成员扩展属性（jsonb 对象），新增成员字段优先放这里';

CREATE INDEX members_user_id_idx ON public.members (user_id);

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members_owner_all"
  ON public.members FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── relationships ────────────────────────────────────────────
-- 两端成员必须在同一族谱；同一族谱内同一条关系（两端 + 类型）不重复
CREATE TABLE public.relationships (
  id            bigint      NOT NULL,
  tree_id       text        NOT NULL REFERENCES public.trees(id)   ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id)     ON DELETE CASCADE,
  member_id     bigint      NOT NULL,
  related_id    bigint      NOT NULL,
  relation_type text        NOT NULL,
  attrs         jsonb       NOT NULL DEFAULT '{}'
                CONSTRAINT relationships_attrs_object_check
                CHECK (jsonb_typeof(attrs) = 'object'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT relationships_pkey PRIMARY KEY (tree_id, id),
  CONSTRAINT relationships_member_fkey
    FOREIGN KEY (tree_id, member_id)  REFERENCES public.members (tree_id, id) ON DELETE CASCADE,
  CONSTRAINT relationships_related_fkey
    FOREIGN KEY (tree_id, related_id) REFERENCES public.members (tree_id, id) ON DELETE CASCADE,
  CONSTRAINT relationships_not_self_check CHECK (member_id <> related_id),
  -- 亲子只存「父母 → 子女」，兄弟姐妹只存一条，称谓由成员性别推导
  CONSTRAINT relationships_type_check
    CHECK (relation_type IN ('child', 'adopted_child', 'sibling', 'spouse', 'divorced', 'partner')),
  -- 延迟到事务提交时检查：push_tree 整体替换关系时，中间状态允许暂时重复
  CONSTRAINT relationships_edge_unique
    UNIQUE (tree_id, member_id, related_id, relation_type) DEFERRABLE INITIALLY DEFERRED
);

COMMENT ON COLUMN public.relationships.attrs IS '关系附加属性：婚姻边存婚序 orderBy、离婚日期 divorceDate / divorceDateLunar，亲子边存另一方父母 otherParentId，兄弟姐妹边存长者 elderId';

CREATE INDEX relationships_user_id_idx ON public.relationships (user_id);

ALTER TABLE public.relationships ENABLE ROW LEVEL SECURITY;

CREATE POLICY "relationships_owner_all"
  ON public.relationships FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── feedback（意见反馈，匿名/登录均可写入，不可读）────────────
CREATE TABLE public.feedback (
  id         bigserial    PRIMARY KEY,
  nickname   text,
  content    text         NOT NULL,
  created_at timestamptz  NOT NULL DEFAULT now()
);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

-- 登录后 role 为 authenticated，需同时放开，否则已登录用户无法提交反馈
CREATE POLICY "feedback_insert_anon"
  ON public.feedback FOR INSERT TO anon
  WITH CHECK (true);

CREATE POLICY "feedback_insert_authenticated"
  ON public.feedback FOR INSERT TO authenticated
  WITH CHECK (true);

-- ── updated_at 触发器 ────────────────────────────────────────
-- members：任意更新抬高 updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER members_updated_at
  BEFORE UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- trees：仅数据相关列变更抬高版本；分享元数据/访问统计保持旧 updated_at。
-- 客户端显式写入 updated_at（同步乐观锁）时予以保留。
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

CREATE TRIGGER trees_updated_at
  BEFORE UPDATE ON public.trees
  FOR EACH ROW
  EXECUTE FUNCTION public.set_trees_updated_at();

-- ── push_tree：整棵族谱原子写入（前端同步唯一写入口）─────────
-- p_tree：{ id, name, title_aliases, date_calendar, marriage_policy }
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
