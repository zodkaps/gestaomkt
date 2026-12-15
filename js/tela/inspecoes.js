// Inspeções (15/12/2026, pedido do Mateus): o inspetor preenche o checklist no tablet, no pátio, com ou sem sinal; o
// PCM trata as irregularidades. As regras estão no banco (sql/09_inspecoes.sql); o rascunho mora primeiro no
// aparelho e sobe sozinho (js/inspecoes/banco.js). Tablet primeiro: um item por linha, as três respostas em botões
// grandes, o que a resposta pede (justificativa, irregularidade, fotos) logo embaixo, no próprio item.
//
// Endereços: #/inspecoes?a=<aba> (nova, historico, tratamento, indicadores, checklist); ?r=<id> o rascunho aberto
// (&ir=<componente> leva até o item; &v=conferir a conferência); ?i=<id> a ficha de uma inspeção.

import * as pessoas from "../pessoas.js";
import * as M from "../modelo.js";
import * as R from "../inspecoes/regras.js";
import * as B from "../inspecoes/banco.js";
import * as L from "../inspecoes/local.js";
import { el, limpar, br, avisar, erro, confirmar, caixa, vazio, chip } from "../ui.js";
import { icone } from "../icones.js";

// As abas, na ordem do uso; quem vê cada uma. O inspetor preenche e acompanha; o PCM trata e acompanha os números;
// quem tem a marca do checklist (inspecoes_admin) cuida dele.
const ABAS = [
  ["nova", "Nova inspeção", "Nova", () => true],
  ["historico", "Histórico", "", () => true],
  ["tratamento", "Tratamento PCM", "PCM", () => pessoas.papel() === "pcm"],
  ["indicadores", "Indicadores", "", () => pessoas.papel() === "pcm"],
  ["checklist", "Checklist", "", (a) => a.admin],
];

const estado = { aba: "nova" };
// os grupos abertos de cada rascunho (voltar ao rascunho volta como estava)
const gruposAbertos = new Map();

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const hojeISO = () => M.hoje();

export async function montar(raiz, ctx, params = new URLSearchParams()) {
  await L.abrir();
  const pedida = params.get("a");
  const acesso = { admin: await B.souAdmin().catch(() => false) };
  const abas = ABAS.filter(([, , , ve]) => ve(acesso));
  if (pedida && abas.some(([id]) => id === pedida)) estado.aba = pedida;
  if (!abas.some(([id]) => id === estado.aba)) estado.aba = "nova";
  // sobe o que ficou parado neste aparelho (de outro dia, de antes do sinal voltar)
  B.subirTudo().catch(() => {});

  const ir = (q) => ctx.ir("inspecoes", q);
  const desmontes = [];
  const sair = () => { for (const f of desmontes.splice(0)) { try { f(); } catch (e) { /* segue */ } } B.soltarFotos(); };

  const rid = params.get("r"), iid = params.get("i");
  if (rid) {
    await editor(raiz, rid, { ir, desmontes, conferir: params.get("v") === "conferir", irAte: params.get("ir") || "", irrAte: params.get("irr") || "" });
    return { desmontar: sair };
  }
  if (iid) {
    const { ficha } = await import("./insp_historico.js");
    await ficha(raiz, iid, { ir, ctx, desmontes, admin: acesso.admin });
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
    try {
      if (id === "nova") await abaNova(p, { ir, sub });
      else if (id === "historico") await (await import("./insp_historico.js")).abaHistorico(p, { ir, ctx });
      else await (await import("./insp_pcm.js")).aba(id, p, { ir, ctx, admin: acesso.admin, desmontes });
    } catch (e) {
      limpar(p).append(vazio(e.message || String(e)));
    }
  }
  await abrir(estado.aba);
  return { desmontar: sair };
}

// ── a aba Nova inspeção: continuar um rascunho, ou começar ─────────────────

async function abaNova(p, { ir, sub }) {
  const [ck, frs, meus] = await Promise.all([
    B.checklist(), B.frotas().catch(() => []), B.meusRascunhos(),
  ]);
  limpar(p);
  sub.textContent = ck.guardado ? "sem sinal: o checklist e as frotas são os da última vez" : "";

  // os rascunhos de quem entrou: continuar é o caminho mais comum
  if (meus.length) {
    p.append(el("section", { class: "insp-bloco" },
      el("h2", { class: "insp-h2" }, plural(meus.length, "rascunho seu", "rascunhos seus")),
      el("div", { class: "insp-cartoes" }, meus.map((m) => {
        const c = R.contarDoResumo(m);
        const pct = c.total ? Math.round((c.respondidos * 100) / c.total) : 0;
        return el("button", { type: "button", class: "insp-cartao", onclick: () => ir("r=" + m.id) },
          el("div", { class: "insp-cartao-frota" }, m.frota),
          el("div", { class: "insp-cartao-sub" }, `${br(m.data)}${m.local ? " · " + m.local : ""}`),
          el("div", { class: "insp-progresso", role: "img", "aria-label": `${pct}% respondido` }, el("span", { style: `width:${pct}%` })),
          el("div", { class: "insp-cartao-pe" },
            `${c.respondidos} de ${c.total} respondidos`,
            c.irregularidades ? chip(plural(c.irregularidades, "irregularidade", "irregularidades"), "hoje") : null,
            m.pendentes ? chip(`${m.pendentes} para subir`, "andando") : null,
            R.rascunhoParado(m) ? chip("parado há dias", "vencida") : null),
          el("span", { class: "insp-cartao-acao" }, "Continuar ›"));
      }))));
    if (meus.semSinal) p.append(el("p", { class: "insp-nota" }, "Sem sinal: aparecem só os rascunhos deste aparelho."));
  }

  // começar: a frota (da lista, ou digitada e marcada para o PCM conferir), a data e o lugar
  const dl = el("datalist", { id: "insp-frotas" }, frs.map((f) => el("option", { value: f.frota }, f.tipo || "")));
  const fFrota = el("input", { type: "text", id: "insp-frota", list: "insp-frotas", autocomplete: "off", spellcheck: false,
    maxLength: R.LIMITES.frota, placeholder: "Digite ou escolha a frota", required: true });
  const fData = el("input", { type: "date", id: "insp-data", value: hojeISO(), max: hojeISO(), required: true });
  const fLocal = el("input", { type: "text", id: "insp-local", maxLength: R.LIMITES.local, placeholder: "Pátio, oficina, cliente… (opcional)" });
  const dica = el("div", { class: "insp-dica-frota", "aria-live": "polite" });
  const pintarDica = () => {
    const v = fFrota.value.trim();
    const achada = R.acharFrota(v, frs);
    limpar(dica);
    if (!v) return;
    if (achada) dica.append(chip(achada.tipo || "tipo não cadastrado", achada.tipo ? "ok" : ""), " ",
      achada.frota !== R.limparFrota(v) ? `vai como ${achada.frota}` : "");
    else dica.append(chip("fora da lista", "hoje"), " vai marcada para o PCM conferir");
  };
  fFrota.addEventListener("input", pintarDica);
  const bComecar = el("button", { type: "submit", class: "primario insp-grande" }, "Começar a inspeção");
  const form = el("form", { class: "insp-nova", onsubmit: async (e) => {
    e.preventDefault();
    const v = fFrota.value.trim();
    if (!v) { fFrota.focus(); return erro("Escolha ou digite a frota."); }
    const achada = R.acharFrota(v, frs);
    const frota = achada ? achada.frota : R.limparFrota(v);
    // não duplicar: a mesma frota já tem rascunho seu aberto
    const ja = meus.find((m) => R.acharFrota(m.frota, [{ frota }]));
    if (ja && !(await confirmar("Já existe um rascunho desta frota",
      `Você já começou a inspeção da ${ja.frota} em ${br(ja.data)}. Começar outra mesmo assim? (Para continuar a que existe, cancele e toque nela.)`,
      "Começar outra"))) return;
    bComecar.disabled = true;
    try {
      const r = await B.Rascunho.nova({ frota, frota_na_lista: !!achada, tipo_veiculo: achada ? achada.tipo : "",
        data: fData.value, local: fLocal.value }, ck);
      ir("r=" + r.doc.id);
    } catch (x) {
      erro(x.message);
      bComecar.disabled = false;
    }
  } },
  el("h2", { class: "insp-h2" }, "Começar uma inspeção"),
  el("div", { class: "insp-form-linha" },
    el("label", { class: "campo insp-campo-frota" }, el("span", {}, "Frota"), fFrota, dl, dica),
    el("label", { class: "campo" }, el("span", {}, "Data"), fData),
    el("label", { class: "campo insp-campo-local" }, el("span", {}, "Local"), fLocal)),
  el("p", { class: "insp-nota" }, `O checklist tem ${plural(ck.componentes.filter((c) => c.ativo).length, "componente", "componentes")}. ` +
    "Tudo fica guardado neste aparelho enquanto você preenche, e sobe para o banco quando houver sinal."),
  bComecar);
  p.append(form);
}

// ── o rascunho aberto: o checklist ─────────────────────────────────────────

async function editor(raiz, id, { ir, desmontes, conferir, irAte, irrAte }) {
  let rasc;
  try {
    rasc = await B.Rascunho.abrir(id);
  } catch (e) {
    raiz.append(el("div", { class: "insp" }, voltar(ir), vazio(e.message)));
    return;
  }
  desmontes.push(() => rasc.soltar());
  const d = rasc.doc;
  if (d.situacao === "concluida" || !rasc.ehMeu) {
    // concluída (ou de outra pessoa): a ficha mostra, ninguém mexe
    const { ficha } = await import("./insp_historico.js");
    return ficha(raiz, id, { ir, desmontes });
  }
  if (d.situacao === "descartada") {
    raiz.append(el("div", { class: "insp" }, voltar(ir), vazio("Este rascunho foi descartado.")));
    return;
  }
  if (conferir) return conferencia(raiz, rasc, { ir, desmontes });

  const topo = cabecalhoRascunho(rasc, { ir });
  const corpo = el("div", { class: "insp-checklist" });
  const adicionais = el("section", { class: "insp-bloco insp-adicionais" });
  const obs = el("textarea", { id: "insp-obs-gerais", maxLength: R.LIMITES.obs_gerais, rows: 3, value: d.obs_gerais || "",
    placeholder: "O que vale para a inspeção toda (opcional)",
    oninput: () => rasc.mudarCabecalho({ obs_gerais: obs.value }) });
  const pe = el("div", { class: "insp-pe" },
    el("button", { type: "button", class: "primario insp-grande", onclick: () => ir(`r=${id}&v=conferir`) }, "Conferir e concluir ›"));
  raiz.append(el("div", { class: "insp insp-editor" }, voltar(ir), topo.raiz,
    el("div", { class: "insp-acoes-grupos" },
      el("button", { type: "button", class: "discreto", onclick: () => abrirTodos(true) }, "Abrir todos os grupos"),
      el("button", { type: "button", class: "discreto", onclick: () => abrirTodos(false) }, "Fechar todos")),
    corpo, adicionais,
    el("section", { class: "insp-bloco" }, el("label", { class: "campo" }, el("span", {}, "Observações gerais"), obs)),
    pe));

  // os grupos, como sanfona; o primeiro com obrigatório faltando abre sozinho na primeira vez
  const chave = id;
  if (!gruposAbertos.has(chave)) {
    const g0 = R.emGrupos(d.itens).find((g) => g.faltam > 0);
    gruposAbertos.set(chave, new Set(g0 ? [g0.grupo] : []));
  }
  const abertos = gruposAbertos.get(chave);
  const blocos = new Map();     // grupo → { raiz, pintarCab }
  const itens = new Map();      // componente_id → { pintar }
  for (const g of R.emGrupos(d.itens)) {
    const conteudo = el("div", { class: "insp-grupo-itens", id: "grupo-" + slug(g.grupo), hidden: !abertos.has(g.grupo) });
    const cab = el("button", { type: "button", class: "insp-grupo-cab", "aria-expanded": String(abertos.has(g.grupo)),
      "aria-controls": "grupo-" + slug(g.grupo), onclick: () => alternar(g.grupo) });
    const pintarCab = () => {
      const gg = R.emGrupos(d.itens).find((x) => x.grupo === g.grupo) || g;
      limpar(cab).append(
        el("span", { class: "insp-grupo-nome" }, gg.grupo),
        el("span", { class: "insp-grupo-conta" + (gg.respondidos === gg.total ? " completo" : "") }, `${gg.respondidos}/${gg.total}`),
        gg.irregulares ? chip(plural(gg.irregulares, "irregular", "irregulares"), "hoje") : el("span"),
        el("span", { class: "insp-seta", "aria-hidden": "true" }, abertos.has(g.grupo) ? "▾" : "▸"));
    };
    pintarCab();
    for (const x of g.itens) {
      const b = blocoItem(rasc, x.componente_id, { aoMudar: () => { pintarCab(); topo.pintar(); } });
      itens.set(x.componente_id, b);
      conteudo.append(b.raiz);
    }
    const sec = el("section", { class: "insp-grupo" }, cab, conteudo);
    blocos.set(g.grupo, { raiz: sec, cab, conteudo, pintarCab });
    corpo.append(sec);
  }
  function alternar(grupo, abrir = !abertos.has(grupo)) {
    const b = blocos.get(grupo);
    if (!b) return;
    if (abrir) abertos.add(grupo); else abertos.delete(grupo);
    b.conteudo.hidden = !abrir;
    b.cab.setAttribute("aria-expanded", String(abrir));
    b.pintarCab();
  }
  function abrirTodos(abrir) { for (const g of blocos.keys()) alternar(g, abrir); }

  // as irregularidades que não estão no checklist
  const pintarAdicionais = () => {
    const lista = d.irregularidades.filter((r) => r.origem === "adicional");
    limpar(adicionais).append(
      el("div", { class: "insp-adic-cab" },
        el("h2", { class: "insp-h2" }, "Irregularidades fora do checklist"),
        el("button", { type: "button", class: "insp-adic-novo", onclick: () => novaAdicional() }, icone("adicionar", 16), "Adicionar irregularidade")),
      lista.length ? el("div", {}, lista.map((r) => formIrregularidade(rasc, r, { adicional: true, aoMudar: () => { pintarAdicionais(); topo.pintar(); } })))
        : el("p", { class: "insp-nota" }, "O que você viu e não está no checklist entra aqui, à parte: vai para a mesma fila do PCM."));
  };
  async function novaAdicional() {
    const grupos = [...new Set(d.itens.map((x) => x.grupo))];
    const comp = el("input", { type: "text", maxLength: R.LIMITES.componente, placeholder: "Ex.: Para-brisa, chicote do baú" });
    const grp = el("select", {}, el("option", { value: "" }, "Sem grupo"), grupos.map((g) => el("option", { value: g }, g)));
    const r = await caixa({ titulo: "Adicionar irregularidade",
      corpo: el("div", {},
        el("label", { class: "campo" }, el("span", {}, "Componente ou lugar"), comp),
        el("label", { class: "campo" }, el("span", {}, "Grupo (se for de um)"), grp),
        el("p", { class: "insp-nota" }, "Depois de adicionar, descreva, dê a prioridade e tire as fotos.")),
      acoes: [{ rotulo: "Cancelar", valor: false }, { rotulo: "Adicionar", classe: "primario", acao: () => {
        if (!comp.value.trim()) throw new Error("Diga qual é o componente (ou o lugar).");
        return { componente: comp.value, grupo: grp.value };
      } }] });
    if (!r) return;
    try {
      rasc.novaAdicional(r);
      pintarAdicionais();
      topo.pintar();
      const ultimo = adicionais.querySelector(".insp-irr:last-of-type textarea");
      if (ultimo) ultimo.focus();
    } catch (e) { erro(e.message); }
  }
  pintarAdicionais();

  // o alto acompanha cada mudança (sem redesenhar o que a pessoa está digitando)
  desmontes.push(rasc.aoMudar(() => topo.pintar()));
  topo.pintar();

  // levar até um item ou uma irregularidade (a conferência manda para cá)
  const irr = irrAte ? d.irregularidades.find((r) => r.id === irrAte) : null;
  const comp = irAte || (irr && irr.componente_id) || "";
  if (comp && itens.has(comp)) alternar(rasc.item(comp).grupo, true);
  const alvoId = irr ? "irr-" + irr.id : comp ? "item-" + comp : "";
  if (alvoId) {
    requestAnimationFrame(() => {
      const alvo = document.getElementById(alvoId);
      if (alvo) { alvo.scrollIntoView({ block: "center" }); alvo.classList.add("insp-destaque"); setTimeout(() => alvo.classList.remove("insp-destaque"), 2400); }
    });
  }
}

const slug = (t) => String(t).normalize("NFD").replace(/[^\w]+/g, "-").toLowerCase();

function voltar(ir) {
  return el("button", { type: "button", class: "discreto insp-voltar", onclick: () => ir("a=" + estado.aba) }, "‹ Inspeções");
}

/** O alto do rascunho: a frota, o andamento e se está tudo no banco. */
function cabecalhoRascunho(rasc, { ir }) {
  const d = rasc.doc;
  const raiz = el("header", { class: "insp-topo" });
  const pintar = () => {
    const c = rasc.contas();
    const pct = c.total ? Math.round((c.respondidos * 100) / c.total) : 0;
    const st = rasc.estado, pend = rasc.pendentes();
    let sinal, cls;
    if (st.subindo) { sinal = "Subindo para o banco…"; cls = "andando"; }
    else if (!pend) { sinal = "Tudo no banco"; cls = "ok"; }
    else if (st.semRede) { sinal = `Sem sinal: ${plural(pend, "mudança guardada", "mudanças guardadas")} neste aparelho`; cls = "hoje"; }
    else if (st.erro) { sinal = st.erro; cls = "vencida"; }
    else { sinal = `Guardado neste aparelho · ${pend} para subir`; cls = "andando"; }
    limpar(raiz).append(
      el("div", { class: "insp-topo-linha" },
        el("div", { class: "insp-topo-frota" }, d.frota),
        el("div", { class: "insp-topo-dados" },
          el("div", {}, `${br(d.data)}${d.local ? " · " + d.local : ""}`),
          el("div", { class: "insp-fraco" }, `${d.inspetor}${d.tipo_veiculo ? " · " + d.tipo_veiculo : ""}${d.frota_na_lista ? "" : " · frota fora da lista"}`)),
        el("button", { type: "button", class: "discreto", onclick: () => editarDados(rasc).then(pintar) }, "Editar dados")),
      el("div", { class: "insp-topo-linha insp-topo-andamento" },
        el("div", { class: "insp-progresso insp-prog-grande", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(c.total),
          "aria-valuenow": String(c.respondidos), "aria-label": "Itens respondidos" }, el("span", { style: `width:${pct}%` })),
        el("div", { class: "insp-topo-num" }, `${c.respondidos} de ${c.total}`,
          c.obrigatoriosPendentes ? el("span", { class: "insp-fraco" }, ` · faltam ${c.obrigatoriosPendentes} obrigatórios`) : null)),
      el("div", { class: "insp-topo-linha insp-sinal", role: "status" },
        chip(sinal, cls),
        c.irregularidades ? chip(plural(c.irregularidades, "irregularidade", "irregularidades"), "hoje") : null,
        c.fotos ? chip(plural(c.fotos, "foto", "fotos")) : null,
        (st.erro || st.semRede) && pend ? el("button", { type: "button", class: "mini", onclick: () => rasc.subir() }, "Tentar de novo") : null),
      ...d.avisos.map((a) => el("p", { class: "insp-alerta" }, a)));
  };
  return { raiz, pintar };
}

async function editarDados(rasc) {
  const d = rasc.doc;
  const fData = el("input", { type: "date", value: d.data, max: hojeISO() });
  const fLocal = el("input", { type: "text", value: d.local || "", maxLength: R.LIMITES.local });
  const r = await caixa({ titulo: `Dados da inspeção · ${d.frota}`,
    corpo: el("div", {},
      el("label", { class: "campo" }, el("span", {}, "Data"), fData),
      el("label", { class: "campo" }, el("span", {}, "Local"), fLocal),
      el("p", { class: "insp-nota" }, "A frota não muda: se a frota está errada, descarte este rascunho e comece outro.")),
    acoes: [{ rotulo: "Cancelar", valor: false }, { rotulo: "Guardar", classe: "primario", valor: true }] });
  if (!r) return;
  try { rasc.mudarCabecalho({ data: fData.value, local: fLocal.value }); } catch (e) { erro(e.message); }
}

// ── um item do checklist ───────────────────────────────────────────────────

const RESPOSTAS = [["ok", "OK"], ["irregular", "Irregularidade"], ["na", "N/A"]];

function blocoItem(rasc, cid, { aoMudar }) {
  const raiz = el("div", { class: "insp-item", id: "item-" + cid });
  let maisAberto = null;
  const pintar = () => {
    const x = rasc.item(cid);
    if (!x) { raiz.remove(); return; }
    const fotos = rasc.fotosDe({ componenteId: cid });
    if (maisAberto === null) maisAberto = !!(x.observacao || fotos.length);
    raiz.className = "insp-item r-" + x.resultado;
    limpar(raiz).append(
      el("div", { class: "insp-item-cab" },
        el("div", { class: "insp-item-nome" }, x.componente, x.obrigatorio ? null : el("span", { class: "insp-opc" }, "opcional")),
        el("div", { class: "insp-resp", role: "group", "aria-label": `Resposta para ${x.componente}` },
          RESPOSTAS.map(([v, rot]) => el("button", { type: "button", class: "insp-r insp-r-" + v + (x.resultado === v ? " on" : ""),
            "aria-pressed": String(x.resultado === v), onclick: () => responder(v) }, rot)))),
      ...(x.resultado === "na" ? [campoJustificativa(x)] : []),
      ...(x.resultado === "irregular" ? [el("div", { class: "insp-irrs" },
        rasc.irregularidadesDo(cid).map((r, i, todas) => formIrregularidade(rasc, r, { titulo: todas.length > 1 ? `Irregularidade ${i + 1}` : "",
          aoMudar: () => { pintar(); aoMudar(); } })),
        el("button", { type: "button", class: "discreto insp-outra", onclick: () => { rasc.outraIrregularidade(cid); pintar(); aoMudar(); } },
          "+ Outra irregularidade neste componente"))] : []),
      el("div", { class: "insp-item-mais" },
        el("button", { type: "button", class: "discreto", "aria-expanded": String(maisAberto),
          onclick: () => { maisAberto = !maisAberto; pintar(); } },
          maisAberto ? "Esconder observação e fotos" : `Observação e fotos${x.observacao || fotos.length ? " ·" : ""}${fotos.length ? " " + plural(fotos.length, "foto", "fotos") : ""}`),
        x.resultado !== "pendente" ? el("button", { type: "button", class: "discreto", onclick: () => responder("pendente") }, "Limpar resposta") : null),
      ...(maisAberto ? [el("div", { class: "insp-item-extra" },
        campoTexto("Observação", x.observacao, R.LIMITES.observacao, (v) => rasc.responder(cid, { observacao: v }), "Opcional: o que vale registrar mesmo estando OK"),
        galeria(rasc, { componenteId: cid }, () => { pintar(); aoMudar(); }))] : []));
  };
  async function responder(v) {
    const x = rasc.item(cid);
    try {
      rasc.responder(cid, { resultado: v });
    } catch (e) {
      if (!e.precisaConfirmar) return erro(e.message);
      const regs = rasc.irregularidadesDo(cid);
      const nf = regs.reduce((s, r) => s + rasc.fotosDe({ irregularidadeId: r.id }).length, 0);
      const ok = await confirmar("Apagar a irregularidade?",
        `${x.componente}: trocar a resposta apaga ${plural(regs.length, "irregularidade registrada", "irregularidades registradas")}` +
        (nf ? ` e ${plural(nf, "foto", "fotos")}` : "") + ". Não dá para desfazer.", "Apagar e trocar");
      if (!ok) return;
      rasc.responder(cid, { resultado: v, apagarIrregularidades: true });
    }
    pintar();
    aoMudar();
    if (v === "irregular" || v === "na") {
      const alvo = raiz.querySelector(v === "na" ? ".insp-just textarea" : ".insp-irr textarea");
      if (alvo && !alvo.value) alvo.focus({ preventScroll: true });
    }
  }
  function campoJustificativa(x) {
    return el("div", { class: "insp-just" },
      campoTexto("Por que não se aplica?", x.justificativa, R.LIMITES.justificativa, (v) => { rasc.responder(cid, { justificativa: v }); aoMudar(); },
        "Obrigatória para concluir", true));
  }
  pintar();
  return { raiz, pintar };
}

function campoTexto(rotulo, valor, max, mudar, dica = "", obrigatorio = false) {
  const t = el("textarea", { maxLength: max, rows: 2, value: valor || "", placeholder: dica, "aria-required": obrigatorio ? "true" : null,
    oninput: () => mudar(t.value) });
  return el("label", { class: "campo" }, el("span", {}, rotulo, obrigatorio ? el("b", { class: "insp-obrig", "aria-hidden": "true" }, " *") : null), t);
}

// ── a irregularidade (do checklist ou adicional) ───────────────────────────

function formIrregularidade(rasc, r, { titulo = "", adicional = false, aoMudar }) {
  const raiz = el("div", { class: "insp-irr" + (adicional ? " adicional" : ""), id: "irr-" + r.id });
  const pintarPrioridade = (seg) => {
    for (const b of seg.querySelectorAll("button")) {
      const on = Number(b.dataset.p) === r.prioridade;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
  };
  const seg = el("div", { class: "insp-prio", role: "group", "aria-label": "Prioridade" },
    R.PRIORIDADES.map((p) => el("button", { type: "button", class: "insp-p insp-p" + p, dataset: { p },
      onclick: () => { rasc.mudarIrregularidade(r.id, { prioridade: p }); pintarPrioridade(seg); } }, "P" + p)));
  pintarPrioridade(seg);
  raiz.append(
    el("div", { class: "insp-irr-cab" },
      el("b", {}, adicional ? r.componente + (r.grupo ? ` · ${r.grupo}` : "") : titulo || "Irregularidade"),
      el("button", { type: "button", class: "discreto insp-perigo-texto", onclick: async () => {
        const nf = rasc.fotosDe({ irregularidadeId: r.id }).length;
        if (!(await confirmar("Apagar esta irregularidade?", `A descrição${nf ? ` e ${plural(nf, "foto", "fotos")}` : ""} saem do rascunho. Não dá para desfazer.`, "Apagar"))) return;
        rasc.apagarIrregularidade(r.id);
        aoMudar();
      } }, "Apagar")),
    campoTexto("Descrição", r.descricao, R.LIMITES.descricao, (v) => rasc.mudarIrregularidade(r.id, { descricao: v }),
      "O que está errado? Ex.: vazamento no retentor", true),
    el("div", { class: "campo" }, el("span", {}, "Prioridade", el("b", { class: "insp-obrig", "aria-hidden": "true" }, " *")),
      seg, el("small", {}, "P1 é a mais urgente.")),
    campoTexto("Observação técnica", r.observacao, R.LIMITES.observacao, (v) => rasc.mudarIrregularidade(r.id, { observacao: v }), "Opcional"),
    galeria(rasc, { irregularidadeId: r.id }, aoMudar));
  return raiz;
}

// ── as fotos ───────────────────────────────────────────────────────────────

function galeria(rasc, alvo, aoMudar) {
  const fotos = rasc.fotosDe(alvo);
  const raiz = el("div", { class: "insp-fotos" });
  const entrada = (camera) => {
    const i = el("input", { type: "file", accept: "image/*", class: "insp-arquivo", tabIndex: -1, "aria-hidden": "true" });
    if (camera) i.setAttribute("capture", "environment");
    else i.multiple = true;
    i.addEventListener("change", async () => {
      const arqs = [...(i.files || [])];
      i.value = "";
      for (const a of arqs) {
        try { await rasc.anexarFoto(a, alvo); } catch (e) { erro(e.message); break; }
      }
      aoMudar();
    });
    return i;
  };
  const cam = entrada(true), arq = entrada(false);
  const cheio = fotos.length >= B.FOTOS_POR_REGISTRO;
  raiz.append(
    el("div", { class: "insp-miniaturas" }, fotos.map((f, i) => miniatura(rasc, f, i, aoMudar))),
    el("div", { class: "insp-fotos-botoes" },
      el("button", { type: "button", class: "insp-foto-bt", disabled: cheio, onclick: () => cam.click() }, icone("camera", 18), "Tirar foto"),
      el("button", { type: "button", class: "discreto", disabled: cheio, onclick: () => arq.click() }, "Escolher do aparelho"),
      cheio ? el("small", { class: "insp-fraco" }, `até ${B.FOTOS_POR_REGISTRO} fotos`) : null),
    cam, arq);
  return raiz;
}

function miniatura(rasc, f, i, aoMudar) {
  const img = el("img", { alt: `Foto ${i + 1}`, loading: "lazy", decoding: "async" });
  B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
  return el("button", { type: "button", class: "insp-mini" + (f._subiu ? "" : " so-aqui"), title: f._subiu ? "Foto no banco" : "Foto guardada neste aparelho (sobe com sinal)",
    onclick: () => verFoto(rasc, f, i, aoMudar) }, img);
}

async function verFoto(rasc, f, i, aoMudar) {
  const img = el("img", { class: "insp-foto-grande", alt: `Foto ${i + 1}` });
  B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
  const r = await caixa({ titulo: `Foto ${i + 1}`, largura: "920px",
    corpo: el("div", {}, img, el("p", { class: "insp-nota" }, `${f.largura}×${f.altura} px · ${Math.round((f.bytes || 0) / 1024)} kB · ` +
      (f._subiu ? "no banco" : "guardada neste aparelho"))),
    acoes: rasc.somenteLeitura ? [{ rotulo: "Fechar", valor: false }]
      : [{ rotulo: "Apagar a foto", classe: "perigo", valor: "apagar" }, { rotulo: "Fechar", classe: "primario", valor: false }] });
  if (r === "apagar" && await confirmar("Apagar a foto?", "Ela sai do rascunho e do banco. Não dá para desfazer.", "Apagar")) {
    rasc.apagarFoto(f.id);
    aoMudar();
  }
}

// ── a conferência: o resumo antes de concluir ──────────────────────────────

async function conferencia(raiz, rasc, { ir, desmontes }) {
  const d = rasc.doc;
  const area = el("div", { class: "insp insp-conferir" });
  raiz.append(area);
  const pintar = () => {
    const c = rasc.contas(), faltas = rasc.faltas(), pend = rasc.pendentes();
    const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
      el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
    limpar(area).append(
      el("button", { type: "button", class: "discreto insp-voltar", onclick: () => ir("r=" + d.id) }, "‹ Voltar ao checklist"),
      // o próprio alto (não o .cabec do site, que esconde o h1 na tela larga): a frota fica sempre à vista
      el("header", { class: "insp-topo" },
        el("div", { class: "insp-topo-linha" },
          el("h1", { class: "insp-topo-frota" }, d.frota),
          el("div", { class: "insp-topo-dados" },
            el("div", {}, `Conferir antes de concluir · ${br(d.data)}${d.local ? " · " + d.local : ""}`),
            el("div", { class: "insp-fraco" }, `${d.inspetor}${d.tipo_veiculo ? " · " + d.tipo_veiculo : ""}`)))),
      el("h2", { class: "insp-h2" }, "Componentes"),
      el("div", { class: "kpis" },
        kpi("No checklist", c.total),
        kpi("Avaliados", c.avaliados, "OK + com irregularidade"),
        kpi("OK", c.ok, "", "ok"),
        kpi("Com irregularidade", c.irregulares, "", c.irregulares ? "hoje" : ""),
        kpi("Não se aplica", c.na),
        kpi("Não inspecionados", c.naoInspecionados, c.obrigatoriosPendentes ? `${c.obrigatoriosPendentes} obrigatórios` : "", c.obrigatoriosPendentes ? "vencida" : "")),
      el("h2", { class: "insp-h2" }, "Irregularidades registradas"),
      el("div", { class: "kpis" },
        kpi("Total", c.irregularidades, `${c.irrChecklist} do checklist · ${c.irrAdicionais} fora dele`),
        kpi("P1", c.p1, "", c.p1 ? "vencida" : ""), kpi("P2", c.p2), kpi("P3", c.p3),
        kpi("Fotos", c.fotos)),
      faltas.length ? el("section", { class: "insp-bloco insp-faltas", role: "alert" },
        el("h2", { class: "insp-h2" }, "Falta para concluir"),
        el("p", {}, R.fraseDasFaltas(faltas)),
        el("ul", {}, faltas.map((f) => el("li", {}, f.componente_id
          ? el("button", { type: "button", class: "insp-link", onclick: () => ir(`r=${d.id}&ir=${f.componente_id}`) }, f.texto)
          : el("button", { type: "button", class: "insp-link", onclick: () => ir(`r=${d.id}&irr=${f.irregularidade_id}`) }, f.texto)))))
        : el("p", { class: "insp-ok" }, "Tudo respondido. As irregularidades não impedem concluir: elas vão para o tratamento do PCM."),
      listaIrregularidades(rasc),
      ...(d.obs_gerais ? [el("section", { class: "insp-bloco" }, el("h2", { class: "insp-h2" }, "Observações gerais"), el("p", { class: "insp-texto" }, d.obs_gerais))] : []),
      el("div", { class: "insp-pe" },
        el("button", { type: "button", class: "perigo", onclick: descartar }, "Descartar o rascunho"),
        el("span", { class: "espaco" }),
        pend ? el("span", { class: "insp-fraco" }, rasc.estado.semRede ? "Sem sinal: concluir pede sinal." : `${pend} para subir antes de concluir`) : null,
        el("button", { type: "button", class: "primario insp-grande", disabled: !!faltas.length, onclick: concluir }, "Concluir a inspeção")));
  };
  async function concluir(e) {
    const b = e.currentTarget;          // antes de esperar: depois do await o evento já não tem alvo
    if (!(await confirmar("Concluir a inspeção?", "Depois de concluída, ela não muda mais: o relatório sai com o número e as irregularidades vão para o PCM.", "Concluir"))) return;
    b.disabled = true;
    b.textContent = "Concluindo…";
    try {
      const insp = await rasc.concluir();
      avisar(`Inspeção concluída: ${insp.numero}.`);
      const { gerarDepoisDeConcluir } = await import("./insp_historico.js");
      gerarDepoisDeConcluir(d.id);
      ir("i=" + d.id);
    } catch (x) {
      erro(x.message);
      pintar();
    }
  }
  async function descartar() {
    if (!(await confirmar("Descartar o rascunho?", `A inspeção da ${d.frota} sai da sua lista e as fotos são apagadas. No banco ela fica registrada como descartada. Não dá para desfazer.`, "Descartar"))) return;
    try {
      await rasc.descartar();
      avisar("Rascunho descartado.");
      ir("a=nova");
    } catch (x) { erro(x.message); }
  }
  desmontes.push(rasc.aoMudar(pintar));
  pintar();
  if (rasc.pendentes()) rasc.subir().catch(() => {});
}

function listaIrregularidades(rasc) {
  const d = rasc.doc;
  if (!d.irregularidades.length) return el("p", { class: "insp-nota" }, "Nenhuma irregularidade registrada.");
  const ordem = d.irregularidades.slice().sort((a, b) => (a.prioridade || 9) - (b.prioridade || 9));
  return el("section", { class: "insp-bloco" },
    el("h2", { class: "insp-h2" }, "As irregularidades"),
    el("ul", { class: "insp-lista-irr" }, ordem.map((r) => el("li", {},
      chip(R.rotuloPrioridade(r.prioridade), r.prioridade === 1 ? "p1" : r.prioridade ? "" : "vencida"),
      el("b", {}, r.origem === "adicional" ? `${r.componente} (fora do checklist)` : `${r.grupo} · ${r.componente}`),
      el("span", {}, r.descricao || "sem descrição"),
      rasc.fotosDe({ irregularidadeId: r.id }).length ? chip(plural(rasc.fotosDe({ irregularidadeId: r.id }).length, "foto", "fotos")) : null))));
}
