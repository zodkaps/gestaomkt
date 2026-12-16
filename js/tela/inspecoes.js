// Inspeções (15/12/2026, pedido do Mateus): o inspetor registra o que olhou na frota — livre ou com o checklist de
// referência — no tablet, no pátio, com ou sem sinal; o PCM programa as inspeções do mês (a aba Preventivas, na troca
// Inspeções) e trata as irregularidades. As regras estão no banco (sql/09_inspecoes.sql e sql/10_inspecao_livre.sql);
// o rascunho mora primeiro no aparelho e sobe sozinho (js/inspecoes/banco.js).
//
// O Início junta o que o inspetor precisa para trabalhar: começar, os rascunhos dele e a programação do mês (a mesma
// lista da aba Preventivas, com a situação da programação e a da inspeção — js/inspecoes/programacao.js). Uma lista
// só: a programação não é copiada para cá, é lida da fita (a função `programacao_inspecoes` do sql/10).
//
// Endereços: #/inspecoes?a=<aba> (inicio, historico, tratamento, indicadores, checklist; o antigo `nova` abre o
// Início); ?nova=1 começar (&p=<id> a inspeção do plano que ela cumpre); ?r=<id> o rascunho aberto (&reg=<chave>
// abre o registro; &v=conferir a conferência); ?i=<id> a ficha de uma inspeção.

import * as pessoas from "../pessoas.js";
import * as M from "../modelo.js";
import * as R from "../inspecoes/regras.js";
import * as P from "../inspecoes/programacao.js";
import * as B from "../inspecoes/banco.js";
import * as L from "../inspecoes/local.js";
import { mesDaData, mesDoPlano } from "../decisoes.js";
import { chaveFrota } from "../texto.js";
import { el, limpar, br, brCurto, erro, caixa, vazio, chip } from "../ui.js";
import { icone } from "../icones.js";
import { voltar, chipProgramacao, juntarInspecoes, rotuloProgramacao } from "./insp_editor.js";
import { colunaRelatorio } from "./insp_historico.js";

// As abas, na ordem do uso; quem vê cada uma. O inspetor começa e acompanha; o PCM trata e acompanha os números;
// quem tem a marca do checklist (inspecoes_admin) cuida dele.
const ABAS = [
  ["inicio", "Início", "", () => true],
  ["historico", "Histórico", "", () => true],
  ["tratamento", "Tratamento PCM", "PCM", () => pessoas.papel() === "pcm"],
  ["indicadores", "Indicadores", "", () => pessoas.papel() === "pcm"],
  ["checklist", "Checklist", "", (a) => a.admin],
];
// os endereços de antes (a aba Nova inspeção virou o Início)
const ANTIGAS = { nova: "inicio" };

const estado = { aba: "inicio", mes: "" };

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const SITUACAO_CHIP = { "Pendente": "", "Em andamento": "andando", "Concluída": "ok", "Atrasada": "vencida", "Reprogramada": "hoje", "Cancelada": "cancelada" };

export async function montar(raiz, ctx, params = new URLSearchParams()) {
  await L.abrir();
  const acesso = { admin: await B.souAdmin().catch(() => false) };
  const abas = ABAS.filter(([, , , ve]) => ve(acesso));
  const pedida = ANTIGAS[params.get("a")] || params.get("a");
  if (pedida && abas.some(([id]) => id === pedida)) estado.aba = pedida;
  if (!abas.some(([id]) => id === estado.aba)) estado.aba = "inicio";
  // sobe o que ficou parado neste aparelho (de outro dia, de antes do sinal voltar)
  B.subirTudo().catch(() => {});

  const ir = (q) => ctx.ir("inspecoes", q);
  const voltarPara = "a=" + estado.aba;
  const desmontes = [];
  const sair = () => { for (const f of desmontes.splice(0)) { try { f(); } catch (e) { /* segue */ } } B.soltarFotos(); };

  const rid = params.get("r"), iid = params.get("i");
  if (rid) {
    const { editor } = await import("./insp_editor.js");
    await editor(raiz, rid, { ir, desmontes, conferir: params.get("v") === "conferir", irAte: params.get("reg") || "", voltarPara });
    return { desmontar: sair };
  }
  if (iid) {
    const { ficha } = await import("./insp_historico.js");
    await ficha(raiz, iid, { ir, ctx, desmontes, admin: acesso.admin, voltarPara });
    return { desmontar: sair };
  }
  if (params.get("nova")) {
    await paginaNova(raiz, { ir, programacaoId: params.get("p") || "", voltarPara });
    return { desmontar: sair };
  }

  // ── as abas (o padrão acessível da Avaliação: os botões uma vez, um painel por aba, setas/Home/End) ──
  const lista = el("div", { class: "abas insp-abas", role: "tablist", "aria-label": "Área das inspeções" });
  const botao = new Map(), painel = new Map();
  for (const [id, rot, curto] of abas) {
    botao.set(id, el("button", { type: "button", role: "tab", class: "aba", id: "insp-aba-" + id, "aria-controls": "insp-painel-" + id,
      "aria-selected": "false", tabIndex: -1, dataset: { aba: id }, onclick: () => abrir(id) },
      curto ? [el("span", { class: "so-largo" }, rot), el("span", { class: "so-curto" }, curto)] : rot));
    painel.set(id, el("div", { class: "insp-corpo", role: "tabpanel", id: "insp-painel-" + id, "aria-labelledby": "insp-aba-" + id, hidden: true }));
  }
  lista.append(...botao.values());
  lista.addEventListener("keydown", (e) => {
    const ids = abas.map(([id]) => id), i = ids.indexOf(estado.aba);
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ids.length - 1 }[e.key];
    if (j === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const alvo = ids[(j + ids.length) % ids.length];
    abrir(alvo);
    botao.get(alvo).focus();
  });
  const sub = el("span", { class: "sub" });
  raiz.append(el("div", { class: "insp" },
    el("div", { class: "cabec" }, el("h1", {}, "Inspeções"), sub, el("div", { class: "espaco" })),
    ...(L.soNaMemoria() ? [el("p", { class: "insp-alerta" }, "Este navegador não deixa guardar dados (aba anônima?): o que não subir para o banco se perde ao fechar a aba.")] : []),
    lista, ...painel.values()));

  async function abrir(id) {
    estado.aba = id;
    history.replaceState(null, "", "#/inspecoes?a=" + id);
    for (const [k, b] of botao) {
      const on = k === id;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      painel.get(k).hidden = !on;
      if (!on) limpar(painel.get(k));
    }
    const p = painel.get(id);
    limpar(p).append(el("p", { class: "insp-carregando" }, "Carregando…"));
    sub.textContent = "";
    try {
      if (id === "inicio") await abaInicio(p, { ir, sub });
      else if (id === "historico") await (await import("./insp_historico.js")).abaHistorico(p, { ir, ctx });
      else await (await import("./insp_pcm.js")).aba(id, p, { ir, ctx, admin: acesso.admin, desmontes });
    } catch (e) {
      limpar(p).append(vazio(e.message || String(e)));
    }
  }
  await abrir(estado.aba);
  return { desmontar: sair };
}

// ── o Início: começar, os rascunhos e a programação do mês ─────────────────

async function abaInicio(p, { ir, sub }) {
  const comErro = (e) => Object.assign([], { erro: e });
  const [meus, plano, insps] = await Promise.all([
    B.meusRascunhos(),
    B.planoDasInspecoes().catch(comErro),
    B.inspecoesParaProgramacao().catch(comErro),
  ]);
  limpar(p);
  if (meus.semSinal || plano.guardado || insps.guardado) sub.textContent = "sem sinal: a programação e as listas são as da última vez";

  p.append(el("div", { class: "insp-comecar" },
    el("button", { type: "button", class: "primario insp-grande", onclick: () => ir("nova=1") }, icone("adicionar", 18), "Nova inspeção"),
    el("p", { class: "insp-nota" }, "Livre (você registra o que olhar) ou com o checklist de referência. " +
      "Se a frota tem inspeção programada no mês, ela se liga à programação ao começar.")));

  if (meus.length) p.append(blocoRascunhos(meus, { ir }));
  p.append(blocoProgramacao(plano, juntarInspecoes(insps, meus), { ir }));
}

function blocoRascunhos(meus, { ir }) {
  return el("section", { class: "insp-bloco" },
    el("h2", { class: "insp-h2" }, plural(meus.length, "rascunho seu", "rascunhos seus")),
    el("div", { class: "insp-cartoes" }, meus.map((m) => {
      const c = R.contarDoResumo(m);
      return el("button", { type: "button", class: "insp-cartao", onclick: () => ir("r=" + m.id) },
        el("div", { class: "insp-cartao-frota" }, m.frota),
        el("div", { class: "insp-cartao-sub" }, `${br(m.data)}${m.local ? " · " + m.local : ""} · ${R.rotuloModo(m)}`),
        el("div", { class: "insp-cartao-pe" }, chipProgramacao(m)),
        el("div", { class: "insp-cartao-pe" },
          plural(c.registros, "registro", "registros"),
          c.irregularidades ? chip(plural(c.irregularidades, "irregularidade", "irregularidades"), "hoje") : null,
          m.incompletos ? chip(plural(m.incompletos, "incompleto", "incompletos"), "hoje") : null,
          m.pendentes > (m.incompletos || 0) ? chip("para subir", "andando") : null,
          R.rascunhoParado(m) ? chip("parado há dias", "vencida") : null),
        el("span", { class: "insp-cartao-acao" }, "Continuar ›"));
    })),
    meus.semSinal ? el("p", { class: "insp-nota" }, "Sem sinal: aparecem só os rascunhos deste aparelho.") : null);
}

/** A programação do mês: as inspeções do plano com a situação de cada uma (a da programação e a da inspeção ligada) e
 *  as feitas sem programação, à parte. Os números do mês contam cada programação uma vez. */
function blocoProgramacao(plano, todas, { ir }) {
  const sec = el("section", { class: "insp-bloco insp-prog" });
  const tit = el("h2", { class: "insp-h2" }, "Programação do mês");
  if (plano.erro) {
    sec.append(tit, el("p", { class: "insp-nota" }, `A programação não abriu: ${plano.erro.message || plano.erro}`));
    return sec;
  }
  const hoje = M.hoje();
  const mesHoje = mesDaData(hoje);
  const meses = [...new Set([mesHoje, ...P.mesesDoPlano(plano)])].sort((a, b) => mesDoPlano(b).localeCompare(mesDoPlano(a)));
  if (!estado.mes || !meses.includes(estado.mes)) estado.mes = mesHoje;
  const fMes = el("select", { class: "insp-mes", "aria-label": "Mês da programação",
    onchange: () => { estado.mes = fMes.value; pintar(); } },
  meses.map((m) => el("option", { value: m, selected: m === estado.mes }, m)));
  const corpo = el("div", { "aria-live": "polite" });
  sec.append(el("div", { class: "insp-prog-cab" }, tit, fMes), corpo);
  if (todas.erro) sec.append(el("p", { class: "insp-nota" }, `As inspeções feitas não abriram agora (${todas.erro.message}): a situação pode estar atrasada.`));

  function pintar() {
    const prog = P.programacaoDoMes(plano, todas, estado.mes, hoje);
    const c = prog.conta;
    const kpi = (rot, val, cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot), el("div", { class: "k-val" }, String(val)));
    limpar(corpo).append(
      el("div", { class: "kpis insp-prog-kpis" },
        kpi("Programadas", c.total), kpi("Pendentes", c.Pendente), kpi("Em andamento", c["Em andamento"]),
        kpi("Concluídas", c["Concluída"], c["Concluída"] ? "ok" : ""), kpi("Atrasadas", c.Atrasada, c.Atrasada ? "vencida" : ""),
        kpi("Reprogramadas", c.Reprogramada)),
      ...(c.canceladas ? [el("p", { class: "insp-nota" }, `${plural(c.canceladas, "cancelada", "canceladas")} à parte, fora da conta.`)] : []),
      prog.linhas.length
        ? el("div", { class: "insp-prog-lista" },
          el("div", { class: "insp-pl insp-pl-cab", "aria-hidden": "true" },
            el("span", {}, "Frota"), el("span", {}, "Prevista"), el("span", {}, "Situação"), el("span", {}, "Inspeção"),
            el("span", {}, "Feita em"), el("span", {}, "Irregularidades"), el("span", {}, "Relatório"), el("span", {})),
          prog.linhas.map((l) => linhaProgramacao(l, { ir })))
        : vazio(`Nenhuma inspeção programada em ${estado.mes}. O PCM programa na aba Preventivas, na troca Inspeções.`),
      ...(prog.naoProgramadas.length ? [
        el("h3", { class: "insp-h3" }, `Não programadas em ${estado.mes}`,
          el("span", { class: "insp-fraco" }, ` · ${plural(prog.naoProgramadas.length, "inspeção extraordinária", "inspeções extraordinárias")}, fora da conta`)),
        el("div", { class: "insp-prog-lista" }, prog.naoProgramadas.map((i) => linhaNaoProgramada(i, { ir })))] : []));
  }
  pintar();
  return sec;
}

// Uma célula da linha; a vazia (sem inspeção, sem data feita…) some no cartão do tablet de pé e do celular, onde o
// "—" só ocupava lugar, e aparece com o traço na linha da tela larga.
const celula = (classe, vazia, ...filhos) => el("div", { class: classe + (vazia ? " vazia" : "") }, ...filhos);

function linhaProgramacao(l, { ir }) {
  const { p } = l, i = l.inspecao;
  const minha = i && i.situacao === "rascunho" && i.registrada_por === pessoas.nome();
  let acao = null;
  if (minha) acao = el("button", { type: "button", class: "mini primario", onclick: () => ir("r=" + i.id) }, "Continuar");
  else if (i) acao = el("button", { type: "button", class: "mini", onclick: () => ir("i=" + i.id) }, "Ver");
  else if (!l.cancelada && l.situacao !== "Concluída" && !p.adiada) {
    // (16/12/2026, revisão visual) contornado: com o botão cheio em cada linha, a coluna azul pesava a lista; o cheio
    // fica para o "Continuar" (a inspeção que a pessoa já começou) e para a "Nova inspeção" do alto
    acao = el("button", { type: "button", class: "mini insp-comecar", onclick: () => ir("nova=1&p=" + encodeURIComponent(p.id)) }, "Começar");
  }
  const irr = i ? (Number(i.irr_checklist) || 0) + (Number(i.irr_adicionais) || 0) : 0;
  const p1 = i ? Number(i.irr_p1) || 0 : 0;
  const quem = i ? null : l.semRegistro ? "baixa dada sem o registro da inspeção" : p.inspetor ? `responsável: ${p.inspetor}` : "";
  const concluida = !!(i && i.situacao === "concluida");
  return el("article", { class: "insp-pl" + (l.cancelada ? " cancelada" : "") },
    celula("insp-pl-frota", false, el("b", {}, p.frota)),
    celula("insp-pl-data", false, el("span", { class: "insp-rot-cel" }, "Prevista "),
      l.prevista ? br(l.prevista) : "sem data",
      l.original ? el("span", { class: "insp-fraco" }, ` (era ${brCurto(l.original)})`) : null),
    celula("insp-pl-sit", false, chip(l.situacao, SITUACAO_CHIP[l.situacao] || ""),
      p.adiada ? el("span", { class: "insp-fraco" }, " para o mês seguinte") : null),
    celula("insp-pl-insp", !i && !quem, el("span", { class: "insp-rot-cel" }, "Inspeção "),
      i ? [el("span", {}, i.numero || R.SITUACOES_INSPECAO[i.situacao] || i.situacao), el("span", { class: "insp-fraco" }, ` · ${i.inspetor}`)]
        : el("span", { class: "insp-fraco" }, quem || "—")),
    celula("insp-pl-efetiva", !l.efetiva, el("span", { class: "insp-rot-cel" }, "Feita em "), l.efetiva ? br(l.efetiva) : "—"),
    celula("insp-pl-irr", !i, el("span", { class: "insp-rot-cel" }, "Irregularidades "),
      !i ? "—" : irr ? [el("b", {}, String(irr)), p1 ? [" ", chip(`${p1} P1`, "p1")] : null] : el("span", { class: "insp-fraco" }, "nenhuma")),
    celula("insp-pl-rel", !concluida, concluida ? colunaRelatorio(i, { curto: true }) : null),
    celula("insp-pl-acao", !acao, acao));
}

function linhaNaoProgramada(i, { ir }) {
  const minha = i.situacao === "rascunho" && i.registrada_por === pessoas.nome();
  const irr = (Number(i.irr_checklist) || 0) + (Number(i.irr_adicionais) || 0);
  const p1 = Number(i.irr_p1) || 0;
  const concluida = i.situacao === "concluida";
  return el("article", { class: "insp-pl" },
    celula("insp-pl-frota", false, el("b", {}, i.frota)),
    celula("insp-pl-data", false, el("span", { class: "insp-rot-cel" }, "Data "), br(i.data)),
    celula("insp-pl-sit", false, chip("Não programada", "")),
    celula("insp-pl-insp", false, el("span", { class: "insp-rot-cel" }, "Inspeção "),
      el("span", {}, i.numero || R.SITUACOES_INSPECAO[i.situacao] || i.situacao), el("span", { class: "insp-fraco" }, ` · ${i.inspetor}`)),
    celula("insp-pl-efetiva", !concluida, el("span", { class: "insp-rot-cel" }, "Feita em "),
      concluida ? br(P.diaLocal(i.concluida_em) || i.data) : "—"),
    celula("insp-pl-irr", false, el("span", { class: "insp-rot-cel" }, "Irregularidades "),
      irr ? [el("b", {}, String(irr)), p1 ? [" ", chip(`${p1} P1`, "p1")] : null] : el("span", { class: "insp-fraco" }, "nenhuma")),
    celula("insp-pl-rel", !concluida, concluida ? colunaRelatorio(i, { curto: true }) : null),
    celula("insp-pl-acao", false, el("button", { type: "button", class: "mini" + (minha ? " primario" : ""),
      onclick: () => ir((minha ? "r=" : "i=") + i.id) }, minha ? "Continuar" : "Ver")));
}

// ── começar uma inspeção ───────────────────────────────────────────────────

const lembrarForma = (v) => { try { localStorage.setItem("insp_forma", v); } catch (e) { /* sem guardar */ } };
const formaLembrada = () => { try { return localStorage.getItem("insp_forma") || ""; } catch (e) { return ""; } };

async function paginaNova(raiz, { ir, programacaoId = "", voltarPara = "a=inicio" }) {
  const area = el("div", { class: "insp insp-nova-pag" }, voltar(ir, voltarPara), el("p", { class: "insp-carregando" }, "Carregando…"));
  raiz.append(area);
  const comErro = (e) => Object.assign([], { erro: e });
  const [ck, frs, meus, plano, insps] = await Promise.all([
    B.checklist().catch((e) => ({ erro: e, modelos: [], grupos: [], componentes: [] })),
    B.frotas().catch(() => []),
    B.meusRascunhos().catch(() => []),
    B.planoDasInspecoes().catch(comErro),
    B.inspecoesParaProgramacao().catch(comErro),
  ]);
  const todas = juntarInspecoes(insps, meus);
  const hoje = M.hoje();
  const mesHoje = mesDaData(hoje);
  const pedida = programacaoId ? plano.find((x) => x.id === programacaoId) || null : null;

  // a frota (da lista, ou digitada e marcada para o PCM conferir), a data e o lugar
  const dl = el("datalist", { id: "insp-frotas" }, frs.map((f) => el("option", { value: f.frota }, f.tipo || "")));
  const fFrota = el("input", { type: "text", id: "insp-frota", list: "insp-frotas", autocomplete: "off", spellcheck: false,
    maxLength: R.LIMITES.frota, placeholder: "Digite ou escolha a frota", required: true, value: pedida ? pedida.frota : "" });
  const fData = el("input", { type: "date", id: "insp-data", value: hoje, max: hoje, required: true });
  const fLocal = el("input", { type: "text", id: "insp-local", maxLength: R.LIMITES.local, placeholder: "Pátio, oficina, cliente… (opcional)" });
  const dica = el("div", { class: "insp-dica-frota", "aria-live": "polite" });

  // a forma: livre ou com o checklist de referência
  const nCk = ck.componentes.filter((c) => c.ativo).length;
  let forma = formaLembrada() === "checklist" && nCk ? "checklist" : "livre";
  const FORMAS = [
    ["livre", "Livre", "Você registra cada componente que olhar: o sistema, o componente, a condição, a descrição e as fotos."],
    ["checklist", "Checklist de referência", nCk
      ? `Os ${plural(nCk, "componente", "componentes")} do checklist aparecem como guia, por sistema. Nada é obrigatório, e o que não estiver nele entra como registro livre.`
      : ck.erro ? `O checklist não abriu agora (${ck.erro.message}).` : "O checklist ainda não tem componentes ativos."],
  ];
  const fForma = el("div", { class: "insp-formas", role: "radiogroup", "aria-labelledby": "insp-forma-rot" },
    FORMAS.map(([v, t, det]) => el("label", { class: "insp-forma" },
      el("input", { type: "radio", name: "insp-forma", value: v, checked: v === forma, disabled: v === "checklist" && !nCk,
        onchange: () => { forma = v; } }),
      el("span", { class: "insp-forma-txt" }, el("b", {}, t), el("small", {}, det)))));

  // a programação do mês: as da frota ainda em aberto (a pedida, ou a do mês de hoje, já vem escolhida)
  let abertas = [], escolha = pedida ? pedida.id : null, frotaAntes = "";
  const fProg = el("select", { id: "insp-prog", onchange: () => { escolha = fProg.value; } });
  const notaProg = el("p", { class: "insp-nota", "aria-live": "polite" });
  const pintarProg = () => {
    const v = fFrota.value.trim();
    if (chaveFrota(v) !== frotaAntes) {
      frotaAntes = chaveFrota(v);
      if (!pedida || chaveFrota(pedida.frota) !== frotaAntes) escolha = null;
    }
    abertas = v && !plano.erro ? P.abertasDaFrota(plano, todas, v, chaveFrota) : [];
    limpar(fProg).append(...abertas.map((l) => el("option", { value: l.p.id }, rotuloProgramacao(l))),
      el("option", { value: "" }, "Não programada (extraordinária)"));
    const doMes = abertas.find((l) => l.p.mes === mesHoje);
    fProg.value = escolha !== null && (escolha === "" || abertas.some((l) => l.p.id === escolha)) ? escolha : doMes ? doMes.p.id : "";
    fProg.disabled = !v || !abertas.length;
    notaProg.textContent = plano.erro ? `A programação do mês não abriu (${plano.erro.message}). A inspeção começa como não programada; dá para ligar depois, em Editar dados.`
      : !v ? "Digite a frota para ver se ela tem inspeção programada."
        : abertas.length ? "A inspeção cumpre a programação escolhida: ao concluir, a programação fica concluída."
          : "Esta frota não tem inspeção programada em aberto: a inspeção fica como não programada.";
  };
  const pintarDica = () => {
    const v = fFrota.value.trim();
    const achada = R.acharFrota(v, frs);
    limpar(dica);
    if (v) {
      if (achada) dica.append(chip(achada.tipo || "tipo não cadastrado", achada.tipo ? "ok" : ""), " ",
        achada.frota !== R.limparFrota(v) ? `vai como ${achada.frota}` : "");
      else dica.append(chip("fora da lista", "hoje"), " vai marcada para o PCM conferir");
    }
    pintarProg();
  };
  fFrota.addEventListener("input", pintarDica);

  const bComecar = el("button", { type: "submit", class: "primario insp-grande" }, "Começar a inspeção");
  const form = el("form", { class: "insp-nova", onsubmit: async (e) => {
    e.preventDefault();
    const v = fFrota.value.trim();
    if (!v) { fFrota.focus(); erro("Escolha ou digite a frota."); return; }
    const achada = R.acharFrota(v, frs);
    const frota = achada ? achada.frota : R.limparFrota(v);
    const prog = abertas.find((l) => l.p.id === fProg.value) || null;
    // não duplicar: a mesma frota já tem rascunho seu aberto
    const ja = meus.find((m) => chaveFrota(m.frota) === chaveFrota(frota));
    if (ja) {
      const r = await caixa({ titulo: "Já existe um rascunho desta frota",
        corpo: el("p", {}, `Você já começou a inspeção da ${ja.frota} em ${br(ja.data)}. Continuar a que existe ou começar outra?`),
        acoes: [{ rotulo: "Cancelar", valor: "" }, { rotulo: "Começar outra", valor: "outra" },
          { rotulo: "Continuar a que existe", classe: "primario", valor: "continuar" }] });
      if (r === "continuar") { ir("r=" + ja.id); return; }
      if (r !== "outra") return;
    }
    bComecar.disabled = true;
    try {
      lembrarForma(forma);
      const r = await B.Rascunho.nova({ frota, frota_na_lista: !!achada, tipo_veiculo: achada ? achada.tipo : "",
        data: fData.value, local: fLocal.value, modo: forma, programacao: prog ? prog.p : null }, ck.erro ? null : ck);
      ir("r=" + r.doc.id);
    } catch (x) {
      erro(x.message);
      bComecar.disabled = false;
    }
  } },
  el("div", { class: "insp-form-linha" },
    el("label", { class: "campo insp-campo-frota" }, el("span", {}, "Frota"), fFrota, dl, dica),
    el("label", { class: "campo" }, el("span", {}, "Data"), fData),
    el("label", { class: "campo insp-campo-local" }, el("span", {}, "Local"), fLocal)),
  el("div", { class: "campo" }, el("span", { id: "insp-forma-rot" }, "Forma da inspeção"), fForma),
  el("label", { class: "campo" }, el("span", {}, "Programação do mês"), fProg, notaProg),
  el("p", { class: "insp-nota" }, `Inspetor: ${pessoas.nome()}. Tudo fica guardado neste aparelho enquanto você preenche, e sobe para o banco quando houver sinal.`),
  bComecar);

  limpar(area).append(voltar(ir, voltarPara), el("h1", { class: "insp-titulo" }, "Nova inspeção"),
    ...(pedida ? [el("p", { class: "insp-alerta" }, `Começando a inspeção programada da ${pedida.frota} (${pedida.mes}${P.dataPrevista(pedida) ? ", prevista " + br(P.dataPrevista(pedida)) : ""}).`)] : []),
    ...(programacaoId && !pedida && !plano.erro ? [el("p", { class: "insp-alerta" }, "Essa programação não está mais no plano (foi tirada ou cancelada). A inspeção pode começar como não programada.")] : []),
    form);
  pintarDica();
  if (!pedida) fFrota.focus();
}
