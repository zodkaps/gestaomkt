// As inspeções no banco (sql/09_inspecoes.sql a sql/12_inspecao_pecas_e_revisao.sql) e no aparelho
// (js/inspecoes/local.js), 15/12/2026.
//
// O rascunho mora primeiro no aparelho: o inspetor registra no pátio, sem sinal, e nada se perde. Cada mudança
// marca o que mudou como "sujo" (com o número da mudança) e, com sinal, sobe na ordem que o banco exige: a inspeção
// (no modo checklist o banco copia os itens), as respostas do checklist, os registros livres, as irregularidades, as
// fotos (o arquivo no Storage e depois a linha). O que subiu enquanto a pessoa mexia de novo continua sujo — o
// número da mudança diz.
//
// A inspeção é feita de registros (js/inspecoes/regras.js, `registros`): o livre nasce aqui com o id dele, e a
// irregularidade e as fotos ficam presas ao registro (`item_id`). O registro livre sem sistema, componente ou
// condição fica só no aparelho até a pessoa completar (o banco recusaria).
//
// Quem decide é o banco: as regras de quem pode o quê e do que falta para concluir estão nos gatilhos e na RLS. O
// site confere antes (js/inspecoes/regras.js) só para dizer à pessoa o que falta, com as mesmas palavras.
//
// A terceira e a quarta etapa (16/12/2026): apagar (só o PCM, pela função `apagar_inspecao`; os arquivos saem do
// bucket logo depois), a inspeção feita fora do sistema (`registrar_inspecao_de_fora`, com os arquivos dela), a peça
// da irregularidade (no rascunho, sobe com o resto), a foto de destaque, a revisão da inspeção concluída (a classe
// `Revisao`: uma cópia no aparelho e uma chamada só ao banco, `salvar_revisao_inspecao`) e a conversa do
// acompanhamento. O que depende de uma migração que ainda não rodou fica escondido (`recursos`): o site pode ser
// publicado antes do 11 e do 12.
//
// O que não cabe aqui: OS no Protheus. O site guarda só o número da OS que já existe (o tratamento do PCM).

import * as nuvem from "../nuvem.js";
import * as pessoas from "../pessoas.js";
import * as R from "./regras.js";
import * as L from "./local.js";
import { dataPrevista } from "./programacao.js";
import { reduzir } from "./fotos.js";

/** A data prevista do item do plano, como a tela mostra e o banco guarda (o dia da parada; sem ele, o prazo). */
const diaPrevisto = p => { const d = p ? dataPrevista(p) : ""; return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; };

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
export const FALTA_10 = "As inspeções precisam da atualização do banco: falta rodar sql/10_inspecao_livre.sql no SQL Editor do Supabase.";
export const FALTA_11 = "Isto precisa da atualização do banco: falta rodar sql/11_inspecao_apagar_e_de_fora.sql no SQL Editor do Supabase.";
export const FALTA_12 = "Isto precisa da atualização do banco: falta rodar sql/12_inspecao_pecas_e_revisao.sql no SQL Editor do Supabase.";

const DO_11 = /apagar_inspecao|registrar_inspecao_de_fora|insp_conferir_arquivos|inspecoes_apagadas|inspecao_anexos/;
const DO_12 = /salvar_revisao_inspecao|insp_recursos|insp_pode_revisar|irregularidade_pecas|inspecao_revisoes|irregularidade_comentarios|pecas_das_irregularidades|precisa_peca|destaque|removida_|revisao/;

/** A mensagem que a pessoa lê. O P0001 é uma regra do banco, já escrita para ela (os gatilhos do 09). */
export function mensagem(e) {
  if (!e) return "";
  if (semRede(e)) return "Sem sinal agora: o que você fez está guardado neste aparelho e sobe quando o sinal voltar.";
  const c = String(e.codigo || "");
  if (c === "P0001") return e.message;
  // outra revisão entrou enquanto esta era editada (sql/12): a mensagem do banco já diz o que fazer
  if (c === "MK409") return e.message;
  // a função, a tabela ou a coluna da terceira ou da quarta etapa que não existe: o 11 ou o 12 não rodou
  const m = String(e.message || "") + " " + String(e.detalhe || "");
  if (["PGRST202", "PGRST205", "42P01", "42883", "42703", "PGRST204"].includes(c)) {
    if (DO_11.test(m)) return FALTA_11;
    if (DO_12.test(m)) return FALTA_12;
  }
  // a coluna ou a função da segunda etapa que não existe: o 09 rodou, o 10 não
  if (c === "42703" || c === "PGRST204" || (c === "PGRST202" && /programacao_inspecoes/.test(String(e.message)))) return FALTA_10;
  if (c === "PGRST205" || c === "PGRST202" || c === "42P01" || c === "42883") return FALTA_09;
  if (c === "42501" || c === "403") {
    // a frase das funções do 11 e do 12 ("Apagar inspeção é do PCM.") já diz o que é; a do próprio Postgres
    // (permission denied, row-level security) vira a frase do site
    const msg = String(e.message || "");
    if (c === "42501" && msg && !/permission denied|row-level security|violates/i.test(msg)) return msg;
    return "O banco recusou: isto não é do seu acesso, ou a inspeção não é mais um rascunho seu.";
  }
  if (c === "23514") return "O banco recusou um valor fora do limite (texto longo demais ou fora da lista).";
  // o índice único da programação (sql/10): outra inspeção já cumpre essa programação
  if (c === "23505" && /programacao/.test(String(e.message))) {
    return "Essa programação já tem outra inspeção ligada (começada em outro aparelho?). Em Editar dados, escolha outra programação ou deixe como não programada.";
  }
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
/** A tabela ou a função não existe no banco (a migração dela ainda não rodou). */
const faltaNoBanco = e => ["PGRST202", "PGRST205", "42P01", "42883"].includes(String(e && e.codigo)) || (e && e.status === 404);

// ── o que este banco tem (sql/11 e sql/12) ─────────────────────────────────

let _recursos = null;
/** O último que o banco disse (a tela e o rascunho leem sem esperar a rede); null antes da primeira resposta. */
let recursosJa = null;
export const recursosConhecidos = () => recursosJa;
/** O que o banco já tem: { versao, apagar, de_fora, pecas, revisao, comentarios, destaque, livre_sem_registro }
 *  (a função `insp_recursos` do 11 e do 12; sem ela, o banco é o do 10: `{ versao: 10 }`). A tela esconde o que
 *  ainda não rodou. Sem sinal, o da última vez neste aparelho. */
export function recursos({ deNovo = false } = {}) {
  if (_recursos && !deNovo) return _recursos;
  const p = (async () => {
    try {
      const v = await nuvem.rest("rpc/insp_recursos", { metodo: "POST", corpo: {} });
      const r = v && typeof v === "object" ? v : { versao: 10 };
      recursosJa = r;
      await L.gravarCache("recursos", dono(), r).catch(() => {});
      return r;
    } catch (e) {
      if (faltaNoBanco(e)) return (recursosJa = { versao: 10 });
      const guardado = await L.lerCache("recursos", dono(), null).catch(() => null);
      if (guardado) { _recursos = null; recursosJa = recursosJa || guardado; return guardado; }
      _recursos = null;
      if (semRede(e)) return { versao: 0, semSinal: true };
      throw traduzido(e);
    }
  })();
  _recursos = p;
  return p;
}
/** Esquece o que o banco tinha (outra pessoa entrou, ou rodaram uma migração). */
export function esquecerRecursos() { _recursos = null; }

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

const CAMPOS_CABECALHO = ["frota", "frota_na_lista", "tipo_veiculo", "data", "local", "obs_gerais", "programacao_id"];
const CAMPOS_IRREGULARIDADE = ["id", "inspecao_id", "item_id", "origem", "componente_id", "grupo", "componente",
  "descricao", "observacao", "prioridade"];
const CAMPOS_LIVRE = ["id", "inspecao_id", "grupo", "componente", "resultado", "justificativa", "observacao"];
const CAMPOS_PECA = ["id", "inspecao_id", "irregularidade_id", "codigo", "descricao", "quantidade", "unidade", "observacao"];

const vazio = v => !String(v == null ? "" : v).trim();
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** O documento do rascunho a partir do que veio do banco (abrir em outro aparelho, ou conferir o deste). */
function docDoBanco(insp, itens, irregs, fotos, pecas = []) {
  return {
    modo: "checklist", programacao_id: null, programacao_mes: "", programacao_dia: null,
    ...insp, dono: dono(), rev: 0, _sujo_cab: 0, no_banco: true, avisos: [],
    itens: R.ordenarItens(itens.map(x => ({ ...x, _sujo: 0, _no_banco: true }))),
    irregularidades: irregs.map(r => ({ ...r, _sujo: 0, _no_banco: true })),
    fotos: fotos.map(f => ({ ...f, _subiu: true })),
    pecas: pecas.map(p => ({ ...p, _sujo: 0, _no_banco: true })),
    apagar: { itens: [], irregularidades: [], fotos: [], arquivos: [], pecas: [] },
  };
}

/** Uma tabela da terceira ou da quarta etapa: vazia enquanto a migração dela não rodou. */
async function ouNada(caminho) {
  try {
    return (await nuvem.rest(caminho)) || [];
  } catch (e) {
    if (faltaNoBanco(e)) return [];
    throw e;
  }
}

async function lerDoBanco(id) {
  const [insp] = (await nuvem.rest(`inspecoes?id=eq.${enc(id)}&select=*`)) || [];
  if (!insp) return null;
  const [itens, irregs, fotos, pecas] = await Promise.all([
    nuvem.rest(`inspecao_itens?inspecao_id=eq.${enc(id)}&select=*`),
    nuvem.rest(`inspecao_irregularidades?inspecao_id=eq.${enc(id)}&select=*&order=criada_em.asc`),
    nuvem.rest(`inspecao_fotos?inspecao_id=eq.${enc(id)}&select=*&order=criada_em.asc`),
    ouNada(`irregularidade_pecas?inspecao_id=eq.${enc(id)}&select=*&order=criada_em.asc,id.asc`),
  ]);
  return { insp, itens: itens || [], irregs: irregs || [], fotos: fotos || [], pecas };
}

export class Rascunho {
  constructor(doc) {
    this.doc = doc;
    doc.modo = doc.modo || "checklist";
    doc.avisos = doc.avisos || [];
    doc.apagar = doc.apagar || { irregularidades: [], fotos: [], arquivos: [] };
    doc.apagar.itens = doc.apagar.itens || [];
    doc.apagar.arquivos = doc.apagar.arquivos || [];
    doc.apagar.pecas = doc.apagar.pecas || [];
    doc.pecas = doc.pecas || [];
    this.ouvintes = new Set();
    this.estado = { subindo: false, semRede: false, erro: "", em: 0 };
    this._tGuardar = null;
    this._tSubir = null;
    this._subindo = null;
    this._deNovo = false;
  }

  /** Uma inspeção nova, no aparelho. `modo`: "livre" (sem checklist: o inspetor registra o que olhou) ou
   *  "checklist" (o checklist do tipo da frota vem como referência; o banco copia o dele quando a inspeção chega, e
   *  as respostas são conferidas com ele, ver `_conciliar`). `programacao`: o item do plano que esta inspeção
   *  cumpre ({ id, mes, dia_parada }), ou nada (não programada). */
  static async nova({ frota, frota_na_lista = true, tipo_veiculo = "", data, local = "", modo = "livre", programacao = null }, ck = null) {
    const f = R.limparFrota(frota);
    if (!f) throw new Error("Escolha ou digite a frota.");
    if (!data) throw new Error("Falta a data da inspeção.");
    if (!(modo in R.MODOS)) throw new Error("Escolha a forma da inspeção: livre ou com o checklist.");
    let modelo = null, itens = [];
    if (modo === "checklist") {
      modelo = ck ? R.modeloPara(ck.modelos, tipo_veiculo) : null;
      itens = modelo ? R.itensDoModelo(modelo.id, ck.grupos, ck.componentes) : [];
      if (!itens.length) throw new Error("O checklist não tem componentes ativos: comece uma inspeção livre ou peça a quem cuida do checklist para cadastrar.");
    }
    const doc = {
      id: R.novoId(), numero: null, frota: f, frota_na_lista: !!frota_na_lista, tipo_veiculo: tipo_veiculo || "",
      modelo_id: modelo ? modelo.id : null, modo, inspetor: pessoas.nome(), registrada_por: pessoas.nome(), dono: dono(),
      data, local: String(local || "").trim(), obs_gerais: "", situacao: "rascunho", origem: "site",
      programacao_id: programacao ? programacao.id : null, programacao_mes: programacao ? programacao.mes || "" : "",
      programacao_dia: diaPrevisto(programacao),
      iniciada_em: agora(), atualizado_em: agora(), concluida_em: null,
      rev: 1, _sujo_cab: 1, no_banco: false, avisos: [],
      itens: itens.map(x => ({ ...x, _sujo: 0 })), irregularidades: [], fotos: [], pecas: [],
      apagar: { itens: [], irregularidades: [], fotos: [], arquivos: [], pecas: [] },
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
        const novo = new Rascunho(docDoBanco(b.insp, b.itens, b.irregs, b.fotos, b.pecas));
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

  /** Quantas mudanças ainda não chegaram ao banco (as dos registros incompletos também: estão esperando). */
  pendentes() {
    const d = this.doc;
    return (d._sujo_cab || !d.no_banco ? 1 : 0) + d.itens.filter(x => x._sujo).length +
      d.irregularidades.filter(r => r._sujo).length + d.fotos.filter(f => !f._subiu || f._sujo_destaque).length +
      d.pecas.filter(p => p._sujo).length +
      d.apagar.itens.length + d.apagar.irregularidades.length + d.apagar.fotos.length + d.apagar.pecas.length;
  }

  /** Os registros livres que não sobem enquanto falta o sistema, o componente ou a condição (e as peças sem o
   *  código nem a descrição). */
  incompletos() {
    return this.doc.itens.filter(x => !x.componente_id && R.faltaNoRegistro(x).length).length +
      this.doc.pecas.filter(p => R.faltaNaPeca(p).length).length;
  }

  contas() { return R.contar(this.doc); }
  /** O que falta para concluir. A livre sem registro conclui só com o banco do 12 (antes dele, o banco pede um). */
  faltas() {
    const semRegistro = !recursosJa || !!recursosJa.livre_sem_registro;
    return R.faltasParaConcluir({ ...this.doc, modo: semRegistro ? this.doc.modo : "checklist" });
  }
  /** A livre sem nenhuma irregularidade: conclui, mas a tela confirma antes. */
  semIrregularidade() { return R.semIrregularidade(this.doc); }
  registros() { return R.registros(this.doc); }
  registro(chave) { return this.registros().find(r => r.chave === chave) || null; }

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

  // ── o que a tela muda: o cabeçalho ──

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
      if (k === "programacao_id") v = v || null;
      if (typeof v === "string" && k !== "frota" && k !== "programacao_id") v = v.slice(0, R.LIMITES[k] || 4000);
      if (d[k] !== v) { d[k] = v; mudou = true; }
    }
    if (mudou) { d._sujo_cab = this._marca(); this._mudou(); }
  }

  /** Liga a inspeção a um item da programação do mês (ou desliga: `null`, e ela fica como não programada). O banco
   *  confere a frota e se o item é uma inspeção em aberto do plano. */
  mudarProgramacao(p) {
    this._exigirRascunho();
    const d = this.doc;
    this.mudarCabecalho({ programacao_id: p ? p.id : null });
    d.programacao_mes = p ? p.mes || "" : "";
    d.programacao_dia = diaPrevisto(p);
    this.anunciar();
  }

  // ── os registros ──

  _item(chave) { return this.doc.itens.find(x => R.chaveDoItem(x) === chave) || null; }
  _irrs(chave) { return this.doc.irregularidades.filter(r => R.chaveDaIrregularidade(r, this.doc.itens) === chave); }
  fotosDoRegistro(chave) {
    const d = this.doc;
    return d.fotos.filter(f => R.chaveDaFoto(f, d.itens, d.irregularidades) === chave);
  }

  /** Um registro livre novo (o sistema e o componente que a pessoa escreve). Fica no aparelho até ter o sistema, o
   *  componente e a condição; daí sobe sozinho. Devolve a chave do registro. */
  novoRegistro({ sistema = "", componente = "", resultado = "pendente" } = {}) {
    this._exigirRascunho();
    if (!["pendente", "ok", "irregular"].includes(resultado)) throw new Error("O registro livre é OK ou Irregularidade.");
    const x = { id: R.novoId(), componente_id: null, grupo: R.limparNome(sistema).slice(0, R.LIMITES.grupo),
      componente: R.limparNome(componente).slice(0, R.LIMITES.componente), ordem_grupo: 0, ordem: 0, obrigatorio: false,
      resultado: "pendente", justificativa: "", observacao: "", criado_em: agora(), _sujo: this._marca(), _no_banco: false };
    this.doc.itens.push(x);
    const chave = R.chaveDoItem(x);
    if (resultado !== "pendente") this.mudarRegistro(chave, { resultado });
    else this._mudou();
    return chave;
  }

  /** Muda um registro: `sistema` e `componente` (só o livre), `resultado` (a condição: ok, irregular; no checklist
   *  também na e pendente), `descricao` (a da irregularidade; no OK, a observação; no "não se aplica", o porquê),
   *  `observacaoTecnica` e `prioridade` (só na irregularidade). Trocar a condição leva a descrição junto; sair de
   *  "Irregularidade" apaga a irregularidade — com texto ou foto presa a ela, só com `confirmar` (a tela pergunta). */
  mudarRegistro(chave, campos = {}, { confirmar = false } = {}) {
    this._exigirRascunho();
    const d = this.doc;
    const x = this._item(chave);
    let irrs = this._irrs(chave);
    if (!x && !irrs.length) throw new Error("Esse registro não está mais nesta inspeção.");
    let mudouItem = false, mudou = false;
    const noItem = (k, v) => { if (x[k] !== v) { x[k] = v; mudouItem = true; } };
    const naIrr = (r, k, v) => { if (r[k] !== v) { r[k] = v; r._sujo = this._marca(); mudou = true; } };

    if (x && !x.componente_id) {
      if ("sistema" in campos) noItem("grupo", R.limparNome(campos.sistema).slice(0, R.LIMITES.grupo));
      if ("componente" in campos) noItem("componente", R.limparNome(campos.componente).slice(0, R.LIMITES.componente));
      for (const r of irrs) { r.grupo = x.grupo; r.componente = x.componente; }     // o banco faz o mesmo
    }

    if (x && "resultado" in campos && campos.resultado !== x.resultado) {
      const novo = campos.resultado, antes = x.resultado;
      if (!(novo in R.RESULTADOS)) throw new Error("Condição desconhecida.");
      if (!x.componente_id && (novo === "na" || novo === "pendente")) throw new Error("O registro livre é OK ou Irregularidade.");
      if (antes === "irregular" && irrs.length) {
        const fotosIrr = d.fotos.filter(f => f.irregularidade_id && irrs.some(r => r.id === f.irregularidade_id)).length;
        const comTexto = irrs.some(r => !vazio(r.descricao) || !vazio(r.observacao) || r.prioridade);
        const pecasIrr = d.pecas.filter(p => irrs.some(r => r.id === p.irregularidade_id)).length;
        if ((comTexto || fotosIrr || pecasIrr) && !confirmar) {
          const e = new Error(fotosIrr ? `Sair de "Irregularidade" apaga a irregularidade e ${plural(fotosIrr, "foto presa a ela", "fotos presas a ela")}.`
            : pecasIrr ? `Sair de "Irregularidade" apaga a irregularidade e ${(pecasIrr === 1 ? "a peça dela" : `as ${pecasIrr} peças dela`)}.`
            : "Sair de \"Irregularidade\" apaga a prioridade e a observação técnica (a descrição fica no registro).");
          e.precisaConfirmar = true;
          throw e;
        }
        const r0 = irrs[0];
        const texto = [r0.descricao, r0.observacao].filter(t => !vazio(t)).join(" — ");
        if (novo === "ok" && vazio(x.observacao) && texto) x.observacao = texto.slice(0, R.LIMITES.observacao);
        if (novo === "na" && vazio(x.justificativa) && texto) x.justificativa = texto.slice(0, R.LIMITES.justificativa);
        for (const r of irrs) this._tirarIrregularidade(r.id);
        irrs = [];
      }
      // a descrição acompanha a condição: o texto que a pessoa escreveu continua no campo "Descrição"
      if (antes === "na" && novo === "ok" && vazio(x.observacao)) { x.observacao = x.justificativa; x.justificativa = ""; }
      if (novo === "na" && antes !== "irregular" && vazio(x.justificativa)) { x.justificativa = x.observacao; x.observacao = ""; }
      x.resultado = novo;
      mudouItem = true;
      if (novo === "irregular" && !irrs.length) {
        const desc = antes === "na" ? x.justificativa : x.observacao;
        if (antes === "na") x.justificativa = ""; else x.observacao = "";
        irrs = [this._novaIrregularidade(x, { descricao: String(desc || "").slice(0, R.LIMITES.descricao) })];
      }
      if (novo === "pendente") { x.observacao = ""; x.justificativa = ""; }
    }

    const r0 = irrs[0] || null;
    const irregular = x ? x.resultado === "irregular" : true;
    if ("descricao" in campos) {
      const v = String(campos.descricao == null ? "" : campos.descricao);
      if (irregular) {
        const r = r0 || (x ? (irrs = [this._novaIrregularidade(x, {})])[0] : null);
        if (r) naIrr(r, "descricao", v.slice(0, R.LIMITES.descricao));
      } else if (x.resultado === "na") noItem("justificativa", v.slice(0, R.LIMITES.justificativa));
      else noItem("observacao", v.slice(0, R.LIMITES.observacao));
    }
    const ri = irrs[0] || null;
    if ("observacaoTecnica" in campos && irregular && ri) naIrr(ri, "observacao", String(campos.observacaoTecnica || "").slice(0, R.LIMITES.observacao));
    if ("prioridade" in campos && irregular && ri) naIrr(ri, "prioridade", R.prioridadeValida(campos.prioridade));
    if ("precisaPeca" in campos && irregular && ri) {
      const sim = !!campos.precisaPeca;
      const pecas = R.pecasDa(ri.id, d.pecas);
      if (!sim && pecas.length) {
        if (!confirmar) {
          throw Object.assign(new Error(`Dizer que não precisa de peça apaga ${(pecas.length === 1 ? "a peça registrada" : `as ${pecas.length} peças registradas`)}.`),
            { precisaConfirmar: true });
        }
        for (const p of pecas) this._tirarPeca(p.id);
      }
      naIrr(ri, "precisa_peca", sim);
    }
    if ("obsItem" in campos && x) noItem("observacao", String(campos.obsItem || "").slice(0, R.LIMITES.observacao));

    if (mudouItem) x._sujo = this._marca();
    if (mudouItem || mudou) this._mudou();
    return chave;
  }

  _novaIrregularidade(x, campos) {
    const r = { id: R.novoId(), inspecao_id: this.doc.id, item_id: x.id || null,
      origem: x.componente_id ? "checklist" : "adicional", componente_id: x.componente_id || null,
      grupo: x.grupo, componente: x.componente, descricao: "", observacao: "", prioridade: null, precisa_peca: false,
      criada_em: agora(), ...campos, _sujo: this._marca(), _no_banco: false };
    this.doc.irregularidades.push(r);
    return r;
  }

  /** Apaga o registro: o livre sai (com a irregularidade e as fotos); o do checklist volta a "não avaliado"; a
   *  adicional de antes (sem registro) sai. */
  apagarRegistro(chave) {
    this._exigirRascunho();
    const d = this.doc;
    const x = this._item(chave);
    for (const f of this.fotosDoRegistro(chave)) this._tirarFoto(f.id);
    for (const r of this._irrs(chave)) this._tirarIrregularidade(r.id);
    if (x && !x.componente_id) {
      d.itens = d.itens.filter(i => i !== x);
      if (x._no_banco) d.apagar.itens.push(x.id);
    } else if (x) {
      Object.assign(x, { resultado: "pendente", observacao: "", justificativa: "", _sujo: this._marca() });
    }
    this._mudou();
  }

  _tirarIrregularidade(id) {
    const d = this.doc;
    const r = d.irregularidades.find(x => x.id === id);
    if (!r) return;
    for (const f of d.fotos.filter(f => f.irregularidade_id === id)) this._tirarFoto(f.id);
    for (const p of d.pecas.filter(p => p.irregularidade_id === id)) this._tirarPeca(p.id);
    d.irregularidades = d.irregularidades.filter(x => x.id !== id);
    if (r._no_banco) d.apagar.irregularidades.push(id);
  }

  /** Uma foto (da câmera ou do arquivo) para o registro: reduzida e guardada aqui até subir. `preparada` é a foto que
   *  já vem reduzida ({ blob, largura, altura, bytes }: o teste fora do navegador, que não tem canvas). */
  async anexarFoto(arquivo, chave, { preparada = null } = {}) {
    this._exigirRascunho();
    const d = this.doc;
    const reg = this.registro(chave);
    if (!reg) throw new Error("Esse registro não está mais nesta inspeção.");
    if (this.fotosDoRegistro(chave).length >= FOTOS_POR_REGISTRO) throw new Error(`Cabem até ${FOTOS_POR_REGISTRO} fotos por registro.`);
    const red = preparada || await reduzir(arquivo);
    const id = R.novoId();
    await L.gravarFoto({ id, inspecao_id: d.id, blob: red.blob, largura: red.largura, altura: red.altura, dono: dono() });
    const x = reg.item;
    // presa ao registro: o item (o id do do checklist vem do banco; até lá, pelo componente); a adicional de antes,
    // pela irregularidade
    const dono_ = x ? (x.id ? { item_id: x.id } : { componente_id: x.componente_id }) : { irregularidade_id: reg.irregularidades[0].id };
    const f = { id, inspecao_id: d.id, item_id: null, irregularidade_id: null, componente_id: null, ...dono_,
      largura: red.largura, altura: red.altura, bytes: red.bytes, autor: d.registrada_por, criada_em: agora(),
      caminho: caminhoFoto(d.id, id), _subiu: false };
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

  /** A foto de destaque ocupa a largura toda no relatório (as outras vão de duas em duas). */
  destacarFoto(fotoId, sim = true) {
    this._exigirRascunho();
    const f = this.doc.fotos.find(x => x.id === fotoId);
    if (!f || !!f.destaque === !!sim) return;
    f.destaque = !!sim;
    if (f._subiu) f._sujo_destaque = this._marca();
    this._mudou();
  }

  // ── as peças (sql/12) ──

  /** As peças da irregularidade de um registro, na ordem em que entraram. */
  pecasDoRegistro(chave) {
    return this._irrs(chave).flatMap(r => R.pecasDa(r.id, this.doc.pecas));
  }

  /** Uma peça nova na irregularidade do registro (o código pode ficar para depois). Marca que precisa de peça. A
   *  peça sem código nem descrição fica só no aparelho até a pessoa completar. Devolve o id. */
  novaPeca(chave, campos = {}) {
    this._exigirRascunho();
    const irr = this._irrs(chave)[0];
    if (!irr) throw new Error("A peça vai na irregularidade: registre a irregularidade antes.");
    const p = { id: R.novoId(), inspecao_id: this.doc.id, irregularidade_id: irr.id, codigo: "", descricao: "",
      quantidade: 1, unidade: "un", observacao: "", criada_em: agora(), _sujo: this._marca(), _no_banco: false };
    camposDaPeca(p, campos);
    this.doc.pecas.push(p);
    if (!irr.precisa_peca) { irr.precisa_peca = true; irr._sujo = this._marca(); }
    this._mudou();
    return p.id;
  }

  /** Muda a peça: `codigo`, `descricao`, `quantidade` (aceita "1,5"), `unidade`, `observacao`. */
  mudarPeca(id, campos = {}) {
    this._exigirRascunho();
    const p = this.doc.pecas.find(x => x.id === id);
    if (!p) throw new Error("Essa peça não está mais nesta inspeção.");
    if (camposDaPeca(p, campos)) { p._sujo = this._marca(); this._mudou(); }
  }

  apagarPeca(id) {
    this._exigirRascunho();
    this._tirarPeca(id);
    this._mudou();
  }

  _tirarPeca(id) {
    const d = this.doc;
    const p = d.pecas.find(x => x.id === id);
    if (!p) return;
    d.pecas = d.pecas.filter(x => x.id !== id);
    if (p._no_banco) d.apagar.pecas.push(id);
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
    // o que o banco tem: sem o 12, a peça e o destaque esperam (a tela nem oferece)
    const rec = await recursos();

    // 1. a inspeção (no modo checklist o banco cria os itens), ou o cabeçalho que mudou
    if (!d.no_banco) {
      const s0 = d._sujo_cab;
      const corpo = { id: d.id, origem: "site", inspetor: d.inspetor, registrada_por: d.registrada_por,
        modelo_id: d.modelo_id, modo: d.modo };
      for (const k of CAMPOS_CABECALHO) corpo[k] = d[k] ?? null;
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
      for (const k of ["modelo_id", "modo", "inspetor", "registrada_por", "iniciada_em", "programacao_mes", "programacao_dia"]) {
        if (k in linha) d[k] = linha[k];
      }
      if (d._sujo_cab === s0) d._sujo_cab = 0;      // o que mudou enquanto subia continua sujo e sobe logo abaixo
      await this._conciliar();
    }
    if (d._sujo_cab) {
      const s0 = d._sujo_cab;
      const corpo = {};
      for (const k of CAMPOS_CABECALHO) corpo[k] = d[k] ?? null;
      const r = await nuvem.rest(`inspecoes?id=eq.${id}&select=id,programacao_mes,programacao_dia`, { metodo: "PATCH",
        prefer: "return=representation", corpo });
      if (!r || !r.length) await this._naoEMaisRascunho();
      d.programacao_mes = r[0].programacao_mes ?? d.programacao_mes;
      d.programacao_dia = r[0].programacao_dia ?? null;
      if (d._sujo_cab === s0) d._sujo_cab = 0;
    }

    // 2. as respostas do checklist (uma a uma: o PostgREST não muda linhas diferentes com valores diferentes numa
    //    chamada só)
    const sujos = d.itens.filter(x => x._sujo && x.componente_id);
    await emParalelo(sujos, 4, async x => {
      const s0 = x._sujo;
      const r = await nuvem.rest(`inspecao_itens?inspecao_id=eq.${id}&componente_id=eq.${enc(x.componente_id)}&select=id`,
        { metodo: "PATCH", prefer: "return=representation",
          corpo: { resultado: x.resultado, justificativa: x.justificativa, observacao: x.observacao } });
      if (!r || !r.length) await this._naoEMaisRascunho();
      if (!x.id && r[0].id) x.id = r[0].id;
      if (x._sujo === s0) x._sujo = 0;
    });

    // 3. o que saiu: as fotos (a linha primeiro, sem ela o relatório não procura o arquivo; o arquivo depois), as
    //    irregularidades e os registros livres (as linhas das fotos e da irregularidade deles vão junto, pelo banco)
    if (d.apagar.fotos.length) {
      const ids = d.apagar.fotos.slice();
      await nuvem.rest(`inspecao_fotos?id=in.(${ids.map(enc).join(",")})`, { metodo: "DELETE" });
      d.apagar.arquivos.push(...ids.map(f => caminhoFoto(d.id, f)));
      d.apagar.fotos = d.apagar.fotos.filter(f => !ids.includes(f));
    }
    if (d.apagar.pecas.length && rec.pecas) {
      const ids = d.apagar.pecas.slice();
      await nuvem.rest(`irregularidade_pecas?id=in.(${ids.map(enc).join(",")})`, { metodo: "DELETE" });
      d.apagar.pecas = d.apagar.pecas.filter(x => !ids.includes(x));
    }
    if (d.apagar.irregularidades.length) {
      const ids = d.apagar.irregularidades.slice();
      await nuvem.rest(`inspecao_irregularidades?id=in.(${ids.map(enc).join(",")})`, { metodo: "DELETE" });
      d.apagar.irregularidades = d.apagar.irregularidades.filter(x => !ids.includes(x));
    }
    if (d.apagar.itens.length) {
      const ids = d.apagar.itens.slice();
      await nuvem.rest(`inspecao_itens?id=in.(${ids.map(enc).join(",")})&componente_id=is.null`, { metodo: "DELETE" });
      d.apagar.itens = d.apagar.itens.filter(x => !ids.includes(x));
    }
    // os arquivos soltos: se não der agora, fica para a próxima (o bucket é privado; sobra não aparece)
    for (const c of d.apagar.arquivos.slice()) {
      try {
        await nuvem.apagarArquivo(BUCKET, c);
        d.apagar.arquivos = d.apagar.arquivos.filter(x => x !== c);
      } catch (e) { if (semRede(e)) throw e; }
    }

    // 4. os registros livres completos, novos ou mudados, de uma vez (o incompleto espera a pessoa completar)
    const livres = d.itens.filter(x => !x.componente_id && x._sujo && !R.faltaNoRegistro(x).length);
    if (livres.length) {
      const s0 = new Map(livres.map(x => [x.id, x._sujo]));
      await nuvem.rest("inspecao_itens?on_conflict=id", { metodo: "POST", prefer: "resolution=merge-duplicates,return=minimal",
        corpo: livres.map(x => Object.fromEntries(CAMPOS_LIVRE.map(k => [k, k === "inspecao_id" ? d.id : x[k] ?? ""]))) });
      for (const x of livres) {
        x._no_banco = true;
        if (x._sujo === s0.get(x.id)) x._sujo = 0;
      }
    }

    // 5. as irregularidades novas ou mudadas, de uma vez (todas com as mesmas colunas, como o PostgREST pede). A do
    //    registro livre espera o registro chegar; a do checklist vai presa ao item (o id dele já veio do banco).
    const noBanco = (r) => {
      if (r._no_banco) return true;
      if (!r.item_id && r.origem === "checklist") {
        const x = d.itens.find(i => i.componente_id === r.componente_id);
        if (x && x.id) r.item_id = x.id;
        return true;
      }
      if (!r.item_id) return true;                   // a adicional de antes, sem registro
      const x = d.itens.find(i => i.id === r.item_id);
      return !!(x && (x.componente_id || x._no_banco));
    };
    const irr = d.irregularidades.filter(r => r._sujo && noBanco(r));
    if (irr.length) {
      const s0 = new Map(irr.map(r => [r.id, r._sujo]));
      const campos = rec.pecas ? [...CAMPOS_IRREGULARIDADE, "precisa_peca"] : CAMPOS_IRREGULARIDADE;
      await nuvem.rest("inspecao_irregularidades?on_conflict=id", { metodo: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        corpo: irr.map(r => Object.fromEntries(campos.map(k => [k, k === "inspecao_id" ? d.id : k === "precisa_peca" ? !!r[k] : r[k] ?? null]))) });
      for (const r of irr) {
        r._no_banco = true;
        if (r._sujo === s0.get(r.id)) r._sujo = 0;
      }
    }

    // 5b. as peças completas (código ou descrição, e a quantidade), novas ou mudadas, de uma vez; a da irregularidade
    //     que ainda não chegou ao banco espera
    const pecas = rec.pecas ? d.pecas.filter(p => p._sujo && !R.faltaNaPeca(p).length &&
      d.irregularidades.some(r => r.id === p.irregularidade_id && r._no_banco)) : [];
    if (pecas.length) {
      const s0 = new Map(pecas.map(p => [p.id, p._sujo]));
      await nuvem.rest("irregularidade_pecas?on_conflict=id", { metodo: "POST", prefer: "resolution=merge-duplicates,return=minimal",
        corpo: pecas.map(p => Object.fromEntries(CAMPOS_PECA.map(k => [k, k === "inspecao_id" ? d.id
          : k === "quantidade" ? R.quantidadeValida(p.quantidade) : k === "unidade" ? (R.limparNome(p.unidade) || "un") : p[k] ?? ""]))) });
      for (const p of pecas) {
        p._no_banco = true;
        if (p._sujo === s0.get(p.id)) p._sujo = 0;
      }
    }

    // 6. as fotos novas: o arquivo (sem passar por cima: o 409 é "já subiu") e depois a linha, presa ao registro
    for (const f of d.fotos.filter(x => !x._subiu)) {
      if (!d.fotos.includes(f)) continue;               // apagada enquanto subia
      const dono_ = this._donoDaFoto(f);
      if (!dono_) continue;                             // o registro ainda não chegou ao banco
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
        corpo: [{ id: f.id, inspecao_id: d.id, item_id: null, irregularidade_id: null, componente_id: null, ...dono_,
          largura: f.largura, altura: f.altura, bytes: f.bytes, autor: d.registrada_por, ...(rec.destaque ? { destaque: !!f.destaque } : {}) }] });
      Object.assign(f, { item_id: null, irregularidade_id: null, componente_id: null, ...dono_, _subiu: true });
      // a linha já estava lá (a resposta se perdeu): o destaque de agora sobe logo abaixo
      if (rec.destaque && f.destaque) f._sujo_destaque = f._sujo_destaque || this._marca();
    }

    // 7. o destaque das fotos que já tinham subido
    for (const f of rec.destaque ? d.fotos.filter(x => x._subiu && x._sujo_destaque) : []) {
      const s0 = f._sujo_destaque;
      const r = await nuvem.rest(`inspecao_fotos?id=eq.${enc(f.id)}&select=id`, { metodo: "PATCH", prefer: "return=representation",
        corpo: { destaque: !!f.destaque } });
      if (!r || !r.length) await this._naoEMaisRascunho();
      if (f._sujo_destaque === s0) f._sujo_destaque = 0;
    }
  }

  /** A quem a foto fica presa no banco (um só): o registro (item), ou a irregularidade de antes. Null enquanto o
   *  registro não chegou lá. */
  _donoDaFoto(f) {
    const d = this.doc;
    if (f.item_id) {
      const x = d.itens.find(i => i.id === f.item_id);
      return x && (x.componente_id || x._no_banco) ? { item_id: f.item_id } : null;
    }
    if (f.componente_id) {
      const x = d.itens.find(i => i.componente_id === f.componente_id);
      return x && x.id ? { item_id: x.id } : null;
    }
    if (f.irregularidade_id) {
      const r = d.irregularidades.find(i => i.id === f.irregularidade_id);
      return r && r._no_banco ? { irregularidade_id: f.irregularidade_id } : null;
    }
    return null;
  }

  /** Depois que a inspeção chega ao banco: o checklist que vale é o que o banco copiou (com o id de cada item). O
   *  componente que saiu do checklist nesse meio tempo e já tinha registro vira registro livre, com tudo o que era
   *  dele — nada do que o inspetor registrou se perde — e a tela avisa. */
  async _conciliar() {
    const d = this.doc;
    const srv = (await nuvem.rest(`inspecao_itens?inspecao_id=eq.${enc(d.id)}&select=*`)) || [];
    const meus = new Map(d.itens.filter(x => x.componente_id).map(x => [x.componente_id, x]));
    const ids = new Set(srv.filter(s => s.componente_id).map(s => s.componente_id));
    const itens = [];
    for (const s of srv.filter(s => s.componente_id)) {
      const x = meus.get(s.componente_id);
      if (!x) { itens.push({ ...s, _sujo: 0, _no_banco: true }); continue; }
      Object.assign(x, { id: s.id, grupo: s.grupo, componente: s.componente, ordem_grupo: s.ordem_grupo, ordem: s.ordem,
        obrigatorio: s.obrigatorio, _no_banco: true });
      const respondido = x.resultado !== "pendente" || x.justificativa || x.observacao;
      if (respondido && !x._sujo) x._sujo = this._marca();
      itens.push(x);
    }
    for (const x of d.itens.filter(x => x.componente_id && !ids.has(x.componente_id))) {
      const chave = R.chaveDoItem(x);
      const irrs = this._irrs(chave), fotos = this.fotosDoRegistro(chave);
      if (x.resultado === "pendente" && !irrs.length && !fotos.length && !x.observacao) continue;
      const livre = { ...x, id: R.novoId(), componente_id: null, obrigatorio: false, ordem_grupo: 0, ordem: 0,
        resultado: x.resultado === "pendente" ? "ok" : x.resultado === "na" ? "ok" : x.resultado,
        observacao: x.resultado === "na" ? x.justificativa || x.observacao : x.observacao, justificativa: "",
        criado_em: agora(), _sujo: this._marca(), _no_banco: false };
      for (const r of irrs) Object.assign(r, { origem: "adicional", componente_id: null, item_id: livre.id, _sujo: this._marca() });
      for (const f of fotos) Object.assign(f, { componente_id: null, item_id: livre.id });
      itens.push(livre);
      d.avisos.push(`"${x.grupo} · ${x.componente}" saiu do checklist antes de a inspeção chegar ao banco: o registro dele ficou como registro livre.`);
    }
    d.itens = R.ordenarItens([...itens, ...d.itens.filter(x => !x.componente_id)]);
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
  _juntarDoBanco({ insp, itens, irregs, fotos, pecas = [] }) {
    const d = this.doc;
    d.no_banco = true;
    for (const k of ["numero", "situacao", "inspetor", "modelo_id", "modo", "iniciada_em", "concluida_em", "atualizado_em"]) {
      if (k in insp) d[k] = insp[k];
    }
    if (!d._sujo_cab) for (const k of [...CAMPOS_CABECALHO, "programacao_mes", "programacao_dia"]) if (k in insp) d[k] = insp[k];
    if (d.situacao !== "rascunho") {
      const perdidas = this.pendentes() - (d._sujo_cab ? 1 : 0);
      Object.assign(d, docDoBanco(insp, itens, irregs, fotos, pecas));
      if (perdidas > 0) d.avisos.push(`Esta inspeção foi ${d.situacao === "concluida" ? "concluída" : "descartada"} em outro aparelho; ${perdidas} mudança(s) deste não chegaram a subir.`);
      return;
    }
    const meus = new Map(d.itens.map(x => [R.chaveDoItem(x), x]));
    const apagadosAqui = new Set(d.apagar.itens);
    const doBancoI = new Set(itens.map(s => R.chaveDoItem(s)));
    d.itens = R.ordenarItens([
      ...itens.filter(s => !apagadosAqui.has(s.id)).map(s => {
        const x = meus.get(R.chaveDoItem(s));
        if (!x || !x._sujo) return { ...s, _sujo: 0, _no_banco: true };
        const meu = { resultado: x.resultado, justificativa: x.justificativa, observacao: x.observacao };
        if (!s.componente_id) Object.assign(meu, { grupo: x.grupo, componente: x.componente });
        return { ...s, ...meu, _sujo: x._sujo, _no_banco: true };
      }),
      // os livres que nasceram aqui e ainda não subiram; os que já tinham subido e sumiram de lá foram apagados lá
      ...d.itens.filter(x => !x.componente_id && !doBancoI.has(R.chaveDoItem(x)) && !x._no_banco),
    ]);
    const apagadasAqui = new Set(d.apagar.irregularidades);
    const minhas = new Map(d.irregularidades.map(r => [r.id, r]));
    const doBanco = new Set(irregs.map(r => r.id));
    d.irregularidades = [
      ...irregs.filter(s => !apagadasAqui.has(s.id)).map(s => {
        const r = minhas.get(s.id);
        return r && r._sujo ? { ...s, ...pick(r, ["descricao", "observacao", "prioridade", "precisa_peca", "grupo", "componente"]), _sujo: r._sujo, _no_banco: true }
          : { ...s, _sujo: 0, _no_banco: true };
      }),
      // as que nasceram aqui e ainda não subiram; as que já tinham subido e sumiram de lá foram apagadas lá
      ...d.irregularidades.filter(r => !doBanco.has(r.id) && !r._no_banco),
    ];
    const apagadasFotos = new Set(d.apagar.fotos);
    const doBancoF = new Set(fotos.map(f => f.id));
    const minhasF = new Map(d.fotos.map(f => [f.id, f]));
    d.fotos = [
      ...fotos.filter(f => !apagadasFotos.has(f.id)).map(f => {
        const m = minhasF.get(f.id);
        return m && m._sujo_destaque ? { ...f, destaque: !!m.destaque, _subiu: true, _sujo_destaque: m._sujo_destaque } : { ...f, _subiu: true };
      }),
      ...d.fotos.filter(f => !doBancoF.has(f.id) && !f._subiu),
    ];
    // as peças: o que não está sujo vem do banco; as que nasceram aqui e não subiram ficam; as que sumiram de lá saíram
    const apagadasPecas = new Set(d.apagar.pecas);
    const minhasP = new Map(d.pecas.map(p => [p.id, p]));
    const doBancoP = new Set(pecas.map(p => p.id));
    d.pecas = [
      ...pecas.filter(p => !apagadasPecas.has(p.id)).map(p => {
        const m = minhasP.get(p.id);
        return m && m._sujo ? { ...p, ...pick(m, ["codigo", "descricao", "quantidade", "unidade", "observacao"]), _sujo: m._sujo, _no_banco: true }
          : { ...p, _sujo: 0, _no_banco: true };
      }),
      ...d.pecas.filter(p => !doBancoP.has(p.id) && !p._no_banco),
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
    Object.assign(this.doc, pick(r[0], ["situacao", "numero", "concluida_em", "atualizado_em", "programacao_mes", "programacao_dia"]));
    abertos.delete(chaveAberto(this.doc.id));
    await L.gravarRascunho(this.doc);
    this.anunciar();
    return r[0];
  }

  /** Descarta o rascunho. No banco ele fica como "descartada" (não some: a história não se apaga; e a programação
   *  ligada a ele fica livre para outra inspeção); as fotos saem antes (depois de descartada, o bucket não deixa mais
   *  apagar). Sem sinal, só o que ainda não subiu. */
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

/** Sobe os rascunhos deste aparelho que têm mudança parada e as revisões salvas sem sinal (o site chama ao entrar e
 *  quando o sinal volta). Devolve quantos subiram. */
export async function subirTudo() {
  if (!nuvem.autenticado()) return 0;
  let n = 0;
  for (const d of await L.rascunhosDe(dono())) {
    if (d.situacao !== "rascunho") continue;
    const r = abertos.get(chaveAberto(d.id)) || new Rascunho(d);
    if (!r.pendentes()) continue;
    const st = await r.subir();
    if (st.ok) n++;
    else if (st.semRede) return n;
  }
  return n + await subirRevisoes();
}

const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, o[k]]));

/** Põe na peça o que a pessoa mudou (cortado nos limites do banco). Devolve se mudou alguma coisa. */
function camposDaPeca(p, campos = {}) {
  let mudou = false;
  const por = (k, v) => { if (p[k] !== v) { p[k] = v; mudou = true; } };
  if ("codigo" in campos) por("codigo", String(campos.codigo ?? "").trim().slice(0, R.LIMITES.peca_codigo));
  if ("descricao" in campos) por("descricao", String(campos.descricao ?? "").slice(0, R.LIMITES.peca_descricao));
  if ("unidade" in campos) por("unidade", R.limparNome(campos.unidade).slice(0, R.LIMITES.peca_unidade) || "un");
  if ("observacao" in campos) por("observacao", String(campos.observacao ?? "").slice(0, R.LIMITES.peca_observacao));
  if ("quantidade" in campos) {
    const q = R.quantidadeValida(campos.quantidade);
    if (q == null) throw new Error("A quantidade tem de ser um número maior que zero.");
    por("quantidade", q);
  }
  return mudou;
}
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
    ...aqui.map(d => { const r = new Rascunho(d); return { ...resumoDoDoc(d), noAparelho: true, pendentes: r.pendentes(), incompletos: r.incompletos() }; }),
    ...la.filter(l => !ids.has(l.id)).map(l => ({ ...l, noAparelho: false, pendentes: 0, incompletos: 0 })),
  ].sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)));
  return Object.assign(lista, { semSinal });
}

/** Um rascunho do aparelho como uma linha da vista `inspecoes_resumo` (as mesmas colunas: `R.contarDoResumo` lê). */
function resumoDoDoc(d) {
  const c = R.contar(d);
  return { id: d.id, numero: d.numero, frota: d.frota, tipo_veiculo: d.tipo_veiculo, inspetor: d.inspetor,
    registrada_por: d.registrada_por, data: d.data, local: d.local, situacao: d.situacao, origem: d.origem,
    modo: d.modo, programacao_id: d.programacao_id || null, programacao_mes: d.programacao_mes || "",
    programacao_dia: d.programacao_dia || null,
    iniciada_em: d.iniciada_em, atualizado_em: d.atualizado_em,
    registros: c.registros, registros_livres: c.registrosLivres, irr_soltas: 0,
    checklist_total: c.checklistTotal, checklist_avaliados: c.checklistAvaliados,
    itens_ok: c.registrosOk, itens_irregulares: c.registrosIrregulares, itens_na: c.registrosNA,
    irr_checklist: c.irrChecklist, irr_adicionais: c.irrAdicionais,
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

/** Tudo de uma inspeção, para ver e para o relatório: a inspeção, os itens, as irregularidades, as fotos (as
 *  retiradas pela revisão também, com `removida_em`), as peças, as versões do relatório, as revisões, a conversa do
 *  acompanhamento e os arquivos de fora (o que a migração ainda não trouxe vem vazio). */
export async function inspecaoCompleta(id) {
  try {
    const b = await lerDoBanco(id);
    if (!b) return null;
    const [relatorios, revisoes, comentarios, anexos] = await Promise.all([
      nuvem.rest(`inspecao_relatorios?inspecao_id=eq.${enc(id)}&select=*&order=versao.asc`),
      ouNada(`inspecao_revisoes?inspecao_id=eq.${enc(id)}&select=*&order=numero.asc`),
      ouNada(`irregularidade_comentarios?inspecao_id=eq.${enc(id)}&select=*&order=em.asc&limit=2000`),
      b.insp.origem === "importada" ? ouNada(`inspecao_anexos?inspecao_id=eq.${enc(id)}&select=*&order=criado_em.asc`) : [],
    ]);
    return { modo: "checklist", revisao: 0, ...b.insp, itens: R.ordenarItens(b.itens), irregularidades: b.irregs, fotos: b.fotos,
      pecas: b.pecas, relatorios: relatorios || [], revisoes, comentarios, anexos };
  } catch (e) { throw traduzido(e); }
}

// ── a programação do mês ───────────────────────────────────────────────────

/** As inspeções do plano (a aba Preventivas, na fita), como o banco entrega a quem vê as inspeções (a função
 *  `programacao_inspecoes` do sql/10: o inspetor não lê a fita, só isto). Remontadas com as mesmas regras da fita
 *  (`eventos.reconstruir`). Sem sinal, as da última vez (`guardado`). */
export function planoDasInspecoes() {
  return comCopia("plano-inspecoes", async () => {
    const evs = (await nuvem.rest("rpc/programacao_inspecoes", { metodo: "POST", corpo: {} })) || [];
    const { reconstruir } = await import("../eventos.js");
    const m = reconstruir(evs.slice().sort((a, b) => Number(a.seq) - Number(b.seq)));
    return [...m.preventiva.values()].filter(p => p.inspecao && !p.excluida)
      .map(({ _site, ...p }) => p);
  });
}

/** As inspeções do módulo para a programação: todas menos as descartadas, só as colunas que a conta usa (a origem
 *  diz a feita fora do sistema; os arquivos dela vêm com o 11). */
export function inspecoesParaProgramacao() {
  const COLUNAS = "id,numero,frota,inspetor,registrada_por,data,situacao,origem,concluida_em,atualizado_em,modo,programacao_id," +
    "programacao_mes,programacao_dia,registros,irr_checklist,irr_adicionais,irr_p1,irr_p2,irr_p3,relatorio_versao,relatorio_situacao," +
    "relatorio_caminho";
  const ler = colunas => nuvem.rest(`inspecoes_resumo?situacao=neq.descartada&select=${colunas}&order=data.desc&limit=2000`);
  return comCopia("inspecoes-programacao", async () => {
    try {
      return (await ler(COLUNAS + ",anexos")) || [];
    } catch (e) {
      if (String(e.codigo) !== "42703") throw e;          // o banco é de antes do 11: sem a coluna dos arquivos
      return (await ler(COLUNAS)) || [];
    }
  });
}

// ── a revisão da inspeção concluída (sql/12) ───────────────────────────────

/** O que a revisão compara: a inspeção como o banco tem, só as partes que a revisão muda. */
function fotografia(insp) {
  return JSON.parse(JSON.stringify({ revisao: Number(insp.revisao) || 0, obs_gerais: insp.obs_gerais || "",
    modo: insp.modo || "checklist", itens: insp.itens || [], irregularidades: insp.irregularidades || [],
    pecas: insp.pecas || [], fotos: insp.fotos || [] }));
}

/** Editar a inspeção concluída (de quem fez e do PCM; o banco confere). A pessoa mexe numa cópia, guardada neste
 *  aparelho a cada mudança (sem sinal nada se perde), e salva de uma vez: as fotos novas sobem antes e o que mudou vai
 *  numa chamada só (`salvar_revisao_inspecao`: tudo ou nada, com o antes e o depois de cada mudança). O id da revisão
 *  nasce aqui: salvar de novo depois de a resposta se perder não repete nada. Se outra pessoa salvou uma revisão
 *  antes (`MK409`), esta é refeita em cima do que o banco tem agora; o que as duas mudaram no mesmo lugar volta
 *  para a pessoa decidir (`conflitos`). */
export class Revisao {
  /** `e`: { id, inspecao_id, numero, frota, dono, quem, base, doc, motivo, criada_em, pendente, erro, conflitos } */
  constructor(e) {
    this.e = e;
    this.ouvintes = new Set();
    this._tGuardar = null;
    this._salvando = null;
  }

  /** Abre a edição: a que ficou guardada neste aparelho (ainda não subiu) ou uma nova, a partir do banco. */
  static async abrir(inspecaoId, { nova = false } = {}) {
    if (!nova) {
      const g = await L.lerRevisao(inspecaoId, dono()).catch(() => null);
      if (g) return new Revisao(g);
    }
    const rec = await recursos();
    if (!rec.revisao) throw new Error(rec.semSinal ? "Sem sinal: abrir a edição pede sinal (a inspeção vem do banco)." : FALTA_12);
    const insp = await inspecaoCompleta(inspecaoId);
    if (!insp) throw new Error("A inspeção não foi encontrada.");
    if (insp.situacao !== "concluida") throw new Error("Só a inspeção concluída se edita assim (o rascunho se edita direto).");
    if (insp.origem !== "site") throw new Error("A inspeção feita fora do sistema não tem registros para editar: os arquivos dela se põem e tiram na ficha.");
    if (!(pessoas.papel() === "pcm" || insp.registrada_por === pessoas.nome())) {
      throw new Error("Editar a inspeção concluída é de quem fez a inspeção e do PCM.");
    }
    const base = fotografia(insp);
    return new Revisao({ id: R.novoId(), inspecao_id: insp.id, numero: insp.numero, frota: insp.frota, dono: dono(),
      quem: pessoas.nome(), base, doc: JSON.parse(JSON.stringify(base)), motivo: "", criada_em: agora(),
      pendente: false, erro: "", conflitos: null });
  }

  get doc() { return this.e.doc; }
  aoMudar(fn) { this.ouvintes.add(fn); return () => this.ouvintes.delete(fn); }
  anunciar() { for (const fn of this.ouvintes) { try { fn(this); } catch (e) { /* a tela se vira */ } } }

  registros() { return R.registros(this.e.doc); }
  registro(chave) { return this.registros().find(r => r.chave === chave) || null; }
  /** O registro entrou nesta revisão (ainda não está no banco)? */
  ehNovo(chave) {
    const r = this.registro(chave);
    return !!(r && r.item && !this.e.base.itens.some(x => x.id === r.item.id));
  }
  pecasDoRegistro(chave) {
    const r = this.registro(chave);
    return r ? r.irregularidades.flatMap(i => R.pecasDa(i.id, this.e.doc.pecas)) : [];
  }
  fotosDoRegistro(chave) { const r = this.registro(chave); return r ? r.fotos : []; }
  mudancas() { return R.mudancasDaRevisao(this.e.base, this.e.doc); }
  vazia() { return R.revisaoVazia(this.mudancas()); }
  faltas() { return R.faltasNaRevisao(this.e.doc); }

  _mudou() {
    this.e.erro = "";
    this.e.conflitos = null;
    this.anunciar();
    clearTimeout(this._tGuardar);
    this._tGuardar = setTimeout(() => { this.guardar().catch(() => {}); }, 250);
  }
  async guardar() {
    clearTimeout(this._tGuardar);
    this._tGuardar = null;
    if (this.vazia() && !this.e.pendente) { await L.apagarRevisao(this.e.inspecao_id, this.e.dono).catch(() => {}); return; }
    await L.gravarRevisao(this.e);
  }

  /** Corrige um registro: `sistema` e `componente` (o livre, e a irregularidade de antes sem registro), `descricao`,
   *  `observacaoTecnica`, `prioridade` e `precisaPeca` (da irregularidade). Tirar a necessidade de peça apaga as
   *  peças dela: com peça, só com `confirmar`. */
  mudarRegistro(chave, campos = {}, { confirmar = false } = {}) {
    const d = this.e.doc;
    const reg = this.registro(chave);
    if (!reg) throw new Error("Esse registro não está mais nesta inspeção.");
    const x = reg.item;
    const irr = reg.irregularidades[0] || null;
    if ("sistema" in campos || "componente" in campos) {
      if (x && x.componente_id) throw new Error("O registro do checklist não muda de nome.");
      const alvo = x || irr;
      if ("sistema" in campos) alvo.grupo = R.limparNome(campos.sistema).slice(0, R.LIMITES.grupo);
      if ("componente" in campos) alvo.componente = R.limparNome(campos.componente).slice(0, R.LIMITES.componente);
      if (x) for (const i of d.irregularidades.filter(i => i.item_id === x.id)) { i.grupo = x.grupo; i.componente = x.componente; }
    }
    const doRegistro = ["descricao", "observacaoTecnica", "prioridade", "precisaPeca"].filter(k => k in campos);
    if (doRegistro.length && !irr) throw new Error("Esse registro não tem irregularidade (é um OK de antes): ele fica como foi registrado.");
    if ("descricao" in campos) irr.descricao = String(campos.descricao ?? "").slice(0, R.LIMITES.descricao);
    if ("observacaoTecnica" in campos) irr.observacao = String(campos.observacaoTecnica ?? "").slice(0, R.LIMITES.observacao);
    if ("prioridade" in campos) irr.prioridade = R.prioridadeValida(campos.prioridade);
    if ("precisaPeca" in campos) {
      const sim = !!campos.precisaPeca;
      const pecas = R.pecasDa(irr.id, d.pecas);
      if (!sim && pecas.length) {
        if (!confirmar) {
          throw Object.assign(new Error(`Dizer que não precisa de peça retira ${(pecas.length === 1 ? "a peça registrada" : `as ${pecas.length} peças registradas`)}.`),
            { precisaConfirmar: true });
        }
        d.pecas = d.pecas.filter(p => p.irregularidade_id !== irr.id);
      }
      irr.precisa_peca = sim;
    }
    this._mudou();
    return chave;
  }

  /** Um registro novo: sempre uma irregularidade (o sistema, o componente; a descrição e a prioridade a pessoa põe
   *  em seguida). Devolve a chave. */
  novoRegistro({ sistema = "", componente = "", descricao = "", prioridade = null } = {}) {
    const d = this.e.doc;
    const x = { id: R.novoId(), componente_id: null, grupo: R.limparNome(sistema).slice(0, R.LIMITES.grupo),
      componente: R.limparNome(componente).slice(0, R.LIMITES.componente), resultado: "irregular", justificativa: "",
      observacao: "", ordem_grupo: 0, ordem: 0, obrigatorio: false, criado_em: agora() };
    d.itens.push(x);
    d.irregularidades.push({ id: R.novoId(), inspecao_id: this.e.inspecao_id, item_id: x.id, origem: "adicional",
      componente_id: null, grupo: x.grupo, componente: x.componente, descricao: String(descricao || "").slice(0, R.LIMITES.descricao),
      observacao: "", prioridade: R.prioridadeValida(prioridade), precisa_peca: false, situacao: "aguardando_analise", criada_em: agora() });
    this._mudou();
    return R.chaveDoItem(x);
  }

  /** Tira um registro que entrou nesta revisão (o que já estava na inspeção fica: corrige-se o que ele diz). */
  apagarRegistroNovo(chave) {
    const d = this.e.doc;
    if (!this.ehNovo(chave)) throw new Error("O registro da inspeção concluída não sai: corrija o que ele diz.");
    const reg = this.registro(chave);
    const irrIds = new Set(reg.irregularidades.map(i => i.id));
    for (const f of reg.fotos) L.apagarFoto(f.id).catch(() => {});
    d.fotos = d.fotos.filter(f => !reg.fotos.includes(f));
    d.pecas = d.pecas.filter(p => !irrIds.has(p.irregularidade_id));
    d.irregularidades = d.irregularidades.filter(i => !irrIds.has(i.id));
    d.itens = d.itens.filter(x => x !== reg.item);
    this._mudou();
  }

  novaPeca(chave, campos = {}) {
    const reg = this.registro(chave);
    const irr = reg && reg.irregularidades[0];
    if (!irr) throw new Error("A peça vai na irregularidade: este registro não tem uma.");
    const p = { id: R.novoId(), inspecao_id: this.e.inspecao_id, irregularidade_id: irr.id, codigo: "", descricao: "",
      quantidade: 1, unidade: "un", observacao: "", criada_em: agora() };
    camposDaPeca(p, campos);
    this.e.doc.pecas.push(p);
    irr.precisa_peca = true;
    this._mudou();
    return p.id;
  }
  mudarPeca(id, campos = {}) {
    const p = this.e.doc.pecas.find(x => x.id === id);
    if (!p) throw new Error("Essa peça não está mais nesta inspeção.");
    if (camposDaPeca(p, campos)) this._mudou();
  }
  apagarPeca(id) {
    this.e.doc.pecas = this.e.doc.pecas.filter(x => x.id !== id);
    this._mudou();
  }

  /** Uma foto nova para o registro (reduzida e guardada aqui; sobe ao salvar). Cabem 8 à vista por registro. */
  async anexarFoto(arquivo, chave, { preparada = null } = {}) {
    const d = this.e.doc;
    const reg = this.registro(chave);
    if (!reg) throw new Error("Esse registro não está mais nesta inspeção.");
    if (reg.fotos.filter(f => !f.removida_em).length >= FOTOS_POR_REGISTRO) {
      throw new Error(`Cabem até ${FOTOS_POR_REGISTRO} fotos por registro: retire alguma antes de pôr outra.`);
    }
    const red = preparada || await reduzir(arquivo);
    const id = R.novoId();
    await L.gravarFoto({ id, inspecao_id: this.e.inspecao_id, blob: red.blob, largura: red.largura, altura: red.altura, dono: dono() });
    const x = reg.item;
    const dono_ = x ? { item_id: x.id } : { irregularidade_id: reg.irregularidades[0].id };
    const f = { id, inspecao_id: this.e.inspecao_id, item_id: null, irregularidade_id: null, componente_id: null, ...dono_,
      largura: red.largura, altura: red.altura, bytes: red.bytes, autor: this.e.quem, criada_em: agora(),
      caminho: caminhoFoto(this.e.inspecao_id, id), destaque: false, removida_em: null };
    d.fotos.push(f);
    this._mudou();
    return f;
  }
  /** Retira a foto do relatório (ela fica guardada no banco; `retirar = false` traz de volta, com o destaque que
   *  tinha). A que entrou nesta revisão sai de vez. */
  retirarFoto(id, retirar = true) {
    const d = this.e.doc;
    const f = d.fotos.find(x => x.id === id);
    if (!f) return;
    if (!this.e.base.fotos.some(b => b.id === id)) {
      if (retirar) { d.fotos = d.fotos.filter(x => x !== f); L.apagarFoto(id).catch(() => {}); }
    } else {
      f.removida_em = retirar ? (f.removida_em || agora()) : null;
    }
    this._mudou();
  }
  destacarFoto(id, sim = true) {
    const f = this.e.doc.fotos.find(x => x.id === id);
    if (!f || f.removida_em) return;
    f.destaque = !!sim;
    this._mudou();
  }
  mudarObs(texto) { this.e.doc.obs_gerais = String(texto ?? "").slice(0, R.LIMITES.obs_gerais); this._mudou(); }
  mudarMotivo(texto) {
    this.e.motivo = String(texto ?? "").slice(0, R.LIMITES.motivo_revisao);
    clearTimeout(this._tGuardar);
    this._tGuardar = setTimeout(() => { this.guardar().catch(() => {}); }, 250);
  }

  /** Esquece a edição (a cópia e as fotos novas deste aparelho). */
  async descartar() {
    clearTimeout(this._tGuardar);
    const base = new Set(this.e.base.fotos.map(f => f.id));
    for (const f of this.e.doc.fotos) if (!base.has(f.id)) await L.apagarFoto(f.id).catch(() => {});
    await L.apagarRevisao(this.e.inspecao_id, this.e.dono).catch(() => {});
  }

  /** Refaz a edição em cima do que o banco tem agora (outra revisão entrou antes): as mudanças desta, por cima. */
  refazerSobre(atual) {
    const { base, doc } = R.rebaseRevisao(this.mudancas(), fotografia(atual));
    Object.assign(this.e, { base, doc, conflitos: null, erro: "" });
    this.anunciar();
  }

  /** Salva a revisão. Devolve { numero, mudancas } (ou { vazia: true }). Sem sinal, fica guardada e sobe sozinha
   *  depois (`semRede`); com conflito, o erro traz `conflitos` e `atual` (a tela pergunta). */
  salvar() {
    if (!this._salvando) this._salvando = this._salvarUmaVez(0).finally(() => { this._salvando = null; });
    return this._salvando;
  }

  async _salvarUmaVez(volta) {
    const m = this.mudancas();
    if (R.revisaoVazia(m)) { await this.descartar(); return { vazia: true }; }
    const faltas = this.faltas();
    if (faltas.length) throw Object.assign(new Error(`Ainda não dá para salvar: ${faltas.map(f => f.texto).join("; ")}.`), { faltas });
    if (!nuvem.autenticado()) throw new Error("Sem sessão no banco: entre com a sua senha para salvar.");
    this.e.pendente = true;
    this.e.erro = "";
    await L.gravarRevisao(this.e);
    try {
      // 1. as fotos novas, no bucket (o 409 é "já subiu")
      for (const f of m.fotos_novas) {
        const g = await L.lerFoto(f.id);
        if (!g) throw Object.assign(new Error("Uma foto nova não está mais neste aparelho (o navegador limpou os dados): retire e tire de novo."), { foto: f.id });
        try {
          await nuvem.subirArquivo(BUCKET, caminhoFoto(this.e.inspecao_id, f.id), g.blob, "image/jpeg", { substituir: false, cru: true });
        } catch (e) { if (!jaExiste(e)) throw e; }
      }
      // 2. o que mudou, de uma vez
      const r = await nuvem.rest("rpc/salvar_revisao_inspecao", { metodo: "POST", corpo: { p_inspecao: this.e.inspecao_id,
        p_revisao: this.e.id, p_base: this.e.base.revisao, p_mudancas: m, p_motivo: this.e.motivo.trim() } });
      const novas = new Set(m.fotos_novas.map(f => f.id));
      for (const id of novas) await L.apagarFoto(id).catch(() => {});
      await L.apagarRevisao(this.e.inspecao_id, this.e.dono).catch(() => {});
      this.e.pendente = false;
      return r || {};
    } catch (e) {
      if (String(e.codigo) === "MK409" && volta < 3) {
        const atual = await inspecaoCompleta(this.e.inspecao_id);
        const conflitos = R.conflitosDaRevisao(m, this.e.base, fotografia(atual));
        if (!conflitos.length) {
          this.refazerSobre(atual);
          return this._salvarUmaVez(volta + 1);
        }
        Object.assign(this.e, { pendente: false, erro: "conflito", conflitos, atual: fotografia(atual) });
        await L.gravarRevisao(this.e).catch(() => {});
        this.anunciar();
        throw Object.assign(new Error("Outra pessoa salvou uma revisão desta inspeção enquanto você editava, e mudou o mesmo que você."),
          { conflitos, atual });
      }
      if (semRede(e)) {
        await L.gravarRevisao(this.e).catch(() => {});
        throw Object.assign(new Error("Sem sinal: a edição está guardada neste aparelho e sobe sozinha quando o sinal voltar."), { semRede: true });
      }
      this.e.pendente = false;
      this.e.erro = e.foto ? e.message : mensagem(e);
      await L.gravarRevisao(this.e).catch(() => {});
      throw e.foto ? e : traduzido(e);
    }
  }
}

/** As edições deste aparelho que ainda não subiram (a tela avisa; as salvas sem sinal sobem sozinhas). */
export async function revisoesGuardadas() {
  return (await L.revisoesDe(dono()).catch(() => [])).filter(e => e && e.inspecao_id);
}

/** Sobe as revisões salvas sem sinal (as com conflito ou erro esperam a pessoa). Devolve quantas subiram. */
export async function subirRevisoes() {
  if (!nuvem.autenticado()) return 0;
  let n = 0;
  for (const e of await revisoesGuardadas()) {
    if (!e.pendente || e.erro) continue;
    try {
      const r = await new Revisao(e).salvar();
      if (!r.vazia) n++;
    } catch (err) {
      if (err.semRede) break;
    }
  }
  return n;
}

// ── o acompanhamento: a conversa, o histórico e as peças (sql/12) ──────────

/** A conversa de uma irregularidade (ou da inspeção inteira), na ordem. Sem o 12, vazia. */
export async function comentarios({ inspecao_id = "", irregularidade_id = "" } = {}) {
  const filtro = irregularidade_id ? `irregularidade_id=eq.${enc(irregularidade_id)}` : `inspecao_id=eq.${enc(inspecao_id)}`;
  try { return await ouNada(`irregularidade_comentarios?${filtro}&select=*&order=em.asc&limit=1000`); } catch (e) { throw traduzido(e); }
}

/** Escreve na conversa (o inspetor e o PCM; o banco assina com o nome e o papel de quem entrou). `pede_resposta`:
 *  pede complemento a quem fez a inspeção (ou ao PCM). O id nasce aqui: mandar de novo não repete. */
export async function comentar({ inspecao_id, irregularidade_id, texto, pede_resposta = false, id = R.novoId() }) {
  const t = String(texto ?? "").trim();
  if (!t) throw new Error("Escreva a mensagem.");
  if (t.length > R.LIMITES.comentario) throw new Error(`A mensagem passou de ${R.LIMITES.comentario} letras.`);
  try {
    const r = await nuvem.rest("irregularidade_comentarios?on_conflict=id", { metodo: "POST",
      prefer: "resolution=ignore-duplicates,return=representation",
      corpo: [{ id, inspecao_id, irregularidade_id, texto: t, pede_resposta: !!pede_resposta, autor: pessoas.nome() }] });
    return (r && r[0]) || { id, inspecao_id, irregularidade_id, texto: t, pede_resposta: !!pede_resposta, autor: pessoas.nome(), em: agora() };
  } catch (e) { throw traduzido(e); }
}

/** O histórico de uma irregularidade (o tratamento e, desde o 12, o que mudou pela revisão), do mais novo. */
export async function historico(irregularidadeId) {
  try {
    return (await nuvem.rest(`irregularidade_historico?irregularidade_id=eq.${enc(irregularidadeId)}&select=*&order=em.desc&limit=300`)) || [];
  } catch (e) { throw traduzido(e); }
}

/** As peças de todas as irregularidades (a lista do PCM: o que comprar ou separar). Sem o 12, vazia. */
export async function pecasDasIrregularidades() {
  try { return await ouNada("pecas_das_irregularidades?select=*&order=data.desc,criada_em.asc&limit=5000"); } catch (e) { throw traduzido(e); }
}

// ── apagar (sql/11: só o PCM, de vez) ──────────────────────────────────────

/** Apaga a inspeção de vez (o banco deixa só a linha do porquê em `inspecoes_apagadas` e desfaz a baixa da
 *  programação, quando pode) e tira os arquivos dela do bucket. Devolve o que a função disse, com `ficaram` (os
 *  arquivos que não saíram agora: saem na próxima vez que o PCM abrir as Inspeções). */
export async function apagarInspecao(id, motivo) {
  const m = String(motivo ?? "").trim();
  if (m.length < 3) throw new Error("Escreva o motivo de apagar (pelo menos 3 letras).");
  let r;
  try {
    r = await nuvem.rest("rpc/apagar_inspecao", { metodo: "POST", corpo: { p_id: id, p_motivo: m.slice(0, R.LIMITES.motivo_apagar) } });
  } catch (e) { throw traduzido(e); }
  esquecer(id);
  await L.apagarFotosDa(id).catch(() => {});
  await L.apagarRascunho(id).catch(() => {});
  await L.apagarRevisoesDa(id).catch(() => {});
  const ficaram = await tirarArquivosDaApagada(id, (r && r.arquivos) || []);
  return { ...(r || {}), ficaram };
}

async function tirarArquivosDaApagada(id, arquivos) {
  for (const c of arquivos) await nuvem.apagarArquivo(BUCKET, c).catch(() => {});
  try {
    const c = await nuvem.rest("rpc/insp_conferir_arquivos", { metodo: "POST", corpo: { p_id: id } });
    return (c && c.ficaram) || [];
  } catch (e) { return arquivos; }
}

/** O PCM, ao abrir as Inspeções: os arquivos das apagadas que ficaram no bucket saem agora. Devolve quantas
 *  inspeções foram conferidas. Sem o 11 ou sem sinal, nada. */
export async function conferirApagadas() {
  let ls;
  try { ls = await ouNada("inspecoes_apagadas?arquivos_removidos=eq.false&select=id,arquivos&limit=50"); } catch (e) { return 0; }
  for (const l of ls) await tirarArquivosDaApagada(l.id, l.arquivos || []);
  return ls.length;
}

/** As inspeções apagadas: o que eram, quem apagou, quando e por quê (o PCM vê todas; o inspetor, as dele). */
export async function listarApagadas() {
  try { return await ouNada("inspecoes_apagadas?select=*&order=apagada_em.desc&limit=200"); } catch (e) { throw traduzido(e); }
}

// ── a inspeção feita fora do sistema (sql/11) ──────────────────────────────

export const ANEXOS_POR_INSPECAO = 20;
export const caminhoAnexo = (inspecaoId, anexoId, tipo) => `anexos/${inspecaoId}/${anexoId}.${tipo === "application/pdf" ? "pdf" : "jpg"}`;

/** Registra a inspeção que foi feita fora do sistema (o PCM e o inspetor; o inspetor, a dele): nasce concluída, com
 *  o número e a baixa da programação, na data em que foi feita. Precisa de sinal. O id nasce aqui: pedir de novo
 *  devolve a mesma. */
export async function registrarDeFora({ id = R.novoId(), frota, frota_na_lista = true, tipo_veiculo = "", data, inspetor = "",
  obs = "", programacao = null } = {}) {
  const f = R.limparFrota(frota);
  if (!f) throw new Error("Escolha ou digite a frota.");
  if (!data) throw new Error("Falta a data em que a inspeção foi feita.");
  try {
    return await nuvem.rest("rpc/registrar_inspecao_de_fora", { metodo: "POST", corpo: { p_id: id, p_frota: f.slice(0, R.LIMITES.frota),
      p_data: data, p_inspetor: R.limparNome(inspetor).slice(0, 120), p_obs: String(obs ?? "").trim().slice(0, R.LIMITES.obs_gerais),
      p_programacao_id: programacao ? programacao.id : null, p_tipo_veiculo: String(tipo_veiculo || "").slice(0, R.LIMITES.tipo_veiculo),
      p_frota_na_lista: !!frota_na_lista } });
  } catch (e) {
    if (semRede(e)) throw new Error("Sem sinal: registrar a inspeção feita fora pede sinal (o número sai do banco).");
    throw traduzido(e);
  }
}

/** Põe um arquivo (PDF ou foto) na inspeção feita fora. A foto é reduzida (o lado maior até 2400 px: o papel
 *  fotografado continua legível); o PDF vai como está (até 15 MB). Devolve a linha. */
export async function anexarArquivo(inspecaoId, arquivo) {
  const nome = String((arquivo && arquivo.name) || "arquivo").slice(0, R.LIMITES.anexo_nome);
  const ehPdf = arquivo && (arquivo.type === "application/pdf" || /\.pdf$/i.test(nome));
  let blob, tipo;
  if (ehPdf) { blob = arquivo; tipo = "application/pdf"; }
  else if (arquivo && /^image\//.test(arquivo.type || "")) { blob = (await reduzir(arquivo, { lado: 2400, qualidade: 0.85 })).blob; tipo = "image/jpeg"; }
  else throw new Error("Só PDF ou foto.");
  if (blob.size > 15 * 1024 * 1024) throw new Error("O arquivo passa de 15 MB: o banco não aceita. Diminua o PDF ou mande as páginas como foto.");
  const id = R.novoId();
  const caminho = caminhoAnexo(inspecaoId, id, tipo);
  try {
    await nuvem.subirArquivo(BUCKET, caminho, blob, tipo, { substituir: false, cru: true });
  } catch (e) { if (!jaExiste(e)) throw traduzido(e); }
  try {
    const r = await nuvem.rest("inspecao_anexos", { metodo: "POST", prefer: "return=representation",
      corpo: [{ id, inspecao_id: inspecaoId, tipo, nome, bytes: blob.size, autor: pessoas.nome() }] });
    return (r && r[0]) || { id, inspecao_id: inspecaoId, tipo, nome, bytes: blob.size, caminho };
  } catch (e) {
    await nuvem.apagarArquivo(BUCKET, caminho).catch(() => {});
    throw traduzido(e);
  }
}

/** Tira um arquivo da inspeção feita fora (a linha e o arquivo). */
export async function tirarAnexo(a) {
  try { await nuvem.rest(`inspecao_anexos?id=eq.${enc(a.id)}`, { metodo: "DELETE" }); } catch (e) { throw traduzido(e); }
  await nuvem.apagarArquivo(BUCKET, a.caminho || caminhoAnexo(a.inspecao_id, a.id, a.tipo)).catch(() => {});
}

/** O arquivo de fora, para abrir ou baixar (Blob). */
export async function baixarAnexo(a) {
  const b = await nuvem.baixarArquivo(BUCKET, a.caminho || caminhoAnexo(a.inspecao_id, a.id, a.tipo)).catch(e => { throw traduzido(e); });
  if (!b) throw new Error("O arquivo não foi encontrado no banco.");
  return b.type ? b : new Blob([b], { type: a.tipo });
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
