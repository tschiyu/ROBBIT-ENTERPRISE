-- Existing cycles have no trustworthy creator. Only the owner starts with access.
create table robbit_private.cycle_access(
 cycle_id text not null, member_id uuid not null references robbit_private.members(user_id) on delete cascade,
 origin text not null check(origin in ('created','assigned','approved')),
 primary key(cycle_id,member_id)
);
create table robbit_private.invites(
 cycle_id text primary key, digest bytea unique not null, expires timestamptz not null
);
create table robbit_private.cycle_requests(
 ticket uuid primary key default gen_random_uuid(),
 cycle_id text not null references robbit_private.invites(cycle_id) on delete cascade,
 member_id uuid not null references robbit_private.members(user_id) on delete cascade,
 sent timestamptz not null default now(), unique(cycle_id,member_id)
);
alter table robbit_private.cycle_access enable row level security;
alter table robbit_private.invites enable row level security;
alter table robbit_private.cycle_requests enable row level security;
alter table robbit_private.shares add column issuer uuid;
revoke all on all tables in schema robbit_private from public,anon,authenticated;

-- Keep the original validation, optimistic locking and share rotation behind private wrappers.
alter function public.rb_save(jsonb,bigint,boolean) set schema robbit_private;
alter function public.rb_issue(text,text,text,integer,bigint) set schema robbit_private;
alter function public.rb_revoke(uuid) set schema robbit_private;
alter function public.rb_review(uuid,text) set schema robbit_private;
alter function public.rb_team() set schema robbit_private;
alter function public.rb_snapshot(uuid) set schema robbit_private;
alter function public.rb_snapshots() set schema robbit_private;
alter function public.rb_backup(text,bigint) set schema robbit_private;
create function robbit_private.allowed(cy text) returns boolean
language sql stable set search_path='' as $f$
 select exists(select from robbit_private.administrator where owner_id=auth.uid())
 or exists(select from robbit_private.cycle_access where cycle_id=cy and member_id=auth.uid())
$f$;
create function robbit_private.owner_only() returns void
language plpgsql set search_path='' as $f$
begin
 if robbit_private.admin_id()<>auth.uid() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
end $f$;
create function robbit_private.visible_links(principal uuid) returns jsonb
language sql stable set search_path='' as $f$
 select coalesce(jsonb_agg(x),'[]'::jsonb)
 from jsonb_array_elements(robbit_private.links(principal)) x where robbit_private.allowed(x->>'cycleId')
$f$;

create function robbit_private.creator_meta(principal uuid) returns jsonb
language sql stable set search_path='' as $f$
 select case when auth.uid()=principal then '{}'::jsonb else
 jsonb_build_object('created',coalesce((select jsonb_agg(cycle_id) from robbit_private.cycle_access
 where member_id=auth.uid() and origin='created'),'[]'::jsonb)) end
$f$;
create or replace function public.rb_open() returns jsonb
language plpgsql security definer set search_path='' as $f$
declare principal uuid:=robbit_private.admin_id(); b robbit_private.books%rowtype; v jsonb;
begin
 insert into robbit_private.books(owner_id) values(principal) on conflict do nothing;
 select * into strict b from robbit_private.books where owner_id=principal for share;
 perform robbit_private.admin_id();
 if auth.uid()<>principal then
  select coalesce(jsonb_agg(x order by ord),'[]'::jsonb) into v
  from jsonb_array_elements(b.data->'cycles') with ordinality t(x,ord) where robbit_private.allowed(x->>'id');
  b.data:=jsonb_build_object('schema',1,'active',v->0->>'id','cycles',v);
 end if;
 return jsonb_build_object('state',b.data,'meta',jsonb_build_object('revision',b.revision,'updatedAt',b.updated_at)||robbit_private.creator_meta(principal),
  'links',robbit_private.visible_links(principal));
end $f$;

create function public.rb_save(p_data jsonb,p_rev bigint,p_restore boolean) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare principal uuid:=robbit_private.admin_id(); b robbit_private.books%rowtype; doc jsonb:=p_data;
 visible jsonb; combined jsonb; answer jsonb; me uuid:=auth.uid();
begin
 select * into b from robbit_private.books where owner_id=principal for update;
 if not found or b.revision is distinct from p_rev then raise exception 'REVISION_CONFLICT'; end if;
 perform robbit_private.admin_id();
 if me<>principal then
  if p_restore is distinct from false then raise exception 'OWNER_REQUIRED'; end if;
  visible:=p_data->'cycles';
  if jsonb_typeof(visible) is distinct from 'array' or p_data->'schema' is distinct from '1'::jsonb
     or octet_length(p_data::text)>16777216 then raise exception 'INVALID_BOOK'; end if;
  if exists(select from jsonb_array_elements(visible) n where jsonb_typeof(n->'id') is distinct from 'string'
    or btrim(n->>'id')='' or (not robbit_private.allowed(n->>'id') and
    exists(select from jsonb_array_elements(b.data->'cycles') old where old->>'id'=n->>'id')))
    then raise exception 'SCOPE_DENIED'; end if;
  -- A delegated editor cannot remove the entire delegated cycle by omission.
  if exists(select from robbit_private.cycle_access a where a.member_id=me and a.origin<>'created'
    and not exists(select from jsonb_array_elements(visible) n where n->>'id'=a.cycle_id))
    then raise exception 'SCOPE_DENIED'; end if;
  -- Preserve other people's rows and their ordering. Append new rows only.
  select coalesce(jsonb_agg(coalesce(n.x,o.x) order by o.ord nulls last,n.ord),'[]'::jsonb) into combined
   from jsonb_array_elements(b.data->'cycles') with ordinality o(x,ord)
   full join jsonb_array_elements(visible) with ordinality n(x,ord) on o.x->>'id'=n.x->>'id'
   where n.x is not null or not robbit_private.allowed(o.x->>'id');
  doc:=jsonb_set(b.data,'{cycles}',combined);
  if not exists(select from jsonb_array_elements(combined) x where x->>'id'=doc->>'active') then
   doc:=doc||jsonb_build_object('active',combined->0->>'id');
  end if;
 end if;
 answer:=robbit_private.rb_save(doc,p_rev,p_restore);
 delete from robbit_private.invites i where p_restore or not exists(
  select from jsonb_array_elements(doc->'cycles') x where x->>'id'=i.cycle_id);
 delete from robbit_private.cycle_access a where p_restore or not exists(
  select from jsonb_array_elements(doc->'cycles') x where x->>'id'=a.cycle_id);
 if me<>principal then
  insert into robbit_private.cycle_access(cycle_id,member_id,origin)
   select n->>'id',me,'created' from jsonb_array_elements(visible) n
    where not exists(select from jsonb_array_elements(b.data->'cycles') o where o->>'id'=n->>'id');
 end if;
 return answer||robbit_private.creator_meta(principal)||jsonb_build_object('links',robbit_private.visible_links(principal));
end $f$;

create function public.rb_issue(p_cycle text,p_customer text,p_proof text,p_days integer,p_rev bigint)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare principal uuid:=robbit_private.admin_id();
begin
 perform 1 from robbit_private.books where owner_id=principal for update;
 perform robbit_private.admin_id();
 if not robbit_private.allowed(p_cycle) then raise exception 'SCOPE_DENIED'; end if;
 perform robbit_private.rb_issue(p_cycle,p_customer,p_proof,p_days,p_rev);
 update robbit_private.shares set issuer=auth.uid() where owner_id=principal and cycle_id=p_cycle and customer_id=p_customer;
 return robbit_private.visible_links(principal);
end $f$;
create function public.rb_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare principal uuid:=robbit_private.admin_id();
begin
 perform 1 from robbit_private.books where owner_id=principal for update;
 perform robbit_private.admin_id();
 if not exists(select from robbit_private.shares where id=p_id and owner_id=principal and robbit_private.allowed(cycle_id))
  then raise exception 'LINK_CHANGED'; end if;
 perform robbit_private.rb_revoke(p_id);
 return robbit_private.visible_links(principal);
end $f$;
create function public.rb_snapshots() returns jsonb language plpgsql security definer set search_path='' as $f$
begin perform robbit_private.owner_only();return robbit_private.rb_snapshots();end $f$;
create function public.rb_snapshot(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $f$
begin perform robbit_private.owner_only();return robbit_private.rb_snapshot(p_id);end $f$;
create function public.rb_backup(p_label text,p_rev bigint) returns uuid language plpgsql security definer set search_path='' as $f$
begin perform robbit_private.owner_only();return robbit_private.rb_backup(p_label,p_rev);end $f$;

create function public.rb_review(p_request uuid,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare target uuid; answer jsonb;
begin
 perform robbit_private.owner_only();
 perform 1 from robbit_private.books for update;
 select user_id into target from robbit_private.members where request_id=p_request;
 answer:=robbit_private.rb_review(p_request,p_action);
 if p_action='revoke' then
  delete from robbit_private.shares where issuer=target;
  delete from robbit_private.cycle_requests where member_id=target;
 end if;
 return answer;
end $f$;
create function public.rb_team() returns jsonb language plpgsql security definer set search_path='' as $f$
begin
 if robbit_private.admin_id()<>auth.uid() then return jsonb_build_object('role','manager','members','[]'::jsonb); end if;
 return robbit_private.rb_team();
end $f$;
-- p_member is the current rb_team request handle, never an email supplied by a client.
create function public.rb_scope(p_action text,p_cycle text,p_member uuid,p_ticket uuid,p_code text)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare principal uuid:=robbit_private.admin_id(); me uuid:=auth.uid(); target uuid; cy text:=p_cycle;
 doc jsonb; answer jsonb; token text; expiry timestamptz;
begin
 if p_action='list' then
  perform 1 from robbit_private.books where owner_id=principal for share;
  perform robbit_private.admin_id();
  select jsonb_build_object(
   'grants',coalesce((select jsonb_agg(jsonb_build_object('cycle',a.cycle_id,'member',m.request_id,'origin',a.origin))
    from robbit_private.cycle_access a join robbit_private.members m on m.user_id=a.member_id
    where me=principal or a.member_id=me),'[]'::jsonb),
   'invites',coalesce((select jsonb_agg(jsonb_build_object('cycle',i.cycle_id,'expires',i.expires))
    from robbit_private.invites i where me=principal and i.expires>statement_timestamp()),'[]'::jsonb),
   'pending',coalesce((select jsonb_agg(jsonb_build_object('ticket',r.ticket,'sent',r.sent)
     ||case when me=principal then jsonb_build_object('cycle',r.cycle_id,'email',m.email,'name',m.display_name)
       else '{}'::jsonb end order by r.sent)
    from robbit_private.cycle_requests r join robbit_private.members m on m.user_id=r.member_id
    join robbit_private.invites i on i.cycle_id=r.cycle_id
    where (me=principal or r.member_id=me) and i.expires>statement_timestamp()),'[]'::jsonb)
  ) into answer;
  return answer;
 end if;
 select data into strict doc from robbit_private.books where owner_id=principal for update;
 perform robbit_private.admin_id();
 if p_action='apply' and me<>principal then
  if p_code is null or p_code !~ '^[0-9a-f]{32}$' then raise exception 'BAD_INVITE'; end if;
  select cycle_id into cy from robbit_private.invites
   where digest=sha256(convert_to(p_code,'UTF8')) and expires>clock_timestamp();
  if not found then raise exception 'BAD_INVITE'; end if;
  if robbit_private.allowed(cy) then return jsonb_build_object('state','granted'); end if;
  insert into robbit_private.cycle_requests(cycle_id,member_id) values(cy,me)
    on conflict(cycle_id,member_id) do nothing;
  return jsonb_build_object('state','pending');
 end if;
 perform robbit_private.owner_only();
 if p_action in ('approve','reject') then
  select r.cycle_id,r.member_id into cy,target from robbit_private.cycle_requests r
   join robbit_private.invites i on i.cycle_id=r.cycle_id
   where r.ticket=p_ticket and i.expires>clock_timestamp();
  if not found then raise exception 'REVIEW_CHANGED'; end if;
  delete from robbit_private.cycle_requests where ticket=p_ticket;
  if p_action='reject' then return jsonb_build_object('state','rejected'); end if;
 end if;
 if not exists(select from jsonb_array_elements(doc->'cycles') x where x->>'id'=cy)
  then raise exception 'SCOPE_DENIED'; end if;
 if p_action in ('invite','close') then
  delete from robbit_private.invites where cycle_id=cy;
  if p_action='close' then return jsonb_build_object('state','closed'); end if;
  token:=replace(gen_random_uuid()::text,'-','');
  expiry:=clock_timestamp()+interval '168 hours';
  insert into robbit_private.invites values(cy,sha256(convert_to(token,'UTF8')),expiry);
  return jsonb_build_object('code',token,'expires',expiry);
 end if;
 if p_action in ('assign','remove') then
  select user_id into target from robbit_private.members where request_id=p_member;
 end if;
 if target is null or target=principal then raise exception 'REVIEW_CHANGED'; end if;
 if p_action in ('assign','approve') then
  if not exists(select from robbit_private.members m join auth.users u on m.user_id=u.id
    where m.user_id=target and m.state='approved' and u.email_confirmed_at is not null and lower(u.email)=m.email
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
   then raise exception 'IDENTITY_CHANGED'; end if;
  insert into robbit_private.cycle_access(cycle_id,member_id,origin)
   values(cy,target,case when p_action='assign' then 'assigned' else 'approved' end)
   on conflict do nothing;
  if not found then raise exception 'REVIEW_CHANGED'; end if;
 elsif p_action='remove' then
  delete from robbit_private.cycle_access where member_id=target and cycle_id=cy;
  if not found then raise exception 'REVIEW_CHANGED'; end if;
  delete from robbit_private.shares where issuer=target and cycle_id=cy;
 else raise exception 'SCOPE_DENIED'; end if;
 delete from robbit_private.cycle_requests where member_id=target and cycle_id=cy;
 -- Invalidate stale writers. Membership changes must never delete a newly assigned cycle.
 update robbit_private.books set revision=revision+1,updated_at=clock_timestamp() where owner_id=principal;
 return jsonb_build_object('state',p_action);
end $f$;
revoke all on all functions in schema robbit_private from public,anon,authenticated;
revoke all on function public.rb_scope(text,text,uuid,uuid,text),public.rb_review(uuid,text),
 public.rb_team(),public.rb_backup(text,bigint),public.rb_snapshot(uuid),public.rb_snapshots(),
 public.rb_save(jsonb,bigint,boolean),public.rb_issue(text,text,text,integer,bigint),public.rb_revoke(uuid)
 from public,anon,authenticated;
grant execute on function public.rb_scope(text,text,uuid,uuid,text),public.rb_review(uuid,text),
 public.rb_team(),public.rb_backup(text,bigint),public.rb_snapshot(uuid),public.rb_snapshots(),
 public.rb_save(jsonb,bigint,boolean),public.rb_issue(text,text,text,integer,bigint),public.rb_revoke(uuid)
 to authenticated;
