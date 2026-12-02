// As reprogramações das OS (02/12/2026, pedido do Mateus: "quero poder verificar reprogramações no painel").
//
// O Protheus não guarda a data programada de antes: o "Motivo Repr." da STJ vem sempre vazio, e a P. In. Man. e a
// previsão de mão de obra da STL são trocadas no lugar (estudo com os exports de 11/11 a 01/12/2026: nenhuma OS com
// duas previsões para a mesma pessoa, nenhuma previsão velha que ficasse). O histórico vem do próprio painel: a cada
// atualização com o Protheus, cada corretiva em aberto na versão no ar e na nova é comparada, e o que mudou na data
// programada fica no pacote (D.reprog: [chave, de, para, quando]), que passa de versão em versão. Na primeira
// atualização com isto, o histórico é refeito com as cópias guardadas no bucket (historicoDasCopias).
//
// A data programada de uma OS (dataProgramada): a P. In. Man. quando é diferente da abertura (o Protheus a preenche
// com a abertura; diferente, alguém programou); se não, a primeira previsão de mão de obra da STL fora do dia da
// abertura (a previsão também vem com a abertura quando ninguém escolhe o dia: no pacote de 24/11/2026, a maior parte
// das previsões das corretivas abertas caía no dia da abertura; contada como data, a OS que só ganhou a mão de obra
// apareceria como programada); se nenhuma, a OS não está programada. De uma versão para a seguinte, nas corretivas em
// aberto nas duas (tipoDa):
//   programada — não tinha data e passou a ter;      adiada — a data foi para depois (a reprogramação);
//   antecipada — a data veio para antes;             tirada — tinha data e ficou sem.
// A OS que fechou no intervalo fica de fora: ao encerrar, a data costuma ir para o dia em que o serviço foi feito (no
// estudo, a maior parte das mudanças de data foi isso), e isso não é reprogramar.
// A Dt. Original (a abertura, no painel) também muda: quando a OS programada é reprogramada ou encerrada, o Protheus põe
// nela a P. In. Man. de antes (visto em todas as que mudaram de 12/11 para 16/11). Não atrapalha a conta: a data
// programada nova continua diferente da Dt. Original nova.

import { chaveOS } from "./indicadores.js";

const DIA = 864e5;
const t = (d) => Date.parse(d + "T00:00:00Z");
/** Quantos dias de uma data a outra (AAAA-MM-DD). */
export const diasEntre = (de, ate) => Math.round((t(ate) - t(de)) / DIA);

export const TIPOS = {
  adiada: { rot: "Reprogramada", dica: "a data programada foi para depois" },
  antecipada: { rot: "Antecipada", dica: "a data programada veio para antes" },
  tirada: { rot: "Tirada da programação", dica: "tinha data programada e ficou sem" },
  programada: { rot: "Ganhou data", dica: "não tinha data e passou a ter" },
};

/** A data programada: a P. In. Man. quando é diferente da abertura; se não, a previsão da STL (`prev`, a primeira fora
 *  do dia da abertura); se não, "". A data no dia da abertura é a que o Protheus põe sozinho. */
export const dataProgramada = (abertura, progEm, prev) => (progEm && progEm !== abertura ? progEm : prev && prev !== abertura ? prev : "");

/** O tipo de uma mudança de data programada (de → para). */
export const tipoDa = (de, para) => (!de ? "programada" : !para ? "tirada" : para > de ? "adiada" : "antecipada");

/**
 * As corretivas de um pacote, para comparar: chave → { data, aberta }. `D`: o bloco do painel — a linha de cada OS
 * (D.os: [os, filial, …, abertura (5), situação A/P/F (6), …, tipo C/P (8), …, P. In. Man. (19)]) e as previsões da
 * mão de obra (D.exec: nome → [[índice da OS, horas, horas previstas, prevista para, apontada em]]).
 * `comProg`: o pacote traz a P. In. Man. (sem ela, a data programada não sai inteira: um pacote assim não se compara).
 */
export function retrato(D) {
  const os = (D && Array.isArray(D.os) && D.os) || [];
  // a primeira previsão de cada OS fora do dia da abertura
  const prev = new Map();
  for (const l of Object.values((D && D.exec) || {})) {
    for (const [i, , , p] of l) if (p && os[i] && p !== os[i][5] && (!prev.has(i) || p < prev.get(i))) prev.set(i, p);
  }
  const m = new Map();
  os.forEach((a, i) => {
    if (a[8] !== "C") return;
    m.set(chaveOS(a[1], a[0]), { data: dataProgramada(a[5], a[19] || "", prev.get(i) || ""), aberta: a[6] !== "F" });
  });
  return { m, comProg: os.some((a) => a.length > 19) };
}

/** O que mudou na data programada de um retrato para o seguinte: as corretivas em aberto nos dois. `quando`: a data
 *  do export do segundo. Devolve [[chave, de, para, quando]], na ordem das chaves. */
export function mudancas(antes, agora, quando) {
  const out = [];
  if (!antes || !agora || !antes.comProg || !agora.comProg) return out;
  for (const [k, a] of antes.m) {
    if (!a.aberta) continue;
    const b = agora.m.get(k);
    if (!b || !b.aberta || a.data === b.data) continue;
    out.push([k, a.data, b.data, quando]);
  }
  return out.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

/** O histórico com as mudanças novas, sem repetir uma que já estava (a mesma atualização comparada duas vezes). */
export function juntar(historico, novas) {
  const h = Array.isArray(historico) ? historico : [];
  const vistas = new Set(h.map((e) => e.join("|")));
  return [...h, ...(novas || []).filter((e) => !vistas.has(e.join("|")))];
}

/** O histórico de cada OS: chave → [{ de, para, quando, tipo }], do mais antigo para o mais novo. */
export function porOS(historico) {
  const m = new Map();
  for (const [k, de, para, quando] of Array.isArray(historico) ? historico : []) {
    if (!m.has(k)) m.set(k, []);
    m.get(k).push({ de, para, quando, tipo: tipoDa(de, para) });
  }
  for (const l of m.values()) l.sort((a, b) => a.quando.localeCompare(b.quando));
  return m;
}

/** O caminho da data de uma OS, para a lista: "06/10 → 13/11 → 18/11" (só se ela foi mexida depois de programada:
 *  adiada, antecipada ou tirada); sem isso, "". `br`: a data AAAA-MM-DD → DD/MM. */
export function trilha(eventos, br) {
  const l = eventos || [];
  if (!l.some((e) => e.tipo !== "programada")) return "";
  const datas = [];
  for (const e of l) {
    if (!datas.length && e.de) datas.push(e.de);
    if (!datas.length || datas[datas.length - 1] !== e.para) datas.push(e.para);
  }
  return datas.map((d) => (d ? br(d) : "sem data")).join(" → ");
}

/**
 * As mudanças de um período, pelo dia do export em que apareceram (`de` a `ate`), das OS em `chaves` (as da tela,
 * com os filtros; null = todas): as OS de cada tipo (Set de chaves); nas adiadas, quantos adiamentos, a soma e a
 * média dos dias que a data andou, e quantas OS foram adiadas mais de uma vez no período.
 */
export function doPeriodo(historico, { de, ate, chaves = null }) {
  const x = { programada: new Set(), adiada: new Set(), antecipada: new Set(), tirada: new Set(), adiamentos: 0, diasAdiados: 0, maisDeUma: 0, mediaDias: null };
  const vezes = new Map();
  for (const [k, d, p, q] of Array.isArray(historico) ? historico : []) {
    if (q < de || q > ate || (chaves && !chaves.has(k))) continue;
    const tp = tipoDa(d, p);
    x[tp].add(k);
    if (tp === "adiada") { x.adiamentos++; x.diasAdiados += diasEntre(d, p); vezes.set(k, (vezes.get(k) || 0) + 1); }
  }
  x.maisDeUma = [...vezes.values()].filter((n) => n > 1).length;
  x.mediaDias = x.adiamentos ? x.diasAdiados / x.adiamentos : null;
  return x;
}

/**
 * O histórico refeito com as cópias guardadas (a primeira atualização com as reprogramações): `copias` em ordem
 * ([{ base, … }], uma por dia de export), `baixar(c)` → o pacote ({ D } ou o próprio D). Compara cada uma com a
 * anterior; a que não baixou (ou não é um pacote) fica de fora, e a seguinte compara com a última que baixou; a sem a
 * P. In. Man. (`semProg`) também fica de fora. Devolve { historico, desde, ate, ultimo, lidas, falhas, semProg }:
 * `desde`, o dia da primeira cópia comparada (o histórico vê o que mudou depois dela); `ate` e `ultimo`, o dia e o
 * retrato da última; `lidas`, quantas entraram na conta.
 */
export async function historicoDasCopias(copias, baixar, { aoAndar = () => {} } = {}) {
  let ant = null, desde = "", ate = "", lidas = 0, falhas = 0, semProg = 0;
  const historico = [];
  for (let i = 0; i < copias.length; i++) {
    aoAndar(i + 1, copias.length);
    let p = null;
    try { p = await baixar(copias[i]); } catch (e) { p = null; }
    const D = p && (p.D || (Array.isArray(p.os) ? p : null));
    if (!D || !Array.isArray(D.os)) { falhas++; continue; }
    const r = retrato(D);
    if (!r.comProg) { semProg++; continue; }
    const dia = D.base || copias[i].base || "";
    if (ant) historico.push(...mudancas(ant, r, dia));
    else desde = dia;
    ant = r; ate = dia; lidas++;
  }
  return { historico, desde, ate, ultimo: ant, lidas, falhas, semProg };
}

/**
 * O histórico que vai na versão nova: o da versão no ar (`antes`, o D aberto) mais o que mudou dela para a nova (`D`).
 * Sem histórico na versão no ar (a primeira atualização com isto, ou depois de voltar a uma versão de antes dele), ele
 * é refeito com `refazer()`: o historicoDasCopias das cópias guardadas (null se não deu), e a última delas se liga à
 * versão no ar (a mesma, quase sempre: nada muda). O export mais velho que o da versão no ar não compara.
 * Devolve { historico, desde, novas, refeito }: `novas`, as mudanças desta atualização; `refeito`, o que refazer() deu.
 */
export async function paraAVersaoNova(antes, D, refazer = async () => null) {
  if (!antes || !Array.isArray(antes.os)) return { historico: [], desde: (D && D.base) || "", novas: [], refeito: null };
  const rAntes = retrato(antes);
  let historico = Array.isArray(antes.reprog) ? antes.reprog : null, desde = historico ? antes.reprog_desde || "" : "", refeito = null;
  if (!historico) {
    let h = null;
    try { h = await refazer(); } catch (e) { h = null; }
    refeito = h || { historico: [], desde: "", ate: "", ultimo: null, lidas: 0, falhas: 0, semProg: 0, falhou: true };
    const elo = refeito.ultimo && refeito.ate <= antes.base ? mudancas(refeito.ultimo, rAntes, antes.base) : [];
    historico = [...refeito.historico, ...elo];
    desde = refeito.ultimo ? refeito.desde : "";
  }
  const novas = D.base >= antes.base ? mudancas(rAntes, retrato(D), D.base) : [];
  return { historico: juntar(historico, novas), desde: desde || (rAntes.comProg ? antes.base : D.base), novas, refeito };
}
