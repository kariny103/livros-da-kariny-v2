'use strict';
/* =========================================================
   Livros da Kariny — organizar e ler PDFs e EPUBs
   ========================================================= */
pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';

const COLORS = [
  { id: 'amarelo', hex: '#ffd84d', name: 'Amarelo' },
  { id: 'verde', hex: '#7ee081', name: 'Verde' },
  { id: 'azul', hex: '#6ec6ff', name: 'Azul' },
  { id: 'rosa', hex: '#ff8fc8', name: 'Rosa' },
  { id: 'laranja', hex: '#ffae57', name: 'Laranja' },
  { id: 'roxo', hex: '#b79cff', name: 'Roxo' },
];
const colorHex = id => (COLORS.find(c => c.id === id) || COLORS[0]).hex;
const STATUS_LABEL = { unread: 'Não lido', reading: 'Lendo', read: 'Lido', abandoned: 'Abandonado' };

/* categorias (gêneros) de livros */
const CATEGORIES = [
  'Romance', 'Drama', 'Fantasia', 'Ficção científica', 'Suspense', 'Terror',
  'Policial', 'Poesia', 'Clássicos', 'Quadrinhos', 'Biografias', 'Acadêmicos',
];
const ALL_CATS = CATEGORIES;
let catFilter = ''; // '' = todas · '__none' = sem categoria
const customCats = () => [...new Set(state.books.map(b => b.category).filter(c => c && !ALL_CATS.includes(c)))].sort((a, b) => a.localeCompare(b, 'pt'));

/* caixa de seleção de categoria (com opção de digitar uma nova) */
function catPickerHTML(current) {
  const opt = c => `<option value="${esc(c)}"${c === current ? ' selected' : ''}>${esc(c)}</option>`;
  const custom = customCats();
  return `<select id="eCat" style="width:100%">
      <option value=""${current ? '' : ' selected'}>— Sem categoria —</option>
      ${CATEGORIES.map(opt).join('')}
      ${custom.length ? `<optgroup label="Minhas categorias">${custom.map(opt).join('')}</optgroup>` : ''}
      <option value="__new">➕ Outra (digitar uma nova)…</option>
    </select>
    <input type="text" id="eCatNew" class="hidden" placeholder="Nome da nova categoria" style="width:100%;margin-top:6px">`;
}
function wireCatPicker(m) {
  const sel = m.querySelector('#eCat'), inp = m.querySelector('#eCatNew');
  sel.onchange = () => { inp.classList.toggle('hidden', sel.value !== '__new'); if (sel.value === '__new') inp.focus(); };
  return old => sel.value === '__new' ? (inp.value.trim() || old || '') : sel.value;
}
function chooseCategory(b) {
  const m = modal(`<h2>🏷 Categoria</h2>
    <p class="muted" style="margin-top:0">${esc(b.title)}</p>
    ${catPickerHTML(b.category || '')}
    <div class="actions"><button data-a="no">Cancelar</button><button class="primary" data-a="ok">Salvar</button></div>`);
  const get = wireCatPicker(m);
  m.querySelector('[data-a=no]').onclick = closeModal;
  m.querySelector('[data-a=ok]').onclick = () => { b.category = get(b.category); closeModal(); save(); render(); };
}

/* lista de categorias no filtro (só as que têm livros) */
function renderCatFilter() {
  const bar = $('#catBar'); if (!bar) return;
  const count = {}; let none = 0;
  state.books.forEach(b => { if (b.category) count[b.category] = (count[b.category] || 0) + 1; else none++; });
  const custom = Object.keys(count).filter(c => !ALL_CATS.includes(c)).sort((a, b) => a.localeCompare(b, 'pt'));
  if (catFilter === '__none' ? !none : catFilter && !ALL_CATS.includes(catFilter) && !count[catFilter]) catFilter = '';
  const chip = (v, t, n) => `<button data-cat="${esc(v)}" class="${v === catFilter ? 'active' : ''}">${esc(t)} <span>${n}</span></button>`;
  bar.innerHTML = chip('', '📚 Todas', state.books.length)
    + CATEGORIES.map(c => chip(c, c, count[c] || 0)).join('')
    + custom.map(c => chip(c, c, count[c])).join('')
    + (none && none < state.books.length ? chip('__none', 'Sem categoria', none) : '');
}
/* categoria escolhida para os livros que forem adicionados */
let addCat = '';
const realCat = () => (catFilter && catFilter !== '__none' ? catFilter : '');
function addCatSelectHTML() {
  const opt = c => `<option value="${esc(c)}">${esc(c)}</option>`;
  return `<label style="margin-top:0">🏷 Categoria dos livros que você adicionar</label>
    <select id="addCat" style="width:100%;margin-bottom:14px">
      <option value="">— Sem categoria —</option>
      ${CATEGORIES.map(opt).join('')}
      ${customCats().length ? `<optgroup label="Minhas categorias">${customCats().map(opt).join('')}</optgroup>` : ''}
    </select>`;
}

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

let state = { books: [], highlights: [], settings: {} };
let tab = 'all';

/* ---------------- armazenamento no aparelho (storage.js) ---------------- */
const isTouch = matchMedia('(pointer: coarse)').matches;

let saveTimer = null;
function save(now) {
  clearTimeout(saveTimer); saveTimer = null;
  const go = () => { saveTimer = null; return Store.saveState(state).catch(e => toast('Não foi possível salvar: ' + e.message, true)); };
  if (now) return go();
  saveTimer = setTimeout(go, 600);
}
// no celular o app pode ser fechado a qualquer momento: salva ao sair da tela
const flushSave = () => { if (saveTimer) save(true); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
window.addEventListener('pagehide', flushSave);

async function bookBuffer(b) {
  const blob = await Store.getFile(b.file);
  if (!blob) throw new Error('O arquivo deste livro não está mais no aparelho.');
  return blob.arrayBuffer();
}

/* capas: guardadas como Blob e exibidas por endereços temporários (blob:) */
const coverUrls = new Map();
const coverUrl = b => coverUrls.get(b.id) || '';
function setCoverBlob(id, blob) {
  if (coverUrls.has(id)) URL.revokeObjectURL(coverUrls.get(id));
  if (blob) coverUrls.set(id, URL.createObjectURL(blob)); else coverUrls.delete(id);
}
async function loadCovers() {
  await Promise.all(state.books.filter(b => b.coverV).map(async b => setCoverBlob(b.id, await Store.getCover(b.id))));
}
const bookById = id => state.books.find(b => b.id === id);

/* ---------------- avisos e janelas ---------------- */
function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), err ? 6000 : 3200);
}
function modal(html) {
  $('#mbox').innerHTML = html;
  $('#modal').classList.remove('hidden');
  const first = $('#mbox').querySelector('input, textarea');
  if (first) setTimeout(() => first.focus(), 30);
  return $('#mbox');
}
let modalOnClose = null;
function closeModal() {
  $('#modal').classList.add('hidden');
  $('#mbox').innerHTML = '';
  const f = modalOnClose; modalOnClose = null; if (f) f();
}
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });

function confirmBox(title, text, okLabel = 'Confirmar') {
  return new Promise(res => {
    const m = modal(`<h2>${esc(title)}</h2><p>${text}</p>
      <div class="actions"><button data-a="no">Cancelar</button><button class="primary" data-a="ok">${esc(okLabel)}</button></div>`);
    modalOnClose = () => res(false);
    m.querySelector('[data-a=no]').onclick = () => closeModal();
    m.querySelector('[data-a=ok]').onclick = () => { modalOnClose = null; closeModal(); res(true); };
  });
}
function noteBox(initial, quote) {
  return new Promise(res => {
    const m = modal(`<h2>📝 Anotação</h2>
      ${quote ? `<p class="muted" style="font-style:italic">“${esc(quote.slice(0, 300))}${quote.length > 300 ? '…' : ''}”</p>` : ''}
      <textarea rows="6" placeholder="Escreva sua anotação…">${esc(initial || '')}</textarea>
      <div class="actions"><button data-a="no">Cancelar</button><button class="primary" data-a="ok">Salvar</button></div>`);
    const ta = m.querySelector('textarea');
    modalOnClose = () => res(null);
    m.querySelector('[data-a=no]').onclick = () => closeModal();
    m.querySelector('[data-a=ok]').onclick = () => { modalOnClose = null; const v = ta.value.trim(); closeModal(); res(v); };
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && e.ctrlKey) m.querySelector('[data-a=ok]').click(); });
  });
}

/* menu flutuante genérico */
function popMenu(x, y, items) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu';
  m.id = 'popmenu';
  for (const it of items) {
    if (it === '-') { m.append(document.createElement('hr')); continue; }
    const b = document.createElement('button');
    b.innerHTML = it.label;
    if (it.danger) b.className = 'danger';
    b.onclick = () => { closeMenu(); it.action(); };
    m.append(b);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = clamp(x, 8, innerWidth - r.width - 8) + 'px';
  m.style.top = clamp(y, 8, innerHeight - r.height - 8) + 'px';
}
function closeMenu() { const m = $('#popmenu'); if (m) m.remove(); }
document.addEventListener('mousedown', e => { if (!e.target.closest('#popmenu')) closeMenu(); });

/* =========================================================
   BIBLIOTECA
   ========================================================= */
function gradientFor(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `linear-gradient(150deg, hsl(${h},45%,45%), hsl(${(h + 40) % 360},50%,25%))`;
}
function coverHTML(b) {
  let inner = b.coverV && coverUrl(b)
    ? `<img src="${coverUrl(b)}" loading="lazy" alt="">`
    : `<div class="gen" style="background:${gradientFor(b.title)}"><b>${esc(b.title)}</b><small>${esc(b.author || '')}</small></div>`;
  if (b.processing) inner += '<div class="loading">preparando…</div>';
  return inner;
}
function whereText(b) {
  if (b.status === 'read') return 'Lido ✓' + (b.finishedAt ? ' em ' + new Date(b.finishedAt).toLocaleDateString('pt-BR') : '');
  if (!b.position) return b.totalPages ? `${b.totalPages} páginas · não iniciado` : 'Não iniciado';
  if (b.type === 'pdf') return `Parou na pág. ${b.position.page} de ${b.totalPages || '?'}`;
  return `Parou em ${Math.round((b.progress || 0) * 100)}%` + (b.position.chapter ? ` · ${b.position.chapter}` : '');
}

function filteredBooks() {
  const q = norm($('#search').value.trim());
  let list = state.books.filter(b => tab === 'all' || b.status === tab);
  if (catFilter) list = list.filter(b => catFilter === '__none' ? !b.category : b.category === catFilter);
  if (q) list = list.filter(b => norm(`${b.title} ${b.author} ${b.file} ${b.category || ''}`).includes(q));
  const sort = $('#sort').value;
  const cmp = {
    recent: (a, b) => (b.lastOpened || 0) - (a.lastOpened || 0) || b.addedAt - a.addedAt,
    added: (a, b) => b.addedAt - a.addedAt,
    title: (a, b) => a.title.localeCompare(b.title, 'pt'),
    author: (a, b) => (a.author || '~').localeCompare(b.author || '~', 'pt') || a.title.localeCompare(b.title, 'pt'),
  }[sort];
  return list.sort(cmp);
}

function render() {
  const counts = { all: state.books.length, unread: 0, reading: 0, read: 0, abandoned: 0 };
  state.books.forEach(b => { counts[b.status] = (counts[b.status] || 0) + 1; });
  document.querySelectorAll('#tabs button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
    btn.querySelector('span').textContent = counts[btn.dataset.tab];
  });

  // "Continue de onde parou"
  const last = state.books.filter(b => b.status === 'reading' && b.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened)[0];
  const cont = $('#continue');
  if (last && (tab === 'all' || tab === 'reading') && !$('#search').value && !catFilter) {
    cont.classList.remove('hidden');
    cont.dataset.id = last.id;
    cont.innerHTML = `<div class="cover">${coverHTML(last)}</div>
      <div><div class="label">Continue de onde parou</div><h3>${esc(last.title)}</h3>
      <div class="muted">${esc(whereText(last))}</div>
      <div class="bar"><i style="width:${Math.round((last.progress || 0) * 100)}%"></i></div></div>`;
  } else cont.classList.add('hidden');

  renderCatFilter();
  const list = filteredBooks();
  $('#grid').innerHTML = list.map(b => `
    <div class="book" data-id="${b.id}">
      <div class="cover">
        <span class="badge ${b.status}">${STATUS_LABEL[b.status]}</span>
        <span class="type">${b.type.toUpperCase()}</span>
        ${coverHTML(b)}
      </div>
      <button class="menuBtn" title="Opções">⋯</button>
      <h4 title="${esc(b.title)}">${esc(b.title)}</h4>
      <div class="author">${esc(b.author || '—')}</div>
      ${b.category ? `<div class="cat" title="${esc(b.category)}">🏷 ${esc(b.category)}</div>` : ''}
      <div class="bar"><i style="width:${Math.round((b.status === 'read' ? 1 : b.progress || 0) * 100)}%"></i></div>
      <div class="where">${esc(whereText(b))}</div>
    </div>`).join('');
  $('#empty').classList.toggle('hidden', list.length > 0);
  renderExtras(counts);
}

/* cartões de resumo, meta do ano e texto da área vazia */
function renderExtras(counts) {
  $('#stRead').textContent = counts.read;
  $('#stUnread').textContent = counts.unread;
  const lendo = state.books.filter(b => b.status === 'reading').sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0));
  if (!state.books.length) { $('#stJourneyT').textContent = 'Sua jornada literária'; $('#stJourneyS').textContent = 'começa agora!'; }
  else if (lendo.length) { $('#stJourneyT').textContent = lendo.length === 1 ? 'Lendo agora' : `Lendo agora · ${lendo.length} livros`; $('#stJourneyS').textContent = lendo[0].title; }
  else { $('#stJourneyT').textContent = 'Sua jornada literária'; $('#stJourneyS').textContent = `${state.books.length} livro(s) na estante`; }

  const ano = new Date().getFullYear();
  const meta = state.settings.goal || 12;
  const feitos = state.books.filter(b => b.status === 'read' && b.finishedAt && new Date(b.finishedAt).getFullYear() === ano).length;
  $('#goalLabel').textContent = feitos >= meta ? `Meta de ${ano} cumprida! 🎉` : (feitos ? `Ler ${meta} livros em ${ano}` : 'Ler mais livros!');
  $('#goalBar').style.width = Math.min(100, Math.round(feitos / meta * 100)) + '%';
  $('#goalCount').textContent = `${feitos} / ${meta}`;

  const vazia = !state.books.length;
  const catVazia = !vazia && realCat() && !state.books.some(b => b.category === catFilter);
  $('#emptyTitle').textContent = vazia ? 'Sua biblioteca ainda está vazia!' : catVazia ? `Nenhum livro em “${catFilter}” ainda.` : 'Nenhum livro por aqui.';
  $('#emptyText').textContent = vazia ? 'Que tal adicionar seus primeiros livros?' : catVazia ? 'Adicione livros direto nesta categoria!' : 'Tente outra aba, categoria ou busca.';
  $('#emptyAdd').classList.toggle('hidden', !vazia && !catVazia);
}
$('#emptyAdd').addEventListener('click', () => openAddModal());
document.querySelectorAll('.stat[data-go]').forEach(el => el.addEventListener('click', () => {
  tab = el.dataset.go; $('#search').value = ''; render();
  $('#tabs').scrollIntoView({ behavior: 'smooth', block: 'center' });
}));
$('#goalCard').addEventListener('click', () => {
  const m = modal(`<h2>🎯 Minha meta de leitura</h2>
    <label>Quantos livros você quer ler em ${new Date().getFullYear()}?</label>
    <input type="number" id="goalIn" min="1" max="999" value="${state.settings.goal || 12}">
    <p class="muted" style="font-size:12px">Contam os livros marcados como <b>Lido</b> neste ano.</p>
    <div class="actions"><button data-a="no">Cancelar</button><button class="primary" data-a="ok">Salvar</button></div>`);
  m.querySelector('[data-a=no]').onclick = closeModal;
  m.querySelector('[data-a=ok]').onclick = () => {
    const v = Math.round(+m.querySelector('#goalIn').value);
    if (v >= 1 && v <= 999) { state.settings.goal = v; save(); render(); }
    closeModal();
  };
});

$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  tab = b.dataset.tab; render();
});
$('#search').addEventListener('input', render);
$('#catBar').addEventListener('click', e => {
  const btn = e.target.closest('button[data-cat]'); if (!btn) return;
  catFilter = btn.dataset.cat; render();
});
$('#sort').addEventListener('change', () => { state.settings.sort = $('#sort').value; save(); render(); });
$('#continue').addEventListener('click', () => openBook($('#continue').dataset.id));
$('#grid').addEventListener('click', e => {
  const card = e.target.closest('.book'); if (!card) return;
  const b = bookById(card.dataset.id);
  if (e.target.closest('.menuBtn')) bookMenu(b, e.clientX, e.clientY);
  else openBook(b.id);
});
$('#grid').addEventListener('contextmenu', e => {
  const card = e.target.closest('.book'); if (!card) return;
  e.preventDefault(); bookMenu(bookById(card.dataset.id), e.clientX, e.clientY);
});

function setStatus(b, s) {
  b.status = s;
  if (s === 'read') b.finishedAt = Date.now();
  if (s === 'abandoned') b.abandonedAt = Date.now();
  save(); render();
}

function bookMenu(b, x, y) {
  popMenu(x, y, [
    { label: b.position ? '📖 Continuar lendo' : '📖 Começar a ler', action: () => openBook(b.id) },
    '-',
    { label: '✓ Marcar como lido', action: () => setStatus(b, 'read') },
    { label: '◐ Marcar como lendo', action: () => setStatus(b, 'reading') },
    { label: '○ Marcar como não lido', action: () => setStatus(b, 'unread') },
    b.status === 'abandoned'
      ? { label: '↩ Retomar a leitura', action: () => { setStatus(b, 'reading'); toast('Livro voltou para “Lendo”.'); } }
      : { label: '✋ Abandonar livro', action: () => { setStatus(b, 'abandoned'); toast('Livro movido para “Abandonados”.'); } },
    { label: '↺ Recomeçar do início', action: () => { b.position = null; b.progress = 0; setStatus(b, 'unread'); } },
    '-',
    { label: '🏷 Escolher categoria' + (b.category ? ` <small class="muted">(${esc(b.category)})</small>` : ''), action: () => chooseCategory(b) },
    { label: '✎ Editar título, autor e categoria', action: () => editBook(b) },
    { label: '⬇ Baixar arquivo', action: () => downloadFile(b) },
    { label: '🗑 Excluir da biblioteca', danger: true, action: () => deleteBook(b) },
  ]);
}

function editBook(b) {
  const m = modal(`<h2>Editar livro</h2>
    <label>Título</label><input type="text" id="eTitle" value="${esc(b.title)}">
    <label>Autor</label><input type="text" id="eAuthor" value="${esc(b.author || '')}">
    <label>Categoria</label>${catPickerHTML(b.category || '')}
    <p class="muted" style="font-size:12px">Arquivo: ${esc(b.file)} · ${fmtSize(b.size || 0)}</p>
    <div class="actions"><button data-a="no">Cancelar</button><button class="primary" data-a="ok">Salvar</button></div>`);
  const getCat = wireCatPicker(m);
  m.querySelector('[data-a=no]').onclick = closeModal;
  m.querySelector('[data-a=ok]').onclick = () => {
    b.title = m.querySelector('#eTitle').value.trim() || b.title;
    b.author = m.querySelector('#eAuthor').value.trim();
    b.category = getCat(b.category);
    closeModal(); save(); render();
  };
}

function saveBlobAs(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function downloadFile(b) {
  try {
    const blob = await Store.getFile(b.file);
    if (!blob) throw new Error('Arquivo não encontrado no aparelho.');
    saveBlobAs(blob, b.file);
  } catch (e) { toast(e.message, true); }
}

async function deleteBook(b) {
  const n = state.highlights.filter(h => h.bookId === b.id).length;
  const ok = await confirmBox('Excluir livro?',
    `“${esc(b.title)}” será removido da biblioteca e o arquivo apagado deste aparelho${n ? `, junto com ${n} marcação(ões)` : ''}.`, 'Excluir');
  if (!ok) return;
  try {
    await Store.deleteBook(b.file, b.id);
    setCoverBlob(b.id, null);
    state.books = state.books.filter(x => x !== b);
    state.highlights = state.highlights.filter(h => h.bookId !== b.id);
    save(true); render(); toast('Livro excluído.');
  } catch (e) { toast(e.message, true); }
}

/* ---------------- adicionar livros ---------------- */
function titleFromFile(f) {
  return f.replace(/\.(pdf|epub)$/i, '').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim();
}
let procChain = Promise.resolve();
function queueProcess(b) { procChain = procChain.then(() => processBook(b)); return procChain; }

function addBook(res, extra = {}) {
  const b = {
    id: uid(), file: res.file, type: res.type, size: res.size,
    title: titleFromFile(extra.origName || res.file), author: '', status: 'unread',
    progress: 0, position: null, addedAt: Date.now(), lastOpened: 0, coverV: 0,
    origName: extra.origName || res.file, source: extra.source || null, processing: true,
    category: addCat || '',
  };
  state.books.push(b);
  save(); render();
  queueProcess(b);
  return b;
}
const isDuplicate = (name, size) => state.books.some(b => b.origName === name && b.size === size);

async function uploadFiles(files) {
  for (const f of files) {
    if (!/\.(pdf|epub)$/i.test(f.name)) { toast(`${f.name}: só aceito PDF ou EPUB`, true); continue; }
    if (isDuplicate(f.name, f.size)) { toast(`“${f.name}” já está na biblioteca.`); continue; }
    try {
      toast(`Adicionando ${f.name}…`);
      const res = await Store.storeFile(f, f.name, f.type);
      addBook(res, { origName: f.name });
    } catch (e) { toast(`${f.name}: ${e.message}`, true); }
  }
}

function goodTitle(t) {
  t = (t || '').trim();
  return t.length > 1 && !/^(untitled|sem t[ií]tulo|document\d*|microsoft word)/i.test(t) && !/\.(docx?|pdf|indd|tex)$/i.test(t) && !/[\\/]/.test(t);
}

async function processBook(b) {
  try {
    const buf = await bookBuffer(b);
    const meta = b.type === 'pdf' ? await pdfMeta(buf) : await epubMeta(buf);
    if (goodTitle(meta.title)) b.title = meta.title.trim();
    if (meta.author && meta.author.trim().length > 1) b.author = meta.author.trim();
    if (meta.pages) b.totalPages = meta.pages;
    if (meta.cover) {
      await Store.putCover(b.id, meta.cover);
      setCoverBlob(b.id, meta.cover);
      b.coverV = Date.now();
    }
  } catch (e) { console.warn('Falha ao ler', b.file, e); }
  delete b.processing;
  save(); render();
}

function canvasToJpeg(c) { return new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); }

async function pdfMeta(buf) {
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const out = { pages: pdf.numPages };
  try { const m = await pdf.getMetadata(); out.title = m.info?.Title; out.author = m.info?.Author; } catch { /* sem metadados */ }
  try {
    const page = await pdf.getPage(1);
    const v1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 360 / v1.width });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    out.cover = await canvasToJpeg(c);
  } catch (e) { console.warn(e); }
  await pdf.destroy();
  return out;
}

async function epubMeta(buf) {
  const book = ePub(buf);
  await book.ready;
  const md = await book.loaded.metadata;
  const out = { title: md.title, author: md.creator };
  try {
    const url = await book.coverUrl();
    if (url) {
      const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
      const c = document.createElement('canvas');
      c.width = 360; c.height = Math.round(360 * img.naturalHeight / img.naturalWidth);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      out.cover = await canvasToJpeg(c);
    }
  } catch (e) { console.warn(e); }
  book.destroy();
  return out;
}

$('#btnAdd').addEventListener('click', openAddModal);
$('#fileInput').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; closeModal(); uploadFiles(f); });

function openAddModal() {
  const m = modal(`<h2>Adicionar livros</h2>
    ${addCatSelectHTML()}
    <div class="dropzone" id="dz">📁 <b>Escolher arquivos PDF ou EPUB</b><br>
      <small class="muted">${isTouch ? 'do celular (pasta Downloads, Arquivos, Drive…)' : 'ou arraste e solte os arquivos na janela'} · dá para selecionar vários</small></div>
    <h3>🌐 Baixar da internet por link</h3>
    <div class="row"><input type="url" id="urlIn" placeholder="Cole aqui o link do arquivo .pdf ou .epub">
      <button class="primary" id="urlGo">Baixar</button></div>
    <p class="muted" style="font-size:12px;margin:6px 0 0">Dica: no site, ${isTouch ? 'segure o dedo' : 'clique com o botão direito'} no botão/link de download e escolha <i>“Copiar endereço do link”</i>.
      Alguns sites não deixam baixar por aqui: nesse caso, baixe pelo navegador e use <b>Escolher arquivos</b>.</p>
    <h3>💾 Trazer livros de um backup</h3>
    <p class="muted" style="font-size:12px;margin:0 0 8px">Use um backup .zip deste app ou a pasta <i>acervo</i> do computador compactada em .zip.</p>
    <button id="bkIn">📦 Importar backup (.zip)</button>
    <div class="actions"><button id="mClose">Fechar</button></div>`);
  m.querySelector('#dz').onclick = () => $('#fileInput').click();
  m.querySelector('#mClose').onclick = closeModal;
  addCat = realCat();
  const ac = m.querySelector('#addCat'); ac.value = addCat; ac.onchange = () => { addCat = ac.value; };
  m.querySelector('#bkIn').onclick = () => $('#zipInput').click();

  const urlIn = m.querySelector('#urlIn'), urlGo = m.querySelector('#urlGo');
  const doUrl = async () => {
    const url = urlIn.value.trim(); if (!url) return;
    if (!/^https?:\/\//i.test(url)) { toast('Cole um link que comece com http:// ou https://', true); return; }
    urlGo.disabled = true; urlGo.textContent = 'Baixando…';
    try {
      const res = await downloadFromUrl(url);
      addBook(res, { origName: res.file, source: url });
      toast('✓ Livro baixado: ' + res.file);
      urlIn.value = '';
    } catch (e) { toast(e.message, true); }
    urlGo.disabled = false; urlGo.textContent = 'Baixar';
  };
  urlGo.onclick = doUrl;
  urlIn.addEventListener('keydown', e => { if (e.key === 'Enter') doUrl(); });
}

async function downloadFromUrl(url) {
  let r;
  try { r = await fetch(url); } catch {
    throw new Error('Esse site não permite baixar direto pelo app. Abra o link no navegador, baixe o arquivo e depois use “Escolher arquivos”.');
  }
  if (!r.ok) throw new Error('O site respondeu com erro ' + r.status + '.');
  const cd = r.headers.get('Content-Disposition') || '';
  const m = /filename\*=(?:UTF-8'')?([^;]+)|filename="?([^";]+)"?/i.exec(cd);
  let name = m ? decodeURIComponent((m[1] || m[2]).trim()) : '';
  if (!name) { try { name = decodeURIComponent(new URL(r.url || url).pathname.split('/').pop()); } catch { /* ok */ } }
  const blob = await r.blob();
  try { return await Store.storeFile(blob, name || 'livro', (r.headers.get('Content-Type') || '').toLowerCase()); }
  catch { throw new Error('Esse link não leva direto a um arquivo PDF ou EPUB (talvez seja uma página do site). Procure o link do botão de download.'); }
}

/* ---------------- backup ---------------- */
$('#zipInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  closeModal();
  const t = progressToast('Lendo backup…');
  try {
    await save(true);
    const n = await Store.importZip(f, state, (i, tot) => t.set(`Importando livro ${i} de ${tot}…`));
    await save(true); await loadCovers(); render();
    toast(n ? `✓ ${n} livro(s) importado(s).` : 'Nenhum livro novo nesse backup.');
  } catch (err) { toast('Não consegui importar: ' + err.message, true); }
  t.close();
});

function progressToast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  $('#toasts').append(el);
  return { set: m => { el.textContent = m; }, close: () => el.remove() };
}

async function openSettings() {
  let usage = '';
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage != null) usage = `Espaço usado pela biblioteca: <b>${fmtSize(est.usage)}</b>` + (est.quota ? ` de ${fmtSize(est.quota)} disponíveis.` : '.');
  } catch { /* ok */ }
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const m = modal(`<h2>⚙ Backup e armazenamento</h2>
    <p>Seus livros, capas e marcações ficam guardados <b>só neste aparelho</b>, dentro do app.</p>
    ${usage ? `<p class="muted" style="font-size:13px">${usage}</p>` : ''}
    ${persisted === false ? '<p class="muted" style="font-size:12px">⚠ O navegador ainda não marcou os dados como permanentes. Instalar o app na tela inicial ajuda a evitar que sejam apagados.</p>' : ''}
    <h3>Exportar backup</h3>
    <p class="muted" style="font-size:13px;margin:0 0 8px">Gera um .zip com todos os livros, capas e marcações. Guarde no Drive ou no computador.
      O .zip tem o mesmo formato da pasta <i>acervo</i> da versão para computador.</p>
    <button class="primary" id="bkOut">⬇ Exportar backup (.zip)</button>
    <h3>Importar backup</h3>
    <p class="muted" style="font-size:13px;margin:0 0 8px">Junta os livros de um backup aos que já estão aqui (não apaga nada).</p>
    <button id="bkIn2">📦 Importar backup (.zip)</button>
    <div class="actions"><button id="mClose">Fechar</button></div>`);
  m.querySelector('#mClose').onclick = closeModal;
  m.querySelector('#bkIn2').onclick = () => $('#zipInput').click();
  m.querySelector('#bkOut').onclick = async () => {
    closeModal();
    const t = progressToast('Preparando backup…');
    try {
      await save(true);
      const blob = await Store.exportZip(state, (i, tot) => t.set(`Juntando livro ${i} de ${tot}…`));
      const name = `LivrosDaKariny-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      const file = new File([blob], name, { type: 'application/zip' });
      if (isTouch && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: name }).catch(err => { if (err?.name !== 'AbortError') saveBlobAs(blob, name); });
      } else saveBlobAs(blob, name);
    } catch (err) { toast('Não consegui gerar o backup: ' + err.message, true); }
    t.close();
  };
}
$('#btnSettings').addEventListener('click', openSettings);

/* botão "Instalar app" (Android / computador) */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#btnInstall').classList.remove('hidden'); });
$('#btnInstall').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice.catch(() => null);
  installEvt = null; $('#btnInstall').classList.add('hidden');
});
window.addEventListener('appinstalled', () => $('#btnInstall').classList.add('hidden'));

/* arrastar e soltar */
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; dragDepth++; $('#drop').classList.remove('hidden'); });
window.addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.add('hidden'); } });
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $('#drop').classList.add('hidden');
  if ($('#modal').classList.contains('hidden')) addCat = realCat();
  closeModal(); uploadFiles([...e.dataTransfer.files]);
});

/* =========================================================
   LEITOR
   ========================================================= */
const viewer = $('#viewer');
const reader = $('#reader');
let cur = null;           // livro aberto
let pending = null;       // seleção esperando cor
let selStyle = 'highlight';
let panelFilter = null;

function applyTheme() {
  const t = state.settings.theme || 'claro';
  reader.dataset.theme = t;
  $('#rTheme').value = t;
  if (cur?.rendition) cur.rendition.themes.select(t);
}

async function openBook(id) {
  const b = bookById(id); if (!b) return;
  if (b.processing) { toast('Aguarde, o livro ainda está sendo preparado…'); return; }
  closeMenu();
  if (b.status === 'unread') b.status = 'reading';
  if (b.status === 'abandoned') { b.status = 'reading'; toast('Você retomou este livro! Ele voltou para “Lendo”.'); }
  b.lastOpened = Date.now();
  save();
  cur = { book: b, token: 0 };
  reader.dataset.type = b.type;
  $('#rTitle').textContent = b.title + (b.author ? ' — ' + b.author : '');
  $('#rStatus').value = b.status;
  $('#rPos').textContent = 'Abrindo…'; $('#rPct').textContent = '';
  reader.classList.remove('hidden');
  document.title = b.title + ' · Livros da Kariny 2';
  selStyle = state.settings.selStyle || 'highlight';
  document.querySelectorAll('#selbar .seg button').forEach(x => x.classList.toggle('active', x.dataset.style === selStyle));
  $('#panel').classList.toggle('hidden', !state.settings.panelOpen);
  applyTheme();
  renderPanel();
  try {
    if (b.type === 'pdf') await openPdf(b); else await openEpub(b);
  } catch (e) {
    console.error(e);
    viewer.innerHTML = `<p style="padding:40px;text-align:center">Não consegui abrir este arquivo 😕<br><small class="muted">${esc(e.message)}</small></p>`;
  }
}

function closeReader() {
  if (!cur) return;
  hideSelbar();
  try { cur.pdfObs?.disconnect(); cur.pages?.forEach(p => p.task?.cancel()); cur.pdf?.destroy(); } catch { /* ok */ }
  try { cur.epub?.destroy(); } catch { /* ok */ }
  cur = null;
  viewer.innerHTML = '';
  reader.classList.add('hidden');
  document.title = 'Livros da Kariny 2';
  save(true); render();
}

function markFinished() {
  const b = cur.book;
  if (b.status !== 'read') {
    b.status = 'read'; b.finishedAt = Date.now();
    $('#rStatus').value = 'read';
    toast('🎉 Você chegou ao fim! Livro marcado como lido.');
  }
}

function next() { if (!cur) return; hideSelbar(); cur.pdf ? showPage(cur.page + 1) : cur.rendition?.next(); }
function prev() { if (!cur) return; hideSelbar(); cur.pdf ? showPage(cur.page - 1) : cur.rendition?.prev(); }

$('#rBack').onclick = closeReader;
$('#rNext').onclick = next;
$('#rPrev').onclick = prev;
$('#rStatus').onchange = e => { setStatus(cur.book, e.target.value); };
$('#rTheme').onchange = e => { state.settings.theme = e.target.value; save(); applyTheme(); };
$('#rPanelBtn').onclick = () => {
  state.settings.panelOpen = $('#panel').classList.toggle('hidden') === false;
  save(); relayout();
};
document.querySelectorAll('.ptabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.ptabs button').forEach(x => x.classList.toggle('active', x === b));
  $('#pHl').classList.toggle('hidden', b.dataset.ptab !== 'hl');
  $('#pToc').classList.toggle('hidden', b.dataset.ptab !== 'toc');
});

function onKey(e) {
  if (!cur || !$('#modal').classList.contains('hidden')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault?.(); next(); }
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault?.(); prev(); }
  else if (e.key === 'Escape') hideSelbar();
}
document.addEventListener('keydown', onKey);

let resizeT;
function relayout() {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    if (!cur) return;
    if (cur.pdf && cur.zoom !== 'custom' && (viewer.clientWidth !== cur.layoutW || (cur.zoom === 'page' && Math.abs(viewer.clientHeight - cur.layoutH) > 60))) layoutPdf(cur.page);
    if (cur.rendition) { try { cur.rendition.resize(); } catch { /* ok */ } }
  }, 150);
}
window.addEventListener('resize', relayout);

/* ---------------- slider de progresso ---------------- */
const slider = $('#rSlider');
slider.addEventListener('input', () => {
  if (!cur) return;
  if (cur.pdf) $('#rPos').textContent = `Ir para página ${slider.value} de ${cur.pdf.numPages}`;
  else $('#rPct').textContent = Math.round(slider.value / 10) + '%';
});
slider.addEventListener('change', () => {
  if (!cur) return;
  if (cur.pdf) showPage(+slider.value);
  else if (cur.locReady) cur.rendition.display(cur.epub.locations.cfiFromPercentage(slider.value / 1000));
  else toast('Ainda calculando as posições do livro, aguarde um instante…');
});

/* ================= PDF =================
   As páginas ficam uma embaixo da outra (rolagem contínua) e só as que
   estão perto da tela são desenhadas, para não pesar com livros grandes. */
const PDF_KEEP = 8; // máximo de páginas desenhadas ao mesmo tempo

async function openPdf(b) {
  viewer.innerHTML = '<p class="muted" style="padding:40px;text-align:center">Abrindo…</p>';
  const buf = await bookBuffer(b);
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  if (!cur || cur.book !== b) { pdf.destroy(); return; }
  cur.pdf = pdf;
  b.totalPages = pdf.numPages;
  cur.zoom = state.settings.pdfZoom || 'width';
  cur.scale = state.settings.pdfScale || 1.2;
  const first = await pdf.getPage(1);
  cur.baseSize = first.getViewport({ scale: 1 });
  slider.min = 1; slider.max = pdf.numPages; slider.step = 1;
  layoutPdf(b.position?.page || 1);
  loadPdfToc();
}

function pdfScaleFor(base) {
  const narrow = viewer.clientWidth < 600;
  const avW = Math.max(200, viewer.clientWidth - (narrow ? 8 : 40));
  const avH = Math.max(200, viewer.clientHeight - (narrow ? 8 : 40));
  if (cur.zoom === 'width') return avW / base.width;
  if (cur.zoom === 'page') return Math.min(avW / base.width, avH / base.height);
  return cur.scale;
}

/* monta os espaços de todas as páginas e vai para a página n */
function layoutPdf(n) {
  if (!cur?.pdf) return;
  const pdf = cur.pdf;
  cur.token = (cur.token || 0) + 1;
  cur.pages?.forEach(p => { try { p.task?.cancel(); } catch { /* ok */ } });
  cur.pdfObs?.disconnect();
  cur.scale = pdfScaleFor(cur.baseSize);
  const w = cur.baseSize.width * cur.scale, h = cur.baseSize.height * cur.scale;
  const box = document.createElement('div');
  box.className = 'pdfpages';
  cur.pages = [];
  cur.layoutW = viewer.clientWidth; cur.layoutH = viewer.clientHeight;
  for (let i = 1; i <= pdf.numPages; i++) {
    const wrap = document.createElement('div');
    wrap.className = 'pdfpage';
    wrap.dataset.page = i;
    wrap.style.width = w + 'px'; wrap.style.height = h + 'px';
    wrap.style.setProperty('--scale-factor', cur.scale);
    box.append(wrap);
    cur.pages.push({ n: i, wrap, rendered: false });
  }
  viewer.replaceChildren(box);
  cur.pdfObs = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) renderPdfPage(cur.pages[+e.target.dataset.page - 1]);
  }, { root: viewer, rootMargin: '600px 0px' });
  cur.pages.forEach(p => cur.pdfObs.observe(p.wrap));
  cur.page = null;
  showPage(n);
}

async function renderPdfPage(p) {
  if (!cur?.pdf || !p || p.rendered || p.rendering) return;
  const token = cur.token;
  p.rendering = true;
  try {
    const page = await cur.pdf.getPage(p.n);
    if (!cur || token !== cur.token) return;
    const vp = page.getViewport({ scale: cur.scale });
    const dpr = window.devicePixelRatio || 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
    canvas.style.width = vp.width + 'px'; canvas.style.height = vp.height + 'px';
    p.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
    try { await p.task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
    if (!cur || token !== cur.token) return;
    const hl = document.createElement('div'); hl.className = 'hlLayer';
    const tl = document.createElement('div'); tl.className = 'textLayer';
    p.wrap.style.width = vp.width + 'px'; p.wrap.style.height = vp.height + 'px';
    p.wrap.replaceChildren(canvas, hl, tl);
    p.rendered = true;
    drawPdfHighlights(null, p);
    // camada de texto (para poder selecionar e grifar)
    const tc = await page.getTextContent();
    if (!cur || token !== cur.token || !p.rendered) return;
    await pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs: [] }).promise;
    const end = document.createElement('div'); end.className = 'endOfContent'; tl.append(end);
    tl.addEventListener('mousedown', () => end.classList.add('active'));
    document.addEventListener('mouseup', () => end.classList.remove('active'), { once: true });
    trimPdfPages();
  } catch (e) { console.warn('Página', p.n, e); }
  finally { p.rendering = false; }
}

/* apaga o desenho das páginas longe da atual (economiza memória) */
function trimPdfPages() {
  const drawn = cur.pages.filter(p => p.rendered);
  if (drawn.length <= PDF_KEEP) return;
  drawn.sort((a, b) => Math.abs(b.n - cur.page) - Math.abs(a.n - cur.page));
  for (const p of drawn.slice(0, drawn.length - PDF_KEEP)) {
    if (Math.abs(p.n - cur.page) < 3) continue;
    p.wrap.replaceChildren();
    p.rendered = false;
    // se voltar a aparecer na tela, desenha de novo
    cur.pdfObs.unobserve(p.wrap); cur.pdfObs.observe(p.wrap);
  }
}

/* vai até a página n (rolando a tela) */
function showPage(n) {
  if (!cur?.pdf) return;
  n = clamp(n, 1, cur.pdf.numPages);
  const p = cur.pages[n - 1];
  viewer.scrollTop = p.wrap.offsetTop - (viewer.clientWidth < 600 ? 4 : 20);
  setPdfPage(n);
  renderPdfPage(p);
}

function setPdfPage(n) {
  if (cur.page === n) return;
  cur.page = n;
  cur.wrap = cur.pages[n - 1].wrap;
  updatePdfPos();
}

/* descobre a página que está no meio da tela enquanto rola */
let pdfScrollRaf = 0;
viewer.addEventListener('scroll', () => {
  if (!cur?.pages || pdfScrollRaf) return;
  pdfScrollRaf = requestAnimationFrame(() => {
    pdfScrollRaf = 0;
    if (!cur?.pages) return;
    const mid = viewer.scrollTop + viewer.clientHeight * 0.4;
    let lo = 0, hi = cur.pages.length - 1;
    while (lo < hi) { // busca binária: páginas estão em ordem
      const m = (lo + hi + 1) >> 1;
      if (cur.pages[m].wrap.offsetTop <= mid) lo = m; else hi = m - 1;
    }
    // no fim do livro, conta a última página
    if (viewer.scrollTop + viewer.clientHeight >= viewer.scrollHeight - 4) lo = cur.pages.length - 1;
    setPdfPage(lo + 1);
  });
}, { passive: true });

function updatePdfPos() {
  const b = cur.book, n = cur.page, tot = cur.pdf.numPages;
  b.position = { page: n };
  b.progress = n / tot;
  b.lastOpened = Date.now();
  $('#rPos').textContent = `Página ${n} de ${tot}`;
  $('#rPct').textContent = Math.round(b.progress * 100) + '%';
  slider.value = n;
  if (n === tot) markFinished();
  save();
}

function setZoom(mode, factor) {
  if (!cur?.pdf) return;
  cur.zoom = mode;
  if (factor) cur.scale = clamp(cur.scale * factor, 0.3, 5);
  state.settings.pdfZoom = mode; state.settings.pdfScale = cur.scale; save();
  layoutPdf(cur.page);
}
$('#zIn').onclick = () => setZoom('custom', 1.15);
$('#zOut').onclick = () => setZoom('custom', 1 / 1.15);
$('#zFit').onclick = () => setZoom('width');
$('#zPage').onclick = () => setZoom('page');

function drawPdfHighlights(flashId, only) {
  if (!cur?.pages) return;
  for (const p of only ? [only] : cur.pages) {
    if (!p.rendered) continue;
    const layer = p.wrap.querySelector('.hlLayer');
    layer.innerHTML = '';
    for (const h of state.highlights) {
      if (h.bookId !== cur.book.id || h.page !== p.n) continue;
      for (const r of h.rects) {
        const d = document.createElement('div');
        d.className = (h.style === 'underline' ? 'ul' : 'hl') + (h.id === flashId ? ' flash' : '');
        Object.assign(d.style, {
          left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%',
          background: colorHex(h.color), borderColor: colorHex(h.color),
        });
        layer.append(d);
      }
    }
  }
}

/* transforma a seleção em retângulos relativos à página (0 a 1) */
function selectionRects(range, wrap) {
  const o = wrap.getBoundingClientRect(), W = o.width, H = o.height;
  const rs = [...range.getClientRects()]
    .map(r => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }))
    .filter(r => r.w > 1 && r.h > 1 && r.h < H * 0.15 && r.w < W * 0.98)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const out = [];
  for (const r of rs) {
    const m = out.find(q => {
      const tol = Math.max(q.h, r.h) * 0.6;
      return Math.abs((q.y + q.h / 2) - (r.y + r.h / 2)) < Math.min(q.h, r.h) * 0.5 && r.x <= q.x + q.w + tol && r.x + r.w >= q.x - tol;
    });
    if (m) {
      const x = Math.min(m.x, r.x), y = Math.min(m.y, r.y);
      m.w = Math.max(m.x + m.w, r.x + r.w) - x; m.h = Math.max(m.y + m.h, r.y + r.h) - y; m.x = x; m.y = y;
    } else out.push({ ...r });
  }
  return out.map(r => ({ x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H }));
}

function checkPdfSelection() {
  if (!cur?.pdf) return;
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const wrap = (node.nodeType === 1 ? node : node.parentElement)?.closest('.pdfpage');
  if (!wrap || !viewer.contains(wrap)) return; // seleção dentro de uma página só
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (!text) return;
  const rects = selectionRects(range, wrap);
  if (!rects.length) return;
  pending = { kind: 'pdf', page: +wrap.dataset.page, rects, text };
  showSelbar(range.getBoundingClientRect());
}
viewer.addEventListener('mouseup', () => setTimeout(checkPdfSelection, 10));
// no celular a seleção é feita segurando o dedo: espera ela parar de mudar
let selT;
document.addEventListener('selectionchange', () => {
  if (!matchMedia('(pointer: coarse)').matches || !cur?.pdf) return;
  clearTimeout(selT); selT = setTimeout(checkPdfSelection, 450);
});
viewer.addEventListener('mousedown', e => { if (!e.target.closest('#selbar')) hideSelbar(); });

/* deslizar o dedo para os lados vira a página */
function swipeHandler(canSwipe) {
  let x0 = null, y0 = 0, t0 = 0;
  return {
    start: e => { if (e.touches.length !== 1) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); },
    end: (e, win = window) => {
      if (x0 === null || !cur) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (Date.now() - t0 > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      if (!win.getSelection().isCollapsed || !canSwipe()) return;
      dx < 0 ? next() : prev();
    },
  };
}
const pdfSwipe = swipeHandler(() => !!cur?.pdf && viewer.scrollWidth <= viewer.clientWidth + 2);
viewer.addEventListener('touchstart', pdfSwipe.start, { passive: true });
viewer.addEventListener('touchend', e => pdfSwipe.end(e), { passive: true });

async function loadPdfToc() {
  const box = $('#pToc');
  const pdf = cur.pdf;
  let outline = null;
  try { outline = await pdf.getOutline(); } catch { /* ok */ }
  if (!cur || cur.pdf !== pdf) return;
  if (!outline?.length) { box.innerHTML = '<p class="muted">Este PDF não tem sumário.</p>'; return; }
  const build = items => items.map(it => {
    const a = document.createElement('a');
    a.textContent = it.title;
    a.onclick = async () => {
      try {
        let dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest;
        if (!dest) return;
        const idx = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]);
        showPage(idx + 1);
      } catch (e) { console.warn(e); }
    };
    const frag = [a];
    if (it.items?.length) { const sub = document.createElement('div'); sub.className = 'sub'; sub.append(...build(it.items)); frag.push(sub); }
    return frag;
  }).flat();
  box.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'toc';
  wrap.append(...build(outline));
  box.append(wrap);
}

/* ================= EPUB ================= */
function registerThemes(rend) {
  const txt = 'p, div, span, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, em, strong, b, i, a';
  rend.themes.register('claro', { body: { color: '#222', background: '#fff' } });
  rend.themes.register('sepia', { body: { color: '#433422', background: '#f4ecd8' } });
  rend.themes.register('escuro', {
    body: { color: '#ddd', background: '#242322' },
    [txt]: { color: 'inherit !important', 'background-color': 'transparent !important' },
  });
}

async function openEpub(b) {
  viewer.innerHTML = '';
  const buf = await bookBuffer(b);
  if (!cur || cur.book !== b) return;
  const book = ePub(buf);
  cur.epub = book;
  cur.locReady = false;
  slider.min = 0; slider.max = 1000; slider.step = 1;
  const rend = book.renderTo(viewer, { width: '100%', height: '100%', flow: 'paginated', spread: 'none', allowScriptedContent: false });
  cur.rendition = rend;
  registerThemes(rend);
  rend.themes.select(state.settings.theme || 'claro');
  rend.themes.fontSize((state.settings.fontSize || 100) + '%');

  rend.hooks.content.register(contents => {
    contents.document.addEventListener('mousedown', () => hideSelbar());
    const sw = swipeHandler(() => !!cur?.rendition);
    contents.document.addEventListener('touchstart', sw.start, { passive: true });
    contents.document.addEventListener('touchend', e => sw.end(e, contents.window), { passive: true });
  });
  rend.on('keyup', onKey);
  rend.on('selected', (cfi, contents) => {
    const range = contents.range(cfi);
    const text = range.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    pending = { kind: 'epub', cfi, text, contents };
    const r = range.getBoundingClientRect();
    const f = contents.window.frameElement.getBoundingClientRect();
    showSelbar({ left: f.left + r.left, top: f.top + r.top, width: r.width, bottom: f.top + r.bottom });
  });
  rend.on('relocated', loc => onEpubRelocated(loc));

  await book.ready;
  try { await rend.display(b.position?.cfi || undefined); } catch { await rend.display(); }
  if (!cur || cur.epub !== book) return;
  state.highlights.filter(h => h.bookId === b.id).forEach(addEpubAnnotation);
  loadEpubToc();
  setupLocations(b, book);
}

function flatToc(items, out = []) {
  for (const it of items || []) { out.push(it); flatToc(it.subitems, out); }
  return out;
}
function chapterName(href) {
  if (!cur?.epub?.navigation || !href) return '';
  const h = href.split('#')[0];
  const it = flatToc(cur.epub.navigation.toc).find(t => {
    const th = (t.href || '').split('#')[0];
    return th && (th === h || h.endsWith(th) || th.endsWith(h));
  });
  return it ? it.label.trim() : '';
}

function onEpubRelocated(loc) {
  if (!cur?.epub || !loc?.start) return;
  const b = cur.book, book = cur.epub;
  const cfi = loc.start.cfi;
  let pct = cur.locReady ? book.locations.percentageFromCfi(cfi) : (loc.start.percentage || b.progress || 0);
  if (loc.atEnd) pct = 1;
  cur.chapter = chapterName(loc.start.href);
  b.position = { cfi, chapter: cur.chapter };
  b.progress = pct;
  b.lastOpened = Date.now();
  let pos = cur.chapter || '';
  if (cur.locReady && loc.start.location >= 0) pos += (pos ? ' · ' : '') + `posição ${loc.start.location + 1} de ${book.locations.length()}`;
  $('#rPos').textContent = pos;
  $('#rPct').textContent = cur.locReady ? Math.round(pct * 100) + '%' : '…';
  slider.value = Math.round(pct * 1000);
  if (loc.atEnd) markFinished();
  save();
}

async function setupLocations(b, book) {
  try {
    const saved = await Store.getLocais(b.id);
    if (saved) book.locations.load(saved);
    else {
      $('#rPct').textContent = 'calculando…';
      await book.locations.generate(1200);
      if (!cur || cur.epub !== book) return;
      Store.putLocais(b.id, book.locations.save()).catch(e => console.warn(e));
    }
    if (!cur || cur.epub !== book) return;
    cur.locReady = true;
    onEpubRelocated(cur.rendition.currentLocation());
  } catch (e) { console.warn(e); }
}

function addEpubAnnotation(h) {
  const rend = cur?.rendition; if (!rend) return;
  const hex = colorHex(h.color);
  const cb = () => focusHighlight(h.id);
  try {
    if (h.style === 'underline') rend.annotations.underline(h.cfi, { id: h.id }, cb, 'mb-ul', { stroke: hex, 'stroke-opacity': '1', 'stroke-width': '2' });
    else rend.annotations.highlight(h.cfi, { id: h.id }, cb, 'mb-hl', { fill: hex, 'fill-opacity': '0.38' });
  } catch (e) { console.warn(e); }
}
function removeEpubAnnotation(h) {
  try { cur?.rendition?.annotations.remove(h.cfi, h.style === 'underline' ? 'underline' : 'highlight'); } catch { /* ok */ }
}

function loadEpubToc() {
  const box = $('#pToc');
  const toc = cur.epub.navigation?.toc || [];
  if (!toc.length) { box.innerHTML = '<p class="muted">Este livro não tem sumário.</p>'; return; }
  const build = items => items.map(it => {
    const a = document.createElement('a');
    a.textContent = it.label.trim();
    a.onclick = () => cur.rendition.display(it.href);
    const res = [a];
    if (it.subitems?.length) { const sub = document.createElement('div'); sub.className = 'sub'; sub.append(...build(it.subitems)); res.push(sub); }
    return res;
  }).flat();
  box.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'toc';
  wrap.append(...build(toc));
  box.append(wrap);
}

function setFont(delta) {
  state.settings.fontSize = clamp((state.settings.fontSize || 100) + delta, 60, 220);
  cur?.rendition?.themes.fontSize(state.settings.fontSize + '%');
  save();
}
$('#fIn').onclick = () => setFont(10);
$('#fOut').onclick = () => setFont(-10);

/* =========================================================
   GRIFAR / MARCAR
   ========================================================= */
const selbar = $('#selbar');
$('#selColors').innerHTML = COLORS.map(c => `<i data-c="${c.id}" title="${c.name}" style="background:${c.hex}"></i>`).join('');
selbar.addEventListener('mousedown', e => e.preventDefault()); // não perder a seleção
selbar.querySelectorAll('.seg button').forEach(b => b.onclick = () => {
  selStyle = b.dataset.style; state.settings.selStyle = selStyle; save();
  selbar.querySelectorAll('.seg button').forEach(x => x.classList.toggle('active', x === b));
});
$('#selColors').onclick = e => { const c = e.target.dataset.c; if (c) createHighlight(c); };
$('#selNote').onclick = () => createHighlight(state.settings.lastColor || 'amarelo', true);
$('#selCopy').onclick = () => {
  if (!pending) return;
  navigator.clipboard.writeText(pending.text).then(() => toast('Texto copiado.'));
  clearSelection(); hideSelbar();
};

function showSelbar(rect) {
  selbar.classList.remove('hidden');
  const bw = selbar.offsetWidth, bh = selbar.offsetHeight;
  if (isTouch) {
    // no celular o menu do sistema (copiar/compartilhar) aparece perto do texto: a barra fica embaixo
    const foot = $('.rfoot').getBoundingClientRect();
    selbar.style.top = (foot.top - bh - 10) + 'px';
    selbar.style.left = Math.max(8, (innerWidth - bw) / 2) + 'px';
    return;
  }
  let top = rect.top - bh - 10;
  if (top < 60) top = (rect.bottom ?? rect.top + rect.height) + 10;
  selbar.style.top = clamp(top, 8, innerHeight - bh - 8) + 'px';
  selbar.style.left = clamp(rect.left + rect.width / 2 - bw / 2, 8, innerWidth - bw - 8) + 'px';
}
function hideSelbar() { selbar.classList.add('hidden'); }
function clearSelection() {
  try { (pending?.contents?.window || window).getSelection().removeAllRanges(); } catch { /* ok */ }
  pending = null;
}

async function createHighlight(color, withNote) {
  if (!pending || !cur) return;
  const h = {
    id: uid(), bookId: cur.book.id, color, style: selStyle,
    text: pending.text, note: '', createdAt: Date.now(),
  };
  if (pending.kind === 'pdf') { h.page = pending.page; h.rects = pending.rects; }
  else { h.cfi = pending.cfi; h.chapter = cur.chapter || ''; h.pct = cur.book.progress; }
  state.settings.lastColor = color;
  state.highlights.push(h);
  clearSelection(); hideSelbar();
  if (h.page) drawPdfHighlights(); else addEpubAnnotation(h);
  save(); renderPanel();
  if (withNote) {
    const t = await noteBox('', h.text);
    if (t !== null) { h.note = t; save(); renderPanel(); }
  }
}

function hlPlace(h) {
  return h.page ? `Pág. ${h.page}` : (h.chapter || '') + (h.pct != null ? ` · ${Math.round(h.pct * 100)}%` : '');
}

function bookHighlights() {
  if (!cur) return [];
  const list = state.highlights.filter(h => h.bookId === cur.book.id);
  if (cur.book.type === 'pdf') return list.sort((a, b) => a.page - b.page || a.rects[0].y - b.rects[0].y);
  try { const C = new ePub.CFI(); return list.sort((a, b) => C.compare(a.cfi, b.cfi)); } catch { return list.sort((a, b) => a.createdAt - b.createdAt); }
}

function renderPanel() {
  const box = $('#pHl');
  if (!cur) { box.innerHTML = ''; return; }
  const all = bookHighlights();
  const list = panelFilter ? all.filter(h => h.color === panelFilter) : all;
  box.innerHTML = `
    <div class="pfilter">
      <i class="all ${panelFilter ? '' : 'on'}" data-f="">Todas (${all.length})</i>
      ${COLORS.map(c => `<i data-f="${c.id}" title="${c.name}" class="${panelFilter === c.id ? 'on' : ''}" style="background:${c.hex}"></i>`).join('')}
      ${all.length ? '<button id="hlExport" style="margin-left:auto;font-size:12px;padding:2px 8px" title="Salvar marcações num arquivo de texto">⬇ Exportar</button>' : ''}
    </div>
    ${list.length ? '' : `<p class="muted" style="font-size:13px">${all.length ? 'Nenhuma marcação com essa cor.' : (isTouch ? 'Segure o dedo sobre o texto e arraste para selecionar um trecho' : 'Selecione um trecho do texto com o mouse') + ' para grifar, sublinhar ou anotar.'}</p>`}
    ${list.map(h => `
      <div class="hitem" data-id="${h.id}" style="border-color:${colorHex(h.color)}">
        <q style="${h.style === 'underline' ? `text-decoration:underline ${colorHex(h.color)} 2px` : ''}">${esc(h.text)}</q>
        ${h.note ? `<div class="note">${esc(h.note)}</div>` : ''}
        <div class="meta"><span>${esc(hlPlace(h))}</span>
          <span><button data-act="note">📝</button> <button data-act="color">🎨</button> <button data-act="del">🗑</button></span></div>
      </div>`).join('')}`;
}

$('#pHl').addEventListener('click', async e => {
  const f = e.target.closest('[data-f]');
  if (f) { panelFilter = f.dataset.f || null; renderPanel(); return; }
  if (e.target.id === 'hlExport') { exportHighlights(); return; }
  const item = e.target.closest('.hitem'); if (!item) return;
  const h = state.highlights.find(x => x.id === item.dataset.id); if (!h) return;
  const act = e.target.closest('button')?.dataset.act;
  if (act === 'del') {
    state.highlights = state.highlights.filter(x => x !== h);
    if (h.page) drawPdfHighlights(); else removeEpubAnnotation(h);
    save(); renderPanel();
  } else if (act === 'note') {
    const t = await noteBox(h.note, h.text);
    if (t !== null) { h.note = t; save(); renderPanel(); }
  } else if (act === 'color') {
    const r = e.target.getBoundingClientRect();
    const opts = COLORS.map(c => ({
      label: `<span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${c.hex};vertical-align:middle"></span> ${c.name}`,
      action: () => recolor(h, c.id, h.style),
    }));
    opts.push('-', { label: h.style === 'underline' ? '🖍 Trocar para marca-texto' : 'U̲ Trocar para sublinhado', action: () => recolor(h, h.color, h.style === 'underline' ? 'highlight' : 'underline') });
    popMenu(r.left - 150, r.bottom + 4, opts);
  } else goToHighlight(h);
});

function recolor(h, color, style) {
  if (!h.page) removeEpubAnnotation(h);
  h.color = color; h.style = style;
  if (h.page) drawPdfHighlights(); else addEpubAnnotation(h);
  save(); renderPanel();
}

async function goToHighlight(h) {
  if (h.page) {
    const p = cur.pages[h.page - 1];
    if (cur.page !== h.page) showPage(h.page);
    for (let i = 0; i < 40 && !p.rendered; i++) await new Promise(r => setTimeout(r, 100));
    drawPdfHighlights(h.id);
    const d = p.wrap.querySelector('.flash');
    if (d) d.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } else cur.rendition.display(h.cfi);
}

function focusHighlight(id) {
  if ($('#panel').classList.contains('hidden')) $('#rPanelBtn').click();
  document.querySelector('.ptabs button[data-ptab=hl]').click();
  const el = document.querySelector(`.hitem[data-id="${id}"]`);
  if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.style.outline = '2px solid var(--accent)'; setTimeout(() => el.style.outline = '', 1500); }
}

function exportHighlights() {
  const b = cur.book;
  const lines = [`${b.title}${b.author ? ' — ' + b.author : ''}`, `Marcações exportadas em ${new Date().toLocaleString('pt-BR')}`, ''];
  for (const h of bookHighlights()) {
    lines.push(`[${hlPlace(h)}] (${COLORS.find(c => c.id === h.color)?.name || h.color})`);
    lines.push(`“${h.text}”`);
    if (h.note) lines.push(`Nota: ${h.note}`);
    lines.push('');
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
  a.download = `Marcações - ${b.title}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* =========================================================
   INÍCIO
   ========================================================= */
(async function init() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service worker:', e));
  }
  navigator.storage?.persist?.().catch(() => { /* ok */ });
  try {
    state = await Store.loadState();
  } catch (e) {
    toast('Não consegui carregar a biblioteca: ' + e.message, true);
  }
  state.books ||= []; state.highlights ||= []; state.settings ||= {};
  $('#sort').value = state.settings.sort || 'recent';
  await loadCovers().catch(e => console.warn(e));
  render();
  state.books.filter(b => b.processing).forEach(queueProcess);
})();
