-- Inspeções de frota, terceira etapa (16/12/2026, pedido do Mateus): apagar uma inspeção e registrar a inspeção do
-- mês que foi feita fora do sistema (com os arquivos dela, se houver).
--
-- Roda DEPOIS do 10_inspecao_livre.sql. Rodou o 09 ou o 10 de novo? Rode este depois deles (eles refazem os gatilhos
-- do jeito de antes, e apagar deixa de passar). Rodar este duas vezes não muda nada.
--
-- O que muda, e por quê:
--
--   1. Apagar (só o PCM; escolha do Mateus: "de vez"). A inspeção sai do banco com tudo dela — os registros, as
--      irregularidades e o tratamento, o histórico do tratamento, as fotos, as versões do relatório e os arquivos
--      anexados. Fica só uma linha em `inspecoes_apagadas`: o que era (número, frota, data, inspetor), quem apagou,
--      quando, o porquê (obrigatório) e as contas do que saiu. Não tem volta: o mesmo id não entra de novo.
--      É a função `apagar_inspecao(id, motivo)`, a única porta: nenhuma política de DELETE nova nas tabelas.
--      A baixa que a inspeção deu na programação do mês (o `prev_realizada` de origem 'inspecao') é desfeita com um
--      `prev_reaberta` na fita (a fita não se apaga) — só quando ela é o último lançamento daquele item; se alguém
--      lançou depois dela (fechou a OS, por exemplo), ela fica como está e a função diz isso ('ficou'). A baixa dada à
--      mão pelo PCM nunca é tocada.
--      Os arquivos do bucket o banco não apaga (o Storage só apaga pela API dele): a função devolve a lista e o site
--      do PCM apaga em seguida; o que não sair na hora sai na próxima vez que o PCM abrir as Inspeções
--      (`insp_conferir_arquivos` confere e marca). Para isso, o PCM pode apagar do bucket os arquivos de inspeção
--      apagada (e só deles).
--   2. A inspeção feita fora do sistema (o David já tinha feito algumas antes de o sistema existir). É uma inspeção
--      com origem 'importada' (o nome que o 09 já previa para o relatório de fora), sem registros, que nasce
--      concluída pela função `registrar_inspecao_de_fora`: a data em que foi feita (não depois de hoje), quem fez, a
--      observação e, se for de uma programação do mês, o item do plano. A conclusão dá o número e a baixa da
--      programação, como a do site — com a data em que foi feita (não a do registro), assinada por quem registrou.
--      Registram o PCM e o inspetor (escolha do Mateus: "PCM e David"); o inspetor registra só a dele.
--   3. Os arquivos de fora (`inspecao_anexos`): o PDF ou as fotos da inspeção feita fora, no mesmo bucket privado
--      (`anexos/<inspeção>/<arquivo>.pdf|.jpg`; só PDF e JPEG, como o bucket já aceita). Só na inspeção feita fora;
--      põem e tiram o PCM e quem registrou, a qualquer hora (o arquivo pode chegar depois).
--
-- O que NÃO muda: as inspeções que já existem (nenhuma coluna nova nelas, nenhum dado mexido); o resto das
-- permissões (o inspetor continua sem ler a fita e sem apagar nada; a consulta e a operação continuam sem ver as
-- inspeções); o bucket (o mesmo, com os mesmos tipos e o mesmo tamanho). A inspeção do site continua igual: concluir
-- pede pelo menos um registro, e a concluída não muda.

-- ── 1. o que fica de uma inspeção apagada ──────────────────────────────────

create table if not exists public.inspecoes_apagadas (
  id                 uuid primary key,          -- o id da inspeção que saiu (não entra de novo)
  numero             text,
  frota              text not null,
  data               date,
  inspetor           text not null default '',
  registrada_por     text not null default '',
  situacao           text not null default '',
  origem             text not null default '',
  programacao_id     text,
  programacao_mes    text not null default '',
  motivo             text not null check (length(btrim(motivo)) between 3 and 500),
  apagada_por        text not null,
  apagada_em         timestamptz not null default now(),
  -- as contas do que saiu (registros, irregularidades, tratadas, fotos, relatórios, anexos)
  resumo             jsonb not null default '{}'::jsonb,
  -- a baixa da programação: 'sem' (não tinha a da inspeção), 'desfeita', 'ficou' (alguém lançou depois dela)
  baixa              text not null default 'sem' check (baixa in ('sem', 'desfeita', 'ficou')),
  -- os arquivos do bucket na hora de apagar; o site do PCM apaga e o banco confere
  arquivos           text[] not null default '{}',
  arquivos_removidos boolean not null default false
);
create index if not exists inspecoes_apagadas_em_idx on public.inspecoes_apagadas (apagada_em desc);
comment on table public.inspecoes_apagadas is
  'O que fica de uma inspeção apagada pelo PCM (sql/11): quem, quando, por quê e o que saiu. Escrita só por apagar_inspecao.';

-- ── 2. os arquivos da inspeção feita fora ──────────────────────────────────

create table if not exists public.inspecao_anexos (
  id          uuid primary key,
  inspecao_id uuid not null references public.inspecoes (id),
  tipo        text not null check (tipo in ('application/pdf', 'image/jpeg')),
  nome        text not null check (length(btrim(nome)) between 1 and 200),
  bytes       integer not null check (bytes between 1 and 15728640),
  -- montado pelo banco: o arquivo fica sempre na pasta da inspeção
  caminho     text generated always as ('anexos/' || inspecao_id::text || '/' || id::text ||
                case when tipo = 'application/pdf' then '.pdf' else '.jpg' end) stored,
  autor       text not null,
  criado_em   timestamptz not null default now()
);
create index if not exists inspecao_anexos_insp_idx on public.inspecao_anexos (inspecao_id);

-- ── 3. as perguntas ────────────────────────────────────────────────────────

-- O PCM, ou o próprio banco (o SQL Editor, sem ninguém entrado pelo site). Pelo site, o PostgREST sempre manda
-- quem entrou (`request.jwt.claims`): quem não é do PCM não passa, nem quem tem conta e não está em `pessoas`.
create or replace function public.insp_pcm_ou_banco() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.papel_atual() = 'pcm', false)
      or (public.nome_atual() is null
          and coalesce(current_setting('request.jwt.claims', true), '') in ('', '{}')
          and session_user <> 'authenticator')
$$;

-- quem põe e tira arquivo de uma inspeção feita fora: o PCM e quem a registrou
create or replace function public.insp_anexo_meu(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ve_inspecoes() and exists (
    select 1 from public.inspecoes i
     where i.id = p_id and i.origem = 'importada' and i.situacao <> 'descartada'
       and (public.papel_atual() = 'pcm' or i.registrada_por = public.nome_atual()))
$$;

-- o arquivo é de uma inspeção apagada? (o PCM tira do bucket)
create or replace function public.insp_arquivo_de_apagada(p_nome text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.papel_atual() = 'pcm', false)
     and split_part(p_nome, '/', 1) in ('fotos', 'relatorios', 'anexos')
     and exists (select 1 from public.inspecoes_apagadas a where a.id = public.insp_uuid(split_part(p_nome, '/', 2)))
$$;

-- o que este banco tem (o site esconde o que depende de uma migração que ainda não rodou; o 12 troca por a dele)
create or replace function public.insp_recursos() returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('versao', 11, 'apagar', true, 'de_fora', true)
$$;

-- os arquivos que uma inspeção tem no bucket (as fotos, os relatórios e os anexos)
create or replace function public.insp_arquivos_no_bucket(p_id uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(o.name::text order by o.name), '{}')
    from storage.objects o
   where o.bucket_id = 'inspecoes' and split_part(o.name, '/', 1) in ('fotos', 'relatorios', 'anexos')
     and public.insp_uuid(split_part(o.name, '/', 2)) = p_id
$$;

-- ── 4. os gatilhos: apagar passa, e só dentro de apagar_inspecao ───────────
-- As três funções abaixo são as do 10 (o registro e a irregularidade) e do 09 (a foto), com uma linha a mais no
-- começo: o DELETE da inspeção que apagar_inspecao está apagando (`insp.apagando`, marcado só dentro dela, só naquela
-- transação) passa. Fora dela, tudo como antes.

create or replace function public.insp_antes_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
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

create or replace function public.insp_antes_irregularidade() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sit text;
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

create or replace function public.insp_antes_foto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and current_setting('insp.apagando', true) = old.inspecao_id::text then
    return old;
  end if;
  if (select situacao from public.inspecoes
       where id = case when tg_op = 'DELETE' then old.inspecao_id else new.inspecao_id end) <> 'rascunho' then
    raise exception 'A inspeção já foi concluída: as fotos dela ficam como estão.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.autor := coalesce(public.nome_atual(), new.autor);
  new.criada_em := now();
  return new;
end $$;

-- o arquivo de fora: só na inspeção feita fora (rascunho ou concluída), no máximo 20, assinado por quem pôs
create or replace function public.insp_antes_anexo() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  i record;
begin
  if tg_op = 'DELETE' then return old; end if;
  select origem, situacao into i from public.inspecoes where id = new.inspecao_id;
  if not found or i.origem <> 'importada' then
    raise exception 'Arquivo de fora só vai na inspeção feita fora do sistema.';
  end if;
  if i.situacao = 'descartada' then
    raise exception 'Esta inspeção foi descartada.';
  end if;
  if (select count(*) from public.inspecao_anexos where inspecao_id = new.inspecao_id) >= 20 then
    raise exception 'Uma inspeção leva no máximo 20 arquivos.';
  end if;
  new.autor := coalesce(public.nome_atual(), new.autor);
  new.nome := btrim(new.nome);
  new.criado_em := now();
  return new;
end $$;

drop trigger if exists insp_antes on public.inspecao_anexos;
create trigger insp_antes before insert or delete on public.inspecao_anexos
  for each row execute function public.insp_antes_anexo();

-- a inspeção: a do 10, com a feita fora (o inspetor também registra; a data não passa de hoje; concluir não pede
-- registro) e sem volta para a apagada
create or replace function public.insp_antes_inspecao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_reg int; v_na int; v_irr_sem int; v_incompl int; v_orfas int; v_soltas int;
  p record;
  faltas text[] := '{}';
  chave text := upper(regexp_replace(coalesce(new.frota, ''), '[^0-9A-Za-z]', '', 'g'));
  hoje date := timezone('America/Fortaleza', now())::date;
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
    -- pelo menos um registro (a feita fora do sistema não tem: o registro dela é o arquivo e a observação); o "não
    -- se aplica" com o porquê; o irregular com a irregularidade dele; a irregularidade com descrição e prioridade;
    -- nenhuma solta. O checklist não precisa estar completo.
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
    if new.origem = 'site' and v_reg + v_soltas = 0 then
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

-- a do 10, com a baixa da feita fora: no dia em que foi feita, assinada por quem registrou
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
    insert into public.irregularidade_historico (irregularidade_id, autor, campo, de, para)
    select r.id, new.inspetor, 'entrada', '', 'aguardando_analise'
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

-- ── 5. apagar ──────────────────────────────────────────────────────────────

-- `p_quem`: só fora do site (o SQL Editor), para a linha dizer quem pediu; pelo site vale o nome de quem entrou.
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
      'anexos', (select count(*) from public.inspecao_anexos where inspecao_id = p_id))
    into v_resumo;
  v_arqs := public.insp_arquivos_no_bucket(p_id);

  -- tudo da inspeção, na ordem das chaves; os gatilhos deixam passar só esta (insp.apagando, nesta transação)
  perform set_config('insp.apagando', p_id::text, true);
  delete from public.irregularidade_historico h using public.inspecao_irregularidades r
   where r.id = h.irregularidade_id and r.inspecao_id = p_id;
  delete from public.inspecao_fotos where inspecao_id = p_id;
  delete from public.inspecao_irregularidades where inspecao_id = p_id;
  delete from public.inspecao_itens where inspecao_id = p_id;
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

-- depois de o site apagar os arquivos do bucket: o que ficou (e, sem nada, a linha marca)
create or replace function public.insp_conferir_arquivos(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ficaram text[];
begin
  if not public.insp_pcm_ou_banco() then
    raise exception 'Só o PCM confere os arquivos das inspeções apagadas.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.inspecoes_apagadas where id = p_id) then
    raise exception 'Essa inspeção não está entre as apagadas.';
  end if;
  v_ficaram := public.insp_arquivos_no_bucket(p_id);
  update public.inspecoes_apagadas set arquivos_removidos = (cardinality(v_ficaram) = 0)
   where id = p_id and arquivos_removidos is distinct from (cardinality(v_ficaram) = 0);
  return jsonb_build_object('ficaram', to_jsonb(v_ficaram));
end $$;

-- ── 6. a inspeção feita fora do sistema ────────────────────────────────────
-- Nasce e conclui de uma vez (uma transação): o número, a baixa da programação. Pela RLS de sempre (security
-- invoker): abre em nome de quem entrou, conclui o próprio rascunho. `p_id` nasce no aparelho: pedir de novo (a
-- resposta da primeira vez se perdeu) devolve a mesma inspeção.
create or replace function public.registrar_inspecao_de_fora(
  p_id uuid, p_frota text, p_data date, p_inspetor text default '', p_obs text default '',
  p_programacao_id text default null, p_tipo_veiculo text default '', p_frota_na_lista boolean default true)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  r public.inspecoes%rowtype;
  v_outra record;
  v_prog text := nullif(btrim(coalesce(p_programacao_id, '')), '');
begin
  if not public.ve_inspecoes() then
    raise exception 'Registrar inspeção é do PCM e dos inspetores.' using errcode = '42501';
  end if;
  select * into r from public.inspecoes where id = p_id;
  if found then
    if r.origem <> 'importada' or r.registrada_por is distinct from public.nome_atual() then
      raise exception 'Essa inspeção é de outra pessoa.';
    end if;
    if r.situacao = 'rascunho' then
      update public.inspecoes set situacao = 'concluida' where id = p_id returning * into r;
    end if;
    return to_jsonb(r);
  end if;
  if btrim(coalesce(p_frota, '')) = '' then
    raise exception 'Falta a frota.';
  end if;
  if p_data is null then
    raise exception 'Falta a data em que a inspeção foi feita.';
  end if;
  if length(coalesce(p_obs, '')) > 4000 then
    raise exception 'A observação passou de 4000 letras.';
  end if;
  if v_prog is not null then
    select numero, situacao, inspetor into v_outra from public.inspecoes
     where programacao_id = v_prog and situacao <> 'descartada' limit 1;
    if found then
      raise exception 'Essa programação já tem uma inspeção (%, de %).',
        coalesce(v_outra.numero, 'rascunho em andamento'), v_outra.inspetor;
    end if;
  end if;
  insert into public.inspecoes (id, frota, frota_na_lista, tipo_veiculo, inspetor, registrada_por, data, obs_gerais,
                                origem, modo, programacao_id)
  values (p_id, btrim(p_frota), coalesce(p_frota_na_lista, true), left(coalesce(p_tipo_veiculo, ''), 60),
          coalesce(nullif(btrim(coalesce(p_inspetor, '')), ''), public.nome_atual()), public.nome_atual(), p_data,
          btrim(coalesce(p_obs, '')), 'importada', 'livre', v_prog);
  update public.inspecoes set situacao = 'concluida' where id = p_id returning * into r;
  return to_jsonb(r);
end $$;

-- ── 7. a lista que o site lê: a do 10, com os arquivos de fora no fim ──────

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
       coalesce(an.n, 0)::int           as anexos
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
     where r.inspecao_id = i.id order by r.versao desc limit 1) re on true
  left join lateral (select count(*) as n from public.inspecao_anexos a where a.inspecao_id = i.id) an on true;

-- ── 8. a RLS ───────────────────────────────────────────────────────────────

alter table public.inspecoes_apagadas enable row level security;
alter table public.inspecao_anexos enable row level security;

-- o que ficou das apagadas: o PCM lê todas; quem registrou, as dele. Ninguém escreve (só a função).
drop policy if exists inspecoes_apagadas_le on public.inspecoes_apagadas;
create policy inspecoes_apagadas_le on public.inspecoes_apagadas for select to authenticated
  using (coalesce(public.papel_atual() = 'pcm', false)
         or (public.ve_inspecoes() and registrada_por = public.nome_atual()));

-- os arquivos de fora: lê quem vê as inspeções; põem e tiram o PCM e quem registrou a feita fora
drop policy if exists inspecao_anexos_le on public.inspecao_anexos;
create policy inspecao_anexos_le on public.inspecao_anexos for select to authenticated using (public.ve_inspecoes());
drop policy if exists inspecao_anexos_poe on public.inspecao_anexos;
create policy inspecao_anexos_poe on public.inspecao_anexos for insert to authenticated
  with check (public.insp_anexo_meu(inspecao_id) and autor = public.nome_atual());
drop policy if exists inspecao_anexos_tira on public.inspecao_anexos;
create policy inspecao_anexos_tira on public.inspecao_anexos for delete to authenticated
  using (public.insp_anexo_meu(inspecao_id));

-- o bucket: o arquivo de fora, na pasta da inspeção feita fora (o nome é o id do arquivo, .pdf ou .jpg); e o PCM
-- tira os arquivos das inspeções apagadas. As políticas do 09 continuam como estão.
drop policy if exists inspecoes_arq_anexo_poe on storage.objects;
create policy inspecoes_arq_anexo_poe on storage.objects for insert to authenticated
  with check (bucket_id = 'inspecoes' and split_part(name, '/', 1) = 'anexos'
              and split_part(name, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg)$'
              and split_part(name, '/', 4) = ''
              and public.insp_anexo_meu(public.insp_uuid(split_part(name, '/', 2))));
drop policy if exists inspecoes_arq_anexo_tira on storage.objects;
create policy inspecoes_arq_anexo_tira on storage.objects for delete to authenticated
  using (bucket_id = 'inspecoes' and split_part(name, '/', 1) = 'anexos'
         and public.insp_anexo_meu(public.insp_uuid(split_part(name, '/', 2))));
drop policy if exists inspecoes_arq_apagada on storage.objects;
create policy inspecoes_arq_apagada on storage.objects for delete to authenticated
  using (bucket_id = 'inspecoes' and public.insp_arquivo_de_apagada(name));

-- ── 9. permissões ──────────────────────────────────────────────────────────

revoke all on public.inspecoes_apagadas, public.inspecao_anexos from anon, authenticated;
grant select on public.inspecoes_apagadas to authenticated;
grant select, insert, delete on public.inspecao_anexos to authenticated;
grant select on public.inspecoes_resumo to authenticated;

revoke execute on function public.apagar_inspecao(uuid, text, text), public.insp_conferir_arquivos(uuid),
  public.registrar_inspecao_de_fora(uuid, text, date, text, text, text, text, boolean),
  public.insp_anexo_meu(uuid), public.insp_arquivo_de_apagada(text), public.insp_recursos() from public, anon;
grant execute on function public.apagar_inspecao(uuid, text, text), public.insp_conferir_arquivos(uuid),
  public.registrar_inspecao_de_fora(uuid, text, date, text, text, text, text, boolean),
  public.insp_anexo_meu(uuid), public.insp_arquivo_de_apagada(text), public.insp_recursos() to authenticated;
-- por dentro: só as funções acima chamam (os gatilhos não se chamam pela API)
revoke execute on function public.insp_pcm_ou_banco(), public.insp_arquivos_no_bucket(uuid), public.insp_antes_anexo(),
  public.insp_antes_item(), public.insp_antes_irregularidade(), public.insp_antes_foto(), public.insp_antes_inspecao(),
  public.insp_depois_inspecao() from public, anon, authenticated;

-- ── conferência ────────────────────────────────────────────────────────────
--   select tgname from pg_trigger where tgrelid = 'public.inspecao_anexos'::regclass and not tgisinternal;   -- insp_antes
--   select polname from pg_policy where polrelid = 'storage.objects'::regclass and polname like 'inspecoes_arq%';
--   select count(*) from public.inspecoes_apagadas;                                                         -- 0 na primeira vez
--
-- Apagar pelo SQL Editor (o site faz o mesmo pelo botão do PCM, e depois tira os arquivos do bucket):
--   select public.apagar_inspecao('<id da inspeção>', '<o porquê>', '<quem pediu>');
-- Os arquivos que ficaram no bucket saem quando o PCM abrir as Inspeções no site.
