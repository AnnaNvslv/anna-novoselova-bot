import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const BOT_TOKEN = Deno.env.get('BOT_TOKEN')!
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

const MONTHS_G = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря']
const DAYS_FULL = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота']

// Эта функция вызывается анонимно из booking.js (пациент в браузере, без авторизации).
// bot_token и my_chat_id никогда не покидают клиенту — читаются только здесь, на сервере, service_role ключом.
const OFFERS: Record<string,string> = { P: 'на проверку', L: 'на линзы', K: 'чек-ап', PL: 'на проверку и линзы (линзы — при заказе в день приёма)' }
const esc = (t: string) => t.replace(/[&<>]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;' }[c]!))

// Промокод берём из самой записи в базе (не из запроса браузера)
async function promoLine(num: string, date: string): Promise<string> {
  try {
    const { data: a } = await db.from('appointments').select('intake')
      .eq('appointment_number', num).eq('date', date)
      .order('created_at', { ascending: false }).limit(1)
    const code = a?.[0]?.intake?.promo_code
    if (!code) return ''
    const { data: p } = await db.from('promo_codes')
      .select('offer,discount,exam_discount,valid_from,valid_to,active').eq('code', code).limit(1)
    const pc = p?.[0]
    if (!pc) return `\n\n🏷 Промокод: <b>${esc(code)}</b>\n⚠️ нет в справочнике — проверьте`
    const today = new Date().toISOString().slice(0, 10)
    const d = Number(pc.discount) || 0
    const ed = pc.exam_discount == null ? d : Number(pc.exam_discount)
    const ex = ed >= 100 ? 'преглед бесплатно' : (ed ? `−${ed}% на преглед` : '')
    const ln = d ? `−${d}% на линзы` : ''
    const label = pc.offer === 'P' ? (ex || OFFERS.P) : pc.offer === 'L' ? (ln || OFFERS.L)
      : pc.offer === 'PL' ? [ex, ln].filter(Boolean).join(' + ') + ' (линзы — при заказе в день приёма)' : (OFFERS[pc.offer] || '')
    let line = `\n\n🏷 Промокод: <b>${esc(code)}</b> ${label}`
    if (!pc.active) line += '\n⚠️ код выключен'
    else if (pc.valid_to && today > pc.valid_to) line += `\n⚠️ срок истёк ${pc.valid_to.split('-').reverse().join('.')}`
    else if (pc.valid_from && today < pc.valid_from) line += '\n⚠️ код ещё не начал действовать'
    return line
  } catch (e) {
    console.error('promoLine', e)
    return ''
  }
}

// Telegram пациента для сообщений Анне: @ник, а если ника нет — ссылка на чат по chat_id.
function tgWho(nick: unknown, chatId: unknown): string {
  const n = String(nick || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@+/, '').replace(/[^A-Za-z0-9_]/g, '')
  if (n) return '@' + n
  if (chatId) return `<a href="tg://user?id=${String(chatId).replace(/\D/g, '')}">открыть чат</a> (без ника)`
  return 'ник не указан'
}

serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })
  try {
    const { name, date, time, num, typeName } = await req.json()
    if (!name || !date || !time || !num) return new Response('bad request', { status: 400 })

    const { data: r } = await db.from('settings').select('key,value').eq('key', 'my_chat_id')
    const myChatId = r?.[0]?.value
    if (!myChatId) return new Response('ok', { status: 200 })

    const dt = new Date(date + 'T12:00:00')
    let msg = `📋 Новая запись онлайн!\n\nПациент: ${name}\nВид: ${typeName || ''}\n📅 ${dt.getDate()} ${MONTHS_G[dt.getMonth()]}, ${DAYS_FULL[dt.getDay()]}\n⏰ ${time}\nНомер: ${num}`
    try {
      const { data: ap } = await db.from('appointments').select('patient_chat_id, patients(telegram_username, telegram_chat_id)')
        .eq('appointment_number', num).eq('date', date).limit(1)
      const pt = (ap?.[0]?.patients || {}) as Record<string, unknown>
      msg += `\n👤 Telegram: ${tgWho(pt.telegram_username, pt.telegram_chat_id || ap?.[0]?.patient_chat_id)}`
    } catch (e) { console.error('tg lookup', e) }
    msg += await promoLine(num, date)

    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: myChatId, text: msg, parse_mode: 'HTML' }),
    })

    return new Response('ok')
  } catch (e) {
    console.error(e)
    return new Response('error', { status: 500 })
  }
})
