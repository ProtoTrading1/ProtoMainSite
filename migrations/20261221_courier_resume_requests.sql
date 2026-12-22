-- Portal only. A request is not a marketing subscription or a mail job.
create table public.courier_resume_requests (
  customer_id uuid not null references public.customers(id) on delete cascade,
  closure_key text not null,
  requested_at timestamptz not null default now(),
  primary key (customer_id, closure_key)
);
alter table public.courier_resume_requests enable row level security;
revoke all on public.courier_resume_requests from public, anon, authenticated, service_role;
grant select, insert, delete on public.courier_resume_requests to service_role;
