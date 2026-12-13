# 协作能力分步实现计划（MVP）

> **状态：仅文档规划，代码尚未开工**  
> **目标：** 从「单所有者同步 + 只读分享」升级为「邀请已注册用户协作」  
> **产品优先级：** 见 [`product-roadmap.md`](./product-roadmap.md)（P0）

本文档是协作 MVP 的**唯一实现说明书**。实现时按本文步骤改代码；改完后回填文末「实现勾选」。

---

## 0. 已拍板产品决策

施工前已定（勿在实现时自行改语义）：

| # | 议题 | 决定 |
|---|---|---|
| 1 | 邀请链接 | **一链多人**：同一 token 可被多名已注册用户接受，直到过期或撤销；同人重复接受幂等成功 |
| 2 | editor 树级设置 | **成员关系 + 显示名 + 称谓别名**；**婚姻制度 / 日期偏好 / 只读分享**仅 owner（须在 `push_tree` 强制，不只藏 UI） |
| 3 | 离开 / 被移除 | **清本地**：列表移除 + 清 `zu_pu_tree_*` / `zu_pu_history_*` / `zu_pu_cloud_ts_*`；当前树则切换 |
| 4 | 协作树「删除」 | **只显示「离开」**；真正删云端族谱仅 owner |
| 5 | 过期与多邀请 | 默认 **5 天**；**无「不过期」选项**；同一树 **允许多条**未用邀请（可分别撤销） |
| 6 | 登录回跳 | 未登录打开邀请页 → 登录成功后 **必须回到** `/invite/:token`（勿落到 `/app`） |
| 7 | 树列表展示 | **分组**「我的」/「共享给我」+ **角色徽标**（如编辑 / 只读） |

实现规格配套（与上表绑定）：

- `push_tree` 改写归属（写 `v_owner`）必须与 members/relationships/trees **RLS 同一次 migration**；仅改 RPC 会因 `WITH CHECK (auth.uid() = user_id)` 拒写。
- `can_*` / `is_tree_owner` / `tree_my_role`：`SECURITY DEFINER` + 固定 `search_path = public`，避免 RLS 递归。
- `invite-tree`：CORS / 响应形态对齐 `share-tree`；用户 JWT 鉴权对齐 `delete-account`（勿把匿名 share 模板当鉴权模板）。
- viewer 只读：`FamilyTree.readonly` **只挡画布右键**；Home / TreeSwitcher / 称谓 / 自动 sync 等须按角色门禁。

---

## 1. 与本项目契合度检查

对照当前仓库结论：**契合，属中等改造，不必推倒重来。**

### 1.1 可直接复用

| 现有能力 | 代码位置 | 协作用法 |
|---|---|---|
| 邮箱登录 | `src/stores/authStore.js` + Supabase Auth | 接受邀请必须已登录；邀请页需 return path |
| 整树原子推送 + 乐观锁 | `push_tree` RPC（最新定义见 `supabase/migrations/20261210180000_title_aliases.sql`）、`src/services/syncService.js` → `pushTree` | 扩展权限校验与列保留；`GM409` 策略不变 |
| 冲突三选一 UI | `src/composables/askSyncConflict.js` + `src/composables/useCloudSync.js` | 协作树改冲突文案即可 |
| 多族谱列表（本地 persist） | `src/stores/treeListStore.js` | 元数据增加 `myRole`；列表分组 |
| 只读渲染 | `src/components/FamilyTree.vue` 的 `readonly`、`src/views/ShareView.vue` | viewer **画布**复用；壳层另做门禁 |
| 只读分享（独立产品能力） | `trees.share_*`、`supabase/functions/share-tree`、`/share/:token`、`ShareDialog.vue` | **保留且不混用 token** |

### 1.2 必须改动的硬点

| 问题 | 现状 | MVP 要求 |
|---|---|---|
| 推送归属 | `push_tree` 内 `v_uid := auth.uid()`，members/relationships 写调用者 | 一律写 **树所有者** `trees.user_id` |
| 云端列表 | `fetchCloudTrees`：`.eq('user_id', userId)` | 「我拥有 ∪ 我协作」，带 `my_role` |
| 行级权限 | RLS 仅 `auth.uid() = user_id` | 改为 `can_read_tree` / `can_edit_tree`（按树归属，非行上 uid） |
| 邀请模型 | 无 | 新表 `tree_collaborators` + `tree_invites` + Edge `invite-tree` |
| 前端入口 | 仅有「只读分享」 | 新增协作面板、`/invite/:token`、viewer 壳层只读、离开 |

### 1.3 实现时易踩的坑

1. 协作者 `push_tree` 若仍写 `auth.uid()`，会污染 `members.user_id` / `relationships.user_id` 归属。
2. `SECURITY INVOKER` 下写 `v_owner` 却不改 RLS → 协作者推送必败；**RPC 与 RLS 必须同迁**。
3. 只改 RLS 不改 `fetchCloudTrees`，协作者登录后树列表仍看不到协作树。
4. 仅限制 `updateTreeMeta` 不够：editor 整树 sync 仍会经 `push_tree` 覆盖婚姻/日期；须在 RPC 内对非 owner **保留** `marriage_policy` / `date_calendar` / `share_*` / `user_id`。
5. `generateShareToken` / `deleteCloudTree` 应 **仅 owner**；协作树 UI 不得把「删除」当成删云端。
6. 本地键：`zu_pu_tree_*`、`zu_pu_history_*`、`zu_pu_cloud_ts_*`。离开/被移除必须同款清理。
7. 协作树 id 来自所有者；协作者的 `createTree` 只建自己的树，不可在别人名下「新建」。
8. 勿把协作 token 塞进 `trees.share_*`；两套链路并行。
9. `FamilyTree.readonly`  alone 挡不住 Home 设置/分享/称谓/自动 sync。

---

## 2. 目标与边界

### 2.1 MVP 做成

- 所有者邀请**已注册用户**（复制链接 → 对方登录 → 接受）；**一链多人**，默认 **5 天**过期，可一键撤销
- 角色：`owner`（即 `trees.user_id`，不进 collaborators 表）/ `editor` / `viewer`
- `editor`：可编辑成员与关系并 `push_tree`；可改族谱显示名与称谓别名
- `viewer`：登录态只读，树出现在自己的列表里（体验接近 Share，但是账号内）
- 冲突：继续用树级 `updated_at` + `askSyncConflict`（使用云端 / 使用本地 / 稍后）
- 树列表：**「我的」/「共享给我」分组 + 角色徽标**

### 2.2 本轮明确不做

Realtime 共编、OT/CRDT、支系/成员级分权、邮件发送、匿名协作者、转让所有权、邀请「不过期」、离开后保留本地快照/拷贝为己有。

### 2.3 角色权限矩阵

| 动作 | owner | editor | viewer |
|---|---|---|---|
| 读树 / pull | 是 | 是 | 是 |
| 编辑成员关系并 push | 是 | 是 | 否 |
| 改族谱名称 | 是 | 是 | 否 |
| 改称谓别名 | 是 | 是 | 否 |
| 改婚姻制度 / 日期偏好 | 是 | 否（MVP 收紧） | 否 |
| 生成/撤销只读分享 | 是 | 否 | 否 |
| 邀请/移除协作者、撤销邀请 | 是 | 否 | 否 |
| 删除云端族谱 | 是 | 否 | 否 |
| 离开协作（清本地） | — | 是 | 是 |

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
  Editor->>UI: 登录后回到 /invite/:token
  UI->>Edge: POST accept
  Edge->>DB: upsert tree_collaborators
  Note over Edge,DB: 链接仍有效，他人可继续 accept
  Editor->>UI: 列表「共享给我」+ 徽标 editor
  Editor->>DB: pullTree / push_tree
  DB->>DB: can_edit_tree 与 GM409
```

---

## 4. 第 1 步：数据模型与权限

**交付物：** 新 migration，例如  
`supabase/migrations/YYYYMMDDHHMMSS_tree_collaboration.sql`  

**不要**改可重复执行的 `supabase/migrations/20261204000001_init_schema.sql`。  
当前最新 `push_tree` 以 `20261210180000_title_aliases.sql` 为准，本步可同文件或下一 migration 中 `CREATE OR REPLACE`。  
**本 migration 必须同时包含：表 + `can_*` + RLS 替换 + `push_tree` 改写**（或紧随的下一文件，但不可只上线一半）。

### 4.1 表结构（示意）

```sql
CREATE TABLE public.tree_collaborators (
  tree_id    text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tree_id, user_id)
);

-- 一链多人：有效性只看 expires_at / revoked_at，不靠「已接受」作废整链
CREATE TABLE public.tree_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id     text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  role        text NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by  uuid NOT NULL REFERENCES auth.users(id),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tree_collaborators_user_id_idx ON public.tree_collaborators (user_id);
CREATE INDEX tree_invites_tree_id_idx ON public.tree_invites (tree_id);
```

说明：

- **不设** `accepted_at` / `accepted_by`：接受结果只落在 `tree_collaborators`；邀请行只管「还能不能继续被新人接受」。
- 同一 `tree_id` **允许多条**未撤销且未过期的邀请（例如同时一条 editor、一条 viewer，或重复创建）。
- 创建时 `expires_at = now() + interval '5 days'`；**无**「不过期」路径。
- 约束：`tree_collaborators.user_id` 不得等于该树 `trees.user_id`（accept 时拒绝，或加触发器）。

### 4.2 辅助函数

`SECURITY DEFINER`、`STABLE`、`SET search_path = public`：

- `is_tree_owner(tid text) → boolean`
- `tree_my_role(tid text) → text` — `'owner' | 'editor' | 'viewer' | null`
- `can_read_tree(tid text) → boolean` — owner 或 collaborator
- `can_edit_tree(tid text) → boolean` — owner 或 role=`editor`

`tree_collaborators` 的 SELECT 策略宜包含「本人读自己的行」，避免 policy 再绕回 `trees` 造成递归。

### 4.3 RLS 调整方向

替换现有「仅 `auth.uid() = user_id`」策略（见 init 中的 `trees_owner_all`、`members_owner_all`、`relationships_owner_all`）。  
members/relationships 鉴权改为按 **`tree_id` 的 `can_*`**，不要再要求行上 `user_id = auth.uid()`（与「一律写 owner」配套）。

| 对象 | SELECT | INSERT/UPDATE | DELETE |
|---|---|---|---|
| `trees` | `can_read_tree(id)` | 见下「列级」；INSERT 仅 `user_id = auth.uid()` | 仅 owner |
| `members` / `relationships` | `can_read_tree(tree_id)` | `can_edit_tree(tree_id)` | `can_edit_tree(tree_id)` |
| `tree_collaborators` | owner 全表；本人可读自己的行 | 仅 owner 或仅 Edge service role | owner；或本人删自己（离开） |
| `tree_invites` | owner 管理 | owner 创建；**accept 走 Edge + service role** | owner 撤销（置 `revoked_at`） |

`trees` 列级（触发器或 `push_tree` / 专用 RPC 内强制）：

| 列 | owner | editor |
|---|---|---|
| `name` / `title_aliases` | 可写 | 可写 |
| `marriage_policy` / `date_calendar` | 可写 | **保留库内值** |
| `share_*` / `user_id` | 按现有分享逻辑；`user_id` 不可被更新改掉 | **不可改** |

### 4.4 本步验收

用两个测试账号 A（owner）、B：

- 授权前：B 读不到 A 的 trees/members
- A 插入 `tree_collaborators(B, editor)` 后：B 可读可写 members，且写入行的 `user_id` 仍为 A
- 改为 `viewer`：B 只可读、不可写

---

## 5. 第 2 步：改写 `push_tree` / 拉取 / 元数据写

**交付物：**

- 同迁移或紧随 migration 中的 `CREATE OR REPLACE FUNCTION public.push_tree(...)`
- `src/services/syncService.js`
- `src/composables/useCloudSync.js`

### 5.1 `push_tree` 行为变更

当前要点（`20261210180000_title_aliases.sql`）：`SECURITY INVOKER`，`v_uid := auth.uid()`，成员/关系插入用 `v_uid`，冲突 `ERRCODE = 'GM409'`。

改为（保持 `SECURITY INVOKER`，依赖已放宽的 RLS）：

1. 鉴权：未登录 → 原样拒绝；已登录但 `NOT can_edit_tree(v_tree_id)` 且树已存在 → 拒绝  
2. `v_owner := (SELECT user_id FROM trees WHERE id = v_tree_id)`；若树尚不存在，则仅允许「首次创建且 owner = auth.uid()」，此时 `v_owner := auth.uid()`  
3. members / relationships 的 `user_id` **一律写 `v_owner`**，禁止写协作者自己的 uid  
4. `ON CONFLICT` / `UPDATE` 时 **不要**改 `trees.user_id`；**不要**改 `share_*`  
5. 若调用者 **不是** owner：`marriage_policy` / `date_calendar` **保留库内旧值**（忽略 payload）；`name` / `title_aliases` 仍可更新  
6. `p_expected_updated_at` 乐观锁与 `GM409` **保持不变**（前端 `SYNC_CONFLICT_CODE` / `SyncConflictError` 继续可用）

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
- 本地仍有树但云端已无协作权限（被移除）→ 按 §0 清本地

### 5.3 其它写接口策略

| API（`syncService.js`） | 策略 |
|---|---|
| `updateTreeMeta` | owner：name + date_calendar + marriage_policy；editor：仅 name；viewer：拒绝 |
| `generateShareToken` / `revokeShareToken` | 仅 owner（RLS/触发器兜底） |
| `deleteCloudTree` | 仅 owner |

### 5.4 本步验收

- editor 执行 `pushTree` 后，DB 中 `members.user_id` / `relationships.user_id` 仍等于 owner  
- editor push 携带不同的 `marriage_policy` / `date_calendar` 时，库内值不变  
- editor 的 `fetchCloudTrees` 含该树且 `my_role = 'editor'`  
- viewer 调用 `push_tree` 失败  
- 两设备/两人交错推送仍能触发 `GM409` → 前端冲突框

---

## 6. 第 3 步：邀请 Edge Function

**交付物：**

- `supabase/functions/invite-tree/index.ts`  
  - CORS / `jsonResponse` / `errorResponse` / `SUPABASE_SECRET_KEYS`：对齐 `share-tree`  
  - 用户 JWT 校验 + service role 写库：对齐 `delete-account`
- `src/services/collabService.js`（前端薄封装）
- 部署说明写入 `supabase/README.md`（实现阶段再改；本规划阶段只记意图）

### 6.1 API 约定

| 动作 | 建议 | 鉴权 | 行为 |
|---|---|---|---|
| 创建邀请 | `POST` `{ action: 'create', treeId, role }` | 用户 JWT，且为 owner | 写 `tree_invites`，`expires_at = now()+5d`；返回 `{ token, url, role, expiresAt }`；不自动作废同树其它邀请 |
| 预览 | `GET ?token=` 或 `POST` preview | 可匿名 | 返回树名、角色、是否有效（未过期且未撤销）；**不**返回成员数据 |
| 接受 | `POST` `{ action: 'accept', token }` | 用户 JWT | 校验有效 → upsert `tree_collaborators`；owner 自己接受 → 拒绝；同人重复接受 → 幂等成功；**不**作废 token（他人仍可用） |
| 撤销邀请 | `POST` revokeInvite | owner JWT | 置 `revoked_at`（该 token 立即失效） |
| 移除协作者 | `POST` removeCollaborator | owner JWT | 删 `tree_collaborators` 行 |
| 离开 | `POST` leave | 协作者 JWT | 删自己的 collaborator 行 |

Token：`crypto.randomUUID()`（与分享同级强度即可）。

前端 URL 形态：`{origin}/invite/{token}`（与 `{origin}/share/{token}` 并列）。

### 6.2 本步验收

- A 创建链接 → B preview → B 登录回邀请页 → accept → B 列表「共享给我」出现该树  
- C 使用**同一** token accept 成功（一链多人）  
- 过期或撤销后 accept 失败  
- 同人第二次 accept 幂等成功  

---

## 7. 第 4 步：前端协作 UX

### 7.1 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `src/router/index.js` | 改 | 增加 `/invite/:token` |
| `src/views/InviteView.vue` | 新建 | preview + 未登录引导登录 + accept |
| `src/components/dialogs/CollabDialog.vue` | 新建 | 创建邀请、协作者列表、移除、撤销未用邀请（可多条） |
| `src/components/dialogs/ShareDialog.vue` | 不动逻辑 | 文案上与「协作」区分清楚即可 |
| `src/components/controls/TreeSwitcher.vue` | 改 | owner：「协作」入口；列表分组 + 角色徽标；协作树操作为「离开」而非「删除」 |
| `src/stores/treeListStore.js` | 改 | `myRole?: 'owner'\|'editor'\|'viewer'`；缺省视为 `owner` 兼容旧 persist |
| `src/composables/useCloudSync.js` | 改 | 合并协作树；viewer 不 push；失去权限时清本地 |
| `src/views/Home.vue`（及实际挂载 FamilyTree 处） | 改 | viewer：`:readonly="true"` **且**隐藏/禁用改谱控件（设置里婚姻日期、分享、称谓写入、清空等按矩阵） |
| `src/services/collabService.js` | 新建 | 调 invite-tree |
| `src/stores/authStore.js` / 登录弹窗 | 小改 | 邀请页约定 return path → 登录成功回 `/invite/:token`（与重置密码回 `/app` 分开） |

### 7.2 UI 原则

- 「只读分享」与「邀请协作」两个入口并列，避免用户以为分享链接能编辑。
- 树列表：**分组**「我的」/「共享给我」+ **角色徽标**。
- viewer：画布复用 `FamilyTree.readonly`；**同时**按权限矩阵收口壳层与 sync。
- 协作树（非 owner）：菜单为 **「离开」**；owner 才有删除云端族谱。

### 7.3 本步验收

- owner / editor / viewer 界面符合权限矩阵  
- 未登录打开 `/invite/:token` → 登录 → **回到邀请页**可接受  
- viewer 无法从 UI 触发会改数据的操作  
- 协作者「离开」后树从列表消失且本地三键已清  

---

## 8. 第 5 步：冲突、清理与测试

1. **冲突文案**：协作树调用 `askSyncConflict` 时传入 message，例如「其他协作者或其它设备已更新云端数据」。
2. **离开 / 被移除**：与 `treeListStore.deleteTree` 同款清理本地三键；若是当前树则切换。被移除可在下次 `fetchCloudTrees` 合并时发现并清理。
3. **测试建议：**
   - 手工 SQL / 双账号：RLS、`push_tree` 归属、editor 列保留、viewer 拒写
   - 扩展 `tests/services/syncService.test.js`：列表含协作树、无权 push
   - 一链多人 accept、同人幂等、撤销/过期（有环境则测 Edge）
4. **文档回填：** 勾选下方清单；`README.md` 主要功能可补一句「协作邀请（规划/已上线）」——仅在真正上线后改 README。

---

## 9. 建议实现顺序

1. Migration + RLS + `push_tree`（无 UI 也可用 SQL 验收）  
2. `syncService` / `treeListStore` / `useCloudSync`  
3. `invite-tree` Edge + `collabService`  
4. `InviteView` + `CollabDialog` + TreeSwitcher 分组/离开 / Home 门禁  
5. 冲突文案、清理、测试、文档勾选  

**实现阶段才改业务代码与部署；当前仓库仅有本规划文档。**

---

## 10. 后续（不在本 MVP）

- Realtime 订阅 `trees.updated_at`  
- 成员/关系级合并（替代整树覆盖冲突）  
- 邮件邀请、未注册占位  
- 转让 owner  
- 邀请「不过期」、离开后本地快照 / 拷贝为己有  

---

## 11. 实现勾选（开工后勾）

- [ ] 第 1 步：表 + 函数 + RLS  
- [ ] 第 2 步：`push_tree` / `fetchCloudTrees` / 元数据权限  
- [ ] 第 3 步：`invite-tree` + `collabService`  
- [ ] 第 4 步：邀请页 + 协作面板 + 列表分组/徽标 + viewer 门禁 + 离开  
- [ ] 第 5 步：冲突文案、清理、测试  
- [ ] 双账号手测通过（含一链多人、5 天过期、撤销）  
- [ ] `share-tree` / `/share/:token` 回归无回归  

---

## 12. 关键文件速查（实现时）

```
supabase/migrations/*_tree_collaboration.sql   # 新建
supabase/functions/invite-tree/index.ts         # 新建
supabase/functions/share-tree/index.ts          # CORS/响应参考，勿混用
supabase/functions/delete-account/index.ts      # JWT 鉴权参考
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
