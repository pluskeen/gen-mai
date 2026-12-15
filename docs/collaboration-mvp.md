# 协作能力分步实现计划（MVP）

> **状态：MVP 已落地**（见文末勾选与 [collaboration-self-test.md](./collaboration-self-test.md)）  
> **目标：** 从「单所有者同步 + 只读分享」升级为「邀请已注册用户协作」  
> **产品优先级：** 见 [`product-roadmap.md`](./product-roadmap.md)（P0）

本文档是协作 MVP 的**实现说明书与决策存档**。后续改协作行为时先改本文再改代码，避免漂移。

---

## 0. 已拍板产品决策

施工前已定（勿在实现时自行改语义）：

| # | 议题 | 决定 |
|---|---|---|
| 1 | 邀请链接 | **一链多人**：同一 token 可被多名已注册用户接受，直到过期或撤销；同人重复接受幂等成功 |
| 2 | editor 树级设置 | **成员关系 + 称谓别名**；**族谱名称 / 婚姻制度 / 日期偏好 / 只读分享**仅 owner（须在触发器 + `push_tree` 强制，不只藏 UI） |
| 3 | 离开 / 被移除 | **清本地**：列表移除 + 清 `zu_pu_tree_*` / `zu_pu_history_*` / `zu_pu_cloud_ts_*`；当前树则切换 |
| 4 | 协作树「删除」 | **只显示「离开」**；真正删云端族谱仅 owner |
| 5 | 过期与多邀请 | 默认 **5 天**；**无「不过期」选项**；同一树 **允许多条**未用邀请（可分别撤销） |
| 6 | 登录回跳 | 未登录打开邀请页 → 登录成功后 **必须回到** `/invite/:token`（勿落到 `/app`） |
| 7 | 树列表展示 | **分组**「我的」/「共享给我」+ **协作徽标**（协作者一律可编辑） |
| 8 | editor 的冲突三选一 | **只给「使用云端」/「稍后」**；「强制推送」仅 owner。非 owner 传 `p_expected_updated_at = null` 时 RPC 直接抛 `GM409`，不提供覆盖通道 |
| 9 | 协作者本地副本 | `myRole !== 'owner'` 的本地树 **永不进**「本地独有 → 上传到云端」分支；失去权限即按「被移除」清本地三键 |
| 10 | 登录态初始化 | `authStore.init()` 上移到 `App.vue` 并加幂等标记；`Home.vue` 不再调（否则 `/invite/:token` 全新加载时 `isLoggedIn` 恒为 false） |
| 11 | `trees` 敏感列 | `pullTree` 改**列白名单**；`share_token` / `share_password_hash` / `hidden_fields` / `share_blocked_until` 等永不下发给协作者 |
| 12 | 退出登录 | **先上传「我的族谱」，成功才清本地**；上传失败的保留在本机，下次登录按 `ownerUserId` 静默补传。非 owner 协作树一律清本地（永不上传）。草稿树（`ownerUserId = null`）原样保留。不再提供「同时清除本机数据」勾选项 |
| 13 | 建树时机 | **永不自动建树**。任何状态（未登录 / 新账号 / 被移除 / 清空数据）下列表为空都进入**空状态引导页**，用户点「新建族谱 / 导入备份」才建。无族谱时左上角的族谱选择器也不展示（只留登录/同步入口）。理由见下方「为什么不做隐式建树」。 |
| 14 | 本地数据归属 | 每棵树带 `ownerUserId`（schema v6）。**登录时按归属分流**：本账号的静默补传、其他账号的清除、`null` 草稿的询问「加入 / 删除」。**禁止**用「云端有没有这棵树」去猜归属——草稿、他账号残留、本账号待补传，三者本地表现相同。 |

**为什么不做隐式建树**

早期 `Home.onMounted` 里 `trees.length === 0` 就建一棵「默认家谱」。协作上线后，「列表为空」的成因分化成至少四种：新访客、退出登录后、被协作者移除后、云同步尚未完成。任何一种「用条件去猜」的判据（按 `myRole`、按是否登录、按云端是否还有树）都会随场景增加而漏一种。

改成「空列表 = 空状态，建树必须由用户动作触发」后，判据只剩一个，不会随场景膨胀；代价是必须把空状态做成真正可用的一屏（含新建与导入两个入口），而不是一行淡字。相关的三处隐式建树已全部移除：`Home.onMounted`、`SignOutConfirmDialog`、`AccountSettingsDialog`。

另一个配套变化：**只有一个族谱时也允许删除**。早期 `handleDelete` 用 `trees.length <= 1` 禁用删除按钮，用户会被锁死在一棵没用的空树上；现在允许删到零棵，删完由空状态引导页接管，同时清空画布数据并复位校验结果。

实现规格配套（与上表绑定）：

- `push_tree` 改写归属（写 `v_owner`）必须与 members/relationships/trees **RLS 同一次 migration**；仅改 RPC 会因 `WITH CHECK (auth.uid() = user_id)` 拒写。
- `can_*` / `is_tree_owner` / `tree_my_role`：`SECURITY DEFINER` + 固定 `search_path = public`，避免 RLS 递归。
- `invite-tree`：CORS / 响应形态对齐 `share-tree`；用户 JWT 鉴权对齐 `delete-account`（勿把匿名 share 模板当鉴权模板）。
- 协作只有「可编辑」一种角色：`FamilyTree.readonly` 仅用于**只读分享**（ShareView），与协作无关。
- **`user_id` 必须由 `BEFORE INSERT OR UPDATE` 触发器兜底**（见 §4.3）。RLS 的 `WITH CHECK` 只看 `can_edit_tree(tree_id)`，拦不住 editor 改写 `trees.user_id` 抢树；`updateTreeMeta` 走 PostgREST 直写，根本不经过 `push_tree`，所以「只在 RPC 内强制」一定漏。
- **敏感列白名单在服务端落**：`pullTree` 一旦放宽 SELECT，`select('*')` 会把 `share_password_hash`（无盐 SHA-256）送给每个协作者。见 §5.2。

---

## 1. 与本项目契合度检查

对照当前仓库结论：**契合，属中等改造，不必推倒重来。**

### 1.1 可直接复用

| 现有能力 | 代码位置 | 协作用法 |
|---|---|---|
| 邮箱登录 | `src/stores/authStore.js` + Supabase Auth | 接受邀请必须已登录；邀请页需 return path |
| 整树原子推送 + 乐观锁 | `push_tree` RPC（见 `supabase/migrations/20261204000001_init_schema.sql`）、`src/services/syncService.js` → `pushTree` | 扩展权限校验与列保留；`GM409` 策略不变 |
| 冲突三选一 UI | `src/composables/askSyncConflict.js` + `src/composables/useCloudSync.js` | 协作树改冲突文案；**非 owner 只保留「使用云端 / 稍后」**，`askSyncConflict` 需支持「不给 push 选项」 |
| 多族谱列表（本地 persist） | `src/stores/treeListStore.js` | 元数据增加 `myRole`；列表分组 |
| 只读渲染 | `src/components/FamilyTree.vue` 的 `readonly`、`src/views/ShareView.vue` | 仅供**只读分享**使用 |
| 只读分享（独立产品能力） | `trees.share_*`、`supabase/functions/share-tree`、`/share/:token`、`ShareDialog.vue` | **保留且不混用 token** |

### 1.2 必须改动的硬点

| 问题 | 现状 | MVP 要求 |
|---|---|---|
| 推送归属 | `push_tree` 内 `v_uid := auth.uid()`，members/relationships 写调用者 | 一律写 **树所有者** `trees.user_id` |
| 云端列表 | `fetchCloudTrees`：`.eq('user_id', userId)` | 「我拥有 ∪ 我协作」，带 `my_role` |
| 行级权限 | RLS 仅 `auth.uid() = user_id` | 改为 `can_read_tree` / `can_edit_tree`（按树归属，非行上 uid） |
| 邀请模型 | 无 | 新表 `tree_collaborators` + `tree_invites` + Edge `invite-tree` |
| 前端入口 | 仅有「只读分享」 | 新增协作面板、`/invite/:token`、离开 |
| 敏感列 | `pullTree` 用 `select('*')`，靠「只有 owner 能读」才安全 | 改显式列白名单；`share_password_hash` 等永不下发协作者 |
| 归属兜底 | 仅靠 RLS 的 `user_id = auth.uid()` | 三张表加 `BEFORE INSERT OR UPDATE` 触发器强制 `user_id` |

### 1.3 实现时易踩的坑

1. 协作者 `push_tree` 若仍写 `auth.uid()`，会污染 `members.user_id` / `relationships.user_id` 归属。
2. `SECURITY INVOKER` 下写 `v_owner` 却不改 RLS → 协作者推送必败；**RPC 与 RLS 必须同迁**。
3. 只改 RLS 不改 `fetchCloudTrees`，协作者登录后树列表仍看不到协作树。
4. 仅限制 `updateTreeMeta` 不够：editor 整树 sync 仍会经 `push_tree` 覆盖名称/婚姻/日期；须在 RPC 与 `trees_force_owner` 触发器内对非 owner **保留** `name` / `marriage_policy` / `date_calendar` / `user_id`。
5. `generateShareToken` / `deleteCloudTree` 应 **仅 owner**；协作树 UI 不得把「删除」当成删云端。
6. 本地键：`zu_pu_tree_*`、`zu_pu_history_*`、`zu_pu_cloud_ts_*`。离开/被移除必须同款清理。
7. 协作树 id 来自所有者；协作者的 `createTree` 只建自己的树，不可在别人名下「新建」。
8. 勿把协作 token 塞进 `trees.share_*`；两套链路并行。
9. `FamilyTree.readonly` alone 挡不住 Home 设置/分享/称谓/自动 sync。
10. **`pullTree` 的 `select('*')` 会泄露分享密钥**：`share_password_hash` 是无盐 SHA-256，等于把所有协作者变成离线爆破者。这是放宽 SELECT 后最实的安全回退。
11. **`tree_invites.created_by` 必须 `ON DELETE CASCADE`**：`delete-account` 走 `auth.admin.deleteUser`，缺 CASCADE 时「建过邀请的用户」注销直接 FK 报错。
12. **`useCloudSync` 登录同步的 A 分支顺序是错的**：「本地独有 → 询问是否上传」跑在「合并协作树」之前。被移除的协作者本地副本会被当成「本地独有」，点上传即用 owner 的 tree_id 凭空建一棵自己的树（`p_expected_updated_at = null` 走 INSERT 分支）。必须先合并 `myRole` 再判 A 分支，且 `myRole !== 'owner'` 的本地树禁止上传。
13. **`p_expected_updated_at = null` 是强制覆盖通道**：editor 点「使用本地」会整树覆盖 owner 的最新改动且不报冲突。见 §0 决策 8。
14. **`/app` 曾会给协作者凭空造「默认家谱」**：`Home.onMounted` 里 `trees.length === 0` 就建一棵，协作者被移除后进 `/app` 即复现。**已彻底移除自动建树**（见 §0 决策 20）：空列表一律进入空状态引导页，由用户显式点击「新建族谱 / 导入备份」。同时 `deleteTree` / 退出登录 / 注销账号都不再补建空树。
15. **离开最后一棵树后是空白页**：`deleteTree` 在列表空时把 `activeTreeId` 置 `null`。现在由空状态卡片承载，并在 `mergeCloudTreeList` 里补了「有树但无激活 → 切到第一棵」，避免清本地后明明云端有树却停在空页。
16. **`nextId()` 在多写者下会同号**：`max(last+1, Date.now())`，两人同毫秒各生成一个 id 会撞，`push_tree` 的 `DISTINCT ON (m.id)` 会静默合并成一个成员。已改为「毫秒 * 1000 + 会话内单调低位」。
17. **协作者无「编辑族谱」入口**：共享树菜单只有导出 / 离开；族谱名称与树级设置仅 owner。服务端：`trees_force_owner` 锁 `name`，`push_tree` 对非 owner 保留原名。
18. **测试 mock 缺方法**：`tests/services/syncService.test.js` 只覆盖 `select/eq/upsert/update/delete/in/order/single`，缺 `maybeSingle` / `limit` / `or`。
19. **匿名 preview 会泄露树名与邀请人展示名**：任何拿到 token 的人都能看到「xxx 创建了「XX」」。UUID 不可猜但链接可转发，确认接受即可（不做额外脱敏）。

---

## 2. 目标与边界

### 2.1 MVP 做成

- 所有者邀请**已注册用户**（复制链接 → 对方登录 → 接受）；**一链多人**，默认 **5 天**过期，可一键撤销
- 角色：`owner`（即 `trees.user_id`，不进 collaborators 表）/ `editor`（协作者）
- `editor`：可编辑成员与关系并 `push_tree`；可改称谓别名；**不可**改族谱名称 / 婚姻制度 / 日期偏好
- 冲突：继续用树级 `updated_at` + `askSyncConflict`。**owner** 三选一（使用云端 / 使用本地 / 稍后）；**editor 只有两选一**（使用云端 / 稍后），不提供「强制推送」——否则 editor 能整树覆盖 owner 的最新改动且不报冲突。
- 树列表：**「我的」/「共享给我」分组 + 协作徽标**

### 2.2 本轮明确不做

Realtime 共编、OT/CRDT、支系/成员级分权、邮件发送、匿名协作者、转让所有权、邀请「不过期」、离开后保留本地快照/拷贝为己有。

### 2.3 角色权限矩阵

| 动作 | owner | editor（协作者） |
|---|---|---|
| 读树 / pull | 是 | 是 |
| 编辑成员关系并 push | 是 | 是 |
| 改族谱名称 | 是 | 否 |
| 改称谓别名 | 是 | 是 |
| 改婚姻制度 / 日期偏好 | 是 | 否 |
| 生成/撤销只读分享 | 是 | 否 |
| 邀请/移除协作者、撤销邀请 | 是 | 否 |
| 删除云端族谱 | 是 | 否 |
| 冲突时「强制推送（覆盖云端）」 | 是 | 否 |
| 离开协作（清本地） | — | 是 |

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

**交付物：** 已并入全量  
`supabase/migrations/20261204000001_init_schema.sql`  

表 + `can_*` + RLS + 归属触发器 + 协作版 `push_tree` 均在 init 中；可清空数据时直接重跑 init。

### 4.1 表结构（示意）

```sql
CREATE TABLE public.tree_collaborators (
  tree_id    text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'editor' CHECK (role = 'editor'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tree_id, user_id)
);

-- 一链多人：有效性只看 expires_at / revoked_at，不靠「已接受」作废整链
-- created_by 必须 CASCADE：注销账号走 auth.admin.deleteUser，否则建过邀请的用户注销会 FK 报错
CREATE TABLE public.tree_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id     text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  role        text NOT NULL DEFAULT 'editor' CHECK (role = 'editor'),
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
- 同一 `tree_id` **允许多条**未撤销且未过期的邀请（例如重复创建）。
- 创建时 `expires_at = now() + interval '5 days'`；**无**「不过期」路径。
- 约束：`tree_collaborators.user_id` 不得等于该树 `trees.user_id`（accept 时拒绝，或加触发器）。

### 4.2 辅助函数

`SECURITY DEFINER`、`STABLE`、`SET search_path = public`：

- `is_tree_owner(tid text) → boolean`
- `tree_my_role(tid text) → text` — `'owner' | 'editor' | null`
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
| `name` | 可写 | **保留库内值**（`trees_force_owner` + `push_tree`） |
| `title_aliases` | 可写 | 可写 |
| `marriage_policy` / `date_calendar` | 可写 | **保留库内值** |
| `share_*` / `user_id` | 按现有分享逻辑；`user_id` 不可被更新改掉 | **不可改** |

#### 4.3.1 归属兜底必须用触发器，不能只写在 RPC 里

RLS 的 `WITH CHECK` 只看 `can_edit_tree(tree_id)`，**不校验行上的 `user_id`**。于是：

- editor 一句 `UPDATE trees SET user_id = auth.uid()` 就把树抢走（`updateTreeMeta` 走 PostgREST 直写，根本不经过 `push_tree`）；
- members/relationships 同理，editor 可以直写任意合法 uid，「一律写 owner」的约定当场作废。

替代方案（**文档定死，实现时三者同迁**）：

| 表 | 触发器 | 语义 |
|---|---|---|
| `trees` | `trees_force_owner` | `BEFORE INSERT` 强制 `NEW.user_id = auth.uid()`；`BEFORE UPDATE` 强制 `NEW.user_id = OLD.user_id`；非 owner 另锁 `name` / `marriage_policy` / `date_calendar` |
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
- 协作者（editor）：B 可读可写
- B（editor）执行 `UPDATE trees SET user_id = B` → 被触发器回退为 A
- 匿名角色调用 `can_read_tree` → 无 EXECUTE 权限（`permission denied for function`）

---

## 5. 第 2 步：改写 `push_tree` / 拉取 / 元数据写

**交付物：**

- 同迁移或紧随 migration 中的 `CREATE OR REPLACE FUNCTION public.push_tree(...)`
- `src/services/syncService.js`
- `src/composables/useCloudSync.js`

### 5.1 `push_tree` 行为变更

协作前要点：`SECURITY INVOKER`，`v_uid := auth.uid()`，成员/关系插入用 `v_uid`，冲突 `ERRCODE = 'GM409'`。

改为（保持 `SECURITY INVOKER`，依赖已放宽的 RLS）：

1. 鉴权：未登录 → 原样拒绝；已登录但 `NOT can_edit_tree(v_tree_id)` 且树已存在 → 拒绝
2. `v_owner := (SELECT user_id FROM trees WHERE id = v_tree_id)`；若树尚不存在，则仅允许「首次创建且 owner = auth.uid()」，此时 `v_owner := auth.uid()`
3. members / relationships 的 `user_id` **一律写 `v_owner`**，禁止写协作者自己的 uid（触发器兜底，见 §4.3.1）
4. `ON CONFLICT` / `UPDATE` 时 **不要**改 `trees.user_id`；**不要**改 `share_*`
5. 若调用者 **不是** owner：`name` / `marriage_policy` / `date_calendar` **保留库内旧值**（忽略 payload）；`title_aliases` 仍可更新
6. `p_expected_updated_at` 乐观锁与 `GM409` **保持不变**（前端 `SYNC_CONFLICT_CODE` / `SyncConflictError` 继续可用）
7. **非 owner 传 `p_expected_updated_at = null` 时直接抛 `GM409`**：`null` 原本是「强制覆盖」语义，若不拦，editor 选「使用本地」就能整树覆盖 owner 的最新改动且不报冲突。见 §0 决策 8

第 5 条必须**两个分支都改**（`UPDATE` 与 `INSERT ... ON CONFLICT`）。init 中的协作版 `push_tree` 已按角色在 `DECLARE` 取旧值后统一写入。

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
- 本地仍有树但云端已无协作权限（被移除）→ 按 §0 清本地
- **顺序硬要求**：先按 §4/§5 拿到带 `myRole` 的完整云端列表，**再**进「本地独有」分支。当前 A 分支（`useCloudSync.js:206`）跑在合并之前，被移除的协作者本地副本会被判成「本地独有」，点上传即用 owner 的 tree_id 凭空建树。且 `myRole !== 'owner'` 的本地树**一律禁止**走 A 分支。

### 5.3 其它写接口策略

| API（`syncService.js`） | 策略 |
|---|---|
| `updateTreeMeta` | 仅 owner：name + date_calendar + marriage_policy；协作者无入口 |
| `generateShareToken` / `revokeShareToken` | 仅 owner（RLS/触发器兜底） |
| `deleteCloudTree` | 仅 owner |

### 5.4 本步验收

- editor 执行 `pushTree` 后，DB 中 `members.user_id` / `relationships.user_id` 仍等于 owner
- editor push 携带不同的 `name` / `marriage_policy` / `date_calendar` 时，库内值不变（**两个分支都验**：带 `p_expected_updated_at` 与不带）
- editor 的 `fetchCloudTrees` 含该树且 `my_role = 'editor'`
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
| 预览 | `POST` `{ action: 'preview', token }` | 可匿名 | 返回树名、`inviterName`（邀请人展示名）、角色、是否有效；**不**返回成员数据 |
| 接受 | `POST` `{ action: 'accept', token }` | 用户 JWT | 见下方「accept 语义」 |
| 撤销邀请 | `POST` `{ action: 'revokeInvite', inviteId }` | owner JWT | 置 `revoked_at`（该 token 立即失效） |
| 移除协作者 | `POST` `{ action: 'removeCollaborator', treeId, userId }` | owner JWT | 删 `tree_collaborators` 行 |
| 离开 | `POST` `{ action: 'leave', treeId }` | 协作者 JWT | 删自己的 collaborator 行 |
| 查创建者 | `POST` `{ action: 'getTreeOwner', treeId }` | owner 或该树协作者 | 返回 `{ ownerName, treeName }`，离开确认文案用 |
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
- owner 点自己的邀请链接 → `ALREADY_OWNER`
- B 用 editor 身份调 `listCollaborators` 成功；调 `revokeInvite` 返回 `NOT_TREE_OWNER`

---

## 7. 第 4 步：前端协作 UX

### 7.1 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `src/router/index.js` | 改 | 增加 `/invite/:token` |
| `src/views/InviteView.vue` | 新建 | preview（含邀请人文案）+ 未登录引导登录 + accept |
| `src/components/dialogs/CollabDialog.vue` | 新建 | 创建邀请、协作者列表、移除、撤销未用邀请（可多条） |
| `src/components/dialogs/ShareDialog.vue` | 不动逻辑 | 文案上与「协作」区分清楚即可 |
| `src/components/controls/TreeSwitcher.vue` | 改 | owner：「协作」入口；列表分组 + 角色徽标；协作树仅「导出 / 离开」（无「编辑族谱」）；离开确认含创建者名 |
| `src/components/dialogs/TreeSettingsDialog.vue` | 改 | 仅 owner 打开；名称 / 日期偏好 / 婚姻制度 |
| `src/stores/treeListStore.js` | 改 | `myRole?: 'owner'\|'editor'`；缺省视为 `owner` 兼容旧 persist；新增 `clearTreeLocalData(id)` 统一三键清理 |
| `src/composables/useCloudSync.js` | 改 | **先**合并带 `myRole` 的云端列表，**再**判「本地独有」；`myRole !== 'owner'` 禁止上传；失去权限时清本地 |
| `src/composables/askSyncConflict.js` | 改 | 支持「无 push 选项」模式（非 owner 只有 使用云端 / 稍后） |
| `src/views/Home.vue` | 改 | 协作者：隐藏/禁用改谱控件（设置里婚姻日期、分享、清空等按矩阵）；`trees.length === 0` 时**不再**给协作者建默认树；`init()` 调用移除 |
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
- 协作者：按权限矩阵收口壳层与 sync（无只读视角）。
- 协作树（非 owner）：菜单为 **「离开」**；owner 才有删除云端族谱。
- **登录回跳**：`/invite/:token` 是「登录后必须留在原地」的页面，与重置密码回 `/app` 分开处理。`AuthLoginDialog` 登录成功后不要无条件 `emit('update:modelValue', false)` 了事，要判当前路由。
- **协作者不建默认树**：`Home.onMounted` 的 `trees.length === 0 && treeListStore.createTree(...)` 对 `myRole !== 'owner'` 的用户跳过（他们的树来自邀请，不该凭空多一棵空树）。
- **离开/删除最后一棵树**：`activeTreeId` 置 `null` 后画布只剩水印。**已修**：显示空状态引导页（「还没有族谱」+ 新建族谱 / 导入备份），并隐藏族谱选择器等无对象可操作的控件。

### 7.3 本步验收

- owner / editor 界面符合权限矩阵
- 未登录打开 `/invite/:token` → 登录 → **回到邀请页**可接受；文案为「xxx 创建了「树名」，邀请你一起维护」
- 协作者可编辑成员与关系，无只读视角；**无**「编辑族谱」入口
- 协作者「离开」确认为「确认离开 xxx 创建的「树名」？」；离开后树从列表消失且本地三键已清
- 协作者离开最后一棵树后有明确去向（空状态或落地页），不是白屏
- 新用户 accept 后进入 `/app` **没有**多余的「默认家谱」

---

## 8. 同一份家谱的冲突处理流程（已实现）

> 本节描述**当前线上实现**（不是规划）。改同步逻辑前先读这一节。

### 8.0 一句话模型

云端一份家谱只有一个版本。每个人的本地是一份**副本**，`push_tree` 是**整树替换**（payload 里没有的成员/关系会被删除）。因此所有安全机制都在回答同一个问题：**「这次整树替换会不会把别人/别处的数据删掉？」**

为了不把复杂度堆在"合并"上，当前采用 **单写者 + 乐观锁 + 破坏性收缩拦截 + 覆盖前快照** 的四层防线，而不是字段级合并。

### 8.1 四层防线

| 层 | 位置 | 作用 | 失败时表现 |
|---|---|---|---|
| 1. 乐观锁 | `push_tree(p_expected_updated_at)` | 检测「我读到的是不是最新」 | `GM409` 冲突，前端弹选择框 |
| 2. 列权限 | `REVOKE UPDATE (updated_at)` | 禁止客户端伪造时间戳绕过锁 | `42501` 权限错误 |
| 3. 收缩拦截 | `evaluateShrink` + `useCloudSync.confirmDestructiveShrink` | 拦住「整树替换要删掉大量云端数据」 | 弹二次确认，可取消 |
| 4. 覆盖前快照 | `backupBeforeOverwrite` | 即使真被覆盖，本地也能一键恢复 | 写入 `zu_pu_history_{treeId}` |

关键点：**第 1 层只防"覆盖别人刚写的东西"，防不了"我有意/无意地用不完整数据覆盖"**。第 3、4 层专治后者——这正是 39 人 39 关系被一次同步覆盖成 1 人 0 关系的事故根因。

### 8.2 推送流程（所有 push 入口统一）

```
用户编辑 / 自动同步 / 强制推送
        │
        ▼
pushGuarded()  ◀── 唯一推送入口，禁止旁路直调 pushTree
        │
        ├─ getCloudCounts(treeId)  取云端人数/关系数（head 精确计数）
        ├─ evaluateShrink(cloud, local)
        │     ├─ 本地成员为 0 且云端非空        → 拦截
        │     ├─ 丢失 ≥ max(5, ceil(云端×30%)) → 拦截
        │     └─ 否则放行（正常删几个人不打扰）
        │
        ├─ 拦截 → ElMessageBox 二次确认
        │     ├─ 取消 → setSyncConflict() 并终止（云端零改动）
        │     └─ 仍然同步 → 记住签名，本次会话不再重复问
        ▼
push_tree(treeId, name, payload, expectedTs)
        │
        ├─ GM409（云端已被别人更新） → setSyncConflict() → 弹「拉取 / 强制推送」
        └─ 成功 → setLocalCloudTs(updatedAt) → setSyncSuccess()
```

> `pushGuarded` 收敛了全部 4 个推送点：常规同步、切换族谱「保留本地」、登录时上传本地独有族谱、登录冲突「强制推送」。**不要新增直调 `pushTree` 的代码路径**，否则会绕过第 3 层防线。
>
> **同步状态也统一由 `pushGuarded` 维护**（`setSyncing` / `setSyncSuccess` / `setSyncError` / `setSyncConflict` + `setLocalCloudTs`）。这 4 个推送点里只有「常规同步」会经过 `syncToCloud`，其余三个若把状态写在 `syncToCloud` 里，推送成功后左上角会一直停在「未同步」。新增推送点直接调 `pushGuarded` 即自动获得状态刷新。

### 8.3 本地 / 云端生命周期：按「归属」分流，不按「列表差异」猜

**每棵树带 `ownerUserId`**（`treeListStore`，schema v6 起）：

| `ownerUserId` | 含义 | 来源 |
|---|---|---|
| 字符串 | 已归属该账号 | 登录状态下新建 / 导入；从云端拉回；草稿被认领 |
| `null` | **草稿**：未登录时创建、从未上传 | 未登录时新建 / 导入 |

#### 登录时的处置矩阵

顺序硬要求：先合并云端列表与 `myRole`，**再**按归属分流本地树。

| 本地树状态 | 处置 |
|---|---|
| 归属 = 当前账号，云端没有 | **静默补传**（上次退出时上传失败的），不再询问 |
| 归属 = 其他账号 | 清本地 + 提示，**绝不上传**（否则撞 42501 或推成自己的） |
| 归属 = `null`（草稿） | 询问「加入当前账号 / 从本机删除」，删除为**次要**按钮 |
| 归属 = 当前账号，云端也有 | 按时间戳 pull / push（原逻辑） |
| `myRole === 'editor'` | 不进此分支，按被移除规则处理 |

**为什么不再用「云端有没有这棵树」当判据**：未登录时建的草稿、别的账号退出时留下的树、本账号上传失败的树，三者在本地长得一模一样。按差异猜，必然把其中一种判错——历史上「点暂不上传、第一次编辑就被静默推上云」正是这么来的。

#### 草稿护栏（关键防线）

`pushGuarded` 里：`ownerUserId === null` 的树**一律拒绝推送**。

原因：`push_tree` 对云端不存在的 id 走「首次创建 → 调用者成为 owner」。若不拦，用户选了「不加入账号」的草稿，只要编辑一次（触发防抖同步）就会被静默推成自己的——「不上传」的承诺当场破功。

#### 新建 / 导入的归属写入

`createTree(name, { ownerUserId })`、`applyImport(tree, store, mode, { ownerUserId })`：
已登录传 `authStore.userId`，未登录传 `null`。`overwrite` 模式沿用它原本的归属，不被本次导入改写。

#### 空树

没有数据（`members` 与 `relationships` 均为 0）的树不参与上传，退出登录时直接清掉——不打扰用户，也不往云端推空谱。

#### 退出登录：先上传、成功才清

`SignOutConfirmDialog.flushOwnTrees()`：

1. 只处理「我的族谱」（`myRole === 'owner'` 且 `ownerUserId === 当前账号`）；
2. 激活树先 `saveTree` 落盘，保证推的是最新内容；
3. 空树（0 人 0 关系）直接清掉，不浪费一次上传；
4. 推前做**收缩检查**（`evaluateShrink`）：本地看起来残缺就**不上传、保留本地**，避免退出时用残缺数据覆盖云端；
5. 上传成功 → `setLocalCloudTs` + 清本地；失败 → **保留本地**，`ownerUserId` 不变，下次登录自动补传；
6. 协作树（`editor`）无条件清本地——云端 owner 是别人，绝不能推；
7. 草稿树（`ownerUserId = null`）原样保留，符合「未登录建的数据一直留着」。

**为什么必须「成功才清」**：退出是高频动作，先清后传的话，断网/超时一次就等于把用户没上云的编辑直接抹掉，且无法恢复。宁可留一份数据在本地，也不能赌网络。

> 这条路径直接调 `pushTree` 而非 `pushGuarded`（`pushGuarded` 会在草稿/收缩时弹确认框，退出流程里不适合弹模态）。因此它**自己实现了收缩检查**，改动时不要删掉。

### 8.4 owner 与协作者的差异

| | owner | editor |
|---|---|---|
| 能否强制推送覆盖云端 | ✅（`expectedTs = null`） | ❌（恒传 localTs） |
| 收缩拦截 | ✅ 同样拦（只是文案不含「其他协作者会看到」） | ✅ 拦 |
| 冲突时可选项 | 拉取 / 强制推送 / 稍后 | 使用云端 / 稍后 |
| 覆盖前备份 | ✅ | ✅ |

**为什么 owner 也要拦**：实测事故里 owner 走强制推送同样能一次清空 39 人。而且清库最常见的原因恰恰是 owner 换设备后本地为空。所以「强制推送」不再等于「无保护」，它只绕过乐观锁，不绕过收缩拦截。

### 8.5 保存调度：本地立即写，云端才防抖

**两者必须分开调度。** 早先它们共用同一个 500ms 定时器，代价是把「数据持久化」也推迟了：

| 项目 | 本地落盘 | 云同步 |
|---|---|---|
| 触发方式 | **立即同步执行** | 800ms 防抖合并 |
| 理由 | 实测 200 人（58KB）整树 `stringify` ≈ 0.15ms，写 localStorage < 1ms；且写操作只发生在弹窗提交这种低频边界上，没有高频路径需要合并 | 连续编辑若每次都发请求，会打出成串无意义往返 |
| 不这样做的后果 | 刷新/关页丢掉最后一笔编辑 | 请求风暴 |

**配套的三个收口**（缺一个都会重新引入「定时器跨生命周期」的 bug）：

1. `onScopeDispose`：`_disposed` 置位 + 取消待发同步 + 落盘一次。离开 `/app` 后定时器不再触发。
2. `pagehide` / `visibilitychange`→hidden：同步落盘兜底，只存本地不发网络。
3. 切换族谱时 `cancelPendingSync()`：避免定时器去同步「已经切走」的旧树。

**一个连带的时序 bug（已修）**：切换族谱的 `loadTree` 原本在默认（异步）watcher 里执行。`switchTree()` 返回后到 watcher 实际跑起来之间存在空档，用户此刻编辑，`loadTree` 会用 localStorage 的旧数据把内存中的新改动覆盖掉（表现为「刚加的成员消失」）。现在拆成两个 watcher：

- `flush: 'sync'` 的那个只管本地加载 —— 同步完成，没有竞争窗口；
- 默认（异步）的那个只管云端（查时间戳、冲突询问、pull）。

`treeStore.loadedTreeId` 记录内存数据来自哪棵树，供两个 watcher 判断是否需要重读 localStorage。

### 8.5 拉取流程（覆盖本地前先备份）

```
拉取云端 / 冲突时选「使用云端」/ 切换族谱选「拉取」
        │
        ▼
persistPulledTree(treeId, data)
        │
        ├─ backupBeforeOverwrite(treeId, incoming)
        │     ├─ 本地无数据          → 不备份（backedUp=false）
        │     ├─ 本地与云端完全一致   → 不备份（避免噪声快照）
        │     └─ 否则把当前本地写入 zu_pu_history_{treeId}
        │           描述「拉取云端前的本地备份」，与普通快照同构
        ├─ 写 zu_pu_tree_{treeId}
        └─ 返回 { backedUp, members, relationships }
        ▼
ElMessage：「已拉取；原本地 N 人 / M 条关系已存为「操作历史」，可随时恢复」
```

协作者在冲突框里还会看到 `localDataSummary(treeId)`：**覆盖前就告知本机有多少数据会消失**，而不是覆盖后才发现。

### 8.6 恢复路径

- **操作历史面板**（`HistoryPanel.vue`）：拉取产生的快照与本地编辑快照同构，点「恢复」即可回到覆盖前的状态。
- 快照上限 `MAX` 条（见 `historyService.js`），滑动淘汰最旧的。
- 备份写在独立 `zu_pu_history_*` 键，不参与 `zu_pu_tree_*` 的自动同步，因此不会被下一次推送再覆盖。

### 8.7 阈值为什么是「≥5 人 且 ≥30%」

| 场景 | 云端 | 本地 | 丢人 | 判定 |
|---|---|---|---|---|
| 实测事故 | 39 | 1 | 38 | 拦 ✅ |
| 本地清空 | 39 | 0 | 39 | 拦 ✅（空库特判） |
| 正常删 2 人 | 39 | 37 | 2 | 放行 ✅ |
| 大库删 6 人 | 200 | 194 | 6 | 放行（6 < 60） ✅ |
| 大库删 100 人 | 200 | 100 | 100 | 拦 ✅ |

取「且」而非「或」是为了避免大库里小比例的正常删改反复弹窗，同时保证小库里丢一半必然被拦。阈值常量在 `src/services/syncGuard.js`，可单测、可调整。

### 8.8 已覆盖的回归测试

- `tests/services/syncGuard.test.js`：12 例，覆盖阈值边界、空库特判、关系减少、入参缺失。
- `tests/services/historyService.backup.test.js`：覆盖前备份、一致时不备份、空本地不备份。
- `tests/services/syncService.test.js`：分享设置 RPC、`updateTreeMeta` 不含 `updated_at`（仅 owner 改元数据）。
- `tests/composables/useCloudSync.loginSync.test.js`：登录同步提示口径（空族谱不提示 / 逐棵标注人数 / 只上传有数据的树）+ 上传后同步状态刷新（success / error）。
- 双账号手工验收：owner 注入 1 人 → 弹拦截且取消后云端仍 39/39；owner 删 2 人 → 直接同步成功不弹窗。

### 8.9 这套设计的边界（明确不做）

- **不做**字段级/成员级自动合并。两个人同时编辑同一份家谱，后推送的一方覆盖前者，但会被第 3、4 层保护住数据。
- **不做**实时协同（Realtime 双向同步）。因此不存在"边打字边合并"的一致性问题。
- 后果：**并发编辑是「最后写入者胜」**。这是有意选择——家谱数据的关系结构（婚姻、父子）强耦合，字段级自动合并极易产出"半对半错"的树，比整体覆盖更难排查。

### 8.10 服务端结构校验（防脏数据入库）

**前端校验与服务端校验职责不同，不是重复**：

| | 前端（`src/utils/validators/`） | 服务端（`validate_tree_payload`） |
|---|---|---|
| 目标 | 教用户改：定位、跳转、给建议 | 防脏数据入库：不可绕过 |
| 时机 | 编辑时防抖实时跑 | `push_tree` 写入前 |
| 严重度 | 分 error / warning，可忽略 | 只拒绝对应「error」级别的问题 |
| 失败表现 | 顶部徽标 → 健康中心 | `22023` + 结构化 DETAIL |

**为什么必须有服务端这一层**：前端校验可以被绕过——改代码、直连 PostgREST、用旧版缓存、写脚本批量导入。服务端是唯一不可绕过的闸门。

**修掉的两个静默丢数据隐患**：迁移前 `push_tree` 对脏数据是**静默处理**的，比报错更危险（用户以为存上了，实际没了）：

| 问题 | 旧行为 | 现行为 | 错误码 |
|---|---|---|---|
| 关系端点不在成员列表 | `WHERE ... = ANY(...)` 静默丢弃 | 拒绝整个事务 | `GT001` |
| 重复成员 id | `DISTINCT ON (m.id)` 静默合并 | 拒绝 | `GT002` |
| 重复关系（同对成员 + 同类型） | `DISTINCT ON` 静默去重 | 拒绝 | `GT003` |
| 关系两端相同 | 静默过滤 | 拒绝 | `GT004` |

校验函数 `validate_tree_payload(p_members, p_relationships)` 返回**问题数组**，一次性返回全部错误而非抛第一个，用 `DETAIL` 承载 JSON：

```json
[{"code":"GT001","message":"关系引用了不存在的成员","items":[{"relationId":9,"memberId":1,"relatedId":999}]}]
```

前端 `TreePayloadInvalidError` 解析后给出人话摘要：`同步被拒绝：关系引用了不存在的成员（1 处）`。**这类错误重试无意义**，必须先去修数据，所以文案直接说「被拒绝」而不是「失败」。

### 8.11 提示文案与交互原则

数据安全的机制再好，如果提示难懂就等于没有。当前文案遵循四条：

1. **标题说「发生了什么」，正文说「点哪个会怎样」**
   - ❌「检测到会删除云端数据 / 云端现有 39 人 39 条关系，本次同步只会上传 1 人 0 条关系，继续将删除…若是本机数据不完整请先拉取云端；确要缩减请点继续。」
   - ✅ 标题「这次同步会删除云端数据」；正文「云端 39 人，本机 1 人。将删除云端 38 人、39 条关系。本机暂无成员，很可能是数据没加载出来。」

2. **按钮写动词，不写「确定/取消」**
   - `确认删除并同步` / `先不删`（危险操作用红色）
   - `拉取云端` / `用本机覆盖`
   - 按钮本身就是答案，正文不再重复解释

3. **不解释原理，只给决定依据**
   删掉「push_tree 是整树替换语义」「乐观锁」这类内部术语。用户此刻只需要知道**会丢多少数据**和**怎么避免**。

4. **「关闭 = 稍后」交给 × 承担**
   不再在正文写「关闭对话框可稍后处理」（旧版每处都写，纯噪声）。

**空库特判的文案差异**：本地 0 人时不说「若数据不完整请拉取」，而说「本机暂无成员，很可能是数据没加载出来」——因为 0 人是**最典型的故障信号**，要直接点破而不是让用户自己判断。

---

### 8.12 为什么家谱冲突比 Git 难合，以及如何维持可维护性

#### 为什么难

Git 能自动合并是因为：文本有**行**这个天然切分单位、冲突检测是**按行重叠**、合并失败时人能读懂 diff 并手工修。家谱不具备这三点：

| 维度 | Git / 代码 | 家谱 |
|---|---|---|
| 合并粒度 | 行，天然离散 | 实体 + 关系，**关系是二元约束** |
| 局部性 | 改一个函数只影响该函数 | 删一个成员要连带删关系、修正配偶指向 |
| 一致性约束 | 编译器/测试兜底 | 只能靠不变量（夫妻互指、无环、id 唯一） |
| 冲突可读性 | diff 一眼看懂 | 两张 AJV 图的差异人眼无法直接审 |
| 语义正确性 | 后合并者能验证 | 「谁是谁的爹」无法自动判定对错 |

典型坏合并：A 把「张三」改名为「张三丰」，B 同时给他加了个配偶。按成员级合并可能留下"张三丰 + 指向旧 id 张三的关系"——结构上合法，语义上错，而且**没有测试能断言它错**。这正是我选择不自动合并的原因。

#### 维持可维护性的四条做法（当前已落地 / 建议）

1. **把"安全"和"合并"解耦**（已落地）
   不追求自动合并，而是保证「无论怎么覆盖，数据都可恢复」。四层防线里第 3、4 层就是这件事的实现。代价是同步逻辑有 `syncGuard` + `backupBeforeOverwrite` 两块，但它们都是**纯函数 + 单一入口**，改起来不看全链路也安全。

2. **所有写操作收敛到单入口**（已落地）
   `pushGuarded` 是唯一推送点。新增"批量导入""模板生成"等功能时，只要走它，就自动获得拦截与备份。**这条纪律比任何合并算法都重要**——它能保证复杂度不随功能数量线性增长。

3. **不变量校验放在 RPC 里，不放在前端**（已落地）
   `push_tree` 现在会在写入前调用 `validate_tree_payload`，非法 payload 直接拒绝（`22023` + 结构化 DETAIL）。关键点是**服务端是唯一不可绕过的闸门**：前端无论怎么改、加多少新入口、直连 API，脏数据都进不了库。这是防止"越维护越烂"的关键，详见 §8.9。

4. **明确"协作"的产品边界**（建议）
   家谱的协作场景本质是**低频、串行**的（一个人补一段，隔天另一个补另一段），不是 Google Docs 那种同屏高频编辑。因此：
   - 不做实时协同，省掉 CRDT/OT 的整套复杂度；
   - 用「云端更新时间 + 二次确认」替代自动合并，用户心智成本更低；
   - 若将来真要提升并发体验，正确方向是 **Realtime 通知 + 更快的拉取**（让别人改完你立刻知道），而不是字段级合并。

#### 什么时候才该上真正的合并

只有同时满足以下条件才值得投入：
- 出现了**可复现的并发丢失投诉**（当前四层防线已能兜住，暂未出现）；
- 家谱规模大到「整树推送」明显变慢（目前 39 人无压力，数千人级别才需评估）；
- 有办法**自动判定合并正确性**（例如把不变量写成可执行校验）。

在此之前，"整树替换 + 拦截 + 快照"是**复杂度最低且数据最安全**的方案。它不是妥协，而是把工程预算花在「不丢数据」而非「优雅合并」上——对家谱这种低并发、强语义的数据，这是更划算的选择。

---

## 9. 第 5 步：冲突、清理与测试

1. **冲突文案**：协作树调用 `askSyncConflict` 时传入 message，例如「其他协作者或其它设备已更新云端数据」。非 owner 不传 `pushText`（组件按「无 push 选项」降级为「使用云端 / 稍后」）。
2. **离开 / 被移除**：与 `treeListStore.deleteTree` 同款清理本地三键；若是当前树则切换。被移除可在下次 `fetchCloudTrees` 合并时发现并清理。
   - **不要**在「本地独有」分支里处理移除：两者判据相反，见 §1.3 第 12 条。
   - 清理动作收敛成 `treeListStore.clearTreeLocalData(id)`（`zu_pu_tree_*` / `zu_pu_history_*` / `zu_pu_cloud_ts_*`），`deleteTree` 与「离开」共用，避免三处各写一遍漏键。
3. **退出登录**：`signOut` 时**非 owner 的协作树一律清本地**。当前 `SignOutConfirmDialog` 只有「同时清除本机族谱数据」一个勾选项，且 `authStore.signOut()` 本身不清任何东西（[`authStore.js:76`](src/stores/authStore.js)）。协作上线后，同一浏览器换账号会直接看到上一个人的协作树数据（含协作者的树）。owner 树仍尊重勾选项。
4. **同毫秒撞 id**：`src/utils/idGen.js` 用 `max(last+1, Date.now())`，两台设备在同一毫秒各生成一个 id 就会拿到同一个 bigint，`push_tree` 的 `DISTINCT ON (m.id)` 会把它们**静默合并成一个成员**。单写者时代不可能撞，协作后是可复现的静默丢数据。
   - 推荐：`id = Date.now() * 1000 + (sessionBase + counter++) % 1000`，其中 `sessionBase = random(0..999)` 每个页面会话只取一次。这样**单设备内绝对不撞**（counter 单调），跨设备同毫秒撞的概率降到 1/1000 而不是 100%；数值约 `1.7e15`，仍在 `Number.MAX_SAFE_INTEGER`（`9e15`）内，`bigint` 列无压力。
   - `reserveIds()` 语义不变（`id > last` 时抬高 `last`），只是 `last` 的量级变了，无需额外改动。
   - 或调 `push_tree` 在 `DISTINCT ON` 前检测「同 id 不同内容」并抛错。**MVP 选前者即可**，后者留作后续。
5. **测试建议：**
   - 手工 SQL / 双账号：RLS、`push_tree` 归属、editor 列保留（两个分支）、editor 抢 `user_id` 被触发器回退
   - 扩展 `tests/services/syncService.test.js`：列表含协作树、`myRole` 透传、无权 push；**先补 mock 的 `maybeSingle` / `limit` / `or`**
   - 一链多人 accept、同人幂等（含角色覆盖）、撤销/过期（有环境则测 Edge）
6. **文档回填：** 勾选下方清单；`README.md` 主要功能可补一句「协作邀请（规划/已上线）」——仅在真正上线后改 README。
7. **`supabase/README.md`**：协作已并进全量 init；部署时确认 Edge `invite-tree` 已上线。

---

## 10. 建议实现顺序

1. Migration + RLS + 归属触发器 + `push_tree`（无 UI 也可用 SQL 验收）
2. `syncService`（列白名单 + `my_role`）/ `treeListStore`（`myRole` + `clearTreeLocalData`）/ `useCloudSync`（合并顺序）/ `idGen` / `authStore.init()` 上移 `App.vue` + `AuthLoginDialog` 回跳
3. `invite-tree` Edge + `collabService`
4. `InviteView` + `CollabDialog` + TreeSwitcher 分组/离开 + `TreeSettingsDialog`（仅 owner）+ Home 门禁
5. 冲突文案、清理（含 `signOut`）、测试、文档勾选

> 第 2 步里的 `init()` 上移是第 4 步的前置：不做的话 `/invite/:token` 全新加载时 `isLoggedIn` 恒为 `false`，邀请页会误判未登录。

---

## 11. 后续（不在本 MVP）

- Realtime 订阅 `trees.updated_at`  
- 成员/关系级合并（替代整树覆盖冲突）  
- 邮件邀请、未注册占位  
- 转让 owner  
- 邀请「不过期」、离开后本地快照 / 拷贝为己有  

---

## 12. 实现勾选（开工后勾）

- [x] 第 1 步：表 + 函数 + RLS + 归属触发器
- [x] 第 2 步：`push_tree` / `fetchCloudTrees` / `pullTree` 列白名单 / 元数据权限 / `idGen` / `init()` 上移
- [x] 第 3 步：`invite-tree` + `collabService`
- [x] 第 4 步：邀请页 + 协作面板 + 列表分组/徽标 + 离开
- [x] 第 5 步：冲突文案、清理（含 `signOut`）、测试
- [x] 双账号手测通过（含一链多人、5 天过期、撤销、角色覆盖）
- [x] `share-tree` / `/share/:token` 回归无回归
- [x] 安全加固：分享密钥拆表 + 列权限、`updated_at` 单调服务端生成、`push_tree` 兜底校验
- [x] 数据安全：覆盖前本地快照 + 破坏性收缩拦截（owner 与协作者均生效）
- [x] 服务端结构校验：`validate_tree_payload`（GT001–GT004）已并入 `init_schema.sql`
- [x] 交互文案统一：标题说事实、按钮写动词、危险操作标红、去掉冗余解释
- [x] 双账号完整自测报告：[collaboration-self-test.md](./collaboration-self-test.md)（2026-12-14；文案/权限以本会话后续修订为准）

---

## 13. 关键文件速查（实现时）

```
supabase/migrations/20261204000001_init_schema.sql  # 全量且唯一真相（含协作、分享、结构校验）
supabase/functions/invite-tree/index.ts         # 协作邀请
supabase/functions/share-tree/index.ts          # 只读分享（读 tree_share_settings）
supabase/functions/delete-account/index.ts      # JWT 鉴权参考
src/services/syncService.js
src/services/syncGuard.js                       # 破坏性收缩判定（纯函数，可单测）
src/services/historyService.js                  # backupBeforeOverwrite / localDataSummary
src/services/collabService.js
src/composables/useCloudSync.js                 # pushGuarded 唯一推送入口
src/composables/askSyncConflict.js
src/stores/treeListStore.js
src/stores/authStore.js
src/utils/idGen.js
src/App.vue                                     # init() 上移
src/router/index.js
src/views/InviteView.vue
src/views/ShareView.vue                         # 对照只读体验
src/components/dialogs/ShareCollabDialog.vue    # 邀请协作 + 分享家谱合并弹框
src/components/dialogs/TreeSettingsDialog.vue   # 仅 owner 编辑族谱元数据
src/components/dialogs/AuthLoginDialog.vue      # 登录回跳
src/components/dialogs/SignOutConfirmDialog.vue # 退出清协作树
src/components/controls/TreeSwitcher.vue
src/components/FamilyTree.vue
src/components/HistoryPanel.vue                 # 覆盖前快照的恢复入口
tests/services/syncService.test.js
tests/services/syncGuard.test.js                # 收缩阈值 12 例
tests/services/historyService.backup.test.js    # 覆盖前备份
docs/collaboration-mvp.md                       # 本文
docs/collaboration-self-test.md                 # 双账号自测报告（审核用）
docs/product-roadmap.md
```
