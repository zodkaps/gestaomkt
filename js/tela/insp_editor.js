// O rascunho aberto (15/12/2026, a segunda etapa do pedido do Mateus): os REGISTROS da inspeção, por sistema. Cada
// registro é um componente que o inspetor olhou — o sistema, o componente, a condição (OK, Irregularidade e, no
// checklist, Não se aplica), a descrição, a prioridade e a observação técnica (na irregularidade) e as fotos. No modo
// checklist, os componentes do checklist de referência aparecem no sistema deles, com as respostas rápidas; nada é
// obrigatório, e o que não estiver nele entra como registro livre no mesmo sistema.
//
// Desde 16/12/2026 (a quarta etapa, o que o David viu no uso): a inspeção livre registra só o que está errado — o
// registro novo já nasce irregularidade, sem a condição nem o OK (os OK de antes continuam, com a condição à vista
// para corrigir) — e a livre sem nenhuma irregularidade conclui depois da confirmação. A irregularidade diz se
// precisa de peça, com as peças (o código pode ficar para depois), e a foto pode ir em destaque no relatório (a
// largura toda). O que o banco ainda não tem (o sql/12 não rodou) não aparece (`B.recursos()`).
//
// Um registro aberto por vez (os outros numa linha só): com 40 ou 50 registros a página continua curta. O registro
// aberto fica no lugar enquanto a pessoa escreve (trocar o sistema não o faz pular) e vai para o sistema certo quando
// fecha. Tudo o que muda fica no aparelho na hora e sobe sozinho (js/inspecoes/banco.js).

import * as M from "../modelo.js";
import * as R from "../inspecoes/regras.js";
import * as P from "../inspecoes/programacao.js";
import * as B from "../inspecoes/banco.js";
import { chaveFrota, busca } from "../texto.js";
import { el, limpar, br, brCurto, avisar, erro, confirmar, caixa, vazio, chip } from "../ui.js";
import { icone } from "../icones.js";

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const slug = (t) => String(t).normalize("NFD").replace(/[^\w]+/g, "-").toLowerCase();

// o que fica de uma visita a outra ao mesmo rascunho (voltar da conferência volta como estava)
const abertoPor = new Map();      // id do rascunho → chave do registro aberto
const fechadosPor = new Map();    // id do rascunho → os sistemas do checklist fechados (a sanfona)

const CONDICOES_LIVRE = [["ok", "OK"], ["irregular", "Irregularidade"]];
const CONDICOES_CHECKLIST = [["ok", "OK"], ["irregular", "Irregularidade"], ["na", "Não se aplica"]];
const CURTO = { ok: "OK", irregular: "Irregularidade", na: "N/A", pendente: "Não avaliado" };
const CHIP = { ok: "ok", irregular: "hoje", na: "cancelada", pendente: "" };

export function voltar(ir, para = "a=inicio", rotulo = "‹ Inspeções") {
  return el("button", { type: "button", class: "discreto insp-voltar", onclick: () => ir(para) }, rotulo);
}

/** A programação a que a inspeção está ligada, numa etiqueta (ou "Não programada"). */
export function chipProgramacao(d) {
  if (!d.programacao_id) return chip("Não programada", "");
  return chip(`Programação ${d.programacao_mes || ""}${d.programacao_dia ? " · prevista " + brCurto(d.programacao_dia) : ""}`.replace("  ", " "), "andando");
}

/** As inspeções do banco com os rascunhos deste aparelho que ainda não subiram (a programação conta os dois). */
export function juntarInspecoes(insps = [], meus = []) {
  const ids = new Set(insps.map((i) => i.id));
  return Object.assign([...insps, ...meus.filter((m) => !ids.has(m.id))], { erro: insps.erro });
}

/** "Dez-26 · prevista 10/12 · Atrasada": uma programação do plano numa linha (a escolha da Nova inspeção). */
export function rotuloProgramacao(l) {
  return `${l.p.mes} · ${l.prevista ? "prevista " + brCurto(l.prevista) : "sem data"} · ${l.situacao}`;
}

// ── o rascunho ─────────────────────────────────────────────────────────────

export async function editor(raiz, id, { ir, desmontes, conferir = false, irAte = "", voltarPara = "a=inicio" }) {
  let rasc;
  try {
    rasc = await B.Rascunho.abrir(id);
  } catch (e) {
    raiz.append(el("div", { class: "insp" }, voltar(ir, voltarPara), vazio(e.message)));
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
    raiz.append(el("div", { class: "insp" }, voltar(ir, voltarPara), vazio("Este rascunho foi descartado.")));
    return;
  }
  if (conferir) return conferencia(raiz, rasc, { ir, desmontes, voltarPara });

  // os nomes que a tela sugere (sem sinal, os da última vez; sem nada, a pessoa escreve)
  const ck = await B.checklist().catch(() => ({ grupos: [], componentes: [] }));
  const rec = await B.recursos().catch(() => ({ versao: 0 }));
  // a livre registra só irregularidades (o checklist continua com OK, irregularidade e "não se aplica")
  const soIrr = d.modo !== "checklist";
  const NOVO = soIrr ? "Nova irregularidade" : "Novo registro";
  if (irAte) abertoPor.set(id, irAte);
  if (!fechadosPor.has(id)) fechadosPor.set(id, primeirosFechados(d));
  const fechados = fechadosPor.get(id);
  const abertoK = () => abertoPor.get(id) || "";
  // o registro aberto fica no sistema em que abriu, até fechar
  let congelado = null;
  {
    const k = abertoK(), r = k ? rasc.registro(k) : null;
    if (k && !r && !rasc.doc.itens.some((x) => R.chaveDoItem(x) === k)) abertoPor.delete(id);
    else if (r) congelado = { chave: k, sistema: r.sistema };
  }

  const topo = cabecalho(rasc, { editarDados: () => editarDados(rasc).then(() => { topo.pintar(); }) });
  const lista = el("div", { class: "insp-registros" });
  const obs = el("textarea", { id: "insp-obs-gerais", maxLength: R.LIMITES.obs_gerais, rows: 3, value: d.obs_gerais || "",
    placeholder: "O que vale para a inspeção toda (opcional)", oninput: () => mudarCab({ obs_gerais: obs.value }) });
  const barra = el("div", { class: "insp-barra" },
    el("button", { type: "button", class: "insp-novo", onclick: () => novo("") }, icone("adicionar", 18), NOVO),
    el("span", { class: "espaco" }),
    el("button", { type: "button", class: "primario insp-grande", onclick: () => {
      const k = abertoK();
      if (k && limparSeVazio(k)) abertoPor.delete(id);
      ir(`r=${id}&v=conferir`);
    } }, "Conferir e concluir ›"));
  raiz.append(el("div", { class: "insp insp-editor" }, voltar(ir, voltarPara), topo.raiz,
    el("p", { class: "insp-nota insp-guia" }, d.modo === "checklist"
      ? "O checklist é a referência: responda o que olhar. O que ficar sem resposta sai como não avaliado, e o que não estiver nele entra pelo Novo registro."
      : "Registre só o que estiver errado: o sistema, o componente, a descrição, a prioridade e as fotos" +
        (rec.pecas ? " (e as peças, se precisar)" : "") + ". O que está OK não precisa ser registrado. Tudo fica guardado neste aparelho e sobe sozinho."),
    lista,
    el("section", { class: "insp-bloco insp-consid" },
      el("label", { class: "campo" }, el("span", {}, "Considerações finais"), obs,
        el("small", {}, "Opcional. Entra no fim do relatório, como você escreveu."))),
    barra));

  function mudarCab(campos) {
    try { rasc.mudarCabecalho(campos); } catch (e) { erro(e.message); }
  }

  // ── a lista: os sistemas e os registros de cada um ──

  function montarGrupos() {
    const regs = rasc.registros();
    const porChave = new Map(regs.map((r) => [r.chave, r]));
    const gs = [], por = new Map();
    const grupo = (nome) => {
      const s = R.limparNome(nome), k = busca(s);
      if (!por.has(k)) { const g = { sistema: s, k, entradas: [], doChecklist: false }; por.set(k, g); gs.push(g); }
      return por.get(k);
    };
    if (d.modo === "checklist") {
      for (const g of R.emGrupos(d.itens)) {
        const G = grupo(g.grupo);
        G.doChecklist = true;
        for (const x of g.itens) { const k = R.chaveDoItem(x); G.entradas.push({ chave: k, item: x, reg: porChave.get(k) || null }); }
      }
    }
    for (const r of regs) {
      if (r.doChecklist && d.modo === "checklist") continue;      // já está no sistema dele
      const sis = congelado && congelado.chave === r.chave ? congelado.sistema : r.sistema;
      grupo(sis).entradas.push({ chave: r.chave, item: r.item, reg: r });
    }
    // o sistema em branco (o registro que acabou de nascer) por último
    return gs.sort((a, b) => Number(!a.k) - Number(!b.k));
  }

  let faltasPor = new Map();
  function desenharLista() {
    faltasPor = new Map();
    for (const f of rasc.faltas()) if (f.chave) faltasPor.set(f.chave, [...(faltasPor.get(f.chave) || []), f]);
    const gs = montarGrupos();
    limpar(lista);
    if (!gs.length) {
      lista.append(el("div", { class: "insp-bloco insp-vazio-reg" },
        el("p", {}, el("b", {}, soIrr ? "Nenhuma irregularidade registrada." : "Nenhum registro ainda.")),
        el("p", { class: "insp-nota" }, soIrr
          ? "Toque em Nova irregularidade para registrar a primeira: o sistema (ex.: Suspensão), o componente (ex.: Amortecedor " +
            "dianteiro), a descrição, a prioridade e as fotos. Se a frota estiver em ordem, é só conferir e concluir."
          : "Toque em Novo registro para registrar o primeiro componente: o sistema (ex.: Suspensão), " +
            "o componente (ex.: Amortecedor dianteiro), a condição e, se quiser, a descrição e as fotos."),
        el("button", { type: "button", class: "primario", onclick: () => novo("") }, icone("adicionar", 18), NOVO)));
      return;
    }
    if (gs.some((g) => g.doChecklist)) {
      lista.append(el("div", { class: "insp-acoes-grupos" },
        el("button", { type: "button", class: "discreto", id: "insp-abrir-todos", onclick: () => { fechados.clear(); pintarLista({ foco: "insp-abrir-todos" }); } }, "Abrir todos os sistemas"),
        el("button", { type: "button", class: "discreto", id: "insp-fechar-todos", onclick: () => {
          for (const g of gs) if (g.doChecklist) fechados.add(g.k);
          pintarLista({ foco: "insp-fechar-todos" });
        } }, "Fechar todos")));
    }
    for (const g of gs) lista.append(blocoGrupo(g));
  }

  /** Redesenha a lista sem a pessoa perder o lugar: o campo com o foco volta a ter o foco (e o cursor onde estava), e
   *  a `ancora` (ou o campo) fica na mesma altura da tela. */
  function pintarLista({ foco = "", ancora = "" } = {}) {
    const ativo = document.activeElement;
    const idAtivo = ativo && ativo !== document.body && lista.contains(ativo) && ativo.id ? ativo.id : "";
    const refId = (ancora && document.getElementById(ancora)) ? ancora : idAtivo;
    const ref = refId ? document.getElementById(refId) : null;
    const topoAntes = ref ? ref.getBoundingClientRect().top : null;
    let sel = null;
    try { if (idAtivo && typeof ativo.selectionStart === "number") sel = [ativo.selectionStart, ativo.selectionEnd]; } catch (e) { sel = null; }
    desenharLista();
    const novoRef = refId ? document.getElementById(refId) : null;
    if (novoRef && topoAntes != null) {
      const dy = novoRef.getBoundingClientRect().top - topoAntes;
      if (Math.abs(dy) > 1) window.scrollBy(0, dy);
    }
    const alvo = document.getElementById(foco || idAtivo);
    if (alvo) {
      alvo.focus({ preventScroll: true });
      if (sel && !foco) { try { alvo.setSelectionRange(sel[0], sel[1]); } catch (e) { /* campo sem cursor */ } }
    }
  }

  const mostrar = (idEl) => requestAnimationFrame(() => {
    const n = document.getElementById(idEl);
    if (n) n.scrollIntoView({ block: "nearest" });
  });

  function blocoGrupo(G) {
    const temAberto = G.entradas.some((e) => e.chave === abertoK());
    const fechado = G.doChecklist && fechados.has(G.k) && !temAberto;
    const doCk = G.entradas.filter((e) => e.item && e.item.componente_id);
    const respondidos = doCk.filter((e) => e.item.resultado !== "pendente").length;
    const livres = G.entradas.length - doCk.length;
    const irr = G.entradas.filter((e) => e.reg && e.reg.resultado === "irregular").length;
    // o registro que acabou de nascer, sozinho no sistema em branco: "Novo registro", não "Sem sistema" (o sistema
    // que a pessoa digita só vale quando ela fecha o cartão, para ele não pular de lugar enquanto ela escreve)
    const soONovo = !G.k && temAberto && G.entradas.length === 1;
    const nome = G.sistema || (soONovo ? "Novo registro" : "Sem sistema");
    const idCorpo = "sis-" + slug(G.k || "sem-sistema");
    const outros = G.entradas.length - irr;
    const conta = G.doChecklist
      ? `${respondidos} de ${doCk.length}${livres ? ` · +${livres}` : ""}`
      : soIrr ? plural(irr, "irregularidade", "irregularidades") + (outros ? ` · ${plural(outros, "registro de antes", "registros de antes")}` : "")
        : plural(G.entradas.length, "registro", "registros");
    const partes = [
      el("span", { class: "insp-grupo-nome" }, nome),
      el("span", { class: "insp-grupo-conta" + (G.doChecklist && respondidos === doCk.length ? " completo" : ""),
        title: G.doChecklist ? `${respondidos} de ${doCk.length} componentes do checklist respondidos${livres ? `, mais ${plural(livres, "registro livre", "registros livres")}` : ""}` : null }, conta),
      irr && !soIrr ? chip(plural(irr, "irregular", "irregulares"), "hoje") : null,
    ];
    const cab = G.doChecklist
      ? el("button", { type: "button", class: "insp-grupo-cab", id: idCorpo + "-cab", "aria-expanded": String(!fechado), "aria-controls": idCorpo,
        onclick: () => {
          if (fechados.has(G.k)) fechados.delete(G.k); else fechados.add(G.k);
          pintarLista({ foco: idCorpo + "-cab", ancora: idCorpo + "-cab" });
        } }, ...partes, el("span", { class: "insp-seta", "aria-hidden": "true" }, fechado ? "▸" : "▾"))
      : el("div", { class: "insp-grupo-cab fixo" }, el("h2", { class: "insp-grupo-nome" }, nome), ...(soONovo ? [] : partes.slice(1)));
    const corpo = el("div", { class: "insp-grupo-itens", id: idCorpo, hidden: fechado },
      fechado ? null : G.entradas.map(cartao),
      !fechado && G.sistema ? el("button", { type: "button", class: "discreto insp-outro", onclick: () => novo(G.sistema) },
        icone("adicionar", 16), soIrr ? `Outra irregularidade em ${G.sistema}` : `Outro componente em ${G.sistema}`) : null);
    return el("section", { class: "insp-grupo" + (G.k || soONovo ? "" : " sem-sistema") }, cab, corpo);
  }

  function cartao(ent) {
    const { chave, item: x, reg } = ent;
    const res = reg ? reg.resultado : "pendente";
    const prio = reg && reg.prioridade;
    const cls = `insp-reg r-${res}` + (prio ? " p" + prio : "");
    if (abertoK() === chave) return formulario(ent, cls);
    if (!reg && x && x.componente_id) {
      // o componente do checklist ainda não avaliado: as respostas rápidas
      return el("article", { class: cls + " rapido", id: "reg-" + chave },
        el("span", { class: "insp-reg-nome" }, x.componente),
        el("div", { class: "insp-resp", role: "group", "aria-label": `Condição: ${x.componente}` },
          CONDICOES_CHECKLIST.map(([v, rot]) => el("button", { type: "button", class: `insp-r insp-r-${v}`, id: `reg-${chave}-q-${v}`,
            title: v === "na" ? "Não se aplica" : null, onclick: () => responderRapido(chave, v) }, v === "na" ? "N/A" : rot))));
    }
    const faltas = faltasPor.get(chave) || [];
    const nf = reg ? reg.fotos.length : 0;
    const np = reg ? rasc.pecasDoRegistro(chave).length : 0;
    const precisa = reg && reg.irregularidades[0] && reg.irregularidades[0].precisa_peca;
    return el("article", { class: cls, id: "reg-" + chave },
      el("button", { type: "button", class: "insp-reg-resumo", id: `reg-${chave}-resumo`, "aria-expanded": "false",
        onclick: () => abrir(chave) },
        el("span", { class: "insp-reg-linha1" },
          el("span", { class: "insp-reg-nome" }, (reg && reg.componente) || el("i", { class: "insp-fraco" }, "Sem componente")),
          el("span", { class: "insp-reg-chips" },
            res !== "pendente" && !(soIrr && res === "irregular") ? chip(CURTO[res], CHIP[res]) : null,
            prio ? chip("P" + prio, prio === 1 ? "p1" : "") : null,
            nf ? el("span", { class: "insp-reg-nfotos", title: plural(nf, "foto", "fotos") }, icone("camera", 15), String(nf)) : null,
            np ? el("span", { class: "insp-reg-nfotos", title: plural(np, "peça", "peças") }, icone("peca", 15), String(np))
              : precisa ? el("span", { class: "insp-reg-nfotos", title: "Precisa de peça (a definir)" }, icone("peca", 15), "?") : null,
            faltas.length ? chip(faltas[0].curto, "vencida") : null)),
        reg && reg.descricao ? el("span", { class: "insp-reg-desc" }, reg.descricao) : null,
        el("span", { class: "insp-seta", "aria-hidden": "true" }, "›")));
  }

  // ── o registro aberto ──

  function formulario(ent, cls) {
    const { chave } = ent;
    const reg0 = rasc.registro(chave);
    const x = reg0 ? reg0.item : ent.item;
    const doCk = !!(x && x.componente_id), solto = !x, livre = !doCk && !solto;
    const res = reg0 ? reg0.resultado : (x ? x.resultado : "pendente");
    const raiz = el("article", { class: cls + " aberto", id: "reg-" + chave });
    const titulo = () => {
      const r = rasc.registro(chave);
      return (r && r.componente) || (livre ? NOVO : "Registro");
    };
    const tit = el("h3", { class: "insp-reg-tit", id: `reg-${chave}-tit`, tabIndex: -1 }, titulo());
    const aviso = el("p", { class: "insp-reg-falta", id: `reg-${chave}-falta`, "aria-live": "polite" });
    const pintarFalta = () => {
      const r = rasc.registro(chave);
      const fs = r ? rasc.faltas().filter((f) => f.chave === chave) : [];
      const inc = r && r.item && !r.item.componente_id && R.faltaNoRegistro(r.item).length;
      aviso.textContent = fs.length ? `${fs.map((f) => f.curto).join("; ").replace(/^./, (c) => c.toUpperCase())}.` +
        (inc ? " Enquanto faltar, o registro fica só neste aparelho." : "") : "";
      aviso.hidden = !fs.length;
    };
    const mudar = (campos) => {
      try { rasc.mudarRegistro(chave, campos); } catch (e) { erro(e.message); }
      pintarFalta();
    };

    const partes = [];
    partes.push(el("div", { class: "insp-reg-cab" }, tit,
      doCk ? chip("do checklist", "") : solto ? chip("de antes", "") : null,
      el("button", { type: "button", class: "discreto", onclick: () => fechar(chave) }, "Fechar")));

    // o sistema e o componente
    if (livre) {
      const sug = R.sugestoes(ck, d.itens);
      const dlSis = el("datalist", { id: `dl-sis-${slug(chave)}` }, sug.sistemas.map((s) => el("option", { value: s })));
      const dlComp = el("datalist", { id: `dl-comp-${slug(chave)}` });
      const pintarComp = (s) => limpar(dlComp).append(...sug.componentes(s).map((c) => el("option", { value: c })));
      pintarComp(x.grupo);
      const fSis = el("input", { type: "text", id: `reg-${chave}-sis`, list: dlSis.id, value: x.grupo || "", maxLength: R.LIMITES.grupo,
        autocomplete: "off", placeholder: "Ex.: Suspensão", "aria-required": "true",
        oninput: () => { mudar({ sistema: fSis.value }); pintarComp(fSis.value); } });
      const fComp = el("input", { type: "text", id: `reg-${chave}-comp`, list: dlComp.id, value: x.componente || "", maxLength: R.LIMITES.componente,
        autocomplete: "off", placeholder: "Ex.: Amortecedor dianteiro", "aria-required": "true",
        oninput: () => { mudar({ componente: fComp.value }); tit.textContent = titulo(); } });
      partes.push(el("div", { class: "insp-reg-nomes" },
        el("label", { class: "campo" }, el("span", {}, "Sistema"), fSis, dlSis),
        el("label", { class: "campo" }, el("span", {}, "Componente"), fComp, dlComp)));
    } else {
      partes.push(el("p", { class: "insp-reg-onde" }, `${(reg0 && reg0.sistema) || "Sem sistema"} · ${(reg0 && reg0.componente) || x.componente}`));
    }

    // a condição: no checklist e no registro de antes da livre (o OK de antes fica à vista para corrigir); a
    // irregularidade da livre não tem o que escolher
    if (!solto && !(soIrr && livre && res === "irregular")) {
      partes.push(el("div", { class: "campo" }, el("span", { id: `reg-${chave}-cond-rot` }, "Condição"),
        el("div", { class: "insp-resp", role: "group", "aria-labelledby": `reg-${chave}-cond-rot` },
          (doCk ? CONDICOES_CHECKLIST : CONDICOES_LIVRE).map(([v, rot]) => el("button", { type: "button",
            class: `insp-r insp-r-${v}` + (res === v ? " on" : ""), id: `reg-${chave}-r-${v}`, "aria-pressed": String(res === v),
            onclick: () => mudarCondicao(chave, v) }, rot))),
        soIrr && livre ? el("small", {}, "Registro de antes: a inspeção livre agora registra só irregularidades. Se ele não for uma, pode apagar.") : null));
    }

    // a descrição: na irregularidade, a dela; no OK, a observação; no "não se aplica", o porquê
    const obrig = res === "irregular" || res === "na";
    const rotDesc = res === "irregular" ? "Descrição da irregularidade" : res === "na" ? "Por que não se aplica?" : "Descrição";
    const dica = res === "irregular" ? "O que está errado? Ex.: buchas com desgaste"
      : res === "na" ? "Ex.: a frota não tem esse componente"
        : res === "ok" ? "Opcional. Ex.: saúde de 113%, CCA 950" : "Escolha a condição acima";
    const fDesc = el("textarea", { id: `reg-${chave}-desc`, rows: 2, maxLength: res === "na" ? R.LIMITES.justificativa : R.LIMITES.descricao,
      value: reg0 ? reg0.descricao : "", placeholder: dica, "aria-required": obrig ? "true" : null,
      oninput: () => mudar({ descricao: fDesc.value }) });
    partes.push(el("label", { class: "campo" }, el("span", {}, rotDesc, obrig ? el("b", { class: "insp-obrig", "aria-hidden": "true" }, " *") : null), fDesc));

    if (res === "irregular") {
      const prioAtual = () => { const r = rasc.registro(chave); return r ? r.prioridade : null; };
      const seg = el("div", { class: "insp-prio", role: "group", "aria-labelledby": `reg-${chave}-prio-rot` });
      const pintarPrio = () => {
        const p = prioAtual();
        limpar(seg).append(...R.PRIORIDADES.map((n) => el("button", { type: "button", class: `insp-p insp-p${n}` + (p === n ? " on" : ""),
          id: `reg-${chave}-p-${n}`, "aria-pressed": String(p === n), onclick: () => {
            mudar({ prioridade: n });
            pintarPrio();
            raiz.classList.remove("p1", "p2", "p3");
            raiz.classList.add("p" + n);
            document.getElementById(`reg-${chave}-p-${n}`)?.focus();
          } }, "P" + n)));
      };
      pintarPrio();
      const fObs = el("textarea", { id: `reg-${chave}-obs`, rows: 2, maxLength: R.LIMITES.observacao, value: reg0 ? reg0.observacaoTecnica : "",
        placeholder: "Opcional. Ex.: necessária substituição", oninput: () => mudar({ observacaoTecnica: fObs.value }) });
      partes.push(
        el("div", { class: "campo" }, el("span", { id: `reg-${chave}-prio-rot` }, "Prioridade", el("b", { class: "insp-obrig", "aria-hidden": "true" }, " *")),
          seg, el("small", {}, "P1 é a mais urgente.")),
        el("label", { class: "campo" }, el("span", {}, "Observação técnica"), fObs));
      // a observação do item de antes (o checklist guardava à parte da irregularidade): só aparece se tiver
      if (reg0 && reg0.obsItem) {
        const fItem = el("textarea", { id: `reg-${chave}-obsitem`, rows: 2, maxLength: R.LIMITES.observacao, value: reg0.obsItem,
          oninput: () => mudar({ obsItem: fItem.value }) });
        partes.push(el("label", { class: "campo" }, el("span", {}, "Observação do item"), fItem));
      }
      if (rec.pecas) partes.push(blocoPecas(rasc, chave, pintarFalta));
    }

    partes.push(galeria(chave), aviso);
    partes.push(el("div", { class: "insp-reg-pe" },
      el("button", { type: "button", class: "discreto insp-perigo-texto", onclick: () => apagar(chave) },
        doCk ? "Limpar a resposta" : soIrr && res === "irregular" ? "Apagar a irregularidade" : "Apagar o registro"),
      el("span", { class: "espaco" }),
      el("button", { type: "button", class: "insp-pronto", id: `reg-${chave}-fechar`, onclick: () => fechar(chave) }, "Pronto")));
    raiz.append(...partes.filter(Boolean));
    pintarFalta();
    return raiz;
  }

  function responderRapido(chave, v) {
    try { rasc.mudarRegistro(chave, { resultado: v }); } catch (e) { erro(e.message); return; }
    if (v === "ok") {
      const prox = avancarSeCompleto(chave);
      if (prox) pintarLista({ foco: prox, ancora: prox });
      else pintarLista({ foco: `reg-${chave}-resumo`, ancora: "reg-" + chave });
      return;
    }
    // irregularidade e "não se aplica" pedem a descrição: abre o registro já no campo
    abrir(chave, { foco: `reg-${chave}-desc` });
  }

  /** O sistema do checklist ficou todo respondido com o OK rápido: ele fecha e o próximo com o que falta abre, no
   *  mesmo lugar da tela (a sanfona anda sozinha, e o inspetor segue tocando). Devolve o id do cabeçalho do próximo. */
  function avancarSeCompleto(chave) {
    if (d.modo !== "checklist") return "";
    const x = d.itens.find((i) => R.chaveDoItem(i) === chave);
    if (!x || !x.componente_id) return "";
    const gs = R.emGrupos(d.itens);
    const k = busca(R.limparNome(x.grupo));
    const i = gs.findIndex((g) => busca(R.limparNome(g.grupo)) === k);
    if (i < 0 || gs[i].respondidos < gs[i].total) return "";
    const prox = [...gs.slice(i + 1), ...gs.slice(0, i)].find((g) => g.respondidos < g.total);
    if (!prox) return "";
    const kp = busca(R.limparNome(prox.grupo));
    fechados.add(k);
    fechados.delete(kp);
    return "sis-" + slug(kp) + "-cab";
  }

  async function mudarCondicao(chave, v) {
    try {
      rasc.mudarRegistro(chave, { resultado: v });
    } catch (e) {
      if (!e.precisaConfirmar) { erro(e.message); return; }
      if (!(await confirmar("Trocar a condição?", `${e.message} Não dá para desfazer.`, "Trocar"))) return;
      try { rasc.mudarRegistro(chave, { resultado: v }, { confirmar: true }); } catch (x) { erro(x.message); return; }
    }
    const r = rasc.registro(chave);
    const pedeTexto = (v === "irregular" || v === "na") && r && !r.descricao;
    pintarLista({ foco: pedeTexto ? `reg-${chave}-desc` : `reg-${chave}-r-${v}`, ancora: "reg-" + chave });
  }

  function abrir(chave, { foco = "" } = {}) {
    const antes = abertoK();
    if (antes && antes !== chave) limparSeVazio(antes);
    abertoPor.set(id, chave);
    const r = rasc.registro(chave);
    const x = r ? r.item : d.itens.find((i) => R.chaveDoItem(i) === chave);
    congelado = { chave, sistema: r ? r.sistema : R.limparNome(x ? x.grupo : "") };
    pintarLista({ foco: foco || `reg-${chave}-tit`, ancora: "reg-" + chave });
    mostrar("reg-" + chave);
  }

  function fechar(chave) {
    abertoPor.delete(id);
    congelado = null;
    const apagou = limparSeVazio(chave);
    pintarLista({ foco: apagou ? "" : `reg-${chave}-resumo` });
    if (!apagou) mostrar("reg-" + chave);
  }

  /** O registro livre que nasceu e ficou em branco sai sozinho ao fechar (não fica "incompleto" à toa). Na livre ele
   *  nasce irregularidade: em branco é sem nada escrito, sem prioridade, sem foto e sem peça. */
  function limparSeVazio(chave) {
    const r = rasc.registro(chave);
    if (!r || !r.livre || r.solto) return false;
    const x = r.item;
    const irr = r.irregularidades[0];
    const nasceuAssim = x.resultado === "pendente" || (soIrr && x.resultado === "irregular");
    if (!nasceuAssim || x.grupo || x.componente || r.descricao || r.observacaoTecnica || r.prioridade || r.fotos.length ||
      rasc.pecasDoRegistro(chave).length || (irr && irr.precisa_peca) || (!soIrr && r.irregularidades.length)) return false;
    try { rasc.apagarRegistro(chave); } catch (e) { return false; }
    return true;
  }

  function novo(sistema = "") {
    const antes = abertoK();
    if (antes) limparSeVazio(antes);
    let chave;
    try { chave = rasc.novoRegistro({ sistema, resultado: soIrr ? "irregular" : "pendente" }); } catch (e) { erro(e.message); return; }
    abertoPor.set(id, chave);
    congelado = { chave, sistema: R.limparNome(sistema) };
    pintarLista({ foco: sistema ? `reg-${chave}-comp` : `reg-${chave}-sis` });
    mostrar("reg-" + chave);
  }

  async function apagar(chave) {
    const r = rasc.registro(chave);
    if (!r) return;
    const nf = r.fotos.length, np = rasc.pecasDoRegistro(chave).length;
    const nome = r.componente || "Este registro";
    const ehIrr = soIrr && r.resultado === "irregular" && !r.doChecklist;
    if (r.resultado !== "pendente" || r.descricao || r.observacaoTecnica || nf || np) {
      const junto = [nf ? plural(nf, "foto", "fotos") : "", np ? plural(np, "peça", "peças") : ""].filter(Boolean).join(" e ");
      const ok = await confirmar(r.doChecklist ? "Limpar a resposta?" : ehIrr ? "Apagar a irregularidade?" : "Apagar o registro?",
        `${nome}: ${r.doChecklist ? "a resposta e a descrição" : ehIrr ? "a irregularidade e a descrição" : "o registro e a descrição"}${junto ? ` e ${junto}` : ""} ` +
        "saem da inspeção. Não dá para desfazer.", r.doChecklist ? "Limpar" : "Apagar");
      if (!ok) return;
    }
    try { rasc.apagarRegistro(chave); } catch (e) { erro(e.message); return; }
    abertoPor.delete(id);
    congelado = null;
    pintarLista({ foco: r.doChecklist ? `reg-${chave}-q-ok` : "" });
  }

  // ── as fotos do registro ──

  function galeria(chave) {
    const raiz = el("div", { class: "insp-fotos" });
    const estadoF = el("span", { class: "insp-fraco insp-fotos-estado", role: "status" });
    const entrada = (camera) => {
      const i = el("input", { type: "file", accept: "image/*", class: "insp-arquivo", tabIndex: -1, "aria-hidden": "true" });
      if (camera) i.setAttribute("capture", "environment");
      else i.multiple = true;
      i.addEventListener("change", async () => {
        const arqs = [...(i.files || [])];
        i.value = "";
        for (const [n, a] of arqs.entries()) {
          estadoF.textContent = arqs.length > 1 ? `Preparando a foto ${n + 1} de ${arqs.length}…` : "Preparando a foto…";
          try { await rasc.anexarFoto(a, chave); } catch (e) { erro(e.message); break; }
        }
        estadoF.textContent = "";
        pintar();
      });
      return i;
    };
    const cam = entrada(true), arq = entrada(false);
    const pintar = () => {
      const fotos = rasc.fotosDoRegistro(chave);
      const cheio = fotos.length >= B.FOTOS_POR_REGISTRO;
      limpar(raiz).append(
        el("div", { class: "insp-miniaturas" }, fotos.map((f, i) => miniatura(rasc, f, i, pintar))),
        el("div", { class: "insp-fotos-botoes" },
          el("button", { type: "button", class: "insp-foto-bt", id: `reg-${chave}-foto`, disabled: cheio, onclick: () => cam.click() }, icone("camera", 18), "Tirar foto"),
          el("button", { type: "button", class: "discreto", disabled: cheio, onclick: () => arq.click() }, "Escolher do aparelho"),
          cheio ? el("small", { class: "insp-fraco" }, `até ${B.FOTOS_POR_REGISTRO} fotos por registro`) : null,
          estadoF),
        cam, arq);
    };
    pintar();
    return raiz;
  }

  // o alto acompanha cada mudança (sem redesenhar o que a pessoa está digitando)
  desmontes.push(rasc.aoMudar(() => topo.pintar()));
  topo.pintar();
  desenharLista();
  if (irAte) {
    requestAnimationFrame(() => {
      const alvo = document.getElementById("reg-" + irAte);
      if (!alvo) return;
      alvo.scrollIntoView({ block: "center" });
      alvo.classList.add("insp-destaque");
      setTimeout(() => alvo.classList.remove("insp-destaque"), 2400);
    });
  }
}

// ── as peças da irregularidade (sql/12) ────────────────────────────────────

/** "Necessita de peça?" Não/Sim; no Sim, as peças: o código (opcional), a descrição, a quantidade, a unidade e a
 *  observação. Uma irregularidade pode pedir mais de uma. A peça sem código nem descrição fica só neste aparelho
 *  (e impede concluir) até a pessoa completar. `alvo` é o rascunho ou a edição da concluída (`B.Revisao`): os dois têm
 *  `registro`, `pecasDoRegistro`, `novaPeca`, `mudarPeca`, `apagarPeca`, `mudarRegistro` e `doc.pecas`. `falta`: o que
 *  acontece enquanto faltar alguma coisa na peça (no rascunho ela não sobe; na edição, a edição não salva). */
export function blocoPecas(alvo, chave, depois = () => {}, { falta = "enquanto faltar, a peça fica só neste aparelho" } = {}) {
  const raiz = el("div", { class: "insp-pecas", id: `reg-${chave}-pecas` });
  const pintar = (foco = "") => {
    const r = alvo.registro(chave);
    const irr = r && r.irregularidades[0];
    const pecas = alvo.pecasDoRegistro(chave);
    const sim = !!(irr && (irr.precisa_peca || pecas.length));
    const bt = (v, rot) => el("button", { type: "button", class: "insp-r" + (sim === v ? " on" : ""), id: `reg-${chave}-peca-${v ? "sim" : "nao"}`,
      "aria-pressed": String(sim === v), onclick: () => marcar(v) }, rot);
    limpar(raiz).append(
      el("div", { class: "campo" }, el("span", { id: `reg-${chave}-peca-rot` }, "Necessita de peça?"),
        el("div", { class: "insp-resp", role: "group", "aria-labelledby": `reg-${chave}-peca-rot` }, bt(false, "Não"), bt(true, "Sim"))),
      ...(sim ? [
        el("div", { class: "insp-pecas-lista" }, pecas.map((pc, i) => linhaPeca(alvo, chave, pc, i, pintar, falta))),
        ...(pecas.length ? [] : [el("p", { class: "insp-nota" }, "Sem a peça registrada, a irregularidade fica marcada como \"precisa de peça\" (a definir).")]),
        el("button", { type: "button", class: "discreto insp-outro", id: `reg-${chave}-peca-nova`, onclick: () => nova() },
          icone("adicionar", 16), pecas.length ? "Outra peça" : "Registrar a peça"),
      ] : []));
    if (foco) document.getElementById(foco)?.focus();
    depois();
  };
  const marcar = async (v) => {
    try {
      alvo.mudarRegistro(chave, { precisaPeca: v });
    } catch (e) {
      if (!e.precisaConfirmar) { erro(e.message); return; }
      if (!(await confirmar("Não precisa de peça?", `${e.message} Não dá para desfazer.`, "Tirar as peças"))) return;
      try { alvo.mudarRegistro(chave, { precisaPeca: v }, { confirmar: true }); } catch (x) { erro(x.message); return; }
    }
    pintar(v ? `reg-${chave}-peca-nova` : `reg-${chave}-peca-nao`);
  };
  const nova = () => {
    let pid;
    try { pid = alvo.novaPeca(chave); } catch (e) { erro(e.message); return; }
    pintar(`peca-${pid}-cod`);
  };
  pintar();
  return raiz;
}

function linhaPeca(alvo, chave, pc, i, repintar, falta) {
  const idb = `peca-${pc.id}`;
  const aviso = el("small", { class: "insp-peca-falta", id: `${idb}-falta`, "aria-live": "polite" });
  const pintarFalta = () => {
    const f = R.faltaNaPeca(alvo.doc.pecas.find((x) => x.id === pc.id) || pc);
    aviso.textContent = f.length ? `Falta ${f.join(" e ")} (${falta}).` : "";
  };
  const mudar = (campos) => {
    try { alvo.mudarPeca(pc.id, campos); } catch (e) { erro(e.message); }
    pintarFalta();
  };
  const fCod = el("input", { type: "text", id: `${idb}-cod`, value: pc.codigo || "", maxLength: R.LIMITES.peca_codigo, autocomplete: "off",
    placeholder: "Opcional", oninput: () => mudar({ codigo: fCod.value }) });
  const fDesc = el("input", { type: "text", id: `${idb}-desc`, value: pc.descricao || "", maxLength: R.LIMITES.peca_descricao, autocomplete: "off",
    placeholder: "Ex.: jogo de pastilhas dianteiras", oninput: () => mudar({ descricao: fDesc.value }) });
  const fQtd = el("input", { type: "text", inputMode: "decimal", id: `${idb}-qtd`, value: R.textoQuantidade(pc.quantidade), maxLength: 12,
    autocomplete: "off", "aria-describedby": `${idb}-falta`, oninput: () => {
      const ok = R.quantidadeValida(fQtd.value) != null;
      fQtd.setAttribute("aria-invalid", String(!ok));
      if (ok) mudar({ quantidade: fQtd.value });
      else aviso.textContent = "A quantidade é um número maior que zero (ex.: 2 ou 1,5).";
    } });
  const unidades = R.UNIDADES.includes(pc.unidade || "un") ? R.UNIDADES : [...R.UNIDADES, pc.unidade];
  const fUn = el("select", { id: `${idb}-un`, onchange: () => mudar({ unidade: fUn.value }) },
    unidades.map((u) => el("option", { value: u, selected: u === (pc.unidade || "un") }, u)));
  const fObs = el("input", { type: "text", id: `${idb}-obs`, value: pc.observacao || "", maxLength: R.LIMITES.peca_observacao, autocomplete: "off",
    placeholder: "Opcional", oninput: () => mudar({ observacao: fObs.value }) });
  const tirar = async () => {
    const atual = alvo.doc.pecas.find((x) => x.id === pc.id) || pc;
    if ((atual.codigo || atual.descricao) && !(await confirmar("Tirar a peça?", `${R.textoPeca(atual)} sai da irregularidade.`, "Tirar"))) return;
    try { alvo.apagarPeca(pc.id); } catch (e) { erro(e.message); return; }
    repintar(`reg-${chave}-peca-nova`);
  };
  const linha = el("fieldset", { class: "insp-peca", id: idb },
    el("legend", {}, `Peça ${i + 1}`),
    el("label", { class: "campo insp-peca-cod" }, el("span", {}, "Código"), fCod),
    el("label", { class: "campo insp-peca-desc" }, el("span", {}, "Descrição"), fDesc),
    el("label", { class: "campo insp-peca-qtd" }, el("span", {}, "Quantidade"), fQtd),
    el("label", { class: "campo insp-peca-un" }, el("span", {}, "Unidade"), fUn),
    el("label", { class: "campo insp-peca-obs" }, el("span", {}, "Observação"), fObs),
    el("button", { type: "button", class: "discreto insp-perigo-texto insp-peca-tirar", "aria-label": `Tirar a peça ${i + 1}`, onclick: tirar }, "Tirar"),
    aviso);
  pintarFalta();
  return linha;
}

/** Na primeira visita ao rascunho do checklist, abre só o primeiro sistema com componente por avaliar. */
function primeirosFechados(d) {
  const s = new Set();
  if (d.modo !== "checklist") return s;
  const gs = R.emGrupos(d.itens);
  const primeiro = gs.find((g) => g.respondidos < g.total) || gs[0];
  for (const g of gs) if (g !== primeiro) s.add(busca(R.limparNome(g.grupo)));
  return s;
}

/** O alto do rascunho: a frota, a programação, os números e se está tudo no banco. Só redesenha quando o texto muda
 *  (a cada letra digitada ele é chamado, e o leitor de tela não precisa ouvir a mesma coisa de novo). */
function cabecalho(rasc, { editarDados }) {
  const d = rasc.doc;
  const raiz = el("header", { class: "insp-topo" });
  const pintar = () => {
    const c = rasc.contas(), cp = R.contarPecas(d);
    const st = rasc.estado, pend = rasc.pendentes(), inc = rasc.incompletos();
    let sinal, cls;
    if (st.subindo) { sinal = "Subindo para o banco…"; cls = "andando"; }
    else if (!pend) { sinal = "Tudo no banco"; cls = "ok"; }
    else if (pend === inc && !st.erro && !st.semRede) { sinal = "Guardado neste aparelho"; cls = "andando"; }
    else if (st.semRede) { sinal = `Sem sinal: ${plural(pend, "mudança guardada", "mudanças guardadas")} neste aparelho`; cls = "hoje"; }
    else if (st.erro) { sinal = st.erro; cls = "vencida"; }
    else { sinal = `Guardado neste aparelho · ${pend} para subir`; cls = "andando"; }
    const novo = el("div", {},
      el("div", { class: "insp-topo-linha" },
        el("div", { class: "insp-topo-frota" }, d.frota),
        el("div", { class: "insp-topo-dados" },
          el("div", {}, `${br(d.data)}${d.local ? " · " + d.local : ""} · ${R.MODOS[d.modo] || ""}`),
          el("div", { class: "insp-fraco" }, `${d.inspetor}${d.tipo_veiculo ? " · " + d.tipo_veiculo : ""}${d.frota_na_lista ? "" : " · frota fora da lista"}`)),
        el("button", { type: "button", class: "discreto", onclick: editarDados }, "Editar dados")),
      el("div", { class: "insp-topo-linha insp-topo-contas" },
        chipProgramacao(d),
        d.modo === "checklist" ? el("span", { class: "insp-topo-num" }, plural(c.registros, "registro", "registros"))
          : el("span", { class: "insp-topo-num" }, plural(c.irregularidades, "irregularidade", "irregularidades")),
        d.modo === "checklist" && c.irregularidades ? chip(plural(c.irregularidades, "irregularidade", "irregularidades"), "hoje") : null,
        c.p1 ? chip(`${c.p1} P1`, "p1") : null,
        c.fotos ? el("span", { class: "insp-topo-num insp-fraco" }, plural(c.fotos, "foto", "fotos")) : null,
        cp.pecas ? el("span", { class: "insp-topo-num insp-fraco" }, plural(cp.pecas, "peça", "peças")) : null,
        d.modo === "checklist" ? el("span", { class: "insp-topo-num insp-fraco" }, `checklist: ${c.checklistAvaliados} de ${c.checklistTotal} avaliados`) : null),
      el("div", { class: "insp-topo-linha insp-sinal", role: "status" },
        chip(sinal, cls),
        inc ? chip(`${plural(inc, "item incompleto", "itens incompletos")}: só neste aparelho`, "hoje") : null,
        (st.erro || st.semRede) && pend > inc ? el("button", { type: "button", class: "mini", onclick: () => rasc.subir() }, "Tentar de novo") : null),
      ...d.avisos.map((a) => el("p", { class: "insp-alerta" }, a)));
    if (novo.textContent === raiz.textContent && raiz.firstChild) return;
    limpar(raiz).append(...novo.childNodes);
  };
  return { raiz, pintar };
}

/** A data, o local e a programação do mês a que a inspeção está ligada (a frota e a forma não mudam: errou a frota,
 *  descarte e comece outra). */
async function editarDados(rasc) {
  const d = rasc.doc;
  const hoje = M.hoje();
  const fData = el("input", { type: "date", value: d.data, max: hoje });
  const fLocal = el("input", { type: "text", value: d.local || "", maxLength: R.LIMITES.local, placeholder: "Pátio, oficina, cliente… (opcional)" });
  const fProg = el("select", { disabled: true }, el("option", { value: d.programacao_id || "" }, "Carregando a programação…"));
  const nota = el("p", { class: "insp-nota", "aria-live": "polite" });
  let abertas = [];
  (async () => {
    try {
      const [plano, insps, meus] = await Promise.all([B.planoDasInspecoes(), B.inspecoesParaProgramacao(), B.meusRascunhos().catch(() => [])]);
      // sem esta inspeção na conta: a programação ligada a ela continua escolhível
      const todas = juntarInspecoes(insps, meus).filter((i) => i.id !== d.id);
      abertas = P.abertasDaFrota(plano, todas, d.frota, chaveFrota);
      const atual = d.programacao_id && !abertas.some((l) => l.p.id === d.programacao_id) ? plano.find((p) => p.id === d.programacao_id) : null;
      limpar(fProg).append(
        ...abertas.map((l) => el("option", { value: l.p.id }, rotuloProgramacao(l))),
        ...(atual ? [el("option", { value: atual.id }, `${atual.mes} · a de agora`)] : []),
        el("option", { value: "" }, "Não programada (extraordinária)"));
      fProg.value = d.programacao_id || "";
      fProg.disabled = false;
      nota.textContent = abertas.length ? "Ao concluir, a programação escolhida fica concluída na aba Preventivas."
        : "A frota não tem outra inspeção programada em aberto.";
    } catch (e) {
      limpar(fProg).append(el("option", { value: d.programacao_id || "" }, d.programacao_id ? `Programação ${d.programacao_mes || ""}` : "Não programada"));
      nota.textContent = `A programação do mês não abriu agora (${e.message}). Tente de novo com sinal.`;
    }
  })();
  const r = await caixa({ titulo: `Dados da inspeção · ${d.frota}`,
    corpo: el("div", {},
      el("label", { class: "campo" }, el("span", {}, "Data"), fData),
      el("label", { class: "campo" }, el("span", {}, "Local"), fLocal),
      el("label", { class: "campo" }, el("span", {}, "Programação do mês"), fProg),
      nota,
      el("p", { class: "insp-nota" }, `Forma: ${R.MODOS[d.modo] || "—"}. A frota e a forma não mudam: se a frota está errada, descarte este rascunho e comece outro.`)),
    acoes: [{ rotulo: "Cancelar", valor: false }, { rotulo: "Guardar", classe: "primario", valor: true }] });
  if (!r) return;
  try {
    rasc.mudarCabecalho({ data: fData.value, local: fLocal.value });
    if (!fProg.disabled && (fProg.value || null) !== (d.programacao_id || null)) {
      const l = abertas.find((x) => x.p.id === fProg.value);
      rasc.mudarProgramacao(l ? l.p : null);
    }
  } catch (e) { erro(e.message); }
}

function miniatura(rasc, f, i, depois) {
  const img = el("img", { alt: `Foto ${i + 1}`, loading: "lazy", decoding: "async" });
  B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
  return el("button", { type: "button", class: "insp-mini" + (f._subiu ? "" : " so-aqui") + (f.destaque ? " destaque" : ""),
    title: (f._subiu ? "Foto no banco" : "Foto guardada neste aparelho (sobe com sinal)") + (f.destaque ? " · em destaque no relatório" : ""),
    "aria-label": `Foto ${i + 1}${f._subiu ? "" : ", ainda neste aparelho"}${f.destaque ? ", em destaque" : ""}`,
    onclick: () => verFoto(rasc, f, i, depois) }, img,
    ...(f.destaque ? [el("span", { class: "insp-mini-marca", "aria-hidden": "true" }, icone("estrela", 14))] : []));
}

/** A foto aberta, grande. Tocar nela amplia no tamanho de verdade (e se arrasta para ver o detalhe); tocar de novo
 *  volta. No rascunho: pôr ou tirar o destaque (no relatório, a de destaque vai na largura toda) e apagar. */
export function fotoAmpliavel(src, alt) {
  const img = el("img", { class: "insp-foto-grande", alt });
  if (src) img.src = src;
  const quadro = el("button", { type: "button", class: "insp-foto-quadro", "aria-pressed": "false", title: "Tocar para ampliar",
    onclick: () => {
      const amplia = !quadro.classList.contains("ampliada");
      quadro.classList.toggle("ampliada", amplia);
      quadro.setAttribute("aria-pressed", String(amplia));
      quadro.title = amplia ? "Tocar para voltar" : "Tocar para ampliar";
    } }, img);
  return { quadro, img };
}

async function verFoto(rasc, f, i, depois) {
  const { quadro, img } = fotoAmpliavel("", `Foto ${i + 1}`);
  B.urlDaFoto(f).then((u) => { if (u) img.src = u; });
  const rec = B.recursosConhecidos() || {};
  const acoes = rasc.somenteLeitura ? [{ rotulo: "Fechar", valor: false }] : [
    { rotulo: "Apagar a foto", classe: "perigo", valor: "apagar" },
    ...(rec.destaque ? [{ rotulo: f.destaque ? "Tirar o destaque" : "Destacar no relatório", valor: "destaque" }] : []),
    { rotulo: "Fechar", classe: "primario", valor: false }];
  const r = await caixa({ titulo: `Foto ${i + 1}${f.destaque ? " · em destaque" : ""}`, largura: "920px",
    corpo: el("div", {}, quadro, el("p", { class: "insp-nota" }, `${f.largura}×${f.altura} px · ${Math.round((f.bytes || 0) / 1024)} kB · ` +
      (f._subiu ? "no banco" : "guardada neste aparelho") + " · toque na foto para ampliar" +
      (rec.destaque ? ". A foto em destaque vai na largura toda do relatório; as outras, de duas em duas." : ""))),
    acoes });
  if (r === "destaque") {
    try { rasc.destacarFoto(f.id, !f.destaque); } catch (e) { erro(e.message); }
    depois();
  } else if (r === "apagar" && await confirmar("Apagar a foto?", "Ela sai do registro e do banco. Não dá para desfazer.", "Apagar")) {
    try { rasc.apagarFoto(f.id); } catch (e) { erro(e.message); }
    depois();
  }
}

// ── a conferência: o resumo antes de concluir ──────────────────────────────

async function conferencia(raiz, rasc, { ir, desmontes, voltarPara }) {
  const d = rasc.doc;
  const area = el("div", { class: "insp insp-conferir" });
  raiz.append(area);
  const kpi = (rot, val, det = "", cls = "") => el("div", { class: "kpi " + cls }, el("div", { class: "k-rot" }, rot),
    el("div", { class: "k-val" }, String(val)), det ? el("div", { class: "k-det" }, det) : null);
  const obs = el("textarea", { id: "insp-obs-gerais", maxLength: R.LIMITES.obs_gerais, rows: 4, value: d.obs_gerais || "",
    placeholder: "O que vale para a inspeção toda (opcional)", oninput: () => { try { rasc.mudarCabecalho({ obs_gerais: obs.value }); } catch (e) { erro(e.message); } } });
  const corpo = el("div", {});
  const sugestao = el("div", {});
  const pe = el("div", { class: "insp-pe" });
  area.append(
    el("button", { type: "button", class: "discreto insp-voltar", onclick: () => ir("r=" + d.id) }, "‹ Voltar aos registros"),
    // o próprio alto (não o .cabec do site, que esconde o h1 na tela larga): a frota fica sempre à vista
    el("header", { class: "insp-topo" },
      el("div", { class: "insp-topo-linha" },
        el("h1", { class: "insp-topo-frota" }, d.frota),
        el("div", { class: "insp-topo-dados" },
          el("div", {}, `Conferir antes de concluir · ${br(d.data)}${d.local ? " · " + d.local : ""}`),
          el("div", { class: "insp-fraco" }, `${d.inspetor}${d.tipo_veiculo ? " · " + d.tipo_veiculo : ""} · ${R.MODOS[d.modo] || ""}`)),
        chipProgramacao(d))),
    sugestao, corpo,
    el("section", { class: "insp-bloco" }, el("label", { class: "campo" }, el("span", {}, "Considerações finais"), obs,
      el("small", {}, "Opcional. Entra no fim do relatório, como você escreveu."))),
    pe);

  const livre = d.modo !== "checklist";
  const pintar = () => {
    const c = rasc.contas(), cp = R.contarPecas(d), faltas = rasc.faltas(), pend = rasc.pendentes();
    const novo = el("div", {},
      // na livre, os registros são as irregularidades (sem OK): a conta dos registros é só a do checklist
      ...(livre ? [] : [
        el("h2", { class: "insp-h2" }, "Registros"),
        el("div", { class: "kpis" },
          kpi("Registros", c.registros, c.registrosLivres ? `${c.registrosLivres} fora do checklist` : ""),
          kpi("OK", c.registrosOk, "", "ok"),
          kpi("Com irregularidade", c.registrosIrregulares, "", c.registrosIrregulares ? "hoje" : ""),
          kpi("Não se aplica", c.registrosNA)),
        el("h2", { class: "insp-h2" }, "Checklist de referência"),
        el("div", { class: "kpis" },
          kpi("Avaliados", `${c.checklistAvaliados} de ${c.checklistTotal}`, "OK + irregularidade"),
          kpi("Não se aplica", c.checklistNA),
          kpi("Não avaliados", c.checklistNaoAvaliados, "não impedem concluir"))]),
      el("h2", { class: "insp-h2" }, "Irregularidades"),
      el("div", { class: "kpis" },
        kpi("Irregularidades", c.irregularidades, "vão para o acompanhamento"),
        kpi("P1", c.p1, "", c.p1 ? "vencida" : ""), kpi("P2", c.p2), kpi("P3", c.p3),
        kpi("Fotos", c.fotos),
        ...(cp.pecas || cp.irregularidadesComPeca ? [kpi("Peças", cp.pecas, cp.pecasSemCodigo ? `${cp.pecasSemCodigo} sem código`
          : cp.irregularidadesComPeca ? plural(cp.irregularidadesComPeca, "irregularidade pede", "irregularidades pedem") : "")] : [])),
      livre && c.registrosOk ? el("p", { class: "insp-nota" }, `${plural(c.registrosOk, "registro OK de antes continua", "registros OK de antes continuam")} na inspeção (a livre agora registra só irregularidades).`) : null,
      faltas.length ? el("section", { class: "insp-bloco insp-faltas", role: "alert" },
        el("h2", { class: "insp-h2" }, "Falta para concluir"),
        el("p", {}, R.fraseDasFaltas(faltas)),
        el("ul", {}, faltas.map((f) => el("li", {}, f.chave
          ? el("button", { type: "button", class: "insp-link", onclick: () => ir(`r=${d.id}&reg=${encodeURIComponent(f.chave)}`) }, f.texto)
          : f.texto))))
        : rasc.semIrregularidade()
          ? el("p", { class: "insp-ok" }, "Nenhuma irregularidade registrada: ao concluir, a inspeção fica registrada como frota sem irregularidade (a tela pede a confirmação).")
          : el("p", { class: "insp-ok" }, "Pronto para concluir. As irregularidades não impedem: elas vão para o acompanhamento do inspetor e do PCM."),
      listaRegistros(rasc, { ir }));
    if (novo.textContent !== corpo.textContent || !corpo.firstChild) limpar(corpo).append(...novo.childNodes);
    limpar(pe).append(
      el("button", { type: "button", class: "perigo", onclick: descartar }, "Descartar o rascunho"),
      el("span", { class: "espaco" }),
      pend ? el("span", { class: "insp-fraco" }, rasc.estado.semRede ? "Sem sinal: concluir pede sinal." : `${pend} para subir antes de concluir`) : el("span"),
      el("button", { type: "button", class: "primario insp-grande", disabled: !!faltas.length, onclick: concluir }, "Concluir a inspeção"));
  };

  // a frota tem programação em aberto e esta inspeção está como não programada: oferece ligar (sem ligar sozinho)
  const oferecer = async () => {
    limpar(sugestao);
    if (d.programacao_id) return;
    try {
      const [plano, insps, meus] = await Promise.all([B.planoDasInspecoes(), B.inspecoesParaProgramacao(), B.meusRascunhos().catch(() => [])]);
      const abertas = P.abertasDaFrota(plano, juntarInspecoes(insps, meus).filter((i) => i.id !== d.id), d.frota, chaveFrota);
      if (!abertas.length || d.programacao_id) return;
      const l = abertas[0];
      sugestao.append(el("div", { class: "insp-alerta insp-sugestao" },
        el("span", {}, `A ${d.frota} tem inspeção programada em aberto (${rotuloProgramacao(l)}), e esta está como não programada. Se ela cumpre essa programação, ligue antes de concluir.`),
        el("button", { type: "button", class: "mini primario", onclick: () => {
          try { rasc.mudarProgramacao(l.p); } catch (e) { erro(e.message); return; }
          avisar(`Ligada à programação de ${l.p.mes}.`);
          limpar(sugestao);
          const ch = area.querySelector(".insp-topo .chip:last-child");
          if (ch) ch.replaceWith(chipProgramacao(d));
        } }, "Ligar a ela")));
    } catch (e) { /* sem a programação, a conferência segue sem a sugestão */ }
  };

  async function concluir(e) {
    const b = e.currentTarget;          // antes de esperar: depois do await o evento já não tem alvo
    const prog = d.programacao_id ? ` A programação de ${d.programacao_mes || "do mês"} fica concluída.` : "";
    const rec = B.recursosConhecidos() || {};
    const depois = rec.revisao ? "Depois de concluída, o relatório sai com o número, as irregularidades vão para o acompanhamento e o que for corrigido fica registrado como revisão."
      : "Depois de concluída, ela não muda mais: o relatório sai com o número e as irregularidades vão para o PCM.";
    const ok = rasc.semIrregularidade()
      ? await confirmar("Concluir sem irregularidade?", `Nenhuma irregularidade foi registrada: a inspeção da ${d.frota} fica concluída como frota sem irregularidade (o relatório diz isso).${prog}`, "Concluir sem irregularidade")
      : await confirmar("Concluir a inspeção?", depois + prog, "Concluir");
    if (!ok) return;
    b.disabled = true;
    b.textContent = "Concluindo…";
    try {
      const insp = await rasc.concluir();
      abertoPor.delete(d.id);
      fechadosPor.delete(d.id);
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
    if (!(await confirmar("Descartar o rascunho?", `A inspeção da ${d.frota} sai da sua lista e as fotos são apagadas. No banco ela fica registrada como descartada` +
      (d.programacao_id ? ", e a programação fica livre para outra inspeção" : "") + ". Não dá para desfazer.", "Descartar"))) return;
    try {
      await rasc.descartar();
      abertoPor.delete(d.id);
      fechadosPor.delete(d.id);
      avisar("Rascunho descartado.");
      ir(voltarPara);
    } catch (x) { erro(x.message); }
  }
  desmontes.push(rasc.aoMudar(pintar));
  pintar();
  oferecer();
  if (rasc.pendentes() > rasc.incompletos()) rasc.subir().catch(() => {});
}

/** Os registros por sistema, curtos (a conferência): cada um leva ao registro no rascunho. */
function listaRegistros(rasc, { ir }) {
  const d = rasc.doc;
  const livre = d.modo !== "checklist";
  const gs = R.emSistemas(rasc.registros());
  if (!gs.length) return el("p", { class: "insp-nota" }, livre ? "Nenhuma irregularidade registrada." : "Nenhum registro ainda.");
  return el("section", { class: "insp-bloco insp-conf-regs" },
    el("h2", { class: "insp-h2" }, livre ? "As irregularidades" : "Os registros"),
    gs.map((g) => el("div", { class: "insp-conf-sis" },
      el("h3", {}, g.sistema, el("span", { class: "insp-fraco" }, ` · ${livre && g.registros.every((r) => r.resultado === "irregular")
        ? plural(g.registros.length, "irregularidade", "irregularidades") : plural(g.registros.length, "registro", "registros")}`)),
      el("ul", { class: "insp-lista-reg" }, g.registros.map((r) => {
        const np = rasc.pecasDoRegistro(r.chave).length;
        return el("li", {},
          el("button", { type: "button", class: "insp-conf-reg", onclick: () => ir(`r=${d.id}&reg=${encodeURIComponent(r.chave)}`) },
            el("span", { class: "insp-reg-nome" }, r.componente || "Sem componente"),
            livre && r.resultado === "irregular" ? null : chip(CURTO[r.resultado] || r.resultado, CHIP[r.resultado]),
            r.prioridade ? chip("P" + r.prioridade, r.prioridade === 1 ? "p1" : "") : null,
            r.fotos.length ? el("span", { class: "insp-reg-nfotos", title: plural(r.fotos.length, "foto", "fotos") }, icone("camera", 15), String(r.fotos.length)) : null,
            np ? el("span", { class: "insp-reg-nfotos", title: plural(np, "peça", "peças") }, icone("peca", 15), String(np)) : null,
            r.descricao ? el("span", { class: "insp-conf-desc" }, r.descricao) : null));
      })))));
}
