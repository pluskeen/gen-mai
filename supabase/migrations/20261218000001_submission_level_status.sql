-- ── 提交级状态机（§11）────────────────────────────────────────────
-- 目标：状态只存在提交上，条目不带状态；「已发布」由时间推导而非单独存。
--
-- 变更点：
--   1. tree_change_items 删掉 status / resolve_note / resolved_at
--      服务端从未写入过 conflict，条目级状态也从未被单独读写（审合粒度是整包）。
--   2. tree_change_submissions 补齐状态流转所需的约束：
--      accepted / rejected 必须有 resolved_at；pending 必须没有。
--   3. 发布闸门改为把 accepted 也算进去（§11.4 ①）。
--      否则：A 设备接受未发布，B 设备发布自己的改动，updated_at 一推进，
--      A 的包就被判成「已发布」——云端没有它的内容，内容静默丢失且记录被隐藏。
--   4. tree_change_items 只留 before / after / kind / target_* / sort_index。

BEGIN;

-- 1. 条目不再是状态载体 ─────────────────────────────────────────
-- 先删依赖旧列的索引与约束，再删列。历史数据无需迁移：
-- 判定「这条包是否已应用」改由提交状态 + applyItems 重放推导。
ALTER TABLE public.tree_change_items
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS resolve_note,
  DROP COLUMN IF EXISTS resolved_at;

COMMENT ON TABLE public.tree_change_items IS
  '变更包条目：只描述「改什么」（kind / before / after / target_*），不携带状态。'
  '整包是唯一审合粒度，状态一律看 tree_change_submissions.status。';
COMMENT ON COLUMN public.tree_change_items.before IS
  '应用前正式树中的原值（新增类为空对象）；用于 applyItems 的 before 一致性判定，'
  '以及重放时区分「已应用」与「真冲突」。';

-- 2. 提交状态的时间约束 ─────────────────────────────────────────
-- resolved_at 必须取「接受/拒绝动作发生的时刻」，不能取 push 成功之后：
-- 否则 resolved_at 恒大于 trees.updated_at，每个刚发布的包都会被永久判成待发布。
ALTER TABLE public.tree_change_submissions
  DROP CONSTRAINT IF EXISTS tree_change_submissions_resolved_at_ck;

ALTER TABLE public.tree_change_submissions
  ADD CONSTRAINT tree_change_submissions_resolved_at_ck CHECK (
    (status = 'pending'   AND resolved_at IS NULL)
    OR (status = 'withdrawn' AND resolved_at IS NOT NULL)
    OR (status IN ('accepted', 'rejected') AND resolved_at IS NOT NULL)
  );

COMMENT ON COLUMN public.tree_change_submissions.status IS
  'pending=待合并 / accepted=已接受（内容已写入 owner 本地）/ '
  'rejected=已拒绝 / withdrawn=作者撤回。直接存储，不由条目派生。';
COMMENT ON COLUMN public.tree_change_submissions.resolved_at IS
  '状态变更时刻。accepted 时必须取「接受动作」的时刻，不能取 push 成功之后：'
  '「已发布」正是由 resolved_at < trees.updated_at 推出来的。';

-- 3. 发布闸门：pending 与 accepted 都必须先结案 ─────────────────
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
  --
  -- ① accepted 也计入：接受只写 owner 本地，云端还没这批内容。
  --    若放行，updated_at 一推进，这些包就会被「已发布」的推导误判为已上线，
  --    内容静默丢失且记录从面板消失。
  SELECT user_id INTO v_owner FROM public.trees WHERE id = v_tree_id;
  IF v_owner IS NULL OR v_owner IS NOT DISTINCT FROM v_uid THEN
    SELECT count(*)
      INTO v_blocking
      FROM public.tree_change_submissions s
     WHERE s.tree_id = v_tree_id
       AND s.status IN ('pending', 'accepted')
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

COMMIT;
