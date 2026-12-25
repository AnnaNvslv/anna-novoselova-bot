import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const BOT_TOKEN = Deno.env.get('BOT_TOKEN')!
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)
const TG = `https://api.telegram.org/bot${BOT_TOKEN}`

const MONTHS_G = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря']
const DAYS_FULL = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота']

const CRM_URL = 'https://annanvslv.github.io/anna-novoselova-bot/crm-v3.html'
const BOOKING_URL = 'https://annanvslv.github.io/anna-novoselova-bot/booking.html'

// Длительность приёма по виду записи (совпадает с apptName из TYPES_DATA в js/booking.js)
const DURATION_MAP: Record<string, string> = {
  'Первичный приём (подбор очков/МКЛ)': '1 час',
  'Повторный приём': '1 час',
  'Подбор КЛ с обучением': '90–120 минут',
  'Контрольный визит': '30 минут',
  'Контрольный осмотр': '30 минут',
  'Помощь в оптике': '15 минут',
  'Экспресс-диагностика': '15 минут',
}
function getDuration(type: string): string {
  return DURATION_MAP[type] || '1 час'
}

// Для этих видов приёма не нужна инструкция про прекращение зрительной нагрузки за 30 минут до приёма
const NO_PREP_NOTE_TYPES = new Set(['Помощь в оптике'])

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
async function sendMessage(chat_id: number, text: string, extra: Record<string, unknown> = {}, kind?: string) {
  const r = await fetch(`${TG}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id, text, parse_mode: 'HTML', ...extra }),
  })
  const j = await r.json().catch(() => ({}))
  if (j.ok) await logBot(chat_id, text, kind)
}

// ── Промокоды: код и применённая скидка хранятся в appointments.intake (скидку на приём считает триггер в базе) ──
const PROMO_OFFERS: Record<string, string> = { P: 'на проверку', L: 'на линзы', K: 'чек-ап', PL: 'на проверку и линзы (линзы — при заказе в день приёма)' }
const escHtml = (t: string) => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))

type PromoInfo = { code: string; applied: { discount: number; base_price: number } | null; pc: Record<string, unknown> | null; valid: boolean }

async function getPromo(appt: Record<string, unknown>): Promise<PromoInfo | null> {
  const intake = (appt.intake || {}) as Record<string, unknown>
  const code = (intake.promo_code as string) || ''
  if (!code) return null
  const applied = (intake.promo_applied as { discount: number; base_price: number }) || null
  const { data } = await db.from('promo_codes').select('offer,discount,exam_discount,valid_from,valid_to,active').eq('code', code).limit(1)
  const pc = (data?.[0] as Record<string, unknown>) || null
  const created = String(appt.created_at || new Date().toISOString()).slice(0, 10)
  const valid = !!pc && !!pc.active &&
    (!pc.valid_from || created >= String(pc.valid_from)) &&
    (!pc.valid_to || created <= String(pc.valid_to))
  return { code, applied, pc, valid }
}

function offerLabel(pc: Record<string, unknown>): string {
  const d = Number(pc.discount) || 0
  const ed = pc.exam_discount == null ? d : Number(pc.exam_discount)
  const ex = ed >= 100 ? 'преглед бесплатно' : (ed ? `−${ed}% на преглед` : '')
  const ln = d ? `−${d}% на линзы` : ''
  if (pc.offer === 'P') return ex || (PROMO_OFFERS.P || '')
  if (pc.offer === 'L') return ln || (PROMO_OFFERS.L || '')
  if (pc.offer === 'PL') return [ex, ln].filter(Boolean).join(' + ') + ' (линзы — при заказе в день приёма)'
  return PROMO_OFFERS[pc.offer as string] || ''
}

function promoLineForAnna(p: PromoInfo | null): string {
  if (!p) return ''
  const c = `<b>${escHtml(p.code)}</b>`
  if (!p.pc) return `\n🏷 Промокод: ${c}\n⚠️ нет в справочнике — проверьте`
  let line = `\n🏷 Промокод: ${c} ${offerLabel(p.pc)}`
  if (p.applied) line += `\n💰 Цена приёма: ${p.applied.base_price} → ${Math.round(p.applied.base_price * (100 - p.applied.discount) / 100)} дин.`
  if (!p.pc.active) line += '\n⚠️ код выключен'
  else if (!p.valid) line += '\n⚠️ код не действует на дату записи'
  return line
}

// Текст подтверждения записи (после /start appt_… и повторная отправка из CRM)
function apptConfirmText(appt: Record<string, any>, promo: PromoInfo | null): string {
  const patient = appt.patients as Record<string, any>
  const firstName = (patient.name || '').split(' ')[1] || patient.name || ''
  const dateLabel = formatDate(appt.date)
  const time = (appt.time || '').substr(0, 5)
  const apptType = appt.type as string
  const duration = getDuration(apptType)
  const prepNote = NO_PREP_NOTE_TYPES.has(apptType)
    ? ''
    : '\n\nЗа 30 минут до приёма прекратите активную зрительную нагрузку. Если носите КЛ — снимите за 20 минут до.'

  const lensPromoNote = promo && promo.valid && promo.pc?.offer === 'L'
    ? `\n🏷 Промокод ${escHtml(promo.code)} — скидка на линзы для очков${promo.pc.valid_to ? ` до ${String(promo.pc.valid_to).split('-').reverse().join('.')}` : ''}. Назовите его при заказе очков в оптике.`
    : promo && promo.valid && promo.pc?.offer === 'PL'
    ? `\n🏷 По промокоду ${escHtml(promo.code)} также −${Number(promo.pc.discount)}% на линзы для очков — при заказе очков в день приёма.`
    : ''

  const text =
`Здравствуйте, ${firstName}!

Вы записаны в Оптику Ginter на ${appt.type} к оптометристу <a href="https://t.me/AnnaNvslv">Анне Новосёловой</a>.

🗓 ${dateLabel}
🕒 ${time}

📍Адрес: Trg Republike, 25 (Рибља пијаца, там, где проходит Ночной Базар)
https://maps.app.goo.gl/LJerB2rskqhnhES48

Продолжительность приёма — ${duration}

${Number(appt.consultation_price) > 0
  ? `➡️ Стоимость приёма: ${Number(appt.consultation_price)} динар${promo?.applied ? ` (со скидкой ${promo.applied.discount}% по промокоду ${escHtml(promo.code)}, без скидки — ${promo.applied.base_price})` : ''}.\nОплата — только наличными.\nОчки можно оплатить картой.`
  : '➡️ Приём бесплатный.\nОчки можно оплатить картой.'}${lensPromoNote}

📎 Важно: На приём принесите, пожалуйста, все рецепты, обследования и очки с диоптриями (даже старые и сломанные).${prepNote}

📖 Как подготовиться к приёму — коротко на сайте: https://annanvslv.github.io/priem.html#podgotovka

🌐 Там же — как проходит приём и статьи о зрении: https://annanvslv.github.io

👥 Хотите записать ещё кого-то на приём? Оформите вторую запись: ${BOOKING_URL}

❤️‍🩹 Если планы изменятся — сообщите, пожалуйста, заранее Анне: @AnnaNvslv

Буду рада вашей подписке на мой канал по оптометрии: https://t.me/+brXxLUcHb-M1MmQ6

До встречи!
Анна ✨`

  return text
}

async function handleStart(chat_id: number, username: string | undefined, payload: string, from: Record<string, unknown> = {}) {
  if (!payload.startsWith('appt_')) {
    // Уже привязан (в т.ч. после /stop) — /start просто включает уведомления
    const { data: linked } = await db.from('patients').select('id, name, notify_off').eq('telegram_chat_id', chat_id).is('deleted_at', null)
    if (linked?.length) {
      const wasOff = linked.some(p => p.notify_off)
      await db.from('patients').update({ notify_off: false }).eq('telegram_chat_id', chat_id)
      await sendMessage(chat_id, '✅ Уведомления о ваших заказах включены.\n\nЕсли не хотите их получать, отправьте /stop', { reply_markup: { remove_keyboard: true } })
      if (wasOff) await notifyAnna(`🔔 Снова включил(а) уведомления о заказах: ${linked.map(p => escHtml(String(p.name))).join(', ')}${username ? ' · @' + escHtml(username) : ''}`)
      return
    }
    // Привязка по номеру телефона (QR-карточка в оптике): уведомления о заказах очков
    // Сразу фиксируем клиента в «Ждут привязки» — даже если он дальше ничего не нажмёт
    await saveStartOnly(chat_id, username, [from?.first_name, from?.last_name].filter(Boolean).join(' '))
    await sendMessage(chat_id,
      'Здравствуйте! Это бот оптометриста Анны Новосёловой в оптике Ginter.\n\n' +
      'Здесь будут приходить уведомления о вашем заказе: когда он оформлен и когда готов.\n\n' +
      'Чтобы мы нашли ваш заказ, нажмите кнопку ниже и поделитесь номером телефона — тем, что вы оставили в оптике 👇\n\n' +
      'Не хотите делиться номером? Просто напишите сюда имя и фамилию — Анна подключит вас вручную.\n\n' +
      'Записаться на приём: ' + BOOKING_URL,
      { reply_markup: { keyboard: [[{ text: '📱 Поделиться номером', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } })
    return
  }

  const apptId = payload.replace('appt_', '')

  const { data: appt, error } = await db
    .from('appointments')
    .select('*, patients(*)')
    .eq('id', apptId)
    .single()

  if (error || !appt) {
    await sendMessage(chat_id, 'Запись не найдена. Напишите @AnnaNvslv')
    return
  }

  // Сохраняем chat_id и username в patients.
  // Онлайн-запись прикрепляет повторные записи к существующей карточке (ФИО + дата рождения),
  // поэтому не перезаписываем уже привязанный Telegram чужим аккаунтом: обновляем, только если
  // chat_id ещё пуст или username совпадает с сохранённым в карточке.
  const normTg = (u?: string | null) => (u || '').trim().replace(/^@/, '').toLowerCase()
  const pt = appt.patients || {}
  const canLink = !pt.telegram_chat_id ||
    (!!username && normTg(pt.telegram_username) === normTg(username))
  if (canLink) {
    await db.from('patients').update({
      telegram_chat_id: chat_id,
      telegram_username: username ? `@${username}` : pt.telegram_username,
    }).eq('id', appt.patient_id)
  }

  // Защита от повторного подтверждения: атомарно «занимаем» запись, только если patient_chat_id ещё пуст.
  // Повторное нажатие ссылки (двойной тап, вторая вкладка, пересланная ссылка) не шлёт Анне дубль.
  const { data: claimed } = await db.from('appointments')
    .update({ patient_chat_id: chat_id })
    .eq('id', apptId)
    .is('patient_chat_id', null)
    .select('id')
  const firstConfirm = !!claimed?.length

  // Повтор из того же чата (или параллельный двойной тап, когда запись заняли между чтением и обновлением)
  if (!firstConfirm && (appt.patient_chat_id == null || String(appt.patient_chat_id) === String(chat_id))) {
    await sendMessage(chat_id,
      `✅ Ваша запись уже подтверждена: ${formatDate(appt.date)} в ${(appt.time || '').substr(0, 5)}.\n\nЕсли планы изменятся — напишите Анне: @AnnaNvslv`)
    return
  }

  const patient = appt.patients
  const promo = await getPromo(appt)
  const text = apptConfirmText(appt, promo)
  await sendMessage(chat_id, text)

  // Уведомить Анну — только при первом подтверждении записи
  if (firstConfirm) await notifyAnnaNewBooking(appt, patient, username, promo)
}

// ── Привязка по телефону: пациент делится своим контактом ──
const lastDigits = (s: string | null | undefined) => String(s || '').replace(/\D/g, '').slice(-8)
async function handleContact(chat_id: number, username: string | undefined, contact: Record<string, unknown>, fromId: number) {
  const removeKb = { reply_markup: { remove_keyboard: true } }
  if (contact.user_id && Number(contact.user_id) !== fromId) {
    await sendMessage(chat_id, 'Пожалуйста, поделитесь своим номером кнопкой «📱 Поделиться номером».', removeKb)
    return
  }
  const phone = String(contact.phone_number || '')
  const key = lastDigits(phone)
  let matches: Record<string, unknown>[] = []
  if (key.length === 8) {
    const { data } = await db.from('patients').select('id, name, phone, telegram_chat_id').is('deleted_at', null).not('phone', 'is', null)
    matches = (data || []).filter(p => lastDigits(p.phone as string) === key)
  }
  const { data: r } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
  const myChatId = r?.value
  if (!matches.length) {
    await sendMessage(chat_id, 'Спасибо! Пока не нашли заказ с этим номером. Анна проверит и свяжется с вами. Вопросы: @AnnaNvslv', removeKb)
    const tgName = [contact.first_name, contact.last_name].filter(Boolean).join(' ')
    await saveLinkRequest(chat_id, username, tgName, phone, null, myChatId)
    return
  }
  for (const p of matches) {
    await db.from('patients').update({ telegram_chat_id: chat_id, notify_off: false, ...(username ? { telegram_username: '@' + username } : {}), ...(phone ? { telegram_phone: phone.startsWith('+') ? phone : '+' + phone } : {}) }).eq('id', p.id)
  }
  // История «Ждут привязки»: закрыть открытый запрос этого чата (или записать автопривязку)
  {
    const tgName = [contact.first_name, contact.last_name].filter(Boolean).join(' ')
    const done = { resolved_at: new Date().toISOString(), patient_id: matches[0].id, phone, username: username || null, tg_name: tgName || null }
    const { data: open } = await db.from('bot_link_requests').select('id').eq('chat_id', chat_id).is('resolved_at', null).limit(1)
    if (open?.length) await db.from('bot_link_requests').update(done).eq('id', open[0].id)
    else await db.from('bot_link_requests').insert({ chat_id, message: null, ...done })
  }
  await sendMessage(chat_id, '✅ Готово! Теперь сюда будут приходить уведомления о ваших заказах.\n\nЕсли не хотите получать уведомления, отправьте /stop', removeKb)
  if (myChatId) await sendMessage(Number(myChatId), `🔗 Клиент поделился номером ${escHtml(phone)} — Telegram привязан к карточке: ${matches.map(p => escHtml(String(p.name))).join(', ')}${username ? `\n(ник в Telegram: @${escHtml(username)})` : ''}`)
}
// ── Запрос на ручную привязку (номер не найден / клиент написал имя): попадает в CRM → «Ждут привязки» ──
async function saveLinkRequest(chat_id: number, username: string | undefined, tgName: string, phone: string | null, message: string | null, myChatId: string | null | undefined) {
  const { data: open } = await db.from('bot_link_requests').select('id, phone, message').eq('chat_id', chat_id).is('resolved_at', null).limit(1)
  if (open?.length) {
    const o = open[0]
    await db.from('bot_link_requests').update({
      username: username || null, tg_name: tgName || null,
      phone: phone || o.phone, message: message ? [o.message, message].filter(Boolean).join(' / ').slice(0, 500) : o.message,
    }).eq('id', o.id)
    if ((!phone || o.phone) && !(message && !o.message)) return // уже предупреждали — не дублируем
  } else {
    await db.from('bot_link_requests').insert({ chat_id, username: username || null, tg_name: tgName || null, phone, message: message ? message.slice(0, 500) : null })
  }
  if (myChatId) await sendMessage(Number(myChatId),
    `⚠️ Клиент ждёт привязки к боту\n` +
    (message ? `Написал: ${escHtml(message.slice(0, 200))}\n` : '') +
    (phone ? `Телефон: ${escHtml(phone)} — в CRM не найден\n` : '') +
    `Telegram: ${escHtml(tgName || '—')}${username ? ' · @' + escHtml(username) : ''}\n\n` +
    `Откройте CRM → «Ждут привязки» и нажмите «Привязать» у нужного пациента.\n🗂 ${CRM_URL}`)
}
// Клиент только открыл бота (/start по QR) и ещё не поделился номером / не написал имя
async function saveStartOnly(chat_id: number, username: string | undefined, tgName: string) {
  const { data: open } = await db.from('bot_link_requests').select('id').eq('chat_id', chat_id).is('resolved_at', null).limit(1)
  if (open?.length) return
  await db.from('bot_link_requests').insert({ chat_id, username: username || null, tg_name: tgName || null, phone: null, message: null })
  await notifyAnna(`🔗 Клиент открыл бота (QR), пока не поделился номером\nTelegram: ${escHtml(tgName || '—')}${username ? ' · @' + escHtml(username) : ''}\n\nCRM → Пациенты → «Ждут привязки»\n🗂 ${CRM_URL}`)
}
// Свободный текст от клиента, который ещё не привязан ни к одной карточке
async function handleFreeText(chat_id: number, username: string | undefined, from: Record<string, unknown>, text: string) {
  const { data: linked } = await db.from('patients').select('id, notify_off').eq('telegram_chat_id', chat_id).is('deleted_at', null)
  if (linked?.length) {
    // уже привязан: подсказываем, как включить уведомления / куда писать
    await sendMessage(chat_id, linked.every(p => p.notify_off)
      ? 'Уведомления о заказах сейчас выключены. Чтобы включить их снова, отправьте /start\n\nВопросы: @AnnaNvslv'
      : 'Вы уже подключены к уведомлениям о заказах ✅\n\nЕсли есть вопросы, напишите Анне: @AnnaNvslv', { reply_markup: { remove_keyboard: true } })
    return
  }
  const { data: r } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
  const tgName = [from?.first_name, from?.last_name].filter(Boolean).join(' ')
  await saveLinkRequest(chat_id, username, tgName, null, text, r?.value)
  await sendMessage(chat_id, 'Спасибо! Анна подключит вас к уведомлениям о заказе в ближайшее время. Вопросы: @AnnaNvslv', { reply_markup: { remove_keyboard: true } })
}
async function notifyAnna(text: string) {
  const { data: r } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
  if (r?.value) await sendMessage(Number(r.value), text)
}
async function handleStop(chat_id: number) {
  const { data: linked } = await db.from('patients').select('id, name, notify_off').eq('telegram_chat_id', chat_id).is('deleted_at', null)
  await db.from('patients').update({ notify_off: true }).eq('telegram_chat_id', chat_id)
  await sendMessage(chat_id, 'Хорошо, уведомления о заказах больше присылать не будем. Чтобы снова включить их, отправьте /start', { reply_markup: { remove_keyboard: true } })
  const names = (linked || []).filter(p => !p.notify_off).map(p => escHtml(String(p.name)))
  if (names.length) await notifyAnna(`🔕 Отказался(-ась) от уведомлений о заказах: ${names.join(', ')}\nВ CRM у пациента отмечено «Не присылать уведомления». Сообщите о готовности заказа лично.`)
}

// Telegram пациента для сообщений Анне: @ник (кликабельный в Telegram), а если ника нет —
// ссылка на чат по chat_id (работает, т.к. пациент писал боту). Ссылку на CRM не даём.
function tgWho(nick: unknown, chatId: unknown): string {
  const n = String(nick || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@+/, '').replace(/[^A-Za-z0-9_]/g, '')
  if (n) return '@' + n
  if (chatId) return `<a href="tg://user?id=${String(chatId).replace(/\D/g, '')}">открыть чат</a> (без ника)`
  return 'не привязан'
}

async function notifyAnnaNewBooking(appt: Record<string, unknown>, patient: Record<string, unknown>, tgUsername: string | undefined, promo: PromoInfo | null = null) {
  const { data: r } = await db.from('settings').select('key,value').eq('key', 'my_chat_id')
  const myChatId = r?.[0]?.value
  if (!myChatId) return

  const dateLabel = formatDate(appt.date as string)
  const time = ((appt.time as string) || '').substr(0, 5)
  const patientName = (patient.name as string) || ''
  const tgLink = `\n👤 Telegram: ${tgWho(tgUsername || patient.telegram_username, patient.telegram_chat_id)}`

  const msg = `📋 Пациент подтвердил запись через бота!

Пациент: ${escHtml(patientName)}${tgLink}
📅 ${dateLabel} в ${time}
Вид: ${appt.type}
Номер: ${appt.appointment_number}${promoLineForAnna(promo)}`

  await sendMessage(Number(myChatId), msg)
}


// ── Контрольный визит: Анна подтверждает приглашение кнопкой (ctlyes_/ctlno_ из send-reminders) ──
const SHORT_CONTROL_MAX_DAYS = 100
function dmy(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

async function handleControlDecision(act: string, examId: string, chat_id: number, message_id: number, origText: string) {
  const { data: r } = await db.from('settings').select('key,value').eq('key', 'my_chat_id')
  const myChatId = r?.[0]?.value
  if (!myChatId || String(chat_id) !== String(myChatId)) return // кнопки работают только у Анны

  const finish = async (line: string) => {
    await fetch(`${TG}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, message_id, text: `${origText}\n\n${line}`, reply_markup: { inline_keyboard: [] } }),
    })
  }

  if (act === 'ctlno') { await finish('❌ Не приглашаем — пациенту ничего не отправлено'); return }

  const { data: ex } = await db
    .from('examinations')
    .select('id, patient_id, created_at, control_date, clinical, appointments(patient_chat_id), patients(name, telegram_chat_id, deleted_at)')
    .eq('id', examId)
    .single()
  const pt = ex?.patients as Record<string, unknown> | null
  const patientChat = (ex?.appointments as Record<string, unknown> | null)?.patient_chat_id || pt?.telegram_chat_id
  if (!ex || !pt || pt.deleted_at || !patientChat) { await finish('⚠️ Не отправлено: пациент удалён или Telegram не привязан'); return }

  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }))
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const interim = (ex.clinical as Record<string, unknown> | null)?.interim === '1'
  const gapDays = (new Date(ex.control_date + 'T12:00:00').getTime() - new Date(ex.created_at).getTime()) / 86400000
  const kind = interim ? 'interim' : (gapDays <= SHORT_CONTROL_MAX_DAYS ? 'short' : 'planned')
  const name = (pt.name as string) || ''
  const firstName = name.split(' ')[1] || name
  const due = ex.control_date <= todayStr ? 'уже подошёл' : `подходит ${dmy(ex.control_date)}`

  let text: string
  let button: { text: string; url: string }
  if (kind === 'planned') {
    text =
`👋 ${firstName}, здравствуйте!

Срок плановой проверки зрения у оптометриста Анны Новосёловой ${due}.

Пора проверить, по-прежнему ли подходят очки или линзы и не изменилось ли зрение.

📍 Trg Republike 25, Нови-Сад

Выберите удобное время по кнопке ниже 👇`
    button = { text: '📅 Записаться на приём', url: BOOKING_URL }
  } else {
    const why = kind === 'interim'
      ? 'На контроле проверим, как идёт адаптация к очкам, и при необходимости поменяем диоптрии — следующий шаг к полной коррекции.'
      : 'На контроле проверим, как вы видите в новой коррекции и всё ли в порядке.'
    text =
`👋 ${firstName}, здравствуйте!

Срок контрольного визита к оптометристу Анне Новосёловой ${due}.

${why}

⏱ 30 минут · бесплатно
📍 Trg Republike 25, Нови-Сад

Нажмите кнопку ниже — откроется запись сразу на «Контрольный визит», вид записи выбирать не нужно 👇`
    button = { text: '📅 Записаться на контроль', url: `${BOOKING_URL}?type=control` }
  }

  const res = await fetch(`${TG}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: Number(patientChat), text, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[button]] } }),
  })
  const ok = (await res.json().catch(() => ({})))?.ok
  if (ok) await logBot(patientChat as number, text, 'control_invite')
  await finish(ok ? '✅ Приглашение отправлено пациенту' : '⚠️ Не удалось отправить (пациент мог заблокировать бота) — свяжитесь вручную')
}

// ── Напоминания о приёме с согласия Анны (notify_queue): nqy_ — отправить, nqb_ — отправить + за час до приёма, nqn_ — не отправлять ──
async function handleQueue(act: string, id: string, chat_id: number, message_id: number) {
  if (!(await isAnna(chat_id))) return
  const { data: q } = await db.from('notify_queue').select('*').eq('id', id).single()
  if (!q) return
  const show = (text: string, line: string) => fetch(`${TG}/editMessageText`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id, message_id, parse_mode: 'HTML', disable_web_page_preview: true,
      text: `${q.title}\n\n<blockquote expandable>${text}</blockquote>\n\n${line}`,
      reply_markup: { inline_keyboard: [] },
    }),
  })
  if (q.status !== 'pending') return // двойное нажатие или вопрос уже снят
  const now = new Date().toISOString()
  // Забираем строку атомарно, чтобы двойной тап не отправил дважды
  const claim = async (status: string) => {
    const { data } = await db.from('notify_queue').update({ status, decided_at: now }).eq('id', id).eq('status', 'pending').select('id')
    return !!data?.length
  }
  const set1h = (status: string) => db.from('notify_queue').update({ status, decided_at: now }).eq('appointment_id', q.appointment_id).eq('kind', 'appt_1h').eq('status', 'with24')

  if (act === 'nqn') {
    if (!(await claim('declined'))) return
    if (q.kind === 'appt_24h') await set1h('declined')
    await show(q.text, '❌ Клиенту ничего не отправлено')
    return
  }

  // Записи на приём
  const { data: a } = await db.from('appointments').select('date, time, status, confirmation_status, deleted_at').eq('id', q.appointment_id).single()
  const stale = !a || a.deleted_at || a.status !== 'запланирован' || a.confirmation_status === 'cancelled' ? 'запись отменена или закрыта'
    : `${a.date} ${a.time}` !== q.check_val ? 'запись перенесена'
    : q.expires_at && new Date(q.expires_at) < new Date() ? 'время вышло' : ''
  if (stale) { if (await claim('expired')) await show(q.text, `⌛ Не отправлено: ${stale}`); return }

  if (q.kind === 'appt_1h') {
    if (await claim('approved')) await show(q.text, '✅ Отправлю клиенту за час до приёма')
    return
  }
  if (!(await claim('sending'))) return
  const res = await fetch(`${TG}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: q.chat_id, text: q.text, parse_mode: 'HTML', ...(q.reply_markup ? { reply_markup: q.reply_markup } : {}) }),
  }).then(r => r.json()).catch(() => ({}))
  await db.from('notify_queue').update({ status: res.ok ? 'sent' : 'error' }).eq('id', id)
  await set1h(res.ok && act === 'nqb' ? 'approved' : 'declined')
  if (res.ok) await logBot(q.chat_id, q.text, q.kind)
  await show(q.text, !res.ok ? '⚠️ Telegram не принял сообщение (клиент мог заблокировать бота)'
    : act === 'nqb' ? '✅ Отправлено. Второе напоминание уйдёт за час до приёма' : '✅ Отправлено клиенту')
}

async function handleCallback(callback_query: Record<string, unknown>) {
  const chat_id = (callback_query.from as Record<string,unknown>).id as number
  const data = callback_query.data as string
  const message_id = (callback_query.message as Record<string,unknown>).message_id as number

  await fetch(`${TG}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callback_query.id }),
  })

  const parts = data.split('_')
  const act = parts[0]
  const id = parts.slice(1).join('_')

  // Черновики историй / «О себе» — кнопки работают только у Анны, логика в функции stories
  if (act === 'st') {
    if (await isAnna(chat_id)) await callStories({ action: 'cb', data })
    return
  }

  if (act === 'nqy' || act === 'nqb' || act === 'nqn') {
    await handleQueue(act, id, chat_id, message_id)
    return
  }

  if (act === 'ctlyes' || act === 'ctlno') {
    const origText = ((callback_query.message as Record<string,unknown>).text as string) || ''
    await handleControlDecision(act, id, chat_id, message_id, origText)
    return
  }

  const { data: appt } = await db
    .from('appointments')
    .select('*, patients(*)')
    .eq('id', id)
    .single()

  if (act === 'confirm') {
    await db.from('appointments').update({ confirmation_status: 'confirmed' }).eq('id', id)
    await fetch(`${TG}/editMessageReplyMarkup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, message_id, reply_markup: { inline_keyboard: [] } }),
    })
    await sendMessage(chat_id, '✅ Отлично! Ждём вас на приёме. До встречи! ✨')
    await notifyAnnaCallback(appt, '✅ Пациент подтвердил запись')

  } else if (act === 'reschedule') {
    await db.from('appointments').update({ confirmation_status: 'reschedule_requested' }).eq('id', id)
    await fetch(`${TG}/editMessageReplyMarkup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, message_id, reply_markup: { inline_keyboard: [] } }),
    })
    await sendMessage(chat_id, '🔄 Хорошо! Напишите, пожалуйста, @AnnaNvslv — она подберёт удобное время.')
    await notifyAnnaCallback(appt, '🔄 Пациент хочет перезаписаться')

  } else if (act === 'cancel') {
    await db.from('appointments').update({ confirmation_status: 'cancelled', status: 'отменён' }).eq('id', id)
    await fetch(`${TG}/editMessageReplyMarkup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, message_id, reply_markup: { inline_keyboard: [] } }),
    })
    await sendMessage(
      chat_id,
      '❌ Запись отменена.\n\nЕсли хотите перенести или оставить сообщение Анне — напишите @AnnaNvslv.'
    )
    await notifyAnnaCallback(appt, '❌ Пациент отменил запись')
  }
}

// ── Истории для Telegram для бизнеса (функция stories) ──
async function isAnna(chat_id: number) {
  const { data: r } = await db.from('settings').select('value').eq('key', 'my_chat_id').maybeSingle()
  return !!r?.value && String(r.value) === String(chat_id)
}
async function callStories(body: Record<string, unknown>) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/stories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` },
    body: JSON.stringify(body),
  })
  return await r.text()
}
// Анна ответила на «Изменить» / «По шифру» — передаём текст в stories
async function storyAwaiting() {
  const { data: r } = await db.from('settings').select('value').eq('key', 'story_await').maybeSingle()
  return !!r?.value
}

async function notifyAnnaCallback(appt: Record<string, unknown> | null, statusLine: string) {
  const { data: r } = await db.from('settings').select('key,value').eq('key', 'my_chat_id')
  const myChatId = r?.[0]?.value
  if (!myChatId || !appt) return

  const patient = appt.patients as Record<string, unknown>
  const patientName = (patient?.name as string) || ''
  const dateLabel = formatDate(appt.date as string)
  const time = ((appt.time as string) || '').substr(0, 5)

  const tgLine = `\n👤 Telegram: ${tgWho(patient?.telegram_username, patient?.telegram_chat_id || appt.patient_chat_id)}`

  const msg = `${statusLine}\n\nПациент: ${escHtml(patientName)}${tgLine}\n📅 ${dateLabel} в ${time}\nНомер: ${appt.appointment_number}`

  await sendMessage(Number(myChatId), msg)
}

// ── Защита вебхука: принимаем только запросы от Telegram ──
// Секрет выводится из BOT_TOKEN (sha256), отдельный секрет хранить не нужно.
// Telegram присылает его в заголовке X-Telegram-Bot-Api-Secret-Token.
let _whSecret = ''
async function webhookSecret(): Promise<string> {
  if (_whSecret) return _whSecret
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(BOT_TOKEN + ':webhook'))
  _whSecret = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
  return _whSecret
}
// GET ?setup=1 — перерегистрирует вебхук с секретом (тот же URL и allowed_updates). Безопасно повторять.
async function setupWebhook(): Promise<Response> {
  const info = await fetch(`${TG}/getWebhookInfo`).then(r => r.json())
  const url = info?.result?.url
  if (!url) return new Response('no webhook url', { status: 500 })
  const body: Record<string, unknown> = { url, secret_token: await webhookSecret() }
  if (info.result.allowed_updates) {
    const au: string[] = info.result.allowed_updates
    if (!au.includes('business_connection')) au.push('business_connection')
    body.allowed_updates = au
  }
  const r = await fetch(`${TG}/setWebhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
  return new Response(JSON.stringify({ ok: r.ok, description: r.description }), { headers: { 'Content-Type': 'application/json' } })
}

// ── Повторная отправка из CRM (кнопка 💬): POST ?crm=1 {appointment_id, kind:'confirm'|'remind'} — только сотрудник ──
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
async function isStaffReq(req: Request): Promise<boolean> {
  const auth = req.headers.get('Authorization') || ''
  if (!auth) return false
  const userClient = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return false
  const { data: role } = await db.from('user_roles').select('role').eq('user_id', user.id).maybeSingle()
  return !!role
}
async function crmResend(req: Request): Promise<Response> {
  if (!(await isStaffReq(req))) return jsonRes({ result: 'forbidden' }, 403)
  const b = await req.json().catch(() => ({}))
  if (!b.appointment_id) return jsonRes({ result: 'bad request' }, 400)
  const { data: appt } = await db.from('appointments').select('*, patients(*)').eq('id', b.appointment_id).single()
  if (!appt || appt.deleted_at) return jsonRes({ result: 'no appointment' })
  const pt = appt.patients || {}
  const chat_id = appt.patient_chat_id || pt.telegram_chat_id
  if (!chat_id) return jsonRes({ result: 'no chat' })
  let ok = false
  if (b.kind === 'remind') {
    const firstName = (pt.name || '').split(' ')[1] || pt.name || ''
    const text =
`👋 ${firstName}, добрый день!

Напоминаем, что у вас запись к оптометристу Анне Новосёловой:

🗓 ${formatDate(appt.date)}
🕒 ${(appt.time || '').substr(0, 5)}
📍 Trg Republike 25, Нови-Сад

Всё по плану?`
    const r = await fetch(`${TG}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, parse_mode: 'HTML', text,
        reply_markup: { inline_keyboard: [
          [{ text: '✅ Да, подтверждаю', callback_data: `confirm_${appt.id}` }],
          [{ text: '🔄 Не смогу, хочу перезаписаться', callback_data: `reschedule_${appt.id}` }],
          [{ text: '❌ Нет, отменить запись', callback_data: `cancel_${appt.id}` }],
        ] } }),
    }).then(r => r.json()).catch(() => ({}))
    ok = !!r.ok
    if (ok) await logBot(chat_id, text, 'appt_remind')
  } else {
    const text = apptConfirmText(appt, await getPromo(appt))
    const r = await fetch(`${TG}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, parse_mode: 'HTML', text }),
    }).then(r => r.json()).catch(() => ({}))
    ok = !!r.ok
    if (ok) await logBot(chat_id, text, 'appt_confirm')
  }
  return jsonRes({ result: ok ? 'sent' : 'tg error' })
}

serve(async (req) => {
  const isCrm = new URL(req.url).searchParams.get('crm') === '1'
  if (isCrm && req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (isCrm && req.method === 'POST') {
    try { return await crmResend(req) } catch (e) { console.error(e); return jsonRes({ result: 'error' }, 500) }
  }
  if (req.method !== 'POST') {
    if (new URL(req.url).searchParams.get('setup') === '1') return await setupWebhook()
    return new Response('ok')
  }
  if (req.headers.get('x-telegram-bot-api-secret-token') !== await webhookSecret()) {
    return new Response('forbidden', { status: 403 })
  }
  try {
    const body = await req.json()
    // Бизнес-подключение (Telegram для бизнеса): сохраняем id для смены «О себе» и публикации историй.
    // business_message (переписка из профиля Анны) сознательно игнорируется.
    if (body.business_connection) {
      const bc = body.business_connection
      await db.from('settings').upsert([
        { key: 'business_connection_id', value: bc.is_enabled ? String(bc.id) : '' },
        { key: 'business_rights', value: JSON.stringify(bc.rights || {}) },
      ])
      return new Response('ok')
    }
    if (body.message) {
      const msg = body.message
      const chat_id = msg.chat.id
      const username = msg.from?.username
      const text: string = msg.text || ''
      if (text && !text.startsWith('/start') && await storyAwaiting() && await isAnna(chat_id)) {
        await callStories({ action: 'reply', text })
        return new Response('ok')
      }
      if (msg.contact) {
        await handleContact(chat_id, username, msg.contact, msg.from?.id)
      } else if (text.startsWith('/stop')) {
        await handleStop(chat_id)
      } else if (text.startsWith('/start')) {
        const payload = text.split(' ')[1] || ''
        await handleStart(chat_id, username, payload, msg.from || {})
      } else if (text.trim() && !text.startsWith('/')) {
        await handleFreeText(chat_id, username, msg.from || {}, text.trim())
      }
    } else if (body.callback_query) {
      await handleCallback(body.callback_query)
    }
  } catch (e) {
    console.error(e)
  }
  return new Response('ok')
})
