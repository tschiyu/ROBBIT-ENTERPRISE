-- V2.1.0. The owner and the key of the existing book never change.
-- Application metadata is untrusted, and can only create a pending request.
create table robbit_private.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  request_id uuid not null unique default gen_random_uuid(),
  email text not null,
  display_name text not null,
  state text not null default 'pending' check (state in ('pending','approved','rejected','revoked')),
  requested_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid,
  check (decided_by is distinct from user_id)
);
alter table robbit_private.members enable row level security;
revoke all on robbit_private.members from public, anon, authenticated;

-- Auth owns verification. Never authorize from the request body, email alone or JWT metadata.
create function robbit_private.member_role() returns text
language sql stable set search_path = '' as $f$
  select coalesce((
    select case
      when u.email_confirmed_at is null or coalesce(u.email,'')='' then 'unconfirmed'
      when exists(select 1 from robbit_private.administrator a where a.owner_id=u.id) then 'owner'
      when m.user_id is null then 'none'
      when lower(u.email) <> m.email then 'changed'
      when m.state='approved' then 'manager'
      else m.state end
      from auth.users u left join robbit_private.members m on m.user_id=u.id
      where u.id=auth.uid() and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=statement_timestamp())
  ),'none')
$f$;

-- All existing read/write, backup and customer-share RPCs already use this guard.
create or replace function robbit_private.admin_id() returns uuid
language plpgsql stable set search_path = '' as $f$
declare principal uuid;
begin
  if robbit_private.member_role() not in ('owner','manager') then
    raise exception 'ADMIN_REQUIRED' using errcode='42501';
  end if;
  select owner_id into strict principal from robbit_private.administrator;
  return principal;
end $f$;

-- Materialize verified registrations when the applicant checks status or an admin opens the queue.
-- No trigger on auth.users. Changing user metadata cannot overwrite a previous decision.
create function robbit_private.collect_applications(only_user uuid) returns void
language sql set search_path = '' as $f$
  insert into robbit_private.members (user_id,email,display_name,requested_at)
  select u.id,lower(u.email),
    coalesce(nullif(left(btrim(u.raw_user_meta_data->>'robbit_name'),40),''),'未填寫姓名'),
    u.email_confirmed_at
    from auth.users u
    where (only_user is null or u.id=only_user)
      and u.raw_user_meta_data->>'robbit_application'='team-v1'
      and u.email_confirmed_at is not null and u.confirmation_sent_at is not null
      and u.deleted_at is null and coalesce(u.email,'')<>''
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and not exists (select 1 from robbit_private.administrator a where a.owner_id=u.id)
      and not exists (select 1 from robbit_private.members m where m.user_id=u.id)
    on conflict(user_id) do nothing
$f$;

-- An unapproved applicant can read only their own status. No roster, count or ledger is returned.
create function public.rb_access() returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare who uuid := auth.uid(); role_name text;
begin
  if who is null then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  role_name:=robbit_private.member_role();
  if role_name='none' then
    perform robbit_private.collect_applications(who);
    role_name:=robbit_private.member_role();
  end if;
  return jsonb_build_object('role',role_name);
end $f$;

create function public.rb_team() returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare principal uuid := robbit_private.admin_id(); result jsonb;
begin
  perform robbit_private.collect_applications(null);
  select coalesce(jsonb_agg(jsonb_build_object(
    'request',m.request_id,'email',m.email,'name',m.display_name,
    'state',m.state,'requestedAt',m.requested_at,'decidedAt',m.decided_at,
    'reviewer',r.email,'self',m.user_id=auth.uid(),
    'valid',u.email_confirmed_at is not null and lower(u.email)=m.email and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=statement_timestamp())
  ) order by m.requested_at desc, m.request_id),'[]'::jsonb)
  into result from robbit_private.members m
    join auth.users u on u.id=m.user_id
    left join auth.users r on r.id=m.decided_by;
  return jsonb_build_object(
    'owner',(select email from auth.users where id=principal),
    'role',robbit_private.member_role(),'members',result);
end $f$;

create function public.rb_review(p_request uuid,p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare me uuid := auth.uid(); principal uuid; target robbit_private.members%rowtype; next_state text;
begin
  -- Serialize reviewer decisions including simultaneous loss of a reviewer's own authority.
  principal:=robbit_private.admin_id();
  perform pg_advisory_xact_lock(778215921);
  principal:=robbit_private.admin_id();
  select * into target from robbit_private.members where request_id=p_request for update;
  if not found or target.user_id in (me,principal) then raise exception 'REVIEW_CHANGED'; end if;
  if p_action in ('revoke','restore') and me<>principal then
    raise exception 'OWNER_REQUIRED' using errcode='42501';
  end if;
  next_state:=case
    when p_action='approve' and target.state='pending' then 'approved'
    when p_action='reject' and target.state='pending' then 'rejected'
    when p_action='revoke' and target.state='approved' then 'revoked'
    when p_action='restore' and target.state in ('rejected','revoked') then 'approved'
    end;
  if next_state is null then raise exception 'REVIEW_CHANGED'; end if;
  if next_state='approved' and not exists(
    select 1 from auth.users u where u.id=target.user_id and lower(u.email)=target.email
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp()))
    then raise exception 'IDENTITY_CHANGED'; end if;
  update robbit_private.members set state=next_state, request_id=gen_random_uuid(),
    decided_by=me, decided_at=clock_timestamp() where user_id=target.user_id;
  return jsonb_build_object('state',next_state);
end $f$;

revoke all on all functions in schema robbit_private from public, anon, authenticated;
revoke all on function public.rb_access(), public.rb_team(), public.rb_review(uuid,text)
  from public,anon,authenticated;
grant execute on function public.rb_access(), public.rb_team(), public.rb_review(uuid,text)
  to authenticated;
