// Um PostgREST de bolso para os testes das inspeções (15/12/2026): traduz as chamadas que o site faz às tabelas do
// sql/09_inspecoes.sql para SQL e roda num Postgres de verdade (o do testes/banco_local.sh), como o papel
// `authenticated` e com o e-mail de quem chamou em `request.jwt.claims` — o mesmo jeito do Supabase. Assim o teste
// do navegador passa pelas regras de verdade (os gatilhos e a RLS do 09), e não por uma cópia delas em JavaScript.
//
// Cobre o que o site usa, e só: select com colunas simples, filtros (eq, neq, gt, gte, lt, lte, in, is, ilike, or),
// order, limit e offset; insert com on_conflict (ignore/merge-duplicates); update; delete; rpc; e o bucket
// `inspecoes` do Storage (a linha em storage.objects passa pela política; o arquivo fica na memória).
//
// Um psql só, aberto o tempo todo; um pedido por vez (fila). Sem dependência nova: o psql já é do politicas.sh.

import { spawn } from "node:child_process";

const IDENT = /^[a-z_][a-z0-9_]*$/;
const id = (s) => {
  if (!IDENT.test(String(s))) throw Object.assign(new Error(`nome inválido: ${s}`), { http: 400, code: "PGRST100" });
  return `"${s}"`;
};
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
// o JSON vai entre $j$ … $j$: escolhe um marcador que não está no texto
const dolar = (t) => { let k = "j"; while (t.includes(`$${k}$`)) k += "x"; return `$${k}$${t}$${k}$`; };

const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "like", ilike: "ilike" };

/** Uma condição do PostgREST (`coluna`, `op.valor`, com o `not.` na frente) em SQL. */
function condicao(k, v) {
  const col = id(k);
  let neg = false, op = v.slice(0, v.indexOf(".")), val = v.slice(v.indexOf(".") + 1);
  if (op === "not") { neg = true; op = val.slice(0, val.indexOf(".")); val = val.slice(val.indexOf(".") + 1); }
  let cond;
  if (op === "in") {
    const itens = val.replace(/^\(|\)$/g, "").split(",").filter((x) => x !== "").map((x) => x.replace(/^"|"$/g, ""));
    cond = itens.length ? `${col}::text in (${itens.map(lit).join(",")})` : "false";
  } else if (op === "is") {
    if (!["null", "true", "false"].includes(val)) throw Object.assign(new Error("is." + val), { http: 400, code: "PGRST100" });
    cond = `${col} is ${val}`;
  } else if (OPS[op]) {
    const valor = op.endsWith("like") ? val.replace(/\*/g, "%") : val;
    cond = `${col} ${OPS[op]} ${lit(valor)}`;
  } else {
    throw Object.assign(new Error(`operador desconhecido: ${op}`), { http: 400, code: "PGRST100" });
  }
  return neg ? `not (${cond})` : cond;
}

/** `or=(a.eq.1,b.eq.2)`: as condições separadas pelas vírgulas de fora dos parênteses (a do `in.(…)` fica). */
function ou(v) {
  if (!/^\(.*\)$/.test(v)) throw Object.assign(new Error("or sem parênteses"), { http: 400, code: "PGRST100" });
  const partes = [];
  let fundo = 0, atual = "";
  for (const ch of v.slice(1, -1)) {
    if (ch === "(") fundo++;
    if (ch === ")") fundo--;
    if (ch === "," && fundo === 0) { partes.push(atual); atual = ""; } else atual += ch;
  }
  partes.push(atual);
  return "(" + partes.map((x) => { const i = x.indexOf("."); return condicao(x.slice(0, i), x.slice(i + 1)); }).join(" or ") + ")";
}

function filtros(params) {
  const onde = [];
  for (const [k, v] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    onde.push(k === "or" ? ou(v) : condicao(k, v));
  }
  return onde.length ? " where " + onde.join(" and ") : "";
}

function colunas(sel) {
  if (!sel || sel === "*") return "*";
  return sel.split(",").map((c) => id(c.trim())).join(", ");
}

function ordem(o) {
  if (!o) return "";
  return " order by " + o.split(",").map((p) => {
    const [c, dir, nulls] = p.split(".");
    return `${id(c)}${dir === "desc" ? " desc" : " asc"}${nulls === "nullsfirst" ? " nulls first" : nulls === "nullslast" ? " nulls last" : ""}`;
  }).join(", ");
}

const STATUS = { P0001: 400, 42501: 403, 23505: 409, 23503: 409, 23514: 400, 23502: 400, "22P02": 400, "42P01": 404,
  42883: 404, "42703": 400, 21000: 400 };

export function criarPostgrest({ sock, usuario = "postgres", banco = "postgres" }) {
  const psql = spawn("psql", ["-h", sock, "-U", usuario, "-d", banco, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=0", "-v", "VERBOSITY=verbose"],
    { stdio: ["pipe", "pipe", "pipe"] });
  psql.stdin.write("\\set VERBOSITY verbose\n");
  let saida = "", erros = "";
  let atual = null;
  const fila = [];
  psql.stdout.on("data", (b) => { saida += b.toString(); conferir(); });
  psql.stderr.on("data", (b) => { erros += b.toString(); conferir(); });
  psql.on("exit", (c) => { if (atual) atual.falha(new Error("o psql saiu (" + c + ")")); });

  // o fim de cada pedido sai nas duas saídas (\echo e \warn): o erro do Postgres vai pela de erro, e só com as
  // duas marcadas dá para saber que ele já chegou inteiro
  function conferir() {
    if (!atual) return;
    const i = saida.indexOf(atual.fim), j = erros.indexOf(atual.fim);
    if (i < 0 || j < 0) return;
    const out = saida.slice(0, i);
    saida = saida.slice(i + atual.fim.length).replace(/^\n/, "");
    const err = erros.slice(0, j);
    erros = erros.slice(j + atual.fim.length).replace(/^\n/, "");
    const a = atual;
    atual = null;
    a.ok({ out, err });
    proximo();
  }
  function proximo() {
    if (atual || !fila.length) return;
    atual = fila.shift();
    psql.stdin.write(atual.sql + `\n\\echo ${atual.fim}\n\\warn ${atual.fim}\n`);
  }
  let n = 0;
  /** Roda o SQL e devolve { out, err } (o erro do Postgres vem em err, com o SQLSTATE). */
  function rodar(sql) {
    return new Promise((ok, falha) => { fila.push({ sql, fim: `__fim_${++n}__`, ok, falha }); proximo(); });
  }

  const erroDe = (err) => {
    const m = err.match(/ERROR:\s+([0-9A-Z]{5}):\s+([^\n]*)/);
    if (!m) return null;
    return Object.assign(new Error(m[2]), { code: m[1] });
  };

  /** Um comando como quem chamou: o papel authenticated (ou anon) e o e-mail nas claims; numa transação. */
  async function comoQuem(email, comando) {
    const claims = JSON.stringify(email ? { email, role: "authenticated" } : { role: "anon" });
    const { out, err } = await rodar([
      "begin;",
      `set local role ${email ? "authenticated" : "anon"};`,
      `set local request.jwt.claims = ${lit(claims)};`,
      comando.replace(/\n/g, " ") + ";",
      "commit;",
    ].join("\n"));
    const e = erroDe(err);
    if (e) throw e;
    return out.trim();
  }

  /** Uma pergunta ao banco como dono (o que existe, o que já está no bucket): sem RLS, sem papel. */
  async function direto(comando) {
    const { out, err } = await rodar(comando.replace(/\n/g, " ") + ";");
    const e = erroDe(err);
    if (e) throw e;
    return out.trim();
  }

  /** Atende um pedido do PostgREST: { status, corpo, cabecalhos }. */
  async function rest({ metodo, caminho, params, prefer = "", corpo, email }) {
    try {
      const ret = /return=representation/.test(prefer);
      if (caminho.startsWith("rpc/")) {
        const f = caminho.slice(4);
        const args = Object.entries(corpo || {});
        const chamada = `${id(f)}(${args.map(([k, v]) => `${id(k)} => ${lit(v !== null && typeof v === "object" ? JSON.stringify(v) : v)}`).join(", ")})`;
        // função que devolve conjunto: json_agg das linhas; escalar: to_json
        const tipo = await direto(`select (select proretset::text from pg_proc where proname = ${lit(f)} limit 1)`).catch(() => "");
        if (!tipo) return { status: 404, corpo: { code: "PGRST202", message: `Could not find the function public.${f}`, details: null, hint: null } };
        const sql = tipo === "true" ? `select coalesce(json_agg(t), '[]'::json) from ${chamada} t` : `select to_json(${chamada})`;
        return { status: 200, corpo: JSON.parse(await comoQuem(email, sql)) };
      }
      const tabela = id(caminho);
      const existe = await direto(`select to_regclass(${lit("public." + caminho)}) is not null`);
      if (existe !== "t") {
        return { status: 404, corpo: { code: "PGRST205", message: `Could not find the table 'public.${caminho}' in the schema cache`, details: null, hint: null } };
      }
      const sel = colunas(params.get("select"));
      if (metodo === "GET") {
        const lim = params.get("limit") ? ` limit ${Number(params.get("limit"))}` : "";
        const off = params.get("offset") ? ` offset ${Number(params.get("offset"))}` : "";
        const sql = `select coalesce(json_agg(t), '[]'::json) from (select ${sel} from public.${tabela}${filtros(params)}${ordem(params.get("order"))}${lim}${off}) t`;
        return { status: 200, corpo: JSON.parse(await comoQuem(email, sql)) };
      }
      if (metodo === "POST") {
        const linhas = Array.isArray(corpo) ? corpo : [corpo];
        if (!linhas.length) return { status: 201, corpo: ret ? [] : null };
        const cols = Object.keys(linhas[0]);
        if (linhas.some((l) => Object.keys(l).length !== cols.length || !cols.every((c) => c in l))) {
          return { status: 400, corpo: { code: "PGRST102", message: "All object keys must match", details: null, hint: null } };
        }
        const lista = cols.map(id).join(", ");
        let conflito = "";
        const oc = params.get("on_conflict");
        if (/resolution=ignore-duplicates/.test(prefer)) conflito = ` on conflict (${(oc || "id").split(",").map(id).join(", ")}) do nothing`;
        else if (/resolution=merge-duplicates/.test(prefer)) {
          conflito = ` on conflict (${(oc || "id").split(",").map(id).join(", ")}) do update set ${cols.map((c) => `${id(c)} = excluded.${id(c)}`).join(", ")}`;
        }
        const ins = `insert into public.${tabela} (${lista}) select ${lista} from json_populate_recordset(null::public.${tabela}, ${dolar(JSON.stringify(linhas))})${conflito}`;
        if (!ret) { await comoQuem(email, ins); return { status: 201, corpo: null }; }
        const sql = `with r as (${ins} returning ${sel === "*" ? "*" : sel}) select coalesce(json_agg(r), '[]'::json) from r`;
        return { status: 201, corpo: JSON.parse(await comoQuem(email, sql)) };
      }
      if (metodo === "PATCH") {
        const cols = Object.keys(corpo || {});
        if (!cols.length) return { status: 204, corpo: null };
        const sets = cols.map((c) => `${id(c)} = (json_populate_record(null::public.${tabela}, ${dolar(JSON.stringify(corpo))})).${id(c)}`).join(", ");
        const upd = `update public.${tabela} set ${sets}${filtros(params)}`;
        if (!ret) { await comoQuem(email, upd); return { status: 204, corpo: null }; }
        const sql = `with r as (${upd} returning ${sel === "*" ? "*" : sel}) select coalesce(json_agg(r), '[]'::json) from r`;
        return { status: 200, corpo: JSON.parse(await comoQuem(email, sql)) };
      }
      if (metodo === "DELETE") {
        const del = `delete from public.${tabela}${filtros(params)}`;
        if (!ret) { await comoQuem(email, del); return { status: 204, corpo: null }; }
        const sql = `with r as (${del} returning ${sel === "*" ? "*" : sel}) select coalesce(json_agg(r), '[]'::json) from r`;
        return { status: 200, corpo: JSON.parse(await comoQuem(email, sql)) };
      }
      return { status: 405, corpo: { message: "método não suportado" } };
    } catch (e) {
      const code = e.code || "XX000";
      const status = e.http || STATUS[code] || 400;
      return { status, corpo: { code, message: e.message, details: null, hint: null } };
    }
  }

  // ── o Storage do bucket `inspecoes`: a política decide pela linha em storage.objects (como no Supabase) ──
  const arquivos = new Map();          // caminho → { dados, tipo }
  async function storage({ metodo, caminho, email, dados, tipo, upsert }) {
    const nome = caminho.replace(/^inspecoes\//, "");
    try {
      if (metodo === "POST" || metodo === "PUT") {
        const tamanho = dados.length;
        if (!["image/jpeg", "application/pdf"].includes(tipo)) {
          return { status: 400, corpo: { statusCode: "415", error: "invalid_mime_type", message: `mime type ${tipo} is not supported` } };
        }
        if (tamanho > 15728640) return { status: 400, corpo: { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" } };
        const ja = await direto(`select count(*) from storage.objects where bucket_id = 'inspecoes' and name = ${lit(nome)}`);
        if (Number(ja) > 0 && upsert !== "true") return { status: 400, corpo: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } };
        if (Number(ja) > 0) return { status: 400, corpo: { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" } };
        await comoQuem(email, `insert into storage.objects (bucket_id, name) values ('inspecoes', ${lit(nome)})`);
        arquivos.set(nome, { dados, tipo });
        return { status: 200, corpo: { Key: "inspecoes/" + nome } };
      }
      if (metodo === "GET") {
        const n = await comoQuem(email, `select count(*) from storage.objects where bucket_id = 'inspecoes' and name = ${lit(nome)}`);
        const a = arquivos.get(nome);
        if (Number(n) === 0 || !a) return { status: 400, corpo: { statusCode: "404", error: "not_found", message: "Object not found" } };
        return { status: 200, bruto: a.dados, tipo: a.tipo };
      }
      if (metodo === "DELETE") {
        const r = await comoQuem(email, `with a as (delete from storage.objects where bucket_id = 'inspecoes' and name = ${lit(nome)} returning name) select count(*) from a`);
        if (Number(r) > 0) arquivos.delete(nome);
        return { status: 200, corpo: Number(r) > 0 ? [{ name: nome }] : [] };
      }
      return { status: 405, corpo: { message: "método não suportado" } };
    } catch (e) {
      // a recusa da política, como o Storage responde
      if (e.code === "42501") return { status: 400, corpo: { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" } };
      return { status: 400, corpo: { statusCode: "500", error: "internal", message: e.message } };
    }
  }

  /** Começo limpo: as inspeções de antes (e as apagadas) saem, o checklist de partida volta (o 09 semeia quando não
   *  há modelo) e a equipe do teste entra em `pessoas`. `sql09` é o 09 com o 10 e o 11 atrás. */
  async function zerar(equipe, sql09) {
    const pessoas = equipe.map((p) => `(${lit(p.email)}, ${lit(p.nome)}, ${lit(p.papel)}, ${p.os_makro ? "true" : "false"}, ${p.os_makro_atualiza ? "true" : "false"}, ${p.inspecoes_admin ? "true" : "false"})`).join(", ");
    const { err } = await rodar([
      // as do 11 (os arquivos de fora e as apagadas) só se o banco já tem: a lista sai do que existe
      "do $z$ declare t text; l text := ''; begin foreach t in array array['irregularidade_historico', 'inspecao_relatorios', " +
        "'inspecao_fotos', 'inspecao_irregularidades', 'inspecao_itens', 'irregularidade_comentarios', 'irregularidade_pecas', 'inspecao_revisoes', 'inspecao_anexos', 'inspecoes_apagadas', 'inspecoes', " +
        "'checklist_componentes', 'checklist_grupos', 'checklist_modelos'] loop if to_regclass('public.' || t) is not null then " +
        "l := l || case when l = '' then '' else ', ' end || 'public.' || t; end if; end loop; execute 'truncate ' || l; end $z$;",
      "delete from storage.objects where bucket_id = 'inspecoes';",
      "delete from public.pessoas;",
      `insert into public.pessoas (email, nome, papel, os_makro, os_makro_atualiza, inspecoes_admin) values ${pessoas};`,
      "alter sequence public.inspecao_numero_seq restart;",
    ].join("\n"));
    if (/ERROR/.test(err)) throw new Error("zerar o banco local: " + err);
    const r = await rodar(sql09);
    if (/ERROR/.test(r.err)) throw new Error("rodar o 09 no banco local: " + r.err.slice(0, 400));
    arquivos.clear();
  }

  return { rest, storage, zerar, rodar, direto, comoQuem, fechar: () => psql.kill() };
}
