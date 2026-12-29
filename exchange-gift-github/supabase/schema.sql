-- Toàn bộ dữ liệu nằm trong một dòng. Chỉ Edge Function đọc và ghi được.
create table if not exists public.app_state (
  id int primary key check (id = 1),
  version bigint not null default 0,
  data jsonb not null default '{}'::jsonb
);
alter table public.app_state enable row level security;
revoke all on public.app_state from anon, authenticated;
grant select, update on public.app_state to service_role;
insert into public.app_state (id) values (1) on conflict do nothing;
