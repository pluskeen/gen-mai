# Supabase 数据库

## 当前做法

仓库只保留 **一份全量初始化 SQL**：

```
migrations/20261204000001_init_schema.sql
```

远端表结构若已对不上，在 Dashboard **丢弃旧表并重建**即可（脚本内已含 `DROP … CASCADE`，可重复执行）。

## 如何执行

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) → 选中项目  
2. 进入 **SQL Editor**  
3. 粘贴并执行 `migrations/20261204000001_init_schema.sql` 全文  

执行后业务表为：`trees` / `members` / `relationships` / `feedback`。  
分享读路径依赖 Edge Function `share-tree`（不要给 anon 开表级 SELECT）。

## API 密钥

| 用途 | 用什么 | 放哪 |
|------|--------|------|
| 前端 / supabase-js | Publishable（`sb_publishable_...`） | `.env` → `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Edge Function | Publishable / Secret | 平台注入 `SUPABASE_PUBLISHABLE_KEYS`、`SUPABASE_SECRET_KEYS`（JSON 的 `default`） |

不要使用已废弃的 `anon` / `service_role` 或 `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`。

## 之后若再改结构

在 `migrations/` 新增增量文件（`YYYYMMDDHHmmss_描述.sql`），或在确认可清空数据时，直接改全量 init 并重新执行。

## 刻意未纳入 schema 的内容

| 项 | 原因 |
|----|------|
| `members.bio` / `birth_year` / `death_year` | 已废弃，用 `notes` + `birth_date` / `death_date` |
| anon 直读分享 RLS | 已改为 `share-tree` Edge Function |
| `admin_accounts` / `admin_operation_logs` | 旧管理端残留，本仓库不再维护 |
