# Supabase 数据库

## 当前做法

新建项目执行 **全量初始化 SQL** 即可（已包含后续所有字段）：

```
migrations/20261204000001_init_schema.sql
```

已有数据的旧库按时间顺序执行增量文件（均可重复执行）：

| 文件 | 内容 |
|------|------|
| `20261205120000_add_lunar_date_fields.sql` | 成员农历生卒日期 |
| `20261206230000_add_marriage_attrs.sql` | `trees.marriage_policy` 婚姻制度、`relationships.attrs` 关系附加属性（婚序 / 子女另一方父母等；名分、出身标注已废弃） |
| `20261207120000_tree_scoped_keys_push_rpc.sql` | 主键改为 `(tree_id, id)`、关系两端同族谱 / 不重复 / 非自环约束、`members.attrs` 成员扩展属性、`push_tree()` 原子推送函数 |
| `20261207180000_canonical_relation_types.sql` | **清空全部族谱数据**；关系类型限定为 `child` / `adopted_child` / `sibling` / `spouse` / `divorced` / `partner`；删除 `members.biological_child_ids`；重建 `push_tree()` |
| `20261207220000_relationship_attrs_comment.sql` | 仅更新 `relationships.attrs` 列注释（名分 / 出身标注废弃，离婚边新增选填离婚日期） |

**`20261207120000` 必须先于对应前端版本执行**：新前端只通过 `push_tree()` 推送，函数不存在时同步会报错（本地数据不受影响）。
该文件会删除已无法满足新约束的关系行，执行前可先看数量：

```sql
-- 两端成员不在同一族谱
SELECT count(*) FROM relationships r
WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = r.member_id  AND m.tree_id = r.tree_id)
   OR NOT EXISTS (SELECT 1 FROM members m WHERE m.id = r.related_id AND m.tree_id = r.tree_id);
-- 自己连自己
SELECT count(*) FROM relationships WHERE member_id = related_id;
-- 完全重复（两端 + 类型相同，多出来的条数）
SELECT count(*) - count(DISTINCT (tree_id, member_id, related_id, relation_type)) FROM relationships;
```

**`20261207180000` 同样须先于对应前端版本执行**，执行后需重新部署 Edge Function `share-tree`。

远端表结构若已对不上，在 Dashboard **丢弃旧表并重建**即可（脚本内已含 `DROP … CASCADE`，可重复执行）。

## 如何执行

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) → 选中项目  
2. 进入 **SQL Editor**  
3. 粘贴并执行 `migrations/20261204000001_init_schema.sql` 全文  

执行后业务表为：`trees` / `members` / `relationships` / `feedback`，以及整棵族谱推送函数 `push_tree()`（成员 / 关系只经它写入）。  
成员 / 关系的 `id` 由客户端生成，只需在族谱内唯一（主键为 `tree_id + id`）。  
关系与性别无关：亲子只存「父母 `member_id` → 子女 `related_id`」一条（`child` / `adopted_child`），兄弟姐妹只存一条 `sibling`（长者在 `attrs.elderId`），婚姻为 `spouse` / `divorced` / `partner`。  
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
| `members.biological_child_ids` | 已删除，子女的另一方父母记在亲子关系 `attrs.otherParentId` |
| `admin_accounts` / `admin_operation_logs` | 旧管理端残留，本仓库不再维护 |
| 分享接口返回 `members.attrs` | `share-tree` 按列名白名单读取成员，扩展属性默认不对外分享；需要分享某项时再加入白名单并纳入隐藏字段控制 |
