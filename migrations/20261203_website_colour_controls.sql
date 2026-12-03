-- Website wording/option availability only. Never updates catalogue stock.
create schema if not exists proto_website_colour_controls_v1;
create table if not exists proto_website_colour_controls_v1.controls (
 destination text not null check(destination in ('website','instore')),sku text not null,current_image text not null,image_url text not null,
 description text not null default '' check(length(description)<=500),unavailable boolean not null default false,
 revision integer not null check(revision>0),operation_id uuid not null,updated_by text not null,updated_at timestamptz not null default now(),
 primary key(destination,sku,current_image,image_url)
);
create table if not exists proto_website_colour_controls_v1.audit (
 operation_id uuid primary key,actor text not null,request jsonb not null,previous jsonb,value jsonb not null,created_at timestamptz not null default now()
);
alter table proto_website_colour_controls_v1.controls enable row level security;
alter table proto_website_colour_controls_v1.audit enable row level security;
revoke all on schema proto_website_colour_controls_v1 from public,anon,authenticated;
grant usage on schema proto_website_colour_controls_v1 to service_role;
grant select,insert,update on proto_website_colour_controls_v1.controls to service_role;
grant select,insert on proto_website_colour_controls_v1.audit to service_role;
do $policy$ begin
 if not exists(select 1 from pg_policies where schemaname='proto_website_colour_controls_v1' and tablename='controls' and policyname='service_only')then
  create policy service_only on proto_website_colour_controls_v1.controls to service_role using(true) with check(true);
 end if;
 if not exists(select 1 from pg_policies where schemaname='proto_website_colour_controls_v1' and tablename='audit' and policyname='service_only')then
  create policy service_only on proto_website_colour_controls_v1.audit to service_role using(true) with check(true);
 end if;
end $policy$;

create or replace function public.website_colour_controls_v1(p_action text,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog
as $function$
declare source_row record; current_main text; previous_row proto_website_colour_controls_v1.controls; saved proto_website_colour_controls_v1.controls; replay record; result jsonb:='[]'::jsonb; records jsonb;
begin
 if current_user is distinct from 'service_role' or jsonb_typeof(p_body) is distinct from 'object' or coalesce(p_body->>'destination','') not in ('website','instore') then raise exception 'colour held';end if;
 if p_action='read' then
  if jsonb_typeof(p_body->'skus') is distinct from 'array' or jsonb_array_length(p_body->'skus') not between 1 and 200 then raise exception 'colour held';end if;
  for source_row in
   select w.sku,w.image_url_one as image,w.title,array_remove(array[w.image_url_one,w.image_url_two,w.image_url_three,w.image_url_four],null) as images from public.website_stock w where p_body->>'destination'='website' and w.sku in(select jsonb_array_elements_text(p_body->'skus'))
   union all select e.sku,e.image_url,e.title,array[e.image_url] from public.extended_range_items e where p_body->>'destination'='instore' and e.sku in(select jsonb_array_elements_text(p_body->'skus'))
  loop
   select coalesce(jsonb_agg(jsonb_build_object('image',c.image_url,'description',c.description,'unavailable',c.unavailable,'revision',c.revision,'operationId',c.operation_id)),'[]') into records
    from proto_website_colour_controls_v1.controls c where c.destination=p_body->>'destination' and c.sku=source_row.sku and c.current_image=source_row.image;
   result:=result||jsonb_build_array(jsonb_build_object('sku',source_row.sku,'currentImage',source_row.image,'title',source_row.title,'images',to_jsonb(source_row.images),'controls',records));
  end loop;return result;
 elsif p_action is distinct from 'save' then raise exception 'colour held';end if;
 if jsonb_typeof(p_body->'sku') is distinct from 'string' or length(p_body->>'sku') not between 1 and 128
  or jsonb_typeof(p_body->'description') is distinct from 'string' or length(p_body->>'description')>500
  or jsonb_typeof(p_body->'unavailable') is distinct from 'boolean' or jsonb_typeof(p_body->'actor') is distinct from 'string' or length(p_body->>'actor') not between 1 and 128
  or coalesce(p_body->>'expectedRevision','') !~ '^(0|[1-9][0-9]{0,8})$'
  or coalesce(p_body->>'operationId','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  or jsonb_typeof(p_body->'verifiedImages') is distinct from 'array' or jsonb_array_length(p_body->'verifiedImages') not between 1 and 200
  or jsonb_typeof(p_body->'image') is distinct from 'string' or not(p_body->'verifiedImages' ? (p_body->>'image')) then raise exception 'colour held';end if;
 select image into current_main from (
  select image_url_one as image from public.website_stock where p_body->>'destination'='website' and sku=p_body->>'sku'
  union all select image_url from public.extended_range_items where p_body->>'destination'='instore' and sku=p_body->>'sku'
 ) s;
 if current_main is null or current_main is distinct from p_body->>'currentImage' then raise exception 'colour source changed';end if;
 select * into replay from proto_website_colour_controls_v1.audit where operation_id=(p_body->>'operationId')::uuid;
 if found then
  if replay.request is distinct from p_body then raise exception 'colour operation changed';end if;
  return public.website_colour_controls_v1('read',jsonb_build_object('destination',p_body->>'destination','skus',jsonb_build_array(p_body->>'sku')));
 end if;
 select * into previous_row from proto_website_colour_controls_v1.controls where destination=p_body->>'destination' and sku=p_body->>'sku' and current_image=current_main and image_url=p_body->>'image' for update;
 if coalesce(previous_row.revision,0)<>(p_body->>'expectedRevision')::integer then raise exception 'colour conflict';end if;
 insert into proto_website_colour_controls_v1.controls as c(destination,sku,current_image,image_url,description,unavailable,revision,operation_id,updated_by)
 values(p_body->>'destination',p_body->>'sku',current_main,p_body->>'image',p_body->>'description',(p_body->>'unavailable')::boolean,1,(p_body->>'operationId')::uuid,p_body->>'actor')
 on conflict(destination,sku,current_image,image_url) do update set description=excluded.description,unavailable=excluded.unavailable,revision=c.revision+1,operation_id=excluded.operation_id,updated_by=excluded.updated_by,updated_at=now()
 where c.revision=(p_body->>'expectedRevision')::integer returning * into saved;
 if not found then raise exception 'colour conflict';end if;
 insert into proto_website_colour_controls_v1.audit(operation_id,actor,request,previous,value) values(saved.operation_id,p_body->>'actor',p_body,to_jsonb(previous_row),to_jsonb(saved));
 if p_body->>'destination'='instore' then
  update proto_instore_content_v1.state set generation=generation+1 where id;
 end if;
 return public.website_colour_controls_v1('read',jsonb_build_object('destination',p_body->>'destination','skus',jsonb_build_array(p_body->>'sku')));
end $function$;
revoke all on function public.website_colour_controls_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.website_colour_controls_v1(text,jsonb) to service_role;
