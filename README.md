# 根脉

家/族谱管理应用，支持本地/协作编辑、关系称呼计算、云同步、分享/下载。

项目官网：https://genmai.xyz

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

| 变量 | 必填 | 说明 |
|---|---|---|
| `VITE_SUPABASE_URL` | 是 | Supabase 项目 URL（`https://<ref>.supabase.co`） |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | 是 | Publishable key（`sb_publishable_...`） |
| `VITE_TURNSTILE_SITE_KEY` | 生产必填 | 登录 / 注册人机校验的 Site Key |
| `VITE_APP_NAME` | 否 | 预留，当前代码未读取 |

- **Supabase**：新建项目后到 **Settings → API Keys** 取 Project URL 与 Publishable key；数据库与 Edge Functions 按 [`supabase/README.md`](supabase/README.md) 初始化。
- **认证回跳**（**Authentication → URL Configuration**）：注册确认 / 找回密码的邮件链接必须落在白名单，否则会退回 Site URL。
  - **Site URL** 始终填线上地址 `https://genmai.xyz`（兜底值，改成 localhost 会让线上用户收到的邮件指向本机）。
  - **Redirect URLs** 本地与线上都加上（`/**` 可跨 `/`，以后加页面不用回来改）：

    ```
    https://genmai.xyz/**
    http://localhost:6230/**
    http://127.0.0.1:6230/**
    ```
- **Turnstile**：需要两把 Key。Site Key（公开）填进 `.env`；Secret Key（私密）只配在服务端：

  ```bash
  supabase secrets set TURNSTILE_SECRET_KEY=0x4AAA...
  ```

  留空 = 前端整体关闭人机校验（仅本地自测）；只配 Site Key 会因服务端缺 Secret 报「人机验证失败」。

**4. 运行开发服务器**

```bash
npm run dev
```

默认监听 `http://localhost:6230`。

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动开发服务器（端口 6230） |
| `npm run build` | 生产构建（输出 `dist/`） |
| `npx vitest run` | 跑一遍全部单测 |
| `npm run test:watch` | 监听模式运行测试 |
| `npm run test:kinship` | 运行称呼回归脚本 |
| `npm run deploy` | 构建并推 Cloudflare Pages（需先 `npx wrangler login`） |

## 交流群

如有问题或建议，欢迎加入 QQ 交流群（群号：[603951306](https://qm.qq.com/q/85rxKjZStW)）：

<img src="public/qq-group-qr.png" alt="QQ 交流群二维码" width="200">

## 许可证

本项目基于 [AGPL-3.0](LICENSE) 许可证开源。

