-- ============================================================
-- Migration: 关闭匿名直读表策略，改由 share-tree Edge Function 提供分享数据
-- ============================================================

DROP POLICY IF EXISTS "anon_read_shared_relationships" ON public.relationships;
DROP POLICY IF EXISTS "anon_read_shared_members" ON public.members;
DROP POLICY IF EXISTS "anon_read_shared_trees" ON public.trees;
