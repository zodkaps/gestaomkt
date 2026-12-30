# Programação Makro — o que o Claude precisa saber antes de mexer

Site do PCM da Makro (Mossoró/RN): programação da oficina, carteira, preventivas
e movimentações, em cima de uma fita de eventos no Supabase. Publicado pelo
GitHub Pages a partir da `main`. O `LEIAME.md` explica o porquê de cada tela.

Desde 21/10/2026 o site é a **Avaliação da operação** (movimentações,
preventivas e os atrasos de entrega). As telas da oficina saíram do menu, mas
o código e os dados ficam: `?oficina=1` no endereço as traz de volta
(`js/foco.js`). A rotina abaixo continua valendo — a carteira está na fita.
Nessas telas, andar de semana é pelo calendário (`M.somarSemanas`, 29/12/2026):
2026 tem 53 semanas ISO, e a conta de 52 por ano trocava a 53 pela 1 de 2027.
Desde 30/12/2026 (a etapa 9), o PCM que vê o painel começa no OS Makro, e o menu
abre pelo grupo Ordens de serviço. Os atalhos *Carteira de OS* e *Programação de
OS* que a etapa 9 pôs embaixo da OS Makro saíram no mesmo dia (o Mateus: a barra
lateral não fez sentido — repetiam as abas do painel, logo ao lado): **o menu não
repete as abas de uma tela**. O endereço que muda dentro da mesma tela (a OS
Makro do menu, o voltar do navegador) troca a aba sem remontar (`mudarEndereco`);
tela nova que muda por dentro com o endereço faz igual.

As **inspeções do mês** (07/12/2026, pedido do Mateus) moram no plano de
preventivas com a marca `inspecao: true`, à parte: a aba Preventivas tem a troca
Preventivas · Inspeções. `ev.lista("preventiva")` não traz as inspeções (as
contas de preventiva ficam como eram), `ev.lista("inspecao")` traz só elas e
`porId(id, "preventiva")` acha as duas. Conta nova de preventiva usa a lista das
preventivas; o que pede ação (o número do menu, o Para você, o Buscar frota)
junta as duas. Lançar inspeção pelo chat: o mesmo `criada` da preventiva, com
`inspecao: true` nos dados. Não confundir com as **Inspeções de frota** (a tela
Inspeções, 15/12/2026: os registros com fotos e o relatório em PDF), que moram
nas tabelas do `sql/09_inspecoes.sql` e do `sql/10_inspecao_livre.sql`, fora da
fita — a seção delas está abaixo. Desde 16/12/2026 as do mês são a programação
delas: a inspeção de frota guarda o id do item do plano, e na Preventivas cada
item mostra o registro dele.

**A direção desde 21/12/2026** (pedido do Mateus): o site **complementa o
Protheus**, não refaz o que o ERP já faz. Antes de propor algo, conferir a
necessidade de verdade na operação; nada de funcionalidade só porque é possível.
A ordem: o Painel de OS (números confiáveis, leitura rápida), a Carteira de OS,
as Movimentações, a Programação da manutenção e a experiência geral (padrão
visual, tablet). As **Inspeções de frota estão suspensas** (a inspeção passou a
ser feita no Protheus): a seção delas, abaixo, diz o que pode e o que não pode.
A auditoria de 21/12/2026 (o uso real no banco, os problemas e o plano por
etapas) está no LEIAME, "A auditoria de 21/12/2026". Valem também: não
reescrever módulo inteiro sem motivo, não mexer em regra de negócio sem a
validação do Mateus, não rodar migração sozinho — trabalhar por etapas,
documentando e conferindo. Commit e publicação (a `main`, o GitHub Pages) não
pedem mais a autorização dele (29/12/2026, pedido do Mateus): com os testes
passando, fazer o commit, publicar, conferir que a versão nova subiu e avisar.
Gravar no banco e rodar migração continuam pedindo a confirmação dele.

**O Mandar no grupo** (22/12/2026, a etapa 5 da auditoria, escolha do Mateus):
as movimentações pararam porque o pedido era escrito duas vezes (no WhatsApp e no
site). Agora o PCM registra no site e a mensagem do grupo sai pronta: a caixa
depois de registrar, e o botão na ficha e no ⋯ das em aberto. O texto é o
`M.textoPedidoMov` (`js/modelo.js`, com teste): só o que foi preenchido, nada
inventado; mensagem nova de movimentação usa ele. O compartilhar (celular e
tablet) e o copiar (computador) são o `mandarNoGrupo` (`js/tela/contexto.js`),
chamado direto do toque, antes de qualquer espera — o navegador recusa depois.
Nada é gravado: a operação conclui no site e o PCM aprova, como antes.

## Regras que valem sempre

- **Não inventar dado.** OS, frota, executante, prioridade, data de conclusão:
  o que a pessoa não disse fica vazio (PENDENTE). Na dúvida, perguntar.
- **Não passar por cima do que foi lançado à mão** sem conferir antes.
- **Gravar no banco pede confirmação**, exceto o pedido explícito de lançar
  pendências/baixas ("pedidos ao Claude"). Nunca contornar a confirmação da
  ferramenta do Supabase; se for recusada, não tentar de novo sem a pessoa dizer.
- Nunca pedir token, chave ou senha no chat. E-mail de verdade não entra no repositório.
- Cuidado redobrado com o banco e com a planilha: conferir antes, conferir depois.

## Rotina: lançar a carteira de uma inspeção ou de um TOP pedida no chat

A mensagem chega como no WhatsApp ("433", "- Soldar trinca…;", "@fulano…").
O site faz o mesmo pela caixa **Colar inspeção/TOP** (`js/tela/colar.js`); no
chat, seguir os mesmos passos e as mesmas regras:

1. **Ler a mensagem com `js/pendencias.js`** (`lerPendencias`): frota, origem
   (Inspeção/TOP), pendências e a conversa que fica de fora. ⚠️ na linha sugere P1
   — só aplicar se a pessoa confirmar.
2. **Ler a fita da frota no banco** (eventos cujo `alvo` tem `dados->>'frota'`
   igual à frota) e montar o estado com `eventos.reconstruir`.
3. **Duplicadas e parecidas**: `marcarDuplicadas` contra as atividades em aberto
   da frota — `duplicada` (mesmo serviço no mesmo lugar), `parecida` (a mesma
   escrita de outro jeito: "Providenciar estepe" × "Sem estepe") e `repetida`.
   Não lançar nenhuma das três; dizer quais eram. Conferir também à mão a lista
   em aberto da frota: o que o comparador não pega, a pessoa decide.
   O TOP vem sem marcador, uma por linha, às vezes duas grudadas por "-": o
   leitor separa (`separarJuntas`); linha solta que completa a de cima ("nível
   muito baixo") se pergunta antes de juntar. O bloco "Veículo não liberado
   devido a…" é o porquê da reprovação — sugerir P1 nas pendências dele.
4. **Preventiva do mês**: `planoVigente` + a preventiva da frota — dizer se existe,
   a situação e se tem dia de parada (as pendências podem ir junto na parada).
5. **Gerar os eventos com o código do site** (`ev.criar`): Corretiva, origem
   Programada, na carteira (sem semana), sem OS/executante/prioridade se a
   mensagem não disser, `obs` = `obsDaOrigem(fonte, dia)` ("[14/10] Inspeção").
   `autor` = quem pediu, `origem` = `claude`. Inserir com guarda contra
   duplicada (`where not exists` mesma frota + mesma atividade).
6. **Conferir depois** (contar e remontar) e responder: quantas entraram, quais
   eram duplicadas, a preventiva do mês, e o que ficou em aberto (fornecedor,
   prioridade) para a pessoa decidir.

Editar depois (oficina, prioridade) é um `editada` com `de` e `para`, como o
botão Editar do site — conferindo antes que ninguém mexeu nelas.

## O painel de OS do Protheus (tela OS Makro, `#/os`, desde 05/11/2026)

A STJ e a STL do Protheus viram o painel **no site**: o Mateus solta os
arquivos em *Atualizar com o Protheus* e o site grava no bucket privado
`painel-os`: só quem tem `os_makro = true` em `pessoas` lê, e só quem tem
também `os_makro_atualiza = true` grava (`sql/04_painel_os.sql` e
`sql/06_painel_os_so_ver.sql`). Liberar alguém para **ver** é só a primeira
marca. Quem só consulta o painel (o aprovisionamento) entra com o papel
`consulta` (`sql/07_consulta.sql`, 19/11/2026): não lança nada, não lê a fita
nem a equipe, e no site o menu só tem a OS Makro. Regras:

- **Dado do Protheus nunca entra no repositório** (é público): nem export, nem
  JSON montado, nem nome de executante no código. Teste usa dado inventado.
- As colunas de usuário da STJ guardam CPF. **Só a *Usr Inclusao*** (quem abriu
  a OS) é lida, a pedido do Mateus (10/11/2026), e vai só para o painel — não
  para o Resumo, as imagens, a planilha ou o Relatório. As outras (Usuário Alt., Usr Altera,
  Usuário Ini., Usuário Fim) continuam sem ser lidas. O Claude não lê nem
  mostra CPF de verdade no chat.
- As regras da montagem estão em `js/os/montar.js` (as mesmas do `montar.py`).
  Mudou regra? Muda lá e no teste de `testes/rodar.js`.
- A regra da carteira é uma só (`js/os/indicadores.js`: `movimento`, `saidaDe`,
  `emAberto`): entra pela abertura, sai pelo fim, nunca antes da abertura.
  Número novo de backlog usa ela, não conta por conta própria. O que não fecha
  aparece como divergência (a Conferência e a aba Auditoria) — nunca ajustado.
- Programada é com executante (`contaComoProgramada`): a data programada no
  período e alguém da equipe ou terceiro na STL. Sem executante não conta.
  A data programada é a P. In. Man. da STJ **ou** uma previsão (PLAN) de mão de
  obra na STL (`programadaEntre`, 19/11/2026, escolha do Mateus): na Makro a
  programação entra quase toda pela STL, durante a semana. Desde 02/12/2026
  (pedido do Mateus), a data no dia da abertura não programa — nem a P. In. Man.
  nem a previsão da STL — da semana de 23/11/2026 em diante
  (`ABERTURA_NAO_PROGRAMA_DESDE`, `dataProgramaOS`): é a que o Protheus põe
  quando ninguém escolhe o dia. Antes dela, conta (a programação não marcava a
  data no calendário; o Mateus pediu para as semanas antigas ficarem como eram).
  A OS aberta e feita sem data escolhida é extra programação. Desde 29/12/2026,
  duas exceções, na `programaAOS`: na OS da categoria Programada (classe P;
  escolha do Mateus) a data no dia da abertura conta — a Emergencial aberta e
  feita no dia continua extra programação —, e o dia da abertura da regra é o da
  liberação quando ela veio antes da Dt. Original (`aberturaDaRegra`: o Protheus
  muda a Dt. Original ao reprogramar ou encerrar a OS programada, e a feita no
  dia programado saía da programação). Só para esta regra: a carteira continua
  pela Dt. Original. As semanas congeladas com a regra de antes se refazem na
  próxima atualização (`REGRA_CONGELADAS`, abaixo; pedido do Mateus). Para
  conferir a Emergencial que o Protheus programa ao encerrar (a data do serviço
  na P. In. Man.), o ponto de atenção *Programadas só pelo dia do serviço* da
  Auditoria (`programadaPeloServico`): só a lista, nenhum número muda — a regra
  é decisão do Mateus. A coluna, o filtro
  e a ficha "Programada para" mostram a data que programa a OS
  (`dataProgramadaDe`: a da STJ ou, sem ela, a da STL, marcada "STL"; na lista
  da Programação, a do período). Conta nova de programação usa `datasProgramadas`
  e `progEmReal` (para uma data só, `programaAOS`), nunca `o.progEm` cru. As reprogramações têm a regra delas: lá
  a data no dia da abertura nunca é programação (senão toda primeira data
  escolhida viraria reprogramação).
  Executada é a que terminou dentro do período (`terminouEm`, 19/11/2026); a que
  já tinha terminado antes fica fora da conta, à parte (`antes` no `progFin`).
- As **semanas congeladas** (02/12/2026, pedido do Mateus; em `js/os/indicadores.js`:
  `congelarSemana`, `congeladasParaAVersaoNova`, `congeladasDasCopias`,
  `indiceCongelado`, `noPeriodo`): semana fechada fica com as OS que estavam
  programadas para ela (com executante e, à parte, com data e sem ninguém na
  STL, cada uma com a data) na última atualização com o Protheus de dentro dela —
  no pacote (`D.congeladas`: segunda → { base, c, s }), de versão em versão. A
  atualização que começa a semana seguinte congela a da versão no ar; sem nada
  na versão no ar, refaz com as cópias guardadas (a de export mais novo de cada
  semana fechada). O que aconteceu com elas vem dos dados de hoje; semana sem
  atualização dentro dela não congela. As contas de programação (`progFin`,
  `doPeriodo`, as listas) passam o índice (`ic`; no painel, `IC`) — conta nova
  também. Nunca editar `D.congeladas` à mão; conta no "Nada a publicar".
  A regra com que foram feitas vai junto (`D.congeladas_regra`, 29/12/2026):
  diferente de `REGRA_CONGELADAS`, a atualização refaz as congeladas com as
  cópias, uma vez (a semana cuja cópia não abriu fica; falhou inteiro, tudo fica
  e a próxima tenta), e o resumo da atualização mostra as programadas de cada
  semana antes → depois (`refeito.comparar`). Mudou a regra de quando a data programa a OS
  (`programaAOS`)? Muda a data de `REGRA_CONGELADAS` junto, com a validação do
  Mateus — é a única troca que mexe em semana congelada.
- **Imprimir a programação da semana** (02/12/2026, pedido do Mateus; botão
  *Imprimir a semana* na Programação, `abrirProgSemana` e `gerarPDFProg` em
  `painel.js`): as OS vêm de `IND.programacaoDoPeriodo` (as mesmas da conta,
  com as congeladas; cada uma com o dia dela na semana). Folha nova de
  programação usa ela, não refaz a escolha. Preventiva vai à parte, sem contar
  nas OS (`contaFolha`); sem CPF. A folha é para os funcionários (03/12/2026):
  simples, a semana executante por executante, sem dividir por dia — o dia a
  dia fica desligado (`FOLHA_DIA_A_DIA`); o detalhe (situação, horas, código)
  vai só na lista do Excel. A descrição da OS (a observação do Protheus, já sem
  documento nem telefone) voltou para a folha em 08/12/2026 (pedido do Mateus:
  "ficaram simples demais"): embaixo do serviço, em letra menor. A folha da
  carteira (Imprimir carteira) faz igual desde 08/12/2026, nas abertas e nas
  fechadas: folha nova com OS usa `descPDF` e `ganchosDesc` (em `painel.js`), não
  refaz o desenho. Nas listas de OS da tela, a descrição vem por padrão embaixo
  do serviço (a coluna Serviço de `COLS`, `.desc-os` no `css/os.css`).
- A aderência semanal é semana a semana pela data de hoje (`progFin`: das
  programadas para a semana, as que terminaram dentro dela) — no gráfico da
  Programação, na Visão geral e nos Indicadores (19/11/2026). Desde 21/12/2026 a
  conta mora em `js/os/indicadores.js` (`aderenciaDasSemanas`, com teste): o
  `IND.indicadores` e o `IND.porBalde` já a dão, com as semanas congeladas
  (`ic`) — a tela não refaz a conta (antes o `indicadores` ainda dava a antiga, só
  da STJ, e a tela trocava). O cartão do plano
  de segunda saiu da tela (`MOSTRAR_PLANO_DE_SEGUNDA` em `painel.js`): na segunda
  de manhã o Protheus ainda não tem a programação, e o número saía ruim. As
  contas dele continuam no código, e o que segue vale para quando voltar.
- **Uma régua só para a programação** (21/12/2026, a auditoria, aprovado pelo
  Mateus): o % de programação à vista é executadas ÷ programadas (`exec` do
  `progFin`, a conta da aderência), em toda aba. O gráfico programadas ×
  executadas (`grafExec`, o período em curso sem %) mora só na Programação desde
  a etapa 3 (a cópia do "Mais análises" da Visão geral saiu). Ele tem duas
  colunas: a extra programação numa terceira (29/12/2026) saiu no mesmo dia, a
  pedido do Mateus (o gráfico ficou poluído) — não pôr de volta sem pedido. A
  extra programação semana a semana fica no *Programadas e encerradas* do "Mais
  análises" (a parte laranja das encerradas, `finFora`), que abre a lista no
  grupo *Extra programação* daquele período (`irColuna`; o `colunasPar` passa ao
  `aoClicar` a parte clicada, o `data-k` da barra); na lista o grupo é fixo e
  traz a Categoria. As encerradas no
  Protheus (Término = Sim) são o detalhe — a nota, a
  Conclusão e o "Programadas e encerradas" do "Mais análises" da Programação.
  Gráfico novo de programação usa o `grafExec`. Comparação com o período
  anterior é pela mesma conta dos dois lados (as encerradas da Programação: o
  `progFin` nos dois).
- A **troca de regra de 23/11/2026** (`ABERTURA_NAO_PROGRAMA_DESDE`) vem
  tracejada nos gráficos de programação (`troca: true` no `colunasPar` e no
  `colunasEmPe`; `iTroca`, `marcarTroca`, `comoTroca` em `painel.js`): a linha à
  esquerda da primeira coluna toda de depois (no mês, entre novembro e dezembro)
  e o rótulo "23/11: regra nova". Só quando a série cruza a data; a explicação
  vai no *Como é contado* do cartão (`comoTroca`, desde a etapa 7).
- O número da aba **Carteira de OS** são as abertas (o mesmo do "Abertas agora"
  da Visão geral, com o recorte sem a Situação: ela muda a lista, não o número),
  desde 21/12/2026; a lista continua com as abertas de hoje e as encerradas no
  período, e a nota diz as duas contas.
- A **Dt. Original mudada** (21/12/2026, a etapa 2 da auditoria; em
  `js/os/indicadores.js`: `retratoDaAbertura`, `rastrearAbertura`,
  `aberturasDasCopias`, `primeiraAbertura`, `resumoDasAberturas`; o cartão
  `#aud-dtorig` da Auditoria, `contarDtOrig`/`cartaoDtOrig` em `painel.js`): **só
  conta**, para o Mateus decidir a regra — nenhum número do painel muda, e a
  carteira continua pela Dt. Original de hoje. Sob demanda (o botão), lê as
  cópias guardadas uma por vez, até a versão no ar (a do dia dela é o próprio
  `D`), e guarda o rastro em `V.aud.dto` até o painel fechar; nunca o
  `baixarCopia` (ele guarda todas na memória). Da cópia só lê a chave (a[0],
  a[1]), a[5] a a[8] e a a[19] — nunca a a[20] (CPF). Contada, vira o ponto
  `dtorig` da Auditoria (a lista). Só vê o que mudou entre duas cópias. Falta a
  resposta da TI (uma data de inclusão que não muda, na STJ) e a decisão do
  Mateus.
- O **plano de segunda** (fora da tela; 19/11/2026, escolha do Mateus;
  `copiaDaSemana`, `planoDaCopia` e `aderenciaDoPlano` em
  `js/os/indicadores.js`): o plano é o que estava programado (data na semana e
  executante) na primeira cópia do painel publicada na segunda — sem ela, a
  última da semana anterior; cumprida é a que terminou dentro da semana; o que
  passou a ter a data depois conta à parte, como incluída na semana, fora da
  conta. Corretivas e preventivas cada uma com a sua. As cópias são as do bucket
  (`versoes/` e, antes de 12/11, `dias/`): nunca apagar nem reescrever. A linha
  de cada versão no índice leva o plano curto da semana dela e da seguinte
  (`planosDaCopia`, podado por `podarPlanos`): os Indicadores usam ele em vez de
  baixar a cópia; o cartão da semana baixa. As com data e sem executante na
  cópia ficam fora do plano e aparecem à parte (`semExecutanteDaCopia`).
- O **material da OS** (o insumo *Produto* da STL) entrou em 24/11/2026 e saiu
  em 25/11/2026, a pedido do Mateus: o painel não precisa dos insumos. O
  `montar.js` ignora a linha de Produto (da STL só lê Mão de Obra, Terceiro e
  Especialidade) e o pacote não leva produto. O código está no commit 457eaf7,
  se um dia voltar.
- A OS aberta com a abertura (Dt. Original) depois da data do export está nas
  "Abertas agora", mas só entra no backlog no dia da abertura (`IND.abreDepois`).
  A regra não muda: a Visão geral, o Avanço e a Conferência avisam quantas são.
- A folha de conferência (Imprimir carteira → Para conferir e limpar) e o CSV
  dela levam tudo da OS, menos o CPF de quem abriu.
- Uma OS é filial + número sem os zeros da frente (`chaveOS`, em `montar.js` e
  `indicadores.js`): o Excel come os zeros. Conta de encerradas por frota vem
  dividida entre abertas no período e abertas antes (a STJ de 2026 não tem
  as de antes de 2026 — essas vêm da base histórica).
- As preventivas (Plano Manut. ≠ 000000) ficam fora da carteira (pedido do
  Mateus, 11/11/2026): no `painel.js`, `OS` são as corretivas e `OS_PREV` as
  preventivas, com a aba OS preventivas. Conta nova da carteira usa `OS`.
  Desde 25/11/2026 (são sistemáticas) não entram em número de OS nenhum: o
  índice de preventiva e a rosca corretiva × preventiva saíram dos Indicadores,
  e na folha de conferência a preventiva vai à parte, fora das contas da frota
  (`n.os`, "+ N preventivas à parte").
- A lista de frotas do PCM se cola na caixa *Frotas do PCM* de *Atualizar com
  o Protheus* e fica no bucket (`frotas.json.gz`); sem ela, vale a da base
  histórica. Número de frota não vai para o repositório.
- **Publicar é por versão** (12/11/2026, `js/os/publicar.js`): o pacote leva as
  OS, a lista de frotas usada (`meta.frotas`), a base histórica usada
  (`meta.historico`, em `historicos/<sha>`) e o índice das atualizações
  (`meta.importacoes`). Confere antes, reserva (`trava.json.gz`, criada só se
  não existir), grava `versoes/<id>.json.gz`, confere byte a byte e só então
  troca o `atual.json.gz` — nunca gravar o `atual.json.gz` direto nem
  sobrescrever `versoes/` ou `historicos/`. Falhou no meio: o painel fica na
  versão anterior. Voltar a uma versão é pela Auditoria (vira versão nova).
  Os arquivos antigos (`historico.json.gz`, `frotas.json.gz`,
  `importacoes.json.gz`, `dias/`) só se leem.
- Na ficha da OS o CPF de quem abriu vem mascarado (`***.456.789-**`); o
  "mostrar" revela só naquela caixa.
- Não existe `sql/21_rastreio_programacao.sql` (conferido no repositório, na
  história do Git e no banco em 12/11/2026): as migrações eram de 00 a 08 (o 08,
  das tratativas, em 26/11/2026), e o JavaScript do painel só usa `eventos`,
  `pessoas`, `ve_os()`, `atualiza_os()` e o bucket `painel-os`. Depois vieram o
  09 e o 10, das inspeções de frota (no projeto em 15 e 16/12/2026).
- As **tratativas de OS** (26/11/2026, pedido do Mateus; `js/os/tratativas.js`,
  aba Tratativas): o supervisor (o PCM que vê o painel, como o Lucas) marca as
  OS na lista (a caixinha de cada uma) ou pede pela ficha — reprogramar,
  finalizar, trocar, excluir ou outra; quem atualiza o painel confirma, recusa
  (a justificativa é obrigatória) ou reabre; quem pediu cancela. Moram na fita:
  `alvo_tipo = 'tratativa'`, `alvo` = o id do pedido, os tipos `trat_pedida`,
  `trat_feita`, `trat_recusada`, `trat_cancelada` e `trat_reaberta` — e o banco
  confere quem pode o quê (`sql/08_tratativas.sql`; rodou o 02 de novo, rode o
  08 depois). A tela grava direto no banco, fora da fila do aparelho: um pedido
  recusado não prende os outros lançamentos da pessoa. Só aparece com
  `BANCO_ACEITA_TRATATIVAS` no `js/config.js` (ligar só depois do 08 no
  projeto); a consulta não vê. A fita é lida pelo PCM e pela operação, então o
  pedido leva só a OS, a frota, o serviço e o que fazer — nunca CPF.
- As **reprogramações** (02/12/2026, pedido do Mateus; `js/os/reprogramacoes.js`,
  cartão Reprogramações da Programação): o Protheus não guarda a data programada
  de antes (o *Motivo Repr.* vem vazio; a P. In. Man. e a previsão da STL são
  trocadas no lugar). A data programada é a P. In. Man. quando ≠ abertura, senão
  a primeira previsão da STL ≠ abertura (`dataProgramada`: a data no dia da
  abertura é a que o Protheus põe sozinho, nas duas). A cada atualização, as
  corretivas em aberto na versão no ar e na nova são comparadas (`mudancas`):
  reprogramada (para depois), antecipada, tirada, ganhou data; a que encerrou no
  intervalo fica fora. O histórico vai no pacote (`D.reprog`: [chave, de, para,
  dia do export]; `D.reprog_desde`) e passa de versão em versão
  (`paraAVersaoNova`, em `importar.js`); sem ele na versão no ar (a primeira
  vez, ou uma volta a uma versão de antes), é refeito com as cópias guardadas
  (`copiasPorDia` + `historicoDasCopias`). Ele conta no "Nada a publicar". No
  período, pelo dia do export da mudança (`doPeriodo`). Nunca editar o histórico
  à mão; conta nova de reprogramação usa o `doPeriodo`. Achado do estudo: a
  Dt. Original (a "abertura" do painel) muda quando a OS programada é
  reprogramada ou encerrada — o Protheus põe nela a P. In. Man. de antes, e a OS
  parece mais nova (liberada antes da abertura). A regra da carteira não mudou:
  mexer nela é decisão do Mateus.
- Se ele mandar a STJ e a STL no chat, a resposta é: solte em *Atualizar com o
  Protheus* no site. A base histórica (`historico-os.json.gz`) é feita fora do
  repositório e mandada a ele em arquivo; nunca vai para o Git.
- A planilha dos colegas, "Carteira dos equipamentos – Regional I e Regional
  II" (.xlsm; conferida em 16/11 e 01/12/2026): a STJ de toda a Makro (sem STL)
  com tabelas dinâmicas — o Backlog (Plano Manut. = Corretiva, Liberado ou
  Pendente, Término Não, Dt. Original em 2026, por Bem), a Idade (as abertas,
  com preventivas; 0–30, 31–60, mais de 60 e Data futura; a média sem as de data
  futura, com hoje de referência) e a Progressão (digitada, semanas de domingo a
  sábado). Ler só o XML ou pelo SheetJS do site, sem macro e sem a coluna de
  usuário (CPF). Nela o 000000 do Plano Manut. vem trocado por "Corretiva" (e o
  plano por "Preventiva"): para rodar o `montar.js`, desfazer antes. Com a mesma
  STJ, o painel bate com ela; o que difere é regra. Dela vieram a Idade da
  carteira por frota (`IND.idadePorFrota`) e a idade média dos Indicadores.

## As Inspeções de frota (tela Inspeções, `#/inspecoes`, desde 15/12/2026)

**Suspensas desde 21/12/2026** (pedido do Mateus: a inspeção passou a ser feita no
Protheus). Não fazer funcionalidade nova, campo, etapa, indicador, fluxo nem
mudança de estrutura no banco para elas; não gastar tempo terminando o que perdeu
a prioridade. **E não apagar nada**: a aba fica, com os registros, as fotos, os
relatórios, o histórico e o checklist; nada de migração para desfazer estrutura.
Correção crítica (segurança, dado, falha que afeta outra tela) continua valendo.
A Preventivas depende do código delas (`js/inspecoes/programacao.js` e
`banco.js`): mexer nele quebra a Preventivas. A etapa 4, interrompida, está no
ramo `claude/inspecoes-etapa4-suspensa` (fora da `main` e do ar): o `sql/11` e o
`sql/12` de lá **nunca rodaram no projeto de verdade**.

A inspeção técnica da frota, com fotos, o tratamento do PCM e o Relatório
Técnico em PDF (pedido do Mateus; o LEIAME explica a tela). **Não são as
inspeções do mês** (o `inspecao: true` do plano de preventivas, na fita): estas
moram nas tabelas do `sql/09_inspecoes.sql` e do `sql/10_inspecao_livre.sql` e
nunca na fita — as do mês são a **programação** delas (16/12/2026). Regras:

- Papel `inspetor` (preenche e conclui as próprias, lê todas; não lê a fita nem a
  equipe — do plano, só `programacao_inspecoes()`), o PCM (mais a programação, o
  tratamento e as versões novas do PDF) e a marca `inspecoes_admin` (o checklist,
  e nada mais: o David é inspetor com a marca). O menu só mostra a tela com
  `ve_inspecoes()` no banco: o site pode ser publicado antes do 09. **Rodar o 09
  ou o 10 no projeto de verdade, cadastrar inspetor ou dar a marca pede a
  confirmação da pessoa**, como todo gravar no banco. O 10 roda depois do 09
  (rodou o 09 de novo, rode o 10 depois). E-mail de verdade (o do David) nunca
  no repositório: o comando do 10 leva `<e-mail>`.
- A inspeção é **livre** ou **com o checklist de referência** (`modo`). Cada
  registro (`inspecao_itens`, com id próprio) é um componente olhado: sistema,
  componente, condição (OK, irregularidade; no checklist, N/A), observação e
  fotos; a irregularidade dele vai para a fila do PCM. Nada do checklist é
  obrigatório — no banco (o 10), não só na tela. Concluir pede pelo menos um
  registro e cada irregularidade com descrição e prioridade; irregularidade nunca
  impede concluir. Concluída não muda.
- O vínculo com a programação é o id do item do plano (`programacao_id`), nunca
  "a frota e o mês"; uma programação, no máximo uma inspeção (a descartada
  libera); a sem programação é a extraordinária. Na conclusão o banco lança um
  `prev_realizada` (origem `inspecao`) para o item, se ainda não tiver baixa —
  nunca cria preventiva. A situação da programação (Pendente, Em andamento,
  Concluída, Atrasada, Reprogramada) não é a da inspeção: as duas telas
  (Inspeções e Preventivas) usam `js/inspecoes/programacao.js`
  (`programacaoDoMes`, `situacaoDe`) — lista nova de programação usa ela.
- Componentes avaliados e irregularidades são contas separadas (`R.contar`),
  em toda tela, no PDF e nos Indicadores; conta nova vem dos registros, sem
  contar duas vezes.
- Foto: reduzida no aparelho (JPEG) e guardada no bucket privado `inspecoes`
  (`fotos/<inspeção>/<foto>.jpg`); nunca base64 no banco, nunca foto de outro
  registro. O PDF vai em `relatorios/<inspeção>/`.
- O relatório só reproduz o que foi registrado (`conteudoDoRelatorio`, puro, com
  teste no `rodar.js`): nada de diagnóstico, conclusão de segurança ou
  recomendação. O modelo corporativo (16/12/2026): fundo branco, o azul da Makro,
  réguas cinza, o vermelho só na P1, sem seção numerada; o acompanhamento do PCM
  só com conteúdo; o anexo só com as fotos que não couberam ao lado do registro.
  Versão pronta nunca é reescrita; a falha tenta de novo a mesma versão; a nova
  (v2, v3…) é do PCM, quando o tratamento mudou.
- O tratamento grava só os campos mudados, com a guarda do `tratada_em` (quem
  salvou por último não passa por cima de outro); o histórico é do banco
  (gatilho). O número da OS do Protheus é só referência: **o site não cria OS**.
- O checklist não apaga nada (desativa); nome repetido no grupo, o banco recusa;
  o mesmo nome em outro grupo aparece marcado. A inspeção começada guarda a
  cópia dos itens dela.
- Toda classe do `css/inspecoes.css` começa com `insp-` (15/12/2026: a `.grande`
  do site virava cartão com padding e esmagava a barra do andamento).
- Fase 2, não feita: trazer os relatórios antigos em PDF, com tela de conferência.

## Testes

```bash
node testes/rodar.js                 # núcleo, contra a planilha de verdade
node testes/resultados.mjs           # números iguais aos da planilha
node testes/supabase_falso.mjs &     # servidor de mentira, limpo a cada passada
node testes/config.mjs
node testes/interacao.mjs            # navegador; precisa do servidor limpo
bash testes/politicas.sh             # o banco recusa o que deve recusar
```

As inspeções, contra o 09 de verdade num Postgres local (os dois querem o banco
limpo; sem `PG_LOCAL` o servidor de mentira é um banco sem o 09):

```bash
bash testes/banco_local.sh --novo    # imprime o socket
PG_LOCAL=<socket> node testes/supabase_falso.mjs &
node testes/inspecoes_banco.mjs      # a camada de dados
node testes/inspecoes_tela.mjs       # navegador: do inspetor à versão 2 do PDF
```

Mudou arquivo em `js/`? Acrescentar em `sw.js` (lista e versão) — o
`testes/rodar.js` acusa o que faltar.

## Segurança (LEIAME, "Segurança do site")

- Texto da pessoa entra na tela por `el()` (`textContent`), nunca `innerHTML`.
- Nada de script dentro do HTML, nem biblioteca ou servidor fora da CSP do
  `index.html`: o navegador barra, e o teste do navegador falha.
- O painel de OS mora numa área isolada (shadow DOM, `js/tela/os.js`): o que
  ele procura é na raiz dele, não no `document`; o que ouve na janela sai no
  `parar()`. Indicador novo: a conta em `js/os/indicadores.js`, com teste.
- Clique em gráfico do painel passa por `clicavel` (`js/os/painel.js`, 24/11/2026):
  no toque (tablet), o primeiro mostra a dica com "Toque de novo para abrir" e o
  segundo faz; com o mouse, igual a antes. Gráfico novo com ação usa ele, não
  `.on('click')`, e o "saiu de cima" usa `sairDoMouse`. Alvo de toque: 40 px, no
  `@media (pointer: coarse)` do fim do `css/os.css`.
- Na tela de toque, tabela e lista de barras não rolam por dentro (24/11/2026):
  o dedo ficava preso nelas e a página não andava. Elas crescem com a página
  (a tabela larga ainda rola para o lado). Caixa nova com rolagem própria, só
  se for janela por cima (ficha, filtro). O `html` tem `touch-action:
  manipulation` (dois toques não dão zoom).
- O painel só se redesenha quando a largura **dele** muda (`V.largura`, guardada
  em cada desenho; 01/12/2026): no tablet e no celular, o teclado que abre e a
  barra do navegador que some ao rolar mudam só a altura, e o redesenho fechava o
  formulário aberto (o Mateus não conseguia responder a tratativa no tablet).
  Recolher o menu não muda a janela, mas manda um `resize` e muda o painel.
  Lista ou caixa que abre colada num botão tem de caber na tela (o "Colunas"
  saía pela esquerda no celular). Teste com toque no Playwright: a foto de página
  inteira (`fullPage`) desliga a emulação do toque — medir antes de fotografar.
- Todo `:hover` do `css/os.css` fica dentro de `@media (hover: hover)`
  (24/11/2026): no tablet ele prendia no último lugar tocado (depois de rolar,
  uma barra acesa e as outras apagadas). No toque, o destaque do gráfico é o
  `.tocada`, que `mostrarDica` põe e `esconderDica` tira. O `testes/rodar.js`
  acusa `:hover` fora do `@media` e chave sobrando no CSS.
- As abas do painel numa linha só (26/11/2026, pedido do Mateus: estava complexo
  demais): na ordem do uso, sem os rótulos de grupo; o que não cabe na largura
  vai para o "Mais" (`arrumarAbas`, refeito a cada desenho), e a aba aberta, se
  estiver lá, dá o nome ao botão. Aba nova entra no molde (`index.html`) na
  posição da prioridade; teste que clica numa aba usa o `irAba`. A barra de
  filtros: o período, a busca e "Filtros" (todos, os quatro de todo dia primeiro).
  Desde 03/12/2026 (escolha do Mateus) são oito botões: o Avanço e os Indicadores
  na **Desempenho** (`desenharDesempenho` desenha os dois e muda os cartões de
  lugar), as Não liberadas e as OS preventivas como **visões da Carteira**
  (`V.visao`, `desenharCarteiraVisoes`). As seções (`ABAS`) continuam as mesmas;
  `abaNav` diz o botão aceso, `secoesDe` as seções à vista, `abaPedida` leva o
  endereço antigo ao lugar novo. Cartão novo do Avanço ou dos Indicadores entra na
  seção dele; se for para o alto da Desempenho, mexer no `desenharDesempenho`.
- A barra lateral recolhe (`#brecolher` em `js/app.js`, 24/11/2026): o `html`
  ganha `data-menu="recolhido"`, o `--menu` vai a 64 px e a escolha fica em
  `menu_recolhido`. Quem depende da largura do menu usa `var(--menu)`.
- Cartão novo no painel de OS: à vista só se for essencial para a aba; o
  secundário vai para o "Mais análises" dela (`maisAnalises` em
  `js/os/painel.js`), que fica fechado mas montado — o relatório captura de lá.
  O que abre pelo clique (a lista das OS, os *Detalhes da análise*) usa o mesmo
  `recolhido`; o clique num número abre a seção (`MAIS[chave] = true`).
- **O celular é mais simples que o computador** (29/12/2026, a etapa 6, pedido
  do Mateus: "celular tem que ser mais fácil e mais simples, já no PC podemos ter
  todas as informações"). Até 640 px (`CEL` em `painel.js`, a mesma conta do
  `css/os.css`): o alto mostra só de quando são os dados e os três botões com o
  nome curto (`.bt-longo` some), e os cartões da `CEL_FECHA` ficam fechados no
  título — um toque abre e fecha (`arrumarCelular`, `pintarCel`; o `.cel-bt`
  cobre a linha do título). Fechado é sem altura e invisível, montado como o
  "Mais análises" (a tabela solta no cartão some: a altura 0 não a encolhe), e o
  `abrirTudo` da captura abre tudo. A lista das OS anda de 30 em 30 no celular
  (`PASSO()`; no computador, 100), cada OS um cartão com o rótulo ao lado do
  valor. No tablet e no computador, nada muda; no celular nada sai — o que fecha
  continua a um toque. Cartão novo que é detalhe da aba: o id entra na
  `CEL_FECHA`. Desde a etapa 8 (30/12/2026): no celular, as tabelas de números
  (`tabelaNums`) são uma linha por nome com o total (`.bt-lin-cel`; o título
  das duas colunas em cima, `.bt-cab-cel`), e um toque abre o resto e o *Ver só
  …* (o `aoClicar` da linha; o aberto fica em `BT_ABERTO`, sem redesenhar);
  tabela de números nova usa a `tabelaNums`. Os números do alto da Carteira
  (`.cart-resumo`) numa linha que anda para o lado (com `min-width: 0` nela e
  na `.cart-barra`: sem isso a página alargava).
- **O computador mais limpo** (30/12/2026, a etapa 7): a nota de cima do
  cartão diz o que é o número ou o gráfico, em poucas palavras; como ler (as
  partes, o período em curso, o clique, o tracejado de 23/11) vai no *Como é
  contado* do cartão (`comoContado` em `painel.js`; na Auditoria, com a lista
  `concil-notas`, que vai junto na imagem do Enviar). O aviso que depende dos
  dados fica à vista, numa linha curta, com o número em negrito e o *Ver quais*;
  o porquê, no *Como é contado*. Ponto de atenção novo da Auditoria leva
  `curto` (a linha à vista) e `txt` (a explicação inteira). Teste que procura
  texto num *Como é contado* fechado usa `textContent` (o `innerText` não lê o
  fechado).
- Cada aba responde uma pergunta e não repete a outra (13/11/2026): a
  Programação, programei/executei/pendente/% (`IND.progFin`); o Avanço, a conta
  do backlog (`IND.movimento`); a Visão geral, a carteira de agora; os
  Indicadores, só o que nenhuma outra aba mostra. Número novo vai para a aba
  dele, não para três. **A Frotas começa pela Carteira por frota** (30/12/2026,
  a etapa 10; `#fr-carteira`, a conta `IND.carteiraPorFrota`): o que serve
  para decidir por frota, e a parada da preventiva do mês, que vem da fita
  (`paradaPorFrota` em `js/decisoes.js`, passada ao painel como `paradas`
  por `js/tela/os.js`) — só para quem lê a fita, nunca para a consulta. Os
  gráficos de antes ficam no "Mais análises" dela. **Cada gráfico numa aba só** (21/12/2026, a etapa 3 da
  auditoria, aprovada pelo Mateus): a *Evolução do backlog* e as *Novas e
  encerradas* moram na Visão geral, o *Programadas × executadas* na Programação,
  o *Backlog por frota* (`#fr-backlog`) na Frotas; o saldo vem embaixo das
  colunas das *Novas e encerradas* (o gráfico do saldo saiu); a aderência dos
  Indicadores (`#c-ader`) fica no "Mais análises" da Desempenho. Gráfico que já
  existe em outra aba não ganha cópia (nem no `REL`, o PDF): leva até a aba dele.
- **Uma palavra só para cada coisa** (21/12/2026, a etapa 3): *encerrada*
  (Término = Sim; nunca finalizada, fechada ou baixada), *aberta* (nunca "para
  fechar"), *não liberada* (a situação Pendente do Protheus; nunca "aguardando
  liberação"), *nova* (aberta no período; nunca "entraram"). *Executada* e
  *pendente* só na Programação (*não executada* com o período passado). Com
  número, `plural(n, 'não liberada', 'não liberadas')`. Ficam como são: a
  "semana fechada" (a semana), o "pendente" das Tratativas (o pedido) e a
  comparação de duas atualizações da Auditoria (o que entrou e saiu do export).
  Texto novo, PDF, CSV e Resumo seguem elas; identificador e classe de CSS não
  mudam.
- **A Programação começa pelos números** (21/12/2026, a etapa 3, aprovada pelo
  Mateus; desfaz a ordem de 19/11/2026): `#pg-topo` (os 4 números, com a barra
  e as notas), `#pg-seq` (o gráfico semana a semana), `#pg-exec` (o *Por
  executante*, fora do "Mais análises"), `#pg-prox`, `#pg-aprog` (etapa 4), as
  reprogramações e a lista (o plano de segunda, desligado, continua antes de
  tudo). O `REL` segue a ordem.
- **O A programar e a próxima semana por executante** (21/12/2026, a etapa 4,
  aprovada pelo Mateus; a programação continua no Protheus — o site só mostra o
  que falta decidir). `#pg-aprog`: das liberadas em aberto no export (sem o fim
  real lançado), as sem data programada, as com data do export em diante e sem
  executante e as com a última data programada antes do export
  (`IND.aProgramar`, com teste; os três não se cruzam). Não depende do período;
  as não liberadas ficam fora, contadas na nota (só se programa o que está
  liberado). Os números abrem a lista com os grupos `sub: 'aprog'` — o detalhe
  com nome de família traz os irmãos junto quando um está escolhido. No
  `#pg-prox`, a troca *Por dia · Por executante* (`pg.prox`): a tabela é a
  `IND.cargaPorExecutante` (cada OS para cada pessoa da STL, como a folha e o
  *Por executante*; as horas previstas da pessoa na OS, inteiras). O relatório
  captura sempre o gráfico por dia (`abrirTudo`, só durante a captura). Nada de
  programar, mudar data ou escrever no Protheus pelo site. Desde 30/12/2026 (a
  etapa 11), o `#pg-prox` começa por **esta semana, dia a dia** (a troca *Esta
  semana · Próxima semana*, `pg.semana`): as programadas da semana, cada uma
  uma vez no dia dela (`IND.semanaDiaADia`, sobre o `programacaoDoPeriodo`), no
  `grafExec`; o que ficou para trás (de um dia antes do export, sem executar) à
  vista com o *Ver quais*. O relatório leva a próxima semana, como antes.
- **O Enviar só quando há o que mandar** (21/12/2026, a etapa 3;
  `prepararImagem` e `oQueMandar` em `painel.js`): gráfico (`.graf svg`), número
  (`.kpi`) ou números guardados (`data-dados`); sem nada, o botão fica escondido
  (abria um menu vazio). O `desenhar` passa por todos os cartões no fim: o
  cartão do molde fica, e o botão some e volta com o gráfico dele. Cartão novo
  com Enviar põe o conteúdo num desses três.
- CSV sai por `celulaCSV` (`js/texto.js`), que não deixa célula virar fórmula.
- Número escrito sobre o gráfico de linha leva `halo: true` no `txt` (o contorno da cor
  do fundo; 03/12/2026): a linha não risca o texto. Título de coluna das tabelas de
  números (`.bt-cab`) em caixa normal: em maiúsculas espaçadas ele vazava da coluna.
  Texto que precisa da fonte do site dentro de algo em outra fonte usa
  `var(--fonte-texto)` (definida no `body`, passa para a área isolada).
- O `append`/`replaceChildren` do navegador escreve na tela o `null` (e o
  `false`) que recebe — a dica dos gráficos terminava em "null" (01/12/2026). O
  `el()` pula os nulos dos filhos; na chamada do navegador, o condicional vai
  espalhado: `...(cond ? [x] : [])`. O `testes/rodar.js` acusa.
- **O painel no padrão do site** (08/12/2026, pedido do Mateus: o jeito da
  Avaliação, "com artes e animações"). Rótulo em letra normal — nada de
  `text-transform: uppercase` no `css/os.css`, nem na imagem (`quadros`, as
  contas). Número dentro de cartão é quadro cinza (`.cartao .kpi`); solto na
  página, cartão. A frase do resumo (`#veredito`) é `.ver-ic` + `.ver-txt` com o
  começo em `<b>`; o texto continua "✓ Evoluindo: …" (o teste lê). O `#sub` é
  em duas linhas (`.sub-linha`, `.sub-resto`), com o mesmo texto de antes.
  Estado vazio leva `.vazio-arte` (o `vazio()` já põe; `arte-ok`, `arte-caixa`);
  a porta escolhe o desenho pelo título (`ARTE` em `js/tela/os.js`); o
  esqueleto do carregamento está no molde (`index.html`, `.esqueleto`).
- **O movimento** (08/12/2026; `animarEntrada`, `pararEntrada` e
  `contarNumeros` em `painel.js`): só na entrada de uma aba (a chave é a aba e,
  na Carteira, a visão) e ao abrir um recolhido. O `desenhar()` que não troca de
  aba tira o `.entra` — filtrar, buscar, redimensionar ou chegar pedido da fita
  redesenha parado. Enquanto as imagens se montam (`capturando`, no
  `capturarJa`), nada começa: a imagem sairia com a barra pela metade. O
  número que conta é desenho (`data-conta`, pintado pelo CSS por cima); o texto
  do `.val` é sempre o de verdade — nunca contar mexendo no texto. Tudo dentro
  de `@media (prefers-reduced-motion: no-preference)`. Gráfico novo: as barras
  em `g.col > path` (crescem da base do gráfico, `--base`, que o painel mede;
  deitadas, com `class="horiz"` no svg), a linha com `class="linha"` e
  `pathLength="1"`, a área com `class="area"`. Animação nova não usa
  `opacity` nem `stroke-dasharray` fora do `.entra`: o `pintarSVG` lê os dois.
  Revisado em 14/12/2026 (velocidade e previsibilidade): a aba entra em cerca de
  meio segundo, nada se mexe sem parar (só o brilho do esqueleto, enquanto
  abre) e nada gira. Não acrescentar movimento novo sem pedido. Desde 30/12/2026 (a etapa 13, pedida no plano), quatro
  curtas, de 0,18 s, com o `MOV` e fora do `capturando`: o recolhido desliza
  (`deslizar`, `deslizarDetalhes`; só a altura), o traço da aba corre
  (`correrLinha`), o número que mudou no redesenho da mesma aba conta do valor
  de antes (`contarDeAntes`; o resto do redesenho continua parado) e a tela do
  site entra (`entrarTela`, `.tela-entra`; a OS Makro fica com a dela).
  Recolhido novo abre e fecha pelo `deslizar`.
- **Mais rápido** (30/12/2026, a etapa 14; o LEIAME tem as medidas): o painel guarda o que contou e mediu — a conta da
  programação, a do backlog e a dos Indicadores de cada período por lista (`contaProg`, `movimentoDe`,
  `indicadoresDe`, e o "quais OS" pelo `soQuais`; conta nova por período usa o `guardarConta` e só lê o guardado), o recorte pela assinatura dos filtros (`semSituacao`, `assinaturaFiltros`: filtro novo que mude o
  recorte entra na assinatura), a largura dos textos dos gráficos (`medidor`; gráfico com outra fonte não usa ele), as
  datas convertidas (`indicadores.js`) e as datas que programam cada OS (`fixarDatasProgramadas`: as OS do pacote não
  mudam depois de montadas). As listas do recorte nunca se ordenam no lugar (`[...l].sort`). A ordem em português é o
  `PT` ou o `PT_NUM` (o `Intl.Collator` feito uma vez), nunca o `localeCompare` com as opções. No `desenharJa`, as abas
  se arrumam antes de a seção nova aparecer; no `animarEntrada`, as medidas vêm antes das escritas. O `painel.js` não
  foi dividido (a medida não justificou o risco).
- **A versão nova do site** (09/12/2026, `js/app.js`): além da troca de tela, o
  site confere o `sw.js` a cada 5 minutos (aba à vista) e quando a aba volta a
  ficar à vista (`conferirVersao`, no máximo uma vez por minuto). O service
  worker novo assume a página (`controllerchange`) e a faixa do alto avisa
  ("Saiu uma versão nova do site", botão *Atualizar agora*) — nunca recarregar
  sozinho com a pessoa na tela. Publicou e a pessoa diz que não mudou: o
  primeiro suspeito é a página aberta de antes; peça para atualizar pela faixa
  (ou recarregar) antes de procurar defeito.
- **Teclado e rolagem** (16/12/2026, o Mateus achou defeitos nas duas coisas; o LEIAME conta o que a sonda
  achou). A caixa (`caixa()` em `js/ui.js`) prende o Tab, o Esc fecha só a de cima, o foco volta para quem abriu e a
  página de trás fica parada (`html.travado`, com o lugar da barra de rolagem guardado); no toque, a caixa não põe o
  cursor no campo de digitar (o teclado abria junto). Redesenho que esvazia a área e mede no meio (gráfico) segura a
  altura e devolve a rolagem — como o `pintar` da Avaliação e o `desenhar` do painel de OS; lista que encolhe com a
  busca usa o `semPular` (`js/ui.js`). Trocar de aba ou de tela continua indo para o alto. O `html` tem
  `scroll-padding-top` (o topo preso) e, no celular, `scroll-padding-bottom` (a barra de baixo); barra nova presa no
  alto pede `scroll-margin-top` no que fica embaixo dela (a tabela e o dia já têm; o painel mede a barra de filtros,
  `--alto-barra`). Na tela de toque os campos têm 16px (o zoom do iPhone). Classe do esqueleto do painel (`.esq`) só
  vale dentro do `.esqueleto` (`:where`): a coluna Frota das tabelas também é `.esq`. Teste com o celular do
  Playwright não é aparelho de verdade (o teclado de verdade encolhe só a parte visível): não dizer que foi validado
  no aparelho.
- **As abas da Avaliação** (14/12/2026, `js/tela/avaliacao.js`): no padrão de
  abas acessíveis — os botões são criados uma vez (`botaoAba`), um painel por
  aba (`paineis`, `#av-painel-<id>`, ligados por `aria-controls` e
  `aria-labelledby`), `tabindex` 0 só na aberta, e as setas, Home e End abrem a
  aba (o foco vai junto). O `pintar()` só muda o estado e enche o painel da aba
  aberta. Campo que é refeito no redesenho e precisa manter o foco leva
  `data-foco` (a busca de *Todos os atrasos*). Aba nova entra em `ABAS`.
- **Toque no site** (14/12/2026, fim do `css/mkt.css`): alvo de 40 px em
  `@media (pointer: coarse)` — o topo, o período e o tipo da Avaliação, os
  botões mini dela, e o X e o pé das caixas. Caixa nova: `max-height` com `dvh`
  depois do `vh`. Medir toque no Playwright antes de foto de página inteira
  (ela desliga o toque); para fotografar com o toque, a janela do tamanho da
  página em vez do `fullPage`.
- **A revisão visual** (16/12/2026, pedido do Mateus: "menos poluição visual";
  o LEIAME conta). As cores e as medidas moram no alto do `css/mkt.css`, o claro
  num `:root[data-tema="claro"]` só: cor ou medida nova usa um nome de lá
  (`--ok`, `--hoje`, `--vencida`, `--andando` são sucesso, atenção, erro e
  informação; `--p1` a `--p3`; `--alt-controle` 36, `--alt-compacto` 28,
  `--alt-toque` 40; `--largura-max`), nunca um código solto nem outro bloco do
  claro por cima. Texto passa de 4,5:1 em toda superfície (o vermelho do texto é
  #D10028; o #E4002A fica no logo e nas marcas dos gráficos; no escuro, o azul é
  dois desde 30/12/2026: o `--marca` no texto e nos traços, o `--marca-cheia` no
  fundo com texto branco). Desde 30/12/2026 (a etapa 12) o `rodar.js` mede, nos
  dois temas: o texto das situações (`--ok`, `--vencida`, `--hoje`, `--andando`,
  `--p1` a `--p3`) passa de 4,5:1 em toda superfície; o que só é ponto (`--dot`:
  `--ok-tarde`, `--programada`, `--carteira`, `--cancelada`), de 3:1; a letra
  branca vai no fundo cheio (`--marca-cheia`, `--ok-cheia`, `--vencida-cheia`),
  nunca no `--ok` ou no `--vencida`. O número dentro da barra do painel vai na
  tinta da cor dela (`--<cor>-n` no `css/os.css`, a que mais contrasta das duas;
  `tintaDe` no `painel.js`, que só aponta para a variável): cor de dado nova
  ganha a tinta dela, ou o teste falha. A conta é a `js/cores.js`. O botão
  principal é um só, no site e no painel: o azul cheio com a letra branca. Na tela de toque
  todo alvo tem 40 px (o bloco dos controles no fim do `css/mkt.css`). Lista
  nova se arruma pela largura dela (`@container`), não da janela. O painel de OS
  vira imagem com o papel branco (`data-captura`, que o `temaClaro` de
  `js/tela/os.js` põe) e com o "Mais análises" aberto (`abrirTudo` no
  `pintarMais`, só durante a captura; depois cada seção volta a como a pessoa
  deixou): cartão numa seção fechada também sai no PDF. A faixa das folhas
  do painel é a `FAIXA_PDF` (clara, texto azul-marinho): folha nova usa ela.
