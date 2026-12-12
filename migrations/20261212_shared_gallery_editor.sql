-- Shared option labels/order/cover only. The published product source image,
-- stock, prices, descriptions and availability controls remain separate.
begin;
create schema if not exists proto_shared_gallery_v1;
revoke all on schema proto_shared_gallery_v1 from public, anon, authenticated;
create table if not exists proto_shared_gallery_v1.families (
  destination text not null check (destination in ('website','instore')),
  sku text not null,
  anchor text not null,
  options jsonb not null check (jsonb_typeof(options)='array'),
  main_option_id text,
  revision integer not null default 0 check (revision >= 0),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (destination, sku, anchor)
);
create table if not exists proto_shared_gallery_v1.operations (
  operation uuid primary key,
  destination text not null,
  sku text not null,
  request jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
alter table proto_shared_gallery_v1.families enable row level security;
alter table proto_shared_gallery_v1.operations enable row level security;
grant usage on schema proto_shared_gallery_v1 to service_role;
grant select,insert,update on proto_shared_gallery_v1.families to service_role;
grant select,insert on proto_shared_gallery_v1.operations to service_role;
revoke all on proto_shared_gallery_v1.families, proto_shared_gallery_v1.operations from public,anon,authenticated;
do $policies$ begin
  if not exists(select 1 from pg_policies where schemaname='proto_shared_gallery_v1' and tablename='families' and policyname='service_only') then
    create policy service_only on proto_shared_gallery_v1.families to service_role using(true) with check(true);
  end if;
  if not exists(select 1 from pg_policies where schemaname='proto_shared_gallery_v1' and tablename='operations' and policyname='service_only') then
    create policy service_only on proto_shared_gallery_v1.operations to service_role using(true) with check(true);
  end if;
end $policies$;

create or replace function public.catalogue_shared_gallery_v1(action text, body jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $function$
declare dest text:=body->>'destination'; code text; anchor_url text; current_url text;
  baseline jsonb; base_options jsonb; saved proto_shared_gallery_v1.families%rowtype;
  opts jsonb; option_row jsonb; aliases jsonb; requested jsonb; op uuid; prior proto_shared_gallery_v1.operations%rowtype;
  target_id text; target_label text; target_image text; main_id text; item_count integer; result jsonb; skus jsonb;
begin
  if current_user is distinct from 'service_role' or jsonb_typeof(body) is distinct from 'object'
    or coalesce(dest,'') not in ('website','instore') then raise exception 'shared gallery denied'; end if;
  if action='read' then
    skus:=body->'skus';
    if jsonb_typeof(skus) is distinct from 'array' or jsonb_array_length(skus) not between 1 and 200 then raise exception 'bad shared gallery read'; end if;
    result:='[]'::jsonb;
    for code in select jsonb_array_elements_text(skus) loop
      if length(code) not between 1 and 128 then raise exception 'bad sku'; end if;
      if upper(code) in ('KBRA2013','8-34','8640000274') or exists(select 1 from public.product_group_members where website_sku=code) then continue; end if;
      if dest='website' then
        select coalesce(nullif(image_url_one,''),nullif(image_url_two,''),nullif(image_url_three,''),nullif(image_url_four,''))
          into current_url from public.website_stock where sku=code;
      else
        select image_url into current_url from public.extended_range_items where sku=code;
      end if;
      select * into saved from proto_shared_gallery_v1.families where destination=dest and sku=code and anchor=current_url;
      baseline:=null;
      if jsonb_typeof(body->'baselines')='array' then
        select value into baseline from jsonb_array_elements(body->'baselines') where value->>'sku'=code limit 1;
      end if;
      if saved.sku=code then
        if saved.anchor is distinct from current_url then continue; end if;
        opts:=saved.options; anchor_url:=saved.anchor; main_id:=saved.main_option_id;
      elsif baseline is not null then
        anchor_url:=baseline->>'anchor'; base_options:=baseline->'options';
        if anchor_url is null or anchor_url is distinct from current_url then continue; end if;
        if jsonb_typeof(base_options) is distinct from 'array' or jsonb_array_length(base_options)<2 or jsonb_array_length(base_options)>30 then raise exception 'shared gallery baseline changed'; end if;
        opts:=base_options; main_id:=null;
      else
        continue;
      end if;
      result:=result||jsonb_build_array(jsonb_build_object('sku',code,'anchor',anchor_url,'revision',coalesce(saved.revision,0),'mainOptionId',main_id,'options',opts));
    end loop;
    return result;
  end if;
  if action is distinct from 'save' then raise exception 'invalid shared gallery action'; end if;
  code:=body->>'sku'; anchor_url:=body->>'anchor'; baseline:=body->'baseline'; base_options:=baseline->'options';
  if length(code) not between 1 and 128 or length(body->>'actor') not between 1 and 128
    or coalesce(body->>'revision','') !~ '^(0|[1-9][0-9]{0,8})$'
    or coalesce(body->>'operation','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    or jsonb_typeof(base_options) is distinct from 'array' or jsonb_array_length(base_options) not between 2 and 30 then raise exception 'bad shared gallery save'; end if;
  op:=(body->>'operation')::uuid;
  perform pg_advisory_xact_lock(hashtextextended(dest||':'||code,0));
  if upper(code) in ('KBRA2013','8-34','8640000274') or exists(select 1 from public.product_group_members where website_sku=code) then raise exception 'special or separate stock group cannot be a shared option'; end if;
  if dest='website' then
    select coalesce(nullif(image_url_one,''),nullif(image_url_two,''),nullif(image_url_three,''),nullif(image_url_four,'')) into current_url from public.website_stock where sku=code for share;
  else
    select image_url into current_url from public.extended_range_items where sku=code for share;
  end if;
  if current_url is null or current_url is distinct from anchor_url or baseline->>'anchor' is distinct from anchor_url then raise exception 'shared gallery source changed'; end if;
  select * into prior from proto_shared_gallery_v1.operations where operation=op;
  if found then
    if prior.request is distinct from body-'baseline' then raise exception 'shared gallery operation changed'; end if;
    return prior.result;
  end if;
  select * into saved from proto_shared_gallery_v1.families where destination=dest and sku=code and anchor=anchor_url for update;
  if found then
    if saved.anchor is distinct from anchor_url or saved.revision<>(body->>'revision')::integer then raise exception 'shared gallery conflict'; end if;
    opts:=saved.options; main_id:=saved.main_option_id;
  else
    if (body->>'revision')::integer<>0 then raise exception 'shared gallery conflict'; end if;
    opts:=base_options; main_id:=null;
  end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(opts))<>jsonb_array_length(opts)
    or exists(select 1 from jsonb_array_elements(opts) x where coalesce(x->>'id','')='' or coalesce(x->>'label','')='' or coalesce(x->>'image','')='') then raise exception 'bad options'; end if;
  if body->>'action'='add' then
    target_id:=gen_random_uuid()::text; target_label:=body->>'label'; target_image:=body->>'image';
    if length(target_label) not between 1 and 80 or target_label<>btrim(target_label)
      or jsonb_typeof(body->'uploadedImage') is distinct from 'object'
      or body#>>'{uploadedImage,url}' is distinct from target_image
      or body#>>'{uploadedImage,mime}' not in ('image/jpeg','image/png','image/webp')
      or coalesce(body#>>'{uploadedImage,sha256}','') !~ '^[a-f0-9]{64}$'
      or coalesce(body#>>'{uploadedImage,bytes}','') !~ '^[1-9][0-9]{0,7}$'
      or target_image !~ ('^https://yiqsvwajozafvalwcero[.]supabase[.]co/storage/v1/object/public/product-images/'||code||'/1-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$')
      or exists(select 1 from jsonb_array_elements(opts) x where lower(x->>'label')=lower(target_label) or x->>'image'=target_image
        or exists(select 1 from jsonb_array_elements_text(coalesce(x->'aliases','[]'::jsonb)) a where lower(a)=lower(target_label))) then raise exception 'duplicate or invalid shared option'; end if;
    opts:=opts||jsonb_build_array(jsonb_build_object('id',target_id,'label',target_label,'image',target_image,'aliases','[]'::jsonb));
  elsif body->>'action'='rename' then
    target_id:=body->>'id'; target_label:=body->>'label'; item_count:=0;
    if length(target_label) not between 1 and 80 or target_label<>btrim(target_label) then raise exception 'bad label'; end if;
    requested:='[]'::jsonb;
    for option_row in select value from jsonb_array_elements(opts) loop
      if option_row->>'id'=target_id then
        item_count:=item_count+1; aliases:=coalesce(option_row->'aliases','[]'::jsonb);
        if option_row->>'label'<>target_label and not (aliases ? (option_row->>'label')) then
          if jsonb_array_length(aliases)>=200 then raise exception 'too many historical labels'; end if;
          aliases:=aliases||jsonb_build_array(option_row->>'label');
        end if;
        option_row:=jsonb_set(jsonb_set(option_row,'{label}',to_jsonb(target_label)),'{aliases}',aliases);
      elsif lower(option_row->>'label')=lower(target_label)
        or exists(select 1 from jsonb_array_elements_text(coalesce(option_row->'aliases','[]'::jsonb)) a where lower(a)=lower(target_label)) then raise exception 'duplicate label'; end if;
      requested:=requested||jsonb_build_array(option_row);
    end loop;
    if item_count<>1 then raise exception 'shared option changed'; end if; opts:=requested;
  elsif body->>'action'='reorder' then
    requested:=body->'orderedIds';
    if jsonb_typeof(requested) is distinct from 'array' or jsonb_array_length(requested)<>jsonb_array_length(opts)
      or (select count(distinct value#>>'{}') from jsonb_array_elements(requested))<>jsonb_array_length(opts)
      or exists(select 1 from jsonb_array_elements(requested) ids where not exists(select 1 from jsonb_array_elements(opts) x where x->>'id'=ids#>>'{}')) then raise exception 'invalid reorder'; end if;
    opts:=(select jsonb_agg(x.value order by ids.ordinality) from jsonb_array_elements(requested) with ordinality ids(value,ordinality) join jsonb_array_elements(opts) x on x.value->>'id'=ids.value#>>'{}');
  elsif body->>'action'='main' then
    main_id:=body->>'mainOptionId';
    if main_id is not null and not exists(select 1 from jsonb_array_elements(opts) x where x->>'id'=main_id) then raise exception 'main option changed'; end if;
    if main_id is not null and exists(
      select 1 from jsonb_array_elements(opts) x
      join proto_website_colour_controls_v1.controls c on c.destination=dest and c.sku=code and c.current_image=anchor_url and c.image_url=x.value->>'image'
      where x.value->>'id'=main_id and c.unavailable
    ) then raise exception 'sold out option cannot be main'; end if;
  else raise exception 'invalid shared gallery action'; end if;
  result:=jsonb_build_object('sku',code,'anchor',anchor_url,'revision',coalesce(saved.revision,0)+1,'mainOptionId',main_id,'options',opts);
  insert into proto_shared_gallery_v1.families(destination,sku,anchor,options,main_option_id,revision,updated_by)
  values(dest,code,anchor_url,opts,main_id,coalesce(saved.revision,0)+1,body->>'actor')
  on conflict(destination,sku,anchor) do update set options=excluded.options,main_option_id=excluded.main_option_id,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now();
  insert into proto_shared_gallery_v1.operations(operation,destination,sku,request,result) values(op,dest,code,body-'baseline',result);
  if dest='instore' then update proto_instore_content_v1.state set generation=generation+1 where id; end if;
  return result;
end $function$;
revoke all on function public.catalogue_shared_gallery_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.catalogue_shared_gallery_v1(text,jsonb) to service_role;
commit;
