-- 用户反馈表
create table public.feedback (
  id         bigserial    primary key,
  nickname   text,
  content    text         not null,
  created_at timestamptz  not null default now()
);

-- 启用 RLS：匿名用户只能插入，不能读取
alter table public.feedback enable row level security;

create policy "allow anon insert"
  on public.feedback
  for insert
  to anon
  with check (true);
