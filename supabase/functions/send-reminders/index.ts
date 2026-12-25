import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const BOT_TOKEN = Deno.env.get('BOT_TOKEN')!
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)
const TG = `https://api.telegram.org/bot${BOT_TOKEN}`

const MONTHS_G = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря']
const DAYS_FULL = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота']

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00')
  return `${d.getDate()} ${MONTHS_G[d.getMonth()]}, ${DAYS_FULL[d.getDay()]}`
}

// Журнал bot_messages (вкладка «Активность» в карточке пациента). Сообщения самой Анне не пишем.
let _myChat: string | null | undefined
async function logBot(chat_id: number | string, text: string, kind?: string) {
  try {
    if (_myChat === undefined) {
      const { data } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
      _myChat = data?.value ?? null
    }
    if (String(chat_id) === String(_myChat)) return
    const { error } = await db.from('bot_messages').insert({ chat_id: Number(chat_id), text, kind: kind || null })
    if (error) console.error('bot_messages', error)
  } catch (e) { console.error('bot_messages', e) }
}
async function sendMessage(chat_id: number, text: string, extra: Record<string, unknown> = {}, kind?: string): Promise<boolean> {
  const r = await fetch(`${TG}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id, text, parse_mode: 'HTML', ...extra }),
  })
  const j = await r.json().catch(() => ({}))
  if (j.ok) await logBot(chat_id, text, kind)
  return !!j.ok
}

// ── Одобрение Анной: сообщение клиенту кладём в notify_queue и спрашиваем Анну в Telegram.
// Кнопки nqy_/nqn_/nqb_ обрабатывает telegram-bot. Нет ответа — клиенту ничего не уходит.
const queueCard = (title: string, text: string, line = '') =>
  `${title}\n\n<blockquote expandable>${text}</blockquote>${line ? `\n\n${line}` : ''}`
async function askAnna(row: Record<string, unknown>, buttons?: { text: string; act: string }[][]): Promise<string> {
  const { data: me } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
  if (!me?.value) return 'no my_chat_id'
  const { data: q, error } = await db.from('notify_queue').insert(row).select('id').single()
  if (error || !q) { if (error?.code !== '23505') console.error('notify_queue', error); return error?.code === '23505' ? 'already asked' : 'queue error' }
  const kb = buttons || [[{ text: '✅ Отправить', act: 'nqy' }, { text: '❌ Не отправлять', act: 'nqn' }]]
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: Number(me.value), text: queueCard(String(row.title), String(row.text)), parse_mode: 'HTML', disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb.map(l => l.map(b => ({ text: b.text, callback_data: `${b.act}_${q.id}` }))) },
    }),
  }).then(r => r.json()).catch(() => ({}))
  if (!r.ok) { console.error('askAnna', r); await db.from('notify_queue').update({ status: 'error' }).eq('id', q.id); return 'ask error' }
  await db.from('notify_queue').update({ anna_msg_id: r.result.message_id }).eq('id', q.id)
  return 'asked'
}
// Снять с ожидания: вопрос устарел, кнопки у Анны убираем
async function expireRows(rows: Record<string, any>[], why: string) {
  if (!rows.length) return
  const { data: me } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
  for (const q of rows) {
    const { data: done } = await db.from('notify_queue').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('id', q.id).eq('status', 'pending').select('id')
    if (!done?.length || !q.anna_msg_id || !me?.value) continue
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/editMessageText`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: Number(me.value), message_id: q.anna_msg_id, text: queueCard(q.title, q.text, `⌛ Не отправлено: ${why}`), parse_mode: 'HTML', disable_web_page_preview: true }),
    }).catch(() => {})
  }
}

// Время приёма (Белград, с учётом летнего/зимнего времени) → момент UTC
function belgrade(date: string, time: string): Date {
  const g = new Date(`${date}T${time.length === 5 ? time + ':00' : time}Z`)
  const wall = (tz: string) => new Date(g.toLocaleString('en-US', { timeZone: tz })).getTime()
  return new Date(g.getTime() - (wall('Europe/Belgrade') - wall('UTC')))
}

const BOOKING_URL = 'https://annanvslv.github.io/anna-novoselova-bot/booking.html'
const CRM_URL = 'https://annanvslv.github.io/anna-novoselova-bot/crm-v3.html'

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const escH = (t: unknown) => String(t ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))

function dmy(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

// ── Напоминание о контрольном визите ──
// Любая карта обследования с датой контроля: за 3 дня до даты контроля спрашиваем Анну в Telegram
// «Пригласить?» (Да/Нет); пациенту пишет telegram-bot только после «Да», нет ответа — ничего не уходит
// (или сразу, если дата уже наступила, но не позже 14 дней после неё — старые даты не трогаем).
// Один раз на карту (control_notified), только днём по Белграду. Не пишем, если пациент уже
// записан на будущее или после этой карты был новый осмотр.
// Виды: промежуточная коррекция (clinical.interim) и короткий контроль (до ~3 мес. после осмотра)
// → бесплатный «Контрольный визит» по ссылке ?type=control; плановый (полгода–год) → обычная запись.
const CONTROL_LEAD_DAYS = 3
const SHORT_CONTROL_MAX_DAYS = 100

async function sendControlReminders(now: Date): Promise<number> {
  const local = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }))
  const hour = local.getHours()
  if (hour < 10 || hour >= 19) return 0
  const todayStr = ymd(local)
  const fromD = new Date(local); fromD.setDate(fromD.getDate() - 14)
  const toD = new Date(local); toD.setDate(toD.getDate() + CONTROL_LEAD_DAYS)

  const { data: exams } = await db
    .from('examinations')
    .select('id, patient_id, created_at, control_date, clinical, appointments(patient_chat_id), patients(name, phone, telegram_username, telegram_chat_id, deleted_at)')
    .is('deleted_at', null)
    .eq('control_notified', false)
    .not('control_date', 'is', null)
    .lte('control_date', ymd(toD))
    .gte('control_date', ymd(fromD))
  if (!exams?.length) return 0

  const { data: r } = await db.from('settings').select('key,value').eq('key', 'my_chat_id')
  const myChatId = r?.[0]?.value
  let sent = 0

  for (const ex of exams) {
    const pt = ex.patients as Record<string, unknown> | null
    const markDone = () => db.from('examinations').update({ control_notified: true }).eq('id', ex.id)
    if (!pt || pt.deleted_at) { await markDone(); continue }

    // Уже записан на будущее или уже был новый осмотр — напоминать не нужно
    const { count: planned } = await db.from('appointments').select('id', { count: 'exact', head: true })
      .eq('patient_id', ex.patient_id).eq('status', 'запланирован').gte('date', todayStr).is('deleted_at', null)
    const { count: newer } = await db.from('examinations').select('id', { count: 'exact', head: true })
      .eq('patient_id', ex.patient_id).gt('created_at', ex.created_at).is('deleted_at', null)
    if ((planned || 0) > 0 || (newer || 0) > 0) { await markDone(); continue }

    const interim = (ex.clinical as Record<string, unknown> | null)?.interim === '1'
    const gapDays = (new Date(ex.control_date + 'T12:00:00').getTime() - new Date(ex.created_at).getTime()) / 86400000
    const kind = interim ? 'interim' : (gapDays <= SHORT_CONTROL_MAX_DAYS ? 'short' : 'planned')
    const kindLabel = kind === 'interim' ? 'контроль после промежуточной коррекции'
      : kind === 'short' ? 'контрольный визит' : 'плановая проверка зрения'

    const name = (pt.name as string) || ''
    const chat_id = (ex.appointments as Record<string, unknown> | null)?.patient_chat_id || pt.telegram_chat_id
    const tgLine = `👤 Telegram: ${tgWho(pt.telegram_username, chat_id)}${pt.phone ? '\n📞 ' + pt.phone : ''}`
    const due = ex.control_date <= todayStr ? 'уже подошёл' : `подходит ${dmy(ex.control_date)}`

    if (chat_id && myChatId) {
      // Пациенту сразу не пишем — сначала спрашиваем Анну. Отправка пациенту — только по кнопке «Да»
      // (обработчик ctlyes_/ctlno_ в telegram-bot). Нет ответа — ничего не уходит.
      await sendMessage(Number(myChatId),
`🔔 У пациента ${due === 'уже подошёл' ? 'подошло' : 'подходит'} время: ${kindLabel} (дата ${dmy(ex.control_date)})

Пациент: ${name}
${tgLine}

Пригласить его?`,
        { reply_markup: { inline_keyboard: [[
          { text: '✅ Да', callback_data: `ctlyes_${ex.id}` },
          { text: '❌ Нет', callback_data: `ctlno_${ex.id}` },
        ]] } })
      sent++
    } else if (myChatId) {
      await sendMessage(Number(myChatId), `🔔 Пациенту пора: ${kindLabel} (дата ${dmy(ex.control_date)}), но Telegram не привязан — свяжитесь вручную.\n\nПациент: ${name}\n${tgLine}`)
    }
    await markDone()
  }
  return sent
}

// Telegram пациента для сообщений Анне: @ник (кликабельный в Telegram), а если ника нет —
// ссылка на чат по chat_id (работает, т.к. пациент писал боту). Ссылку на CRM не даём.
function tgWho(nick: unknown, chatId: unknown): string {
  const n = String(nick || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@+/, '').replace(/[^A-Za-z0-9_]/g, '')
  if (n) return '@' + n
  if (chatId) return `<a href="tg://user?id=${String(chatId).replace(/\D/g, '')}">открыть чат</a> (без ника)`
  return 'не привязан'
}

serve(async () => {
  const now = new Date()

  let controlSent = 0
  try { controlSent = await sendControlReminders(now) } catch (e) { console.error('control reminders', e) }

  // Анна не ответила вовремя — вопрос снимаем, клиенту ничего не уходит
  try {
    const { data: old } = await db.from('notify_queue').select('*').eq('status', 'pending').lt('expires_at', now.toISOString())
    await expireRows(old || [], 'время вышло')
  } catch (e) { console.error('expire', e) }

  // Все активные записи с chat_id, не отменённые
  const { data: appointments } = await db
    .from('appointments')
    .select('*, patients(name, telegram_username, telegram_chat_id)')
    .eq('status', 'запланирован')
    // neq сам по себе отбрасывает записи с пустым confirmation_status (NULL), а это все новые записи
    .or('confirmation_status.is.null,confirmation_status.neq.cancelled')
    .is('deleted_at', null)

  if (!appointments) return new Response(`no appointments; control reminders: ${controlSent}`)

  for (const appt of appointments) {
    // Сначала — чат, из которого подтвердили именно эту запись (повторные записи
    // одного пациента могут быть сделаны с другого аккаунта), затем — чат из карточки.
    const chat_id = appt.patient_chat_id || appt.patients?.telegram_chat_id
    if (!chat_id) continue

    const apptDatetime = belgrade(appt.date, appt.time || '09:00')
    const diffMs = apptDatetime.getTime() - now.getTime()
    const diffH = diffMs / (1000 * 60 * 60)

    const askTitle = (what: string) => `💬 <b>Отправить клиенту?</b>\n${what}\n👤 ${escH(appt.patients?.name)} · ${tgWho(appt.patients?.telegram_username, chat_id)}\n🗓 ${formatDate(appt.date)}, ${(appt.time || '').substr(0, 5)}`
    const base = { chat_id: Number(chat_id), patient_id: appt.patient_id, appointment_id: appt.id, check_val: `${appt.date} ${appt.time}` }

    // Записался накануне или в тот же день — напоминаний и вопроса «Всё по плану?» нет
    const booked = new Date(appt.created_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' })
    if ((Date.parse(appt.date) - Date.parse(booked)) / 86400000 <= 1) continue

    // ── Напоминание за 24 часа: спрашиваем Анну (заодно и про напоминание за час) ──
    if (diffH > 23 && diffH <= 25 && !appt.reminder_24h_sent) {
      const dateLabel = formatDate(appt.date)
      const time = (appt.time || '').substr(0, 5)
      const firstName = (appt.patients.name || '').split(' ')[1] || appt.patients.name || ''

      const text =
`👋 ${firstName}, добрый день!

Напоминаем, что завтра у вас запись к оптометристу Анне Новосёловой:

🗓 ${dateLabel}
🕒 ${time}
📍 Trg Republike 25, Нови-Сад
Номер записи: ${appt.appointment_number}

Всё по плану?`

      // запись перенесли — прежний вопрос по ней неактуален
      const { data: prev } = await db.from('notify_queue').select('*').eq('appointment_id', appt.id).eq('status', 'pending')
      await expireRows(prev || [], 'запись перенесена')
      const asked = await askAnna({ ...base, kind: 'appt_24h', text, title: askTitle('Напоминание о приёме за сутки'),
        expires_at: belgrade(appt.date, '00:00').toISOString(), // текст «завтра» верен только до полуночи
        reply_markup: {
          inline_keyboard: [
            [{ text: '✅ Да, подтверждаю', callback_data: `confirm_${appt.id}` }],
            [{ text: '🔄 Не смогу, хочу перезаписаться', callback_data: `reschedule_${appt.id}` }],
            [{ text: '❌ Нет, отменить запись', callback_data: `cancel_${appt.id}` }],
          ],
        },
      }, [
        [{ text: '✅ Отправить + за час до приёма', act: 'nqb' }],
        [{ text: '✅ Только это', act: 'nqy' }, { text: '❌ Не отправлять', act: 'nqn' }],
      ])
      if (asked === 'asked') {
        await db.from('notify_queue').insert({ ...base, kind: 'appt_1h', title: '-', text: '-', status: 'with24' })
        // флаг = «обработано» (Анну спросили), а не «отправлено клиенту»
        await db.from('appointments').update({ reminder_24h_sent: true }).eq('id', appt.id)
      }
    }

    // ── Напоминание за 1 час: уходит только при заранее полученном «да» ──
    if (diffH > 0.75 && diffH <= 1.25 && !appt.reminder_1h_sent) {
      const time = (appt.time || '').substr(0, 5)
      const firstName = (appt.patients?.name || '').split(' ')[1] || appt.patients?.name || ''
      const text = `⏰ ${firstName}, напоминаем: через час ваш приём у Анны Новосёловой!\n\n🕒 ${time} · Trg Republike 25\n\nДо встречи! ✨`
      const { data: rows } = await db.from('notify_queue').select('id, status').eq('appointment_id', appt.id).eq('kind', 'appt_1h')
        .neq('status', 'error').order('created_at', { ascending: false }).limit(1)
      const row = rows?.[0]
      if (row?.status === 'approved') {
        const { data: claimed } = await db.from('notify_queue').update({ status: 'sending' }).eq('id', row.id).eq('status', 'approved').select('id')
        if (claimed?.length) {
          const ok = await sendMessage(Number(chat_id), text, {}, 'appt_1h')
          await db.from('notify_queue').update({ status: ok ? 'sent' : 'error', text }).eq('id', row.id)
          await db.from('appointments').update({ reminder_1h_sent: true }).eq('id', appt.id)
        }
      }
    }
  }

  return new Response(`reminders sent; control reminders: ${controlSent}`)
})
