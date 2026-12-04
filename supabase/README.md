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
