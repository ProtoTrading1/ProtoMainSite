-- Proposal only. Apply once to the website project, never to stock.
begin;
create table public.seo_visits (
  visit uuid primary key,
  form_key uuid unique,
  consent_version text not null default 'trade-v1' check (consent_version='trade-v1'),
  page text not null check (page in (
    'wholesale-beads',
    'wholesale-stationery',
    'wholesale-packaging',
    'wholesale-arts-and-crafts',
    'wholesale-toys',
    'wholesale-beauty',
    'wholesale-fashion',
    'wholesale-homeware',
    'wholesale-confectionery',
    'wholesale-jewellery',
    'wholesale-party-supplies',
    'wholesale-hardware',
    'wholesale-textiles',
    'wholesale-haberdashery',
    'wholesale-bag-belt-components',
    'wholesale-electronics',
    'wholesale-automotive',
    'wholesale-african-products'
  )),
  source text not null check (source in ('Google','Other search','Referral','Direct / unknown')),
  landed timestamptz not null default now(),
  clicked timestamptz,
  started timestamptz,
  submitted timestamptz,
  customer_id uuid unique references public.customers(id) on delete cascade,
  check ((submitted is null) = (customer_id is null)),
  check (clicked is null or clicked >= landed),
  check (started is null or started >= clicked and clicked is not null),
  check (submitted is null or submitted >= started and started is not null)
);
create index seo_visits_landed on public.seo_visits(landed);
alter table public.seo_visits enable row level security;
revoke all on public.seo_visits from public, anon, authenticated;
grant select, insert, update, delete on public.seo_visits to service_role;

-- Called by trusted server code only. Never accept a customer ID from a browser.
create function public.seo_record(v uuid, stage text, ref text, account uuid, route text, form_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if stage = 'visit' and account is null then
    insert into public.seo_visits (visit,page,source)
    values(v,route,ref) on conflict (visit) do nothing;
  elsif stage in ('click','start') and account is null then
    update public.seo_visits set
      clicked = coalesce(clicked,now()),
      form_key = case when stage='start' then coalesce(form_key,form_id) else form_key end,
      started = case when stage='start' then coalesce(started,now()) else started end
    where visit=v and customer_id is null and landed > now()-interval '30 minutes'
      and (stage='click' or (form_id is not null and (form_key is null or form_key=form_id)));
  elsif stage='saved' and account is not null then
    update public.seo_visits s set submitted=now(),customer_id=account
    where visit=v and form_key=form_id and customer_id is null and started is not null
      and landed > now()-interval '30 minutes'
      and exists(select 1 from public.customers c where c.id=account
        and c.created_at between s.started and now() and coalesce(c.role,'') <> 'admin');
  end if;
exception when unique_violation then return;
end $$;

create function public.seo_cohorts()
returns table(day date,page text,source text,visits bigint,clicks bigint,starts bigint,
  submissions bigint,approvals bigint,requests bigint)
language sql stable security invoker set search_path = '' as $$
  with cohort as (
    select s.*, case when c.is_approved and c.approved_at_inferred is false
      and c.approved_at >= s.started then c.approved_at end as approval
    from public.seo_visits s left join public.customers c on c.id=s.customer_id
    where s.landed >= ((now() at time zone 'Africa/Johannesburg')::date - 89)::timestamp
      at time zone 'Africa/Johannesburg' and coalesce(c.role,'') <> 'admin'
  )
  select (s.landed at time zone 'Africa/Johannesburg')::date, s.page, s.source,
    count(*), count(s.clicked), count(s.started), count(s.submitted), count(s.approval),
    count(*) filter (where s.approval is not null and
      (select min(o.created_at) from public.orders o where o.customer_id=s.customer_id) >= s.approval)
  from cohort s group by 1,2,3 order by 1 desc,2,3
$$;
revoke all on function public.seo_record(uuid,text,text,uuid,text,uuid),public.seo_cohorts() from public,anon,authenticated;
grant execute on function public.seo_record(uuid,text,text,uuid,text,uuid),public.seo_cohorts() to service_role;
-- Schedule separately only after policy approval. No schedule is installed here.
create function public.seo_expire() returns void
language sql security invoker set search_path = '' as $$
  delete from public.seo_visits where landed < now()-interval '90 days'
$$;
revoke all on function public.seo_expire() from public, anon, authenticated;
grant execute on function public.seo_expire() to service_role;
commit;
