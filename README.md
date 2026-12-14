# 根脉 - 家族族谱管理系统

一个基于 Vue 3 + Element Plus 的家族族谱管理应用，支持本地编辑、关系称呼计算、云同步与只读分享。

项目官网：https://genmai.xyz

## 主要功能

- 族谱可视化：树形布局展示成员与关系
- 成员管理：新增、编辑、删除成员信息
- 关系管理：通过「添加父母 / 子女 / 兄弟姐妹 / 配偶」建立关系（不再提供手工任意连线），右键「管理婚姻」以列表查看婚姻 / 伴侣记录，并通过二级弹框新增或修改（婚序、存续 / 离婚状态、可选填离婚日期，支持公历 / 农历）；婚姻支持多段并存或严格一夫一妻（按族谱设置），多段婚姻按先后记为一婚 / 二婚 / 三婚，另有离异与非婚伴侣，子女可指明另一方父母或标为不详
- 关系存储：与性别无关，亲子只存「父母 → 子女」一条（亲生 / 领养），兄弟姐妹只存一条并记录长者，父 / 母 / 兄 / 弟等称谓由成员性别推导；旧版本的本地数据与备份文件不再兼容
- 继亲称谓：继母、继父、继子女（父亲的其他妻子均称继母，离异的称前继母），以及同父异母 / 同母异父等标签；伴侣所生子女标「非婚生」，默认不随分享与海报导出
- 称呼计算：基于关系路径自动推导中文称呼
- 云同步：与 Supabase 进行族谱数据同步
- 只读分享：通过 token 链接查看族谱

## 技术栈

- 前端：Vue 3、Pinia、Vue Router、Element Plus
- 构建：Vite
- 测试：Vitest
- 后端能力：Supabase（数据库、认证、Edge Functions）

## 本地开发

**1. 克隆仓库**

```bash
git clone https://github.com/pluskeen/gen-mai.git
cd gen-mai
```

**2. 安装依赖**

```bash
npm install
```

**3. 配置环境变量**

```bash
cp .env.example .env
```

按 [Supabase 配置说明](#supabase-配置说明) 填入 `VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`、`VITE_TURNSTILE_SITE_KEY`。`.env` 已加入 `.gitignore`，不会提交到版本库。

> 本地自测可把 `VITE_TURNSTILE_SITE_KEY` 留空：前端会隐藏人机校验并跳过 `verify-turnstile` 调用（登录/注册仍走 Supabase 原生接口）。上线前务必补上，否则等于没有防刷。

**4. 运行开发服务器**

```bash
npm run dev
```

默认监听 `http://localhost:6230`。

## Supabase 配置说明

本项目依赖 Supabase 提供数据库、认证与 Edge Functions 能力，需要自建一个 Supabase 项目：

1. 在 [Supabase](https://supabase.com) 创建项目，打开 **Settings → API Keys**：
   - **Publishable**（`sb_publishable_...`）→ 前端 `.env` 的 `VITE_SUPABASE_PUBLISHABLE_KEY`
   - **Secret**（`sb_secret_...`）→ 仅 Edge Function 使用（平台注入 `SUPABASE_SECRET_KEYS`），**不要**放进前端
2. 按 [`supabase/README.md`](supabase/README.md) 执行全量初始化 SQL。
3. 部署 Edge Functions（`share-tree` / `verify-turnstile` / `delete-account`）。  
   运行时自动注入 `SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEYS`、`SUPABASE_SECRET_KEYS`（后两者为 JSON，取 `default`）。
4. Turnstile：同一 Site 的 **Site Key**（前端）与 **Secret Key**（`TURNSTILE_SECRET_KEY`）。
5. 将 Project URL、Publishable Key、Turnstile Site Key 填入 `.env`。

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动开发服务器（端口 6230） |
| `npm run build` | 生产构建 |
| `npm run test:watch` | 监听模式运行测试 |
| `npm run test:kinship` | 运行称呼回归脚本 |
| `npm run kinship:lint` | 词库结构体检（原子、排行、孪生、代数塌缩） |
| `npm run kinship:format` | 规范化词库形态（一键一行，幂等） |

## 关系称呼说明

称谓计算为自研流水线（路径 → 原子链 → `relationCode` → 自有词库查词）：

- 运行时只查自有词库（`src/data/kinship-lexicon.json`，唯一手维资产），不调用外部库，也不存在第二份词表
- 领养 / 继亲 / 离异 / 伴侣原子与词条同样存放在该词库内
- 支持路径可读性规则重写（如直系链路压缩）
- 词库维护有工具兜底：`npm run kinship:format` 保证「一键一行」形态，`npm run kinship:lint` 校验原子语法、排行完整性、孪生与代数塌缩
- `relationship.js` 仅作开发期素材（`devDependencies`），可删可改，不构成约束：见 [`docs/kinship-lexicon-facts.md`](docs/kinship-lexicon-facts.md)

## 规划文档

- 产品路线：[`docs/product-roadmap.md`](docs/product-roadmap.md)
- 协作 MVP 实现说明书（规划中，代码未开工）：[`docs/collaboration-mvp.md`](docs/collaboration-mvp.md)

## 交流群

如有问题或建议，欢迎加入 QQ 交流群（群号：[603951306](https://qm.qq.com/q/85rxKjZStW)）：

<img src="public/qq-group-qr.png" alt="QQ 交流群二维码" width="200">

## 许可证

本项目基于 [AGPL-3.0](LICENSE) 许可证开源。

