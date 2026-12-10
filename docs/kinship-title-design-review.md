# 《称谓自研设计》评审与实施补充

> 评审对象：[`kinship-title-design.md`](./kinship-title-design.md)（下称「原文」）
> 评审基准：当前仓库实现（`src/utils/kinship/**`、`supabase/migrations/20261204000001_init_schema.sql`）+ `relationship.js@1.2.9` 实测
> 结论性质：方向通过，但原文有 1 条引导路线不成立 + 7 处缺口语义；本文档给出可直接开工的补充与修订
> 状态：已吸收进 [`kinship-title-design.md`](./kinship-title-design.md)（含养子独立原子等产品修订）

---

## 0. 一句话结论

方向正确（一条流水线、标准层只留通用、`relationship.js` 只做 oracle），但**原文 §4.2 的「展开并列 key 引导词库」走不通**，且「长幼未知、性别、多候选、排行与别名交互、离异修饰、方言补空、验收阈值」七处建模缺失——补齐后可以开工，其中词库引导必须改为「枚举可达 code → 三路取词」而不是遍历上游 `data`。

---

## 1. 实测基线（用于所有后续判断）

在 `relationship.js@1.2.9` 上测得（复现脚本见 §8）：

| 指标 | 数值 |
|------|------|
| `data` 条目数 | 76,362 |
| 其中多标题条目 | 64,378（84.3%） |
| key 含并列段 `[...\|...]` | 172 |
| key 含 `&o`/`&l` | 22,092 |
| `&o`→`&l` 成对且首标题不同 | 11,046 对，映射到 2,153 个「年长词」，**0 冲突** |
| key 含 `&\d`（数值排行） | **0**（排行靠 39 个「几」模板 + 运行时替换） |
| key 以 `0,`/`1,` 开头（性别选择器） | 342（其中成对 36，首标题均不同） |
| 词库产物体积（`min.mjs`） | 60,619 B / **gzip 21,359 B**；mode 再 2,327 B / gzip 1,076 B |
| `require` 加载耗时 | ~268 ms |
| 单次文本查询耗时 | ~5.1 ms（2000 次 / 10.3 s） |
| `Map.get` 直查耗时 | ~14 ns（200,000 次 / 2.8 ms） |
| `ANCESTOR_DEPTH` 下的可达 code 空间 | **5,766 条** |

**可达 code 空间的定义**（与 `pathFinder.js` 现有边界一致）：向上 ≤5（纯父系）/≤4（含母系跳转）、旁系一层兄弟姐妹、旁系向下 ≤3、直系向下 ≤5，并按长子/长女推断规则挂性别正确的配偶叶。

---

## 2. 必须修订的缺口（1 条路线 + 7 处语义）

### 2.0 路线结论速览

| # | 缺口 | 严重度 | 处理 |
|---|------|--------|------|
| 2.1 | §4.2「展开并列 key」引导路线不成立 | **阻断** | 改为三路取词 |
| 2.2 | 覆盖率无法 100%，验收阈值需按段数设 | 高 | 分档阈值 + 缺口报告 |
| 2.3 | 「长幼未知」缺 `xb`/`xs` 原子 | 高 | 补原子 + 三级降级 |
| 2.4 | 性别维度（342 条 key）未定义 | 中 | 约定优先 `ob/lb/os/ls` 绕开 |
| 2.5 | 标准称谓应为 `string[]` | 高 | 改形状 + 定优先级 |
| 2.6 | 排行与别名的交互未定义 | 中 | 整组覆盖 vs `#N` |
| 2.7 | 「前」是原子还是前缀未定 | 中 | 增 `ex_w`/`ex_h` |
| 2.8 | 方言预设「只覆盖」在 14 条失效 | 低 | 允许别名补空 |

### 2.1 §4.2 引导路线不成立（最高优先级）

原文写：

> 将并列 / 可选段展开或映射为具体 `relationCode`；或查词层具备等价展开，保证生成器产出的 code 能命中。

实测：可达 code 空间 5,766 条，对 `data` **原样直查只命中 24.8%（1,429 条）**。原因不是「并列段没展开」，而是**大量词条根本不是靠 key 表存在的**，而是上游运行时规则引擎算出来的（`relationship.js` 内部有改写表、变体表、同义字表，以及 39 个「几」模板）：

| code | `data` 直查 | 文本查询 `r({text})` |
|------|-------------|----------------------|
| `f,ob,s` | `undefined` | `["堂哥","堂弟"]` |
| `f,f,xs,s` | `undefined` | `["姑表伯父","姑表叔父"]` |
| `f,m,xb,s` | `undefined` | `["舅表伯父","舅表叔父"]` |
| `f,xb,s` | `["堂兄弟",…]` | `["堂哥","堂弟"]` |
| `f,xb` | `["伯叔父","几爸爸",…]` | `["伯父","叔叔"]` |

也就是说：**上游词库的 key 形态是「归并后的抽象链」，与 pathFinder 产出的「具体链」不同构**；同时「同一 code 的直查首标题」与「文本查询结果」粒度也不同（`f,xb,s` 直查是「堂兄弟」，文本查询是「堂哥/堂弟」）。照原文展开 `data` 会同时踩两个坑：引导出永远查不到的死条目，以及把展示词从「伯父」变成「伯叔父」。

### 2.2 引导必须改成「三路取词」，且失败率会是短板

建议把 §4.2 改写为下述确定性算法（对每个可达 code，按序尝试）：

```text
1) 规范化降级：兄弟位折叠  ob/lb → xb,  os/ls → xs（仅非末位段）
2) 直查：data.get(code) → data.get(norm(code))
3) 文本查询兜底：把 code 翻成中文链（f→爸爸、ob→哥哥…），调 oracle 取返回值
4) 三路皆空 → 记入缺口清单，不写死条目（运行时回落多候选或「超出词库」）
```

三路取词在 5,766 条空间上的实测结果：

| 路径 | 命中 | 占比 |
|------|------|------|
| 直查命中 | 1,429 | 24.8% |
| 经折叠规范化命中 | +2,380 | +41.3% |
| 文本查询兜底 | +773 | +13.4% |
| **并集** | **4,582** | **79.5%** |
| 三路皆空 | 1,184 | 20.5% |

缺口的分布非常规整，**不是随机噪声**（下表为三路皆空后的最终缺口）：

| code 段数 | ≤4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|
| 缺口数 | 0 | 28 | 28 | 180 | 546 | 384 | 18 |

- **≤4 段全覆盖**（0 缺口），说明日常称谓不会缺词；
- 5 段 28 条与 6 段 28 条**全部是直系后代（含其配偶叶）**：`s,s,d,s,s`、`d,d,d,d,d`、`s,s,d,s,s,w`…五段直系共 32 条，直查只命中 4 条（且全是 `s,s,s,s,*`），其余 28 条直查与文本查询皆空。即上游直系后代词只编到「男性单线传承」（`s,s,s,s`→玄孙、`s,s,s,s,s`→来孙），女儿所出与中途换性别一律缺词；而 `pathFinder` 的向下 BFS 不区分性别、也没有深度上限，会真实产出这类路径。**这是唯一会命中「日常可见」场景的缺口**；
- 7–10 段共 1,128 条全部是长尾旁系（如「爸爸的爸爸的爸爸的哥哥的儿子的女儿的儿子」），UI 上出现概率极低。

**必须写进验收**：覆盖率不是「100% 才算过」，而是按段数设阈值，且阈值要与实测分布匹配（下表为各段的空间大小与当前覆盖率）：

| code 段数 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| 空间 | 4 | 24 | 84 | 240 | 593 | 999 | 1,362 | 1,572 | 840 | 48 |
| 当前覆盖 | 100% | 100% | 100% | 100% | 95.3% | 97.2% | 86.8% | 65.3% | 54.3% | 62.5% |

建议阈值：**≤4 段 100%（必达）、5–6 段 ≥95%、7 段 ≥85%、≥8 段不作硬要求**（长尾旁系，出现即显式降级）。缺口清单必须落盘成可 diff 的报告。

### 2.3 「长幼未知」缺原子，而它承载着现有算法的核心机制

原文 §3.1 只给 `ob/lb/os/ls` 与 `&o/&l`，没有「不知道谁大」的形态。但现有实现里这是完整链路：缺生日时产出双候选，再由生日收窄。

```449:457:src/utils/kinship/pathFinder.js
  // 无生日：两候选
  const elder   = gender === 'male' ? '哥哥' : '姐姐'
  const younger = gender === 'male' ? '弟弟' : '妹妹'
  return {
    relTextForChild: `${prefix}${elder}`,
    altText: `${prefix}${younger}`,
    refBD: baseBD,
    spouseRelText: `${prefix}${elder}`,
  }
```

```199:208:src/utils/kinship/index.js
  // _altRelationshipText 存在：双路调用 relationship.js，结果有序 [年长, 年幼]
  let rawResults;
  if (_altRelationshipText && relationshipText) {
    const elderR = callRelationship(relationshipText, baseSex, mode);
    const youngerR = callRelationship(_altRelationshipText, baseSex, mode);
    rawResults = [elderR[0], youngerR[0]].filter(Boolean);
```

**补充约定**（建议加为新 §3.3）：

1. 保留 `xb` / `xs` 作为「长幼未知」原子；标准词库对其给**多值**（`f,xb → ['伯父','叔叔']`），由 `rank` 或生日收窄为单值。
2. `code` 的规范形态分两级：**具体级**（`f,ob`，已知长幼）与**收窄级**（`f,xb`，待收窄）。别名 key 默认挂具体级。
3. 规范化降级顺序（三级，必须写死）：
   ```text
   精确 code（f,ob） → 兄弟位折叠（f,xb） → 去长幼标记（f,xb 无 &o/&l）
   ```
   这条三级回退正是把直查命中率从 24.8% 抬到 **66.1%**（1,429 → 3,809 条）的原因，不应留给实现猜。
4. 现有「双路调用 + `altUsed` 收窄」机制等价改写为：`lookup(f,xb)` 返回有序二值 `[年长词, 年幼词]`，`resultCorrector` 的 `age-disambiguated-vs-ref` 分支直接按索引取用，**不再需要第二次 oracle 调用**。

### 2.4 性别维度未定义（342 条 key 依赖它）

`data` 中有 342 个以 `0,`/`1,` 开头的 key，同一路径男女不同词：

```text
1,xb,s → 从男        0,xb,s → 娘家侄子
1,xb,d → 从女        0,xb,d → 娘家侄女
```

实测结论：**只要 code 的兄弟位优先用 `ob/lb/os/ls`，就能完全绕开这个维度**（现有 `pathFinder` 一律用「哥哥/姐姐/弟弟/妹妹」组文本，天然落在 `ob/lb/os/ls` 上）。因此建议明确写死：

- 兄弟位优先 `ob/lb/os/ls`；
- `xb`/`xs` 仅作长幼未知兜底，**不承载性别差异**；若某 code 需要性别区分，落到 `gender` 标记而非新增 `0,/1,` 前缀。

若不做这条约定，实现时必然会在「哥哥的儿子（女性视角）」上踩到词库的空洞。

### 2.5 标准称谓应为 `string[]`，不是 `string`

原文 §2 表格写「标准称谓：词库 `code → string`」，但词库现实是多值（84.3% 条目多标题），且 UI 明确支持多候选并列：

```76:76:src/components/panels/KinshipReview.vue
              <div v-for="(t, i) in (row.relationshipResultText || '').split(' / ')" :key="i">{{ t }}</div>
```

```88:91:src/utils/kinship/uiResult.js
    fixSummary:             buildFixSummary(appliedFixes),
    finalResult:            finalTitle,
    finalResults:           finalResults,
```

**建议**：

- 词库形状改为 `code → string[]`（按优先级排序，首项即推荐展示）；
- `display = alias[code] ?? standard[code][0] ?? null`；
- `finalResults` 保留全集；长度 >1 时打 `multi-result-retained`；
- 引导时**只取 oracle 返回的首项，或返回全部但保证顺序即优先级**——实测 `data.get(k)[0]` 与文本查询结果经常不同（见 §2.1 表），必须规定唯一来源，否则展示词不稳定。

三路引导后的产物体积（5,766 空间）：

| 形态 | 条目 | 原始 | gzip |
|------|------|------|------|
| 仅首标题 | 4,582 | 113 KB | **17.9 KB** |
| 前 3 标题（行式） | 4,582 | 134 KB | 26.5 KB |
| 上游整库 `min.mjs` | — | 60.6 KB | 21.4 KB |

即：**只存首标题时体积与留用上游相当（17.9 vs 21.4 KB gzip）**，多存前 3 项就反超。所以「减体积」不能当卖点，真正收益见 §5。

### 2.6 排行与别名的交互未定义

原文 §3.1 说「别名挂无排行 code，排行序数仍用标准规则生成」，但会撞车：`f,lb` 的 rank 1 出「大叔」、rank 2 出「二叔」；若用户把 `f,lb` 改成「小叔」，rank 2 该显示「小叔」还是「二小叔」？

同时，引导必须处理排行模板：词库有 **39 个带「几」的 key**（`f,ob`→几伯、`f,lb,w`→几婶、`w,f,ob`→妻几伯…），`几` 由 `&\d` 运行时替换为「大/二/三…/小」。实测 **`f,ob&2` 这类 key 本身不存在**，静态词库必须把这 39 条展开成数值变体。

```418:421:src/utils/kinship/pathFinder.js
    const rank = sorted.indexOf(child.memberId) + 1
    const ol = ordinal(rank)
    let text
```

**建议补为 §3.4**：

| 项 | 约定 |
|----|------|
| 排行范围 | `rank ∈ [1, 10]`；11 及以上退化为「数字 + 词根」（与现有 `ordinal(n)` 行为一致） |
| 排行模板 | 39 条「几」模板在构建期展开为 `rank = 1..10` 的具体词，落盘为 `code#rank → title` |
| 别名粒度 | 无 `#` 的别名 = **整组覆盖**（吸收排行，`f,lb` 改名后 rank 2 也叫新名）；带 `#N` 的别名 = 精确覆盖第 N 位，其余保留标准排行 |
| 默认行为 | `f,lb → 小叔` 默认整组覆盖；文档需明说「不会生成『二小叔』」 |

### 2.7 「前」是修饰符还是原子，未定

现「前妻/前夫」走 `pathType==='spouse'` + 文本补全，「前姻亲」走 `pathType==='ex-in-law'` 后统一加前缀：

```275:281:src/utils/kinship/resultCorrector.js
  // 1. 前姻亲（已离婚的子女/兄弟/父辈配偶）
  if (pathType === "ex-in-law" && current.length > 0) {
    current = current.map((r) => "前" + r);
    fixes.push("ex-in-law");
  }
```

原文 §3.2 扩展原子表里没有离异原子。若继续「standard 上加前缀」，别名 `w` 会同时作用于现任与前任（`display = alias['w']` 给「老婆」和「前妻」都套上），是可预见的 bug。

**建议**：新增扩展原子 `ex_w` / `ex_h`（离异配偶），`code` 可被别名独立覆盖；`ex-in-law` 场景同理引入 `ex` 修饰位而非字符串前缀。若坚持字符串前缀，则必须在文档里规定「别名 key 需带 `.ex` 后缀」。

### 2.8 方言预设「只覆盖 display」在 14 条上失效

粤语 mode 仅 72 条，其中 **14 条在通用层无对应 key**：

```text
0,f,xb,d,s → 堂姨甥      通用层无此 key
1,f,xs,d,s → 姑表外甥
0,m,xb,d,s → 姨姨甥
```

在「alias 只覆盖 standard」模型下，standard 为空则覆盖不出任何东西。**建议**允许别名补空：

```text
display = alias[code] ?? standard[code]?.[0] ?? null
```

即别名既是「覆盖」也是「补空」，方言预设可完整落地。顺带说明：现有 `relationship.setMode` 是 overlay 语义（未覆盖 key 回落通用），新方案的别名预设天然保持一致，无需额外机制。

---

## 3. `title_aliases` 落地触及点（原文 §7 覆盖不全）

`kinshipMode` / `kinship_mode` 当前在仓库中出现 **101 次 / 20 个文件**（src 50、tests 21、supabase 30）。新增 `title_aliases` 时以下位置都是**显式字段白名单**，漏一处就静默丢数据：

| 层 | 位置 | 风险 |
|----|------|------|
| DB 列 | `trees` 加 `title_aliases jsonb NOT NULL DEFAULT '{}'` | 参考 `20261206230000_add_marriage_attrs.sql` 写法 |
| **触发器** | `set_trees_updated_at()` 的 `content_changed` 判定 | **最易漏**：只列了 `name / kinship_mode / marriage_policy / user_id`；不加 `title_aliases` 会导致改完别名后 `updated_at` 被回退，云同步与分享都拿旧时间戳 |
| RPC | `push_tree(p_tree jsonb)` 的 UPDATE / INSERT / ON CONFLICT 三支 | 三支都要加，漏一支就是「新建有、更新丢」 |
| Edge Function | `share-tree` 的 `select(...)` 与返回 payload | 不带别名 → 分享端展示与主端不一致 |
| 导出/导入 | `src/services/treeDataExportService.js` | 导出结构需加 `titleAliases`；导入需兼容旧文件缺失 |
| 历史快照 | `src/services/historyService.js` 的 `pushSnapshot` | 快照字段与注释都要加，否则撤销后别名丢失 |
| 同步编排 | `useCloudSync.readFamilyData / persistPulledTree / cloneGraphState` | 三处均为手写字段白名单 |

```314:320:src/composables/useCloudSync.js
  function cloneGraphState() {
    return {
      members:       JSON.parse(JSON.stringify(treeStore.members)),
      relationships: JSON.parse(JSON.stringify(treeStore.relationships)),
      kinshipMode:   treeStore.kinshipMode,
    }
  }
```

```267:274:src/stores/treeStore.js
  function saveTree(id) {
    if (!id) return
    localStorage.setItem(`zu_pu_tree_${id}`, JSON.stringify({
      members:       members.value,
      relationships: relationships.value,
      kinshipMode:   kinshipMode.value,
    }))
  }
```

另有两个产品决策建议现在定：

1. **别名随分享外泄**：分享是只读镜子，别人会看到你的自定义叫法。`hidden_fields` 是否要加一档 `titleAliases`？
2. **`kinshipMode` 迁移语义**：老数据 `guangdong` 是「打开方言预设」还是「一次性灌 72 条别名」？建议后者（灌一次、之后可编辑），运行时不再读 `mode`。

---

## 4. 一个被漏掉的可删依赖点

原文只说「`pathFinder` 改产出原子链」，但没交代 `UIResult.pathText` 的归宿。现状是 `pathText` 直接复用上游中文链，且被 UI 当作「推导路径」展示并按其长度排序：

```68:70:src/components/panels/KinshipReview.vue
        <el-table-column label="推导路径" prop="pathText" width="130">
          <template #default="{ row }">
            <span class="kr-path">{{ row.pathText }}</span>
```

自研后 `relationshipText` 应删除，但路径展示不能丢。**建议**：加一张 `原子 → 中文标签` 静态表（`f→爸爸`、`ob→哥哥`…），由原子链生成 `pathText`。成本 10 行，顺带让调试字段彻底脱离上游。

同时，`pathFinder.js` 的深度常量现在是照抄上游词条边界：

```58:64:src/utils/kinship/pathFinder.js
 * relationship.js 词条边界：
 *   纯父系：m,f×12 均有词条，实用上限取 5
 *   含母系：m,f,f,f,f（depth 5）开始返回 []，取 4
```

自研后这两个常量应改由「自有词库覆盖到哪 + UI 是否可读」决定，建议在文档中显式声明新依据。

---

## 5. 收益校准（影响做不做的判断）

| 维度 | 现状 | 自研后 | 判断 |
|------|------|--------|------|
| 打包体积 | 21.4 KB gzip（+1.1 KB mode） | ~17.9 KB gzip（仅首标题） | **基本持平**，不能当卖点 |
| 查询性能 | ~5.1 ms/次 | ~14 ns（Map 直查） | **三个数量级**，真实大赢 |
| 加载耗时 | ~268 ms | 近乎 0（静态数据） | 明显改善 |
| 大家谱分块 | `useKinshipTitles` 必须 30 条一跳 | 可退化为同步计算 | 代码可简化 |
| 可维护性 | 受上游 depth 边界与词形约束 | 自有词库 + 别名层 | 主要战略收益 |
| 依赖性 | 生产依赖 MIT 库 | 生产零依赖（仅 oracle） | 明确收益 |

结论：**这不是体积优化，是性能 + 可维护性 + 别名能力的三重投资**。如果目标只是「去掉依赖」，收益/成本比偏低；如果目标包含「家谱级自定义称谓」，则收益成立。

---

## 6. 建议补进原文的两节

### 6.1 验收 harness（可机器验证）

原文 §4.2 的「生成器能发出的 code 均可查到」方向正确，但需落成两件事：

1. **空间枚举测试**：以 `ANCESTOR_DEPTH` 为参数生成全部可达 code（当前 5,766 条），按段数设阈值断言覆盖率，失败清单直接打印并落盘。现有 `tests/kinship` 的 202 条用例覆盖不到长尾，不能作为唯一验收。
2. **差分测试**：同一批用例同时跑自有流水线与 `relationship.js` oracle，断言 `finalResult` 相等；不等项进白名单（如 `f,f,xs,s` 这类上游靠规则引擎而非 key 命中的，允许自有词库给出不同但更合理的结果）。

### 6.2 词库构建产物规范

不要交付「一份 JSON」，交付三件套：

```text
scripts/build-kinship-lexicon.mjs   生成脚本（原子表 + 深度边界 + 排行上限为参数）
src/data/kinship-lexicon.json       产物（code → string[]）
docs/kinship-lexicon-report.md      报告（覆盖率、缺口清单、排行展开数）
```

另外：`relationship.js` 为 MIT，若产物派生于其数据，仓库内保留 LICENSE 与归属声明仍属必要。

---

## 7. 修订后的原文改动清单（可直接照改）

| 原文位置 | 改动 |
|----------|------|
| §2 表格「标准称谓」 | `code → string` 改为 `code → string[]`，并补 `display` 取值规则 |
| §3.1 | 补 `xb`/`xs` 为长幼未知原子；补三级规范化降级顺序 |
| §3.2 | 新增 `ex_w` / `ex_h` 离异原子，或声明「前缀方案 + key 后缀」 |
| §4.1 | 明确「仅取 oracle 首项或有序全量」，禁止混用 `data.get(k)[0]` 与文本查询 |
| §4.2 | **整节重写**：展开并列 key → 三路取词（规范化 → 直查 → 文本兜底）+ 按段数覆盖率阈值 |
| §4.3 | 长幼配对保留（实测 11,046 对、0 冲突，可直接固化），但补充「39 个几模板展开」 |
| §5.1 | 补别名粒度（整组覆盖 vs `#N` 精确覆盖）与排行交互 |
| §5.2 | 允许别名补空（`alias ?? standard?.[0] ?? null`），使 14 条方言独占条目可落地 |
| §7 | 补触发器、RPC 三支、Edge Function、导出导入、历史快照、`useCloudSync` 三处白名单 |
| 新增 §8 | 验收 harness + 词库构建三件套 |

---

## 8. 复现命令

```bash
# 覆盖率与缺口（直查 / 折叠规范化 / 文本兜底 三路）
node scripts/kinship-coverage.mjs

# 词库产物体积
node scripts/kinship-coverage.mjs --measure-size

# 现有回归（仅 202 条，不能替代空间枚举）
npx vitest run tests/kinship
```

> 上述脚本已入库（`scripts/kinship-coverage.mjs`），可随时复跑核对；正式实施时应按 §6.2 并入 `build-kinship-lexicon.mjs`。
