// Os incômodos de uso que não aparecem em teste de unidade.
//
//     node testes/interacao.mjs
//
// O que se prova aqui é o comportamento do mouse, que é onde moram os
// pequenos defeitos que fazem a pessoa desistir de usar: selecionar o número
// de uma OS fechando a caixa, ou abrindo uma ficha que ninguém pediu.
//
// Precisa do servidor de mentira (`testes/supabase_falso.mjs`) e do site
// servido (`python3 -m http.server 8123`).
import pw from "/opt/node-tools/node_modules/playwright/index.js";
import { readFile, writeFile } from "node:fs/promises";
import { servirCopia, entrarComo, entrarLocalComo, emailDoTeste } from "./sitefalso.mjs";
const { chromium } = pw;

const NUVEM = process.env.NUVEM_FALSA || "http://127.0.0.1:8124";
const site = servirCopia({ nuvem: NUVEM, porta: 8126, pasta: "/tmp/mkt-copia-interacao" });
// Desde 21/10/2026 as telas da oficina saíram do menu (`js/foco.js`). Os testes
// delas continuam valendo — o código está lá — e abrem o site com elas de volta.
const COM_OFICINA = site.endereco + "?oficina=1";

let falhou = 0;
const ok = (nome, cond, detalhe = "") => {
  console.log(`  ${cond ? "ok  " : "FALHA"} ${nome}${detalhe && !cond ? " — " + detalhe : ""}`);
  if (!cond) falhou++;
};

// o Chromium que vem com o Playwright; CHROME=/caminho/do/chrome aponta outro
const nav = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const p = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
// Erro dentro da página aparece aqui: um teste que falha sem dizer por quê
// custa uma tarde.
p.on("pageerror", e => console.log("  [erro na página]", e.message));
p.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) console.log("  [console]", m.text()); });
// A política de conteúdo (CSP) das páginas: o que ela barrar é falha — um
// script, um estilo, uma chamada ou um worker que o site precisa e não pode.
const recusasCSP = [];
const vigiarCSP = pg => pg.on("console", m => { if (/Content Security Policy/i.test(m.text())) recusasCSP.push(m.text().slice(0, 200)); });
// (26/11/2026) as abas do painel de OS numa linha só: a que não cabe na largura está no "Mais" — abre o menu antes
// (03/12/2026) o Avanço e os Indicadores estão na aba Desempenho; as Não liberadas e as OS preventivas, nas visões da Carteira
const VISAO_DE = { pendentes: true, preventivas: true };
const irAba = async (pg, id) => {
  const nav = id === "avanco" || id === "indicadores" ? "desempenho" : VISAO_DE[id] ? "carteira" : id;
  if (await pg.$eval("#aba-" + nav, b => !!b.closest(".aba-menu"))) { await pg.click("#aba-mais"); await pg.waitForTimeout(100); }
  await pg.click("#aba-" + nav);
  if (VISAO_DE[id] || nav === "carteira") { await pg.waitForTimeout(150); await pg.click(`.visoes button[data-visao="${VISAO_DE[id] ? id : "carteira"}"]`); }
};
// (30/12/2026, a etapa 10) a Frotas começa pela Carteira por frota; os gráficos e os números de antes, no "Mais análises"
const abrirMaisFrotas = async (pg) => {
  if ((await pg.getAttribute("#frotas .mais-bt", "aria-expanded")) !== "true") { await pg.click("#frotas .mais-bt"); await pg.waitForTimeout(400); }
};
vigiarCSP(p);
// (22/12/2026, a etapa 5) registrar uma movimentação abre o Mandar no grupo: o teste que só quer seguir fecha no "Agora não"
const MANDAR = '.caixa[aria-label="Mandar no grupo"]';
const semMandar = async pg => {
  await pg.waitForSelector(MANDAR, { timeout: 5000 });
  await pg.click(`${MANDAR} footer button:has-text("Agora não")`);
  await pg.waitForSelector(MANDAR, { state: "detached", timeout: 5000 });
};

await p.goto(COM_OFICINA, { waitUntil: "networkidle" });
await p.waitForTimeout(400);
await entrarComo(p, "Mateus");

// (15/12/2026) as Inspeções só entram no menu com o sql/09_inspecoes.sql no banco: publicar o site antes de rodar o 09
// não mostra uma tela quebrada. Vale nos dois jeitos do servidor de mentira (sem PG_LOCAL ele é um banco sem o 09).
{
  const ve = await p.evaluate(() => mkt.nuvem.veInspecoes());
  const noMenu = await p.evaluate(() => [...document.querySelectorAll("#menu nav a")].some(a => /Inspeções/.test(a.textContent)));
  ok(`as Inspeções no menu do PCM só com o 09 no banco (aqui o banco ${ve ? "tem" : "não tem"} o 09)`, noMenu === (ve === true), `menu ${noMenu}, banco ${ve}`);
}

// uma atividade para ter o que clicar e selecionar
// Cria a sua própria atividade, sempre. O servidor de mentira guarda os
// eventos entre uma execução e outra, e o último teste daqui conclui a
// atividade que usou — sem criar uma nova, a carteira estaria vazia na
// execução seguinte e o teste quebraria sem nada estar errado no site.
const ALVO = "F-TESTE-" + Date.now().toString(36);
await p.evaluate(async frota => {
  await mkt.ev.aplicar(mkt.ev.criar({
    frota, atividade: "Trocar lona de freio dianteira LD", os: "021188",
    tipo: "Corretiva",
  }));
  location.hash = "#/carteira";
}, ALVO);
await p.waitForTimeout(900);

// ── selecionar texto num cartão não abre a ficha ───────────────────────────
// Arrasta de dentro do texto até fora dele, que é como se copia um número.
await p.fill(".filtros .busca", ALVO);
await p.waitForTimeout(500);
// O endereço antigo da Carteira continua valendo: cai na Programação, no
// recorte "Carteira".
ok("o endereço antigo da Carteira abre a Programação no recorte da carteira",
  await p.evaluate(() => !!document.querySelector(".segmentos .seg-op.on[data-p=carteira]")));
const alvo = await p.$(".so-tabela .grade tr.lin td.c-ativ .t");

// Mede onde o TEXTO está, não onde a célula está: arrastar sobre o espaço
// vazio de uma célula larga não seleciona nada, e aí o teste mediria um
// clique comum em vez do arrasto que se quer provar.
const letras = await alvo.evaluate(n => {
  const t = [...n.childNodes].find(x => x.nodeType === 3 && x.textContent.trim());
  const r = document.createRange();
  r.selectNodeContents(t || n);
  const b = r.getBoundingClientRect();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
});
await p.mouse.move(letras.x + 2, letras.y + letras.h / 2);
await p.mouse.down();
await p.mouse.move(letras.x + Math.max(40, letras.w - 4), letras.y + letras.h / 2, { steps: 14 });
await p.mouse.up();
await p.waitForTimeout(500);
const selecionou = await p.evaluate(() => String(window.getSelection() || "").trim().length > 0);
ok("o arrasto realmente selecionou texto", selecionou);
ok("selecionar texto na lista NÃO abre a ficha",
  (await p.$$(".caixa")).length === 0);

// ── um clique de verdade continua abrindo ──────────────────────────────────
await p.evaluate(() => window.getSelection().removeAllRanges());
await alvo.click();
await p.waitForTimeout(600);
ok("mas um clique limpo abre", (await p.$$(".caixa")).length === 1);

// ── selecionar dentro da caixa e soltar fora NÃO fecha ─────────────────────
const d = await p.evaluate(() => {
  const n = document.querySelector(".caixa .corpo p, .caixa .corpo td, .caixa .corpo");
  const t = [...n.childNodes].find(x => x.nodeType === 3 && x.textContent.trim()) || n;
  const r = document.createRange();
  r.selectNodeContents(t);
  const b = r.getBoundingClientRect();
  return { x: b.x, y: b.y, h: b.height };
});
await p.mouse.move(d.x + 2, d.y + d.h / 2);
await p.mouse.down();
await p.mouse.move(60, d.y + d.h / 2, { steps: 18 });   // sai da caixa, cai no fundo
await p.mouse.up();
await p.waitForTimeout(500);
ok("selecionar texto dentro da caixa e soltar fora NÃO fecha",
  (await p.$$(".caixa")).length === 1);

// ── mas clicar no fundo de propósito fecha ─────────────────────────────────
await p.evaluate(() => window.getSelection().removeAllRanges());
await p.mouse.click(40, 400);
await p.waitForTimeout(500);
ok("clicar no fundo, sem arrastar, fecha", (await p.$$(".caixa")).length === 0);

// ── Enter num campo faz o que o botão azul faz ─────────────────────────────
// Com atividade própria: reaproveitar a de cima amarra uma verificação na
// outra, e aí um teste que falha não diz qual dos dois comportamentos quebrou.
const ALVO2 = "F-ENTER-" + Date.now().toString(36);
await p.evaluate(async frota => {
  await mkt.ev.aplicar(mkt.ev.criar({ frota, atividade: "Teste do Enter", tipo: "Corretiva" }));
  window.__alvo = mkt.ev.lista().find(x => x.frota === frota).id;
}, ALVO2);
await p.evaluate(async () => {
  const { concluir } = await import("/js/tela/comum.js");
  concluir(mkt.ev.porId(window.__alvo), mkt.ctx);
});
await p.waitForSelector(".caixa input[type=date]", { timeout: 5000 });
await p.fill(".caixa input[type=date]", "2026-10-09");
await p.press(".caixa input[type=date]", "Enter");
// Espera o resultado, não um tempo fixo: logo depois de entrar, com a fita
// inteira descendo do banco, gravar pode levar mais que um segundo.
await p.waitForFunction(() => mkt.ev.porId(window.__alvo).concluida_em, null, { timeout: 5000 })
  .catch(() => {});
const fechou = await p.evaluate(() => ({
  caixas: document.querySelectorAll(".caixa").length,
  em: mkt.ev.porId(window.__alvo).concluida_em,
}));
if (fechou.em !== "2026-10-09") {
  console.log("  [depuração]", JSON.stringify(await p.evaluate(async () => {
    const id = window.__alvo;
    return {
      memoria: mkt.ev.log.filter(e => e.alvo === id).map(e => `${e.tipo}@${e.ts}`),
      disco: (await mkt.dados.lerEventos()).filter(e => e.alvo === id).map(e => `${e.tipo}@${e.ts}:${e.enviado}`),
      refeito: (mkt.ev.reconstruir(mkt.ev.log).atividade.get(id) || {}).concluida_em,
      total: mkt.ev.log.length, pessoa: mkt.pessoas.nome(), papel: mkt.pessoas.papel(),
    };
  })));
}
ok("Enter num campo confirma, sem precisar mirar o botão",
  fechou.caixas === 0 && fechou.em === "2026-10-09", JSON.stringify(fechou));

// ── mudar a situação NÃO recarrega a tela ──────────────────────────────────
// O defeito que ele relatou: "toda vez que eu altero um status o site
// basicamente carrega novamente". Cada ação chamava uma remontagem da tela
// inteira — filtro, busca e rolagem voltavam ao zero. O que se prova: depois
// de dar baixa na própria linha, a tela é a MESMA (o mesmo elemento, não um
// novo), a busca continua digitada, a rolagem não pulou, e só a linha mudou.
const ALVO3 = "F-BAIXA-" + Date.now().toString(36);
await p.evaluate(async frota => {
  for (let i = 0; i < 25; i++) {
    await mkt.ev.aplicar(mkt.ev.criar({ frota, atividade: `Serviço ${String(i).padStart(2, "0")} da baixa`,
      tipo: "Corretiva" }), { silencioso: true });
  }
  mkt.ev.forcarAviso();
  // "Tudo": no recorte da carteira a linha feita SAI da lista (feita não é
  // carteira), e aqui se quer ver a mesma linha mudar de cor.
  location.hash = "#/programacao?m=tudo";
}, ALVO3);
await p.waitForTimeout(900);
await p.fill(".filtros .busca", ALVO3);
await p.waitForTimeout(600);
await p.evaluate(() => {
  document.querySelector("#tela .cabec").__marca = "a mesma tela";
  window.scrollTo(0, 260);
});
await p.waitForTimeout(200);
const antesDaBaixa = await p.evaluate(() => ({ y: Math.round(window.scrollY) }));
const linha = await p.$(".so-tabela .grade tr.lin:nth-of-type(8)");
const idLinha = await linha.getAttribute("data-id");
await linha.$eval("button.baixa", b => b.click());
await p.waitForSelector(".caixa input[type=date]", { timeout: 5000 });
await p.fill(".caixa input[type=date]", "2026-10-09");
await p.press(".caixa input[type=date]", "Enter");
await p.waitForTimeout(1500);
const aposBaixa = await p.evaluate(id => ({
  mesma: (document.querySelector("#tela .cabec") || {}).__marca === "a mesma tela",
  busca: document.querySelector(".filtros .busca").value,
  y: Math.round(window.scrollY),
  feita: !!document.querySelector(`.so-tabela tr.lin.feita[data-id="${id}"]`),
  texto: (document.querySelector(`.so-tabela tr.lin[data-id="${id}"] .c-feito`) || {}).textContent || "",
}), idLinha);
ok("dar baixa não remonta a tela — é o mesmo elemento de antes", aposBaixa.mesma,
  JSON.stringify(aposBaixa));
ok("a busca digitada continua lá", aposBaixa.busca === ALVO3, aposBaixa.busca);
ok("a rolagem não volta para o topo", Math.abs(aposBaixa.y - antesDaBaixa.y) <= 4,
  `antes ${antesDaBaixa.y}, depois ${aposBaixa.y}`);
ok("e a linha muda na hora, verde, com a data", aposBaixa.feita && /09\/10/.test(aposBaixa.texto),
  JSON.stringify(aposBaixa));

// ── digitar a OS direto na linha ───────────────────────────────────────────
// O pedido: "selecionar as atividades que estão sem OS e simplesmente digitar
// o número". Com o filtro "sem OS", a coluna OS vira campos: digita, Enter, e
// o foco desce para a próxima — preenche-se a coluna sem tirar a mão do
// teclado.
const ALVO_OS = "F-OS-" + Date.now().toString(36);
// OS que não existe em nenhuma outra frota: com uma repetida, o site pergunta
// antes de gravar (e é para perguntar) — aqui se quer provar o caminho direto.
const OS1 = String(100000 + Date.now() % 800000);
const OS2 = String(Number(OS1) + 1), OS3 = String(Number(OS1) + 2);
const idsOS = await p.evaluate(async frota => {
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota, atividade: `Serviço ${i} sem OS`,
      tipo: "Corretiva" }), { silencioso: true });
    ids.push(e.alvo);
  }
  mkt.ev.forcarAviso();
  location.hash = "#/programacao?m=tudo&os=sem";
  return ids;
}, ALVO_OS);
await p.waitForTimeout(900);
await p.fill(".filtros .busca", ALVO_OS);
await p.waitForTimeout(600);
ok("o filtro 'sem OS' está ligado e mostra as três",
  await p.evaluate(() => document.querySelectorAll(".so-tabela input.os-in").length) === 3);
const primeiro = await p.$(`.so-tabela input.os-in[data-id="${idsOS[0]}"]`);
await primeiro.click();
await p.keyboard.type(OS1);
await p.keyboard.press("Enter");
await p.waitForFunction(id => mkt.ev.porId(id).os, idsOS[0], { timeout: 5000 }).catch(() => {});
await p.waitForTimeout(600);
const aposOS = await p.evaluate(ids => ({
  os: mkt.ev.porId(ids[0]).os,
  foco: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.id : "",
  campos: document.querySelectorAll(".so-tabela input.os-in").length,
}), idsOS);
ok("Enter grava a OS digitada", aposOS.os === OS1, JSON.stringify(aposOS));
ok("e o foco desce para a próxima sem OS", aposOS.foco === idsOS[1], JSON.stringify(aposOS));
ok("e a que ganhou OS sai da fila do filtro", aposOS.campos === 2, JSON.stringify(aposOS));
await p.keyboard.type(`${OS2}, ${OS3}`);
await p.keyboard.press("Tab");
await p.waitForFunction(id => mkt.ev.porId(id).os, idsOS[1], { timeout: 5000 }).catch(() => {});
const segunda = await p.evaluate(id => ({ os: mkt.ev.porId(id).os, outras: mkt.ev.porId(id).os_outras }), idsOS[1]);
ok("Tab também grava — e duas OS na mesma célula viram OS + outra",
  segunda.os === OS2 && segunda.outras.join() === OS3, JSON.stringify(segunda));

// E a OS de seis dígitos curta ganha os zeros: "7381" é a 007381.
const curta = await p.evaluate(async () => {
  const { normalizarOSLista } = await import("/js/importar.js");
  return normalizarOSLista("7381, 7382").join();
});
ok("OS digitada curta ganha os zeros", curta === "007381,007382", curta);
await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
await p.waitForTimeout(300);
await p.evaluate(() => { const b = document.querySelector(".filtro-os.on"); if (b) b.click(); });

// Uma movimentação para o Pedro concluir no fim do teste.
const MOV_APROVAR = "F-MOV-" + Date.now().toString(36);
const idMovAprovar = await p.evaluate(async frota => {
  const [e] = await mkt.ev.aplicar(mkt.ev.pedirMovimentacao({ frota, destino: "Borracharia",
    prometida_para: "2026-10-05" }));
  await mkt.ev.sincronizar();
  return e.alvo;
}, MOV_APROVAR);

// ── a nuvem cai e o site continua ─────────────────────────────────────────
// O defeito que isto cobre era de desenho: com o endereço do projeto no
// código, a única entrada era a senha do Supabase. Provedor de e-mail
// desligado — que foi o que aconteceu de verdade — e ninguém entrava num site
// que funciona inteiro com os dados locais.
const falhar = async modo => {
  await fetch(`${NUVEM}/__falha`, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ modo }) });
};

await p.evaluate(async () => { await mkt.pessoas.sair(); location.hash = "#/entrar"; });
await falhar("provedor_off");
await p.reload({ waitUntil: "networkidle" });
await p.waitForSelector('button:has-text("Trabalhar neste aparelho")', { timeout: 8000 });
// O olhinho: mostra a senha digitada, e esconde de novo.
await p.fill('input[autocomplete="current-password"]', "segredo1");
await p.click(".senha-olho .olho");
const olho1 = await p.evaluate(() => document.querySelector('input[autocomplete="current-password"]').type);
await p.click(".senha-olho .olho");
const olho2 = await p.evaluate(() => document.querySelector('input[autocomplete="current-password"]').type);
ok("o olhinho mostra a senha e esconde de novo", olho1 === "text" && olho2 === "password",
  `${olho1} → ${olho2}`);
await p.fill('input[autocomplete="current-password"]', "");
const motivo = await p.evaluate(() =>
  (document.querySelector(".alternativa .obs") || {}).textContent || "");
ok("a porta descobre sozinha que a senha não vai funcionar",
  /desligado/i.test(motivo), motivo);

// A porta tinha de aparecer UMA vez. Carregar o módulo da tela tem um `await`
// no meio, e a pintura de começar cruzava com a do `hashchange` que ela mesma
// provocava: as duas desenhavam, e o cartão de entrar saía duplicado.
ok("a porta aparece uma vez só",
  (await p.$$("#entrar-tela")).length === 1,
  String((await p.$$("#entrar-tela")).length));

await entrarLocalComo(p, "Pedro");
const local = await p.evaluate(() => ({
  nome: mkt.pessoas.nome(), local: mkt.pessoas.local(),
  papel: mkt.pessoas.papel(),
  faixa: (document.querySelector("#faixa") || {}).textContent || "",
}));
ok("com a nuvem caída, dá para entrar e trabalhar",
  local.nome === "Pedro" && local.local && local.papel === "operacao",
  JSON.stringify(local));
ok("e a faixa diz, sem rodeio, que nada sobe sem senha",
  /só neste aparelho/i.test(local.faixa), local.faixa.slice(0, 120));

const FROTA = "F-SEMNUVEM-" + Date.now().toString(36);
const movLocal = await p.evaluate(async frota => {
  const [e] = await mkt.ev.aplicar(mkt.ev.pedirMovimentacao({
    frota, motivo_mov: "nuvem caída" }));
  return { alvo: e.alvo, autor: e.autor };
}, FROTA);
const fila1 = await p.evaluate(() => mkt.ev.autoresNaFila());
ok("o que a operação lança fica na fila, assinado por ela",
  movLocal.autor === "Pedro" && fila1.some(a => a.autor === "Pedro"),
  JSON.stringify({ movLocal, fila1 }));

// ── a fila de um não tranca a do outro ────────────────────────────────────
// O envio é um lote só, e a política do banco recusa lançamento assinado por
// outra pessoa: sem separar por autor, o evento do Pedro no meio faria o lote
// inteiro do Mateus voltar — e a fila travava para os dois.
await falhar("");
await p.click('#faixa button:has-text("Entrar com senha")');
await p.waitForSelector('input[placeholder="Seu e-mail"]', { timeout: 8000 });
const porta = await p.evaluate(() => ({
  email: document.querySelector('input[placeholder="Seu e-mail"]').value,
  aviso: (document.querySelector("#entrar-tela .morno") || {}).textContent || "",
}));
// Este aparelho já viu a equipe (o Mateus entrou nele no começo do teste), então
// sabe o e-mail do Pedro — e é a senha DELE que faz a fila andar.
ok("a porta já vem com o e-mail de quem tem lançamento parado",
  porta.email === emailDoTeste("Pedro") && /Pedro/.test(porta.aviso), JSON.stringify(porta));

await entrarComo(p, "Mateus");
const ATIV = "F-PCM-" + Date.now().toString(36);
const doPcm = await p.evaluate(async frota => {
  const [e] = await mkt.ev.aplicar(mkt.ev.criar({
    frota, atividade: "Revisar freio depois da nuvem voltar", tipo: "Corretiva" }));
  return e.alvo;
}, ATIV);
await p.evaluate(() => mkt.ev.sincronizar());
await p.waitForTimeout(1500);
const depois = await p.evaluate(async alvos => {
  const noServidor = (await mkt.nuvem.baixarDesde(0)).map(e => e.alvo);
  return {
    fila: await mkt.ev.autoresNaFila(),
    // O evento do Pedro tem de continuar EXISTINDO aqui, não enviado. A chave
    // velha da fita o apagava: baixar da nuvem o evento de número igual
    // substituía o dele, e o apontamento sumia sem subir.
    oDoPedro: (await mkt.dados.lerEventos())
      .filter(e => e.alvo === alvos.mov).map(e => `${e.autor}:enviado=${e.enviado}`),
    pcmSubiu: noServidor.includes(alvos.pcm),
    operacaoSubiu: noServidor.includes(alvos.mov),
    faixa: (document.querySelector("#faixa") || {}).textContent || "",
  };
}, { pcm: doPcm, mov: movLocal.alvo });
ok("o lançamento do Mateus sobe mesmo com o do Pedro parado na frente",
  depois.pcmSubiu && !depois.operacaoSubiu, JSON.stringify(depois).slice(0, 240));
ok("e o do Pedro continua guardado aqui, inteiro, esperando a senha dele",
  depois.oDoPedro.length === 1 && depois.oDoPedro[0] === "Pedro:enviado=false",
  JSON.stringify(depois.oDoPedro));
ok("e a faixa diz de quem é o que está esperando",
  /Pedro/.test(depois.faixa), depois.faixa.slice(0, 160));
ok("e diz uma vez só, sem texto duplicado",
  depois.faixa.split("de Pedro").length === 2, depois.faixa.slice(0, 200));

// ── e sobe quando a pessoa certa entra ────────────────────────────────────
await p.evaluate(async () => { await mkt.pessoas.sair(); });
await p.reload({ waitUntil: "networkidle" });
await p.waitForSelector('input[placeholder="Seu e-mail"]', { timeout: 8000 });
await entrarComo(p, "Pedro");
await p.waitForTimeout(1800);
const fim = await p.evaluate(async alvo => {
  await mkt.ev.sincronizar();
  const noServidor = (await mkt.nuvem.baixarDesde(0)).map(e => e.alvo);
  return {
    fila: await mkt.ev.autoresNaFila(),
    subiu: noServidor.includes(alvo),
    local: mkt.pessoas.local(),
  };
}, movLocal.alvo);
ok("entrando com a senha dele, o que ficou guardado sobe e a fila esvazia",
  fim.subiu && fim.fila.length === 0 && !fim.local, JSON.stringify(fim));

// ── o Pedro conclui, o Mateus aprova ──────────────────────────────────────
// Quem faz a movimentação marca como concluída; o PCM só confere e aprova.
await p.evaluate(() => { location.hash = "#/movimentacoes?vista=lista"; });
await p.waitForTimeout(900);
await p.fill(".filtros .busca", MOV_APROVAR);
await p.waitForTimeout(500);
await p.click(`.so-tabela tr.lin[data-id="${idMovAprovar}"] button.concluir`);
await p.waitForSelector(".caixa input[type=date]", { timeout: 5000 });
await p.fill(".caixa input[type=date]", "2026-10-07");
// Passou do prazo (05/10): o diálogo pede o porquê ali mesmo, e escolher o
// motivo já sugere quem atrasou.
const pedePorque = await p.evaluate(() => !document.querySelector(".caixa .bloco-atraso").hidden);
// Sem o porquê, não grava: a caixa fica aberta e diz o que falta.
await p.click('.caixa footer button.primario');
await p.waitForTimeout(400);
const semPorque = await p.evaluate(id => ({ aberta: !!document.querySelector(".caixa .bloco-atraso"),
  gravou: !!mkt.ev.porId(id, "movimentacao").chegou_em }), idMovAprovar);
ok("concluída depois do prazo sem o porquê: não grava, e a caixa continua aberta", semPorque.aberta && !semPorque.gravou,
  JSON.stringify(semPorque));
// O motivo e quem atrasou num toque; o detalhe, se quiser.
await p.click('.caixa .bloco-atraso .chip-op[data-cat="operacao"]');
await p.fill(".caixa .bloco-atraso .justificar input >> nth=0", "para Natal");
await p.click('.caixa .bloco-atraso .chip-op[data-quem="Operação"]');
await p.click('.caixa footer button.primario');
await p.waitForFunction(id => mkt.ev.porId(id, "movimentacao").chegou_em, idMovAprovar, { timeout: 5000 })
  .catch(() => {});
const doPedro = await p.evaluate(id => {
  const m = mkt.ev.porId(id, "movimentacao");
  return { sit: mkt.M.situacaoMovimentacao(m), por: m.motivo_atraso, quem: m.quem_atrasou,
    aprovarVisivel: !!document.querySelector("button.aprovar") };
}, idMovAprovar);
ok("concluindo depois do prazo, o diálogo pede o porquê — e grava o motivo pronto, o detalhe e quem atrasou",
  pedePorque && doPedro.por === "Frota em viagem ou em uso — para Natal" && doPedro.quem === "Operação",
  JSON.stringify({ pedePorque, ...doPedro }));
ok("o Pedro conclui e ela fica aguardando aprovação",
  doPedro.sit === "Aguardando aprovação", JSON.stringify(doPedro));
ok("e o Pedro não vê botão de aprovar", !doPedro.aprovarVisivel);
await p.evaluate(() => mkt.ev.sincronizar());
await p.waitForTimeout(800);

await p.evaluate(async () => { await mkt.pessoas.sair(); });
await p.reload({ waitUntil: "networkidle" });
await p.waitForSelector('input[placeholder="Seu e-mail"]', { timeout: 8000 });
await entrarComo(p, "Mateus");
await p.waitForTimeout(1500);
await p.evaluate(() => { location.hash = "#/movimentacoes?vista=lista"; });
await p.waitForTimeout(1200);
const fila = await p.evaluate(id => ({
  recorte: (document.querySelector(".filtros .segmentos .seg-op.on") || {}).textContent || "",
  linha: !!document.querySelector(`.so-tabela tr.lin[data-id="${id}"] button.aprovar`),
}), idMovAprovar);
ok("o Mateus abre direto na fila de aprovação, com a do Pedro lá",
  /Aguardando aprovação/.test(fila.recorte) && fila.linha, JSON.stringify(fila));
await p.click(`.so-tabela tr.lin[data-id="${idMovAprovar}"] button.aprovar`);
await p.waitForTimeout(1200);
const aprovada = await p.evaluate(id => {
  const m = mkt.ev.porId(id, "movimentacao");
  return { sit: mkt.M.situacaoMovimentacao(m), por: m.aprovada_por, quem: m.concluida_por };
}, idMovAprovar);
ok("um clique aprova: Concluída com atraso, concluída pelo Pedro, aprovada pelo Mateus",
  aprovada.sit === "Concluída com atraso" && aprovada.quem === "Pedro" && aprovada.por === "Mateus",
  JSON.stringify(aprovada));

// ── o que um lança, os outros veem — mesmo fora de ordem ───────────────────
// O pedido de movimentação que o Mateus abriu chegou ao banco mas não apareceu
// para os outros. Uma das causas: dois lançamentos gravados quase juntos podem
// ficar visíveis fora de ordem, e quem lia no meio pulava um deles para
// sempre. Aqui o servidor segura um lançamento enquanto o seguinte já aparece.
{
  const lucas = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  await lucas.goto(COM_OFICINA, { waitUntil: "networkidle" });
  await entrarComo(lucas, "Lucas");
  const segura = (rota, corpo = {}) => fetch(`${NUVEM}/${rota}`, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  await segura("__segurar", { quantos: 1 });
  const FR1 = "F-FORA-" + Date.now().toString(36), FR2 = FR1 + "-B";
  await lucas.evaluate(async ([f1, f2]) => {
    await mkt.ev.aplicar(mkt.ev.pedirMovimentacao({ frota: f1, destino: "Cardan" }));
    await mkt.ev.sincronizar();
    await mkt.ev.aplicar(mkt.ev.pedirMovimentacao({ frota: f2, destino: "Borracharia" }));
    await mkt.ev.sincronizar();
  }, [FR1, FR2]);
  await p.waitForTimeout(11000);                       // uma volta da escuta: pega só o 2º
  const meio = await p.evaluate(([f1, f2]) => ({
    primeira: !!mkt.ev.lista("movimentacao").find(m => m.frota === f1),
    segunda: !!mkt.ev.lista("movimentacao").find(m => m.frota === f2),
  }), [FR1, FR2]);
  await segura("__soltar");
  await p.evaluate(() => mkt.nuvem.consultarAgora());  // o mesmo que a conferência de 1 em 1 minuto
  await p.waitForTimeout(800);
  const fim = await p.evaluate(f1 => !!mkt.ev.lista("movimentacao").find(m => m.frota === f1), FR1);
  ok("o lançamento que ficou visível fora de ordem não se perde: a conferência o busca",
    meio.segunda && !meio.primeira && fim, JSON.stringify({ meio, fim }));
  await lucas.close();
}

// ── o "⋯" abre as ações do item, e só as que a pessoa pode ─────────────────
{
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(900);
  const temBotao = await p.evaluate(() => document.querySelectorAll(".so-tabela .mais").length > 0);
  ok("a Programação tem o ⋯ em cada linha", temBotao);
  await p.click(".so-tabela .mais >> nth=0");
  await p.waitForSelector(".caixa .menu-acoes", { timeout: 5000 });
  const opcoes = await p.evaluate(() => [...document.querySelectorAll(".caixa .opcao-acao b")].map(b => b.textContent));
  ok("o menu do PCM tem excluir e cancelar",
    opcoes.includes("Excluir") && opcoes.includes("Cancelar"), JSON.stringify(opcoes));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
}

// ── solicitação de movimentação: criar, editar, virar imagem ───────────────
// O formulário diz o que fazer e onde, com prioridade; depois de criada, o ⋯
// edita; e a lista da tela vira uma imagem para cobrar no grupo.
{
  const FR = "F-SOL-" + Date.now().toString(36);
  await p.evaluate(() => { location.hash = "#/movimentacoes?v=todas"; });
  await p.waitForTimeout(900);
  await p.click('.cabec button:has-text("+ Nova")');
  await p.waitForSelector(".caixa .form-mov", { timeout: 5000 });
  await p.fill('.caixa .form-mov input[placeholder="ex.: F-745"]', FR);
  await p.fill('.caixa .form-mov input[placeholder^="ex.: Coletar"]', "Coletar");
  await p.fill('.caixa .form-mov input[placeholder^="ex.: Cardan"]', "Cardan Service");
  await p.click('.caixa .prio-escolha button[data-prio="Alta"]');
  const previa = await p.textContent(".caixa .previa-mov");
  ok("o formulário mostra como a solicitação vai aparecer",
    previa.includes(FR) && previa.includes("Coletar · Cardan Service"), previa);
  await p.click('.caixa button:has-text("Registrar")');
  await p.waitForFunction(f => mkt.ev.lista("movimentacao").some(m => m.frota === f), FR, { timeout: 5000 });
  const criada = await p.evaluate(f => { const m = mkt.ev.lista("movimentacao").find(x => x.frota === f);
    return { acao: m.acao, destino: m.destino, prioridade: m.prioridade }; }, FR);
  ok("criada com o que fazer, onde e prioridade",
    criada.acao === "Coletar" && criada.destino === "Cardan Service" && criada.prioridade === "Alta",
    JSON.stringify(criada));

  // (22/12/2026, a etapa 5) registrou: a mensagem do pedido pronta para o grupo — no computador, o botão copia
  await p.waitForSelector(`${MANDAR} .msg-grupo`, { timeout: 5000 });
  const caixaMsg = await p.evaluate(([f, sel]) => {
    const m = mkt.ev.lista("movimentacao").find(x => x.frota === f);
    return { tela: document.querySelector(sel + " .msg-grupo").textContent, esperado: mkt.M.textoPedidoMov([m]),
      nota: document.querySelector(sel).textContent };
  }, [FR, MANDAR]);
  ok("registrou: abre o Mandar no grupo, com a mensagem do pedido (a frota, o que fazer · onde, a prioridade)",
    caixaMsg.tela === caixaMsg.esperado && caixaMsg.tela.startsWith(`Movimentação · ${FR}\nColetar · Cardan Service`) &&
    caixaMsg.tela.includes("\nPrioridade: Alta"), JSON.stringify(caixaMsg));
  ok("no computador, a caixa diz que copia", /Copia a mensagem/.test(caixaMsg.nota), caixaMsg.nota);
  await p.evaluate(() => { window.__copiado = null;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async t => { window.__copiado = t; } } }); });
  await p.click(`${MANDAR} footer button:has-text("Mandar no grupo")`);
  await p.waitForFunction(() => window.__copiado !== null, null, { timeout: 5000 });
  const copiou = await p.evaluate(sel => ({ txt: window.__copiado, aberta: !!document.querySelector(sel),
    aviso: [...document.querySelectorAll("#avisos .aviso")].map(a => a.textContent).join(" | ") }), MANDAR);
  ok("o Mandar no grupo copia a mensagem, avisa e fecha", copiou.txt === caixaMsg.esperado &&
    /Mensagem copiada: cole no grupo/.test(copiou.aviso) && !copiou.aberta, JSON.stringify(copiou));

  await p.waitForTimeout(500);
  const linhaSol = p.locator(`.so-tabela tr.lin:has-text("${FR}")`);
  ok("a linha mostra o título e a prioridade",
    (await linhaSol.textContent()).includes("Coletar · Cardan Service") &&
    (await linhaSol.textContent()).includes("Alta"));

  await linhaSol.locator(".mais").click();
  await p.waitForSelector(".caixa .menu-acoes", { timeout: 5000 });
  await p.click('.caixa .opcao-acao:has-text("Editar")');
  await p.waitForSelector(".caixa .form-mov", { timeout: 5000 });
  await p.fill('.caixa .form-mov input[placeholder^="ex.: Cardan"]', "Borracharia");
  await p.click('.caixa button:has-text("Salvar alterações")');
  await p.waitForFunction(f => mkt.ev.lista("movimentacao").find(m => m.frota === f).destino === "Borracharia",
    FR, { timeout: 5000 });
  await p.waitForTimeout(400);
  ok("editar pelo ⋯ muda a solicitação na lista",
    (await p.locator(`.so-tabela tr.lin:has-text("${FR}")`).textContent()).includes("Coletar · Borracharia"));

  // o ⋯ e a ficha da que está em aberto: mandar de novo, para cobrar — já com o que foi editado
  await p.locator(`.so-tabela tr.lin:has-text("${FR}") .mais`).click();
  await p.waitForSelector(".caixa .menu-acoes", { timeout: 5000 });
  const opMais = await p.evaluate(() => [...document.querySelectorAll(".caixa .opcao-acao b")].map(b => b.textContent));
  await p.evaluate(() => { window.__copiado = null; });
  await p.click('.caixa .opcao-acao:has-text("Mandar no grupo")');
  await p.waitForFunction(() => window.__copiado !== null, null, { timeout: 5000 });
  const peloMais = await p.evaluate(() => window.__copiado);
  ok("o ⋯ da em aberto tem o Mandar no grupo (depois do Concluir), com a mensagem já editada",
    opMais.slice(0, 2).join() === "Concluir,Mandar no grupo" && peloMais.startsWith(`Movimentação · ${FR}\nColetar · Borracharia`),
    JSON.stringify({ opMais, peloMais }));
  await p.waitForTimeout(300);
  await p.locator(`.so-tabela tr.lin:has-text("${FR}") td`).first().click();
  await p.waitForSelector(`.caixa[aria-label^="${FR} ·"] footer`, { timeout: 5000 });
  const rodape = await p.evaluate(f => [...document.querySelectorAll(`.caixa[aria-label^="${f} ·"] footer button`)].map(b => b.textContent), FR);
  await p.evaluate(() => { window.__copiado = null; });
  await p.click(`.caixa[aria-label^="${FR} ·"] footer button:has-text("Mandar no grupo")`);
  await p.waitForFunction(() => window.__copiado !== null, null, { timeout: 5000 });
  const pelaFicha = await p.evaluate(f => ({ txt: window.__copiado, aberta: !!document.querySelector(`.caixa[aria-label^="${f} ·"]`) }), FR);
  ok("e a ficha também, ao lado do Concluir; mandou, a ficha fecha",
    rodape.slice(0, 2).join() === "Concluir,Mandar no grupo" && pelaFicha.txt === peloMais && !pelaFicha.aberta,
    JSON.stringify({ rodape, pelaFicha }));
  await p.waitForTimeout(300);
  // a + Próxima etapa da ficha também é um pedido novo: a caixa abre, com a sequência inteira
  await p.locator(`.so-tabela tr.lin:has-text("${FR}") td`).first().click();
  await p.click(`.caixa[aria-label^="${FR} ·"] footer button:has-text("+ Próxima etapa")`);
  await p.waitForSelector(`.caixa[aria-label="Próxima etapa · ${FR}"] .form-mov`, { timeout: 5000 });
  await p.fill(`.caixa[aria-label="Próxima etapa · ${FR}"] input[placeholder^="ex.: Coletar"]`, "Levar");
  await p.fill(`.caixa[aria-label="Próxima etapa · ${FR}"] input[placeholder^="ex.: Cardan"]`, "Box");
  await p.click(`.caixa[aria-label="Próxima etapa · ${FR}"] footer button:has-text("Adicionar")`);
  await p.waitForSelector(`${MANDAR} .msg-grupo`, { timeout: 5000 });
  const msgProx = await p.textContent(`${MANDAR} .msg-grupo`);
  ok("a + Próxima etapa abre o Mandar no grupo, com as duas etapas numa mensagem",
    msgProx.startsWith(`Movimentação · ${FR} · 2 etapas\n1. Coletar · Borracharia`) && msgProx.includes("\n2. Levar · Box"), msgProx);
  await semMandar(p);
  await p.waitForSelector(`.caixa[aria-label^="${FR} ·"]`, { state: "detached", timeout: 5000 });
  await p.waitForTimeout(300);

  const [baixado] = await Promise.all([
    p.waitForEvent("download", { timeout: 10000 }),
    p.click('.cabec button:has-text("Baixar imagem")'),
  ]);
  const bytes = await readFile(await baixado.path());
  ok("a lista vira uma imagem PNG para o grupo",
    baixado.suggestedFilename().endsWith(".png") && bytes.length > 5000 &&
    bytes.subarray(1, 4).toString() === "PNG", `${baixado.suggestedFilename()} · ${bytes.length} bytes`);
}

// ── o Mandar no grupo no celular (22/12/2026, a etapa 5): o compartilhar do aparelho ──
// O compartilhar de verdade não existe no Chromium de teste: o do teste guarda o que recebeu. Celular do Playwright não
// é aparelho de verdade — aqui se prova que o site chama o compartilhar com a mensagem, não o WhatsApp.
{
  const FC = "F-CEL-" + Date.now().toString(36);
  const cm = await (await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  cm.on("pageerror", e => console.log("  [erro na página]", e.message));
  vigiarCSP(cm);
  await cm.addInitScript(() => {
    window.__compartilhado = null;
    Object.defineProperty(navigator, "share", { configurable: true, value: async d => { window.__compartilhado = d; } });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  });
  await cm.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(cm, "Mateus");
  await cm.waitForTimeout(600);
  await cm.evaluate(() => { location.hash = "#/movimentacoes?vista=lista"; });
  await cm.waitForTimeout(900);
  await cm.click('.cabec button:has-text("+ Nova")');
  await cm.waitForSelector(".caixa .form-mov", { timeout: 5000 });
  await cm.fill('.caixa .form-mov input[placeholder="ex.: F-745"]', FC);
  await cm.fill('.caixa .form-mov input[placeholder^="ex.: Coletar"]', "Buscar");
  await cm.fill('.caixa .form-mov input[placeholder^="ex.: Cardan"]', "Fornecedor X");
  await cm.click('.caixa footer button:has-text("Registrar")');
  await cm.waitForSelector(`${MANDAR} .msg-grupo`, { timeout: 5000 });
  const noCel = await cm.evaluate(sel => ({ nota: document.querySelector(sel).textContent,
    msg: document.querySelector(sel + " .msg-grupo").textContent,
    larga: document.documentElement.scrollWidth <= innerWidth,
    botoes: [...document.querySelectorAll(sel + " footer button")].map(b => Math.round(b.getBoundingClientRect().height)) }), MANDAR);
  ok("no celular, a caixa diz que abre o compartilhar; cabe na tela e os botões têm o tamanho do dedo",
    /Abre o compartilhar/.test(noCel.nota) && noCel.msg.startsWith(`Movimentação · ${FC}\nBuscar · Fornecedor X`) && noCel.larga &&
    noCel.botoes.length === 2 && noCel.botoes.every(h => h >= 40), JSON.stringify(noCel));
  await cm.tap(`${MANDAR} footer button:has-text("Mandar no grupo")`);
  await cm.waitForFunction(() => window.__compartilhado !== null, null, { timeout: 5000 });
  const foi = await cm.evaluate(sel => ({ dados: window.__compartilhado, aberta: !!document.querySelector(sel) }), MANDAR);
  ok("e o Mandar no grupo abre o compartilhar com a mensagem (só o texto) e fecha a caixa",
    foi.dados && foi.dados.text === noCel.msg && Object.keys(foi.dados).join() === "text" && !foi.aberta, JSON.stringify(foi));
  await cm.context().close();
}

// ── imprimir as pendências, só do executante escolhido ─────────────────────
{
  const SUF = Date.now().toString(36);
  const [A, B] = ["Exec A " + SUF, "Exec B " + SUF];
  await p.evaluate(async ([a, b, suf]) => {
    for (const [ex, n] of [[a, 1], [b, 2]]) await mkt.ev.aplicar(mkt.ev.criar({ frota: "F-IMP-" + suf,
      atividade: `Serviço ${n} ${suf}`, tipo: "Corretiva", semana: 41, ano: 2026, dia: "Ter",
      dias: 1, hh: 2, executantes: [ex], oficina: "Interna" }), { silencioso: true });
    window.__impressoes = 0;
    window.print = () => { window.__impressoes++; };
  }, [A, B, SUF]);
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(900);
  await p.click('.cabec button:has-text("Por executante")');
  await p.waitForSelector(".caixa .lista-check", { timeout: 5000 });
  await p.click('.caixa button:has-text("Limpar")');
  await p.check(`.caixa .lista-check label:has-text("${A}") input`);
  await p.click('.caixa button:has-text("Imprimir")');
  await p.waitForSelector("#impressao .imp-folha", { state: "attached", timeout: 5000 });
  const folha = await p.evaluate(() => ({
    texto: document.querySelector("#impressao").textContent,
    folhas: document.querySelectorAll("#impressao .imp-folha").length,
    naTela: getComputedStyle(document.querySelector("#impressao")).display,
    impressoes: window.__impressoes,
  }));
  ok("imprimir pendências: só as do executante escolhido, numa folha",
    folha.texto.includes(`Serviço 1 ${SUF}`) && !folha.texto.includes(`Serviço 2 ${SUF}`) &&
    folha.folhas === 1 && folha.impressoes === 1, JSON.stringify({ ...folha, texto: folha.texto.slice(0, 120) }));
  ok("e a folha não aparece na tela, só no papel", folha.naTela === "none", folha.naTela);
  await p.evaluate(() => { document.getElementById("impressao")?.remove(); document.body.classList.remove("imprimindo"); });
}

// ── a folha da frota: semana inteira, uma frota, paginação medida ──────────
{
  const S = Date.now().toString(36).slice(-5).toUpperCase();
  const sem = await p.evaluate(() => mkt.M.semanaAtual());
  const [FA, FB] = [`F-FA${S}`, `F-FB${S}`];
  await p.evaluate(async ([fa, fb, sem, s]) => {
    const ev = [];
    // a FA tem tanta coisa que não cabe numa página só
    for (let k = 1; k <= 70; k++) ev.push(mkt.ev.criar({ frota: fa, atividade: `Item ${String(k).padStart(2, "0")} da ${fa} com um texto comprido o bastante para quebrar em duas linhas na folha impressa`,
      tipo: "Corretiva", origem: "Programada", oficina: "Interna", ano: sem.ano, semana: sem.semana, dia: "Qua", dias: 2,
      executantes: k % 3 ? ["Exec " + s] : [], obs: k === 1 ? "[06/10] TOP: item do TOP" : (k === 2 ? "Backlog · TOP 06/10: conferir" : "") }));
    ev.push(mkt.ev.criar({ frota: fb, atividade: `Único da ${fb}`, tipo: "Corretiva", origem: "Programada",
      oficina: "Interna", ano: sem.ano, semana: sem.semana, dia: "Qui", dias: 1 }));
    await mkt.ev.aplicar(ev, { silencioso: true });
    window.__impressoes = 0;
    window.print = () => { window.__impressoes++; };
  }, [FA, FB, sem, S]);
  const paginas = async () => {
    await p.emulateMedia({ media: "print" });
    const r = await p.evaluate(() => [...document.querySelectorAll("#impressao .fl-pagina")].map(pg => ({
      titulo: pg.querySelector(".fl-cab h1").textContent, rodape: pg.querySelector(".fl-rodape").textContent,
      cortou: pg.scrollHeight > pg.clientHeight + 1,
      // o rodapé tem de estar dentro da página, não escondido embaixo
      rodapeDentro: pg.querySelector(".fl-rodape").getBoundingClientRect().bottom <= pg.getBoundingClientRect().bottom + 1,
      linhas: pg.querySelectorAll(".fl-corpo > .fl-linha").length,
      top: [...pg.querySelectorAll(".fl-top")].map(t => t.parentElement.textContent),
    })));
    await p.emulateMedia({ media: "screen" });
    await p.evaluate(() => { document.getElementById("impressao")?.remove(); document.body.classList.remove("imprimindo"); });
    return r;
  };

  await p.evaluate(() => { location.hash = "#/programacao?m=semana"; });
  await p.waitForTimeout(900);
  await p.fill(".filtros input.busca-frota", S);
  await p.waitForTimeout(400);
  await p.locator(`.so-tabela tr.bloco:has-text("${FA}") button.imprimir-bloco`).click();
  const pgA = await paginas();
  const linhasA = pgA.reduce((n, x) => n + x.linhas, 0);
  ok("imprimir a frota pelo bloco: as 70 em várias páginas, nenhuma linha cortada, rodapé 'página i de n' em cada",
    pgA.length >= 2 && linhasA === 70 && pgA.every(x => !x.cortou && x.rodapeDentro) &&
    pgA.every((x, i) => x.rodape === `${FA} · página ${i + 1} de ${pgA.length}`) &&
    pgA[0].titulo === FA && pgA.slice(1).every(x => x.titulo.includes("continuação")),
    JSON.stringify(pgA.map(x => ({ ...x, top: x.top.length }))));
  ok("a etiqueta TOP só no que nasceu no TOP, não no que só cita",
    pgA.flatMap(x => x.top).length === 1 && pgA.flatMap(x => x.top)[0].includes("Item 01"),
    JSON.stringify(pgA.flatMap(x => x.top)));

  await p.fill(".filtros input.busca-frota", "");
  await p.waitForTimeout(300);
  await p.click('.cabec button:has-text("Imprimir semana")');
  const pgS = await paginas();
  const titulos = [...new Set(pgS.map(x => x.titulo.replace(" · continuação", "")))];
  const esperadas = await p.evaluate(sem => [...new Set(mkt.ev.lista().filter(a => a.semana === sem.semana &&
    a.ano === sem.ano && mkt.M.aberta(a)).map(a => a.frota))].length, sem);
  ok("imprimir a semana: uma folha por frota em aberto na semana, cada uma começando em página nova",
    titulos.length === esperadas && titulos.includes(FA) && titulos.includes(FB) && pgS.every(x => !x.cortou),
    `${titulos.length} frotas na folha, ${esperadas} na semana`);
}

// ── a frota se pesquisa, e retirar da programação é em lote ────────────────
{
  const S = Date.now().toString(36).slice(-5).toUpperCase();
  const [F1, F2, F12] = [`F-${S}1`, `F-${S}2`, `F-${S}12`];
  const sem = await p.evaluate(() => mkt.M.semanaAtual());
  await p.evaluate(async ([frotas, sem]) => {
    let n = 0;
    for (const f of frotas) for (const k of [1, 2]) await mkt.ev.aplicar(mkt.ev.criar({ frota: f,
      atividade: `Item ${k} de ${f}`, tipo: "Corretiva", origem: "Programada", oficina: "Interna",
      ano: sem.ano, semana: sem.semana, dia: "Qua", dias: 1, id: `RT-${f}-${k}-${++n}` }), { silencioso: true });
  }, [[F1, F2, F12], sem]);
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(900);
  const frotasNaTela = () => p.evaluate(() => [...new Set([...document.querySelectorAll(".so-tabela tr.lin")]
    .map(tr => mkt.ev.porId(tr.dataset.id)?.frota))].sort());

  await p.fill(".filtros input.busca-frota", S + "1");
  await p.waitForTimeout(400);
  const parcial = await frotasNaTela();
  ok("digitar parte do número da frota filtra (" + S + "1 → as duas que contêm)",
    JSON.stringify(parcial) === JSON.stringify([F1, F12].sort()), JSON.stringify(parcial));
  await p.fill(".filtros input.busca-frota", F1.toLowerCase().replace("-", ""));
  await p.waitForTimeout(400);
  const exata = await frotasNaTela();
  ok("o nome inteiro (sem hífen, minúsculo) mostra só aquela frota",
    JSON.stringify(exata) === JSON.stringify([F1]), JSON.stringify(exata));
  const opcoesLista = await p.evaluate(f => [...document.querySelectorAll("#dl-frotas-prog option")]
    .some(o => o.value === f), F12);
  ok("e a lista de sugestões tem as frotas", opcoesLista);

  // lote: marca o bloco da frota e retira tudo de uma vez, com um motivo
  await p.fill(".filtros input.busca-frota", S);
  await p.waitForTimeout(400);
  for (const f of [F1, F2]) {
    await p.locator(`.so-tabela tr.bloco:has-text("${f}") input.sel-bloco`).first().check();
    await p.waitForTimeout(250);
  }
  const barraTexto = await p.textContent(".barra-sel");
  ok("marcar dois blocos de frota: 4 marcadas e o botão de retirar na barra",
    barraTexto.includes("4 marcadas") && barraTexto.includes("Retirar da programação"), barraTexto);
  const antes = await p.evaluate(() => mkt.ev.log.length);
  await p.click('.barra-sel button:has-text("Retirar da programação")');
  await p.waitForSelector(".caixa input[placeholder^='ex.: frota em fornecedor']", { timeout: 5000 });
  const titulo = await p.textContent(".caixa");
  ok("a caixa diz quantas e de quais frotas",
    titulo.includes("Retirar 4 atividades") && titulo.includes(`${F1} (2)`) && titulo.includes(`${F2} (2)`),
    titulo.slice(0, 200));
  await p.fill(".caixa input[placeholder^='ex.: frota em fornecedor']", `Frota em fornecedor externo ${S}`);
  await p.click('.caixa footer button:has-text("Retirar")');
  await p.waitForFunction(fs => fs.every(f => mkt.ev.lista().filter(a => a.frota === f).every(a => a.semana == null)),
    [F1, F2], { timeout: 5000 });
  const depois = await p.evaluate(([fs, n0]) => ({
    novos: mkt.ev.log.length - n0,
    motivos: [...new Set(mkt.ev.lista().filter(a => fs.slice(0, 2).includes(a.frota)).map(a => a.motivo))],
    f12: mkt.ev.lista().filter(a => a.frota === fs[2]).every(a => a.semana != null),
  }), [[F1, F2, F12], antes]);
  ok("as 4 voltaram para a carteira, cada uma com o motivo, num lançamento por atividade",
    depois.novos === 4 && depois.motivos.length === 1 && depois.motivos[0].includes(S) && depois.f12,
    JSON.stringify(depois));

  // uma só, pelo ⋯: o motivo usado por último está a um toque
  await p.locator(`.so-tabela tr.lin:has-text("Item 1 de ${F12}") .mais`).click();
  await p.waitForSelector(".caixa .menu-acoes", { timeout: 5000 });
  await p.click('.caixa .opcao-acao:has-text("Retirar da programação")');
  await p.waitForSelector(".caixa .motivo-rapido", { timeout: 5000 });
  await p.click(`.caixa .motivo-rapido:has-text("${S}")`);
  const preenchido = await p.inputValue(".caixa input[placeholder^='ex.: frota em fornecedor']");
  ok("pelo ⋯, o motivo usado por último preenche com um toque", preenchido.includes(S), preenchido);
  await p.click('.caixa footer button:has-text("Retirar")');
  await p.waitForFunction(f => mkt.ev.lista().find(a => a.atividade === `Item 1 de ${f}`).semana == null, F12, { timeout: 5000 });
  ok("e retira só aquela", await p.evaluate(f => mkt.ev.lista().find(a => a.atividade === `Item 2 de ${f}`).semana != null, F12));
  await p.fill(".filtros input.busca-frota", "");
}

// ── dar baixa em várias de uma vez ─────────────────────────────────────────
{
  const F = "F-LT" + Date.now().toString(36).slice(-4).toUpperCase();
  const { sem, ref } = await p.evaluate(() => ({ sem: mkt.M.semanaAtual(), ref: mkt.M.hoje() }));
  let s = sem.semana - 2, a = sem.ano; if (s < 1) { s += 52; a--; }
  // três vencidas de duas semanas atrás: seg (1 dia), seg (2 dias), qua (1 dia)
  const ids = await p.evaluate(async ([f, a, s]) => {
    const r = [];
    for (const [k, dia, dias] of [[1, "Seg", 1], [2, "Seg", 2], [3, "Qua", 1]]) {
      const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: `Lote ${k}`, tipo: "Corretiva",
        origem: "Programada", oficina: "Interna", ano: a, semana: s, dia, dias }), { silencioso: true });
      r.push(e.alvo);
    }
    return r;
  }, [F, a, s]);
  const prazos = await p.evaluate(ids => ids.map(id => mkt.M.prazoDe(mkt.ev.porId(id))), ids);
  await p.evaluate(f => { location.hash = `#/programacao?m=abertas&sit=VENCIDA&f=${encodeURIComponent(f)}`; }, F);
  await p.waitForTimeout(900);
  await p.locator(".so-tabela tr.lin input.sel-item").first().check();
  await p.waitForTimeout(250);
  const barra = await p.textContent(".barra-sel");
  ok("marcar uma vencida mostra Dar baixa e Marcar todas (3) na barra",
    barra.includes("Dar baixa") && barra.includes("Marcar todas (3)"), barra);
  await p.click('.barra-sel button:has-text("Marcar todas")');
  await p.waitForTimeout(300);
  ok("Marcar todas marca as três da lista filtrada", (await p.textContent(".barra-sel")).includes("3 marcadas"));
  await p.click('.barra-sel button:has-text("Dar baixa")');
  await p.waitForSelector(".caixa .lote-resumo", { timeout: 5000 });
  const tit = await p.textContent(".caixa header h2");
  const resumo = await p.textContent(".caixa .lote-resumo");
  const br = iso => iso.split("-").reverse().join("/");
  ok("a caixa abre no último dia programado de cada uma, com as datas à vista",
    tit === "Dar baixa em 3 atividades" && prazos.every(d => resumo.includes(br(d))), `${tit} · ${resumo}`);

  // uma data só, apagada: não fecha e não grava
  await p.click('.caixa button:has-text("Uma data para todas")');
  await p.fill(".caixa input[type=date]", "");
  await p.click('.caixa footer button:has-text("Dar baixa em 3")');
  await p.waitForTimeout(300);
  const nada = await p.evaluate(ids => ids.every(id => !mkt.ev.porId(id).concluida_em), ids);
  ok("uma data só, sem a data: a caixa fica aberta e nada grava", await p.isVisible(".caixa .lote-resumo") && nada);
  // hoje para todas: depois do prazo, então aparece o motivo do atraso
  await p.fill(".caixa input[type=date]", ref);
  await p.waitForTimeout(150);
  ok("com a data de hoje, as três ficam com atraso e o motivo aparece",
    (await p.textContent(".caixa .lote-resumo")).includes("3 ficam como concluídas com atraso") &&
    await p.isVisible(".caixa .bloco-atraso"));

  // volta para o último dia programado e confirma
  await p.click('.caixa button:has-text("Último dia programado")');
  await p.click('.caixa footer button:has-text("Dar baixa em 3")');
  await p.waitForTimeout(900);
  const datas = await p.evaluate(ids => ids.map(id => mkt.ev.porId(id).concluida_em), ids);
  ok("Dar baixa em 3: cada uma concluída no seu último dia programado",
    JSON.stringify(datas) === JSON.stringify(prazos), JSON.stringify({ datas, prazos }));
  ok("e a barra some, sem nada marcado", await p.evaluate(() => document.querySelector(".barra-sel").hidden));
  // A Programação guarda os filtros entre uma tela e outra: deixa limpo para
  // os testes de baixo, como quem apaga a frota e clica em Todas.
  await p.fill(".filtros input.busca-frota", "");
  await p.click(".fsit.todas");
  await p.waitForTimeout(300);
}

// ── a tela Frota: pesquisar e tocar ────────────────────────────────────────
{
  const numero = String(70000 + Date.now() % 20000);
  const alvo = "F-" + numero;
  await p.evaluate(async f => { await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: "Teste da tela Frota",
    tipo: "Corretiva", origem: "Programada", oficina: "Interna" }), { silencioso: true }); }, alvo);
  await p.evaluate(() => { location.hash = "#/frota"; });
  await p.waitForTimeout(800);
  await p.fill(".cabec input.busca-frota", numero);
  await p.waitForTimeout(400);
  const chips = await p.evaluate(() => [...document.querySelectorAll(".grade-frotas .frota-chip b")].map(b => b.textContent));
  ok("na tela Frota, digitar o número filtra as frotas para tocar",
    chips.includes(alvo) && chips.every(c => c.replace(/\D/g, "").includes(numero)), JSON.stringify(chips.slice(0, 8)));
  await p.locator(`.grade-frotas .frota-chip:has(b:text-is("${alvo}"))`).click();
  await p.waitForTimeout(500);
  ok("e tocar abre a frota", await p.evaluate(() => !document.querySelector(".grade-frotas") &&
    !!document.querySelector(".numeros")));
}

// ── voltar: o botão do alto diz para onde volta ────────────────────────────
{
  await p.evaluate(() => { location.hash = "#/resultados"; });
  await p.waitForTimeout(900);
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(900);
  const rotulo = await p.textContent("#bvoltar");
  ok("vindo de Resultados, o alto mostra ‹ Resultados", rotulo.includes("Resultados") &&
    await p.isVisible("#bvoltar"), rotulo);
  await p.click("#bvoltar");
  await p.waitForTimeout(900);
  ok("e o botão volta para Resultados", (await p.evaluate(() => location.hash)).startsWith("#/resultados"));

  // Frota: da grade para a frota e de volta, pelo endereço
  const fr = await p.evaluate(() => mkt.ev.lista().find(a => a.frota && mkt.M.aberta(a) && /^F-\d+$/.test(a.frota)).frota);
  await p.evaluate(() => { location.hash = "#/frota"; });
  await p.waitForTimeout(800);
  await p.locator(`.grade-frotas .frota-chip:has(b:text-is("${fr}"))`).click();
  await p.waitForTimeout(800);
  ok("tocar na frota muda o endereço", (await p.evaluate(() => location.hash)).includes("f=" + encodeURIComponent(fr)));
  await p.click('.cabec button:has-text("Todas as frotas")');
  await p.waitForTimeout(800);
  ok("‹ Todas as frotas volta para a grade", await p.evaluate(() => !!document.querySelector(".grade-frotas") &&
    location.hash === "#/frota"));
}

// ── o botão direito ────────────────────────────────────────────────────────
{
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(900);
  const linha = p.locator(".so-tabela tr.lin").first();
  const id = await linha.getAttribute("data-id");
  await linha.locator("td.c-ativ").click({ button: "right" });
  await p.waitForSelector(".cm", { timeout: 5000 });
  const opcoes = await p.evaluate(() => [...document.querySelectorAll(".cm .cm-item")].map(b => b.textContent));
  const a = await p.evaluate(id => { const x = mkt.ev.porId(id); return { frota: x.frota, semana: x.semana, aberta: mkt.M.aberta(x) }; }, id);
  ok("botão direito numa atividade abre as ações dela ali, sem o ⋯",
    opcoes[0] === "Abrir a ficha" && opcoes.includes("Mais ações…") &&
    opcoes.some(o => o.startsWith("Abrir a frota " + a.frota)) && opcoes.some(o => o.startsWith("Imprimir a folha")) &&
    (!a.aberta || opcoes.includes("Dar baixa")), JSON.stringify(opcoes));
  await p.keyboard.press("Escape");
  ok("Esc fecha o menu", await p.evaluate(() => !document.querySelector(".cm")));

  await linha.locator("td.c-ativ").click({ button: "right" });
  await p.waitForSelector(".cm");
  await p.click('.cm .cm-item:has-text("Abrir a ficha")');
  await p.waitForSelector(".caixa", { timeout: 5000 });
  ok("e a opção funciona: abre a ficha", await p.evaluate(() => !!document.querySelector(".caixa")));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);

  // fora de um item: o básico da tela
  await p.locator("#topo .titulo").click({ button: "right" });
  await p.waitForSelector(".cm");
  const basico = await p.evaluate(() => [...document.querySelectorAll(".cm .cm-item")].map(b => b.textContent));
  ok("fora de um item: voltar, atualizar e ir para as telas",
    basico.some(o => o.startsWith("Voltar")) && basico.includes("Atualizar") && basico.includes("Ir para Hoje"),
    JSON.stringify(basico));
  await p.click('.cm .cm-item:has-text("Ir para Hoje")');
  await p.waitForTimeout(700);
  ok("e Ir para Hoje leva para Hoje", (await p.evaluate(() => location.hash)).startsWith("#/hoje"));

  // campo de texto continua com o menu do navegador
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(700);
  const nativo = await p.evaluate(() => {
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 50 });
    document.querySelector(".filtros input.busca").dispatchEvent(ev);
    return !ev.defaultPrevented && !document.querySelector(".cm");
  });
  ok("em campo de texto o menu do navegador continua (para colar)", nativo);
}

// ── no tablet em pé, os cartões também têm a caixinha ──────────────────────
{
  await p.evaluate(() => { location.hash = "#/programacao?m=tudo"; });
  await p.waitForTimeout(700);
  await p.setViewportSize({ width: 800, height: 1000 });
  await p.waitForTimeout(500);
  const temCaixa = await p.evaluate(() => {
    const c = document.querySelector(".so-cartao .at input.sel-item");
    return !!c && getComputedStyle(document.querySelector(".so-cartao")).display !== "none";
  });
  ok("no tablet em pé, os cartões têm a caixinha de marcar", temCaixa);
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.waitForTimeout(400);
}

// ── fechar a semana: o número registrado não muda depois ───────────────────
{
  const S = Date.now().toString(36).slice(-5).toUpperCase();
  const sem = await p.evaluate(() => mkt.M.semanaAtual());
  const ids = await p.evaluate(async ([s, sem]) => {
    const r = [];
    for (const k of [1, 2]) {
      const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: "F-FECH" + s, atividade: `Fechar ${k}`,
        tipo: "Corretiva", origem: "Programada", oficina: "Interna", ano: sem.ano, semana: sem.semana,
        dia: "Seg", dias: 1 }), { silencioso: true });
      r.push(e.alvo);
    }
    return r;
  }, [S, sem]);
  await p.evaluate(sem => { location.hash = `#/resultados?s=${sem.semana}&a=${sem.ano}`; }, sem);
  await p.waitForSelector(".selo-fechamento", { timeout: 5000 });
  const selo1 = await p.textContent(".selo-fechamento");
  ok("a semana atual aparece em andamento, com o botão de fechar",
    selo1.includes("Semana em andamento") && selo1.includes("Fechar a semana"), selo1.slice(0, 120));
  await p.click('.selo-fechamento button:has-text("Fechar a semana")');
  await p.waitForSelector(".caixa textarea", { timeout: 5000 });
  await p.fill(".caixa textarea", "teste " + S);
  await p.click('.caixa footer button:has-text("Fechar a semana")');
  await p.waitForFunction(sem => !!mkt.ev.fechamentoDe(sem.ano, sem.semana), sem, { timeout: 5000 });
  await p.waitForTimeout(500);
  const reg = await p.evaluate(sem => {
    const f = mkt.ev.fechamentoDe(sem.ano, sem.semana);
    const r = mkt.M.resultados(mkt.ev.lista(), sem.ano, sem.semana);
    return { reg: f.aderencia, vivo: r.aderencia, obs: f.obs, por: f.fechada_por,
      tela: document.querySelector(".grande .g-val").textContent,
      selo: document.querySelector(".selo-fechamento").textContent };
  }, sem);
  ok("fechada: o número registrado é o calculado no momento, com a observação e quem fechou",
    reg.reg === reg.vivo && reg.obs === "teste " + S && reg.por === "Mateus" &&
    reg.selo.includes("Semana fechada") && reg.selo.includes("Fechar de novo"), JSON.stringify(reg));

  await p.evaluate(async ids => {
    for (const id of ids) await mkt.ev.aplicar(mkt.ev.concluir(mkt.ev.porId(id), mkt.M.hoje()));
  }, ids);
  await p.waitForTimeout(700);
  const depoisBaixa = await p.evaluate(sem => ({
    tela: document.querySelector(".grande .g-val").textContent,
    hoje: document.querySelector(".grande .g-hoje")?.textContent || "",
    reg: Math.round(mkt.ev.fechamentoDe(sem.ano, sem.semana).aderencia * 100) + "%",
    vivo: mkt.M.resultados(mkt.ev.lista(), sem.ano, sem.semana).aderencia,
  }), sem);
  ok("dar baixa depois não mexe no número da semana fechada; o de hoje aparece ao lado",
    depoisBaixa.tela === depoisBaixa.reg && depoisBaixa.hoje.includes("hoje o cálculo daria"),
    JSON.stringify(depoisBaixa));
  const linhaTabela = await p.evaluate(sem => [...document.querySelectorAll("table.fechamentos tbody tr")]
    .find(tr => tr.firstChild.textContent.startsWith(`${sem.semana} · `))?.textContent || "", sem);
  ok("e o quadro de fechamento mostra o registrado e quem fechou", linhaTabela.includes("Mateus"), linhaTabela);

  await p.click('.selo-fechamento button:has-text("Fechar de novo")');
  await p.waitForSelector(".caixa input[placeholder='por que fechar de novo']", { timeout: 5000 });
  await p.click('.caixa footer button:has-text("Fechar de novo")');
  await p.waitForTimeout(400);
  const recusou = await p.evaluate(() => document.querySelector(".aviso.ruim, .toast.ruim, .aviso")?.textContent || "");
  ok("fechar de novo sem motivo não grava", /motivo/i.test(recusou) ||
    await p.evaluate(sem => mkt.ev.log.filter(e => e.alvo === mkt.ev.chaveSemana(sem.ano, sem.semana)).length === 1, sem),
    recusou);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);

  // o número apresentado na reunião, digitado — a coluna amarela
  await p.click('.selo-fechamento button:has-text("Fechar de novo")');
  await p.waitForSelector(".caixa input.pct", { timeout: 5000 });
  await p.fill(".caixa input.pct >> nth=0", "84");
  await p.fill(".caixa input.pct >> nth=1", "62,9");
  await p.fill(".caixa input[placeholder='por que fechar de novo']", "número da reunião");
  await p.click('.caixa footer button:has-text("Fechar de novo")');
  await p.waitForFunction(sem => mkt.ev.fechamentoDe(sem.ano, sem.semana).fonte === "digitar", sem, { timeout: 5000 });
  // a tela repinta no quadro seguinte ao lançamento (ev.avisar junta os avisos)
  await p.waitForFunction(() => /84/.test(document.querySelector(".grande .g-val")?.textContent || ""), null, { timeout: 3000 }).catch(() => {});
  const digitado = await p.evaluate(sem => { const f = mkt.ev.fechamentoDe(sem.ano, sem.semana);
    return { a: f.aderencia, c: f.cumprimento, m: f.motivo, tela: document.querySelector(".grande .g-val").textContent }; }, sem);
  ok("digitar o número apresentado registra 84% e 62,9%, com o motivo",
    digitado.a === 0.84 && digitado.c === 0.629 && digitado.m === "número da reunião" && digitado.tela === "84%",
    JSON.stringify(digitado));
}

// ── a rosca: a situação da semana em Resultados ───────────────────────────
{
  await p.evaluate(() => { location.hash = "#/resultados"; });
  await p.waitForTimeout(1200);
  const card = p.locator('.g-card:has(.g-tit:text-is("Situação das atividades da semana"))');
  const fatias = await card.locator(".g-rosca .g-fatia").count();
  const soma = await card.evaluate(c => [...c.querySelectorAll(".g-rl b")].reduce((t, b) => t + Number(b.textContent), 0));
  const centro = await card.evaluate(c => Number((c.querySelector(".g-centro-val") || {}).textContent));
  ok("a situação da semana é uma rosca, e as fatias somam o número do meio", fatias > 0 && soma === centro, `${fatias} fatias · ${soma} × ${centro}`);
  await card.locator(".g-fatia").first().focus();
  await p.waitForTimeout(200);
  ok("a fatia com o foco (teclado) mostra a dica com o valor e o %", /do total/.test(await card.locator(".g-dica").textContent()));
  await card.locator(".g-rl.clicavel").first().click();
  await p.waitForTimeout(800);
  ok("clicar na legenda abre a Programação naquela situação", (await p.evaluate(() => location.hash)).includes("sit="));
  await p.click(".fsit.todas");
  await p.waitForTimeout(300);
}

// ── preventivas: incluir frota, reprogramar com motivo, registro, painel ───
{
  const F = "F-PV" + Date.now().toString(36).slice(-4).toUpperCase();
  const { ref, mes, d1, d2, venc } = await p.evaluate(async () => {
    const { mesDaData } = await import("/js/decisoes.js");
    const ref = mkt.M.hoje();
    const util = (d, n) => { let k = 0; while (k < n) { d = mkt.M.somaDias(d, 1); const w = mkt.M.data(d).getUTCDay(); if (w >= 1 && w <= 5) k++; } return d; };
    return { ref, mes: mesDaData(ref), d1: util(ref, 2), d2: util(ref, 4), venc: mkt.M.somaDias(ref, 20) };
  });
  await p.evaluate(() => { location.hash = "#/preventivas"; });
  await p.waitForTimeout(900);
  await p.click('.cabec button:has-text("+ Incluir frota")');
  await p.waitForSelector(".caixa .form-prev");
  await p.click('.caixa footer button:has-text("Incluir")');
  await p.waitForTimeout(300);
  ok("incluir sem a frota não fecha a caixa", await p.isVisible(".caixa .form-prev"));
  await p.fill('.caixa .form-prev input[placeholder="ex.: F-745"]', F);
  await p.fill('.caixa .form-prev input[placeholder^="ex.: 15 mil"]', "15 mil km");
  await p.fill('.caixa .form-prev input[type=date] >> nth=0', venc);
  await p.click('.caixa footer button:has-text("Incluir")');
  await p.waitForTimeout(900);
  const nova = await p.evaluate(f => {
    const x = mkt.ev.lista("preventiva").find(y => y.frota === f);
    return x && { id: x.id, mes: x.mes, plano: x.plano, vence: x.vence, espera: mkt.M.esperandoQuem(x) };
  }, F);
  ok("+ Incluir frota entra no plano do mês, aguardando a operação",
    !!nova && nova.mes === mes && nova.plano === "15 mil km" && nova.vence === venc && nova.espera === "Operação",
    JSON.stringify(nova));

  // liberada e com parada; depois, reprogramar pela caixa
  await p.evaluate(async ([id, d1]) => {
    const ev = mkt.ev;
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(id, "preventiva"), "agora"), { silencioso: true });
    await ev.aplicar(ev.marcarParada(ev.porId(id, "preventiva"), d1, "Interna"), { silencioso: true });
  }, [nova.id, d1]);
  await p.evaluate(async id => { const pv = await import("/js/tela/preventivas.js"); pv.marcarParada(mkt.ev.porId(id, "preventiva")); }, nova.id);
  await p.waitForSelector(".caixa");
  ok("com a parada marcada, a caixa é de reprogramar", (await p.textContent(".caixa header h2")) === "Reprogramar a parada");
  await p.fill(".caixa input[type=date]", d2);
  await p.click('.caixa footer button:has-text("Reprogramar")');
  await p.waitForTimeout(400);
  const semMotivo = await p.evaluate(id => mkt.ev.porId(id, "preventiva").dia_parada, nova.id);
  ok("mudar o dia sem motivo: a caixa fica aberta, com o dia, e nada grava",
    await p.isVisible(".caixa") && await p.inputValue(".caixa input[type=date]") === d2 && semMotivo === d1, semMotivo);
  await p.fill('.caixa input[placeholder^="ex.: frota em viagem"]', "Frota em viagem");
  await p.click('.caixa footer button:has-text("Reprogramar")');
  await p.waitForTimeout(700);
  const rep = await p.evaluate(id => { const x = mkt.ev.porId(id, "preventiva");
    return { dia: x.dia_parada, n: x.reprog_parada, mot: x.motivo_parada, orig: x.parada_orig }; }, nova.id);
  ok("com o motivo, reprograma, conta 1× e guarda a primeira data",
    rep.dia === d2 && rep.n === 1 && rep.mot === "Frota em viagem" && rep.orig === d1, JSON.stringify(rep));

  // o registro de mudanças
  await p.evaluate(() => { location.hash = "#/preventivas?v=mudancas"; });
  await p.waitForTimeout(900);
  const linhas = await p.evaluate(f => [...document.querySelectorAll(".evento.mudanca")]
    .map(e => e.textContent).filter(t => t.includes(f)), F);
  ok("Mudanças mostra a inclusão e a reprogramação com o motivo",
    linhas.some(t => t.includes("incluiu no plano")) &&
    linhas.some(t => t.includes("reprogramou a parada") && t.includes("Frota em viagem")), JSON.stringify(linhas.slice(0, 4)));
  await p.click('.fsit:has-text("Reprogramações")');
  await p.waitForTimeout(400);
  ok("e o filtro por tipo deixa só as reprogramações", await p.evaluate(() =>
    [...document.querySelectorAll(".evento.mudanca .tipo-mud")].every(c => c.textContent === "Reprogramação")));

  // a ficha conta as reprogramações
  await p.evaluate(async id => { const pv = await import("/js/tela/preventivas.js"); pv.abrirFichaPrev(id, mkt.ctx); }, nova.id);
  await p.waitForSelector(".caixa");
  const ficha = await p.textContent(".caixa");
  ok("a ficha mostra as reprogramações e o histórico", ficha.includes("Reprogramações da parada") && ficha.includes("Frota em viagem"));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);

  // uma liberada sem parada, vencendo logo: vira decisão no Painel, com o botão que programa
  const F2 = F + "B";
  const id2 = await p.evaluate(async ([f, mes, v]) => {
    const ev = mkt.ev;
    const [e] = await ev.aplicar(ev.novaPreventiva({ ...mkt.M.moldePreventiva(), frota: f, mes, plano: "1 ano", vence: v, id: undefined }), { silencioso: true });
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(e.alvo, "preventiva"), "agora"), { silencioso: true });
    return e.alvo;
  }, [F2, mes, await p.evaluate(r => mkt.M.somaDias(r, 3), ref)]);
  await p.evaluate(() => { location.hash = "#/painel"; });
  await p.waitForSelector(".grandes.quatro .grande", { timeout: 5000 });
  ok("o Painel mostra os quatro números de cima", (await p.locator(".grandes.quatro .grande").count()) === 4);
  await p.click('.faixa-sit .fsit:has-text("Preventivas")');
  await p.waitForTimeout(400);
  if (await p.isVisible(".decisoes .ver-mais")) { await p.click(".decisoes .ver-mais"); await p.waitForTimeout(300); }
  ok("e, filtrado em Preventivas, a liberada sem parada está lá (sozinha ou junto das outras)",
    await p.evaluate(f => [...document.querySelectorAll(".decisao .d-tit")].some(t =>
      t.textContent === `Programar a parada da ${f}` || /^Programar a parada de \d+ preventivas liberadas$/.test(t.textContent)), F2));
  await p.click('.faixa-sit .fsit:has-text("Preventivas")');

  // no painel da aba, uma linha por frota, com o botão que programa
  await p.evaluate(() => { location.hash = "#/preventivas?v=painel"; });
  await p.waitForSelector(".decisoes", { timeout: 5000 });
  const linha = p.locator(`.decisao[data-id="${id2}"]`);
  const titulo = await linha.locator(".d-tit").textContent().catch(() => "");
  ok("no painel de preventivas, a liberada e sem parada aparece como urgente",
    titulo === `Programar a parada da ${F2}` && (await linha.getAttribute("class")).includes("n1"), titulo);
  await linha.locator(".d-tit").click({ button: "right" });
  await p.waitForSelector(".cm");
  const menu = await p.evaluate(() => [...document.querySelectorAll(".cm .cm-item")].map(b => b.textContent));
  ok("botão direito na decisão abre o menu da preventiva", menu.includes("Programar a parada") && menu.includes("Abrir a ficha"), JSON.stringify(menu));
  await p.keyboard.press("Escape");
  const botao = linha.locator(".d-acoes button").first();
  const sug = (await botao.textContent()).match(/(\d\d)\/(\d\d)/);
  await botao.click();
  await p.waitForSelector(".caixa");
  const diaNaCaixa = await p.inputValue(".caixa input[type=date]");
  ok("o botão da decisão abre a parada já com a data sugerida",
    !!sug && diaNaCaixa.slice(8, 10) === sug[1] && diaNaCaixa.slice(5, 7) === sug[2], diaNaCaixa);
  await p.click('.caixa footer button:has-text("Marcar")');
  await p.waitForTimeout(900);
  const marcada = await p.evaluate(id => mkt.ev.porId(id, "preventiva").dia_parada, id2);
  ok("e Marcar grava a parada, e a decisão sai da lista",
    marcada === diaNaCaixa && !(await p.locator(`.decisao[data-id="${id2}"] .d-tit:text-is("Programar a parada da ${F2}")`).count()), marcada);
  const doPainel = await p.evaluate(id => {
    const e = [...mkt.ev.log].reverse().find(x => x.alvo === id && x.tipo === "prev_parada");
    const os = mkt.ev.atividadeDaPreventiva(mkt.ev.porId(id, "preventiva"));
    return { via: e && e.dados.via && e.dados.via.decisao, os: os && { semana: os.semana, dia: os.dia, tipo: os.tipo } };
  }, id2);
  ok("a parada lançada pela decisão leva o título dela, para o Registro", doPainel.via === `Programar a parada da ${F2}`,
    JSON.stringify(doPainel));
  ok("e a parada virou a OS preventiva no dia, na Programação",
    !!doPainel.os && doPainel.os.semana != null && !!doPainel.os.dia && doPainel.os.tipo === "Preventiva", JSON.stringify(doPainel));

  // o número de reprogramações leva ao registro filtrado
  await p.locator('.kpis .clicavel:has-text("Reprogra")').click();
  await p.waitForTimeout(500);
  ok("Reprogramações no painel da aba abre as mudanças desse tipo",
    await p.evaluate(() => !!document.querySelector(".evento.mudanca") &&
      [...document.querySelectorAll(".evento.mudanca .tipo-mud")].every(c => c.textContent === "Reprogramação")));
}

// ── preventivas · inspeções: a troca, cada uma com a lista e a conta dela (07/12/2026) ──
{
  const F = "F-IN" + Date.now().toString(36).slice(-4).toUpperCase();
  await p.evaluate(() => { location.hash = "#/preventivas?tipo=preventivas&v=plano&passo="; });
  await p.waitForTimeout(900);
  const antes = await p.evaluate(() => ({ n: document.querySelectorAll(".pv-lin").length,
    pct: document.querySelector(".mes-linha .ml-texto")?.textContent || "" }));
  ok("a aba abre nas preventivas, com a troca Preventivas · Inspeções",
    await p.evaluate(() => document.querySelector('.prev-tipos [data-tipo="prev"]')?.getAttribute("aria-pressed") === "true" &&
      !!document.querySelector('.prev-tipos [data-tipo="insp"]')));
  await p.click('.prev-tipos button[data-tipo="insp"]');
  await p.waitForTimeout(500);
  const vazio = await p.evaluate(() => document.querySelector(".mes-vazio h2")?.textContent || "");
  ok("sem nenhuma inspeção, o mês diz que não há inspeções", /^Ainda não há inspeções em /.test(vazio), vazio);
  await p.click('.cabec button:has-text("+ Incluir frota")');
  await p.waitForSelector(".caixa .form-prev");
  ok("o + Incluir da troca nas inspeções inclui inspeção", (await p.textContent(".caixa header h2")) === "Incluir frota nas inspeções");
  await p.fill('.caixa .form-prev input[placeholder="ex.: F-745"]', F);
  await p.fill('.caixa .form-prev input[placeholder="ex.: semestral"]', "semestral");
  await p.fill('.caixa .form-prev input[inputmode="numeric"]', "777");
  await p.click('.caixa footer button:has-text("Incluir")');
  await p.waitForTimeout(900);
  const depois = await p.evaluate(f => ({
    insp: mkt.ev.lista("inspecao").filter(x => x.frota === f).map(x => [x.plano, x.os, x.inspecao]),
    prev: mkt.ev.lista("preventiva").filter(x => x.frota === f).length,
    linha: [...document.querySelectorAll(".pv-lin")].some(l => l.textContent.includes(f)),
    on: document.querySelector('.prev-tipos [data-tipo="insp"]')?.getAttribute("aria-pressed"),
    conta: document.querySelector('.prev-tipos [data-tipo="insp"] .n-tipo')?.textContent || "",
    titulo: document.querySelector(".prev-filtros .sub")?.textContent || "",
  }), F);
  ok("incluída nas inspeções: na lista delas, fora da lista das preventivas, com a conta na troca",
    JSON.stringify(depois.insp) === JSON.stringify([["semestral", "000777", true]]) && depois.prev === 0 && depois.linha &&
    depois.on === "true" && depois.conta === "1" && /com inspeção em/.test(depois.titulo), JSON.stringify(depois));
  const id = await p.evaluate(f => mkt.ev.lista("inspecao").find(x => x.frota === f).id, F);
  await p.evaluate(async i => { const pv = await import("/js/tela/preventivas.js"); pv.abrirFichaPrev(i, mkt.ctx); }, id);
  await p.waitForSelector(".caixa");
  const ficha = await p.evaluate(() => ({ t: document.querySelector(".caixa header h2")?.textContent || "",
    chip: !!document.querySelector(".caixa .chip.insp"), linhas: [...document.querySelectorAll(".caixa th")].map(x => x.textContent) }));
  ok("a ficha diz que é inspeção", ficha.t.endsWith("· inspeção") && ficha.chip && ficha.linhas.includes("Inspeção"), JSON.stringify(ficha));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  // o Registro chamava a inspeção de "preventiva semestral" e dizia "pôs no plano de preventivas"
  const reg = await p.evaluate(async i => {
    const c = await import("/js/tela/comum.js");
    return mkt.ev.historicoDe(i).map(e => c.descreverEvento(e, true).textContent);
  }, id);
  ok("no Registro, a inspeção se chama inspeção",
    reg.length === 1 && reg[0].includes(`${F} · inspeção semestral — pôs no plano de inspeções de `) && !/preventiva/.test(reg[0]), JSON.stringify(reg));
  await p.click('.prev-tipos button[data-tipo="prev"]');
  await p.waitForTimeout(500);
  const volta = await p.evaluate(f => ({ n: document.querySelectorAll(".pv-lin").length,
    tem: [...document.querySelectorAll(".pv-lin")].some(l => l.textContent.includes(f)),
    pct: document.querySelector(".mes-linha .ml-texto")?.textContent || "" }), F);
  ok("de volta às preventivas: a mesma lista e a mesma conta de antes, sem a inspeção",
    volta.n === antes.n && !volta.tem && volta.pct === antes.pct, JSON.stringify([antes, volta]));
  await p.evaluate(() => { location.hash = "#/preventivas?tipo=inspecoes"; });
  await p.waitForTimeout(700);
  ok("o endereço ?tipo=inspecoes abre direto nas inspeções",
    await p.evaluate(() => document.querySelector('.prev-tipos [data-tipo="insp"]')?.getAttribute("aria-pressed") === "true"));
  await p.evaluate(() => { location.hash = "#/preventivas?tipo=preventivas"; });
  await p.waitForTimeout(500);
}

// ── a preventiva ligada à Programação, os filtros, a frota e o Registro ─────
{
  const F = "F-LG" + Date.now().toString(36).slice(-4).toUpperCase();
  const { mes, dia } = await p.evaluate(async () => {
    const { mesDaData } = await import("/js/decisoes.js");
    const ref = mkt.M.hoje();
    let d = mkt.M.somaDias(ref, 3);
    while ([0, 6].includes(mkt.M.data(d).getUTCDay())) d = mkt.M.somaDias(d, 1);
    return { mes: mesDaData(ref), dia: d };
  });
  // parada marcada antes de a ligação existir: sem a OS no dia
  const idL = await p.evaluate(async ([f, mes, dia]) => {
    const ev = mkt.ev;
    const [e] = await ev.aplicar(ev.novaPreventiva({ ...mkt.M.moldePreventiva(), frota: f, mes, plano: "30 mil km",
      vence: mkt.M.somaDias(dia, 10), id: undefined }), { silencioso: true });
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(e.alvo, "preventiva"), "agora"), { silencioso: true });
    await ev.aplicar({ ...ev.marcarParada(ev.porId(e.alvo, "preventiva"), dia, "Interna"), origem: "vinculo" }, { silencioso: true });
    return e.alvo;
  }, [F, mes, dia]);
  await p.evaluate(() => { location.hash = "#/preventivas?v=plano"; });
  await p.waitForSelector(".faixa-ligar", { timeout: 5000 }).catch(() => {});
  ok("a aba Preventivas avisa o que ainda não conversa com a Programação", await p.isVisible(".faixa-ligar"));
  // seção vazia não pode virar a palavra "null" na tela (append(null) escreve "null")
  const semNull = async () => p.evaluate(() => !/(^|\W)null(\W|$)/.test(document.querySelector("main").innerText));
  ok("nenhum \"null\" solto na aba Preventivas", await semNull());
  await p.click('.faixa-ligar button:has-text("Ver e ligar")');
  await p.waitForSelector(".caixa table");
  const linhaL = await p.evaluate(f => [...document.querySelectorAll(".caixa tbody tr")].map(t => t.textContent)
    .find(t => t.includes(f)) || "", F);
  ok("Ver e ligar mostra, frota por frota, o que vai acontecer", /cria a OS preventiva no dia da parada/.test(linhaL), linhaL);
  await p.click('.caixa footer button:has-text("Ligar")');
  await p.waitForTimeout(900);
  const osL = await p.evaluate(id => { const a = mkt.ev.atividadeDaPreventiva(mkt.ev.porId(id, "preventiva"));
    return a && { semana: a.semana, dia: a.dia }; }, idL);
  ok("e Ligar cria a OS preventiva no dia da parada", !!osL && osL.semana != null && !!osL.dia, JSON.stringify(osL));

  // a ficha da preventiva diz onde ela está na Programação, e leva até lá
  await p.evaluate(async id => { const pv = await import("/js/tela/preventivas.js"); pv.abrirFichaPrev(id, mkt.ctx); }, idL);
  await p.waitForSelector(".caixa");
  ok("a ficha da preventiva mostra a linha Na Programação", (await p.textContent(".caixa")).includes("Na Programação"));
  await p.click('.caixa button:has-text("Abrir na Programação")');
  await p.waitForTimeout(1000);
  const naProg = await p.evaluate(() => ({ hash: location.hash, caixa: !!document.querySelector(".caixa"),
    prev: document.querySelectorAll("tr.lin.prev, .at.prev").length,
    etiquetas: [...document.querySelectorAll(".etiquetas .etiqueta")].map(b => b.textContent) }));
  ok("Abrir na Programação fecha a ficha e abre a semana, com a OS preventiva em destaque",
    !naProg.caixa && /programacao/.test(naProg.hash) && naProg.prev > 0, JSON.stringify(naProg));
  ok("e o filtro da frota aparece como etiqueta", naProg.etiquetas.some(t => t.includes(`Frota: ${F}`)), JSON.stringify(naProg.etiquetas));
  await p.click(".etiquetas .limpar-filtros");
  await p.waitForTimeout(400);
  ok("Limpar filtros tira todos de uma vez", await p.evaluate(() =>
    document.querySelector(".etiquetas").hidden && !document.querySelector(".etiquetas .etiqueta")));

  // a carteira mostra há quanto tempo cada pendência espera
  const idC = await p.evaluate(async f => {
    const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: "Fixar saia lateral da cabine LE",
      tipo: "Corretiva", prioridade: "P1", obs: "[01/09] TOP: saia solta" }), { silencioso: true });
    return e.alvo;
  }, F);
  await p.evaluate(f => { location.hash = "#/programacao?m=carteira&f=" + encodeURIComponent(f); }, F);
  await p.waitForTimeout(900);
  const idade = await p.evaluate(id => {
    const tr = document.querySelector(`tr.lin[data-id="${id}"]`);
    const t = tr && tr.querySelector(".tag.idade");
    return t && { txt: t.textContent, title: t.title, velha: t.classList.contains("velha"), p1: !!tr.querySelector(".tag.p1") };
  }, idC);
  ok("na carteira, a pendência mostra a prioridade e há quantos dias espera, com a fonte da data",
    !!idade && /^há \d+ d$/.test(idade.txt) && idade.velha && idade.p1 && /desde 01\/09\/\d{4} — dia do TOP/.test(idade.title),
    JSON.stringify(idade));
  await p.evaluate(() => { const b = document.querySelector(".etiquetas .limpar-filtros"); if (b) b.click(); });

  // a grade de frotas: o selo da parada
  await p.evaluate(() => { location.hash = "#/frota"; });
  await p.waitForTimeout(800);
  await p.fill(".cabec input.busca-frota", F.slice(2, -1));
  await p.waitForTimeout(400);
  const selos = await p.evaluate(f => {
    const c = [...document.querySelectorAll(".frota-chip")].find(x => x.querySelector("b").textContent === f);
    return c ? [...c.querySelectorAll(".selo")].map(x => x.textContent) : null;
  }, F);
  ok("na grade de frotas, o selo da parada marcada", !!selos && selos.some(t => /^parada \d\d\/\d\d$/.test(t)), JSON.stringify(selos));
  await p.locator(`.grade-frotas .frota-chip:has(b:text-is("${F}"))`).click();
  await p.waitForTimeout(700);
  const ficha = await p.evaluate(() => ({
    resumo: [...document.querySelectorAll(".resumo-frota .r-rot")].map(x => x.textContent),
    secoes: [...document.querySelectorAll("section.secao > h2")].map(h => h.firstChild.textContent),
    idade: !!document.querySelector("#frota-carteira .chip.idade") }));
  ok("a ficha da frota abre com o resumo: a preventiva do mês e a próxima na programação",
    ficha.resumo.some(t => t.startsWith("Preventiva de")) && ficha.resumo.includes("Próxima na programação"), JSON.stringify(ficha));
  ok("nenhum \"null\" solto na ficha da frota", await semNull());
  ok("as preventivas vêm primeiro, e a carteira mostra a idade",
    ficha.secoes[0] === "Preventivas do plano" && ficha.idade, JSON.stringify(ficha));
  await p.click(".resumo-frota button.prev");
  await p.waitForSelector(".caixa", { timeout: 3000 }).catch(() => {});
  ok("o quadro da preventiva abre a ficha dela", await p.isVisible(".caixa") && (await p.textContent(".caixa")).includes(F));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);

  // o Registro: o resumo do dia, o que saiu do Painel, pessoa e período
  await p.evaluate(() => { location.hash = "#/historico"; });
  await p.waitForSelector(".resumo-dia .numeros", { timeout: 5000 });
  const nPainel = await p.evaluate(() => { const c = [...document.querySelectorAll(".resumo-dia .cartao-num")]
    .find(x => x.textContent.includes("pelo Painel")); return c ? Number(c.querySelector(".v").textContent) : -1; });
  ok("o resumo do dia conta o que saiu do Painel hoje", nPainel >= 1, String(nPainel));
  ok("nenhum \"null\" solto no Registro", await semNull());
  await p.locator('.resumo-dia .cartao-num.clicavel:has-text("pelo Painel")').click();
  await p.waitForTimeout(500);
  const doPainelReg = await p.evaluate(() => ({ et: [...document.querySelectorAll(".etiquetas .etiqueta")].map(b => b.textContent),
    linhas: [...document.querySelectorAll(".dia-reg .evento")].map(e => ({ tag: !!e.querySelector(".tag.painel"),
      via: (e.querySelector(".via") || {}).textContent || "" })) }));
  ok("tocar nele filtra: só o que saiu do Painel, com a decisão escrita, e os filtros como etiquetas",
    doPainelReg.linhas.length >= 1 && doPainelReg.linhas.every(l => l.tag && l.via.startsWith("pela decisão:")) &&
    doPainelReg.et.some(t => t.includes("decisão do Painel")) && doPainelReg.et.some(t => t.includes("Dia:")), JSON.stringify(doPainelReg).slice(0, 400));
  await p.click(".etiquetas .limpar-filtros");
  // pessoa, tipo e datas ficam em "Mais filtros"
  if (!await p.isVisible('select[aria-label="Pessoa"]')) await p.click(".mais-filtros summary");
  await p.selectOption('select[aria-label="Pessoa"]', "Mateus");
  await p.click('.segmentos [data-periodo="hoje"]');
  await p.waitForTimeout(400);
  const porPessoa = await p.evaluate(() => ({
    autores: [...new Set([...document.querySelectorAll(".dia-reg .evento .autor")].map(a => a.textContent.replace(" — ", "")))],
    dias: document.querySelectorAll(".dia-reg").length,
    on: (document.querySelector('.segmentos [data-periodo="hoje"]') || {}).className || "" }));
  ok("pessoa e período: só o Mateus, só hoje, num grupo de dia", porPessoa.autores.join() === "Mateus" &&
    porPessoa.dias === 1 && porPessoa.on.includes("on"), JSON.stringify(porPessoa));
  await p.click(".etiquetas .limpar-filtros");
  await p.waitForTimeout(300);
  ok("e Limpar filtros volta para tudo", await p.evaluate(() => !document.querySelector(".etiquetas .etiqueta") &&
    document.querySelector('select[aria-label="Pessoa"]').value === ""));
}

// ── colar inspeção ou TOP: a mensagem vira pendências na carteira ─────────
{
  const num = String(5000 + Date.now() % 4000);
  const F = "F-" + num;
  await p.evaluate(async f => { await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: "Substituir lona de freio do segundo eixo LE",
    tipo: "Corretiva", origem: "Programada" }), { silencioso: true }); }, F);
  await p.evaluate(() => { location.hash = "#/programacao?m=carteira"; });
  await p.waitForTimeout(800);
  await p.click('.cabec button:has-text("Colar inspeção/TOP")');
  await p.waitForSelector(".caixa .colar-texto");
  const msg = [num, "*PENDENCIAS IDENTIFICADAS NA INSPEÇÃO*",
    "- Soldar trincas no lastro dianteiro LD;", "- Substituir lonas de freio do segundo eixo LE;",
    "- Reapertar tirantes folgados;", "- Freio puxando para a direita; ⚠️", "@Fulano enviar para o fornecedor", "psc"].join("\n");
  await p.fill(".caixa .colar-texto", msg);
  await p.waitForTimeout(500);
  const previa = await p.evaluate(() => ({
    frota: document.querySelector(".colar-bloco .colar-frota").value,
    fonte: document.querySelector(".colar-bloco select").value,
    linhas: [...document.querySelectorAll(".colar-tabela tr")].map(tr => ({ txt: tr.querySelector(".colar-item").value,
      on: tr.querySelector("input[type=checkbox]").checked, tags: tr.querySelector(".colar-tags").textContent,
      prio: tr.querySelector("select").value })),
    fora: (document.querySelector(".colar-fora summary") || {}).textContent || "",
    botao: document.querySelector(".caixa footer button.primario").textContent }));
  ok("colar a mensagem: a frota, de inspeção, quatro pendências e a conversa de fora",
    previa.frota === F && previa.fonte === "Inspeção" && previa.linhas.length === 4 && /^3 linhas ficaram de fora/.test(previa.fora), JSON.stringify(previa));
  ok("a que a frota já tem em aberto vem desmarcada, com o aviso; a urgente vem P1",
    !previa.linhas[1].on && /já está na carteira/.test(previa.linhas[1].tags) && previa.linhas[3].prio === "P1" &&
    previa.linhas[0].on && previa.botao === "Lançar 3 na carteira", JSON.stringify(previa.linhas));
  await p.selectOption('.caixa select[aria-label="Prioridade de todas"]', "P2");
  await p.selectOption('.caixa select[aria-label="Oficina de todas"]', "Terceirizada");
  // Enter num campo da prévia não lança
  await p.click(".colar-tabela tr:first-child .colar-item");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(200);
  ok("Enter num campo da prévia não lança tudo", await p.isVisible(".caixa .colar-texto"));
  await p.click('.caixa footer button:has-text("Lançar")');
  await p.waitForTimeout(900);
  const lancadas = await p.evaluate(f => mkt.ev.lista().filter(a => a.frota === f && a.obs && /Inspeção/.test(a.obs))
    .map(a => ({ t: a.atividade, p: a.prioridade, o: a.oficina, obs: a.obs, semana: a.semana })), F);
  ok("Lançar cria as três na carteira: P2 para todas, terceirizada, com o dia da inspeção na observação",
    lancadas.length === 3 && lancadas.every(a => a.p === "P2" && a.o === "Terceirizada" && /^\[\d\d\/\d\d\] Inspeção$/.test(a.obs) && a.semana == null),
    JSON.stringify(lancadas));
  const reg = await p.evaluate(f => { const e = [...mkt.ev.log].reverse().find(x => x.tipo === "criada" && x.dados.frota === f && /colada/.test(x.dados.fonte || ""));
    return e ? e.dados.fonte : ""; }, F);
  ok("e o Registro diz de onde veio", /^Inspeção de \d\d\/\d\d\/\d{4}, colada no site$/.test(reg), reg);

  // o PDF: um PDF de verdade, gerado aqui, com a mesma lista
  const gerador = await p.context().newPage();
  await gerador.setContent(`<pre style="font:14px sans-serif">${num}\nTOP da frota\n- Corrigir iluminação da placa;\n- Fixar para-lama traseiro LE;</pre>`);
  const pdf = await gerador.pdf();
  await gerador.close();
  await p.click('.cabec button:has-text("Colar inspeção/TOP")');
  await p.waitForSelector(".caixa .colar-texto");
  await p.setInputFiles('.caixa input[type=file]', { name: "top.pdf", mimeType: "application/pdf", buffer: pdf });
  await p.waitForSelector(".colar-tabela tr", { timeout: 8000 }).catch(() => {});
  const doPdf = await p.evaluate(() => ({ frota: (document.querySelector(".colar-bloco .colar-frota") || {}).value,
    fonte: (document.querySelector(".colar-bloco select") || {}).value,
    itens: [...document.querySelectorAll(".colar-item")].map(i => i.value) }));
  ok("soltar o PDF: o texto é lido e vira a mesma prévia, como TOP",
    doPdf.frota === F && doPdf.fonte === "TOP" && doPdf.itens.join("|") === "Corrigir iluminação da placa|Fixar para-lama traseiro LE",
    JSON.stringify(doPdf));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  // o Diagnóstico diz quanto do banco o registro ocupa
  await p.evaluate(() => { location.hash = "#/diagnostico"; });
  await p.waitForSelector(".diag-item", { timeout: 8000 }).catch(() => {});
  const espaco = await p.evaluate(() => [...document.querySelectorAll(".diag-item .tit")].map(t => t.textContent)
    .find(t => t.startsWith("Espaço no banco")) || "");
  ok("o Diagnóstico mostra o espaço no banco, contra os 500 MB do plano grátis", /≈ [\d,]+ MB de 500 MB \([\d,]+%\)$/.test(espaco), espaco);
}

// ── programar em lote: à vista, pela data, e no dia da parada ──────────────
{
  const num = String(6000 + Date.now() % 3000);
  const F = "F-" + num;
  const { ids, parada } = await p.evaluate(async f => {
    const ev = mkt.ev, M = mkt.M;
    const ids = [];
    for (const t of ["Trocar lâmpada do farol LD", "Fixar para-choque", "Corrigir vazamento de ar"]) {
      const [e] = await ev.aplicar(ev.criar({ frota: f, atividade: t, tipo: "Corretiva", origem: "Programada" }), { silencioso: true });
      ids.push(e.alvo);
    }
    const { mesDaData } = await import("/js/decisoes.js");
    let d = M.somaDias(M.hoje(), 4);
    while ([0, 6].includes(M.data(d).getUTCDay())) d = M.somaDias(d, 1);
    const [pe] = await ev.aplicar(ev.novaPreventiva({ ...M.moldePreventiva(), frota: f, mes: mesDaData(M.hoje()), plano: "1 ano",
      vence: M.somaDias(d, 10), id: undefined }), { silencioso: true });
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(pe.alvo, "preventiva"), "agora"), { silencioso: true });
    await ev.aplicar(ev.marcarParada(ev.porId(pe.alvo, "preventiva"), d, "Interna"), { silencioso: true });
    return { ids, parada: d };
  }, F);
  const progDe = d => p.evaluate(x => mkt.ev.programacaoDoDia(x), d);

  // Programação: a barra aparece antes de marcar
  await p.evaluate(f => { location.hash = "#/programacao?m=carteira&f=" + encodeURIComponent(f); }, F);
  await p.waitForTimeout(900);
  await p.click(".filtros .programar-varias");
  await p.waitForTimeout(200);
  const barra = await p.evaluate(() => { const b = document.querySelector(".barra-sel");
    return { hidden: b.hidden, txt: b.textContent, prog: b.querySelector("button.primario").disabled }; });
  ok("Programar várias abre a barra antes de marcar, com Marcar todas e o Programar esperando",
    !barra.hidden && /Marque nas caixinhas/.test(barra.txt) && /Marcar todas \(3\)/.test(barra.txt) && barra.prog && !/null/.test(barra.txt),
    JSON.stringify(barra));
  await p.click('.barra-sel button:has-text("Marcar todas")');
  await p.click('.barra-sel button.primario:has-text("Programar")');
  await p.waitForSelector(".caixa .lote-lista");
  await p.click(`.caixa .lote-lista input[data-id="${ids[2]}"]`);
  const alvoDia = await p.evaluate(() => { let d = mkt.M.somaDias(mkt.M.hoje(), 7);
    while ([0, 6].includes(mkt.M.data(d).getUTCDay())) d = mkt.M.somaDias(d, 1); return d; });
  await p.fill('.caixa input[aria-label="Para o dia"]', alvoDia);
  await p.waitForTimeout(150);
  const esperado = await progDe(alvoDia);
  const sync = await p.evaluate(() => ({ sem: document.querySelector('.caixa input[aria-label="Semana"]').value,
    dia: document.querySelector('.caixa select[aria-label="Dia"]').value,
    botao: document.querySelector(".caixa footer button.primario").textContent }));
  ok("na caixa, a data preenche semana e dia, e desmarcar uma da lista tira ela do lote",
    sync.sem === String(esperado.semana) && sync.dia === esperado.dia && sync.botao === "Programar 2", JSON.stringify(sync));
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(900);
  const st = await p.evaluate(ids => ids.map(id => { const a = mkt.ev.porId(id); return [a.semana, a.dia]; }), ids);
  ok("Programar põe as duas no dia escolhido; a desmarcada continua na carteira",
    st[0][0] === esperado.semana && st[0][1] === esperado.dia && st[1][1] === esperado.dia && st[2][0] == null, JSON.stringify(st));
  ok("e a barra fecha", await p.evaluate(() => document.querySelector(".barra-sel").hidden));

  // Frota: a carteira inteira, no dia da parada da preventiva
  await p.evaluate(f => { location.hash = "#/frota?f=" + encodeURIComponent(f); }, F);
  await p.waitForTimeout(900);
  await p.click(".programar-carteira");
  await p.waitForSelector(".caixa .lote-lista", { timeout: 4000 }).catch(() => {});
  const rotParada = await p.evaluate(() => (document.querySelector(".caixa .campo-check") || {}).textContent || "");
  const curta = parada.split("-").reverse().slice(0, 2).join("/");
  ok("na ficha da Frota, Programar a carteira oferece o dia da parada da preventiva", rotParada.includes(curta), rotParada);
  await p.check(".caixa .usar-parada");
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(900);
  const naParada = await progDe(parada);
  const a2 = await p.evaluate(id => { const a = mkt.ev.porId(id); return [a.semana, a.dia]; }, ids[2]);
  ok("marcada a opção, a pendência vai para o dia da parada", a2[0] === naParada.semana && a2[1] === naParada.dia, JSON.stringify([a2, naParada]));

  // Colar inspeção/TOP já programando
  await p.evaluate(() => { location.hash = "#/programacao?m=carteira"; });
  await p.waitForTimeout(700);
  await p.click('.cabec button:has-text("Colar inspeção/TOP")');
  await p.waitForSelector(".caixa .colar-texto");
  await p.fill(".caixa .colar-texto", `${num}\n- Soldar suporte do para-lama LE;\n- Trocar palheta do limpador;`);
  await p.waitForTimeout(400);
  await p.click('.caixa .segmentos [data-destino="programar"]');
  await p.fill('.caixa .colar-quando input[aria-label="Para o dia"]', alvoDia);
  await p.waitForTimeout(150);
  const botaoColar = await p.textContent(".caixa footer button.primario");
  ok("no Colar, a opção Programar pede o dia e muda o botão", botaoColar === "Lançar 2 e programar", botaoColar);
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(900);
  const coladas = await p.evaluate(f => mkt.ev.lista().filter(a => a.frota === f && /Soldar suporte|palheta/.test(a.atividade))
    .map(a => [a.semana, a.dia, a.reprogramacoes]), F);
  ok("Lançar cria as duas já programadas no dia escolhido, sem contar como reprogramação",
    coladas.length === 2 && coladas.every(c => c[0] === esperado.semana && c[1] === esperado.dia && !c[2]), JSON.stringify(coladas));
}

// ── movimentação por categoria ─────────────────────────────────────────────
{
  const F = "F-MC" + Date.now().toString(36).slice(-4).toUpperCase();
  await p.evaluate(() => { location.hash = "#/movimentacoes?vista=lista"; });
  await p.waitForTimeout(800);
  await p.click('.cabec button:has-text("+ Nova")');
  await p.waitForSelector(".caixa .cat-escolha");
  await p.click('.caixa .cat-op[data-cat="top"]');
  const acaoTop = await p.inputValue('.caixa input[placeholder^="ex.: Coletar"]');
  ok("na nova movimentação, escolher a categoria Realizar TOP já preenche o 'O que fazer'", acaoTop === "Realizar TOP", acaoTop);
  await p.click('.caixa .cat-op[data-cat="buscar"]');
  const acaoBuscar = await p.inputValue('.caixa input[placeholder^="ex.: Coletar"]');
  ok("trocar a categoria troca o texto que ela tinha posto", acaoBuscar === "Buscar", acaoBuscar);
  await p.click('.caixa .cat-op[data-cat="top"]');
  await p.fill('.caixa input[placeholder="ex.: F-745"]', F);
  await p.fill('.caixa input[placeholder^="ex.: Cardan"]', "Matriz");
  await p.click('.caixa footer button:has-text("Registrar")');
  await semMandar(p);
  await p.waitForTimeout(500);
  const criada = await p.evaluate(f => { const m = mkt.ev.lista("movimentacao").find(x => x.frota === f);
    return m && { cat: m.categoria, acao: m.acao }; }, F);
  ok("e grava a categoria junto", !!criada && criada.cat === "top" && criada.acao === "Realizar TOP", JSON.stringify(criada));

  // mais duas da mesma frota, de outras categorias
  await p.evaluate(async f => {
    await mkt.ev.aplicar(mkt.ev.pedirMovimentacao({ frota: f, acao: "Coletar", destino: "Cardan Service", categoria: "buscar" }), { silencioso: true });
    await mkt.ev.aplicar(mkt.ev.pedirMovimentacao({ frota: f, acao: "", destino: "Box de lavagem" }), { silencioso: true });
  }, F);
  await p.click('.segmentos .seg-op:has-text("Em aberto")');
  await p.fill(".filtros .busca", F);
  await p.waitForTimeout(500);
  const tela = await p.evaluate(() => ({
    chips: [...document.querySelectorAll(".cat-faixa .cat-fsit")].map(b => b.dataset.cat),
    blocos: [...document.querySelectorAll(".so-tabela tr.cat-bloco")].map(t => t.dataset.cat),
    grupos: [...document.querySelectorAll(".so-cartao .mov-grupo-tit")].map(t => t.dataset.cat) }));
  ok("a lista separa por categoria, na ordem fixa, com o filtro de cada uma (a sem categoria vai pelo texto)",
    tela.chips.join() === "top,lavagem,buscar" && tela.blocos.join() === "top,lavagem,buscar" &&
    tela.grupos.join() === "top,lavagem,buscar", JSON.stringify(tela));
  await p.click('.cat-faixa .cat-fsit[data-cat="buscar"]');
  await p.waitForTimeout(300);
  const soBuscar = await p.evaluate(() => ({ linhas: document.querySelectorAll(".so-tabela tr.lin").length,
    blocos: document.querySelectorAll(".so-tabela tr.cat-bloco").length,
    selo: (document.querySelector(".so-cartao .chip.cat") || {}).textContent || "" }));
  ok("tocar na categoria deixa só ela, e o cartão mostra o selo", soBuscar.linhas === 1 && soBuscar.blocos === 0 &&
    /Buscar no fornecedor/.test(soBuscar.selo), JSON.stringify(soBuscar));
  await p.click('.cat-faixa .fsit.todas');
  await p.fill(".filtros .busca", "");

  // o Para você da operação, separado por categoria
  const paraVoce = await p.evaluate(async f => {
    const mod = await import("/js/tela/operacao.js");
    const div = document.createElement("div");
    const r = await mod.montar(div, mkt.ctx);
    const secs = [...div.querySelectorAll("section.sec-cat")].map(x => ({ cat: x.dataset.cat,
      tem: [...x.querySelectorAll(".at .tit")].some(t => t.textContent.startsWith(f)) }));
    if (r && r.desmontar) r.desmontar();
    return secs;
  }, F);
  const minhas = paraVoce.filter(x => x.tem).map(x => x.cat);
  ok("no Para você, as em aberto vêm em seções por categoria", ["top", "lavagem", "buscar"].every(c => minhas.includes(c)) &&
    paraVoce.map(x => x.cat).indexOf("top") < paraVoce.map(x => x.cat).indexOf("buscar"), JSON.stringify(paraVoce));
}

// ── a agenda das movimentações, e a sequência de etapas ────────────────────
// A Movimentação abre no calendário do mês: cada uma no dia do prazo, e do
// lado o que é de hoje. Lavar e depois levar ao fornecedor é uma sequência:
// duas etapas da mesma frota, cada uma com o seu prazo.
{
  const F = "F-AG" + Date.now().toString(36).slice(-4).toUpperCase();
  const { hoje, depois } = await p.evaluate(() => ({ hoje: mkt.M.hoje(), depois: mkt.M.somaDias(mkt.M.hoje(), 2) }));
  await p.evaluate(() => { location.hash = "#/movimentacoes?vista=agenda"; });
  await p.waitForSelector(".cal .cal-dia", { timeout: 5000 });
  await p.click('.cabec button:has-text("+ Nova")');
  await p.waitForSelector(".caixa .form-mov", { timeout: 5000 });
  await p.fill('.caixa .form-mov input[placeholder="ex.: F-745"]', F);
  await p.click('.caixa .etapa[data-n] .cat-op[data-cat="lavagem"]');
  await p.fill('.caixa .etapa >> nth=0 >> input[placeholder^="ex.: Cardan"]', "Lava-jato");
  await p.fill('.caixa .etapa >> nth=0 >> input[type=date]', hoje);
  await p.click(".caixa .mais-etapa");
  await p.fill('.caixa .etapa >> nth=1 >> input[placeholder^="ex.: Coletar"]', "Levar");
  await p.fill('.caixa .etapa >> nth=1 >> input[placeholder^="ex.: Cardan"]', "Cardan Service");
  await p.fill('.caixa .etapa >> nth=1 >> input[type=date]', depois);
  const previaSeq = await p.textContent(".caixa .previa-mov");
  ok("o formulário com duas etapas mostra as duas, em ordem", /1\. .*Lava-jato/.test(previaSeq) && /2\. .*Levar · Cardan Service/.test(previaSeq), previaSeq);
  await p.click('.caixa footer button:has-text("Registrar")');
  await p.waitForFunction(f => mkt.ev.lista("movimentacao").filter(m => m.frota === f).length === 2, F, { timeout: 5000 });
  await p.waitForSelector(`${MANDAR} .msg-grupo`, { timeout: 5000 });
  const msgSeq = await p.textContent(`${MANDAR} .msg-grupo`);
  const [diaH, diaD] = await p.evaluate(([a, b]) => [mkt.M.diaComSemana(a), mkt.M.diaComSemana(b)], [hoje, depois]);
  ok("a sequência vai numa mensagem só: as etapas numeradas, cada uma com o seu prazo",
    msgSeq.startsWith(`Movimentação · ${F} · 2 etapas\n1. Lavar · Lava-jato — prazo: ${diaH}\n2. Levar · Cardan Service — prazo: ${diaD}`),
    msgSeq);
  await semMandar(p);
  await p.waitForTimeout(500);
  const seq = await p.evaluate(f => mkt.ev.lista("movimentacao").filter(m => m.frota === f).sort((a, b) => a.etapa - b.etapa)
    .map(m => [m.etapa, m.acao || m.destino, m.prometida_para, !!m.roteiro]), F);
  ok("viram duas movimentações da mesma sequência, cada uma com o seu prazo",
    JSON.stringify(seq) === JSON.stringify([[1, "Lavar", hoje, true], [2, "Levar", depois, true]]), JSON.stringify(seq));
  // (30/12/2026) nos dois últimos dias do mês, a 2ª etapa (hoje + 2) cai no mês seguinte — e, se o mês acaba no domingo,
  // o dia dela nem está na grade do mês de hoje. Aí a 2ª se confere no mês dela (o ›), e no fim volta ao mês de hoje.
  // (Os dias do mês vizinho que a grade mostra têm o teste deles, logo abaixo.)
  const outroMes = depois.slice(0, 7) !== hoje.slice(0, 7);
  const lerCal = () => p.evaluate(([f, hoje, depois]) => {
    const no = d => [...document.querySelectorAll(`.cal-dia[data-dia="${d}"] .ev-chip`)].filter(c => c.textContent.includes(f))
      .map(c => c.className.replace("ev-chip ", "") + ":" + c.textContent);
    return { hoje: no(hoje), depois: no(depois),
      rail: [...document.querySelectorAll(".tr-card.dia .ag-item")].filter(i => i.textContent.includes(f)).map(i => i.textContent) };
  }, [F, hoje, depois]);
  const cal = await lerCal();
  if (outroMes) {
    await p.click('.cal-seta[aria-label="Próximo mês"]');
    await p.waitForSelector(`.cal-dia[data-dia="${depois}"]:not(.fora)`, { timeout: 5000 });
    cal.depois = (await lerCal()).depois;
  }
  ok("no calendário, a 1ª etapa vence hoje e a 2ª espera, cada uma no seu dia",
    cal.hoje.length === 1 && /^hoje:/.test(cal.hoje[0]) && /1\/2/.test(cal.hoje[0]) &&
    cal.depois.length === 1 && /^espera:/.test(cal.depois[0]) && /2\/2/.test(cal.depois[0]), JSON.stringify(cal));
  ok("e a de hoje aparece na coluna Hoje, com o botão de concluir", cal.rail.length === 1 && /Concluir/.test(cal.rail[0]), JSON.stringify(cal.rail));
  // tocar no dia da 2ª mostra o dia do lado
  await p.click(`.cal-dia[data-dia="${depois}"] .cal-num`);
  await p.waitForTimeout(300);
  const dia2 = await p.evaluate(f => ({ tit: document.querySelector(".tr-card.dia h2")?.textContent,
    tem: [...document.querySelectorAll(".tr-card.dia .ag-item")].some(i => i.textContent.includes(f) && i.textContent.includes("espera a 1")) }), F);
  ok("tocar num dia mostra o que tem nele, e a etapa diz que espera a anterior", dia2.tit === "Dia selecionado" && dia2.tem, JSON.stringify(dia2));
  // a ficha mostra a sequência
  const id2 = await p.evaluate(f => mkt.ev.lista("movimentacao").find(m => m.frota === f && m.etapa === 2).id, F);
  await p.click(`.cal-dia[data-dia="${depois}"] .ev-chip[data-id="${id2}"]`);
  await p.waitForSelector(".caixa .sequencia", { timeout: 5000 });
  const ficha = await p.evaluate(() => ({ linhas: [...document.querySelectorAll(".caixa .seq-lin")].map(l => l.className.replace("seq-lin", "").trim()),
    aviso: document.querySelector(".caixa .aviso-atraso")?.textContent || "" }));
  ok("a ficha da 2ª etapa mostra a sequência, qual é a da vez e que ela espera a 1ª",
    JSON.stringify(ficha.linhas) === JSON.stringify(["da-vez", "esta"]) && /espera a etapa 1/.test(ficha.aviso), JSON.stringify(ficha));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  if (outroMes) { await p.click(".cal-hoje-b"); await p.waitForTimeout(300); }
  // Lista e Agenda: o mesmo, de dois jeitos
  await p.click('.troca-vista .seg-op[data-vista="lista"]');
  await p.waitForSelector(".so-tabela .grade.mov", { timeout: 5000 });
  ok("o botão Lista troca o calendário pela tabela", await p.evaluate(() => !document.querySelector(".cal") && !!document.querySelector(".grade.mov")));
  await p.click('.troca-vista .seg-op[data-vista="agenda"]');
  await p.waitForTimeout(300);
}

// ── os dias do mês vizinho, na agenda (30/12/2026, pedido do Mateus) ──────
// A primeira e a última linha da grade mostram dias do mês anterior e do seguinte: trazem os prazos deles e abrem do
// lado, como os do mês. A faixa das categorias continua contando só o mês aberto. O teste usa um mês à frente com dias
// de fora nas duas pontas (todos os prazos ficam de hoje em diante: nenhuma atrasada a mais para os outros testes).
{
  const { gradeDoMes, somaMesISO, nomeMesISO } = await import("../js/tela/calendario.js");
  const F = "F-VZ" + Date.now().toString(36).slice(-4).toUpperCase();
  const hoje = await p.evaluate(() => mkt.M.hoje());
  const fimDe = mes => { const [a, m] = mes.split("-").map(Number); return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`; };
  const temAsDuas = mes => { const g = gradeDoMes(mes); return g.de < `${mes}-01` && g.ate > fimDe(mes); };
  let k = 1;
  while (k < 13 && !temAsDuas(somaMesISO(hoje.slice(0, 7), k))) k++;
  const mes = somaMesISO(hoje.slice(0, 7), k);
  const antes = fimDe(somaMesISO(mes, -1)), depois = `${somaMesISO(mes, 1)}-01`, meio = `${mes}-15`;
  const ids = await p.evaluate(async ([f, antes, meio, depois]) => {
    const { ev } = mkt, r = {};
    for (const [k, dia, categoria, destino] of [["antes", antes, "fornecedor", "Cardan Service"], ["meio", meio, "lavagem", "Lava-jato"],
      ["depois", depois, "fornecedor", "Dunas Diesel"]]) {
      const [c] = await ev.aplicar(ev.pedirMovimentacao({ frota: f, acao: "Levar", destino, categoria }), { silencioso: true });
      await ev.aplicar(ev.prometer(ev.porId(c.alvo, "movimentacao"), dia), { silencioso: true });
      r[k] = c.alvo;
    }
    return r;
  }, [F, antes, meio, depois]);
  await p.evaluate(() => { location.hash = "#/movimentacoes?vista=agenda"; });
  await p.waitForSelector(".cal .cal-dia", { timeout: 5000 });
  for (let i = 0; i < k; i++) await p.click('.cal-seta[aria-label="Próximo mês"]');
  await p.waitForSelector(`.cal-dia[data-dia="${mes}-01"]:not(.fora)`, { timeout: 5000 });
  const ler = () => p.evaluate(([f, ids, antes, depois]) => {
    const chip = (d, id) => document.querySelector(`.cal-dia[data-dia="${d}"] .ev-chip[data-id="${id}"]`);
    const c = chip(depois, ids.depois), num = document.querySelector(`.cal-dia[data-dia="${depois}"] .cal-num`);
    return { antes: !!chip(antes, ids.antes), depois: !!c, foraAntes: !!document.querySelector(`.cal-dia.fora[data-dia="${antes}"]`),
      foraDepois: !!document.querySelector(`.cal-dia.fora[data-dia="${depois}"]`), opac: c ? getComputedStyle(c).opacity : "",
      corNum: num ? getComputedStyle(num).color : "", corTexto: getComputedStyle(document.querySelector(".cal-dia:not(.fora):not(.hoje) .cal-num")).color,
      todas: document.querySelector(".cat-faixa .fsit.todas b")?.textContent || "" };
  }, [F, ids, antes, depois]);
  const v = await ler();
  ok("os dias do mês vizinho trazem os prazos deles: o do anterior na primeira linha e o do seguinte na última",
    v.antes && v.depois && v.foraAntes && v.foraDepois, JSON.stringify(v));
  ok("as etiquetas deles com a cor de sempre (sem transparência), e o número do dia mais apagado que o do mês",
    v.opac === "1" && v.corNum && v.corNum !== v.corTexto, JSON.stringify(v));
  ok("a faixa das categorias conta só o mês aberto", v.todas === "1", JSON.stringify(v));
  // tocar no dia do mês seguinte abre ele do lado, sem trocar de mês
  await p.click(`.cal-dia[data-dia="${depois}"] .cal-num`);
  await p.waitForTimeout(300);
  const lado = await p.evaluate(([f, depois]) => ({ tit: document.querySelector(".tr-card.dia h2")?.textContent,
    sel: !!document.querySelector(`.cal-dia.sel[data-dia="${depois}"]`), mes: document.querySelector(".cal-mes")?.textContent,
    tem: [...document.querySelectorAll(".tr-card.dia .ag-item")].some(i => i.textContent.includes(f) && i.textContent.includes("Dunas")) }), [F, depois]);
  ok("tocar no dia do mês seguinte mostra o que vence nele, do lado, e o calendário fica no mês",
    lado.tit === "Dia selecionado" && lado.sel && lado.tem && lado.mes === nomeMesISO(mes), JSON.stringify(lado));
  // a categoria escolhida vale também para os dias de fora
  await p.click('.cat-faixa .cat-fsit[data-cat="lavagem"]');
  await p.waitForTimeout(300);
  const soLav = await ler();
  ok("e a categoria escolhida vale também para eles", !soLav.antes && !soLav.depois, JSON.stringify(soLav));
  await p.click('.cat-faixa .fsit.todas');
  await p.click(".cal-hoje-b");
  await p.waitForTimeout(300);
}

// ── designar o executante num toque, e em lote ─────────────────────────────
{
  const F = "F-EX" + Date.now().toString(36).slice(-4).toUpperCase();
  const ids = await p.evaluate(async f => {
    const r = [];
    for (const t of ["Trocar lâmpada da placa", "Fixar para-lama LD", "Revisar buzina"]) {
      const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: t, tipo: "Corretiva", origem: "Programada" }), { silencioso: true });
      r.push(e.alvo);
    }
    return r;
  }, F);
  await p.evaluate(f => { location.hash = "#/programacao?m=carteira&f=" + encodeURIComponent(f); }, F);
  await p.waitForTimeout(900);
  const vazio = await p.textContent(`.so-tabela tr.lin[data-id="${ids[0]}"] td.c-quem .quem-btn`);
  ok("sem executante, a coluna mostra '+ executante' para tocar", vazio === "+ executante", vazio);
  await p.click(`.so-tabela tr.lin[data-id="${ids[0]}"] td.c-quem .quem-btn`);
  await p.waitForSelector(".caixa .quem-escolha");
  const NOME = "Adilton-" + Date.now().toString(36).slice(-3);
  await p.fill('.caixa input[placeholder^="outro nome"]', NOME);
  await p.keyboard.press("Enter");
  await p.waitForTimeout(200);
  const aberta = await p.evaluate(n => ({ caixa: !!document.querySelector(".caixa"),
    chip: [...document.querySelectorAll(".caixa .quem-op.on")].map(b => b.textContent).includes(n) }), NOME);
  ok("um nome novo + Enter entra na lista, marcado, sem fechar a caixa", aberta.caixa && aberta.chip, JSON.stringify(aberta));
  await p.click('.caixa footer button:has-text("Salvar")');
  await p.waitForTimeout(700);
  const e1 = await p.evaluate(id => mkt.ev.porId(id).executantes, ids[0]);
  ok("Salvar designa o executante, e a linha não abre a ficha por engano", JSON.stringify(e1) === JSON.stringify([NOME]) &&
    !(await p.isVisible(".caixa")), JSON.stringify(e1));
  // o nome já usado aparece como botão para a próxima
  await p.click(`.so-tabela tr.lin[data-id="${ids[1]}"] td.c-quem .quem-btn`);
  await p.waitForSelector(".caixa .quem-escolha");
  await p.click(`.caixa .quem-op:text-is("${NOME}")`);
  await p.click('.caixa footer button:has-text("Salvar")');
  await p.waitForTimeout(700);
  ok("na próxima, o nome já está nos botões: um toque e salvar",
    JSON.stringify(await p.evaluate(id => mkt.ev.porId(id).executantes, ids[1])) === JSON.stringify([NOME]));
  // em lote: marcar as três e somar um segundo nome
  await p.click(".filtros .programar-varias");
  await p.click('.barra-sel button:has-text("Marcar todas")');
  await p.click('.barra-sel button:has-text("Executante")');
  await p.waitForSelector(".caixa .quem-escolha");
  await p.fill('.caixa input[placeholder^="outro nome"]', "Gabriel");
  await p.keyboard.press("Enter");
  // o que todas já tinham em comum não vem marcado (a terceira não tinha ninguém)
  await p.click('.caixa .segmentos [data-modo="somar"]');
  await p.click('.caixa footer button:has-text("Salvar")');
  await p.waitForTimeout(800);
  const lote = await p.evaluate(ids => ids.map(id => mkt.ev.porId(id).executantes), ids);
  ok("em lote, 'Somar aos que já têm' põe o Gabriel em todas sem tirar ninguém",
    JSON.stringify(lote) === JSON.stringify([[NOME, "Gabriel"], [NOME, "Gabriel"], ["Gabriel"]]), JSON.stringify(lote));
  ok("e o registro guarda o antes e o depois", await p.evaluate(id => {
    const e = [...mkt.ev.log].reverse().find(x => x.alvo === id && x.tipo === "editada");
    return !!e && JSON.stringify(e.dados.de.executantes) === "[]" && JSON.stringify(e.dados.para.executantes) === '["Gabriel"]';
  }, ids[2]));
  await p.evaluate(() => { const b = document.querySelector(".etiquetas .limpar-filtros"); if (b) b.click(); });
}

// ── o quadro da Semana: arrastar e soltar ─────────────────────────────────
{
  const F = "F-QD" + Date.now().toString(36).slice(-4).toUpperCase();
  const [id1, id2] = await p.evaluate(async f => {
    const r = [];
    for (const t of ["Trocar retrovisor LE", "Regular freio de estacionamento"]) {
      const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: t, tipo: "Corretiva", origem: "Programada" }), { silencioso: true });
      r.push(e.alvo);
    }
    return r;
  }, F);
  await p.evaluate(() => { location.hash = "#/semana?v=quadro"; });
  await p.waitForSelector(".quadro");
  await p.evaluate(() => window.scrollTo(0, 0));
  // O quadro pode repintar logo depois de abrir; digitada num quadro que saiu
  // da tela, a busca se perdia. Digita de novo até ela ficar.
  for (let i = 0; i < 3; i++) {
    await p.fill(".q-busca", F);
    await p.waitForTimeout(300);
    if ((await p.inputValue(".q-busca")) === F && await p.locator(`.q-origem .q-cartao[data-id="${id1}"]`).count()) break;
  }
  const naOrigem = await p.evaluate(() => ({ busca: (document.querySelector(".q-busca") || {}).value,
    cartoes: [...document.querySelectorAll(".q-origem .q-cartao")].map(c => c.dataset.id),
    nada: (document.querySelector(".q-origem .nada") || {}).textContent || "", caixa: !!document.querySelector(".caixa") }));
  ok("o quadro abre com a carteira à esquerda, e a busca acha a frota",
    naOrigem.cartoes.length === 2 && naOrigem.cartoes.includes(id1), JSON.stringify({ ...naOrigem, F, id1 }));
  await p.locator(`.q-origem .q-cartao[data-id="${id1}"]`).dragTo(p.locator('.q-dia[data-dia="Qua"]'));
  await p.waitForTimeout(600);
  const a1 = await p.evaluate(id => { const a = mkt.ev.porId(id); const e = [...mkt.ev.log].reverse().find(x => x.alvo === id);
    return { dia: a.dia, semana: a.semana, tipo: e.tipo, caixa: !!document.querySelector(".caixa") }; }, id1);
  ok("da carteira para Qua: programa na hora, sem pedir motivo",
    a1.dia === "Qua" && a1.semana != null && a1.tipo === "programada" && !a1.caixa, JSON.stringify(a1));
  ok("a busca continua digitada depois de repintar", (await p.inputValue(".q-busca")) === F);
  await p.locator(`.q-dia[data-dia="Qua"] .q-cartao[data-id="${id1}"]`).dragTo(p.locator('.q-dia[data-dia="Sex"]'));
  await p.waitForSelector(".caixa input");
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(250);
  ok("mudar de dia sem motivo não passa", await p.isVisible(".caixa") &&
    (await p.evaluate(id => mkt.ev.porId(id).dia, id1)) === "Qua");
  await p.fill(".caixa input", "peça chegou na sexta");
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(600);
  const a2 = await p.evaluate(id => { const a = mkt.ev.porId(id); const e = [...mkt.ev.log].reverse().find(x => x.alvo === id);
    return { dia: a.dia, tipo: e.tipo, motivo: e.motivo, de: e.dados.de.dia }; }, id1);
  ok("de Qua para Sex: reprogramação com o motivo e o antes no registro",
    a2.dia === "Sex" && a2.tipo === "reprogramada" && a2.motivo === "peça chegou na sexta" && a2.de === "Qua", JSON.stringify(a2));
  await p.locator(`.q-dia[data-dia="Sex"] .q-cartao[data-id="${id1}"]`).dragTo(p.locator('.q-dia[data-dia="Seg"]'));
  await p.waitForSelector(".caixa input");
  await p.click('.caixa footer button:has-text("Cancelar")');
  await p.waitForTimeout(300);
  ok("desistir do motivo deixa onde estava", (await p.evaluate(id => mkt.ev.porId(id).dia, id1)) === "Sex");
  await p.locator(`.q-dia[data-dia="Sex"] .q-cartao[data-id="${id1}"]`).dragTo(p.locator(".q-origem"));
  await p.waitForSelector(".caixa input");
  await p.fill(".caixa input", "volta para a carteira");
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(600);
  ok("soltar na coluna da esquerda tira da programação",
    (await p.evaluate(id => mkt.ev.porId(id).semana, id1)) == null &&
    await p.locator(`.q-origem .q-cartao[data-id="${id1}"]`).count() === 1);
  await p.evaluate(async id => {
    const { ano, semana } = mkt.M.semanaAtual();
    await mkt.ev.aplicar(mkt.ev.reprogramar(mkt.ev.porId(id), { ano, semana, dia: "Ter", dias: 1, hh: 0 }), { silencioso: true });
    await mkt.ev.aplicar(mkt.ev.concluir(mkt.ev.porId(id), mkt.M.hoje()), { silencioso: true });
  }, id2);
  await p.waitForTimeout(500);
  const feito = await p.evaluate(id => {
    const c = document.querySelector(`.q-dia[data-dia="Ter"] .q-cartao[data-id="${id}"]`);
    return c && { arrasta: c.getAttribute("draggable"), feito: c.classList.contains("feito") };
  }, id2);
  ok("a concluída aparece no dia, apagada, e não arrasta", !!feito && feito.feito && feito.arrasta !== "true", JSON.stringify(feito));
  await p.setViewportSize({ width: 390, height: 800 });
  await p.evaluate(() => { location.hash = "#/hoje"; });
  await p.waitForTimeout(300);
  await p.evaluate(() => { location.hash = "#/semana?v=quadro"; });
  await p.waitForTimeout(700);
  ok("no celular a Semana fica em lista, sem quadro", !(await p.locator(".quadro").count()) &&
    !(await p.isVisible('.segmentos.so-largo')));
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.evaluate(() => { location.hash = "#/semana?v=lista"; });
  await p.waitForTimeout(400);
}

// ── OS na atividade já concluída ──────────────────────────────────────────
{
  const F = "F-OC" + Date.now().toString(36).slice(-4).toUpperCase();
  const OSA = String(300000 + Date.now() % 600000), OSB = String(Number(OSA) + 7);
  const [ida, idb] = await p.evaluate(async f => {
    const r = [];
    for (const t of ["Trocar lâmpada do baú", "Fixar tampa da bateria"]) {
      const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: t, tipo: "Corretiva", origem: "Programada" }), { silencioso: true });
      await mkt.ev.aplicar(mkt.ev.concluir(mkt.ev.porId(e.alvo), mkt.M.hoje()), { silencioso: true });
      r.push(e.alvo);
    }
    location.hash = "#/programacao?m=tudo&os=sem";
    return r;
  }, F);
  await p.waitForTimeout(800);
  await p.fill(".filtros .busca", F);
  await p.waitForTimeout(500);
  ok("o filtro 'sem OS' mostra também as concluídas, com o campo para digitar",
    await p.locator(`.so-tabela input.os-in[data-id="${ida}"]`).count() === 1 &&
    await p.locator(`.so-tabela input.os-in[data-id="${idb}"]`).count() === 1);
  await p.click(`.so-tabela input.os-in[data-id="${ida}"]`);
  await p.keyboard.type(OSA);
  await p.keyboard.press("Enter");
  await p.waitForFunction(id => mkt.ev.porId(id).os, ida, { timeout: 5000 }).catch(() => {});
  const a = await p.evaluate(id => { const x = mkt.ev.porId(id); return { os: x.os, feita: mkt.M.feita(x) }; }, ida);
  ok("a concluída ganha a OS e continua concluída", a.os === OSA && a.feita, JSON.stringify(a));
  await p.evaluate(async id => { const c = await import("/js/tela/comum.js"); c.abrirFicha(id, mkt.ctx); }, idb);
  await p.waitForSelector('.caixa footer button:has-text("Anotar a OS")');
  await p.click('.caixa footer button:has-text("Anotar a OS")');
  await p.waitForSelector('.caixa input[placeholder="ex.: 022475"]');
  await p.fill('.caixa input[placeholder="ex.: 022475"]', OSB);
  await p.click('.caixa footer button:has-text("Gravar")');
  await p.waitForTimeout(700);
  ok("pela ficha (o caminho do celular), Anotar a OS grava na concluída",
    (await p.evaluate(id => mkt.ev.porId(id).os, idb)) === OSB);
  await p.evaluate(() => { document.querySelectorAll(".caixa .x").forEach(b => b.click()); });
  await p.evaluate(() => { const b = document.querySelector(".etiquetas .limpar-filtros"); if (b) b.click(); });
  await p.waitForTimeout(300);
}

// ── Preventivas: o que tem pra fazer, numa olhada ──────────────────────────
{
  const F = "F-PF" + Date.now().toString(36).slice(-4).toUpperCase();
  const OSP = String(400000 + Date.now() % 500000);
  const { ids } = await p.evaluate(async f => {
    const { mesDaData } = await import("/js/decisoes.js");
    const ev = mkt.ev, ref = mkt.M.hoje(), mes = mesDaData(ref);
    const nova = async (plano, vence) => (await ev.aplicar(ev.novaPreventiva({ ...mkt.M.moldePreventiva(), frota: f, mes, plano,
      vence, id: undefined }), { silencioso: true }))[0].alvo;
    const lib = await nova("1 ano", mkt.M.somaDias(ref, 9));
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(lib, "preventiva"), "agora"), { silencioso: true });
    const sem = await nova("15 mil km", mkt.M.somaDias(ref, 12));
    return { ids: { lib, sem }, mes };
  }, F);
  await p.evaluate(() => { location.hash = "#/preventivas?v=plano&passo="; });
  await p.waitForSelector(".passos");
  await p.fill(".filtros .busca", F);
  await p.waitForTimeout(500);
  const filas = await p.evaluate(ids => ({
    programar: !!document.querySelector(`.pv-lin[data-passo="parada"][data-id="${ids.lib}"]`),
    liberar: !!document.querySelector(`.pv-lin[data-passo="liberar"][data-id="${ids.sem}"]`),
    botao: (document.querySelector(`.pv-lin[data-id="${ids.lib}"] button.passo-b`) || {}).textContent || "",
    trilha: (document.querySelector(`.pv-lin[data-id="${ids.lib}"] .trilha`) || {}).title || "",
    contaParada: (document.querySelector('.passo-c[data-passo="parada"] .pc-v') || {}).textContent || "",
    semNull: !/(^|\W)null(\W|$)/.test(document.querySelector("main").innerText),
  }), ids);
  ok("a liberada fica no passo 2 (Parada) e a sem liberação no passo 1 (Liberação)",
    filas.programar && filas.liberar && filas.trilha === "passo 2 de 4: Parada", JSON.stringify(filas));
  ok("o botão do passo já diz a data sugerida para a parada", /^Marcar \d\d\/\d\d$/.test(filas.botao), filas.botao);
  ok("nenhum \"null\" solto na lista do mês", filas.semNull);
  // o cartão do passo filtra a lista
  await p.click('.passo-c[data-passo="liberar"]');
  await p.waitForTimeout(300);
  const soLib = await p.evaluate(ids => ({ lib: !!document.querySelector(`.pv-lin[data-id="${ids.lib}"]`),
    sem: !!document.querySelector(`.pv-lin[data-id="${ids.sem}"]`) }), ids);
  ok("tocar no passo Liberação deixa só as que esperam a operação", !soLib.lib && soLib.sem, JSON.stringify(soLib));
  await p.click('.passo-c[data-passo="liberar"]');
  await p.waitForTimeout(300);
  await p.click(`.pv-lin[data-id="${ids.lib}"] button.passo-b`);
  await p.waitForSelector(".caixa input[type=date]");
  const sugerida = await p.inputValue(".caixa input[type=date]");
  ok("e abre a caixa da parada com essa data preenchida", sugerida && filas.botao.endsWith(sugerida.slice(8, 10) + "/" + sugerida.slice(5, 7)),
    sugerida);
  await p.click('.caixa footer button:has-text("Cancelar")');
  await p.waitForTimeout(300);
  // a ficha: o passo a passo com as datas, e a OS se digita nela
  await p.evaluate(async id => { const pv = await import("/js/tela/preventivas.js"); pv.abrirFichaPrev(id, mkt.ctx); }, ids.lib);
  await p.waitForSelector(".caixa .passo-a-passo");
  const fichaPasso = await p.evaluate(() => ({
    passos: [...document.querySelectorAll(".caixa .passo-a-passo li")].map(li => li.className + ":" + li.querySelector("b").textContent),
    falta: (document.querySelector(".caixa .fp-falta") || {}).textContent || "",
    primeiro: (document.querySelector(".caixa footer button") || {}).textContent || "" }));
  ok("a ficha mostra o passo a passo, o que falta e o botão do próximo passo primeiro",
    fichaPasso.passos.join() === "feito:Liberação,agora:Parada,:Chegada,:Baixa" && /falta marcar o dia da parada/.test(fichaPasso.falta) &&
    fichaPasso.primeiro === "Marcar parada", JSON.stringify(fichaPasso));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await p.evaluate(async id => { const pv = await import("/js/tela/preventivas.js"); pv.abrirFichaPrev(id, mkt.ctx); }, ids.sem);
  await p.waitForSelector(`.caixa input.os-in[data-id="${ids.sem}"]`);
  await p.click(`.caixa input.os-in[data-id="${ids.sem}"]`);
  await p.keyboard.type(OSP);
  await p.keyboard.press("Enter");
  await p.waitForFunction(id => mkt.ev.porId(id, "preventiva").os, ids.sem, { timeout: 5000 }).catch(() => {});
  ok("a OS da preventiva se digita na ficha, com Enter",
    (await p.evaluate(id => mkt.ev.porId(id, "preventiva").os, ids.sem)) === OSP);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await p.fill(".filtros .busca", "");
  await p.waitForTimeout(300);
}

// ── Preventivas: o Plano mostra as datas, as mudanças com o porquê, e fecha a OS ──
{
  const F = "F-PL" + Date.now().toString(36).slice(-4).toUpperCase();
  const ref = await p.evaluate(() => mkt.M.hoje());
  const id = await p.evaluate(async f => {
    const { mesDaData } = await import("/js/decisoes.js");
    const ev = mkt.ev, M = mkt.M, ref = M.hoje();
    const [c] = await ev.aplicar(ev.novaPreventiva({ ...M.moldePreventiva(), frota: f, mes: mesDaData(ref), plano: "1 ano",
      vence: M.somaDias(ref, 20), id: undefined }), { silencioso: true });
    const pv = () => ev.porId(c.alvo, "preventiva");
    await ev.aplicar(ev.informarDisponibilidade(pv(), "agora"), { silencioso: true });
    await ev.aplicar(ev.informarDisponibilidade(pv(), M.somaDias(ref, 2), "Frota em viagem — volta quinta"), { silencioso: true });
    await ev.aplicar(ev.marcarParada(pv(), M.somaDias(ref, 3), "Interna"), { silencioso: true });
    await ev.aplicar(ev.marcarParada(pv(), M.somaDias(ref, 5), "Interna", "Oficina cheia na data"), { silencioso: true });
    return c.alvo;
  }, F);
  await p.evaluate(() => { location.hash = "#/preventivas"; });
  await p.waitForSelector(".passos");
  await p.fill(".filtros .busca", F);
  await p.waitForTimeout(400);
  const linha = await p.evaluate(id => {
    const l = document.querySelector(`.pv-lin[data-id="${id}"]`);
    // as vistas ficam no alto (.cabec); a troca Preventivas · Inspeções (07/12/2026) fica na barra de filtros
    return { vista: document.querySelector(".cabec .segmentos .seg-op.on")?.dataset.v, opcoes: [...document.querySelectorAll(".cabec .segmentos .seg-op")].map(b => b.textContent),
      datas: l?.querySelector(".pv-datas")?.textContent || "", muds: l?.querySelector(".pv-muds")?.textContent || "",
      dica: l?.querySelector(".pv-mud")?.title || "" };
  }, id);
  ok("o Plano voltou a ser a vista de entrada, e a Planilha saiu", linha.vista === "plano" &&
    linha.opcoes.join() === "Plano,Calendário,Painel,Mudanças", JSON.stringify(linha));
  ok("a linha mostra as datas dos passos já dados", /liberação \d\d\/\d\d/.test(linha.datas) && /parada \d\d\/\d\d/.test(linha.datas), linha.datas);
  ok("e as mudanças com o porquê: a reprogramação da parada e a da liberação",
    /↻ 1× parada \(era \d\d\/\d\d\) · Oficina cheia na data/.test(linha.muds) && /↻ 1× liberação · Frota em viagem/.test(linha.muds), linha.muds);
  ok("passar o mouse mostra de que dia para que dia mudou", /reprogramou a parada: \d\d\/\d\d → \d\d\/\d\d — Oficina cheia/.test(linha.dica), linha.dica);
  // realizada: o próximo botão é o de fechar a OS
  await p.evaluate(async id => { const ev = mkt.ev; await ev.aplicar(ev.registrarEntrega(ev.porId(id, "preventiva"), mkt.M.hoje()), { silencioso: true });
    await ev.aplicar(ev.preventivaFeita(ev.porId(id, "preventiva"), mkt.M.hoje(), "045678"), { silencioso: true }); }, id);
  await p.waitForTimeout(400);
  const feita = await p.evaluate(id => ({ txt: document.querySelector(`.pv-lin[data-id="${id}"] .pv-txt`)?.textContent || "",
    b: document.querySelector(`.pv-lin[data-id="${id}"] button.passo-b`)?.textContent || "" }), id);
  ok("realizada, a linha diz que a OS falta fechar e oferece o botão", /OS a fechar/.test(feita.txt) && feita.b === "Fechar OS", JSON.stringify(feita));
  await p.click(`.pv-lin[data-id="${id}"] button.passo-b`);
  await p.waitForSelector(".caixa input[type=date]");
  await p.click('.caixa footer button:has-text("Gravar")');
  await p.waitForTimeout(600);
  const fech = await p.evaluate(id => ({ x: mkt.ev.porId(id, "preventiva").fechada_em,
    txt: document.querySelector(`.pv-lin[data-id="${id}"] .pv-txt`)?.textContent || "",
    b: !!document.querySelector(`.pv-lin[data-id="${id}"] button.passo-b`) }), id);
  ok("fechada, a linha mostra o dia e o botão sai", fech.x === ref && /OS fechada \d\d\/\d\d/.test(fech.txt) && !fech.b, JSON.stringify(fech));
  // o Excel do mês
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 8000 }), p.click('.filtros button:has-text("Baixar Excel")')]);
  ok("o Excel do mês sai pelo botão da barra", /^Preventivas .+\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  // o endereço antigo da planilha cai no Plano
  await p.evaluate(() => { location.hash = "#/avaliacao"; });
  await p.waitForTimeout(300);
  await p.evaluate(() => { location.hash = "#/preventivas?v=planilha"; });
  await p.waitForSelector(".passos");
  ok("o endereço antigo ?v=planilha abre o Plano", await p.evaluate(() => document.querySelector(".cabec .segmentos .seg-op.on")?.dataset.v === "plano"));
  await p.fill(".filtros .busca", "");
  await p.waitForTimeout(300);
}

// ── Preventivas: o que está liberado agora, várias de uma vez, e o "Já realizada" ──
{
  const F = "F-LT" + Date.now().toString(36).slice(-4).toUpperCase();
  const ids = await p.evaluate(async f => {
    const { mesDaData } = await import("/js/decisoes.js");
    const ev = mkt.ev, M = mkt.M, ref = M.hoje();
    const cs = await ev.aplicar(["A", "B", "C", "D"].map(x => ev.novaPreventiva({ ...M.moldePreventiva(), frota: f + x,
      mes: mesDaData(ref), plano: "1 ano", vence: M.somaDias(ref, 20), id: undefined })), { silencioso: true });
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(cs[0].alvo, "preventiva"), "agora"), { silencioso: true });
    return cs.map(c => c.alvo);
  }, F);
  const pv = () => p.evaluate(ids => ids.map(id => { const x = mkt.ev.porId(id, "preventiva"); return { passo: mkt.M.passoPreventiva(x), livre: mkt.M.liberadaAgora(x), dia: x.realizada_em, os: x.os }; }), ids);
  await p.evaluate(() => { location.hash = "#/preventivas"; });
  await p.waitForSelector(".passos");
  await p.fill(".filtros .busca", F);
  await p.waitForTimeout(400);
  ok("o quadro tem o cartão Liberadas agora, com quantas", (await p.textContent('.passo-c[data-passo="livre"] .pc-v')) === "1");
  await p.click('.passo-c[data-passo="livre"]');
  await p.waitForTimeout(300);
  const livre = await p.evaluate(() => ({ linhas: [...document.querySelectorAll(".pv-lin")].map(l => l.dataset.id),
    etiqueta: !!document.querySelector(".pv-lin .pv-livre"), explica: document.querySelector(".passo-explica.livre")?.textContent || "" }));
  ok("tocar nele mostra só as liberadas, com a etiqueta", livre.linhas.join() === ids[0] && livre.etiqueta && /Liberadas agora/.test(livre.explica), JSON.stringify(livre));
  await p.click('.passo-c[data-passo="livre"]');           // de novo: volta a Todas
  await p.waitForTimeout(300);
  ok("cada linha aberta tem o atalho Já realizada", (await p.locator(".pv-lin button.ja-feita").count()) === 4);
  // marcar duas e liberar de uma vez
  await p.check(`.pv-lin[data-id="${ids[1]}"] input.sel-item`);
  await p.check(`.pv-lin[data-id="${ids[2]}"] input.sel-item`);
  const barra = await p.evaluate(() => ({ txt: document.querySelector(".pv-barra")?.textContent || "", vis: !document.querySelector(".pv-barra")?.hidden,
    lotes: [...document.querySelectorAll(".pv-barra [data-lote]")].map(b => b.dataset.lote) }));
  ok("marcadas, aparece a barra com os lançamentos que servem", barra.vis && /2 marcadas/.test(barra.txt) &&
    barra.lotes.join() === "liberar,parada,chegou,feita", JSON.stringify(barra));
  await p.click('.pv-barra [data-lote="liberar"]');
  await p.waitForSelector(".caixa .lote-prev");
  ok("a caixa da liberação lista as duas", (await p.locator(".caixa .lote-prev li").count()) === 2);
  await p.click('.caixa footer button:has-text("Informar")');
  await p.waitForTimeout(600);
  let r = await pv();
  ok("Informar libera as duas de uma vez, e a barra some", r[1].livre && r[2].livre && !r[3].livre &&
    await p.evaluate(() => !!document.querySelector(".pv-barra")?.hidden || !document.querySelector(".pv-barra")), JSON.stringify(r));
  // as três liberadas: Marcar as 3 no grupo e dar a baixa nas três, uma com OS
  await p.click('.pv-grupo[data-passo="parada"] .marcar-g');
  await p.waitForTimeout(200);
  ok("Marcar as N do grupo marca o passo inteiro", (await p.locator(".pv-lin.marcada").count()) === 3);
  await p.click('.pv-barra [data-lote="feita"]');
  await p.waitForSelector(".caixa .lote-prev");
  const ontem = await p.evaluate(() => mkt.M.somaDias(mkt.M.hoje(), -1));
  await p.fill('.caixa input[aria-label="Mesma data para todas"]', ontem);
  await p.fill(`.caixa input[aria-label="OS (${F}A)"]`, "7788");
  await p.click(".caixa footer button.primario");
  await p.waitForTimeout(600);
  r = await pv();
  ok("Já realizada em lote: as três vão para Realizadas no dia escolhido, com a OS de quem tem",
    r.slice(0, 3).every(x => x.passo === "feita" && x.dia === ontem) && r[0].os === "007788" && r[1].os === "", JSON.stringify(r));
  // a que sobrou: o atalho da linha diz o que pula, e o ⋯ tem as opções novas
  await p.click(`.pv-lin[data-id="${ids[3]}"] button.ja-feita`);
  await p.waitForSelector(".caixa");
  const cx = (await p.textContent(".caixa .corpo")).replace(/\s+/g, " ");
  ok("o Já realizada da linha avisa os passos que ficam em branco", /Os passos que faltavam \(liberação, parada, chegada\) ficam em branco/.test(cx), cx);
  ok("e não deixa escolher dia depois de hoje", (await p.getAttribute(".caixa input[type=date]", "max")) === await p.evaluate(() => mkt.M.hoje()));
  await p.keyboard.press("Escape");
  await p.click(`.pv-lin[data-id="${ids[3]}"] button.mais`);
  await p.waitForSelector(".caixa");
  const menu = await p.textContent(".caixa");
  ok("o ⋯ tem A frota já chegou e Já realizada", /A frota já chegou na oficina/.test(menu) && /Já realizada/.test(menu), menu.replace(/\s+/g, " ").slice(0, 200));
  await p.keyboard.press("Escape");
  await p.fill(".filtros .busca", "");
  await p.waitForTimeout(300);
}

// ── cópias antigas do aparelho: somem da tela, e o lançado nelas vai para a certa ──
{
  const F = "F-CP" + Date.now().toString(36).slice(-4).toUpperCase();
  const COPIA = "mu" + Date.now().toString(36) + "cp";
  // a de verdade, no banco
  const real = await p.evaluate(async f => {
    const [e] = await mkt.ev.aplicar(mkt.ev.criar({ frota: f, atividade: "Repor cortinas da cabine",
      tipo: "Corretiva", origem: "Programada", oficina: "Interna" }), { silencioso: true });
    await mkt.ev.sincronizar();
    return e.alvo;
  }, F);
  // a cópia antiga: gravada neste navegador antes da sincronização (sem a marca `enviado`)
  await p.evaluate(async ([f, id]) => {
    const ev = { id: "imp-" + id, seq: 1, ts: "2026-09-16T02:04:03.000Z", autor: "Mateus", tipo: "importada",
      alvo: id, alvo_tipo: "atividade", origem: "planilha",
      dados: { ...mkt.M.molde(), frota: f, atividade: "REPOR CORTINAS DA CABINE", fonte: "planilha antiga" } };
    await new Promise((ok, erro) => {
      const r = indexedDB.open("mkt");
      r.onerror = () => erro(r.error);
      r.onsuccess = () => { const db = r.result; const tx = db.transaction("eventos", "readwrite");
        tx.objectStore("eventos").put(ev); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => erro(tx.error); };
    });
  }, [F, COPIA]);
  // a baixa dada na cópia (foi para o banco apontando para ela)
  await p.evaluate(async id => {
    await mkt.ev.aplicar({ tipo: "concluida", alvo: id, alvo_tipo: "atividade", dados: { em: mkt.M.hoje() } }, { silencioso: true });
    await mkt.ev.sincronizar();
  }, COPIA);
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  const vistas = await p.evaluate(f => mkt.ev.lista().filter(a => a.frota === f).map(a => a.id), F);
  ok("depois de recarregar, a cópia antiga some: a atividade aparece uma vez só",
    JSON.stringify(vistas) === JSON.stringify([real]), JSON.stringify(vistas));
  await p.waitForFunction(() => /cópias antigas/.test(document.querySelector("#faixa")?.textContent || ""), null, { timeout: 8000 })
    .catch(() => {});
  const faixa = await p.textContent("#faixa");
  ok("a faixa avisa que um lançamento caiu numa cópia antiga", /caiu em cópias antigas/.test(faixa), faixa);
  await p.click('#faixa button:has-text("Ver e corrigir")');
  await p.waitForSelector(".caixa .tabela-rolagem", { timeout: 5000 });
  const tabela = await p.textContent(".caixa .tabela-rolagem");
  ok("a caixa mostra a cópia, a baixa e a atividade certa", tabela.includes(F) && tabela.includes("baixa em") && tabela.includes(real), tabela);
  await p.click('.caixa footer button:has-text("Levar 1 para as certas")');
  await p.waitForTimeout(1000);
  const certa = await p.evaluate(id => mkt.ev.porId(id).concluida_em, real);
  ok("Levar dá a baixa na atividade de verdade, com a data da cópia", certa === await p.evaluate(() => mkt.M.hoje()), certa);
  await p.waitForTimeout(600);
  ok("e o aviso some", !/cópias antigas/.test(await p.textContent("#faixa")));
}

// ── o + Extra da tela Hoje entra no dia que está na tela ───────────────────
{
  const F = "F-EXTRA-" + Date.now().toString(36);
  await p.evaluate(() => { location.hash = "#/hoje"; });
  await p.waitForTimeout(700);
  await p.click('.cabec button:has-text("+ Extra")');
  await p.waitForSelector(".caixa textarea", { timeout: 5000 });
  await p.fill(".caixa .com-lista input >> nth=0", F);
  await p.fill(".caixa textarea >> nth=0", "Trocar lâmpada de teste");
  await p.click('.caixa footer button:has-text("Criar")');
  await p.waitForFunction(f => mkt.ev.lista().some(a => a.frota === f && a.semana), F, { timeout: 5000 });
  const extra = await p.evaluate(f => { const a = mkt.ev.lista().find(x => x.frota === f);
    return { origem: a.origem, inicio: mkt.M.inicioDe(a), hoje: mkt.M.hoje() }; }, F);
  ok("o + Extra da tela Hoje cai no dia de hoje, como extra",
    extra.origem === "Extra" && extra.inicio === extra.hoje, JSON.stringify(extra));
}

// ── a avaliação da operação: o site sem a oficina ─────────────────────────
// O endereço de sempre, sem `?oficina=1`: o menu só tem movimentação e
// preventiva, o PCM entra na Avaliação, e a frota que não chegou para a
// parada aparece como atraso até alguém anotar a chegada.
{
  const av = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  av.on("pageerror", e => console.log("  [erro na página]", e.message));
  vigiarCSP(av);
  await av.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(av, "Mateus");
  await av.waitForTimeout(600);
  const nomesMenu = () => av.evaluate(() => [...document.querySelectorAll("#menu nav a span:not(.cont)")].map(s => s.textContent.trim()));
  const menuAv = { hash: await av.evaluate(() => location.hash), nomes: await nomesMenu() };
  const OFICINA = ["Painel", "Hoje", "Programação", "Semana", "Resultados", "Frota"];
  // (30/12/2026, a etapa 9) o PCM que vê o painel de OS (o Mateus) entra nele, e o menu começa pela OS Makro — sem os
  // atalhos da Carteira e da Programação, que saíram no mesmo dia (repetiam as abas do painel)
  ok("sem a oficina, o PCM que vê o painel de OS entra nele; o menu começa pela OS Makro, sem repetir as abas dela, e não tem as telas da oficina",
    menuAv.hash.startsWith("#/os") && menuAv.nomes[0] === "OS Makro" && menuAv.nomes[1] === "Avaliação" &&
    !menuAv.nomes.includes("Carteira de OS") && !menuAv.nomes.includes("Programação de OS") &&
    menuAv.nomes.includes("Preventivas") && menuAv.nomes.includes("Movimentação") && !menuAv.nomes.some(n => OFICINA.includes(n)), JSON.stringify(menuAv));
  await av.evaluate(() => { location.hash = "#/programacao"; });
  await av.waitForTimeout(600);
  const naTela = await av.evaluate(() => ({ h1: (document.querySelector("#tela h1") || {}).textContent || "", hash: location.hash }));
  ok("e o endereço antigo da Programação abre a tela de começo dele (a OS Makro), e o endereço diz qual",
    naTela.h1 === "OS Makro" && naTela.hash === "#/os", JSON.stringify(naTela));
  // o PCM sem o painel (o Lucas) entra na Avaliação, como antes, e o endereço antigo da Programação também vai para ela
  const lu = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  vigiarCSP(lu);
  await lu.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(lu, "Lucas");
  await lu.waitForTimeout(600);
  const menuLu = { hash: await lu.evaluate(() => location.hash),
    nomes: await lu.evaluate(() => [...document.querySelectorAll("#menu nav a span:not(.cont)")].map(s => s.textContent.trim())) };
  await lu.evaluate(() => { location.hash = "#/programacao"; });
  await lu.waitForTimeout(600);
  const naTelaLu = await lu.evaluate(() => ({ h1: (document.querySelector("#tela h1") || {}).textContent || "", hash: location.hash }));
  ok("o PCM sem o painel de OS entra na Avaliação, sem as OS no menu, e o endereço antigo da Programação abre a Avaliação",
    menuLu.hash.startsWith("#/avaliacao") && !menuLu.nomes.includes("OS Makro") && !menuLu.nomes.includes("Carteira de OS") &&
    naTelaLu.h1 === "Avaliação da operação" && naTelaLu.hash === "#/avaliacao", JSON.stringify({ menuLu, naTelaLu }));
  await lu.context().close();
  await av.evaluate(() => { location.hash = "#/avaliacao"; });
  await av.waitForSelector(".av-abas", { timeout: 15000 });
  await av.waitForTimeout(400);

  const FAV = "F-AVAL-" + Date.now().toString(36);
  const ids = await av.evaluate(async frota => {
    const { ev, M } = mkt, dia = n => M.somaDias(M.hoje(), n);
    const [cp] = await ev.aplicar(ev.novaPreventiva({ ...M.moldePreventiva(), frota, mes: "Out-26", plano: "15 mil km" }));
    await ev.aplicar(ev.informarDisponibilidade(ev.porId(cp.alvo, "preventiva"), "agora"));
    await ev.aplicar(ev.marcarParada(ev.porId(cp.alvo, "preventiva"), dia(-3), "Interna"));
    const [cm] = await ev.aplicar(ev.pedirMovimentacao({ frota, acao: "Levar", destino: "Cardan Service" }));
    await ev.aplicar(ev.prometer(ev.porId(cm.alvo, "movimentacao"), dia(-2)));
    return { prev: cp.alvo, mov: cm.alvo, ontem: dia(-1) };
  }, FAV);
  await av.waitForTimeout(500);
  // As cinco abas (de volta em 12/11/2026): Resumo, Para resolver (com quantas), Motivos, Análise e Todos os atrasos.
  const abasAv = await av.evaluate(() => [...document.querySelectorAll(".abas .aba")].map(b => ({ id: b.dataset.aba, txt: b.innerText.replace(/\s+/g, " ").trim() })));
  ok("a Avaliação tem as cinco abas: Resumo, Para resolver (com quantas), Motivos, Análise e Todos os atrasos",
    abasAv.map(a => a.id).join() === "resumo,resolver,motivos,analise,lista" && abasAv[0].txt === "Resumo" && /^Para resolver ?\d+$/.test(abasAv[1].txt) &&
    abasAv[2].txt === "Motivos" && abasAv[3].txt === "Análise" && abasAv[4].txt === "Todos os atrasos", JSON.stringify(abasAv));
  // (14/12/2026) as abas acessíveis: a lista de abas, cada aba com o seu painel (ligados nos dois sentidos), só a aberta
  // no Tab, e as setas, Home e End abrindo a aba ao lado, a primeira e a última — sem perder o período e a frota
  const estadoAv = () => av.evaluate(() => ({ aba: document.querySelector('.av-abas [aria-selected="true"]')?.dataset.aba || "",
    foco: document.activeElement?.dataset?.aba || "", noTab: [...document.querySelectorAll('.av-abas [role="tab"]')].filter(b => b.tabIndex === 0).map(b => b.dataset.aba).join(),
    periodo: document.querySelector(".av-filtros .seg-op.on")?.textContent || "", frota: document.querySelector(".av-filtros .busca-frota")?.value || "",
    painel: [...document.querySelectorAll('.av [role="tabpanel"]')].filter(p => !p.hidden).map(p => p.id).join() }));
  await av.click('.abas [data-aba="resumo"]');
  await av.waitForTimeout(300);
  const ariaAv = await av.evaluate(() => {
    const lista = document.querySelector(".av-abas"), abas = [...lista.querySelectorAll('[role="tab"]')];
    return { lista: lista.getAttribute("role"), n: abas.length,
      ligadas: abas.every(b => { const p = document.getElementById(b.getAttribute("aria-controls")); return !!p && p.getAttribute("role") === "tabpanel" && p.getAttribute("aria-labelledby") === b.id; }),
      selecionadas: abas.filter(b => b.getAttribute("aria-selected") === "true").map(b => b.dataset.aba).join(),
      noTab: abas.filter(b => b.tabIndex === 0).map(b => b.dataset.aba).join(), naoNoTab: abas.filter(b => b.tabIndex === -1).length,
      paineis: [...document.querySelectorAll('.av [role="tabpanel"]')].filter(p => !p.hidden).map(p => p.id).join() };
  });
  ok("as abas da Avaliação no padrão acessível: lista de abas, cada aba ligada ao seu painel, só a aberta no Tab e só o painel dela à vista",
    ariaAv.lista === "tablist" && ariaAv.n === 5 && ariaAv.ligadas && ariaAv.selecionadas === "resumo" && ariaAv.noTab === "resumo" && ariaAv.naoNoTab === 4 &&
    ariaAv.paineis === "av-painel-resumo", JSON.stringify(ariaAv));
  const frotaAntes = await av.inputValue(".av-filtros .busca-frota");
  await av.fill(".av-filtros .busca-frota", FAV);
  await av.waitForTimeout(300);
  const antesTeclado = await estadoAv();
  await av.focus('.abas [data-aba="resumo"]');
  const passosAv = [];
  for (const tecla of ["ArrowRight", "ArrowRight", "End", "ArrowRight", "ArrowLeft", "Home", "ArrowLeft"]) {
    await av.keyboard.press(tecla);
    await av.waitForTimeout(150);
    passosAv.push(await estadoAv());
  }
  ok("pelo teclado: as setas, Home e End abrem a aba ao lado, a primeira e a última (e dão a volta), com o foco, o Tab e o painel junto",
    passosAv.map(x => x.aba).join() === "resolver,motivos,lista,resumo,lista,resumo,lista" &&
    passosAv.every(x => x.foco === x.aba && x.noTab === x.aba && x.painel === "av-painel-" + x.aba), JSON.stringify(passosAv.map(x => [x.aba, x.foco, x.noTab, x.painel])));
  ok("e o período e a frota escolhidos continuam os mesmos depois de andar pelas abas",
    !!antesTeclado.periodo && passosAv.every(x => x.periodo === antesTeclado.periodo && x.frota === FAV), JSON.stringify([antesTeclado, passosAv.at(-1)]));
  await av.fill(".av-filtros .busca-frota", frotaAntes);
  await av.click('.abas [data-aba="resumo"]');
  await av.waitForTimeout(300);
  const aba = async id => { await av.click(`.abas [data-aba="${id}"]`); await av.waitForTimeout(400); };
  // a lista mostra 15 de cada vez; o resto vem no "Mostrar as outras"
  const tudo = async pg => { if (await pg.$(".av-mais")) { await pg.click(".av-mais"); await pg.waitForTimeout(300); } };
  await aba("resolver");
  await tudo(av);
  const agora = await av.evaluate(frota => [...document.querySelectorAll(".av-pend tbody tr.atrasando")]
    .filter(tr => tr.textContent.includes(frota)).map(tr => ({ tipo: tr.querySelector(".tipo-oc").textContent, dias: tr.querySelector(".c-dias b").textContent,
      botoes: [...tr.querySelectorAll("button")].map(b => b.textContent) })), FAV);
  ok("atrasando agora: a movimentação vencida e a frota que não chegou para a parada, cada uma com o seu botão",
    agora.length === 2 && agora.some(o => o.tipo === "Movimentação" && o.dias === "2" && o.botoes.includes("Concluir")) &&
    agora.some(o => o.tipo === "Entrega para a preventiva" && o.dias === "3" && o.botoes.includes("A frota chegou")), JSON.stringify(agora));

  // Uma pendência só, mesmo atrasando e sem o porquê: o número da aba, o do menu e o da lista são o mesmo.
  const umaVez = await av.evaluate(frota => {
    const linhas = [...document.querySelectorAll(".av-pend tbody tr")].filter(tr => tr.textContent.includes(frota) && tr.dataset.tipo === "mov");
    const menu = [...document.querySelectorAll("#menu nav a")].find(a => a.textContent.includes("Avaliação"))?.querySelector(".cont")?.textContent || "";
    return { linhas: linhas.length, falta: linhas.map(tr => tr.querySelector(".av-sit.falta")?.textContent || ""), menu,
      aba: document.querySelector('.abas [data-aba="resolver"] .cont')?.textContent || "",
      todas: document.querySelector('.av-barra [data-op="todas"] .n')?.textContent.trim() || "" };
  }, FAV);
  ok("a movimentação vencida e sem o porquê é uma pendência só (com o 'Falta justificar'), e o número é o mesmo no menu, na aba e na lista",
    umaVez.linhas === 1 && umaVez.falta[0] === "Falta justificar" && !!umaVez.aba && umaVez.aba === umaVez.menu && umaVez.aba === umaVez.todas,
    JSON.stringify(umaVez));
  await av.click(`.av-pend tbody tr:has-text("${FAV}") button:has-text("A frota chegou")`);
  await av.waitForSelector('.caixa input[type="date"]', { timeout: 5000 });
  await av.fill('.caixa input[type="date"]', ids.ontem);
  await av.dispatchEvent('.caixa input[type="date"]', "input");
  const pede = await av.evaluate(() => ({ aviso: document.querySelector(".caixa p.nada").textContent,
    porque: !document.querySelector(".caixa .justificar").closest("[hidden]") }));
  ok("chegou dois dias depois da parada: a caixa diz e pede o porquê", /2 dias depois/.test(pede.aviso) && pede.porque, JSON.stringify(pede));
  await av.click('.caixa .justificar .chip-op[data-cat="operacao"]');
  await av.fill(".caixa .justificar input >> nth=0", "frota voltou de viagem só na terça");
  await av.click('.caixa .justificar .chip-op[data-quem="Operação"]');
  await av.click('.caixa button:has-text("Gravar")');
  await av.waitForTimeout(700);
  const depois = await av.evaluate(([id, frota]) => {
    const p = mkt.ev.porId(id, "preventiva");
    return { p: [p.entregue_em, p.entrega_combinada, p.motivo_entrega, p.quem_atrasou_entrega, p.em_andamento],
      aindaAtrasando: [...document.querySelectorAll(".av-pend tbody tr.atrasando")].some(tr => tr.textContent.includes(frota) && tr.textContent.includes("Entrega")) };
  }, [ids.prev, FAV]);
  await aba("lista");
  depois.noPeriodo = await av.evaluate(frota => [...document.querySelectorAll(".av-hist tbody tr")]
    .some(tr => tr.textContent.includes(frota) && tr.textContent.includes("frota voltou de viagem")), FAV);
  await aba("resumo");
  depois.kpi = await av.evaluate(() => [...document.querySelectorAll(".kpi")].find(k => k.textContent.includes("Frotas no dia da preventiva"))?.textContent || "");
  ok("gravou a chegada com o combinado e o porquê, e a preventiva ficou em andamento",
    JSON.stringify(depois.p) === JSON.stringify([ids.ontem, depois.p[1], "Frota em viagem ou em uso — frota voltou de viagem só na terça", "Operação", true]) && !!depois.p[1],
    JSON.stringify(depois.p));
  ok("saiu do atrasando agora e entrou nos atrasos do período, com o motivo", !depois.aindaAtrasando && depois.noPeriodo, JSON.stringify(depois));
  ok("e o número das frotas no dia da preventiva já conta", /chegaram no dia/.test(depois.kpi), depois.kpi);
  const resumoAv = await av.evaluate(() => ({ graficos: [...document.querySelectorAll(".bi-grade .g-card .g-tit")].map(t => t.textContent),
    kpis: document.querySelectorAll(".kpis-4 .kpi").length, comp: document.querySelectorAll(".kpis-4 .kpi .k-comp").length,
    leitura: document.querySelector(".av-leitura")?.textContent || "", acao: document.querySelector(".av-acao h2")?.textContent || "",
    motivos: document.querySelectorAll(".av-motivos .av-mot").length }));
  ok("o Resumo: a frase do período, os quatro números (cada um com a linha do período anterior), o que precisa de ação, os motivos e um gráfico só",
    resumoAv.kpis === 4 && resumoAv.comp === 4 && /atraso/i.test(resumoAv.leitura) && resumoAv.acao === "Precisa de ação" &&
    resumoAv.motivos > 0 && resumoAv.graficos.join() === "No prazo e com atraso, por semana", JSON.stringify(resumoAv));
  await aba("analise");
  const graficosAv = await av.evaluate(() => [...document.querySelectorAll(".bi-grade .g-card .g-tit")].map(t => t.textContent));
  await aba("motivos");
  const analise = await av.evaluate(() => ({ motivos: document.querySelectorAll(".motivos .mt-lin").length, graficos: [] }));
  analise.graficos = graficosAv;
  ok("e as abas Motivos (os motivos recorrentes) e Análise (pontualidade, frotas, quem atrasou, categoria e tamanho)",
    analise.motivos > 0 && ["Pontualidade por semana", "Frotas com mais atrasos", "Quem atrasou", "Movimentações por categoria", "Tamanho dos atrasos"]
      .every(t => analise.graficos.includes(t)), JSON.stringify(analise));
  // Os motivos, organizados: cada motivo com quantos, os dias e quem; tocar
  // abre os atrasos dele.
  const motivo = await av.evaluate(() => { const l = document.querySelector('.mt-lin[data-motivo="operacao"]');
    return l && { nome: l.querySelector(".mt-nome b").textContent, quem: l.querySelector(".mt-quem").textContent }; });
  ok("na aba Motivos, a chegada atrasada está em 'Frota em viagem ou em uso', com quem atrasou",
    !!motivo && motivo.nome === "Frota em viagem ou em uso" && /Operação \d+/.test(motivo.quem), JSON.stringify(motivo));
  await av.click('.mt-lin[data-motivo="operacao"]');
  await av.waitForTimeout(400);
  const doMotivo = await av.evaluate(frota => ({ aba: document.querySelector(".aba.on")?.dataset.aba,
    filtro: document.querySelector(".chip-filtro")?.textContent || "",
    tem: [...document.querySelectorAll(".av-hist tbody tr")].some(tr => tr.textContent.includes(frota)) }), FAV);
  ok("e tocar no motivo abre Todos os atrasos só dele, com a etiqueta do filtro", doMotivo.aba === "lista" &&
    /Motivo: Frota em viagem ou em uso/.test(doMotivo.filtro) && doMotivo.tem, JSON.stringify(doMotivo));
  await av.click(".chip-filtro");
  await av.waitForTimeout(300);
  // (14/12/2026) e a busca de Todos os atrasos não perde o foco nem o cursor quando a tela se redesenha (um lançamento
  // que chega da equipe repinta a tela inteira, e o campo é refeito)
  await av.click("#av-todos .busca");
  await av.keyboard.type("lev");
  await av.evaluate(() => { const b = document.querySelector("#av-todos .busca"); b.setSelectionRange(1, 1); window.__buscaVelha = b; mkt.ev.forcarAviso(); });
  await av.waitForTimeout(400);
  const buscaAv = await av.evaluate(() => { const b = document.activeElement;
    return { foco: !!b && b.matches("#av-todos .busca"), refez: b !== window.__buscaVelha, valor: b ? b.value : "", cursor: b ? b.selectionStart : -1 }; });
  ok("quem digita na busca de Todos os atrasos não perde o foco nem o cursor quando a tela se redesenha", buscaAv.foco && buscaAv.refez &&
    buscaAv.valor === "lev" && buscaAv.cursor === 1, JSON.stringify(buscaAv));
  await av.fill("#av-todos .busca", "");
  await av.waitForTimeout(300);

  await av.fill(".filtros input.busca-frota", FAV);
  await av.waitForTimeout(400);
  const soEla = await av.evaluate(frota => ({ sub: document.querySelector(".cabec .sub").textContent,
    outras: [...document.querySelectorAll(".av-hist tbody tr")].filter(tr => !tr.textContent.includes(frota)).length }), FAV);
  ok("o filtro de frota deixa só ela", soEla.sub.includes(FAV) && soEla.outras === 0, JSON.stringify(soEla));

  // Qualquer frota se digita: só o número acha a frota inteira, e uma frota
  // que ninguém lançou fica no campo, com a tela dizendo que não há nada.
  const NUM = String(70000 + Date.now() % 9973);
  await av.evaluate(async frota => {
    const { ev, M } = mkt, dia = n => M.somaDias(M.hoje(), n);
    const [cm] = await ev.aplicar(ev.pedirMovimentacao({ frota, acao: "Levar", destino: "Cardan Service" }));
    await ev.aplicar(ev.prometer(ev.porId(cm.alvo, "movimentacao"), dia(-4)));
    await ev.aplicar(ev.chegou(ev.porId(cm.alvo, "movimentacao"), dia(-1)));
  }, "F-" + NUM);
  await av.fill(".filtros input.busca-frota", NUM);
  await av.waitForTimeout(400);
  const soNumero = await av.evaluate(frota => ({ sub: document.querySelector(".cabec .sub").textContent,
    linhas: [...document.querySelectorAll(".av-hist tbody tr")].map(tr => tr.textContent.includes(frota)) }), "F-" + NUM);
  ok("só o número acha a frota: '" + NUM + "' é a F-" + NUM, soNumero.sub.includes("F-" + NUM) &&
    soNumero.linhas.length > 0 && soNumero.linhas.every(Boolean), JSON.stringify(soNumero));
  await av.fill(".filtros input.busca-frota", "F-99999");
  await av.waitForTimeout(400);
  const nova = await av.evaluate(() => ({ valor: document.querySelector(".filtros input.busca-frota").value,
    sub: document.querySelector(".cabec .sub").textContent, texto: document.querySelector("#tela").innerText }));
  ok("uma frota que ninguém lançou também se digita, e a tela diz que não há nada dela",
    nova.valor === "F-99999" && nova.sub.includes("F-99999") && /Nenhuma movimentação ou preventiva da F-99999/.test(nova.texto),
    JSON.stringify({ valor: nova.valor, sub: nova.sub }));
  await av.fill(".filtros input.busca-frota", "");
  await av.evaluate(() => { location.hash = "#/historico"; });
  await av.waitForSelector(".filtros.reg input.busca-frota", { timeout: 5000 });
  await av.fill(".filtros.reg input.busca-frota", NUM);
  await av.waitForTimeout(500);
  const reg = await av.evaluate(() => ({ et: [...document.querySelectorAll(".etiqueta")].map(e => e.textContent).join(" | "),
    texto: document.querySelector("#tela").innerText }));
  ok("no Registro a frota também se digita, e só o número acha os lançamentos dela",
    reg.et.includes("Frota: " + NUM) && /\d+ lançamentos?/.test(reg.texto) && !/Nada com esses filtros/.test(reg.texto), reg.et);

  // ── Buscar frota (no lugar do + Registrar): a frota e tudo o que ela tem em aberto ──
  const FREG = "F-REG-" + Date.now().toString(36).slice(-5).toUpperCase();
  ok("o + Registrar saiu; no lugar, o Buscar frota no alto", !(await av.locator("#bregistrar").count()) && await av.locator("#bbuscar").isVisible());
  await av.keyboard.press("Control+k");
  await av.waitForSelector(".caixa .buscar-frota", { timeout: 5000 });
  ok("Ctrl+K abre a busca, e vazia ela mostra as frotas com alguma coisa em aberto",
    /Digite a frota/.test(await av.textContent(".bf-res")));
  await av.fill('.caixa input[aria-label="Frota"]', FREG);
  await av.waitForTimeout(300);
  const fNova = await av.evaluate(() => ({ cab: document.querySelector(".bf-cab")?.textContent || "",
    criar: [...document.querySelectorAll(".bf-criar button")].map(b => b.textContent.trim()), itens: document.querySelectorAll(".bf-item").length }));
  ok("uma frota nova: nada em aberto, e dá para pedir movimentação ou pôr no plano", /frota nova/.test(fNova.cab) && !fNova.itens &&
    fNova.criar.join() === "Pedir movimentação,Pôr no plano de preventivas", JSON.stringify(fNova));
  await av.click('.bf-criar button:has-text("Pedir movimentação")');
  await av.waitForSelector('.caixa input[placeholder="ex.: F-745"]', { timeout: 5000 });
  const veio = await av.inputValue('.caixa input[placeholder="ex.: F-745"]');
  ok("pedir a movimentação abre o formulário de sempre, com a frota já digitada", veio === FREG, veio);
  await av.fill('.caixa input[placeholder^="ex.: Coletar"]', "Levar");
  await av.fill('.caixa input[placeholder^="ex.: Cardan"]', "Borracharia");
  await av.click('.caixa footer button:has-text("Registrar")');
  await semMandar(av);                       // o Mandar no grupo antes; a busca volta depois dele
  await av.waitForSelector(".caixa .buscar-frota", { timeout: 5000 });
  await av.waitForTimeout(300);
  const volta = await av.evaluate(() => ({ frota: document.querySelector('.caixa input[aria-label="Frota"]')?.value,
    item: document.querySelector(".bf-item .bf-txt b")?.textContent || "", bt: [...document.querySelectorAll(".bf-item button")].map(b => b.textContent) }));
  ok("gravou e a busca volta na mesma frota, com a movimentação e o Concluir", volta.frota === FREG && /Levar/.test(volta.item) &&
    volta.bt.includes("Concluir"), JSON.stringify(volta));
  await av.click('.bf-item button:has-text("Concluir")');
  await av.waitForSelector('.caixa footer button:has-text("Concluir")', { timeout: 5000 });
  await av.click('.caixa footer button:has-text("Concluir")');
  await av.waitForSelector(".caixa .buscar-frota", { timeout: 5000 });
  await av.waitForTimeout(300);
  const concluida = await av.evaluate(frota => mkt.ev.lista("movimentacao").filter(m => m.frota === frota)
    .map(m => [m.acao, m.destino, !!m.chegou_em, m.aprovada]), FREG);
  ok("Concluir de dentro da busca grava (o PCM conclui e aprova), e a frota fica sem nada em aberto",
    JSON.stringify(concluida) === JSON.stringify([["Levar", "Borracharia", true, true]]) && /nada em aberto/.test(await av.textContent(".bf-cab")),
    JSON.stringify(concluida));
  await av.keyboard.press("Escape");
  await av.waitForTimeout(200);
  ok("Esc fecha a busca", !(await av.locator(".fundo").count()));

  // ── Preventivas: qualquer mês, e o plano de um mês novo ───────────────────
  await av.evaluate(() => { location.hash = "#/preventivas"; });
  await av.waitForSelector(".nav-mes", { timeout: 5000 });
  const mesAgora = await av.inputValue(".nav-mes-in");
  await av.click('.nav-mes-b[aria-label="Próximo mês"]');
  await av.waitForTimeout(500);
  await av.click('.nav-mes-b[aria-label="Próximo mês"]');
  await av.waitForTimeout(500);
  const mesNovo = await av.inputValue(".nav-mes-in");
  const vazioMes = await av.evaluate(() => (document.querySelector(".mes-vazio h2") || {}).textContent || "");
  ok("as setas andam para qualquer mês, e o mês sem plano diz e oferece montar", mesNovo > mesAgora &&
    /Ainda não há plano/.test(vazioMes), JSON.stringify({ mesAgora, mesNovo, vazioMes }));
  await av.click('.mes-vazio button:has-text("Trazer frotas de outro mês")');
  await av.waitForSelector(".caixa .trazer-lin", { timeout: 5000 });
  await av.selectOption('.caixa select', { index: 0 });
  await av.waitForTimeout(200);
  const primeira = await av.evaluate(() => { const l = document.querySelector('.caixa .trazer-lin:not(.ja)');
    return l ? l.querySelector("b").textContent : ""; });
  await av.click('.caixa .trazer-lin:not(.ja) input[type="checkbox"]');
  await av.click('.caixa footer button:has-text("Incluir as marcadas")');
  await av.waitForTimeout(700);
  const noMesNovo = await av.evaluate(([iso, frota]) => {
    const [a, m] = iso.split("-");
    const nome = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"][Number(m) - 1] + "-" + a.slice(2);
    return mkt.ev.lista("preventiva").filter(p => p.mes === nome).map(p => [p.frota, p.vence, p.dia_parada, p.disponivel_agora]);
  }, [mesNovo, primeira]);
  ok("trazer de outro mês: só a marcada entra, sem vencimento, parada nem liberação",
    noMesNovo.length === 1 && noMesNovo[0][0] === primeira && !noMesNovo[0][1] && !noMesNovo[0][2] && !noMesNovo[0][3],
    JSON.stringify({ primeira, noMesNovo }));
  const comPlano = await av.evaluate(() => !document.querySelector(".mes-vazio") && /no plano de/.test(document.querySelector(".filtros .sub")?.textContent || ""));
  ok("e o mês novo passa a mostrar o plano", comPlano);

  // A operação também abre a Avaliação, mas a chegada é o PCM que anota.
  const op = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  await op.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(op, "Pedro");
  await op.waitForTimeout(600);
  const menuOp = await op.evaluate(() => [...document.querySelectorAll("#menu nav a span:not(.cont)")].map(s => s.textContent.trim()));
  ok("a operação tem a Avaliação no menu, e nenhuma tela da oficina",
    menuOp.includes("Avaliação") && !menuOp.some(n => OFICINA.includes(n)), menuOp.join(" | "));
  // o endereço da aba (?a=resolver) abre o Para resolver
  await op.evaluate(() => { location.hash = "#/avaliacao?a=resolver"; });
  await op.waitForTimeout(900);
  await tudo(op);
  const botoesOp = await op.evaluate(() => ({ aba: document.querySelector(".aba.on")?.dataset.aba,
    b: [...document.querySelectorAll(".av-pend tbody tr.atrasando button")].map(b => b.textContent) }));
  ok("o endereço abre o Para resolver; a operação não vê 'A frota chegou' (mas conclui a movimentação)", botoesOp.aba === "resolver" &&
    !botoesOp.b.includes("A frota chegou") && botoesOp.b.includes("Concluir"), JSON.stringify(botoesOp));
  // o endereço antigo (?a=pendencias) ainda vale: abre o Para resolver, já no recorte sem justificativa
  await op.evaluate(() => { location.hash = "#/avaliacao?a=pendencias&v=sem-porque"; });
  await op.waitForTimeout(700);
  const semPorque = await op.evaluate(() => ({ on: document.querySelector(".av-barra .seg-op.on")?.dataset.op,
    todas: [...document.querySelectorAll(".av-pend tbody tr")].every(tr => !!tr.querySelector(".av-sit.falta")) }));
  ok("o link do Justificar abre só as pendências sem justificativa", semPorque.on === "sem-porque" && semPorque.todas, JSON.stringify(semPorque));
  await op.click("#bbuscar");
  await op.waitForSelector(".caixa .buscar-frota", { timeout: 5000 });
  await op.fill('.caixa input[aria-label="Frota"]', FREG);
  await op.waitForTimeout(300);
  const opsOp = await op.evaluate(() => [...document.querySelectorAll(".bf-criar button, .bf-item button")].map(b => b.textContent.trim()));
  ok("a busca da operação só oferece o que ela pode", opsOp.includes("Pedir movimentação") &&
    !opsOp.includes("Pôr no plano de preventivas"), opsOp.join(" | "));
  await op.keyboard.press("Escape");
  await op.context().close();
  await av.context().close();

  // No celular (12/11/2026): as pendências em cartões, sem rolar para o lado; o período numa lista que
  // cabe na linha; botões do tamanho do dedo; as cinco abas à vista, com o nome curto.
  const cel = await (await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  cel.on("pageerror", e => console.log("  [erro na página]", e.message));
  vigiarCSP(cel);
  await cel.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(cel, "Mateus");
  await cel.waitForTimeout(600);
  await cel.evaluate(() => { location.hash = "#/avaliacao?a=resolver"; });
  await cel.waitForTimeout(900);
  const noCel = await cel.evaluate(() => {
    const tr = document.querySelector(".av-pend tbody tr");
    const bts = tr ? [...tr.querySelectorAll("button")] : [];
    const sel = document.querySelector(".av-filtros select.av-seg-cel");
    return { larga: document.documentElement.scrollWidth <= innerWidth, cabecalho: getComputedStyle(document.querySelector(".av-pend thead")).display,
      cartao: tr ? getComputedStyle(tr).display : "", botoes: bts.map(b => Math.round(b.getBoundingClientRect().height)),
      lista: !!sel && sel.offsetParent !== null, segmentos: getComputedStyle(document.querySelector(".av-filtros .segmentos")).display,
      abas: [...document.querySelectorAll(".abas .aba")].map(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }) };
  });
  ok("no celular: pendências em cartões, sem rolagem para o lado, botões de 40px, o período numa lista e as cinco abas à vista",
    noCel.larga && noCel.cabecalho === "none" && noCel.cartao === "grid" && noCel.botoes.length > 0 && noCel.botoes.every(h => h >= 40) &&
    noCel.lista && noCel.segmentos === "none" && noCel.abas.length === 5 && noCel.abas.every(Boolean), JSON.stringify(noCel));
  const antesSub = await cel.textContent(".cabec .sub");
  await cel.selectOption(".av-filtros select.av-seg-cel", "mes-passado");
  await cel.waitForTimeout(500);
  const depoisSub = await cel.textContent(".cabec .sub");
  ok("e a lista do período troca o período", antesSub !== depoisSub && /^01\//.test(depoisSub), JSON.stringify([antesSub, depoisSub]));
  await cel.context().close();
}

// ── a barra de baixo do celular ────────────────────────────────────────────
// Cabe cinco botões. O PCM tem dez telas: a barra mostra as do dia e o resto
// abre em "Mais". Antes a barra rolava na horizontal e a Movimentação ficava
// escondida à direita, sem ninguém perceber.
const barra = await (await nav.newContext({ viewport: { width: 390, height: 800 } })).newPage();
await barra.goto(COM_OFICINA, { waitUntil: "networkidle" });
await entrarComo(barra, "Mateus");
await barra.waitForTimeout(600);
const estadoBarra = await barra.evaluate(() => {
  const links = [...document.querySelectorAll("#menu nav a")];
  const caixa = document.querySelector("#menu nav");
  return {
    nomes: links.map(a => a.textContent.trim()),
    semRolagem: caixa.scrollWidth <= caixa.clientWidth + 1,
    cabe: links.every(a => { const r = a.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }),
  };
});
ok("no celular a barra cabe sem rolar, com a Movimentação e o Mais",
  estadoBarra.semRolagem && estadoBarra.cabe &&
  estadoBarra.nomes.some(n => n.includes("Movimenta")) && estadoBarra.nomes.some(n => n.includes("Mais")),
  estadoBarra.nomes.join(" | "));
await barra.click('#menu nav a:has-text("Mais")');
await barra.waitForSelector('.caixa .opcao-acao:has-text("Resultados")', { timeout: 8000 });
await barra.click('.caixa .opcao-acao:has-text("Resultados")');
await barra.waitForTimeout(800);
const foiParaResultados = await barra.evaluate(() => location.hash);
ok("o Mais abre a lista das telas que não cabem e leva à escolhida",
  foiParaResultados.startsWith("#/resultados"), foiParaResultados);

// ── trocar de usuário pelo celular ─────────────────────────────────────────
// No celular o menu lateral some, e com ele o nome e o "Sair": não havia como
// trocar de usuário. Agora o nome fica no alto, e tocar nele troca.
const fone = await (await nav.newContext({ viewport: { width: 390, height: 800 } })).newPage();
await fone.goto(COM_OFICINA, { waitUntil: "networkidle" });
await entrarComo(fone, "Mateus");
const noAlto = await fone.evaluate(() => {
  const b = document.querySelector("#quem-topo .chip-topo");
  return !!b && b.offsetParent !== null && b.textContent.includes("Mateus");
});
ok("no celular, o nome de quem entrou aparece no alto", noAlto);
await fone.click("#quem-topo .chip-topo");
await fone.click('.caixa .opcao-pessoa:has-text("Trocar de usuário")');
await fone.waitForSelector('input[placeholder="Seu e-mail"]', { timeout: 8000 });
await fone.waitForTimeout(400);
const portaTroca = await fone.evaluate(() => ({
  hash: location.hash,
  email: document.querySelector('input[placeholder="Seu e-mail"]').value,
  nomes: [...document.querySelectorAll(".atalhos-equipe button")].map(b => b.textContent),
}));
ok("trocar de usuário abre a porta em branco, com os nomes da equipe para tocar",
  portaTroca.hash.includes("trocar=1") && portaTroca.email === "" && portaTroca.nomes.includes("Pedro"),
  JSON.stringify(portaTroca));
await fone.click('.atalhos-equipe button:has-text("Pedro")');
const preenchido = await fone.evaluate(() => document.querySelector('input[placeholder="Seu e-mail"]').value);
ok("tocar no nome preenche o e-mail", preenchido === emailDoTeste("Pedro"), preenchido);
await fone.fill('input[placeholder="Senha"]', "makro2026");
await fone.click("button[type=submit]");
await fone.waitForTimeout(2200);
const virou = await fone.evaluate(() => ({ nome: mkt.pessoas.nome(),
  alto: (document.querySelector("#quem-topo") || {}).textContent || "" }));
ok("e entra como Pedro, com o nome dele no alto", virou.nome === "Pedro" && virou.alto.includes("Pedro"),
  JSON.stringify(virou));

// ── sair num aparelho não derruba o outro ─────────────────────────────────
// O que aconteceu em 09/10: o Mateus saiu no computador para testar os outros
// acessos, e o "Sair" encerrava a sessão dele em TODOS os aparelhos. Uma hora
// depois o celular não renovava mais, ficava recusado a cada 10 segundos, e o
// Diagnóstico mandava rodar o 02_acesso.sql — que não tinha nada a ver.
const celular = await (await nav.newContext({ viewport: { width: 390, height: 800 } })).newPage();
await celular.goto(site.endereco, { waitUntil: "networkidle" });
await entrarComo(celular, "Mateus");
await celular.waitForTimeout(800);
await p.click(".chip-pessoa");
await p.click('.caixa button:has-text("Sair")');
await p.waitForTimeout(800);
const expirar = () => fetch(`${NUVEM}/__expirar`, { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify({ email: emailDoTeste("Mateus") }) });
await expirar();                                   // a hora do celular passou
const continua = await celular.evaluate(async () => ({
  leu: await mkt.nuvem.contar().then(() => "leu", e => e.message),
  dentro: mkt.nuvem.autenticado(),
}));
ok("sair no computador não derruba o celular: ele renova e continua lendo",
  continua.leu === "leu" && continua.dentro, JSON.stringify(continua));

// E quando a sessão acaba de verdade (saiu em todos os aparelhos, senha
// trocada, painel), o celular volta para a porta dizendo por quê — em vez de
// ficar tentando para sempre.
await celular.evaluate(async () => {
  const s = await mkt.dados.lerMeta("sessao", null);
  await fetch(mkt.nuvem.endereco() + "/auth/v1/logout", { method: "POST",
    headers: { apikey: "x", Authorization: "Bearer " + s.access_token } });
});
await expirar();
await celular.evaluate(() => mkt.ev.sincronizar());
await celular.waitForTimeout(1200);
const caiu = await celular.evaluate(() => ({
  hash: location.hash,
  aviso: (document.querySelector("#entrar-tela .morno") || {}).textContent || "",
  email: (document.querySelector('input[placeholder="Seu e-mail"]') || {}).value || "",
}));
ok("sessão encerrada pelo banco: volta para a porta com o porquê e o e-mail preenchido",
  caiu.hash.startsWith("#/entrar") && /encerrada/.test(caiu.aviso) && caiu.email === emailDoTeste("Mateus"),
  JSON.stringify(caiu));
await celular.goto(site.endereco + "#/diagnostico", { waitUntil: "networkidle" });
await celular.waitForTimeout(1500);
const diag = await celular.evaluate(() => document.body.innerText);
ok("e o Diagnóstico não manda rodar SQL por causa de sessão",
  !/recusou o acesso mesmo com você dentro/.test(diag), diag.slice(0, 200));

// ── o painel de OS do Protheus: dentro do site, só para quem tem a marca ────
// O Mateus solta a STJ e a STL (aqui, inventadas: o repositório é público) e a
// base histórica; o site monta, mostra o resumo, grava no bucket privado e abre
// o painel. O Lucas é PCM e não tem a marca: nem o item no menu, nem a página.
{
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { gzipSync } = await import("node:zlib");
  const xsrc = await readFile(new URL("../vendor/xlsx.mini.min.js", import.meta.url), "utf8");
  new Function(xsrc + "\nglobalThis.XLSX = XLSX;")();
  const PASTA = "/tmp/mkt-os-teste";
  mkdirSync(PASTA, { recursive: true });
  const D = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  const CAB_STJ = ["Filial", "Ordem Serv.", "Plano Manut.", "Dt. Original", "Bem", "Nome do Bem", "Serviço", "Nome Serviço", "Centro Custo", "Contador",
    "P. In. Man.", "R. In. Man.", "R. Fim Man.", "Término", "Situação", "Terceiro", "Categoria OS", "Obs O.S", "Dt.Liberacao", "Usr Inclusao"];
  // quem abriu: um CPF inventado
  const os = (o, bem, ab, term, sit, fim = null) => [ "010101", o, "000000", D(ab), bem, "CAVALO TRATOR", "MC", "TROCAR LONA", "10001", 0, D(ab), null, fim && D(fim), term, sit, "Não", "PROGRAMADA", "", null, "00000000191"];
  const excel = (nome, linhas) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas, { cellDates: true }), "Plan1");
    writeFileSync(`${PASTA}/${nome}`, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
    return `${PASTA}/${nome}`;
  };
  // (11/11/2026) uma preventiva (Plano Manut. 000777): fica fora da carteira — os números de lá não mudam — e vai para a aba OS preventivas
  const preventiva = os("100007", "0342", "2026-10-05", "Não", "Liberado"); preventiva[2] = "000777";
  // (08/12/2026) a 100001 com a descrição da OS (inventada): ela vai na folha da programação, embaixo do serviço
  const os1 = os("100001", "0342", "2026-10-01", "Não", "Liberado"); os1[17] = "VAZAMENTO DE AR NO CILINDRO DO FREIO TRASEIRO, LADO ESQUERDO";
  const linhasSTJ = [preventiva, os1, os("100002", "0342", "2026-10-20", "Não", "Pendente"),
    os("100003", "0255", "2026-10-25", "Sim", "Liberado", "2026-11-03"), os("100004", "0999", "2026-10-25", "Não", "Liberado")];
  // (02/12/2026) a P. In. Man. destas é o dia da abertura: de 23/11/2026 em diante ela não programa, antes programa —
  // outubro fica com a conta de antes (pedido do Mateus)
  // uma STJ que só começa em outubro deixaria de fora as OS de janeiro a setembro: o site não grava
  const fSTJout = excel("STJ_outubro.xlsx", [["STJ"], CAB_STJ, ...linhasSTJ]);
  const fSTJ = excel("STJ.xlsx", [["STJ"], CAB_STJ, os("100000", "0255", "2026-01-05", "Sim", "Liberado", "2026-02-01"), ...linhasSTJ]);
  // (02/12/2026) a mesma STJ no export de 10/11, com a data programada mexida: a 100001 (que tinha só a previsão da STL,
  // 04/11) vai para 12/11 na P. In. Man.; a 100002 (só com o dia da abertura) ganha 09/11 — o teste das reprogramações,
  // lá no fim (nelas, a data no dia da abertura nunca é programação)
  const pinDe = { "100001": "2026-11-12", "100002": "2026-11-09" };
  excel("STJ_10nov.xlsx", [["STJ"], CAB_STJ, os("100000", "0255", "2026-01-05", "Sim", "Liberado", "2026-02-01"),
    ...linhasSTJ.map((l) => (pinDe[l[1]] ? Object.assign(l.slice(), { 10: D(pinDe[l[1]]) }) : l))]);
  const CAB_STL = ["Filial", "Ordem", "Tipo", "Tipo Insumo", "Código", "Nome Insumo", "Quantidade", "Data Início", "Unidade", "Numero da SA", "Destino"];
  // a STL de verdade traz também o insumo Produto (o material): o painel não o lê (saiu em 25/11/2026), e ele fica aqui
  // para provar que a linha de Produto não muda nada
  const fSTL = excel("STL_1.xlsx", [CAB_STL, ["010101", "100001", "PLAN", "Mão de Obra", "000111", "FULANO DE TESTE", 2, D("2026-11-04"), "H", "", ""],
    ["010101", "100003", "REAL", "Mão de Obra", "000111", "FULANO DE TESTE", 1.5, D("2026-11-03"), "H", "", ""],
    ["010101", "100001", "PLAN", "Produto", "PEC-TESTE-1", "PECA DE TESTE", 2, D("2026-11-04"), "UN", "000321", "Substituição"],
    ["010101", "100003", "REAL", "Produto", "OLEO-TESTE", "OLEO DE TESTE", 4, D("2026-11-03"), "L", "", "Apoio"]]);
  // (02/12/2026) a STL de 10/11: a previsão da 100001 vai para 12/11 (com a P. In. Man. da STJ de 10/11) — a semana de
  // 02/11, pelas datas de hoje, fica sem ela; congelada, continua com ela (o teste das semanas congeladas, lá no fim)
  excel("STL_10nov.xlsx", [CAB_STL, ["010101", "100001", "PLAN", "Mão de Obra", "000111", "FULANO DE TESTE", 2, D("2026-11-12"), "H", "", ""],
    ["010101", "100003", "REAL", "Mão de Obra", "000111", "FULANO DE TESTE", 1.5, D("2026-11-03"), "H", "", ""]]);
  const fHist = `${PASTA}/historico-os.json.gz`;
  writeFileSync(fHist, gzipSync(JSON.stringify({ versao: 1, feito_em: "2026-11-05", corte: "2026-01-01", ate: "2026-12-31", frotas: ["0342", "0255"],
    stj: { cab: CAB_STJ, linhas: [["010101", "090001", "000000", "01/03/2025", "0255", "CAVALO TRATOR", "MC", "TROCAR PNEU", "10001", "0", "01/03/2025", "", "10/03/2025", "Sim", "Liberado", "Não", "", "", ""]] },
    stl: { cab: CAB_STL, linhas: [] }, ult: {} })));
  const fRuim = `${PASTA}/qualquer.csv`;
  writeFileSync(fRuim, "Filial;Coisa\n1;2\n");

  // o painel mora numa área isolada (shadow DOM) da tela #/os: os seletores do Playwright atravessam
  // sozinhos; dentro de um evaluate, é por document.querySelector('.os-host').shadowRoot (sem eval: a CSP barra)
  const ctxL = await nav.newContext({ viewport: { width: 1280, height: 860 } });
  const lu = await ctxL.newPage();
  await lu.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(lu, "Lucas");
  ok("painel de OS: o Lucas (PCM, sem a marca) não tem o item no menu", !(await lu.isVisible('#menu a[href="#/os"]')));
  await lu.goto(site.endereco + "#/os", { waitUntil: "networkidle" });
  await lu.waitForTimeout(1200);
  ok("e abrindo o endereço direto, a tela diz que não está liberado e não mostra nada",
    (await lu.textContent("#os-porta")).includes("não está liberado") && await lu.isHidden(".pg"));
  await ctxL.close();

  const ctxM = await nav.newContext({ viewport: { width: 1280, height: 860 } });
  const mt = await ctxM.newPage();
  mt.on("pageerror", e => console.log("  [erro na página do painel de OS]", e.message));
  vigiarCSP(mt);
  await mt.goto(site.endereco + "os.html", { waitUntil: "networkidle" });
  await mt.waitForTimeout(800);
  ok("o endereço antigo (os.html) leva ao site; sem entrar, é a tela de entrar", /#\/(entrar|os)/.test(mt.url()) && await mt.isVisible('input[type="password"]'), mt.url());
  await entrarComo(mt, "Mateus");
  await mt.waitForTimeout(800);
  await mt.waitForSelector('#menu a[href="#/os"]', { timeout: 8000 }).catch(() => {});
  ok("o Mateus tem OS Makro no menu do site", await mt.isVisible('#menu a[href="#/os"]'));
  await mt.click('#menu a[href="#/os"]');
  await mt.waitForTimeout(1500);
  if (await mt.isVisible('#os-porta button:has-text("Atualizar com o Protheus")')) await mt.click('#os-porta button:has-text("Atualizar com o Protheus")');
  else await mt.click("#os-atualizar");
  await mt.fill("#imp-data", "2026-11-05");
  await mt.setInputFiles("#imp-arq", [fSTJout, fRuim]);
  await mt.waitForTimeout(800);
  const soSTJ = await mt.innerText("#os-importar");
  ok("só a STJ: pede a STL, e o arquivo que não é do Protheus aparece com o porquê",
    /Falta a STL/.test(soSTJ) && /não parece a STJ nem a STL/.test(soSTJ) && await mt.isDisabled('button:has-text("Publicar no painel")'), soSTJ.slice(0, 300));
  await mt.setInputFiles("#imp-arq", [fSTL, fHist]);
  await mt.waitForSelector(".imp-num", { timeout: 30000 });
  ok("a STJ que começa em outubro: o site explica e não grava",
    /A STJ começa em 01\/10\/2026, mas a base histórica só vai até 31\/12\/2025/.test(await mt.innerText(".imp-resumo")) && await mt.isDisabled('button:has-text("Publicar no painel")'));
  await mt.click('#os-importar li.erro .imp-tira');
  await mt.click('#os-importar li:has-text("STJ_outubro.xlsx") .imp-tira');
  await mt.setInputFiles("#imp-arq", [fSTJ]);
  await mt.waitForFunction(() => !document.querySelector(".os-host").shadowRoot.querySelector("#os-importar .imp-acoes .botao.prim").disabled, null, { timeout: 30000 });
  const res = (await mt.innerText(".imp-resumo")).replace(/\s+/g, " ");
  ok("as frotas do PCM na atualização: 2, da base histórica", (await mt.textContent(".imp-frotas-info")) === "2 frotas (da base histórica)", await mt.textContent(".imp-frotas-info"));
  ok("com a STJ desde janeiro, a STL e a base histórica: o resumo antes de gravar", /2 abertas · 1 liberada, 1 não liberada/.test(res) && /5 OS em 2 frotas/.test(res), res);
  await mt.click('button:has-text("Publicar no painel")');
  await mt.waitForSelector("#kpis .kpi", { timeout: 30000 });
  await mt.waitForTimeout(600);
  const kp = await mt.$$eval("#kpis .kpi .val", v => v.map(x => x.textContent));
  ok("gravou e abriu: 2 abertas", kp[0] === "2", kp.join(" | "));
  // (21/12/2026, a auditoria) o número da aba Carteira de OS são as abertas, o mesmo do "Abertas agora" — antes somava as
  // encerradas no período (a 100003, encerrada em 03/11, entrava na semana)
  const nCart = (await mt.textContent("#n-carteira")).trim();
  ok("o número da aba Carteira de OS é o das abertas, o mesmo do Abertas agora", nCart === kp[0], nCart);
  // (13/11/2026) a Visão geral é o resumo da carteira de agora: três números; o rumo da carteira e a programação numa
  // linha cada, com o caminho para a aba; e o secundário em "Mais análises", fechado
  const rotKpis = await mt.$$eval("#c-resumo .kpi .rot", v => v.map(x => x.textContent.trim()));
  ok("o Resumo: os três números da carteira de agora — abertas, mais de 90 dias, sem executante",
    rotKpis.join("|") === "Abertas agora|Há mais de 90 dias|Sem executante", rotKpis.join("|"));
  const linhaProg = (await mt.textContent("#resumo-prog")).replace(/\s+/g, " ");
  ok("e a programação numa linha: programadas, executadas (com o %) e pendentes, com o caminho para a aba",
    /^Programação · Semana atual.*: \d+ programadas? · \d+ executadas? \(.*\) · \d+ pendentes? Ver a programação →$/.test(linhaProg), linhaProg);
  const maisAntes = { bt: await mt.textContent("#geral .mais-bt"), exp: await mt.getAttribute("#geral .mais-bt", "aria-expanded"), cats: await mt.isVisible("#c-cats") };
  await mt.click("#geral .mais-bt");
  await mt.waitForTimeout(250);
  const maisDepois = { bt: await mt.textContent("#geral .mais-bt"), exp: await mt.getAttribute("#geral .mais-bt", "aria-expanded"), cats: await mt.isVisible("#c-cats"),
    larg: await mt.$eval("#g-cats svg", (s) => Math.round(s.getBoundingClientRect().width)).catch(() => 0) };
  ok("o secundário da Visão geral fica em 'Mais análises' fechado, e um clique mostra (os gráficos com a largura certa)",
    /^Mais análises \(3\)/.test(maisAntes.bt) && maisAntes.exp === "false" && !maisAntes.cats &&
    /^Menos análises/.test(maisDepois.bt) && maisDepois.exp === "true" && maisDepois.cats && maisDepois.larg > 200, JSON.stringify([maisAntes, maisDepois]));
  await mt.click("#geral .mais-bt");
  await mt.waitForTimeout(150);
  const veredito = await mt.textContent("#veredito");
  ok("o resumo responde se a carteira andou: caiu de 3 para 2", veredito.startsWith("✓ Evoluindo: a carteira caiu de 3 para 2 OS (−1 OS; −33%)"), veredito);
  ok("o período de partida é a semana atual, e a seta da próxima fica apagada", (await mt.textContent("#f-periodo-txt")).startsWith("Semana atual") && await mt.isDisabled("#f-per-prox"),
    await mt.textContent("#f-periodo-txt"));
  // (03/12/2026) as Não liberadas e as OS preventivas são visões da Carteira: as contas na troca de visão
  await irAba(mt, "carteira");
  ok("e a visão Não liberadas da Carteira com 1", (await mt.textContent('.visoes button[data-visao="pendentes"] .n')) === "1");
  ok("a preventiva fica fora da carteira: a visão OS preventivas com 1", (await mt.textContent('.visoes button[data-visao="preventivas"] .n')) === "1" && (await mt.textContent("#sub")).includes("1 preventiva (à parte)"),
    await mt.textContent("#sub"));
  await irAba(mt, "geral");
  // (25/11/2026) o material saiu do painel, a pedido do Mateus: a STL de teste ainda traz o insumo Produto (como a de
  // verdade), e nada dele aparece: nem na ficha da OS, nem na busca, nem em Mais filtros, nem em Colunas
  {
    await mt.evaluate(() => { location.hash = "#/os?aba=carteira"; });
    await mt.waitForSelector("#c-carteira tbody tr", { timeout: 30000 });
    // (08/12/2026, pedido do Mateus) a descrição da OS por padrão, embaixo do serviço, na lista da Carteira
    const descLista = await mt.$eval('#c-carteira tbody tr:has-text("100001") td.serv', (td) => {
      const d = td.querySelector(".desc-os"); return d ? [d.textContent, d.title] : null; });
    ok("na Carteira, a descrição da OS vem por padrão embaixo do serviço (e inteira ao parar em cima)",
      !!descLista && descLista[0] === "VAZAMENTO DE AR NO CILINDRO DO FREIO TRASEIRO, LADO ESQUERDO" && descLista[1] === descLista[0], JSON.stringify(descLista));
    // (21/12/2026) a nota diz que as abertas são as de hoje e o período vale para as encerradas, cada uma com a conta dela
    const notaCart = (await mt.textContent("#c-carteira .cab .nota")).replace(/\s+/g, " ");
    ok("a nota da Carteira separa as abertas de hoje das encerradas no período", /^Corretivas em aberto hoje e as encerradas no período · \d+ abertas? e \d+ encerradas? na lista/.test(notaCart), notaCart);
    await mt.click('#c-carteira tbody tr:has-text("100001")');
    await mt.waitForSelector(".detalhe", { timeout: 10000 });
    const ficha = (await mt.$eval(".detalhe", (d) => d.textContent)).replace(/\s+/g, " ");
    await mt.keyboard.press("Escape");
    await mt.waitForTimeout(200);
    await mt.fill("#f-q", "peca de teste");
    await mt.waitForTimeout(600);
    const achou = await mt.$$eval("#c-carteira tbody tr", (v) => v.map((x) => x.textContent.slice(0, 6)));
    await mt.fill("#f-q", "");
    await mt.waitForTimeout(400);
    if ((await mt.getAttribute(".pill-mais", "aria-expanded")) !== "true") await mt.click(".pill-mais");
    const mais = await mt.$eval("#mais-painel", (e) => e.textContent);
    const cols = await mt.$$eval("#c-carteira .colunas-lista label", (v) => v.map((x) => x.textContent.trim()));
    ok("o material saiu: a ficha da OS com produto na STL não o mostra, a busca não acha pelo produto, e não há filtro nem coluna Material",
      ficha.includes("Mão de obra") && !/Material|PECA DE TESTE/i.test(ficha) && !achou.includes("100001") && !/Material/.test(mais) && cols.length > 0 && !cols.includes("Material"),
      JSON.stringify({ ficha: ficha.slice(0, 160), achou, cols }));
  }
  // abrir de novo, num aparelho que já tem: vem do guardado, igual
  await mt.goto(site.endereco + "#/os?aba=executantes", { waitUntil: "networkidle" });
  await mt.waitForTimeout(1500);
  ok("reabrir pelo endereço: a aba Executantes com a pessoa da STL", (await mt.innerText("#executantes")).includes("Fulano de Teste"));
  ok("dentro do site: o topo e o menu do site continuam à vista", await mt.isVisible("#topo") && (await mt.textContent("#topo .titulo")) === "OS Makro");
  ok("quem atualiza (o Mateus) tem o Atualizar com o Protheus", await mt.isVisible("#os-atualizar"));
  // ver não é atualizar (10/11/2026): a Mayra tem a marca de ver, não a de atualizar
  {
    const ctxM = await nav.newContext({ viewport: { width: 1280, height: 860 } });
    const my = await ctxM.newPage();
    await my.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(my, "Mayra");
    await my.waitForTimeout(800);
    await my.goto(site.endereco + "#/os", { waitUntil: "networkidle" });
    await my.waitForSelector("#kpis .kpi", { timeout: 15000 }).catch(() => {});
    ok("quem só vê (a Mayra) abre o painel com os mesmos dados", (await my.$$("#kpis .kpi")).length > 0 && (await my.textContent("#sub")).includes("STJ e STL"));
    ok("e não tem o Atualizar com o Protheus", await my.isHidden("#os-atualizar"));
    const gravou = await my.evaluate(async () => { try { await mkt.nuvem.subirArquivo("painel-os", "atual.json.gz", new Blob(["x"], { type: "application/gzip" })); return "gravou"; } catch (e) { return "recusou"; } });
    ok("e o banco recusa a gravação dela, mesmo por fora do botão", gravou === "recusou", gravou);
    await ctxM.close();
  }
  // (19/11/2026) a consulta (o aprovisionamento): só o painel de OS — o menu só com ele, nada de lançar, nada da fita
  {
    const ctxV = await nav.newContext({ viewport: { width: 1280, height: 860 } });
    const vi = await ctxV.newPage();
    const errosV = [];
    vi.on("pageerror", (e) => errosV.push(e.message));
    await vi.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(vi, "Visitante");
    await vi.waitForSelector("#kpis .kpi", { timeout: 15000 }).catch(() => {});
    await vi.waitForTimeout(600);
    const menuV = await vi.$$eval("#menu nav a > span:not(.cont)", (l) => l.map((x) => x.textContent));
    ok("a consulta entra direto no painel de OS, e o menu só tem ele", vi.url().includes("#/os") &&
      menuV.join("|") === "OS Makro", vi.url() + " · " + menuV.join("|"));
    ok("e vê o painel, sem o Atualizar com o Protheus e sem a busca da oficina", (await vi.$$("#kpis .kpi")).length > 0 && await vi.isHidden("#os-atualizar") &&
      await vi.isHidden("#bbuscar"));
    await vi.goto(site.endereco + "#/movimentacoes", { waitUntil: "networkidle" });
    await vi.waitForTimeout(600);
    ok("a Movimentação (como o resto do site) não abre para ela: volta para o painel de OS", vi.url().includes("#/os"), vi.url());
    const fita = await vi.evaluate(() => ({ eventos: mkt.ev.log.length, papel: mkt.pessoas.papel(),
      pode: ["movimentar", "disponibilidade", "programar", "aprovar"].some((a) => mkt.pessoas.pode(a)) }));
    ok("não lê a fita da oficina e não pode lançar nada", fita.eventos === 0 && fita.papel === "consulta" && !fita.pode, JSON.stringify(fita));
    const lancou = await vi.evaluate(async () => {
      try { await mkt.nuvem.enviar([{ id: "consulta-1", ts: new Date().toISOString(), autor: "Visitante", tipo: "mov_chegou", alvo_tipo: "movimentacao", alvo: "M-0001", dados: {} }]); return "lançou"; }
      catch (e) { return "recusou"; }
    });
    ok("e o banco recusa o lançamento dela, mesmo por fora da tela", lancou === "recusou", lancou);
    // (30/12/2026, a etapa 10) a Carteira por frota da consulta vem sem a parada da preventiva: ela não lê a fita
    await vi.evaluate(() => { location.hash = "#/os?aba=frotas"; });
    await vi.waitForSelector("#fr-carteira .bt-cab", { timeout: 10000 }).catch(() => {});
    const cabV = await vi.$$eval("#fr-carteira .bt-cab button", (l) => l.map((x) => x.textContent));
    ok("a Carteira por frota da consulta vem sem a coluna da parada da preventiva (ela não lê a fita)", cabV.length === 9 && !cabV.includes("Parada da preventiva"), cabV.join("|"));
    ok("sem erro de página para a consulta", errosV.length === 0, errosV.slice(0, 2).join(" | "));
    await ctxV.close();
  }
  // os indicadores (09/11/2026): base 05/11, 12 semanas — entraram 3 (01/10, 20/10, 25/10), fechou 1 (03/11), 2 abertas
  const periodoPronto = async (rot) => { await mt.click("#f-periodo"); await mt.click(`#pop .per-op:has-text("${rot}")`); await mt.waitForTimeout(300); };
  await irAba(mt, "indicadores");
  await periodoPronto("Últimas 12 semanas");
  // (03/12/2026) na Desempenho, os números dos indicadores estão no cartão deles e no "Também em outras abas" (no Mais análises)
  const ind = await mt.$$eval("#c-ind-kpis .kpi.ind, #c-ind-outros .kpi.ind", (v) => v.map((x) => x.querySelector(".rot").textContent + "=" + x.querySelector(".val").textContent));
  ok("Indicadores: backlog no fim 2, taxa de atendimento 33% (1 de 3), saldo +2", ["Backlog no fim do período=2", "Taxa de atendimento=33%", "Saldo da carteira=+2"].every((x) => ind.includes(x)), ind.join(" | "));
  // (03/12/2026) os Indicadores estão na aba Desempenho, junto com o Avanço
  ok("e a aba vai para o endereço", mt.url().endsWith("#/os?aba=desempenho"), mt.url());
  const comp = await mt.$$eval("#c-ind-comp tbody tr", (v) => v.map((x) => [...x.children].map((c) => c.textContent).join("|")));
  ok("o comparativo com o período anterior: o backlog no fim, a diferença e a leitura", comp.some((x) => x.startsWith("Backlog no fim|2|")), comp.slice(0, 5).join(" ; "));
  // (25/11/2026, pedido do Mateus) as preventivas são sistemáticas: o índice de preventiva e a rosca corretiva × preventiva saíram
  ok("as preventivas fora dos Indicadores: sem o índice de preventiva (nem no comparativo) e sem a rosca corretiva × preventiva",
    ind.length > 0 && !ind.some((x) => /preventiva/i.test(x)) && !comp.some((x) => /preventiva/i.test(x)) && !(await mt.$("#c-tipo")) && !!(await mt.$("#c-sit")), ind.join(" | "));
  // (21/12/2026, a etapa 3: cada gráfico numa aba só) a evolução do backlog, as novas e encerradas e o saldo eram cópias
  // dos da Visão geral e saíram; o gráfico da aderência (o % do gráfico da Programação) foi para o Mais análises
  const grafs = await Promise.all(["#g-tempo svg", "#g-ind-taxa svg", "#g-ader svg"].map((x) => mt.$$(x).then((l) => l.length)));
  const copiasInd = await Promise.all(["#c-ind-backlog", "#c-ind-ne", "#c-ind-saldo"].map((x) => mt.$(x)));
  const aderNoMais = !!(await mt.$('#avanco .mais-analises[data-mais="avanco"] .mais-corpo > #c-ader'));
  const tempoAVista = !!(await mt.$("#avanco > .grade > #c-tempo.c12"));
  ok("e os gráficos: o tempo para encerrar à vista, na largura toda; a aderência e as encerradas ÷ novas no Mais análises; sem as cópias da Visão geral",
    grafs.every((n) => n === 1) && copiasInd.every((x) => !x) && aderNoMais && tempoAVista, JSON.stringify({ grafs, aderNoMais, tempoAVista }));
  const regraVisivel = () => mt.isVisible("#c-ind-kpis .kpi.ind .regra >> nth=0");
  const semRegra = !(await regraVisivel());
  await mt.click('#c-ind-kpis button:has-text("Como é calculado")');
  ok("a conta de cada indicador fica recolhida até pedir em \"Como é calculado\"", semRegra && await regraVisivel());
  // (01/12/2026) da planilha "Carteira dos equipamentos" dos colegas: a idade média ao lado da mediana; e a idade da
  // carteira por frota, na aba Frotas
  // a média à vista (a linha de baixo), não só na regra recolhida em "Como é calculado"
  const idadeInd = await mt.$$eval("#c-ind-kpis .kpi.ind", (v) => {
    const x = v.find((c) => c.querySelector(".rot").textContent === "Idade da carteira");
    const c = x && x.querySelector(".comp");
    return c ? { media: c.textContent, visivel: getComputedStyle(c).display !== "none" && c.offsetHeight > 0 } : null;
  });
  ok("Indicadores: a idade da carteira com a mediana e, à vista embaixo, a média (o número da planilha dos colegas)",
    !!idadeInd && /^média [\d,]+ dias?$/.test(idadeInd.media) && idadeInd.visivel, JSON.stringify(idadeInd));
  await irAba(mt, "frotas");
  await mt.waitForTimeout(300);
  const idadeFrota = await mt.evaluate(() => {
    const raiz = document.querySelector(".os-host").shadowRoot;
    const c = [...raiz.querySelectorAll("#frotas .cartao")].find((x) => x.querySelector("h2")?.textContent === "Idade da carteira por frota");
    return c ? { ordem: [...raiz.querySelectorAll("#frotas .cartao h2")].map((h) => h.textContent), leg: [...c.querySelectorAll(".legenda span")].map((s) => s.textContent),
      nota: c.querySelector(".nota")?.textContent || "", barras: c.querySelectorAll(".graf svg g.col").length, enviar: !!c.querySelector(".env:not([hidden]) .baixar") } : null;
  });
  ok("Frotas: a carteira por frota primeiro; no Mais análises, a idade da carteira por frota entre o backlog por frota e os números, com as faixas da mais antiga à mais nova e o Enviar",
    !!idadeFrota && idadeFrota.ordem.slice(0, 4).join("|") === "Carteira por frota|Backlog por frota|Idade da carteira por frota|Os números de cada frota" &&
    idadeFrota.leg.slice(0, 4).join("|") === "Mais de 90 dias|61 a 90 dias|31 a 60 dias|Até 30 dias" && idadeFrota.barras >= 1 && idadeFrota.enviar &&
    /^2 abertas em \d+ frotas? · \d+ com mais de 60 dias · /.test(idadeFrota.nota), JSON.stringify(idadeFrota));
  // (30/12/2026, a etapa 10) a Carteira por frota no alto da aba: uma linha por frota com aberta, com o que serve para
  // decidir; a parada da preventiva do mês vem da fita (para quem lê a fita) e o clique na linha abre a frota
  const cartFr = () => mt.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, c = s.querySelector("#fr-carteira");
    return c ? { primeiro: c === s.querySelector("#frotas .cartao"), cab: [...c.querySelectorAll(".bt-cab button")].map((b) => b.textContent),
      lin: [...c.querySelectorAll(".bt-lin")].map((l) => ({ nome: l.querySelector(".bt-nome b").textContent,
        nums: Object.fromEntries([...l.querySelectorAll(".bt-n")].map((n) => [n.dataset.rot, n.textContent])) })),
      nota: (c.querySelector(".nota") || {}).textContent || "", como: !!c.querySelector(".como-contado") } : null;
  });
  const cf0 = await cartFr();
  ok("Frotas: a Carteira por frota primeiro — as abertas, as não liberadas, as sem data, as sem executante, a idade, a mais antiga e a parada da preventiva",
    !!cf0 && cf0.primeiro && cf0.como && cf0.cab.join("|") === "Frota|Abertas|Não liberadas|Sem data|Sem executante|Até 30 dias|31 a 60 dias|Mais de 60 dias|A mais antiga|Parada da preventiva" &&
    cf0.lin.length >= 1 && cf0.lin.reduce((s, l) => s + Number(l.nums.Abertas), 0) === 2 && /^2 abertas hoje em \d+ frotas?$/.test(cf0.nota) &&
    cf0.lin.every((l) => l.nums["Parada da preventiva"] === "—"), JSON.stringify(cf0));
  const frP = cf0 && cf0.lin.length ? cf0.lin[0].nome : "";
  const diaP = await mt.evaluate(async (f) => {
    const { mesDaData } = await import("/js/decisoes.js");
    const dia = mkt.M.somaDias(mkt.M.hoje(), 3);
    await mkt.ev.aplicar(mkt.ev.novaPreventiva({ ...mkt.M.moldePreventiva(), frota: f, mes: mesDaData(mkt.M.hoje()), plano: "1 ano", dia_parada: dia, id: undefined }), { silencioso: true });
    return dia;
  }, frP);
  const dmP = diaP.slice(8, 10) + "/" + diaP.slice(5, 7);
  await irAba(mt, "geral");
  await irAba(mt, "frotas");
  await mt.waitForTimeout(300);
  const cf1 = await cartFr();
  const linP = cf1 && cf1.lin.find((l) => l.nome === frP);
  ok("a preventiva do mês lançada na fita aparece na linha da frota, com o dia da parada", !!linP && linP.nums["Parada da preventiva"] === dmP, JSON.stringify({ frP, dmP, linP }));
  await mt.click(`#fr-carteira .bt-lin:has-text("${frP}")`);
  await mt.waitForTimeout(400);
  const fichaP = await mt.evaluate(() => (document.querySelector(".os-host").shadowRoot.querySelector("#frotas .ficha-cab p") || {}).textContent || "");
  ok("o clique na linha abre a ficha da frota, e a ficha diz a parada da preventiva do mês",
    mt.url().endsWith("#/os?aba=frotas") && (await mt.innerText("#chips")).includes(frP) && fichaP.includes("preventiva do mês: parada em " + dmP), fichaP);
  await mt.click('#chips button[aria-label^="Tirar o filtro Frota"]');
  await mt.waitForTimeout(300);
  // (01/12/2026) a dica com o mouse terminava em "null": o replaceChildren do navegador escreve o null que recebe
  // (rolar antes: a dica fecha com a rolagem, e o hover rola até a barra)
  await abrirMaisFrotas(mt);
  const barraIdade = mt.locator(".os-host >> css=#fr-idade .graf svg g.col").first();
  await barraIdade.scrollIntoViewIfNeeded();
  await mt.waitForTimeout(400);
  await barraIdade.hover();
  await mt.waitForTimeout(300);
  const dicaIdade = await mt.evaluate(() => { const d = document.querySelector(".os-host").shadowRoot.querySelector("#dica"); return d && !d.hidden ? d.textContent : ""; });
  ok("a dica da barra: as faixas, a idade média e a mais antiga — e nada de \"null\" no fim", /Idade média/.test(dicaIdade) && /A mais antiga/.test(dicaIdade) && !/null|false|undefined/.test(dicaIdade), dicaIdade);
  await mt.mouse.move(2, 2);
  // a OS abre numa caixa no meio da tela, com o essencial à vista e o resto em "Mais detalhes"
  await irAba(mt, "carteira");
  await mt.waitForSelector("#c-carteira tbody tr", { timeout: 10000 });
  await mt.click("#c-carteira tbody tr >> nth=0");
  await mt.waitForTimeout(300);
  const caixaOS = await mt.$eval("#detalhe", (d) => {
    const r = d.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: innerWidth, h: innerHeight, fatos: [...d.querySelectorAll(".det-fato .rot")].map((x) => x.textContent),
      mais: !!d.querySelector("details.det-mais"), aberto: d.querySelector("details.det-mais")?.open };
  });
  ok("clicar numa OS abre a caixa no centro da tela", Math.abs(caixaOS.cx - caixaOS.w / 2) < 4 && Math.abs(caixaOS.cy - caixaOS.h / 2) < 4, JSON.stringify(caixaOS));
  const cpfAntes = await mt.innerText("#detalhe");
  ok("a caixa diz quem abriu a OS (o CPF do usuário do Protheus), mascarado, num quadro próprio", caixaOS.fatos.includes("Aberta por") &&
    cpfAntes.includes("***.000.001-**") && !cpfAntes.includes("000.000.001-91"), cpfAntes.slice(0, 200));
  await mt.click("#detalhe .mostrar-cpf");
  ok("e o \"mostrar\" põe o CPF inteiro", (await mt.innerText("#detalhe")).includes("000.000.001-91"));
  ok("na ordem da ficha: abertura, liberação ou fim, idade, quem fecha", caixaOS.fatos.slice(0, 4).join("|") === "Aberta em|Liberada em|Aberta há|Quem fecha" ||
    caixaOS.fatos.slice(0, 4).join("|") === "Aberta em|Encerrada em|Levou|Quem fecha", caixaOS.fatos.join("|"));
  ok("com o essencial em quadros (idade, abertura, previsão, quem fecha) e o resto recolhido",
    ["Aberta em", "Prevista para", "Quem fecha"].every((x) => caixaOS.fatos.includes(x)) && caixaOS.fatos.some((x) => x === "Aberta há" || x === "Levou") &&
    caixaOS.mais && !caixaOS.aberto, JSON.stringify(caixaOS.fatos));
  await mt.keyboard.press("Escape");
  await mt.waitForTimeout(200);
  ok("e o Esc fecha a caixa", await mt.isHidden("#detalhe"));
  // as abas pelo teclado (12/11/2026): só a aberta fica no Tab; setas, Home e End andam; Enter abre. (26/11/2026) Numa
  // linha só: as da linha e o "Mais" (o que não cabe); no menu, as setas para baixo e para cima, e Enter abre
  const focoAba = () => mt.evaluate(() => document.querySelector(".os-host").shadowRoot.activeElement?.id || "");
  const linha = await mt.evaluate(() => { const nav = document.querySelector(".os-host").shadowRoot.querySelector(".abas");
    return [...nav.children].filter((x) => x.classList.contains("aba") && !x.hidden).map((x) => x.id)
      .concat(nav.querySelector("#aba-mais").hidden ? [] : ["aba-mais"]); });
  const tabsZero = await mt.$$eval(".abas .aba[data-aba]", (l) => l.filter((b) => b.tabIndex === 0).map((b) => b.id));
  await mt.focus("#aba-carteira");
  await mt.keyboard.press("ArrowRight");
  const f1 = await focoAba();
  await mt.keyboard.press("End");
  const f2 = await focoAba();
  await mt.keyboard.press("Home");
  const f3 = await focoAba();
  await mt.keyboard.press("ArrowLeft");
  const f4 = await focoAba();
  ok("abas pelo teclado: só a aberta no Tab; seta, End e Home andam pela linha (dando a volta)",
    tabsZero.join() === "aba-carteira" && f1 === linha[linha.indexOf("aba-carteira") + 1] && f2 === linha[linha.length - 1] && f3 === "aba-geral" && f4 === linha[linha.length - 1],
    JSON.stringify({ linha, tabsZero, f1, f2, f3, f4 }));
  const tudo = await mt.evaluate(() => { const s = document.querySelector(".os-host").shadowRoot, nav = s.querySelector(".abas");
    return { grupos: s.querySelectorAll(".aba-grupo-rot").length, total: s.querySelectorAll(".aba[data-aba]:not([hidden])").length,
      noMenu: s.querySelectorAll(".aba-menu .aba[data-aba]").length, altura: Math.round(nav.getBoundingClientRect().height) }; });
  // (03/12/2026) oito: o Avanço e os Indicadores na Desempenho, as Não liberadas e as OS preventivas como visões da Carteira
  ok("as abas numa linha só, sem os grupos: as oito à vista ou no Mais (nenhuma sumiu)", tudo.grupos === 0 && tudo.total === 8 && tudo.altura < 60, JSON.stringify(tudo));
  // o "Mais": abre pelo teclado, a seta anda, Enter abre a aba, e o botão leva o nome dela
  if (tudo.noMenu) {
    await mt.focus("#aba-mais");
    await mt.keyboard.press("Enter");
    await mt.waitForTimeout(150);
    const m1 = await focoAba();
    await mt.keyboard.press("End");
    const m2 = await focoAba();
    await mt.keyboard.press("Enter");
    await mt.waitForTimeout(300);
    const nomeMais = await mt.evaluate(() => document.querySelector(".os-host").shadowRoot.querySelector("#aba-mais .aba-mais-rot").textContent);
    ok("o Mais pelo teclado: abre o menu, End vai na última (Auditoria), Enter abre, e o botão leva o nome dela",
      !!m1 && m2 === "aba-auditoria" && (await mt.getAttribute("#aba-auditoria", "aria-selected")) === "true" && nomeMais === "Auditoria" &&
      await mt.evaluate(() => document.querySelector(".os-host").shadowRoot.querySelector("#aba-menu").hidden), JSON.stringify({ m1, m2, nomeMais }));
  } else ok("o Mais só aparece quando falta lugar (aqui, coube tudo)", await mt.evaluate(() => document.querySelector(".os-host").shadowRoot.querySelector("#aba-mais").hidden));
  await irAba(mt, "carteira");
  await mt.waitForTimeout(200);
  // (21/12/2026, a etapa 3 da auditoria: cada gráfico numa aba só) as programadas × executadas e o backlog por frota
  // saíram do "Mais análises" da Visão geral: eram os mesmos da Programação e da aba Frotas. A programação do período fica
  // na linha do resumo — em novembro (dados de 05/11), a 100001, programada pela previsão da STL para 04/11
  await irAba(mt, "geral");
  await periodoPronto("Mês atual");
  const linhaMes = (await mt.textContent("#resumo-prog")).replace(/\s+/g, " ");
  ok("Visão geral: sem as cópias (programadas × executadas e backlog por frota), com o resto do Mais análises, e a programação do mês na linha do resumo",
    !(await mt.$("#c-progfin")) && !(await mt.$("#c-frotas")) && !!(await mt.$("#c-quem")) && !!(await mt.$("#c-comp")) && !!(await mt.$("#c-cats")) &&
    /Mês atual · [^:]*: 1 programada · 0 executadas \(0%\) · 1 pendente/.test(linhaMes), linhaMes);
  const rotulosDe = (sel) => mt.$$eval(`${sel} svg g.col`, (gs) => gs.map((g) => [...g.querySelectorAll("text")].slice(-2).map((x) => x.textContent).join(" ")));
  await irAba(mt, "programacao");
  await mt.waitForTimeout(300);
  const rotProg = await rotulosDe("#pg-seq");
  ok("e o gráfico das programadas × executadas fica na Programação, com o % de cada período embaixo",
    (await mt.textContent("#pg-seq h2")).startsWith("Programadas × executadas") && rotProg.length > 0, rotProg.join(" | "));
  // (13/11/2026) a lista das OS começa fechada: abre pelo clique num número, na barra ou no "Ver a lista das OS"
  ok("Programação: a lista das OS começa fechada, com o botão para abrir", !(await mt.isVisible("#pg-lista")) &&
    (await mt.textContent('#programacao [data-mais="pg-lista"] > .mais-bt')).includes("Ver a lista das OS"));
  const kpiDe = (sel, rot) => mt.$eval(`${sel} .kpi:has(.rot:text-is("${rot}"))`, (k) => [k.querySelector(".val").textContent, k.querySelector(".pe").textContent]).catch(() => ["?", "?"]);
  const kFin = await kpiDe("#programacao .pg-mov", "Encerradas no período");
  ok("Programação: as encerradas no mês, separadas das programadas (da programação e extra programação)", kFin[0] === "−1" && kFin[1].startsWith("0 da programação · 1 extra programação"), kFin.join(" | "));
  // (13/11/2026) o encerramento e a carteira do período ficam em "Mais análises" da Programação
  await mt.click('#programacao [data-mais="programacao"] > .mais-bt');
  await mt.waitForTimeout(250);
  await mt.click('#programacao .pg-mov .kpi:has(.rot:text-is("Encerradas no período"))');
  await mt.waitForTimeout(500);
  const listaFin = await mt.innerText("#pg-lista");
  ok("e o clique mostra quais, na lista logo abaixo, sem ligar filtro na barra", listaFin.includes("100003") && (await mt.innerText("#chips")).trim() === "", listaFin.slice(0, 120));
  await mt.click("#f-per-ant");
  await mt.waitForTimeout(300);
  ok("a seta do período anda um mês inteiro para trás", (await mt.textContent("#f-periodo-txt")) === "Outubro de 2026", await mt.textContent("#f-periodo-txt"));
  const kOut = await mt.$$eval("#programacao .pg-kpis:not(.pg-mov) .kpi .val", (v) => v.map((x) => x.textContent));
  const kOutMov = await kpiDe("#programacao .pg-mov", "Encerradas no período");
  const notaSemExec = await mt.textContent("#programacao .pg-semexec").catch(() => "");
  // (19/11/2026) executada é a que terminou dentro do período: a 100003 só encerrou em novembro, não conta em outubro
  // (02/12/2026) em outubro a data no dia da abertura ainda programa (o corte é 23/11/2026)
  ok("e em outubro: 2 programadas, nenhuma executada no mês (a 100003 encerrou depois, em novembro), 2 não executadas e 0% de execução; nenhuma encerrada no mês — a 100002, sem ninguém na STL, não conta",
    kOut.join("|") === "2|0|2|0%" && kOutMov[0] === "0" && notaSemExec.startsWith("1 OS com a data no período e ninguém na STL: não conta como programada"),
    kOut.join(" | ") + " · " + kOutMov.join(" | ") + " · " + notaSemExec);
  await mt.click("#programacao .pg-kpis .kpi >> nth=0");
  await mt.waitForTimeout(500);
  const listaOut = await mt.innerText("#pg-lista");
  ok("Programadas: a lista traz quais são (a 100001 e a 100003, com executante)", listaOut.includes("100001") && listaOut.includes("100003") && !listaOut.includes("100002"), listaOut.slice(0, 160));
  const botoesPg = await mt.$$eval("#pg-lista .segm button", (v) => v.map((x) => x.firstChild && x.textContent.replace(/\d+$/, "").trim()));
  // (02/12/2026) e o bloco das reprogramações, com o pacote que traz o histórico (D.reprog)
  // (29/12/2026, pedido do Mateus) a Extra programação à vista, no bloco das novas e encerradas
  ok("a lista da Programação com 8 botões em três blocos — a extra programação no segundo, as reprogramadas no terceiro (o detalhe só quando um número o abre)",
    /^Programadas\|(Pendentes|Não executadas)\|Encerradas\|Sem executante\|Novas\|Encerradas\|Extra programação\|Reprogramadas$/.test(botoesPg.join("|")), botoesPg.join(" | "));
  await mt.click('#pg-lista .segm button:has-text("Sem executante")');
  await mt.waitForTimeout(400);
  ok("e a sem executante fica no grupo dela, à parte", (await mt.innerText("#pg-lista tbody")).includes("100002"), (await mt.innerText("#pg-lista tbody")).slice(0, 120));
  ok("e o avanço das programadas numa barra só", await mt.isVisible("#programacao .pg-avanco-barra"));
  // (13/11/2026) um gráfico só: programadas × executadas, com dia, semana e mês
  const tituloSeq = () => mt.textContent("#pg-seq h2");
  const seqAntes = await tituloSeq();
  await mt.click('#pg-seq .ctl button:has-text("Dia")');
  await mt.waitForTimeout(300);
  const seqDia = await tituloSeq();
  await mt.click('#pg-seq .ctl button:has-text("Mês")');
  await mt.waitForTimeout(300);
  const seqMes = await tituloSeq();
  // (21/12/2026, a auditoria) a troca de regra de 23/11 tracejada no gráfico: mês a mês a série cruza (novembro × dezembro)
  // (o primeiro svg do cartão é o ícone do botão Enviar: o gráfico é o do .graf)
  const trocaDe = () => mt.$$eval("#pg-seq .graf svg .troca-regra text", (ts) => (ts.length ? ts[0].firstChild.textContent : ""));
  // (30/12/2026, a etapa 7) a explicação do tracejado foi da nota de cima para o Como é contado do cartão
  const comoSeq = () => mt.textContent("#pg-seq .como-contado").catch(() => "");
  const trocaMes = await trocaDe(), notaMes = await comoSeq();
  ok("o gráfico programadas × executadas troca entre dia, semana e mês", seqAntes.startsWith("Programadas × executadas") && seqDia.endsWith("dia a dia") &&
    seqMes.endsWith("mês a mês") && (await mt.$$("#pg-seq svg")).length > 0, [seqAntes, seqDia, seqMes].join(" | "));
  await mt.click('#pg-seq .ctl button:has-text("Semana")');
  await mt.waitForTimeout(300);
  const trocaSem = await trocaDe(), notaSem = await comoSeq();
  ok("a troca de regra de 23/11 vem tracejada quando a série cruza a data (mês a mês) e some quando não cruza (as semanas até 16/11)",
    trocaMes === "23/11: regra nova" && notaMes.includes("Tracejado: desde 23/11/2026") && trocaSem === "" && !notaSem.includes("Tracejado"),
    JSON.stringify([trocaMes, trocaSem, notaMes.slice(-80)]));
  // (19/11/2026) o cartão do plano de segunda saiu da tela; o plano curto guardado na publicação continua (conferido abaixo).
  await periodoPronto("Semana atual");
  // duas cópias antigas (dias/), de duas segundas. Na de 02/11 a 100003 ainda estava aberta, programada para 03/11, e a 100001
  // para 04/11: hoje (dados de 05/11) a 100003 terminou em 03/11 (cumprida) e a 100001 segue aberta (pendente: a semana está
  // em curso). Na de 26/10, só a 100003, programada para 27/10 — e ela terminou depois do domingo 01/11 (não cumprida)
  await mt.evaluate(async () => {
    const atual = await (await mkt.nuvem.baixarArquivo("painel-os", "atual.json.gz")).arrayBuffer();
    const ler = async () => JSON.parse(await new Response(new Blob([atual]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
    const gz = (o) => new Response(new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
    const copia = async (dia, mudar) => {
      const pk = await ler();
      for (const a of pk.D.os) if (mudar[a[0]]) Object.assign(a, mudar[a[0]]);
      await mkt.nuvem.subirArquivo("painel-os", `dias/${dia}.json.gz`, await gz({ meta: pk.meta, D: pk.D }), "application/gzip", { substituir: true });
      return pk.D.os.length;
    };
    // (19/11/2026) e a 100002, com a data na semana e ninguém na STL: fora do plano por falta de executante
    const n = await copia("2026-11-02", { 100003: { 19: "2026-11-03", 6: "A", 7: "" }, 100001: { 19: "2026-11-04" }, 100002: { 19: "2026-11-05" } });
    await copia("2026-10-26", { 100003: { 19: "2026-10-27", 6: "A", 7: "" } });
    // (19/11/2026) e uma versão de 19/10 que só existe no índice, com o plano guardado (a 100001) e sem o arquivo dela em
    // versoes/: se os Indicadores tentassem baixá-la, a semana ficaria fora
    await mkt.nuvem.subirArquivo("painel-os", "importacoes.json.gz", await gz([{ base: "2026-10-26", gerado_em: "2026-10-26T11:00:00.000Z", total: n },
      { base: "2026-11-02", gerado_em: "2026-11-02T11:00:00.000Z", total: n },
      { id: "2026-10-19_090000_leve", tipo: "atualização", base: "2026-10-19", publicado_em: "2026-10-19T12:00:00.000Z", total: n,
        planos: { "2026-10-19": [["10101|100001", "F-TESTE", "C"]], "2026-10-26": [] } }]), "application/gzip", { substituir: true });
    // a publicação feita lá em cima guardou, na linha dela, o plano da semana dela e o da seguinte
    const idx = (await ler()).meta.importacoes || [];
    return idx.filter((l) => l.planos).map((l) => Object.keys(l.planos));
  }).then((planosPub) => {
    const segundas = planosPub.flat();
    ok("a publicação guarda na linha da versão o plano curto da semana dela e o da seguinte (só segundas-feiras)",
      planosPub.length > 0 && segundas.every((s) => new Date(s + "T00:00:00Z").getUTCDay() === 1), JSON.stringify(planosPub));
  });
  await mt.reload({ waitUntil: "networkidle" });
  await mt.waitForSelector("#aba-programacao", { state: "attached", timeout: 30000 });
  await irAba(mt, "programacao");
  await periodoPronto("Semana atual");
  // (19/11/2026) o plano de segunda saiu da tela (na segunda o Protheus ainda não tem a programação da semana). Na
  // semana 45 (dados de 05/11), a 100001 está programada pela previsão da STL (04/11) e segue aberta
  // (21/12/2026, a etapa 3) a Programação abre com os 4 números, o gráfico semana a semana e o por executante (fora do
  // "Mais análises"); a próxima semana vem logo depois
  await mt.waitForSelector("#pg-seq", { timeout: 15000 });
  const ordemPg = await mt.$$eval("#programacao .grade > .cartao", (l) => l.map((x) => x.id).filter(Boolean).slice(0, 6));
  const execNoMais = !!(await mt.$('#programacao .mais-analises[data-mais="programacao"] #pg-exec'));
  ok("a Programação abre com os 4 números, o gráfico semana a semana, o por executante, a próxima semana, o A programar e as reprogramações — sem o cartão do plano de segunda",
    ordemPg.join("|") === "pg-topo|pg-seq|pg-exec|pg-prox|pg-aprog|pg-reprog" && !execNoMais && !(await mt.$("#pg-ader")), ordemPg.join("|"));
  // (21/12/2026, a etapa 4 da auditoria) o que falta programar, no export de 05/11: a 100001 (a última data, a previsão da
  // STL de 04/11, já passou e ela não terminou); a 100002 é não liberada: fica fora, contada na nota
  const kAp = await mt.$$eval("#pg-aprog .kpi", (v) => v.map((k) => k.querySelector(".rot").textContent.trim() + "=" + k.querySelector(".val").textContent));
  const notaAp = ((await mt.textContent("#pg-aprog .pg-ap-nl").catch(() => "")) || "").replace(/\s+/g, " ");
  ok("A programar: nenhuma sem data, nenhuma com data e sem executante, 1 com a data passada (a 100001); a não liberada fora, na nota",
    kAp.join("|") === "Sem data programada=0|Com data, sem executante=0|A data passou=1" && /^Fora da conta: 1 OS não liberada nessas condições/.test(notaAp),
    kAp.join(" | ") + " · " + notaAp);
  await mt.click('#pg-aprog .kpi:has(.rot:text-is("A data passou"))');
  await mt.waitForTimeout(500);
  const apLista = await mt.$$eval("#pg-lista tbody tr", (v) => v.map((tr) => (tr.querySelector('td[data-k="os"]') || {}).textContent || ""));
  const apBotoes = await mt.$$eval('#pg-lista .segm[aria-label="A programar"] button', (v) => v.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  ok("o número abre a lista com os três grupos do A programar juntos, e a 100001 no da data passada", apLista.length === 1 && /100001/.test(apLista[0]) &&
    apBotoes.join("|") === "Sem data programada0|Com data, sem executante0|A data passou1", JSON.stringify(apLista) + " · " + apBotoes.join(" | "));
  // (30/12/2026, a etapa 11) o cartão começa por esta semana, dia a dia (nos dados de teste, nada nela); a próxima, a um toque
  const semEsta = (await mt.textContent("#pg-prox")).replace(/\s+/g, " ");
  const segSemana = await mt.$$eval('#pg-prox .seg[aria-label="Qual semana"] button', (v) => v.map((b) => b.textContent + (b.getAttribute("aria-pressed") === "true" ? "*" : "")));
  ok("o cartão da semana começa por esta semana, dia a dia, com a troca Esta semana · Próxima semana (nos dados de teste, nada programado nela)",
    /Esta semana, dia a dia/.test(semEsta) && /Nada programado no Protheus para esta semana/.test(semEsta) && segSemana.join("|") === "Esta semana*|Próxima semana" &&
    !(await mt.$('#pg-prox .seg[aria-label="Ver esta semana"]')), segSemana.join("|") + " · " + semEsta.slice(0, 200));
  await mt.click('#pg-prox .seg[aria-label="Qual semana"] button:has-text("Próxima semana")');
  await mt.waitForTimeout(300);
  ok("e a próxima semana sem nada programado não tem a troca Por dia · Por executante", !(await mt.$('#pg-prox .seg[aria-label="Ver a próxima semana"]')));
  const prox = (await mt.textContent("#pg-prox")).replace(/\s+/g, " ");
  ok("a próxima semana, com as datas dela: nos dados de teste, nada programado", /Programado para a próxima semana/.test(prox) &&
    /Nada programado no Protheus para a próxima semana/.test(prox), prox.slice(0, 200));
  const kSem = await mt.$$eval("#programacao .pg-top .kpi .val", (v) => v.map((x) => x.textContent));
  ok("e a semana 45 pela data da STL: a 100001 (prevista para 04/11) é programada, ainda não executada", kSem.join("|") === "1|0|1|0%", kSem.join(" | "));
  // (02/12/2026) a coluna Programada para mostra a data que põe a OS no período: aqui, a previsão da STL, marcada — a
  // lista mostrava só a da STJ, e a OS programada pela STL parecia sem data
  await mt.click("#programacao .pg-top .kpi >> nth=0");
  await mt.waitForTimeout(500);
  const progCel = await mt.$$eval("#pg-lista tbody tr", (v) => v.map((tr) => [(tr.querySelector('td[data-k="os"]') || {}).textContent || "",
    ((tr.querySelector('td[data-k="progEm"]') || {}).textContent || "").replace(/\s+/g, " ").trim()]));
  ok("a coluna Programada para mostra a data que programa a OS no período — a da previsão da STL vem marcada", progCel.length === 1 && /100001/.test(progCel[0][0]) &&
    progCel[0][1] === "04/11/2026 STL", JSON.stringify(progCel));
  // (02/12/2026, pedido do Mateus) no gráfico, as programadas fechadas depois da semana vão em cima das executadas: a
  // 100003, programada para 25/10 (semana 43), encerrou em 03/11
  const legSeq = (await mt.textContent("#pg-seq .legenda")).replace(/\s+/g, " ");
  await mt.hover('#pg-seq svg g.col:has-text("S43")');
  await mt.waitForTimeout(300);
  const dicaS43 = ((await mt.textContent("#dica")) || "").replace(/\s+/g, " ");
  ok("no gráfico semana a semana, as programadas fechadas depois da semana ficam em cima das executadas: na S43, a 100003 (encerrada em 03/11)",
    legSeq.includes("Encerradas depois da semana") && /Encerradas depois do período\s*1 · 100%/.test(dicaS43) && /Não executadas\s*0/.test(dicaS43),
    legSeq + " · " + dicaS43.slice(0, 260));
  // (29/12/2026) a terceira coluna da extra programação saiu no mesmo dia, a pedido do Mateus (o gráfico ficou poluído): o
  // semana a semana volta às duas colunas — nem na legenda, nem na dica, nem nos dados do Enviar
  await mt.mouse.move(2, 2);
  await mt.hover('#pg-seq svg g.col:has-text("S45")');
  await mt.waitForTimeout(300);
  const dicaS45 = ((await mt.textContent("#dica")) || "").replace(/\s+/g, " ");
  const cabSeq = await mt.$eval("#pg-seq .graf", (e) => (e._dados && e._dados.cab ? e._dados.cab.join("|") : ""));
  ok("o gráfico semana a semana com as duas colunas de antes: a extra programação não está nele (nem na legenda, na dica ou nos dados do Enviar)",
    !legSeq.includes("Extra programação") && !/Extra programação/.test(dicaS45) && cabSeq === "Período|Programadas|Executadas|Encerradas depois da semana" &&
    !(await mt.$('#pg-seq svg path[data-k="finFora"]')) && (await mt.$$("#pg-seq svg g.col")).length > 0, legSeq + " · " + cabSeq + " · " + dicaS45.slice(0, 300));
  // (29/12/2026, pedido do Mateus: "quero poder ver as OS que foram extra programadas") no "Programadas e encerradas" do
  // "Mais análises", a parte laranja das encerradas (a extra programação) abre a lista delas no período da coluna; na
  // lista, o grupo fica à vista, ao lado de Novas e Encerradas. Na S45, a 100003 — programada para a S43, encerrada em 03/11
  const maisPg = '#programacao [data-mais="programacao"] > .mais-bt';
  const abriMaisPg = (await mt.getAttribute(maisPg, "aria-expanded")) !== "true";
  if (abriMaisPg) { await mt.click(maisPg); await mt.waitForTimeout(250); }
  await mt.click('#pg-seq-fin svg g.col:has-text("S45") path[data-k="finFora"]');
  await mt.waitForTimeout(600);
  const extraLista = await mt.evaluate(() => { const l = document.querySelector(".os-host").shadowRoot.querySelector("#pg-lista");
    return { os: [...l.querySelectorAll("tbody tr")].map((tr) => (tr.querySelector('td[data-k="os"]') || {}).textContent || ""),
      grupo: ((l.querySelector('.segm button[aria-pressed="true"]') || {}).textContent || "").replace(/\s+/g, " ").trim(),
      bloco: [...l.querySelectorAll('.segm[aria-label="Novas e encerradas no período"] button')].map((b) => b.textContent.replace(/\s+/g, " ").trim()) }; });
  ok("e no Programadas e encerradas, a parte da extra programação abre a lista delas no período (a 100003), com o grupo à vista ao lado de Novas e Encerradas",
    extraLista.os.length === 1 && /100003/.test(extraLista.os[0]) && /^Extra programação ?1$/.test(extraLista.grupo) &&
    extraLista.bloco.some((b) => /^Extra programação/.test(b)), JSON.stringify(extraLista));
  if (abriMaisPg) { await mt.click(maisPg); await mt.waitForTimeout(250); }
  await mt.mouse.move(2, 2);
  // (02/12/2026, pedido do Mateus) imprimir a programação da semana: a caixa abre na semana da barra (a 45), com as mesmas
  // OS da conta — a 100001, pela previsão da STL. (03/12/2026) A folha é simples, para os funcionários: o que há para a
  // semana, executante por executante, sem dividir por dia (nem a situação, as horas ou o resumo); em PDF e na lista do Excel
  ok("o cartão da Programação tem o Imprimir a semana; o da próxima semana, sem nada programado, não", await mt.isVisible("#pg-topo .imp-prog") && !(await mt.$("#pg-prox .imp-prog")));
  await mt.click("#pg-topo .imp-prog");
  await mt.waitForSelector("#detalhe .folha-resumo", { timeout: 5000 });
  const semImp = await mt.$$eval('#detalhe input[name="prog-semana"]', (v) => v.map((r) => (r.checked ? "* " : "") + r.closest("label").textContent.replace(/\s+/g, " ").trim()));
  const resImp = async () => (await mt.textContent("#detalhe .folha-resumo")).replace(/\s+/g, " ");
  const resSem = await resImp();
  ok("a caixa: a semana passada, esta, a próxima e a da barra (a 45, marcada, com 1 programada), sem a escolha do dia a dia; vai sair a 100001, para 1 executante",
    semImp.length === 4 && /^Semana passada/.test(semImp[0]) && /^Esta semana/.test(semImp[1]) && /^Próxima semana/.test(semImp[2]) &&
    semImp[3] === "* A semana escolhida na barrasemana 45 · 02/11 a 08/111" && !(await mt.$('#detalhe input[name="prog-por"]')) &&
    resSem === "Vai sair: semana 45 · 02/11 a 08/11 · 1 OS programada em 1 frota, para 1 executante.", semImp.join(" | ") + " · " + resSem);
  const [dImp] = await Promise.all([mt.waitForEvent("download", { timeout: 20000 }), mt.click('#detalhe button:has-text("Baixar o PDF")')]);
  const tImp = (await readFile(await dImp.path())).toString("latin1");
  ok("a programação da semana sai em PDF, simples: o título, o executante com os serviços dele e a 100001 — sem o dia, a situação e o resumo",
    tImp.startsWith("%PDF-") && dImp.suggestedFilename() === "programacao-semana-45-2026-11-02.pdf" && tImp.includes("Programação da semana 45 · 02/11 a 08/11/2026") &&
    tImp.includes("Fulano de Teste · 1 serviço") && tImp.includes("100001") && !tImp.includes("QUARTA-FEIRA") && !tImp.includes("Liberada") &&
    !tImp.includes("Resumo por executante") && !tImp.includes("00000000191"), dImp.suggestedFilename());
  // (08/12/2026, pedido do Mateus: "ficaram simples demais") a descrição da OS voltou para a folha, embaixo do serviço
  ok("e com a descrição da OS embaixo do serviço, como antes da folha simples",
    tImp.includes("Serviço e descrição da OS") && tImp.includes("VAZAMENTO DE AR NO CILINDRO DO FREIO TRASEIRO, LADO ESQUERDO"), dImp.suggestedFilename());
  // uma página para cada executante, para entregar a folha de cada um
  await mt.click('#detalhe label:has-text("Uma página para cada executante")');
  const [dImpP] = await Promise.all([mt.waitForEvent("download", { timeout: 20000 }), mt.click('#detalhe button:has-text("Baixar o PDF")')]);
  const tImpP = (await readFile(await dImpP.path())).toString("latin1");
  ok("e com uma página para cada executante, a mesma folha", dImpP.suggestedFilename() === "programacao-semana-45-2026-11-02.pdf" && tImpP.includes("Fulano de Teste · 1 serviço"),
    dImpP.suggestedFilename());
  await mt.click('#detalhe label:has-text("Uma página para cada executante")');
  const [dImpX] = await Promise.all([mt.waitForEvent("download", { timeout: 20000 }), mt.click('#detalhe button:has-text("Baixar a lista (Excel)")')]);
  const lImpX = (await readFile(await dImpX.path())).toString("utf8").split("\r\n");
  ok("e a lista para o Excel: uma linha por OS, com o dia, de onde veio a data e as colunas para marcar — sem o CPF de quem abriu",
    dImpX.suggestedFilename() === "programacao-semana-45-2026-11-02.csv" && lImpX.length === 2 &&
    lImpX[0] === "\ufeffDia;Dia da semana;OS;Filial;Tipo;Frota;Equipamento;Código do serviço;Serviço;Observação;Situação hoje;Data programada pela;Com executante;Executantes;Horas previstas;Especialidade prevista;Feita;Anotação" &&
    lImpX[1].startsWith("04/11/2026;quarta;100001;") && lImpX[1].includes(";Previsão da mão de obra na STL;Sim;") && !lImpX.join("").includes("00000000191"), lImpX.join(" ⏎ "));
  await mt.keyboard.press("Escape");
  await mt.waitForTimeout(200);
  // os Indicadores somam as semanas já fechadas do período, cada uma pela conta da Programação
  await irAba(mt, "indicadores");
  await periodoPronto("Mês anterior");
  await mt.waitForTimeout(400);
  const indAd = await mt.$eval('#c-ind-kpis .kpi:has(.rot:text-is("Aderência à programação"))', (k) => [k.querySelector(".val").textContent, k.querySelector(".regra").textContent]);
  ok("Indicadores: a aderência de outubro semana a semana — a 100003 (programada para 25/10) terminou depois da semana dela",
    indAd[0] === "0%" && indAd[1] === "da 1 programada (data na STJ ou previsão na STL, com executante) de 4 semanas já fechadas, 0 terminaram dentro da semana",
    indAd.join(" | "));
  // as cópias e o índice de mentira saem do bucket: a Auditoria (mais adiante) conta só as cópias desta atualização
  await mt.evaluate(async () => {
    for (const c of ["dias/2026-11-02.json.gz", "dias/2026-10-26.json.gz", "importacoes.json.gz"]) await mkt.nuvem.apagarArquivo("painel-os", c);
  });
  await mt.reload({ waitUntil: "networkidle" });
  await mt.waitForSelector("#aba-carteira", { state: "attached", timeout: 30000 });
  // a aba OS preventivas: a 100007, em aberto
  await irAba(mt, "preventivas");
  await mt.waitForSelector("#prev-topo .kpi", { timeout: 10000 });
  const kPrev = await mt.$$eval("#prev-topo .kpi .val", (v) => v.map((x) => x.textContent));
  ok("a aba OS preventivas: 1 em aberto, e a lista traz a 100007", kPrev[0] === "1" && (await mt.innerText("#prev-lista")).includes("100007"), kPrev.join(" | "));
  // (19/11/2026) em outubro, a 100007 tem a data programada (05/10) e ninguém na STL: a linha diz, e o Ver quais deixa só ela na lista
  await periodoPronto("Mês anterior");
  const semPrev = await mt.textContent("#prev-topo .pg-semexec").catch(() => "");
  ok("preventivas: a com data no período e sem executante não conta, e a linha diz quantas", semPrev.startsWith("1 preventiva com a data no período e ninguém na STL: não conta como programada"), semPrev);
  await mt.click('#prev-topo .pg-semexec button:has-text("Ver quais")');
  await mt.waitForTimeout(400);
  const listaSemPrev = await mt.innerText("#prev-lista");
  ok("e o Ver quais deixa só elas na lista; o mesmo botão volta para todas", listaSemPrev.includes("com data no período e sem executante") && listaSemPrev.includes("100007") &&
    (await mt.textContent("#prev-topo .pg-semexec button")) === "Mostrar todas na lista", listaSemPrev.slice(0, 160));
  await mt.click('#prev-topo .pg-semexec button');
  await mt.waitForTimeout(300);
  ok("e volta", !(await mt.innerText("#prev-lista")).includes("com data no período e sem executante"));
  // o avanço: na semana 45 (02 a 08/11, dados de 05/11) tinha 3 no começo, nenhuma nova, 1 encerrada, ficou com 2
  await irAba(mt, "avanco");
  await periodoPronto("Semana atual");
  await mt.waitForSelector(".av-kpis", { timeout: 10000 });
  const av = await mt.$$eval(".av-kpis .kpi .val", v => v.slice(0, 4).map(x => x.textContent).join("|"));
  ok("aba Avanço: backlog inicial 3, nenhuma nova, 1 encerrada, backlog final 2", av === "3|0|−1|2", av);
  // (16/11/2026) a progressão da carteira, como a dos controladores: a mesma conta, semana a semana, à vista
  const prog = await mt.$$eval("#av-progressao svg .col", (cs) => cs.map((c) => [".v-fim", ".v-novas", ".v-enc"].map((q) => c.querySelector(q).textContent)
    .concat([...c.querySelectorAll("text")].map((x) => x.textContent).find((x) => /^S\d+$/.test(x))).join(",")));
  ok("a progressão da carteira: 12 semanas, e a da barra (S45) com 2 no fim, nenhuma nova e 1 encerrada", prog.length === 12 && prog.at(-1) === "2,0,1,S45",
    prog.slice(-3).join(" | "));
  ok("e duas faixas, cada uma na sua escala (nenhum eixo do lado direito)", (await mt.$$("#av-progressao .graf svg > path")).length === 3 && await mt.isVisible("#av-progressao"));
  await mt.hover("#av-progressao svg .col >> nth=11");
  const dicaProg = (await mt.innerText("#dica")).replace(/\s+/g, " ");
  ok("passar o mouse numa semana mostra a conta dela (3 no início, 1 encerrada, 2 no fim)", /Carteira no início\s*3/.test(dicaProg) && /Encerradas\s*1/.test(dicaProg) &&
    /Carteira no fim\s*2/.test(dicaProg) && /Variação\s*−1/.test(dicaProg), dicaProg);
  await mt.click("#av-progressao svg .col >> nth=10");
  await mt.waitForTimeout(300);
  ok("e o clique numa semana leva a barra para ela (S44: 26/10 a 01/11)", (await mt.textContent("#f-periodo-txt")).startsWith("Semana 44 · 26/10 a 01/11"), await mt.textContent("#f-periodo-txt"));
  await periodoPronto("Semana atual");
  // (13/11/2026) a conferência fica em "Detalhes da análise", fechada; um clique mostra
  const detAv = '#avanco [data-mais="av-detalhes"] > .mais-bt';
  const detFechado = !(await mt.isVisible("#av-conferencia"));
  await mt.click(detAv);
  await mt.waitForTimeout(250);
  const concil = await mt.innerText("#av-conferencia");
  ok("a conferência do backlog (em 'Detalhes da análise'): 3 + 0 − 1 − 0 = 2, e a conta fecha", detFechado && concil.includes("A conta fecha") &&
    /Backlog final calculado\s+2/.test(concil), concil.replace(/\s+/g, " ").slice(0, 300));
  await mt.click(detAv);
  await mt.waitForTimeout(150);
  // o clique num número abre a lista das OS dele
  await mt.click('.av-kpis button.kpi:has-text("Encerradas")');
  await mt.waitForTimeout(400);
  ok("e o clique em Encerradas abre a lista, com a OS encerrada em 03/11", (await mt.innerText("#av-lista")).includes("100003"));
  await periodoPronto("Mês anterior");
  const out = await mt.$$eval(".av-kpis .kpi .val", v => v.slice(0, 4).map(x => x.textContent).join("|"));
  ok("em outubro: nada no começo, entraram 3, nenhuma encerrada, ficaram 3", out === "0|+3|0|3", out);
  // (14/12/2026) "reduzir movimento" ligado no aparelho: a troca de aba do painel não anima nada (nem conta o número);
  // desligado, a aba entra com movimento
  await mt.emulateMedia({ reducedMotion: "reduce" });
  await irAba(mt, "auditoria");
  await mt.waitForTimeout(100);
  await irAba(mt, "geral");
  const semMov = await mt.evaluate(() => { const s = document.querySelector(".os-host").shadowRoot;
    return { entra: s.querySelectorAll(".entra").length, conta: s.querySelectorAll("[data-conta]").length, kpis: s.querySelectorAll("#kpis .kpi").length }; });
  await mt.emulateMedia({ reducedMotion: "no-preference" });
  await irAba(mt, "programacao");
  const comMov = await mt.evaluate(() => ({ entra: document.querySelector(".os-host").shadowRoot.querySelectorAll(".entra").length }));
  ok("com 'reduzir movimento' no aparelho, a troca de aba do painel não anima nada; sem ele, a aba entra com movimento",
    semMov.kpis > 0 && semMov.entra === 0 && semMov.conta === 0 && comMov.entra > 0, JSON.stringify({ semMov, comMov }));
  await mt.waitForTimeout(1300);
  // a auditoria (11/11/2026): o funil do Protheus ao painel, os pontos de atenção e as cópias guardadas
  await irAba(mt, "auditoria");
  await mt.waitForSelector("#aud-funil", { timeout: 10000 });
  await mt.waitForFunction(() => !/Lendo/.test(document.querySelector(".os-host").shadowRoot.querySelector("#aud-comparar").textContent), null, { timeout: 15000 });
  const funil = (await mt.innerText("#aud-funil")).replace(/\s+/g, " ");
  ok("Auditoria: do Protheus ao painel, cada linha da STJ contada (as de outra frota ficam de fora, com o motivo)",
    funil.includes("Todas as linhas estão contadas") && /OS no painel 6 · corretivas \(a carteira\) 5 · preventivas \(aba OS preventivas\) 1/.test(funil), funil.slice(0, 500));
  const cSTJ = (await mt.innerText("#aud-stj")).replace(/\s+/g, " ");
  ok("Conferir com a STJ (outubro): 3 abertas no mês, 1 hoje encerrada e 2 em aberto; nenhuma encerrada no mês pela data de fim",
    cSTJ.includes("OS abertas no período (Dt. Original) 3 · hoje encerradas (Término = Sim) 1 · hoje em aberto 2 Encerradas no período (pela data de fim) 0"), cSTJ.slice(0, 260));
  ok("e a comparação pede duas cópias (só há a desta atualização)", (await mt.innerText("#aud-comparar")).includes("Só há a cópia de 05/11/2026"), await mt.innerText("#aud-comparar"));
  // (30/12/2026, a etapa 7: o computador mais limpo) a explicação das contas recolhida no Como é contado (fechado), os números
  // e o resultado à vista; os pontos de atenção com a linha curta à vista e a explicação inteira no Como é contado do cartão
  const e7 = await mt.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, como = (id) => s.querySelector(`#${id} .como-contado`);
    // o que está num <details> fechado não está à vista (o getClientRects dele ainda devolve a caixa no Chromium)
    const vis = (e) => !!e && !e.closest("details:not([open])") && !!e.getClientRects().length && getComputedStyle(e).visibility !== "hidden";
    const pontoSemAb = [...s.querySelectorAll("#aud-atencao .aud-pontos li")].find((li) => /Sem data de abertura/.test(li.textContent));
    return { stj: como("aud-stj") && !como("aud-stj").open && /A STJ traz também as preventivas/.test(como("aud-stj").textContent),
      stjNotaVis: [...s.querySelectorAll("#aud-stj .concil-notas li")].some(vis), funil: !!como("aud-funil") && !como("aud-funil").open,
      conf: !!como("av-conferencia"), pontoCurto: pontoSemAb ? pontoSemAb.querySelector("span").textContent : "",
      pontoComo: como("aud-atencao") ? como("aud-atencao").textContent : "" };
  });
  ok("Auditoria no computador mais limpo: a explicação das contas no Como é contado, fechado; os pontos de atenção com a linha curta e a explicação inteira a um clique",
    e7.stj && !e7.stjNotaVis && e7.funil && e7.conf && e7.pontoCurto === "Ficam fora das contas do período." &&
    e7.pontoComo.includes("Sem data de abertura: Ficam fora das contas do período (não se sabe quando entraram)."),
    JSON.stringify({ ...e7, pontoComo: e7.pontoComo.slice(0, 160) }));
  // (21/12/2026, a etapa 2 da auditoria) a contagem da Dt. Original também pede duas cópias: sem o botão, e sem o Enviar vazio
  const dtoUma = await mt.evaluate(() => { const c = document.querySelector(".os-host").shadowRoot.querySelector("#aud-dtorig");
    return { txt: c.textContent, botoes: [...c.querySelectorAll("button")].map((b) => b.textContent) }; });
  ok("e a Dt. Original mudada diz que ainda não há cópias para comparar (nenhum botão)",
    dtoUma.txt.includes("Ainda não há cópias guardadas para comparar") && dtoUma.botoes.length === 0, JSON.stringify(dtoUma));
  ok("e o histórico das atualizações tem a linha desta", (await mt.innerText("#aud-historico")).includes("05/11/2026"), (await mt.innerText("#aud-historico")).slice(0, 200));
  // o período das finalizadas no calendário (09/11/2026): um pronto, e depois o começo e o fim clicando
  await irAba(mt, "geral");
  await mt.click("#f-periodo");
  await mt.waitForSelector("#pop .cal-dia");
  await mt.click('#pop .per-op:has-text("Em 2026")');
  await mt.waitForTimeout(300);
  ok("período pronto: entra na barra e a caixa fecha", (await mt.textContent("#f-periodo-txt")).startsWith("Em 2026") && await mt.isHidden("#pop"),
    await mt.textContent("#f-periodo-txt"));
  await mt.click("#f-periodo");
  await mt.click('#pop .cal-dia[data-dia="2026-11-02"]');
  await mt.click('#pop .cal-dia[data-dia="2026-11-04"]');
  await mt.waitForTimeout(300);
  const verPer = await mt.textContent("#veredito");
  ok("no calendário, o começo e o fim: só a OS encerrada em 03/11 conta como encerrada (a carteira de 3 para 2)", (await mt.textContent("#f-periodo-txt")) === "De 02/11/2026 a 04/11/2026" &&
    (await mt.textContent("#rot-resumo")) === "De 02/11/2026 a 04/11/2026" && /caiu de 3 para 2 OS/.test(verPer), verPer);
  ok("o dia depois do export não se escolhe", await mt.evaluate(() => { const s = document.querySelector(".os-host").shadowRoot; s.querySelector("#f-periodo").click(); const b = s.querySelector('#pop .cal-dia[data-dia="2026-11-06"]'); return !!b && b.disabled; }));
  await mt.keyboard.press("Escape");
  // as frotas em colunas: uma por frota, a das abertas empilhada por liberação; clicar abre a frota
  // (21/12/2026, a etapa 3: cada gráfico numa aba só) o backlog por frota mora só na aba Frotas
  await irAba(mt, "frotas");
  await mt.waitForTimeout(300);
  await abrirMaisFrotas(mt);
  ok("o backlog por frota (padrão do PCM): uma barra deitada para cada frota com OS", (await mt.$$("#fr-backlog .graf svg .col")).length === 2);
  await mt.click("#fr-backlog .graf svg .col >> nth=1");
  await mt.waitForTimeout(400);
  ok("clicar numa frota do gráfico abre a ficha dela", mt.url().endsWith("#/os?aba=frotas") && (await mt.innerText("#chips")).includes("F-255"), mt.url());
  await mt.click('#chips button[aria-label^="Tirar o filtro Frota"]');
  await mt.click("#f-periodo");
  await mt.click('#pop .per-op:has-text("Últimas 12 semanas")');
  await mt.waitForTimeout(300);
  // os downloads do painel — a lista em CSV, o gráfico em imagem e a carteira em PDF (o gerador carrega
  // de vendor/ só agora) —, todos debaixo da política de conteúdo da página
  await irAba(mt, "carteira");
  await mt.waitForTimeout(500);
  const [dCSV] = await Promise.all([mt.waitForEvent("download", { timeout: 8000 }), mt.click("#carteira .baixar-csv >> visible=true")]);
  const tCSV = await readFile(await dCSV.path(), "utf8");
  ok("a lista da carteira sai em CSV para o Excel: cabeçalho e as OS", tCSV.startsWith("\uFEFFOS;Filial;Frota;") && tCSV.includes("100001"), tCSV.slice(0, 80));
  await irAba(mt, "frotas");
  await mt.waitForTimeout(500);
  await abrirMaisFrotas(mt);
  // mandar no grupo (10/11/2026): o Enviar de cada cartão abre o menu — imagem (copiar, baixar) e os números
  await mt.click("#fr-backlog .baixar");
  const itensEnv = await mt.$$eval("#fr-backlog .menu-env button b", (v) => v.map((x) => x.textContent));
  ok("o Enviar de um gráfico oferece a imagem e os números", itensEnv.includes("Baixar imagem") && itensEnv.includes("Baixar os números"), itensEnv.join(" | "));
  const [dPNG] = await Promise.all([mt.waitForEvent("download", { timeout: 8000 }), mt.click('#fr-backlog .menu-env button:has-text("Baixar imagem")')]);
  const bPNG = await readFile(await dPNG.path());
  ok("um gráfico sai como imagem PNG", bPNG.subarray(1, 4).toString() === "PNG", dPNG.suggestedFilename());
  // (12/11/2026) a identidade nas imagens: o logo da Makro no rodapé (o X vermelho dele, no canto de baixo à direita)
  const xVermelho = (png, canto) => mt.evaluate(async ([b64, cnt]) => {
    const bits = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const im = await createImageBitmap(new Blob([bits], { type: "image/png" }));
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
    const g = c.getContext("2d"); g.drawImage(im, 0, 0);
    const w = Math.round(im.width * cnt.w), h = Math.round(im.height * cnt.h);
    const px = g.getImageData(im.width - w, cnt.embaixo ? im.height - h : 0, w, h).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 180 && px[i + 1] < 90 && px[i + 2] < 90) n++;
    return n;
  }, [png.toString("base64"), canto]);
  const xCartao = await xVermelho(bPNG, { w: 0.15, h: 0.06, embaixo: true });
  ok("e leva o logo da Makro no rodapé", xCartao > 20, `${xCartao} pontos do X vermelho`);
  await mt.click("#fr-backlog .baixar");
  const [dNum] = await Promise.all([mt.waitForEvent("download", { timeout: 8000 }), mt.click('#fr-backlog .menu-env button:has-text("Baixar os números")')]);
  const tNum = await readFile(await dNum.path(), "utf8");
  ok("e os números do gráfico saem em planilha: as frotas e as colunas", tNum.includes("Frota;Encerradas no período;Abertas;Total") && tNum.includes("F-255"), tNum.slice(0, 240));
  await mt.click("#fr-backlog .baixar");
  await mt.keyboard.press("Escape");
  ok("o Esc fecha o menu do Enviar", await mt.isHidden("#fr-backlog .menu-env"));
  // o cartão só de números (o Avanço) também sai como imagem
  await irAba(mt, "avanco");
  await mt.waitForSelector(".av-kpis", { timeout: 10000 });
  await mt.click("#avanco .cartao >> nth=0 >> .baixar");
  const [dAv] = await Promise.all([mt.waitForEvent("download", { timeout: 8000 }), mt.click('#avanco .menu-env:visible button:has-text("Baixar imagem")')]);
  ok("o cartão de números do Avanço sai como imagem", (await readFile(await dAv.path())).subarray(1, 4).toString() === "PNG", dAv.suggestedFilename());
  // (21/12/2026, a etapa 3 da auditoria) o Enviar só aparece quando o cartão tem o que mandar: ele abria um menu vazio
  // na conferência do backlog, na próxima semana sem programação e em cartões da Auditoria. Aba por aba, cada cartão à
  // vista: Enviar à vista ⇔ gráfico, número (.kpi) ou números guardados (data-dados)
  const envios = {};
  for (const aba of ["geral", "programacao", "carteira", "pendentes", "preventivas", "executantes", "frotas", "auditoria", "avanco"]) {   // o Avanço por último: o relatório volta a ele
    await irAba(mt, aba);
    await mt.waitForTimeout(500);
    envios[aba] = await mt.evaluate(() => [...document.querySelector(".os-host").shadowRoot.querySelectorAll(".cartao[data-imagem]")].filter((c) => c.getClientRects().length)
      .map((c) => { const env = c.querySelector(".acoes .env"), tem = !!c.querySelector(".graf svg, .kpi, [data-dados]");
        return { id: c.id || (c.querySelector("h2") || {}).textContent || "?", tem, ve: !!env && !env.hidden && !!env.getClientRects().length }; }));
  }
  const todosEnv = Object.values(envios).flat(), errados = todosEnv.filter((x) => x.tem !== x.ve);
  const doId = (id) => todosEnv.find((x) => x.id === id) || {};
  ok("o Enviar só com o que mandar: em toda aba, à vista só no cartão com gráfico, número ou tabela; a conferência do backlog e os cartões da Auditoria sem ele",
    todosEnv.length > 20 && !errados.length && doId("av-conferencia").ve === false && doId("aud-funil").ve === false && doId("aud-atencao").ve === false &&
    doId("aud-stj").ve === false && doId("aud-comparar").ve === false && doId("fr-backlog").ve === true && doId("pg-seq").ve === true && doId("c-evolucao").ve === true,
    JSON.stringify({ n: todosEnv.length, errados, ids: todosEnv.map((x) => x.id + (x.ve ? "+" : "-")) }).slice(0, 1500));
  // o relatório gerencial (11/11/2026): o PDF com as abas, a imagem para o celular e os dados para o Excel
  await mt.click("#os-relatorio");
  await mt.waitForSelector("#detalhe .rel-info", { timeout: 5000 });
  const [dRel] = await Promise.all([mt.waitForEvent("download", { timeout: 60000 }), mt.click('#detalhe button:has-text("Baixar o PDF")')]);
  const bRel = await readFile(await dRel.path());
  const paginas = (bRel.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  ok("o relatório em PDF: a capa e as abas em imagem, em várias páginas", bRel.subarray(0, 5).toString() === "%PDF-" && paginas >= 3, `${dRel.suggestedFilename()} · ${paginas} páginas`);
  // (03/12/2026) o Avanço está na aba Desempenho
  ok("e o painel volta para a aba em que estava", (await mt.textContent(".aba.on")).trim() === "Desempenho", await mt.textContent(".aba.on"));
  const [dCel] = await Promise.all([mt.waitForEvent("download", { timeout: 30000 }), mt.click('#detalhe button:has-text("Baixar a imagem (celular)")')]);
  const bCel = await readFile(await dCel.path());
  ok("a imagem para o celular (o resumo, a evolução, a programação e o avanço numa só)", bCel.subarray(1, 4).toString() === "PNG", dCel.suggestedFilename());
  const xCel = await xVermelho(bCel, { w: 0.15, h: 0.03, embaixo: false });
  ok("com o cabeçalho do relatório: o logo da Makro em cima, à direita", xCel > 20, `${xCel} pontos do X vermelho`);
  const [dDad] = await Promise.all([mt.waitForEvent("download", { timeout: 10000 }), mt.click('#detalhe button:has-text("Baixar os dados (Excel)")')]);
  const tDad = await readFile(await dDad.path(), "utf8");
  ok("os dados do relatório: o resumo, a conferência que fecha, o histórico, o comparativo e as OS do período",
    ["Resumo do período;No período;No anterior", "= Backlog final calculado;", "Diferença;0", "Comparativo com o período anterior", "As OS novas ou encerradas no período"].every((x) => tDad.includes(x)),
    tDad.slice(0, 300));
  await mt.keyboard.press("Escape");
  // o resumo do dia: o texto pronto para o grupo, com o negrito do WhatsApp
  await mt.click("#os-resumo");
  await mt.waitForTimeout(300);
  const resumo = await mt.textContent("#detalhe .resumo-txt");
  ok("o Resumo do dia traz a carteira, o dia e a semana em texto para o grupo",
    resumo.startsWith("*OS Makro · Protheus de 05/11/2026*") && resumo.includes("Abertas: *2* (1 liberada · 1 não liberada)") && resumo.includes("*Semana 45"), resumo.slice(0, 300));
  const [dRes] = await Promise.all([mt.waitForEvent("download", { timeout: 8000 }), mt.click('#detalhe button:has-text("Baixar imagem")')]);
  ok("e a imagem do resumo", (await readFile(await dRes.path())).subarray(1, 4).toString() === "PNG" && dRes.suggestedFilename() === "resumo-do-dia-2026-11-05.png", dRes.suggestedFilename());
  await mt.keyboard.press("Escape");
  await mt.waitForTimeout(200);
  await irAba(mt, "geral");
  await mt.waitForTimeout(300);
  await irAba(mt, "carteira");
  await mt.waitForTimeout(300);
  await mt.click('#c-carteira button:has-text("Imprimir carteira")');
  await mt.waitForTimeout(300);
  const [dPDF] = await Promise.all([mt.waitForEvent("download", { timeout: 20000 }), mt.click('button:has-text("Baixar o PDF")')]);
  const bPDF = await readFile(await dPDF.path());
  ok("a carteira para imprimir sai em PDF", bPDF.subarray(0, 5).toString() === "%PDF-" && /\.pdf$/.test(dPDF.suggestedFilename()), dPDF.suggestedFilename());
  // (08/12/2026) com a descrição da OS embaixo do serviço (na coluna estreita ela quebra em duas linhas)
  const tPDF = bPDF.toString("latin1");
  ok("e com a descrição da OS embaixo do serviço", tPDF.includes("Serviço e descrição da OS") && tPDF.includes("VAZAMENTO DE AR") && tPDF.includes("ESQUERDO"),
    dPDF.suggestedFilename());
  // (19/11/2026) para conferir e limpar: todas as frotas numa lista só, com tudo de cada OS, os sinais e caixas para marcar
  const modoProg = await mt.isVisible('#detalhe label:has-text("Colunas em branco para escrever")');
  await mt.click('#detalhe label:has-text("Para conferir e limpar a carteira")');
  await mt.waitForTimeout(200);
  const resConf = (await mt.textContent("#detalhe .folha-resumo")).replace(/\s+/g, " ");
  ok("o modo de conferir: a 342 com as 2 abertas, nenhuma com sinal de já feita e as 2 com o mesmo serviço (repetidas); as opções de programar somem",
    modoProg && resConf === "Vai sair: 1 frota · 2 OS · 0 com sinal de já feita · 2 repetidas · e o resumo por frota no fim." &&
    !(await mt.isVisible('#detalhe label:has-text("Colunas em branco para escrever")')) && await mt.isVisible('#detalhe label:has-text("Preventivas em aberto")'), resConf);
  await mt.click('#detalhe label:has-text("Preventivas em aberto")');
  await mt.waitForTimeout(200);
  const resPrev = (await mt.textContent("#detalhe .folha-resumo")).replace(/\s+/g, " ");
  // (25/11/2026) a preventiva vai na lista, à parte, mas não conta nas OS da frota (é sistemática)
  ok("e com as preventivas em aberto, a 100007 entra à parte, no fim da frota, sem contar nas OS",
    resPrev === "Vai sair: 1 frota · 2 OS + 1 preventiva à parte · 0 com sinal de já feita · 2 repetidas · e o resumo por frota no fim.", resPrev);
  const [dConf] = await Promise.all([mt.waitForEvent("download", { timeout: 20000 }), mt.click('#detalhe button:has-text("Baixar o PDF")')]);
  const bConf = await readFile(await dConf.path());
  ok("a lista de conferência sai em PDF", bConf.subarray(0, 5).toString() === "%PDF-" && /^carteira-conferencia-f-\d+-2026-11-05\.pdf$/.test(dConf.suggestedFilename()), dConf.suggestedFilename());
  const [dXls] = await Promise.all([mt.waitForEvent("download", { timeout: 20000 }), mt.click('#detalhe button:has-text("Baixar a lista (Excel)")')]);
  const tXls = (await readFile(await dXls.path())).toString("utf8");
  const linhasXls = tXls.split("\r\n");
  ok("e a mesma lista em CSV para o Excel: as colunas, os sinais e as colunas para marcar — sem o CPF de quem abriu",
    linhasXls[0].startsWith("﻿Frota;Equipamento;OS;Filial;Tipo;Código do serviço;Serviço;") && linhasXls[0].endsWith(";Sinais;Feita (encerrar);Cancelar;Manter;Anotação") &&
    linhasXls.length === 4 && tXls.includes("100001") && tXls.includes("100007") && tXls.includes("mesmo serviço em 2 OS") && tXls.includes("prevista p/ 04/11/26 (passou)") &&
    !tXls.includes("00000000191"), linhasXls.slice(0, 3).join(" ⏎ "));
  await mt.click('#detalhe label:has-text("Preventivas em aberto")');
  await mt.click('#detalhe label:has-text("Para programar")');
  await mt.keyboard.press("Escape");
  await mt.waitForTimeout(200);

  // ── a publicação por versão (12/11/2026): inteira ou nada, e dá para voltar ──
  const falhaArq = (x) => fetch(NUVEM + "/__falha", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(x) });
  const sub = () => mt.textContent("#sub");
  const noBucket = () => mt.evaluate(async () => (await mkt.nuvem.listarArquivos("painel-os", "")).map((x) => x.name));
  const subA = await sub();
  ok("o painel diz a versão publicada que está mostrando", /Protheus de 05\/11\/2026 · versão \d\d\/\d\d \d\d:\d\d \(Mateus\)/.test(subA), subA);
  await mt.click("#os-atualizar");
  await mt.fill("#imp-data", "2026-11-05");
  await mt.setInputFiles("#imp-arq", [fSTJ, fSTL]);
  await mt.waitForSelector("#os-importar .imp-resumo .imp-cuidado, #os-importar .imp-versao", { timeout: 30000 });
  ok("a mesma importação de novo: nada a publicar, e o botão fica apagado",
    /Nada a publicar: estes dados são os mesmos da versão no ar/.test(await mt.innerText(".imp-resumo")) && await mt.isDisabled('button:has-text("Publicar no painel")'));
  // outro dia: agora há o que publicar — primeiro com a gravação da versão falhando
  await mt.fill("#imp-data", "2026-11-06");
  await mt.dispatchEvent("#imp-data", "change");
  await mt.waitForFunction(() => !document.querySelector(".os-host").shadowRoot.querySelector("#os-importar .imp-acoes .botao.prim").disabled, null, { timeout: 30000 });
  ok("antes de publicar, a conferência diz o que muda e que a versão no ar fica guardada",
    /Ao publicar: o painel passa para os dados do Protheus de 06\/11\/2026; a versão no ar \(\d\d\/\d\d \d\d:\d\d\) fica guardada/.test(await mt.innerText(".imp-versao")),
    await mt.innerText(".imp-versao"));
  await falhaArq({ grava: "versoes/" });
  await mt.click('button:has-text("Publicar no painel")');
  await mt.waitForSelector("#os-importar .imp-aviso.erro", { timeout: 15000 });
  const erroPub = await mt.innerText("#os-importar .imp-aviso.erro");
  const passos = await mt.$$eval("#os-importar .imp-etapas li", (l) => l.map((x) => x.className + ":" + x.querySelector("span:nth-child(2)").textContent));
  ok("a versão não grava: não publica, diz onde parou e que o painel continua na versão anterior",
    /^Não publicou: Gravar a versão nova/.test(erroPub) && /O painel continua na versão de/.test(erroPub) && passos.includes("et-erro:Gravar a versão nova") &&
    !passos.some((x) => x.includes("Publicar no painel")), erroPub + " · " + passos.join(" | "));
  ok("e a reserva da gravação foi solta (a próxima tentativa não fica presa)", !(await noBucket()).includes("trava.json.gz"));
  ok("o botão volta a valer para tentar de novo", !(await mt.isDisabled('button:has-text("Publicar no painel")')));
  await falhaArq({});
  // outra pessoa publicando ao mesmo tempo: espera
  await mt.evaluate(async () => {
    const s = new Blob([JSON.stringify({ quem: "Lucas", id: "outra", desde: new Date().toISOString() })]).stream().pipeThrough(new CompressionStream("gzip"));
    await mkt.nuvem.subirArquivo("painel-os", "trava.json.gz", new Blob([await new Response(s).arrayBuffer()], { type: "application/gzip" }));
  });
  await mt.click('button:has-text("Publicar no painel")');
  await mt.waitForFunction(() => /Lucas/.test(document.querySelector(".os-host").shadowRoot.querySelector("#os-importar .imp-aviso").textContent), null, { timeout: 15000 });
  ok("outra pessoa publicando agora: espera e diz quem", /Outra atualização está sendo gravada por Lucas/.test(await mt.innerText("#os-importar .imp-aviso")) &&
    (await sub()) === subA, await mt.innerText("#os-importar .imp-aviso"));
  await mt.evaluate(async () => { await mkt.nuvem.apagarArquivo("painel-os", "trava.json.gz"); });
  await mt.click('button:has-text("Publicar no painel")');
  await mt.waitForFunction((a) => { const t = document.querySelector(".os-host").shadowRoot.querySelector("#sub"); return t && t.textContent !== a && /06\/11\/2026/.test(t.textContent); }, subA, { timeout: 30000 });
  const subB = await sub();
  const arqs = await noBucket();
  ok("publicou: o painel abre na versão nova (a de 06/11), com o nome dela", /Protheus de 06\/11\/2026 · versão \d\d\/\d\d \d\d:\d\d/.test(subB) && !arqs.includes("trava.json.gz") &&
    arqs.includes("versoes") && arqs.includes("historicos"), subB + " · " + arqs.join(","));
  // voltar para a versão de antes, pela Auditoria
  await irAba(mt, "auditoria");
  await mt.waitForSelector("#aud-historico tbody tr", { timeout: 15000 });
  const hist = await mt.$$eval("#aud-historico tbody tr", (l) => l.map((tr) => tr.textContent.replace(/\s+/g, " ")));
  const nVoltar = (await mt.$$('#aud-historico tbody tr button:has-text("Voltar para esta")')).length;
  ok("a Auditoria lista as duas versões, a de agora marcada no ar, e a outra com o Voltar", hist.length >= 2 && hist.some((x) => /no ar/.test(x)) && nVoltar === hist.length - 1,
    hist.join(" ;; "));
  await mt.click('#aud-historico tbody tr:has-text("05/11/2026") button:has-text("Voltar para esta")');
  await mt.waitForSelector('#os-importar button:has-text("Voltar para esta versão")', { timeout: 10000 });
  ok("a volta diz o que muda antes de confirmar", /passa a mostrar os dados do Protheus de 05\/11\/2026/.test(await mt.innerText("#os-importar")));
  await mt.click('#os-importar button:has-text("Voltar para esta versão")');
  await mt.waitForFunction(() => { const t = document.querySelector(".os-host").shadowRoot.querySelector("#sub"); return t && /05\/11\/2026/.test(t.textContent); }, null, { timeout: 30000 });
  await irAba(mt, "auditoria");
  await mt.waitForSelector("#aud-historico tbody tr", { timeout: 15000 });
  const hist2 = await mt.$$eval("#aud-historico tbody tr", (l) => l.map((tr) => tr.textContent.replace(/\s+/g, " ")));
  ok("voltou: o painel mostra os dados de 05/11 de novo, e o histórico registra a volta", /Protheus de 05\/11\/2026/.test(await sub()) &&
    hist2.some((x) => /\(volta\)/.test(x) && /no ar/.test(x)), (await sub()) + " · " + hist2.join(" ;; "));
  // (21/12/2026, a etapa 2 da auditoria) a Dt. Original mudada pelo Protheus, contada nas cópias guardadas. Uma cópia antiga
  // inventada (dias/2026-11-01): nela a 100001 tinha a Dt. Original 25/09 (sem P. In. Man.) e a 100003, ainda em aberto, 20/10
  // com a P. In. Man. 25/10. Hoje (05/11, a versão no ar) são 01/10 e 25/10 (encerrada em 03/11). A de 06/11 fica de fora
  // (é depois da versão no ar). O arquivo inventado sai do bucket logo depois: as contas mais adiante não o veem.
  await mt.evaluate(async () => {
    const atual = await (await mkt.nuvem.baixarArquivo("painel-os", "atual.json.gz")).arrayBuffer();
    const pk = JSON.parse(await new Response(new Blob([atual]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
    const mudar = { 100001: { 5: "2026-09-25", 19: "" }, 100003: { 5: "2026-10-20", 6: "A", 7: "", 19: "2026-10-25" } };
    for (const a of pk.D.os) if (mudar[a[0]]) Object.assign(a, mudar[a[0]]);
    pk.D.base = "2026-11-01";
    const gz = await new Response(new Blob([JSON.stringify({ meta: { ...pk.meta, base: "2026-11-01" }, D: pk.D })]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
    await mkt.nuvem.subirArquivo("painel-os", "dias/2026-11-01.json.gz", gz, "application/gzip", { substituir: true });
  });
  await mt.reload({ waitUntil: "networkidle" });
  await mt.waitForSelector("#aba-carteira", { state: "attached", timeout: 30000 });
  await periodoPronto("Mês anterior");
  await irAba(mt, "auditoria");
  await mt.waitForFunction(() => /2 cópias, de 01\/11\/2026 a 05\/11\/2026/.test((document.querySelector(".os-host").shadowRoot.querySelector("#aud-dtorig") || {}).textContent || ""),
    null, { timeout: 15000 });
  const dtoAntes = await mt.evaluate(() => { const s = document.querySelector(".os-host").shadowRoot;
    return { enviar: !!s.querySelector("#aud-dtorig .env:not([hidden]) .baixar"), ponto: s.querySelector("#aud-atencao").textContent.includes("Dt. Original mudada") }; });
  await mt.click('#aud-dtorig button:has-text("Contar nas cópias guardadas")');
  await mt.waitForSelector("#aud-dtorig .aud-par", { timeout: 20000 });
  const dto = (await mt.innerText("#aud-dtorig")).replace(/\s+/g, " ");
  ok("a Dt. Original mudada: contada nas 2 cópias (01/11 e a versão no ar), as duas OS mudadas, uma ao encerrar e uma em aberto, as duas para depois",
    !dtoAntes.enviar && !dtoAntes.ponto && dto.includes("O que mudou · 2 cópias, de 01/11/2026 a 05/11/2026") &&
    dto.includes("OS com a Dt. Original mudada 2 Mudanças vistas 2 · ao encerrar a OS 1 · com a OS em aberto (reprogramada ou outra mudança) 1 " +
      "Mudanças para uma data depois 2 · mediana do adiamento 5,5 dias Mudanças para uma data antes 0 A data nova é a P. In. Man. de antes 1 de 2"),
    JSON.stringify(dtoAntes) + " · " + dto.slice(0, 700));
  ok("e o peso nos números de hoje (outubro): nenhuma lançada depois do serviço nem com mais de 90 dias; 1 em aberto mudada; das 3 novas do mês, 1 era de antes",
    dto.includes("Lançadas depois do serviço (o fim antes da abertura) 0 · com a Dt. Original mudada 0 · deixariam de ser 0 Em aberto há mais de 90 dias 0 " +
      "· pela primeira data vista, seriam 0 Em aberto com a Dt. Original mudada 1 OS novas no período (abertas nele) 3 · pela primeira data vista, eram de antes 1") &&
    dto.includes("Nada aqui muda os números do painel"), dto.slice(0, 900));
  const dtoDepois = await mt.evaluate(() => { const s = document.querySelector(".os-host").shadowRoot;
    return { enviar: !!s.querySelector("#aud-dtorig .env:not([hidden]) .baixar"), ponto: s.querySelector("#aud-atencao").textContent.replace(/\s+/g, " ") }; });
  await mt.click('#aud-dtorig button.concil-ver:has-text("OS com a Dt. Original mudada")');
  await mt.waitForTimeout(600);
  const dtoLista = await mt.evaluate(() => { const l = document.querySelector(".os-host").shadowRoot.querySelector("#aud-lista");
    return { grupo: (l.querySelector('button[aria-pressed="true"]') || {}).textContent || "", os: [...l.querySelectorAll("tbody tr")].map((tr) => tr.textContent).join(" ") }; });
  ok("contada, ela vira um ponto de atenção (2) e o clique abre a lista nele: a 100001 e a 100003, e o Enviar aparece",
    dtoDepois.enviar && /2 ?Dt\. Original mudada ?A abertura de hoje não é a primeira vista nas cópias guardadas \(desde 01\/11\/2026\)/.test(dtoDepois.ponto) &&
    /^Dt\. Original mudada ?2$/.test(dtoLista.grupo.trim()) && dtoLista.os.includes("100001") && dtoLista.os.includes("100003") && !dtoLista.os.includes("100002"),
    JSON.stringify({ enviar: dtoDepois.enviar, ponto: dtoDepois.ponto.slice(-260), ...dtoLista, os: dtoLista.os.slice(0, 200) }));
  // (29/12/2026) o ponto para conferir a Programação: nos dados do teste toda OS é da categoria Programada — nenhuma
  ok("e o ponto das programadas só pelo dia do serviço está lá, com o período da barra (nos dados do teste, nenhuma: são todas da categoria Programada)",
    // (30/12/2026, a etapa 7) a linha curta à vista; a explicação inteira, com o período da barra, no Como é contado do cartão
    /0 ?Programadas só pelo dia do serviço ?Encerradas contadas como programadas no período só pela data do serviço/.test(dtoDepois.ponto) &&
    /Programadas só pelo dia do serviço: Encerradas que a Programação conta como programadas no período \(Mês anterior/.test(dtoDepois.ponto), dtoDepois.ponto.slice(0, 500));
  await mt.evaluate(async () => { await mkt.nuvem.apagarArquivo("painel-os", "dias/2026-11-01.json.gz"); });
  await mt.reload({ waitUntil: "networkidle" });
  await mt.waitForSelector("#aba-carteira", { state: "attached", timeout: 30000 });
  await irAba(mt, "geral");
  await mt.waitForTimeout(300);
  // (30/12/2026, a etapa 12) o número dentro da barra da Programação na tinta da cor dela: acima de 4,5:1 nos dois temas
  // (a tinta é variável do CSS: troca com o tema sem redesenhar)
  await irAba(mt, "programacao");
  await mt.click("#f-periodo");
  await mt.click('#pop .per-op:has-text("Em 2026")');
  await mt.waitForTimeout(400);
  const tintas = () => mt.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot;
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v = +v / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const cr = (a, b) => { const l = [lum(a), lum(b)].sort((p, q) => q - p); return +((l[0] + 0.05) / (l[1] + 0.05)).toFixed(2); };
    return { tema: s.host.dataset.tema, partes: [...s.querySelectorAll("#pg-topo .pg-parte")].filter((e) => e.textContent.trim())
      .map((e) => { const cs = getComputedStyle(e); return { n: e.textContent.trim(), cr: cr(cs.color, cs.backgroundColor) }; }) };
  });
  const tinta1 = await tintas();
  await mt.click("#btema");
  await mt.waitForTimeout(300);
  const tinta2 = await tintas();
  await mt.click("#btema");
  await mt.waitForTimeout(300);
  ok("o número dentro da barra da Programação passa de 4,5:1 nos dois temas (a tinta vem da cor da barra)",
    tinta1.tema !== tinta2.tema && tinta1.partes.length > 0 && tinta1.partes.length === tinta2.partes.length && [...tinta1.partes, ...tinta2.partes].every((x) => x.cr >= 4.5),
    JSON.stringify([tinta1, tinta2]));
  await irAba(mt, "geral");
  await mt.waitForTimeout(300);
  // o tema é o do site: o ◐ do alto troca o painel na hora, e a escolha fica
  const temaOS = () => mt.evaluate(() => document.querySelector(".os-host").dataset.tema);
  const antesTema = await temaOS();
  await mt.click("#btema");
  await mt.waitForTimeout(300);
  const depoisTema = await temaOS();
  ok("o ◐ do site troca o painel de OS entre claro e escuro, na hora", antesTema !== depoisTema && ["claro", "escuro"].includes(depoisTema), `${antesTema} → ${depoisTema}`);
  await mt.reload({ waitUntil: "networkidle" });
  await mt.waitForSelector(".os-host", { timeout: 10000 });
  ok("e continua igual ao abrir de novo", (await temaOS()) === depoisTema);
  await mt.click("#btema");
  await mt.waitForTimeout(300);
  // sair: a cópia do painel (dado do Protheus) não fica no aparelho para o próximo que entrar
  const tinhaCopia = await mt.evaluate(async () => !!(await mkt.dados.lerMeta("painel_os", null)));
  await mt.evaluate(async () => { await mkt.pessoas.sair(); });
  const ficouCopia = await mt.evaluate(async () => await mkt.dados.lerMeta("painel_os", null));
  ok("ao sair, a cópia do painel de OS some deste aparelho (e a lembrança do acesso também)", tinhaCopia && ficouCopia === null &&
    (await mt.evaluate(async () => await mkt.dados.lerMeta("acesso_os", null))) === null, `${tinhaCopia} → ${JSON.stringify(ficouCopia)?.slice(0, 40)}`);
  await ctxM.close();
}

// ── a Carteira de OS como lista de trabalho (13/11/2026) ─────────────────────
// No alto, o resumo que filtra (cada número liga o filtro dele na barra e, ligado, desliga); a tabela com sete colunas
// (as outras no botão Colunas); no celular, cada OS é um cartão, sem rolar para o lado.
{
  const abrirCarteira = async (pg) => {
    vigiarCSP(pg);
    await pg.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(pg, "Mateus");
    await pg.evaluate(() => { location.hash = "#/os?aba=carteira"; });
    await pg.waitForSelector("#c-carteira tbody tr", { timeout: 30000 });
    await pg.waitForTimeout(400);
  };
  const pc = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  await abrirCarteira(pc);
  const cab = await pc.$$eval("#c-carteira thead th", (v) => v.map((x) => x.textContent.trim()));
  const chips = await pc.$$eval("#c-carteira .cart-chip", (v) => v.map((x) => `${x.querySelector("b").textContent} ${x.querySelector("span").textContent}`));
  // (26/11/2026) na frente, a coluna da caixinha de marcar para tratativa (sem nome)
  ok("a Carteira: o resumo que filtra no alto e a tabela com sete colunas (e a caixinha de marcar na frente)", cab.join("|") === "|OS|Frota|Serviço|Situação|Aberta em|Dias|Executante" &&
    chips.some((c) => /^(1 aberta|\d+ abertas)$/.test(c)) && chips.some((c) => /^(1 não liberada|\d+ não liberadas)$/.test(c)) && chips.some((c) => /^\d+ sem executante$/.test(c)),
    cab.join("|") + " · " + chips.join(" · "));
  const chipP = '#c-carteira .cart-chip:has-text("não liberada")';   // "1 não liberada" ou "N não liberadas"
  const nCartAntes = (await pc.textContent("#n-carteira")).trim();
  await pc.click(chipP);
  await pc.waitForTimeout(400);
  const soP = await pc.$$eval("#c-carteira tbody tr", (v) => v.map((tr) => (tr.querySelector('td[data-k="sit"]') || {}).textContent || ""));
  // (21/12/2026) o número da aba é o "Abertas agora": a Situação da barra muda a lista, não ele
  const nCartSoP = (await pc.textContent("#n-carteira")).trim();
  ok("com a Situação ligada (não liberadas), o número da aba Carteira continua o das abertas", nCartAntes !== "" && nCartSoP === nCartAntes &&
    Number(nCartAntes) > soP.length, JSON.stringify({ nCartAntes, nCartSoP, nP: soP.length }));
  const comFiltro = { ligado: await pc.getAttribute(chipP, "aria-pressed"), chips: (await pc.innerText("#chips")).trim() };
  await pc.click(chipP);
  await pc.waitForTimeout(400);
  const semFiltro = { ligado: await pc.getAttribute(chipP, "aria-pressed"), chips: (await pc.innerText("#chips")).trim() };
  ok("o número 'não liberadas' filtra a lista (o filtro aparece na barra) e, clicado de novo, solta",
    soP.length > 0 && soP.every((t) => t.trim() === "Não liberada") && comFiltro.ligado === "true" && !!comFiltro.chips && semFiltro.ligado === "false" && !semFiltro.chips,
    JSON.stringify({ soP, comFiltro, semFiltro }));
  await pc.context().close();
  const cel = await (await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await abrirCarteira(cel);
  const noCel = await cel.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, tr = s.querySelector("#c-carteira tbody tr");
    const r = (k) => { const td = tr.querySelector(`td[data-k="${k}"]`); if (!td) return null; const b = td.getBoundingClientRect(); return (b.top + b.bottom) / 2; };
    return { larga: document.documentElement.scrollWidth <= innerWidth, cartao: getComputedStyle(tr).display, cab: getComputedStyle(s.querySelector("#c-carteira thead")).display,
      mesmaLinha: Math.abs(r("os") - r("frota")) <= 4 && Math.abs(r("os") - r("sit")) <= 8 };
  });
  // (29/12/2026, a etapa 6) o cartão é uma linha que quebra (o rótulo ao lado do valor), não mais três colunas
  ok("no celular, cada OS da Carteira é um cartão (OS e frota na mesma linha), sem rolar para o lado",
    noCel.larga && noCel.cartao === "flex" && noCel.cab === "none" && noCel.mesmaLinha, JSON.stringify(noCel));
  // (01/12/2026) o "Colunas" no celular: a lista abre colada à direita do botão, e com o botão à esquerda ela saía 170 px
  // da tela pela esquerda
  await cel.locator(".os-host >> css=#carteira summary:has-text('Colunas')").first().tap();
  await cel.waitForTimeout(400);
  const colsCel = await cel.evaluate(() => { const l = document.querySelector(".os-host").shadowRoot.querySelector("#carteira .colunas-lista"); const b = l.getBoundingClientRect();
    return { esq: Math.round(b.left), dir: Math.round(b.right), tela: innerWidth, aberta: l.closest("details").open }; });
  ok("no celular, a lista do Colunas abre inteira dentro da tela", colsCel.aberta && colsCel.esq >= 0 && colsCel.dir <= colsCel.tela, JSON.stringify(colsCel));
  await cel.locator(".os-host >> css=#carteira summary:has-text('Colunas')").first().tap();
  // (30/12/2026, a etapa 8) os números do alto da Carteira numa linha só, que anda para o lado com o dedo (a página não):
  // eram cinco linhas de botões antes da lista
  const faixa = await cel.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, r = s.querySelector("#c-carteira .cart-resumo");
    const tops = new Set([...r.querySelectorAll(".cart-chip")].map((b) => Math.round(b.getBoundingClientRect().top)));
    return { linhas: tops.size, n: r.querySelectorAll(".cart-chip").length, alt: Math.round(r.getBoundingClientRect().height), anda: r.scrollWidth > r.clientWidth,
      pagina: document.scrollingElement.scrollWidth <= innerWidth };
  });
  ok("no celular, os números do alto da Carteira numa linha só, que anda para o lado sem alargar a página",
    faixa.n >= 6 && faixa.linhas === 1 && faixa.alt < 60 && faixa.pagina, JSON.stringify(faixa));
  // (29/12/2026, a etapa 6, pedido do Mateus: "celular tem que ser mais fácil e mais simples; no PC, todas as
  // informações") no celular, o alto só com de quando são os dados e os três botões numa linha; na Programação, os
  // números e o gráfico semanal à vista, e os cartões de detalhe fechados no título — um toque abre, outro fecha
  const alto = await cel.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, vis = (e) => !!e && getComputedStyle(e).display !== "none";
    const bts = [...s.querySelectorAll(".os-cab .acoes .botao")].filter((b) => !b.hidden && b.getClientRects().length);
    return { resto: vis(s.querySelector(".sub-resto")), versao: vis(s.querySelector(".sub-versao")), base: vis(s.querySelector(".sub-base")),
      linha: new Set(bts.map((b) => Math.round(b.getBoundingClientRect().top))).size, nomes: bts.map((b) => b.innerText.trim()), n: bts.length };
  });
  ok("no celular, o alto do painel: só de quando são os dados, e os botões numa linha com o nome curto",
    !alto.resto && !alto.versao && alto.base && alto.n >= 2 && alto.linha === 1 && alto.nomes.includes("Resumo") && alto.nomes.includes("Atualizar"), JSON.stringify(alto));
  await cel.evaluate(() => { location.hash = "#/os?aba=programacao"; });
  await cel.waitForSelector(".os-host >> css=#pg-topo", { timeout: 15000 });
  await cel.waitForTimeout(600);
  const cartoesCel = () => cel.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, alt = (id) => { const c = s.querySelector("#" + id); return c ? Math.round(c.getBoundingClientRect().height) : -1; };
    const fechados = [...s.querySelectorAll("#programacao .cartao.cel-fechado")].map((c) => c.id);
    const bt = s.querySelector("#pg-exec > .cel-bt");
    return { fechados, topo: alt("pg-topo"), seq: alt("pg-seq"), exec: alt("pg-exec"), exp: bt && bt.getAttribute("aria-expanded"), nome: bt && bt.getAttribute("aria-label"),
      larga: document.scrollingElement.scrollWidth <= innerWidth };
  });
  const c0 = await cartoesCel();
  ok("no celular, a Programação abre com os números e o gráfico à vista, e o detalhe fechado no título (uma linha que dá para tocar)",
    ["pg-exec", "pg-prox", "pg-aprog", "pg-reprog"].every((k) => c0.fechados.includes(k)) && !c0.fechados.includes("pg-topo") && !c0.fechados.includes("pg-seq") &&
    c0.exec >= 40 && c0.exec < 70 && c0.topo > 200 && c0.exp === "false" && /^Por executante/.test(c0.nome || "") && c0.larga, JSON.stringify(c0));
  await cel.locator(".os-host >> css=#pg-exec > .cel-bt").tap();
  await cel.waitForTimeout(400);
  const c1 = await cartoesCel();
  await cel.locator(".os-host >> css=#pg-exec > .cel-bt").tap();
  await cel.waitForTimeout(400);
  const c2 = await cartoesCel();
  ok("e um toque abre o cartão inteiro; outro toque fecha de novo",
    !c1.fechados.includes("pg-exec") && c1.exp === "true" && c1.exec > 100 && c2.fechados.includes("pg-exec") && c2.exp === "false" && c2.exec < 70,
    JSON.stringify({ aberto: c1.exec, fechado: c2.exec }));
  // (30/12/2026, a etapa 8) as tabelas de números no celular (o Por executante, os números de cada frota e de cada
  // pessoa): uma linha por nome (o nome e o total), com o título das duas colunas em cima; um toque abre o resto dos
  // números e o "Ver só …", que filtra como o clique da linha no PC. Aqui, a da Frotas: desde a etapa 10 (30/12/2026),
  // a Carteira por frota, à vista no alto da aba (os números de antes estão no "Mais análises").
  await cel.evaluate(() => { location.hash = "#/os?aba=frotas"; });
  await cel.waitForSelector(".os-host >> css=#fr-carteira .bt-lin-cel", { timeout: 15000 });
  await cel.waitForTimeout(500);
  const linhasCel = () => cel.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, c = s.querySelector("#fr-carteira"), l0 = c.querySelector(".bt-lin-cel");
    const vis = (e) => !!e && !!e.getClientRects().length && getComputedStyle(e).display !== "none";
    return { n: c.querySelectorAll(".bt-lin-cel").length, pc: c.querySelectorAll(".bt-lin").length, cab: [...c.querySelectorAll(".bt-cab-cel button")].map((b) => b.textContent.trim()),
      alt0: l0 ? Math.round(l0.getBoundingClientRect().height) : 0, det: vis(l0 && l0.querySelector(".bt-det")),
      rots: l0 ? [...l0.querySelectorAll(".bt-det .bt-n")].map((x) => x.dataset.rot) : [], filtra: l0 ? (l0.querySelector(".bt-filtra") || {}).textContent : "",
      exp: l0 && l0.querySelector(".bt-abre").getAttribute("aria-expanded"), larga: document.scrollingElement.scrollWidth <= innerWidth };
  });
  const t0 = await linhasCel();
  ok("no celular, a carteira por frota: uma linha por nome com o total, o título das duas colunas em cima e o resto fechado",
    t0.n > 0 && t0.pc === 0 && t0.cab.length === 2 && /^Frota/.test(t0.cab[0]) && /^Abertas/.test(t0.cab[1]) && !t0.det && t0.alt0 >= 44 && t0.alt0 < 70 &&
    t0.exp === "false" && t0.larga, JSON.stringify(t0));
  await cel.locator(".os-host >> css=#fr-carteira .bt-abre").first().tap();
  await cel.waitForTimeout(300);
  const t1 = await linhasCel();
  ok("um toque na linha abre os números dela, um por linha, e o Ver só",
    t1.det && t1.exp === "true" && t1.rots.includes("Não liberadas") && t1.rots.includes("Sem data") && /^Ver só .+ →$/.test(t1.filtra || ""), JSON.stringify(t1));
  await cel.locator(".os-host >> css=#fr-carteira .bt-filtra").first().tap();
  await cel.waitForTimeout(600);
  const filtrou = (await cel.innerText("#chips")).trim();
  ok("e o Ver só filtra o painel por aquele nome (o filtro aparece na barra)", !!filtrou, filtrou);
  await cel.context().close();
  // no computador, nada disso: o alto e os cartões como antes
  const pcCel = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  vigiarCSP(pcCel);
  await pcCel.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(pcCel, "Mateus");
  await pcCel.evaluate(() => { location.hash = "#/os?aba=programacao"; });
  await pcCel.waitForSelector(".os-host >> css=#pg-topo", { timeout: 15000 });
  await pcCel.waitForTimeout(600);
  const noPC = await pcCel.evaluate(() => { const s = document.querySelector(".os-host").shadowRoot;
    return { bts: s.querySelectorAll(".cel-bt").length, fechados: s.querySelectorAll(".cel-fechado").length, resto: getComputedStyle(s.querySelector(".sub-resto")).display,
      atualizar: (s.querySelector("#os-atualizar") || {}).innerText, lin: s.querySelectorAll("#pg-exec .bt-lin").length, linCel: s.querySelectorAll(".bt-lin-cel").length,
      cols: s.querySelectorAll("#pg-exec .bt-cab button").length }; });
  ok("no computador, nenhum cartão fechado, o alto inteiro, o nome inteiro dos botões e a tabela com todas as colunas",
    noPC.bts === 0 && noPC.fechados === 0 && noPC.resto !== "none" && /Atualizar com o Protheus/.test(noPC.atualizar || "") && noPC.lin > 0 && noPC.linCel === 0 && noPC.cols > 4,
    JSON.stringify(noPC));
  await pcCel.context().close();
}

// ── as tratativas de OS (26/11/2026, pedido do Mateus) ───────────────────────
// O supervisor (aqui a Mayra: PCM, vê o painel e não atualiza — o perfil do Lucas no banco) marca as OS na Carteira e
// pede a tratativa; o Mateus (atualiza o painel) confirma, recusa com a justificativa e reabre. A consulta não vê nada
// disso, e o banco recusa a resposta de quem não atualiza (sql/08_tratativas.sql; aqui, o servidor de mentira).
{
  const abrirPainel = async (pg, quem, aba) => {
    vigiarCSP(pg);
    pg.on("pageerror", e => console.log(`  [erro na página (${quem})]`, e.message));
    await pg.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(pg, quem);
    await pg.evaluate((a) => { location.hash = "#/os?aba=" + a; }, aba);
    await pg.waitForSelector(".os-host", { timeout: 30000 });
    await pg.waitForTimeout(1500);
  };
  const s = (pg, fn, arg) => pg.evaluate(([f, a]) => new Function("s", "a", f)(document.querySelector(".os-host").shadowRoot, a), [fn, arg]);
  const my = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await abrirPainel(my, "Mayra", "carteira");
  await my.waitForSelector("#c-carteira tbody tr", { timeout: 30000 });
  const inicio = await s(my, "return { aba: !s.querySelector('#aba-tratativas').hidden, caixas: s.querySelectorAll('#c-carteira .marca-os').length, linhas: s.querySelectorAll('#c-carteira tbody tr').length }");
  ok("quem pede tratativa (PCM que vê o painel) tem a aba Tratativas e a caixinha de marcar em cada OS da lista",
    inicio.aba && inicio.caixas > 0 && inicio.caixas === inicio.linhas, JSON.stringify(inicio));
  await my.click('#c-carteira tr:has-text("100001") .marca-os');
  await my.click('#c-carteira tr:has-text("100002") .marca-os');
  await my.waitForTimeout(200);
  ok("marcadas duas, a barra do pé diz quantas e oferece pedir", (await s(my, "const b = s.querySelector('.marca-barra'); return b.hidden ? '' : b.textContent")).startsWith("2 OS marcadas"));
  await my.click('.marca-barra button:has-text("Pedir tratativa")');
  await my.waitForSelector("#detalhe .trat-opcoes", { timeout: 5000 });
  const erroDe = () => s(my, "return [...s.querySelectorAll('#detalhe .trat-erro')].map((e) => e.textContent).filter(Boolean).join(' | ')");
  await my.click('#detalhe button:has-text("Enviar o pedido")');
  const e1 = await erroDe();
  await my.click('#detalhe .trat-opcao:has-text("Trocar")');
  await my.click('#detalhe button:has-text("Enviar o pedido")');
  const e2 = await erroDe();
  ok("o pedido não sai sem a tratativa escolhida, nem a troca sem dizer o quê", e1 === "Escolha a tratativa." && e2 === "Escreva o que trocar.", `${e1} / ${e2}`);
  await my.fill("#detalhe textarea", "Trocar o executante para o terceiro");
  await my.click('#detalhe button:has-text("Enviar o pedido")');
  await my.waitForSelector("#detalhe .trat-ok", { timeout: 10000 });
  const enviado = await s(my, "return s.querySelector('#detalhe .trat-ok').textContent");
  await my.click('#detalhe button:has-text("Fechar")');
  await my.waitForTimeout(300);
  const tag = await s(my, "const tr = [...s.querySelectorAll('#c-carteira tbody tr')].find((x) => x.textContent.includes('100001')); return tr && tr.querySelector('.tag-trat') ? tr.querySelector('.tag-trat').textContent : ''");
  ok("um pedido para cada OS marcada; a barra some, e a OS fica com a etiqueta da tratativa pendente na lista",
    enviado.startsWith("2 pedidos foram gravados: trocar") && tag === "Trocar" && await s(my, "return s.querySelector('.marca-barra').hidden"), `${enviado} · etiqueta: ${tag}`);
  // pela ficha: o mesmo pedido de novo não entra; outro, entra
  await my.click('#c-carteira tbody tr:has-text("100001")');
  await my.waitForSelector("#detalhe .det-trat", { timeout: 5000 });
  const naFicha = await s(my, "return s.querySelector('#detalhe .det-trat').textContent");
  // (30/12/2026, a etapa 12) a ficha mostra o tipo só quando a categoria não o diz (aqui, Programada e Corretiva: os dois),
  // e o botão principal é o do site: a letra branca no azul cheio, acima de 4,5:1
  const fichaCor = await s(my, `const ac = s.querySelector('#detalhe .acoes'), b = s.querySelector('#detalhe .det-pe .botao.prim');
    const lum = (c) => { const [r, g, bl] = c.match(/[\\d.]+/g).slice(0, 3).map((v) => { v = +v / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
    const cs = b && getComputedStyle(b), l = cs ? [lum(cs.color), lum(cs.backgroundColor)].sort((p, q) => q - p) : [0, 0];
    return { cat: ac.querySelector('.cat') ? ac.querySelector('.cat').textContent : '', etq: [...ac.querySelectorAll('.etq')].map((e) => e.textContent),
      bt: b ? b.textContent : '', cor: cs ? cs.color : '', cr: +((l[0] + 0.05) / (l[1] + 0.05)).toFixed(2) };`);
  ok("a ficha: a categoria e o tipo quando são diferentes (Programada e Corretiva); o Pedir tratativa com a letra branca no azul cheio, acima de 4,5:1",
    /programada/i.test(fichaCor.cat) && fichaCor.etq.includes("Corretiva") && fichaCor.bt === "Pedir tratativa" && fichaCor.cor === "rgb(255, 255, 255)" && fichaCor.cr >= 4.5,
    JSON.stringify(fichaCor));
  await my.click('#detalhe button:has-text("Pedir tratativa")');
  await my.click('#detalhe .trat-opcao:has-text("Trocar")');
  await my.fill("#detalhe textarea", "De novo");
  await my.click('#detalhe button:has-text("Enviar o pedido")');
  const e3 = await erroDe();
  await my.click('#detalhe .trat-opcao:has-text("Finalizar a OS")');
  await my.click('#detalhe button:has-text("Enviar o pedido")');
  await my.waitForSelector("#detalhe .trat-ok", { timeout: 10000 });
  await my.click('#detalhe button:has-text("Ver as tratativas")');
  await my.waitForTimeout(500);
  ok("a ficha mostra a tratativa da OS; o mesmo pedido pendente não entra de novo, outro sim",
    naFicha.includes("Trocar · Pendente") && e3.startsWith('Já tem pedido pendente de "Trocar" para: 100001'), `${naFicha.slice(0, 80)} / ${e3}`);
  const vistaMy = await s(my, "return { url: location.hash, n: s.querySelector('#n-tratativas').textContent, itens: [...s.querySelectorAll('.trat')].map((t) => t.querySelector('.trat-os').textContent + '|' + [...t.querySelectorAll('.trat-acoes button')].map((b) => b.textContent).join('/')) }");
  ok("na aba, os três pendentes (o mais antigo primeiro), a conta na aba, e quem pediu só pode cancelar (não confirma nem recusa)",
    vistaMy.n === "3" && vistaMy.itens.length === 3 && vistaMy.itens.every((x) => x.endsWith("|Cancelar o pedido")), JSON.stringify(vistaMy));
  await my.click('.trat >> nth=2 >> button:has-text("Cancelar o pedido")');
  await my.click('.trat >> nth=2 >> button:has-text("Sim, cancelar o pedido")');
  await my.waitForTimeout(800);
  ok("e cancelar o próprio pedido tira ele dos pendentes", (await s(my, "return s.querySelector('#n-tratativas').textContent")) === "2");
  // o banco recusa a resposta de quem não atualiza o painel, mesmo pedida direto (sem a tela)
  const direto = await my.evaluate(async () => {
    try { await mkt.nuvem.enviar([{ id: "trat-direto-1", ts: new Date().toISOString(), autor: "Mayra", tipo: "trat_feita", alvo_tipo: "tratativa", alvo: "qualquer", dados: {}, motivo: "", origem: "manual" }]); return "gravou"; }
    catch (e) { return "recusou"; }
  });
  ok("o banco recusa a confirmação lançada por quem só vê o painel (mesmo sem passar pela tela)", direto === "recusou", direto);
  await my.context().close();

  // o Mateus trata: recusa (com a justificativa), confirma e reabre
  const mm = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await abrirPainel(mm, "Mateus", "tratativas");
  await mm.waitForSelector("#tratativas .trat", { timeout: 30000 });
  await mm.waitForTimeout(500);
  const vistaMm = await s(mm, "return [...s.querySelectorAll('.trat')].map((t) => [...t.querySelectorAll('.trat-acoes button')].map((b) => b.textContent).join('/'))");
  ok("quem atualiza o painel vê os pendentes com Confirmar e Recusar (e não cancela o pedido de outra pessoa)",
    vistaMm.length === 2 && vistaMm.every((x) => x === "Confirmar: feita/Recusar"), JSON.stringify(vistaMm));
  await mm.click('.trat >> nth=1 >> button:has-text("Recusar")');
  await mm.click('.trat >> nth=1 >> button:has-text("Recusar o pedido")');
  const semMotivo = await s(mm, "return s.querySelectorAll('.trat')[1].querySelector('.trat-erro').textContent");
  await mm.fill(".trat >> nth=1 >> textarea", "Já está programada no Protheus");
  await mm.click('.trat >> nth=1 >> button:has-text("Recusar o pedido")');
  await mm.waitForTimeout(800);
  await mm.click('.trat >> nth=0 >> button:has-text("Confirmar: feita")');
  await mm.click('.trat >> nth=0 >> button:has-text("Confirmar: feita")');
  await mm.waitForTimeout(800);
  const contas = await s(mm, "return s.querySelector('#tratativas .segm').textContent.replace(/\\s+/g, ' ').trim()");
  ok("a recusa pede a justificativa; recusada uma e confirmada a outra, as contas batem", semMotivo === "Escreva a justificativa da recusa." &&
    contas.replace(/\s+/g, "") === "Pendentes0Feitas1Recusadas1Canceladas1Todas3", `${semMotivo} · ${contas}`);
  await mm.click('#tratativas .segm button:has-text("Todas")');
  await mm.waitForTimeout(300);
  const todas = await s(mm, "return [...s.querySelectorAll('.trat')].map((t) => t.querySelector('.trat-sit').textContent)");
  ok("em Todas, a recusa com a justificativa e quem respondeu", todas.some((x) => x.startsWith("Recusada por Mateus") && x.includes("Justificativa: Já está programada no Protheus")) &&
    todas.some((x) => x.startsWith("Feita por Mateus")) && todas.some((x) => x.startsWith("Cancelada por Mayra")), JSON.stringify(todas));
  await mm.click('.trat.t-feita >> button:has-text("Reabrir")');
  await mm.click('.trat.t-feita >> button:has-text("Sim, reabrir")');
  await mm.waitForTimeout(800);
  ok("reabrir volta o pedido para pendente", (await s(mm, "return s.querySelector('#n-tratativas').textContent")) === "1");
  await mm.context().close();

  // (01/12/2026) no tablet o Mateus não conseguia atender: tocar em "Recusar" abre o teclado, a janela fica mais baixa, e o
  // redesenho (a cada resize) fechava o formulário antes de dar para escrever. Aqui o teclado é a altura que diminui.
  const mt2 = await (await nav.newContext({ viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true })).newPage();
  await abrirPainel(mt2, "Mateus", "tratativas");
  await mt2.waitForSelector("#tratativas .trat.t-pendente", { timeout: 30000 });
  await mt2.waitForTimeout(500);
  const alvos = await s(mt2, "return [...s.querySelectorAll('#tratativas .trat.t-pendente .trat-acoes button')].map((b) => Math.round(b.getBoundingClientRect().height))");
  await mt2.locator('#tratativas .trat.t-pendente >> nth=0 >> button:has-text("Recusar")').tap();
  await mt2.waitForTimeout(300);
  await mt2.setViewportSize({ width: 820, height: 680 });
  await mt2.waitForTimeout(600);
  const comTeclado = await s(mt2, "const t = s.querySelector('#tratativas .trat.t-pendente'); return !!(t && t.querySelector('.trat-form textarea'))");
  if (comTeclado) {
    await mt2.locator("#tratativas .trat.t-pendente >> nth=0 >> textarea").fill("Recusada no tablet");
    await mt2.locator('#tratativas .trat.t-pendente >> nth=0 >> button:has-text("Recusar o pedido")').tap();
    await mt2.waitForTimeout(1000);
  }
  const noTablet = await s(mt2, "return { pend: s.querySelector('#n-tratativas').textContent, erro: [...s.querySelectorAll('.trat-erro')].map((m) => m.textContent).join('') }");
  ok("no tablet: os botões da resposta com 40 px, e com o teclado aberto o formulário fica — dá para escrever e recusar",
    alvos.length === 2 && alvos.every((h) => h >= 40) && comTeclado && noTablet.pend === "" && !noTablet.erro, JSON.stringify({ alvos, comTeclado, noTablet }));
  await mt2.context().close();

  // a consulta não vê as tratativas nem a caixinha (não lê a fita nem lança)
  const vc = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await abrirPainel(vc, "Visitante", "tratativas");
  await vc.waitForSelector("#c-carteira, #geral", { state: "attached", timeout: 30000 });
  await vc.evaluate(() => { location.hash = "#/os?aba=carteira"; });
  await vc.waitForTimeout(1500);
  const consulta = await s(vc, "return { aba: !s.querySelector('#aba-tratativas').hidden, caixas: s.querySelectorAll('.marca-os').length }");
  ok("a consulta (só vê o painel) não tem a aba Tratativas nem a caixinha de marcar", !consulta.aba && consulta.caixas === 0, JSON.stringify(consulta));
  await vc.context().close();
}

// ── o painel de OS no tablet (24/11/2026) ────────────────────────────────────
// Em pé (800 px), as abas numa linha só, com o "Mais" (26/11/2026; antes Frotas, Executantes e Auditoria ficavam
// escondidas à direita); os filtros com 40 px de altura para o dedo; no gráfico que filtra, o primeiro toque mostra a dica com
// "Toque de novo para abrir" e o segundo abre a lista. Com o mouse, o clique continua abrindo na hora.
{
  const abrirExec = async (pg) => {
    vigiarCSP(pg);
    await pg.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(pg, "Mateus");
    await pg.evaluate(() => { location.hash = "#/os?aba=executantes"; });
    await pg.waitForSelector("#g-exec svg [data-acao]", { timeout: 30000 });
    await pg.waitForTimeout(500);
  };
  const tab = await (await nav.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true })).newPage();
  await abrirExec(tab);
  // (26/11/2026) as abas numa linha só: as que cabem à vista, o resto no "Mais"; nada escondido à direita
  const vista = await tab.evaluate(() => {
    const s = document.querySelector(".os-host").shadowRoot, abas = s.querySelector(".abas");
    const naLinha = [...abas.children].filter((x) => x.classList.contains("aba") && !x.hidden), mais = s.querySelector("#aba-mais");
    return { cabem: abas.scrollWidth <= abas.clientWidth + 1, linha: Math.round(abas.getBoundingClientRect().height),
      dentro: naLinha.concat(mais.hidden ? [] : [mais]).every((b) => Math.round(b.getBoundingClientRect().right) <= innerWidth),
      noMenu: s.querySelectorAll(".aba-menu .aba[data-aba]").length, mais: !mais.hidden,
      pill: Math.round(s.querySelector(".pill").getBoundingClientRect().height) };
  });
  ok("no tablet em pé, as abas numa linha só (o que não cabe está no Mais, nada escondido à direita) e os filtros com 40 px para o dedo",
    vista.cabem && vista.linha < 60 && vista.dentro && vista.mais === vista.noMenu > 0 && vista.pill >= 40, JSON.stringify(vista));
  const pedaco = await tab.$("#g-exec svg [data-acao] path");
  await pedaco.scrollIntoViewIfNeeded();
  await tab.waitForTimeout(500);
  const bb = await pedaco.boundingBox();
  const tocar = async () => { await tab.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await tab.waitForTimeout(500); };
  const estado = () => tab.evaluate(() => { const d = document.querySelector(".os-host").shadowRoot.querySelector("#dica");
    return { hash: location.hash, dica: d && !d.hidden ? d.textContent : "" }; });
  await tocar();
  const t1 = await estado();
  await tocar();
  const t2 = await estado();
  ok("no tablet, o primeiro toque numa barra do Backlog por executante mostra a dica (com 'Toque de novo para abrir') e não muda de aba",
    t1.hash.includes("aba=executantes") && t1.dica.includes("Toque de novo para abrir"), JSON.stringify(t1).slice(0, 200));
  ok("e o segundo toque na mesma barra abre a Carteira filtrada pela pessoa", t2.hash.includes("aba=carteira"), JSON.stringify(t2).slice(0, 200));
  await tab.context().close();
  const pcx = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  await abrirExec(pcx);
  await pcx.hover("#g-exec svg [data-acao] path");
  await pcx.waitForTimeout(200);
  const passou = await pcx.evaluate(() => { const d = document.querySelector(".os-host").shadowRoot.querySelector("#dica"); return d && !d.hidden ? d.textContent : ""; });
  await pcx.click("#g-exec svg [data-acao] path");
  await pcx.waitForTimeout(500);
  ok("com o mouse nada muda: passar mostra a dica (sem o aviso do toque) e o clique abre a Carteira na hora",
    !!passou && !passou.includes("Toque de novo") && (await pcx.evaluate(() => location.hash)).includes("aba=carteira"), passou.slice(0, 120));
  await pcx.context().close();
  // (24/11/2026) o destaque do toque: com a dica aberta, a barra tocada fica acesa e as outras recuam; a dica fechou
  // (rolou a página), o destaque vai junto. Antes o :hover prendia: depois de rolar, a barra que ficava sob o dedo
  // acendia e as outras ficavam apagadas, sem dica nenhuma. No gráfico da idade da Visão geral, que tem várias colunas
  // nos dados de teste (o do Backlog por executante tem uma pessoa só aqui); o destaque é o mesmo em todos.
  {
    const tb = await (await nav.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true })).newPage();
    vigiarCSP(tb);
    await tb.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(tb, "Mateus");
    await tb.evaluate(() => { location.hash = "#/os?aba=geral"; });
    await tb.waitForSelector("#g-idade svg .col path", { timeout: 30000 });
    await tb.waitForTimeout(500);
    await tb.evaluate(() => { const e = document.createElement("div"); e.style.height = "1600px"; document.querySelector("#tela").append(e); });
    const p0 = await tb.$("#g-idade svg .col path");
    await p0.scrollIntoViewIfNeeded();
    await tb.waitForTimeout(400);
    const b0 = await p0.boundingBox();
    const medir = () => tb.evaluate(() => {
      const s = document.querySelector(".os-host").shadowRoot, d = s.querySelector("#dica");
      const ops = [...s.querySelectorAll("#g-idade svg .col")].map((g) => Number(getComputedStyle(g).opacity));
      return { dica: !!d && !d.hidden, tocadas: s.querySelectorAll(".tocada").length, apagadas: ops.filter((o) => o < 0.99).length, barras: ops.length };
    });
    await tb.touchscreen.tap(b0.x + b0.width / 2, b0.y + b0.height / 2);
    await tb.waitForTimeout(500);
    const aberta = await medir();
    const cdp = await tb.context().newCDPSession(tb);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 400, y: 1000 }] });
    for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 400, y: 1000 - (200 * i) / 12 }] }); await tb.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await tb.waitForTimeout(700);
    const rolou = await medir();
    ok("no tablet, com a dica aberta a coluna tocada fica acesa e as outras recuam",
      aberta.dica && aberta.barras > 1 && aberta.tocadas === 1 && aberta.apagadas === aberta.barras - 1, JSON.stringify(aberta));
    ok("e, rolada a página (a dica fecha), nenhuma coluna fica apagada: o destaque não prende no último toque",
      !rolou.dica && rolou.tocadas === 0 && rolou.apagadas === 0, JSON.stringify(rolou));
    await tb.context().close();
  }
  // (24/11/2026) a rolagem com o dedo: em cima da tabela da Carteira, quem anda é a página (a tabela rolava por dentro,
  // até 70% da tela, e o dedo ficava preso nela)
  {
    const tb = await (await nav.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true })).newPage();
    vigiarCSP(tb);
    await tb.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(tb, "Mateus");
    await tb.evaluate(() => { location.hash = "#/os?aba=carteira"; });
    await tb.waitForSelector("#c-carteira tbody tr", { timeout: 30000 });
    await tb.waitForTimeout(400);
    // com poucas OS de teste a página não tem o que rolar: alonga o fim dela para a conta valer; e a tabela vai para
    // perto do alto da tela, para o dedo começar em cima dela
    await tb.evaluate(() => { const e = document.createElement("div"); e.style.height = "1600px"; document.querySelector("#tela").append(e); });
    await tb.evaluate(() => { const r = document.querySelector(".os-host").shadowRoot.querySelector("#c-carteira .tab").getBoundingClientRect(); scrollBy(0, r.top - 300); });
    await tb.waitForTimeout(400);
    const bt = await (await tb.$("#c-carteira .tab")).boundingBox();
    const x = Math.round(bt.x + bt.width / 2), y = Math.round(bt.y + Math.min(bt.height / 2, 120));
    const antes = await tb.evaluate(() => scrollY);
    const cdp = await tb.context().newCDPSession(tb);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - (250 * i) / 12 }] }); await tb.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await tb.waitForTimeout(700);
    const rolou = { pagina: Math.round((await tb.evaluate(() => scrollY)) - antes),
      dentro: await tb.evaluate(() => document.querySelector(".os-host").shadowRoot.querySelector("#c-carteira .tab").scrollTop) };
    ok("no tablet, o dedo em cima da tabela da Carteira rola a página (e não a tabela por dentro)", rolou.pagina > 100 && rolou.dentro === 0, JSON.stringify(rolou));
    await tb.context().close();
  }
}

// ── a barra lateral recolhida (24/11/2026) ───────────────────────────────────
// O botão no canto do logo deixa o menu só com os ícones (64 px) e a tela ganha a largura; a escolha fica no aparelho.
{
  const pm = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  vigiarCSP(pm);
  await pm.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(pm, "Mateus");
  await pm.waitForTimeout(500);
  const medir = () => pm.evaluate(() => ({ menu: Math.round(document.querySelector("#menu").getBoundingClientRect().width),
    tela: Math.round(document.querySelector("#tela").getBoundingClientRect().width), rotulo: document.querySelector("#brecolher").getAttribute("aria-label"),
    nomes: [...document.querySelectorAll("#menu nav a > span:not(.cont)")].filter((s) => s.offsetWidth > 0).length }));
  const aberto = await medir();
  await pm.click("#brecolher");
  await pm.waitForTimeout(300);
  const recolhido = await medir();
  await pm.reload({ waitUntil: "networkidle" });
  await pm.waitForSelector("#brecolher", { timeout: 10000 });
  await pm.waitForTimeout(500);
  const recarregado = await medir();
  ok("o menu recolhe: só os ícones, 64 px, e a tela ganha a largura",
    aberto.menu > 200 && aberto.nomes > 0 && aberto.rotulo === "Recolher o menu" &&
    recolhido.menu === 64 && recolhido.nomes === 0 && recolhido.tela > aberto.tela + 100 && recolhido.rotulo === "Abrir o menu", JSON.stringify([aberto, recolhido]));
  ok("e continua recolhido ao abrir de novo", recarregado.menu === 64 && recarregado.rotulo === "Abrir o menu", JSON.stringify(recarregado));
  await pm.click("#brecolher");
  await pm.waitForTimeout(300);
  const deNovo = await medir();
  ok("e abre de novo, com os nomes", deNovo.menu === aberto.menu && deNovo.nomes === aberto.nomes && deNovo.rotulo === "Recolher o menu", JSON.stringify(deNovo));
  // (01/12/2026) o painel de OS só se redesenha quando a largura dele muda (o teclado do tablet muda só a altura): recolher
  // o menu não muda a largura da janela, mas muda a do painel — e os gráficos têm de ocupar a largura nova
  await pm.evaluate(() => { location.hash = "#/os?aba=frotas"; });
  await pm.waitForSelector(".os-host", { timeout: 30000 });
  // (30/12/2026, a etapa 10) os gráficos da Frotas estão no "Mais análises" dela
  await pm.waitForSelector("#frotas .mais-bt", { timeout: 30000 });
  await abrirMaisFrotas(pm);
  await pm.waitForSelector("#frotas .graf svg", { timeout: 30000 });
  await pm.waitForTimeout(500);
  const largGraf = () => pm.evaluate(() => Math.round(document.querySelector(".os-host").shadowRoot.querySelector("#frotas .graf svg").getBoundingClientRect().width));
  const g0 = await largGraf();
  await pm.click("#brecolher");
  await pm.waitForTimeout(700);
  const g1 = await largGraf();
  await pm.click("#brecolher");
  await pm.waitForTimeout(700);
  const g2 = await largGraf();
  ok("no painel de OS, recolher o menu redesenha os gráficos na largura nova (e abrir volta)", g1 > g0 + 100 && Math.abs(g2 - g0) <= 2, `${g0} → ${g1} → ${g2}`);
  await pm.context().close();
}

// ── o site abre na OS (30/12/2026, a etapa 9) ─────────────────────────────────
// Quem vê o painel começa nele; no menu, a OS Makro no alto, acesa em qualquer aba (os atalhos da Carteira e da
// Programação saíram no mesmo dia: repetiam as abas do painel); a OS Makro do menu e o voltar do navegador trocam a aba
// sem baixar o painel de novo; no celular, a OS Makro na barra de baixo.
{
  const po = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  vigiarCSP(po);
  po.on("pageerror", e => console.log("  [erro na página]", e.message));
  await po.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(po, "Mateus");
  await po.waitForSelector(".os-host", { timeout: 30000 });
  await po.waitForSelector("#n-carteira", { timeout: 30000 });
  await po.waitForTimeout(500);
  const menuOs = () => po.evaluate(() => ({ hash: location.hash,
    aceso: [...document.querySelectorAll("#menu nav a.ativo")].map(a => a.textContent.trim()).join("|"),
    atual: [...document.querySelectorAll("#menu nav a[aria-current=page]")].map(a => a.textContent.trim()).join("|"),
    aba: document.querySelector(".os-host").shadowRoot.querySelector(".abas .aba[aria-selected=true]")?.dataset.aba || "",
    mesmo: document.querySelector(".os-host") === window.__hostOs }));
  await po.evaluate(() => { window.__hostOs = document.querySelector(".os-host"); });
  const comeco = await menuOs();
  ok("quem vê o painel começa nele, com a OS Makro acesa no menu", comeco.hash.startsWith("#/os") && comeco.aceso === "OS Makro" && comeco.atual === "OS Makro" && comeco.aba === "geral", JSON.stringify(comeco));
  const itens = await po.evaluate(() => ({ sub: document.querySelectorAll("#menu nav a.sub").length,
    nomes: [...document.querySelectorAll("#menu nav a span:not(.cont)")].map(s => s.textContent.trim()) }));
  ok("o menu não repete as abas do painel: nem Carteira de OS nem Programação de OS embaixo da OS Makro",
    !itens.sub && !itens.nomes.includes("Carteira de OS") && !itens.nomes.includes("Programação de OS"), JSON.stringify(itens));
  await irAba(po, "programacao");
  await po.waitForTimeout(600);
  const naProg = await menuOs();
  ok("a aba aberta pelo painel vai para o endereço, e a OS Makro continua acesa no menu",
    naProg.mesmo && naProg.aba === "programacao" && naProg.aceso === "OS Makro" && naProg.atual === "OS Makro" && naProg.hash === "#/os?aba=programacao", JSON.stringify(naProg));
  await po.click('#menu nav a[href="#/os"]');
  await po.waitForTimeout(700);
  const deVolta = await menuOs();
  ok("e a OS Makro do menu volta à Visão geral, no mesmo painel", deVolta.mesmo && deVolta.aba === "geral" && deVolta.aceso === "OS Makro", JSON.stringify(deVolta));
  await po.goBack();
  await po.waitForTimeout(700);
  const voltou = await menuOs();
  ok("e o voltar do navegador volta à aba de antes, ainda no mesmo painel", voltou.mesmo && voltou.aba === "programacao" && voltou.aceso === "OS Makro", JSON.stringify(voltou));
  await po.context().close();
  // no celular, a OS Makro na barra de baixo (antes ficava no Mais), sem os atalhos
  const pc = await (await nav.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  vigiarCSP(pc);
  await pc.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(pc, "Mateus");
  await pc.waitForTimeout(800);
  const barra = await pc.evaluate(() => [...document.querySelectorAll("#menu nav a")].filter(a => a.offsetWidth > 0).map(a => (a.querySelector("span:not(.cont)") || a).textContent.trim()));
  ok("no celular, a OS Makro é a primeira da barra de baixo, sem os atalhos", barra.join("|") === "OS Makro|Avaliação|Preventivas|Movimentação|Mais", barra.join("|"));
  await pc.context().close();
}

// ── as reprogramações (02/12/2026, pedido do Mateus) ─────────────────────────
// O Protheus não guarda a data programada de antes: o painel compara a de cada OS a cada atualização. Uma versão de
// antes disso (sem o histórico) fica no ar; a atualização seguinte refaz o histórico com as cópias guardadas e mostra
// a OS reprogramada (a 100001: de 04/11, a previsão da STL, para 12/11 na P. In. Man.) e a que ganhou data (a 100002)
// na Programação, na lista e na ficha. A mesma atualização de novo: nada a publicar (o histórico não muda à toa).
{
  const PASTA = "/tmp/mkt-os-teste";
  const rp = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  vigiarCSP(rp);
  rp.on("pageerror", e => console.log("  [erro na página (reprogramações)]", e.message));
  await rp.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(rp, "Mateus");
  await rp.evaluate(() => { location.hash = "#/os?aba=programacao"; });
  await rp.waitForSelector("#pg-reprog", { timeout: 30000 });
  // a versão no ar publicada de novo sem o histórico: como as versões de antes das reprogramações
  const semHist = await rp.evaluate(async () => {
    const I = await import("/js/os/importar.js"), P = await import("/js/os/publicar.js");
    const atual = await I.baixarJSON(P.ATUAL);
    const D = { ...atual.D };
    delete D.reprog;
    delete D.reprog_desde;
    delete D.congeladas;
    const agora = new Date();
    const p = { versao: atual.versao, D, meta: { ...atual.meta, versao_id: P.idDaVersao(atual.meta.base, agora), publicado_em: agora.toISOString(), publicado_por: "Teste",
      anterior: { id: atual.meta.versao_id, base: atual.meta.base }, sha_dados: await P.shaDosDados(D) } };
    p.meta.importacoes = [...(atual.meta.importacoes || []), { ...I.linhaDaImportacao(p), ...P.linhaDaVersao(p) }];
    const r = await P.publicar({ io: I.ioDoBucket, pacote: p, quem: "Teste", versaoAberta: await I.ioDoBucket.versaoNoAr() });
    return { id: r.id, tinha: Array.isArray(atual.D.reprog), base: atual.meta.base };
  });
  await rp.reload({ waitUntil: "networkidle" });
  await rp.waitForSelector("#pg-reprog", { timeout: 30000 });
  const semTxt = (await rp.textContent("#pg-reprog")).replace(/\s+/g, " ");
  ok("reprogramações: as versões de agora levam o histórico; numa de antes, o cartão diz que ele começa na próxima atualização",
    semHist.tinha && /A partir da próxima atualização com o Protheus/.test(semTxt) && !(await rp.$("#pg-reprog .kpi")), JSON.stringify(semHist) + " · " + semTxt.slice(0, 160));
  await rp.click("#os-atualizar");
  await rp.fill("#imp-data", "2026-11-10");
  await rp.setInputFiles("#imp-arq", [`${PASTA}/STJ_10nov.xlsx`, `${PASTA}/STL_10nov.xlsx`]);
  await rp.waitForFunction(() => !document.querySelector(".os-host").shadowRoot.querySelector("#os-importar .imp-acoes .botao.prim").disabled, null, { timeout: 30000 });
  const resRp = (await rp.textContent("#os-importar .imp-reprog")).replace(/\s+/g, " ");
  ok("na atualização: o que mudou na data programada desde a versão no ar, e o histórico refeito com as cópias guardadas",
    /^Reprogramações desde 05\/11\/2026: 1 OS reprogramada · 1 ganhou data\. O histórico foi refeito com \d+ cópias guardadas do painel, desde 05\/11\/2026\.$/.test(resRp), resRp);
  // (02/12/2026) e as semanas fechadas, congeladas com as cópias guardadas: a de 02/11 pela última atualização dela (06/11)
  const resCg = ((await rp.textContent("#os-importar .imp-congela").catch(() => "")) || "").replace(/\s+/g, " ").trim();
  ok("e as semanas fechadas congeladas com as cópias guardadas: a de 02 a 08/11, pela última atualização dela",
    /^Semanas fechadas congeladas com as cópias guardadas: 02\/11 a 08\/11 — as programadas de cada uma ficam como estavam na última atualização dela\.$/.test(resCg), resCg);
  await rp.click('button:has-text("Publicar no painel")');
  await rp.waitForFunction(() => { const t = document.querySelector(".os-host").shadowRoot.querySelector("#sub"); return t && /10\/11\/2026/.test(t.textContent); }, null, { timeout: 30000 });
  await irAba(rp, "programacao");
  await rp.waitForSelector("#pg-reprog .kpi", { timeout: 15000 });
  const kRp = await rp.$$eval("#pg-reprog .kpi", (v) => v.map((k) => [k.querySelector(".rot").textContent.trim(), k.querySelector(".val").textContent, k.querySelector(".pe").textContent]));
  ok("a Programação (a semana de 09/11): 1 reprogramada (8 dias para depois), nenhuma antecipada ou tirada, 1 que ganhou data",
    JSON.stringify(kRp.map((k) => k.slice(0, 2))) === JSON.stringify([["Reprogramadas", "1"], ["Antecipadas", "0"], ["Tiradas da programação", "0"], ["Ganharam data", "1"]]) &&
    /em média 8 dias para depois/.test(kRp[0][2]), JSON.stringify(kRp));
  // (02/12/2026) a semana de 02/11 congelou com a 100001 programada (na cópia de 06/11, pela previsão de 04/11); hoje ela está
  // para 12/11, e pelas datas de hoje a semana ficaria com nenhuma
  await rp.hover('#pg-seq svg g.col:has-text("S45")');
  await rp.waitForTimeout(300);
  const dicaS45 = ((await rp.textContent("#dica")) || "").replace(/\s+/g, " ");
  ok("a semana de 02/11 congelada: 1 programada (a 100001, que depois foi para 12/11), e de qual atualização ela veio",
    /^S45.*Programadas\s*1Executadas/.test(dicaS45) && /Semana congelada\s*programadas da atualização de 06\/11/.test(dicaS45), dicaS45.slice(0, 320));
  await rp.mouse.move(2, 2);
  await rp.click('#pg-reprog .kpi:has-text("Reprogramadas")');
  await rp.waitForTimeout(500);
  const linhasRp = await rp.$$eval("#pg-lista tbody tr", (v) => v.map((tr) => [(tr.querySelector('td[data-k="os"]') || {}).textContent || "", (tr.querySelector('td[data-k="reprog"]') || {}).textContent || ""]));
  ok("o número abre a lista das reprogramadas, com o caminho da data na coluna Reprogramada", linhasRp.length === 1 && /100001/.test(linhasRp[0][0]) && linhasRp[0][1] === "04/11 → 12/11",
    JSON.stringify(linhasRp));
  await rp.click('#pg-lista tbody tr:has-text("100001")');
  await rp.waitForSelector(".detalhe", { timeout: 10000 });
  const fichaRp = (await rp.$eval(".detalhe", (d) => d.textContent)).replace(/\s+/g, " ");
  ok("a ficha da OS: reprogramada 1 vez, e o que mudou na data programada, em qual atualização",
    /Reprogramada ?1 vez ?04\/11 → 12\/11/.test(fichaRp) && /Data programada ?Reprogramada 04\/11\/26 → 12\/11\/26 \(\+8 dias\) na atualização de 10\/11\/26/.test(fichaRp), fichaRp.slice(0, 500));
  await rp.keyboard.press("Escape");
  await rp.waitForTimeout(200);
  await rp.click('#pg-reprog .kpi:has-text("Ganharam data")');
  await rp.waitForTimeout(400);
  const ganhou = await rp.$$eval("#pg-lista tbody tr", (v) => v.map((tr) => (tr.querySelector('td[data-k="os"]') || {}).textContent || ""));
  ok("e o 'Ganharam data' abre a que passou a ter data programada", ganhou.length === 1 && /100002/.test(ganhou[0]), JSON.stringify(ganhou));
  // (29/12/2026) a troca de regra das congeladas: a versão no ar publicada de novo sem a regra delas (como as de antes de
  // 29/12). A Programação avisa; a atualização refaz as congeladas com as cópias guardadas e diz quais; a versão nova vai
  // com a regra — e a mesma atualização de novo, logo abaixo, não tem nada a publicar
  await rp.evaluate(async () => {
    const I = await import("/js/os/importar.js"), P = await import("/js/os/publicar.js");
    const atual = await I.baixarJSON(P.ATUAL);
    const D = { ...atual.D };
    delete D.congeladas_regra;
    // como a regra de antes teria deixado a semana de 02/11: sem a 100001 (só no teste, com dado inventado)
    D.congeladas = { ...D.congeladas, "2026-11-02": { ...D.congeladas["2026-11-02"], c: [] } };
    const agora = new Date();
    const p = { versao: atual.versao, D, meta: { ...atual.meta, versao_id: P.idDaVersao(atual.meta.base, agora), publicado_em: agora.toISOString(), publicado_por: "Teste",
      anterior: { id: atual.meta.versao_id, base: atual.meta.base }, sha_dados: await P.shaDosDados(D) } };
    p.meta.importacoes = [...(atual.meta.importacoes || []), { ...I.linhaDaImportacao(p), ...P.linhaDaVersao(p) }];
    await P.publicar({ io: I.ioDoBucket, pacote: p, quem: "Teste", versaoAberta: await I.ioDoBucket.versaoNoAr() });
  });
  await rp.reload({ waitUntil: "networkidle" });
  await rp.waitForSelector("#pg-topo .pg-regras", { state: "attached", timeout: 30000 });
  const regraAntes = (await rp.textContent("#pg-topo .pg-regras")).replace(/\s+/g, " ");
  await rp.click("#os-atualizar");
  await rp.fill("#imp-data", "2026-11-10");
  await rp.setInputFiles("#imp-arq", [`${PASTA}/STJ_10nov.xlsx`, `${PASTA}/STL_10nov.xlsx`]);
  await rp.waitForFunction(() => !document.querySelector(".os-host").shadowRoot.querySelector("#os-importar .imp-acoes .botao.prim").disabled, null, { timeout: 30000 });
  const resRegra = ((await rp.textContent("#os-importar .imp-congela").catch(() => "")) || "").replace(/\s+/g, " ").trim();
  ok("a versão no ar com as congeladas da regra de antes: a Programação avisa, e a atualização as refaz com as cópias guardadas e diz o antes e depois (a de 02 a 08/11: 0 → 1)",
    /As semanas congeladas ainda estão com a regra de antes: a próxima atualização com o Protheus as refaz/.test(regraAntes) &&
    /^Semanas congeladas refeitas com a regra de 29\/12 \(a categoria Programada e a liberação\), pelas cópias guardadas\. Programadas, antes → depois \(sem os filtros da barra\): 02\/11 a 08\/11: 0 → 1\.$/.test(resRegra),
    resRegra + " · " + regraAntes.slice(-240));
  await rp.click('button:has-text("Publicar no painel")');
  await rp.waitForFunction(() => /seguem esta regra/.test((document.querySelector(".os-host").shadowRoot.querySelector("#pg-topo .pg-regras") || {}).textContent || ""), null, { timeout: 30000 });
  ok("publicada, a versão nova vai com a regra das congeladas, e a Programação diz que elas seguem a regra nova",
    /As semanas congeladas seguem esta regra: foram refeitas com as cópias guardadas\./.test((await rp.textContent("#pg-topo .pg-regras")).replace(/\s+/g, " ")));
  await rp.click("#os-atualizar");
  await rp.fill("#imp-data", "2026-11-10");
  await rp.setInputFiles("#imp-arq", [`${PASTA}/STJ_10nov.xlsx`, `${PASTA}/STL_10nov.xlsx`]);
  await rp.waitForSelector("#os-importar .imp-resumo .imp-cuidado, #os-importar .imp-versao", { timeout: 30000 });
  const deNovoRp = (await rp.innerText(".imp-resumo")).replace(/\s+/g, " ");
  ok("a mesma atualização de novo: nada a publicar (o histórico não muda à toa)", /Nada a publicar/.test(deNovoRp) &&
    /Reprogramações desde 10\/11\/2026: nenhuma OS em aberto mudou a data programada\.$/.test((await rp.textContent("#os-importar .imp-reprog")).trim()), deNovoRp.slice(-300));
  await rp.context().close();
}

// ── a próxima semana por executante (21/12/2026, a etapa 4 da auditoria) ─────
// A versão no ar (a de 10/11) ganha, só no teste, a previsão de um segundo executante (inventado) na 100001 para a terça
// da próxima semana de verdade (a de depois de hoje). Por dia, o gráfico; por executante, a tabela: a OS conta para cada
// pessoa, com as horas previstas dela na OS. E o A programar dessa versão: nada (a não liberada, na nota).
{
  const px = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  vigiarCSP(px);
  px.on("pageerror", e => console.log("  [erro na página (próxima semana)]", e.message));
  await px.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(px, "Mateus");
  await px.evaluate(() => { location.hash = "#/os?aba=programacao"; });
  await px.waitForSelector("#pg-prox", { timeout: 30000 });
  const pubProx = await px.evaluate(async () => {
    const I = await import("/js/os/importar.js"), P = await import("/js/os/publicar.js");
    const atual = await I.baixarJSON(P.ATUAL);
    const D = JSON.parse(JSON.stringify(atual.D));
    const i = D.os.findIndex((a) => a[0] === "100001");
    const h = new Date(), hoje = Date.UTC(h.getFullYear(), h.getMonth(), h.getDate()), base = Date.parse(D.base + "T00:00:00Z"), ref = Math.max(hoje, base);
    const terca = new Date(ref - ((new Date(ref).getUTCDay() + 6) % 7) * 864e5 + 8 * 864e5).toISOString().slice(0, 10);
    D.exec["Beltrano de Teste"] = [[i, 0, 3.5, terca, ""]];
    const agora = new Date();
    const p = { versao: atual.versao, D, meta: { ...atual.meta, versao_id: P.idDaVersao(atual.meta.base, agora), publicado_em: agora.toISOString(), publicado_por: "Teste",
      anterior: { id: atual.meta.versao_id, base: atual.meta.base }, sha_dados: await P.shaDosDados(D) } };
    p.meta.importacoes = [...(atual.meta.importacoes || []), { ...I.linhaDaImportacao(p), ...P.linhaDaVersao(p) }];
    const r = await P.publicar({ io: I.ioDoBucket, pacote: p, quem: "Teste", versaoAberta: await I.ioDoBucket.versaoNoAr() });
    return { id: r.id, i, terca, base: D.base };
  });
  await px.reload({ waitUntil: "networkidle" });
  await px.waitForSelector("#pg-prox .seg", { timeout: 30000 });
  // (30/12/2026, a etapa 11) o cartão começa por esta semana: a próxima, a um toque
  await px.click('#pg-prox .seg[aria-label="Qual semana"] button:has-text("Próxima semana")');
  await px.waitForSelector('#pg-prox .seg[aria-label="Ver a próxima semana"]', { timeout: 5000 });
  const proxDia = (await px.textContent("#pg-prox")).replace(/\s+/g, " ");
  const segProx = await px.$$eval('#pg-prox .seg[aria-label="Ver a próxima semana"] button', (v) => v.map((b) => b.textContent + (b.getAttribute("aria-pressed") === "true" ? "*" : "")));
  ok("a próxima semana com a 100001: por dia (o gráfico, de começo), com a troca e o Imprimir a semana",
    /1 OS programada em 1 frota/.test(proxDia) && segProx.join("|") === "Por dia*|Por executante" && !!(await px.$("#pg-prox .graf svg")) && await px.isVisible("#pg-prox .imp-prog"),
    JSON.stringify(pubProx) + " · " + segProx.join("|") + " · " + proxDia.slice(0, 160));
  await px.click('#pg-prox .seg button:has-text("Por executante")');
  await px.waitForSelector("#pg-prox .bt-lin", { timeout: 5000 });
  const linhasProx = await px.$$eval("#pg-prox .bt-lin", (v) => v.map((l) => [l.querySelector(".bt-nome b").textContent, ...[...l.querySelectorAll(".bt-n")].map((n) => n.textContent)]));
  const cabProx = await px.$$eval("#pg-prox .bt-cab button", (v) => v.map((b) => b.textContent));
  ok("por executante: a OS conta para cada pessoa da STL, com as horas previstas dela; sem o gráfico, com a nota de como é contado",
    JSON.stringify(linhasProx) === JSON.stringify([["Beltrano de Teste", "1", "3,5 h", "1"], ["Fulano de Teste", "1", "2 h", "1"]]) &&
    cabProx.join("|") === "Executante|OS na semana|Horas previstas|Frotas" && !(await px.$("#pg-prox .graf svg")) &&
    /As horas são as previstas da pessoa na OS, inteiras/.test(await px.textContent("#pg-prox .pg-prox-nota")),
    JSON.stringify(linhasProx) + " · " + cabProx.join("|"));
  ok("e o Enviar do cartão continua (os números da tabela)", await px.isVisible("#pg-prox .env:not([hidden]) .baixar"));
  const kApProx = await px.$$eval("#pg-aprog .kpi .val", (v) => v.map((x) => x.textContent));
  const notaApProx = ((await px.textContent("#pg-aprog .pg-ap-nl").catch(() => "")) || "").replace(/\s+/g, " ");
  ok("e o A programar dessa versão: a 100001 está programada (nada a programar); a 100002, não liberada com a data passada, fica na nota",
    kApProx.join("|") === "0|0|0" && /^Fora da conta: 1 OS não liberada/.test(notaApProx), kApProx.join("|") + " · " + notaApProx);
  // o relatório leva o gráfico por dia (a tabela não vira imagem) e, depois dele, a tela volta à escolha da pessoa
  await px.click("#os-relatorio");
  await px.waitForSelector("#detalhe .rel-info", { timeout: 5000 });
  const [dRelP] = await Promise.all([px.waitForEvent("download", { timeout: 60000 }), px.click('#detalhe button:has-text("Baixar o PDF")')]);
  const bRelP = await readFile(await dRelP.path());
  await px.keyboard.press("Escape");
  await px.waitForTimeout(300);
  const segDepois = await px.$$eval('#pg-prox .seg[aria-label="Ver a próxima semana"] button', (v) => v.map((b) => b.textContent + (b.getAttribute("aria-pressed") === "true" ? "*" : "")));
  ok("com o Por executante escolhido, o relatório sai e a tela continua por executante", bRelP.subarray(0, 5).toString() === "%PDF-" &&
    segDepois.join("|") === "Por dia|Por executante*" && !!(await px.$("#pg-prox .bt-lin")), segDepois.join("|"));
  await px.click('#pg-prox .seg button:has-text("Por dia")');
  await px.waitForSelector("#pg-prox .graf svg", { timeout: 5000 });
  ok("e volta para o gráfico por dia", !(await px.$("#pg-prox .bt-lin")));
  await px.context().close();
}

// ── esta semana, dia a dia (30/12/2026, a etapa 11) ──────────────────────────
// Uma versão, só no teste, com o export na quarta da semana de hoje e a previsão de um segundo executante (inventado) na
// 100001 para a segunda: programada para um dia antes do export e ainda aberta, é a que ficou para trás. Por dia, o
// gráfico das programadas × executadas (o clique no dia abre a lista dele); por executante, as executadas e as que faltam.
{
  const ps = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  vigiarCSP(ps);
  ps.on("pageerror", e => console.log("  [erro na página (esta semana)]", e.message));
  await ps.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(ps, "Mateus");
  await ps.evaluate(() => { location.hash = "#/os?aba=programacao"; });
  await ps.waitForSelector("#pg-prox", { timeout: 30000 });
  const pubSem = await ps.evaluate(async () => {
    const I = await import("/js/os/importar.js"), P = await import("/js/os/publicar.js");
    const atual = await I.baixarJSON(P.ATUAL);
    const D = JSON.parse(JSON.stringify(atual.D));
    const i = D.os.findIndex((a) => a[0] === "100001");
    const h = new Date(), hoje = Date.UTC(h.getFullYear(), h.getMonth(), h.getDate());
    const seg = hoje - ((new Date(hoje).getUTCDay() + 6) % 7) * 864e5, dia = (n) => new Date(seg + n * 864e5).toISOString().slice(0, 10);
    D.base = dia(2);
    D.exec["Beltrano de Teste"] = [[i, 0, 3.5, dia(0), ""]];
    const agora = new Date();
    const p = { versao: atual.versao, D, meta: { ...atual.meta, base: D.base, versao_id: P.idDaVersao(D.base, agora), publicado_em: agora.toISOString(), publicado_por: "Teste",
      anterior: { id: atual.meta.versao_id, base: atual.meta.base }, sha_dados: await P.shaDosDados(D) } };
    p.meta.importacoes = [...(atual.meta.importacoes || []), { ...I.linhaDaImportacao(p), ...P.linhaDaVersao(p) }];
    const r = await P.publicar({ io: I.ioDoBucket, pacote: p, quem: "Teste", versaoAberta: await I.ioDoBucket.versaoNoAr() });
    return { id: r.id, seg: dia(0), base: D.base };
  });
  const dmB = pubSem.base.slice(8, 10) + "/" + pubSem.base.slice(5, 7);
  await ps.reload({ waitUntil: "networkidle" });
  await ps.waitForSelector('#pg-prox .seg[aria-label="Ver esta semana"]', { timeout: 30000 });
  const esta = (await ps.textContent("#pg-prox")).replace(/\s+/g, " ");
  const tit = ((await ps.textContent("#pg-prox .pg-prox-tit")) || "").replace(/\s+/g, " ").trim();
  ok("esta semana, dia a dia: a 100001, programada para a segunda e ainda aberta, ficou para trás, à vista com o Ver quais; o gráfico dos dias",
    /Esta semana, dia a dia/.test(esta) && tit.startsWith("1 OS de um dia antes de " + dmB + " ainda sem executar") && /Ver quais$/.test(tit) &&
    (await ps.getAttribute("#pg-prox .graf svg", "aria-label")) === "Programadas × executadas" && (await ps.$$("#pg-prox .graf svg g.col")).length === 7 &&
    await ps.isVisible("#pg-prox .imp-prog"), JSON.stringify(pubSem) + " · " + tit + " · " + esta.slice(0, 160));
  await ps.click('#pg-prox .pg-prox-tit button:has-text("Ver quais")');
  await ps.waitForTimeout(600);
  const listaFic = await ps.$$eval("#pg-lista tbody tr", (v) => v.map((tr) => (tr.querySelector('td[data-k="os"]') || {}).textContent || ""));
  ok("o Ver quais abre a lista no grupo das que ficaram para trás, com a 100001", listaFic.length === 1 && /100001/.test(listaFic[0]) &&
    (await ps.innerText("#pg-lista")).includes("Ficaram para trás"), JSON.stringify(listaFic));
  await ps.locator(".os-host >> css=#pg-prox .graf svg g.col").first().click();
  await ps.waitForTimeout(600);
  const listaDia = await ps.$$eval("#pg-lista tbody tr", (v) => v.map((tr) => (tr.querySelector('td[data-k="os"]') || {}).textContent || ""));
  ok("e o clique na segunda abre a lista das programadas para ela", listaDia.length === 1 && /100001/.test(listaDia[0]) &&
    (await ps.innerText("#pg-lista")).includes("Programadas para segunda, "), JSON.stringify(listaDia));
  await ps.click('#pg-prox .seg button:has-text("Por executante")');
  await ps.waitForSelector("#pg-prox .bt-lin", { timeout: 5000 });
  const linhasSem = await ps.$$eval("#pg-prox .bt-lin", (v) => v.map((l) => [l.querySelector(".bt-nome b").textContent, ...[...l.querySelectorAll(".bt-n")].map((n) => n.textContent)]));
  const cabSem = await ps.$$eval("#pg-prox .bt-cab button", (v) => v.map((b) => b.textContent));
  ok("por executante: as OS da semana de cada um, as executadas, as que faltam e as horas previstas",
    JSON.stringify(linhasSem) === JSON.stringify([["Beltrano de Teste", "1", "0", "1", "3,5 h", "1"], ["Fulano de Teste", "1", "0", "1", "2 h", "1"]]) &&
    cabSem.join("|") === "Executante|OS na semana|Executadas|Faltam|Horas previstas|Frotas", JSON.stringify(linhasSem) + " · " + cabSem.join("|"));
  await ps.click('#pg-prox .seg[aria-label="Qual semana"] button:has-text("Próxima semana")');
  await ps.waitForTimeout(400);
  const prox2 = (await ps.textContent("#pg-prox")).replace(/\s+/g, " ");
  ok("e a próxima semana, a um toque: nesta versão, nada nela", /Programado para a próxima semana/.test(prox2) && /Nada programado no Protheus para a próxima semana/.test(prox2), prox2.slice(0, 200));
  await ps.context().close();
}

// ── o site publicado com a página aberta (12/11/2026) ───────────────────────
// A tela chega na hora de abrir, mas o módulo que a página carregou ao começar
// fica na memória: publicado o site com a página aberta, a Avaliação nova usou o
// js/avaliacao.js velho e parou com "A.periodoAnterior is not a function". Aqui
// a publicação acontece na cópia servida, com a página aberta: a tela nova usa
// uma função que só o módulo novo tem. A página recarrega sozinha uma vez e abre.
{
  const COPIA = "/tmp/mkt-copia-interacao/js/";
  const pv = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  vigiarCSP(pv);
  await pv.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(pv, "Mateus");
  // começa noutra tela, com a página recém-carregada: a Avaliação ainda não está na memória, o js/avaliacao.js já
  await pv.evaluate(() => { location.hash = "#/movimentacoes"; });
  await pv.waitForTimeout(400);
  await pv.reload({ waitUntil: "networkidle" });
  await pv.waitForTimeout(400);
  const [modAntes, telaAntes] = await Promise.all([readFile(COPIA + "avaliacao.js", "utf8"), readFile(COPIA + "tela/avaliacao.js", "utf8")]);
  try {
    await writeFile(COPIA + "avaliacao.js", modAntes + "\nexport const versaoDoTeste = () => \"nova\";\n");
    await writeFile(COPIA + "tela/avaliacao.js", telaAntes + "\nA.versaoDoTeste();\n");
    await pv.evaluate(() => { sessionStorage.removeItem("mkt-recarga"); window.__antesDaPublicacao = true; });
    await pv.evaluate(() => { location.hash = "#/avaliacao"; });
    await pv.waitForFunction(() => !window.__antesDaPublicacao && (document.querySelector("#tela h1") || {}).textContent === "Avaliação da operação",
      null, { timeout: 15000 }).catch(() => {});
    const depois = await pv.evaluate(() => ({ recarregou: !window.__antesDaPublicacao, h1: (document.querySelector("#tela h1") || {}).textContent || "",
      falha: (document.querySelector("#tela .falha-carga") || {}).textContent || "" }));
    ok("o site publicado com a página aberta: a tela nova não usa o módulo velho — a página recarrega sozinha e a Avaliação abre",
      depois.recarregou && depois.h1 === "Avaliação da operação" && !depois.falha, JSON.stringify(depois));
    // se a tela falhar de novo logo depois (um defeito de verdade), não fica recarregando: mostra o porquê e os botões
    await writeFile(COPIA + "tela/avaliacao.js", telaAntes + "\nA.funcaoQueNaoExiste();\n");
    await pv.evaluate(() => { location.hash = "#/movimentacoes"; });
    await pv.waitForTimeout(400);
    await pv.reload({ waitUntil: "networkidle" });
    await pv.waitForTimeout(400);
    await pv.evaluate(() => { sessionStorage.setItem("mkt-recarga", String(Date.now())); window.__semRecarga = true; location.hash = "#/avaliacao"; });
    await pv.waitForSelector("#tela .falha-carga", { timeout: 10000 }).catch(() => {});
    const falha = await pv.evaluate(() => ({ semRecarga: !!window.__semRecarga, txt: (document.querySelector("#tela .falha-carga") || {}).textContent || "" }));
    ok("e se falhar de novo logo depois, não fica recarregando: diz o porquê e oferece tentar de novo",
      falha.semRecarga && falha.txt.includes("Não consegui abrir esta tela") && falha.txt.includes("funcaoQueNaoExiste") && falha.txt.includes("Tentar de novo"),
      JSON.stringify(falha).slice(0, 300));
  } finally {
    await writeFile(COPIA + "avaliacao.js", modAntes);
    await writeFile(COPIA + "tela/avaliacao.js", telaAntes);
  }
}

// ── teclado e rolagem (16/12/2026) ──────────────────────────────────────────
// O Mateus achou defeitos de teclado e de rolagem em várias abas, no celular e no computador. Uma sonda passou em cada
// tela e aba (digitar em cada campo, usar cada filtro, abrir a ficha, subir com o Shift+Tab) e estes eram os de verdade.
{
  // o que tem o foco, atravessando a área isolada do painel de OS
  const FOCO = `(() => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; })()`;
  const tk = await (await nav.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  vigiarCSP(tk);
  tk.on("pageerror", e => console.log("  [erro na página]", e.message));
  await tk.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(tk, "Mateus");
  const ui = `import(location.origin + "/js/ui.js")`;

  // 1. a caixa (a ficha): o Tab roda dentro dela, a página de trás não rola, o Esc fecha e o foco volta para quem abriu
  await tk.evaluate(() => { location.hash = "#/avaliacao?a=lista"; });
  await tk.waitForTimeout(1500);
  await tk.evaluate(() => { document.body.style.paddingBottom = "2400px"; });   // página comprida, para a roda ter o que rolar
  const temLinha = await tk.evaluate(() => {
    const l = [...document.querySelectorAll('#tela [tabindex="0"]:not([role=tab])')].find(n => n.getBoundingClientRect().height > 10);
    if (!l) return false;
    l.dataset.abreFicha = "1"; l.scrollIntoView({ block: "center" }); l.focus(); return true;
  });
  ok("a lista da Avaliação tem uma linha que abre a ficha pelo teclado", temLinha);
  if (temLinha) {
    const y0 = await tk.evaluate(() => Math.round(scrollY));
    await tk.keyboard.press("Enter");
    await tk.waitForSelector(".fundo .caixa");
    await tk.waitForTimeout(100);
    ok("com a ficha aberta, a página de trás fica travada (html.travado)", await tk.evaluate(() => document.documentElement.classList.contains("travado")));
    await tk.mouse.move(1260, 400);   // o fundo escuro, ao lado da caixa
    await tk.mouse.wheel(0, 600);
    await tk.waitForTimeout(400);
    ok("e a roda do mouse no fundo escuro não rola a página de trás", await tk.evaluate(() => Math.round(scrollY)) === y0,
      `${y0} → ${await tk.evaluate(() => Math.round(scrollY))}`);
    let fora = 0;
    for (let i = 0; i < 20; i++) { await tk.keyboard.press("Tab"); if (!await tk.evaluate(`!!(${FOCO} && ${FOCO}.closest(".caixa"))`)) fora++; }
    for (let i = 0; i < 6; i++) { await tk.keyboard.press("Shift+Tab"); if (!await tk.evaluate(`!!(${FOCO} && ${FOCO}.closest(".caixa"))`)) fora++; }
    ok("o Tab e o Shift+Tab rodam dentro da ficha, sem sair para a página de trás", fora === 0, `${fora} vezes fora`);
    await tk.keyboard.press("Escape");
    await tk.waitForTimeout(200);
    const depois = await tk.evaluate(() => ({ caixa: !!document.querySelector(".fundo .caixa"), travado: document.documentElement.classList.contains("travado"),
      volta: !!(document.activeElement && document.activeElement.dataset.abreFicha), y: Math.round(scrollY) }));
    ok("o Esc fecha a ficha, destrava a página e o foco volta para a linha que abriu, sem rolar", !depois.caixa && !depois.travado && depois.volta && depois.y === y0,
      JSON.stringify({ ...depois, y0 }));
  }
  // uma caixa por cima da outra: o Esc fecha só a de cima, e a de baixo continua travando a página
  await tk.evaluate(async (ui) => {
    const U = await eval(ui);
    window.__cxA = U.caixa({ titulo: "A de baixo", corpo: U.el("p", {}, "a de baixo"), acoes: [{ rotulo: "Ok", classe: "primario", valor: "a" }] });
    await new Promise(r => setTimeout(r, 80));
    window.__cxB = U.caixa({ titulo: "A de cima", corpo: U.el("p", {}, "a de cima"), acoes: [{ rotulo: "Sim", classe: "primario", valor: "b" }] });
    await new Promise(r => setTimeout(r, 80));
  }, ui);
  await tk.keyboard.press("Escape");
  await tk.waitForTimeout(150);
  const umaSo = await tk.evaluate(() => ({ n: document.querySelectorAll(".fundo .caixa").length, titulo: (document.querySelector(".fundo .caixa h2") || {}).textContent,
    travado: document.documentElement.classList.contains("travado") }));
  ok("com uma caixa por cima de outra, o Esc fecha só a de cima e a de baixo segue travando a página", umaSo.n === 1 && umaSo.titulo === "A de baixo" && umaSo.travado,
    JSON.stringify(umaSo));
  await tk.keyboard.press("Escape");
  await tk.waitForTimeout(150);
  ok("e o segundo Esc fecha a de baixo e destrava", await tk.evaluate(() => !document.querySelector(".fundo .caixa") && !document.documentElement.classList.contains("travado")));
  ok("no computador, a caixa que abre põe o cursor no primeiro campo (como antes)", await tk.evaluate(async () => {
    const U = await import(location.origin + "/js/ui.js");
    U.caixa({ titulo: "Um campo", corpo: U.el("input", { type: "text", class: "campo-teste" }), acoes: [{ rotulo: "Ok", classe: "primario", valor: 1 }] });
    await new Promise(r => setTimeout(r, 120));
    const noCampo = document.activeElement === document.querySelector(".campo-teste");
    U.fecharCaixa();
    return noCampo;
  }));
  await tk.evaluate(() => { document.body.style.paddingBottom = ""; });

  // 2. a Análise da Avaliação não pula para o alto quando chega um lançamento
  await tk.evaluate(() => { location.hash = "#/avaliacao?a=analise"; });
  await tk.waitForTimeout(1500);
  const yA = await tk.evaluate(() => { scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) / 2)); return Math.round(scrollY); });
  await tk.evaluate(() => mkt.ev.forcarAviso());
  await tk.waitForTimeout(700);
  const yA2 = await tk.evaluate(() => Math.round(scrollY));
  ok("a Análise da Avaliação fica onde a pessoa estava quando chega um lançamento (não pula para o alto)", yA > 100 && Math.abs(yA2 - yA) <= 2, `${yA} → ${yA2}`);

  // 3. subindo com o Shift+Tab, o foco não fica atrás do topo preso no alto
  await tk.evaluate(() => { location.hash = "#/preventivas?v=painel"; });
  await tk.waitForTimeout(1500);
  const escondidos = [];
  const ultimo = await tk.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight);
    const f = [...document.querySelectorAll("#tela button, #tela a[href], #tela input, #tela select")].filter(n => n.getClientRects().length && !n.disabled);
    if (f.length) f[f.length - 1].focus();
    return f.length;
  });
  for (let i = 0; i < Math.min(30, ultimo); i++) {
    await tk.keyboard.press("Shift+Tab");
    const r = await tk.evaluate(() => {
      const a = document.activeElement;
      if (!a || !a.closest("#tela")) return null;
      const b = a.getBoundingClientRect();
      if (!b.width || !b.height) return null;
      const hit = document.elementFromPoint(b.left + Math.min(b.width / 2, 20), Math.max(0, b.top + Math.min(b.height / 2, 10)));
      // (30/12/2026) num gráfico (a fatia de uma rosca é um <g> do SVG), o ponto medido pode cair na fatia do lado: vale o
      // desenho inteiro — o que se procura é o topo preso por cima. E o nome sai do atributo: no SVG, o className é um objeto
      const caixa = a.ownerSVGElement || a;
      return hit && (hit === a || a.contains(hit) || hit.contains(a) || caixa.contains(hit)) ? null
        : (a.textContent || a.getAttribute("class") || a.tagName).trim().slice(0, 25) + " atrás de " + (hit ? hit.id || hit.getAttribute("class") || hit.tagName : "nada");
    });
    if (r) escondidos.push(r);
  }
  ok("subindo com o Shift+Tab, o foco não fica escondido atrás do topo", ultimo > 5 && !escondidos.length, escondidos.slice(0, 3).join("; "));
  await tk.context().close();

  // 4. no celular, a busca da Movimentação não pula enquanto se digita (a lista encolhe, a página ficava curta)
  const tc = await (await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  vigiarCSP(tc);
  await tc.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(tc, "Mateus");
  await tc.evaluate(() => { location.hash = "#/movimentacoes?vista=lista"; });
  await tc.waitForTimeout(1500);
  // o campo no meio da tela, com a página rolada (a lista desta passada é comprida: os testes de cima lançaram várias)
  const ini = await tc.evaluate(() => {
    const n = document.querySelector("#tela input.busca");
    if (!n) return null;
    n.scrollIntoView({ block: "center" });
    return { top: Math.round(n.getBoundingClientRect().top), y: Math.round(scrollY) };
  });
  if (ini && ini.y > 30) {
    await tc.locator("#tela input.busca").tap();
    for (const c of "zq9x") { await tc.keyboard.type(c); await tc.waitForTimeout(120); }
    await tc.waitForTimeout(300);
    const fim = await tc.evaluate(() => ({ top: Math.round(document.querySelector("#tela input.busca").getBoundingClientRect().top), y: Math.round(scrollY),
      foco: document.activeElement === document.querySelector("#tela input.busca") }));
    ok("no celular, a busca da Movimentação fica no lugar enquanto se digita e a lista encolhe", fim.foco && Math.abs(fim.top - ini.top) <= 4,
      JSON.stringify({ ini, fim }));
    for (let i = 0; i < 4; i++) await tc.keyboard.press("Backspace");
  } else ok("a Movimentação tem a busca, no meio de uma página que rola", false, JSON.stringify(ini));
  // no toque, os campos têm 16px (com menos, o iPhone dá zoom na página ao tocar no campo) e a caixa que abre não põe o
  // cursor no campo de digitar (o teclado abria sozinho e cobria a caixa); no computador, o cursor vai para o campo
  ok("no celular, os campos de digitar têm 16px (o iPhone não dá zoom ao tocar)", await tc.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector("#tela input.busca")).fontSize) >= 16));
  const focoNaCaixa = async (pg) => pg.evaluate(async () => {
    const U = await import(location.origin + "/js/ui.js");
    U.caixa({ titulo: "Um campo", corpo: U.el("input", { type: "text", class: "campo-teste" }), acoes: [{ rotulo: "Ok", classe: "primario", valor: 1 }] });
    await new Promise(r => setTimeout(r, 120));
    const a = document.activeElement, r = a === document.querySelector(".campo-teste") ? "campo" : a && a.classList.contains("caixa") ? "caixa" : a && a.tagName;
    U.fecharCaixa();
    return r;
  });
  ok("no celular, a caixa que abre não põe o cursor no campo (o teclado não abre sozinho)", await focoNaCaixa(tc) === "caixa");

  // 5. o painel de OS no celular: tocar num filtro não joga a página para o alto
  await tc.evaluate(() => { location.hash = "#/os?aba=executantes"; });
  await tc.waitForTimeout(3500);
  const filtro = await tc.evaluate(() => {
    const host = [...document.querySelectorAll("#tela *")].find(x => x.shadowRoot);
    if (!host) return null;
    const b = [...host.shadowRoot.querySelectorAll("button[aria-pressed]")].find(x => x.getClientRects().length && x.closest(".vista"));
    if (!b) return null;
    b.dataset.filtroTeste = "1";
    b.scrollIntoView({ block: "center" });
    return { y: Math.round(scrollY), max: document.documentElement.scrollHeight - innerHeight };
  });
  if (filtro && filtro.y > 50) {
    await tc.locator('[data-filtro-teste="1"]').tap();
    await tc.waitForTimeout(700);
    const y2 = await tc.evaluate(() => Math.round(scrollY));
    ok("no celular, tocar num filtro do painel de OS deixa a página onde estava", Math.abs(y2 - filtro.y) <= 2, `${filtro.y} → ${y2}`);
  } else ok("o painel de OS no celular tem um filtro no meio da página para tocar", false, JSON.stringify(filtro));
  await tc.context().close();

  // 6. o painel de OS no computador: o brilho do esqueleto não passa pela linha dos títulos, e o detalhe trava a página
  const to = await (await nav.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  vigiarCSP(to);
  await to.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(to, "Mateus");
  await to.evaluate(() => { location.hash = "#/os?aba=frotas"; });
  await to.waitForTimeout(3500);
  const cab = await to.evaluate(() => {
    const host = [...document.querySelectorAll("#tela *")].find(x => x.shadowRoot);
    const esq = host && host.shadowRoot.querySelector(".bt-cab button.esq");
    const outro = host && [...host.shadowRoot.querySelectorAll(".bt-cab button:not(.esq)")].find(b => b.getClientRects().length);
    if (!esq || !outro) return null;
    outro.scrollIntoView({ block: "center" });
    const r = outro.getBoundingClientRect();
    let hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    while (hit && hit.shadowRoot) { const h2 = hit.shadowRoot.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!h2 || h2 === hit) break; hit = h2; }
    return { depois: getComputedStyle(esq, "::after").content, acerta: hit === outro };
  });
  ok("a coluna Frota da tabela de frotas não leva o brilho do esqueleto (e os outros títulos recebem o clique)", !!cab && cab.depois === "none" && cab.acerta, JSON.stringify(cab));
  await irAba(to, "carteira");
  await to.waitForTimeout(800);
  const abriu = await to.evaluate(() => {
    const host = [...document.querySelectorAll("#tela *")].find(x => x.shadowRoot);
    const td = host && host.shadowRoot.querySelector("#carteira tbody tr td:nth-child(3)");
    if (!td) return false;
    td.click();
    const d = host.shadowRoot.querySelector("#detalhe");
    return !!d && !d.hidden;
  });
  if (abriu) {
    ok("com o detalhe da OS aberto, a página de trás fica parada", await to.evaluate(() => document.documentElement.style.overflow === "hidden"));
    await to.keyboard.press("Escape");
    await to.waitForTimeout(150);
    ok("e fechar o detalhe destrava a página", await to.evaluate(() => document.documentElement.style.overflow === ""));
  } else ok("a Carteira de OS tem uma linha que abre o detalhe", false);
  await to.context().close();
}

// ── a versão nova avisa sem trocar de tela (09/12/2026) ─────────────────────
// Quem fica numa tela só (o painel de OS, trocando de aba lá dentro) não trocava de tela no menu e seguia com o código
// velho: a folha da carteira saiu antiga depois de publicada a nova. O site confere a versão também a cada 5 minutos e
// quando a aba volta a ficar à vista; achou (o service worker trocou), a faixa do alto avisa, com o botão de atualizar.
// Aqui a publicação é a troca do sw.js da cópia servida (que nos testes é vazio de propósito: este bloco põe um que
// assume a página, como o de verdade, em duas versões), e a conferência é a do próprio site.
{
  const SW = "/tmp/mkt-copia-interacao/sw.js";
  const swVazio = await readFile(SW, "utf8");
  const swDe = (v) => `// versão ${v} (teste)\nself.addEventListener("install", () => self.skipWaiting());\nself.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));\n`;
  const pa = await (await nav.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  vigiarCSP(pa);
  try {
    await writeFile(SW, swDe(1));
    await pa.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(pa, "Mateus");
    await pa.reload({ waitUntil: "networkidle" });   // agora com o service worker no comando da página desde o começo
    await pa.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    await writeFile(SW, swDe(2));
    await pa.evaluate(() => { window.__mesmaPagina = true; return navigator.serviceWorker.getRegistration().then((r) => r && r.update()); });
    await pa.waitForFunction(() => /versão nova do site/i.test((document.querySelector("#faixa") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
    const aviso = await pa.evaluate(() => ({ faixa: (document.querySelector("#faixa") || {}).textContent || "", mesma: !!window.__mesmaPagina }));
    ok("a versão nova do site avisa na faixa do alto, sem trocar de tela e sem recarregar sozinha", /versão nova do site/i.test(aviso.faixa) && aviso.mesma, JSON.stringify(aviso));
    await pa.click('#faixa button:has-text("Atualizar agora")');
    await pa.waitForFunction(() => !window.__mesmaPagina, null, { timeout: 15000 }).catch(() => {});
    await pa.waitForTimeout(800);
    const depois = await pa.evaluate(() => ({ recarregou: !window.__mesmaPagina, faixa: (document.querySelector("#faixa") || {}).textContent || "" }));
    ok("e o Atualizar agora recarrega a página, que volta sem o aviso", depois.recarregou && !/versão nova do site/i.test(depois.faixa), JSON.stringify(depois));
  } finally {
    await writeFile(SW, swVazio);
    await pa.context().close();
  }
}

// ── as animações curtas (30/12/2026, a etapa 13) ─────────────────────────────
// Abrir e fechar o recolhido desliza (a altura muda em 0,18 s, em vez de pular), o traço corre da aba de antes até a
// nova, o número que muda com o filtro conta do valor de antes até o novo, e a tela do site entra como a aba do painel.
// Com "reduzir movimento" no aparelho, nada disso: muda na hora, como antes. O clique e a medida vão juntos, na página
// (a animação dura 0,18 s: uma ida e volta do teste podia passar dela).
{
  const abrirOS = async (opc) => {
    const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 }, ...opc });
    const pg = await ctx.newPage();
    vigiarCSP(pg);
    pg.on("pageerror", (e) => console.log("  [erro na página (animações)]", e.message));
    await pg.goto(site.endereco, { waitUntil: "networkidle" });
    await entrarComo(pg, "Mateus");
    await pg.evaluate(() => { location.hash = "#/os?aba=programacao"; });
    await pg.waitForSelector(".os-host >> css=#pg-seq .como-contado", { state: "attached", timeout: 30000 });
    await pg.waitForTimeout(900);
    return pg;
  };
  // clica (na página) e mede logo em seguida, no mesmo passo
  const naPagina = (pg, passo) => pg.evaluate(passo);
  const COMO = () => { const d = document.querySelector(".os-host").shadowRoot.querySelector("#pg-seq .como-contado");
    return { open: d.open, anim: d.getAnimations().length, h: Math.round(d.getBoundingClientRect().height), ov: d.style.overflow }; };
  const clicarComo = new Function(`const d = document.querySelector(".os-host").shadowRoot.querySelector("#pg-seq .como-contado");
    d.querySelector("summary").click(); return (${COMO.toString()})();`);
  const ABA = (aba) => { const r = document.querySelector(".os-host").shadowRoot, b = r.querySelector(`.aba[data-aba="${aba}"]`);
    b.click();
    const l = r.querySelector(".abas > .aba-linha"), nova = r.querySelector(`.aba[data-aba="${aba}"]`);
    return { linha: !!l, anim: l ? l.getAnimations().length : 0, espera: nova.classList.contains("linha-espera"), correndo: r.querySelector(".abas").classList.contains("correndo") }; };
  const DEPOIS_ABA = () => { const r = document.querySelector(".os-host").shadowRoot;
    return { linha: !!r.querySelector(".abas > .aba-linha"), espera: !!r.querySelector(".linha-espera"), correndo: r.querySelector(".abas").classList.contains("correndo") }; };
  const MAIS_FR = () => { const r = document.querySelector(".os-host").shadowRoot, c = r.querySelector('#frotas .mais-analises > .mais-corpo');
    return { aberto: c.parentElement.classList.contains("aberto"), anim: c.getAnimations().length, h: Math.round(c.getBoundingClientRect().height), ov: c.style.overflow }; };
  const clicarMaisFr = new Function(`const r = document.querySelector(".os-host").shadowRoot; r.querySelector('#frotas .mais-analises > .mais-bt').click();
    return (${MAIS_FR.toString()})();`);
  const PERIODO = () => { const r = document.querySelector(".os-host").shadowRoot, vals = () => [...r.querySelectorAll("#pg-topo .kpi .val")].map((v) => v.textContent.trim());
    const antes = vals();
    r.querySelector("#f-periodo").click();
    const op = [...r.querySelectorAll("#pop .per-op")].find((b) => /Em 2026/.test(b.textContent));
    if (op) op.click();
    return { antes, depois: vals(), contando: r.querySelectorAll("#pg-topo .kpi .val[data-conta]").length, op: !!op }; };
  const CONTANDO = () => document.querySelector(".os-host").shadowRoot.querySelectorAll(".kpi .val[data-conta]").length;

  // com movimento
  const pa = await abrirOS({});
  const c0 = await naPagina(pa, COMO), c1 = await naPagina(pa, clicarComo);
  await pa.waitForTimeout(350);
  const c2 = await naPagina(pa, COMO), c3 = await naPagina(pa, clicarComo);
  await pa.waitForTimeout(350);
  const c4 = await naPagina(pa, COMO);
  ok("o Como é contado abre deslizando (aberto na hora, a altura correndo) e fecha deslizando (o open sai só no fim)",
    !c0.open && c1.open && c1.anim === 1 && c2.open && c2.anim === 0 && c2.h > c0.h + 10 && c3.open && c3.anim === 1 && !c4.open && c4.anim === 0 &&
    c4.h === c0.h && c4.ov === "", JSON.stringify([c0, c1, c2, c3, c4]));
  const n0 = await naPagina(pa, PERIODO);
  await pa.waitForTimeout(350);
  const n1 = await naPagina(pa, CONTANDO);
  ok("o número que muda com o filtro (o período) conta do valor de antes até o novo, e para logo (o texto é o de verdade o tempo todo)",
    n0.op && n0.antes.join("|") !== n0.depois.join("|") && n0.contando > 0 && n1 === 0, JSON.stringify({ ...n0, n1 }));
  const l0 = await naPagina(pa, new Function(`return (${ABA.toString()})("frotas");`));
  await pa.waitForTimeout(350);
  const l1 = await naPagina(pa, DEPOIS_ABA);
  ok("o traço da aba corre da aba de antes até a nova (um traço só, por cima; o da aba nova espera) e some no fim",
    l0.linha && l0.anim === 1 && l0.espera && l0.correndo && !l1.linha && !l1.espera && !l1.correndo, JSON.stringify([l0, l1]));
  await pa.waitForTimeout(600);
  const m0 = await naPagina(pa, MAIS_FR), m1 = await naPagina(pa, clicarMaisFr);
  await pa.waitForTimeout(350);
  const m2 = await naPagina(pa, MAIS_FR), m3 = await naPagina(pa, clicarMaisFr);
  await pa.waitForTimeout(350);
  const m4 = await naPagina(pa, MAIS_FR);
  ok("o Mais análises abre e fecha deslizando: a altura corre da de antes até a de depois, e o overflow volta ao de antes",
    !m0.aberto && m0.h === 0 && m1.aberto && m1.anim === 1 && m2.anim === 0 && m2.h > 100 && !m3.aberto && m3.anim === 1 && m4.anim === 0 && m4.h === 0 && m4.ov === "",
    JSON.stringify([m0, m1, m2, m3, m4]));
  await pa.evaluate(() => { location.hash = "#/preventivas"; });
  const entrou = await pa.waitForFunction(() => document.querySelector("#tela").classList.contains("tela-entra"), null, { timeout: 5000, polling: "raf" }).then(() => true).catch(() => false);
  await pa.waitForTimeout(500);
  ok("a tela do site entra como a aba do painel (a classe da entrada, que sai logo depois)",
    entrou && !(await pa.evaluate(() => document.querySelector("#tela").classList.contains("tela-entra"))));
  await pa.context().close();

  // sem movimento (o aparelho pede menos movimento): tudo muda na hora, como antes
  const pr = await abrirOS({ reducedMotion: "reduce" });
  const r1 = await naPagina(pr, clicarComo), r2 = await naPagina(pr, clicarComo);
  const rn = await naPagina(pr, PERIODO);
  const rl = await naPagina(pr, new Function(`return (${ABA.toString()})("frotas");`));
  await pr.waitForTimeout(600);
  const rm = await naPagina(pr, clicarMaisFr);
  await pr.evaluate(() => { location.hash = "#/preventivas"; });
  const rEntrou = await pr.waitForFunction(() => document.querySelector("#tela").classList.contains("tela-entra"), null, { timeout: 1500, polling: "raf" }).then(() => true).catch(() => false);
  ok("com menos movimento no aparelho, nada disso: o Como é contado e o Mais análises mudam na hora, sem traço correndo, sem contar e sem a entrada da tela",
    r1.open && r1.anim === 0 && !r2.open && rn.contando === 0 && !rl.linha && !rl.espera && rm.aberto && rm.anim === 0 && !rEntrou,
    JSON.stringify({ r1, r2, rn, rl, rm, rEntrou }));
  await pr.context().close();
}

// ── mais rápido (30/12/2026, a etapa 14): o que o painel guarda não prende número velho ───────────────────────
// O painel guarda o recorte enquanto os filtros não mudam, e em cima dele a conta da programação e a do backlog de cada
// período. Trocar de aba e voltar dá os mesmos números; mudar o período muda; voltar ao período de antes dá os de antes.
{
  const pq = await (await nav.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" })).newPage();
  vigiarCSP(pq);
  const erros = [];
  pq.on("pageerror", (e) => erros.push(e.message));
  await pq.goto(site.endereco, { waitUntil: "networkidle" });
  await entrarComo(pq, "Mateus");
  await pq.evaluate(() => { location.hash = "#/os?aba=programacao"; });
  await pq.waitForSelector(".os-host >> css=#pg-topo .kpi .val", { timeout: 30000 });
  await pq.waitForTimeout(800);
  const nums = (sel) => pq.evaluate((s) => [...document.querySelector(".os-host").shadowRoot.querySelectorAll(s)].map((v) => v.textContent.trim()).join("|"), sel);
  const periodo = async (rot) => {
    await pq.click(".os-host >> css=#f-periodo");
    await pq.click(`.os-host >> css=#pop .per-op:has-text("${rot}")`);
    await pq.waitForTimeout(400);
  };
  const p0 = await nums("#pg-topo .kpi .val");
  await irAba(pq, "desempenho");
  const d0 = await nums("#avanco .kpi .val");
  await irAba(pq, "programacao");
  const p1 = await nums("#pg-topo .kpi .val");
  await periodo("Em 2026");
  const p2 = await nums("#pg-topo .kpi .val");
  await irAba(pq, "desempenho");
  const d2 = await nums("#avanco .kpi .val");
  await irAba(pq, "programacao");
  await periodo("Semana atual");
  const p3 = await nums("#pg-topo .kpi .val");
  await irAba(pq, "desempenho");
  const d3 = await nums("#avanco .kpi .val");
  ok("trocar de aba e voltar dá os mesmos números; mudar o período muda os da Programação e os da Desempenho; voltar ao período de antes dá os de antes",
    !!p0 && p1 === p0 && p2 !== p0 && p3 === p0 && !!d0 && d2 !== d0 && d3 === d0 && !erros.length, JSON.stringify({ p0, p1, p2, p3, d0, d2, d3, erros }));
  // a busca também: o número da aba Carteira muda com ela e volta sem ela
  const nc = () => pq.evaluate(() => document.querySelector(".os-host").shadowRoot.querySelector("#n-carteira").textContent);
  const c0 = await nc();
  await pq.fill(".os-host >> css=#f-q", "100001");
  await pq.waitForTimeout(600);
  const c1 = await nc();
  await pq.fill(".os-host >> css=#f-q", "");
  await pq.waitForTimeout(600);
  ok("e a busca muda o número da Carteira e, apagada, devolve o de antes", c1 !== c0 && (await nc()) === c0, JSON.stringify({ c0, c1 }));
  await pq.context().close();
}

ok("nenhuma página foi barrada pela política de conteúdo (CSP)", !recusasCSP.length, recusasCSP.slice(0, 3).join(" | "));

await nav.close();
site.fechar();
console.log(falhou ? `\n${falhou} falharam` : "\ntudo como projetado");
process.exit(falhou ? 1 : 0);
