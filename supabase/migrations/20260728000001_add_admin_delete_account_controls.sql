-- 管理员名单
create table if not exists public.admin_accounts (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       text not null default 'admin' check (role in ('admin', 'super_admin')),
  is_active  boolean not null default true,
  note       text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.admin_accounts enable row level security;

create trigger admin_accounts_updated_at
  before update on public.admin_accounts
  for each row execute function public.set_updated_at();

-- 管理员操作日志
create table if not exists public.admin_operation_logs (
  id                   bigserial primary key,
  request_id           uuid not null unique,
  operator_user_id     uuid not null references auth.users(id) on delete restrict,
  operation_type       text not null,
  target_user_id       uuid,
  target_resource_type text,
  target_resource_id   text,
  reason               text not null,
  ticket_id            text not null,
  request_payload      jsonb not null default '{}'::jsonb,
  status               text not null check (status in ('pending', 'success', 'failed', 'rejected')),
  error_code           text,
  error_message        text,
  created_at           timestamptz not null default now(),
  finished_at          timestamptz,
  updated_at           timestamptz not null default now()
);

alter table public.admin_operation_logs enable row level security;

create index if not exists idx_admin_operation_logs_operator
  on public.admin_operation_logs(operator_user_id);

create index if not exists idx_admin_operation_logs_target_user
  on public.admin_operation_logs(target_user_id);

create index if not exists idx_admin_operation_logs_type
  on public.admin_operation_logs(operation_type);

create index if not exists idx_admin_operation_logs_created_at
  on public.admin_operation_logs(created_at desc);

create trigger admin_operation_logs_updated_at
  before update on public.admin_operation_logs
  for each row execute function public.set_updated_at();
