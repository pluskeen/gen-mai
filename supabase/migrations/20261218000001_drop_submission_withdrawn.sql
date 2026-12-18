-- 去掉 tree_change_submissions.status = 'withdrawn'（产品不提供撤回）。
-- 存量 withdrawn 行归为 rejected，再重建 CHECK。
-- 须与 20261204000001_init_schema.sql 中的约束保持一致。

UPDATE public.tree_change_submissions
SET status = 'rejected',
    resolved_at = COALESCE(resolved_at, now())
WHERE status = 'withdrawn';

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.tree_change_submissions'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%withdrawn%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.tree_change_submissions DROP CONSTRAINT %I',
      r.conname
    );
  END LOOP;
END $$;

ALTER TABLE public.tree_change_submissions
  DROP CONSTRAINT IF EXISTS tree_change_submissions_status_check;

ALTER TABLE public.tree_change_submissions
  ADD CONSTRAINT tree_change_submissions_status_check
  CHECK (status IN ('pending', 'accepted', 'rejected'));

ALTER TABLE public.tree_change_submissions
  DROP CONSTRAINT IF EXISTS tree_change_submissions_resolved_at_ck;

ALTER TABLE public.tree_change_submissions
  ADD CONSTRAINT tree_change_submissions_resolved_at_ck CHECK (
    (status = 'pending' AND resolved_at IS NULL)
    OR (status IN ('accepted', 'rejected') AND resolved_at IS NOT NULL)
  );

COMMENT ON COLUMN public.tree_change_submissions.status IS
  'pending=待合并 / accepted=已接受（内容已写入 owner 本地）/ rejected=已拒绝。'
  '「已发布」由 accepted 且 resolved_at < trees.updated_at 推导';
