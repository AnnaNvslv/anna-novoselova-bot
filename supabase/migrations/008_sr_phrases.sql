-- 2026-12-25: память переводов для печати карты на сербском (русская фраза → сербская). Только сотрудники.
create table if not exists public.sr_phrases (
  ru text primary key,
  sr text not null,
  updated_at timestamptz not null default now()
);
alter table public.sr_phrases enable row level security;
create policy "sr_phrases staff all" on public.sr_phrases for all to authenticated using (public.is_staff()) with check (public.is_staff());
