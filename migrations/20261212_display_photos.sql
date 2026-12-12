-- Display changes only. Never replace receipt URLs, order keys or stock rows.
begin;
create schema if not exists proto_display_photos;
revoke all on schema proto_display_photos from public,anon,authenticated;
create table if not exists proto_display_photos.history(
 id bigint generated always as identity primary key,
 destination text not null, sku text not null, anchor text not null,
 slot text not null, replacement text, actor text not null, operation uuid unique not null,
 changed_at timestamptz not null default now()
);
create index if not exists display_photo_lookup on proto_display_photos.history(destination,sku,id desc);
revoke all on proto_display_photos.history from public,anon,authenticated;
grant usage on schema proto_display_photos to service_role;
grant select,insert on proto_display_photos.history to service_role;
create or replace function public.catalogue_display_photos_v1(action text, body jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare dest text:=body->>'destination'; code text:=body->>'sku'; primary_url text;
  last_id bigint; prior proto_display_photos.history%rowtype; target text:=body->>'slot';
  photo text:=body->>'replacement'; result jsonb;
begin
 if current_user <> 'service_role' or coalesce(dest,'') not in ('website','instore') then raise exception 'photo denied'; end if;
 if action='save' then
  if coalesce(length(code),0) not between 1 and 128 or coalesce(length(target),0) not between 1 and 2048
    or not (body ? 'replacement') or coalesce(length(body->>'actor'),0) not between 1 and 128
    or (photo is not null and photo !~ '^https://yiqsvwajozafvalwcero[.]supabase[.]co/storage/v1/object/public/product-images/[a-f0-9-]{36}-[a-zA-Z0-9_.-]+[.](jpg|jpeg|png|webp)$')
    then raise exception 'bad photo';end if;
  perform pg_advisory_xact_lock(hashtextextended(dest||':'||code,0));
  if dest='website' then
   select coalesce(nullif(image_url_one,''),nullif(image_url_two,''),nullif(image_url_three,''),nullif(image_url_four,'')) into strict primary_url from public.website_stock where sku=code for share;
  else
   select image_url into strict primary_url from public.extended_range_items where sku=code for share;
  end if;
  if nullif(primary_url,'') is null or primary_url is distinct from body->>'anchor' then raise exception 'source changed';end if;
  select * into prior from proto_display_photos.history where operation=(body->>'operation')::uuid;
  if found then
   if (prior.destination,prior.sku,prior.anchor,prior.slot,prior.replacement,prior.actor) is distinct from
      (dest,code,primary_url,target,photo,body->>'actor') then raise exception 'operation changed';end if;
  else
   select max(id) into last_id from proto_display_photos.history where destination=dest and sku=code and anchor=primary_url and slot=target;
   if coalesce(last_id,0)::text is distinct from body->>'revision' then raise exception 'photo conflict';end if;
   insert into proto_display_photos.history(destination,sku,anchor,slot,replacement,actor,operation)
   values(dest,code,primary_url,target,photo,body->>'actor',(body->>'operation')::uuid);
  end if;
 elsif action is distinct from 'read' then raise exception 'invalid photo action';
 end if;
 select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into result from (
  select distinct on (sku,anchor,slot) sku,anchor,slot,replacement,id::text as revision,operation
  from proto_display_photos.history where destination=dest and (code is null or sku=code)
  order by sku,anchor,slot,id desc
 ) x where x.replacement is not null or action='save' or x.sku=code;
 return result;
end $$;
revoke all on function public.catalogue_display_photos_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.catalogue_display_photos_v1(text,jsonb) to service_role;
commit;
