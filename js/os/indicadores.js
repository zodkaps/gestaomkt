// Os indicadores de PCM do painel de OS (09/11/2026; revisão de 11/11/2026).
//
// Só contas, sem tela: recebem as OS já montadas pelo painel (js/os/painel.js
// — `abertura`, `sit`, `fim`, `fimReal`, `dias`, `tipo`, `classe`, `grupo`,
// `progEm`, `liberada`, `horas`, `prevEstado`, `lancDepois`) e um período, e
// devolvem os números. Ficam aqui, separados, para o teste (testes/rodar.js)
// conferir cada fórmula com dado inventado — e para a fórmula escrita no
// cartão ser a mesma que a conta.
//
// A regra de toda conta de carteira (revisão de 11/11/2026), igual em todas as abas:
//   - a OS ENTRA na carteira no dia da abertura (Dt. Original);
//   - SAI no dia do fim da manutenção (R. Fim Man.) da OS encerrada (Término = Sim) —
//     mas nunca antes de entrar: a OS lançada no Protheus depois do serviço (o fim
//     antes da abertura) entra e sai no dia da abertura (`saidaDe`);
//   - está EM ABERTO num dia quem entrou até ele e não saiu até ele (`emAberto`);
//   - num período: backlog inicial (em aberto na véspera) + entradas − saídas =
//     backlog final (em aberto no último dia com dado). `movimento` confere a
//     conta e devolve a diferença — que só não é zero se um dado vier torto.
// O que não tem data não entra em conta nenhuma: aparece na auditoria.
// Nada aqui inventa meta: o número e a regra; quem decide se está bom é o PCM.

const DIA = 864e5;
// (30/12/2026, a etapa 14) a data em texto e em milissegundos, convertida uma vez só: o painel converte as mesmas datas
// milhares de vezes a cada desenho (cada OS em cada semana da série), e o Date.parse e o toISOString pesavam na troca de
// aba. As datas são poucas (os dias de alguns anos); passando de 50 mil, a guarda recomeça.
const guardado = (m, k, f) => { let v = m.get(k); if (v === undefined) { if (m.size > 5e4) m.clear(); v = f(k); m.set(k, v); } return v; };
const MS_DE = new Map(), ISO_DE = new Map(), SEG_DE = new Map();
// a ordem do português com os números em ordem de número (F-2 antes de F-10), num comparador feito uma vez
const PT_NUM = new Intl.Collator("pt", { numeric: true }).compare;
const t = (iso) => guardado(MS_DE, iso, (s) => Date.parse(s + "T00:00:00Z"));
const iso = (ms) => guardado(ISO_DE, ms, (n) => new Date(n).toISOString().slice(0, 10));
/** O dia anterior (AAAA-MM-DD). */
export const diaAntes = (d) => iso(t(d) - DIA);
/** O domingo da semana (segunda a domingo) de um dia. */
export const domingoDe = (d) => iso(t(d) + ((7 - new Date(t(d)).getUTCDay()) % 7) * DIA);

export function mediana(v) {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const media = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);
const fracao = (n, d) => (d ? n / d : null);

/** Quantos dias tem o período, contando até a data do export (o futuro não conta). */
export function diasDe({ desde, ate, base }) {
  const fim = ate < base ? ate : base;
  return Math.max(0, Math.round((t(fim) - t(desde)) / DIA) + 1);
}

/** O período para comparar: o de mesmo tamanho logo antes. A semana (`unidade: "semana"`) compara com a
 *  semana anterior nos mesmos dias; o mês, com o mês anterior nos mesmos dias (até o fim dele). */
export function anterior({ desde, ate, base, unidade = "" }) {
  const fim = ate < base ? ate : base;
  const n = Math.round((t(fim) - t(desde)) / DIA) + 1;
  if (unidade === "semana") return { desde: iso(t(desde) - 7 * DIA), ate: iso(t(fim) - 7 * DIA), base };
  if (unidade === "mes") {
    const a = Number(desde.slice(0, 4)), m = Number(desde.slice(5, 7));
    const de = m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, "0")}-01`;
    const ultimo = iso(Date.UTC(Number(de.slice(0, 4)), Number(de.slice(5, 7)), 0)), ate2 = iso(t(de) + (n - 1) * DIA);
    return { desde: de, ate: ate2 > ultimo ? ultimo : ate2, base };
  }
  return { desde: iso(t(desde) - n * DIA), ate: iso(t(desde) - DIA), base };
}

/** O dia em que a OS saiu da carteira: o fim da manutenção da encerrada, mas nunca antes da abertura
 *  (a lançada depois do serviço sai no dia em que entrou). Em aberto, ou encerrada sem data: "". */
export const saidaDe = (o) => (o.sit === "F" && o.fim ? (o.abertura && o.fim < o.abertura ? o.abertura : o.fim) : "");

/** O dia em que o serviço terminou (19/11/2026): a saída da encerrada; da aberta, o fim real da manutenção
 *  lançado na STL. Sem nenhum dos dois: "". A mesma régua da programação e da aderência pelo plano. */
export const terminouEm = (o) => (o.sit === "F" ? saidaDe(o) : o.fimReal || "");

/** A OS em aberto com a data de abertura depois da data do export (24/11/2026): está aberta no Protheus, mas pela regra
 *  da carteira só entra no backlog no dia da abertura (um "Dt. Original" posto para a frente). Não muda conta
 *  nenhuma: é o aviso quando "Abertas agora" fica maior que o backlog do dia. */
export const abreDepois = (o, base) => o.sit !== "F" && !!o.abertura && o.abertura > base;

/** Em aberto no fim do dia `d`: entrou até ele e não saiu até ele. */
export const emAberto = (o, d) => !!o.abertura && o.abertura <= d && !(o.sit === "F" && (!o.fim || saidaDe(o) <= d));

/**
 * O movimento da carteira num período (11/11/2026). `de`–`ate`: o período; `base`: a data do export (o
 * que vem depois dela não tem dado, e o período para nela). Devolve:
 *   inicial  — em aberto na véspera do período;
 *   entradas — abertas no período (as que seguem abertas: `novasAbertas`; as que já saíram: `saidasNovas`);
 *   saidas   — encerradas no período: as que já estavam na carteira (`saidasAntigas`) e as que entraram e
 *              saíram nele (`saidasNovas`); `lancadasDepois` delas tinham o fim antes da abertura;
 *   final    — em aberto no último dia (`antigasAbertas` + `novasAbertas`);
 *   esperado = inicial + entradas − saidas, e `diferenca` = final − esperado (a conferência).
 * As OS sem data de abertura e as encerradas sem data de fim não entram: vêm contadas à parte.
 */
export function movimento(todas, { de, ate, base }) {
  const fim = ate < base ? ate : base, vespera = diaAntes(de);
  const x = { de, ate: fim, vespera, inicial: 0, entradas: 0, saidas: 0, saidasAntigas: 0, saidasNovas: 0, lancadasDepois: 0,
    final: 0, antigasAbertas: 0, novasAbertas: 0, semAbertura: 0, semFim: 0, divergentes: [] };
  for (const o of todas) {
    if (!o.abertura) { x.semAbertura++; continue; }
    if (o.sit === "F" && !o.fim) { x.semFim++; continue; }
    if (o.abertura > fim) continue;
    const s = saidaDe(o), entrou = o.abertura >= de;
    if (emAberto(o, vespera)) x.inicial++;
    if (entrou) x.entradas++;
    if (s && s >= de && s <= fim) {
      x.saidas++;
      if (entrou) x.saidasNovas++; else x.saidasAntigas++;
      if (o.fim < o.abertura) x.lancadasDepois++;
    }
    const fica = emAberto(o, fim);
    if (fica) { x.final++; if (entrou) x.novasAbertas++; else x.antigasAbertas++; }
    // cada OS: estava + entrou − saiu = fica. Se não, a conta dela não fecha — e a OS vai para a lista
    if ((emAberto(o, vespera) ? 1 : 0) + (entrou ? 1 : 0) - (s && s >= de && s <= fim ? 1 : 0) !== (fica ? 1 : 0)) x.divergentes.push(o);
  }
  x.esperado = x.inicial + x.entradas - x.saidas;
  x.diferenca = x.final - x.esperado;
  x.saldo = x.entradas - x.saidas;
  x.variacao = x.final - x.inicial;
  x.variacaoPct = fracao(x.variacao, x.inicial);
  x.taxaEncerramento = fracao(x.saidas, x.entradas);
  return x;
}

/**
 * Os indicadores de um período. `todas`: as OS com os filtros (menos o período).
 * Cada número vem com o que entrou na conta, para o cartão dizer "x de y".
 */
export function indicadores(todas, { desde, ate, base, ic = null }) {
  const ateReal = ate < base ? ate : base;
  const no = (d) => !!d && d >= desde && d <= ateReal;
  const mov = movimento(todas, { de: desde, ate, base });
  const abertas = todas.filter((o) => o.sit !== "F");                      // hoje: idade, executante, previsão
  const fechadas = todas.filter((o) => o.sit === "F" && no(saidaDe(o)));
  const entraram = todas.filter((o) => no(o.abertura));
  const semanas = diasDe({ desde, ate, base }) / 7;

  // carteira e ritmo: a carteira é a do fim do período (a de hoje, se o período chega até hoje)
  const ritmo = semanas ? fechadas.length / semanas : null;                 // fechadas por semana
  const backlogSemanas = ritmo ? mov.final / ritmo : null;                   // semanas para zerar no ritmo do período
  const atendimento = fracao(fechadas.length, entraram.length);              // fechadas ÷ entraram

  // prazo
  const diasF = fechadas.map((o) => o.dias).filter((d) => d != null);
  const ate7 = diasF.filter((d) => d <= 7).length;
  const diasA = abertas.map((o) => o.dias).filter((d) => d != null);
  const v90 = diasA.filter((d) => d > 90).length;
  // aderência (21/12/2026): a mesma conta da tela, semana a semana (`aderenciaDasSemanas`). Antes daqui saía a conta
  // antiga (só a data da STJ, encerrada até o domingo) e a tela trocava pela certa; agora a função já dá a certa
  const ader = aderenciaDasSemanas(todas, { de: desde, ate: ateReal, base, ic });
  const equipe = abertas.filter((o) => o.grupo === "I");
  const vencidas = equipe.filter((o) => o.prevEstado === "vencida").length;

  // planejamento e mão de obra
  const progP = fechadas.filter((o) => o.classe === "P").length, progN = fechadas.filter((o) => o.classe === "N").length;
  const comExec = abertas.filter((o) => o.grupo !== "S").length;
  const liberadas = todas.filter((o) => no(o.liberada) && o.abertura && o.liberada >= o.abertura);
  const esperaLib = liberadas.map((o) => Math.round((t(o.liberada) - t(o.abertura)) / DIA));
  const horas = fechadas.reduce((s, o) => s + (o.horas || 0), 0);
  const comHoras = fechadas.filter((o) => o.horas > 0);
  const depois = fechadas.filter((o) => o.lancDepois > 0).length;

  return {
    periodo: { desde, ate: ateReal, dias: diasDe({ desde, ate, base }), semanas },
    carteira: mov.final, noComeco: mov.inicial, aguardando: abertas.filter((o) => o.sit === "P").length,
    fechadas: fechadas.length, entraram: entraram.length, saldo: entraram.length - fechadas.length,
    ritmo, backlogSemanas, atendimento,
    tempoMediana: mediana(diasF), tempoMedia: media(diasF), ate7: fracao(ate7, diasF.length), nAte7: ate7,
    // (01/12/2026) a média ao lado da mediana: é o número da planilha "Carteira dos equipamentos" dos colegas
    // ("média de idade da carteira"); as mesmas OS da mediana
    idadeMediana: mediana(diasA), idadeMedia: media(diasA), mais90: fracao(v90, diasA.length), nMais90: v90,
    aderencia: ader.aderencia, cumpridas: ader.cumpridas, programadas: ader.conta, aderSem: ader,
    vencida: fracao(vencidas, equipe.length), nVencidas: vencidas, nEquipe: equipe.length,
    programado: fracao(progP, progP + progN), nProgP: progP, nProgN: progN,
    cobertura: fracao(comExec, abertas.length), nComExec: comExec,
    esperaLiberacao: mediana(esperaLib), nLiberadas: liberadas.length,
    horas: Math.round(horas * 10) / 10, horasPorOS: comHoras.length ? Math.round((horas / comHoras.length) * 10) / 10 : null,
    abertasDepois: fracao(depois, fechadas.length), nDepois: depois,
  };
}

/** A idade da carteira por frota (01/12/2026, o gráfico "Idade da Carteira de OS por Frota" da planilha dos
 *  colegas): das OS em aberto de cada frota, quantas em cada faixa — a `faixa` da OS: f0 até 30 dias, f1 de 31 a
 *  60, f2 de 61 a 90, f3 mais de 90 —, a idade média e a da mais antiga (em dias). A finalizada e a sem idade não
 *  entram. Ordem: as com mais OS de mais de 60 dias primeiro (como a planilha), depois as de mais de 90, depois
 *  o total. */
export function idadePorFrota(lista) {
  const m = new Map();
  for (const o of lista) {
    if (o.sit === "F" || !(o.faixa >= 0 && o.faixa <= 3) || o.dias == null) continue;
    const x = m.get(o.frota) || { frota: o.frota, f0: 0, f1: 0, f2: 0, f3: 0, n: 0, soma: 0, max: 0 };
    x["f" + o.faixa]++;
    x.n++;
    x.soma += o.dias;
    if (o.dias > x.max) x.max = o.dias;
    m.set(o.frota, x);
  }
  return [...m.values()].map(({ soma, ...x }) => ({ ...x, mais60: x.f2 + x.f3, media: soma / x.n }))
    .sort((a, b) => b.mais60 - a.mais60 || b.f3 - a.f3 || b.n - a.n || PT_NUM(String(a.frota), String(b.frota)));
}

/**
 * A carteira de cada frota (30/12/2026, a etapa 10: a aba Frotas começa por ela). Das abertas de hoje (Liberada ou Não
 * liberada; a encerrada fica fora): as liberadas (A) e as não liberadas (P), as sem data programada (`datasProgramadas`
 * vazia: a mesma conta do "A programar"), as sem executante (o grupo S: ninguém da equipe nem terceiro na OS), as faixas
 * de idade (f0 até 30 dias, f1 31 a 60, f2 61 a 90, f3 mais de 90, como a `idadePorFrota`; a de data futura não tem
 * faixa) e a idade da mais antiga, em dias. Uma linha por frota com aberta, das mais abertas para as menos.
 */
export function carteiraPorFrota(lista) {
  const m = new Map();
  for (const o of lista) {
    if (o.sit !== "A" && o.sit !== "P") continue;
    const x = m.get(o.frota) || { frota: o.frota, A: 0, P: 0, semData: 0, semExec: 0, f0: 0, f1: 0, f2: 0, f3: 0, max: 0 };
    x[o.sit]++;
    if (!datasProgramadas(o).length) x.semData++;
    if (o.grupo === "S") x.semExec++;
    if (o.faixa >= 0 && o.faixa <= 3) x["f" + o.faixa]++;
    if (o.dias != null && o.dias > x.max) x.max = o.dias;
    m.set(o.frota, x);
  }
  return [...m.values()].sort((a, b) => b.A + b.P - (a.A + a.P) || PT_NUM(String(a.frota), String(b.frota)));
}

/** Por semana (ou mês, ou dia): o tempo para fechar e a aderência de cada pedaço do período (a aderência pela
 *  mesma conta dos Indicadores, `aderenciaDasSemanas`: as semanas que começam no pedaço e já acabaram). */
export function porBalde(todas, baldes, base, ic = null) {
  return baldes.map((b) => {
    const fechou = todas.filter((o) => { const s = saidaDe(o); return s && s >= b.de && s <= b.ate; }).map((o) => o.dias).filter((d) => d != null);
    const ad = aderenciaDasSemanas(todas, { de: b.de, ate: b.ate < base ? b.ate : base, base, ic });
    return { ...b, fechadas: fechou.length, tempo: mediana(fechou), programadas: ad.conta, cumpridas: ad.cumpridas, aderencia: ad.aderencia };
  });
}

/** Desde quando a data no dia da abertura deixa de programar a OS (02/12/2026, pedido do Mateus: "a data de abertura
 *  não deve contar como programação" — mas só da semana passada, a de 23/11/2026, em diante: antes a programação não
 *  marcava a data no calendário, e a OS executada ficava com a data da abertura). As semanas de antes ficam com a conta
 *  de antes. A data no dia da abertura é a que o Protheus põe quando ninguém escolhe o dia, na P. In. Man. e na
 *  previsão da STL (no pacote de 24/11/2026, a maior parte das previsões das corretivas abertas). */
export const ABERTURA_NAO_PROGRAMA_DESDE = "2026-11-23";

/** O dia da abertura para essa regra (29/12/2026): a Dt. Original ou, se a OS foi liberada antes dela, o dia da
 *  liberação. O Protheus muda a Dt. Original quando a OS programada é reprogramada ou encerrada — põe nela a data
 *  programada de antes —, e a OS feita no dia programado ficava com a data programada no "dia da abertura" e saía da
 *  programação, virando extra programação. A liberação não muda, e nenhuma OS se libera antes de abrir: liberada antes
 *  da Dt. Original é a Dt. Original mudada. Só para esta regra: a carteira continua pela Dt. Original (`saidaDe`). */
export const aberturaDaRegra = (o) => (o.liberada && o.abertura && o.liberada < o.abertura ? o.liberada : o.abertura || "");

/** A data `d` programa a OS aberta em `abertura` (a da regra: `aberturaDaRegra`)? Sim, se não é o dia da abertura — ou
 *  se é de antes de 23/11/2026, ou se a OS é da categoria Programada (`classe` "P"; 29/12/2026, escolha do Mateus: quem
 *  abre a OS como Programada para o próprio dia programou; a Emergencial aberta e feita no dia continua extra
 *  programação). */
export const dataProgramaOS = (d, abertura, classe = "") => !!d && (d !== abertura || d < ABERTURA_NAO_PROGRAMA_DESDE || classe === "P");

/** A data `d` programa a OS `o`? A regra de cima com a abertura da regra e a categoria da OS. Conta nova usa esta. */
export const programaAOS = (o, d) => dataProgramaOS(d, aberturaDaRegra(o), o.classe);

/** A data programada da STJ: a P. In. Man., se ela programa a OS (`programaAOS`). */
export const progEmReal = (o) => (programaAOS(o, o.progEm) ? o.progEm : "");

/** As datas que programam a OS: a P. In. Man. (`progEmReal`) e as previsões (PLAN) de mão de obra da STL (`prevs`: as
 *  datas previstas de cada pessoa na OS) — as que programam (`programaAOS`). */
const contarDatas = (o) => [progEmReal(o), ...(o.prevs || []).filter((d) => programaAOS(o, d))].filter(Boolean);
const DATAS_FIXAS = new WeakMap();
export const datasProgramadas = (o) => DATAS_FIXAS.get(o) || contarDatas(o);
/** (30/12/2026, a etapa 14) Guarda as datas que programam cada OS da lista (`datasProgramadas`), contadas uma vez: o painel
 *  conta a mesma OS em cada semana da série, a cada desenho. Só para as OS que não mudam depois de montadas (as do pacote,
 *  no painel); as outras (os testes, as cópias guardadas) contam a cada vez, como antes. A lista guardada não muda. */
export function fixarDatasProgramadas(lista) {
  for (const o of lista) DATAS_FIXAS.set(o, Object.freeze(contarDatas(o)));
}

/** A data que programa a OS, para mostrar (02/12/2026: na lista, a OS programada pela STL parecia sem data): a da STJ
 *  (`progEmReal`) ou, sem ela, a primeira previsão da STL que programa (`daSTL`). Com `de` e `ate`, a primeira delas
 *  dentro do período, se houver. { data, daSTL } */
export function dataProgramadaDe(o, { de = "", ate = "" } = {}) {
  const stj = progEmReal(o);
  const stl = (o.prevs || []).filter((d) => programaAOS(o, d)).sort();
  if (de && ate) {
    if (stj && stj >= de && stj <= ate) return { data: stj, daSTL: false };
    const d = stl.find((x) => x >= de && x <= ate);
    if (d) return { data: d, daSTL: true };
  }
  return stj ? { data: stj, daSTL: false } : { data: stl[0] || "", daSTL: !!stl[0] };
}

/** Programada (11/11/2026, pedido do Mateus): tem a data programada (P. In. Man. ou, desde 19/11/2026, uma
 *  previsão da STL; desde 02/12/2026, no dia da abertura só antes de 23/11 ou, desde 29/12/2026, na categoria
 *  Programada: `datasProgramadas`) e quem execute — alguém
 *  da equipe ou terceiro na STL. A OS sem executante (grupo "S") não conta como programada em conta nenhuma: é
 *  contada à parte (`semExec`) e, se for encerrada no período, é extra programação. */
export const contaComoProgramada = (o) => datasProgramadas(o).length > 0 && o.grupo !== "S";

/** A OS tem data programada no período (19/11/2026, escolha do Mateus): a data programada da STJ (P. In. Man.) ou a
 *  de uma previsão (PLAN) de mão de obra na STL. Na Makro a programação entra quase toda pela STL. A data no dia da
 *  abertura não programa da semana de 23/11/2026 em diante (02/12/2026, pedido do Mateus): `datasProgramadas`. */
export const programadaEntre = (o, de, ate) => datasProgramadas(o).some((d) => d >= de && d <= ate);

/** Programadas × finalizadas de um período (10/11/2026; 11/11/2026): `{ de, ate, fechAte? }`.
 *  Programadas: a data programada (P. In. Man. ou previsão da STL: `programadaEntre`) dentro do período e com
 *  executante. Delas:
 *    executadas — terminaram dentro do período (19/11/2026, pedido do Mateus; `terminouEm` até `fechAte`):
 *                 as encerradas nele e as abertas com o fim real lançado nele (`execAbertas`: serviço feito,
 *                 OS ainda não encerrada no Protheus);
 *    encerradas — Término = Sim: as no prazo (fim até `fechAte`, que é o `ate` — ou o domingo, na semana
 *                 cortada pelo fim do mês) e as depois; `ab`: as que seguem abertas.
 *  A que já tinha terminado antes do período (o fim lançado depois, com a data de antes) fica fora da conta,
 *  à parte (`antes`), como na aderência pelo plano de segunda: não foi programada e feita nele.
 *  Finalizadas no período: todas as que saíram da carteira nele (`saidaDe`) — as da programação dele e as
 *  extra programação (programadas para outro período, ou sem data programada).
 */
export function progFin(lista, { de, ate, fechAte = ate, ic = null }) {
  const x = { n: 0, prazo: 0, depois: 0, ab: 0, exec: 0, execAbertas: 0, antes: 0, fin: 0, finProg: 0, finFora: 0, semExec: 0 };
  for (const o of lista) {
    // (02/12/2026) nas semanas congeladas (`ic`), quem estava programado nelas; no resto, as datas de hoje (noPeriodo)
    const r = noPeriodo(o, de, ate, ic), naData = r.prog || r.sem, prog = r.prog;
    if (naData && !prog) x.semExec++;
    const f = prog ? terminouEm(o) : "";
    if (prog && f && f < de) x.antes++;
    else if (prog) {
      x.n++;
      const noPeriodo = !!f && f <= fechAte;
      if (o.sit !== "F") { x.ab++; if (o.fimReal && noPeriodo) { x.exec++; x.execAbertas++; } }
      else if (noPeriodo) { x.exec++; x.prazo++; }
      else x.depois++;
    }
    const s = saidaDe(o);
    if (s && s >= de && s <= ate) {
      x.fin++;
      if (prog) x.finProg++; else x.finFora++;
    }
  }
  return x;
}

/** A aderência de um período (19/11/2026, pedido do Mateus; 21/12/2026: a conta saiu da tela e mora aqui): a soma das
 *  semanas que começam no período e já acabaram (o domingo antes de `base`, a data do export) — em cada uma, das
 *  programadas para ela (`progFin`, com as semanas congeladas `ic`), as que terminaram dentro dela. É a conta do gráfico
 *  da Programação, semana a semana: { semanas, conta, cumpridas, aderencia }. */
export function aderenciaDasSemanas(lista, { de, ate, base, ic = null }) {
  const x = { semanas: 0, conta: 0, cumpridas: 0, aderencia: null };
  for (let seg = segundaDe(de) < de ? iso(t(segundaDe(de)) + 7 * DIA) : de; seg <= ate; seg = iso(t(seg) + 7 * DIA)) {
    const dom = iso(t(seg) + 6 * DIA);
    if (dom >= base) break;          // só as semanas que já acabaram
    const w = progFin(lista, { de: seg, ate: dom, ic });
    x.semanas++; x.cumpridas += w.exec; x.conta += w.n;
  }
  x.aderencia = fracao(x.cumpridas, x.conta);
  return x;
}

// ── as atualizações do Protheus (11/11/2026) ─────────────────────────────────
// Cada atualização grava uma cópia do dia no bucket (dias/AAAA-MM-DD.json.gz). Aqui, as contas para
// comparar duas delas. Trabalham com o bloco D do painel (D.os: as listas de js/os/montar.js).

/** A chave de uma OS: filial e número sem os zeros da frente (a mesma do js/os/montar.js). */
const semZeros = (s) => String(s ?? "").trim().replace(/^0+(?=\d)/, "");
export const chaveOS = (filial, os) => semZeros(filial) + "|" + semZeros(os);

/** As OS de um bloco D, só o que a conferência usa: chave "filial|OS" → { os, filial, frota, sit, abertura, fim }. */
export function osDoBloco(D) {
  const m = new Map();
  for (const a of D.os) m.set(chaveOS(a[1], a[0]), { os: a[0], filial: a[1], frota: a[2], sit: a[6], abertura: a[5], fim: a[7] });
  return m;
}

/**
 * De uma atualização (A) para outra mais nova (B): a carteira em aberto em cada uma e o que a fez mudar.
 *   backlogB = backlogA + novas (em aberto em B, não estavam em A) + reabertas (encerradas em A, em aberto em B)
 *              − encerradas (em aberto em A, encerradas em B) − canceladas − sumiram (em aberto em A, fora de B)
 * Cada OS conta uma vez e a soma fecha por construção: a `diferenca` só não é zero se a conta tiver erro.
 * Canceladas só se distinguem das que sumiram quando B traz a lista delas (D.canceladas, desde 11/11/2026).
 * Também: as que mudaram de situação sem sair da carteira (liberadas; voltaram a aguardar), as que mudaram
 * de data, as novas que já entraram encerradas e as novas com abertura antiga (incluídas com data de antes).
 */
export function compararAtualizacoes(A, B) {
  const a = osDoBloco(A), b = osDoBloco(B);
  const canc = new Set((B.canceladas || []).map((c) => chaveOS(c[1], c[0])));
  const aberta = (o) => o.sit !== "F";
  const r = { baseA: A.base, baseB: B.base, totalA: a.size, totalB: b.size, backlogA: 0, backlogB: 0,
    novas: [], novasEncerradas: [], reabertas: [], encerradas: [], canceladas: [], sumiram: [], sumiramEncerradas: [],
    liberadas: [], voltaramAguardar: [], datasMudaram: [] };
  for (const [k, x] of a) {
    if (aberta(x)) r.backlogA++;
    const y = b.get(k);
    if (!y) { (aberta(x) ? (canc.has(k) ? r.canceladas : r.sumiram) : r.sumiramEncerradas).push(x); continue; }
    if (aberta(x) && !aberta(y)) r.encerradas.push(y);
    else if (!aberta(x) && aberta(y)) r.reabertas.push(y);
    else if (aberta(x) && x.sit !== y.sit) (y.sit === "A" ? r.liberadas : r.voltaramAguardar).push(y);
    if (x.abertura !== y.abertura || (x.fim && y.fim && x.fim !== y.fim)) r.datasMudaram.push({ ...y, antes: { abertura: x.abertura, fim: x.fim } });
  }
  for (const [k, y] of b) {
    if (aberta(y)) r.backlogB++;
    if (!a.has(k)) (aberta(y) ? r.novas : r.novasEncerradas).push(y);
  }
  r.novasAntigas = r.novas.filter((o) => o.abertura && o.abertura < A.base);
  r.esperado = r.backlogA + r.novas.length + r.reabertas.length - r.encerradas.length - r.canceladas.length - r.sumiram.length;
  r.diferenca = r.backlogB - r.esperado;
  r.variacao = r.backlogB - r.backlogA;
  return r;
}

/**
 * O backlog que a atualização X registrou no dia dela × o backlog daquele mesmo dia refeito hoje (com H, a
 * atualização mais nova). A diferença é o que mudou depois com data de antes, OS por OS:
 *   saíram (estavam em aberto em X, não no refeito): encerradas no próprio dia, depois do export;
 *     encerradas com data de fim anterior ao dia (lançadas depois); sumiram do export (canceladas ou
 *     excluídas); outras (a data de abertura mudou);
 *   entraram (no refeito, não em X): abertas no próprio dia, depois do export; incluídas depois com
 *     abertura anterior; reabertas; outras (a data de abertura mudou).
 * registrado − saíram + entraram = reconstruído, sempre: cada OS cai em um lado só.
 */
export function registradoReconstruido(X, H) {
  const dia = X.base, x = osDoBloco(X), h = osDoBloco(H);
  const regX = new Set(), recX = new Set();
  for (const [k, o] of x) if (emAberto(o, dia)) regX.add(k);
  for (const [k, o] of h) if (emAberto(o, dia)) recX.add(k);
  const r = { dia, baseH: H.base, registrado: regX.size, reconstruido: recX.size,
    encerradasNoDia: [], encerradasAntes: [], sumiram: [], saiuOutras: [], abertasNoDia: [], incluidasAntes: [], reabertas: [], entrouOutras: [] };
  for (const k of regX) {
    if (recX.has(k)) continue;
    const o = h.get(k);
    if (!o) r.sumiram.push(x.get(k));
    else if (o.sit === "F" && saidaDe(o) && saidaDe(o) <= dia) (saidaDe(o) === dia ? r.encerradasNoDia : r.encerradasAntes).push(o);
    else r.saiuOutras.push(o);
  }
  for (const k of recX) {
    if (regX.has(k)) continue;
    const o = h.get(k), ox = x.get(k);
    if (!ox) (o.abertura === dia ? r.abertasNoDia : r.incluidasAntes).push(o);
    else if (ox.sit === "F") r.reabertas.push(o);
    else r.entrouOutras.push(o);
  }
  r.saiu = r.encerradasNoDia.length + r.encerradasAntes.length + r.sumiram.length + r.saiuOutras.length;
  r.entrou = r.abertasNoDia.length + r.incluidasAntes.length + r.reabertas.length + r.entrouOutras.length;
  r.diferenca = r.reconstruido - r.registrado;
  return r;
}

// ── a Dt. Original de cópia em cópia (21/12/2026, a etapa 2 da auditoria) ─────────────────────────────────────
// A Dt. Original da STJ é a "abertura" do painel, e o Protheus a muda: quando a OS programada é reprogramada ou
// encerrada, ele põe nela a P. In. Man. de antes (o estudo das reprogramações, 02/12/2026). A idade, as OS novas do
// período e o backlog refeito dependem dela. Aqui só se conta, para o Mateus decidir a regra: as cópias guardadas
// (uma por dia de export), em ordem; de cada corretiva, a Dt. Original da última vez em que foi vista; e o que mudou.
// Nenhum número do painel muda com isto. Só aparece o que mudou entre duas cópias: o que mudou antes da primeira, ou
// mudou e voltou entre duas, não. As preventivas ficam de fora, como na carteira.

/** As corretivas de um pacote, para seguir a Dt. Original: chave → [abertura, situação A/P/F, P. In. Man., fim]. A
 *  P. In. Man. é null quando o pacote não a traz (os de antes dela). Da linha, só o que a conta usa: a coluna de quem
 *  abriu (o CPF) nunca é lida. */
export function retratoDaAbertura(D) {
  const m = new Map();
  for (const a of (D && Array.isArray(D.os) ? D.os : [])) {
    if (a[8] !== "P") m.set(chaveOS(a[1], a[0]), [a[5] || "", a[6], a.length > 19 ? a[19] || "" : null, a[7] || ""]);
  }
  return m;
}

/** O rastro vazio: `visto` (a última linha vista de cada OS), `primeira` (chave → [a primeira Dt. Original vista, o
 *  dia da cópia]), `mudancas` ([chave, de, para, dia da cópia, momento, virouProg]), as cópias lidas (`desde` a `ate`)
 *  e as que não abriram (`falhas`). */
export const novoRastroDaAbertura = () => ({ visto: new Map(), primeira: new Map(), mudancas: [], desde: "", ate: "", lidas: 0, falhas: 0 });

/** Mais uma cópia no rastro: `ret`, o retratoDaAbertura dela; `dia`, o dia do export. A mudança é contra a última vez
 *  em que a OS foi vista (ela pode faltar numa cópia). `momento`: "encerrou" (em aberto antes, encerrada agora),
 *  "aberta" (em aberto nas duas: reprogramada ou outra mexida), "fechada" (encerrada nas duas) ou "reabriu".
 *  `virouProg`: 1 se a Dt. Original nova é a P. In. Man. que a OS tinha antes, 0 se não, null se a cópia de antes não
 *  trazia a P. In. Man. */
export function rastrearAbertura(r, ret, dia) {
  for (const [k, x] of ret) {
    const v = r.visto.get(k);
    if (x[0] && !r.primeira.has(k)) r.primeira.set(k, [x[0], dia]);
    if (v && v[0] && x[0] && v[0] !== x[0]) {
      const antes = v[1] !== "F", agora = x[1] !== "F";
      r.mudancas.push([k, v[0], x[0], dia, antes ? (agora ? "aberta" : "encerrou") : agora ? "reabriu" : "fechada",
        v[2] === null ? null : v[2] === x[0] ? 1 : 0]);
    }
    r.visto.set(k, x);
  }
  if (!r.desde) r.desde = dia;
  r.ate = dia;
  r.lidas++;
  return r;
}

/** O rastro de todas as cópias: `copias` em ordem (uma por dia de export; o dia, ou { base }), `baixar(c)` → o pacote
 *  ({ D } ou o próprio D). A que não baixou fica de fora (`falhas`): a seguinte compara com a última vez em que cada
 *  OS foi vista. Uma cópia por vez (só o retrato de cada OS fica guardado). `aoAndar(i, n)`: o andamento. */
export async function aberturasDasCopias(copias, baixar, { aoAndar = () => {} } = {}) {
  const r = novoRastroDaAbertura();
  for (let i = 0; i < copias.length; i++) {
    aoAndar(i + 1, copias.length);
    let p = null;
    try { p = await baixar(copias[i]); } catch (e) { p = null; }
    const D = p && (p.D || (Array.isArray(p.os) ? p : null));
    if (!D || !Array.isArray(D.os)) { r.falhas++; continue; }
    rastrearAbertura(r, retratoDaAbertura(D), D.base || (typeof copias[i] === "string" ? copias[i] : copias[i].base) || "");
  }
  r.visto = null;
  return r;
}

/** A primeira Dt. Original vista da OS `o` (do rastro `r`), se é diferente da de hoje; se não, "". */
export const primeiraAbertura = (r, o) => { const p = r && r.primeira.get(o.k); return p && o.abertura && p[0] !== o.abertura ? p[0] : ""; };

/**
 * O resumo da Dt. Original mudada, para as OS de hoje (`lista`: as do painel, com os filtros — k, sit, abertura, fim,
 * dias) e o período da barra (`de`, `ate`, `base`):
 *   as mudanças vistas nas cópias (das OS da lista): quantas OS, quantas mudanças, em que momento, para que lado (e a
 *   mediana dos dias, das para depois) e quantas viraram a P. In. Man. de antes (das que dá para saber);
 *   `mexidas`: as OS com a Dt. Original de hoje diferente da primeira vista;
 *   o peso nos números de hoje, se valesse a primeira Dt. Original vista: das lançadas depois do serviço (o fim antes
 *   da abertura), as mexidas e as que deixariam de ser; das em aberto, as mexidas e quantas teriam mais de 90 dias
 *   (com a mesma conta da idade do painel, o `dias`); das OS novas do período, as que eram de antes dele.
 */
export function resumoDasAberturas(r, lista, { de, ate, base }) {
  const hoje = new Set(lista.map((o) => o.k));
  const x = { os: new Set(), mudancas: 0, encerrou: 0, aberta: 0, fechada: 0, reabriu: 0, depois: 0, antes: 0, diasDepois: null, comProg: 0, virouProg: 0,
    mexidas: new Set(), lancDepois: 0, lancDepoisMexidas: new Set(), deixariam: new Set(), abertasMexidas: new Set(), mais90: 0, mais90Primeira: 0,
    novas: 0, novasDeAntes: new Set() };
  const dd = [];
  for (const [k, d0, d1, , momento, vp] of r.mudancas) {
    if (!hoje.has(k)) continue;
    x.os.add(k); x.mudancas++; x[momento]++;
    if (d1 > d0) { x.depois++; dd.push(Math.round((t(d1) - t(d0)) / DIA)); } else x.antes++;
    if (vp !== null) { x.comProg++; x.virouProg += vp; }
  }
  x.diasDepois = mediana(dd);
  const fimP = ate < base ? ate : base;
  for (const o of lista) {
    const prim = primeiraAbertura(r, o);
    if (prim) x.mexidas.add(o.k);
    if (o.sit === "F" && o.fim && o.abertura && o.fim < o.abertura) {
      x.lancDepois++;
      if (prim) { x.lancDepoisMexidas.add(o.k); if (o.fim >= prim) x.deixariam.add(o.k); }
    }
    if (o.sit !== "F" && o.dias != null) {
      if (prim) x.abertasMexidas.add(o.k);
      if (o.dias > 90) x.mais90++;
      if (o.dias + (prim ? Math.round((t(o.abertura) - t(prim)) / DIA) : 0) > 90) x.mais90Primeira++;
    }
    if (o.abertura && o.abertura >= de && o.abertura <= fimP) { x.novas++; if (prim && prim < de) x.novasDeAntes.add(o.k); }
  }
  return x;
}

// ── a aderência semanal pelo plano de segunda (19/11/2026, pedido do Mateus) ───────────────────────────
// O plano da semana é o que estava no painel na segunda-feira: as OS com a data programada (P. In. Man.) na semana
// e executante (alguém da equipe ou terceiro na STL), na cópia publicada na segunda. O que passou a ter a data na
// semana depois (a OS aberta durante ela vem com a data programada igual à abertura; outras ganham a data ou o
// executante depois) conta à parte, como incluída na semana. Cumprida: terminou dentro da semana — encerrada com o
// fim nela, ou aberta com o fim real da manutenção lançado nela. Corretivas e preventivas, cada uma com a sua conta.

/** A cópia que vale como plano da semana que começa na segunda `seg`: a primeira publicada na segunda; sem nenhuma
 *  na segunda, a última da semana anterior; sem nenhuma, a primeira da própria semana. `copias`: [{ dia, hora }]
 *  (o dia AAAA-MM-DD e a hora HH:MM da publicação, no horário local), em qualquer ordem. Devolve
 *  `{ copia, quando }` ("segunda", "antes" ou "depois") ou null. */
export function copiaDaSemana(copias, seg) {
  const dom = iso(t(seg) + 6 * DIA), semAntes = iso(t(seg) - 7 * DIA);
  const l = copias.filter((c) => c && c.dia).sort((a, b) => (a.dia + " " + (a.hora || "")).localeCompare(b.dia + " " + (b.hora || "")));
  const naSeg = l.find((c) => c.dia === seg);
  if (naSeg) return { copia: naSeg, quando: "segunda" };
  const antes = l.filter((c) => c.dia < seg && c.dia >= semAntes).pop();
  if (antes) return { copia: antes, quando: "antes" };
  const depois = l.find((c) => c.dia > seg && c.dia <= dom);
  return depois ? { copia: depois, quando: "depois" } : null;
}

/** As OS de uma cópia (o bloco D dela) com a data programada na semana, com ou sem executante na cópia, menos as
 *  que já tinham terminado antes da semana começar. */
function programadasDaCopia(D, { de, ate }, comExecutante) {
  // quem está na OS e as datas previstas (PLAN) de cada um: [índice, horas, horas previstas, prevista para, apontada em]
  const comGente = new Set(), prevs = new Map();
  for (const l of Object.values(D.exec || {})) for (const x of l) {
    comGente.add(x[0]);
    if (x[3]) { if (!prevs.has(x[0])) prevs.set(x[0], []); prevs.get(x[0]).push(x[3]); }
  }
  const lista = [];
  const na = (d) => !!d && d >= de && d <= ate;
  const cls = D.classe || [];
  D.os.forEach((a, i) => {
    // (19/11/2026) a data que põe a OS na semana: a P. In. Man. ou uma previsão da STL (programadaEntre) — desde
    // 02/12/2026, a do dia da abertura (a[5]) só antes de 23/11 (dataProgramaOS); desde 29/12/2026, a abertura da
    // regra (a liberação a[11], se veio antes da a[5]) e a categoria Programada (D.classe[a[10]]), como no painel
    const regra = { abertura: a[5], liberada: a[11] || "", classe: cls[a[10]] || "" };
    const naSemAbertura = (d) => na(d) && programaAOS(regra, d);
    const prog = naSemAbertura(a[19]) ? a[19] : (prevs.get(i) || []).filter(naSemAbertura).sort()[0] || "";
    if (!prog) return;
    if ((a[9] === "S" || a[17] === "S" || comGente.has(i)) !== comExecutante) return;
    const fim = a[6] === "F" ? saidaDe({ sit: "F", abertura: a[5], fim: a[7] }) : a[22] || "";
    if (fim && fim < de) return;
    lista.push({ k: chaveOS(a[1], a[0]), os: a[0], filial: a[1], frota: a[2], tipo: a[8] === "P" ? "P" : "C", progEm: prog });
  });
  return lista;
}
/** O plano de uma semana numa cópia: as OS com a data programada na semana e executante na cópia. */
export const planoDaCopia = (D, semana) => programadasDaCopia(D, semana, true);
/** Na mesma cópia, as com a data programada na semana e ninguém na STL (19/11/2026): ficaram fora do plano por
 *  falta de executante — a mesma forma do plano. */
export const semExecutanteDaCopia = (D, semana) => programadasDaCopia(D, semana, false);

// ── as semanas congeladas (02/12/2026, pedido do Mateus) ──
// A conta da Programação refaz cada semana com a data programada de hoje: a OS reprogramada some da semana antiga e
// aparece na nova, e as semanas passadas mudam a cada atualização. Congelada, a semana fica com as OS que estavam
// programadas para ela na última atualização com o Protheus de dentro dela (com executante, `c`; com data e sem ninguém
// na STL, `s`; cada uma com a primeira data dela na semana). O que aconteceu com elas — executada, fechada depois, ainda
// aberta — continua vindo dos dados de hoje. A semana fecha quando chega a atualização seguinte a ela; congelada, não
// muda mais. Sem atualização dentro da semana, ela não congela e é contada com as datas de hoje.

/** O plano de uma semana tirado de uma cópia (o pacote D de uma atualização): { base, c: [[chave, data]], s: [[chave,
 *  data]] }, pela regra do programadasDaCopia (a data no dia da abertura só antes de 23/11/2026 ou, desde 29/12/2026,
 *  na categoria Programada; a abertura é a da regra). As congeladas com a regra de antes se refazem na próxima
 *  atualização (REGRA_CONGELADAS). */
export function congelarSemana(D, segunda) {
  const per = { de: segunda, ate: domingoDe(segunda) };
  const par = (l) => l.map((p) => [p.k, p.progEm]);
  return { base: (D && D.base) || "", c: par(programadasDaCopia(D, per, true)), s: par(programadasDaCopia(D, per, false)) };
}

const emOrdem = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** As semanas fechadas congeladas com as cópias guardadas (a primeira atualização com isto): `copias` em ordem
 *  ([{ base, … }]); `ate`, o dia do export novo — fecha a semana de toda cópia de antes do domingo anterior a ele. De
 *  cada semana fechada vale a cópia de export mais novo de dentro dela. Devolve { congeladas, falhas }. */
export async function congeladasDasCopias(copias, baixar, ate, { aoAndar = () => {} } = {}) {
  const ultima = new Map();
  for (const c of copias || []) {
    if (!c || !c.base || domingoDe(c.base) >= ate) continue;
    const s = segundaDe(c.base);
    if (!ultima.has(s) || c.base >= ultima.get(s).base) ultima.set(s, c);
  }
  const congeladas = {}, semanas = [...ultima.keys()].sort();
  let falhas = 0;
  for (let i = 0; i < semanas.length; i++) {
    aoAndar(i + 1, semanas.length);
    let p = null;
    try { p = await baixar(ultima.get(semanas[i])); } catch (e) { p = null; }
    const D = p && (p.D || (Array.isArray(p.os) ? p : null));
    if (!D || !Array.isArray(D.os)) { falhas++; continue; }
    congeladas[semanas[i]] = congelarSemana(D, semanas[i]);
  }
  return { congeladas, falhas };
}

/** A regra com que as semanas congeladas são feitas (29/12/2026, pedido do Mateus), guardada no pacote
 *  (`D.congeladas_regra`). Mudou a regra de quando a data programa a OS (`programaAOS`), muda esta data: a próxima
 *  atualização refaz as congeladas da versão no ar com as cópias guardadas (congeladasParaAVersaoNova). */
export const REGRA_CONGELADAS = "2026-12-29";

/**
 * As semanas congeladas que vão na versão nova: as da versão no ar (`antes`) e, se esta atualização (`D`) fecha a
 * semana da versão no ar — o export novo é depois do domingo dela —, essa semana, pela versão no ar, que é a última
 * atualização de dentro dela. Sem nada na versão no ar (a primeira vez, ou uma volta a uma versão de antes disto),
 * refaz com `refazer()` → congeladasDasCopias. Semana congelada não muda — a não ser quando a regra muda (29/12/2026):
 * congeladas com outra regra (`antes.congeladas_regra` ≠ REGRA_CONGELADAS) se refazem com as cópias, uma vez; a semana
 * cuja cópia não abriu fica como estava, e se o refazer falha inteiro, tudo fica como estava e a regra de antes segue
 * no pacote (a próxima atualização tenta de novo). Devolve { congeladas, novas, refeito, regra } (`refeito.regra`:
 * foi pela troca de regra; `regra` vai para o `D.congeladas_regra`).
 */
export async function congeladasParaAVersaoNova(antes, D, refazer = async () => null) {
  if (!antes || !Array.isArray(antes.os)) return { congeladas: {}, novas: [], refeito: null, regra: REGRA_CONGELADAS };
  const temNoAr = antes.congeladas && typeof antes.congeladas === "object" && !Array.isArray(antes.congeladas);
  const outraRegra = temNoAr && antes.congeladas_regra !== REGRA_CONGELADAS;
  let refeito = null;
  const cong = temNoAr ? { ...antes.congeladas } : {};
  const novas = [];
  if (!temNoAr || outraRegra) {
    try { refeito = await refazer(); } catch (e) { refeito = null; }
    refeito = refeito || { congeladas: {}, falhas: 0, falhou: true };
    // na troca de regra, nenhuma cópia aberta é falha inteira: nada refeito, a regra de antes segue (a próxima tenta)
    if (outraRegra) refeito = { ...refeito, regra: true, ...(refeito.falhas && !Object.keys(refeito.congeladas || {}).length ? { falhou: true } : {}) };
    for (const [s, w] of Object.entries(refeito.congeladas || {})) { cong[s] = w; novas.push(s); }
    // (29/12/2026, pedido do Mateus: o antes e depois) as programadas de cada semana refeita, com a regra de antes e com a
    // de agora: [segunda, antes (null: a semana não estava congelada), depois] — as corretivas da atualização nova, como a
    // Programação conta sem os filtros da barra
    if (outraRegra && !refeito.falhou) {
      const corr = new Set(((D && D.os) || []).filter((a) => a[8] !== "P").map((a) => chaveOS(a[1], a[0])));
      const n = (w) => (w && Array.isArray(w.c) ? w.c.filter(([k]) => corr.has(k)).length : null);
      refeito = { ...refeito, comparar: Object.keys(refeito.congeladas || {}).sort().map((s2) => [s2, n(antes.congeladas[s2]), n(refeito.congeladas[s2])]) };
    }
  }
  const s = antes.base ? segundaDe(antes.base) : "";
  if (s && D && D.base > domingoDe(antes.base) && !cong[s]) { cong[s] = congelarSemana(antes, s); novas.push(s); }
  const regra = outraRegra && refeito.falhou ? antes.congeladas_regra || "" : REGRA_CONGELADAS;
  return { congeladas: emOrdem(cong), novas: [...new Set(novas)].sort(), refeito, regra };
}

/** O índice das semanas congeladas (`D.congeladas`), para as contas: { semanas: Map(segunda → { base, prog: Map(chave →
 *  data), sem: Map(chave → data) }) }; null se não há nenhuma. */
export function indiceCongelado(cong) {
  if (!cong || typeof cong !== "object") return null;
  const semanas = new Map();
  for (const [s, w] of Object.entries(cong)) if (w && Array.isArray(w.c)) semanas.set(s, { base: w.base || "", prog: new Map(w.c), sem: new Map(w.s || []) });
  return semanas.size ? { semanas } : null;
}

/** A OS no período (02/12/2026): `prog` (programada, com executante) e `sem` (com data e ninguém na STL). Nas semanas
 *  congeladas (`ic`), pelo plano guardado e a data que ela tinha nele; no resto do período, pelas datas de hoje. */
export function noPeriodo(o, de, ate, ic = null) {
  if (!ic) { const na = programadaEntre(o, de, ate), p = na && contaComoProgramada(o); return { prog: p, sem: na && !p }; }
  let prog = false, sem = false;
  for (let s = segundaDe(de); s <= ate; s = iso(t(s) + 7 * DIA)) {
    const w = ic.semanas.get(s);
    if (!w) continue;
    const d1 = w.prog.get(o.k), d2 = w.sem.get(o.k);
    if (d1 && d1 >= de && d1 <= ate) prog = true;
    else if (d2 && d2 >= de && d2 <= ate) sem = true;
  }
  if (datasProgramadas(o).some((d) => d >= de && d <= ate && !ic.semanas.has(segundaDe(d)))) { if (contaComoProgramada(o)) prog = true; else sem = true; }
  return { prog, sem: sem && !prog };
}

/** Programada só pelo dia do serviço (29/12/2026, para conferir — nenhum número muda): a OS encerrada que a Programação
 *  conta como programada no período (`noPeriodo`, com as semanas congeladas), fora da categoria Programada, com toda
 *  data que a põe no período igual ao dia do serviço — o início real da manutenção (R. In. Man.) ou o fim. Ao encerrar,
 *  o Protheus põe a data do serviço na P. In. Man. (o estudo de 02/12/2026): se ninguém tinha programado antes, a OS
 *  conta como programada sem ter sido. A programada de verdade e feita no dia programado também cai aqui: é a lista
 *  para o Mateus conferir e decidir a regra. */
export function programadaPeloServico(o, de, ate, ic = null) {
  if (o.sit !== "F" || o.classe === "P" || !noPeriodo(o, de, ate, ic).prog) return false;
  const datas = [];
  if (ic) for (let s = segundaDe(de); s <= ate; s = iso(t(s) + 7 * DIA)) {
    const w = ic.semanas.get(s), d = w && w.prog.get(o.k);
    if (d && d >= de && d <= ate) datas.push(d);
  }
  if (contaComoProgramada(o)) for (const d of datasProgramadas(o)) if (d >= de && d <= ate && !(ic && ic.semanas.has(segundaDe(d)))) datas.push(d);
  return datas.length > 0 && datas.every((d) => d === o.inicioMan || d === o.fim);
}

/** A semana congelada de um período, se ele é uma semana inteira (de segunda a domingo) congelada: { base } ou null. */
export function semanaCongelada(p, ic) {
  if (!ic || !p || !p.de || segundaDe(p.de) !== p.de || p.ate !== domingoDe(p.de)) return null;
  const w = ic.semanas.get(p.de);
  return w ? { base: w.base } : null;
}

/**
 * A programação de um período para imprimir (02/12/2026, pedido do Mateus: "quero poder imprimir a programação de OS da
 * semana"). As OS são as mesmas da conta da Programação (`noPeriodo`, com as semanas congeladas `ic`): `prog`, com a data
 * no período e executante, e `sem`, com a data no período e ninguém na STL. A programada que já tinha terminado antes do
 * período fica de fora, como no `progFin` (`antes`). Cada uma vem como { o, dia, daSTL, estado, fim }:
 *   dia    — o dia dela no período: o guardado na semana congelada; senão a data programada da STJ no período ou a
 *            primeira previsão da STL nele (`dataProgramadaDe`; `daSTL`: veio da STL);
 *   estado — "feita": terminou dentro do período (até `fechAte`: encerrada, ou aberta com o fim real lançado);
 *            "depois": terminou depois dele; "aberta": não terminou. `fim`: o dia em que terminou (`terminouEm`).
 * Em ordem de dia, de frota (pelo número) e de OS.
 */
export function programacaoDoPeriodo(lista, { de, ate, fechAte = ate, ic = null }) {
  const congelado = (o) => {
    if (!ic) return "";
    for (let s = segundaDe(de); s <= ate; s = iso(t(s) + 7 * DIA)) {
      const w = ic.semanas.get(s), d = w && (w.prog.get(o.k) || w.sem.get(o.k));
      if (d && d >= de && d <= ate) return d;
    }
    return "";
  };
  const prog = [], sem = [];
  for (const o of lista) {
    const r = noPeriodo(o, de, ate, ic);
    if (!r.prog && !r.sem) continue;
    const fim = terminouEm(o);
    if (r.prog && fim && fim < de) continue;
    const c = congelado(o), dp = c ? { data: c, daSTL: false } : dataProgramadaDe(o, { de, ate });
    const estado = !fim ? "aberta" : fim > fechAte ? "depois" : "feita";
    (r.prog ? prog : sem).push({ o, dia: dp.data, daSTL: dp.daSTL, estado, fim });
  }
  const ordem = (a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0) || PT_NUM(String(a.o.frota), String(b.o.frota)) ||
    PT_NUM(String(a.o.os), String(b.o.os));
  return { prog: prog.sort(ordem), sem: sem.sort(ordem) };
}

/**
 * A semana dia a dia (30/12/2026, a etapa 11): as OS programadas para a semana que começa em `de` (a segunda) — as da
 * conta e da folha (`programacaoDoPeriodo`), cada uma no dia dela, uma vez só — e, em cada dia, como o `progFin` conta um
 * período: `exec`, as que terminaram até o dia (encerradas, `prazo`, ou abertas com o fim real lançado, `execAbertas`);
 * `depois`, as encerradas depois do dia; o resto, pendentes. A que terminou antes do dia dela, mas dentro da semana, conta
 * como executada no dia: para a semana, foi programada e feita. `semExec`: com a data no dia e ninguém na STL (não contam).
 * `ficaram`: as de um dia antes de `base` (o export) que não terminaram — o que ficou para trás. Os dias vêm no molde das
 * linhas do gráfico Programadas × executadas: { chave, de, ate, n, exec, prazo, execAbertas, depois, semExec, antes }.
 */
export function semanaDiaADia(lista, { de, base, ic = null }) {
  const ate = iso(t(de) + 6 * DIA);
  const { prog, sem } = programacaoDoPeriodo(lista, { de, ate, ic });
  const dias = Array.from({ length: 7 }, (_, i) => {
    const d = iso(t(de) + i * DIA);
    return { chave: d, de: d, ate: d, n: 0, exec: 0, prazo: 0, execAbertas: 0, depois: 0, semExec: 0, antes: 0 };
  });
  const doDia = new Map(dias.map((x) => [x.chave, x]));
  const ficaram = [];
  for (const p of prog) {
    const x = doDia.get(p.dia);
    if (!x) continue;
    x.n++;
    if (p.o.sit === "F") { if (p.fim && p.fim <= p.dia) { x.exec++; x.prazo++; } else x.depois++; }
    else if (p.o.fimReal && p.o.fimReal <= p.dia) { x.exec++; x.execAbertas++; }
    if (!p.fim && p.dia < base) ficaram.push(p);
  }
  for (const p of sem) { const x = doDia.get(p.dia); if (x) x.semExec++; }
  return { de, ate, dias, ficaram, prog, sem };
}

/**
 * O que falta programar (21/12/2026, a etapa 4 da auditoria, aprovada pelo Mateus): das OS em aberto no export de
 * `base`, as que ainda pedem uma decisão de programação no Protheus. Só as liberadas (sit "A"): a não liberada ainda não
 * se programa, e vem à parte (`naoLiberadas`, as que cairiam num dos grupos). A que já terminou (o fim real lançado,
 * `terminouEm`) fica fora: o serviço foi feito, falta só encerrar. Os grupos não se cruzam, nesta ordem:
 *   semData — nenhuma data que programa (`datasProgramadas`: nem a P. In. Man. nem previsão na STL, fora a do dia da
 *             abertura);
 *   passou  — a última data programada é de antes do dia do export, e a OS não terminou: é para reprogramar;
 *   semExec — com a data do dia do export em diante e ninguém na STL (grupo "S"): não conta como programada.
 * A regra de quando a data programa é a de sempre (`datasProgramadas`): antes de 23/11/2026, a do dia da abertura conta;
 * depois, só na categoria Programada (29/12/2026).
 */
export function aProgramar(lista, base) {
  const r = { semData: [], passou: [], semExec: [], naoLiberadas: [] };
  for (const o of lista) {
    if (o.sit !== "A" && o.sit !== "P") continue;
    if (terminouEm(o)) continue;
    const ds = datasProgramadas(o), ultima = ds.reduce((m, d) => (d > m ? d : m), "");
    const g = !ds.length ? "semData" : ultima < base ? "passou" : o.grupo === "S" ? "semExec" : "";
    if (!g) continue;
    (o.sit === "A" ? r[g] : r.naoLiberadas).push(o);
  }
  return r;
}

/**
 * A carga de uma lista de OS por executante (21/12/2026, a etapa 4 da auditoria: a próxima semana por executante, para
 * decidir no Protheus). Cada OS conta para cada pessoa da equipe na STL (`pessoas`); sem ninguém da equipe, para o grupo
 * dela (`rotGrupo(o)`: a terceirizada ou a sem executante) — a mesma regra do "Por executante" e da folha da semana.
 * As horas são as previstas (PLAN) da pessoa na OS, inteiras (a STL não as divide por dia); no grupo, as previstas da OS.
 * [{ chave, os, horas, frotas }], na ordem em que apareceram.
 */
export function cargaPorExecutante(lista, rotGrupo) {
  const m = new Map();
  for (const o of lista) {
    const quem = o.pessoas && o.pessoas.length ? o.pessoas.map((q) => [q.nome, q.hp || 0]) : [[rotGrupo(o), o.hPrev || 0]];
    for (const [c, h] of quem) {
      if (!m.has(c)) m.set(c, { chave: c, os: 0, horas: 0, frotas: new Set() });
      const l = m.get(c);
      l.os++; l.horas += h; l.frotas.add(o.frota);
    }
  }
  return [...m.values()].map((l) => ({ chave: l.chave, os: l.os, horas: Math.round(l.horas * 10) / 10, frotas: l.frotas.size }));
}

// ── o plano guardado na publicação (19/11/2026, pedido do Mateus) ──
// Os Indicadores somam a aderência de várias semanas, e cada uma pedia baixar a cópia inteira do painel (~600 KB).
// Na publicação, a linha da versão no índice (meta.importacoes) leva, curto, o plano que ela pode ser chamada a dar:
// o da semana dela (vale se for a primeira cópia da semana) e o da seguinte (se for a última) — `podarPlanos` tira o
// resto. É o mesmo planoDaCopia sobre o mesmo D: o número não muda. Sem o plano guardado (as cópias de antes disto),
// os Indicadores baixam a cópia, como antes; o cartão da Programação baixa sempre (usa também as sem executante e a
// lista de frotas da cópia).

/** O dia, no horário daqui, de um instante: "AAAA-MM-DD" ("" se não for data) — o mesmo das cópias (copiaDaSemana). */
export const diaLocal = (x) => {
  const d = new Date(x);
  if (!x || isNaN(d)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
/** A segunda-feira da semana de um dia ("AAAA-MM-DD"). */
export const segundaDe = (d) => guardado(SEG_DE, d, (s) => iso(t(s) - ((new Date(t(s)).getUTCDay() + 6) % 7) * DIA));
const curto = (l) => l.map((p) => [p.k, p.frota, p.tipo]);
/** Os planos de uma cópia publicada no dia `dia` (no horário daqui), curtos: { "<segunda>": [[chave, frota, tipo], …] },
 *  da semana dela e da seguinte. */
export function planosDaCopia(D, dia) {
  const seg = segundaDe(dia), prox = iso(t(seg) + 7 * DIA);
  const de = (s) => ({ de: s, ate: iso(t(s) + 6 * DIA) });
  return { [seg]: curto(planoDaCopia(D, de(seg))), [prox]: curto(planoDaCopia(D, de(prox))) };
}
/** O plano guardado de volta na forma do planoDaCopia (o que a aderência usa: chave, frota e tipo). */
export const planoGuardado = (l) => (Array.isArray(l) ? l.map(([k, frota, tipo]) => ({ k, frota, tipo })) : null);
/** Poda os planos guardados no índice: o da semana fica só na primeira cópia dela; o da seguinte, só na última — as
 *  outras nunca são o plano de semana nenhuma (copiaDaSemana). As voltas não são cópia. Devolve as linhas, sem mexer
 *  em nada além de `planos`. */
export function podarPlanos(indice) {
  const semanaDe = (l) => (l && l.id && l.tipo !== "volta" && diaLocal(l.publicado_em) ? segundaDe(diaLocal(l.publicado_em)) : "");
  const copias = indice.filter((l) => semanaDe(l)).sort((a, b) => String(a.publicado_em).localeCompare(String(b.publicado_em)));
  const primeira = new Map(), ultima = new Map();
  for (const l of copias) { const s = semanaDe(l); if (!primeira.has(s)) primeira.set(s, l); ultima.set(s, l); }
  return indice.map((l) => {
    if (!l || !l.planos) return l;
    const { planos, ...resto } = l, s = semanaDe(l), prox = s ? iso(t(s) + 7 * DIA) : "", fica = {};
    if (s && primeira.get(s) === l && planos[s]) fica[s] = planos[s];
    if (s && ultima.get(s) === l && planos[prox]) fica[prox] = planos[prox];
    return Object.keys(fica).length ? { ...resto, planos: fica } : resto;
  });
}

/**
 * A aderência de uma semana pelo plano dela. `plano`: planoDaCopia (já com os filtros da tela); `atuais`: Map chave →
 * a OS de hoje ({ sit, abertura, fim, fimReal, progEm, grupo, tipo }), com os mesmos filtros; `canceladas`: as chaves
 * das canceladas de hoje; `base`: a data do export de hoje — a semana em curso conta até ela. `tipo`: "C" ou "P".
 *   conta      — o que entra na conta: o plano menos as canceladas depois, as que saíram do painel e as que se
 *                descobriu terem terminado antes da semana (o fim lançado depois, com data de antes);
 *   cumpridas  — terminaram dentro da semana;  depois — terminaram depois do domingo;
 *   naoFeitas  — a semana acabou e não terminaram (`remarcadas`: a data programada de hoje é depois da semana);
 *   pendentes  — a semana está em curso e ainda não terminaram;
 *   incluidas  — hoje programadas para a semana (data nela e executante) e fora do plano (`incluidasFeitas`: já terminaram nela);
 *                com `frotas` (as da lista do painel na cópia), só as dessas frotas;
 *   aderencia  — cumpridas ÷ conta.
 */
export function aderenciaDoPlano(plano, atuais, { de, ate, base, canceladas = new Set(), tipo = "C", frotas = null }) {
  const fimSem = ate < base ? ate : base, passou = ate < base;
  const terminou = terminouEm;
  const x = { plano: 0, conta: 0, cumpridas: 0, depois: 0, naoFeitas: 0, remarcadas: 0, pendentes: 0, canceladas: 0, fora: 0, antes: 0,
    incluidas: 0, incluidasFeitas: 0, aderencia: null, passou,
    listas: { cumpridas: [], depois: [], naoFeitas: [], pendentes: [], incluidas: [], canceladas: [], antes: [] } };
  const noPlano = new Set();
  for (const p of plano) {
    if (p.tipo !== tipo) continue;
    x.plano++;
    noPlano.add(p.k);
    const o = atuais.get(p.k);
    if (!o) { if (canceladas.has(p.k)) { x.canceladas++; x.listas.canceladas.push(p.k); } else x.fora++; continue; }
    const f = terminou(o);
    if (f && f < de) { x.antes++; x.listas.antes.push(p.k); continue; }
    x.conta++;
    if (f && f <= fimSem) { x.cumpridas++; x.listas.cumpridas.push(p.k); }
    else if (f && f > ate) { x.depois++; x.listas.depois.push(p.k); }
    else if (passou) { x.naoFeitas++; x.listas.naoFeitas.push(p.k); if (o.progEm && o.progEm > ate) x.remarcadas++; }
    else { x.pendentes++; x.listas.pendentes.push(p.k); }
  }
  for (const [k, o] of atuais) {
    if (noPlano.has(k) || o.tipo !== (tipo === "P" ? "Preventiva" : "Corretiva")) continue;
    // a frota que ainda não estava na lista do painel na segunda: não tinha como estar no plano (nem é incluída)
    if (frotas && frotas.size && !frotas.has(o.frota)) continue;
    if (!programadaEntre(o, de, ate) || !contaComoProgramada(o)) continue;
    const f = terminou(o);
    if (f && f < de) continue;
    x.incluidas++;
    x.listas.incluidas.push(k);
    if (f && f <= fimSem) x.incluidasFeitas++;
  }
  x.aderencia = fracao(x.cumpridas, x.conta);
  return x;
}
