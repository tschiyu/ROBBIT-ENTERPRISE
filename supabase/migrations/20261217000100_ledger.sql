-- Run in the deployment transaction. The only privileged identity is bound by the deployer.
create schema if not exists robbit_private;
revoke all on schema robbit_private from public, anon, authenticated;
create table robbit_private.administrator (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null unique references auth.users(id) on delete restrict
);
create table robbit_private.books (
  owner_id uuid primary key references robbit_private.administrator(owner_id),
  revision bigint not null default 0,
  data jsonb not null default '{"schema":1,"active":null,"cycles":[]}',
  updated_at timestamptz not null default now()
);
create table robbit_private.shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references robbit_private.books(owner_id),
  cycle_id text not null,
  customer_id text not null,
  proof_hash bytea unique not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique(owner_id,cycle_id,customer_id)
);
-- Keep every historical snapshot. Only the owner RPCs below can read or append.
create table if not exists public.robbit_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  label text not null check (char_length(label) between 1 and 120),
  data jsonb not null check (jsonb_typeof(data)='object' and data->>'schema'='1')
);
create index if not exists robbit_backups_owner_date on public.robbit_backups(user_id,created_at desc);
alter table public.robbit_backups enable row level security;
drop policy if exists "owner reads snapshots" on public.robbit_backups;
drop policy if exists "owner inserts snapshots" on public.robbit_backups;
revoke all on public.robbit_backups from public,anon,authenticated;
alter table robbit_private.administrator enable row level security;
alter table robbit_private.books enable row level security;
alter table robbit_private.shares enable row level security;
revoke all on all tables in schema robbit_private from public,anon,authenticated;

create function robbit_private.admin_id() returns uuid
language plpgsql stable set search_path = '' as $f$
declare who uuid := auth.uid();
begin
  if who is null or not exists(select 1 from robbit_private.administrator a where a.owner_id=who)
    then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  return who;
end $f$;

-- Only use this signature internally to detect that an existing recipient was changed.
create function robbit_private.identity_of(doc jsonb,cy text,cust text) returns jsonb
language sql immutable set search_path = '' as $f$
  select jsonb_build_array(u->>'name',u->>'phone')
  from jsonb_array_elements(doc->'cycles') c,
       lateral jsonb_array_elements(c->'customers') u
  where c->>'id'=cy and u->>'id'=cust and coalesce(c->>'demo','false')='false'
$f$;

create function robbit_private.links(who uuid) returns jsonb
language sql stable set search_path = '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'cycleId',s.cycle_id,
    'customerId',s.customer_id,'expiresAt',s.expires_at,'issuedAt',s.issued_at)
    order by s.expires_at),'[]'::jsonb)
  from robbit_private.shares s where s.owner_id=who and s.expires_at>statement_timestamp()
$f$;

create function public.rb_open() returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id();
begin
  insert into robbit_private.books(owner_id) values(who) on conflict do nothing;
  return (select jsonb_build_object('state',b.data,'meta',jsonb_build_object(
    'revision',b.revision,'updatedAt',b.updated_at),'links',robbit_private.links(who))
    from robbit_private.books b where owner_id=who);
end $f$;

create function public.rb_save(p_data jsonb,p_rev bigint,p_restore boolean) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id(); b robbit_private.books%rowtype; c jsonb;
begin
  select * into b from robbit_private.books where owner_id=who for update;
  if not found or b.revision is distinct from p_rev then raise exception 'REVISION_CONFLICT'; end if;
  if p_restore is null or p_data->'schema' is distinct from '1'::jsonb
    or jsonb_typeof(p_data->'cycles') is distinct from 'array'
    or octet_length(p_data::text)>16777216 then raise exception 'INVALID_BOOK'; end if;
  if exists(select 1 from jsonb_array_elements(p_data->'cycles') item group by item->>'id'
            having count(*)>1 or item->>'id' is null) then raise exception 'DUPLICATE_SCOPE'; end if;
  for c in select value from jsonb_array_elements(p_data->'cycles') loop
    if coalesce(c->>'demo','false')<>'false'
      or jsonb_typeof(c->'customers') is distinct from 'array'
      or jsonb_typeof(c->'orders') is distinct from 'array'
      or exists(select 1 from jsonb_array_elements(c->'customers') u group by u->>'id'
                having count(*)>1 or u->>'id' is null)
      then raise exception 'INVALID_SCOPE'; end if;
  end loop;
  if p_restore then
    insert into public.robbit_backups(user_id,label,data) values(who,'還原前自動快照',b.data);
  end if;
  -- Rotate trust on restore, changed recipient, removal of the cycle/customer, or expiry.
  delete from robbit_private.shares s where s.owner_id=who and (
    p_restore or s.expires_at<=now()
    or robbit_private.identity_of(p_data,s.cycle_id,s.customer_id) is null
    or robbit_private.identity_of(b.data,s.cycle_id,s.customer_id)
       is distinct from robbit_private.identity_of(p_data,s.cycle_id,s.customer_id));
  update robbit_private.books set data=p_data,revision=revision+1,updated_at=clock_timestamp()
    where owner_id=who returning * into b;
  return jsonb_build_object('revision',b.revision,'updatedAt',b.updated_at,'links',robbit_private.links(who));
end $f$;

create function public.rb_backup(p_label text,p_rev bigint) returns uuid
language plpgsql security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id(); result uuid;
begin
  insert into public.robbit_backups(user_id,label,data)
    select who,trim(p_label),data from robbit_private.books where owner_id=who and revision=p_rev
    returning id into result;
  if result is null then raise exception 'REVISION_CONFLICT'; end if;
  return result;
end $f$;
create function public.rb_snapshots() returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id();
begin
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb)
    from (select id,created_at,label from public.robbit_backups where user_id=who
          order by created_at desc limit 100) q);
end $f$;
create function public.rb_snapshot(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id();
begin
  return (select data from public.robbit_backups where user_id=who and id=p_id);
end $f$;

create function public.rb_issue(p_cycle text,p_customer text,p_proof text,p_days integer,p_rev bigint)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id(); b robbit_private.books%rowtype;
begin
  select * into b from robbit_private.books where owner_id=who for update;
  if not found or b.revision is distinct from p_rev then raise exception 'REVISION_CONFLICT'; end if;
  if p_days is null or p_days not in (1,7,30,90) or p_proof is null or p_proof !~ '^[a-f0-9]{64}$'
    or robbit_private.identity_of(b.data,p_cycle,p_customer) is null
    then raise exception 'INVALID_SCOPE'; end if;
  insert into robbit_private.shares(owner_id,cycle_id,customer_id,proof_hash,expires_at)
    values(who,p_cycle,p_customer,sha256(convert_to(p_proof,'UTF8')),now()+p_days*interval '24 hours')
    on conflict(owner_id,cycle_id,customer_id) do update
    set id=gen_random_uuid(),proof_hash=excluded.proof_hash,issued_at=now(),expires_at=excluded.expires_at;
  return robbit_private.links(who);
end $f$;
create function public.rb_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare who uuid := robbit_private.admin_id();
begin
  perform 1 from robbit_private.books where owner_id=who for update;
  delete from robbit_private.shares where owner_id=who and id=p_id;
  if not found then raise exception 'LINK_CHANGED'; end if;
  return robbit_private.links(who);
end $f$;

-- This is the only anonymous endpoint. Never accept a scope from the viewer.
-- Construct each nested object explicitly. Never pass through an order/line/payment object.
create function public.rb_statement(p_proof text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $f$
declare s robbit_private.shares%rowtype; c jsonb; recipient text; items jsonb;
begin
  if p_proof is null or p_proof !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into s from robbit_private.shares where proof_hash=sha256(convert_to(p_proof,'UTF8'))
    and expires_at>clock_timestamp();
  if not found then return null; end if;
  select cycle,u->>'name' into c,recipient from robbit_private.books b,
    lateral jsonb_array_elements(b.data->'cycles') cycle,
    lateral jsonb_array_elements(cycle->'customers') u
    where b.owner_id=s.owner_id and cycle->>'id'=s.cycle_id and u->>'id'=s.customer_id
    and coalesce(cycle->>'demo','false')='false';
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
     'number',case when (o->>'id') ~ '^[a-fA-F0-9]{8}-[a-fA-F0-9-]{27}$' then upper(left(o->>'id',8)) else '—' end,
     'date',o->>'date','fulfillment',o->>'fulfillment',
     'discount',(o->>'discount')::bigint,'shipping',(o->>'shipping')::bigint,
     'lines',(select coalesce(jsonb_agg(jsonb_build_object(
       'name',l->>'name','unit',l->>'unit','qty',(l->>'qty')::integer,'price',(l->>'price')::bigint)
       order by ord),'[]'::jsonb) from jsonb_array_elements(o->'lines') with ordinality as line(l,ord)),
     'payments',(select coalesce(jsonb_agg(jsonb_build_object(
       'date',p->>'date','amount',(p->>'amount')::bigint,
       'method',case when p->>'method' in ('現金','轉帳','LINE Pay','信用卡') then p->>'method' else '其他' end)
       order by p->>'date',ord),'[]'::jsonb) from jsonb_array_elements(o->'payments') with ordinality as pay(p,ord))
    ) order by o->>'date' desc, o->>'id'),'[]'::jsonb)
  into items from jsonb_array_elements(c->'orders') o
    where o->>'customerId'=s.customer_id and o->'canceled'='false'::jsonb;
  return jsonb_build_object('name',recipient,'start',c->>'start','end',c->>'end',
    'orders',items,'expiresAt',s.expires_at,'checkedAt',clock_timestamp());
end $f$;

revoke all on all functions in schema robbit_private from public,anon,authenticated;
revoke all on function public.rb_open(),public.rb_save(jsonb,bigint,boolean),
 public.rb_backup(text,bigint),public.rb_snapshots(),public.rb_snapshot(uuid),
 public.rb_issue(text,text,text,integer,bigint),public.rb_revoke(uuid),
 public.rb_statement(text) from public,anon,authenticated;
grant execute on function public.rb_open(),public.rb_save(jsonb,bigint,boolean),
 public.rb_backup(text,bigint),public.rb_snapshots(),public.rb_snapshot(uuid),
 public.rb_issue(text,text,text,integer,bigint),public.rb_revoke(uuid) to authenticated;
grant execute on function public.rb_statement(text) to anon;
