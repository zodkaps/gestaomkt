// Inspeções: o Tratamento PCM, os Indicadores e o Checklist (15/12/2026, pedido do Mateus).
//
// Tratamento: a fila das irregularidades das inspeções concluídas (as do checklist e as de fora dele, juntas — um
// cadastro só). O PCM registra a análise, o encaminhamento, o responsável, o fornecedor, o número da OS que já
// existe no Protheus (o site não cria OS) e a situação; o banco guarda quem mudou o quê (o histórico).
//
// Indicadores: poucos, e só contas dos registros. Componentes avaliados e irregularidades nunca se somam.
//
// Checklist: quem tem a marca `inspecoes_admin` cadastra, renomeia, ordena e desativa grupos e componentes. Nada
// se apaga, e a inspeção que já começou guarda a própria cópia do checklist.

import * as nuvem from "../nuvem.js";
import * as pessoas from "../pessoas.js";
import * as R from "../inspecoes/regras.js";
import * as B from "../inspecoes/banco.js";
import { chaveFrota } from "../texto.js";
import { el, limpar, br, quando, avisar, erro, caixa, fecharCaixa, vazio, chip, barras } from "../ui.js";

const enc = encodeURIComponent;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n + 1); return isoDia(d); };

export async function aba(id, p, ctx) {
  if (id === "tratamento") return abaTratamento(p, ctx);
  if (id === "indicadores") return abaIndicadores(p, ctx);
  if (id === "checklist") return abaChecklist(p, ctx);
  limpar(p).append(vazio("Esta área não existe."));
}

// ── o Tratamento PCM ───────────────────────────────────────────────────────

const ftrat = { situacao: "aberto", prioridade: "", frota: "", parada: false };

const corSituacao = (s) => (s === "concluida" ? "ok" : s === "aguardando_analise" ? "hoje" : "andando");

async function abaTratamento(p, { ir }) {
  let linhas = [];
  const lista = el("div", { class: "insp-fila", "aria-live": "polite" });
  const numeros = el("div", { class: "kpis insp-fila-kpis" });
  const fSit = el("select", { "aria-label": "Situação do tratamento", onchange: () => { ftrat.situacao = fSit.value; pintar(); } },
    [["aberto", "Em aberto (tudo menos concluída)"], ["", "Todas as situações"], ...R.SITUACOES]
      .map(([v, t]) => el("option", { value: v, selected: v === ftrat.situacao }, t)));
  const fPrio = el("select", { "aria-label": "Prioridade", onchange: () => { ftrat.prioridade = fPrio.value; pintar(); } },
    [["", "Qualquer prioridade"], ["1", "P1"], ["2", "P2"], ["3", "P3"]].map(([v, t]) => el("option", { value: v, selected: v === ftrat.prioridade }, t)));
  let tBusca = null;
  const fFrota = el("input", { type: "search", class: "busca-frota", placeholder: "Buscar frota", value: ftrat.frota, "aria-label": "Buscar frota",
    autocomplete: "off", spellcheck: false, oninput: () => { clearTimeout(tBusca); tBusca = setTimeout(() => { ftrat.frota = fFrota.value; pintar(); }, 180); } });
  const fParada = el("input", { type: "checkbox", checked: ftrat.parada, onchange: () => { ftrat.parada = fParada.checked; pintar(); } });
  limpar(p).append(numeros,
    el("div", { class: "filtros insp-filtros" }, fFrota, fSit, fPrio, el("label", { class: "insp-check" }, fParada, "Só as da próxima parada")),
    lista);

  async function carregar() {
    limpar(lista).append(el("p", { class: "insp-carregando" }, "Carregando…"));
    try {
      linhas = (await nuvem.rest("irregularidades_pcm?inspecao_situacao=eq.concluida&select=*&order=data.desc&limit=5000")) || [];
    } catch (e) {
      limpar(lista).append(vazio(B.mensagem(e)));
      return;
    }
    pintar();
  }

  function pintar() {
    const abertas = linhas.filter((r) => R.tratamentoAberto(r.situacao));
    const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
    const p1 = abertas.filter((r) => r.prioridade === 1).length;
    const aguardando = abertas.filter((r) => r.situacao === "aguardando_analise").length;
    limpar(numeros).append(
      kpi("Em aberto", abertas.length, "irregularidades na fila"),
      kpi("Aguardando análise", aguardando, "ninguém olhou ainda", aguardando ? "hoje" : ""),
      kpi("P1 em aberto", p1, "", p1 ? "vencida" : ""),
      kpi("Na próxima parada", abertas.filter((r) => r.proxima_parada).length));
    const k = chaveFrota(ftrat.frota);
    const ls = linhas.filter((r) => {
      if (ftrat.situacao === "aberto" ? !R.tratamentoAberto(r.situacao) : ftrat.situacao && r.situacao !== ftrat.situacao) return false;
      if (ftrat.prioridade && String(r.prioridade) !== ftrat.prioridade) return false;
      if (ftrat.parada && !r.proxima_parada) return false;
      if (k && !chaveFrota(r.frota).includes(k)) return false;
      return true;
    }).sort((a, b) => Number(!R.tratamentoAberto(a.situacao)) - Number(!R.tratamentoAberto(b.situacao)) ||
      (a.prioridade || 9) - (b.prioridade || 9) || String(a.data).localeCompare(String(b.data)) || String(a.frota).localeCompare(String(b.frota)));
    limpar(lista);
    if (!ls.length) {
      lista.append(vazio(linhas.length ? "Nenhuma irregularidade com esses filtros." : "Nenhuma irregularidade de inspeção concluída ainda."));
      return;
    }
    for (const r of ls.slice(0, 400)) lista.append(itemDaFila(r));
    if (ls.length > 400) lista.append(el("p", { class: "insp-nota" }, `Mostrando 400 de ${ls.length}. Use os filtros.`));
  }

  function itemDaFila(r) {
    const abrir = () => tratar(r.id, { aoSalvar: carregar, ir });
    const dias = Math.max(0, Math.round((Date.now() - Date.parse(r.data + "T12:00:00")) / 86400e3));
    return el("article", { class: "insp-fila-item p" + (R.prioridadeValida(r.prioridade) || 0), tabIndex: 0, role: "button",
      "aria-label": `Tratar: frota ${r.frota}, ${r.componente}`,
      onclick: (e) => { if (!e.target.closest("button")) abrir(); },
      onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); abrir(); } } },
      el("div", { class: "insp-fila-cab" },
        chip(R.rotuloPrioridade(r.prioridade), r.prioridade === 1 ? "p1" : ""),
        el("b", { class: "insp-fila-frota" }, r.frota),
        el("span", { class: "insp-fila-comp" }, `${r.grupo ? r.grupo + " · " : ""}${r.componente}`),
        r.origem === "adicional" ? chip("fora do checklist") : null),
      el("p", { class: "insp-fila-desc" }, r.descricao || "Sem descrição."),
      el("div", { class: "insp-fila-pe" },
        chip(R.rotuloSituacao(r.situacao), corSituacao(r.situacao)),
        r.proxima_parada ? chip("próxima parada", "andando") : null,
        r.responsavel ? el("span", {}, `Resp.: ${r.responsavel}`) : null,
        r.os_protheus ? el("span", {}, `OS ${r.os_protheus}`) : null,
        r.fotos ? el("span", { class: "insp-fraco" }, plural(r.fotos, "foto", "fotos")) : null,
        el("span", { class: "insp-fraco insp-fila-origem" }, `${r.numero || ""} · ${br(r.data)} (${dias === 0 ? "hoje" : plural(dias, "dia", "dias")}) · ${r.inspetor}`)));
  }

  await carregar();
}

/** A caixa do tratamento de uma irregularidade. Confere antes de gravar que ninguém mexeu nela enquanto a caixa
 *  estava aberta (o `tratada_em` de quando abriu); se mexeu, abre de novo com o que está no banco. */
export async function tratar(irrId, { aoSalvar = () => {}, ir = null } = {}) {
  let r, hist, fotos;
  try {
    const [ls, h, f] = await Promise.all([
      nuvem.rest(`irregularidades_pcm?id=eq.${enc(irrId)}&select=*`),
      nuvem.rest(`irregularidade_historico?irregularidade_id=eq.${enc(irrId)}&select=*&order=em.desc&limit=300`),
      nuvem.rest(`inspecao_fotos?irregularidade_id=eq.${enc(irrId)}&select=*&order=criada_em.asc`),
    ]);
    r = (ls || [])[0];
    hist = h || [];
    fotos = f || [];
  } catch (e) { erro(B.mensagem(e)); return; }
  if (!r) { erro("Irregularidade não encontrada."); return; }
  if (r.inspecao_situacao !== "concluida") { erro("O tratamento começa depois que a inspeção é concluída."); return; }
  const pcm = pessoas.papel() === "pcm";

  const fSit = el("select", { disabled: !pcm }, R.SITUACOES.map(([v, t]) => el("option", { value: v, selected: v === r.situacao }, t)));
  const texto = (v, max, props = {}) => el("input", { type: "text", value: v || "", maxLength: max, disabled: !pcm, ...props });
  const fAnalise = el("textarea", { rows: 4, maxLength: R.LIMITES.analise, value: r.analise || "", disabled: !pcm,
    placeholder: "O que o PCM viu e decidiu (opcional)" });
  const fEnc = texto(r.encaminhamento, R.LIMITES.encaminhamento, { placeholder: "Ex.: oficina interna, fornecedor, preventiva" });
  const nomes = pessoas.todos().map((x) => x.nome).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const fResp = texto(r.responsavel, R.LIMITES.responsavel, { list: "insp-resp-nomes", placeholder: "Quem cuida (opcional)" });
  const fForn = texto(r.fornecedor, R.LIMITES.fornecedor, { placeholder: "Se for com fornecedor (opcional)" });
  const fOS = texto(r.os_protheus, R.LIMITES.os_protheus, { placeholder: "Número da OS no Protheus (opcional)", inputMode: "numeric", autocomplete: "off" });
  const fParada = el("input", { type: "checkbox", checked: !!r.proxima_parada, disabled: !pcm });

  const linhaHist = (h) => {
    const nome = R.CAMPOS_TRATAMENTO[h.campo] || h.campo;
    const curto = (t) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > 120 ? s.slice(0, 117) + "…" : s || "vazio"; };
    const val = (t) => (h.campo === "situacao" ? R.rotuloSituacao(t) : curto(t));
    const quem = el("span", { class: "insp-fraco" }, `${quando(h.em)} · ${h.autor}`);
    // a entrada na fila (a conclusão da inspeção) não tem "de": só a situação em que entrou
    if (h.campo === "entrada") return el("li", {}, quem, " ", el("b", {}, nome), ` (${R.rotuloSituacao(h.para)})`);
    return el("li", {}, quem, " ", el("b", {}, nome), `: ${val(h.de)} → ${val(h.para)}`);
  };

  const corpo = el("div", { class: "insp-tratar" },
    el("div", { class: "insp-tratar-ctx" },
      el("div", { class: "insp-tratar-tit" },
        chip(R.rotuloPrioridade(r.prioridade), r.prioridade === 1 ? "p1" : ""),
        el("b", {}, `${r.grupo ? r.grupo + " · " : ""}${r.componente}`),
        r.origem === "adicional" ? chip("fora do checklist") : null),
      el("p", { class: "insp-fraco" }, `Frota ${r.frota} · ${r.numero || ""} · ${br(r.data)}${r.local ? " · " + r.local : ""} · ${r.inspetor}`),
      el("p", { class: "insp-texto" }, r.descricao || "Sem descrição."),
      r.observacao ? el("p", { class: "insp-texto insp-fraco" }, `Observação técnica: ${r.observacao}`) : null,
      fotos.length ? el("div", { class: "insp-miniaturas" }, fotos.map((f, i) => {
        const img = el("img", { alt: `Foto ${i + 1}`, loading: "lazy", decoding: "async" });
        B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
        return el("span", { class: "insp-mini" }, img);
      })) : null,
      ir ? el("button", { type: "button", class: "insp-link", onclick: () => { fecharCaixa(); ir("i=" + r.inspecao_id); } },
        "Abrir a inspeção inteira ›") : null),
    el("div", { class: "insp-form-linha" },
      el("label", { class: "campo" }, el("span", {}, "Situação"), fSit),
      el("label", { class: "campo" }, el("span", {}, "Responsável"), fResp, el("datalist", { id: "insp-resp-nomes" }, nomes.map((n) => el("option", { value: n }))))),
    el("label", { class: "campo" }, el("span", {}, "Análise"), fAnalise),
    el("div", { class: "insp-form-linha" },
      el("label", { class: "campo" }, el("span", {}, "Encaminhamento"), fEnc),
      el("label", { class: "campo" }, el("span", {}, "Fornecedor"), fForn)),
    el("div", { class: "insp-form-linha" },
      el("label", { class: "campo" }, el("span", {}, "OS do Protheus"), fOS,
        el("small", {}, "Só o número da OS que já existe no Protheus. O Gestão MKT não cria OS.")),
      el("label", { class: "insp-check insp-check-grande" }, fParada, "Fazer na próxima parada da frota")),
    el("details", { class: "insp-hist", open: hist.length > 0 && hist.length <= 6 },
      el("summary", {}, `Histórico do tratamento (${hist.length})`),
      hist.length ? el("ul", {}, hist.map(linhaHist)) : el("p", { class: "insp-nota" }, "Ninguém mexeu no tratamento ainda.")));

  const res = await caixa({ titulo: `Tratamento · Frota ${r.frota}`, largura: "780px", corpo,
    acoes: pcm ? [{ rotulo: "Cancelar", valor: false }, { rotulo: "Salvar", classe: "primario", acao: salvar }] : [{ rotulo: "Fechar", valor: false }] });

  async function salvar() {
    const novo = { situacao: fSit.value, analise: fAnalise.value.trim(), encaminhamento: fEnc.value.trim(), responsavel: fResp.value.trim(),
      fornecedor: fForn.value.trim(), os_protheus: fOS.value.trim(), proxima_parada: fParada.checked };
    const mud = Object.fromEntries(Object.entries(novo).filter(([k, v]) => v !== (k === "proxima_parada" ? !!r[k] : r[k] || "")));
    if (!Object.keys(mud).length) return "igual";
    const guarda = r.tratada_em ? `tratada_em=eq.${enc(r.tratada_em)}` : "tratada_em=is.null";
    let feito;
    try {
      feito = await nuvem.rest(`inspecao_irregularidades?id=eq.${enc(r.id)}&${guarda}&select=id,tratada_em`,
        { metodo: "PATCH", prefer: "return=representation", corpo: mud });
    } catch (e) { throw new Error(B.mensagem(e)); }
    return feito && feito.length ? "salvo" : "conflito";
  }

  if (res === "salvo") { avisar("Tratamento salvo."); aoSalvar(); }
  else if (res === "conflito") {
    erro("Outra pessoa mexeu nesta irregularidade enquanto a caixa estava aberta. Abri de novo com o que está no banco: confira e salve outra vez.");
    aoSalvar();
    tratar(irrId, { aoSalvar, ir });
  }
}

// ── os Indicadores ─────────────────────────────────────────────────────────

const find = { periodo: "90" };

async function abaIndicadores(p) {
  const fPer = el("select", { "aria-label": "Período", onchange: () => { find.periodo = fPer.value; carregar(); } },
    [["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["365", "Últimos 12 meses"], ["tudo", "Tudo"]]
      .map(([v, t]) => el("option", { value: v, selected: v === find.periodo }, t)));
  const corpo = el("div", { class: "insp-ind" });
  limpar(p).append(el("div", { class: "filtros insp-filtros" }, fPer,
    el("span", { class: "insp-nota" }, "Pela data da inspeção. Só as concluídas.")), corpo);

  async function carregar() {
    limpar(corpo).append(el("p", { class: "insp-carregando" }, "Carregando…"));
    const de = find.periodo === "tudo" ? "" : diasAtras(Number(find.periodo));
    let insps, irrs, rasc;
    try {
      [insps, irrs, rasc] = await Promise.all([
        B.listar({ de, situacao: "concluida" }),
        nuvem.rest("irregularidades_pcm?inspecao_situacao=eq.concluida&select=id,frota,grupo,componente,prioridade,situacao,proxima_parada,data,origem" +
          (de ? `&data=gte.${enc(de)}` : "") + "&limit=10000"),
        nuvem.rest("inspecoes_resumo?situacao=eq.rascunho&select=id,atualizado_em,iniciada_em,situacao&limit=1000"),
      ]);
    } catch (e) {
      limpar(corpo).append(vazio(B.mensagem(e.original || e)));
      return;
    }
    irrs = irrs || [];
    rasc = rasc || [];
    const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
    const comp = insps.reduce((s, l) => { const c = R.contarDoResumo(l); s.total += c.total; s.avaliados += c.avaliados; s.ok += c.ok; return s; },
      { total: 0, avaliados: 0, ok: 0 });
    const semRel = insps.filter((l) => l.relatorio_situacao !== "pronto").length;
    const abertas = irrs.filter((r) => R.tratamentoAberto(r.situacao));
    const parados = rasc.filter((l) => R.rascunhoParado(l)).length;
    const conta = (lista, chave) => {
      const m = new Map();
      for (const x of lista) { const k = chave(x); if (k) m.set(k, (m.get(k) || 0) + 1); }
      return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
    };
    const topo = (pares, n = 8) => {
      const mostra = pares.slice(0, n).map(([rotulo, valor]) => ({ rotulo, valor }));
      const resto = pares.slice(n).reduce((s, [, v]) => s + v, 0);
      if (resto) mostra.push({ rotulo: "Outros", valor: resto, cor: "neutro" });
      return mostra;
    };
    const porGrupo = conta(irrs, (r) => r.grupo || (r.origem === "adicional" ? "Fora do checklist" : ""));
    const porSit = R.SITUACOES.filter(([k]) => k !== "concluida").map(([k, nome]) => [nome, abertas.filter((r) => r.situacao === k).length]).filter(([, n]) => n);
    const porFrota = conta(abertas, (r) => r.frota);
    limpar(corpo).append(
      el("h2", { class: "insp-h2" }, "Inspeções concluídas"),
      el("div", { class: "kpis" },
        kpi("Concluídas", insps.length),
        kpi("Frotas inspecionadas", new Set(insps.map((l) => l.frota)).size),
        kpi("Componentes avaliados", comp.avaliados, comp.total ? `de ${comp.total} no checklist` : ""),
        kpi("Relatório que não saiu", semRel, "", semRel ? "hoje" : ""),
        kpi("Rascunhos em aberto", rasc.length, parados ? `${parados} parados há mais de 3 dias` : "agora", parados ? "hoje" : "")),
      el("h2", { class: "insp-h2" }, "Irregularidades dessas inspeções"),
      el("div", { class: "kpis" },
        kpi("Registradas", irrs.length),
        kpi("P1", irrs.filter((r) => r.prioridade === 1).length, "", irrs.some((r) => r.prioridade === 1) ? "vencida" : ""),
        kpi("Em aberto", abertas.length),
        kpi("Concluídas", irrs.length - abertas.length, "", "ok"),
        kpi("Na próxima parada", abertas.filter((r) => r.proxima_parada).length, "em aberto")),
      el("div", { class: "insp-ind-graficos" },
        el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Irregularidades por grupo"),
          porGrupo.length ? barras(topo(porGrupo)) : vazio("Nenhuma irregularidade no período.")),
        el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Em aberto, por situação"),
          porSit.length ? barras(porSit.map(([rotulo, valor]) => ({ rotulo, valor }))) : vazio("Nada em aberto.")),
        el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Frotas com mais irregularidades em aberto"),
          porFrota.length ? barras(topo(porFrota)) : vazio("Nada em aberto."))));
  }
  await carregar();
}

// ── o Checklist (quem tem a marca) ─────────────────────────────────────────

async function abaChecklist(p, { admin }) {
  if (!admin) { limpar(p).append(vazio("Só quem cuida do checklist mexe aqui (a marca é dada pelo PCM no banco).")); return; }
  const corpo = el("div", { class: "insp-adm" });
  limpar(p).append(el("p", { class: "insp-nota" },
    "Mudar o checklist vale para as inspeções que começarem depois: a que já começou guarda a própria cópia. Nada se apaga — o que sai é desativado e pode voltar."),
  corpo);
  let dados = { modelos: [], grupos: [], componentes: [] };
  const abertos = new Set();

  async function carregar() {
    try {
      const [modelos, grupos, componentes] = await Promise.all([
        nuvem.rest("checklist_modelos?select=*&order=nome.asc"),
        nuvem.rest("checklist_grupos?select=*&order=ordem.asc,nome.asc"),
        nuvem.rest("checklist_componentes?select=*&order=ordem.asc,nome.asc"),
      ]);
      dados = { modelos: modelos || [], grupos: grupos || [], componentes: componentes || [] };
    } catch (e) {
      limpar(corpo).append(vazio(B.mensagem(e)));
      return;
    }
    B.checklist().catch(() => {});   // a cópia do aparelho (a Nova inspeção) fica igual ao banco
    pintar();
  }

  // grava e confere: a linha volta (a RLS some com o que não é seu, sem erro)
  async function gravar(caminho, metodo, corpoReq) {
    let r;
    try {
      r = await nuvem.rest(caminho, { metodo, prefer: "return=representation", corpo: corpoReq });
    } catch (e) {
      if (String(e.codigo) === "23505") throw new Error("Já existe um com esse nome aqui (talvez desativado: reative ele).");
      throw new Error(B.mensagem(e));
    }
    if (!r || !r.length) throw new Error("O banco não gravou: só quem tem a marca do checklist muda o checklist.");
    return r[0];
  }

  async function pedirNome(titulo, atual, max) {
    const f = el("input", { type: "text", value: atual || "", maxLength: max });
    return caixa({ titulo, corpo: el("label", { class: "campo" }, el("span", {}, "Nome"), f),
      acoes: [{ rotulo: "Cancelar", valor: false }, { rotulo: "Salvar", classe: "primario", acao: () => {
        const v = f.value.trim().replace(/\s+/g, " ");
        if (!v) throw new Error("Escreva o nome.");
        return v;
      } }] });
  }

  async function acao(fn) {
    try { await fn(); await carregar(); } catch (e) { erro(e.message); }
  }

  // muda a posição na lista (as ordens são refeitas de 10 em 10)
  async function mover(lista, i, j, tabela) {
    if (j < 0 || j >= lista.length) return;
    const nova = lista.slice();
    [nova[i], nova[j]] = [nova[j], nova[i]];
    for (const [k, x] of nova.entries()) {
      const ordem = (k + 1) * 10;
      if (x.ordem !== ordem) await gravar(`${tabela}?id=eq.${enc(x.id)}&select=id`, "PATCH", { ordem });
    }
  }

  function pintar() {
    limpar(corpo);
    for (const m of dados.modelos) {
      const grupos = dados.grupos.filter((g) => g.modelo_id === m.id);
      const sec = el("section", { class: "insp-bloco insp-adm-modelo" },
        el("h2", { class: "insp-h2" }, `Modelo ${m.nome}`, el("span", { class: "insp-fraco" }, m.tipo_veiculo ? ` · ${m.tipo_veiculo}` : " · todos os veículos")));
      grupos.forEach((g, gi) => {
        const comps = dados.componentes.filter((c) => c.grupo_id === g.id);
        const ativos = comps.filter((c) => c.ativo).length;
        const aberto = abertos.has(g.id);
        const conteudo = el("div", { class: "insp-adm-comps", hidden: !aberto });
        comps.forEach((c, ci) => conteudo.append(el("div", { class: "insp-adm-comp" + (c.ativo ? "" : " inativo") },
          el("span", { class: "insp-adm-nome" }, c.nome, c.ativo ? null : chip("desativado", "cancelada"), c.obrigatorio ? null : chip("opcional")),
          el("span", { class: "insp-adm-botoes" },
            el("button", { type: "button", class: "mini", "aria-label": `Subir ${c.nome}`, disabled: ci === 0, onclick: () => acao(() => mover(comps, ci, ci - 1, "checklist_componentes")) }, "↑"),
            el("button", { type: "button", class: "mini", "aria-label": `Descer ${c.nome}`, disabled: ci === comps.length - 1, onclick: () => acao(() => mover(comps, ci, ci + 1, "checklist_componentes")) }, "↓"),
            el("button", { type: "button", class: "mini", onclick: () => acao(async () => {
              const v = await pedirNome("Renomear o componente", c.nome, R.LIMITES.nome_componente);
              if (v && v !== c.nome) await gravar(`checklist_componentes?id=eq.${enc(c.id)}&select=id`, "PATCH", { nome: v });
            }) }, "Renomear"),
            el("button", { type: "button", class: "mini", onclick: () => acao(() => gravar(`checklist_componentes?id=eq.${enc(c.id)}&select=id`, "PATCH", { obrigatorio: !c.obrigatorio })) },
              c.obrigatorio ? "Tornar opcional" : "Tornar obrigatório"),
            el("button", { type: "button", class: "mini", onclick: () => acao(() => gravar(`checklist_componentes?id=eq.${enc(c.id)}&select=id`, "PATCH", { ativo: !c.ativo })) },
              c.ativo ? "Desativar" : "Reativar")))));
        conteudo.append(el("button", { type: "button", class: "discreto", onclick: () => acao(async () => {
          const v = await pedirNome(`Novo componente em ${g.nome}`, "", R.LIMITES.nome_componente);
          if (v) await gravar("checklist_componentes?select=id", "POST", { grupo_id: g.id, nome: v, obrigatorio: true, ordem: (comps.length + 1) * 10 });
          abertos.add(g.id);
        }) }, "+ Componente"));
        sec.append(el("div", { class: "insp-adm-grupo" + (g.ativo ? "" : " inativo") },
          el("div", { class: "insp-adm-cab" },
            el("button", { type: "button", class: "insp-adm-abrir", "aria-expanded": String(aberto),
              onclick: () => { if (abertos.has(g.id)) abertos.delete(g.id); else abertos.add(g.id); pintar(); } },
            el("span", { "aria-hidden": "true" }, aberto ? "▾ " : "▸ "), el("b", {}, g.nome),
            el("span", { class: "insp-fraco" }, ` · ${plural(ativos, "componente ativo", "componentes ativos")}`),
            g.ativo ? null : chip("desativado", "cancelada"),
            // o grupo sem componente ativo não aparece na inspeção (ela é feita dos componentes)
            g.ativo && !ativos ? chip("não aparece na inspeção", "hoje") : null),
            el("span", { class: "insp-adm-botoes" },
              el("button", { type: "button", class: "mini", "aria-label": `Subir ${g.nome}`, disabled: gi === 0, onclick: () => acao(() => mover(grupos, gi, gi - 1, "checklist_grupos")) }, "↑"),
              el("button", { type: "button", class: "mini", "aria-label": `Descer ${g.nome}`, disabled: gi === grupos.length - 1, onclick: () => acao(() => mover(grupos, gi, gi + 1, "checklist_grupos")) }, "↓"),
              el("button", { type: "button", class: "mini", onclick: () => acao(async () => {
                const v = await pedirNome("Renomear o grupo", g.nome, R.LIMITES.nome_grupo);
                if (v && v !== g.nome) await gravar(`checklist_grupos?id=eq.${enc(g.id)}&select=id`, "PATCH", { nome: v });
              }) }, "Renomear"),
              el("button", { type: "button", class: "mini", onclick: () => acao(() => gravar(`checklist_grupos?id=eq.${enc(g.id)}&select=id`, "PATCH", { ativo: !g.ativo })) },
                g.ativo ? "Desativar" : "Reativar"))),
          conteudo));
      });
      sec.append(el("button", { type: "button", class: "insp-adic-novo", onclick: () => acao(async () => {
        const v = await pedirNome("Novo grupo", "", R.LIMITES.nome_grupo);
        if (v) {
          const g = await gravar("checklist_grupos?select=id", "POST", { modelo_id: m.id, nome: v, ordem: (grupos.length + 1) * 10 });
          abertos.add(g.id);
        }
      }) }, "+ Grupo"));
      corpo.append(sec);
    }
    if (!dados.modelos.length) corpo.append(vazio("Nenhum modelo de checklist no banco."));
  }

  await carregar();
}
