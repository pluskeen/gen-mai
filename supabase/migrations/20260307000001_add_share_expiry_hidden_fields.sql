-- Migration: 为分享链接添加有效期和隐藏字段列
-- 2026-03-07

ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS share_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS hidden_fields     text[] DEFAULT '{}';

COMMENT ON COLUMN public.trees.share_expires_at IS '分享链接的过期时间，NULL 表示永不过期';
COMMENT ON COLUMN public.trees.hidden_fields     IS '分享时隐藏的字段列表，如 ["phones","birthDate","notes"]';
