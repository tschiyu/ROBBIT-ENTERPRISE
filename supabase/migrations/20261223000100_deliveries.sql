-- V2.8.0: read-only customer delivery projection. Existing books are not rewritten.
create function robbit_private.delivery_view(o jsonb) returns jsonb
language sql stable set search_path = '' as $f$
with ordered as (
  select l->>'productId' pid, (array_agg(l->>'name' order by ord))[1] name,
    (array_agg(l->>'unit' order by ord))[1] unit, sum((l->>'qty')::bigint) ordered, min(ord) ordinal
  from jsonb_array_elements(o->'lines') with ordinality as line(l,ord)
  group by l->>'productId'
), batches as (
  select b, ord from jsonb_array_elements(case when jsonb_typeof(o->'deliveries')='array'
      then o->'deliveries' else '[]'::jsonb end) with ordinality as batch(b,ord)
), picked as (
  select i->>'productId' pid, sum((i->>'qty')::bigint) delivered
  from batches cross join lateral jsonb_array_elements(b->'items') i group by i->>'productId'
)
select jsonb_build_object(
  'deliveryProgress', (select coalesce(jsonb_agg(jsonb_build_object(
    'name',p.name,'unit',p.unit,'ordered',p.ordered,
    'delivered',case when not exists(select 1 from batches) and o->>'fulfillment'='已交付'
      then p.ordered else coalesce(q.delivered,0) end) order by p.ordinal),'[]'::jsonb)
    from ordered p left join picked q on p.pid=q.pid),
  'deliveries',(select coalesce(jsonb_agg(jsonb_build_object(
    'date',b->>'date','items',(select coalesce(jsonb_agg(jsonb_build_object(
      'name',p.name,'unit',p.unit,'qty',(i->>'qty')::bigint) order by iord),'[]'::jsonb)
      from jsonb_array_elements(b->'items') with ordinality as item(i,iord)
      join ordered p on p.pid=i->>'productId')) order by b->>'date', ord),'[]'::jsonb) from batches)
);
$f$;
revoke all on function robbit_private.delivery_view(jsonb) from public,anon,authenticated;

create or replace function public.rb_statement(p_proof text) returns jsonb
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
    ) || robbit_private.delivery_view(o) order by o->>'date' desc, o->>'id'),'[]'::jsonb)
  into items from jsonb_array_elements(c->'orders') o
    where o->>'customerId'=s.customer_id and o->'canceled'='false'::jsonb;
  return jsonb_build_object('name',recipient,'start',c->>'start','end',c->>'end',
    'orders',items,'expiresAt',s.expires_at,'checkedAt',clock_timestamp());
end $f$;
revoke all on function public.rb_statement(text) from public,anon,authenticated;
grant execute on function public.rb_statement(text) to anon;
