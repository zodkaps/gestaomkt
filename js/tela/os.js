// OS Makro: o painel de OS do Protheus como uma tela do site (09/11/2026).
//
// Era uma página à parte (os.html), aberta por um link; agora mora no mesmo
// menu, com o mesmo login, o mesmo topo e o mesmo tema das movimentações e
// preventivas. O painel (js/os/painel.js) desenha numa área isolada (shadow
// DOM) com o css/os.css: ele usa nomes de estilo iguais aos do site (kpi, aba,
// botao…), e assim um não bagunça o outro. As cores de base e a fonte
// atravessam a fronteira: vêm do site, que decide o claro e o escuro.
//
// Quem vê: o banco decide — `ve_os()`, a marca `os_makro` em `pessoas`
// (sql/04_painel_os.sql). Os dados vêm do bucket privado `painel-os`
// (atual.json.gz); a lista do bucket diz quando ele mudou, para não baixar tudo
// à toa. Uma cópia fica neste aparelho para abrir sem rede, presa ao e-mail de
// quem baixou — e sai quando a pessoa sai (js/nuvem.js).

import * as dados from "../dados.js";
import * as nuvem from "../nuvem.js";
import * as pessoas from "../pessoas.js";
import * as ev from "../eventos.js";
import { BANCO_ACEITA_TRATATIVAS } from "../config.js";
import { montarTratativas } from "../os/tratativas.js";
import { iniciarPainel } from "../os/painel.js";
import { paradaPorFrota, numeroDaFrota } from "../decisoes.js";
import { hoje } from "../modelo.js";
import { abrirImportar, abrirVolta, baixarJSON, arquivosDoPainel, diasGuardados, baixarDia, lerImportacoes } from "../os/importar.js";
import { mesclarIndice, arquivoDaVersao } from "../os/publicar.js";

const GUARDA = "painel_os";
const br = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "");

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === "text") e.textContent = v;
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
  }
  for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) e.append(f);
  return e;
}

// O d3 só carrega quando a tela abre: o resto do site não usa.
let d3P = null;
function carregarD3() {
  if (globalThis.d3) return Promise.resolve();
  return d3P || (d3P = new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = new URL("../../vendor/d3.min.js", import.meta.url).href;
    s.onload = ok;
    s.onerror = () => { d3P = null; erro(new Error("Não carregou o desenhador de gráficos (sem rede?).")); };
    document.head.append(s);
  }));
}

// O estilo do painel, dentro da área isolada. Espera carregar, para não piscar sem estilo.
const estilo = (sombra) => new Promise((ok) => {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = new URL("../../css/os.css", import.meta.url).href;
  l.onload = l.onerror = ok;
  sombra.append(l);
});

/** O download de um arquivo pelo próprio navegador (CSV, imagem, PDF). */
const baixar = {
  async save({ filename, data }) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(data);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  },
};

export async function montar(raiz, ctx, params = new URLSearchParams()) {
  const host = el("div", { class: "os-host" });
  // (16/12/2026) no celular o topo só tem o voltar: o nome da tela vem aqui, como nas outras (no computador, o topo diz)
  raiz.append(el("div", { class: "cabec cabec-cel" }, el("h1", {}, "OS Makro")), host);
  const sombra = host.attachShadow({ mode: "open" });
  // o tema é o do site: copia a escolha e acompanha o ◐
  const tema = () => { host.dataset.tema = document.documentElement.dataset.tema === "claro" ? "claro" : "escuro"; };
  tema();
  const vigia = new MutationObserver(tema);
  vigia.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });

  // `vez`: cada abertura tem a sua; a que perdeu a vez (tela fechada, ou "Tentar de novo" de novo) para
  // onde estiver, sem mexer no molde da mais nova
  let vivo = true, painel = null, atualD = null, atualMeta = null, versaoAberta = "", avisoDepois = "", vez = 0;
  const $ = (s) => sombra.querySelector(s);
  const parar = () => { if (painel) { painel.parar(); painel = null; } };
  const tentarDeNovo = () => el("button", { type: "button", class: "botao", text: "Tentar de novo", on: { click: () => abrir() } });

  /** Um molde novo a cada abertura: os ouvintes do painel anterior vão embora com os elementos dele. */
  function novoMolde() {
    parar();
    for (const n of [...sombra.childNodes]) if (n.nodeName !== "LINK") n.remove();
    sombra.append(document.getElementById("molde-os").content.cloneNode(true));
  }
  /** A porta: uma mensagem e o que fazer, no lugar do painel. (08/12/2026) Com um desenho em cima, que diz de que se
   *  trata: entrar, acesso, sem conexão, sem dados ou erro (o desenho é do css/os.css). */
  const ARTE = [[/^Entre/, "entrar"], [/liberado/, "cadeado"], [/^Sem conexão/, "nuvem"], [/não tem dados/, "arquivo"]];
  function porta(titulo, texto, ...acoes) {
    const arte = (ARTE.find(([re]) => re.test(titulo)) || [null, "alerta"])[1];
    $("#os-porta").hidden = false;
    $("#os-porta").replaceChildren(el("div", { class: "porta-caixa" },
      el("span", { class: "porta-arte a-" + arte, "aria-hidden": "true" }, el("i")),
      el("h2", { text: titulo }), texto ? el("p", { text: texto }) : null,
      acoes.length ? el("div", { class: "porta-acoes" }, ...acoes) : null));
  }
  // (12/11/2026) o índice das atualizações vem dentro do pacote publicado; as linhas de antes, do importacoes.json.gz.
  // As cópias para comparar: a versão publicada de cada dia (versoes/) e, antes de 12/11/2026, as de dias/.
  const indice = async () => mesclarIndice((atualMeta && atualMeta.importacoes) || [], await lerImportacoes());
  const ultimaDoDia = async (dia) => (await indice()).filter((l) => l.id && l.base === dia && l.tipo !== "volta").pop();
  const fontes = (podeAtualizar) => ({
    importacoes: indice,
    dias: async () => [...new Set([...(await indice()).filter((l) => l.id).map((l) => l.base), ...(await diasGuardados())])].sort(),
    dia: async (dia) => { const l = await ultimaDoDia(dia); return l ? baixarJSON(arquivoDaVersao(l.id)) : baixarDia(dia); },
    // (19/11/2026) cada cópia guardada com o dia e a hora em que foi publicada (no horário daqui): o plano de segunda
    // da aderência é a primeira publicada na segunda (js/os/indicadores.js, copiaDaSemana)
    copias: async () => {
      const local = (x) => { const d = new Date(x); if (isNaN(d)) return null; const p = (n) => String(n).padStart(2, "0");
        return { dia: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hora: `${p(d.getHours())}:${p(d.getMinutes())}` }; };
      const [idx, guardados] = await Promise.all([indice(), diasGuardados()]);
      // as de antes de 12/11/2026 (dias/): uma cópia por dia do export, a da última gravação dele
      const temDia = new Set(guardados), l = [], velhas = new Map();
      for (const x of idx) {
        if (x.tipo === "volta") continue;
        // (19/11/2026) com o plano guardado na linha, se ela tiver (os Indicadores não precisam baixar a cópia)
        if (x.id) { const q = local(x.publicado_em); if (q) l.push({ ...q, id: x.id, base: x.base, ...(x.planos ? { planos: x.planos } : {}) }); }
        else if (temDia.has(x.base)) velhas.set(x.base, x);
      }
      for (const b of guardados) l.push({ ...((velhas.has(b) && local(velhas.get(b).gerado_em)) || { dia: b, hora: "" }), base: b });
      return l;
    },
    copia: (c) => (c.id ? baixarJSON(arquivoDaVersao(c.id)) : baixarDia(c.base)),
    versao: () => (atualMeta && atualMeta.versao_id) || "",
    voltar: podeAtualizar ? (linha) => abrirVolta({ linha, publicada: { D: atualD, meta: atualMeta }, versaoAberta, quem: pessoas.nome() || "—",
      aoGravar: gravouNovo, raiz: sombra }) : null,
  });
  let podeAtualizar = false, podeVer = null;
  // (26/11/2026) as tratativas de OS: os pedidos moram na fita (eventos), e o banco confere quem pode o quê
  // (sql/08_tratativas.sql). Só o PCM lança na fita; pede quem vê o painel, trata quem o atualiza. Sem o 08 no banco
  // (BANCO_ACEITA_TRATATIVAS), ou sem conexão para saber quem é quem, nada aparece. Grava direto no banco, fora da fila
  // do aparelho: um pedido recusado não prende os outros lançamentos da pessoa — o erro aparece na hora, e nada fica.
  const tratativas = () => {
    if (!BANCO_ACEITA_TRATATIVAS || podeVer !== true || pessoas.papel() !== "pcm" || !nuvem.ligada()) return null;
    return {
      quem: pessoas.nome() || "",
      podePedir: true,
      podeTratar: podeAtualizar,
      lista: () => montarTratativas(ev.log),
      ouvir: (fn) => ev.ouvir(fn),
      novoId: () => ev.novoId(),
      async gravar(evs) {
        const quem = pessoas.nome();
        if (!quem) throw new Error("entre de novo: o site não sabe quem você é");
        const completos = evs.map((e) => ({ id: ev.novoId(), ts: ev.agora(), autor: quem, origem: "manual", motivo: "", dados: {}, ...e }));
        await nuvem.enviar(completos);
        await ev.receber(completos);
        return completos;
      },
    };
  };
  function mostrar(D, aviso = "", meta = null) {
    atualD = D;
    atualMeta = meta;
    if (avisoDepois && !aviso) { aviso = avisoDepois; avisoDepois = ""; }
    $("#os-porta").hidden = true;
    for (const s of [".os-cab", ".abas", ".barra", ".pg"]) $(s).hidden = false;
    // a aba do endereço de agora: depois de atualizar com o Protheus, o painel reabre na aba em que estava (a etapa 9: o menu
    // e as abas trocam o endereço sem remontar a tela, e o `params` é o da montagem)
    // (30/12/2026, a etapa 10) a parada da preventiva do mês de cada frota, da fita, para a Carteira por frota: só para
    // quem lê a fita (o PCM e a operação; a consulta não lê). A frota do Protheus acha a da fita pelo número.
    const paradas = ["pcm", "operacao"].includes(pessoas.papel())
      ? () => { const m = paradaPorFrota(ev.lista("preventiva"), hoje()); return (f) => m.get(numeroDaFrota(f)) || null; } : null;
    painel = iniciarPainel(aviso ? { ...D, aviso } : D, { baixar, raiz: sombra, paradas, aba: new URLSearchParams(location.hash.split("?")[1] || "").get("aba") || params.get("aba") || "", meta, trat: tratativas(),
      // as cópias guardadas de cada atualização: a Auditoria compara duas
      fontes: fontes(podeAtualizar),
      // o relatório sai no tema claro: o site fica claro só enquanto os cartões viram imagem. (16/12/2026) E com o papel
      // branco (`data-captura`, css/mkt.css): na tela o claro tem o cartão quase branco, e a imagem vai para a folha branca
      // do PDF — sairia um retângulo cinza em volta de cada uma
      temaClaro: async (fn) => {
        const r = document.documentElement, antes = r.dataset.tema;
        r.dataset.tema = "claro";
        r.dataset.captura = "";
        await new Promise((ok) => setTimeout(ok, 30));
        try { return await fn(); } finally {
          delete r.dataset.captura;
          if (antes === undefined) delete r.dataset.tema; else r.dataset.tema = antes;
        }
      },
      // a aba vai para o endereço sem trocar de tela (recarregar volta nela); o menu acende o atalho dela (a etapa 9)
      aoTrocarAba: (aba) => {
        history.replaceState(null, "", "#/os" + (aba && aba !== "geral" ? "?aba=" + aba : ""));
        if (ctx && ctx.marcarMenu) ctx.marcarMenu();
      } });
  }

  function abrir() {
    const minha = ++vez;
    const vale = () => vivo && minha === vez;
    return comecar(vale).catch((e) => { console.error(e); if (vale()) porta("Não deu para abrir o painel", String((e && e.message) || e), tentarDeNovo()); });
  }

  async function comecar(vale) {
    novoMolde();
    if (!nuvem.ligada() || !nuvem.autenticado()) {
      return porta("Entre primeiro", "O painel de OS usa o mesmo acesso das movimentações e preventivas.",
        el("a", { class: "botao", href: "#/entrar", text: "Entrar" }));
    }
    const email = nuvem.emailAtual();
    const guardado = await dados.lerMeta(GUARDA, null);
    const meu = guardado && guardado.email === email && guardado.D ? guardado : null;
    // ver e atualizar são duas marcas (sql/06): quem só vê não tem o "Atualizar com o Protheus"
    const [pode, atualiza] = await Promise.all([nuvem.veOs(), nuvem.atualizaOs()]);
    if (!vale()) return;
    if (!nuvem.autenticado()) return porta("Entre de novo", nuvem.motivoDaSaida() || "Sua sessão terminou.", el("a", { class: "botao", href: "#/entrar", text: "Entrar" }));
    if (pode === false) {
      // o banco disse que não: o que houver guardado neste aparelho também sai
      if (guardado) await dados.gravarMeta(GUARDA, null);
      if (!vale()) return;
      return porta("Este painel não está liberado para o seu acesso",
        "O painel de OS do Protheus é só de quem o PCM liberou. Se você precisa dele, peça ao Mateus.");
    }
    const botaoAtualizar = $("#os-atualizar");
    botaoAtualizar.hidden = !(pode && atualiza);
    podeAtualizar = !!(pode && atualiza);
    podeVer = pode;
    if (pode && atualiza) botaoAtualizar.addEventListener("click", () => abrirImportar({ atual: () => atualD, metaAtual: () => atualMeta, versaoAberta,
      quem: pessoas.nome() || "—", aoGravar: gravouNovo, raiz: sombra }));
    try { await carregarD3(); } catch (e) { if (vale()) porta("Não deu para abrir o painel", e.message, tentarDeNovo()); return; }
    if (!vale()) return;
    if (pode === null) {
      if (meu) return mostrar(meu.D, `Sem conexão com o banco: este é o painel guardado neste aparelho (Protheus de ${br(meu.D.base)}).`, meu.meta);
      return porta("Sem conexão", "Não deu para falar com o banco agora, e este aparelho ainda não tem o painel guardado. Tente de novo quando tiver sinal.", tentarDeNovo());
    }
    let atual = null, versao = "";
    try {
      const lista = await arquivosDoPainel();
      if (lista.has("atual.json.gz")) {
        versao = lista.get("atual.json.gz").versao;
        versaoAberta = versao;
        if (meu && meu.versao === versao) { if (vale()) mostrar(meu.D, "", meu.meta); return; }
        atual = await baixarJSON("atual.json.gz");
      }
    } catch (e) {
      if (!vale()) return;
      if (meu) return mostrar(meu.D, `Não deu para baixar o painel novo (${e.message}); este é o guardado neste aparelho.`, meu.meta);
      return porta("Não deu para abrir o painel", e.message, tentarDeNovo());
    }
    if (!vale()) return;
    if (!atual || !atual.D) {
      if (!atualiza) return porta("O painel ainda não tem dados", "Quem atualiza o painel com o Protheus ainda não carregou os dados. Volte mais tarde.");
      return porta("O painel ainda não tem dados",
        "Para começar: clique em Atualizar com o Protheus e solte a base histórica (o arquivo historico-os.json.gz, uma vez só) junto com a STJ e a STL de hoje.",
        el("button", { type: "button", class: "botao prim", text: "Atualizar com o Protheus", on: { click: () => botaoAtualizar.click() } }));
    }
    await dados.gravarMeta(GUARDA, { email, versao, D: atual.D, meta: atual.meta || null });
    if (vale()) mostrar(atual.D, "", atual.meta || null);
  }

  /** Publicou uma versão (ou voltou para uma): abre de novo, já com ela, e diz qual. A volta não traz o pacote:
   *  o painel baixa o publicado. */
  async function gravouNovo(pacote, resultado) {
    if (pacote) await dados.gravarMeta(GUARDA, { email: nuvem.emailAtual(), versao: "", D: pacote.D, meta: pacote.meta || null });
    else await dados.gravarMeta(GUARDA, null);
    if (resultado && resultado.avisos && resultado.avisos.length) avisoDepois = resultado.avisos.join(" ");
    if (vivo) abrir();
  }

  // a tela volta logo para o site; o painel abre sozinho quando chegar (e não abre se a tela já fechou)
  await estilo(sombra);
  if (vivo) abrir();
  return {
    // (30/12/2026, a etapa 9) os atalhos do menu (a Carteira, a Programação) trocam a aba sem baixar o painel de novo;
    // com o painel ainda abrindo, o site remonta a tela, como antes
    mudarEndereco(p) {
      if (!painel || !painel.irPara) return false;
      painel.irPara(p.get("aba") || "geral");
      return true;
    },
    desmontar() {
      vivo = false;
      parar();
      vigia.disconnect();
      const dlg = $("#os-importar");
      if (dlg && dlg.open) dlg.close();
    },
  };
}
