// ═══ ПЕЧАТНЫЕ ФОРМЫ ═══
// Подключается ПОСЛЕ exam.js и переопределяет _buildPrintCard, _buildPatientPrintCard,
// _openPrintWindow (старые версии в exam.js больше не используются).
// ═══ PRINT ═══
// Режим «на сербском» — print-sr.js: _T (свободный текст), _TL (подписи), _TN (имя). Без него всё печатается как раньше.
// Экранирование + переносы строк для свободного текста в печатных формах
function _pe(v){
  if(v===null||v===undefined) return '';
  return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function _pt(v){ return _pe(v).trim().replace(/\n{3,}/g,'\n\n'); }
// Заголовок секции: сербский + русский в одну строку
function _pcLabel(sr,ru){ return `<div class="pc-sec-label">${sr}${ru&&!_prSR()?`<span class="pc-ru"> · ${ru}</span>`:''}</div>`; }
// Шапка документа
function _pcHeader(doctor,docType,numLine,date){
  return `<div class="pc-header">
      <div class="pc-doctor-sub">${_pe(doctor)} · Optometrista · Optika Ginter · Novi Sad</div>
      <div class="pc-meta">
        ${numLine?`<div class="pc-meta-num">${_pe(numLine)}</div>`:''}
        <div>${_pe(date)}</div>
      </div>
    </div>
    <div class="pc-title">${docType}</div>`;
}
// Таблица OD/OS
function _pcEyeTable(cols,od,os){
  // На печать — только заполненные колонки: колонка, пустая для обоих глаз, не выводится
  const filled = v => v!==null && v!==undefined && String(v).trim()!=='';
  const keep = cols.map((c,i)=>filled(od[i])||filled(os[i]));
  if (!keep.some(Boolean)) return '';
  od = od.map(v=>_T(v)); os = os.map(v=>_T(v));
  cols = cols.filter((c,i)=>keep[i]); od = od.filter((c,i)=>keep[i]); os = os.filter((c,i)=>keep[i]);
  // Фиксированная ширина колонок — Sph/Cyl/Ax выровнены во всех таблицах карты
  return `<table class="pc-table" style="width:${32+cols.length*66}pt">
      <colgroup><col class="c-eye">${cols.map(()=>`<col style="width:66pt">`).join('')}</colgroup>
      <tr><th></th>${cols.map(c=>`<th>${c}</th>`).join('')}</tr>
      <tr><td class="eye">OD</td>${od.map(v=>`<td>${_pe(v)}</td>`).join('')}</tr>
      <tr><td class="eye">OS</td>${os.map(v=>`<td>${_pe(v)}</td>`).join('')}</tr>
    </table>`;
}
function _pcKV(items){
  const f=items.map(i=>({...i,val:_T(i.val,i.label)})).filter(i=>i.val);
  if(!f.length) return '';
  return `<div class="pc-kv">${f.map(i=>`<span><b>${i.label}:</b> ${_pe(i.val)}</span>`).join('')}</div>`;
}
// Заключение: лёгкая разметка из шаблона (см. REC_BLOCKS в exam.js) → оформленный HTML.
// Старые заключения без разметки печатаются как обычный текст.
function _recsHtml(text){
  const lines=String(text||'').replace(/\r/g,'').split('\n');
  const hasMarkup=lines.some(l=>/^(## |• |- |\d\) |🇷🇸|⚠️)/.test(l.trim()));
  if(!hasMarkup) return `<div class="pc-recs">${_pt(text)}</div>`;
  const em=t=>_pe(t).replace(/(HYLO[- ][A-ZČĆŠĐŽ]+|Artelac[^,.;)]*)/g,'<b>$1</b>').replace(/→/g,'<span class="rc-arr">→</span>');
  let out='', list=[], steps=[];
  const flushList=()=>{ if(list.length){ out+=`<ul class="rc-list">${list.map(x=>`<li>${em(x)}</li>`).join('')}</ul>`; list=[]; } };
  const flushSteps=()=>{ if(steps.length){ out+=`<div class="rc-steps">${steps.map((x,i)=>`<div class="rc-step"><span class="rc-n">${i+1}</span>${em(x).replace(/\s*<span class="rc-arr">→<\/span>\s*/,'<br>')}</div>`).join('')}</div>`; steps=[]; } };
  const flush=()=>{ flushList(); flushSteps(); };
  lines.forEach(raw=>{
    const l=raw.trim();
    if(!l){ flush(); return; }
    let m;
    if(l.startsWith('## ')){ flush(); out+=`<div class="rc-h">${_pe(l.slice(3))}</div>`; }
    else if((m=l.match(/^[•\-]\s+(.*)$/))){ flushSteps(); list.push(m[1]); }
    else if((m=l.match(/^\d+\)\s+(.*)$/))){ flushList(); steps.push(m[1]); }
    else if(l.startsWith('🇷🇸')){ flush(); out+=`<div class="rc-box rc-sr">${em(l.replace(/^🇷🇸\s*/,''))}</div>`; }
    else if(l.startsWith('⚠️')){ flush(); out+=`<div class="rc-box rc-warn">${em(l.replace(/^⚠️\s*/,''))}</div>`; }
    else { flush(); out+=`<div class="rc-p">${em(l)}</div>`; }
  });
  flush();
  return `<div class="pc-recs2">${out}</div>`;
}
function _pcComment(v){ v=_T(v,'Комментарий'); return v?`<div class="pc-comment">${_pt(v)}</div>`:''; }

async function _buildPrintCard(examId) {
  const{data:e}=await db.from('examinations').select('*').eq('id',examId).single();
  const{data:p}=await db.from('patients').select('*').eq('id',e?.patient_id).single();
  const{data:sRows}=await db.from('settings').select('key,value').in('key',['doctor_name']);
  const s={}; (sRows||[]).forEach(r=>s[r.key]=r.value);
  const rx=f=>e?.[f]||'';
  const age=p?.dob?calcAge(p.dob):'';
  const hd=(fields)=>fields.some(f=>rx(f));
  const date=e?fmtExamDate(e):fmt(today());
  const doctor=s.doctor_name||'Ana Novoselova';

  const textSec=(sr,ru,val)=>(val=_T(val,ru))?`<div class="pc-sec">${_pcLabel(sr,ru)}<div class="pc-text">${_pt(val)}</div></div>`:'';

  const rxBlock=(title,titleRu,rows,shared,comment)=>{
    if(!rows.some(r=>r.v1||r.v2||r.v3||r.v4)) return '';
    const hasPrism = rows.some(r=>r.v4);
    const cols=['Sph','Cyl','Ax'].concat(hasPrism?['Prizma']:[]);
    const od=[rows[0].v1,rows[0].v2,rows[0].v3].concat(hasPrism?[rows[0].v4]:[]);
    const os=[rows[1].v1,rows[1].v2,rows[1].v3].concat(hasPrism?[rows[1].v4]:[]);
    return `<div class="pc-sec pc-rx">${_pcLabel(title,titleRu)}${_pcEyeTable(cols,od,os)}${_pcKV(shared)}${_pcComment(comment)}</div>`;
  };

  const anamnez = rx('general_diseases_notes')
    ? rx('general_diseases_notes').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('Диоптрии (со слов)')&&!x.startsWith('Примечания пациента'))
      // незаполненные строки шаблона («Аллергия:», «Первые очки - с:») на печать не выводим
      .filter(x=>!(/[:：]\s*$/.test(x) && (x.match(/:/g)||[]).length===1)).join('\n')
    : '';

  // Используемая коррекция — компактно текстом: «OD: −2.00 / −0.50 × 180 · PD 62 · ADD 1.00»
  const _eyeLine = (sph,cyl,ax,extra) => {
    const r = [sph||'', cyl ? (sph?' / ':'')+cyl+(ax?' × '+ax:'') : ''].join('');
    const parts = [r].concat(extra.filter(x=>x[1]).map(x=>x[0]+' '+x[1])).filter(Boolean);
    return parts.length ? parts.join(' · ') : '';
  };
  const ownVa = e?.clinical?.va_own_ou;
  const corrections = (e?.current_corrections?.length || ownVa) ? `<div class="pc-sec">
      ${_pcLabel('Korekcija u upotrebi','Используемая коррекция')}
      ${(e.current_corrections||[]).map(c=>{
        const isCL = c.type==='МКЛ';
        const od=_eyeLine(c.od_sph,c.od_cyl,c.od_ax, isCL?[['BC',c.bc],['DIA',c.dia]]:[['Prizma',c.od_prism],['PD',c.pd],['ADD',c.add]]);
        const os=_eyeLine(c.os_sph,c.os_cyl,c.os_ax, isCL?[]:[['Prizma',c.os_prism]]);
        const meta=[_T(c.lens_type,'Тип линз')?'Vrsta stakala: '+_T(c.lens_type,'Тип линз'):'', _T(c.cl_type,'Вид МКЛ')?'Vrsta KS: '+_T(c.cl_type,'Вид МКЛ'):''].filter(Boolean).join(' · ');
        return `<div class="pc-lines">
          <div class="pc-lines-t">${_pe(_T(c.type,'Коррекция')||'')}${_T(c.duration)?' · '+_pe(_T(c.duration,'Коррекция, сколько носит')):''}</div>
          ${od?`<div><b>OD:</b> ${_pe(_T(od,'OD'))}</div>`:''}${os?`<div><b>OS:</b> ${_pe(_T(os,'OS'))}</div>`:''}
          ${meta?`<div>${_pe(meta)}</div>`:''}${_T(c.note,'Коррекция, примечание')?`<div class="pc-lines-n">${_pt(_T(c.note))}</div>`:''}
        </div>`;}).join('')}
      ${ownVa?`<div class="pc-lines"><div><b>Visus OU u svojim naočarima:</b> ${_pe(_T(ownVa,'Visus OU в своих очках'))}</div></div>`:''}
    </div>` : '';

  const hasExamPrism = rx('exam_od_prism')||rx('exam_os_prism');
  const hasExam = hd(['exam_od_without','exam_os_without','exam_od_cosph','exam_os_cosph','exam_od_cyl','exam_os_cyl','exam_od_ax','exam_os_ax','exam_od_with','exam_os_with','exam_od_prism','exam_os_prism','exam_ou','exam_comment']) || !!e?.clinical?.va_ou_wo;
  const clin = keys => (typeof _clinPrintHtml==='function') ? _clinPrintHtml(e, keys) : '';
  const express = !!e?.express_pregled;
  let recs = '';

  const html=`<div class="print-card">
    ${_pcHeader(doctor,'Karton optometrijskog pregleda'+(express?' <span class="pc-express">Ekspres pregled</span>':''),'',date)}
    <div class="pc-patient-block">
      <div class="pc-patient-name">${_pe(_TN(p?.name)||'')}</div>
      <div class="pc-patient-sub">${[age!==''&&age!==null?age+' god.':'',p?.dob?'D.r. '+fmt(p.dob):'',p?.patient_code?'ID: '+_pe(p.patient_code):''].filter(Boolean).join(' · ')}</div>
    </div>
    ${textSec('Razlog dolaska','Причина обращения',rx('visit_reason'))}
    ${textSec('Tegobe','Жалобы',rx('complaints_notes'))}
    ${textSec('Bolesti oka','Глазные заболевания',rx('eye_diseases_notes'))}
    ${textSec('Poslednja poseta oftalmologu','Последний визит к офтальмологу',rx('last_ophthalmologist'))}
    ${textSec('Anamneza','Анамнез',anamnez)}
    ${corrections}
    ${hd(['refr_od_sph','refr_os_sph','refr_od_cyl','refr_os_cyl','refr_od_ax','refr_os_ax','refr_od_ave','refr_os_ave','refr_od_pd','refr_comment'])?`<div class="pc-sec">
      ${_pcLabel('Autorefraktometrija','Авторефрактометрия')}
      ${_pcEyeTable(['Sph','Cyl','Ax','R AVE'],[rx('refr_od_sph'),rx('refr_od_cyl'),rx('refr_od_ax'),rx('refr_od_ave')],[rx('refr_os_sph'),rx('refr_os_cyl'),rx('refr_os_ax'),rx('refr_os_ave')])}
      ${_pcKV([{label:'PD',val:rx('refr_od_pd')}])}
      ${_pcComment(rx('refr_comment'))}
    </div>`:''}
    ${clin(['kera'])}
    ${hasExam?`<div class="pc-sec">
      ${_pcLabel('Rezultati pregleda','Результаты обследования')}
      ${e?.clinical?.va_ou_wo?`<div class="pc-lines" style="margin-bottom:4pt"><div><b>Visus OU bez korekcije:</b> ${_pe(_T(e.clinical.va_ou_wo,'Visus OU без коррекции'))}</div></div>`:''}
      ${_pcEyeTable(
        ['Visus bez kor.','Sph','Cyl','Ax','Visus sa kor.'].concat(hasExamPrism?['Prizma']:[]),
        [rx('exam_od_without'),rx('exam_od_cosph'),rx('exam_od_cyl'),rx('exam_od_ax'),rx('exam_od_with')].concat(hasExamPrism?[rx('exam_od_prism')]:[]),
        [rx('exam_os_without'),rx('exam_os_cosph'),rx('exam_os_cyl'),rx('exam_os_ax'),rx('exam_os_with')].concat(hasExamPrism?[rx('exam_os_prism')]:[]))}
      ${_pcKV([{label:'Visus OU sa korekcijom',val:rx('exam_ou')}])}
      ${_pcComment(rx('exam_comment'))}
    </div>`:''}
    ${clin(['subj','bino','accom','extra'])}
    ${e?.clinical?.interim?`<div class="pc-interim"><b>Privremena korekcija za adaptaciju ${_prSR()?'':`<span class="pc-ru" style="color:#b45309">· Промежуточная коррекция</span>`}</b>Preporučuju se budžetska sočiva. Kontrolni pregled za 6–8 nedelja, zatim promena dioptrije ka punoj korekciji.${_prSR()?'':`<br><span style="color:#9a5a1e">Рекомендованы бюджетные линзы. Контроль через 6–8 недель, затем замена диоптрий в сторону полной коррекции.</span>`}</div>`:''}
    ${['far','comp','near'].concat(rxExtraList(e).map(x=>x.id)).map(k=>{
      // Рецепты на очки с назначением (основные + дополнительные) — rxGet в orders.js
      const r=rxGet(e,k); if(!r||!_rxDioptStr(e,k)) return '';
      const pv=x=>(x==null?'':String(x));
      return rxBlock('Parametri za izradu naočara '+rxPurposeLabel(r.purpose,false,'sr'),'Очки '+rxPurposeLabel(r.purpose,false,'ru'),
        [{v1:pv(r.od.sph),v2:pv(r.od.cyl),v3:pv(r.od.ax),v4:pv(r.od.prism)},{v1:pv(r.os.sph),v2:pv(r.os.cyl),v3:pv(r.os.ax),v4:pv(r.os.prism)}],
        [{label:'PD',val:pv(r.pd)},{label:r.addL,val:pv(r.add)}],
        pv(r.comment));
    }).join('')}
    ${hd(['rx_cl_od_sph','rx_cl_os_sph','rx_cl_od_cyl','rx_cl_os_cyl','rx_cl_od_bc','rx_cl_od_type'])?`<div class="pc-sec pc-rx">
      ${_pcLabel('Parametri za porudžbinu kontaktnih sočiva','Контактные линзы')}
      ${_pcEyeTable(['Sph','Cyl','Ax'],[rx('rx_cl_od_sph'),rx('rx_cl_od_cyl'),rx('rx_cl_od_ax')],[rx('rx_cl_os_sph'),rx('rx_cl_os_cyl'),rx('rx_cl_os_ax')])}
      ${_pcKV([{label:'BC',val:rx('rx_cl_od_bc')},{label:'DIA',val:rx('rx_cl_od_dia')},{label:'Preporučena KS',val:rx('rx_cl_od_type')}])}
      ${_pcComment(rx('rx_cl_comment'))}
    </div>`:''}
    ${(recs=_T(rx('recommendations'),'Заключение')||'').trim()?`<div class="pc-sec">
      ${_pcLabel('Preporuke i zaključak','Рекомендации и заключение')}
      ${_recsHtml(recs)}
    </div>`:''}
    ${e?.control_date?`<div class="pc-control"><span>Kontrolna poseta</span><b>${fmt(e.control_date)}</b></div>`:''}
    <div class="pc-footer">
      <div class="pc-note">Dokument je namenjen za izbor i izradu optičke korekcije (naočare / kontaktna sočiva). U slučaju bolesti oka, bolova ili naglog pogoršanja vida obratite se lekaru oftalmologu.</div>
    </div>
  </div>`;
  document.getElementById('print-area').innerHTML = html;
  return {e, p};
}

// ═══ PATIENT CARD PDF ═══
async function _buildPatientPrintCard(pid) {
  const [{data:p},{data:appts},{data:orders},{data:exams}] = await Promise.all([
    db.from('patients').select('*').eq('id',pid).single(),
    db.from('appointments').select('*').eq('patient_id',pid).is('deleted_at',null).order('date',{ascending:false}),
    db.from('orders').select('*').eq('patient_id',pid).is('deleted_at',null).order('order_date',{ascending:false,nullsFirst:false}).order('created_at',{ascending:false}),
    db.from('examinations').select('*').eq('patient_id',pid).is('deleted_at',null).order('exam_date',{ascending:false,nullsFirst:false}).order('created_at',{ascending:false})
  ]);
  if(!p) return null;
  const age = p.dob ? calcAge(p.dob) : '';
  const today_str = fmt(today());
  const st = v => v ? _pe((typeof STATUS_SR!=='undefined' && STATUS_SR[v]) || v) : '—';
  const money = v => (+v) ? fmtMoney(v).replace(' дин.',' din.') : '—';

  const apptRows = (appts||[]).map(a=>`
    <tr>
      <td>${fmt(a.date)}</td>
      <td>${a.time?a.time.substr(0,5):'—'}</td>
      <td>${_pe(a.appointment_number||'—')}</td>
      <td class="l">${_pe(a.type||'—')}</td>
      <td>${st(a.status)}</td>
      <td class="r">${money(a.consultation_price)}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="empty">Nema pregleda</td></tr>';

  const lastExam = (exams||[])[0];
  let examBlock = '';
  if(lastExam){
    const hasPrism = lastExam.rx_far_od_prism||lastExam.rx_far_os_prism;
    const hasRx = lastExam.rx_far_od_sph||lastExam.rx_far_os_sph||lastExam.rx_far_od_cyl||lastExam.rx_far_os_cyl;
    examBlock = `<div class="pc-sec">
      ${_pcLabel('Poslednji pregled — '+_pe('poseta br. '+(lastExam.visit_number||'—'))+', '+fmtExamDate(lastExam)+(lastExam.express_pregled?' · ekspres pregled':''),'')}
      ${hasRx?`<div class="pc-sub-title">Naočare za daljinu</div>`+_pcEyeTable(
        ['Sph','Cyl','Ax'].concat(hasPrism?['Prizma']:[]),
        [lastExam.rx_far_od_sph,lastExam.rx_far_od_cyl,lastExam.rx_far_od_ax].concat(hasPrism?[lastExam.rx_far_od_prism]:[]),
        [lastExam.rx_far_os_sph,lastExam.rx_far_os_cyl,lastExam.rx_far_os_ax].concat(hasPrism?[lastExam.rx_far_os_prism]:[])):''}
      ${lastExam.control_date?`<div class="pc-kv"><span><b>Kontrolna poseta:</b> ${fmt(lastExam.control_date)}</span></div>`:''}
    </div>`;
  }

  const orderRows = (orders||[]).map(o=>`
    <tr>
      <td>${fmtOrderDate(o)}</td>
      <td class="l">${_pe(o.type||'—')}</td>
      <td>${st(o.status)}</td>
      <td class="r">${money(orderTotal(o))}</td>
    </tr>`).join('') || '<tr><td colspan="4" class="empty">Nema porudžbina</td></tr>';

  const tg = p.telegram_username ? '@'+_pe(p.telegram_username.replace(/^@/,'')) : (p.telegram_chat_id ? 'povezan' : '—');

  const html = `<div class="print-card">
    ${_pcHeader('Ana Novoselova','Karton pacijenta','',today_str)}
    <div class="pc-patient-block">
      <div class="pc-patient-name">${_pe(p.name||'')}</div>
      <div class="pc-patient-sub">${[age!==''&&age!==null?age+' god.':'',p.dob?'D.r. '+fmt(p.dob):'',p.patient_code?'ID: '+_pe(p.patient_code):''].filter(Boolean).join(' · ')}</div>
    </div>
    <div class="pc-sec">
      ${_pcLabel('Kontakt podaci','')}
      <table class="pc-info">
        ${(()=>{ const items=[['Telefon',_pe(p.phone||'')],['Email',_pe(p.email||'')],['Telegram',tg==='—'?'':tg],['Izvor',_pe(p.source||'')],['Prva poseta',patientFirstVisit(p)?fmtFirstVisit(p):''],['U bazi od',p.created_at?fmt(p.created_at.split('T')[0]):'']].filter(i=>i[1]);
          const rows=[]; for(let i=0;i<items.length;i+=2){ const a=items[i], b=items[i+1]; rows.push(`<tr><td>${a[0]}</td><td>${a[1]}</td><td>${b?b[0]:''}</td><td>${b?b[1]:''}</td></tr>`); } return rows.join(''); })()}
      </table>
      ${p.notes?`<div class="pc-comment"><b>Napomene:</b> ${_pt(p.notes)}</div>`:''}
    </div>
    ${examBlock}
    ${(appts||[]).length?`<div class="pc-sec">
      ${_pcLabel('Istorija poseta','')}
      <table class="pc-table pc-list">
        <colgroup><col style="width:15%"><col style="width:10%"><col style="width:15%"><col><col style="width:14%"><col style="width:16%"></colgroup>
        <tr><th>Datum</th><th>Vreme</th><th>Broj</th><th class="l">Vrsta</th><th>Status</th><th class="r">Cena</th></tr>
        ${apptRows}
      </table>
    </div>`:''}
    ${(orders||[]).length?`<div class="pc-sec">
      ${_pcLabel('Porudžbine','')}
      <table class="pc-table pc-list">
        <colgroup><col style="width:15%"><col><col style="width:16%"><col style="width:18%"></colgroup>
        <tr><th>Datum</th><th class="l">Vrsta</th><th>Status</th><th class="r">Iznos</th></tr>
        ${orderRows}
      </table>
    </div>`:''}
    <div class="pc-footer">
      <div class="pc-note">Poverljivo. Samo za internu upotrebu Optike Ginter.</div>
    </div>
  </div>`;
  document.getElementById('print-area').innerHTML = html;
  return p;
}

// Печать в отдельном окне.
// @page margin:0 — браузер не печатает колонтитулы (URL, дату, заголовок, номера страниц).
// Поля страницы задаются вручную: слева/справа — padding body, сверху/снизу — повторяющиеся
// thead/tfoot-распорки, чтобы отступы были на КАЖДОЙ странице.
function _openPrintWindow(title, html) {
  const win = window.open('', '_blank', 'width=900,height=750');
  if(!win){ toast('Разрешите всплывающие окна для печати','error'); return; }
  win.document.write(`<!DOCTYPE html><html lang="sr-Latn"><head><meta charset="utf-8"><title>${_pe(title)}</title><style>
    @page{size:A4;margin:0}
    *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    html,body{margin:0;padding:0;background:#fff}
    body{padding:0 16mm}
    .pw{width:100%;border-collapse:collapse}
    .pw>thead>tr>td,.pw>tfoot>tr>td,.pw>tbody>tr>td{padding:0}
    .pw-top{height:14mm}.pw-bot{height:14mm}
    @media screen{body{padding:0 16mm;max-width:210mm;margin:0 auto;box-shadow:0 0 0 1px #e5e7eb}}

    .print-card{font-family:'Helvetica Neue',Arial,sans-serif;font-size:9.5pt;color:#1f2937;line-height:1.45;hyphens:auto;overflow-wrap:break-word}
    .pc-header{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:4pt;border-bottom:0.8pt solid #1B4F72}
    .pc-doctor{font-size:13pt;font-weight:700;color:#1B4F72}
    .pc-doctor-sub{font-size:8.5pt;color:#6b7280}
    .pc-meta{text-align:right;font-size:8.5pt;color:#4b5563}
    .pc-meta-num{font-size:10.5pt;font-weight:700;color:#1B4F72}
    .pc-title{font-size:14pt;font-weight:700;color:#111827;margin:12pt 0 8pt}
    .pc-patient-block{border:0.8pt solid #d1d9e2;border-radius:3pt;padding:7pt 9pt;margin-bottom:12pt}
    .pc-patient-name{font-size:12pt;font-weight:700;color:#111827}
    .pc-patient-sub{font-size:9pt;color:#4b5563;margin-top:2pt}

    .pc-sec{margin-bottom:11pt;break-inside:avoid;page-break-inside:avoid}
    .pc-sec-label{font-size:8pt;font-weight:700;color:#1B4F72;text-transform:uppercase;letter-spacing:.5pt;padding-bottom:3pt;margin-bottom:5pt;border-bottom:0.6pt solid #d1d9e2;break-after:avoid;page-break-after:avoid}
    .pc-ru{font-weight:400;color:#9ca3af;text-transform:none;letter-spacing:0}
    .pc-text{white-space:pre-line;font-size:9.5pt}
    .pc-text.muted{color:#9ca3af}
    .pc-sub{margin-bottom:7pt;break-inside:avoid;page-break-inside:avoid}
    .pc-sub:last-child{margin-bottom:0}
    .pc-sub-title{font-size:8.5pt;font-weight:700;color:#374151;margin-bottom:3pt}

    .pc-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.5pt;font-variant-numeric:tabular-nums}
    .pc-table col.c-eye{width:32pt}
    .pc-table th{padding:3pt 4pt;font-size:7.5pt;font-weight:700;color:#4b5563;text-align:center;background:#f1f5f9;border-bottom:0.8pt solid #cbd5e1}
    .pc-table td{padding:4pt 4pt;text-align:center;border-bottom:0.5pt solid #e5e7eb;vertical-align:top}
    .pc-table tr{break-inside:avoid;page-break-inside:avoid}
    .pc-table .eye{font-weight:700;color:#1B4F72;text-align:left;padding-left:6pt}
    .pc-table .l{text-align:left}.pc-table .r{text-align:right;padding-right:6pt}
    .pc-table .empty{color:#9ca3af;text-align:center}
    .pc-list td{font-size:9pt}

    .pc-info{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.5pt}
    .pc-info td{padding:2.5pt 0;vertical-align:top}
    .pc-info td:nth-child(odd){width:17%;color:#6b7280}
    .pc-info td:nth-child(even){width:33%}

    .pc-lines{font-size:9.5pt;line-height:1.5;margin:3pt 0 5pt}
    .pc-lines-t{font-weight:700;color:#374151}
    .pc-lines-n{color:#4b5563;white-space:pre-line}
    .pc-kv{display:flex;flex-wrap:wrap;gap:4pt 18pt;margin-top:5pt;font-size:9pt}
    .pc-comment{margin-top:5pt;font-size:9pt;color:#4b5563;white-space:pre-line}
    .pc-recs{border-left:2pt solid #1B4F72;padding:4pt 0 4pt 9pt;font-size:9.5pt;white-space:pre-line;line-height:1.55}
    .pc-recs2{font-size:9.5pt;line-height:1.5}
    .pc-recs2 .rc-h{font-size:10pt;font-weight:700;color:#1B4F72;margin:9pt 0 3pt;break-after:avoid;page-break-after:avoid}
    .pc-recs2 .rc-h:first-child{margin-top:0}
    .pc-recs2 .rc-p{margin:2pt 0}
    .pc-recs2 .rc-list{margin:2pt 0 2pt 0;padding-left:14pt}
    .pc-recs2 .rc-list li{margin:1.5pt 0}
    .pc-recs2 .rc-arr{color:#9ca3af;padding:0 2pt}
    .pc-recs2 .rc-steps{display:flex;flex-wrap:wrap;gap:4pt;margin:5pt 0;break-inside:avoid;page-break-inside:avoid}
    .pc-recs2 .rc-step{flex:1 1 0;min-width:70pt;border:0.8pt solid #c7d6e6;border-radius:3pt;padding:4pt 5pt;font-size:8.5pt;line-height:1.3;background:#f6f9fc}
    .pc-recs2 .rc-step:last-child{background:#e8f1fa;border-color:#1B4F72;font-weight:700}
    .pc-recs2 .rc-n{display:block;font-size:7.5pt;font-weight:700;color:#1B4F72;margin-bottom:1pt}
    .pc-recs2 .rc-box{border-radius:3pt;padding:4pt 7pt;margin:4pt 0;font-size:9pt;break-inside:avoid}
    .pc-recs2 .rc-sr{border:0.8pt solid #c7d6e6;background:#f6f9fc}
    .pc-recs2 .rc-sr::before{content:"Srpski · ";font-weight:700;color:#1B4F72}
    .pc-recs2 .rc-warn{border:0.8pt solid #f1c27d;background:#fff8ec}
    .pc-recs2 .rc-warn::before{content:"⚠ ";font-weight:700;color:#b45309}
    .pc-interim{border:1pt solid #b45309;border-radius:3pt;padding:6pt 9pt;margin-bottom:11pt;font-size:9.5pt;color:#7c3d0a;background:#fff8ec;break-inside:avoid}
    .pc-interim b{display:block;font-size:10pt;margin-bottom:2pt}
    .pc-express{display:inline-block;margin-left:8pt;padding:1.5pt 7pt;border:0.8pt solid #15803d;border-radius:8pt;font-size:8.5pt;font-weight:700;color:#15803d;vertical-align:middle;letter-spacing:.3pt}
    .pc-clin td:first-child{width:38%!important;padding-right:8pt}
    .pc-clin td{border-bottom:0.4pt solid #eef1f4}
    .pc-control{display:flex;justify-content:space-between;align-items:center;border:0.8pt solid #1B4F72;border-radius:3pt;padding:6pt 9pt;margin-bottom:11pt;font-size:10pt;color:#1B4F72;break-inside:avoid}
    .pc-footer{margin-top:14pt;padding-top:6pt;border-top:0.6pt solid #d1d9e2;display:flex;justify-content:space-between;align-items:flex-end;gap:20pt;break-inside:avoid;page-break-inside:avoid}
    .pc-note{font-size:7.5pt;color:#6b7280;line-height:1.4}
    .pc-sign{font-size:8.5pt;color:#374151;text-align:center;min-width:48mm}
    .pc-sign-line{border-top:0.6pt solid #6b7280;margin:22pt 0 2pt}
  </style></head><body><table class="pw"><thead><tr><td><div class="pw-top"></div></td></tr></thead><tfoot><tr><td><div class="pw-bot"></div></td></tr></tfoot><tbody><tr><td>${html}</td></tr></tbody></table></body></html>`);
  win.document.close();
  win.focus();
  setTimeout(()=>{ win.print(); },400);
}
