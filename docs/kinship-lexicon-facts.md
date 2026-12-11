# 称谓词库与查词链路：实测事实

> 本文只记录**仓库现状与实测数字**，不含设计方案、倾向与路线图。
> 采集时间：2026-12-11（补齐侄辈/姻亲空白、合并扩展原子、修正 `ex_step_*` 与空串命中之后）。数据来源：当前工作区 + `relationship.js@1.2.9`。
> 每条结论都附测量口径，便于复现。凡标注「规则」的条目，均已被代码或测试强制，不是意图。

---

## 1. 词库产物构成

`src/data/kinship-lexicon.json`（**唯一词库，手维资产，无合成步骤**）：

维护形态为**一键一行**，由 `npm run kinship:format` 保证幂等：脚本只做「删空串 / 去键内重复 / 删清空后的键」三类无损整理，不合成任何称谓，key 顺序原样保留（当前 BFS 顺序的 brotli 比字典序小 5.2%，排序会让产物变大）。

| 指标 | 数值 |
|---|---|
| 文件大小 | 7,463,671 B（39,088 行） |
| key 总数 | 39,085 |
| 其中可被原子解析的 key（不含 `[ ]` 集合语法） | 39,073 |
| 称谓值总条数 | 271,643 |
| 含扩展原子的 key | 95 |
| 最长 key | 18 段（`w,f,f,f,f,f,f,f,f,f,f,f,f,xs,s,s,s&o,w`） |

> 口径变更：2026-12-11 之前为 40,325 键 / 282,784 称谓。差额来自格式化器删除 **1,240 条值为 `[""]` 的排行榜键**（本就不被 `hasDisplayableTitle` 认作命中）与 **2,680 个键内的重复标题**。两者都不改变任何查询结果，`tests/kinship` 259 项全绿即为证据。

key 构成（三类互斥，相加等于总数）：

| 类别 | 数量 |
|---|---|
| 带 `#N` 排行 | 3,880（388 基 × 10 档） |
| 带 `&o/&l` 长幼修饰 | 22,109 |
| 纯 code（无修饰后缀） | 13,096 |

方言库仍是脚本产物，且**不含扩展原子**（`scripts/build-kinship-dialect-lexicons.mjs`）：

| 文件 | key 数 | 含扩展原子 |
|---|---|---|
| `src/data/kinship-lexicon-north.json` | 14 | 0 |
| `src/data/kinship-lexicon-guangdong.json` | 72 | 0 |

覆盖率基线（生成器删除前最后一次运行，`docs/kinship-lexicon-report.md`）：按 `config.js` 深度参数枚举可达 code 17,352 条，历次三路取词并集 12,927（74.5%）。该报告是历史快照，不再自动更新；当前词库已手维补齐多轮，实际覆盖高于该数。

---

## 2. 扩展原子存在哪里

`adopt_* / step_* / ex_* / partner` **就在词库 JSON 里**，与核心词条同表，共 95 条 key；其中 90 条是纯 code，5 条带长幼修饰。

| 类别 | 条数 | 词库中的 key |
|---|---|---|
| 领养 | 17 | `adopt_s` `adopt_d` `adopt_f` `adopt_m` `adopt_f,step_w` `h,ob,adopt_s` `h,lb,adopt_s` `h,ob,adopt_d` `h,lb,adopt_d` `w,ob,adopt_s` `w,lb,adopt_s` `w,ob,adopt_d` `w,lb,adopt_d` `adopt_f,ob,ex_w` `adopt_f,lb,ex_w` `adopt_f,os,ex_h` `adopt_f,ls,ex_h` |
| 继亲 | 11 | `f,step_w` `m,step_h` `w,step_s` `w,step_d` `h,step_s` `h,step_d` `m,m,step_h` `f,f,step_w` `f,f,step_h` `f,m,step_h` `m,f,step_w` |
| 离异 | 56 | `ex_w` `ex_h` `s,ex_w` `d,ex_h` `ob,ex_w` `lb,ex_w` `os,ex_h` `ls,ex_h` `ob,s,ex_w` `lb,s,ex_w` `h,s,ex_w` `s,s,ex_w` `s,d,ex_h` `f,ob,s,ex_w` `f,ob,s&o,ex_w` `f,xb,s&o,ex_w` `f,ob,s&l,ex_w` `f,lb,s&l,ex_w` `f,lb,s,ex_w` `f,lb,s&o,ex_w` `f,os,s,ex_w` `f,ls,s,ex_w` `f,ob,ex_w` `f,lb,ex_w` `f,os,ex_h` `f,ls,ex_h` `m,ob,ex_w` `m,lb,ex_w` `m,os,ex_h` `m,ls,ex_h` `m,f,ob,ex_w` `m,f,lb,ex_w` `m,f,os,ex_h` `m,f,ls,ex_h` `f,f,ob,ex_w` `f,f,lb,ex_w` `f,f,os,ex_h` `f,f,ls,ex_h` `h,ob,ex_w` `h,lb,ex_w` `h,ob,s,ex_w` `h,lb,s,ex_w` `h,os,ex_h` `h,ls,ex_h` `h,f,ob,ex_w` `h,f,lb,ex_w` `h,f,os,ex_h` `h,f,ls,ex_h` `w,ob,ex_w` `w,lb,ex_w` `w,os,ex_h` `w,ls,ex_h` `w,f,ob,ex_w` `w,f,lb,ex_w` `w,f,os,ex_h` `w,f,ls,ex_h` |
| 前继 | 5 | `f,ex_step_w` `m,m,ex_step_h` `m,ex_step_h` `m,f,ex_step_w` `f,f,ex_step_w` |
| 伴侣 | 6 | `partner` `f_partner` `m_partner` `f,f_partner` `f,f,f_partner` `m,f,f_partner` |

带长幼修饰的 5 条全部是 `ex_w` 叶：`f,ob,s&o,ex_w` `f,xb,s&o,ex_w` `f,ob,s&l,ex_w` `f,lb,s&l,ex_w` `f,lb,s&o,ex_w`。

词库加载无任何拼接：`src/utils/kinship/lexicon/load.js` 直接 `import` 该 JSON 并整体返回，不存在第二份词表、不存在覆盖合并。

---

## 2.1 结构不变量（当前词库上的实测结果）

| 不变量 | 结果 |
|---|---|
| `&o ⇒ &l` | **1 例外**：`f,xb,s&o,ex_w` 存在，`f,xb,s&l,ex_w` 缺失 |
| `&l ⇒ &o` | 0 例外（11,054 条全覆盖） |
| `ob ⇔ lb`（逐位置互换） | 双向 0 缺失（各 2,497 对） |
| `os ⇔ ls`（逐位置互换） | 双向 0 缺失（各 2,750 对） |
| 排行完整 10 档 | 388 个排行基，388 个都有 `#1..#10` |
| 槽位双射 | 35,193 条无排行可解析 key ↔ 35,193 个唯一 `(view, chain, mod, leaf)` 组合，0 碰撞 |

`&o` 共 11,055 条、`&l` 共 11,054 条；上述唯一孤儿对应真实查询：`lookupTitles('f,xb,s&l,ex_w')` 返回空，而 `f,xb,s&o,ex_w` 返回 `["前堂嫂"]`。

自身语义例外（不算违例）：`w,step_s` / `w,step_d` / `h,step_s` / `h,step_d` 没有去掉 `w,`/`h,` 前缀的裸键——继子/继女必须指明「相对谁的配偶」。

这些不变量现在由 `npm run kinship:lint` 自动检查（见 §20），不再只写在文档里。

---

## 2.2 五轴结构与压缩实测

每个可解析 key 可无歧义地分解为五个正交轴（**轴序固定为 view → chain → mod → leaf → rank**）：

```
[view,] chain [&o|&l] [,leaf] [#N]
```

| 轴 | 取值 | 规模 |
|---|---|---|
| view（视角） | 无 / `w,` / `h,` | 3 |
| chain（链） | 原子序列 | 4,130 |
| mod（长幼） | 无 / `&o` / `&l` | 3 |
| leaf（配偶叶） | 无 / `w` / `h` / `ex_w` / `ex_h` / `step_w` / `step_h` / `f_partner` | 8（含「无」） |
| rank（排行） | 无 / `#1..#10` | 11 |

chain 字母表 25 个符号 = 12 个核心（`f m h w s d xb ob lb xs os ls`）+ 13 个实际出现过的扩展（`adopt_f adopt_m adopt_s adopt_d step_s step_d ex_w ex_h ex_step_w ex_step_h partner f_partner m_partner`）。`step_w/step_h` 只出现在配偶叶，从不出现在 chain 里。

**往返校验**：39,073 条可解析 key 全部可由五轴按上式重建，**0 错**。
`code.js` 层 `parseCode → serializeCode` 对 35,193 条无排行 key 同样 **0 错**；`f,xb,s&o,step_w` / `f,xb,s&o,f_partner` / `f,xb,s&o,ex_step_w` 等 7 个含扩展配偶叶的样例也全部往返一致。

**槽位是双射的**：非排行 key 共 35,193 条，而 (view, chain, mod, leaf) 唯一组合也恰好是 35,193 个 → 每个槽位**恰好一个**称谓数组，没有两条非排行 key 落到同一槽位。排行是纯附加轴（3,880 = 388 基 × 10 档）。

**压缩**（brotli quality 11，量化到字节；五轴形态固定为 `{ chain: { "view|mod|leaf": { rank|"0": titles } } }`）：

| 形态 | brotli |
|---|---|
| 扁平 `key → titles` | 153,612 |
| 五轴 `chain → view+mod+leaf+rank → titles` | 106,058（**-31.0%**） |

收益全部来自 brotli 上下文（标题文本本身与键结构无关），raw 体积几乎不降。

**分片实测**（分片一律变差）：

| 切法 | brotli 合计 | 对比整体 |
|---|---|---|
| 不切 | 106,058 | — |
| 按链深 1-4 / 5-6 / 7-8 / 9-10 / 11+ | 111,504 | +5.1% |
| 按首原子（23 种） | 112,182 | +5.8% |
| 按 view（self / w / h） | 126,873 | +19.6% |

结论：分片适合**分载**（按需加载），不适合**存储**。深度分载边界见 §2.3。

---

## 2.3 深度分载基线

按链深切五轴产物（每次只加载所需层）：

| 链深 | chains | 该层 key 数 | brotli |
|---|---|---|---|
| 1-4 | 334 | 4,288 | 14,332 |
| 5-6 | 1,123 | 10,265 | 48,518 |
| 7-8 | 1,253 | 9,016 | 28,092 |
| 9-10 | 700 | 8,152 | 13,222 |
| 11+ | 720 | 8,592 | 7,340 |

chain 深度分布：1:23 / 2:38 / 3:85 / 4:188 / 5:453 / 6:670 / 7:758 / 8:495 / 9:429 / 10:271 / 11:529 / 12:45 / 13:41 / 14:41 / 15:32 / 16:32。

即首屏只需 1-4 层的 14.0KB 即可覆盖 1-4 代家谱的全部查询（该层含 4,288 条 key）。

---

## 2.4 同标题聚类（反查索引，非存储结构）

| 指标 | 数值 |
|---|---|
| 不同首标题 | 7,610 |
| 多 key 组 | 3,397 |
| 落在多 key 组的 key | 34,872（86.5%） |
| `title → codes` 反查表 brotli 体积 | 49,547 |
| 运行时重建耗时 | 4.5 ms |

同标题聚类**不可压缩**：7,610 个标题承载 39,085 条路径是真实语义塌缩（平均 5.3 条 key 共享 1 个首选称谓），不是冗余。它是查询索引（`resultCorrector.js` 用它做长幼配对），不能当存储去重手段。

变体实测：把 `title → codes` 的 code 去掉 `#N` 后 brotli 48,807；进一步去掉 `&o/&l` 后 41,647，但会丢失长幼配对能力。

---

## 3. 历史遗留：手工扩展集曾覆盖过的 8 个 key

扩展集合并入 JSON 时采用**覆盖语义**。以下 8 条的原核心值被替换，原值已不存在于仓库：

| key | 旧核心值（已废弃） | 现值 |
|---|---|---|
| `ob` | `["哥哥","哥","胞兄"]` | `["哥哥"]` |
| `lb` | `["弟弟","弟","胞弟"]` | `["弟弟"]` |
| `os` | `["姐姐","姐","胞姐"]` | `["姐姐"]` |
| `ls` | `["妹妹","妹","胞妹"]` | `["妹妹"]` |
| `xb` | `["兄弟","亲兄弟","同胞兄弟"]` | `["哥哥","弟弟"]` |
| `xs` | `["姐妹","亲姐妹","同胞姐妹"]` | `["姐姐","妹妹"]` |
| `lb#1` | `["大弟"]` | `["弟弟"]` |
| `ls#1` | `["大妹"]` | `["妹妹"]` |

复现：`lookupTitles('xb')` → `["哥哥","弟弟"]`。

---

## 4. 查词入口的实际顺序

`src/utils/kinship/lookup.js` 的 `lookupTitles(code, { rank })`：

1. `lookupExactLadder`：按 `normalizeLevels` 三级规范化依次直查（精确 → 非末位 `ob/lb→xb`、`os/ls→xs` → 去 `&o/&l`）；带 rank 时先试 `code#rank`。命中判据是 `hasDisplayableTitle`：词条至少要有一个**非空白**字符串。
2. 未命中且 code 为**单原子扩展**，直接返回空（不折价）。
3. `tryFoldExtAtoms`：仅 `adopt_*` 逐段替换为核心原子，再重走步骤 1；含 `step_*/ex_*/partner` 的链整体不折。
4. 折价结果过 `applyFoldGuards`（剔除「自己/我/本人」，清空则放弃）与 `isDirectionCollapse`（拦 `adopt_s,f → s,f` 这类方向塌缩）。

实测行为：

| code | 结果 | fixes |
|---|---|---|
| `adopt_s` / `adopt_d` / `adopt_f` / `adopt_m` | 养子 / 养女 / 养父 / 养母 | — |
| `adopt_s,s` / `s,adopt_s` | 孙子 | `ext-atom-fold` |
| `adopt_s,d` / `s,adopt_d` | 孙女 | `ext-atom-fold` |
| `f,ob,adopt_s` | 堂兄弟 | `ext-atom-fold` |
| `f,ob,s,adopt_s` | 堂侄 | `ext-atom-fold` |
| `adopt_f,f` / `f,adopt_f` | 爷爷 | `ext-atom-fold` |
| `adopt_f,ob` | 伯父 | `ext-atom-fold` |
| `f,adopt_f,ob` | 伯公 | `ext-atom-fold` |
| `f,step_w` / `f,w` | 继母 / 妈妈 | — |
| `w,f` / `f,ob,w` | 岳父 / 伯母 | — |
| `w,step_w,f` / `adopt_s,f` / `adopt_f,s` / `w,step_s,f` | 空（`beyondLexicon: true`） | — |
| `f,f,f,ob#1` / `f,f,f,ob#3` | 空（`beyondLexicon: true`，回退到无排行键） | — |
| `ex_step_w`（单原子） | 空（`beyondLexicon: true`） | — |
| `m,ex_step_h` | 前继父 | — |

**折价对位置不敏感**：`adopt_*` 出现在链首、中段、末位，只要不是单原子，一律折价。

**微基准**（`vite-node`，10 万次）：普通 code 0.40 µs/次；走折价的 `adopt_s,s` 1.31 µs/次；`ex_step_*` 整链直查 0.34 µs/次。裸属性访问 `L['f,ob']` 为 0.008 µs/次，`normalizeLevels` 本身 0.43 µs/次。

---

## 5. 原子表、修饰符与折价规则（现状规则）

### 5.1 核心原子（`src/utils/kinship/atoms.js`）

| 原子 | 含义 |
|---|---|
| `f` / `m` | 父 / 母（亲生） |
| `h` / `w` | 夫 / 妻（存续婚姻） |
| `s` / `d` | 子 / 女（亲生） |
| `xb` / `ob` / `lb` | 兄弟（长幼未知） / 兄 / 弟 |
| `xs` / `os` / `ls` | 姐妹（长幼未知） / 姐 / 妹 |

扩展原子（`ExtAtom`，15 个）：`step_w/h` `step_s/d` `adopt_f/m` `adopt_s/d` `ex_w/h` `ex_step_w/h` `partner` `f_partner` `m_partner`。其中 11 个在 `NON_FOLDABLE_EXT`（除 4 个 `adopt_*` 外全部），`EXT_ATOMS` = `Object.keys(FOLDABLE_TO_CORE) ∪ NON_FOLDABLE_EXT` 共 15 个，故 `isExtAtom('ex_step_w')` 为 `true`。

### 5.2 `&o/&l` 只能挂在「最后一个非配偶原子」上（代码 + 实测）

数据实测（22,109 条含修饰符的 key）：

| 检查项 | 结果 |
|---|---|
| 修饰符落在配偶原子上 | **0** |
| 修饰符之后还有非配偶原子 | **0** |
| 修饰符之后是什么 | 码尾 11,296 / `,w` 9,452 / `,h` 1,356 / `,ex_w` 5 |
| 同时含 `&` 与 `#N` | **0** |

因此 `f,xb,s&o`（堂哥）、`f,xb,s&o,w`（堂嫂）、`f,xb,s&o,ex_w`（前堂嫂）合法；`f,xb&o`、`f,xb,s&o,s` 不存在。

`code.js` 的 `serializeCode` 按 `SPOUSE_ATOMS` 跳过尾部配偶原子再挂修饰符。`SPOUSE_ATOMS` 现覆盖 11 个：`w h ex_w ex_h step_w step_h ex_step_w ex_step_h partner f_partner m_partner`——缺任何一个都会让 `f,xb,s&o,step_w` 被重建为 `f,xb,s,step_w&o`。

### 5.3 折价只对 `adopt_*`，按关系性质而非位置判定

`fold.js`：`FOLDABLE_TO_CORE = {adopt_f→f, adopt_m→m, adopt_s→s, adopt_d→d}`；`NON_FOLDABLE_EXT = {step_w, step_h, step_s, step_d, ex_w, ex_h, ex_step_w, ex_step_h, partner, f_partner, m_partner}`。

实测依据：

```
adopt_f,f → f,f → 爷爷    ✓ 养父之父即爷爷
adopt_s,s → s,s → 孙子    ✓ 养子之子即孙子
adopt_f,s → f,s → 空      ⚠ 词库无 f,s（「养父之子」无通用称谓）
f,step_w  → f,w → 妈妈    ✗ 继母被抹成生母
w,step_s  → w,s → 儿子    ✗ 继子被抹成亲子
ex_w,f    → w,f → 岳父    ✗ 离异后姻亲关系解除
```

三条护栏（`fold.js`）：

1. 单原子扩展**不折价**（否则 `adopt_s` → 儿子）。
2. 折价结果剔除「自己/我/本人」，清空则放弃。当前词库**没有任何**值为「自己/我/本人」的 key，故这条护栏在现数据上不会触发，只对上游兜底文本生效。
3. 方向塌缩直接拦：`adopt_s,f`、`w,step_s,f` 这类「下行 + 上行」两段链折成 `s,f` 视为非法。

### 5.4 排行

`config.js`：`RANK_MAX = 10`，`ORDINAL = 大/二/…/十`，`ordinalLabel(rank)` 超过 10 返回数字字符串。词库对 388 个排行基全部展开 `#1..#10`，**不存「几」模板**。其中 352 个基十档同值（高代际旁系不排长幼），占 3,520 个键，压缩机会见 §20。

`lookupTitles` 带 rank 的行为实测：

| 调用 | 结果 | matchedCode |
|---|---|---|
| `('f,ob', rank=2)` | 二伯 | `f,ob#2` |
| `('ob', rank=1)` | 大哥 | `ob#1` |
| `('f,ob', rank=11)` | 伯父（回退无排行键） | `f,ob` |
| `('f,f,f,ob', rank=1)` | 伯曾祖父（`#1` 值为 `[""]`，跳过） | `f,f,f,ob` |

---

## 6. `adopt_* ↔ 核心原子` 逐位替换实测

对 35,193 条无排行、无括号 key，逐位把 `f/m/s/d` 换成 `adopt_*`，共 232,095 组对照（判据为首选称谓）：

| 替换结果 | 数量 |
|---|---|
| 称谓相同 | 1 |
| 称谓不同（两侧都有词） | 16 |
| 替换后的组合不存在 | 232,078 |

那 16 条「不同」全部列在这里：

```
f(爸爸)↔adopt_f(养父)                        m(妈妈)↔adopt_m(养母)
s(儿子)↔adopt_s(养子)                        d(女儿)↔adopt_d(养女)
h,ob,s(夫侄)↔h,ob,adopt_s(夫养侄)            h,lb,s(夫侄)↔h,lb,adopt_s(夫养侄)
h,ob,d(夫侄女)↔h,ob,adopt_d(夫养侄女)        h,lb,d(夫侄女)↔h,lb,adopt_d(夫养侄女)
w,ob,s(妻侄)↔w,ob,adopt_s(妻养侄)            w,lb,s(妻侄)↔w,lb,adopt_s(妻养侄)
w,ob,d(妻侄女)↔w,ob,adopt_d(妻养侄女)        w,lb,d(妻侄女)↔w,lb,adopt_d(妻养侄女)
f,ob,ex_w(前伯母)↔adopt_f,ob,ex_w(前养伯母)  f,lb,ex_w(前婶婶)↔adopt_f,lb,ex_w(前养婶婶)
f,os,ex_h(前大姑丈)↔adopt_f,os,ex_h(前养大姑丈)  f,ls,ex_h(前小姑丈)↔adopt_f,ls,ex_h(前养小姑丈)
```

唯一「相同」是 `f,step_w` ↔ `adopt_f,step_w`，两者都是「继母」——养父的继妻与生父的继妻在称谓层同词，属数据事实。

除这些成对条目外，词库中不存在任何 `adopt_*` 组合词条，替换后一律为空。

---

## 7. 组合数上限

以 35,193 条无排行、无括号 key 为基数，把每个位置替换为对应扩展原子（`f/m/s/d`→对应 `adopt_*`；`w/h`→`step_*`、`ex_*` 等）：

| 替换集合 | 组合数 | 倍数 |
|---|---|---|
| 仅 `f/m/s/d → adopt_*` | 18,468,044 | ×524.8 |
| 再加 `w/h → step_*` | 46,121,996 | ×1,310.5 |
| 再加 `ex_*` / `partner` | 86,079,100 | ×2,445.9 |

口径：按每条 key 各位置的可替换选项数连乘后**求和**（`adopt` 2 选、`w/h` 再加 step 为 2 选、再加 ex 为 3 选）。

---

## 8. 等价类匹配 vs 归一化单次命中（性能）

在 39,073 条正则（把非末位 `s/d` 写成 `[s|adopt_s]`）上做全表匹配，对比「先归一成代表元再哈希」：

| 实现 | 单次查询 | 相对成本 |
|---|---|---|
| 正则扫全表（最坏情况：无命中） | 10,114 µs | ~120,000× |
| 归一 + 哈希 | 0.084 µs | 1× |

测法：无命中 code `w,f,ob,s&l,ex_w` 必然扫完全表，重复 20 次取中位数。`calcAllTitles` 对全树每人都要调一次，故等价类正则方案不可用。

---

## 9. 真实需求规模（示例树扫描）

口径：`buildSampleData(4, size, {seed, includeFolk:true})`，11 个种子 × 30/40/50 人 + 唐朝示例树，`calcAllTitles` 收集全部 `relationCode`，再用 `lookupTitles` 判空。

| 口径 | 不同 code | 含扩展 code | 扩展缺失 | 全部空白 |
|---|---|---|---|---|
| 仅首个成员作基准 | 21 | 6 | **0** | **0** |
| **每个成员都作基准** | 424 | 123 | **7** | **7** |

扩展 code 的类别分布（全部成员作基准）：`adopt` 61、`ex` 48、`step` 6、`partner` 4、`ex_step` 4；缺失 7 条全部是 `ex`。

缺失明细（全部 7 条，均为「配偶方 + 离异 + 长幼修饰」组合）：

```
w,f,ex_w×5          h,f,ex_w×2          w,f,ob,s&l,ex_w×6
m,f,lb,s&l,ex_w×2   w,f,ob,s&o,ex_w×2   h,f,ob,s&o,ex_w×4   f,f,lb,s&o,ex_w×4
```

`w,f,ex_w` / `h,f,ex_w` 即「前岳父 / 前公公」——词库连无修饰的 `f,ex_w`（前父）都不存在，属「离异配偶的父母」这一整类空白。

全部 7 条空白按段数：3 段 2、5 段 5。补写前同一口径为 108 条空白（2 段 1、3 段 66、4 段 36、5 段 5），其中 ≤4 段的 103 条集中在**兄弟的子女及其配偶**（`ob,s,w`、`ob,d,h`、`h,ob,s` 一类）——本轮已按此补齐 120 条，故该类现为 0。

### 9.1 性别镜像不对称（数据事实）

`ex_*` 系列只补了「男系 + 前妻」一侧。把末位人物原子与配偶叶同时翻转（`s↔d`、`ob↔os`、`w↔h`、`ex_w↔ex_h`）后，60 条 `ex_*` key 中 **14 条无镜像**：

```
f,ob,s,ex_w   f,ob,s&o,ex_w  f,xb,s&o,ex_w  f,ob,s&l,ex_w  f,lb,s&l,ex_w
f,os,s,ex_w   f,lb,s,ex_w    f,lb,s&o,ex_w  f,ls,s,ex_w    ob,s,ex_w
lb,s,ex_w     h,ob,s,ex_w    h,lb,s,ex_w    h,s,ex_w
```

即 `f,ob,s,ex_w`（前侄媳）有，`f,ob,d,ex_h`（前侄女婿）无；`ob,s,ex_w` 有，`os,d,ex_h` 无。14 条无镜像者全部集中在「侄辈 + 前配偶」这一族；叔伯/姑舅辈是齐的（`f,ob,ex_w` ↔ `f,os,ex_h`、`m,ob,ex_w` ↔ `m,os,ex_h`、`w,f,ob,ex_w` ↔ `w,f,os,ex_h` 均成对）。

同理 `step_*` 只补了 12 条，且不成对的两处是：`f,f,step_h`（继祖父）有而 `m,m,step_w` 无；`adopt_f,step_w` 有而 `adopt_m,step_h` 无。`f,step_w` ↔ `m,step_h`、`f,f,step_w` ↔ `m,m,step_h`、`m,f,step_w` ↔ `f,m,step_h` 这三对是齐的。

---

## 10. 命中层级分布（精确命中占比）

同一批 code 按 `normalizeLevels` 候选中**首次命中**的位置分级（严格口径：`[""]` 不算命中；规范化全空但折价命中单列）：

| 口径 | 第 0 级（原样） | 第 1 级（兄弟折叠） | 第 2 级（去 `&`） | 折价命中 | 全空 | 原样命中占命中比 |
|---|---|---|---|---|---|---|
| 仅首个成员作基准 | 19 | 0 | 0 | 2 | 0 | 90.5% |
| 每个成员都作基准 | 257 | 85 | 27 | 48 | 7 | **61.6%** |

即：大样本下**38.4% 的命中依赖规范化降级或扩展折价**，第 1 级（非末位 `ob/lb→xb`）是主力，折价次之（48 条**全部**含 `adopt_*`，其中 29 条以 `adopt_f` 开头——即「养父的亲属」整族）。

第 1 级命中的典型 code：`f,lb,d&l`、`f,lb,s&l`、`f,lb,s&l,w`、`w,f,ob,d&l`、`h,f,ob,d&o,h`。

折价命中的 48 条全量：

```
adopt_f,f  adopt_f,m  adopt_f,ob  adopt_f,os  adopt_f,lb  adopt_f,ls
adopt_f,ob,w  adopt_f,lb,w  adopt_f,os,h  adopt_f,ls,h
adopt_f,ob,s&o  adopt_f,ob,s&o,w  adopt_f,ob,s,s  adopt_f,ob,s,d
adopt_f,lb,s&o  adopt_f,lb,s&o,w  adopt_f,lb,s,s  adopt_f,lb,s&l  adopt_f,lb,s&l,w
adopt_f,ob,d&o  adopt_f,ob,d&o,h  adopt_f,ob,d&l  adopt_f,ob,d&l,h  adopt_f,lb,d&l
adopt_f,ob,adopt_d&o  adopt_f,lb,adopt_s&l  adopt_f,os,s&o  adopt_f,os,s&l
adopt_f,os,d&o  s,adopt_s  s,adopt_d  ob,adopt_s  ob,adopt_d  lb,adopt_s  lb,adopt_d
f,ob,adopt_s&o  f,ob,adopt_s&l  f,ob,adopt_d&o  f,lb,adopt_s&l  f,lb,adopt_d&o
f,f,ob,adopt_d&o  f,f,lb,adopt_s&l  m,lb,adopt_s&o  m,lb,adopt_s&l
h,f,ob,adopt_s&l  h,f,ob,adopt_d&l  w,f,ob,adopt_s&l  w,f,ob,adopt_d&o
```

### 10.1 第 1 级为什么必需（形态统计）

产物中（不含 `[ ]`）：

| key 形态 | 数量 |
|---|---|
| 含 `&` 且**非末位**为 `ob/lb/os/ls` | **16** |
| 含 `&` 且**非末位**为 `xb/xs` | 22,043 |
| 不含 `&` 且**非末位**为 `ob/lb/os/ls` | 10,804 |

上游 `relationship.js@1.2.9` 的对应事实：含 `&` 且非末位 `ob/lb/os/ls` 为 **0**，非末位 `xb/xs` 为 22,036。

即「带长幼修饰的旁系」在上游与产物里几乎只用 `xb/xs` 写法。而 `pathFinder` 在有生日时产出 `ob/lb/os/ls`，无生日产出 `xb/xs`，所以带 `&` 的 `ob` 形态必须靠第 1 级折叠才能命中。

### 10.2 折叠目标并非全部存在

需要非末位折叠的 key 共 10,820 条，折叠目标存在且有词的 8,106 条，**缺 2,714 条**。其中 2,560 条是「折叠目标 + `#N`」缺失（例：`f,ob,w#1 → f,xb,w#1` 目标不存在），154 条是无排行的整链缺失。

这不影响这些 key 本身（精确命中在先），只意味着「词库未按折叠闭包补全」。

---

## 11. 数据质量现状

### 11.1 空串排行档（已清理）

2026-12-11 之前，词库里有 1,240 条值为 `[""]` 的排行榜键，全部来自 124 个高代际旁系基础 code（如 `f,f,f,ob`）。成因：这些基础 code 有正文称谓，但排行展开时上游文本查询返回 `[""]`，被按原样写入。

**处理结果**：`npm run kinship:format` 已把这 1,240 条整键删除（删空串后值为空，按「清空即删除」处理）。这**不改变任何查询行为**，因为 `lookupTitles` 原本就用 `hasDisplayableTitle` 把它们判为未命中：

```
删除前：lookupTitles('f,f,f,ob#1')            → standardTitles [], beyondLexicon true
删除后：lookupTitles('f,f,f,ob#1')            → standardTitles [], beyondLexicon true（同一结果）
两种情况：lookupTitles('f,f,f,ob', {rank: 1})  → 伯曾祖父, matchedCode 'f,f,f,ob'
```

`tests/kinship/unit/normalizeFoldLookup.test.js` 用夹具锁住了这一行为，即使以后再有人写回空串条目也不会漏。

### 11.2 键内重复标题（已清理）

删空串的同时，`kinship:format` 还去掉了 2,680 个键内部的重复标题（例：`f,ob,s,d` 原本是 `["堂侄女","堂侄女","堂侄女儿"]`）。去重保留首次出现的顺序，因此 `titles[0]` 语义不变，`resultCorrector.js` 取首标题的逻辑不受影响。称谓总条数 282,784 → 271,643。


即 UI 不再出现空白标题：带 rank 的正常调用会回退到基础 code 的称谓，把 `#1` 当整串查则明确判为「超出词库」。

**当前不可达**：3–6 代 × 60/160/400 人 × 3 种子 + 唐朝树，各取前 10 名成员为基准扫描，命中这类高代际排行键的次数为 **0**；`#N` 形式的 code 在 424 条采样 code 中产出 **0** 条。原因是这些码都是高代际旁系（`f,f,f,ob` 一类），`pathFinder` 的上行深度（`ANCESTOR_DEPTH` 5/4）使其在 6 代内建不出配对排行。这些键已在 §11.1 中删除，不占体积。

| 项目 | 数值 |
|---|---|
| 条目内出现重复标题的 key（清理前） | 2,680 |
| 例 | `f,ob,s,d` → `["堂侄女","堂侄女","堂侄女儿"]` |
| 处理 | 已由 `kinship:format` 去重，见 §11.2 |

---

## 12. 称谓值的冗余度

| 指标 | 数值 |
|---|---|
| 首选称谓非空 | 39,085 |
| 去重后的不同首选称谓 | 7,610 |
| 平均每条不同称谓被多少 key 共享 | 5.3 |
| 共享最多 | `重表伯父`×256、`重表伯母`×256、`重表伯祖父`×172 |

---

## 13. 视角轴覆盖率

以 15,132 条「裸 base code」（不以 `w,`/`h,` 开头、不含括号）为分母：

| 视角 | 有对应 key 的比例 |
|---|---|
| `w,`（以妻为视角） | 14,286（94.4%） |
| `h,`（以夫为视角） | 10,883（71.9%） |

按段数看 `h,` 覆盖率随链深单调上升，短链反而最缺：

| 段数 | `h,` 覆盖 |
|---|---|
| 1 | 8/61（13%） |
| 2 | 37/170（22%） |
| 3 | 95/396（24%） |
| 4 | 218/799（27%） |
| 5 | 596/1,749（34%） |
| 6 | 1,233/2,067（60%） |
| 7 | 1,359/1,854（73%） |
| 8 | 1,276/1,758（73%） |
| 9 | 1,325/1,476（90%） |
| 10 | 1,342/1,380（97%） |
| 11-16 | 98–100% |

缺 `h,` 版的典型是 `f,ob#1..#10`（只有 `w,f,ob#N`，没有 `h,f,ob#N`），共 4,249 条裸 base 无 `h,` 版。

---

## 14. 原子链在拼装时即已确定（代码位置）

三处决策点均直接读取事实对象，不依赖词库：

| 场景 | 函数 | 依据 |
|---|---|---|
| 亲子**下行** | `atoms.js:childAtom(gender, adopted)` | `child.isAdopted`，由 `buildChildrenByParentId` 写入 `ADOPTED_TYPES.has(r.relationType)` |
| 亲子**上行** | `parentAtoms.js:resolveUpFather/resolveUpMother` | `parentsByChildId` 的 `father/mother/adoptiveFather/adoptiveMother` 四个槽位 |
| 配偶叶 | `pathFinder.js:spouseLeafAtom` | `sp.isDivorced` / `sp.isPartner` / `stepInfo`（继亲判定） |

因此 `f,ob,w`、`f,ob,ex_w`、`f,ob,step_w` 是三条由不同事实产生的不同 code，不是同一 code 的多种可能。

实测产出样例：

```
h,step_s   | child   | 严泰杰 > 严仁辉
f,step_w   | in-law  | 严泰杰 > 程佳菁
f,f,step_w | in-law  | 严仁鹏 > 严泰杰 > 程佳菁
```

配偶叶继承锚点的 `&o/&l`（`pathFinder.js` 的 `inheritedMark`），因此 `f,xb,s&o,w` 与 `f,xb,s&o,ex_w` 都会出现；但**锚点带长幼 + 配偶叶为 `step_*`/`f_partner`/`m_partner`/`ex_step_*` 的 code 在 11 种子 × 30–80 人的扫描中从未产出**（0 例），`&o/&l` + 配偶叶扩展的产出同样是 0 例。

### 14.1 序列化已覆盖全部配偶叶（规则）

`serializeCode` 按 `SPOUSE_ATOMS`（11 个，见 §5.2）跳过尾部配偶原子再挂修饰符。7 个含扩展配偶叶的往返样例全部一致：

```
f,xb,s&o,w         → f,xb,s&o,w          ✓
f,xb,s&o,ex_w      → f,xb,s&o,ex_w       ✓
f,xb,s&o,step_w    → f,xb,s&o,step_w     ✓
f,xb,s&o,f_partner → f,xb,s&o,f_partner  ✓
f,xb,s&o,m_partner → f,xb,s&o,m_partner  ✓
f,xb,s&o,ex_step_w → f,xb,s&o,ex_step_w  ✓
f,xb,s&l,ex_step_h → f,xb,s&l,ex_step_h  ✓
```

### 14.2 `ex_step_*` 已是正式扩展原子（规则）

`atoms.js` 的 `ExtAtom`、`NON_FOLDABLE_EXT` 都含 `ex_step_w/ex_step_h`，`EXT_ATOMS` 由两者派生，故 `isExtAtom('ex_step_w')` 为 `true`——单原子 `ex_step_w` 走「单原子扩展不折价」守卫，返回 `beyondLexicon: true` 而不是被误折成 `ex_w`。

词库侧现有 5 条 `ex_step` 链：`f,ex_step_w`（前继母）、`m,ex_step_h`（前继父）、`m,m,ex_step_h`（继外祖父）、`m,f,ex_step_w`（前继外婆）、`f,f,ex_step_w`（前继祖母）。

---

## 15. 生父母与养父母共存时的行为

`resolveUpFather` 先查 `father`、再查 `adoptiveFather`，**只返回一个**；两者同时存在时养父被丢弃。

实测数据（生父 + 养父 + 双方祖父，关系类型用 `child` / `adopted_child`）：

```
parentsByChildId(me) = {"father":"bio","mother":null,"adoptiveFather":"adp","adoptiveMother":null}
resolveUpFather(me)  = { id: 'bio', atom: 'f' }

calcTitle(me→me)   code 无（本人）
calcTitle(me→bio)  code f
calcTitle(me→gf)   code f,f
calcTitle(me→adp)  code 无（不可达）
calcTitle(me→gfa)  code 无（不可达）
```

仅保留养父边时行为正常：`我 → (self)`、`养父 → adopt_f`、`养祖父 → adopt_f,f`。

**示例树不覆盖该场景**：11 种子 × 30/40/50 人共 342 条孩子记录，同时具备生父母与养父母的有 **0** 条。即「生养并存」属数据模型允许、但样本未覆盖的组合。

---

## 16. 别名、方言与存储（现状规则）

| 项 | 现状 |
|---|---|
| 别名解析唯一入口 | `resolveDisplay(code, rank, aliases, standardTitles)` |
| 取值优先级 | `alias[code#rank]` → `alias[code]` → `standardTitles[0]` → `null` |
| 无 `#` 的别名 | 整组覆盖（任意 rank 都显示该别名，不生成「二小叔」） |
| 排行范围 | `#1..#10`；≥11 由 `ordinalLabel` 退化为数字 + 词根 |
| 方言库 | `dialectRecommend.js` 只在改别名时按同一 code 取推荐；与标准相同则不展示；**不进运行时查词** |
| 卡片「领」徽标 | 已移除（`FamilyTreeCard.vue` 无 `ft-badge-adopted`） |
| 领养边样式 | 保留：`buildFamilyEdges.paintEdge(isAdopted)` 给虚/异色边 |

`titleAliases` 已贯通（实测位置）：

| 层 | 位置 |
|---|---|
| DB | `supabase/migrations/20261210180000_title_aliases.sql`：新列 + object 约束 + `DROP COLUMN kinship_mode` |
| 触发器 | 同迁移内 `set_trees_updated_at` 的 `content_changed` 含 `title_aliases` |
| RPC | 同迁移内 `push_tree` 三支写入 |
| Edge | `supabase/functions/share-tree/index.ts`：select 与返回 payload |
| 导出/导入 | `src/services/treeDataExportService.js` |
| 历史快照 | `src/services/historyService.js` |
| 同步 / store | `src/services/syncService.js`、`src/composables/useCloudSync.js`、`src/stores/treeStore.js` |
| 本地迁移 | `src/services/storageSchema.js` v5：删 `kinshipMode`、补 `titleAliases`、清空旧历史 |

运行时已无 `relationship.js` import（仅 `scripts/kinship-coverage.mjs` 作 oracle 使用，包在 `devDependencies`）。

---

## 17. 外部素材 `relationship.js@1.2.9` 数据事实

> 素材的客观统计，用于判断「哪些形态可采信、哪些必须自备」。素材特性不代表本项目边界。

| 指标 | 数值 |
|---|---|
| 总 key | 76,362（`dataCount` 同值） |
| 多标题条目 | 64,378（84.3%） |
| 含 `adopt` / `step_` / `ex_` / `partner` | 0 / 0 / 0 / 0 |
| 含 `[ ]` 集合语法 | 172（其中 12 条同时含 `&`） |
| 含 `&` | 22,092 |
| 含 `&` 且非末位 `ob/lb/os/ls` | 0 |
| 含 `&` 且非末位 `xb/xs` | 22,036 |
| 不含 `&` 且非末位 `ob/lb/os/ls` | 836 |
| 以 `0,` / `1,` 开头（性别选择器） | 342 |

`&` 之后的位置分布：码尾 11,284 / `,w` 9,452 / `,h` 1,356 / 其他 0。

**上游的 `[f|m]` 不是通配/等价类。** 172 条 bracket key 中，把每组都取首项展开后的具体 key 在上游存在的有 149 条；与其称谓集合比较：**139 条完全不共享词条**，10 条有共享。例：

```
[f|m],[f|m],f  → ["太老爷"]
f,f,f          → ["曾祖父","曾祖","外曾外毑父","太公","太爷","老太爷","太翁","太爷爷","曾爷爷","公太","佬嗲","祖爷","三世祖"]
```

即上游为「混合情形」单列了词，而非声明二者等价。

**历史构建脚本对 bracket key 的处理**：已删除的 `build-kinship-lexicon.mjs` 只搬入「含 `&`」的上游 key。172 条 bracket key 中 12 条含 `&`，故当前产物里只有这 12 条，另外 160 条从未进入词库。

这 12 条能被 `lookupTitles` 直接命中，但 `parseCode` 会把括号内逗号当分隔符切开，得不到合法原子：

```
'[f|m],[f,xs|m,xb],s&o,w'
  → atoms: ["[f|m]","[f","xs|m","xb]","s","w"], elderMark: "&o"
```

因此凡是依赖 atoms 的下游（`pathSteps` 推导图、`normalizeLevels` 折叠）都拿不到正确分段；仅 `lookupTitles` 的直查一级可以命中，返回：

```
[f|m],[f,xs|m,xb],s&o,w   → ["舅姑姆","姑舅姆"]
[s,w|d,h],f,f,xb,s&o      → ["姻家兄"]
```

**取词陷阱**：`partner` 若走上游文本查询会命中 `["老婆"]`；`data.get('partner')` 为空。`relationship({text:'伴侣'})` 也返回 `["老婆"]`，`relationship({text:'爸爸的伴侣'})` 返回 `["妈妈"]`。故扩展原子不能采信外部文本取词。

---

## 18. 深度与排行常量

`src/utils/kinship/config.js`（`pathFinder` 与枚举脚本共用）：

| 常量 | 值 | 消费方 |
|---|---|---|
| `ANCESTOR_DEPTH.paternal` | 5 | `pathFinder` 上行（无母系跳转） |
| `ANCESTOR_DEPTH.mixed` | 4 | `pathFinder` 上行（含母系跳转） |
| `SIDE_DOWN_DEPTH` | 3 | 枚举/构建 |
| `LINE_DOWN_DEPTH` | 5 | 枚举/构建 |
| `RANK_MAX` | 10 | `ordinalLabel` |

`pathFinder` 的向下 BFS **无深度上限**（`childrenByParentId` 遍历到底），只有上行受限。这也是 §2 中链深可达 16 的原因。

---

## 19. 复现脚本要点

- 词库统计：直接读 `src/data/kinship-lexicon.json`，统计 key 数、`/#\d+/`、`/&/`、空串值、bracket key。
- 五轴往返：按 view → chain → mod → leaf → rank 分解后重建，与 key 逐条比对。
- 压缩对比：`brotliCompressSync(buf, { params: { BROTLI_PARAM_QUALITY: 11 } }).length`；扁平形态直接 `JSON.stringify(全表)`，五轴形态固定为 `{ chain: { "view|mod|leaf": { rank|"0": titles } } }`，两种形态必须用同一序列化，否则差异来自键排序而非结构。
- 查词行为：`import { lookupTitles } from './src/utils/kinship/lookup.js'`，用 `npx vite-node` 运行（ESM + JSON import）。
- 可达空间枚举：`npm run check:kinship-coverage`（`scripts/kinship-coverage.mjs`）。
- 真实需求盘点：`buildSampleData(4, size, { seed, includeFolk: true })` + `calcAllTitles(baseId, members, rels, {})`，过滤 `relationCode`；判空必须走 `lookupTitles`（词库直查会把 `[""]` 当命中）。
- 性能对比：预编译 `RegExp` 全表 `test()` 对比 `L[canon(code)]` 单次取值；测最坏情况时用必然无命中的 code（如 `w,f,ob,s&l,ex_w`），否则提前 return 会低估成本。
- 上游素材统计：先调一次 `relationship({text:'爸爸',sex:1})` 触发惰性加载，再读 `relationship.data`（是 `Map`，需用 `.keys()` / `.get()`）。

---

## 20. 维护流程（改词库时怎么走）

词库是**手维资产**，但形态和结构不变量由脚本强制。三个入口：

| 命令 | 作用 | 何时跑 |
|---|---|---|
| `npm run kinship:format` | 重排为「一键一行」+ 删空串/去重/删清空键 | 手工编辑后 |
| `npm run kinship:format:check` | 只比对，未格式化则退出码 1 | CI |
| `npm run kinship:lint` | 结构不变量体检（`--strict` 把 WARN 也当失败） | 提交前 / CI |
| `npm run test:kinship` | 259 项回归 + `lexiconShape.test.js` 锁住维护形态 | 提交前 / CI |

**`kinship:lint` 的检查分档**：

- **ERROR（必须修）**：值不是非空字符串数组、含空串标题、原子不属于 25 个已知符号、`&o/&l` 挂在非末位非配偶原子、排行越界（> 10）、排行断档、有排行档但缺无排行基础键、未登记的 `[a|b]` 集合语法键。
- **WARN（可疑，人工判断）**：键内标题重复、`ob/lb` 或 `os/ls` 孪生两侧值不同、**代数塌缩**（本代首标题与「少一段」的上一代完全相同）、十个排行档完全同值。
- **INFO**：体积、行数、key/称谓总数、排行基数量、孪生差异数。

**代数塌缩**是本轮新增判据：只在标题字符串层面比较，不做语素猜测，因此几乎不误报。当前全库命中 3 条，全部是真实数据问题：

```
f,f,f,ob,s&l = 堂叔   ← 与 f,f,ob,s&l 同标题，代际少了一代
f,f,f,lb,s&l = 堂叔   ← 同上
f,f,f_partner = 祖父的伴侣  ← 与 f,f_partner 同标题
```

前两条同时污染了 `resultCorrector.js` 的长幼收窄映射：实测 `elder→younger` 出现 2 处冲突，同一个「堂伯祖父」既映射到「堂叔祖父」又映射到「堂叔」，因为 `f,f,f,ob,s&o=堂伯祖父` 与 `f,f,f,ob,s&l=堂叔` 构成了一个假的「长幼对」。修法是把这两条改成「堂叔祖父」（对齐 `f,f,f,xb,s&l=堂叔祖父`），映射冲突随之消失。

**排行冗余**（WARN 第四项）当前 388 个基里 352 个十档全同，例：`f,f,os#1..#10` 全部是「姑奶奶」。这是历史生成器用同一个上游答案展开 10 档留下的，语义上没错（高代际旁系确实不排「大姑奶奶/二姑奶奶」），但占了 3,520 个键。若要精简，可以用「档位全同时只保留基础键 + 一条标记」的源格式承载，这属于 §2.2 之外的独立改动，尚未实施。

