// A programação mensal das inspeções (15/12/2026, pedido do Mateus): as inspeções do plano (a aba Preventivas, a
// troca Inspeções — itens do plano com `inspecao: true`, na fita) ao lado das inspeções do módulo (as tabelas do
// sql/09 e do sql/10). O vínculo é a coluna `inspecoes.programacao_id` (o id do item do plano), nunca "mesma frota no
// mesmo mês": duas inspeções da mesma frota no mês vão cada uma para a sua programação.
//
// A situação da PROGRAMAÇÃO (Pendente, Em andamento, Concluída, Atrasada, Reprogramada) não é a da INSPEÇÃO
// (rascunho, concluída): programada para o dia 10, começada no 10 e concluída no 11 fica com a data prevista 10 e a
// efetiva 11. As duas telas (Inspeções e Preventivas) usam estas contas: uma lista só, sem duas listas que discordam.
// Puro: sem tela e sem rede (testes/rodar.js).

import * as M from "../modelo.js";
import { mesDaData, mesDoPlano } from "../decisoes.js";

export const SITUACOES = ["Pendente", "Em andamento", "Concluída", "Atrasada", "Reprogramada"];

/** O dia (AAAA-MM-DD) de um instante, no horário de Mossoró (UTC−3, sem horário de verão) — o mesmo do banco. */
export function diaLocal(iso) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t - 3 * 3600e3).toISOString().slice(0, 10) : "";
}

/** A data prevista da inspeção do plano: o dia da parada marcado (o da última reprogramação); sem ele, o prazo. */
export const dataPrevista = p => (p && (p.dia_parada || M.venceEfetivo(p))) || "";

/** A inspeção do módulo de cada programação. A descartada não conta; havendo a concluída, vale ela. */
export function inspecoesPorProgramacao(inspecoes = []) {
  const m = new Map();
  for (const i of inspecoes) {
    if (!i || !i.programacao_id || i.situacao === "descartada") continue;
    const ja = m.get(i.programacao_id);
    if (!ja || (ja.situacao !== "concluida" && i.situacao === "concluida")) m.set(i.programacao_id, i);
  }
  return m;
}

/** A situação de uma inspeção do plano, com a inspeção do módulo ligada a ela (ou null). Devolve
 *  { situacao, prevista, efetiva, original, reprogramada, cancelada, semRegistro, inspecao }:
 *  - Concluída: a inspeção ligada foi concluída (a efetiva é o dia da conclusão; na feita fora do sistema, a data em
 *    que foi feita), ou o PCM deu a baixa à mão (`semRegistro`: sem o registro no módulo);
 *  - Em andamento: há um rascunho ligado (ou o PCM marcou em andamento);
 *  - Reprogramada: passou para o mês seguinte, ou a parada mudou de dia e o dia novo ainda não passou;
 *  - Atrasada: o dia previsto passou (ou o mês acabou) sem conclusão;
 *  - Pendente: o resto.
 *  A cancelada fica fora das cinco (`cancelada: true`): a tela mostra à parte e as contas do mês não a somam. */
export function situacaoDe(p, insp = null, hoje = M.hoje()) {
  const prevista = dataPrevista(p);
  const original = p.parada_orig && p.parada_orig !== p.dia_parada ? p.parada_orig : "";
  const base = { prevista, original, efetiva: "", reprogramada: !!(p.adiada || p.reprog_parada > 0),
    cancelada: false, semRegistro: false, inspecao: insp || null };
  if (p.cancelada) return { ...base, situacao: "Cancelada", cancelada: true };
  // a feita fora do sistema (sql/11) foi feita na data dela, não no dia em que foi registrada
  if (insp && insp.situacao === "concluida") {
    return { ...base, situacao: "Concluída", efetiva: (insp.origem === "importada" ? insp.data : diaLocal(insp.concluida_em)) || insp.data || "" };
  }
  if (M.preventivaFeita(p)) return { ...base, situacao: "Concluída", efetiva: p.realizada_em || "", semRegistro: true };
  if ((insp && insp.situacao === "rascunho") || p.em_andamento) return { ...base, situacao: "Em andamento" };
  if (p.adiada) return { ...base, situacao: "Reprogramada" };
  const mesAcabou = p.mes && mesDoPlano(p.mes) && mesDoPlano(p.mes) < hoje.slice(0, 7);
  if ((prevista && prevista < hoje) || mesAcabou) return { ...base, situacao: "Atrasada" };
  if (p.reprog_parada > 0) return { ...base, situacao: "Reprogramada" };
  return { ...base, situacao: "Pendente" };
}

/** A programação de um mês ("Dez-26"): as inspeções do plano daquele mês com a situação de cada uma, a conta do mês
 *  (cada inspeção numa situação só: as cinco somam o total; as canceladas à parte) e as inspeções do módulo feitas
 *  no mês sem programação (as não programadas, à parte — não entram na conta do plano). */
export function programacaoDoMes(plano = [], inspecoes = [], mes, hoje = M.hoje()) {
  const porProg = inspecoesPorProgramacao(inspecoes);
  const linhas = plano.filter(p => p && p.inspecao && !p.excluida && !p.fora && p.mes === mes)
    .map(p => ({ p, ...situacaoDe(p, porProg.get(p.id) || null, hoje) }))
    .sort((a, b) => Number(a.cancelada) - Number(b.cancelada) || String(a.prevista || "9").localeCompare(String(b.prevista || "9")) ||
      String(a.p.frota).localeCompare(String(b.p.frota), "pt-BR", { numeric: true }));
  const conta = { total: 0, "Pendente": 0, "Em andamento": 0, "Concluída": 0, "Atrasada": 0, "Reprogramada": 0, canceladas: 0 };
  for (const l of linhas) {
    if (l.cancelada) { conta.canceladas++; continue; }
    conta.total++;
    conta[l.situacao]++;
  }
  const naoProgramadas = inspecoes.filter(i => i && !i.programacao_id && i.situacao !== "descartada" && i.data &&
    mesDaData(i.data) === mes);
  return { mes, linhas, conta, naoProgramadas };
}

/** As programações abertas de uma frota, para ligar a inspeção que vai começar: as do plano ainda não concluídas
 *  nem canceladas e sem inspeção ligada (a descartada libera). As do mês de hoje primeiro, depois as de outros
 *  meses (as atrasadas); na ordem da data prevista. `chave` é a chave da frota das telas (`chaveFrota`). */
export function abertasDaFrota(plano = [], inspecoes = [], frota, chave, hoje = M.hoje()) {
  const k = chave(frota);
  if (!k) return [];
  const porProg = inspecoesPorProgramacao(inspecoes);
  const mesHoje = mesDaData(hoje);
  return plano.filter(p => p && p.inspecao && !p.excluida && !p.fora && chave(p.frota) === k)
    .map(p => ({ p, ...situacaoDe(p, porProg.get(p.id) || null, hoje) }))
    // a que passou para o mês seguinte não se liga: a do mês seguinte é outra programação
    .filter(l => !l.cancelada && l.situacao !== "Concluída" && !l.inspecao && !l.p.adiada)
    .sort((a, b) => Number(b.p.mes === mesHoje) - Number(a.p.mes === mesHoje) ||
      String(a.prevista || "9").localeCompare(String(b.prevista || "9")));
}

/** Os meses que têm inspeção no plano, do mais novo para o mais antigo (o seletor de mês). */
export function mesesDoPlano(plano = []) {
  return [...new Set(plano.filter(p => p && p.inspecao && !p.excluida && p.mes).map(p => p.mes))]
    .sort((a, b) => mesDoPlano(b).localeCompare(mesDoPlano(a)));
}
