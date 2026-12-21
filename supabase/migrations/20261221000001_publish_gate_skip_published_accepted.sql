-- 发布闸门不再拦截「已发布」的 accepted 包。
-- 未结案 = pending，或 accepted 且 resolved_at > trees.updated_at。
-- 须与 20261204000001_init_schema.sql 中的 push_tree 保持一致。
-- 存量库执行本文件即可，不必重跑会清库的 init。

CREATE OR REPLACE FUNCTION public.push_tree(
  p_tree                jsonb,
  p_members             jsonb,
  p_relationships       jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL,
  p_resolving           uuid[] DEFAULT NULL
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tree_id  text := p_tree->>'id';
  v_uid      uuid := auth.uid();
  v_owner    uuid;
  v_blocking integer;
  v_old_ts   timestamptz;
  v_old_hash text;
  v_new_hash text;
  v_ts       timestamptz;
BEGIN
  -- 发布闸门：只约束「能通过鉴权的 owner」。
  -- 非 owner 交给 raw 抛 42501，避免这里先泄露「该树有未处理提交」。
  -- 新树（v_owner IS NULL）没有变更包，闸门自然放行。
  SELECT user_id INTO v_owner FROM public.trees WHERE id = v_tree_id;
  IF v_owner IS NULL OR v_owner IS NOT DISTINCT FROM v_uid THEN
    -- 未结案 = pending，或尚未发布的 accepted（resolved_at > trees.updated_at）。
    --    待发布 accepted 必须拦住：内容只在 owner 本地；若放行其它 push，
    --    updated_at 一推进就会被「已发布」推导误判，内容静默丢失。
    --    已发布的 accepted 不再拦，否则第一次协作发布后常规同步会永久 GM425。
    SELECT count(*)
      INTO v_blocking
      FROM public.tree_change_submissions s
      JOIN public.trees t ON t.id = s.tree_id
     WHERE s.tree_id = v_tree_id
       AND (
         s.status = 'pending'
         OR (s.status = 'accepted' AND s.resolved_at > t.updated_at)
       )
       AND (p_resolving IS NULL OR s.id <> ALL (p_resolving));

    IF v_blocking > 0 THEN
      RAISE EXCEPTION 'tree has unresolved change submissions'
        USING ERRCODE = 'GM425',
              DETAIL  = format('%s change submission(s) still pending', v_blocking),
              HINT    = '请先处理完所有提交，再发布到云端';
    END IF;
  END IF;

  -- 推送前快照：旧版本号与旧指纹
  SELECT updated_at, content_hash
    INTO v_old_ts, v_old_hash
    FROM public.trees
   WHERE id = v_tree_id;

  v_ts := public.push_tree_raw(p_tree, p_members, p_relationships, p_expected_updated_at);

  v_new_hash := public.compute_tree_hash_from_db(v_tree_id);
  UPDATE public.trees SET content_hash = v_new_hash WHERE id = v_tree_id;

  -- 幂等还原的条件是「旧版本与旧指纹都已知」：
  --   · 新树（v_old_ts IS NULL）没有旧版本可还原
  --   · 迁移来的历史行 v_old_hash 为 NULL，按「有变化」处理，避免误判
  IF v_old_ts IS NOT NULL
     AND v_old_hash IS NOT NULL
     AND v_new_hash IS NOT DISTINCT FROM v_old_hash THEN
    UPDATE public.trees SET updated_at = v_old_ts WHERE id = v_tree_id;
    v_ts := v_old_ts;
  END IF;

  RETURN v_ts;
END;
$$;

REVOKE ALL ON FUNCTION public.push_tree(jsonb, jsonb, jsonb, timestamptz, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.push_tree(jsonb, jsonb, jsonb, timestamptz, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
