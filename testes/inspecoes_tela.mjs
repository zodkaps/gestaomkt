// As inspeções no navegador (15/12/2026): o inspetor do começo ao fim (o rascunho, a irregularidade com foto, a
// conferência, a conclusão e o PDF que sai sozinho), a inspetora que só olha, a fila do PCM (salvar e o conflito de
// dois salvando ao mesmo tempo), a versão 2 do PDF, o checklist e o celular.
//
//     bash testes/banco_local.sh --novo                               # o Postgres local, limpo
//     PG_LOCAL=<socket> node testes/supabase_falso.mjs &              # o servidor de mentira, com o 09 de verdade
//     node testes/inspecoes_tela.mjs
//
// Dados inventados (as frotas F-TESTE-*, a foto feita no próprio navegador). Nada sai da máquina.
import pw from "/opt/node-tools/node_modules/playwright/index.js";
import { servirCopia, entrarComo } from "./sitefalso.mjs";
const { chromium } = pw;

const NUVEM = process.env.NUVEM_FALSA || "http://127.0.0.1:8124";
const site = servirCopia({ nuvem: NUVEM, porta: 8128, pasta: "/tmp/mkt-copia-inspecoes" });

let falhou = 0, passou = 0;
const ok = (nome, cond, detalhe = "") => {
  console.log(`  ${cond ? "ok  " : "FALHA"} ${nome}${detalhe && !cond ? " — " + detalhe : ""}`);
  if (cond) passou++; else falhou++;
};

const nav = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errosDaPagina = [];
async function pagina(nome, opcoes = {}) {
  const ctx = await nav.newContext({ viewport: { width: 1180, height: 820 }, acceptDownloads: true, ...opcoes });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosDaPagina.push(`${nome}: ${e.message}`));
  await p.goto(site.endereco, { waitUntil: "networkidle" });
  await p.waitForTimeout(300);
  await entrarComo(p, nome);
  await p.waitForTimeout(600);
  return p;
}
const ir = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(1000); };
const texto = (p, s) => p.$eval(s, (n) => n.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
/** espera até a condição valer (ou o tempo acabar) */
async function ate(fn, ms = 15000) {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => false);
    if (v || Date.now() > fim) return v;
    await new Promise((ok) => setTimeout(ok, 250));
  }
}
const sinal = (p) => texto(p, ".insp-sinal");
const avisoNaTela = (p, trecho) => ate(async () => (await p.evaluate(() => document.body.innerText)).includes(trecho), 5000);

try {
  // ── o inspetor ──
  console.log("o inspetor, do começo ao fim");
  const igor = await pagina("Igor");
  ok("o inspetor entra direto na Nova inspeção, e o menu dele só tem as Inspeções",
    (await igor.evaluate(() => location.hash)) === "#/inspecoes?a=nova" &&
    JSON.stringify(await igor.$$eval("#menu nav a", (as) => as.map((a) => a.textContent.trim()))) === JSON.stringify(["Inspeções"]));
  await igor.fill("#insp-frota", "f-teste-1");
  await igor.fill("#insp-local", "Pátio de teste");
  ok("a frota da lista mostra o tipo do veículo", /Cavalo mecânico/.test(await texto(igor, ".insp-dica-frota")));
  await igor.click("button:has-text('Começar a inspeção')");
  ok("começar abre o rascunho", await ate(async () => /[?&]r=/.test(await igor.evaluate(() => location.hash))));
  await igor.waitForTimeout(600);

  const itens = await igor.$$(".insp-grupo-itens:not([hidden]) .insp-item");
  for (let i = 0; i < itens.length; i++) await (await itens[i].$(i === 1 ? ".insp-r-irregular" : ".insp-r-ok")).click();
  await igor.fill(".insp-irr textarea", "Vazamento de óleo no retentor (teste)");
  await igor.click(".insp-irr .insp-p1");
  const jpg = await igor.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 1200; c.height = 900;
    const x = c.getContext("2d"); x.fillStyle = "#4a6"; x.fillRect(0, 0, 1200, 900);
    const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.8));
    const a = new Uint8Array(await b.arrayBuffer()); let s = ""; for (const v of a) s += String.fromCharCode(v); return btoa(s);
  });
  await (await igor.$$(".insp-irr input[type=file]"))[1].setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpg, "base64") });
  ok("a barra do andamento enche (o preenchimento tinha altura zero: a classe .grande do site esmagava)",
    await igor.$eval(".insp-prog-grande > span", (s) => s.getBoundingClientRect().height > 4 && s.getBoundingClientRect().width > 4));
  ok("a irregularidade, a foto e as respostas sobem para o banco", await ate(async () => /Tudo no banco/.test(await sinal(igor)) && /1 foto/.test(await sinal(igor)), 20000),
    await sinal(igor));

  await igor.click("button:has-text('Abrir todos os grupos')");
  await igor.waitForTimeout(300);
  for (const b of await igor.$$(".insp-item.r-pendente .insp-r-ok")) await b.click();
  await igor.click("button:has-text('Adicionar irregularidade')");
  await igor.waitForTimeout(300);
  await igor.fill(".caixa input[type=text]", "Para-brisa (teste)");
  await igor.click(".caixa footer button.primario");
  await igor.waitForTimeout(300);
  await igor.fill(".insp-adicionais .insp-irr textarea", "Trinca no canto inferior (teste)");
  await igor.click(".insp-adicionais .insp-irr .insp-p3");
  ok("tudo respondido e no banco", await ate(async () => /Tudo no banco/.test(await sinal(igor)) && /2 irregularidades/.test(await sinal(igor)), 20000), await sinal(igor));

  await igor.click("button:has-text('Conferir e concluir')");
  await igor.waitForTimeout(1000);
  ok("a conferência mostra a frota no alto (o .cabec do site escondia o título na tela larga)",
    await igor.$eval(".insp-conferir .insp-topo-frota", (n) => n.offsetHeight > 0 && n.textContent === "F-TESTE-1").catch(() => false));
  ok("nada falta, e dá para concluir", !(await igor.$(".insp-faltas")) && await igor.$eval("button:has-text('Concluir a inspeção')", (b) => !b.disabled));
  await igor.click("button:has-text('Concluir a inspeção')");
  await igor.waitForTimeout(300);
  await igor.click(".caixa footer button.primario");
  ok("concluída, abre a ficha", await ate(async () => /[?&]i=/.test(await igor.evaluate(() => location.hash))));
  ok("o relatório sai sozinho: versão 1 pronta", await ate(async () => /Versão 1\s*pronto/.test(await texto(igor, ".insp-rel")), 30000), await texto(igor, ".insp-rel"));
  const numero = ((await texto(igor, ".insp-ficha-topo")).match(/INS-\d{4}-\d{4}/) || [""])[0];
  ok("a inspeção concluída tem o número do banco", !!numero);

  await ir(igor, "#/inspecoes?a=historico");
  const linha = `.insp-linha:has-text('${numero}')`;
  ok("o Histórico lista a inspeção, com os componentes e as irregularidades em contas separadas",
    /42 de 42 avaliados/.test(await texto(igor, linha)) && /1 P1/.test(await texto(igor, linha)) && /1 P3/.test(await texto(igor, linha)), await texto(igor, linha));
  const rel = await igor.$eval(`${linha} .insp-l-rel`, (n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; });
  ok("no tablet deitado, com o menu aberto, a coluna do relatório cabe na tela (Ver e Baixar à vista)", rel);

  // ── quem só olha ──
  console.log("a inspetora que só olha");
  const iara = await pagina("Iara");
  await ir(iara, "#/inspecoes?a=historico");
  await iara.click(`${linha} .insp-l-frota`);
  await iara.waitForTimeout(1200);
  ok("a inspeção do Igor abre na ficha, para ler, sem os botões de resposta",
    /[?&]i=/.test(await iara.evaluate(() => location.hash)) && !(await iara.$(".insp-r-ok")) && /F-TESTE-1/.test(await texto(iara, ".insp-ficha-topo")));

  // ── o PCM ──
  console.log("a fila do PCM");
  const lucas = await pagina("Lucas");
  await ir(lucas, "#/inspecoes?a=tratamento");
  // só as desta inspeção (o banco pode ter as de outra passada)
  const daInsp = `.insp-fila-item:has-text('${numero}')`, filaP1 = `${daInsp}.p1`, filaP3 = `${daInsp}.p3`;
  ok("as duas irregularidades estão na fila, a P1 primeiro", (await lucas.$$(daInsp)).length === 2 &&
    (await lucas.$eval(daInsp, (n) => n.classList.contains("p1"))));
  await lucas.click(filaP1);
  await lucas.waitForTimeout(800);
  ok("o histórico mostra a entrada na fila com a situação escrita (não o código)",
    /Entrou na fila \(Aguardando análise\)/.test(await texto(lucas, ".insp-hist")), await texto(lucas, ".insp-hist"));
  await lucas.selectOption(".caixa select", "em_tratativa");
  const campos = await lucas.$$(".caixa input[type=text]");
  await campos[0].fill("Lucas");
  await campos[3].fill("123456");
  await lucas.click(".caixa footer button.primario");
  ok("salvar o tratamento avisa e a fila mostra a situação nova", await avisoNaTela(lucas, "Tratamento salvo.") &&
    await ate(async () => /Em tratativa/.test(await texto(lucas, filaP1)) && /OS 123456/.test(await texto(lucas, filaP1))));

  console.log("dois salvando a mesma irregularidade");
  const mateus = await pagina("Mateus");
  await ir(mateus, "#/inspecoes?a=tratamento");
  await lucas.click(filaP3);
  await mateus.click(filaP3);
  await lucas.waitForTimeout(800); await mateus.waitForTimeout(800);
  await lucas.selectOption(".caixa select", "aguardando_fornecedor");
  await lucas.click(".caixa footer button.primario");
  await lucas.waitForTimeout(1000);
  await mateus.selectOption(".caixa select", "em_observacao");
  await mateus.click(".caixa footer button.primario");
  ok("o segundo a salvar não passa por cima: o aviso, e a caixa abre de novo com o que está no banco",
    await avisoNaTela(mateus, "Outra pessoa mexeu nesta irregularidade") &&
    await ate(async () => (await mateus.$eval(".caixa select", (s) => s.value)) === "aguardando_fornecedor"));
  await mateus.click(".caixa footer button:not(.primario)");
  await mateus.waitForTimeout(300);

  console.log("a versão 2 do PDF");
  await ir(mateus, "#/inspecoes?a=historico");
  await mateus.click(`${linha} .insp-l-frota`);
  ok("o tratamento mudou: a ficha oferece a versão 2 ao PCM", await ate(async () => !!(await mateus.$("button:has-text('Gerar a versão 2')"))));
  await mateus.click("button:has-text('Gerar a versão 2')");
  ok("a versão 2 fica pronta e a 1 continua guardada",
    await ate(async () => { const t = await texto(mateus, ".insp-rel"); return /Versão 2\s*pronto/.test(t) && /Versão 1\s*pronto/.test(t); }, 30000), await texto(mateus, ".insp-rel"));
  const [baixado] = await Promise.all([mateus.waitForEvent("download", { timeout: 15000 }), mateus.click(".insp-versao:first-child button:has-text('Baixar')")]);
  const caminho = await baixado.path();
  const { readFile } = await import("node:fs/promises");
  const pdf = await readFile(caminho);
  ok("o PDF baixado é um PDF, com o número e a versão no nome, e leve (o logo comprimido)",
    pdf.subarray(0, 5).toString() === "%PDF-" && baixado.suggestedFilename() === `${numero}-frota-F-TESTE-1-v2.pdf` && pdf.length < 300 * 1024,
    `${baixado.suggestedFilename()} · ${pdf.length} bytes`);

  console.log("o checklist (quem tem a marca)");
  await ir(mateus, "#/inspecoes?a=checklist");
  const grupoVazio = ".insp-adm-grupo:has-text('Mangueiras e conexões')";
  ok("o grupo sem componente avisa que não aparece na inspeção", /não aparece na inspeção/.test(await texto(mateus, `${grupoVazio} .insp-adm-cab`)));
  await mateus.click(`${grupoVazio} .insp-adm-abrir`);
  // um nome por passada: o desativado fica no banco (nada se apaga), e o nome não pode repetir
  const nomeNovo = `Mangueira de teste ${Date.now() % 100000}`;
  await mateus.click(`${grupoVazio} button:has-text('+ Componente')`);
  await mateus.fill(".caixa input[type=text]", nomeNovo);
  await mateus.click(".caixa footer button.primario");
  ok("com um componente, o aviso sai", await ate(async () => /1 componente ativo/.test(await texto(mateus, `${grupoVazio} .insp-adm-cab`)) &&
    !/não aparece/.test(await texto(mateus, `${grupoVazio} .insp-adm-cab`))));
  await mateus.click(`${grupoVazio} button:has-text('+ Componente')`);
  await mateus.fill(".caixa input[type=text]", `  ${nomeNovo.toUpperCase()} `);
  await mateus.click(".caixa footer button.primario");
  ok("o mesmo nome de outro jeito é recusado (sem cadastro duplicado)", await avisoNaTela(mateus, "Já existe um com esse nome aqui"));
  // desativa de novo: o checklist volta a ter os mesmos componentes (outra passada conta 42 de novo)
  await mateus.click(`.insp-adm-comp:has-text('${nomeNovo}') button:has-text('Desativar')`);
  ok("desativado, o grupo volta a avisar que não aparece na inspeção", await ate(async () => /0 componentes ativos/.test(await texto(mateus, `${grupoVazio} .insp-adm-cab`)) &&
    /não aparece na inspeção/.test(await texto(mateus, `${grupoVazio} .insp-adm-cab`))));

  console.log("no celular");
  const cel = await pagina("Mateus", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const aba of ["historico", "tratamento", "indicadores"]) {
    await ir(cel, "#/inspecoes?a=" + aba);
    ok(`${aba}: nada sai para o lado no celular`, await cel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
} catch (e) {
  ok("o roteiro terminou", false, e.message);
}

ok("nenhum erro de JavaScript nas páginas", !errosDaPagina.length, errosDaPagina.join(" | "));
await nav.close();
site.fechar?.();
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
