-- =====================================================================
-- Acadia Care: December 2026 update (run ONCE in Supabase → SQL Editor → Run)
-- Adds: applications.details (full application answers) + the reviews table.
-- Safe to re-run. (supabase/schema.sql already contains the same statements.)
-- =====================================================================
alter table public.applications add column if not exists details jsonb not null default '{}'::jsonb;

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author text not null,
  relation text,
  location text,
  title text,
  body text not null,
  score numeric(3,1) check (score is null or (score >= 0 and score <= 10)),
  stars smallint not null default 5 check (stars between 1 and 5),
  review_date date,
  source text not null default 'homecare.co.uk',
  source_url text,
  published boolean not null default true,
  featured boolean not null default false,
  sort int not null default 0
);
create index if not exists reviews_order_idx on public.reviews (featured desc, sort, review_date desc nulls last);

alter table public.reviews enable row level security;
drop policy if exists "reviews public read" on public.reviews;
create policy "reviews public read" on public.reviews for select to anon, authenticated using (published or public.is_admin());
drop policy if exists "reviews admin write" on public.reviews;
create policy "reviews admin write" on public.reviews for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.reviews to anon;
grant select, insert, update, delete on public.reviews to authenticated;
grant all on public.reviews to service_role;
