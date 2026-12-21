# 协作：变更审合模型

改协作写路径时：**先改本文，再改代码**。

---

## 1. 角色与写权限

| 角色 | 判定 | 能写什么 |
|---|---|---|
| `owner` | `trees.user_id = auth.uid()` | 经 `push_tree` 写正式 `trees` / `members` / `relationships` |
| `editor` | `tree_collaborators` 中有一行 | 只写本地副本；改动以**变更包**提交，等 owner 审合 |

- 正式树的写权限已从 `authenticated` 收回，唯一写入口是 `SECURITY DEFINER` 的 `push_tree`。
- editor 调 `push_tree` 返回 `42501`。
- editor 编辑后不自动推送：防抖同步在非 owner 时直接返回，只落本地。

```
正式云端（canonical）  ←── 仅 owner push_tree；无开放提交时才能推进
    ▲
    │  owner 整包审合：接受 → 写本地并标记 accepted
    │  （队列无开放包，且已接受的都已发布）→ push
    │
变更包队列（按作者分组，组内按提交时间正序）
    ▲
    │  editor 仅在对齐云端时编辑并提交 diff
    │
editor 工作副本（本地）── 另有「已提交基线」用于算下次 diff
```

### 1.1 两道冲突门槛

正式版采用**单写者推进**，两道门槛共同保证「同一条 tip 上不出现两条互不认识的改动」：

| 门槛 | 规则 | 目的 |
|---|---|---|
| **A. 拥有者发布** | 树上仍有开放提交（`pending` 或已接受待发布 `accepted`）时，不得推进正式版。未处理的包须全部接受写入或拒绝；已接受的须随这次 push 一起上云。 | 避免正式版前进后剩余包成片 `BASE_STALE` / `before` 失配，也避免「已接受但云端没有」的内容被误判成已发布 |
| **B. 协作者编辑** | 工作副本必须对齐云端（优先 `content_hash`，否则 `updated_at`）。未对齐时画布只读，须先合并。 | 禁止在过期基线上堆 diff |

门槛 A 由服务端强制（§4.5），前端只做体验层短路；门槛 B 由前端强制，服务端以 `BASE_STALE` 兜底。

前端短路须同时覆盖 `pending` 与**待发布** `accepted`。`isGateBlocked` 的确认结论有效期是 10 秒（`GATE_TTL_MS`）；过期后，状态条写入的 `reviewPublishBlocked`（无 TTL）仍须拦住常规同步，否则接受完毕、尚未「立即发布」时，防抖推送会撞上服务端 `GM425`。

---

## 2. 协作启用前提：正式树无 error

邀请协作前必须先通过数据校验。`ShareCollabDialog` 在弹窗打开时与点「生成邀请链接」时各跑一次 `useTreeValidation().validateTree(treeId)`（规则与编辑页同源），`errors` 非空则不生成链接并列出问题条目；`warnings` 不拦。

取数按被邀请的那棵树，不跟随当前激活树：已装载在内存则用内存（含未落盘编辑），否则读 `zu_pu_tree_{treeId}`。

约束只在前端，`invite-tree` 不校验树内容（§10.1）。

---

## 3. 数据模型

```sql
CREATE TABLE public.tree_change_submissions (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id             text        NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  author_id           uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  based_on_updated_at timestamptz NOT NULL,
  based_on_hash       text,       -- 提交时正式版的 content_hash
  status              text        NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','accepted','rejected')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz,  -- pending 时为 NULL；accepted / rejected 必须有值
  resolve_note        text,         -- 仅 rejected 可有值；owner 拒绝时可选，作者可见
  CONSTRAINT tree_change_submissions_resolved_at_ck CHECK (
    (status = 'pending' AND resolved_at IS NULL)
    OR (status IN ('accepted','rejected') AND resolved_at IS NOT NULL)
  )
);

CREATE TABLE public.tree_change_items (
  id                 uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id      uuid    NOT NULL REFERENCES public.tree_change_submissions(id) ON DELETE CASCADE,
  sort_index         integer NOT NULL DEFAULT 0,
  kind               text    NOT NULL
                     CHECK (kind IN ('member_add','member_update','member_delete',
                                     'relation_add','relation_update','relation_delete',
                                     'alias_update')),
  target_member_id   bigint,
  target_relation_id bigint,
  before             jsonb   NOT NULL DEFAULT '{}',  -- 应用前正式树原值；新增类为空对象
  after              jsonb   NOT NULL
);
```

**条目不带状态**。`tree_change_items` 只描述「改什么」（`kind` / `before` / `after` / `target_*`）。所有状态只看 `tree_change_submissions.status`。

两张表整表 `REVOKE`（`PUBLIC, anon, authenticated`），唯一读写路径是 Edge `tree-changes`（service_role）。DDL 以 `supabase/migrations/20261204000001_init_schema.sql` 为准。

### 3.1 `kind` 与存储粒度

| kind | 含义 |
|---|---|
| `member_add` | 新增成员 |
| `member_update` | 改成员字段（只放变更字段） |
| `member_delete` | 删除成员 |
| `relation_add` | 新增关系 |
| `relation_update` | 改关系类型 / attrs |
| `relation_delete` | 删除关系 |
| `alias_update` | 改称谓别名 |

- 应用顺序由 `changeApply.js` 的 `APPLY_ORDER` 硬编码（`member_add → member_update → relation_add → relation_update → relation_delete → member_delete → alias_update`），不读 `sort_index`。
- 摘要不入库：渲染时由 `before` / `after` 在前端重建（`changeSummary.js`）。
- 存储粒度 ≠ 审合粒度：item 按成员 / 关系 / 别名拆行；owner 以 **submission 整包** 为单位审合，不可勾选子集。

---

## 4. 服务端接口

Edge `tree-changes`，全部 `POST` + `{ action }`。

| action | 权限 | 行为 |
|---|---|---|
| `submit` | 该树 editor | 请求体 ≤ 1 MB、≤ 500 条；基线校验（§4.1）；条目形状；同包依赖（§4.2）。写 submission + items，正式树不动 |
| `list` | owner / editor | owner 得 `groups`（按作者分组，组内正序），editor 得 `submissions`（仅自己的）；`limit` 默认 50、上限 200。`nextCursor` 为上一页最后一条的 `created_at`。前端 `listAllChanges` 以 `limit: 200` 跟 cursor 拉完全部页（最多 50 页）。owner 每一页（含带 cursor 的后续页）都只返回 `pending` 或 `resolved_at > updated_at` 的包；前端再按同一口径滤一遍 |
| `get` | owner / 作者 | 包头 + 全部 items |
| `resolveAll` | owner | 整包接受 / 拒绝，当场写 `accepted` / `rejected` + `resolved_at`。拒绝时可带 `note`（trim 后 ≤ 100 字），写入 `resolve_note`；接受忽略 `note` |

错误码：`INVALID_PARAMS` / `UNAUTHORIZED` / `TREE_NOT_FOUND` / `NOT_COLLABORATOR` / `NOT_TREE_OWNER` / `BASE_STALE` / `SUBMISSION_NOT_FOUND` / `SUBMISSION_NOT_PENDING` / `ITEM_NOT_PENDING` / `ORDER_LOCKED` / `INVALID_ACTION` / `METHOD_NOT_ALLOWED` / `INTERNAL_ERROR`。

### 4.1 基线陈旧判定

优先比内容指纹，任一侧缺失时回退时间戳：

```
basedOnHash && tree.content_hash ? basedOnHash !== tree.content_hash
                                 : basedOn !== tree.updated_at
```

不相等 → `BASE_STALE`。指纹才是正确依据：时间戳会被「内容未变的推送」推进。列注释写「时间戳仅作审计」，运行时在缺指纹时仍回退时间戳。

### 4.2 同包依赖

只判包内自身一致性，不查正式树：

- `relation_add` 两端必须齐全；
- 两端不能是同一成员；
- 关系不能指向同包 `member_delete` 且未同包再 `member_add` 的成员。

不校验端点是否已在正式树：提交是相对基线的全量差集，连续提交时第 2 包的关系可以合法指向第 1 包新增、尚未审合的成员。悬空由接受时 `planClosure` 与发布时 GT001 兜底。

### 4.3 接受与发布

`accepted` = 内容已写入 owner 本地，**不等于**已发布。是否上云由时间推导：`accepted && resolved_at < trees.updated_at` → 已发布；`resolved_at > updated_at` → 待发布。`resolved_at` 取接受动作时刻。

### 4.4 同作者审合顺序

按作者分组，**不同作者互不排队**。同作者下，仅「更早仍开放」的包结案后，才可处理下一笔；违反 → `ORDER_LOCKED`。

- 开放：`status = pending`。`accepted` / `rejected` 已结案，不再占位。

### 4.5 发布闸门（服务端）

`push_tree` 在写之前统计该树**仍会挡住 tip** 的包，`p_resolving` 之外还有剩余 → 抛 `GM425`，前端提示「请先处理完所有提交」。

未结案口径：

```
status = 'pending'
OR (status = 'accepted' AND resolved_at > trees.updated_at)
```

- `pending` 一律拦住：还没审合，不能推进正式版。
- 只计入**尚未发布**的 `accepted`：接受只写本地，云端尚无这批内容；若放行其它 push，`updated_at` 一推进会把包误判成已发布，内容静默丢失。
- 已发布的 `accepted`（`resolved_at < trees.updated_at`）**不再拦**：内容已在正式版里，后续常规同步必须能推进。
- 常规同步不传 `p_resolving`，因而被未结案包拦住。
- 「立即发布」传入待发布的 `accepted` + 全部 `pending` 作为豁免清单。
- 仅对已鉴权的 owner 执行；非 owner 返回 `42501`。

---

## 5. 状态机

状态只存在提交上（`tree_change_submissions.status`），条目无状态列。审合粒度是整包。

| status | 含义 | 何时写入 |
|---|---|---|
| `pending` | 待合并，作者已提交 | `submit` |
| `accepted` | 已接受，内容已写入 owner 本地 | `resolveAll(accept)` |
| `rejected` | 已拒绝 | `resolveAll(reject)` |

- 「已发布」不是状态，见 §4.3 / §11。
- 整包被拒后，作者在新基线上重新提交（新包，不复活旧包）。
- 拒绝原因可选，存在 `resolve_note`；接受不写该列。
- 不做作者撤回。

---

## 6. 客户端基线与 diff

### 6.1 基线

- 每棵树一份已提交基线：`zu_pu_submitted_base_{treeId}`（整树 JSON + `cloudUpdatedAt` + `cloudHash`）。
- 相关本机键：`zu_pu_cloud_ts_{treeId}`、`zu_pu_cloud_hash_{treeId}`、`zu_pu_cloud_dirty_{treeId}`、`zu_pu_rejected_seen_{treeId}`。删树时与树内容、历史一并清掉。
- 无基线时由 `useChangeSubmit.ensureBase()` 用「当前本地树 + 当前云端时间戳」建立，语义等价于「刚拉取完」。
- **硬前提**：`treeStore.loadedTreeId === 当前树`。`treeStore` 不持久化，页面加载后 `members` 先是 `[]`；装载前建基线会固化成空图，随后整棵树被判成新增。
- 提交成功 → 基线推进为「提交后的整树」；拉取正式版 / 合并完成 → 基线替换为云端快照（`adoptCloudAsBase`）。
- 合并后本机若保留了未交改动，它们相对**新基线**继续显示为待提交；云端合入内容不得再进 diff。
- 陈旧判据同 §4.1。

### 6.2 粒度

| 项 | 粒度 |
|---|---|
| 成员 | 一个成员一条 `member_update`；多字段变化合并 |
| 关系 | 一条关系一条 |
| 别名 | 一个 `relationCode` 一条 |

不参与比较：`createdAt` / `updatedAt` / `id`（仅作 key）。`before` 必须取自基线快照，不能取当前工作副本。

### 6.3 约束

- 单包 ≤ 500 条、请求体 ≤ 1 MB。`submitChanges` 仍拒绝单包超过 500 条；`useChangeSubmit.submit()` 先按 diff 原顺序切包再逐包提交。已成功的批次推进基线，失败则停下，剩余条目仍为待提交。多于一批时 toast「已分成 N 批提交，等待合并」。
- 新增成员 id 沿用 `nextId()`，写进 `member_add.after`；owner 接受后沿用该 id。

### 6.4 校验

全前端只有一套规则：`src/utils/validators/`（入口 `validateFamilyData`），返回 `{ errors, warnings, issues }`。四个调用点共用：

| 调用点 | 时机 | 作用 |
|---|---|---|
| `useDataValidation` | 编辑页变化，防抖 300ms | 驱动徽标与明细弹窗，纯提示 |
| `useChangeSubmit.submit()` | 点「提交变更」 | `errors` 非空 → `VALIDATION_FAILED` 阻断；`warnings` 放行 |
| `useTreeValidation.validateTree()` | 打开协作弹窗、点「生成邀请链接」 | 同上规则按 treeId 校验；`errors` 非空则不发邀请（§2） |
| `useChangeReview.applySelection()` | owner 接受变更包 | 对写入后的图跑同一套规则；`errors` 非空则整包不写本地、不落 accepted |

只拦 error 是必需的：W1（无任何关系）、W4（出生日期缺失）对几乎每个新增成员都会报，若 warning 也拦，协作者无法提交、owner 也无法邀请。问题计数按「一处问题算一条」，不按关系条数放大。

### 6.5 editor 合并云端

| 本机未交改动 | 路径 | 结果 |
|---|---|---|
| 无 | `pullCleanCloud`：拉云端覆盖本机 + `adoptCloudAsBase`，不弹向导 | `与云端一致` |
| 有 | `ChangeMergeDialog` 三方合并；完成后 `adoptCloudAsBase(cloud)` | 仅保留项仍为「待提交」 |

顶栏「同步」与切树询问必须与上表同一口径：无未交改动时拉取并 `adoptCloudAsBase`（含 `content_hash`）；有未交改动时**不得**用云端覆盖本机，提示走状态条合并。拉取后状态条须重算，避免内存基线仍停在旧快照。

---

## 7. 审合流程

改树发生在 **owner 本地**。接受与发布是两次独立动作（§11）：接受写本地并落状态，发布才上云。

```
接受（applySelection）
1. 对齐检查：getLocalCloudTs(treeId) === updatedAt，否则拒绝写入
2. 同作者顺序：仅最早一笔仍 pending 的包可处理（§4.4）
3. 拍本地快照（仅内存，用于失败回滚）
4. 整包 planClosure + detectConflicts
   └─ 任一 blocked / conflict → 整包不写，提示原因
5. 按 APPLY_ORDER 应用本包全部 items（含 implied 关系删除）
6. 对结果图跑 `validateFamilyData`（§6.4）；`errors` 非空则整包不写。审合抽屉调用时传入该校验；warning 放行
7. resolveAll({ decision: 'accept' })
   └─ 失败 → 回滚步骤 3 的快照；成功 → 状态已接受（resolved_at = 现在）

发布（publishPending）→「立即发布」
8. 本机须已对齐云端；再物化一次待发布包。未对齐、或仍有包无法写入本机，则禁止发布
9. 发布闸门：仍有 `pending` 或**待发布** `accepted` 则不 push（§1.1 A / §4.5）
10. push_tree(expectedTs, p_resolving = 待发布 accepted 包 + 全部 pending 包)
11. push 成功 → trees.updated_at 推进
    └─ 无需任何后续调用：这些包的 resolved_at 早于新的 updated_at，
       于是自动成为「已发布」
```

失败处理：

| 失败点 | 结果 |
|---|---|
| 步骤 4 / 5 / 6 | 本地不变（或回滚到快照），包保持 `pending` |
| 步骤 7 | 回滚本地写入，包保持 `pending` |
| 步骤 8 未过闸 | 不推云端，本地已接受的内容保留（仍是「待发布」） |
| 步骤 9（`GM409` / `22023` / 收缩拦截取消） | **不回滚**：内容与 `accepted` 状态都保留，重试发布即可 |

**没有「确认接受」这个补记步骤了**：旧实现里 push 成功后才记账，记账失败就要二次确认，且 `resolved_at` 取 push 之后会让每个刚发布的包永久判成待发布（§11.4）。现在状态在接受到那一刻就是事实。

**跨设备一致性**：状态在云端，`accepted && resolved_at > updated_at` 的包由其他设备自动物化到本地（§11.4 ③），不需要前端内存清单。

**预览不参与本流程**：§8.3.1 的预览只借用步骤 3–5 的同一套 `planClosure` / `detectConflicts` / `applyItems`，拍的是独立预览快照，不写状态、不影响闸门、不推进基线；预览与正式写入互斥，接受前先还原预览。

### 7.1 依赖闭包

| 接受 | 必须连带 | 不连带的后果 |
|---|---|---|
| `member_delete` | 该成员全部关系删除（包内无对应条目时进 `implied` 静默删） | GT001 关系悬空 → 整棵树推不上去 |
| `relation_add` / `relation_update` | 端点成员存在（本地已有，或同包 `member_add`） | 整包 `blocked` |
| `member_add` | 无 | — |

闭包内某条已被 `rejected` → 该条 `blocked`，整包不可写入。

### 7.2 冲突判定

应用前逐条比对 `before` 与当前本地正式副本，不一致 → `conflict`。当前值已等于 `after` 时视为「已生效」，记 `skipped` 而非冲突。整包中任一条冲突 → 整包拒写。

`detectConflicts` 与 `applyItems` **必须同口径**（§11.5）：两边对「已应用」都给 `skipped`。否则会出现「放行到应用本身是安全的，却被前置检查整包拒绝」——这正是刷新后再接受同一包会卡死的原因。

`member_add` / `relation_add` 的目标 id 已存在时，比对 `after` 字段内容：一致 → 已应用；不一致 → id 撞车，真冲突。

`member_delete` / `relation_delete` 的目标已不存在时视为已应用，不算冲突。

`relation_add` 的端点存在性与 §7.1 同口径：正式树已有，**或**同批待应用的 `member_add` 会补齐。

### 7.3 权限收紧

- `trees` / `members` / `relationships` 的写策略统一为 `is_tree_owner(id)`；
- `trees_force_owner` 对非 owner 强制 `NEW.title_aliases := OLD.title_aliases`；
- `push_tree` 无 editor 分支。

---

## 8. 界面

### 8.1 总原则

1. **一屏一个决定**：每屏只问一件事。
2. **不写解释性文字**：不出现 `push_tree` / 乐观锁 / 基线 / diff 等术语。最多一行事实 + 一行后果。
3. **数字优先**：`接受`、`12 条待合并`、`将删除 5 人`。
4. **不省步骤**：破坏性动作二次确认并列出数量。
5. **禁用而非隐藏**：不可用的操作保留原位、置灰，旁边给一行原因。
6. **状态显式**：任何「已提交但未生效」都要有常驻标记，不能只靠 toast。

### 8.2 状态条

编辑页顶部常驻，是审合与提交流程的唯一入口。多种状态可同时展示，用 `·` 连接。

**editor**

| 状态 | 文案 | 可点行为 |
|---|---|---|
| 已对齐、无改动、无待审包 | `与云端一致` | — |
| 有未交改动 | `N 处待提交` | 打开提交确认框 |
| 云端已更新（无本地未交改动） | `云端已更新，需先合并` | **静默合并**：拉云端覆盖本机并替换基线，不弹向导 |
| 云端已更新（另有未交改动） | `云端已更新，需先合并` · `N 处待提交` | 打开三方合并向导；画布只读 |
| 有被拒条目 | `有变更被拒绝` | 打开「我的提交」；打开后把当前拒绝包 id 写入 `zu_pu_rejected_seen_{treeId}`，状态条不再挂这句，直到又有新的拒绝 |
| 已提交、等审合 | `N 条待合并` | 打开「我的提交」 |

- 未对齐时画布只读（不可增删改成员 / 关系 / 别名），提交置灰并带原因，主操作是「先合并」。
- 「已提交、等审合」不能显示成「与云端一致」：提交后本地 diff 清零，但改动未生效。计数只取 `status = pending` 包的条目数。
- editor「我的提交」按状态分段：`待审` / `已接受` / `已拒绝`（空段不渲染）。已拒绝且有原因时，包上展示该原因。
- 点击优先级：落后 → 本地待提交 → 「我的提交」。落后且无本地未交改动时不得再弹向导（§6.5）。
- 合并完成后「待提交」只统计相对**新基线**仍保留的本机改动；不得把刚合入的云端内容算进去。

**owner**

`N 条待合并` / `N 条已合并，M 条待合并`（部分写入本地）/ `N 条已合并，待发布`（全部写入）/ `与云端一致`。

- 计数全部由提交状态推导（`reviewProgress`，`src/services/changeReviewOrder.js`）：`accepted` 包的条目数累加为「已合并」，`pending` 包的条目数为「待合并」。
- `accepted` 且 `resolved_at > trees.updated_at` 的才算「待发布」；`resolved_at < updated_at` 的包已发布，不再出现在计数里。
- 无待合且未发布时不渲染。

**查询失败**：显示 `状态查询失败，点击重试`，整条可点重查。

### 8.3 审合抽屉

**入口**：顶栏状态条。邀请协作弹窗不含审合入口。

按角色分流（`list` 两种响应形状都必须认）：

| 角色 | 响应 | 面板 |
|---|---|---|
| owner | `{ groups }` | 接受 / 拒绝 / 发布 |
| editor | `{ submissions }` | 只读「我的提交」，无操作条 |

**列表**

```
接受会先写入本地；全部提交处理完后才能发布
同作者按时间依次合并

alice@example.com  ·  2 次提交
  ┌ 2026-12-14 09:12 · 13 条 · 待审 ─────┐   ← 可操作
  │ 新增 3 · 修改 5 · 删除 1 · 关系 4     │
  │ [接受]  [拒绝]                        │
  └───────────────────────────────────────┘
  ┌ 2026-12-15 16:40 · 4 条 · 待审 ───────┐   ← 锁定
  │ 需先合并该协作者更早的提交             │
  └───────────────────────────────────────┘
```

- 无 drawer footer；说明与「立即发布」都在顶部。
- 组头：协作者完整邮箱 + 提交次数；已离开的作者标 `已离开`。
- 包行先展示绝对提交时间，再跟条数、状态胶囊。
- 同作者仅最早一笔仍开放的包可操作；更晚的整卡降透明度并说明锁定原因。
- 本包已写入本地、尚未发布：顶部发布条 + 包上显示 `已写入本地，待发布`；同作者下一包继续锁定。
- 「立即发布」在仍有未处理开放包时置灰，旁注 `请先处理完所有提交`。

**条目**

- `[色条] 一句摘要`。仅 `member_add` / `member_update` 可点开字段明细。
- 字段明细只列有变化的字段；新增跳过空字段。公历 / 农历日期相邻排列；标签固定宽度不换行。
- 冲突条目：橙色 + `正式版已改动`。
- 含删除成员的可操作包提示 `接受整包时将一并删除 N 条关系`。
- 无勾选框。操作条：`整包 N 条` + `接受` / `拒绝`。
- 已拒绝且 `resolveNote` 非空：条目下方一行展示拒绝原因。owner 刚拒绝、包仍可见时同样展示。

**危险确认**

```
将把本次提交全部 13 条变更写入本地
其中删除成员 1 人、4 条关系。
[取消]        [写入本地]
```

拒绝确认同理（整包；拒绝原因可选，对方可见）。

**未发布提示**

接受只改本地，必须再发布才生效：抽屉顶部显示 `已写入本地 N 条，尚未发布到云端` + `立即发布`；有未处理开放包时「立即发布」禁用。

同一行下方补一句 `如需调整，可直接在画布上修改后一起发布`。接受后内容就是本机正式图的一部分；写错了直接在画布改，随这次发布上云。不做「撤回写入 / 撤销接受」。

发布成功即完成：状态在接受时已写好，`updated_at` 推进后这些包自动变成「已发布」。

#### 8.3.1 提交包预览

owner 在接受前可把整包变更**临时**映到画布，用非正式样式区分正式数据；可一键取消。

**定位**：预览只是「看一眼会变成什么样」，**不等于接受**。不改云端、不写提交状态、不推进基线、不产生历史记录。

**入口**：仅 owner 审合抽屉，可操作开放包的操作条：`预览` / `接受` / `拒绝`。预览中该包按钮改为 `取消预览`，抽屉顶显示 `预览中 · 未写入正式流程`。editor「我的提交」不提供预览。

**可预览条件**（与接受同口径）：

1. owner，且该包 `canAct`（同作者最早一笔开放包，§4.4）；
2. 本地已对齐云端（同 §7 步骤 1）；
3. 当前没有「已接受待发布」——预览与正式写入的快照严格互斥；
4. `planClosure` 无 blocked、`detectConflicts` 无冲突；不过就不进预览，提示与接受失败同口径。

**进入预览**：拍独立预览快照 → `planClosure`（整包开放条目）→ `detectConflicts` → `applyItems`（含 `implied`）→ 写入本地树仅作展示；给受影响成员 / 关系打预览标记。`pauseHistory`，结束 `resumeHistory`；不调 `appendPendingResolution`，不置「待提交」脏语义，不触发同步。画布只读。

**退出预览**：还原预览快照、清标记。触发点：点 `取消预览`、切换激活树、点 `接受` / `拒绝`（先还原再走原流程）、开始 `立即发布`、离开编辑页。同时最多一个预览包。

**预览跨抽屉存活**：预览是画布状态，不是抽屉状态。关掉审合抽屉预览继续留在画布上，状态条显示 `预览中 · 未写入正式流程`（虚线勾边），点状态条重新打开抽屉即可 `取消预览`。只有上面的触发点会真正结束预览。

**视觉语义**（正式节点 / 边保持实线，仅受影响对象用非正式样式）：

| 变更 | 画布表现 |
|---|---|
| `member_add` | 新节点虚线框 + 半透明 |
| `member_update` | 节点虚线框 / 角标，内容显示 `after` |
| `member_delete` | 幽灵节点（占位保留 + 删除态），不直接消失 |
| `relation_add` / `relation_update` | 边虚线 `stroke-dasharray`，按 `after` 路由 |
| `relation_delete` / `implied` 连带删边 | 幽灵虚线边（删除态），不直接抹掉 |
| `alias_update` | 画布无对应对象时不画，条目高亮即可 |

**与接受的关系**：预览成功 ≠ 已接受；接受仍走 §7 的单阶段接受与下方二次确认。若正预览同一包时点接受，先还原预览再执行 `applySelection`，禁止把预览图当作正式 `before`。

**边界**：预览会导致布局重排，取消后随正式图恢复；刷新页面预览态丢失（仅内存）；超大包（≤500 条上限）以可用为准，MVP 不做「只高亮不改布局」。

### 8.4 协作信息弹窗

**协作者视角**（点族谱名旁协作药丸或列表「协作」徽章）：

- 拥有者（完整邮箱）、族谱名称、日期偏好、婚姻制度
- 协作者名单（只读）
- 无「我的提交」入口

**owner 视角**：邀请链接、有效邀请、协作者名单与「分享家谱」；不含变更合并。

### 8.5 色彩语义

| 语义 | 色 | 用在哪 |
|---|---|---|
| 新增 | 绿 | 条目左侧色条、`+` 前缀 |
| 修改 | 墨青 | 条目色条、`→` 前后值 |
| 删除 | 红 | 条目色条、`−` 前缀、危险按钮 |
| 冲突 / 需处理 | 橙 | 条目色条、「需处理」徽标、顶部警示 |
| 待审 | 主色实心 | 徽标数字 |
| 已接受 / 已拒绝 | 绿 / 灰 | 状态胶囊 |

红色只用于删除与不可恢复操作。

### 8.6 文案

| 场景 | 文案 |
|---|---|
| 提交成功 | 已提交，等待合并 |
| 分批提交成功 | 已分成 N 批提交，等待合并 |
| 分批提交中途失败 | 已提交 N 条，其余 M 条未交上：… |
| 基线落后 | 云端已更新，请先合并 |
| 落后只读 | 云端已更新，请先合并后再编辑 |
| 合并完成（无保留改动） | 已合并云端更新 |
| 合并完成（仍有本机未交） | 已合并，仍有 N 处待提交 |
| 接受后未发布（全部） | N 条已合并，待发布 |
| 接受后未发布（部分） | N 条已合并，M 条待合并 |
| 发布被闸 | 请先处理完所有提交 |
| 接受写入本地 | 已写入 N 条 |
| 发布成功 | 已发布到云端，N 条 |
| 本机未对齐禁止发布 | 本机尚未对齐云端，请先同步后再发布 |
| 待发布包写不进本机 | 有已接受的变更尚未写入本机，请先同步或处理冲突后再发布 |
| 接受 / 预览冲突 | 本包在正式版中已有改动冲突，请先同步或整包拒绝 |
| 同作者顺序锁定 | 需先合并该协作者更早的提交 |
| 状态条查询失败 | 状态查询失败，点击重试 |
| editor 抽屉顶 | 提交后由拥有者合并，通过后才会进入正式版 |
| owner 抽屉顶 | 接受会先写入本地；全部提交处理完后才能发布 |
| 预览中 | 预览中 · 未写入正式流程 |
| 无法预览（已有待发布） | 需先发布已接受的变更，再预览其它提交 |
| 树含 error 无法邀请 | 面板显示「有 N 个错误」，「生成邀请链接」禁用；点「查看详情」列出问题 |

---

## 9. 边界

- **作者被移除 / 离开**：pending 包保留供 owner 审；作者无法再提交；本地副本按规则清理（含已提交基线）。开放包未清空前，owner 仍不能推进正式版。
- **树被删**：`ON DELETE CASCADE` 自动清理两表。本机同时清掉该树的内容、历史、云端时间戳、内容指纹、脏标记、已提交基线和已读拒绝记录。
- **owner 如何知道有新提交**：登录同步、进入 `/app`、打开审合抽屉 / 状态条刷新时各拉一次。编辑页停留期间状态条每 20 秒再拉一次；页面隐藏时暂停，回到前台立刻补拉。
- **同作者两包先后接受**：必须先结案更早的包；若中间正式版已变，更晚包会因 `before` 不匹配整包拒写，可整包拒绝后让作者基于新版重提。
- **editor 落后且无未交改动**：直接拉云端对齐，不经三方向导（§6.5）。顶栏同步、切树询问走同一路径。
- **editor 落后时已有未交改动**：只读后唯一出路是合并向导；对齐前不能继续堆本地改动。向导完成后必须 `adoptCloudAsBase`，否则云端合入内容会被误判为待提交。顶栏同步 / 切树不得覆盖这些未交改动。
- **owner 自己有未同步编辑且队列有开放包**：不得靠防抖 / 手动同步抢先上云；须先审合清空队列，再发布。
- **owner 对齐 `updated_at`**：登录、切树、手动同步判断「云端是否更新」时按微秒精度比较；不得经 `new Date()` 截到毫秒。同一毫秒内云端再推进时仍须弹出冲突。协作者侧已按字符串比较（§1.1 B）。
- **关页未推送的 owner 改动**：`pagehide` 只落本地。本机一旦有尚未推上云的编辑，须记下 `zu_pu_cloud_dirty_{treeId}`；下次登录即使 `updated_at` 已对齐，也要按该标记补传。队列有开放包时仍走闸门 A，不得抢先推进正式版。拉取或推送成功后清掉脏标记。
- **拉取正式版**：`members` 或 `relationships` 查询失败必须抛错，不得当成空树覆盖本机。
- **预览是临时态**：仅 owner、单包、内存；切树 / 刷新 / 离开编辑页即失效并还原，关抽屉不失效（预览是画布状态，靠状态条入口回来取消）。预览不改云端、不记账、不推进基线，不得与「已写入本地待发布」并存。

---

## 10. 已知缺陷

### 10.1 邀请前的校验只在前端

`invite-tree` 的 `create` 只判「调用者是 owner」，不读 members / relationships。绕过 UI 直接调 Edge Function 仍可在树含 error 时建出邀请链接。邀请默认 5 天有效。

### 10.2 已发出的邀请链接不随树状态失效

链接有效性只看 `expires_at` / `revoked_at`。树在之后出现 error、或正式版被改坏，都不会使已发出的链接失效。

---

## 11. 接受 / 发布 / 可见性

状态表见 §5。本节是实现必须守住的规则。

### 11.1 已发布推导

```
已发布  ⟺  status = 'accepted'  AND  resolved_at < trees.updated_at
待发布  ⟺  status = 'accepted'  AND  resolved_at > trees.updated_at
```

`resolved_at` 必须取**接受动作时刻**。若写成 push 成功后的时间，会恒大于 `updated_at`，包永远待发布。

### 11.2 owner 列表可见性

`tree-changes` `list`（owner，含后续 cursor 页）：

```ts
query = query.or(`status.eq.pending,resolved_at.gt."${tree.updated_at}"`)
```

- `pending` **一律可见**（不受时间过滤：否则闸门与插入的竞态下可能既看不见又发不了布）。
- 已结案的只在 `resolved_at > updated_at` 时可见（待发布 / 刚拒绝等）。

用 `resolved_at` 而不是 `created_at`：待发布的 `accepted` 包，其 `created_at` 可能早于当前 `updated_at`。

前端 `listAllChanges` 对 owner 组再滤一次：`pending` 保留，其余仅当 `resolvedAt` 晚于本页 `updatedAt`（微秒比较）才留下。状态条与审合抽屉都走这条拉全部分页的路径。

### 11.3 发布闸门与豁免

见 §4.5。客户端 `publishPending` 把「待发布 accepted + 全部 pending」一并作为 `resolvingSubmissionIds`。已发布的 `accepted` 不进豁免清单，也不再挡常规同步。

### 11.4 跨设备物化

其它设备对可见的 `accepted && resolved_at > updated_at` 包写入本地（`changeMaterialize.js`）：

- `detectConflicts` 与 `applyItems` 对「已应用」同口径（目标 id 已在且 `after` 一致 → skipped，不算冲突）
- 按 `created_at` 正序逐包；真冲突 / 依赖缺失 → 整包跳过
- 写回用 `programmaticLoad`，不触发自动 push
- 仅本机已对齐云端时物化；否则轻提示一次
- 「立即发布」前必须再物化一次；本机未对齐、或仍有包无法写入时禁止发布，避免把不含这些改动的图推上云

### 11.5 回归要点

| 断言 | 位置 |
|---|---|
| `resolved_at < updated_at` → 已发布；反向 → 待发布 | `tests/services/changeReviewOrder.test.js` |
| 接受只调一次 `resolveAll`；push 成功不再写状态 | `tests/composables/useChangeReview.test.js` |
| 发布必带 `resolvingSubmissionIds`（accepted + pending） | 同上 |
| `resolveAll` 失败 → 回滚本地 | 同上 |
| 已应用条目重放 → skipped，不报冲突 | `tests/services/changeApply.test.js` |
| 物化幂等 / 真冲突跳过 | `tests/services/changeMaterialize.test.js` |
| 合并后换基线 / 无本地改动静默合并 | `tests/composables/useChangeSubmit.test.js` |
| 列表跟 `nextCursor` 拉完；owner 丢掉已发布历史 | `tests/services/changeList.test.js` |
| 打开「我的提交」后已读拒绝不再提示 | `tests/services/rejectedSeen.test.js`、`tests/composables/useChangeSubmit.test.js` |
| 超过 500 条分成多包并推进基线 | `tests/services/changeSubmit.test.js`、`tests/composables/useChangeSubmit.test.js` |
| 本机未对齐、或待发布包写不进本机 → 禁止发布 | `tests/composables/useChangeReview.test.js` |
| 接受后姓名为空 → 校验拦住 | 同上 |
| 删树清掉指纹、脏标记、已读拒绝 | `tests/stores/treeListStore.deleteTree.test.js` |
| 状态条 20 秒轮询；隐藏时暂停 | `tests/utils/statusPoll.test.js` |
| owner 对齐按微秒比较 | `tests/utils/cloudTimestamp.test.js`、`tests/composables/useCloudSync.ownerAlign.test.js` |
| 关页脏标记与登录补传 | `tests/services/cloudDirty.test.js`、`tests/composables/useCloudSync.pagehideDirty.test.js` |
| editor 拉取须换基线；有未交改动不得覆盖 | `tests/composables/useCloudSync.editorPull.test.js` |
| 收缩确认按待推送 payload 计数 | `tests/composables/useCloudSync.shrinkPayload.test.js` |
| `pullTree` 成员 / 关系查询失败必须抛错 | `tests/services/syncService.test.js` |

---

## 12. 明确不做

- 字段级自动三方合并 / CRDT / OT
- Realtime 同屏编辑
- 邮件 / 推送催 owner 审合
- 协作者互相看对方的待审包
- 变更包直接在服务端改正式表
- 变更包的归档 / 回放
- owner 勾选单条接受 / 拒绝
- 作者撤回已提交的包
- 接受后的「撤回写入 / 撤销接受」
- 服务端校验树内业务规则
- 在仍有开放提交时推进正式版
- 协作者在云端未对齐时继续编辑
- 提交包预览的持久化 / 多人同时预览 / 预览时编辑
- 预览的「只高亮不改布局」模式（MVP 直接临时应用整图）

---

## 13. 关键文件

```
# SQL / Edge
supabase/migrations/20261204000001_init_schema.sql   # 两张包表 + RLS + push_tree 发布闸门
supabase/migrations/20261218000001_drop_submission_withdrawn.sql  # 存量库去掉 withdrawn
supabase/migrations/20261220000001_add_submission_resolve_note.sql  # 存量库补 resolve_note
supabase/migrations/20261221000001_publish_gate_skip_published_accepted.sql  # 闸门不再拦已发布 accepted
supabase/functions/tree-changes/index.ts             # submit / list / get / resolveAll
supabase/functions/tree-changes/checkDependencies.ts # 提交时同包依赖一致性
supabase/functions/invite-tree/index.ts              # 邀请创建 / 接受 / 撤销 / 离开

# 前端 · 服务层
src/services/changeBase.js            # 基线读写
src/services/changeDiff.js            # 工作副本 vs 基线 → items
src/services/changeApply.js           # planClosure / detectConflicts / applyItems
src/services/changeMerge.js           # editor 三方比较 → 合并计划
src/services/changeSummary.js         # 由 before/after 重建摘要与色彩语义
src/services/changeSubmit.js          # 调 tree-changes 的唯一入口
src/services/changeList.js            # 跟 nextCursor 拉完全部分页，并过滤 owner 可见包
src/services/rejectedSeen.js          # editor 已读的拒绝包
src/services/cloudDirty.js            # owner 本机尚未推上云的脏标记
src/services/changeReviewOrder.js     # 同作者时间正序 / 可否合并 / isPublished / 进度文案
src/services/changeMaterialize.js     # 跨设备物化：已接受未发布的包重放到本机图
src/services/syncService.js           # push_tree / pullTree / 闸门错误映射
src/services/collabService.js         # 调 invite-tree 的唯一入口
src/services/storageSchema.js         # 本机键前缀（含指纹 / 脏标记 / 已读拒绝）
src/utils/cloudTimestamp.js           # 云端 updated_at 微秒比较
src/utils/statusPoll.js               # 状态条 20 秒轮询，隐藏时暂停
src/stores/treeListStore.js           # 删树时清本地键

# 前端 · 状态与编排
src/composables/useChangeSubmit.js    # editor：基线 / 脏标记 / 提交 / pullCleanCloud
src/composables/useChangeReview.js    # owner：接受（写本地 + 落状态）/ 发布 / 物化
src/composables/useChangePreview.js   # owner：提交包预览（快照 / 应用 / 还原）
src/services/previewGuard.js          # 预览期写路径隔离（不落盘 / 不推云 / 不吃还原的同步）
src/composables/useCloudSync.js       # 推送编排 + 发布闸门短路
src/composables/useDataValidation.js  # 编辑页防抖校验
src/composables/useTreeValidation.js  # 按 treeId 校验任意树
src/utils/validators/index.js         # validateFamilyData：唯一规则入口
src/stores/changeReviewStore.js       # 审合入口 + 闸门状态 + 预览态

# 前端 · UI
src/components/panels/ChangeStatusBar.vue       # 编辑页顶部状态条
src/components/dialogs/ChangeSubmitDialog.vue   # editor 提交前确认
src/components/dialogs/ChangeMergeDialog.vue    # editor 合并向导
src/components/dialogs/ChangeReviewDialog.vue   # 审合抽屉（含预览 / 取消预览）
src/components/FamilyTree.vue                   # 预览标记 → 卡片 / 边
src/components/FamilyTreeCard.vue               # 预览态卡片（虚线框 / 幽灵删除）
src/components/FamilyTreeEdges.vue              # 预览态虚线边与端点
src/components/dialogs/ShareCollabDialog.vue    # 邀请协作 / 协作信息

# 测试
tests/services/changeBase.test.js
tests/services/changeDiff.test.js
tests/services/changeApply.test.js
tests/services/changeMerge.test.js
tests/services/changeSummary.test.js
tests/services/changeSubmit.test.js
tests/services/changeList.test.js
tests/services/rejectedSeen.test.js
tests/services/cloudDirty.test.js
tests/services/changeReviewOrder.test.js
tests/services/changeMaterialize.test.js
tests/services/checkDependencies.test.js
tests/services/syncService.test.js
tests/utils/cloudTimestamp.test.js
tests/utils/statusPoll.test.js
tests/stores/changeReviewStore.test.js
tests/stores/treeListStore.deleteTree.test.js
tests/composables/useChangeSubmit.test.js
tests/composables/useChangeReview.test.js
tests/composables/useChangePreview.test.js
tests/composables/useTreeValidation.test.js
tests/composables/useCloudSync.editorPull.test.js
tests/composables/useCloudSync.ownerAlign.test.js
tests/composables/useCloudSync.pagehideDirty.test.js
tests/composables/useCloudSync.shrinkPayload.test.js
tests/composables/useCloudSync.loginSync.test.js
```

---

## 14. 验收

### 14.0 自动化（脚本）

`scripts/e2e-collab.mjs` 用两个真实账号直调 Supabase 与 Edge Function，覆盖权限、基线、响应形状、同作者 `ORDER_LOCKED`、接受当场写状态、发布闸门（`pending` / **待发布** `accepted` 均 `GM425`）、发布后常规 push 放行、发布后第一页列表可见性、乐观锁、结构校验。owner 带 `cursor` 的后续页可见性不在该脚本默认 `list` 路径里，改 `tree-changes` `list` 后须另用 `limit` + `cursor` 核对。改协作写路径后先跑脚本，再做人机交互验收。

协作相关 Vitest（§13 所列）覆盖 diff / 闭包 / 冲突 / 预览门槛 / 状态机 / 翻页 / 分批提交 / 已读拒绝 / 发布前物化 / 接受校验 / 微秒对齐 / 关页脏标记；预览在「同作者锁定包」「已接受待发布」时不得进入。

### 14.1 交互测试准备

| 项 | 要求 |
|---|---|
| 账号 | 至少 2 个：A = owner，B = editor；建议第 3 个 C 测多作者互不排队 |
| 浏览器 | 两个独立会话（无痕 / 另一浏览器 / 另一配置），分别登录 A、B |
| 树 | A 新建一棵干净树（姓名齐全、无 error），经正常同步上云后再邀请 B |
| 邀请 | A 打开协作弹窗，默认在「邀请协作」tab → 生成邀请链接 → B 接受；B 列表出现协作徽章 |
| 对齐确认 | B 进入该树后状态条为 `与云端一致`，画布可编辑 |
| 观察点 | 顶部状态条、审合抽屉、画布节点/边样式、toast 与面板文案（§8.6） |

下列用例按角色标 **A** / **B**；「期望」不满足即记为失败。每条用例尽量在干净队列上开始（无开放包、无预览中、无待发布）。

---

### 14.2 邀请与入口

#### T1 树有 error 不可邀请

1. **A** 故意造 error（如成员姓名清空）并保存到本机可校验状态。
2. 打开协作弹窗，停在默认的「邀请协作」tab。
3. **期望**：不生成链接；「生成邀请链接（5 天有效）」禁用；面板显示「有 N 个错误」；点「查看详情」可看到问题条目。
4. 关闭弹窗，修好 error 后再次打开「邀请协作」并生成。
5. **期望**：按钮可用，链接可用。

#### T2 仅有 warning 仍可邀请

1. **A** 新增成员不填生日（触发 warning，无 error）。
2. 打开协作弹窗「邀请协作」tab → 生成邀请链接。
3. **期望**：按钮可用，链接生成成功。

#### T3 审合入口只在状态条

1. **A** 打开协作弹窗（「邀请协作」/「分享家谱」两个 tab 都看一遍）。
2. **期望**：弹窗内无审合 /「我的提交」入口。
3. **B** 点族谱名旁协作药丸或列表「协作」徽章。
4. **期望**：只读协作信息（拥有者邮箱、名单等），无「我的提交」入口；审合仍从编辑页状态条进入。

---

### 14.3 Editor：编辑、提交、我的提交

#### T4 对齐后编辑 → 待提交

1. **B** 确认状态条 `与云端一致`。
2. 新增 / 改姓名 / 加关系等任意可感知改动。
3. **期望**：状态条变为 `N 处待提交`（N ≥ 1）；画布仍可编辑。
4. 点状态条。
5. **期望**：打开提交确认框，摘要与改动一致（增/改/删色条与 §8.5 一致）。

#### T5 提交成功 → 等审合

1. 在 T4 确认框点提交。
2. **期望**：toast「已提交，等待合并」；状态条变为 `N 条待合并`（或同时不再显示「待提交」）；本地 diff 清零，**不得**显示成 `与云端一致`。
3. 再点状态条。
4. **期望**：打开只读「我的提交」；该包在「待审」段，有绝对时间与条数。

#### T6 校验 error 阻断提交

1. **B** 对齐后造 error（空姓名）再点提交。
2. **期望**：不发出包；提示校验失败；状态条仍可反映待提交（未成功提交）。
3. 修好后可正常提交。

#### T7 校验 warning 不阻断提交

1. **B** 新增成员不填生日后提交。
2. **期望**：可提交成功。

#### T8 同包「新增成员 + 关系」

1. **B** 新增成员，并建立指向该新成员的关系，一次提交。
2. **A** 审合抽屉见到该包；整包接受。
3. **期望**：本地图同时出现新成员与关系，无悬空；可再「立即发布」（见 T14）。

#### T9 拒绝后可在「我的提交」看到

1. **B** 提交一包。
2. **A** 整包拒绝，填写可选原因。
3. **B** 打开「我的提交」。
4. **期望**：包在「已拒绝」段；能看到拒绝原因；打开前状态条可出现「有变更被拒绝」，打开后这句消失。
5. **B** 在新基线（必要时先合并）上重新编辑再提交。
6. **期望**：产生**新包**，旧拒绝包不复活。

---

### 14.4 Owner：审合顺序、接受、发布闸门

#### T10 列表按作者分组、组内正序

1. **B** 先后提交两包（中间可小改再交）。
2. **A** 从状态条打开审合抽屉。
3. **期望**：组头为 B 的完整邮箱 +「2 次提交」；更早包在上且可操作；更晚包降透明度，操作条为「需先合并该协作者更早的提交」，无预览 / 接受 / 拒绝按钮；无 footer。此时尚无已接受待发布，「立即发布」条不出现。

#### T11 同作者只能先结案更早包

1. 在 T10 状态下，对更晚包尝试接受 / 拒绝（若 UI 置灰则跳过点击，记 UI 正确）。
2. **期望**：不可操作；若绕过 UI 直调 `resolveAll`，服务端 `ORDER_LOCKED`。
3. 先接受或拒绝更早包后，更晚包解锁可操作。

#### T12 多作者互不排队（可选，需账号 C）

1. **B**、**C** 各提交一包。
2. **A** 抽屉中两组并列。
3. **期望**：可先处理 C 的包而不必先处理 B 的（不同作者互不锁定）。

#### T13 接受写入本地、未发布

1. 队列仅一笔 pending；**A** 点「接受」→ 危险确认列出删除人数 / 关系数（若有）→「写入本地」。
2. **期望**：画布立即含该包变更；胶囊为 `已接受 · 待发布`，操作条为「已写入本地，待发布」；顶部出现「已写入本地 N 条，尚未发布到云端」+「立即发布」；状态条为 `N 条已合并，待发布`；toast「已写入 N 条」，不声称已上云。
3. **B** 刷新或重进树。
4. **期望**：**B 仍看不到**这些变更（尚未发布）；其「我的提交」可为「已接受」但仍未进正式云端。

#### T14 全部处理完才能发布

1. 先接受至少一包，再故意保留至少一笔 pending（或第二作者未处理包）。
2. **期望**：顶部「立即发布」可见但置灰，旁注「请先处理完所有提交」；**A** 常规防抖 / 手动同步也不可推进正式版（闸门，§4.5）。
3. 将全部开放包接受或拒绝后，「立即发布」可点。
4. 点「立即发布」。
5. **期望**：toast「已发布到云端，N 条」；owner 状态条不再渲染；已接受包因 `resolved_at < updated_at` 不再占「待发布」。

#### T15 接受后可在画布再改再一起发布

1. **A** 接受一包（未发布）。
2. 直接在画布改一处（如姓名）。
3. 处理完开放包后「立即发布」。
4. **期望**：云端同时含「接受内容 + 画布追加修改」；无「撤回接受」入口。

#### T16 同包删除成员连带关系提示

1. **B** 提交「删除某已有成员」（该成员在正式树有关系）。
2. **A** 打开该可操作包。
3. **期望**：提示「接受整包时将一并删除 N 条关系」；确认框数量正确；接受后本地无悬空关系。

---

### 14.5 Editor：发布后合并（静默 vs 三方）

#### T17 无本地改动 → 静默合并

1. **B** 保持对齐、无未交改动、无待提交。
2. **A** 完成「接受全部开放包 → 立即发布」。
3. **B** 状态条变为 `云端已更新，需先合并`。
4. **期望**：画布只读；提交入口置灰并带「请先合并」类原因。
5. 点状态条。
6. **期望**：**不弹**三方向导；直接拉云端覆盖；结束后 `与云端一致`；**不得**把刚合入内容算成「N 处待提交」。

#### T18 有本地未交改动 → 三方向导

1. **B** 在对齐状态下先改几处但**不提交**（状态条 `N 处待提交`）。
2. **A** 另路发布正式版变更（另一 editor 提交并被 A 发布，或 A 自己在无开放包时改树发布——若测 A 自改，须队列为空）。
3. **B** 状态条：`云端已更新，需先合并` · `N 处待提交`；画布只读。
4. 点状态条打开合并向导，按项保留 / 放弃后完成。
5. **期望**：完成后基线已换云端；仅「保留的本机项」仍为待提交；刚合入的云端内容不进待提交；可再提交保留项。

#### T19 落后时不可继续堆编辑

1. 在 T17/T18 的「需先合并」状态下尝试增删成员。
2. **期望**：画布只读，无法堆新 diff；唯一出路是先合并。

---

### 14.6 冲突与依赖

#### T20 接受前冲突

1. **B** 提交「改成员 X 姓名为甲」。
2. **A** 在未处理该包前，只在本机把 X 改成乙（此时有 pending，不能发布），使包的 `before` 与当前本地正式副本不一致。
3. **A** 对该包点接受（或预览）。
4. **期望**：整包拒写 / 无法预览；toast「本包在正式版中已有改动冲突，请先同步或整包拒绝」；包仍 `pending`。当前条目列表不单独标「正式版已改动」。
5. **A** 可整包拒绝。拒绝后若要让云端前进，须先清空开放包再发布；**B** 随后基于新版重提。

#### T21 已生效跳过（幂等）

1. **A** 接受并发布含某 `member_update` 的包后，在测试环境若再次对已应用内容走物化 / 重放。
2. **期望**：不报冲突（`skipped`）；图不被破坏。（单元已覆盖时，交互侧可只确认跨设备物化：见 T27。）

---

### 14.7 提交包预览（仅 Owner）

#### T22 可操作包预览进出

1. 队列有一笔可操作 pending；**A** 对齐云端、无「已写入待发布」。
2. 点「预览」。
3. **期望**：画布出现非正式样式——新增虚线半透明、修改虚线/角标、删除幽灵节点、关系虚线边；按钮改「取消预览」；抽屉顶 `预览中 · 未写入正式流程`；画布只读；**不**改提交状态、**不**进待发布。
4. 点「取消预览」。
5. **期望**：画布与预览前完全一致；可继续编辑；可再次预览同一包。

#### T23 预览跨抽屉存活

1. 进入预览后关掉审合抽屉。
2. **期望**：画布预览仍在；状态条 `预览中 · 未写入正式流程`（虚线勾边）。
3. 点状态条。
4. **期望**：抽屉重开，可「取消预览」。

#### T24 预览自动退出

1. 预览中切换激活树，或离开编辑页再回来。
2. **期望**：预览结束，图已还原为正式本地态；无残留虚线/幽灵。

#### T25 不可预览的情况

| 条件 | 操作 | 期望 |
|---|---|---|
| 同作者更晚的锁定包 | 查看该包操作条 | 无预览按钮；文案为「需先合并该协作者更早的提交」 |
| 包内冲突 / blocked | 点预览 | 不可预览；toast 与接受失败同口径 |
| 已有「已写入本地待发布」 | 看另一可操作 pending 的预览按钮 | 按钮禁用；悬停原因「需先发布已接受的变更，再预览其它提交」 |
| **B** 的「我的提交」 | 查看操作条 | 无预览按钮 |

#### T26 预览中点接受

1. 对同一可操作包先预览，再点「接受」并确认写入。
2. **期望**：先还原预览，再走正式 `applySelection`；本地正式图含变更；状态为已接受待发布；结果与「未预览直接接受」一致；不得把预览图当作正式 `before` 导致误冲突。

---

### 14.8 跨设备与权限收紧

#### T27 跨设备物化已接受未发布

1. **A** 在设备 1 接受一包（未点发布）。
2. **A** 用同账号在设备 2 登录并打开同一树（须已对齐云端）。
3. **期望**：设备 2 自动把该 `accepted` 且待发布的包映到本地图；不自动 push；状态条同样反映待发布。

#### T28 Editor 不能 push 正式树

1. **B** 本地任意编辑后等待防抖或点同步。
2. **期望**：不写入云端正式表；改动只留本地 / 经提交包路径；直调 `push_tree` 应 `42501`（脚本已覆盖时可只抽查 UI 不误推）。

#### T29 作者被移除后开放包仍占闸门

1. **B** 留下至少一笔 pending。
2. **A** 移除协作或 **B** 离开。
3. **期望**：pending 仍在 **A** 审合列表（作者可标「已离开」）；**A** 在清空开放包前不能「立即发布」/推进正式版；**B** 无法再提交。

---

### 14.9 状态条组合与失败态

#### T30 Editor 多状态并列

发布闸门要求 owner 先结案全部开放包才能推进正式版，因此 **B** 自己的 pending 还在时，通常不会同时出现「需先合并」。按可构造组合测：

1. **B** 提交一包后继续改本地、先不交第二包。
2. **期望**：状态条为 `N 条待合并` · `M 处待提交`；点击先打开提交确认框。
3. 另测 T18：落后且有未交改动。
4. **期望**：`云端已更新，需先合并` · `N 处待提交`；点击先打开合并向导。处理完落后后，若仍有待提交，再点才进入提交；无待提交时才打开「我的提交」（§8.2）。

#### T31 查询失败可重试

1. 临时断网或拦 `tree-changes` `list` 后刷新状态条。
2. **期望**：`状态查询失败，点击重试`；整条可点重查；恢复网络后文案回到真实状态。

#### T32 Owner 无待合且已发布

1. 队列清空且无待发布。
2. **期望**：owner 状态条不渲染（或仅短暂 loading 后隐藏）；不误显示「0 条待合并」。

---

### 14.10 建议回归顺序（人机）

单次完整回归可按此顺序跑，约覆盖主路径与闸门：

1. T1 → T2 → T3（邀请与入口）
2. T4 → T5 → T8（提交主路径）
3. T10 → T11 → T13 → T14 → T17（审合 + 发布 + 静默合并）
4. T18 → T19（脏合并）
5. T22 → T23 → T26 → T25（预览）
6. T9 → T16 → T20（拒绝 / 删除连带 / 冲突）
7. T27、T29、T6/T7（按需抽测）

改动若只触及预览，优先 T22–T26；只触及发布闸门，优先 T13–T14、T17；只触及 editor 合并，优先 T17–T19。
