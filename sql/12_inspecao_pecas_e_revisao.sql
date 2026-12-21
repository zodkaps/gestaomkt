-- Inspeções de frota, quarta etapa (16/12/2026, pedido do Mateus com o que o David viu no uso): a inspeção livre só
-- com irregularidades, a peça de que a irregularidade precisa, editar a inspeção depois de concluída (por revisão) e o
-- acompanhamento das irregularidades feito junto pelo inspetor e pelo PCM.
--
-- Roda DEPOIS do 11_inspecao_apagar_e_de_fora.sql. Rodou o 09, o 10 ou o 11 de novo? Rode este depois deles (eles
-- refazem os gatilhos do jeito de antes, e a revisão deixa de passar). Rodar este duas vezes não muda nada.
--
-- O que muda, e por quê:
--
--   1. A inspeção LIVRE registra só o que está errado: cada registro é uma irregularidade (a tela não tem mais o OK).
--      Frota sem nenhuma irregularidade conclui sem registro (a tela pede a confirmação). O registro OK de antes
--      continua aceito (um tablet com o site antigo ainda pode mandar) e o que já existe fica como está. A inspeção
--      com o checklist continua pedindo pelo menos um registro, como antes.
--   2. A peça (`irregularidade_pecas`): a irregularidade diz se precisa de peça (`precisa_peca`) e quais — código
--      (pode ficar para depois), descrição, quantidade, unidade e observação. Uma tabela à parte, presa à
--      irregularidade e à inspeção (nenhuma conta mistura peça com irregularidade). Nada de estoque nem de Protheus.
--   3. A foto de destaque (`destaque`: ocupa a largura toda no relatório) e a foto retirada (`removida_em`): a foto
--      da inspeção concluída não se apaga — sai do relatório e da ficha e o arquivo fica guardado.
--   4. A REVISÃO: a inspeção concluída muda só pela função `salvar_revisao_inspecao`, de uma vez (uma transação: ou
--      tudo, ou nada), por quem fez a inspeção ou pelo PCM. Cada revisão vira uma linha de `inspecao_revisoes` (o
--      número, quem, o papel, quando e cada mudança com o antes e o depois) e cada mudança na irregularidade entra no
--      histórico dela. O número da inspeção, a programação e a baixa do mês não mudam (a situação continua
--      'concluida': a baixa não se repete). Depois de uma revisão, quem fez a inspeção também gera a versão nova do
--      relatório (a anterior fica como estava). Pedir a mesma revisão duas vezes (a resposta se perdeu no 3G) não
--      repete nada; duas pessoas salvando por cima uma da outra, o banco recusa a segunda (`MK409`) e o site avisa.
--   5. O acompanhamento é do inspetor e do PCM: a conversa da irregularidade (`irregularidade_comentarios`, só
--      acrescenta; o PCM pode pedir complemento e o inspetor responde) e o histórico com o papel de quem mudou
--      (`papel`, `revisao`). O tratamento (situação, análise, encaminhamento, responsável, fornecedor, OS, próxima
--      parada) continua só do PCM — o banco confere, não a tela.
--
-- O que NÃO muda: as inspeções que já existem (as linhas ficam como estão; só ganham colunas novas, com o valor
-- padrão); o tratamento e o histórico de antes; as permissões do resto do site (o inspetor continua sem a fita, sem a
-- equipe e sem o painel de OS); o bucket (o mesmo, com os mesmos tipos e o mesmo tamanho).

-- o 11 tem de estar no banco antes: o 12 refaz funções dele (sem ele, para aqui e não muda nada)
do $$
begin
  if to_regclass('public.inspecoes_apagadas') is null
     or to_regprocedure('public.apagar_inspecao(uuid, text, text)') is null then
    raise exception 'Rode antes o sql/11_inspecao_apagar_e_de_fora.sql: o 12 vem depois dele (nada foi mudado).';
  end if;
end $$;

-- ── 1. a peça ──────────────────────────────────────────────────────────────

alter table public.inspecao_irregularidades add column if not exists precisa_peca boolean not null default false;
-- a revisão que trouxe a linha (vazio: veio na inspeção, antes de concluir)
alter table public.inspecao_irregularidades add column if not exists revisao integer;
alter table public.inspecao_itens add column if not exists revisao integer;

create table if not exists public.irregularidade_pecas (
  id                uuid primary key,             -- nasce no aparelho (o reenvio sem sinal não duplica)
  inspecao_id       uuid not null references public.inspecoes (id),
  irregularidade_id uuid not null,
  codigo            text not null default '' check (length(codigo) <= 60),
  descricao         text not null default '' check (length(descricao) <= 300),
  quantidade        numeric(12, 3) not null default 1 check (quantidade > 0 and quantidade <= 99999),
  unidade           text not null default 'un' check (length(btrim(unidade)) between 1 and 20),
  observacao        text not null default '' check (length(observacao) <= 1000),
  criada_por        text not null default '',
  criada_em         timestamptz not null default now(),
  alterada_por      text not null default '',
  alterada_em       timestamptz,
  revisao           integer,
  foreign key (irregularidade_id, inspecao_id)
    references public.inspecao_irregularidades (id, inspecao_id) on delete cascade,
  -- o código pode ficar para depois; a peça sem código precisa pelo menos dizer o que é
  constraint irregularidade_pecas_o_que_check check (btrim(codigo) <> '' or btrim(descricao) <> '')
);
create index if not exists irregularidade_pecas_irr_idx on public.irregularidade_pecas (irregularidade_id);
create index if not exists irregularidade_pecas_insp_idx on public.irregularidade_pecas (inspecao_id);
comment on table public.irregularidade_pecas is
  'As peças de que uma irregularidade precisa (sql/12). Só referência para o PCM: nenhuma ligação com estoque ou Protheus.';

-- ── 2. a foto: destaque e retirada ─────────────────────────────────────────

alter table public.inspecao_fotos add column if not exists destaque boolean not null default false;
alter table public.inspecao_fotos add column if not exists removida_em timestamptz;
alter table public.inspecao_fotos add column if not exists removida_por text not null default '';
alter table public.inspecao_fotos add column if not exists revisao integer;

-- ── 3. a revisão ───────────────────────────────────────────────────────────

alter table public.inspecoes add column if not exists revisao integer not null default 0;

create table if not exists public.inspecao_revisoes (
  id          uuid primary key,                   -- nasce no aparelho: pedir de novo devolve a mesma
  inspecao_id uuid not null references public.inspecoes (id),
  numero      integer not null check (numero >= 1),
  autor       text not null,
  papel       text not null default '',
  em          timestamptz not null default now(),
  motivo      text not null default '' check (length(motivo) <= 500),
  -- cada mudança: { tipo: registro|irregularidade|peca|foto|inspecao, id, acao: incluiu|alterou|retirou|devolveu|removeu,
  --                 campo, de, para, rotulo }
  mudancas    jsonb not null default '[]'::jsonb
                check (jsonb_typeof(mudancas) = 'array' and pg_column_size(mudancas) < 500000),
  unique (inspecao_id, numero)
);
comment on table public.inspecao_revisoes is
  'As revisões da inspeção concluída (sql/12): quem, quando e o que mudou, com o antes. Escrita só por salvar_revisao_inspecao.';

-- ── 4. o acompanhamento: a conversa e o histórico com o papel ──────────────

alter table public.irregularidade_historico add column if not exists papel text not null default '';
alter table public.irregularidade_historico add column if not exists revisao integer;

create table if not exists public.irregularidade_comentarios (
  id                uuid primary key,
  inspecao_id       uuid not null references public.inspecoes (id),
  irregularidade_id uuid not null,
  autor             text not null default '',
  papel             text not null default '',
  em                timestamptz not null default now(),
  texto             text not null check (length(btrim(texto)) between 1 and 2000),
  -- quem escreveu pede uma resposta (o PCM pede complemento ao inspetor, ou o contrário)
  pede_resposta     boolean not null default false,
  foreign key (irregularidade_id, inspecao_id)
    references public.inspecao_irregularidades (id, inspecao_id)
);
create index if not exists irregularidade_comentarios_irr_idx on public.irregularidade_comentarios (irregularidade_id, em);
comment on table public.irregularidade_comentarios is
  'A conversa do acompanhamento de uma irregularidade (sql/12): o inspetor e o PCM; só acrescenta.';

-- ── 5. as perguntas ────────────────────────────────────────────────────────

-- quem edita a inspeção concluída: quem fez a inspeção e o PCM (a do site; a feita fora tem os arquivos dela)
create or replace function public.insp_pode_revisar(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ve_inspecoes() and exists (
    select 1 from public.inspecoes i
     where i.id = p_id and i.situacao = 'concluida' and i.origem = 'site'
       and (public.papel_atual() = 'pcm' or i.registrada_por = public.nome_atual()))
$$;

-- a revisão em andamento nesta transação (marcada só dentro de salvar_revisao_inspecao): o número dela, ou nada
create or replace function public.insp_revisando(p_id uuid) returns integer
language sql stable set search_path = public as $$
  select case when current_setting('insp.revisando', true) = p_id::text
              then nullif(current_setting('insp.revisao_numero', true), '')::integer end
$$;

-- o que este banco tem (o site esconde o que depende de uma migração que ainda não rodou)
create or replace function public.insp_recursos() returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('versao', 12, 'apagar', true, 'de_fora', true, 'pecas', true, 'revisao', true,
                            'comentarios', true, 'destaque', true, 'livre_sem_registro', true)
$$;

-- ── 6. os gatilhos ─────────────────────────────────────────────────────────
-- As funções abaixo são as do 11 com a revisão: dentro de salvar_revisao_inspecao (e só dentro dela, só naquela
-- transação) a inspeção concluída recebe o que a revisão traz. Fora dela, tudo como antes.

-- a inspeção: a do 11; a revisão muda só o número da revisão e as observações gerais; a livre conclui sem registro
create or replace function public.insp_antes_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_reg int; v_na int; v_irr_sem int; v_incompl int; v_orfas int; v_soltas int;
  p record;
  faltas text[] := '{}';
  chave text := upper(regexp_replace(coalesce(new.frota, ''), '[^0-9A-Za-z]', '', 'g'));
  hoje date := timezone('America/Fortaleza', now())::date;
  v_obs text;
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.inspecoes_apagadas a where a.id = new.id) then
      raise exception 'Esta inspeção foi apagada pelo PCM: ela não volta.';
    end if;
    new.registrada_por := coalesce(public.nome_atual(), new.registrada_por);
    if new.origem = 'site' then
      new.inspetor := new.registrada_por;
    elsif public.nome_atual() is not null and public.papel_atual() is distinct from 'pcm' then
      -- a feita fora do sistema: o inspetor registra a dele; o PCM escreve quem fez
      new.inspetor := new.registrada_por;
    end if;
    new.numero := null;
    new.situacao := 'rascunho';
    new.concluida_em := null;
    new.iniciada_em := now();
    new.atualizado_em := now();
    new.revisao := 0;
    new.modo := coalesce(new.modo, 'checklist');
    if new.origem = 'site' and new.modo = 'livre' then
      new.modelo_id := null;
    elsif new.origem = 'site' then
      -- o modelo do tipo da frota, se houver; senão o geral
      if new.modelo_id is null or not exists (select 1 from public.checklist_modelos m where m.id = new.modelo_id and m.ativo) then
        select m.id into new.modelo_id from public.checklist_modelos m
         where m.ativo and (m.tipo_veiculo is null or m.tipo_veiculo = nullif(new.tipo_veiculo, ''))
         order by (m.tipo_veiculo is not null) desc, m.nome limit 1;
      end if;
      if new.modelo_id is null or not exists (
          select 1 from public.checklist_grupos g join public.checklist_componentes c on c.grupo_id = g.id
           where g.modelo_id = new.modelo_id and g.ativo and c.ativo) then
        raise exception 'O checklist não tem componentes ativos: comece uma inspeção livre ou peça a quem cuida do checklist para cadastrar.';
      end if;
    end if;
  else
    -- UPDATE
    if old.situacao = 'concluida' and public.insp_revisando(old.id) is not null then
      -- a revisão (só salvar_revisao_inspecao chega aqui): o número dela e as observações gerais; o resto (número,
      -- frota, data, situação, programação) fica como estava
      v_obs := new.obs_gerais;
      new := old;
      new.revisao := public.insp_revisando(old.id);
      new.obs_gerais := coalesce(v_obs, old.obs_gerais);
      new.atualizado_em := now();
      return new;
    end if;
    if old.situacao <> 'rascunho' then
      raise exception 'Esta inspeção já foi %: não muda mais.', case old.situacao when 'concluida' then 'concluída' else 'descartada' end;
    end if;
    new.id := old.id;
    new.registrada_por := old.registrada_por;
    if new.origem = 'site' then
      new.inspetor := old.inspetor;
    elsif public.nome_atual() is not null and public.papel_atual() is distinct from 'pcm' then
      new.inspetor := old.inspetor;
    end if;
    new.numero := old.numero;
    new.origem := old.origem;
    new.modelo_id := old.modelo_id;
    new.modo := old.modo;
    new.iniciada_em := old.iniciada_em;
    new.concluida_em := null;
    new.revisao := old.revisao;
    new.atualizado_em := now();
  end if;

  if new.origem = 'importada' and new.data > hoje then
    raise exception 'A inspeção feita fora do sistema não pode ter data depois de hoje.';
  end if;

  -- o vínculo com a programação: conferido quando muda (ou a frota muda); o dia e o mês vêm do plano
  if new.programacao_id is null then
    new.programacao_mes := '';
    new.programacao_dia := null;
  elsif tg_op = 'INSERT' or new.programacao_id is distinct from old.programacao_id or new.frota is distinct from old.frota then
    select * into p from public.insp_programacao_item(new.programacao_id);
    if not found then
      raise exception 'Essa programação não é uma inspeção do plano do mês.';
    end if;
    if not p.inspecao then
      raise exception 'Essa programação não é uma inspeção do plano do mês.';
    end if;
    if p.excluida or p.cancelada then
      raise exception 'Essa inspeção foi cancelada ou tirada do plano: comece como não programada.';
    end if;
    if upper(regexp_replace(p.frota, '[^0-9A-Za-z]', '', 'g')) <> chave then
      raise exception 'Essa programação é da frota %, não da %.', p.frota, new.frota;
    end if;
    new.programacao_mes := coalesce(p.mes, '');
    new.programacao_dia := case when p.prevista ~ '^\d{4}-\d{2}-\d{2}$' then p.prevista::date end;
  else
    new.programacao_mes := old.programacao_mes;
    new.programacao_dia := old.programacao_dia;
  end if;

  if tg_op = 'UPDATE' and new.situacao = 'concluida' then
    -- a do checklist pede pelo menos um registro; a livre, não (frota sem irregularidade: o inspetor confirma na
    -- tela); a feita fora do sistema não tem registro. O "não se aplica" com o porquê; o irregular com a
    -- irregularidade dele; a irregularidade com descrição e prioridade; nenhuma solta.
    select count(*) filter (where resultado <> 'pendente'),
           count(*) filter (where resultado = 'na' and btrim(justificativa) = '')
      into v_reg, v_na
      from public.inspecao_itens where inspecao_id = new.id;
    select count(*) into v_irr_sem from public.inspecao_itens x
     where x.inspecao_id = new.id and x.resultado = 'irregular'
       and not exists (select 1 from public.inspecao_irregularidades r
                        where r.inspecao_id = x.inspecao_id
                          and (r.item_id = x.id
                               or (r.item_id is null and x.componente_id is not null and r.componente_id = x.componente_id)));
    select count(*) filter (where btrim(descricao) = '' or prioridade is null),
           count(*) filter (where (r.item_id is not null and not exists (
                                     select 1 from public.inspecao_itens x where x.id = r.item_id and x.resultado = 'irregular'))
                               or (r.item_id is null and r.origem = 'checklist' and not exists (
                                     select 1 from public.inspecao_itens x where x.inspecao_id = r.inspecao_id
                                        and x.componente_id = r.componente_id and x.resultado = 'irregular'))),
           count(*) filter (where r.item_id is null and r.origem = 'adicional')
      into v_incompl, v_orfas, v_soltas
      from public.inspecao_irregularidades r where r.inspecao_id = new.id;
    if new.origem = 'site' and new.modo = 'checklist' and v_reg + v_soltas = 0 then
      faltas := faltas || 'a inspeção ainda não tem nenhum registro'::text;
    end if;
    if v_na > 0 then faltas := faltas || format('%s "não se aplica" sem o porquê', v_na); end if;
    if v_irr_sem > 0 then faltas := faltas || format('%s %s sem a descrição da irregularidade', v_irr_sem,
      case when v_irr_sem = 1 then 'registro irregular' else 'registros irregulares' end); end if;
    if v_incompl > 0 then faltas := faltas || format('%s irregularidade%s sem descrição ou prioridade', v_incompl,
      case when v_incompl = 1 then '' else 's' end); end if;
    if v_orfas > 0 then faltas := faltas || format('%s irregularidade%s presa%s a registro que não está irregular', v_orfas,
      case when v_orfas = 1 then '' else 's' end, case when v_orfas = 1 then '' else 's' end); end if;
    if array_length(faltas, 1) > 0 then
      raise exception 'Ainda não dá para concluir: %.', array_to_string(faltas, '; ');
    end if;
    new.concluida_em := now();
    new.numero := 'INS-' || to_char(timezone('America/Fortaleza', now()), 'YYYY') || '-'
                  || lpad(nextval('public.inspecao_numero_seq')::text, 4, '0');
    -- a data prevista como estava no plano na hora da conclusão
    if new.programacao_id is not null then
      select * into p from public.insp_programacao_item(new.programacao_id);
      if found then
        new.programacao_mes := coalesce(p.mes, '');
        new.programacao_dia := case when p.prevista ~ '^\d{4}-\d{2}-\d{2}$' then p.prevista::date end;
      end if;
    end if;
  end if;
  return new;
end $$;

-- a do 11, com o papel de quem concluiu na entrada da fila
create or replace function public.insp_depois_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p record;
  fora boolean := new.origem = 'importada';
begin
  if tg_op = 'INSERT' then
    if new.modo = 'checklist' and new.modelo_id is not null then
      insert into public.inspecao_itens (inspecao_id, componente_id, grupo, componente, ordem_grupo, ordem, obrigatorio)
      select new.id, c.id, g.nome, c.nome, g.ordem, c.ordem, c.obrigatorio
        from public.checklist_grupos g join public.checklist_componentes c on c.grupo_id = g.id
       where g.modelo_id = new.modelo_id and g.ativo and c.ativo
      on conflict do nothing;
    end if;
  elsif new.situacao = 'concluida' and old.situacao = 'rascunho' then
    insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel)
    select r.id, new.inspetor, 'entrada', '', 'aguardando_analise', coalesce(public.papel_atual(), '')
      from public.inspecao_irregularidades r where r.inspecao_id = new.id;
    -- a inspeção programada foi feita: a baixa do item do plano, uma vez, se ninguém já deu
    if new.programacao_id is not null then
      select * into p from public.insp_programacao_item(new.programacao_id);
      if found and p.inspecao and not p.realizada and not p.cancelada and not p.excluida then
        insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados, motivo, origem)
        values ('insp-' || new.id::text, case when fora then new.registrada_por else new.inspetor end,
                'prev_realizada', 'preventiva', new.programacao_id,
                jsonb_build_object('em', case when fora then to_char(new.data, 'YYYY-MM-DD')
                                              else to_char(timezone('America/Fortaleza', new.concluida_em), 'YYYY-MM-DD') end,
                                   'os', '', 'inspecao_id', new.id::text, 'inspecao_numero', new.numero)
                  || case when fora then jsonb_build_object('de_fora', true) else '{}'::jsonb end,
                '', 'inspecao')
        on conflict (id) do nothing;
      end if;
    end if;
  end if;
  return null;
end $$;

-- o registro: a do 11; na revisão, o registro livre novo (sempre uma irregularidade) e o nome do livre
create or replace function public.insp_antes_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_rev integer := public.insp_revisando(case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end);
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
  end if;
  if v_rev is not null then
    if tg_op = 'DELETE' then
      raise exception 'O registro da inspeção concluída não sai: corrija o que ele diz.';
    end if;
    if tg_op = 'INSERT' then
      if new.componente_id is not null then
        raise exception 'A revisão acrescenta registro livre (o checklist da inspeção fica como foi respondido).';
      end if;
      new.criado_em := now();
      new.atualizado_em := now();
      new.obrigatorio := false;
      new.grupo := btrim(coalesce(new.grupo, ''));
      new.componente := btrim(coalesce(new.componente, ''));
      new.ordem_grupo := 0;
      new.ordem := 0;
      new.resultado := 'irregular';
      new.justificativa := '';
      new.revisao := v_rev;
      return new;
    end if;
    -- UPDATE: só o nome do livre (sistema e componente); a condição e o resto ficam
    new.id := old.id; new.inspecao_id := old.inspecao_id; new.componente_id := old.componente_id;
    new.criado_em := old.criado_em; new.ordem_grupo := old.ordem_grupo; new.ordem := old.ordem;
    new.obrigatorio := old.obrigatorio; new.resultado := old.resultado; new.justificativa := old.justificativa;
    new.observacao := old.observacao; new.revisao := old.revisao;
    if old.componente_id is not null then
      new.grupo := old.grupo;
      new.componente := old.componente;
    else
      new.grupo := btrim(coalesce(new.grupo, ''));
      new.componente := btrim(coalesce(new.componente, ''));
    end if;
    new.atualizado_em := now();
    return new;
  end if;
  if coalesce((select situacao from public.inspecoes
                where id = case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end), '') <> 'rascunho' then
    raise exception 'A inspeção já foi concluída: os registros dela não mudam mais.';
  end if;
  if tg_op = 'DELETE' then
    if old.componente_id is not null then
      raise exception 'O item do checklist não se apaga: deixe sem avaliar.';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.criado_em := now();
    new.atualizado_em := now();
    new.revisao := null;
    if new.componente_id is null then
      new.obrigatorio := false;
      new.grupo := btrim(coalesce(new.grupo, ''));
      new.componente := btrim(coalesce(new.componente, ''));
      new.ordem_grupo := 0;
      new.ordem := 0;
    end if;
    return new;
  end if;
  -- UPDATE
  new.id := old.id;
  new.inspecao_id := old.inspecao_id;
  new.componente_id := old.componente_id;
  new.criado_em := old.criado_em;
  new.ordem_grupo := old.ordem_grupo;
  new.ordem := old.ordem;
  new.obrigatorio := old.obrigatorio;
  new.revisao := old.revisao;
  if old.componente_id is not null then
    new.grupo := old.grupo;
    new.componente := old.componente;
  else
    new.grupo := btrim(coalesce(new.grupo, ''));
    new.componente := btrim(coalesce(new.componente, ''));
  end if;
  new.atualizado_em := now();
  return new;
end $$;

-- a irregularidade: a do 11; na revisão, a nova (de um registro livre novo) e a parte do inspetor; o tratamento
-- continua só do PCM, e nunca pela revisão
create or replace function public.insp_antes_irregularidade() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sit text;
  v_rev integer := public.insp_revisando(case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end);
  x record;
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
  end if;
  select situacao into v_sit from public.inspecoes
   where id = case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end;

  if tg_op = 'DELETE' then
    if v_sit <> 'rascunho' then
      raise exception 'A inspeção já foi concluída: a irregularidade fica registrada.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if v_sit <> 'rascunho' and v_rev is null then
      raise exception 'A inspeção já foi concluída: não recebe irregularidade nova.';
    end if;
    if new.item_id is not null then
      select i.componente_id, i.grupo, i.componente into x
        from public.inspecao_itens i where i.id = new.item_id and i.inspecao_id = new.inspecao_id;
      if not found then
        raise exception 'Esse registro não é desta inspeção.';
      end if;
      new.componente_id := x.componente_id;
      new.origem := case when x.componente_id is null then 'adicional' else 'checklist' end;
      new.grupo := x.grupo;
      new.componente := x.componente;
    elsif v_rev is not null then
      raise exception 'A irregularidade nova da revisão vai presa a um registro.';
    elsif new.origem = 'checklist' then
      select i.grupo, i.componente into new.grupo, new.componente
        from public.inspecao_itens i where i.inspecao_id = new.inspecao_id and i.componente_id = new.componente_id;
      if not found then
        raise exception 'Esse componente não está no checklist desta inspeção.';
      end if;
    end if;
    new.criada_em := now();
    new.revisao := v_rev;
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
  new.item_id := old.item_id;
  new.criada_em := old.criada_em;
  new.revisao := old.revisao;
  if old.item_id is not null and (v_sit = 'rascunho' or v_rev is not null) then
    select i.grupo, i.componente into new.grupo, new.componente from public.inspecao_itens i where i.id = old.item_id;
  elsif old.item_id is not null or new.origem = 'checklist' then
    new.grupo := old.grupo;
    new.componente := old.componente;
  end if;
  if v_sit = 'rascunho' or v_rev is not null then
    -- no rascunho o tratamento ainda não existe; na revisão ele não muda (é do PCM, pela fila)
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
     or new.prioridade is distinct from old.prioridade or new.precisa_peca is distinct from old.precisa_peca then
    raise exception 'O que o inspetor registrou não muda depois de concluída a inspeção (só pela revisão: Editar a inspeção).';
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

-- o histórico da irregularidade: uma linha por campo que mudou, com o papel de quem mudou e a revisão (o tratamento
-- do PCM, como no 09; e a parte do inspetor, que só muda pela revisão)
create or replace function public.insp_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quem text := coalesce(public.nome_atual(), 'SQL Editor');
  v_papel text := coalesce(public.papel_atual(), '');
  v_rev integer := public.insp_revisando(new.inspecao_id);
begin
  if (select situacao from public.inspecoes where id = new.inspecao_id) <> 'concluida' then
    return null;
  end if;
  insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
  select new.id, quem, c.campo, c.de, c.para, v_papel, v_rev
    from (values
      ('situacao', old.situacao, new.situacao),
      ('analise', old.analise, new.analise),
      ('encaminhamento', old.encaminhamento, new.encaminhamento),
      ('responsavel', old.responsavel, new.responsavel),
      ('fornecedor', old.fornecedor, new.fornecedor),
      ('os_protheus', old.os_protheus, new.os_protheus),
      ('proxima_parada', case when old.proxima_parada then 'sim' else 'não' end,
                         case when new.proxima_parada then 'sim' else 'não' end),
      ('sistema', old.grupo, new.grupo),
      ('componente', old.componente, new.componente),
      ('descricao', old.descricao, new.descricao),
      ('observacao', old.observacao, new.observacao),
      ('prioridade', coalesce('P' || old.prioridade::text, ''), coalesce('P' || new.prioridade::text, '')),
      ('precisa_peca', case when old.precisa_peca then 'sim' else 'não' end,
                       case when new.precisa_peca then 'sim' else 'não' end)
    ) as c (campo, de, para)
   where c.de is distinct from c.para;
  return null;
end $$;

-- a foto: no rascunho entra, sai e muda o destaque; na revisão entra, muda o destaque e é retirada ou devolvida
-- (nunca apagada: o arquivo e a linha ficam); fora disso, como está
create or replace function public.insp_antes_foto() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_insp uuid := case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end;
  v_rev integer := public.insp_revisando(v_insp);
  v_sit text;
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
  end if;
  select situacao into v_sit from public.inspecoes where id = v_insp;
  if coalesce(v_sit, '') <> 'rascunho' and v_rev is null then
    raise exception 'A inspeção já foi concluída: as fotos dela ficam como estão (mudam só pela revisão: Editar a inspeção).';
  end if;
  if tg_op = 'DELETE' then
    if v_rev is not null then
      raise exception 'A foto da inspeção concluída não se apaga: ela é retirada do relatório e fica guardada.';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.autor := coalesce(public.nome_atual(), new.autor);
    new.criada_em := now();
    new.removida_em := null;
    new.removida_por := '';
    new.revisao := v_rev;
    return new;
  end if;
  -- UPDATE: a foto em si não muda
  new.id := old.id; new.inspecao_id := old.inspecao_id; new.irregularidade_id := old.irregularidade_id;
  new.componente_id := old.componente_id; new.item_id := old.item_id; new.largura := old.largura;
  new.altura := old.altura; new.bytes := old.bytes; new.autor := old.autor; new.criada_em := old.criada_em;
  new.revisao := old.revisao;
  if v_rev is null then
    new.removida_em := old.removida_em;
    new.removida_por := old.removida_por;
  elsif new.removida_em is not null and old.removida_em is null then
    new.removida_em := now();
    new.removida_por := coalesce(public.nome_atual(), 'SQL Editor');
  elsif new.removida_em is null and old.removida_em is not null then
    new.removida_por := '';
  else
    new.removida_em := old.removida_em;
    new.removida_por := old.removida_por;
  end if;
  return new;
end $$;

drop trigger if exists insp_antes on public.inspecao_fotos;
create trigger insp_antes before insert or update or delete on public.inspecao_fotos
  for each row execute function public.insp_antes_foto();

-- a peça: no rascunho, como o resto do registro; depois de concluída, só pela revisão
create or replace function public.insp_antes_peca() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_insp uuid := case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end;
  v_rev integer := public.insp_revisando(v_insp);
  v_sit text;
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
  end if;
  select situacao into v_sit from public.inspecoes where id = v_insp;
  if coalesce(v_sit, '') <> 'rascunho' and v_rev is null then
    raise exception 'A inspeção já foi concluída: a peça muda só pela revisão (Editar a inspeção).';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.codigo := btrim(coalesce(new.codigo, ''));
  new.descricao := btrim(coalesce(new.descricao, ''));
  new.unidade := coalesce(nullif(btrim(coalesce(new.unidade, '')), ''), 'un');
  new.observacao := btrim(coalesce(new.observacao, ''));
  if tg_op = 'INSERT' then
    new.criada_por := coalesce(public.nome_atual(), 'SQL Editor');
    -- a hora do relógio, não a da transação: as peças que sobem juntas (o rascunho manda todas de uma vez; a revisão
    -- grava todas na mesma transação) ficam na ordem em que entraram, e não na do id
    new.criada_em := clock_timestamp();
    new.alterada_por := '';
    new.alterada_em := null;
    new.revisao := v_rev;
    return new;
  end if;
  new.id := old.id; new.inspecao_id := old.inspecao_id; new.irregularidade_id := old.irregularidade_id;
  new.criada_por := old.criada_por; new.criada_em := old.criada_em; new.revisao := old.revisao;
  if (new.codigo, new.descricao, new.quantidade, new.unidade, new.observacao)
     is distinct from (old.codigo, old.descricao, old.quantidade, old.unidade, old.observacao) then
    new.alterada_por := coalesce(public.nome_atual(), 'SQL Editor');
    new.alterada_em := now();
  else
    new.alterada_por := old.alterada_por;
    new.alterada_em := old.alterada_em;
  end if;
  return new;
end $$;

drop trigger if exists insp_antes on public.irregularidade_pecas;
create trigger insp_antes before insert or update or delete on public.irregularidade_pecas
  for each row execute function public.insp_antes_peca();

-- a conversa: só acrescenta, na inspeção concluída, assinada pelo banco
create or replace function public.insp_antes_comentario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
  end if;
  if tg_op <> 'INSERT' then
    raise exception 'A conversa do acompanhamento não se apaga nem se reescreve: escreva de novo.';
  end if;
  if coalesce((select situacao from public.inspecoes where id = new.inspecao_id), '') <> 'concluida' then
    raise exception 'A conversa do acompanhamento começa quando a inspeção é concluída.';
  end if;
  new.autor := coalesce(public.nome_atual(), 'SQL Editor');
  new.papel := coalesce(public.papel_atual(), '');
  new.em := now();
  new.texto := btrim(new.texto);
  return new;
end $$;

drop trigger if exists insp_antes on public.irregularidade_comentarios;
create trigger insp_antes before insert or update or delete on public.irregularidade_comentarios
  for each row execute function public.insp_antes_comentario();

-- o relatório: o do 09; a versão nova também é de quem fez a inspeção, quando há uma revisão depois da última versão
create or replace function public.insp_antes_relatorio() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ultima int;
  v_ult_sit text;
  v_ult_em timestamptz;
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
      select situacao, gerado_em into v_ult_sit, v_ult_em from public.inspecao_relatorios
       where inspecao_id = new.inspecao_id and versao = v_ultima;
      if public.papel_atual() is distinct from 'pcm' and public.nome_atual() is not null
         and not (public.insp_pode_revisar(new.inspecao_id) and exists (
                    select 1 from public.inspecao_revisoes v where v.inspecao_id = new.inspecao_id and v.em > v_ult_em)) then
        raise exception 'Versão nova do relatório é do PCM (quem fez a inspeção gera a dele depois de editar a inspeção).';
      end if;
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

-- ── 7. salvar a revisão ────────────────────────────────────────────────────
-- `p_mudancas` traz o que a pessoa quer que fique, entidade por entidade (o que não vem, fica como está):
--   { registros:        [{ id, novo?, sistema, componente }],                      -- o livre (o novo é irregularidade)
--     irregularidades:  [{ id, novo?, item_id?, descricao, observacao, prioridade, precisa_peca, sistema?, componente? }],
--     pecas:            [{ id, irregularidade_id, codigo, descricao, quantidade, unidade, observacao }],   -- nova ou mudada
--     pecas_removidas:  [id],
--     fotos_novas:      [{ id, item_id | irregularidade_id, largura, altura, bytes, destaque }],  -- o arquivo já no bucket
--     fotos:            [{ id, destaque?, removida? }],
--     obs_gerais:       texto (opcional) }
-- O banco compara com o que está gravado, muda só o que difere e registra cada mudança com o antes e o depois. Tudo
-- numa transação: uma recusa no meio desfaz tudo. `p_base` é o número da revisão que a pessoa tinha aberto: se outra
-- revisão entrou nesse meio tempo, recusa (MK409) e nada muda. `p_revisao` nasce no aparelho: pedir de novo devolve
-- a mesma revisão, sem repetir.
create or replace function public.salvar_revisao_inspecao(
  p_inspecao uuid, p_revisao uuid, p_base integer, p_mudancas jsonb, p_motivo text default '')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  i public.inspecoes%rowtype;
  v_ja public.inspecao_revisoes%rowtype;
  v_quem text := coalesce(public.nome_atual(), 'SQL Editor');
  v_papel text := coalesce(public.papel_atual(), case when public.nome_atual() is null then 'banco' else '' end);
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_mud jsonb := coalesce(p_mudancas, '{}'::jsonb);
  v_log jsonb := '[]'::jsonb;
  v_num integer;
  v_fotos_de uuid[] := '{}';
  v_obs_nova text;
  m jsonb; x record; r record; f record;
  pc public.irregularidade_pecas%rowtype;
  v_id uuid; v_txt text; v_rot text; v_bool boolean; v_prio smallint; v_n integer;
  v_cod text; v_desc text; v_qtd numeric; v_un text; v_obs text;
begin
  if p_revisao is null or p_inspecao is null then
    raise exception 'Falta o identificador da inspeção ou da revisão.';
  end if;
  if not (public.insp_pode_revisar(p_inspecao) or public.insp_pcm_ou_banco()) then
    raise exception 'Editar a inspeção concluída é de quem fez a inspeção e do PCM.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_mud) <> 'object' then
    raise exception 'As mudanças vieram num formato que o banco não entende.';
  end if;
  if length(v_motivo) > 500 then
    raise exception 'A observação da revisão passou de 500 letras.';
  end if;

  select * into i from public.inspecoes where id = p_inspecao for update;
  if not found then
    raise exception 'Inspeção não encontrada.';
  end if;
  -- a mesma revisão de novo (a resposta da primeira vez se perdeu): devolve a que já entrou, sem repetir
  select * into v_ja from public.inspecao_revisoes where id = p_revisao;
  if found then
    if v_ja.inspecao_id <> p_inspecao then
      raise exception 'Essa revisão é de outra inspeção.';
    end if;
    return jsonb_build_object('numero', v_ja.numero, 'repetida', true, 'mudancas', jsonb_array_length(v_ja.mudancas));
  end if;
  if i.situacao <> 'concluida' then
    raise exception 'Só a inspeção concluída se edita pela revisão (o rascunho se edita direto).';
  end if;
  if i.origem <> 'site' then
    raise exception 'A inspeção feita fora do sistema não tem registros para editar: os arquivos dela se põem e tiram na ficha.';
  end if;
  if p_base is distinct from i.revisao then
    raise exception 'Outra revisão desta inspeção foi salva enquanto você editava (ela está agora na revisão %): abra de novo para ver.',
      i.revisao using errcode = 'MK409';
  end if;

  v_num := i.revisao + 1;
  perform set_config('insp.revisando', p_inspecao::text, true);
  perform set_config('insp.revisao_numero', v_num::text, true);

  -- 1. os registros livres: os novos (sempre irregularidade) e o nome dos que já existem
  for m in select value from jsonb_array_elements(coalesce(v_mud->'registros', '[]'::jsonb)) loop
    v_id := (m->>'id')::uuid;
    if coalesce((m->>'novo')::boolean, false) then
      if btrim(coalesce(m->>'sistema', '')) = '' or btrim(coalesce(m->>'componente', '')) = '' then
        raise exception 'O registro novo precisa do sistema e do componente.';
      end if;
      insert into public.inspecao_itens (id, inspecao_id, componente_id, grupo, componente, resultado)
      values (v_id, p_inspecao, null, m->>'sistema', m->>'componente', 'irregular');
      select grupo, componente into x from public.inspecao_itens where id = v_id;
      v_log := v_log || jsonb_build_object('tipo', 'registro', 'id', v_id, 'acao', 'incluiu',
                                           'rotulo', x.grupo || ' › ' || x.componente);
    else
      select * into x from public.inspecao_itens where id = v_id and inspecao_id = p_inspecao;
      if not found then
        raise exception 'Um registro da revisão não está nesta inspeção.';
      end if;
      if x.componente_id is not null then
        raise exception 'O registro do checklist não muda de nome.';
      end if;
      if (m ? 'sistema' and btrim(coalesce(m->>'sistema', '')) = '') or (m ? 'componente' and btrim(coalesce(m->>'componente', '')) = '') then
        raise exception 'O registro não pode ficar sem o sistema ou sem o componente.';
      end if;
      update public.inspecao_itens
         set grupo = case when m ? 'sistema' then m->>'sistema' else grupo end,
             componente = case when m ? 'componente' then m->>'componente' else componente end
       where id = v_id
      returning grupo, componente into r;
      if r.grupo is distinct from x.grupo then
        v_log := v_log || jsonb_build_object('tipo', 'registro', 'id', v_id, 'acao', 'alterou', 'campo', 'sistema',
                                             'de', x.grupo, 'para', r.grupo, 'rotulo', r.grupo || ' › ' || r.componente);
      end if;
      if r.componente is distinct from x.componente then
        v_log := v_log || jsonb_build_object('tipo', 'registro', 'id', v_id, 'acao', 'alterou', 'campo', 'componente',
                                             'de', x.componente, 'para', r.componente, 'rotulo', r.grupo || ' › ' || r.componente);
      end if;
    end if;
  end loop;

  -- 2. as irregularidades: a nova (do registro novo) e a parte do inspetor das que já existem
  for m in select value from jsonb_array_elements(coalesce(v_mud->'irregularidades', '[]'::jsonb)) loop
    v_id := (m->>'id')::uuid;
    if m ? 'prioridade' then
      v_prio := case when m->>'prioridade' in ('1', '2', '3') then (m->>'prioridade')::smallint end;
      if v_prio is null then
        raise exception 'A irregularidade precisa da prioridade (P1, P2 ou P3).';
      end if;
    end if;
    if m ? 'descricao' and btrim(coalesce(m->>'descricao', '')) = '' then
      raise exception 'A irregularidade não pode ficar sem a descrição.';
    end if;
    if coalesce((m->>'novo')::boolean, false) then
      select * into x from public.inspecao_itens where id = (m->>'item_id')::uuid and inspecao_id = p_inspecao;
      if not found then
        raise exception 'A irregularidade nova precisa de um registro desta inspeção.';
      end if;
      if x.resultado <> 'irregular' then
        raise exception 'A irregularidade nova vai num registro de irregularidade.';
      end if;
      if exists (select 1 from public.inspecao_irregularidades where item_id = x.id) then
        raise exception 'Esse registro já tem a irregularidade dele.';
      end if;
      if not (m ? 'descricao') or not (m ? 'prioridade') then
        raise exception 'A irregularidade nova precisa da descrição e da prioridade.';
      end if;
      insert into public.inspecao_irregularidades (id, inspecao_id, item_id, origem, grupo, componente, descricao,
                                                   observacao, prioridade, precisa_peca)
      values (v_id, p_inspecao, x.id, 'adicional', x.grupo, x.componente, btrim(m->>'descricao'),
              btrim(coalesce(m->>'observacao', '')), v_prio, coalesce((m->>'precisa_peca')::boolean, false));
      insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
      values (v_id, v_quem, 'entrada', '', 'aguardando_analise', v_papel, v_num);
      v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'incluiu',
                                           'rotulo', x.grupo || ' › ' || x.componente, 'para', btrim(m->>'descricao'));
    else
      select * into r from public.inspecao_irregularidades where id = v_id and inspecao_id = p_inspecao;
      if not found then
        raise exception 'Uma irregularidade da revisão não está nesta inspeção.';
      end if;
      if (m ? 'sistema' or m ? 'componente') and r.item_id is null and r.origem = 'adicional' then
        if (m ? 'sistema' and btrim(coalesce(m->>'sistema', '')) = '') or (m ? 'componente' and btrim(coalesce(m->>'componente', '')) = '') then
          raise exception 'O registro não pode ficar sem o sistema ou sem o componente.';
        end if;
      end if;
      update public.inspecao_irregularidades
         set descricao = case when m ? 'descricao' then btrim(m->>'descricao') else descricao end,
             observacao = case when m ? 'observacao' then btrim(coalesce(m->>'observacao', '')) else observacao end,
             prioridade = case when m ? 'prioridade' then v_prio else prioridade end,
             precisa_peca = case when m ? 'precisa_peca' then coalesce((m->>'precisa_peca')::boolean, false) else precisa_peca end,
             grupo = case when m ? 'sistema' and item_id is null and origem = 'adicional' then btrim(m->>'sistema') else grupo end,
             componente = case when m ? 'componente' and item_id is null and origem = 'adicional' then btrim(m->>'componente') else componente end
       where id = v_id
      returning * into f;
      v_rot := f.grupo || ' › ' || f.componente;
      if f.descricao is distinct from r.descricao then
        v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'alterou', 'campo', 'descricao',
                                             'de', r.descricao, 'para', f.descricao, 'rotulo', v_rot);
      end if;
      if f.observacao is distinct from r.observacao then
        v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'alterou', 'campo', 'observacao',
                                             'de', r.observacao, 'para', f.observacao, 'rotulo', v_rot);
      end if;
      if f.prioridade is distinct from r.prioridade then
        v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'alterou', 'campo', 'prioridade',
                                             'de', coalesce('P' || r.prioridade::text, ''), 'para', coalesce('P' || f.prioridade::text, ''),
                                             'rotulo', v_rot);
      end if;
      if f.precisa_peca is distinct from r.precisa_peca then
        v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'alterou', 'campo', 'precisa_peca',
                                             'de', case when r.precisa_peca then 'sim' else 'não' end,
                                             'para', case when f.precisa_peca then 'sim' else 'não' end, 'rotulo', v_rot);
      end if;
      if f.grupo is distinct from r.grupo then
        v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'alterou', 'campo', 'sistema',
                                             'de', r.grupo, 'para', f.grupo, 'rotulo', v_rot);
      end if;
      if f.componente is distinct from r.componente then
        v_log := v_log || jsonb_build_object('tipo', 'irregularidade', 'id', v_id, 'acao', 'alterou', 'campo', 'componente',
                                             'de', r.componente, 'para', f.componente, 'rotulo', v_rot);
      end if;
    end if;
  end loop;

  -- 3. as peças: nova ou mudada; e as que saem
  for m in select value from jsonb_array_elements(coalesce(v_mud->'pecas', '[]'::jsonb)) loop
    v_id := (m->>'id')::uuid;
    select * into pc from public.irregularidade_pecas where id = v_id;
    if btrim(coalesce(case when m ? 'codigo' then m->>'codigo' else pc.codigo end, '')) = ''
       and btrim(coalesce(case when m ? 'descricao' then m->>'descricao' else pc.descricao end, '')) = '' then
      raise exception 'A peça precisa do código ou da descrição (o código pode ficar para depois).';
    end if;
    if m ? 'quantidade' and coalesce((m->>'quantidade')::numeric, 0) <= 0 then
      raise exception 'A quantidade da peça tem de ser maior que zero.';
    end if;
    if found then
      if pc.inspecao_id <> p_inspecao then
        raise exception 'Uma peça da revisão não é desta inspeção.';
      end if;
      update public.irregularidade_pecas
         set codigo = case when m ? 'codigo' then coalesce(m->>'codigo', '') else codigo end,
             descricao = case when m ? 'descricao' then coalesce(m->>'descricao', '') else descricao end,
             quantidade = case when m ? 'quantidade' then (m->>'quantidade')::numeric else quantidade end,
             unidade = case when m ? 'unidade' then coalesce(m->>'unidade', '') else unidade end,
             observacao = case when m ? 'observacao' then coalesce(m->>'observacao', '') else observacao end
       where id = v_id
      returning * into r;
      if (r.codigo, r.descricao, r.quantidade, r.unidade, r.observacao)
         is distinct from (pc.codigo, pc.descricao, pc.quantidade, pc.unidade, pc.observacao) then
        v_txt := public.insp_texto_peca(pc.codigo, pc.descricao, pc.quantidade, pc.unidade);
        v_rot := public.insp_texto_peca(r.codigo, r.descricao, r.quantidade, r.unidade);
        v_log := v_log || jsonb_build_object('tipo', 'peca', 'id', v_id, 'irregularidade_id', r.irregularidade_id,
                                             'acao', 'alterou', 'de', v_txt, 'para', v_rot,
                                             'de_obs', pc.observacao, 'para_obs', r.observacao,
                                             'rotulo', public.insp_rotulo_irregularidade(r.irregularidade_id));
        insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
        values (r.irregularidade_id, v_quem, 'peca', v_txt || case when pc.observacao <> '' then ' (' || pc.observacao || ')' else '' end,
                v_rot || case when r.observacao <> '' then ' (' || r.observacao || ')' else '' end, v_papel, v_num);
      end if;
    else
      if not exists (select 1 from public.inspecao_irregularidades
                      where id = (m->>'irregularidade_id')::uuid and inspecao_id = p_inspecao) then
        raise exception 'A peça nova precisa de uma irregularidade desta inspeção.';
      end if;
      insert into public.irregularidade_pecas (id, inspecao_id, irregularidade_id, codigo, descricao, quantidade, unidade, observacao)
      values (v_id, p_inspecao, (m->>'irregularidade_id')::uuid, coalesce(m->>'codigo', ''), coalesce(m->>'descricao', ''),
              coalesce((m->>'quantidade')::numeric, 1), coalesce(m->>'unidade', 'un'), coalesce(m->>'observacao', ''))
      returning * into r;
      v_rot := public.insp_texto_peca(r.codigo, r.descricao, r.quantidade, r.unidade);
      v_log := v_log || jsonb_build_object('tipo', 'peca', 'id', v_id, 'irregularidade_id', r.irregularidade_id,
                                           'acao', 'incluiu', 'para', v_rot, 'para_obs', r.observacao,
                                           'rotulo', public.insp_rotulo_irregularidade(r.irregularidade_id));
      insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
      values (r.irregularidade_id, v_quem, 'peca', '', v_rot || case when r.observacao <> '' then ' (' || r.observacao || ')' else '' end,
              v_papel, v_num);
    end if;
  end loop;
  for m in select value from jsonb_array_elements(coalesce(v_mud->'pecas_removidas', '[]'::jsonb)) loop
    v_id := (m #>> '{}')::uuid;
    delete from public.irregularidade_pecas where id = v_id and inspecao_id = p_inspecao returning * into pc;
    if not found then
      continue;                                  -- já tinha saído: nada a registrar
    end if;
    v_txt := public.insp_texto_peca(pc.codigo, pc.descricao, pc.quantidade, pc.unidade);
    v_log := v_log || jsonb_build_object('tipo', 'peca', 'id', v_id, 'irregularidade_id', pc.irregularidade_id,
                                         'acao', 'removeu', 'de', v_txt, 'de_obs', pc.observacao,
                                         'rotulo', public.insp_rotulo_irregularidade(pc.irregularidade_id));
    insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
    values (pc.irregularidade_id, v_quem, 'peca', v_txt, '', v_papel, v_num);
  end loop;

  -- 4. as fotos novas (o arquivo já subiu: o site sobe antes de chamar) e as que mudam
  for m in select value from jsonb_array_elements(coalesce(v_mud->'fotos_novas', '[]'::jsonb)) loop
    v_id := (m->>'id')::uuid;
    if exists (select 1 from public.inspecao_fotos where id = v_id) then
      raise exception 'Essa foto já está na inspeção.';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'inspecoes'
                    and o.name = 'fotos/' || p_inspecao::text || '/' || v_id::text || '.jpg') then
      raise exception 'Uma foto nova ainda não chegou ao banco: salve de novo.';
    end if;
    insert into public.inspecao_fotos (id, inspecao_id, item_id, irregularidade_id, componente_id, largura, altura, bytes,
                                       autor, destaque)
    values (v_id, p_inspecao, nullif(m->>'item_id', '')::uuid, nullif(m->>'irregularidade_id', '')::uuid, null,
            nullif(m->>'largura', '')::integer, nullif(m->>'altura', '')::integer, nullif(m->>'bytes', '')::integer,
            v_quem, coalesce((m->>'destaque')::boolean, false))
    returning * into f;
    v_fotos_de := v_fotos_de || coalesce(f.item_id, f.irregularidade_id);
    v_rot := public.insp_rotulo_da_foto(f.id);
    v_log := v_log || jsonb_build_object('tipo', 'foto', 'id', v_id, 'acao', 'incluiu', 'rotulo', v_rot);
    if public.insp_irregularidade_da_foto(f.id) is not null then
      insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
      values (public.insp_irregularidade_da_foto(f.id), v_quem, 'foto', '', 'incluída', v_papel, v_num);
    end if;
  end loop;
  for m in select value from jsonb_array_elements(coalesce(v_mud->'fotos', '[]'::jsonb)) loop
    v_id := (m->>'id')::uuid;
    select * into f from public.inspecao_fotos where id = v_id and inspecao_id = p_inspecao;
    if not found then
      raise exception 'Uma foto da revisão não está nesta inspeção.';
    end if;
    v_rot := public.insp_rotulo_da_foto(v_id);
    if m ? 'destaque' and coalesce((m->>'destaque')::boolean, false) is distinct from f.destaque then
      update public.inspecao_fotos set destaque = coalesce((m->>'destaque')::boolean, false) where id = v_id;
      v_log := v_log || jsonb_build_object('tipo', 'foto', 'id', v_id, 'acao', 'alterou', 'campo', 'destaque',
                                           'de', case when f.destaque then 'sim' else 'não' end,
                                           'para', case when f.destaque then 'não' else 'sim' end, 'rotulo', v_rot);
    end if;
    if m ? 'removida' and coalesce((m->>'removida')::boolean, false) is distinct from (f.removida_em is not null) then
      v_bool := coalesce((m->>'removida')::boolean, false);
      update public.inspecao_fotos set removida_em = case when v_bool then now() end where id = v_id;
      if not v_bool then
        v_fotos_de := v_fotos_de || coalesce(f.item_id, f.irregularidade_id);
      end if;
      v_log := v_log || jsonb_build_object('tipo', 'foto', 'id', v_id, 'acao', case when v_bool then 'retirou' else 'devolveu' end,
                                           'rotulo', v_rot);
      if public.insp_irregularidade_da_foto(v_id) is not null then
        insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para, papel, revisao)
        values (public.insp_irregularidade_da_foto(v_id), v_quem, 'foto', '',
                case when v_bool then 'retirada' else 'devolvida' end, v_papel, v_num);
      end if;
    end if;
  end loop;
  -- no máximo 8 fotos à vista por registro (como no rascunho)
  select count(*) into v_n from (
    select coalesce(item_id, irregularidade_id, componente_id) as dono
      from public.inspecao_fotos
     where inspecao_id = p_inspecao and removida_em is null and coalesce(item_id, irregularidade_id, componente_id) = any (v_fotos_de)
     group by 1 having count(*) > 8) t;
  if v_n > 0 then
    raise exception 'Cabem até 8 fotos por registro: retire alguma antes de pôr outra.';
  end if;

  -- 5. as observações gerais da inspeção
  if v_mud ? 'obs_gerais' and btrim(coalesce(v_mud->>'obs_gerais', '')) is distinct from i.obs_gerais then
    if length(btrim(coalesce(v_mud->>'obs_gerais', ''))) > 4000 then
      raise exception 'As observações gerais passaram de 4000 letras.';
    end if;
    v_obs_nova := btrim(coalesce(v_mud->>'obs_gerais', ''));
    v_log := v_log || jsonb_build_object('tipo', 'inspecao', 'id', p_inspecao, 'acao', 'alterou', 'campo', 'obs_gerais',
                                         'de', i.obs_gerais, 'para', btrim(coalesce(v_mud->>'obs_gerais', '')));
  end if;

  if jsonb_array_length(v_log) = 0 then
    perform set_config('insp.revisando', '', true);
    perform set_config('insp.revisao_numero', '', true);
    return jsonb_build_object('numero', i.revisao, 'vazia', true, 'mudancas', 0);
  end if;

  -- 6. a revisão: o número na inspeção e a linha com tudo o que mudou
  update public.inspecoes set revisao = v_num, obs_gerais = coalesce(v_obs_nova, obs_gerais) where id = p_inspecao;
  insert into public.inspecao_revisoes (id, inspecao_id, numero, autor, papel, motivo, mudancas)
  values (p_revisao, p_inspecao, v_num, v_quem, v_papel, v_motivo, v_log);
  perform set_config('insp.revisando', '', true);
  perform set_config('insp.revisao_numero', '', true);
  return jsonb_build_object('numero', v_num, 'mudancas', jsonb_array_length(v_log));
end $$;

-- onde está a irregularidade, para a revisão: "Freios › Pastilha"
create or replace function public.insp_rotulo_irregularidade(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(' › ', nullif(x.grupo, ''), nullif(x.componente, '')) from public.inspecao_irregularidades x where x.id = p_id
$$;

-- a peça em texto curto, para o histórico e a revisão: "2 un · ABC-123 · Pastilha de freio"
create or replace function public.insp_texto_peca(p_codigo text, p_descricao text, p_qtd numeric, p_un text) returns text
language sql immutable set search_path = public as $$
  select concat_ws(' · ', replace(trim(trailing '.' from trim(trailing '0' from p_qtd::text)), '.', ',') || ' '
                          || coalesce(nullif(btrim(p_un), ''), 'un'),
                   coalesce(nullif(btrim(p_codigo), ''), 'sem código'), nullif(btrim(p_descricao), ''))
$$;

-- o registro de uma foto, em palavras ("Freios › Pastilha")
create or replace function public.insp_rotulo_da_foto(p_foto uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select x.grupo || ' › ' || x.componente from public.inspecao_fotos f
                     join public.inspecao_itens x on x.id = f.item_id or (f.item_id is null and x.inspecao_id = f.inspecao_id and x.componente_id = f.componente_id)
                    where f.id = p_foto limit 1),
                  (select r.grupo || ' › ' || r.componente from public.inspecao_fotos f
                     join public.inspecao_irregularidades r on r.id = f.irregularidade_id where f.id = p_foto),
                  '')
$$;

-- a irregularidade a que a foto pertence (a do registro dela, ou a de antes), se houver
create or replace function public.insp_irregularidade_da_foto(p_foto uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select f.irregularidade_id from public.inspecao_fotos f where f.id = p_foto),
    (select r.id from public.inspecao_fotos f join public.inspecao_irregularidades r on r.item_id = f.item_id
      where f.id = p_foto and f.item_id is not null limit 1),
    (select r.id from public.inspecao_fotos f join public.inspecao_irregularidades r
        on r.inspecao_id = f.inspecao_id and r.componente_id = f.componente_id and r.item_id is null
      where f.id = p_foto and f.componente_id is not null limit 1))
$$;

-- ── 8. apagar: o do 11, com o que este acrescenta ──────────────────────────

create or replace function public.apagar_inspecao(p_id uuid, p_motivo text, p_quem text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  i public.inspecoes%rowtype;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_quem text := coalesce(public.nome_atual(), nullif(btrim(coalesce(p_quem, '')), ''), 'SQL Editor');
  v_arqs text[];
  v_resumo jsonb;
  v_baixa text := 'sem';
  v_ev record;
  v_ult text;
  v_adiada boolean := false;
  v_n int;
  e record;
begin
  if not public.insp_pcm_ou_banco() then
    raise exception 'Apagar inspeção é do PCM.' using errcode = '42501';
  end if;
  if length(v_motivo) < 3 then
    raise exception 'Escreva o motivo de apagar (pelo menos 3 letras).';
  end if;
  if length(v_motivo) > 500 then
    raise exception 'O motivo passou de 500 letras.';
  end if;
  select * into i from public.inspecoes where id = p_id for update;
  if not found then
    if exists (select 1 from public.inspecoes_apagadas where id = p_id) then
      raise exception 'Esta inspeção já foi apagada.';
    end if;
    raise exception 'Inspeção não encontrada.';
  end if;

  select jsonb_build_object(
      'registros', (select count(*) from public.inspecao_itens where inspecao_id = p_id and resultado <> 'pendente'),
      'irregularidades', (select count(*) from public.inspecao_irregularidades where inspecao_id = p_id),
      'tratadas', (select count(*) from public.inspecao_irregularidades where inspecao_id = p_id and tratada_em is not null),
      'fotos', (select count(*) from public.inspecao_fotos where inspecao_id = p_id),
      'relatorios', (select count(*) from public.inspecao_relatorios where inspecao_id = p_id),
      'anexos', (select count(*) from public.inspecao_anexos where inspecao_id = p_id),
      'pecas', (select count(*) from public.irregularidade_pecas where inspecao_id = p_id),
      'comentarios', (select count(*) from public.irregularidade_comentarios where inspecao_id = p_id),
      'revisoes', (select count(*) from public.inspecao_revisoes where inspecao_id = p_id))
    into v_resumo;
  v_arqs := public.insp_arquivos_no_bucket(p_id);

  -- tudo da inspeção, na ordem das chaves; os gatilhos deixam passar só esta (insp.apagando, nesta transação)
  perform set_config('insp.apagando', p_id::text, true);
  delete from public.irregularidade_historico h using public.inspecao_irregularidades r
   where r.id = h.irregularidade_id and r.inspecao_id = p_id;
  delete from public.irregularidade_comentarios where inspecao_id = p_id;
  delete from public.irregularidade_pecas where inspecao_id = p_id;
  delete from public.inspecao_fotos where inspecao_id = p_id;
  delete from public.inspecao_irregularidades where inspecao_id = p_id;
  delete from public.inspecao_itens where inspecao_id = p_id;
  delete from public.inspecao_revisoes where inspecao_id = p_id;
  delete from public.inspecao_relatorios where inspecao_id = p_id;
  delete from public.inspecao_anexos where inspecao_id = p_id;
  delete from public.inspecoes where id = p_id;
  perform set_config('insp.apagando', '', true);

  -- a baixa que esta inspeção deu: desfeita se for o último lançamento do item (e o item não estava adiado antes
  -- dela: o "reaberta" desfaria o adiamento junto); senão fica, e a linha diz
  select x.alvo, x.seq into v_ev from public.eventos x where x.id = 'insp-' || p_id::text;
  if found then
    select x.id into v_ult from public.eventos x
     where x.alvo_tipo = 'preventiva' and x.alvo = v_ev.alvo order by x.seq desc limit 1;
    for e in select x.tipo from public.eventos x
              where x.alvo_tipo = 'preventiva' and x.alvo = v_ev.alvo and x.seq < v_ev.seq order by x.seq loop
      if e.tipo = 'prev_adiada' then v_adiada := true;
      elsif e.tipo = 'prev_reaberta' then v_adiada := false;
      end if;
    end loop;
    v_baixa := 'ficou';
    if v_ult = 'insp-' || p_id::text and not v_adiada then
      insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados, motivo, origem)
      values ('insp-apagada-' || p_id::text, v_quem, 'prev_reaberta', 'preventiva', v_ev.alvo,
              jsonb_build_object('inspecao_id', p_id::text, 'inspecao_numero', i.numero),
              left('Inspeção ' || coalesce(i.numero || ' ', '') || 'apagada: ' || v_motivo, 600), 'inspecao')
      on conflict (id) do nothing;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_baixa := 'desfeita'; end if;
    end if;
  end if;

  insert into public.inspecoes_apagadas (id, numero, frota, data, inspetor, registrada_por, situacao, origem,
      programacao_id, programacao_mes, motivo, apagada_por, resumo, baixa, arquivos, arquivos_removidos)
  values (i.id, i.numero, i.frota, i.data, i.inspetor, i.registrada_por, i.situacao, i.origem,
      i.programacao_id, coalesce(i.programacao_mes, ''), v_motivo, v_quem, v_resumo, v_baixa, v_arqs,
      cardinality(v_arqs) = 0);
  return jsonb_build_object('id', i.id, 'numero', i.numero, 'frota', i.frota, 'baixa', v_baixa,
                            'arquivos', to_jsonb(v_arqs));
end $$;

-- ── 9. as listas que o site lê ─────────────────────────────────────────────
-- As colunas de antes ficam como estavam (o site de antes continua lendo); as novas vão no fim. A foto retirada não
-- conta. Peça e irregularidade são contas separadas.

create or replace view public.inspecoes_resumo with (security_invoker = true) as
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
       re.caminho as relatorio_caminho, re.gerado_em as relatorio_em,
       i.modo, i.programacao_id, i.programacao_mes, i.programacao_dia,
       coalesce(it.registros, 0)::int   as registros,
       coalesce(it.livres, 0)::int      as registros_livres,
       coalesce(it.ck_total, 0)::int    as checklist_total,
       coalesce(it.ck_avaliados, 0)::int as checklist_avaliados,
       coalesce(ir.soltas, 0)::int      as irr_soltas,
       coalesce(an.n, 0)::int           as anexos,
       i.revisao,
       coalesce(ir.com_peca, 0)::int    as irr_com_peca,
       coalesce(pe.n, 0)::int           as pecas,
       coalesce(pe.sem_codigo, 0)::int  as pecas_sem_codigo,
       rv.em                            as revisao_em
  from public.inspecoes i
  left join lateral (
    select count(*) as total,
           count(*) filter (where resultado = 'ok') as ok,
           count(*) filter (where resultado = 'irregular') as irregular,
           count(*) filter (where resultado = 'na') as na,
           count(*) filter (where resultado = 'pendente') as pendente,
           count(*) filter (where resultado = 'pendente' and obrigatorio) as obrig_pend,
           count(*) filter (where resultado <> 'pendente') as registros,
           count(*) filter (where componente_id is null) as livres,
           count(*) filter (where componente_id is not null) as ck_total,
           count(*) filter (where componente_id is not null and resultado in ('ok', 'irregular')) as ck_avaliados
      from public.inspecao_itens x where x.inspecao_id = i.id) it on true
  left join lateral (
    select count(*) filter (where origem = 'checklist') as checklist,
           count(*) filter (where origem = 'adicional') as adicional,
           count(*) filter (where prioridade = 1) as p1,
           count(*) filter (where prioridade = 2) as p2,
           count(*) filter (where prioridade = 3) as p3,
           count(*) filter (where situacao = 'concluida') as concluidas,
           count(*) filter (where item_id is null and origem = 'adicional') as soltas,
           count(*) filter (where precisa_peca or exists (select 1 from public.irregularidade_pecas p where p.irregularidade_id = r.id)) as com_peca
      from public.inspecao_irregularidades r where r.inspecao_id = i.id) ir on true
  left join lateral (select count(*) as n from public.inspecao_fotos f where f.inspecao_id = i.id and f.removida_em is null) fo on true
  left join lateral (
    select r.versao, r.situacao, r.caminho, r.gerado_em from public.inspecao_relatorios r
     where r.inspecao_id = i.id order by r.versao desc limit 1) re on true
  left join lateral (select count(*) as n from public.inspecao_anexos a where a.inspecao_id = i.id) an on true
  left join lateral (
    select count(*) as n, count(*) filter (where btrim(p.codigo) = '') as sem_codigo
      from public.irregularidade_pecas p where p.inspecao_id = i.id) pe on true
  left join lateral (
    select v.em from public.inspecao_revisoes v where v.inspecao_id = i.id order by v.numero desc limit 1) rv on true;

-- a fila do acompanhamento: a irregularidade com a inspeção de onde veio, as fotos à vista, as peças, a conversa e a
-- pergunta que ainda espera resposta (de quem e quando)
drop view if exists public.irregularidades_pcm;
create view public.irregularidades_pcm with (security_invoker = true) as
select r.*, i.numero, i.frota, i.data, i.inspetor, i.local, i.situacao as inspecao_situacao,
       (select count(*)::int from public.inspecao_fotos f
         where f.removida_em is null and (f.irregularidade_id = r.id or (r.item_id is not null and f.item_id = r.item_id))) as fotos,
       i.modo, i.programacao_id, i.programacao_mes,
       i.registrada_por, i.revisao as inspecao_revisao,
       (select count(*)::int from public.irregularidade_pecas p where p.irregularidade_id = r.id) as pecas,
       (select count(*)::int from public.irregularidade_pecas p where p.irregularidade_id = r.id and btrim(p.codigo) = '') as pecas_sem_codigo,
       co.n as comentarios, co.ultimo_em as comentario_em,
       pg.autor as pergunta_de, pg.papel as pergunta_papel, pg.em as pergunta_em
  from public.inspecao_irregularidades r
  join public.inspecoes i on i.id = r.inspecao_id
  left join lateral (
    select count(*)::int as n, max(c.em) as ultimo_em
      from public.irregularidade_comentarios c where c.irregularidade_id = r.id) co on true
  left join lateral (
    select c.autor, c.papel, c.em from public.irregularidade_comentarios c
     where c.irregularidade_id = r.id and c.pede_resposta
       and not exists (select 1 from public.irregularidade_comentarios d
                        where d.irregularidade_id = r.id and d.em > c.em and d.autor <> c.autor)
     order by c.em desc limit 1) pg on true;

-- as peças com a irregularidade e a inspeção (a lista de peças do acompanhamento)
create or replace view public.pecas_das_irregularidades with (security_invoker = true) as
select p.id, p.inspecao_id, p.irregularidade_id, p.codigo, p.descricao, p.quantidade, p.unidade, p.observacao,
       p.criada_por, p.criada_em, p.alterada_por, p.alterada_em, p.revisao,
       r.grupo as sistema, r.componente, r.prioridade, r.situacao, r.descricao as irregularidade, r.precisa_peca,
       r.os_protheus, i.numero, i.frota, i.data, i.inspetor, i.situacao as inspecao_situacao
  from public.irregularidade_pecas p
  join public.inspecao_irregularidades r on r.id = p.irregularidade_id
  join public.inspecoes i on i.id = p.inspecao_id;

-- ── 10. a RLS ──────────────────────────────────────────────────────────────

alter table public.irregularidade_pecas enable row level security;
alter table public.inspecao_revisoes enable row level security;
alter table public.irregularidade_comentarios enable row level security;

-- a peça: lê quem vê as inspeções; no rascunho, quem preenche (depois de concluída, só pela revisão)
drop policy if exists irregularidade_pecas_le on public.irregularidade_pecas;
create policy irregularidade_pecas_le on public.irregularidade_pecas for select to authenticated using (public.ve_inspecoes());
drop policy if exists irregularidade_pecas_poe on public.irregularidade_pecas;
create policy irregularidade_pecas_poe on public.irregularidade_pecas for insert to authenticated
  with check (public.insp_meu_rascunho(inspecao_id));
drop policy if exists irregularidade_pecas_muda on public.irregularidade_pecas;
create policy irregularidade_pecas_muda on public.irregularidade_pecas for update to authenticated
  using (public.insp_meu_rascunho(inspecao_id)) with check (public.insp_meu_rascunho(inspecao_id));
drop policy if exists irregularidade_pecas_tira on public.irregularidade_pecas;
create policy irregularidade_pecas_tira on public.irregularidade_pecas for delete to authenticated
  using (public.insp_meu_rascunho(inspecao_id));

-- a foto do rascunho muda o destaque (o gatilho deixa só ele)
drop policy if exists inspecao_fotos_destaque on public.inspecao_fotos;
create policy inspecao_fotos_destaque on public.inspecao_fotos for update to authenticated
  using (public.insp_meu_rascunho(inspecao_id)) with check (public.insp_meu_rascunho(inspecao_id));

-- a revisão: lê quem vê; ninguém escreve pela tabela (só a função)
drop policy if exists inspecao_revisoes_le on public.inspecao_revisoes;
create policy inspecao_revisoes_le on public.inspecao_revisoes for select to authenticated using (public.ve_inspecoes());

-- a conversa: lê e escreve quem vê as inspeções, na concluída, em nome próprio; ninguém muda nem apaga
drop policy if exists irregularidade_comentarios_le on public.irregularidade_comentarios;
create policy irregularidade_comentarios_le on public.irregularidade_comentarios for select to authenticated
  using (public.ve_inspecoes());
drop policy if exists irregularidade_comentarios_escreve on public.irregularidade_comentarios;
create policy irregularidade_comentarios_escreve on public.irregularidade_comentarios for insert to authenticated
  with check (public.insp_concluida(inspecao_id) and autor = public.nome_atual());

-- o bucket: a foto nova da revisão, na pasta da inspeção concluída, por quem pode editar (só pôr: nada se troca no
-- lugar, e a foto não sai). As políticas do 09 e do 11 continuam como estão.
drop policy if exists inspecoes_arq_revisao on storage.objects;
create policy inspecoes_arq_revisao on storage.objects for insert to authenticated
  with check (bucket_id = 'inspecoes' and split_part(name, '/', 1) = 'fotos'
              and split_part(name, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
              and split_part(name, '/', 4) = ''
              and public.insp_pode_revisar(public.insp_uuid(split_part(name, '/', 2))));

-- ── 11. permissões ─────────────────────────────────────────────────────────

revoke all on public.irregularidade_pecas, public.inspecao_revisoes, public.irregularidade_comentarios,
  public.pecas_das_irregularidades from anon, authenticated;
grant select, insert, update, delete on public.irregularidade_pecas to authenticated;
grant select on public.inspecao_revisoes to authenticated;
grant select, insert on public.irregularidade_comentarios to authenticated;
grant select, insert, update, delete on public.inspecao_fotos to authenticated;
revoke all on public.irregularidades_pcm from anon, authenticated;
grant select on public.inspecoes_resumo, public.irregularidades_pcm, public.pecas_das_irregularidades to authenticated;

revoke execute on function public.salvar_revisao_inspecao(uuid, uuid, integer, jsonb, text), public.insp_pode_revisar(uuid),
  public.insp_recursos() from public, anon;
grant execute on function public.salvar_revisao_inspecao(uuid, uuid, integer, jsonb, text), public.insp_pode_revisar(uuid),
  public.insp_recursos() to authenticated;
-- por dentro: só as funções e os gatilhos chamam
revoke execute on function public.insp_revisando(uuid), public.insp_texto_peca(text, text, numeric, text),
  public.insp_rotulo_da_foto(uuid), public.insp_rotulo_irregularidade(uuid), public.insp_irregularidade_da_foto(uuid), public.insp_antes_peca(),
  public.insp_antes_comentario(), public.insp_antes_relatorio(), public.insp_historico(), public.insp_antes_item(),
  public.insp_antes_irregularidade(), public.insp_antes_foto(), public.insp_antes_inspecao(), public.insp_depois_inspecao()
  from public, anon, authenticated;

-- ── conferência ────────────────────────────────────────────────────────────
--   select public.insp_recursos();                                                  -- {"versao": 12, ...}
--   select count(*) from public.inspecoes where revisao <> 0;                       -- 0 na primeira vez
--   select count(*) from public.irregularidade_pecas;                               -- 0 na primeira vez
--   select tgname from pg_trigger where tgrelid = 'public.inspecao_fotos'::regclass and not tgisinternal;   -- insp_antes
--   select polname from pg_policy where polrelid = 'storage.objects'::regclass and polname like 'inspecoes_arq%';
