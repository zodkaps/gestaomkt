// PostgREST + Auth de mentira, com as MESMAS regras da política do banco.
// Serve para dirigir o site de verdade: entrar com senha, e ver o servidor
// recusar o que o papel não permite.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { EQUIPE_TESTE } from "./sitefalso.mjs";
import { criarPostgrest } from "./postgrest_local.mjs";

const PESSOAS = EQUIPE_TESTE;

// (15/12/2026) As inspeções (sql/09_inspecoes.sql) não são imitadas aqui: com PG_LOCAL (a pasta do socket que o
// testes/banco_local.sh imprime), o que é delas vai para um Postgres de verdade, com os gatilhos e a RLS do 09
// (testes/postgrest_local.mjs). Sem PG_LOCAL, o servidor responde como um banco sem o 09.
const PG = process.env.PG_LOCAL ? criarPostgrest({ sock: process.env.PG_LOCAL }) : null;
if (PG) {
  // o 10 depois do 09, e o 11 depois do 10, sempre (rodar o 09 desfaz o que o 10 e o 11 trocaram nos gatilhos e nas
  // vistas)
  await PG.zerar(PESSOAS, ["09_inspecoes", "10_inspecao_livre", "11_inspecao_apagar_e_de_fora", "12_inspecao_pecas_e_revisao"]
    .map((n) => readFileSync(new URL(`../sql/${n}.sql`, import.meta.url), "utf8")).join("\n"));
  // (15/12/2026) a fita daqui começa vazia, a do Postgres também: o plano das inspeções (programacao_inspecoes) e a
  // baixa que a conclusão lança são de lá
  await PG.direto("truncate public.eventos restart identity");
  // frotas inventadas, para a Nova inspeção ter lista: duas da fita e duas do cadastro antigo (uma nas duas)
  await PG.direto(`create table if not exists public.veiculos (frota text, tipo text, placa text, ativo boolean default true);
    delete from public.veiculos; delete from public.eventos where id like 'falso-insp-%';
    insert into public.veiculos (frota, tipo) values ('F-TESTE-1', 'Cavalo mecânico'), ('F-TESTE-2', 'Implemento');
    insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados) values
      ('falso-insp-1', 'Mateus', 'criada', 'atividade', 'A-T1', '{"frota":"F-TESTE-1"}'),
      ('falso-insp-2', 'Mateus', 'criada', 'movimentacao', 'M-T3', '{"frota":"F-TESTE-3"}')`);
  process.stderr.write(`[falso] inspeções no Postgres local (${process.env.PG_LOCAL})\n`);
}
const INSPECOES = /^\/rest\/v1\/(checklist_modelos|checklist_grupos|checklist_componentes|inspecoes|inspecao_itens|inspecao_irregularidades|inspecao_fotos|irregularidade_historico|inspecao_relatorios|inspecoes_resumo|irregularidades_pcm|inspecao_anexos|inspecoes_apagadas|irregularidade_pecas|inspecao_revisoes|irregularidade_comentarios|pecas_das_irregularidades|rpc\/(ve_inspecoes|admin_inspecoes|frotas_inspecao|programacao_inspecoes|registrar_inspecao_de_fora|apagar_inspecao|insp_conferir_arquivos|insp_recursos|salvar_revisao_inspecao|insp_pode_revisar))$/;

// (15/12/2026) A fita fica aqui, na memória, mas o 10 lê e escreve nela no Postgres: o plano das inspeções
// (programacao_inspecoes) e a baixa que a conclusão de uma inspeção programada lança (origem 'inspecao'). Então cada
// lançamento aceito aqui vai também para lá, e o que o banco lançou volta para cá antes de cada leitura da fita.
async function fitaParaOBanco(e) {
  if (!PG) return;
  const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
  await PG.direto(`insert into public.eventos (id, ${e.ts ? "ts, " : ""}autor, tipo, alvo_tipo, alvo, dados, motivo, origem)
    values (${lit(e.id)}, ${e.ts ? lit(e.ts) + ", " : ""}${lit(e.autor)}, ${lit(e.tipo)}, ${lit(e.alvo_tipo)}, ${lit(e.alvo)},
      ${lit(JSON.stringify(e.dados || {}))}::jsonb, ${lit(e.motivo || "")}, ${lit(e.origem || "manual")}) on conflict (id) do nothing`)
    .catch((err) => process.stderr.write(`[falso] a fita não foi ao Postgres: ${err.message}\n`));
}
async function fitaDoBanco() {
  if (!PG) return;
  const txt = await PG.direto(`select coalesce(json_agg(e order by e.seq), '[]') from (select id, ts, autor, tipo, alvo_tipo,
    alvo, dados, motivo, origem, seq from public.eventos where origem = 'inspecao') e`).catch(() => "[]");
  for (const e of JSON.parse(txt || "[]")) {
    if (porId.has(e.id)) continue;
    const g = { ...e, seq: eventos.length + 1 };
    eventos.push(g); porId.set(e.id, g);
  }
}

// O Supabase de verdade recusa domínio de teste — "Example and test domains
// are currently not supported". Foi isso que barrou o primeiro acesso da
// equipe, e este servidor deixava passar: os testes ficavam verdes com um
// cadastro que nunca funcionaria. Agora recusa igual.
const dominioDeTeste = email => {
  const d = String(email || "").toLowerCase().split("@")[1] || "";
  return /\.(local|test|example|invalid|localhost)$/.test(d) || /^example\.(com|net|org)$/.test(d);
};
// O que a operação lança, por tipo de alvo — o mesmo do sql/02_acesso.sql.
const TIPOS_OPERACAO = {
  movimentacao: new Set(["criada", "editada", "mov_prometida", "mov_chegou", "mov_cancelada", "justificada"]),
  preventiva: new Set(["prev_disponivel"]),
};

// Modos de falha, para provar que as mensagens de instalação aparecem.
// Ligados em tempo de execução por POST /__falha {modo}.
//   tabela     → o banco responde como se as migrações não tivessem rodado
//   permissao  → tabela existe, mas sem GRANT (falta o 02_acesso.sql)
//   sem_pessoa → autentica, mas o e-mail não está na tabela `pessoas`
//   confirmacao → projeto com "Confirm email" ligado, como vem de fábrica
//   provedor_off → provedor Email DESLIGADO: ninguém entra com senha, e foi
//                  isto que trancou a equipe inteira para fora do site
//   projeto_fora → o projeto não responde nada, como num banco pausado
let falha = "";
// Falhas do Storage, para a publicação do painel de OS (12/11/2026): o envio cujo caminho tem `grava` dá erro (e
// não grava); o que tem `perde` grava e responde erro (a resposta perdida); a leitura que tem `le` dá erro.
let falhaArq = { grava: "", perde: "", le: "" };

const contas = new Map();      // email → senha
const tokens = new Map();      // token de acesso → email
// Como no Supabase: cada entrada é uma sessão; a credencial de renovação gira
// a cada uso; sair com scope=local derruba só a sessão daquele aparelho, e sem
// scope (o padrão do Supabase) derruba TODAS as sessões da pessoa.
const renovacoes = new Map();  // credencial de renovação → { email, sessao }
const acessoDaSessao = new Map(); // token de acesso → sessao
let nSessao = 0;
function abrirSessao(email, sessao = "s" + (++nSessao)) {
  const t = "tok" + (++n), r = "r" + n + "-" + sessao;
  tokens.set(t, email);
  acessoDaSessao.set(t, sessao);
  renovacoes.set(r, { email, sessao });
  return { access_token: t, refresh_token: r, expires_in: 3600, user: { email } };
}
const eventos = [];
const porId = new Map();
// Como no Postgres de verdade: dois lançamentos gravados quase juntos podem
// ficar visíveis fora de ordem (o de seq menor aparece depois). /__segurar faz
// os próximos N lançamentos ficarem invisíveis até /__soltar.
let segurarProximos = 0;
const segurados = new Set();
// O PostgREST devolve o instante no formato do Postgres: "+00:00", sem os
// zeros do fim dos milissegundos.
const tsDoBanco = ts => {
  const d = new Date(ts);
  if (isNaN(d)) return ts;
  return d.toISOString().replace(/\.?0+Z$/, "Z").replace("Z", "+00:00");
};
let n = 0;

const json = (res, cod, o) => res.writeHead(cod, { "content-type": "application/json" }).end(JSON.stringify(o));
const corpo = req => new Promise(ok => { let s = ""; req.on("data", c => s += c); req.on("end", () => ok(s ? JSON.parse(s) : {})); });
const bruto = req => new Promise(ok => { const p = []; req.on("data", c => p.push(c)); req.on("end", () => ok(Buffer.concat(p))); });
// o Storage: o bucket privado do painel de OS (sql/04_painel_os.sql) — só quem tem os_makro
const arquivos = new Map();   // "bucket/caminho" → { dados, tipo }
const quem = req => {
  const a = (req.headers.authorization || "").replace("Bearer ", "");
  return tokens.get(a) || null;
};

createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Expose-Headers", "content-range");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  if (req.method === "OPTIONS") return res.writeHead(204).end();

  if (u.pathname === "/__falha") {
    const b = await corpo(req);
    falha = b.modo || "";
    falhaArq = { grava: b.grava || "", perde: b.perde || "", le: b.le || "" };
    process.stderr.write(`[falso] modo de falha: ${falha || "nenhum"}${b.grava || b.perde || b.le ? " · arquivos " + JSON.stringify(falhaArq) : ""}\n`);
    return json(res, 200, { falha, falhaArq });
  }

  // Projeto pausado ou fora do ar: nem o Auth responde. É o caso em que o site
  // tem de oferecer trabalhar neste aparelho — antes, aqui ele simplesmente
  // não deixava entrar.
  if (falha === "projeto_fora") {
    return json(res, 503, { message: "service unavailable" });
  }

  // ── auth ──
  if (u.pathname === "/auth/v1/settings") {
    return json(res, 200, { external: { email: falha !== "provedor_off" },
      disable_signup: false, mailer_autoconfirm: falha !== "confirmacao" });
  }
  if (u.pathname === "/auth/v1/signup") {
    const b = await corpo(req);
    if (falha === "provedor_off") {
      return json(res, 422, { error_code: "email_provider_disabled",
        msg: "Email signups are disabled" });
    }
    if (dominioDeTeste(b.email)) {
      return json(res, 400, { error_code: "email_address_invalid",
        msg: `Email address "${b.email}" is invalid` });
    }
    if (contas.has(b.email)) return json(res, 400, { msg: "User already registered" });
    contas.set(b.email, b.password);
    const t = "tok" + (++n);
    tokens.set(t, b.email);
    renovacoes.set("r" + n, { email: b.email, sessao: "s" + (++nSessao) });
    return json(res, 200, { access_token: t, refresh_token: "r" + n, expires_in: 3600,
      user: { email: b.email, user_metadata: b.data || {} } });
  }
  if (u.pathname === "/auth/v1/token") {
    const b = await corpo(req);
    if (falha === "provedor_off") {
      return json(res, 422, { error_code: "email_provider_disabled",
        msg: "Email logins are disabled" });
    }
    if (u.searchParams.get("grant_type") === "refresh_token") {
      const s = renovacoes.get(b.refresh_token);
      if (!s) {
        return json(res, 400, { error_code: "refresh_token_not_found",
          msg: "Invalid Refresh Token: Refresh Token Not Found" });
      }
      renovacoes.delete(b.refresh_token);
      return json(res, 200, abrirSessao(s.email, s.sessao));
    }
    if (contas.get(b.email) !== b.password) {
      return json(res, 400, { error_description: "Invalid login credentials" });
    }
    return json(res, 200, abrirSessao(b.email));
  }
  if (u.pathname === "/auth/v1/logout") {
    const a = (req.headers.authorization || "").replace("Bearer ", "");
    const email = tokens.get(a), sessao = acessoDaSessao.get(a);
    const local = u.searchParams.get("scope") === "local";
    for (const [r, v] of [...renovacoes]) {
      if (v.email === email && (!local || v.sessao === sessao)) renovacoes.delete(r);
    }
    return res.writeHead(204).end();
  }
  if (u.pathname === "/__segurar" && req.method === "POST") {
    segurarProximos = (await corpo(req)).quantos || 1;
    return json(res, 200, { ok: true });
  }
  if (u.pathname === "/__soltar" && req.method === "POST") {
    segurados.clear();
    return json(res, 200, { ok: true });
  }
  // Para os testes: o token de acesso de alguém vence (passou a hora), como no
  // celular que ficou uma hora parado.
  if (u.pathname === "/__expirar" && req.method === "POST") {
    const b = await corpo(req);
    for (const [t, e] of [...tokens]) if (e === b.email) tokens.delete(t);
    return json(res, 200, { ok: true });
  }

  // ── dados: sem entrar, nada ──
  const email = quem(req);
  if (!email) {
    const a = (req.headers.authorization || "").replace("Bearer ", "");
    // Credencial que já existiu e venceu responde como o PostgREST: JWT expired.
    if (/^tok\d+$/.test(a)) return json(res, 401, { code: "PGRST301", message: "JWT expired" });
    return json(res, 401, { message: "permission denied" });
  }
  // Ter conta não basta, como no banco de verdade: o cadastro é aberto e a
  // chave é pública, então quem não está em `pessoas` lê as tabelas vazias.
  const eu = falha === "sem_pessoa" ? null : PESSOAS.find(p => p.email === email);

  // ── as inspeções: no Postgres local (ou "falta o 09") ──
  if (INSPECOES.test(u.pathname)) {
    const caminho = u.pathname.replace("/rest/v1/", "");
    if (!PG) {
      return caminho.startsWith("rpc/") ? json(res, 404, { code: "PGRST202", message: `Could not find the function public.${caminho.slice(4)}` })
        : json(res, 404, { code: "PGRST205", message: `Could not find the table 'public.${caminho}' in the schema cache` });
    }
    const texto = ["POST", "PATCH"].includes(req.method) ? (await bruto(req)).toString() : "";
    const r = await PG.rest({ metodo: req.method, caminho, params: u.searchParams, prefer: req.headers.prefer || "",
      corpo: texto ? JSON.parse(texto) : undefined, email });
    if (r.status >= 400) process.stderr.write(`[falso] ${eu ? eu.nome : email}: ${req.method} ${caminho} → ${r.status} ${r.corpo && r.corpo.message}\n`);
    if (r.corpo === null || r.corpo === undefined) return res.writeHead(r.status).end();
    return json(res, r.status, r.corpo);
  }
  if (/^\/storage\/v1\/object\/(authenticated\/)?inspecoes\//.test(u.pathname)) {
    const caminho = u.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?/, "");
    if (!PG) return json(res, 400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
    const dados = ["POST", "PUT"].includes(req.method) ? await bruto(req) : null;
    if (req.method === "DELETE") await bruto(req);
    const r = await PG.storage({ metodo: req.method, caminho, email, dados, tipo: req.headers["content-type"] || "",
      upsert: req.headers["x-upsert"] });
    if (r.bruto) { res.writeHead(200, { "content-type": r.tipo }); return res.end(r.bruto); }
    if (r.status >= 400) process.stderr.write(`[falso] ${eu ? eu.nome : email}: arquivo ${req.method} ${caminho} → ${JSON.stringify(r.corpo)}\n`);
    return json(res, r.status, r.corpo);
  }

  // ── o painel de OS: a pergunta e o bucket privado ──
  const veOs = !!(eu && eu.os_makro), atualizaOs = veOs && !!eu.os_makro_atualiza;
  if (u.pathname === "/rest/v1/rpc/ve_os") {
    if (falha === "tabela") return json(res, 404, { code: "PGRST202", message: "Could not find the function public.ve_os" });
    return json(res, 200, veOs);
  }
  // ver não é atualizar (06): gravar, trocar e apagar pedem a segunda marca
  if (u.pathname === "/rest/v1/rpc/atualiza_os") {
    if (falha === "tabela") return json(res, 404, { code: "PGRST202", message: "Could not find the function public.atualiza_os" });
    return json(res, 200, atualizaOs);
  }
  if (u.pathname.startsWith("/storage/v1/object/")) {
    const nega = (cod) => json(res, cod === 404 ? 400 : 403, cod === 404 ? { statusCode: "404", error: "not_found", message: "Object not found" }
      : { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
    if (req.method === "POST" && u.pathname.startsWith("/storage/v1/object/list/")) {
      const bucket = u.pathname.replace("/storage/v1/object/list/", ""), { prefix = "" } = await corpo(req);
      if (!veOs) return json(res, 200, []);            // a RLS de leitura: sem a marca, a lista vem vazia
      const raiz = bucket + "/" + (prefix ? prefix.replace(/\/?$/, "/") : "");
      const nomes = new Map();
      for (const [k, a] of arquivos) {
        if (!k.startsWith(raiz)) continue;
        const resto = k.slice(raiz.length), i = resto.indexOf("/");
        if (i >= 0) nomes.set(resto.slice(0, i), { name: resto.slice(0, i), id: null });   // uma pasta
        else nomes.set(resto, { name: resto, id: "id-" + resto, updated_at: a.em, metadata: { size: a.dados.length } });
      }
      return json(res, 200, [...nomes.values()].sort((x, y) => x.name.localeCompare(y.name)));
    }
    if (req.method === "GET") {
      const k = u.pathname.replace("/storage/v1/object/authenticated/", "");
      const a = arquivos.get(k);
      if (!a || !veOs) return nega(404);          // sem a marca, como se não existisse
      if (falhaArq.le && k.includes(falhaArq.le)) return json(res, 500, { statusCode: "500", error: "internal", message: "falha simulada ao ler" });
      res.writeHead(200, { "content-type": a.tipo, "cache-control": "max-age=3600" });
      return res.end(a.dados);
    }
    if (req.method === "DELETE") {
      const k = u.pathname.replace("/storage/v1/object/", "");
      // como o Storage de verdade (13/11/2026): "application/json" com o corpo vazio é recusado antes de tudo
      const corpoDel = await bruto(req);
      if (/application\/json/i.test(req.headers["content-type"] || "") && !corpoDel.length)
        return json(res, 400, { statusCode: "400", error: "FastifyError", message: "Body cannot be empty when content-type is set to 'application/json'", code: "InvalidRequest" });
      if (!atualizaOs) return nega(403);
      arquivos.delete(k);
      process.stderr.write(`[falso] ${eu.nome}: apagou ${k}\n`);
      return json(res, 200, [{ name: k }]);
    }
    if (req.method === "POST" || req.method === "PUT") {
      const k = u.pathname.replace("/storage/v1/object/", "");
      const dados = await bruto(req);
      if (!atualizaOs) return nega(403);
      if (!k.startsWith("painel-os/")) return json(res, 400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
      if ((req.headers["content-type"] || "") !== "application/gzip") return json(res, 415, { statusCode: "415", error: "invalid_mime_type", message: "mime type not supported" });
      if (arquivos.has(k) && req.headers["x-upsert"] !== "true") return json(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
      if (falhaArq.grava && k.includes(falhaArq.grava)) return json(res, 500, { statusCode: "500", error: "internal", message: "falha simulada ao gravar" });
      arquivos.set(k, { dados, tipo: req.headers["content-type"], em: new Date().toISOString() });
      if (falhaArq.perde && k.includes(falhaArq.perde)) return json(res, 500, { statusCode: "500", error: "internal", message: "gravou, mas a resposta se perdeu" });
      process.stderr.write(`[falso] ${eu.nome}: arquivo ${k} (${dados.length} bytes)\n`);
      return json(res, 200, { Key: k });
    }
  }

  if (u.pathname.startsWith("/rest/v1/pessoas")) {
    if (falha === "tabela") {
      return json(res, 404, { code: "42P01", message: 'relation "public.pessoas" does not exist' });
    }
    if (falha === "permissao") {
      return json(res, 403, { code: "42501", message: "permission denied for table pessoas" });
    }
    // (19/11/2026) a consulta lê só a própria linha (sql/07_consulta.sql)
    // (15/12/2026) o inspetor também: a política é "o PCM e a operação, ou a própria linha" (sql/07_consulta.sql)
    const legiveis = !eu ? [] : ["pcm", "operacao"].includes(eu.papel) ? PESSOAS : [eu];
    return json(res, 200, legiveis.map(({ os_makro, os_makro_atualiza, inspecoes_admin, ...p }) => p));
  }

  if (u.pathname.startsWith("/rest/v1/eventos")) {
    if (falha === "tabela") {
      return json(res, 404, { code: "42P01", message: 'relation "public.eventos" does not exist' });
    }
    if (falha === "permissao") {
      return json(res, 403, { code: "42501", message: "permission denied for table eventos" });
    }
    // (19/11/2026) a consulta não lê a fita, como no banco (sql/07_consulta.sql)
    // (15/12/2026) nem o inspetor: a fita é do PCM e da operação (sql/07_consulta.sql)
    if (req.method === "GET") await fitaDoBanco();
    const visiveis = eu && ["pcm", "operacao"].includes(eu.papel) ? eventos.filter(e => !segurados.has(e.id)) : [];
    if (req.method === "GET") {
      if ((req.headers.prefer || "").includes("count=exact")) {
        res.setHeader("content-range", `0-0/${visiveis.length}`);
        return json(res, 200, []);
      }
      const g = Number((u.searchParams.get("seq") || "gt.0").replace("gt.", ""));
      const lim = Number(u.searchParams.get("limit") || 1000);
      const filtroId = u.searchParams.get("id");
      const ids = filtroId && filtroId.startsWith("in.(")
        ? new Set(filtroId.slice(4, -1).split(",").map(x => x.replace(/^"|"$/g, ""))) : null;
      let lista = visiveis.filter(e => e.seq > g && (!ids || ids.has(e.id))).slice(0, lim)
        .map(e => ({ ...e, ts: tsDoBanco(e.ts) }));
      const sel = u.searchParams.get("select") || "*";
      if (sel !== "*") {
        const cols = sel.split(",");
        lista = lista.map(e => Object.fromEntries(cols.map(c => [c, e[c]])));
      }
      return json(res, 200, lista);
    }
    if (req.method === "POST") {
      const lote = await corpo(req);
      let add = 0;
      for (const e of (Array.isArray(lote) ? lote : [lote])) {
        if (porId.has(e.id)) continue;                       // ignore-duplicates
        if (!eu) {
          return json(res, 403, { message: "new row violates row-level security policy (sem papel)" });
        }
        // as mesmas duas perguntas da política do Postgres
        if (e.autor !== eu.nome) {
          return json(res, 403, { message: `new row violates row-level security policy (autor ${e.autor} ≠ ${eu.nome})` });
        }
        // (26/11/2026) as tratativas de OS (sql/08_tratativas.sql): pede o PCM que vê o painel; trata quem o atualiza,
        // e a recusa leva o motivo
        if (e.alvo_tipo === "tratativa") {
          const ve = eu.papel === "pcm" && !!eu.os_makro, atualiza = ve && !!eu.os_makro_atualiza;
          const ok = (["trat_pedida", "trat_cancelada"].includes(e.tipo) && ve) || (["trat_feita", "trat_reaberta"].includes(e.tipo) && atualiza)
            || (e.tipo === "trat_recusada" && atualiza && String(e.motivo || "").trim().length > 0);
          if (!ok) return json(res, 403, { message: `new row violates row-level security policy (${eu.nome} não lança ${e.tipo} em tratativa)` });
        } else if (!["atividade", "movimentacao", "preventiva", "semana"].includes(e.alvo_tipo)) {
          return json(res, 403, { message: `new row violates row-level security policy (alvo ${e.alvo_tipo})` });
        }
        // o PCM lança tudo; a operação, só o que é dela; a consulta, nada (sql/02_acesso.sql)
        if (eu.papel !== "pcm" &&
            !(eu.papel === "operacao" && TIPOS_OPERACAO[e.alvo_tipo] && TIPOS_OPERACAO[e.alvo_tipo].has(e.tipo))) {
          return json(res, 403, { message: `new row violates row-level security policy (${eu.papel} não lança ${e.tipo} em ${e.alvo_tipo})` });
        }
        const g = { ...e, seq: eventos.length + 1 };
        eventos.push(g); porId.set(e.id, g); add++;
        await fitaParaOBanco(g);
        if (segurarProximos > 0) { segurados.add(e.id); segurarProximos--; }
      }
      process.stderr.write(`[falso] ${eu.nome}: +${add} (total ${eventos.length})\n`);
      return res.writeHead(201).end("");
    }
  }
  res.writeHead(404).end("{}");
}).listen(8124, () => process.stderr.write("[falso] supabase de mentira (com senha) em :8124\n"));
