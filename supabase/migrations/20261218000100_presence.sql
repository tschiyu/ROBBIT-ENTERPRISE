-- V2.5.0: short-lived per-window manager presence, never part of the ledger.
create table robbit_private.manager_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  last_seen timestamptz not null,
  primary key(user_id,session_id)
);
alter table robbit_private.manager_presence enable row level security;
revoke all on robbit_private.manager_presence from public,anon,authenticated;
create index manager_presence_seen on robbit_private.manager_presence(last_seen);

create function public.rb_presence(p_session uuid,p_online boolean) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare principal uuid := robbit_private.admin_id();
  me uuid := auth.uid(); ts timestamptz := statement_timestamp(); result jsonb;
begin
  if p_session is null or p_online is null then raise exception 'INVALID_PRESENCE'; end if;
  -- Use only server time and authenticated identity. A tab can leave only
  -- its own session; stale sessions expire even if the browser is killed.
  delete from robbit_private.manager_presence where last_seen < ts - interval '90 seconds';
  if p_online then
    insert into robbit_private.manager_presence(user_id,session_id,last_seen)
    values(me,p_session,ts)
    on conflict(user_id,session_id) do update set last_seen=greatest(excluded.last_seen,manager_presence.last_seen);
  else
    delete from robbit_private.manager_presence where user_id=me and session_id=p_session;
  end if;
  with admins as (
    select u.id,u.email,case when u.id=principal then '主管理者' else m.display_name end as name,
      case when u.id=principal then 'owner' else 'manager' end as role,
      case when u.id=principal then '-infinity'::timestamptz else m.decided_at end as since
    from auth.users u left join robbit_private.members m on m.user_id=u.id
    where u.email_confirmed_at is not null and coalesce(u.email,'')<>''
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=ts)
      and (u.id=principal or (m.state='approved' and m.email=lower(u.email)))
  ), seen as (
    select a.id,a.email,a.name,a.role,max(p.last_seen) as last_seen
    from admins a left join robbit_private.manager_presence p
      on a.id=p.user_id and p.last_seen >= ts - interval '90 seconds' and p.last_seen>=a.since
    group by a.id,a.email,a.name,a.role
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'email',email,'name',name,'role',role,'self',id=me,
    'online',last_seen is not null,'lastSeen',last_seen
  ) order by (last_seen is not null) desc,(role='owner') desc,email),'[]'::jsonb)
  into result from seen;
  return jsonb_build_object('asOf',ts,'members',result);
end $f$;
revoke all on function public.rb_presence(uuid,boolean) from public,anon,authenticated;
grant execute on function public.rb_presence(uuid,boolean) to authenticated;
