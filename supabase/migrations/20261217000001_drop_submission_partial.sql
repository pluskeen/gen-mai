-- 去掉 tree_change_submissions.partial：产品只做整包审合，不再保留单条中间态。
-- 历史 partial 仍有未处理条目 → 改回 pending，由 owner 整包结案。
-- push_tree 闸门若仍写 IN ('pending','partial') 无害：partial 已不可写入。

UPDATE public.tree_change_submissions
   SET status = 'pending'
 WHERE status = 'partial';

ALTER TABLE public.tree_change_submissions
  DROP CONSTRAINT IF EXISTS tree_change_submissions_status_check;

ALTER TABLE public.tree_change_submissions
  ADD CONSTRAINT tree_change_submissions_status_check
  CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn'));
