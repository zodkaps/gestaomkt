// Inspeções: o Histórico (que é também o painel dos relatórios) e a ficha de uma inspeção (15/12/2026).
//
// O Histórico é uma lista só (escolha do Mateus): cada inspeção com os números dela, a programação a que está ligada e
// o relatório, para ver ou baixar ali mesmo, sem uma segunda tela de relatórios. A ficha mostra tudo de uma inspeção,
// na ordem do relatório (16/12/2026): a identificação, a programação, o resumo das irregularidades, os registros por
// sistema com as fotos, as peças e o acompanhamento, as edições depois da conclusão e as versões do relatório. Dela se
// edita a inspeção concluída (quem fez e o PCM: js/tela/insp_revisao.js) e o PCM apaga a inspeção.

import * as pessoas from "../pessoas.js";
import * as R from "../inspecoes/regras.js";
import * as B from "../inspecoes/banco.js";
import { el, limpar, br, brCurto, quando, avisar, erro, confirmar, caixa, vazio, chip, semPular } from "../ui.js";
import { icone } from "../icones.js";
import { fotoAmpliavel } from "./insp_editor.js";

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const souPCM = () => pessoas.papel() === "pcm";
const relatorio = () => import("../inspecoes/relatorio.js");

// os filtros ficam enquanto a aba está aberta (voltar da ficha volta como estava)
const filtro = { periodo: "90", de: "", ate: "", frota: "", inspetor: "", situacao: "", prioridade: "", tratamento: "", programada: "" };

const PERIODOS = [["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["ano", "Este ano"], ["tudo", "Tudo"], ["datas", "Escolher as datas"]];

function intervalo() {
  const hoje = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (filtro.periodo === "datas") return { de: filtro.de, ate: filtro.ate };
  if (filtro.periodo === "tudo") return { de: "", ate: "" };
  if (filtro.periodo === "ano") return { de: `${hoje.getFullYear()}-01-01`, ate: "" };
  const d = new Date(hoje);
  d.setDate(d.getDate() - Number(filtro.periodo) + 1);
  return { de: iso(d), ate: "" };
}

// ── o Histórico ────────────────────────────────────────────────────────────

export async function abaHistorico(p, { ir }) {
  let linhas = [];
  const lista = el("div", { class: "insp-lista", "aria-live": "polite" });
  const resumo = el("p", { class: "insp-nota insp-resumo-lista" });

  const fPeriodo = el("select", { "aria-label": "Período", onchange: () => { filtro.periodo = fPeriodo.value; datas.hidden = filtro.periodo !== "datas"; carregar(); } },
    PERIODOS.map(([v, t]) => el("option", { value: v, selected: v === filtro.periodo }, t)));
  const fDe = el("input", { type: "date", value: filtro.de, "aria-label": "De", onchange: () => { filtro.de = fDe.value; carregar(); } });
  const fAte = el("input", { type: "date", value: filtro.ate, "aria-label": "Até", onchange: () => { filtro.ate = fAte.value; carregar(); } });
  const datas = el("span", { class: "insp-datas", hidden: filtro.periodo !== "datas" }, fDe, el("span", { class: "insp-fraco" }, "até"), fAte);
  let tBusca = null;
  const fFrota = el("input", { type: "search", class: "busca-frota", placeholder: "Buscar frota", value: filtro.frota, "aria-label": "Buscar frota",
    autocomplete: "off", spellcheck: false,
    oninput: () => { clearTimeout(tBusca); tBusca = setTimeout(() => { filtro.frota = fFrota.value; pintar(); }, 180); } });
  const fInspetor = el("select", { "aria-label": "Inspetor", onchange: () => { filtro.inspetor = fInspetor.value; pintar(); } });
  const fSituacao = el("select", { "aria-label": "Situação", onchange: () => { filtro.situacao = fSituacao.value; carregar(); } },
    [["", "Concluídas e rascunhos"], ["concluida", "Concluídas"], ["rascunho", "Rascunhos"], ["descartada", "Descartadas"]]
      .map(([v, t]) => el("option", { value: v, selected: v === filtro.situacao }, t)));
  const fPrioridade = el("select", { "aria-label": "Prioridade", onchange: () => { filtro.prioridade = fPrioridade.value; pintar(); } },
    [["", "Qualquer prioridade"], ["1", "Com P1"], ["2", "Com P2"], ["3", "Com P3"]].map(([v, t]) => el("option", { value: v, selected: v === filtro.prioridade }, t)));
  const fProgramada = el("select", { "aria-label": "Programação", onchange: () => { filtro.programada = fProgramada.value; pintar(); } },
    [["", "Programadas e não programadas"], ["sim", "Programadas"], ["nao", "Não programadas"]]
      .map(([v, t]) => el("option", { value: v, selected: v === filtro.programada }, t)));
  const fTratamento = el("select", { "aria-label": "Tratamento", onchange: () => { filtro.tratamento = fTratamento.value; pintar(); } },
    [["", "Qualquer tratamento"], ["aberto", "Com irregularidade em aberto"], ["tratado", "Tudo tratado"], ["sem", "Sem irregularidade"]]
      .map(([v, t]) => el("option", { value: v, selected: v === filtro.tratamento }, t)));

  limpar(p).append(
    el("div", { class: "filtros insp-filtros" }, fFrota, fPeriodo, datas, fSituacao, fInspetor, fProgramada, fPrioridade, fTratamento),
    resumo, lista);

  async function carregar() {
    limpar(lista).append(el("p", { class: "insp-carregando" }, "Carregando…"));
    try {
      const { de, ate } = intervalo();
      linhas = await B.listar({ de, ate, situacao: filtro.situacao });
    } catch (e) {
      limpar(lista).append(vazio(e.message));
      resumo.textContent = "";
      return;
    }
    const inspetores = [...new Set(linhas.map((l) => l.inspetor))].sort((a, b) => a.localeCompare(b));
    if (filtro.inspetor && !inspetores.includes(filtro.inspetor)) inspetores.unshift(filtro.inspetor);
    limpar(fInspetor).append(el("option", { value: "" }, "Todos os inspetores"),
      inspetores.map((n) => el("option", { value: n, selected: n === filtro.inspetor }, n)));
    pintar();
  }

  function pintar() {
    let ls = R.filtrarInspecoes(linhas, filtro);
    if (filtro.tratamento) {
      ls = ls.filter((l) => {
        const c = R.contarDoResumo(l);
        if (filtro.tratamento === "sem") return c.irregularidades === 0;
        if (filtro.tratamento === "aberto") return c.irregularidades > c.irrConcluidas;
        return c.irregularidades > 0 && c.irregularidades === c.irrConcluidas;
      });
    }
    const concl = ls.filter((l) => l.situacao === "concluida").length;
    const irr = ls.reduce((s, l) => s + R.contarDoResumo(l).irregularidades, 0);
    const p1 = ls.reduce((s, l) => s + (Number(l.irr_p1) || 0), 0);
    resumo.textContent = ls.length
      ? `${plural(ls.length, "inspeção", "inspeções")} · ${plural(concl, "concluída", "concluídas")} · ${plural(irr, "irregularidade", "irregularidades")}${p1 ? ` (${p1} P1)` : ""}`
      : "";
    limpar(lista);
    if (!ls.length) {
      lista.append(vazio(linhas.length ? "Nenhuma inspeção com esses filtros." : "Nenhuma inspeção neste período."));
      return;
    }
    lista.append(el("div", { class: "insp-linha insp-linha-cab", "aria-hidden": "true" },
      el("span", {}, "Inspeção"), el("span", {}, "Frota"), el("span", {}, "Data e inspetor"), el("span", {}, "Registros"),
      el("span", {}, "Irregularidades"), el("span", {}, "Tratamento"), el("span", {}, "Relatório")));
    for (const l of ls.slice(0, 300)) lista.append(linhaInspecao(l, ir));
    if (ls.length > 300) lista.append(el("p", { class: "insp-nota" }, `Mostrando 300 de ${ls.length}. Use os filtros para achar as outras.`));
  }

  await carregar();
}

function linhaInspecao(l, ir) {
  const c = R.contarDoResumo(l);
  const minha = l.situacao === "rascunho" && l.registrada_por === pessoas.nome();
  const abrir = () => ir(minha ? "r=" + l.id : "i=" + l.id);
  const ps = [[c.p1, "P1", "p1"], [c.p2, "P2", ""], [c.p3, "P3", ""]].filter(([n]) => n).map(([n, t, k]) => chip(`${n} ${t}`, k));
  const rel = colunaRelatorio(l);
  return el("article", { class: "insp-linha" + (l.situacao === "descartada" ? " descartada" : ""), tabIndex: 0, role: "link",
    "aria-label": `Inspeção da frota ${l.frota} em ${br(l.data)}`,
    onclick: (e) => { if (!e.target.closest("button, a")) abrir(); },
    onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); abrir(); } } },
    el("div", { class: "insp-l-num" },
      el("b", {}, l.numero || "Sem número"),
      chip(R.SITUACOES_INSPECAO[l.situacao] || l.situacao, l.situacao === "concluida" ? "ok" : l.situacao === "rascunho" ? "andando" : "cancelada"),
      Number(l.revisao) ? chip(Number(l.revisao) === 1 ? "editada" : `editada ${l.revisao}×`, "andando") : null,
      el("span", { class: "insp-fraco insp-l-prog" }, l.programacao_id ? `Programação ${l.programacao_mes || ""}` : "Não programada")),
    el("div", { class: "insp-l-frota" }, el("b", {}, l.frota),
      el("span", { class: "insp-fraco" }, l.tipo_veiculo || ""), l.frota_na_lista ? null : chip("fora da lista", "hoje")),
    el("div", { class: "insp-l-data" }, el("span", {}, br(l.data) + (l.local ? ` · ${l.local}` : "")), el("span", { class: "insp-fraco" }, l.inspetor)),
    // (16/12/2026) a livre registra só irregularidades: a conta de registros dela é a das irregularidades (não se repete
    // aqui); a feita fora tem os arquivos dela
    el("div", { class: "insp-l-comp" }, el("span", { class: "insp-rot-cel" }, "Registros "),
      R.feitaFora(l) ? [el("span", {}, "Feita fora do sistema"), el("span", { class: "insp-fraco" }, ` · ${plural(Number(l.anexos) || 0, "arquivo", "arquivos")}`)]
        : (l.modo || "checklist") === "checklist" ? [plural(c.registros, "registro", "registros"),
          el("span", { class: "insp-fraco" }, c.checklistTotal ? ` · checklist ${c.checklistAvaliados}/${c.checklistTotal}` : " · checklist")]
          : [el("span", {}, "Livre"), el("span", { class: "insp-fraco" }, " · só irregularidades")]),
    el("div", { class: "insp-l-irr" }, el("span", { class: "insp-rot-cel" }, "Irregularidades "),
      c.irregularidades ? [el("b", {}, String(c.irregularidades)), " ", ...ps,
        ...(Number(l.pecas) ? [" ", chip(plural(Number(l.pecas), "peça", "peças"))] : [])]
        : el("span", { class: "insp-fraco" }, R.feitaFora(l) ? "nos arquivos" : "nenhuma")),
    el("div", { class: "insp-l-trat" }, el("span", { class: "insp-rot-cel" }, "Tratamento "),
      c.irregularidades && l.situacao === "concluida" ? `${c.irrConcluidas} de ${c.irregularidades} concluídas` : el("span", { class: "insp-fraco" }, "—")),
    rel);
}

/** O relatório de uma inspeção numa linha de lista. `curto` (a programação do Início): só o Ver (a janela do PDF tem
 *  o Baixar), para a linha caber no tablet deitado. */
export function colunaRelatorio(l, { curto = false } = {}) {
  const raiz = el("div", { class: "insp-l-rel" });
  // a feita fora do sistema não tem relatório do sistema: os arquivos dela estão na ficha
  if (R.feitaFora(l)) {
    const n = Number(l.anexos) || 0;
    raiz.append(el("span", { class: "insp-fraco" }, n ? plural(n, "arquivo de fora", "arquivos de fora") : "sem arquivo"));
    return raiz;
  }
  if (l.situacao !== "concluida") { raiz.append(el("span", { class: "insp-fraco" }, l.situacao === "rascunho" ? "sai na conclusão" : "—")); return raiz; }
  if (!l.relatorio_situacao) { raiz.append(chip("ainda não saiu", "hoje")); return raiz; }
  if (l.relatorio_situacao !== "pronto") {
    raiz.append(chip(l.relatorio_situacao === "gerando" ? `v${l.relatorio_versao} gerando` : `v${l.relatorio_versao} falhou`, l.relatorio_situacao === "gerando" ? "andando" : "vencida"));
    return raiz;
  }
  const linha = { caminho: l.relatorio_caminho, versao: l.relatorio_versao };
  const nome = R.nomeDoPDF(l, l.relatorio_versao);
  if (curto) {
    raiz.append(el("button", { type: "button", class: "mini", title: `Relatório, versão ${l.relatorio_versao}`,
      onclick: (e) => abrirPDF(linha, nome, e.currentTarget) }, "Ver PDF"));
    return raiz;
  }
  raiz.append(el("span", { class: "insp-fraco" }, `v${l.relatorio_versao}`),
    el("button", { type: "button", class: "mini", onclick: (e) => abrirPDF(linha, nome, e.currentTarget) }, "Ver"),
    el("button", { type: "button", class: "mini", onclick: (e) => baixarPDF(linha, nome, e.currentTarget) }, "Baixar"));
  return raiz;
}

// ── ver e baixar o PDF ─────────────────────────────────────────────────────

async function comBotao(b, fn) {
  const t = b ? b.textContent : "";
  if (b) { b.disabled = true; b.textContent = "…"; }
  try { return await fn(); } catch (e) { erro(e.message || String(e)); return null; } finally {
    if (b) { b.disabled = false; b.textContent = t; }
  }
}

async function abrirPDF(linha, nome, b) {
  const blob = await comBotao(b, async () => (await relatorio()).baixarPDF(linha));
  if (blob) verPDF(blob, nome);
}
async function baixarPDF(linha, nome, b) {
  const blob = await comBotao(b, async () => (await relatorio()).baixarPDF(linha));
  if (blob) baixarBlob(blob, nome);
}

export function baixarBlob(blob, nome) {
  const u = URL.createObjectURL(blob);
  const a = el("a", { href: u, download: nome, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60e3);
}

/** O PDF dentro do site, página por página (o pdf.js de vendor/, o mesmo do Colar inspeção): abre igual no tablet,
 *  no celular e no computador, sem depender do leitor de PDF do aparelho. */
export async function verPDF(blob, nome) {
  const area = el("div", { class: "insp-pdf" }, el("p", { class: "insp-carregando" }, "Abrindo o relatório…"));
  caixa({ titulo: nome, largura: "980px",
    corpo: el("div", {}, el("div", { class: "insp-pdf-acoes" },
      el("button", { type: "button", class: "primario", onclick: () => baixarBlob(blob, nome) }, "Baixar o PDF")), area),
    acoes: [{ rotulo: "Fechar", valor: false }] });
  try {
    const pdfjs = await import("../../vendor/pdfjs/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
    limpar(area);
    const larg = Math.max(280, Math.min(area.clientWidth || 900, 940));
    for (let i = 1; i <= pdf.numPages && area.isConnected; i++) {
      const pag = await pdf.getPage(i);
      const base = pag.getViewport({ scale: 1 });
      const vp = pag.getViewport({ scale: (larg / base.width) * Math.min(2, window.devicePixelRatio || 1) });
      const tela = el("canvas", { class: "insp-pdf-pag", width: Math.round(vp.width), height: Math.round(vp.height),
        role: "img", "aria-label": `Página ${i} de ${pdf.numPages}` });
      area.append(tela);
      await pag.render({ canvasContext: tela.getContext("2d"), viewport: vp }).promise;
    }
    pdf.destroy();
  } catch (e) {
    limpar(area).append(el("p", { class: "insp-nota" }, "Este aparelho não mostrou o PDF aqui. Use “Baixar o PDF” para abrir no leitor do aparelho."));
  }
}

// ── depois de concluir ─────────────────────────────────────────────────────

/** A conclusão chama: a v1 sai em segundo plano (a ficha acompanha). Se não sair agora, sai quando as Inspeções
 *  abrirem de novo, ou pelo botão da ficha. */
export function gerarDepoisDeConcluir(id) {
  relatorio().then((m) => m.gerarComTentativas(id)).then((r) => {
    if (r && !r.jaPronto) avisar(`Relatório pronto: ${r.linha.versao > 1 ? "versão " + r.linha.versao : "versão 1"}.`);
  }).catch((e) => {
    if (!e.ocupado) erro(`O relatório não saiu agora (${e.message}). Ele tenta de novo quando você abrir as Inspeções.`);
  });
}

// ── a ficha ────────────────────────────────────────────────────────────────
//
// (16/12/2026, a quarta etapa; pedido do Mateus) Na ordem que o relatório também segue: quem e o quê (o número, a
// frota, a data, o inspetor, a forma), a programação, o resumo das irregularidades, os registros sistema por sistema —
// cada um com a descrição e a prioridade, as fotos, as peças e o acompanhamento —, as edições depois da conclusão, as
// considerações finais e, por último, os relatórios. A livre não mostra OK: ela registra só o que está errado (o OK
// de antes continua na lista, marcado). A feita fora do sistema mostra os arquivos dela no lugar dos registros.

const corSituacao = (s) => (s === "concluida" ? "ok" : s === "aguardando_analise" ? "hoje" : "andando");

/** O papel de quem mudou ou escreveu, à vista (o inspetor e o PCM com cores diferentes). Null sem papel (o histórico
 *  de antes do sql/12 não guardava). */
export function papelDe(papel) {
  const t = R.rotuloPapel(papel);
  if (!t) return null;
  return el("span", { class: "insp-papel insp-papel-" + (papel === "pcm" || papel === "inspetor" ? papel : "outro") }, t);
}

export async function ficha(raiz, id, { ir, desmontes, voltarPara = "a=historico" }) {
  const area = el("div", { class: "insp insp-ficha" }, el("p", { class: "insp-carregando" }, "Carregando a inspeção…"));
  raiz.append(area);
  const [m, rec] = await Promise.all([relatorio(), B.recursos().catch(() => ({ versao: 0 }))]);
  let autoGerou = false, desenhou = false;

  async function carregar() {
    let insp;
    try {
      insp = await B.inspecaoCompleta(id);
    } catch (e) {
      limpar(area).append(voltar(ir, voltarPara), vazio(e.message));
      return;
    }
    if (!insp) { limpar(area).append(voltar(ir, voltarPara), vazio("Inspeção não encontrada (ou não é do seu acesso).")); return; }
    if (insp.situacao === "rascunho" && insp.registrada_por === pessoas.nome()) { ir("r=" + id); return; }
    const guardada = (await B.revisoesGuardadas()).find((e) => e.inspecao_id === id) || null;
    if (!area.isConnected) return;
    // redesenhar (o relatório que saiu, o tratamento salvo) não leva a pessoa para o alto
    if (desenhou) semPular(area, () => pintar(insp, guardada));
    else pintar(insp, guardada);
    desenhou = true;
    // a v1 que não saiu (ou parou no meio) sai agora, uma vez por visita (a feita fora não tem relatório do sistema)
    const ult = insp.relatorios[insp.relatorios.length - 1];
    if (insp.situacao === "concluida" && !R.feitaFora(insp) && !autoGerou && !m.gerando(id) &&
        (!ult || ult.situacao === "falhou" || m.gerandoParado(ult))) {
      autoGerou = true;
      m.gerar(id).catch(() => {});
    }
  }

  // a geração (desta visita ou da conclusão) redesenha o bloco do relatório
  let passo = "";
  desmontes.push(m.acompanhar(id, (ev) => {
    if (ev.passo) { passo = ev.passo; const s = area.querySelector(".insp-rel-passo"); if (s) s.textContent = ev.passo; else carregar(); }
    if (ev.fim) { passo = ""; if (!ev.ok && !ev.erro.ocupado) erro(`Relatório: ${ev.erro.message}`); carregar(); }
  }));

  function pintar(insp, guardada) {
    const fora = R.feitaFora(insp);
    const ck = (insp.modo || "checklist") === "checklist" && !fora;
    const concluida = insp.situacao === "concluida";
    const meu = insp.registrada_por === pessoas.nome();
    const podeEditar = concluida && !fora && !!rec.revisao && (souPCM() || meu);
    const aVista = (insp.fotos || []).filter((f) => !f.removida_em);
    const c = R.contar({ ...insp, fotos: aVista });
    const cp = R.contarPecas(insp);
    const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
    limpar(area).append(
      voltar(ir, voltarPara),
      // 1 a 3: o número, a situação e a forma; a frota, a data e o inspetor; a programação
      el("header", { class: "insp-topo insp-ficha-topo" },
        el("div", { class: "insp-topo-linha" },
          el("div", { class: "insp-topo-frota" }, insp.frota),
          el("div", { class: "insp-topo-dados" },
            el("div", {}, el("b", {}, insp.numero || "Sem número"), " · ", R.SITUACOES_INSPECAO[insp.situacao] || insp.situacao, " · ", R.rotuloModo(insp)),
            el("div", { class: "insp-fraco" }, `${br(insp.data)}${insp.local ? " · " + insp.local : ""} · ${insp.inspetor}${insp.tipo_veiculo ? " · " + insp.tipo_veiculo : ""}`),
            concluida && insp.concluida_em ? el("div", { class: "insp-fraco" }, `${fora ? "Registrada" : "Concluída"} em ${quando(insp.concluida_em)}` +
              (fora && insp.registrada_por && insp.registrada_por !== insp.inspetor ? ` por ${insp.registrada_por}` : "") +
              (Number(insp.revisao) ? ` · ${plural(Number(insp.revisao), "edição", "edições")} depois` : "")) : null),
          el("span", { class: "insp-ficha-chips" },
            insp.programacao_id ? chip(`Programação ${insp.programacao_mes || ""}${insp.programacao_dia ? " · prevista " + brCurto(insp.programacao_dia) : ""}`, "andando")
              : chip("Não programada"),
            insp.frota_na_lista ? null : chip("frota fora da lista", "hoje"))),
        ...(podeEditar ? [el("div", { class: "insp-ficha-acoes" },
          el("button", { type: "button", class: guardada ? "primario" : "", id: "insp-editar", onclick: () => ir("e=" + id) },
            guardada ? "Continuar a edição" : "Editar a inspeção"),
          el("span", { class: "insp-fraco" }, "Corrigir, complementar, pôr foto ou peça. O que era antes fica no histórico."))] : [])),
      ...avisos(insp, guardada, podeEditar),
      ...(fora ? [blocoDeFora(insp, { aoMudar: carregar })] : [
        // 4: o resumo das irregularidades (a livre não tem OK)
        el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Resumo das irregularidades"),
          el("div", { class: "kpis" },
            kpi("Irregularidades", c.irregularidades, ck && c.irrAdicionais ? `${c.irrAdicionais} fora do checklist` : ""),
            kpi("P1", c.p1, "", c.p1 ? "vencida" : ""), kpi("P2", c.p2), kpi("P3", c.p3),
            kpi("Fotos", c.fotos),
            ...(rec.pecas || cp.pecas || cp.irregularidadesComPeca ? [kpi("Peças", cp.pecas,
              cp.irregularidadesComPeca ? plural(cp.irregularidadesComPeca, "irregularidade precisa", "irregularidades precisam") : "")] : [])),
          ...(c.irregularidades ? [] : [el("p", { class: "insp-nota" },
            concluida ? "Nenhuma irregularidade registrada nesta inspeção." : "Nenhuma irregularidade registrada até agora.")])),
        // o checklist de referência continua com as contas dele, à parte
        ...(ck ? [el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Checklist de referência"),
          el("div", { class: "kpis" },
            kpi("Registros", c.registros, c.registrosLivres ? `${c.registrosLivres} fora do checklist` : ""),
            kpi("OK", c.registrosOk, "", "ok"),
            kpi("Avaliados", `${c.checklistAvaliados} de ${c.checklistTotal}`, "OK + irregularidade"),
            kpi("Não se aplica", c.checklistNA), kpi("Não avaliados", c.checklistNaoAvaliados)))] : []),
        // 5 a 9: os registros, cada um com a descrição, a prioridade, as fotos, as peças e o acompanhamento
        blocoRegistros(insp, { ck, aoMudar: carregar }),
        ...(ck ? [blocoNaoAvaliados(insp)].filter(Boolean) : [])]),
      ...(insp.revisoes && insp.revisoes.length ? [blocoRevisoes(insp)] : []),
      el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, fora ? "Observações" : "Considerações finais"),
        insp.obs_gerais ? el("p", { class: "insp-texto" }, insp.obs_gerais)
          : el("p", { class: "insp-nota" }, fora ? "Sem observações." : "O inspetor não registrou considerações finais.")),
      // 10: os relatórios, por último
      ...(concluida && !fora ? [blocoRelatorio(insp, { meu })] : []),
      ...(souPCM() && rec.apagar ? [blocoApagar(insp)] : []));
  }

  function avisos(insp, guardada, podeEditar) {
    const a = [];
    if (insp.situacao === "rascunho") {
      a.push(el("p", { class: "insp-alerta" }, `Rascunho em andamento: só ${insp.registrada_por} preenche e conclui. Aqui aparece o que já subiu para o banco.`));
    }
    if (insp.situacao === "descartada") a.push(el("p", { class: "insp-alerta" }, "Esta inspeção foi descartada: não vai para o PCM nem tem relatório."));
    if (guardada && podeEditar) {
      const txt = guardada.erro === "conflito"
        ? "Outra pessoa salvou uma edição desta inspeção antes da sua: abra a sua edição para decidir o que fica."
        : guardada.erro ? `A sua edição desta inspeção não foi salva: ${guardada.erro}`
          : guardada.pendente ? "A sua edição desta inspeção foi salva sem sinal: está guardada neste aparelho e sobe sozinha quando o sinal voltar."
            : "Você começou a editar esta inspeção e não salvou: a edição está guardada neste aparelho.";
      a.push(el("p", { class: "insp-alerta" }, txt, " ",
        el("button", { type: "button", class: "insp-link", onclick: () => ir("e=" + id) }, "Abrir a edição ›")));
    }
    return a;
  }

  function blocoRelatorio(insp, { meu }) {
    const rels = insp.relatorios || [];
    const sec = el("section", { class: "insp-bloco insp-rel" }, el("h2", { class: "insp-h2" }, "Relatórios"));
    const emCurso = m.gerando(id) || passo;
    if (emCurso) sec.append(el("p", { class: "insp-rel-andando", role: "status" }, el("span", { class: "insp-rel-passo" }, passo || "Gerando o relatório…")));
    if (!rels.length && !emCurso) {
      sec.append(el("p", { class: "insp-nota" }, "O relatório ainda não saiu."),
        el("button", { type: "button", class: "primario", onclick: (e) => gerarAgora(e.currentTarget) }, "Gerar o relatório"));
    }
    if (rels.length) {
      sec.append(el("ul", { class: "insp-versoes" }, rels.slice().reverse().map((r) => {
        const nome = R.nomeDoPDF(insp, r.versao);
        const det = r.situacao === "pronto"
          ? `${quando(r.gerado_em)} · ${r.gerado_por}${r.paginas ? ` · ${plural(r.paginas, "página", "páginas")}` : ""}${r.bytes ? ` · ${tamanho(r.bytes)}` : ""}`
          : r.situacao === "gerando" ? `começou ${quando(r.gerado_em)} · ${r.gerado_por}` : (r.erro || "falhou");
        return el("li", { class: "insp-versao" },
          el("div", { class: "insp-versao-nome" }, el("b", {}, `Versão ${r.versao}`),
            chip(r.situacao === "pronto" ? "pronto" : r.situacao === "gerando" ? "gerando" : "falhou",
              r.situacao === "pronto" ? "ok" : r.situacao === "gerando" ? "andando" : "vencida")),
          el("div", { class: "insp-fraco insp-versao-det" }, det, versaoResumo(r)),
          el("div", { class: "insp-versao-acoes" },
            r.situacao === "pronto" ? [
              el("button", { type: "button", onclick: (e) => abrirPDF(r, nome, e.currentTarget) }, "Ver"),
              el("button", { type: "button", onclick: (e) => baixarPDF(r, nome, e.currentTarget) }, "Baixar")]
              : !emCurso && (r.situacao === "falhou" || m.gerandoParado(r))
                ? el("button", { type: "button", class: "primario", onclick: (e) => gerarAgora(e.currentTarget) }, "Gerar de novo") : null));
      })));
      if (rels.length > 1) sec.append(el("p", { class: "insp-nota" }, "As versões de antes ficam guardadas como saíram."));
    }
    // a versão nova: o PCM, quando o tratamento ou a inspeção mudou depois da última; quem fez a inspeção, depois de
    // editar (o banco confere as duas coisas)
    const vn = m.versaoNovaCabe(insp);
    if ((souPCM() || meu) && !emCurso && vn.ultima && vn.ultima.situacao === "pronto") {
      const pode = souPCM() ? vn.cabe : vn.revisoes > 0 && !!rec.revisao;
      const oQue = [vn.revisoes ? (vn.revisoes === 1 ? "a inspeção (1 edição)" : `a inspeção (${vn.revisoes} edições)`) : "",
        vn.mudaram ? `o tratamento de ${plural(vn.mudaram, "irregularidade", "irregularidades")}` : ""].filter(Boolean);
      if (pode) {
        sec.append(el("div", { class: "insp-rel-nova" },
          el("p", {}, `Depois da versão ${vn.ultima.versao}, mudou ${m.juntarE(oQue)}.`),
          el("button", { type: "button", class: "primario", onclick: (e) => gerarAgora(e.currentTarget, true) }, `Gerar a versão ${vn.ultima.versao + 1}`)));
      } else if (souPCM()) {
        sec.append(el("p", { class: "insp-nota" }, "A versão mais nova já tem a inspeção e o tratamento de hoje. Quando mudarem, a versão nova pode ser gerada aqui."));
      } else if (vn.mudaram) {
        sec.append(el("p", { class: "insp-nota" }, "O tratamento mudou depois da última versão: a versão nova sai pelo PCM."));
      }
    }
    return sec;
  }

  async function gerarAgora(b, versaoNova = false) {
    b.disabled = true;
    try {
      const r = await m.gerar(id, { versaoNova });
      if (r && !r.jaPronto) avisar(`Relatório pronto: versão ${r.linha.versao}.`);
    } catch (e) {
      if (e.ocupado) avisar(e.message);
    }
  }

  // ── a feita fora do sistema: os arquivos dela (sql/11) ──

  function blocoDeFora(insp, { aoMudar }) {
    const anexos = insp.anexos || [];
    const pode = (souPCM() || insp.registrada_por === pessoas.nome()) && !!rec.de_fora;
    const sec = el("section", { class: "insp-bloco insp-anexos" },
      el("h2", { class: "insp-h2" }, "Arquivos da inspeção"),
      el("p", { class: "insp-nota" }, "Feita fora do sistema (no papel ou em outro programa): aqui ficam os arquivos dela, como vieram. " +
        "Ela cumpre a programação do mês como as outras; registros e relatório do sistema ela não tem."));
    if (!anexos.length) sec.append(el("p", { class: "insp-nota" }, pode ? "Nenhum arquivo ainda: ponha o PDF ou as fotos do papel." : "Nenhum arquivo."));
    else sec.append(el("ul", { class: "insp-anexos-lista" }, anexos.map((a) => linhaAnexo(a, { pode, aoMudar }))));
    if (pode) {
      const estado = el("span", { class: "insp-fraco", role: "status" });
      const entrada = el("input", { type: "file", accept: "application/pdf,image/*", multiple: true, class: "insp-arquivo", tabIndex: -1, "aria-hidden": "true" });
      entrada.addEventListener("change", async () => {
        const arqs = [...(entrada.files || [])];
        entrada.value = "";
        let n = 0;
        for (const [k, a] of arqs.entries()) {
          if (anexos.length + n >= B.ANEXOS_POR_INSPECAO) { erro(`Cabem até ${B.ANEXOS_POR_INSPECAO} arquivos por inspeção.`); break; }
          estado.textContent = arqs.length > 1 ? `Enviando ${k + 1} de ${arqs.length}…` : "Enviando o arquivo…";
          try { await B.anexarArquivo(insp.id, a); n++; } catch (e) { erro(`${a.name}: ${e.message}`); }
        }
        estado.textContent = "";
        if (n) { avisar(n === 1 ? "Arquivo posto na inspeção." : `${n} arquivos postos na inspeção.`); aoMudar(); }
      });
      sec.append(el("div", { class: "insp-fotos-botoes" },
        el("button", { type: "button", class: "insp-foto-bt", id: "insp-anexo-por", disabled: anexos.length >= B.ANEXOS_POR_INSPECAO,
          onclick: () => entrada.click() }, icone("clipe", 18), "Pôr arquivo (PDF ou foto)"),
        el("small", { class: "insp-fraco" }, `até ${B.ANEXOS_POR_INSPECAO} arquivos; o PDF até 15 MB`),
        estado, entrada));
    }
    return sec;
  }

  // ── apagar (só o PCM, de vez; sql/11) ──

  function blocoApagar(insp) {
    return el("section", { class: "insp-bloco insp-apagar" },
      el("h2", { class: "insp-h2" }, "Apagar a inspeção"),
      el("p", { class: "insp-nota" }, "Só o PCM apaga, e é de vez: saem os registros, as fotos, as peças, a conversa, os arquivos e os relatórios. " +
        "Fica só a linha do que ela era, de quem apagou, quando e por quê. Se a baixa da programação veio desta inspeção, a programação volta a ficar em aberto."),
      el("button", { type: "button", class: "perigo", id: "insp-apagar", onclick: () => apagar(insp) }, "Apagar esta inspeção…"));
  }

  async function apagar(insp) {
    const fMotivo = el("textarea", { rows: 3, maxLength: R.LIMITES.motivo_apagar, placeholder: "Ex.: lançada na frota errada; repetida" });
    let indo = false;
    const r = await caixa({ titulo: `Apagar a ${insp.numero || "inspeção"}?`,
      corpo: el("div", {},
        el("p", {}, `Frota ${insp.frota} · ${br(insp.data)} · ${insp.inspetor}. Não tem volta: a inspeção não pode ser trazida de volta.`),
        el("label", { class: "campo" }, el("span", {}, "Por que apagar (obrigatório)"), fMotivo)),
      acoes: [{ rotulo: "Cancelar", valor: false }, { rotulo: "Apagar de vez", classe: "perigo", acao: async () => {
        if (indo) throw new Error("Apagando…");
        if (fMotivo.value.trim().length < 3) { fMotivo.focus(); throw new Error("Escreva por que apagar (pelo menos 3 letras)."); }
        indo = true;
        try { return await B.apagarInspecao(insp.id, fMotivo.value); } finally { indo = false; }
      } }] });
    if (!r) return;
    const baixa = r.baixa === "desfeita" ? " A programação dela voltou a ficar em aberto."
      : r.baixa === "ficou" ? " A baixa da programação ficou como estava." : "";
    avisar(`${r.numero || insp.numero || "A inspeção"} foi apagada.${baixa}` +
      (r.ficaram && r.ficaram.length ? " Alguns arquivos saem do banco na próxima vez que o PCM abrir as Inspeções." : ""));
    ir(voltarPara);
  }

  await carregar();
}

const tamanho = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} kB`);

function versaoResumo(r) {
  const i = r.resumo && r.resumo.irregularidades;
  if (!i || r.situacao !== "pronto" || !i.total) return null;
  return ` · ${i.concluidas || 0} de ${plural(i.total, "irregularidade concluída", "irregularidades concluídas")} na hora`;
}

function voltar(ir, para = "a=historico") {
  return el("button", { type: "button", class: "discreto insp-voltar", onclick: () => ir(para) }, para === "a=historico" ? "‹ Histórico" : "‹ Inspeções");
}

const CURTO = { ok: "OK", irregular: "Irregularidade", na: "Não se aplica", pendente: "Não avaliado" };
const CHIP = { ok: "ok", irregular: "hoje", na: "cancelada", pendente: "" };

/** Os registros por sistema, cada um com a descrição e a prioridade, as fotos (as retiradas pela edição à parte,
 *  guardadas), as peças e, na irregularidade, o número dela (o mesmo do relatório) e o acompanhamento. */
function blocoRegistros(insp, { ck, aoMudar }) {
  const sec = el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Registros por sistema"));
  const gs = R.emSistemas(R.registros(insp));
  if (!gs.length) { sec.append(el("p", { class: "insp-nota" }, ck ? "Nenhum registro." : "Nenhuma irregularidade registrada.")); return sec; }
  const nums = R.numerosDasIrregularidades(insp);
  for (const g of gs) {
    const deAntes = ck ? 0 : g.registros.filter((r) => r.resultado !== "irregular").length;
    const conta = ck
      ? [plural(g.registros.length, "registro", "registros"), g.irregularidades ? plural(g.irregularidades, "irregularidade", "irregularidades") : ""]
      : [g.irregularidades ? plural(g.irregularidades, "irregularidade", "irregularidades") : "", deAntes ? plural(deAntes, "registro de antes", "registros de antes") : ""];
    sec.append(el("div", { class: "insp-ficha-grupo" },
      el("h3", {}, g.sistema, el("span", { class: "insp-fraco" }, " · " + conta.filter(Boolean).join(" · "))),
      el("ul", { class: "insp-ficha-itens" }, g.registros.map((r) => registroDaFicha(insp, r, { nums, ck, aoMudar })))));
  }
  return sec;
}

function registroDaFicha(insp, r, { nums, ck, aoMudar }) {
  const irr = r.irregularidades;
  const prio = r.prioridade;
  const todas = insp.pecas || [];
  const fotos = r.fotos.filter((f) => !f.removida_em);
  const retiradas = r.fotos.filter((f) => f.removida_em);
  const pecas = irr.flatMap((i) => R.pecasDa(i.id, todas));
  const precisa = irr.some((i) => R.precisaPeca(i, todas));
  // o registro que entrou por uma edição depois da conclusão fica marcado (o resto veio na inspeção)
  const naEdicao = Number((r.item && r.item.revisao) || (irr[0] && irr[0].revisao)) || 0;
  // na livre, o OK de antes (a livre agora registra só irregularidades) continua, marcado
  const deAntes = !ck && r.resultado !== "irregular";
  const onde = `${r.sistema || "Sem sistema"} › ${r.componente || "sem componente"}`;
  return el("li", { class: "insp-ficha-item r-" + r.resultado + (prio ? " p" + prio : ""), id: irr[0] ? "irr-" + irr[0].id : null },
    el("span", { class: "insp-ficha-comp" }, r.componente || "Sem componente",
      ck && r.livre ? el("span", { class: "insp-opc" }, "fora do checklist") : null),
    el("span", { class: "insp-ficha-chips" },
      ck || deAntes ? chip(`${CURTO[r.resultado] || r.resultado}${deAntes ? " (registro de antes)" : ""}`, CHIP[r.resultado]) : null,
      prio ? chip("P" + prio, prio === 1 ? "p1" : "") : null,
      naEdicao ? chip(`entrou na edição ${naEdicao}`, "andando") : null),
    r.descricao ? el("p", { class: "insp-texto insp-ficha-desc" }, r.resultado === "na" ? `Por que não se aplica: ${r.descricao}` : r.descricao) : null,
    r.observacaoTecnica ? el("p", { class: "insp-texto insp-fraco insp-ficha-desc" }, `Observação técnica: ${r.observacaoTecnica}`) : null,
    r.obsItem ? el("p", { class: "insp-texto insp-fraco insp-ficha-desc" }, `Observação: ${r.obsItem}`) : null,
    fotos.length ? miniaturas(fotos, { legenda: onde }) : null,
    retiradas.length ? el("details", { class: "insp-retiradas" },
      el("summary", {}, plural(retiradas.length, "foto retirada do relatório", "fotos retiradas do relatório"), el("span", { class: "insp-fraco" }, " (guardadas)")),
      miniaturas(retiradas, { legenda: onde, retiradas: true })) : null,
    precisa || pecas.length ? pecasDaFicha(pecas) : null,
    ...irr.map((i) => blocoAcompanhamento(insp, i, nums.get(i.id), { aoMudar, mostrarDescricao: irr.length > 1 })));
}

/** As peças da irregularidade (só referência: nada de estoque nem Protheus). */
function pecasDaFicha(pecas) {
  return el("div", { class: "insp-ficha-pecas" },
    el("div", { class: "insp-ficha-pecas-tit" }, icone("peca", 15),
      pecas.length ? `Necessita de peça · ${plural(pecas.length, "peça", "peças")}` : "Necessita de peça (ainda a definir)"),
    pecas.length ? el("ul", {}, pecas.map((p) => el("li", {}, R.textoPeca(p),
      p.observacao ? el("span", { class: "insp-fraco" }, ` — ${p.observacao}`) : null))) : null);
}

/** O número da irregularidade e o acompanhamento dela: a situação, quem cuida, a conversa e o botão (o PCM trata; o
 *  inspetor acompanha, responde e pergunta). */
function blocoAcompanhamento(insp, i, n, { aoMudar, mostrarDescricao }) {
  const concl = insp.situacao === "concluida";
  const trat = [];
  if (i.responsavel) trat.push(`Responsável: ${i.responsavel}`);
  if (i.encaminhamento) trat.push(`Encaminhamento: ${i.encaminhamento}`);
  if (i.fornecedor) trat.push(`Fornecedor: ${i.fornecedor}`);
  if (i.os_protheus) trat.push(`OS no Protheus: ${i.os_protheus}`);
  const conversa = (insp.comentarios || []).filter((c) => c.irregularidade_id === i.id);
  const pergunta = R.perguntaAberta(conversa);
  return el("div", { class: "insp-ficha-trat" },
    el("div", { class: "insp-trat-linha" },
      el("span", { class: "insp-irr-num" }, `Irregularidade ${n || ""}`.trim()),
      ...(concl ? [
        chip(R.rotuloSituacao(i.situacao), corSituacao(i.situacao)),
        i.proxima_parada ? chip("próxima parada", "andando") : null,
        trat.length ? el("span", { class: "insp-fraco" }, trat.join(" · ")) : null,
        conversa.length ? el("span", { class: "insp-fraco insp-conversa-n", title: plural(conversa.length, "mensagem", "mensagens") },
          icone("conversa", 14), ` ${conversa.length}`) : null,
        pergunta ? chip(pergunta.autor === pessoas.nome() ? "esperando resposta" : `${R.rotuloPapel(pergunta.papel) || pergunta.autor} perguntou`, "hoje") : null,
        el("button", { type: "button", class: "mini", onclick: async () => {
          const { acompanhar } = await import("./insp_pcm.js");
          acompanhar(i.id, { aoSalvar: aoMudar });
        } }, souPCM() ? "Tratar" : "Acompanhar")] : [])),
    mostrarDescricao && i.descricao ? el("p", { class: "insp-texto" }, i.descricao) : null,
    i.analise && concl ? el("p", { class: "insp-texto insp-fraco" }, `Análise do PCM: ${i.analise}`) : null);
}

/** As edições depois da conclusão: quem, quando, o porquê e o que mudou (com o antes). */
function blocoRevisoes(insp) {
  const revs = insp.revisoes.slice().sort((a, b) => b.numero - a.numero);
  return el("section", { class: "insp-bloco insp-revs" },
    el("h2", { class: "insp-h2" }, "Edições depois da conclusão"),
    el("p", { class: "insp-nota" }, "O que foi registrado na conclusão não se perde: cada edição guarda quem mudou, quando e o que era antes. " +
      "Os relatórios que já saíram ficam como saíram."),
    el("ol", { class: "insp-revs-lista" }, revs.map((v) => {
      const linhas = R.linhasDaRevisao(v);
      const lista = el("ul", { class: "insp-rev-linhas" }, linhas.map((t) => el("li", {}, t)));
      return el("li", { class: "insp-rev" },
        el("div", { class: "insp-rev-cab" }, el("b", {}, `Edição ${v.numero}`),
          el("span", { class: "insp-fraco" }, ` · ${quando(v.em)} · ${v.autor}`), papelDe(v.papel)),
        v.motivo ? el("p", { class: "insp-texto" }, `Motivo: ${v.motivo}`) : null,
        linhas.length > 8 ? el("details", {}, el("summary", {}, plural(linhas.length, "mudança", "mudanças")), lista)
          : linhas.length ? lista : el("p", { class: "insp-nota" }, "Sem mudança registrada."));
    })));
}

/** No modo checklist, os componentes que ficaram sem avaliação (fechado: não é falta, é o que não foi olhado). */
function blocoNaoAvaliados(insp) {
  const faltam = R.emGrupos(insp.itens || []).map((g) => [g.grupo, g.itens.filter((x) => x.resultado === "pendente")]).filter(([, xs]) => xs.length);
  const n = faltam.reduce((s, [, xs]) => s + xs.length, 0);
  if (!n) return null;
  return el("details", { class: "insp-bloco insp-nao-avaliados" },
    el("summary", {}, `Do checklist, não avaliados (${n})`),
    el("ul", {}, faltam.map(([g, xs]) => el("li", {}, el("b", {}, g), ": ", xs.map((x) => x.componente).join(", ")))));
}

/** As fotos de um registro, grandes o bastante para ver no tablet; tocar abre a foto inteira (e a anterior e a
 *  próxima). A de destaque leva a estrela; a retirada pela edição fica apagada. */
function miniaturas(fotos, { legenda = "", retiradas = false } = {}) {
  return el("div", { class: "insp-miniaturas insp-miniaturas-ficha" }, fotos.map((f, i) => {
    const img = el("img", { alt: `Foto ${i + 1}${legenda ? ` de ${legenda}` : ""}`, loading: "lazy", decoding: "async" });
    B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
    const marca = f.destaque && !retiradas;
    return el("button", { type: "button", class: "insp-mini" + (marca ? " destaque" : "") + (retiradas ? " retirada" : ""),
      "aria-label": `Abrir a foto ${i + 1}${marca ? ", em destaque no relatório" : ""}${retiradas ? ", retirada do relatório" : ""}`,
      onclick: () => verFotos(fotos, i, { legenda: () => legenda }) },
    img, ...(marca ? [el("span", { class: "insp-mini-marca", "aria-hidden": "true" }, icone("estrela", 14))] : []));
  }));
}

/** As fotos grandes, uma de cada vez, com a anterior e a próxima. Tocar na foto amplia no tamanho de verdade (e ela
 *  se arrasta para ver o detalhe); tocar de novo volta. */
export function verFotos(fotos, inicio = 0, { legenda = () => "" } = {}) {
  if (!fotos.length) return;
  let i = inicio;
  const { quadro, img } = fotoAmpliavel("", "");
  const conta = el("span", { class: "insp-foto-conta", "aria-live": "polite" });
  const leg = el("p", { class: "insp-nota insp-foto-leg" });
  const mostrar = (j) => {
    i = (j + fotos.length) % fotos.length;
    const f = fotos[i];
    quadro.classList.remove("ampliada");
    quadro.setAttribute("aria-pressed", "false");
    quadro.title = "Tocar para ampliar";
    img.removeAttribute("src");
    img.alt = `Foto ${i + 1} de ${fotos.length}`;
    B.urlDaFoto(f).then((u) => { if (u && fotos[i] === f) img.src = u; });
    conta.textContent = fotos.length > 1 ? `${i + 1} de ${fotos.length}` : "";
    leg.textContent = [legenda(f, i), f.destaque && !f.removida_em ? "em destaque no relatório" : "",
      f.removida_em ? "retirada do relatório (guardada)" : "", "toque na foto para ampliar"].filter(Boolean).join(" · ");
  };
  const nav = fotos.length > 1 ? [el("div", { class: "insp-foto-nav" },
    el("button", { type: "button", onclick: () => mostrar(i - 1) }, "‹ Anterior"), conta,
    el("button", { type: "button", onclick: () => mostrar(i + 1) }, "Próxima ›"))] : [];
  mostrar(i);
  caixa({ titulo: "Fotos", largura: "980px", corpo: el("div", { class: "insp-foto-ver" }, quadro, leg, ...nav),
    acoes: [{ rotulo: "Fechar", valor: false }] });
}

// ── os arquivos da feita fora ──────────────────────────────────────────────

function linhaAnexo(a, { pode, aoMudar }) {
  const pdf = a.tipo === "application/pdf";
  const nome = a.nome || (pdf ? "documento.pdf" : "foto.jpg");
  return el("li", { class: "insp-anexo" },
    el("span", { class: "insp-anexo-ic", "aria-hidden": "true" }, icone("clipe", 16)),
    el("span", { class: "insp-anexo-nome" }, nome,
      el("small", { class: "insp-fraco" }, ` · ${pdf ? "PDF" : "Foto"} · ${tamanho(a.bytes || 0)}${a.autor ? " · " + a.autor : ""}${a.criado_em ? " · " + quando(a.criado_em) : ""}`)),
    el("span", { class: "insp-anexo-acoes" },
      el("button", { type: "button", class: "mini", onclick: (e) => verAnexo(a, nome, e.currentTarget) }, "Ver"),
      el("button", { type: "button", class: "mini", onclick: async (e) => {
        const blob = await comBotao(e.currentTarget, () => B.baixarAnexo(a));
        if (blob) baixarBlob(blob, nome);
      } }, "Baixar"),
      pode ? el("button", { type: "button", class: "mini perigo", onclick: async () => {
        if (!(await confirmar("Tirar o arquivo?", `${nome} sai desta inspeção e é apagado do banco. Não dá para desfazer.`, "Tirar"))) return;
        try { await B.tirarAnexo(a); avisar("Arquivo tirado da inspeção."); aoMudar(); } catch (e) { erro(e.message); }
      } }, "Tirar") : null));
}

async function verAnexo(a, nome, b) {
  const blob = await comBotao(b, () => B.baixarAnexo(a));
  if (!blob) return;
  if (a.tipo === "application/pdf") { verPDF(blob, nome); return; }
  const u = URL.createObjectURL(blob);
  const { quadro } = fotoAmpliavel(u, nome);
  const r = await caixa({ titulo: nome, largura: "980px", corpo: el("div", {}, quadro, el("p", { class: "insp-nota" }, "Toque na foto para ampliar.")),
    acoes: [{ rotulo: "Baixar", valor: "baixar" }, { rotulo: "Fechar", classe: "primario", valor: false }] });
  if (r === "baixar") baixarBlob(blob, nome);
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
