-- ============================================================
-- Migration: members 表新增配偶入族相关字段
-- ============================================================

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS is_spouse_member      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS biological_child_ids  jsonb   NOT NULL DEFAULT '[]';
