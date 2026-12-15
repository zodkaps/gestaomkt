// As inspeções no banco (sql/09_inspecoes.sql) e no aparelho (js/inspecoes/local.js), 15/12/2026.
//
// O rascunho mora primeiro no aparelho: o inspetor responde o checklist no pátio, sem sinal, e nada se perde. Cada
// mudança marca o que mudou como "sujo" (com o número da mudança) e, com sinal, sobe na ordem que o banco exige: a
// inspeção (o banco cria os itens do checklist), as respostas, as irregularidades, as fotos (o arquivo no Storage e
// depois a linha). O que subiu enquanto a pessoa mexia de novo continua sujo — o número da mudança diz.
//
// Quem decide é o banco: as regras de quem pode o quê e do que falta para concluir estão nos gatilhos e na RLS. O
// site confere antes (js/inspecoes/regras.js) só para dizer à pessoa o que falta, com as mesmas palavras.
//
// O que não cabe aqui: OS no Protheus. O site guarda só o número da OS que já existe (o tratamento do PCM).

import * as nuvem from "../nuvem.js";
import * as pessoas from "../pessoas.js";
import * as R from "./regras.js";
import * as L from "./local.js";
import { reduzir } from "./fotos.js";

export const BUCKET = "inspecoes";
export const caminhoFoto = (inspecaoId, fotoId) => `fotos/${inspecaoId}/${fotoId}.jpg`;
/** Fotos por irregularidade (ou por item): o relatório fica legível e o pátio não sobe um álbum no 3G. */
export const FOTOS_POR_REGISTRO = 8;

const agora = () => new Date().toISOString();
const dono = () => nuvem.emailAtual();
const enc = encodeURIComponent;

// ── o erro em palavras de gente ────────────────────────────────────────────

export function semRede(e) {
  return e instanceof TypeError ||
    /não respondeu|failed to fetch|networkerror|network request|load failed|internet/i.test(String(e && e.message));
}

export const FALTA_09 = "As inspeções ainda não estão no banco: falta rodar sql/09_inspecoes.sql no SQL Editor do Supabase.";

/** A mensagem que a pessoa lê. O P0001 é uma regra do banco, já escrita para ela (os gatilhos do 09). */
export function mensagem(e) {
  if (!e) return "";
  if (semRede(e)) return "Sem sinal agora: o que você fez está guardado neste aparelho e sobe quando o sinal voltar.";
  const c = String(e.codigo || "");
  if (c === "P0001") return e.message;
  if (c === "PGRST205" || c === "PGRST202" || c === "42P01" || c === "42883") return FALTA_09;
  if (c === "42501" || c === "403") {
    return "O banco recusou: isto não é do seu acesso, ou a inspeção não é mais um rascunho seu.";
  }
  if (c === "23514") return "O banco recusou um valor fora do limite (texto longo demais ou fora da lista).";
  if (c === "23503") return "Falta no banco uma parte de que isto depende. Tente de novo; se repetir, avise o PCM.";
  if (c === "404" && /bucket/i.test(String(e.message))) return FALTA_09;
  if (e.status === 401) return "Sua sessão venceu. Entre de novo com a sua senha.";
  if (e.status === 413 || /too large|maximum allowed size|payload/i.test(String(e.message))) {
    return "O arquivo é grande demais para o banco.";
  }
  return String(e.message || e);
}

/** Erro com a mensagem pronta e o original guardado (a tela mostra a primeira; o teste confere o segundo). */
function traduzido(e) {
  const t = new Error(mensagem(e));
  t.original = e;
  t.semRede = semRede(e);
  t.codigo = e && e.codigo;
  return t;
}

const jaExiste = e => String(e && e.codigo) === "409" || /duplicate|already exists/i.test(String(e && e.message));

// ── o que o banco sabe e serve a todas as telas ────────────────────────────

/** Lê do banco e guarda; sem sinal, devolve a última cópia deste aparelho (`guardado: true`). */
async function comCopia(chave, ler) {
  try {
    const v = await ler();
    await L.gravarCache(chave, dono(), v).catch(() => {});
    return v;
  } catch (e) {
    if (!semRede(e)) throw traduzido(e);
    const v = await L.lerCache(chave, dono(), null);
    if (v == null) throw traduzido(e);
    return Array.isArray(v) ? Object.assign(v.slice(), { guardado: true }) : { ...v, guardado: true };
  }
}

/** O checklist inteiro (modelos, grupos e componentes, os inativos também: quem cuida do checklist vê todos). */
export function checklist() {
  return comCopia("checklist", async () => {
    const [modelos, grupos, componentes] = await Promise.all([
      nuvem.rest("checklist_modelos?select=*&order=nome.asc"),
      nuvem.rest("checklist_grupos?select=*&order=ordem.asc,nome.asc"),
      nuvem.rest("checklist_componentes?select=*&order=ordem.asc,nome.asc"),
    ]);
    return { modelos: modelos || [], grupos: grupos || [], componentes: componentes || [], em: Date.now() };
  });
}

/** As frotas da Nova inspeção: as da fita e as do cadastro antigo, uma por frota, com o tipo quando se sabe. */
export function frotas() {
  return comCopia("frotas", async () => R.juntarFrotas(await nuvem.rest("rpc/frotas_inspecao", { metodo: "POST", corpo: {} })));
}

/** Este acesso cuida do checklist (a marca `inspecoes_admin`, que o Mateus põe no SQL Editor)? */
export async function souAdmin() {
  try {
    const v = (await nuvem.rest("rpc/admin_inspecoes", { metodo: "POST", corpo: {} })) === true;
    await L.gravarCache("admin", dono(), v).catch(() => {});
    return v;
  } catch (e) {
    return !!(await L.lerCache("admin", dono(), false));
  }
}

// ── o rascunho ─────────────────────────────────────────────────────────────

const CAMPOS_CABECALHO = ["frota", "frota_na_lista", "tipo_veiculo", "data", "local", "obs_gerais"];
const CAMPOS_IRREGULARIDADE = ["id", "inspecao_id", "origem", "componente_id", "grupo", "componente", "descricao",
  "observacao", "prioridade"];

/** O documento do rascunho a partir do que veio do banco (abrir em outro aparelho, ou conferir o deste). */
function docDoBanco(insp, itens, irregs, fotos) {
  return {
    ...insp, dono: dono(), rev: 0, _sujo_cab: 0, no_banco: true, avisos: [],
    itens: R.ordenarItens(itens.map(x => ({ ...x, _sujo: 0 }))),
    irregularidades: irregs.map(r => ({ ...r, _sujo: 0, _no_banco: true })),
    fotos: fotos.map(f => ({ ...f, _subiu: true })),
    apagar: { irregularidades: [], fotos: [], arquivos: [] },
  };
}

async function lerDoBanco(id) {
  const [insp] = (await nuvem.rest(`inspecoes?id=eq.${enc(id)}&select=*`)) || [];
  if (!insp) return null;
  const [itens, irregs, fotos] = await Promise.all([
    nuvem.rest(`inspecao_itens?inspecao_id=eq.${enc(id)}&select=*`),
    nuvem.rest(`inspecao_irregularidades?inspecao_id=eq.${enc(id)}&select=*&order=criada_em.asc`),
    nuvem.rest(`inspecao_fotos?inspecao_id=eq.${enc(id)}&select=*&order=criada_em.asc`),
  ]);
  return { insp, itens: itens || [], irregs: irregs || [], fotos: fotos || [] };
}

export class Rascunho {
  constructor(doc) {
    this.doc = doc;
    doc.avisos = doc.avisos || [];
    doc.apagar = doc.apagar || { irregularidades: [], fotos: [], arquivos: [] };
    doc.apagar.arquivos = doc.apagar.arquivos || [];
    this.ouvintes = new Set();
    this.estado = { subindo: false, semRede: false, erro: "", em: 0 };
    this._tGuardar = null;
    this._tSubir = null;
    this._subindo = null;
    this._deNovo = false;
  }

  /** Uma inspeção nova, no aparelho. O checklist é o deste aparelho (o mais novo que o banco deu); o banco copia o
   *  dele quando a inspeção chega, e as respostas são conferidas com ele (ver `_conciliar`). */
  static async nova({ frota, frota_na_lista = true, tipo_veiculo = "", data, local = "" }, ck) {
    const f = R.limparFrota(frota);
    if (!f) throw new Error("Escolha ou digite a frota.");
    if (!data) throw new Error("Falta a data da inspeção.");
    const modelo = R.modeloPara(ck.modelos, tipo_veiculo);
    const itens = modelo ? R.itensDoModelo(modelo.id, ck.grupos, ck.componentes) : [];
    if (!itens.length) throw new Error("O checklist não tem componentes ativos: peça a quem cuida do checklist para cadastrar.");
    const doc = {
      id: R.novoId(), numero: null, frota: f, frota_na_lista: !!frota_na_lista, tipo_veiculo: tipo_veiculo || "",
      modelo_id: modelo.id, inspetor: pessoas.nome(), registrada_por: pessoas.nome(), dono: dono(),
      data, local: String(local || "").trim(), obs_gerais: "", situacao: "rascunho", origem: "site",
      iniciada_em: agora(), atualizado_em: agora(), concluida_em: null,
      rev: 1, _sujo_cab: 1, no_banco: false, avisos: [],
      itens: itens.map(x => ({ ...x, _sujo: 0 })), irregularidades: [], fotos: [],
      apagar: { irregularidades: [], fotos: [], arquivos: [] },
    };
    const r = new Rascunho(doc);
    abertos.set(chaveAberto(doc.id), r);
    await r.guardar();
    r.agendar(0);
    return r;
  }

  /** Abre um rascunho: o do aparelho, conferido com o banco quando há sinal; sem cópia aqui, o do banco. O mesmo
   *  rascunho aberto duas vezes é o mesmo objeto (duas cópias subindo juntas gravariam uma por cima da outra). */
  static async abrir(id) {
    const k = chaveAberto(id);
    if (abertos.has(k)) return abertos.get(k);
    const r = await Rascunho._abrir(id);
    if (!r.somenteLeitura) abertos.set(k, r);
    return r;
  }

  static async _abrir(id) {
    // a cópia de outra pessoa neste aparelho (o que ela ainda não subiu) não é de quem entrou: vale a do banco
    const guardada = await L.lerRascunho(id);
    const local = guardada && guardada.dono === dono() ? guardada : null;
    const r = local ? new Rascunho(local) : null;
    try {
      const b = await lerDoBanco(id);
      if (!b) {
        if (r) return r;                         // ainda não subiu
        throw new Error("Essa inspeção não está no banco nem neste aparelho.");
      }
      if (!r) {
        const novo = new Rascunho(docDoBanco(b.insp, b.itens, b.irregs, b.fotos));
        if (!novo.somenteLeitura) await novo.guardar();
        return novo;
      }
      r._juntarDoBanco(b);
      await r.guardar();
      return r;
    } catch (e) {
      if (r && semRede(e)) return r;
      throw e.original ? e : (e.codigo || e.status || semRede(e)) ? traduzido(e) : e;
    }
  }

  /** O rascunho é de quem entrou? (O banco também recusa; a tela nem oferece mexer no de outra pessoa.) */
  get ehMeu() { return this.doc.registrada_por === pessoas.nome() || this.doc.dono === dono() && !this.doc.no_banco; }
  get somenteLeitura() { return this.doc.situacao !== "rascunho" || !this.ehMeu; }

  aoMudar(fn) { this.ouvintes.add(fn); return () => this.ouvintes.delete(fn); }
  anunciar() { for (const fn of this.ouvintes) { try { fn(this); } catch (e) { /* a tela se vira */ } } }

  /** Quantas mudanças ainda não chegaram ao banco. */
  pendentes() {
    const d = this.doc;
    return (d._sujo_cab || !d.no_banco ? 1 : 0) + d.itens.filter(x => x._sujo).length +
      d.irregularidades.filter(r => r._sujo).length + d.fotos.filter(f => !f._subiu).length +
      d.apagar.irregularidades.length + d.apagar.fotos.length;
  }

  contas() { return R.contar(this.doc); }
  faltas() { return R.faltasParaConcluir(this.doc); }

  _exigirRascunho() {
    if (this.doc.situacao !== "rascunho") throw new Error(`Esta inspeção já foi ${this.doc.situacao === "concluida" ? "concluída" : "descartada"}: não muda mais.`);
    if (!this.ehMeu) throw new Error(`Este rascunho é de ${this.doc.registrada_por}: só quem começou preenche e conclui.`);
  }
  _marca() { return ++this.doc.rev; }
  _mudou() {
    this.doc.atualizado_em = agora();
    this.anunciar();
    this.agendar();
  }

  // ── o que a tela muda ──

  mudarCabecalho(campos) {
    this._exigirRascunho();
    const d = this.doc;
    let mudou = false;
    for (const k of CAMPOS_CABECALHO) {
      if (!(k in campos)) continue;
      let v = campos[k];
      if (k === "frota") v = R.limparFrota(v).slice(0, R.LIMITES.frota);
      if (k === "frota" && !v) throw new Error("A frota não pode ficar vazia.");
      if (k === "data" && !v) throw new Error("A data não pode ficar vazia.");
      if (typeof v === "string" && k !== "frota") v = v.slice(0, R.LIMITES[k] || 4000);
      if (d[k] !== v) { d[k] = v; mudou = true; }
    }
    if (mudou) { d._sujo_cab = this._marca(); this._mudou(); }
  }

  item(componenteId) { return this.doc.itens.find(x => x.componente_id === componenteId) || null; }
  irregularidadesDo(componenteId) {
    return this.doc.irregularidades.filter(r => r.origem === "checklist" && r.componente_id === componenteId);
  }
  fotosDe({ irregularidadeId = null, componenteId = null }) {
    return this.doc.fotos.filter(f => irregularidadeId ? f.irregularidade_id === irregularidadeId
      : (!f.irregularidade_id && f.componente_id === componenteId));
  }

  /** A resposta de um componente. Marcar "Irregularidade" já abre o registro dela (em branco: a descrição e a
   *  prioridade a pessoa preenche); tirar a marca apaga as irregularidades do item — a tela pergunta antes e
   *  passa `apagarIrregularidades: true`. Devolve a irregularidade aberta, quando abre uma. */
  responder(componenteId, { resultado, justificativa, observacao, apagarIrregularidades = false } = {}) {
    this._exigirRascunho();
    const x = this.item(componenteId);
    if (!x) throw new Error("Esse componente não está no checklist desta inspeção.");
    let mudou = false, aberta = null;
    if (resultado !== undefined && resultado !== x.resultado) {
      if (!(resultado in R.RESULTADOS)) throw new Error("Resposta desconhecida.");
      const presas = this.irregularidadesDo(componenteId);
      if (x.resultado === "irregular" && presas.length) {
        if (!apagarIrregularidades) {
          const e = new Error("Este item tem irregularidade registrada: tirar a marca apaga o registro e as fotos dele.");
          e.precisaConfirmar = presas.length;
          throw e;
        }
        for (const r of presas) this._tirarIrregularidade(r.id);
      }
      x.resultado = resultado;
      if (resultado !== "na") x.justificativa = "";
      mudou = true;
      if (resultado === "irregular" && !this.irregularidadesDo(componenteId).length) {
        aberta = this._novaIrregularidade({ origem: "checklist", componente_id: componenteId, grupo: x.grupo,
          componente: x.componente });
      }
    }
    if (justificativa !== undefined) {
      const v = String(justificativa).slice(0, R.LIMITES.justificativa);
      if (v !== x.justificativa) { x.justificativa = v; mudou = true; }
    }
    if (observacao !== undefined) {
      const v = String(observacao).slice(0, R.LIMITES.observacao);
      if (v !== x.observacao) { x.observacao = v; mudou = true; }
    }
    if (mudou) { x._sujo = this._marca(); this._mudou(); }
    return aberta || this.irregularidadesDo(componenteId)[0] || null;
  }

  _novaIrregularidade(campos) {
    const r = { id: R.novoId(), inspecao_id: this.doc.id, origem: "checklist", componente_id: null, grupo: "",
      componente: "", descricao: "", observacao: "", prioridade: null, criada_em: agora(), ...campos,
      _sujo: this._marca(), _no_banco: false };
    this.doc.irregularidades.push(r);
    return r;
  }

  /** Mais uma irregularidade no mesmo componente do checklist (o item já está marcado). */
  outraIrregularidade(componenteId) {
    this._exigirRascunho();
    const x = this.item(componenteId);
    if (!x || x.resultado !== "irregular") throw new Error("Marque o item como irregularidade primeiro.");
    const r = this._novaIrregularidade({ origem: "checklist", componente_id: componenteId, grupo: x.grupo, componente: x.componente });
    this._mudou();
    return r;
  }

  /** A irregularidade que não está no checklist. Não mexe no checklist: vai à parte, para a mesma fila do PCM. */
  novaAdicional({ grupo = "", componente = "", descricao = "", observacao = "", prioridade = null } = {}) {
    this._exigirRascunho();
    const comp = String(componente).trim().slice(0, R.LIMITES.componente);
    if (!comp) throw new Error("Diga qual é o componente (ou o lugar) da irregularidade.");
    const r = this._novaIrregularidade({ origem: "adicional", grupo: String(grupo).trim().slice(0, R.LIMITES.grupo),
      componente: comp, descricao: String(descricao).slice(0, R.LIMITES.descricao),
      observacao: String(observacao).slice(0, R.LIMITES.observacao), prioridade: R.prioridadeValida(prioridade) });
    this._mudou();
    return r;
  }

  /** Muda a descrição, a observação e a prioridade (e, na adicional, o componente e o grupo). */
  mudarIrregularidade(id, campos = {}) {
    this._exigirRascunho();
    const r = this.doc.irregularidades.find(x => x.id === id);
    if (!r) throw new Error("Essa irregularidade não está mais nesta inspeção.");
    let mudou = false;
    const por = (k, v) => { if (r[k] !== v) { r[k] = v; mudou = true; } };
    if ("descricao" in campos) por("descricao", String(campos.descricao).slice(0, R.LIMITES.descricao));
    if ("observacao" in campos) por("observacao", String(campos.observacao).slice(0, R.LIMITES.observacao));
    if ("prioridade" in campos) por("prioridade", R.prioridadeValida(campos.prioridade));
    if (r.origem === "adicional") {
      if ("componente" in campos) {
        const c = String(campos.componente).trim().slice(0, R.LIMITES.componente);
        if (!c) throw new Error("O componente da irregularidade adicional não pode ficar vazio.");
        por("componente", c);
      }
      if ("grupo" in campos) por("grupo", String(campos.grupo).trim().slice(0, R.LIMITES.grupo));
    }
    if (mudou) { r._sujo = this._marca(); this._mudou(); }
  }

  /** Apaga a irregularidade (e as fotos dela). A do checklist sozinha no item tira a marca do item? Não: o item
   *  continua "irregular" e a conferência acusa — quem decide é a pessoa (a tela oferece trocar a resposta). */
  apagarIrregularidade(id) {
    this._exigirRascunho();
    this._tirarIrregularidade(id);
    this._mudou();
  }

  _tirarIrregularidade(id) {
    const d = this.doc;
    const r = d.irregularidades.find(x => x.id === id);
    if (!r) return;
    for (const f of d.fotos.filter(f => f.irregularidade_id === id)) this._tirarFoto(f.id);
    d.irregularidades = d.irregularidades.filter(x => x.id !== id);
    if (r._no_banco) d.apagar.irregularidades.push(id);
  }

  /** Uma foto (da câmera ou do arquivo) para a irregularidade ou para o item: reduzida e guardada aqui até subir.
   *  `preparada` é a foto que já vem reduzida ({ blob, largura, altura, bytes }: a importação de relatório antigo e
   *  o teste fora do navegador, que não tem canvas). */
  async anexarFoto(arquivo, { irregularidadeId = null, componenteId = null } = {}, { preparada = null } = {}) {
    this._exigirRascunho();
    const d = this.doc;
    if (irregularidadeId && !d.irregularidades.some(r => r.id === irregularidadeId)) throw new Error("Essa irregularidade não está mais nesta inspeção.");
    if (!irregularidadeId && !this.item(componenteId)) throw new Error("Esse componente não está no checklist desta inspeção.");
    if (this.fotosDe({ irregularidadeId, componenteId }).length >= FOTOS_POR_REGISTRO) {
      throw new Error(`Cabem até ${FOTOS_POR_REGISTRO} fotos por registro.`);
    }
    const red = preparada || await reduzir(arquivo);
    const id = R.novoId();
    await L.gravarFoto({ id, inspecao_id: d.id, blob: red.blob, largura: red.largura, altura: red.altura, dono: dono() });
    const f = { id, inspecao_id: d.id, irregularidade_id: irregularidadeId || null,
      componente_id: irregularidadeId ? null : componenteId, largura: red.largura, altura: red.altura,
      bytes: red.bytes, autor: d.registrada_por, criada_em: agora(), caminho: caminhoFoto(d.id, id), _subiu: false };
    d.fotos.push(f);
    this._mudou();
    return f;
  }

  apagarFoto(fotoId) {
    this._exigirRascunho();
    this._tirarFoto(fotoId);
    this._mudou();
  }

  _tirarFoto(fotoId) {
    const d = this.doc;
    const f = d.fotos.find(x => x.id === fotoId);
    if (!f) return;
    d.fotos = d.fotos.filter(x => x.id !== fotoId);
    if (f._subiu) d.apagar.fotos.push(fotoId);
    L.apagarFoto(fotoId).catch(() => {});
  }

  // ── guardar e subir ──

  /** Grava no aparelho já (a tela chama antes de sair). */
  async guardar() {
    clearTimeout(this._tGuardar);
    this._tGuardar = null;
    // guarda o rascunho de quem entrou, e a concluída dele até o relatório sair (as fotos ficam à mão)
    if (!this.ehMeu || this.doc.situacao === "descartada" || esquecidos.has(this.doc.id)) return;
    await L.gravarRascunho(this.doc);
  }

  /** Guarda daqui a pouco e sobe logo depois (várias mudanças seguidas viram uma viagem só). */
  agendar(msSubir = 1500) {
    clearTimeout(this._tGuardar);
    this._tGuardar = setTimeout(() => { this.guardar().catch(() => {}); }, 250);
    clearTimeout(this._tSubir);
    this._tSubir = setTimeout(() => { this.subir().catch(() => {}); }, msSubir);
  }

  /** A tela saiu: grava o que falta e, se houver sinal, sobe (sem ninguém olhando; o erro fica para a próxima). */
  async soltar() {
    this.ouvintes.clear();
    await this.guardar().catch(() => {});
    if (!this.somenteLeitura && this.pendentes()) this.subir().catch(() => {});
  }

  /** Sobe o que está sujo. Uma subida por vez; o que mudou durante ela sobe na volta seguinte. Devolve o estado:
   *  { ok, semRede, erro, pendentes }. Erro do banco não se perde: fica em `estado.erro` para a tela mostrar. */
  async subir() {
    if (this._subindo) { this._deNovo = true; return this._subindo; }
    if (this.somenteLeitura) return this.estado;
    this._subindo = (async () => {
      this.estado = { ...this.estado, subindo: true };
      this.anunciar();
      try {
        if (!nuvem.autenticado()) throw Object.assign(new Error("Sem sessão no banco: entre com a sua senha para subir."), { semSessao: true });
        let voltas = 0;
        do { this._deNovo = false; await this._subirUmaVez(); } while (this._deNovo && ++voltas < 5);
        this.estado = { subindo: false, ok: true, semRede: false, erro: "", em: Date.now() };
      } catch (e) {
        this.estado = { subindo: false, ok: false, semRede: semRede(e), erro: e.semSessao ? e.message : mensagem(e),
          codigo: e.codigo || "", em: Date.now() };
      } finally {
        this._subindo = null;
        await this.guardar().catch(() => {});
        this.anunciar();
      }
      return { ...this.estado, pendentes: this.pendentes() };
    })();
    return this._subindo;
  }

  async _subirUmaVez() {
    const d = this.doc;
    if (d.situacao !== "rascunho") return;
    const id = enc(d.id);

    // 1. a inspeção (o banco cria os itens), ou o cabeçalho que mudou
    if (!d.no_banco) {
      const s0 = d._sujo_cab;
      const corpo = { id: d.id, origem: "site", inspetor: d.inspetor, registrada_por: d.registrada_por,
        modelo_id: d.modelo_id };
      for (const k of CAMPOS_CABECALHO) corpo[k] = d[k];
      const linhas = await nuvem.rest("inspecoes?on_conflict=id", { metodo: "POST",
        prefer: "resolution=ignore-duplicates,return=representation", corpo: [corpo] });
      // já estava lá (a resposta da primeira vez se perdeu): vem vazio, e a leitura confirma
      const linha = (linhas && linhas[0]) || ((await nuvem.rest(`inspecoes?id=eq.${id}&select=*`)) || [])[0];
      if (!linha) throw new Error("O banco não guardou a inspeção. Tente de novo.");
      // o banco assina com o nome da tabela `pessoas` (pode ter mudado depois que este aparelho a leu)
      if (linha.registrada_por !== d.registrada_por && linha.registrada_por !== pessoas.nome()) {
        throw new Error("Essa inspeção é de outra pessoa.");
      }
      d.no_banco = true;
      for (const k of ["modelo_id", "inspetor", "registrada_por", "iniciada_em"]) d[k] = linha[k];
      if (d._sujo_cab === s0) d._sujo_cab = 0;      // o que mudou enquanto subia continua sujo e sobe logo abaixo
      await this._conciliar();
    }
    if (d._sujo_cab) {
      const s0 = d._sujo_cab;
      const corpo = {};
      for (const k of CAMPOS_CABECALHO) corpo[k] = d[k];
      const r = await nuvem.rest(`inspecoes?id=eq.${id}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo });
      if (!r || !r.length) await this._naoEMaisRascunho();
      if (d._sujo_cab === s0) d._sujo_cab = 0;
    }

    // 2. as respostas (uma a uma: o PostgREST não muda linhas diferentes com valores diferentes numa chamada só)
    const sujos = d.itens.filter(x => x._sujo);
    await emParalelo(sujos, 4, async x => {
      const s0 = x._sujo;
      const r = await nuvem.rest(`inspecao_itens?inspecao_id=eq.${id}&componente_id=eq.${enc(x.componente_id)}&select=componente_id`,
        { metodo: "PATCH", prefer: "return=representation",
          corpo: { resultado: x.resultado, justificativa: x.justificativa, observacao: x.observacao } });
      if (!r || !r.length) await this._naoEMaisRascunho();
      if (x._sujo === s0) x._sujo = 0;
    });

    // 3. as fotos apagadas: a linha primeiro (sem ela o relatório não procura o arquivo), o arquivo depois
    if (d.apagar.fotos.length) {
      const ids = d.apagar.fotos.slice();
      await nuvem.rest(`inspecao_fotos?id=in.(${ids.map(enc).join(",")})`, { metodo: "DELETE" });
      d.apagar.arquivos.push(...ids.map(f => caminhoFoto(d.id, f)));
      d.apagar.fotos = d.apagar.fotos.filter(f => !ids.includes(f));
    }
    // 4. as irregularidades apagadas (as linhas das fotos delas vão junto, pelo banco)
    if (d.apagar.irregularidades.length) {
      const ids = d.apagar.irregularidades.slice();
      await nuvem.rest(`inspecao_irregularidades?id=in.(${ids.map(enc).join(",")})`, { metodo: "DELETE" });
      d.apagar.irregularidades = d.apagar.irregularidades.filter(x => !ids.includes(x));
    }
    // os arquivos soltos: se não der agora, fica para a próxima (o bucket é privado; sobra não aparece)
    for (const c of d.apagar.arquivos.slice()) {
      try {
        await nuvem.apagarArquivo(BUCKET, c);
        d.apagar.arquivos = d.apagar.arquivos.filter(x => x !== c);
      } catch (e) { if (semRede(e)) throw e; }
    }

    // 5. as irregularidades novas ou mudadas, de uma vez (todas com as mesmas colunas, como o PostgREST pede)
    const irr = d.irregularidades.filter(r => r._sujo);
    if (irr.length) {
      const s0 = new Map(irr.map(r => [r.id, r._sujo]));
      await nuvem.rest("inspecao_irregularidades?on_conflict=id", { metodo: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        corpo: irr.map(r => Object.fromEntries(CAMPOS_IRREGULARIDADE.map(k => [k, k === "inspecao_id" ? d.id : r[k] ?? null]))) });
      for (const r of irr) {
        r._no_banco = true;
        if (r._sujo === s0.get(r.id)) r._sujo = 0;
      }
    }

    // 6. as fotos novas: o arquivo (sem passar por cima: o 409 é "já subiu") e depois a linha
    for (const f of d.fotos.filter(x => !x._subiu)) {
      if (!d.fotos.includes(f)) continue;               // apagada enquanto subia
      const guardada = await L.lerFoto(f.id);
      if (!guardada) {
        d.fotos = d.fotos.filter(x => x !== f);
        d.avisos.push(`Uma foto de ${quando(f.criada_em)} não estava mais neste aparelho (o navegador limpou os dados) e saiu da inspeção.`);
        continue;
      }
      try {
        await nuvem.subirArquivo(BUCKET, caminhoFoto(d.id, f.id), guardada.blob, "image/jpeg", { substituir: false, cru: true });
      } catch (e) {
        if (!jaExiste(e)) throw e;
      }
      await nuvem.rest("inspecao_fotos?on_conflict=id", { metodo: "POST", prefer: "resolution=ignore-duplicates,return=minimal",
        corpo: [{ id: f.id, inspecao_id: d.id, irregularidade_id: f.irregularidade_id || null,
          componente_id: f.irregularidade_id ? null : f.componente_id, largura: f.largura, altura: f.altura,
          bytes: f.bytes, autor: d.registrada_por }] });
      f._subiu = true;
    }
  }

  /** Depois que a inspeção chega ao banco: o checklist que vale é o que o banco copiou. A resposta dada aqui a um
   *  componente que saiu do checklist nesse meio tempo não tem onde ficar — a irregularidade dele vira adicional
   *  (nada do que o inspetor registrou se perde) e a tela avisa. */
  async _conciliar() {
    const d = this.doc;
    const srv = (await nuvem.rest(`inspecao_itens?inspecao_id=eq.${enc(d.id)}&select=*`)) || [];
    const meus = new Map(d.itens.map(x => [x.componente_id, x]));
    const ids = new Set(srv.map(s => s.componente_id));
    const itens = [];
    for (const s of srv) {
      const x = meus.get(s.componente_id);
      if (!x) { itens.push({ ...s, _sujo: 0 }); continue; }
      Object.assign(x, { grupo: s.grupo, componente: s.componente, ordem_grupo: s.ordem_grupo, ordem: s.ordem,
        obrigatorio: s.obrigatorio });
      const respondido = x.resultado !== "pendente" || x.justificativa || x.observacao;
      if (respondido && !x._sujo) x._sujo = this._marca();
      itens.push(x);
    }
    const sairam = d.itens.filter(x => !ids.has(x.componente_id));
    for (const x of sairam) {
      for (const r of this.irregularidadesDo(x.componente_id)) {
        r.origem = "adicional";
        r.componente_id = null;
        r._sujo = this._marca();
      }
      for (const f of d.fotos.filter(f => !f.irregularidade_id && f.componente_id === x.componente_id)) this._tirarFoto(f.id);
      if (x.resultado !== "pendente") {
        d.avisos.push(`"${x.grupo} · ${x.componente}" saiu do checklist antes de a inspeção chegar ao banco: ` +
          (x.resultado === "irregular" ? "a irregularidade dele ficou como adicional." : "a resposta dele não foi guardada."));
      }
    }
    d.itens = R.ordenarItens(itens);
  }

  /** O banco não mudou a linha: ou a inspeção não é mais rascunho, ou não é sua. Diz qual. */
  async _naoEMaisRascunho() {
    const [l] = (await nuvem.rest(`inspecoes?id=eq.${enc(this.doc.id)}&select=situacao,registrada_por,numero`)) || [];
    if (l && l.situacao !== "rascunho") {
      this.doc.situacao = l.situacao;
      this.doc.numero = l.numero;
      throw Object.assign(new Error(`Esta inspeção já foi ${l.situacao === "concluida" ? "concluída" : "descartada"} (em outro aparelho?): o que mudou aqui não foi guardado.`), { codigo: "P0001" });
    }
    throw Object.assign(new Error("O banco recusou a mudança: esta inspeção não é um rascunho seu."), { codigo: "42501" });
  }

  /** O que o banco tem por cima do que está aqui: o que não está sujo vem de lá (outro aparelho pode ter mexido). */
  _juntarDoBanco({ insp, itens, irregs, fotos }) {
    const d = this.doc;
    d.no_banco = true;
    for (const k of ["numero", "situacao", "inspetor", "modelo_id", "iniciada_em", "concluida_em", "atualizado_em"]) d[k] = insp[k];
    if (!d._sujo_cab) for (const k of CAMPOS_CABECALHO) d[k] = insp[k];
    if (d.situacao !== "rascunho") {
      const perdidas = this.pendentes() - (d._sujo_cab ? 1 : 0);
      Object.assign(d, docDoBanco(insp, itens, irregs, fotos));
      if (perdidas > 0) d.avisos.push(`Esta inspeção foi ${d.situacao === "concluida" ? "concluída" : "descartada"} em outro aparelho; ${perdidas} mudança(s) deste não chegaram a subir.`);
      return;
    }
    const meus = new Map(d.itens.map(x => [x.componente_id, x]));
    d.itens = R.ordenarItens(itens.map(s => {
      const x = meus.get(s.componente_id);
      return x && x._sujo ? { ...s, resultado: x.resultado, justificativa: x.justificativa, observacao: x.observacao, _sujo: x._sujo }
        : { ...s, _sujo: 0 };
    }));
    const apagadasAqui = new Set(d.apagar.irregularidades);
    const minhas = new Map(d.irregularidades.map(r => [r.id, r]));
    const doBanco = new Set(irregs.map(r => r.id));
    d.irregularidades = [
      ...irregs.filter(s => !apagadasAqui.has(s.id)).map(s => {
        const r = minhas.get(s.id);
        return r && r._sujo ? { ...s, ...pick(r, ["descricao", "observacao", "prioridade", "grupo", "componente"]), _sujo: r._sujo, _no_banco: true }
          : { ...s, _sujo: 0, _no_banco: true };
      }),
      // as que nasceram aqui e ainda não subiram; as que já tinham subido e sumiram de lá foram apagadas lá
      ...d.irregularidades.filter(r => !doBanco.has(r.id) && !r._no_banco),
    ];
    const apagadasFotos = new Set(d.apagar.fotos);
    const doBancoF = new Set(fotos.map(f => f.id));
    d.fotos = [
      ...fotos.filter(f => !apagadasFotos.has(f.id)).map(f => ({ ...f, _subiu: true })),
      ...d.fotos.filter(f => !doBancoF.has(f.id) && !f._subiu),
    ];
  }

  // ── concluir e descartar ──

  /** Conclui: confere aqui, sobe o que falta e pede ao banco (que confere de novo e dá o número). Precisa de sinal. */
  async concluir() {
    this._exigirRascunho();
    const faltas = this.faltas();
    if (faltas.length) throw Object.assign(new Error(R.fraseDasFaltas(faltas)), { faltas });
    const st = await this.subir();
    if (!st.ok) {
      throw new Error(st.semRede ? "Sem sinal: para concluir é preciso estar com sinal (o número do relatório sai do banco). " +
        "A inspeção está guardada neste aparelho." : st.erro);
    }
    if (this.pendentes()) throw new Error("Ainda há mudanças subindo. Tente de novo em instantes.");
    let r;
    try {
      r = await nuvem.rest(`inspecoes?id=eq.${enc(this.doc.id)}&select=*`, { metodo: "PATCH", prefer: "return=representation",
        corpo: { situacao: "concluida" } });
    } catch (e) { throw traduzido(e); }
    if (!r || !r.length) await this._naoEMaisRascunho().catch(e => { throw traduzido(e); });
    Object.assign(this.doc, pick(r[0], ["situacao", "numero", "concluida_em", "atualizado_em"]));
    abertos.delete(chaveAberto(this.doc.id));
    await L.gravarRascunho(this.doc);
    this.anunciar();
    return r[0];
  }

  /** Descarta o rascunho. No banco ele fica como "descartada" (não some: a história não se apaga); as fotos saem
   *  antes (depois de descartada, o bucket não deixa mais apagar). Sem sinal, só o que ainda não subiu. */
  async descartar() {
    this._exigirRascunho();
    const d = this.doc;
    clearTimeout(this._tSubir);
    if (this._subindo) await this._subindo.catch(() => {});
    if (d.no_banco) {
      try {
        await nuvem.rest(`inspecao_fotos?inspecao_id=eq.${enc(d.id)}`, { metodo: "DELETE" });
        for (const f of d.fotos.filter(f => f._subiu)) await nuvem.apagarArquivo(BUCKET, caminhoFoto(d.id, f.id)).catch(() => {});
        const r = await nuvem.rest(`inspecoes?id=eq.${enc(d.id)}&select=id`, { metodo: "PATCH", prefer: "return=representation",
          corpo: { situacao: "descartada" } });
        if (!r || !r.length) await this._naoEMaisRascunho();
      } catch (e) {
        throw semRede(e) ? new Error("Sem sinal: este rascunho já está no banco, e descartar pede sinal.") : traduzido(e);
      }
    }
    d.situacao = "descartada";
    abertos.delete(chaveAberto(d.id));
    await L.apagarFotosDa(d.id);
    await L.apagarRascunho(d.id);
    this.anunciar();
  }

  /** Depois do relatório pronto, a cópia deste aparelho (e as fotos dela) não serve mais. */
  async esquecerNoAparelho() {
    esquecer(this.doc.id);
    await L.apagarFotosDa(this.doc.id);
    await L.apagarRascunho(this.doc.id);
  }
}

/** Os rascunhos abertos nesta aba (um objeto por rascunho e por pessoa: quem entra depois na mesma aba não pega o
 *  objeto de quem saiu). */
const abertos = new Map();
const chaveAberto = id => `${dono()}|${id}`;

/** As inspeções cuja cópia neste aparelho já foi apagada (o relatório saiu): a tela que ainda estava aberta nelas
 *  não grava de novo ao sair. */
const esquecidos = new Set();
export function esquecer(id) {
  esquecidos.add(id);
  abertos.delete(chaveAberto(id));
}

/** Sobe os rascunhos deste aparelho que têm mudança parada (o site chama ao entrar e quando o sinal volta).
 *  Devolve quantos subiram. */
export async function subirTudo() {
  if (!nuvem.autenticado()) return 0;
  let n = 0;
  for (const d of await L.rascunhosDe(dono())) {
    if (d.situacao !== "rascunho") continue;
    const r = abertos.get(chaveAberto(d.id)) || new Rascunho(d);
    if (!r.pendentes()) continue;
    const st = await r.subir();
    if (st.ok) n++;
    else if (st.semRede) break;
  }
  return n;
}

const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, o[k]]));
const quando = iso => { try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch (e) { return "antes"; } };

async function emParalelo(lista, n, fn) {
  let i = 0, erro = null;
  const trabalhador = async () => {
    while (i < lista.length && !erro) {
      const x = lista[i++];
      try { await fn(x); } catch (e) { erro = erro || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, trabalhador));
  if (erro) throw erro;
}

// ── as listas ──────────────────────────────────────────────────────────────

/** Os rascunhos de quem entrou: os deste aparelho (até os que ainda não subiram) e os do banco (começados em outro
 *  aparelho). O do aparelho vale por cima, porque pode ter mudança que ainda não subiu. */
export async function meusRascunhos() {
  const aqui = (await L.rascunhosDe(dono())).filter(d => d.situacao === "rascunho");
  let la = [], semSinal = false;
  try {
    la = (await nuvem.rest(`inspecoes_resumo?situacao=eq.rascunho&registrada_por=eq.${enc(pessoas.nome())}` +
      "&select=*&order=atualizado_em.desc&limit=100")) || [];
  } catch (e) {
    if (!semRede(e)) throw traduzido(e);
    semSinal = true;
  }
  const ids = new Set(aqui.map(d => d.id));
  const lista = [
    ...aqui.map(d => ({ ...resumoDoDoc(d), noAparelho: true, pendentes: new Rascunho(d).pendentes() })),
    ...la.filter(l => !ids.has(l.id)).map(l => ({ ...l, noAparelho: false, pendentes: 0 })),
  ].sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)));
  return Object.assign(lista, { semSinal });
}

function resumoDoDoc(d) {
  const c = R.contar(d);
  return { id: d.id, numero: d.numero, frota: d.frota, tipo_veiculo: d.tipo_veiculo, inspetor: d.inspetor,
    registrada_por: d.registrada_por, data: d.data, local: d.local, situacao: d.situacao, origem: d.origem,
    iniciada_em: d.iniciada_em, atualizado_em: d.atualizado_em, itens_total: c.total, itens_ok: c.ok,
    itens_irregulares: c.irregulares, itens_na: c.na, itens_pendentes: c.naoInspecionados,
    itens_obrigatorios_pendentes: c.obrigatoriosPendentes, irr_checklist: c.irrChecklist, irr_adicionais: c.irrAdicionais,
    irr_p1: c.p1, irr_p2: c.p2, irr_p3: c.p3, fotos: c.fotos };
}

/** As inspeções (a vista `inspecoes_resumo`), do período e da situação; o resto dos filtros é na tela
 *  (`R.filtrarInspecoes`). Sem as descartadas, a não ser que se peça. */
export async function listar({ de = "", ate = "", situacao = "" } = {}) {
  let q = "inspecoes_resumo?select=*&order=data.desc,iniciada_em.desc&limit=1000";
  if (de) q += `&data=gte.${enc(de)}`;
  if (ate) q += `&data=lte.${enc(ate)}`;
  q += situacao ? `&situacao=eq.${enc(situacao)}` : "&situacao=neq.descartada";
  try {
    return (await nuvem.rest(q)) || [];
  } catch (e) { throw traduzido(e); }
}

/** Tudo de uma inspeção, para ver e para o relatório: a inspeção, os itens, as irregularidades, as fotos e as
 *  versões do relatório. */
export async function inspecaoCompleta(id) {
  try {
    const b = await lerDoBanco(id);
    if (!b) return null;
    const relatorios = (await nuvem.rest(`inspecao_relatorios?inspecao_id=eq.${enc(id)}&select=*&order=versao.asc`)) || [];
    return { ...b.insp, itens: R.ordenarItens(b.itens), irregularidades: b.irregs, fotos: b.fotos, relatorios };
  } catch (e) { throw traduzido(e); }
}

// ── as fotos na tela ───────────────────────────────────────────────────────

const urls = new Map();       // id da foto → endereço blob: (a tela solta quando sai)

/** O endereço para mostrar a foto: a cópia deste aparelho, se houver; senão a do bucket (privado: baixa com o token
 *  de quem pediu). Null se não deu. */
export async function urlDaFoto(f) {
  if (urls.has(f.id)) return urls.get(f.id);
  const p = (async () => {
    const aqui = await L.lerFoto(f.id).catch(() => null);
    const blob = aqui ? aqui.blob : await nuvem.baixarArquivo(BUCKET, f.caminho || caminhoFoto(f.inspecao_id, f.id)).catch(() => null);
    return blob ? URL.createObjectURL(blob) : null;
  })();
  urls.set(f.id, p);
  const u = await p;
  if (!u) urls.delete(f.id);
  return u;
}

/** A foto como Blob (o relatório desenha a partir dela). */
export async function blobDaFoto(f) {
  const aqui = await L.lerFoto(f.id).catch(() => null);
  if (aqui) return aqui.blob;
  return nuvem.baixarArquivo(BUCKET, f.caminho || caminhoFoto(f.inspecao_id, f.id));
}

export async function soltarFotos() {
  for (const p of urls.values()) {
    const u = await p.catch(() => null);
    if (u) URL.revokeObjectURL(u);
  }
  urls.clear();
}
