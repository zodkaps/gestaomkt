// Serve uma cópia do site apontada para um Supabase de mentira.
//
// Existe porque o `js/config.js` do repositório aponta para o projeto de
// verdade — e, estando completo, ele MANDA: o site ignora qualquer endereço
// colado à mão. É o comportamento certo em produção e inútil em teste, então
// aqui se monta uma cópia com o config trocado, sem tocar no repositório.

import { cpSync, writeFileSync, rmSync, mkdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".pdf": "application/pdf", ".woff2": "font/woff2",
  ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".sql": "text/plain" };

export function servirCopia({ nuvem, porta = 8125, pasta = "/tmp/mkt-copia-teste" }) {
  rmSync(pasta, { recursive: true, force: true });
  mkdirSync(pasta, { recursive: true });
  for (const d of ["index.html", "os.html", "manifest.json", "logo.svg", "img", "css", "js", "vendor", "sql"]) {
    cpSync(join(RAIZ, d), join(pasta, d), { recursive: true });
  }
  // Troca SÓ o endereço, no config de verdade. Escrever um config inteiro aqui
  // significaria manter uma segunda cópia do `emailDe()` — e foi exatamente uma
  // divergência dessas que deixou passar o e-mail virando
  // "fulano.gmail.com@makro.local". O que o teste dirige tem de ser o código
  // que vai para o ar.
  const real = readFileSync(join(RAIZ, "js/config.js"), "utf8");
  const trocado = real.replace(/export const NUVEM = \{[\s\S]*?\n\};/,
    `export const NUVEM = { url: ${JSON.stringify(nuvem)},\n  chave: "chave-de-teste-com-mais-de-trinta-caracteres" };`);
  if (trocado === real) throw new Error("não achei o bloco NUVEM em js/config.js");
  // O banco de mentira já tem a regra nova: aceita o fechamento da semana.
  const comFechamento = trocado.replace("BANCO_ACEITA_FECHAMENTO = false", "BANCO_ACEITA_FECHAMENTO = true")
    // e as tratativas de OS do painel (sql/08_tratativas.sql)
    .replace("BANCO_ACEITA_TRATATIVAS = false", "BANCO_ACEITA_TRATATIVAS = true");
  writeFileSync(join(pasta, "js/config.js"), comFechamento);
  // A política de conteúdo (CSP) das páginas só deixa falar com *.supabase.co;
  // na cópia, ela passa a aceitar também o banco de mentira — e só ele.
  for (const html of ["index.html", "os.html"]) {
    const t = readFileSync(join(pasta, html), "utf8");
    const comFalso = t.replace("connect-src 'self' https://*.supabase.co", `connect-src 'self' https://*.supabase.co ${new URL(nuvem).origin}`);
    if (comFalso === t) throw new Error(`não achei a CSP em ${html}`);
    writeFileSync(join(pasta, html), comFalso);
  }
  // Sem service worker na cópia: ele guardaria os arquivos entre uma execução
  // e outra e o teste passaria a medir o cache, não o código de agora.
  writeFileSync(join(pasta, "sw.js"), "// vazio de propósito nos testes\n");

  const srv = createServer((req, res) => {
    let p = join(pasta, decodeURIComponent(req.url.split("?")[0]));
    if (!existsSync(p) || statSync(p).isDirectory()) p = join(pasta, "index.html");
    res.writeHead(200, { "content-type": TIPOS[extname(p)] || "application/octet-stream" });
    res.end(readFileSync(p));
  }).listen(porta);

  return {
    endereco: `http://127.0.0.1:${porta}/`,
    fechar() { srv.close(); rmSync(pasta, { recursive: true, force: true }); },
  };
}

/** A equipe dos testes. E-mails com cara de verdade, porque o Supabase de
 *  verdade recusa domínio de teste (`.local`, `.test`…) — e o de mentira agora
 *  recusa igual. Nunca saem desta máquina. */
export const EQUIPE_TESTE = [
  // (15/12/2026) o Mateus também cuida do checklist das inspeções (inspecoes_admin, sql/09_inspecoes.sql)
  { email: "mateus@makroteste.com.br", nome: "Mateus", papel: "pcm", os_makro: true, os_makro_atualiza: true, inspecoes_admin: true },
  { email: "lucas@makroteste.com.br", nome: "Lucas", papel: "pcm" },
  { email: "pedro@makroteste.com.br", nome: "Pedro", papel: "operacao" },
  { email: "joao.victor@makroteste.com.br", nome: "João Victor", papel: "operacao" },
  // vê o painel de OS, mas não atualiza (sql/06_painel_os_so_ver.sql)
  { email: "mayra@makroteste.com.br", nome: "Mayra", papel: "pcm", os_makro: true },
  // (19/11/2026) só consulta o painel de OS: não lança nada nem lê a fita (sql/07_consulta.sql)
  { email: "visitante@makroteste.com.br", nome: "Visitante", papel: "consulta", os_makro: true },
  // (15/12/2026) os inspetores: preenchem e concluem as inspeções; não leem a fita nem a equipe (sql/09_inspecoes.sql)
  { email: "igor@makroteste.com.br", nome: "Igor", papel: "inspetor" },
  { email: "iara@makroteste.com.br", nome: "Iara", papel: "inspetor" },
  // (16/12/2026) o inspetor que também cuida do checklist (inspetor + inspecoes_admin): o acesso pensado para o
  // David — cadastra e organiza os componentes, mas não trata irregularidade, não vê o painel de OS nem a equipe
  { email: "dario@makroteste.com.br", nome: "Dario", papel: "inspetor", inspecoes_admin: true },
];
export const emailDoTeste = nome => (EQUIPE_TESTE.find(p => p.nome === nome) || {}).email;

/** Trabalhar neste aparelho, sem senha — o caminho de quando a nuvem cai. */
export async function entrarLocalComo(p, nome) {
  await p.click('button:has-text("Trabalhar neste aparelho")');
  await p.waitForSelector(".escolha-pessoa", { timeout: 5000 });
  await p.click(`.escolha-pessoa:has-text("${nome}")`);
  await p.waitForTimeout(900);
}

/** Entra no site como alguém da equipe de teste, criando o acesso se ainda não
 *  existir. O papel vem do servidor (a tabela `pessoas` dele), como no real. */
export async function entrarComo(p, nome, senha = "makro2026") {
  const email = emailDoTeste(nome);
  await p.evaluate(async ([e, s, n]) => {
    try { await mkt.nuvem.criarAcesso(e, s, n); } catch (x) { /* já existe */ }
    await mkt.nuvem.sair();
  }, [email, senha, nome]);
  // Sair repinta a porta logo depois, e ela vem com o e-mail de quem tem
  // lançamento parado: digitar antes disso perdia o e-mail digitado, e o teste
  // entrava com a pessoa errada. Espera a porta assentar e confere o que ficou.
  await p.waitForTimeout(400);
  for (let i = 0; i < 3; i++) {
    await p.fill('input[placeholder="Seu e-mail"]', email);
    await p.fill('input[placeholder="Senha"]', senha);
    await p.waitForTimeout(200);
    if ((await p.inputValue('input[placeholder="Seu e-mail"]')) === email) break;
  }
  await p.click('button[type=submit]');
  await p.waitForTimeout(2200);
}
