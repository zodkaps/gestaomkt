#!/usr/bin/env bash
# Um Postgres local com as migrações do site, para o servidor de mentira testar as inspeções contra as regras de
# verdade (15/12/2026): o testes/supabase_falso.mjs, com PG_LOCAL apontando para o socket, manda para cá o que é do
# sql/09_inspecoes.sql, do sql/10_inspecao_livre.sql, do sql/11_inspecao_apagar_e_de_fora.sql e do
# sql/12_inspecao_pecas_e_revisao.sql (testes/postgrest_local.mjs). Nada aqui fala com o Supabase do projeto.
#
#     bash testes/banco_local.sh          # sobe (se já estiver de pé, só diz onde)
#     bash testes/banco_local.sh --novo   # apaga e sobe do zero
#     bash testes/banco_local.sh --parar
#
# Imprime a pasta do socket (o valor de PG_LOCAL).
set -euo pipefail

BIN=/usr/lib/postgresql/16/bin
D=${PGLOCAL:-/var/lib/postgresql/mkt-local}
AQUI=$(cd "$(dirname "$0")/.." && pwd)

[ -x "$BIN/initdb" ] || { echo "Postgres não instalado." >&2; exit 1; }

parar() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/dados stop -m immediate" >/dev/null 2>&1 || true; }
if [ "${1:-}" = "--parar" ]; then parar; exit 0; fi
# de pé de verdade (o pg_ctl confere o processo): depois de o aparelho reiniciar, o socket fica no disco sem ninguém atrás
if [ "${1:-}" != "--novo" ] && su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/dados status" >/dev/null 2>&1; then echo "$D/sock"; exit 0; fi

parar; rm -rf "$D"; mkdir -p "$D/dados" "$D/sock"; chown -R postgres:postgres "$D"
su postgres -s /bin/bash -c "$BIN/initdb -D $D/dados -U postgres --auth=trust -E UTF8" >/dev/null
su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/dados -o '-k $D/sock -c listen_addresses=' -l $D/pg.log start" >/dev/null
for i in $(seq 1 30); do [ -S "$D/sock/.s.PGSQL.5432" ] && break; sleep 0.2; done

P="psql -h $D/sock -U postgres -q -v ON_ERROR_STOP=1"
# o mínimo do Supabase que as migrações usam (o mesmo do testes/politicas.sh)
$P >/dev/null <<'SQL'
create role anon nologin;
create role authenticated nologin;
create schema if not exists auth;
create or replace function auth.email() returns text language sql stable as $$
  -- como o do Supabase: sem ninguém entrado (o SQL Editor), nulo — e não erro com a marca vazia
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'email', '')
$$;
grant usage on schema public to anon, authenticated;
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id bigserial primary key, bucket_id text, name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage, select on sequence storage.objects_id_seq to authenticated;
SQL
for f in 01_esquema 02_acesso 04_painel_os 06_painel_os_so_ver 07_consulta 08_tratativas 09_inspecoes 10_inspecao_livre 11_inspecao_apagar_e_de_fora 12_inspecao_pecas_e_revisao; do
  $P -f "$AQUI/sql/$f.sql" 2>&1 | grep -v NOTICE >&2 || true
done
echo "$D/sock"
