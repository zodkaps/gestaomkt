-- As inspeções de frota (15/12/2026, pedido do Mateus)
-- =====================================================
-- Rode DEPOIS do 08_tratativas.sql, no SQL Editor do seu projeto Supabase. Pode
-- rodar de novo: nada aqui duplica nem apaga.
--
-- O inspetor percorre o checklist da frota (OK, irregularidade, não se aplica),
-- registra as irregularidades com foto e conclui; o site gera o relatório em PDF
-- e o PCM trata cada irregularidade. Diferente do resto do site, as inspeções NÃO
-- moram na fita (`eventos`): uma inspeção tem uns cem itens, as fotos e o
-- tratamento, e a fita é baixada inteira por todo aparelho da operação. Ficam em
-- tabelas próprias, que só o PCM e o inspetor leem — a fita, e as regras dela,
-- ficam como estavam (escolha do Mateus, 15/12/2026).
--
-- O que a fita garante continua garantido, aqui pelo próprio banco:
--   - o histórico do tratamento é escrito por gatilho a cada mudança, só aceita
--     inserir, e ninguém pula nem reescreve;
--   - a inspeção concluída não muda mais: nem o checklist, nem o que o inspetor
--     escreveu; o PCM só preenche os campos do tratamento;
--   - concluir com item obrigatório sem resposta, o banco recusa.
--
-- Quem pode o quê (o papel continua vindo de `pessoas`):
--   inspetor (papel novo)    abre, preenche e conclui as PRÓPRIAS inspeções e lê
--                            todas; não lê a fita nem a equipe;
--   pcm                      tudo o que o inspetor faz, mais o tratamento das
--                            irregularidades e as versões novas do relatório;
--   inspecoes_admin (marca)  cadastra, edita, ordena e desativa o checklist;
--   operacao, consulta       não veem as inspeções.
--
-- Cadastrar um inspetor, pelo SQL Editor (o site não escreve em `pessoas`),
-- depois que a conta existir:
--
--   insert into public.pessoas (email, nome, papel)
--   values ('o.email@da.pessoa', 'Nome', 'inspetor')
--   on conflict (email) do update set nome = excluded.nome, papel = excluded.papel;
--
-- Quem cuida do checklist:
--
--   update public.pessoas set inspecoes_admin = true where nome = 'Mateus';
--
-- As fotos e os PDFs ficam no bucket PRIVADO `inspecoes` (nunca dentro do banco):
-- `fotos/<inspeção>/<foto>.jpg` e `relatorios/<inspeção>/<número>-v<versão>-….pdf`.

-- ── o papel novo e a marca ─────────────────────────────────────────────────
-- (o 07_consulta.sql tem a mesma lista: rodar ele de novo não tira o inspetor)
alter table public.pessoas drop constraint if exists pessoas_papel_check;
alter table public.pessoas add constraint pessoas_papel_check
  check (papel in ('pcm', 'operacao', 'consulta', 'inspetor'));

comment on column public.pessoas.papel is
  'pcm: tudo; operacao: movimentações e liberação da frota; consulta: não lança nem lê a fita (com os_makro, vê o painel de OS); inspetor: só as inspeções. Só se altera aqui, pelo painel.';

alter table public.pessoas add column if not exists inspecoes_admin boolean not null default false;

comment on column public.pessoas.inspecoes_admin is
  'Cadastra, edita, ordena e desativa o checklist das inspeções. Só se altera aqui, pelo painel.';

-- ── as perguntas que as políticas fazem ────────────────────────────────────
-- `security definer` pelo mesmo motivo do papel_atual(): ler `pessoas` e
-- `inspecoes` de dentro de uma política sem cair na RLS delas.

create or replace function public.ve_inspecoes() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select papel in ('pcm', 'inspetor') from public.pessoas where email = auth.email()), false)
$$;

create or replace function public.admin_inspecoes() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select inspecoes_admin and papel in ('pcm', 'inspetor')
                     from public.pessoas where email = auth.email()), false)
$$;

-- texto que não é uuid vira nulo, em vez de erro (o nome do arquivo vem de fora)
create or replace function public.insp_uuid(t text) returns uuid
language sql immutable set search_path = public as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end
$$;

-- ── o checklist ────────────────────────────────────────────────────────────
-- Um modelo (hoje só o Padrão, para todo veículo), os grupos e os componentes.
-- O tipo de veículo no modelo prepara os modelos por tipo, para quando vierem:
-- a inspeção já escolhe o modelo do tipo da frota, e cai no geral sem ele.
-- Nada se apaga: o que sai do checklist é desativado, e as inspeções antigas
-- guardam a própria cópia (ver `inspecao_itens`).

create table if not exists public.checklist_modelos (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null check (length(btrim(nome)) between 1 and 80),
  tipo_veiculo   text check (tipo_veiculo is null or length(btrim(tipo_veiculo)) between 1 and 60),
  ativo          boolean not null default true,
  atualizado_por text not null default '',
  atualizado_em  timestamptz not null default now()
);

create table if not exists public.checklist_grupos (
  id             uuid primary key default gen_random_uuid(),
  modelo_id      uuid not null references public.checklist_modelos (id),
  nome           text not null check (length(btrim(nome)) between 1 and 80),
  ordem          integer not null default 0,
  ativo          boolean not null default true,
  atualizado_por text not null default '',
  atualizado_em  timestamptz not null default now()
);
-- o mesmo grupo duas vezes no modelo, não (o desativado volta pelo "reativar")
create unique index if not exists checklist_grupos_nome_idx
  on public.checklist_grupos (modelo_id, lower(btrim(nome)));

create table if not exists public.checklist_componentes (
  id             uuid primary key default gen_random_uuid(),
  grupo_id       uuid not null references public.checklist_grupos (id),
  nome           text not null check (length(btrim(nome)) between 1 and 120),
  obrigatorio    boolean not null default true,
  ordem          integer not null default 0,
  ativo          boolean not null default true,
  atualizado_por text not null default '',
  atualizado_em  timestamptz not null default now()
);
create unique index if not exists checklist_componentes_nome_idx
  on public.checklist_componentes (grupo_id, lower(btrim(nome)));

-- ── a inspeção ─────────────────────────────────────────────────────────────
-- O id nasce no aparelho (o rascunho existe antes de chegar ao banco, sem
-- sinal): o reenvio não duplica. O número sai do banco, na conclusão.

create sequence if not exists public.inspecao_numero_seq;

create table if not exists public.inspecoes (
  id             uuid primary key,
  numero         text unique,
  frota          text not null check (length(btrim(frota)) between 1 and 40),
  -- escolhida da lista (as frotas da fita e do cadastro `veiculos`) ou digitada
  -- fora dela, para o PCM conferir
  frota_na_lista boolean not null default true,
  tipo_veiculo   text not null default '' check (length(tipo_veiculo) <= 60),
  modelo_id      uuid references public.checklist_modelos (id),
  -- quem inspecionou; no site, é sempre quem entrou (o banco põe). Na importação
  -- de relatório antigo, o nome que está no PDF
  inspetor       text not null check (length(btrim(inspetor)) between 1 and 120),
  -- a conta que abriu o rascunho: é ela que preenche e conclui (o banco põe)
  registrada_por text not null,
  data           date not null,
  local          text not null default '' check (length(local) <= 120),
  obs_gerais     text not null default '' check (length(obs_gerais) <= 4000),
  situacao       text not null default 'rascunho' check (situacao in ('rascunho', 'concluida', 'descartada')),
  origem         text not null default 'site' check (origem in ('site', 'importada')),
  iniciada_em    timestamptz not null default now(),
  concluida_em   timestamptz,
  atualizado_em  timestamptz not null default now(),
  check (origem = 'importada' or modelo_id is not null)
);
create index if not exists inspecoes_frota_idx on public.inspecoes (frota);
create index if not exists inspecoes_data_idx on public.inspecoes (data);
create index if not exists inspecoes_inspetor_idx on public.inspecoes (inspetor);

-- A resposta de cada componente. As linhas nascem com a inspeção, pelo banco
-- (gatilho abaixo), copiando o checklist daquele momento: mudar o checklist
-- depois não muda a inspeção antiga, e o site não consegue pular componente.
create table if not exists public.inspecao_itens (
  inspecao_id   uuid not null references public.inspecoes (id),
  componente_id uuid not null references public.checklist_componentes (id),
  grupo         text not null,
  componente    text not null,
  ordem_grupo   integer not null default 0,
  ordem         integer not null default 0,
  obrigatorio   boolean not null default true,
  resultado     text not null default 'pendente' check (resultado in ('pendente', 'ok', 'irregular', 'na')),
  justificativa text not null default '' check (length(justificativa) <= 1000),
  observacao    text not null default '' check (length(observacao) <= 2000),
  atualizado_em timestamptz not null default now(),
  primary key (inspecao_id, componente_id)
);

-- A irregularidade: do checklist (presa ao item que ficou "irregular") ou
-- adicional (o que não está no checklist; não mexe nele). As duas vão para a
-- mesma fila do PCM. A primeira parte é do inspetor e trava na conclusão; a
-- segunda é o tratamento, só do PCM, só depois de concluída a inspeção.
create table if not exists public.inspecao_irregularidades (
  id             uuid primary key,
  inspecao_id    uuid not null references public.inspecoes (id),
  origem         text not null check (origem in ('checklist', 'adicional')),
  componente_id  uuid,
  grupo          text not null default '' check (length(grupo) <= 80),
  componente     text not null check (length(btrim(componente)) between 1 and 120),
  descricao      text not null default '' check (length(descricao) <= 2000),
  observacao     text not null default '' check (length(observacao) <= 2000),
  prioridade     smallint check (prioridade between 1 and 3),
  criada_em      timestamptz not null default now(),
  situacao       text not null default 'aguardando_analise' check (situacao in (
                   'aguardando_analise', 'em_tratativa', 'aguardando_material', 'aguardando_fornecedor',
                   'aguardando_programacao', 'concluida', 'em_observacao')),
  analise        text not null default '' check (length(analise) <= 4000),
  encaminhamento text not null default '' check (length(encaminhamento) <= 200),
  responsavel    text not null default '' check (length(responsavel) <= 120),
  fornecedor     text not null default '' check (length(fornecedor) <= 120),
  -- só o número da OS que já existe no Protheus: o site não cria OS
  os_protheus    text not null default '' check (length(os_protheus) <= 40),
  proxima_parada boolean not null default false,
  tratada_por    text not null default '',
  tratada_em     timestamptz,
  unique (id, inspecao_id),
  foreign key (inspecao_id, componente_id) references public.inspecao_itens (inspecao_id, componente_id),
  check ((origem = 'checklist') = (componente_id is not null))
);
create index if not exists inspecao_irregularidades_insp_idx on public.inspecao_irregularidades (inspecao_id);
create index if not exists inspecao_irregularidades_situacao_idx on public.inspecao_irregularidades (situacao);

-- As fotos: no banco, só onde o arquivo está (o caminho é montado pelo banco).
-- Cada foto é de uma irregularidade ou de um item (o teste da bateria num OK).
create table if not exists public.inspecao_fotos (
  id                uuid primary key,
  inspecao_id       uuid not null references public.inspecoes (id),
  irregularidade_id uuid,
  componente_id     uuid,
  caminho           text generated always as ('fotos/' || inspecao_id::text || '/' || id::text || '.jpg') stored,
  largura           integer check (largura between 1 and 10000),
  altura            integer check (altura between 1 and 10000),
  bytes             integer check (bytes between 1 and 15728640),
  autor             text not null,
  criada_em         timestamptz not null default now(),
  foreign key (irregularidade_id, inspecao_id)
    references public.inspecao_irregularidades (id, inspecao_id) on delete cascade,
  foreign key (inspecao_id, componente_id) references public.inspecao_itens (inspecao_id, componente_id),
  check ((irregularidade_id is null) <> (componente_id is null))
);
create index if not exists inspecao_fotos_insp_idx on public.inspecao_fotos (inspecao_id);

-- O histórico do tratamento: quem mudou o quê, de quê para quê. Escrito só pelo
-- gatilho (nenhuma política de escrita para o site).
create table if not exists public.irregularidade_historico (
  id                bigserial primary key,
  irregularidade_id uuid not null references public.inspecao_irregularidades (id),
  em                timestamptz not null default now(),
  autor             text not null,
  campo             text not null,
  de                text not null default '',
  para              text not null default ''
);
create index if not exists irregularidade_historico_irr_idx on public.irregularidade_historico (irregularidade_id, em);

-- O relatório em PDF: uma linha por versão. A v1 sai sozinha na conclusão; a
-- v2 em diante, o PCM pede quando o tratamento mudou. A versão pronta não muda
-- mais, e a anterior fica guardada. `resumo` são os números da hora.
create table if not exists public.inspecao_relatorios (
  id          uuid primary key,
  inspecao_id uuid not null references public.inspecoes (id),
  versao      integer not null check (versao >= 1),
  situacao    text not null default 'gerando' check (situacao in ('gerando', 'pronto', 'falhou')),
  caminho     text,
  bytes       integer,
  paginas     integer,
  resumo      jsonb not null default '{}'::jsonb check (pg_column_size(resumo) < 20000),
  erro        text not null default '' check (length(erro) <= 500),
  gerado_por  text not null,
  gerado_em   timestamptz not null default now(),
  unique (inspecao_id, versao)
);

-- ── quem é dono do quê ─────────────────────────────────────────────────────

create or replace function public.insp_meu_rascunho(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ve_inspecoes() and exists (
    select 1 from public.inspecoes i
     where i.id = p_id and i.situacao = 'rascunho' and i.registrada_por = public.nome_atual())
$$;

create or replace function public.insp_concluida(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ve_inspecoes() and exists (
    select 1 from public.inspecoes i where i.id = p_id and i.situacao = 'concluida')
$$;

-- ── os gatilhos ────────────────────────────────────────────────────────────

-- quem mexeu no checklist, e quando (do banco, não do site)
create or replace function public.insp_carimbo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.atualizado_por := coalesce(public.nome_atual(), 'SQL Editor');
  new.atualizado_em := now();
  return new;
end $$;

-- a inspeção: o que o banco põe, o que ninguém troca, e a conclusão
create or replace function public.insp_antes_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pend int; v_na int; v_irr_sem int; v_incompl int; v_orfas int;
  faltas text[] := '{}';
begin
  if tg_op = 'INSERT' then
    new.registrada_por := coalesce(public.nome_atual(), new.registrada_por);
    if new.origem = 'site' then
      new.inspetor := new.registrada_por;
    elsif public.nome_atual() is not null and public.papel_atual() is distinct from 'pcm' then
      raise exception 'Importar relatório antigo é do PCM.';
    end if;
    new.numero := null;
    new.situacao := 'rascunho';
    new.concluida_em := null;
    new.iniciada_em := now();
    new.atualizado_em := now();
    if new.origem = 'site' then
      -- o modelo do tipo da frota, se houver; senão o geral
      if new.modelo_id is null or not exists (select 1 from public.checklist_modelos m where m.id = new.modelo_id and m.ativo) then
        select m.id into new.modelo_id from public.checklist_modelos m
         where m.ativo and (m.tipo_veiculo is null or m.tipo_veiculo = nullif(new.tipo_veiculo, ''))
         order by (m.tipo_veiculo is not null) desc, m.nome limit 1;
      end if;
      if new.modelo_id is null or not exists (
          select 1 from public.checklist_grupos g join public.checklist_componentes c on c.grupo_id = g.id
           where g.modelo_id = new.modelo_id and g.ativo and c.ativo) then
        raise exception 'O checklist não tem componentes ativos: peça a quem cuida do checklist para cadastrar.';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  if old.situacao <> 'rascunho' then
    raise exception 'Esta inspeção já foi %: não muda mais.', case old.situacao when 'concluida' then 'concluída' else 'descartada' end;
  end if;
  new.id := old.id;
  new.registrada_por := old.registrada_por;
  if new.origem = 'site' then new.inspetor := old.inspetor; end if;
  new.numero := old.numero;
  new.origem := old.origem;
  new.modelo_id := old.modelo_id;
  new.iniciada_em := old.iniciada_em;
  new.concluida_em := null;
  new.atualizado_em := now();

  if new.situacao = 'concluida' then
    select count(*) filter (where obrigatorio and resultado = 'pendente'),
           count(*) filter (where resultado = 'na' and btrim(justificativa) = '')
      into v_pend, v_na
      from public.inspecao_itens where inspecao_id = new.id;
    select count(*) into v_irr_sem from public.inspecao_itens x
     where x.inspecao_id = new.id and x.resultado = 'irregular'
       and not exists (select 1 from public.inspecao_irregularidades r
                        where r.inspecao_id = x.inspecao_id and r.componente_id = x.componente_id);
    select count(*) filter (where btrim(descricao) = '' or prioridade is null),
           count(*) filter (where origem = 'checklist' and not exists (
             select 1 from public.inspecao_itens x where x.inspecao_id = r.inspecao_id
                and x.componente_id = r.componente_id and x.resultado = 'irregular'))
      into v_incompl, v_orfas
      from public.inspecao_irregularidades r where r.inspecao_id = new.id;
    if v_pend > 0 then faltas := faltas || format('%s %s obrigatório%s sem resposta', v_pend,
      case when v_pend = 1 then 'item' else 'itens' end, case when v_pend = 1 then '' else 's' end); end if;
    if v_na > 0 then faltas := faltas || format('%s "não se aplica" sem justificativa', v_na); end if;
    if v_irr_sem > 0 then faltas := faltas || format('%s %s com irregularidade sem o registro dela', v_irr_sem,
      case when v_irr_sem = 1 then 'item' else 'itens' end); end if;
    if v_incompl > 0 then faltas := faltas || format('%s irregularidade%s sem descrição ou prioridade', v_incompl,
      case when v_incompl = 1 then '' else 's' end); end if;
    if v_orfas > 0 then faltas := faltas || format('%s irregularidade%s presa%s a item que não está irregular', v_orfas,
      case when v_orfas = 1 then '' else 's' end, case when v_orfas = 1 then '' else 's' end); end if;
    if array_length(faltas, 1) > 0 then
      raise exception 'Ainda não dá para concluir: %.', array_to_string(faltas, '; ');
    end if;
    new.concluida_em := now();
    new.numero := 'INS-' || to_char(timezone('America/Fortaleza', now()), 'YYYY') || '-'
                  || lpad(nextval('public.inspecao_numero_seq')::text, 4, '0');
  end if;
  return new;
end $$;

-- a cópia do checklist, quando a inspeção nasce; e a entrada na fila do PCM, quando conclui
create or replace function public.insp_depois_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.modelo_id is not null then
      insert into public.inspecao_itens (inspecao_id, componente_id, grupo, componente, ordem_grupo, ordem, obrigatorio)
      select new.id, c.id, g.nome, c.nome, g.ordem, c.ordem, c.obrigatorio
        from public.checklist_grupos g join public.checklist_componentes c on c.grupo_id = g.id
       where g.modelo_id = new.modelo_id and g.ativo and c.ativo
      on conflict do nothing;
    end if;
  elsif new.situacao = 'concluida' and old.situacao = 'rascunho' then
    insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para)
    select r.id, new.inspetor, 'entrada', '', 'aguardando_analise'
      from public.inspecao_irregularidades r where r.inspecao_id = new.id;
  end if;
  return null;
end $$;

-- o item: só a resposta muda, e só no rascunho
create or replace function public.insp_antes_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select situacao from public.inspecoes where id = old.inspecao_id) <> 'rascunho' then
    raise exception 'A inspeção já foi concluída: o checklist dela não muda mais.';
  end if;
  new.inspecao_id := old.inspecao_id;
  new.componente_id := old.componente_id;
  new.grupo := old.grupo;
  new.componente := old.componente;
  new.ordem_grupo := old.ordem_grupo;
  new.ordem := old.ordem;
  new.obrigatorio := old.obrigatorio;
  new.atualizado_em := now();
  return new;
end $$;

-- a irregularidade: a parte do inspetor só no rascunho; o tratamento só depois
create or replace function public.insp_antes_irregularidade() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sit text;
begin
  select situacao into v_sit from public.inspecoes
   where id = case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end;

  if tg_op = 'DELETE' then
    if v_sit <> 'rascunho' then
      raise exception 'A inspeção já foi concluída: a irregularidade fica registrada.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if v_sit <> 'rascunho' then
      raise exception 'A inspeção já foi concluída: não recebe irregularidade nova.';
    end if;
    if new.origem = 'checklist' then
      select x.grupo, x.componente into new.grupo, new.componente
        from public.inspecao_itens x where x.inspecao_id = new.inspecao_id and x.componente_id = new.componente_id;
      if not found then
        raise exception 'Esse componente não está no checklist desta inspeção.';
      end if;
    end if;
    new.criada_em := now();
    new.situacao := 'aguardando_analise';
    new.analise := ''; new.encaminhamento := ''; new.responsavel := ''; new.fornecedor := '';
    new.os_protheus := ''; new.proxima_parada := false; new.tratada_por := ''; new.tratada_em := null;
    return new;
  end if;

  -- UPDATE
  new.id := old.id;
  new.inspecao_id := old.inspecao_id;
  new.origem := old.origem;
  new.componente_id := old.componente_id;
  new.criada_em := old.criada_em;
  if new.origem = 'checklist' then
    new.grupo := old.grupo;
    new.componente := old.componente;
  end if;
  if v_sit = 'rascunho' then
    -- no rascunho, o tratamento ainda não existe
    new.situacao := old.situacao; new.analise := old.analise; new.encaminhamento := old.encaminhamento;
    new.responsavel := old.responsavel; new.fornecedor := old.fornecedor; new.os_protheus := old.os_protheus;
    new.proxima_parada := old.proxima_parada; new.tratada_por := old.tratada_por; new.tratada_em := old.tratada_em;
    return new;
  end if;
  if v_sit <> 'concluida' then
    raise exception 'Esta inspeção foi descartada.';
  end if;
  if new.grupo is distinct from old.grupo or new.componente is distinct from old.componente
     or new.descricao is distinct from old.descricao or new.observacao is distinct from old.observacao
     or new.prioridade is distinct from old.prioridade then
    raise exception 'O que o inspetor registrou não muda depois de concluída a inspeção.';
  end if;
  if (new.situacao, new.analise, new.encaminhamento, new.responsavel, new.fornecedor, new.os_protheus, new.proxima_parada)
     is distinct from
     (old.situacao, old.analise, old.encaminhamento, old.responsavel, old.fornecedor, old.os_protheus, old.proxima_parada) then
    new.tratada_por := coalesce(public.nome_atual(), 'SQL Editor');
    new.tratada_em := now();
  else
    new.tratada_por := old.tratada_por;
    new.tratada_em := old.tratada_em;
  end if;
  return new;
end $$;

-- o histórico do tratamento: uma linha por campo que mudou
create or replace function public.insp_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quem text := coalesce(public.nome_atual(), 'SQL Editor');
begin
  if (select situacao from public.inspecoes where id = new.inspecao_id) <> 'concluida' then
    return null;
  end if;
  insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para)
  select new.id, quem, c.campo, c.de, c.para
    from (values
      ('situacao', old.situacao, new.situacao),
      ('analise', old.analise, new.analise),
      ('encaminhamento', old.encaminhamento, new.encaminhamento),
      ('responsavel', old.responsavel, new.responsavel),
      ('fornecedor', old.fornecedor, new.fornecedor),
      ('os_protheus', old.os_protheus, new.os_protheus),
      ('proxima_parada', case when old.proxima_parada then 'sim' else 'não' end,
                         case when new.proxima_parada then 'sim' else 'não' end)
    ) as c (campo, de, para)
   where c.de is distinct from c.para;
  return null;
end $$;

-- a foto: só no rascunho, assinada por quem tirou
create or replace function public.insp_antes_foto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select situacao from public.inspecoes
       where id = case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end) <> 'rascunho' then
    raise exception 'A inspeção já foi concluída: as fotos dela ficam como estão.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.autor := coalesce(public.nome_atual(), new.autor);
  new.criada_em := now();
  return new;
end $$;

-- o relatório: versão em sequência, da inspeção concluída; o pronto não muda mais
create or replace function public.insp_antes_relatorio() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ultima int;
  v_ult_sit text;
begin
  if tg_op = 'INSERT' then
    if coalesce((select situacao from public.inspecoes where id = new.inspecao_id), '') <> 'concluida' then
      raise exception 'O relatório sai da inspeção concluída.';
    end if;
    select max(versao) into v_ultima from public.inspecao_relatorios where inspecao_id = new.inspecao_id;
    if new.versao <> coalesce(v_ultima, 0) + 1 then
      raise exception 'A próxima versão deste relatório é a %.', coalesce(v_ultima, 0) + 1;
    end if;
    if new.versao > 1 then
      if public.papel_atual() is distinct from 'pcm' and public.nome_atual() is not null then
        raise exception 'Versão nova do relatório é do PCM.';
      end if;
      select situacao into v_ult_sit from public.inspecao_relatorios
       where inspecao_id = new.inspecao_id and versao = v_ultima;
      if v_ult_sit <> 'pronto' then
        raise exception 'A versão % ainda não ficou pronta: gere ela de novo antes.', v_ultima;
      end if;
    end if;
    new.gerado_por := coalesce(public.nome_atual(), new.gerado_por);
    new.gerado_em := now();
    new.situacao := 'gerando';
    new.caminho := null;
    return new;
  end if;

  -- UPDATE
  if old.situacao = 'pronto' then
    raise exception 'Relatório pronto não muda: gere uma versão nova.';
  end if;
  new.id := old.id;
  new.inspecao_id := old.inspecao_id;
  new.versao := old.versao;
  if new.situacao = 'pronto' then
    if new.caminho is null or position(('relatorios/' || old.inspecao_id::text || '/') in new.caminho) <> 1 then
      raise exception 'O arquivo do relatório tem de estar na pasta da inspeção.';
    end if;
    new.gerado_por := coalesce(public.nome_atual(), old.gerado_por);
    new.gerado_em := now();
    new.erro := '';
  else
    new.gerado_por := old.gerado_por;
    new.gerado_em := old.gerado_em;
  end if;
  return new;
end $$;

drop trigger if exists insp_carimbo on public.checklist_modelos;
create trigger insp_carimbo before insert or update on public.checklist_modelos
  for each row execute function public.insp_carimbo();
drop trigger if exists insp_carimbo on public.checklist_grupos;
create trigger insp_carimbo before insert or update on public.checklist_grupos
  for each row execute function public.insp_carimbo();
drop trigger if exists insp_carimbo on public.checklist_componentes;
create trigger insp_carimbo before insert or update on public.checklist_componentes
  for each row execute function public.insp_carimbo();

drop trigger if exists insp_antes on public.inspecoes;
create trigger insp_antes before insert or update on public.inspecoes
  for each row execute function public.insp_antes_inspecao();
drop trigger if exists insp_depois on public.inspecoes;
create trigger insp_depois after insert or update on public.inspecoes
  for each row execute function public.insp_depois_inspecao();

drop trigger if exists insp_antes on public.inspecao_itens;
create trigger insp_antes before update on public.inspecao_itens
  for each row execute function public.insp_antes_item();

drop trigger if exists insp_antes on public.inspecao_irregularidades;
create trigger insp_antes before insert or update or delete on public.inspecao_irregularidades
  for each row execute function public.insp_antes_irregularidade();
drop trigger if exists insp_historico on public.inspecao_irregularidades;
create trigger insp_historico after update on public.inspecao_irregularidades
  for each row execute function public.insp_historico();

drop trigger if exists insp_antes on public.inspecao_fotos;
create trigger insp_antes before insert or delete on public.inspecao_fotos
  for each row execute function public.insp_antes_foto();

drop trigger if exists insp_antes on public.inspecao_relatorios;
create trigger insp_antes before insert or update on public.inspecao_relatorios
  for each row execute function public.insp_antes_relatorio();

-- ── as listas que o site lê ────────────────────────────────────────────────
-- `security_invoker`: a vista responde com as regras de quem pergunta (sem
-- isso, ela leria tudo com o poder do dono e passaria por cima da RLS).

drop view if exists public.inspecoes_resumo;
create view public.inspecoes_resumo with (security_invoker = true) as
select i.id, i.numero, i.frota, i.frota_na_lista, i.tipo_veiculo, i.inspetor, i.registrada_por, i.data, i.local,
       i.situacao, i.origem,
       i.iniciada_em, i.concluida_em, i.atualizado_em,
       coalesce(it.total, 0)::int       as itens_total,
       coalesce(it.ok, 0)::int          as itens_ok,
       coalesce(it.irregular, 0)::int   as itens_irregulares,
       coalesce(it.na, 0)::int          as itens_na,
       coalesce(it.pendente, 0)::int    as itens_pendentes,
       coalesce(it.obrig_pend, 0)::int  as itens_obrigatorios_pendentes,
       coalesce(ir.checklist, 0)::int   as irr_checklist,
       coalesce(ir.adicional, 0)::int   as irr_adicionais,
       coalesce(ir.p1, 0)::int          as irr_p1,
       coalesce(ir.p2, 0)::int          as irr_p2,
       coalesce(ir.p3, 0)::int          as irr_p3,
       coalesce(ir.concluidas, 0)::int  as irr_concluidas,
       coalesce(fo.n, 0)::int           as fotos,
       re.versao as relatorio_versao, re.situacao as relatorio_situacao,
       re.caminho as relatorio_caminho, re.gerado_em as relatorio_em
  from public.inspecoes i
  left join lateral (
    select count(*) as total,
           count(*) filter (where resultado = 'ok') as ok,
           count(*) filter (where resultado = 'irregular') as irregular,
           count(*) filter (where resultado = 'na') as na,
           count(*) filter (where resultado = 'pendente') as pendente,
           count(*) filter (where resultado = 'pendente' and obrigatorio) as obrig_pend
      from public.inspecao_itens x where x.inspecao_id = i.id) it on true
  left join lateral (
    select count(*) filter (where origem = 'checklist') as checklist,
           count(*) filter (where origem = 'adicional') as adicional,
           count(*) filter (where prioridade = 1) as p1,
           count(*) filter (where prioridade = 2) as p2,
           count(*) filter (where prioridade = 3) as p3,
           count(*) filter (where situacao = 'concluida') as concluidas
      from public.inspecao_irregularidades r where r.inspecao_id = i.id) ir on true
  left join lateral (select count(*) as n from public.inspecao_fotos f where f.inspecao_id = i.id) fo on true
  left join lateral (
    select r.versao, r.situacao, r.caminho, r.gerado_em from public.inspecao_relatorios r
     where r.inspecao_id = i.id order by r.versao desc limit 1) re on true;

-- a fila do PCM: a irregularidade com a inspeção de onde veio e quantas fotos tem
drop view if exists public.irregularidades_pcm;
create view public.irregularidades_pcm with (security_invoker = true) as
select r.*, i.numero, i.frota, i.data, i.inspetor, i.local, i.situacao as inspecao_situacao,
       (select count(*)::int from public.inspecao_fotos f where f.irregularidade_id = r.id) as fotos
  from public.inspecao_irregularidades r
  join public.inspecoes i on i.id = r.inspecao_id;

-- As frotas da Nova inspeção (escolha do Mateus, 15/12/2026): as que o site já
-- conhece pela fita mais as do cadastro `veiculos` (do site antigo, com o tipo
-- do veículo). O inspetor não lê a fita: esta função entrega só os números.
create or replace function public.frotas_inspecao()
returns table (frota text, tipo text, na_fita boolean, no_cadastro boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_inspecoes() then return; end if;
  if to_regclass('public.veiculos') is not null then
    return query execute $q$
      with fita as (
        select distinct on (lower(regexp_replace(btrim(e.dados->>'frota'), '[^0-9A-Za-z]', '', 'g')))
               lower(regexp_replace(btrim(e.dados->>'frota'), '[^0-9A-Za-z]', '', 'g')) as chave,
               btrim(e.dados->>'frota') as frota
          from public.eventos e
         where e.alvo_tipo in ('atividade', 'movimentacao', 'preventiva')
           and coalesce(btrim(e.dados->>'frota'), '') <> ''
      ), cad as (
        select distinct on (lower(regexp_replace(btrim(v.frota), '[^0-9A-Za-z]', '', 'g')))
               lower(regexp_replace(btrim(v.frota), '[^0-9A-Za-z]', '', 'g')) as chave,
               btrim(v.frota) as frota, nullif(btrim(coalesce(v.tipo, '')), '') as tipo
          from public.veiculos v
         where v.ativo and coalesce(btrim(v.frota), '') <> ''
      )
      select coalesce(c.frota, f.frota), c.tipo, f.chave is not null, c.chave is not null
        from fita f full join cad c on c.chave = f.chave
       where coalesce(c.chave, f.chave) <> ''
    $q$;
  else
    return query
      select distinct on (lower(regexp_replace(btrim(e.dados->>'frota'), '[^0-9A-Za-z]', '', 'g')))
             btrim(e.dados->>'frota'), null::text, true, false
        from public.eventos e
       where e.alvo_tipo in ('atividade', 'movimentacao', 'preventiva')
         and coalesce(btrim(e.dados->>'frota'), '') <> '';
  end if;
end $$;

-- ── a RLS ──────────────────────────────────────────────────────────────────

alter table public.checklist_modelos enable row level security;
alter table public.checklist_grupos enable row level security;
alter table public.checklist_componentes enable row level security;
alter table public.inspecoes enable row level security;
alter table public.inspecao_itens enable row level security;
alter table public.inspecao_irregularidades enable row level security;
alter table public.inspecao_fotos enable row level security;
alter table public.irregularidade_historico enable row level security;
alter table public.inspecao_relatorios enable row level security;

-- o checklist: lê quem vê as inspeções; muda quem tem a marca (desativar, não apagar)
drop policy if exists checklist_modelos_le on public.checklist_modelos;
create policy checklist_modelos_le on public.checklist_modelos for select to authenticated using (public.ve_inspecoes());
drop policy if exists checklist_modelos_cria on public.checklist_modelos;
create policy checklist_modelos_cria on public.checklist_modelos for insert to authenticated with check (public.admin_inspecoes());
drop policy if exists checklist_modelos_muda on public.checklist_modelos;
create policy checklist_modelos_muda on public.checklist_modelos for update to authenticated
  using (public.admin_inspecoes()) with check (public.admin_inspecoes());

drop policy if exists checklist_grupos_le on public.checklist_grupos;
create policy checklist_grupos_le on public.checklist_grupos for select to authenticated using (public.ve_inspecoes());
drop policy if exists checklist_grupos_cria on public.checklist_grupos;
create policy checklist_grupos_cria on public.checklist_grupos for insert to authenticated with check (public.admin_inspecoes());
drop policy if exists checklist_grupos_muda on public.checklist_grupos;
create policy checklist_grupos_muda on public.checklist_grupos for update to authenticated
  using (public.admin_inspecoes()) with check (public.admin_inspecoes());

drop policy if exists checklist_componentes_le on public.checklist_componentes;
create policy checklist_componentes_le on public.checklist_componentes for select to authenticated using (public.ve_inspecoes());
drop policy if exists checklist_componentes_cria on public.checklist_componentes;
create policy checklist_componentes_cria on public.checklist_componentes for insert to authenticated with check (public.admin_inspecoes());
drop policy if exists checklist_componentes_muda on public.checklist_componentes;
create policy checklist_componentes_muda on public.checklist_componentes for update to authenticated
  using (public.admin_inspecoes()) with check (public.admin_inspecoes());

-- a inspeção: lê quem vê; abre em nome próprio; mexe só no próprio rascunho
drop policy if exists inspecoes_le on public.inspecoes;
create policy inspecoes_le on public.inspecoes for select to authenticated using (public.ve_inspecoes());
drop policy if exists inspecoes_abre on public.inspecoes;
create policy inspecoes_abre on public.inspecoes for insert to authenticated
  with check (public.ve_inspecoes() and registrada_por = public.nome_atual());
drop policy if exists inspecoes_muda on public.inspecoes;
create policy inspecoes_muda on public.inspecoes for update to authenticated
  using (public.insp_meu_rascunho(id)) with check (public.ve_inspecoes() and registrada_por = public.nome_atual());

-- os itens nascem pelo gatilho (o site não insere); a resposta, só no próprio rascunho
drop policy if exists inspecao_itens_le on public.inspecao_itens;
create policy inspecao_itens_le on public.inspecao_itens for select to authenticated using (public.ve_inspecoes());
drop policy if exists inspecao_itens_responde on public.inspecao_itens;
create policy inspecao_itens_responde on public.inspecao_itens for update to authenticated
  using (public.insp_meu_rascunho(inspecao_id)) with check (public.insp_meu_rascunho(inspecao_id));

-- a irregularidade: o inspetor no próprio rascunho; o PCM trata depois de concluída
drop policy if exists inspecao_irr_le on public.inspecao_irregularidades;
create policy inspecao_irr_le on public.inspecao_irregularidades for select to authenticated using (public.ve_inspecoes());
drop policy if exists inspecao_irr_registra on public.inspecao_irregularidades;
create policy inspecao_irr_registra on public.inspecao_irregularidades for insert to authenticated
  with check (public.insp_meu_rascunho(inspecao_id));
drop policy if exists inspecao_irr_corrige on public.inspecao_irregularidades;
create policy inspecao_irr_corrige on public.inspecao_irregularidades for update to authenticated
  using (public.insp_meu_rascunho(inspecao_id)) with check (public.insp_meu_rascunho(inspecao_id));
drop policy if exists inspecao_irr_trata on public.inspecao_irregularidades;
create policy inspecao_irr_trata on public.inspecao_irregularidades for update to authenticated
  using (public.papel_atual() = 'pcm' and public.insp_concluida(inspecao_id))
  with check (public.papel_atual() = 'pcm' and public.insp_concluida(inspecao_id));
drop policy if exists inspecao_irr_apaga on public.inspecao_irregularidades;
create policy inspecao_irr_apaga on public.inspecao_irregularidades for delete to authenticated
  using (public.insp_meu_rascunho(inspecao_id));

-- a foto: no próprio rascunho, em nome próprio
drop policy if exists inspecao_fotos_le on public.inspecao_fotos;
create policy inspecao_fotos_le on public.inspecao_fotos for select to authenticated using (public.ve_inspecoes());
drop policy if exists inspecao_fotos_registra on public.inspecao_fotos;
create policy inspecao_fotos_registra on public.inspecao_fotos for insert to authenticated
  with check (public.insp_meu_rascunho(inspecao_id) and autor = public.nome_atual());
drop policy if exists inspecao_fotos_apaga on public.inspecao_fotos;
create policy inspecao_fotos_apaga on public.inspecao_fotos for delete to authenticated
  using (public.insp_meu_rascunho(inspecao_id));

-- o histórico: só ler (quem escreve é o gatilho)
drop policy if exists irregularidade_historico_le on public.irregularidade_historico;
create policy irregularidade_historico_le on public.irregularidade_historico for select to authenticated
  using (public.ve_inspecoes());

-- o relatório: quem vê gera a v1 (o gatilho confere versão e papel); termina o que ainda não ficou pronto
drop policy if exists inspecao_rel_le on public.inspecao_relatorios;
create policy inspecao_rel_le on public.inspecao_relatorios for select to authenticated using (public.ve_inspecoes());
drop policy if exists inspecao_rel_gera on public.inspecao_relatorios;
create policy inspecao_rel_gera on public.inspecao_relatorios for insert to authenticated
  with check (public.ve_inspecoes() and gerado_por = public.nome_atual());
drop policy if exists inspecao_rel_termina on public.inspecao_relatorios;
create policy inspecao_rel_termina on public.inspecao_relatorios for update to authenticated
  using (public.ve_inspecoes() and situacao <> 'pronto') with check (public.ve_inspecoes());

-- ── permissão de tabela, antes da política (como no 02_acesso.sql) ─────────

revoke all on public.checklist_modelos, public.checklist_grupos, public.checklist_componentes,
  public.inspecoes, public.inspecao_itens, public.inspecao_irregularidades, public.inspecao_fotos,
  public.irregularidade_historico, public.inspecao_relatorios,
  public.inspecoes_resumo, public.irregularidades_pcm from anon, authenticated;
revoke all on sequence public.inspecao_numero_seq, public.irregularidade_historico_id_seq from anon, authenticated;

grant select, insert, update on public.checklist_modelos, public.checklist_grupos, public.checklist_componentes to authenticated;
grant select, insert, update on public.inspecoes to authenticated;
grant select, update on public.inspecao_itens to authenticated;
grant select, insert, update, delete on public.inspecao_irregularidades to authenticated;
grant select, insert, delete on public.inspecao_fotos to authenticated;
grant select on public.irregularidade_historico to authenticated;
grant select, insert, update on public.inspecao_relatorios to authenticated;
grant select on public.inspecoes_resumo, public.irregularidades_pcm to authenticated;

-- as perguntas servem a quem entrou; os gatilhos não se chamam pela API (o
-- Postgres não confere essa permissão ao disparar, como no 05_endurecer.sql)
revoke execute on function public.ve_inspecoes(), public.admin_inspecoes(), public.insp_uuid(text),
  public.insp_meu_rascunho(uuid), public.insp_concluida(uuid), public.frotas_inspecao() from public, anon;
grant execute on function public.ve_inspecoes(), public.admin_inspecoes(), public.insp_uuid(text),
  public.insp_meu_rascunho(uuid), public.insp_concluida(uuid), public.frotas_inspecao() to authenticated;
revoke execute on function public.insp_carimbo(), public.insp_antes_inspecao(), public.insp_depois_inspecao(),
  public.insp_antes_item(), public.insp_antes_irregularidade(), public.insp_historico(), public.insp_antes_foto(),
  public.insp_antes_relatorio() from public, anon, authenticated;

-- ── o bucket das fotos e dos PDFs ──────────────────────────────────────────
-- Privado: nenhum link público; todo pedido passa pelas políticas abaixo com o
-- token de quem pediu. Só JPEG (as fotos, reduzidas no aparelho) e PDF.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inspecoes', 'inspecoes', false, 15728640, array['image/jpeg', 'application/pdf'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- lê quem vê as inspeções; grava foto no próprio rascunho e relatório da
-- inspeção concluída; apaga só foto do próprio rascunho. Nada se troca no lugar.
drop policy if exists inspecoes_arq_le on storage.objects;
create policy inspecoes_arq_le on storage.objects for select to authenticated
  using (bucket_id = 'inspecoes' and public.ve_inspecoes());

drop policy if exists inspecoes_arq_grava on storage.objects;
create policy inspecoes_arq_grava on storage.objects for insert to authenticated
  with check (bucket_id = 'inspecoes' and (
    (split_part(name, '/', 1) = 'fotos' and public.insp_meu_rascunho(public.insp_uuid(split_part(name, '/', 2))))
    or (split_part(name, '/', 1) = 'relatorios' and public.insp_concluida(public.insp_uuid(split_part(name, '/', 2))))));

drop policy if exists inspecoes_arq_apaga on storage.objects;
create policy inspecoes_arq_apaga on storage.objects for delete to authenticated
  using (bucket_id = 'inspecoes' and split_part(name, '/', 1) = 'fotos'
         and public.insp_meu_rascunho(public.insp_uuid(split_part(name, '/', 2))));

-- ── o checklist de partida ─────────────────────────────────────────────────
-- Os 19 grupos que o Mateus listou e, dentro deles, só os componentes que
-- aparecem no relatório de inspeção de referência (10/12/2026). É um ponto de
-- partida, não a lista definitiva: quem tem a marca ajusta na aba Checklist.
-- Só entra se ainda não houver modelo nenhum — rodar de novo não duplica nem
-- desfaz o que já foi ajustado.
do $$
declare
  partida jsonb := $j$[
    {"g": "Motor", "c": ["Sensor de fase", "Nível de óleo do motor", "Correia e tensor do alternador"]},
    {"g": "Freios", "c": ["Maneco de freio", "Lonas de freio"]},
    {"g": "Hidráulico", "c": ["Nível e vazamentos do sistema hidráulico", "Mangueira do reservatório hidráulico"]},
    {"g": "Mangueiras e conexões", "c": []},
    {"g": "Arrefecimento", "c": ["Mangueiras do reservatório de água", "Mangueira de retorno do tubo de água",
                                 "Mangueira do tubo do aquecedor", "Mangueira de água do compressor"]},
    {"g": "Ar-condicionado", "c": ["Válvula do filtro secador", "Mangueira do compressor do ar-condicionado",
                                   "Mangueira do condensador"]},
    {"g": "Caixa de marchas", "c": ["Trambulador", "Niples de ar"]},
    {"g": "Pneumático", "c": ["Dreno do reservatório de ar"]},
    {"g": "Quinta roda", "c": ["Coxins e mesa da quinta roda"]},
    {"g": "Diferencial", "c": ["Retentores do diferencial"]},
    {"g": "Suspensão", "c": ["Batentes dos eixos traseiros", "Buchas dos feixes de mola", "Amortecedores dianteiros",
                             "Amortecedores traseiros", "Bieletas"]},
    {"g": "Direção", "c": ["Bomba da direção", "Barra de direção e coifas"]},
    {"g": "Cardan", "c": ["Cruzetas"]},
    {"g": "Baterias", "c": ["Bornes", "Teste das baterias"]},
    {"g": "Iluminação", "c": ["Lanterna traseira da cabine"]},
    {"g": "Cabine e acessórios", "c": ["Pistão e mangueira da trava da cabine", "Batentes da cabine",
                                       "Haste de apoio da cabine", "Quebra-sol externo", "Saias laterais"]},
    {"g": "Escapamento", "c": ["Flexível do escapamento", "Abraçadeiras do tubo de escapamento"]},
    {"g": "Lubrificação", "c": ["Lubrificação geral (catracas, eixos e buchas)"]},
    {"g": "Carroceria e componentes externos", "c": ["Lameiras", "Para-choque e ponteiras", "Paralamas", "Corote de água"]}
  ]$j$;
  m uuid; g uuid; grupo jsonb; i int := 0;
begin
  if exists (select 1 from public.checklist_modelos) then return; end if;
  insert into public.checklist_modelos (nome) values ('Padrão') returning id into m;
  for grupo in select value from jsonb_array_elements(partida) loop
    i := i + 1;
    insert into public.checklist_grupos (modelo_id, nome, ordem) values (m, grupo->>'g', i * 10) returning id into g;
    insert into public.checklist_componentes (grupo_id, nome, ordem)
    select g, c.value, c.n * 10 from jsonb_array_elements_text(grupo->'c') with ordinality as c (value, n);
  end loop;
end $$;

-- ── conferência ────────────────────────────────────────────────────────────
--   select id, public, allowed_mime_types from storage.buckets where id = 'inspecoes';   -- public = false
--   select tablename, rowsecurity from pg_tables where tablename like 'inspec%' or tablename like 'checklist%';
--   select g.ordem, g.nome, count(c.*) from checklist_grupos g left join checklist_componentes c on c.grupo_id = g.id
--    group by 1, 2 order by 1;                                                         -- os 19 grupos
--   select nome, papel, inspecoes_admin from public.pessoas where papel in ('pcm', 'inspetor') order by nome;
