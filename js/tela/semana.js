// Semana — a aba Semana da planilha.
//
// No alto, as mesmas caixas da planilha (programadas, concluídas, aderência,
// cumprimento geral, extra, vencidas), o bloco em HH e a carga por dia de cada
// executante. Embaixo, as atividades da semana na mesma grade da Programação,
// agrupadas por dia — a Programação mostra a semana por frota, aqui ela se lê
// pela agenda.
//
// No computador há também o Quadro (js/tela/quadro.js): os dias em colunas,
// a carteira ao lado, e arrastar o cartão para o dia. Mudar de dia continua
// pedindo o motivo, como na ficha e no "Programar várias".

import * as ev from "../eventos.js";
import * as M from "../modelo.js";
import { el, limpar, brCurto } from "../ui.js";
import { grade, repintarMantendoFoco } from "./grade.js";
import { quadroSemana } from "./quadro.js";

// Lista ou Quadro: a escolha fica para a próxima vez que a Semana abrir.
let modo = "lista";

const n1 = v => (Math.round(v * 10) / 10).toLocaleString("pt-BR");
const pc = v => v == null ? "—" : Math.round(v * 100) + "%";

export async function montar(raiz, ctx, params) {
  const agora = M.semanaAtual();
  let ano = Number(params.get("a")) || agora.ano;
  let semana = Number(params.get("s")) || agora.semana;
  if (params.get("v") === "quadro" || params.get("v") === "lista") modo = params.get("v");

  const rotulo = el("b", {});
  const corpo = el("div", {});
  raiz.append(
    el("div", { class: "cabec" },
      el("h1", {}, "Semana"),
      el("span", { class: "navsem" },
        el("button", { onclick: () => andar(-1), title: "Semana anterior" }, "‹"),
        rotulo,
        el("button", { onclick: () => andar(1), title: "Próxima semana" }, "›")),
      el("button", { onclick: () => { ano = agora.ano; semana = agora.semana; pintar(); } }, "Semana atual"),
      el("div", { class: "segmentos so-largo", role: "group", "aria-label": "Ver como" },
        botaoModo("lista", "Lista"), botaoModo("quadro", "Quadro")),
      el("div", { class: "espaco" }),
      el("button", { onclick: () => ctx.ir("programacao", `m=semana&s=${semana}&a=${ano}`) },
        "Ver por frota na Programação")),
    corpo);

  function botaoModo(id, nome) {
    return el("button", { type: "button", class: "seg-op" + (modo === id ? " on" : ""), dataset: { modo: id },
      title: id === "quadro" ? "Os dias em colunas: arraste da carteira para o dia" : "As atividades da semana em lista, por dia",
      onclick: e => {
        modo = id;
        e.currentTarget.parentNode.querySelectorAll(".seg-op").forEach(b => b.classList.toggle("on", b.dataset.modo === modo));
        pintar();
      } }, nome);
  }

  function andar(n) {
    // (29/12/2026) pelo calendário (M.somarSemanas): a conta de 52 ou 53 semanas por ano pulava ou inventava a semana 53
    ({ ano, semana } = M.somarSemanas(ano, semana, n));
    pintar();
  }

  const kpi = (rot, val, det, cls = "") =>
    el("div", { class: "kpi " + cls },
      el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)),
      det ? el("div", { class: "k-det" }, det) : null);

  function pintar() {
    const focarBusca = !!(document.activeElement && document.activeElement.classList.contains("q-busca"));
    limpar(corpo);
    const todas = ev.lista();
    const r = M.resultados(todas, ano, semana);
    const h = M.semanaEmHH(todas, ano, semana);
    rotulo.textContent = `${semana}/${ano} · ${brCurto(r.datas[0])} a ${brCurto(r.datas[6])}`;

    // O Quadro ocupa a tela: os números da semana viram uma linha só em cima,
    // para os dias caberem inteiros sem rolar a página no meio do arrasto.
    // No celular não há quadro (arrastar com o dedo numa lista que rola não
    // funciona): lá a Semana é sempre a lista.
    if (modo === "quadro" && window.matchMedia("(min-width: 861px)").matches) {
      corpo.append(el("p", { class: "q-resumo" },
        el("b", {}, String(r.plano)), " programadas · ",
        el("b", {}, String(r.concluidas_plano)), " concluídas do plano · aderência ",
        el("b", {}, pc(r.aderencia)), " · ",
        el("b", {}, String(r.vencidas)), ` vencida${r.vencidas === 1 ? "" : "s"} · `,
        el("b", {}, n1(h.hh_plano + h.hh_extra)), " de ", n1(h.capacidade), " HH",
        el("span", { class: "seg" }, " · arraste o cartão para o dia; mudar de dia pede o motivo")));
      corpo.append(quadroSemana({ ano, semana, ctx, focarBusca }));
      return;
    }

    corpo.append(el("div", { class: "titulo-secao" }, "Nesta semana",
      el("span", { class: "n" }, "· só a oficina interna, como a planilha")));
    corpo.append(el("div", { class: "kpis" },
      kpi("Programadas", r.plano, "o plano da semana"),
      kpi("Concluídas", r.concluidas_plano, "do plano", "ok"),
      kpi("Aderência", pc(r.aderencia), "concluídas ÷ programadas"),
      kpi("Cumprimento geral", pc(r.cumprimento), `${r.concluidas} de ${r.total}, incluindo extras`),
      kpi("Extra", r.extra, "incluídas após a programação", "extra"),
      kpi("Vencidas", r.vencidas, "período encerrado sem conclusão", r.vencidas ? "vencida" : "")));
    corpo.append(el("p", { class: "nota" },
      `Fora dos indicadores internos: ${r.terceirizada} em terceiros · ` +
      `${r.canceladas} cancelada${r.canceladas === 1 ? "" : "s"} · ` +
      `em carteira, sem programação: ${r.carteira}.`));

    corpo.append(el("div", { class: "titulo-secao" }, "Em HH",
      el("span", { class: "n" }, "· carga × capacidade da equipe")));
    corpo.append(el("div", { class: "kpis" },
      kpi("HH programado", n1(h.hh_plano), "do plano da semana"),
      kpi("Aderência em HH", pc(h.aderencia_hh), `${n1(h.hh_plano_feito)} HH do plano concluídos`),
      kpi("Capacidade", n1(h.capacidade), `HH programáveis (${String(M.HORAS_DIA).replace(".", ",")} h/dia por pessoa)`),
      kpi("Ocupação", pc(h.ocupacao), "(plano + extra) ÷ capacidade"),
      kpi("HH extra", n1(h.hh_extra), "incluídas após a programação", "extra"),
      kpi("Carteira em HH", n1(h.hh_carteira), "pendências sem programação"),
      kpi("Backlog em semanas", h.backlog_semanas == null ? "—" : n1(h.backlog_semanas),
        "carteira ÷ capacidade semanal")));

    if (h.carga.length) {
      corpo.append(el("div", { class: "titulo-secao" }, "Carga por dia",
        el("span", { class: "n" }, "· HH por pessoa — o HH de cada atividade é dividido entre os executantes e distribuído pelos dias programados")));
      corpo.append(tabelaCarga(h));
    }

    const daSemana = todas.filter(a => (a.atividade || a.frota) &&
      a.semana === semana && a.ano === ano);
    corpo.append(el("div", { class: "titulo-secao" }, "As atividades da semana",
      el("span", { class: "n" }, `· por dia · ${daSemana.length}`)));
    corpo.append(grade(daSemana, { ctx, agrupar: "dia", datas: r.datas,
      vazioTexto: "Semana vazia. Programe pela Programação: marque as atividades e escolha a semana." }));
  }

  function tabelaCarga(h) {
    const corDe = oc => oc > 1 ? "vencida" : oc >= 0.85 ? "hoje" : "";
    return el("div", { class: "rolagem" }, el("table", { class: "tabela carga" },
      el("thead", {}, el("tr", {},
        el("th", {}, "Executante"),
        h.datas.map(d => el("th", { class: "num" }, `${M.DIAS[M.datasDaSemana(ano, semana).indexOf(d)]} ${brCurto(d)}`)),
        el("th", { class: "num" }, "HH na semana"),
        el("th", { class: "num" }, "Capacidade"),
        el("th", { class: "num" }, "Ocupação"))),
      el("tbody", {}, h.carga.map(p => el("tr", {},
        el("td", {}, p.nome),
        p.dias.map(v => el("td", { class: "num" + (v > M.HORAS_DIA ? " c-venc" : "") },
          v ? n1(v) : el("span", { class: "seg" }, "—"))),
        el("td", { class: "num" }, el("b", {}, n1(p.total))),
        el("td", { class: "num" }, n1(p.capacidade)),
        el("td", { class: "num " + corDe(p.ocupacao) }, pc(p.ocupacao)))))));
  }

  pintar();
  return { desmontar: ev.ouvir(() => repintarMantendoFoco(corpo, pintar)) };
}
