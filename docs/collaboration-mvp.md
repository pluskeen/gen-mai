# 协作：变更审合模型

> **状态：设计中（未实现）**  
> **前提：** 邀请、角色、RLS、列表分组、离开/移除等 **MVP 已落地**；本文只写**下一轮要改的「谁能改云端正式树」**。  
> **产品优先级：** [`product-roadmap.md`](./product-roadmap.md)（P0）

改协作写路径时：**先改本文，再改代码**。

---

## 0. 已落地（本文不再展开）

以下已实现且语义已定，细节以代码 / `init_schema.sql` 为准：

- 一链多人邀请、5 天过期、可撤销；`tree_collaborators` / `tree_invites` / Edge `invite-tree`
- 角色：`owner`（`trees.user_id`）/ `editor`；列表「我的 / 共享给我」
- editor 可改成员、关系、称谓别名；不可改名称 / 婚姻制度 / 日期偏好 / 只读分享 / 删云端树
- 离开 / 被移除清本地三键；退出登录非 owner 协作树清本地
- 归属触发器、敏感列白名单、`validate_tree_payload`（GT001–GT004）、破坏性收缩拦截、覆盖前操作历史备份
- **owner 多设备**仍走整树 `push_tree` + 乐观锁（本文不改）

**本文要推翻的旧约定：** editor 也可 `push_tree` 整树写正式云端；冲突靠 `askSyncConflict`（editor 仅「用云端 / 稍后」）。改为 **正式云端只接受 owner 发布**；协作者只提交变更包，由 owner 审合。

---

## 1. 产品决策（本轮拍板）

| # | 议题 | 决定 |
|---|---|---|
| 1 | 正式云端谁写 | **仅 owner** 的 `push_tree` 能改正式成员/关系。editor 调 `push_tree` **一律拒绝**（`42501`，非 GM409） |
| 2 | 协作者怎么交活 | 提交 **变更包**（相对某次正式版的 diff），不覆盖正式树 |
| 3 | owner 怎么合 | 按 **协作者 → 提交时间** 浏览；条目 **逐条接受 / 拒绝 / 整包接受**；接受 = 等价于 owner 本人改树，再由 owner 正常同步上云 |
| 4 | 包与包的关系 | **不同协作者、不同提交互不糅合**；列表按人分组，组内按时间倒序 |
| 5 | 协作者何时可提交 | 必须基于 **当前正式云端版本**（`based_on_updated_at == trees.updated_at`）。落后则 **先拉取正式版并完成本地合并**，才能提交 |
| 6 | 协作者本地与正式版冲突 | 协作者侧也有「合并」：把正式版合进工作副本；**未完成不得提交** |
| 7 | 提交后本地基线 | 提交成功后，本地把「**提交后的整树快照**」设为新基线（git commit 语义）。同一改动在未被处理前**不会再次被 diff 出来**；此后新编辑才产生新 diff |
| 8 | 条目依赖 | 接受单条时做**依赖闭包**：删成员连带其全部关系、加关系连带端点成员、删关系不反向依赖。闭包自动勾选并在 UI 标注「已一并接受」 |
| 9 | 接受的原子性 | 本地应用 → 前端校验 → `push_tree` **成功** → 才把 item 落 `accepted`。任一步失败**整批回滚**，item 保持原状态，云端零改动 |
| 10 | 审合前必须对齐 | 打开审合面板前，本地 `zu_pu_cloud_ts` 必须等于 `trees.updated_at`；不等则**先拉取**。禁止在落后状态下应用条目（否则会整树回退 owner 其他设备的成果） |
| 11 | 冲突判定依据 | 每条 item 必带 `before` / `after`。应用时 `before` 与当前正式树**不一致** → 标 `conflict`，禁止静默覆盖 |
| 12 | 称谓别名 | 纳入变更包（与成员/关系同审）；树级元数据（名/婚姻/日期）仍仅 owner 直改，不进变更包 |
| 13 | 不做 | Realtime 共编、自动三方合并算法、邮件催审、转让 owner |

---

## 2. 一句话模型

```
正式云端（canonical）  ←── 仅 owner push_tree 发布
        ▲
        │  owner 审合（逐条 / 整包）写入本地正式副本，再 push
        │
变更包队列（按人、按时间）  ←── editor 提交 diff（基于某次正式版）
        ▲
        │  editor 先 pull 正式版 + 合并本地，再允许提交
editor 工作副本（本地）  ── 另有「已提交基线」用于算下次 diff
```

心智对齐 Git：**正式树 = main（仅 owner 推）**；**变更包 = PR**；**协作者 rebase 后再 push PR**；**owner merge PR**。家谱不做自动 merge 算法，合并动作始终是人点选。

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
    E->>Local: 把「提交后的整树快照」设为新基线
  end
```

要点：

- 提交成功**不改正式树**，只入队。
- 基线推进后，未处理完的已交内容不会再出现在下次 diff 里。
- `based_on_updated_at` **原样透传字符串**（见 §5.3 精度陷阱）。

### 3.2 Owner 审合

```mermaid
sequenceDiagram
  participant O as Owner
  participant UI as 审合面板
  participant DB as 变更包表
  participant Local as Owner 本机正式副本
  participant Canon as 正式云端

  O->>Canon: 进入面板前对齐（pull 或确认已同步）
  UI->>DB: 拉某包 items
  O->>UI: 接受若干条 / 整包接受 / 拒绝
  UI->>Local: 应用（含依赖闭包）
  UI->>Canon: push_tree(expectedTs = 当前 updated_at)
  alt push 成功
    UI->>DB: 对应 item → accepted
  else push 失败
    UI->>Local: 回滚到应用前快照
    UI->>DB: item 保持原状态
  end
```

### 3.3 协作者「必须先合并再提交」

| 本机相对正式云端 | 行为 |
|---|---|
| 已对齐，无未交改动 | 可直接编辑；提交时 `based_on` = 当前 `updated_at` |
| 有未交改动，正式版更新了 | 进入 **合并流**：展示「正式版相对你的基线」与「你的未交改动」，处理完后以正式版为底 + 保留已处理意图，才允许 submit |
| 提交时服务端发现 `based_on` 已旧 | 返回 `BASE_STALE`，前端同「必须先合并」 |

合并流**不做静默覆盖**：与现冲突框不同，目标是让协作者看清两边差异，逐类处理后再提交。处理完成的标志是**本地基线重新等于最新正式版**。

---

## 4. 变更包数据模型（示意）

```sql
CREATE TABLE public.tree_change_submissions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id             text NOT NULL REFERENCES public.trees(id) ON DELETE CASCADE,
  author_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  based_on_updated_at timestamptz NOT NULL,   -- 提交时所基于的正式版
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','partial','accepted','rejected','withdrawn')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at         timestamptz
);

CREATE TABLE public.tree_change_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id      uuid NOT NULL REFERENCES public.tree_change_submissions(id) ON DELETE CASCADE,
  sort_index         int NOT NULL DEFAULT 0,
  kind               text NOT NULL,
  target_member_id   bigint,
  target_relation_id bigint,
  before             jsonb NOT NULL DEFAULT '{}',  -- 应用前该实体/字段的值；新增为 null
  after              jsonb NOT NULL,               -- 应用后的目标值 / 完整边
  status             text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','accepted','rejected','conflict')),
  resolve_note       text,                          -- owner 拒绝时给作者的理由（可选）
  resolved_at        timestamptz
);

CREATE INDEX tree_change_submissions_tree_author_idx
  ON public.tree_change_submissions (tree_id, author_id, created_at DESC);
CREATE INDEX tree_change_items_submission_idx
  ON public.tree_change_items (submission_id, sort_index);
```

### 4.1 `kind` 与可读性

| kind | 含义 | 摘要示例 |
|---|---|---|
| `member_add` | 新增成员 | 新增「张三」（男，1960） |
| `member_update` | 改成员字段 | 将「张三」姓名改为「张三丰」，备注有改动 |
| `member_delete` | 删除成员 | 删除「李四」（连带 3 条关系） |
| `relation_add` | 新增关系 | 新增：张三 → 李四（父子） |
| `relation_update` | 改关系 | 将张三→李四 由「领养」改为「亲生」 |
| `relation_delete` | 删除关系 | 删除：张三 → 王五（配偶） |
| `alias_update` | 称谓别名 | 称谓别名：某某 由「伯父」改为「大伯」 |

**摘要不信任客户端字符串**：`summary` 不入库（或只作搜索索引），**渲染时由 `before`/`after` 在前端重建**。否则 editor 改客户端就能提交「新增张三」而 payload 是删 30 人，owner 看文案点接受等于被钓鱼。

### 4.2 权限（方向）

| 对象 | SELECT | INSERT | UPDATE 状态 |
|---|---|---|---|
| submissions / items | 该树 owner；作者本人读自己的 | 仅该树 editor（本人） | owner 改审合状态；作者仅可把 **整包 pending → withdrawn** |
| 正式 `trees/members/relationships` | 不变 | **仅 owner 经 `push_tree`** | 同左 |

### 4.3 条目依赖闭包

单条接受会造出脏树，因为 `push_tree` 的 `validate_tree_payload` 会整次拒绝：

| 接受 | 必须连带 | 不连带的后果 |
|---|---|---|
| `member_delete` | 该成员的全部 `relation_delete` | GT001 关系悬空 → owner **整棵树推不上去** |
| `relation_add` | 端点成员的 `member_add`（若尚未在正式树） | GT001 引用不存在成员 |
| `relation_update` | 端点成员存在性 | 同上 |
| `member_add` | 无（先加成员再加关系） | — |

规则：

- 闭包按 **item 顺序**求值；`sort_index` 必须保证「先加成员、再加关系、先删关系、再删成员」。
- UI 呈现闭包：勾选一条时把依赖项一并置为「将接受」，并标注来源（「因删除李四而一并接受」）。
- 若闭包内某条已被 owner `rejected`，则该条**不可接受**，提示先处理依赖。

---

## 5. API 与状态机

全部走 Edge 或 RPC 二选一；推荐 **Edge `tree-changes`**（与 `invite-tree` 同鉴权风格）。

### 5.1 动作

| action | 谁 | 行为 |
|---|---|---|
| `submit` | editor | 校验协作身份 + `based_on_updated_at`；写 submission + items；**正式树不动** |
| `list` | owner 或 editor | owner：按 `author_id` 分组、组内时间倒序；editor：仅自己的包 |
| `get` | owner 或作者 | 包头 + 全部 items |
| `withdraw` | 作者 | 仅 `pending` 整包撤回 |
| `resolveItem` | owner | `{ itemId, decision, note? }`，**只记账**；应用在客户端（§6） |
| `resolveAll` | owner | 同包内仍 `pending` 的条目批量 |

错误码：`NOT_COLLABORATOR` / `NOT_TREE_OWNER` / `BASE_STALE` / `SUBMISSION_NOT_PENDING` / `ITEM_NOT_PENDING` / `DEPENDENCY_REJECTED`。

### 5.2 状态机（定死）

**item 终态**：`accepted` / `rejected` / `conflict`。

- `conflict` **不是终态**：owner 可改判 `rejected`，或在对齐后可重试 `accepted`。
- 因此 submission 的 `status` **由 items 派生**，不单独维护：

| submission.status | 条件 |
|---|---|
| `pending` | 所有 item 仍 `pending` |
| `partial` | 有已处理项，且仍存在 `pending` 或 `conflict` |
| `accepted` | 无 `pending`/`conflict`，且至少 1 个 `accepted` |
| `rejected` | 无 `pending`/`conflict`，且 0 个 `accepted` |
| `withdrawn` | 作者在 `pending` 时撤回（此后所有 item 作废，不再展示为待办） |

由此得到三条明确回答：

- `partial` **可以**继续 `resolveItem` 剩余项（含 `conflict` 重试）。
- 作者**只能**在 `pending` 时撤整包；`partial` 之后不可撤（已有条目被 owner 处理过，撤回会抹掉审合记录）。
- 整包被拒后，作者可在**新基线**上重新提交（这是新包，不是复活旧包）。

### 5.3 时间戳精度陷阱（必须字符串透传）

`trees.updated_at` 由 `clock_timestamp()` / `+ interval '1 microsecond'` 生成，是**微秒**精度。一旦经过 `new Date(...).toISOString()` 就被截断到毫秒，`updated_at = p_expected_updated_at` 永不相等 → **永久 `BASE_STALE`**。

规矩：

- 前端只做**字符串透传**，不 `new Date()`、不 `toISOString()`；
- 比较「是否落后」用字符串相等判断，差量排序用 `Date.parse`（只用于展示，不回传）；
- 本地存 `zu_pu_cloud_ts` 时原样保存服务端返回的字符串。

---

## 6. 应用变更的位置与原子性

**接受条目时，改树发生在 owner 本机，再 `push_tree`。**（正式树写入路径保持唯一，现有校验 / 收缩拦截 / 乐观锁全部继续生效；「合并 = owner 直接改族谱」与产品表述一致。）

### 6.1 执行顺序（硬要求）

```
1. 对齐检查：本地 zu_pu_cloud_ts == trees.updated_at，否则先 pull 并中止本次审合
2. 拍本地快照（historyService.pushSnapshot，「接受变更前」）
3. 按 sort_index 应用 items（含依赖闭包）
   └─ 每条先校验 before 与当前树一致，不一致 → 标 conflict，跳过
4. 前端校验（src/utils/validators）跑一遍，有 error → 回滚全部，保留 pending
5. push_tree(treeId, ..., expectedTs = 对齐时的 updated_at)
6. push 成功 → 把「实际应用的 items」标 accepted；顺带预测其他包哪些条目会 conflict
```

失败处理：

- 步骤 3/4 失败：**回滚到步骤 2 的快照**，只把失败那几条标 `conflict`，其余保持 `pending`。
- 步骤 5 失败（GM409 / 22023 / 收缩拦截取消）：**整批回滚**，所有 item 回 `pending`（不接受「应用一半」）。

**为什么不先标 accepted**：先标后推会在 push 失败时留下「列表显示已接受、云端没变」的状态，owner 会以为改动生效了。

### 6.2 整包接受

按 `sort_index` 依次应用；`conflict` 的跳过并留下 `conflict`。

- 全部应用成功 → 一次 push → 全标 `accepted`
- 部分 conflict → 先把可应用的批次 push 成功，成功的标 `accepted`，conflict 留待处理
- 完全无一条可应用 → 不 push，全留 `conflict`

### 6.3 必须一起堵的越权后门

现在 editor **仍可直写 `trees.title_aliases`**：`trees_update` 策略用 `can_edit_tree`，列级 `GRANT UPDATE (name, title_aliases, date_calendar, marriage_policy)`，而 `trees_force_owner` 只锁了 name / marriage_policy / date_calendar，**没锁 title_aliases**。

既然别名进变更包，这一轮必须同时改：

1. `trees_update` 的 `USING` / `WITH CHECK` 收紧为 `is_tree_owner(id)`；
2. `trees_force_owner` 对非 owner 增加 `NEW.title_aliases := OLD.title_aliases`（双保险，防未来又开新列）。

`push_tree` 是 `SECURITY DEFINER` 且以调用者 `auth.uid()` 判断，owner 自己写仍然通行，不受影响。

---

## 7. Diff 生成（客户端）

### 7.1 基线

- editor 每棵树维护 **已提交基线快照**（建议 `zu_pu_submitted_base_{treeId}`，内容为整树 JSON）。
- 提交成功 → 把「提交后的本地树」写成新基线。
- **拉取正式版成功** → 基线直接替换为正式版快照（此时已提交内容已在正式树里，不会再 diff 出来）。
- diff = **当前工作副本 vs 基线**，空 diff 禁止提交。

### 7.2 粒度（定死，避免列表爆炸）

| 项 | 粒度 |
|---|---|
| 成员 | **一个成员一条 item**；多字段变化合并进同一条 `member_update`，`after` 只放变更字段 |
| 关系 | **一条关系一条 item** |
| 别名 | 每个 relationCode 一条 `alias_update` |

批量导入 200 人会产生 200+ 条 item，因此：

- 单包 item 上限 **500**，超出由前端分批提交（每批独立 submission），提示「本次导入已拆为 N 批」；
- 单包请求体控制在 Edge 限制内（建议 ≤ 1 MB），`payload` 只放差异不放整树。

### 7.3 其它约束

- 新增成员 id 沿用现有 `nextId()`（毫秒×1000+会话低位），写进 `member_add.after`；owner 接受后**沿用该 id**，不重新分配（否则关系全悬空）。
- `before` 必须来自基线快照的对应实体，**不能**取当前工作副本（否则冲突检测失效）。
- 被 owner 拒绝的条目：作者下次拉取状态时可见，提供「基于新基线重新提交」入口（走正常 `submit`，不是复活旧包）。

---

## 8. UI 要点

### 8.1 Owner

- 入口：协作面板「待审合」徽标（pending + conflict 条数）。
- 列表：**协作者 A** → 其下各次提交（时间、条数、状态）；再 **协作者 B**…
- 详情：一条一项，显示 before → after；操作接受 / 拒绝（可填理由）；顶栏全部接受 / 全部拒绝。
- 依赖闭包：勾选时自动带出依赖项并标注原因。
- 陈旧包提示：`based_on` 早于当前正式版且期间正式树有改动 → 标「可能已过期，建议让作者基于最新版重提」。
- 接受后提示：已写入本机，将随同步发布到云端（沿用现有同步状态）。

### 8.2 Editor

- 同步按钮语义改为：**拉取正式版** / **提交变更**（不再「推到云端覆盖」）。
- `BASE_STALE` 或本地检测落后 → 合并向导（先合再交）。
- 可查看自己的提交状态（待审 / 部分处理 / 已接受 / 已拒绝 / 已撤回）与被拒理由；不展示他人的包。
- 编辑不再触发自动 push：改为**脏标记 + 手动提交**（见 §9 迁移）。

### 8.3 废弃的协作冲突 UX

- editor 的 `askSyncConflict`「用云端 / 稍后」、禁止强制推送——被 **变更包 + 先合并再提交** 替代。
- editor 路径上的「用本机覆盖云端」相关文案与分支删除。

owner 多设备之间的冲突框 **保留**。

---

## 9. 与现网行为的迁移

| 现网 | 本轮之后 |
|---|---|
| editor `push_tree` 写正式树 | 拒绝；改走 `submit` |
| editor 编辑防抖自动 push | **删除该路径**，改脏标记 + 手动提交（否则每次编辑都打一次被拒请求） |
| editor 只能 pull 对齐 | pull + 本地合并 + 提交变更包 |
| 「最后写入者胜」协作模型 | **owner 发布者胜**；协作者意图进队列 |
| 本地独有树自动上传 | 收紧为 `myRole === 'owner' && ownerUserId === 当前账号` 双条件（防被移除者用旧 tree_id 重建） |

其它需一并处理的边界：

- **作者被移除 / 主动离开**：pending 包**保留供 owner 审**（是对方的劳动成果），作者失去 `withdraw` 权限；被移除者的本地副本按现规则清三键。
- **包所属树被删**：`ON DELETE CASCADE` 自动清理，无需额外逻辑。
- **owner 如何知道有新提交**：登录同步、进入 `/app`、打开协作面板时各拉一次 `list`；不做轮询/Realtime。
- **同一树两个包先后被接受**：接受 A 后，B 中 `before` 不匹配的条目自动标 `conflict`，由 owner 改判或让作者重提。

上线顺序建议：

1. 表 + RLS/Edge + `push_tree` 收紧 + `trees_update` / `title_aliases` 后门修复  
2. Diff 生成 + editor 提交 / 列表 + 本地基线  
3. Owner 审合 UI + 本机应用 + 既有 push + 原子回滚  
4. Editor 落后合并流  
5. 删掉 editor 冲突三选一与自动 push 残留  

---

## 10. 验收口径

- editor 任意 `push_tree` → `42501`；正式树人数不变
- editor 直写 `PATCH trees SET title_aliases` → 被拒或被触发器回退
- editor 提交后，owner 面板按人、按时间可见条目，摘要由 before/after 重建（改客户端文案无效）
- owner 接受一条 → 本机树变 → sync 成功 → item = accepted；正式云端同步更新
- push 失败（GM409 / 校验失败）→ 本地回滚，item 保持 `pending`，云端零改动
- 接受 `member_delete` → 其关系被一并接受（闭包），且随后 push 成功（不触发 GT001）
- owner 在落后状态打开面板 → 强制先拉取，不会整树回退其他设备改动
- owner 拒绝 / 作者撤回 → 正式树不变
- 正式版在 editor 提交后被更新 → editor 再提交得 `BASE_STALE`，合并前不能交
- 提交后再编辑 → 新 diff 只含新编辑（基线已推进，不重复提交）
- 两名 editor 各交一包 → 列表按作者分组，不糅合成扁平时间线

---

## 11. 明确不做（本轮）

- 字段级自动三方合并 / CRDT / OT
- Realtime 同屏编辑
- 邮件 / 推送催 owner 审合
- 协作者互相看对方的待审包
- 变更包直接在服务端改正式表（绕过 owner 本机与 `push_tree`）

---

## 12. 关键文件（实现时）

```
supabase/migrations/…_tree_change_submissions.sql  # 两表 + RLS + push_tree 收紧 + 触发器补锁 title_aliases
supabase/functions/tree-changes/index.ts           # 新建，统一 POST + action
src/services/changeDiff.js                         # 工作副本 vs 已提交基线 → items
src/services/changeApply.js                        # owner 本机应用 + 依赖闭包 + 回滚
src/services/changeSummary.js                      # 由 before/after 重建可读摘要
src/services/collabService.js                      # 扩展或拆 changeService
src/composables/useCloudSync.js                    # editor 禁 push_tree / 去自动 push；提交与拉取分流
src/components/dialogs/…ChangeReviewDialog.vue     # owner 审合
src/components/dialogs/…ChangeMergeDialog.vue      # editor 落后合并
docs/collaboration-mvp.md                          # 本文
```
