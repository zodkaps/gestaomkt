// A tela do pátio: o que a oficina está esperando de você.
//
// Pedro e João Victor abrem isto no celular, em pé, do lado de um caminhão. Não
// precisam de carteira, de HH nem de aderência — precisam de duas perguntas:
// que movimentação está em aberto (e concluir quando terminar), e que frota
// pode parar para preventiva. Qualquer coisa a mais nesta tela é coisa para
// rolar antes de achar o que importa.

import * as ev from "../eventos.js";
import * as M from "../modelo.js";
import * as pessoas from "../pessoas.js";
import { el, limpar, br, cartaoNumero } from "../ui.js";
import { secao, justificar } from "./comum.js";
import { concluirMov, novaMovimentacao, cartaoMov } from "./movimentacoes.js";
import { informarDisponibilidade, cartaoPrev } from "./preventivas.js";

export async function montar(raiz, ctx) {
  const corpo = el("div", {});
  raiz.append(
    el("div", { class: "cabec" },
      el("h1", {}, "Para você"),
      el("div", { class: "espaco" }),
      el("button", { class: "primario", onclick: () => novaMovimentacao(ctx) },
        "+ Movimentação")),
    corpo);

  function pintar() {
    limpar(corpo);
    const hoje = M.hoje();
    const movs = ev.lista("movimentacao");
    // a inspeção do mês também espera a liberação da operação (07/12/2026)
    const prevs = [...ev.lista("preventiva"), ...ev.lista("inspecao")];

    const peso = m => ({ Atrasada: 0, "Vence hoje": 1 })[M.situacaoMovimentacao(m, hoje)] ?? 2;
    const abertas = movs.filter(M.movimentacaoAberta)
      .sort((a, b) => peso(a) - peso(b) ||
        String(a.prometida_para || "9999").localeCompare(String(b.prometida_para || "9999")));
    const atrasadas = abertas.filter(m => M.situacaoMovimentacao(m, hoje) === "Atrasada");
    const devolvidas = abertas.filter(m => m.devolvida);
    const comPCM = movs.filter(M.movimentacaoParaAprovar);
    const semDisp = prevs.filter(p => M.preventivaAberta(p) && M.esperandoQuem(p) === "Operação")
      .sort((a, b) => String(M.venceEfetivo(a) || "9999").localeCompare(String(M.venceEfetivo(b) || "9999")));

    corpo.append(el("div", { class: "numeros", style: "margin-bottom:16px" },
      cartaoNumero(abertas.length, "movimentações em aberto", "", abertas.length ? "alerta" : ""),
      cartaoNumero(atrasadas.length, "atrasadas", "com prazo vencido", atrasadas.length ? "alerta" : ""),
      cartaoNumero(comPCM.length, "aguardando aprovação", "do PCM"),
      cartaoNumero(semDisp.length, "aguardando sua liberação", semDisp.some(M.ehInspecao) ? "para preventiva ou inspeção" : "para preventiva")));

    if (!abertas.length && !semDisp.length) {
      corpo.append(el("p", { class: "nada", style: "font-size:15px;padding:26px 0;text-align:center" },
        "Nenhuma pendência no momento."));
    }

    if (devolvidas.length) {
      corpo.append(secao("Devolvidas pelo PCM — confira e conclua novamente",
        el("div", { class: "lista" }, devolvidas.map(m => cartaoMov(m, ctx, {
          acoes: [el("button", { class: "primario",
            onclick: e => { e.stopPropagation(); concluirMov(m); } }, "Concluir")],
        }))), devolvidas.length));
    }

    // As em aberto separadas por categoria, sempre na mesma ordem — quem
    // executa sabe onde olhar: o que é TOP, o que vai ao fornecedor, o que
    // volta, o que é box. Dentro de cada uma, a atrasada primeiro.
    const normais = abertas.filter(m => !m.devolvida);
    if (normais.length) {
      corpo.append(el("p", { class: "nota" }, "Movimentações em aberto, por categoria — conclua quando terminar."));
      for (const c of M.CATEGORIAS_MOV) {
        const daCat = normais.filter(m => M.categoriaMov(m) === c.id);
        if (!daCat.length) continue;
        const s = secao(`${c.icone}  ${c.nome}`,
          el("div", { class: "lista" }, daCat.map(m => cartaoMov(m, ctx, {
            categoria: false,
            acoes: [el("button", { class: "primario",
              onclick: e => { e.stopPropagation(); concluirMov(m); } }, "Concluir"),
            // Atrasou e ninguém disse por quê: quem está no pátio é quem sabe.
            M.movimentacaoSemJustificativa(m, hoje)
              ? el("button", { onclick: e => { e.stopPropagation(); justificar(m, "movimentacao"); } },
                "Justificar") : null].filter(Boolean),
          }))), daCat.length);
        s.classList.add("sec-cat");
        s.dataset.cat = c.id;
        corpo.append(s);
      }
    }

    if (semDisp.length) {
      corpo.append(secao("Quando esta frota fica disponível para a manutenção?",
        el("div", { class: "lista" }, semDisp.map(p => cartaoPrev(p, ctx, {
          acoes: [el("button", { class: "primario",
            onclick: e => { e.stopPropagation(); informarDisponibilidade(p); } },
            "Informar")],
        }))), semDisp.length));
    }

    // O que ele já respondeu hoje, para dar a sensação de progresso e permitir
    // corrigir um toque errado sem precisar procurar a frota numa lista longa.
    const hojeFeito = ev.log.filter(e => e.ts.slice(0, 10) === hoje &&
      e.autor === pessoas.nome() &&
      ["mov_chegou", "prev_disponivel", "mov_prometida", "criada", "justificada"].includes(e.tipo));
    if (hojeFeito.length) {
      corpo.append(secao("Seus lançamentos de hoje",
        el("div", { class: "lista" }, hojeFeito.slice(-8).reverse().map(e => {
          const alvo = ev.achar(e.alvo);
          const nome = alvo ? (alvo.item.frota || "—") : "—";
          const oq = e.tipo === "mov_chegou" ? `concluída em ${br(e.dados.em)}`
            : e.tipo === "prev_disponivel" ? `liberada ${e.dados.quando === "agora" ? "agora" : "em " + br(e.dados.quando)}`
            : e.tipo === "mov_prometida" ? `prazo ${br(e.dados.para)}`
            : e.tipo === "justificada" ? `justificou: ${e.dados.motivo || e.dados.texto}`
            : "lançada";
          return el("div", { class: "at ok" },
            el("div", { class: "meio" },
              el("div", { class: "tit" }, nome),
              el("div", { class: "sub" }, oq)));
        })), hojeFeito.length));
    }
  }

  pintar();
  return { desmontar: ev.ouvir(pintar) };
}
