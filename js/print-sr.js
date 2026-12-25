// ═══ ПЕЧАТЬ КАРТЫ ОБСЛЕДОВАНИЯ НА СЕРБСКОМ (латиница) ═══
// Подключается после print.js. Русская печать не меняется: _T() и _TL() вне режима SR возвращают текст как есть.
// 1) стандартные фразы — словарь SR_DICT; 2) длительности, списки, «метка: значение» — разбором;
// 3) остальное — окно, где Анна вписывает перевод; он запоминается в таблице sr_phrases (ru → sr) и дальше подставляется сам.
// Строка без перевода на сербском листе не печатается (окно об этом предупреждает).
let _pr = null;                       // состояние печати SR: {miss:Map, used:Map, mem:Map}; null — обычная печать
const _prSR = () => !!_pr;
const _CYR = /[А-Яа-яЁё]/;
const _srKey = s => String(s).trim().replace(/\s+/g,' ').replace(/[.:;,\s]+$/,'').toLowerCase().replace(/ё/g,'е');

const SR_DICT_RAW = {
  // ── заключение: текущие блоки ──
  'Наблюдение':'Praćenje',
  'Контроль остроты зрения через 12 месяцев (или через 6 / 3 мес. — по назначению).':'Kontrola vidne oštrine za 12 meseci (ili za 6 / 3 meseca — po preporuci).',
  'Контроль остроты зрения через 12 месяцев.':'Kontrola vidne oštrine za 12 meseci.',
  'Контроль остроты зрения через 1 год / 6 мес. / 3 мес.':'Kontrola vidne oštrine za godinu dana / 6 meseci / 3 meseca.',
  'Контроль остроты зрения через 1 год.':'Kontrola vidne oštrine za godinu dana.',
  'Контроль остроты зрения через 6 мес.':'Kontrola vidne oštrine za 6 meseci.',
  'Контроль остроты зрения через 3 мес.':'Kontrola vidne oštrine za 3 meseca.',
  'Контроль остроты зрения через 1 мес.':'Kontrola vidne oštrine za mesec dana.',
  'Плановый осмотр офтальмолога — 1 раз в год.':'Redovan pregled kod oftalmologa — jednom godišnje.',
  'Плановый осмотр врача-офтальмолога 1 р/год.':'Redovan pregled kod lekara oftalmologa — jednom godišnje.',
  'Гигиена зрения при работе с экраном':'Higijena vida pri radu za ekranom',
  'Правило 20-20-20: каждые 20 минут — 20 секунд смотреть вдаль (от 6 метров).':'Pravilo 20-20-20: na svakih 20 minuta gledajte u daljinu (najmanje 6 metara) 20 sekundi.',
  'Моргать чаще и полностью: за экраном мы моргаем намного реже, глаза пересыхают.':'Trepćite češće i potpuno: ispred ekrana trepćemo znatno ređe, pa se oči isušuju.',
  'Экран — на расстоянии вытянутой руки, верхний край чуть ниже уровня глаз.':'Ekran držite na udaljenosti ispružene ruke, gornja ivica malo ispod nivoa očiju.',
  'Хорошее общее освещение, без бликов на экране; не работать в темноте.':'Dobro opšte osvetljenje, bez odsjaja na ekranu; ne radite u mraku.',
  'Вечером — тёплые тона экрана (ночной режим).':'Uveče uključite tople tonove ekrana (noćni režim).',
  'Влажность воздуха в помещении 40–60%.':'Vlažnost vazduha u prostoriji 40–60%.',
  'Каждые 2 часа — короткая разминка для шеи и плеч.':'Na svaka 2 sata — kratke vežbe za vrat i ramena.',
  'Увлажняющие капли':'Kapi za vlaženje očiju',
  'По 1 капле в каждый глаз 3–4 раза в день, при сухости — чаще. Все капли ниже без консервантов.':'Po 1 kap u svako oko 3–4 puta dnevno, kod suvoće češće. Sve navedene kapi su bez konzervansa.',
  'Лёгкая усталость и раздражение к вечеру → HYLO FRESH':'Blagi zamor i iritacija očiju pred veče → HYLO FRESH',
  'Сухость, жжение, «песок» в глазах, долгая работа за экраном → HYLO-COMOD (можно капать прямо поверх контактных линз)':'Suvoća, peckanje, osećaj peska u očima, dugotrajan rad za ekranom → HYLO-COMOD (može se ukapavati i preko kontaktnih sočiva)',
  'Сильная постоянная сухость, после операций на глазах → HYLO-GEL (лучше без линз или на ночь)':'Jaka i stalna suvoća, posle operacija oka → HYLO-GEL (najbolje bez sočiva ili pred spavanje)',
  'Сухость вместе с аллергией, зудом → HYLO-DUAL':'Suvoća uz alergiju i svrab → HYLO-DUAL',
  'С контактными линзами (кроме HYLO-COMOD) — капать не раньше чем через 30 минут после надевания.':'Uz kontaktna sočiva (osim HYLO-COMOD) kapi ukapavajte najranije 30 minuta nakon stavljanja sočiva.',
  'Когда срочно к врачу':'Kada se hitno javiti lekaru',
  'При резком ухудшении зрения, покраснении, боли или воспалении глаз — обратитесь к врачу-офтальмологу.':'U slučaju naglog pogoršanja vida, crvenila, bola ili upale oka obratite se lekaru oftalmologu.',
  'Адаптация к новым очкам':'Privikavanje na nove naočare',
  'В первые дни нормально: лёгкое головокружение, «наклон» пола, искажение формы предметов, усталость глаз.':'Prvih dana su uobičajeni: blaga vrtoglavica, utisak da je pod nagnut, izobličen oblik predmeta, zamor očiju.',
  'Надевайте очки утром, сразу после пробуждения.':'Naočare stavite ujutru, odmah nakon buđenja.',
  'Если носить весь день сразу тяжело — привыкайте по схеме ниже. Вся схема проходится за один день, шаги идут друг за другом (это не «по шагу в день»):':'Ako vam je teško da ih odmah nosite ceo dan, privikavajte se po šemi u nastavku. Cela šema se prolazi u jednom danu, korak za korakom (ne jedan korak dnevno):',
  'Наденьте очки на 15 минут, потом снимите и отдохните 5 минут':'Nosite naočare 15 minuta, zatim ih skinite i odmorite 5 minuta',
  'Снова наденьте на 20 минут, отдохните 5 минут':'Ponovo ih nosite 20 minuta, odmorite 5 minuta',
  'Наденьте на 25 минут, отдохните 5 минут':'Nosite ih 25 minuta, odmorite 5 minuta',
  'Наденьте на 35 минут, отдохните 5 минут':'Nosite ih 35 minuta, odmorite 5 minuta',
  'Дальше носите очки, не снимая, до вечера':'Zatim nosite naočare bez skidanja do večeri',
  'Вся схема занимает около двух часов. Если на каком-то шаге стало тяжело — снимите очки, а на следующее утро начните схему с этого шага.':'Cela šema traje oko dva sata. Ako vam na nekom koraku postane teško, skinite naočare, a sledećeg jutra nastavite od tog koraka.',
  'Старые очки не надевайте — это затягивает привыкание.':'Ne nosite stare naočare — to produžava privikavanje.',
  'Обычно адаптация занимает до 2 недель. Если дискомфорт сохраняется дольше — напишите @AnnaNvslv, назначим бесплатный контрольный визит.':'Privikavanje obično traje do 2 nedelje. Ako nelagodnost potraje duže, pišite na Telegram @AnnaNvslv — zakazaćemo besplatan kontrolni pregled.',
  'Промежуточная коррекция':'Privremena korekcija',
  'Эти очки — промежуточный этап: переходим к полной коррекции постепенно, чтобы привыкание было комфортным.':'Ove naočare su prelazna faza: na punu korekciju prelazimo postepeno, da bi privikavanje bilo prijatno.',
  'Рекомендуем бюджетные линзы — через 6–8 недель диоптрии будут изменены.':'Preporučujemo povoljnija stakla — za 6–8 nedelja dioptrija će biti promenjena.',
  'Контрольный визит через 6–8 недель (бесплатно, 30 минут): проверим адаптацию и подберём следующий шаг. Telegram-бот напомнит и пришлёт ссылку на запись.':'Kontrolni pregled za 6–8 nedelja (besplatno, 30 minuta): proverićemo privikavanje i odrediti sledeći korak. Podsetnik i link za zakazivanje stižu preko Telegram bota.',
  'Режим ношения очков':'Režim nošenja naočara',
  'Рекомендовано ношение очков на постоянной основе.':'Preporučuje se stalno nošenje naočara.',
  'Рекомендовано ношение очков для дали.':'Preporučuje se nošenje naočara za daljinu.',
  'Рекомендовано ношение очков отдельно для работы за компьютером.':'Preporučuju se posebne naočare za rad za računarom.',
  'Рекомендовано ношение очков для близи.':'Preporučuje se nošenje naočara za blizinu.',
  'Осмотр офтальмолога':'Pregled kod oftalmologa',
  'Рекомендован осмотр офтальмолога.':'Preporučuje se pregled kod oftalmologa.',
  'Рекомендован осмотр врача-офтальмолога.':'Preporučuje se pregled kod lekara oftalmologa.',
  'Рекомендован осмотр офтальмолога для проведения обследования в условиях циклоплегии.':'Preporučuje se pregled kod oftalmologa radi ispitivanja u cikloplegiji.',
  // ── заключение: прежние шаблоны ──
  'Рекомендовано соблюдение гигиены зрения при работе за компьютером/телефоном:':'Preporučuje se higijena vida pri radu za računarom i telefonom:',
  'Следить за правильным положением тела, делать разминку для шеи каждые 2 часа.':'Pazite na pravilan položaj tela, na svaka 2 sata radite vežbe za vrat.',
  'Правило 20-20-20: каждые 20 минут смотреть вдаль (~6 м) в течение 20 секунд.':'Pravilo 20-20-20: na svakih 20 minuta gledajte u daljinu (~6 m) 20 sekundi.',
  'Увлажнение помещения 40–60%.':'Vlažnost vazduha u prostoriji 40–60%.',
  'Работать в хорошо освещённом помещении.':'Radite u dobro osvetljenoj prostoriji.',
  'Установить на мониторе режим «Тёплые тона» (снижение синего спектра).':'Na monitoru uključite režim toplih tonova (smanjenje plave svetlosti).',
  'Утром, проснувшись, надеть очки.':'Naočare stavite ujutru, čim se probudite.',
  'Старые очки не использовать!':'Ne koristite stare naočare!',
  'Привыкать каждый день, начиная с той длительности, на которой остановились.':'Privikavajte se svakog dana, počev od trajanja na kojem ste stali.',
  'При появлении дискомфорта в новых очках (слабое головокружение, непривычные и слабые болевые ощущения в глазах и голове) перейти к схеме адаптации к очкам:':'Ako osetite nelagodnost u novim naočarima (blaga vrtoglavica, neuobičajen osećaj ili blag bol u očima i glavi), pređite na šemu privikavanja:',
  '15 мин. в очках / 5 мин. без очков →':'15 min. sa naočarima / 5 min. bez naočara →',
  '20 мин. в очках / 5 мин. без очков →':'20 min. sa naočarima / 5 min. bez naočara →',
  '25 мин. в очках / 5 мин. без очков →':'25 min. sa naočarima / 5 min. bez naočara →',
  '35 мин. в очках / 5 мин. без очков →':'35 min. sa naočarima / 5 min. bez naočara →',
  'Адаптация может длиться до 2 недель.':'Privikavanje može trajati do 2 nedelje.',
  'При сохранении дискомфорта через 2 недели — контрольный приём (напишите @AnnaNvslv)':'Ako nelagodnost potraje i posle 2 nedelje — kontrolni pregled (pišite na Telegram @AnnaNvslv)',
  'Увлажняющие капли с гиалуроновой кислотой: по 1 капле в каждый глаз каждые 3 часа.':'Kapi za vlaženje očiju sa hijaluronskom kiselinom: po 1 kap u svako oko na svaka 3 sata.',
  'Увлажняющие капли с гиалуроновой кислотой: по 1 капле в каждый глаз каждые 3 часа (KAPI ZA OČI Artelac Splash MDO (0.24%), Hylo Comod (0.1%) — подходит для закапывания прямо поверх контактных линз. При более выраженной сухости, жжении, покраснении глаз: Hylo Forte).':'Kapi za vlaženje očiju sa hijaluronskom kiselinom: po 1 kap u svako oko na svaka 3 sata (Artelac Splash MDO (0.24%), Hylo Comod (0.1%) — može se ukapavati i preko kontaktnih sočiva. Kod izraženije suvoće, peckanja i crvenila očiju: Hylo Forte).',
  'Покраснение, боль, выделения или резкое ухудшение зрения — это не к каплям: срочно к офтальмологу.':'Crvenilo, bol, sekret ili naglo pogoršanje vida ne lečite kapima: hitno se javite oftalmologu.',
  'Надевайте очки утром сразу после пробуждения. Если дискомфортно — привыкайте по шагам, каждый день начиная с того шага, на котором остановились:':'Naočare stavite ujutru, odmah nakon buđenja. Ako vam je neprijatno, privikavajte se po koracima, svakog dana od koraka na kojem ste stali:',
  '15 мин в очках → 5 мин отдыха':'15 min sa naočarima → 5 min odmora',
  '20 мин в очках → 5 мин отдыха':'20 min sa naočarima → 5 min odmora',
  '25 мин в очках → 5 мин отдыха':'25 min sa naočarima → 5 min odmora',
  '35 мин в очках → 5 мин отдыха':'35 min sa naočarima → 5 min odmora',
  'Очки весь день':'Naočare ceo dan',
  // ── анкета: причина, жалобы, заболевания, нагрузка ──
  'Плановая проверка зрения':'Redovna kontrola vida','Хочу проверить зрение':'Kontrola vida',
  'Подбор очков':'Izbor naočara','Подбор очков для дали':'Izbor naočara za daljinu','Подбор очков для близи/работы':'Izbor naočara za blizinu/rad',
  'Подбор очков с прогрессивными линзами':'Izbor naočara sa progresivnim staklima',
  'Нужны новые очки (старые не подходят/сломались/потерялись)':'Potrebne su nove naočare (stare ne odgovaraju / slomljene / izgubljene)',
  'Подбор контактных линз':'Izbor kontaktnih sočiva','Подбор КЛ с обучением':'Izbor kontaktnih sočiva sa obukom',
  'Сложности с адаптацией к очкам/КЛ':'Teškoće u privikavanju na naočare/kontaktna sočiva',
  'Консультация по гигиене зрения и ношению очков/КЛ':'Savetovanje o higijeni vida i nošenju naočara/kontaktnih sočiva',
  'Нет выраженных жалоб':'Bez izraženih tegoba','Жалоб нет':'Bez tegoba','Снижение остроты зрения вдаль':'Slabiji vid na daljinu','Снижение остроты зрения вблизи':'Slabiji vid na blizinu',
  'Усталость глаз':'Zamor očiju','Двоение':'Dvoslike','Дискомфорт в очках':'Nelagodnost u naočarima',
  'Головная боль':'Glavobolja','Головные боли':'Glavobolje','Сухость глаз':'Suvoća očiju','Жжение':'Peckanje','Зуд':'Svrab','Слезотечение':'Suzenje','Покраснение глаз':'Crvenilo očiju','Повышенная светочувствительность':'Povećana osetljivost na svetlost',
  'Нет заболеваний':'Nema oboljenja','Операции на глазах (LASIK, PRK, замена хрусталика)':'Operacije oka (LASIK, PRK, zamena sočiva)',
  'Глаукома':'Glaukom','Катаракта':'Katarakta','Кератоконус':'Keratokonus','Амблиопия':'Ambliopija','Косоглазие':'Strabizam','Миопия':'Miopija','Гиперметропия':'Hipermetropija','Астигматизм':'Astigmatizam','Пресбиопия':'Prezbiopija',
  'Работа за монитором более 5–6 часов':'Rad za monitorom više od 5–6 sati','Работа за монитором более 6 часов':'Rad za monitorom više od 6 sati',
  'Частое использование смартфона':'Često korišćenje pametnog telefona','компьютер':'računar','работа за компьютером':'rad za računarom',
  // ── анамнез: метки и короткие ответы ──
  'Травмы головы':'Povrede glave','Травмы глаз':'Povrede oka','Арт. давление':'Krvni pritisak','ЩЖ':'Štitna žlezda','Диабет/преддиабет':'Dijabetes/predijabetes','Аллергия':'Alergije','Наследственность':'Nasledne bolesti',
  'Характер зрительной нагрузки':'Vizuelno opterećenje','Первые очки - с':'Prve naočare','Зрение начало портиться с':'Vid počeo da slabi',
  'нет':'nema','да':'da','есть':'da','сезонные':'sezonske','сезонная':'sezonska','не носит':'ne nosi','не помнит':'ne seća se','в детстве':'u detinjstvu','с детства':'od detinjstva',
  'пониженное':'snižen','повышенное':'povišen','норма':'uredno','мама':'majka','отец':'otac','папа':'otac','мама миопия':'majka — miopija','отец миопия':'otac — miopija',
  // ── используемая коррекция ──
  'Очки для дали':'Naočare za daljinu','Очки для компьютера':'Naočare za računar','Очки для близи':'Naočare za blizinu','Прогрессивные очки':'Progresivne naočare','Очки постоянного ношения':'Naočare za stalno nošenje','МКЛ':'Meka kontaktna sočiva',
  // ── клинические тесты: списки ──
  'равно':'jednako','красный ярче':'crveno jasnije','зелёный ярче':'zeleno jasnije','не определён':'nije određeno',
  'бинокулярное (4)':'binokularni vid (4)','одновременное (5)':'simultani vid (5)','подавление OD (3 зел.)':'supresija OD (3 zelene)','подавление OS (2 крас.)':'supresija OS (2 crvene)',
  'орто':'orto','в полном объёме':'u punom obimu','D=S, живые':'D=S, uredne','комфортно':'prijatno',
};
// Подписи колонок клинических таблиц
const SR_LABELS = {'R1 мм / D':'R1 mm / D','R2 мм / D':'R2 mm / D','HVID мм':'HVID mm','без корр.':'bez kor.','с корр.':'sa kor.','результат':'rezultat','горизонт.':'horizont.','вертик.':'vertik.',
  'Объём, D (push-up)':'Amplituda, D (push-up)','Гибкость ±2.00, цикл/мин':'Fleksibilnost ±2.00, cikl/min','Lag (MEM / КЦ), D':'Lag (MEM / KC), D'};
const SR_DICT = new Map(Object.entries(SR_DICT_RAW).map(([k,v]) => [_srKey(k), v]));

function _srYears(n) { const x = +String(n).split(/[-–]/).pop().replace(',', '.'); return !Number.isInteger(x) ? 'godine' : (x%10===1 && x%100!==11) ? 'godinu' : (x%10>=2 && x%10<=4 && (x%100<12 || x%100>14)) ? 'godine' : 'godina'; }
function _srMonths(n) { const x = +String(n).split(/[-–]/).pop(); return x === 1 ? 'mesec' : (x >= 2 && x <= 4) ? 'meseca' : 'meseci'; }
// Длительности и даты: «2,5 года», «6 мес», «10 лет назад», «1 г.н.», «2021 г.», «с 9 лет»
function _srTime(s, label) {
  let m;
  const N = '(\\d+(?:[.,]\\d+)?(?:\\s*[-–]\\s*\\d+)?)';
  if ((m = s.match(/^(?:в\s+|с\s+)?(\d{4})\s*(?:г\.?|года?|год)?$/i)) && +m[1] > 1900) return m[1]+'.';
  if ((m = s.match(new RegExp('^'+N+'\\s*(?:лет|года?|год|г\\.?)\\s*(?:назад|н\\.?)$', 'i')))) return 'pre '+m[1]+' '+_srYears(m[1]);
  if ((m = s.match(new RegExp('^'+N+'\\s*мес(?:яц(?:а|ев)?)?\\.?\\s*(?:назад|н\\.?)$', 'i')))) return 'pre '+m[1]+' '+_srMonths(m[1]);
  if ((m = s.match(new RegExp('^(с\\s+)?'+N+'\\s*(?:лет|года?|год)$', 'i')))) return (m[1] || /начало портиться|первые очки/.test(label||'')) ? 'od '+m[2]+'. godine života' : m[2]+' '+(_srYears(m[2]) === 'godinu' ? 'godina' : _srYears(m[2]));
  if ((m = s.match(new RegExp('^'+N+'\\s*мес(?:яц(?:а|ев)?)?\\.?$', 'i')))) return m[1]+' '+_srMonths(m[1]);
  return null;
}
// Перевод фразы без разбора → строка или null
function _srPhrase(s, label) {
  if (!_CYR.test(s)) return s;
  const k = _srKey(s);
  if (_pr.mem.has(k)) { _pr.used.set(k, {ru:s, sr:_pr.mem.get(k)}); return _pr.mem.get(k); }
  if (SR_DICT.has(k)) return SR_DICT.get(k);
  return _srTime(s.replace(/[.\s]+$/, m => /г\.?$|н\.?$|мес\.?$/.test(s.trim()) ? '.' : '').trim(), label);
}
const _srCap = (src, out) => out && /^[А-ЯЁA-Z«]/.test(src) ? out.charAt(0).toUpperCase()+out.slice(1) : out;
function _srLine(s, ctx, label) {
  s = s.trim(); if (!s) return '';
  let r = _srPhrase(s, label);
  if (r !== null) return _srCap(s, r);
  // «Арт. давление: N, ЩЖ: N, Диабет: нет» — несколько меток в строке
  const seg = s.split(/,\s*(?=[^,:;]{2,30}:)/);
  if (seg.length > 1) return seg.map(x => _srLine(x, ctx)).filter(Boolean).join(', ');
  const m = s.match(/^([^:]{2,40}):\s*(.*)$/);
  if (m && SR_DICT.has(_srKey(m[1]))) {
    if (!m[2].trim() || /^[-–—]$/.test(m[2].trim())) return '';
    const val = _srLine(m[2], (ctx ? ctx+' · ' : '')+m[1].trim(), _srKey(m[1]));
    return val ? SR_DICT.get(_srKey(m[1]))+': '+val : '';
  }
  // Список стандартных вариантов («Плановая проверка зрения, Подбор очков…»): разбираем, если знаем хотя бы один
  const parts = s.split(/\s*[;,]\s+/).filter(Boolean);
  if (parts.length > 1) {
    const tr = parts.map(p => _srPhrase(p));
    if (tr.some((x, i) => x !== null && _CYR.test(parts[i]))) {
      return parts.map((p, i) => { if (tr[i] === null) { _srMiss(p, ctx); return ''; } return _srCap(p, tr[i]); }).filter(Boolean).join(', ');
    }
  }
  _srMiss(s, ctx); return '';
}
function _srMiss(s, ctx) { const k = _srKey(s); if (!_pr.miss.has(k)) _pr.miss.set(k, {ru:s.trim(), ctx:ctx||''}); }
// Свободный текст: построчно, маркеры («## », «• », «1) », «⚠️ ») сохраняются
function _T(v, ctx) {
  if (!_pr || v === null || v === undefined || !_CYR.test(String(v))) return v;
  return String(v).replace(/\r/g,'').split('\n').map(raw => {
    const l = raw.trim(); if (!l) return '';
    if (l.startsWith('🇷🇸')) return null;      // подсказка «что сказать в аптеке» нужна только на русском листе
    const m = l.match(/^(##\s+|[•\-]\s+|\d+\)\s+|⚠️\s*)?(.*)$/);
    const r = _srLine(m[2], ctx);
    return r ? (m[1]||'')+r : null;
  }).filter(x => x !== null).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
function _TL(l) { return _pr ? (SR_LABELS[l] || l) : l; }
// Имя: Иванова Мария → Ivanova Marija (можно поправить в окне)
function _srTranslit(s) {
  const M = {а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'jo',ж:'ž',з:'z',и:'i',й:'j',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'č',ш:'š',щ:'šč',ъ:'',ы:'i',ь:'',э:'e',ю:'ju',я:'ja'};
  return String(s).replace(/[А-Яа-яЁё]/g, c => { const l = c.toLowerCase(), r = M[l]; return c === l ? r : r.charAt(0).toUpperCase()+r.slice(1); });
}
const _nameKey = n => '@имя: '+_srKey(n);
function _TN(name) {
  if (!_pr || !_CYR.test(name||'')) return name;
  return _pr.mem.get(_nameKey(name)) || _srTranslit(name);
}

async function printExamSR(examId) {
  const {data, error} = await db.from('sr_phrases').select('ru,sr');
  if (error) { toast(t('error')+': '+error.message, 'error'); return; }
  const mem = new Map((data||[]).map(r => [r.ru, r.sr]));
  const build = async () => { _pr = {mem, miss:new Map(), used:new Map()}; try { const r = await _buildPrintCard(examId); return {...r, st:_pr, html:document.getElementById('print-area').innerHTML}; } finally { _pr = null; } };
  let b = await build();
  const name = b.p && b.p.name || '', askName = _CYR.test(name) && !mem.has(_nameKey(name));
  if (b.st.miss.size || askName) {
    const add = await _srWindow(b.st, askName ? {ru:name, sr:_srTranslit(name)} : null);
    if (!add) return;
    if (add.length) {
      const {error:e2} = await db.from('sr_phrases').upsert(add.map(x => ({...x, updated_at:new Date().toISOString()})), {onConflict:'ru'});
      if (e2) toast(t('error')+': '+e2.message, 'error');
      add.forEach(x => mem.set(x.ru, x.sr));
    }
    b = await build();
  }
  _openPrintWindow('Karton optometrijskog pregleda — '+(mem.get(_nameKey(name)) || _srTranslit(name))+' — '+(b.e ? fmtExamDate(b.e) : fmt(today())), b.html);
}
// Окно: чего нет в словаре и памяти. → [{ru: ключ, sr}] или null (отмена)
function _srWindow(st, nm) {
  return new Promise(resolve => {
    const rows = [];
    if (nm) rows.push({key:_nameKey(nm.ru), ru:nm.ru, ctx:'Имя пациента', sr:nm.sr});
    st.miss.forEach((v, k) => rows.push({key:k, ru:v.ru, ctx:v.ctx, sr:''}));
    const old = []; st.used.forEach((v, k) => old.push({key:k, ru:v.ru, ctx:'', sr:v.sr}));
    const all = rows.concat(old);
    const row = (r, i) => '<div class="srw-r"><label for="srw-'+i+'">'+(r.ctx ? '<span>'+_escH(r.ctx)+':</span> ' : '')+_escH(r.ru)+'</label><textarea id="srw-'+i+'" data-i="'+i+'" rows="'+(r.ru.length > 70 ? 3 : 1)+'" lang="sr-Latn" placeholder="по-сербски, латиницей">'+_escH(r.sr)+'</textarea></div>';
    const w = document.createElement('div'); w.className = 'pay-confirm';
    w.innerHTML = '<div class="pay-confirm-box cm-box srw"><div class="cm-head"><b>Печать на сербском: впишите перевод</b></div>'+
      '<div class="text-sm text-m">Стандартные фразы уже переведены. Перевод запомнится и дальше подставится сам.</div>'+
      '<div class="srw-list">'+rows.map(row).join('')+
        (old.length ? '<details><summary>Ваши прежние переводы в этой карте ('+old.length+')</summary>'+old.map((r, i) => row(r, rows.length+i)).join('')+'</details>' : '')+'</div>'+
      '<div class="srw-warn" aria-live="polite"></div>'+
      '<div class="cm-btns"><button class="btn btn-ghost" data-r="0">'+t('cancel')+'</button><button class="btn btn-accent" data-r="1">Сохранить и печатать</button></div></div>';
    const val = i => w.querySelector('#srw-'+i).value.trim(), warn = w.querySelector('.srw-warn');
    const upd = () => {
      const cyr = all.some((_, i) => _CYR.test(val(i))), empty = rows.filter((_, i) => !val(i)).length;
      warn.textContent = cyr ? 'В переводе остались русские буквы — нужна латиница.' : empty ? 'Без перевода строк: '+empty+'. На листе их не будет.' : '';
      return !cyr;
    };
    w.addEventListener('input', upd); upd();
    w.addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      if (b.dataset.r === '0') { w.remove(); resolve(null); return; }
      if (!upd()) return;
      const out = all.map((r, i) => ({ru:r.key, sr:val(i), was:mem0(r)})).filter(x => x.sr && x.sr !== x.was).map(({ru, sr}) => ({ru, sr}));
      w.remove(); resolve(out);
    });
    const mem0 = r => st.mem.get(r.key);
    document.body.appendChild(w); const f = w.querySelector('textarea'); if (f) f.focus();
  });
}
