-- As inspeções (sql/09_inspecoes.sql) contra um Postgres de verdade: o que cada papel pode, e o que o banco recusa.
-- Roda pelo testes/politicas.sh, depois das migrações. Cada conferência escreve "→ insp ok: …" ou "→ insp FALHOU: …";
-- o politicas.sh conta. Dado inventado: frotas e pessoas de teste.
\set ON_ERROR_STOP on

-- as ajudas do teste (fora do public, para não parecerem do site)
create schema if not exists teste;
grant usage on schema teste to authenticated, anon;

-- tem de passar (e mexer em `esperado` linhas, quando dito)
create or replace function teste.passa(rotulo text, cmd text, esperado bigint default null) returns void
language plpgsql as $$
declare n bigint;
begin
  execute cmd;
  get diagnostics n = row_count;
  if esperado is null or n = esperado then raise notice '→ insp ok: %', rotulo;
  else raise notice '→ insp FALHOU: % (mexeu em % linhas, esperava %)', rotulo, n, esperado; end if;
exception when others then
  raise notice '→ insp FALHOU: % (recusado: %)', rotulo, sqlerrm;
end $$;

-- tem de ser recusado: erro, ou nenhuma linha mexida (a RLS esconde a linha em vez de dar erro)
create or replace function teste.recusa(rotulo text, cmd text) returns void
language plpgsql as $$
declare n bigint;
begin
  execute cmd;
  get diagnostics n = row_count;
  if n = 0 then raise notice '→ insp ok: % (nada mudou)', rotulo;
  else raise notice '→ insp FALHOU: % (passou: % linhas)', rotulo, n; end if;
exception when others then
  raise notice '→ insp ok: % (recusado: %)', rotulo, sqlerrm;
end $$;

-- a recusa tem de trazer esta frase (a mensagem é o que a pessoa lê na tela)
create or replace function teste.recusa_com(rotulo text, cmd text, trecho text) returns void
language plpgsql as $$
begin
  execute cmd;
  raise notice '→ insp FALHOU: % (passou)', rotulo;
exception when others then
  if position(trecho in sqlerrm) > 0 then raise notice '→ insp ok: % (%)', rotulo, sqlerrm;
  else raise notice '→ insp FALHOU: % (recusado com outra mensagem: %)', rotulo, sqlerrm; end if;
end $$;

create or replace function teste.confere(rotulo text, cond boolean) returns void
language plpgsql as $$
begin
  if coalesce(cond, false) then raise notice '→ insp ok: %', rotulo;
  else raise notice '→ insp FALHOU: %', rotulo; end if;
end $$;

grant execute on all functions in schema teste to authenticated, anon;

-- a equipe do teste
insert into public.pessoas (email, nome, papel) values
  ('igor@makroteste.com.br', 'Igor', 'inspetor'),
  ('iara@makroteste.com.br', 'Iara', 'inspetor')
on conflict (email) do update set papel = excluded.papel;
update public.pessoas set inspecoes_admin = true where nome = 'Mateus';

-- o cadastro antigo de veículos, como no projeto (com o tipo), e frotas na fita
create table if not exists public.veiculos (id uuid primary key default gen_random_uuid(), frota text not null, tipo text, ativo boolean not null default true);
insert into public.veiculos (frota, tipo) values ('T-101', 'Cavalo mecânico'), ('T-202', 'Implemento');
insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados) values
  ('insp-f1', 'Mateus', 'criada', 'movimentacao', 'M-T1', '{"frota":"T-101"}'),
  ('insp-f2', 'Mateus', 'criada', 'preventiva', 'P-T1', '{"frota":"t 303"}');

\set ON_ERROR_STOP off

\echo '── 15. Inspeções: o inspetor preenche e conclui; o PCM trata; o banco trava o resto'

-- ── o checklist ────────────────────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('o inspetor lê o checklist de partida (19 grupos)', (select count(*) = 19 from checklist_grupos));
  select teste.confere('ve_inspecoes do inspetor', public.ve_inspecoes());
  select teste.confere('o inspetor não lê a fita', (select count(*) = 0 from eventos));
  select teste.confere('o inspetor lê só a própria linha da equipe', (select count(*) = 1 from pessoas));
  select teste.recusa('o inspetor sem a marca não cadastra componente',
    $c$insert into checklist_componentes (grupo_id, nome) select id, 'Componente do Igor' from checklist_grupos where nome = 'Motor'$c$);
commit;

begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  select teste.recusa('o PCM sem a marca não cadastra componente',
    $c$insert into checklist_componentes (grupo_id, nome) select id, 'Componente do Lucas' from checklist_grupos where nome = 'Motor'$c$);
  select teste.recusa('o PCM sem a marca não desativa grupo',
    $c$update checklist_grupos set ativo = false where nome = 'Cardan'$c$);
commit;

begin; set local role authenticated; set local request.jwt.claims = '{"email":"mateus@makroteste.com.br"}';
  select teste.passa('quem tem a marca cadastra componente',
    $c$insert into checklist_componentes (grupo_id, nome, ordem) select id, 'Mangueiras de ar', 10 from checklist_grupos where nome = 'Mangueiras e conexões'$c$, 1);
  select teste.recusa_com('o mesmo componente duas vezes no grupo, não',
    $c$insert into checklist_componentes (grupo_id, nome) select id, '  mangueiras DE AR ' from checklist_grupos where nome = 'Mangueiras e conexões'$c$, 'duplicate');
  select teste.passa('quem tem a marca desativa componente',
    $c$update checklist_componentes set ativo = false where nome = 'Corote de água'$c$, 1);
  select teste.confere('o checklist guarda quem mexeu', (select atualizado_por = 'Mateus' from checklist_componentes where nome = 'Corote de água'));
  select teste.recusa('ninguém apaga componente (desativa)', $c$delete from checklist_componentes where nome = 'Mangueiras de ar'$c$);
commit;

-- ── as frotas da Nova inspeção ─────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.confere('frotas: a do cadastro e da fita vem uma vez, com o tipo',
    (select count(*) = 1 from public.frotas_inspecao() where frota = 'T-101' and tipo = 'Cavalo mecânico' and na_fita and no_cadastro));
  select teste.confere('frotas: a só do cadastro', (select count(*) = 1 from public.frotas_inspecao() where frota = 'T-202' and not na_fita));
  select teste.confere('frotas: a só da fita', (select count(*) = 1 from public.frotas_inspecao() where frota = 't 303' and not no_cadastro));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select teste.confere('frotas: a operação não recebe a lista', (select count(*) = 0 from public.frotas_inspecao()));
commit;

-- ── o inspetor abre a inspeção ─────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('o inspetor abre a inspeção',
    $c$insert into inspecoes (id, frota, tipo_veiculo, inspetor, registrada_por, data, local)
       values ('11111111-1111-4111-8111-111111111111', 'T-101', 'Cavalo mecânico', 'Outro Nome', 'Outro Nome', '2026-12-15', 'Oficina de teste')$c$, 1);
  select teste.confere('o banco põe o inspetor: quem entrou',
    (select inspetor = 'Igor' and registrada_por = 'Igor' and situacao = 'rascunho' and numero is null
       from inspecoes where id = '11111111-1111-4111-8111-111111111111'));
  select teste.confere('a inspeção nasce com a cópia do checklist ativo (42 componentes, menos 1 desativado, mais 1 novo)',
    (select count(*) = 42 from inspecao_itens where inspecao_id = '11111111-1111-4111-8111-111111111111'));
  select teste.recusa('o inspetor não insere item à mão',
    $c$insert into inspecao_itens (inspecao_id, componente_id, grupo, componente)
       select '11111111-1111-4111-8111-111111111111', id, 'X', 'Y' from checklist_componentes where nome = 'Corote de água'$c$);
  select teste.recusa_com('importar relatório antigo não é do inspetor',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, origem)
       values ('33333333-3333-4333-8333-333333333333', 'T-202', 'Fulano do PDF', 'Igor', '2026-11-01', 'importada')$c$, 'Importar relatório antigo é do PCM');
  select teste.passa('o inspetor responde OK num item',
    $c$update inspecao_itens set resultado = 'ok' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Sensor de fase'$c$, 1);
  select teste.passa('o inspetor marca irregularidade num item',
    $c$update inspecao_itens set resultado = 'irregular' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Bornes'$c$, 1);
  select teste.passa('e registra a irregularidade do checklist',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, componente_id, componente, descricao, prioridade)
       select 'aaaaaaaa-0000-4000-8000-000000000001', inspecao_id, 'checklist', componente_id, 'nome errado', 'Borne oxidado', 2
         from inspecao_itens where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Bornes'$c$, 1);
  select teste.confere('o nome do componente vem do checklist, não do que foi mandado',
    (select componente = 'Bornes' and grupo = 'Baterias' from inspecao_irregularidades where id = 'aaaaaaaa-0000-4000-8000-000000000001'));
  select teste.passa('e uma irregularidade adicional, fora do checklist',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, grupo, componente, descricao, observacao, prioridade, situacao, analise)
       values ('aaaaaaaa-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'adicional', 'Carroceria',
               'Suporte do estepe', 'Suporte trincado', 'solda', 1, 'concluida', 'tentando pular')$c$, 1);
  select teste.confere('o tratamento não vem do inspetor: nasce aguardando análise',
    (select situacao = 'aguardando_analise' and analise = '' from inspecao_irregularidades where id = 'aaaaaaaa-0000-4000-8000-000000000002'));
  select teste.recusa_com('adicional não pode apontar item do checklist',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, componente_id, componente, descricao, prioridade)
       select 'aaaaaaaa-0000-4000-8000-000000000003', inspecao_id, 'adicional', componente_id, 'x', 'y', 1
         from inspecao_itens where inspecao_id = '11111111-1111-4111-8111-111111111111' limit 1$c$, 'check');
  select teste.passa('a foto da irregularidade (só o caminho)',
    $c$insert into inspecao_fotos (id, inspecao_id, irregularidade_id, largura, altura, bytes, autor)
       values ('bbbbbbbb-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 1600, 1200, 250000, 'Igor')$c$, 1);
  select teste.confere('o caminho da foto é montado pelo banco',
    (select caminho = 'fotos/11111111-1111-4111-8111-111111111111/bbbbbbbb-0000-4000-8000-000000000001.jpg'
       from inspecao_fotos where id = 'bbbbbbbb-0000-4000-8000-000000000001'));
  select teste.passa('a foto no bucket, na pasta do próprio rascunho',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'fotos/11111111-1111-4111-8111-111111111111/bbbbbbbb-0000-4000-8000-000000000001.jpg')$c$, 1);
  select teste.recusa('relatório de rascunho no bucket, não',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'relatorios/11111111-1111-4111-8111-111111111111/x.pdf')$c$);
  select teste.recusa('fora das pastas do bucket, não',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'qualquer.jpg')$c$);
  select teste.recusa_com('concluir com obrigatório sem resposta, o banco recusa',
    $c$update inspecoes set situacao = 'concluida' where id = '11111111-1111-4111-8111-111111111111'$c$, 'itens obrigatórios sem resposta');
commit;

-- outra inspetora não mexe no rascunho do Igor
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.confere('a outra inspetora vê a inspeção do Igor', (select count(*) = 1 from inspecoes where id = '11111111-1111-4111-8111-111111111111'));
  select teste.recusa('mas não responde item dela', $c$update inspecao_itens set resultado = 'ok' where inspecao_id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('nem muda o cabeçalho', $c$update inspecoes set local = 'Outro' where id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('nem registra irregularidade nela',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, componente, descricao, prioridade)
       values ('aaaaaaaa-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111', 'adicional', 'x', 'y', 1)$c$);
  select teste.recusa('nem apaga a irregularidade', $c$delete from inspecao_irregularidades where inspecao_id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('nem grava foto na pasta dele',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'fotos/11111111-1111-4111-8111-111111111111/zz.jpg')$c$);
commit;

-- a operação, a consulta, quem não tem papel e o anônimo não veem nada
begin; set local role authenticated; set local request.jwt.claims = '{"email":"pedro@makroteste.com.br"}';
  select teste.confere('a operação não vê inspeção', (select count(*) = 0 from inspecoes) and (select count(*) = 0 from inspecao_irregularidades));
  select teste.confere('a operação não vê o checklist', (select count(*) = 0 from checklist_grupos));
  select teste.confere('a operação não vê os arquivos', (select count(*) = 0 from storage.objects where bucket_id = 'inspecoes'));
  select teste.recusa('a operação não abre inspeção',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data) values ('44444444-4444-4444-8444-444444444444', 'T-202', 'Pedro', 'Pedro', '2026-12-15')$c$);
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"visitante@makroteste.com.br"}';
  select teste.confere('a consulta não vê inspeção', (select count(*) = 0 from inspecoes_resumo));
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"email":"beltrano.teste@gmail.com"}';
  select teste.confere('conta sem papel não vê inspeção', (select count(*) = 0 from inspecoes) and (select count(*) = 0 from irregularidades_pcm));
commit;
begin; set local role anon;
  select teste.recusa('o anônimo não lê inspeção', $c$select * from inspecoes$c$);
  select teste.recusa('o anônimo não pede a lista de frotas', $c$select * from public.frotas_inspecao()$c$);
commit;

-- ── o Igor termina e conclui ───────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"igor@makroteste.com.br"}';
  select teste.passa('não se aplica, por enquanto sem justificativa',
    $c$update inspecao_itens set resultado = 'na' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Cruzetas'$c$, 1);
  select teste.passa('o resto OK',
    $c$update inspecao_itens set resultado = 'ok' where inspecao_id = '11111111-1111-4111-8111-111111111111' and resultado = 'pendente'$c$);
  select teste.recusa_com('"não se aplica" sem justificativa não conclui',
    $c$update inspecoes set situacao = 'concluida' where id = '11111111-1111-4111-8111-111111111111'$c$, 'sem justificativa');
  select teste.passa('a justificativa',
    $c$update inspecao_itens set justificativa = 'Frota sem cardan intermediário (teste)' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Cruzetas'$c$, 1);
  select teste.passa('um item volta de irregular para OK, com a irregularidade ainda presa',
    $c$update inspecao_itens set resultado = 'ok' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Bornes'$c$, 1);
  select teste.recusa_com('irregularidade presa a item que não está irregular não conclui',
    $c$update inspecoes set situacao = 'concluida' where id = '11111111-1111-4111-8111-111111111111'$c$, 'não está irregular');
  select teste.passa('o item volta a irregular',
    $c$update inspecao_itens set resultado = 'irregular' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Bornes'$c$, 1);
  select teste.passa('irregularidade sem descrição (rascunho aceita)',
    $c$update inspecao_irregularidades set descricao = '' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$, 1);
  select teste.recusa_com('irregularidade sem descrição não conclui',
    $c$update inspecoes set situacao = 'concluida' where id = '11111111-1111-4111-8111-111111111111'$c$, 'sem descrição ou prioridade');
  select teste.passa('a descrição de volta',
    $c$update inspecao_irregularidades set descricao = 'Borne oxidado' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$, 1);
  select teste.passa('o inspetor conclui',
    $c$update inspecoes set situacao = 'concluida', obs_gerais = 'Inspeção de teste.' where id = '11111111-1111-4111-8111-111111111111'$c$, 1);
  select teste.confere('o banco deu o número e a hora',
    (select numero ~ '^INS-\d{4}-0001$' and concluida_em is not null from inspecoes where id = '11111111-1111-4111-8111-111111111111'));
  select teste.confere('as duas irregularidades entraram na fila do PCM (histórico de entrada)',
    (select count(*) = 2 from irregularidade_historico h join inspecao_irregularidades r on r.id = h.irregularidade_id
      where r.inspecao_id = '11111111-1111-4111-8111-111111111111' and h.campo = 'entrada'));
  select teste.recusa('concluída, o checklist não muda',
    $c$update inspecao_itens set resultado = 'ok' where inspecao_id = '11111111-1111-4111-8111-111111111111' and componente = 'Cruzetas'$c$);
  select teste.recusa('concluída, o cabeçalho não muda', $c$update inspecoes set local = 'Outro' where id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('concluída, a irregularidade não muda', $c$update inspecao_irregularidades set descricao = 'outra' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$);
  select teste.recusa('concluída, a irregularidade não sai', $c$delete from inspecao_irregularidades where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$);
  select teste.recusa('concluída, não recebe irregularidade nova',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, componente, descricao, prioridade)
       values ('aaaaaaaa-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'adicional', 'x', 'y', 1)$c$);
  select teste.recusa('concluída, a foto não sai', $c$delete from inspecao_fotos where inspecao_id = '11111111-1111-4111-8111-111111111111'$c$);
  select teste.recusa('concluída, o arquivo da foto não sai do bucket',
    $c$delete from storage.objects where bucket_id = 'inspecoes' and name like 'fotos/11111111-1111-4111-8111-111111111111/%'$c$);
  select teste.recusa('o inspetor não trata a irregularidade',
    $c$update inspecao_irregularidades set situacao = 'em_tratativa' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$);
  select teste.recusa('ninguém escreve no histórico à mão',
    $c$insert into irregularidade_historico (irregularidade_id, autor, campo) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Igor', 'situacao')$c$);
  -- o relatório: a v1 sai na conclusão
  select teste.passa('o inspetor gera a v1 do relatório',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values ('cccccccc-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 1, 'Igor')$c$, 1);
  select teste.passa('o PDF da v1 no bucket',
    $c$insert into storage.objects (bucket_id, name) values ('inspecoes', 'relatorios/11111111-1111-4111-8111-111111111111/v1.pdf')$c$, 1);
  select teste.recusa_com('pronto, só com o arquivo na pasta da inspeção',
    $c$update inspecao_relatorios set situacao = 'pronto', caminho = 'relatorios/outra/v1.pdf' where id = 'cccccccc-0000-4000-8000-000000000001'$c$, 'pasta da inspeção');
  select teste.passa('a v1 fica pronta',
    $c$update inspecao_relatorios set situacao = 'pronto', caminho = 'relatorios/11111111-1111-4111-8111-111111111111/v1.pdf', bytes = 1000, resumo = '{"ok":40}' where id = 'cccccccc-0000-4000-8000-000000000001'$c$, 1);
  select teste.recusa('pronta, a v1 não muda',
    $c$update inspecao_relatorios set bytes = 2 where id = 'cccccccc-0000-4000-8000-000000000001'$c$);
  select teste.recusa_com('a v2 é do PCM',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values ('cccccccc-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 2, 'Igor')$c$, 'do PCM');
commit;

-- ── o PCM trata ────────────────────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  select teste.passa('o PCM registra a análise e a situação',
    $c$update inspecao_irregularidades set situacao = 'aguardando_material', analise = 'Trocar o borne', responsavel = 'Oficina',
         os_protheus = '123456', proxima_parada = true where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$, 1);
  select teste.confere('o banco carimba quem tratou',
    (select tratada_por = 'Lucas' and tratada_em is not null from inspecao_irregularidades where id = 'aaaaaaaa-0000-4000-8000-000000000001'));
  select teste.confere('o histórico guarda campo por campo (5 mudanças)',
    (select count(*) = 5 from irregularidade_historico where irregularidade_id = 'aaaaaaaa-0000-4000-8000-000000000001' and campo <> 'entrada' and autor = 'Lucas'));
  select teste.confere('o histórico guarda de onde veio',
    (select de = 'aguardando_analise' and para = 'aguardando_material' from irregularidade_historico
      where irregularidade_id = 'aaaaaaaa-0000-4000-8000-000000000001' and campo = 'situacao'));
  select teste.recusa_com('o PCM não reescreve o que o inspetor registrou',
    $c$update inspecao_irregularidades set descricao = 'outra coisa' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$, 'não muda depois');
  select teste.recusa('situação que não existe, não',
    $c$update inspecao_irregularidades set situacao = 'resolvida' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$c$);
  select teste.recusa('o PCM não muda o histórico', $c$update irregularidade_historico set autor = 'X'$c$);
  select teste.recusa('o PCM não apaga o histórico', $c$delete from irregularidade_historico$c$);
  select teste.recusa_com('a v3 sem a v2, não',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values ('cccccccc-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 3, 'Lucas')$c$, 'próxima versão');
  select teste.passa('o PCM gera a v2 depois do tratamento',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values ('cccccccc-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 2, 'Lucas')$c$, 1);
  select teste.confere('a v1 continua guardada', (select count(*) = 2 from inspecao_relatorios where inspecao_id = '11111111-1111-4111-8111-111111111111'));
  select teste.confere('o resumo da inspeção conta certo',
    (select itens_total = 42 and itens_irregulares = 1 and itens_na = 1 and itens_ok = 40 and itens_pendentes = 0
        and irr_checklist = 1 and irr_adicionais = 1 and irr_p1 = 1 and irr_p2 = 1 and fotos = 1 and relatorio_versao = 2
       from inspecoes_resumo where id = '11111111-1111-4111-8111-111111111111'));
  select teste.confere('a fila do PCM traz a inspeção junto',
    (select count(*) = 2 from irregularidades_pcm where numero like 'INS-%' and frota = 'T-101' and inspecao_situacao = 'concluida'));
commit;

-- ── descartar um rascunho ──────────────────────────────────────────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"iara@makroteste.com.br"}';
  select teste.passa('a Iara abre um rascunho',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data) values ('22222222-2222-4222-8222-222222222222', 't 303', 'Iara', 'Iara', '2026-12-15')$c$, 1);
  select teste.passa('e descarta', $c$update inspecoes set situacao = 'descartada' where id = '22222222-2222-4222-8222-222222222222'$c$, 1);
  select teste.recusa('descartado não volta', $c$update inspecoes set situacao = 'rascunho' where id = '22222222-2222-4222-8222-222222222222'$c$);
  select teste.recusa('relatório de inspeção descartada, não',
    $c$insert into inspecao_relatorios (id, inspecao_id, versao, gerado_por) values ('cccccccc-0000-4000-8000-000000000009', '22222222-2222-4222-8222-222222222222', 1, 'Iara')$c$);
commit;

-- ── a importação (fase 2): só o PCM, e o inspetor é o do PDF ───────────────
begin; set local role authenticated; set local request.jwt.claims = '{"email":"lucas@makroteste.com.br"}';
  select teste.passa('o PCM registra um relatório antigo',
    $c$insert into inspecoes (id, frota, inspetor, registrada_por, data, origem) values ('55555555-5555-4555-8555-555555555555', 'T-202', 'Inspetor do PDF', 'Lucas', '2026-11-01', 'importada')$c$, 1);
  select teste.confere('importada: o inspetor é o do PDF, quem registrou é o Lucas, sem checklist',
    (select inspetor = 'Inspetor do PDF' and registrada_por = 'Lucas' and modelo_id is null from inspecoes where id = '55555555-5555-4555-8555-555555555555')
    and (select count(*) = 0 from inspecao_itens where inspecao_id = '55555555-5555-4555-8555-555555555555'));
  select teste.recusa('importada não tem irregularidade de checklist',
    $c$insert into inspecao_irregularidades (id, inspecao_id, origem, componente_id, componente, descricao, prioridade)
       select 'aaaaaaaa-0000-4000-8000-000000000005', '55555555-5555-4555-8555-555555555555', 'checklist', id, 'x', 'y', 1 from checklist_componentes limit 1$c$);
commit;

-- o gatilho trava a concluída até para quem passa por cima da RLS (o dono do banco, no SQL Editor)
select teste.recusa_com('nem o dono do banco muda o checklist da concluída',
  $c$update inspecao_itens set resultado = 'pendente' where inspecao_id = '11111111-1111-4111-8111-111111111111'$c$, 'não muda mais');
select teste.recusa_com('nem a parte do inspetor na irregularidade',
  $c$update inspecao_irregularidades set prioridade = 3 where id = 'aaaaaaaa-0000-4000-8000-000000000002'$c$, 'não muda depois');
select teste.recusa_com('nem tira a conclusão',
  $c$update inspecoes set situacao = 'rascunho' where id = '11111111-1111-4111-8111-111111111111'$c$, 'não muda mais');
