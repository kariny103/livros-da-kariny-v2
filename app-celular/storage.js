'use strict';
/* =========================================================
   Armazenamento no próprio aparelho (IndexedDB).
   Substitui o server.py da versão para computador.

   Lojas:
     estado  -> "biblioteca": texto JSON (livros, marcações, configurações)
     livros  -> nome do arquivo -> Blob (PDF/EPUB)
     capas   -> id do livro -> Blob (JPEG)
     locais  -> id do livro -> texto (índice de posições do EPUB)
   ========================================================= */
const Store = (() => {
  const DB_NAME = 'minha-biblioteca-v2';
  const STORES = ['estado', 'livros', 'capas', 'locais'];
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((ok, fail) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
    return dbPromise;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((ok, fail) => {
      const t = db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => ok(r?.result);
      t.onerror = () => fail(t.error);
      t.onabort = () => fail(t.error || new Error('Operação cancelada (talvez falte espaço no aparelho).'));
    });
  }
  const get = (s, k) => tx(s, 'readonly', st => st.get(k));
  const put = (s, k, v) => tx(s, 'readwrite', st => st.put(v, k));
  const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));
  const keys = s => tx(s, 'readonly', st => st.getAllKeys());

  /* ---------- tipo e nome do arquivo ---------- */
  function detectType(head, name, ctype = '') {
    const txt = new TextDecoder('latin1').decode(head);
    if (txt.slice(0, 1024).includes('%PDF')) return 'pdf';
    if (txt.startsWith('PK') && (txt.slice(0, 200).includes('application/epub+zip') || /\.epub$/i.test(name) || ctype.includes('epub'))) return 'epub';
    return null;
  }
  function safeName(name) {
    name = String(name || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[ .]+|[ .]+$/g, '') || 'livro';
    const i = name.lastIndexOf('.');
    const stem = i > 0 ? name.slice(0, i) : name, ext = i > 0 ? name.slice(i) : '';
    return stem.slice(0, 140) + ext;
  }
  async function uniqueName(name) {
    const existing = new Set(await keys('livros'));
    const i = name.lastIndexOf('.');
    const stem = name.slice(0, i), ext = name.slice(i);
    let n = name, k = 2;
    while (existing.has(n)) n = `${stem} (${k++})${ext}`;
    return n;
  }

  /** Guarda um PDF/EPUB e devolve { file, type, size } (mesmo formato do server.py). */
  async function storeFile(blob, name, ctype = '') {
    const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
    const type = detectType(head, name, ctype);
    if (!type) throw new Error('O arquivo não é um PDF ou EPUB válido.');
    let clean = safeName(name);
    if (!/\.(pdf|epub)$/i.test(clean)) clean += '.' + type;
    clean = clean.replace(/\.(pdf|epub)$/i, m => m.toLowerCase());
    const file = await uniqueName(clean);
    await put('livros', file, blob);
    return { file, type, size: blob.size };
  }

  /* ---------- API usada pelo app.js ---------- */
  async function loadState() {
    const raw = await get('estado', 'biblioteca');
    return raw ? JSON.parse(raw) : { books: [], highlights: [], settings: {} };
  }
  const saveState = state => put('estado', 'biblioteca', JSON.stringify(state));
  const getFile = file => get('livros', file);
  const putCover = (id, blob) => put('capas', id, blob);
  const getCover = id => get('capas', id);
  const getLocais = id => get('locais', id);
  const putLocais = (id, text) => put('locais', id, text);
  async function deleteBook(file, id) {
    if (file) await del('livros', file);
    if (id) { await del('capas', id); await del('locais', id); }
  }

  /* ---------- backup (.zip no mesmo formato da pasta "acervo" do computador) ----------
     livros/<arquivo>   capas/<id>.jpg   dados/biblioteca.json   dados/locais/<id>.json */
  async function exportZip(state, onProgress) {
    const zip = new JSZip();
    zip.file('dados/biblioteca.json', JSON.stringify(state));
    let i = 0;
    for (const b of state.books) {
      onProgress?.(++i, state.books.length);
      const f = await getFile(b.file);
      if (f) zip.file('livros/' + b.file, f, { compression: 'STORE' });
      const c = await getCover(b.id);
      if (c) zip.file(`capas/${b.id}.jpg`, c, { compression: 'STORE' });
      const l = await getLocais(b.id);
      if (l) zip.file(`dados/locais/${b.id}.json`, l);
    }
    return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
  }

  /** Junta um backup à biblioteca atual. Devolve quantos livros foram adicionados. */
  async function importZip(zipFile, state, onProgress) {
    // nomes com acento: tenta UTF-8; se não for, lê byte a byte (zips antigos do Windows)
    const decodeFileName = bytes => {
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { return new TextDecoder('latin1').decode(bytes); }
    };
    const zip = await JSZip.loadAsync(zipFile, { decodeFileName });
    // caminhos com "\" (zip feito pelo PowerShell) viram "/"
    const files = new Map(Object.values(zip.files).filter(e => !e.dir).map(e => [e.name.replace(/\\/g, '/'), e]));
    const dbPath = [...files.keys()].find(p => /(^|\/)dados\/biblioteca\.json$/.test(p));
    if (!dbPath) throw new Error('Este .zip não parece um backup dos Livros da Kariny (falta dados/biblioteca.json).');
    const prefix = dbPath.slice(0, -'dados/biblioteca.json'.length);
    const data = JSON.parse(await files.get(dbPath).async('string'));
    const haveIds = new Set(state.books.map(b => b.id));
    const novos = (data.books || []).filter(b => !haveIds.has(b.id));
    const bookPaths = [...files.keys()].filter(p => p.startsWith(prefix + 'livros/') && !p.slice(prefix.length + 7).includes('/'));
    const used = new Set();
    const ascii = s => s.normalize('NFD').replace(/[^\x20-\x7e]/g, '').toLowerCase();
    const base = p => p.slice(p.lastIndexOf('/') + 1);
    const findPath = b => {
      const exact = prefix + 'livros/' + b.file;
      if (files.has(exact)) return exact;
      // nome com acento gravado de outro jeito: compara sem acentos e, se preciso, pelo tamanho
      const free = bookPaths.filter(p => !used.has(p));
      return free.find(p => ascii(base(p)) === ascii(b.file))
        || free.find(p => b.size && files.get(p)._data?.uncompressedSize === b.size && base(p).toLowerCase().endsWith('.' + b.type));
    };
    let added = 0, i = 0;
    for (const b of novos) {
      onProgress?.(++i, novos.length);
      const path = findPath(b);
      if (!path) continue;
      used.add(path);
      const blob = new Blob([await files.get(path).async('arraybuffer')], { type: b.type === 'pdf' ? 'application/pdf' : 'application/epub+zip' });
      const res = await storeFile(blob, b.file);
      b.file = res.file;
      delete b.processing;
      const cover = files.get(`${prefix}capas/${b.id}.jpg`);
      if (cover) await putCover(b.id, new Blob([await cover.async('arraybuffer')], { type: 'image/jpeg' }));
      else b.coverV = 0;
      const loc = files.get(`${prefix}dados/locais/${b.id}.json`);
      if (loc) await putLocais(b.id, await loc.async('string'));
      state.books.push(b);
      added++;
    }
    const bookIds = new Set(state.books.map(b => b.id));
    const hlIds = new Set(state.highlights.map(h => h.id));
    for (const h of data.highlights || []) if (!hlIds.has(h.id) && bookIds.has(h.bookId)) state.highlights.push(h);
    if (!Object.keys(state.settings).length) state.settings = data.settings || {};
    return added;
  }

  return { loadState, saveState, storeFile, getFile, putCover, getCover, getLocais, putLocais, deleteBook, exportZip, importZip };
})();
