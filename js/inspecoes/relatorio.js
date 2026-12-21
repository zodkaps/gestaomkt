// O Relatório Técnico de Inspeção, em PDF (15/12/2026, pedido do Mateus).
//
// A versão 1 sai sozinha quando o inspetor conclui; o PCM pede a versão nova quando o tratamento mudou, e as
// anteriores ficam guardadas. Uma linha por versão em `inspecao_relatorios` (sql/09_inspecoes.sql): nasce
// "gerando", e só vira "pronto" com o arquivo inteiro no bucket. Se falhar no meio, a inspeção continua concluída
// e a mesma versão tenta de novo (o número da tentativa vai no nome do arquivo, porque o bucket não grava por cima):
// nada se perde e nada se duplica.
//
// O conteúdo vem só dos registros (16/12/2026, o modelo corporativo): a identificação compacta (com a programação
// mensal, quando há), a síntese (frases e tabelas feitas com as contas, componentes de um lado e irregularidades do
// outro), os registros sistema por sistema — os OK também — com as fotos ao lado, o que ficou sem avaliação no
// checklist, o acompanhamento do PCM (só quando o PCM já registrou alguma coisa), o anexo só com as fotos que não
// couberam ao lado do registro e as considerações finais do inspetor, como ele escreveu. Nenhum diagnóstico,
// conclusão de segurança ou recomendação a mais. Fundo branco, a estrutura no azul da Makro, réguas cinza, o
// vermelho só na prioridade 1.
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
const txt = (x) => String(x ?? "").trim();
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

/** O que muda de cor no PDF: a condição do registro e a prioridade. A cor nunca vai sozinha (sempre com o texto). */
export const NOME_PRIORIDADE = { 1: "Prioridade 1", 2: "Prioridade 2", 3: "Prioridade 3" };
const CONDICAO = { ok: "OK", irregular: "Irregularidade", na: "Não se aplica", pendente: "Não avaliado" };
/** Quantas fotos ficam ao lado do registro; as outras vão para o anexo (a foto aparece uma vez só no relatório). */
export const FOTOS_AO_LADO = 4;

const porCriacao = (l) => l.slice().sort((a, b) =>
  String(a.criada_em || a.criado_em || "").localeCompare(String(b.criada_em || b.criado_em || "")) || String(a.id).localeCompare(String(b.id)));

/** O PCM já mexeu nesta irregularidade? (A situação de entrada, sozinha, não conta.) */
const CAMPOS_ACOMPANHAMENTO = ["analise", "encaminhamento", "responsavel", "fornecedor", "os_protheus"];
export const temAcompanhamento = (r) => (!!r.situacao && r.situacao !== "aguardando_analise") || !!r.proxima_parada ||
  CAMPOS_ACOMPANHAMENTO.some((k) => txt(r[k]));

/** A programação mensal a que a inspeção está ligada, em texto ("" na inspeção de antes do vínculo). */
export function textoProgramacao(insp) {
  if (!("programacao_id" in insp)) return "";
  if (!insp.programacao_id) return "Não programada (extraordinária)";
  return `${insp.programacao_mes || "Programada"}${insp.programacao_dia ? ` · prevista para ${dataBR(insp.programacao_dia)}` : ""}`;
}

/** Tudo o que vai no relatório, já em texto e em ordem: só o que foi registrado (a inspeção e o acompanhamento do
 *  PCM), sem diagnóstico, conclusão ou recomendação. Componentes e irregularidades em contas separadas.
 *  `geradoEm`: o momento da geração (ISO). */
export function conteudoDoRelatorio(insp, { versao = 1, geradoEm = new Date().toISOString() } = {}) {
  const doc = { itens: insp.itens || [], irregularidades: insp.irregularidades || [], fotos: insp.fotos || [] };
  const ck = (insp.modo || "checklist") === "checklist" && doc.itens.some((x) => x.componente_id);
  const c = R.contar(doc);
  const nums = R.numerosDasIrregularidades(doc);
  const sistemas = R.emSistemas(R.registros(doc).filter((r) => r.resultado !== "pendente"));

  const k = {
    numero: insp.numero || "", versao, frota: insp.frota || "", tipo: insp.tipo_veiculo || "", data: dataBR(insp.data),
    inspetor: insp.inspetor || "", local: insp.local || "", forma: ck ? "Checklist de referência" : "Livre",
    programacao: textoProgramacao(insp), concluidaEm: insp.concluida_em ? dataHoraBR(insp.concluida_em) : "",
    geradoEm: dataHoraBR(geradoEm), contas: c, checklist: ck,
  };
  k.identificacao = [
    ["Frota", k.frota], ["Tipo de veículo", k.tipo || "Não informado"], ["Forma da inspeção", k.forma],
    ["Data da inspeção", k.data], ["Local", k.local || "Não informado"], ["Inspetor", k.inspetor],
    ...(k.programacao ? [["Programação mensal", k.programacao]] : []),
    ["Concluída em", k.concluidaEm || "—"], ["Relatório gerado em", k.geradoEm],
  ];

  // os registros, sistema por sistema (os OK também); as fotos numeradas na ordem em que aparecem: as primeiras de
  // cada registro ao lado dele, as que passam disso no anexo
  const fotos = [];
  k.sistemas = sistemas.map((g) => {
    const nIrr = g.registros.filter((r) => r.resultado === "irregular").length;
    return {
      sistema: g.sistema,
      resumo: plural(g.registros.length, "registro", "registros") + (nIrr ? ` · ${nIrr} com irregularidade` : ""),
      registros: g.registros.map((r) => {
        const irrs = porCriacao(r.irregularidades).map((i) => ({ id: i.id, n: nums.get(i.id), prioridade: R.prioridadeValida(i.prioridade),
          descricao: txt(i.descricao), observacao: txt(i.observacao) }));
        const fs = porCriacao(r.fotos).map((f, j) => {
          const n = fotos.length + 1;
          const onde = irrs.length ? `Irregularidade ${juntarE(irrs.map((i) => String(i.n)))}` : CONDICAO[r.resultado] || "";
          const ref = { n, foto: f, anexo: j >= FOTOS_AO_LADO, legenda: `Foto ${n} · ${g.sistema} · ${r.componente || "Sem nome"}${onde ? ` (${onde})` : ""}` };
          fotos.push(ref);
          return ref;
        });
        return {
          componente: r.componente || "Sem nome", condicao: r.resultado, foraDoChecklist: ck && r.livre,
          prioridade: irrs.reduce((m, i) => (i.prioridade && (!m || i.prioridade < m) ? i.prioridade : m), null),
          irregularidades: irrs,
          // o OK leva a descrição que o inspetor escreveu; o "não se aplica", o porquê
          descricao: r.resultado === "irregular" ? "" : r.descricao,
          rotuloDescricao: r.resultado === "na" ? "Justificativa" : "Descrição",
          obsItem: r.obsItem,
          fotos: fs.filter((f) => !f.anexo),
          fotosNoAnexo: fs.filter((f) => f.anexo).map((f) => f.n),
        };
      }),
    };
  });
  k.fotos = fotos;
  k.anexo = fotos.filter((f) => f.anexo);
  k.naoAvaliados = ck ? R.emGrupos(doc.itens)
    .map((g) => ({ sistema: g.grupo, componentes: g.itens.filter((x) => x.resultado === "pendente").map((x) => x.componente) }))
    .filter((g) => g.componentes.length) : [];

  // o acompanhamento do PCM, como estava na hora da geração (só quando o PCM já registrou alguma coisa)
  const irrsEmOrdem = doc.irregularidades.slice().sort((a, b) => (nums.get(a.id) || 1e9) - (nums.get(b.id) || 1e9));
  const ondeDa = new Map();
  for (const g of k.sistemas) for (const r of g.registros) for (const i of r.irregularidades) ondeDa.set(i.id, [g.sistema, r.componente]);
  const porSituacao = Object.fromEntries(R.SITUACOES.map(([s]) => [s, 0]));
  let naParada = 0, comOS = 0, tratadaAte = "";
  for (const r of irrsEmOrdem) {
    porSituacao[r.situacao in porSituacao ? r.situacao : "aguardando_analise"]++;
    if (r.proxima_parada) naParada++;
    if (txt(r.os_protheus)) comOS++;
    if (r.tratada_em && r.tratada_em > tratadaAte) tratadaAte = r.tratada_em;
  }
  const concluidas = porSituacao.concluida;
  k.acompanhamento = irrsEmOrdem.some(temAcompanhamento) ? irrsEmOrdem.map((r) => {
    const [sistema, componente] = ondeDa.get(r.id) || [R.limparNome(r.grupo) || "Sem sistema", R.limparNome(r.componente)];
    return { n: nums.get(r.id) || null, sistema, componente, situacao: R.rotuloSituacao(r.situacao || "aguardando_analise"),
      proximaParada: !!r.proxima_parada, responsavel: txt(r.responsavel), encaminhamento: txt(r.encaminhamento), analise: txt(r.analise),
      fornecedor: txt(r.fornecedor), os: txt(r.os_protheus) };
  }) : [];
  k.tratamentoAte = tratadaAte ? dataHoraBR(tratadaAte) : "";

  // a síntese: frases e tabelas feitas só com as contas
  const frases = [];
  frases.push(`Inspeção da frota ${k.frota}${k.tipo ? ` (${k.tipo})` : ""} em ${k.data}${k.local ? `, em ${k.local}` : ""}, ` +
    `por ${k.inspetor}, ${ck ? "com o checklist de referência" : "na forma livre"}.`);
  if (!c.registros) frases.push("Nenhum componente foi registrado.");
  else {
    const partes = [`${c.registrosOk} OK`, `${c.registrosIrregulares} com irregularidade`];
    if (c.registrosNA) partes.push(`${c.registrosNA} não se ${c.registrosNA === 1 ? "aplica" : "aplicam"}`);
    frases.push(`${c.registros === 1 ? "Foi registrado 1 componente" : `Foram registrados ${c.registros} componentes`} em ` +
      `${plural(k.sistemas.length, "sistema", "sistemas")}: ${juntarE(partes)}.`);
  }
  if (ck) {
    const partes = [c.checklistAvaliados === 1 ? "1 foi avaliado" : `${c.checklistAvaliados} foram avaliados`];
    if (c.checklistNA) partes.push(c.checklistNA === 1 ? "1 não se aplica" : `${c.checklistNA} não se aplicam`);
    if (c.checklistNaoAvaliados) partes.push(c.checklistNaoAvaliados === 1 ? "1 ficou sem avaliação" : `${c.checklistNaoAvaliados} ficaram sem avaliação`);
    let f = `Do checklist de referência (${plural(c.checklistTotal, "componente", "componentes")}), ${juntarE(partes)}.`;
    if (c.registrosLivres) f += ` ${c.registrosLivres === 1 ? "1 componente foi registrado" : `${c.registrosLivres} componentes foram registrados`} fora do checklist.`;
    frases.push(f);
  }
  if (!c.irregularidades) frases.push("Nenhuma irregularidade foi registrada.");
  else {
    const ps = [[c.p1, "P1"], [c.p2, "P2"], [c.p3, "P3"], [c.semPrioridade, "sem prioridade"]].filter(([n]) => n).map(([n, p]) => `${n} ${p}`);
    frases.push(`${c.irregularidades === 1 ? "Foi registrada 1 irregularidade" : `Foram registradas ${c.irregularidades} irregularidades`}: ${juntarE(ps)}.`);
  }
  frases.push(c.fotos ? (c.fotos === 1 ? "Foi registrada 1 foto." : `Foram registradas ${c.fotos} fotos.`) : "Nenhuma foto foi registrada.");
  if (c.irregularidades && k.acompanhamento.length) {
    const textoSit = ([s, nome]) => `${porSituacao[s]} ${s === "concluida" && porSituacao[s] > 1 ? "concluídas" : nome.toLowerCase()}`;
    const abertas = R.SITUACOES.filter(([s]) => s !== "concluida" && porSituacao[s]).map(textoSit);
    frases.push(c.irregularidades === 1
      ? (concluidas ? "No acompanhamento do PCM, a irregularidade está concluída."
        : `No acompanhamento do PCM, a irregularidade está em aberto (${abertas[0].replace(/^1 /, "")}).`)
      : `No acompanhamento do PCM, ${concluidas} de ${c.irregularidades} irregularidades ${concluidas === 1 ? "está concluída" : "estão concluídas"}` +
        (abertas.length ? `; em aberto: ${juntarE(abertas)}.` : "."));
  }
  k.frases = frases;
  k.tabelas = [
    { titulo: "Componentes registrados", linhas: [["Total", c.registros], ["OK", c.registrosOk], ["Com irregularidade", c.registrosIrregulares],
      ["Não se aplica", c.registrosNA]] },
    ...(ck ? [{ titulo: "Checklist de referência", linhas: [["No checklist", c.checklistTotal], ["Avaliados", c.checklistAvaliados],
      ["Não se aplica", c.checklistNA], ["Sem avaliação", c.checklistNaoAvaliados]] }] : []),
    { titulo: "Irregularidades", linhas: [["Total", c.irregularidades], ["Prioridade 1", c.p1, c.p1 ? 1 : null], ["Prioridade 2", c.p2],
      ["Prioridade 3", c.p3], ...(c.semPrioridade ? [["Sem prioridade", c.semPrioridade]] : [])] },
  ];
  k.p1 = [];
  for (const g of k.sistemas) for (const r of g.registros) for (const i of r.irregularidades) {
    if (i.prioridade === 1) k.p1.push({ n: i.n, sistema: g.sistema, componente: r.componente, descricao: i.descricao });
  }
  k.p1.sort((a, b) => a.n - b.n);

  // as considerações finais são as do inspetor, como ele escreveu; a nota do fim diz o que o documento é
  k.consideracoes = txt(insp.obs_gerais);
  k.notaFinal = [
    "Este relatório reproduz os registros da inspeção" + (k.acompanhamento.length ? " e do acompanhamento do PCM" : "") + ", sem acrescentar diagnóstico.",
    versao === 1
      ? `Versão 1, gerada em ${k.geradoEm}${k.concluidaEm ? ` a partir da inspeção concluída em ${k.concluidaEm}` : ""}.`
      : `Versão ${versao}, gerada em ${k.geradoEm}, com o acompanhamento do PCM registrado até ${k.tratamentoAte || k.geradoEm}. ` +
        (versao === 2 ? "A versão 1 continua guardada no Gestão MKT." : `As versões 1 a ${versao - 1} continuam guardadas no Gestão MKT.`),
  ];

  // os números da hora, que ficam na linha da versão (a ficha diz quantas estavam concluídas em cada versão)
  k.resumoJSON = {
    registros: { total: c.registros, ok: c.registrosOk, irregulares: c.registrosIrregulares, na: c.registrosNA, livres: c.registrosLivres },
    checklist: ck ? { total: c.checklistTotal, avaliados: c.checklistAvaliados, na: c.checklistNA, nao_avaliados: c.checklistNaoAvaliados } : null,
    irregularidades: { total: c.irregularidades, p1: c.p1, p2: c.p2, p3: c.p3, sem_prioridade: c.semPrioridade, concluidas,
      proxima_parada: naParada, com_os: comOS, por_situacao: porSituacao },
    fotos: c.fotos, fotos_no_anexo: k.anexo.length, tratamento_ate: tratadaAte || null,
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

/** A última versão pronta e o que mudou depois dela: o tratamento (`mudaram`: o PCM pede a versão nova) e as
 *  revisões da inspeção (`revisoes`, sql/12: quem fez a inspeção também gera a dele, depois de editar). */
export function versaoNovaCabe(insp) {
  const rels = insp.relatorios || [];
  const ultima = rels[rels.length - 1];
  if (!ultima || ultima.situacao !== "pronto") return { cabe: false, ultima: ultima || null, mudaram: 0, revisoes: 0 };
  const desde = Date.parse(ultima.gerado_em || "");
  const depois = (em) => !!em && Date.parse(em) > desde;
  const mudaram = (insp.irregularidades || []).filter((r) => depois(r.tratada_em)).length;
  const revisoes = (insp.revisoes || []).filter((v) => depois(v.em)).length;
  return { cabe: mudaram > 0 || revisoes > 0, ultima, mudaram, revisoes };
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

/** As fotos, reduzidas para o PDF: as do lado do registro saem pequenas (640 px bastam para os 30 mm delas), as do
 *  anexo com 1100 px (300 dpi na folha). Uma foto que não baixa para a geração: o relatório não sai com foto
 *  faltando (tenta de novo depois). */
async function prepararFotos(fotos, aoAndar) {
  const imgs = new Map();
  let i = 0;
  for (const { n, foto, anexo } of fotos) {
    aoAndar(`Preparando as fotos (${++i} de ${fotos.length})…`);
    const b = await B.blobDaFoto(foto).catch(() => null);
    if (!b) throw new Error(`Não deu para baixar a foto ${n} agora. O relatório tenta de novo depois.`);
    const blob = /^image\//.test(b.type || "") ? b : new Blob([b], { type: "image/jpeg" });
    const r = await reduzir(blob, anexo ? { lado: 1100, qualidade: 0.72 } : { lado: 640, qualidade: 0.72 });
    imgs.set(foto.id, { dados: new Uint8Array(await r.blob.arrayBuffer()), w: r.largura, h: r.altura, alias: "foto-" + foto.id });
  }
  return imgs;
}

// as medidas das fotos ao lado do registro: duas por linha, 4:3
const FOTO = { W: 30, H: 22.5, GAP: 3, LEG: 4 };
const COL_FOTOS = FOTO.W * 2 + FOTO.GAP;

/** O PDF inteiro. Devolve o documento do jsPDF (quem chama tira o Blob). `aoDesenhar(ev)` (para o teste): cada
 *  faixa de sistema e cada registro, com a página e a altura em que caiu. */
export function desenhar(jsPDF, k, imagens = new Map(), logo = null, { aoDesenhar = () => {} } = {}) {
  const novoDoc = (o = {}) => { const d = new jsPDF({ unit: "mm", format: "a4", ...o }); d.setLineHeightFactor(1.3); return d; };
  const doc = novoDoc({ compress: true });
  doc.setProperties({ title: pdfTxt(`Relatório Técnico de Inspeção ${k.numero} - versão ${k.versao}`), subject: pdfTxt(`Frota ${k.frota}`),
    creator: "Gestão MKT", author: "Gestão MKT" });
  const pagina = () => doc.internal.getCurrentPageInfo().pageNumber;
  const cur = { y: PAG.TOPO };
  const fimDaArea = () => PAG.H - PAG.BAIXO;
  const AREA = PAG.H - PAG.BAIXO - PAG.TOPO;
  let continuacao = null;          // a faixa do sistema, repetida no alto da página nova
  const novaPagina = () => { doc.addPage(); cur.y = PAG.TOPO; if (continuacao) continuacao(); };
  const garantir = (h) => { if (cur.y + h > fimDaArea()) { novaPagina(); return true; } return false; };

  const fonte = (pt, negrito = false, cor = COR.tinta) => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(pt);
    doc.setTextColor(...cor);
  };
  const linhas = (t, larg, pt, negrito = false) => { fonte(pt, negrito); return doc.splitTextToSize(pdfTxt(t), larg); };
  const alt = (pt, entre = 1.3) => pt * PT * entre;
  /** Do alto da linha (baseline "top") até o meio das maiúsculas: onde o pontinho de cor fica, na altura do texto. */
  const meio = (pt) => pt * PT * 0.34;
  const regua = (y, cor = COR.regra, larg = 0.2, x0 = PAG.ESQ, x1 = PAG.W - PAG.DIR) => {
    doc.setDrawColor(...cor); doc.setLineWidth(larg); doc.line(x0, y, x1, y);
  };
  /** Texto corrido, quebrando de página quando precisa. */
  const paragrafo = (t, { x = PAG.ESQ, larg = LARG, pt = 10, negrito = false, cor = COR.tinta, depois = 2 } = {}) => {
    const ls = linhas(t, larg, pt, negrito), lh = alt(pt);
    for (const l of ls) {
      garantir(lh);
      fonte(pt, negrito, cor);
      doc.text(l, x, cur.y, { baseline: "top" });
      cur.y += lh;
    }
    cur.y += depois;
  };
  const ponto = (x, y, cor, r = 1.1) => { doc.setFillColor(...cor); doc.circle(x, y, r, "F"); };
  /** O título de uma parte, sem número, com a régua azul embaixo. `seguinte`: a altura do que vem logo depois (o
   *  título não fica sozinho no pé da página). */
  const secao = (titulo, seguinte = 20) => {
    continuacao = null;
    if (cur.y > PAG.TOPO + 1) cur.y += 5;
    garantir(12 + seguinte);
    fonte(12.5, true, COR.navy);
    doc.text(pdfTxt(titulo), PAG.ESQ, cur.y, { baseline: "top" });
    cur.y += alt(12.5) + 1;
    regua(cur.y, COR.navy, 0.45);
    cur.y += 4;
  };
  const imagem = (foto, x, y, w, h) => {
    const im = imagens.get(foto.id);
    doc.setFillColor(...COR.fundo);
    doc.rect(x, y, w, h, "F");
    if (!im) return;
    const esc = Math.min(w / im.w, h / im.h), iw = im.w * esc, ih = im.h * esc;
    doc.addImage(im.dados, "JPEG", x + (w - iw) / 2, y + (h - ih) / 2, iw, ih, im.alias, "NONE");
  };

  // ── a identificação (no alto da primeira página) ──
  fonte(17, true, COR.navy);
  doc.text("Relatório Técnico de Inspeção", PAG.ESQ, cur.y, { baseline: "top" });
  cur.y += alt(17) + 0.6;
  fonte(10.5, false, COR.fraco);
  doc.text(pdfTxt(`${k.numero || "Sem número"} · Versão ${k.versao}`), PAG.ESQ, cur.y, { baseline: "top" });
  cur.y += alt(10.5) + 4;
  regua(cur.y, COR.navy, 0.45);
  const gapC = 6, colW = (LARG - gapC * 2) / 3;
  for (let i = 0; i < k.identificacao.length; i += 3) {
    let h = 0;
    for (let j = 0; j < 3; j++) {
      const par = k.identificacao[i + j];
      if (!par) continue;
      const [rot, val] = par, x = PAG.ESQ + j * (colW + gapC);
      fonte(7.5, false, COR.muito);
      doc.text(pdfTxt(rot), x, cur.y + 2.2, { baseline: "top" });
      const ls = linhas(val, colW, 10, true).slice(0, 2);
      fonte(10, true, COR.tinta);
      ls.forEach((l, n) => doc.text(l, x, cur.y + 5.8 + n * alt(10), { baseline: "top" }));
      h = Math.max(h, 5.8 + ls.length * alt(10));
    }
    cur.y += h + 2.4;
    regua(cur.y);
  }

  // ── a síntese ──
  secao("Síntese", 40);
  for (const f of k.frases) paragrafo(f, { pt: 10, depois: 1.2 });
  cur.y += 2.5;
  {
    const n = k.tabelas.length, gap = 7, w = (LARG - gap * (n - 1)) / n, lh = 5.6;
    const h = alt(8.5) + 1.8 + Math.max(...k.tabelas.map((t) => t.linhas.length)) * lh;
    garantir(h + 2);
    k.tabelas.forEach((t, i) => {
      const x = PAG.ESQ + i * (w + gap);
      let y = cur.y;
      fonte(8.5, true, COR.navy);
      doc.text(pdfTxt(t.titulo), x, y, { baseline: "top" });
      y += alt(8.5) + 0.8;
      regua(y, COR.navy, 0.35, x, x + w);
      y += 1;
      for (const [rot, val, prio] of t.linhas) {
        const dx = prio ? 3 : 0;
        if (prio) ponto(x + 1.1, y + 1.2 + meio(9), corDaPrioridade(prio));
        fonte(9, false, COR.tinta);
        doc.text(pdfTxt(rot), x + dx, y + 1.2, { baseline: "top" });
        fonte(9, true, COR.tinta);
        doc.text(String(val), x + w, y + 1.2, { baseline: "top", align: "right" });
        y += lh;
        regua(y - 0.2, COR.regra, 0.2, x, x + w);
      }
    });
    cur.y += h + 3;
  }
  if (k.p1.length) {
    garantir(alt(9) + alt(10) + 2);
    fonte(9, true, COR.fraco);
    doc.text("Prioridade 1", PAG.ESQ, cur.y, { baseline: "top" });
    cur.y += alt(9) + 0.8;
    for (const r of k.p1) {
      garantir(alt(10) + 1);
      ponto(PAG.ESQ + 1.1, cur.y + meio(10), COR.p1);
      paragrafo(`Irregularidade ${r.n} · ${r.sistema} · ${r.componente}${r.descricao ? `: ${r.descricao}` : ""}`,
        { x: PAG.ESQ + 4, larg: LARG - 4, pt: 10, depois: 1.2 });
    }
  }

  // ── os registros, sistema por sistema ──
  /** As linhas de um registro, já medidas: [{ t, pt, negrito, cor, dy, ponto }] e a altura do texto. */
  const medir = (r) => {
    const comFotos = r.fotos.length > 0;
    const larg = LARG - 5 - (comFotos ? COL_FOTOS + 5 : 0);
    const ls = [];
    const add = (t, pt, negrito = false, cor = COR.tinta, extra = {}) => {
      for (const [i, l] of linhas(t, larg - (extra.ponto ? 3.4 : 0), pt, negrito).entries()) {
        ls.push({ t: l, pt, negrito, cor, ponto: i === 0 ? extra.ponto : null, dx: extra.ponto ? 3.4 : 0, dy: alt(pt) });
      }
      if (extra.depois) ls[ls.length - 1].dy += extra.depois;
    };
    const condicao = CONDICAO[r.condicao] + (r.foraDoChecklist ? " · fora do checklist" : "");
    const corCond = r.condicao === "ok" ? COR.ok : COR.na;
    // o registro sem nada além da condição (o OK conferido, o mais comum no checklist) fica numa linha só: o nome e,
    // ao lado, a condição. Um relatório de 50 componentes não vira dez páginas de "OK".
    if (!comFotos && r.condicao !== "irregular" && !r.descricao && !r.obsItem && !r.fotosNoAnexo.length) {
      const nome = linhas(r.componente, larg, 10.5, true);
      fonte(10.5, true);
      const wNome = doc.getTextWidth(nome[nome.length - 1]);
      fonte(9, true);
      const wCond = 3.4 + doc.getTextWidth(pdfTxt(condicao));
      if (wNome + 5 + wCond <= larg) {
        nome.forEach((t, i) => ls.push({ t, pt: 10.5, negrito: true, cor: COR.tinta, ponto: null, dx: 0, dy: alt(10.5),
          cauda: i === nome.length - 1 ? { t: pdfTxt(condicao), cor: corCond, x: wNome + 5 } : null }));
        const hTexto = ls.reduce((s, l) => s + l.dy, 0);
        return { r, ls, larg, hFotos: 0, pad: 2.2, h: hTexto + 4.4 };
      }
    }
    add(r.componente, 10.5, true, COR.tinta, { depois: 0.6 });
    const rotulo = (t) => add(t, 7.5, true, COR.muito, { depois: 0.2 });
    if (r.condicao === "irregular" && r.irregularidades.length) {
      r.irregularidades.forEach((i, j) => {
        add(`Irregularidade ${i.n} · ${i.prioridade ? NOME_PRIORIDADE[i.prioridade] : "sem prioridade"}` + (j === 0 && r.foraDoChecklist ? " · fora do checklist" : ""),
          9, true, COR.tinta, { ponto: corDaPrioridade(i.prioridade), depois: 1 });
        rotulo("Descrição");
        add(i.descricao || "Sem descrição.", 9.5, false, COR.tinta, { depois: 1 });
        if (i.observacao) { rotulo("Observação técnica"); add(i.observacao, 9.5, false, COR.tinta, { depois: 1 }); }
      });
    } else {
      add(condicao, 9, true, COR.tinta, { ponto: corCond, depois: 1 });
      if (r.descricao) { rotulo(r.rotuloDescricao); add(r.descricao, 9.5, false, COR.tinta, { depois: 1 }); }
    }
    if (r.obsItem) { rotulo("Observação"); add(r.obsItem, 9.5, false, COR.tinta, { depois: 1 }); }
    if (r.fotosNoAnexo.length) {
      add(`${r.fotosNoAnexo.length === 1 ? "Foto" : "Fotos"} ${juntarE(r.fotosNoAnexo.map(String))} no anexo.`, 8, false, COR.fraco);
    }
    const hTexto = ls.reduce((s, l) => s + l.dy, 0);
    const filas = Math.ceil(r.fotos.length / 2);
    const hFotos = filas ? filas * (FOTO.H + FOTO.LEG) - 1 : 0;
    return { r, ls, larg, hFotos, pad: 2.5, h: Math.max(hTexto, hFotos) + 5 };
  };
  const corDoRegistro = (r) => (r.condicao === "irregular" ? corDaPrioridade(r.prioridade || 2) : r.condicao === "ok" ? COR.ok : COR.na);
  const desenharRegistro = (b) => {
    const { r } = b;
    // o registro inteiro na mesma página; o maior que uma página (raro: uma descrição enorme) começa onde estiver,
    // com as fotos inteiras, e o texto quebra linha a linha
    garantir(b.h <= AREA - 12 ? b.h : b.hFotos + 8);
    const y0 = cur.y + b.pad, pag0 = pagina();
    aoDesenhar({ tipo: "registro", pagina: pag0, y: cur.y, h: b.h });
    if (r.fotos.length) {
      const x0 = PAG.W - PAG.DIR - COL_FOTOS;
      r.fotos.forEach((f, i) => {
        const x = x0 + (i % 2) * (FOTO.W + FOTO.GAP), y = y0 + Math.floor(i / 2) * (FOTO.H + FOTO.LEG);
        imagem(f.foto, x, y, FOTO.W, FOTO.H);
        fonte(7, false, COR.fraco);
        doc.text(`Foto ${f.n}`, x, y + FOTO.H + 0.8, { baseline: "top" });
      });
    }
    const barra = (de, ate) => { doc.setFillColor(...corDoRegistro(r)); doc.rect(PAG.ESQ, de, 0.9, Math.max(0, ate - de), "F"); };
    const xTexto = PAG.ESQ + 4;
    let y = y0, deBarra = y0;
    for (const l of b.ls) {
      if (y + l.dy > fimDaArea()) { barra(deBarra, y); novaPagina(); y = cur.y + 1; deBarra = y; }
      if (l.ponto) ponto(xTexto + 1.1, y + meio(l.pt), l.ponto);
      fonte(l.pt, l.negrito, l.cor);
      doc.text(l.t, xTexto + l.dx, y, { baseline: "top" });
      if (l.cauda) {
        // a condição ao lado do nome, na mesma linha de base (a letra menor desce o que falta para a base bater)
        const yc = y + (l.pt - 9) * PT * 0.72;
        ponto(xTexto + l.cauda.x + 1.1, yc + meio(9), l.cauda.cor);
        fonte(9, true, COR.tinta);
        doc.text(l.cauda.t, xTexto + l.cauda.x + 3.4, yc, { baseline: "top" });
      }
      y += l.dy;
    }
    const fim = pagina() === pag0 ? Math.max(y, y0 + b.h - 2 * b.pad) : y;
    barra(deBarra, fim);
    cur.y = fim + b.pad;
    regua(cur.y);
  };

  const blocosPor = k.sistemas.map((g) => g.registros.map(medir));
  const comeco = (bs) => 7.6 + Math.min(bs[0].h, AREA - 40) + 2;     // a faixa do sistema com o primeiro registro
  secao("Registros por sistema", blocosPor.length ? comeco(blocosPor[0]) : 10);
  if (!k.sistemas.length) paragrafo("Nenhum componente foi registrado nesta inspeção.", { pt: 10 });
  for (const [ig, g] of k.sistemas.entries()) {
    const faixa = (cont = false) => {
      const h = 7.6;
      aoDesenhar({ tipo: "sistema", pagina: pagina(), y: cur.y, h, sistema: g.sistema, continuacao: cont });
      doc.setFillColor(...COR.fundo);
      doc.rect(PAG.ESQ, cur.y, LARG, h, "F");
      fonte(10, true, COR.navy);
      doc.text(pdfTxt(g.sistema + (cont ? " (continuação)" : "")), PAG.ESQ + 2.5, cur.y + h / 2, { baseline: "middle" });
      fonte(8, false, COR.fraco);
      doc.text(pdfTxt(g.resumo), PAG.W - PAG.DIR - 2.5, cur.y + h / 2, { baseline: "middle", align: "right" });
      cur.y += h;
    };
    const blocos = blocosPor[ig];
    garantir(comeco(blocos));
    faixa();
    continuacao = () => faixa(true);
    for (const b of blocos) desenharRegistro(b);
    continuacao = null;
    cur.y += 3;
  }

  // ── o que ficou sem avaliação no checklist (a inspeção não precisa dele inteiro) ──
  if (k.naoAvaliados.length) {
    secao("Checklist de referência: sem avaliação", 16);
    paragrafo("Os componentes do checklist que não foram avaliados nesta inspeção.", { pt: 9, cor: COR.fraco, depois: 2.5 });
    for (const g of k.naoAvaliados) {
      const ls = linhas(`${g.sistema}: ${g.componentes.join("; ")}.`, LARG, 9.5);
      garantir(Math.min(ls.length, 3) * alt(9.5));
      paragrafo(`${g.sistema}: ${g.componentes.join("; ")}.`, { pt: 9.5, depois: 1.5 });
    }
  }

  // ── o acompanhamento do PCM (só quando o PCM já registrou alguma coisa) ──
  if (k.acompanhamento.length) {
    secao("Acompanhamento do PCM", 30);
    paragrafo(`Como estava no tratamento do PCM na geração deste relatório${k.tratamentoAte ? ` (registros até ${k.tratamentoAte})` : ""}.`,
      { pt: 9, cor: COR.fraco, depois: 2 });
    const corpo = k.acompanhamento.map((a) => ({
      irr: pdfTxt(`${a.n ? `Irregularidade ${a.n}` : "Irregularidade"}\n${a.sistema} · ${a.componente}`),
      sit: pdfTxt(a.situacao + (a.proximaParada ? "\nna próxima parada" : "")),
      resp: pdfTxt(a.responsavel || "—"),
      enc: pdfTxt([a.encaminhamento, a.analise ? `Análise: ${a.analise}` : ""].filter(Boolean).join("\n") || "—"),
      forn: pdfTxt(a.fornecedor || "—"),
      os: pdfTxt(a.os || "—"),
    }));
    const tabela = (d, o) => (typeof d.autoTable === "function" ? d.autoTable(o) : globalThis.jspdf_autotable.autoTable(d, o));
    tabela(doc, {
      startY: cur.y,
      margin: { left: PAG.ESQ, right: PAG.DIR, top: PAG.TOPO, bottom: PAG.BAIXO },
      columns: [{ header: "Irregularidade", dataKey: "irr" }, { header: "Situação", dataKey: "sit" }, { header: "Responsável", dataKey: "resp" },
        { header: "Encaminhamento", dataKey: "enc" }, { header: "Fornecedor", dataKey: "forn" }, { header: "OS Protheus", dataKey: "os" }],
      body: corpo, theme: "plain", showHead: "everyPage", rowPageBreak: "avoid",
      styles: { font: "helvetica", fontSize: 8.5, textColor: COR.tinta, cellPadding: { top: 1.8, bottom: 1.8, left: 1.6, right: 1.6 },
        lineColor: COR.regra, lineWidth: { bottom: 0.2 }, valign: "top", overflow: "linebreak" },
      headStyles: { fontStyle: "bold", textColor: COR.navy, fontSize: 8, lineColor: COR.navy, lineWidth: { bottom: 0.4 } },
      columnStyles: { irr: { cellWidth: 42 }, sit: { cellWidth: 27 }, resp: { cellWidth: 24 }, enc: { cellWidth: "auto" }, forn: { cellWidth: 24 }, os: { cellWidth: 20 } },
    });
    cur.y = doc.lastAutoTable.finalY + 2;
  }

  // ── as considerações finais (as do inspetor) e a nota do documento ──
  secao("Considerações finais", 12);
  paragrafo(k.consideracoes || "O inspetor não registrou considerações finais.", { pt: 10, cor: k.consideracoes ? COR.tinta : COR.fraco, depois: 3 });
  const hNota = k.notaFinal.reduce((s, t) => s + linhas(t, LARG, 8).length * alt(8) + 1, 0);
  garantir(hNota + 4);
  cur.y += 2;
  regua(cur.y);
  cur.y += 2.5;
  for (const t of k.notaFinal) paragrafo(t, { pt: 8, cor: COR.muito, depois: 1 });

  // ── o anexo, numa folha à parte no fim: só as fotos que não couberam ao lado do registro ──
  if (k.anexo.length) {
    const gapF = 6, wF = (LARG - gapF) / 2, hF = 64;
    continuacao = null;
    novaPagina();
    secao("Anexo: fotos", hF + 12);
    for (let i = 0; i < k.anexo.length; i += 2) {
      const par = k.anexo.slice(i, i + 2);
      const legs = par.map((fx) => linhas(fx.legenda, wF, 8).slice(0, 3));
      const hLeg = Math.max(...legs.map((l) => l.length)) * alt(8);
      garantir(hF + 2 + hLeg + 4);
      par.forEach((fx, j) => {
        const x = PAG.ESQ + j * (wF + gapF);
        imagem(fx.foto, x, cur.y, wF, hF);
        fonte(8, false, COR.fraco);
        legs[j].forEach((l, n) => doc.text(l, x, cur.y + hF + 1.6 + n * alt(8), { baseline: "top" }));
      });
      cur.y += hF + 2 + hLeg + 5;
    }
  }

  // ── o alto e o pé de cada folha ──
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    if (logo) doc.addImage(logo.dados, "PNG", PAG.ESQ, 8.4, 24, (24 * logo.h) / logo.w, "logo-makro", "FAST");
    else { fonte(11, true, COR.navy); doc.text("MAKRO", PAG.ESQ, 9, { baseline: "top" }); }
    fonte(8, false, COR.fraco);
    doc.text(pdfTxt(p === 1 ? "Gestão MKT · PCM" : `Relatório Técnico de Inspeção · ${k.numero}`), PAG.W - PAG.DIR, 10.2, { baseline: "top", align: "right" });
    regua(16.5);
    regua(PAG.H - 12.5);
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
  if (R.feitaFora(insp)) throw new Error("A inspeção feita fora do sistema não tem relatório gerado aqui: os arquivos dela estão na ficha.");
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

/** Ao abrir as Inspeções: as inspeções que quem entrou concluiu (nos últimos 60 dias, as do site: a feita fora não
 *  tem relatório gerado aqui) sem o relatório pronto saem agora; a revisada depois da última versão (a revisão salva
 *  sem sinal, que subiu sozinha) ganha a versão nova; as que já têm relatório deixam de ocupar o aparelho. Sem sinal,
 *  fica para a próxima. */
export async function retomar() {
  if (!nuvem.autenticado()) return 0;
  const desde = new Date(Date.now() - 60 * 86400e3).toISOString();
  let ls;
  try {
    // `select=*`: a coluna da última revisão (`revisao_em`) só existe com o sql/12
    ls = (await nuvem.rest(`inspecoes_resumo?situacao=eq.concluida&origem=eq.site&registrada_por=eq.${enc(pessoas.nome())}` +
      `&concluida_em=gte.${enc(desde)}&select=*&limit=200`)) || [];
  } catch (e) { return 0; }
  let n = 0;
  for (const l of ls) {
    if (l.relatorio_situacao === "pronto") {
      if (await L.lerRascunho(l.id).catch(() => null)) await esquecerNoAparelho(l.id);
      if (!revisadaDepois(l)) continue;
      try { await gerar(l.id, { versaoNova: true }); n++; } catch (e) {
        if (B.semRede(e.original || e)) break;
      }
      continue;
    }
    if (l.relatorio_situacao === "gerando" && !gerandoParado({ situacao: "gerando", gerado_em: l.relatorio_em })) continue;
    try { await gerar(l.id); n++; } catch (e) {
      if (B.semRede(e.original || e)) break;
    }
  }
  return n;
}

/** A inspeção foi revisada depois da última versão do relatório (a linha da vista `inspecoes_resumo` do 12)? */
export const revisadaDepois = (l) => !!(l && l.revisao_em && l.relatorio_em && Date.parse(l.revisao_em) > Date.parse(l.relatorio_em));

/** O PDF de uma versão, do bucket (privado: baixa com o token de quem pediu). */
export async function baixarPDF(linha) {
  if (!linha || !linha.caminho) throw new Error("Esta versão do relatório ainda não tem arquivo.");
  const b = await nuvem.baixarArquivo(B.BUCKET, linha.caminho).catch((e) => { throw traduzir(e); });
  if (!b) throw new Error("O arquivo do relatório não foi encontrado no banco.");
  return b.type === "application/pdf" ? b : new Blob([b], { type: "application/pdf" });
}
