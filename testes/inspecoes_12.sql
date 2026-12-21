-- A quarta etapa das inspeções (sql/12_inspecao_pecas_e_revisao.sql) contra um Postgres de verdade, por cima do que
-- os testes do 09, do 10 e do 11 deixaram gravado.
--
-- Roda em duas vezes, pelo testes/politicas.sh:
--   psql -v antes=1 -f testes/inspecoes_12.sql     ANTES do 12: guarda a marca de tudo (teste.antes_12)
--   psql -f testes/inspecoes_12.sql                 DEPOIS do 12: o que existia ficou igual; a livre só com
--                                                   irregularidades, a peça, a revisão, a conversa e o histórico
-- Cada conferência escreve "→ insp ok: …" ou "→ insp FALHOU: …" (as ajudas `teste.*` são do testes/inspecoes.sql).
-- Dado inventado: frotas T-*, pessoas de teste, a programação P-*.

-- a marca de tudo, sem as colunas que o 12 acrescenta (o valor delas é o padrão; o resto tem de ficar igual)
create or replace function teste.marca_12() returns table (k text, h text)
language sql as $$
  select 'inspecoes', md5(coalesce(string_agg((to_jsonb(x) - 'revisao')::text, ',' order by x.id), '')) from public.inspecoes x
  union all
  select 'registros', md5(coalesce(string_agg((to_jsonb(x) - 'revisao')::text, ',' order by x.id), '')) from public.inspecao_itens x
  union all
  select 'irregularidades', md5(coalesce(string_agg((to_jsonb(x) - 'revisao' - 'precisa_peca')::text, ',' order by x.id), ''))
    from public.inspecao_irregularidades x
  union all
  select 'fotos', md5(coalesce(string_agg((to_jsonb(x) - 'revisao' - 'destaque' - 'removida_em' - 'removida_por')::text, ',' order by x.id), ''))
    from public.inspecao_fotos x
  union all
  select 'relatorios', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecao_relatorios x
  union all
  select 'historico', md5(coalesce(string_agg((to_jsonb(x) - 'papel' - 'revisao')::text, ',' order by x.id), ''))
    from public.irregularidade_historico x
  union all
  select 'fita', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.seq), '')) from public.eventos x
  union all
  select 'resumo', md5(coalesce(string_agg((to_jsonb(x) - 'revisao' - 'irr_com_peca' - 'pecas' - 'pecas_sem_codigo' - 'revisao_em')::text,
                                           ',' order by x.id), '')) from public.inspecoes_resumo x
  union all
  select 'fila do pcm', md5(coalesce(string_agg((to_jsonb(x) - 'precisa_peca' - 'revisao' - 'registrada_por' - 'inspecao_revisao'
                                                  - 'pecas' - 'pecas_sem_codigo' - 'comentarios' - 'comentario_em' - 'pergunta_de'
                                                  - 'pergunta_papel' - 'pergunta_em')::text, ',' order by x.id), ''))
    from public.irregularidades_pcm x
  union all
  select 'anexos', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecao_anexos x
  union all
  select 'apagadas', md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by x.id), '')) from public.inspecoes_apagadas x
  union all
  select 'arquivos', md5(coalesce(string_agg(x.name, ',' order by x.name), '')) from storage.objects x where x.bucket_id = 'inspecoes'
$$;

\if :{?antes}
drop table if exists teste.antes_12;
create table teste.antes_12 as select * from teste.marca_12();
do $$ begin raise notice '→ insp ok: a marca de tudo antes do 12 está guardada (% inspeções)', (select count(*) from public.inspecoes); end $$;
\quit
\endif

\set ON_ERROR_STOP off
\echo '── 18. Inspeções, quarta etapa: a livre só com irregularidades, a peça, a revisão e o acompanhamento'

-- ── o que já existia ficou igual ───────────────────────────────────────────
select teste.confere('antes igual: ' || a.k, a.h = d.h) from teste.antes_12 a join teste.marca_12() d using (k);
select teste.confere('as inspeções de antes começam na revisão 0', (select bool_and(revisao = 0) from public.inspecoes));
select teste.confere('as irregularidades de antes não precisam de peça (o padrão)',
  (select bool_and(not precisa_peca and revisao is null) from public.inspecao_irregularidades));
select teste.confere('as fotos de antes à vista e sem destaque',
  (select bool_and(removida_em is null and not destaque) from public.inspecao_fotos));
select teste.confere('o banco diz o que tem (versão 12)', (select (public.insp_recursos()->>'versao') = '12'));

-- a programação de dezembro para este teste, na fita
insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados, motivo) values
  ('p12-1', 'Mateus', 'criada', 'preventiva', 'P-INSP-21', '{"frota":"T-606","mes":"Dez-26","inspecao":true}', '');

-- ── a inspeção livre, só com irregularidades, com a peça e a foto de destaque (o rascunho do Igor) ───────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o Igor começa a livre da T-606, programada',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo, programacao_id)
       values ('c1200000-0000-4000-8000-000000000001', 'T-606', 'Igor', 'Igor', '2026-12-16', 'livre', 'P-INSP-21')$c$, 1);
  select teste.passa('o registro é a irregularidade',
    $c$insert into inspecao_itens (id, inspecao_id, grupo, componente, resultado)
       values ('c1201000-0000-4000-8000-000000000001', 'c1200000-0000-4000-8000-000000000001', 'Freios', 'Pastilha dianteira', 'irregular')$c$, 1);
  select teste.passa('com a descrição, a prioridade e a peça',
    $c$insert into inspecao_irregularidades (id, inspecao_id, item_id, origem, grupo, componente, descricao, prioridade, precisa_peca)
       values ('c1202000-0000-4000-8000-000000000001', 'c1200000-0000-4000-8000-000000000001', 'c1201000-0000-4000-8000-000000000001',
               'adicional', '', 'x', 'Pastilha no fim', 2, true)$c$, 1);
  select teste.passa('a peça sem código (fica para depois)',
    $c$insert into irregularidade_pecas (id, inspecao_id, irregularidade_id, descricao, quantidade, unidade, criada_por)
       values ('c1204000-0000-4000-8000-000000000001', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001',
               ' Jogo de pastilhas ', 1, ' jg ', 'Outro')$c$, 1);
  select teste.confere('o banco limpa e assina a peça',
    (select descricao = 'Jogo de pastilhas' and unidade = 'jg' and codigo = '' and criada_por = 'Igor' and revisao is null
       from irregularidade_pecas where id = 'c1204000-0000-4000-8000-000000000001'));
  select teste.recusa('peça sem código e sem descrição, não',
    $c$insert into irregularidade_pecas (id, inspecao_id, irregularidade_id) values
       ('c1204000-0000-4000-8000-000000000009', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001')$c$);
  select teste.recusa('quantidade zero, não',
    $c$insert into irregularidade_pecas (id, inspecao_id, irregularidade_id, codigo, quantidade) values
       ('c1204000-0000-4000-8000-000000000009', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001', 'X', 0)$c$);
  select teste.passa('a peça muda no rascunho (o código chegou)',
    $c$update irregularidade_pecas set codigo = 'PST-001', criada_por = 'Outro' where id = 'c1204000-0000-4000-8000-000000000001'$c$, 1);
  select teste.confere('quem criou fica; quem mudou é o banco que diz',
    (select codigo = 'PST-001' and criada_por = 'Igor' and alterada_por = 'Igor' and alterada_em is not null
       from irregularidade_pecas where id = 'c1204000-0000-4000-8000-000000000001'));
  select teste.passa('a segunda peça, e ela sai',
    $c$insert into irregularidade_pecas (id, inspecao_id, irregularidade_id, codigo) values
       ('c1204000-0000-4000-8000-000000000002', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001', 'TMP')$c$, 1);
  select teste.passa('sai', $c$delete from irregularidade_pecas where id = 'c1204000-0000-4000-8000-000000000002'$c$, 1);
  select teste.passa('a foto do registro',
    $c$insert into inspecao_fotos (id, inspecao_id, item_id, largura, altura, bytes, autor)
       values ('c1203000-0000-4000-8000-000000000001', 'c1200000-0000-4000-8000-000000000001', 'c1201000-0000-4000-8000-000000000001',
               1600, 1200, 200000, 'Igor')$c$, 1);
  select teste.passa('de destaque, no rascunho', $c$update inspecao_fotos set destaque = true, largura = 9, removida_em = now()
       where id = 'c1203000-0000-4000-8000-000000000001'$c$, 1);
  select teste.confere('só o destaque mudou (a foto em si, não; retirar é só na revisão)',
    (select destaque and largura = 1600 and removida_em is null from inspecao_fotos where id = 'c1203000-0000-4000-8000-000000000001'));
commit;
insert into storage.objects (bucket_id, name) values
  ('inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000001.jpg');
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.recusa('a Iara não põe peça no rascunho do Igor',
    $c$insert into irregularidade_pecas (id, inspecao_id, irregularidade_id, codigo) values
       ('c1204000-0000-4000-8000-000000000009', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001', 'X')$c$);
  select teste.recusa('nem muda a peça dele', $c$update irregularidade_pecas set codigo = 'X' where id = 'c1204000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('nem o destaque da foto dele', $c$update inspecao_fotos set destaque = false where id = 'c1203000-0000-4000-8000-000000000001'$c$);
  select teste.confere('mas lê a peça (vê as inspeções)', (select count(*) = 1 from irregularidade_pecas where inspecao_id = 'c1200000-0000-4000-8000-000000000001'));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o Igor conclui', $c$update inspecoes set situacao = 'concluida' where id = 'c1200000-0000-4000-8000-000000000001'$c$, 1);
  select teste.confere('com número, na revisão 0, e a entrada da fila com o papel dele',
    (select numero like 'INS-%' and revisao = 0 from inspecoes where id = 'c1200000-0000-4000-8000-000000000001')
    and (select papel = 'inspetor' from irregularidade_historico where irregularidade_id = 'c1202000-0000-4000-8000-000000000001' and campo = 'entrada'));
commit;
select teste.confere('a baixa do mês: uma, da inspeção',
  (select count(*) = 1 from public.eventos where alvo = 'P-INSP-21' and tipo = 'prev_realizada'));

-- ── frota sem irregularidade: a livre conclui sem registro; a do checklist, não ───────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('a Iara começa a livre da T-707',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo)
       values ('c1200000-0000-4000-8000-000000000002', 'T-707', 'Iara', 'Iara', '2026-12-16', 'livre')$c$, 1);
  select teste.passa('e conclui sem nenhuma irregularidade', $c$update inspecoes set situacao = 'concluida' where id = 'c1200000-0000-4000-8000-000000000002'$c$, 1);
  select teste.passa('a do checklist', $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo)
       values ('c1200000-0000-4000-8000-000000000003', 'T-707', 'Iara', 'Iara', '2026-12-16', 'checklist')$c$, 1);
  select teste.recusa_com('a do checklist sem registro, não',
    $c$update inspecoes set situacao = 'concluida' where id = 'c1200000-0000-4000-8000-000000000003'$c$, 'nenhum registro');
  select teste.passa('o OK livre de antes continua aceito (o site antigo num tablet)',
    $c$insert into inspecao_itens (inspecao_id, grupo, componente, resultado) values ('c1200000-0000-4000-8000-000000000003', 'Motor', 'Correia', 'ok')$c$, 1);
  select teste.passa('e conclui', $c$update inspecoes set situacao = 'concluida' where id = 'c1200000-0000-4000-8000-000000000003'$c$, 1);
commit;

-- ── a concluída não muda pela tabela ───────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa('o Igor não muda a descrição pela tabela',
    $c$update inspecao_irregularidades set descricao = 'outra' where id = 'c1202000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('nem põe peça pela tabela',
    $c$insert into irregularidade_pecas (id, inspecao_id, irregularidade_id, codigo) values
       ('c1204000-0000-4000-8000-000000000009', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001', 'X')$c$);
  select teste.recusa('nem tira a foto pela tabela', $c$delete from inspecao_fotos where id = 'c1203000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('nem muda o destaque pela tabela', $c$update inspecao_fotos set destaque = false where id = 'c1203000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('nem trata (o tratamento é do PCM)',
    $c$update inspecao_irregularidades set situacao = 'em_tratativa' where id = 'c1202000-0000-4000-8000-000000000001'$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.recusa_com('nem o PCM muda o que o inspetor registrou pela tabela',
    $c$update inspecao_irregularidades set descricao = 'outra' where id = 'c1202000-0000-4000-8000-000000000001'$c$, 'só pela revisão');
  select teste.recusa('nem a peça pela tabela (é pela revisão)',
    $c$update irregularidade_pecas set codigo = 'Y' where id = 'c1204000-0000-4000-8000-000000000001'$c$);
commit;

-- ── a revisão do Igor: tudo de uma vez ─────────────────────────────────────
-- a foto nova sobe antes (o bucket deixa quem pode editar pôr na pasta da concluída)
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o Igor põe a foto nova da revisão no bucket',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000002.jpg')$c$, 1);
  select teste.passa('e a do registro novo',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000003.jpg')$c$, 1);
  select teste.recusa('mas não troca a foto no lugar',
    $c$update storage.objects set name = name where name = 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000001.jpg'$c$);
  select teste.recusa('nem apaga a foto da concluída do bucket',
    $c$delete from storage.objects where name = 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000001.jpg'$c$);
  select teste.recusa('nem põe arquivo com outro nome na pasta',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/qualquer.jpg')$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.recusa('a Iara não põe foto na concluída do Igor',
    $c$insert into storage.objects (bucket_id, name)
       values ('inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000009.jpg')$c$);
  select teste.recusa_com('nem salva revisão na inspeção do Igor',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000009', 0,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","descricao":"da Iara"}]}')$c$, 'é de quem fez a inspeção e do PCM');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"carla@makroteste.com.br"}';
  select teste.recusa('a consulta, nem a revisão',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000009', 0, '{}')$c$);
commit;

-- uma revisão com uma parte errada não muda nada (tudo ou nada)
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa_com('a revisão com a peça sem nada é recusada inteira',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000008', 0,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","descricao":"Pastilha no fim (com a mudança)"}],
         "pecas":[{"id":"c1204000-0000-4000-8000-000000000008","irregularidade_id":"c1202000-0000-4000-8000-000000000001","codigo":"","descricao":" "}]}')$c$,
    'código ou da descrição');
commit;
select teste.confere('e a descrição não mudou (nada da revisão recusada ficou)',
  (select descricao = 'Pastilha no fim' from public.inspecao_irregularidades where id = 'c1202000-0000-4000-8000-000000000001')
  and (select revisao = 0 from public.inspecoes where id = 'c1200000-0000-4000-8000-000000000001')
  and (select count(*) = 0 from public.inspecao_revisoes where inspecao_id = 'c1200000-0000-4000-8000-000000000001'));

begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('a revisão 1 do Igor: corrige, completa, acrescenta, tira e destaca',
    (select (r->>'numero') = '1' and (r->>'mudancas')::int >= 8
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000001', 0,
       '{"irregularidades":[
           {"id":"c1202000-0000-4000-8000-000000000001","descricao":"Pastilha no fim, disco riscado","observacao":"Medido 2 mm","prioridade":1,"precisa_peca":true},
           {"id":"c1202000-0000-4000-8000-000000000002","novo":true,"item_id":"c1201000-0000-4000-8000-000000000002","descricao":"Vazamento no retentor","prioridade":3}],
         "registros":[{"id":"c1201000-0000-4000-8000-000000000002","novo":true,"sistema":"Diferencial","componente":"Retentor"}],
         "pecas":[{"id":"c1204000-0000-4000-8000-000000000001","quantidade":2,"unidade":"jg"},
                  {"id":"c1204000-0000-4000-8000-000000000003","irregularidade_id":"c1202000-0000-4000-8000-000000000002","codigo":"RET-77","descricao":"Retentor do pinhão","quantidade":1}],
         "fotos_novas":[{"id":"c1203000-0000-4000-8000-000000000002","item_id":"c1201000-0000-4000-8000-000000000001","largura":1200,"altura":900,"bytes":150000},
                        {"id":"c1203000-0000-4000-8000-000000000003","item_id":"c1201000-0000-4000-8000-000000000002","largura":900,"altura":1200,"bytes":120000,"destaque":true}],
         "fotos":[{"id":"c1203000-0000-4000-8000-000000000001","removida":true}],
         "obs_gerais":"Revisada depois da conversa com o PCM."}', 'Completei depois de medir.') r));
  select teste.confere('pedir a mesma revisão de novo (a resposta se perdeu) devolve a mesma, sem repetir',
    (select (r->>'numero') = '1' and (r->>'repetida') = 'true'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000001', 0,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","descricao":"de novo"}]}') r));
commit;
select teste.confere('a inspeção está na revisão 1, com o mesmo número e a mesma situação',
  (select revisao = 1 and situacao = 'concluida' and numero like 'INS-%' and obs_gerais = 'Revisada depois da conversa com o PCM.'
     from public.inspecoes where id = 'c1200000-0000-4000-8000-000000000001'));
select teste.confere('a linha da revisão: quem, o papel, o porquê e as mudanças',
  (select autor = 'Igor' and papel = 'inspetor' and numero = 1 and motivo = 'Completei depois de medir.' and jsonb_array_length(mudancas) >= 8
     from public.inspecao_revisoes where id = 'c1205000-0000-4000-8000-000000000001'));
select teste.confere('a revisão guarda o antes da descrição',
  (select bool_or(m->>'campo' = 'descricao' and m->>'de' = 'Pastilha no fim' and m->>'para' = 'Pastilha no fim, disco riscado')
     from public.inspecao_revisoes v, jsonb_array_elements(v.mudancas) m where v.id = 'c1205000-0000-4000-8000-000000000001'));
select teste.confere('a irregularidade mudou como pedido',
  (select descricao = 'Pastilha no fim, disco riscado' and observacao = 'Medido 2 mm' and prioridade = 1 and situacao = 'aguardando_analise'
     from public.inspecao_irregularidades where id = 'c1202000-0000-4000-8000-000000000001'));
select teste.confere('o registro novo é irregularidade, da revisão 1',
  (select resultado = 'irregular' and revisao = 1 and grupo = 'Diferencial' from public.inspecao_itens where id = 'c1201000-0000-4000-8000-000000000002'));
select teste.confere('a irregularidade nova entra na fila, da revisão 1, com a entrada no histórico',
  (select situacao = 'aguardando_analise' and revisao = 1 and origem = 'adicional' and grupo = 'Diferencial'
     from public.irregularidades_pcm where id = 'c1202000-0000-4000-8000-000000000002')
  and (select count(*) = 1 from public.irregularidade_historico
        where irregularidade_id = 'c1202000-0000-4000-8000-000000000002' and campo = 'entrada' and revisao = 1 and papel = 'inspetor'));
select teste.confere('o histórico da irregularidade tem cada campo, com o papel e a revisão',
  (select count(distinct campo) = 4 and bool_and(papel = 'inspetor' and revisao = 1 and autor = 'Igor')
     from public.irregularidade_historico
    where irregularidade_id = 'c1202000-0000-4000-8000-000000000001' and campo in ('descricao', 'observacao', 'prioridade', 'peca')));
select teste.confere('a peça mudou (2 jogos), com quem mudou',
  (select quantidade = 2 and unidade = 'jg' and alterada_por = 'Igor' and criada_por = 'Igor' and revisao is null
     from public.irregularidade_pecas where id = 'c1204000-0000-4000-8000-000000000001'));
select teste.confere('a peça nova, da revisão 1',
  (select codigo = 'RET-77' and revisao = 1 and criada_por = 'Igor' from public.irregularidade_pecas where id = 'c1204000-0000-4000-8000-000000000003'));
select teste.confere('a foto de antes saiu do relatório e ficou guardada (linha e arquivo)',
  (select removida_em is not null and removida_por = 'Igor' from public.inspecao_fotos where id = 'c1203000-0000-4000-8000-000000000001')
  and (select count(*) = 1 from storage.objects where name = 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000001.jpg'));
select teste.confere('as fotos novas, da revisão 1, assinadas por quem editou',
  (select count(*) = 2 and bool_and(revisao = 1 and autor = 'Igor') from public.inspecao_fotos
    where id in ('c1203000-0000-4000-8000-000000000002', 'c1203000-0000-4000-8000-000000000003'))
  and (select destaque from public.inspecao_fotos where id = 'c1203000-0000-4000-8000-000000000003'));
select teste.confere('a lista conta as fotos à vista, as peças e as irregularidades com peça (separadas)',
  (select fotos = 2 and pecas = 2 and irr_com_peca = 2 and revisao = 1 and irr_p1 = 1 and irr_p3 = 1 and pecas_sem_codigo = 0
     from public.inspecoes_resumo where id = 'c1200000-0000-4000-8000-000000000001'));
select teste.confere('a fila conta as fotos à vista da irregularidade',
  (select fotos = 1 and pecas = 1 from public.irregularidades_pcm where id = 'c1202000-0000-4000-8000-000000000001'));
select teste.confere('a baixa do mês não se repetiu (a situação não mudou)',
  (select count(*) = 1 from public.eventos where alvo = 'P-INSP-21' and tipo = 'prev_realizada'));

-- ── duas pessoas editando ao mesmo tempo: a segunda é avisada, e nada muda ──────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.recusa_com('o PCM, com a inspeção aberta antes da revisão 1, é avisado',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000002', 0,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","prioridade":2}]}')$c$, 'Outra revisão desta inspeção');
commit;
select teste.confere('e a marca da revisão não ficou presa', (select public.insp_revisando('c1200000-0000-4000-8000-000000000001') is null));
do $$
begin
  perform set_config('request.jwt.claims', '{"email":"mateus@makroteste.com.br"}', true);
  perform public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000002', 0,
    '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","prioridade":2}]}');
  raise notice '→ insp FALHOU: o conflito passou';
exception when sqlstate 'MK409' then
  raise notice '→ insp ok: o conflito vem com o código MK409';
end $$;
select teste.confere('e a prioridade continua a da revisão 1',
  (select prioridade = 1 from public.inspecao_irregularidades where id = 'c1202000-0000-4000-8000-000000000001'));

-- o PCM, com a inspeção aberta de novo (revisão 1), edita também
insert into storage.objects (bucket_id, name) values
  ('inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-0000000000a1.jpg');
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('o PCM salva a revisão 2 (o código da peça e o nome do registro)',
    (select (r->>'numero') = '2'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000002', 1,
       '{"registros":[{"id":"c1201000-0000-4000-8000-000000000002","componente":"Retentor do pinhão"}],
         "pecas":[{"id":"c1204000-0000-4000-8000-000000000003","codigo":"RET-78"}],
         "pecas_removidas":[],
         "fotos":[{"id":"c1203000-0000-4000-8000-000000000001","removida":false}]}') r));
  select teste.confere('nada mudou: nenhuma revisão nova',
    (select (r->>'vazia') = 'true' and (r->>'numero') = '2'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000003', 2,
       '{"pecas":[{"id":"c1204000-0000-4000-8000-000000000003","codigo":"RET-78"}]}') r));
  select teste.recusa_com('o registro do checklist não muda de nome',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000003', 'c1205000-0000-4000-8000-000000000004', 0,
       ('{"registros":[{"id":"' || (select id from inspecao_itens where inspecao_id = 'c1200000-0000-4000-8000-000000000003' and componente_id is not null limit 1) || '","sistema":"Outro"}]}')::jsonb)$c$,
    'não muda de nome');
  select teste.recusa_com('a irregularidade não fica sem descrição',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000004', 2,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","descricao":""}]}')$c$, 'sem a descrição');
  select teste.confere('a revisão não trata: a situação mandada junto não muda nada',
    (select (r->>'vazia') = 'true'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000004', 2,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000001","situacao":"concluida","os_protheus":"123"}]}') r)
    and (select situacao = 'aguardando_analise' and os_protheus = '' from inspecao_irregularidades where id = 'c1202000-0000-4000-8000-000000000001'));
  select teste.recusa_com('a mesma foto duas vezes, não',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000004', 2,
       '{"fotos_novas":[{"id":"c1203000-0000-4000-8000-000000000002","item_id":"c1201000-0000-4000-8000-000000000001"}]}')$c$,
    'já está na inspeção');
  select teste.recusa('a foto nova presa a registro de outra inspeção, não',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000004', 2,
       jsonb_build_object('fotos_novas', jsonb_build_array(jsonb_build_object('id', 'c1203000-0000-4000-8000-0000000000a1',
         'item_id', (select id from inspecao_itens where inspecao_id = 'c1200000-0000-4000-8000-000000000003' limit 1)))))$c$);
  select teste.recusa_com('a feita fora não se edita pela revisão',
    $c$select public.salvar_revisao_inspecao('a1100000-0000-4000-8000-000000000010', 'c1205000-0000-4000-8000-000000000004', 0, '{}')$c$,
    'feita fora do sistema');
commit;
select teste.confere('a revisão 2: o PCM, o papel, e o nome novo chegou na irregularidade e no histórico',
  (select autor = 'Mateus' and papel = 'pcm' from public.inspecao_revisoes where id = 'c1205000-0000-4000-8000-000000000002')
  and (select componente = 'Retentor do pinhão' from public.inspecao_irregularidades where id = 'c1202000-0000-4000-8000-000000000002')
  and (select count(*) = 1 from public.irregularidade_historico
        where irregularidade_id = 'c1202000-0000-4000-8000-000000000002' and campo = 'componente' and papel = 'pcm' and revisao = 2));
select teste.confere('a foto devolvida volta a contar',
  (select removida_em is null and removida_por = '' from public.inspecao_fotos where id = 'c1203000-0000-4000-8000-000000000001')
  and (select fotos = 3 from public.inspecoes_resumo where id = 'c1200000-0000-4000-8000-000000000001'));

-- o limite de fotos por registro vale na revisão
insert into storage.objects (bucket_id, name)
select 'inspecoes', 'fotos/c1200000-0000-4000-8000-000000000001/c12030f0-0000-4000-8000-00000000000' || n || '.jpg' from generate_series(1, 7) n;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa_com('a nona foto do registro, não',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000005', 2,
       (select jsonb_build_object('fotos_novas', jsonb_agg(jsonb_build_object('id', 'c12030f0-0000-4000-8000-00000000000' || n,
          'item_id', 'c1201000-0000-4000-8000-000000000001', 'largura', 10, 'altura', 10, 'bytes', 10))) from generate_series(1, 7) n))$c$,
    'Cabem até 8 fotos');
  select teste.recusa_com('a foto que não subiu, não',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000005', 2,
       '{"fotos_novas":[{"id":"c1203000-0000-4000-8000-000000000099","item_id":"c1201000-0000-4000-8000-000000000001"}]}')$c$,
    'ainda não chegou');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.recusa_com('a Iara não edita a do Igor',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000006', 2, '{}')$c$,
    'é de quem fez a inspeção');
  select teste.confere('a Iara edita a dela (acrescenta a irregularidade que viu depois)',
    (select (r->>'numero') = '1'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000002', 'c1205000-0000-4000-8000-000000000006', 0,
       '{"registros":[{"id":"c1201000-0000-4000-8000-000000000003","novo":true,"sistema":"Iluminação","componente":"Lanterna traseira"}],
         "irregularidades":[{"id":"c1202000-0000-4000-8000-000000000003","novo":true,"item_id":"c1201000-0000-4000-8000-000000000003",
                             "descricao":"Lente quebrada","prioridade":3}]}') r));
commit;

-- ── a versão nova do relatório depois da revisão: quem fez gera a dele; a anterior fica ──────────────────────────
-- a v1 (antes da revisão) — no teste, gravada agora: o gatilho confere a revisão depois da última versão
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('a v1 da Iara (a revisão dela é de antes: a v1 vem depois)',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values
       ('c1207000-0000-4000-8000-000000000001', 'c1200000-0000-4000-8000-000000000002', 1, 'Iara')$c$, 1);
  select teste.passa('pronta', $c$update inspecao_relatorios set situacao = 'pronto',
       caminho = 'relatorios/c1200000-0000-4000-8000-000000000002/INS-v1-1.pdf' where id = 'c1207000-0000-4000-8000-000000000001'$c$, 1);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.recusa_com('sem revisão depois da v1, a v2 é do PCM',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values
       ('c1207000-0000-4000-8000-000000000002', 'c1200000-0000-4000-8000-000000000002', 2, 'Iara')$c$, 'é do PCM');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.confere('a Iara revisa de novo (a prioridade)',
    (select (r->>'numero') = '2'
       from public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000002', 'c1205000-0000-4000-8000-000000000007', 1,
       '{"irregularidades":[{"id":"c1202000-0000-4000-8000-000000000003","prioridade":2}]}') r));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('e gera a v2 dela', $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values
       ('c1207000-0000-4000-8000-000000000002', 'c1200000-0000-4000-8000-000000000002', 2, 'Iara')$c$, 1);
  select teste.recusa('a v1 continua como estava (pronta não muda)',
    $c$update inspecao_relatorios set caminho = 'relatorios/c1200000-0000-4000-8000-000000000002/outro.pdf'
       where id = 'c1207000-0000-4000-8000-000000000001'$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.recusa('o Igor não gera versão da inspeção da Iara',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values
       ('c1207000-0000-4000-8000-000000000003', 'c1200000-0000-4000-8000-000000000002', 3, 'Igor')$c$);
commit;
select teste.confere('a v1 ficou igual (pronta, no mesmo arquivo)',
  (select situacao = 'pronto' and caminho = 'relatorios/c1200000-0000-4000-8000-000000000002/INS-v1-1.pdf'
     from public.inspecao_relatorios where id = 'c1207000-0000-4000-8000-000000000001'));

-- ── o acompanhamento: o inspetor e o PCM juntos ────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.passa('o PCM trata (como sempre)',
    $c$update inspecao_irregularidades set situacao = 'aguardando_material', encaminhamento = 'Comprar' where id = 'c1202000-0000-4000-8000-000000000001'$c$, 1);
  select teste.confere('e o histórico do tratamento sai com o papel do PCM',
    (select count(*) = 2 and bool_and(papel = 'pcm' and revisao is null) from irregularidade_historico
      where irregularidade_id = 'c1202000-0000-4000-8000-000000000001' and campo in ('situacao', 'encaminhamento')));
  select teste.passa('e pede complemento ao inspetor',
    $c$insert into irregularidade_comentarios (id, inspecao_id, irregularidade_id, texto, pede_resposta, autor, papel)
       values ('c1206000-0000-4000-8000-000000000001', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001',
               ' Qual a medida do disco? ', true, 'Outro', 'inspetor')$c$, 1);
  select teste.confere('a conversa é assinada pelo banco',
    (select autor = 'Mateus' and papel = 'pcm' and texto = 'Qual a medida do disco?' from irregularidade_comentarios
      where id = 'c1206000-0000-4000-8000-000000000001'));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('o inspetor vê a pergunta esperando por ele',
    (select pergunta_de = 'Mateus' and pergunta_papel = 'pcm' and comentarios = 1 from irregularidades_pcm
      where id = 'c1202000-0000-4000-8000-000000000001'));
  select teste.confere('o inspetor lê o tratamento, o histórico, a revisão e as peças',
    (select situacao = 'aguardando_material' from irregularidades_pcm where id = 'c1202000-0000-4000-8000-000000000001')
    and (select count(*) > 0 from irregularidade_historico where irregularidade_id = 'c1202000-0000-4000-8000-000000000001')
    and (select count(*) = 2 from inspecao_revisoes where inspecao_id = 'c1200000-0000-4000-8000-000000000001')
    and (select count(*) = 2 from pecas_das_irregularidades where inspecao_id = 'c1200000-0000-4000-8000-000000000001'));
  select teste.passa('e responde',
    $c$insert into irregularidade_comentarios (id, inspecao_id, irregularidade_id, texto)
       values ('c1206000-0000-4000-8000-000000000002', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001',
               'Disco com 2 mm abaixo do mínimo.')$c$, 1);
  select teste.confere('respondida, a pergunta sai da espera',
    (select pergunta_de is null and comentarios = 2 from irregularidades_pcm where id = 'c1202000-0000-4000-8000-000000000001'));
  select teste.recusa('a conversa não se reescreve', $c$update irregularidade_comentarios set texto = 'outro' where id = 'c1206000-0000-4000-8000-000000000002'$c$);
  select teste.recusa('nem se apaga', $c$delete from irregularidade_comentarios where id = 'c1206000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('o inspetor não trata (a situação é do PCM)',
    $c$update inspecao_irregularidades set situacao = 'concluida' where id = 'c1202000-0000-4000-8000-000000000001'$c$);
  select teste.recusa('o histórico não se escreve pela tabela',
    $c$insert into irregularidade_historico (irregularidade_id, autor, campo) values ('c1202000-0000-4000-8000-000000000001', 'Igor', 'x')$c$);
  select teste.recusa('nem a revisão',
    $c$insert into inspecao_revisoes (id, inspecao_id, numero, autor) values ('c1205000-0000-4000-8000-000000000099', 'c1200000-0000-4000-8000-000000000001', 9, 'Igor')$c$);
  select teste.recusa('o inspetor continua sem ler a fita', $c$select 1 from public.eventos$c$);
  select teste.recusa('nem o painel de OS', $c$select 1 from storage.objects where bucket_id = 'painel-os'$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('a Iara começa outra livre (rascunho)',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, modo)
       values ('c1200000-0000-4000-8000-000000000004', 'T-808', 'Iara', 'Iara', '2026-12-16', 'livre')$c$, 1);
  select teste.passa('com uma irregularidade',
    $c$insert into inspecao_itens (id, inspecao_id, grupo, componente, resultado)
       values ('c1201000-0000-4000-8000-000000000004', 'c1200000-0000-4000-8000-000000000004', 'Motor', 'Correia', 'irregular')$c$, 1);
  select teste.passa('a irregularidade',
    $c$insert into inspecao_irregularidades (id, inspecao_id, item_id, origem, componente, descricao, prioridade)
       values ('c1202000-0000-4000-8000-000000000004', 'c1200000-0000-4000-8000-000000000004', 'c1201000-0000-4000-8000-000000000004',
               'adicional', 'x', 'Correia trincada', 2)$c$, 1);
  select teste.recusa_com('a conversa começa na concluída (no rascunho, não)',
    $c$insert into irregularidade_comentarios (id, inspecao_id, irregularidade_id, texto)
       values ('c1206000-0000-4000-8000-000000000009', 'c1200000-0000-4000-8000-000000000004', 'c1202000-0000-4000-8000-000000000004', 'x')$c$,
    'começa quando a inspeção é concluída');
  select teste.recusa_com('nem a revisão no rascunho',
    $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000004', 'c1205000-0000-4000-8000-000000000097', 0, '{}')$c$,
    'é de quem fez a inspeção');
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"carla@makroteste.com.br"}';
  select teste.confere('a consulta não vê nada do acompanhamento',
    (select count(*) = 0 from irregularidade_comentarios) and (select count(*) = 0 from irregularidade_pecas)
    and (select count(*) = 0 from inspecao_revisoes) and (select count(*) = 0 from pecas_das_irregularidades));
  select teste.recusa('nem escreve na conversa',
    $c$insert into irregularidade_comentarios (id, inspecao_id, irregularidade_id, texto)
       values ('c1206000-0000-4000-8000-000000000009', 'c1200000-0000-4000-8000-000000000001', 'c1202000-0000-4000-8000-000000000001', 'x')$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select teste.confere('a operação também não', (select count(*) = 0 from irregularidade_comentarios) and (select count(*) = 0 from irregularidade_pecas));
commit;
begin; set local role anon; set local request.jwt.claims = '{}';
  select teste.recusa('sem entrar, nem o que o banco tem', $c$select public.insp_recursos()$c$);
  select teste.recusa('nem a revisão', $c$select public.salvar_revisao_inspecao('c1200000-0000-4000-8000-000000000001', 'c1205000-0000-4000-8000-000000000098', 2, '{}')$c$);
commit;

-- ── apagar leva o que o 12 acrescentou ─────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.confere('o PCM apaga a inspeção revisada: a peça, a conversa e as revisões saem junto',
    (select (r->>'baixa') = 'desfeita' and (r->'arquivos') ? 'fotos/c1200000-0000-4000-8000-000000000001/c1203000-0000-4000-8000-000000000002.jpg'
       from public.apagar_inspecao('c1200000-0000-4000-8000-000000000001', 'Teste da quarta etapa.') r));
commit;
select teste.confere('nada dela ficou nas tabelas novas',
  (select count(*) = 0 from public.irregularidade_pecas where inspecao_id = 'c1200000-0000-4000-8000-000000000001')
  and (select count(*) = 0 from public.irregularidade_comentarios where inspecao_id = 'c1200000-0000-4000-8000-000000000001')
  and (select count(*) = 0 from public.inspecao_revisoes where inspecao_id = 'c1200000-0000-4000-8000-000000000001'));
select teste.confere('e a linha das apagadas conta o que saiu (peças, conversa, revisões)',
  (select (resumo->>'pecas')::int = 2 and (resumo->>'comentarios')::int = 2 and (resumo->>'revisoes')::int = 2
     from public.inspecoes_apagadas where id = 'c1200000-0000-4000-8000-000000000001'));
