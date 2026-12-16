// Ferramenta de tela: criar elemento, abrir caixa, avisar.
//
// Sem framework de propósito. O que o site faz — listar, filtrar, abrir uma
// caixa, gravar um evento — cabe em manipulação direta de DOM, e o site antigo
// mostrou que o custo de manter uma camada a mais não se paga aqui.

export function el(tag, props = {}, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "dataset") Object.assign(n.dataset, v);
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== "list" && k !== "form") n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const f of filhos.flat(9)) {
    if (f == null || f === false) continue;
    n.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return n;
}

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Há texto selecionado agora?
 *
 *  Existe para corrigir um incômodo que aparece o tempo todo: o evento `click`
 *  dispara no ANCESTRAL COMUM de onde o botão desceu e onde subiu. Quem arrasta
 *  o mouse para copiar o número de uma OS começa dentro do cartão e larga fora
 *  dele — e o navegador entende isso como um clique no que estiver em volta.
 *  Resultado: selecionar texto abria a ficha, ou fechava a caixa de diálogo.
 *
 *  Então todo clique que ABRE ou FECHA alguma coisa pergunta isto antes. */
export function selecionando() {
  const s = window.getSelection && window.getSelection();
  return !!(s && String(s).trim().length);
}

/** Envolve um clique para que ele não dispare quando a pessoa está só
 *  selecionando texto. */
export function cliqueLimpo(fn) {
  return e => { if (!selecionando()) fn(e); };
}

export function limpar(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

/** (16/12/2026) Refaz uma área da tela sem a página pular debaixo da mão de quem está usando. A área se esvazia antes
 *  de se refazer, e a busca que encolhe a lista deixava a página mais curta que a rolagem: o navegador puxava tudo para
 *  cima e o campo pulava enquanto se digitava (no celular, para trás do teclado). A área segura a altura enquanto se
 *  refaz e ganha embaixo o espaço que faltar para a rolagem ficar onde estava; o espaço é refeito a cada desenho e some
 *  quando a lista volta a crescer. Quem troca de tela ou de aba e quer ir para o alto rola depois. */
export function semPular(area, desenhar) {
  const y = window.scrollY;
  area.style.minHeight = area.offsetHeight + "px";
  area.style.paddingBottom = "";
  try { return desenhar(); } finally {
    area.style.minHeight = "";
    // a altura da página nunca é menor que a janela: a conta pode precisar de uma segunda volta
    let espaco = 0;
    for (let i = 0; i < 3 && y > 0; i++) {
      const falta = Math.ceil(y + window.innerHeight - document.documentElement.scrollHeight);
      if (falta <= 0) break;
      espaco += falta;
      area.style.paddingBottom = espaco + "px";
    }
    if (window.scrollY !== y) window.scrollTo(0, y);
  }
}

// ── datas na tela ───────────────────────────────────────────────────────────

export function br(iso) {
  if (!iso) return "—";
  const [a, m, d] = String(iso).split("-");
  return `${d}/${m}/${a}`;
}

export function brCurto(iso) {
  if (!iso) return "—";
  const [, m, d] = String(iso).split("-");
  return `${d}/${m}`;
}

export function quando(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ── caixa de diálogo ────────────────────────────────────────────────────────

// As caixas abertas, a de cima por último: uma caixa pode abrir outra (a confirmação de dentro de uma ficha). Só a de
// cima ouve o teclado — antes, o Esc na confirmação fechava as duas.
const abertas = [];

/** Fecha a caixa aberta (a de cima), como o ×. Para um botão de dentro dela
 *  que leva a outra tela. */
export function fecharCaixa() { if (abertas.length) abertas[abertas.length - 1](undefined); }

// O que recebe o foco pelo teclado dentro de uma caixa: o Tab dá a volta nela, não sai para a página de trás.
const FOCAVEL = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), ' +
  'textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const focaveis = cx => [...cx.querySelectorAll(FOCAVEL)]
  .filter(n => n.getClientRects().length && getComputedStyle(n).visibility !== "hidden");
// O foco de verdade, atravessando a área isolada do painel de OS.
function focoAgora() {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
}
// (16/12/2026) Com uma caixa aberta, a página de trás fica parada: a roda do mouse ou o dedo no fundo escuro, e a
// rolagem da ficha que chegava ao fim, levavam a lista de trás junto, e a pessoa fechava a ficha noutro lugar. Sem a
// barra de rolagem (no computador com Windows ela ocupa espaço), a página andaria para o lado: o lugar dela fica
// guardado enquanto a caixa está aberta. O CSS é o `html.travado`.
function travarPagina(travar) {
  const raiz = document.documentElement;
  if (travar && !raiz.classList.contains("travado")) {
    raiz.style.scrollbarGutter = window.innerWidth - raiz.clientWidth > 0 ? "stable" : "";
    raiz.classList.add("travado");
  } else if (!travar) {
    raiz.classList.remove("travado");
    raiz.style.scrollbarGutter = "";
  }
}

/** Abre uma caixa e devolve o que o botão escolhido devolver.
 *
 *  `corpo` recebe um objeto `ctx` com `fechar(valor)` para o conteúdo poder
 *  resolver sozinho — é o que um formulário faz ao ser enviado. */
export function caixa({ titulo, corpo, acoes = [], largura = "" }) {
  return new Promise(resolve => {
    const fundo = el("div", { class: "fundo" });
    const cx = el("div", { class: "caixa", role: "dialog", "aria-modal": "true",
      "aria-label": titulo });
    if (largura) cx.style.maxWidth = largura;

    // (16/12/2026) O foco volta para quem abriu a caixa (a linha, o botão) quando ela fecha — antes ia para o começo
    // da página, e quem usa o teclado recomeçava do alto. Sem mexer na rolagem; e no toque, não volta para um campo
    // de texto (o teclado do celular abriria de novo sozinho).
    const voltaFoco = focoAgora();
    let resolvido = false;
    const fechar = v => {
      if (resolvido) return;
      resolvido = true;
      fundo.remove();
      document.removeEventListener("keydown", tecla);
      const i = abertas.indexOf(fechar);
      if (i >= 0) abertas.splice(i, 1);
      if (!abertas.length) travarPagina(false);
      const texto = voltaFoco && /^(INPUT|TEXTAREA)$/.test(voltaFoco.tagName) && !/^(checkbox|radio|button|submit)$/.test(voltaFoco.type);
      if (voltaFoco && voltaFoco !== document.body && voltaFoco.isConnected && typeof voltaFoco.focus === "function"
        && !(texto && window.matchMedia && matchMedia("(pointer: coarse)").matches)) {
        try { voltaFoco.focus({ preventScroll: true }); } catch (e) { /* segue */ }
      }
      resolve(v);
    };
    const tecla = e => {
      if (abertas[abertas.length - 1] !== fechar) return;
      if (e.key === "Escape") { e.preventDefault(); return fechar(undefined); }
      if (e.key === "Tab") {
        const f = focaveis(cx);
        if (!f.length) { e.preventDefault(); return; }
        const a = focoAgora(), prim = f[0], ult = f[f.length - 1];
        if (!cx.contains(a)) { e.preventDefault(); (e.shiftKey ? ult : prim).focus(); }
        else if (e.shiftKey && a === prim) { e.preventDefault(); ult.focus(); }
        else if (!e.shiftKey && a === ult) { e.preventDefault(); prim.focus(); }
        return;
      }
      // Enter num campo de uma linha faz o que o botão azul faz. Quem lança
      // baixa o dia inteiro digita data e aperta Enter sem olhar para a tela;
      // obrigar a mirar o botão a cada vez é atrito que se paga caro. No que
      // tem o Enter dele (botão, link, área de texto, linha que abre algo), não.
      if (e.key === "Enter" && !e.shiftKey) {
        const alvo = e.target;
        const campo = alvo && alvo.tagName;
        if (campo === "TEXTAREA" || campo === "BUTTON" || campo === "A" || campo === "SUMMARY") return;
        if (campo !== "INPUT" && campo !== "SELECT" && alvo !== cx && cx.contains(alvo) && alvo.hasAttribute("tabindex")) return;
        const principal = cx.querySelector("footer button.primario");
        if (principal) { e.preventDefault(); principal.click(); }
      }
    };

    const conteudo = typeof corpo === "function" ? corpo({ fechar }) : corpo;
    cx.append(...[
      el("header", {},
        el("h2", {}, titulo),
        el("button", { class: "x", title: "Fechar", onclick: () => fechar(undefined) }, "×")),
      el("div", { class: "corpo" }, conteudo),
      acoes.length ? el("footer", {}, acoes.map(a =>
        el("button", {
          class: a.classe || "",
          onclick: async () => {
            try { fechar(a.valor !== undefined ? a.valor : (a.acao ? await a.acao() : true)); }
            catch (e) { erro(e.message || String(e)); }
          },
        }, a.rotulo))) : null,
    ].filter(Boolean));

    fundo.append(cx);
    // Fecha só quando o clique COMEÇOU e TERMINOU no fundo. Sem guardar onde
    // começou, soltar o mouse no fundo depois de selecionar texto lá dentro
    // fechava a caixa e perdia o que estava digitado.
    let comecouNoFundo = false;
    fundo.addEventListener("pointerdown", e => { comecouNoFundo = e.target === fundo; });
    fundo.addEventListener("click", e => {
      if (e.target === fundo && comecouNoFundo && !selecionando()) fechar(undefined);
    });
    document.body.append(fundo);
    travarPagina(true);
    document.addEventListener("keydown", tecla);
    abertas.push(fechar);
    // O cursor vai para o primeiro CAMPO do corpo — não para o primeiro botão
    // da caixa, que é o "×" do cabeçalho. Com o foco no "×", quem abria "Dar
    // baixa" e apertava Enter para aceitar a data de hoje FECHAVA a caixa sem
    // gravar a baixa. E se a pessoa já clicou num campo antes disto rodar, o
    // foco fica onde ela está.
    // (16/12/2026) No toque, o primeiro campo de digitar não recebe o cursor sozinho: o teclado do celular abria junto
    // com a caixa e cobria metade dela antes de a pessoa ler o que ela pede. A caixa fica com o foco (o Tab e o leitor
    // de tela começam nela) e o teclado abre quando a pessoa toca no campo.
    let foco = cx.querySelector(".corpo input:not([type=hidden]), .corpo select, .corpo textarea") ||
      cx.querySelector("footer button.primario") || cx.querySelector("footer button");
    const deDigitar = foco && (foco.tagName === "TEXTAREA" || (foco.tagName === "INPUT"
      && !/^(checkbox|radio|button|submit|range|color|file|date|time|datetime-local|month|week)$/.test(foco.type)));
    if (deDigitar && window.matchMedia && matchMedia("(pointer: coarse)").matches) { cx.tabIndex = -1; foco = cx; }
    if (foco) {
      setTimeout(() => {
        const atual = document.activeElement;
        if (atual && atual !== document.body && cx.contains(atual)) return;
        foco.focus();
      }, 30);
    }
  });
}


export async function confirmar(titulo, texto, rotuloSim = "Confirmar") {
  return await caixa({
    titulo,
    corpo: el("p", {}, texto),
    acoes: [
      { rotulo: "Cancelar", valor: false },
      { rotulo: rotuloSim, classe: "primario", valor: true },
    ],
  }) === true;
}

// ── avisos ──────────────────────────────────────────────────────────────────

export function avisar(texto, tipo = "") {
  const n = el("div", { class: "aviso " + tipo }, texto);
  let caixaAvisos = $("#avisos");
  if (!caixaAvisos) {
    caixaAvisos = el("div", { id: "avisos" });
    document.body.append(caixaAvisos);
  }
  caixaAvisos.append(n);
  setTimeout(() => n.classList.add("saindo"), 3600);
  setTimeout(() => n.remove(), 4200);
}

export const erro = t => avisar(t, "ruim");

// ── formulário ──────────────────────────────────────────────────────────────

export function campo(rotulo, entrada, dica = "") {
  return el("label", { class: "campo" },
    el("span", {}, rotulo),
    entrada,
    dica ? el("small", {}, dica) : null);
}

/** Campo de senha com o olhinho: mostra o que foi digitado, para conferir
 *  antes de entrar. No celular, errar uma letra da senha sem ver é o erro
 *  mais comum de quem entra em pé no pátio. */
export function senhaComOlho(entrada) {
  const botao = el("button", {
    type: "button", class: "olho", title: "Mostrar a senha", "aria-label": "Mostrar a senha",
    onclick: () => {
      const ver = entrada.type === "password";
      entrada.type = ver ? "text" : "password";
      botao.textContent = ver ? "Esconder" : "Mostrar";
      botao.title = ver ? "Esconder a senha" : "Mostrar a senha";
      botao.setAttribute("aria-label", botao.title);
      entrada.focus();
    },
  }, "Mostrar");
  return el("span", { class: "senha-olho" }, entrada, botao);
}

export function selecao(opcoes, valor, props = {}) {
  return el("select", props, opcoes.map(o => {
    const v = typeof o === "string" ? o : o.v;
    const t = typeof o === "string" ? o : o.t;
    return el("option", { value: v, selected: String(v) === String(valor ?? "") }, t);
  }));
}

/** Lista de sugestões para um campo de texto livre — executante, frota, motivo.
 *  Digitar continua valendo: a lista é atalho, não gaiola. */
export function comSugestoes(entrada, valores, id) {
  const dl = el("datalist", { id }, valores.map(v => el("option", { value: v })));
  entrada.setAttribute("list", id);
  return el("span", { class: "com-lista" }, entrada, dl);
}

export function chip(texto, classe = "") {
  return el("span", { class: "chip " + classe }, texto);
}

/** Barra de proporção, para os indicadores. SVG na mão porque é uma barra:
 *  puxar uma biblioteca de gráfico para isto custaria mais do que resolve. */
export function barras(itens, { altura = 26 } = {}) {
  const total = itens.reduce((s, i) => s + i.valor, 0) || 1;
  return el("div", { class: "barras" }, itens.map(i => {
    const pct = i.valor * 100 / total;
    return el("div", { class: "barra", title: `${i.rotulo}: ${i.valor} (${Math.round(pct)}%)` },
      el("div", { class: "trilho" },
        el("div", { class: "cheio " + (i.cor || ""), style: `width:${pct}%;height:${altura}px` })),
      el("div", { class: "leg" },
        el("b", {}, String(i.valor)), " ", i.rotulo,
        el("i", {}, ` ${Math.round(pct)}%`)));
  }));
}

export function medidor(pct, rotulo) {
  const p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const cor = pct == null ? "neutro" : (p >= 90 ? "bom" : p >= 70 ? "medio" : "ruim");
  return el("div", { class: "medidor " + cor },
    el("div", { class: "num" }, pct == null ? "—" : `${p}%`),
    el("div", { class: "trilho" }, el("div", { class: "cheio", style: `width:${p}%` })),
    el("div", { class: "rot" }, rotulo));
}

export function cartaoNumero(valor, rotulo, detalhe = "", classe = "") {
  return el("div", { class: "cartao-num " + classe },
    el("div", { class: "v" }, String(valor)),
    el("div", { class: "r" }, rotulo),
    detalhe ? el("div", { class: "d" }, detalhe) : null);
}


/** O mesmo conjunto nas duas formas: tabela no computador, cartões no celular.
 *  Um só lugar monta as duas para elas nunca mostrarem coisas diferentes. */

export function vazio(texto) {
  return el("p", { class: "nada" }, texto);
}
