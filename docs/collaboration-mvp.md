# 协作：变更审合模型

> **状态：已实现（服务端 + 前端，含单元测试）**
> 本文只描述当前实现的事实。改协作写路径时：**先改本文，再改代码**。

---

## 1. 角色与写路径

| 角色 | 判定 | 能写什么 |
|---|---|---|
| `owner` | `trees.user_id = auth.uid()` | 经 `push_tree` 写正式 `trees` / `members` / `relationships` |
| `editor` | 在 `tree_collaborators` 中有一行 | 只写本机副本；改动以**变更包**形式提交，等 owner 审合 |

- 正式树（`members` / `relationships`）的写权限已从 `authenticated` 全部收回，唯一写入口是 `SECURITY DEFINER` 的 `push_tree`。
- editor 调 `push_tree` 直接 `42501`（不是 `GM409`）。
- editor 编辑后不自动推送：`useCloudSync` 的防抖同步在 `isOwner` 为假时直接返回，只落本地盘。

```
正式云端（canonical）  ←── 仅 owner push_tree 发布
        ▲
        │  owner 整包审合：写入本机副本 → push → resolveAll 记账
        │
变更包队列（按作者分组，组内按提交时间正序）
        ▲
        │  editor 提交 diff（基于某次正式版）
        │
editor 工作副本（本地）  ── 另有「已提交基线」用于算下次 diff
```

---

## 2. 协作启用前提：正式树无 error

邀请协作前必须先通过数据校验。`ShareCollabDialog` 在弹窗打开时与点击「生成邀请链接」时各跑一次 `useTreeValidation().validateTree(treeId)`（规则与编辑页同源），`errors` 非空则不生成邀请链接，并列出全部问题条目；`warnings` 不拦。

取数按被邀请的那棵树，不跟随当前激活树：该树已装载在内存则用内存（含尚未落盘的编辑），否则读 `zu_pu_tree_{treeId}` 落盘副本。`marriagePolicy` 同样取自被校验的那棵树，E1 判定口径与编辑页一致。

约束只在前端（服务端不校验树内容，见 §9.1）。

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
                      CHECK (status IN ('pending','partial','accepted','rejected','withdrawn')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz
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
  after              jsonb   NOT NULL,
  status             text    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','accepted','rejected','conflict')),
  resolve_note       text,
  resolved_at        timestamptz
);

CREATE INDEX tree_change_submissions_author_idx
  ON public.tree_change_submissions (tree_id, author_id, created_at DESC);
CREATE INDEX tree_change_items_submission_idx
  ON public.tree_change_items (submission_id, sort_index);
```

两张表整表 `REVOKE`（`PUBLIC, anon, authenticated`），唯一读写路径是 Edge `tree-changes`（service_role）。DDL 以 `supabase/migrations/20261204000001_init_schema.sql` 为准。

### 3.1 `kind` 与 `sort_index`

| kind | 含义 |
|---|---|
| `member_add` | 新增成员 |
| `member_update` | 改成员字段（只放变更字段） |
| `member_delete` | 删除成员 |
| `relation_add` | 新增关系 |
| `relation_update` | 改关系类型 / attrs |
| `relation_delete` | 删除关系 |
| `alias_update` | 改称谓别名 |

`sort_index` 由服务端按请求数组下标写入。应用顺序由 `changeApply.js` 的 `APPLY_ORDER` 硬编码（`member_add → member_update → relation_add → relation_update → relation_delete → member_delete → alias_update`），不读 `sort_index`。

**摘要不入库**：渲染时由 `before` / `after` 在前端重建（`changeSummary.js`），避免客户端伪造摘要。

**存储粒度 ≠ 审合粒度**：item 按成员 / 关系 / 别名拆行；owner 以 **submission 整包** 为单位审合，不可勾选子集。

---

## 4. 服务端 API 契约

Edge `tree-changes`，全部 `POST` + `{ action }`。

| action | 权限 | 校验与行为 |
|---|---|---|
| `submit` | 该树 editor | body ≤ 1 MB、≤ 500 条、`treeId` / `basedOnUpdatedAt` / `items` 非空；基线（见 §4.1）；条目形状（`kind` 白名单、`after` 为对象、`member_*` / `alias_update` 需 `targetMemberId`、`relation_*` 需 `targetRelationId`）；同包依赖（见 §4.2）。写 submission + items，正式树不动 |
| `list` | owner / editor | owner 返回 `groups`（按作者分组，组内 `createdAt` 正序），editor 返回 `submissions`（仅自己的）；`limit` 默认 50、上限 200；支持 `status` 过滤与 `created_at` 游标 |
| `get` | owner / 作者 | 包头 + 全部 items |
| `withdraw` | 作者本人 | 仅 `status = 'pending'` 可撤；置 `withdrawn` |
| `resolveItem` | owner | 单条记账；`accept` 必须带 `appliedUpdatedAt`；接受 `member_delete` 时检查同包关系条目是否已被拒 → `DEPENDENCY_REJECTED`；同作者顺序见 §4.4。**审合面板不使用此 action** |
| `resolveAll` | owner | 同包内仍 `pending` / `conflict` 的条目批量记账；`accept` 必须带 `appliedUpdatedAt`；同作者顺序见 §4.4。**面板接受 / 拒绝均走此路径** |

错误码：`INVALID_PARAMS` / `UNAUTHORIZED` / `TREE_NOT_FOUND` / `NOT_COLLABORATOR` / `NOT_TREE_OWNER` / `BASE_STALE` / `NOT_PUBLISHED` / `SUBMISSION_NOT_FOUND` / `SUBMISSION_NOT_PENDING` / `ITEM_NOT_FOUND` / `ITEM_NOT_PENDING` / `DEPENDENCY_REJECTED` / `ORDER_LOCKED` / `INVALID_ACTION` / `METHOD_NOT_ALLOWED` / `INTERNAL_ERROR`。

### 4.1 基线陈旧判定（`submit`）

优先比较内容指纹，任一侧缺失时回退时间戳：

```
basedOnHash && tree.content_hash ? basedOnHash !== tree.content_hash
                                 : basedOn !== tree.updated_at
```

不相等 → `BASE_STALE`。指纹是正确依据：时间戳会被「内容未变的推送」推进（`push_tree` 已幂等，但历史数据仍可能偏移）。

### 4.2 同包依赖（`checkDependencies`）

只判「包内自身一致性」，**不查正式树**：

- `relation_add` 两端必须齐全；
- 两端不能是同一成员；
- 关系不能指向同包 `member_delete` 且未同包再 `member_add` 的成员。

不校验「端点是否已在正式树」的原因：提交是相对基线的全量差集，连续提交时第 2 包的关系可以合法指向第 1 包新增、尚未审合的成员。悬空由接受时 `planClosure` 与发布时 GT001 兜底。

### 4.3 接受门槛（`resolveItem` / `resolveAll` 的 `accept`）

两个条件同时满足，否则 `NOT_PUBLISHED`：

1. `appliedUpdatedAt == trees.updated_at`（客户端看到的版本就是当前版本）；
2. 云端已越过该包的提交基线——`based_on_hash && tree.content_hash` 时比指纹，否则比 `updated_at`。

只做条件 1 可被绕过：owner 只改本机时云端不动，拿当前时间戳记账两边天然相等。

### 4.4 同作者审合顺序（`resolveItem` / `resolveAll`）

按作者分组；**不同作者互不排队**。同作者下，仅「更早仍开放」的包结案后，才可接受或拒绝下一笔。

- 开放：submission 为 `pending` / `partial`（条目侧仍有 `pending` / `conflict`）。
- 违反 → `ORDER_LOCKED`。
- 接受只写本机、尚未 `resolveAll` 时，服务端仍视该包开放，同作者更晚包继续锁定。

前端审合面板与 `applySelection` / `rejectAll` 使用同一口径。

---

## 5. 状态机

`submission.status` 由 items 派生，不单独维护：

| status | 条件 |
|---|---|
| `pending` | 全部 item 仍 `pending` |
| `partial` | 仍有 `pending` 或 `conflict`，且已有条目被处理 |
| `accepted` | 无 `pending` / `conflict`，且至少 1 个 `accepted` |
| `rejected` | 无 `pending` / `conflict`，且 0 个 `accepted` |
| `withdrawn` | 作者在 `pending` 时撤回 |

- `conflict` 不是终态：owner 可整包拒绝，或对齐正式版后整包重试。
- 当前面板只做整包，正常路径不会新产生 `partial`；该状态仅历史数据与 `resolveItem` 路径可能留下。
- 只有 `pending` 可撤整包（已有条目被处理过，撤回会抹掉审合记录）。
- 整包被拒后，作者在**新基线**上重新提交（新包，不复活旧包）。

---

## 6. 客户端基线与 diff

### 6.1 基线

- 每棵树一份已提交基线：`zu_pu_submitted_base_{treeId}`（整树 JSON + `cloudUpdatedAt` + `cloudHash`）。
- 无基线时由 `useChangeSubmit.ensureBase()` 用「当前本机树 + 当前云端时间戳」建立，语义等价于「刚拉取完」。
- **硬前提**：`treeStore.loadedTreeId === 当前树`。`treeStore` 不持久化，页面加载后 `members` 先是 `[]`；装载前建基线会固化成空图，随后整棵树被判成新增（实测 14 人 + 13 关系 = 27 条）。
- 提交成功 → 基线推进为「提交后的整树」；拉取正式版成功 → 基线替换为云端快照。
- 陈旧判据同 §4.1（优先指纹）。

### 6.2 粒度（`changeDiff.js`）

| 项 | 粒度 |
|---|---|
| 成员 | 一个成员一条 `member_update`；多字段变化合并 |
| 关系 | 一条关系一条 |
| 别名 | 一个 `relationCode` 一条 |

不参与比较：`createdAt` / `updatedAt` / `id`（仅作 key）。

`before` 必须取自基线快照，不能取当前工作副本。

### 6.3 约束

- 单包 ≤ 500 条、请求体 ≤ 1 MB，超出前端分批提交（每批独立 submission）。
- 新增成员 id 沿用 `nextId()`，写进 `member_add.after`；owner 接受后沿用该 id。

### 6.4 校验

全前端只有一套规则：`src/utils/validators/`（入口 `validateFamilyData(members, relationships, { marriagePolicy })`），返回 `{ errors, warnings, issues }`。三个调用点共用它，不各自维护规则：

| 调用点 | 时机 | 作用 |
|---|---|---|
| `useDataValidation` | 编辑页成员/关系变化，防抖 300ms | 驱动 `DataValidationBadge` 与明细弹窗，纯提示 |
| `useChangeSubmit.submit()` | 点「提交变更」时 | `errors.length > 0` 抛 `VALIDATION_FAILED` 阻断；`warnings` 放行 |
| `useTreeValidation.validateTree(treeId)` | 打开协作弹窗、点「生成邀请链接」时 | 同上规则按 treeId 校验；`errors` 非空则不发邀请（§2） |

三个调用点都按各自族谱的 `marriagePolicy` 判定，E1（一夫一妻下多段存续婚姻）口径一致。`useTreeValidation` 只负责按 treeId 取数（内存优先，否则 localStorage），不含任何业务规则。

只拦 error 是必需的：W1（无任何关系）、W4（出生日期缺失）对几乎每个新增成员都会报，warning 若也拦，协作者无法提交、owner 也无法邀请。

问题计数按「一处问题算一条」：同一条关系存了多份（E0）只报一条，不按关系条数放大错误数——否则邀请面板上的「N 个错误」与用户实际要修的地方数量对不上。

---

## 7. 审合流程与原子性

改树发生在 **owner 本机**，再 `push_tree`。两段式：

```
1. 对齐检查：getLocalCloudTs(treeId) === updatedAt，否则拒绝写入
2. 同作者顺序：仅最早一笔仍开放的包可写入 / 拒绝（口径见 §4.4）
3. 拍本地快照（仅内存）
4. 整包 planClosure + detectConflicts
   └─ 任一 blocked / conflict → 整包不写，提示原因
5. 按 APPLY_ORDER 应用本包全部待处理 items（含 implied 关系删除）
6. 可选 validate 钩子：有 error → 不写本机（当前为空实现，见 §9.2）
7. push_tree(expectedTs = 对齐时的 updated_at)  ← 「立即发布」
8. push 成功 → resolveAll({ decision: 'accept', appliedUpdatedAt })
```

`treeId` 切换时清空本机待发布清单与回滚快照，避免串树。

失败处理：

- 步骤 4/5/6 失败 → 本机不变（或回滚到步骤 3 快照），云端 item 保持 `pending` / `conflict`。
- 步骤 7 失败（`GM409` / `22023` / 收缩拦截取消）→ 整批回滚本机待发布写入，item 保持 `pending`。
- 步骤 8 失败 → 本机已发布，不回滚；提示「已发布到云端，但部分提交记账失败」。

**不允许先标后推**：否则会出现「列表已接受、云端没变」。

### 7.1 依赖闭包（`planClosure`）

| 接受 | 必须连带 | 不连带的后果 |
|---|---|---|
| `member_delete` | 该成员全部关系删除（包内无对应条目时进 `implied` 静默删） | GT001 关系悬空 → 整棵树推不上去 |
| `relation_add` / `relation_update` | 端点成员存在（本机已有，或同包 `member_add`） | 整包 `blocked` |
| `member_add` | 无 | — |

闭包内某条已被 `rejected` → 该条 `blocked`，整包不可写入。

### 7.2 冲突判定（`detectConflicts`）

应用前逐条比对 `before` 与当前本机正式副本，不一致 → `conflict`。当前值已等于 `after` 时视为「已生效」，记 `skipped` 而非冲突。`alias_update` 同样按 `before.value` 判定。

`relation_add` 的端点存在性与 `planClosure` 同口径：正式树已有，**或**同批待应用的 `member_add` 会补齐（因 `APPLY_ORDER` 先写成员再写关系）。两端都缺失才判「关系指向的成员不在正式树中」。

整包中任一条冲突 → 整包拒写。

### 7.3 权限收紧

- `trees_update` / `members` / `relationships` 的写策略统一收紧为 `is_tree_owner(id)`；
- `trees_force_owner` 对非 owner 强制 `NEW.title_aliases := OLD.title_aliases`；
- `push_tree` 无 editor 分支，非 owner 直接 `42501`。

---

## 8. UI 规范

### 8.1 总原则

1. **一屏一个决定**：每屏只问一件事。
2. **不写解释性文字**：不出现 `push_tree` / 乐观锁 / 基线 / diff 等术语。最多一行事实 + 一行后果。
3. **数字优先**：`接受`、`12 条待合并`、`将删除 5 人`。
4. **不省步骤**：破坏性动作二次确认并列出数量。
5. **禁用而非隐藏**：不可用的操作保留原位、置灰，旁边给一行原因。
6. **状态显式**：任何「已提交但未生效」都要有常驻标记，不能只靠 toast。

### 8.2 协作入口拦截

「生成邀请链接」在树含 `error` 时禁用（保留原位，遵循 §8.1 第 5 条），按钮上方给一行提示：

```
!  有 2 个错误          查看详情
```

- 只报数量，不铺问题明细。原因：邀请面板是「发起协作」的地方，不是排错的工作台；把整份错误清单塞进来会挤占空间、带出内嵌滚动条，还要把 `code` → 成员 → 文案的排版再维护一份。
- 「查看详情」打开**数据健康中心**（`DataValidationDialog`），复用同一套分组 / 严重度筛选 / 修复建议。该实例以 `readonly` 打开：不提供「定位到画布 / 打开成员编辑」，因为被校验的树未必是当前画布里的那棵树，点了会跳错地方。
- 关闭数据健康中心后重算一次错误数，面板上的数字不会过期。
- `warning` 不拦不提示。
- 修正后重新打开弹窗即恢复可用；弹窗开着时改坏，点按钮会再校验并拒绝。

错误数以 `error` 数计，重复类问题（E0 等）按「一组算一处」计数，不按关系条数放大。

### 8.2.1 文案规范

邀请协作弹窗内**不写解释和实现逻辑**，只描述功能：

- 每个分区只有标题 + 操作按钮，不加说明段。例：「变更合并」而不是「协作者的提交按人分组、按时间整包合并，再发布到云端」。
- 确实需要说明的（如合并顺序、拦截原因），在标题或图标旁挂 `!` 图标，`hover` 才显示，不占版面。
- 标题已表达清楚的，行内不再重复贴标签（「协作者」分组内不再给每行加「协作者」徽标）。
- 未设密码这类风险提示保留一句话，因为它是需要用户当场决策的信息。

### 8.3 色彩语义

| 语义 | 色 | 用在哪 |
|---|---|---|
| 新增 | 绿 | 条目左侧色条、`+` 前缀 |
| 修改 | 墨青 | 条目色条、`→` 前后值 |
| 删除 | 红 | 条目色条、`−` 前缀、危险按钮 |
| 冲突 / 需处理 | 橙 | 条目色条、「需处理」徽标、顶部警示 |
| 待审 | 主色实心 | 徽标数字 |
| 已接受 / 已拒绝 | 绿 / 灰 | 状态胶囊 |

红色只用于删除与不可恢复操作。

### 8.4 editor 状态条

编辑页顶部常驻，唯一入口。多种状态可同时展示，用 `·` 连接。

| 状态 | 文案 | 可点行为 |
|---|---|---|
| 已对齐、无未交改动、无待审包 | `与云端一致` | — |
| 有未交改动 | `N 处待提交` | 打开提交确认框 |
| 云端已更新 | `云端已更新，需先合并` | 打开合并向导 |
| 有被拒条目 | `有变更被拒绝` | 打开「我的提交」 |
| 已提交、等审合 | `N 条待合并` | 打开「我的提交」 |

- `提交变更` 与 `先合并` 互斥显示。
- 云端落后时提交按钮置灰并带一行原因。
- 「已提交、等审合」不能显示成「与云端一致」：提交成功后本机 diff 会清零（基线已推进），但改动并未生效。计数取 editor 自己包的 `pending + conflict`，`withdrawn` 不计。
- 点击优先级：未发布 → 落后 → 本地待提交 → 「我的提交」。

owner 的状态条只显示 `N 条待合并` 或 `与云端一致`；无待合并且未发布时不渲染。

### 8.5 owner 审合抽屉

**入口**：协作面板 + 顶栏状态条 + 树列表。

**按角色分流**（`list` 两种响应形状，前端都必须认）：

| 角色 | 响应 | 面板 |
|---|---|---|
| owner | `{ groups: [{ authorId, authorName, authorActive, submissions }] }` | 审合：接受 / 拒绝 / 发布（`authorName` 为完整邮箱） |
| editor | `{ submissions: [...] }` | 只读「我的提交」，无操作条 |

editor 看不到别人的包，不显示作者组头。

**列表**

```
接受会先写入本机                                   ← 顶部说明（无 drawer footer）
同作者按时间依次合并；不同协作者可分别处理

alice@example.com  ·  2 次提交
  ┌ 2026-12-14 09:12 · 13 条 · 待审 ──────┐   ← 可操作
  │ 新增 3 · 修改 5 · 删除 1 · 关系 4     │
  │ [接受]  [拒绝]                        │
  └───────────────────────────────────────┘
  ┌ 2026-12-15 16:40 · 4 条 · 待审 ───────┐   ← 锁定
  │ 需先合并该协作者更早的提交             │
  └───────────────────────────────────────┘
```

- 无 drawer footer；说明与「撤回写入 / 立即发布」都在顶部。
- editor 顶部说明：`提交后由拥有者合并，通过后才会进入正式版`。
- 组头：协作者完整邮箱 + 提交次数；已离开的作者标 `已离开`。
- 包行首要展示绝对提交时间（`YYYY-MM-DD HH:mm`），再跟条数、状态胶囊。
- 同作者仅最早一笔仍开放的包可操作；更晚的包整卡降透明度并说明「需先合并该协作者更早的提交」。
- 本包已写入本机、尚未发布：顶部发布条 + 包上显示 `已写入本机，待发布`；同作者下一包仍锁定，直至发布记账或撤回写入。
- 审合列表一次最多拉 200 个包（见 §9.4）。

**包内条目**

- `[色条] 一句摘要`。仅 `member_add` / `member_update` 可点开字段明细；删除成员、增删关系只保留摘要（一句已够用）。
- 字段明细只列有变化的字段；新增跳过空字段。公历/农历出生（及去世）日期相邻排列；标签固定宽度不换行，值左对齐。头像显示「已设置 / （空）」，性别显示「男 / 女」。
- 摘要里的成员名按正式树 + 包内线索解析；`targetMemberId` 的 number/string 差异不影响显示（避免 `#id`）。
- 冲突条目：橙色 + `正式版已改动`。
- 依赖闭包：可操作包若含删除成员，提示 `接受整包时将一并删除 N 条关系`。
- 无勾选框。操作条：`整包 N 条` + `接受` / `拒绝`。

**危险确认**

```
将把本包全部 13 条变更写入本机
其中删除成员 1 人、4 条关系，删除后无法撤销。
[取消]        [写入整包]
```

拒绝确认同理（整包；拒绝原因可选，对方可见）。

**未发布提示**

接受只改本机，必须再发布才生效：抽屉顶部显示 `已写入本机 N 条，尚未发布到云端` + `撤回写入` + `立即发布`；发布成功后才 `resolveAll` 记账。

### 8.6 协作者的族谱信息弹窗

协作者点击族谱名旁协作药丸，或列表里「协作」徽章，打开 `ShareCollabDialog` 只读信息：

- 拥有者（完整邮箱）、族谱名称、日期偏好、婚姻制度
- 协作者名单（只读）
- 无「我的提交」入口（提交记录从顶栏状态条进「我的提交」）
- 列表里不再单独放「我的提交」图标按钮

邀请页预览的邀请人同样展示完整邮箱（`invite-tree` preview / `getTreeOwner`）。

### 8.7 文案

| 场景 | 文案 |
|---|---|
| 提交成功 | 已提交，等待合并 |
| 基线落后 | 云端已更新，请先合并 |
| 合并完成 | 已合并，可以提交 |
| 接受后未发布 | 已写入本机，尚未发布 |
| 发布成功 | 已发布到云端 |
| 冲突条目 | 正式版已改动 |
| 同作者顺序锁定 | 需先合并该协作者更早的提交 |
| editor 审合抽屉顶 | 提交后由拥有者合并，通过后才会进入正式版 |
| owner 审合抽屉顶 | 接受会先写入本机 |
| 树含 error 无法邀请 | 族谱有 N 个错误，修正后才能邀请协作 |

---

## 9. 已知缺陷

以下为当前实现的真实行为，未修复。

### 9.1 邀请前的校验只在前端

`invite-tree` 的 `create` 只判「调用者是 owner」，不读 members / relationships，因此绕过 UI 直接调 Edge Function 仍可在树含 error 时建出邀请链接。服务端无法独立判定某棵树是否可协作。

结构性不变量不在此列：`push_tree` 的 GT001–GT004 仍会拒绝无法入库的 payload。

### 9.2 审合接受不做族谱规则校验

`ChangeReviewDialog.makeValidator()` 恒返回 `{ errors: [] }`，`applySelection` 的 `validate` 钩子不拦任何东西。姓名、成环、日期、婚姻策略等规则不参与接受判定，正式树的结构性约束只由 §7.1 与 GT001–GT004 承担。

### 9.3 已发出的邀请链接不随树状态失效

邀请链接一旦创建，其有效性只看 `expires_at` / `revoked_at`。树在之后出现 error、或正式版被改坏，都不会使已发出的链接失效，仍可被接受。撤销邀请是独立路径，需 owner 手动操作。

### 9.4 变更包列表不翻页

`list` 的 `nextCursor` 无人消费。editor 侧固定 `limit: 50`，owner 审合侧固定 `limit: 200`。超出窗口的包在面板里不可见；若更早的开放包落在窗口外，UI 可能把次早包显示成可操作（服务端仍会 `ORDER_LOCKED`）。

### 9.5 状态条与审合抽屉的「未发布」提示可能不一致

状态条用本地 `unpublished` 标记，审合抽屉用自己的 `pendingResolutions`；两者不是同一份状态。跨入口打开或切树后，顶栏「尚未发布」与抽屉底部提示可能短暂不同步。

### 9.6 `partial` 状态残留

面板只做整包，但 DB `CHECK` 与 `deriveSubmissionStatus` 仍保留 `partial`；`resolveItem` 路径（当前无 UI 调用）会产生该状态。历史数据里可能读到。

### 9.7 记账失败不回滚

`publishPending` 中 `resolveAll` 失败只弹 warning，本机与云端已一致但 item 仍 `pending`。再次接受同包时可能因条目已写入而无法按原路径重试，需要人工处理。该包在服务端仍算开放，会继续挡住同作者后续包。

---

## 10. 边界

- **作者被移除 / 离开**：pending 包保留供 owner 审；作者失去 `withdraw` 权限；本地副本按规则清本地数据（含已提交基线）。
- **树被删**：`ON DELETE CASCADE` 自动清理两表。
- **owner 如何知道有新提交**：登录同步、进入 `/app`、打开协作面板时各拉一次；不做轮询。
- **同作者两包先后接受**：必须先结案更早的包；若中间正式版已变，更晚包会因 `before` 不匹配整包拒写，可整包拒绝后让作者基于新版重提。

---

## 11. 明确不做

- 字段级自动三方合并 / CRDT / OT
- Realtime 同屏编辑
- 邮件 / 推送催 owner 审合
- 协作者互相看对方的待审包
- 变更包直接在服务端改正式表
- 变更包的归档 / 回放
- owner 勾选单条接受 / 拒绝
- 服务端校验树内业务规则（邀请 / 接受都不复算，见 §9.1、§9.2）

---

## 12. 关键文件

```
# SQL / Edge
supabase/migrations/20261204000001_init_schema.sql   # 两张包表 + RLS + push_tree 仅 owner + title_aliases 锁
supabase/functions/tree-changes/index.ts             # submit / list / get / withdraw / resolveItem / resolveAll
supabase/functions/tree-changes/checkDependencies.ts # 提交时同包内依赖一致性

# 前端 · 服务层
src/services/changeBase.js            # 基线读写（zu_pu_submitted_base_{treeId}）
src/services/changeDiff.js            # 工作副本 vs 基线 → items
src/services/changeApply.js           # planClosure / detectConflicts / applyItems
src/services/changeMerge.js           # editor 三方比较 → 合并计划
src/services/changeSummary.js         # 由 before/after 重建摘要与色彩语义
src/services/changeSubmit.js          # 调 tree-changes 的唯一入口
src/services/changeReviewOrder.js     # 同作者时间正序 / 可否合并 / 时间格式化
src/services/collabService.js         # 调 invite-tree 的唯一入口

# 前端 · 状态与编排
src/composables/useChangeSubmit.js    # editor：基线 / 脏标记 / 提交（提交前校验）
src/composables/useChangeReview.js    # owner：整包两段式 + 原子回滚
src/composables/useDataValidation.js  # 编辑页防抖校验
src/composables/useTreeValidation.js  # 按 treeId 校验任意树（邀请入口用）
src/utils/validators/index.js         # validateFamilyData：唯一规则入口
src/utils/validators/*Rules.js        # name / relation / cycle / date 规则实现
src/stores/changeReviewStore.js       # 审合入口与组件树解耦

# 前端 · UI
src/components/panels/ChangeStatusBar.vue       # 编辑页顶部常驻状态条
src/components/dialogs/ChangeSubmitDialog.vue   # editor 提交前明细确认
src/components/dialogs/ChangeMergeDialog.vue    # editor 三步合并向导
src/components/dialogs/ChangeReviewDialog.vue   # owner 整包审合抽屉
src/components/dialogs/ShareCollabDialog.vue    # 邀请协作 / 分享；协作者只读族谱信息
src/services/changeSummary.js                   # 摘要文案 / 可否展开 / 字段明细
src/components/DataValidationBadge.vue          # 编辑页校验徽标（提示，不阻断）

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
tests/composables/useTreeValidation.test.js
scripts/e2e-collab.mjs                # 双账号端到端（真实后端；需 .env 中的账号，本环境未执行）
```

---

## 13. 验收

`scripts/e2e-collab.mjs` 用两个真实账号的 token 直调 Supabase 与 Edge Function，共 39 项断言，覆盖权限、基线、响应形状、接受门槛、两段式、乐观锁、结构校验。

**脚本无法覆盖、需人工确认的行为**：

1. 两个浏览器分别登录 owner 与 editor，editor 编辑后状态条显示 `N 处待提交`
2. editor 提交 → owner 面板按人、正序出现包；接受 → 本机变 → `立即发布` → 条目转 `accepted`
3. 同一协作者连续两笔待审：只能先操作更早的一笔；更晚的显示「需先合并该协作者更早的提交」；乱序 `resolveAll` 返回 `ORDER_LOCKED`
4. editor「我的提交」能看到自己的包与状态（含拒绝原因）
5. owner 在另一台设备改动后，editor 状态条转 `云端已更新，需先合并`，提交置灰
6. 同包「新增成员 + 指向该成员的关系」可整包接受并写入本机（见 §7.2）
7. 树里存在 error（如空姓名）时，「生成邀请链接」按钮禁用并列出问题；修掉后恢复可用（已实测通过）
8. 树里只有 warning（如新增成员未填生日）时，邀请按钮保持可用
