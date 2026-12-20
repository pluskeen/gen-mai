-- 存量库补 tree_change_submissions.resolve_note（拒绝原因，作者可见）。
-- 须与 20261204000001_init_schema.sql 保持一致。

ALTER TABLE public.tree_change_submissions
  ADD COLUMN IF NOT EXISTS resolve_note text;

ALTER TABLE public.tree_change_submissions
  DROP CONSTRAINT IF EXISTS tree_change_submissions_resolve_note_ck;

ALTER TABLE public.tree_change_submissions
  ADD CONSTRAINT tree_change_submissions_resolve_note_ck CHECK (
    resolve_note IS NULL
    OR (status = 'rejected' AND char_length(resolve_note) BETWEEN 1 AND 100)
  );

COMMENT ON COLUMN public.tree_change_submissions.resolve_note IS
  '拒绝原因。仅 rejected 可有值，1–100 字；作者在「我的提交」可见';

NOTIFY pgrst, 'reload schema';
