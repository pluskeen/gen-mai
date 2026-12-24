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
正式云端（canonical）  ←── 仅 owner push_tree（= 同步）；可带本机已处理的包一起结案
     ▲
    │  owner 整包合并：接受 → 只写本机
    │             拒绝 → 只记本机（不请求）
    │  同步：push_tree 同一事务里写正式版 + 结案本机已处理的包
    │        （树上其余 pending 包原样留下，下次登录仍可见）
    │
变更包队列（按作者分组，组内按提交时间正序）
    ▲
    │  editor 仅在对齐云端时编辑并提交 diff
    │
editor 工作副本（本地）── 另有「已提交基线」用于算下次 diff
```

### 1.1 唯一门槛：协作者编辑

正式版采用**单写者推进**（只有 owner 写），因此只需一道门槛：

| 门槛 | 规则 | 目的 |
|---|---|---|
| **B. 协作者编辑** | 工作副本必须对齐云端（优先 `content_hash`，否则 `updated_at`）。未对齐时画布只读，须先合并。 | 禁止在过期基线上堆 diff |

门槛 B 由前端强制，服务端以 `BASE_STALE` 兜底。

**没有「必须先处理完全部提交才能同步」的闸门。** 早先加它是想避免「同步太频繁 → 协作者频繁要更新」，但它并不能真正避免（每次同步都会推进 tip）；与其拦，不如把两侧的展示与交互做清楚：

- 同步只承诺「正式版 = 本机此刻的样子 + 本机已处理的包一起结案」；
- 树上其余 `pending` 包保持原样，协作者的「我的提交」里仍是「待合并」；
- 数据不一致时的呈现（哪条内容来自谁、哪边更新）是后续逐步打磨的重点，不靠闸门回避。

服务端「未结案」只有一个来源：`status = 'pending'`。接受与拒绝都不立刻写库，所以不存在「已接受但云端没有」这种需要额外推导的状态。本机判定只有一条：两份本机清单（`zu_pu_accepted_subs_*` / `zu_pu_rejected_subs_*`），权威判定始终是服务端 `GM426`（清单里有包已被别处处理 → 整笔回滚）。

---

## 2. 协作启用前提：正式树无 error

邀请协作前必须先通过数据校验。`ShareCollabDialog` 在弹窗打开时与点「生成邀请链接」时各跑一次 `useTreeValidation().validateTree(treeId)`（规则与编辑页同源），`errors` 非空则禁用按钮、只显示「有 N 个错误」；明细点「查看详情」在数据健康中心看，健康中心关闭后重算一次数量。`warnings` 不拦。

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
  ),
  CONSTRAINT tree_change_submissions_resolve_note_ck CHECK (
    resolve_note IS NULL
    OR (status = 'rejected' AND char_length(resolve_note) BETWEEN 1 AND 100)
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

- 应用顺序由 `src/services/changeApply.js` 的 `APPLY_ORDER` 硬编码（`member_add → member_update → relation_add → relation_update → relation_delete → member_delete → alias_update`），不读 `sort_index`。
- 摘要不入库：渲染时由 `before` / `after` 在前端重建（`src/services/changeSummary.js`）。
- 存储粒度 ≠ 审合粒度：item 按成员 / 关系 / 别名拆行；owner 以 **submission 整包** 为单位审合，不可勾选子集。

---

## 4. 服务端接口

Edge `tree-changes`，全部 `POST` + `{ action }`。

| action | 权限 | 行为 |
|---|---|---|
| `submit` | 该树 editor | 请求体 ≤ 1,048,576 字符（`MAX_BODY_CHARS`，按 `rawText.length` 判定而非字节数）、≤ 500 条；基线校验（§4.1）；条目形状；同包依赖（§4.2）。写 submission + items，正式树不动 |
| `list` | owner / editor | owner 得 `groups`（按作者分组，组内正序），editor 得 `submissions`（仅自己的）；`limit` 默认 50、上限 200。`nextCursor` 只在整页拉满时给出（= 该页最后一条的 `created_at`）。前端 `listAllChanges` 以 `limit: 200` 跟 cursor 拉完全部页（最多 50 页）。owner 每页只返回 `status = 'pending'` 的包（§11.2） |
| `get` | owner / 作者 | 包头 + 全部 items |
| `resolveAll` | owner | 只支持**拒绝**：整包写 `rejected` + `resolved_at`，可带 `note`（trim 后 ≤ 100 字）写入 `resolve_note`。传 `accept` 直接 `INVALID_PARAMS`。**前端已不再调用**：拒绝只记本机，随同步由 `push_tree` 的 `p_rejecting` 一并落库（§4.3）；端点保留给运维 / 历史兼容。 |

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

不校验端点是否已在正式树：提交是相对基线的全量差集，连续提交时第 2 包的关系可以合法指向第 1 包新增、尚未审合的成员。悬空由接受时 `planClosure` 与同步时 GT001 兜底。

### 4.3 合并 / 拒绝与同步

三个动作，**服务端状态只在同步时改变**：

| 动作 | 前端 | 服务端 | 服务端状态 |
|---|---|---|---|
| 合并（接受） | `applySelection` 把整包写进本机正式树；包 id 记入本机清单 `zu_pu_accepted_subs_*` | 不请求 | 仍 `pending` |
| 拒绝 | `rejectAll` 只把 `{ id, note }` 记入 `zu_pu_rejected_subs_*`；不改树、不请求。同步前可 `undoReject` 撤回 | 不请求 | 仍 `pending` |
| 同步 | `syncPending` → `push_tree(p_resolving, p_rejecting)`；单棵树从审合抽屉触发，全部族谱从左上角「同步」触发 | 同一事务：写正式版 + `p_resolving` 标 `accepted` + `p_rejecting` 标 `rejected` | `accepted` / `rejected` |

`accepted` 因此**恒等于**「内容已在正式版里」，不需要「已发布 / 待发布」的时间推导，也不需要跨设备物化：换设备登录时这些包仍是 `pending`，重新合并即可。

失败语义：
- 同步被取消 / 抛错 → 本机内容与两份清单都保留，重试即可；服务端没有半套状态（同一事务）。
- 若清单里有包已被别处处理（服务端不再是 `pending`）→ `GM426`，整笔回滚（正式树也不写），提示刷新后重试。
- 本机清单丢了不影响库里一致性：包仍是 `pending`，下次登录照常出现在抽屉里。

### 4.4 同作者审合顺序

按作者分组，**不同作者互不排队**。同作者下，仅「更早仍开放」的包结案后，才可处理下一笔；违反 → `ORDER_LOCKED`。

- 开放：`status = pending`。`accepted` / `rejected` 已结案，不再占位。

### 4.5 同步没有闸门

`push_tree` **不要求**树上所有 `pending` 包都已处理。早先的 `GM425`（「请先处理完所有提交」）已移除：它本意是减少同步次数、避免协作者频繁更新，但并不能真正避免（每次同步都会推进 tip），却把「只想同步正式树」堵死，退出登录时尤其致命（同步失败 → 退不出去）。

现行语义：

- 同步永远只做两件事：写正式版；把**本机清单里**的包结案（`p_resolving` / `p_rejecting`）。
- 不在本机清单里的 `pending` 包原样留下，协作者那边仍是「待合并」；下次登录照常出现在抽屉里。
- 因此也不需要「前端短路自动同步」之类的体验层限制：任何一次自动 / 手动同步都可以推进正式版。
- 仅对已鉴权的 owner 执行；非 owner 返回 `42501`。

### 4.6 本机已处理未同步的提示（前端）

「哪些包已在本机处理、但还没同步」是纯本机事实（两份清单），可以离线算出（`src/services/localReviewDecisions.js`）：

| 触发点 | 行为 |
|---|---|
| 左上角「同步」 | 若任何一棵我的族谱有本机清单 → 弹框列出族谱与条数：继续同步（决定一起上云）/ 去抽屉单独同步（**先切到那棵树**再开抽屉）/ 取消 |
| 退出登录 | 弹框说明同样的现状：`同步并退出` / `放弃本机改动` / `取消`。放弃的语义固定为两句：① 已合并的内容回到「待合」状态（提交包仍是 `pending`）；② 族谱内容本身仍会同步到云端 |
| 审合抽屉（单棵树） | 顶部条显示 `N 条已合并 / M 条已拒绝，尚未同步到云端` + `同步` + `放弃本机改动` |

「放弃本机改动」只是丢掉本机的决定（把树退回云端版本 + 清两份清单），云端那几笔提交仍是 `pending`，不丢数据。实现顺序**必须先拉云端**：拉取失败（断网 / 无新版本）时树与清单都原样保留，只提示重试——先清清单再拉会让「已接受的内容」既不在本机也不在云端清单里。

### 4.7 硬前提：画布只装得下一棵树

`treeStore`（`members` / `relationships` / `titleAliases`）只保存**当前激活树**。因此一切「读本机正式树」的路径都必须满足：

```
treeStore.loadedTreeId === 目标 treeId
```

受影响的是所有「拿内存当目标树来写」的动作：`applySelection`（接受）、`syncPending`（同步）、`discardLocalResolved`（放弃本机改动）、`useCloudSync.syncTree` / `syncToCloud`（单独同步 / 防抖同步）、`useChangeSubmit.pullCleanCloud`（无改动时静默合并）、`ChangeMergeDialog`（三方合并），以及所有落盘点（`saveLocalNow` / `saveLoadedTree`，内存不是目标树时直接跳过）。不满足时**直接拒绝并提示先切换族谱**，不得绕过：

- 接受会走 `treeStore.members = ...` + `saveTree(treeId)`，把 A 树的内容写进 B 树；
- 落盘本身也是整树覆盖：`treeStore.saveTree(treeId)` 写的是当前 `members`，内存停在 A 树时用它写 B 树等于把 B 树本机数据清成 A 树的内容，因此 `useCloudSync` 的所有落盘点统一走 `saveLoadedTree(treeId)`（`loadedTreeId` 不等就跳过）；
- `push_tree` 是**整树替换**，用 A 树的内容推 B 树 = 把 B 树云端数据整体覆盖掉。

因此 `changeReviewStore.treeId` **必须等于** `activeTreeId`。任何要「处理另一棵树」的入口（目前只有左上角同步弹框的「去抽屉单独同步」）都要**先切激活树、等一帧装载完成，再打开抽屉**；否则一打开就处在上面的非法状态。抽屉里的接受 / 同步 / 放弃本机改动各自还有一次 `loadedTreeId` 复核，越权时只提示「请先切换到该族谱」，不写任何数据。

---

## 5. 状态机

状态只存在提交上（`tree_change_submissions.status`），条目无状态列。审合粒度是整包。

| status | 含义 | 何时写入 |
|---|---|---|
| `pending` | 待合并，作者已提交 | `submit` |
| `accepted` | 已接受，内容已在正式版里 | `push_tree`（同步事务内，`p_resolving`） |
| `rejected` | 已拒绝 | `push_tree`（同步事务内，`p_rejecting`）；旧数据可能来自 `resolveAll` |

- `accepted` 只在同步时出现，因此「已接受」恒等于「已上云」，不存在「已发布 / 待发布」的第三态，见 §4.3 / §11。
- 「已接受 / 已拒绝但还没同步」只在本机有意义：接受改本地树，拒绝只记 `{ id, note }`，云端仍是 `pending`。
- 整包被拒后，作者在新基线上重新提交（新包，不复活旧包）。
- 拒绝原因可选，随同步写入 `resolve_note`；接受不写该列。
- 不做作者撤回；但同步前可在抽屉里「撤回拒绝」（本机层面撤销决定）。

---

## 6. 客户端基线与 diff

### 6.1 基线

- 每棵树一份已提交基线：`zu_pu_submitted_base_{treeId}`（整树 JSON + `cloudUpdatedAt` + `cloudHash`）。
- 相关本机键：`zu_pu_cloud_ts_{treeId}`、`zu_pu_cloud_hash_{treeId}`、`zu_pu_cloud_dirty_{treeId}`、`zu_pu_rejected_seen_{treeId}`、`zu_pu_accepted_subs_{treeId}`、`zu_pu_rejected_subs_{treeId}`。删树时与树内容、历史一并清掉。
- 无基线时由 `useChangeSubmit.ensureBase()` 用「当前本地树 + 本机记录的云端时间戳」建立，语义等价于「刚拉取完」。
- **硬前提**：`treeStore.loadedTreeId === 当前树`。`treeStore` 不持久化，页面加载后 `members` 先是 `[]`；装载前建基线会固化成空图，随后整棵树被判成新增。
- 提交成功 → 基线推进为「提交后的整树」；拉取正式版 / 合并完成 → 基线替换为云端快照（`adoptCloudAsBase`）。
- 合并后本机若保留了未交改动，它们相对**新基线**继续显示为待提交；云端合入内容不得再进 diff。
- **一切「整树覆盖本机」的路径都必须同时清空两份本机清单。** 统一走 `changeReviewStore.dropLocalDecisions(treeId)`：它把「清两份清单」与「广播 `noteLocalDecisionsChanged()`」绑成一个动作，调用方只有一个方法可调，不可能只清盘、忘了通知抽屉。不要直接调 `localReviewDecisions.dropLocalReviewDecisions`（那只是清盘的一半）。

  为什么必须清：否则「接受过的内容」已被冲掉、包 id 还留着，下一次同步会把包标成 `accepted`，而正式版里并没有那些内容 —— 破坏「`accepted` ⟺ 内容已在正式版里」这条不变量。包在云端仍是 `pending`，下次登录重新处理即可。为什么必须广播：抽屉里的清单是 ref 副本，不重读就会拿着过期 id 去同步。

  覆盖点清单一览（新增覆盖路径时**必须**登记到这里，否则就是漏洞）：

  | 路径 | 位置 | 额外处理 |
  |---|---|---|
  | 拉取云端 / 切树拉取 / 登录同步拉取 | `useCloudSync.persistPulledTree` | — |
  | 无未交改动时静默合并 | `useChangeSubmit.pullCleanCloud` | — |
  | 历史快照恢复 | `HistoryPanel.restore` → `historyService.restoreSnapshotForTree` | 已是本地树，不标脏、不推云 |
  | 备份文件「覆盖本地」导入 | `useTreeActions.importFromFile` | `markLocalCloudDirty` + 画布上若是该树则 `loadTree` 重载 |
  | 三方合并完成（`ChangeMergeDialog.finish`） | 以云端为底重建本机 | 随本次合并一并作废 |


- 陈旧判据同 §4.1。

### 6.2 粒度

| 项 | 粒度 |
|---|---|
| 成员 | 一个成员一条 `member_update`；多字段变化合并 |
| 关系 | 一条关系一条 |
| 别名 | 一个 `relationCode` 一条 |

不参与比较：`createdAt` / `updatedAt` / `id`（仅作 key）。`before` 必须取自基线快照，不能取当前工作副本。

### 6.3 约束

- 单包 ≤ 500 条、请求体 ≤ 1,048,576 字符（服务端 `MAX_BODY_CHARS` 按字符数判；中文内容字节数更大，故这是偏宽松的上限）。`submitChanges` 仍拒绝单包超过 500 条；`useChangeSubmit.submit()` 先按 diff 原顺序切包再逐包提交。已成功的批次推进基线，失败则停下，剩余条目仍为待提交。多于一批时 toast「已分成 N 批提交，等待合并」。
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

改树发生在 **owner 本地**。接受改本地树，拒绝只记本机，同步才上云（§4.3）：状态在同步事务里一起落。

```
接受（applySelection）
1. 对齐检查：getLocalCloudTs(treeId) === updatedAt，否则拒绝写入
2. 同作者顺序：仅最早一笔仍 pending 的包可处理（§4.4）
3. 拍本地快照（仅内存，用于失败回滚）
4. 整包 planClosure + detectConflicts
   └─ 任一 blocked / conflict → 整包不写，提示原因
5. 按 APPLY_ORDER 应用本包全部 items（含 implied 关系删除）
6. 对结果图跑 `validateFamilyData`（§6.4）；`errors` 非空则整包不写。审合抽屉调用时传入该校验；warning 放行
6b. 破坏性收缩预检（`checkAcceptedShrink`）：写入后的图若已比云端少一截，整包不写。
    与 `useCloudSync.pushGuarded` 同一函数 `evaluateShrink` + 同一组阈值（≥5 人且 ≥30%）；
    拉不到云端计数不拦（交给 RPC 乐观锁兜底）
    └─ 理由：接受后本机图就是下一次同步的整树 payload，此刻残缺则同步必被拦，
       不如在原因更清楚的地方提前拦下
7. 写入成功 → 包 id 记入 zu_pu_accepted_subs_（不请求服务端）
   └─ 云端仍是 pending，可在画布继续改

拒绝（rejectAll）
7'. { id, note } 记入 zu_pu_rejected_subs_（不改树、不请求）；同步前可 undoReject 撤回
   └─ 云端仍是 pending，协作者那边看不到任何变化

同步（syncPending）→ 抽屉里「同步」/ 左上角「同步」
8. 刷新列表；本机清单为空且正式树无改动则直接返回
9. 本机须已对齐云端（否则先拉取 / 合并）
10. push_tree(expectedTs, p_resolving = 本机已接受的包 id, p_rejecting = 本机已拒绝的 {id, note})
11. 同一事务：写正式版 + 接受包 pending → accepted + 拒绝包 pending → rejected
    └─ 成功后只清「这次真的传上去」的 id（settleLocalResolved）
       · 自动同步 / 左上角全部同步 / 退出登录：传的是整份本机清单 → 清单清空
       · 抽屉里带显式清单的同步：只清清单里那些，其余本机决定原样保留
       · 失败（GM409 / GM426 / 22023 / 收缩拦截）：本地内容与清单都保留，重试即可
```

失败处理：

| 失败点 | 结果 |
|---|---|
| 步骤 4 / 5 / 6 | 本地不变（或回滚到快照），包保持 `pending`，清单不写 |
| 步骤 6b 收缩预检命中 | 整包不写；提示「写入后将比云端少 N 人，差异过大，已中止。请先拉取云端最新版本再处理提交」 |
| 步骤 9 未对齐 | 不推云端，本机内容与清单都保留（先合并再同步） |
| 步骤 10（`GM409` / `GM426` / `22023` / 收缩拦截取消） | **不回滚**：内容与清单都保留，重试同步即可 |

服务端没有「已接受未同步」这一态：接受 / 拒绝全程不写库，同步是一个事务（写正式版 + 结案）。所以既不会出现「提交和树状态不同步」，也不需要同步后的补记步骤。

**跨设备一致性**：未同步的包在云端永远是 `pending`，换设备登录会照常出现在待合列表，重新处理即可；不需要物化、不需要服务端清单。**本机数据丢了也不会破坏库里一致性**：最坏情况只是本机的接受 / 拒绝决定丢失，云端仍是 pending，重新审一次。

**预览不参与本流程**：§8.3.1 的预览只借用步骤 3–5 的同一套 `planClosure` / `detectConflicts` / `applyItems`，拍的是独立预览快照，不写状态、不影响任何闸门、不推进基线；预览与正式写入互斥，接受前先还原预览。

### 7.1 依赖闭包

| 接受 | 必须连带 | 不连带的后果 |
|---|---|---|
| `member_delete` | 该成员全部关系删除（包内无对应条目时进 `implied` 静默删） | GT001 关系悬空 → 整棵树推不上去 |
| `relation_add` / `relation_update` | 端点成员存在（本地已有，或同包 `member_add`） | 整包 `blocked` |
| `member_add` | 无 | — |

条目不带状态，闭包也不看状态：`planClosure` 只按在正式树中的存在性判定，因此这里的 `blocked` 只会来自「依赖成员既不在本机、也不在同包」这一种情况。

### 7.2 冲突判定

应用前逐条比对 `before` 与当前本地正式副本，不一致 → `conflict`。当前值已等于 `after` 时视为「已生效」，记 `skipped` 而非冲突。整包中任一条冲突 → 整包拒写。

`detectConflicts` 与 `applyItems` **必须同口径**（§11.4 第一条）：两边对「已应用」都给 `skipped`。否则会出现「放行到应用本身是安全的，却被前置检查整包拒绝」——这正是刷新后再接受同一包会卡死的原因。

`member_add` / `relation_add` 的目标 id 已存在时，比对 `after` 字段内容：一致 → 已应用；不一致 → id 撞车，真冲突。

`member_delete` / `relation_delete` 的目标已不存在时视为已应用，不算冲突。

`relation_add` 的端点存在性与 §7.1 同口径：正式树已有，**或**同批待应用的 `member_add` 会补齐。

### 7.3 权限收紧

- `trees` / `members` / `relationships` 的写策略统一为 `is_tree_owner(id)`；
- `trees_force_owner` 对非 owner 强制还原 `name` / `title_aliases` / `marriage_policy` / `date_calendar`（不是只拦 `title_aliases`）；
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
| 已对齐、无改动、无待合包 | `与云端一致` | — |
| 有未交改动 | `N 处待提交` | 打开提交确认框 |
| 云端已更新（无本地未交改动） | `云端已更新，需先合并` | **静默合并**：拉云端覆盖本机并替换基线，不弹向导 |
| 云端已更新（另有未交改动） | `云端已更新，需先合并` · `N 处待提交` | 打开三方合并向导；画布只读 |
| 有被拒条目 | `有变更被拒绝` | 打开「我的提交」；打开时把拒绝包 id 写入 `zu_pu_rejected_seen_{treeId}` 不再提示 |
| 已提交、等审合 | `N 条待合并` | 打开「我的提交」 |

- 未对齐时画布只读（不可增删改成员 / 关系 / 别名），提交置灰并带原因，主操作是「先合并」。
- 「已提交、等审合」不能显示成「与云端一致」：提交后本地 diff 清零，但改动未生效。计数只取 `status = pending` 包的条目数。
- editor「我的提交」按状态分段：`待合` / `已接受` / `已拒绝`（空段不渲染）。已拒绝且有原因时，包上展示该原因。
- 点击优先级：落后 → 本地待提交 → 「我的提交」。落后且无本地未交改动时不得再弹向导（§6.5）。
- 合并完成后「待提交」只统计相对**新基线**仍保留的本机改动；不得把刚合入的云端内容算进去。

**「有变更被拒绝」的计数来源**：editor 的提交列表在 `useChangeSubmit` 里查（`useChangeReview` 只装 owner 的分组列表，editor 侧 `groups` 恒空），未读数由 `unreadRejectedCount(mySubmissions, treeId)` 算，已读记录存在 `zu_pu_rejected_seen_{treeId}`。状态条打开「我的提交」时调用 `acknowledgeRejectedFresh()`：**先按最新云端结果刷新一次，再把拒绝包 id 标记为已读**。多这一步是必需的——打开抽屉那一刻可能还没跑过轮询、或用户刚提交完包才变 `rejected`，拿旧快照去标记等于什么都没记，提示会在下一轮 20 秒轮询后原样回来。标记时若没有真实的拒绝 id 则直接跳过写盘，不留下空的已读记录键。

**owner**

`N 条待合并` / `N 条已合并，M 条待合并`（部分写入本地）/ `N 条已合并，待同步`（全部写入）。无待合且无本机待同步时整条不渲染（内部兜底的 `与云端一致` 实际看不到，见 T32）。

- 计数由 `reviewProgress`（`src/services/changeReviewOrder.js`）算：入参是服务端列表（只有 `pending`）+ 本机两份清单（`acceptedIds` / `rejectedEntries`）。
- `pending` 且在本机接受清单里 → 计入「已合并」；在本机拒绝清单里 → 计入「已拒绝」；否则计入「待合并」。
- 本机清单为空则不渲染「待同步」；不看 `resolved_at`。
- 无待合且本机清单为空时整条不渲染。

**查询失败**：显示 `状态查询失败，点击重试`，整条可点重查。

**尚未上云**：登录后新建的 owner 树先落在本机，首次编辑防抖或登录补传之前云端还没有这棵树。此时 `tree-changes` `list` 返回 `TREE_NOT_FOUND` 不算查询失败，按没有待合包处理；owner 无待合则状态条不渲染。判定须同时满足：当前角色是 owner（缺省 owner），且本机还没有该树的云端时间戳。本机已有云端时间戳却收到 `TREE_NOT_FOUND` 仍是失败。`getCloudUpdatedAt` 在树不存在和查询出错时都返回 null，不得用它判断树是否已上云。editor 收到 `TREE_NOT_FOUND` 仍是失败。未登录时状态条不查云端列表。本机 owner 树首次 `push_tree` 成功后须再查一次状态条。

### 8.3 审合抽屉

**入口**：顶栏状态条。邀请协作弹窗不含审合入口。

按角色分流（`list` 两种响应形状都必须认）：

| 角色 | 响应 | 面板 |
|---|---|---|
| owner | `{ groups }` | 接受 / 拒绝 / 同步 |
| editor | `{ submissions }` | 只读「我的提交」，无操作条 |

**列表**

```
接受和拒绝都只改本机；点「同步」才一起写入云端
同作者按时间依次处理

alice@example.com  ·  2 次提交
  ┌ 2026-12-14 09:12 · 13 条 · 待合 ─────┐   ← 可操作
  │ 新增 3 人 · 修改 5 人 · 删除 1 人 · 关系 4 条 │
  │ 共 13 条  [预览]  [接受]  [拒绝]      │
  └───────────────────────────────────────┘
  ┌ 2026-12-15 16:40 · 4 条 · 待合 ───────┐   ← 锁定
  │ 需先合并该协作者更早的提交             │
  └───────────────────────────────────────┘
```

- 无 drawer footer；说明与「同步」都在顶部。
- 组头：作者显示名（`tree-changes` 取账号邮箱，无邮箱回退昵称，再回退「协作者」）+ 提交次数；已离开的作者标 `已离开`。
- 包行先展示绝对提交时间，再跟条数、状态胶囊。
- 同作者仅最早一笔仍开放的包可操作；更晚的整卡降透明度并说明锁定原因。
- 本包已在本机处理、尚未同步：顶部同步条 + 包上显示 `已合并 · 待同步` / `已拒绝 · 待同步`；该包不再算「开放」，同作者更晚的 pending 包随即解锁可操作。
- 「同步」**不会**因仍有未处理开放包而置灰（§4.5）。

**条目**

- `[色条] 一句摘要`。仅 `member_add` / `member_update` 可点开字段明细。
- 字段明细只列有变化的字段；新增跳过空字段。公历 / 农历日期相邻排列；标签固定宽度不换行。
- 冲突在整包层面判定：`planClosure` / `detectConflicts` 任一命中就整包不写并提示，条目行不单独标「正式版已改动」。`detectConflicts` 确实会返回逐条 reason（如 `正式版已改动`），但抽屉只渲染整包级提示「本包在正式版中已有改动冲突，请先同步或整包拒绝」，逐条 reason 当前不进 UI（原 `.crd-conflict` / `.is-conflict` 样式已删除，勿再引用）。
- 含删除成员的可操作包提示 `接受整包时将一并删除 N 条关系`。
- 无勾选框。操作条：`共 N 条` + `预览` / `接受` / `拒绝`（锁定的包只显示锁定说明）。
- 已拒绝且 `resolveNote` 非空：包头的条数行下方展示「拒绝原因：…」（不在条目下方）。owner 刚拒绝、包仍可见时同样展示。

**危险确认**

```
将把本次提交全部 13 条变更写入本地
其中删除成员 1 人、4 条关系。
[取消]        [写入本地]
```

拒绝确认同理（整包；拒绝原因可选，对方可见）。

**未同步提示**

接受 / 拒绝都只改本机，必须再同步才生效：抽屉顶部显示 `N 条已合并 · M 条已拒绝，尚未同步到云端` + `同步` + `放弃本机改动`。同步**不因**仍有未处理开放包而禁用。

同一行下方补一句 `如需调整，可直接在画布上修改后一起同步`。接受后内容就是本机正式图的一部分；写错了直接在画布改，随这次同步上云。不做「撤回写入 / 撤销接受」；拒绝可在同步前用「撤回拒绝」退回待合；想整批丢弃则用「放弃本机改动」，把树退回云端版本并清空本机清单。

同步成功即完成：内容与状态在同一事务里上云，本机两份清单里**这次传上去的 id** 随之清空，不会再出现「已发布 / 待发布」的推导。

#### 8.3.1 提交包预览

owner 在接受前可把整包变更**临时**映到画布，用非正式样式区分正式数据；可一键取消。

**定位**：预览只是「看一眼会变成什么样」，**不等于接受**。不改云端、不写提交状态、不推进基线、不产生历史记录。

**入口**：仅 owner 审合抽屉，可操作开放包的操作条：`预览` / `接受` / `拒绝`。预览中该包按钮改为 `取消预览`，抽屉顶显示 `预览中 · 未写入正式流程`。editor「我的提交」不提供预览。

**可预览条件**（与接受同口径）：

1. owner，且该包 `canAct`（同作者最早一笔开放包，§4.4）；
2. 本地已对齐云端（同 §7 步骤 1）；
3. 当前没有本机已处理待同步的内容——预览与正式写入的快照严格互斥；
4. `planClosure` 无 blocked、`detectConflicts` 无冲突；不过就不进预览，提示与接受失败同口径。

**进入预览**：拍独立预览快照 → `planClosure`（整包开放条目）→ `detectConflicts` → `buildPreviewGraph`（与 `applyItems` 同源，唯一差别是删除只留幽灵占位、不真移除，含 `implied`）→ 写入本地树仅作展示；给受影响成员 / 关系打预览标记。`pauseHistory`，结束 `resumeHistory`；不写提交状态、不置「待提交」脏语义、不触发同步。画布只读。

**状态唯一真相**：`changeReviewStore.previewTreeId` / `previewSubmissionId` / `previewMarks` / `previewSnapshot`。**先写 store 再改树**——`useCloudSync` 的 watcher 靠它判定预览态，顺序反了这一轮改动会被当成用户编辑落盘并排队推云。「哪棵树在预览」不再另存模块级变量，避免两处各记一份、某条路径漏掉一边。

**退出预览**：还原预览快照 → 记一次性「跳过一次同步」标记 → 清 store 状态，三件事成套收在 `exitPreview()`（`src/services/previewSyncSuppression.js`），`useChangePreview.stop`、切树、`Home` 卸载都走它。触发点：点 `取消预览`、切换激活树、点 `接受` / `拒绝`（先还原再走原流程）、开始 `同步`、离开编辑页。同时最多一个预览包。

还原那一次不能标 `programmaticLoad`：watcher 会在「程序性装载」分支提前返回，抑制标记没人消费，反而把**下一次真实编辑**吞掉（静默不同步）。抑制标记在 watcher 里**排在最前**消费（先于「程序性装载」分支与 `previewFor()` 判定），这样无论还原那一轮走哪条分支都不会漏下标记，且一次即失效。

**预览跨抽屉存活**：预览是画布状态，不是抽屉状态。关掉审合抽屉预览继续留在画布上，状态条显示 `预览中 · 未写入正式流程`（虚线勾边），点状态条重新打开抽屉即可 `取消预览`。只有上面的触发点会真正结束预览。

**视觉语义**（正式节点 / 边保持实线，仅受影响对象用非正式样式）：

| 变更 | 画布表现 |
|---|---|
| `member_add` | 新节点虚线框 + 半透明，角标 `预览` |
| `member_update` | 节点虚线框 / 角标，内容显示 `after` |
| `member_delete` | 幽灵节点（占位保留 + 删除态：斜纹 + 名字删除线 + 角标 `将删除`），不直接消失 |
| `relation_add` / `relation_update` | 边虚线 `stroke-dasharray`，按 `after` 路由，端点圆点同步换预览色 |
| `relation_delete` / `implied` 连带删边 | 幽灵虚线边（删除态 + 更低不透明度），不直接抹掉 |
| `alias_update` | 画布无对应对象时不画，条目高亮即可 |

预览色取 `--gm-preview*`（新增 / 改 / 删三档），不抢正式态的「新增绿 / 删除红」语义。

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
| 新增 | 绿 | 条目左侧色条 |
| 修改 | 墨青 | 条目色条、明细里 `→` 前后值 |
| 删除 | 红 | 条目色条、危险按钮 |
| 冲突 / 需处理 | 橙 | 合并向导的「需处理」徽标、顶部警示、拒绝原因、闭包提示 |
| 待合 | 墨青 | 状态胶囊 |
| 已接受 / 已拒绝 | 绿 / 灰 | 状态胶囊 |

红色只用于删除与不可恢复操作。行内没有 `+` / `−` 前缀，数量摘要用文字（`新增 3 人 · 修改 5 人`）。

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
| 接受后未同步（全部） | N 条已合并，待同步 |
| 接受后未同步（部分） | N 条已合并，M 条待合并 |
| 本机已拒绝未同步 | M 条已拒绝，待同步 |
| 接受写入本地 | 已写入 N 条 |
| 本机拒绝 | 已在本机拒绝整包，同步后提交者会看到「已拒绝」 |
| 同步成功 | 已同步到云端：N 条已合并、M 条已拒绝 |
| 本机未对齐禁止同步 | 本机尚未对齐云端，请先同步后再操作 |
| 接受 / 预览冲突 | 本包在正式版中已有改动冲突，请先同步或整包拒绝 |
| 同作者顺序锁定 | 需先合并该协作者更早的提交 |
| 状态条查询失败 | 状态查询失败，点击重试 |
| 顶栏同步 / 切树 / 拉取时有未交改动 | 有未交改动，请点顶部状态条先合并 |
| 进入预览 | 预览中，变更处使用虚线显示 |
| 取消预览 | 已取消预览 |
| 整包拒绝成功 | 已在本机拒绝整包，同步后提交者会看到「已拒绝」 |
| 撤回拒绝 | 已撤回拒绝，该提交回到待合并 |
| 同步被取消（收缩确认） | 同步未完成，改动仍在本地，可重试 |
| editor 抽屉顶 | 提交后由拥有者合并，通过后才会进入正式版 |
| owner 抽屉顶 | 接受和拒绝都只改本机；点「同步」才一起写入云端 |
| 预览中 | 预览中 · 未写入正式流程 |
| 无法预览（已有本机待同步） | 需先同步本机已处理的变更，再预览其它提交 |
| 无法预览（正在预览别的包） | 正在预览其它提交，先取消预览 |
| 拉不到云端版本号 | 读取不到云端版本，请先同步 |
| 接受时本机落后 | 本地版本落后，请先拉取云端最新版本 |
| 接受后校验不过 | 数据校验未通过：…（整包不写、不落本机清单） |
| 接受前破坏性收缩预检 | 写入后将比云端少 N 人，差异过大，已中止。请先拉取云端最新版本再处理提交（与同步拦截同口径，提前到写入这一步） |
| 包已被处理 / 找不到 | 该提交已处理，请刷新查看 · 找不到该提交，请刷新后重试 |
| 全部同步时有本机待同步 | 有尚未同步的提交（继续同步 / 取消，去抽屉单独同步） |
| 退出登录时有本机待同步 | 同步并退出 / 放弃本机改动 / 取消 |
| 树含 error 无法邀请 | 面板显示「有 N 个错误」，「生成邀请链接」禁用；点「查看详情」列出问题 |

---

## 9. 边界

- **作者被移除 / 离开**：pending 包保留供 owner 审；作者无法再提交；本地副本按规则清理（含已提交基线）。作者已离开不影响 owner 同步（§4.5 无闸门），这些包可以继续接受 / 拒绝，也可以暂时留着。
- **树被删**：`ON DELETE CASCADE` 自动清理两表。本机同时清掉该树的内容、历史、云端时间戳、内容指纹、脏标记、已提交基线、已读拒绝记录和两份本机审合清单。
- **owner 如何知道有新提交**：登录同步、进入 `/app`、打开审合抽屉 / 状态条刷新时各拉一次。编辑页停留期间状态条每 20 秒再拉一次；页面隐藏时暂停，回到前台立刻补拉。
- **新建树尚未上云**：owner 对本机还没有云端时间戳的树查询 `list` 时，`TREE_NOT_FOUND` 按空列表处理，不得显示「状态查询失败」。首次推上云后状态条再拉一次。
- **同作者两包先后接受**：必须先结案更早的包；若中间正式版已变，更晚包会因 `before` 不匹配整包拒写，可整包拒绝后让作者基于新版重提。
- **editor 落后且无未交改动**：直接拉云端对齐，不经三方向导（§6.5）。顶栏同步、切树询问走同一路径。
- **editor 落后时已有未交改动**：只读后唯一出路是合并向导；对齐前不能继续堆本地改动。向导完成后必须 `adoptCloudAsBase`，否则云端合入内容会被误判为待提交。顶栏同步 / 切树不得覆盖这些未交改动。
- **owner 有本机已处理未同步的提交**：不拦同步。左上角「同步」与退出登录都会先弹框说明现状（§4.6），用户可以一起同步、去某棵树的抽屉单独同步，或放弃本机决定。
- **owner 对齐 `updated_at`**：登录、切树、手动同步判断「云端是否更新」时按微秒精度比较；不得经 `new Date()` 截到毫秒。同一毫秒内云端再推进时仍须弹出冲突。协作者侧已按字符串比较（§1.1 B）。
- **关页未推送的 owner 改动**：`pagehide` 只落本地。本机一旦有尚未推上云的编辑，须记下 `zu_pu_cloud_dirty_{treeId}`；下次登录即使 `updated_at` 已对齐，也要按该标记补传（会连带本机已处理的包一起结案）。拉取或推送成功后清掉脏标记。
- **拉取正式版**：`members` 或 `relationships` 查询失败必须抛错，不得当成空树覆盖本机。
- **预览是临时态**：仅 owner、单包、内存；切树 / 刷新 / 离开编辑页即失效并还原，关抽屉不失效（预览是画布状态，靠状态条入口回来取消）。预览不改云端、不记账、不推进基线，不得与「已在本机处理、待同步」并存。
- **本地数据丢失**：不影响库里一致性。已接受 / 已拒绝的决定只在本机，丢了就退回 `pending`，下次登录照常出现在抽屉里，重新处理即可。

---

## 10. 已知限制

本节只记录**当前仍然存在、且有意接受**的限制。已修复的问题不写在这里——修完就把「现在是怎么工作的」写进对应章节（§8.2 状态条、§8.3.1 预览、§11.5 回归表）。其它刻意的能力边界见 §9「边界」与 §12「明确不做」。

下面三条都不是待修 bug，是权衡后的取舍：

- §10.1 / §10.2 要修，就得让服务端读整棵树做校验（把规则复制成两份，还挡住「先邀请再补数据」的合理用法），或让每次树变更都去失效一批已发链接（收益低于误伤面）。
- §10.3 要修，就得另建一条只读渲染路径，与接受的写入路径分叉。

记在这里是为了审计时不再重复「发现」、也不再按缺陷排期。

### 10.1 邀请前的校验只在前端

`invite-tree` 的 `create` 只判「调用者是 owner」，不读 members / relationships。绕过 UI 直接调 Edge Function 仍可在树含 error 时建出邀请链接。邀请默认 5 天有效。

**为何接受**：真正的防护在写入侧——协作者提交要过 §6.4 校验，owner 审合时还会再复核一次，含 error 的包进不了正式版。邀请链接只决定「能不能进来一起改」，进来也改不坏正式树。

### 10.2 已发出的邀请链接不随树状态失效

链接有效性只看 `expires_at` / `revoked_at`。树在之后出现 error、或正式版被改坏，都不会使已发出的链接失效。

**为何接受**：把失效时机与「树状态」绑定会引入一批隐性状态（error 恢复后要不要复活？曾被标记过的链接算不算脏？），而实际风险已由 §10.1 的写入侧校验兜住。真要收回，走 `revoked_at` 主动撤销是明确动作。

### 10.3 预览会真的改动内存树

预览不是「只高亮」的展示层，而是把整包变更**真的写进 `treeStore`** 再打标记。因此预览会让画布重排，取消预览靠还原快照回到原样，大树上会有可感知的布局跳动；预览期间画布只读，且不能同时预览两个包。

**为何接受**：与接受的写入路径同源（共用 `planClosure` / `detectConflicts` / `applyItems`），才能保证「能预览就能接受」的口径一致。另做一套只读高亮图层等于第二条渲染路径，两边一旦分叉就会出现「预览看着没问题、接受却失败」。要优化应做增量布局，而不是另建图层（§12）。



---

## 11. 接受 / 拒绝 / 同步 / 可见性

状态表见 §5。本节是实现必须守住的规则。

### 11.1 没有「已发布」这个推导

`accepted` 只在同步事务里写入，所以 `accepted ⟺ 已上云`。不再有：

- `resolved_at < trees.updated_at` 的已发布判定；
- `resolved_at > updated_at` 的待发布判定；
- 接受时写 `resolved_at` 这一步。

「已处理、等同步」纯粹是本机事实：接受把包内容写进本地树并把包 id 记在 `zu_pu_accepted_subs_{treeId}`，拒绝只把 `{ id, note }` 记在 `zu_pu_rejected_subs_{treeId}`（`src/services/localReviewDecisions.js`）。本机清单是唯一来源：退出登录默认随同步一起上云，选「放弃本机改动」才丢弃；两种情况云端都不会留下「已结案但内容没上云」的包。

### 11.2 owner 列表可见性

`tree-changes` `list`（owner）：

```ts
query = query.eq('status', 'pending')
```

- owner 的「待合」列表就是 `pending`，没有时间过滤。
- `accepted` / `rejected` 已结案，不进列表；不需要 `resolved_at` 参与可见性。
- 前端 `listAllChanges` 同样只留 `pending`，`updatedAt` 不再参与过滤。

### 11.3 同步：没有闸门，只有结案清单

见 §4.5。客户端 `syncPending` 把本机两份清单作为 `p_resolving` / `p_rejecting` 传给 `push_tree`；服务端在同一事务里把这些包 `pending → accepted` / `pending → rejected`。清单之外仍在 `pending` 的包不影响本次同步。

### 11.4 跨设备

不需要物化。未同步的包在云端一直是 `pending`，任何设备登录都会把它们列进待合；owner 在该设备重新处理即可。代价只是重复审一次，换来的是没有「本地有、云端没有」的中间态。

### 11.5 回归要点

| 断言 | 位置 |
|---|---|
| 接受 / 拒绝都不写库；只落本地 + 两份清单 | `tests/services/localReviewDecisions.test.js`、`tests/composables/useChangeReview.test.js` |
| 同步必带两份清单作为 `p_resolving` / `p_rejecting` | 同上 |
| `push_tree` 事务内结案；清单失效 → `GM426` 全回滚 | `supabase/migrations/20261204000001_init_schema.sql`（SQL 层） |
| 同步失败保留本地内容与清单 | `tests/composables/useChangeReview.test.js` |
| 同步成功只清「实际传上去」的本机决定 | `tests/services/localReviewDecisions.test.js` |
| 同步不因还有别的 pending 包被拦 | `tests/services/syncService.test.js` |
| 放弃本机改动 → 树回云端版本、清单清空 | 同上 |
| 画布装的不是目标树 → 拒绝接受 / 同步（防串树） | `tests/composables/useChangeReview.test.js` |
| 画布装的不是目标树 → 落盘也跳过（不许把 A 树写成 B 树） | `useCloudSync.saveLocalNow` / `saveLoadedTree`（`loadedTreeId` 判据） |
| 放弃本机改动先拉云端；拉取失败树与清单都不动 | `tests/composables/useChangeReview.test.js` |
| 删树同时清两份本机审合清单 | `tests/stores/treeListStore.deleteTree.test.js` |
| 整树被云端覆盖 → 两份清单一起作废（保持 accepted ⟺ 已上云） | `tests/composables/useCloudSync.ownerAlign.test.js`、`tests/composables/useChangeReview.test.js` |
| 静默合并（`pullCleanCloud`）覆盖本机 → 清清单 | `tests/composables/useChangeSubmit.test.js` |
| 历史快照恢复 → 清清单 + 通知抽屉重读 | `tests/components/historyRestoreDecisions.test.js` |
| 备份文件「覆盖本地」导入 → 清清单 + 标脏 + 画布重载 + 广播 | `tests/composables/useTreeActions.test.js` |
| 清盘与广播绑成一个动作：`dropLocalDecisions` 清两份清单并让 `localDecisionsSeq` 前进；无 treeId 不广播 | `tests/stores/changeReviewStore.test.js` |
| 接受 / 拒绝 / 撤回 / 放弃 / 同步后广播，状态条实例无需轮询即更新 | `tests/composables/useChangeReview.test.js` |
| 组合式函数 return 的键覆盖调用方解构（防 `undefined.value` 崩渲染） | `tests/components/composableContract.test.js` |
| 接受前的破坏性收缩预检（与推送拦截同口径） | `tests/composables/useChangeReview.test.js` |
| 协作树归属取 `trees.user_id`，不得被当成草稿 | `tests/composables/useCloudSync.loginSync.test.js` |
| 左上角「去抽屉单独同步」会先切到那棵树 | `tests/composables/useCloudSync.manualSyncLocalResolved.test.js` |
| 已应用条目重放 → skipped，不报冲突 | `tests/services/changeApply.test.js` |
| 合并后换基线 / 无本地改动静默合并 | `tests/composables/useChangeSubmit.test.js` |
| 列表只取 `pending` | `tests/services/changeList.test.js` |
| 打开「我的提交」后已读拒绝不再提示（editor 用 `mySubmissions`，不是 owner 的 groups；标记前先按云端刷新一次；空列表不写盘） | `tests/services/rejectedSeen.test.js`、`tests/composables/useChangeSubmit.test.js` |
| 超过 500 条分成多包并推进基线 | `tests/services/changeSubmit.test.js`、`tests/composables/useChangeSubmit.test.js` |
| 接受后姓名为空 → 校验拦住 | `tests/composables/useChangeReview.test.js` |
| 删树清掉指纹、脏标记、已读拒绝、本机清单 | `tests/stores/treeListStore.deleteTree.test.js` |
| 状态条 20 秒轮询；隐藏时暂停 | `tests/utils/statusPoll.test.js` |
| owner 对齐按微秒比较 | `tests/utils/cloudTimestamp.test.js`、`tests/composables/useCloudSync.ownerAlign.test.js` |
| 关页脏标记与登录补传 | `tests/services/cloudDirty.test.js`、`tests/composables/useCloudSync.pagehideDirty.test.js` |
| 预览抑制同步标记一次即失效；随后真实编辑照常同步 | `tests/composables/useCloudSync.pagehideDirty.test.js` |
| 预览态唯一真相在 store；exitPreview 还原 + 记抑制 + 清状态成套 | `tests/composables/useChangePreview.test.js` |
| 本地立即落盘、云同步 800ms 防抖、卸载收口 | `tests/composables/useCloudSync.saveSchedule.test.js` |
| editor 拉取须换基线；有未交改动不得覆盖 | `tests/composables/useCloudSync.editorPull.test.js` |
| 收缩确认按待推送 payload 计数 | `tests/composables/useCloudSync.shrinkPayload.test.js` |
| `pullTree` 成员 / 关系查询失败必须抛错 | `tests/services/syncService.test.js` |
| owner 本机未上云树 `TREE_NOT_FOUND` 不当查询失败 | `tests/composables/useChangeSubmit.test.js`、`tests/composables/useChangeReview.test.js` |

---

## 12. 明确不做

- 字段级自动三方合并 / CRDT / OT
- Realtime 同屏编辑
- 邮件 / 推送催 owner 审合
- 协作者互相看对方的待合包
- 变更包直接在服务端改正式表
- 变更包的归档 / 回放
- owner 勾选单条接受 / 拒绝
- 作者撤回已提交的包
- 接受后的「撤回写入 / 撤销接受」
- 服务端校验树内业务规则
- 在仍有开放提交时禁止同步（闸门已移除，§4.5）
- 协作者在云端未对齐时继续编辑
- 提交包预览的持久化 / 多人同时预览 / 预览时编辑
- 预览的「只高亮不改布局」模式（MVP 直接临时应用整图）

---

## 13. 验收

### 13.0 自动化（脚本）

`scripts/e2e-collab.mjs` 用两个真实账号直调 Supabase 与 Edge Function，覆盖权限、基线、响应形状、同作者 `ORDER_LOCKED`、接受 / 拒绝不写库、无闸门（还有 `pending` 时 `push_tree` 照常成功）、`push_tree` 事务内结案（`p_resolving` → `accepted`、`p_rejecting` → `rejected`）、清单失效 `GM426` 全回滚、`list` 只返回 `pending`、乐观锁、结构校验。owner 带 `cursor` 的后续页可见性不在该脚本默认 `list` 路径里，改 `tree-changes` `list` 后须另用 `limit` + `cursor` 核对。改协作写路径后先跑脚本，再做人机交互验收。

协作相关 Vitest 覆盖 diff / 闭包 / 冲突 / 预览门槛 / 状态机 / 本机两份审合清单 / 翻页 / 分批提交 / 已读拒绝 / 同步事务 / 接受校验 / 微秒对齐 / 关页脏标记；预览在「同作者锁定包」「已有本机待同步」时不得进入。

### 13.1 交互测试准备

| 项 | 要求 |
|---|---|
| 账号 | 至少 2 个：A = owner，B = editor；建议第 3 个 C 测多作者互不排队 |
| 浏览器 | 两个独立会话（无痕 / 另一浏览器 / 另一配置），分别登录 A、B |
| 树 | A 新建一棵干净树（姓名齐全、无 error），经正常同步上云后再邀请 B |
| 邀请 | A 打开协作弹窗，默认在「邀请协作」tab → 生成邀请链接 → B 接受；B 列表出现协作徽章 |
| 对齐确认 | B 进入该树后状态条为 `与云端一致`，画布可编辑 |
| 观察点 | 顶部状态条、审合抽屉、画布节点/边样式、toast 与面板文案（§8.6） |

下列用例按角色标 **A** / **B**；「期望」不满足即记为失败。每条用例尽量在干净队列上开始（无开放包、无预览中、本机无待同步的处理）。

---

### 13.2 邀请与入口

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

### 13.3 Editor：编辑、提交、我的提交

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
4. **期望**：打开只读「我的提交」；该包在「待合」段，有绝对时间与条数。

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
3. **期望**：本地图同时出现新成员与关系，无悬空；可再「同步」上云（见 T14）。

#### T9 拒绝后可在「我的提交」看到

1. **B** 提交一包。
2. **A** 整包拒绝，填写可选原因。
3. **B** 打开「我的提交」。
4. **期望**：包在「已拒绝」段；能看到拒绝原因；打开前状态条可出现「有变更被拒绝」，打开后这句立刻消失，且之后的轮询不再重新出现。
5. **B** 在新基线（必要时先合并）上重新编辑再提交。
6. **期望**：产生**新包**，旧拒绝包不复活。

---

### 13.4 Owner：审合顺序、接受、拒绝、同步

#### T10 列表按作者分组、组内正序

1. **B** 先后提交两包（中间可小改再交）。
2. **A** 从状态条打开审合抽屉。
3. **期望**：组头为 B 的完整邮箱 +「2 次提交」；更早包在上且可操作；更晚包降透明度，操作条为「需先合并该协作者更早的提交」，无预览 / 接受 / 拒绝按钮；无 footer。此时本机清单为空，顶部同步条不出现。

#### T11 同作者只能先结案更早包

1. 在 T10 状态下，对更晚包尝试接受 / 拒绝（若 UI 置灰则跳过点击，记 UI 正确）。
2. **期望**：不可操作；若绕过 UI 直调 `resolveAll`，服务端 `ORDER_LOCKED`。
3. 先接受或拒绝更早包后，更晚包解锁可操作。

#### T12 多作者互不排队（可选，需账号 C）

1. **B**、**C** 各提交一包。
2. **A** 抽屉中两组并列。
3. **期望**：可先处理 C 的包而不必先处理 B 的（不同作者互不锁定）。

#### T13 接受写入本地、未同步

1. 队列仅一笔 pending；**A** 点「接受」→ 危险确认列出删除人数 / 关系数（若有）→「写入本地」。
2. **期望**：画布立即含该包变更；胶囊为 `已合并 · 待同步`，操作条为「已写入本地，待同步」；顶部出现「N 条已合并，尚未同步到云端」+「同步」+「放弃本机改动」；状态条为 `N 条已合并，待同步`；toast「已写入 N 条」，不声称已上云。
3. **B** 刷新或重进树。
4. **期望**：**B 仍看不到**这些变更（尚未同步）；其「我的提交」里该包仍是 `待合并`（云端未结案）。

#### T13b 拒绝只记本机、可撤回

1. **A** 整包拒绝（填原因或不填）。
2. **期望**：树内容不变；胶囊 `已拒绝 · 待同步`，操作条显示「已在本机拒绝，待同步」+「撤回拒绝」；云端的包仍是 `pending`（**B** 那边无变化）。
3. 点「撤回拒绝」。
4. **期望**：该包回到可操作状态（`待合`），本机拒绝清单里已无它。

#### T14 仍有待合包也能同步（无闸门）

1. **A** 接受至少一包，故意保留至少一笔别的 pending。
2. **期望**：顶部「同步」可点（不置灰、无「请先处理完所有提交」）。
3. 点「同步」（或左上角「同步」）。
4. **期望**：toast 说明已同步；本机两份清单清空；被接受的包在云端是 `accepted`（不再出现在待合列表）；**未处理的那笔仍在待合列表**，**B** 下次刷新仍能看到它。
5. **A** 退出登录再登录。
6. **期望**：那笔未处理的包照常出现在审合抽屉里。

#### T14b 全部同步（左上角）与「先去抽屉单独同步」

1. **A** 在两棵自己的族谱里各留下「已接受未同步」的内容。
2. 点左上角「同步」。
3. **期望**：先弹框列出这两棵树与条数；「继续同步」把它们一起写入云端；点「取消」则什么都不做（本机清单仍在）。
4. 取消后，打开其中一棵树的审合抽屉，点抽屉里的「同步」。
5. **期望**：只同步这一棵；另一棵本机清单保持不变。

#### T14c 退出登录时的选择

1. **A** 留下「已接受 / 已拒绝未同步」的内容后点退出登录。
2. **期望**：弹框说明哪些族谱还有未同步的处理；三个出口：「同步并退出」/「放弃本机改动」/「取消」。
3. 选「放弃本机改动」。
4. **期望**：族谱内容按本机现状同步到云端，但接受 / 拒绝的决定不上云（云端仍是 `pending`）；下次登录这些包重新出现在待合列表。

#### T15 接受后可在画布再改再一起同步

1. **A** 接受一包（未同步）。
2. 直接在画布改一处（如姓名）。
3. 点「同步」。
4. **期望**：云端同时含「接受内容 + 画布追加修改」；无「撤回接受」入口。

#### T16 同包删除成员连带关系提示

1. **B** 提交「删除某已有成员」（该成员在正式树有关系）。
2. **A** 打开该可操作包。
3. **期望**：提示「接受整包时将一并删除 N 条关系」；确认框数量正确；接受后本地无悬空关系。

---

### 13.5 Editor：同步后合并（静默 vs 三方）

#### T17 无本地改动 → 静默合并

1. **B** 保持对齐、无未交改动、无待提交。
2. **A** 完成「接受 + 同步」。
3. **B** 状态条变为 `云端已更新，需先合并`。
4. **期望**：画布只读；提交入口置灰并带「请先合并」类原因。
5. 点状态条。
6. **期望**：**不弹**三方向导；直接拉云端覆盖；结束后 `与云端一致`；**不得**把刚合入内容算成「N 处待提交」。

#### T18 有本地未交改动 → 三方向导

1. **B** 在对齐状态下先改几处但**不提交**（状态条 `N 处待提交`）。
2. **A** 另路推进正式版（另一 editor 提交并被 A 接受同步，或 A 自己直接改树后同步——后者不需要队列为空）。
3. **B** 状态条：`云端已更新，需先合并` · `N 处待提交`；画布只读。
4. 点状态条打开合并向导，按项保留 / 放弃后完成。
5. **期望**：完成后基线已换云端；仅「保留的本机项」仍为待提交；刚合入的云端内容不进待提交；可再提交保留项。

#### T19 落后时不可继续堆编辑

1. 在 T17/T18 的「需先合并」状态下尝试增删成员。
2. **期望**：画布只读，无法堆新 diff；唯一出路是先合并。

---

### 13.6 冲突与依赖

#### T20 接受前冲突

1. **B** 提交「改成员 X 姓名为甲」。
2. **A** 在未处理该包前，只在本机把 X 改成乙（此时包仍 pending，同步会推进正式版），使包的 `before` 与当前本地正式副本不一致。
3. **A** 对该包点接受（或预览）。
4. **期望**：整包拒写 / 无法预览；toast「本包在正式版中已有改动冲突，请先同步或整包拒绝」；包仍 `pending`。当前条目列表不单独标「正式版已改动」。
5. **A** 可整包拒绝（随后同步结案）；**B** 随后基于新版重提。

#### T21 已生效跳过（幂等）

1. **A** 接受并同步含某 `member_update` 的包后，在测试环境重复推送同一份图。
2. **期望**：不报冲突（`skipped`）；图不被破坏。单元覆盖见 `tests/services/changeApply.test.js`。

---

### 13.7 提交包预览（仅 Owner）

#### T22 可操作包预览进出

1. 队列有一笔可操作 pending；**A** 对齐云端、本机无待同步的处理。
2. 点「预览」。
3. **期望**：画布出现非正式样式——新增虚线半透明、修改虚线/角标、删除幽灵节点、关系虚线边；按钮改「取消预览」；抽屉顶 `预览中 · 未写入正式流程`；画布只读；**不**改提交状态、**不**进本机清单。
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

#### T24b 预览态不落盘、不推云

1. **A** 对齐云端后，对本机树做一次可感知的编辑并等同步完成（确保落盘、上云都已收口）。
2. 对某个可操作 pending 包点「预览」。
3. **期望**：`zu_pu_tree_{treeId}` 的内容**不变**（预览不落盘）；云端版本号**不变**（预览不推云）；状态条显示 `预览中 · 未写入正式流程`。
4. 点「取消预览」。
5. **期望**：还原这一次也不落盘、不推云——本地文件仍是第 1 步的内容，云端 `updated_at` 未前进。
6. 随后做一次真实编辑。
7. **期望**：这次编辑**照常**落盘并推云。若这一步不同步，说明「跳过本次同步」的标记没被消费、残留到了下一次编辑（回归断言见 §11.5）。

#### T25 不可预览的情况

| 条件 | 操作 | 期望 |
|---|---|---|
| 同作者更晚的锁定包 | 查看该包操作条 | 无预览按钮；文案为「需先合并该协作者更早的提交」 |
| 包内冲突 / blocked | 点预览 | 不可预览；toast 与接受失败同口径 |
| 已有「本机已处理待同步」 | 看另一可操作 pending 的预览按钮 | 按钮禁用；悬停原因「需先同步本机已处理的变更，再预览其它提交」 |
| **B** 的「我的提交」 | 查看操作条 | 无预览按钮 |

#### T26 预览中点接受

1. 对同一可操作包先预览，再点「接受」并确认写入。
2. **期望**：先还原预览，再走正式 `applySelection`；本地正式图含变更；该包进入本机清单（待同步）；结果与「未预览直接接受」一致；不得把预览图当作正式 `before` 导致误冲突。

---

### 13.8 跨设备与权限收紧

#### T27 跨设备：未同步的包仍是待合

1. **A** 在设备 1 接受一包（未点同步，本机清单里有它）。
2. **A** 用同账号在设备 2 登录并打开同一树（已对齐云端）。
3. **期望**：设备 2 的云端仍是 `pending`，该包出现在待合列表，不自动写本地、不自动 push；在设备 1 完成同步后，设备 2 拉到新正式版即可，不需物化。

#### T28 Editor 不能 push 正式树

1. **B** 本地任意编辑后等待防抖或点同步。
2. **期望**：不写入云端正式表；改动只留本地 / 经提交包路径；直调 `push_tree` 应 `42501`（脚本已覆盖时可只抽查 UI 不误推）。

#### T29 作者被移除后未处理的包仍留在待合

1. **B** 留下至少一笔 pending。
2. **A** 移除协作或 **B** 离开。
3. **期望**：pending 仍在 **A** 审合列表（作者可标「已离开」）；**A** 可以照常同步正式树（不因这笔 pending 被拦），未处理的包继续留在待合；**B** 无法再提交。

---

### 13.9 状态条组合与失败态

#### T30 Editor 多状态并列

同步早已没有闸门（§4.5），因此 **B** 自己的 pending 还在时，**A** 也可能已经推进过正式版，状态条能同时出现「需先合并」与「N 条待合并」。按可构造组合测：

1. **B** 提交一包后继续改本地、先不交第二包。
2. **期望**：状态条为 `N 条待合并` · `M 处待提交`；点击先打开提交确认框。
3. 另测 T18：落后且有未交改动。
4. **期望**：`云端已更新，需先合并` · `N 处待提交`；点击先打开合并向导。处理完落后后，若仍有待提交，再点才进入提交；无待提交时才打开「我的提交」（§8.2）。

#### T31 查询失败可重试

1. 临时断网或拦 `tree-changes` `list` 后刷新状态条。
2. **期望**：`状态查询失败，点击重试`；整条可点重查；恢复网络后文案回到真实状态。
3. 本机已有云端时间戳的树被删后 `list` 返回 `TREE_NOT_FOUND`，仍按本条失败处理。

#### T32 Owner 无待合且无本机待同步

1. 队列清空且本机无待同步的处理。
2. **期望**：owner 状态条不渲染（或仅短暂 loading 后隐藏）；不误显示「0 条待合并」。

#### T33 新建族谱尚未上云

1. 已登录状态下新建一族谱，先不要编辑成员。
2. **期望**：不出现 `状态查询失败，点击重试`；owner 无待合时状态条不渲染（或短暂 loading 后隐藏）。
3. 编辑一次使树推上云。
4. **期望**：状态条仍不把这次查询当成失败；owner 无待合则继续不渲染。

---

### 13.10 建议回归顺序（人机）

单次完整回归可按此顺序跑，约覆盖主路径与关键分支：

1. T1 → T2 → T3（邀请与入口）
2. T4 → T5 → T8（提交主路径）
3. T10 → T11 → T13 → T13b → T14 → T14b → T14c → T17（审合 + 同步 + 静默合并）
4. T18 → T19（脏合并）
5. T22 → T23 → T24 → T24b → T26 → T25（预览）
6. T9 → T16 → T20（拒绝 / 删除连带 / 冲突）
7. T27、T29、T6/T7（按需抽测）

改动若只触及预览，优先 T22–T26；只触及同步与结案，优先 T13–T14c、T17；只触及 editor 合并，优先 T17–T19。
