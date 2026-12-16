// As inspeções no banco (sql/09_inspecoes.sql e sql/10_inspecao_livre.sql) e no aparelho (js/inspecoes/local.js),
// 15/12/2026.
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

/** A mensagem que a pessoa lê. O P0001 é uma regra do banco, já escrita para ela (os gatilhos do 09). */
export function mensagem(e) {
  if (!e) return "";
  if (semRede(e)) return "Sem sinal agora: o que você fez está guardado neste aparelho e sobe quando o sinal voltar.";
  const c = String(e.codigo || "");
  if (c === "P0001") return e.message;
  // a coluna ou a função da segunda etapa que não existe: o 09 rodou, o 10 não
  if (c === "42703" || c === "PGRST204" || (c === "PGRST202" && /programacao_inspecoes/.test(String(e.message)))) return FALTA_10;
  if (c === "PGRST205" || c === "PGRST202" || c === "42P01" || c === "42883") return FALTA_09;
  if (c === "42501" || c === "403") {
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

const vazio = v => !String(v == null ? "" : v).trim();
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** O documento do rascunho a partir do que veio do banco (abrir em outro aparelho, ou conferir o deste). */
function docDoBanco(insp, itens, irregs, fotos) {
  return {
    modo: "checklist", programacao_id: null, programacao_mes: "", programacao_dia: null,
    ...insp, dono: dono(), rev: 0, _sujo_cab: 0, no_banco: true, avisos: [],
    itens: R.ordenarItens(itens.map(x => ({ ...x, _sujo: 0, _no_banco: true }))),
    irregularidades: irregs.map(r => ({ ...r, _sujo: 0, _no_banco: true })),
    fotos: fotos.map(f => ({ ...f, _subiu: true })),
    apagar: { itens: [], irregularidades: [], fotos: [], arquivos: [] },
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
    doc.modo = doc.modo || "checklist";
    doc.avisos = doc.avisos || [];
    doc.apagar = doc.apagar || { irregularidades: [], fotos: [], arquivos: [] };
    doc.apagar.itens = doc.apagar.itens || [];
    doc.apagar.arquivos = doc.apagar.arquivos || [];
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
      itens: itens.map(x => ({ ...x, _sujo: 0 })), irregularidades: [], fotos: [],
      apagar: { itens: [], irregularidades: [], fotos: [], arquivos: [] },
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

  /** Quantas mudanças ainda não chegaram ao banco (as dos registros incompletos também: estão esperando). */
  pendentes() {
    const d = this.doc;
    return (d._sujo_cab || !d.no_banco ? 1 : 0) + d.itens.filter(x => x._sujo).length +
      d.irregularidades.filter(r => r._sujo).length + d.fotos.filter(f => !f._subiu).length +
      d.apagar.itens.length + d.apagar.irregularidades.length + d.apagar.fotos.length;
  }

  /** Os registros livres que não sobem enquanto falta o sistema, o componente ou a condição. */
  incompletos() { return this.doc.itens.filter(x => !x.componente_id && R.faltaNoRegistro(x).length).length; }

  contas() { return R.contar(this.doc); }
  faltas() { return R.faltasParaConcluir(this.doc); }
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
        if ((comTexto || fotosIrr) && !confirmar) {
          const e = new Error(fotosIrr ? `Sair de "Irregularidade" apaga a irregularidade e ${plural(fotosIrr, "foto presa a ela", "fotos presas a ela")}.`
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
    if ("obsItem" in campos && x) noItem("observacao", String(campos.obsItem || "").slice(0, R.LIMITES.observacao));

    if (mudouItem) x._sujo = this._marca();
    if (mudouItem || mudou) this._mudou();
    return chave;
  }

  _novaIrregularidade(x, campos) {
    const r = { id: R.novoId(), inspecao_id: this.doc.id, item_id: x.id || null,
      origem: x.componente_id ? "checklist" : "adicional", componente_id: x.componente_id || null,
      grupo: x.grupo, componente: x.componente, descricao: "", observacao: "", prioridade: null, criada_em: agora(),
      ...campos, _sujo: this._marca(), _no_banco: false };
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
      await nuvem.rest("inspecao_irregularidades?on_conflict=id", { metodo: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        corpo: irr.map(r => Object.fromEntries(CAMPOS_IRREGULARIDADE.map(k => [k, k === "inspecao_id" ? d.id : r[k] ?? null]))) });
      for (const r of irr) {
        r._no_banco = true;
        if (r._sujo === s0.get(r.id)) r._sujo = 0;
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
          largura: f.largura, altura: f.altura, bytes: f.bytes, autor: d.registrada_por }] });
      Object.assign(f, { item_id: null, irregularidade_id: null, componente_id: null, ...dono_, _subiu: true });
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
  _juntarDoBanco({ insp, itens, irregs, fotos }) {
    const d = this.doc;
    d.no_banco = true;
    for (const k of ["numero", "situacao", "inspetor", "modelo_id", "modo", "iniciada_em", "concluida_em", "atualizado_em"]) {
      if (k in insp) d[k] = insp[k];
    }
    if (!d._sujo_cab) for (const k of [...CAMPOS_CABECALHO, "programacao_mes", "programacao_dia"]) if (k in insp) d[k] = insp[k];
    if (d.situacao !== "rascunho") {
      const perdidas = this.pendentes() - (d._sujo_cab ? 1 : 0);
      Object.assign(d, docDoBanco(insp, itens, irregs, fotos));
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

/** Tudo de uma inspeção, para ver e para o relatório: a inspeção, os itens, as irregularidades, as fotos e as
 *  versões do relatório. */
export async function inspecaoCompleta(id) {
  try {
    const b = await lerDoBanco(id);
    if (!b) return null;
    const relatorios = (await nuvem.rest(`inspecao_relatorios?inspecao_id=eq.${enc(id)}&select=*&order=versao.asc`)) || [];
    return { modo: "checklist", ...b.insp, itens: R.ordenarItens(b.itens), irregularidades: b.irregs, fotos: b.fotos, relatorios };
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

/** As inspeções do módulo para a programação: todas menos as descartadas, só as colunas que a conta usa. */
export function inspecoesParaProgramacao() {
  return comCopia("inspecoes-programacao", async () => (await nuvem.rest("inspecoes_resumo?situacao=neq.descartada" +
    "&select=id,numero,frota,inspetor,registrada_por,data,situacao,concluida_em,atualizado_em,modo,programacao_id,programacao_mes," +
    "programacao_dia,registros,irr_checklist,irr_adicionais,irr_p1,irr_p2,irr_p3,relatorio_versao,relatorio_situacao,relatorio_caminho" +
    "&order=data.desc&limit=2000")) || []);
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
