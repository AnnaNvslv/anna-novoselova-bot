// ═══ СКРЫТЫЕ КОММЕНТАРИИ «Только для меня» ═══
// Таблица private_notes: RLS is_owner() — другие сотрудники не получают данные даже запросом.
// Не печатаются, не уходят клиенту, не попадают в notes / поиск / экспорт.
// Места в вёрстке: pnHtml('patient'|'order', id) — блок, pnIcon(orderId) — замочек в списке заказов.
let _pnCache = null, _pnLoading = null, _pnEdit = null;
const _pnL = (ru, sr) => _lang === 'sr' ? sr : ru;
function pnHtml(kind, id) { return '<div class="pn" data-pn="'+kind+':'+id+'"></div>'; }
function pnIcon(id) { return '<span class="pn-ic" data-pni="'+id+'"></span>'; }
async function _pnLoad(force) {
  if (_pnCache && !force) return _pnCache;
  if (!_pnLoading) _pnLoading = (async () => {
    const {data, error} = await db.from('private_notes').select('*').order('updated_at');
    if (error) console.error('private_notes', error);
    _pnCache = data || []; _pnLoading = null; return _pnCache;
  })();
  return _pnLoading;
}
async function pnFill() {
  const boxes = document.querySelectorAll('[data-pn]:not([data-done]),[data-pni]:not([data-done])');
  if (!boxes.length || !(await cmIsOwner())) return;
  const all = await _pnLoad();
  boxes.forEach(el => {
    el.dataset.done = '1';
    if (el.dataset.pni) { if (all.some(n => n.order_id === el.dataset.pni)) { el.textContent = ' 🔒'; el.title = _pnL('Есть скрытый комментарий','Postoji privatna beleška'); } return; }
    _pnDraw(el, all);
  });
}
function _pnDraw(el, all) {
  const [kind, id] = el.dataset.pn.split(':'), rows = all.filter(n => n[kind+'_id'] === id);
  const head = '<div class="pn-h">🔒 '+_pnL('Только для меня','Samo za mene')+'</div>';
  const form = n => head+'<textarea class="pn-t" rows="3"></textarea><div class="pn-b"><button class="btn btn-ghost btn-sm" data-a="cancel">'+t('cancel')+'</button><button class="btn btn-accent btn-sm" data-a="save" data-id="'+(n?n.id:'')+'">'+t('save')+'</button></div>';
  if (_pnEdit && _pnEdit.key === el.dataset.pn) {
    const n = rows.find(x => x.id === _pnEdit.id);
    el.className = 'pn pn-on'; el.innerHTML = form(n);
    const ta = el.querySelector('textarea'); ta.value = n ? n.text : ''; ta.focus();
  } else if (rows.length) {
    el.className = 'pn pn-on';
    el.innerHTML = head+rows.map(n => '<div class="pn-r"><div><div class="pn-x">'+_escH(n.text)+'</div><small class="text-m">'+fmt(String(n.updated_at).slice(0,10))+'</small></div><button class="btn btn-ghost btn-sm" data-a="edit" data-id="'+n.id+'">✏️</button></div>').join('');
  } else {
    el.className = 'pn'; el.innerHTML = '<button class="btn btn-ghost btn-sm" data-a="edit" data-id="">🔒 + '+_pnL('Скрытый комментарий','Privatna beleška')+'</button>';
  }
  el.onclick = async e => {
    e.stopPropagation();
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'edit') _pnEdit = {key:el.dataset.pn, id:b.dataset.id};
    else if (b.dataset.a === 'cancel') _pnEdit = null;
    else {
      const text = el.querySelector('textarea').value.trim(), nid = b.dataset.id;
      b.disabled = true;
      const T = db.from('private_notes');
      const {error} = !text ? (nid ? await T.delete().eq('id', nid) : {}) : nid ? await T.update({text, updated_at:new Date().toISOString()}).eq('id', nid) : await T.insert({[kind+'_id']:id, text});
      if (error) { b.disabled = false; toast(t('error')+': '+error.message, 'error'); return; }
      _pnEdit = null; toast(t('save')+' ✓');
    }
    const fresh = await _pnLoad(b.dataset.a === 'save');
    document.querySelectorAll('[data-pn="'+el.dataset.pn+'"]').forEach(x => _pnDraw(x, fresh));
  };
}
(function () {
  let tm = 0;
  new MutationObserver(() => { clearTimeout(tm); tm = setTimeout(() => pnFill().catch(e => console.error('pnFill', e)), 40); }).observe(document.body, {childList:true, subtree:true});
})();
