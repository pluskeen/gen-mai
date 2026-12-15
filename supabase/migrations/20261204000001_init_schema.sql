-- ============================================================
-- 全量初始化（可重复执行）
-- 丢弃旧业务表后，按当前代码重建 schema。
-- 在 Supabase Dashboard → SQL Editor 一次性执行本文件即可。
--
-- 不含：anon 直读分享策略（已改 Edge Function share-tree）
-- 不含：admin_accounts / admin_operation_logs（旧管理端残留，本仓库不再维护）
-- 不含：members.bio / birth_year / death_year（已废弃，统一用 notes + birth_date/death_date）
--
-- 含协作：tree_collaborators / tree_invites、can_*、归属触发器
-- 正式树（trees / members / relationships）只接受 owner 经 push_tree 发布；
-- 协作者改动一律走变更包 tree_change_submissions / tree_change_items，
-- 由 owner 审合后写入本机再 push（Edge Function tree-changes 独占读写）。
-- 协作写路径另需部署 Edge Function invite-tree / tree-changes
-- ============================================================

-- ── 清理旧对象 ───────────────────────────────────────────────
DROP TABLE IF EXISTS public.tree_change_items CASCADE;
DROP TABLE IF EXISTS public.tree_change_submissions CASCADE;
DROP TABLE IF EXISTS public.tree_invites CASCADE;
DROP TABLE IF EXISTS public.tree_collaborators CASCADE;
DROP TABLE IF EXISTS public.relationships CASCADE;
DROP TABLE IF EXISTS public.members CASCADE;
DROP TABLE IF EXISTS public.trees CASCADE;
DROP TABLE IF EXISTS public.feedback CASCADE;

DROP FUNCTION IF EXISTS public.push_tree(jsonb, jsonb, jsonb, timestamptz);
DROP FUNCTION IF EXISTS public.validate_tree_payload(jsonb, jsonb);
DROP FUNCTION IF EXISTS public.can_edit_tree(text);
DROP FUNCTION IF EXISTS public.can_read_tree(text);
DROP FUNCTION IF EXISTS public.tree_my_role(text);
DROP FUNCTION IF EXISTS public.is_tree_owner(text);
DROP FUNCTION IF EXISTS public.trees_force_owner() CASCADE;
DROP FUNCTION IF EXISTS public.members_force_owner() CASCADE;
DROP FUNCTION IF EXISTS public.relationships_force_owner() CASCADE;
DROP FUNCTION IF EXISTS public.set_trees_updated_at() CASCADE;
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
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.trees.title_aliases IS '按 relationCode 的家谱称谓别名';
COMMENT ON COLUMN public.trees.date_calendar IS '族谱日期显示/输入偏好：solar=公历，lunar=农历';
COMMENT ON COLUMN public.trees.marriage_policy IS '婚姻制度：plural=允许多段并存，monogamy=严格一夫一妻';
COMMENT ON COLUMN public.trees.updated_at IS '族谱数据版本时间戳；分享元数据变更不应抬高此值';

CREATE INDEX trees_user_id_idx ON public.trees (user_id);

-- ── tree_share_settings：只读分享配置（拆表，避免列级泄露）──────
-- 为什么独立成表：PostgREST 无法按行限制列，trees 一旦对协作者开放 SELECT，
-- share_password_hash / share_token 就会一起被读走。拆表后整表 REVOKE，
-- 仅 Edge Function（service_role）与此处 SECURITY DEFINER RPC 可访问。
CREATE TABLE IF NOT EXISTS public.tree_share_settings (
  tree_id          text        PRIMARY KEY REFERENCES public.trees(id) ON DELETE CASCADE,
  token            text        UNIQUE,
  expires_at       timestamptz,
  hidden_fields    text[]      NOT NULL DEFAULT '{}',
  password_hash    text,
  failed_attempts  integer     NOT NULL DEFAULT 0,
  blocked_until    timestamptz,
  access_count     integer     NOT NULL DEFAULT 0,
  last_accessed_at timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tree_share_settings IS '族谱只读分享配置；含 token 与密码哈希，仅 service_role 可读写';
COMMENT ON COLUMN public.tree_share_settings.token IS '只读分享 token；NULL 表示未开启分享';
COMMENT ON COLUMN public.tree_share_settings.expires_at IS '分享过期时间；NULL 表示永久';
COMMENT ON COLUMN public.tree_share_settings.hidden_fields IS '分享时隐藏字段，如 phones/birthDate/notes';
COMMENT ON COLUMN public.tree_share_settings.password_hash IS '分享访问密码 SHA-256 hex；NULL 表示无密码';

ALTER TABLE public.tree_share_settings ENABLE ROW LEVEL SECURITY;

-- 新表默认会被 Supabase 的 default privileges 授权给 anon / authenticated，
-- 必须显式收回：读分享走 Edge Function（service_role），owner 读写走下面的 RPC。
REVOKE ALL ON public.tree_share_settings FROM PUBLIC, anon, authenticated;

ALTER TABLE public.trees ENABLE ROW LEVEL SECURITY;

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

-- ── tree_collaborators / tree_invites（协作）─────────────────
CREATE TABLE public.tree_collaborators (
  tree_id    text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'editor' CHECK (role = 'editor'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tree_id, user_id)
);

CREATE TABLE public.tree_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id     text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  role        text NOT NULL DEFAULT 'editor' CHECK (role = 'editor'),
  created_by  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tree_collaborators_user_id_idx ON public.tree_collaborators (user_id);
CREATE INDEX tree_invites_tree_id_idx ON public.tree_invites (tree_id);
CREATE INDEX tree_invites_token_idx ON public.tree_invites (token);

COMMENT ON TABLE public.tree_collaborators IS '族谱协作者（不含 owner；owner 为 trees.user_id）';
COMMENT ON TABLE public.tree_invites IS '协作邀请链接；一链多人，有效性看 expires_at / revoked_at';

ALTER TABLE public.tree_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tree_invites ENABLE ROW LEVEL SECURITY;

-- ── tree_change_submissions / tree_change_items（变更审合）──────
-- 正式树只接受 owner 发布；协作者的改动先落这里，由 owner 逐条/整包审合。
-- 读写全部走 Edge Function tree-changes（service_role），故整表 REVOKE，
-- 仅 author 能读自己的提交需在前端经 Edge 取，不开放直读，避免互看他人包。
CREATE TABLE public.tree_change_submissions (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id             text        NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  author_id           uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  based_on_updated_at timestamptz NOT NULL,
  status              text        NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'partial', 'accepted', 'rejected', 'withdrawn')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz
);

CREATE TABLE public.tree_change_items (
  id                 uuid   PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id      uuid   NOT NULL REFERENCES public.tree_change_submissions(id) ON DELETE CASCADE,
  sort_index         integer NOT NULL DEFAULT 0,
  kind               text   NOT NULL
                     CHECK (kind IN ('member_add', 'member_update', 'member_delete',
                                     'relation_add', 'relation_update', 'relation_delete',
                                     'alias_update')),
  target_member_id   bigint,
  target_relation_id bigint,
  before             jsonb  NOT NULL DEFAULT '{}',
  after              jsonb  NOT NULL,
  status             text   NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'accepted', 'rejected', 'conflict')),
  resolve_note       text,
  resolved_at        timestamptz
);

CREATE INDEX tree_change_submissions_author_idx
  ON public.tree_change_submissions (tree_id, author_id, created_at DESC);
CREATE INDEX tree_change_items_submission_idx
  ON public.tree_change_items (submission_id, sort_index);

COMMENT ON TABLE public.tree_change_submissions IS
  '协作者变更包：一次提交 = 相对某正式版（based_on_updated_at）的一组改动；正式树不因此变动';
COMMENT ON TABLE public.tree_change_items IS
  '变更包条目：最小可接受粒度（一成员/一关系/一别名）；before 用于应用前冲突判定';
COMMENT ON COLUMN public.tree_change_items.before IS
  '应用前正式树中的原值（新增类为空对象）；与当前正式树不一致即判 conflict，禁止静默覆盖';
COMMENT ON COLUMN public.tree_change_items.status IS
  'pending/accepted/rejected/conflict；conflict 非终态，可改判 rejected 或对齐后重试';

ALTER TABLE public.tree_change_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tree_change_items ENABLE ROW LEVEL SECURITY;

-- 与 tree_share_settings 同理：新表默认会被授权给 anon / authenticated，必须收回。
-- 唯一读写路径是 Edge Function tree-changes（service_role），不开放直连。
REVOKE ALL ON public.tree_change_submissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.tree_change_items       FROM PUBLIC, anon, authenticated;

-- ── feedback（意见反馈，匿名/登录均可写入，不可读）────────────
CREATE TABLE public.feedback (
  id         bigserial    PRIMARY KEY,
  nickname   text,
  content    text         NOT NULL,
  created_at timestamptz  NOT NULL DEFAULT now()
);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

CREATE POLICY "feedback_insert_anon"
  ON public.feedback FOR INSERT TO anon
  WITH CHECK (true);

CREATE POLICY "feedback_insert_authenticated"
  ON public.feedback FOR INSERT TO authenticated
  WITH CHECK (true);

-- ── 权限辅助函数（SECURITY DEFINER，防 RLS 递归）─────────────
CREATE OR REPLACE FUNCTION public.is_tree_owner(tid text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trees t
    WHERE t.id = tid AND t.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.tree_my_role(tid text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.trees t WHERE t.id = tid AND t.user_id = auth.uid()
    ) THEN 'owner'
    ELSE (
      SELECT c.role FROM public.tree_collaborators c
      WHERE c.tree_id = tid AND c.user_id = auth.uid()
      LIMIT 1
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_read_tree(tid text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_tree_owner(tid)
    OR EXISTS (
      SELECT 1 FROM public.tree_collaborators c
      WHERE c.tree_id = tid AND c.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_tree(tid text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- 正式树只接受 owner 发布；协作者改动走变更包，不在此函数语义内。
  -- 保留本函数是为了「能否打开编辑界面 / 提交变更包」这类只读判断，
  -- 不要用它作为 trees / members / relationships 的写策略。
  SELECT public.is_tree_owner(tid)
    OR EXISTS (
      SELECT 1 FROM public.tree_collaborators c
      WHERE c.tree_id = tid AND c.user_id = auth.uid()
    );
$$;

REVOKE ALL ON FUNCTION public.is_tree_owner(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tree_my_role(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_tree(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_edit_tree(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_tree_owner(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tree_my_role(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_tree(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_tree(text) TO authenticated;

-- ── RLS（按树 can_*；members/relationships 不按行上 user_id）──
CREATE POLICY "trees_select"
  ON public.trees FOR SELECT TO authenticated
  USING (public.can_read_tree(id));

CREATE POLICY "trees_insert"
  ON public.trees FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "trees_update"
  ON public.trees FOR UPDATE TO authenticated
  USING (public.is_tree_owner(id))
  WITH CHECK (public.is_tree_owner(id));

CREATE POLICY "trees_delete"
  ON public.trees FOR DELETE TO authenticated
  USING (public.is_tree_owner(id));

CREATE POLICY "members_select"
  ON public.members FOR SELECT TO authenticated
  USING (public.can_read_tree(tree_id));

CREATE POLICY "members_write"
  ON public.members FOR INSERT TO authenticated
  WITH CHECK (public.is_tree_owner(tree_id));

CREATE POLICY "members_update"
  ON public.members FOR UPDATE TO authenticated
  USING (public.is_tree_owner(tree_id))
  WITH CHECK (public.is_tree_owner(tree_id));

CREATE POLICY "members_delete"
  ON public.members FOR DELETE TO authenticated
  USING (public.is_tree_owner(tree_id));

CREATE POLICY "relationships_select"
  ON public.relationships FOR SELECT TO authenticated
  USING (public.can_read_tree(tree_id));

CREATE POLICY "relationships_write"
  ON public.relationships FOR INSERT TO authenticated
  WITH CHECK (public.is_tree_owner(tree_id));

CREATE POLICY "relationships_update"
  ON public.relationships FOR UPDATE TO authenticated
  USING (public.is_tree_owner(tree_id))
  WITH CHECK (public.is_tree_owner(tree_id));

CREATE POLICY "relationships_delete"
  ON public.relationships FOR DELETE TO authenticated
  USING (public.is_tree_owner(tree_id));

-- 本人可读自己的行；owner 可读全表。写操作走 Edge service role。
CREATE POLICY "tree_collaborators_select"
  ON public.tree_collaborators FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_tree_owner(tree_id)
  );

CREATE POLICY "tree_collaborators_delete_self"
  ON public.tree_collaborators FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_tree_owner(tree_id)
  );

CREATE POLICY "tree_invites_select_owner"
  ON public.tree_invites FOR SELECT TO authenticated
  USING (public.is_tree_owner(tree_id));

-- ── updated_at 触发器 ────────────────────────────────────────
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

-- ── 归属 / 敏感列触发器（字母序：force_owner 在 updated_at 之前）──
CREATE OR REPLACE FUNCTION public.trees_force_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.user_id := auth.uid();
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.user_id := OLD.user_id;
    IF auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM OLD.user_id THEN
      -- 非 owner：名称 / 称谓别名 / 婚姻 / 日期一律保留。
      -- title_aliases 纳入变更包（由 owner 审合后写入），协作者不得直写，
      -- 否则可绕过 reviewer 直接 PATCH trees。分享配置已拆到 tree_share_settings，
      -- 由 SECURITY DEFINER RPC 独占写入，此处不再涉及 share_* 列。
      NEW.name                   := OLD.name;
      NEW.title_aliases          := OLD.title_aliases;
      NEW.marriage_policy        := OLD.marriage_policy;
      NEW.date_calendar          := OLD.date_calendar;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trees_force_owner
  BEFORE INSERT OR UPDATE ON public.trees
  FOR EACH ROW
  EXECUTE FUNCTION public.trees_force_owner();

CREATE OR REPLACE FUNCTION public.members_force_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  SELECT user_id INTO v_owner FROM public.trees WHERE id = NEW.tree_id;
  IF v_owner IS NOT NULL THEN
    NEW.user_id := v_owner;
  ELSIF auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER members_force_owner
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.members_force_owner();

CREATE OR REPLACE FUNCTION public.relationships_force_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  SELECT user_id INTO v_owner FROM public.trees WHERE id = NEW.tree_id;
  IF v_owner IS NOT NULL THEN
    NEW.user_id := v_owner;
  ELSIF auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER relationships_force_owner
  BEFORE INSERT OR UPDATE ON public.relationships
  FOR EACH ROW
  EXECUTE FUNCTION public.relationships_force_owner();

-- ── push_tree：整棵族谱原子写入（正式树唯一写入口）──────────
-- p_tree：{ id, name, title_aliases, date_calendar, marriage_policy }
-- p_members / p_relationships：snake_case 行数组（不含 tree_id / user_id，由函数补齐）
-- p_expected_updated_at：乐观锁基准；非 NULL 且云端 updated_at 已变化时抛 SQLSTATE GM409
-- 仅 owner 可发布：非 owner 一律 42501，改走变更包（Edge tree-changes）由 owner 审合
--
-- SECURITY DEFINER：列级权限收回 trees.updated_at 后，SECURITY INVOKER 无法写该列。
-- 函数内部已做完整鉴权（auth.uid + is_tree_owner），提权不扩大攻击面。
-- 写入前调用 validate_tree_payload 拒绝脏数据（GT001–GT004），避免静默丢数据。
CREATE OR REPLACE FUNCTION public.validate_tree_payload(
  p_members       jsonb,
  p_relationships jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_member_ids   bigint[];
  v_dup_members  jsonb;
  v_bad_rels     jsonb;
  v_dup_rels     jsonb;
  v_self_rels    jsonb;
  v_problems     jsonb := '[]'::jsonb;
BEGIN
  -- 成员 id 集合（忽略 null）
  v_member_ids := ARRAY(
    SELECT (e->>'id')::bigint
    FROM jsonb_array_elements(COALESCE(p_members, '[]')) e
    WHERE e->>'id' IS NOT NULL
  );

  -- GT002：重复成员 id
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'count', cnt)), '[]'::jsonb)
    INTO v_dup_members
  FROM (
    SELECT id, count(*) AS cnt
    FROM unnest(v_member_ids) AS id
    GROUP BY id
    HAVING count(*) > 1
  ) d;
  IF jsonb_array_length(v_dup_members) > 0 THEN
    v_problems := v_problems || jsonb_build_object(
      'code', 'GT002',
      'message', '存在重复的成员 id',
      'items', v_dup_members
    );
  END IF;

  -- GT001：关系端点不存在于成员列表
  SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object(
           'relationId', r.id, 'memberId', r.member_id, 'relatedId', r.related_id
         )), '[]'::jsonb)
    INTO v_bad_rels
  FROM jsonb_to_recordset(COALESCE(p_relationships, '[]')) AS r(
         id bigint, member_id bigint, related_id bigint, relation_type text
       )
  WHERE r.id IS NOT NULL
    AND (
      r.member_id IS NULL
      OR r.related_id IS NULL
      OR NOT (r.member_id = ANY (v_member_ids))
      OR NOT (r.related_id = ANY (v_member_ids))
    );
  IF jsonb_array_length(v_bad_rels) > 0 THEN
    v_problems := v_problems || jsonb_build_object(
      'code', 'GT001',
      'message', '关系引用了不存在的成员',
      'items', v_bad_rels
    );
  END IF;

  -- GT004：关系两端相同（自己与自己）
  SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object('relationId', r.id)), '[]'::jsonb)
    INTO v_self_rels
  FROM jsonb_to_recordset(COALESCE(p_relationships, '[]')) AS r(
         id bigint, member_id bigint, related_id bigint, relation_type text
       )
  WHERE r.id IS NOT NULL AND r.member_id = r.related_id;
  IF jsonb_array_length(v_self_rels) > 0 THEN
    v_problems := v_problems || jsonb_build_object(
      'code', 'GT004',
      'message', '关系两端不能是同一成员',
      'items', v_self_rels
    );
  END IF;

  -- GT003：重复关系（同一对成员 + 同一类型，方向敏感）
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'memberId', member_id, 'relatedId', related_id,
           'relationType', relation_type, 'count', cnt
         )), '[]'::jsonb)
    INTO v_dup_rels
  FROM (
    SELECT r.member_id, r.related_id, r.relation_type, count(*) AS cnt
    FROM jsonb_to_recordset(COALESCE(p_relationships, '[]')) AS r(
           id bigint, member_id bigint, related_id bigint, relation_type text
         )
    WHERE r.id IS NOT NULL
      AND r.member_id IS NOT NULL
      AND r.related_id IS NOT NULL
      AND r.member_id <> r.related_id
    GROUP BY r.member_id, r.related_id, r.relation_type
    HAVING count(*) > 1
  ) d;
  IF jsonb_array_length(v_dup_rels) > 0 THEN
    v_problems := v_problems || jsonb_build_object(
      'code', 'GT003',
      'message', '存在重复关系',
      'items', v_dup_rels
    );
  END IF;

  RETURN v_problems;
END;
$$;

COMMENT ON FUNCTION public.validate_tree_payload(jsonb, jsonb) IS
  '校验族谱 payload 的结构不变量，返回问题数组（空数组表示通过）。供 push_tree 调用。';

REVOKE ALL ON FUNCTION public.validate_tree_payload(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_tree_payload(jsonb, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.push_tree(
  p_tree                jsonb,
  p_members             jsonb,
  p_relationships       jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid              uuid := auth.uid();
  v_tree_id          text := p_tree->>'id';
  v_owner            uuid;
  v_updated_at       timestamptz;
  v_member_ids       bigint[];
  v_rels             jsonb;
  v_rel_ids          bigint[];
  v_name             text;
  v_title_aliases    jsonb;
  v_date_calendar    text;
  v_marriage_policy  text;
  v_problems         jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF v_tree_id IS NULL OR v_tree_id = '' THEN
    RAISE EXCEPTION 'tree id is required' USING ERRCODE = '22023';
  END IF;

  -- ── 结构不变量校验（写入前，任何脏数据都不落库）──────────────
  v_problems := public.validate_tree_payload(p_members, p_relationships);
  IF jsonb_array_length(v_problems) > 0 THEN
    -- 用 22023 表达「数据非法」，detail 带结构化问题，前端可解析
    RAISE EXCEPTION 'tree payload is invalid'
      USING ERRCODE = '22023',
            DETAIL  = v_problems::text,
            HINT    = '前端应先修正校验问题再同步';
  END IF;

  SELECT user_id INTO v_owner FROM public.trees WHERE id = v_tree_id;

  IF v_owner IS NULL THEN
    -- 首次创建：调用者成为 owner
    v_owner := v_uid;
  ELSIF v_owner <> v_uid THEN
    -- 正式树只接受 owner 发布。协作者不在此写入，改走变更包（Edge tree-changes），
    -- 由 owner 审合后写入自己的本机再 push。
    RAISE EXCEPTION 'only tree owner can publish' USING ERRCODE = '42501';
  END IF;

  v_title_aliases := COALESCE(p_tree->'title_aliases', '{}'::jsonb);

  v_name := NULLIF(btrim(COALESCE(p_tree->>'name', '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'tree name is required' USING ERRCODE = '22023';
  END IF;
  v_date_calendar := COALESCE(p_tree->>'date_calendar', 'solar');
  v_marriage_policy := COALESCE(p_tree->>'marriage_policy', 'plural');

  IF p_expected_updated_at IS NOT NULL THEN
    -- 乐观锁：条件更新 + 版本由触发器单调推进（这里显式给 GREATEST 兜底）
    UPDATE trees SET
      title_aliases   = v_title_aliases,
      updated_at      = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
    WHERE id = v_tree_id AND updated_at = p_expected_updated_at
    RETURNING updated_at INTO v_updated_at;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'sync conflict' USING ERRCODE = 'GM409';
    END IF;
  ELSE
    INSERT INTO trees (id, user_id, name, title_aliases, date_calendar, marriage_policy, updated_at)
    VALUES (
      v_tree_id, v_owner, v_name, v_title_aliases, v_date_calendar, v_marriage_policy, clock_timestamp()
    )
    ON CONFLICT (id) DO UPDATE SET
      name            = EXCLUDED.name,
      title_aliases   = EXCLUDED.title_aliases,
      date_calendar   = EXCLUDED.date_calendar,
      marriage_policy = EXCLUDED.marriage_policy,
      updated_at      = GREATEST(clock_timestamp(), trees.updated_at + interval '1 microsecond')
    RETURNING updated_at INTO v_updated_at;
  END IF;

  INSERT INTO members (
    tree_id, id, user_id, name, gender, birth_date, death_date, birth_date_lunar, death_date_lunar,
    is_deceased, avatar, phones, notes, is_spouse_member, attrs, created_at, updated_at
  )
  SELECT DISTINCT ON (m.id)
    v_tree_id, m.id, v_owner, m.name, m.gender, m.birth_date, m.death_date, m.birth_date_lunar, m.death_date_lunar,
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

  -- 注意：走到这里时校验已通过，DISTINCT 不会再静默丢数据，
  -- 仅用于兜住数据库唯一约束（防御性保留）。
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
  SELECT v_tree_id, r.id, v_owner, r.member_id, r.related_id, r.relation_type,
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

-- ── 列级权限收敛（PostgREST 层唯一不可绕过的闸门）─────────────
-- 为什么必须显式 REVOKE：Supabase 的 default privileges 会把新表整表授权给
-- anon / authenticated。若不收回，协作者即使 RLS 只放行部分行，也无法阻止
-- 其 SELECT 到 trees.share_* / members 全列，或绕过 push_tree 直接写 members。
-- 结论：业务表的写权限全部收回，唯一写入口为 push_tree（SECURITY DEFINER）。
-- ── 3. trees 列级权限收敛 ────────────────────────────────────
-- anon 不读业务表（分享读路径走 Edge Function 的 service_role）
REVOKE ALL ON public.trees FROM anon;
REVOKE ALL ON public.members FROM anon;
REVOKE ALL ON public.relationships FROM anon;
REVOKE ALL ON public.tree_collaborators FROM anon;
REVOKE ALL ON public.tree_invites FROM anon;

-- SELECT：只暴露不含分享密钥的公开列
REVOKE SELECT ON public.trees FROM authenticated;
GRANT  SELECT (id, user_id, name, title_aliases, date_calendar, marriage_policy, created_at, updated_at)
  ON public.trees TO authenticated;

-- UPDATE：只允许可编辑的内容列；updated_at / share_* / user_id / created_at 收回
REVOKE UPDATE ON public.trees FROM authenticated;
GRANT  UPDATE (name, title_aliases, date_calendar, marriage_policy)
  ON public.trees TO authenticated;

-- members / relationships：写权限全部收回，唯一写入口为 push_tree（SECURITY DEFINER）
REVOKE INSERT, UPDATE, DELETE ON public.members       FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.relationships FROM authenticated;

-- TRUNCATE / TRIGGER / REFERENCES：RLS 不拦 TRUNCATE，客户端角色一律收回
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.trees              FROM anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.members            FROM anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.relationships      FROM anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.tree_collaborators FROM anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.tree_invites       FROM anon, authenticated;
-- ── 6. 分享配置 RPC（仅 owner）──────────────────────────────

CREATE OR REPLACE FUNCTION public.set_tree_share(
  p_tree_id          text,
  p_expires_in_days  integer DEFAULT NULL,
  p_hidden_fields    text[]  DEFAULT '{}',
  p_password_hash    text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_token   text;
  v_expires timestamptz;
  v_hidden  text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.is_tree_owner(p_tree_id) THEN
    RAISE EXCEPTION 'only tree owner can manage share' USING ERRCODE = '42501';
  END IF;
  IF p_expires_in_days IS NOT NULL AND p_expires_in_days <= 0 THEN
    RAISE EXCEPTION 'expires_in_days must be positive' USING ERRCODE = '22023';
  END IF;

  v_token   := gen_random_uuid()::text;
  v_expires := CASE
    WHEN p_expires_in_days IS NULL THEN NULL
    ELSE clock_timestamp() + make_interval(days => p_expires_in_days)
  END;
  v_hidden  := COALESCE(p_hidden_fields, '{}'::text[]);

  INSERT INTO public.tree_share_settings AS s (
    tree_id, token, expires_at, hidden_fields, password_hash,
    failed_attempts, blocked_until, access_count, last_accessed_at, updated_at
  )
  VALUES (
    p_tree_id, v_token, v_expires, v_hidden, p_password_hash,
    0, NULL, 0, NULL, now()
  )
  ON CONFLICT (tree_id) DO UPDATE SET
    token            = EXCLUDED.token,
    expires_at       = EXCLUDED.expires_at,
    hidden_fields    = EXCLUDED.hidden_fields,
    password_hash    = EXCLUDED.password_hash,
    failed_attempts  = 0,
    blocked_until    = NULL,
    access_count     = 0,
    last_accessed_at = NULL,
    updated_at       = now();

  RETURN jsonb_build_object(
    'token',        v_token,
    'expiresAt',    v_expires,
    'hiddenFields', v_hidden,
    'hasPassword',  p_password_hash IS NOT NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_tree_share(p_tree_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.is_tree_owner(p_tree_id) THEN
    RAISE EXCEPTION 'only tree owner can manage share' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.tree_share_settings WHERE tree_id = p_tree_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_tree_share(p_tree_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_row  public.tree_share_settings;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.is_tree_owner(p_tree_id) THEN
    RAISE EXCEPTION 'only tree owner can read share settings' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.tree_share_settings WHERE tree_id = p_tree_id;
  IF NOT FOUND OR v_row.token IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'token',          v_row.token,
    'expiresAt',      v_row.expires_at,
    'hiddenFields',   COALESCE(v_row.hidden_fields, '{}'),
    'hasPassword',    v_row.password_hash IS NOT NULL,
    'accessCount',    COALESCE(v_row.access_count, 0),
    'lastAccessedAt', v_row.last_accessed_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_tree_share(text, integer, text[], text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_tree_share(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_tree_share(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_tree_share(text, integer, text[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_tree_share(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_tree_share(text) TO authenticated;
