# 根脉 - 家族族谱管理系统

一个基于 Vue 3 + Element Plus 的家族族谱管理应用，支持本地编辑、关系称呼计算、云同步与只读分享。

项目官网：https://genmai.xyz

## 主要功能

- 族谱可视化：树形布局展示成员与关系
- 成员管理：新增、编辑、删除成员信息
- 关系管理：父母、子女、兄弟姐妹、配偶、再婚、离婚、领养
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
cp .env.example .env.development
```

按 [Supabase 配置说明](#supabase-配置说明) 填入 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_TURNSTILE_SITE_KEY`。`.env.development` / `.env.production` 已加入 `.gitignore`，不会提交到版本库。

**4. 运行开发服务器**

```bash
npm run dev
```

默认监听 `http://localhost:6230`。

## Supabase 配置说明

本项目依赖 Supabase 提供数据库、认证与 Edge Functions 能力，需要自建一个 Supabase 项目：

1. 在 [Supabase](https://supabase.com) 创建一个新项目，在 **Settings → API** 中获取 Project URL 与 anon public key。
2. 按 [`supabase/README.md`](supabase/README.md) 的说明，在 SQL Editor 中依次执行 `supabase/migrations/` 下的迁移文件，建好表结构与 RLS 策略。
3. 安装并登录 [Supabase CLI](https://supabase.com/docs/guides/cli)，部署 Edge Functions：

   ```bash
   supabase functions deploy share-tree
   supabase functions deploy verify-turnstile
   supabase functions deploy delete-account
   supabase functions deploy admin-delete-user
   ```

   `SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY` 由 Supabase 运行时自动注入，无需手动配置。

4. `verify-turnstile` 用于人机校验，需要在 [Cloudflare Turnstile](https://dash.cloudflare.com) 创建 Site 获取 Site Key（填入前端 `.env.development`）与 Secret Key，并设置为该函数的环境变量：

   ```bash
   supabase secrets set TURNSTILE_SECRET_KEY=<your-secret-key>
   ```

5. 将 Project URL、anon key、Turnstile Site Key 一并填入 `.env.development`（或 `.env.production`）。

> 管理员删号等后台能力的配置见 [`supabase/README.md`](supabase/README.md)。

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动开发服务器（端口 6230） |
| `npm run build` | 生产构建 |
| `npm run test:watch` | 监听模式运行测试 |
| `npm run test:kinship` | 运行称呼回归脚本 |

## 关系称呼说明

项目使用 `relationship.js` + 本地规则后处理：

- 优先走 `relationship.js` 推导
- 对继亲、长幼、堂表等场景做业务修正
- 支持路径可读性规则重写（如直系链路压缩）

## 交流群

如有问题或建议，欢迎加入 QQ 交流群（群号：[603951306](https://qm.qq.com/q/85rxKjZStW)）：

<img src="public/qq-group-qr.png" alt="QQ 交流群二维码" width="200">

## 许可证

本项目基于 [AGPL-3.0](LICENSE) 许可证开源。

