-- 婚姻名分（attrs.kind）与子女出身标注（attrs.legitimacy）已废弃，前端加载时自动清除；
-- 离婚边新增选填离婚日期 attrs.divorceDate（公历）/ attrs.divorceDateLunar（农历原文）。
-- attrs 为 jsonb，无需改表结构，仅更新列注释（可重复执行）。

COMMENT ON COLUMN public.relationships.attrs IS '关系附加属性：婚姻边存婚序 orderBy、离婚日期 divorceDate / divorceDateLunar，亲子边存另一方父母 otherParentId，兄弟姐妹边存长者 elderId';
