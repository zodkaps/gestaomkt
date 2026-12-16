-- A segunda etapa das inspeções (sql/10_inspecao_livre.sql) contra um Postgres de verdade, por cima do que o
-- testes/inspecoes.sql deixou gravado com o 09 (as inspeções "antigas": a concluída com o checklist inteiro, a
-- irregularidade com foto, o relatório, o tratamento do PCM, a descartada e a importada).
--
-- Roda em duas vezes, pelo testes/politicas.sh:
--   psql -v antes=1 -f testes/inspecoes_10.sql     ANTES do 10: guarda a marca do que existe (teste.antes_10)
--   psql -f testes/inspecoes_10.sql                 DEPOIS do 10: confere que o antigo ficou igual e o novo funciona
-- Cada conferência escreve "→ insp ok: …" ou "→ insp FALHOU: …" (as ajudas `teste.*` são do testes/inspecoes.sql).
-- Dado inventado: frotas T-*, pessoas de teste, a programação P-*.

-- as inspeções de antes do 10 (a função abaixo é conferida ao ser criada: a tabela tem de existir)
create table if not exists teste.antigas (id uuid primary key);

-- a marca do que existe: um hash por tabela, das colunas de antes do 10
create or replace function teste.marca_inspecoes() returns table (k text, h text)
language sql as $$
  select 'itens', md5(coalesce(string_agg(concat_ws('|', inspecao_id, componente_id, grupo, componente, ordem_grupo, ordem,
           obrigatorio, resultado, justificativa, observacao, atualizado_em), ',' order by inspecao_id, componente_id), ''))
    from public.inspecao_itens where componente_id is not null and inspecao_id in (select id from teste.antigas)
  union all
  select 'irregularidades', md5(coalesce(string_agg(concat_ws('|', id, inspecao_id, origem, componente_id, grupo, componente,
           descricao, observacao, prioridade, criada_em, situacao, analise, encaminhamento, responsavel, fornecedor,
           os_protheus, proxima_parada, tratada_por, tratada_em), ',' order by id), ''))
    from public.inspecao_irregularidades where inspecao_id in (select id from teste.antigas)
  union all
  select 'fotos', md5(coalesce(string_agg(concat_ws('|', id, inspecao_id, irregularidade_id, componente_id, caminho, largura,
           altura, bytes, autor, criada_em), ',' order by id), ''))
    from public.inspecao_fotos where inspecao_id in (select id from teste.antigas)
  union all
  select 'relatorios', md5(coalesce(string_agg(concat_ws('|', id, inspecao_id, versao, situacao, caminho, bytes, paginas,
           resumo::text, erro, gerado_por, gerado_em), ',' order by id), ''))
    from public.inspecao_relatorios where inspecao_id in (select id from teste.antigas)
  union all
  select 'historico', md5(coalesce(string_agg(concat_ws('|', h.id, h.irregularidade_id, h.em, h.autor, h.campo, h.de, h.para), ','
           order by h.id), ''))
    from public.irregularidade_historico h join public.inspecao_irregularidades r on r.id = h.irregularidade_id
   where r.inspecao_id in (select id from teste.antigas)
  union all
  select 'inspecoes', md5(coalesce(string_agg(concat_ws('|', id, numero, frota, frota_na_lista, tipo_veiculo, modelo_id, inspetor,
           registrada_por, data, local, obs_gerais, situacao, origem, iniciada_em, concluida_em, atualizado_em), ',' order by id), ''))
    from public.inspecoes where id in (select id from teste.antigas)
  union all
  select 'resumo', md5(coalesce(string_agg(concat_ws('|', id, numero, itens_total, itens_ok, itens_irregulares, itens_na,
           itens_pendentes, itens_obrigatorios_pendentes, irr_checklist, irr_adicionais, irr_p1, irr_p2, irr_p3, irr_concluidas,
           fotos, relatorio_versao, relatorio_situacao, relatorio_caminho), ',' order by id), ''))
    from public.inspecoes_resumo where id in (select id from teste.antigas)
  union all
  select 'fila do pcm', md5(coalesce(string_agg(concat_ws('|', id, numero, frota, inspecao_situacao, fotos, situacao, analise), ','
           order by id), ''))
    from public.irregularidades_pcm where inspecao_id in (select id from teste.antigas)
$$;

\if :{?antes}
truncate teste.antigas;
insert into teste.antigas select id from public.inspecoes;
drop table if exists teste.antes_10;
create table teste.antes_10 as select * from teste.marca_inspecoes();
do $$ begin raise notice '→ insp ok: a marca das % inspeções antigas está guardada', (select count(*) from teste.antigas); end $$;
\quit
\endif

\set ON_ERROR_STOP off
\echo '── 16. Inspeções, segunda etapa: a livre, o checklist como referência e o vínculo com a programação'

-- a equipe nova do teste: a consulta e um inspetor que também cuida do checklist
insert into public.pessoas (email, nome, papel) values ('carla@makroteste.com.br', 'Carla', 'consulta')
on conflict (email) do update set papel = excluded.papel;
insert into public.pessoas (email, nome, papel, inspecoes_admin) values ('dario@makroteste.com.br', 'Dario', 'inspetor', true)
on conflict (email) do update set papel = excluded.papel, inspecoes_admin = true;

-- a programação do mês, na fita (como a aba Preventivas lança): quatro inspeções e uma preventiva
insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados, motivo) values
  ('p10-1', 'Mateus', 'criada', 'preventiva', 'P-INSP-1', '{"frota":"T-101","mes":"Dez-26","inspecao":true,"plano":"semestral"}', ''),
  ('p10-2', 'Mateus', 'criada', 'preventiva', 'P-INSP-2', '{"frota":"t 101","mes":"Dez-26","inspecao":true,"plano":"semestral"}', ''),
  ('p10-3', 'Mateus', 'criada', 'preventiva', 'P-PREV-1', '{"frota":"T-101","mes":"Dez-26","inspecao":false,"plano":"1 ano"}', ''),
  ('p10-4', 'Mateus', 'criada', 'preventiva', 'P-INSP-3', '{"frota":"T-202","mes":"Dez-26","inspecao":true}', ''),
  ('p10-5', 'Mateus', 'prev_cancelada', 'preventiva', 'P-INSP-3', '{}', 'frota vendida'),
  ('p10-6', 'Mateus', 'criada', 'preventiva', 'P-INSP-4', '{"frota":"T-202","mes":"Dez-26","inspecao":true}', ''),
  ('p10-7', 'Mateus', 'prev_realizada', 'preventiva', 'P-INSP-4', '{"em":"2026-12-02","os":""}', ''),
  ('p10-8', 'Mateus', 'prev_parada', 'preventiva', 'P-INSP-1', '{"dia":"2026-12-10","onde":"Interna","de":""}', ''),
  ('p10-9', 'Mateus', 'prev_parada', 'preventiva', 'P-INSP-1', '{"dia":"2026-12-12","onde":"Interna","de":"2026-12-10"}', 'frota rodando'),
  ('p10-10', 'Mateus', 'criada', 'preventiva', 'P-INSP-5', '{"frota":"T-303","mes":"Dez-26","inspecao":true}', '');

-- ── o que já existia ficou igual ───────────────────────────────────────────
select teste.confere('as inspeções antigas continuam todas lá', (select count(*) from teste.antigas) = (select count(*) from public.inspecoes where id in (select id from teste.antigas)));
select teste.confere('antigo igual: ' || a.k, a.h = d.h) from teste.antes_10 a join teste.marca_inspecoes() d using (k);
select teste.confere('as antigas ficaram no modo checklist, sem programação',
  (select bool_and(modo = 'checklist' and programacao_id is null) from public.inspecoes where id in (select id from teste.antigas)));
select teste.confere('todo registro antigo ganhou um id', (select count(*) = 0 from public.inspecao_itens where id is null));

begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa('a antiga concluída continua sem mudar',
    $c$update inspecoes set obs_gerais = 'mudei' where id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('nem o registro dela', $c$update inspecao_itens set observacao = 'mudei' where inspecao_id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('nem se apaga registro dela', $c$delete from inspecao_itens where inspecao_id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.confere('a fila do PCM traz a foto antiga da irregularidade',
    (select fotos = 1 from irregularidades_pcm where id = 'aaaaaaaa-0000-4000-8000-000000000001'));
commit;

-- ── a inspeção livre (Igor) ────────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o inspetor abre uma inspeção livre',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, local, modo)
       values ('66666666-6666-4666-8666-666666666666', 'T-101', 'Igor', 'Igor', '2026-12-15', 'Pátio', 'livre')$c$, 1);
  select teste.confere('a livre nasce vazia, sem modelo',
    (select count(*) = 0 from inspecao_itens where inspecao_id = '66666666-6666-4666-8666-666666666666')
    and (select modelo_id is null from inspecoes where id = '66666666-6666-4666-8666-666666666666'));
  select teste.recusa_com('sem nenhum registro não conclui',
    $c$update inspecoes set situacao = 'concluida' where id = '66666666-6666-4666-8666-666666666666'$c$, 'nenhum registro');
  select teste.passa('registro livre OK, com observação (Elétrica / Bateria)',
    $c$insert into inspecao_itens (id, inspecao_id, grupo, componente, resultado, observacao)
       values ('d0000000-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', ' Elétrica ', 'Bateria', 'ok', 'Saúde de 113%, CCA 950')$c$, 1);
  select teste.confere('o banco limpa o nome e o registro livre não é obrigatório',
    (select grupo = 'Elétrica' and not obrigatorio from inspecao_itens where id = 'd0000000-0000-4000-8000-000000000001'));
  select teste.recusa('registro livre sem a condição, não',
    $c$insert into inspecao_itens (inspecao_id, grupo, componente) values ('66666666-6666-4666-8666-666666666666', 'Freios', 'Lonas')$c$);
  select teste.passa('registro livre com irregularidade (Suspensão / Amortecedor dianteiro)',
    $c$insert into inspecao_itens (id, inspecao_id, grupo, componente, resultado, observacao)
       values ('d0000000-0000-4000-8000-000000000002', '66666666-6666-4666-8666-666666666666', 'Suspensão', 'Amortecedor dianteiro', 'irregular', '')$c$, 1);
  select teste.recusa_com('irregular sem a descrição não conclui',
    $c$update inspecoes set situacao = 'concluida' where id = '66666666-6666-4666-8666-666666666666'$c$, 'sem a descrição');
  select teste.passa('a irregularidade do registro (o banco põe sistema, componente e origem)',
    $c$insert into inspecao_irregularidades (id, inspecao_id, item_id, origem, grupo, componente, descricao, observacao, prioridade)
       values ('e0000000-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', 'd0000000-0000-4000-8000-000000000002',
               'checklist', 'x', 'x', 'Buchas com desgaste', 'Necessária substituição', 1)$c$, 1);
  select teste.confere('a irregularidade herdou sistema e componente do registro, fora do checklist',
    (select grupo = 'Suspensão' and componente = 'Amortecedor dianteiro' and origem = 'adicional' and componente_id is null
       from inspecao_irregularidades where id = 'e0000000-0000-4000-8000-000000000001'));
  select teste.recusa('a mesma irregularidade duas vezes no registro, não (não duplica)',
    $c$insert into inspecao_irregularidades (id, inspecao_id, item_id, origem, componente, descricao, prioridade)
       values ('e0000000-0000-4000-8000-000000000002', '66666666-6666-4666-8666-666666666666', 'd0000000-0000-4000-8000-000000000002',
               'adicional', 'x', 'outra', 2)$c$);
  select teste.passa('duas fotos no registro',
    $c$insert into inspecao_fotos (id, inspecao_id, item_id, largura, altura, bytes, autor) values
       ('f0000000-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', 'd0000000-0000-4000-8000-000000000002', 1600, 1200, 200000, 'Igor'),
       ('f0000000-0000-4000-8000-000000000002', '66666666-6666-4666-8666-666666666666', 'd0000000-0000-4000-8000-000000000002', 1200, 1600, 180000, 'Igor')$c$, 2);
  select teste.recusa('foto presa a registro de outra inspeção, não',
    $c$insert into inspecao_fotos (id, inspecao_id, item_id, largura, altura, bytes, autor) values
       ('f0000000-0000-4000-8000-000000000009', '66666666-6666-4666-8666-666666666666',
        (select id from inspecao_itens where inspecao_id = '11111111-1111-4111-8111-111111111111' limit 1), 10, 10, 10, 'Igor')$c$);
  select teste.recusa('foto sem dono, ou com dois, não',
    $c$insert into inspecao_fotos (id, inspecao_id, item_id, componente_id, largura, altura, bytes, autor) values
       ('f0000000-0000-4000-8000-000000000008', '66666666-6666-4666-8666-666666666666', 'd0000000-0000-4000-8000-000000000002',
        (select componente_id from inspecao_itens where componente_id is not null limit 1), 10, 10, 10, 'Igor')$c$);
  select teste.passa('renomear o registro livre no rascunho',
    $c$update inspecao_itens set componente = 'Amortecedor dianteiro esquerdo' where id = 'd0000000-0000-4000-8000-000000000002'$c$, 1);
  select teste.confere('a irregularidade acompanha o nome do registro',
    (select componente = 'Amortecedor dianteiro esquerdo' from inspecao_irregularidades where id = 'e0000000-0000-4000-8000-000000000001'));
  select teste.passa('um terceiro registro, para apagar depois',
    $c$insert into inspecao_itens (id, inspecao_id, grupo, componente, resultado)
       values ('d0000000-0000-4000-8000-000000000003', '66666666-6666-4666-8666-666666666666', 'Estrutura da cabine', 'Saia lateral', 'ok')$c$, 1);
  select teste.passa('apagar o registro livre no rascunho', $c$delete from inspecao_itens where id = 'd0000000-0000-4000-8000-000000000003'$c$, 1);
  select teste.passa('conclui com dois registros, sem checklist nenhum',
    $c$update inspecoes set situacao = 'concluida', obs_gerais = 'Veículo em operação.' where id = '66666666-6666-4666-8666-666666666666'$c$, 1);
  select teste.confere('a livre concluída tem número e entra na fila do PCM',
    (select numero like 'INS-%' from inspecoes where id = '66666666-6666-4666-8666-666666666666')
    and (select count(*) = 1 from irregularidades_pcm where inspecao_id = '66666666-6666-4666-8666-666666666666' and fotos = 2));
  select teste.confere('o resumo conta registros e não mistura com componentes',
    (select registros = 2 and registros_livres = 2 and checklist_total = 0 and checklist_avaliados = 0 and modo = 'livre'
       from inspecoes_resumo where id = '66666666-6666-4666-8666-666666666666'));
  select teste.recusa('concluída: o registro livre não muda mais',
    $c$update inspecao_itens set observacao = 'mudei' where id = 'd0000000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('concluída: o registro livre não sai',
    $c$delete from inspecao_itens where id = 'd0000000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('concluída: não ganha registro novo',
    $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado) values ('66666666-6666-4666-8666-666666666666', 'a', 'b', 'ok')$c$);
commit;

-- ── o checklist como referência (Iara): avalia dois, acrescenta um, ignora o resto ──
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('a inspetora abre no modo checklist',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data) values ('77777777-7777-4777-8777-777777777777', 'T-202', 'Iara', 'Iara', '2026-12-15')$c$, 1);
  select teste.confere('o checklist veio como referência (os componentes ativos)',
    (select count(*) > 30 from inspecao_itens where inspecao_id = '77777777-7777-4777-8777-777777777777' and componente_id is not null));
  select teste.passa('avalia um OK', $c$update inspecao_itens set resultado = 'ok' where inspecao_id = '77777777-7777-4777-8777-777777777777' and componente = 'Sensor de fase'$c$, 1);
  select teste.passa('avalia um irregular', $c$update inspecao_itens set resultado = 'irregular' where inspecao_id = '77777777-7777-4777-8777-777777777777' and componente = 'Bornes'$c$, 1);
  select teste.passa('a irregularidade presa ao registro do checklist',
    $c$insert into inspecao_irregularidades (id, inspecao_id, item_id, origem, componente, descricao, prioridade)
       select 'e0000000-0000-4000-8000-000000000003', inspecao_id, id, 'adicional', 'x', 'Borne oxidado', 2
         from inspecao_itens where inspecao_id = '77777777-7777-4777-8777-777777777777' and componente = 'Bornes'$c$, 1);
  select teste.confere('a do checklist fica com o componente e a origem do checklist',
    (select origem = 'checklist' and componente_id is not null and componente = 'Bornes' and grupo = 'Baterias'
       from inspecao_irregularidades where id = 'e0000000-0000-4000-8000-000000000003'));
  select teste.recusa('o inspetor não cria item do checklist (só o banco copia)',
    $c$insert into inspecao_itens (inspecao_id, componente_id, grupo, componente, resultado)
       select '77777777-7777-4777-8777-777777777777', id, 'x', nome, 'ok' from checklist_componentes where nome = 'Mangueiras de ar'$c$);
  select teste.recusa('nem apaga item do checklist',
    $c$delete from inspecao_itens where inspecao_id = '77777777-7777-4777-8777-777777777777' and componente = 'Cruzetas'$c$);
  select teste.passa('acrescenta um componente que não está no checklist',
    $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado, observacao)
       values ('77777777-7777-4777-8777-777777777777', 'Estrutura da cabine', 'Saia lateral', 'ok', 'Fixação firme')$c$, 1);
  select teste.recusa('não escreve no rascunho do Igor',
    $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado) values ('66666666-6666-4666-8666-666666666666', 'a', 'b', 'ok')$c$);
  select teste.passa('conclui sem completar o checklist (o resto fica não avaliado)',
    $c$update inspecoes set situacao = 'concluida' where id = '77777777-7777-4777-8777-777777777777'$c$, 1);
  select teste.confere('componentes avaliados e registros são contas separadas',
    (select checklist_avaliados = 2 and registros = 3 and registros_livres = 1 and checklist_total > 30 and irr_checklist = 1
       from inspecoes_resumo where id = '77777777-7777-4777-8777-777777777777'));
commit;

-- ── o site de antes continua funcionando com o banco novo ──────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('abre como o site antigo (sem o modo)',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data) values ('88888888-8888-4888-8888-888888888888', 'T-101', 'Igor', 'Igor', '2026-12-15')$c$, 1);
  select teste.passa('responde pelo componente, como antes',
    $c$update inspecao_itens set resultado = 'irregular' where inspecao_id = '88888888-8888-4888-8888-888888888888' and componente = 'Lonas de freio'$c$, 1);
  select teste.passa('a irregularidade do checklist pelo componente, como antes',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, componente_id, componente, descricao, prioridade)
       select 'e0000000-0000-4000-8000-000000000004', inspecao_id, 'checklist', componente_id, 'x', 'Lona gasta', 1
         from inspecao_itens where inspecao_id = '88888888-8888-4888-8888-888888888888' and componente = 'Lonas de freio'$c$, 1);
  select teste.passa('a adicional sem registro, como antes',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, grupo, componente, descricao, prioridade)
       values ('e0000000-0000-4000-8000-000000000005', '88888888-8888-4888-8888-888888888888', 'adicional', 'Carroceria', 'Lona da carreta', 'Rasgada', 3)$c$, 1);
  select teste.passa('a foto do componente, como antes',
    $c$insert into inspecao_fotos (id, inspecao_id, componente_id, largura, altura, bytes, autor)
       select 'f0000000-0000-4000-8000-000000000003', inspecao_id, componente_id, 800, 600, 50000, 'Igor'
         from inspecao_itens where inspecao_id = '88888888-8888-4888-8888-888888888888' and componente = 'Lonas de freio'$c$, 1);
  select teste.passa('e conclui, como antes',
    $c$update inspecoes set situacao = 'concluida' where id = '88888888-8888-4888-8888-888888888888'$c$, 1);
commit;

-- ── a programação: o vínculo, a baixa na fita, sem duplicar ────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa('o inspetor continua sem ler a fita', $c$select 1 from eventos limit 1$c$);
  select teste.confere('e lê o plano das inspeções pela função: só os itens de inspeção',
    (select count(distinct alvo) = 5 and bool_and(alvo like 'P-INSP-%') from public.programacao_inspecoes()));
  select teste.confere('com os lançamentos deles (a reprogramação da parada vem junto)',
    (select count(*) = 2 from public.programacao_inspecoes() where alvo = 'P-INSP-1' and tipo = 'prev_parada'));
  select teste.recusa_com('a conta do plano por dentro, o inspetor não chama',
    $c$select * from public.insp_programacao_item('P-INSP-1')$c$, 'permission denied');
  select teste.recusa_com('preventiva não é inspeção: não liga',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000001', 'T-101', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-PREV-1')$c$, 'não é uma inspeção');
  select teste.recusa_com('programação que não existe: não liga',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000002', 'T-101', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-NADA')$c$, 'não é uma inspeção');
  select teste.recusa_com('a cancelada: não liga',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000003', 'T-202', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-3')$c$, 'cancelada');
  select teste.recusa_com('a de outra frota: não liga',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000004', 'T-202', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-2')$c$, 'é da frota');
  select teste.passa('começa a inspeção da programação P-INSP-1 (frota escrita de outro jeito)',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000011', 't101', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-1')$c$, 1);
  select teste.confere('o banco guarda o mês e o dia programado (o da reprogramação)',
    (select programacao_mes = 'Dez-26' and programacao_dia = '2026-12-12' from inspecoes where id = '99999999-0000-4000-8000-000000000011'));
  select teste.passa('um registro', $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado)
       values ('99999999-0000-4000-8000-000000000011', 'Freios', 'Lonas de freio', 'ok')$c$, 1);
commit;

begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.recusa_com('a mesma programação em duas inspeções, não',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000012', 'T-101', 'Iara', 'Iara', '2026-12-15', 'livre', 'P-INSP-1')$c$, 'duplicate');
commit;

-- a fita antes da conclusão, para comparar depois
create temp table fita_antes as select id, alvo, tipo from public.eventos;
grant select on fita_antes to authenticated;

begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('conclui a inspeção programada',
    $c$update inspecoes set situacao = 'concluida' where id = '99999999-0000-4000-8000-000000000011'$c$, 1);
commit;

select teste.confere('a conclusão lançou UMA baixa na fita, para aquele item, assinada pelo inspetor',
  (select count(*) = 1 from public.eventos e where e.id not in (select id from fita_antes))
  and (select count(*) = 1 from public.eventos e where e.id not in (select id from fita_antes)
         and e.alvo = 'P-INSP-1' and e.tipo = 'prev_realizada' and e.alvo_tipo = 'preventiva' and e.origem = 'inspecao'
         and e.autor = 'Igor' and e.dados->>'inspecao_numero' = (select numero from public.inspecoes where id = '99999999-0000-4000-8000-000000000011')
         and e.dados->>'em' = to_char(timezone('America/Fortaleza', now()), 'YYYY-MM-DD')));
select teste.confere('nenhuma preventiva nova, nenhum outro item tocado',
  (select count(*) = 0 from public.eventos e where e.id not in (select id from fita_antes) and e.alvo <> 'P-INSP-1'));
select teste.confere('o item ficou realizado para a conta do plano', (select realizada from public.insp_programacao_item('P-INSP-1')));

begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  -- a segunda inspeção da mesma frota no mês: a outra programação
  select teste.passa('a segunda inspeção da T-101 no mês vai para a outra programação',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000013', 'T-101', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-2')$c$, 1);
  select teste.passa('um registro', $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado)
       values ('99999999-0000-4000-8000-000000000013', 'Motor', 'Nível de óleo', 'ok')$c$, 1);
  select teste.passa('e conclui', $c$update inspecoes set situacao = 'concluida' where id = '99999999-0000-4000-8000-000000000013'$c$, 1);
  -- a que já tinha baixa à mão: liga, conclui, e a baixa do PCM fica como estava
  select teste.passa('liga à programação que já tinha baixa à mão',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000014', 'T-202', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-4')$c$, 1);
  select teste.passa('um registro', $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado)
       values ('99999999-0000-4000-8000-000000000014', 'Motor', 'Nível de óleo', 'ok')$c$, 1);
  select teste.passa('e conclui', $c$update inspecoes set situacao = 'concluida' where id = '99999999-0000-4000-8000-000000000014'$c$, 1);
  -- descartar libera a programação
  select teste.passa('um rascunho da P-INSP-5', $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000015', 'T-303', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-5')$c$, 1);
  select teste.passa('descartado', $c$update inspecoes set situacao = 'descartada' where id = '99999999-0000-4000-8000-000000000015'$c$, 1);
  select teste.passa('a programação ficou livre para outra inspeção',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('99999999-0000-4000-8000-000000000016', 'T-303', 'Igor', 'Igor', '2026-12-15', 'livre', 'P-INSP-5')$c$, 1);
  select teste.passa('desligar o rascunho da programação (vira não programada)',
    $c$update inspecoes set programacao_id = null where id = '99999999-0000-4000-8000-000000000016'$c$, 1);
  select teste.confere('desligado, o mês e o dia saem junto',
    (select programacao_mes = '' and programacao_dia is null from inspecoes where id = '99999999-0000-4000-8000-000000000016'));
commit;

select teste.confere('cada inspeção da T-101 baixou a sua programação, uma vez cada',
  (select count(*) = 1 from public.eventos where alvo = 'P-INSP-2' and tipo = 'prev_realizada' and origem = 'inspecao')
  and (select count(*) = 1 from public.eventos where alvo = 'P-INSP-1' and tipo = 'prev_realizada'));
select teste.confere('a baixa à mão ficou sozinha (a conclusão não lançou outra)',
  (select count(*) = 1 from public.eventos where alvo = 'P-INSP-4' and tipo = 'prev_realizada'));
select teste.confere('a cancelada e a preventiva não foram tocadas',
  (select count(*) = 0 from public.eventos where alvo in ('P-INSP-3', 'P-PREV-1') and id not in (select id from fita_antes)));

begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select teste.confere('a operação lê o plano das inspeções (e vê a baixa da inspeção)',
    (select count(*) > 0 from public.programacao_inspecoes() where alvo = 'P-INSP-1' and tipo = 'prev_realizada'));
  select teste.confere('mas continua sem ver as inspeções', (select count(*) = 0 from inspecoes));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"carla@makroteste.com.br"}';
  select teste.confere('a consulta não recebe o plano das inspeções', (select count(*) = 0 from public.programacao_inspecoes()));
commit;
begin; set local role anon; set local request.jwt.claims = '{}';
  select teste.recusa_com('sem entrar, nem a função', $c$select * from public.programacao_inspecoes()$c$, 'permission denied');
commit;

-- ── quem cuida do checklist (inspetor com a marca): o checklist e nada mais ──
begin; set local role authenticated; set local request.jwt.claims = '{"email":"dario@makroteste.com.br"}';
  select teste.confere('o inspetor com a marca vê as inspeções e cuida do checklist', public.ve_inspecoes() and public.admin_inspecoes());
  select teste.passa('cria um grupo', $c$insert into checklist_grupos (modelo_id, nome, ordem) select id, 'Elétrica', 200 from checklist_modelos limit 1$c$, 1);
  select teste.passa('cria um componente nele',
    $c$insert into checklist_componentes (grupo_id, nome, ordem, obrigatorio) select id, 'Alternador', 10, false from checklist_grupos where nome = 'Elétrica'$c$, 1);
  select teste.passa('renomeia', $c$update checklist_componentes set nome = 'Alternador e regulador' where nome = 'Alternador'$c$, 1);
  select teste.passa('muda a ordem dos grupos', $c$update checklist_grupos set ordem = 5 where nome = 'Elétrica'$c$, 1);
  select teste.passa('desativa', $c$update checklist_componentes set ativo = false where nome = 'Alternador e regulador'$c$, 1);
  select teste.passa('reativa', $c$update checklist_componentes set ativo = true where nome = 'Alternador e regulador'$c$, 1);
  select teste.recusa('não apaga', $c$delete from checklist_componentes where nome = 'Alternador e regulador'$c$);
  select teste.recusa('não trata irregularidade (é do PCM)',
    $c$update inspecao_irregularidades set situacao = 'em_tratativa' where id = 'e0000000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('não lê a fita', $c$select 1 from eventos limit 1$c$);
  select teste.recusa('não lança na fita (nem na programação)',
    $c$insert into eventos (id, autor, tipo, alvo_tipo, alvo, dados) values ('dario-1', 'Dario', 'prev_parada', 'preventiva', 'P-INSP-2', '{"dia":"2026-12-20"}')$c$);
  select teste.confere('não lê a equipe (só a própria linha)', (select count(*) = 1 from pessoas));
  select teste.recusa('não muda o próprio papel nem a marca', $c$update pessoas set papel = 'pcm' where nome = 'Dario'$c$);
  select teste.recusa('não dá a marca a outro', $c$update pessoas set inspecoes_admin = true where nome = 'Iara'$c$);
  select teste.recusa('não gera versão nova do relatório (é do PCM)',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values ('cccccccc-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', 3, 'Dario')$c$);
  select teste.confere('não vê o painel de OS', not coalesce(public.ve_os(), false));
commit;
select teste.confere('a inspeção antiga continua com o nome antigo do componente (o cadastro não muda o que foi feito)',
  (select count(*) = 0 from public.inspecao_itens where inspecao_id in (select id from teste.antigas) and componente like 'Alternador%'));

begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.recusa('a inspetora sem a marca não cria grupo',
    $c$insert into checklist_grupos (modelo_id, nome) select id, 'Grupo da Iara' from checklist_modelos limit 1$c$);
  select teste.recusa('nem renomeia componente', $c$update checklist_componentes set nome = 'Outro' where nome = 'Bornes'$c$);
commit;
