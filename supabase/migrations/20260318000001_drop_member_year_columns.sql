-- ============================================================
-- Migration: 删除 members 表冗余年份字段
-- ============================================================

ALTER TABLE public.members
  DROP COLUMN IF EXISTS birth_year,
  DROP COLUMN IF EXISTS death_year;
