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
| 8 | editor 的冲突三选一 | **只给「使用云端」/「稍后」**；「强制推送」仅 owner。非 owner 传 `p_expected_updated_at = null` 时 RPC 直接抛 `GM409`，不提供覆盖通道 |
| 9 | 协作者本地副本 | `myRole !== 'owner'` 的本地树 **永不进**「本地独有 → 上传到云端」分支；失去权限即按「被移除」清本地三键 |
| 10 | 登录态初始化 | `authStore.init()` 上移到 `App.vue` 并加幂等标记；`Home.vue` 不再调（否则 `/invite/:token` 全新加载时 `isLoggedIn` 恒为 false） |
| 11 | `trees` 敏感列 | `pullTree` 改**列白名单**；`share_token` / `share_password_hash` / `hidden_fields` / `share_blocked_until` 等永不下发给协作者 |
| 12 | 退出登录 | 退出时**非 owner 的协作树一律清本地**（owner 树仍走现有「同时清除本机族谱数据」勾选项） |

实现规格配套（与上表绑定）：

- `push_tree` 改写归属（写 `v_owner`）必须与 members/relationships/trees **RLS 同一次 migration**；仅改 RPC 会因 `WITH CHECK (auth.uid() = user_id)` 拒写。
- `can_*` / `is_tree_owner` / `tree_my_role`：`SECURITY DEFINER` + 固定 `search_path = public`，避免 RLS 递归。
- `invite-tree`：CORS / 响应形态对齐 `share-tree`；用户 JWT 鉴权对齐 `delete-account`（勿把匿名 share 模板当鉴权模板）。
- viewer 只读：`FamilyTree.readonly` **只挡画布右键**；Home / TreeSwitcher / 称谓 / 自动 sync 等须按角色门禁。
- **`user_id` 必须由 `BEFORE INSERT OR UPDATE` 触发器兜底**（见 §4.3）。RLS 的 `WITH CHECK` 只看 `can_edit_tree(tree_id)`，拦不住 editor 改写 `trees.user_id` 抢树；`updateTreeMeta` 走 PostgREST 直写，根本不经过 `push_tree`，所以「只在 RPC 内强制」一定漏。
- **敏感列白名单在服务端落**：`pullTree` 一旦放宽 SELECT，`select('*')` 会把 `share_password_hash`（无盐 SHA-256）送给每个协作者。见 §5.2。

---

## 1. 与本项目契合度检查

对照当前仓库结论：**契合，属中等改造，不必推倒重来。**

### 1.1 可直接复用

| 现有能力 | 代码位置 | 协作用法 |
|---|---|---|
| 邮箱登录 | `src/stores/authStore.js` + Supabase Auth | 接受邀请必须已登录；邀请页需 return path |
| 整树原子推送 + 乐观锁 | `push_tree` RPC（最新定义见 `supabase/migrations/20261210180000_title_aliases.sql`）、`src/services/syncService.js` → `pushTree` | 扩展权限校验与列保留；`GM409` 策略不变 |
| 冲突三选一 UI | `src/composables/askSyncConflict.js` + `src/composables/useCloudSync.js` | 协作树改冲突文案；**非 owner 只保留「使用云端 / 稍后」**，`askSyncConflict` 需支持「不给 push 选项」 |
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
| 敏感列 | `pullTree` 用 `select('*')`，靠「只有 owner 能读」才安全 | 改显式列白名单；`share_password_hash` 等永不下发协作者 |
| 归属兜底 | 仅靠 RLS 的 `user_id = auth.uid()` | 三张表加 `BEFORE INSERT OR UPDATE` 触发器强制 `user_id` |

### 1.3 实现时易踩的坑

1. 协作者 `push_tree` 若仍写 `auth.uid()`，会污染 `members.user_id` / `relationships.user_id` 归属。
2. `SECURITY INVOKER` 下写 `v_owner` 却不改 RLS → 协作者推送必败；**RPC 与 RLS 必须同迁**。
3. 只改 RLS 不改 `fetchCloudTrees`，协作者登录后树列表仍看不到协作树。
4. 仅限制 `updateTreeMeta` 不够：editor 整树 sync 仍会经 `push_tree` 覆盖婚姻/日期；须在 RPC 内对非 owner **保留** `marriage_policy` / `date_calendar` / `share_*` / `user_id`。
5. `generateShareToken` / `deleteCloudTree` 应 **仅 owner**；协作树 UI 不得把「删除」当成删云端。
6. 本地键：`zu_pu_tree_*`、`zu_pu_history_*`、`zu_pu_cloud_ts_*`。离开/被移除必须同款清理。
7. 协作树 id 来自所有者；协作者的 `createTree` 只建自己的树，不可在别人名下「新建」。
8. 勿把协作 token 塞进 `trees.share_*`；两套链路并行。
9. `FamilyTree.readonly` alone 挡不住 Home 设置/分享/称谓/自动 sync。
10. **`pullTree` 的 `select('*')` 会泄露分享密钥**：`share_password_hash` 是无盐 SHA-256，等于把所有协作者变成离线爆破者。这是放宽 SELECT 后最实的安全回退。
11. **`tree_invites.created_by` 必须 `ON DELETE CASCADE`**：`delete-account` 走 `auth.admin.deleteUser`，缺 CASCADE 时「建过邀请的用户」注销直接 FK 报错。
12. **`useCloudSync` 登录同步的 A 分支顺序是错的**：「本地独有 → 询问是否上传」跑在「合并协作树」之前。被移除的协作者本地副本会被当成「本地独有」，点上传即用 owner 的 tree_id 凭空建一棵自己的树（`p_expected_updated_at = null` 走 INSERT 分支）。必须先合并 `myRole` 再判 A 分支，且 `myRole !== 'owner'` 的本地树禁止上传。
13. **`p_expected_updated_at = null` 是强制覆盖通道**：editor 点「使用本地」会整树覆盖 owner 的最新改动且不报冲突。见 §0 决策 8。
14. **`/app` 会给协作者凭空造「默认家谱」**：`Home.onMounted` 里 `trees.length === 0` 就建一棵。新用户接受邀请后会多一个空树，需按 `myRole` 判空。
15. **离开最后一棵树后是空白页**：`deleteTree` 在列表空时把 `activeTreeId` 置 `null`，`Home.onMounted` 不会再跑。需明确「切到哪」。
16. **`nextId()` 在多写者下会同号**：`max(last+1, Date.now())`，两人同毫秒各生成一个 id 会撞，`push_tree` 的 `DISTINCT ON (m.id)` 会静默合并成一个成员。需加随机低位。
17. **`TreeSettingsDialog` 需按角色裁字段**：`openSettingsDialog` 直接传 `dateCalendar` / `marriagePolicy`，editor 一保存就撞触发器报错，必须按 `myRole` 隐藏。
18. **测试 mock 缺方法**：`tests/services/syncService.test.js` 只覆盖 `select/eq/upsert/update/delete/in/order/single`，缺 `maybeSingle` / `limit` / `or`。
19. **匿名 preview 会泄露树名**：任何拿到 token 的人都能看到「XX 家族谱」。UUID 不可猜但链接可转发，确认接受即可（不做额外脱敏）。

---

## 2. 目标与边界

### 2.1 MVP 做成

- 所有者邀请**已注册用户**（复制链接 → 对方登录 → 接受）；**一链多人**，默认 **5 天**过期，可一键撤销
- 角色：`owner`（即 `trees.user_id`，不进 collaborators 表）/ `editor` / `viewer`
- `editor`：可编辑成员与关系并 `push_tree`；可改族谱显示名与称谓别名
- `viewer`：登录态只读，树出现在自己的列表里（体验接近 Share，但是账号内）
- 冲突：继续用树级 `updated_at` + `askSyncConflict`。**owner** 三选一（使用云端 / 使用本地 / 稍后）；**editor / viewer 只有两选一**（使用云端 / 稍后），不提供「强制推送」——否则 editor 能整树覆盖 owner 的最新改动且不报冲突。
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
| 冲突时「强制推送（覆盖云端）」 | 是 | 否 | 否 |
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
  UI->>Edge: POST preview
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
**本 migration 必须同时包含：表 + `can_*` + RLS 替换 + 归属触发器 + `push_tree` 改写**（或紧随的下一文件，但不可只上线一半）。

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
-- created_by 必须 CASCADE：注销账号走 auth.admin.deleteUser，否则建过邀请的用户注销会 FK 报错
CREATE TABLE public.tree_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id     text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  role        text NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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

四个函数都必须显式收口（照 `push_tree` 的写法，勿只 `GRANT`）：

```sql
REVOKE ALL ON FUNCTION public.can_read_tree(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_tree(text) TO authenticated;
-- 其余三个同款
```

不写 `REVOKE ... FROM anon` 等于给匿名端开了一个「探测某树是否存在 / 我有没有权限」的接口。

`tree_collaborators` 的 SELECT 策略宜包含「本人读自己的行」，避免 policy 再绕回 `trees` 造成递归。

### 4.3 RLS 调整方向

替换现有「仅 `auth.uid() = user_id`」策略（见 init 中的 `trees_owner_all`、`members_owner_all`、`relationships_owner_all`）。
members/relationships 鉴权改为按 **`tree_id` 的 `can_*`**，不要再要求行上 `user_id = auth.uid()`（与「一律写 owner」配套）。

| 对象 | SELECT | INSERT/UPDATE | DELETE |
|---|---|---|---|
| `trees` | `can_read_tree(id)` | 见下「列级」；INSERT 仅 `user_id = auth.uid()` | 仅 owner |
| `members` / `relationships` | `can_read_tree(tree_id)` | `can_edit_tree(tree_id)` | `can_edit_tree(tree_id)` |
| `tree_collaborators` | owner 全表；本人可读自己的行 | 仅 owner 或仅 Edge service role | owner；或本人删自己（离开） |
| `tree_invites` | 仅 owner 可读（写操作全走 Edge service role） | 仅 Edge service role | 仅 owner（置 `revoked_at`） |

`trees` 列级（触发器或 `push_tree` / 专用 RPC 内强制）：

| 列 | owner | editor |
|---|---|---|
| `name` / `title_aliases` | 可写 | 可写 |
| `marriage_policy` / `date_calendar` | 可写 | **保留库内值** |
| `share_*` / `user_id` | 按现有分享逻辑；`user_id` 不可被更新改掉 | **不可改** |

#### 4.3.1 归属兜底必须用触发器，不能只写在 RPC 里

RLS 的 `WITH CHECK` 只看 `can_edit_tree(tree_id)`，**不校验行上的 `user_id`**。于是：

- editor 一句 `UPDATE trees SET user_id = auth.uid()` 就把树抢走（`updateTreeMeta` 走 PostgREST 直写，根本不经过 `push_tree`）；
- members/relationships 同理，editor 可以直写任意合法 uid，「一律写 owner」的约定当场作废。

替代方案（**文档定死，实现时三者同迁**）：

| 表 | 触发器 | 语义 |
|---|---|---|
| `trees` | `trees_force_owner` | `BEFORE INSERT` 强制 `NEW.user_id = auth.uid()`；`BEFORE UPDATE` 强制 `NEW.user_id = OLD.user_id` |
| `members` | `members_force_owner` | `BEFORE INSERT/UPDATE` 强制 `NEW.user_id = (SELECT user_id FROM trees WHERE id = NEW.tree_id)` |
| `relationships` | `relationships_force_owner` | 同上 |

注意与既有 `trees_updated_at` / `members_updated_at` 的执行顺序：Postgres 按触发器名**字母序**触发，`trees_force_owner` 排在 `trees_updated_at` 之前，即「先定归属、再算版本号」，符合预期。实现时若改名，需确认这个顺序仍成立。

两个必须处理的边界：

- **`auth.uid()` 可能为 NULL**（service role 上下文，如 `delete-account` / `invite-tree`）。触发器要写成 `IF auth.uid() IS NOT NULL THEN ... END IF`，否则 service role 的写入会被强行置空 `user_id` 撞 NOT NULL。当前 `share-tree` 只读、`delete-account` 只删，暂时不触发，但别留隐患。
- **`members_force_owner` 是行级触发器**，整树 push 时会按成员数各查一次 `trees`。走 `trees_pkey` 索引，可接受；若后续成员量级上千，再考虑改成 `push_tree` 内一次性算出 `v_owner` 并显式传入（触发器保留作兜底）。

### 4.4 本步验收

用两个测试账号 A（owner）、B：

- 授权前：B 读不到 A 的 trees/members
- A 插入 `tree_collaborators(B, editor)` 后：B 可读可写 members，且写入行的 `user_id` 仍为 A
- 改为 `viewer`：B 只可读、不可写
- B（editor）执行 `UPDATE trees SET user_id = B` → 被触发器回退为 A
- 匿名角色调用 `can_read_tree` → 无 EXECUTE 权限（`permission denied for function`）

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
3. members / relationships 的 `user_id` **一律写 `v_owner`**，禁止写协作者自己的 uid（触发器兜底，见 §4.3.1）
4. `ON CONFLICT` / `UPDATE` 时 **不要**改 `trees.user_id`；**不要**改 `share_*`
5. 若调用者 **不是** owner：`marriage_policy` / `date_calendar` **保留库内旧值**（忽略 payload）；`name` / `title_aliases` 仍可更新
6. `p_expected_updated_at` 乐观锁与 `GM409` **保持不变**（前端 `SYNC_CONFLICT_CODE` / `SyncConflictError` 继续可用）
7. **非 owner 传 `p_expected_updated_at = null` 时直接抛 `GM409`**：`null` 原本是「强制覆盖」语义，若不拦，editor 选「使用本地」就能整树覆盖 owner 的最新改动且不报冲突。见 §0 决策 8

第 5 条必须**两个分支都改**。现在 `INSERT ... ON CONFLICT DO UPDATE` 分支（`20261210180000_title_aliases.sql:96-103`）同样无条件覆盖 `date_calendar` / `marriage_policy`，只改 `UPDATE` 分支会漏。

推荐写法：先在 `DECLARE` 里取一次旧值，两个分支统一 `COALESCE(旧值, payload)` 或按角色三元判断，避免两处逻辑分叉。

### 5.2 `fetchCloudTrees` / `pullTree`

`src/services/syncService.js` 中现状：

```js
.from('trees').select(...).eq('user_id', userId)
```

改为返回「拥有 ∪ 协作」，每项带 `my_role`。推荐**两次查询拼装**而非 view：先用 `.eq('user_id', userId)` 拿 owned，再用 `.in('id', collaboratorTreeIds)` 拿协作树，前端按 `my_role` 打标。若坚持用 view，**必须** `CREATE VIEW ... WITH (security_invoker = true)`，否则 view 默认以定义者权限执行，直接绕过 RLS。

`pullTree`：依赖放宽后的 RLS 即可；**但必须把 `select('*')` 改成显式列白名单**。放宽 SELECT 后，`share_token` / `share_password_hash` / `hidden_fields` / `share_blocked_until` / `share_failed_attempts` / `share_access_count` / `share_last_accessed_at` 会全都下发给协作者。其中 `share_password_hash` 是无盐 SHA-256，等于把 owner 设的访问密码送给所有协作者离线爆破。

推荐：

```js
const TREE_PUBLIC_COLUMNS =
  'id, user_id, name, title_aliases, date_calendar, marriage_policy, created_at, updated_at'
```

`getCloudUpdatedAt` / `getShareToken` / `generateShareToken` 等按需各自写列，不要复用 `*`。

`useCloudSync` 合并云端列表时：

- `addTreeIfAbsent` 写入 `myRole`
- 已存在的树更新 `myRole`
- `myRole === 'viewer'` 时跳过自动/手动 push
- 本地仍有树但云端已无协作权限（被移除）→ 按 §0 清本地
- **顺序硬要求**：先按 §4/§5 拿到带 `myRole` 的完整云端列表，**再**进「本地独有」分支。当前 A 分支（`useCloudSync.js:206`）跑在合并之前，被移除的协作者本地副本会被判成「本地独有」，点上传即用 owner 的 tree_id 凭空建树。且 `myRole !== 'owner'` 的本地树**一律禁止**走 A 分支。

### 5.3 其它写接口策略

| API（`syncService.js`） | 策略 |
|---|---|
| `updateTreeMeta` | owner：name + date_calendar + marriage_policy；editor：仅 name；viewer：拒绝 |
| `generateShareToken` / `revokeShareToken` | 仅 owner（RLS/触发器兜底） |
| `deleteCloudTree` | 仅 owner |

### 5.4 本步验收

- editor 执行 `pushTree` 后，DB 中 `members.user_id` / `relationships.user_id` 仍等于 owner
- editor push 携带不同的 `marriage_policy` / `date_calendar` 时，库内值不变（**两个分支都验**：带 `p_expected_updated_at` 与不带）
- editor 的 `fetchCloudTrees` 含该树且 `my_role = 'editor'`
- viewer 调用 `push_tree` 失败
- editor 抛 `p_expected_updated_at = null` 强制推送 → 抛 `GM409`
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
| 预览 | `POST` `{ action: 'preview', token }` | 可匿名 | 返回树名、角色、是否有效（未过期且未撤销）；**不**返回成员数据 |
| 接受 | `POST` `{ action: 'accept', token }` | 用户 JWT | 见下方「accept 语义」 |
| 撤销邀请 | `POST` `{ action: 'revokeInvite', inviteId }` | owner JWT | 置 `revoked_at`（该 token 立即失效） |
| 移除协作者 | `POST` `{ action: 'removeCollaborator', treeId, userId }` | owner JWT | 删 `tree_collaborators` 行 |
| 离开 | `POST` `{ action: 'leave', treeId }` | 协作者 JWT | 删自己的 collaborator 行 |
| 列出邀请 | `POST` `{ action: 'listInvites', treeId }` | owner JWT | 返回未撤销且未过期的邀请（`CollabDialog` 需要展示「撤销」按钮） |
| 列出协作者 | `POST` `{ action: 'listCollaborators', treeId }` | owner 或该树协作者 | 返回 `{ userId, role, email/nickname }`，供成员列表展示 |

**统一约定（消除原文的「或」）：**

- 全部走 **`POST` + `{ action }`**，**不设** `GET`。分享那条链路用 `GET ?token=` 是因为它要能被浏览器直接打开；邀请页是 SPA 路由，preview/accept 都由前端 `fetch` 发起，没有直链需求。统一 POST 还能让所有 action 共用同一份 CORS 与错误映射。
- 创建/撤销/移除/列出**一律走 Edge + service role**，不开放 `tree_invites` 的 authenticated 写策略。原文 §4.3 表里「owner 创建」与 §6.1「accept 走 Edge + service role」自相矛盾，按本条统一：**`tree_invites` 仅 owner 可读，一切写操作经 Edge**。
- 错误码统一：`INVITE_NOT_FOUND` / `INVITE_EXPIRED` / `INVITE_REVOKED`（accept/preview）、`NOT_TREE_OWNER`（create/revoke/remove/listInvites 越权）、`CANNOT_INVITE_SELF`（create 时 tree.user_id = 调用者，即自己邀请自己无意义）、`ALREADY_OWNER`（accept 时当前用户就是 owner）。前端按码给文案，不要匹配 message。

**accept 语义（定死）：**

1. 校验 token：不存在 → `INVITE_NOT_FOUND`；`revoked_at` 非空 → `INVITE_REVOKED`；`expires_at < now()` → `INVITE_EXPIRED`。
2. 取 `tree.user_id`；若 `tree.user_id = 当前用户` → `ALREADY_OWNER`（owner 不能接受自己的邀请）。
3. **upsert 的冲突处理**：`ON CONFLICT (tree_id, user_id) DO UPDATE SET role = EXCLUDED.role`。即**同一人用不同角色的邀请二次 accept 时，以最新一次为准**（可以被降级，也可以被升级）。理由：邀请由 owner 主动发出，以最后一次为准符合「owner 改主意」的直觉；若要「只能升级不能降级」需额外写 `CASE`，MVP 不做。
4. **不**置 `revoked_at`、**不**改 `expires_at`：其他持有同一链接的人仍可继续接受（一链多人）。
5. 返回 `{ treeId, treeName, role }`，供前端跳转。

Token：`crypto.randomUUID()`（与分享同级强度即可）。

前端 URL 形态：`{origin}/invite/{token}`（与 `{origin}/share/{token}` 并列）。

**accept 成功后必须显式刷新列表（易漏）**：`useCloudSync` 的登录同步 watch 只监听 `isLoggedIn` **变化**（[`useCloudSync.js:192`](src/composables/useCloudSync.js)）。用户在邀请页完成 accept 时，这个 watch 早就跑完了。跳到 `/app` 后树上不去，必须刷新页面才看得见。两个可行做法：

1. `InviteView` 在 accept 成功后调一次 `fetchCloudTrees` → `addTreeIfAbsent` → `pullTree`，再 `router.push('/app')`；
2. 或干脆 `location.assign('/app')` 整页重载（MVP 可接受，代价是慢一次）。

推荐 1，但要保证「本地独有」分支不会把刚拉下来的协作树再判成待上传（见 §5.2 的顺序硬要求）。

### 6.2 本步验收

- A 创建链接 → B preview → B 登录回邀请页 → accept → B 列表「共享给我」出现该树
- C 使用**同一** token accept 成功（一链多人）
- 过期或撤销后 accept 失败，错误码分别为 `INVITE_EXPIRED` / `INVITE_REVOKED`
- 同人第二次 accept 幂等成功
- 同人先接受 editor 链接、再接受 viewer 链接 → 角色变为 `viewer`
- owner 点自己的邀请链接 → `ALREADY_OWNER`
- B 用 editor 身份调 `listCollaborators` 成功；调 `revokeInvite` 返回 `NOT_TREE_OWNER`

---

## 7. 第 4 步：前端协作 UX

### 7.1 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `src/router/index.js` | 改 | 增加 `/invite/:token` |
| `src/views/InviteView.vue` | 新建 | preview + 未登录引导登录 + accept |
| `src/components/dialogs/CollabDialog.vue` | 新建 | 创建邀请、协作者列表、移除、撤销未用邀请（可多条） |
| `src/components/dialogs/ShareDialog.vue` | 不动逻辑 | 文案上与「协作」区分清楚即可 |
| `src/components/controls/TreeSwitcher.vue` | 改 | owner：「协作」入口；列表分组 + 角色徽标；协作树操作为「离开」而非「删除」；`openSettingsDialog` 需传 `myRole` 并隐藏婚姻/日期两项 |
| `src/components/dialogs/TreeSettingsDialog.vue` | 改 | 新增 `myRole` prop；editor 隐藏 `dateCalendar` / `marriagePolicy`（否则保存即撞触发器） |
| `src/stores/treeListStore.js` | 改 | `myRole?: 'owner'\|'editor'\|'viewer'`；缺省视为 `owner` 兼容旧 persist；新增 `clearTreeLocalData(id)` 统一三键清理 |
| `src/composables/useCloudSync.js` | 改 | **先**合并带 `myRole` 的云端列表，**再**判「本地独有」；`myRole !== 'owner'` 禁止上传；viewer 不 push；失去权限时清本地 |
| `src/composables/askSyncConflict.js` | 改 | 支持「无 push 选项」模式（非 owner 只有 使用云端 / 稍后） |
| `src/views/Home.vue` | 改 | viewer/editor：`:readonly` 按角色；隐藏/禁用改谱控件（设置里婚姻日期、分享、称谓写入、清空等按矩阵）；`trees.length === 0` 时**不再**给协作者建默认树；`init()` 调用移除 |
| `src/App.vue` | 改 | `authStore.init()` 上移到这里（幂等，加 `initialized` 标记），否则 `/invite/:token` 拿不到登录态 |
| `src/components/dialogs/AuthLoginDialog.vue` | 改 | 登录成功后：若当前路由是 `/invite/:token` 则留在原地；否则回 `/app` |
| `src/services/collabService.js` | 新建 | 调 `invite-tree`（统一 POST + action） |
| `src/services/syncService.js` | 改 | `pullTree` 改列白名单；`fetchCloudTrees` 返回 `my_role` |
| `src/components/dialogs/SignOutConfirmDialog.vue` | 改 | 退出时**非 owner 的协作树一律清本地**（owner 树仍走现有勾选项） |
| `src/components/dialogs/AccountSettingsDialog.vue` | 改 | 注销账号前提示「会同时移除所有协作者」（`delete-account` 已靠 FK CASCADE 兜底） |
| `src/utils/idGen.js` | 改 | `nextId()` 加随机低位，避免多写者同毫秒撞号（见 §8 第 4 条） |
| `tests/services/syncService.test.js` | 改 | mock 补 `maybeSingle` / `limit` / `or` |

### 7.2 UI 原则

- 「只读分享」与「邀请协作」两个入口并列，避免用户以为分享链接能编辑。
- 树列表：**分组**「我的」/「共享给我」+ **角色徽标**。
- viewer：画布复用 `FamilyTree.readonly`；**同时**按权限矩阵收口壳层与 sync。
- 协作树（非 owner）：菜单为 **「离开」**；owner 才有删除云端族谱。
- **登录回跳**：`/invite/:token` 是「登录后必须留在原地」的页面，与重置密码回 `/app` 分开处理。`AuthLoginDialog` 登录成功后不要无条件 `emit('update:modelValue', false)` 了事，要判当前路由。
- **协作者不建默认树**：`Home.onMounted` 的 `trees.length === 0 && treeListStore.createTree(...)` 对 `myRole !== 'owner'` 的用户跳过（他们的树来自邀请，不该凭空多一棵空树）。
- **离开最后一棵树**：`activeTreeId` 置 `null` 后画布只剩水印。需明确兜底——建议跳回 `/`（落地页）或显示「暂无族谱，请新建或接受邀请」空状态，不要留白。

### 7.3 本步验收

- owner / editor / viewer 界面符合权限矩阵
- 未登录打开 `/invite/:token` → 登录 → **回到邀请页**可接受
- viewer 无法从 UI 触发会改数据的操作
- editor 打开「编辑族谱」看不到婚姻/日期两项
- 协作者「离开」后树从列表消失且本地三键已清
- 协作者离开最后一棵树后有明确去向（空状态或落地页），不是白屏
- 新用户 accept 后进入 `/app` **没有**多余的「默认家谱」

---

## 8. 第 5 步：冲突、清理与测试

1. **冲突文案**：协作树调用 `askSyncConflict` 时传入 message，例如「其他协作者或其它设备已更新云端数据」。非 owner 不传 `pushText`（组件按「无 push 选项」降级为「使用云端 / 稍后」）。
2. **离开 / 被移除**：与 `treeListStore.deleteTree` 同款清理本地三键；若是当前树则切换。被移除可在下次 `fetchCloudTrees` 合并时发现并清理。
   - **不要**在「本地独有」分支里处理移除：两者判据相反，见 §1.3 第 12 条。
   - 清理动作收敛成 `treeListStore.clearTreeLocalData(id)`（`zu_pu_tree_*` / `zu_pu_history_*` / `zu_pu_cloud_ts_*`），`deleteTree` 与「离开」共用，避免三处各写一遍漏键。
3. **退出登录**：`signOut` 时**非 owner 的协作树一律清本地**。当前 `SignOutConfirmDialog` 只有「同时清除本机族谱数据」一个勾选项，且 `authStore.signOut()` 本身不清任何东西（[`authStore.js:76`](src/stores/authStore.js)）。协作上线后，同一浏览器换账号会直接看到上一个人的协作树数据（含 viewer 无权看的树）。owner 树仍尊重勾选项。
4. **同毫秒撞 id**：`src/utils/idGen.js` 用 `max(last+1, Date.now())`，两台设备在同一毫秒各生成一个 id 就会拿到同一个 bigint，`push_tree` 的 `DISTINCT ON (m.id)` 会把它们**静默合并成一个成员**。单写者时代不可能撞，协作后是可复现的静默丢数据。
   - 推荐：`id = Date.now() * 1000 + (sessionBase + counter++) % 1000`，其中 `sessionBase = random(0..999)` 每个页面会话只取一次。这样**单设备内绝对不撞**（counter 单调），跨设备同毫秒撞的概率降到 1/1000 而不是 100%；数值约 `1.7e15`，仍在 `Number.MAX_SAFE_INTEGER`（`9e15`）内，`bigint` 列无压力。
   - `reserveIds()` 语义不变（`id > last` 时抬高 `last`），只是 `last` 的量级变了，无需额外改动。
   - 或调 `push_tree` 在 `DISTINCT ON` 前检测「同 id 不同内容」并抛错。**MVP 选前者即可**，后者留作后续。
5. **测试建议：**
   - 手工 SQL / 双账号：RLS、`push_tree` 归属、editor 列保留（两个分支）、viewer 拒写、editor 抢 `user_id` 被触发器回退
   - 扩展 `tests/services/syncService.test.js`：列表含协作树、`myRole` 透传、无权 push；**先补 mock 的 `maybeSingle` / `limit` / `or`**
   - 一链多人 accept、同人幂等（含角色覆盖）、撤销/过期（有环境则测 Edge）
6. **文档回填：** 勾选下方清单；`README.md` 主要功能可补一句「协作邀请（规划/已上线）」——仅在真正上线后改 README。
7. **`supabase/README.md`**：原文「新建项目执行全量初始化 SQL 即可」与 §4「不要改 `init_schema.sql`」冲突。MVP 阶段在 README 的增量文件表格里加一行 `*_tree_collaboration.sql` 并注明「须先于对应前端版本执行」；若历史数据可清空，也可直接并进 init（它本来就可重跑且带 `DROP ... CASCADE`）。

---

## 9. 建议实现顺序

1. Migration + RLS + 归属触发器 + `push_tree`（无 UI 也可用 SQL 验收）
2. `syncService`（列白名单 + `my_role`）/ `treeListStore`（`myRole` + `clearTreeLocalData`）/ `useCloudSync`（合并顺序）/ `idGen` / `authStore.init()` 上移 `App.vue` + `AuthLoginDialog` 回跳
3. `invite-tree` Edge + `collabService`
4. `InviteView` + `CollabDialog` + TreeSwitcher 分组/离开 + `TreeSettingsDialog` 角色裁剪 + Home 门禁
5. 冲突文案、清理（含 `signOut`）、测试、文档勾选

> 第 2 步里的 `init()` 上移是第 4 步的前置：不做的话 `/invite/:token` 全新加载时 `isLoggedIn` 恒为 `false`，邀请页会误判未登录。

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

- [ ] 第 1 步：表 + 函数 + RLS + 归属触发器
- [ ] 第 2 步：`push_tree` / `fetchCloudTrees` / `pullTree` 列白名单 / 元数据权限 / `idGen` / `init()` 上移
- [ ] 第 3 步：`invite-tree` + `collabService`
- [ ] 第 4 步：邀请页 + 协作面板 + 列表分组/徽标 + viewer 门禁 + 离开
- [ ] 第 5 步：冲突文案、清理（含 `signOut`）、测试
- [ ] 双账号手测通过（含一链多人、5 天过期、撤销、角色覆盖）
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
src/utils/idGen.js
src/App.vue                                     # init() 上移
src/router/index.js
src/views/InviteView.vue                        # 新建
src/views/ShareView.vue                         # 对照只读体验
src/components/dialogs/CollabDialog.vue         # 新建
src/components/dialogs/ShareDialog.vue
src/components/dialogs/TreeSettingsDialog.vue   # myRole 裁剪
src/components/dialogs/AuthLoginDialog.vue      # 登录回跳
src/components/dialogs/SignOutConfirmDialog.vue # 退出清协作树
src/components/controls/TreeSwitcher.vue
src/components/FamilyTree.vue
tests/services/syncService.test.js
docs/collaboration-mvp.md                       # 本文
docs/product-roadmap.md
```
