-- Proposal only. Apply once to the website project, never to stock.
begin;
create table public.seo_visits (
  visit uuid primary key,
  page text not null check (page in ('wholesale-beads')),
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
create function public.seo_record(v uuid, stage text, ref text, account uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if stage = 'visit' and account is null then
    insert into public.seo_visits (visit,page,source)
    values(v,'wholesale-beads',ref) on conflict (visit) do nothing;
  elsif stage in ('click','start') and account is null then
    update public.seo_visits set
      clicked = coalesce(clicked,now()),
      started = case when stage='start' then coalesce(started,now()) else started end
    where visit=v and customer_id is null and landed > now()-interval '30 minutes'
      and (stage='click' or clicked is not null);
  elsif stage='saved' and account is not null then
    update public.seo_visits s set submitted=now(),customer_id=account
    where visit=v and customer_id is null and started is not null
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
    select s.*, case when c.is_approved and not coalesce(c.approved_at_inferred,false)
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
revoke all on function public.seo_record(uuid,text,text,uuid),public.seo_cohorts() from public,anon,authenticated;
grant execute on function public.seo_record(uuid,text,text,uuid),public.seo_cohorts() to service_role;
commit;
