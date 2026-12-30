// A casca: carrega a fita, descobre quem entrou, escolhe o módulo.

import * as ev from "./eventos.js";
import * as dados from "./dados.js";
import * as nuvem from "./nuvem.js";
import * as pessoas from "./pessoas.js";
import * as M from "./modelo.js";
import * as bk from "./backup.js";
import { OFICINA, telaInicial } from "./foco.js";
import { el, $, limpar, avisar, erro, caixa, senhaComOlho } from "./ui.js";
import { icone } from "./icones.js";

// O site avalia a operação: movimentações de frota e preventivas, com os
// atrasos de entrega (ver `js/foco.js`). As telas marcadas `oficina` — na
// ordem das abas da planilha, Hoje, Programação, Semana, Resultados — só
// aparecem com `?oficina=1` no endereço. A carteira deixou de ser tela: na
// planilha ela é uma situação, e aqui é um recorte da Programação.
const TELAS = [
  // O painel de OS do Protheus (09/11/2026): uma tela do site, no menu só de quem o banco libera (a marca
  // os_makro em pessoas, sql/04_painel_os.sql). Quem abrir o endereço sem a marca vê o aviso da própria tela.
  // (19/11/2026) a consulta vê só esta tela. (30/12/2026, a etapa 9) No alto do menu, com os atalhos da Carteira e da
  // Programação (`ATALHOS_OS`), e na barra do celular — menos na da operação, que tem quatro telas do dia dela, e na da
  // oficina (`?oficina=1`), que fica como era.
  { id: "os", icone: "barras", nome: "OS Makro", grupo: "Ordens de serviço", papeis: ["pcm", "operacao", "consulta"], soComAcesso: true,
    celular: papel => papel !== "operacao" && !OFICINA,
    carregar: () => import("./tela/os.js") },
  // (30/12/2026) na barra do celular também: com a OS Makro, a operação tinha seis telas e o Para você ia para o Mais
  { id: "operacao", icone: "pessoa", nome: "Para você", grupo: "Operação", papeis: ["operacao"], celular: true,
    carregar: () => import("./tela/operacao.js"),
    contar: () => contagemOperacao() },
  { id: "avaliacao", icone: "medidor", nome: "Avaliação", grupo: "Operação", papeis: ["pcm", "operacao"], celular: !OFICINA,
    carregar: () => import("./tela/avaliacao.js"),
    // O número no menu: as pendências, o mesmo da área Pendências — o que está
    // atrasando agora e o atraso sem o porquê, cada um uma vez (12/11/2026).
    contar: () => contarPendencias() },
  { id: "painel", icone: "painel", nome: "Painel", grupo: "Oficina", papeis: ["pcm"], oficina: true,
    carregar: () => import("./tela/painel.js"),
    // O número no menu: quantas decisões urgentes há.
    contar: () => contarUrgentes() },
  { id: "hoje", icone: "sol", nome: "Hoje", grupo: "Oficina", papeis: ["pcm"], celular: true, oficina: true,
    carregar: () => import("./tela/hoje.js") },
  { id: "programacao", icone: "lista", nome: "Programação", grupo: "Oficina", papeis: ["pcm"], celular: true, oficina: true,
    carregar: () => import("./tela/programacao.js"),
    // O número no menu é o que pede ação: quantas venceram.
    contar: () => ev.lista().filter(a => M.situacaoDe(a) === "VENCIDA").length },
  { id: "semana", icone: "calendario", nome: "Semana", grupo: "Oficina", papeis: ["pcm"], oficina: true,
    carregar: () => import("./tela/semana.js") },
  { id: "resultados", icone: "barras", nome: "Resultados", grupo: "Oficina", papeis: ["pcm"], oficina: true,
    carregar: () => import("./tela/resultados.js") },
  { id: "preventivas", icone: "escudo", nome: "Preventivas", grupo: "Frota", papeis: ["pcm", "operacao"], celular: true,
    carregar: () => import("./tela/preventivas.js"),
    // as inspeções do mês moram na mesma aba (07/12/2026): o número conta as duas
    contar: () => [...ev.lista("preventiva"), ...ev.lista("inspecao")].filter(M.preventivaAberta).length },
  { id: "movimentacoes", icone: "trocar", nome: "Movimentação", grupo: "Frota", papeis: ["pcm", "operacao"], celular: true,
    carregar: () => import("./tela/movimentacoes.js"),
    // Para o PCM, o que pede ação é a fila de aprovação; para a operação, o que
    // está em aberto.
    contar: () => pessoas.pode("aprovar")
      ? ev.lista("movimentacao").filter(M.movimentacaoParaAprovar).length
      : ev.lista("movimentacao").filter(M.movimentacaoAberta).length },
  { id: "frota", icone: "caminhao", nome: "Frota", grupo: "Frota", papeis: ["pcm", "operacao"], oficina: true,
    carregar: () => import("./tela/frota.js") },
  // As inspeções (15/12/2026, pedido do Mateus; sql/09_inspecoes.sql): o inspetor preenche o checklist no tablet e o
  // PCM trata as irregularidades. No menu só de quem o banco libera (ve_inspecoes(): o PCM e o inspetor).
  { id: "inspecoes", icone: "prancheta", nome: "Inspeções", grupo: "Frota", papeis: ["pcm", "inspetor"], celular: true, soComInspecoes: true,
    carregar: () => import("./tela/inspecoes.js") },
  { id: "historico", icone: "historico", nome: "Registro", grupo: "Gestão", papeis: ["pcm", "operacao"],
    carregar: () => import("./tela/historico.js") },
  { id: "importar", icone: "enviar", nome: "Importar", grupo: "Gestão", papeis: ["pcm"],
    carregar: () => import("./tela/importar.js") },
  { id: "diagnostico", icone: "pulso", nome: "Diagnóstico", grupo: "Gestão", papeis: ["pcm"],
    carregar: () => import("./tela/diagnostico.js") },
  { id: "entrar", icone: "", nome: "Entrar", grupo: "", papeis: [], oculta: true,
    carregar: () => import("./tela/entrar.js") },
];

// As duas telas que valem SEM ninguém dentro. O diagnóstico está aqui porque é
// exatamente quando não se consegue entrar que ele precisa abrir — trancá-lo
// atrás do login seria guardar a chave dentro de casa.
const PORTAS = new Set(["entrar", "diagnostico"]);

// As decisões urgentes do painel, para o número no menu. O módulo é pequeno e
// puro; carregado uma vez, o número sai na hora em toda repintura do menu.
let decisoesMod = null;
import("./decisoes.js").then(m => { decisoesMod = m; }).catch(() => {});
function contarUrgentes() {
  if (!decisoesMod) return 0;
  const ref = M.hoje();
  return decisoesMod.todas({ ats: ev.lista(), movs: ev.lista("movimentacao"),
    prevs: decisoesMod.planoVigente(ev.lista("preventiva"), ref).prevs, ref,
    podeAprovar: pessoas.pode("aprovar") }).filter(d => d.nivel === 1).length;
}

// As pendências da Avaliação, para o número no menu: o mesmo da área Pendências.
let avaliacaoMod = null;
import("./avaliacao.js").then(m => { avaliacaoMod = m; }).catch(() => {});
function contarPendencias() {
  if (!avaliacaoMod) return 0;
  const movs = ev.lista("movimentacao"), prevs = ev.lista("preventiva"), ref = M.hoje();
  return avaliacaoMod.pendencias(avaliacaoMod.atrasandoAgora({ movs, prevs, ref }),
    avaliacaoMod.semJustificativa(movs, prevs, ev.log, ref)).length;
}

function contagemOperacao() {
  return ev.lista("movimentacao").filter(M.movimentacaoAberta).length +
    [...ev.lista("preventiva"), ...ev.lista("inspecao")].filter(p => M.preventivaAberta(p) &&
      M.esperandoQuem(p) === "Operação").length;
}

const ctx = {
  ir(id, params = "") { location.hash = "#/" + id + (params ? "?" + params : ""); },
  atualizar() { pintar(); },
  /** A primeira tela de quem acabou de entrar (30/12/2026, a etapa 9): pergunta antes ao banco se a pessoa vê o painel
   *  de OS — num aparelho novo a resposta guardada ainda não existe —, porque é nele que o PCM com a marca começa. */
  async inicio() {
    await conferirAcessoOs().catch(() => {});
    location.hash = "#/" + inicial();
  },
  /** A tela trocou de aba sem trocar o endereço pelo navegador (o painel de OS usa o replaceState): o menu acende o
   *  atalho da aba nova. */
  marcarMenu() { pintarMenu(alvo().id); },
  /** Volta para `id` (e `params`): se foi de lá que a pessoa veio, é o voltar
   *  do navegador — sem empilhar um passo a mais; senão, vai para lá. */
  voltarPara(id, params = "") {
    const destino = "#/" + id + (params ? "?" + params : "");
    if (caminho.length && caminho[caminho.length - 1] === destino) history.back();
    else location.hash = destino;
  },
};

// ── voltar ──────────────────────────────────────────────────────────────────
// As telas por onde a pessoa passou nesta aba. O "‹ Voltar" do alto usa o
// voltar do próprio navegador, então ele, o Alt+← e o gesto de voltar do
// celular dão sempre no mesmo lugar; o caminho guardado aqui serve para o botão
// saber se há para onde voltar e dizer o nome da tela.
const caminho = [];
let enderecoAtual = location.hash;
const idDoEndereco = h => (h || "").replace(/^#\/?/, "").split("?")[0];

function anotarCaminho() {
  const novo = location.hash;
  if (novo === enderecoAtual) return;
  if (caminho.length && caminho[caminho.length - 1] === novo) caminho.pop();     // voltou
  else if (idDoEndereco(enderecoAtual) && !PORTAS.has(idDoEndereco(enderecoAtual))) caminho.push(enderecoAtual);
  enderecoAtual = novo;
}

/** O nome da tela para onde o voltar leva; vazio se for a mesma tela. */
function rotuloVoltar() {
  const anterior = idDoEndereco(caminho[caminho.length - 1]);
  if (!anterior || anterior === idDoEndereco(location.hash)) return "";
  const t = TELAS.find(x => x.id === anterior);
  return t ? t.nome : "";
}

function pintarVoltar() {
  const b = $("#bvoltar");
  if (!b) return;
  b.hidden = !caminho.length || !pessoas.quem();
  const nome = rotuloVoltar();
  b.textContent = "‹ " + (nome || "Voltar");
  b.title = nome ? `Voltar para ${nome}` : "Voltar";
}

let atual = null;
let idAtual = null;                  // a tela de `atual` (a etapa 9: trocar de aba sem remontar)
let pararDeOuvirNuvem = null;

const disponivel = t => OFICINA || !t.oficina;
const telasDoPapel = () =>
  TELAS.filter(t => !t.oculta && disponivel(t) && t.papeis.includes(pessoas.papel()));
// As do menu: as do papel, menos a OS Makro e as Inspeções para quem o banco não liberou.
const telasDoMenu = () => telasDoPapel().filter(t => (!t.soComAcesso || acessoOs) && (!t.soComInspecoes || acessoInsp));

const inicial = () => telaInicial(pessoas.papel(), acessoOs);

// (30/12/2026, a etapa 9) As abas do painel de OS de todo dia, logo embaixo da OS Makro no menu do computador e do
// tablet: a um clique de qualquer tela. O nome diz "de OS": a Programação da oficina (`?oficina=1`) é outra tela.
const ATALHOS_OS = [{ aba: "carteira", nome: "Carteira de OS" }, { aba: "programacao", nome: "Programação de OS" }];
/** A aba do painel de OS no endereço; as visões da Carteira (as não liberadas, as preventivas) contam como ela. */
const abaOsDoEndereco = () => {
  const a = new URLSearchParams((location.hash.split("?")[1]) || "").get("aba") || "";
  return a === "pendentes" || a === "preventivas" ? "carteira" : a;
};
const naBarraDoCelular = t => typeof t.celular === "function" ? t.celular(pessoas.papel()) : !!t.celular;

// Endereços antigos continuam chegando — favorito, link no WhatsApp. A carteira
// virou um recorte da Programação, e os Números viraram Resultados.
const APELIDOS = { carteira: ["programacao", "m=carteira"], indicadores: ["resultados", ""] };

function alvo() {
  const h = (location.hash || "").replace(/^#\/?/, "");
  let [id, q] = h.split("?");
  if (APELIDOS[id]) [id, q] = APELIDOS[id];
  const params = new URLSearchParams(q || "");
  // Entrou, mas o e-mail não está na tabela `pessoas`: sem papel não há tela
  // nenhuma que faça sentido, e um menu vazio não explica nada. Volta para a
  // porta, que agora sabe dizer o que houve.
  if (!pessoas.quem() || !pessoas.papel()) {
    return { id: PORTAS.has(id) ? id : "entrar", params };
  }
  const ok = TELAS.find(t => t.id === id && (t.oculta || (disponivel(t) && t.papeis.includes(pessoas.papel()))));
  return ok ? { id, params } : { id: inicial(), params, trocou: true };
}

// No celular a barra de baixo cabe cinco botões. Com mais telas que isso, ficam
// nela as do dia (marcadas com `celular`) e o resto abre em "Mais". Antes a
// barra rolava na horizontal, e a Movimentação ficava escondida à direita.
const TELA_PEQUENA = matchMedia("(max-width: 860px)");

// A OS Makro só entra no menu de quem o banco libera. A última resposta fica no
// aparelho (`acesso_os`), para o item não sumir ao abrir sem rede; sair apaga.
let acessoOs = false;
async function conferirAcessoOs() {
  const v = nuvem.autenticado() ? await nuvem.veOs() : false;
  if (v === null) return;              // sem rede: fica como estava
  dados.gravarMeta("acesso_os", v).catch(() => {});
  if (v !== acessoOs) { acessoOs = v; pintarMenu(alvo().id); }
}

// As Inspeções, do mesmo jeito (sql/09_inspecoes.sql): sem o 09 no banco, o item não aparece.
let acessoInsp = false;
async function conferirAcessoInsp() {
  const v = nuvem.autenticado() ? await nuvem.veInspecoes() : false;
  if (v === null) return;
  dados.gravarMeta("acesso_insp", v).catch(() => {});
  if (v !== acessoInsp) { acessoInsp = v; pintarMenu(alvo().id); }
}

/** A barra lateral recolhida (24/11/2026): só os ícones, e a tela ganha a largura. */
const menuRecolhido = () => document.documentElement.dataset.menu === "recolhido";
function pintarRecolher(recolhido) {
  if (recolhido) document.documentElement.dataset.menu = "recolhido";
  else delete document.documentElement.dataset.menu;
  const b = $("#brecolher");
  if (!b) return;
  const t = recolhido ? "Abrir o menu" : "Recolher o menu";
  b.title = t;
  b.setAttribute("aria-label", t);
  b.setAttribute("aria-expanded", String(!recolhido));
}

function pintarMenu(id) {
  const nav = $("#menu nav");
  limpar(nav);
  if (!pessoas.quem()) return;
  const todas = telasDoMenu();
  // Cinco lugares: com mais telas que isso, as do dia (`celular`) até quatro, e o Mais no quinto (16/12/2026: com
  // as Inspeções, a oficina tinha cinco do dia, e a barra passava da tela)
  const naBarra = TELA_PEQUENA.matches && todas.length > 5 ? todas.filter(naBarraDoCelular).slice(0, 4) : todas;
  const resto = todas.filter(t => !naBarra.includes(t));
  // no painel de OS, a aba aberta acende o atalho dela (e não a OS Makro)
  const abaOs = id === "os" ? abaOsDoEndereco() : "";
  const atalhoAceso = ATALHOS_OS.some(a => a.aba === abaOs);
  let grupoAtual = null;
  for (const t of naBarra) {
    if (t.grupo !== grupoAtual) {
      grupoAtual = t.grupo;
      nav.append(el("div", { class: "grupo" }, t.grupo));
    }
    let n = null;
    try { n = t.contar ? t.contar() : null; } catch (e) { n = null; }
    const aceso = t.id === id && !(t.id === "os" && atalhoAceso);
    nav.append(el("a", { href: "#/" + t.id, class: aceso ? "ativo" : "", title: menuRecolhido() ? t.nome : null,
      "aria-current": aceso ? "page" : null },
      el("b", {}, icone(t.icone)), el("span", {}, t.nome),
      n ? el("span", { class: "cont" }, String(n)) : null));
    // os atalhos só no menu do lado (no celular, a barra de baixo tem cinco lugares; com o menu recolhido, só os ícones)
    if (t.id === "os" && !TELA_PEQUENA.matches && !menuRecolhido()) {
      for (const a of ATALHOS_OS) {
        const ativo = abaOs === a.aba;
        nav.append(el("a", { href: `#/os?aba=${a.aba}`, class: "sub" + (ativo ? " ativo" : ""), "aria-current": ativo ? "page" : null },
          el("span", {}, a.nome)));
      }
    }
  }
  if (resto.length) {
    nav.append(el("a", { href: "#", class: resto.some(t => t.id === id) ? "ativo" : "",
      onclick: e => { e.preventDefault(); maisTelas(resto); } },
      el("b", {}, icone("mais")), el("span", {}, "Mais")));
  }
}

/** As telas que não cabem na barra de baixo do celular, numa lista. */
async function maisTelas(telas) {
  const escolhida = await caixa({
    titulo: "Mais telas",
    corpo: ({ fechar }) => el("div", { class: "menu-acoes" },
      telas.map(t => el("button", { type: "button", class: "opcao-acao",
        onclick: () => fechar(t.id) },
        el("b", { class: "com-ic" }, icone(t.icone), t.nome)))),
    acoes: [{ rotulo: "Fechar", valor: "" }],
  });
  if (escolhida) location.hash = "#/" + escolhida;
}

// Girar o celular ou abrir numa janela estreita refaz a barra.
TELA_PEQUENA.addEventListener("change", () => pintarMenu(alvo().id));

/** O nome abre isto: trocar de usuário, trocar a própria senha, ou sair. No
 *  celular o menu lateral some, e com ele o nome — por isso o nome também mora
 *  no alto da tela, e é o mesmo menu. */
async function menuPessoa(p) {
  const fila = (await ev.autoresNaFila()).find(f => f.autor === p.nome);
  const botao = (rotulo, valor, explica, classe = "") => el("button", {
    class: "opcao-pessoa " + classe, type: "button", dataset: { v: valor } },
    el("b", {}, rotulo), explica ? el("small", {}, explica) : null);
  const r = await caixa({
    titulo: p.nome,
    corpo: ({ fechar }) => {
      const opcoes = [
        botao("Trocar de usuário", "trocar", "sai só deste aparelho e entra com outro e-mail"),
        !p.local && nuvem.autenticado() ? botao("Trocar minha senha", "senha", "") : null,
        botao("Sair", "sair", "sai só deste aparelho", "perigo"),
      ].filter(Boolean);
      opcoes.forEach(b => b.addEventListener("click", () => fechar(b.dataset.v)));
      return el("div", {},
        el("p", { style: "font-size:13px;color:var(--fraco);margin-top:0" },
          p.local ? "Trabalhando só neste aparelho."
            : `${(pessoas.PAPEIS[p.papel] || {}).rotulo || "sem papel"}` +
              (p.email ? ` · ${p.email}` : "")),
        fila ? el("p", { class: "morno-texto" },
          `Você tem ${fila.quantos} lançamento${fila.quantos === 1 ? "" : "s"} ainda não ` +
          "enviado" + (fila.quantos === 1 ? "" : "s") + ". Fica" + (fila.quantos === 1 ? "" : "m") +
          " guardado" + (fila.quantos === 1 ? "" : "s") + " aqui e " +
          (fila.quantos === 1 ? "é enviado" : "são enviados") + " quando você entrar de novo.") : null,
        el("div", { class: "opcoes-pessoa" }, opcoes));
    },
    acoes: [{ rotulo: "Fechar", valor: false }],
  });
  if (r === "sair" || r === "trocar") {
    await pessoas.sair();
    location.hash = r === "trocar" ? "#/entrar?trocar=1" : "#/entrar";
    pintar();
  } else if (r === "senha") {
    trocarSenha();
  }
}

async function trocarSenha() {
  const nova = el("input", { type: "password", autocomplete: "new-password",
    placeholder: "pelo menos 6 caracteres" });
  const repete = el("input", { type: "password", autocomplete: "new-password" });
  const r = await caixa({
    titulo: "Trocar minha senha",
    corpo: el("div", {},
      el("p", { style: "font-size:13px;color:var(--fraco)" },
        "A senha é só sua: ninguém mais a vê, nem o PCM, nem o banco."),
      el("label", { class: "campo" }, el("span", {}, "Senha nova"), senhaComOlho(nova)),
      el("label", { class: "campo" }, el("span", {}, "Repita"), senhaComOlho(repete))),
    acoes: [{ rotulo: "Cancelar", valor: false },
      { rotulo: "Trocar", classe: "primario", valor: true }],
  });
  if (r !== true) return;
  if (nova.value !== repete.value) return erro("As duas senhas não são iguais.");
  try {
    await nuvem.trocarSenha(nova.value);
    avisar("Senha trocada. Na próxima vez, entre com a nova.");
  } catch (e) { erro(e.message); }
}

function pintarPessoa() {
  const q = $("#quem");
  limpar(q);
  const qt = $("#quem-topo");
  if (qt) limpar(qt);
  const p = pessoas.quem();
  if (!p) return;
  const iniciaisTopo = p.nome.split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase();
  // No alto, para o celular: as iniciais e o primeiro nome. Toque abre o menu.
  if (qt) {
    qt.append(el("button", { class: "discreto chip-topo", title: `${p.nome} — trocar de usuário, senha ou sair`,
      onclick: () => menuPessoa(p) },
      el("span", { class: "av" }, iniciaisTopo),
      el("span", { class: "nome" }, p.nome.split(" ")[0])));
  }
  const iniciais = p.nome.split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase();
  q.append(el("button", {
    class: "discreto chip-pessoa", title: "Trocar a senha ou sair",
    onclick: () => menuPessoa(p),
  },
    el("span", { class: "av" }, iniciais),
    el("span", { class: "quem" },
      el("b", {}, p.nome),
      // No modo local o que mais importa saber não é o papel — é que o que se
      // lança ainda não saiu daqui.
      el("small", { title: (pessoas.PAPEIS[p.papel] || {}).rotulo || "" },
        p.local ? "só neste aparelho"
          : ((pessoas.PAPEIS[p.papel] || {}).rotulo || "sem papel")))));
}

// Carregar uma tela tem um `await` no meio (o módulo chega por rede), e duas
// pinturas podiam se cruzar aí: a de começar e a do `hashchange` que ela mesma
// provoca. As duas limpavam e as duas desenhavam — e a tela aparecia DUAS
// VEZES, uma embaixo da outra. Um contador resolve: só a pintura mais nova
// chega ao fim.
let geracaoTela = 0;

/** O endereço mudou (30/12/2026, a etapa 9). Se continua na mesma tela e ela sabe mudar por dentro (`mudarEndereco`:
 *  o painel de OS troca de aba), não remonta — os atalhos do menu levam à Carteira e à Programação sem baixar o painel
 *  de novo. Senão, a tela inteira, como sempre. */
function aoMudarEndereco() {
  const { id, params, trocou } = alvo();
  if (!trocou && !siteNovo && atual && idAtual === id && typeof atual.mudarEndereco === "function") {
    let feito = false;
    try { feito = atual.mudarEndereco(params) === true; } catch (e) { feito = false; }
    if (feito) { pintarMenu(id); pintarVoltar(); return; }
  }
  pintar();
}

async function pintar() {
  const minha = ++geracaoTela;
  // A versão nova do site entrou com esta página aberta: a troca de tela
  // recarrega a página inteira, para a tela nova não usar módulo velho.
  if (siteNovo && !recarregouHaPouco()) { marcarRecarga(); location.reload(); return; }
  conferirVersao();
  const { id, params, trocou } = alvo();
  const tela = TELAS.find(t => t.id === id);
  // Endereço de uma tela que não está no menu (o Hoje de um favorito antigo,
  // a oficina escondida): abre a primeira tela, e o endereço passa a dizer qual.
  if (trocou) { history.replaceState(null, "", "#/" + id); enderecoAtual = location.hash; }
  // Saiu da tela que a decisão do Painel abriu: o que se lançar daqui em
  // diante já não é por causa dela.
  ev.decisaoEmCurso(id);
  pintarMenu(id);
  pintarPessoa();
  pintarVoltar();
  const bBusca = $("#bbuscar");
  // a busca procura na fita da oficina: a consulta (só o painel de OS) e o inspetor (só as inspeções) não leem a fita
  if (bBusca) bBusca.hidden = !pessoas.quem() || !pessoas.papel() || ["consulta", "inspetor"].includes(pessoas.papel()) || tela.oculta;
  $("#topo .titulo").textContent = tela.oculta ? "" : tela.nome;
  limpar($("#acoes-topo"));

  const raiz = $("#tela");
  if (atual && atual.desmontar) { try { atual.desmontar(); } catch (e) { /* segue */ } }
  atual = null;
  idAtual = null;
  limpar(raiz);
  try {
    const mod = await tela.carregar();
    if (minha !== geracaoTela) return;
    limpar(raiz);
    const montado = (await mod.montar(raiz, ctx, params)) || null;
    if (minha !== geracaoTela) {
      if (montado && montado.desmontar) { try { montado.desmontar(); } catch (e) { /* segue */ } }
      return;
    }
    atual = montado;
    idAtual = id;
    entrarTela(raiz, id);
  } catch (e) {
    console.error(e);
    if (minha !== geracaoTela) return;
    // Uma parte do site não baixou (a rede piscou, ou a aba ficou aberta
    // durante uma publicação nova). O navegador guarda essa falha até a página
    // recarregar — e como as telas trocam sem recarregar, a pessoa ficava presa
    // nela (o Pedro, em 23/10/2026). Recarrega uma vez sozinho; se voltar a
    // falhar, oferece tentar de novo ou consertar o site neste aparelho.
    // Uma tela nova com um módulo velho da memória (a página ficou aberta
    // durante a publicação) falha com "x is not a function": recarrega uma vez
    // também. Se falhar de novo, mostra o porquê.
    if ((falhaDeCarga(e) || versaoMisturada(e)) && !recarregouHaPouco()) { marcarRecarga(); location.reload(); return; }
    limpar(raiz).append(falhaDeCarga(e) ? telaDeFalha() : telaDeFalha(e.message));
  }
  await faixa();
  window.scrollTo(0, 0);
}

/** (30/12/2026, a etapa 13) A tela nova entra como a aba do painel: sobe 6 px e aparece, em 0,18 s (o `.tela-entra` do
 *  css/mkt.css, só com o aparelho pedindo movimento). A classe sai logo depois: com ela, o #tela teria um transform, e o
 *  que é fixo dentro dele ficaria preso nele. O painel de OS já tem a entrada dele. */
let tEntraTela = 0;
function entrarTela(raiz, id) {
  clearTimeout(tEntraTela);
  raiz.classList.remove("tela-entra");
  if (id === "os" || !matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
  void raiz.offsetWidth;
  raiz.classList.add("tela-entra");
  tEntraTela = setTimeout(() => raiz.classList.remove("tela-entra"), 260);
}

// ── quando uma parte do site não baixa ──────────────────────────────────────
const falhaDeCarga = e => /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch/i
  .test(String(e && e.message || e));
function recarregouHaPouco() {
  try { return Date.now() - Number(sessionStorage.getItem("mkt-recarga") || 0) < 60e3; } catch (x) { return true; }
}
function marcarRecarga() { try { sessionStorage.setItem("mkt-recarga", String(Date.now())); } catch (x) { /* segue */ } }

// ── quando o site é publicado com esta página aberta ────────────────────────
// (12/11/2026) As telas chegam na hora de abrir (`import`), mas o que a página
// carregou ao começar fica na memória até ela recarregar. Publicado o site com
// a página aberta, a tela nova chegava e usava o módulo velho da memória — a
// Avaliação parou com "A.periodoAnterior is not a function". Agora o navegador
// confere a versão do site nas trocas de tela (no máximo uma vez por minuto);
// se a nova entrou (o service worker trocou), a próxima troca recarrega a
// página inteira. E o que escapar disso cai no `versaoMisturada`, lá em cima.
let siteNovo = false;
if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
  // na primeira visita o service worker também "troca" (de nenhum para ele): essa não conta.
  // (09/12/2026) E a faixa do alto avisa na hora, com o botão de atualizar (montarFaixa)
  navigator.serviceWorker.addEventListener("controllerchange", () => { siteNovo = true; faixa(); });
}
let conferiuVersao = 0;
function conferirVersao() {
  if (!("serviceWorker" in navigator) || Date.now() - conferiuVersao < 60e3) return;
  conferiuVersao = Date.now();
  navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => { /* segue */ });
}
// (09/12/2026) Quem fica numa tela só — o painel de OS, trocando de aba lá dentro — não trocava de tela no menu e
// seguia com o código velho: a folha da carteira saiu antiga depois de publicada a nova. O site confere também a cada
// 5 minutos (com a aba à vista) e quando a aba volta a ficar à vista; achou, a faixa avisa. Recarregar sozinho, não:
// poderia apagar um formulário pela metade.
setInterval(() => { if (document.visibilityState === "visible") conferirVersao(); }, 5 * 60e3);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") conferirVersao(); });
const versaoMisturada = e => e instanceof TypeError || e instanceof SyntaxError ||
  /does not provide an export named|is not a function|is not defined/i.test(String(e && e.message || e));

/** Tira a cópia do site guardada neste aparelho (o service worker e o cache dos
 *  arquivos) e recarrega. Os lançamentos ficam: moram no IndexedDB, que isto
 *  não toca — inclusive os que ainda não subiram. */
async function consertarSite() {
  try {
    if ("serviceWorker" in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch (x) { console.warn("consertar", x); }
  location.reload();
}

function telaDeFalha(detalhe = "") {
  return el("div", { class: "mes-vazio falha-carga" },
    el("h2", {}, detalhe ? "Não consegui abrir esta tela" : "Esta tela não carregou"),
    detalhe ? el("p", {}, "Detalhe: " + detalhe) : null,
    el("p", {}, "Uma parte do site não chegou a este aparelho — a internet pode ter falhado, ou o aparelho guardou uma versão " +
      "antiga. Os lançamentos guardados aqui não se perdem com nenhum dos dois botões."),
    el("div", { class: "acoes-mes" },
      el("button", { class: "primario", onclick: () => location.reload() }, "Tentar de novo"),
      el("button", { onclick: consertarSite }, "Consertar o site neste aparelho")));
}

// ── a faixa de avisos ───────────────────────────────────────────────────────

// Duas passadas da faixa podiam se atropelar: `pintar()` chama uma, o
// `ev.ouvir` chama outra, e as duas limpavam e escreviam no mesmo lugar com um
// `await` no meio — o texto saía duplicado na tela. Agora quem monta não
// escreve: devolve o que deve aparecer, e só a passada mais nova chega à tela.
let geracaoFaixa = 0;

async function faixa() {
  const minha = ++geracaoFaixa;
  const r = await montarFaixa();
  if (minha !== geracaoFaixa) return;
  const f = $("#faixa");
  limpar(f);
  f.className = (r && r.classe) || "";
  if (r) f.append(...r.nos);
}

async function montarFaixa() {
  // (09/12/2026) a versão nova do site entrou com esta página aberta: antes de tudo, o aviso e o botão
  if (siteNovo) {
    return { classe: "nova", nos: [
      el("span", {}, "Saiu uma versão nova do site. Atualize para usar a versão nova — os lançamentos guardados neste aparelho não se perdem."),
      el("button", { class: "primario", onclick: () => { marcarRecarga(); location.reload(); } }, "Atualizar agora"),
    ] };
  }
  if (!pessoas.quem()) return null;

  if (dados.modo === "memória") {
    return { classe: "", nos: [el("span", {},
      "⚠ Este navegador não deixa guardar dados. " +
      "Enquanto esta aba estiver aberta funciona, mas nada fica salvo.")] };
  }

  const fila = await dados.pendentes();

  // Trabalhando sem sessão: isto não pode ficar discreto. Sem senha não há
  // escrita no banco, então o que está sendo lançado existe só aqui — e dizer
  // isso com o número na frente é o que faz alguém entrar e destravar a fila.
  if (pessoas.local()) {
    return { classe: "morna", nos: [
      el("span", {}, "Você está trabalhando só neste aparelho, como " +
        `${pessoas.nome()}. ` + (fila.length
          ? `${fila.length} lançamento${fila.length === 1 ? "" : "s"} espera${fila.length === 1 ? "" : "m"} ` +
            `a senha de ${pessoas.nome()} para a equipe ver.`
          : "Nada é enviado para a equipe até você entrar com senha.")),
      el("button", { class: "discreto", onclick: () => { location.hash = "#/entrar"; } },
        "Entrar com senha"),
    ] };
  }

  // Faz tempo que o banco não responde: o que os outros lançam não está
  // chegando. Isto tem de aparecer — olhar dado velho sem saber é pior que
  // não ter o dado.
  if (nuvem.ligada() && nuvem.autenticado() && !fila.length) {
    const c = nuvem.estadoConversa();
    const parado = Date.now() - Math.max(c.em, inicioDoApp) > 45000;
    if (parado) {
      const hora = c.em ? new Date(c.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
      return { classe: "morna", nos: [
        el("span", {}, (hora ? `Sem contato com o banco desde ${hora}` : "Ainda sem contato com o banco") +
          " — o que os outros lançarem aparece quando voltar." + (c.erro ? ` (${c.erro})` : "")),
        el("button", { class: "discreto", onclick: atualizarAgora }, "Atualizar agora"),
      ] };
    }
  }

  if (nuvem.ligada() && fila.length) {
    const autores = await ev.autoresNaFila();
    // De outra pessoa é outra história: não é falta de rede, é falta da senha
    // de quem assinou. A política do banco recusaria o lançamento, e por isso
    // ele fica parado — dizer de quem é o único jeito de resolver.
    const meus = autores.filter(a => a.autor === pessoas.nome())
      .reduce((s, a) => s + a.quantos, 0);
    const outros = autores.filter(a => a.autor !== pessoas.nome());
    const nos = [];
    if (meus) {
      nos.push(el("span", {}, `${meus} lançamento${meus === 1 ? "" : "s"} seu${meus === 1 ? "" : "s"} ` +
        "ainda não foi enviado — sem rede, ou o banco não respondeu. Fica guardado aqui e é enviado automaticamente."));
    }
    if (outros.length) {
      nos.push(el("span", {}, (meus ? " E " : "") +
        outros.map(a => `${a.quantos} de ${a.autor}`).join(", ") +
        (outros.length === 1 && outros[0].quantos === 1 ? " espera" : " esperam") +
        " a senha de quem assinou, neste aparelho."));
    }
    nos.push(el("button", { class: "discreto", onclick: async () => {
      const r = await ev.sincronizar();
      avisar(r.erro ? "Ainda não: " + r.erro : `Enviados ${r.subiram}, recebidos ${r.desceram}.`,
        r.erro ? "ruim" : "");
      faixa();
    } }, "Tentar agora"));
    return { classe: "morna", nos };
  }

  // Lançamentos que caíram nas cópias antigas deste aparelho — a planilha
  // importada aqui antes da sincronização (ver js/legado.js). A atividade de
  // verdade, a do banco, não recebeu: isto não pode passar calado.
  if (nuvem.ligada() && ev.legado.length) {
    const { pendentesDeCopias, abrirCopias } = await import("./tela/copias.js");
    const n = pendentesDeCopias().length;
    if (n) {
      return { classe: "morna", nos: [
        el("span", {}, `${n} lançamento${n === 1 ? "" : "s"} feito${n === 1 ? "" : "s"} neste aparelho ` +
          `${n === 1 ? "caiu" : "caíram"} em cópias antigas das atividades — a atividade de verdade não recebeu.`),
        el("button", { class: "discreto", onclick: async () => { await abrirCopias(); faixa(); } }, "Ver e corrigir"),
      ] };
    }
  }

  if (!nuvem.ligada() && ev.log.length && pessoas.papel() === "pcm") {
    const b = await bk.estado();
    const perigo = b.nunca ? b.desde > 30 : (b.desde > 50 || b.dias > 7);
    if (!perigo && !(b.nunca || b.desde > 0)) return null;
    return { classe: perigo ? "" : "morna", nos: [
      el("span", {}, b.nunca
        ? `Sem banco e sem cópia: ${b.desde} lançamentos só existem neste navegador.`
        : `Última cópia há ${b.dias === 0 ? "menos de um dia" : b.dias + (b.dias === 1 ? " dia" : " dias")}` +
          (b.desde ? `, com ${b.desde} lançamento${b.desde === 1 ? "" : "s"} depois dela.` : ".")),
      el("button", { class: "discreto", onclick: salvarBackup }, "Salvar agora"),
    ] };
  }
  return null;
}

const inicioDoApp = Date.now();

/** Sobe o que está na fila e busca as novidades já, sem esperar a próxima
 *  volta — o "não apareceu ainda?" se resolve aqui. */
async function atualizarAgora() {
  if (!nuvem.ligada() || !nuvem.autenticado()) {
    avisar("Sem sessão no banco: entre com a sua senha para atualizar.", "ruim");
    return;
  }
  const antes = ev.log.length;
  // o ícone gira enquanto busca: sem isso, o toque parecia não ter feito nada
  const b = $("#batualizar");
  if (b) { b.classList.add("girando"); b.disabled = true; }
  let r;
  try {
    r = await ev.sincronizar();
    await nuvem.consultarAgora();
  } finally { if (b) { b.classList.remove("girando"); b.disabled = false; } }
  const veio = ev.log.length - antes;
  const c = nuvem.estadoConversa();
  if (r.erro || c.erro) avisar("Não deu: " + (r.erro || c.erro), "ruim");
  else avisar(veio ? `Atualizado — ${veio} novidade${veio === 1 ? "" : "s"}.` : "Atualizado — nada novo.");
  faixa();
}

async function salvarBackup() {
  bk.baixar(await bk.exportar(), bk.nomeDoArquivo());
  await bk.marcarFeito();
  avisar("Cópia salva. Guarde o arquivo fora deste computador.");
  await faixa();
}

// ── nuvem ───────────────────────────────────────────────────────────────────

async function ligarNuvem() {
  if (pararDeOuvirNuvem) { pararDeOuvirNuvem(); pararDeOuvirNuvem = null; }
  if (!nuvem.ligada() || !nuvem.autenticado()) { acessoOs = false; acessoInsp = false; return; }
  conferirAcessoOs().catch(() => {});
  conferirAcessoInsp().catch(() => {});
  await ev.sincronizar();
  pararDeOuvirNuvem = nuvem.observar(async novos => {
    const n = await ev.receber(novos);
    if (n) { avisar(`${n} lançamento${n === 1 ? "" : "s"} de outra pessoa.`); pintarMenu(alvo().id); }
  });
}

// ── começo ──────────────────────────────────────────────────────────────────

async function comecar() {
  await dados.abrir();
  acessoOs = !!(await dados.lerMeta("acesso_os", false));
  acessoInsp = !!(await dados.lerMeta("acesso_insp", false));
  await nuvem.carregarConfig();
  await pessoas.carregar();
  await ev.carregar();
  // Desde 21/10/2026 o claro é o padrão. A chave é nova ("tema2") para todo
  // mundo começar no claro uma vez; depois, vale o que cada um escolher no ◐.
  document.documentElement.dataset.tema = await dados.lerMeta("tema2", "claro");

  const bAtualizar = $("#batualizar");
  // os dois botões do alto eram caracteres (⟳ e ◐), que cada aparelho desenha
  // de um jeito (no Windows, o ◐ saía como um triângulo); agora são ícones em linha
  if (bAtualizar) {
    bAtualizar.replaceChildren(icone("atualizar", 18));
    bAtualizar.setAttribute("aria-label", "Buscar agora o que os outros lançaram");
    bAtualizar.addEventListener("click", atualizarAgora);
  }
  $("#btema").replaceChildren(icone("tema", 18));
  // (24/11/2026) recolher a barra lateral, para a tela (o painel de OS, no tablet deitado) ganhar largura. A escolha
  // fica neste aparelho; no celular a barra é a de baixo e o botão não aparece.
  $("#menu .marca").append(el("button", { id: "brecolher", type: "button", class: "discreto",
    onclick: async () => {
      const recolhido = !menuRecolhido();
      pintarRecolher(recolhido);
      pintarMenu(alvo().id);
      dispatchEvent(new Event("resize"));        // os gráficos se refazem na largura nova
      await dados.gravarMeta("menu_recolhido", recolhido).catch(() => {});
    } }, icone("lateral", 18)));
  pintarRecolher(!!(await dados.lerMeta("menu_recolhido", false)));

  // As faixas que rolam para o lado (as abas da Avaliação, os passos e as
  // categorias no celular) escondem o que passa da borda, sem barra de rolagem.
  // Um esmaecido na ponta diz que tem mais, e some quando se chega ao fim.
  const FAIXAS = ".abas, .passos, .cat-faixa";
  const marcar = f => f.classList.toggle("tem-mais", f.scrollWidth - f.clientWidth - f.scrollLeft > 4);
  let marcando = false;
  const marcarFaixas = () => {
    if (marcando) return;
    marcando = true;
    requestAnimationFrame(() => {
      marcando = false;
      for (const f of document.querySelectorAll(FAIXAS)) {
        marcar(f);
        if (!f.dataset.ouveRolagem) { f.dataset.ouveRolagem = "1"; f.addEventListener("scroll", () => marcar(f), { passive: true }); }
      }
    });
  };
  new MutationObserver(marcarFaixas).observe($("#tela"), { childList: true, subtree: true });
  addEventListener("resize", marcarFaixas);
  $("#btema").setAttribute("aria-label", "Trocar entre claro e escuro");
  // A faixa de "sem contato" depende do relógio, não só de lançamento novo.
  setInterval(() => { if (pessoas.quem()) faixa(); }, 15000);

  $("#btema").addEventListener("click", async () => {
    const novo = document.documentElement.dataset.tema === "claro" ? "" : "claro";
    document.documentElement.dataset.tema = novo;
    await dados.gravarMeta("tema2", novo);
  });

  // "Buscar frota" (no lugar do "+ Registrar", 03/11/2026; ver
  // `tela/buscarfrota.js`): a frota digitada e tudo o que ela tem em aberto,
  // com o botão de cada coisa. No alto, em toda tela; Ctrl+K abre de qualquer lugar.
  const abrirBusca = () => import("./tela/buscarfrota.js").then(m => m.abrirBuscaFrota(ctx)).catch(e => erro(e.message));
  $("#acoes-topo").before(el("button", { id: "bbuscar", class: "buscar-topo", hidden: true,
    title: "Buscar frota — o que ela tem em aberto, e lançar dali (Ctrl+K)",
    onclick: abrirBusca },
    icone("buscar", 17), el("span", { class: "rot" }, "Buscar frota"), el("kbd", { class: "atalho", "aria-hidden": "true" }, "Ctrl K")));
  document.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || String(e.key).toLowerCase() !== "k") return;
    const b = $("#bbuscar");
    if (!b || b.hidden || document.querySelector(".fundo")) return;
    e.preventDefault();
    abrirBusca();
  });

  // O botão de voltar mora no alto, antes do título; o caminho é anotado ANTES
  // de a tela nova se pintar, para o botão já nascer com o nome certo.
  $("#topo").prepend(el("button", { id: "bvoltar", class: "discreto voltar", hidden: true,
    onclick: () => { if (caminho.length) history.back(); } }, "‹ Voltar"));
  window.addEventListener("hashchange", anotarCaminho);
  window.addEventListener("hashchange", aoMudarEndereco);
  // O botão direito: as ações do item onde o mouse está, ou o básico da tela.
  import("./tela/contexto.js").then(m => m.ligar(ctx, {
    podeVoltar: () => caminho.length > 0,
    rotuloVoltar,
    voltar: () => history.back(),
    atualizar: () => atualizarAgora(),
    telas: () => telasDoMenu(),
  })).catch(e => console.warn("menu do botão direito", e));
  ev.ouvir(() => { faixa(); pintarMenu(alvo().id); });
  nuvem.aoLigar(async () => {
    // O banco disse que a sessão deste aparelho acabou: quem estava dentro
    // volta para a porta, com o porquê, em vez de ficar numa tela que só
    // recebe recusa. O que foi lançado aqui fica na fila.
    if (nuvem.ligada() && !nuvem.autenticado() && nuvem.motivoDaSaida() &&
        pessoas.quem() && !pessoas.local()) {
      await pessoas.carregar();
      const naUrl = (location.hash || "").replace(/^#\/?/, "").split("?")[0];
      if (!pessoas.quem() && !PORTAS.has(naUrl)) location.hash = "#/entrar";
      pintar();
    }
    ligarNuvem();
  });

  // Sem ninguém dentro a URL tem de ser uma das portas — mas se já FOR uma, não
  // se troca: mandar quem abriu o link do diagnóstico para a tela de entrar é
  // exatamente o que ele não consegue fazer agora.
  if (!pessoas.quem()) {
    const porta = alvo().id;
    if (!location.hash.startsWith("#/" + porta)) location.hash = "#/" + porta;
  }

  await pintar();
  await ligarNuvem();
  registrarOffline();
}

function registrarOffline() {
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol === "file:") return;
  navigator.serviceWorker.register("sw.js").catch(() => { /* segue sem offline */ });
}

comecar().catch(e => {
  console.error(e);
  limpar($("#tela")).append(el("p", { class: "nada" }, "Não consegui começar: " + e.message));
});

globalThis.mkt = { ev, dados, bk, nuvem, pessoas, ctx, M,
  conferir: () => ev.conferir(), ligarNuvem };
