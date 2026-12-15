// O Relatório Técnico de Inspeção, em PDF (15/12/2026, pedido do Mateus).
//
// A versão 1 sai sozinha quando o inspetor conclui; o PCM pede a versão nova quando o tratamento mudou, e as
// anteriores ficam guardadas. Uma linha por versão em `inspecao_relatorios` (sql/09_inspecoes.sql): nasce
// "gerando", e só vira "pronto" com o arquivo inteiro no bucket. Se falhar no meio, a inspeção continua concluída
// e a mesma versão tenta de novo (o número da tentativa vai no nome do arquivo, porque o bucket não grava por cima):
// nada se perde e nada se duplica.
//
// O conteúdo vem só dos registros: o resumo são as contas e frases montadas com elas; as considerações finais são
// as observações do inspetor, o estado do tratamento e a versão. Nenhum diagnóstico, conclusão de segurança ou
// recomendação a mais. As duas contas não se misturam: componentes avaliados de um lado, irregularidades do outro.
//
// O desenho usa o jsPDF e o AutoTable (vendor/), carregados só quando um relatório é gerado. A fonte é a Helvetica
// do PDF (Latin-1): o que não cabe nela sai do texto (`pdfTxt`, como nas folhas do painel de OS).

import * as nuvem from "../nuvem.js";
import * as pessoas from "../pessoas.js";
import * as R from "./regras.js";
import * as B from "./banco.js";
import * as L from "./local.js";
import { reduzir } from "./fotos.js";

const enc = encodeURIComponent;

// ── o conteúdo (puro: o teste roda em node) ────────────────────────────────

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
/** "a, b e c" */
export const juntarE = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);
const p2 = (n) => String(n).padStart(2, "0");
export function dataBR(iso) {
  if (!iso) return "";
  const [a, m, d] = String(iso).slice(0, 10).split("-");
  return d && m && a ? `${d}/${m}/${a}` : "";
}
/** Data e hora no fuso de quem gera (o mesmo do resto do site). */
export function dataHoraBR(ts) {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return "";
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** O que muda de cor no PDF: o resultado do item e a prioridade. A cor nunca vai sozinha (sempre com o texto). */
export const NOME_PRIORIDADE = { 1: "Prioridade 1", 2: "Prioridade 2", 3: "Prioridade 3" };

/** As irregularidades na ordem do relatório: a prioridade (P1 primeiro), depois as do checklist na ordem dele e as
 *  de fora no fim, na ordem em que foram registradas. O número de cada uma não muda de uma versão para outra (o que
 *  o inspetor registrou não muda depois da conclusão). */
export function ordenarIrregularidades(insp) {
  const pos = new Map(R.ordenarItens(insp.itens || []).map((x, i) => [x.componente_id, i]));
  return (insp.irregularidades || []).slice().sort((a, b) =>
    (R.prioridadeValida(a.prioridade) || 9) - (R.prioridadeValida(b.prioridade) || 9) ||
    Number(a.origem === "adicional") - Number(b.origem === "adicional") ||
    (pos.has(a.componente_id) ? pos.get(a.componente_id) : 1e9) - (pos.has(b.componente_id) ? pos.get(b.componente_id) : 1e9) ||
    String(a.criada_em || "").localeCompare(String(b.criada_em || "")) || String(a.id).localeCompare(String(b.id)));
}

const porCriacao = (l) => l.slice().sort((a, b) =>
  String(a.criada_em || "").localeCompare(String(b.criada_em || "")) || String(a.id).localeCompare(String(b.id)));

/** Tudo o que vai no relatório, já em texto e em ordem. `geradoEm`: o momento da geração (ISO). */
export function conteudoDoRelatorio(insp, { versao = 1, geradoEm = new Date().toISOString() } = {}) {
  const itens = R.ordenarItens(insp.itens || []);
  const fotosTodas = insp.fotos || [];
  const c = R.contar({ itens, irregularidades: insp.irregularidades || [], fotos: fotosTodas });
  const irregs = ordenarIrregularidades(insp).map((r, i) => ({ ...r, n: i + 1, prioridade: R.prioridadeValida(r.prioridade) }));

  // as fotos, numeradas: as das irregularidades (na ordem delas), depois as dos itens (na ordem do checklist)
  const fotos = [];
  const numFotosDaIrr = new Map(), numFotosDoItem = new Map();
  for (const r of irregs) {
    for (const f of porCriacao(fotosTodas.filter((f) => f.irregularidade_id === r.id))) {
      const n = fotos.length + 1;
      fotos.push({ n, foto: f, legenda: `Foto ${n} · Irregularidade ${r.n} · ${r.grupo ? r.grupo + " · " : ""}${r.componente}` +
        (r.prioridade ? ` (P${r.prioridade})` : "") });
      numFotosDaIrr.set(r.id, [...(numFotosDaIrr.get(r.id) || []), n]);
    }
  }
  for (const x of itens) {
    for (const f of porCriacao(fotosTodas.filter((f) => !f.irregularidade_id && f.componente_id === x.componente_id))) {
      const n = fotos.length + 1;
      fotos.push({ n, foto: f, legenda: `Foto ${n} · ${x.grupo} · ${x.componente} (${R.RESULTADOS[x.resultado] || "—"})` });
      numFotosDoItem.set(x.componente_id, [...(numFotosDoItem.get(x.componente_id) || []), n]);
    }
  }
  const nomeFotos = (ns) => (ns.length === 1 ? `Foto ${ns[0]}` : `Fotos ${juntarE(ns.map(String))}`);

  // o checklist, grupo a grupo, com tudo (os OK também)
  const irrsDoItem = new Map();
  for (const r of irregs) if (r.componente_id) irrsDoItem.set(r.componente_id, [...(irrsDoItem.get(r.componente_id) || []), r]);
  const grupos = R.emGrupos(itens).map((g) => ({
    grupo: g.grupo,
    resumo: `${g.respondidos} de ${g.total} respondidos` + (g.irregulares ? ` · ${plural(g.irregulares, "com irregularidade", "com irregularidade")}` : ""),
    itens: g.itens.map((x) => {
      const rs = irrsDoItem.get(x.componente_id) || [];
      const pMin = rs.reduce((m, r) => (r.prioridade && r.prioridade < m ? r.prioridade : m), 9);
      let rotulo = R.RESULTADOS[x.resultado] || "—";
      if (x.resultado === "irregular" && rs.length) {
        const ps = [...new Set(rs.map((r) => (r.prioridade ? "P" + r.prioridade : "")).filter(Boolean))];
        rotulo = (rs.length > 1 ? plural(rs.length, "irregularidade", "irregularidades") : "Irregularidade") + (ps.length ? ` · ${ps.join(", ")}` : "");
      }
      const notas = [];
      if (x.resultado === "na" && x.justificativa) notas.push(`Justificativa: ${x.justificativa}`);
      if (x.observacao) notas.push(x.observacao);
      if (rs.length) notas.push(`Ver irregularidade ${juntarE(rs.map((r) => String(r.n)))}.`);
      const nf = numFotosDoItem.get(x.componente_id);
      if (nf) notas.push(`${nomeFotos(nf)} no registro fotográfico.`);
      return { componente: x.componente, obrigatorio: x.obrigatorio !== false, resultado: x.resultado, rotulo,
        prioridade: pMin < 9 ? pMin : null, nota: notas.join(" ") };
    }),
  }));

  // o tratamento, como estava na hora da geração
  const porSituacao = Object.fromEntries(R.SITUACOES.map(([k]) => [k, 0]));
  let naParada = 0, comOS = 0, tratadaAte = "";
  for (const r of irregs) {
    porSituacao[r.situacao in porSituacao ? r.situacao : "aguardando_analise"]++;
    if (r.proxima_parada) naParada++;
    if (r.os_protheus) comOS++;
    if (r.tratada_em && r.tratada_em > tratadaAte) tratadaAte = r.tratada_em;
  }
  const concluidas = porSituacao.concluida;
  // "1 em tratativa", "2 concluídas" (só a Concluída muda no plural; as outras são locuções: "2 aguardando análise")
  const textoSituacao = ([k, nome]) => `${porSituacao[k]} ${k === "concluida" && porSituacao[k] > 1 ? "concluídas" : nome.toLowerCase()}`;
  const listaSituacoes = R.SITUACOES.filter(([k]) => porSituacao[k]).map(textoSituacao);
  const listaAbertas = R.SITUACOES.filter(([k]) => k !== "concluida" && porSituacao[k]).map(textoSituacao);

  const k = {
    numero: insp.numero || "", versao, frota: insp.frota || "", tipo: insp.tipo_veiculo || "", data: dataBR(insp.data),
    inspetor: insp.inspetor || "", local: insp.local || "", concluidaEm: insp.concluida_em ? dataHoraBR(insp.concluida_em) : "",
    geradoEm: dataHoraBR(geradoEm), contas: c, grupos, fotos, naParada, comOS, porSituacao, concluidas,
    obsGerais: insp.obs_gerais || "",
  };

  k.irregularidades = irregs.map((r) => {
    const tratamento = [];
    tratamento.push(["Situação", R.rotuloSituacao(r.situacao || "aguardando_analise")]);
    if (r.analise) tratamento.push(["Análise", r.analise]);
    if (r.encaminhamento) tratamento.push(["Encaminhamento", r.encaminhamento]);
    if (r.responsavel) tratamento.push(["Responsável", r.responsavel]);
    if (r.fornecedor) tratamento.push(["Fornecedor", r.fornecedor]);
    if (r.os_protheus) tratamento.push(["OS no Protheus", r.os_protheus]);
    if (r.proxima_parada) tratamento.push(["Próxima parada", "sim, vai na próxima parada da frota"]);
    if (r.tratada_por && r.tratada_em) tratamento.push(["Atualizado por", `${r.tratada_por} em ${dataHoraBR(r.tratada_em)}`]);
    return { n: r.n, id: r.id, origem: r.origem, grupo: r.grupo || "", componente: r.componente || "", descricao: r.descricao || "",
      observacao: r.observacao || "", prioridade: r.prioridade, tratamento, fotos: numFotosDaIrr.get(r.id) || [] };
  });

  // o resumo executivo: só contas, em frases
  const frases = [];
  frases.push(`A frota ${k.frota}${k.tipo ? ` (${k.tipo})` : ""} foi inspecionada em ${k.data}${k.local ? `, em ${k.local}` : ""}, por ${k.inspetor}.`);
  let f = `Do checklist de ${plural(c.total, "componente", "componentes")}, ` +
    `${c.avaliados === 1 ? "1 foi avaliado" : `${c.avaliados} foram avaliados`}: ${c.ok} OK e ${c.irregulares} com irregularidade.`;
  const resto = [];
  if (c.na) resto.push(c.na === 1 ? "1 não se aplica" : `${c.na} não se aplicam`);
  if (c.naoInspecionados) {
    const opc = itens.every((x) => x.resultado !== "pendente" || x.obrigatorio === false);
    resto.push((c.naoInspecionados === 1 ? "1 não foi inspecionado" : `${c.naoInspecionados} não foram inspecionados`) + (opc ? (c.naoInspecionados === 1 ? " (opcional)" : " (opcionais)") : ""));
  }
  if (resto.length) f += ` ${juntarE(resto).replace(/^./, (x) => x.toUpperCase())}.`;
  frases.push(f);
  if (!c.irregularidades) frases.push("Nenhuma irregularidade foi registrada.");
  else {
    const onde = c.irrAdicionais === 0 ? (c.irregularidades === 1 ? "do checklist" : "todas do checklist")
      : c.irrChecklist === 0 ? (c.irregularidades === 1 ? "fora do checklist" : "todas fora do checklist")
        : `${c.irrChecklist} do checklist e ${c.irrAdicionais} fora dele`;
    const ps = [[c.p1, "P1"], [c.p2, "P2"], [c.p3, "P3"], [c.semPrioridade, "sem prioridade"]].filter(([n]) => n).map(([n, p]) => `${n} ${p}`);
    frases.push(`${c.irregularidades === 1 ? "Foi registrada 1 irregularidade" : `Foram registradas ${c.irregularidades} irregularidades`} (${onde}): ${juntarE(ps)}.`);
  }
  frases.push(c.fotos ? (c.fotos === 1 ? "Foi registrada 1 foto." : `Foram registradas ${c.fotos} fotos.`) : "Nenhuma foto foi registrada.");
  if (c.irregularidades === 1 && (versao > 1 || tratadaAte)) {
    frases.push(concluidas ? "No tratamento do PCM, a irregularidade está concluída."
      : `No tratamento do PCM, a irregularidade está em aberto (${R.rotuloSituacao(irregs[0].situacao || "aguardando_analise").toLowerCase()}).`);
  } else if (c.irregularidades > 1 && (versao > 1 || tratadaAte)) {
    frases.push(`No tratamento do PCM, ${concluidas} de ${c.irregularidades} irregularidades ${concluidas === 1 ? "está concluída" : "estão concluídas"}` +
      (listaAbertas.length ? `; em aberto: ${juntarE(listaAbertas)}.` : "."));
  }
  k.frases = frases;
  k.p1 = k.irregularidades.filter((r) => r.prioridade === 1);

  // as considerações finais: o que foi registrado, sem nada a mais
  const cons = [];
  cons.push(k.obsGerais ? ["Observações gerais do inspetor", k.obsGerais] : ["Observações gerais do inspetor", "O inspetor não registrou observações gerais."]);
  if (c.naoInspecionados) {
    cons.push(["Componentes não inspecionados", juntarE(itens.filter((x) => x.resultado === "pendente").map((x) => `${x.componente} (${x.grupo})`)) + "."]);
  }
  if (c.irregularidades) {
    let t = `Na geração deste relatório (${k.geradoEm}), ${c.irregularidades === 1 ? "a irregularidade estava" : `as ${c.irregularidades} irregularidades estavam`} assim no tratamento do PCM: ${juntarE(listaSituacoes)}.`;
    if (naParada) t += ` ${naParada === 1 ? "1 está marcada" : `${naParada} estão marcadas`} para a próxima parada da frota.`;
    if (comOS) t += ` ${comOS === 1 ? "1 tem" : `${comOS} têm`} o número da OS do Protheus informado.`;
    cons.push(["Tratamento", t]);
  }
  cons.push(["Versão", versao === 1
    ? `Versão 1 do relatório${k.concluidaEm ? `, da inspeção concluída em ${k.concluidaEm}` : ""}.`
    : `Versão ${versao} do relatório: inclui o tratamento do PCM registrado até ${tratadaAte ? dataHoraBR(tratadaAte) : k.geradoEm}. ` +
      (versao === 2 ? "A versão 1 continua guardada no Gestão MKT." : `As versões 1 a ${versao - 1} continuam guardadas no Gestão MKT.`)]);
  cons.push(["", "Este relatório reproduz os registros da inspeção (checklist, irregularidades e fotos) e do tratamento do PCM, sem acrescentar diagnóstico."]);
  k.consideracoes = cons;

  // os números da hora, que ficam na linha da versão (a ficha compara uma versão com a outra)
  k.resumoJSON = {
    componentes: { total: c.total, avaliados: c.avaliados, ok: c.ok, irregulares: c.irregulares, na: c.na, nao_inspecionados: c.naoInspecionados },
    irregularidades: { total: c.irregularidades, checklist: c.irrChecklist, adicionais: c.irrAdicionais, p1: c.p1, p2: c.p2, p3: c.p3,
      sem_prioridade: c.semPrioridade, concluidas, proxima_parada: naParada, por_situacao: porSituacao },
    fotos: c.fotos, tratamento_ate: tratadaAte || null,
  };
  return k;
}

// ── as versões ─────────────────────────────────────────────────────────────

/** "Gerando" há mais de 3 minutos: quem gerava parou (fechou a aba, perdeu o sinal). Outro pode retomar. */
export function gerandoParado(linha, agora = Date.now(), ms = 3 * 60e3) {
  if (!linha || linha.situacao !== "gerando") return false;
  const em = Date.parse(linha.gerado_em || "");
  return !Number.isFinite(em) || agora - em > ms;
}

/** A última versão pronta e se o tratamento mudou depois dela (o PCM pode pedir a versão nova). */
export function versaoNovaCabe(insp) {
  const rels = insp.relatorios || [];
  const ultima = rels[rels.length - 1];
  if (!ultima || ultima.situacao !== "pronto") return { cabe: false, ultima: ultima || null, mudaram: 0 };
  const desde = Date.parse(ultima.gerado_em || "");
  const mudaram = (insp.irregularidades || []).filter((r) => r.tratada_em && Date.parse(r.tratada_em) > desde).length;
  return { cabe: mudaram > 0, ultima, mudaram };
}

// ── o desenho ──────────────────────────────────────────────────────────────

const URL_JSPDF = new URL("../../vendor/jspdf.umd.min.js", import.meta.url).href;
const URL_AUTOTABLE = new URL("../../vendor/jspdf.plugin.autotable.min.js", import.meta.url).href;

/** O jsPDF escreve com a fonte do próprio PDF (Latin-1): o que não cabe nela sai. */
export const pdfTxt = (x) => String(x ?? "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—−]/g, "-")
  .replace(/…/g, "...").replace(/[•·]/g, "·").replace(/\r/g, "").replace(/[^\n\x20-\x7e\xa0-\xff]/g, "");

const PAG = { W: 210, H: 297, ESQ: 16, DIR: 16, TOPO: 24, BAIXO: 18 };
const LARG = PAG.W - PAG.ESQ - PAG.DIR;
// a identidade da Makro (css/mkt.css, 12/11/2026): o azul-marinho é a estrutura; o vermelho, só a prioridade 1
const COR = {
  navy: [19, 22, 78], navyFraco: [169, 181, 211], tinta: [49, 58, 70], fraco: [95, 107, 119], muito: [122, 133, 145],
  regra: [211, 217, 225], fundo: [244, 245, 249], branco: [255, 255, 255],
  ok: [12, 163, 12], na: [137, 135, 129], pendente: [170, 178, 188],
  p1: [228, 0, 42], p2: [201, 133, 0], p3: [42, 120, 214],
};
const corDaPrioridade = (p) => (p === 1 ? COR.p1 : p === 2 ? COR.p2 : p === 3 ? COR.p3 : COR.muito);
const corDoResultado = (x) => (x.resultado === "ok" ? COR.ok : x.resultado === "irregular" ? corDaPrioridade(x.prioridade || 2)
  : x.resultado === "na" ? COR.na : COR.pendente);
const PT = 0.3528;   // mm por ponto

let lib = null;
function carregarScript(src) {
  return new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = () => erro(new Error("Não deu para carregar o gerador de PDF (sem sinal?)."));
    document.head.append(s);
  });
}
/** O jsPDF com o AutoTable (o painel de OS pode já ter carregado). */
export function bibliotecaPDF() {
  const pronto = () => globalThis.jspdf && globalThis.jspdf.jsPDF && globalThis.jspdf.jsPDF.API && globalThis.jspdf.jsPDF.API.autoTable;
  if (pronto()) return Promise.resolve(globalThis.jspdf.jsPDF);
  return lib || (lib = (async () => {
    if (!(globalThis.jspdf && globalThis.jspdf.jsPDF)) await carregarScript(URL_JSPDF);
    if (!pronto()) await carregarScript(URL_AUTOTABLE);
    if (!pronto()) throw new Error("O gerador de PDF não carregou inteiro.");
    return globalThis.jspdf.jsPDF;
  })().catch((e) => { lib = null; throw e; }));
}

let logoP = null;
/** O logo da Makro como PNG (o PDF não lê SVG). Sem ele, a capa leva o nome escrito. */
function logoMakro() {
  return logoP || (logoP = (async () => {
    const img = new Image();
    img.src = new URL("../../img/makro.svg", import.meta.url).href;
    await img.decode();
    const c = document.createElement("canvas");
    // 640 px: o logo sai com 46 mm na capa (uns 350 dpi). Maior que isso só engordava o PDF.
    c.width = 640; c.height = Math.round((640 * 215) / 948);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return { dados: c.toDataURL("image/png"), w: c.width, h: c.height };
  })().catch(() => null));
}

/** As fotos, reduzidas para o PDF (1100 px no lado maior bastam para 300 dpi na folha). Uma foto que não baixa
 *  para a geração: o relatório não sai com foto faltando (tenta de novo depois). */
async function prepararFotos(fotos, aoAndar) {
  const imgs = new Map();
  let i = 0;
  for (const { n, foto } of fotos) {
    aoAndar(`Preparando as fotos (${++i} de ${fotos.length})…`);
    const b = await B.blobDaFoto(foto).catch(() => null);
    if (!b) throw new Error(`Não deu para baixar a foto ${n} agora. O relatório tenta de novo depois.`);
    const blob = /^image\//.test(b.type || "") ? b : new Blob([b], { type: "image/jpeg" });
    const r = await reduzir(blob, { lado: 1100, qualidade: 0.72 });
    imgs.set(foto.id, { dados: new Uint8Array(await r.blob.arrayBuffer()), w: r.largura, h: r.altura, alias: "foto-" + foto.id });
  }
  return imgs;
}

/** O PDF inteiro. Devolve o documento do jsPDF (quem chama tira o Blob). */
export function desenhar(jsPDF, k, imagens = new Map(), logo = null) {
  // o rascunho da tabela (abaixo) mede com o mesmo entrelinha: a altura das linhas depende dele
  const novoDoc = (o = {}) => { const d = new jsPDF({ unit: "mm", format: "a4", ...o }); d.setLineHeightFactor(1.3); return d; };
  const doc = novoDoc({ compress: true });
  doc.setProperties({ title: pdfTxt(`Relatório Técnico de Inspeção ${k.numero} - versão ${k.versao}`), subject: pdfTxt(`Frota ${k.frota}`),
    creator: "Gestão MKT", author: "Gestão MKT" });
  const cur = { y: PAG.TOPO };
  const fimDaArea = () => PAG.H - PAG.BAIXO;
  const novaPagina = () => { doc.addPage(); cur.y = PAG.TOPO; };
  const garantir = (h) => { if (cur.y + h > fimDaArea()) { novaPagina(); return true; } return false; };

  const fonte = (pt, negrito = false, cor = COR.tinta) => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(pt);
    doc.setTextColor(...cor);
  };
  const linhas = (txt, larg, pt, negrito = false) => { fonte(pt, negrito); return doc.splitTextToSize(pdfTxt(txt), larg); };
  const alt = (pt, entre = 1.3) => pt * PT * entre;
  /** Texto corrido, quebrando de página quando precisa. */
  const paragrafo = (txt, { x = PAG.ESQ, larg = LARG, pt = 10, negrito = false, cor = COR.tinta, depois = 2 } = {}) => {
    const ls = linhas(txt, larg, pt, negrito), lh = alt(pt);
    for (const l of ls) {
      garantir(lh);
      fonte(pt, negrito, cor);
      doc.text(l, x, cur.y, { baseline: "top" });
      cur.y += lh;
    }
    cur.y += depois;
  };
  const ponto = (x, y, cor) => { doc.setFillColor(...cor); doc.circle(x, y, 1.25, "F"); };
  const secao = (n, titulo) => {
    garantir(24);
    doc.setFillColor(...COR.navy);
    doc.rect(PAG.ESQ, cur.y + 0.6, 1.3, 6.2, "F");
    fonte(14, true, COR.navy);
    doc.text(pdfTxt(`${n}. ${titulo}`), PAG.ESQ + 4, cur.y, { baseline: "top" });
    cur.y += 11;
  };
  const subtitulo = (t) => {
    garantir(16);
    fonte(9.5, true, COR.fraco);
    doc.text(pdfTxt(t), PAG.ESQ, cur.y, { baseline: "top" });
    cur.y += 5.5;
  };
  const quadros = (lista) => {
    // números em quadros cinza, numa linha: [rótulo, valor, cor do ponto]
    const gap = 3, w = (LARG - gap * (lista.length - 1)) / lista.length, h = 19;
    garantir(h + 4);
    lista.forEach(([rot, val, cor], i) => {
      const x = PAG.ESQ + i * (w + gap);
      doc.setFillColor(...COR.fundo);
      doc.roundedRect(x, cur.y, w, h, 1.6, 1.6, "F");
      const ls = linhas(rot, w - 6 - (cor ? 3.2 : 0), 7.5);
      fonte(7.5, false, COR.fraco);
      ls.slice(0, 2).forEach((l, j) => doc.text(l, x + 3 + (cor ? 3.2 : 0), cur.y + 2.6 + j * alt(7.5), { baseline: "top" }));
      if (cor) ponto(x + 4.3, cur.y + 4.1, cor);
      fonte(15, true, COR.tinta);
      doc.text(String(val), x + 3, cur.y + h - 3, { baseline: "bottom" });
    });
    cur.y += h + 5;
  };
  const imagem = (foto, x, y, w, h) => {
    const im = imagens.get(foto.id);
    if (!im) return;
    const esc = Math.min(w / im.w, h / im.h), iw = im.w * esc, ih = im.h * esc;
    doc.setFillColor(...COR.fundo);
    doc.rect(x, y, w, h, "F");
    doc.addImage(im.dados, "JPEG", x + (w - iw) / 2, y + (h - ih) / 2, iw, ih, im.alias, "NONE");
  };

  // ── a capa ──
  if (logo) doc.addImage(logo.dados, "PNG", PAG.ESQ, 18, 46, (46 * logo.h) / logo.w, "logo-makro", "FAST");
  else { fonte(20, true, COR.navy); doc.text("MAKRO", PAG.ESQ, 18, { baseline: "top" }); }
  fonte(9, false, COR.fraco);
  doc.text("Gestão MKT · PCM", PAG.W - PAG.DIR, 21, { baseline: "top", align: "right" });
  doc.setFillColor(...COR.navy);
  doc.rect(0, 56, PAG.W, 66, "F");
  fonte(25, true, COR.branco);
  doc.text("Relatório Técnico de Inspeção", PAG.ESQ, 70, { baseline: "top" });
  fonte(17, false, COR.branco);
  doc.text(pdfTxt(k.numero || "Sem número"), PAG.ESQ, 86, { baseline: "top" });
  fonte(11, false, COR.navyFraco);
  doc.text(pdfTxt(`Versão ${k.versao}`), PAG.ESQ, 95.5, { baseline: "top" });
  fonte(14, true, COR.branco);
  doc.text(pdfTxt(`Frota ${k.frota}`), PAG.ESQ, 106, { baseline: "top" });
  const dados = [
    ["Frota", k.frota], ["Tipo de veículo", k.tipo || "Não informado"],
    ["Data da inspeção", k.data], ["Local", k.local || "Não informado"],
    ["Inspetor", k.inspetor], ["Inspeção concluída em", k.concluidaEm || "—"],
    ["Relatório gerado em", k.geradoEm], ["Versão", k.versao > 1 ? `${k.versao} (as anteriores continuam guardadas)` : "1"],
  ];
  let yd = 136;
  const colW = (LARG - 8) / 2;
  for (let i = 0; i < dados.length; i += 2) {
    let hLinha = 0;
    for (let j = 0; j < 2; j++) {
      const [rot, val] = dados[i + j];
      const x = PAG.ESQ + j * (colW + 8);
      fonte(8, false, COR.muito);
      doc.text(pdfTxt(rot), x, yd, { baseline: "top" });
      const ls = linhas(val, colW, 11.5, true).slice(0, 2);
      fonte(11.5, true, COR.tinta);
      ls.forEach((l, n) => doc.text(l, x, yd + 4.4 + n * alt(11.5), { baseline: "top" }));
      hLinha = Math.max(hLinha, 4.4 + ls.length * alt(11.5));
    }
    yd += hLinha + 4.5;
    doc.setDrawColor(...COR.regra);
    doc.setLineWidth(0.2);
    doc.line(PAG.ESQ, yd - 2.2, PAG.W - PAG.DIR, yd - 2.2);
  }
  const c = k.contas;
  cur.y = Math.max(yd + 8, 222);
  fonte(9.5, true, COR.fraco);
  doc.text("Em números", PAG.ESQ, cur.y, { baseline: "top" });
  cur.y += 6;
  quadros([["Componentes avaliados", `${c.avaliados} de ${c.total}`], ["Irregularidades registradas", c.irregularidades],
    ["Prioridade 1", c.p1, c.p1 ? COR.p1 : null], ["Fotos", c.fotos]]);
  fonte(8, false, COR.muito);
  doc.text("Documento gerado pelo Gestão MKT a partir dos registros da inspeção.", PAG.ESQ, PAG.H - 16, { baseline: "top" });

  // ── 1. o resumo executivo ──
  novaPagina();
  secao(1, "Resumo executivo");
  for (const f of k.frases) paragrafo(f, { pt: 10.5, depois: 1.6 });
  cur.y += 3;
  subtitulo("Componentes do checklist");
  // a barra dos resultados (uma por componente, na proporção), com a legenda embaixo
  const partes = [["OK", c.ok, COR.ok], ["Com irregularidade", c.irregulares, COR.p2], ["Não se aplica", c.na, COR.na],
    ["Não inspecionados", c.naoInspecionados, COR.pendente]];
  garantir(24);
  if (c.total) {
    let x = PAG.ESQ;
    const vis = partes.filter(([, n]) => n);
    const gap = 0.8, util = LARG - gap * (vis.length - 1);
    vis.forEach(([, n, cor], i) => {
      const w = (util * n) / c.total;
      doc.setFillColor(...cor);
      doc.rect(x, cur.y, w, 5, "F");
      x += w + (i < vis.length - 1 ? gap : 0);
    });
  }
  cur.y += 8;
  let xl = PAG.ESQ;
  for (const [rot, n, cor] of partes) {
    const t = pdfTxt(`${rot}: ${n}`);
    fonte(8.5, false, COR.tinta);
    ponto(xl + 1.3, cur.y + 1.6, cor);
    doc.text(t, xl + 3.6, cur.y, { baseline: "top" });
    xl += 3.6 + doc.getTextWidth(t) + 7;
  }
  cur.y += 8;
  quadros([["No checklist", c.total], ["Avaliados", c.avaliados], ["OK", c.ok, COR.ok],
    ["Com irregularidade", c.irregulares, COR.p2], ["Não se aplica", c.na, COR.na], ["Não inspecionados", c.naoInspecionados]]);
  subtitulo("Irregularidades registradas");
  quadros([["Total", c.irregularidades], ["Prioridade 1", c.p1, COR.p1], ["Prioridade 2", c.p2, COR.p2], ["Prioridade 3", c.p3, COR.p3],
    ["Do checklist", c.irrChecklist], ["Fora do checklist", c.irrAdicionais]]);
  if (k.p1.length) {
    subtitulo("As de prioridade 1");
    for (const r of k.p1) {
      const t = `Irregularidade ${r.n} · ${r.grupo ? r.grupo + " · " : ""}${r.componente}: ${r.descricao || "sem descrição"}`;
      garantir(alt(10) + 1);
      ponto(PAG.ESQ + 1.3, cur.y + 1.8, COR.p1);
      paragrafo(t, { x: PAG.ESQ + 4, larg: LARG - 4, pt: 10, depois: 1.4 });
    }
  }

  // ── 2. o checklist completo ──
  novaPagina();
  secao(2, "Checklist completo");
  paragrafo("Todos os componentes do checklist, com o resultado de cada um — inclusive os que estavam OK.", { pt: 9.5, cor: COR.fraco, depois: 3 });
  const corpo = [];
  for (const g of k.grupos) {
    corpo.push({ comp: { content: pdfTxt(`${g.grupo}  ·  ${g.resumo}`), colSpan: 3 }, _grupo: true });
    for (const x of g.itens) {
      corpo.push({ comp: pdfTxt(x.componente + (x.obrigatorio ? "" : " (opcional)")), res: pdfTxt(x.rotulo), obs: pdfTxt(x.nota), _x: x });
    }
  }
  const tabela = (d, o) => (typeof d.autoTable === "function" ? d.autoTable(o) : globalThis.jspdf_autotable.autoTable(d, o));
  const opcoes = {
    margin: { left: PAG.ESQ, right: PAG.DIR, top: PAG.TOPO, bottom: PAG.BAIXO },
    columns: [{ header: "Componente", dataKey: "comp" }, { header: "Resultado", dataKey: "res" }, { header: "Observação", dataKey: "obs" }],
    body: corpo, theme: "plain", showHead: "everyPage", rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 9, textColor: COR.tinta, cellPadding: { top: 1.9, bottom: 1.9, left: 2, right: 2 },
      lineColor: COR.regra, lineWidth: { bottom: 0.2 }, valign: "top", overflow: "linebreak" },
    headStyles: { fontStyle: "bold", textColor: COR.fraco, fontSize: 8.5, lineColor: COR.navy, lineWidth: { bottom: 0.5 } },
    columnStyles: { comp: { cellWidth: 62 }, res: { cellWidth: 44 }, obs: { cellWidth: "auto", textColor: COR.fraco } },
    didParseCell(d) {
      if (d.section !== "body") return;
      const raw = d.row.raw || {};
      if (raw._grupo) {
        d.cell.styles.fillColor = COR.fundo;
        d.cell.styles.fontStyle = "bold";
        d.cell.styles.textColor = COR.navy;
        d.cell.styles.cellPadding = { top: 2.4, bottom: 2.2, left: 2, right: 2 };
      } else if (d.column.dataKey === "res") {
        d.cell.styles.cellPadding = { top: 1.9, bottom: 1.9, left: 6, right: 2 };
        if (raw._x && raw._x.resultado === "pendente") d.cell.styles.textColor = COR.muito;
      }
    },
    didDrawCell(d) {
      if (d.section !== "body" || d.column.dataKey !== "res") return;
      const x = (d.row.raw || {})._x;
      if (!x) return;
      ponto(d.cell.x + 3, d.cell.y + 1.9 + 1.55, corDoResultado(x));
    },
  };
  // O título do grupo não fica sozinho no pé da página, longe dos itens dele: um rascunho da tabela (num documento
  // à parte) diz em que página cai cada linha; o grupo cujo título cairia numa página e o primeiro item na outra
  // começa na página seguinte. O que já foi desenhado não muda; o resto da tabela é medido de novo.
  const ondeCortar = (linhas, startY) => {
    const pag = [];
    tabela(novoDoc(), { ...opcoes, body: linhas, startY,
      didDrawCell: (d) => { if (d.section === "body") pag[d.row.index] = d.pageNumber; } });
    return linhas.findIndex((r, i) => r._grupo && i + 1 < linhas.length && pag[i] !== pag[i + 1]);
  };
  let resto = corpo, noAlto = false;
  while (resto.length) {
    const i = ondeCortar(resto, cur.y);
    // nem o primeiro grupo cabe aqui: no alto da página seguinte ele cabe (lá não se corta de novo, para não rodar sem fim)
    if (i === 0 && !noAlto) { novaPagina(); noAlto = true; continue; }
    const parte = i > 0 ? resto.slice(0, i) : resto;
    tabela(doc, { ...opcoes, body: parte, startY: cur.y });
    resto = i > 0 ? resto.slice(i) : [];
    if (resto.length) { novaPagina(); noAlto = true; } else cur.y = doc.lastAutoTable.finalY + 8;
  }

  // ── 3. as irregularidades ──
  if (cur.y > PAG.H - 70) novaPagina();
  secao(3, "Irregularidades");
  if (!k.irregularidades.length) paragrafo("Nenhuma irregularidade foi registrada nesta inspeção.", { pt: 10.5 });
  for (const r of k.irregularidades) {
    const titulo = `Irregularidade ${r.n}  ·  ${r.grupo ? r.grupo + " · " : ""}${r.componente}`;
    const tl = linhas(titulo, LARG - 46, 10.5, true);
    const hCab = 4 + tl.length * alt(10.5) + 3.5;
    garantir(hCab + 18);
    doc.setFillColor(...COR.fundo);
    doc.rect(PAG.ESQ, cur.y, LARG, hCab, "F");
    doc.setFillColor(...corDaPrioridade(r.prioridade));
    doc.rect(PAG.ESQ, cur.y, 1.6, hCab, "F");
    fonte(10.5, true, COR.tinta);
    tl.forEach((l, i) => doc.text(l, PAG.ESQ + 5, cur.y + 3.2 + i * alt(10.5), { baseline: "top" }));
    const pr = r.prioridade ? NOME_PRIORIDADE[r.prioridade] : "Sem prioridade";
    fonte(9, true, COR.tinta);
    const wpr = doc.getTextWidth(pdfTxt(pr));
    doc.text(pdfTxt(pr), PAG.W - PAG.DIR - 3, cur.y + 3.4, { baseline: "top", align: "right" });
    ponto(PAG.W - PAG.DIR - 3 - wpr - 2.6, cur.y + 5.1, corDaPrioridade(r.prioridade));
    fonte(8, false, COR.fraco);
    doc.text(r.origem === "adicional" ? "fora do checklist" : "do checklist", PAG.W - PAG.DIR - 3, cur.y + 8.2, { baseline: "top", align: "right" });
    cur.y += hCab + 3;
    const campo = (rot, val) => {
      garantir(alt(8) + alt(9.5) + 1);
      fonte(8, true, COR.muito);
      doc.text(pdfTxt(rot), PAG.ESQ + 5, cur.y, { baseline: "top" });
      cur.y += alt(8) + 0.4;
      paragrafo(val, { x: PAG.ESQ + 5, larg: LARG - 8, pt: 9.5, depois: 2 });
    };
    campo("Descrição", r.descricao || "Sem descrição.");
    if (r.observacao) campo("Observação técnica", r.observacao);
    campo("Tratamento no PCM", r.tratamento.map(([a, b]) => `${a}: ${b}`).join("\n"));
    if (r.fotos.length) {
      const fotosDaIrr = r.fotos.map((n) => k.fotos[n - 1]).filter(Boolean);
      const mostrar = fotosDaIrr.slice(0, 4), w = 40, h = 30, gap = 3.5;
      garantir(h + 9);
      mostrar.forEach((fx, i) => {
        const x = PAG.ESQ + 5 + i * (w + gap);
        imagem(fx.foto, x, cur.y, w, h);
        fonte(7.5, false, COR.fraco);
        doc.text(`Foto ${fx.n}`, x, cur.y + h + 1.2, { baseline: "top" });
      });
      if (fotosDaIrr.length > mostrar.length) {
        fonte(8, false, COR.fraco);
        doc.text(pdfTxt(`e mais ${fotosDaIrr.length - mostrar.length} no registro fotográfico`), PAG.ESQ + 5 + mostrar.length * (w + gap), cur.y + h / 2, { baseline: "middle" });
      }
      cur.y += h + 6;
    }
    doc.setDrawColor(...COR.regra);
    doc.setLineWidth(0.2);
    doc.line(PAG.ESQ, cur.y, PAG.W - PAG.DIR, cur.y);
    cur.y += 6;
  }

  // ── 4. o registro fotográfico ──
  if (cur.y > PAG.H - 100) novaPagina();
  secao(4, "Registro fotográfico");
  if (!k.fotos.length) paragrafo("Nenhuma foto foi registrada nesta inspeção.", { pt: 10.5 });
  else paragrafo("As fotos na ordem das irregularidades e, depois, as dos componentes do checklist. A legenda diz de onde é cada uma.",
    { pt: 9.5, cor: COR.fraco, depois: 3 });
  const gapF = 6, wF = (LARG - gapF) / 2, hF = 64;
  for (let i = 0; i < k.fotos.length; i += 2) {
    const par = k.fotos.slice(i, i + 2);
    const legs = par.map((fx) => linhas(fx.legenda, wF, 8).slice(0, 3));
    const hLeg = Math.max(...legs.map((l) => l.length)) * alt(8);
    garantir(hF + 2 + hLeg + 5);
    par.forEach((fx, j) => {
      const x = PAG.ESQ + j * (wF + gapF);
      imagem(fx.foto, x, cur.y, wF, hF);
      fonte(8, false, COR.fraco);
      legs[j].forEach((l, n) => doc.text(l, x, cur.y + hF + 1.8 + n * alt(8), { baseline: "top" }));
    });
    cur.y += hF + 2 + hLeg + 6;
  }

  // ── 5. as considerações finais ──
  if (cur.y > PAG.H - 70) novaPagina();
  else cur.y += 2;
  secao(5, "Considerações finais");
  for (const [rot, txt] of k.consideracoes) {
    if (rot) {
      garantir(alt(9) + alt(10) + 1);
      fonte(9, true, COR.fraco);
      doc.text(pdfTxt(rot), PAG.ESQ, cur.y, { baseline: "top" });
      cur.y += alt(9) + 0.5;
    }
    paragrafo(txt, { pt: 10, cor: rot ? COR.tinta : COR.fraco, depois: 3.5 });
  }

  // ── o alto e o pé de cada folha (menos a capa) ──
  const total = doc.getNumberOfPages();
  for (let p = 2; p <= total; p++) {
    doc.setPage(p);
    if (logo) doc.addImage(logo.dados, "PNG", PAG.ESQ, 8.6, 22, (22 * logo.h) / logo.w, "logo-makro", "FAST");
    else { fonte(10, true, COR.navy); doc.text("MAKRO", PAG.ESQ, 9, { baseline: "top" }); }
    fonte(8, false, COR.fraco);
    doc.text(pdfTxt(`Relatório Técnico de Inspeção · ${k.numero}`), PAG.W - PAG.DIR, 10, { baseline: "top", align: "right" });
    doc.setDrawColor(...COR.regra);
    doc.setLineWidth(0.2);
    doc.line(PAG.ESQ, 16, PAG.W - PAG.DIR, 16);
    doc.line(PAG.ESQ, PAG.H - 12.5, PAG.W - PAG.DIR, PAG.H - 12.5);
    fonte(8, false, COR.muito);
    doc.text(pdfTxt(`Frota ${k.frota} · inspeção de ${k.data} · versão ${k.versao}`), PAG.ESQ, PAG.H - 10.5, { baseline: "top" });
    doc.text(`Página ${p} de ${total}`, PAG.W - PAG.DIR, PAG.H - 10.5, { baseline: "top", align: "right" });
  }
  return doc;
}

// ── gerar e guardar ────────────────────────────────────────────────────────

const emAndamento = new Map();       // inspeção → a geração desta aba (duas chamadas viram uma)
const ouvintes = new Map();          // inspeção → quem acompanha (a ficha aberta vê a geração que começou na conclusão)

/** Acompanha a geração do relatório de uma inspeção: `fn({ passo })` a cada passo e `fn({ fim, ok, erro })` no fim.
 *  Devolve a função que para de acompanhar. */
export function acompanhar(id, fn) {
  if (!ouvintes.has(id)) ouvintes.set(id, new Set());
  ouvintes.get(id).add(fn);
  return () => {
    const s = ouvintes.get(id);
    if (s) { s.delete(fn); if (!s.size) ouvintes.delete(id); }
  };
}
function contar(id, ev) {
  for (const f of [...(ouvintes.get(id) || [])]) { try { f(ev); } catch (e) { /* quem ouve não derruba a geração */ } }
}

function ocupado(linha) {
  return Object.assign(new Error(`${linha.gerado_por || "Outra pessoa"} está gerando este relatório agora. Abra de novo em instantes.`), { ocupado: true });
}
function traduzir(e) {
  if (e && (e.ocupado || e.pronto)) return e;
  const t = new Error(B.mensagem(e));
  t.original = e;
  return t;
}

/** Reserva a versão (a linha "gerando"). Se outra pessoa reservou a mesma versão agora, fica com a dela. */
async function reservar(insp, versao) {
  try {
    const r = await nuvem.rest("inspecao_relatorios", { metodo: "POST", prefer: "return=representation",
      corpo: { id: R.novoId(), inspecao_id: insp.id, versao, gerado_por: pessoas.nome() } });
    return r[0];
  } catch (e) {
    if (String(e.codigo) === "23505" || String(e.codigo) === "P0001") {
      const ls = (await nuvem.rest(`inspecao_relatorios?inspecao_id=eq.${enc(insp.id)}&select=*&order=versao.desc&limit=1`)) || [];
      const l = ls[0];
      if (l && l.versao >= versao) {
        if (l.situacao === "pronto") return Object.assign(l, { _jaPronto: true });
        if (l.situacao === "gerando" && !gerandoParado(l)) throw ocupado(l);
        return l;
      }
    }
    throw e;
  }
}

async function marcar(id, corpo) {
  return nuvem.rest(`inspecao_relatorios?id=eq.${enc(id)}&situacao=neq.pronto&select=*`, { metodo: "PATCH", prefer: "return=representation", corpo });
}

/** Sobe o PDF com um nome novo a cada tentativa (o bucket não grava por cima de um arquivo que talvez tenha subido
 *  pela metade). Devolve o caminho. */
async function subirPDF(insp, versao, blob) {
  for (let t = 1; t <= 20; t++) {
    const caminho = R.caminhoRelatorio(insp.id, insp.numero, versao, t);
    try {
      await nuvem.subirArquivo(B.BUCKET, caminho, blob, "application/pdf", { substituir: false, cru: true });
      return caminho;
    } catch (e) {
      if (String(e.codigo) === "409" || e.status === 409 || /already exists|duplicate/i.test(String(e.message))) continue;
      throw e;
    }
  }
  throw new Error("O bucket recusou o arquivo do relatório vinte vezes. Avise o PCM.");
}

/** A cópia do rascunho neste aparelho (e as fotos dele) já não serve: o relatório saiu. */
async function esquecerNoAparelho(id) {
  B.esquecer(id);
  await L.apagarFotosDa(id).catch(() => {});
  await L.apagarRascunho(id).catch(() => {});
}

/** Gera o relatório da inspeção concluída: a v1 (ou retoma a versão que não ficou pronta); com `versaoNova`, a
 *  versão seguinte (só o PCM, o banco confere). `aoAndar(texto)` conta o passo. Devolve { linha, blob } (o blob só
 *  quando este aparelho gerou). Erro com `ocupado` = outra pessoa está gerando agora. */
export function gerar(id, opcoes = {}) {
  if (emAndamento.has(id)) return emAndamento.get(id);
  const aoAndar = opcoes.aoAndar || (() => {});
  const p = gerarUmaVez(id, { ...opcoes, aoAndar: (t) => { aoAndar(t); contar(id, { passo: t }); } })
    .then((r) => { emAndamento.delete(id); contar(id, { fim: true, ok: true, r }); return r; },
      (e) => { emAndamento.delete(id); contar(id, { fim: true, ok: false, erro: e }); throw e; });
  emAndamento.set(id, p);
  return p;
}
export const gerando = (id) => emAndamento.has(id);

async function gerarUmaVez(id, { versaoNova = false, aoAndar = () => {} } = {}) {
  aoAndar("Lendo a inspeção…");
  const insp = await B.inspecaoCompleta(id);
  if (!insp) throw new Error("A inspeção não foi encontrada.");
  if (insp.situacao !== "concluida") throw new Error("O relatório sai da inspeção concluída.");
  const rels = insp.relatorios || [];
  const ultima = rels[rels.length - 1] || null;
  let linha;
  try {
    if (!ultima) linha = await reservar(insp, 1);
    else if (ultima.situacao === "pronto") {
      if (!versaoNova) return { linha: ultima, jaPronto: true };
      linha = await reservar(insp, ultima.versao + 1);
    } else if (ultima.situacao === "gerando" && !gerandoParado(ultima) && ultima.gerado_por !== pessoas.nome()) {
      throw ocupado(ultima);
    } else linha = ultima;            // a mesma versão de novo (falhou, ou parou no meio)
    if (linha._jaPronto) return { linha, jaPronto: true };
    if (linha.situacao === "falhou") await marcar(linha.id, { situacao: "gerando", erro: "" });
  } catch (e) { throw traduzir(e); }

  try {
    const k = conteudoDoRelatorio(insp, { versao: linha.versao, geradoEm: new Date().toISOString() });
    const imagens = await prepararFotos(k.fotos, aoAndar);
    aoAndar("Montando o PDF…");
    const [jsPDF, logo] = await Promise.all([bibliotecaPDF(), logoMakro()]);
    const doc = desenhar(jsPDF, k, imagens, logo);
    const blob = doc.output("blob");
    const paginas = doc.getNumberOfPages();
    aoAndar("Guardando o PDF…");
    const caminho = await subirPDF(insp, linha.versao, blob);
    const r = await marcar(linha.id, { situacao: "pronto", caminho, bytes: blob.size, paginas, resumo: k.resumoJSON });
    let final = r && r[0];
    if (!final) final = ((await nuvem.rest(`inspecao_relatorios?id=eq.${enc(linha.id)}&select=*`)) || [])[0] || null;
    if (!final || final.situacao !== "pronto") throw new Error("O PDF subiu, mas a versão não ficou pronta. Tente de novo.");
    if (final.caminho === caminho && insp.registrada_por === pessoas.nome()) await esquecerNoAparelho(id);
    return { linha: final, blob: final.caminho === caminho ? blob : null };
  } catch (e) {
    const t = traduzir(e);
    await marcar(linha.id, { situacao: "falhou", erro: t.message.slice(0, 500) }).catch(() => {});
    throw t;
  }
}

/** Depois de concluir: gera a v1 e tenta de novo sozinho (o sinal do pátio vai e volta). O que não sair aqui sai
 *  na próxima vez que o site abrir as Inspeções (`retomar`) ou pelo botão da ficha. */
export async function gerarComTentativas(id, { aoAndar = () => {}, esperas = [0, 5000, 20000] } = {}) {
  let ultimo = null;
  for (const ms of esperas) {
    if (ms) await new Promise((ok) => setTimeout(ok, ms));
    try { return await gerar(id, { aoAndar }); } catch (e) {
      ultimo = e;
      if (e.ocupado) throw e;
    }
  }
  throw ultimo;
}

/** Ao abrir as Inspeções: as inspeções que quem entrou concluiu (nos últimos 60 dias) sem o relatório pronto saem
 *  agora; as que já têm relatório deixam de ocupar o aparelho. Sem sinal, fica para a próxima. */
export async function retomar() {
  if (!nuvem.autenticado()) return 0;
  const desde = new Date(Date.now() - 60 * 86400e3).toISOString();
  let ls;
  try {
    ls = (await nuvem.rest(`inspecoes_resumo?situacao=eq.concluida&registrada_por=eq.${enc(pessoas.nome())}` +
      `&concluida_em=gte.${enc(desde)}&select=id,relatorio_situacao,relatorio_em,relatorio_versao&limit=200`)) || [];
  } catch (e) { return 0; }
  let n = 0;
  for (const l of ls) {
    if (l.relatorio_situacao === "pronto") {
      if (await L.lerRascunho(l.id).catch(() => null)) await esquecerNoAparelho(l.id);
      continue;
    }
    if (l.relatorio_situacao === "gerando" && !gerandoParado({ situacao: "gerando", gerado_em: l.relatorio_em })) continue;
    try { await gerar(l.id); n++; } catch (e) {
      if (B.semRede(e.original || e)) break;
    }
  }
  return n;
}

/** O PDF de uma versão, do bucket (privado: baixa com o token de quem pediu). */
export async function baixarPDF(linha) {
  if (!linha || !linha.caminho) throw new Error("Esta versão do relatório ainda não tem arquivo.");
  const b = await nuvem.baixarArquivo(B.BUCKET, linha.caminho).catch((e) => { throw traduzir(e); });
  if (!b) throw new Error("O arquivo do relatório não foi encontrado no banco.");
  return b.type === "application/pdf" ? b : new Blob([b], { type: "application/pdf" });
}
