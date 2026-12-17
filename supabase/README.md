# Supabase 数据库

## Schema

业务结构只维护一份全量脚本，可重复执行（先 `DROP … CASCADE` 再重建，**会清空业务表数据**）：

```
migrations/20261204000001_init_schema.sql
```

| 表 | 说明 |
|----|------|
| `trees` | 族谱元数据（名称、称谓别名、日期偏好、婚姻制度）。**不含分享密钥**。同一账号下名称唯一（`trees_user_name_unique`） |
| `tree_share_settings` | 只读分享配置（token / 过期 / 隐藏字段 / 密码哈希 / 访问统计）。**整表 REVOKE**，仅 service_role 与 RPC 可访问 |
| `members` | 成员；主键 `(tree_id, id)`，`id` 由客户端生成 |
| `relationships` | 关系；类型仅 `child` / `adopted_child` / `sibling` / `spouse` / `divorced` / `partner` |
| `tree_collaborators` | 协作者（`editor`，即可提交变更；owner 不在此表，见 `trees.user_id`） |
| `tree_invites` | 协作邀请链接（一链多人；有效性看 `expires_at` / `revoked_at`） |
| `tree_change_submissions` | 协作者变更包（一次提交 = 相对某正式版的一组改动；正式树不因此变动） |
| `tree_change_items` | 变更包条目（一成员 / 一关系 / 一别名一条；`before` 用于应用前冲突判定） |
| `feedback` | 意见反馈（anon / authenticated 可 INSERT，不可读） |

函数、触发器与列级权限以 SQL 为准，本文不复述。

关系语义：亲子只存「父母 `member_id` → 子女 `related_id`」；兄弟姐妹一条 `sibling`（长者在 `attrs.elderId`）；婚姻为 `spouse` / `divorced` / `partner`。

族谱重名：`trees_user_name_unique (user_id, name)`，同一账号下不允许同名（跨账号互不影响；共享给我的树在别人 `user_id` 下，不参与）。约束是 `DEFERRABLE INITIALLY DEFERRED`，`push_tree` 事务内不会中途触发，报错落在提交点。前端在新建 / 改名 / 导入三处提前判重，判据与约束一致（`treeListStore.hasTreeNameConflict`），避免「前端放过、同步才被拒」。

## 如何执行

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) → 选中项目  
2. 进入 **SQL Editor**  
3. 粘贴并执行 `migrations/20261204000001_init_schema.sql` 全文  

**基准真相是 init 全量脚本**：新环境照它建库，必须始终等于线上最新结构。

- 脚本**幂等**（可重复执行），每次先 `DROP … CASCADE` 再重建。
- 代价是**会清空业务表数据**，因此只适用于开发 / 测试环境；线上数据请先导出。
- **可以新增增量迁移**（`migrations/<时间戳>_*.sql`），用于已上线的库平滑升级、保住数据。
- **但必须同一提交内同步改 `20261204000001_init_schema.sql`**：增量只服务存量库，init 永远是「最新状态的完整快照」。不这样做的后果是结构性漂移（历史上曾因 `push_tree` 版本不同步，导致新环境缺少列权限与结构校验）。
- 判断标准：把 init 全文在新库跑一遍，结果应与「旧库 + 全部增量」逐表逐列一致。

## Edge Functions

勿给 anon 开业务表 SELECT；读分享 / 协作邀请走函数。

| Function | 用途 |
|----------|------|
| `share-tree` | 只读分享读路径 |
| `invite-tree` | 协作邀请（创建 / 预览含邀请人 / 接受 / 撤销 / 离开 / 查创建者 / 列表） |
| `tree-changes` | 协作变更审合（提交 / 列表按作者分组 / 详情 / 撤回 / 整包接受拒绝） |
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
| anon 直读分享 RLS | 已改为 `share-tree` |
| `trees.share_*` 列 | 已拆到 `tree_share_settings`（PostgREST 无法按行限列，留在 `trees` 会随协作者 SELECT 泄露密码哈希） |
| 分享返回 `members.attrs` | `share-tree` 按列白名单；需分享某字段时再加入白名单并纳入脱敏 |
