// ═══ СООБЩЕНИЯ КЛИЕНТУ О ЗАКАЗЕ: только с согласия Анны ═══
// Смена статуса → окно с текстом (можно поправить) → «Отправить» / «Не отправлять». Сам бот по заказам не пишет.
// Решения хранятся в orders.msg_log: ключи new | lenses:i | ready:i (часть заказа) | ready | issued | remind:ready | remind:lenses:i
// Окно видит только владелец (is_owner). Если статус сменил другой сотрудник — вопрос ждёт в списке «Сообщения клиентам».
const CM_SINCE = '2026-12-25';          // раньше этой даты новые вопросы не поднимаем
const CM_REMIND_DAYS = 3;
const CM_MAP = 'https://maps.app.goo.gl/LJerB2rskqhnhES48';
const CM_ANNA = '@AnnaNvslv';
// Страницы для пациентов на optometrist.rs. Пока пусто — строки со ссылкой в сообщении нет.
const CM_PAGES = {glasses:'', cl:''};
const CM_REVIEWS = 'Будем благодарны за отзыв:\n⭐ Google: https://share.google/staovH2KzgprxiEAN\n💬 Медицина Сербии: https://t.me/vrachivserbii/54282\n👩‍⚕️ Специалисты: https://t.me/specialistinovisada (отзывы можно оставлять по субботам)';
const CM_PLACE = '🕘 пн–пт 9:00–20:00, сб 9:00–14:00\n📍 Trg Republike 25, Novi Sad\n' + CM_MAP;
const CM_COL = {new:'notify_summary_at', ready:'notify_ready_at', 'remind:ready':'notify_reminder_at', issued:'notify_issued_at'};
const CM_KIND = {new:'summary', ready:'ready', issued:'issued', remind:'reminder', lenses:'lenses'};
const _cmL = (ru, sr) => _lang === 'sr' ? sr : ru;

async function cmIsOwner() {
  if (typeof checkPromoOwner !== 'function') return false;
  if (_isOwner === null) await checkPromoOwner();
  return !!_isOwner;
}

// ── Состояние пар в заказе ──
// items[i].own: '' оправа из оптики | 'left' клиента, оставил | 'later' клиента, принесёт позже
// items[i].stage: '' | 'линзы поступили' | 'готов' | 'выдан'
function setStage(o, i) {
  const s = orderSets(o)[i] || {};
  if (o.status === 'выдан') return 'выдан';
  if (o.status === 'готов') return s.stage === 'выдан' ? 'выдан' : 'готов';
  return s.stage || 'в работе';
}
function _cmByPair(o) { return o.type === 'Очки' && Array.isArray(o.items) && o.items.length > 0; }
const _cmActive = o => ['в работе','готов','переделка'].includes(o.status);
// Плашка состояния поверх статуса: «готов частично 1 из 2», «линзы поступили»
function orderStageBadge(o) {
  if (!_cmByPair(o) || !_cmActive(o)) return '';
  const st = o.items.map((_, i) => setStage(o, i)), n = st.length;
  const done = st.filter(x => x === 'готов' || x === 'выдан').length, out = st.filter(x => x === 'выдан').length;
  const b = [];
  if (n > 1 && done && done < n) b.push(_cmL('готов частично ','delimično spremno ')+done+_cmL(' из ',' od ')+n);
  if (n > 1 && out && out < n) b.push(_cmL('выдано ','izdato ')+out+_cmL(' из ',' od ')+n);
  if (st.includes('линзы поступили')) b.push(_cmL('линзы поступили','stakla stigla'));
  return b.map(x => ' <span class="badge badge-warn" style="font-size:11px">'+x+'</span>').join('');
}
// Строка под парой: чья оправа, статус, кнопки
function setStageHtml(o, i) {
  if (!_cmByPair(o)) return '';
  const s = o.items[i], multi = o.items.length > 1;
  const own = s.own === 'later' ? _cmL('Оправа клиента, принесёт позже','Okvir klijenta, doneće kasnije') : s.own === 'left' ? _cmL('Оправа клиента, у нас','Okvir klijenta, kod nas') : '';
  if (!own && !multi) return '';
  const st = setStage(o, i), act = _cmActive(o) && !isErvin();
  const btn = (stage, lbl, cls) => '<button class="btn '+cls+' btn-sm" onclick="event.stopPropagation();setOrderStage(\''+o.id+'\','+i+',\''+stage+'\')">'+lbl+'</button>';
  let b = '';
  if (act) {
    if (s.own === 'later' && st === 'в работе') b += btn('линзы поступили', _cmL('Линзы поступили','Stakla stigla'), 'btn-ghost');
    if (multi && (st === 'в работе' || st === 'линзы поступили')) b += btn('готов', t('mark_ready_btn'), 'btn-ghost');
    if (multi && st === 'готов') b += btn('выдан', t('issue_btn'), 'btn-accent');
  }
  const cls = {'в работе':'badge-blue','линзы поступили':'badge-warn','готов':'badge-warn','выдан':'badge-green'}[st];
  const lbl = st === 'линзы поступили' ? _cmL('линзы поступили','stakla stigla') : statusLabel(st);
  const showSt = _cmActive(o) && (multi || st === 'линзы поступили');
  return '<div class="ord-stage"><span class="text-sm text-m">'+own+'</span><span class="ord-stage-r">'+(showSt ? '<span class="badge '+cls+'">'+lbl+'</span>' : '')+b+'</span></div>';
}
// Статус всего заказа → состояния пар (при смене статуса целиком)
function itemsForStatus(items, status) {
  if (!Array.isArray(items)) return items;
  const d = today();
  return items.map(s => {
    if (status === 'готов') return s.stage === 'выдан' ? s : {...s, stage:'готов', ready_date:s.ready_date || d};
    if (status === 'выдан') return {...s, stage:'выдан'};
    if (status === 'в работе' || status === 'переделка') return {...s, stage:'', ready_date:null, arrived_at:null};
    return s;
  });
}
// Кнопки у отдельной пары
async function setOrderStage(id, i, stage) {
  const {data:o} = await db.from('orders').select('*').eq('id', id).single();
  if (!o || !_cmByPair(o) || !o.items[i]) return;
  const items = o.items.map((s, k) => ({...s, stage: setStage(o, k) === 'в работе' ? '' : setStage(o, k)}));
  items[i].stage = stage;
  if (stage === 'линзы поступили') items[i].arrived_at = today();
  if (stage === 'готов') items[i].ready_date = today();
  if (stage === 'выдан' && items.every(s => s.stage === 'выдан')) { await issueOrder(id); return _cmReopen(id); }
  const upd = {items};
  if (stage === 'выдан') {
    const bal = orderBalance(o);
    if (bal > 0) { const paid = await _cmPartPay(bal); if (paid === null) return; upd.prepayment = (+o.prepayment||0) + paid; }
  }
  const allReady = items.every(s => s.stage === 'готов' || s.stage === 'выдан');
  if (allReady && o.status !== 'готов') { upd.status = 'готов'; upd.ready_date = today(); }
  const {error} = await db.from('orders').update(upd).eq('id', id);
  if (error) { toast(t('error')+': '+error.message, 'error'); return; }
  toast(t('status_updated'));
  render(); _cmReopen(id);
  if (stage === 'линзы поступили') orderMsg(id, 'lenses:'+i);
  else if (stage === 'готов') orderMsg(id, allReady ? 'ready' : 'ready:'+i);
}
function _cmReopen(id) {
  if (window._orderCardId === id && !document.getElementById('overlay').classList.contains('hidden')) openOrderCard(id);
}
// Выдаём часть заказа: сколько клиент платит сейчас (остаток — при следующей выдаче). Отмена → null
function _cmPartPay(bal) {
  return new Promise(resolve => {
    const w = document.createElement('div');
    w.className = 'pay-confirm';
    w.innerHTML = '<div class="pay-confirm-box"><div class="pay-confirm-t">'+_cmL('Остаток по всему заказу','Preostalo za celu porudžbinu')+'</div>'+
      '<div class="pay-confirm-sum">'+fmtMoney(bal)+'</div>'+
      '<label class="text-sm text-m" for="cm-pay">'+_cmL('Клиент платит сейчас, дин.','Klijent plaća sada, din.')+'</label>'+
      '<input type="number" id="cm-pay" min="0" max="'+bal+'" value="0" style="width:100%;text-align:right;margin:4px 0 14px">'+
      '<div class="pay-confirm-btns"><button class="btn btn-ghost" data-r="0">'+t('cancel')+'</button><button class="btn btn-accent" data-r="1">'+t('issue_btn')+'</button></div></div>';
    w.addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      const val = Math.min(Math.max(+w.querySelector('#cm-pay').value||0, 0), bal);
      w.remove(); resolve(b.dataset.r === '1' ? val : null);
    });
    document.body.appendChild(w); w.querySelector('#cm-pay').select();
  });
}

// ── Тексты ──
function _cmFirst(p) { const a = String(p.name||'').trim().split(/\s+/); return p.first_name || a[1] || a[0] || ''; }
// На одном Telegram несколько пациентов → пишем, для кого сообщение
function _cmHello(p) {
  if (!p._shared) return 'Здравствуйте, '+_cmFirst(p)+'!';
  return 'Здравствуйте!\nПациент: '+(p.first_name && p.last_name ? p.first_name+' '+p.last_name : p.name);
}
const _cmNo = o => o.order_number ? ' № '+String(o.order_number).replace(/^№\s*/, '') : '';
const _cmByNo = o => o.order_number ? ' по заказу'+_cmNo(o) : '';
const _cmPay = o => orderBalance(o) > 0 ? 'К доплате: '+fmtMoney(orderBalance(o))+', картой или наличными.' : 'Заказ оплачен полностью.';
const _CM_PAIR = {far:'очки для дали', constant:'очки для постоянного ношения', comp:'очки для компьютера', near:'очки для близи',
  office:'очки с офисными линзами', prog:'очки с прогрессивными линзами', bifo:'очки с бифокальными линзами'};
// Как назвать пару: по назначению; если назначения нет или они совпадают — «очки 1 (оправа …)»
function _cmPairNames(o) {
  const names = orderSets(o).map(s => {
    const e = s.exam_id ? (window._examCache||{})[s.exam_id] : null, r = e && s.rx_type ? rxGet(e, s.rx_type) : null;
    return _CM_PAIR[(r && r.purpose) || s.rx_type] || '';
  });
  return names.map((n, i) => n && names.filter(x => x === n).length === 1 ? n
    : 'очки '+(i+1)+(orderSets(o)[i].frame_code ? ' (оправа '+orderSets(o)[i].frame_code+')' : ''));
}
const _cmUp = s => s.charAt(0).toUpperCase()+s.slice(1);
const _cmJoin = a => a.length < 2 ? (a[0]||'') : a.slice(0,-1).join(', ')+' и '+a[a.length-1];
function _cmPrice(label, base, price, qty, pct) {
  base = +base||0; price = +price||0; qty = +qty||1;
  const b = Math.max(base, price), q = qty > 1 ? ' × '+qty+' = '+fmtMoney(b*qty) : '';
  if (b <= price) return label+': '+fmtMoney(b)+q;
  return label+': '+fmtMoney(b)+q+'\n   Скидка '+(+pct||Math.round((b-price)/b*100))+'%: −'+fmtMoney((b-price)*qty)+'\n   Со скидкой: '+fmtMoney(price*qty);
}
function _cmMoney(o) {
  const bal = orderBalance(o);
  return 'Итого: '+fmtMoney(orderTotal(o))+'\n'+(bal > 0 ? 'Предоплата: '+fmtMoney(o.prepayment)+'\nК доплате: '+fmtMoney(bal) : 'Заказ оплачен полностью.');
}
function cmText(o, p, key) {
  const [kind, a, b] = key.split(':');
  const cl = o.type === 'МКЛ', sets = orderSets(o), multi = !cl && sets.length > 1, names = _cmPairNames(o);
  const hi = _cmHello(p)+'\n\n', ask = 'Вопросы можно задать Анне: '+CM_ANNA;
  const later = sets.filter(s => s.own === 'later');

  if (kind === 'new') {
    if (cl) return hi+'Ваш заказ на контактные линзы'+_cmNo(o)+' оформлен в оптике Ginter.\n\n'+
      sets.map(s => _cmPrice('👁 Контактные линзы'+(s.lens_name ? ' '+s.lens_name : ''), s.lens_base, s.lens_price, s.lens_qty, s.lens_disc)).join('\n')+
      (+o.work_price ? '\n🛠 Работа: '+fmtMoney(o.work_price) : '')+'\n\n'+_cmMoney(o)+'\n\nКогда линзы поступят, мы пришлём сообщение. '+ask;
    const allLater = later.length === sets.length;
    const lines = sets.map((s, i) => (multi ? _cmUp(names[i])+'\n' : '')+
      (s.own === 'left' ? '👓 Оправа: ваша\n' : s.own === 'later' ? (allLater ? '' : '👓 Оправа: ваша, принесёте позже\n') : _cmPrice('👓 Оправа', s.frame_base, s.frame_price, 1, s.frame_disc)+'\n')+
      _cmPrice('🔍 Линзы'+(s.lens_name ? ' '+s.lens_name : ''), s.lens_base, s.lens_price, s.lens_qty, s.lens_disc)).join('\n\n');
    return hi+(allLater ? 'Линзы для ваших очков заказаны'+(o.order_number ? ', номер заказа '+String(o.order_number).replace(/^№\s*/, '') : '')+'.' : 'Ваш заказ на очки'+_cmNo(o)+' оформлен в оптике Ginter.')+'\n\n'+
      lines+(+o.work_price ? '\n🛠 Работа: '+fmtMoney(o.work_price) : '')+'\n\n'+_cmMoney(o)+'\n\n'+
      (allLater ? 'Когда линзы поступят, мы пришлём сообщение и пригласим вас с вашей оправой на изготовление. '
        : later.length ? 'Когда очки будут готовы, мы пришлём сообщение. Когда поступят линзы для вашей оправы, пригласим вас с ней на изготовление. '
        : 'Когда очки будут готовы, мы пришлём сообщение. ')+ask;
  }
  if (kind === 'lenses') return hi+'Линзы для '+(multi ? 'очков «'+names[+a].replace(/^очки /, '')+'»' : 'ваших очков')+(o.order_number ? ' (заказ'+_cmNo(o)+')' : '')+
    ' поступили. Приглашаем вас с вашей оправой в оптику Ginter на изготовление очков.\n\n'+
    'Изготовление обычно занимает 1 рабочий день. Если очки нужны вам скорее, свяжитесь, пожалуйста, с Анной, чтобы уточнить режим работы мастера: '+CM_ANNA+'\n\n'+CM_PLACE;
  if (kind === 'ready') {
    const log = o.msg_log || {};
    const tail = _cmPay(o)+'\n\n'+CM_PLACE+'\n\nЕсли при получении вам нужна Анна, заранее уточните её рабочее время: '+CM_ANNA+'. Если нет, заказ выдадут Эрвин или Бояна.';
    if (cl) return hi+'Ваши контактные линзы'+_cmByNo(o)+' поступили в оптику Ginter 🎉 Приглашаем вас на получение.\n\n'+tail;
    if (!multi) return hi+'Ваш заказ на очки'+_cmNo(o)+' готов 🎉 Приглашаем вас на получение.\n\n'+tail;
    const by = o.order_number ? 'По вашему заказу'+_cmNo(o) : 'По вашему заказу на очки';
    if (a != null) {
      const rest = names.filter((_, i) => !['готов','выдан'].includes(setStage(o, i)));
      return hi+by+' готовы '+names[+a]+' 🎉 Их уже можно забрать.\n\n'+
        (rest.length ? _cmUp(_cmJoin(rest))+' ещё в работе. Когда они будут готовы, мы пришлём отдельное сообщение. Если удобнее, можно забрать всё вместе.\n\n' : '')+tail;
    }
    const told = i => (log['ready:'+i] && log['ready:'+i].r === 'sent') || setStage(o, i) === 'выдан';
    const fresh = names.filter((_, i) => !told(i));
    if (fresh.length && fresh.length < names.length) return hi+by+' готовы и '+_cmJoin(fresh)+' 🎉 Приглашаем вас на получение.\n\n'+tail;
    return hi+'Ваш заказ на очки'+_cmNo(o)+' готов: '+(sets.length === 2 ? 'обе пары' : 'все пары')+' 🎉 Приглашаем вас на получение.\n\n'+tail;
  }
  if (kind === 'remind') {
    if (a === 'lenses') return hi+'Напоминаем: линзы'+_cmByNo(o)+' ждут вас в оптике Ginter. Для изготовления очков принесите, пожалуйста, вашу оправу.\n\n'+CM_PLACE;
    const part = names.filter((_, i) => setStage(o, i) === 'готов');
    if (cl) return hi+'Напоминаем: ваши контактные линзы'+_cmByNo(o)+' ждут вас в оптике Ginter.\n\n'+_cmPay(o)+'\n\n'+CM_PLACE;
    if (multi && part.length < names.length) return hi+'Напоминаем: '+_cmJoin(part)+_cmByNo(o)+' готовы и ждут вас в оптике Ginter.\n\n'+_cmPay(o)+'\n\n'+CM_PLACE;
    return hi+'Напоминаем: ваш заказ на очки'+_cmNo(o)+' готов и ждёт вас в оптике Ginter.\n\n'+_cmPay(o)+'\n\n'+CM_PLACE;
  }
  // issued
  const thanks = ' Спасибо, что обратились в оптику Ginter и к Анне.';
  if (cl) return hi+'Вы получили контактные линзы'+_cmByNo(o)+'.'+thanks+
    '\n\nСоблюдайте срок замены линз и правила ухода. При покраснении, боли или ухудшении зрения сразу снимите линзы и обратитесь к офтальмологу. По вопросам ношения пишите Анне: '+CM_ANNA+
    (CM_PAGES.cl ? '\n\n📖 Как носить контактные линзы и ухаживать за ними: '+CM_PAGES.cl : '')+'\n\n'+CM_REVIEWS;
  const ownN = sets.filter(s => s.own).length;
  const care = ownN === sets.length ? 'Если очки будут неудобно сидеть, приходите, мы поможем с подгонкой.'
    : 'Гарантия на изготовление очков (установку линз в оправу) – 30 дней'+(ownN ? ', на очки с оправой из оптики' : '')+'. Если очки погнутся, сломаются или будут неудобно сидеть, приходите, мы поможем.';
  return hi+'Вы получили очки'+_cmByNo(o)+'.'+thanks+' Носите на здоровье! 👓\n\n'+care+
    (CM_PAGES.glasses ? '\n\n📖 Как носить очки и ухаживать за ними: '+CM_PAGES.glasses : '')+'\n\n'+CM_REVIEWS;
}
function cmLabel(o, key) {
  const [kind, a, b] = key.split(':'), multi = orderSets(o).length > 1;
  const pair = i => multi ? ': '+_cmPairNames(o)[+i] : '';
  if (kind === 'new') return _cmL('Заказ оформлен','Porudžbina primljena');
  if (kind === 'lenses') return _cmL('Линзы поступили','Stakla stigla')+pair(a);
  if (kind === 'ready') return a != null ? _cmL('Готова часть заказа','Spreman deo porudžbine')+pair(a) : _cmL('Заказ готов','Porudžbina spremna');
  if (kind === 'issued') return _cmL('Спасибо после выдачи','Hvala posle izdavanja');
  return a === 'lenses' ? _cmL('Напомнить принести оправу','Podsetnik: doneti okvir')+pair(b) : _cmL('Напомнить забрать заказ','Podsetnik: preuzeti porudžbinu');
}

// ── Окно «Отправить / Не отправлять». → {send:true,text} | {send:false} | null (закрыли, решение отложено) ──
function clientMsgPopup(sub, text, canDefer) {
  return new Promise(resolve => {
    const w = document.createElement('div');
    w.className = 'pay-confirm';
    w.innerHTML = '<div class="pay-confirm-box cm-box">'+
      '<div class="cm-head"><b>'+_cmL('Отправить клиенту сообщение?','Poslati poruku klijentu?')+'</b>'+(canDefer ? '<button class="btn btn-ghost btn-sm" data-r="x" title="'+_cmL('Решить позже','Odluči kasnije')+'">✕</button>' : '')+'</div>'+
      '<div class="text-sm text-m">'+sub+'</div>'+
      '<label class="text-sm text-m" for="cm-text">'+_cmL('Текст можно поправить перед отправкой','Tekst možete izmeniti pre slanja')+'</label>'+
      '<textarea id="cm-text" class="cm-text"></textarea>'+
      '<div class="cm-btns"><button class="btn btn-ghost" data-r="0">'+_cmL('Не отправлять','Ne šalji')+'</button><button class="btn btn-accent" data-r="1">'+_cmL('Отправить','Pošalji')+'</button></div></div>';
    const ta = w.querySelector('.cm-text'); ta.value = text;
    w.addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      if (b.dataset.r === '1' && !ta.value.trim()) { ta.focus(); return; }
      w.remove();
      resolve(b.dataset.r === 'x' ? null : b.dataset.r === '1' ? {send:true, text:ta.value.trim()} : {send:false});
    });
    document.body.appendChild(w);
  });
}
async function _cmLoad(id) {
  const {data:o} = await db.from('orders').select('*, patients(id,name,first_name,last_name,phone,telegram_username,telegram_chat_id,notify_off,deleted_at)').eq('id', id).single();
  if (!o || !o.patients) return null;
  const need = [...new Set(orderExamIds(o))].filter(x => !window._examCache[x]);
  if (need.length) { const {data:ex} = await db.from('examinations').select(RX_SELECT_FIELDS).in('id', need); (ex||[]).forEach(e => { window._examCache[e.id] = e; }); }
  if (o.patients.telegram_chat_id) {
    const {count} = await db.from('patients').select('id', {count:'exact', head:true}).eq('telegram_chat_id', o.patients.telegram_chat_id).is('deleted_at', null);
    o.patients._shared = (count||0) > 1;
  }
  return o;
}
let _cmChain = Promise.resolve();
// Показать окно по заказу. Окна идут по одному. mode: true — открыли сами (💬, 🔔); 'once' — только если решения ещё не было
function orderMsg(id, key, mode) { return (_cmChain = _cmChain.then(() => _orderMsg(id, key, mode)).catch(e => { console.error('orderMsg', e); toast(t('error'), 'error'); })); }
async function _orderMsg(id, key, mode) {
  const manual = mode === true;
  const o = await _cmLoad(id), p = o && o.patients;
  if (!o || o.deleted_at || p.deleted_at || (o.type !== 'Очки' && o.type !== 'МКЛ')) return;
  const kind = key.split(':')[0], text = cmText(o, p, key);
  if (!p.telegram_chat_id || p.notify_off) {
    // Бота нет: подсказка про QR или окно Viber / WhatsApp с тем же текстом
    if (kind === 'new' && !manual) return orderNoBotCheck(id, 'new');
    if (kind === 'issued' && !manual) return;
    if (p.notify_off && !manual) return;
    return _lrManual(o, p, text, p.notify_off ? _cmL('отказался от уведомлений бота.','se odjavio od obaveštenja bota.') : _cmL('не подключён к боту — бот ему не напишет.','nije povezan sa botom — bot mu neće pisati.'));
  }
  if (!manual && !(await cmIsOwner())) return;
  if (mode === 'once' && (o.msg_log||{})[key]) return;
  const last = (o.msg_log||{})[key];
  const sub = '<b>'+_escH(p.name)+'</b> · '+(o.order_number ? '№ '+_escH(o.order_number) : '<span style="color:var(--red)">'+_cmL('у заказа нет номера','porudžbina nema broj')+'</span>')+' · '+_escH(cmLabel(o, key))+
    (last && last.r === 'sent' ? '<br>'+_cmL('Уже отправляли ','Već poslato ')+fmt(String(last.at).slice(0,10)) : '');
  const r = await clientMsgPopup(sub, text, true);
  if (!r) return;
  if (r.send) {
    const ok = await tgSend(p.telegram_chat_id, r.text, {patient_id:p.id, order_id:o.id, kind:CM_KIND[kind], approved:true});
    if (!ok) { toast(_cmL('Не отправлено: клиент мог заблокировать бота','Nije poslato: klijent je možda blokirao bota'), 'error'); return; }
    toast(t('tg_sent'));
  } else if (manual) return;
  // Перечитываем журнал: пока окно было открыто, его мог изменить другой вопрос
  const {data:cur} = await db.from('orders').select('msg_log').eq('id', id).single();
  const at = new Date().toISOString(), upd = {msg_log:{...((cur&&cur.msg_log)||{}), [key]:{r:r.send?'sent':'skip', at}}};
  if (r.send && CM_COL[key]) upd[CM_COL[key]] = at;
  const {error} = await db.from('orders').update(upd).eq('id', id);
  if (error) toast(t('error')+': '+error.message, 'error');
  cmRefreshCount();
  if (typeof _openPatientId !== 'undefined' && _openPatientId === p.id && curSection === 'patients') _renderPatientCard(_openPatientId);
}

// ── «Сообщения клиентам»: что ждёт решения (статус сменил сотрудник, окно закрыли) и кому пора напомнить ──
function _cmPendingKeys(o) {
  const log = o.msg_log || {}, out = [], has = k => !!log[k] || !!(CM_COL[k] && o[CM_COL[k]]);
  const days = d => d ? (Date.now() - new Date(String(d).slice(0,10)+'T12:00:00').getTime())/864e5 : 0;
  const fresh = d => d && String(d).slice(0,10) >= CM_SINCE;
  if (o.status === 'выдан') { if (fresh(o.issued_date) && days(o.issued_date) <= 7 && !has('issued')) out.push('issued'); return out; }
  if (!_cmActive(o)) return out;
  const st = orderSets(o).map((_, i) => setStage(o, i));
  if (o.status === 'в работе' && !st.some(x => x !== 'в работе') && String(o.created_at) >= CM_SINCE+'T14:15' && days(o.created_at) <= 3 && !has('new')) out.push('new');
  if (_cmByPair(o)) o.items.forEach((s, i) => {
    if (st[i] === 'линзы поступили') {
      if (!has('lenses:'+i)) out.push('lenses:'+i);
      else if (days(s.arrived_at) >= CM_REMIND_DAYS - .5 && !has('remind:lenses:'+i)) out.push('remind:lenses:'+i);
    }
    if (o.status !== 'готов' && st[i] === 'готов' && !has('ready:'+i)) out.push('ready:'+i);
  });
  if (o.status === 'готов' && !has('ready')) { if (fresh(o.ready_date)) out.push('ready'); }
  else if (st.includes('готов') && !has('remind:ready')) {
    const base = o.status === 'готов' ? ((log.ready && log.ready.at) || o.notify_ready_at || o.ready_date)
      : (o.items||[]).filter((_, i) => st[i] === 'готов').map(s => s.ready_date).sort()[0];
    if (days(base) >= CM_REMIND_DAYS - .5 && (o.status === 'готов' || !out.some(k => k.startsWith('ready:')))) out.push('remind:ready');
  }
  return out;
}
async function cmPending() {
  if (!(await cmIsOwner())) return [];
  const since = new Date(Date.now() - 8*864e5).toISOString().slice(0,10);
  const {data, error} = await db.from('orders').select('*, patients(id,name,telegram_chat_id,notify_off,deleted_at)').in('type', ['Очки','МКЛ']).is('deleted_at', null)
    .or('status.in.("в работе","готов","переделка"),issued_date.gte.'+since);
  if (error) { console.error('cmPending', error); return []; }
  const out = [];
  (data||[]).forEach(o => { const p = o.patients; if (!p || p.deleted_at || !p.telegram_chat_id || p.notify_off) return; _cmPendingKeys(o).forEach(key => out.push({o, key})); });
  return out;
}
function cmRowsHtml(list) {
  return list.map(({o, key}) => '<div class="cm-row"><div style="min-width:0"><b>'+_escH(o.patients.name)+'</b>'+(o.order_number ? ' <span class="badge badge-gray">№'+_escH(o.order_number)+'</span>' : '')+
    '<div class="text-sm text-m">'+(key.startsWith('remind') ? '🔔 ' : '💬 ')+_escH(cmLabel(o, key))+'</div></div>'+
    '<button class="btn btn-accent btn-sm" onclick="cmOpenFromList(this,\''+o.id+'\',\''+key+'\')">'+_cmL('Посмотреть','Pogledaj')+'</button></div>').join('');
}
async function cmOpenFromList(btn, id, key) {
  await orderMsg(id, key);
  const {data} = await db.from('orders').select('msg_log').eq('id', id).single();
  if (data && (data.msg_log||{})[key]) { const row = btn.closest('.cm-row'); if (row) row.remove(); }
}
async function openCmList() {
  const list = await cmPending();
  openModal('<div class="modal modal-lg"><div class="modal-header"><span class="modal-title">💬 '+_cmL('Сообщения клиентам','Poruke klijentima')+'</span><button class="btn btn-ghost btn-sm" onclick="closeModal()">✕</button></div>'+
    '<div class="modal-body">'+(list.length ? cmRowsHtml(list) : '<div class="text-m">'+_cmL('Всё решено, никому писать не нужно.','Sve je rešeno, nema poruka na čekanju.')+'</div>')+'</div></div>');
}
async function cmRefreshCount() {
  const b = document.getElementById('cm-open'); if (!b) return;
  if (!(await cmIsOwner())) return;
  const n = (await cmPending()).length;
  b.style.display = ''; b.textContent = '💬 '+_cmL('Сообщения','Poruke')+(n ? ' ('+n+')' : ''); b.className = 'btn '+(n ? 'btn-accent' : 'btn-ghost');
}
// Кнопка 💬 у заказа: выбрать сообщение вручную
function cmManualKeys(o) {
  const st = orderSets(o).map((_, i) => setStage(o, i)), k = ['new'];
  if (_cmByPair(o) && _cmActive(o)) o.items.forEach((s, i) => { if (st[i] === 'линзы поступили') k.push('lenses:'+i, 'remind:lenses:'+i); if (o.status !== 'готов' && st[i] === 'готов') k.push('ready:'+i); });
  if (o.status === 'готов') k.push('ready');
  if (_cmActive(o) && st.includes('готов')) k.push('remind:ready');
  if (o.status === 'выдан') k.push('issued');
  return k;
}
