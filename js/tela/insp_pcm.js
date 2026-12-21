// Inspeções: o Acompanhamento das irregularidades, os Indicadores e o Checklist (15/12/2026, pedido do Mateus).
//
// Acompanhamento de irregularidades (16/12/2026; antes "Tratamento PCM", só do PCM): a fila das irregularidades das
// inspeções concluídas, do inspetor e do PCM juntos. O PCM trata: a análise, o encaminhamento, o responsável, o
// fornecedor, o número da OS que já existe no Protheus (o site não cria OS), a próxima parada e a situação. O inspetor
// acompanha, responde e pergunta pela conversa, e complementa o que registrou (a descrição, as fotos, as peças) pela
// edição da inspeção. O banco confere quem pode o quê — o tratamento é do PCM; a conversa, dos dois; a edição, de quem
// fez a inspeção e do PCM — e guarda o histórico: quem mudou, quando, com o papel, o antes e o depois. A lista das
// peças fica ao lado: referência para separar ou comprar, sem estoque nem Protheus.
//
// Indicadores: poucos, e só contas dos registros. Registros, componentes do checklist e irregularidades nunca se
// somam. A programação do mês (as situações) fica no Início, onde o inspetor também vê: aqui não se repete.
//
// Checklist: quem tem a marca `inspecoes_admin` (o PCM dá, no banco; o inspetor David, por exemplo) cadastra, renomeia,
// ordena, desativa e reativa grupos e componentes, busca e vê os nomes repetidos. Nada se apaga, e a inspeção que já
// começou guarda a própria cópia do checklist.

import * as nuvem from "../nuvem.js";
import * as pessoas from "../pessoas.js";
import * as R from "../inspecoes/regras.js";
import * as B from "../inspecoes/banco.js";
import { chaveFrota, busca as buscaTexto, celulaCSV } from "../texto.js";
import { el, limpar, br, quando, avisar, erro, caixa, fecharCaixa, vazio, chip, barras } from "../ui.js";
import { icone } from "../icones.js";
import { papelDe, verFotos, baixarBlob } from "./insp_historico.js";

const enc = encodeURIComponent;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n + 1); return isoDia(d); };

export async function aba(id, p, ctx) {
  if (id === "tratamento") return abaAcompanhamento(p, ctx);
  if (id === "indicadores") return abaIndicadores(p, ctx);
  if (id === "checklist") return abaChecklist(p, ctx);
  limpar(p).append(vazio("Esta área não existe."));
}

// ── o Acompanhamento de irregularidades ────────────────────────────────────

const facomp = { vista: "irregularidades", situacao: "aberto", prioridade: "", frota: "", parada: false, pergunta: false, peca: false, minhas: false };

const corSituacao = (s) => (s === "concluida" ? "ok" : s === "aguardando_analise" ? "hoje" : "andando");

async function abaAcompanhamento(p, { ir }) {
  const rec = await B.recursos().catch(() => ({ versao: 0 }));
  const corpo = el("div", { class: "insp-acomp" });
  const troca = el("div", { class: "segmentos insp-troca", role: "group", "aria-label": "O que ver" });
  const pintarTroca = () => limpar(troca).append(...[["irregularidades", "Irregularidades"], ["pecas", "Peças"]].map(([v, t]) =>
    el("button", { type: "button", class: "seg-op" + (facomp.vista === v ? " on" : ""), "aria-pressed": String(facomp.vista === v), dataset: { vista: v },
      onclick: () => { if (facomp.vista === v) return; facomp.vista = v; pintarTroca(); abrirVista(); } }, t)));
  const abrirVista = () => (facomp.vista === "pecas" && rec.pecas ? listaDePecas(corpo) : filaDoAcompanhamento(corpo, { ir, rec }));
  limpar(p).append(...(rec.pecas ? [troca] : []), corpo);
  pintarTroca();
  await abrirVista();
}

async function filaDoAcompanhamento(p, { ir, rec }) {
  const pcm = pessoas.papel() === "pcm";
  const eu = pessoas.nome();
  let linhas = [];
  const lista = el("div", { class: "insp-fila", "aria-live": "polite" });
  const numeros = el("div", { class: "kpis insp-fila-kpis" });
  const fSit = el("select", { "aria-label": "Situação do tratamento", onchange: () => { facomp.situacao = fSit.value; pintar(); } },
    [["aberto", "Em aberto (tudo menos concluída)"], ["", "Todas as situações"], ...R.SITUACOES]
      .map(([v, t]) => el("option", { value: v, selected: v === facomp.situacao }, t)));
  const fPrio = el("select", { "aria-label": "Prioridade", onchange: () => { facomp.prioridade = fPrio.value; pintar(); } },
    [["", "Qualquer prioridade"], ["1", "P1"], ["2", "P2"], ["3", "P3"]].map(([v, t]) => el("option", { value: v, selected: v === facomp.prioridade }, t)));
  let tBusca = null;
  const fFrota = el("input", { type: "search", class: "busca-frota", placeholder: "Buscar frota", value: facomp.frota, "aria-label": "Buscar frota",
    autocomplete: "off", spellcheck: false, oninput: () => { clearTimeout(tBusca); tBusca = setTimeout(() => { facomp.frota = fFrota.value; pintar(); }, 180); } });
  const marca = (chave, rot) => {
    const c = el("input", { type: "checkbox", checked: facomp[chave], onchange: () => { facomp[chave] = c.checked; pintar(); } });
    return el("label", { class: "insp-check" }, c, rot);
  };
  limpar(p).append(
    el("p", { class: "insp-nota" }, pcm
      ? "O PCM trata cada irregularidade; o inspetor acompanha, responde e pergunta pela conversa. Tudo fica no histórico, com quem mudou."
      : "O PCM trata cada irregularidade; aqui você acompanha, responde as perguntas e pergunta. Para corrigir ou complementar o que registrou " +
        "(a descrição, uma foto, uma peça), abra a inspeção e use Editar a inspeção."),
    numeros,
    el("div", { class: "filtros insp-filtros" }, fFrota, fSit, fPrio, marca("parada", "Só as da próxima parada"),
      ...(rec.comentarios ? [marca("pergunta", "Com pergunta sem resposta")] : []),
      ...(rec.pecas ? [marca("peca", "Que precisam de peça")] : []),
      ...(pcm ? [] : [marca("minhas", "Só as minhas inspeções")])),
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

  const precisaPeca = (r) => !!r.precisa_peca || Number(r.pecas) > 0;

  function pintar() {
    const abertas = linhas.filter((r) => R.tratamentoAberto(r.situacao));
    const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
    const p1 = abertas.filter((r) => r.prioridade === 1).length;
    const aguardando = abertas.filter((r) => r.situacao === "aguardando_analise").length;
    const perguntas = abertas.filter((r) => r.pergunta_de).length;
    limpar(numeros).append(
      kpi("Em aberto", abertas.length, "irregularidades na fila"),
      kpi("Aguardando análise", aguardando, "ninguém olhou ainda", aguardando ? "hoje" : ""),
      kpi("P1 em aberto", p1, "", p1 ? "vencida" : ""),
      kpi("Na próxima parada", abertas.filter((r) => r.proxima_parada).length),
      ...(rec.comentarios ? [kpi("Perguntas sem resposta", perguntas, "na conversa", perguntas ? "hoje" : "")] : []),
      ...(rec.pecas ? [kpi("Precisam de peça", abertas.filter(precisaPeca).length, "em aberto")] : []));
    const k = chaveFrota(facomp.frota);
    const ls = linhas.filter((r) => {
      if (facomp.situacao === "aberto" ? !R.tratamentoAberto(r.situacao) : facomp.situacao && r.situacao !== facomp.situacao) return false;
      if (facomp.prioridade && String(r.prioridade) !== facomp.prioridade) return false;
      if (facomp.parada && !r.proxima_parada) return false;
      if (facomp.pergunta && rec.comentarios && !r.pergunta_de) return false;
      if (facomp.peca && rec.pecas && !precisaPeca(r)) return false;
      if (facomp.minhas && !pcm && r.registrada_por !== eu && r.inspetor !== eu) return false;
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
    const abrir = () => acompanhar(r.id, { aoSalvar: carregar, ir });
    const dias = Math.max(0, Math.round((Date.now() - Date.parse(r.data + "T12:00:00")) / 86400e3));
    const np = Number(r.pecas) || 0;
    return el("article", { class: "insp-fila-item p" + (R.prioridadeValida(r.prioridade) || 0), tabIndex: 0, role: "button",
      "aria-label": `${pcm ? "Tratar" : "Acompanhar"}: frota ${r.frota}, ${r.componente}`,
      onclick: (e) => { if (!e.target.closest("button")) abrir(); },
      onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); abrir(); } } },
      el("div", { class: "insp-fila-cab" },
        chip(R.rotuloPrioridade(r.prioridade), r.prioridade === 1 ? "p1" : ""),
        el("b", { class: "insp-fila-frota" }, r.frota),
        el("span", { class: "insp-fila-comp" }, `${r.grupo ? r.grupo + " · " : ""}${r.componente}`),
        r.origem === "adicional" && (r.modo || "checklist") === "checklist" ? chip("fora do checklist") : null),
      el("p", { class: "insp-fila-desc" }, r.descricao || "Sem descrição."),
      el("div", { class: "insp-fila-pe" },
        chip(R.rotuloSituacao(r.situacao), corSituacao(r.situacao)),
        r.proxima_parada ? chip("próxima parada", "andando") : null,
        r.pergunta_de ? chip(r.pergunta_de === eu ? "esperando resposta" : `${R.rotuloPapel(r.pergunta_papel) || r.pergunta_de} perguntou`, "hoje") : null,
        np ? el("span", { class: "insp-fila-peca" }, icone("peca", 14), ` ${plural(np, "peça", "peças")}`)
          : r.precisa_peca ? el("span", { class: "insp-fila-peca" }, icone("peca", 14), " precisa de peça") : null,
        Number(r.comentarios) ? el("span", { class: "insp-fraco insp-conversa-n", title: plural(Number(r.comentarios), "mensagem", "mensagens") },
          icone("conversa", 14), ` ${r.comentarios}`) : null,
        r.responsavel ? el("span", {}, `Resp.: ${r.responsavel}`) : null,
        r.os_protheus ? el("span", {}, `OS ${r.os_protheus}`) : null,
        r.fotos ? el("span", { class: "insp-fraco" }, plural(r.fotos, "foto", "fotos")) : null,
        el("span", { class: "insp-fraco insp-fila-origem" }, `${r.numero || ""} · ${br(r.data)} (${dias === 0 ? "hoje" : plural(dias, "dia", "dias")}) · ${r.inspetor}`)));
  }

  await carregar();
}

// ── as peças das irregularidades (referência; sem estoque nem Protheus) ────

const fpec = { frota: "", aberto: true };

async function listaDePecas(p) {
  let linhas = [];
  const lista = el("div", { class: "insp-fila", "aria-live": "polite" });
  const resumo = el("p", { class: "insp-nota insp-resumo-lista" });
  let tBusca = null;
  const fFrota = el("input", { type: "search", class: "busca-frota", placeholder: "Buscar frota", value: fpec.frota, "aria-label": "Buscar frota",
    autocomplete: "off", spellcheck: false, oninput: () => { clearTimeout(tBusca); tBusca = setTimeout(() => { fpec.frota = fFrota.value; pintar(); }, 180); } });
  const fAberto = el("input", { type: "checkbox", checked: fpec.aberto, onchange: () => { fpec.aberto = fAberto.checked; pintar(); } });
  const bCSV = el("button", { type: "button", onclick: () => baixarCSV() }, "Baixar a lista (CSV)");
  limpar(p).append(
    el("p", { class: "insp-nota" }, "As peças que as irregularidades pedem, como foram registradas: referência para separar ou comprar. " +
      "Nada aqui mexe no estoque nem no Protheus."),
    el("div", { class: "filtros insp-filtros" }, fFrota, el("label", { class: "insp-check" }, fAberto, "Só das irregularidades em aberto"), bCSV),
    resumo, lista);

  async function carregar() {
    limpar(lista).append(el("p", { class: "insp-carregando" }, "Carregando…"));
    try {
      linhas = (await B.pecasDasIrregularidades()).filter((x) => x.inspecao_situacao === "concluida");
    } catch (e) {
      limpar(lista).append(vazio(e.message));
      return;
    }
    pintar();
  }

  const filtradas = () => {
    const k = chaveFrota(fpec.frota);
    return linhas.filter((x) => (!fpec.aberto || R.tratamentoAberto(x.situacao)) && (!k || chaveFrota(x.frota).includes(k)))
      .sort((a, b) => Number(!R.tratamentoAberto(a.situacao)) - Number(!R.tratamentoAberto(b.situacao)) ||
        (a.prioridade || 9) - (b.prioridade || 9) || String(a.frota).localeCompare(String(b.frota)) || String(a.criada_em).localeCompare(String(b.criada_em)));
  };

  function pintar() {
    const ls = filtradas();
    const semCod = ls.filter((x) => !String(x.codigo || "").trim()).length;
    bCSV.disabled = !ls.length;
    resumo.textContent = ls.length ? `${plural(ls.length, "peça", "peças")} em ${plural(new Set(ls.map((x) => x.irregularidade_id)).size, "irregularidade", "irregularidades")}` +
      (semCod ? ` · ${plural(semCod, "sem código", "sem código")}` : "") : "";
    limpar(lista);
    if (!ls.length) { lista.append(vazio(linhas.length ? "Nenhuma peça com esses filtros." : "Nenhuma peça registrada nas irregularidades.")); return; }
    for (const x of ls.slice(0, 600)) lista.append(itemDaPeca(x));
    if (ls.length > 600) lista.append(el("p", { class: "insp-nota" }, `Mostrando 600 de ${ls.length}. Use os filtros ou baixe a lista.`));
  }

  function itemDaPeca(x) {
    const abrir = () => acompanhar(x.irregularidade_id, { aoSalvar: carregar });
    return el("article", { class: "insp-pecas-item p" + (R.prioridadeValida(x.prioridade) || 0), tabIndex: 0, role: "button",
      "aria-label": `Peça ${R.textoPeca(x)}: frota ${x.frota}, ${x.componente}`,
      onclick: abrir,
      onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); abrir(); } } },
      el("div", { class: "insp-fila-cab" }, icone("peca", 16), el("b", {}, R.textoPeca(x)),
        String(x.codigo || "").trim() ? null : chip("sem código", "hoje")),
      x.observacao ? el("p", { class: "insp-fila-desc" }, x.observacao) : null,
      el("div", { class: "insp-fila-pe" },
        el("b", { class: "insp-fila-frota" }, x.frota),
        el("span", {}, `${x.sistema ? x.sistema + " · " : ""}${x.componente}`),
        chip(R.rotuloPrioridade(x.prioridade), x.prioridade === 1 ? "p1" : ""),
        chip(R.rotuloSituacao(x.situacao), corSituacao(x.situacao)),
        x.os_protheus ? el("span", {}, `OS ${x.os_protheus}`) : null,
        el("span", { class: "insp-fraco insp-fila-origem" }, `${x.numero || ""} · ${br(x.data)} · ${x.inspetor}`)));
  }

  function baixarCSV() {
    const ls = filtradas();
    const cab = ["Frota", "Inspeção", "Data", "Inspetor", "Sistema", "Componente", "Prioridade", "Situação", "Código", "Descrição da peça",
      "Quantidade", "Unidade", "Observação da peça", "OS do Protheus", "Irregularidade"];
    const corpo = ls.map((x) => [x.frota, x.numero || "", br(x.data), x.inspetor, x.sistema || "", x.componente || "",
      R.prioridadeValida(x.prioridade) ? "P" + x.prioridade : "", R.rotuloSituacao(x.situacao), x.codigo || "", x.descricao || "",
      R.textoQuantidade(x.quantidade), x.unidade || "", x.observacao || "", x.os_protheus || "", x.irregularidade || ""]);
    const texto = "﻿" + [cab, ...corpo].map((l) => l.map(celulaCSV).join(";")).join("\r\n");
    baixarBlob(new Blob([texto], { type: "text/csv;charset=utf-8" }), `pecas-das-inspecoes-${isoDia(new Date())}.csv`);
  }

  await carregar();
}

/** A caixa do acompanhamento de uma irregularidade: o que foi registrado (as fotos, as peças), o tratamento do PCM, a
 *  conversa e o histórico. O PCM edita o tratamento e confere antes de gravar que ninguém mexeu nele enquanto a caixa
 *  estava aberta (o `tratada_em` de quando abriu; se mexeu, abre de novo com o que está no banco). O inspetor vê o
 *  tratamento e escreve na conversa. */
export async function acompanhar(irrId, { aoSalvar = () => {}, ir = null } = {}) {
  const rec = await B.recursos().catch(() => ({ versao: 0 }));
  let r, hist, fotos, conversa, pecas;
  try {
    const [ls, h, cs, ps] = await Promise.all([
      nuvem.rest(`irregularidades_pcm?id=eq.${enc(irrId)}&select=*`),
      B.historico(irrId),
      rec.comentarios ? B.comentarios({ irregularidade_id: irrId }) : [],
      rec.pecas ? nuvem.rest(`irregularidade_pecas?irregularidade_id=eq.${enc(irrId)}&select=*&order=criada_em.asc,id.asc`) : [],
    ]);
    r = (ls || [])[0];
    hist = h || [];
    conversa = (cs || []).slice();
    pecas = ps || [];
    // as fotos ficam no registro (item_id) desde o sql/10; as de antes, na irregularidade. A retirada pela edição não
    // aparece (ela está guardada, na ficha)
    fotos = r ? ((await nuvem.rest(`inspecao_fotos?select=*&order=criada_em.asc&or=(irregularidade_id.eq.${enc(irrId)}` +
      (r.item_id ? `,item_id.eq.${enc(r.item_id)}` : "") + ")")) || []).filter((f) => !f.removida_em) : [];
  } catch (e) { erro(B.mensagem(e.original || e)); return; }
  if (!r) { erro("Irregularidade não encontrada."); return; }
  if (r.inspecao_situacao !== "concluida") { erro("O acompanhamento começa depois que a inspeção é concluída."); return; }
  const pcm = pessoas.papel() === "pcm";
  const eu = pessoas.nome();
  const podeComplementar = !!rec.revisao && (pcm || r.registrada_por === eu);
  let conversou = false;

  // ── o tratamento: o PCM edita; o inspetor vê ──
  const fSit = el("select", {}, R.SITUACOES.map(([v, t]) => el("option", { value: v, selected: v === r.situacao }, t)));
  const texto = (v, max, props = {}) => el("input", { type: "text", value: v || "", maxLength: max, ...props });
  const fAnalise = el("textarea", { rows: 4, maxLength: R.LIMITES.analise, value: r.analise || "", placeholder: "O que o PCM viu e decidiu (opcional)" });
  const fEnc = texto(r.encaminhamento, R.LIMITES.encaminhamento, { placeholder: "Ex.: oficina interna, fornecedor, preventiva" });
  const nomes = pessoas.todos().map((x) => x.nome).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const fResp = texto(r.responsavel, R.LIMITES.responsavel, { list: "insp-resp-nomes", placeholder: "Quem cuida (opcional)" });
  const fForn = texto(r.fornecedor, R.LIMITES.fornecedor, { placeholder: "Se for com fornecedor (opcional)" });
  const fOS = texto(r.os_protheus, R.LIMITES.os_protheus, { placeholder: "Número da OS no Protheus (opcional)", inputMode: "numeric", autocomplete: "off" });
  const fParada = el("input", { type: "checkbox", checked: !!r.proxima_parada });
  const tratamento = pcm
    ? el("section", { class: "insp-acomp-sec" }, el("h3", { class: "insp-h3" }, "Tratamento do PCM"),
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
        el("label", { class: "insp-check insp-check-grande" }, fParada, "Fazer na próxima parada da frota")))
    : el("section", { class: "insp-acomp-sec" }, el("h3", { class: "insp-h3" }, "Tratamento do PCM"),
      el("dl", { class: "insp-trat-ver" },
        el("dt", {}, "Situação"), el("dd", {}, chip(R.rotuloSituacao(r.situacao), corSituacao(r.situacao))),
        ...[["Responsável", r.responsavel], ["Análise", r.analise], ["Encaminhamento", r.encaminhamento], ["Fornecedor", r.fornecedor],
          ["OS do Protheus", r.os_protheus], ["Próxima parada", r.proxima_parada ? "Sim, fazer na próxima parada da frota" : ""]]
          .filter(([, v]) => v).flatMap(([rot, v]) => [el("dt", {}, rot), el("dd", {}, v)])),
      ...(r.situacao === "aguardando_analise" && !r.analise ? [el("p", { class: "insp-nota" }, "O PCM ainda não analisou esta irregularidade.")] : []));

  // ── a conversa (sql/12): o inspetor e o PCM, cada um em nome próprio; só acrescenta ──
  const conv = el("div", { class: "insp-conversa", "aria-live": "polite" });
  const fMsg = el("textarea", { rows: 2, maxLength: R.LIMITES.comentario, "aria-label": "Mensagem",
    placeholder: pcm ? "Pergunte ao inspetor ou deixe um recado" : "Responda ao PCM ou pergunte" });
  const fPede = el("input", { type: "checkbox" });
  let idMsg = R.novoId(), falhou = false;
  fMsg.addEventListener("input", () => { if (falhou) { idMsg = R.novoId(); falhou = false; } });
  const bEnviar = el("button", { type: "button", onclick: () => enviar() }, icone("enviar", 16), "Enviar");
  const pintarConversa = () => {
    const aberta = R.perguntaAberta(conversa);
    limpar(conv).append(...(conversa.length
      ? [el("ol", { class: "insp-msgs" }, conversa.map((c) => el("li", { class: "insp-msg" + (c.autor === eu ? " minha" : "") + (c === aberta ? " aberta" : "") },
        el("div", { class: "insp-msg-cab" }, el("b", {}, c.autor), papelDe(c.papel), el("span", { class: "insp-fraco" }, quando(c.em)),
          c.pede_resposta ? chip(c === aberta ? "espera resposta" : "pediu resposta", c === aberta ? "hoje" : "") : null),
        el("p", { class: "insp-texto" }, c.texto))))]
      : [el("p", { class: "insp-nota" }, "Ninguém escreveu ainda.")]));
  };
  async function enviar() {
    const t = fMsg.value.trim();
    if (!t) { fMsg.focus(); erro("Escreva a mensagem."); return; }
    bEnviar.disabled = true;
    try {
      const c = await B.comentar({ inspecao_id: r.inspecao_id, irregularidade_id: r.id, texto: t, pede_resposta: fPede.checked, id: idMsg });
      if (!conversa.some((x) => x.id === c.id)) conversa.push(c);
      idMsg = R.novoId();
      falhou = false;
      fMsg.value = "";
      fPede.checked = false;
      conversou = true;
      pintarConversa();
    } catch (e) {
      falhou = true;
      erro(e.message);
    } finally { bEnviar.disabled = false; }
  }
  pintarConversa();
  const conversa_ = rec.comentarios ? el("section", { class: "insp-acomp-sec" }, el("h3", { class: "insp-h3" }, "Conversa"), conv,
    el("div", { class: "insp-msg-nova" },
      el("label", { class: "campo" }, el("span", {}, "Escrever"), fMsg),
      el("div", { class: "insp-msg-pe" },
        el("label", { class: "insp-check" }, fPede, pcm ? "Pedir resposta do inspetor" : "Pedir resposta do PCM"),
        bEnviar))) : null;

  // ── o histórico: o tratamento (do PCM) e o registro (do inspetor, pela edição), com o papel de quem mudou ──
  const linhaHist = (h) => {
    const nome = R.CAMPOS_HISTORICO[h.campo] || h.campo;
    const curto = (t) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > 120 ? s.slice(0, 117) + "…" : s || "vazio"; };
    const val = (t) => (h.campo === "situacao" ? R.rotuloSituacao(t) : curto(t));
    const cls = "insp-hist-l " + (R.ehDoTratamento(h.campo) ? "insp-hist-trat" : "insp-hist-reg");
    const quem = [el("span", { class: "insp-fraco" }, `${quando(h.em)} · ${h.autor}`), papelDe(h.papel),
      h.revisao ? el("span", { class: "insp-fraco" }, ` (edição ${h.revisao})`) : null];
    // a entrada na fila (a conclusão da inspeção) não tem "de": só a situação em que entrou
    if (h.campo === "entrada") return el("li", { class: cls }, ...quem.filter(Boolean), " ", el("b", {}, nome), ` (${R.rotuloSituacao(h.para)})`);
    if (h.campo === "peca" || h.campo === "foto") {
      const o = !h.de ? `${h.campo === "peca" ? "entrou" : "incluída"}: ${curto(h.para)}` : !h.para ? `saiu: ${curto(h.de)}` : `${curto(h.de)} → ${curto(h.para)}`;
      return el("li", { class: cls }, ...quem.filter(Boolean), " ", el("b", {}, nome), ` ${o}`);
    }
    return el("li", { class: cls }, ...quem.filter(Boolean), " ", el("b", {}, nome), `: ${val(h.de)} → ${val(h.para)}`);
  };

  const corpo = el("div", { class: "insp-tratar" },
    el("div", { class: "insp-tratar-ctx" },
      el("div", { class: "insp-tratar-tit" },
        chip(R.rotuloPrioridade(r.prioridade), r.prioridade === 1 ? "p1" : ""),
        el("b", {}, `${r.grupo ? r.grupo + " · " : ""}${r.componente}`),
        r.origem === "adicional" && (r.modo || "checklist") === "checklist" ? chip("fora do checklist") : null),
      el("p", { class: "insp-fraco" }, `Frota ${r.frota} · ${r.numero || ""} · ${br(r.data)}${r.local ? " · " + r.local : ""} · ${r.inspetor}` +
        (r.programacao_id ? ` · programação ${r.programacao_mes || ""}` : "")),
      el("p", { class: "insp-texto" }, r.descricao || "Sem descrição."),
      r.observacao ? el("p", { class: "insp-texto insp-fraco" }, `Observação técnica: ${r.observacao}`) : null,
      fotos.length ? el("div", { class: "insp-miniaturas insp-miniaturas-ficha" }, fotos.map((f, i) => {
        const img = el("img", { alt: `Foto ${i + 1}`, loading: "lazy", decoding: "async" });
        B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
        return el("button", { type: "button", class: "insp-mini" + (f.destaque ? " destaque" : ""), "aria-label": `Abrir a foto ${i + 1}`,
          onclick: () => verFotos(fotos, i, { legenda: () => `${r.grupo ? r.grupo + " › " : ""}${r.componente}` }) }, img);
      })) : null,
      pecas.length || r.precisa_peca ? el("div", { class: "insp-ficha-pecas" },
        el("div", { class: "insp-ficha-pecas-tit" }, icone("peca", 15),
          pecas.length ? `Necessita de peça · ${plural(pecas.length, "peça", "peças")}` : "Necessita de peça (ainda a definir)"),
        pecas.length ? el("ul", {}, pecas.map((pc) => el("li", {}, R.textoPeca(pc),
          pc.observacao ? el("span", { class: "insp-fraco" }, ` — ${pc.observacao}`) : null))) : null) : null,
      el("div", { class: "insp-tratar-links" },
        ir ? el("button", { type: "button", class: "insp-link", onclick: () => { fecharCaixa(); ir("i=" + r.inspecao_id); } },
          "Abrir a inspeção inteira ›") : null,
        podeComplementar && ir ? el("button", { type: "button", class: "insp-link", onclick: () => { fecharCaixa(); ir("e=" + r.inspecao_id); } },
          "Complementar a inspeção ›") : null)),
    tratamento,
    conversa_,
    el("details", { class: "insp-hist", open: hist.length > 0 && hist.length <= 6 },
      el("summary", {}, `Histórico (${hist.length})`),
      hist.length ? el("ul", {}, hist.map(linhaHist)) : el("p", { class: "insp-nota" }, "Ninguém mexeu ainda.")));

  const res = await caixa({ titulo: `${pcm ? "Tratamento" : "Acompanhamento"} · Frota ${r.frota}`, largura: "800px", corpo,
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
    acompanhar(irrId, { aoSalvar, ir });
  } else if (conversou) aoSalvar();
}

/** O nome de antes (a ficha e os testes chamam assim). */
export const tratar = acompanhar;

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
    const regs = insps.reduce((s, l) => s + R.contarDoResumo(l).registros, 0);
    const naoProg = insps.filter((l) => !l.programacao_id && l.origem !== "importada").length;
    const semRel = insps.filter((l) => l.relatorio_situacao !== "pronto").length;
    const abertas = irrs.filter((r) => R.tratamentoAberto(r.situacao));
    const parados = rasc.filter((l) => R.rascunhoParado(l)).length;
    // o mesmo nome escrito de outro jeito ("Suspensão", "suspensao ") é um só, como no relatório (R.emSistemas):
    // a barra leva o primeiro jeito que apareceu
    const conta = (lista, nome) => {
      const m = new Map();
      for (const x of lista) {
        const n = R.limparNome(nome(x)), k = buscaTexto(n);
        if (!k) continue;
        const g = m.get(k) || m.set(k, [n, 0]).get(k);
        g[1]++;
      }
      return [...m.values()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
    };
    const topo = (pares, n = 8) => {
      const mostra = pares.slice(0, n).map(([rotulo, valor]) => ({ rotulo, valor }));
      const resto = pares.slice(n).reduce((s, [, v]) => s + v, 0);
      if (resto) mostra.push({ rotulo: "Outros", valor: resto, cor: "neutro" });
      return mostra;
    };
    const porGrupo = conta(irrs, (r) => r.grupo || "Sem sistema");
    const porSit = R.SITUACOES.filter(([k]) => k !== "concluida").map(([k, nome]) => [nome, abertas.filter((r) => r.situacao === k).length]).filter(([, n]) => n);
    const porFrota = conta(abertas, (r) => r.frota);
    limpar(corpo).append(
      el("h2", { class: "insp-h2" }, "Inspeções concluídas"),
      el("div", { class: "kpis" },
        kpi("Concluídas", insps.length),
        kpi("Frotas inspecionadas", new Set(insps.map((l) => l.frota)).size),
        kpi("Não programadas", naoProg, "feitas fora da programação do mês"),
        kpi("Registros", regs, "componentes registrados"),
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
        el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Irregularidades por sistema"),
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
  let busca = "";
  let tBusca = null;
  const fBusca = el("input", { type: "search", class: "busca-frota insp-adm-busca", placeholder: "Buscar componente ou sistema", "aria-label": "Buscar no checklist",
    autocomplete: "off", spellcheck: false, oninput: () => { clearTimeout(tBusca); tBusca = setTimeout(() => { busca = fBusca.value; pintar(); }, 150); } });
  const contaRepetidos = el("span", { class: "insp-nota" });
  limpar(p).append(el("p", { class: "insp-nota" },
    "O checklist é a referência das inspeções: nada nele é obrigatório. Mudar vale para as inspeções que começarem depois — a que já começou " +
    "guarda a própria cópia. Nada se apaga: o que sai é desativado e pode voltar."),
  el("div", { class: "filtros insp-filtros" }, fBusca, contaRepetidos),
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
    const q = buscaTexto(busca);
    const nome = (t) => buscaTexto(String(t || "").trim().replace(/\s+/g, " "));
    let repetidos = 0;
    for (const m of dados.modelos) {
      const todosGrupos = dados.grupos.filter((g) => g.modelo_id === m.id);
      // os nomes repetidos no modelo (o mesmo componente em dois sistemas, ou dois sistemas com o mesmo nome): o banco
      // recusa o repetido dentro do mesmo sistema; entre sistemas, a tela mostra para quem cuida decidir
      const gruposPorNome = new Map(), compsPorNome = new Map();
      for (const g of todosGrupos) gruposPorNome.set(nome(g.nome), [...(gruposPorNome.get(nome(g.nome)) || []), g]);
      for (const c of dados.componentes.filter((c) => todosGrupos.some((g) => g.id === c.grupo_id))) {
        compsPorNome.set(nome(c.nome), [...(compsPorNome.get(nome(c.nome)) || []), c]);
      }
      const nomeGrupo = (id) => (todosGrupos.find((g) => g.id === id) || {}).nome || "";
      const outrosDoComp = (c) => (compsPorNome.get(nome(c.nome)) || []).filter((x) => x.id !== c.id);
      repetidos += [...compsPorNome.values()].filter((xs) => xs.length > 1).length + [...gruposPorNome.values()].filter((xs) => xs.length > 1).length;
      const bate = (g) => !q || nome(g.nome).includes(q) || dados.componentes.some((c) => c.grupo_id === g.id && nome(c.nome).includes(q));
      const grupos = todosGrupos;
      const sec = el("section", { class: "insp-bloco insp-adm-modelo" },
        el("h2", { class: "insp-h2" }, `Modelo ${m.nome}`, el("span", { class: "insp-fraco" }, m.tipo_veiculo ? ` · ${m.tipo_veiculo}` : " · todos os veículos")));
      grupos.forEach((g, gi) => {
        if (!bate(g)) return;
        const comps = dados.componentes.filter((c) => c.grupo_id === g.id);
        const ativos = comps.filter((c) => c.ativo).length;
        // na busca, o sistema que tem o nome procurado abre sozinho e mostra só o que bate
        const grupoBate = q && nome(g.nome).includes(q);
        const aberto = abertos.has(g.id) || (!!q && !grupoBate);
        const mostra = (c) => !q || grupoBate || nome(c.nome).includes(q);
        const gRepetido = (gruposPorNome.get(nome(g.nome)) || []).length > 1;
        const conteudo = el("div", { class: "insp-adm-comps", hidden: !aberto });
        comps.forEach((c, ci) => mostra(c) && conteudo.append(el("div", { class: "insp-adm-comp" + (c.ativo ? "" : " inativo") },
          el("span", { class: "insp-adm-nome" }, c.nome, c.ativo ? null : chip("desativado", "cancelada"),
            outrosDoComp(c).length ? chip(`repetido: também em ${[...new Set(outrosDoComp(c).map((x) => nomeGrupo(x.grupo_id)))].join(", ")}`, "hoje") : null),
          el("span", { class: "insp-adm-botoes" },
            el("button", { type: "button", class: "mini", "aria-label": `Subir ${c.nome}`, disabled: ci === 0, onclick: () => acao(() => mover(comps, ci, ci - 1, "checklist_componentes")) }, "↑"),
            el("button", { type: "button", class: "mini", "aria-label": `Descer ${c.nome}`, disabled: ci === comps.length - 1, onclick: () => acao(() => mover(comps, ci, ci + 1, "checklist_componentes")) }, "↓"),
            el("button", { type: "button", class: "mini", onclick: () => acao(async () => {
              const v = await pedirNome("Renomear o componente", c.nome, R.LIMITES.nome_componente);
              if (v && v !== c.nome) await gravar(`checklist_componentes?id=eq.${enc(c.id)}&select=id`, "PATCH", { nome: v });
            }) }, "Renomear"),
            el("button", { type: "button", class: "mini", onclick: () => acao(() => gravar(`checklist_componentes?id=eq.${enc(c.id)}&select=id`, "PATCH", { ativo: !c.ativo })) },
              c.ativo ? "Desativar" : "Reativar")))));
        conteudo.append(el("button", { type: "button", class: "discreto", onclick: () => acao(async () => {
          const v = await pedirNome(`Novo componente em ${g.nome}`, "", R.LIMITES.nome_componente);
          if (v) await gravar("checklist_componentes?select=id", "POST", { grupo_id: g.id, nome: v, ordem: (comps.length + 1) * 10 });
          abertos.add(g.id);
        }) }, "+ Componente"));
        sec.append(el("div", { class: "insp-adm-grupo" + (g.ativo ? "" : " inativo") },
          el("div", { class: "insp-adm-cab" },
            el("button", { type: "button", class: "insp-adm-abrir", "aria-expanded": String(aberto),
              onclick: () => { if (abertos.has(g.id)) abertos.delete(g.id); else abertos.add(g.id); pintar(); } },
            el("span", { "aria-hidden": "true" }, aberto ? "▾ " : "▸ "), el("b", {}, g.nome),
            el("span", { class: "insp-fraco" }, ` · ${plural(ativos, "componente ativo", "componentes ativos")}`),
            g.ativo ? null : chip("desativado", "cancelada"),
            gRepetido ? chip("nome repetido", "hoje") : null,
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
    else if (q && !corpo.querySelector(".insp-adm-grupo")) corpo.append(vazio("Nada no checklist com esse nome."));
    contaRepetidos.textContent = repetidos ? `${plural(repetidos, "nome repetido", "nomes repetidos")} no checklist (marcados abaixo).` : "";
  }

  await carregar();
}
