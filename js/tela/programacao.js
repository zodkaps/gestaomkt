// Programação — a aba principal da planilha, no site.
//
// Todas as atividades numa lista só, em blocos por frota, com a Situação
// colorida na frente. O que muda de uma pergunta para outra é o recorte: a
// semana (o padrão: o que está feito e o que não está NESTA semana), tudo que
// está em aberto, só a carteira, ou tudo. E a faixa de situações no alto diz,
// em números, o que a grade mostra em cor — e filtra com um clique.
//
// A carteira deixou de ser uma tela à parte: na planilha ela é a situação "Na
// carteira", e aqui também. Programar várias de uma vez continua: marca e
// programa.

import * as ev from "../eventos.js";
import * as M from "../modelo.js";
import * as pessoas from "../pessoas.js";
import { el, limpar, brCurto, caixa, campo } from "../ui.js";
import { criarNova, programarEmLote, gravarOS, retirarDaProgramacao, concluirEmLote, escolherExecutantes } from "./comum.js";
import { imprimirSemana, imprimirPorFrota, imprimirFrota, imprimirPorExecutante } from "./imprimir.js";
import { grade, faixaSituacoes, progresso, natural, repintarMantendoFoco } from "./grade.js";
import { busca as semAcento } from "../texto.js";

// O recorte sobrevive à troca de tela: voltar para a Programação depois de
// abrir a Semana não pode jogar fora o filtro que estava montado.
const estado = {
  periodo: "semana",              // semana | abertas | carteira | tudo
  ano: null, semana: null,
  situacoes: new Set(),
  frota: "", busca: "",
  agrupar: "frota",
  semOS: false,                   // só as que ainda não têm OS — em aberto ou já concluídas
};
const sel = new Set();
// Falta a OS: em aberto ou já concluída (a OS do Protheus às vezes só sai
// depois do serviço). A cancelada não precisa.
const faltaOS = a => !a.os && !a.cancelada && !a.excluida;

export async function montar(raiz, ctx, params) {
  const agora = M.semanaAtual();
  if (estado.semana == null) { estado.ano = agora.ano; estado.semana = agora.semana; }
  const pedido = params.get("m");
  if (pedido && ["semana", "abertas", "carteira", "tudo"].includes(pedido)) {
    estado.periodo = pedido;
    estado.situacoes.clear();
  }
  if (params.get("s")) { estado.semana = Number(params.get("s")); estado.ano = Number(params.get("a")) || agora.ano; }
  if (params.get("os") === "sem") estado.semOS = true;
  // Vindo dos Resultados: a situação e a frota em que ele clicou.
  if (params.get("sit")) { estado.periodo = pedido || "semana"; estado.situacoes = new Set([params.get("sit")]); }
  if (params.get("f") != null && params.get("f") !== "") estado.frota = params.get("f");

  const fBusca = el("input", { class: "busca", type: "search", value: estado.busca,
    placeholder: "frota, OS, atividade, executante…",
    oninput: () => { estado.busca = fBusca.value; pintarCorpo(); } });
  // A frota se PESQUISA: no tablet, rolar a lista inteira de frotas para achar
  // a F-969 era o gargalo. Digitar "969" já filtra; escolher na lista, ou
  // digitar o nome inteiro, mostra só aquela.
  const fFrota = el("input", { class: "busca-frota", type: "search", value: estado.frota,
    placeholder: "Frota", list: "dl-frotas-prog", autocomplete: "off", spellcheck: false,
    title: "Digite parte do número da frota — ex.: 969",
    oninput: () => { estado.frota = fFrota.value.trim(); pintarCorpo(); } });
  const dlFrota = el("datalist", { id: "dl-frotas-prog" });
  const rotSemana = el("b", {});
  // "Só sem OS": a fila do que falta lançar. Com ela ligada, a coluna OS vira
  // uma coluna de campos — digita, Enter, desce para a próxima.
  const bSemOS = el("button", { class: "fsit hoje filtro-os",
    title: "Mostrar só as em aberto que ainda não têm OS",
    onclick: () => { estado.semOS = !estado.semOS; pintarCorpo(); } });

  const botaoPeriodo = (id, rotulo) => el("button", {
    class: "seg-op", dataset: { p: id },
    onclick: () => { estado.periodo = id; estado.situacoes.clear(); pintar(); },
  }, rotulo);
  const periodos = el("div", { class: "segmentos" },
    el("span", { class: "seg-sem", dataset: { p: "semana" } },
      el("button", { class: "seg-op seta", title: "Semana anterior", onclick: () => andar(-1) }, "‹"),
      el("button", { class: "seg-op", dataset: { p: "semana" },
        onclick: () => { estado.periodo = "semana"; estado.situacoes.clear(); pintar(); } }, rotSemana),
      el("button", { class: "seg-op seta", title: "Próxima semana", onclick: () => andar(1) }, "›")),
    botaoPeriodo("abertas", "Em aberto"),
    botaoPeriodo("carteira", "Carteira"),
    botaoPeriodo("tudo", "Tudo"));

  // Imprimir: na semana, a semana inteira — uma folha por frota; nos outros
  // recortes, o que está na tela. Cada bloco de frota tem o seu botão.
  const bImprimir = el("button", { title: "Uma folha por frota, com as pendências em aberto",
    onclick: () => estado.periodo === "semana"
      ? imprimirSemana(estado.ano, estado.semana)
      : imprimirPorFrota(filtrar(doPeriodo()), rotuloRecorte()) });
  const rotuloRecorte = () => estado.periodo === "semana"
    ? (() => { const d = M.datasDaSemana(estado.ano, estado.semana);
      return `semana ${estado.semana} · ${brCurto(d[0])} a ${brCurto(d[4])}`; })()
    : estado.periodo === "carteira" ? "carteira" : "";
  // De volta à semana de hoje, quando se andou para outra.
  const bSemanaAtual = el("button", { class: "discreto", title: "Voltar para a semana de hoje",
    onclick: () => { Object.assign(estado, { ...M.semanaAtual(), periodo: "semana" }); estado.situacoes.clear(); pintar(); } },
    "Semana atual");
  const topoResumo = el("div", {});
  const barraSel = el("div", { class: "barra-sel", hidden: true });
  // "Programar várias" abre a barra antes de marcar qualquer coisa: sem isto,
  // a programação em lote só aparecia para quem descobrisse as caixinhas.
  let selecionando = false;
  const bVarias = pessoas.pode("programar") ? el("button", { class: "fsit programar-varias", type: "button",
    title: "Marcar várias e programar de uma vez (semana, dia, equipe)",
    onclick: () => { selecionando = true; pintarBarraSel(); barraSel.scrollIntoView({ block: "nearest" }); } },
  "Programar várias") : null;
  // Cada filtro ligado vira uma etiqueta com ×. O recorte sobrevive à troca
  // de tela (ver `estado`), e sem isto um filtro esquecido escondia metade da
  // lista sem ninguém perceber.
  const etiquetas = el("div", { class: "etiquetas", hidden: true });
  const corpo = el("div", {});

  raiz.append(
    el("div", { class: "cabec" },
      el("h1", {}, "Programação"),
      periodos, bSemanaAtual,
      el("div", { class: "espaco" }),
      bImprimir,
      el("button", { class: "discreto", title: "Folhas por executante, com a escolha de quem",
        onclick: () => imprimirPorExecutante({ frota: frotaExata(doPeriodo()) }) }, "Por executante"),
      pessoas.pode("programar")
        ? el("button", { title: "A mensagem do WhatsApp ou o PDF da inspeção/TOP vira pendências na carteira",
          onclick: async () => { const { colarPendencias } = await import("./colar.js");
            colarPendencias(ctx, { frota: frotaExata(doPeriodo()) || "" }); } }, "Colar inspeção/TOP")
        : null,
      pessoas.pode("programar")
        ? el("button", { class: "primario", onclick: () => criarNova(ctx,
          estado.periodo === "semana" ? { ano: estado.ano, semana: estado.semana } : {}) }, "+ Nova")
        : null),
    topoResumo,
    el("div", { class: "filtros" }, fBusca, fFrota, dlFrota, bSemOS, bVarias,
      el("label", { class: "agrupar" }, "Agrupar por ",
        el("select", { onchange: e => { estado.agrupar = e.target.value; pintarCorpo(); } },
          el("option", { value: "frota", selected: estado.agrupar === "frota" }, "frota"),
          el("option", { value: "dia", selected: estado.agrupar === "dia" }, "dia"),
          el("option", { value: "", selected: estado.agrupar === "" }, "nada")))),
    etiquetas, barraSel, corpo);

  function pintarEtiquetas() {
    const tags = [];
    const tira = (rotulo, fazer) => el("button", { class: "etiqueta", type: "button", title: "Tirar este filtro",
      onclick: () => { fazer(); pintarCorpo(); } }, rotulo, el("span", { class: "x", "aria-hidden": "true" }, "×"));
    if (estado.frota) tags.push(tira(`Frota: ${estado.frota}`, () => { estado.frota = ""; fFrota.value = ""; }));
    if (estado.busca.trim()) tags.push(tira(`Busca: “${estado.busca.trim()}”`, () => { estado.busca = ""; fBusca.value = ""; }));
    for (const s of estado.situacoes) tags.push(tira(`Situação: ${M.rotulo(s)}`, () => estado.situacoes.delete(s)));
    if (estado.semOS) tags.push(tira("Só sem OS", () => { estado.semOS = false; }));
    etiquetas.hidden = !tags.length;
    etiquetas.replaceChildren(...(tags.length ? [el("span", { class: "seg" }, "Filtrando:"), ...tags,
      el("button", { class: "discreto limpar-filtros", type: "button", onclick: () => {
        Object.assign(estado, { frota: "", busca: "", semOS: false });
        estado.situacoes.clear(); fFrota.value = ""; fBusca.value = "";
        pintarCorpo();
      } }, "Limpar filtros")] : []));
  }

  function andar(n) {
    // (29/12/2026) pelo calendário (M.somarSemanas): a conta de 52 ou 53 semanas por ano pulava ou inventava a semana 53
    const { ano, semana } = M.somarSemanas(estado.ano, estado.semana, n);
    Object.assign(estado, { ano, semana, periodo: "semana" });
    estado.situacoes.clear();
    pintar();
  }

  // O recorte de período, antes dos filtros de situação, frota e busca.
  function doPeriodo() {
    const todas = ev.lista().filter(a => a.atividade || a.frota);
    switch (estado.periodo) {
      case "semana": return todas.filter(a => a.semana === estado.semana && a.ano === estado.ano);
      case "abertas": return todas.filter(M.aberta);
      case "carteira": return todas.filter(a => M.aberta(a) && !a.semana);
      default: return todas;
    }
  }

  // "F-969", "f969" e "969" são a mesma pesquisa.
  const chaveFrota = s => semAcento(String(s || "")).replace(/[^a-z0-9]/g, "");

  /** A frota digitada, quando ela é o nome inteiro de uma frota do recorte. */
  function frotaExata(base) {
    const q = chaveFrota(estado.frota);
    if (!q) return "";
    return base.map(a => a.frota).find(f => f && chaveFrota(f) === q) || "";
  }

  function filtrar(lista) {
    const q = semAcento(estado.busca.trim());
    const qf = chaveFrota(estado.frota);
    const exata = frotaExata(lista);
    return lista.filter(a => {
      if (estado.semOS && !faltaOS(a)) return false;
      if (estado.situacoes.size && !estado.situacoes.has(M.situacaoDe(a))) return false;
      if (qf && (exata ? a.frota !== exata : !chaveFrota(a.frota).includes(qf))) return false;
      if (q) {
        const alvo = semAcento([a.frota, a.os, (a.os_outras || []).join(" "), a.servico,
          a.atividade, a.cliente, a.obs, a.motivo, (a.executantes || []).join(" ")].join(" "));
        if (!alvo.includes(q)) return false;
      }
      return true;
    });
  }

  function pintarPeriodo() {
    rotSemana.textContent = `Semana ${estado.semana}`;
    bImprimir.textContent = estado.periodo === "semana" ? `Imprimir semana ${estado.semana}` : "Imprimir";
    const w = M.semanaAtual();
    bSemanaAtual.hidden = estado.periodo === "semana" && estado.semana === w.semana && estado.ano === w.ano;
    for (const b of periodos.querySelectorAll("[data-p]")) {
      b.classList.toggle("on", b.dataset.p === estado.periodo);
    }
  }

  function pintarResumo(base) {
    limpar(topoResumo);
    const vivas = base.filter(a => !a.cancelada);
    const feitas = vivas.filter(M.feita).length;
    let titulo;
    if (estado.periodo === "semana") {
      const d = M.datasDaSemana(estado.ano, estado.semana);
      const r = M.resultados(ev.lista(), estado.ano, estado.semana);
      const pc = v => v == null ? "—" : Math.round(v * 100) + "%";
      titulo = progresso(`Semana ${estado.semana} · ${brCurto(d[0])} a ${brCurto(d[6])}`,
        feitas, vivas.length,
        ` · aderência ao plano ${pc(r.aderencia)} (${r.concluidas_plano} de ${r.plano})` +
        ` · cumprimento geral ${pc(r.cumprimento)} (${r.concluidas} de ${r.total})` +
        " — só oficina interna, como a planilha");
    } else if (estado.periodo === "tudo") {
      titulo = progresso("Todo o acervo", feitas, vivas.length);
    } else {
      titulo = el("div", { class: "progresso so-texto" },
        el("div", { class: "p-num" }, String(vivas.length)),
        el("div", { class: "p-meio" },
          el("div", { class: "p-tit" }, estado.periodo === "carteira"
            ? "em carteira — em aberto, sem semana" : "em aberto, em todas as semanas")));
    }
    topoResumo.append(titulo, faixaSituacoes(base, undefined, estado.situacoes, pintarCorpo));
  }

  let listaNaTela = [];

  function pintarBarraSel() {
    limpar(barraSel);
    // Só o que ainda existe e está em aberto conta: uma marcada que alguém
    // concluiu em outro aparelho não pode ir junto para a semana.
    for (const id of [...sel]) { const a = ev.porId(id); if (!a || !M.aberta(a)) sel.delete(id); }
    if (sel.size) selecionando = false;
    barraSel.hidden = !sel.size && !selecionando;
    if (bVarias) bVarias.hidden = sel.size > 0 || selecionando;
    if (!sel.size && !selecionando) return;
    // As em aberto da lista que está na tela (com o filtro e a busca): com
    // "Vencida" filtrado, marcar todas é marcar todas as vencidas.
    const daLista = listaNaTela.filter(a => M.aberta(a));
    if (!sel.size) {
      barraSel.append(...[
        el("span", { class: "dica-sel" }, "Marque nas caixinhas o que vai programar — ou filtre e marque todas."),
        daLista.length ? el("button", { class: "discreto", onclick: () => { for (const a of daLista) sel.add(a.id); pintarCorpo(); } },
          `Marcar todas (${daLista.length})`) : null,
        el("div", { class: "espaco" }),
        el("button", { onclick: () => { selecionando = false; pintarBarraSel(); } }, "Fechar"),
        el("button", { class: "primario", disabled: true }, "Programar")].filter(Boolean));
      return;
    }
    barraSel.append(...[
      el("b", {}, `${sel.size} marcada${sel.size === 1 ? "" : "s"}`),
      daLista.some(a => !sel.has(a.id))
        ? el("button", { class: "discreto", title: "Marcar todas as em aberto da lista, com o filtro de agora",
          onclick: () => { for (const a of daLista) sel.add(a.id); pintarCorpo(); } }, `Marcar todas (${daLista.length})`)
        : null,
      el("div", { class: "espaco" }),
      el("button", { onclick: () => { sel.clear(); pintarCorpo(); } }, "Desmarcar"),
      pessoas.pode("baixar")
        ? el("button", { title: "Concluir as marcadas: no último dia programado de cada uma, ou numa data só",
          onclick: async () => {
            const alvos = [...sel].map(id => ev.porId(id)).filter(Boolean);
            if (await concluirEmLote(alvos)) sel.clear();
          } }, "Dar baixa")
        : null,
      el("button", { onclick: async () => {
        const alvos = [...sel].map(id => ev.porId(id)).filter(Boolean);
        const eOS = el("input", { inputmode: "numeric", placeholder: "ex.: 022475" });
        const r = await caixa({
          titulo: `Mesma OS para ${alvos.length} atividade${alvos.length === 1 ? "" : "s"}`,
          corpo: el("div", {},
            el("p", { style: "font-size:13px;color:var(--fraco)" },
              "Uma OS do Protheus pode cobrir várias atividades. A OS digitada vai para ",
              "todas as marcadas — inclusive as que já tinham outra, que é trocada."),
            campo("OS", eOS)),
          acoes: [{ rotulo: "Cancelar", valor: false },
            { rotulo: "Gravar", classe: "primario", valor: true }],
        });
        if (r !== true) return;
        if (await gravarOS(alvos, eOS.value)) sel.clear();
      } }, "Mesma OS"),
      el("button", { title: "Designar quem vai fazer as marcadas",
        onclick: async () => {
          const alvos = [...sel].map(id => ev.porId(id)).filter(Boolean);
          if (await escolherExecutantes(alvos)) sel.clear();
        } }, "Executante"),
      [...sel].some(id => ev.porId(id)?.semana != null)
        ? el("button", { title: "Voltam para a carteira, sem semana — um motivo para todas",
          onclick: async () => {
            const alvos = [...sel].map(id => ev.porId(id)).filter(Boolean);
            if (await retirarDaProgramacao(alvos)) sel.clear();
          } }, "Retirar da programação")
        : null,
      el("button", { class: "primario", onclick: async () => {
        const alvos = [...sel].map(id => ev.porId(id)).filter(Boolean);
        if (await programarEmLote(alvos)) sel.clear();
      } }, "Programar")].filter(Boolean));
  }

  function opcoesFrota(base) {
    limpar(dlFrota);
    const lista = [...new Set(base.map(a => a.frota).filter(Boolean))].sort(natural);
    for (const f of lista) dlFrota.append(el("option", { value: f }));
    // Quem chega por um link (Resultados → frota) vê a frota escrita no campo;
    // quem está digitando não tem o texto trocado por baixo dos dedos.
    if (document.activeElement !== fFrota && fFrota.value !== estado.frota) fFrota.value = estado.frota;
  }

  function pintarCorpo() {
    const base = doPeriodo();
    pintarResumo(base);
    const faltam = base.filter(faltaOS).length;
    bSemOS.textContent = "";
    bSemOS.append(el("b", {}, String(faltam)), " sem OS");
    bSemOS.classList.toggle("on", estado.semOS);
    bSemOS.hidden = !faltam && !estado.semOS;
    const itens = filtrar(base);
    listaNaTela = itens;
    pintarEtiquetas();
    repintarMantendoFoco(corpo, () => { limpar(corpo); corpo.append(grade(itens, {
      ctx, agrupar: estado.agrupar || null,
      datas: estado.periodo === "semana" ? M.datasDaSemana(estado.ano, estado.semana) : null,
      selecao: pessoas.pode("programar") ? sel : null,
      carteira: estado.periodo === "carteira",
      imprimirBloco: (frota, lista) => imprimirFrota(frota, lista, rotuloRecorte()),
      aoSelecionar: tudo => (tudo ? pintarCorpo() : pintarBarraSel()),
      vazioTexto: estado.semOS ? "Todas as atividades deste recorte já têm OS."
        : estado.periodo === "semana"
        ? `Nada na semana ${estado.semana} com estes filtros.`
        : "Nada aqui com estes filtros.",
    })); });
    pintarBarraSel();
  }

  function pintar() {
    pintarPeriodo();
    opcoesFrota(doPeriodo());
    pintarCorpo();
  }

  pintar();
  return { desmontar: ev.ouvir(pintar) };
}
