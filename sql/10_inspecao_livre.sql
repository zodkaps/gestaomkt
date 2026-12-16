-- Inspeções de frota, segunda etapa (15/12/2026, pedido do Mateus): a inspeção livre, o checklist como
-- referência e o vínculo com a programação do mês (a aba Preventivas).
--
-- Roda DEPOIS do 09_inspecoes.sql. Rodou o 09 de novo? Rode este depois dele (o 09 refaz as funções, os
-- gatilhos e as vistas do jeito antigo). Rodar este duas vezes não muda nada.
--
-- O que muda, e por quê:
--
--   1. A inspeção deixa de exigir o checklist inteiro. Concluir pedia todo item obrigatório respondido (os 42);
--      agora pede pelo menos um registro. O checklist vira referência: o item que não foi avaliado fica como
--      está ("não avaliado") e não trava nada. Não é só a tela que esconde: é o banco que deixou de exigir.
--   2. O registro livre. Cada linha de `inspecao_itens` passa a ser um registro da inspeção, com id próprio:
--      as do checklist (copiadas do cadastro, como antes) e as livres (sistema e componente escritos pelo
--      inspetor, sem cadastro). Livre ou do checklist, cada registro tem a condição (OK, irregularidade ou não
--      se aplica), a observação, as fotos e, quando irregular, a irregularidade dele (descrição e prioridade),
--      que vai para a mesma fila do PCM. A inspeção tem o modo: 'checklist' (carrega o cadastro como
--      referência) ou 'livre' (começa vazia).
--   3. O vínculo com a programação. A inspeção do mês mora no plano de preventivas, na fita (`eventos`, o item
--      `preventiva` com `inspecao: true`). A inspeção guarda o id desse item (`programacao_id`) — nunca "a
--      frota e o mês" — e o banco confere que é uma inspeção do plano, da mesma frota, não cancelada nem
--      excluída. Uma programação tem no máximo uma inspeção (em andamento ou concluída); a descartada libera.
--      Na conclusão, o banco lança UM "realizada" na fita para aquele item (origem 'inspecao', com o número
--      da inspeção), se ele ainda não tiver baixa: a aba Preventivas e as contas dela se atualizam pelas
--      regras de sempre. Nenhuma preventiva é criada e nenhum outro item é tocado. Reprogramar a parada não
--      mexe no vínculo (o id do item é o mesmo).
--   4. O inspetor lê o plano das inspeções por `programacao_inspecoes()`: só os lançamentos dos itens de
--      inspeção, nunca a fita inteira (ele continua sem ler `eventos`).
--
-- O que NÃO muda: as inspeções já feitas (os itens, as respostas, as irregularidades, as fotos, os relatórios
-- e o tratamento continuam como estão — só ganham colunas novas, vazias); as permissões (o inspetor continua
-- preenchendo só as próprias, o PCM trata, a marca `inspecoes_admin` cuida do checklist e de nada mais); o
-- bucket. O site de antes continua funcionando com o banco novo (as colunas e as regras antigas continuam).
--
-- O cadastro do checklist (a aba Checklist) é da marca `inspecoes_admin` (09): criar, renomear, ordenar,
-- desativar e reativar grupos e componentes; nada se apaga, e a inspeção começada guarda a própria cópia.
-- A marca não dá mais nada: nem tratamento, nem fita, nem equipe, nem painel de OS.
--
-- Cadastrar um inspetor que também cuida do checklist (o David), pelo SQL Editor, com o e-mail de verdade
-- dele (nunca neste arquivo: o repositório é público). Confira antes que o e-mail não é de outra pessoa:
--
--   select nome, papel from public.pessoas where lower(email) = lower('<e-mail>');     -- nada: pode seguir
--   insert into public.pessoas (email, nome, papel, inspecoes_admin) values ('<e-mail>', 'David', 'inspetor', true);
--
-- Depois, ele mesmo cria a senha no site, em "Primeiro acesso da equipe", com esse e-mail (o site não guarda
-- nem vê a senha). Se ele já tiver conta, é só o insert: a conta passa a ter o papel no próximo acesso.

-- ── 1. a inspeção: o modo e a programação ──────────────────────────────────

alter table public.inspecoes add column if not exists modo text not null default 'checklist';
alter table public.inspecoes add column if not exists programacao_id text;
alter table public.inspecoes add column if not exists programacao_mes text not null default '';
alter table public.inspecoes add column if not exists programacao_dia date;

alter table public.inspecoes drop constraint if exists inspecoes_modo_check;
alter table public.inspecoes add constraint inspecoes_modo_check check (modo in ('checklist', 'livre'));
alter table public.inspecoes drop constraint if exists inspecoes_programacao_check;
alter table public.inspecoes add constraint inspecoes_programacao_check
  check ((programacao_id is null or length(programacao_id) between 1 and 80) and length(programacao_mes) <= 20);
-- o modelo era obrigatório no site; na livre, não há modelo
alter table public.inspecoes drop constraint if exists inspecoes_check;
alter table public.inspecoes drop constraint if exists inspecoes_modelo_check;
alter table public.inspecoes add constraint inspecoes_modelo_check
  check (origem = 'importada' or modo = 'livre' or modelo_id is not null);

-- uma programação, uma inspeção (a descartada não conta)
create unique index if not exists inspecoes_programacao_idx
  on public.inspecoes (programacao_id) where programacao_id is not null and situacao <> 'descartada';

comment on column public.inspecoes.modo is
  'checklist: carrega o cadastro como referência (o que não foi avaliado não trava a conclusão); livre: começa vazia.';
comment on column public.inspecoes.programacao_id is
  'O item do plano de inspeções do mês (eventos.alvo, alvo_tipo preventiva com inspecao true). Vazio: não programada.';
comment on column public.inspecoes.programacao_dia is
  'A data prevista na programação (o dia da parada; sem ele, o prazo) como estava na conclusão — separada da data efetiva.';

-- ── 2. os registros: cada linha com id próprio, do checklist ou livre ───────

alter table public.inspecao_itens add column if not exists id uuid not null default gen_random_uuid();
alter table public.inspecao_itens add column if not exists criado_em timestamptz not null default now();

-- as chaves estrangeiras que apontam para a chave antiga (inspeção + componente) saem antes de trocá-la
alter table public.inspecao_irregularidades drop constraint if exists inspecao_irregularidades_inspecao_id_componente_id_fkey;
alter table public.inspecao_fotos drop constraint if exists inspecao_fotos_inspecao_id_componente_id_fkey;
do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.inspecao_itens'::regclass
               and conname = 'inspecao_itens_pkey' and array_length(conkey, 1) = 2) then
    alter table public.inspecao_itens drop constraint inspecao_itens_pkey;
    alter table public.inspecao_itens add constraint inspecao_itens_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inspecao_itens_componente_key') then
    alter table public.inspecao_itens add constraint inspecao_itens_componente_key unique (inspecao_id, componente_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inspecao_itens_id_inspecao_key') then
    alter table public.inspecao_itens add constraint inspecao_itens_id_inspecao_key unique (id, inspecao_id);
  end if;
end $$;
alter table public.inspecao_itens alter column componente_id drop not null;
alter table public.inspecao_itens drop constraint if exists inspecao_itens_nomes_check;
alter table public.inspecao_itens add constraint inspecao_itens_nomes_check
  check (length(grupo) <= 80 and length(btrim(componente)) between 1 and 120);
-- o registro livre nasce com a condição (o "não avaliado" é só do checklist)
alter table public.inspecao_itens drop constraint if exists inspecao_itens_livre_check;
alter table public.inspecao_itens add constraint inspecao_itens_livre_check
  check (componente_id is not null or resultado <> 'pendente');
create index if not exists inspecao_itens_criado_idx on public.inspecao_itens (inspecao_id, criado_em);

-- as do checklist continuam presas ao item pela inspeção + componente (agora numa chave única)
alter table public.inspecao_irregularidades add constraint inspecao_irregularidades_inspecao_id_componente_id_fkey
  foreign key (inspecao_id, componente_id) references public.inspecao_itens (inspecao_id, componente_id);
alter table public.inspecao_fotos add constraint inspecao_fotos_inspecao_id_componente_id_fkey
  foreign key (inspecao_id, componente_id) references public.inspecao_itens (inspecao_id, componente_id);

-- a irregularidade do registro: uma por registro (o registro apagado no rascunho leva a dele)
alter table public.inspecao_irregularidades add column if not exists item_id uuid;
alter table public.inspecao_irregularidades drop constraint if exists inspecao_irregularidades_item_fkey;
alter table public.inspecao_irregularidades add constraint inspecao_irregularidades_item_fkey
  foreign key (item_id, inspecao_id) references public.inspecao_itens (id, inspecao_id) on delete cascade;
create unique index if not exists inspecao_irregularidades_item_idx
  on public.inspecao_irregularidades (item_id) where item_id is not null;

-- a foto do registro (as antigas continuam na irregularidade ou no componente)
alter table public.inspecao_fotos add column if not exists item_id uuid;
alter table public.inspecao_fotos drop constraint if exists inspecao_fotos_item_fkey;
alter table public.inspecao_fotos add constraint inspecao_fotos_item_fkey
  foreign key (item_id, inspecao_id) references public.inspecao_itens (id, inspecao_id) on delete cascade;
alter table public.inspecao_fotos drop constraint if exists inspecao_fotos_check;
alter table public.inspecao_fotos drop constraint if exists inspecao_fotos_dono_check;
alter table public.inspecao_fotos add constraint inspecao_fotos_dono_check
  check (num_nonnulls(irregularidade_id, componente_id, item_id) = 1);
create index if not exists inspecao_fotos_item_idx on public.inspecao_fotos (item_id) where item_id is not null;

-- ── 3. a programação, lida da fita ─────────────────────────────────────────
-- O estado de um item do plano, tocando os lançamentos dele na ordem (o mesmo que o `dobrar` do
-- js/eventos.js faz com eles, só nos campos de que o vínculo precisa). Só para os gatilhos. `prevista` é a data
-- prevista como a tela a mostra (js/inspecoes/programacao.js, dataPrevista): o dia da parada; sem ele, o prazo
-- (o prazo do service ou, sem ele, o vence). O drop: o retorno ganhou a coluna (rodar o 10 de novo não falha).
drop function if exists public.insp_programacao_item(text);
create or replace function public.insp_programacao_item(p_alvo text)
returns table (frota text, mes text, dia_parada text, inspecao boolean, cancelada boolean, excluida boolean, realizada boolean,
               prevista text)
language plpgsql stable security definer set search_path = public as $$
declare
  e record;
  d jsonb;
  v_existe boolean := false;
  v_frota text := ''; v_mes text := ''; v_dia text := ''; v_vence text := ''; v_prazo text := '';
  v_insp boolean := false; v_canc boolean := false; v_excl boolean := false; v_real boolean := false;
begin
  for e in select x.tipo, x.dados from public.eventos x
            where x.alvo_tipo = 'preventiva' and x.alvo = p_alvo order by x.seq loop
    d := coalesce(e.dados, '{}'::jsonb);
    if e.tipo in ('criada', 'importada') then
      v_existe := true;
      if d ? 'frota' then v_frota := coalesce(d->>'frota', ''); end if;
      if d ? 'mes' then v_mes := coalesce(d->>'mes', ''); end if;
      if d ? 'inspecao' then v_insp := coalesce(d->>'inspecao' = 'true', false); end if;
      if d ? 'dia_parada' then v_dia := coalesce(d->>'dia_parada', ''); end if;
      if d ? 'vence' then v_vence := coalesce(d->>'vence', ''); end if;
      if d ? 'prazo_service' then v_prazo := coalesce(d->>'prazo_service', ''); end if;
      if d ? 'cancelada' then v_canc := coalesce(d->>'cancelada' = 'true', false); end if;
      if coalesce(d->>'realizada_em', '') <> '' or coalesce(d->>'realizada_sem_data' = 'true', false) then
        v_real := true;
      end if;
    elsif e.tipo = 'editada' then
      d := coalesce(d->'para', '{}'::jsonb);
      if d ? 'frota' then v_frota := coalesce(d->>'frota', ''); end if;
      if d ? 'mes' then v_mes := coalesce(d->>'mes', ''); end if;
      if d ? 'inspecao' then v_insp := coalesce(d->>'inspecao' = 'true', false); end if;
      if d ? 'vence' then v_vence := coalesce(d->>'vence', ''); end if;
      if d ? 'prazo_service' then v_prazo := coalesce(d->>'prazo_service', ''); end if;
    elsif e.tipo = 'prev_parada' then v_dia := coalesce(d->>'dia', '');
    elsif e.tipo = 'prev_realizada' then v_real := true;
    elsif e.tipo = 'prev_cancelada' then v_canc := true;
    elsif e.tipo = 'prev_reaberta' then v_real := false; v_canc := false;
    elsif e.tipo = 'excluida' then v_excl := true;
    elsif e.tipo = 'reincluida' then v_excl := false;
    end if;
  end loop;
  if v_existe then
    return query select v_frota, v_mes, v_dia, v_insp, v_canc, v_excl, v_real,
      coalesce(nullif(v_dia, ''), nullif(v_prazo, ''), v_vence);
  end if;
end $$;

-- O plano das inspeções para quem vê as inspeções (o inspetor não lê a fita): os lançamentos dos itens que
-- são inspeção, e só eles. O site monta o estado com o mesmo código da aba Preventivas (eventos.reconstruir).
create or replace function public.programacao_inspecoes()
returns setof public.eventos
language sql stable security definer set search_path = public as $$
  select e.* from public.eventos e
   where (public.ve_inspecoes() or public.papel_atual() in ('pcm', 'operacao'))
     and e.alvo_tipo = 'preventiva'
     and e.alvo in (select c.alvo from public.eventos c
                     where c.alvo_tipo = 'preventiva'
                       and ((c.tipo in ('criada', 'importada') and c.dados->>'inspecao' = 'true')
                         or (c.tipo = 'editada' and c.dados->'para'->>'inspecao' = 'true')))
   order by e.seq
$$;

-- ── 4. os gatilhos ─────────────────────────────────────────────────────────

-- a inspeção: o que o banco põe, o que ninguém troca, o vínculo e a conclusão
create or replace function public.insp_antes_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_reg int; v_na int; v_irr_sem int; v_incompl int; v_orfas int; v_soltas int;
  p record;
  faltas text[] := '{}';
  chave text := upper(regexp_replace(coalesce(new.frota, ''), '[^0-9A-Za-z]', '', 'g'));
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
    if old.situacao <> 'rascunho' then
      raise exception 'Esta inspeção já foi %: não muda mais.', case old.situacao when 'concluida' then 'concluída' else 'descartada' end;
    end if;
    new.id := old.id;
    new.registrada_por := old.registrada_por;
    if new.origem = 'site' then new.inspetor := old.inspetor; end if;
    new.numero := old.numero;
    new.origem := old.origem;
    new.modelo_id := old.modelo_id;
    new.modo := old.modo;
    new.iniciada_em := old.iniciada_em;
    new.concluida_em := null;
    new.atualizado_em := now();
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
    -- pelo menos um registro; o "não se aplica" com o porquê; o irregular com a irregularidade dele; a
    -- irregularidade com descrição e prioridade; nenhuma solta. O checklist não precisa estar completo.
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
    if v_reg + v_soltas = 0 then faltas := faltas || 'a inspeção ainda não tem nenhum registro'::text; end if;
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

-- a cópia do checklist (só no modo checklist); na conclusão, a fila do PCM e a baixa da programação
create or replace function public.insp_depois_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p record;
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
    insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para)
    select r.id, new.inspetor, 'entrada', '', 'aguardando_analise'
      from public.inspecao_irregularidades r where r.inspecao_id = new.id;
    -- a inspeção programada foi feita: a baixa do item do plano, uma vez, se ninguém já deu
    if new.programacao_id is not null then
      select * into p from public.insp_programacao_item(new.programacao_id);
      if found and p.inspecao and not p.realizada and not p.cancelada and not p.excluida then
        insert into public.eventos (id, autor, tipo, alvo_tipo, alvo, dados, motivo, origem)
        values ('insp-' || new.id::text, new.inspetor, 'prev_realizada', 'preventiva', new.programacao_id,
                jsonb_build_object('em', to_char(timezone('America/Fortaleza', new.concluida_em), 'YYYY-MM-DD'), 'os', '',
                                   'inspecao_id', new.id::text, 'inspecao_numero', new.numero),
                '', 'inspecao')
        on conflict (id) do nothing;
      end if;
    end if;
  end if;
  return null;
end $$;

-- o registro: só no rascunho; o do checklist só muda a resposta, o livre muda tudo e pode sair
create or replace function public.insp_antes_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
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

-- o registro livre renomeado: a irregularidade dele acompanha
create or replace function public.insp_depois_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.componente_id is null and (new.grupo is distinct from old.grupo or new.componente is distinct from old.componente) then
    update public.inspecao_irregularidades set grupo = new.grupo, componente = new.componente where item_id = new.id;
  end if;
  return null;
end $$;

-- a irregularidade: a parte do inspetor só no rascunho; o tratamento só depois. A do registro leva o sistema e
-- o componente dele (e a origem: do checklist ou fora dele).
create or replace function public.insp_antes_irregularidade() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sit text;
  x record;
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
    elsif new.origem = 'checklist' then
      select i.grupo, i.componente into new.grupo, new.componente
        from public.inspecao_itens i where i.inspecao_id = new.inspecao_id and i.componente_id = new.componente_id;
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
  new.item_id := old.item_id;
  new.criada_em := old.criada_em;
  if old.item_id is not null and v_sit = 'rascunho' then
    select i.grupo, i.componente into new.grupo, new.componente from public.inspecao_itens i where i.id = old.item_id;
  elsif old.item_id is not null or new.origem = 'checklist' then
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

drop trigger if exists insp_antes on public.inspecao_itens;
create trigger insp_antes before insert or update or delete on public.inspecao_itens
  for each row execute function public.insp_antes_item();
drop trigger if exists insp_depois on public.inspecao_itens;
create trigger insp_depois after update on public.inspecao_itens
  for each row execute function public.insp_depois_item();

-- ── 5. as listas que o site lê ─────────────────────────────────────────────
-- As colunas de antes ficam como estavam (o site de antes continua lendo); as novas vão no fim.
-- Componentes avaliados (do checklist) e registros são contas separadas, e nenhuma delas é irregularidade.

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
       coalesce(ir.soltas, 0)::int      as irr_soltas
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
           count(*) filter (where item_id is null and origem = 'adicional') as soltas
      from public.inspecao_irregularidades r where r.inspecao_id = i.id) ir on true
  left join lateral (select count(*) as n from public.inspecao_fotos f where f.inspecao_id = i.id) fo on true
  left join lateral (
    select r.versao, r.situacao, r.caminho, r.gerado_em from public.inspecao_relatorios r
     where r.inspecao_id = i.id order by r.versao desc limit 1) re on true;

-- a fila do PCM: as fotos do registro contam junto (a irregularidade nova guarda as fotos no registro dela)
drop view if exists public.irregularidades_pcm;
create view public.irregularidades_pcm with (security_invoker = true) as
select r.*, i.numero, i.frota, i.data, i.inspetor, i.local, i.situacao as inspecao_situacao,
       (select count(*)::int from public.inspecao_fotos f
         where f.irregularidade_id = r.id or (r.item_id is not null and f.item_id = r.item_id)) as fotos,
       i.modo, i.programacao_id, i.programacao_mes
  from public.inspecao_irregularidades r
  join public.inspecoes i on i.id = r.inspecao_id;

-- ── 6. a RLS do registro livre ─────────────────────────────────────────────
-- O inspetor cria e apaga só o registro livre, só no próprio rascunho (os do checklist nascem pelo banco).
drop policy if exists inspecao_itens_cria on public.inspecao_itens;
create policy inspecao_itens_cria on public.inspecao_itens for insert to authenticated
  with check (public.insp_meu_rascunho(inspecao_id) and componente_id is null);
drop policy if exists inspecao_itens_apaga on public.inspecao_itens;
create policy inspecao_itens_apaga on public.inspecao_itens for delete to authenticated
  using (public.insp_meu_rascunho(inspecao_id) and componente_id is null);

-- ── 7. permissões ──────────────────────────────────────────────────────────
grant select, insert, update, delete on public.inspecao_itens to authenticated;
revoke all on public.irregularidades_pcm from anon, authenticated;
grant select on public.inspecoes_resumo, public.irregularidades_pcm to authenticated;

revoke execute on function public.insp_programacao_item(text), public.insp_depois_item() from public, anon, authenticated;
revoke execute on function public.programacao_inspecoes() from public, anon;
grant execute on function public.programacao_inspecoes() to authenticated;

-- ── conferência ────────────────────────────────────────────────────────────
--   select modo, count(*) from public.inspecoes group by 1;                       -- as antigas: checklist
--   select count(*) from public.inspecao_itens where id is null;                  -- 0
--   select conname from pg_constraint where conrelid = 'public.inspecao_itens'::regclass;
--   select tgname from pg_trigger where tgrelid = 'public.inspecao_itens'::regclass and not tgisinternal;
--   select count(*) from public.programacao_inspecoes();                          -- como o PCM: os lançamentos do plano
