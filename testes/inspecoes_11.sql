-- A terceira etapa das inspeções (sql/11_inspecao_apagar_e_de_fora.sql) contra um Postgres de verdade, por cima do
-- que o testes/inspecoes.sql (o 09) e o testes/inspecoes_10.sql (o 10) deixaram gravado.
--
-- Roda em duas vezes, pelo testes/politicas.sh:
--   psql -v antes=1 -f testes/inspecoes_11.sql     ANTES do 11: guarda a marca de tudo (teste.antes_11)
--   psql -f testes/inspecoes_11.sql                 DEPOIS do 11: o que existia ficou igual; a feita fora, os arquivos
--                                                   de fora e apagar
-- Cada conferência escreve "→ insp ok: …" ou "→ insp FALHOU: …" (as ajudas `teste.*` são do testes/inspecoes.sql).
-- Dado inventado: frotas T-*, pessoas de teste, a programação P-*.

-- a marca de tudo: as tabelas das inspeções, a fita, as duas listas e os arquivos do bucket (a coluna nova da lista
-- fica de fora da conta)
create or replace function teste.marca_tudo() returns table (k text, h text)
language sql as $$
  select 'inspecoes', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecoes x
  union all
  select 'registros', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecao_itens x
  union all
  select 'irregularidades', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecao_irregularidades x
  union all
  select 'fotos', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecao_fotos x
  union all
  select 'relatorios', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecao_relatorios x
  union all
  select 'historico', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.irregularidade_historico x
  union all
  select 'fita', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.seq), '')) from public.eventos x
  union all
  select 'resumo', md5(coalesce(string_agg((to_jsonb(x) - 'anexos')::text, ',' order by x.id), '')) from public.inspecoes_resumo x
  union all
  select 'fila do pcm', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.irregularidades_pcm x
  union all
  select 'arquivos', md5(coalesce(string_agg(x.name, ',' order by x.name), '')) from storage.objects x where x.bucket_id = 'inspecoes'
$$;

\if :{?antes}
drop table if exists teste.antes_11;
create table teste.antes_11 as select * from teste.marca_tudo();
do $$ begin raise notice '→ insp ok: a marca de tudo antes do 11 está guardada (% inspeções)', (select count(*) from public.inspecoes); end $$;
\quit
\endif

\set ON_ERROR_STOP off
\echo '── 17. Inspeções, terceira etapa: apagar e a inspeção feita fora do sistema'

-- ── o que já existia ficou igual ───────────────────────────────────────────
select teste.confere('antes igual: ' || a.k, a.h = d.h) from teste.antes_11 a join teste.marca_tudo() d using (k);

-- a programação de dezembro para este teste, na fita (como a aba Preventivas lança)
insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados, motivo) values
  ('p11-1', 'Mateus', 'criada', 'preventiva', 'P-INSP-11', '{"frota":"T-404","mes":"Dez-26","inspecao":true}', ''),
  ('p11-2', 'Mateus', 'criada', 'preventiva', 'P-INSP-12', '{"frota":"T-505","mes":"Dez-26","inspecao":true}', '');
insert into public.pessoas (email, nome, papel) values ('lia@makroteste.com.br', 'Lia', 'pcm')
on conflict (email) do update set papel = excluded.papel;

-- ── a feita fora do sistema: o inspetor registra a dele ────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('o inspetor registra a feita fora (P-INSP-11): nasce concluída, com número, no nome dele',
    (select (r->>'situacao') = 'concluida' and (r->>'origem') = 'importada' and (r->>'numero') like 'INS-%'
            and (r->>'inspetor') = 'Igor' and (r->>'registrada_por') = 'Igor' and (r->>'programacao_mes') = 'Dez-26'
            and (r->>'data') = '2026-12-05' and (r->>'obs_gerais') = 'Feita antes do sistema; relatório em PDF.'
       from public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000001', 'T-404', '2026-12-05',
              'Outro Nome', ' Feita antes do sistema; relatório em PDF. ', 'P-INSP-11') r));
  select teste.confere('pedir de novo (a resposta se perdeu) devolve a mesma, sem outra',
    (select (r->>'numero') = (select numero from inspecoes where id = 'a1100000-0000-4000-8000-000000000001')
       from public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000001', 'T-404', '2026-12-05', '', '', 'P-INSP-11') r)
    and (select count(*) = 1 from inspecoes where programacao_id = 'P-INSP-11'));
  select teste.recusa_com('a mesma programação de novo, não',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-404', '2026-12-06', '', '', 'P-INSP-11')$c$,
    'já tem uma inspeção');
  select teste.recusa_com('data depois de hoje, não',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-505', current_date + 3, '', '', 'P-INSP-12')$c$,
    'depois de hoje');
  select teste.recusa_com('sem a data, não',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-505', null, '', '', 'P-INSP-12')$c$,
    'Falta a data');
  select teste.recusa_com('sem a frota, não',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', ' ', '2026-12-05', '', '', null)$c$,
    'Falta a frota');
  select teste.recusa_com('a programação de outra frota, não',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-101', '2026-12-05', '', '', 'P-INSP-12')$c$,
    'é da frota');
  select teste.recusa('concluída, a feita fora também não muda',
    $c$update inspecoes set obs_gerais = 'mudei', data = '2026-12-01' where id = 'a1100000-0000-4000-8000-000000000001'$c$);
  select teste.confere('a lista mostra a feita fora sem registro nenhum',
    (select origem = 'importada' and registros = 0 and irr_checklist + irr_adicionais = 0 and anexos = 0 and relatorio_versao is null
       from inspecoes_resumo where id = 'a1100000-0000-4000-8000-000000000001'));
  -- pela tabela, como o site antigo não fazia: o inspetor abre a dele (o nome dele, não o escrito)
  select teste.passa('pela tabela, o inspetor abre uma feita fora (não é mais só do PCM)',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, origem, modo)
       values ('a1100000-0000-4000-8000-000000000006', 'T-202', 'Fulano do PDF', 'Igor', '2026-11-20', 'importada', 'livre')$c$, 1);
  select teste.confere('no nome dele', (select inspetor = 'Igor' and situacao = 'rascunho' from inspecoes where id = 'a1100000-0000-4000-8000-000000000006'));
  select teste.confere('e a função termina de registrar (conclui sem registro: é a feita fora)',
    (select (r->>'situacao') = 'concluida' and (r->>'numero') like 'INS-%'
       from public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000006', 'T-202', '2026-11-20') r));
commit;

select teste.confere('a baixa da P-INSP-11: no dia em que foi feita, assinada por quem registrou, marcada de fora',
  (select count(*) = 1 from public.eventos e
    where e.id = 'insp-a1100000-0000-4000-8000-000000000001' and e.alvo = 'P-INSP-11' and e.tipo = 'prev_realizada'
      and e.origem = 'inspecao' and e.autor = 'Igor' and e.dados->>'em' = '2026-12-05' and (e.dados->>'de_fora')::boolean
      and e.dados->>'inspecao_numero' = (select numero from public.inspecoes where id = 'a1100000-0000-4000-8000-000000000001')));
select teste.confere('o item ficou realizado na conta do plano', (select realizada from public.insp_programacao_item('P-INSP-11')));
select teste.confere('a que não é programada não lançou nada na fita',
  (select count(*) = 0 from public.eventos where id = 'insp-a1100000-0000-4000-8000-000000000006'));

-- ── o PCM registra a de outra pessoa; quem não vê as inspeções não registra ─
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('o PCM registra a feita fora por outra pessoa (escreve quem fez)',
    (select (r->>'inspetor') = 'Inspetor de fora' and (r->>'registrada_por') = 'Mateus' and (r->>'situacao') = 'concluida'
       from public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000003', 'T-505', '2026-12-04', 'Inspetor de fora', '',
              'P-INSP-12') r));
commit;
select teste.confere('a baixa da P-INSP-12 assinada pelo PCM (quem registrou), no dia feito',
  (select autor = 'Mateus' and dados->>'em' = '2026-12-04' from public.eventos where id = 'insp-a1100000-0000-4000-8000-000000000003'));
begin; set local role authenticated; set local request.jwt.claims = '{"email":"carla@makroteste.com.br"}';
  select teste.recusa_com('a consulta não registra',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-505', '2026-12-04')$c$, 'é do PCM e dos inspetores');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select teste.recusa_com('nem a operação',
    $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-505', '2026-12-04')$c$, 'é do PCM e dos inspetores');
commit;
begin; set local role anon; set local request.jwt.claims = '{}';
  select teste.recusa_com('sem entrar, nem a função', $c$select public.registrar_inspecao_de_fora('a1100000-0000-4000-8000-000000000009', 'T-505', '2026-12-04')$c$,
    'permission denied');
commit;

-- ── os arquivos de fora ────────────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o inspetor anexa o PDF na feita fora dele',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000001', 'a1100000-0000-4000-8000-000000000001', 'application/pdf', ' relatorio.pdf ', 120000, 'Igor')$c$, 1);
  select teste.confere('o caminho é o banco que monta, na pasta da inspeção',
    (select caminho = 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000001.pdf' and nome = 'relatorio.pdf'
            and autor = 'Igor' from inspecao_anexos where id = 'b1100000-0000-4000-8000-000000000001'));
  select teste.passa('e o arquivo no bucket, na pasta dela',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000001.pdf')$c$, 1);
  select teste.passa('uma foto também (JPEG)',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000002', 'a1100000-0000-4000-8000-000000000001', 'image/jpeg', 'foto.jpg', 300000, 'Igor')$c$, 1);
  select teste.passa('e a foto no bucket',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000002.jpg')$c$, 1);
  select teste.recusa('no bucket, o nome tem de ser o id do arquivo',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'anexos/a1100000-0000-4000-8000-000000000001/qualquer.pdf')$c$);
  select teste.recusa('nem subpasta',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000009.pdf/x')$c$);
  select teste.recusa('outro tipo de arquivo, não',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000009', 'a1100000-0000-4000-8000-000000000001', 'image/png', 'x.png', 10, 'Igor')$c$);
  select teste.recusa_com('na inspeção do site, não (arquivo de fora é da feita fora)',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000009', '66666666-6666-4666-8666-666666666666', 'application/pdf', 'x.pdf', 10, 'Igor')$c$,
    'feita fora');
  select teste.recusa('nem no bucket da inspeção do site',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'anexos/66666666-6666-4666-8666-666666666666/b1100000-0000-4000-8000-000000000009.pdf')$c$);
  select teste.recusa('na feita fora registrada pelo PCM, o inspetor não anexa',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000009', 'a1100000-0000-4000-8000-000000000003', 'application/pdf', 'x.pdf', 10, 'Igor')$c$);
  select teste.confere('a lista conta os arquivos (e continua sem registro)',
    (select anexos = 2 and registros = 0 from inspecoes_resumo where id = 'a1100000-0000-4000-8000-000000000001'));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.confere('a outra inspetora vê a feita fora e os arquivos dela',
    (select count(*) = 2 from inspecao_anexos where inspecao_id = 'a1100000-0000-4000-8000-000000000001'));
  select teste.recusa('mas não tira o arquivo do Igor', $c$delete from inspecao_anexos where id = 'b1100000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('nem do bucket',
    $c$delete from storage.objects where name = 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000001.pdf'$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.passa('o PCM anexa na feita fora de outra pessoa',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000003', 'a1100000-0000-4000-8000-000000000001', 'application/pdf', 'outro.pdf', 5000, 'Mateus')$c$, 1);
  select teste.passa('e tira', $c$delete from inspecao_anexos where id = 'b1100000-0000-4000-8000-000000000003'$c$, 1);
  select teste.passa('o PCM anexa na feita fora dele',
    $c$insert into inspecao_anexos (id, inspecao_id, tipo, nome, bytes, autor)
       values ('b1100000-0000-4000-8000-000000000004', 'a1100000-0000-4000-8000-000000000003', 'application/pdf', 'ficha.pdf', 5000, 'Mateus')$c$, 1);
  select teste.passa('e o arquivo no bucket',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'anexos/a1100000-0000-4000-8000-000000000003/b1100000-0000-4000-8000-000000000004.pdf')$c$, 1);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o inspetor tira a foto da feita fora dele',
    $c$delete from inspecao_anexos where id = 'b1100000-0000-4000-8000-000000000002'$c$, 1);
  select teste.passa('e do bucket',
    $c$delete from storage.objects where name = 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000002.jpg'$c$, 1);
commit;

-- ── a inspeção do site continua igual ──────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('a inspetora abre uma livre no site',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo)
       values ('a1100000-0000-4000-8000-000000000007', 'T-202', 'Iara', 'Iara', '2026-12-16', 'livre')$c$, 1);
  select teste.recusa_com('e continua sem concluir sem registro (só a feita fora conclui assim)',
    $c$update inspecoes set situacao = 'concluida' where id = 'a1100000-0000-4000-8000-000000000007'$c$, 'nenhum registro');
  select teste.passa('descarta', $c$update inspecoes set situacao = 'descartada' where id = 'a1100000-0000-4000-8000-000000000007'$c$, 1);
commit;

-- ── apagar: só o PCM ───────────────────────────────────────────────────────
-- arquivos soltos da inspeção programada (o bucket guarda o que a tabela não lembra: a função lista do bucket)
insert into storage.objects (bucket_id, name) values
  ('inspecoes', 'fotos/99999999-0000-4000-8000-000000000011/f0000000-0000-4000-8000-0000000000aa.jpg'),
  ('inspecoes', 'relatorios/99999999-0000-4000-8000-000000000011/INS-teste-v1.pdf');

begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa_com('o inspetor não apaga', $c$select public.apagar_inspecao('99999999-0000-4000-8000-000000000011', 'teste de apagar')$c$, 'é do PCM');
  select teste.recusa('nem pela tabela (não há política de apagar)', $c$delete from inspecoes where id = '99999999-0000-4000-8000-000000000011'$c$);
  select teste.recusa('nem escreve na lista das apagadas',
    $c$insert into inspecoes_apagadas (id, frota, motivo, apagada_por) values ('99999999-0000-4000-8000-000000000011', 'x', 'xxx', 'Igor')$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"ninguem@makroteste.com.br"}';
  select teste.recusa_com('conta sem papel (fora da equipe) não apaga',
    $c$select public.apagar_inspecao('99999999-0000-4000-8000-000000000011', 'teste de apagar')$c$, 'é do PCM');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"carla@makroteste.com.br"}';
  select teste.recusa_com('a consulta não apaga', $c$select public.apagar_inspecao('99999999-0000-4000-8000-000000000011', 'teste de apagar')$c$, 'é do PCM');
commit;
begin; set local role anon; set local request.jwt.claims = '{}';
  select teste.recusa_com('sem entrar, nem a função', $c$select public.apagar_inspecao('99999999-0000-4000-8000-000000000011', 'teste')$c$, 'permission denied');
commit;

-- a programada concluída (P-INSP-1): a baixa dela é o último lançamento do item
create temp table antes_99 as select
  (select count(*) from public.inspecao_itens where inspecao_id = '99999999-0000-4000-8000-000000000011' and resultado <> 'pendente') as registros,
  (select numero from public.inspecoes where id = '99999999-0000-4000-8000-000000000011') as numero;
grant select on antes_99 to authenticated;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.recusa_com('sem o motivo, não', $c$select public.apagar_inspecao('99999999-0000-4000-8000-000000000011', ' ab ')$c$, 'motivo');
  select teste.confere('o PCM apaga a inspeção programada concluída; a baixa dela é desfeita; os arquivos vêm na resposta',
    (select (r->>'baixa') = 'desfeita' and jsonb_array_length(r->'arquivos') = 2
            and (r->'arquivos') ? 'fotos/99999999-0000-4000-8000-000000000011/f0000000-0000-4000-8000-0000000000aa.jpg'
       from public.apagar_inspecao('99999999-0000-4000-8000-000000000011', ' Inspeção de teste, para conferir o sistema. ') r));
  select teste.confere('não sobrou nada dela nas tabelas nem na lista',
    (select count(*) = 0 from inspecoes where id = '99999999-0000-4000-8000-000000000011')
    and (select count(*) = 0 from inspecao_itens where inspecao_id = '99999999-0000-4000-8000-000000000011')
    and (select count(*) = 0 from inspecoes_resumo where id = '99999999-0000-4000-8000-000000000011'));
  select teste.confere('fica a linha: o que era, quem apagou, o porquê e as contas',
    (select a.apagada_por = 'Mateus' and a.motivo = 'Inspeção de teste, para conferir o sistema.' and a.baixa = 'desfeita'
            and a.numero = b.numero and a.frota = 't101' and a.programacao_id = 'P-INSP-1' and a.situacao = 'concluida'
            and (a.resumo->>'registros')::int = b.registros and not a.arquivos_removidos and cardinality(a.arquivos) = 2
       from inspecoes_apagadas a, antes_99 b where a.id = '99999999-0000-4000-8000-000000000011'));
  select teste.recusa_com('o mesmo id não volta',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo)
       values ('99999999-0000-4000-8000-000000000011', 'T-101', 'Mateus', 'Mateus', '2026-12-15', 'livre')$c$, 'foi apagada');
  select teste.recusa_com('nem se apaga duas vezes', $c$select public.apagar_inspecao('99999999-0000-4000-8000-000000000011', 'de novo')$c$, 'já foi apagada');
  select teste.recusa_com('a que não existe', $c$select public.apagar_inspecao('99999999-0000-4000-8000-0000000000ff', 'teste')$c$, 'não encontrada');
commit;
select teste.confere('a fita ganhou um reaberta para o item, de origem inspecao, com o porquê',
  (select count(*) = 1 from public.eventos where id = 'insp-apagada-99999999-0000-4000-8000-000000000011' and tipo = 'prev_reaberta'
     and alvo = 'P-INSP-1' and autor = 'Mateus' and origem = 'inspecao'
     and motivo = 'Inspeção ' || (select numero from antes_99) || ' apagada: Inspeção de teste, para conferir o sistema.'));
select teste.confere('a baixa de antes continua na fita (a fita não se apaga)',
  (select count(*) = 1 from public.eventos where id = 'insp-99999999-0000-4000-8000-000000000011'));
select teste.confere('o item voltou a ficar em aberto', (select not realizada from public.insp_programacao_item('P-INSP-1')));

-- os arquivos: o PCM tira do bucket os da apagada (e só os dela); o banco confere
insert into storage.objects (bucket_id, name) values
  ('inspecoes', 'fotos/66666666-6666-4666-8666-666666666666/f0000000-0000-4000-8000-000000000001.jpg');
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa('o inspetor não tira arquivo de inspeção apagada',
    $c$delete from storage.objects where name like 'fotos/99999999-0000-4000-8000-000000000011/%'$c$);
  select teste.recusa_com('nem confere', $c$select public.insp_conferir_arquivos('99999999-0000-4000-8000-000000000011')$c$, 'Só o PCM');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('o PCM confere: os dois ainda estão lá',
    (select jsonb_array_length(r->'ficaram') = 2 from public.insp_conferir_arquivos('99999999-0000-4000-8000-000000000011') r));
  select teste.passa('o PCM tira do bucket os arquivos da apagada',
    $c$delete from storage.objects where bucket_id = 'inspecoes' and name like '%/99999999-0000-4000-8000-000000000011/%'$c$, 2);
  select teste.recusa('mas não tira a foto de inspeção que existe',
    $c$delete from storage.objects where bucket_id = 'inspecoes' and name like 'fotos/66666666-6666-4666-8666-666666666666/%'$c$);
  select teste.confere('conferido: nada ficou',
    (select jsonb_array_length(r->'ficaram') = 0 from public.insp_conferir_arquivos('99999999-0000-4000-8000-000000000011') r));
  select teste.confere('e a linha marca que os arquivos saíram',
    (select arquivos_removidos from inspecoes_apagadas where id = '99999999-0000-4000-8000-000000000011'));
  select teste.recusa_com('conferir uma que não foi apagada, não',
    $c$select public.insp_conferir_arquivos('66666666-6666-4666-8666-666666666666')$c$, 'não está entre as apagadas');
commit;

-- a programação ficou livre: a mesma inspeção começa de novo (outro id)
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('a programação apagada fica livre: começa outra inspeção nela',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('a1100000-0000-4000-8000-000000000008', 'T-101', 'Igor', 'Igor', '2026-12-16', 'livre', 'P-INSP-1')$c$, 1);
  select teste.passa('um registro', $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado)
       values ('a1100000-0000-4000-8000-000000000008', 'Freios', 'Lonas de freio', 'ok')$c$, 1);
  select teste.passa('e conclui', $c$update inspecoes set situacao = 'concluida' where id = 'a1100000-0000-4000-8000-000000000008'$c$, 1);
commit;
select teste.confere('a baixa volta, pela inspeção nova',
  (select realizada from public.insp_programacao_item('P-INSP-1'))
  and (select count(*) = 1 from public.eventos where id = 'insp-a1100000-0000-4000-8000-000000000008'));

-- a antiga, com tudo: o tratamento, o histórico dele, a foto e o relatório
create temp table antes_111 as select
  (select count(*) from public.inspecao_irregularidades where inspecao_id = '11111111-1111-4111-8111-111111111111') as irr,
  (select count(*) from public.inspecao_irregularidades where inspecao_id = '11111111-1111-4111-8111-111111111111' and tratada_em is not null) as tratadas,
  (select count(*) from public.inspecao_fotos where inspecao_id = '11111111-1111-4111-8111-111111111111') as fotos,
  (select count(*) from public.inspecao_relatorios where inspecao_id = '11111111-1111-4111-8111-111111111111') as rels,
  (select count(*) from public.irregularidade_historico h join public.inspecao_irregularidades r on r.id = h.irregularidade_id
    where r.inspecao_id = '11111111-1111-4111-8111-111111111111') as hist;
grant select on antes_111 to authenticated;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('a antiga tinha de tudo (para o teste valer)',
    (select irr >= 2 and tratadas >= 1 and fotos >= 1 and rels >= 1 and hist >= 1 from antes_111));
  select teste.confere('o PCM apaga a antiga: sem programação, sem baixa',
    (select (r->>'baixa') = 'sem' from public.apagar_inspecao('11111111-1111-4111-8111-111111111111', 'Inspeção de teste antiga.') r));
  select teste.confere('saíram junto as irregularidades, o histórico do tratamento, a foto e o relatório',
    (select count(*) = 0 from inspecao_irregularidades where inspecao_id = '11111111-1111-4111-8111-111111111111')
    and (select count(*) = 0 from inspecao_fotos where inspecao_id = '11111111-1111-4111-8111-111111111111')
    and (select count(*) = 0 from inspecao_relatorios where inspecao_id = '11111111-1111-4111-8111-111111111111')
    and (select count(*) = 0 from irregularidade_historico h where not exists (select 1 from inspecao_irregularidades r where r.id = h.irregularidade_id))
    and (select count(*) = 0 from irregularidades_pcm where inspecao_id = '11111111-1111-4111-8111-111111111111'));
  select teste.confere('e as contas do que saiu ficaram na linha',
    (select (a.resumo->>'irregularidades')::int = b.irr and (a.resumo->>'tratadas')::int = b.tratadas
            and (a.resumo->>'fotos')::int = b.fotos and (a.resumo->>'relatorios')::int = b.rels
       from inspecoes_apagadas a, antes_111 b where a.id = '11111111-1111-4111-8111-111111111111'));
  select teste.confere('a foto dela no bucket está na lista para sair',
    (select 'fotos/11111111-1111-4111-8111-111111111111/bbbbbbbb-0000-4000-8000-000000000001.jpg' = any (arquivos)
       from inspecoes_apagadas where id = '11111111-1111-4111-8111-111111111111'));
commit;

-- a programada cuja programação já tinha baixa à mão (P-INSP-4): a baixa do PCM fica
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('apagar a que ligou numa programação com baixa à mão: nada a desfazer',
    (select (r->>'baixa') = 'sem' from public.apagar_inspecao('99999999-0000-4000-8000-000000000014', 'Teste da baixa à mão.') r));
commit;
select teste.confere('e a baixa à mão ficou', (select realizada from public.insp_programacao_item('P-INSP-4')));

-- alguém lançou depois da baixa da inspeção (fechou a OS da P-INSP-2): a baixa fica, e a linha diz
insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados) values
  ('p11-f', 'Mateus', 'prev_fechada', 'preventiva', 'P-INSP-2', '{"em":"2026-12-16","os":""}');
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('com lançamento depois da baixa, ela fica ("ficou")',
    (select (r->>'baixa') = 'ficou' from public.apagar_inspecao('99999999-0000-4000-8000-000000000013', 'Teste do lançamento depois.') r));
  -- a feita fora, com o arquivo dela
  select teste.confere('apagar a feita fora: a baixa dela é desfeita e o arquivo vai na lista',
    (select (r->>'baixa') = 'desfeita'
            and (r->'arquivos') ? 'anexos/a1100000-0000-4000-8000-000000000001/b1100000-0000-4000-8000-000000000001.pdf'
       from public.apagar_inspecao('a1100000-0000-4000-8000-000000000001', 'Registrada com a data errada.') r));
  select teste.confere('o arquivo de fora saiu junto da tabela',
    (select count(*) = 0 from inspecao_anexos where inspecao_id = 'a1100000-0000-4000-8000-000000000001'));
  select teste.confere('a feita fora do PCM também (a de outra pessoa)',
    (select (r->>'baixa') = 'desfeita' from public.apagar_inspecao('a1100000-0000-4000-8000-000000000003', 'Teste.') r));
  select teste.confere('o PCM vê todas as apagadas', (select count(*) = 6 from inspecoes_apagadas));
commit;
select teste.confere('a baixa da P-INSP-2 ficou, sem reaberta',
  (select realizada from public.insp_programacao_item('P-INSP-2'))
  and (select count(*) = 0 from public.eventos where id = 'insp-apagada-99999999-0000-4000-8000-000000000013'));
select teste.confere('a programação da feita fora apagada voltou a ficar em aberto',
  (select not realizada from public.insp_programacao_item('P-INSP-11')));

-- pelo SQL Editor (sem ninguém entrado pelo site): o rascunho do Igor, com quem pediu
select teste.confere('pelo SQL Editor, com quem pediu: o rascunho de outra pessoa também sai',
  (select (r->>'baixa') = 'sem' from public.apagar_inspecao('99999999-0000-4000-8000-000000000016', 'Rascunho de teste.', 'Claude (teste)') r));
select teste.confere('e a linha diz quem pediu',
  (select apagada_por = 'Claude (teste)' and situacao = 'rascunho' from public.inspecoes_apagadas where id = '99999999-0000-4000-8000-000000000016'));

begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('o inspetor vê as apagadas dele (com o porquê), e só as dele',
    (select count(*) = 6 and bool_and(registrada_por = 'Igor') from inspecoes_apagadas));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"carla@makroteste.com.br"}';
  select teste.confere('a consulta não vê nada das apagadas', (select count(*) = 0 from inspecoes_apagadas));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lia@makroteste.com.br"}';
  select teste.confere('outra pessoa do PCM vê todas', (select count(*) = 7 from inspecoes_apagadas));
commit;
