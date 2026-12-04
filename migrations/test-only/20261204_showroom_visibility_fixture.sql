-- TEST PROJECT pyrwimlmmruxtuxhdsom ONLY. Never apply this fixture in production.
create table proto_showroom_listing_policy_v1.test_fixture(sku text primary key,images jsonb not null,labels jsonb not null,unavailable jsonb not null);
create table proto_showroom_listing_policy_v1.test_orders(operation_id uuid primary key,actor uuid not null,items jsonb not null,created_at timestamptz not null default now());
alter table proto_showroom_listing_policy_v1.test_fixture enable row level security;
alter table proto_showroom_listing_policy_v1.test_orders enable row level security;
grant select on proto_showroom_listing_policy_v1.test_fixture to service_role;
grant select,insert on proto_showroom_listing_policy_v1.test_orders to service_role;
create policy service_only on proto_showroom_listing_policy_v1.test_fixture to service_role using(true);
create policy service_only on proto_showroom_listing_policy_v1.test_orders to service_role using(true) with check(true);
create or replace function public.showroom_policy_test_fixture_v1() returns jsonb language sql security invoker set search_path=pg_catalog as $$select coalesce(jsonb_agg(to_jsonb(f)),'[]') from proto_showroom_listing_policy_v1.test_fixture f$$;
revoke all on function public.showroom_policy_test_fixture_v1() from public,anon,authenticated;
grant execute on function public.showroom_policy_test_fixture_v1() to service_role;
create or replace function public.showroom_policy_test_capture_v1(p_operation uuid,p_actor uuid,p_items jsonb) returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare previous proto_showroom_listing_policy_v1.test_orders; line jsonb;code text;
begin
 if current_user is distinct from 'service_role' or p_actor is null or p_operation is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 3 then raise exception 'Test capture held';end if;
 for line in select jsonb_array_elements(p_items) loop
  code:=line#>>'{product,sku}';
  if code not in ('TEST-SHOWROOM-SINGLE-20261204','TEST-SHOWROOM-COLOURS-20261204') or code is null or jsonb_typeof(line->'qty') is distinct from 'number' or (line->>'qty')::numeric not between 1 and 100 then raise exception 'Test capture held';end if;
  perform 1 from proto_showroom_listing_policy_v1.controls where sku=code for share;
  if exists(select 1 from proto_showroom_listing_policy_v1.controls where sku=code and hidden) then raise exception 'Test listing hidden';end if;
  if code='TEST-SHOWROOM-COLOURS-20261204' and line->>'preference'='Blue' then raise exception 'Blue unavailable';end if;
 end loop;
 select * into previous from proto_showroom_listing_policy_v1.test_orders where operation_id=p_operation;
 if found then if previous.actor is distinct from p_actor or previous.items is distinct from p_items then raise exception 'Test order changed';end if;
 else insert into proto_showroom_listing_policy_v1.test_orders values(p_operation,p_actor,p_items,now());end if;
 return jsonb_build_object('operationId',p_operation,'testOnly',true,'captured',true);
end $$;
revoke all on function public.showroom_policy_test_capture_v1(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.showroom_policy_test_capture_v1(uuid,uuid,jsonb) to service_role;
