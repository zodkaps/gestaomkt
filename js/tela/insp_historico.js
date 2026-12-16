// Inspeções: o Histórico (que é também o painel dos relatórios) e a ficha de uma inspeção (15/12/2026).
//
// O Histórico é uma lista só (escolha do Mateus): cada inspeção com os números dela, a programação a que está ligada e
// o relatório, para ver ou baixar ali mesmo, sem uma segunda tela de relatórios. A ficha mostra tudo de uma inspeção —
// os registros por sistema (os OK também), as irregularidades com as fotos e o tratamento — e as versões do relatório.

import * as pessoas from "../pessoas.js";
import * as R from "../inspecoes/regras.js";
import * as B from "../inspecoes/banco.js";
import { el, limpar, br, brCurto, quando, avisar, erro, caixa, vazio, chip } from "../ui.js";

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
      el("span", { class: "insp-fraco insp-l-prog" }, l.programacao_id ? `Programação ${l.programacao_mes || ""}` : l.origem === "importada" ? "" : "Não programada")),
    el("div", { class: "insp-l-frota" }, el("b", {}, l.frota),
      el("span", { class: "insp-fraco" }, l.tipo_veiculo || ""), l.frota_na_lista ? null : chip("fora da lista", "hoje")),
    el("div", { class: "insp-l-data" }, el("span", {}, br(l.data) + (l.local ? ` · ${l.local}` : "")), el("span", { class: "insp-fraco" }, l.inspetor)),
    el("div", { class: "insp-l-comp" }, el("span", { class: "insp-rot-cel" }, "Registros "),
      plural(c.registros, "registro", "registros"),
      el("span", { class: "insp-fraco" }, (l.modo || "checklist") === "checklist" && c.checklistTotal
        ? ` · checklist ${c.checklistAvaliados}/${c.checklistTotal}` : ` · ${R.rotuloModo(l).toLowerCase()}`)),
    el("div", { class: "insp-l-irr" }, el("span", { class: "insp-rot-cel" }, "Irregularidades "),
      c.irregularidades ? [el("b", {}, String(c.irregularidades)), " ", ...ps] : el("span", { class: "insp-fraco" }, "nenhuma")),
    el("div", { class: "insp-l-trat" }, el("span", { class: "insp-rot-cel" }, "Tratamento "),
      c.irregularidades && l.situacao === "concluida" ? `${c.irrConcluidas} de ${c.irregularidades} concluídas` : el("span", { class: "insp-fraco" }, "—")),
    rel);
}

/** O relatório de uma linha da vista `inspecoes_resumo`: a versão e os botões Ver e Baixar (o Histórico e a
 *  programação do mês no Início). */
/** O relatório de uma inspeção numa linha de lista. `curto` (a programação do Início): só o Ver (a janela do PDF tem
 *  o Baixar), para a linha caber no tablet deitado. */
export function colunaRelatorio(l, { curto = false } = {}) {
  const raiz = el("div", { class: "insp-l-rel" });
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

export async function ficha(raiz, id, { ir, desmontes, voltarPara = "a=historico" }) {
  const area = el("div", { class: "insp insp-ficha" }, el("p", { class: "insp-carregando" }, "Carregando a inspeção…"));
  raiz.append(area);
  const m = await relatorio();
  let autoGerou = false;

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
    pintar(insp);
    // a v1 que não saiu (ou parou no meio) sai agora, uma vez por visita
    const ult = insp.relatorios[insp.relatorios.length - 1];
    if (insp.situacao === "concluida" && !autoGerou && !m.gerando(id) &&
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

  function pintar(insp) {
    const c = R.contar(insp);
    const ck = (insp.modo || "checklist") === "checklist" && insp.origem !== "importada";
    const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
    limpar(area).append(
      voltar(ir, voltarPara),
      el("header", { class: "insp-topo insp-ficha-topo" },
        el("div", { class: "insp-topo-linha" },
          el("div", { class: "insp-topo-frota" }, insp.frota),
          el("div", { class: "insp-topo-dados" },
            el("div", {}, el("b", {}, insp.numero || "Sem número"), " · ", R.SITUACOES_INSPECAO[insp.situacao] || insp.situacao, " · ", R.rotuloModo(insp)),
            el("div", { class: "insp-fraco" }, `${br(insp.data)}${insp.local ? " · " + insp.local : ""} · ${insp.inspetor}${insp.tipo_veiculo ? " · " + insp.tipo_veiculo : ""}`)),
          el("span", { class: "insp-ficha-chips" },
            insp.programacao_id ? chip(`Programação ${insp.programacao_mes || ""}${insp.programacao_dia ? " · prevista " + brCurto(insp.programacao_dia) : ""}`, "andando")
              : insp.origem === "importada" ? null : chip("Não programada"),
            insp.frota_na_lista ? null : chip("frota fora da lista", "hoje")))),
      ...(insp.situacao === "rascunho" ? [el("p", { class: "insp-alerta" },
        `Rascunho em andamento: só ${insp.registrada_por} preenche e conclui. Aqui aparece o que já subiu para o banco.`)] : []),
      ...(insp.situacao === "descartada" ? [el("p", { class: "insp-alerta" }, "Esta inspeção foi descartada: não vai para o PCM nem tem relatório.")] : []),
      el("h2", { class: "insp-h2" }, "Registros"),
      el("div", { class: "kpis" },
        kpi("Registros", c.registros, ck && c.registrosLivres ? `${c.registrosLivres} fora do checklist` : ""),
        kpi("OK", c.registrosOk, "", "ok"),
        kpi("Com irregularidade", c.registrosIrregulares, "", c.registrosIrregulares ? "hoje" : ""),
        ...(ck || c.registrosNA ? [kpi("Não se aplica", c.registrosNA)] : [])),
      ...(ck ? [el("h2", { class: "insp-h2" }, "Checklist de referência"),
        el("div", { class: "kpis" },
          kpi("Avaliados", `${c.checklistAvaliados} de ${c.checklistTotal}`, "OK + irregularidade"),
          kpi("Não se aplica", c.checklistNA), kpi("Não avaliados", c.checklistNaoAvaliados))] : []),
      el("h2", { class: "insp-h2" }, "Irregularidades"),
      el("div", { class: "kpis" },
        kpi("Irregularidades", c.irregularidades),
        kpi("P1", c.p1, "", c.p1 ? "vencida" : ""), kpi("P2", c.p2), kpi("P3", c.p3), kpi("Fotos", c.fotos)),
      ...(insp.situacao === "concluida" ? [blocoRelatorio(insp)] : []),
      blocoRegistros(insp, { aoMudar: carregar }),
      ...(ck ? [blocoNaoAvaliados(insp)].filter(Boolean) : []),
      el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Considerações finais"),
        insp.obs_gerais ? el("p", { class: "insp-texto" }, insp.obs_gerais) : el("p", { class: "insp-nota" }, "O inspetor não registrou considerações finais.")));
  }

  function blocoRelatorio(insp) {
    const rels = insp.relatorios || [];
    const sec = el("section", { class: "insp-bloco insp-rel" }, el("h2", { class: "insp-h2" }, "Relatório técnico"));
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
    }
    // o PCM pede a versão nova quando o tratamento mudou depois da última
    const vn = m.versaoNovaCabe(insp);
    if (souPCM() && !emCurso && vn.ultima && vn.ultima.situacao === "pronto") {
      sec.append(vn.cabe
        ? el("div", { class: "insp-rel-nova" },
          el("p", {}, `O tratamento mudou em ${plural(vn.mudaram, "irregularidade", "irregularidades")} depois da versão ${vn.ultima.versao}.`),
          el("button", { type: "button", class: "primario", onclick: (e) => gerarAgora(e.currentTarget, true) }, `Gerar a versão ${vn.ultima.versao + 1}`))
        : el("p", { class: "insp-nota" }, "A versão mais nova já tem o tratamento de hoje. Quando o tratamento mudar, a versão nova pode ser gerada aqui."));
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

/** Os registros por sistema (os OK também), cada um com a descrição, as fotos e, na irregularidade, o número dela (o
 *  mesmo do relatório) e o tratamento do PCM. */
function blocoRegistros(insp, { aoMudar }) {
  const sec = el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Registros por sistema"));
  const gs = R.emSistemas(R.registros(insp));
  if (!gs.length) { sec.append(el("p", { class: "insp-nota" }, "Nenhum registro.")); return sec; }
  const nums = R.numerosDasIrregularidades(insp);
  const ck = (insp.modo || "checklist") === "checklist";
  for (const g of gs) {
    sec.append(el("div", { class: "insp-ficha-grupo" },
      el("h3", {}, g.sistema, el("span", { class: "insp-fraco" }, ` · ${plural(g.registros.length, "registro", "registros")}` +
        (g.irregularidades ? ` · ${plural(g.irregularidades, "irregularidade", "irregularidades")}` : ""))),
      el("ul", { class: "insp-ficha-itens" }, g.registros.map((r) => registroDaFicha(insp, r, { nums, ck, aoMudar })))));
  }
  return sec;
}

function registroDaFicha(insp, r, { nums, ck, aoMudar }) {
  const irr = r.irregularidades;
  const prio = r.prioridade;
  return el("li", { class: "insp-ficha-item r-" + r.resultado + (prio ? " p" + prio : ""), id: irr[0] ? "irr-" + irr[0].id : null },
    el("span", { class: "insp-ficha-comp" }, r.componente || "Sem componente",
      ck && r.livre ? el("span", { class: "insp-opc" }, "fora do checklist") : null),
    el("span", { class: "insp-ficha-chips" },
      chip(CURTO[r.resultado] || r.resultado, CHIP[r.resultado]),
      prio ? chip("P" + prio, prio === 1 ? "p1" : "") : null),
    r.descricao ? el("p", { class: "insp-texto insp-ficha-desc" }, r.resultado === "na" ? `Por que não se aplica: ${r.descricao}` : r.descricao) : null,
    r.observacaoTecnica ? el("p", { class: "insp-texto insp-fraco insp-ficha-desc" }, `Observação técnica: ${r.observacaoTecnica}`) : null,
    r.obsItem ? el("p", { class: "insp-texto insp-fraco insp-ficha-desc" }, `Observação: ${r.obsItem}`) : null,
    ...irr.map((i) => blocoTratamento(insp, i, nums.get(i.id), { aoMudar, mostrarDescricao: irr.length > 1 })),
    r.fotos.length ? miniaturas(r.fotos) : null);
}

/** O número da irregularidade e o tratamento dela (o PCM trata daqui). */
function blocoTratamento(insp, i, n, { aoMudar, mostrarDescricao }) {
  const trat = [];
  if (i.responsavel) trat.push(`Responsável: ${i.responsavel}`);
  if (i.encaminhamento) trat.push(`Encaminhamento: ${i.encaminhamento}`);
  if (i.fornecedor) trat.push(`Fornecedor: ${i.fornecedor}`);
  if (i.os_protheus) trat.push(`OS no Protheus: ${i.os_protheus}`);
  return el("div", { class: "insp-ficha-trat" },
    el("div", { class: "insp-trat-linha" },
      el("span", { class: "insp-irr-num" }, `Irregularidade ${n || ""}`.trim()),
      ...(insp.situacao === "concluida" ? [
        chip(R.rotuloSituacao(i.situacao), i.situacao === "concluida" ? "ok" : i.situacao === "aguardando_analise" ? "hoje" : "andando"),
        i.proxima_parada ? chip("próxima parada", "andando") : null,
        trat.length ? el("span", { class: "insp-fraco" }, trat.join(" · ")) : null,
        souPCM() ? el("button", { type: "button", class: "mini", onclick: async () => {
          const { tratar } = await import("./insp_pcm.js");
          tratar(i.id, { aoSalvar: aoMudar });
        } }, "Tratar") : null] : [])),
    mostrarDescricao && i.descricao ? el("p", { class: "insp-texto" }, i.descricao) : null,
    i.analise && insp.situacao === "concluida" ? el("p", { class: "insp-texto insp-fraco" }, `Análise do PCM: ${i.analise}`) : null);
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

function miniaturas(fotos) {
  return el("div", { class: "insp-miniaturas" }, fotos.map((f, i) => {
    const img = el("img", { alt: `Foto ${i + 1}`, loading: "lazy", decoding: "async" });
    B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
    return el("button", { type: "button", class: "insp-mini", onclick: () => {
      const g = el("img", { class: "insp-foto-grande", alt: `Foto ${i + 1}` });
      B.urlDaFoto(f).then((u) => { if (u) g.src = u; });
      caixa({ titulo: `Foto ${i + 1}`, largura: "920px", corpo: g, acoes: [{ rotulo: "Fechar", valor: false }] });
    } }, img);
  }));
}
