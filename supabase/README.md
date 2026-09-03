# Supabase 数据库迁移


## 迁移文件命名规范

```
YYYYMMDDHHmmss_描述.sql
```

文件名前缀决定执行顺序，编号越小越先执行。

## 如何执行

### 方式：Supabase Dashboard

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) → 选择项目
2. 进入 **SQL Editor**
3. 按文件名顺序，逐个粘贴并执行 SQL 文件内容

## 新增迁移

每次需要修改数据库结构时：

1. 在 `migrations/` 下创建新文件，命名以当前时间戳开头
2. 只写 **增量** SQL（`ALTER TABLE`、`CREATE INDEX` 等），不要修改已有迁移文件
3. 在 Supabase Dashboard 或通过 CLI 执行新文件

## 管理员删号（内部能力）

新增了管理员专用删号函数 `admin-delete-user`，用于删除目标用户及其全部族谱数据。

### 安全设计

- 与前端用户自助注销能力完全隔离，不提供页面入口
- 仅接受管理员 JWT 请求，不使用额外共享密钥
- 调用者必须在 `admin_accounts` 白名单且 `is_active=true`
- 所有请求写入 `admin_operation_logs`（`pending/success/failed/rejected`）
- 要求 `request_id` 唯一（幂等）+ `requestTimestamp` 有效时窗校验（防重放）
- 非 `super_admin` 不允许删除管理员账号；`super_admin` 目标默认禁止删除

### 调用方式（仅内部 CLI）

通过交互式 CLI 使用：

```bash
npm run admin:cli
```

CLI 流程：

- 登录前先选环境：开发（读取 `.env.development`）/ 生产（读取 `.env.production`）/ 手动输入
- 管理员登录（邮箱密码）
- 菜单选择功能（当前支持删除用户）
- 输入目标用户、工单号、原因并进行高危确认
- 会话空闲超时自动失效，需重新登录

### 首次初始化管理员白名单

在 SQL Editor 执行（示例）：

```sql
insert into public.admin_accounts (user_id, role, is_active, note)
values ('<admin-user-uuid>', 'super_admin', true, '初始管理员');
```