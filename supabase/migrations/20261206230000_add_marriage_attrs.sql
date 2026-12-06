-- 多段婚姻 / 非婚生子女支持（增量迁移，可重复执行，可单独在 SQL Editor 执行）
-- trees.marriage_policy：plural=允许多段婚姻并存，monogamy=严格一夫一妻（多段存续仅提示）
-- relationships.attrs：关系附加属性（jsonb 对象）
--   婚姻边（spouse / divorced / partner）：kind 名分、orderBy 各方婚序、startDate、endDate、endReason
--   亲子边（son / daughter / adopted_*）：otherParentId 另一方亲生父/母、legitimacy 婚生性覆盖
-- 旧数据（remarried、members.biological_child_ids）由客户端加载时归一化，此处不改写

ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS marriage_policy text NOT NULL DEFAULT 'plural';

COMMENT ON COLUMN public.trees.marriage_policy IS '婚姻制度：plural=允许多段并存，monogamy=严格一夫一妻';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trees_marriage_policy_check'
  ) THEN
    ALTER TABLE public.trees
      ADD CONSTRAINT trees_marriage_policy_check
      CHECK (marriage_policy IN ('plural', 'monogamy'));
  END IF;
END $$;

ALTER TABLE public.relationships
  ADD COLUMN IF NOT EXISTS attrs jsonb NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.relationships.attrs IS '关系附加属性：婚姻边存名分/婚序/起止，亲子边存另一方亲生父母/婚生性';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'relationships_attrs_object_check'
  ) THEN
    ALTER TABLE public.relationships
      ADD CONSTRAINT relationships_attrs_object_check
      CHECK (jsonb_typeof(attrs) = 'object');
  END IF;
END $$;

-- marriage_policy 属于族谱内容，变更需抬高 trees.updated_at（同步版本号）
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
