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
DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;

-- ── trees ────────────────────────────────────────────────────
CREATE TABLE public.trees (
  id                      text        PRIMARY KEY,
  user_id                 uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name                    text        NOT NULL,
  kinship_mode            text        NOT NULL DEFAULT 'default',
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

COMMENT ON COLUMN public.trees.kinship_mode IS '称呼显示模式';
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
-- id 由客户端生成数字（bigint），与本地 treeStore 一致
CREATE TABLE public.members (
  id                    bigint      PRIMARY KEY,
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
  biological_child_ids  jsonb       NOT NULL DEFAULT '[]',  -- 已弃用：仅兼容旧数据，客户端改用 relationships.attrs.otherParentId
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX members_tree_id_idx ON public.members (tree_id);
CREATE INDEX members_user_id_idx ON public.members (user_id);

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members_owner_all"
  ON public.members FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── relationships ────────────────────────────────────────────
CREATE TABLE public.relationships (
  id            bigint      PRIMARY KEY,
  tree_id       text        NOT NULL REFERENCES public.trees(id)   ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id)     ON DELETE CASCADE,
  member_id     bigint      NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  related_id    bigint      NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  relation_type text        NOT NULL,
  attrs         jsonb       NOT NULL DEFAULT '{}'
                CONSTRAINT relationships_attrs_object_check
                CHECK (jsonb_typeof(attrs) = 'object'),
  created_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.relationships.attrs IS '关系附加属性：婚姻边存名分/婚序/起止，亲子边存另一方亲生父母/婚生性';

CREATE INDEX relationships_tree_id_idx ON public.relationships (tree_id);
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
    OR OLD.kinship_mode IS DISTINCT FROM NEW.kinship_mode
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
