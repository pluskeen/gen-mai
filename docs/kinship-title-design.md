# 称谓自研设计

> 状态：已定稿方向（待实现）；已吸收 [`kinship-title-design-review.md`](./kinship-title-design-review.md) 的阻断项与语义补齐  
> 范围：亲属称谓计算与家谱级自定义；不包含「人对人」昵称

## 1. 目标与非目标

### 目标

1. **生产算法不依赖 `relationship.js`**：不出现在 runtime import / 生产打包依赖中。
2. **自研完整流水线**：路径 → 原子链 → `relationCode` → 标准称谓 →（可选）家谱别名。
3. **自定义按关系、绑家谱**：别名不修改标准词库；展示优先别名。
4. **`relationship.js` 仅作参考**：测试对照、词库引导（三路取词）、查不清时人工/脚本查阅。

### 非目标

- **人对人昵称**：按 `(视角成员 id, 目标成员 id)` 单独改叫法。本方案只做「按 `relationCode` 的关系别名」。
- 在标准层维护多套方言词库。方言通过自定义预设填充别名，见 §5。
- 以「减小打包体积」为自研主目标（实测体积与上游大致持平；真收益是查询性能、可维护性与别名能力）。

## 2. 核心模型

```text
路径原子链  ──规范化──►  relationCode  ──►  standardTitles: string[]（通用标准）
                              │
                              └─ tree.titleAliases[code] ──► displayTitle
```

| 概念 | 含义 |
|------|------|
| 路径原子链 | BFS 走出的有序原子序列（过程形态） |
| `relationCode` | 同一条链的稳定字符串，如 `f,lb`、`f,step_w`、`adopt_s` |
| 标准称谓 | 词库 `code → string[]`（按优先级排序，首项为推荐展示）；仅通用 default |
| 自定义别名 | 家谱级 `code → string`；`display = alias[code] ?? standard[code]?.[0] ?? null` |

**路径原子链与 `relationCode` 是同一关系的两种形态，不是两套体系。**  
别名既可**覆盖**标准，也可在标准为空时**补空**（方言独占条目依赖此约定）。

### 流水线

```mermaid
flowchart TD
  A[基准人 + 成员 + 关系<br/>+ titleAliases] --> B[buildIndexes]
  B --> C[pathFinder：血亲 BFS + 配偶叶]
  C --> D{可达?}
  D -->|否| E[无称谓]
  D -->|是| F[写出路径原子链<br/>核心 ∪ 扩展原子]
  F --> G[规范化 → relationCode<br/>三级降级 / 可选 rank]
  G --> H[标准词库·通用 default<br/>code → string]
  H --> I{本谱 aliases 有 code?}
  I -->|是| J[display = 自定义]
  I -->|否| K[display = 标准首项或空]
  J --> L[UIResult：standard[] + display + tags + pathText]
  K --> L

  R[(relationship.js<br/>dev / 构建引导 / 测试)] -.->|三路取词引导| H
  R -.->|方言预设灌 aliases| I
```

要点：

- **一条流水线，无 `_titleOverride` 旁路**；继亲 / 伴侣 / 领养 / 离异写入扩展原子后走同一词库与别名层。
- 末端修正（长幼收窄等）作用在 **standard 候选集**；**alias 只决定 display**。
- tags（同父异母、非婚生、婚序等）仍挂 UIResult，不进入 `relationCode`。
- `pathText`：由原子链经「原子 → 中文标签」静态表生成（如 `f→爸爸`、`adopt_s→养子`），不再依赖上游中文投喂串。
- `finalResults` 保留标准候选全集；长度 >1 时标记 `multi-result-retained`。

## 3. 原子表

### 3.1 核心原子

对齐 `relationship.js` 公开的关系链语法（仅作参照符号表，不绑其 runtime）：

| 原子 | 含义 |
|------|------|
| `f` / `m` | 父 / 母（亲生） |
| `h` / `w` | 夫 / 妻（存续婚姻） |
| `s` / `d` | 子 / 女（亲生） |
| `xb` / `ob` / `lb` | 兄弟（长幼未知） / 兄 / 弟 |
| `xs` / `os` / `ls` | 姐妹（长幼未知） / 姐 / 妹 |
| `&o` / `&l` | 年长 / 年幼（修饰） |

### 3.2 扩展原子（独立符号，禁止复用核心原子冒充）

扩展语义**不得**挤进 `w` / `h` / `s` / `d` 等核心原子。

| 原子 | 含义 | 典型 code → 标准称谓 |
|------|------|----------------------|
| `step_w` / `step_h` | 继妻 / 继夫（父或母之配偶且非生父母） | `f,step_w` → 继母；`m,step_h` → 继父 |
| `step_s` / `step_d` | 继子 / 继女 | `w,step_s` / `h,step_d` |
| `adopt_s` / `adopt_d` | 养子 / 养女（亲子边为领养） | `adopt_s` → 养子；`adopt_d` → 养女 |
| `adopt_f` / `adopt_m` | 养父 / 养母（从子女视角的领养上行） | `adopt_f` → 养父；`adopt_m` → 养母 |
| `ex_w` / `ex_h` | 前妻 / 前夫（离异配偶） | `ex_w` → 前妻；`ex_h` → 前夫 |
| `partner` | 本人的非婚伴侣 | `partner` → 伴侣 |
| `f_partner` / `m_partner` | 父 / 母的非婚伴侣 | `f_partner` → 父亲的伴侣 |

继祖辈：优先用链表达（如 `f,f,step_w` → 继祖母）。  
前姻亲（已离婚的兄弟配偶、父辈配偶等）：在对应原子链上使用 `ex` 修饰位或独立 `ex_*` 扩展，**禁止**仅在展示字符串前拼「前」——否则别名会误套到现任与前任。

#### 领养（相对原文的修订）

- **独立原子，不再归一成 `s`/`d`。** 图谱已有 `adopted_child` 边与 UI「领」徽标；称谓层应能单独展示并支持别名（如本谱把「养子」叫成「义子」）。
- pathFinder 走领养边时：下行写 `adopt_s`/`adopt_d`，上行写 `adopt_f`/`adopt_m`；不写核心 `s`/`d`/`f`/`m`。
- 取消现 `adopted-child-normalized`（养→儿/女）作为默认行为；若个别家谱仍想显示成「儿子」，用别名把 `adopt_s` →「儿子」即可。

### 3.3 长幼未知与规范化降级

1. `xb` / `xs` 为「长幼未知」原子；词库可给多值（如 `f,xb → ['伯父','叔叔']`），由生日 / `rank` 收窄。
2. code 分两级：**具体级**（`f,ob`）与**收窄级**（`f,xb`）。别名 key 默认挂具体级。
3. **三级规范化降级**（查词必循此序）：
   ```text
   精确 code（f,ob） → 兄弟位折叠（非末位 ob/lb→xb、os/ls→xs） → 去 &o/&l
   ```
4. 缺生日双候选：等价于 `lookup(收窄级 code)` 返回有序 `[年长词, 年幼词]`，由收窄逻辑按索引取用，**不再双路调用 oracle**。
5. 兄弟位优先产出 `ob/lb/os/ls`；`xb`/`xs` 只作长幼未知兜底，**不承载视角性别差异**。若需性别区分，用成员 `gender` 标记，不引入上游 `0,`/`1,` 前缀。

### 3.4 排行与别名交互

| 项 | 约定 |
|----|------|
| 排行范围 | `rank ∈ [1, 10]`；≥11 退化为「数字 + 词根」（与现 `ordinal` 一致） |
| 排行模板 | 上游「几」类模板在构建期展开为 `rank = 1..10` 的具体词 |
| 别名无 `#` | **整组覆盖**：`f,lb → 小叔` 后，任意 rank 都显示「小叔」（不会生成「二小叔」） |
| 别名带 `#N` | **精确覆盖**第 N 位；其余位保留标准排行词 |
| 默认 | 无 `#` = 整组覆盖 |

## 4. 标准词库

### 4.1 内容与形状

- 标准层仅通用 default；形状为 `code → string[]`（有序；首项推荐展示）。
- 引导时**唯一数据来源约定**：以三路取词中最终命中的那一路为准，禁止混用「`data.get` 首项」与「文本查询首项」而不标明来源（二者实测常不一致）。
- 扩展原子条目由本项目手写/维护，与引导表合并为同一查词接口。
- 生产只读自有词库，不 `import 'relationship.js'`。

### 4.2 引导算法（三路取词，禁止「展开并列 key 扫全表」）

上游 `data` 的 key 是归并后的抽象链，与 pathFinder 的具体链**不同构**；大量称谓靠运行时规则而非 key 表。因此**不得**以「展开 `[f|m]` 并列段扫 data」作为主引导路线。

对每个**可达 code**（由本项目深度边界枚举），按序：

```text
1) 规范化降级（见 §3.3）
2) 直查：自建/上游 data.get(code) → get(norm(code))
3) 文本查询兜底：code → 中文链，调 oracle 取返回值（有序）
4) 三路皆空 → 记入缺口清单，不写死条目；运行时回落多候选或「超出词库」
```

可达空间与深度边界：以自有词库覆盖与 UI 可读性为准重新声明（不再照抄上游注释中的 depth 借口）；起步可沿用现 `ANCESTOR_DEPTH`（父系 ≤5 / 含母系 ≤4 等），并在词库报告中固化。

### 4.3 覆盖率验收（非 100%）

以枚举可达 code 为准（当前量级约 5,766，随深度参数变）。建议阈值：

| code 段数 | 要求 |
|-----------|------|
| ≤4 | **100%**（必达） |
| 5–6 | ≥95% |
| 7 | ≥85% |
| ≥8 | 不作硬要求；出现则显式降级 |

缺口清单落盘为可 diff 报告。已知结构性缺口：上游对「非纯男线直系后代」等词条不全，需在报告中标注，必要时自补。

### 4.4 长幼配对与排行展开

- 从引导数据固化 `&o`/`&l` 称呼配对表（实测成对无冲突，可直接落盘）。
- 构建期展开「几」模板为数值排行变体。

## 5. 家谱自定义与方言

### 5.1 按关系别名

| 项 | 约定 |
|----|------|
| 粒度 | 按 `relationCode`（可带 `#N`，见 §3.4） |
| 存储 | `trees.title_aliases` jsonb，默认 `{}` |
| 取值 | `display = alias[code] ?? standard[code]?.[0] ?? null`（允许补空） |
| UI | 展示 `display`；设置中可见「标准 / 自定义」 |

### 5.2 方言预设

- 标准永远是通用一套。
- 自定义时选方言预设 → 按相同 code 写入 `titleAliases`（建议默认「仅本谱已出现的 code」）。
- 老数据 `kinshipMode`：迁移时**一次性灌入**对应别名后，运行时不再读 mode 切词库；之后可编辑别名。

### 5.3 分享与隐私（产品决策）

分享端默认带上别名（与主端一致）。若需隐藏，在 `hidden_fields` 增加 `titleAliases` 档（实现时二选一写进发布说明；默认建议带上）。

## 6. 与现有模块对应

| 现有 | 自研后 |
|------|--------|
| `indexBuilder` / `stepFamily` | 保留判定；输出改为扩展原子 |
| `pathFinder` 的 `relationshipText` / `_titleOverride` | 改为原子链 / `relationCode`；删除 override 旁路 |
| 领养 `_isAdopted` + 归一儿/女 | 改为路径上的 `adopt_*` 原子 |
| `relationshipCaller` | 生产删除；构建脚本 / 测试 oracle 可留 |
| `resultCorrector` 读 `relationship.data` | 自建长幼配对；前姻亲走 `ex_*` |
| `kinshipMode` | 见 §5.2 |
| `UIResult.pathText` | 原子 → 中文标签表生成 |

## 7. 数据与依赖

### 7.1 字段落地白名单（漏一处会静默丢数据）

| 层 | 动作 |
|----|------|
| DB | `trees.title_aliases jsonb NOT NULL DEFAULT '{}'` |
| 触发器 `set_trees_updated_at` | `content_changed` 列入 `title_aliases` |
| RPC `push_tree` | INSERT / UPDATE / ON CONFLICT 三支都写 |
| Edge `share-tree` | select 与返回 payload |
| 导出导入 | `titleAliases`；旧文件缺省为 `{}` |
| 历史快照 | `pushSnapshot` 字段与注释 |
| `useCloudSync` / `treeStore.saveTree` | 手写白名单全部加上 |

### 7.2 npm

`relationship.js` 移出生产 `dependencies`；置于 `devDependencies`（构建引导 + 差分测试）。产物若派生于其数据，保留 MIT 归属声明。

## 8. 词库构建与验收

交付三件套：

```text
scripts/build-kinship-lexicon.mjs   生成（原子表 + 深度 + 排行上限为参数）
src/data/kinship-lexicon.json       产物（code → string[]）
docs/kinship-lexicon-report.md      覆盖率、缺口、排行展开数
```

验收：

1. **空间枚举**：按深度参数生成全部可达 code，按 §4.3 阈值断言；缺口落盘。
2. **差分测试**：自有流水线 vs oracle；`finalResult` 不等项进白名单（允许自有词更合理的分歧）。
3. 现有 `tests/kinship` 回归保留，但不替代空间枚举。

复现参考：`node scripts/kinship-coverage.mjs`（见评审文档 §8）。

## 9. 实施准则

实施过程中必须遵守；与本文设计冲突时以本节工程约束为准（语义仍以 §1–§8 为准）。

### 9.1 兼容与清理

1. **不考虑兼容旧方案**：不保留双轨、适配层或「若存在旧字段则…」分支；旧路径直接删除后接新模型。
2. **删除重于注释**：`relationshipText` 投喂、`_titleOverride`、养→儿/女归一、`kinshipMode` 切词库等旧逻辑整段移除；不留历史说明注释或 dead code。

### 9.2 模块化与文件结构

1. **按职责分目录/文件**：高内聚、低耦合；严禁把逻辑堆进单一入口文件。
2. **分层边界**：
   - 入口/交互层：参数解析与响应/UI 格式化；
   - 服务/用例层：称谓编排（建索引 → 路径 → 查词 → 别名）；
   - 适配器/仓储：网络、DB、文件系统、第三方 SDK；
   - 工具模块：通用无状态纯函数。
3. **禁止循环依赖**；跨模块共享的结构、类型、常量统一归口，不散落在业务文件中。
4. **单文件建议 ≤200–300 行**，超出则按业务子域与变更原因拆分；函数聚焦单一任务，减少深层嵌套。
5. **避免过度碎片**：不拆只有一层包装、无独立意义的文件。
6. **复杂功能先列清单**：动笔前写出拟建/改模块与职责，边界确认后再写完整代码；完成后自检巨型文件、职责混杂与重复逻辑。

### 9.3 算法与数据

1. **词库产物与生成脚本分离**：`src/data/*.json` 只作产物；生成逻辑只在 `scripts/`。
2. **运行时查词只认 `relationCode`**：禁止再拼中文链猜称谓；中文仅用于 `pathText` 的原子标签表。
3. **扩展原子与核心原子分表维护**：合并只发生在查词入口一处。
4. **纯函数优先**：路径 / 规范化 / 查词 / 别名解析无 IO、无 Vue；读树与写别名停在 store / composable 边界。
5. **深度与覆盖常量单点定义**：`ANCESTOR_DEPTH`、排行上限等与词库构建共用同一配置模块。
6. **术语与本文一致**：`relationCode` / `standardTitles` / `displayTitle` / `titleAliases`，避免 `raw` / `final` / `override` 混用。

### 9.4 别名与存储

1. **别名解析单一入口**：例如 `resolveDisplay(code, rank, aliases, lexicon)`；UI / 分享 / 导出均走此处。
2. **`title_aliases` 按 §7.1 同变更改全**：禁止只改一处导致能存不能同步。
3. **不做静默兜底兼容**：缺字段在边界显式默认 `{}` 并断言；不写旧方案回落。

### 9.5 测试与门禁

1. **三层测试分离**：单元（原子/规范化）→ `tests/kinship` 场景回归 → 空间枚举/覆盖率报告。
2. **oracle 只进测试与构建脚本**：生产路径禁止 `import 'relationship.js'`（可用 lint 或 grep 门禁）。
3. **差分白名单显式化**：与上游故意分歧的 code 写入白名单并附理由；禁止静默忽略。

### 9.6 交付节奏

1. **垂直切片**：先打通「原子 + 查词 + 一条直系称谓」，再铺旁系 / 别名 / DB；禁止先灌满词库再接线。
2. **每切片可单独验收**：至少有单测或覆盖率数字，避免不可审的大 PR。

## 10. 落地节奏

1. 固化本文原子表与规范化规则（含 `adopt_*` / `ex_*`）+ 单测。
2. 三路取词引导通用词库；补扩展条目；覆盖率报告达标。
3. `pathFinder` 产出 `relationCode`；查词走自有词库；`pathText` 改自渲染。
4. 接入 `titleAliases`（§7.1 全链路）+ 方言预设灌别名；移除 `kinshipMode` 切词库（不保留旧行为）。
5. 差分测试稳定后移除生产调用与 `_titleOverride`，清理依赖。

## 11. 一句话

**一套原子（核心 + 独立扩展，含养/继/离异/伴侣）→ 一条 `relationCode` → 通用多值标准词库 + 可补空的家谱别名；词库用可达 code 三路取词引导，而非扫上游全表；`relationship.js` 只作构建与测试参考。**
