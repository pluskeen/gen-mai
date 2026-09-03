-- ============================================================
-- Migration: 添加称呼模式字段与只读分享 token 字段
-- ============================================================

-- ── trees 新增字段 ────────────────────────────────────────────

-- 称呼显示模式（对应 familyStore.kinshipMode）
ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS kinship_mode text NOT NULL DEFAULT 'default';

-- 只读分享 token（知道链接即可查看，NULL 表示未分享）
ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS share_token text UNIQUE;

-- ── 匿名只读 RLS 策略（供分享链接访问，无需登录）────────────────

-- 允许匿名读取 share_token 不为空的族谱元数据
CREATE POLICY "anon_read_shared_trees"
  ON public.trees FOR SELECT TO anon
  USING (share_token IS NOT NULL);

-- 允许匿名读取已分享族谱的成员
CREATE POLICY "anon_read_shared_members"
  ON public.members FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.trees
      WHERE trees.id = members.tree_id
        AND trees.share_token IS NOT NULL
    )
  );

-- 允许匿名读取已分享族谱的关系
CREATE POLICY "anon_read_shared_relationships"
  ON public.relationships FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.trees
      WHERE trees.id = relationships.tree_id
        AND trees.share_token IS NOT NULL
    )
  );
