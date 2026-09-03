-- Migration: 分享密码与访问统计支持
-- 2026-06-04

ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS share_password_hash text,
  ADD COLUMN IF NOT EXISTS share_failed_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS share_blocked_until timestamptz,
  ADD COLUMN IF NOT EXISTS share_access_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS share_last_accessed_at timestamptz;

COMMENT ON COLUMN public.trees.share_password_hash IS '分享访问密码的 SHA-256 哈希（hex），NULL 表示无需密码';
COMMENT ON COLUMN public.trees.share_failed_attempts IS '连续密码失败次数';
COMMENT ON COLUMN public.trees.share_blocked_until IS '密码输错达到阈值后的临时封禁截止时间';
COMMENT ON COLUMN public.trees.share_access_count IS '分享链接成功访问次数';
COMMENT ON COLUMN public.trees.share_last_accessed_at IS '分享链接最近一次成功访问时间';
