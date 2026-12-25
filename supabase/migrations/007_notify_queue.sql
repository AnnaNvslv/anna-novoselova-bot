-- 2026-12-25: клиенту ничего не уходит без согласия Анны.
-- 1) Напоминания о приёме: вопрос Анне в Telegram, отправка по кнопке. Доступ только у Edge Functions (RLS без политик).
-- status: pending | approved (уйдёт за час до приёма) | with24 (решается вместе с суточным) | sending | sent | declined | expired | error
create table if not exists public.notify_queue (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  chat_id bigint not null,
  patient_id uuid,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  kind text not null,
  title text not null,
  text text not null,
  reply_markup jsonb,
  check_val text,
  status text not null default 'pending',
  expires_at timestamptz,
  decided_at timestamptz,
  anna_msg_id bigint
);
alter table public.notify_queue enable row level security;
create unique index if not exists notify_queue_appt_pending on public.notify_queue (appointment_id, kind) where status = 'pending';
create index if not exists notify_queue_appt on public.notify_queue (appointment_id);

-- 2) Решения Анны по сообщениям о заказе: {"new":{"r":"sent|skip","at":"…"}, "ready:0":…, "remind:ready":…}
alter table public.orders add column if not exists msg_log jsonb not null default '{}'::jsonb;

-- 3) Скрытые комментарии «Только для меня»: видит и меняет только владелец (is_owner), в другие таблицы не попадают
create table if not exists public.private_notes (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid references public.patients(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  text text not null,
  updated_at timestamptz not null default now(),
  check (num_nonnulls(patient_id, order_id) = 1)
);
alter table public.private_notes enable row level security;
create policy "private_notes owner only" on public.private_notes for all to authenticated using (public.is_owner()) with check (public.is_owner());
create index if not exists private_notes_patient on public.private_notes (patient_id);
create index if not exists private_notes_order on public.private_notes (order_id);
