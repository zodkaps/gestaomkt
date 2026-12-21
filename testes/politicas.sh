#!/usr/bin/env bash
# Prova que o BANCO recusa o que a tela esconde.
#
#     bash testes/politicas.sh
#
# Sobe um Postgres de verdade, roda as duas migrações como elas serão rodadas
# no Supabase, e tenta sete coisas: três que têm de passar e quatro que têm de
# ser recusadas. Sem isto, "o limite virou parede" é só uma frase.
#
# O `auth.email()` daqui é o mesmo mecanismo do Supabase: lê o e-mail de
# `request.jwt.claims`, a variável de sessão que o PostgREST preenche a partir
# do token de quem chamou.
set -euo pipefail

BIN=/usr/lib/postgresql/16/bin
D=${PGTESTE:-/var/lib/postgresql/mkt-teste}
AQUI=$(cd "$(dirname "$0")/.." && pwd)

[ -x "$BIN/initdb" ] || { echo "Postgres não instalado — pulando."; exit 0; }

limpar() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/dados stop -m immediate" >/dev/null 2>&1 || true; }
trap limpar EXIT

limpar; rm -rf "$D"; mkdir -p "$D/dados" "$D/sock"; chown -R postgres:postgres "$D"
su postgres -s /bin/bash -c "$BIN/initdb -D $D/dados -U postgres --auth=trust -E UTF8" >/dev/null
su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/dados -o '-k $D/sock -c listen_addresses=' -l $D/pg.log start" >/dev/null
sleep 2

psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 <<'SQL'
-- o mínimo do Supabase que as políticas usam
create role anon nologin;
create role authenticated nologin;
create schema if not exists auth;
create or replace function auth.email() returns text language sql stable as $$
  -- como o do Supabase: sem ninguém entrado (o SQL Editor), nulo — e não erro com a marca vazia
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'email', '')
$$;
grant usage on schema public to anon, authenticated;
SQL

psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/01_esquema.sql" 2>&1 | grep -v NOTICE || true
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/02_acesso.sql"  2>&1 | grep -v NOTICE || true
echo "✓ as duas migrações rodam limpas"

# O 02 não semeia mais ninguém (e-mail de verdade não mora no repositório): a
# equipe do teste é cadastrada aqui, do jeito que se cadastra no painel.
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 <<'SQL'
insert into public.pessoas (email, nome, papel) values
  ('mateus@makroteste.com.br', 'Mateus', 'pcm'),
  ('pedro@makroteste.com.br',  'Pedro',  'operacao');
SQL

saida=$(psql -h "$D/sock" -U postgres -q -f "$AQUI/testes/politicas.sql" 2>&1)
echo "$saida" | grep -E "──|→ passou|→ não viu|→ VIU|ERROR" | sed -E 's/^(psql:.*)?ERROR:/   ✓ recusado:/'

# Rodar o 01 DEPOIS do 02 foi o que derrubou a parede no projeto de verdade: o
# 01 antigo recriava políticas abertas por cima. Agora tem de continuar fechado.
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/01_esquema.sql" 2>&1 | grep -v NOTICE || true
echo "── 10. Depois de rodar o 01 de novo, Pedro ainda não dá baixa — RECUSADO"
fora_de_ordem=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
begin;
  set local role authenticated;
  set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('t10','Pedro','concluida','atividade','A-0001');
rollback;
SQL
)
echo "$fora_de_ordem" | grep ERROR | sed 's/.*ERROR:/   ✓ recusado:/'

# O 03 solta quem ficou preso na confirmação de e-mail — mas só quem é da
# equipe. Uma conta qualquer, criada por alguém de fora, tem de continuar presa.
echo "── 11. O 03 solta a conta presa do Pedro, e não a de um estranho"
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 <<'SQL'
create table if not exists auth.users (email text primary key, email_confirmed_at timestamptz);
insert into auth.users values ('pedro@makroteste.com.br', null), ('ciclano@gmail.com', null);
SQL
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/03_liberar_acessos.sql" >/dev/null
soltas=$(psql -h "$D/sock" -U postgres -tA -c \
  "select string_agg(email || '=' || (email_confirmed_at is not null), ',' order by email) from auth.users")
echo "   $soltas"

# O 04 (painel de OS, 05/11/2026): o bucket privado do Storage. Ser PCM não
# basta — só quem tem a marca os_makro lê e grava; ninguém se dá a marca.
echo "── 12. Painel de OS: só quem tem a marca lê e grava o bucket privado"
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 <<'SQL'
-- o mínimo do Storage do Supabase que as políticas usam
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id bigserial primary key, bucket_id text, name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage, select on sequence storage.objects_id_seq to authenticated;
insert into public.pessoas (email, nome, papel) values ('lucas@makroteste.com.br', 'Lucas', 'pcm') on conflict do nothing;
SQL
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/04_painel_os.sql" 2>&1 | grep -v NOTICE || true; done
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -c "update public.pessoas set os_makro = true where nome = 'Mateus'"
# ver não é atualizar (06): o Mateus atualiza; o Lucas passa a só ver
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/06_painel_os_so_ver.sql" 2>&1 | grep -v NOTICE || true; done
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -c "update public.pessoas set os_makro = true where nome = 'Lucas'"
os=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
\set ON_ERROR_STOP off
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into storage.objects (bucket_id, name) values ('painel-os', 'atual.json.gz');
  select '   → os: Mateus gravou'; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select '   → os: Mateus viu ' || count(*) from storage.objects where bucket_id = 'painel-os';
  select '   → os: Mateus ve_os ' || public.ve_os();
  select '   → os: Mateus atualiza_os ' || public.atualiza_os(); commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  select '   → os: Lucas viu ' || count(*) from storage.objects where bucket_id = 'painel-os';
  select '   → os: Lucas ve_os ' || public.ve_os();
  select '   → os: Lucas atualiza_os ' || public.atualiza_os();
  with t as (update storage.objects set name = 'trocado.json.gz' where bucket_id = 'painel-os' returning 1) select '   → os: Lucas trocou ' || count(*) from t;
  with a as (delete from storage.objects where bucket_id = 'painel-os' returning 1) select '   → os: Lucas apagou ' || count(*) from a; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select '   → os: Pedro viu ' || count(*) from storage.objects where bucket_id = 'painel-os'; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into storage.objects (bucket_id, name) values ('painel-os', 'lucas.json.gz'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  insert into storage.objects (bucket_id, name) values ('painel-os', 'pedro.json.gz'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  update public.pessoas set os_makro_atualiza = true where nome = 'Lucas'; rollback;
begin; set local role anon;
  select count(*) from storage.objects; rollback;
begin; set local role anon;
  select public.ve_os(); rollback;
begin; set local role anon;
  select public.atualiza_os(); rollback;
select '   → os: bucket público? ' || public from storage.buckets where id = 'painel-os';
SQL
)
echo "$os" | grep -E "→ os:|ERROR" | sed -E 's/^(psql:.*)?ERROR:/   ✓ recusado:/'
os_ok=$(echo "$os" | grep -cE "Mateus gravou|Mateus viu 1|Mateus ve_os true|Mateus atualiza_os true|Lucas viu 1|Lucas ve_os true|Lucas atualiza_os false|Lucas trocou 0|Lucas apagou 0|Pedro viu 0|público\? false" || true)
os_rec=$(echo "$os" | grep -c "ERROR" || true)
echo "   $os_ok de 11 conferências do painel de OS · $os_rec de 6 proibidas recusadas"
[ "$os_ok" = "11" ] && [ "$os_rec" = "6" ] || { echo "FALHOU: o painel de OS não está fechado como devia"; exit 1; }

# O 07 (19/11/2026): o papel de consulta — não lança nada, não lê a fita nem a equipe (só a própria linha) e,
# com a marca, vê o painel de OS sem atualizar. O PCM e a operação continuam lendo como antes.
echo "── 13. Consulta: só vê o painel de OS"
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/07_consulta.sql" 2>&1 | grep -v NOTICE || true; done
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -c \
  "insert into public.pessoas (email, nome, papel, os_makro) values ('visitante@makroteste.com.br', 'Visitante', 'consulta', true)"
co=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
\set ON_ERROR_STOP off
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  select '   → consulta: viu eventos ' || count(*) from eventos;
  select '   → consulta: viu pessoas ' || count(*) from pessoas;
  select '   → consulta: ve_os ' || public.ve_os();
  select '   → consulta: atualiza_os ' || public.atualiza_os();
  select '   → consulta: viu o painel ' || count(*) from storage.objects where bucket_id = 'painel-os'; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('c1','Visitante','mov_chegou','movimentacao','M-0001'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('c2','Visitante','prev_disponivel','preventiva','P-0001'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('c3','Visitante','concluida','atividade','A-0001'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  insert into storage.objects (bucket_id, name) values ('painel-os', 'visitante.json.gz'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  update public.pessoas set papel = 'pcm' where nome = 'Visitante'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select '   → consulta: Pedro ainda viu eventos ' || (count(*) > 0) from eventos;
  select '   → consulta: Pedro ainda viu pessoas ' || (count(*) > 1) from pessoas; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"beltrano.teste@gmail.com"}';
  select '   → consulta: sem papel viu ' || ((select count(*) from eventos) + (select count(*) from pessoas)); commit;
SQL
)
# rodar o 02 de novo, depois do 07, não pode reabrir a leitura da fita para a consulta
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/02_acesso.sql" 2>&1 | grep -v NOTICE || true
co2=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  select '   → consulta: depois do 02 de novo, viu eventos ' || count(*) from eventos; commit;
SQL
)
echo "$co$co2" | grep -E "→ consulta:|ERROR" | sed -E 's/^(psql:.*)?ERROR:/   ✓ recusado:/'
co_ok=$(echo "$co$co2" | grep -cE "viu eventos 0|viu pessoas 1|consulta: ve_os true|consulta: atualiza_os false|viu o painel 1|Pedro ainda viu eventos true|Pedro ainda viu pessoas true|sem papel viu 0" || true)
co_rec=$(echo "$co" | grep -c "ERROR" || true)
echo "   $co_ok de 9 conferências da consulta · $co_rec de 5 proibidas recusadas"
[ "$co_ok" = "9" ] && [ "$co_rec" = "5" ] || { echo "FALHOU: a consulta não está fechada como devia"; exit 1; }

# O 08 (26/11/2026): as tratativas de OS do painel. Pede quem é do PCM e vê o painel (Lucas); confirma, recusa (com
# o motivo) e reabre quem atualiza o painel (Mateus). A operação, a consulta e o PCM sem a marca não lançam tratativa;
# o resto da política continua igual. E rodar o 02 de novo tira as tratativas até rodar o 08 depois dele.
echo "── 14. Tratativas de OS: o supervisor pede, quem atualiza o painel trata"
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/08_tratativas.sql" 2>&1 | grep -v NOTICE || true; done
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -c \
  "insert into public.pessoas (email, nome, papel) values ('joana@makroteste.com.br', 'Joana', 'pcm')"
tr=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
\set ON_ERROR_STOP off
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo,dados) values ('trat-t1','Lucas','trat_pedida','tratativa','T-1','{"os":"100001","acao":"finalizar"}');
  select '   → trat: Lucas pediu'; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-t2','Lucas','trat_cancelada','tratativa','T-1');
  select '   → trat: Lucas cancelou'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo,motivo) values ('trat-t3','Mateus','trat_feita','tratativa','T-1','');
  select '   → trat: Mateus confirmou'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo,motivo) values ('trat-t4','Mateus','trat_recusada','tratativa','T-1','Já está programada no Protheus');
  select '   → trat: Mateus recusou com motivo'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-t5','Mateus','trat_reaberta','tratativa','T-1');
  select '   → trat: Mateus reabriu'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-t6','Mateus','trat_pedida','tratativa','T-2');
  select '   → trat: Mateus também pediu'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-t7','Mateus','concluida','atividade','A-0001');
  select '   → trat: Mateus ainda dá baixa em atividade'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-t8','Pedro','mov_chegou','movimentacao','M-0001');
  select '   → trat: Pedro ainda conclui movimentação'; rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-x1','Lucas','trat_feita','tratativa','T-1'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo,motivo) values ('trat-x2','Lucas','trat_recusada','tratativa','T-1','não'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo,motivo) values ('trat-x3','Mateus','trat_recusada','tratativa','T-1','   '); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-x4','Pedro','trat_pedida','tratativa','T-3'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-x5','Visitante','trat_pedida','tratativa','T-4'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"joana@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-x6','Joana','trat_pedida','tratativa','T-5'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-x7','Lucas','trat_pedida','outra','T-6'); rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-x8','Mateus','trat_pedida','tratativa','T-7'); rollback;
SQL
)
# o 02 de novo, sozinho, refaz a política sem as tratativas; o 08 depois dele as devolve
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/02_acesso.sql" 2>&1 | grep -v NOTICE || true
tr2=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
\set ON_ERROR_STOP off
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-y1','Lucas','trat_pedida','tratativa','T-8'); rollback;
SQL
)
psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/08_tratativas.sql" 2>&1 | grep -v NOTICE || true
tr3=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  insert into eventos (id,autor,tipo,alvo_tipo,alvo) values ('trat-y2','Lucas','trat_pedida','tratativa','T-9');
  select '   → trat: com o 08 de novo, Lucas pede'; rollback;
SQL
)
printf "%s\n%s\n%s\n" "$tr" "$tr2" "$tr3" | grep -E "→ trat:|ERROR" | sed -E 's/^(psql:.*)?ERROR:/   ✓ recusado:/'
tr_ok=$(printf "%s\n%s\n" "$tr" "$tr3" | grep -c "→ trat:" || true)
tr_rec=$(printf "%s\n%s\n" "$tr" "$tr2" | grep -c "ERROR" || true)
echo "   $tr_ok de 9 permitidas das tratativas · $tr_rec de 9 proibidas recusadas"
[ "$tr_ok" = "9" ] && [ "$tr_rec" = "9" ] || { echo "FALHOU: as tratativas não estão fechadas como deviam"; exit 1; }

# O 09 (15/12/2026): as inspeções de frota, em tabelas próprias. O inspetor abre, preenche e conclui as próprias; o
# PCM trata as irregularidades; a marca inspecoes_admin cuida do checklist; a operação e a consulta não veem. O banco
# recusa concluir com obrigatório sem resposta e trava a inspeção concluída. Roda duas vezes (pode rodar de novo).
echo "── 15. Inspeções: o inspetor preenche e conclui, o PCM trata, o banco trava o resto"
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/09_inspecoes.sql" 2>&1 | grep -v NOTICE || true; done
insp=$(psql -h "$D/sock" -U postgres -q -f "$AQUI/testes/inspecoes.sql" 2>&1)
# rodar o 07, o 02 e o próprio 09 de novo, com inspetor e inspeção gravados, não pode falhar nem abrir nada
for f in 07_consulta 02_acesso 08_tratativas 09_inspecoes; do
  psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/$f.sql" 2>&1 | grep -v NOTICE || true
done
insp2=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('depois do 07, do 02 e do 09 de novo, o Igor continua inspetor', public.ve_inspecoes());
  select teste.confere('e continua sem ler a fita', (select count(*) = 0 from eventos));
  select teste.confere('o checklist não duplicou (19 grupos, 1 modelo)',
    (select count(*) = 19 from checklist_grupos) and (select count(*) = 1 from checklist_modelos));
  select teste.confere('a inspeção concluída continua lá, com o número',
    (select count(*) = 1 from inspecoes where numero is not null and situacao = 'concluida'));
commit;
SQL
)
printf "%s\n%s\n" "$insp" "$insp2" | grep -E "→ insp" | sed -E 's/^(psql:[^ ]+ )?NOTICE: +/   /'
insp_ok=$(printf "%s\n%s\n" "$insp" "$insp2" | grep -c "→ insp ok" || true)
insp_falhou=$(printf "%s\n%s\n" "$insp" "$insp2" | grep -c "→ insp FALHOU" || true)
insp_erro=$(printf "%s\n%s\n" "$insp" "$insp2" | grep -c "ERROR" || true)
echo "   $insp_ok de 103 conferências das inspeções · $insp_falhou falharam · $insp_erro erros soltos"
[ "$insp_ok" = "103" ] && [ "$insp_falhou" = "0" ] && [ "$insp_erro" = "0" ] || { echo "FALHOU: as inspeções não estão fechadas como deviam"; exit 1; }

# O 10 (15/12/2026): a inspeção livre, o checklist como referência e o vínculo com a programação do mês. Roda por cima
# do que o 15 deixou (as inspeções "antigas", com o 09): guarda a marca delas, aplica o 10 duas vezes e confere que o
# antigo ficou igual e o novo funciona; depois roda o 09 e o 10 de novo (o 10 refaz o que o 09 desfaz).
echo "── 16. Inspeções, segunda etapa: a livre, o checklist como referência, a programação"
i10a=$(psql -h "$D/sock" -U postgres -q -v antes=1 -f "$AQUI/testes/inspecoes_10.sql" 2>&1)
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/10_inspecao_livre.sql" 2>&1 | grep -v NOTICE || true; done
i10=$(psql -h "$D/sock" -U postgres -q -f "$AQUI/testes/inspecoes_10.sql" 2>&1)
for f in 09_inspecoes 10_inspecao_livre; do
  psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/$f.sql" 2>&1 | grep -v NOTICE || true
done
i10b=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
select teste.confere('depois do 09 e do 10 de novo: o antigo continua igual',
  (select bool_and(a.h = d.h) from teste.antes_10 a join teste.marca_inspecoes() d using (k)));
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('e o registro livre continua aceito',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo) values ('99999999-0000-4000-8000-000000000021', 'T-101', 'Igor', 'Igor', '2026-12-15', 'livre')$c$, 1);
  select teste.passa('um registro', $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado) values ('99999999-0000-4000-8000-000000000021', 'Motor', 'Correia', 'ok')$c$, 1);
  select teste.passa('e conclui sem checklist', $c$update inspecoes set situacao = 'concluida' where id = '99999999-0000-4000-8000-000000000021'$c$, 1);
  select teste.confere('a fila do PCM continua com as fotos do registro',
    (select fotos = 2 from irregularidades_pcm where id = 'e0000000-0000-4000-8000-000000000001'));
commit;
SQL
)
printf "%s\n%s\n%s\n" "$i10a" "$i10" "$i10b" | grep -E "→ insp|ERROR" | sed -E 's/^(psql:[^ ]+ )?NOTICE: +/   /'
i10_ok=$(printf "%s\n%s\n%s\n" "$i10a" "$i10" "$i10b" | grep -c "→ insp ok" || true)
i10_falhou=$(printf "%s\n%s\n%s\n" "$i10a" "$i10" "$i10b" | grep -c "→ insp FALHOU" || true)
i10_erro=$(printf "%s\n%s\n%s\n" "$i10a" "$i10" "$i10b" | grep -c "ERROR" || true)
echo "   $i10_ok de 116 conferências da segunda etapa · $i10_falhou falharam · $i10_erro erros soltos"
[ "$i10_ok" = "116" ] && [ "$i10_falhou" = "0" ] && [ "$i10_erro" = "0" ] || { echo "FALHOU: a segunda etapa das inspeções não está como devia"; exit 1; }

# O 11 (16/12/2026): apagar (só o PCM, de vez, com a linha do porquê; a baixa desfeita com um reaberta) e a inspeção
# feita fora do sistema, com os arquivos dela. Roda por cima do que o 16 deixou: guarda a marca de tudo, aplica o 11
# duas vezes, confere que nada mudou e que o novo funciona; depois roda o 09, o 10 e o 11 de novo e apaga mais uma.
echo "── 17. Inspeções, terceira etapa: apagar e a feita fora do sistema"
i11a=$(psql -h "$D/sock" -U postgres -q -v antes=1 -f "$AQUI/testes/inspecoes_11.sql" 2>&1)
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/11_inspecao_apagar_e_de_fora.sql" 2>&1 | grep -v NOTICE || true; done
i11=$(psql -h "$D/sock" -U postgres -q -f "$AQUI/testes/inspecoes_11.sql" 2>&1)
for f in 09_inspecoes 10_inspecao_livre 11_inspecao_apagar_e_de_fora; do
  psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/$f.sql" 2>&1 | grep -v NOTICE || true
done
i11b=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
select teste.confere('depois do 09, do 10 e do 11 de novo: as apagadas continuam lá', (select count(*) = 7 from public.inspecoes_apagadas));
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('e apagar continua passando pelos gatilhos (a feita fora do Igor, sem programação)',
    (select (r->>'baixa') = 'sem' from public.apagar_inspecao('a1100000-0000-4000-8000-000000000006', 'Teste depois de rodar de novo.') r));
  select teste.confere('ela saiu', (select count(*) = 0 from public.inspecoes where id = 'a1100000-0000-4000-8000-000000000006'));
  select teste.confere('a inspeção concluída do site continua sem mudar pela tabela',
    (select count(*) = 1 from public.inspecoes where id = 'a1100000-0000-4000-8000-000000000008' and situacao = 'concluida'));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa('o registro da concluída continua sem sair pela tabela',
    $c$delete from inspecao_itens where inspecao_id = 'a1100000-0000-4000-8000-000000000008'$c$);
  select teste.confere('e o inspetor continua registrando a feita fora dele',
    (select (r->>'situacao') = 'concluida' and (r->>'inspetor') = 'Igor'
       from public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000010', 'T-404', '2026-12-03', 'Outro', '', 'P-INSP-11') r));
commit;
SQL
)
printf "%s\n%s\n%s\n" "$i11a" "$i11" "$i11b" | grep -E "→ insp|ERROR" | sed -E 's/^(psql:[^ ]+ )?NOTICE: +/   /'
i11_ok=$(printf "%s\n%s\n%s\n" "$i11a" "$i11" "$i11b" | grep -c "→ insp ok" || true)
i11_falhou=$(printf "%s\n%s\n%s\n" "$i11a" "$i11" "$i11b" | grep -c "→ insp FALHOU" || true)
i11_erro=$(printf "%s\n%s\n%s\n" "$i11a" "$i11" "$i11b" | grep -c "ERROR" || true)
echo "   $i11_ok de 108 conferências da terceira etapa · $i11_falhou falharam · $i11_erro erros soltos"
[ "$i11_ok" = "108" ] && [ "$i11_falhou" = "0" ] && [ "$i11_erro" = "0" ] || { echo "FALHOU: a terceira etapa das inspeções não está como devia"; exit 1; }

# O 12 (16/12/2026): a livre só com irregularidades (conclui sem registro), a peça, a revisão da inspeção concluída
# (de quem fez e do PCM, tudo ou nada, com o histórico e a versão nova do relatório) e o acompanhamento com a conversa.
# Roda por cima do que o 17 deixou: guarda a marca de tudo, aplica o 12 duas vezes, confere que nada mudou e que o
# novo funciona; depois roda o 09, o 10, o 11 e o 12 de novo e confere que o que o 12 trouxe continua no lugar.
echo "── 18. Inspeções, quarta etapa: a livre só com irregularidades, a peça, a revisão e o acompanhamento"
i12a=$(psql -h "$D/sock" -U postgres -q -v antes=1 -f "$AQUI/testes/inspecoes_12.sql" 2>&1)
for vez in 1 2; do psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/12_inspecao_pecas_e_revisao.sql" 2>&1 | grep -v NOTICE || true; done
i12=$(psql -h "$D/sock" -U postgres -q -f "$AQUI/testes/inspecoes_12.sql" 2>&1)
for f in 09_inspecoes 10_inspecao_livre 11_inspecao_apagar_e_de_fora 12_inspecao_pecas_e_revisao; do
  psql -h "$D/sock" -U postgres -q -v ON_ERROR_STOP=1 -f "$AQUI/sql/$f.sql" 2>&1 | grep -v NOTICE || true
done
i12b=$(psql -h "$D/sock" -U postgres -q 2>&1 <<'SQL'
select teste.confere('depois do 09, do 10, do 11 e do 12 de novo: o banco diz que é o 12', (select (public.insp_recursos()->>'versao') = '12'));
select teste.confere('as duas revisões da Iara continuam lá',
  (select revisao = 2 from public.inspecoes where id = 'c1200000-0000-4000-8000-000000000002')
  and (select count(*) = 2 from public.inspecao_revisoes where inspecao_id = 'c1200000-0000-4000-8000-000000000002'));
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.confere('e a revisão continua passando pelos gatilhos (a peça que faltava)',
    (select (r->>'numero') = '3'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000002', 'c1205000-0000-4000-8000-000000000010', 2,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000003","precisa_peca":true}],
         "pecas":[{"id":"c1204000-0000-4000-8000-000000000010","irregularidade_id":"c1202000-0000-4000-8000-000000000003","descricao":"Lente da lanterna"}]}') r));
  select teste.recusa('a concluída continua sem mudar pela tabela',
    $c$update inspecao_irregularidades set descricao = 'outra' where id = 'c1202000-0000-4000-8000-000000000003'$c$);
  select teste.recusa('e o inspetor continua sem tratar',
    $c$update inspecao_irregularidades set situacao = 'concluida' where id = 'c1202000-0000-4000-8000-000000000003'$c$);
commit;
SQL
)
printf "%s\n%s\n%s\n" "$i12a" "$i12" "$i12b" | grep -E "→ insp|ERROR" | sed -E 's/^(psql:[^ ]+ )?NOTICE: +/   /'
i12_ok=$(printf "%s\n%s\n%s\n" "$i12a" "$i12" "$i12b" | grep -c "→ insp ok" || true)
i12_falhou=$(printf "%s\n%s\n%s\n" "$i12a" "$i12" "$i12b" | grep -c "→ insp FALHOU" || true)
i12_erro=$(printf "%s\n%s\n%s\n" "$i12a" "$i12" "$i12b" | grep -c "ERROR" || true)
echo "   $i12_ok de 136 conferências da quarta etapa · $i12_falhou falharam · $i12_erro erros soltos"
[ "$i12_ok" = "136" ] && [ "$i12_falhou" = "0" ] && [ "$i12_erro" = "0" ] || { echo "FALHOU: a quarta etapa das inspeções não está como devia"; exit 1; }

passou=$(echo "$saida" | grep -c "→ passou" || true)
recusado=$(( $(echo "$saida" | grep -c "ERROR" || true) + $(echo "$fora_de_ordem" | grep -c "ERROR" || true) ))
vazio=$(echo "$saida" | grep -c "→ não viu nada" || true)
echo
echo "$passou de 6 permitidas passaram · $recusado de 13 proibidas foram recusadas · $vazio de 1 conta sem papel não viu nada"
[ "$passou" = "6" ] && [ "$recusado" = "13" ] && [ "$vazio" = "1" ] || { echo "FALHOU"; exit 1; }
[ "$soltas" = "ciclano@gmail.com=false,pedro@makroteste.com.br=true" ] || { echo "FALHOU: o 03 soltou errado"; exit 1; }
echo "tudo como projetado"
