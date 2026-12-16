# 协作：变更审合模型

> **状态：已实现（前后端全链路，含单元测试）**  
> **范围：** 正式云端只由 owner 发布；协作者走变更包审合。邀请 / 角色 / RLS 等协作底座已落地，细节以代码与 `init_schema.sql` 为准。  
> **产品优先级：** [`product-roadmap.md`](./product-roadmap.md)（P0）

改协作写路径时：**先改本文，再改代码**。

---

## 0. 已落地（本文不复述其语义）

细节以代码 / `init_schema.sql` 为准：

- 一链多人邀请、5 天过期、可撤销；`tree_collaborators` / `tree_invites` / Edge `invite-tree`
- 角色 `owner`（`trees.user_id`）/ `editor`；列表「我的 / 共享给我」
- editor 可改成员、关系、称谓别名；不可改名称 / 婚姻制度 / 日期偏好 / 只读分享 / 删云端树
- 离开 / 被移除清本地数据（含已提交基线）；退出登录非 owner 协作树清本地
- 归属触发器、敏感列白名单、`validate_tree_payload`（GT001–GT004）、破坏性收缩拦截

**已推翻的旧路径：** editor 直写 `push_tree`；协作冲突靠 `askSyncConflict`（editor 仅「用云端 / 稍后」）。现仅 owner 可发布正式树。

---

## 1. 产品决策

| # | 议题 | 决定 |
|---|---|---|
| 1 | 正式云端谁写 | **仅 owner** 的 `push_tree` 能改正式成员/关系。editor 调 `push_tree` **一律拒绝**（`42501`，非 GM409） |
| 2 | 协作者怎么交活 | 提交 **变更包**（相对某次正式版的 diff），不覆盖正式树；diff 入库为 `tree_change_submissions` / `tree_change_items` |
| 3 | owner 怎么合 | 按 **协作者 → 提交时间** 浏览；**只能整包接受 / 整包拒绝**，不可勾选单条；接受等价于 owner 本人改树 |
| 4 | 包与包的关系 | **不同协作者、不同提交互不糅合**；按人分组；**同作者组内按时间正序**，只能先处理更早的一笔，再处理下一笔 |
| 5 | 协作者何时可提交 | 必须基于 **当前正式云端版本**（优先 `based_on_hash == content_hash`，缺省回退时间戳相等）；落后必须先拉取并完成合并 |
| 6 | 协作者本地与正式版冲突 | 「合并」由协作者显式完成，**未完成不得提交** |
| 7 | 提交后本地基线 | 提交成功后把「**提交后的整树快照**」设为新基线（git commit 语义），未处理前不重复 diff |
| 8 | 条目依赖 | **整包**接受时做依赖闭包：删成员连带其全部关系、加关系连带端点成员；任一依赖失败则整包不写 |
| 9 | 接受的原子性 | 本机应用整包 →（可选校验钩子）→ `push_tree` **成功** → 才 `resolveAll` 标 `accepted`；失败整批回滚 |
| 10 | 审合前必须对齐 | 本地云端时间戳必须等于 `trees.updated_at`；不等**先拉取**，禁止落后审合 |
| 11 | 冲突判定依据 | 每条 item 必带 `before` / `after`；`before` 与当前正式树不一致 → 整包拒写（提示冲突 / 可整包拒绝） |
| 12 | 称谓别名 | 纳入变更包；树级元数据（名/婚姻/日期）仅 owner 直改 |
| 13 | 不做 | Realtime 共编、自动三方合并、邮件催审、转让 owner、勾选单条接受 |

---

## 2. 一句话模型

```
正式云端（canonical）  ←── 仅 owner push_tree 发布
        ▲
        │  owner 整包审合写入本机正式副本，再 push
        │
变更包队列（按人、同人按时间正序）  ←── editor 提交 diff（基于某次正式版）
        ▲
        │  editor 先拉取正式版 + 合并本地，再允许提交
editor 工作副本（本地）  ── 另有「已提交基线」用于算下次 diff
```

心智对齐 Git：正式树 = main（仅 owner 推）；变更包 = PR（整 PR merge，不 cherry-pick 单 commit 文件）；协作者 rebase 后再交；owner 按 PR 时间顺序合。

---

## 3. 端到端流程

### 3.1 协作者提交

```mermaid
sequenceDiagram
  participant E as Editor
  participant Local as 本机工作副本
  participant API as submit（Edge/RPC）
  participant DB as 变更包表
  participant Canon as 正式 trees/members

  E->>Canon: 拉取正式版（若落后）
  Note over E,Local: 落后则必须先完成本地合并
  E->>API: submit(treeId, basedOnUpdatedAt, items[])
  API->>Canon: 校验协作身份 + basedOn == updated_at
  alt 版本落后
    API-->>E: BASE_STALE → 强制进入合并
  else 通过
    API->>DB: 写 submission + items（pending）
    API-->>E: 成功
    E->>Local: 把提交后的整树快照设为新基线
  end
```

- 提交成功**不改正式树**，只入队。
- 基线推进后，已交内容不再出现在下次 diff 里。
- `based_on_updated_at` **原样透传字符串**（见 §6.3）。

### 3.2 Owner 审合

```mermaid
sequenceDiagram
  participant O as Owner
  participant UI as 审合面板
  participant DB as 变更包表
  participant Local as Owner 本机正式副本
  participant Canon as 正式云端

  O->>Canon: 进入面板前对齐
  UI->>DB: 按作者分组拉包（组内时间正序）
  Note over O,UI: 同作者仅最早一笔待处理包可操作
  O->>UI: 接受整包 / 拒绝整包
  UI->>Local: 整包应用（含依赖闭包；全有或全无）
  UI->>Canon: push_tree(expectedTs = 当前 updated_at)
  alt push 成功
    UI->>DB: resolveAll → 包内待处理 item 全标 accepted
  else push 失败
    UI->>Local: 回滚到应用前快照
    UI->>DB: item 保持原状态
  end
```

### 3.3 协作者「先合并再提交」

| 本机相对正式云端 | 行为 |
|---|---|
| 已对齐，无未交改动 | 直接编辑；提交时 `based_on` = 当前 `updated_at` |
| 有未交改动，正式版已更新 | 进入 **合并流**：先看云端改了什么，再逐条决定保留/采用，完成后才能交 |
| 提交时服务端发现基线已旧 | `BASE_STALE`，前端同「先合并」 |

合并完成的唯一标志：**本地基线重新等于最新正式版**。

---

## 4. 数据模型

```sql
CREATE TABLE public.tree_change_submissions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id             text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  author_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  based_on_updated_at timestamptz NOT NULL,
  based_on_hash       text,  -- 提交时正式版 content_hash；陈旧判定优先用指纹
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','partial','accepted','rejected','withdrawn')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz
);

CREATE TABLE public.tree_change_items (
  id                 uuid   PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id      uuid   NOT NULL REFERENCES public.tree_change_submissions(id) ON DELETE CASCADE,
  sort_index         integer NOT NULL DEFAULT 0,
  kind               text   NOT NULL
                     CHECK (kind IN ('member_add', 'member_update', 'member_delete',
                                     'relation_add', 'relation_update', 'relation_delete',
                                     'alias_update')),
  target_member_id   bigint,
  target_relation_id bigint,
  before             jsonb  NOT NULL DEFAULT '{}',  -- 应用前正式树原值；新增类为空对象
  after              jsonb  NOT NULL,
  status             text   NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'accepted', 'rejected', 'conflict')),
  resolve_note       text,
  resolved_at        timestamptz
);
```

索引：`(tree_id, author_id, created_at DESC)`、`(submission_id, sort_index)`。

两张表**整表 REVOKE**（`PUBLIC, anon, authenticated`），唯一读写路径是 Edge `tree-changes`（service_role）。
展开后即 `init_schema.sql` 中的真实定义，改 schema 直接改那一份。

### 4.1 `kind` 与摘要

| kind | 含义 |
|---|---|
| `member_add` | 新增成员 |
| `member_update` | 改成员字段（只放变更字段） |
| `member_delete` | 删除成员 |
| `relation_add` | 新增关系 |
| `relation_update` | 改关系类型 / attrs |
| `relation_delete` | 删除关系 |
| `alias_update` | 改称谓别名 |

**摘要不入库**（或仅作搜索索引），渲染时由 `before`/`after` 在前端重建。否则 Editor 改客户端就能提交「新增张三」而 payload 是删 30 人。

**存储粒度 ≠ 审合粒度**：item 仍按成员 / 关系 / 别名拆行（摘要、冲突判定、闭包都需要）；owner 审合以 **submission 整包** 为单位，不可勾选子集。

### 4.2 权限

| 对象 | SELECT | INSERT | UPDATE 状态 |
|---|---|---|---|
| submissions / items | 该树 owner；作者读自己的 | 仅该树 editor（本人） | owner 改审合状态；作者仅 `pending → withdrawn` |
| 正式 `trees/members/relationships` | 不变 | **仅 owner 经 `push_tree`** | 同左 |

### 4.3 依赖闭包（审合写入时）

| 接受 | 必须连带 | 不连带的后果 |
|---|---|---|
| `member_delete` | 该成员全部 `relation_delete` | GT001 关系悬空 → owner **整棵树推不上去** |
| `relation_add` / `relation_update` | 端点成员的 `member_add`（若尚不在正式树或同包） | GT001 / 整包 blocked |
| `member_add` | 无 | — |

- `sort_index` 保证「先加成员 → 加关系 → 删关系 → 删成员」。
- 闭包失败或包内冲突 → **整包不写入**（产品层不再部分接受）。
- 提交阶段另有 `checkDependencies`：**只验同包内一致性**（两端齐全、非自环、不指向同包删除成员），**不查正式树**——跨包连续提交时，后一包可合法指向前一包尚未审合的新成员；悬空由接受时 `planClosure` + 发布时 GT001 兜底。

---

## 5. API 与状态机

Edge `tree-changes`（与 `invite-tree` 同鉴权风格）。产品 UI 的接受 / 拒绝走 **`resolveAll`**；`resolveItem` 仍保留在 API（历史 / 窄场景：接受 `member_delete` 时检查同包关系是否已被拒 → `DEPENDENCY_REJECTED`），**审合面板不再提供勾选单条**。

| action | 谁 | 行为 |
|---|---|---|
| `submit` | editor | 校验身份 + 基线 + 包内依赖；写 submission + items；正式树不动 |
| `list` | owner / editor | owner 按作者分组；editor 仅自己的包（服务端时间倒序拉取；前端组内再排正序） |
| `get` | owner / 作者 | 包头 + items |
| `withdraw` | 作者 | 仅 `pending` 整包撤回 |
| `resolveItem` | owner | 记账单条；**接受必须带 `appliedUpdatedAt`**（面板不用） |
| `resolveAll` | owner | 同包内仍 `pending`/`conflict` 批量；**面板接受 / 拒绝均走此路径**；接受必须带 `appliedUpdatedAt` |

**接受必须证明「已发布」**：`appliedUpdatedAt` 是客户端 push 成功后拿到的云端 `updated_at`。服务端要同时满足两个条件才记账，否则 `NOT_PUBLISHED`：

1. `appliedUpdatedAt == trees.updated_at`（客户端看到的版本就是当前版本）
2. `trees.updated_at != submission.based_on_updated_at`（云端确实越过了该包的提交基线）

只做第 1 条会被绕过：owner 接受时只改本机、云端不动，拿当前时间戳去记账两边天然相等。第 2 条利用 `push_tree` 每次严格推进 `updated_at` 的性质，把「真的发布过」变成可判定状态。这样才从根上堵住「列表显示已接受、云端其实没变」。

错误码：`INVALID_PARAMS` / `UNAUTHORIZED` / `TREE_NOT_FOUND` / `NOT_COLLABORATOR` / `NOT_TREE_OWNER` / `BASE_STALE` / `NOT_PUBLISHED` / `SUBMISSION_NOT_FOUND` / `SUBMISSION_NOT_PENDING` / `ITEM_NOT_FOUND` / `ITEM_NOT_PENDING` / `DEPENDENCY_REJECTED`。

提交侧前置校验：单包 **≤ 500 条**、请求体 **≤ 1 MB**，超出直接 `INVALID_PARAMS` 提示分批。

### 5.1 状态机（submission 由 items 派生）

| status | 条件 |
|---|---|
| `pending` | 全部 item 仍 `pending` |
| `partial` | 有已处理项，且仍有 `pending` 或 `conflict` |
| `accepted` | 无 `pending`/`conflict`，且至少 1 个 `accepted` |
| `rejected` | 无 `pending`/`conflict`，且 0 个 `accepted` |
| `withdrawn` | 作者在 `pending` 时撤回 |

由此定死三件事：

- `conflict` **不是终态**：owner 可整包拒绝，或对齐正式版后重试整包接受。
- `partial` 是历史/API 残留状态（曾支持逐条处理时留下）；**当前面板只做整包**，正常路径不再新产生 `partial`。**只有 `pending` 可撤整包**（已有条目被处理过，撤回会抹掉审计记录）。
- 整包被拒后，作者在**新基线**上重新提交（新包，不复活旧包）。

### 5.2 时间戳精度（必须字符串透传）

`trees.updated_at` 是**微秒**精度。经过 `new Date().toISOString()` 会截断到毫秒，`updated_at = p_expected_updated_at` 永不相等 → **永久 `BASE_STALE`**。

- 只做字符串透传，不 `new Date()`、不 `toISOString()`；
- 落后判断用字符串相等，差量排序用 `Date.parse`（仅展示，不回传）；
- `zu_pu_cloud_ts` 原样保存服务端字符串。

---

## 6. 应用变更：位置与原子性

改树发生在 **owner 本机**，再 `push_tree`。正式树写入路径保持唯一，现有校验 / 收缩拦截 / 乐观锁继续生效。

### 6.1 执行顺序（硬要求）

```
1. 对齐检查：本地 zu_pu_cloud_ts == trees.updated_at，否则先拉取并中止本次审合
2. 同作者顺序：仅「仍有 pending/conflict 的最早一笔」可操作（见 changeReviewOrder）
3. 拍本地快照（仅内存，不写操作历史，见 §8）
4. 整包 planClosure + detectConflicts
   └─ 任一 blocked / conflict → 整包不写，提示原因（可整包拒绝）
5. 按 sort_index 应用本包全部待处理 items（含 implied 关系删除）
6. 可选 validate 钩子：有 error → 不写本机（当前面板钩子为空实现）
7. push_tree(treeId, ..., expectedTs = 对齐时的 updated_at)（「立即发布」）
8. push 成功 → 拿到新 updatedAt → `resolveAll({ decision: accept, appliedUpdatedAt })`
   └─ 服务端校验两个条件，否则 NOT_PUBLISHED（本地已写，需重试记账）：
      ① 传入的 appliedUpdatedAt == trees.updated_at
      ② 云端已越过该包提交基线（优先 content_hash ≠ based_on_hash，否则比时间戳）
```

失败处理：

- 步骤 4/5/6 失败 → 不改本机（或回滚到步骤 3 快照），云端 item 保持 `pending`/`conflict`。
- 步骤 7 失败（GM409 / 22023 / 收缩拦截取消）→ **整批回滚**本机已写入的待发布包，全部回 `pending`。

**不允许先标后推**：否则会出现「列表已接受、云端没变」。

只做条件 ① 是不够的：owner 接受时只改本机，云端仍停在旧版本，此时拿当前云端时间戳去记账两边天然相等，
检查会被直接绕过。条件 ② 把「真的发布过」变成可判定状态。`resolveItem` 与 `resolveAll` 接受路径都有这道检查；**面板走 `resolveAll`**。

### 6.2 整包接受（现行）

- 不可勾选子集；按钮只有「接受整包」「拒绝整包」。
- 同作者更早的包未结案前，更晚的包操作区锁定，文案：`需先合并更早的提交`。
- 本包已写入本机、尚未发布：显示 `已写入本机，待发布`，不可重复写入。
- 应用：全有或全无；有冲突 / 闭包失败 → 不 push、不记账。
- 发布成功 → `resolveAll(accept)` → submission 派生为 `accepted`。

### 6.3 必须一起堵的越权后门（SQL 已落地）

editor 原先仍可直写 `trees.title_aliases`：`trees_update` 用 `can_edit_tree`，列级 `GRANT UPDATE (..., title_aliases)`，而 `trees_force_owner` **没锁 title_aliases**。

本轮已在 `init_schema.sql` 同时改掉：

1. `trees_update` 的 `USING` / `WITH CHECK` 收紧为 `is_tree_owner(id)`；`members` / `relationships` 的写策略同样收紧；
2. `trees_force_owner` 对非 owner 增加 `NEW.title_aliases := OLD.title_aliases`（双保险，防将来又开新列）；
3. `push_tree` 去掉整套 editor 分支，非 owner 直接 `42501`。

`push_tree` 是 `SECURITY DEFINER` 且按 `auth.uid()` 判定，owner 自己写不受影响。

---

## 7. Diff 生成（客户端）

### 7.1 基线

- 每棵树维护**已提交基线快照**：`zu_pu_submitted_base_{treeId}`（整树 JSON）。
- 提交成功 → 把「提交后的本地树」写成新基线。
- 拉取正式版成功 → 基线直接替换为正式版快照。
- diff = 当前工作副本 vs 基线；空 diff 禁止提交。

### 7.2 粒度

| 项 | 粒度 |
|---|---|
| 成员 | 一个成员一条；多字段变化合并为一条 `member_update` |
| 关系 | 一条关系一条 |
| 别名 | 每个 relationCode 一条 |

批量导入会产生大量 item，因此：

- 单包上限 **500 条**，超出前端分批提交（每批独立 submission）；
- 单包请求体 **≤ 1 MB**，`payload` 只放差异。

### 7.3 约束

- 新增成员 id 沿用 `nextId()`，写进 `member_add.after`；owner 接受后**沿用该 id**。
- `before` 必须取自基线快照，**不能**取当前工作副本。
- 被拒条目：作者拉取状态时可见，提供「基于最新版重新提交」入口。

---

## 8. 废弃与清理（硬要求）

**旧结构一律不沿用**。新的表、函数、服务、组件**全部新建文件**，不给旧文件加 `if (isEditor)` 分支、不留兼容开关、不写数据迁移脚本。同一轮发布内删除以下内容，删完以 `rg` 验证无残留。

### 8.1 必删（代码 / SQL / functions）

| 类别 | 内容 | 原因 |
|---|---|---|
| 写路径 | editor 可达的 `push_tree` 分支（非 owner 允许写入、非 owner 传 null 抛 GM409、非 owner 保留元数据的整套逻辑） | 正式树只认 owner，保留即为后门 |
| 写路径 | `useCloudSync` 对 `members/relationships/titleAliases` 的防抖自动 push | editor 每次编辑都打被拒请求 |
| 冲突 UI | `askSyncConflict` 的 editor 分支（`allowPush: false`）+ 协作树传 `pullText/pushText` 的调用点 | 被「先合并再提交」替代 |
| 历史兜底 | 同步路径写操作历史：`backupBeforeOverwrite` 调用与实现、`拉取云端前的本地备份` 条目、`localDataSummary` 的同步用途 | 协作者数据不再被覆盖，不需要靠历史回捞 |
| 布局 | 旧文档 §8 整套「四层防线 / 覆盖前快照 / 冲突三选一」叙述 | 已不成立 |

`push_tree` 改造后应只剩 owner 语义：`is_tree_owner` 校验 + 乐观锁 + 结构校验 + 收缩拦截。

### 8.2 明确保留（不是「历史内容」）

| 内容 | 理由 |
|---|---|
| `HistoryPanel` 本地撤销（用户自己的编辑历史、`pushSnapshot`） | 独立的本地撤销功能，与同步无关 |
| owner 多设备乐观锁（`GM409` → 冲突框） | 同一账号多设备仍会撞 |
| `evaluateShrink` 收缩拦截 | owner 换设备后本地为空仍会清库 |
| 只读分享链路（`tree_share_settings` / `share-tree`） | 与协作正交 |

### 8.3 不新建历史式结构

新表不得为「审计 / 回放」保留冗余快照列：`before`/`after` 只用于**应用与冲突判定**，不做历史归档。包被处理后不再需要整树快照。

---

## 9. UI 与交互规范

### 9.1 总原则

1. **一屏一个决定。** 每屏只问一件事，答完立刻给出下一步。
2. **不写解释性文字。** 不出现产品设计理由、算法说明、`push_tree` / `乐观锁` / `diff` / `基线` 等术语。最多一行事实 + 一行后果。
3. **数字优先。** 按钮和徽标带数量：`接受整包`、`12 条待合并`、`将删除 5 人`。
4. **不省步骤。** 破坏性动作必须二次确认并列出数量；顺序固定的流程不合并、不跳过。
5. **禁用而非隐藏。** 不可用的操作保留原位、置灰，并在旁边给一行原因（`云端有更新，请先合并`）。隐藏会让用户以为功能没了。
6. **状态必须显式。** 任何「已提交但未生效」的状态都要有常驻可见标记，不能只靠一次 toast。

### 9.2 色彩语义（全局统一）

| 语义 | 色 | 用在哪 |
|---|---|---|
| 新增 | 绿 | 条目左侧色条、`+` 前缀、「新增」标签 |
| 修改 | 墨青（主色） | 条目色条、`→` 前后值 |
| 删除 | 红 | 条目色条、`−` 前缀、删除专属危险按钮 |
| 冲突 / 需处理 | 橙 | 条目色条、「需处理」徽标、顶部警示条 |
| 待审 | 主色实心 | 徽标数字、`待审合` 按钮 |
| 已接受 / 已拒绝 | 绿 / 灰 | 状态胶囊，不再使用强调色 |

红色**只用于删除与不可恢复操作**，不得用于普通强调，否则危险语义失效。

### 9.3 Editor 界面

**编辑页顶部状态条（常驻，唯一入口）**

| 状态 | 呈现 | 可点 |
|---|---|---|
| 已对齐、无未交改动 | 灰点 `与云端一致` | — |
| 有未交改动 | 主色点 `N 处待提交` | `提交变更` |
| 云端已更新 | 橙点 `云端已更新，需先合并` | `先合并`（主按钮，`提交` 置灰） |
| 有被拒条目 | 灰点 `有 N 条被拒绝` | `查看` |
| 已提交、等审合 | 主色点 `N 条待审合` | `查看`（我的提交） |

- `提交变更` 与 `先合并` **互斥显示**，避免用户选错。
- 云端落后时**提交按钮置灰**并带一行原因，不隐藏。
- **「已提交、等审合」不能被显示成「与云端一致」**：提交成功后本机 diff 会清零
  （基线已推进），但改动并未生效。两者语义完全不同，后者会让用户以为已经改好了。
  计数取 `tree_change_items` 的 `pending + conflict`，已撤回的包不计入。
- 优先级：被拒（需你处理）> 落后（需先合并）> 未交改动 > 等审合 > 一致。

**提交确认弹框（不省步骤）**

```
提交给「张家谱」维护人
新增 3 人 · 修改 5 人 · 删除 1 人 · 关系 4 条
提交后需等维护人审合，期间你的改动不会直接生效。
[取消]            [提交 13 条变更]
```

- 摘要**由本地结构生成**，不接受手填。
- 删除类单独占一行并显红。
- 成功 toast：`已提交，等待审合`；顶部状态条同时切为 `N 条待审合`。

**合并向导（三步，不可跳）**

1. `云端改了什么` —— 只列事实条目，按新增/修改/删除着色。
2. `你的未交改动` —— 同上。
3. `逐条决定` —— 每条给 `采用云端` / `保留我的`；全部处理完才出现 `完成合并`。

完成后状态条回到 `与云端一致`，并出现 `提交变更`。

### 9.4 Owner 审合面板

**入口**：协作面板 + 顶栏状态条（待合并数）+ 树列表入口。0 待合并且无未发布写入时，owner 侧可不显示状态条内容。

**同一面板，按角色分流**（`tree-changes` 的 `list` 返回两种形状，前端必须都认）：

| 角色 | 响应 | 面板 |
|---|---|---|
| `owner` | `{ groups: [{ authorId, authorName, authorActive, submissions }] }` | 审合：整包接受 / 整包拒绝 / 发布；**无勾选框** |
| `editor` | `{ submissions: [...] }`（只有自己的） | 只读：标题「我的提交」，无操作条 |

editor 看不到别人的包，因此不显示作者组头。只读面板底部：`提交后由维护人合并，通过后才会进入正式版`。

**列表（按人分组，组内时间正序）**

```
李明  ·  2 次提交 · 按时间依次合并
  ┌ 2026-12-14 09:12 · 13 条 · 待审 ──────┐   ← 可操作
  │ 新增 3 · 修改 5 · 删除 1 · 关系 4     │
  │ [接受整包]  [拒绝整包]                │
  └───────────────────────────────────────┘
  ┌ 2026-12-15 16:40 · 4 条 · 待审 ───────┐   ← 锁定
  │ 需先合并更早的提交                     │
  └───────────────────────────────────────┘
王芳  ·  1 次提交 · 按时间依次合并
  ┌ 2026-12-16 11:05 · 6 条 · 需处理 ─────┐
```

- 组头：人名 + 次数 +「按时间依次合并」；已离开的作者标 `已离开`。
- 包行首要展示 **绝对提交时间**（`YYYY-MM-DD HH:mm`），再跟条数、状态胶囊。
- 同作者仅最早一笔仍开放的包可点接受/拒绝；更晚的包锁定并说明原因。
- 状态用胶囊着色（§9.2），`需处理` 用橙色。

**包内条目**

- `[色条] 一句摘要`，默认折叠；展开才看字段级 `前 → 后`。
- 冲突条目：橙色 + 一行 `正式版已改动`（处理方式：整包拒绝，或先对齐正式版再整包接受）。
- 依赖闭包：可操作包若含删除成员，提示 `接受整包时将一并删除 N 条关系`。
- 操作条：`整包 N 条` + `接受整包` / `拒绝整包`；已写入未发布时改为 `已写入本机，待发布`。

**危险确认**

```
将把本包全部 13 条变更写入本机
其中删除成员 1 人、4 条关系，删除后无法撤销。
[取消]        [写入整包]
```

拒绝确认同理（整包；拒绝原因可选，对方可见）。

**接受完成后的强制提示（关键）**

接受只改本机，必须再发布才生效：

- 抽屉底部：`已写入本机 N 条，尚未发布到云端` + `撤回写入` + `立即发布`；
- 顶栏状态条亦可提示未发布；
- 发布成功后才 `resolveAll` 记账，条目转 `accepted`。

**发布函数的契约（踩过的坑）**

`publish` 必须是 `(treeId) => Promise<{ updatedAt }>`：本机树在阶段一已经写好，发布方自己从 store 读图推送。
早前按 `(graph)` 传参，`publishTree` 拿对象去匹配 `tree.id` 永远找不到、返回 `null`，表现为「发布未完成，本机已回滚」——审合的最后一步因此从不生效。

**跨树打开**

从树列表点另一棵树的审合入口时，必须带上目标 `treeId` 并保证发布读的是对应本机树，否则会把 A 树的审合结果推成 B 树的正式版。

### 9.5 通用文案（短、只讲事实与后果）

| 场景 | 文案 |
|---|---|
| 提交成功 | 已提交，等待审合 |
| 基线落后 | 云端已更新，请先合并 |
| 合并完成 | 已合并，可以提交 |
| 提交被拒（基线旧） | 云端又更新了，请重新合并后再提交 |
| 接受后未发布 | 已写入本机，尚未发布 |
| 发布成功 | 已发布到云端 |
| 冲突条目 | 正式版已改动 |
| 同作者顺序锁定 | 需先合并更早的提交 |
| 指定拒绝理由（可选） | 拒绝原因（对方可见） |

---

## 10. 迁移与边界

| 现网 | 本轮之后 |
|---|---|
| editor `push_tree` 写正式树 | 拒绝；改走 `submit` |
| editor 编辑防抖自动 push | 删除，改脏标记 + 手动提交 |
| editor 只能 pull 对齐 | pull + 合并流 + 提交变更包 |
| 「最后写入者胜」 | owner 发布者胜；协作者意图进队列 |
| 本地独有树自动上传 | 收紧为 `myRole === 'owner' && ownerUserId === 当前账号` |

其它边界：

- **作者被移除 / 离开**：pending 包保留供 owner 审（对方劳动成果），作者失去 `withdraw` 权限；本地副本按现规则清本地数据（含已提交基线）。
- **包所属树被删**：`ON DELETE CASCADE` 自动清理。
- **owner 如何知道有新提交**：登录同步、进入 `/app`、打开协作面板时各拉一次；不做轮询。
- **同作者两包先后接受**：必须先结案更早的包；若中间正式版已变，更晚包在整包应用时会因 `before` 不匹配整包拒写，可整包拒绝后让作者基于新版重提。

上线顺序：

1. 新表 + RLS + Edge + `push_tree` 收紧 + `title_aliases` 后门修复 + **删除 §8.1 全部旧路径**
2. Diff 生成 + editor 提交 / 列表 + 本地基线
3. Owner 审合 UI + 本机应用 + 原子回滚
4. Editor 合并向导
5. 收尾：`rg` 验证无残留、更新本文状态

---

## 11. 验收口径

**验收方式**

自动化的部分由 `scripts/e2e-collab.mjs` 覆盖：用两个真实账号的 token 直接调 Supabase 与 Edge Function，
验证服务端契约与权限（32 项，全部通过）。UI 层仍需人工确认，见 §11.1。

**权限与安全**

- editor 任意 `push_tree` → `42501`；正式树人数不变
- editor 直写 `PATCH trees SET title_aliases` → 被拒
- 旧路径无残留：`askSyncConflict` 无协作调用点；无 editor 自动 push；无 `backupBeforeOverwrite` 调用

**提交与审合**

- editor 提交后，owner 按人、**组内时间正序**可见；摘要由 `before`/`after` 重建；包头展示绝对提交时间
- owner **只能整包**接受 / 拒绝；无勾选单条；同作者更晚的包在更早包结案前锁定
- owner 接受整包 → 本机变 → 发布成功 → `resolveAll` → items = `accepted`；失败则整批回滚、云端零改动
- 接受含 `member_delete` 的整包 → 关系被闭包连带 → 随后 `push_tree` 成功（不触发 GT001）
- 包内冲突 / 闭包失败 → 整包不写本机
- owner 落后时打开面板 → 写入被拒（须先对齐），不会整树回退其他设备改动
- 提交后再编辑 → 新 diff 只含新编辑
- editor 打开同一面板 → 看到自己的提交（响应为 `submissions`，不是 `groups`），且无接受/拒绝按钮
- `publish` 收到的是 `treeId` 字符串，不是树对象（否则发布的最后一步静默失效）

**UI**

- 落后时 `提交` 置灰且有原因，`先合并` 为主按钮（不隐藏、不并存）
- 接受后未发布时，抽屉底部有常驻提示与高亮 `立即发布`（可撤回写入）
- 删除类条目为红色；红色未用于普通强调
- 全部交互文案不含 `push_tree` / `乐观锁` / 基线 / diff 等术语

### 11.1 端到端验证记录

服务端契约已实测通过（`node scripts/e2e-collab.mjs`，32 项）。覆盖：

| 组 | 结论 |
|---|---|
| 权限 | editor `push_tree` → `42501`；editor 直写 `members` → `403` |
| 基线 | 旧基线提交 → `BASE_STALE`；正确基线 → 提交成功并返回 `item.id` |
| 响应形状 | owner 只有 `groups`，editor 只有 `submissions`（两者互斥） |
| 记账门槛 | 未发布就记账 → `NOT_PUBLISHED`，且条目仍 `pending` |
| 两段式 | 发布后时间戳推进 → 记账成功 → item `accepted` |
| 乐观锁 | 旧 `expected_updated_at` → `GM409` |
| 结构校验 | 悬空关系 → `22023` |

仍需人工确认的 UI 行为（无法用脚本覆盖）：

1. 两个浏览器分别登录 owner 与 editor，editor 编辑后状态条显示 `N 处待提交`
2. editor 提交 → owner 面板按人、正序出现包；**接受整包** → 本机变 → `立即发布` → 条目转 `accepted`
3. 同一协作者连续两笔待审：只能先操作更早的一笔；更晚的显示「需先合并更早的提交」
4. editor 打开「我的提交」能看到自己的包与其状态（含拒绝原因）
5. owner 在另一台设备改动后，editor 状态条转 `云端已更新，需先合并`，`提交` 置灰

### 11.2 已修复：接受邀请后整棵树被判成「待提交」

**现象**：editor 接受邀请进入 `/app`，立刻显示 `27 处待提交`，未做任何编辑。

**定位**：实测该树 `14` 个成员 + `13` 条关系 = `27`，与数字完全一致 —— 整棵树都被当成了新增。
说明基线（diff 参照物）被固化成了一张**空图**。

**根因**（时序）：

1. `treeStore` 不持久化，页面加载后 `members = []`，要等 `loadTree()` 才装载；
2. `ChangeStatusBar` 的 `immediate` watcher 在**子组件 setup 阶段**就执行 `refreshAll()`；
3. 此时父组件 `Home.onMounted` 里的 `treeStore.loadTree()` 还没跑；
4. `ensureBase()` 拿空的 `treeStore.members` 建立基线并**写入 localStorage**；
5. 随后装载出 14 + 13 条，diff 相对空基线计算 → 27 条全新增。

**修复**（三处，缺一不可）：

| 位置 | 改动 |
|---|---|
| `useChangeSubmit.ensureBase` | 硬前提：`treeStore.loadedTreeId === 当前树` 才允许建基线，否则返回 `null` |
| `useChangeSubmit.syncToCurrentTree` | 切换族谱后重载基线。常驻组件只在 setup 读一次会一直停在最初那棵树，把 A 树的基线拿去 diff B 树 |
| `changeBase.BASE_VERSION` | 基线加版本号；无版本号的旧基线读取时作废，让已污染的空图一次性失效 |

**配套**：`ChangeStatusBar` 的 watcher 增加 `treeStore.loadedTreeId` 观察源 ——
装载完成后必须再刷新一次来建基线，否则被门禁挡住后再无机会建立，用户真实编辑会被算成 0 改动、永远提交不了。

**回归**：`tests/composables/useChangeSubmit.test.js` 两条（未装载不得建基线、切树基线要跟着换）
+ `tests/services/changeBase.test.js` 一条（旧版本基线作废）。已实测：撤掉门禁即失败。

### 11.3 已修复：editor 提交后状态条误显示「与云端一致」

**现象**：editor 提交变更包后，顶部状态条显示 `与云端一致`，像是改动已经生效。

**根因**：`submit()` 成功后基线推进到提交后的整树，`pendingCount` 归零；
`useChangeSubmit.status` 的兜底分支返回 `SYNCED`，于是文案落到「与云端一致」。
但改动其实还躺在 owner 那里等审合，**diff 清空 ≠ 已生效**。

文档 §9.3 原本就写了「顶部状态条同时切为 `N 条待审合`」，只是代码从未实现。

**修复**：

| 位置 | 改动 |
|---|---|
| `CHANGE_STATUS` | 新增 `SUBMITTED`（已提交、等审合），排在 `SYNCED` 之前 |
| `refresh()` | 由 editor 的 `submissions` 汇总 `pending + conflict` 为 `awaitingCount`，`withdrawn` 不计 |
| `submit()` | 成功后立即累加 `awaitingCount`，状态条不必等下一次 refresh 才改口 |
| `ChangeStatusBar` | `N 条待审合` + 主色点 + `查看`（打开「我的提交」），与灰点「与云端一致」明确区分 |

**优先级**：被拒 > 落后 > 未交改动 > 等审合 > 一致。

**回归**：`tests/composables/useChangeSubmit.test.js` 三条 ——
提交后应为 `submitted`（非 `synced`）、`refresh` 汇总口径（含 `withdrawn` 排除）、
包被审完后回到 `synced`。

---

## 12. 明确不做

- 字段级自动三方合并 / CRDT / OT
- Realtime 同屏编辑
- 邮件 / 推送催 owner 审合
- 协作者互相看对方的待审包
- 变更包直接在服务端改正式表
- 变更包的历史归档 / 回放
- owner 勾选单条接受 / 拒绝（仅整包）

---

## 13. 关键文件

```
# SQL / Edge
supabase/migrations/20261204000001_init_schema.sql  # 两表 + RLS + push_tree 仅 owner + title_aliases 锁
supabase/functions/tree-changes/index.ts            # submit / list / get / withdraw / resolveItem / resolveAll
supabase/functions/tree-changes/checkDependencies.ts # 提交时同包内依赖一致性
supabase/README.md                                  # 表、部署与密钥（函数与权限以 SQL 为准）

# 前端 · 服务层
src/services/changeBase.js            # 基线读写（zu_pu_submitted_base_{treeId}）
src/services/changeDiff.js            # 工作副本 vs 基线 → items（成员/关系/称谓三条粒度）
src/services/changeApply.js           # planClosure 依赖闭包 + detectConflicts + applyItems
src/services/changeMerge.js           # editor 三方比较 → 合并计划 + 冲突选择图
src/services/changeSummary.js         # 由 before/after 动态重建摘要与色彩语义
src/services/changeSubmit.js          # 调 tree-changes（submit/list/get/withdraw/resolve）
src/services/changeSubmitGuards.js    # 提交前校验插槽（当前 SUBMIT_GUARDS 为空）
src/services/changeReviewOrder.js     # 同作者时间正序 / 可否合并 / 绝对时间格式化

# 前端 · 状态与编排
src/composables/useChangeSubmit.js    # editor：基线初始化 / 脏标记 / 提交
src/composables/useChangeReview.js    # owner：整包两段式（本机 → 发布 → resolveAll）+ 原子回滚
src/stores/changeReviewStore.js       # 审合入口与组件树解耦

# 前端 · UI
src/components/panels/ChangeStatusBar.vue       # 编辑页顶部常驻状态条
src/components/dialogs/ChangeSubmitDialog.vue   # editor 提交前明细确认
src/components/dialogs/ChangeMergeDialog.vue    # editor 三步合并向导（与 owner 审合不同）
src/components/dialogs/ChangeReviewDialog.vue   # owner 按人、正序整包审合抽屉

# 测试
tests/services/changeBase.test.js
tests/services/changeDiff.test.js
tests/services/changeApply.test.js
tests/services/changeMerge.test.js
tests/services/changeSummary.test.js
tests/services/changeSubmit.test.js
tests/services/changeReviewOrder.test.js
tests/services/checkDependencies.test.js
tests/composables/useChangeSubmit.test.js
tests/composables/useChangeReview.test.js
scripts/e2e-collab.mjs                # 双账号端到端（真实后端，32 项）

# 收紧与入口
src/composables/useCloudSync.js        # 拉取 / 发布（仅 owner）
src/services/historyService.js         # 本地撤销历史（无同步备份路径）
src/composables/askSyncConflict.js     # owner 多设备冲突
src/components/dialogs/ShareCollabDialog.vue    # 邀请 + 「合并变更」「我的提交」入口
src/views/Home.vue                     # 挂载状态条、委派 publishTree
```
