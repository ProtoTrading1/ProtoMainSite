-- Website-only policy. Does not update Positill, Instore or colour controls.
create schema if not exists proto_showroom_listing_policy_v1;
create table if not exists proto_showroom_listing_policy_v1.controls (
 sku text primary key check(length(sku) between 1 and 128),
 hidden boolean not null default false, allow_zero_stock boolean not null default false,
 revision integer not null check(revision>0), operation_id uuid not null,
 actor text not null, updated_at timestamptz not null default now()
);
create table if not exists proto_showroom_listing_policy_v1.audit (
 operation_id uuid primary key,request jsonb not null,previous jsonb,value jsonb not null,
 created_at timestamptz not null default now()
);
alter table proto_showroom_listing_policy_v1.controls enable row level security;
alter table proto_showroom_listing_policy_v1.audit enable row level security;
revoke all on schema proto_showroom_listing_policy_v1 from public,anon,authenticated;
grant usage on schema proto_showroom_listing_policy_v1 to service_role;
grant select,insert,update on proto_showroom_listing_policy_v1.controls to service_role;
grant select,insert on proto_showroom_listing_policy_v1.audit to service_role;
create policy service_only on proto_showroom_listing_policy_v1.controls to service_role using(true) with check(true);
create policy service_only on proto_showroom_listing_policy_v1.audit to service_role using(true) with check(true);

create or replace function public.website_showroom_listing_policy_v1(p_action text,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $function$
declare old_row proto_showroom_listing_policy_v1.controls; saved proto_showroom_listing_policy_v1.controls; replay jsonb; result jsonb;
begin
 if current_user is distinct from 'service_role' or jsonb_typeof(p_body) is distinct from 'object' then raise exception 'listing held'; end if;
 if p_action='read' then
  if jsonb_typeof(p_body->'skus') is distinct from 'array' or jsonb_array_length(p_body->'skus') not between 1 and 200 then raise exception 'listing held';end if;
  select coalesce(jsonb_agg(jsonb_build_object('sku',sku,'hidden',hidden,'allowZeroStock',allow_zero_stock,'revision',revision,'operationId',operation_id)),'[]') into result
   from proto_showroom_listing_policy_v1.controls where sku in(select jsonb_array_elements_text(p_body->'skus'));
  return result;
 end if;
 if p_action='listHidden' then
  select coalesce(jsonb_agg(jsonb_build_object('sku',c.sku,'hidden',c.hidden,'allowZeroStock',c.allow_zero_stock,'revision',c.revision,'title',w.title)),'[]') into result
   from proto_showroom_listing_policy_v1.controls c left join public.website_stock w on w.sku=c.sku where c.hidden;
  return result;
 end if;
 if p_action is distinct from 'save' or jsonb_typeof(p_body->'sku') is distinct from 'string' or length(p_body->>'sku') not between 1 and 128
  or p_body->>'sku' is distinct from trim(p_body->>'sku')
  or coalesce(p_body->>'action','') not in ('hide','restore')
  or jsonb_typeof(p_body->'allowZeroStock') is distinct from 'boolean'
  or jsonb_typeof(p_body->'actor') is distinct from 'string' or length(p_body->>'actor') not between 1 and 128
  or coalesce(p_body->>'expectedRevision','') !~ '^(0|[1-9][0-9]{0,8})$'
  or coalesce(p_body->>'operationId','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  then raise exception 'listing held';end if;
 if not exists(select 1 from public.website_stock where sku=p_body->>'sku') then raise exception 'Showroom listing must be published before visibility can be changed';end if;
 select request into replay from proto_showroom_listing_policy_v1.audit where operation_id=(p_body->>'operationId')::uuid;
 if found then
  if replay is distinct from p_body then raise exception 'listing operation changed';end if;
  return public.website_showroom_listing_policy_v1('read',jsonb_build_object('skus',jsonb_build_array(p_body->>'sku')));
 end if;
 select * into old_row from proto_showroom_listing_policy_v1.controls where sku=p_body->>'sku' for update;
 if coalesce(old_row.revision,0)<>(p_body->>'expectedRevision')::integer then raise exception 'listing conflict';end if;
 insert into proto_showroom_listing_policy_v1.controls as c(sku,hidden,allow_zero_stock,revision,operation_id,actor)
 values(p_body->>'sku',p_body->>'action'='hide',case when p_body->>'action'='hide' then coalesce(old_row.allow_zero_stock,false) else (p_body->>'allowZeroStock')::boolean end,1,(p_body->>'operationId')::uuid,p_body->>'actor')
 on conflict(sku) do update set hidden=excluded.hidden,allow_zero_stock=excluded.allow_zero_stock,revision=c.revision+1,operation_id=excluded.operation_id,actor=excluded.actor,updated_at=now()
 where c.revision=(p_body->>'expectedRevision')::integer returning * into saved;
 if not found then raise exception 'listing conflict';end if;
 insert into proto_showroom_listing_policy_v1.audit(operation_id,request,previous,value) values(saved.operation_id,p_body,to_jsonb(old_row),to_jsonb(saved));
 return public.website_showroom_listing_policy_v1('read',jsonb_build_object('skus',jsonb_build_array(p_body->>'sku')));
end $function$;
revoke all on function public.website_showroom_listing_policy_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.website_showroom_listing_policy_v1(text,jsonb) to service_role;
