# Supabase 数据库

## Schema

业务结构只维护一份全量脚本，可重复执行（先 `DROP … CASCADE` 再重建，**会清空业务表数据**）：

```
migrations/20261204000001_init_schema.sql
```

| 表 | 说明 |
|----|------|
| `trees` | 族谱元数据（名称、称谓别名、日期偏好、婚姻制度）。**不含分享密钥** |
| `tree_share_settings` | 只读分享配置（token / 过期 / 隐藏字段 / 密码哈希 / 访问统计）。**整表 REVOKE**，仅 service_role 与 RPC 可访问 |
| `members` | 成员；主键 `(tree_id, id)`，`id` 由客户端生成 |
| `relationships` | 关系；类型仅 `child` / `adopted_child` / `sibling` / `spouse` / `divorced` / `partner` |
| `tree_collaborators` | 协作者（`editor`，即可提交变更；owner 不在此表，见 `trees.user_id`） |
| `tree_invites` | 协作邀请链接（一链多人；有效性看 `expires_at` / `revoked_at`） |
| `tree_change_submissions` | 协作者变更包（一次提交 = 相对某正式版的一组改动；正式树不因此变动） |
| `tree_change_items` | 变更包条目（一成员 / 一关系 / 一别名一条；`before` 用于应用前冲突判定） |
| `feedback` | 意见反馈（anon / authenticated 可 INSERT，不可读） |

主要 RPC / 辅助函数：

- `push_tree(...)`：整树原子推送 + 乐观锁（`GM409`）；**写入前调用 `validate_tree_payload`**，非法数据以 `22023` + 结构化 DETAIL 拒绝；行归属一律写树 owner；**仅 owner 可发布**——非 owner 一律 `42501`，改动改走变更包
- `validate_tree_payload(members, relationships)`：结构不变量校验，返回问题数组（`GT001` 引用缺失 / `GT002` 重复成员 id / `GT003` 重复关系 / `GT004` 自环）
- `set_tree_share` / `get_tree_share` / `revoke_tree_share`：分享配置读写（仅 owner，`SECURITY DEFINER`）
- `can_read_tree` / `is_tree_owner` / `tree_my_role`：协作权限（`SECURITY DEFINER`）
- `can_edit_tree`：仅用于「能否打开编辑界面 / 提交变更」判断，**不得**作为 `trees` / `members` / `relationships` 的写策略

### 列级权限（不可绕过）

`trees` 对 `authenticated` 只开放公开列的 SELECT；UPDATE 限内容列（`name` / `title_aliases` / `date_calendar` / `marriage_policy`），且 RLS 策略已收紧为 **仅 owner**（`is_tree_owner`），
`trees_force_owner` 触发器对非 owner 回退 `name` / `title_aliases` / `marriage_policy` / `date_calendar`，双保险防绕过审合直写。
`updated_at`、`user_id`、`created_at` 及 `members` / `relationships` 的写权限全部收回 —— **唯一写入口是 `push_tree`（`SECURITY DEFINER`），且仅 owner 可调用成功**。
`tree_share_settings` / `tree_change_submissions` / `tree_change_items` 整表 REVOKE：读分享走 Edge Function 的 service_role，变更包读写走 `tree-changes`。

关系语义：亲子只存「父母 `member_id` → 子女 `related_id`」；兄弟姐妹一条 `sibling`（长者在 `attrs.elderId`）；婚姻为 `spouse` / `divorced` / `partner`。

## 如何执行

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) → 选中项目  
2. 进入 **SQL Editor**  
3. 粘贴并执行 `migrations/20261204000001_init_schema.sql` 全文  

**这是唯一真相**：仓库只维护这一份全量脚本，不设增量迁移。

- 脚本**幂等**（可重复执行），每次先 `DROP … CASCADE` 再重建。
- 代价是**会清空业务表数据**，因此只适用于开发 / 测试环境；线上数据请先导出。
- 改 schema 时**直接改这一份**，而不是叠增量文件 —— 避免出现「init 与增量版本不一致」的漂移（历史上曾因 `push_tree` 版本不同步，导致新环境缺少列权限与结构校验）。

## Edge Functions

勿给 anon 开业务表 SELECT；读分享 / 协作邀请走函数。

| Function | 用途 |
|----------|------|
| `share-tree` | 只读分享读路径 |
| `invite-tree` | 协作邀请（创建 / 预览含邀请人 / 接受 / 撤销 / 离开 / 查创建者 / 列表） |
| `tree-changes` | 协作变更审合（提交 / 列表按作者分组 / 详情 / 撤回 / 逐条与整包接受拒绝） |
| `delete-account` | 注销账号（清树 + 删 Auth 用户） |
| `verify-turnstile` | 登录/注册人机校验 |

部署示例（已 `supabase link`）：

```bash
supabase functions deploy share-tree
supabase functions deploy invite-tree
supabase functions deploy tree-changes
supabase functions deploy delete-account
supabase functions deploy verify-turnstile
```

## API 密钥

| 用途 | 用什么 | 放哪 |
|------|--------|------|
| 前端 / supabase-js | Publishable（`sb_publishable_...`） | `.env` → `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Edge Function | Publishable / Secret | 平台注入 `SUPABASE_PUBLISHABLE_KEYS`、`SUPABASE_SECRET_KEYS`（JSON 的 `default`） |

不要使用已废弃的 `anon` / `service_role` 或 `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`。

## 刻意未纳入 schema 的内容

| 项 | 原因 |
|----|------|
| `members.bio` / `birth_year` / `death_year` | 已废弃，用 `notes` + `birth_date` / `death_date` |
| anon 直读分享 RLS | 已改为 `share-tree` |
| `trees.share_*` 列 | 已拆到 `tree_share_settings`（PostgREST 无法按行限列，留在 `trees` 会随协作者 SELECT 泄露密码哈希） |
| `members.biological_child_ids` | 已删除；另一方父母在亲子边 `attrs.otherParentId` |
| `admin_accounts` / `admin_operation_logs` | 旧管理端残留，本仓库不再维护 |
| 分享返回 `members.attrs` | `share-tree` 按列白名单；需分享某字段时再加入白名单并纳入脱敏 |
