// O que as inspeções guardam no aparelho (15/12/2026): o rascunho (para o pátio sem sinal), as fotos que ainda
// não subiram e a edição da inspeção concluída (a revisão, 16/12/2026), num IndexedDB só delas ("mkt-inspecoes") — a
// fita do site fica no dela (js/dados.js), sem mistura.
//
// A foto fica como ArrayBuffer, não como Blob: o Safari antigo perdia Blob guardado no IndexedDB. Sem IndexedDB
// (aba anônima, navegador que nega), tudo fica só na memória: funciona até fechar a aba, e a tela avisa.
//
// O que é de cada pessoa leva o dono (o e-mail de quem entrou): outra pessoa no mesmo aparelho não vê nem sobe o
// rascunho de ninguém (o banco também recusaria).

const NOME = "mkt-inspecoes";
const VERSAO = 1;

let db = null;
let modo = "";
const memoria = { rascunhos: new Map(), fotos: new Map(), cache: new Map() };

function pedido(req) {
  return new Promise((ok, erro) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => erro(req.error);
  });
}

function abrirIDB() {
  if (!globalThis.indexedDB) return Promise.reject(new Error("sem IndexedDB"));
  return new Promise((ok, erro) => {
    const req = indexedDB.open(NOME, VERSAO);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains("rascunhos")) d.createObjectStore("rascunhos", { keyPath: "id" });
      if (!d.objectStoreNames.contains("fotos")) {
        d.createObjectStore("fotos", { keyPath: "id" }).createIndex("inspecao", "inspecao_id");
      }
      if (!d.objectStoreNames.contains("cache")) d.createObjectStore("cache", { keyPath: "k" });
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => erro(req.error);
    req.onblocked = () => erro(new Error("o IndexedDB das inspeções está preso por outra aba"));
  });
}

/** "indexeddb" ou "memória" (aí o que não subiu se perde ao fechar a aba: a tela diz). */
export async function abrir() {
  if (modo) return modo;
  try {
    db = await abrirIDB();
    modo = "indexeddb";
  } catch (e) {
    db = null;
    modo = "memória";
  }
  return modo;
}
export const soNaMemoria = () => modo === "memória";

async function ler(loja, k) {
  await abrir();
  if (!db) return memoria[loja].get(k) || null;
  return (await pedido(db.transaction(loja, "readonly").objectStore(loja).get(k))) || null;
}

async function todos(loja) {
  await abrir();
  if (!db) return [...memoria[loja].values()];
  return (await pedido(db.transaction(loja, "readonly").objectStore(loja).getAll())) || [];
}

async function gravar(loja, obj) {
  await abrir();
  if (!db) { memoria[loja].set(obj.id || obj.k, obj); return; }
  const tx = db.transaction(loja, "readwrite");
  tx.objectStore(loja).put(obj);
  await new Promise((ok, erro) => { tx.oncomplete = ok; tx.onerror = () => erro(tx.error); tx.onabort = () => erro(tx.error); });
}

async function apagar(loja, k) {
  await abrir();
  if (!db) { memoria[loja].delete(k); return; }
  const tx = db.transaction(loja, "readwrite");
  tx.objectStore(loja).delete(k);
  await new Promise((ok, erro) => { tx.oncomplete = ok; tx.onerror = () => erro(tx.error); });
}

// ── o rascunho ─────────────────────────────────────────────────────────────

/** O rascunho é um objeto simples (JSON): a cópia passa pelo JSON para não levar nada da tela junto. */
export async function gravarRascunho(doc) { await gravar("rascunhos", JSON.parse(JSON.stringify(doc))); }
export const lerRascunho = id => ler("rascunhos", id);
export async function rascunhosDe(dono) { return (await todos("rascunhos")).filter(d => d && d.dono === dono); }
export const apagarRascunho = id => apagar("rascunhos", id);

// ── as fotos ───────────────────────────────────────────────────────────────

/** Guarda a foto reduzida (Blob) até ela subir. */
export async function gravarFoto({ id, inspecao_id, blob, largura, altura, dono }) {
  const dados = await blob.arrayBuffer();
  await gravar("fotos", { id, inspecao_id, dados, tipo: blob.type || "image/jpeg", largura, altura,
    bytes: dados.byteLength, dono, em: Date.now() });
}

/** A foto como Blob, ou null se não está neste aparelho. */
export async function lerFoto(id) {
  const f = await ler("fotos", id);
  return f ? { ...f, blob: new Blob([f.dados], { type: f.tipo }) } : null;
}

export const apagarFoto = id => apagar("fotos", id);

export async function fotosDa(inspecaoId) {
  await abrir();
  if (!db) return [...memoria.fotos.values()].filter(f => f.inspecao_id === inspecaoId);
  const idx = db.transaction("fotos", "readonly").objectStore("fotos").index("inspecao");
  return (await pedido(idx.getAll(inspecaoId))) || [];
}

export async function apagarFotosDa(inspecaoId) {
  for (const f of await fotosDa(inspecaoId)) await apagarFoto(f.id);
}

// ── o que veio do banco (para abrir sem sinal) ─────────────────────────────

/** O checklist, as frotas e a marca de quem cuida do checklist, da última vez que o banco respondeu — de quem
 *  entrou (outro dono não lê). */
export async function lerCache(k, dono, padrao = null) {
  const c = await ler("cache", k);
  return c && c.dono === dono ? c.v : padrao;
}
export async function gravarCache(k, dono, v) { await gravar("cache", { k, dono, v, em: Date.now() }); }

// ── a revisão da inspeção concluída (sql/12): a edição que ainda não subiu ──
// Fica junto do que veio do banco, com a chave "rev:<dono>:<inspeção>": uma edição por inspeção e por pessoa (no
// tablet de todo mundo, a edição que um deixou guardada não some quando outro edita a mesma inspeção). As fotos novas
// da revisão ficam na loja das fotos, como as do rascunho.

const chaveRevisao = (inspecaoId, dono) => `rev:${dono}:${inspecaoId}`;
export async function gravarRevisao(estado) {
  await gravar("cache", { k: chaveRevisao(estado.inspecao_id, estado.dono), dono: estado.dono, v: JSON.parse(JSON.stringify(estado)), em: Date.now() });
}
export const lerRevisao = (inspecaoId, dono) => lerCache(chaveRevisao(inspecaoId, dono), dono, null);
export const apagarRevisao = (inspecaoId, dono) => apagar("cache", chaveRevisao(inspecaoId, dono));
const ehRevisao = c => c && String(c.k).startsWith("rev:") && c.v && c.v.inspecao_id;
export async function revisoesDe(dono) {
  return (await todos("cache")).filter(c => ehRevisao(c) && c.dono === dono).map(c => c.v);
}
/** As edições de uma inspeção neste aparelho, de todo mundo (a inspeção apagada leva todas). */
export async function apagarRevisoesDa(inspecaoId) {
  for (const c of (await todos("cache")).filter(c => ehRevisao(c) && c.v.inspecao_id === inspecaoId)) await apagar("cache", c.k);
}
