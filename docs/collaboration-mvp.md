# 协作能力分步实现计划（MVP）

> 状态：规划中（尚未实现）  
> 目标：从「单所有者同步 + 只读分享」升级为「邀请协作者可编辑」

## 目标与边界

**MVP 做成：**

- 所有者邀请**已注册用户**加入族谱
- 角色仅 `owner` / `editor` / `viewer`
- `editor` 可整树推送；`viewer` 只读
- 冲突仍用现有树级 `updated_at` 乐观锁（拉云端 / 盖本地 / 稍后）

**本轮明确不做：**

- Realtime 在线指示
- OT / CRDT 字段级合并
- 支系分权
- 邮件系统
- 匿名协作者

**复用现有能力：**

- Supabase Auth（见 `supabase/migrations/20261204000001_init_schema.sql`）
- `push_tree` 整树原子写 + `GM409` 乐观锁
- `src/services/syncService.js`
- 只读分享的 token / Edge 模式（`share-tree`）；协作邀请使用**独立** token 表，不与分享混用

```mermaid
sequenceDiagram
  participant Owner
  participant Edge as invite-tree Edge
  participant DB as Postgres RLS
  participant Editor
  Owner->>Edge: 创建邀请 token role=editor
  Editor->>Edge: 接受邀请需登录
  Edge->>DB: 写入 tree_collaborators
  Editor->>DB: pullTree / push_tree
  DB->>DB: 校验 collaborator 角色与乐观锁
```

## 第 1 步：数据模型与权限

新增迁移（**另开 migration**，勿改可重复执行的 init 文件）：

- 表 `tree_collaborators`：`tree_id`, `user_id`, `role` (`editor`|`viewer`), `created_at`，PK `(tree_id, user_id)`  
  - 禁止把 owner 再插一行（owner 仍是 `trees.user_id`）
- 表 `tree_invites`：`id`, `tree_id`, `token` UNIQUE, `role`, `created_by`, `expires_at`, `accepted_at`, `accepted_by`, `revoked_at`
- SQL 辅助函数：
  - `is_tree_owner(tree_id)`
  - `tree_role(tree_id)` → `owner`|`editor`|`viewer`|null
  - `can_read_tree` / `can_edit_tree`
- 改 RLS：`trees` / `members` / `relationships`
  - SELECT：owner 或 collaborator
  - INSERT/UPDATE/DELETE：owner 或 editor（viewer 否）
  - 分享元数据字段：仅 owner 可改

**验收：** 第二用户能 SELECT 被授权树，不能写未授权树。

## 第 2 步：改写 `push_tree` / 拉取

在新迁移中 `CREATE OR REPLACE push_tree`：

- 校验 `can_edit_tree(v_tree_id)`，否则拒绝
- `INSERT ... user_id` 写入**树所有者** `trees.user_id`，不再一律 `auth.uid()`
- 乐观锁逻辑保持 `GM409`
- `fetchCloudTrees` / `pullTree`：查出「我拥有的 + 我协作的」；返回每棵树的 `myRole`

前端 `syncService.js`：适配新列表字段；冲突错误码不变。

**验收：** 协作者推送成功；所有者 `user_id` 不变；无权限用户推送失败。

## 第 3 步：邀请 Edge Function

新建 `supabase/functions/invite-tree`（对齐 `share-tree` 风格）：

- `POST create`：仅 owner；生成 token；可选过期（默认 7 天）
- `GET preview`：未接受邀请的元信息（树名、角色、是否需登录）
- `POST accept`：须登录；写入 `tree_collaborators`；标记 invite accepted；同一用户重复接受幂等
- `POST revoke`：owner 撤销未使用邀请或移除 collaborator

**验收：** 完整「创建 → 打开链接 → 登录 → 进树列表出现协作树」。

## 第 4 步：前端协作 UX

- 族谱设置 / 侧栏：**协作**面板（邀请链接、角色、成员列表、移除）
- 树列表：区分「我创建的 / 与我共享」；展示角色徽标
- `viewer`：复用 `FamilyTree` 的 `readonly`，隐藏编辑入口
- 路由：`/invite/:token` 接受页
- 本地 store：协作树仍走现有 `treeStore` + 云同步；viewer 禁止本地脏写推送

**验收：** owner 邀请 editor；editor 可改并同步；viewer 只能看。

## 第 5 步：冲突与收尾

- 协作场景下复用现有冲突三选一文案，注明「其他协作者已更新」
- 离开协作 / 移除成员后清理本地缓存中的该树
- 基础测试：RLS、`push_tree` 权限与归属、`syncService` mock、邀请 accept 幂等
- 本文档补充：协作与只读分享的差异说明（实现后回填）

## 后续（本计划之外）

- Supabase Realtime 订阅 `trees.updated_at`，提示「有新版本」
- 成员/关系级合并（减少冲突）
- 邮件邀请、待注册用户占位

## 实现时主要改动面

- 新 migration + `invite-tree` Edge
- `src/services/syncService.js`、树列表 store、设置/协作 UI、新路由
- 现有 Share 只读链路保持独立
