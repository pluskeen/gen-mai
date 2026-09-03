-- ============================================================
-- Migration: 初始化族谱数据表结构及 RLS 策略
-- ============================================================

-- ── trees ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.trees (
  id         text        PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "trees_owner_all"
  ON public.trees FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── members ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.members (
  id          bigint      PRIMARY KEY,
  tree_id     text        NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  user_id     uuid        NOT NULL REFERENCES auth.users(id)   ON DELETE CASCADE,
  name        text,
  gender      text,
  birth_year  int,
  death_year  int,
  bio         text,
  birth_date  text,
  death_date  text,
  is_deceased boolean     NOT NULL DEFAULT false,
  avatar      text,
  phones      jsonb       NOT NULL DEFAULT '[]',
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members_owner_all"
  ON public.members FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── relationships ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.relationships (
  id            bigint      PRIMARY KEY,
  tree_id       text        NOT NULL REFERENCES public.trees(id)   ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id)     ON DELETE CASCADE,
  member_id     bigint      NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  related_id    bigint      NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  relation_type text        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.relationships ENABLE ROW LEVEL SECURITY;

CREATE POLICY "relationships_owner_all"
  ON public.relationships FOR ALL TO authenticated
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ── updated_at 自动更新触发器 ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trees_updated_at
  BEFORE UPDATE ON public.trees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER members_updated_at
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
