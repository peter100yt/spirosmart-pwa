// Dados em memória com notificação de mudanças, gravados no servidor (com login) ou no IndexedDB (sem login).
const DB_NAME = 'registro-fc'; // nome antigo do sistema: não mudar, senão os dados locais deixam de ser encontrados
const DB_VERSION = 1;

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('patients')) db.createObjectStore('patients', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('records')) {
        const s = db.createObjectStore('records', { keyPath: 'id' });
        s.createIndex('patientId', 'patientId');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(stores, mode);
        let result;
        Promise.resolve(fn(t)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('Transação abortada'));
      }),
  );
}
const reqP = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// ------------------------------------------------------------- estado ----
const state = { patients: new Map(), records: new Map(), byPatient: new Map(), meta: {}, ready: false, rev: 0, remoto: false };
const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { state.rev++; for (const l of listeners) l(state.rev); }
export const store = state;

function indexRecord(r) {
  state.records.set(r.id, r);
  let set = state.byPatient.get(r.patientId);
  if (!set) state.byPatient.set(r.patientId, (set = new Map()));
  set.set(r.id, r);
}
function unindexRecord(r) {
  state.records.delete(r.id);
  state.byPatient.get(r.patientId)?.delete(r.id);
}

/** erradicação: "28 dias" (texto, versões anteriores) -> dias numérico, como na planilha atual */
function upgradeRecord(r) {
  if (r.type !== 'erradicacao' || !r.duracao || r.dias) return r;
  const m = String(r.duracao).match(/^\s*(\d{1,3})\s*(dias?)?\s*$/i);
  if (!m) return r;
  const { duracao, ...rest } = r;
  return { ...rest, dias: Number(m[1]) };
}

// ------------------------------------------------------- armazenamento ----
// "servidor" (remote.js) e "local" (IndexedDB) têm a mesma interface.
const local = {
  remoto: false,
  load() {
    return tx(['patients', 'records', 'meta'], 'readonly', async (t) => {
      const p = reqP(t.objectStore('patients').getAll());
      const r = reqP(t.objectStore('records').getAll());
      const ms = t.objectStore('meta');
      const keys = reqP(ms.getAllKeys());
      const vals = reqP(ms.getAll());
      const [ks, vs] = [await keys, await vals];
      return { patients: await p, records: await r, meta: Object.fromEntries(ks.map((k, i) => [k, vs[i]])) };
    });
  },
  async write({ patients, records, delPatients, delRecords }) {
    await tx(['patients', 'records'], 'readwrite', (t) => {
      const ps = t.objectStore('patients'), rs = t.objectStore('records');
      for (const id of delPatients) ps.delete(id);
      for (const id of delRecords) rs.delete(id);
      for (const p of patients) ps.put(p);
      for (const r of records) rs.put(r);
    });
    requestPersist();
    return new Map();
  },
  setMeta(meta) {
    return tx(['meta'], 'readwrite', (t) => { const s = t.objectStore('meta'); for (const [k, v] of Object.entries(meta)) s.put(v, k); });
  },
};
let fonte = local;
export function usar(servidor) { fonte = servidor; state.remoto = !!servidor.remoto; }

// itens excluídos aqui: uma leitura atrasada do servidor não pode trazê-los de volta
const excluidos = new Map();

function aplicar({ patients = [], records = [], delPatients = [], delRecords = [] }) {
  for (const id of delRecords) { const r = state.records.get(id); if (r) { excluidos.set(id, r._v ?? 0); unindexRecord(r); } }
  for (const id of delPatients) {
    const p = state.patients.get(id);
    if (p) excluidos.set(id, p._v ?? 0);
    state.patients.delete(id);
    for (const r of patientRecords(id)) { excluidos.set(r.id, r._v ?? 0); unindexRecord(r); }
    state.byPatient.delete(id);
  }
  for (const p of patients) { excluidos.delete(p.id); state.patients.set(p.id, p); }
  for (const r of records) {
    excluidos.delete(r.id);
    const old = state.records.get(r.id);
    if (old) unindexRecord(old);
    indexRecord(r);
  }
}

async function gravar(lote) {
  const l = { patients: [], records: [], delPatients: [], delRecords: [], ...lote };
  let versoes;
  try {
    versoes = await fonte.write(l);
  } catch (e) {
    if (state.remoto) sync().catch(() => {}); // mostra o que mudou no servidor
    throw e;
  }
  const v = (x) => (versoes.has(x.id) ? { ...x, _v: versoes.get(x.id) } : x);
  l.patients = l.patients.map(v);
  l.records = l.records.map(v);
  aplicar(l);
  state.meta.lastChange = Date.now();
  fonte.setMeta(state.meta).catch(() => {});
  emit();
  return l;
}

export async function load() {
  const { patients, records, meta } = await fonte.load();
  limparMemoria();
  aplicar({ patients, records: records.map(upgradeRecord) });
  state.meta = meta;
  state.ready = true;
  emit();
}

export function limparMemoria() {
  state.patients.clear(); state.records.clear(); state.byPatient.clear(); excluidos.clear();
  state.meta = {};
  state.ready = false;
}

/** traz as alterações feitas por outras pessoas (só com servidor) */
let sincronizando = null;
export function sync() {
  if (!state.remoto || !state.ready) return Promise.resolve();
  if (!sincronizando) {
    sincronizando = (async () => {
      const n = await fonte.novidades();
      if (!n || !state.ready) return;
      const novo = (mapa) => (x) => (mapa.has(x.id) ? x._v > (mapa.get(x.id)._v ?? 0) : !(excluidos.has(x.id) && x._v <= excluidos.get(x.id)));
      const lote = {
        patients: n.patients.filter(novo(state.patients)),
        records: n.records.map(upgradeRecord).filter(novo(state.records)),
        delPatients: n.delPatients.filter((id) => state.patients.has(id)),
        delRecords: n.delRecords.filter((id) => state.records.has(id)),
      };
      if (Object.values(lote).some((x) => x.length)) { aplicar(lote); emit(); }
    })().finally(() => { sincronizando = null; });
  }
  return sincronizando;
}

export function patientRecords(pid) {
  return [...(state.byPatient.get(pid)?.values() || [])];
}

const carimbar = (x) => { const now = Date.now(); return { ...x, id: x.id || uid(), createdAt: x.createdAt || now, updatedAt: now }; };

export async function savePatient(p) {
  return (await gravar({ patients: [carimbar(p)] })).patients[0];
}

export async function deletePatient(id) {
  await gravar({ delPatients: [id], delRecords: patientRecords(id).map((r) => r.id) });
}

export async function saveRecord(r) {
  return (await gravar({ records: [carimbar(r)] })).records[0];
}

export async function saveRecords(list) {
  return (await gravar({ records: list.map(carimbar) })).records;
}

export async function deleteRecord(id) {
  const r = state.records.get(id);
  await gravar({ delRecords: [id] });
  return r;
}

/** grava paciente + registros; deleteIds = registros antigos que saem */
export async function bulkImport(items, { replaceAll = false } = {}) {
  // quem vem de planilha ou backup não tem versão: usa a que está aberta agora
  const comVersao = (mapa) => (x) => (x._v === undefined && mapa.get(x.id)?._v !== undefined ? { ...x, _v: mapa.get(x.id)._v } : x);
  const patients = items.map((i) => i.patient).map(comVersao(state.patients));
  const records = items.flatMap((i) => i.records).map(upgradeRecord).map(comVersao(state.records));
  const ficam = new Set([...patients, ...records].map((x) => x.id));
  await gravar({
    patients, records,
    delPatients: replaceAll ? [...state.patients.keys()].filter((id) => !ficam.has(id)) : [],
    delRecords: (replaceAll ? [...state.records.keys()] : items.flatMap((i) => i.deleteIds || [])).filter((id) => !ficam.has(id)),
  });
}

export async function setMeta(key, value) {
  state.meta[key] = value;
  await fonte.setMeta(state.meta);
  emit();
}

let persistAsked = false;
function requestPersist() {
  if (persistAsked) return;
  persistAsked = true;
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
}

export function snapshot() {
  const semVersao = ({ _v, ...x }) => x;
  return {
    patients: [...state.patients.values()].map(semVersao),
    records: [...state.records.values()].map(semVersao),
  };
}

// ------------------------------- dados que ficaram neste navegador antes do login ----
export async function lerLocal() {
  const { patients, records } = await local.load();
  return { patients, records: records.map(upgradeRecord) };
}
export function apagarLocal() {
  return tx(['patients', 'records', 'meta'], 'readwrite', (t) => { for (const n of ['patients', 'records', 'meta']) t.objectStore(n).clear(); });
}
