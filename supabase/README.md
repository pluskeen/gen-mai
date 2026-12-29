# Supabase 数据库

| 表 | 说明 |
|----|------|
| `trees` | 族谱元数据（名称、称谓别名、日期偏好、婚姻制度）。**不含分享密钥**。同一账号下名称唯一（`trees_user_name_unique`） |
| `tree_share_settings` | 只读分享配置（token / 过期 / 隐藏字段 / 密码哈希 / 访问统计）。**整表 REVOKE**，仅 service_role 与 RPC 可访问 |
| `members` | 成员；主键 `(tree_id, id)`，`id` 由客户端生成。`is_spouse_member` 表示外来配偶（单宗族模型见 [`docs/clan-model.md`](../docs/clan-model.md)） |
| `relationships` | 关系；类型仅 `child` / `adopted_child` / `sibling` / `spouse` / `divorced` / `partner` |
| `tree_collaborators` | 协作者（`editor`，即可提交变更；owner 不在此表，见 `trees.user_id`） |
| `tree_invites` | 协作邀请链接（一链多人；有效性看 `expires_at` / `revoked_at`） |
| `tree_change_submissions` | 协作者变更包（一次提交 = 相对某正式版的一组改动；正式树不因此变动）。`accepted` 只在 `push_tree` 事务里写入，因此恒等于「内容已在正式版里」 |
| `tree_change_items` | 变更包条目（一成员 / 一关系 / 一别名一条；`before` 用于应用前冲突判定） |
| `feedback` | 意见反馈（anon / authenticated 可 INSERT，不可读） |

函数、触发器、约束与列级权限以 SQL 为准，本文不复述。

## 如何执行

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) → 选中项目  
2. 进入 **SQL Editor**  
3. 粘贴并执行 `migrations/20261204000001_init_schema.sql` 全文  

**基准真相是 init 全量脚本，`migrations/` 下只保留它一个文件**：

- 脚本**幂等**（可重复执行），每次先 `DROP … CASCADE` 再重建。
- 代价是**会清空业务表数据**，因此只适用于开发 / 测试环境；线上数据请先导出。
- 结构有变时**直接改 init**，让「新库跑一遍 init」始终等于线上最新结构；不保留历史增量脚本。
- 已上线的库需要平滑升级时，可临时写增量执行，但**同一提交内必须把改动折回 init 并删除该增量文件**。

## Edge Functions

勿给 anon 开业务表 SELECT；读分享 / 协作邀请走函数。

| Function | 用途 |
|----------|------|
| `share-tree` | 只读分享读路径 |
| `invite-tree` | 协作邀请（创建 / 预览含邀请人 / 接受 / 撤销 / 离开 / 查创建者 / 列表） |
| `tree-changes` | 协作变更（提交 / 列表按作者分组 / 详情 / 整包拒绝）。**接受不经过它**：接受只改 owner 本机，随 `push_tree` 的 `p_resolving` 在同步事务里结案 |
| `delete-account` | 注销账号（清树 + 删 Auth 用户） |
| `verify-turnstile` | 登录/注册人机校验 |

部署示例（已 `supabase link`）：

```bash
supabase functions deploy share-tree
supabase functions deploy invite-tree
supabase functions deploy tree-changes
supabase functions deploy delete-account
supabase functions deploy verify-turnstile

# verify-turnstile 必须配置：缺了它函数直接返回 500，登录 / 注册全部失败
supabase secrets set TURNSTILE_SECRET_KEY=0x4AAA...
```

`verify-turnstile` 用的 Secret Key 与前端 `.env` 的 `VITE_TURNSTILE_SITE_KEY` 是**两个不同的值**，详见根目录 README 的「本地开发 → 配置环境变量」。
