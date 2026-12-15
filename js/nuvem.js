// O lugar comum: a fita de eventos no Supabase, e quem tem direito de escrever
// nela.
//
// Fala com o PostgREST e com o Auth por `fetch` direto, sem a biblioteca
// oficial — são meia dúzia de chamadas, e a biblioteca pesa mais que o site.
//
// **Como as telas dos quatro se atualizam.** Por consulta repetida, de poucos
// em poucos segundos, e não por WebSocket. O realtime do Supabase fala um
// protocolo de canais com batimento, numeração e reconexão — umas duzentas
// linhas que quebram justamente onde este site vive: celular que dorme, sinal
// que cai, aba em segundo plano. Perguntar "o que entrou depois do número X"
// resolve o mesmo em cinco linhas e volta sozinho de qualquer queda.

import * as dados from "./dados.js";
import { NUVEM, emailDe, dominioDeTeste } from "./config.js";

const TABELA = "eventos";

let url = NUVEM.url || "";
let chave = NUVEM.chave || "";
let sessao = null;          // { access_token, refresh_token, expira_em, email, nome }
let ligadoEm = 0;           // a última vez que o banco respondeu a uma consulta
let ultimoErro = "";        // e por que a última não deu certo, quando não deu

/** `fetch` com tempo limite. Sinal ruim no pátio deixa uma consulta pendurada
 *  para sempre — e a escuta do banco esperava ela terminar para tentar de
 *  novo, ou seja, parava de receber os lançamentos dos outros até alguém
 *  recarregar a página. */
async function buscar(endereco, opcoes = {}, ms = 20000) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    return await fetch(endereco, ctrl ? { ...opcoes, signal: ctrl.signal } : opcoes);
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error(`O banco não respondeu em ${Math.round(ms / 1000)} s.`);
    throw e;
  } finally {
    if (t) clearTimeout(t);
  }
}

const aoMudar = new Set();
export function aoLigar(fn) { aoMudar.add(fn); return () => aoMudar.delete(fn); }
function anunciar() { for (const fn of aoMudar) { try { fn(ligada()); } catch (e) { /* segue */ } } }

// Por que a sessão acabou, quando foi o banco que disse que ela acabou. A
// tela de entrar mostra isto — "entre de novo" sem dizer por quê faz a pessoa
// achar que o site quebrou.
let motivoSaida = "";
export function motivoDaSaida() { return motivoSaida; }

export function ligada() { return !!(url && chave); }
export function endereco() { return url; }
export function autenticado() { return !!(sessao && sessao.access_token); }
export function emailAtual() { return sessao ? sessao.email : ""; }

export async function carregarConfig() {
  const c = await dados.lerMeta("nuvem", null);
  // O config.js manda quando está COMPLETO — é o endereço que vale para os
  // quatro. Faltando qualquer metade (hoje: a URL está lá e a chave não,
  // esperando a conferência de RLS), vale o que foi colado à mão; senão o site
  // ficaria preso num meio-termo que não conecta e não deixa colar.
  const completo = !!(NUVEM.url && NUVEM.chave);
  if (!completo && c && c.url && c.chave) { url = c.url; chave = c.chave; }
  sessao = await dados.lerMeta("sessao", null);
  return ligada();
}

export async function configurar(novaUrl, novaChave) {
  const u = String(novaUrl || "").trim().replace(/\/+$/, "");
  const k = String(novaChave || "").trim();
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(u);
  if (!local && !/^https:\/\/[a-z0-9-]+\.[a-z0-9.-]+$/i.test(u)) {
    throw new Error("O endereço tem de ser o do projeto, assim: https://xxxx.supabase.co");
  }
  // Serve tanto a publishable nova (sb_publishable_…) quanto a anon legada
  // (um JWT, bem mais longo). As duas vão no mesmo cabeçalho.
  if (k.length < 20) {
    throw new Error("Essa chave parece curta demais — espero a publishable " +
      "(sb_publishable_…) ou a anon legada, de Settings → API.");
  }
  const antes = [url, chave];
  url = u; chave = k;
  // Confere contra o Auth, não contra a tabela: a tabela agora exige estar
  // logado, e ninguém está logado na hora de ligar o endereço pela primeira
  // vez. Pedir a configuração de autenticação prova as duas coisas que
  // importam aqui — o endereço responde e a chave é aceita.
  try {
    const r = await buscar(`${url}/auth/v1/settings`, { headers: { apikey: chave } });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  } catch (e) {
    [url, chave] = antes;
    throw new Error("Não consegui falar com esse projeto: " + e.message);
  }
  await dados.gravarMeta("nuvem", { url, chave });
  anunciar();
  return true;
}

export async function desligar() {
  url = NUVEM.url || ""; chave = NUVEM.chave || "";
  await dados.gravarMeta("nuvem", null);
  anunciar();
}

// ── entrar ──────────────────────────────────────────────────────────────────

function cabecalhosAuth() {
  return { apikey: chave, "Content-Type": "application/json" };
}

async function auth(caminho, corpo) {
  const r = await buscar(`${url}/auth/v1/${caminho}`, {
    method: "POST", headers: cabecalhosAuth(), body: JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = j.error_description || j.msg || j.message || j.error || `${r.status}`;
    const e = new Error(traduzir(m));
    // A resposta veio do servidor: diferente de "sem rede", que nem chega aqui.
    e.status = r.status;
    e.codigo = j.error_code || j.code || "";
    throw e;
  }
  return j;
}

// As mensagens do Supabase vêm em inglês e técnicas. Quem está no pátio com a
// senha errada não precisa ler "invalid login credentials".
function traduzir(m) {
  const s = String(m).toLowerCase();
  if (s.includes("invalid login")) return "E-mail ou senha não conferem.";
  // Foi este que barrou a primeira tentativa: o site inventava
  // pedro@makro.local, e o Supabase recusa domínio de teste. Em inglês, cru,
  // ninguém entende que o problema é o ENDEREÇO, não a senha.
  if ((s.includes("email address") && s.includes("invalid")) ||
      s.includes("example and test domains")) {
    return "O Supabase não aceita esse e-mail — domínio de teste ou endereço " +
      "inválido. Use o seu e-mail de verdade.";
  }
  if (s.includes("email not confirmed")) {
    // Duas coisas, e a segunda é a que trava: desligar a opção vale para os
    // PRÓXIMOS cadastros; quem já foi criado continua preso. Dizer só a
    // primeira metade manda a pessoa desligar, tentar de novo e continuar
    // fora, sem ter o que fazer com a informação.
    return "O acesso existe mas está esperando confirmação por e-mail. " +
      "São duas coisas: (1) desligue 'Confirm email' em Authentication → " +
      "Sign In / Providers → Email; e (2) rode sql/03_liberar_acessos.sql, " +
      "porque desligar a opção não solta os acessos que já foram criados.";
  }
  if (s.includes("already registered") || s.includes("already been registered")) {
    return "Já existe acesso com esse e-mail — é só entrar com a senha dele.";
  }
  if (s.includes("password should be")) return "A senha precisa ter pelo menos 6 caracteres.";
  if (s.includes("should be different")) return "A senha nova é igual à atual — escolha outra.";
  if (s.includes("reauthentication")) {
    return "O projeto pede confirmação por e-mail para trocar a senha. Peça ao Mateus " +
      "para trocar no painel do Supabase (Authentication → Users).";
  }
  // Dois interruptores diferentes, e confundi-los foi o que travou a equipe:
  // o PROVEDOR Email precisa estar ligado, e o Confirm email dentro dele,
  // desligado. A mensagem tem de deixar isso explícito.
  if (s.includes("email logins are disabled")) {
    return "O login por e-mail está desligado no projeto. Em Authentication → " +
      "Sign In / Providers, LIGUE o provedor Email — e, dentro dele, deixe " +
      "'Confirm email' DESLIGADO. São dois interruptores diferentes.";
  }
  if (s.includes("email signups are disabled")) {
    return "A criação de acesso por e-mail está desligada. Em Authentication → " +
      "Sign In / Providers → Email, ligue o provedor e deixe 'Confirm email' desligado.";
  }
  if (s.includes("signups not allowed") || s.includes("signup is disabled")) {
    return "O projeto está com criação de acesso desligada (Authentication → Providers → Email → Allow new users).";
  }

  // ── o lado dos dados ──
  // Estes são erros de INSTALAÇÃO, não de uso: aparecem quando falta rodar um
  // dos arquivos SQL. Sem tradução, a pessoa lê "42P01 relation does not
  // exist" e liga para perguntar — com tradução, lê o que fazer.
  if (s.includes("42p01") || s.includes("does not exist")) {
    return "O banco ainda não tem as tabelas deste site. No SQL Editor do " +
      "Supabase, rode sql/01_esquema.sql e depois sql/02_acesso.sql.";
  }
  if (s.includes("42501") || s.includes("permission denied")) {
    return "O banco recusou o acesso à tabela. Falta rodar sql/02_acesso.sql, " +
      "que é quem concede a permissão e cria as políticas.";
  }
  if (s.includes("row-level security")) {
    return "O banco recusou este lançamento: ou não é do seu papel, ou está " +
      "assinado com um nome diferente do seu.";
  }
  if (s.includes("jwt expired") || s.includes("token is expired")) {
    return "Sua sessão venceu. Entre de novo.";
  }
  return m;
}

async function guardar(j, email) {
  const meta = (j.user && j.user.user_metadata) || {};
  sessao = {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expira_em: Date.now() + (Number(j.expires_in) || 3600) * 1000,
    email: (j.user && j.user.email) || email,
    nome: meta.nome || "",
  };
  await dados.gravarMeta("sessao", sessao);
  return sessao;
}

export async function entrar(email, senha) {
  if (!ligada()) throw new Error("A nuvem ainda não está ligada.");
  const e = emailDe(email);
  if (!e) throw new Error("Digite o seu e-mail — o mesmo da sua conta.");
  const j = await auth("token?grant_type=password", { email: e, password: senha });
  motivoSaida = "";
  const s = await guardar(j, e);
  // O próximo acesso neste aparelho já começa com o e-mail preenchido: depois
  // da primeira vez, entrar é só a senha.
  await dados.gravarMeta("ultimo_email", s.email);
  // Entrar muda tanto quanto ligar o endereço: antes disto não havia sessão e
  // portanto não havia o que sincronizar. Quem escuta tem de ser avisado agora,
  // senão quem acabou de entrar fica olhando uma tela vazia até recarregar.
  anunciar();
  return s;
}

/** O que o projeto diz sobre si mesmo. Não exige estar logado. */
export async function opcoes() {
  const r = await buscar(`${url}/auth/v1/settings`, { headers: { apikey: chave } });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

export async function criarAcesso(email, senha, nome = "") {
  if (!ligada()) throw new Error("A nuvem ainda não está ligada.");
  const e = emailDe(email);
  if (!e) throw new Error("Digite um e-mail de verdade — é com ele que a pessoa vai entrar.");
  if (dominioDeTeste(e)) {
    throw new Error("O Supabase não aceita esse domínio (é de teste). Use o e-mail de verdade da pessoa.");
  }

  // Pergunta antes de criar. Com a confirmação ligada — que é como um projeto
  // Supabase vem de fábrica — os acessos nasceriam presos, esperando um e-mail
  // que nunca chega, e descobrir isso só na hora de entrar custa uma consulta
  // SQL para desfazer. Esta checagem custa uma chamada que já é feita.
  try {
    const o = await opcoes();
    if (o && o.mailer_autoconfirm === false) {
      throw new Error("CONFIRMACAO_LIGADA");
    }
  } catch (e) {
    if (e.message === "CONFIRMACAO_LIGADA") {
      throw new Error("Este projeto está com confirmação de e-mail ligada. " +
        "O acesso nasceria preso, esperando um e-mail que o envio embutido do " +
        "Supabase não entrega para todo mundo. Desligue em Authentication → " +
        "Sign In / Providers → Email → 'Confirm email', e volte aqui.");
    }
    // Não deu para perguntar (sem rede, versão que não responde isso): segue e
    // cria. Melhor tentar do que travar por causa da checagem.
  }

  // Só o nome vai junto, para o painel mostrar de quem é a conta. Papel não:
  // quem decide papel é a tabela `pessoas`, que o site não escreve.
  const j = await auth("signup", { email: e, password: senha, data: { nome } });
  return j;
}

/** Troca a senha de quem está logado. É o próprio Supabase que confere a
 *  sessão: só dá para trocar a SUA. */
export async function trocarSenha(nova) {
  if (!autenticado()) throw new Error("Entre com a sua senha atual primeiro.");
  if (!nova || nova.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
  await renovarSePreciso();
  const r = await buscar(`${url}/auth/v1/user`, {
    method: "PUT",
    headers: { ...cabecalhosAuth(), Authorization: "Bearer " + sessao.access_token },
    body: JSON.stringify({ password: nova }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = j.error_description || j.msg || j.message || j.error || `${r.status}`;
    throw new Error(traduzir(m));
  }
  return true;
}

export async function sair() {
  try {
    if (sessao) {
      // `scope=local`: sai SÓ deste aparelho. Sem isto o Supabase encerra a
      // sessão da pessoa em TODOS os aparelhos — e foi assim que sair no
      // computador para testar outro acesso derrubou o celular uma hora depois,
      // com o Diagnóstico acusando permissão quando era a sessão.
      await buscar(`${url}/auth/v1/logout?scope=local`, {
        method: "POST",
        headers: { apikey: chave, Authorization: "Bearer " + sessao.access_token },
      });
    }
  } catch (e) { /* sair local vale mesmo sem rede */ }
  sessao = null;
  await dados.gravarMeta("sessao", null);
  await esquecerPrivados();
  anunciar();
}

/** O que só a pessoa podia ver não fica no aparelho depois que ela sai: a cópia
 *  do painel de OS (js/os/inicio.js) é dado do Protheus, e o aparelho pode ser
 *  de outro amanhã. A fita de eventos fica — é de todos, e a fila de quem
 *  lançou sem rede precisa dela para subir. */
async function esquecerPrivados() {
  await dados.gravarMeta("painel_os", null);
  await dados.gravarMeta("acesso_os", null);
  await dados.gravarMeta("acesso_insp", null);
}

/** Renova antes de vencer. Sem rede, devolve a sessão velha: o site continua
 *  aberto mostrando o que já tem, que é o que o pátio precisa.
 *
 *  Mas quando o BANCO responde que a credencial não existe mais (a pessoa saiu
 *  em outro aparelho, trocou a senha, ou a sessão foi encerrada no painel), não
 *  adianta insistir: antes o site tentava de novo a cada 10 segundos, para
 *  sempre, e tudo voltava recusado. Agora a sessão cai, a tela de entrar
 *  aparece dizendo por quê, e o que foi lançado aqui fica na fila até entrar. */
let renovando = null;
async function renovarSePreciso(forcar = false) {
  if (!sessao) return null;
  if (!forcar && Date.now() < sessao.expira_em - 60000) return sessao;
  // Uma renovação por vez: duas ao mesmo tempo gastariam a mesma credencial.
  if (renovando) return renovando;
  renovando = (async () => {
    try {
      const j = await auth("token?grant_type=refresh_token", { refresh_token: sessao.refresh_token });
      return await guardar(j, sessao.email);
    } catch (e) {
      if (e.status >= 400 && e.status < 500) {
        await derrubarSessao("Sua sessão neste aparelho foi encerrada — ela venceu, ou " +
          "alguém saiu desta conta em outro aparelho. Entre de novo com a sua senha: o que " +
          "você lançou aqui continua guardado e sobe quando entrar.");
        return null;
      }
      return sessao;
    } finally {
      renovando = null;
    }
  })();
  return renovando;
}

async function derrubarSessao(motivo) {
  sessao = null;
  motivoSaida = motivo;
  await dados.gravarMeta("sessao", null);
  await esquecerPrivados();
  anunciar();
}

// ── dados ───────────────────────────────────────────────────────────────────

function cabecalhos(extra = {}) {
  const bearer = sessao ? sessao.access_token : chave;
  return { apikey: chave, Authorization: "Bearer " + bearer,
    "Content-Type": "application/json", ...extra };
}

async function chamar(caminho, opcoes = {}, deNovo = false, raiz = "rest/v1") {
  await renovarSePreciso();
  // O cabeçalho é montado por quem chama, ANTES da renovação: sem refazê-lo
  // aqui, a primeira chamada depois de renovar ia com a credencial velha.
  const headers = { ...(opcoes.headers || {}) };
  if (headers.Authorization) headers.Authorization = "Bearer " + (sessao ? sessao.access_token : chave);
  // 45 s: a primeira carga traz centenas de lançamentos de uma vez, e no 3G do
  // pátio isso demora — mas não pode demorar para sempre.
  const r = await buscar(`${url}/${raiz}/${caminho}`, { ...opcoes, headers }, 45000);
  // 401 com sessão é credencial vencida antes da hora (relógio do aparelho
  // adiantado, aba dormindo): renova à força e tenta uma vez mais.
  if (r.status === 401 && sessao && !deNovo) {
    await renovarSePreciso(true);
    if (sessao) return chamar(caminho, opcoes, true, raiz);
    throw new Error(motivoSaida || "Sua sessão foi encerrada. Entre de novo.");
  }
  if (!r.ok) {
    // o Storage responde "não existe" com 400 e statusCode 404 dentro: quem chama decide
    if (opcoes.semErro404 && (r.status === 404 || r.status === 400)) {
      const t = await r.clone().text().catch(() => "");
      if (r.status === 404 || /"statusCode"\s*:\s*"?404|not_?found/i.test(t)) return null;
    }
    const t = await r.text().catch(() => "");
    // (15/12/2026) as inspeções leem o erro como o banco mandou: o código decide (P0001 é uma regra do banco, já em
    // português; o 409 do Storage é "já existe"). A tradução abaixo é da fita e mandaria rodar o 01 e o 02.
    if (opcoes.erroCru) throw erroCru(r, t);
    const claro = traduzir(t || `${r.status} ${r.statusText}`);
    // Se a tradução não reconheceu, vai o original — melhor um erro feio do
    // que um erro bonito e errado.
    throw new Error(claro === t ? `${r.status} ${r.statusText}${t ? " — " + t.slice(0, 180) : ""}` : claro);
  }
  return r;
}

/** O erro do PostgREST ou do Storage como veio: a mensagem, o código (`codigo`: o do Postgres, como P0001 e 42501,
 *  ou o do Storage, como "409") e o status. */
function erroCru(r, t) {
  let j = {};
  try { j = JSON.parse(t) || {}; } catch (e) { /* não era JSON */ }
  const e = new Error(String(j.message || j.msg || j.error || t || `${r.status} ${r.statusText}`));
  e.status = r.status;
  e.codigo = String(j.code || j.statusCode || "");
  e.detalhe = String(j.details || j.hint || "");
  return e;
}

/** Uma chamada ao PostgREST fora da fita (as inspeções, sql/09_inspecoes.sql): `caminho` é a tabela, a vista ou
 *  `rpc/<função>`, com o filtro; devolve o JSON (null sem corpo). O erro vem cru (ver `erroCru`): quem chama sabe o
 *  que ele quer dizer. */
export async function rest(caminho, { metodo = "GET", corpo, prefer = "" } = {}) {
  const r = await chamar(caminho, { method: metodo, erroCru: true,
    headers: cabecalhos(prefer ? { Prefer: prefer } : {}),
    body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

/** Este acesso vê as inspeções (sql/09_inspecoes.sql: o PCM e o inspetor)? Como o `veOs`: `false` também sem o 09
 *  no banco (a função não existe); `null` sem rede. */
export async function veInspecoes() {
  if (!autenticado()) return false;
  try {
    const r = await chamar("rpc/ve_inspecoes", { method: "POST", headers: cabecalhos(), body: "{}", semErro404: true });
    if (r === null) return false;
    return (await r.json()) === true;
  } catch (e) {
    const semRede = e instanceof TypeError || /não respondeu|failed to fetch|network/i.test(String(e && e.message));
    return semRede ? null : false;
  }
}

export async function contar() {
  const r = await chamar(`${TABELA}?select=seq&limit=1`,
    { headers: cabecalhos({ Prefer: "count=exact" }), method: "GET" });
  const faixa = r.headers.get("content-range") || "";
  return Number(faixa.split("/")[1]) || 0;
}

export async function baixarDesde(seq = 0, pagina = 1000) {
  const tudo = [];
  let de = Number(seq) || 0;
  for (let volta = 0; volta < 200; volta++) {
    const r = await chamar(`${TABELA}?select=*&seq=gt.${de}&order=seq.asc&limit=${pagina}`,
      { headers: cabecalhos(), method: "GET" });
    const lote = await r.json();
    tudo.push(...lote);
    if (lote.length < pagina) break;
    de = lote[lote.length - 1].seq;
  }
  return tudo;
}

/** `resolution=ignore-duplicates` sobre o `id` é o que torna o reenvio seguro:
 *  o celular que ficou sem sinal manda tudo de novo e o banco ignora o que já
 *  tinha, em vez de criar lançamento repetido. */
export async function enviar(eventos) {
  if (!eventos.length) return 0;
  const limpos = eventos.map(({ seq, enviado, ...resto }) => resto);
  for (let i = 0; i < limpos.length; i += 500) {
    await chamar(`${TABELA}?on_conflict=id`, {
      method: "POST",
      headers: cabecalhos({ Prefer: "resolution=ignore-duplicates,return=minimal" }),
      body: JSON.stringify(limpos.slice(i, i + 500)),
    });
  }
  return limpos.length;
}

// ── o painel de OS: arquivos privados no Storage (05/11/2026) ───────────────
// As OS do Protheus não moram no repositório (público): ficam no bucket
// privado `painel-os`, que só quem tem a marca `os_makro` em `pessoas` lê e
// grava (sql/04_painel_os.sql). O site só pergunta; quem decide é o banco.

/** Este acesso vê o painel de OS? `true`/`false` como o banco responde (sem a
 *  migração 04, também `false`); `null` quando não deu para perguntar — sem
 *  rede, o painel abre o que já estava guardado neste aparelho. */
export async function veOs() {
  if (!autenticado()) return false;
  try {
    const r = await chamar("rpc/ve_os", { method: "POST", headers: cabecalhos(), body: "{}" });
    return (await r.json()) === true;
  } catch (e) {
    const semRede = e instanceof TypeError || /não respondeu|failed to fetch|network/i.test(String(e && e.message));
    return semRede ? null : false;
  }
}

/** Este acesso também ATUALIZA o painel de OS (grava no bucket)? Ver não basta
 *  (sql/06_painel_os_so_ver.sql): quem só vê não tem o botão, e o banco recusa
 *  a gravação de qualquer jeito. Sem a migração 06 (a função não existe), vale o
 *  ve_os(), como antes; sem rede, `false` — atualizar pede rede. */
export async function atualizaOs() {
  if (!autenticado()) return false;
  try {
    const r = await chamar("rpc/atualiza_os", { method: "POST", headers: cabecalhos(), body: "{}", semErro404: true });
    if (r === null) return (await veOs()) === true;
    return (await r.json()) === true;
  } catch (e) {
    return false;
  }
}

/** Um arquivo do bucket, como Blob; `null` se não existe (ou não é seu). */
export async function baixarArquivo(bucket, caminho) {
  const r = await chamar(`object/authenticated/${bucket}/${caminho}`,
    { method: "GET", headers: cabecalhos(), cache: "no-store", semErro404: true }, false, "storage/v1");
  return r ? r.blob() : null;
}

/** Os arquivos de uma pasta do bucket (nome, updated_at, metadata.size). Pedir
 *  a lista antes evita pedir um arquivo que não existe — o Storage responde 400
 *  e o navegador escreve erro no console. */
export async function listarArquivos(bucket, prefixo = "") {
  const r = await chamar(`object/list/${bucket}`, { method: "POST", headers: cabecalhos(),
    body: JSON.stringify({ prefix: prefixo, limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } }) }, false, "storage/v1");
  return r.json();
}

/** Grava (ou troca) um arquivo do bucket. */
export async function subirArquivo(bucket, caminho, blob, tipo = "application/gzip", { substituir = true, cru = false } = {}) {
  // substituir: false é "criar só se não existir" — o Storage recusa (409) se já houver: é assim que a trava
  // e as versões do painel de OS nunca passam por cima de outra (js/os/publicar.js)
  // cru: o erro vem como o Storage mandou, com `codigo` (as fotos das inspeções tratam o "409" como "já subiu")
  await chamar(`object/${bucket}/${caminho}`, { method: "POST", body: blob, erroCru: cru,
    headers: cabecalhos({ "Content-Type": tipo, "x-upsert": substituir ? "true" : "false", "cache-control": "max-age=0" }) }, false, "storage/v1");
}

/** Apaga um arquivo do bucket (o painel de OS só apaga a trava da publicação; as inspeções, a foto do rascunho). */
export async function apagarArquivo(bucket, caminho) {
  // Sem Content-Type: o pedido de apagar não tem corpo, e o Storage recusa "application/json" com o corpo vazio
  // (400 "Body cannot be empty when content-type is set to 'application/json'" — em 13/11/2026 a trava da
  // primeira publicação de verdade ficou no bucket por isso, até vencer).
  const headers = cabecalhos();
  delete headers["Content-Type"];
  await chamar(`object/${bucket}/${caminho}`, { method: "DELETE", headers, semErro404: true }, false, "storage/v1");
}

/** Quem é quem, direto do banco. O papel deixa de morar no código: é a tabela
 *  `pessoas`, que o site não consegue escrever. */
export async function lerPessoas() {
  const r = await chamar("pessoas?select=email,nome,papel&order=nome.asc",
    { headers: cabecalhos(), method: "GET" });
  return r.json();
}

/** Os lançamentos que estão no banco perto de `desde` e que este aparelho não
 *  tem. O número de ordem (`seq`) é dado na hora de gravar, mas dois
 *  lançamentos gravados quase juntos podem aparecer para a leitura fora de
 *  ordem: quem lia no meio pegava o 865, guardava "já tenho até 865", e o 864
 *  — que ficou visível um instante depois — nunca mais era pedido. Isto confere
 *  os últimos 100 só pelo `id` (leve) e busca inteiro só o que faltar. */
export async function faltantes(desde, conhecidos) {
  const de = Math.max(0, Number(desde || 0) - 100);
  const r = await chamar(`${TABELA}?select=id&seq=gt.${de}&order=seq.asc&limit=1000`,
    { headers: cabecalhos(), method: "GET" });
  const ids = (await r.json()).map(x => x.id).filter(id => !conhecidos.has(id));
  if (!ids.length) return [];
  const lista = ids.map(id => `"${String(id).replace(/"/g, "")}"`).join(",");
  const r2 = await chamar(`${TABELA}?select=*&id=in.(${encodeURIComponent(lista)})&order=seq.asc`,
    { headers: cabecalhos(), method: "GET" });
  return r2.json();
}

let consultar = null;
/** Pede uma consulta já, sem esperar a próxima volta (o botão "Atualizar"). */
export async function consultarAgora() { if (consultar) await consultar(true); }

export function estadoConversa() { return { em: ligadoEm, erro: ultimoErro }; }

export function observar(aoChegar, { intervalo = 10000 } = {}) {
  let parado = false, rodando = false, voltas = 0;

  async function volta(forcar = false) {
    if (parado || rodando || !ligada() || !autenticado()) return;
    if (!forcar && typeof document !== "undefined" && document.hidden) return;
    rodando = true;
    try {
      const desde = await dados.lerMeta("nuvem_seq", 0);
      const novos = await baixarDesde(desde);
      if (novos.length) {
        await dados.gravarMeta("nuvem_seq", Math.max(desde, novos[novos.length - 1].seq));
        await aoChegar(novos);
      }
      // Uma vez por minuto (e sempre que pedido), confere se ficou algum
      // buraco para trás.
      if (forcar || ++voltas % 6 === 0) {
        const conhecidos = new Set((await dados.lerEventos()).map(e => e.id));
        const perdidos = await faltantes(Math.max(desde, novos.length ? novos[novos.length - 1].seq : 0), conhecidos);
        if (perdidos.length) await aoChegar(perdidos);
      }
      ligadoEm = Date.now();
      ultimoErro = "";
    } catch (e) {
      // Sem rede é o estado normal no pátio, não um erro para assustar
      // ninguém: a fila local continua guardando e a próxima volta tenta. Mas
      // fica anotado — a faixa avisa quando faz tempo que não há contato.
      ultimoErro = e.message;
      console.debug("nuvem: não respondeu —", e.message);
    } finally { rodando = false; }
  }
  consultar = volta;

  const t = setInterval(() => volta(), intervalo);
  const aoVoltar = () => { if (!document.hidden) volta(); };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", aoVoltar);
  if (typeof window !== "undefined") window.addEventListener("online", aoVoltar);
  volta();

  return () => {
    parado = true;
    if (consultar === volta) consultar = null;
    clearInterval(t);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", aoVoltar);
    if (typeof window !== "undefined") window.removeEventListener("online", aoVoltar);
  };
}


// ── diagnóstico ─────────────────────────────────────────────────────────────

/** Confere, em sequência, tudo que precisa estar de pé — e devolve o que falta
 *  com o passo exato.
 *
 *  Existe porque a instalação tem seis coisas que podem faltar, e descobrir
 *  uma por vez (cada uma com um erro em inglês na cara) custou dias. Uma
 *  passada, uma lista.
 *
 *  As tabelas se leem de dois jeitos, e qual deles vale depende de haver
 *  sessão — confundir isso faria o diagnóstico mentir nos dois sentidos:
 *
 *    sem entrar   "sem permissão" é o CERTO: prova que a tabela existe e que o
 *                 02_acesso.sql tirou o acesso do anônimo. Responder 200 aqui é
 *                 o estado meio-instalado perigoso — aberta a quem tiver a chave.
 *    já dentro    o certo é 200. "Sem permissão" com sessão é falta de GRANT ou
 *                 de política, ou seja: o 02_acesso.sql não rodou. */
export async function diagnostico() {
  const itens = [];
  // `arquivo` guarda o NOME do .sql, não o conteúdo: a tela busca o arquivo de
  // verdade na hora de mostrar, e assim a instrução nunca envelhece em relação
  // ao que está versionado.
  const juntar = (nome, titulo, estado, detalhe, resolver = "", arquivo = "") =>
    itens.push({ nome, titulo, estado, detalhe, resolver, arquivo });

  if (!ligada()) {
    juntar("config", "Endereço e chave do projeto", "falta",
      "O js/config.js está vazio.",
      "Preencha url e chave com os valores de Settings → API.");
    return itens;
  }

  // 1. o projeto responde
  let cfg = null;
  try {
    cfg = await opcoes();
    juntar("config", "Endereço e chave do projeto", "ok", url);
  } catch (e) {
    juntar("config", "Endereço e chave do projeto", "falta",
      `${url} não respondeu: ${e.message}`,
      "Confira a URL e a chave em Settings → API do seu projeto.");
    return itens;   // sem isto, o resto não dá para conferir
  }

  // 2. o provedor de e-mail
  const provedor = !cfg.external || cfg.external.email !== false;
  juntar("provedor", "Provedor Email ligado", provedor ? "ok" : "falta",
    provedor ? "ligado" : "desligado — ninguém consegue entrar",
    provedor ? "" : "Authentication → Sign In / Providers → LIGUE o provedor Email. " +
      "É um interruptor diferente do 'Confirm email'.");

  // 3. a confirmação por e-mail
  const autoconfirma = cfg.mailer_autoconfirm !== false;
  juntar("confirmacao", "Confirm email desligado", autoconfirma ? "ok" : "falta",
    autoconfirma ? "desligado, como tem de ser"
      : "ligado — os acessos nascem presos esperando um e-mail que nunca chega",
    autoconfirma ? "" : "Authentication → Sign In / Providers → Email → desligue " +
      "'Confirm email'. Depois rode o SQL abaixo para soltar quem já travou.",
    autoconfirma ? "" : "sql/03_liberar_acessos.sql");

  // 4 e 5. as tabelas — com a sessão renovada antes: credencial vencida dá 401,
  // e um 401 lido como "falta permissão" mandava rodar SQL que já foi rodado.
  await renovarSePreciso();
  if (motivoSaida && !autenticado()) {
    juntar("sessao", "Sessão neste aparelho", "falta", "encerrada pelo banco",
      motivoSaida);
  }
  const dentro = autenticado();
  for (const [nome, tabela, titulo, arquivo] of [
    ["eventos", "eventos", "Tabela de lançamentos", "sql/01_esquema.sql"],
    ["pessoas", "pessoas", "Tabela de pessoas e papéis", "sql/02_acesso.sql"],
  ]) {
    try {
      const r = await buscar(`${url}/rest/v1/${tabela}?select=*&limit=1`,
        { headers: cabecalhos() });
      const t = await r.text().catch(() => "");
      const naoExiste = r.status === 404 || /does not exist|42P01/i.test(t);
      const recusou = r.status === 401 || r.status === 403 || /permission denied|42501/i.test(t);
      // Com sessão, falta de permissão vem como 403; 401 é a credencial.
      const sessaoRuim = dentro && r.status === 401 && !/permission denied|42501/i.test(t);
      if (sessaoRuim) {
        juntar(nome, titulo, "naosei",
          "o banco não aceitou a sua sessão (venceu, ou alguém saiu desta conta em outro aparelho)",
          "Saia e entre de novo com a sua senha. Não é falta de permissão.");
      } else if (naoExiste) {
        juntar(nome, titulo, "falta", "a tabela não existe no banco",
          "Rode este arquivo no SQL Editor:", arquivo);
      } else if (recusou) {
        if (dentro) {
          juntar(nome, titulo, "falta",
            "a tabela existe, mas o banco recusou o acesso mesmo com você dentro",
            "Falta o arquivo que concede a permissão e cria as políticas:",
            "sql/02_acesso.sql");
        } else {
          juntar(nome, titulo, "ok", "existe e está protegida, como deve ser");
        }
      } else if (r.ok) {
        if (dentro) juntar(nome, titulo, "ok", "existe e você lê");
        else {
          juntar(nome, titulo, "aviso",
            "existe, mas está aberta a quem tiver a chave do site",
            "Falta rodar o arquivo que fecha:", "sql/02_acesso.sql");
        }
      } else {
        juntar(nome, titulo, "naosei", `${r.status} ${r.statusText}`);
      }
    } catch (e) {
      juntar(nome, titulo, "naosei", e.message);
    }
  }

  // 6. e eu, estou cadastrado?
  if (autenticado()) {
    try {
      const eu = (await lerPessoas()).find(p => p.email === emailAtual());
      juntar("eu", "Seu acesso tem papel", eu ? "ok" : "falta",
        eu ? `${eu.nome} · ${eu.papel}` : `${emailAtual()} não está na tabela pessoas`,
        // O conserto é uma linha com o e-mail desta pessoa — mostrar a linha
        // pronta poupa ter de explicar a tabela para quem só quer entrar.
        eu ? "" : "No SQL Editor do Supabase: insert into public.pessoas (email, nome, papel) " +
          `values ('${emailAtual()}', 'Seu nome', 'pcm');  — troque o nome, e o papel ` +
          "para 'operacao' se for da operação.");
    } catch (e) {
      juntar("eu", "Seu acesso tem papel", "naosei", e.message);
    }
  } else {
    juntar("eu", "Seu acesso tem papel", "naosei",
      "só dá para conferir depois de entrar");
  }

  return itens;
}


