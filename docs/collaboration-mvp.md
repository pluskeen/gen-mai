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
                      CHECK (status IN ('pending','accepted','rejected','withdrawn')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz,  -- pending 时为 NULL；其余状态必须有值
  CONSTRAINT tree_change_submissions_resolved_at_ck CHECK (
    (status = 'pending'   AND resolved_at IS NULL)
    OR (status = 'withdrawn' AND resolved_at IS NOT NULL)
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

**条目不带状态**。`tree_change_items` 只描述「改什么」，没有 `status` / `resolve_note` / `resolved_at`（2026-12-18 由 `20261218000001_submission_level_status.sql` 删除）。原因：审合粒度是整包（§3.1），条目级状态从未被单独读写；`conflict` 也只是 CHECK 约束在引用，服务端从未写入过。所有状态只看 `tree_change_submissions.status`（§11）。

两张表整表 `REVOKE`（`PUBLIC, anon, authenticated`），唯一读写路径是 Edge `tree-changes`（service_role）。DDL 以 `supabase/migrations/20261204000001_init_schema.sql` 为准。

**存量库升级**：`partial` 已从 `CHECK` 移除，且服务端只认 `pending`。若旧库中还残留 `partial` 行，需先手工归位，否则该包既不可撤回、也不会被整包结案（`withdraw` / `resolveAll` / 发布闸门 / 同作者顺序都只匹配 `pending`）：

```sql
UPDATE public.tree_change_submissions SET status = 'pending' WHERE status = 'partial';
```

再按 `supabase/README.md` 的方式重建约束。新库直接由 init 建，无需此步。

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
| `list` | owner / editor | owner 得 `groups`（按作者分组，组内正序），editor 得 `submissions`（仅自己的）；`limit` 默认 50、上限 200 |
| `get` | owner / 作者 | 包头 + 全部 items |
| `withdraw` | 作者本人 | 仅 `pending` 可撤，置 `withdrawn` |
| `resolveAll` | owner | 整包接受 / 拒绝，**当场把状态写到提交上**（`accepted` / `rejected` + `resolved_at`）。不再需要 `appliedUpdatedAt`（§11.3）。面板接受 / 拒绝均走此路径 |

错误码：`INVALID_PARAMS` / `UNAUTHORIZED` / `TREE_NOT_FOUND` / `NOT_COLLABORATOR` / `NOT_TREE_OWNER` / `BASE_STALE` / `SUBMISSION_NOT_FOUND` / `SUBMISSION_NOT_PENDING` / `ITEM_NOT_PENDING` / `ORDER_LOCKED` / `INVALID_ACTION` / `METHOD_NOT_ALLOWED` / `INTERNAL_ERROR`。

### 4.1 基线陈旧判定

优先比内容指纹，任一侧缺失时回退时间戳：

```
basedOnHash && tree.content_hash ? basedOnHash !== tree.content_hash
                                 : basedOn !== tree.updated_at
```

不相等 → `BASE_STALE`。指纹才是正确依据：时间戳会被「内容未变的推送」推进。

### 4.2 同包依赖

只判包内自身一致性，不查正式树：

- `relation_add` 两端必须齐全；
- 两端不能是同一成员；
- 关系不能指向同包 `member_delete` 且未同包再 `member_add` 的成员。

不校验端点是否已在正式树：提交是相对基线的全量差集，连续提交时第 2 包的关系可以合法指向第 1 包新增、尚未审合的成员。悬空由接受时 `planClosure` 与发布时 GT001 兜底。

### 4.3 接受门槛

**已废除**（§11）。原实现要求 `accept` 带 `appliedUpdatedAt` 且云端已越过提交基线，用来防「标记已接受但 push 其实失败」的假成功。

新模型下不再需要：`accepted` 的含义就是「内容已写入 owner 本地」，它不等同于「已发布」。是否上线由 `resolved_at < trees.updated_at` 推出来，写状态即事实，不存在假成功。相应地 `NOT_PUBLISHED` 错误码已删除。

### 4.4 同作者审合顺序

按作者分组，**不同作者互不排队**。同作者下，仅「更早仍开放」的包结案后，才可处理下一笔；违反 → `ORDER_LOCKED`。

- 开放：submission 为 `pending`。`accepted` / `rejected` / `withdrawn` 均为已结案，不再占位。

### 4.5 发布闸门（服务端）

`push_tree` 在写之前统计该树的开放包（`status IN ('pending', 'accepted')`）。`p_resolving` 之外的包还有剩余 → 抛 `GM425`，前端提示「请先处理完所有提交」。

- `accepted` 也必须计入：接受只写 owner 本地，云端还没有这批内容；若放行，`updated_at` 一推进，这些包就会被「已发布」的推导误判为已上线，内容静默丢失且记录从面板消失（§11.4 ①）。
- 常规同步、手动「用本地覆盖」不传 `p_resolving`，因而被完全拦住。
- 审合「立即发布」传入本轮要上云的包 id（待发布的 `accepted` + 全部 `pending`），服务端按清单豁免；清单外的开放包仍会拦截。
- 判断只对已通过鉴权的 owner 执行；非 owner 由原逻辑返回 `42501`，不泄露「该树有没有待审提交」。

---

## 5. 状态机

> 状态机现为**提交级**：`tree_change_submissions.status` 直接写，不由条目派生。本节只留结论，完整推导见 §11。

| status | 含义 | 何时写入 |
|---|---|---|
| `pending` | 待合并，作者已提交 | `submit` |
| `accepted` | 已接受，内容已写入 owner 本地 | `resolveAll(accept)` 当场写 `resolved_at` |
| `rejected` | 已拒绝 | `resolveAll(reject)` 当场写 `resolved_at` |
| `withdrawn` | 作者撤回 | `withdraw`（仅 `pending` 可撤） |

- 「已发布」不是状态，由时间推导：`accepted && resolved_at < trees.updated_at`（§11.2）。
- 审合只做整包（`resolveAll`），不存在单条中间态；条目表没有状态列。
- 只有 `pending` 可撤整包。
- 整包被拒后，作者在**新基线**上重新提交（新包，不复活旧包）。

---

## 6. 客户端基线与 diff

### 6.1 基线

- 每棵树一份已提交基线：`zu_pu_submitted_base_{treeId}`（整树 JSON + `cloudUpdatedAt` + `cloudHash`）。
- 无基线时由 `useChangeSubmit.ensureBase()` 用「当前本地树 + 当前云端时间戳」建立，语义等价于「刚拉取完」。
- **硬前提**：`treeStore.loadedTreeId === 当前树`。`treeStore` 不持久化，页面加载后 `members` 先是 `[]`；装载前建基线会固化成空图，随后整棵树被判成新增。
- 提交成功 → 基线推进为「提交后的整树」；拉取正式版成功 → 基线替换为云端快照。
- 陈旧判据同 §4.1。

### 6.2 粒度

| 项 | 粒度 |
|---|---|
| 成员 | 一个成员一条 `member_update`；多字段变化合并 |
| 关系 | 一条关系一条 |
| 别名 | 一个 `relationCode` 一条 |

不参与比较：`createdAt` / `updatedAt` / `id`（仅作 key）。`before` 必须取自基线快照，不能取当前工作副本。

### 6.3 约束

- 单包 ≤ 500 条、请求体 ≤ 1 MB，超出前端分批提交（每批独立 submission）。
- 新增成员 id 沿用 `nextId()`，写进 `member_add.after`；owner 接受后沿用该 id。

### 6.4 校验

全前端只有一套规则：`src/utils/validators/`（入口 `validateFamilyData`），返回 `{ errors, warnings, issues }`。三个调用点共用：

| 调用点 | 时机 | 作用 |
|---|---|---|
| `useDataValidation` | 编辑页变化，防抖 300ms | 驱动徽标与明细弹窗，纯提示 |
| `useChangeSubmit.submit()` | 点「提交变更」 | `errors` 非空 → `VALIDATION_FAILED` 阻断；`warnings` 放行 |
| `useTreeValidation.validateTree()` | 打开协作弹窗、点「生成邀请链接」 | 同上规则按 treeId 校验；`errors` 非空则不发邀请（§2） |

只拦 error 是必需的：W1（无任何关系）、W4（出生日期缺失）对几乎每个新增成员都会报，若 warning 也拦，协作者无法提交、owner 也无法邀请。问题计数按「一处问题算一条」，不按关系条数放大。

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
6. 可选 validate 钩子（当前为空实现，见 §10.2）
7. resolveAll({ decision: 'accept' })
   └─ 失败 → 回滚步骤 3 的快照；成功 → 状态已接受（resolved_at = 现在）

发布（publishPending）→「立即发布」
8. 发布闸门：仍有 `pending` 或 `accepted` 包未处理则不 push（§1.1 A / §4.5）
9. push_tree(expectedTs, p_resolving = 待发布 accepted 包 + 全部 pending 包)
10. push 成功 → trees.updated_at 推进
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
| 云端已更新 | `云端已更新，需先合并` | 打开合并向导；画布只读 |
| 有被拒条目 | `有变更被拒绝` | 打开「我的提交」 |
| 已提交、等审合 | `N 条待合并` | 打开「我的提交」 |

- 未对齐时画布只读（不可增删改成员 / 关系 / 别名），提交置灰并带原因，主操作是「先合并」。
- 「已提交、等审合」不能显示成「与云端一致」：提交后本地 diff 清零，但改动未生效。计数取自己包的 `pending` 条目数，`withdrawn` 不计。
- 点击优先级：落后 → 本地待提交 → 「我的提交」。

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

**危险确认**

```
将把本次提交全部 13 条变更写入本地
其中删除成员 1 人、4 条关系。
[取消]        [写入本地]
```

拒绝确认同理（整包；拒绝原因可选，对方可见）。

**未发布提示**

接受只改本地，必须再发布才生效：抽屉顶部显示 `已写入本地 N 条，尚未发布到云端` + `立即发布`；有未处理开放包时「立即发布」禁用。

同一行下方补一句 `如需调整，可直接在画布上修改后一起发布`。接受后内容就是本机正式图的一部分，owner 想改就直接在画布上编辑 / 删除，然后跟这次发布一起上云 —— 不需要任何「撤销这次接受」的操作。

**不做「撤回写入」**。曾有过这个按钮，但它实际是「从云端重拉、整树覆盖本地」——等于回滚，而不是撤销某一份提交，会连带丢掉接受之后 owner 在本地做过的其它编辑。

按提交粒度撤销才是正确语义，但那要处理「接受后内容又被改过怎么办」，成本明显高于收益：owner 能看到接受了什么，写错了直接在本地改 / 删即可，不需要专门的反向操作。因此不做，相关内容已从代码与 UI 移除。

发布成功即完成 —— 状态早在接受时写好了，`updated_at` 推进后这些包自动变成「已发布」，不再有任何补记步骤（§11.3）。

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
| 基线落后 | 云端已更新，请先合并 |
| 落后只读 | 云端已更新，请先合并后再编辑 |
| 合并完成 | 已合并，可以编辑并提交 |
| 接受后未发布（全部） | N 条已合并，待发布 |
| 接受后未发布（部分） | N 条已合并，M 条待合并 |
| 发布被闸 | 请先处理完所有提交 |
| 发布成功 | 已发布到云端 |
| 冲突条目 | 正式版已改动 |
| 同作者顺序锁定 | 需先合并该协作者更早的提交 |
| 状态条查询失败 | 状态查询失败，点击重试 |
| editor 抽屉顶 | 提交后由拥有者合并，通过后才会进入正式版 |
| owner 抽屉顶 | 接受会先写入本地；全部提交处理完后才能发布 |
| 预览中 | 预览中 · 未写入正式流程 |
| 无法预览 | 本包当前无法预览：需先合并更早的提交 / 需先发布已写入的变更 / 本包存在冲突 |
| 树含 error 无法邀请 | 族谱有 N 个错误，修正后才能邀请协作 |

---

## 9. 边界

- **作者被移除 / 离开**：pending 包保留供 owner 审；作者失去 `withdraw` 权限；本地副本按规则清理（含已提交基线）。开放包未清空前，owner 仍不能推进正式版。
- **树被删**：`ON DELETE CASCADE` 自动清理两表。
- **owner 如何知道有新提交**：登录同步、进入 `/app`、打开审合抽屉 / 状态条刷新时各拉一次；不做轮询。
- **同作者两包先后接受**：必须先结案更早的包；若中间正式版已变，更晚包会因 `before` 不匹配整包拒写，可整包拒绝后让作者基于新版重提。
- **editor 落后时已有未交改动**：只读后唯一出路是合并向导；对齐前不能继续堆本地改动。
- **owner 自己有未同步编辑且队列有开放包**：不得靠防抖 / 手动同步抢先上云；须先审合清空队列，再发布。
- **预览是临时态**：仅 owner、单包、内存；切树 / 刷新 / 离开编辑页即失效并还原，关抽屉不失效（预览是画布状态，靠状态条入口回来取消）。预览不改云端、不记账、不推进基线，不得与「已写入本地待发布」并存。

---

## 10. 已知缺陷

### 10.1 邀请前的校验只在前端

`invite-tree` 的 `create` 只判「调用者是 owner」，不读 members / relationships。绕过 UI 直接调 Edge Function 仍可在树含 error 时建出邀请链接。

### 10.2 审合接受不做族谱规则校验

`ChangeReviewDialog.makeValidator()` 恒返回 `{ errors: [] }`，`applySelection` 的 `validate` 钩子不拦任何东西。姓名、成环、日期、婚姻策略等规则不参与接受判定。

### 10.3 已发出的邀请链接不随树状态失效

链接有效性只看 `expires_at` / `revoked_at`。树在之后出现 error、或正式版被改坏，都不会使已发出的链接失效。

### 10.4 变更包列表不翻页

`list` 的 `nextCursor` 无人消费。editor 状态条固定 `limit: 50`，审合抽屉（owner / editor 共用）固定 `limit: 200`。超出窗口的包在面板里不可见；若更早的开放包落在窗口外，UI 可能把次早包显示成可操作（服务端仍会 `ORDER_LOCKED`）。

---

## 11. 提交级状态机

> 状态：**已实施**（2026-12-18，`20261218000001_submission_level_status.sql`）。
> §5 的「条目派生 + 两段式记账」已被本节取代；以下既是设计也是当前实现。

### 11.1 动机

原模型的三个问题：

| 问题 | 原现状 |
|---|---|
| 状态由条目派生 | `deriveSubmissionStatus` 每次结案都回写，提交级与条目级存在两套真相 |
| 条目带 `conflict` 状态 | 服务端**从不写入** `conflict`，只是 CHECK 约束和前端展示在引用它 |
| 「已本地写入」无归属 | 只存在于 `changeReviewStore` 内存，刷新即丢，且无法跨设备 |

### 11.2 目标模型

**状态只存在提交上**，三种终态 + 一个初始态：

| status | 含义 | 何时写入 |
|---|---|---|
| `pending` | 待合并，作者已提交 | `submit` |
| `accepted` | 已接受，内容已写入 owner 本地 | `accept` 时**立即**写 `resolved_at` |
| `rejected` | 已拒绝 | `reject` 时写 `resolved_at` |
| `withdrawn` | 作者撤回 | `withdraw`（仅 `pending` 可撤） |

`tree_change_items` **不存状态**，只留 `kind` / `before` / `after` / `target_*` / `sort_index`。
理由：审合粒度本来就是整包（§5），条目级状态从未被单独读写。

「已发布」**不新增字段**，由时间推导：

```
已发布  ⟺  submission.status = 'accepted'  AND  submission.resolved_at < trees.updated_at
待发布  ⟺  submission.status = 'accepted'  AND  submission.resolved_at > trees.updated_at
```

这个推导依赖一条**可证明的不变量**：发布时刻 P 若还有 `pending` 包，闸门（§4.5）会以 `GM425` 挡住。因此 P 时刻未结案的包只可能已结案，其 `created_at` 必然晚于上一次发布。于是：

- **owner 可见的待处理记录**：
  - `status = 'pending'` **一律可见**（不受时间约束，理由见 §11.4 ②）
  - 已结案的，只在 `resolved_at > trees.updated_at` 时可见

> 判定用 `resolved_at` 而不是 `created_at`：`accepted` 但尚未发布的包，
> 其 `created_at` 可能早于 `updated_at`（提交发生在上一次发布之前），
> 按 `created_at` 过滤会被误隐藏 —— 这正是不加时间约束的可见性规则存在的原因。

### 11.3 与原实现的差异（已全部落地）

| 位置 | 原实现 | 现在 |
|---|---|---|
| `tree_change_items.status` | 有 `pending/accepted/rejected/conflict` | **已删列**，另删 `resolve_note` / `resolved_at` |
| `deriveSubmissionStatus` | 由条目派生后回写 | **已删除** |
| `resolveAll` 两段式 | push 成功后再记账（`appliedUpdatedAt`） | **接受当场写状态**，push 成功即隐式「已发布」 |
| `assertPublished` / `hasPublishedPastBase` | 双重校验防假成功 | **已删除**：状态写入即事实，发布由时间推导 |
| `changeReviewStore.pendingResolutions` | 内存清单 | **已删除**，改为查询提交状态 |
| `ChangeReviewDialog` 待发布条 | 由内存清单驱动 | 由 `accepted + resolved_at > updated_at` 驱动 |
| `changeSubmit.resolveAllChanges` | 必传 `appliedUpdatedAt` | 只传 `submissionId` / `decision` / `note` |
| 错误码 `NOT_PUBLISHED` | 接受前置校验 | 已移除（前端文案表同步删除） |

**收益**：接受状态不再依赖前端内存，刷新 / 换设备都不丢；不再有「确认接受」失败重试；跨设备天然一致。
**代价**：发布粒度从「提交级可见」变成「树级事实」，无法回答「这个包是被哪次 push 带上云的」。

### 11.4 批量接受保留，但必须补三道闸

批量意味着「`accepted` 但还没发布」的窗口必然存在，以下改动**缺一不可**（均已实现）：

**① 发布闸门必须把 `accepted` 也算进去**

原实现只数 `pending`：

```sql
WHERE s.tree_id = v_tree_id AND s.status = 'pending' AND (...)
```

不改的后果：设备 A 接受 S 未发布，设备 B 发布自己的改动时闸门放行，`updated_at` 一推进，S 就被判成「已发布」——云端没有 S 的内容，**内容静默丢失且记录被隐藏**。

现为 `status IN ('pending', 'accepted')`，`p_resolving` 同时豁免这两类。客户端侧对应改动：`publishPending` 把「待发布的 accepted 包 + 全部 pending 包」一起作为 `resolvingSubmissionIds` 传给 `publish`。

**② `pending` 永远不能被可见性过滤掉**

提交插入与闸门查询不在同一事务，存在极窄竞态：包在闸门检查后、push 提交前插入，`created_at < updated_at` 但仍是 `pending`。若按时间过滤就会被隐藏，owner 看不到又发不了布 → 死锁。

现为：`status = 'pending'` 一律可见，不受时间约束。实现见 `tree-changes` 的 `handleList`：

```ts
if (role === "owner" && !cursor) {
  const publishedAt = tree.updated_at;
  query = query.or(`status.eq.pending,resolved_at.gt."${publishedAt}"`);
}
```

**③ 跨设备物化必须幂等**

其他设备登录后，对可见的 `accepted && resolved_at > updated_at` 包自动写入本地（`src/services/changeMaterialize.js`）。实现要点：

- **重放安全**：`detectConflicts` 与 `applyItems` 对「已应用」同口径（§11.5）
- **顺序**：按 `created_at` 正序、逐包 `planClosure` 后应用；后一包可依赖前一包新增的成员
- **不静默覆盖**：任一条目真冲突 / 依赖缺失 → **整包跳过并提示**，不做局部应用
- **内容比对**：目标 id 已存在时比对 `after` 字段内容，区分「已应用」与「真冲突」
- **写回不触发推送**：物化走 `treeStore.programmaticLoad` 标记，只落本地盘。
  否则自动 push 会绕过发布闸门把未发布内容推上云
- **只在已对齐云端时物化**：本机有自己的改动时不动正式图，交给用户手动同步。
  跳过时给一次轻提示（`另有已接受的变更未写入本机，同步后可补齐`），
  同一棵树同一批包只提示一次，避免每次刷新都弹

> 注意 `resolved_at` 的写入时机是硬约束：必须取**接受动作的时刻**。若沿用「push 成功后 `nowIso`」的写法，`resolved_at` 恒大于 `updated_at`，每个刚发布的包都会被永久判成待发布。这正是删除两段式记账的原因。

### 11.5 前置缺陷：冲突判定与写入行为不一致

与状态机改造无关，可独立修复。同一个「条目已应用过」，两处曾给出相反答案：

```js
// applyItems：宽容
case 'member_add': {
  if (memberById.has(item.targetMemberId)) return 'skipped'
```

```js
// detectConflicts：拦死
} else if (item.kind === 'member_add') {
  if (memberById.has(item.targetMemberId)) {
    problems.push({ itemId: item.id, reason: '正式版已有该成员' })
```

`member_delete` / `relation_add` 同样相反。后果：**如果放行到真正应用是安全的（全部 `skipped`），是前置检查把它挡成了整包冲突**——刷新后再次接受同一包会因此卡死。

**已修**：`detectConflicts` 对已应用条目不再报冲突；`member_add` / `relation_add` 比对 `after` 内容以区分「已应用」与「id 撞车但内容不同」。`applyItems` 同步收紧：id 被占但内容不同时返回 `conflict` 而不是 `skipped`，两侧口径完全一致。

### 11.6 实施顺序（已完成）

1. §11.5 口径统一（纯前端逻辑，不改 schema，立刻解开卡死）
2. 迁移：删 `tree_change_items.status`，`status` / `resolved_at` 改为直接写
3. Edge Function：`accept` 当场写状态，删 `resolveAll` 的两段式与 `assertPublished`
4. 闸门补 `accepted`（§11.4 ①）
5. 前端：删 `pendingResolutions` / `publishedAt`，改为查询驱动
6. 跨设备物化（§11.4 ③）

### 11.7 回归要点

改动落在「状态归属」上，最容易回退的是时间比较方向与豁免清单，测试覆盖：

| 断言 | 位置 |
|---|---|
| `resolved_at < updated_at` → 已发布；反向 → 待发布 | `tests/services/changeReviewOrder.test.js` |
| 接受只调一次 `resolveAll`，push 成功不再写状态 | `tests/composables/useChangeReview.test.js` |
| 发布必带 `resolvingSubmissionIds`（含 accepted 与 pending） | 同上 |
| `resolveAll` 失败 → 回滚本地 | 同上 |
| 已应用条目重放 → skipped，不报冲突 | `tests/services/changeApply.test.js` |
| 物化幂等 / 顺序 / 真冲突跳过 / 不改传入图 | `tests/services/changeMaterialize.test.js` |

---

## 12. 明确不做

- 字段级自动三方合并 / CRDT / OT
- Realtime 同屏编辑
- 邮件 / 推送催 owner 审合
- 协作者互相看对方的待审包
- 变更包直接在服务端改正式表
- 变更包的归档 / 回放
- owner 勾选单条接受 / 拒绝
- 服务端校验树内业务规则
- 在仍有开放提交时推进正式版
- 协作者在云端未对齐时继续编辑
- 提交包预览的持久化 / 多人同时预览 / 预览时编辑
- 预览的「只高亮不改布局」模式（MVP 直接临时应用整图）
- 未发布清单的持久化（改为查询驱动，见 §11）

---

## 13. 关键文件

```
# SQL / Edge
supabase/migrations/20261204000001_init_schema.sql   # 两张包表 + RLS + push_tree 发布闸门
supabase/functions/tree-changes/index.ts             # submit / list / get / withdraw / resolveAll
supabase/functions/tree-changes/checkDependencies.ts # 提交时同包依赖一致性
supabase/functions/invite-tree/index.ts              # 邀请创建 / 接受 / 撤销 / 离开

# 前端 · 服务层
src/services/changeBase.js            # 基线读写
src/services/changeDiff.js            # 工作副本 vs 基线 → items
src/services/changeApply.js           # planClosure / detectConflicts / applyItems
src/services/changeMerge.js           # editor 三方比较 → 合并计划
src/services/changeSummary.js         # 由 before/after 重建摘要与色彩语义
src/services/changeSubmit.js          # 调 tree-changes 的唯一入口
src/services/changeReviewOrder.js     # 同作者时间正序 / 可否合并 / isPublished / 进度文案
src/services/changeMaterialize.js     # 跨设备物化：已接受未发布的包重放到本机图
src/services/syncService.js           # push_tree / pullTree / 闸门错误映射
src/services/collabService.js         # 调 invite-tree 的唯一入口

# 前端 · 状态与编排
src/composables/useChangeSubmit.js    # editor：基线 / 脏标记 / 提交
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
tests/services/changeReviewOrder.test.js
tests/services/changeMaterialize.test.js
tests/services/checkDependencies.test.js
tests/stores/changeReviewStore.test.js
tests/composables/useChangeSubmit.test.js
tests/composables/useChangeReview.test.js
tests/composables/useChangePreview.test.js
tests/composables/useTreeValidation.test.js
```

---

## 14. 验收

`scripts/e2e-collab.mjs` 用两个真实账号直调 Supabase 与 Edge Function，共 41 项断言，覆盖权限、基线、响应形状、接受门槛、两段式、发布闸门（含 `GM425`）、乐观锁、结构校验。

脚本无法覆盖、需人工确认的行为：

1. 两个浏览器分别登录 owner 与 editor，editor 在已对齐时编辑后状态条显示 `N 处待提交`
2. editor 提交 → owner 面板按人、正序出现包；接受全部开放包（或拒绝剩余）→ 本地变 → `立即发布` → 条目转 `accepted`
3. 同一协作者连续两笔待审：只能先操作更早的一笔；乱序 `resolveAll` 返回 `ORDER_LOCKED`
4. 仍有未处理开放包时，「立即发布」与拥有者常规同步均不可推进正式版
5. editor「我的提交」能看到自己的包与状态（含拒绝原因）
6. owner 发布后，editor 状态条转 `云端已更新，需先合并`：画布只读、提交置灰；合并对齐后可再编辑并提交
7. 同包「新增成员 + 指向该成员的关系」可整包接受并写入本地
8. 树里存在 error（如空姓名）时，「生成邀请链接」禁用并列出问题；修掉后恢复可用
9. 树里只有 warning（如新增成员未填生日）时，邀请按钮保持可用
10. owner「邀请协作」弹窗无审合入口；审合仅从状态条进入
11. 可操作包点「预览」→ 画布出现虚线节点 / 线条与删除幽灵，按钮变「取消预览」，抽屉顶显示 `预览中 · 未写入正式流程`
12. 点「取消预览」→ 画布与预览前完全一致，可继续编辑 / 再次预览
13. 锁定包、冲突包、以及已有「已写入本地待发布」时，不能进入预览并给出对应原因
14. 预览中点「接受」→ 先还原预览，再走正式写入；云端与记账结果与无预览时一致
15. 关闭抽屉后预览仍在画布（状态条显示 `预览中 · 未写入正式流程`），点状态条可回到抽屉取消预览；切换激活树或离开编辑页则预览自动退出且图已还原
