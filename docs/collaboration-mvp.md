# 协作能力分步实现计划（MVP）

> **状态：仅文档规划，代码尚未开工**  
> **目标：** 从「单所有者同步 + 只读分享」升级为「邀请已注册用户协作」  
> **产品优先级：** 见 [`product-roadmap.md`](./product-roadmap.md)（P0）

本文档是协作 MVP 的**唯一实现说明书**。实现时按本文步骤改代码；改完后回填文末「实现勾选」。

---

## 1. 与本项目契合度检查

对照当前仓库结论：**契合，属中等改造，不必推倒重来。**

### 1.1 可直接复用

| 现有能力 | 代码位置 | 协作用法 |
|---|---|---|
| 邮箱登录 | `src/stores/authStore.js` + Supabase Auth | 接受邀请必须已登录 |
| 整树原子推送 + 乐观锁 | `push_tree` RPC（最新定义见 `supabase/migrations/20261210180000_title_aliases.sql`）、`src/services/syncService.js` → `pushTree` | 扩展权限校验；`GM409` 策略不变 |
| 冲突三选一 UI | `src/composables/askSyncConflict.js` + `src/composables/useCloudSync.js` | 协作树改冲突文案即可 |
| 多族谱列表（本地 persist） | `src/stores/treeListStore.js` | 元数据增加 `myRole` |
| 只读渲染 | `src/components/FamilyTree.vue` 的 `readonly`、`src/views/ShareView.vue` | `viewer` 复用同一套 |
| 只读分享（独立产品能力） | `trees.share_*`、`supabase/functions/share-tree`、`/share/:token`、`ShareDialog.vue` | **保留且不混用 token** |

### 1.2 必须改动的硬点

| 问题 | 现状 | MVP 要求 |
|---|---|---|
| 推送归属 | `push_tree` 内 `v_uid := auth.uid()`，members/relationships 写调用者 | 一律写 **树所有者** `trees.user_id` |
| 云端列表 | `fetchCloudTrees`：`.eq('user_id', userId)` | 「我拥有 ∪ 我协作」，带 `my_role` |
| 行级权限 | RLS 仅 `auth.uid() = user_id` | 改为 `can_read_tree` / `can_edit_tree` |
| 邀请模型 | 无 | 新表 `tree_collaborators` + `tree_invites` + Edge `invite-tree` |
| 前端入口 | 仅有「只读分享」 | 新增协作面板、`/invite/:token`、viewer 只读 |

### 1.3 实现时易踩的坑

1. 协作者 `push_tree` 若仍写 `auth.uid()`，会污染 `members.user_id` / `relationships.user_id` 归属。
2. 只改 RLS 不改 `fetchCloudTrees`，协作者登录后树列表仍看不到协作树。
3. `generateShareToken` / `deleteCloudTree` / 婚姻制度与日期偏好（MVP）应 **仅 owner**；editor 可推成员与称谓别名、可改显示名。
4. 本地键：`zu_pu_tree_*`、`zu_pu_history_*`、`zu_pu_cloud_ts_*`（见 `treeListStore.deleteTree` / `storageSchema.js`）。被移除的协作树必须同款清理。
5. 协作树 id 来自所有者；协作者的 `createTree` 只建自己的树，不可在别人名下「新建」。
6. 勿把协作 token 塞进 `trees.share_*`；两套链路并行。

---

## 2. 目标与边界

### 2.1 MVP 做成

- 所有者邀请**已注册用户**（复制链接 → 对方登录 → 接受）
- 角色：`owner`（即 `trees.user_id`，不进 collaborators 表）/ `editor` / `viewer`
- `editor`：可编辑成员与关系并 `push_tree`；可改族谱显示名与称谓别名
- `viewer`：登录态只读，树出现在自己的列表里（体验接近 Share，但是账号内）
- 冲突：继续用树级 `updated_at` + `askSyncConflict`（使用云端 / 使用本地 / 稍后）

### 2.2 本轮明确不做

Realtime 共编、OT/CRDT、支系/成员级分权、邮件发送、匿名协作者、转让所有权。

### 2.3 角色权限矩阵

| 动作 | owner | editor | viewer |
|---|---|---|---|
| 读树 / pull | 是 | 是 | 是 |
| 编辑成员关系并 push | 是 | 是 | 否 |
| 改族谱名称 | 是 | 是 | 否 |
| 改称谓别名 | 是 | 是 | 否 |
| 改婚姻制度 / 日期偏好 | 是 | 否（MVP 收紧） | 否 |
| 生成/撤销只读分享 | 是 | 否 | 否 |
| 邀请/移除协作者 | 是 | 否 | 否 |
| 删除云端族谱 | 是 | 否 | 否 |
| 离开协作 | — | 是 | 是 |

### 2.4 协作 vs 只读分享

| | 只读分享 | 协作邀请 |
|---|---|---|
| 存储 | `trees.share_*` | `tree_invites` + `tree_collaborators` |
| Edge | `share-tree` | `invite-tree`（新建） |
| 前端路由 | `/share/:token` | `/invite/:token` |
| 是否需账号 | 否 | 是 |
| 能否编辑 | 否 | editor 可以 |
| 出现在对方树列表 | 否 | 是 |
| 典型场景 | 发给亲戚浏览 | 家人一起维护 |

---

## 3. 端到端流程

```mermaid
sequenceDiagram
  participant Owner
  participant UI as App
  participant Edge as invite_tree
  participant DB as Postgres
  participant Editor
  Owner->>UI: CollabDialog 创建邀请
  UI->>Edge: POST create role=editor
  Edge->>DB: insert tree_invites
  Edge-->>UI: URL /invite/:token
  Editor->>UI: 打开邀请页
  UI->>Edge: GET preview
  Editor->>UI: 登录后接受
  UI->>Edge: POST accept
  Edge->>DB: upsert tree_collaborators
  Editor->>UI: 列表出现树 myRole=editor
  Editor->>DB: pullTree / push_tree
  DB->>DB: can_edit_tree 与 GM409
```

---

## 4. 第 1 步：数据模型与权限

**交付物：** 新 migration，例如  
`supabase/migrations/YYYYMMDDHHMMSS_tree_collaboration.sql`  

**不要**改可重复执行的 `supabase/migrations/20261204000001_init_schema.sql`。  
当前最新 `push_tree` 以 `20261210180000_title_aliases.sql` 为准，本步可同文件或下一 migration 中 `CREATE OR REPLACE`。

### 4.1 表结构（示意）

```sql
CREATE TABLE public.tree_collaborators (
  tree_id    text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tree_id, user_id)
);

CREATE TABLE public.tree_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id     text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  role        text NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by  uuid NOT NULL REFERENCES auth.users(id),
  expires_at  timestamptz,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id),
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tree_collaborators_user_id_idx ON public.tree_collaborators (user_id);
CREATE INDEX tree_invites_tree_id_idx ON public.tree_invites (tree_id);
```

约束：`tree_collaborators.user_id` 不得等于该树 `trees.user_id`（接受邀请时拒绝，或加触发器）。

### 4.2 辅助函数

建议 `STABLE`、简单 SQL：

- `is_tree_owner(tid text) → boolean`
- `tree_my_role(tid text) → text` — `'owner' | 'editor' | 'viewer' | null`
- `can_read_tree(tid text) → boolean` — owner 或 collaborator
- `can_edit_tree(tid text) → boolean` — owner 或 role=`editor`

### 4.3 RLS 调整方向

替换现有「仅 `auth.uid() = user_id`」策略（见 init / 后续 migration 中的 `trees_owner_all`、`members_owner_all`、`relationships_owner_all`）：

| 对象 | SELECT | INSERT/UPDATE | DELETE |
|---|---|---|---|
| `trees` | `can_read_tree(id)` | 数据字段：`can_edit_tree`；`share_*` 仅 owner（触发器或专用 RPC） | 仅 owner |
| `trees` INSERT | — | 仅调用者作为新树 owner（`user_id = auth.uid()`） | — |
| `members` / `relationships` | `can_read_tree(tree_id)` | `can_edit_tree(tree_id)` | `can_edit_tree(tree_id)` |
| `tree_collaborators` | owner 全表；本人可读自己的行 | 仅 owner（或仅 Edge service role） | owner；或本人删自己（离开） |
| `tree_invites` | owner 管理 | owner 创建；**accept 走 Edge + service role** | owner 撤销 |

### 4.4 本步验收

用两个测试账号 A（owner）、B：

- 授权前：B 读不到 A 的 trees/members
- A 插入 `tree_collaborators(B, editor)` 后：B 可读可写 members
- 改为 `viewer`：B 只可读、不可写

---

## 5. 第 2 步：改写 `push_tree` / 拉取 / 元数据写

**交付物：**

- 同迁移或紧随 migration 中的 `CREATE OR REPLACE FUNCTION public.push_tree(...)`
- `src/services/syncService.js`
- `src/composables/useCloudSync.js`

### 5.1 `push_tree` 行为变更

当前要点（`20261210180000_title_aliases.sql`）：`SECURITY INVOKER`，`v_uid := auth.uid()`，成员/关系插入用 `v_uid`，冲突 `ERRCODE = 'GM409'`。

改为：

1. 鉴权：未登录 → 原样拒绝；已登录但 `NOT can_edit_tree(v_tree_id)` 且树已存在 → 拒绝  
2. `v_owner := (SELECT user_id FROM trees WHERE id = v_tree_id)`；若树尚不存在，则仅允许「首次创建且 owner = auth.uid()」，此时 `v_owner := auth.uid()`  
3. members / relationships 的 `user_id` **一律写 `v_owner`**，禁止写协作者自己的 uid  
4. `ON CONFLICT` 更新树元数据时，**不要**改 `trees.user_id`  
5. `p_expected_updated_at` 乐观锁与 `GM409` **保持不变**（前端 `SYNC_CONFLICT_CODE` / `SyncConflictError` 继续可用）

### 5.2 `fetchCloudTrees` / `pullTree`

`src/services/syncService.js` 中现状：

```js
.from('trees').select(...).eq('user_id', userId)
```

改为返回「拥有 ∪ 协作」，每项带 `my_role`（推荐一次查询或 DB view；也可先查 owned 再 join collaborators）。

`pullTree`：依赖放宽后的 RLS 即可；可选在结果中附带 `myRole`。

`useCloudSync` 合并云端列表时：

- `addTreeIfAbsent` 写入 `myRole`
- 已存在的树更新 `myRole`
- `myRole === 'viewer'` 时跳过自动/手动 push

### 5.3 其它写接口策略

| API（`syncService.js`） | 策略 |
|---|---|
| `updateTreeMeta` | owner：name + date_calendar + marriage_policy；editor：仅 name；viewer：拒绝 |
| `generateShareToken` / `revokeShareToken` | 仅 owner（RLS/触发器兜底） |
| `deleteCloudTree` | 仅 owner |

### 5.4 本步验收

- editor 执行 `pushTree` 后，DB 中 `members.user_id` / `relationships.user_id` 仍等于 owner  
- editor 的 `fetchCloudTrees` 含该树且 `my_role = 'editor'`  
- viewer 调用 `push_tree` 失败  
- 两设备/两人交错推送仍能触发 `GM409` → 前端冲突框

---

## 6. 第 3 步：邀请 Edge Function

**交付物：**

- `supabase/functions/invite-tree/index.ts`（对齐 `share-tree`：CORS、`jsonResponse` / `errorResponse`、`SUPABASE_SECRET_KEYS`）
- `src/services/collabService.js`（前端薄封装，类似 `getTreeByShareToken`）
- 部署说明写入 `supabase/README.md`（实现阶段再改；本规划阶段只记意图）

### 6.1 API 约定

| 动作 | 建议 | 鉴权 | 行为 |
|---|---|---|---|
| 创建邀请 | `POST` + body `{ action: 'create', treeId, role }` | 用户 JWT，且为 owner | 写 `tree_invites`；返回 `{ token, url, role, expiresAt }` |
| 预览 | `GET ?token=` 或 `POST` preview | 可匿名 | 返回树名、角色、是否有效；**不**返回成员数据 |
| 接受 | `POST` `{ action: 'accept', token }` | 用户 JWT | 校验未过期/未撤销 → upsert collaborator → 标记 accepted；owner 自己接受 → 拒绝；重复接受 → 幂等成功 |
| 撤销邀请 | `POST` revokeInvite | owner JWT | 置 `revoked_at` |
| 移除协作者 | `POST` removeCollaborator | owner JWT | 删 `tree_collaborators` 行 |
| 离开 | `POST` leave | 协作者 JWT | 删自己的 collaborator 行 |

默认过期：**7 天**。Token：`crypto.randomUUID()`（与分享同级强度即可）。

前端 URL 形态：`{origin}/invite/{token}`（与 `{origin}/share/{token}` 并列）。

### 6.2 本步验收

端到端：A 创建链接 → B 另一浏览器打开 preview → B 登录 → accept → B 树列表出现该树。

---

## 7. 第 4 步：前端协作 UX

### 7.1 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `src/router/index.js` | 改 | 增加 `/invite/:token` |
| `src/views/InviteView.vue` | 新建 | preview + 未登录引导登录 + accept |
| `src/components/dialogs/CollabDialog.vue` | 新建 | 创建邀请、协作者列表、移除、撤销未用邀请 |
| `src/components/dialogs/ShareDialog.vue` | 不动逻辑 | 文案上与「协作」区分清楚即可 |
| `src/components/controls/TreeSwitcher.vue` | 改 | owner 增加「协作」入口；列表可标「共享」/角色徽标 |
| `src/stores/treeListStore.js` | 改 | `myRole?: 'owner'\|'editor'\|'viewer'`；缺省视为 `owner` 兼容旧 persist |
| `src/composables/useCloudSync.js` | 改 | 合并协作树；viewer 不 push |
| `src/views/Home.vue`（及实际挂载 FamilyTree 处） | 改 | `myRole === 'viewer'` → `:readonly="true"`；隐藏会改谱的控件 |
| `src/services/collabService.js` | 新建 | 调 invite-tree |
| `src/stores/authStore.js` / 登录页 | 小改 | 接受页未登录时，登录成功回跳 `/invite/:token`（现重置密码回跳为 `/app`，协作需单独约定 return path） |

### 7.2 UI 原则

- 「只读分享」与「邀请协作」两个入口并列，避免用户以为分享链接能编辑。
- 树列表建议分组或徽标：`我的` / `共享给我`。
- viewer：复用 `FamilyTree` 的 `readonly`，不要另写一套只读树。

### 7.3 本步验收

- owner / editor / viewer 界面符合权限矩阵  
- 未登录打开 `/invite/:token` → 登录 → 回到邀请页可接受  
- viewer 无法从 UI 触发会改数据的操作

---

## 8. 第 5 步：冲突、清理与测试

1. **冲突文案**：协作树调用 `askSyncConflict` 时传入 message，例如「其他协作者或其它设备已更新云端数据」。
2. **离开 / 被移除**：`treeListStore.deleteTree` 同款清理本地三键；若删的是当前树则切换。
3. **测试建议：**
   - 手工 SQL / 双账号：RLS、`push_tree` 归属与权限
   - 扩展 `tests/services/syncService.test.js`：列表含协作树、无权 push
   - accept 幂等（有环境则测 Edge）
4. **文档回填：** 勾选下方清单；`README.md` 主要功能可补一句「协作邀请（规划/已上线）」——仅在真正上线后改 README。

---

## 9. 建议实现顺序

1. Migration + RLS + `push_tree`（无 UI 也可用 SQL 验收）  
2. `syncService` / `treeListStore` / `useCloudSync`  
3. `invite-tree` Edge + `collabService`  
4. `InviteView` + `CollabDialog` + TreeSwitcher / Home 只读  
5. 冲突文案、清理、测试、文档勾选  

**实现阶段才改业务代码与部署；当前仓库仅有本规划文档。**

---

## 10. 后续（不在本 MVP）

- Realtime 订阅 `trees.updated_at`  
- 成员/关系级合并（替代整树覆盖冲突）  
- 邮件邀请、未注册占位  
- 转让 owner  

---

## 11. 实现勾选（开工后勾）

- [ ] 第 1 步：表 + 函数 + RLS  
- [ ] 第 2 步：`push_tree` / `fetchCloudTrees` / 元数据权限  
- [ ] 第 3 步：`invite-tree` + `collabService`  
- [ ] 第 4 步：邀请页 + 协作面板 + viewer 只读  
- [ ] 第 5 步：冲突文案、清理、测试  
- [ ] 双账号手测通过  
- [ ] `share-tree` / `/share/:token` 回归无回归  

---

## 12. 关键文件速查（实现时）

```
supabase/migrations/*_tree_collaboration.sql   # 新建
supabase/functions/invite-tree/index.ts         # 新建
supabase/functions/share-tree/index.ts          # 参考，勿混用
src/services/syncService.js
src/services/collabService.js                   # 新建
src/composables/useCloudSync.js
src/composables/askSyncConflict.js
src/stores/treeListStore.js
src/stores/authStore.js
src/router/index.js
src/views/InviteView.vue                        # 新建
src/views/ShareView.vue                         # 对照只读体验
src/components/dialogs/CollabDialog.vue         # 新建
src/components/dialogs/ShareDialog.vue
src/components/controls/TreeSwitcher.vue
src/components/FamilyTree.vue
tests/services/syncService.test.js
docs/collaboration-mvp.md                       # 本文
docs/product-roadmap.md
```
