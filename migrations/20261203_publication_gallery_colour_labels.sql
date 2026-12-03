-- Read-only, server-only enrichment. Existing v1 readers and rows are unchanged.
create or replace function public.loader_archive_publication_galleries_v2(p_body jsonb)
returns jsonb language plpgsql stable security invoker
set search_path = pg_catalog
as $function$
declare base jsonb; gallery jsonb; receipt jsonb; labels jsonb; urls jsonb; matches integer; result jsonb := '[]'::jsonb;
begin
  if current_user is distinct from 'service_role' or jsonb_typeof(p_body) is distinct from 'object' then
    raise exception 'gallery held';
  end if;
  base := public.loader_archive_publication_galleries_v1(p_body);
  for gallery in select value from jsonb_array_elements(base) loop
    select count(*), (jsonb_agg(o.intent->'photoGroup'))->0 into matches, receipt
    from proto_loader_archive_publication_v1.operations o
    where o.status='complete' and o.sku=gallery->>'sku'
      and o.intent->>'destination'=p_body->>'destination'
      and o.image->>'url'=gallery->>'currentImage' and o.intent ? 'photoGroup';
    if matches <> 1 then continue; end if;
    select jsonb_agg('https://admin.proto.co.za/api/archive-publication-image/' ||
      split_part(gallery->>'currentImage','/',6) || '/' || (p->>'operationId') || '/' ||
      (p#>>'{derivative,sha256}') || '.png' order by n),
      jsonb_agg(case when jsonb_typeof(p->'label')='string' and length(p->>'label')<=500 then p->>'label' else '' end order by n)
      into urls, labels
      from jsonb_array_elements(receipt->'photos') with ordinality t(p,n);
    if urls is distinct from gallery->'imageUrls' then continue; end if;
    result := result || jsonb_build_array(gallery || jsonb_build_object('imageLabels',labels));
  end loop;
  return result;
end $function$;
revoke all on function public.loader_archive_publication_galleries_v2(jsonb) from public, anon, authenticated;
grant execute on function public.loader_archive_publication_galleries_v2(jsonb) to service_role;
