# 称谓自研设计

> 状态：已定稿方向（待实现）  
> 范围：亲属称谓计算与家谱级自定义；不包含「人对人」昵称

## 1. 目标与非目标

### 目标

1. **生产算法不依赖 `relationship.js`**：不出现在 runtime import / 生产打包依赖中。
2. **自研完整流水线**：路径 → 原子链 → `relationCode` → 标准称谓 →（可选）家谱别名。
3. **自定义按关系、绑家谱**：别名不修改标准词库；展示优先别名。
4. **`relationship.js` 仅作参考**：测试对照、词库引导、查不清时人工/脚本查阅。

### 非目标

- **人对人昵称**：按 `(视角成员 id, 目标成员 id)` 单独改叫法（例如只把张三叫「二叔」）。本方案只做「按 `relationCode` 的关系别名」。
- 在标准层维护多套方言词库（粤语 / 北方等）。方言通过自定义预设填充别名，见 §5。

## 2. 核心模型

```text
路径原子链  ──规范化──►  relationCode  ──►  standardTitle（通用标准）
                              │
                              └─ tree.titleAliases[code] ──► displayTitle
```

| 概念 | 含义 |
|------|------|
| 路径原子链 | BFS 走出的有序原子序列（过程形态） |
| `relationCode` | 同一条链的稳定字符串，如 `f,lb`、`f,step_w` |
| 标准称谓 | 词库 `code → string`（仅通用 default）；算法始终能算出 |
| 自定义别名 | 家谱级 `code → string`；`display = alias[code] ?? standard` |

**路径原子链与 `relationCode` 是同一关系的两种形态，不是两套体系。**

### 流水线

```mermaid
flowchart TD
  A[基准人 + 成员 + 关系<br/>+ titleAliases] --> B[buildIndexes]
  B --> C[pathFinder：血亲 BFS + 配偶叶]
  C --> D{可达?}
  D -->|否| E[无称谓]
  D -->|是| F[写出路径原子链<br/>核心 ∪ 扩展原子]
  F --> G[规范化 → relationCode<br/>+ 可选 rank / 长幼]
  G --> H[标准词库·通用 default]
  H --> I{本谱 aliases 有 code?}
  I -->|是| J[display = 自定义]
  I -->|否| K[display = 标准]
  J --> L[UIResult：standard + display + tags]
  K --> L

  R[(relationship.js<br/>dev / 测试 / 引导参考)] -.->|对照与查词| H
  R -.->|方言预设灌 aliases| I
```

要点：

- **一条流水线，无 `_titleOverride` 旁路**；继亲 / 伴侣写入扩展原子后走同一词库与别名层。
- 末端修正（前姻亲、长幼收窄等）作用在 **standard**；**alias 只覆盖 display**。
- tags（同父异母、非婚生、婚序等）仍挂在 UIResult，不进入 `relationCode`。

## 3. 原子表

### 3.1 核心原子

对齐 `relationship.js` 公开的关系链语法（仅作参照符号表，不绑其 runtime）：

| 原子 | 含义 |
|------|------|
| `f` / `m` | 父 / 母 |
| `h` / `w` | 夫 / 妻 |
| `s` / `d` | 子 / 女 |
| `xb` / `ob` / `lb` | 兄弟 / 兄 / 弟 |
| `xs` / `os` / `ls` | 姐妹 / 姐 / 妹 |
| `&o` / `&l` | 年长 / 年幼 |

排行：`rank` 与 code **分离**（例：`code = f,ob`，`rank = 2` → 标准「二伯」）。  
别名 key 起步约定：**挂无排行 code**（`f,ob`）；排行序数仍用标准规则生成。若日后需要「二伯」单独别名，再引入 `f,ob#2` 形态。

### 3.2 扩展原子（独立符号，禁止复用核心原子冒充）

扩展语义**不得**挤进 `w` / `h` 等核心原子（避免 `f,w` 既像「妈妈」又像「继母」）。

| 原子 | 含义 | 典型 code → 标准称谓 |
|------|------|----------------------|
| `step_w` / `step_h` | 继妻 / 继夫（父或母之配偶且非生父母） | `f,step_w` → 继母；`m,step_h` → 继父 |
| `step_s` / `step_d` | 继子 / 继女 | `w,step_s` / `h,step_d` |
| `partner` | 本人的非婚伴侣 | `partner` → 伴侣 |
| `f_partner` / `m_partner` | 父 / 母的非婚伴侣 | `f_partner` → 父亲的伴侣 |

继祖辈：优先用链表达（如 `f,f,step_w` → 继祖母），必要时再为母系等补文档约定；不把继祖辈塞进 `w`/`h`。

领养：继续用边属性（如 `_isAdopted`）；称谓默认归一为 `s` / `d`（与现「养→儿/女」一致）。若产品要单独展示「养子」，再增独立原子。

## 4. 标准词库

### 4.1 内容

- **标准层仅通用（default）全集**：可从 `relationship.js` 的 default `data` **引导**为自有静态数据，之后以本仓库数据为准维护。
- 扩展原子条目由本项目维护，与引导表合并为同一查词接口。
- 生产代码只读自有词库，**不** `import 'relationship.js'`。

### 4.2 导入与 key 形态

`relationship.js` 中存在大量并列展开 key（如 `[f|m],…`）。本项目 pathFinder 产出的是**具体链**（`f,lb` 而非 `[f|m],lb`）。

导入时必须：

1. 将并列 / 可选段展开或映射为具体 `relationCode`；或  
2. 查词层具备等价展开，保证生成器产出的 code 能命中。

验收标准是 **生成器能发出的 code 均可查到标准称谓**，而不是盲目保留无法命中的原始 key 形态。

### 4.3 长幼配对

现 `resultCorrector` 从 `relationship.data` 抽取 `&o` / `&l` 配对；自研后改为维护自有 elder/younger 映射（可从引导数据生成一次后固化）。

## 5. 家谱自定义与方言

### 5.1 按关系别名

| 项 | 约定 |
|----|------|
| 粒度 | 按 `relationCode`（不是人对人） |
| 存储 | 家谱级，如 `trees.title_aliases` jsonb：`{ "f,lb": "小叔", "f,step_w": "阿姨" }` |
| 语义 | 只改展示名；不改标准词库、不改路径判定 |
| UI | 展示用 `display`；设置中可同时看到「标准 / 自定义」 |

### 5.2 方言 / 粤语：作为自定义预设，不进标准层

- 标准永远是通用称谓一套。
- 自定义编辑时提供**方言预设**（如粤语、北方）：用对应参照数据按 **相同 code** 生成建议别名，**写入** `titleAliases`（可「仅本谱已出现的 code」或「一键填相关子集」）。
- 用户可在预设结果上再改；改的是别名，不是标准。
- 现有树字段 `kinshipMode`：实现阶段改为「自定义预设来源 / 兼容迁移」，**不再**作为标准词库的切换开关。别名 key **不含 mode**（别名压过标准通用称谓）。

## 6. 与现有模块对应

| 现有 | 自研后 |
|------|--------|
| `indexBuilder` / `stepFamily` 判定逻辑 | 保留；输出从中文 `_titleOverride` 改为扩展原子 |
| `pathFinder` 拼 `relationshipText` | 改为产出原子链 / `relationCode`（过渡期可双写） |
| `relationshipCaller` | 生产删除；测试可保留 oracle |
| `resultCorrector` 读 `relationship.data` | 自建长幼配对；取消对 override 旁路的依赖 |
| `kinshipMode` | 见 §5.2 |
| tags | 仍挂 UIResult |

## 7. 数据与依赖

- **DB / 同步 / 导出 / 分享**：家谱增加 `title_aliases`（jsonb 对象，默认 `{}`），并纳入本地存储与云端 payload。
- **npm**：`relationship.js` 移出生产 `dependencies`；需要时放在 `devDependencies`，或仅文档/引导脚本引用。

## 8. 落地节奏

1. 固化原子表与 `relationCode` 规范化规则（本文 + 单测）。
2. 引导通用 default 词库为自有数据；补齐扩展原子条目；覆盖现有 `tests/kinship/*`。
3. `pathFinder` 产出 `relationCode`；查词走自有词库。
4. 接入 `titleAliases`（存储 → 计算 → UI）；方言预设灌别名。
5. 可选：测试双跑对照 `relationship.js` → 移除生产调用与 `_titleOverride` → 清理依赖。

## 9. 一句话

**一套原子（核心 + 独立扩展）→ 一条 `relationCode` → 通用标准词库 + 家谱别名；方言用预设写入别名；`relationship.js` 只作引导与参考，不进生产算法。**
