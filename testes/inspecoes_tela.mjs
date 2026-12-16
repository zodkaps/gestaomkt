// As inspeções no navegador (15/12/2026; refeito em 16/12/2026 para a inspeção livre e a programação do mês):
//   - o PCM programa as inspeções do mês (a fita, como a aba Preventivas lança): duas da mesma frota, uma atrasada,
//     uma reprogramada;
//   - o inspetor começa pela programação, registra livre (OK e irregularidades, com fotos), edita e apaga antes de
//     concluir, retoma o rascunho vindo do banco, confere e conclui; o PDF sai sozinho e a programação fica concluída;
//   - a inspeção com o checklist de referência, sem programação (extraordinária), concluída sem o checklist inteiro;
//   - a inspetora que só olha, a fila do PCM (as fotos, salvar e o conflito de dois salvando), a versão 2 do PDF com
//     o acompanhamento, os indicadores sem contar duas vezes;
//   - o inspetor que cuida do checklist (inspetor + marca: o acesso pensado para o David), barrado do resto;
//   - nada sai para o lado nos seis tamanhos de tela (1440, 1280, 1024, 768, 390 e 360; os três últimos com toque).
//
//     bash testes/banco_local.sh --novo                               # o Postgres local, limpo
//     PG_LOCAL=<socket> node testes/supabase_falso.mjs &              # o servidor de mentira, com o 09 e o 10
//     node testes/inspecoes_tela.mjs
//
// Precisa do banco limpo (as contas dos indicadores são exatas). Dados inventados (as frotas F-TESTE-*, as fotos
// feitas no próprio navegador). Nada sai da máquina.
import pw from "/opt/node-tools/node_modules/playwright/index.js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
// Mossoró: o dia do navegador é o mesmo do banco (o banco conta o dia em UTC−3)
const FUSO = "America/Fortaleza";
async function pagina(nome, opcoes = {}) {
  const ctx = await nav.newContext({ viewport: { width: 1180, height: 820 }, acceptDownloads: true, timezoneId: FUSO, ...opcoes });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosDaPagina.push(`${nome}: ${e.message}`));
  await p.goto(site.endereco, { waitUntil: "networkidle" });
  await p.waitForTimeout(300);
  await entrarComo(p, nome);
  await p.waitForTimeout(600);
  return p;
}
const ir = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(1000); };
const hash = (p) => p.evaluate(() => location.hash);
const texto = (p, s) => p.$eval(s, (n) => n.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
const textos = (p, s) => p.$$eval(s, (ns) => ns.map((n) => n.textContent.replace(/\s+/g, " ").trim())).catch(() => []);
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
const noBanco = (p, ms = 20000) => ate(async () => /Tudo no banco/.test(await sinal(p)), ms);
const naTela = (p, trecho, ms = 5000) => ate(async () => (await p.evaluate(() => document.body.innerText)).includes(trecho), ms);
/** o que falta de `esperados` no texto (para a mensagem dizer o quê) */
const faltando = (txt, esperados) => esperados.filter((e) => !txt.includes(e));
const semRolagemLateral = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const abas = (p) => textos(p, ".insp-abas [role=tab] .so-largo, .insp-abas [role=tab]:not(:has(.so-largo))");
const confirmarCaixa = async (p) => { await p.waitForSelector(".caixa footer button.primario", { timeout: 5000 }); await p.click(".caixa footer button.primario"); };
/** o texto de um PDF baixado (pdftotext, do poppler) */
async function textoDoPDF(p, gatilho) {
  const [baixado] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), gatilho()]);
  const caminho = await baixado.path();
  const bytes = readFileSync(caminho);
  // sem o -layout: a célula da tabela que quebra em duas linhas sai inteira (com o -layout, intercalada com as outras)
  const txt = execFileSync("pdftotext", [caminho, "-"], { encoding: "utf8" });
  const paginas = Number((execFileSync("pdfinfo", [caminho], { encoding: "utf8" }).match(/Pages:\s+(\d+)/) || [])[1] || 0);
  return { nome: baixado.suggestedFilename(), bytes, txt: txt.replace(/\s+/g, " "), paginas };
}
// uma foto JPEG feita no navegador (nada de foto de verdade no teste)
const fotoJPG = (p, cor = "#4a6") => p.evaluate(async (c0) => {
  const c = document.createElement("canvas"); c.width = 1200; c.height = 900;
  const x = c.getContext("2d"); x.fillStyle = c0; x.fillRect(0, 0, 1200, 900); x.fillStyle = "#fff"; x.font = "120px sans-serif"; x.fillText("TESTE", 300, 500);
  const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.8));
  const a = new Uint8Array(await b.arrayBuffer()); let s = ""; for (const v of a) s += String.fromCharCode(v); return btoa(s);
}, cor).then((b64) => Buffer.from(b64, "base64"));

/** Um registro livre pelo botão Novo registro (ou pelo "Outro componente" do sistema, com `doSistema`). */
async function novoRegistro(p, { sistema, componente, condicao, descricao = "", observacao = "", prioridade = 0, doSistema = "" }) {
  if (doSistema) await p.click(`.insp-grupo:has(.insp-grupo-nome:text-is('${doSistema}')) .insp-outro`);
  else await p.click(".insp-barra .insp-novo");
  await p.waitForSelector(".insp-reg.aberto", { timeout: 5000 });
  const k = await p.$eval(".insp-reg.aberto", (n) => n.id.replace(/^reg-/, ""));
  if (!doSistema) await p.fill(`[id="reg-${k}-sis"]`, sistema);
  await p.fill(`[id="reg-${k}-comp"]`, componente);
  await p.click(`[id="reg-${k}-r-${condicao}"]`);
  await p.waitForTimeout(200);
  if (descricao) await p.fill(`[id="reg-${k}-desc"]`, descricao);
  if (observacao) await p.fill(`[id="reg-${k}-obs"]`, observacao);
  if (prioridade) await p.click(`[id="reg-${k}-p-${prioridade}"]`);
  await p.waitForTimeout(200);
  return k;
}
const fecharRegistro = async (p, k) => { await p.click(`[id="reg-${k}-fechar"]`); await p.waitForTimeout(300); };

try {
  // ── o PCM programa as inspeções do mês ──
  console.log("o PCM programa as inspeções do mês");
  const mateus = await pagina("Mateus");
  const plano = await mateus.evaluate(async () => {
    const { ev, M } = globalThis.mkt;
    const { mesDaData } = await import("/js/decisoes.js");
    const hoje = M.hoje(), [a, m, d] = hoje.split("-").map(Number);
    const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    const ontem = d > 1 ? hoje.slice(0, 8) + String(d - 1).padStart(2, "0") : "";
    const mes = mesDaData(hoje);
    const criar = async (frota, vence) => {
      const e = ev.novaPreventiva({ ...M.moldePreventiva(), id: undefined, frota, mes, inspecao: true, vence });
      await ev.aplicar(e);
      return e.alvo;
    };
    const A = await criar("F-TESTE-1", hoje);              // a do Igor, começada pela programação
    const Bx = await criar("F-TESTE-1", fim);              // a segunda da mesma frota no mês: fica pendente
    const C = await criar("F-TESTE-2", ontem || fim);      // a atrasada (no dia 1º não tem como: fica pendente)
    const D = await criar("F-TESTE-3", fim);               // a reprogramada: a parada marcada e mudada de dia
    const d1 = hoje !== fim ? hoje : ontem;
    await ev.aplicar(ev.marcarParada(ev.porId(D, "preventiva"), d1, "Pátio de teste"));
    await ev.aplicar(ev.marcarParada(ev.porId(D, "preventiva"), fim, "Pátio de teste", "Reprogramada no teste"));
    return { hoje, fim, ontem, mes, A, B: Bx, C, D, d1 };
  });
  const B = await mateus.evaluate(() => import("/js/inspecoes/banco.js").then(() => true));
  ok("as quatro programações chegam ao banco (a função programacao_inspecoes lê da fita)", B && await ate(async () =>
    (await mateus.evaluate(async () => (await (await import("/js/inspecoes/banco.js")).planoDasInspecoes()).length)) >= 4, 20000));
  const brD = (iso) => iso.split("-").reverse().join("/");

  // ── o inspetor ──
  console.log("o inspetor: o Início e a programação do mês");
  const igor = await pagina("Igor");
  ok("o inspetor entra nas Inspeções, e o menu dele só tem as Inspeções",
    /^#\/inspecoes/.test(await hash(igor)) &&
    JSON.stringify(await igor.$$eval("#menu nav a", (as) => as.map((a) => a.textContent.trim()))) === JSON.stringify(["Inspeções"]));
  ok("as abas do inspetor: Início e Histórico (sem o tratamento, os indicadores e o checklist)",
    JSON.stringify(await abas(igor)) === JSON.stringify(["Início", "Histórico"]), JSON.stringify(await abas(igor)));
  await ate(async () => (await igor.$$(".insp-prog-lista .insp-pl:not(.insp-pl-cab)")).length >= 4, 10000);
  const linhas = await textos(igor, ".insp-prog-lista .insp-pl:not(.insp-pl-cab)");
  ok("a programação do mês lista as quatro, cada uma com a situação dela", linhas.length === 4, JSON.stringify(linhas));
  const kpis = await textos(igor, ".insp-prog-kpis .kpi");
  ok("os números do mês contam cada programação uma vez", kpis.includes("Programadas4") && kpis.includes("Reprogramadas1") &&
    (plano.ontem ? kpis.includes("Atrasadas1") && kpis.includes("Pendentes2") : kpis.includes("Pendentes3")), JSON.stringify(kpis));
  const linhaD = linhas.find((t) => t.includes("F-TESTE-3")) || "";
  ok("a reprogramada mostra a data nova e a de antes", /Reprogramada/.test(linhaD) && linhaD.includes(brD(plano.fim)) &&
    linhaD.includes(`era ${brD(plano.d1).slice(0, 5)}`), linhaD);
  if (plano.ontem) ok("a do dia que passou está atrasada", /Atrasada/.test(linhas.find((t) => t.includes("F-TESTE-2")) || ""));

  console.log("o inspetor começa pela programação e registra livre");
  const linhaA = `.insp-prog-lista .insp-pl:has-text('F-TESTE-1'):has-text('${brD(plano.hoje)}')`;
  await igor.click(`${linhaA} button:has-text('Começar')`);
  await igor.waitForSelector("#insp-prog", { timeout: 8000 });
  await igor.waitForTimeout(400);
  ok("a Nova inspeção já vem com a frota e a programação escolhidas",
    (await igor.inputValue("#insp-frota")) === "F-TESTE-1" && (await igor.inputValue("#insp-prog")) === plano.A &&
    /Começando a inspeção programada/.test(await texto(igor, ".insp-nova-pag .insp-alerta")));
  ok("a outra programação da mesma frota está na lista, à parte da escolhida",
    (await igor.$$eval("#insp-prog option", (os) => os.map((o) => o.value))).includes(plano.B));
  await igor.fill("#insp-local", "Pátio de teste");
  await igor.click(".insp-forma:has-text('Livre')");
  await igor.click(".insp-nova button.primario");
  ok("começar abre o rascunho", await ate(async () => /[?&]r=/.test(await hash(igor))));
  const rid = (await hash(igor)).match(/[?&]r=([^&]+)/)[1];
  await igor.waitForTimeout(600);
  ok("o rascunho mostra a programação ligada", /Dez|Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov/.test(await texto(igor, ".insp-topo")) &&
    !/Não programada/.test(await texto(igor, ".insp-topo")), await texto(igor, ".insp-topo"));

  const k1 = await novoRegistro(igor, { sistema: "Suspensão", componente: "Amortecedor dianteiro", condicao: "irregular",
    descricao: "Buchas com desgaste", observacao: "Necessária substituição", prioridade: 1 });
  const jpg = await fotoJPG(igor);
  const arquivos = await igor.$$(`[id="reg-${k1}"] input[type=file]`);
  await arquivos[arquivos.length - 1].setInputFiles([{ name: "a.jpg", mimeType: "image/jpeg", buffer: jpg },
    { name: "b.jpg", mimeType: "image/jpeg", buffer: await fotoJPG(igor, "#36a") }]);
  ok("duas fotos de uma vez, com a miniatura no registro", await ate(async () => (await igor.$$(`[id="reg-${k1}"] .insp-mini img`)).length === 2, 10000));
  const k2 = await novoRegistro(igor, { sistema: "Elétrica", componente: "Bateria", condicao: "ok", descricao: "Saúde de 113%, CCA 950" });
  // o teclado: digitar enquanto o rascunho sobe não perde o foco nem o que foi digitado
  await igor.click(`[id="reg-${k2}-desc"]`);
  await igor.keyboard.press("End");
  await igor.keyboard.type(" (conferida)", { delay: 60 });
  await noBanco(igor);
  ok("digitar enquanto sobe para o banco não tira o foco do campo nem perde o texto",
    (await igor.evaluate(() => document.activeElement && document.activeElement.id)) === `reg-${k2}-desc` &&
    (await igor.inputValue(`[id="reg-${k2}-desc"]`)) === "Saúde de 113%, CCA 950 (conferida)");
  const k3 = await novoRegistro(igor, { sistema: "Estrutura da cabine", componente: "Saia lateral", condicao: "irregular",
    descricao: "Fixação comprometida", prioridade: 2 });
  await fecharRegistro(igor, k3);
  // o atalho do sistema: o "Outro componente" já vem com o sistema; e o apagar antes de concluir
  const k4 = await novoRegistro(igor, { doSistema: "Suspensão", componente: "Feixe de molas", condicao: "ok" });
  ok("o Outro componente do sistema já vem com o sistema", (await igor.inputValue(`[id="reg-${k4}-sis"]`)) === "Suspensão");
  await fecharRegistro(igor, k4);
  ok("quatro registros, em três sistemas", (await igor.$$(".insp-registros .insp-reg")).length === 4 &&
    (await igor.$$(".insp-registros .insp-grupo")).length === 3);
  await igor.click(`[id="reg-${k4}-resumo"]`);
  await igor.waitForTimeout(300);
  await igor.click(`[id="reg-${k4}"] .insp-perigo-texto`);
  await confirmarCaixa(igor);
  await igor.waitForTimeout(400);
  ok("apagar um registro antes de concluir", (await igor.$$(".insp-registros .insp-reg")).length === 3 && !(await igor.$(`[id="reg-${k4}"]`)));
  ok("os registros, as fotos e as irregularidades sobem para o banco", await noBanco(igor) &&
    /3 registros/.test(await texto(igor, ".insp-topo-contas")) && /2 fotos/.test(await texto(igor, ".insp-topo-contas")),
  `${await sinal(igor)} · ${await texto(igor, ".insp-topo-contas")}`);

  console.log("o rascunho retomado (a cópia do aparelho esquecida: volta do banco)");
  await igor.evaluate(async (id) => { await (await import("/js/inspecoes/banco.js")).esquecer(id); }, rid);
  await igor.reload({ waitUntil: "networkidle" });
  await igor.waitForTimeout(1500);
  ok("o rascunho volta do banco com os três registros", await ate(async () => (await igor.$$(".insp-registros .insp-reg")).length === 3, 10000),
    String((await igor.$$(".insp-registros .insp-reg")).length));
  ok("a descrição editada e as duas fotos estão lá", /\(conferida\)/.test(await texto(igor, `[id="reg-${k2}"]`)) &&
    (await texto(igor, `[id="reg-${k1}"] .insp-reg-nfotos`)) === "2");
  await igor.click(`[id="reg-${k1}-resumo"]`);
  ok("as fotos do banco abrem no registro", await ate(async () => (await igor.$$eval(`[id="reg-${k1}"] .insp-mini img`,
    (is) => is.filter((i) => i.complete && i.naturalWidth > 0).length)) === 2, 10000));
  await fecharRegistro(igor, k1);

  await ir(igor, "#/inspecoes?a=inicio");
  await ate(async () => (await igor.$$(".insp-prog-lista .insp-pl:not(.insp-pl-cab)")).length >= 4, 10000);
  ok("no Início, a programação fica Em andamento, com o Continuar, e o rascunho aparece nos seus",
    /Em andamento/.test(await texto(igor, linhaA)) && !!(await igor.$(`${linhaA} button:has-text('Continuar')`)) &&
    /1 rascunho seu/.test(await texto(igor, ".insp-bloco")), await texto(igor, linhaA));

  console.log("conferir e concluir");
  await igor.click(`${linhaA} button:has-text('Continuar')`);
  await igor.waitForSelector(".insp-barra button.primario", { timeout: 8000 });
  await igor.click(".insp-barra button.primario");
  await igor.waitForSelector(".insp-conferir", { timeout: 8000 });
  await igor.waitForTimeout(500);
  ok("a conferência mostra a frota no alto e nada falta", (await texto(igor, ".insp-conferir .insp-topo-frota")) === "F-TESTE-1" &&
    !(await igor.$(".insp-faltas")) && /Pronto para concluir/.test(await texto(igor, ".insp-ok")));
  await igor.fill(".insp-conferir textarea", "Considerações do inspetor (teste).");
  await noBanco(igor).catch(() => {});
  await igor.click("button:has-text('Concluir a inspeção')");
  await confirmarCaixa(igor);
  ok("concluída, abre a ficha", await ate(async () => /[?&]i=/.test(await hash(igor)), 20000));
  ok("o relatório sai sozinho: versão 1 pronta", await ate(async () => /Versão 1\s*pronto/.test(await texto(igor, ".insp-rel")), 40000), await texto(igor, ".insp-rel"));
  const numero = ((await texto(igor, ".insp-ficha-topo")).match(/INS-\d{4}-\d{4}/) || [""])[0];
  ok("a inspeção concluída tem o número do banco", !!numero);
  const v1 = await textoDoPDF(igor, () => igor.click(".insp-versao:first-child button:has-text('Baixar')"));
  const f1 = faltando(v1.txt, ["Amortecedor dianteiro", "Buchas com desgaste", "Necessária substituição", "Saúde de 113%, CCA 950 (conferida)",
    "Fixação comprometida", "Programação mensal", `prevista para ${brD(plano.hoje)}`, "Considerações do inspetor (teste)."]);
  ok("o PDF da versão 1 tem os registros, a programação e as considerações, e não tem o acompanhamento (vazio)",
    v1.bytes.subarray(0, 5).toString() === "%PDF-" && !f1.length && !v1.txt.includes("Acompanhamento do PCM") && !v1.txt.includes("Anexo: fotos"),
    `faltam ${JSON.stringify(f1)} · ${v1.txt.slice(0, 300)}`);

  await ir(igor, "#/inspecoes?a=inicio");
  await ate(async () => /Concluída/.test(await texto(igor, linhaA)), 10000);
  const tA = await texto(igor, linhaA);
  ok("a programação fica Concluída, com o dia feito, as irregularidades e o relatório", /Concluída/.test(tA) && tA.includes(numero) &&
    /Irregularidades 2/.test(tA) && /1 P1/.test(tA) && /Ver PDF/.test(tA), tA);
  const linhaB = `.insp-prog-lista .insp-pl:has-text('F-TESTE-1'):has-text('${brD(plano.fim)}')`;
  ok("a outra da mesma frota continua pendente, com o Começar (cada inspeção na sua programação)",
    plano.hoje === plano.fim || (/Pendente/.test(await texto(igor, linhaB)) && !!(await igor.$(`${linhaB} button:has-text('Começar')`))));
  ok("a conta do mês: uma concluída", (await textos(igor, ".insp-prog-kpis .kpi")).includes("Concluídas1"));

  console.log("a inspeção com o checklist de referência, sem programação");
  await igor.click(".insp-comecar button.primario");
  await igor.waitForSelector("#insp-frota", { timeout: 8000 });
  await igor.fill("#insp-frota", "F-TESTE-9");
  await igor.waitForTimeout(400);
  ok("frota sem programação: a inspeção fica como não programada (e a frota fora da lista vai marcada)",
    (await igor.$eval("#insp-prog", (s) => s.disabled && s.value === "")) && /fora da lista/.test(await texto(igor, ".insp-dica-frota")));
  await igor.click(".insp-forma:has-text('Checklist')");
  await igor.fill("#insp-local", "Oficina de teste");
  await igor.click(".insp-nova button.primario");
  ok("o rascunho com o checklist abre", await ate(async () => /[?&]r=/.test(await hash(igor))));
  await igor.waitForTimeout(800);
  for (let i = 0; i < 3; i++) {
    await (await (await igor.$$(".insp-reg.rapido"))[0].$(".insp-r-ok")).click();
    await igor.waitForTimeout(250);
  }
  await (await (await igor.$$(".insp-reg.rapido"))[0].$(".insp-r-irregular")).click();
  await igor.waitForTimeout(400);
  const focoDesc = await igor.evaluate(() => document.activeElement && document.activeElement.id);
  ok("a Irregularidade abre o registro já no campo da descrição", /-desc$/.test(focoDesc || ""), focoDesc);
  await igor.keyboard.type("Vazamento no retentor (teste)");
  const kc = await igor.$eval(".insp-reg.aberto", (n) => n.id.replace(/^reg-/, ""));
  await igor.click(`[id="reg-${kc}-p-2"]`);
  await fecharRegistro(igor, kc);
  await igor.click(".insp-grupo-itens:not([hidden]) .insp-outro");
  await igor.waitForSelector(".insp-reg.aberto", { timeout: 5000 });
  const kf = await igor.$eval(".insp-reg.aberto", (n) => n.id.replace(/^reg-/, ""));
  await igor.fill(`[id="reg-${kf}-comp"]`, "Componente fora do checklist (teste)");
  await igor.click(`[id="reg-${kf}-r-ok"]`);
  await fecharRegistro(igor, kf);
  ok("o checklist conta os avaliados à parte dos registros", await noBanco(igor) &&
    /5 registros/.test(await texto(igor, ".insp-topo-contas")) && /checklist: 4 de \d+ avaliados/.test(await texto(igor, ".insp-topo-contas")),
  await texto(igor, ".insp-topo-contas"));
  await igor.click(".insp-barra button.primario");
  await igor.waitForSelector(".insp-conferir", { timeout: 8000 });
  await igor.waitForTimeout(500);
  ok("conclui sem o checklist inteiro (os não avaliados não impedem)", !(await igor.$(".insp-faltas")) &&
    await igor.$eval("button:has-text('Concluir a inspeção')", (b) => !b.disabled));
  await igor.click("button:has-text('Concluir a inspeção')");
  await confirmarCaixa(igor);
  ok("concluída, e o relatório dela sai", await ate(async () => /[?&]i=/.test(await hash(igor)), 20000) &&
    await ate(async () => /Versão 1\s*pronto/.test(await texto(igor, ".insp-rel")), 40000));
  const numero2 = ((await texto(igor, ".insp-ficha-topo")).match(/INS-\d{4}-\d{4}/) || [""])[0];
  const v1ck = await textoDoPDF(igor, () => igor.click(".insp-versao:first-child button:has-text('Baixar')"));
  const fck = faltando(v1ck.txt, ["Não programada (extraordinária)", "Checklist de referência: sem avaliação", "Componente fora do checklist (teste)",
    "Vazamento no retentor (teste)"]);
  ok("o PDF do checklist diz que é extraordinária e lista o que ficou sem avaliação", !fck.length, `faltam ${JSON.stringify(fck)}`);
  await ir(igor, "#/inspecoes?a=inicio");
  ok("no Início, ela aparece nas não programadas do mês, fora da conta",
    await ate(async () => /F-TESTE-9/.test(await texto(igor, ".insp-prog")) && /Não programadas em/.test(await texto(igor, ".insp-prog")), 8000) &&
    (await textos(igor, ".insp-prog-kpis .kpi")).includes("Programadas4"));

  console.log("o Histórico");
  await ir(igor, "#/inspecoes?a=historico");
  const linha = `.insp-linha:has-text('${numero}')`;
  await ate(async () => !!(await igor.$(linha)), 8000);
  const tl = await texto(igor, linha);
  ok("a linha tem a frota, a programação, os registros e as irregularidades em contas separadas, e o relatório",
    /F-TESTE-1/.test(tl) && /Programação/.test(tl) && /3 registros/.test(tl) && /Irregularidades 2/.test(tl) && /1 P1/.test(tl) &&
    /1 P2/.test(tl) && /v1/.test(tl), tl);
  ok("a do checklist mostra o checklist e que não foi programada",
    /Não programada/.test(await texto(igor, `.insp-linha:has-text('${numero2}')`)) && /checklist 4\/\d+/.test(await texto(igor, `.insp-linha:has-text('${numero2}')`)));
  await igor.fill(".insp-filtros .busca-frota", "f-teste-9");
  await igor.waitForTimeout(500);
  ok("o filtro de frota acha do jeito que vier", (await igor.$$(".insp-lista .insp-linha:not(.insp-linha-cab)")).length === 1);

  // ── quem só olha ──
  console.log("a inspetora que só olha");
  const iara = await pagina("Iara");
  await ir(iara, "#/inspecoes?a=historico");
  await ate(async () => !!(await iara.$(linha)), 8000);
  await iara.click(`${linha} .insp-l-frota`);
  await iara.waitForTimeout(1200);
  ok("a inspeção do Igor abre na ficha, para ler, sem os botões de resposta nem a versão nova",
    /[?&]i=/.test(await hash(iara)) && !(await iara.$(".insp-r-ok")) && /F-TESTE-1/.test(await texto(iara, ".insp-ficha-topo")) &&
    !(await iara.$("button:has-text('Gerar a versão')")));
  await ir(iara, "#/inspecoes?a=tratamento");
  ok("o tratamento não abre para o inspetor (fica na aba de antes)", (await iara.$eval("[role=tab][aria-selected=true]", (b) => b.dataset.aba)) !== "tratamento" &&
    !(await iara.$("#insp-aba-tratamento")));

  // ── o PCM ──
  console.log("a fila do PCM");
  const lucas = await pagina("Lucas");
  await ir(lucas, "#/inspecoes?a=tratamento");
  const daInsp = `.insp-fila-item:has-text('${numero}')`, filaP1 = `${daInsp}.p1`, filaP2 = `${daInsp}.p2`;
  await ate(async () => (await lucas.$$(".insp-fila-item")).length >= 3, 8000);
  ok("a fila tem as três irregularidades das duas inspeções, a P1 primeiro", (await lucas.$$(".insp-fila-item")).length === 3 &&
    (await lucas.$eval(".insp-fila-item", (n) => n.classList.contains("p1"))));
  await lucas.click(filaP1);
  await lucas.waitForSelector(".caixa .insp-tratar", { timeout: 8000 });
  ok("a caixa do tratamento mostra as duas fotos do registro", await ate(async () => (await lucas.$$eval(".caixa .insp-mini img",
    (is) => is.filter((i) => i.complete && i.naturalWidth > 0).length)) === 2, 10000));
  ok("o histórico mostra a entrada na fila com a situação escrita (não o código)",
    /Entrou na fila \(Aguardando análise\)/.test(await texto(lucas, ".insp-hist")), await texto(lucas, ".insp-hist"));
  await lucas.selectOption(".caixa select", "em_tratativa");
  const campos = await lucas.$$(".caixa input[type=text]");
  await campos[0].fill("Lucas");
  await campos[1].fill("Trocar as buchas (teste)");
  await campos[3].fill("123456");
  await lucas.click(".caixa footer button.primario");
  ok("salvar o tratamento avisa e a fila mostra a situação nova", await naTela(lucas, "Tratamento salvo.") &&
    await ate(async () => /Em tratativa/.test(await texto(lucas, filaP1)) && /OS 123456/.test(await texto(lucas, filaP1))));

  console.log("dois salvando a mesma irregularidade");
  await ir(mateus, "#/inspecoes?a=tratamento");
  await ate(async () => !!(await mateus.$(filaP2)), 8000);
  await lucas.click(filaP2);
  await mateus.click(filaP2);
  await lucas.waitForSelector(".caixa select", { timeout: 8000 });
  await mateus.waitForSelector(".caixa select", { timeout: 8000 });
  await lucas.selectOption(".caixa select", "aguardando_fornecedor");
  await lucas.click(".caixa footer button.primario");
  await naTela(lucas, "Tratamento salvo.");
  await mateus.selectOption(".caixa select", "em_observacao");
  await mateus.click(".caixa footer button.primario");
  ok("o segundo a salvar não passa por cima: o aviso, e a caixa abre de novo com o que está no banco",
    await naTela(mateus, "Outra pessoa mexeu nesta irregularidade") &&
    await ate(async () => (await mateus.$eval(".caixa select", (s) => s.value)) === "aguardando_fornecedor"));
  await mateus.click(".caixa footer button:not(.primario)");
  await mateus.waitForTimeout(300);

  console.log("a versão 2 do PDF, com o acompanhamento do PCM");
  await ir(mateus, "#/inspecoes?a=historico");
  await ate(async () => !!(await mateus.$(linha)), 8000);
  await mateus.click(`${linha} .insp-l-frota`);
  ok("o tratamento mudou: a ficha oferece a versão 2 ao PCM", await ate(async () => !!(await mateus.$("button:has-text('Gerar a versão 2')"))));
  await mateus.click("button:has-text('Gerar a versão 2')");
  ok("a versão 2 fica pronta e a 1 continua guardada",
    await ate(async () => { const t = await texto(mateus, ".insp-rel"); return /Versão 2\s*pronto/.test(t) && /Versão 1\s*pronto/.test(t); }, 40000), await texto(mateus, ".insp-rel"));
  const v2 = await textoDoPDF(mateus, () => mateus.click(".insp-versao:first-child button:has-text('Baixar')"));
  const f2 = faltando(v2.txt, ["Acompanhamento do PCM", "Em tratativa", "123456", "Trocar as buchas (teste)", "Aguardando fornecedor"]);
  ok("o PDF da versão 2: o nome com o número e a versão, leve, e o acompanhamento do PCM com o que foi salvo",
    v2.nome === `${numero}-frota-F-TESTE-1-v2.pdf` && v2.bytes.length < 400 * 1024 && !f2.length,
    `${v2.nome} · ${v2.bytes.length} bytes · faltam ${JSON.stringify(f2)}`);
  if (f2.length) console.log(v2.txt);

  console.log("os indicadores");
  await ir(mateus, "#/inspecoes?a=indicadores");
  await ate(async () => (await textos(mateus, ".insp-ind .kpi")).length > 5, 8000);
  const ind = await textos(mateus, ".insp-ind .kpi");
  ok("os indicadores contam cada inspeção e cada irregularidade uma vez", ind.includes("Concluídas2") && ind.includes("Não programadas1feitas fora da programação do mês") &&
    ind.includes("Registros8componentes registrados") && ind.includes("Registradas3") && ind.includes("P11"), JSON.stringify(ind));

  console.log("a aba Preventivas (a troca Inspeções): o mesmo plano, com o registro de cada inspeção");
  await ir(mateus, "#/preventivas?tipo=inspecoes&v=plano");
  const mesInsp = await ate(async () => { const t = await texto(mateus, ".pv-insp-mes"); return t || false; }, 10000);
  ok("a conta do mês é a mesma do Início das Inspeções (as não programadas à parte)",
    /1 concluída/.test(mesInsp || "") && /1 reprogramada/.test(mesInsp || "") && /feita sem programação/.test(mesInsp || "") &&
    (plano.ontem ? /1 atrasada/.test(mesInsp) && /1 pendente/.test(mesInsp) : /2 pendentes/.test(mesInsp)), mesInsp);
  const linA = `.pv-lin[data-id="${plano.A}"]`;
  const tPv = await texto(mateus, `${linA} .pv-insp`);
  ok("a linha da inspeção do plano mostra o registro: a situação, o número, o inspetor, o dia feito e as irregularidades",
    /Concluída/.test(tPv) && tPv.includes(numero) && /Igor/.test(tPv) && /feita \d{2}\/\d{2}/.test(tPv) && /2 irregularidades/.test(tPv) && /1 P1/.test(tPv), tPv);
  ok("a do plano concluída pela inspeção está no passo Realizada (a baixa que a conclusão lançou)",
    (await mateus.$eval(linA, (n) => n.dataset.passo)) === "feita");
  await mateus.click(linA);
  ok("a ficha da programação mostra o registro da inspeção", await ate(async () => (await texto(mateus, ".caixa")).includes(numero), 8000));
  await mateus.click(".caixa .pv-insp button:has-text('Relatório')");
  ok("o Relatório leva à ficha da inspeção, com as versões do PDF", await ate(async () => /[?&]i=/.test(await hash(mateus)) &&
    /Versão 2\s*pronto/.test(await texto(mateus, ".insp-rel")), 15000));

  // ── o inspetor que cuida do checklist (o acesso pensado para o David) ──
  console.log("o inspetor que cuida do checklist");
  const dario = await pagina("Dario");
  ok("o menu dele só tem as Inspeções, e as abas: Início, Histórico e Checklist",
    JSON.stringify(await dario.$$eval("#menu nav a", (as) => as.map((a) => a.textContent.trim()))) === JSON.stringify(["Inspeções"]) &&
    JSON.stringify(await abas(dario)) === JSON.stringify(["Início", "Histórico", "Checklist"]), JSON.stringify(await abas(dario)));
  for (const tela of ["os", "equipe", "preventivas"]) {
    await ir(dario, "#/" + tela);
    ok(`#/${tela} não abre para ele (volta às Inspeções)`, /^#\/inspecoes/.test(await hash(dario)), await hash(dario));
  }
  // o banco, não só a tela (o cadastro de gente e a marca: testes/politicas.sh, contra o Postgres)
  const irrId = await mateus.evaluate(async (n) => (await globalThis.mkt.nuvem.rest(`irregularidades_pcm?numero=eq.${n}&select=id&limit=1`))[0].id, numero);
  const [tratou, leuFita] = await dario.evaluate(async (id) => {
    const { nuvem } = globalThis.mkt;
    const r = [];
    try { const f = await nuvem.rest(`inspecao_irregularidades?id=eq.${id}&select=id`, { metodo: "PATCH", corpo: { situacao: "concluida" }, prefer: "return=representation" });
      r.push(!!(f && f.length)); } catch (e) { r.push(false); }
    try { const ev = await nuvem.rest("eventos?select=id&limit=5"); r.push(!!(ev && ev.length)); } catch (e) { r.push(false); }
    return r;
  }, irrId);
  ok("o banco não deixa ele tratar irregularidade nem ler a fita", !tratou && !leuFita, JSON.stringify({ tratou, leuFita }));

  await ir(dario, "#/inspecoes?a=checklist");
  await ate(async () => (await dario.$$(".insp-adm-grupo")).length > 3, 8000);
  // pelo nome do grupo, exato (o aviso de repetido de outro grupo também escreve "Mangueiras e conexões")
  const grupoVazio = ".insp-adm-grupo:has(.insp-adm-abrir b:text-is('Mangueiras e conexões'))";
  ok("o grupo sem componente avisa que não aparece na inspeção", /não aparece na inspeção/.test(await texto(dario, `${grupoVazio} .insp-adm-cab`)));
  await dario.click(`${grupoVazio} .insp-adm-abrir`);
  // um nome por passada: o desativado fica no banco (nada se apaga), e o nome não pode repetir no grupo
  const nomeNovo = `Mangueira de teste ${Date.now() % 100000}`;
  await dario.click(`${grupoVazio} button:has-text('+ Componente')`);
  await dario.fill(".caixa input[type=text]", nomeNovo);
  await dario.click(".caixa footer button.primario");
  ok("ele cadastra um componente, e o aviso do grupo vazio sai", await ate(async () => /1 componente ativo/.test(await texto(dario, `${grupoVazio} .insp-adm-cab`)) &&
    !/não aparece/.test(await texto(dario, `${grupoVazio} .insp-adm-cab`))));
  await dario.click(`${grupoVazio} button:has-text('+ Componente')`);
  await dario.fill(".caixa input[type=text]", `  ${nomeNovo.toUpperCase()} `);
  await dario.click(".caixa footer button.primario");
  ok("o mesmo nome de outro jeito, no mesmo grupo, é recusado", await naTela(dario, "Já existe um com esse nome aqui"));
  if (await dario.$(".caixa")) await dario.click(".caixa footer button:not(.primario)");
  await dario.waitForTimeout(300);
  await dario.fill(".insp-adm-busca", nomeNovo.slice(0, 14).toLowerCase());
  await dario.waitForTimeout(500);
  ok("a busca acha o componente pelo nome", (await textos(dario, ".insp-adm-comp:not([hidden]) .insp-adm-nome")).some((t) => t.includes(nomeNovo)));
  await dario.fill(".insp-adm-busca", "");
  await dario.waitForTimeout(400);
  // o mesmo nome em outro sistema: o banco aceita, e a tela aponta o repetido para quem cuida decidir
  const nomesGrupos = await textos(dario, ".insp-adm-grupo .insp-adm-abrir b");
  const outro = nomesGrupos.find((n) => n !== "Mangueiras e conexões");
  const grupoOutro = `.insp-adm-grupo:has(.insp-adm-abrir b:text-is('${outro}'))`;
  if ((await dario.$eval(`${grupoOutro} .insp-adm-abrir`, (b) => b.getAttribute("aria-expanded"))) !== "true") await dario.click(`${grupoOutro} .insp-adm-abrir`);
  await dario.click(`${grupoOutro} button:has-text('+ Componente')`);
  await dario.fill(".caixa input[type=text]", nomeNovo);
  await dario.click(".caixa footer button.primario");
  ok("o mesmo nome em outro sistema entra, marcado como repetido nos dois", await ate(async () =>
    (await texto(dario, `${grupoOutro} .insp-adm-comp:has-text('${nomeNovo}')`)).includes("repetido: também em Mangueiras e conexões") &&
    (await texto(dario, `${grupoVazio} .insp-adm-comp:has-text('${nomeNovo}')`)).includes(`repetido: também em ${outro}`)));
  await dario.click(`${grupoOutro} .insp-adm-comp:has-text('${nomeNovo}') button:has-text('Renomear')`);
  await dario.fill(".caixa input[type=text]", `${nomeNovo} B`);
  await dario.click(".caixa footer button.primario");
  ok("renomeado, o aviso de repetido sai", await ate(async () => !!(await dario.$(`${grupoOutro} .insp-adm-comp:has-text('${nomeNovo} B')`)) &&
    !(await texto(dario, `${grupoVazio} .insp-adm-comp:has-text('${nomeNovo}')`)).includes("repetido")));
  await dario.click(`${grupoOutro} .insp-adm-comp:has-text('${nomeNovo} B') button:has-text('Desativar')`);
  await ate(async () => /desativado/.test(await texto(dario, `${grupoOutro} .insp-adm-comp:has-text('${nomeNovo} B')`)));
  // a ordem dos sistemas: sobe e desce (a inspeção que começar depois segue a ordem nova)
  const posicao = async () => (await textos(dario, ".insp-adm-grupo .insp-adm-abrir b")).indexOf("Mangueiras e conexões");
  const p0 = await posicao();
  const [ida, volta] = p0 > 0 ? ["Subir", "Descer"] : ["Descer", "Subir"];
  await dario.click(`${grupoVazio} button[aria-label='${ida} Mangueiras e conexões']`);
  const mudou = await ate(async () => (await posicao()) === p0 + (ida === "Subir" ? -1 : 1));
  await dario.click(`${grupoVazio} button[aria-label='${volta} Mangueiras e conexões']`);
  ok("ele muda a ordem dos sistemas", mudou && await ate(async () => (await posicao()) === p0));
  await dario.click(`${grupoVazio} .insp-adm-comp:has-text('${nomeNovo}') button:has-text('Desativar')`);
  ok("desativado (não apagado), o grupo volta a avisar que não aparece na inspeção", await ate(async () =>
    /0 componentes ativos/.test(await texto(dario, `${grupoVazio} .insp-adm-cab`)) && /não aparece na inspeção/.test(await texto(dario, `${grupoVazio} .insp-adm-cab`)) &&
    /desativado/.test(await texto(dario, `${grupoVazio} .insp-adm-comp:has-text('${nomeNovo}')`))));
  ok("o inspetor sem a marca não tem a aba do checklist", !(await abas(igor)).includes("Checklist"));

  // ── os tamanhos de tela ──
  console.log("os tamanhos de tela");
  await igor.click(".insp-comecar button.primario").catch(async () => { await ir(igor, "#/inspecoes?a=inicio"); await igor.click(".insp-comecar button.primario"); });
  await igor.waitForSelector("#insp-frota", { timeout: 8000 });
  await igor.fill("#insp-frota", "F-TESTE-2");
  await igor.waitForTimeout(400);
  await igor.click(".insp-forma:has-text('Livre')");
  await igor.click(".insp-nova button.primario");
  await ate(async () => /[?&]r=/.test(await hash(igor)));
  const rid3 = (await hash(igor)).match(/[?&]r=([^&]+)/)[1];
  const kt = await novoRegistro(igor, { sistema: "Pneus e rodas", componente: "Pneu dianteiro esquerdo", condicao: "irregular",
    descricao: "Desgaste irregular na banda (teste)", prioridade: 3 });
  await noBanco(igor);
  const iid = (await mateus.evaluate(async (n) => (await globalThis.mkt.nuvem.rest(`inspecoes?numero=eq.${n}&select=id`))[0].id, numero));
  const telasMateus = ["#/inspecoes?a=inicio", "#/inspecoes?a=historico", "#/inspecoes?a=tratamento", "#/inspecoes?a=indicadores",
    "#/inspecoes?a=checklist", `#/inspecoes?i=${iid}`, "#/preventivas?tipo=inspecoes"];
  const telasIgor = [`#/inspecoes?r=${rid3}&reg=${encodeURIComponent(kt)}`, `#/inspecoes?r=${rid3}&v=conferir`, "#/inspecoes?nova=1"];
  const TAMANHOS = [[1440, 900], [1280, 800], [1024, 768], [768, 1024, true], [390, 844, true], [360, 800, true]];
  const comToque = { m: await pagina("Mateus", { hasTouch: true, isMobile: true, viewport: { width: 768, height: 1024 } }),
    i: await pagina("Igor", { hasTouch: true, isMobile: true, viewport: { width: 768, height: 1024 } }) };
  const largos = [];
  for (const [w, h, toque] of TAMANHOS) {
    const [pm, pi] = toque ? [comToque.m, comToque.i] : [mateus, igor];
    await pm.setViewportSize({ width: w, height: h });
    await pi.setViewportSize({ width: w, height: h });
    for (const [p, t] of [...telasMateus.map((t) => [pm, t]), ...telasIgor.map((t) => [pi, t])]) {
      await ir(p, t);
      await p.waitForTimeout(400);
      if (!(await semRolagemLateral(p))) {
        const quem = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((n) => n.getBoundingClientRect().right > innerWidth + 1)
          .slice(-3).map((n) => `${n.tagName.toLowerCase()}.${[...n.classList].join(".")}`).join(" "));
        largos.push(`${w}: ${t} (${quem})`);
      }
    }
  }
  ok("nada sai para o lado em nenhuma tela, nos seis tamanhos", !largos.length, largos.join(" | "));
  // o toque: os botões do registro com 40 px no tablet e no celular
  const pi = comToque.i;
  await pi.setViewportSize({ width: 390, height: 844 });
  await ir(pi, `#/inspecoes?r=${rid3}&reg=${encodeURIComponent(kt)}`);
  await pi.waitForSelector(".insp-reg.aberto", { timeout: 8000 });
  const baixos = await pi.$$eval(".insp-reg.aberto button, .insp-barra button", (bs) => bs.filter((b) => b.offsetParent && b.getBoundingClientRect().height < 40)
    .map((b) => `${b.textContent.trim()} ${Math.round(b.getBoundingClientRect().height)}px`));
  ok("no celular, os botões do registro e da barra têm pelo menos 40 px de altura", !baixos.length, baixos.join(", "));
  // limpa o rascunho do teste dos tamanhos (descartado, não apagado: fica no banco como descartado)
  await ir(igor, `#/inspecoes?r=${rid3}&v=conferir`);
  await igor.click(".insp-conferir button.perigo");
  await confirmarCaixa(igor);
  ok("descartar o rascunho volta ao Início, e ele sai dos rascunhos", await ate(async () => /a=inicio/.test(await hash(igor)) && !(await igor.$(".insp-cartao")), 10000));
} catch (e) {
  ok("o roteiro terminou", false, e.stack || e.message);
}

ok("nenhum erro de JavaScript nas páginas", !errosDaPagina.length, errosDaPagina.join(" | "));
await nav.close();
site.fechar?.();
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
