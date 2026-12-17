-- ROBBIT ENTERPRISE V1.1 (schema 1, unchanged): private append-only backup snapshots.
create table if not exists public.robbit_backups (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 label text not null check (char_length(label) between 1 and 120),
 data jsonb not null check (jsonb_typeof(data)='object' and data->>'schema'='1')
);
create index if not exists robbit_backups_owner_date on public.robbit_backups (user_id, created_at desc);
alter table public.robbit_backups enable row level security;
revoke all on public.robbit_backups from anon, authenticated;
grant select, insert on public.robbit_backups to authenticated;
drop policy if exists "owner reads snapshots" on public.robbit_backups;
create policy "owner reads snapshots" on public.robbit_backups for select to authenticated using ((select auth.uid())=user_id);
drop policy if exists "owner inserts snapshots" on public.robbit_backups;
create policy "owner inserts snapshots" on public.robbit_backups for insert to authenticated with check ((select auth.uid())=user_id);
-- No update/delete grant or policy: app cannot overwrite/delete older backups.
