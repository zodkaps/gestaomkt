// As ações de cada item, num lugar só.
//
// Toda tela mostra o mesmo "⋯" ao lado de um item — atividade, movimentação ou
// preventiva — e ele abre as mesmas opções. Quais aparecem depende de duas
// coisas: o estado do item (não dá para reabrir o que está aberto) e o papel de
// quem está olhando (a operação não exclui; o PCM não aprova o que ele mesmo
// concluiu). Mexer em um lugar muda em todos.

import * as ev from "../eventos.js";
import * as M from "../modelo.js";
import * as pessoas from "../pessoas.js";
import { el, caixa, campo, confirmar, erro, avisar } from "../ui.js";
import { concluir, reprogramar, devolverParaCarteira, justificar, anotarOS } from "./comum.js";
import { concluirMov, aprovar, devolver, prometerData, cancelarMov, editarMov, tituloMov, mandarPedido } from "./movimentacoes.js";
import { informarDisponibilidade, marcarParada, darPorFeita, passarParaOMesSeguinte,
  cancelarPrev, andamento, reabrirPrev, editarPreventiva, registrarEntregaPrev, fecharOSPrev } from "./preventivas.js";

export function menuDe(tipo, id, ctx) {
  const item = ev.porId(id, tipo);
  if (!item) return;
  if (tipo === "atividade") return menuAtividade(item, ctx);
  if (tipo === "movimentacao") return menuMovimentacao(item, ctx);
  return menuPreventiva(item, ctx);
}

/** A lista de opções numa caixa: cada uma devolve a sua chave. */
function escolher(titulo, opcoes, nota = "") {
  return caixa({
    titulo,
    corpo: ({ fechar }) => el("div", { class: "menu-acoes" },
      nota ? el("p", { class: "nada", style: "margin-top:0" }, nota) : null,
      opcoes.map(o => el("button", { type: "button",
        class: "opcao-acao" + (o.perigo ? " perigo" : ""),
        onclick: () => fechar(o.chave) },
        el("b", {}, o.rotulo),
        o.explica ? el("small", {}, o.explica) : null))),
    acoes: [{ rotulo: "Fechar", valor: "" }],
  });
}

/** Pergunta antes de algo que some ou que volta atrás, e só então grava. */
async function gravarCom(titulo, texto, criar, rotuloSim, sucesso) {
  if (!await confirmar(titulo, texto, rotuloSim)) return false;
  try {
    await ev.aplicar(criar());
    avisar(sucesso);
    return true;
  } catch (e) { erro(e.message); return false; }
}

// ── atividade (OS) ──────────────────────────────────────────────────────────

export async function menuAtividade(a, ctx) {
  const pode = p => pessoas.pode(p);
  const aberta = M.aberta(a);
  const op = [];
  if ((aberta || a.feita_sem_data) && pode("baixar")) {
    op.push({ chave: "concluir", rotulo: a.feita_sem_data ? "Informar a data" : "Dar baixa",
      explica: a.feita_sem_data ? "concluída na planilha, sem a data de conclusão" : "registra a conclusão, com a data" });
  }
  if (aberta && pode("programar")) {
    op.push({ chave: "programar", rotulo: a.semana ? "Reprogramar" : "Programar",
      explica: a.semana ? "altera a semana ou o dia — exige motivo" : "define a semana e o dia" });
  }
  if (aberta && a.semana && pode("programar")) {
    op.push({ chave: "tirar", rotulo: "Retirar da programação",
      explica: "volta para a carteira — exige motivo" });
  }
  if (M.feita(a) && !a.feita_sem_data && pode("baixar")) {
    op.push({ chave: "reabrir", rotulo: "Reabrir", explica: "remove a data de conclusão" });
  }
  if (pode("editar_atividade") && !a.cancelada) {
    op.push({ chave: "os", rotulo: a.os ? "Trocar a OS" : "Anotar a OS",
      explica: M.aberta(a) ? "o número da OS do Protheus" : "vale também para a já concluída" });
  }
  if (pode("editar_atividade") && !a.cancelada) {
    op.push({ chave: "justificar", rotulo: a.motivo ? "Alterar a justificativa" : "Justificar",
      explica: "motivo do atraso e responsável" });
  }
  if (pode("editar_atividade") && aberta) {
    op.push({ chave: "cancelar", rotulo: "Cancelar", perigo: true,
      explica: "não será executada — sai do cálculo da aderência" });
  }
  if (pode("editar_atividade") && a.cancelada) {
    op.push({ chave: "restaurar", rotulo: "Desfazer o cancelamento" });
  }
  if (pode("editar_atividade")) {
    op.push({ chave: "excluir", rotulo: "Excluir", perigo: true,
      explica: "deixa de aparecer nas telas; o histórico é mantido e a exclusão pode ser desfeita" });
  }
  if (!op.length) return;

  const r = await escolher(`${a.frota || "Atividade"} · ${a.atividade || ""}`.trim(), op);
  if (r === "concluir") return concluir(a, ctx);
  if (r === "programar") return reprogramar(a, ctx);
  if (r === "tirar") return devolverParaCarteira(a, ctx);
  if (r === "justificar") return justificar(a, "atividade");
  if (r === "os") return anotarOS([a]);
  if (r === "reabrir") return gravarCom("Reabrir",
    "A data de conclusão é removida e a atividade volta a contar na aderência.",
    () => ev.reabrir(a), "Reabrir", "Reaberta.");
  if (r === "restaurar") return gravarCom("Desfazer o cancelamento", "A atividade volta a contar nos indicadores.",
    () => ev.restaurar(a), "Desfazer", "Cancelamento desfeito.");
  if (r === "excluir") return gravarCom("Excluir",
    "A atividade deixa de aparecer nas telas. O histórico é mantido, e a exclusão pode ser desfeita pela aba Registro.",
    () => ev.excluir(a, "", "atividade"), "Excluir", "Excluída.");
  if (r === "cancelar") return cancelarAtividade(a);
}

async function cancelarAtividade(a) {
  const motivo = el("input", { type: "text", placeholder: "motivo da não execução" });
  const conf = await caixa({
    titulo: "Cancelar a atividade",
    corpo: el("div", {},
      el("p", {}, "Atividade cancelada não conta como concluída: sai do cálculo da aderência."),
      campo("Motivo", motivo)),
    acoes: [{ rotulo: "Voltar", valor: false },
      { rotulo: "Cancelar a atividade", classe: "perigo", valor: true }],
  });
  if (conf !== true) return;
  try { await ev.aplicar(ev.cancelar(a, motivo.value.trim())); avisar("Cancelada."); }
  catch (e) { erro(e.message); }
}

// ── movimentação ────────────────────────────────────────────────────────────

export async function menuMovimentacao(m, ctx) {
  const pode = p => pessoas.pode(p);
  const aberta = M.movimentacaoAberta(m);
  const op = [];
  if (aberta && pode("movimentar")) {
    op.push({ chave: "concluir", rotulo: "Concluir", explica: "a frota retornou ou o serviço foi concluído" });
  }
  // (22/12/2026) para mandar de novo ou cobrar: a mensagem do pedido, a mesma de quando foi registrado
  if (aberta) {
    op.push({ chave: "mandar", rotulo: "Mandar no grupo", explica: "a mensagem do pedido, pronta para o grupo da operação" });
  }
  if (!m.cancelada && pode("movimentar")) {
    op.push({ chave: "editar", rotulo: "Editar", explica: "o que fazer, onde, prioridade, prazo e detalhes" });
  }
  if (aberta && pode("movimentar")) {
    op.push({ chave: "prazo", rotulo: m.prometida_para ? "Alterar o prazo" : "Definir o prazo" });
  }
  if (!m.cancelada && pode("movimentar") && (M.atrasoMovimentacao(m) > 0 || m.motivo_atraso || m.justificativa)) {
    op.push({ chave: "justificar", rotulo: m.motivo_atraso ? "Alterar a justificativa" : "Justificar",
      explica: "motivo do atraso e responsável" });
  }
  if (m.chegou_em && !m.cancelada && pode("aprovar")) {
    if (!m.aprovada) op.push({ chave: "aprovar", rotulo: "Aprovar" });
    op.push({ chave: "devolver", rotulo: "Devolver à operação", perigo: true,
      explica: "o PCM não confirmou — volta a ficar em aberto, com o motivo" });
  }
  if (aberta && !m.cancelada && pode("movimentar")) {
    op.push({ chave: "cancelar", rotulo: "Cancelar a movimentação", perigo: true,
      explica: "não será realizada — exige motivo" });
  }
  if (pode("editar_atividade")) {
    op.push({ chave: "excluir", rotulo: "Excluir", perigo: true,
      explica: "deixa de aparecer nas telas; o histórico é mantido e a exclusão pode ser desfeita" });
  }
  if (!op.length) return;

  const r = await escolher(`${m.frota || "Movimentação"} · ${tituloMov(m)}`, op);
  if (r === "concluir") return concluirMov(m);
  if (r === "mandar") return mandarPedido(m);    // ainda no toque da opção: o compartilhar precisa dele
  if (r === "editar") return editarMov(m);
  if (r === "prazo") return prometerData(m);
  if (r === "justificar") return justificar(m, "movimentacao");
  if (r === "aprovar") return aprovar(m);
  if (r === "devolver") return devolver(m);
  if (r === "cancelar") return cancelarMov(m);
  if (r === "excluir") return gravarCom("Excluir",
    "A movimentação deixa de aparecer nas telas. O histórico é mantido, e a exclusão pode ser desfeita pela aba Registro.",
    () => ev.excluir(m, "", "movimentacao"), "Excluir", "Excluída.");
}

// ── preventiva ──────────────────────────────────────────────────────────────

export async function menuPreventiva(p, ctx) {
  const pode = x => pessoas.pode(x);
  const aberta = M.preventivaAberta(p);
  const op = [];
  if (aberta && pode("disponibilidade")) {
    op.push({ chave: "disponivel", rotulo: "Informar liberação", explica: "data em que a frota fica disponível para a manutenção" });
  }
  if (!p.excluida && pode("parada")) {
    op.push({ chave: "editar", rotulo: "Editar", explica: "frota, preventivas, vencimento, local, HH, OS e observação" });
  }
  if (aberta && pode("parada")) {
    op.push(p.dia_parada
      ? { chave: "parada", rotulo: "Reprogramar a parada", explica: `hoje em ${p.dia_parada.split("-").reverse().slice(0, 2).join("/")} — exige motivo` }
      : { chave: "parada", rotulo: "Programar a parada", explica: "data em que a frota entra em manutenção" });
    if (!p.entregue_em) op.push({ chave: "chegou", rotulo: "A frota já chegou na oficina", explica: p.dia_parada ? "anotar o dia da chegada" : "mesmo sem a parada marcada" });
    op.push({ chave: "andamento", rotulo: p.em_andamento ? "Retirar de em andamento" : "Marcar em andamento" });
    if (pode("preventiva_feita")) op.push({ chave: "feita", rotulo: M.passoPreventiva(p) === "baixa" ? "Dar a baixa" : "Já realizada",
      explica: M.passoPreventiva(p) === "baixa" ? "preventiva concluída, com a data" : "adiantar: dá a baixa direto, sem os passos que faltam" });
    op.push({ chave: "mes", rotulo: "Adiar para o próximo mês", explica: "sai da contagem deste mês, com o motivo" });
    op.push({ chave: "cancelar", rotulo: "Cancelar", perigo: true, explica: "não será executada neste mês" });
  }
  if (M.preventivaFeita(p) && !p.fechada_em && pode("preventiva_feita")) {
    op.push({ chave: "fechar", rotulo: "Fechar a OS", explica: "o dia em que a OS foi encerrada no Protheus" });
  }
  if (!aberta && !p.fora && pode("parada")) {
    op.push({ chave: "reabrir", rotulo: "Reabrir", explica: "volta para o plano do mês" });
  }
  if (pode("editar_atividade")) {
    op.push({ chave: "excluir", rotulo: "Excluir do plano", perigo: true,
      explica: "deixa de aparecer nas telas; o histórico é mantido e a exclusão pode ser desfeita" });
  }
  if (!op.length) return;

  const r = await escolher(`${p.frota || "Preventiva"} · ${p.plano || M.nomeDoPlano(p)}`, op);
  if (r === "editar") return editarPreventiva(p);
  if (r === "disponivel") return informarDisponibilidade(p);
  if (r === "parada") return marcarParada(p);
  if (r === "andamento") return andamento(p, !p.em_andamento);
  if (r === "chegou") return registrarEntregaPrev(p);
  if (r === "fechar") return fecharOSPrev(p);
  if (r === "feita") return darPorFeita(p);
  if (r === "mes") return passarParaOMesSeguinte(p);
  if (r === "cancelar") return cancelarPrev(p);
  if (r === "reabrir") return reabrirPrev(p);
  if (r === "excluir") return gravarCom("Excluir do plano",
    `A ${M.nomeDoPlano(p)} deixa de aparecer nas telas. O histórico é mantido, e a exclusão pode ser desfeita pela aba Registro.`,
    () => ev.excluir(p, "", "preventiva"), "Excluir", "Excluída.");
}

