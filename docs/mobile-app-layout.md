# 编辑页手机适配

改 `/app`、`/share/:token` 的壳层、画布视口或弹层宽度时：**先改本文，再改代码**。

> 采集：2026-12-25，本地 `http://localhost:6230`。  
> 视口：手机 `390×844`，平板 `768×1024`。样例树为「经典三世」（3 代 · 14 人）。  
> 协作状态条文案与点击以 [`collaboration-mvp.md`](./collaboration-mvp.md) 及 `ChangeStatusBar.vue` 现状为准，本文不另写一套。  
> 文中「实测」表示当场量过；「推断」表示由代码或声明宽度推出，尚未单独开窗验证。

---

## 0. 审计结论（2026-12-25）

本稿已按仓库现状复核。开发时以本节约束为准，避免按旧表述实现。

| 原表述 | 复核结果 | 本文采用的稳定规则 |
|---|---|---|
| 390px 上适应屏幕只剩 34%，主因是 `fitView` 各加 160px 边距 | 样例树画布约 `1000×620`。`390/(1000+160)=0.336`，显示 34%。边距改成 48 后约为 `390/(1000+48)=0.372`，只升到约 37%。34% 主要因为树比视口宽 | 手机「适应屏幕」仍把整树放进视口，允许姓名暂时偏小；看清姓名靠双指放大。边距改为 48 只减少浪费，不承担「看清姓名」 |
| 分享页点选成员后出现「称呼查询」 | `ShareView.vue` 没有 `KinshipReview`、侧栏或查找。点选成员后，卡片上的称谓会按该成员重算，这是现有能力 | 分享页不新增称呼查询抽屉。点选后继续只靠卡片称谓 |
| 路径高亮在手机上改为跟随 `currentMember` | `findHighlightedPath` 需要 **当前成员 + 悬停成员** 才有路径。点选只更新基准人，卡片称谓本来就跟 `currentMember` | 手机不模拟 hover 路径。点选后的卡片称谓保持现状。桌面 hover 路径保持现状 |
| 选择模式勾选框在卡片左上，热区扩到 44px | `.ft-select-check` 在卡片**右上**，视觉 18×18。选择模式下点卡片本身就会 `toggle-select` | 选择模式继续以整张卡片为点击目标，不必把勾选框做成主热区 |
| 第一期先藏文字侧栏 | 有成员时，添加 / 快速添加 / 示例都在 `SideActions`。先藏侧栏会让第一期无法改树 | 第一期不撤现有入口。先做视口与弹层宽度。手机壳层放到第二期整层替换 |
| 底栏「添加」在未选中时可以提示，也可以直接添加成员 | 两种做法并存，开发无法落地。有成员后，现在的侧栏本来就不显示「添加成员」 | 空树：底栏「添加」「示例」。有成员未选中：点「添加」提示先点选一位成员。有成员且已选中：走 `handleSideQuickAdd` |
| 抽屉方向 `rtl` 或 `btt` 均可 | 未选定 | 手机抽屉一律 `direction="rtl"`、`size="100%"` |
| 高级检索 760px、平板称呼查询 720px 的裁切 | 称呼查询 720px 在 390px 上已实测 `x=-330`。760 与 768 宽未单独开窗 | 760 在 390 上的裁切标为推断；平板 720 抽屉标为推断 |
| 「有文案时状态条都可点」 | `canClick` 在首次加载中为假；owner 无待合且无本机已处理时整条不渲染；editor 对齐时仍显示「与云端一致」 | 渲染与点击完全跟随现有 `ChangeStatusBar`，手机壳层只负责摆放 |
| 状态行在 owner 与云端一致且校验无问题时收起 | 校验徽章在无问题时本来就不显示；协作条按 `showBar` 决定 | 不另写收起条件，谁该出现谁出现 |
| 桌面 ≥900px 完全不动，同时粗指针热区升到 44px | 两句会打架 | 桌面**布局**不动。`(pointer: coarse)` 时各宽度都可以加大热区 |
| 弹层清单含「变更相关 420 确认框」 | `ChangeReviewDialog` 内确有 3 个 `width="420px"` 对话框；另漏了 `AvatarPicker` 520px、`UpdateNotice` 280px | 清单补全，见 §8.4 |

---

## 1. 目标

1. **看得清结构**：画布不被浮动面板挡住，整树可以放进顶栏与底栏之间。
2. **点得准**：常用操作热区不小于 44×44px。
3. **改得完**：选中、扩树、编辑、弹窗在 390px 宽下主按钮可见、可提交。
4. **桌面布局保持现状**：宽度 ≥ 900px 且精细指针时，四角浮动布局与现在一致。

画布引擎不重做：

- 平移 / 双指缩放：`src/composables/useViewportPanZoom.js`
- 长按出菜单：`FamilyTreeCard.vue`（`LONG_PRESS_MS = 480`，位移超过 8px 取消）
- 视图方案：`src/config/viewSchemes.js`（经典曲线 / 整齐折线 / 青笺留白 / 横向展开）

手机上「适应屏幕」后姓名可以偏小。14 人样例树在 390px 宽、即使边距收到 48，缩放仍约 37%，88px 卡片的屏上宽度大约 30px 出头。验收看「整树可见、可放大、可点中」，不看「适应后姓名已经清晰」。

---

## 2. 现状

### 2.1 页面骨架

`/app` 由 `Home.vue` 铺满视口（`100vw × 100vh`），画布之上用 `position: fixed` 叠控件。`HomeChrome.vue` 在有树且非专注时挂浮动层。`BottomActions.vue` 始终挂在右下角，无树时也在。

| 区域 | 组件 | 桌面位置 | 尺寸 |
|---|---|---|---|
| 账号 / 同步 | `AuthPanel.vue` | 左上 | 实测已登录约 197×72（随昵称 / 邮箱长度变） |
| 族谱切换、校验、协作状态 | `TreeSwitcher` / `DataValidationBadge` / `ChangeStatusBar` | 左上第二行 | 行高约 32–35 |
| 按姓名查找 | `CornerPanel.vue` | 右上 | 实测 274×50，输入框写死 150px |
| 视图样式 | `ViewSchemeSwitcher.vue` | 查找下方 | 实测约 112×37；`max-width: 900px` 时只把 `top` 改到 92px |
| 编辑侧栏 | `SideActions.vue` | 右侧垂直居中 | 实测带宽文字约 106px |
| 统计 | `StatsPanel.vue` | 右下、底栏上方 | 实测 138×208；`members.length === 0` 时不渲染 |
| 缩放 | `ZoomControls.vue` | 左下 | 实测 163×40，按钮 28×28 |
| 专注 / 隐私 / 反馈 | `BottomActions.vue` | 右下 | 按钮 32×32 |

无族谱时只保留左上角账号面板、中间空状态、右下角支持按钮。实测空状态卡片宽 342px，文案与「新建 / 导入」完整可见。

`/share/:token` 复用 `FamilyTree`，另有标题条、`ZoomControls`、`StatsPanel`。点选成员会设 `currentMember`，卡片显示相对该人的称谓。没有称呼查询抽屉，也没有编辑入口。页面是 `100vh`。

`InviteView.vue`、`NotFound.vue` 也是 `100vh` / `min-height: 100vh`。落地页已是 `100dvh`。

### 2.2 390×844 实测

有树、未选中、点过「适应屏幕」：

| 现象 | 数据 |
|---|---|
| 查找与账号重叠 | 账号 `x=20 w=197`，查找 `x=96 w=274`，重叠 121px |
| 左上栈高度 | 115px |
| 右侧占用 | 侧栏 `x=264 w=106`；统计 `x=228 w=138 h=208` |
| 画布 | SVG `1000×620`，缩放 **34%** |
| 底栏 / 缩放按钮 | 32×32 / 28×28 |

选中后侧栏 6 项，实测 `y=282 h=281`，底边 563；统计顶边 560，两者相贴。卡片被右侧按钮挡住。

弹层：

| 弹层 | 声明宽度 | 390px 下 |
|---|---|---|
| 生成示例 `SampleDialog` | 440px | 实测 `x=0 w=440`，「生成」被裁切 |
| 修改资料 `MemberEditDialog` | 600px | 实测 `w=600`，右侧字段被裁切 |
| 称呼查询 `KinshipReview` | 抽屉 720px | 实测 `x=-330 w=720`，姓名 / 性别 / 出生日期在屏幕外。姓名列未 `fixed`；`fixed="right"` 的是别名、推导 |
| 高级检索 | 抽屉 760px | 推断：比 720 更宽，同样会裁切 |
| 新建族谱 `ElMessageBox.prompt` | 默认 | 实测完整可见 |

768×1024：实测账号与查找不再重叠；修改资料 600px 可放下。右侧文字侧栏仍盖住边上的卡片。称呼查询 720px 在 768 宽下的贴边情况为推断。

### 2.3 适配时要保留的现有行为

- 单指拖动画布、双指捏合缩放；`touchmove` 非 passive。
- 拖动期间 `body.gm-panning`，毛玻璃降级（`App.vue`）。
- 触控 / 笔长按 480ms 打开与右键相同的菜单；`readonly` 或 `selectMode` 时 `onCardCtx` 直接返回。
- 点头像打开大图。大图缩放目前只听滚轮和双击复位。
- 点空白取消选中；拖动超过 3px 不算点击。
- 点选成员后，卡片称谓按 `currentMember` 重算。路径描边仍要 hover 到另一个人。
- 专注模式隐藏 `HomeChrome`，`BottomActions` 只留退出；Esc 退出。进入时提示里写了 Esc。
- `canvasReadonly`：协作者未对齐，或正在预览。侧栏编辑入口禁用；称呼查询、历史仍可开。历史的「恢复」在只读时禁用。
- 收起 / 展开下级、改布局 / 疏密 / 卡片样式、可折叠集合变化时，现有代码会 `scheduleFitView`。
- `index.html` viewport 为 `width=device-width, initial-scale=1.0`。
- 画布没有 `touch-action`；没有窗口尺寸变化后的 `fitView`。
- 视图方案存在 `viewSchemeStore`，`persist: true`，编辑页与分享页共用。

### 2.4 触控下会失效或含糊的桌面交互

- 路径高亮依赖 `mouseenter` / `mouseleave`。手机点按后可能闪一次 hover。
- `ZoomControls` 百分比靠双击恢复 100%。
- `DataValidationDialog`「批量修复建议」是 `trigger="hover"`。
- 多处 `title` 在手机上不可见。
- 右键菜单按 `clientX/Y + 4` 放置，代码没有视口夹紧；项高度实测约 35px。
- 树支展开钮视觉 22×22。

---

## 3. 断点

用布局视口宽度判定壳层，不用 UA，也不用 `visualViewport.width`（避免和系统页缩放缠在一起）。

| 模式 | 条件 | 壳层 |
|---|---|---|
| `phone` | `width < 600` | 顶栏 + 底栏，画布居中铺满 |
| `pad` | `600 ≤ width < 900` | 四角浮动；侧栏改图标；统计默认收起 |
| `desktop` | `width ≥ 900` | 维持现在的四角浮动布局 |

补充：

- 高度 `< 560` 时，统计默认收起；底栏 / 浮动底钮垫上底部安全区。
- `(pointer: coarse)` 时，三种模式的主点击热区都升到 44px。桌面鼠标热区可保持现在的 28–32px。
- 模式变化时切换壳层并 `fitView`。正在拖动或捏合时，等手势结束再切。
- 落地页 640px 断点与本文无关，不要改成 600。

实现集中到 `src/composables/useViewportMode.js`，提供 `{ mode, isPhone, isPad, isDesktop, isCoarse, width, height }`。各视图只读这一处。

宽度取 `window.innerWidth`。监听 `resize` 与 `orientationchange`。iOS 地址栏伸缩另外听 `visualViewport.resize`，但只用它判断「可视高度变了」，不用它改 `mode`。

---

## 4. 手机壳层

仅 `phone` 使用。画布放在顶栏与底栏之间，选中条出现时再占一行。结构是文档流，不用再把这些条做成盖住画布的 `fixed` 层。

```
┌─────────────────────────────────┐
│ 顶栏  族谱名 ▾    查找    更多   │
│ 状态行  按现有徽章自行出现        │
├─────────────────────────────────┤
│            族谱画布              │
│  [适应屏幕]  34%                 │
├─────────────────────────────────┤
│ 选中条（仅已选中成员时）          │
│ 底栏    样式     添加     更多    │
└─────────────────────────────────┘
```

页面高度：`100dvh`，前面写 `100vh` 回退。`Home.vue`、`ShareView.vue`、`InviteView.vue` 都改。`NotFound.vue` 可顺手改 `min-height`，不纳入本期验收。

`HomeChrome` 在 `phone` 下不再渲染现在的浮动四角；改挂 `HomePhoneChrome.vue`。`BottomActions` 在 `phone` 下不渲染，专注退出改由手机壳层提供。

### 4.1 顶栏

一行，内容高度 48px，再加 `safe-area-inset-top`。

| 控件 | 行为 |
|---|---|
| 族谱名 | 打开现有 `TreeSwitcher` 面板。面板左缘与顶栏左缘对齐，宽度 `min(320px, calc(100vw - 24px))`，最大高度不超过画布可视区 |
| 查找 | 打开全屏层，复用 `CornerPanel` 的检索与「高级」；打开后聚焦输入框 |
| 更多 | 打开 §4.5 的底部菜单 |

未登录时，顶栏在「更多」左侧加「登录」，行为与现在的访客 `AuthPanel` 相同。已登录不在顶栏放完整账号面板。

无族谱时：顶栏只留登录（若未登录）和「更多」。不显示族谱名、查找。与现在「无树不展示族谱选择器」一致。

### 4.2 状态行

顶栏下方。只摆放现有三个控件，不改它们的出现条件和点击：

1. `ChangeStatusBar`：继续用自己的 `showBar` / `canClick` / `handleBarClick`。
2. `DataValidationBadge`：继续用自己的 `showBadge`。
3. 已登录时的同步短状态：文案与颜色跟 `AuthPanel` 的 `syncLabel` / `syncStatus` 一致；点按触发与现在相同的手动同步。

三者都没有可展示内容时，状态行不占高度。允许折行，最多两行；超出则状态行内部横滑。不要把协作条文案拆开重写。

预览中必须能看到现有文案「预览中 · 未写入正式流程」。点按后的行为保持现状：打开审合抽屉。

### 4.3 底栏

内容高度 56px，再加 `safe-area-inset-bottom`。

| 按钮 | 空树 | 有成员、未选中 | 有成员、已选中 |
|---|---|---|---|
| 样式 | 循环切换方案，逻辑同 `ViewSchemeSwitcher` | 同左 | 同左 |
| 添加 | 打开「添加成员」（`showAddMemberDialog`） | `ElMessage.info('请先点选一位成员')` | 调用 `handleSideQuickAdd()`，默认 `child`，与现在侧栏「快速添加」相同 |
| 示例 | 仅空树显示，打开 `SampleDialog` | 不显示 | 不显示 |
| 更多 | 打开 §4.5 | 同左 | 同左 |

只读时：「添加」「示例」禁用，表现与现在侧栏 `side-btn--disabled` 相同；点按不打开对话框。

画布左下：「适应屏幕」热区 44×44。其右侧用 12px 文字显示当前百分比，点按该文字调用现有 `resetView`（回到 100% 且 pan 归零）。放大 / 缩小靠双指，底栏不再放 ±。

### 4.4 选中条

已选中成员且非选择模式时出现，内容高度 52px，位于底栏上方。条件与现在 `SideActions` 对齐：

| 按钮 | 出现条件 | 调用 |
|---|---|---|
| 快速添加 | 已选中且非只读 | `handleSideQuickAdd()` |
| 子女归属 | 已选中，且（`currentMemberHasChildren` 或 `currentMember.isSpouseMember`），且非只读 | `handleSideSpouseMemberManage` |
| 称呼查询 | 已选中 | `showKinshipReview = true` |
| 编辑 | 已选中且非只读 | `openEditDialog(currentMember)` |

只读时只保留「称呼查询」。点空白取消选中后，选中条收起。

长按菜单项目与现在的 `FamilyTreeContextMenu` 完全相同。`phone` 下改底部列表，不再使用触点坐标。`pad` / `desktop` 继续定点菜单；`phone` 以外若菜单会超出视口，再补夹紧，本期手机不做定点菜单。

选择模式：选中条改为「已选 N 人 · 删除」和「取消」，对应现在侧栏的确认 / 退出。N=0 时删除禁用。

### 4.5 页面更多

底部列表。只读时仍显示查看类；编辑类禁用，不隐藏到找不到，禁用态与侧栏一致。

**查看**

- 操作历史
- 统计：展开后展示与 `StatsPanel` 相同的六项（总人数、男/女、传承代数、婚姻对数、平均子女、涉及姓氏）。无成员时不提供该项
- 专注看图
- 适应屏幕

**编辑**

- 批量删除（有成员且非选择模式）
- 清空图谱（有成员）

不在「更多」里为「已有成员的树」新增「添加成员」。无关系的游离成员继续只通过空树的「添加成员」产生，与现在侧栏一致。

**族谱与账号**

- 已登录：账户设置、同步、退出登录
- 未登录：登录
- 协作与分享、导出：调用 `TreeSwitcher` 已有对话框，不新做一套
- 隐私政策、意见反馈。QQ 群入口保持在反馈弹窗内部，与现在相同

### 4.6 专注模式

隐藏顶栏、状态行、选中条、底栏。保留：

- 右下退出，热区 44px，位置避开安全区
- 左下适应屏幕

提示改为：「已进入专注模式，点右下角按钮退出」。Esc 仍可退出，便于外接键盘。

进入专注时若正在选择模式，保持现在的 `Home.vue` 逻辑：退出选择模式。

---

## 5. 平板壳层

`pad` 保留四角浮动，只收紧：

1. `SideActions` 改为图标按钮，宽 44px，名称放 `aria-label`。
2. `StatsPanel` 默认收成「统计」按钮，点开再展开六项。
3. `CornerPanel` 输入框宽度 `min(150px, 28vw)`。
4. `ZoomControls`、`BottomActions` 主按钮 44px，并垫底部安全区。
5. `ViewSchemeSwitcher` 放在查找面板正下方，右缘对齐。
6. 抽屉宽度用 `min(声明宽度, 100vw)`。
7. 对话框宽度用 `min(声明宽度, calc(100vw - 24px))`。

`desktop` 不改布局。大屏触控只应用 44px 热区。

---

## 6. 控件映射

| 现在的入口 | `phone` 去处 |
|---|---|
| `AuthPanel` | 未登录：顶栏「登录」。已登录：更多 → 账户 / 同步 / 退出；状态行同步短状态 |
| `TreeSwitcher` 全套 | 顶栏族谱名 |
| `DataValidationBadge` | 状态行，出现条件不变 |
| `ChangeStatusBar` | 状态行，出现与点击不变 |
| `CornerPanel` | 顶栏「查找」 |
| `ViewSchemeSwitcher` | 底栏「样式」 |
| 侧栏「添加成员」「添加示例」 | 仅空树底栏 |
| 侧栏「快速添加」「子女归属」「称呼查询」 | 选中条 |
| 侧栏「操作历史」「批量删除」「清空图谱」 | 更多 |
| `ZoomControls` | 双指缩放 + 适应屏幕 + 点百分比 `resetView` |
| 专注 | 更多；专注中留退出 |
| 隐私 / 反馈 | 更多 |
| 长按 / 右键菜单 | `phone` 底部列表 |
| 点头像看大图 | 保持 |
| 树支展开 / 收起 | 保持；热区 44px，视觉可仍为 22px |

空状态保留「新建族谱」「导入备份」。`phone` 下改为上下排列。无树时底栏不出现「添加 / 样式」。

---

## 7. 画布与视口

### 7.1 尺寸与安全区

- `phone`：`.ft-wrap` 填满壳层分给画布的剩余区域。
- `.ft-wrap { touch-action: none; }`
- `html, body { overscroll-behavior: none; }`
- viewport 增加 `viewport-fit=cover`
- 顶栏、底栏、专注退出使用 `env(safe-area-inset-*)`

不设置 `user-scalable=no`。画布上的捏合继续由现有 `touchmove` `preventDefault` 处理。

### 7.2 适应屏幕

现有公式保持不变，只把加在画布宽高上的常数改为按模式取值：

```
scale = min(cw / (canvas.w + pad), ch / (canvas.h + pad), 1)
```

| 模式 | `pad` |
|---|---|
| `phone` | 48 |
| `pad` | 96 |
| `desktop` | 160 |

`phone` 画布已经不含顶栏底栏，不必再为浮动层加大 `pad`。

`focusMember` 仍把目标卡片放到**画布容器**中心。`phone` 下容器已在选中条上方，不必再减选中条高度。

查找定位继续：`setCurrentMember` 后 `focusMember`。

### 7.3 何时 `fitView`

保持现有时机：

- 进入页且已有成员
- 成员数 0→1、生成示例、切树、审合或预览后
- 布局方向 / 疏密 / 卡片样式变化
- 展开收起下级
- 可折叠集合或展开集合变化

新增：

- 壳层模式变化
- 旋转
- 布局视口宽或高变化 ≥ 40px

用户手动平移、捏合、点过百分比复位或 ± 缩放之后，设 `userAdjustedViewport = true`。此后地址栏伸缩若宽高变化 < 40px，不再 `fitView`。模式变化、旋转、或变化 ≥ 40px 且当前缩放仍等于上次自动适应的结果时，可以再适应。每次自动 `fitView` 后清掉该标记，并记下当时的缩放值。

实现放在 `useViewportPanZoom` 或 `FamilyTree`，不要在每个按钮里手写。

### 7.4 触控细节

- 展开钮继续 `@touchstart.stop`、`@mousedown.stop`。
- 长按打开菜单前继续调用 `onPanEnd()`。底部列表每项高度 ≥ 48px。
- 选择模式：点卡片即切换勾选，保持现状。勾选框仍在右上，视觉可保持 18px。
- `phone` 下忽略卡片 `mouseenter` 路径高亮，避免点按后闪线。卡片称谓仍在点选后更新。
- 头像大图：关闭钮 44px。`phone` 下大图增加双指缩放，范围保持现在的 1～4；双击复位保持。

---

## 8. 弹层

### 8.1 宽度策略

`phone` 与 `pad` 用全局规则覆盖 Element Plus 写在节点上的宽度，避免漏改单个文件：

- `.el-dialog`：`width: min(var(--el-dialog-width, 100vw), calc(100vw - 24px)) !important`
- `.el-drawer.rtl` / `.el-drawer.ltr`：`phone` 下宽度 `100% !important`；`pad` 下 `min(声明宽度, 100vw)`
- 对话框最大高度 `calc(100dvh - 24px - safe-area)`，正文滚动，页脚留在对话框内
- 关闭钮热区 44px
- `MemberEditDialog` 的 `draggable` 在 `phone` / `pad` 关闭

`desktop` 不套这组覆盖。

`ElMessageBox` 已能在 390px 放下，不改。

这组宽度覆盖放在**第一期**，否则第一期仍无法在手机上点完「生成示例」「保存资料」。

### 8.2 表单与表格（第三期）

- `MemberEditDialog`：`phone` 下 `el-col` 一律单列；标签顶对齐。
- `CalendarDateField`：`phone` 下公历 / 农历切换与日期框上下排列。
- `KinshipReview`、`AdvancedSearchDialog`：表格外包一层横向滚动；姓名列 `fixed="left"`。
- 若第三期验收时横滑仍导致「改 / 查看」难点，再把这两处改成卡片列表。默认先做横滑 + 固定姓名列。
- `DataValidationDialog`：「批量修复建议」改为点按展开。

### 8.3 抽屉内容

| 抽屉 | 现在宽度 |
|---|---|
| `HistoryPanel` | 340px |
| `ChangeReviewDialog` | 560px |
| `KinshipReview` | 720px |
| `AdvancedSearchDialog` | 760px |

方向保持 `rtl`。

### 8.4 清单

对话框：

- 760 `DataValidationDialog`
- 680 `SpouseMemberDialog`
- 640 `MarriageManagerDialog`
- 620 `ChangeMergeDialog`、`KinshipDerivationDialog`
- 600 `MemberEditDialog`
- 560 `PrivacyDialog`
- 520 `QuickAddDialog`、`AddChildDialog`、`ChangeSubmitDialog`、`AvatarPicker` 内层对话框
- 480 `MarriageFormDialog`
- 460 `ShareCollabDialog`
- 440 `SampleDialog`、`TreeSettingsDialog`、`TitleAliasDialog`
- 420 `AddMemberDialog`、`ChangeReviewDialog` 内 3 个确认框
- 380 `TreeExportDialog`、`SignOutConfirmDialog` 两个
- 360 `AuthLoginDialog`、`AccountSettingsDialog`、`RecoveryPasswordDialog`
- 340 意见反馈
- 260 QQ 交流群

其它固定定位层：

- `UpdateNotice`：宽 280px，现在 `right: 24px; bottom: 72px`。`phone` 下改为左右 12px、宽度 `min(280px, calc(100vw - 24px))`，`bottom` 避开底栏与安全区。

---

## 9. 只读分享页

与编辑页共用：`touch-action`、`fitView` 边距与时机、安全区、`100dvh`。

`phone` 壳层：

```
顶栏：族谱名 · 只读 · 已脱敏（有则显示）
画布（左下适应屏幕）
底栏：统计
```

点选成员后，卡片称谓按现有 `FamilyTree` 逻辑更新。不新增「称呼查询」按钮，不挂 `KinshipReview`。

统计默认收起，点底栏「统计」展开六项。

密码输入框宽度 `min(220px, calc(100vw - 48px))`。标题条允许族谱名省略，整条宽度不超过 `calc(100vw - 24px)`。

分享页不提供样式切换，避免改写与编辑页共用的持久化方案。维持现状。

---

## 10. 状态变体

| 状态 | `phone` |
|---|---|
| 无族谱 | 无族谱名、无查找、无底栏编辑；保留登录、空状态、更多里的隐私 / 反馈 |
| 有树无成员 | 水印保留；底栏「添加」「示例」；校验徽章按现状可显示「空图谱」 |
| 只读 | 选中条只留称呼查询；底栏添加禁用；更多里的编辑项禁用；长按菜单继续不出现；历史可开，恢复禁用 |
| 选择模式 | 选中条改为删除确认；长按菜单不出现 |
| 专注 | 见 §4.6 |
| 预览中 | 状态行展示现有预览文案；画布只读规则不变 |

---

## 11. 实现结构

| 文件 | 职责 |
|---|---|
| `src/composables/useViewportMode.js` | 断点、粗指针、尺寸 |
| `src/components/home/HomePhoneChrome.vue` | 第二期才挂上：顶栏、状态行、选中条、底栏、更多 |
| `src/components/home/HomeChrome.vue` | `desktop` / `pad` 继续用；`phone` 改挂手机壳层 |
| `src/components/FamilyTreeContextMenu.vue` | 增加 `variant="sheet"` |
| `src/composables/useViewportPanZoom.js` | 按模式取 `pad`；记录自动适应缩放与用户是否改过视口 |
| `src/App.vue` | 弹层宽度覆盖；`gm-panning` 名单补上手机壳层 class |
| `index.html` | `viewport-fit=cover` |

`SideActions`、`CornerPanel`、`StatsPanel`、`ChangeStatusBar`、`TreeSwitcher` 的业务逻辑留在原组件。手机壳层调用 `Home.vue` 已有处理函数。`ChangeStatusBar` 必须继续自己挂载提交 / 合并 / 审合对话框，不能只搬一条文案。

样式继续用 `--gm-panel-bg`、`--gm-ink`、`--gm-shadow-sm`。

测试：

- `useViewportMode`：599 / 600 / 899 / 900 的模式。
- `fitView`：同一画布下 `pad=48` 的缩放大于 `pad=160`。
- 现有平移合帧测试保持通过。

---

## 12. 分期

每期都在 390×844、768×1024 上亲手点过。桌面 1280 宽回归四角布局。

**第一期不得拆除 `SideActions`、`CornerPanel`、现有查找与添加路径。**

### 第一期：窄屏先能完成现有操作

- `useViewportMode`、`100dvh`、安全区、`touch-action`、`viewport-fit=cover`
- `fitView` 边距、尺寸变化后再适应
- §8.1 弹层宽度覆盖、`UpdateNotice` 避让
- 粗指针热区 44px（缩放、底栏、展开钮、对话框关闭钮）
- 分享页画布规则与密码框宽度
- 空状态上下排列

完成标准：390px 上能生成示例、打开修改资料并点到保存；适应屏幕后整树在视口内；双指能放大到点中卡片。此时侧栏仍可暂时保持现状，即使还会挡住部分卡片。

### 第二期：手机壳层替换浮动层

- 挂上 `HomePhoneChrome`，按 §4 替换四角与侧栏
- 选中条、底部长按菜单、全屏查找、更多菜单
- 只读 / 选择 / 专注 / 预览按 §10
- 平板按 §5 收紧
- 分享页按 §9 换成薄壳层

完成标准：390px 上不再出现账号与查找重叠，卡片不再被侧栏挡住；选中 → 快速添加 → 保存可完成；长按可编辑 / 删除。

### 第三期：表单与宽表

- §8.2
- 修改资料、日期字段、称呼查询、高级检索、健康中心说明

完成标准：390px 下修改资料单列可填完；称呼查询能看到姓名列；健康中心说明可点开。

---

## 13. 验收清单

手机 390×844，样例「经典三世」：

- [ ] 第一期结束后：生成示例、修改资料的主按钮在屏幕内
- [ ] 第二期结束后：查找与账号不再重叠，侧栏与统计不再盖住卡片
- [ ] 适应屏幕后整树位于顶栏与底栏之间；允许姓名偏小
- [ ] 双指放大后能看清姓名并点中卡片
- [ ] 空树能添加成员、能生成示例
- [ ] 有成员未选中时点「添加」只提示先选人，不打开快速添加
- [ ] 选中后能快速添加、查称呼、进编辑
- [ ] 长按出现底部列表，删除前仍走现有确认框
- [ ] 只读时长按不出菜单，称呼查询仍可开，历史恢复不可用
- [ ] 预览中状态行能看到现有预览文案，点按打开审合抽屉
- [ ] 专注模式能进能出
- [ ] 旋转后重新适应，底栏不被底部安全区挡住
- [ ] 称呼查询能看到姓名列（第三期）

平板 768×1024：

- [ ] 四角面板不重叠
- [ ] 第二期后侧栏为图标，不再用约 106px 文字条挡卡片
- [ ] 修改资料完整可见

桌面 ≥ 900px、精细指针：

- [ ] 布局与交互与改前一致

分享页 390×844：

- [ ] 只读树可平移、缩放、点选
- [ ] 点选后卡片称谓更新
- [ ] 不出现编辑入口，也不出现新的称呼查询抽屉
- [ ] 密码框和标题不横向溢出

---

## 14. 本次不做

- 独立手机 App 或 `/m` 路由
- 为手机重做布局算法，或默认改成横向树
- 在分享页新增称呼查询、高级检索、样式切换
- 用「点选第二人」重做路径高亮
- 在已有成员的树上新增「添加无关系成员」入口
- 重做落地页、邀请页视觉（邀请页只改高度与安全区）
- 称呼「两人互称」等路线图能力
- 单独的手机协作审合流程

这些仍按 [`product-roadmap.md`](./product-roadmap.md) 的原优先级推进。
