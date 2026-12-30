// O painel de OS do Protheus (STJ + STL), dentro do site (05/11/2026).
//
// Era um artefato à parte, atualizado pelo Claude todo dia; veio para cá para
// ficar junto das movimentações e preventivas, com o mesmo acesso — e só para
// quem tem a marca `os_makro` (sql/04_painel_os.sql). Os dados não moram aqui:
// chegam de js/os/inicio.js, que os busca no bucket privado do Supabase.
//
// O desenho é o mesmo do artefato v9 (aba Programação, Não liberadas, quem
// aponta mão de obra, a carteira para imprimir…): o código veio inteiro, e as
// únicas trocas foram de onde vêm os dados, como se baixa um arquivo e de onde
// carrega o gerador de PDF.
//
// `d3` é o global de vendor/d3.min.js (carregado pela os.html).

import { celulaCSV } from "../texto.js";
import * as IND from "./indicadores.js";
import * as TR from "./tratativas.js";
import * as RPm from "./reprogramacoes.js";
import { rotuloDaVersao } from "./publicar.js";

/** Desenha o painel com os dados `D` (o bloco que js/os/montar.js monta).
 *  `baixar`: { save({ filename, data }) }, o download do navegador.
 *  `raiz`: onde o painel mora — a área isolada da tela OS Makro do site (js/tela/os.js), com o molde dele.
 *  `aba`: a aba para abrir; `aoTrocarAba(aba)`: avisa o site, que põe a aba no endereço.
 *  Devolve `{ parar }`: desliga o que o painel ouve na janela, para a tela sair limpa. */
export function iniciarPainel(D, { baixar, raiz = document, aba = '', aoTrocarAba = null, meta = null, fontes = null, temaClaro = null, trat = null, paradas = null } = {}) {
  const $ = (s) => raiz.querySelector(s);
  // o que o painel ouve fora dele (janela, documento) sai junto quando a tela fecha
  const fim = new AbortController();
  const ouvir = (alvo, ev, fn, opcoes = {}) => alvo.addEventListener(ev, fn, { ...opcoes, signal: fim.signal });
  // o elemento de verdade sob o clique, mesmo de fora da área isolada
  const alvoDe = (e) => (e.composedPath ? e.composedPath()[0] : e.target);
  const focado = () => (raiz.activeElement !== undefined ? raiz.activeElement : document.activeElement);
  const nf = new Intl.NumberFormat('pt-BR');
  const nh = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  const pc = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });
  const br = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');
  const dm = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') { if (v != null && v !== false) e.className = v; } else if (k === 'text') e.textContent = v; else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos.flat()) if (f != null && f !== false) e.append(f);
    return e;
  };
  const plural = (n, um, varios) => `${nf.format(n)} ${n === 1 ? um : varios}`;

  // ── "Mais análises" (13/11/2026) ──
  // O secundário de cada aba (o que se repete em outra aba, ou o detalhe) fica fechado, e à vista só o essencial.
  // Fechado, os cartões continuam montados (sem altura e invisíveis): os gráficos têm a largura certa, e o
  // relatório e as imagens saem iguais. Abrir vale até sair do painel.
  const MAIS = {};
  function ligarMais(caixa) {
    const chave = caixa.dataset.mais, bt = caixa.querySelector(':scope > .mais-bt');
    const pintarMais = () => {
      // (03/12/2026) conta na hora: na aba Desempenho, os cartões dos indicadores entram no recolhido do avanço depois
      const n = caixa.querySelectorAll(':scope > .mais-corpo > .cartao').length;
      // (16/12/2026) enquanto as imagens se montam (o relatório, a imagem para o celular), tudo aberto: fechado, o cartão
      // fica invisível (visibility: hidden) e o pintarSVG pula o que é invisível — o gráfico saía vazio no PDF. Só no laço
      // da captura (`abrirTudo`), não no desenho que devolve a tela como estava: o que a pessoa tinha fechado volta fechado
      const aberto = !!MAIS[chave] || abrirTudo;
      caixa.classList.toggle('aberto', aberto);
      bt.setAttribute('aria-expanded', String(aberto));
      bt.replaceChildren(el('span', { text: aberto ? caixa.dataset.fechar || 'Menos análises' : caixa.dataset.abrir || `Mais análises (${n})` }),
        el('span', { class: 'seta', 'aria-hidden': 'true', text: aberto ? '▲' : '▼' }));
    };
    caixa.pintarMais = pintarMais;
    if (!caixa.dataset.ligado) {
      caixa.dataset.ligado = '1';
      // (30/12/2026, a etapa 13) abrir e fechar desliza (deslizar), em vez de pular
      bt.addEventListener('click', () => {
        MAIS[chave] = !MAIS[chave];
        deslizar(caixa.querySelector(':scope > .mais-corpo'), () => caixa.pintarMais());
        if (MAIS[chave]) animarEntrada([caixa.querySelector(':scope > .mais-corpo')]);
      });
    }
    pintarMais();
  }
  // ── o celular (29/12/2026, pedido do Mateus: "celular tem que ser mais fácil e mais simples; no PC, todas as
  // informações") ──
  // No celular (a tela até 640 px, a mesma conta do css/os.css), cada aba abre com o essencial à vista, e os cartões da
  // CEL_FECHA ficam fechados no título — uma linha, que abre (e fecha) com um toque. Nada sai: fechado, o cartão continua
  // montado, sem altura e invisível como o "Mais análises" (os gráficos ficam com a largura certa), e o relatório e as
  // imagens saem com tudo aberto (abrirTudo). O que já está num "Mais análises" fica como está. No tablet e no computador,
  // tudo aberto como antes. Abrir vale até sair do painel. Cartão novo que é detalhe da aba: o id dele entra aqui.
  const CEL = typeof matchMedia === 'function' ? matchMedia('(max-width: 640px)') : { matches: false };
  const CEL_FECHA = new Set(['c-fluxo', 'c-idade', 'pg-exec', 'pg-prox', 'pg-aprog', 'pg-reprog', 'c-exec-num',
    'c-ind-kpis', 'av-progressao', 'c-tempo', 'av-conferencia', 'aud-stj', 'aud-funil', 'aud-filiais', 'aud-dtorig', 'aud-comparar', 'aud-historico']);
  const CEL_ABERTO = {}, BT_ABERTO = {};
  /** Fecha (ou abre) no celular os cartões da CEL_FECHA que estão nas caixas dadas; fora do celular, desfaz. */
  function arrumarCelular(caixas) {
    const cel = CEL.matches && !abrirTudo;
    for (const cx of caixas) {
      if (!cx) continue;
      for (const c of cx.querySelectorAll('.cartao[id]')) {
        let bt = c.querySelector(':scope > .cel-bt');
        if (!(cel && CEL_FECHA.has(c.id) && !c.closest('.mais-analises'))) {
          if (bt) bt.remove();
          c.classList.remove('cel-recolhe', 'cel-fechado');
          continue;
        }
        if (!bt) {
          bt = el('button', { type: 'button', class: 'cel-bt', on: { click: () => {
            CEL_ABERTO[c.id] = !CEL_ABERTO[c.id];
            deslizar(c, () => pintarCel(c, bt));
            if (CEL_ABERTO[c.id]) animarEntrada([c]);
          } } });
          c.prepend(bt);
        }
        c.classList.add('cel-recolhe');
        pintarCel(c, bt);
      }
    }
  }
  function pintarCel(c, bt) {
    const aberto = !!CEL_ABERTO[c.id], h2 = c.querySelector(':scope > .cab h2');
    c.classList.toggle('cel-fechado', !aberto);
    bt.setAttribute('aria-expanded', String(aberto));
    bt.setAttribute('aria-label', h2 ? h2.textContent.trim() : 'Detalhe');
  }
  /** Quantas OS a lista mostra de cada vez: no celular, 30 (a lista é de cartões, um embaixo do outro); no computador, 100. */
  const PASSO = () => (CEL.matches ? 30 : 100);

  // (13/11/2026) o mesmo recolhido serve para o que abre pelo clique: a lista das OS, os detalhes da análise
  function maisAnalises(chave, ...cartoes) { return recolhido(chave, {}, ...cartoes); }
  function recolhido(chave, { abrir = '', fechar = '' }, ...cartoes) {
    const caixa = el('section', { class: 'mais-analises', 'data-mais': chave, 'data-abrir': abrir || null, 'data-fechar': fechar || null },
      el('button', { type: 'button', class: 'mais-bt', 'aria-controls': 'mais-' + chave }),
      el('div', { class: 'grade mais-corpo', id: 'mais-' + chave }, cartoes));
    ligarMais(caixa);
    return caixa;
  }

  // ── as cores: um sentido para cada uma ──
  const COR = { A: 'var(--liberada)', P: 'var(--pendente)', F: 'var(--finalizada)', criadas: 'var(--liberada)', prog: 'var(--prog)', nprog: 'var(--nprog)',
    ctx: 'var(--ctx)', alerta: 'var(--alerta)' };
  const SIT = { A: 'Liberada', P: 'Não liberada', F: 'Encerrada' };
  const CLASSE = { P: 'Programada', N: 'Não programada', O: 'Outra categoria', S: 'Sem categoria' };
  const COR_CLASSE = { P: COR.prog, N: COR.nprog, O: COR.ctx, S: COR.ctx };
  const GRUPO = { I: 'Equipe interna', T: 'Terceirizada', S: 'Sem executante' };
  const FAIXAS = ['Até 30 dias', '31 a 60 dias', '61 a 90 dias', 'Mais de 90 dias'];
  // (01/12/2026) as faixas empilhadas na idade da carteira por frota (o gráfico da planilha dos colegas), da mais
  // antiga — em vermelho, como a de mais de 90 dias no resto do painel — à mais nova, com o azul do escuro ao claro
  // (os vizinhos medidos para daltonismo, no claro e no escuro); `tinta`: a cor do número dentro da barra
  const FAIXAS_IDADE = [{ k: 'f3', nome: FAIXAS[3], cor: COR.alerta }, { k: 'f2', nome: FAIXAS[2], cor: 'var(--idade2)' },
    { k: 'f1', nome: FAIXAS[1], cor: 'var(--idade1)' }, { k: 'f0', nome: FAIXAS[0], cor: 'var(--idade0)' }];
  // (30/12/2026, a etapa 12) o número dentro da barra vai na tinta da cor dela (--<cor>-n, no css/os.css: a branca ou a
  // escura, a que mais contrasta, em cada tema — o testes/rodar.js mede com o js/cores.js). Do CSS, e não de uma conta na
  // hora: a troca de tema e a imagem do relatório (que sai no claro) pegam a certa sem redesenhar
  const tintaDe = (cor) => { const m = /^var\(--([\w-]+)\)$/.exec(String(cor)); return m ? `var(--${m[1]}-n, #ffffff)` : '#ffffff'; };
  const TERCEIRO = 'Terceiro';
  const CATS = D.cats || [], CLS = D.classe || [];

  // ── as OS ──
  // (30/12/2026, a etapa 14) a ordem alfabética do português, com os números em ordem de número (F-2 antes de F-10): um
  // comparador só, feito uma vez — o localeCompare com as opções faz um a cada comparação, e a tabela de OS ordena
  // milhares delas a cada desenho. A ordem é a mesma (o localeCompare com 'pt' e as opções é este comparador).
  const PT_NUM = new Intl.Collator('pt', { numeric: true }).compare, PT = new Intl.Collator('pt').compare;
  const DIA = 864e5;
  const ref = Date.parse(D.base + 'T00:00:00Z');
  const t = (iso) => Date.parse(iso + 'T00:00:00Z');
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const segundaDe = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * DIA;
  const semanaISO = (ms) => { const qui = new Date(segundaDe(ms) + 3 * DIA); return 1 + Math.floor((qui - Date.UTC(qui.getUTCFullYear(), 0, 1)) / DIA / 7); };
  // (19/11/2026, pedido do Mateus) O plano de segunda (o cartão da aderência pela cópia do painel de segunda) fica fora da
  // tela: na segunda de manhã o Protheus ainda não tem a programação da semana — ela entra pela STL durante a semana — e o
  // número saía ruim (1 no plano da semana 47). A Programação, a Visão geral e os Indicadores contam semana a semana pela
  // data de hoje (IND.progFin). As contas do plano de segunda continuam aqui: com a programação no Protheus até segunda, é
  // ligar de novo.
  const MOSTRAR_PLANO_DE_SEGUNDA = false;
  const OS_TUDO = D.os.map((a, i) => ({ i, os: a[0], filial: a[1], frota: a[2], equip: D.equip[a[3]] || '', servico: a[4], abertura: a[5], sit: a[6], fim: a[7],
    tipo: a[8] === 'P' ? 'Preventiva' : 'Corretiva', tercSTJ: a[9] === 'S', cat: CATS[a[10]] || 'Sem categoria', classe: CLS[a[10]] || 'S', liberada: a[11] || '',
    obs: a[12] || '', servCod: a[13] || '', contador: a[14] || '', ccusto: a[15] || '', inicioMan: a[16] || '', tercSTL: a[17] === 'S',
    espTxt: a[18] || '', espList: a[18] ? a[18].split('; ') : [], progEm: a[19] || '', abertaPor: a[20] || '', origemHist: a[21] === 'H', fimReal: a[22] || '', quem: [] }));
  for (const [nome, l] of Object.entries(D.exec)) for (const [i, h, hp, prev, real] of l) OS_TUDO[i].quem.push({ nome, h: h || 0, hp: hp || 0, prev: prev || '', real: real || '' });
  for (const o of OS_TUDO) {
    o.quem.sort((a, b) => PT(a.nome, b.nome));
    o.pessoas = o.quem.filter((q) => q.nome !== TERCEIRO);
    // terceirizada: a STJ marca Terceiro, a mão de obra é "Terceiro", ou a STL tem o insumo Terceiro (revisão de 03/11)
    o.grupo = o.tercSTJ || o.tercSTL || o.quem.some((q) => q.nome === TERCEIRO) ? 'T' : o.pessoas.length ? 'I' : 'S';
    o.horas = Math.round(o.quem.reduce((s, q) => s + q.h, 0) * 10) / 10;
    o.hPrev = Math.round(o.quem.reduce((s, q) => s + q.hp, 0) * 10) / 10;
    // (19/11/2026) as datas previstas (PLAN) da STL, de cada pessoa: também programam a OS (IND.programadaEntre)
    o.prevs = [...new Set(o.quem.map((q) => q.prev).filter(Boolean))];
    // a data prevista: a mais cedo da mão de obra prevista na STL; nas para fechar, se já passou
    o.prev = o.quem.reduce((m, q) => (q.prev && (!m || q.prev < m) ? q.prev : m), '');
    o.prevEstado = o.sit === 'F' ? '' : !o.prev ? 'sem' : o.prev < D.base ? 'vencida' : 'futura';
    // aberta: há quantos dias; finalizada: quantos dias levou. A OS aberta no Protheus depois de o serviço
    // acabar (o fim antes da abertura: 1.826 em 03/11) conta do início real da manutenção — antes dava 0 dia
    o.lancDepois = o.sit === 'F' && o.fim && o.abertura && o.fim < o.abertura ? Math.round((t(o.abertura) - t(o.fim)) / DIA) : 0;
    const desde = o.lancDepois && o.inicioMan && o.inicioMan <= o.fim ? o.inicioMan : o.abertura;
    o.dias = desde ? Math.max(0, Math.round(((o.sit === 'F' ? t(o.fim) : ref) - t(desde)) / DIA)) : null;
    o.faixa = o.sit === 'F' || o.dias == null ? -1 : o.dias <= 30 ? 0 : o.dias <= 60 ? 1 : o.dias <= 90 ? 2 : 3;
    o.quemTxt = o.grupo === 'T' ? 'Terceirizada' : o.pessoas.map((q) => q.nome).join(', ') || 'Sem executante';
    o.k = IND.chaveOS(o.filial, o.os);
    o.busca = norm([o.os, o.frota, o.servico, o.equip, o.cat, CLASSE[o.classe], o.tipo, o.quemTxt, o.obs, o.servCod, o.ccusto, o.espTxt, o.abertaPor, o.abertaPor.replace(/\D/g, '')].join(' '));
  }
  // (30/12/2026, a etapa 14) as datas que programam cada OS, contadas uma vez (as OS não mudam depois daqui)
  IND.fixarDatasProgramadas(OS_TUDO);
  // (02/12/2026, pedido do Mateus) as reprogramações: o histórico da data programada que vem no pacote (D.reprog,
  // gravado a cada atualização com o Protheus — js/os/reprogramacoes.js). Sem ele (o pacote de antes disso), nada.
  const HIST_RP = Array.isArray(D.reprog) ? D.reprog : null;
  // (02/12/2026, pedido do Mateus) as semanas congeladas: quem estava programado em cada semana fechada, guardado na
  // última atualização de dentro dela (IND.congeladasParaAVersaoNova, na publicação); as contas usam (IND.noPeriodo)
  const IC = IND.indiceCongelado(D.congeladas);
  const RP_DESDE = HIST_RP ? D.reprog_desde || '' : '';
  const RP_OS = RPm.porOS(HIST_RP);
  for (const o of OS_TUDO) {
    o.reprog = RP_OS.get(o.k) || null;
    o.nAdiada = o.reprog ? o.reprog.filter((e) => e.tipo === 'adiada').length : 0;
    o.trilhaRp = o.reprog ? RPm.trilha(o.reprog, dm) : '';
  }
  // (11/11/2026, pedido do Mateus) as preventivas (com Plano Manut. no Protheus) ficam fora da carteira: os números,
  // os gráficos e as listas da carteira são das corretivas; as preventivas têm a aba delas (OS preventivas)
  const OS = OS_TUDO.filter((o) => o.tipo !== 'Preventiva'), OS_PREV = OS_TUDO.filter((o) => o.tipo === 'Preventiva');
  const FROTAS = [...new Set([...D.frotas_lista, ...OS_TUDO.map((o) => o.frota)])].sort((a, b) => PT_NUM(a, b));
  const EQUIPS = [...new Set(OS_TUDO.map((o) => o.equip).filter(Boolean))].sort((a, b) => PT(a, b));
  const FILIAIS = [...new Set(OS_TUDO.map((o) => o.filial))].sort();
  // na lista do filtro, só nome de gente: a STL às vezes traz "-" no lugar do nome
  const NOMES = Object.keys(D.exec).filter((n) => n !== TERCEIRO && /[a-zà-ú]/i.test(n)).sort((a, b) => PT(a, b));
  const eqDe = new Map();
  for (const o of OS_TUDO) if (o.equip && !eqDe.has(o.frota)) eqDe.set(o.frota, o.equip);
  // os que o PCM acompanha de perto: vêm com os dados (a base histórica), não do código — o
  // repositório é público e nome de funcionário não entra nele. Sem a lista, o botão não aparece.
  const PRINCIPAIS = (D.principais || []).map((p) => NOMES.find((n) => norm(n).startsWith(norm(p)))).filter(Boolean);
  // quem ainda aponta (05/11/2026): o último dia em que a pessoa apontou mão de obra na STL inteira (em
  // qualquer OS, de qualquer filial — não só nas frotas do PCM). Sem apontar há mais de 60 dias, sai do
  // gráfico de mão de obra: pode ter saído ou mudado de área. Dá para ver todos no mesmo gráfico.
  const ULT = D.ult || null, DIAS_FORA = 60, CORTE = iso(ref - DIAS_FORA * DIA);
  const ultimoDe = (n) => (ULT && ULT[n] ? ULT[n][0] : '');
  const aponta = (n) => !ULT || n === TERCEIRO || ultimoDe(n) >= CORTE;
  const dma = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(2, 4) : '');
  const foraTxt = (n) => (ultimoDe(n) ? 'não aponta desde ' + dma(ultimoDe(n)) : 'sem apontamento na STL');
  // a OS da equipe em que ninguém mais aponta: na prática, está sem executante
  for (const o of OS_TUDO) o.soFora = !!ULT && o.grupo === 'I' && o.pessoas.every((q) => !aponta(q.nome));
  const primeiraAbertura = OS_TUDO.reduce((m, o) => (o.abertura && o.abertura < m ? o.abertura : m), D.base);

  // ── os períodos das finalizadas ──
  const anoBase = Number(D.base.slice(0, 4)), mesBase = Number(D.base.slice(5, 7));
  // o período (11/11/2026): um só para o painel inteiro. Cada número usa o evento dele dentro do período —
  // a entrada pela abertura, a saída pelo fim (js/os/indicadores.js), a programada pela data programada.
  // O que é situação de hoje (idade, executante, previsão) é sempre a do export.
  const agora0 = new Date(), hojeL = `${agora0.getFullYear()}-${String(agora0.getMonth() + 1).padStart(2, '0')}-${String(agora0.getDate()).padStart(2, '0')}`;
  const fimDoMes = (d) => iso(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0));
  const segBase = iso(segundaDe(ref));
  const mes1 = mesBase === 1 ? `${anoBase - 1}-12-01` : `${anoBase}-${String(mesBase - 1).padStart(2, '0')}-01`;
  const PERIODOS = [
    ['hoje', D.base === hojeL ? 'Hoje' : 'Dia do último export', D.base, D.base],
    ['7d', 'Últimos 7 dias', iso(ref - 6 * DIA)],
    ['30d', 'Últimos 30 dias', iso(ref - 29 * DIA)],
    ['semana', 'Semana atual', segBase, iso(t(segBase) + 6 * DIA)],
    ['mes', 'Mês atual', D.base.slice(0, 8) + '01', fimDoMes(D.base)],
    ['mes-1', 'Mês anterior', mes1, fimDoMes(mes1)],
    ['12s', 'Últimas 12 semanas', iso(segundaDe(ref) - 11 * 7 * DIA)],
    ['ano', 'Em ' + anoBase, anoBase + '-01-01'],
    ['ano-1', 'Em ' + (anoBase - 1), (anoBase - 1) + '-01-01', (anoBase - 1) + '-12-31'],
    ['tudo', 'Todo o histórico (desde ' + MES[Number(primeiraAbertura.slice(5, 7)) - 1] + '/' + primeiraAbertura.slice(2, 4) + ')', primeiraAbertura],
].map(([k, rot, desde, ate]) => ({ k, rot, desde, ate: ate || D.base }));

  // ── o estado ──
  // Os filtros se somam: dentro de um filtro vale qualquer um dos marcados (ou, com "Excluir as
  // marcadas", todos menos eles); entre filtros, todos ao mesmo tempo. Na barra, os quatro de todo dia:
  // Frota, Situação, Executante (com "Sem executante" no alto) e Programação; o resto em "Mais
  // filtros", à vista, em grupos (v6, 03/11/2026: o "+ Filtro" da v5 escondia os campos).
  const ABAS = ['geral', 'indicadores', 'programacao', 'avanco', 'pendentes', 'carteira', 'tratativas', 'preventivas', 'frotas', 'executantes', 'auditoria'];
  // (03/12/2026, escolha do Mateus no estudo das abas) o Avanço e os Indicadores numa aba só, a Desempenho, e as Não
  // liberadas e as OS preventivas como visões da Carteira. As seções (ABAS) continuam as mesmas, cada uma com a conta
  // dela — o relatório captura de cada uma —; muda o botão que as abre. `abaNav`: o botão aceso; `secoesDe`: as à vista.
  const VISOES = ['carteira', 'pendentes', 'preventivas'];
  const abaNav = (a) => (a === 'avanco' || a === 'indicadores' ? 'desempenho' : VISOES.includes(a) ? 'carteira' : a);
  const secoesDe = (a) => (a === 'desempenho' ? ['avanco', 'indicadores'] : a === 'carteira' ? [VISOES.includes(V.visao) ? V.visao : 'carteira'] : [a]);
  /** A aba pedida (no endereço, num link): as antigas vão para onde estão agora. */
  const abaPedida = (a) => (a === 'avanco' || a === 'indicadores' ? { aba: 'desempenho' } : a === 'pendentes' || a === 'preventivas' ? { aba: 'carteira', visao: a }
    : [...ABAS, 'desempenho'].includes(a) ? { aba: a } : { aba: 'geral' });
  const MULTI = ['frota', 'sit', 'prog', 'exec', 'esp', 'equip', 'serv', 'ccusto', 'filial', 'idade', 'prev', 'mesAb', 'mesFim', 'lanc'];
  const PRINC = ['frota', 'sit', 'exec', 'prog'];
  const GUARDA_MAIS = 'painel-os-mais-filtros';
  const lerMais = () => { try { return localStorage.getItem(GUARDA_MAIS) === '1'; } catch (e) { return false; } };
  const guardarMais = () => { try { localStorage.setItem(GUARDA_MAIS, V.mais ? '1' : '0'); } catch (e) { /* sem armazenamento */ } };
  const F = { periodo: 'semana', per: null, q: '', neg: new Set(), r: {} };
  for (const k of MULTI) F[k] = new Set();
  const V = { aba: ((x) => (x !== 'tratativas' || trat ? x : 'geral'))(abaPedida(aba).aba), visao: abaPedida(aba).visao || 'carteira', trat: { sit: 'pendente' }, ord: {}, cart: {}, execQuem: 'aponta', mais: lerMais(), frotaOrd: 'ab', tudo: {}, regras: false, serie: '', pg: { por: 'exec' }, aud: { dias: null, imp: null, a: '', b: '', res: null, cat: '', erro: '', dto: { estado: 'nada' } },
    av: { por: 'exec', lista: 'saiu' } };
  // ── o movimento (08/12/2026, pedido do Mateus: "animações mais legais") ──
  // Só na entrada de uma aba (e na primeira abertura) e ao abrir o "Mais análises": os cartões sobem um depois do
  // outro, os números contam, as barras crescem da base, as linhas se desenham e a rosca gira — o desenho é do
  // css/os.css, sob a classe .entra. Filtrar, buscar, redimensionar ou chegar pedido novo da fita redesenha parado.
  // Com "reduzir movimento" no aparelho, nada se mexe; e enquanto as imagens se montam (Relatório, Enviar), nada
  // começa. O número contando é um desenho por cima (data-conta): o texto do número é sempre o de verdade.
  const MOV = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: no-preference)') : { matches: false };
  let abaDesenhada = null, capturando = false, abrirTudo = false, tEntra = 0;
  // (30/12/2026, a etapa 13) o que está deslizando: o elemento → { a: a animação, ov: o overflow de antes, fechando }
  const DESLIZANDO = new Map(), MOLA_CURTA = 'cubic-bezier(.2, .7, .2, 1)';
  let corrida = null;   // o traço da aba correndo (correrLinha): { linha, para, a }
  // o período livre (09/11/2026): o começo e o fim escolhidos no calendário — ou andados pelas setas
  const periodo = () => (F.periodo === 'livre' && F.per
    ? { k: 'livre', rot: rotPeriodo(F.per.desde, F.per.ate), desde: F.per.desde, ate: F.per.ate }
    : PERIODOS.find((p) => p.k === F.periodo) || PERIODOS.find((p) => p.k === 'semana'));
  /** O período é um dia, uma semana (segunda a domingo) ou um mês inteiro? Senão, "". */
  const unidadeDe = (de, ate) => (de === ate ? 'dia' : new Date(t(de)).getUTCDay() === 1 && t(ate) - t(de) === 6 * DIA ? 'semana'
    : de.slice(8) === '01' && ate === fimDoMes(de) ? 'mes' : '');
  function rotPeriodo(de, ate) {
    const u = unidadeDe(de, ate);
    if (u === 'dia') return `${DIAS_LONGO[new Date(t(de)).getUTCDay()]}, ${br(de)}`;
    if (u === 'semana') return `Semana ${semanaISO(t(de))} · ${dm(de)} a ${dm(ate)}`;
    if (u === 'mes') { const m = Number(de.slice(5, 7)); return MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1) + ' de ' + de.slice(0, 4); }
    return `De ${br(de)} a ${br(ate)}`;
  }
  /** As setas: o período do mesmo tamanho antes ou depois (a semana, o mês ou o dia inteiro, se for um). */
  function periodoAndado(n) {
    const p = periodo(), u = unidadeDe(p.desde, p.ate);
    if (u === 'mes') { const de = andar('mes', p.desde, n); return { desde: de, ate: fimDoMes(de) }; }
    const dias = Math.round((t(p.ate) - t(p.desde)) / DIA) + 1;
    return { desde: iso(t(p.desde) + n * dias * DIA), ate: iso(t(p.ate) + n * dias * DIA) };
  }
  function andarPeriodo(n) {
    const x = periodoAndado(n);
    if (x.desde > D.base) return;
    aplicar(() => { F.periodo = 'livre'; F.per = x; });
  }
  const PREV = { vencida: 'Prevista e a data já passou', futura: 'Prevista de hoje em diante', sem: 'Sem data prevista na STL' };
  const SEM_EQUIP = 'Sem equipamento', SEM_CC = 'Sem centro de custo';
  const ordPt = PT_NUM;
  const mesRot = (m) => MESES[Number(m.slice(5, 7)) - 1] + ' de ' + m.slice(0, 4);
  const MESES_AB = [...new Set(OS_TUDO.map((o) => o.abertura.slice(0, 7)).filter(Boolean))].sort().reverse();
  const MESES_FIM = [...new Set(OS_TUDO.filter((o) => o.fim).map((o) => o.fim.slice(0, 7)))].sort().reverse();
  const SERVS = [...new Set(OS_TUDO.map((o) => o.servico).filter(Boolean))].sort(ordPt);
  const CCS = [...new Set(OS_TUDO.map((o) => o.ccusto || SEM_CC))].sort(ordPt);
  const ESPS = [...new Set(OS_TUDO.flatMap((o) => o.espList))].sort(ordPt);
  // os valores de cada OS em cada filtro
  const CHAVES = {
    frota: (o) => [o.frota], sit: (o) => [o.sit], prog: (o) => [o.classe, 'c:' + o.cat],
    // o executante: quem fecha (equipe interna, terceirizada ou sem executante) e cada pessoa
    exec: (o) => ['g:' + o.grupo, ...(o.soFora ? ['g:X'] : []), ...o.pessoas.map((q) => q.nome)], esp: (o) => o.espList, equip: (o) => [o.equip || SEM_EQUIP], serv: (o) => [o.servico],
    ccusto: (o) => [o.ccusto || SEM_CC], filial: (o) => [o.filial],
    idade: (o) => (o.faixa >= 0 ? [String(o.faixa)] : []), prev: (o) => (o.prevEstado ? [o.prevEstado] : []),
    mesAb: (o) => (o.abertura ? [o.abertura.slice(0, 7)] : []), mesFim: (o) => (o.fim ? [o.fim.slice(0, 7)] : []),
    lanc: (o) => (o.sit === 'F' ? [o.lancDepois ? 's' : 'n'] : []),
  };
  // `g`: o grupo no "+ Filtro"; a ordem aqui é a ordem lá
  const DEF = {
    frota: { rot: 'Frota', g: 'A frota', busca: true, ops: () => FROTAS.map((f) => ({ v: f, rot: f, sub: eqDe.get(f) || '' })) },
    equip: { rot: 'Equipamento', g: 'A frota', busca: true, ops: () => [...EQUIPS, ...(OS_TUDO.some((o) => !o.equip) ? [SEM_EQUIP] : [])].map((v) => ({ v, rot: v })) },
    sit: { rot: 'Situação', g: 'A OS', dica: 'vale para as listas; os números contam todas', ops: () => [['A', 'Aberta · liberada para execução'], ['P', 'Aberta · não liberada'], ['F', 'Encerrada']].map(([v, rot]) => ({ v, rot, cor: COR[v] })) },
    prog: { rot: 'Programação', g: 'A OS', busca: true, ops: () => [...['P', 'N', 'O', 'S'].map((c) => ({ v: c, rot: { P: 'Programadas', N: 'Não programadas', O: 'Outras categorias', S: 'Sem categoria' }[c], grupo: 'Programada ou não', cor: COR_CLASSE[c] })),
      ...CATS.map((c, i) => ({ v: 'c:' + c, rot: c, sub: CLASSE[CLS[i]], grupo: 'Uma categoria' }))] },
    serv: { rot: 'Serviço', g: 'A OS', busca: true, ops: () => SERVS.map((v) => ({ v, rot: v })) },
    idade: { rot: 'Idade', g: 'A OS', dica: 'só as abertas', ops: () => FAIXAS.map((f, i) => ({ v: String(i), rot: f })) },
    lanc: { rot: 'Lançada depois do serviço', g: 'A OS', dica: 'só as encerradas: o fim veio antes da abertura', ops: () => [{ v: 's', rot: 'Sim, aberta no Protheus depois do fim' }, { v: 'n', rot: 'Não' }] },
    filial: { rot: 'Filial', g: 'A OS', ops: () => FILIAIS.map((v) => ({ v, rot: v })) },
    ccusto: { rot: 'Centro de custo', g: 'A OS', busca: true, ops: () => CCS.map((v) => ({ v, rot: v })) },
    exec: { rot: 'Executante', g: 'Quem fecha', busca: true, ops: () => [
      ...[['S', 'Sem executante', 'ninguém na STL'], ['T', 'Terceirizada', 'terceiro na STJ ou na STL'], ['I', 'Equipe interna', 'qualquer pessoa da equipe']]
        .map(([v, rot, sub]) => ({ v: 'g:' + v, rot, sub, grupo: 'Quem fecha', cor: v === 'S' ? COR.alerta : null })),
      ...(ULT ? [{ v: 'g:X', rot: `Só com quem não aponta há ${DIAS_FORA} dias`, sub: 'ninguém da OS aparece na STL desde ' + dm(CORTE), grupo: 'Quem fecha', cor: COR.alerta }] : []),
      ...NOMES.filter(aponta).map((v) => ({ v, rot: v, grupo: ULT ? `Quem aponta (últimos ${DIAS_FORA} dias)` : 'Uma pessoa' })),
      ...NOMES.filter((n) => !aponta(n)).map((v) => ({ v, rot: v, sub: foraTxt(v), grupo: `Sem apontar há mais de ${DIAS_FORA} dias` }))] },
    esp: { rot: 'Especialidade prevista', g: 'Quem fecha', dica: 'na STL, ainda sem uma pessoa', ops: () => ESPS.map((v) => ({ v, rot: v })) },
    prev: { rot: 'Data prevista', g: 'Quem fecha', dica: 'da mão de obra na STL, nas abertas', ops: () => Object.entries(PREV).map(([v, rot]) => ({ v, rot })) },
    mesAb: { rot: 'Mês de abertura', g: 'Datas', busca: true, ops: () => MESES_AB.map((v) => ({ v, rot: mesRot(v) })) },
    mesFim: { rot: 'Mês do encerramento', g: 'Datas', busca: true, ops: () => MESES_FIM.map((v) => ({ v, rot: mesRot(v) })) },
  };
  // as faixas: de… até…, em data ou em número
  const FX = {
    ab: { rot: 'Aberta em', g: 'Datas', tipo: 'date', val: (o) => o.abertura },
    fimD: { rot: 'Encerrada em', g: 'Datas', tipo: 'date', dica: 'o dia; vale junto com o período da barra', val: (o) => o.fim },
    progD: { rot: 'Programada para', g: 'Datas', tipo: 'date', dica: 'a P. In. Man. da STJ ou, sem ela, a previsão da mão de obra na STL (a do dia da abertura só conta antes de 23/11/2026 ou na categoria Programada)', val: (o) => IND.dataProgramadaDe(o).data },
    lib: { rot: 'Liberada em', g: 'Datas', tipo: 'date', val: (o) => o.liberada },
    prevD: { rot: 'Prevista para', g: 'Datas', tipo: 'date', dica: 'a data da mão de obra na STL', val: (o) => o.prev },
    dias: { rot: 'Dias', g: 'Números', tipo: 'number', un: 'd', dica: 'há quantos dias está aberta, ou quanto levou', val: (o) => o.dias },
    horas: { rot: 'Horas apontadas', g: 'Números', tipo: 'number', un: 'h', val: (o) => o.horas },
    hPrev: { rot: 'Horas previstas', g: 'Números', tipo: 'number', un: 'h', val: (o) => o.hPrev },
  };
  for (const k of Object.keys(FX)) F.r[k] = { de: '', ate: '' };
  const CAMPOS = [...Object.keys(DEF), ...Object.keys(FX)];
  const defDe = (k) => DEF[k] || FX[k];
  const faixaAtiva = (k) => F.r[k].de !== '' || F.r[k].ate !== '';
  const ativo = (k) => (FX[k] ? faixaAtiva(k) : F[k].size > 0);
  const casa = (k, o) => !F[k].size || CHAVES[k](o).some((v) => F[k].has(v)) !== F.neg.has(k);
  const faixaOk = (k, o) => {
    if (!faixaAtiva(k)) return true;
    const r = F.r[k], v = FX[k].val(o);
    if (v == null || v === '') return false;
    if (FX[k].tipo === 'number') return (r.de === '' || v >= Number(r.de)) && (r.ate === '' || v <= Number(r.ate));
    return (!r.de || v >= r.de) && (!r.ate || v <= r.ate);
  };

  /** As OS que passam nos filtros. `sem`: um filtro que fica de fora (para contar as opções dele). */
  function recorte({ sem = '', lista = OS } = {}) {
    const p = periodo();
    const q = norm(F.q.trim());
    const fx = Object.keys(FX).filter((k) => k !== sem && faixaAtiva(k));
    const ok = (o) => MULTI.every((k) => k === sem || casa(k, o)) && fx.every((k) => faixaOk(k, o)) && (!q || o.busca.includes(q));
    const todas = lista.filter(ok);
    const base = todas.filter((o) => { if (o.sit !== 'F') return true; const sd = IND.saidaDe(o); return sd >= p.desde && sd <= p.ate; });
    return { p, todas, base, abertas: base.filter((o) => o.sit !== 'F'), fechadas: base.filter((o) => o.sit === 'F') };
  }
  // o recorte sem a Situação, que várias partes usam no mesmo desenho. (30/12/2026, a etapa 14) Guardado enquanto o
  // período, a busca e os filtros não mudam (a assinatura deles, conferida a cada pedido; as chaves dos filtros são das
  // OS, que não mudam): a troca de aba refazia o mesmo recorte a cada desenho, e as contas da programação de cada semana
  // em cima dele (contaProg)
  let cacheSemSit = null, assinaturaSemSit = '';
  const assinaturaFiltros = () => JSON.stringify([periodo(), F.q, MULTI.map((k) => [...F[k]]), [...F.neg], F.r]);
  const semSituacao = () => {
    const a = assinaturaFiltros();
    if (!cacheSemSit || a !== assinaturaSemSit) { cacheSemSit = recorte({ sem: 'sit' }); assinaturaSemSit = a; }
    return cacheSemSit;
  };
  const unicaFrota = () => (F.frota.size === 1 && !F.neg.has('frota') ? [...F.frota][0] : '');
  const zerarPaginas = () => { for (const k of Object.keys(V.cart)) V.cart[k].lim = PASSO(); };
  const so = (k, ...v) => { F[k] = new Set(v); F.neg.delete(k); };
  const alterna = (k, v) => { if (F[k].has(v)) F[k].delete(v); else F[k].add(v); };
  const escolhe = (k, v) => { if (F.neg.has(k)) { F.neg.delete(k); F[k].clear(); } alterna(k, v); };   // o clique num gráfico é sempre "é"
  const tirar = (k) => { if (FX[k]) F.r[k] = { de: '', ate: '' }; else { F[k].clear(); F.neg.delete(k); } };
  const limparTudo = () => { for (const k of MULTI) F[k].clear(); for (const k of Object.keys(FX)) F.r[k] = { de: '', ate: '' }; F.neg.clear(); F.q = ''; };
  function aplicar(fn, aba) { fn(); zerarPaginas(); fecharPop(true); if (aba) irPara(aba); else desenhar(); }

  // ── a barra de filtros ──
  const fPer = $('#f-periodo'), fQ = $('#f-q');
  fPer.addEventListener('click', () => alternarPop('periodo', fPer));
  const fAnt = $('#f-per-ant'), fProx = $('#f-per-prox');
  if (fAnt) fAnt.addEventListener('click', () => andarPeriodo(-1));
  if (fProx) fProx.addEventListener('click', () => andarPeriodo(1));
  function pintarPeriodo() {
    const p = periodo();
    $('#f-periodo-txt').textContent = p.k === 'livre' || p.k === 'tudo' ? p.rot : `${p.rot} · ${curtoPer(p)}`;
    fPer.setAttribute('aria-expanded', String(!!pop && pop.k === 'periodo'));
    fPer.classList.toggle('on', p.k !== 'semana');
    if (fProx) fProx.disabled = periodoAndado(1).desde > D.base;
  }
  let espera;
  fQ.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => { F.q = fQ.value; zerarPaginas(); desenhar(); }, 220); });
  const nomeDe = (k, v) => { const o = DEF[k].ops().find((x) => x.v === v); return o ? o.rot : v; };
  const fmtFx = (k, v) => (FX[k].tipo === 'date' ? br(v) : nh.format(Number(v)) + (FX[k].un ? ' ' + FX[k].un : ''));
  /** Os filtros ligados, em texto: "Executante: Sem executante · Frota: F-617". `sem`: um que fica de fora. */
  const filtrosTxt = (sem = '') => [
    ...MULTI.filter((k) => k !== sem && F[k].size).map((k) => DEF[k].rot + (F.neg.has(k) ? ' exceto ' : ': ') + [...F[k]].map((v) => nomeDe(k, v)).join(', ')),
    ...Object.keys(FX).filter(faixaAtiva).map((k) => FX[k].rot + ': ' + textoFaixa(k)), ...(F.q.trim() ? [`busca "${F.q.trim()}"`] : [])].join(' · ');
  const textoFaixa = (k) => { const r = F.r[k]; return r.de !== '' && r.ate !== '' ? (r.de === r.ate ? fmtFx(k, r.de) : `${fmtFx(k, r.de)} a ${fmtFx(k, r.ate)}`) : r.de !== '' ? 'a partir de ' + fmtFx(k, r.de) : 'até ' + fmtFx(k, r.ate); };
  function rotuloPill(k) {
    if (FX[k]) return faixaAtiva(k) ? FX[k].rot + ': ' + textoFaixa(k) : FX[k].rot;
    const s = F[k], neg = F.neg.has(k);
    if (!s.size) return DEF[k].rot;
    if (s.size === 1) return DEF[k].rot + (neg ? ' exceto ' : ': ') + nomeDe(k, [...s][0]);
    return `${DEF[k].rot}${neg ? ' exceto' : ''} · ${s.size}`;
  }
  // na barra, os quatro de todo dia; em "Mais filtros", o resto, à vista e em grupos
  const OUTROS = CAMPOS.filter((k) => !PRINC.includes(k));
  const pill = (k) => el('button', { type: 'button', class: 'pill' + (ativo(k) ? ' on' : '') + (F.neg.has(k) && ativo(k) ? ' neg' : ''), 'data-k': k,
    'aria-haspopup': 'true', 'aria-expanded': String(!!pop && pop.k === k), on: { click: (e) => alternarPop(k, e.currentTarget) } },
    el('span', { class: 'pill-rot', text: rotuloPill(k) }), el('span', { class: 'seta', 'aria-hidden': 'true', text: '▾' }));
  // (26/11/2026, pedido do Mateus: a barra estava complexa demais) uma linha: o período, a busca e "Filtros" — que abre
  // todos os filtros, os quatro de todo dia primeiro; o que estiver ligado aparece embaixo, numa etiqueta com ×
  const ICONE_FILTRO = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11M4.8 8h6.4M7 12.5h2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  function desenharPills() {
    pintarPeriodo();
    const nAtivos = CAMPOS.filter(ativo).length;
    const bt = el('button', { type: 'button', class: 'pill pill-mais' + (nAtivos ? ' on' : ''), 'aria-expanded': String(V.mais), 'aria-controls': 'mais-painel',
      title: V.mais ? 'Fechar os filtros' : 'Todos os filtros: frota, situação, executante, programação e os outros',
      on: { click: () => { V.mais = !V.mais; guardarMais(); fecharPop(true); desenharPills(); } } });
    bt.innerHTML = ICONE_FILTRO;
    bt.append(el('span', { class: 'pill-rot', text: 'Filtros' }), nAtivos ? el('span', { class: 'pill-n', text: nf.format(nAtivos) }) : '',
      el('span', { class: 'seta', 'aria-hidden': 'true', text: V.mais ? '▴' : '▾' }));
    $('#pills-multi').replaceChildren(bt);
    const painel = $('#mais-painel');
    painel.hidden = !V.mais;
    if (!V.mais) return;
    const grupos = [...new Set(OUTROS.map((k) => defDe(k).g))];
    painel.replaceChildren(el('div', { class: 'mais-grupo' }, el('span', { class: 'mais-tit', text: 'De todo dia' }), el('div', { class: 'mais-pills' }, ...PRINC.map(pill))),
      ...grupos.map((g) => el('div', { class: 'mais-grupo' }, el('span', { class: 'mais-tit', text: g }),
        el('div', { class: 'mais-pills' }, ...OUTROS.filter((k) => defDe(k).g === g).map(pill)))), guardadosLinha());
  }

  // a caixinha de cada filtro
  const popEl = $('#pop');
  let pop = null;
  function fecharPop(semDesenhar = false) { if (!pop) return; pop = null; popEl.hidden = true; if (!semDesenhar) desenharPills(); }
  function alternarPop(k, botao) { if (pop && pop.k === k) return fecharPop(); pop = { k, busca: '' }; montarPop(botao); desenharPills(); }
  function posicionar(botao) {
    const c = popEl.parentElement.getBoundingClientRect(), b = botao.getBoundingClientRect();
    popEl.style.left = Math.max(8, Math.min(b.left - c.left, c.width - popEl.offsetWidth - 8)) + 'px';
    popEl.style.top = b.bottom - c.top + 6 + 'px';
    // (24/11/2026) no tablet deitado o calendário passava do pé da tela (e a barra fica presa no alto): a caixa
    // cabe no que sobra abaixo do botão e rola por dentro
    popEl.style.maxHeight = Math.max(240, Math.floor(innerHeight - b.bottom - 16)) + 'px';
  }
  const mudou = () => { zerarPaginas(); desenhar(); if (pop && pop.lista) listarPop(); };
  const peDoPop = (limpar, ativoAgora) => el('div', { class: 'pop-pe' },
    el('button', { type: 'button', class: 'botao mini', text: 'Limpar', disabled: ativoAgora ? null : true, on: { click: limpar } }),
    el('button', { type: 'button', class: 'botao mini prim', text: 'Pronto', on: { click: () => fecharPop() } }));
  function montarPop(botao) {
    popEl.hidden = false;
    popEl.classList.toggle('pop-largo', pop.k === 'periodo');
    if (pop.k === 'periodo') montarPeriodo(); else if (FX[pop.k]) montarFaixa(pop.k); else montarMulti(pop.k);
    posicionar(botao);
  }

  // ── o calendário (09/11/2026): o dia, ou o começo e o fim, clicando ──
  // O primeiro clique marca o começo e o segundo o fim, na ordem que for; o mesmo dia duas vezes é um dia
  // só. Dois meses lado a lado no computador, um no celular. Teclado: as setas andam entre os dias,
  // PageUp/PageDown trocam de mês, Enter escolhe. O dia do export (a base) vem marcado.
  const SEMANA_CAL = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
  const somaMes = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
  const doisMeses = matchMedia('(min-width: 640px)');
  function calendario({ de = '', ate = '', max = '', aoEscolher }) {
    let ini = de, fim = ate, espera = '', sobre = '', foco = ate || de || D.base;
    let mes = '';
    const raiz = el('div', { class: 'cal', role: 'group', 'aria-label': 'Calendário' });
    const verMes = (dia) => { const m = dia.slice(0, 7), n = doisMeses.matches ? 2 : 1; if (!mes || m < mes || m > somaMes(mes, n - 1)) mes = somaMes(m, 1 - n); };
    const dica = el('p', { class: 'cal-dica', 'aria-live': 'polite' });
    function pintar() {
      const [x0, x1] = espera ? [espera, sobre || espera].sort() : [ini, fim];
      for (const b of raiz.querySelectorAll('.cal-dia')) {
        const d = b.dataset.dia;
        b.classList.toggle('ini', !!x0 && d === x0);
        b.classList.toggle('fim', !!x1 && d === x1);
        b.classList.toggle('meio', !!x0 && !!x1 && d > x0 && d < x1);
        b.setAttribute('aria-pressed', String(d === x0 || d === x1));
      }
      dica.textContent = espera ? `Começo: ${br(espera)} · agora clique no fim` : 'Clique no começo e depois no fim · o mesmo dia duas vezes é um dia só';
    }
    function mesEl(m) {
      const a = Number(m.slice(0, 4)), b = Number(m.slice(5, 7));
      const vazios = (new Date(Date.UTC(a, b - 1, 1)).getUTCDay() + 6) % 7, n = new Date(Date.UTC(a, b, 0)).getUTCDate();
      const dias = Array.from({ length: vazios }, () => el('span', { 'aria-hidden': 'true' }));
      for (let d = 1; d <= n; d++) {
        const dia = m + '-' + String(d).padStart(2, '0');
        dias.push(el('button', { type: 'button', class: 'cal-dia' + (dia === D.base ? ' hoje' : ''), 'data-dia': dia, tabindex: dia === foco ? '0' : '-1',
          disabled: max && dia > max ? true : null, 'aria-label': `${d} de ${MESES[b - 1]} de ${a}${dia === D.base ? ', o dia do Protheus' : ''}`, text: String(d) }));
      }
      return el('div', { class: 'cal-mes' }, el('div', { class: 'cal-nome', text: MESES[b - 1][0].toUpperCase() + MESES[b - 1].slice(1) + ' de ' + a }),
        el('div', { class: 'cal-grade' }, ...SEMANA_CAL.map((s) => el('span', { class: 'cal-sem', title: s, text: s[0].toUpperCase() })), ...dias));
    }
    function desenha(focar = false) {
      verMes(foco);
      const n = doisMeses.matches ? 2 : 1, ult = somaMes(mes, n - 1);
      raiz.replaceChildren(
        el('div', { class: 'cal-nav' },
          el('button', { type: 'button', class: 'cal-seta', 'aria-label': 'Mês anterior', text: '‹', on: { click: () => { mes = somaMes(mes, -1); foco = mes + '-01'; desenha(); } } }),
          el('button', { type: 'button', class: 'cal-seta', 'aria-label': 'Próximo mês', text: '›', disabled: max && somaMes(ult, 1) > max.slice(0, 7) ? true : null,
            on: { click: () => { mes = somaMes(mes, 1); foco = mes + '-01'; desenha(); } } })),
        el('div', { class: 'cal-meses' }, ...Array.from({ length: n }, (_, i) => mesEl(somaMes(mes, i)))), dica);
      pintar();
      if (focar) { const b = raiz.querySelector(`[data-dia="${foco}"]`); if (b) b.focus(); }
    }
    raiz.addEventListener('click', (e) => {
      const b = e.target.closest('.cal-dia');
      if (!b || b.disabled) return;
      foco = b.dataset.dia;
      for (const x of raiz.querySelectorAll('.cal-dia')) x.tabIndex = x === b ? 0 : -1;
      if (!espera) { espera = sobre = foco; pintar(); return; }
      [ini, fim] = [espera, foco].sort();
      espera = sobre = '';
      pintar();
      aoEscolher(ini, fim);
    });
    raiz.addEventListener('mouseover', (e) => { const b = e.target.closest('.cal-dia'); if (espera && b && !b.disabled && b.dataset.dia !== sobre) { sobre = b.dataset.dia; pintar(); } });
    raiz.addEventListener('keydown', (e) => {
      if (!e.target.classList.contains('cal-dia')) return;
      const passo = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      let novo = '';
      if (passo) novo = iso(t(foco) + passo * DIA);
      else if (e.key === 'PageUp' || e.key === 'PageDown') { const m = somaMes(foco.slice(0, 7), e.key === 'PageUp' ? -1 : 1); novo = m + foco.slice(7); if (novo.slice(0, 7) !== m) novo = iso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)); }
      else return;
      e.preventDefault();
      if (max && novo > max) novo = max;
      foco = novo;
      if (espera) sobre = novo;
      desenha(true);
    });
    desenha();
    return { no: raiz, marcar: (a, z) => { ini = a; fim = z; espera = sobre = ''; if (z || a) { foco = z || a; } desenha(); } };
  }

  // o período das finalizadas (09/11/2026): os prontos à esquerda, o calendário à direita
  const curtoPer = (x) => (x.desde === x.ate ? dma(x.desde) : `${dm(x.desde)}${x.desde.slice(0, 4) !== x.ate.slice(0, 4) ? '/' + x.desde.slice(2, 4) : ''} a ${dma(x.ate)}`);
  function montarPeriodo() {
    const p = periodo();
    const prontos = el('div', { class: 'per-prontos', role: 'group', 'aria-label': 'Períodos prontos' }, ...PERIODOS.map((x) =>
      el('button', { type: 'button', class: 'per-op', 'aria-pressed': String(p.k === x.k), on: { click: () => aplicar(() => { F.periodo = x.k; F.per = null; }) } },
        el('span', { text: x.rot }), el('small', { text: curtoPer(x) }))));
    const livre = (a, z) => { F.periodo = 'livre'; F.per = { desde: a, ate: z }; };
    const cal = calendario({ de: p.desde, ate: p.ate, max: D.base, aoEscolher: (a, z) => aplicar(() => livre(a, z)) });
    const campo = (rot, v) => el('input', { type: 'date', value: v > D.base ? D.base : v, max: D.base, 'aria-label': 'Período ' + rot });
    const de = campo('de', p.desde), ate = campo('até', p.ate);
    const digitou = () => {
      if (!de.value || !ate.value) return;
      const [a, z] = [de.value, ate.value].sort();
      livre(a, z > D.base ? D.base : z);
      cal.marcar(F.per.desde, F.per.ate);
      for (const b of prontos.children) b.setAttribute('aria-pressed', 'false');
      mudou();
      pintarPeriodo();
    };
    de.addEventListener('change', digitou); ate.addEventListener('change', digitou);
    popEl.replaceChildren(el('div', { class: 'pop-tit', text: 'Período · vale para todos os números: a nova pela abertura, a encerrada pelo fim, a programada pela data programada' }),
      el('div', { class: 'per-corpo' }, prontos,
        el('div', { class: 'per-cal' }, cal.no,
          el('div', { class: 'pop-datas' }, el('label', { class: 'campo' }, el('span', { text: 'De' }), de), el('label', { class: 'campo' }, el('span', { text: 'Até' }), ate)))));
    pop.lista = null;
    (prontos.querySelector('[aria-pressed="true"]') || prontos.firstElementChild).focus();
  }

  // um filtro de escolhas: busca, marcar quantas quiser, e "Excluir as marcadas" para o contrário
  function montarMulti(k) {
    const busca = DEF[k].busca ? el('input', { type: 'search', placeholder: k === 'frota' ? 'Digite a frota: 617, 96…' : 'Buscar', 'aria-label': 'Buscar em ' + DEF[k].rot, autocomplete: 'off' }) : null;
    pop.lista = el('div', { class: 'pop-lista', role: 'group', 'aria-label': DEF[k].rot });
    pop.pe = el('div', { class: 'pop-pe' });
    const cbN = el('input', { type: 'checkbox' });
    cbN.checked = F.neg.has(k);
    cbN.addEventListener('change', () => { if (cbN.checked) F.neg.add(k); else F.neg.delete(k); mudou(); });
    const excluir = el('label', { class: 'pop-excluir' }, cbN, el('span', {}, 'Excluir as marcadas', el('small', { text: 'mostra todas menos elas' })));
    if (busca) {
      busca.addEventListener('input', () => { if (!pop) return; pop.busca = busca.value; listarPop(); });
      // Enter marca as que aparecem (digitar 617 e Enter marca a F-617)
      busca.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); for (const o of pop.visiveis || []) F[k].add(o.v); busca.select(); mudou(); } });
    }
    popEl.replaceChildren(...[el('div', { class: 'pop-tit', text: DEF[k].rot + (DEF[k].dica ? ' · ' + DEF[k].dica : '') + ' · marque quantos quiser' }),
      busca, pop.lista, excluir, pop.pe].filter(Boolean));
    listarPop();
    if (busca) busca.focus();
  }

  // uma faixa: de… até…, com atalhos
  function montarFaixa(k) {
    const d = FX[k], num = d.tipo === 'number';
    const campo = (rot, v) => el('input', { type: d.tipo, value: v, 'aria-label': `${d.rot}: ${rot}`, step: num ? 'any' : null, min: num ? '0' : null, inputmode: num ? 'decimal' : null });
    const de = campo('de', F.r[k].de), ate = campo('até', F.r[k].ate);
    const cal = d.tipo === 'date' ? calendario({ de: F.r[k].de, ate: F.r[k].ate, aoEscolher: (a, z) => { de.value = a; ate.value = z; mudar(); } }) : null;
    const mudar = () => { F.r[k] = { de: de.value, ate: ate.value }; if (cal) cal.marcar(de.value, ate.value); mudou(); pe.replaceWith(pe = peDoPop(limpar, faixaAtiva(k))); };
    const limpar = () => { de.value = ''; ate.value = ''; mudar(); };
    de.addEventListener('change', mudar); ate.addEventListener('change', mudar);
    const atalho = (rot, a, b) => el('button', { type: 'button', class: 'botao mini', text: rot, on: { click: () => { de.value = a; ate.value = b; mudar(); } } });
    const ini = (n) => iso(ref - n * DIA);
    const atalhos = d.tipo === 'date'
      ? [atalho('Esta semana', iso(segundaDe(ref)), iso(segundaDe(ref) + 6 * DIA)), atalho('Últimos 7 dias', ini(6), D.base), atalho('Últimos 30 dias', ini(29), D.base), atalho('Este mês', D.base.slice(0, 8) + '01', D.base),
        atalho('Este ano', D.base.slice(0, 4) + '-01-01', D.base), ...(k === 'prevD' ? [atalho('Já passou', '', ini(1))] : [])]
      : k === 'dias' ? [atalho('Até 7', '0', '7'), atalho('Mais de 30', '31', ''), atalho('Mais de 60', '61', ''), atalho('Mais de 90', '91', '')]
        : [atalho('Sem horas', '0', '0'), atalho('Até 4 h', '0', '4'), atalho('Mais de 8 h', '8.1', ''), atalho('Mais de 24 h', '24.1', '')];
    let pe = peDoPop(limpar, faixaAtiva(k));
    popEl.classList.toggle('pop-largo', !!cal);
    popEl.replaceChildren(el('div', { class: 'pop-tit', text: d.rot + (d.dica ? ' · ' + d.dica : '') }), ...(cal ? [cal.no] : []),
      el('div', { class: 'pop-datas' }, el('label', { class: 'campo' }, el('span', { text: 'De' }), de), el('label', { class: 'campo' }, el('span', { text: 'Até' }), ate)),
      el('div', { class: 'pop-atalhos' }, ...atalhos), pe);
    pop.lista = null;
    de.focus();
  }
  function listarPop() {
    const k = pop.k;
    const R = recorte({ sem: k });
    const conta = new Map();
    for (const o of R.base) for (const v of CHAVES[k](o)) conta.set(v, (conta.get(v) || 0) + 1);
    const q = norm(pop.busca.trim());
    const num = q.replace(/^f-?/, '').replace(/^0+/, '');
    const ops = DEF[k].ops().filter((o) => !q || norm(o.rot + ' ' + (o.sub || '')).includes(q) || (k === 'frota' && num && norm(o.rot).replace(/^f-/, '').startsWith(num)));
    // a frota digita-se pelo número inteiro: "617" deixa a F-617 em primeiro
    if (k === 'frota' && num) ops.sort((a, b) => (norm(b.rot) === 'f-' + num) - (norm(a.rot) === 'f-' + num));
    pop.visiveis = k === 'frota' && num && ops.some((o) => norm(o.rot) === 'f-' + num) ? ops.filter((o) => norm(o.rot) === 'f-' + num) : ops;
    const filhos = [];
    let grupo = null;
    for (const o of ops.slice(0, 400)) {
      if (o.grupo && o.grupo !== grupo) { grupo = o.grupo; filhos.push(el('div', { class: 'pop-grupo', text: grupo })); }
      const n = conta.get(o.v) || 0;
      const cb = el('input', { type: 'checkbox' });
      cb.checked = F[k].has(o.v);
      cb.addEventListener('change', () => { alterna(k, o.v); mudou(); });
      filhos.push(el('label', { class: 'pop-op' + (n ? '' : ' zero') }, cb,
        el('span', {}, o.cor ? el('i', { class: 'ponto', style: `background:${o.cor};margin-right:6px` }) : null, o.rot, o.sub ? el('small', { text: o.sub }) : null),
        el('span', { class: 'c', text: nf.format(n) })));
    }
    if (ops.length > 400) filhos.push(el('div', { class: 'vazio', text: `E mais ${nf.format(ops.length - 400)} — digite para achar.` }));
    if (!ops.length) filhos.push(el('div', { class: 'vazio', text: 'Nada com esse texto.' }));
    const rolagem = pop.lista.scrollTop;
    pop.lista.replaceChildren(...filhos);
    pop.lista.scrollTop = rolagem;
    pop.pe.replaceChildren(
      q && ops.length ? el('button', { type: 'button', class: 'botao mini', text: `Marcar ${pop.visiveis.length === 1 ? 'esta' : 'as ' + nf.format(pop.visiveis.length)}`,
        on: { click: () => { for (const o of pop.visiveis) F[k].add(o.v); mudou(); } } }) : el('span', { class: 'nota', text: F[k].size ? `${nf.format(F[k].size)} marcada(s)` : 'Nenhuma marcada: valem todas' }),
      el('span', { class: 'acoes' },
        el('button', { type: 'button', class: 'botao mini', text: 'Limpar', disabled: F[k].size ? null : true, on: { click: () => { F[k].clear(); mudou(); } } }),
        el('button', { type: 'button', class: 'botao mini prim', text: 'Pronto', on: { click: () => fecharPop() } })));
  }
  ouvir(document, 'mousedown', (e) => { const a = alvoDe(e); if (pop && !popEl.contains(a) && !(a.closest && a.closest('.pill'))) fecharPop(); });
  ouvir(window, 'keydown', (e) => { if (e.key === 'Escape' && pop) fecharPop(); });

  // os filtros guardados: só neste navegador (o painel não grava nada em lugar nenhum)
  const GUARDA_F = 'painel-os-filtros-guardados-v1';
  const lerGuardados = () => { try { const l = JSON.parse(localStorage.getItem(GUARDA_F) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
  const gravarGuardados = (l) => { try { localStorage.setItem(GUARDA_F, JSON.stringify(l)); return true; } catch (e) { return false; } };
  const algumFiltro = () => CAMPOS.some(ativo) || !!F.q.trim();
  const fotoFiltros = () => ({ m: Object.fromEntries(MULTI.filter((k) => F[k].size).map((k) => [k, [...F[k]]])), neg: [...F.neg].filter((k) => F[k].size),
    r: Object.fromEntries(Object.keys(FX).filter(faixaAtiva).map((k) => [k, F.r[k]])), q: F.q, periodo: F.periodo, per: F.periodo === 'livre' ? F.per : null });
  function aplicarFoto(x) {
    limparTudo();
    for (const [k, l] of Object.entries(x.m || {})) if (MULTI.includes(k)) F[k] = new Set(l);
    for (const k of x.neg || []) if (MULTI.includes(k)) F.neg.add(k);
    for (const [k, r] of Object.entries(x.r || {})) if (FX[k]) F.r[k] = { de: r.de ?? '', ate: r.ate ?? '' };
    F.q = x.q || '';
    if (PERIODOS.some((p) => p.k === x.periodo)) { F.periodo = x.periodo; F.per = null; }
    else if (x.periodo === 'livre' && x.per && x.per.desde && x.per.ate) { F.periodo = 'livre'; F.per = { desde: x.per.desde, ate: x.per.ate }; }
  }
  function guardadosLinha() {
    const l = lerGuardados();
    const nome = el('input', { type: 'text', placeholder: 'Nome: ex. Abertas do Luiz', 'aria-label': 'Nome para guardar estes filtros', maxlength: '40' });
    const guardar = () => {
      const n = nome.value.trim() || 'Filtro ' + (l.length + 1);
      if (gravarGuardados([...l.filter((x) => x.nome !== n), { nome: n, f: fotoFiltros() }].slice(-12))) desenharPills();
    };
    nome.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); guardar(); } });
    return el('div', { class: 'mais-grupo' }, el('span', { class: 'mais-tit', text: 'Guardados' }),
      el('div', { class: 'mais-pills' }, ...l.map((x, i) => el('span', { class: 'chip guardado-chip' },
        el('button', { type: 'button', class: 'chip-ap', title: 'Aplicar estes filtros', text: x.nome, on: { click: () => aplicar(() => aplicarFoto(x.f)) } }),
        el('button', { type: 'button', 'aria-label': 'Apagar ' + x.nome, title: 'Apagar', text: '×', on: { click: () => { gravarGuardados(l.filter((_, j) => j !== i)); desenharPills(); } } }))),
        algumFiltro() ? el('span', { class: 'guardar' }, nome, el('button', { type: 'button', class: 'botao mini prim', text: 'Guardar estes filtros', on: { click: guardar } }))
          : el('span', { class: 'nota', text: l.length ? 'Toque num para aplicar.' : 'Monte os filtros e guarde aqui para usar de novo (fica só neste navegador).' })));
  }

  function desenharChips() {
    const c = [];
    const add = (rot, limpar, neg = false) => c.push(el('span', { class: 'chip' + (neg ? ' neg' : '') }, rot,
      el('button', { type: 'button', 'aria-label': 'Tirar o filtro ' + rot, text: '×', on: { click: () => aplicar(limpar) } })));
    for (const k of MULTI) {
      if (!F[k].size) continue;
      const nomes = [...F[k]].map((v) => nomeDe(k, v));
      add(DEF[k].rot + (F.neg.has(k) ? ' exceto: ' : ': ') + (nomes.length > 3 ? nomes.slice(0, 3).join(', ') + ` e mais ${nomes.length - 3}` : nomes.join(', ')), () => tirar(k), F.neg.has(k));
    }
    for (const k of Object.keys(FX)) if (faixaAtiva(k)) add(FX[k].rot + ': ' + textoFaixa(k), () => tirar(k));
    if (F.q.trim()) add(`Busca: "${F.q.trim()}"`, () => { F.q = ''; fQ.value = ''; });
    if (c.length > 1) c.push(el('button', { type: 'button', class: 'limpar', text: 'Limpar todos', on: { click: () => aplicar(limparTudo) } }));
    $('#chips').replaceChildren(...c);
  }
  function sincronizarCampos() { if (focado() !== fQ) fQ.value = F.q; pintarPeriodo(); }

  // ── abas ──
  /** Abre uma aba. A antiga vai para onde está agora (o Avanço na Desempenho, as Não liberadas na Carteira). A Carteira
   *  pedida por um link abre na lista dela; pelo botão do menu (`manter`), na visão em que estava. */
  function irPara(aba, { manter = false } = {}) {
    const p = abaPedida(aba);
    if (p.visao) V.visao = p.visao;
    else if (p.aba === 'carteira' && !manter) V.visao = 'carteira';
    V.aba = p.aba;
    if (aoTrocarAba) aoTrocarAba(V.aba === 'carteira' && V.visao !== 'carteira' ? V.visao : V.aba);
    desenhar();
    scrollTo({ top: 0 });
  }
  const nav = raiz.querySelector('.abas');
  const maisAba = $('#aba-mais'), menuAbas = $('#aba-menu'), maisC = raiz.querySelector('.aba-mais-c');
  const fecharMenuAbas = () => { if (!menuAbas || menuAbas.hidden) return; menuAbas.hidden = true; maisAba.setAttribute('aria-expanded', 'false'); };
  raiz.querySelectorAll('.aba[data-aba]').forEach((b) => b.addEventListener('click', () => { const doMenu = !!b.closest('.aba-menu'); fecharMenuAbas(); irPara(b.dataset.aba, { manter: true }); if (doMenu) maisAba.focus(); }));
  // o teclado nas abas (12/11/2026), como manda o padrão das abas: a aba aberta é a única no Tab; as setas andam
  // entre elas (Home e End, a primeira e a última), e Enter ou espaço abre a que estiver com o foco. (26/11/2026) As da
  // linha e o "Mais"; no menu do "Mais", as setas para cima e para baixo, e o Esc fecha.
  const naLinha = () => [...nav.children].filter((x) => x.classList.contains('aba') && !x.hidden).concat(maisAba && !maisAba.hidden ? [maisAba] : []);
  if (nav) nav.addEventListener('keydown', (e) => {
    if (menuAbas && menuAbas.contains(e.target)) {
      const itens = [...menuAbas.querySelectorAll('.aba')], i = itens.indexOf(e.target);
      if (e.key === 'Escape') { e.preventDefault(); fecharMenuAbas(); maisAba.focus(); return; }
      const j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: itens.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault();
      itens[(j + itens.length) % itens.length].focus();
      return;
    }
    const abas = naLinha(), i = abas.indexOf(e.target);
    if (i < 0) return;
    if (e.target === maisAba && e.key === 'ArrowDown') { e.preventDefault(); abrirMenuAbas(); return; }
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: abas.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    const alvo = abas[(j + abas.length) % abas.length];
    alvo.focus();                                   // só o foco anda; a aba aberta continua sendo a do Tab
    alvo.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  // (26/11/2026, pedido do Mateus: a seleção de abas estava complexa demais) as abas numa linha só, na ordem do uso, sem
  // os rótulos de grupo; o que não cabe na largura (tablet em pé, celular, menu do site aberto) vai para o "Mais" — e a
  // aba aberta, se estiver lá, dá o nome ao botão. Refeito a cada desenho (a largura e os números das abas mudam).
  function abrirMenuAbas() {
    menuAbas.hidden = false;
    maisAba.setAttribute('aria-expanded', 'true');
    const a = menuAbas.querySelector('.aba.on') || menuAbas.querySelector('.aba');
    if (a) a.focus();
  }
  if (maisAba) maisAba.addEventListener('click', () => { if (menuAbas.hidden) abrirMenuAbas(); else fecharMenuAbas(); });
  ouvir(document, 'pointerdown', (e) => { if (menuAbas && !menuAbas.hidden && !maisC.contains(alvoDe(e))) fecharMenuAbas(); });
  function arrumarAbas() {
    if (!nav || !maisAba) return;
    const todas = [...raiz.querySelectorAll('.aba[data-aba]')];
    for (const b of todas) nav.insertBefore(b, maisC);
    fecharMenuAbas();
    maisAba.hidden = true;
    const vis = todas.filter((b) => !b.hidden);
    const cabe = nav.clientWidth;
    if (!cabe) return;
    const gap = parseFloat(getComputedStyle(nav).columnGap) || 0;
    const larg = vis.map((b) => b.getBoundingClientRect().width + gap);
    if (larg.reduce((s, w) => s + w, 0) <= cabe + 1) { pintarMaisAba(); return; }
    maisAba.hidden = false;
    const resto = cabe - maisAba.getBoundingClientRect().width - gap - 4;
    let soma = 0, i = 0;
    for (; i < vis.length && soma + larg[i] <= resto; i++) soma += larg[i];
    for (const b of vis.slice(Math.max(1, i))) menuAbas.append(b);
    pintarMaisAba();
    // (08/12/2026) com a aba aberta no menu, o "Mais" ganha o nome dela, mais largo que "Mais", e passava da borda (no
    // tablet em pé, 29 px de rolagem para o lado na Desempenho): vai mais uma aba para o menu até caber
    const naLinha = vis.filter((b) => b.parentElement === nav);
    while (naLinha.length > 1 && maisC.getBoundingClientRect().right > nav.getBoundingClientRect().right + 1) {
      menuAbas.prepend(naLinha.pop());
      pintarMaisAba();
    }
  }
  function pintarMaisAba() {
    const ativa = [...menuAbas.querySelectorAll('.aba[data-aba]')].find((b) => b.dataset.aba === abaNav(V.aba));
    maisAba.classList.toggle('on', !!ativa);
    maisAba.setAttribute('aria-label', ativa ? `Mais partes do painel (aberta: ${ativa.firstChild.textContent.trim()})` : 'Mais partes do painel');
    maisAba.querySelector('.aba-mais-rot').textContent = ativa ? ativa.firstChild.textContent.trim() : 'Mais';
  }

  // ── a dica ──
  const dica = $('#dica');
  // (24/11/2026) no tablet não existe "passar o mouse": o toque num gráfico que filtra já mudava de aba, sem deixar
  // ver o número. Agora, com o dedo (ou a caneta), o primeiro toque mostra a dica, com "Toque de novo para abrir",
  // e o segundo toque no mesmo pedaço faz o que o clique faz. Com o mouse nada muda: passar mostra, clicar faz.
  let tocado = null;      // o pedaço de gráfico (com ação) do último toque
  let liberado = true;    // o clique que vem agora faz a ação? (com o mouse, sempre)
  let doDedo = false;     // o último toque foi de dedo ou caneta (o "saiu de cima" que vem depois dele não fecha a dica)
  ouvir(document, 'pointermove', (e) => { if (e.pointerType === 'mouse') doDedo = false; }, { passive: true });
  ouvir(document, 'pointerdown', (e) => {
    doDedo = e.pointerType !== 'mouse';
    const a = alvoDe(e), acao = a && a.closest ? a.closest('[data-acao]') : null;
    if (e.pointerType === 'mouse' || !acao) { liberado = true; tocado = null; return; }
    liberado = tocado === acao && !dica.hidden;
    tocado = acao;
  }, { capture: true });
  /** O clique de um pedaço de gráfico, com o toque em dois tempos. `fn` recebe o que o d3 passa (evento, dado). */
  function clicavel(sel, fn) {
    return sel.attr('data-acao', '').on('click', function (ev, d) {
      const passar = d3.select(this).on('mousemove');
      if (!liberado && passar) { if (dica.hidden) passar.call(this, ev, d); return; }
      tocado = null;
      fn.call(this, ev, d);
    });
  }
  // (24/11/2026) o destaque do toque: com o mouse, a coluna sob ele fica acesa e as outras recuam (o :hover do
  // css/os.css, que agora vale só com mouse). No toque o :hover ficava preso na última barra tocada, com as outras
  // apagadas até tocar noutro canto. Agora a barra (ou a fatia) da dica ganha o .tocada, e perde quando a dica fecha.
  let marcada = null;
  const marcarTocada = (e) => {
    if (marcada && marcada !== e) marcada.classList.remove('tocada');
    marcada = e || null;
    if (marcada) marcada.classList.add('tocada');
  };
  function mostrarDica(ev, titulo, linhas) {
    if (doDedo) marcarTocada(ev.target && ev.target.closest ? ev.target.closest('.col, .fatia') : null);
    const doToque = !liberado && tocado && ev.target && tocado.contains(ev.target);
    // (01/12/2026) o replaceChildren do navegador escreve "null" se recebe null: o aviso do toque só entra se houver
    dica.replaceChildren(el('span', { class: 't', text: titulo }), ...linhas.map(([nome, valor, cor]) =>
      el('span', { class: 'l' }, cor ? el('i', { class: 'ponto', style: 'background:' + cor }) : null, nome, el('b', { text: valor }))),
      ...(doToque ? [el('span', { class: 'toque', text: 'Toque de novo para abrir' })] : []));
    dica.hidden = false;
    const w = dica.offsetWidth, h = dica.offsetHeight;
    let x = ev.clientX + 14, y = ev.clientY - h - 12;
    if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
    if (y < 8) y = ev.clientY + 18;
    dica.style.left = Math.max(8, x) + 'px';
    dica.style.top = y + 'px';
  }
  const esconderDica = () => { dica.hidden = true; marcarTocada(null); };
  // o mouse saiu de cima do pedaço: fecha a dica. Depois de um toque o navegador manda o mesmo aviso, e aí ela fica.
  const sairDoMouse = () => { if (!doDedo) esconderDica(); };
  ouvir(window, 'scroll', esconderDica, { passive: true });
  ouvir(document, 'pointerdown', (e) => { const a = alvoDe(e); if (!(a.closest && a.closest('svg'))) esconderDica(); });
  const legenda = (alvo, itens) => $(alvo).replaceChildren(...itens.map(([nome, cor]) => el('span', {}, el('i', { style: 'background:' + cor }), nome)));
  // (08/12/2026) com um desenho em cima da frase (do CSS, na cor do tema)
  const vazio = (caixa, s) => { guardarDados(caixa, null); caixa.replaceChildren(el('div', { class: 'vazio' }, el('span', { class: 'vazio-arte', 'aria-hidden': 'true' }), s)); };
  /** Os números por trás de um gráfico ou tabela, para o "Baixar os números": { titulo, cab, linhas }. */
  const guardarDados = (caixa, d) => { caixa._dados = d; if (d) caixa.dataset.dados = ''; else delete caixa.dataset.dados; };
  const maiusc = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x);

  // ── os gráficos (d3) ──
  // (03/12/2026) `halo`: um contorno da cor do fundo em volta do número que fica sobre o gráfico (o de linha): a linha que
  // passa por ele (a tendência tracejada, a das novas e encerradas) não risca mais o texto
  const txt = (sel, x, y, s, o = {}) => {
    const t = sel.append('text').attr('x', x).attr('y', y).attr('dy', o.dy ?? '0.32em').attr('text-anchor', o.anchor || 'start')
      .style('font-size', (o.tam || 11) + 'px').style('fill', o.cor || 'var(--fraco)').style('font-weight', o.peso || null).style('font-variant-numeric', 'tabular-nums').text(s);
    if (o.halo) t.style('paint-order', 'stroke').style('stroke', 'var(--papel)').style('stroke-width', '3.5px').style('stroke-linejoin', 'round');
    return t;
  };
  // (30/12/2026, a etapa 14) a largura de cada texto, medida uma vez (pelo tamanho da letra e o texto; os gráficos usam
  // todos a mesma fonte): cada medida obrigava o navegador a montar a página de novo, a cada filtro e a cada letra da
  // busca. Só guarda com as fontes carregadas (antes, a medida seria a da fonte de reserva) e o que mediu mais que zero.
  const LARG_TXT = new Map();
  const medidor = (svg, tam) => {
    let m = null;
    return {
      w: (s) => {
        const k = tam + '|' + s, v = LARG_TXT.get(k);
        if (v !== undefined) return v;
        if (!m) m = svg.append('text').style('font-size', tam + 'px');
        const w = m.text(s).node().getComputedTextLength();
        if (w > 0 && document.fonts && document.fonts.status === 'loaded') { if (LARG_TXT.size > 2e4) LARG_TXT.clear(); LARG_TXT.set(k, w); }
        return w;
      },
      fim: () => { if (m) m.remove(); },
    };
  };

  // a barra (v8, 05/11/2026): a ponta, onde está o número, com 4px redondos; a base reta, no eixo
  function barra(g, x, y, w, h, cor, ponta = true) {
    const r = ponta ? Math.max(0, Math.min(4, w / 2, h)) : 0;
    const d = r ? `M${x},${y + h}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h}Z`
      : `M${x},${y}H${x + w}V${y + h}H${x}Z`;
    return g.append('path').attr('d', d).style('fill', cor);
  }

  /** Colunas por grupo: lado a lado ou empilhadas, com a grade leve e o número em cima. */
  function colunas(caixa, { grupos, series, empilhar = false, H = 250, rot = (g) => g.rot, titulo, aoClicar, minLarg = 0, faixaAlerta = null, numeros = true }) {
    if (!grupos.length || !grupos.some((g) => series.some((s) => g[s.k]))) return vazio(caixa, 'Nada com estes filtros.');
    const W = Math.max(caixa.clientWidth || 640, grupos.length * minLarg);
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    guardarDados(caixa, { titulo, cab: ['Período', ...series.map((s) => s.nome)], linhas: grupos.map((g) => [g.nome || rot(g), ...series.map((s) => g[s.k] || 0)]) });
    const tot = (g) => (empilhar ? d3.sum(series, (s) => g[s.k]) : d3.max(series, (s) => g[s.k]));
    const sy = d3.scaleLinear([0, d3.max(grupos, tot) || 1], [H - 26, 20]).nice();
    const med = medidor(svg, 11);
    const ml = Math.ceil(med.w(nf.format(sy.ticks(4).at(-1)))) + 12;
    const maiorRot = d3.max(grupos, (g) => med.w(rot(g)));
    med.fim();
    const sx = d3.scaleBand(grupos.map((g) => g.chave), [ml, W - 4]).paddingInner(0.3).paddingOuter(0.12);
    for (const v of sy.ticks(4)) {
      svg.append('line').attr('x1', ml).attr('x2', W - 4).attr('y1', sy(v)).attr('y2', sy(v)).style('stroke', v === 0 ? 'var(--borda)' : 'var(--linha)');
      txt(svg, ml - 8, sy(v), nf.format(v), { anchor: 'end', cor: 'var(--muito-fraco)' });
    }
    const n = empilhar ? 1 : series.length;
    const bw = Math.max(3, Math.min(empilhar ? 34 : 20, (sx.bandwidth() - 2 * (n - 1)) / n));
    const largG = bw * n + 2 * (n - 1);
    // os nomes embaixo: pulam alguns quando não cabem
    const passo = Math.max(1, Math.ceil((maiorRot + 8) / sx.step()));
    grupos.forEach((d, k) => {
      const x0 = sx(d.chave) + (sx.bandwidth() - largG) / 2;
      const g = svg.append('g').attr('class', 'col' + (aoClicar ? ' clica' : ''));
      g.append('rect').attr('x', sx(d.chave) - (sx.step() * sx.paddingInner()) / 2).attr('width', sx.step()).attr('y', 0).attr('height', H).style('fill', 'transparent');
      if (empilhar) {
        const vis = series.filter((s) => sy(0) - sy(d[s.k]) > 0);
        let y = sy(0);
        vis.forEach((s, j) => {
          const h = sy(0) - sy(d[s.k]);
          barra(g, x0, y - h, bw, Math.max(1, h - (y < sy(0) ? 2 : 0)), s.corDe ? s.corDe(d) : s.cor, j === vis.length - 1);
          y -= h;
        });
        if (bw >= 16 && tot(d)) txt(g, x0 + bw / 2, sy(tot(d)) - 9, nf.format(tot(d)), { anchor: 'middle', cor: 'var(--texto)', peso: 650 });
      } else {
        series.forEach((s, j) => {
          const v = d[s.k];
          if (v) barra(g, x0 + j * (bw + 2), sy(v), bw, Math.max(0, sy(0) - sy(v)), s.cor);
          if (numeros && v && bw >= 15) txt(g, x0 + j * (bw + 2) + bw / 2, sy(v) - 8, nf.format(v), { anchor: 'middle', cor: 'var(--fraco)', tam: 10 });
        });
      }
      if (!(k % passo) || k === grupos.length - 1)
        txt(g, sx(d.chave) + sx.bandwidth() / 2, H - 12, rot(d), { anchor: 'middle', cor: faixaAlerta && faixaAlerta(d) ? 'var(--alerta-t)' : 'var(--fraco)', peso: faixaAlerta && faixaAlerta(d) ? 700 : null });
      g.on('mousemove', (ev) => mostrarDica(ev, d.nome || rot(d), [...series.map((s) => [s.nome, nf.format(d[s.k]), s.cor]), ...(empilhar && series.length > 1 ? [['Total', nf.format(tot(d))]] : [])]))
        .on('mouseleave', sairDoMouse);
      if (aoClicar) clicavel(g, () => aoClicar(d));
    });
  }

  // (21/12/2026, a auditoria) a troca de regra de 23/11/2026 nos gráficos de programação (IND.ABERTURA_NAO_PROGRAMA_DESDE: a
  // data no dia da abertura deixou de programar; as semanas de antes ficaram com a conta de antes). `iTroca`: a primeira
  // coluna toda de depois, se a série tem coluna de antes; -1 se não cruza. A linha tracejada fica à esquerda dela — no
  // mês, entre novembro e dezembro, e o rótulo diz o dia. `TROCA_FAIXA`: a faixa reservada no alto para o rótulo.
  const TROCA_FAIXA = 16;
  const iTroca = (linhas) => { const i = linhas.findIndex((l) => l.de && l.de >= IND.ABERTURA_NAO_PROGRAMA_DESDE); return i > 0 ? i : -1; };
  // (29/12/2026) desde a linha, a data no dia da abertura só programa a OS da categoria Programada (IND.dataProgramaOS)
  /** (30/12/2026, a etapa 7) a troca de regra explicada no Como é contado do cartão (o gráfico já tem o rótulo "23/11: regra
   *  nova" no tracejado), em vez da nota de cima (era o `notaTroca`). Só quando a série cruza a data. */
  const comoTroca = (linhas) => (iTroca(linhas) >= 0 ? `Tracejado: desde ${br(IND.ABERTURA_NAO_PROGRAMA_DESDE)}, a data no dia da abertura não conta como programação ` +
    '(é a que o Protheus põe quando ninguém escolhe o dia), a não ser na OS da categoria Programada. As colunas antes da linha ficaram com a conta de antes.' : '');
  function marcarTroca(svg, x, base, W) {
    const g = svg.append('g').attr('class', 'troca-regra');
    g.append('line').attr('x1', x).attr('x2', x).attr('y1', TROCA_FAIXA).attr('y2', base).style('stroke', 'var(--fraco)').style('stroke-width', 1.2)
      .style('stroke-dasharray', '4 4').style('pointer-events', 'none');
    const rot = `${dm(IND.ABERTURA_NAO_PROGRAMA_DESDE)}: regra nova`, cabe = x + 96 <= W;
    txt(g, cabe ? x + 5 : x - 5, TROCA_FAIXA / 2 + 1, rot, { anchor: cabe ? 'start' : 'end', tam: 10, cor: 'var(--fraco)', halo: true })
      .append('title').text(`Desde ${br(IND.ABERTURA_NAO_PROGRAMA_DESDE)}, a data no dia da abertura não conta como programação (é a que o Protheus ` +
        'põe quando ninguém escolhe o dia), a não ser na OS da categoria Programada. As colunas antes da linha ficaram com a conta de antes.');
    svg.attr('aria-label', `${svg.attr('aria-label')} · linha tracejada: a regra da programação mudou em ${dm(IND.ABERTURA_NAO_PROGRAMA_DESDE)}`);
  }
  /** Colunas em pé, empilhadas, na ordem em que vêm: o total em cima, o número de cada parte dentro dela
   *  quando cabe, o nome embaixo. Muitas colunas: a caixa rola para o lado, com as primeiras à vista.
   *  `cem`: cada coluna soma 100% e as partes mostram a porcentagem. A parte `sempre` mostra o número
   *  mesmo pequena: ganha a altura mínima dele. Devolve se a caixa ficou rolando. */
  function colunasEmPe(caixa, { linhas: todas, partes, titulo, nomes, dica = null, aoClicar = null, aoParte = null, marcado = null,
    H = 300, passoMin = 44, passoMax = 88, cem = false, nLinhas = 1, bwMax = 36, limite = 0, chave = '', quem = ['coluna', 'colunas'], troca = false }) {
    const tot = (l) => d3.sum(partes, (p) => l[p.k] || 0);
    if (!todas.length || !todas.some(tot)) { vazio(caixa, 'Nada com estes filtros.'); botaoTodas(caixa); return false; }
    const { linhas, corta: cortou, nVis } = recortar(todas, caixa, { limite, chave, passoMin });
    const nomeCol = (l) => { if (l.nome) return l.nome; const n = nomes(l); return [...(n.fortes || []), ...(n.fracos || [])].filter(Boolean).join(' · '); };
    const dadosEmPe = { titulo, cab: [quem[0] === 'coluna' ? 'Item' : maiusc(quem[0]), ...partes.map((p) => p.nome), ...(partes.length > 1 && !cem ? ['Total'] : [])],
      linhas: todas.map((l) => [nomeCol(l), ...partes.map((p) => l[p.k] || 0), ...(partes.length > 1 && !cem ? [tot(l)] : [])]) };
    const disp = Math.max(caixa.clientWidth || 640, 240);
    const passo = Math.max(passoMin, Math.min(passoMax, (disp - 8) / linhas.length));
    const W = Math.max(disp, Math.ceil(passo * linhas.length + 8));
    const x0 = (W - passo * linhas.length) / 2;
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    const medF = medidor(svg, 11.5), medf = medidor(svg, 10.5), medN = medidor(svg, 11);
    // o nome em até duas linhas que caibam na largura da coluna; o que sobra vira reticências
    const cabe = passo - 6;
    // (08/12/2026) a palavra que não cabe na coluna encolhe a letra de todos os nomes do gráfico (até 9,5 px) antes de
    // virar reticências: com 12 meses num cartão de meia largura, "mar/26", "mai/26" e "dez/26" saíam "mar/…"
    const palavras = (l) => { const n = nomes(l); return [...(n.fortes || []).flatMap((s) => String(s).split(' ')).map((w) => medF.w(w)),
      ...(n.fracos || []).filter(Boolean).flatMap((s) => String(s).split(' ')).map((w) => medf.w(w))]; };
    const maisLarga = d3.max(linhas, (l) => d3.max(palavras(l))) || 0;
    const kL = maisLarga * 1.05 > cabe ? Math.max(9.5 / 11.5, cabe / (maisLarga * 1.05)) : 1;
    const corta = (x, m) => { if (m.w(x) * kL * 1.05 <= cabe) return x; let y = x; while (y.length > 2 && m.w(y + '…') * kL * 1.05 > cabe) y = y.slice(0, -1); return y + '…'; };
    const quebra = (s, m) => {
      const out = [];
      let cur = '';
      for (const w of String(s).split(' ')) { const t = cur ? cur + ' ' + w : w; if (!cur || m.w(t) * kL * 1.05 <= cabe) cur = t; else { out.push(cur); cur = w; } }
      if (cur) out.push(cur);
      return (out.length > 2 ? [out[0], out.slice(1).join(' ')] : out).map((x) => corta(x, m));
    };
    // `alerta`: o nome vai em vermelho (a faixa de mais de 90 dias)
    const rots = linhas.map((l) => { const n = nomes(l); return [...(n.fortes || []).flatMap((s) => quebra(s, medF)).map((t) => [t, n.alerta ? 'var(--alerta-t)' : 'var(--texto)']), ...(n.fracos || []).filter(Boolean).flatMap((s) => quebra(s, medf)).map((t) => [t, ''])]; });
    const nLin = Math.max(nLinhas, d3.max(rots, (r) => r.length) || 1);   // nLinhas: para dois gráficos lado a lado terem a mesma base
    const base = Math.round(H - 8 - nLin * 13.5);
    const it = troca ? iTroca(linhas) : -1;
    const topo = 24 + (partes.some((p) => p.sempre) ? 16 : 0) + (it >= 0 ? TROCA_FAIXA : 0);
    const sy = d3.scaleLinear([0, cem ? 1 : d3.max(linhas, tot) || 1], [base, topo]);
    const bw = Math.min(bwMax, Math.max(12, Math.round(passo * 0.56)));
    const corDe = (p, l) => (typeof p.cor === 'function' ? p.cor(l) : p.cor);
    const marc = marcado || (() => false);
    svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', base + 0.5).attr('y2', base + 0.5).style('stroke', 'var(--borda)');
    linhas.forEach((l, i) => {
      const t = tot(l), cx = x0 + passo * i + passo / 2;
      const g = svg.append('g').attr('class', 'col' + (aoClicar || aoParte ? ' clica' : ''));
      g.append('rect').attr('x', cx - passo / 2 + 1).attr('width', passo - 2).attr('y', 0).attr('height', H).attr('rx', 6).style('fill', marc(l) ? 'var(--marca-clara)' : 'transparent');
      let y = base;
      const cima = partes.reduce((u, p, j) => (l[p.k] ? j : u), -1);   // a parte de cima leva a ponta redonda
      for (const [j, p] of partes.entries()) {
        const v = l[p.k] || 0;
        if (!v) continue;
        const h = Math.max(base - sy(cem ? v / t : v), p.sempre ? 16 : 1);
        const vao = y < base ? 2 : 0;   // 2px entre as partes
        const r = barra(g, cx - bw / 2, y - h, bw, Math.max(1, h - vao), corDe(p, l), j === cima);
        r.node().parte = p;
        if (aoParte) r.attr('data-acao', '');   // cada parte é um pedaço do toque em dois tempos
        const s = cem ? pc.format(v / t) : nf.format(v);
        if (p.num && h - vao >= 15 && medN.w(s) * 1.1 + 6 <= bw)
          txt(g, cx, y - h + (h - vao) / 2, s, { anchor: 'middle', cor: tintaDe(corDe(p, l)), peso: 750 }).style('pointer-events', 'none');
        y -= h;
      }
      if (!cem) txt(g, cx, y - 10, nf.format(t), { anchor: 'middle', cor: 'var(--texto)', peso: 750, tam: 12.5 });
      rots[i].forEach(([s, cor], j) => txt(g, cx, base + 14 + j * 13.5, s, { anchor: 'middle', cor: cor || 'var(--muito-fraco)', peso: cor ? 600 : null,
        tam: Math.round((cor ? 11.5 : 10.5) * kL * 10) / 10 }));
      const nomeL = l.nome || rots[i].map((r) => r[0]).join(' ');
      g.on('mousemove', (ev) => {
        const p = ev.target.parte;
        if (p && aoParte) return mostrarDica(ev, `${nomeL} · ${p.nome}`, [['', `${nf.format(l[p.k])} OS · ${pc.format(l[p.k] / t)}`]]);
        mostrarDica(ev, nomeL, dica ? dica(l) : [...partes.map((p2) => [p2.nome, nf.format(l[p2.k] || 0), corDe(p2, l)]), ...(partes.length > 1 ? [['Total', nf.format(t)]] : [])]);
      }).on('mouseleave', sairDoMouse);
      if (aoClicar || aoParte) clicavel(g, (ev) => { const p = ev.target.parte; if (p && aoParte) aoParte(l, p); else if (aoClicar) aoClicar(l); });
    });
    if (it >= 0) marcarTroca(svg, x0 + passo * it, base, W);
    medF.fim(); medf.fim(); medN.fim();
    guardarDados(caixa, dadosEmPe);
    botaoTodas(caixa, { n: todas.length, nVis, chave, quem, corta: cortou });
    return W > disp + 1;
  }

  // ── quantas colunas cabem (09/11/2026) ──
  // Colunas em pé, sem rolar para o lado: aparecem as que cabem na largura (as primeiras da ordem), e o botão
  // "Mostrar todas" abre o resto — aí sim a caixa rola. `chave` guarda a escolha enquanto o painel está aberto.
  const cabem = (caixa, passoMin) => Math.max(4, Math.floor(((caixa.clientWidth || 640) - 8) / passoMin));
  function recortar(todas, caixa, { limite = 0, chave = '', passoMin }) {
    const nVis = limite ? Math.min(limite, cabem(caixa, passoMin)) : todas.length;
    const corta = !!limite && todas.length > nVis + 2 && !V.tudo[chave];
    return { linhas: corta ? todas.slice(0, nVis) : todas, corta, nVis };
  }
  function botaoTodas(caixa, { n = 0, nVis = 0, chave = '', quem = ['coluna', 'colunas'], corta = false } = {}) {
    const velho = caixa.nextElementSibling;
    if (velho && velho.classList.contains('ver-todas')) velho.remove();
    if (!chave || n <= nVis + 2) return;
    caixa.after(el('button', { type: 'button', class: 'ver-todas', 'aria-expanded': String(!corta),
      text: corta ? `Mostrar todas as ${plural(n, quem[0], quem[1])}` : `Mostrar só as ${nf.format(nVis)} primeiras`,
      on: { click: () => { V.tudo[chave] = !V.tudo[chave]; desenhar(); } } }));
  }

  // ── o backlog no padrão do PCM (10/11/2026, o painel do colega): uma barra deitada e grossa por frota ou
  // pessoa, com as baixadas (fechadas no período) e as pendentes (abertas hoje) na mesma barra, o número
  // dentro de cada parte e o total no fim. As primeiras da ordem; o resto no "Mostrar todas". ──
  const BK = [{ k: 'baix', nome: 'Encerradas no período', cor: 'var(--bk-baixada)' }, { k: 'pend', nome: 'Abertas', cor: 'var(--bk-pendente)' }];
  const itensBK = (partes = BK) => partes.map((q) => el('span', {}, el('i', { style: 'background:' + q.cor }), q.nome));
  // a baixa do backlog (Avanço): as mesmas cores — baixadas em azul, o que ainda falta em laranja
  const BK_AV = [{ k: 'fechou', nome: 'Encerradas', cor: 'var(--bk-baixada)' }, { k: 'ainda', nome: 'Remanescentes', cor: 'var(--bk-pendente)' }];
  /** A barra deitada: a ponta (à direita) com 4px redondos; a base reta, no eixo. */
  function barraH(g, x, y, w, h, cor, ponta = true) {
    const r = ponta ? Math.max(0, Math.min(4, h / 2, w)) : 0;
    const d = r ? `M${x},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}H${x}Z` : `M${x},${y}H${x + w}V${y + h}H${x}Z`;
    return g.append('path').attr('d', d).style('fill', cor);
  }
  function barrasBacklog(caixa, { linhas: todas, titulo, limite = 10, chave = '', quem = ['frota', 'frotas'], aoClicar = null, dica = null, sub = () => '', partes = BK }) {
    const tot = (l) => partes.reduce((s2, q) => s2 + (l[q.k] || 0), 0);
    if (!todas.length || !todas.some(tot)) { vazio(caixa, 'Nada com estes filtros.'); botaoTodas(caixa); return false; }
    const corta = !!limite && todas.length > limite + 2 && !V.tudo[chave];
    const linhas = corta ? todas.slice(0, limite) : todas;
    const W = Math.max(caixa.clientWidth || 640, 300), LIN = 40, barH = 24, topo = 4;
    const yFim = topo + linhas.length * LIN, H = yFim + 26;
    const svg = d3.create('svg').attr('class', 'horiz').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    guardarDados(caixa, { titulo, cab: [maiusc(quem[0]), ...partes.map((q) => q.nome), 'Total'], linhas: todas.map((l) => [l.nome || l.rot, ...partes.map((q) => l[q.k] || 0), tot(l)]) });
    const medF = medidor(svg, 12.5), medS = medidor(svg, 10.5), medN = medidor(svg, 12);
    const cabe = (x, m, max) => { if (!x || m.w(x) <= max) return x; let y = x; while (y.length > 2 && m.w(y + '…') > max) y = y.slice(0, -1); return y + '…'; };
    const xNome = Math.round(Math.min(W * 0.32, Math.max(64, d3.max(linhas, (l) => Math.max(medF.w(l.rot), Math.min(medS.w(sub(l) || ''), 140))) + 14)));
    const xFim = W - 46;   // o lugar do total
    const sx = d3.scaleLinear([0, d3.max(linhas, tot) || 1], [xNome, xFim]).nice();
    for (const v of sx.ticks(Math.max(2, Math.min(8, Math.floor((xFim - xNome) / 80))))) {
      const xv = Math.round(sx(v)) + 0.5;
      svg.append('line').attr('x1', xv).attr('x2', xv).attr('y1', topo).attr('y2', yFim).style('stroke', v ? 'var(--linha)' : 'var(--borda)');
      txt(svg, sx(v), yFim + 14, nf.format(v), { anchor: 'middle', cor: 'var(--muito-fraco)', tam: 10 });
    }
    linhas.forEach((l, i) => {
      const cy = topo + i * LIN + LIN / 2, s2 = sub(l);
      const g = svg.append('g').attr('class', 'col' + (aoClicar ? ' clica' : ''));
      g.append('rect').attr('x', 0).attr('y', cy - LIN / 2 + 1).attr('width', W).attr('height', LIN - 2).attr('rx', 6).style('fill', 'transparent');
      txt(g, 0, s2 ? cy - 7 : cy, cabe(l.rot, medF, xNome - 10), { cor: 'var(--texto)', peso: 700, tam: 12.5 });
      if (s2) txt(g, 0, cy + 8, cabe(s2, medS, xNome - 10), { cor: 'var(--muito-fraco)', tam: 10.5 });
      const vis = partes.filter((q) => l[q.k]);
      let x = sx(0);
      vis.forEach((q, j) => {
        const w = sx(l[q.k]) - sx(0), wd = Math.max(2, w - (j < vis.length - 1 ? 2 : 0));
        barraH(g, x, cy - barH / 2, wd, barH, q.cor, j === vis.length - 1);
        const n = nf.format(l[q.k]);
        if (medN.w(n) + 10 <= wd) txt(g, x + wd / 2, cy, n, { anchor: 'middle', cor: tintaDe(q.cor), peso: 800, tam: 12 }).style('pointer-events', 'none');
        x += w;
      });
      txt(g, x + 6, cy, nf.format(tot(l)), { cor: 'var(--fraco)', peso: 700, tam: 12 });
      g.on('mousemove', (ev) => mostrarDica(ev, l.nome || l.rot, dica ? dica(l) : [...partes.map((q) => [q.nome, nf.format(l[q.k] || 0), q.cor]), ['Total', nf.format(tot(l))]]))
        .on('mouseleave', sairDoMouse);
      if (aoClicar) clicavel(g, () => aoClicar(l));
    });
    medF.fim(); medS.fim(); medN.fim();
    botaoTodas(caixa, { n: todas.length, nVis: limite, chave, quem, corta });
    return false;
  }

  /** Duas colunas por linha, lado a lado, cada uma empilhada de baixo para cima com o total em cima. Por
   *  padrão, a das frotas: as abertas (liberadas embaixo, aguardando liberação em cima) e as fechadas no
   *  período. `esq`/`dir`: as partes de cada coluna ({ k, cor }); `rotulo`: o nome embaixo e a linha fraca.
   *  `aoClicar(l, k)`: `k` é a parte clicada (o `data-k` da barra). As que não cabem ficam para o "Mostrar todas".
   *  Devolve se a caixa ficou rolando. */
  function colunasPar(caixa, { linhas: todas, titulo, H = 300, passoMin = 54, passoMax = 96, aoClicar = null, dica = null, limite = 0, chave = '', quem = ['frota', 'frotas'],
    esq = [{ k: 'A', cor: COR.A, nome: 'Abertas: liberadas' }, { k: 'P', cor: COR.P, nome: 'Abertas: não liberadas' }], dir = [{ k: 'F', cor: COR.F, nome: 'Encerradas no período' }],
    rotulo = (l) => [l.chave, l.sub], marcado = null, bwMax = 22, troca = false }) {
    const soma = (l, ps) => ps.reduce((s2, p) => s2 + (l[p.k] || 0), 0);
    if (!todas.length || !todas.some((l) => soma(l, esq) + soma(l, dir))) { vazio(caixa, 'Nada com estes filtros.'); botaoTodas(caixa); return false; }
    const { linhas, corta, nVis } = recortar(todas, caixa, { limite, chave, passoMin });
    const disp = Math.max(caixa.clientWidth || 640, 240);
    const passo = Math.max(passoMin, Math.min(passoMax, (disp - 8) / linhas.length));
    const W = Math.max(disp, Math.ceil(passo * linhas.length + 8));
    const x0 = (W - passo * linhas.length) / 2;
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    const it = troca ? iTroca(linhas) : -1;
    const base = H - 38, topo = 22 + (it >= 0 ? TROCA_FAIXA : 0);
    const sy = d3.scaleLinear([0, d3.max(linhas, (l) => Math.max(soma(l, esq), soma(l, dir))) || 1], [base, topo]).nice();
    const bw = Math.min(bwMax, Math.max(8, Math.floor((passo - 12) / 2)));
    for (const v of sy.ticks(4)) if (v) svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', Math.round(sy(v)) + 0.5).attr('y2', Math.round(sy(v)) + 0.5).style('stroke', 'var(--linha)');
    svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', base + 0.5).attr('y2', base + 0.5).style('stroke', 'var(--borda)');
    const med = medidor(svg, 10);
    const cabe = passo - 6;
    const corta2 = (x) => { if (!x || med.w(x) <= cabe) return x; let y = x; while (y.length > 2 && med.w(y + '…') > cabe) y = y.slice(0, -1); return y + '…'; };
    // uma coluna: as partes de baixo para cima, 2px entre elas, a ponta redonda só na de cima, o total em cima
    const pilha = (g, x, l, ps, corNum, peso) => {
      const t = soma(l, ps);
      if (!t) return;
      const cima = ps.reduce((u, p, j) => (l[p.k] ? j : u), -1), vivas = ps.filter((p) => l[p.k]).length;
      let acc = 0, yTopo = base;
      ps.forEach((p, j) => {
        const v = l[p.k] || 0;
        if (!v) return;
        const y0 = acc ? yTopo - 2 : base, y1 = Math.min(sy(acc + v), y0 - 2);
        // (29/12/2026) a parte (`data-k`) vai junto: o clique sabe em qual pedaço da coluna foi (aoClicar(l, k))
        barra(g, x, y1, bw, y0 - y1, p.cor, j === cima).attr('data-k', p.k);
        const n = nf.format(v);
        if (vivas > 1 && y0 - y1 >= 16 && med.w(n) * 1.15 + 4 <= bw) txt(g, x + bw / 2, (y0 + y1) / 2, n, { anchor: 'middle', cor: tintaDe(p.cor), peso: 800, tam: 10.5 }).style('pointer-events', 'none');
        acc += v;
        yTopo = y1;
      });
      txt(g, x + bw / 2, yTopo - 9, nf.format(t), { anchor: 'middle', cor: corNum, peso, tam: 11 }).attr('data-k', ps.length === 1 ? ps[0].k : null);
    };
    const parteDe = (ev) => { const a = ev && ev.target && ev.target.closest ? ev.target.closest('[data-k]') : null; return a ? a.getAttribute('data-k') : ''; };
    const marc = marcado || (() => false);
    linhas.forEach((l, i) => {
      const cx = x0 + passo * i + passo / 2;
      const g = svg.append('g').attr('class', 'col' + (aoClicar ? ' clica' : ''));
      g.append('rect').attr('x', cx - passo / 2 + 1).attr('width', passo - 2).attr('y', 0).attr('height', H).attr('rx', 6).style('fill', marc(l) ? 'var(--marca-clara)' : 'transparent');
      pilha(g, cx - bw - 1, l, esq, 'var(--texto)', 700);
      pilha(g, cx + 1, l, dir, 'var(--fraco)', 650);
      const [forte, fraco] = rotulo(l);
      txt(g, cx, base + 14, corta2(forte), { anchor: 'middle', cor: 'var(--texto)', peso: 650, tam: 11.5 });
      if (fraco) txt(g, cx, base + 28, corta2(fraco), { anchor: 'middle', cor: 'var(--muito-fraco)', tam: 10 });
      g.on('mousemove', (ev) => mostrarDica(ev, l.nome || forte, dica ? dica(l) : [['Abertas', nf.format(soma(l, esq)), COR.A], ['Encerradas no período', nf.format(soma(l, dir)), COR.F]]))
        .on('mouseleave', sairDoMouse);
      if (aoClicar) clicavel(g, (ev) => aoClicar(l, parteDe(ev)));
    });
    if (it >= 0) marcarTroca(svg, x0 + passo * it, base, W);
    med.fim();
    guardarDados(caixa, { titulo, cab: [maiusc(quem[0]), ...esq.map((p) => p.nome), ...dir.map((p) => p.nome)],
      linhas: todas.map((l) => [l.nome || l.rot || rotulo(l).filter(Boolean).join(' · '), ...esq.map((p) => l[p.k] || 0), ...dir.map((p) => l[p.k] || 0)]) });
    // rolando (no celular): a coluna marcada vem para o meio, e não as primeiras
    const iMarc = marcado ? linhas.findIndex(marc) : -1;
    if (W > disp + 1 && iMarc >= 0) caixa.scrollLeft = Math.max(0, x0 + passo * iMarc + passo / 2 - disp / 2);
    botaoTodas(caixa, { n: todas.length, nVis, chave, quem, corta });
    return W > disp + 1;
  }

  /** A rosca (09/11/2026): parte do todo, com poucas fatias. O total no meio; ao lado, cada fatia com o número
   *  e a porcentagem. 2px de vão entre as fatias, e cada uma (e a linha dela na legenda) se clica para filtrar. */
  function rosca(caixa, fatias, { titulo, sub = 'OS', aoClicar = null, tam = 168 }) {
    const vivas = fatias.filter((f) => f.valor > 0), total = d3.sum(vivas, (f) => f.valor);
    guardarDados(caixa, { titulo, cab: ['Parte', 'OS', '%'], linhas: fatias.map((f) => [f.nome, f.valor, total ? pc.format(f.valor / total) : '—']) });
    if (!total) return vazio(caixa, 'Nada com estes filtros.');
    const svg = d3.create('svg').attr('width', tam).attr('height', tam).attr('viewBox', `0 0 ${tam} ${tam}`).attr('role', 'img')
      .attr('aria-label', `${titulo}: ` + vivas.map((f) => `${f.nome} ${nf.format(f.valor)} (${pc.format(f.valor / total)})`).join('; '));
    const g = svg.append('g').attr('transform', `translate(${tam / 2},${tam / 2})`);
    const arco = d3.arc().innerRadius(tam * 0.3).outerRadius(tam * 0.47).cornerRadius(2.5);
    g.selectAll('path').data(d3.pie().sort(null).value((f) => f.valor).padAngle(vivas.length > 1 ? 0.03 : 0)(vivas)).join('path')
      .attr('d', arco).attr('class', 'fatia' + (aoClicar ? ' clica' : '')).style('fill', (d) => d.data.cor)
      .on('mousemove', (ev, d) => mostrarDica(ev, d.data.nome, [['', `${nf.format(d.data.valor)} OS · ${pc.format(d.data.valor / total)}`, d.data.cor]]))
      .on('mouseleave', sairDoMouse).call((fatias) => { if (aoClicar) clicavel(fatias, (ev, d) => aoClicar(d.data)); });
    txt(g, 0, -7, nf.format(total), { anchor: 'middle', cor: 'var(--texto)', tam: Math.round(tam / 6.6), peso: 750 });
    txt(g, 0, tam / 9, sub, { anchor: 'middle', cor: 'var(--muito-fraco)', tam: 11 });
    const leg = el('div', { class: 'rosca-leg' }, ...fatias.map((f) => el(aoClicar ? 'button' : 'div',
      { type: aoClicar ? 'button' : null, class: 'rosca-item' + (f.valor ? '' : ' zero'), on: aoClicar ? { click: () => aoClicar(f) } : {} },
      el('i', { class: 'ponto', style: 'background:' + f.cor }), el('span', { text: f.nome }), el('b', { text: nf.format(f.valor) }), el('small', { text: pc.format(f.valor / total) }))));
    caixa.replaceChildren(el('div', { class: 'rosca' }, svg.node(), leg));
  }

  const ORD_FROTA = { ab: ['Abertas', (a, b) => b.A + b.P - a.A - a.P || b.F - a.F], fe: ['Encerradas', (a, b) => b.F - a.F || b.A + b.P - a.A - a.P],
    tot: ['Total', (a, b) => b.A + b.P + b.F - a.A - a.P - a.F], frota: ['Frota', () => 0] };
  const ordenaFrotas = (l) => [...l].sort((a, b) => ORD_FROTA[V.frotaOrd][1](a, b) || PT_NUM(a.frota, b.frota));
  /** Os controles do gráfico por frota: a ordem. */
  function controlesFrota(alvo) {
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Ordenar as frotas por' }, ...Object.entries(ORD_FROTA).map(([k, [rot]]) =>
      el('button', { type: 'button', 'aria-pressed': String(V.frotaOrd === k), text: rot, on: { click: () => { V.frotaOrd = k; desenhar(); } } })));
    alvo.replaceChildren(el('span', { text: 'Ordenar' }), seg);
  }

  // ── a tabela ordenável ──
  function tabela(caixa, { id, cols, linhas, padrao, aoClicar, lim = Infinity }) {
    const o = V.ord[id] || (V.ord[id] = { ...padrao });
    const col = cols.find((c) => c.k === o.k) || cols[0];
    const val = (r) => (col.ord ? col.ord(r) : r[col.k]);
    const l = [...linhas].sort((a, b) => {
      const x = val(a), y = val(b);
      const d = typeof x === 'number' || typeof y === 'number' ? (x ?? -1) - (y ?? -1) : PT_NUM(String(x ?? ''), String(y ?? ''));
      return o.dir === 'asc' ? d : -d;
    });
    const cab = el('tr', {}, ...cols.map((c) => el('th', { class: [c.num ? 'n' : '', c.esc ? 'esc' : ''].join(' ').trim() || null,
      'aria-sort': c.k === col.k ? (o.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
      // a coluna sem nome (a de um botão por linha) não ordena: o cabeçalho dela não é botão
      c.cab ? c.cab() : c.rot ? el('button', { type: 'button', text: c.rot, on: { click: () => { V.ord[id] = { k: c.k, dir: o.k === c.k && o.dir === 'desc' ? 'asc' : c.num ? 'desc' : 'asc' }; desenhar(); } } }) : null)));
    const corpo = el('tbody');
    for (const r of l.slice(0, lim)) {
      const tr = el('tr', { class: aoClicar ? 'clica' : null, tabindex: aoClicar ? '0' : null });
      for (const c of cols) {
        const v = c.ver ? c.ver(r) : r[c.k];
        tr.append(el('td', { class: [c.num ? 'n' : '', c.cls ? c.cls(r) : '', c.esc ? 'esc' : ''].join(' ').trim() || null, 'data-k': c.k, 'data-rot': c.rot },
          v instanceof Node ? v : v == null || v === '' ? '—' : typeof v === 'number' ? (c.h ? nh : nf).format(v) : String(v)));
      }
      if (aoClicar) { tr.addEventListener('click', () => aoClicar(r)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') aoClicar(r); }); }
      corpo.append(tr);
    }
    caixa.replaceChildren(el('table', {}, el('thead', {}, cab), corpo));
    if (!l.length) caixa.append(el('div', { class: 'vazio' }, el('span', { class: 'vazio-arte', 'aria-hidden': 'true' }), 'Nenhuma OS com estes filtros.'));
    return l;
  }
  const badge = (o) => el('span', { class: 'badge b-' + o.sit, text: o.sit === 'F' ? 'Encerrada' : o.sit === 'P' ? 'Não liberada' : 'Liberada', title: SIT[o.sit] });
  const categoria = (o) => el('span', { class: 'cat c-' + o.classe, title: CLASSE[o.classe], text: o.cat });
  const diasDe = (o) => (o.dias == null ? '—' : o.sit === 'F' ? `levou ${nf.format(o.dias)} d` : `${nf.format(o.dias)} d`);

  // ── a carteira: a tabela de OS, a mesma em toda aba ──
  // As colunas: as de sempre ficam fixas; as outras, cada um escolhe (fica guardado no navegador dele).
  const ordSit = (o) => (o.sit === 'F' ? 'Z' + o.fim : o.sit === 'P' ? 'B' : 'A') + String(1e6 - (o.dias || 0)).padStart(7, '0');
  // (02/12/2026) a data que programa a OS: a da STJ ou, sem ela, a previsão da STL — marcada, para não parecer da STJ.
  // `per`: o período da lista da Programação (a data dele, se a OS tiver mais de uma)
  const verProg = (o, per) => {
    const d = IND.dataProgramadaDe(o, per || {});
    return !d.data ? '' : d.daSTL ? el('span', {}, br(d.data), ' ', el('small', { class: 'fonte-stl', text: 'STL', title: 'Pela previsão da mão de obra na STL' })) : br(d.data);
  };
  const COLS = [
    { k: 'os', rot: 'OS', fixa: true, cls: () => 'os', ver: (o) => comTratativa(o) },
    { k: 'frota', rot: 'Frota', fixa: true, frota: true, cls: () => 'frota' },
    // (08/12/2026, pedido do Mateus: "quero que seja por padrão ter uma descrição do serviço") embaixo do serviço, a
    // descrição da OS (a observação do Protheus), em duas linhas no máximo, inteira ao parar em cima e na ficha; com a
    // coluna Observação ligada, ela fica só lá
    { k: 'servico', rot: 'Serviço', fixa: true, cls: () => 'serv', ver: (o) => el('span', {}, o.servico, o.equip ? el('small', { text: o.equip }) : null,
      o.obs && !colunasOn.has('obs') ? el('span', { class: 'desc-os', text: o.obs, title: o.obs }) : null) },
    { k: 'sit', rot: 'Situação', fixa: true, ver: (o) => badge(o), ord: ordSit },
    { k: 'cat', rot: 'Categoria', ver: (o) => categoria(o), ord: (o) => 'PNOS'.indexOf(o.classe) + o.cat },
    { k: 'abertura', rot: 'Aberta em', padrao: true, ver: (o) => br(o.abertura), cls: () => 'data' },
    { k: 'abertaPor', rot: 'Aberta por', ver: (o) => o.abertaPor || '—', cls: () => 'data' },
    { k: 'liberada', rot: 'Liberada em', ver: (o) => br(o.liberada), cls: () => 'data' },
    // (02/12/2026, pedido do Mateus) a data que programa a OS (a do dia da abertura não conta): a P. In. Man. ou a previsão da STL
    { k: 'progEm', rot: 'Programada para', ver: (o) => verProg(o), ord: (o) => IND.dataProgramadaDe(o).data, cls: () => 'data' },
    // (02/12/2026) o caminho da data programada, se ela foi mexida depois de programada (06/10 → 13/11 → 18/11)
    { k: 'reprog', rot: 'Reprogramada', ver: (o) => o.trilhaRp || '—', ord: (o) => o.nAdiada * 1000 + (o.reprog ? o.reprog.length : 0), cls: (o) => 'data' + (o.nAdiada > 1 ? ' velha' : '') },
    { k: 'prev', rot: 'Prevista na STL', ver: (o) => (o.prev ? el('span', { class: o.prevEstado === 'vencida' ? 'velha' : '', text: br(o.prev), title: o.prevEstado === 'vencida' ? 'A data prevista na STL já passou' : 'Data prevista na mão de obra da STL' }) : '—'), cls: () => 'data' },
    { k: 'inicioMan', rot: 'Início da manutenção', ver: (o) => br(o.inicioMan), cls: () => 'data' },
    { k: 'fim', rot: 'Encerrada em', ver: (o) => br(o.fim), cls: () => 'data' },
    { k: 'dias', rot: 'Dias', num: true, padrao: true, ord: (o) => o.dias, cls: (o) => (o.sit !== 'F' && o.dias > 90 ? 'velha' : o.sit === 'F' ? 'fraco' : ''),
      ver: (o) => (o.lancDepois ? el('span', {}, diasDe(o), el('span', { class: 'lanc', text: 'lançada depois', title: `Aberta no Protheus ${plural(o.lancDepois, 'dia', 'dias')} depois do fim do serviço; o tempo conta do início da manutenção` })) : diasDe(o)) },
    { k: 'quemTxt', rot: 'Executante', padrao: true, cls: (o) => 'quem' + (o.grupo === 'S' ? ' fraco' : ''),
      ver: (o) => (o.grupo === 'S' && o.espTxt ? el('span', {}, 'Sem executante', el('small', { style: 'display:block;color:var(--muito-fraco)', text: 'prevista: ' + o.espTxt })) : o.quemTxt) },
    { k: 'horas', rot: 'Horas apontadas', num: true, h: true, ver: (o) => (o.horas ? nh.format(o.horas) + ' h' : '—') },
    { k: 'hPrev', rot: 'Horas previstas', num: true, h: true, ver: (o) => (o.hPrev ? nh.format(o.hPrev) + ' h' : '—') },
    { k: 'contador', rot: 'Contador', num: true, ord: (o) => Number(o.contador) || -1, ver: (o) => (o.contador ? nf.format(Number(o.contador) || 0) : '—') },
    { k: 'servCod', rot: 'Código do serviço' },
    { k: 'ccusto', rot: 'Centro de custo' },
    { k: 'filial', rot: 'Filial' },
    { k: 'obs', rot: 'Observação', cls: () => 'obs', ver: (o) => (o.obs ? o.obs.slice(0, 110) + (o.obs.length > 110 ? '…' : '') : '—') },
  ];
  const GUARDA_COLS = 'painel-os-colunas-v3';
  // (13/11/2026) as colunas que cada lista mostra além das escolhidas: a da Programação precisa da data programada
  const COLS_DA_LISTA = { prog: ['progEm', 'fim'], av: ['fim'], prev: ['fim'], ficha: ['fim'] };
  const colunasOn = (() => {
    try { const l = JSON.parse(localStorage.getItem(GUARDA_COLS) || 'null'); if (Array.isArray(l)) return new Set(l); } catch (e) { /* sem armazenamento */ }
    return new Set(COLS.filter((c) => c.padrao).map((c) => c.k));
  })();
  // v8 (10/11/2026): a coluna Aberta por (quem abriu a OS) entra para quem já tinha escolhido as colunas
  try { if (!localStorage.getItem('painel-os-v8-colunas')) { colunasOn.add('abertaPor'); localStorage.setItem('painel-os-v8-colunas', '1');
    localStorage.setItem(GUARDA_COLS, JSON.stringify([...colunasOn])); } } catch (e) { colunasOn.add('abertaPor'); }
  // v7: a coluna Programada para entra para quem já tinha escolhido as colunas
  try { if (!localStorage.getItem('painel-os-v7-colunas')) { colunasOn.add('progEm'); colunasOn.delete('prev'); localStorage.setItem('painel-os-v7-colunas', '1');
    localStorage.setItem(GUARDA_COLS, JSON.stringify([...colunasOn])); } } catch (e) { colunasOn.add('progEm'); }
  // v9 (13/11/2026): a carteira enxuta — OS, frota, serviço, situação, aberta em, dias e executante. Vale uma vez para
  // todo mundo; as outras colunas continuam no botão Colunas
  const padraoCols = () => { colunasOn.clear(); for (const c of COLS) if (c.padrao) colunasOn.add(c.k); };
  try { if (!localStorage.getItem('painel-os-v9-colunas')) { padraoCols(); localStorage.setItem('painel-os-v9-colunas', '1');
    localStorage.setItem(GUARDA_COLS, JSON.stringify([...colunasOn])); } } catch (e) { padraoCols(); }
  const salvarCols = () => { try { localStorage.setItem(GUARDA_COLS, JSON.stringify([...colunasOn])); } catch (e) { /* sem armazenamento */ } };
  let colunasAbertas = false;

  // os botões de situação no alto da carteira mexem no mesmo filtro da barra
  const SITS = [['todas', 'Todas'], ['abrir', 'Abertas'], ['A', 'Liberadas'], ['P', 'Não liberadas'], ['F', 'Encerradas']];
  function carteira(alvo, lista, semSit, { chave, titulo, nota, semFrota = false, semSegm = false, grupos = null, periodo = null }) {
    const est = V.cart[chave] || (V.cart[chave] = { lim: PASSO() });
    // `grupos` (a Programação): os botões são desta lista — escolher um não mexe na Situação da barra
    let segG = null, gSel = null;
    if (grupos) {
      const g = grupos.find((x) => x.k === est.g) || grupos[0];
      est.g = g.k;
      gSel = g;
      lista = semSit.filter(g.casa);
      // (11/11/2026) os botões principais à vista, em blocos com nome; o detalhe (`sub`, aberto por um número
      // ou por um pedaço da barra) aparece só enquanto está escolhido
      const botao = (x) => el('button', { type: 'button', 'aria-pressed': String(x === g), title: x.dica || null, on: { click: () => { est.g = x.k; est.lim = PASSO(); desenhar(); } } },
        x.cor ? el('i', { class: 'ponto', style: 'background:' + x.cor }) : null, x.rot, el('span', { class: 'n', text: nf.format(semSit.filter(x.casa).length) }));
      // (21/12/2026) o detalhe com nome de família (`sub: 'aprog'`) traz os irmãos junto quando um deles está escolhido
      const vis = grupos.filter((x) => !x.sub || x === g || (typeof x.sub === 'string' && x.sub === g.sub)), blocos = [...new Set(vis.map((x) => x.bloco || ''))];
      segG = blocos.length > 1
        ? el('div', { class: 'segm-blocos' }, ...blocos.map((b) => el('div', { class: 'segm-bloco' }, b ? el('span', { class: 'segm-rot', text: b }) : null,
          el('div', { class: 'segm', role: 'group', 'aria-label': b || 'Quais OS' }, ...vis.filter((x) => (x.bloco || '') === b).map(botao)))))
        : el('div', { class: 'segm', role: 'group', 'aria-label': 'Quais OS' }, ...vis.map(botao));
    }
    const conta = { todas: semSit.length, abrir: semSit.filter((o) => o.sit !== 'F').length, A: 0, P: 0, F: 0 };
    for (const o of semSit) conta[o.sit]++;
    const ligado = (k) => (k === 'todas' ? !F.sit.size : k === 'abrir' ? F.sit.size === 2 && F.sit.has('A') && F.sit.has('P') : F.sit.has(k));
    const clicar = (k) => aplicar(() => {
      if (k === 'todas') F.sit.clear();
      else if (k === 'abrir') F.sit = ligado('abrir') ? new Set() : new Set(['A', 'P']);
      else escolhe('sit', k);
    });
    const segm = el('div', { class: 'segm', role: 'group', 'aria-label': 'Situação (pode marcar mais de uma)' }, ...SITS.map(([k, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(ligado(k)), on: { click: () => clicar(k) } },
        COR[k] ? el('i', { class: 'ponto', style: 'background:' + COR[k] }) : null, rot, el('span', { class: 'n', text: nf.format(conta[k]) }))));
    // (13/11/2026) a Carteira: no alto, o resumo que filtra. Os recortes são das abertas e não somam (uma OS pode estar
    // em mais de um); cada número liga o filtro dele na barra (o mesmo filtro, sem botão repetido) e, ligado, desliga.
    let resumoCart = null;
    if (chave === 'carteira') {
      const ab = semSit.filter((o) => o.sit !== 'F');
      const desde = (n) => ab.filter((o) => o.faixa >= n).length;
      const tem = (k, ...v) => !F.neg.has(k) && F[k].size === v.length && v.every((x) => F[k].has(x));
      const liga = (k, ...v) => aplicar(() => { if (tem(k, ...v)) F[k].clear(); else so(k, ...v); });
      const chip = (n, rot, dica, k, v, cls = '') => el('button', { type: 'button', class: 'cart-chip' + (cls ? ' ' + cls : ''), title: dica,
        'aria-pressed': String(tem(k, ...v)), on: { click: () => liga(k, ...v) } }, el('b', { text: nf.format(n) }), el('span', { text: rot }));
      resumoCart = el('div', { class: 'cart-resumo', role: 'group', 'aria-label': 'Resumo da carteira: cada número filtra a lista' },
        chip(ab.length, ab.length === 1 ? 'aberta' : 'abertas', 'Liberadas e não liberadas', 'sit', ['A', 'P']),
        chip(conta.P, conta.P === 1 ? 'não liberada' : 'não liberadas', 'Das abertas, as que ainda não foram liberadas', 'sit', ['P']),
        chip(ab.filter((o) => o.grupo === 'S').length, 'sem executante', 'Das abertas, as sem ninguém na STL (nem da equipe, nem terceiro)', 'exec', ['g:S']),
        el('span', { class: 'cart-idade' }, el('span', { class: 'cart-idade-rot', text: 'Abertas há mais de' }),
          chip(desde(1), '30 dias', 'Das abertas, as com mais de 30 dias', 'idade', ['1', '2', '3']),
          chip(desde(2), '60', 'Das abertas, as com mais de 60 dias', 'idade', ['2', '3']),
          chip(desde(3), '90', 'Das abertas, as com mais de 90 dias', 'idade', ['3'], 'velhas')),
        chip(conta.F, conta.F === 1 ? 'encerrada no período' : 'encerradas no período', 'Encerradas no Protheus dentro do período da barra', 'sit', ['F']));
    }
    const caixa = el('div', { class: 'tab' });
    const baixar = el('button', { type: 'button', class: 'botao mini baixar-csv', hidden: true, title: 'A lista na tela, com todas as linhas e todas as colunas, para abrir no Excel' });
    baixar.innerHTML = ICONE_BAIXAR + '<span>Baixar a lista (Excel)</span>';
    const aviso = el('span', { class: 'aviso-img', 'aria-live': 'polite' });
    // escolher as colunas
    const escolha = el('details', { class: 'colunas' });
    if (colunasAbertas) escolha.open = true;
    const listaCols = el('div', { class: 'colunas-lista' }, ...COLS.filter((c) => !c.fixa).map((c) => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = colunasOn.has(c.k);
      cb.addEventListener('change', () => { if (cb.checked) colunasOn.add(c.k); else colunasOn.delete(c.k); salvarCols(); desenhar(); });
      return el('label', {}, cb, c.rot);
    }));
    // (01/12/2026) a lista abre colada à direita do botão; no celular o botão fica à esquerda e a lista saía 170 px da
    // tela pela esquerda: aberta, ela anda para o lado só o que precisa para caber
    const caberCols = () => {
      if (!escolha.open) return;
      listaCols.style.left = '';
      listaCols.style.right = '';
      const b = listaCols.getBoundingClientRect();
      if (b.left >= 8 && b.right <= innerWidth - 8) return;
      const esq = Math.max(8, Math.min(b.left, innerWidth - 8 - b.width));
      listaCols.style.right = 'auto';
      listaCols.style.left = Math.round(esq - escolha.getBoundingClientRect().left) + 'px';
    };
    escolha.addEventListener('toggle', () => { colunasAbertas = escolha.open; caberCols(); });
    escolha.append(el('summary', { class: 'botao mini', text: 'Colunas' }), listaCols);
    const pe = el('div', { class: 'tab-pe' });
    alvo.replaceChildren(
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: titulo }), el('p', { class: 'nota', text: nota })), el('div', { class: 'acoes' }, aviso, baixar, escolha)),
      ...(semSegm ? [] : [el('div', { class: 'cart-barra' }, segG || resumoCart || segm)]), caixa, pe);
    if (escolha.open) requestAnimationFrame(caberCols);   // continua aberta depois de marcar uma coluna (o redesenho)
    const extras = [...(COLS_DA_LISTA[chave] || []), ...((gSel && gSel.cols) || [])];
    // (26/11/2026) quem pede tratativa marca as OS na lista (a caixinha na frente de cada uma)
    const marca = colunaMarca(() => ordenadas.slice(0, est.lim));
    // `periodo` (a Programação): a coluna Programada para mostra a data de dentro dele
    const cols = [...(marca ? [marca] : []), ...COLS.filter((c) => (c.fixa || colunasOn.has(c.k) || extras.includes(c.k)) && !(semFrota && c.frota))
      .map((c) => (c.k === 'progEm' && periodo ? { ...c, ver: (o) => verProg(o, periodo), ord: (o) => IND.dataProgramadaDe(o, periodo).data } : c))];
    const ordenadas = tabela(caixa, { id: 'cart-' + chave, linhas: lista, lim: est.lim, padrao: { k: 'sit', dir: 'asc' }, aoClicar: abrirDetalhe, cols });
    const tb = caixa.querySelector('table');
    if (tb) { tb.classList.add('lista-os'); caixa.classList.add('tab-os'); }   // no celular, cada OS vira um cartão
    const mais = lista.length - est.lim;
    pe.replaceChildren(el('span', { text: `${nf.format(Math.min(est.lim, lista.length))} de ${plural(lista.length, 'OS', 'OS')} ` }),
      ...(mais > 0 ? [el('span', { class: 'acoes' },
        el('button', { type: 'button', class: 'botao mini', text: `Mostrar mais ${nf.format(Math.min(PASSO(), mais))}`, on: { click: () => { est.lim += PASSO(); desenhar(); } } }),
        el('button', { type: 'button', class: 'botao mini', text: `Mostrar todas (${nf.format(lista.length)})`, on: { click: () => { est.lim = lista.length; desenhar(); } } }))] : []));
    baixar.addEventListener('click', () => baixarCSV(ordenadas, titulo, baixar, aviso));
    downloadsP.then((d) => { if (d) baixar.hidden = false; });
  }

  // ── o detalhe de uma OS (09/11/2026): uma caixa no meio da tela, com o que importa em cima
  // (idade, datas, previsão, quem fecha, horas) e o resto recolhido em "Mais detalhes" ──
  const detalhe = $('#detalhe'), fundo = $('#detalhe-fundo');
  let voltaFoco = null;
  // (16/12/2026) com o detalhe aberto, a página de trás fica parada: a roda do mouse no fundo escuro rolava a lista de
  // trás. Sem a barra de rolagem (no Windows ela ocupa espaço) a página andaria para o lado: o lugar dela fica guardado.
  let travou = null;
  function travarPagina(travar) {
    const r = document.documentElement;
    if (travar && !travou) {
      travou = { overflow: r.style.overflow, gutter: r.style.scrollbarGutter };
      if (innerWidth - r.clientWidth > 0) r.style.scrollbarGutter = 'stable';
      r.style.overflow = 'hidden';
    } else if (!travar && travou) {
      r.style.overflow = travou.overflow; r.style.scrollbarGutter = travou.gutter; travou = null;
    }
  }
  function fecharDetalhe() {
    detalhe.hidden = true; fundo.hidden = true;
    travarPagina(false);
    if (voltaFoco) voltaFoco.focus({ preventScroll: true });
    // (26/11/2026) a caixa tinha um pedido de tratativa: o que chegou da fita enquanto isso aparece agora
    if (formTrat) formTrat = false;
    if (tratEsperando) { tratEsperando = false; desenhar(); }
  }
  fundo.addEventListener('click', fecharDetalhe);
  ouvir(window, 'keydown', (e) => {
    if (detalhe.hidden) return;
    if (e.key === 'Escape') { fecharDetalhe(); return; }
    // a caixa prende o Tab: o foco roda dentro dela até fechar
    if (e.key !== 'Tab') return;
    const f = [...detalhe.querySelectorAll('button, [href], input, select, summary')].filter((x) => !x.disabled && x.getClientRects().length);
    if (!f.length) return;
    const agora = focado(), fora = !detalhe.contains(agora);
    if (e.shiftKey && (fora || agora === f[0])) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (fora || agora === f[f.length - 1])) { e.preventDefault(); f[0].focus(); }
  });
  const cabDetalhe = (sobre, titulo) => el('div', { class: 'det-cab' }, el('div', {}, sobre, el('h3', { id: 'detalhe-tit', text: titulo })),
    el('button', { type: 'button', class: 'fechar', 'aria-label': 'Fechar', title: 'Fechar (Esc)', text: '×', on: { click: fecharDetalhe } }));
  function mostrarDetalhe(...filhos) {
    detalhe.replaceChildren(...filhos.filter(Boolean));
    fundo.hidden = false;
    detalhe.hidden = false;
    travarPagina(true);
    detalhe.scrollTop = 0;
    detalhe.querySelector('.fechar').focus();
  }
  function abrirDetalhe(o) {
    voltaFoco = focado();
    const aberta = o.sit !== 'F', vencida = o.prevEstado === 'vencida';
    const fato = (rot, val, { sub = '', cls = '' } = {}) => el('div', { class: 'det-fato' + (cls ? ' ' + cls : '') },
      el('span', { class: 'rot', text: rot }), el('b', {}, val), sub ? el('small', { text: sub }) : null);
    // (12/11/2026) o CPF de quem abriu vem mascarado (***.456.789-**): a ficha aparece em tela compartilhada e em
    // foto; "mostrar" põe o número inteiro, só nesta caixa
    const cpf = /^(\d{3})\.(\d{3})\.(\d{3})-(\d{2})$/.exec(o.abertaPor || '');
    const quemAbriu = !o.abertaPor ? '—' : !cpf ? o.abertaPor : (() => {
      const v = el('span', { class: 'cpf', text: `***.${cpf[2]}.${cpf[3]}-**` });
      const b = el('button', { type: 'button', class: 'mostrar-cpf', text: 'mostrar', 'aria-label': 'Mostrar o CPF inteiro',
        on: { click: () => { v.textContent = o.abertaPor; b.remove(); } } });
      return el('span', {}, v, ' ', b);
    })();
    // na ordem da ficha: quando abriu, quando fechou (ou liberou), há quanto tempo, quem fecha e as horas; depois a
    // previsão, a programação e quem abriu
    const dp = IND.dataProgramadaDe(o);
    const fatos = [
      fato('Aberta em', br(o.abertura) || '—'),
      aberta ? fato('Liberada em', o.liberada ? br(o.liberada) : 'Aguardando', { cls: o.liberada ? '' : 'espera' }) : fato('Encerrada em', br(o.fim) || '—'),
      o.dias != null && fato(aberta ? 'Aberta há' : 'Levou', plural(o.dias, 'dia', 'dias'), { cls: aberta && o.dias > 90 ? 'alerta' : '', sub: o.lancDepois ? 'do início da manutenção' : '' }),
      fato('Quem fecha', GRUPO[o.grupo], { cls: o.grupo === 'S' || o.soFora ? 'alerta' : '', sub: o.soFora ? `ninguém aponta há ${DIAS_FORA} dias` : '' }),
      !!(o.hPrev || o.horas) && fato('Horas', nh.format(o.horas) + (o.hPrev ? ' de ' + nh.format(o.hPrev) : '') + ' h', { sub: o.hPrev ? 'apontadas de previstas' : 'apontadas' }),
      aberta && fato('Prevista para', o.prev ? br(o.prev) : 'Sem data', { cls: vencida ? 'alerta' : '', sub: vencida ? 'já passou' : '' }),
      !!dp.data && fato('Programada para', br(dp.data), { sub: dp.daSTL ? 'pela previsão da mão de obra na STL' : '' }),
      o.nAdiada > 0 && fato('Reprogramada', plural(o.nAdiada, 'vez', 'vezes'), { cls: o.nAdiada > 1 ? 'alerta' : '', sub: o.trilhaRp }),
      fato('Aberta por', quemAbriu, { sub: o.abertaPor ? 'Usr Inclusao no Protheus'
        : o.origemHist || (o.abertura && o.abertura < ((D.historica && D.historica.corte) || '2026-01-01')) ? 'a base histórica não tem essa coluna' : 'não veio no export da STJ' })];
    const mao = o.quem.length ? el('div', { class: 'det-bloco' }, el('h4', { text: 'Mão de obra' }),
      el('div', { class: 'tab' }, el('table', { class: 'mao' },
        el('thead', {}, el('tr', {}, ...['Pessoa', 'Prevista', 'Apontou', 'Horas'].map((x, i) => el('th', { class: i ? 'n' : null, text: x })))),
        el('tbody', {}, ...o.quem.map((q) => el('tr', {},
          el('td', {}, q.nome, aponta(q.nome) ? null : el('small', { class: 'fora-tag', text: foraTxt(q.nome) })),
          el('td', { class: 'n' + (q.prev && q.prev < D.base && aberta ? ' velha' : ''), text: dma(q.prev) || '—' }),
          el('td', { class: 'n', text: dma(q.real) || '—' }),
          el('td', { class: 'n', text: q.h || q.hp ? nh.format(q.h) + (q.hp ? ' de ' + nh.format(q.hp) : '') + ' h' : '—' }))))))) : null;
    // (02/12/2026) o que o painel viu mudar na data programada, a cada atualização com o Protheus
    const dataRp = (d) => (d ? dma(d) : 'sem data');
    const histRp = o.reprog ? el('div', { class: 'det-bloco' }, el('h4', { text: 'Data programada' }),
      el('ul', { class: 'rp-hist' }, ...o.reprog.map((e) => {
        const n = e.de && e.para ? RPm.diasEntre(e.de, e.para) : null;
        return el('li', {}, el('span', { class: 'rp-tag rp-' + e.tipo, text: RPm.TIPOS[e.tipo].rot, title: RPm.TIPOS[e.tipo].dica }), ' ',
          el('span', { class: 'rp-de', text: `${dataRp(e.de)} → ${dataRp(e.para)}` + (n ? ` (${sinal(n)} ${Math.abs(n) === 1 ? 'dia' : 'dias'})` : '') }), ' ',
          el('small', { text: `na atualização de ${dma(e.quando)}` }));
      })),
      el('p', { class: 'nota', text: 'O Protheus não guarda a data de antes: o painel compara a data programada a cada atualização com ele.' })) : null;
    const linha = (rot, v) => (v == null || v === '' ? [] : [el('dt', { text: rot }), el('dd', {}, v)]);
    const mais = [...linha('Filial', o.filial), ...linha('Código do serviço', o.servCod), ...linha('Programação', CLASSE[o.classe]),
      ...linha('Início da manutenção', br(o.inicioMan)), ...linha('Lançada no Protheus', o.lancDepois ? `${plural(o.lancDepois, 'dia', 'dias')} depois do fim do serviço` : ''),
      ...linha('Contador', o.contador ? nf.format(Number(o.contador) || 0) : ''), ...linha('Centro de custo', o.ccusto),
      ...linha('Terceiro', [o.tercSTJ ? 'marcado na STJ' : '', o.tercSTL ? 'insumo Terceiro na STL' : ''].filter(Boolean).join(' · ')),
      ...linha('Especialidade prevista', o.espTxt)];
    mostrarDetalhe(
      cabDetalhe(el('p', { class: 'det-id' }, el('b', { text: 'OS ' + o.os }), ' · ' + o.frota + (o.equip ? ' · ' + o.equip : '')), o.servico || 'Sem descrição'),
      // (30/12/2026, a etapa 12) o tipo só quando a categoria não o diz já ("Corretiva" e "CORRETIVA" saíam lado a lado)
      el('div', { class: 'acoes' }, badge(o), categoria(o), ...(o.tipo && !norm(o.cat).includes(norm(o.tipo)) ? [el('span', { class: 'etq', text: o.tipo })] : [])),
      el('div', { class: 'det-fatos' }, ...fatos),
      o.obs ? el('div', { class: 'det-bloco' }, el('h4', { text: 'Observação' }), el('p', { class: 'obs-txt', text: o.obs })) : null,
      mao,
      histRp,
      blocoTratativas(o),
      mais.length ? el('details', { class: 'det-mais' }, el('summary', { text: 'Mais detalhes' }), el('dl', {}, ...mais)) : null,
      el('div', { class: 'det-pe' }, trat && trat.podePedir ? el('button', { type: 'button', class: 'botao prim', text: 'Pedir tratativa', on: { click: () => abrirPedido([o]) } }) : null,
        el('button', { type: 'button', class: 'botao', text: 'Ver todas as OS da ' + o.frota,
        on: { click: () => { fecharDetalhe(); aplicar(() => so('frota', o.frota), 'frotas'); } } })));
  }

  // ── por semana ou por mês ──
  function baldes(p) {
    const ini = t(p.desde), fim = Math.min(t(p.ate), ref);
    const semanas = (fim - ini) / DIA / 7;
    const b = [];
    if (semanas < 3) {
      for (let d = ini; d <= fim; d += DIA) b.push({ chave: iso(d), de: iso(d), ate: iso(d), rot: dm(iso(d)), nome: `${DIAS_LONGO[new Date(d).getUTCDay()]}, ${br(iso(d))}` });
      return { b, unid: 'dia' };
    }
    if (semanas <= 17) {
      for (let s = segundaDe(ini); s <= fim; s += 7 * DIA) b.push({ chave: iso(s), de: iso(s), ate: iso(s + 6 * DIA), rot: 'S' + semanaISO(s), nome: `Semana ${semanaISO(s)} · ${dm(iso(s))} a ${dm(iso(s + 6 * DIA))}` });
      return { b, unid: 'semana' };
    }
    let a = Number(p.desde.slice(0, 4)), m = Number(p.desde.slice(5, 7));
    for (;;) {
      const de = `${a}-${String(m).padStart(2, '0')}-01`;
      if (t(de) > fim) break;
      const ate = iso(Date.UTC(a, m, 0));
      b.push({ chave: de, de, ate, rot: MES[m - 1] + (b.length === 0 || m === 1 ? '/' + String(a).slice(2) : ''), nome: MESES[m - 1] + ' de ' + a });
      m++; if (m > 12) { m = 1; a++; }
    }
    return { b, unid: 'mês' };
  }
  const achaBalde = (b, d) => { for (const x of b) if (d >= x.de && d <= x.ate) return x; return null; };

  // ── Visão geral ──
  // Simples de ler (v6, 03/11/2026): quatro números que se clicam, as frotas, a entrada e saída, quem
  // fecha, há quanto tempo estão abertas, programadas ou não e as categorias. Um cartão por ideia.
  function desenharGeral(R) {
    const ab = R.abertas, fe = R.fechadas;
    const lib = ab.filter((o) => o.sit === 'A').length, pen = ab.length - lib;
    const v90 = ab.filter((o) => o.faixa === 3).length, sem = ab.filter((o) => o.grupo === 'S').length;
    const v60 = ab.filter((o) => o.faixa >= 2).length, v30 = ab.filter((o) => o.faixa >= 1).length;
    const sel = periodoSel(), esc = escSerie(sel), unid = unidDe(esc);
    // o resumo do período (11/11/2026): as cinco perguntas — quanto havia, quanto entrou, quanto saiu (com as
    // antigas), quanto há e se a carteira andou ou só girou —, cada número com o período anterior
    const mv = movimentoDe(R.todas, sel.de, sel.ate);
    const pa = IND.anterior({ desde: sel.de, ate: sel.ate, base: D.base, unidade: sel.unidade });
    const rotAnt = pa.desde === pa.ate ? dm(pa.desde) : `${dm(pa.desde)} a ${dm(pa.ate)}`;
    const pctV = mv.variacaoPct == null || !mv.variacao ? '' : ` (${sinalPc(mv.variacaoPct)})`, pctF = pctV ? `; ${sinalPc(mv.variacaoPct)}` : '';
    $('#nota-resumo').textContent = `A carteira de agora, o rumo dela no período e a programação · comparado com ${rotAnt}`;
    // (12/11/2026) a posição atual não é do período: é a carteira do último export, e o rótulo diz
    $('#rot-posicao').textContent = `Agora · a carteira no Protheus de ${br(D.base)}`;
    // (13/11/2026) a frase numa linha: o rumo da carteira; o resto está nos números logo embaixo
    // (08/12/2026) como a frase da Avaliação: o começo em negrito e com a cor, o resto em letra normal, e o sinal num
    // círculo (o texto continua o mesmo: "✓ Evoluindo: a carteira caiu…")
    const [clsV, lead, frase] = mv.variacao < 0
      ? ['bom', 'Evoluindo:', `a carteira caiu de ${nf.format(mv.inicial)} para ${nf.format(mv.final)} OS (${sinal(mv.variacao)} OS${pctF}).`]
      : mv.variacao > 0 && mv.saidas
        ? ['ruim', 'Só movimentando:', `a carteira cresceu de ${nf.format(mv.inicial)} para ${nf.format(mv.final)} OS (${sinal(mv.variacao)} OS${pctF}) — ${plural(mv.entradas, 'nova', 'novas')} e ${plural(mv.saidas, 'encerrada', 'encerradas')}.`]
        : mv.variacao > 0 ? ['ruim', 'Acumulando:', `a carteira cresceu de ${nf.format(mv.inicial)} para ${nf.format(mv.final)} OS (${sinal(mv.variacao)} OS${pctF}) — nenhuma encerrada.`]
          : ['', 'Estável:', `a carteira ficou em ${nf.format(mv.final)} OS — ${plural(mv.entradas, 'nova', 'novas')} e ${plural(mv.saidas, 'encerrada', 'encerradas')}.`];
    const ver = $('#veredito');
    ver.className = 'veredito ' + clsV;
    ver.replaceChildren(el('span', { class: 'ver-ic', 'aria-hidden': 'true', text: clsV === 'bom' ? '✓' : clsV === 'ruim' ? '⚠' : '=' }), ' ',
      el('span', { class: 'ver-txt' }, el('b', { text: lead }), ' ' + frase + ' ',
        el('button', { type: 'button', class: 'ver-link', text: 'Ver o avanço →', on: { click: () => irPara('avanco') } })));
    // a evolução do backlog: o fim de cada período, a variação embaixo e a reta da tendência
    const serie = serieCarteira(R.todas, sel, esc);
    $('#ctl-evolucao').replaceChildren(segSerie(sel));
    const trE = linhaTempo($('#g-evolucao'), { linhas: serie, k: 'final', titulo: 'Evolução do backlog', nomes: (l) => [l.curto, l.variacaoPct == null || !l.variacao ? '0' : sinalPc(l.variacaoPct)],
      subCor: corVar, marcado: (l) => toca(l, sel), aoClicar: (l) => irPeriodo(l), dica: dicaMov, tendencia: true });
    $('#nota-evolucao').textContent = `OS em aberto no fim de cada ${unid}` + (trE ? ` · tendência: ${sinal(Math.round(trE.b))} OS por ${unid} (tracejado)` : '');
    const kpi = (rot, val, pe, { cls = '', cor = null, fazer = null, trilho = null } = {}) => el(fazer ? 'button' : 'div', { class: 'kpi', type: fazer ? 'button' : null, on: fazer ? { click: fazer } : {} },
      el('span', { class: 'rot' }, cor ? el('i', { class: 'ponto', style: 'background:' + cor }) : null, rot), el('span', { class: 'val ' + cls, text: val }),
      trilho, el('span', { class: 'pe', text: pe }));
    const trilho = ab.length ? el('span', { class: 'trilho', title: `${plural(lib, 'liberada', 'liberadas')} para execução · ${plural(pen, 'não liberada', 'não liberadas')}` },
      el('i', { style: `flex:${lib};background:${COR.A}` }), el('i', { style: `flex:${pen};background:${COR.P}` })) : null;
    const irSit = (...s) => aplicar(() => so('sit', ...s), 'carteira');
    const sem7 = contaProg(semSituacao().todas, sel);
    // (24/11/2026) abertas no Protheus com a abertura depois do export: estão aqui, mas o backlog do dia só as conta na data
    const futuras = ab.filter((o) => IND.abreDepois(o, D.base)).length;
    $('#kpis').replaceChildren(
      kpi('Abertas agora', nf.format(ab.length), `${plural(lib, 'liberada', 'liberadas')} · ${plural(pen, 'não liberada', 'não liberadas')}` +
        (futuras ? ` · ${nf.format(futuras)} com abertura depois de ${dm(D.base)}` : ''), { trilho, fazer: () => irSit('A', 'P') }),
      kpi('Há mais de 90 dias', nf.format(v90), ab.length ? `${pc.format(v90 / ab.length)} das abertas · mais de 60: ${nf.format(v60)} · de 30: ${nf.format(v30)}` : '—',
        { cls: v90 ? 'ruim' : '', cor: COR.alerta, fazer: () => aplicar(() => so('idade', '3'), 'carteira') }),
      kpi('Sem executante', nf.format(sem), ab.length ? `${pc.format(sem / ab.length)} das abertas` : '—', { cls: sem ? 'ruim' : '', cor: COR.alerta, fazer: () => aplicar(() => so('exec', 'g:S'), 'carteira') }));
    // (13/11/2026) a programação numa linha — programei, executei, ficou pendente e o % — com as contas da aba
    // Programação (IND.progFin); o detalhe está lá. Os números do período (novas, encerradas, variação) ficam no Avanço.
    const pendG = sem7.n - sem7.exec;
    // (19/11/2026) na semana com cópia do painel de segunda, a linha é a da aderência pelo plano de segunda (a da aba)
    const adG = MOSTRAR_PLANO_DE_SEGUNDA && ehSemana(sel) ? aderDaSemana(sel.de) : null;
    const verProg = el('button', { type: 'button', class: 'ver-link', text: 'Ver a programação →', on: { click: () => irPara('programacao') } });
    if (adG && adG.estado === 'ok') {
      const c = adG.C, falta = c.passou ? c.depois + c.naoFeitas : c.pendentes;
      $('#resumo-prog').replaceChildren(el('span', { text: 'Programação · ' }), el('b', { id: 'rot-resumo', text: sel.rot }), ': ',
        el('b', { text: nf.format(c.conta) }), ' no plano de segunda · ', el('b', { text: nf.format(c.cumpridas) }), ` ${c.cumpridas === 1 ? 'cumprida' : 'cumpridas'} (${pctDe(c.cumpridas, c.conta)}) · `,
        el('b', { text: nf.format(falta) }), ` ${c.passou ? (falta === 1 ? 'não cumprida' : 'não cumpridas') : (falta === 1 ? 'pendente' : 'pendentes')} · `,
        el('b', { text: nf.format(c.incluidas) }), ` ${c.incluidas === 1 ? 'incluída' : 'incluídas'} na semana `, verProg);
    } else $('#resumo-prog').replaceChildren(el('span', { text: 'Programação · ' }), el('b', { id: 'rot-resumo', text: sel.rot }), ': ',
      el('b', { text: nf.format(sem7.n) }), ` ${sem7.n === 1 ? 'programada' : 'programadas'} · `,
      el('b', { text: nf.format(sem7.exec) }), ` ${sem7.exec === 1 ? 'executada' : 'executadas'} (${pctDe(sem7.exec, sem7.n)}) · `,
      el('b', { text: nf.format(pendG) }), ` ${sel.ate < D.base ? (pendG === 1 ? 'não executada' : 'não executadas') : (pendG === 1 ? 'pendente' : 'pendentes')} `, verProg);

    // (21/12/2026, a etapa 3 da auditoria: cada gráfico numa aba só) o backlog por frota e as programadas × executadas
    // saíram do "Mais análises" daqui: eram os mesmos das abas Frotas e Programação, que ficam com eles

    // entrada e saída em cada período: novas × encerradas, e o saldo embaixo
    $('#nota-fluxo').textContent = `Por ${unid} · no período: ${plural(mv.entradas, 'nova', 'novas')} e ${plural(mv.saidas, 'encerrada', 'encerradas')}`;
    legenda('#leg-fluxo', [['Novas OS (abertas no Protheus)', 'var(--nova)'], ['Encerradas', COR.F]]);
    colunasNE($('#g-fluxo'), serie, sel, 'Novas e encerradas');

    // quem vai fechar as abertas
    const nq = (g) => ab.filter((o) => o.grupo === g).length;
    // (rosca: é parte do todo, três fatias; só o problema — sem executante — ganha cor)
    rosca($('#g-quem'), [{ chave: 'I', nome: GRUPO.I, valor: nq('I'), cor: 'var(--fraco)' }, { chave: 'T', nome: GRUPO.T, valor: nq('T'), cor: 'var(--ctx)' },
      { chave: 'S', nome: GRUPO.S, valor: nq('S'), cor: COR.alerta }], { titulo: 'Quem vai executar as abertas', sub: 'abertas',
      aoClicar: (f) => aplicar(() => so('exec', 'g:' + f.chave), 'carteira') });

    // há quanto tempo estão abertas: uma cor só; a faixa de mais de 90 dias em vermelho
    colunasEmPe($('#g-idade'), { linhas: FAIXAS.map((f, i) => ({ chave: String(i), nome: f, n: ab.filter((o) => o.faixa === i).length })),
      partes: [{ k: 'n', nome: 'OS abertas', cor: (l) => (l.chave === '3' ? COR.alerta : COR.A) }], H: 250, passoMax: 140, bwMax: 44, titulo: 'Há quanto tempo estão abertas',
      nomes: (l) => ({ fortes: [l.nome], fracos: [ab.length ? pc.format(l.n / ab.length) : ''], alerta: l.chave === '3' }),
      aoClicar: (d) => aplicar(() => so('idade', d.chave), 'carteira') });

    // programadas e não programadas: as abertas e as fechadas, cada uma em 100%
    const nP = fe.filter((o) => o.classe === 'P').length, nN = fe.filter((o) => o.classe === 'N').length;
    $('#nota-comp').textContent = nP + nN ? `${pc.format(nP / (nP + nN))} das encerradas foram programadas (${nf.format(nP)} de ${nf.format(nP + nN)})` : 'Nenhuma encerrada programada ou não programada no período';
    legenda('#leg-comp', []);
    const comp = (rot, l) => ({ chave: rot, nome: rot, rot, n: l.length, P: l.filter((o) => o.classe === 'P').length, N: l.filter((o) => o.classe === 'N').length,
      O: l.filter((o) => o.classe === 'O' || o.classe === 'S').length });
    // duas roscas, as abertas e as fechadas: cada uma é um todo
    const fatiasComp = (l) => [{ c: 'P', nome: 'Programada', valor: l.P, cor: COR.prog }, { c: 'N', nome: 'Não programada', valor: l.N, cor: COR.nprog },
      { c: '', nome: 'Outra ou sem categoria', valor: l.O, cor: COR.ctx }];
    const rA = el('div'), rF = el('div');
    $('#g-comp').replaceChildren(el('div', { class: 'roscas' }, el('div', {}, el('h3', { class: 'rosca-tit', text: 'Abertas' }), rA),
      el('div', {}, el('h3', { class: 'rosca-tit', text: 'Encerradas no período' }), rF)));
    const filtraComp = (f) => f.c && aplicar(() => escolhe('prog', f.c));
    rosca(rA, fatiasComp(comp('Abertas', ab)), { titulo: 'Abertas por categoria', sub: 'abertas', tam: 150, aoClicar: filtraComp });
    rosca(rF, fatiasComp(comp('Encerradas', fe)), { titulo: 'Encerradas no período por categoria', sub: 'encerradas', tam: 150, aoClicar: filtraComp });

    // as categorias: as 10 maiores, abertas e fechadas
    const pc2 = new Map();
    for (const o of R.base) {
      const diz = norm(o.cat).startsWith(norm(CLASSE[o.classe])) || o.cat.startsWith('Outra') || o.classe === 'S';
      if (!pc2.has(o.cat)) pc2.set(o.cat, { chave: o.cat, nome: diz ? o.cat : o.cat + ' · ' + CLASSE[o.classe].toLowerCase(), rot: o.cat, cls: diz ? '' : CLASSE[o.classe].toLowerCase(), abrir: 0, fim: 0 });
      pc2.get(o.cat)[o.sit === 'F' ? 'fim' : 'abrir']++;
    }
    legenda('#leg-cats', [['Abertas', COR.A], ['Encerradas no período', COR.F]]);
    colunasEmPe($('#g-cats'), { linhas: [...pc2.values()].sort((a, b2) => b2.abrir + b2.fim - a.abrir - a.fim), limite: 10, chave: 'cats', quem: ['categoria', 'categorias'],
      partes: [{ k: 'abrir', nome: 'Abertas', cor: COR.A, num: true }, { k: 'fim', nome: 'Encerradas no período', cor: COR.F, num: true }], titulo: 'Categorias',
      nomes: (l) => ({ fortes: [l.rot], fracos: [l.cls] }), H: 300, passoMin: 80, passoMax: 120,
      marcado: (l) => F.prog.has('c:' + l.chave), aoClicar: (l) => aplicar(() => escolhe('prog', 'c:' + l.chave)) });
    const de = (c) => [...new Set(CATS.filter((_, i) => CLS[i] === c).map((n) => (n.startsWith('Outra:') ? 'siglas sem legenda (' + CATS.filter((x, i) => CLS[i] === c && x.startsWith('Outra:')).map((x) => x.slice(7)).join(', ') + ')' : n)))].join(', ');
    $('#regra-prog').replaceChildren(el('b', { text: 'Programadas: ' }), de('P') || '—', '. ', el('b', { text: 'Não programadas: ' }), de('N') || '—', '. ',
      el('b', { text: 'Outras: ' }), de('O') || '—', '. ', el('b', { text: 'Sem categoria: ' }), 'o campo veio em branco no Protheus.');
  }

  // ── Indicadores (09/11/2026): os números de PCM, cada um com a regra escrita e a comparação com o período
  // anterior de mesmo tamanho. As contas estão em js/os/indicadores.js (e no teste); aqui só a tela. O
  // período da barra vale para o que é fluxo (o que entrou, fechou, estava programado); a carteira é a de hoje.
  const fmtDias = (v) => (v == null ? '—' : plural(Math.round(v * 10) / 10, 'dia', 'dias').replace(/^(\d+)\.(\d)/, '$1,$2'));
  const fmtPc = (v) => (v == null ? '—' : pc.format(v));
  const fmtSem = (v) => (v == null ? '—' : nh.format(v) + (v === 1 ? ' semana' : ' semanas'));
  // (21/12/2026) a aderência de um período (a soma das semanas que começam nele e já acabaram) saiu daqui: a conta mora em
  // js/os/indicadores.js (aderenciaDasSemanas), e o IND.indicadores e o IND.porBalde já a dão, com as semanas congeladas (IC).
  // (O plano de segunda saiu da tela: na segunda de manhã o Protheus ainda não tem a programação — MOSTRAR_PLANO_DE_SEGUNDA.)
  /** O comparativo (11/11/2026): cada indicador no período (k) e no anterior (a), a diferença, a variação e a leitura. */
  function comparativoDe(k, a) {
    const COMP = [['Backlog no início', k.noComeco, a.noComeco, 'n', null], ['Novas OS', k.entraram, a.entraram, 'n', null], ['Encerradas', k.fechadas, a.fechadas, 'n', 'mais'],
      ['Backlog no fim', k.carteira, a.carteira, 'n', 'menos'], ['Saldo (novas − encerradas)', k.saldo, a.saldo, 'n', 'menos'],
      ['Encerradas ÷ novas', k.atendimento, a.atendimento, 'pc', 'mais'], ['Encerradas por semana', k.ritmo, a.ritmo, 'h', 'mais'],
      ['Tempo para encerrar (mediana)', k.tempoMediana, a.tempoMediana, 'd', 'menos'], ['Encerradas em até 7 dias', k.ate7, a.ate7, 'pc', 'mais'],
      ['Aderência à programação', k.aderencia, a.aderencia, 'pc', 'mais'],
      ['Trabalho programado', k.programado, a.programado, 'pc', 'mais'], ['Horas apontadas', k.horas, a.horas, 'h', null],
      ['Abertas depois do serviço', k.abertasDepois, a.abertasDepois, 'pc', 'menos']];
    const fmtC = (v, tp) => (v == null ? '—' : tp === 'pc' ? pc.format(v) : tp === 'd' ? fmtDias(v) : tp === 'h' ? nh.format(v) : nf.format(v));
    const difC = (d, tp) => (d == null ? '—' : !d ? '0' : (d > 0 ? '+' : '−') + (tp === 'pc' ? nh.format(Math.abs(d) * 100) + ' p.p.' : tp === 'd' ? fmtDias(Math.abs(d)) : tp === 'h' ? nh.format(Math.abs(d)) : nf.format(Math.abs(d))));
    const linhasC = COMP.map(([rot, v1, v0, tp, melhor]) => {
      const d = v1 == null || v0 == null ? null : v1 - v0, bom = d == null || !d || !melhor ? null : melhor === 'mais' ? d > 0 : d < 0;
      return { rot, tp, n1: v1, n0: v0, v1: fmtC(v1, tp), v0: fmtC(v0, tp), d: difC(d, tp), pct: d == null || tp === 'pc' || !v0 ? '—' : sinalPc(d / Math.abs(v0)),
        leit: d == null ? '—' : !d ? 'igual' : bom === true ? '▲ melhor' : bom === false ? '▼ pior' : d > 0 ? 'subiu' : 'desceu', bom };
    });
    return linhasC;
  }
  /** A frase do indicador de aderência. */
  function regraAderencia(k) {
    const ad = k.aderSem;
    if (!ad || !ad.semanas) return 'nenhuma semana já fechada no período';
    if (!ad.conta) return `nada programado (data na STJ ou previsão na STL, com executante) em ${plural(ad.semanas, 'semana já fechada', 'semanas já fechadas')}`;
    return `${ad.conta === 1 ? 'da' : 'das'} ${plural(ad.conta, 'programada', 'programadas')} (data na STJ ou previsão na STL, com executante) de ` +
      `${plural(ad.semanas, 'semana já fechada', 'semanas já fechadas')}, ${nf.format(ad.cumpridas)} ${ad.cumpridas === 1 ? 'terminou' : 'terminaram'} dentro da semana`;
  }
  function desenharIndicadores(R) {
    const raiz = $('#indicadores');
    const p = { desde: R.p.desde, ate: R.p.ate, base: D.base }, pa = IND.anterior({ ...p, unidade: unidadeDe(R.p.desde, R.p.ate) });
    const k = indicadoresDe(R.todas, p.desde, p.ate), a = indicadoresDe(R.todas, pa.desde, pa.ate);
    const nomeAnt = pa.desde === pa.ate ? dma(pa.desde) : `${dma(pa.desde)} a ${dma(pa.ate)}`;
    // a comparação: a seta, "melhor" ou "pior" escrito (a cor nunca sozinha) e o número de antes
    const compara = (agora, antes, melhor, fmt) => {
      // (03/12/2026) sem o número de agora (a aderência sem semana fechada no período), não há o que comparar — e a culpa
      // não é do período anterior
      if (agora == null) return el('span', { class: 'comp', text: 'sem número neste período ainda' });
      if (antes == null) return el('span', { class: 'comp', text: 'sem o período anterior para comparar' });
      const d = agora - antes;
      if (Math.abs(d) < 1e-9) return el('span', { class: 'comp', text: `igual ao período anterior (${fmt(antes)})` });
      const bom = melhor === 'mais' ? d > 0 : melhor === 'menos' ? d < 0 : null;
      return el('span', { class: 'comp' + (bom === true ? ' bom' : bom === false ? ' ruim' : ''), title: 'Período anterior: ' + nomeAnt },
        el('b', { text: (d > 0 ? '▲ ' : '▼ ') + (bom === true ? 'melhor' : bom === false ? 'pior' : d > 0 ? 'subiu' : 'desceu') }), ` · antes ${fmt(antes)}`);
    };
    const ind = (rot, valor, regra, { comp = null, fazer = null, cls = '' } = {}) => el(fazer ? 'button' : 'div', { class: 'kpi ind', type: fazer ? 'button' : null, on: fazer ? { click: fazer } : {} },
      el('span', { class: 'rot', text: rot }), el('span', { class: 'val ' + cls, text: valor }), el('span', { class: 'regra', text: regra }), comp);
    const grupo = (tit, sub, ...cartoes) => el('section', { class: 'ind-grupo' }, el('div', { class: 'ind-cab' }, el('h3', { text: tit }), el('span', { text: sub })),
      el('div', { class: 'ind-cartoes' }, ...cartoes));
    const irSit = (...v) => aplicar(() => so('sit', ...v), 'carteira');
    const selI = periodoSel(), escI = escSerie(selI), unidI = unidDe(escI);
    // o comparativo (11/11/2026): cada indicador no período e no anterior, a diferença e a leitura
    const linhasC = comparativoDe(k, a);
    const tComp = el('div', { class: 'tab' }, el('table', { class: 'comparativo img-tabela' },
      el('thead', {}, el('tr', {}, ...['Indicador', 'No período', 'No anterior', 'Diferença', 'Variação', 'Leitura'].map((x, ix) => el('th', { class: ix ? 'n' : null, text: x })))),
      el('tbody', {}, ...linhasC.map((l) => el('tr', {}, el('td', { text: l.rot }), el('td', { class: 'n', text: l.v1 }), el('td', { class: 'n', text: l.v0 }), el('td', { class: 'n', text: l.d }),
        el('td', { class: 'n', text: l.pct }), el('td', { class: 'n leit' + (l.bom === true ? ' bom' : l.bom === false ? ' ruim' : ''), text: l.leit }))))));
    guardarDados(tComp, { titulo: 'Comparativo com o período anterior', cab: ['Indicador', `${R.p.rot} (${dma(k.periodo.desde)} a ${dma(k.periodo.ate)})`, `Anterior (${nomeAnt})`, 'Diferença', 'Variação', 'Leitura'],
      linhas: linhasC.map((l) => [l.rot, l.v1, l.v0, l.d, l.pct, l.leit]) });
    const cartaoComp = el('article', { class: 'cartao c12', id: 'c-ind-comp', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Comparativo com o período anterior' }), el('p', { class: 'nota', text: `${R.p.rot} × ${nomeAnt} · percentuais comparados em pontos percentuais (p.p.)` })),
        el('div', { class: 'acoes' })), tComp);
    // a regra de cada conta fica recolhida: o botão mostra todas de uma vez
    const botaoRegras = () => el('button', { type: 'button', class: 'botao mini', 'aria-pressed': String(V.regras), text: 'Como é calculado',
      // (03/12/2026) a marca vai no próprio cartão: na aba Desempenho ele mora na seção do avanço
      on: { click: (e) => { V.regras = !V.regras; e.currentTarget.closest('#c-ind-kpis').classList.toggle('regras', V.regras); e.currentTarget.setAttribute('aria-pressed', String(V.regras)); } } });
    raiz.replaceChildren(el('div', { class: 'grade' },
      el('article', { class: 'cartao c12' + (V.regras ? ' regras' : ''), id: 'c-ind-kpis', 'data-imagem': true },
        el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Indicadores de PCM' }),
          el('p', { class: 'nota', text: `${R.p.rot} · comparado com ${nomeAnt}` })),
          el('div', { class: 'acoes' }, botaoRegras())),
        grupo('Ritmo', 'quanto se encerra e quanto demora',
          ind('Encerradas por semana', k.ritmo == null ? '—' : nh.format(k.ritmo), `${plural(k.fechadas, 'encerrada', 'encerradas')} em ${nh.format(k.periodo.semanas)} semanas`,
            { comp: compara(k.ritmo, a.ritmo, 'mais', (v) => nh.format(v)), fazer: () => irSit('F') }),
          ind('Backlog em semanas', fmtSem(k.backlogSemanas), k.ritmo ? `carteira ÷ ${nh.format(k.ritmo)} encerradas por semana no período: quanto tempo leva para zerar, se não chegar OS nova` : 'nenhuma encerrada no período'),
          ind('Tempo para encerrar', fmtDias(k.tempoMediana), `mediana, da abertura ao fim da manutenção, das encerradas no período · média ${fmtDias(k.tempoMedia)}`,
            { comp: compara(k.tempoMediana, a.tempoMediana, 'menos', fmtDias) }),
          ind('Encerradas em até 7 dias', fmtPc(k.ate7), `${nf.format(k.nAte7)} das ${nf.format(k.fechadas)} encerradas no período`, { comp: compara(k.ate7, a.ate7, 'mais', fmtPc) })),
        grupo('Programação e prazo', 'o que cumpre o combinado',
          ind('Aderência à programação', fmtPc(k.aderencia), regraAderencia(k), { comp: compara(k.aderencia, a.aderencia, 'mais', fmtPc), fazer: () => irPara('programacao') }),
          ind('Prevista vencida', fmtPc(k.vencida), `${nf.format(k.nVencidas)} das ${nf.format(k.nEquipe)} abertas com alguém da equipe: a data da mão de obra na STL já passou`,
            { cls: k.vencida > 0.5 ? 'ruim' : '', fazer: () => aplicar(() => { so('exec', 'g:I'); so('prev', 'vencida'); }, 'carteira') }),
          // (01/12/2026) a média à vista, embaixo da mediana: é o número da planilha "Carteira dos equipamentos" dos colegas
          ind('Idade da carteira', fmtDias(k.idadeMediana),
            `mediana das abertas; a média soma a idade de cada aberta e divide pelo número delas, como a planilha da carteira · ${fmtPc(k.mais90)} com mais de 90 dias (${nf.format(k.nMais90)})`,
            { cls: k.mais90 > 0.5 ? 'ruim' : '', fazer: () => aplicar(() => so('idade', '3'), 'carteira'), comp: el('span', { class: 'comp', text: `média ${fmtDias(k.idadeMedia)}` }) })),
        grupo('Planejamento e mão de obra', 'como o trabalho chega',
          ind('Trabalho programado', fmtPc(k.programado), `Categoria programada ÷ (programada + não programada), nas encerradas (${nf.format(k.nProgP)} de ${nf.format(k.nProgP + k.nProgN)})`,
            { comp: compara(k.programado, a.programado, 'mais', fmtPc) }),
          ind('Horas apontadas', nh.format(k.horas) + ' h', k.horasPorOS == null ? 'nenhuma encerrada no período com apontamento' : `nas encerradas no período · ${nh.format(k.horasPorOS)} h por OS com apontamento`,
            { comp: compara(k.horas, a.horas, null, (v) => nh.format(v) + ' h') }),
          ind('Abertas depois do serviço', fmtPc(k.abertasDepois), `das encerradas no período, OS aberta no Protheus depois do fim da manutenção (${nf.format(k.nDepois)})`,
            { comp: compara(k.abertasDepois, a.abertasDepois, 'menos', fmtPc) }))),
      // (21/12/2026, a etapa 3: cada gráfico numa aba só) o gráfico da aderência foi para o "Mais análises": na semana,
      // é o mesmo % do gráfico semanal da Programação; o tempo para encerrar ficou sozinho, na largura toda
      cartaoGraf('c-tempo', 'Tempo para encerrar', `Mediana de dias até encerrar, em cada ${unidI}`, 'c12'),
      maisAnalises('indicadores',
        el('article', { class: 'cartao c12', id: 'c-ind-outros', 'data-imagem': true },
          el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Também em outras abas' }),
            el('p', { class: 'nota', text: 'Os números da carteira e do movimento, pela conta destes indicadores: estão também na Visão geral, no alto desta aba (o avanço do backlog) e em Não liberadas, na Carteira' })),
            el('div', { class: 'acoes' })),
          grupo('Carteira e movimento', 'no período',
            ind('Backlog no fim do período', nf.format(k.carteira), `em aberto em ${dm(k.periodo.ate)} · eram ${nf.format(k.noComeco)} no começo do período`,
            { comp: compara(k.carteira, k.noComeco, 'menos', (v) => nf.format(v)), fazer: () => irSit('A', 'P') }),
            ind('Novas', nf.format(k.entraram), 'OS abertas no Protheus dentro do período', { comp: compara(k.entraram, a.entraram, null, (v) => nf.format(v)) }),
            ind('Saldo da carteira', sinal(k.saldo), `novas − encerradas no período (${nf.format(k.entraram)} − ${nf.format(k.fechadas)})`,
            { comp: compara(k.saldo, a.saldo, 'menos', sinal), cls: k.saldo > 0 ? 'ruim' : k.saldo < 0 ? 'bom' : '' }),
            ind('Taxa de atendimento', fmtPc(k.atendimento), `encerradas ÷ novas (${nf.format(k.fechadas)} de ${nf.format(k.entraram)}) · acima de 100% a carteira diminui`,
            { comp: compara(k.atendimento, a.atendimento, 'mais', fmtPc), cls: k.atendimento == null ? '' : k.atendimento >= 1 ? 'bom' : 'ruim' }),
            ind('Não liberadas', nf.format(k.aguardando), k.esperaLiberacao == null ? 'nenhuma liberada no período para medir a espera'
            : `as liberadas no período esperaram ${fmtDias(k.esperaLiberacao)} (mediana) da abertura até a liberação`, { fazer: () => irPara('pendentes') }),
            ind('Cobertura de mão de obra', fmtPc(k.cobertura), `abertas com alguém da equipe ou terceiro na STL (${nf.format(k.nComExec)} de ${nf.format(k.carteira)})`,
            { fazer: () => aplicar(() => so('exec', 'g:S'), 'carteira') }))),
        cartaoComp,
        // (21/12/2026, a etapa 3: cada gráfico numa aba só) a evolução do backlog e as novas e encerradas ficam só na
        // Visão geral, e o saldo já vem embaixo de cada coluna de lá: as cópias daqui saíram
        cartaoGraf('c-ader', 'Aderência à programação', `% das programadas encerradas até o domingo da semana delas, em cada ${unidI}`, 'c6',
          [['Terminaram na semana', COR.F], ['Não terminaram na semana', COR.ctx]]),
        cartaoGraf('c-ind-taxa', 'Encerradas ÷ novas', `Em cada ${unidI} · acima de 100% a carteira diminui`, 'c6'),
        cartaoGraf('c-sit', 'Situação das abertas', 'Abertas hoje', 'c6'))));
    const serieI = serieCarteira(R.todas, selI, escI);
    linhaTempo($('#g-ind-taxa'), { linhas: serieI.map((l) => ({ ...l, taxa: l.taxaEncerramento })), k: 'taxa', titulo: 'Encerradas ÷ novas', fmt: (v) => pc.format(v), area: false, passoMin: 40,
      nomes: (l) => [l.curto, ''], ref: { v: 1, rot: '100%' }, marcado: (l) => toca(l, selI), aoClicar: (l) => irPeriodo(l),
      dica: (l) => [['Encerradas ÷ novas', l.taxaEncerramento == null ? '—' : pc.format(l.taxaEncerramento)], ...dicaMov(l)] });
    const ab = R.abertas;
    rosca($('#g-sit'), [{ nome: 'Liberadas para execução', valor: ab.filter((o) => o.sit === 'A').length, cor: COR.A, v: 'A' },
      { nome: 'Não liberadas', valor: ab.filter((o) => o.sit === 'P').length, cor: COR.P, v: 'P' }],
      { titulo: 'Situação das abertas', sub: 'abertas', aoClicar: (f) => aplicar(() => so('sit', f.v), 'carteira') });
    // a aderência de cada pedaço vem do IND.porBalde (21/12/2026): das programadas de cada semana já fechada, as que
    // terminaram dentro dela — a mesma conta do número dos Indicadores, com as semanas congeladas
    const baldes = serieI.map((l) => ({ chave: l.chave, de: l.de, ate: l.ate, rot: l.curto, nome: l.rot }));
    const pb = guardarConta(R.todas, 'balde|' + baldes.map((b) => [b.chave, b.de, b.ate, b.rot, b.nome].join('|')).join(';'), () => IND.porBalde(R.todas, baldes, D.base, IC))
      .map((x) => ({ ...x, med: x.tempo == null ? 0 : x.tempo, falta: x.programadas - x.cumpridas }));
    colunasEmPe($('#g-tempo'), { linhas: pb, partes: [{ k: 'med', nome: 'Mediana (dias)', cor: COR.A }], titulo: 'Tempo para encerrar', H: 250, passoMin: 34, passoMax: 80, bwMax: 30,
      nomes: (l) => ({ fortes: [l.rot], fracos: [l.fechadas ? plural(l.fechadas, 'OS', 'OS') : '—'] }),
      dica: (l) => [['Mediana', l.tempo == null ? '—' : fmtDias(l.tempo), COR.A], ['Encerradas', nf.format(l.fechadas)]] });
    // (30/12/2026, a etapa 7) a nota com o que o gráfico mostra; o que é programada e o tracejado, no Como é contado
    $('#c-ader .cab .nota').textContent = `% das programadas que terminaram dentro da semana, em cada ${unidI}`;
    $('#c-ader').append(...[comoContado(['Programadas: a data na STJ ou a previsão na STL dentro da semana, e alguém da equipe ou terceiro na STL. ' +
      'A semana fechada fica com as que estavam programadas na última atualização de dentro dela.', comoTroca(pb)])].filter(Boolean));
    colunasEmPe($('#g-ader'), { linhas: pb, cem: true, partes: [{ k: 'cumpridas', nome: 'Terminaram na semana', cor: COR.F, num: true },
      { k: 'falta', nome: 'Não terminaram na semana', cor: COR.ctx, num: true }],
      titulo: 'Aderência à programação', H: 250, passoMin: 34, passoMax: 80, bwMax: 30, troca: true,
      nomes: (l) => ({ fortes: [l.rot], fracos: [l.programadas ? fmtPc(l.aderencia) : '—'] }),
      dica: (l) => [['Programadas', nf.format(l.programadas)], ['Terminaram na semana', `${nf.format(l.cumpridas)} · ${fmtPc(l.aderencia)}`, COR.F],
        ['Não terminaram na semana', nf.format(l.falta), COR.ctx]] });
    for (const c of raiz.querySelectorAll('.cartao[data-imagem]')) prepararImagem(c);
  }
  /** Um cartão de gráfico com título, nota e o lugar do desenho (id `g-…` a partir do `c-…`). */
  const cartaoGraf = (id, tit, nota, larg, leg = null) => el('article', { class: 'cartao ' + larg, id, 'data-imagem': true },
    el('div', { class: 'cab' }, el('div', {}, el('h2', { text: tit }), el('p', { class: 'nota', text: nota })), el('div', { class: 'acoes' })),
    leg ? el('div', { class: 'legenda' }, ...leg.map(([nome, cor]) => el('span', {}, cor ? el('i', { style: 'background:' + cor }) : null, nome))) : null,
    el('div', { class: 'graf rolar-x', id: id.replace(/^c-/, 'g-') }));

  // ── Programação: as OS programadas para o dia, a semana ou o mês, e quantas fecharam (04/11/2026) ──
  // A data programada é a previsão de início da manutenção na STJ (P. In. Man.), a mesma da mão de obra
  // prevista na STL. Fechada no período: finalizada até o último dia do período programado; fechada
  // depois: finalizada mais tarde; aberta: ainda não finalizada (não fechada, se o período já passou).
  const DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const DIAS_LONGO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  function periodoDe(esc, d) {
    const ms = t(d);
    if (esc === 'dia') { const w = new Date(ms).getUTCDay(); return { esc, chave: d, de: d, ate: d, rot: `${DIAS_LONGO[w]}, ${br(d)}`, curto: dm(d), sub: DIAS_SEM[w] }; }
    if (esc === 'semana') { const s = segundaDe(ms), de = iso(s), ate = iso(s + 6 * DIA); return { esc, chave: de, de, ate, rot: `Semana ${semanaISO(s)} · ${dm(de)} a ${dm(ate)}`, curto: 'S' + semanaISO(s), sub: dm(de) }; }
    const a = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)), de = `${a}-${String(m).padStart(2, '0')}-01`;
    return { esc, chave: de, de, ate: iso(Date.UTC(a, m, 0)), rot: MESES[m - 1] + ' de ' + a, curto: MES[m - 1] + '/' + String(a).slice(2), sub: '' };
  }
  function andar(esc, d, n) {
    if (esc === 'dia') return iso(t(d) + n * DIA);
    if (esc === 'semana') return iso(segundaDe(t(d)) + n * 7 * DIA);
    const a = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 + n;
    return iso(Date.UTC(a + Math.floor(m / 12), ((m % 12) + 12) % 12, 1));
  }
  /** As contas de um período: as programadas e o que foi delas, e todas as finalizadas nele (as contas
   *  estão em js/os/indicadores.js, com teste). `fechAte`: até quando a fechada conta "no período" (a
   *  semana cortada pelo mês conta até o domingo dela). */
  // (30/12/2026, a etapa 14) guardada por lista e período: a série de semanas da Programação e da Visão geral contava
  // tudo de novo a cada troca de aba (a lista é o recorte, guardado enquanto os filtros não mudam)
  const PROG_DE = new WeakMap();
  const contaProg = (lista, p) => {
    let m = PROG_DE.get(lista);
    if (!m) { m = new Map(); PROG_DE.set(lista, m); }
    const k = p.de + '|' + p.ate + '|' + (p.fechAte || '');
    let x = m.get(k);
    if (!x) { x = { ...IND.progFin(lista, { ...p, ic: IC }), congelada: IND.semanaCongelada(p, IC) }; m.set(k, x); }
    return { ...p, ...x };
  };
  // (30/12/2026, a etapa 14) as outras contas por período (os Indicadores, a série da Desempenho) guardadas do mesmo
  // jeito: por lista e pela chave dos parâmetros. As OS, o dia do export e as semanas congeladas (IC) não mudam com o
  // painel aberto; a conta guardada só é lida.
  const CONTAS_DE = new WeakMap();
  const guardarConta = (lista, chave, f) => {
    let m = CONTAS_DE.get(lista);
    if (!m) { m = new Map(); CONTAS_DE.set(lista, m); }
    if (!m.has(chave)) m.set(chave, f());
    return m.get(chave);
  };
  const indicadoresDe = (lista, desde, ate) => guardarConta(lista, 'ind|' + desde + '|' + ate, () => IND.indicadores(lista, { desde, ate, base: D.base, ic: IC }));
  // programada (11/11/2026): com a data no período e com executante (IND.contaComoProgramada)
  // (19/11/2026) a data programada é a da STJ ou uma previsão da STL (IND.programadaEntre)
  // (02/12/2026) nas semanas congeladas, quem estava programado nelas (IND.noPeriodo)
  const doPeriodo = (lista, p) => lista.filter((o) => IND.noPeriodo(o, p.de, p.ate, IC).prog);
  // programadas × finalizadas (10/11/2026): em cada período, à esquerda as programadas para ele (fechadas
  // no período, fechadas depois, abertas) e à direita todas as finalizadas nele (da programação e extra programação)
  const COR_DEPOIS = 'var(--fech-depois)';
  // (10/11/2026, de uma olhada) as programadas numa cor só; as finalizadas divididas entre as da programação
  // e as extra programação — a OS finalizada no período sem estar programada para ele
  const PF_ESQ = [{ k: 'n', cor: COR.prog, nome: 'Programadas' }];
  const PF_DIR = [{ k: 'finProg', cor: COR.F, nome: 'Encerradas da programação' }, { k: 'finFora', cor: COR.nprog, nome: 'Extra programação' }];
  const N_JANELA = { dia: 14, semana: 12, mes: 12 };
  const ESC_ROT = { dia: 'dia a dia', semana: 'semana a semana', mes: 'mês a mês' };
  const DEPOIS_ROT = { dia: 'Encerradas depois do dia', semana: 'Encerradas depois da semana', mes: 'Encerradas depois do mês' };
  const pctDe = (a, n) => (n ? pc.format(a / n) : '—');
  const dicaProg = (l) => [['Programadas', nf.format(l.n), COR.prog], ['· encerradas no período', `${nf.format(l.prazo)} · ${pctDe(l.prazo, l.n)}`],
    ['· encerradas depois', nf.format(l.depois)], [l.ate < D.base ? '· não encerradas' : '· ainda abertas', nf.format(l.ab)],
    ['Encerradas no período', nf.format(l.fin)], ['· da programação', nf.format(l.finProg), COR.F], ['· extra programação', nf.format(l.finFora), COR.nprog],
    ...(l.semExec ? [['Com data, sem executante (não contam)', nf.format(l.semExec), COR.alerta]] : []),
    ...(l.antes ? [['Já tinham terminado antes (fora da conta)', nf.format(l.antes)]] : []),
    ...(l.congelada ? [['Semana congelada', `programadas da atualização de ${dm(l.congelada.base)}`]] : [])];
  // (19/11/2026) executada é a que terminou dentro do período (IND.progFin)
  // (02/12/2026, pedido do Mateus) as programadas fechadas depois do período, na barra das executadas: o fechamento dos
  // executantes, mesmo fora da semana
  const dicaExec = (l) => [['Programadas', nf.format(l.n), COR.prog], ['Executadas no período', `${nf.format(l.exec)} · ${pctDe(l.exec, l.n)}`, COR.F],
    ['· encerradas', nf.format(l.prazo)], ['· sem encerrar no Protheus', nf.format(l.execAbertas)],
    ...(l.depois ? [['Encerradas depois do período', `${nf.format(l.depois)} · ${pctDe(l.depois, l.n)}`, COR_DEPOIS]] : []),
    [l.ate < D.base ? 'Não executadas' : 'Pendentes', nf.format(l.n - l.exec - l.depois)],
    ...(l.semExec ? [['Com data, sem executante (não contam)', nf.format(l.semExec), COR.alerta]] : []),
    ...(l.antes ? [['Já tinham terminado antes (fora da conta)', nf.format(l.antes)]] : []),
    ...(l.congelada ? [['Semana congelada', `programadas da atualização de ${dm(l.congelada.base)}`]] : [])];
  const itensPF = () => {
    const item = (nome, cor) => el('span', {}, el('i', { style: 'background:' + cor }), nome);
    return [item('Programadas', COR.prog), item('Encerradas da programação', COR.F), item('Extra programação', COR.nprog)];
  };
  const legendaPF = () => el('div', { class: 'legenda' }, ...itensPF());
  const grafProgFin = (caixa, linhas, { titulo, rotulo, marcado = null, aoClicar }) => colunasPar(caixa, { linhas, titulo, H: 290, passoMin: 58, passoMax: 104, bwMax: 26,
    esq: PF_ESQ, dir: PF_DIR, rotulo, marcado, aoClicar, dica: dicaProg, quem: ['período', 'períodos'], troca: true });
  // (21/12/2026, a auditoria: uma régua só) programadas × executadas, o mesmo gráfico na Visão geral e na Programação: o %
  // embaixo é executadas ÷ programadas (IND.progFin: terminaram dentro do período), a conta da aderência; o período em
  // curso fica sem % (19/11/2026: no começo dele o número sai ruim à toa). As encerradas no Protheus ficam no detalhe.
  const PF_EXEC = (esc) => [{ k: 'exec', cor: COR.F, nome: 'Executadas' }, { k: 'depois', cor: COR_DEPOIS, nome: DEPOIS_ROT[esc] }];
  const rotExec = (l) => [l.curto, l.de > D.base ? 'a vir' : l.ate >= D.base ? 'em curso' : pctDe(l.exec, l.n)];
  // (29/12/2026) a terceira coluna da extra programação saiu no mesmo dia em que entrou, a pedido do Mateus: o gráfico
  // ficou poluído. A extra programação semana a semana fica no "Programadas e encerradas" do "Mais análises" (a parte
  // laranja das encerradas), na nota "Fora da programação" e na lista — não pôr de volta aqui sem pedido
  const itensExec = (esc) => {
    const item = (nome, cor) => el('span', {}, el('i', { style: 'background:' + cor }), nome);
    return [item('Programadas', COR.prog), item('Executadas', COR.F), item(DEPOIS_ROT[esc], COR_DEPOIS)];
  };
  const grafExec = (caixa, linhas, esc, { marcado = null, aoClicar = null } = {}) => colunasPar(caixa, { linhas, titulo: 'Programadas × executadas', H: 290,
    passoMin: 58, passoMax: 104, bwMax: 26, esq: PF_ESQ, dir: PF_EXEC(esc), rotulo: rotExec, marcado, aoClicar, dica: dicaExec, quem: ['período', 'períodos'], troca: true });

  // Todas / Com executante / Sem executante: vale só na aba (não liga o filtro Executante da barra)
  const QUAIS = { todas: ['Todas', () => true], com: ['Com executante', (o) => o.grupo !== 'S'], sem: ['Sem executante', (o) => o.grupo === 'S'] };
  const daQuais = (est) => (QUAIS[est.quais] || QUAIS.todas)[1];
  // (30/12/2026, a etapa 14) "quais OS" de uma lista, guardado por lista e escolha: a lista nova a cada desenho fazia a
  // conta guardada por lista (contaProg) começar do zero a cada troca de aba
  const QUAIS_DE = new WeakMap();
  const soQuais = (lista, est) => {
    let m = QUAIS_DE.get(lista);
    if (!m) { m = new Map(); QUAIS_DE.set(lista, m); }
    const k = QUAIS[est.quais] ? est.quais : 'todas';
    if (!m.has(k)) m.set(k, lista.filter(daQuais(est)));
    return m.get(k);
  };
  const segQuaisDe = (est) => el('div', { class: 'seg', role: 'group', 'aria-label': 'Quais OS' }, ...Object.entries(QUAIS).map(([kk, [rot]]) =>
    el('button', { type: 'button', 'aria-pressed': String((est.quais || 'todas') === kk), text: rot, on: { click: () => { est.quais = kk; zerarPaginas(); desenhar(); } } })));

  // (11/11/2026) dentro do período: os dias (até 14), as semanas (até 120 dias) ou os meses — cortados nele
  function partesDoPeriodo(sel) {
    const dias = Math.round((t(sel.ate) - t(sel.de)) / DIA) + 1;
    if (dias <= 1) return null;
    const subs = [];
    if (dias <= 14) {
      for (let i = 0; i < dias; i++) subs.push(periodoDe('dia', iso(t(sel.de) + i * DIA)));
      return { esc: 'dia', tit: sel.unidade === 'semana' ? 'Dia a dia da semana' : 'Dia a dia do período', subs };
    }
    const esc = dias <= 120 ? 'semana' : 'mes';
    for (let d = sel.de; d <= sel.ate && subs.length < 36; d = andar(esc, d, 1)) {
      const w = periodoDe(esc, d), de = w.de < sel.de ? sel.de : w.de, ate = w.ate > sel.ate ? sel.ate : w.ate;
      subs.push({ ...w, de, ate, fechAte: w.ate, sub: `${dm(de)} a ${dm(ate)}` });
    }
    return { esc, tit: esc === 'semana' ? (sel.unidade === 'mes' ? 'Semana a semana do mês' : 'Semana a semana do período') : 'Mês a mês do período', subs };
  }

  // ── Programação (11/11/2026): sobre o período da barra, três contas que não se misturam:
  //   programada — a data programada (P. In. Man.) cai no período;
  //   executada  — serviço feito: encerrada no Protheus, ou aberta com o fim real da manutenção (R. Fim Man.);
  //   encerrada  — Término = Sim no Protheus (no período: até o último dia dele).
  // A OS encerrada no período sem estar programada para ele é extra programação: nunca conta como programada.
  // Embaixo, o movimento da carteira no período (abertura e fim) — a mesma conta do Avanço.
  /** O cartão da aderência da semana pelo plano de segunda (19/11/2026): as corretivas em números e as preventivas à
   *  parte, com a mesma regra; embaixo, o tamanho do plano pela data programada de hoje, para comparar. */
  function cartaoAderencia(ad, sel, x, irLista) {
    if (!ad) return null;
    const art = (nota, ...c) => el('article', { class: 'cartao c12', id: 'pg-ader', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Aderência da semana · plano de segunda' }), el('p', { class: 'nota', text: nota })), el('div', { class: 'acoes' })), ...c);
    if (ad.estado === 'carregando') return art('Buscando a cópia do painel de segunda…');
    if (ad.estado === 'erro') return art(`Não deu para abrir a cópia de segunda (${ad.erro}). Os números abaixo são pela data programada de hoje.`);
    if (ad.estado === 'sem') return art(`Não há cópia do painel guardada desta semana${ad.primeira ? ` (a mais antiga é de ${br(ad.primeira)})` : ''}: ` +
      'os números abaixo são pela data programada de hoje.');
    const { C, P, copia } = ad, passou = C.passou;
    const quando = `${ad.quando === 'segunda' ? 'a cópia publicada na segunda' : ad.quando === 'antes' ? 'a última cópia antes da semana (não houve atualização na segunda)'
      : 'a primeira cópia da semana (não houve atualização na segunda)'}, ${dm(copia.dia)}${copia.hora ? ' às ' + copia.hora : ''}`;
    const pcN = (v) => (v == null ? '—' : pc.format(v));
    const naoC = C.depois + C.naoFeitas;
    const kpis = el('div', { class: 'kpis pg-kpis pg-ader-kpis' },
      kpiCom('No plano de segunda', nf.format(C.conta), 'corretivas com data na semana e executante', COR.prog, { fazer: () => irLista('plano') }),
      kpiCom('Cumpridas', nf.format(C.cumpridas), 'terminaram dentro da semana', COR.F, { fazer: () => irLista('cumpridas') }),
      passou ? kpiCom('Não cumpridas', nf.format(naoC), `${nf.format(C.depois)} terminaram depois · ${nf.format(C.naoFeitas)} não terminaram` +
        (C.remarcadas ? ` (${nf.format(C.remarcadas)} remarcadas)` : ''), COR.alerta, { cls: naoC ? 'ruim' : '', fazer: () => irLista('naoCumpridas') })
        : kpiCom('Pendentes do plano', nf.format(C.pendentes), 'ainda não terminaram: a semana está em curso', COR.A, { fazer: () => irLista('naoCumpridas') }),
      kpiCom('Aderência', pcN(C.aderencia), C.conta ? `cumpridas ÷ plano${passou ? '' : ' (até agora)'}` : 'nada no plano de segunda', null,
        { cls: C.aderencia != null && C.aderencia >= 0.8 ? 'bom' : '' }),
      kpiCom('Incluídas na semana', nf.format(C.incluidas), `${nf.format(C.incluidasFeitas)} já terminaram · fora da conta`, 'var(--nova)', { fazer: () => irLista('incluidas') }));
    const fora = [[C.canceladas, 'cancelada depois de programada', 'canceladas depois de programadas'], [C.antes, 'terminou antes da semana (o fim foi lançado depois)', 'terminaram antes da semana (o fim foi lançado depois)'],
      [C.fora, 'saiu do painel', 'saíram do painel']].filter((q) => q[0]).map(([n, um, v]) => plural(n, um, v));
    const prev = el('p', { class: 'nota pg-ader-prev' }, el('b', { text: 'Preventivas, à parte: ' }),
      P.conta ? `${pcN(P.aderencia)} de aderência — ${nf.format(P.cumpridas)} de ${plural(P.conta, 'no plano', 'no plano')} cumpridas` +
        (passou ? (P.depois + P.naoFeitas ? ` · ${nf.format(P.depois + P.naoFeitas)} não cumpridas` : '') : P.pendentes ? ` · ${nf.format(P.pendentes)} pendentes` : '')
        : 'nenhuma no plano de segunda', P.incluidas ? ` · ${plural(P.incluidas, 'incluída', 'incluídas')} na semana` : '',
      (ad.semExecP || []).length ? ` · ${nf.format(ad.semExecP.length)} com a data na semana e ninguém na STL na cópia, fora do plano` : '', ' (a lista delas fica na aba OS preventivas).');
    // (19/11/2026) as corretivas que tinham a data na semana e ninguém na STL na cópia: fora do plano, com a lista
    const nSemC = (ad.semExecC || []).length, incK = new Set(C.listas.incluidas), ganharam = (ad.semExecC || []).filter((k) => incK.has(k)).length;
    const semLinha = nSemC ? el('p', { class: 'nota pg-ader-semexec' }, el('b', { text: 'Fora do plano por falta de executante: ' }),
      `${plural(nSemC, 'corretiva tinha', 'corretivas tinham')} a data programada na semana e ninguém na STL na cópia de segunda` +
      (ganharam ? ` — ${ganharam === 1 ? '1 ganhou executante depois e está' : `${nf.format(ganharam)} ganharam executante depois e estão`} nas incluídas` : '') + '. ',
      el('button', { type: 'button', class: 'concil-ver', text: 'Ver quais', on: { click: () => irLista('semExecSeg') } })) : null;
    const hoje = el('p', { class: 'nota pg-ader-hoje' }, `Pela data programada de hoje, a semana tem ${plural(x.n, 'corretiva programada', 'corretivas programadas')} ` +
      `(${x.n ? pc.format(x.exec / x.n) : '—'} executadas) — os números de baixo. A diferença são as incluídas durante a semana (as abertas nela, ` +
      'que vêm com a data programada igual à abertura, e as que ganharam a data ou o executante depois de segunda).' + (fora.length ? ` Fora da conta: ${fora.join(' · ')}.` : ''));
    const regras = el('details', { class: 'regra-mais pg-regras' }, el('summary', { text: 'Como é contado' }), el('ul', { class: 'pg-limite' },
      el('li', { text: 'O plano: as OS com a data programada (P. In. Man.) na semana e executante (alguém da equipe ou terceiro na STL) na cópia do painel publicada na segunda — a primeira do dia. Sem atualização na segunda, vale a última da semana anterior.' }),
      el('li', { text: 'Cumprida: terminou dentro da semana — encerrada com o fim da manutenção nela, ou ainda aberta com o fim real lançado nela.' }),
      el('li', { text: 'Incluídas na semana: as que passaram a ter a data na semana depois da cópia de segunda. Aparecem à parte e não entram na aderência.' }),
      el('li', { text: 'Fora do plano por falta de executante: as que tinham a data programada na semana na cópia de segunda e ninguém na STL. Contadas à parte, para conferir a programação no Protheus.' }),
      el('li', { text: 'Corretivas e preventivas têm cada uma a sua conta. Os filtros da barra valem; o botão Todas / Com executante / Sem executante, não (o plano já é o com executante).' })));
    return art(`${sel.rot} · plano: ${quando}`, kpis, semLinha, prev, hoje, regras);
  }

  // (02/12/2026, pedido do Mateus) as reprogramações do período: o Protheus não guarda a data programada de antes, então
  // o painel compara a de cada corretiva em aberto a cada atualização (js/os/reprogramacoes.js) e conta aqui o que mudou
  // nas atualizações de dentro do período. `rp` e `rpA`: o RPm.doPeriodo do período e do anterior; `cobre`: o histórico
  // começa antes do período (e `cobreAnt`, antes do anterior — sem isso, não compara).
  function cartaoReprog(rp, rpA, sel, rotPP, irLista, { cobre, cobreAnt }) {
    const art = (...c) => el('article', { class: 'cartao c12', id: 'pg-reprog', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Reprogramações' }),
        el('p', { class: 'nota', text: sel.rot })), el('div', { class: 'acoes' })), ...c);
    if (!HIST_RP) return art(el('p', { class: 'nota pg-rp-sem' }, 'O Protheus não guarda a data programada de antes (o Motivo Repr. vem vazio e a data é trocada no lugar). ' +
      'A partir da próxima atualização com o Protheus, o painel compara a data programada de cada OS com a das cópias guardadas e mostra aqui o que foi reprogramado.'));
    const nf0 = (v) => nf.format(v);
    const peAdiada = rp.adiamentos ? [`em média ${nh.format(rp.mediaDias)} ${rp.mediaDias === 1 ? 'dia' : 'dias'} para depois`,
      rp.adiamentos > rp.adiada.size ? plural(rp.adiamentos, 'adiamento', 'adiamentos') : '', rp.maisDeUma ? `${nf.format(rp.maisDeUma)} mais de uma vez` : ''].filter(Boolean).join(' · ')
      : 'a data programada foi para depois';
    const kpis = el('div', { class: 'kpis rp-kpis' },
      kpiCom('Reprogramadas', nf.format(rp.adiada.size), peAdiada, COR.nprog,
        { fazer: () => irLista('reprog'), comp: cobre && cobreAnt ? comparacao(rp.adiada.size, rpA.adiada.size, 'menos', nf0, rotPP) : null }),
      kpiCom('Antecipadas', nf.format(rp.antecipada.size), 'a data programada veio para antes', COR.prog, { fazer: () => irLista('antecip') }),
      kpiCom('Tiradas da programação', nf.format(rp.tirada.size), 'tinham data programada e ficaram sem', COR.ctx, { fazer: () => irLista('tiradas') }),
      kpiCom('Ganharam data', nf.format(rp.programada.size), 'estavam sem data programada e passaram a ter', 'var(--nova)', { fazer: () => irLista('ganharam') }));
    const inicio = RP_DESDE ? `O histórico começa na atualização de ${br(RP_DESDE)}` : 'O histórico começa nesta atualização';
    const aviso = !cobre ? el('p', { class: 'nota pg-rp-desde' }, `${inicio}: os números deste período podem estar incompletos.`) : null;
    const regras = el('details', { class: 'regra-mais pg-regras' }, el('summary', { text: 'Como é contado' }), el('ul', { class: 'pg-limite' },
      el('li', { text: 'O Protheus não guarda a data programada de antes: o Motivo Repr. vem vazio e a data é trocada no lugar. A cada atualização com o Protheus, o painel compara a data programada de cada corretiva em aberto com a da atualização anterior e guarda o que mudou.' }),
      el('li', { text: 'A data programada é a P. In. Man. da STJ quando é diferente da abertura; se não, a primeira previsão de mão de obra na STL fora do dia da abertura. A data no dia da abertura não conta: é a que o Protheus põe sozinho quando ninguém escolhe (na P. In. Man. e, quase sempre, na previsão da STL).' }),
      el('li', { text: 'Reprogramada: a data foi para depois. Antecipada: veio para antes. Tirada da programação: tinha data e ficou sem. Ganhou data: não tinha e passou a ter. A média é dos dias que a data andou para depois.' }),
      el('li', { text: 'A OS encerrada entre uma atualização e a seguinte fica de fora: ao encerrar, a data costuma ir para o dia do serviço, e isso não é reprogramar.' }),
      el('li', { text: `No período: pelo dia do export em que a mudança apareceu. Quem mudou e por quê, o Protheus não diz. ${inicio}: o que mudou antes, o painel não tem como saber.` })));
    return art(kpis, aviso, regras);
  }
  function desenharProg() {
    const raiz = $('#programacao');
    const pg = V.pg;
    const todas = soQuais(semSituacao().todas, pg);
    const sel = periodoSel(), passou = sel.ate < D.base;
    const x = contaProg(todas, sel);
    const mv = movimentoDe(todas, sel.de, sel.ate);
    // para comparar: as programadas do período anterior inteiro; o movimento, nos mesmos dias
    const pp = periodoAndado(-1), xA = contaProg(todas, { de: pp.desde, ate: pp.ate });
    const pa = IND.anterior({ desde: sel.de, ate: sel.ate, base: D.base, unidade: sel.unidade });
    const mvA = movimentoDe(todas, pa.desde, pa.ate);
    // (21/12/2026) as encerradas do período anterior pela mesma conta das de agora (IND.progFin), e não pelo movimento:
    // as duas só diferem na OS sem data de abertura, mas a comparação tem de ser de igual para igual
    const finA = IND.progFin(todas, { de: pa.desde, ate: pa.ate, ic: IC }).fin;
    const rotPP = `${dm(pp.desde)} a ${dm(pp.ate)}`, rotPA = `${dm(pa.desde)} a ${dm(pa.ate)}`;
    const temFimReal = D.os.some((a) => a.length > 22);
    const pct = (v) => pctDe(v, x.n), nf0 = (v) => nf.format(v);
    // (19/11/2026) a aderência pelo plano de segunda: só quando o período é uma semana inteira, de segunda a domingo
    const ad = MOSTRAR_PLANO_DE_SEGUNDA && ehSemana(sel) ? aderDaSemana(sel.de) : null, adOk = !!ad && ad.estado === 'ok';
    // (19/11/2026) executada é a que terminou dentro do período; a que já tinha terminado antes dele (o fim lançado
    // depois) fica fora da conta, à parte — as mesmas contas do IND.progFin
    const fechAte = sel.fechAte || sel.ate;
    const antesP = (o) => { const f = IND.terminouEm(o); return !!f && f < sel.de; };
    const execP = (o) => { const f = IND.terminouEm(o); return !!f && f >= sel.de && f <= fechAte; };
    const progs = doPeriodo(todas, sel).filter((o) => !antesP(o));
    const pend = progs.filter((o) => !execP(o)), nA = pend.filter((o) => o.sit === 'A').length, nP = pend.filter((o) => o.sit === 'P').length, nD = pend.length - nA - nP;
    const fech = x.prazo + x.depois;
    const conclusao = x.n ? fech / x.n : null, conclusaoA = xA.n ? (xA.prazo + xA.depois) / xA.n : null;
    const irLista = (g) => { (V.cart.prog || (V.cart.prog = { lim: PASSO() })).g = g; MAIS['pg-lista'] = true; V.rolar = 'pg-lista'; desenhar(); };
    const rotPend = passou ? 'Não executadas' : 'Pendentes de execução';
    // (13/11/2026) quatro números à vista: programadas, executadas, pendentes de execução e o % de execução
    // (executadas ÷ programadas — as contas de sempre, do IND.progFin)
    const execPct = x.n ? x.exec / x.n : null, execPctA = xA.n ? xA.exec / xA.n : null;
    const kProg = el('div', { class: 'kpis pg-kpis pg-top' },
      kpiCom('Programadas', nf.format(x.n), 'data no período e executante', COR.prog,
        { fazer: () => irLista('prog'), comp: comparacao(x.n, xA.n, null, nf0, rotPP) }),
      kpiCom('Executadas', nf.format(x.exec), temFimReal ? `no período · ${nf.format(x.prazo)} encerradas · ${nf.format(x.execAbertas)} sem encerrar` : 'encerradas no período',
        COR.F, { fazer: () => irLista('exec') }),
      kpiCom(rotPend, nf.format(pend.length), `${plural(nA, 'liberada', 'liberadas')} · ${plural(nP, 'não liberada', 'não liberadas')}` + (nD ? ` · ${nf.format(nD)} encerradas depois` : ''),
        passou && pend.length ? COR.alerta : COR.A,
        { cls: passou && pend.length ? 'ruim' : '', fazer: () => irLista('pend') }),
      kpiCom('Execução', execPct == null ? '—' : pc.format(execPct), x.n ? 'executadas ÷ programadas' : 'nada programado no período', null,
        { cls: execPct != null && execPct >= 0.8 ? 'bom' : '', comp: comparacao(execPct, execPctA, 'mais', (v) => pc.format(v), rotPP) }));
    const kMov = el('div', { class: 'kpis mini pg-kpis pg-mov' },
      kpiCom('Conclusão', conclusao == null ? '—' : pc.format(conclusao), x.n ? `encerradas ÷ programadas (${nf.format(fech)} de ${nf.format(x.n)}) · no período ${pct(x.prazo)}` : 'nada programado no período', COR.F,
        { fazer: () => irLista('fech'), comp: comparacao(conclusao, conclusaoA, 'mais', (v) => pc.format(v), rotPP) }),
      kpiCom('Novas no período', mais(mv.entradas), 'abertas no Protheus, pela data de abertura', 'var(--nova)',
        { fazer: () => irLista('novas'), comp: comparacao(mv.entradas, mvA.entradas, null, nf0, rotPA) }),
      kpiCom('Encerradas no período', menos(x.fin), `${nf.format(x.finProg)} da programação · ${nf.format(x.finFora)} extra programação`, COR.F,
        { fazer: () => irLista('fin'), comp: comparacao(x.fin, finA, 'mais', nf0, rotPA) }),
      kpiCom('Antigas encerradas', nf.format(mv.saidasAntigas), `em aberto em ${dm(mv.vespera)}, encerradas no período`, COR.A, { fazer: () => irLista('antigas') }),
      kpiCom('Extra programação', nf.format(x.finFora), 'encerradas no período sem estar programadas para ele', COR.nprog, { fazer: () => irLista('extra') }));
    // o avanço das programadas numa barra só: encerradas, executadas sem encerrar e pendentes
    const partesAv = [['Encerradas no período', x.prazo, COR.F, 'fech'], ['Encerradas depois do período', x.depois, COR_DEPOIS, 'fech'],
      ['Executadas, sem encerrar', x.execAbertas, COR.ctx, 'execAb'],
      [`${passou ? 'Não executadas' : 'Pendentes'}: liberadas`, nA, COR.A, 'abA'], [`${passou ? 'Não executadas' : 'Pendentes'}: não liberadas`, nP, COR.P, 'abP']];
    const avanco = x.n ? el('div', { class: 'pg-avanco' },
      el('p', { class: 'pg-avanco-tit' }, el('b', { text: `${nf.format(x.exec)} de ${plural(x.n, 'programada', 'programadas')} executadas (${pct(x.exec)})` }),
        el('span', { text: ` · ${nf.format(fech)} já encerradas no Protheus (${pct(fech)})` })),
      el('div', { class: 'pg-avanco-barra' }, ...partesAv.filter((q) => q[1]).map(([rot, v, cor, g]) =>
        el('button', { type: 'button', class: 'pg-parte', style: `flex:${v} 1 0;background:${cor};color:${tintaDe(cor)}`, title: `${rot}: ${nf.format(v)} — ver na lista`,
          'aria-label': `${rot}: ${nf.format(v)}`, on: { click: () => irLista(g) } }, v / x.n >= 0.06 ? nf.format(v) : ''))),
      el('div', { class: 'legenda' }, ...partesAv.filter((q) => q[1] || q[3] !== 'execAb').map(([rot, v, cor]) => el('span', {}, el('i', { style: 'background:' + cor }), el('span', { text: `${rot}: ` }), el('b', { text: nf.format(v) })))),
      !fech && !passou ? el('p', { class: 'nota', text: 'Nenhuma encerrou ainda: encerrada é a OS com Término = Sim no Protheus.' }) : null) : null;
    // as com data no período e sem ninguém na STL: não contam como programadas, mas não somem
    // (30/12/2026, a etapa 7) uma linha curta cada, com o número em negrito; o porquê está no Como é contado, logo abaixo
    const verQuais = (g) => el('button', { type: 'button', class: 'concil-ver', text: 'Ver quais', on: { click: () => irLista(g) } });
    const semExecNota = x.semExec ? el('p', { class: 'nota pg-semexec' }, el('b', { text: `${nf.format(x.semExec)} OS` }),
      ` com a data no período e ninguém na STL: ${x.semExec === 1 ? 'não conta como programada' : 'não contam como programadas'}. `, verQuais('semExec')) : null;
    // (19/11/2026) as com a data no período que já tinham terminado antes dele: fora da conta, mas à vista
    const antesNota = x.antes ? el('p', { class: 'nota pg-antes' }, el('b', { text: `${nf.format(x.antes)} OS` }),
      ` com a data no período ${x.antes === 1 ? 'já tinha' : 'já tinham'} terminado antes dele: ${x.antes === 1 ? 'fica' : 'ficam'} fora da conta. `, verQuais('antes')) : null;
    const extraNota = x.finFora ? el('p', { class: 'nota pg-extra' }, el('b', { text: `${nf.format(x.finFora)} OS` }),
      ` ${x.finFora === 1 ? 'encerrada' : 'encerradas'} no período sem estar ${x.finFora === 1 ? 'programada' : 'programadas'}: extra programação. `, verQuais('extra')) : null;
    const avisos = semExecNota || antesNota || extraNota ? el('div', { class: 'pg-avisos' }, semExecNota, antesNota, extraNota) : null;
    const limite = el('details', { class: 'regra-mais pg-regras' }, el('summary', { text: 'Como é contado' }), el('ul', { class: 'pg-limite' },
      el('li', { text: 'Programada: a data programada (P. In. Man. ou previsão da mão de obra na STL) cai no período e há quem execute — alguém da equipe ou terceiro na STL. Sem executante, a OS não conta como programada. A OS encerrada no período sem estar programada nele é extra programação.' }),
      el('li', { text: 'Semana fechada fica congelada (02/12/2026): as programadas são as que estavam programadas para ela na última atualização com o Protheus de dentro dela — a OS reprogramada depois continua contando na semana em que estava. O que aconteceu com elas (executada, fechada depois, ainda aberta) vem dos dados de hoje. A semana sem atualização dentro dela é contada com as datas de hoje.' }),
      el('li', { text: 'Da semana de 23/11/2026 em diante, a data no dia da abertura não conta como programação: é a que o Protheus põe sozinho quando ninguém escolhe o dia, na P. In. Man. e na previsão da STL — a OS aberta e feita sem data escolhida é extra programação. Nas semanas de antes ela conta: a programação ainda não marcava a data no calendário.' }),
      el('li', { text: 'Desde 29/12/2026: na OS da categoria Programada, a data no dia da abertura conta — quem abre a OS como Programada para o próprio dia programou; a Emergencial aberta e feita no dia continua extra programação. E o dia da abertura, para essa regra, é o da liberação quando ela veio antes da Dt. Original: o Protheus muda a Dt. Original ao reprogramar ou encerrar a OS programada, e a feita no dia programado saía da programação.' +
        // (29/12/2026) as congeladas com a regra de antes se refazem na próxima atualização (IND.REGRA_CONGELADAS)
        (!IC ? '' : D.congeladas_regra === IND.REGRA_CONGELADAS ? ' As semanas congeladas seguem esta regra: foram refeitas com as cópias guardadas.'
          : ' As semanas congeladas ainda estão com a regra de antes: a próxima atualização com o Protheus as refaz com as cópias guardadas.') }),
      el('li', { text: temFimReal ? 'Executada: terminou dentro do período — encerrada no Protheus com o fim nele, ou aberta com o fim real da manutenção (R. Fim Man.) lançado nele.'
        : 'Executada: por ora, só a encerrada no Protheus dentro do período. O fim real da manutenção das OS abertas (R. Fim Man.) passa a contar a partir da próxima atualização.' }),
      el('li', { text: 'A OS com a data no período que já tinha terminado antes dele (o fim foi lançado depois) fica fora da conta, à parte — como na aderência pelo plano de segunda.' }),
      el('li', { text: 'Ninguém na STL: nem alguém da equipe nem terceiro. A OS com a data no período e sem ninguém fica à parte, na linha de cima, e não conta como programada.' }),
      el('li', { text: 'Abertas e encerradas no período: pela data de abertura e pela data de fim — a mesma conta do Avanço.' })));
    const topo = el('article', { class: 'cartao c12', id: 'pg-topo', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Programação' }),
        el('p', { class: 'nota', text: `${sel.rot} · comparado com ${rotPP}` + (x.congelada ? ` · semana congelada: programadas da atualização de ${dm(x.congelada.base)}` : ''), title: 'A data programada é a previsão de início da manutenção no Protheus ou a previsão da mão de obra na STL; da semana de 23/11/2026 em diante, a do dia da abertura não conta (é a que o Protheus põe quando ninguém escolhe o dia), a não ser na OS da categoria Programada.' })),
        el('div', { class: 'acoes' }, botaoProgSemana(), el('div', { class: 'ctl' }, segQuaisDe(pg)))),
      kProg, avanco, avisos, limite);
    // (02/12/2026) as reprogramações do período, das OS da tela (os filtros valem), pelo dia do export
    const kTela = new Set(todas.map((o) => o.k));
    const rp = RPm.doPeriodo(HIST_RP, { de: sel.de, ate: sel.ate, chaves: kTela }), rpA = RPm.doPeriodo(HIST_RP, { de: pp.desde, ate: pp.ate, chaves: kTela });
    const rpCobre = (de) => !!RP_DESDE && RP_DESDE < de;
    const reprog = cartaoReprog(rp, rpA, sel, rotPP, irLista, { cobre: rpCobre(sel.de), cobreAnt: rpCobre(pp.desde) });
    const rpK = new Set([...rp.adiada, ...rp.antecipada, ...rp.tirada, ...rp.programada]);
    const carteiraPer = el('article', { class: 'cartao c12', id: 'pg-carteira', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Encerramento e carteira no período' }),
        el('p', { class: 'nota', text: `${sel.rot} · encerrada é a OS com Término = Sim no Protheus` })), el('div', { class: 'acoes' })), kMov);
    // a série: as programadas e as encerradas de cada período até o escolhido, e os 2 seguintes (já programados)
    const esc = escSerie(sel);
    const janela = janelaDe(sel, esc, 2).map((b) => contaProg(todas, b));
    const gSeq = el('div', { class: 'graf rolar-x' }), gSeqFin = el('div', { class: 'graf rolar-x' });
    const itemLeg = (nome, cor) => el('span', {}, el('i', { style: 'background:' + cor }), nome);
    const seq = el('article', { class: 'cartao c12', id: 'pg-seq', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Programadas × executadas · ' + ESC_ROT[esc] }),
        el('p', { class: 'nota', text: 'o % embaixo de cada coluna: executadas ÷ programadas' })),
        el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segSerie(sel)))),
      el('div', { class: 'legenda' }, ...itensExec(esc)), gSeq,
      comoContado(['Programadas: as OS com a data programada no período e alguém na STL (a conta dos números de cima). Executadas: as que terminaram dentro do período.',
        'Em cima das executadas, as programadas encerradas depois do período. Embaixo, o % executado no período; o período em curso fica sem %, e os que vêm ainda não têm o que contar.',
        comoTroca(janela), 'O clique numa coluna leva a Programação para aquele período.']));
    const seqFin = el('article', { class: 'cartao c12', id: 'pg-seq-fin', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Programadas e encerradas · ' + ESC_ROT[esc] }),
        el('p', { class: 'nota', text: 'o % embaixo de cada coluna: programadas encerradas no período' })),
        el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segSerie(sel)))),
      legendaPF(), gSeqFin,
      comoContado(['À esquerda, as programadas; à direita, as encerradas no período — as da programação e as da extra programação (encerradas sem estar programadas).',
        'Embaixo, o % das programadas encerradas no período.',
        comoTroca(janela), 'A parte da extra programação abre a lista delas naquele período; o resto da coluna leva a Programação para ele.']));
    // dentro do período: os dias, as semanas ou os meses
    const dp = partesDoPeriodo(sel);
    let det = null, gDet = null, subs = [];
    if (dp) {
      subs = dp.subs.map((q) => contaProg(todas, q));
      gDet = el('div', { class: 'graf rolar-x' });
      det = el('article', { class: 'cartao c12', 'data-imagem': true },
        el('div', { class: 'cab' }, el('div', {}, el('h2', { text: dp.tit }), el('p', { class: 'nota', text: sel.rot })), el('div', { class: 'acoes' })),
        legendaPF(), gDet);
    }
    // quem e onde: por executante ou por frota, no período
    const por = pg.por || 'exec';
    const segPor = el('div', { class: 'seg', role: 'group', 'aria-label': 'Agrupar por' }, ...[['exec', 'Executante'], ['frota', 'Frota']].map(([kk, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(por === kk), text: rot, on: { click: () => { pg.por = kk; desenhar(); } } })));
    const tPor = el('div', { class: 'bt-rolagem' });
    const quem = el('article', { class: 'cartao c12', id: 'pg-exec', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Por ' + (por === 'exec' ? 'executante' : 'frota') + ' · ' + sel.rot })), el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segPor))),
      tPor);
    const lista = el('article', { class: 'cartao c12', id: 'pg-lista' });
    // (19/11/2026, pedido do Mateus) o que está programado para a próxima semana — a do calendário, depois da de hoje:
    // dia a dia, as em aberto com data (P. In. Man. ou previsão da STL) e executante, e à parte as com data e sem ninguém
    const hojeReal = hojeDeVerdade();
    const proxSeg = iso(segundaDe(t(hojeReal > D.base ? hojeReal : D.base)) + 7 * DIA), proxDom = iso(t(proxSeg) + 6 * DIA);
    const naProx = (o) => o.sit !== 'F' && IND.programadaEntre(o, proxSeg, proxDom);
    const proxProg = todas.filter((o) => naProx(o) && IND.contaComoProgramada(o)), proxSem = todas.filter((o) => naProx(o) && !IND.contaComoProgramada(o));
    const diaDe = (o) => IND.datasProgramadas(o).filter((d) => d >= proxSeg && d <= proxDom).sort()[0];
    const diasProx = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((curto, i) => ({ chave: iso(t(proxSeg) + i * DIA), curto, n: 0, sem: 0 }));
    for (const o of proxProg) { const l = diasProx.find((y) => y.chave === diaDe(o)); if (l) l.n++; }
    for (const o of proxSem) { const l = diasProx.find((y) => y.chave === diaDe(o)); if (l) l.sem++; }
    const temProx = proxProg.length + proxSem.length > 0, gProx = el('div', { class: 'graf rolar-x' });
    // (30/12/2026, a etapa 11) a semana em curso dia a dia — a do export, ou a de hoje se ele é de antes —, ao lado da
    // próxima: as programadas da semana, as mesmas da conta e da folha, cada uma no dia dela (IND.semanaDiaADia), com o que
    // terminou até o dia; o que ficou de um dia antes do export, sem executar, à vista com o Ver quais. É a escolha de
    // começo (`pg.semana`); o relatório leva a próxima semana, como antes
    const semSeg = iso(segundaDe(t(hojeReal > D.base ? hojeReal : D.base))), semDom = iso(t(semSeg) + 6 * DIA);
    const SD = IND.semanaDiaADia(todas, { de: semSeg, base: D.base, ic: IC });
    const temSem = SD.prog.length + SD.sem.length > 0, gSem = el('div', { class: 'graf rolar-x' });
    const diaSemK = new Map(SD.prog.map((p) => [p.o.k, p.dia])), ficK = new Set(SD.ficaram.map((p) => p.o.k));
    const qualSem = abrirTudo ? 'prox' : pg.semana === 'prox' ? 'prox' : 'esta', naEsta = qualSem === 'esta', tem = naEsta ? temSem : temProx;
    // (21/12/2026, a etapa 4 da auditoria, aprovada pelo Mateus) a próxima semana por dia (o gráfico) ou por executante (a
    // tabela: as OS e as horas previstas de cada um, IND.cargaPorExecutante), para decidir no Protheus quem está cheio e quem
    // tem folga. No relatório vai sempre o gráfico (a tabela não vira imagem): `abrirTudo` só vale enquanto as abas se
    // desenham para a captura — o desenho que devolve a tela, no fim, já volta à escolha da pessoa
    const porProx = abrirTudo ? 'dia' : pg.prox === 'exec' ? 'exec' : 'dia', tProx = el('div', { class: 'bt-rolagem' });
    const segSem = el('div', { class: 'seg', role: 'group', 'aria-label': 'Qual semana' }, ...[['esta', 'Esta semana'], ['prox', 'Próxima semana']].map(([kk, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(qualSem === kk), text: rot, on: { click: () => { pg.semana = kk; desenhar(); } } })));
    const segProx = el('div', { class: 'seg', role: 'group', 'aria-label': naEsta ? 'Ver esta semana' : 'Ver a próxima semana' }, ...[['dia', 'Por dia'], ['exec', 'Por executante']].map(([kk, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(porProx === kk), text: rot, on: { click: () => { pg.prox = kk; desenhar(); } } })));
    const antesDoExport = SD.dias.some((x) => x.chave < D.base && x.n);
    const linhaEsta = !temSem ? el('p', { class: 'nota', text: 'Nada programado no Protheus para esta semana: nenhuma OS com a data programada (P. In. Man.) ou uma previsão na STL nesses dias.' })
      : SD.ficaram.length ? el('p', { class: 'pg-prox-tit' }, el('b', { text: plural(SD.ficaram.length, 'OS', 'OS') }),
        ` de ${SD.ficaram.length === 1 ? 'um dia' : 'dias'} antes de ${dm(D.base)} ainda sem executar` +
        (SD.sem.length ? ` · ${plural(SD.sem.length, 'com data e sem ninguém na STL', 'com data e sem ninguém na STL')}` : '') + ' ',
        el('button', { type: 'button', class: 'concil-ver', text: 'Ver quais', on: { click: () => irLista('ficaram') } }))
      : el('p', { class: 'pg-prox-tit', text: (antesDoExport ? `Nada ficou para trás: as programadas de antes de ${dm(D.base)} terminaram.` : `${plural(SD.prog.length, 'OS programada', 'OS programadas')} na semana.`) +
        (SD.sem.length ? ` · ${plural(SD.sem.length, 'com data e sem ninguém na STL', 'com data e sem ninguém na STL')}` : '') });
    const linhaProx = temProx ? el('p', { class: 'pg-prox-tit' }, el('b', { text: plural(proxProg.length, 'OS programada', 'OS programadas') }),
      ` em ${plural(new Set(proxProg.map((o) => o.frota)).size, 'frota', 'frotas')}` +
      (proxSem.length ? ` · ${plural(proxSem.length, 'com data e sem ninguém na STL', 'com data e sem ninguém na STL')}` : '') + ' ',
      el('button', { type: 'button', class: 'concil-ver', text: 'Ver quais', on: { click: () => irLista('proxima') } }))
      : el('p', { class: 'nota', text: 'Nada programado no Protheus para a próxima semana ainda: nenhuma OS em aberto com a data programada (P. In. Man.) ou uma previsão na STL nesses dias.' });
    const proxima = el('article', { class: 'cartao c12', id: 'pg-prox', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: naEsta ? 'Esta semana, dia a dia' : 'Programado para a próxima semana' }),
        el('p', { class: 'nota', text: naEsta ? `${dm(semSeg)} a ${dm(semDom)} · as OS programadas de cada dia e o que terminou até ${dm(D.base)}`
          : `${dm(proxSeg)} a ${dm(proxDom)} · data programada na STJ ou previsão na STL, das OS em aberto` })),
        el('div', { class: 'acoes' }, ...(tem ? [botaoProgSemana(naEsta ? 'atual' : 'prox')] : []), el('div', { class: 'ctl' }, segSem, ...(tem ? [segProx] : [])))),
      naEsta ? linhaEsta : linhaProx,
      tem && porProx === 'dia' ? el('div', { class: 'legenda' }, ...(naEsta ? itensExec('dia')
        : [itemLeg('Programadas (com executante)', COR.prog), itemLeg('Com data, sem ninguém na STL', COR.alerta)])) : null,
      tem ? (porProx === 'dia' ? (naEsta ? gSem : gProx) : tProx) : null,
      tem && porProx === 'exec' ? el('p', { class: 'nota pg-prox-nota', text: 'Cada OS conta para cada pessoa da equipe na STL; sem ninguém da equipe, para a terceirizada ou para a sem executante. ' +
        'As horas são as previstas da pessoa na OS, inteiras: a STL não as divide por dia.' }) : null,
      naEsta && tem ? comoContado(['Cada OS programada para a semana (a data na STJ ou uma previsão na STL, e alguém na STL) conta uma vez, no dia dela: as mesmas OS dos números de cima, na semana, e da folha do Imprimir a semana.',
        'Executadas: as que terminaram até o dia delas (encerradas, ou abertas com o fim real lançado); a que terminou antes do dia, dentro da semana, conta como executada. Encerradas depois: no Protheus, depois do dia.',
        `Ficaram para trás: as de um dia antes do export (${dm(D.base)}) que ainda não terminaram. As do dia do export ainda contam como pendentes.`,
        'Um clique no dia abre a lista das OS dele.']) : null);
    // (21/12/2026, a etapa 4 da auditoria, aprovada pelo Mateus) o que falta programar no Protheus, no export de agora (não
    // depende do período): das liberadas em aberto, as sem data programada, as com data e sem executante e as com a data
    // passada sem terminar (IND.aProgramar). As não liberadas ficam fora, contadas numa nota: só se programa o que está liberado
    const AP = IND.aProgramar(todas, D.base);
    const apK = { semData: new Set(AP.semData.map((o) => o.k)), semExec: new Set(AP.semExec.map((o) => o.k)), passou: new Set(AP.passou.map((o) => o.k)) };
    const aProg = el('article', { class: 'cartao c12', id: 'pg-aprog', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'A programar' }),
        el('p', { class: 'nota', text: `Das OS liberadas em aberto no export de ${dm(D.base)}, as que ainda pedem programação no Protheus` })), el('div', { class: 'acoes' })),
      el('div', { class: 'kpis kpis3' },
        kpiCom('Sem data programada', nf.format(AP.semData.length), 'nem P. In. Man. nem previsão na STL', COR.ctx, { fazer: () => irLista('apSemData') }),
        kpiCom('Com data, sem executante', nf.format(AP.semExec.length), `data de ${dm(D.base)} em diante e ninguém na STL`, COR.alerta, { fazer: () => irLista('apSemExec') }),
        kpiCom('A data passou', nf.format(AP.passou.length), `a última data programada é de antes de ${dm(D.base)} e a OS não terminou`, COR.nprog, { fazer: () => irLista('apPassou') })),
      AP.naoLiberadas.length ? el('p', { class: 'nota pg-ap-nl', text: `Fora da conta: ${plural(AP.naoLiberadas.length, 'OS não liberada', 'OS não liberadas')} nessas condições — só se programa o que está liberado.` }) : null,
      el('details', { class: 'regra-mais pg-regras' }, el('summary', { text: 'Como é contado' }), el('ul', { class: 'pg-limite' },
        el('li', { text: 'Só as liberadas em aberto e sem o fim real da manutenção lançado (a que já terminou só falta encerrar). Valem os filtros da barra, menos o período e a situação: a conta é a do export.' }),
        el('li', { text: 'Sem data programada: nem a P. In. Man. nem uma previsão da mão de obra na STL — a data no dia da abertura não conta, como na Programação (antes de 23/11/2026 e na categoria Programada, conta).' }),
        el('li', { text: `Com data, sem executante: a data programada é de ${dm(D.base)} em diante e não há ninguém na STL (nem da equipe, nem terceiro) — não conta como programada.` }),
        el('li', { text: `A data passou: todas as datas programadas são de antes de ${dm(D.base)} e a OS não terminou — é para reprogramar.` }),
        el('li', { text: 'Os três não se cruzam: a OS sem data conta só como sem data, e a com a data passada só como data passada, com ou sem executante.' }))));
    // (21/12/2026, a etapa 3 da auditoria, aprovada pelo Mateus) primeiro os 4 números, o gráfico semana a semana e o por
    // executante (que saiu do "Mais análises"); depois a próxima semana e as reprogramações. De 19/11/2026 até aqui, o
    // gráfico e a próxima semana vinham no alto e os números depois
    raiz.replaceChildren(el('div', { class: 'grade' }, cartaoAderencia(ad, sel, x, irLista), topo, seq, quem, proxima, aProg, reprog, recolhido('pg-lista', { abrir: 'Ver a lista das OS', fechar: 'Esconder a lista' }, lista),
      maisAnalises('programacao', carteiraPer, seqFin, det)));
    // (30/12/2026, a etapa 11) a semana em curso: o gráfico das programadas × executadas, um dia por coluna (o de hoje
    // marcado); o clique abre a lista das OS do dia
    if (naEsta && temSem && porProx === 'dia') grafExec(gSem, SD.dias.map((x) => { const p = periodoDe('dia', x.chave); return { ...p, ...x, curto: `${p.sub[0].toUpperCase()}${p.sub.slice(1)} ${p.curto}` }; }), 'dia',
      { marcado: (l) => l.chave === D.base, aoClicar: (l) => { pg.diaSem = l.chave; irLista('semDia'); } });
    if (!naEsta && temProx && porProx === 'dia') colunasPar(gProx, { linhas: diasProx, titulo: 'Programado para a próxima semana', H: 220, passoMin: 54, passoMax: 120, bwMax: 26,
      esq: [{ k: 'n', cor: COR.prog, nome: 'Programadas' }], dir: [{ k: 'sem', cor: COR.alerta, nome: 'Com data, sem executante' }],
      rotulo: (l) => [l.curto, dm(l.chave)], quem: ['dia', 'dias'],
      dica: (l) => [['Programadas', nf.format(l.n), COR.prog], ['Com data, sem executante', nf.format(l.sem), COR.alerta]] });
    const rotPct = (l) => (l.de > D.base ? 'a vir' : pctDe(l.prazo, l.n));
    // (29/12/2026, pedido do Mateus: "quero poder ver as OS que foram extra programadas") no "Programadas e encerradas",
    // a parte laranja (a extra programação) abre a lista delas, no período da coluna; o resto da coluna leva ao período
    const irColuna = (l, k) => {
      if (k === 'finFora') { (V.cart.prog || (V.cart.prog = { lim: PASSO() })).g = 'extra'; MAIS['pg-lista'] = true; V.rolar = 'pg-lista'; }
      irPeriodo(l);
    };
    grafExec(gSeq, janela, esc, { marcado: (l) => toca(l, sel), aoClicar: (l) => irPeriodo(l) });
    grafProgFin(gSeqFin, janela, { titulo: 'Programadas e encerradas', rotulo: (l) => [l.curto, rotPct(l)], marcado: (l) => toca(l, sel), aoClicar: irColuna });
    if (det) grafProgFin(gDet, subs, { titulo: dp.tit, rotulo: (l) => (dp.esc === 'dia' ? [`${l.sub} ${l.curto}`, rotPct(l)] : [l.curto, rotPct(l)]), aoClicar: irColuna });
    // a tabela por executante ou frota
    const m = new Map();
    const linhaDe = (c) => { if (!m.has(c)) m.set(c, { chave: c, nome: c, prazo: 0, depois: 0, execAb: 0, pend: 0, fin: 0 }); return m.get(c); };
    const chavesDe = (o) => (por === 'frota' ? [o.frota] : o.pessoas.length ? o.pessoas.map((q) => q.nome) : [GRUPO[o.grupo]]);
    for (const o of progs) for (const c of chavesDe(o)) { const y = linhaDe(c); if (o.sit === 'F') { if (execP(o)) y.prazo++; else y.depois++; } else if (execP(o)) y.execAb++; else y.pend++; }
    const naProg = (o) => IND.noPeriodo(o, sel.de, sel.ate, IC).prog;
    const emProg = (o) => naProg(o) && !antesP(o), antesNoPer = (o) => naProg(o) && antesP(o);
    const semExecP = (o) => IND.noPeriodo(o, sel.de, sel.ate, IC).sem;
    const finP = (o) => { const sd = IND.saidaDe(o); return !!sd && sd >= sel.de && sd <= sel.ate; };
    const novaP = (o) => !!o.abertura && o.abertura >= sel.de && o.abertura <= sel.ate;
    for (const o of todas) if (finP(o)) for (const c of chavesDe(o)) linhaDe(c).fin++;
    const grupoDe = { [GRUPO.S]: 'g:S', [GRUPO.T]: 'g:T' };
    tabelaNums(tPor, { id: 'prog-' + por, linhas: [...m.values()], totalRot: 'Programadas', padrao: { k: '_tot', dir: 'desc' },
      nome: { rot: por === 'exec' ? 'Executante' : 'Frota', ver: (l) => [l.nome, por === 'frota' ? eqDe.get(l.chave) || '' : grupoDe[l.chave] ? 'ninguém da equipe na STL' : ''] },
      partes: [{ k: 'prazo' }, { k: 'depois' }, { k: 'execAb' }, { k: 'pend' }],
      cols: [{ k: 'prazo', rot: 'Encerradas no período' }, { k: 'depois', rot: 'Encerradas depois' }, ...(temFimReal ? [{ k: 'execAb', rot: 'Executadas sem encerrar' }] : []),
        { k: 'pend', rot: passou ? 'Não executadas' : 'Pendentes', ruim: passou },
        { k: 'ader', rot: '% no período', val: (l) => { const n = l.prazo + l.depois + l.execAb + l.pend; return n ? l.prazo / n : null; }, fmt: (v) => (v == null ? '—' : pc.format(v)) },
        { k: 'fin', rot: 'Todas as encerradas no período' }],
      vazioTxt: 'Nada programado para este período com estes filtros.',
      aoClicar: (l) => aplicar(() => (por === 'frota' ? so('frota', l.chave) : so('exec', grupoDe[l.chave] || l.chave))) });
    // a próxima semana por executante (a troca do cartão): o clique filtra o executante, como no "Por executante"
    // (30/12/2026, a etapa 11) esta semana por executante: as OS de cada um, as executadas (terminaram até o export) e as
    // que faltam, com as horas previstas
    if (naEsta && temSem && porProx === 'exec') {
      const daSem = [...SD.prog, ...SD.sem], rotG = (o) => GRUPO[o.grupo];
      const feitas = new Map(IND.cargaPorExecutante(daSem.filter((p) => p.fim).map((p) => p.o), rotG).map((l) => [l.chave, l.os]));
      tabelaNums(tProx, { id: 'sem-exec', linhas: IND.cargaPorExecutante(daSem.map((p) => p.o), rotG).map((l) => ({ ...l, feitas: feitas.get(l.chave) || 0 })),
        nome: { rot: 'Executante', ver: (l) => [l.chave, l.chave === GRUPO.S ? 'com data e ninguém na STL' : l.chave === GRUPO.T ? 'ninguém da equipe na STL' : ''] },
        partes: [{ k: 'os' }], totalRot: 'OS na semana', padrao: { k: '_tot', dir: 'desc' },
        cols: [{ k: 'feitas', rot: 'Executadas' }, { k: 'faltam', rot: 'Faltam', val: (l) => l.os - l.feitas },
          { k: 'horas', rot: 'Horas previstas', fmt: (v) => (v ? nh.format(v) + ' h' : '—') }, { k: 'frotas', rot: 'Frotas' }],
        vazioTxt: 'Nada programado para esta semana com estes filtros.',
        aoClicar: (l) => aplicar(() => so('exec', grupoDe[l.chave] || l.chave)) });
    }
    if (!naEsta && temProx && porProx === 'exec') tabelaNums(tProx, { id: 'prox-exec', linhas: IND.cargaPorExecutante([...proxProg, ...proxSem], (o) => GRUPO[o.grupo]),
      nome: { rot: 'Executante', ver: (l) => [l.chave, l.chave === GRUPO.S ? 'com data e ninguém na STL' : l.chave === GRUPO.T ? 'ninguém da equipe na STL' : ''] },
      partes: [{ k: 'os' }], totalRot: 'OS na semana', padrao: { k: '_tot', dir: 'desc' },
      cols: [{ k: 'horas', rot: 'Horas previstas', fmt: (v) => (v ? nh.format(v) + ' h' : '—') }, { k: 'frotas', rot: 'Frotas' }],
      vazioTxt: 'Nada programado para a próxima semana com estes filtros.',
      aoClicar: (l) => aplicar(() => so('exec', grupoDe[l.chave] || l.chave)) });
    // a lista das OS do período: as programadas, as abertas e as encerradas nele, com os botões desta lista
    const BL_PROG = 'Programadas para o período', BL_PER = 'Novas e encerradas no período', BL_RP = 'Reprogramações', BL_AP = 'A programar';
    const K = (l) => new Set(adOk ? l.flat() : []), BL_PLANO = 'Plano de segunda';
    const kPlano = K([ad && ad.C ? [ad.C.listas.cumpridas, ad.C.listas.depois, ad.C.listas.naoFeitas, ad.C.listas.pendentes] : []]);
    const kCump = K([adOk ? ad.C.listas.cumpridas : []]), kNao = K([adOk ? [ad.C.listas.depois, ad.C.listas.naoFeitas, ad.C.listas.pendentes] : []]);
    const kInc = K([adOk ? ad.C.listas.incluidas : []]), kSemSeg = K([adOk ? ad.semExecC || [] : []]);
    const gruposPlano = adOk ? [
      { k: 'plano', rot: 'No plano de segunda', cor: COR.prog, casa: (o) => kPlano.has(o.k), bloco: BL_PLANO, dica: 'Programadas para a semana (data e executante) na cópia do painel de segunda' },
      { k: 'cumpridas', rot: 'Cumpridas', cor: COR.F, casa: (o) => kCump.has(o.k), bloco: BL_PLANO, dica: 'Do plano de segunda, as que terminaram dentro da semana' },
      { k: 'naoCumpridas', rot: ad.C.passou ? 'Não cumpridas' : 'Pendentes do plano', cor: COR.A, casa: (o) => kNao.has(o.k), bloco: BL_PLANO },
      { k: 'incluidas', rot: 'Incluídas na semana', cor: 'var(--nova)', casa: (o) => kInc.has(o.k), bloco: BL_PLANO, dica: 'Programadas para a semana depois da cópia de segunda: fora da conta da aderência' },
      { k: 'semExecSeg', rot: 'Sem executante na segunda', cor: COR.alerta, casa: (o) => kSemSeg.has(o.k), bloco: BL_PLANO, sub: true,
        dica: 'Na cópia de segunda, com a data na semana e ninguém na STL: ficaram fora do plano' }] : [];
    carteira(lista, null, todas.filter((o) => naProg(o) || semExecP(o) || finP(o) || novaP(o) || kPlano.has(o.k) || kInc.has(o.k) || kSemSeg.has(o.k) || naProx(o) || diaSemK.has(o.k) || ficK.has(o.k) || rpK.has(o.k) || apK.semData.has(o.k) || apK.semExec.has(o.k) || apK.passou.has(o.k)), { chave: 'prog', titulo: 'As OS · ' + sel.rot,
      periodo: { de: sel.de, ate: sel.ate },
      nota: 'A situação de hoje no Protheus · os botões escolhem o grupo', grupos: [
        ...gruposPlano,
        { k: 'prog', rot: 'Programadas', cor: COR.prog, casa: emProg, bloco: BL_PROG },
        { k: 'pend', rot: passou ? 'Não executadas' : 'Pendentes', casa: (o) => emProg(o) && !execP(o), bloco: BL_PROG },
        { k: 'fech', rot: 'Encerradas', cor: COR.F, casa: (o) => emProg(o) && o.sit === 'F', bloco: BL_PROG },
        { k: 'semExec', rot: 'Sem executante', cor: COR.alerta, casa: semExecP, bloco: BL_PROG, dica: 'Com a data no período e ninguém na STL: não contam como programadas' },
        { k: 'novas', rot: 'Novas', cor: 'var(--nova)', casa: novaP, bloco: BL_PER, dica: 'Abertas no Protheus dentro do período' },
        { k: 'fin', rot: 'Encerradas', cor: 'var(--fraco)', casa: finP, bloco: BL_PER, dica: 'Encerradas no Protheus dentro do período, programadas ou não' },
        // (02/12/2026) as reprogramações: a coluna com o caminho da data vem junto
        ...(HIST_RP ? [{ k: 'reprog', rot: 'Reprogramadas', cor: COR.nprog, casa: (o) => rp.adiada.has(o.k), bloco: BL_RP, cols: ['reprog'],
          dica: 'A data programada foi para depois numa atualização com o Protheus dentro do período' }] : []),
        // o detalhe: aparece só quando um número (ou um pedaço da barra) o abre
        { k: 'exec', rot: 'Executadas', casa: (o) => emProg(o) && execP(o), bloco: BL_PROG, sub: true },
        ...(temFimReal ? [{ k: 'execAb', rot: 'Executadas sem encerrar', cor: COR.ctx, casa: (o) => emProg(o) && o.sit !== 'F' && execP(o), bloco: BL_PROG, sub: true }] : []),
        { k: 'antes', rot: 'Já tinham terminado antes', casa: antesNoPer, bloco: BL_PROG, sub: true, dica: 'Com a data no período, mas o serviço terminou antes dele (o fim foi lançado depois): fora da conta' },
        { k: 'proxima', rot: 'Próxima semana', cor: COR.prog, casa: naProx, bloco: BL_PROG, sub: true, dica: 'Em aberto, com a data programada (STJ ou previsão na STL) na próxima semana' },
        // (30/12/2026, a etapa 11) da semana dia a dia: as do dia clicado no gráfico e as que ficaram para trás
        { k: 'semDia', rot: pg.diaSem ? 'Programadas para ' + periodoDe('dia', pg.diaSem).rot.toLowerCase() : 'Programadas no dia', cor: COR.prog,
          casa: (o) => !!pg.diaSem && diaSemK.get(o.k) === pg.diaSem, bloco: BL_PROG, sub: true, dica: 'Da semana dia a dia: as programadas para o dia, cada uma no dia dela' },
        { k: 'ficaram', rot: 'Ficaram para trás', cor: COR.nprog, casa: (o) => ficK.has(o.k), bloco: BL_PROG, sub: true,
          dica: `Programadas para um dia desta semana antes de ${dm(D.base)} e ainda sem executar` },
        { k: 'abA', rot: 'Pendentes liberadas', cor: COR.A, casa: (o) => emProg(o) && !execP(o) && o.sit === 'A', bloco: BL_PROG, sub: true },
        { k: 'abP', rot: 'Pendentes não liberadas', cor: COR.P, casa: (o) => emProg(o) && !execP(o) && o.sit === 'P', bloco: BL_PROG, sub: true },
        { k: 'antigas', rot: 'Antigas encerradas', casa: (o) => finP(o) && o.abertura < sel.de, bloco: BL_PER, sub: true },
        // (29/12/2026, pedido do Mateus) a extra programação à vista na lista, com Novas e Encerradas (era só pelo número)
        { k: 'extra', rot: 'Extra programação', cor: COR.nprog, casa: (o) => finP(o) && !emProg(o), bloco: BL_PER, cols: ['cat'], dica: 'Encerradas no período sem estar programadas para ele' },
        ...(HIST_RP ? [
          { k: 'antecip', rot: 'Antecipadas', cor: COR.prog, casa: (o) => rp.antecipada.has(o.k), bloco: BL_RP, sub: true, cols: ['reprog'], dica: 'A data programada veio para antes' },
          { k: 'tiradas', rot: 'Tiradas da programação', cor: COR.ctx, casa: (o) => rp.tirada.has(o.k), bloco: BL_RP, sub: true, cols: ['reprog'], dica: 'Tinham data programada e ficaram sem' },
          { k: 'ganharam', rot: 'Ganharam data', cor: 'var(--nova)', casa: (o) => rp.programada.has(o.k), bloco: BL_RP, sub: true, dica: 'Estavam sem data programada e passaram a ter' }] : []),
        // (21/12/2026, a etapa 4) o que falta programar: os três aparecem juntos quando um número do cartão abre um deles
        { k: 'apSemData', rot: 'Sem data programada', cor: COR.ctx, casa: (o) => apK.semData.has(o.k), bloco: BL_AP, sub: 'aprog', dica: 'Liberadas em aberto sem P. In. Man. nem previsão na STL' },
        { k: 'apSemExec', rot: 'Com data, sem executante', cor: COR.alerta, casa: (o) => apK.semExec.has(o.k), bloco: BL_AP, sub: 'aprog', dica: 'Liberadas em aberto com a data programada de agora em diante e ninguém na STL' },
        { k: 'apPassou', rot: 'A data passou', cor: COR.nprog, casa: (o) => apK.passou.has(o.k), bloco: BL_AP, sub: 'aprog', dica: 'Liberadas em aberto com todas as datas programadas antes do export e sem terminar: para reprogramar' }] });
    // veio de um número: a lista vem para a vista
    if (V.rolar === 'pg-lista') { V.rolar = ''; requestAnimationFrame(() => lista.scrollIntoView({ block: 'start', behavior: 'smooth' })); }
  }

  // ── Avanço: o que cada um tinha para fechar no começo do período, quanto fechou e com quanto ficou (06/11/2026) ──
  // Pedido do Mateus: "o Luiz Paulo tava com 21 para fechar e 5 fechadas" — e no dia seguinte, com 14. Aqui
  // isso se vê por dia, semana ou mês, para a equipe, para cada pessoa ou cada frota. Conta pelas datas do
  // Protheus (abertura e fim da manutenção) e pela mão de obra de hoje na STL:
  //   tinha  — aberta antes do período e ainda não finalizada na véspera dele;
  //   fechou — das que tinha, finalizada até o fim do período (ou até hoje, no período de agora);
  //   entrou — aberta dentro do período (as que já fecharam e as que seguem abertas);
  //   no fim — as que tinha e não fechou, mais as que entraram e seguem abertas.
  // O fim lançado com a data do serviço (às vezes dias depois) entra no dia do serviço.
  // (11/11/2026) as mesmas regras da conta do período (IND.movimento): a saída pelo fim, nunca antes da
  // abertura (a OS lançada depois do serviço sai no dia em que entrou); encerrada sem fim fica de fora.
  const avancoDe = (o, de, ate) => {
    if (!o.abertura || o.abertura > ate || (o.sit === 'F' && !o.fim)) return null;
    const sd = IND.saidaDe(o), saiu = !!sd && sd >= de && sd <= ate;
    if (o.abertura < de) {
      if (!IND.emAberto(o, IND.diaAntes(de))) return null;     // já estava encerrada antes do período
      return saiu ? 'fechou' : 'ainda';
    }
    return saiu ? 'entrouFechou' : 'entrouAberta';
  };
  const somaAvanco = (y) => Object.assign(y, { tinha: y.fechou + y.ainda, entrou: y.entrouFechou + y.entrouAberta,
    fim: y.ainda + y.entrouAberta, pct: y.fechou + y.ainda ? y.fechou / (y.fechou + y.ainda) : null });
  function contaAvanco(lista, p) {
    const ate = p.ate < D.base ? p.ate : D.base;
    const x = { ...p, ateReal: ate, fechou: 0, ainda: 0, entrouFechou: 0, entrouAberta: 0 };
    for (const o of lista) { const k = avancoDe(o, p.de, ate); if (k) x[k]++; }
    return somaAvanco(x);
  }
  const LIG_NOME = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  /** O nome curto de cada pessoa, embaixo da coluna: as duas primeiras palavras, e mais uma enquanto dois ficarem iguais. */
  function curtos(nomes) {
    const pal = (n) => n.split(' ').filter((w) => !LIG_NOME.has(w.toLowerCase()));
    const c = new Map(nomes.map((n) => [n, pal(n).slice(0, 2).join(' ')]));
    for (let k = 3; k <= 6; k++) {
      const conta = d3.rollup([...c.values()], (v) => v.length, (x) => x);
      const iguais = nomes.filter((n) => conta.get(c.get(n)) > 1);
      if (!iguais.length) break;
      for (const n of iguais) c.set(n, pal(n).slice(0, k).join(' '));
    }
    return c;
  }
  // a lista do Avanço: cada grupo pelo que aconteceu à OS no período (avancoDe)
  const LISTAS_AV = [['tinha', 'Backlog inicial'], ['entrou', 'Novas OS'], ['saiu', 'Encerradas'], ['fim', 'Backlog final']];
  const NA_LISTA = { tinha: ['fechou', 'ainda'], entrou: ['entrouFechou', 'entrouAberta'], saiu: ['fechou', 'entrouFechou'], fim: ['ainda', 'entrouAberta'],
    fechou: ['fechou'], entrouFechou: ['entrouFechou'] };
  const TIT_LISTA = { tinha: 'As OS do backlog inicial', entrou: 'As novas OS (abertas no período)', saiu: 'As OS encerradas no período', fim: 'As OS do backlog final',
    fechou: 'As encerradas do backlog inicial', entrouFechou: 'As abertas e encerradas no próprio período' };

  // ── o período escolhido, como o Avanço e a Programação usam (11/11/2026) ──
  /** O período da barra: de, até, o rótulo e a unidade (dia, semana, mês ou ""). */
  function periodoSel() {
    const p = periodo();
    return { de: p.desde, ate: p.ate, rot: p.k === 'livre' || p.k === 'tudo' ? p.rot : `${p.rot} · ${curtoPer(p)}`, k: p.k, unidade: unidadeDe(p.desde, p.ate) };
  }
  /** A série (as colunas no tempo): por dia, semana ou mês — escolhida, ou pelo tamanho do período. */
  const escAuto = (sel) => (sel.unidade === 'dia' ? 'dia' : sel.unidade === 'mes' || (t(sel.ate) - t(sel.de)) / DIA > 120 ? 'mes' : 'semana');
  const escSerie = (sel) => V.serie || escAuto(sel);
  /** Os períodos da série até o do fim do período escolhido; `futuros`: quantos depois dele (já programados). */
  function janelaDe(sel, esc, futuros = 0) {
    const fimRef = sel.ate < D.base ? sel.ate : D.base, N = N_JANELA[esc];
    return Array.from({ length: N + futuros }, (_, i) => periodoDe(esc, andar(esc, fimRef, i - N + 1)));
  }
  const toca = (b, sel) => b.de <= sel.ate && b.ate >= sel.de;
  /** O período da barra passa a ser de `de` a `ate`: um dos prontos, se for igual a ele (a semana atual, o mês...). */
  function porPeriodo(de, ate) {
    const pr = PERIODOS.find((q) => q.desde === de && q.ate === ate);
    F.periodo = pr ? pr.k : 'livre';
    F.per = pr ? null : { desde: de, ate };
  }
  const irPeriodo = (b) => aplicar(() => porPeriodo(b.de, b.ate));

  // ── a aderência pelo plano de segunda (19/11/2026, pedido do Mateus) ──
  // O plano de cada semana vem da cópia do painel publicada na segunda (IND.copiaDaSemana): baixa uma vez por semana e
  // desenha de novo quando chega. Sem as cópias (fora do site), a Programação fica com a conta pela data de hoje.
  // (19/11/2026) `leve` (os Indicadores, que somam várias semanas): o plano guardado na linha da cópia no índice
  // (IND.planosDaCopia), sem baixá-la; sem ele, baixa. O cartão e a Visão geral baixam a cópia da semana escolhida
  // (usam também as sem executante e a lista de frotas dela). Os dois dão o mesmo plano: a mesma conta, o mesmo D.
  const PLANOS = new Map();          // a segunda → { estado: 'carregando' | 'ok' | 'sem' | 'erro', copia, quando, plano }
  const PLANOS_LEVE = new Map();     // o mesmo, só com o plano (sem as sem executante e a lista de frotas)
  let COPIAS = null;
  const segundaIso = (d) => iso(segundaDe(t(d)));
  const ehSemana = (sel) => sel.de === segundaIso(sel.de) && sel.ate === iso(t(sel.de) + 6 * DIA);
  function planoDe(seg, leve = false) {
    if (!fontes || !fontes.copias || !fontes.copia) return null;
    const cheio = PLANOS.get(seg);
    if (cheio && (!leve || cheio.estado !== 'carregando')) return cheio;
    if (leve && PLANOS_LEVE.has(seg)) return PLANOS_LEVE.get(seg);
    const x = { estado: 'carregando' };
    (leve ? PLANOS_LEVE : PLANOS).set(seg, x);
    (COPIAS || (COPIAS = Promise.resolve().then(() => fontes.copias())))
      .then((l) => {
        const esc = IND.copiaDaSemana(l || [], seg);
        if (!esc) { x.estado = 'sem'; x.primeira = (l || []).map((c) => c.dia).sort()[0] || ''; return null; }
        const guardado = leve && esc.copia.planos ? IND.planoGuardado(esc.copia.planos[seg]) : null;
        if (guardado) { Object.assign(x, { estado: 'ok', copia: esc.copia, quando: esc.quando, plano: guardado, semExec: null, frotas: null, guardado: true }); return null; }
        return Promise.resolve(fontes.copia(esc.copia)).then((pk) => {
          if (!pk || !pk.D || !Array.isArray(pk.D.os)) throw new Error('a cópia não abriu');
          const semana = { de: seg, ate: iso(t(seg) + 6 * DIA) };
          Object.assign(x, { estado: 'ok', copia: esc.copia, quando: esc.quando, plano: IND.planoDaCopia(pk.D, semana),
            semExec: IND.semExecutanteDaCopia(pk.D, semana), frotas: new Set(pk.D.frotas_lista || []) });
        });
      })
      .catch((e) => { x.estado = 'erro'; x.erro = (e && e.message) || String(e); COPIAS = null; })
      .then(() => { if (['geral', 'programacao', 'indicadores', 'desempenho'].includes(V.aba)) desenhar(); });
    return x;
  }
  const TODAS_K = new Set(OS_TUDO.map((o) => o.k)), CANC_K = new Set((D.canceladas || []).map((c) => IND.chaveOS(c[1], c[0])));
  /** A aderência da semana `seg` pelo plano de segunda, com os filtros da barra (as corretivas e, à parte, as preventivas).
   *  `leve`: pelo plano guardado no índice, se houver (os Indicadores). */
  function aderDaSemana(seg, leve = false) {
    const x = planoDe(seg, leve);
    if (!x || x.estado !== 'ok') return x;
    const de = seg, ate = iso(t(seg) + 6 * DIA);
    const atuais = new Map([...recorte({ sem: 'sit' }).todas, ...recorte({ sem: 'sit', lista: OS_PREV }).todas].map((o) => [o.k, o]));
    // a OS do plano que ainda está no painel vale pelos filtros de hoje; a que saiu (cancelada), pela frota
    const filtra = (l) => l.filter((p) => (TODAS_K.has(p.k) ? atuais.has(p.k) : casa('frota', { frota: p.frota })));
    const plano = filtra(x.plano), semE = filtra(x.semExec || []);
    const conta = (tipo) => IND.aderenciaDoPlano(plano, atuais, { de, ate, base: D.base, canceladas: CANC_K, tipo, frotas: x.frotas });
    // (19/11/2026) as que tinham a data na semana e ninguém na STL na cópia: ficaram fora do plano por falta de executante
    const semDe = (tipo) => semE.filter((p) => p.tipo === tipo).map((p) => p.k);
    return { ...x, de, ate, C: conta('C'), P: conta('P'), semExecC: semDe('C'), semExecP: semDe('P') };
  }
  const segSerie = (sel) => el('div', { class: 'seg', role: 'group', 'aria-label': 'A série por' }, ...[['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês']].map(([kk, rot]) =>
    el('button', { type: 'button', 'aria-pressed': String(escSerie(sel) === kk), text: rot, on: { click: () => { V.serie = kk; desenhar(); } } })));
  /** A comparação com o período anterior: a seta, "melhor" ou "pior" escrito (a cor nunca sozinha) e o número de antes. */
  function comparacao(agora, antes, melhor, fmt = (v) => nf.format(v), rotAnt = 'o período anterior') {
    if (agora == null) return el('span', { class: 'comp', text: 'sem número neste período ainda' });
    if (antes == null) return el('span', { class: 'comp', text: 'sem o período anterior para comparar' });
    const d = agora - antes;
    if (Math.abs(d) < 1e-9) return el('span', { class: 'comp', text: `igual ao anterior (${fmt(antes)})`, title: rotAnt });
    const bom = melhor === 'mais' ? d > 0 : melhor === 'menos' ? d < 0 : null;
    return el('span', { class: 'comp' + (bom === true ? ' bom' : bom === false ? ' ruim' : ''), title: 'Período anterior: ' + rotAnt },
      el('b', { text: (d > 0 ? '▲ ' : '▼ ') + (bom === true ? 'melhor' : bom === false ? 'pior' : d > 0 ? 'subiu' : 'desceu') }), ` · antes ${fmt(antes)}`);
  }
  const sinal = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + nf.format(Math.abs(v));
  const mais = (v) => (v ? '+' : '') + nf.format(v), menos = (v) => (v ? '−' : '') + nf.format(v);
  const sinalPc = (v) => (v == null ? '' : (v > 0 ? '+' : v < 0 ? '−' : '') + pc.format(Math.abs(v)));
  /** Um número do alto: o nome, o valor, a linha de baixo e, se houver, a comparação. */
  const kpiCom = (rot, val, pe, cor, { cls = '', fazer = null, comp = null } = {}) => el(fazer ? 'button' : 'div', { class: 'kpi', type: fazer ? 'button' : null, on: fazer ? { click: fazer } : {} },
    el('span', { class: 'rot' }, cor ? el('i', { class: 'ponto', style: 'background:' + cor }) : null, rot), el('span', { class: 'val ' + cls, text: val }), el('span', { class: 'pe', text: pe }), comp);

  /** (30/12/2026, a etapa 7: o computador mais limpo) a explicação do cartão recolhida no "Como é contado", a um clique: à
   *  vista ficam os números e os avisos com número. `itens`: textos ou elementos `li` (os vazios ficam de fora); `ul`: a classe
   *  da lista — a `concil-notas` das contas da Auditoria vai junto na imagem do Enviar (imagemDoCartao lê as notas dela). */
  function comoContado(itens, ul = 'pg-limite') {
    const li = itens.filter(Boolean).map((x) => (typeof x === 'string' ? el('li', { text: x }) : x));
    return li.length ? el('details', { class: 'regra-mais pg-regras como-contado' }, el('summary', { text: 'Como é contado' }), el('ul', { class: ul }, ...li)) : null;
  }
  /** A conferência do backlog de um período: a conta, linha por linha, e se ela fecha (11/11/2026). */
  function cartaoConferencia(mv, sel, futuras = 0) {
    const lin = (rot, v, cls = '') => el('tr', { class: cls }, el('th', { scope: 'row', text: rot }), el('td', { text: v }));
    const fecha = mv.diferenca === 0;
    const canc = Array.isArray(D.canceladas) ? D.canceladas.length : null;
    // (30/12/2026, a etapa 7) à vista, os avisos que dependem dos dados (só com número); o resto no Como é contado
    const notas = [
      mv.lancadasDepois ? `${plural(mv.lancadasDepois, 'das encerradas foi lançada', 'das encerradas foram lançadas')} no Protheus depois do serviço (o fim antes da abertura): entra e sai no dia da abertura.` : '',
      mv.semAbertura ? `${plural(mv.semAbertura, 'OS sem data de abertura fica', 'OS sem data de abertura ficam')} fora da conta (veja a Auditoria).` : '',
      futuras ? `${plural(futuras, 'OS aberta', 'OS abertas')} no Protheus com a abertura depois de ${br(D.base)} ${futuras === 1 ? 'fica' : 'ficam'} fora do backlog até o dia da abertura (na Auditoria, Datas depois do export).` : ''].filter(Boolean);
    const como = [
      canc === null ? 'As canceladas no Protheus ficam fora da carteira (não entram nem saem). O painel passa a contá-las a partir da próxima atualização.'
        : `${plural(canc, 'OS cancelada', 'OS canceladas')} no Protheus ${canc === 1 ? 'fica' : 'ficam'} fora da carteira: não entram nem saem.`,
      `Do Protheus de ${br(D.base)}: cada dia refeito pelas datas de abertura e de fim. O que mudou de uma atualização para outra está na aba Auditoria.`];
    return el('article', { class: 'cartao c6', id: 'av-conferencia', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Conferência do backlog' }), el('p', { class: 'nota', text: sel.rot })), el('div', { class: 'acoes' })),
      el('table', { class: 'concil' }, el('tbody', {},
        lin(`Backlog inicial (em aberto em ${dm(mv.vespera)})`, nf.format(mv.inicial)),
        lin('+ Novas OS abertas no período', mais(mv.entradas), 'mais'),
        lin('− Encerradas do backlog inicial', menos(mv.saidasAntigas), 'menos'),
        lin('− Encerradas que eram novas do próprio período', menos(mv.saidasNovas), 'menos'),
        lin('= Backlog final calculado', nf.format(mv.esperado), 'soma'),
        lin(`Backlog final encontrado (em aberto em ${dm(mv.ate)})`, nf.format(mv.final), 'achado'))),
      el('p', { class: 'concil-res ' + (fecha ? 'bom' : 'ruim') }, fecha ? '✓ A conta fecha: diferença 0.'
        : `⚠ Divergência: esperado ${nf.format(mv.esperado)}, encontrado ${nf.format(mv.final)}, diferença ${sinal(mv.diferenca)}` +
          (mv.divergentes && mv.divergentes.length ? ` — nas OS ${mv.divergentes.slice(0, 8).map((o) => o.os || '?').join(', ')}${mv.divergentes.length > 8 ? '…' : ''}` : '') + '.'),
      ...(notas.length ? [el('ul', { class: 'concil-notas' }, ...notas.map((x) => el('li', { text: x })))] : []),
      comoContado(como, 'concil-notas'));
  }

  /** Entradas e saídas do período na mesma escala: as novas OS, as encerradas (do backlog inicial e do próprio
   *  período) e o saldo — o que diz se a carteira andou ou só girou. */
  function entradasSaidas(caixa, mv, { titulo }) {
    const W = Math.max(caixa.clientWidth || 520, 290), rotW = W < 420 ? 82 : 108, valW = 64, linhaH = 62, topo = 8;
    const linhas = [
      { rot: 'Novas OS', partes: [{ v: mv.entradas, cor: 'var(--nova)', nome: 'Novas no período' }], txt: mais(mv.entradas),
        sub: mv.entradas ? `${nf.format(mv.novasAbertas)} seguem abertas · ${nf.format(mv.saidasNovas)} já encerradas` : 'nenhuma OS aberta no período' },
      { rot: 'Encerradas', partes: [{ v: mv.saidasAntigas, cor: COR.F, nome: 'Do backlog inicial' }, { v: mv.saidasNovas, cor: COR_DEPOIS, nome: 'Abertas no próprio período' }],
        txt: (mv.saidas ? '−' : '') + nf.format(mv.saidas), sub: `${nf.format(mv.saidasAntigas)} do backlog inicial · ${nf.format(mv.saidasNovas)} novas` },
      { rot: 'Saldo', partes: [{ v: Math.abs(mv.saldo), cor: mv.saldo > 0 ? COR.alerta : COR.F, nome: 'Saldo' }], txt: sinal(mv.saldo),
        sub: mv.saldo > 0 ? 'mais novas do que encerradas: a carteira cresceu' : mv.saldo < 0 ? 'mais encerradas do que novas: a carteira diminuiu' : 'tantas novas quanto encerradas: a carteira ficou igual' }];
    const H = topo + linhas.length * linhaH + 4, maior = Math.max(1, mv.entradas, mv.saidas, Math.abs(mv.saldo));
    const svg = d3.create('svg').attr('class', 'horiz').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    guardarDados(caixa, { titulo, cab: ['', 'OS'], linhas: [['Novas OS (abertas no período)', mv.entradas], ['Encerradas do backlog inicial', mv.saidasAntigas],
      ['Encerradas abertas no próprio período', mv.saidasNovas], ['Saldo (novas − encerradas)', mv.saldo]] });
    const sx = d3.scaleLinear([0, maior], [0, W - rotW - valW - 8]);
    linhas.forEach((l, i) => {
      const y = topo + i * linhaH, g = svg.append('g').attr('class', 'col');
      txt(g, 0, y + 15, l.rot, { cor: 'var(--texto)', peso: 700, tam: 13 });
      let x = rotW;
      for (const q of l.partes) { if (q.v) barra(g, x, y + 2, Math.max(3, sx(q.v)), 22, q.cor, false); x += q.v ? Math.max(3, sx(q.v)) + 2 : 0; }
      txt(g, x + 6, y + 18, l.txt, { cor: i === 2 ? (mv.saldo > 0 ? 'var(--alerta-t)' : mv.saldo < 0 ? 'var(--finalizada-t)' : 'var(--texto)') : 'var(--texto)', peso: 750, tam: 14 });
      txt(g, rotW, y + 42, l.sub, { cor: 'var(--fraco)', tam: 11.5 });
      g.on('mousemove', (ev) => mostrarDica(ev, l.rot, l.partes.map((q) => [q.nome, nf.format(q.v), q.cor]))).on('mouseleave', sairDoMouse);
    });
  }

  // ── a evolução (11/11/2026): a conta do período (IND.movimento) em cada período da série ──
  /** Os períodos da série até o escolhido, cada um com a conta da carteira (inicial, novas, encerradas, final…). */
  // (30/12/2026, a etapa 14) a conta de cada período guardada por lista e período, como a da programação (contaProg): a
  // Visão geral e a Desempenho contavam a série inteira de novo a cada troca de aba. A conta guardada só é lida.
  const MOV_DE = new WeakMap();
  const movimentoDe = (lista, de, ate) => {
    let m = MOV_DE.get(lista);
    if (!m) { m = new Map(); MOV_DE.set(lista, m); }
    const k = de + '|' + ate;
    let x = m.get(k);
    if (!x) { x = IND.movimento(lista, { de, ate, base: D.base }); m.set(k, x); }
    return x;
  };
  const serieCarteira = (todas, sel, esc) => janelaDe(sel, esc).map((b) => ({ ...movimentoDe(todas, b.de, b.ate), ...b }));
  /** A reta dos mínimos quadrados pelos pontos (x, y): y = a + b·x. Com menos de 3 pontos, não há tendência. */
  function tendenciaDe(xs, ys) {
    if (xs.length < 3) return null;
    const mx = d3.mean(xs), my = d3.mean(ys), sxx = d3.sum(xs, (x) => (x - mx) ** 2);
    if (!sxx) return null;
    const b = d3.sum(xs, (x, i) => (x - mx) * (ys[i] - my)) / sxx;
    return { a: my - b * mx, b };
  }
  /** A tendência de uma série: só os períodos que já começaram. */
  const tendenciaSerie = (linhas, k) => {
    const xs = [], ys = [];
    linhas.forEach((l, i) => { if (l[k] != null && l.de <= D.base) { xs.push(i); ys.push(l[k]); } });
    const r = tendenciaDe(xs, ys);
    return r ? { ...r, x0: xs[0], x1: xs[xs.length - 1] } : null;
  };
  const corVar = (l) => (l.variacao < 0 ? 'var(--finalizada-t)' : l.variacao > 0 ? 'var(--alerta-t)' : 'var(--fraco)');
  const dicaMov = (l) => [['Backlog inicial', nf.format(l.inicial)], ['Novas OS', mais(l.entradas), 'var(--nova)'],
    ['Encerradas', `${menos(l.saidas)} · ${nf.format(l.saidasAntigas)} do backlog inicial`, COR.F], ['Backlog final', nf.format(l.final)],
    ['Variação', sinal(l.variacao) + (l.variacaoPct == null || !l.variacao ? '' : ` (${sinalPc(l.variacaoPct)})`)]];
  /** Uma linha no tempo: um ponto por período e o número em cima; embaixo o nome e uma segunda linha (a
   *  variação). `ref`: uma linha de referência (o 100%); `tendencia`: a reta pelos pontos que já passaram. */
  function linhaTempo(caixa, { linhas, titulo, k, cor = COR.A, fmt = (v) => nf.format(v), nomes, subCor = null, marcado = null, aoClicar = null, dica = null,
    ref = null, tendencia = false, area = true, H = 270, passoMin = 56 }) {
    const tem = linhas.filter((l) => l[k] != null);
    if (!tem.length) return vazio(caixa, 'Nada com estes filtros.');
    const W = Math.max(caixa.clientWidth || 640, linhas.length * passoMin);
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    guardarDados(caixa, { titulo, cab: ['Período', titulo], linhas: linhas.map((l) => [l.rot, l[k] == null ? '' : l[k]]) });
    const base = H - 46, topo = 26, passo = W / linhas.length, cx = (i) => passo * i + passo / 2;
    const sy = d3.scaleLinear([0, Math.max(d3.max(tem, (l) => l[k]), ref ? ref.v : 0) || 1], [base, topo]).nice();
    linhas.forEach((l, i) => { if (marcado && marcado(l)) svg.append('rect').attr('x', passo * i + 2).attr('y', 4).attr('width', passo - 4).attr('height', H - 8).attr('rx', 8).style('fill', 'var(--marca-clara)'); });
    for (const v of sy.ticks(3)) if (v) svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', sy(v) + 0.5).attr('y2', sy(v) + 0.5).style('stroke', 'var(--linha)');
    svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', base + 0.5).attr('y2', base + 0.5).style('stroke', 'var(--borda)');
    if (ref) {
      svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', sy(ref.v)).attr('y2', sy(ref.v)).style('stroke', 'var(--fraco)').style('stroke-width', 1.2).style('stroke-dasharray', '4 4');
      txt(svg, W - 4, sy(ref.v) - 8, ref.rot, { anchor: 'end', cor: 'var(--fraco)', tam: 10.5, peso: 650 });
    }
    const pts = linhas.map((l, i) => (l[k] == null ? null : [cx(i), sy(l[k])]));
    if (area) svg.append('path').attr('class', 'area').attr('d', d3.area().defined((q) => q).x((q) => q[0]).y0(base).y1((q) => q[1])(pts)).style('fill', cor).style('opacity', 0.12);
    svg.append('path').attr('class', 'linha').attr('pathLength', 1).attr('d', d3.line().defined((q) => q).x((q) => q[0]).y((q) => q[1])(pts)).style('fill', 'none').style('stroke', cor).style('stroke-width', 2.2).style('stroke-linejoin', 'round');
    const tr = tendencia ? tendenciaSerie(linhas, k) : null;
    if (tr) svg.append('line').attr('x1', cx(tr.x0)).attr('x2', cx(tr.x1)).attr('y1', sy(tr.a + tr.b * tr.x0)).attr('y2', sy(tr.a + tr.b * tr.x1))
      .style('stroke', 'var(--fraco)').style('stroke-width', 1.6).style('stroke-dasharray', '6 5');
    linhas.forEach((l, i) => {
      const g = svg.append('g').attr('class', 'col');
      g.append('rect').attr('x', passo * i).attr('y', 0).attr('width', passo).attr('height', H).style('fill', 'transparent');
      if (l[k] != null) {
        const y = sy(l[k]);
        g.append('rect').attr('x', cx(i) - 6.5).attr('y', y - 6.5).attr('width', 13).attr('height', 13).attr('rx', 6.5).style('fill', 'var(--papel)');
        g.append('rect').attr('x', cx(i) - 4.5).attr('y', y - 4.5).attr('width', 9).attr('height', 9).attr('rx', 4.5).style('fill', cor);
        txt(g, cx(i), y - 15, fmt(l[k]), { anchor: 'middle', cor: 'var(--texto)', peso: 700, tam: 11.5, halo: true });
      }
      const [forte, fraco] = nomes(l);
      txt(g, cx(i), base + 15, forte, { anchor: 'middle', cor: 'var(--fraco)', peso: 650, tam: 11 });
      if (fraco) txt(g, cx(i), base + 29, fraco, { anchor: 'middle', cor: subCor ? subCor(l) : 'var(--muito-fraco)', peso: 600, tam: 10.5 });
      if (dica) g.on('mousemove', (ev) => mostrarDica(ev, l.rot, dica(l))).on('mouseleave', sairDoMouse);
      if (aoClicar) clicavel(g.style('cursor', 'pointer'), () => aoClicar(l));
    });
    // (29/12/2026) rolando (no celular): o período marcado vem para o meio; sem ele, o mais recente — como nos outros
    // gráficos da linha do tempo (a Evolução do backlog abria nas semanas mais antigas)
    const disp = caixa.clientWidth || 640, iMarc = marcado ? linhas.findIndex(marcado) : -1;
    if (W > disp + 1) caixa.scrollLeft = Math.max(0, (iMarc >= 0 ? cx(iMarc) : W) - disp / 2);
    return tr;
  }
  /** A progressão da carteira (16/11/2026, como a "Gestão da Carteira de Serviço" dos controladores de PCM): em
   *  cima, as OS em aberto no fim de cada período; embaixo, as novas e as encerradas dele. Duas faixas com a mesma
   *  linha do tempo, cada uma na sua escala — nunca dois eixos no mesmo gráfico. A de cima não começa no zero (o que
   *  importa é a subida e a descida, e cada ponto traz o número); a de baixo começa. `linhas`: contaAvanco de cada período. */
  function progressaoCarteira(caixa, { linhas, titulo, unid, marcado = null, aoClicar = null, H = 340, passoMin = 58 }) {
    if (!linhas.length) return vazio(caixa, 'Nada com estes filtros.');
    const enc = (l) => l.fechou + l.entrouFechou;
    const W = Math.max(caixa.clientWidth || 640, linhas.length * passoMin);
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', titulo);
    caixa.replaceChildren(svg.node());
    guardarDados(caixa, { titulo, cab: ['Período', 'Carteira no início', 'Novas OS', 'Encerradas', 'Carteira no fim', 'Variação'],
      linhas: linhas.map((l) => [l.rot, l.tinha, l.entrou, enc(l), l.fim, l.fim - l.tinha]) });
    const passo = W / linhas.length, cx = (i) => passo * i + passo / 2;
    const F1 = { topo: 46, base: 136 }, F2 = { topo: 200, base: 290 };
    const [lo, hi] = d3.extent(linhas, (l) => l.fim), folga = (hi - lo) * 0.2 || Math.max(1, hi * 0.1);
    const s1 = d3.scaleLinear([Math.max(0, lo - folga), hi + folga], [F1.base, F1.topo]);
    const s2 = d3.scaleLinear([0, d3.max(linhas, (l) => Math.max(l.entrou, enc(l))) || 1], [F2.base, F2.topo]).nice();
    linhas.forEach((l, i) => { if (marcado && marcado(l)) svg.append('rect').attr('x', passo * i + 2).attr('y', 4).attr('width', passo - 4).attr('height', H - 8).attr('rx', 8).style('fill', 'var(--marca-clara)'); });
    for (const v of s2.ticks(2)) if (v) svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', s2(v) + 0.5).attr('y2', s2(v) + 0.5).style('stroke', 'var(--linha)');
    svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', F2.base + 0.5).attr('y2', F2.base + 0.5).style('stroke', 'var(--borda)');
    const de = unid === 'semana' ? 'da' : 'do';
    txt(svg, 4, 13, `Carteira no fim ${de} ${unid}`, { cor: 'var(--fraco)', tam: 10.5, peso: 650 });
    txt(svg, 4, F2.topo - 34, `Novas e encerradas ${de} ${unid}`, { cor: 'var(--fraco)', tam: 10.5, peso: 650 });
    const linha = (pts, cor) => svg.append('path').attr('class', 'linha').attr('pathLength', 1).attr('d', d3.line()(pts)).style('fill', 'none').style('stroke', cor).style('stroke-width', 2).style('stroke-linejoin', 'round');
    linha(linhas.map((l, i) => [cx(i), s1(l.fim)]), COR.A);
    linha(linhas.map((l, i) => [cx(i), s2(l.entrou)]), 'var(--nova-linha)');
    linha(linhas.map((l, i) => [cx(i), s2(enc(l))]), COR.F);
    const ponto = (g, x, y, cor) => {
      g.append('rect').attr('x', x - 6.5).attr('y', y - 6.5).attr('width', 13).attr('height', 13).attr('rx', 6.5).style('fill', 'var(--papel)');
      g.append('rect').attr('x', x - 4.5).attr('y', y - 4.5).attr('width', 9).attr('height', 9).attr('rx', 4.5).style('fill', cor);
    };
    const num = (g, x, y, v, cls) => txt(g, x, y, nf.format(v), { anchor: 'middle', cor: 'var(--texto)', peso: 700, tam: 11.5, halo: true }).attr('class', cls);
    linhas.forEach((l, i) => {
      const g = svg.append('g').attr('class', 'col'), x = cx(i);
      g.append('rect').attr('x', passo * i).attr('y', 0).attr('width', passo).attr('height', H).style('fill', 'transparent');
      const y1 = s1(l.fim);
      ponto(g, x, y1, COR.A);
      num(g, x, y1 - 14, l.fim, 'v-fim');
      // embaixo, o número da maior por cima do ponto e o da menor por baixo: os dois nunca se cobrem
      const yN = s2(l.entrou), yE = s2(enc(l)), novasEmCima = l.entrou >= enc(l);
      ponto(g, x, yN, 'var(--nova-linha)');
      ponto(g, x, yE, COR.F);
      num(g, x, novasEmCima ? yN - 13 : yN + 14, l.entrou, 'v-novas');
      num(g, x, novasEmCima ? yE + 14 : yE - 13, enc(l), 'v-enc');
      txt(g, x, F2.base + 27, l.curto, { anchor: 'middle', cor: 'var(--fraco)', peso: 650, tam: 11 });
      if (l.sub) txt(g, x, F2.base + 41, l.sub, { anchor: 'middle', cor: 'var(--muito-fraco)', peso: 600, tam: 10.5 });
      g.on('mousemove', (ev) => mostrarDica(ev, l.rot, [['Carteira no início', nf.format(l.tinha)], ['Novas OS', nf.format(l.entrou), 'var(--nova-linha)'],
        ['Encerradas', `${nf.format(enc(l))} · ${nf.format(l.fechou)} da carteira do início`, COR.F], ['Carteira no fim', nf.format(l.fim), COR.A],
        ['Variação', sinal(l.fim - l.tinha)]])).on('mouseleave', sairDoMouse);
      if (aoClicar) clicavel(g.style('cursor', 'pointer'), () => aoClicar(l));
    });
    // rolando (no celular): o período marcado vem para o meio; sem ele, o mais recente
    const disp = caixa.clientWidth || 640, iMarc = marcado ? linhas.findIndex(marcado) : -1;
    if (W > disp + 1) caixa.scrollLeft = Math.max(0, (iMarc >= 0 ? cx(iMarc) : W) - disp / 2);
  }
  /** Novas × encerradas em cada período, lado a lado; embaixo, o saldo. */
  const colunasNE = (caixa, serie, sel, titulo) => colunasPar(caixa, { linhas: serie, titulo, H: 270, passoMin: 52, passoMax: 96, bwMax: 24,
    esq: [{ k: 'entradas', cor: 'var(--nova)', nome: 'Novas OS' }], dir: [{ k: 'saidas', cor: COR.F, nome: 'Encerradas' }],
    rotulo: (l) => [l.curto, sinal(l.saldo)], marcado: (l) => toca(l, sel), aoClicar: (l) => irPeriodo(l), dica: dicaMov, quem: ['período', 'períodos'] });
  const unidDe = (esc) => ({ dia: 'dia', semana: 'semana', mes: 'mês' }[esc]);

  function desenharAvanco() {
    const raiz = $('#avanco');
    const av = V.av;
    const todas = soQuais(semSituacao().todas, av);
    const sel = periodoSel(), noAtual = sel.ate >= D.base;
    // a conta do período (a mesma da Visão geral e dos Indicadores) e a do período anterior, para comparar
    const mv = movimentoDe(todas, sel.de, sel.ate);
    const futAv = noAtual ? todas.filter((o) => IND.abreDepois(o, D.base)).length : 0;
    const pa = IND.anterior({ desde: sel.de, ate: sel.ate, base: D.base, unidade: sel.unidade });
    const mvA = movimentoDe(todas, pa.desde, pa.ate);
    const rotAnt = pa.desde === pa.ate ? dm(pa.desde) : `${dm(pa.desde)} a ${dm(pa.ate)}`;
    const x = contaAvanco(todas, sel);   // OS por OS (as listas e cada pessoa): as mesmas contas do movimento
    const por = av.por;
    const segPor = el('div', { class: 'seg', role: 'group', 'aria-label': 'Cada um por' }, ...[['exec', 'Executante'], ['frota', 'Frota']].map(([kk, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(por === kk), text: rot, on: { click: () => { av.por = kk; desenhar(); } } })));
    const verLista = (kk) => { av.lista = kk; zerarPaginas(); MAIS['av-lista'] = true; V.rolar = 'av-lista'; desenhar(); };
    const nf0 = (v) => nf.format(v);
    // (13/11/2026) os cinco números da conta (a razão encerradas ÷ novas vai junto da variação)
    const kpis = el('div', { class: 'kpis av-kpis av-kpis5' },
      kpiCom('Backlog inicial', nf.format(mv.inicial), `em aberto em ${dm(mv.vespera)}`, COR.A, { fazer: () => verLista('tinha'), comp: comparacao(mv.inicial, mvA.inicial, null, nf0, rotAnt) }),
      kpiCom('Novas OS', mais(mv.entradas), `abertas no período · ${nf.format(mv.novasAbertas)} seguem abertas`, 'var(--nova)',
        { fazer: () => verLista('entrou'), comp: comparacao(mv.entradas, mvA.entradas, null, nf0, rotAnt) }),
      kpiCom('Encerradas', menos(mv.saidas), `${nf.format(mv.saidasAntigas)} do backlog inicial · ${nf.format(mv.saidasNovas)} novas`, COR.F,
        { fazer: () => verLista('saiu'), comp: comparacao(mv.saidas, mvA.saidas, 'mais', nf0, rotAnt) }),
      kpiCom(noAtual ? 'Backlog atual' : 'Backlog final', nf.format(mv.final), `em aberto em ${dm(mv.ate)}` +
        (futAv ? ` · sem ${plural(futAv, 'aberta', 'abertas')} com abertura depois de ${dm(D.base)}` : ''), 'var(--fraco)',
        { fazer: () => verLista('fim'), comp: comparacao(mv.final, mvA.final, 'menos', nf0, rotAnt) }),
      kpiCom('Variação', sinal(mv.variacao) + (mv.variacaoPct != null && mv.variacao ? ` (${sinalPc(mv.variacaoPct)})` : ''),
        (mv.variacao < 0 ? 'a carteira diminuiu' : mv.variacao > 0 ? 'a carteira cresceu' : 'a carteira ficou igual') +
          (mv.taxaEncerramento == null ? '' : ` · encerradas ÷ novas: ${pc.format(mv.taxaEncerramento)}`), null,
        { cls: mv.variacao < 0 ? 'bom' : mv.variacao > 0 ? 'ruim' : '', comp: comparacao(mv.variacao, mvA.variacao, 'menos', sinal, rotAnt) }));
    const topo = el('article', { class: 'cartao c12', id: 'av-topo', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Avanço do backlog' }),
        el('p', { class: 'nota', text: `${sel.rot} · comparado com ${rotAnt}`,
          title: 'Pelas datas do Protheus: a OS entra no dia da abertura e sai no dia do fim da manutenção. Cada pessoa: pela mão de obra da STL de hoje.' })),
        el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segQuaisDe(av)))),
      kpis);
    // entradas × saídas do período, ao lado da conferência
    const gES = el('div', { class: 'graf' });
    const es = el('article', { class: 'cartao c6', id: 'av-es', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Novas e encerradas no período' }), el('p', { class: 'nota', text: sel.rot })), el('div', { class: 'acoes' })),
      el('div', { class: 'legenda' }, el('span', {}, el('i', { style: 'background:var(--nova)' }), 'Novas OS'), el('span', {}, el('i', { style: 'background:' + COR.F }), 'Encerradas do backlog inicial'),
        el('span', {}, el('i', { style: 'background:' + COR_DEPOIS }), 'Encerradas das novas')), gES);
    // a série: o backlog no fim de cada período, até o escolhido
    const esc = escSerie(sel), unid = { dia: 'dia', semana: 'semana', mes: 'mês' }[esc];
    const janela = janelaDe(sel, esc).map((b) => contaAvanco(todas, b));
    const PARTES_FIM = [{ k: 'ainda', nome: 'Remanescente do backlog inicial', cor: COR.A, num: true }, { k: 'entrouAberta', nome: 'Novas, ainda abertas', cor: 'var(--nova)', num: true }];
    const dicaAv = (l) => [['Backlog inicial', nf.format(l.tinha), COR.A], ['Encerradas', `${nf.format(l.fechou + l.entrouFechou)} · ${nf.format(l.fechou)} do inicial`, COR.F],
      ['Novas OS', `${nf.format(l.entrou)} · ${nf.format(l.entrouFechou)} já encerradas`, 'var(--nova)'], ['Backlog final', nf.format(l.fim)]];
    // (16/11/2026, pedido do Mateus) a progressão da carteira, como a "Gestão da Carteira de Serviço" dos controladores
    const gProg = el('div', { class: 'graf rolar-x' }), daUn = unid === 'semana' ? 'da' : 'do';
    const prog = el('article', { class: 'cartao c12', id: 'av-progressao', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Progressão da carteira' }),
        el('p', { class: 'nota', text: `Em cima, as OS em aberto no fim de cada ${unid}; embaixo, as novas e as encerradas ${daUn} ${unid}` })),
        el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segSerie(sel)))),
      el('div', { class: 'legenda' }, el('span', {}, el('i', { style: 'background:' + COR.A }), `Carteira no fim ${daUn} ${unid}`),
        el('span', {}, el('i', { style: 'background:var(--nova-linha)' }), 'Novas OS'), el('span', {}, el('i', { style: 'background:' + COR.F }), 'Encerradas')),
      gProg);
    const gSeq = el('div', { class: 'graf rolar-x' });
    const seq = el('article', { class: 'cartao c12', id: 'av-seq', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: `Backlog ao fim de cada ${unid}` }),
        el('p', { class: 'nota', text: 'OS em aberto ao fim de cada período · embaixo, % do backlog inicial já encerrado' })), el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segSerie(sel)))),
      el('div', { class: 'legenda' }, ...PARTES_FIM.map((q) => el('span', {}, el('i', { style: 'background:' + q.cor }), q.nome)), el('span', { text: 'no topo, o backlog final' })),
      gSeq);
    // cada pessoa (ou frota): do backlog inicial, quantas encerrou
    const m = new Map();
    for (const o of todas) {
      const kk = avancoDe(o, sel.de, x.ateReal);
      if (!kk) continue;
      const chaves = por === 'frota' ? [o.frota] : o.pessoas.length ? o.pessoas.map((q) => q.nome) : [GRUPO[o.grupo]];
      for (const c of chaves) {
        if (!m.has(c)) m.set(c, { chave: c, nome: c, fechou: 0, ainda: 0, entrouFechou: 0, entrouAberta: 0 });
        m.get(c)[kk]++;
      }
    }
    const grupoDe = { [GRUPO.S]: 'g:S', [GRUPO.T]: 'g:T' };
    const linhas = [...m.values()].map((y) => somaAvanco({ ...y, aponta: por === 'exec' && !grupoDe[y.chave] ? aponta(y.nome) : true }));
    const noGrafico = linhas.filter((y) => y.tinha && !grupoDe[y.chave]).sort((a, b) => b.tinha - a.tinha || b.fechou - a.fechou || PT_NUM(a.nome, b.nome));
    const curto = por === 'exec' ? curtos(noGrafico.map((y) => y.nome)) : null;
    const gCada = el('div', { class: 'graf rolar-x' }), notaCada = el('p', { class: 'nota' });
    const cada = el('article', { class: 'cartao c12', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Encerradas do backlog ' + (por === 'exec' ? 'por executante' : 'por frota') + ' · ' + sel.rot }), notaCada),
        el('div', { class: 'acoes' }, el('div', { class: 'ctl' }, segPor))),
      el('div', { class: 'legenda' }, ...itensBK(BK_AV), el('span', { text: 'no fim, o backlog inicial' })),
      gCada);
    const tCada = el('div', { class: 'bt-rolagem' });
    const tab = el('article', { class: 'cartao c12', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Backlog ' + (por === 'exec' ? 'por executante' : 'por frota') + ' · ' + sel.rot })), el('div', { class: 'acoes' })),
      tCada);
    // a lista: cada grupo pelo que aconteceu à OS no período
    const qual = NA_LISTA[av.lista] ? av.lista : 'saiu';
    const daLista = (o) => NA_LISTA[qual].includes(avancoDe(o, sel.de, x.ateReal));
    const itens = todas.filter(daLista);
    const conta = { tinha: x.tinha, entrou: x.entrou, saiu: x.fechou + x.entrouFechou, fim: x.fim };
    const lista = el('article', { class: 'cartao c12', id: 'av-lista' });
    // (21/12/2026, a etapa 3: cada gráfico numa aba só) o "Novas e encerradas em cada …" do "Mais análises" saiu: era o
    // mesmo gráfico da Visão geral (lá, com o saldo embaixo de cada coluna); a Progressão da carteira, no alto, mostra as duas
    // o histórico dos períodos: a conta de cada um, numa tabela
    const tHist = el('div', { class: 'tab' });
    const hist = el('article', { class: 'cartao c12', id: 'av-historico', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: `Histórico · cada ${unid}` }),
        el('p', { class: 'nota', text: 'O backlog no começo e no fim de cada período, as novas e as encerradas · a linha abre o período' })), el('div', { class: 'acoes' })), tHist);
    raiz.replaceChildren(el('div', { class: 'grade' }, topo, prog, seq,
      recolhido('av-lista', { abrir: 'Ver a lista das OS', fechar: 'Esconder a lista' }, lista),
      recolhido('av-detalhes', { abrir: 'Detalhes da análise (a conferência, as novas e encerradas e o histórico)', fechar: 'Esconder os detalhes' },
        cartaoConferencia(mv, sel, futAv), es, hist),
      maisAnalises('avanco', cada, tab)));
    const varH = (l) => l.fim - l.tinha, encH = (l) => l.fechou + l.entrouFechou;
    tabela(tHist, { id: 'av-hist', linhas: janela, padrao: { k: 'de', dir: 'desc' }, aoClicar: (l) => irPeriodo(l), cols: [
      { k: 'de', rot: 'Período', ord: (l) => l.de, ver: (l) => l.rot },
      { k: 'tinha', rot: 'Backlog inicial', num: true }, { k: 'entrou', rot: 'Novas', num: true },
      { k: 'enc', rot: 'Encerradas', num: true, ord: encH, ver: encH }, { k: 'fechou', rot: '· do inicial', num: true }, { k: 'entrouFechou', rot: '· do período', num: true },
      { k: 'fim', rot: 'Backlog final', num: true }, { k: 'var', rot: 'Variação', num: true, ord: varH, ver: (l) => sinal(varH(l)) },
      { k: 'varPc', rot: 'Variação %', num: true, ord: (l) => (l.tinha ? varH(l) / l.tinha : 0), ver: (l) => (l.tinha && varH(l) ? sinalPc(varH(l) / l.tinha) : '0') },
      { k: 'taxa', rot: 'Encerradas ÷ novas', num: true, ord: (l) => (l.entrou ? encH(l) / l.entrou : -1), ver: (l) => (l.entrou ? pc.format(encH(l) / l.entrou) : '—') }] });
    tHist.querySelector('table').classList.add('img-tabela');
    guardarDados(tHist, { titulo: `Histórico · cada ${unid}`, cab: ['Período', 'Backlog inicial', 'Novas', 'Encerradas', 'Encerradas do inicial', 'Encerradas do período', 'Backlog final', 'Variação', 'Variação %'],
      linhas: [...janela].reverse().map((l) => [l.rot, l.tinha, l.entrou, encH(l), l.fechou, l.entrouFechou, l.fim, varH(l), l.tinha ? Math.round((varH(l) / l.tinha) * 1000) / 10 : 0]) });
    entradasSaidas(gES, mv, { titulo: 'Novas e encerradas · ' + sel.rot });
    progressaoCarteira(gProg, { linhas: janela, titulo: 'Progressão da carteira', unid, marcado: (l) => toca(l, sel), aoClicar: (l) => irPeriodo(l) });
    colunasEmPe(gSeq, { linhas: janela, partes: PARTES_FIM, titulo: `Backlog ao fim de cada ${unid}`, H: 300, passoMin: 46, passoMax: 92,
      nomes: (l) => ({ fortes: [l.curto], fracos: [l.tinha ? pc.format(l.pct) + ' encerrado' : '—'] }), dica: dicaAv,
      marcado: (l) => toca(l, sel), aoClicar: (l) => irPeriodo(l) });
    const rola = barrasBacklog(gCada, { linhas: noGrafico.map((l) => ({ ...l, rot: por === 'exec' ? curto.get(l.nome) : l.nome })), partes: BK_AV,
      titulo: 'Encerradas do backlog ' + (por === 'exec' ? 'por executante' : 'por frota'), limite: 15, chave: 'av-' + por, quem: por === 'exec' ? ['pessoa', 'pessoas'] : ['frota', 'frotas'],
      sub: (l) => (l.pct === null ? '' : pc.format(l.pct) + ' encerrado') + (por === 'exec' && !l.aponta ? ' · não aponta' : por === 'frota' && eqDe.get(l.chave) ? ' · ' + eqDe.get(l.chave) : ''),
      dica: (l) => [['Backlog inicial', nf.format(l.tinha)], ['Encerradas', `${nf.format(l.fechou)} · ${l.pct === null ? '—' : pc.format(l.pct)}`, 'var(--bk-baixada)'], ['Remanescentes', nf.format(l.ainda), 'var(--bk-pendente)'],
        ['Novas OS', `${nf.format(l.entrou)} · ${nf.format(l.entrouFechou)} já encerradas`, 'var(--nova)'], ['Backlog final', nf.format(l.fim)]],
      aoClicar: (l) => aplicar(() => (por === 'frota' ? so('frota', l.chave) : so('exec', l.chave))) });
    notaCada.textContent = noGrafico.length ? `${plural(noGrafico.length, por === 'exec' ? 'pessoa' : 'frota', por === 'exec' ? 'pessoas' : 'frotas')} com backlog no início do período` + (rola ? ' · role para o lado' : '') : '';
    tabelaNums(tCada, { id: 'av-' + por, linhas, totalRot: 'Backlog inicial', padrao: { k: '_tot', dir: 'desc' },
      nome: { rot: por === 'exec' ? 'Executante' : 'Frota', ver: (l) => [l.nome, por === 'frota' ? eqDe.get(l.chave) || '' : grupoDe[l.chave] ? 'ninguém da equipe na STL' : l.aponta ? '' : foraTxt(l.nome)] },
      partes: [{ k: 'tinha' }],
      cols: [{ k: 'fechou', rot: 'Encerradas do inicial' }, { k: 'pct', rot: '% encerrado', val: (l) => (l.pct === null ? -1 : l.pct), fmt: (v) => (v < 0 ? '—' : pc.format(v)) },
        { k: 'ainda', rot: 'Remanescentes' }, { k: 'entrou', rot: 'Novas OS' }, { k: 'entrouFechou', rot: 'Novas já encerradas' }, { k: 'fim', rot: noAtual ? 'Backlog atual' : 'Backlog final' }],
      vazioTxt: 'Sem backlog neste período com estes filtros.',
      aoClicar: (l) => aplicar(() => (por === 'frota' ? so('frota', l.chave) : so('exec', grupoDe[l.chave] || l.chave))) });
    carteira(lista, itens, itens, { chave: 'av', semSegm: true, titulo: TIT_LISTA[qual] + ' · ' + sel.rot,
      nota: { tinha: `Em aberto em ${dm(mv.vespera)}, véspera do período`, entrou: 'Abertas no Protheus dentro do período, encerradas ou não',
        saiu: `Encerradas no Protheus no período, até ${dm(mv.ate)}: as do backlog inicial e as novas`, fim: `Em aberto em ${dm(mv.ate)}`,
        fechou: 'Do backlog inicial, as encerradas no período', entrouFechou: 'Abertas e encerradas dentro do período' }[qual] });
    lista.querySelector('.cab .acoes').prepend(el('div', { class: 'ctl' }, el('div', { class: 'seg', role: 'group', 'aria-label': 'Quais OS' }, ...LISTAS_AV.map(([kk, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(qual === kk), text: `${rot} · ${nf.format(conta[kk])}`, on: { click: () => { av.lista = kk; zerarPaginas(); desenhar(); } } })))));
    if (V.rolar === 'av-lista') { V.rolar = ''; requestAnimationFrame(() => lista.scrollIntoView({ block: 'start', behavior: 'smooth' })); }
  }

  // ── OS preventivas (11/11/2026, pedido do Mateus): fora da carteira, com os números delas aqui ──
  function desenharPreventivas() {
    const raiz = $('#preventivas');
    const Rp = recorte({ sem: 'sit', lista: OS_PREV }), sel = periodoSel();
    const ab = Rp.abertas, lib = ab.filter((o) => o.sit === 'A').length, v90 = ab.filter((o) => o.faixa === 3).length;
    const mv = movimentoDe(Rp.todas, sel.de, sel.ate), pg = contaProg(Rp.todas, sel);
    // (19/11/2026) as preventivas com a data programada no período e ninguém na STL: não contam como programadas, e o
    // "Ver quais" põe só elas na lista de baixo (o mesmo botão volta para todas)
    const estP = V.cart.prev || (V.cart.prev = { lim: PASSO() });
    const semExecPv = (o) => IND.noPeriodo(o, sel.de, sel.ate, IC).sem;
    const soSem = estP.so === 'semExec' && pg.semExec > 0;
    const notaSemPrev = pg.semExec ? el('p', { class: 'nota pg-semexec' }, el('b', { text: plural(pg.semExec, 'preventiva', 'preventivas') }),
      ` com a data no período e ninguém na STL: ${pg.semExec === 1 ? 'não conta como programada' : 'não contam como programadas'}. `,
      el('button', { type: 'button', class: 'concil-ver', text: soSem ? 'Mostrar todas na lista' : 'Ver quais',
        on: { click: () => { estP.so = soSem ? '' : 'semExec'; estP.lim = PASSO(); if (!soSem) V.rolar = 'prev-lista'; desenhar(); } } })) : null;
    const topo = el('article', { class: 'cartao c12', id: 'prev-topo', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'OS preventivas' }),
        el('p', { class: 'nota', text: 'As OS com Plano Manut. no Protheus: fora da carteira de OS, com os números delas aqui' })), el('div', { class: 'acoes' })),
      el('b', { class: 'pg-rot', text: sel.rot }),
      el('div', { class: 'kpis mini pg-kpis' },
        kpiCom('Em aberto', nf.format(ab.length), `${plural(lib, 'liberada', 'liberadas')} · ${plural(ab.length - lib, 'não liberada', 'não liberadas')}`, COR.A),
        kpiCom('Novas no período', mais(mv.entradas), 'pela data de abertura', 'var(--nova)'),
        kpiCom('Encerradas no período', menos(mv.saidas), `${nf.format(mv.saidasNovas)} novas · ${nf.format(mv.saidasAntigas)} antigas`, COR.F),
        kpiCom('Programadas no período', nf.format(pg.n), `${nf.format(pg.prazo)} encerradas no período` + (pg.semExec ? ` · ${nf.format(pg.semExec)} sem executante não contam` : ''), COR.prog),
        kpiCom('Há mais de 90 dias', nf.format(v90), ab.length ? pc.format(v90 / ab.length) + ' das em aberto' : '—', COR.alerta, { cls: v90 ? 'ruim' : '' })),
      notaSemPrev);
    // por frota: as em aberto e as encerradas no período
    const m = new Map();
    for (const o of Rp.base) {
      if (!m.has(o.frota)) m.set(o.frota, { chave: o.frota, frota: o.frota, sub: eqDe.get(o.frota) || '', A: 0, P: 0, F: 0 });
      m.get(o.frota)[o.sit]++;
    }
    const pf = [...m.values()].sort((x, y) => y.A + y.P - x.A - x.P || y.F - x.F || PT_NUM(x.frota, y.frota));
    const gF = el('div', { class: 'graf rolar-x' });
    const porFr = el('article', { class: 'cartao c12', id: 'prev-frotas', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Preventivas por frota' }),
        el('p', { class: 'nota', text: `Em aberto hoje e encerradas no período (${sel.rot.toLowerCase()}) · ${plural(pf.length, 'frota', 'frotas')}` })), el('div', { class: 'acoes' })),
      el('div', { class: 'legenda' }, ...itensBK()), gF);
    const lista = el('article', { class: 'cartao c12', id: 'prev-lista' });
    // (03/12/2026) visão da Carteira: à vista os números e a lista; o gráfico por frota no Mais análises
    raiz.replaceChildren(el('div', { class: 'grade' }, topo, lista, maisAnalises('preventivas', porFr)));
    barrasBacklog(gF, { linhas: pf.map((l) => ({ ...l, rot: l.frota, baix: l.F, pend: l.A + l.P })), titulo: 'Preventivas por frota', limite: 15, chave: 'prev-frotas',
      sub: (l) => l.sub, dica: (l) => [['Em aberto', nf.format(l.A + l.P), COR.A], ['· liberadas', nf.format(l.A)], ['· não liberadas', nf.format(l.P)], ['Encerradas no período', nf.format(l.F), COR.F]],
      aoClicar: (l) => aplicar(() => so('frota', l.frota)) });
    const baseL = soSem ? Rp.todas.filter(semExecPv) : Rp.base;
    carteira(lista, baseL.filter((o) => casa('sit', o)), baseL, { chave: 'prev', titulo: soSem ? 'As OS preventivas · com data no período e sem executante' : 'As OS preventivas',
      nota: soSem ? 'Com a data programada no período e ninguém na STL · "Mostrar todas na lista", lá em cima, volta para todas'
        : `Em aberto hoje e encerradas no período (${sel.rot.toLowerCase()}) · fora das contas da carteira` });
    if (V.rolar === 'prev-lista') { V.rolar = ''; requestAnimationFrame(() => lista.scrollIntoView({ block: 'start', behavior: 'smooth' })); }
  }

  // ── Auditoria (11/11/2026): de onde vem cada número e o que não fecha ──
  // A conta do período (a mesma do Avanço), o funil do Protheus ao painel (o que ficou de fora e por quê),
  // os pontos de atenção dos dados e a comparação entre duas atualizações guardadas (dias/ no bucket).
  // Nada aqui corrige número: o que não fecha aparece como divergência, com a OS.
  const dataHora = (x) => { const d = new Date(x); return isNaN(d) ? '' : `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };
  const copias = new Map();   // o dia → a cópia baixada (uma vez por abertura do painel)
  const baixarCopia = (dia) => {
    if (!copias.has(dia)) copias.set(dia, fontes.dia(dia).then((pk) => { if (!pk || !pk.D) throw new Error(`a cópia de ${br(dia)} não abriu`); return pk; })
      .catch((e) => { copias.delete(dia); throw e; }));
    return copias.get(dia);
  };
  /** Carrega uma vez a lista das cópias e o índice das atualizações; desenha de novo quando chegam. */
  function carregarAuditoria() {
    const au = V.aud;
    if (!fontes) { au.dias = au.dias || []; au.imp = au.imp || []; return; }
    const volta = () => { if (V.aba === 'auditoria') desenhar(); };
    if (au.dias === null) {
      au.dias = 'carregando';
      Promise.resolve().then(() => fontes.dias()).then((l) => {
        au.dias = Array.isArray(l) ? l : [];
        au.b = au.b || (au.dias.includes(D.base) ? D.base : au.dias[au.dias.length - 1] || '');
        au.a = au.a || [...au.dias].reverse().find((d) => d < au.b) || '';
      }).catch((e) => { au.dias = []; au.erro = 'Não deu para ler as cópias guardadas: ' + ((e && e.message) || e); }).then(volta);
    }
    if (au.imp === null) {
      au.imp = 'carregando';
      Promise.resolve().then(() => fontes.importacoes()).then((l) => { au.imp = Array.isArray(l) ? l : []; }).catch(() => { au.imp = []; }).then(volta);
    }
  }
  const linConta = (rot, v, cls = '', fazer = null) => el('tr', { class: cls },
    el('th', { scope: 'row' }, fazer ? el('button', { type: 'button', class: 'concil-ver', text: rot, title: 'Ver as OS', on: { click: fazer } }) : rot), el('td', { text: v }));

  // ── a Dt. Original mudada pelo Protheus (21/12/2026, a etapa 2 da auditoria) ──
  // Sob demanda: o botão lê as cópias guardadas, uma por vez (IND.aberturasDasCopias; a do dia do painel é o próprio D),
  // e o rastro fica em V.aud.dto até o painel fechar. Só conta: nenhum número do painel muda (a regra é do Mateus).
  const andamentoDto = (dt) => (dt.n ? `Lendo a cópia ${nf.format(dt.i)} de ${nf.format(dt.n)}…` : 'Lendo a lista das cópias guardadas…');
  function contarDtOrig() {
    const dt = V.aud.dto;
    if (!fontes || dt.estado === 'contando') return;
    Object.assign(dt, { estado: 'contando', i: 0, n: 0, r: null, erro: '' });
    Promise.resolve().then(() => fontes.dias()).then((l) => {
      const dias = [...(Array.isArray(l) ? l : []).filter((d) => d < D.base), D.base];
      // o painel fechou no meio: o resto não baixa (conta como falha e acaba logo)
      return IND.aberturasDasCopias(dias, (d) => (fim.signal.aborted ? null : d === D.base ? { D } : fontes.dia(d)), { aoAndar: (i, n) => {
        dt.i = i; dt.n = n;
        if (dt.vivo && dt.vivo.isConnected) dt.vivo.textContent = andamentoDto(dt);
      } });
    }).then((r) => {
      if (r.lidas >= 2) { dt.r = r; dt.estado = 'pronto'; return; }
      dt.estado = 'erro';
      dt.erro = (r.falhas ? `${plural(r.falhas, 'cópia não abriu', 'cópias não abriram')}; ` : '') + 'sem duas cópias, não há o que comparar.';
    }, (e) => { dt.estado = 'erro'; dt.erro = (e && e.message) || String(e); })
      .then(() => { dt.vivo = null; if (!fim.signal.aborted && V.aba === 'auditoria') desenhar(); });
  }
  /** O cartão: antes de contar, o que é e o botão; contando, o andamento; contado, o que mudou e o peso nos números de
   *  hoje (IND.resumoDasAberturas, com os filtros da barra menos a Situação). `verPonto` abre a lista lá embaixo. */
  function cartaoDtOrig(todas, sel, cab, verPonto) {
    const dt = V.aud.dto, tit = 'A Dt. Original mudada pelo Protheus';
    // o Enviar (Baixar os números) só com a conta feita: antes, o cartão não tem o que mandar
    const caixa = el('article', { class: 'cartao c12', id: 'aud-dtorig', 'data-imagem': dt.estado === 'pronto' });
    const nota = `${sel.rot} · ${filtrosTxt() || 'sem filtros'}`;
    if (!fontes) {
      caixa.replaceChildren(cab(tit, nota), el('p', { class: 'nota', text: 'As cópias guardadas não estão disponíveis aqui.' }));
      return caixa;
    }
    if (dt.estado !== 'pronto') {
      const dias = Array.isArray(V.aud.dias) ? [...V.aud.dias.filter((d) => d < D.base), D.base] : null;
      const prog = el('p', { class: 'nota', text: dt.estado === 'contando' ? andamentoDto(dt) : '' });
      prog.hidden = dt.estado !== 'contando';
      if (dt.estado === 'contando') dt.vivo = prog;
      const botao = el('button', { type: 'button', class: 'botao prim', text: dt.estado === 'contando' ? 'Contando…' : 'Contar nas cópias guardadas', disabled: dt.estado === 'contando',
        on: { click: () => { botao.disabled = true; botao.textContent = 'Contando…'; prog.hidden = false; prog.textContent = andamentoDto({ n: 0 }); dt.vivo = prog; contarDtOrig(); } } });
      const poucas = dias && dias.length < 2;
      caixa.replaceChildren(cab(tit, nota),
        el('p', { class: 'nota', text: 'O Protheus muda a Dt. Original (a abertura do painel) ao reprogramar ou encerrar a OS programada. A contagem diz quantas mudaram; nada muda no painel.' }),
        ...(poucas ? [el('p', { class: 'nota', text: 'Ainda não há cópias guardadas para comparar: a contagem fica disponível a partir da próxima atualização com o Protheus.' })]
          : [el('div', { class: 'aud-ctl' }, botao, el('span', { class: 'nota', text: dias ? `${plural(dias.length, 'cópia', 'cópias')}, de ${br(dias[0])} a ${br(D.base)} · uma por vez: pode demorar um pouco` : 'Uma cópia por vez: pode demorar um pouco' })), prog]),
        ...(dt.estado === 'erro' ? [el('p', { class: 'concil-res ruim', text: '⚠ Não deu para contar: ' + dt.erro })] : []),
        comoContado(['Ao reprogramar ou encerrar a OS programada, o Protheus põe na Dt. Original a P. In. Man. de antes. A idade, as OS novas do período e as lançadas depois do serviço dependem dela.',
          'A contagem lê as cópias guardadas, uma por dia de export, e mostra quantas OS mudaram e o peso disso nos números de hoje. Nada muda no painel.']));
      return caixa;
    }
    const r = dt.r, x = IND.resumoDasAberturas(r, todas, { de: sel.de, ate: sel.ate, base: D.base });
    const ver = (k, n) => (n ? () => verPonto(k) : null);
    const linhasE = [
      ['OS com a Dt. Original mudada', x.mexidas.size, 'tit', ver('dtorig', x.mexidas.size)],
      ['Mudanças vistas', x.mudancas, 'tit'],
      ['· ao encerrar a OS', x.encerrou],
      ['· com a OS em aberto (reprogramada ou outra mudança)', x.aberta],
      ...(x.fechada ? [['· com a OS já encerrada', x.fechada]] : []),
      ...(x.reabriu ? [['· ao reabrir a OS', x.reabriu]] : []),
      ['Mudanças para uma data depois', x.depois, 'tit'],
      ...(x.diasDepois != null ? [['· mediana do adiamento', plural(x.diasDepois, 'dia', 'dias')]] : []),
      ['Mudanças para uma data antes', x.antes, 'tit'],
      ...(x.comProg ? [['A data nova é a P. In. Man. de antes', `${nf.format(x.virouProg)} de ${nf.format(x.comProg)}`, 'tit']] : [])];
    const linhasD = [
      ['Lançadas depois do serviço (o fim antes da abertura)', x.lancDepois, 'tit', ver('depois', x.lancDepois)],
      ['· com a Dt. Original mudada', x.lancDepoisMexidas.size],
      ['· deixariam de ser', x.deixariam.size],
      ['Em aberto há mais de 90 dias', x.mais90, 'tit'],
      ['· pela primeira data vista, seriam', x.mais90Primeira],
      ['Em aberto com a Dt. Original mudada', x.abertasMexidas.size, 'tit'],
      ['OS novas no período (abertas nele)', x.novas, 'tit'],
      ['· pela primeira data vista, eram de antes', x.novasDeAntes.size]];
    const tabelaDe = (h3, linhas) => {
      const d = el('div', {}, el('h3', { class: 'kpis-tit', text: h3 }),
        el('table', { class: 'concil' }, el('tbody', {}, ...linhas.map(([rot, v, cls, fazer]) => linConta(rot, typeof v === 'number' ? nf.format(v) : v, cls || '', fazer || null)))));
      guardarDados(d, { titulo: h3, cab: ['Conta', 'Valor'], linhas: linhas.map(([rot, v]) => [rot, v]) });
      return d;
    };
    caixa.replaceChildren(cab(tit, nota),
      el('div', { class: 'aud-par' },
        tabelaDe(`O que mudou · ${plural(r.lidas, 'cópia', 'cópias')}, de ${br(r.desde)} a ${br(r.ate)}`, linhasE),
        tabelaDe('O peso nos números de hoje, se valesse a primeira data vista', linhasD)),
      el('ul', { class: 'concil-notas' },
        r.falhas ? el('li', { text: `${plural(r.falhas, 'cópia não abriu e ficou', 'cópias não abriram e ficaram')} de fora: a seguinte compara com a última vez em que a OS foi vista.` }) : null,
        el('li', { text: 'Nada aqui muda os números do painel.' })),
      comoContado([`Só aparece o que mudou entre duas cópias guardadas: a mudança de antes da primeira (${br(r.desde)}), ou a que mudou e voltou entre duas, não.`,
        'A primeira data vista é a mais perto da data de inclusão que as cópias têm; a de verdade só o Protheus tem. Se a STJ puder trazer uma data que não muda, a regra pode usar ela.',
        'As preventivas ficam de fora, como na carteira; os filtros da barra valem, menos a Situação.'], 'concil-notas'));
    return caixa;
  }
  function desenharAuditoria() {
    const raiz = $('#auditoria');
    carregarAuditoria();
    const todas = semSituacao().todas, sel = periodoSel();
    const mv = movimentoDe(todas, sel.de, sel.ate);
    const cab = (tit, nota, ...acoes) => el('div', { class: 'cab' }, el('div', {}, el('h2', { text: tit }), el('p', { class: 'nota', text: nota })), el('div', { class: 'acoes' }, ...acoes));
    // o funil: cada linha da STJ e o que foi feito dela
    const A = D.auditoria;
    let funil;
    if (A) {
      const calc = A.linhasHoje + A.linhasHist - A.foraDaLista - (A.semNumero || 0) - A.repetidasHoje - A.repetidasHist - A.canceladas - A.semFim - A.antesDe;
      const ok = calc === A.consideradas && A.consideradas === D.os.length;
      funil = el('article', { class: 'cartao c6', id: 'aud-funil', 'data-imagem': true },
        cab('Do Protheus ao painel', `O export inteiro (sem os filtros) · Protheus de ${br(D.base)}`),
        el('table', { class: 'concil' }, el('tbody', {},
          linConta('Linhas da STJ de hoje', nf.format(A.linhasHoje)),
          linConta('+ Linhas da base histórica', mais(A.linhasHist)),
          linConta('− De frotas fora da lista do PCM', menos(A.foraDaLista)),
          A.semNumero ? linConta('− Sem número de OS (não dá para identificar)', menos(A.semNumero)) : null,
          linConta('− Repetidas no export de hoje', menos(A.repetidasHoje)),
          linConta('− Da base histórica que o export de hoje já trouxe', menos(A.repetidasHist)),
          linConta('− Canceladas no Protheus', menos(A.canceladas)),
          linConta('− Encerradas sem a data de fim', menos(A.semFim)),
          linConta(`− Encerradas antes de ${br(A.desde)}`, menos(A.antesDe)),
          linConta('= OS consideradas', nf.format(calc), 'soma'),
          linConta('OS no painel', nf.format(D.os.length), 'achado'),
          linConta('· corretivas (a carteira)', nf.format(OS.length)),
          linConta('· preventivas (aba OS preventivas)', nf.format(OS_PREV.length)))),
        el('p', { class: 'concil-res ' + (ok ? 'bom' : 'ruim') }, ok ? '✓ Todas as linhas estão contadas: cada uma entrou no painel ou tem o motivo de ter ficado de fora.'
          : `⚠ Divergência: a conta dá ${nf.format(calc)}, o painel tem ${nf.format(D.os.length)} (diferença ${sinal(D.os.length - calc)}).`),
        comoContado([`Encerradas antes de ${br(A.desde)} ficam fora: o backlog refeito para antes dessa data sai menor que o real.`,
          'Repetida é a mesma OS (filial e número) duas vezes: vale a primeira, e o export de hoje vem antes da base histórica.'], 'concil-notas'));
    } else {
      funil = el('article', { class: 'cartao c6', id: 'aud-funil' }, cab('Do Protheus ao painel', `Protheus de ${br(D.base)}`),
        el('p', { class: 'nota', text: 'Quantas linhas vieram do Protheus e por que cada uma ficou de fora (outra frota, repetida, cancelada, sem data de fim) aparece a partir da próxima atualização com o Protheus.' }));
    }
    // os pontos de atenção: o que pede cuidado nos dados (com os filtros da barra)
    const temOrigem = D.os.some((a) => a.length > 21), canc = Array.isArray(D.canceladas) ? D.canceladas : null;
    const H = D.historica || {};
    const PONTOS = [
      // (30/12/2026, a etapa 7) `curto`: a linha à vista; `txt`: a explicação inteira, no Como é contado do cartão
      { k: 'depois', rot: 'Lançadas depois do serviço', casa: (o) => o.sit === 'F' && !!o.fim && !!o.abertura && o.fim < o.abertura,
        curto: 'O fim antes da abertura: a OS foi aberta depois do serviço.',
        txt: 'Encerradas com o fim antes da abertura (a OS foi aberta no Protheus depois do serviço): entram e saem no dia da abertura.' },
      { k: 'futuro', rot: 'Datas depois do export', casa: (o) => (!!o.abertura && o.abertura > D.base) || (!!o.fim && o.fim > D.base),
        curto: `Abertura ou fim depois de ${br(D.base)}.`, txt: `Abertura ou fim depois de ${br(D.base)}: provável erro de digitação no Protheus.` },
      { k: 'hist', rot: 'Abertas que vêm só da base histórica', casa: (o) => o.origemHist && o.sit !== 'F', sem: !temOrigem,
        curto: temOrigem ? 'Com a situação do dia em que a base histórica foi feita.' : 'Contadas a partir da próxima atualização com o Protheus.',
        txt: temOrigem ? `A situação é a do dia em que a base histórica foi feita${H.feito_em ? ' (' + br(H.feito_em.slice(0, 10)) + ')' : ''}: se alguma foi encerrada depois, o painel ainda a conta em aberto.`
          : 'Contadas a partir da próxima atualização com o Protheus.' },
      { k: 'semAb', rot: 'Sem data de abertura', casa: (o) => !o.abertura, curto: 'Ficam fora das contas do período.', txt: 'Ficam fora das contas do período (não se sabe quando entraram).' },
      { k: 'semExec', rot: 'Abertas sem executante', casa: (o) => o.sit !== 'F' && o.grupo === 'S', curto: 'Ninguém da equipe nem terceiro na STL.',
        txt: 'Ninguém da equipe nem terceiro na STL. Com data programada, não contam como programadas.' },
      // (29/12/2026) para conferir se a Programação conta a mais (IND.programadaPeloServico): só a lista, nenhum número muda
      { k: 'progServ', rot: 'Programadas só pelo dia do serviço', casa: (o) => IND.programadaPeloServico(o, sel.de, sel.ate, IC), cols: ['cat', 'abertura', 'progEm', 'inicioMan', 'fim'],
        curto: 'Encerradas contadas como programadas no período só pela data do serviço — confira na lista.',
        txt: `Encerradas que a Programação conta como programadas no período (${sel.rot}), fora da categoria Programada, com a data programada no dia do serviço (o início ou o fim). Ao encerrar, o Protheus põe a data do serviço na P. In. Man.: se ninguém programou antes, a OS conta como programada sem ter sido. A programada de verdade e feita no dia também aparece aqui — confira na lista.` },
      // sem o CPF em nenhuma OS, o aviso (o que fazer) fica à vista inteiro
      { k: 'semAbriu', rot: 'Sem quem abriu (CPF)', casa: (o) => !o.abertaPor,
        ...(!OS_TUDO.some((o) => o.abertaPor) ? { curto: 'Nenhuma OS tem o CPF de quem abriu: a STJ desta atualização veio sem a coluna Usr Inclusao (ou com um nome que o painel não reconheceu). Exporte a STJ com essa coluna e atualize.' }
          : { curto: 'A base histórica não tem essa coluna; nas OS de 2026, o export não trouxe.', txt: 'A base histórica (antes de 2026) não tem essa coluna; nas OS de 2026 em diante, é o que o export não trouxe.' }) }];
    // (21/12/2026) contada a Dt. Original (o cartão abaixo), as OS com ela mudada viram um ponto: a lista lá embaixo mostra
    const dto = V.aud.dto;
    if (dto.estado === 'pronto') PONTOS.push({ k: 'dtorig', rot: 'Dt. Original mudada', casa: (o) => !!IND.primeiraAbertura(dto.r, o),
      curto: `A abertura de hoje não é a primeira vista nas cópias guardadas (desde ${br(dto.r.desde)}).`,
      txt: `A abertura de hoje não é a primeira vista nas cópias guardadas (desde ${br(dto.r.desde)}): o Protheus a mudou. A idade e as OS novas do período usam a de hoje.` });
    const conta = Object.fromEntries(PONTOS.map((q) => [q.k, q.sem ? null : todas.filter(q.casa).length]));
    const verPonto = (k) => { (V.cart.aud || (V.cart.aud = { lim: PASSO() })).g = k; V.rolar = 'aud-lista'; desenhar(); };
    const atencao = el('article', { class: 'cartao c12', id: 'aud-atencao', 'data-imagem': true },
      cab('Pontos de atenção nos dados', 'Com os filtros da barra · clique para ver as OS'),
      el('ul', { class: 'aud-pontos' },
        ...PONTOS.map((q) => el('li', {}, el('button', { type: 'button', class: 'aud-n' + (conta[q.k] ? ' tem' : ''), disabled: !conta[q.k], text: conta[q.k] == null ? '—' : nf.format(conta[q.k]),
          'aria-label': `${q.rot}: ver as OS`, on: { click: () => verPonto(q.k) } }), el('div', {}, el('b', { text: q.rot }), el('span', { text: q.curto || q.txt })))),
        el('li', {}, el('span', { class: 'aud-n' + (canc && canc.length ? ' tem' : ''), text: canc ? nf.format(canc.length) : '—' }),
          el('div', {}, el('b', { text: 'Canceladas no Protheus' }), el('span', { text: canc ? 'Fora da carteira.' + (canc.length ? ' OS: ' + canc.slice(0, 12).map((c) => c[0]).join(', ') + (canc.length > 12 ? '…' : '') : '')
            : 'Contadas a partir da próxima atualização com o Protheus.' })))),
      comoContado([...PONTOS.filter((q) => q.txt && q.txt !== q.curto).map((q) => el('li', {}, el('b', { text: q.rot + ': ' }), q.txt)),
        ...(canc ? [el('li', {}, el('b', { text: 'Canceladas no Protheus: ' }), 'ficam fora da carteira — não entram nem saem.')] : []),
        'O número abre a lista dessas OS, lá embaixo. Um ponto pode ter OS de outro: as contas não se somam.']));
    // comparar duas atualizações
    const comparar = el('article', { class: 'cartao c12', id: 'aud-comparar', 'data-imagem': true });
    desenharComparacao(comparar, cab);
    // o histórico das atualizações (o índice)
    const historico = el('article', { class: 'cartao c12', id: 'aud-historico' });
    desenharHistorico(historico, cab);
    // conferir com a STJ (11/11/2026): a STJ exportada por data de abertura traz as OS abertas no período e a
    // situação delas hoje; o painel conta a encerrada pela data de fim, inclusive a aberta antes. Lado a lado.
    const corte = (D.historica && D.historica.corte) || '2026-01-01', feito = D.historica && D.historica.feito_em ? br(String(D.historica.feito_em).slice(0, 10)) : '';
    const fimP = sel.ate < D.base ? sel.ate : D.base;
    const abP = todas.filter((o) => o.abertura && o.abertura >= sel.de && o.abertura <= fimP), abPenc = abP.filter((o) => o.sit === 'F').length;
    const encP = todas.filter((o) => { const sd = IND.saidaDe(o); return !!sd && sd >= sel.de && sd <= fimP; }), encNovas = encP.filter((o) => o.abertura >= sel.de).length;
    const abHoje = todas.filter((o) => o.sit !== 'F'), abHist = abHoje.filter((o) => (temOrigem ? o.origemHist : !!o.abertura && o.abertura < corte)).length;
    const conferir = el('article', { class: 'cartao c6', id: 'aud-stj', 'data-imagem': true },
      cab('Conferir com a STJ', `${sel.rot} · ${filtrosTxt() || 'sem filtros'}`),
      el('table', { class: 'concil' }, el('tbody', {},
        linConta('OS abertas no período (Dt. Original)', nf.format(abP.length), 'tit'),
        linConta('· hoje encerradas (Término = Sim)', nf.format(abPenc)),
        linConta('· hoje em aberto', nf.format(abP.length - abPenc)),
        linConta('Encerradas no período (pela data de fim)', nf.format(encP.length), 'tit'),
        linConta('· abertas no próprio período', nf.format(encNovas)),
        linConta('· abertas antes do período', nf.format(encP.length - encNovas)),
        linConta('Em aberto hoje', nf.format(abHoje.length), 'tit'),
        linConta(temOrigem ? '· só na base histórica (situação antiga)' : `· abertas antes de ${br(corte)} (vêm da base histórica)`, nf.format(abHist)),
        linConta('Preventivas abertas no período (fora da conta)', nf.format(recorte({ sem: 'sit', lista: OS_PREV }).todas.filter((o) => o.abertura && o.abertura >= sel.de && o.abertura <= fimP).length), 'tit'))),
      comoContado(['A STJ traz também as preventivas (Plano Manut. diferente de 000000): no painel elas ficam na aba OS preventivas. Para comparar com a STJ inteira, some a última linha.',
        'O painel não separa por filial: traz as OS dos bens da lista de frotas do PCM, de qualquer filial. Para comparar com a STJ de uma filial, escolha a filial em Mais filtros → Filial; os bens da filial fora da lista não estão no painel (veja Por filial).',
        'A STJ exportada por data de abertura só traz as OS abertas no período: o "encerradas" dela é a linha "hoje encerradas". O painel conta como encerrada no período a OS que saiu nele, inclusive a aberta antes — a linha "abertas antes do período", que a STJ do período não traz.',
        `As OS abertas antes de ${br(corte)} vêm da base histórica${feito ? ', com a situação de ' + feito : ''}, quando a STJ de hoje não as traz: se alguma foi encerrada depois, o painel ainda a conta em aberto. Para atualizá-las, exporte a STJ e a STL desde 01/01/2024.`], 'concil-notas'));
    // por filial (11/11/2026): as linhas da STJ de hoje de cada filial e quantas entraram; os bens fora da lista
    const filiais = A && A.porFilial ? Object.entries(A.porFilial).sort((x, y) => y[1].linhas - x[1].linhas) : null;
    const tFil = el('div', { class: 'tab' });
    const porFil = el('article', { class: 'cartao c6', id: 'aud-filiais', 'data-imagem': true },
      cab('Por filial', `A STJ de hoje (sem os filtros) · Protheus de ${br(D.base)}`),
      filiais ? tFil : el('p', { class: 'nota', text: 'As linhas da STJ de cada filial (e os bens fora da lista do PCM) aparecem a partir da próxima atualização com o Protheus.' }),
      A && A.foraBens && A.foraBens.length ? el('div', { class: 'aud-bens' }, el('h3', { class: 'kpis-tit', text: `Bens fora da lista do PCM · ${plural(A.foraBensTotal, 'bem', 'bens')}` }),
        el('p', { class: 'nota', text: A.foraBens.slice(0, 15).map((b) => `${b.bem}${b.nome ? ' ' + b.nome.toLowerCase() : ''} (${nf.format(b.n)})`).join(' · ') +
          (A.foraBensTotal > 15 ? ` · e mais ${plural(A.foraBensTotal - 15, 'bem', 'bens')}` : '') }),
        el('p', { class: 'nota', text: 'Estes bens têm OS na STJ, mas não estão na lista de frotas do PCM: as OS deles não entram no painel.' })) : null);
    const lista = el('article', { class: 'cartao c12', id: 'aud-lista' });
    raiz.replaceChildren(el('div', { class: 'grade' }, cartaoConferencia(mv, sel, sel.ate >= D.base ? todas.filter((o) => IND.abreDepois(o, D.base)).length : 0),
      conferir, funil, porFil, atencao, cartaoDtOrig(todas, sel, cab, verPonto), comparar, historico, lista));
    if (filiais) {
      tabela(tFil, { id: 'aud-fil', linhas: filiais.map(([f, x]) => ({ f, ...x, saidas: x.repetidas + x.semFim + x.antesDe + (x.semNumero || 0), painel: x.corretivas + x.preventivas })), padrao: { k: 'linhas', dir: 'desc' },
        cols: [{ k: 'f', rot: 'Filial' }, { k: 'linhas', rot: 'Linhas da STJ', num: true }, { k: 'fora', rot: 'Bens fora da lista', num: true }, { k: 'canceladas', rot: 'Canceladas', num: true },
          { k: 'saidas', rot: 'Outras saídas', num: true }, { k: 'corretivas', rot: 'Corretivas', num: true }, { k: 'preventivas', rot: 'Preventivas', num: true }] });
      tFil.querySelector('table').classList.add('img-tabela');
      guardarDados(tFil, { titulo: 'Por filial', cab: ['Filial', 'Linhas da STJ', 'Bens fora da lista', 'Canceladas', 'Repetidas', 'Encerradas sem fim', 'Encerradas antes de 2024', 'Corretivas', 'Preventivas'],
        linhas: filiais.map(([f, x]) => [f, x.linhas, x.fora, x.canceladas, x.repetidas, x.semFim, x.antesDe, x.corretivas, x.preventivas]) });
    }
    const doPonto = PONTOS.filter((q) => !q.sem);
    // (08/12/2026) a lista abre no primeiro ponto que tem OS (abria no primeiro da lista, quase sempre com 0)
    const estAud = V.cart.aud || (V.cart.aud = { lim: PASSO() });
    if (!estAud.g) { const p1 = doPonto.find((q) => conta[q.k]); if (p1) estAud.g = p1.k; }
    carteira(lista, null, todas.filter((o) => doPonto.some((q) => q.casa(o))), { chave: 'aud', titulo: 'As OS dos pontos de atenção', nota: 'A situação de hoje no Protheus, com os filtros da barra',
      grupos: doPonto.map((q) => ({ k: q.k, rot: q.rot, casa: q.casa, ...(q.cols ? { cols: q.cols } : {}) })) });
    if (V.rolar === 'aud-lista') { V.rolar = ''; requestAnimationFrame(() => lista.scrollIntoView({ block: 'start', behavior: 'smooth' })); }
  }

  /** A comparação de duas cópias: a conta da carteira de uma para a outra e o backlog registrado × refeito. */
  function desenharComparacao(caixa, cab) {
    const au = V.aud;
    const nota = 'Cada atualização com o Protheus guarda uma cópia do dia. Escolha duas e veja o que mudou entre elas, OS por OS.';
    if (!fontes) return caixa.replaceChildren(cab('Comparar duas atualizações', nota), el('p', { class: 'nota', text: 'As cópias guardadas não estão disponíveis aqui.' }));
    if (au.dias === 'carregando' || au.dias === null) return caixa.replaceChildren(cab('Comparar duas atualizações', nota), el('p', { class: 'nota', text: 'Lendo as cópias guardadas…' }));
    const dias = au.dias;
    if (dias.length < 2) {
      return caixa.replaceChildren(cab('Comparar duas atualizações', nota), el('p', { class: 'nota', text: au.erro || (dias.length
        ? `Só há a cópia de ${br(dias[0])}. A comparação fica disponível a partir da próxima atualização.` : 'Ainda não há cópias guardadas. Cada atualização com o Protheus guarda a sua.') }));
    }
    const escolha = (rot, k) => {
      const sl = el('select', { 'aria-label': rot, on: { change: (e) => { au[k] = e.target.value; au.res = null; au.cat = ''; desenhar(); } } },
        ...dias.map((d) => el('option', { value: d, text: br(d) })));
      sl.value = au[k];
      return el('label', { class: 'aud-escolha' }, el('span', { text: rot }), sl);
    };
    const pode = au.a && au.b && au.a < au.b;
    const botao = el('button', { type: 'button', class: 'botao prim', text: 'Comparar', disabled: !pode, on: { click: () => {
      botao.disabled = true; botao.textContent = 'Baixando as cópias…'; au.erro = '';
      Promise.all([baixarCopia(au.a), baixarCopia(au.b)]).then(([pa, pb]) => {
        au.res = { a: au.a, b: au.b, c: IND.compararAtualizacoes(pa.D, pb.D), rr: IND.registradoReconstruido(pa.D, pb.D), temCanc: Array.isArray(pb.D.canceladas),
          geradoA: pa.meta && pa.meta.gerado_em, geradoB: pb.meta && pb.meta.gerado_em };
        au.cat = '';
      }).catch((e) => { au.erro = 'Não deu para comparar: ' + ((e && e.message) || e); }).then(() => { if (V.aba === 'auditoria') desenhar(); });
    } } });
    const filhos = [cab('Comparar duas atualizações', nota),
      el('div', { class: 'aud-ctl' }, escolha('A anterior', 'a'), escolha('A mais nova', 'b'), botao, pode ? null : el('span', { class: 'nota', text: 'A anterior tem de ser mais velha que a mais nova.' })),
      au.erro ? el('p', { class: 'concil-res ruim', text: '⚠ ' + au.erro }) : null];
    const r = au.res;
    if (r && r.a === au.a && r.b === au.b) {
      const { c, rr } = r;
      const ver = (k) => () => { au.cat = au.cat === k ? '' : k; desenhar(); };
      const CAT = { novas: ['Novas (não estavam na anterior)', c.novas], reabertas: ['Reabertas', c.reabertas], encerradas: ['Encerradas', c.encerradas],
        canceladas: ['Canceladas', c.canceladas], sumiram: ['Sumiram do export', c.sumiram], liberadas: ['Liberadas', c.liberadas], voltaram: ['Voltaram a aguardar liberação', c.voltaramAguardar],
        datas: ['Mudaram de data', c.datasMudaram], novasEnc: ['Entraram já encerradas', c.novasEncerradas], sumEnc: ['Encerradas que sumiram', c.sumiramEncerradas],
        novasAntigas: ['Novas com abertura de antes', c.novasAntigas],
        rEncDia: [`Encerradas em ${br(rr.dia)}, depois do export`, rr.encerradasNoDia], rEncAntes: ['Encerradas com data de antes', rr.encerradasAntes], rSum: ['Sumiram do export', rr.sumiram],
        rSaiuOutras: ['Saíram por outro motivo (data mudou)', rr.saiuOutras], rAbDia: [`Abertas em ${br(rr.dia)}, depois do export`, rr.abertasNoDia], rInc: ['Incluídas depois com abertura de antes', rr.incluidasAntes],
        rReab: ['Reabertas', rr.reabertas], rEntrouOutras: ['Entraram por outro motivo (data mudou)', rr.entrouOutras] };
      const n = (k) => CAT[k][1].length;
      const linCat = (sinalTxt, k, cls) => linConta(`${sinalTxt} ${CAT[k][0]}`, sinalTxt === '+' ? mais(n(k)) : menos(n(k)), cls, n(k) ? ver(k) : null);
      const fecha = c.diferenca === 0, fechaR = rr.registrado - rr.saiu + rr.entrou === rr.reconstruido;
      filhos.push(el('div', { class: 'aud-par' },
        el('div', {}, el('h3', { class: 'kpis-tit', text: `A carteira de ${br(r.a)} para ${br(r.b)}` }),
          el('table', { class: 'concil' }, el('tbody', {},
            linConta(`Em aberto na atualização de ${br(r.a)}`, nf.format(c.backlogA)),
            linCat('+', 'novas', 'mais'), linCat('+', 'reabertas', 'mais'), linCat('−', 'encerradas', 'menos'), linCat('−', 'canceladas', 'menos'), linCat('−', 'sumiram', 'menos'),
            linConta('= Esperado', nf.format(c.esperado), 'soma'),
            linConta(`Em aberto na atualização de ${br(r.b)}`, nf.format(c.backlogB), 'achado'))),
          el('p', { class: 'concil-res ' + (fecha ? 'bom' : 'ruim') }, fecha ? `✓ A conta fecha: variação ${sinal(c.variacao)}.` : `⚠ Divergência de ${sinal(c.diferenca)} OS.`),
          el('ul', { class: 'concil-notas' },
            r.temCanc ? null : el('li', { text: `A atualização de ${br(r.b)} não traz a lista das canceladas: as que saíram por cancelamento estão em "sumiram".` }),
            el('li', {}, 'Sem sair da carteira: ', ...[['liberadas', 'liberadas'], ['voltaram', 'voltaram a aguardar'], ['datas', 'mudaram de data']].flatMap(([k, rot], ix) =>
              [ix ? ' · ' : '', n(k) ? el('button', { type: 'button', class: 'concil-ver', text: `${nf.format(n(k))} ${rot}`, on: { click: ver(k) } }) : `0 ${rot}`])),
            el('li', {}, 'Fora da conta (não estavam em aberto): ', ...[['novasEnc', 'entraram já encerradas'], ['sumEnc', 'encerradas que sumiram'], ['novasAntigas', 'das novas, com abertura de antes']].flatMap(([k, rot], ix) =>
              [ix ? ' · ' : '', n(k) ? el('button', { type: 'button', class: 'concil-ver', text: `${nf.format(n(k))} ${rot}`, on: { click: ver(k) } }) : `0 ${rot}`])))),
        el('div', {}, el('h3', { class: 'kpis-tit', text: `O backlog de ${br(rr.dia)}: registrado × refeito` }),
          el('table', { class: 'concil' }, el('tbody', {},
            linConta(`Registrado na atualização de ${br(rr.dia)}`, nf.format(rr.registrado)),
            linCat('−', 'rEncDia', 'menos'), linCat('−', 'rEncAntes', 'menos'), linCat('−', 'rSum', 'menos'), linCat('−', 'rSaiuOutras', 'menos'),
            linCat('+', 'rAbDia', 'mais'), linCat('+', 'rInc', 'mais'), linCat('+', 'rReab', 'mais'), linCat('+', 'rEntrouOutras', 'mais'),
            linConta(`= Refeito hoje com a atualização de ${br(rr.baseH)}`, nf.format(rr.reconstruido), 'soma'))),
          el('p', { class: 'concil-res ' + (fechaR ? (rr.diferenca ? 'ruim' : 'bom') : 'ruim') }, !fechaR ? '⚠ A conta não fecha: verifique as OS acima.'
            : rr.diferenca ? `⚠ Divergência de ${sinal(rr.diferenca)} OS entre o que o painel mostrou em ${br(rr.dia)} e o que se refaz hoje — explicada OS por OS acima.`
              : '✓ O que o painel mostrou naquele dia é o mesmo que se refaz hoje.'),
          comoContado(['Registrado: as OS em aberto naquele dia segundo a cópia daquele dia. Refeito: as OS em aberto naquele dia segundo as datas da cópia mais nova.'], 'concil-notas'))));
      if (au.cat && CAT[au.cat]) {
        const [rot, l] = CAT[au.cat];
        const doPainel = new Map(OS_TUDO.map((o) => [IND.chaveOS(o.filial, o.os), o]));
        const caixaT = el('div', { class: 'tab' });
        filhos.push(el('div', { class: 'aud-cat' }, el('div', { class: 'cab' }, el('div', {}, el('h3', { text: `${rot} · ${plural(l.length, 'OS', 'OS')}` })),
          el('div', { class: 'acoes' }, el('button', { type: 'button', class: 'botao mini', text: 'Fechar', on: { click: ver(au.cat) } }))), caixaT));
        tabela(caixaT, { id: 'aud-cat', linhas: l, lim: 300, padrao: { k: 'os', dir: 'asc' }, aoClicar: (o) => { const x = doPainel.get(IND.chaveOS(o.filial, o.os)); if (x) abrirDetalhe(x); },
          cols: [{ k: 'os', rot: 'OS', ord: (o) => o.os, ver: (o) => o.os }, { k: 'frota', rot: 'Frota', ord: (o) => o.frota, ver: (o) => o.frota },
            { k: 'ab', rot: 'Abertura', ord: (o) => o.abertura || '', ver: (o) => (o.abertura ? br(o.abertura) : '—') },
            { k: 'fim', rot: 'Fim', ord: (o) => o.fim || '', ver: (o) => (o.fim ? br(o.fim) : '—') },
            { k: 'sit', rot: 'Situação', ord: (o) => o.sit, ver: (o) => ({ A: 'Liberada', P: 'Não liberada', F: 'Encerrada' }[o.sit] || o.sit) },
            ...(au.cat === 'datas' ? [{ k: 'antes', rot: 'Antes', ord: (o) => (o.antes ? o.antes.abertura + o.antes.fim : ''), ver: (o) => (o.antes ? `abertura ${o.antes.abertura ? br(o.antes.abertura) : '—'} · fim ${o.antes.fim ? br(o.antes.fim) : '—'}` : '') }] : [])] });
      }
    }
    caixa.replaceChildren(...filhos.filter(Boolean));
  }

  /** O histórico das atualizações: o índice (uma linha por gravação) e as cópias guardadas. */
  function desenharHistorico(caixa, cab) {
    const au = V.aud;
    const nota = 'Uma linha por publicação: o que o painel registrou naquela versão · a versão no ar está marcada' + (fontes && fontes.voltar ? ', e dá para voltar a uma anterior' : '');
    if (!fontes || au.imp === null || au.imp === 'carregando') return caixa.replaceChildren(cab('Histórico das atualizações', nota), el('p', { class: 'nota', text: fontes ? 'Lendo o histórico…' : 'O histórico não está disponível aqui.' }));
    const dias = Array.isArray(au.dias) ? au.dias : [];
    const l = au.imp;
    const caixaT = el('div', { class: 'tab' });
    caixa.replaceChildren(cab('Histórico das atualizações', nota),
      ...(dias.length ? [el('p', { class: 'nota', text: `Cópias guardadas: ${dias.map(br).join(' · ')}` })] : []),
      l.length ? caixaT : el('p', { class: 'nota', text: 'O registro começa na próxima atualização com o Protheus (cada uma grava a sua linha). As cópias guardadas acima já podem ser comparadas.' }));
    if (!l.length) return;
    const num = (k, rot) => ({ k, rot, num: true, ord: (x) => (x[k] == null ? -1 : x[k]), ver: (x) => (x[k] == null ? '—' : nf.format(x[k])) });
    // (12/11/2026) cada publicação tem o nome da versão; a que está no ar é marcada, e quem atualiza pode voltar a outra
    const noAr = fontes.versao ? fontes.versao() : '';
    const colVersao = { k: 'id', rot: 'Versão', ord: (x) => x.publicado_em || x.gerado_em || '', ver: (x) => (x.id
      ? el('span', { class: 'versao' + (x.id === noAr ? ' no-ar' : ''), title: x.id }, rotuloDaVersao(x.id) + (x.tipo === 'volta' ? ' (volta)' : ''),
        x.id === noAr ? el('b', { class: 'no-ar-tag', text: 'no ar' }) : null)
      : el('span', { class: 'fraco', text: 'antes das versões' })) };
    const colVoltar = fontes.voltar ? [{ k: 'voltar', rot: '', ord: () => 0, ver: (x) => (x.id && x.id !== noAr
      ? el('button', { type: 'button', class: 'botao mini', text: 'Voltar para esta', on: { click: (e) => { e.stopPropagation(); fontes.voltar(x); } } }) : '') }] : [];
    tabela(caixaT, { id: 'aud-hist', linhas: [...l].reverse(), padrao: { k: 'id', dir: 'desc' },
      cols: [colVersao, { k: 'base', rot: 'Export de', ord: (x) => x.base, ver: (x) => br(x.base) },
        { k: 'gerado', rot: 'Publicada em', ord: (x) => x.publicado_em || x.gerado_em || '', ver: (x) => (x.publicado_em || x.gerado_em ? dataHora(x.publicado_em || x.gerado_em) : '—') },
        { k: 'quem', rot: 'Por', ord: (x) => x.quem || '', ver: (x) => x.quem || '—' },
        num('total', 'OS'), num('abertas', 'Em aberto'), num('liberadas', 'Liberadas'), num('aguardando', 'Aguardando'), num('encerradas', 'Encerradas'), num('canceladas', 'Canceladas'),
        { k: 'desde', rot: 'Comparada com', ord: (x) => x.desde || '', ver: (x) => (x.desde ? br(x.desde) : '—') },
        num('novas', 'Novas'), num('fecharam', 'Encerraram'), num('reabertas', 'Reabertas'), num('sumiramAbertas', 'Sumiram'), ...colVoltar] });
  }

  // ── Não liberadas: as OS abertas no Protheus que ainda aguardam liberação (05/11/2026) ──
  // Todas, de qualquer data; os filtros da barra valem, menos a Situação (a aba já é ela). A idade conta da
  // abertura, numa cor só, do claro ao escuro. As liberadas vêm da data de liberação da STJ.
  const FAIXAS_P = [{ k: 'f0', nome: 'Até 30 dias', cor: 'var(--pend1)' }, { k: 'f1', nome: '31 a 90 dias', cor: 'var(--pend2)' },
    { k: 'f2', nome: 'Mais de 90 dias', cor: 'var(--pend3)' }];
  const faixaP = (o) => (o.dias == null || o.dias <= 30 ? 0 : o.dias <= 90 ? 1 : 2);
  function desenharPendentes() {
    const raiz = $('#pendentes');
    const S = semSituacao();
    const pend = S.abertas.filter((o) => o.sit === 'P');
    const n = pend.length, nAb = S.abertas.length;
    const v90 = pend.filter((o) => faixaP(o) === 2).length;
    const dias = pend.map((o) => o.dias).filter((d) => d != null);
    const mediana = dias.length ? Math.round(d3.median(dias)) : null;
    const maisAntiga = pend.reduce((m, o) => (o.abertura && (!m || o.abertura < m) ? o.abertura : m), '');
    const frotasP = new Set(pend.map((o) => o.frota));
    const sem0 = periodoDe('semana', D.base), semAnt = periodoDe('semana', andar('semana', D.base, -1));
    const libEm = (de, ate) => S.todas.filter((o) => o.liberada && o.liberada >= de && o.liberada <= ate).length;
    const verLib = (de, ate) => aplicar(() => { F.r.lib = { de, ate }; F.sit.clear(); }, 'carteira');
    const k = (rot, val, pe, cor, cls, fazer) => el(fazer ? 'button' : 'div', { class: 'kpi', type: fazer ? 'button' : null, on: fazer ? { click: fazer } : {} },
      el('span', { class: 'rot' }, cor ? el('i', { class: 'ponto', style: 'background:' + cor }) : null, rot), el('span', { class: 'val ' + (cls || ''), text: val }), el('span', { class: 'pe', text: pe }));
    const topo = el('article', { class: 'cartao c12' },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'OS não liberadas' }),
        el('p', { class: 'nota', text: 'Não liberadas no Protheus (situação Pendente), de qualquer data' })), el('div', { class: 'acoes' })),
      el('div', { class: 'kpis mini pend-kpis' },
        k('Não liberadas', nf.format(n), `em ${plural(frotasP.size, 'frota', 'frotas')} · ${nAb ? pc.format(n / nAb) : '—'} das abertas`, COR.P),
        k('Há mais de 90 dias', nf.format(v90), n ? `${pc.format(v90 / n)} das não liberadas` : '—', 'var(--pend3)', v90 ? 'ruim' : '',
          v90 ? () => aplicar(() => { F.r.dias = { de: '91', ate: '' }; }) : null),
        k('Esperando há', mediana == null ? '—' : plural(mediana, 'dia', 'dias'), mediana == null ? '' : `metade espera mais que isso · a mais antiga é de ${br(maisAntiga)}`),
        k('Liberadas nesta semana', nf.format(libEm(sem0.de, sem0.ate)), `${dm(sem0.de)} a ${dm(sem0.ate)} · na anterior: ${nf.format(libEm(semAnt.de, semAnt.ate))}`, COR.A, '',
          () => verLib(sem0.de, sem0.ate))));
    // por frota, pela idade
    const pf = new Map();
    for (const o of pend) {
      if (!pf.has(o.frota)) pf.set(o.frota, { chave: o.frota, frota: o.frota, nome: o.frota + (eqDe.get(o.frota) ? ' · ' + eqDe.get(o.frota) : ''), f0: 0, f1: 0, f2: 0 });
      pf.get(o.frota)['f' + faixaP(o)]++;
    }
    const totP = (l) => l.f0 + l.f1 + l.f2;
    const linF = [...pf.values()].sort((a, b) => totP(b) - totP(a) || b.f2 - a.f2 || PT_NUM(a.frota, b.frota));
    const gF = el('div', { class: 'graf rolar-x' }), notaF = el('p', { class: 'nota' });
    const cF = el('article', { class: 'cartao c12', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Não liberadas por frota' }), notaF), el('div', { class: 'acoes' })),
      el('div', { class: 'legenda' }, ...FAIXAS_P.map((p) => el('span', {}, el('i', { style: 'background:' + p.cor }), p.nome)), el('span', { text: 'há quanto tempo estão abertas' })), gF);
    // as liberadas por semana (ou por mês), pela data de liberação
    const { b, unid } = baldes(S.p);
    const lb = b.map((x) => ({ ...x, n: 0 }));
    for (const o of S.todas) if (o.liberada && o.liberada >= S.p.desde && o.liberada <= S.p.ate) { const x = achaBalde(lb, o.liberada); if (x) x.n++; }
    const totLib = d3.sum(lb, (x) => x.n);
    const gL = el('div', { class: 'graf rolar-x' });
    const cL = el('article', { class: 'cartao c8', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: `OS liberadas por ${unid}` }),
        el('p', { class: 'nota', text: `Pela data de liberação no Protheus · ${S.p.rot.toLowerCase()}: ${plural(totLib, 'liberada', 'liberadas')}` })), el('div', { class: 'acoes' })), gL);
    // do que se trata: categoria, tipo e quem fecha, com um trilho proporcional
    const fato = (rot, v, cor, fazer) => el('button', { type: 'button', class: 'fato', on: { click: fazer } }, el('span', { text: rot }),
      el('b', {}, nf.format(v), el('small', { text: n ? pc.format(v / n) : '—' })), el('i', { style: `--p:${n ? ((100 * v) / n).toFixed(1) : 0}%;--c:${cor}` }));
    const conta = (f) => pend.filter(f).length;
    const bloco = (tit, itens) => { const l = itens.filter((x) => x[1]); return l.length ? el('div', {}, el('h3', { text: tit }), ...l.map((x) => fato(...x))) : null; };
    const cFatos = el('article', { class: 'cartao c4' },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Do que se trata' }))),
      n ? el('div', { class: 'fatos' },
        bloco('Categoria no Protheus', ['P', 'N', 'O', 'S'].map((c) => [CLASSE[c], conta((o) => o.classe === c), COR_CLASSE[c], () => aplicar(() => escolhe('prog', c))])),
        bloco('Quem fecha (mão de obra na STL)', ['I', 'T', 'S'].map((g) => [GRUPO[g], conta((o) => o.grupo === g), 'var(--pend2)', () => aplicar(() => escolhe('exec', 'g:' + g))]))) :
        el('div', { class: 'vazio' }, el('span', { class: 'vazio-arte arte-ok', 'aria-hidden': 'true' }), 'Nenhuma OS não liberada com estes filtros.'));
    const lista = el('article', { class: 'cartao c12' });
    // (03/12/2026) visão da Carteira: à vista os números e a lista; os gráficos no Mais análises
    raiz.replaceChildren(el('div', { class: 'grade' }, topo, lista, maisAnalises('pendentes', cF, cL, cFatos)));
    prepararImagem(cF);
    prepararImagem(cL);
    const rola = barrasBacklog(gF, { linhas: linF.map((l) => ({ ...l, rot: l.frota })), partes: FAIXAS_P, titulo: 'Não liberadas por frota',
      limite: 15, chave: 'pend', quem: ['frota', 'frotas'], sub: (l) => eqDe.get(l.frota) || '',
      dica: (l) => [['Não liberadas', nf.format(totP(l))], ...FAIXAS_P.map((p) => [p.nome, nf.format(l[p.k]), p.cor])],
      aoClicar: (l) => aplicar(() => escolhe('frota', l.chave)) });
    notaF.textContent = n ? `${plural(n, 'OS', 'OS')} em ${plural(linF.length, 'frota', 'frotas')}` + (rola ? ' · role para o lado' : '') : '';
    colunasEmPe(gL, { linhas: lb, partes: [{ k: 'n', nome: 'Liberadas', cor: COR.A }], titulo: `OS liberadas por ${unid}`, H: 250, passoMin: 40, passoMax: 80, bwMax: 28,
      nomes: (l) => ({ fortes: [l.rot], fracos: [unid === 'semana' ? dm(l.de) : ''] }),
      dica: (l) => [['Liberadas', nf.format(l.n), COR.A]], marcado: (l) => l.de <= D.base && D.base <= l.ate, aoClicar: (l) => verLib(l.de, l.ate) });
    carteira(lista, pend, pend, { chave: 'pend', titulo: 'As OS não liberadas', semSegm: true,
      nota: `${plural(n, 'OS não liberada', 'OS não liberadas')}, com os filtros · da mais antiga para a mais nova · escolha as colunas em "Colunas"` });
  }

  // ── Carteira ──
  function desenharCarteira(R) {
    const lista = R.base.filter((o) => casa('sit', o));
    const prevBusca = F.q.trim() ? recorte({ lista: OS_PREV }).base.length : 0;
    // (21/12/2026) as abertas da lista são as de hoje, qualquer que seja o período; o período vale para as encerradas
    const nAb = lista.filter((o) => o.sit !== 'F').length, nEnc = lista.length - nAb;
    carteira($('#c-carteira'), lista, R.base, { chave: 'carteira', titulo: 'Carteira de OS',
      nota: `Corretivas em aberto hoje e as encerradas no período · ${plural(nAb, 'aberta', 'abertas')} e ${plural(nEnc, 'encerrada', 'encerradas')} na lista` +
        (prevBusca ? ` · ${plural(prevBusca, 'preventiva com esta busca está', 'preventivas com esta busca estão')} na aba OS preventivas` : ' · as preventivas ficam na aba delas') });
    $('#c-carteira .cab .acoes').prepend(botaoFolha());
  }

  // ── a tabela dos números ──
  // Uma linha por frota (ou por pessoa): o nome, o total e as colunas com os números. Clicar no título de
  // uma coluna ordena por ela; clicar na linha abre a frota (ou a pessoa).
  function tabelaNums(alvo, { id, linhas, nome, partes, totalRot, cols, padrao, aoClicar, vazioTxt = 'Nada com estes filtros.' }) {
    if (!linhas.length) return vazio(alvo, vazioTxt);
    const o = V.ord[id] || (V.ord[id] = { ...padrao });
    const total = (l) => partes.reduce((s, p) => s + (l[p.k] || 0), 0);
    const vDe = Object.fromEntries(cols.filter((c) => c.val).map((c) => [c.k, c.val]));
    const dirDe = Object.fromEntries(cols.filter((c) => c.dir).map((c) => [c.k, c.dir]));
    const valor = (l, k) => (k === '_tot' ? total(l) : k === '_nome' ? l.chave : vDe[k] ? vDe[k](l) : l[k] || 0);
    const ord = [...linhas].sort((a, b) => {
      const x = valor(a, o.k), y = valor(b, o.k);
      const d = typeof x === 'number' ? x - y : PT_NUM(String(x), String(y));
      return (o.dir === 'asc' ? d : -d) || total(b) - total(a) || PT_NUM(String(a.chave), String(b.chave));
    });
    guardarDados(alvo, { titulo: '', cab: [nome.rot, totalRot, ...cols.map((c) => c.rot)],
      linhas: ord.map((l) => [nome.ver(l).filter(Boolean).join(' · '), total(l), ...cols.map((c) => { const v = c.val ? c.val(l) : l[c.k] || 0; return c.fmt ? c.fmt(v) : v; })]) });
    // (08/12/2026) cada coluna com a largura mínima da palavra mais comprida do título dela: o título quebra só entre as
    // palavras, sem hífen (antes saíam "Úl-timo apontamento" e "Horas aponta-das", com a palavra cabendo inteira)
    // (medida na fonte da tela, como o título é escrito: 12 px, peso 650; o mínimo de antes, 4,2rem, fica para os números)
    const medT = document.createElement('canvas').getContext('2d');
    medT.font = `650 12px ${getComputedStyle(alvo).fontFamily}`;
    const minCol = (rot) => Math.max(67, Math.ceil(Math.max(...String(rot).split(/\s+/).map((w) => medT.measureText(w).width)) + 6));
    const molde = `minmax(9rem, 1fr) ${[totalRot, ...cols.map((c) => c.rot)].map((r) => `minmax(${minCol(r)}px, 6.4rem)`).join(' ')}`;
    // (30/12/2026) a tabela de números é de blocos, não <table>: o aria-sort só vale num cabeçalho de tabela, e no botão
    // era erro de acessibilidade. A seta vem do data-ord; o leitor de tela ouve a ordem no nome do botão.
    const cabeca = (k, rot, esq) => el('button', { type: 'button', class: esq ? 'esq' : null, 'data-ord': o.k === k ? o.dir : null,
      'aria-label': o.k === k ? `${rot}, em ordem ${o.dir === 'asc' ? 'crescente' : 'decrescente'}` : null, text: rot,
      title: 'Ordenar por ' + rot.toLowerCase(), on: { click: () => {
        // o primeiro clique: decrescente (o nome, crescente; a coluna com dir, a dela); o segundo inverte
        const ini = k === '_nome' ? 'asc' : dirDe[k] || 'desc';
        V.ord[id] = { k, dir: o.k === k && o.dir === ini ? (ini === 'asc' ? 'desc' : 'asc') : ini }; desenhar(); } } });
    const numsDe = (l) => cols.map((c) => {
      const v = c.val ? c.val(l) : l[c.k] || 0, extra = c.classe ? c.classe(l) : '';
      return el('span', { class: 'bt-n' + (!v ? ' zero' : c.ruim ? ' ruim' : '') + (extra ? ' ' + extra : ''), 'data-rot': c.rot, text: c.fmt ? c.fmt(v) : nf.format(v) });
    });
    // (30/12/2026, a etapa 8: o resto do celular) no celular, uma linha por nome: o nome e o total, com o título das duas
    // colunas em cima (ordena, como no computador). Um toque abre o resto dos números e o botão que filtra o painel — o
    // clique da linha no computador. Abrir não redesenha; o que está aberto fica até sair do painel. Na captura
    // (relatório, Enviar), a tabela do computador.
    if (CEL.matches && !abrirTudo) {
      const abertos = BT_ABERTO[id] || (BT_ABERTO[id] = new Set());
      alvo.replaceChildren(el('div', { class: 'bt bt-cel' },
        el('div', { class: 'bt-cab bt-cab-cel' }, cabeca('_nome', nome.rot, true), cabeca('_tot', totalRot)), ...ord.map((l) => {
          const tot = total(l), [principal, sub] = nome.ver(l), chave = String(l.chave);
          const lin = el('div', { class: 'bt-lin-cel' + (abertos.has(chave) ? ' aberta' : '') });
          const abre = el('button', { type: 'button', class: 'bt-abre', 'aria-expanded': String(abertos.has(chave)),
            'aria-label': `${principal}: ${nf.format(tot)} ${totalRot.toLowerCase()}. Ver os números`,
            on: { click: () => {
              const agora = !abertos.has(chave);
              if (agora) abertos.add(chave); else abertos.delete(chave);
              lin.classList.toggle('aberta', agora);
              abre.setAttribute('aria-expanded', String(agora));
            } } },
          el('span', { class: 'bt-nome' }, el('b', { text: principal }), sub ? el('small', { text: sub }) : null),
          el('span', { class: 'bt-n bt-total' + (!tot ? ' zero' : ''), text: nf.format(tot) }));
          lin.append(abre, el('div', { class: 'bt-det' }, el('div', { class: 'bt-nums' }, ...numsDe(l)),
            el('button', { type: 'button', class: 'concil-ver bt-filtra', text: `Ver só ${principal} →`, on: { click: () => aoClicar(l) } })));
          return lin;
        })));
      return;
    }
    const cab = el('div', { class: 'bt-cab', style: '--bt-cols:' + molde }, cabeca('_nome', nome.rot, true), cabeca('_tot', totalRot), ...cols.map((c) => cabeca(c.k, c.rot)));
    alvo.replaceChildren(el('div', { class: 'bt' }, cab, ...ord.map((l) => {
      const tot = total(l);
      const [principal, sub] = nome.ver(l);
      return el('button', { type: 'button', class: 'bt-lin', style: '--bt-cols:' + molde, on: { click: () => aoClicar(l) } },
        el('span', { class: 'bt-nome' }, el('b', { text: principal }), sub ? el('small', { text: sub }) : null),
        el('span', { class: 'bt-nums' }, el('span', { class: 'bt-n bt-total' + (!tot ? ' zero' : ''), 'data-rot': totalRot, text: nf.format(tot) }), ...numsDe(l)));
    })));
  }

  // ── Frotas: a carteira de cada frota, da maior para a menor ──
  function desenharFrotas(R) {
    const raiz = $('#frotas');
    const f1 = unicaFrota();
    if (f1) return desenharFicha(raiz, f1, R);
    const naBase = new Set(R.base.map((o) => o.frota));
    const nomes = F.frota.size && !F.neg.has('frota') ? [...F.frota]
      : FROTAS.filter((f) => (D.frotas_lista.includes(f) || naBase.has(f)) && !(F.neg.has('frota') && F.frota.has(f)));
    const m = new Map(nomes.map((f) => [f, { chave: f, frota: f, equip: eqDe.get(f) || '', sub: eqDe.get(f) || '', nome: f + (eqDe.get(f) ? ' · ' + eqDe.get(f) : ''),
      A: 0, P: 0, F: 0, Fant: 0, prog: 0, nprog: 0, v90: 0, sem: 0, venc: 0 }]));
    for (const o of R.base) {
      const x = m.get(o.frota);
      if (!x) continue;
      x[o.sit]++;
      if (o.sit === 'F' && o.abertura < R.p.desde) x.Fant++;
      if (o.sit !== 'F') { if (o.classe === 'P') x.prog++; if (o.classe === 'N') x.nprog++; if (o.faixa === 3) x.v90++; if (o.grupo === 'S') x.sem++; if (o.prevEstado === 'vencida') x.venc++; }
    }
    const linhas = [...m.values()];
    const soma = linhas.reduce((s, x) => s + x.A + x.P, 0);
    const nota = el('p', { class: 'nota' }), graf = el('div', { class: 'graf rolar-x' }), caixa = el('div', { class: 'bt-rolagem' }), ctl = el('div', { class: 'ctl' });
    const cartao = el('article', { class: 'cartao', id: 'fr-backlog', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Backlog por frota' }), nota), el('div', { class: 'acoes' }, ctl)),
      el('div', { class: 'legenda' }, ...itensBK()),
      graf);
    // (01/12/2026) a idade da carteira por frota, como o gráfico da aba "Idade Carteira" da planilha dos colegas: as
    // frotas com mais OS de mais de 60 dias primeiro, cada barra com as faixas de idade das abertas (IND.idadePorFrota)
    const notaI = el('p', { class: 'nota' }), grafI = el('div', { class: 'graf rolar-x' });
    const cartaoI = el('article', { class: 'cartao', id: 'fr-idade', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Idade da carteira por frota' }), notaI), el('div', { class: 'acoes' })),
      el('div', { class: 'legenda' }, ...FAIXAS_IDADE.map((q) => el('span', {}, el('i', { style: 'background:' + q.cor }), q.nome)), el('span', { text: 'há quanto tempo estão abertas' })),
      grafI);
    // (30/12/2026, a etapa 10: a carteira por equipamento) a aba começa pela carteira de cada frota, com o que serve para
    // decidir — as abertas, as não liberadas, as sem data, as sem executante, a idade e a mais antiga — e, para quem lê a
    // fita (o PCM e a operação), a parada da preventiva do mês, para juntar nela as OS abertas da frota (`paradas`, do
    // site). O toque abre a ficha da frota, com as OS dela. Os dois gráficos e os números de antes ficam no "Mais
    // análises", a um toque (o relatório os captura abertos).
    const parada = paradas ? paradas() : null;
    const notaC = el('p', { class: 'nota' }), caixaC = el('div', { class: 'bt-rolagem' });
    const cartaoC = el('article', { class: 'cartao', id: 'fr-carteira', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Carteira por frota' }), notaC), el('div', { class: 'acoes' }, botaoFolha())),
      caixaC,
      comoContado(['Abertas: as liberadas e as não liberadas de hoje (a encerrada fica fora). Só as frotas com OS aberta.',
        'Sem data: nenhuma data programada — nem a P. In. Man. da STJ nem uma previsão da STL que programe a OS (a mesma conta do A programar, na Programação).',
        'Sem executante: ninguém da equipe nem terceiro na OS.',
        'A idade: os dias da abertura até o export (as faixas da planilha da carteira: até 30, 31 a 60 e mais de 60); a aberta com a abertura depois do export não entra nas faixas.',
        parada ? 'Parada da preventiva: o dia de parada marcado para a preventiva da frota no plano do mês (tela Preventivas), para juntar nela as OS abertas; "sem dia": a preventiva do mês ainda sem a parada marcada; "feita": já feita.' : '',
        'Um toque na frota abre as OS dela.']));
    cartao.classList.add('c12');
    cartaoI.classList.add('c12');
    raiz.replaceChildren(cartaoC, maisAnalises('frotas', cartao, cartaoI, el('article', { class: 'cartao c12', id: 'fr-numeros' },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Os números de cada frota' }),
        el('p', { class: 'nota', text: `Todas as frotas da lista · encerradas: ${R.p.rot.toLowerCase()}, pela data de fim (também as abertas antes do período)` })),
        el('div', { class: 'acoes' })),
      caixa)));
    prepararImagem(cartaoC);
    prepararImagem(cartao);
    prepararImagem(cartaoI);
    controlesFrota(ctl);
    const comAlgo = ordenaFrotas(linhas.filter((x) => x.A + x.P + x.F));
    const rola = barrasBacklog(graf, { linhas: comAlgo.map((l) => ({ ...l, rot: l.frota, baix: l.F, pend: l.A + l.P })), titulo: 'Backlog por frota', limite: 20, chave: 'frotas', sub: (l) => l.equip,
      dica: (l) => [['Abertas', nf.format(l.A + l.P), COR.A], ['· liberadas para execução', nf.format(l.A)], ['· não liberadas', nf.format(l.P)],
        ['Encerradas no período', nf.format(l.F), COR.F], ['· novas do período', nf.format(l.F - l.Fant)], ['· abertas antes do período', nf.format(l.Fant)],
        ['Há mais de 90 dias', nf.format(l.v90)], ['Programadas', nf.format(l.prog)], ['Não programadas', nf.format(l.nprog)],
        ['Sem executante', nf.format(l.sem)], ['Prevista e vencida', nf.format(l.venc)]],
      aoClicar: (l) => aplicar(() => so('frota', l.frota)) });
    nota.textContent = `${plural(soma, 'aberta', 'abertas')} (hoje) e ${plural(linhas.reduce((x, l) => x + l.F, 0), 'encerrada', 'encerradas')} (${R.p.rot.toLowerCase()}) em ${plural(comAlgo.length, 'frota', 'frotas')}` +
      ` · por ${ORD_FROTA[V.frotaOrd][0].toLowerCase()}` + (rola ? ' · role para o lado' : '');
    const idade = IND.idadePorFrota(R.base.filter((o) => m.has(o.frota)))
      .map((x) => ({ ...x, rot: x.frota, equip: eqDe.get(x.frota) || '', nome: x.frota + (eqDe.get(x.frota) ? ' · ' + eqDe.get(x.frota) : '') }));
    barrasBacklog(grafI, { linhas: idade, partes: FAIXAS_IDADE, titulo: 'Idade da carteira por frota', limite: 10, chave: 'frotas-idade', sub: (l) => l.equip,
      dica: (l) => [...FAIXAS_IDADE.map((q) => [q.nome, nf.format(l[q.k]), q.cor]), ['Em aberto', nf.format(l.n)], ['Idade média', fmtDias(l.media)], ['A mais antiga', fmtDias(l.max)]],
      aoClicar: (l) => aplicar(() => so('frota', l.frota)) });
    notaI.textContent = `${plural(idade.reduce((s, x) => s + x.n, 0), 'aberta', 'abertas')} em ${plural(idade.length, 'frota', 'frotas')} · ` +
      `${nf.format(idade.reduce((s, x) => s + x.mais60, 0))} com mais de 60 dias · primeiro as frotas com mais OS de mais de 60 dias`;
    tabelaNums(caixa, { id: 'frotas', linhas, totalRot: 'Carteira', padrao: { k: '_tot', dir: 'desc' },
      nome: { rot: 'Frota', ver: (l) => [l.frota, l.equip] },
      partes: [{ k: 'A' }, { k: 'P' }],
      cols: [{ k: 'A', rot: 'Liberadas' }, { k: 'P', rot: 'Não liberadas' }, { k: 'v90', rot: '+90 dias', ruim: true }, { k: 'prog', rot: 'Programadas' },
        { k: 'nprog', rot: 'Não programadas' }, { k: 'sem', rot: 'Sem executante' }, { k: 'venc', rot: 'Prevista vencida', ruim: true },
        { k: 'F', rot: 'Encerradas no período' }, { k: 'Fnov', rot: '· novas do período', val: (l) => l.F - l.Fant }, { k: 'Fant', rot: '· abertas antes' }],
      aoClicar: (l) => aplicar(() => so('frota', l.frota)) });
    const carteira = IND.carteiraPorFrota(R.base.filter((o) => m.has(o.frota)))
      .map((x) => ({ ...x, chave: x.frota, equip: eqDe.get(x.frota) || '', par: parada ? codParada(parada(x.frota)) : '' }));
    const nAb = carteira.reduce((s, x) => s + x.A + x.P, 0);
    notaC.textContent = nAb ? `${plural(nAb, 'aberta', 'abertas')} hoje em ${plural(carteira.length, 'frota', 'frotas')}` : '';
    tabelaNums(caixaC, { id: 'fr-carteira', linhas: carteira, totalRot: 'Abertas', padrao: { k: '_tot', dir: 'desc' }, vazioTxt: 'Nenhuma OS aberta com estes filtros.',
      nome: { rot: 'Frota', ver: (l) => [l.frota, l.equip] },
      partes: [{ k: 'A' }, { k: 'P' }],
      cols: [{ k: 'P', rot: 'Não liberadas' }, { k: 'semData', rot: 'Sem data' }, { k: 'semExec', rot: 'Sem executante' },
        { k: 'f0', rot: FAIXAS[0] }, { k: 'f1', rot: FAIXAS[1] }, { k: 'mais60', rot: 'Mais de 60 dias', val: (l) => l.f2 + l.f3, ruim: true },
        { k: 'max', rot: 'A mais antiga', fmt: (v) => (v ? fmtDias(v) : '—') },
        ...(parada ? [{ k: 'par', rot: 'Parada da preventiva', dir: 'asc', val: (l) => l.par, fmt: textoParada, classe: (l) => (l.par === 'z' ? 'zero' : '') }] : [])],
      aoClicar: (l) => aplicar(() => so('frota', l.frota)) });
  }
  /** A parada da preventiva do mês, como a tabela ordena (do primeiro clique, crescente): "a" + o dia marcado (a mais
   *  próxima primeiro), "b" sem dia, "c" feita e "z" sem preventiva no mês (a etapa 10). Letras, não algarismos: a
   *  ordem da tabela compara os números dentro do texto, e o "2" vinha antes de "12026-…". */
  const codParada = (x) => (!x ? 'z' : x.feita ? 'c' : x.dia ? 'a' + x.dia : 'b');
  const textoParada = (v) => (v[0] === 'a' ? dm(v.slice(1)) : v === 'b' ? 'sem dia' : v === 'c' ? 'feita' : '—');

  /** A preventiva do mês na ficha da frota (a etapa 10), para quem lê a fita. */
  function paradaDaFicha(f) {
    const x = paradas ? paradas()(f) : null;
    return !x ? '' : x.feita ? 'preventiva do mês feita' : x.dia ? 'preventiva do mês: parada em ' + dm(x.dia) : 'preventiva do mês sem dia de parada';
  }
  function desenharFicha(raiz, f, R) {
    const daF = R.base.filter((o) => o.frota === f), ab = daF.filter((o) => o.sit !== 'F'), fe = daF.filter((o) => o.sit === 'F');
    const lib = ab.filter((o) => o.sit === 'A').length;
    const k = (rot, val, pe, cor, cls = '') => el('div', { class: 'kpi' }, el('span', { class: 'rot' }, cor ? el('i', { class: 'ponto', style: 'background:' + cor }) : null, rot),
      el('span', { class: 'val ' + cls, text: val }), el('span', { class: 'pe', text: pe }));
    const venc = ab.filter((o) => o.prevEstado === 'vencida').length;
    const cab = el('article', { class: 'cartao c12' },
      el('div', { class: 'ficha-cab' }, el('div', {}, el('h2', { text: 'Frota ' + f }), el('p', { text: [eqDe.get(f), 'encerradas: ' + R.p.rot.toLowerCase(), paradaDaFicha(f)].filter(Boolean).join(' · ') })),
        el('div', { class: 'acoes' }, botaoFolha(f), el('button', { type: 'button', class: 'botao', text: '← Todas as frotas', on: { click: () => aplicar(() => F.frota.clear()) } }))),
      el('div', { class: 'kpis mini' },
        k('Abertas', nf.format(ab.length), `${plural(lib, 'liberada', 'liberadas')} · ${plural(ab.length - lib, 'não liberada', 'não liberadas')}`, COR.A),
        k('Encerradas no período', nf.format(fe.length), `${nf.format(fe.filter((o) => o.abertura >= R.p.desde).length)} novas do período · ${nf.format(fe.filter((o) => o.abertura < R.p.desde).length)} abertas antes`, COR.F),
        k('Abertas programadas', nf.format(ab.filter((o) => o.classe === 'P').length), `${nf.format(ab.filter((o) => o.classe === 'N').length)} não programadas`, COR.prog),
        k('Há mais de 90 dias', nf.format(ab.filter((o) => o.faixa === 3).length), 'das abertas', COR.alerta, ab.some((o) => o.faixa === 3) ? 'ruim' : ''),
        k('Prevista e vencida', nf.format(venc), 'data da STL já passou', COR.alerta, venc ? 'ruim' : '')));
    const fluxo = el('article', { class: 'cartao c12', 'data-imagem': true },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Novas e encerradas · ' + f }), el('p', { class: 'nota', id: 'nota-ficha-fluxo' })), el('div', { class: 'acoes' })),
      el('div', { class: 'legenda', id: 'leg-ficha-fluxo' }), el('div', { class: 'graf rolar-x', id: 'g-ficha-fluxo' }));
    const cart = el('article', { class: 'cartao c12' });
    raiz.replaceChildren(el('div', { class: 'grade' }, cab, fluxo, cart));
    prepararImagem(fluxo);
    const { b, unid } = baldes(R.p);
    const fl = b.map((x) => ({ ...x, entrou: 0, saiu: 0 }));
    for (const o of R.todas) if (o.frota === f && o.abertura >= R.p.desde && o.abertura <= R.p.ate) { const x = achaBalde(fl, o.abertura); if (x) x.entrou++; }
    for (const o of fe) { const x = achaBalde(fl, IND.saidaDe(o)); if (x) x.saiu++; }
    $('#nota-ficha-fluxo').textContent = `OS da frota novas e encerradas em cada ${unid}`;
    legenda('#leg-ficha-fluxo', [['Novas', COR.criadas], ['Encerradas', COR.F]]);
    colunas($('#g-ficha-fluxo'), { grupos: fl, series: [{ k: 'entrou', nome: 'Novas', cor: COR.criadas }, { k: 'saiu', nome: 'Encerradas', cor: COR.F }], H: 200, titulo: 'Novas e encerradas da frota', minLarg: 26 });
    carteira(cart, daF.filter((o) => casa('sit', o)), semSituacao().base.filter((o) => o.frota === f), { chave: 'ficha', titulo: 'OS da frota ' + f, nota: 'Abertas e encerradas no período, com os filtros', semFrota: true });
  }

  // ── Executantes: o total de OS de cada um e quantas ele ainda tem para fechar ──
  // v8 (05/11/2026): no gráfico, por padrão, só quem apontou mão de obra na STL nos últimos 60 dias (em
  // qualquer OS); os outros ficam numa linha embaixo, com o último dia e as OS para fechar que ainda têm.
  const QUEM_EXEC = [['aponta', 'Quem aponta'], ['todos', 'Todos'], ['princ', 'Principais do PCM']];
  function desenharExecutantes(R) {
    const ab = R.abertas;
    const kp = (rot, n, pe, fazer, cls = '') => el('button', { type: 'button', class: 'kpi', on: { click: fazer } },
      el('span', { class: 'rot', text: rot }), el('span', { class: 'val ' + cls, text: nf.format(n) }), el('span', { class: 'pe', text: pe }));
    const venc = ab.filter((o) => o.grupo === 'I' && o.prevEstado === 'vencida').length;
    const soFora = ab.filter((o) => o.soFora).length;
    $('#kpis-exec').replaceChildren(
      kp('Abertas com alguém da equipe', ab.filter((o) => o.grupo === 'I').length, 'já programadas para uma pessoa na STL', () => aplicar(() => so('exec', 'g:I'), 'carteira')),
      kp('Com a data prevista vencida', venc, 'a data da mão de obra na STL já passou', () => aplicar(() => { so('exec', 'g:I'); so('prev', 'vencida'); }, 'carteira'), venc ? 'ruim' : ''),
      kp('Terceirizadas', ab.filter((o) => o.grupo === 'T').length, 'OS abertas de terceiro', () => aplicar(() => so('exec', 'g:T'), 'carteira')),
      kp('Sem executante', ab.filter((o) => o.grupo === 'S').length, 'OS abertas sem ninguém na STL', () => aplicar(() => so('exec', 'g:S'), 'carteira')),
      ...(ULT ? [kp('Só com quem não aponta', soFora, `ninguém da OS apontou nos últimos ${DIAS_FORA} dias`, () => aplicar(() => so('exec', 'g:X'), 'carteira'), soFora ? 'ruim' : '')] : []));
    const m = new Map();
    for (const o of R.base) for (const q of o.pessoas) {
      if (!m.has(q.nome)) m.set(q.nome, { chave: q.nome, nome: q.nome, abrir: 0, venc: 0, v90: 0, F: 0, horas: 0, hPrev: 0, frotas: new Set() });
      const x = m.get(q.nome);
      if (o.sit === 'F') { x.F++; x.horas += q.h; }
      else { x.abrir++; x.hPrev += q.hp; if (q.prev && q.prev < D.base) x.venc++; if (o.faixa === 3) x.v90++; }
      x.frotas.add(o.frota);
    }
    const todas = [...m.values()].map((x) => ({ ...x, frotas: x.frotas.size, horas: Math.round(x.horas * 10) / 10, hPrev: Math.round(x.hPrev * 10) / 10,
      ult: ultimoDe(x.nome), aponta: aponta(x.nome) }));
    const fora = todas.filter((x) => !x.aponta);
    const modo = !ULT && V.execQuem === 'aponta' ? 'todos' : V.execQuem;
    let linhas = modo === 'aponta' ? todas.filter((x) => x.aponta) : todas;
    if (modo === 'princ') linhas = PRINCIPAIS.map((n) => todas.find((x) => x.nome === n) ||
      { chave: n, nome: n, abrir: 0, venc: 0, v90: 0, F: 0, horas: 0, hPrev: 0, frotas: 0, ult: ultimoDe(n), aponta: aponta(n) });
    $('#exec-quem').replaceChildren(el('div', { class: 'seg', role: 'group', 'aria-label': 'Quem aparece' }, ...QUEM_EXEC.filter(([kk]) => (ULT || kk !== 'aponta') && (PRINCIPAIS.length || kk !== 'princ')).map(([kk, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(modo === kk), text: rot + (kk === 'aponta' ? ` · ${nf.format(todas.length - fora.length)}` : kk === 'todos' ? ` · ${nf.format(todas.length)}` : ''),
        title: kk === 'aponta' ? `Quem apontou mão de obra na STL nos últimos ${DIAS_FORA} dias, em qualquer OS` : kk === 'todos' ? 'Todos com OS nestes filtros, até quem não aponta mais' : 'Os que o PCM acompanha de perto',
        on: { click: () => { V.execQuem = kk; desenhar(); } } }))));
    const somaAb = linhas.reduce((s, x) => s + x.abrir, 0);
    $('#leg-exec').replaceChildren(...itensBK());
    $('#leg-exec').append(el('span', { text: 'o número no fim é o total de OS da pessoa' }));
    const h = (v) => (v ? nh.format(v) + ' h' : '—');
    const porFechar = [...linhas].sort((a, b) => b.abrir - a.abrir || b.abrir + b.F - a.abrir - a.F || PT(a.nome, b.nome));
    const curto = curtos([...new Set([...todas, ...linhas].map((l) => l.nome))]);
    const rola = barrasBacklog($('#g-exec'), { linhas: porFechar.map((l) => ({ ...l, rot: curto.get(l.nome), baix: l.F, pend: l.abrir })), titulo: 'Backlog por executante',
      limite: 15, chave: 'exec-' + modo, quem: ['pessoa', 'pessoas'], sub: (l) => (l.aponta ? '' : 'não aponta'),
      dica: (l) => [['Abertas', nf.format(l.abrir), COR.A], ['Encerradas no período', nf.format(l.F), COR.F], ['Total de OS', nf.format(l.abrir + l.F)],
        ['Prevista e vencida', nf.format(l.venc)], ['Há mais de 90 dias', nf.format(l.v90)], ['Horas previstas (abertas)', h(l.hPrev)], ['Horas apontadas (encerradas)', h(l.horas)], ['Frotas', nf.format(l.frotas)],
        ...(ULT ? [['Último apontamento na STL', l.ult ? br(l.ult) : '—']] : [])],
      aoClicar: (l) => aplicar(() => so('exec', l.nome), 'carteira') });
    $('#nota-exec').textContent = `${plural(linhas.length, 'pessoa', 'pessoas')}${modo === 'aponta' ? ` que apontaram nos últimos ${DIAS_FORA} dias` : ''} · ${plural(somaAb, 'OS aberta', 'OS abertas')} somando as pessoas · encerradas: ${R.p.rot.toLowerCase()}` +
      (rola ? ' · role para o lado' : '');
    // quem ficou de fora: o nome, o último dia e as OS para fechar que ainda estão com a pessoa
    const cx = $('#exec-fora');
    cx.hidden = modo !== 'aponta' || !fora.length;
    if (!cx.hidden) {
      const ord = [...fora].sort((a, b) => b.abrir - a.abrir || (b.ult || '').localeCompare(a.ult || '') || PT(a.nome, b.nome));
      cx.replaceChildren(...[
        el('p', {}, `${plural(fora.length, 'pessoa ficou', 'pessoas ficaram')} fora do gráfico: não apontam mão de obra na STL, em nenhuma OS, desde antes de ${br(CORTE)} (${DIAS_FORA} dias) — podem ter saído ou mudado de área.` +
          (soFora ? ` ${plural(soFora, 'OS aberta está', 'OS abertas estão')} só com elas.` : '')),
        el('div', { class: 'fora-lista' }, ...ord.map((x) => el('button', { type: 'button', title: `${x.nome} · ${foraTxt(x.nome)} · clique para ver as OS`, on: { click: () => aplicar(() => so('exec', x.nome), 'carteira') } },
          el('span', { text: x.nome }), el('small', { text: x.ult ? 'desde ' + dma(x.ult) : 'sem apontamento' }), x.abrir ? el('b', { text: nf.format(x.abrir) + (x.abrir === 1 ? ' aberta' : ' abertas') }) : null))),
          soFora ? el('button', { type: 'button', class: 'botao mini', text: `Ver as ${plural(soFora, 'OS', 'OS')} só com elas`, on: { click: () => aplicar(() => so('exec', 'g:X'), 'carteira') } }) : null].filter(Boolean));
    }
    tabelaNums($('#t-exec'), { id: 'exec', linhas, totalRot: 'Total de OS', padrao: { k: 'abrir', dir: 'desc' },
      nome: { rot: 'Executante', ver: (l) => [l.nome, [l.frotas ? plural(l.frotas, 'frota', 'frotas') : '', l.aponta ? '' : foraTxt(l.nome)].filter(Boolean).join(' · ')] },
      partes: [{ k: 'abrir' }, { k: 'F' }],
      cols: [{ k: 'abrir', rot: 'Abertas' }, { k: 'venc', rot: 'Prevista vencida', ruim: true }, { k: 'v90', rot: '+90 dias', ruim: true },
        { k: 'F', rot: 'Encerradas' }, { k: 'hPrev', rot: 'Horas previstas (abertas)', fmt: h }, { k: 'horas', rot: 'Horas apontadas (encerradas)', fmt: h },
        ...(ULT ? [{ k: 'ult', rot: 'Último apontamento', val: (l) => l.ult || '', fmt: (v) => (v ? dma(v) : '—'), classe: (l) => (l.aponta ? '' : 'ruim') }] : [])],
      vazioTxt: 'Ninguém da equipe com OS nestes filtros.',
      aoClicar: (l) => aplicar(() => so('exec', l.nome), 'carteira') });
  }

  // ── baixar: a lista em CSV e o gráfico em PNG ──
  // baixar: no site é o download do próprio navegador (no artefato era o do Claude)
  const downloadsP = Promise.resolve(baixar || null);
  const ICONE_BAIXAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const tratarErro = (e, aviso) => {
    const code = e && e.code;
    aviso.textContent = code === 'declined' ? '' : code === 'rate_limited' ? 'Já há um download esperando resposta. Tente de novo em instantes.'
      : `Não deu para baixar aqui (${code || (e && (e.message || e.name)) || 'erro'}).`;
    if (['unavailable', 'not_granted', 'capability_disabled', 'capability_removed'].includes(code)) raiz.querySelectorAll('.baixar, .baixar-csv').forEach((b) => { b.hidden = true; });
  };
  async function baixarCSV(lista, titulo, botao, aviso) {
    botao.disabled = true;
    try {
      const hv = (v) => (v ? String(v).replace('.', ',') : '');
      const linhas = [['OS', 'Filial', 'Frota', 'Equipamento', 'Código do serviço', 'Serviço', 'Categoria', 'Programação', 'Tipo', 'Situação', 'Aberta em', 'Liberada em',
        'Programada para', 'Prevista na STL', 'Início da manutenção', 'Encerrada em', 'Dias', 'Lançada depois (dias)', 'Quem fecha', 'Executantes', 'Especialidade prevista', 'Horas previstas', 'Horas apontadas',
        'Contador', 'Centro de custo', 'Observação'],
        ...lista.map((o) => [o.os, o.filial, o.frota, o.equip, o.servCod, o.servico, o.cat, CLASSE[o.classe], o.tipo, SIT[o.sit], br(o.abertura), br(o.liberada),
          br(IND.progEmReal(o)), br(o.prev), br(o.inicioMan), br(o.fim), o.dias ?? '', o.lancDepois || '', GRUPO[o.grupo], o.quemTxt, o.espTxt, hv(o.hPrev), hv(o.horas), o.contador, o.ccusto, o.obs])];
      const blob = new Blob(['﻿' + linhas.map((l) => l.map(celulaCSV).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `${slug(titulo)}-${D.base}.csv`, data: blob });
      aviso.textContent = `Lista salva · ${plural(lista.length, 'OS', 'OS')}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }
  // O gráfico pintado direto no canvas, peça por peça (retângulo, linha, caminho e texto), com as cores já
  // resolvidas pela página. Antes o SVG virava uma imagem por um endereço blob:, que o quadro onde o painel
  // abre no Claude pode bloquear — e aí o botão Imagem não baixava nada.
  function pintarSVG(c, svg) {
    const num = (e, a) => parseFloat(e.getAttribute(a)) || 0;
    const ALINHA = { start: 'left', middle: 'center', end: 'right' };
    const andar = (no, alfa) => {
      for (const e of no.children) {
        const st = getComputedStyle(e);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const op = parseFloat(st.opacity), a = alfa * (Number.isNaN(op) ? 1 : op);
        if (!a) continue;
        const tag = e.tagName.toLowerCase();
        const fill = st.fill && st.fill !== 'none' && st.fill !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(st.fill) ? st.fill : null;
        const stroke = st.stroke && st.stroke !== 'none' && !/^rgba\(.*,\s*0\)$/.test(st.stroke) ? st.stroke : null;
        c.save();
        c.globalAlpha = a;
        const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(e.getAttribute('transform') || '');
        if (m) c.translate(+m[1], +m[2]);
        if (tag === 'g') andar(e, a);
        else if (tag === 'rect' && fill) {
          const x = num(e, 'x'), y = num(e, 'y'), w = num(e, 'width'), h = num(e, 'height'), r = Math.min(num(e, 'rx'), w / 2, h / 2);
          c.fillStyle = fill;
          c.beginPath();
          if (r > 0 && c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
          c.fill();
        } else if (tag === 'line' && stroke) {
          c.strokeStyle = stroke; c.lineWidth = parseFloat(st.strokeWidth) || 1;
          if (st.strokeDasharray && st.strokeDasharray !== 'none') c.setLineDash(st.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter((x) => x >= 0));
          c.beginPath(); c.moveTo(num(e, 'x1'), num(e, 'y1')); c.lineTo(num(e, 'x2'), num(e, 'y2')); c.stroke();
        } else if (tag === 'path' && e.getAttribute('d')) {
          const p = new Path2D(e.getAttribute('d'));
          if (fill) { c.fillStyle = fill; c.fill(p); }
          if (stroke) { c.strokeStyle = stroke; c.lineWidth = parseFloat(st.strokeWidth) || 1; c.stroke(p); }
        } else if (tag === 'text' && fill && e.textContent) {
          const tam = parseFloat(st.fontSize) || 11, dy = e.getAttribute('dy') || '0';
          c.font = `${st.fontWeight} ${tam}px ${st.fontFamily}`;
          c.fillStyle = fill;
          c.textAlign = ALINHA[e.getAttribute('text-anchor') || 'start'] || 'left';
          c.textBaseline = 'alphabetic';
          c.fillText(e.textContent, num(e, 'x'), num(e, 'y') + (dy.endsWith('em') ? parseFloat(dy) * tam : parseFloat(dy) || 0));
        }
        c.restore();
      }
    };
    andar(svg, 1);
  }
  // ── mandar no grupo (10/11/2026): a imagem de um cartão (o título, o período, os filtros, os números em
  // quadros, a legenda e o gráfico), para copiar e colar no WhatsApp, baixar ou compartilhar; e os números ──
  // as cores da página e a fonte do site (o painel herda a dele: não há --fonte; sem fonte válida o canvas
  // escreveria tudo em 10px)
  const corCss = () => { const css = getComputedStyle(raiz.host || document.documentElement); return (v) => (v === '--fonte' ? css.fontFamily || 'sans-serif' : css.getPropertyValue(v).trim()); };
  /** O texto em até `max` linhas que caibam em `larg`; a última, se sobrar, com reticências. */
  function quebrarTxt(c, s, larg, max = 2) {
    const out = [];
    let cur = '';
    for (const w of String(s || '').split(/\s+/).filter(Boolean)) { const t2 = cur ? cur + ' ' + w : w; if (!cur || c.measureText(t2).width <= larg) cur = t2; else { out.push(cur); cur = w; } }
    if (cur) out.push(cur);
    if (out.length > max) { out.length = max; let u = out[max - 1]; while (u.length > 1 && c.measureText(u + '…').width > larg) u = u.slice(0, -1); out[max - 1] = u + '…'; }
    return out;
  }
  const retRedondo = (c, x, y, w, h, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); c.fill(); };
  /** Os números em quadros: `blocos` = [{ tit, itens: [{ rot, val, sub, cor, corVal }] }]. Com `pintar` falso só
   *  mede. Devolve a altura. */
  function quadros(c, cor, blocos, x0, y0, larg, { cols: colsMax = 4, pintar = true } = {}) {
    const f = cor('--fonte'), gap = 10, pq = 12;
    const rc = (v) => (v && v.startsWith('var(') ? cor(v.slice(4, -1)) : v);
    let y = y0;
    for (const b of blocos) {
      if (b.tit) { if (pintar) { c.fillStyle = cor('--fraco'); c.font = `700 13px ${f}`; c.fillText(b.tit, x0, y + 12); } y += 24; }
      const cols = Math.max(1, Math.min(colsMax, b.itens.length)), w = (larg - gap * (cols - 1)) / cols;
      for (let i = 0; i < b.itens.length; i += cols) {
        const fila = b.itens.slice(i, i + cols).map((q) => {
          c.font = `600 12px ${f}`;
          const rot = quebrarTxt(c, q.rot, w - pq * 2 - (q.cor ? 15 : 0), 2);
          c.font = `11.5px ${f}`;
          return { q, rot, sub: quebrarTxt(c, q.sub, w - pq * 2, 2) };
        });
        const nR = d3.max(fila, (z) => z.rot.length) || 1, nS = d3.max(fila, (z) => z.sub.length) || 0;
        const h = pq + nR * 15 + 26 + 8 + nS * 14 + pq;
        if (pintar) fila.forEach(({ q, rot, sub }, k) => {
          const x = x0 + k * (w + gap), yVal = y + pq + nR * 15 + 26;
          c.fillStyle = cor('--papel2'); retRedondo(c, x, y, w, h, 10);
          if (q.cor) { c.fillStyle = rc(q.cor); retRedondo(c, x + pq, y + pq + 2, 9, 9, 2); }
          c.fillStyle = cor('--fraco'); c.font = `600 12px ${f}`;
          rot.forEach((l, n) => c.fillText(l, x + pq + (q.cor ? 15 : 0), y + pq + 11 + n * 15));
          c.fillStyle = rc(q.corVal) || cor('--texto'); c.font = `800 26px ${f}`; c.fillText(q.val, x + pq, yVal, w - pq * 2);
          c.fillStyle = cor('--muito-fraco'); c.font = `11.5px ${f}`;
          sub.forEach((l, n) => c.fillText(l, x + pq, yVal + 18 + n * 14));
        });
        y += h + gap;
      }
      y += 4;
    }
    return y - y0;
  }
  /** Os números de um cartão, como estão na tela (nos Indicadores, em grupos). */
  function kpisDoCartao(card) {
    const de = (k) => {
      const v = k.querySelector('.val'), pt = k.querySelector('.ponto');
      return { rot: (k.querySelector('.rot') || k).textContent.trim(), val: v ? v.textContent.trim() : '', sub: ((k.querySelector('.pe') || k.querySelector('.comp') || {}).textContent || '').trim(),
        cor: pt ? getComputedStyle(pt).backgroundColor : null, corVal: v ? getComputedStyle(v).color : null };
    };
    const grupos = [...card.querySelectorAll('.ind-grupo, .kpi-grupo')];
    if (grupos.length) return grupos.map((g) => ({ tit: (g.querySelector('h3') || {}).textContent || '', itens: [...g.querySelectorAll('.kpi')].map(de) }));
    const ks = [...card.querySelectorAll('.kpi')];
    return ks.length ? [{ tit: '', itens: ks.map(de) }] : [];
  }
  /** Um canvas no dobro da tela (nítido no celular), sem passar do que o celular aguenta (16 milhões de pixels). */
  function novaTela(W, H, cor) {
    const tela = document.createElement('canvas'), c = tela.getContext('2d');
    const esc = Math.min(2, Math.sqrt(16e6 / (W * H)));
    tela.width = Math.round(W * esc); tela.height = Math.round(H * esc); c.scale(esc, esc);
    c.fillStyle = cor('--papel'); c.fillRect(0, 0, W, H);
    return { tela, c };
  }
  const paraPNG = (tela) => new Promise((ok, erro) => tela.toBlob((bl) => (bl ? ok(bl) : erro(new Error('sem imagem'))), 'image/png'));
  // (12/11/2026) o logo da Makro no relatório e nas imagens: o SVG vira um canvas uma vez só (o PDF não lê SVG) e é
  // conferido antes de entrar no desenho — se o navegador não deixar ler o canvas, fica sem logo, e não sem imagem.
  // O colorido vai no fundo claro; o branco, no escuro. Sem ele (sem rede e fora do cache), sai tudo igual, sem logo.
  const logos = {};
  function logoMakro(branco = false) {
    const k = branco ? 'makro-branco' : 'makro';
    if (!logos[k]) {
      logos[k] = (async () => {
        const img = new Image();
        img.src = new URL(`../../img/${k}.svg`, import.meta.url).href;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 948; c.height = 215;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toDataURL('image/png');
        return c;
      })().catch(() => null);
    }
    return logos[k];
  }
  /** O fundo da imagem é escuro? (para o logo branco) — o canvas devolve a cor em #rrggbb, como quer que o CSS a escreva. */
  function fundoEscuro(cor) {
    const t = document.createElement('canvas').getContext('2d');
    t.fillStyle = '#ffffff'; t.fillStyle = cor('--papel') || '#ffffff';
    const m = /^#(\w\w)(\w\w)(\w\w)$/.exec(t.fillStyle);
    if (!m) return false;
    const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
    return 0.299 * r + 0.587 * g + 0.114 * b < 128;
  }
  // (03/12/2026) `marca`: a data de atualização e a marca do pé. A imagem avulsa (a que vai para o grupo) leva; a do
  // Relatório em PDF não — o cabeçalho e o rodapé da página já dizem, e repetidas em cada gráfico pesavam a folha
  function cabecalhoImg(c, cor, titulo, subL, pad, W, H, logo = null, marca = true) {
    const f = cor('--fonte');
    c.fillStyle = cor('--texto'); c.font = `700 19px ${f}`; c.fillText(titulo, pad, pad + 16, W - pad * 2 - (marca ? 160 : 0));
    if (marca) {
      c.textAlign = 'right'; c.fillStyle = cor('--marca') || cor('--texto');
      c.font = `700 12px ${f}`; c.fillText('Data de atualização', W - pad, pad + 6);
      c.font = `800 15px ${f}`; c.fillText(br(D.base), W - pad, pad + 24);
      c.textAlign = 'left';
    }
    c.fillStyle = cor('--muito-fraco'); c.font = `12px ${f}`; subL.forEach((l, i) => c.fillText(l, pad, pad + 38 + i * 16));
    if (!marca) return;
    c.font = `11px ${f}`; c.fillText('Painel de OS · Makro', pad, H - 14);
    if (logo) { const h = 14, w = (h * logo.width) / logo.height; c.drawImage(logo, W - pad - w, H - 14 - h + 3, w, h); }
  }
  async function imagemDoCartao(card, { minW = 760, marca = true } = {}) {
    const cor = corCss(), f = cor('--fonte');
    const svgs = [...card.querySelectorAll('.graf svg')].filter((x) => x.getClientRects().length);
    const blocos = kpisDoCartao(card);
    // as contas (11/11/2026): cada tabela de conferência com o título, as linhas, o resultado e as notas
    const contas = [...card.querySelectorAll('table.concil')].map((tc) => {
      const pai = tc.parentElement, tit = pai.querySelector('.kpis-tit'), res = pai.querySelector('.concil-res');
      return { tit: tit ? tit.textContent.trim() : '', linhas: [...tc.querySelectorAll('tr')].map((tr) => ({ rot: tr.querySelector('th').textContent.trim(), val: tr.querySelector('td').textContent.trim(), cls: tr.className })),
        res: res ? { txt: res.textContent.trim(), bom: res.classList.contains('bom') } : null, notas: [...pai.querySelectorAll('.concil-notas li')].map((li) => li.textContent.trim()) };
    });
    // a frase do resumo e as tabelas marcadas para a imagem (o comparativo, o histórico)
    const verEl = card.querySelector('.veredito');
    const tabs = [...card.querySelectorAll('table.img-tabela')].filter((tb) => tb.getClientRects().length)
      .map((tb) => [...tb.querySelectorAll('tr')].slice(0, 41).map((tr) => [...tr.children].map((x) => x.textContent.trim().replace(/\s+/g, ' '))));
    if (!svgs.length && !blocos.length && !contas.length && !tabs.length && !verEl) throw new Error('vazio');
    const partes = svgs.map((svg) => { const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal; const sec = svg.closest('.par > div'); return { svg, w: r.width, h: r.height, k: vb && vb.width ? r.width / vb.width : 1, rot: sec && sec !== card.querySelector('.par > div') ? sec.querySelector('h2').textContent.trim() : '' }; });
    const leg = svgs.length ? [...card.querySelectorAll('.legenda > span, .legenda > .leg-tit, .rosca-leg > div')].map((sp) => { const i = sp.querySelector('i'); return [[...sp.children].filter((x) => x !== i).map((x) => x.textContent.trim()).filter(Boolean).join(' · ') || sp.textContent.trim(), i ? getComputedStyle(i).backgroundColor : null]; }) : [];
    const titulo = card.querySelector('h2').textContent.trim();
    // (11/11/2026) toda imagem diz o que é, de quando e com que filtros: a nota do cartão, o período e os filtros
    const quando = card.querySelector('.pg-rot'), notaC = card.querySelector('.cab .nota');
    const sub = [notaC ? notaC.textContent.trim() : '', 'Período: ' + (quando ? quando.textContent.trim() : periodoSel().rot), filtrosTxt() || 'sem filtros',
      'Protheus de ' + br(D.base)].filter(Boolean).join(' · ');
    const med = document.createElement('canvas').getContext('2d');
    const colW = tabs.map((rows) => { const w = []; rows.forEach((r, ri) => r.forEach((x, j) => { med.font = `${ri ? 400 : 700} 12px ${f}`; w[j] = Math.max(w[j] || 0, med.measureText(x).width + 18); })); return w; });
    const pad = 28, larg = Math.max(0, ...partes.map((p) => p.w), ...colW.map((w) => d3.sum(w))), W = Math.ceil(Math.max(minW, larg + pad * 2));
    const colsQ = W >= 900 ? 5 : W >= 640 ? 4 : 2;
    med.font = `12px ${f}`;
    const subL = quebrarTxt(med, sub, W - pad * 2, 4);
    med.font = `700 13px ${f}`;
    const verL = verEl ? quebrarTxt(med, verEl.textContent.trim(), W - pad * 2 - 24, 4) : [];
    med.font = `12px ${f}`;
    const linhasLeg = []; let atual = [], x = 0;
    for (const [nome, cl] of leg) { const w = (cl ? 16 : 0) + med.measureText(nome).width + 18; if (x + w > W - pad * 2 && atual.length) { linhasLeg.push(atual); atual = []; x = 0; } atual.push([nome, cl, x]); x += w; }
    if (atual.length) linhasLeg.push(atual);
    const yV = pad + 38 + subL.length * 16, hV = verL.length ? verL.length * 18 + 22 : 0;
    const yQ = yV + hV;
    const hQ = blocos.length ? quadros(med, cor, blocos, pad, yQ, W - pad * 2, { pintar: false, cols: colsQ }) : 0;
    for (const k of contas) k.notasL = k.notas.flatMap((n) => quebrarTxt(med, '• ' + n, W - pad * 2, 4));
    const hConta = contas.reduce((h, k) => h + (k.tit ? 28 : 0) + k.linhas.length * 30 + (k.res ? 46 : 0) + k.notasL.length * 17 + 14, 0);
    const hTabs = tabs.reduce((h, rows) => h + rows.length * 24 + 12, 0);
    const yLeg = yQ + hQ + (blocos.length ? 4 : 0) + hConta + hTabs, y0 = yLeg + linhasLeg.length * 20 + (linhasLeg.length ? 12 : 0);
    const H = Math.ceil(y0 + partes.reduce((s2, p) => s2 + p.h + 12 + (p.rot ? 30 : 0), 0) + 36);
    const { tela, c } = novaTela(W, H, cor);
    cabecalhoImg(c, cor, titulo, subL, pad, W, H, marca ? await logoMakro(fundoEscuro(cor)) : null, marca);
    if (verL.length) {
      const bom = verEl.classList.contains('bom'), ruim = verEl.classList.contains('ruim');
      c.fillStyle = cor(bom ? '--finalizada-f' : ruim ? '--alerta-f' : '--papel2'); retRedondo(c, pad, yV, W - pad * 2, hV - 10, 8);
      c.fillStyle = cor(bom ? '--finalizada-t' : ruim ? '--alerta-t' : '--texto'); c.font = `700 13px ${f}`;
      verL.forEach((l, ix) => c.fillText(l, pad + 12, yV + 20 + ix * 18));
    }
    if (blocos.length) quadros(c, cor, blocos, pad, yQ, W - pad * 2, { cols: colsQ });
    let yc = yQ + hQ + (blocos.length ? 4 : 0);
    for (const { tit, linhas: conta, res, notasL } of contas) {
      if (tit) { c.fillStyle = cor('--fraco'); c.font = `700 13px ${f}`; c.fillText(tit, pad, yc + 18); yc += 28; }
      for (const l of conta) {
        const forte = /soma|achado/.test(l.cls);
        c.fillStyle = cor(forte ? '--texto' : '--fraco'); c.font = `${forte ? 700 : 400} 13px ${f}`; c.fillText(l.rot, pad, yc + 19);
        c.fillStyle = cor(/mais/.test(l.cls) ? '--liberada-t' : /menos/.test(l.cls) ? '--finalizada-t' : '--texto'); c.font = `700 14px ${f}`;
        c.textAlign = 'right'; c.fillText(l.val, W - pad, yc + 19); c.textAlign = 'left';
        c.fillStyle = cor('--linha'); c.fillRect(pad, yc + 29, W - pad * 2, /soma/.test(l.cls) ? 2 : 1);
        yc += 30;
      }
      if (res) {
        c.fillStyle = cor(res.bom ? '--finalizada-f' : '--alerta-f'); retRedondo(c, pad, yc + 8, W - pad * 2, 30, 8);
        c.fillStyle = cor(res.bom ? '--finalizada-t' : '--alerta-t'); c.font = `700 13px ${f}`; c.fillText(quebrarTxt(c, res.txt, W - pad * 2 - 24, 1)[0] || '', pad + 12, yc + 28);
        yc += 46;
      }
      c.fillStyle = cor('--fraco'); c.font = `12px ${f}`;
      for (const l of notasL) { c.fillText(l, pad, yc + 13); yc += 17; }
      yc += 14;
    }
    tabs.forEach((rows, ti) => {
      const w = colW[ti];
      rows.forEach((r, ri) => {
        let x = pad;
        r.forEach((cel, j) => {
          c.font = `${ri ? 400 : 700} 12px ${f}`; c.fillStyle = cor(ri ? (j ? '--texto' : '--fraco') : '--fraco');
          if (j) { c.textAlign = 'right'; c.fillText(cel, x + w[j] - 6, yc + 16); c.textAlign = 'left'; } else c.fillText(cel, x, yc + 16);
          x += w[j];
        });
        c.fillStyle = cor('--linha'); c.fillRect(pad, yc + 23, d3.sum(w), 1);
        yc += 24;
      });
      yc += 12;
    });
    c.font = `12px ${f}`;
    linhasLeg.forEach((l, i) => { const y = yLeg + i * 20; for (const [nome, cl, lx] of l) { if (cl) { c.fillStyle = cl; c.fillRect(pad + lx, y + 1, 10, 10); } c.fillStyle = cor(cl ? '--fraco' : '--texto'); c.font = `${cl ? 400 : 700} 12px ${f}`; c.fillText(nome, pad + lx + (cl ? 16 : 0), y + 10); } });
    let y = y0;
    for (const p of partes) {
      if (p.rot) { y += 8; c.fillStyle = cor('--texto'); c.font = `700 15px ${f}`; c.fillText(p.rot, pad, y + 12); y += 22; }
      c.save(); c.translate(pad, y); c.scale(p.k, p.k); pintarSVG(c, p.svg); c.restore(); y += p.h + 12;
    }
    return { blob: await paraPNG(tela), nome: `${slug(titulo)}-${D.base}.png`, titulo };
  }

  // copiar a imagem (cola no WhatsApp com Ctrl+V), baixar ou compartilhar (no celular abre o WhatsApp)
  const podeCopiarImagem = () => !!(navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== 'undefined');
  const podeCompartilhar = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })); } catch (e) { return false; } };
  async function usarImagem(como, fazer, aviso, texto = '') {
    aviso.textContent = como === 'copiar' ? 'Copiando…' : 'Gerando a imagem…';
    try {
      if (como === 'copiar') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': fazer().then((r) => r.blob) })]);
        aviso.textContent = 'Imagem copiada: cole no grupo (Ctrl+V).';
        return;
      }
      const r = await fazer();
      if (como === 'compartilhar') {
        await navigator.share({ files: [new File([r.blob], r.nome, { type: 'image/png' })], title: r.titulo, ...(texto ? { text: texto } : {}) });
        aviso.textContent = '';
        return;
      }
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: r.nome, data: r.blob });
      aviso.textContent = 'Imagem salva.';
    } catch (e) {
      if (e && e.name === 'AbortError') aviso.textContent = '';   // desistiu de compartilhar
      else if (e && e.message === 'vazio') aviso.textContent = 'Este cartão está vazio.';
      else if (como === 'copiar') aviso.textContent = 'O navegador não deixou copiar a imagem: use Baixar imagem.';
      else tratarErro(e, aviso);
    }
  }
  /** Os números de um cartão em planilha (.csv para o Excel): os quadros e o que está por trás de cada gráfico ou tabela. */
  function dadosDoCartao(card) {
    const linhas = [];
    const ks = kpisDoCartao(card);
    if (ks.length) {
      linhas.push(['Indicador', 'Valor', 'Detalhe']);
      for (const b of ks) for (const q of b.itens) linhas.push([b.tit ? `${b.tit}: ${q.rot}` : q.rot, q.val, q.sub]);
    }
    const fontes = [...card.querySelectorAll('[data-dados]')].filter((e2) => e2._dados && e2.getClientRects().length);
    for (const e2 of fontes) {
      const d = e2._dados;
      if (linhas.length) linhas.push([]);
      if (fontes.length > 1 || ks.length) linhas.push([d.titulo || card.querySelector('h2').textContent.trim()]);
      linhas.push(d.cab, ...d.linhas.map((l) => l.map((v) => (typeof v === 'number' && !Number.isInteger(v) ? String(Math.round(v * 10) / 10).replace('.', ',') : v))));
    }
    return linhas;
  }
  async function baixarDados(card, aviso) {
    const linhas = dadosDoCartao(card);
    if (!linhas.length) { aviso.textContent = 'Este cartão está vazio.'; return; }
    const titulo = card.querySelector('h2').textContent.trim();
    const quando = card.querySelector('.pg-rot'), filtros = filtrosTxt();
    const topo = [[titulo], [['Protheus de ' + br(D.base), quando ? quando.textContent.trim() : '', filtros ? 'Filtros: ' + filtros : ''].filter(Boolean).join(' · ')], []];
    try {
      const blob = new Blob(['﻿' + [...topo, ...linhas].map((l) => l.map(celulaCSV).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `${slug(titulo)}-${D.base}.csv`, data: blob });
      aviso.textContent = 'Números salvos.';
    } catch (e) { tratarErro(e, aviso); }
  }
  // o menu do Enviar: um aberto por vez; fecha no clique fora e no Esc
  let menuAberto = null;
  const fecharMenu = () => { if (!menuAberto) return; menuAberto.menu.hidden = true; menuAberto.botao.setAttribute('aria-expanded', 'false'); menuAberto = null; };
  ouvir(document, 'pointerdown', (e) => { if (menuAberto && !(e.composedPath ? e.composedPath() : [e.target]).includes(menuAberto.caixa)) fecharMenu(); });
  ouvir(window, 'keydown', (e) => { if (e.key === 'Escape' && menuAberto) { const b = menuAberto.botao; fecharMenu(); b.focus(); } });
  const ICONE_ENVIAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 10V2.5M5 5.3 8 2.3l3 3M3.5 8.5V13h9V8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** O que o cartão tem para mandar: a imagem (o gráfico ou os números) e a planilha (também a tabela com os números guardados). */
  const oQueMandar = (card) => { const img = !!card.querySelector('.graf svg, .kpi'); return { img, dados: img || !!card.querySelector('[data-dados]') }; };
  /** O botão Enviar de um cartão (gráfico, números ou tabela): só aparece o que o cartão tem. (21/12/2026, a etapa 3
   * da auditoria) Sem nada para mandar, nem o botão: ele abria um menu vazio (a conferência do backlog, a próxima semana
   * sem programação, cartões da Auditoria). Refeito a cada desenho (o `desenhar` passa por todos os cartões no fim):
   * o cartão do molde fica e o gráfico dele pode sumir com um filtro e voltar com outro. */
  function prepararImagem(card) {
    const acoes = card.querySelector('.cab .acoes') || card.querySelector('.acoes');
    if (!acoes) return;
    const ja = acoes.querySelector('.env');
    if (ja) { ja.hidden = !oQueMandar(card).dados; return; }
    const aviso = el('span', { class: 'aviso-img', 'aria-live': 'polite' });
    const botao = el('button', { class: 'botao mini baixar', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Mandar no grupo: a imagem ou os números' });
    botao.innerHTML = ICONE_ENVIAR + '<span>Enviar</span>';
    const menu = el('div', { class: 'menu-env', role: 'menu', hidden: true });
    const caixa = el('span', { class: 'env' }, botao, menu);
    const fazer = () => imagemDoCartao(card);
    const item = (rot, sub, fn) => el('button', { type: 'button', role: 'menuitem', on: { click: () => { fecharMenu(); fn(); } } }, el('b', { text: rot }), el('small', { text: sub }));
    botao.addEventListener('click', () => {
      const era = menuAberto && menuAberto.menu === menu;
      fecharMenu();
      if (era) return;
      const { img: temImg, dados: temDados } = oQueMandar(card);
      if (!temDados) { caixa.hidden = true; return; }
      menu.replaceChildren(...[
        temImg && podeCopiarImagem() && item('Copiar imagem', 'e colar no grupo (Ctrl+V)', () => usarImagem('copiar', fazer, aviso)),
        temImg && item('Baixar imagem', 'PNG, para mandar depois', () => usarImagem('baixar', fazer, aviso)),
        temImg && podeCompartilhar() && item('Compartilhar…', 'WhatsApp e outros', () => usarImagem('compartilhar', fazer, aviso)),
        temDados && item('Baixar os números', 'planilha para o Excel', () => baixarDados(card, aviso))].filter(Boolean));
      menu.style.left = ''; menu.style.right = '0';
      menu.hidden = false;
      if (menu.getBoundingClientRect().left < 8) { menu.style.right = 'auto'; menu.style.left = '0'; }
      botao.setAttribute('aria-expanded', 'true');
      menuAberto = { menu, botao, caixa };
      const pri = menu.querySelector('button');
      if (pri) pri.focus();
    });
    caixa.hidden = !oQueMandar(card).dados;
    acoes.append(aviso, caixa);
  }

  // ── o resumo do dia (10/11/2026): o texto pronto para o grupo (com o *negrito* do WhatsApp) e a imagem ──
  function dadosDoResumo() {
    const S = recorte({ sem: 'sit' }), ab = S.abertas;
    const lib = ab.filter((o) => o.sit === 'A').length, pen = ab.length - lib;
    const semEx = ab.filter((o) => o.grupo === 'S').length, v90 = ab.filter((o) => o.faixa === 3).length;
    const dia = contaProg(S.todas, periodoDe('dia', D.base)), sem = contaProg(S.todas, periodoDe('semana', D.base));
    const entrou = (de, ate) => S.todas.filter((o) => o.abertura >= de && o.abertura <= ate).length;
    const eDia = entrou(dia.de, dia.ate), eSem = entrou(sem.de, D.base);
    const filtros = filtrosTxt('sit');
    const agora = new Date(), hojeL = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
    const rotDia = (D.base === hojeL ? 'Hoje · ' : 'No dia do export · ') + dia.rot;
    const titulo = 'OS Makro · Protheus de ' + br(D.base);
    const n = (v) => nf.format(v);
    const texto = [`*${titulo}*`, ...(filtros ? [`_Com os filtros: ${filtros}_`] : []), '',
      '*Carteira*',
      `Abertas: *${n(ab.length)}* (${plural(lib, 'liberada', 'liberadas')} · ${plural(pen, 'não liberada', 'não liberadas')})`,
      `Sem executante: *${n(semEx)}* (${pctDe(semEx, ab.length)})`,
      `Há mais de 90 dias: *${n(v90)}* (${pctDe(v90, ab.length)})`,
      `Preventivas em aberto (à parte): *${n(recorte({ sem: 'sit', lista: OS_PREV }).abertas.length)}*`, '',
      `*${rotDia}*`,
      `Programadas: *${n(dia.n)}* · já encerradas: *${n(dia.prazo)}* (${pctDe(dia.prazo, dia.n)})`,
      `Encerradas: *${n(dia.fin)}* · novas: *${n(eDia)}*`, '',
      `*${sem.rot}*`,
      `Programadas: *${n(sem.n)}* · já encerradas: *${n(sem.prazo)}* (${pctDe(sem.prazo, sem.n)})` + (sem.semExec ? ` · ${n(sem.semExec)} sem executante não contam` : ''),
      `Encerradas: *${n(sem.fin)}* (${n(sem.finProg)} da programação · ${n(sem.finFora)} extra programação)`,
      `Novas: *${n(eSem)}*`].join('\n');
    const ruim = (v) => (v ? 'var(--alerta-t)' : null);
    const blocos = [
      { tit: 'Carteira', itens: [
        { rot: 'Abertas', val: n(ab.length), sub: `${plural(lib, 'liberada', 'liberadas')} · ${plural(pen, 'não liberada', 'não liberadas')}`, cor: COR.A },
        { rot: 'Sem executante', val: n(semEx), sub: pctDe(semEx, ab.length) + ' das abertas', cor: COR.alerta, corVal: ruim(semEx) },
        { rot: 'Há mais de 90 dias', val: n(v90), sub: pctDe(v90, ab.length) + ' das abertas', cor: COR.alerta, corVal: ruim(v90) }] },
      { tit: rotDia, itens: [
        { rot: 'Programadas', val: n(dia.n), sub: `${n(dia.prazo)} já encerradas · ${pctDe(dia.prazo, dia.n)}`, cor: 'var(--fraco)' },
        { rot: 'Encerradas', val: n(dia.fin), sub: `${n(dia.finProg)} da programação · ${n(dia.finFora)} extra`, cor: COR.F },
        { rot: 'Novas', val: n(eDia), sub: 'abertas no Protheus', cor: COR.criadas }] },
      { tit: sem.rot, itens: [
        { rot: 'Programadas', val: n(sem.n), sub: `${n(sem.prazo)} já encerradas · ${pctDe(sem.prazo, sem.n)}`, cor: 'var(--fraco)' },
        { rot: 'Encerradas', val: n(sem.fin), sub: `${n(sem.finProg)} da programação · ${n(sem.finFora)} extra`, cor: COR.F },
        { rot: 'Novas', val: n(eSem), sub: 'abertas no Protheus', cor: COR.criadas }] }];
    return { titulo, sub: filtros ? 'Com os filtros: ' + filtros : 'Todas as frotas da lista do PCM', texto, blocos };
  }
  async function imagemDoResumo(r) {
    const cor = corCss(), f = cor('--fonte'), W = 760, pad = 28;
    const med = document.createElement('canvas').getContext('2d');
    med.font = `12px ${f}`;
    const subL = quebrarTxt(med, r.sub, W - pad * 2, 3);
    const yQ = pad + 44 + subL.length * 16;
    const H = Math.ceil(yQ + quadros(med, cor, r.blocos, pad, yQ, W - pad * 2, { pintar: false, cols: 3 }) + 30);
    const { tela, c } = novaTela(W, H, cor);
    cabecalhoImg(c, cor, r.titulo, subL, pad, W, H, await logoMakro(fundoEscuro(cor)));
    quadros(c, cor, r.blocos, pad, yQ, W - pad * 2, { cols: 3 });
    return { blob: await paraPNG(tela), nome: `resumo-do-dia-${D.base}.png`, titulo: r.titulo };
  }
  function abrirResumo() {
    voltaFoco = focado();
    const r = dadosDoResumo(), fazer = () => imagemDoResumo(r);
    const aviso = el('span', { class: 'aviso-img', 'aria-live': 'polite' });
    const previa = el('img', { class: 'resumo-img', alt: 'A imagem do resumo, para mandar no grupo' });
    const b = (rot, fn, prim = false) => el('button', { type: 'button', class: 'botao' + (prim ? ' prim' : ''), text: rot, on: { click: fn } });
    const copiarTexto = async () => {
      try { await navigator.clipboard.writeText(r.texto); aviso.textContent = 'Texto copiado: cole no grupo.'; }
      catch (e) { aviso.textContent = 'O navegador não deixou copiar: selecione o texto e copie.'; }
    };
    mostrarDetalhe(
      cabDetalhe(el('p', { class: 'det-id', text: 'Para mandar no grupo' }), 'Resumo do dia'),
      el('div', { class: 'resumo-acoes' }, b('Copiar texto', copiarTexto, true),
        podeCopiarImagem() ? b('Copiar imagem', () => usarImagem('copiar', fazer, aviso)) : null,
        b('Baixar imagem', () => usarImagem('baixar', fazer, aviso)),
        podeCompartilhar() ? b('Compartilhar…', () => usarImagem('compartilhar', fazer, aviso, r.texto)) : null, aviso),
      el('pre', { class: 'resumo-txt', text: r.texto }), previa);
    fazer().then((x) => { const u = URL.createObjectURL(x.blob); previa.onload = () => URL.revokeObjectURL(u); previa.src = u; }).catch(() => previa.remove());
  }
  const bResumo = $('#os-resumo');
  if (bResumo) { bResumo.hidden = false; bResumo.addEventListener('click', abrirResumo); }

  // ── o relatório gerencial (11/11/2026): o PDF para os gestores, a imagem para o celular e os dados ──
  // O relatório é o próprio painel: cada aba é desenhada no período e com os filtros da barra, numa largura
  // de página e no tema claro, e os cartões viram imagem (as mesmas do Enviar). O que vai no PDF é o que
  // está na tela; os dados para o Excel saem das mesmas contas (js/os/indicadores.js).
  const REL = [
    ['geral', 'Visão geral', ['#c-resumo', '#c-evolucao', '#c-fluxo', '#c-idade']],
    ['avanco', 'Avanço do backlog', ['#av-topo', '#av-progressao', '#av-conferencia', '#av-es', '#av-historico']],
    ['programacao', 'Programação', ['#pg-topo', '#pg-seq', '#pg-prox', '#pg-aprog']],
    ['indicadores', 'Indicadores', ['#c-ind-kpis', '#c-ind-comp', '#c-ind-taxa', '#c-ader']],
    ['preventivas', 'OS preventivas (fora da carteira)', ['#prev-topo']]];
  const REL_CEL = [['geral', 'Visão geral', ['#c-resumo', '#c-evolucao']], ['programacao', 'Programação', ['#pg-topo']], ['avanco', 'Avanço do backlog', ['#av-topo']]];
  const quadro = () => new Promise((ok) => requestAnimationFrame(() => ok()));
  const abrirImagem = (blob) => new Promise((ok, erro) => {
    const fr = new FileReader();
    fr.onerror = () => erro(new Error('não leu a imagem'));
    fr.onload = () => { const im = new Image(); im.onload = () => ok({ url: fr.result, w: im.naturalWidth, h: im.naturalHeight, im }); im.onerror = () => erro(new Error('não abriu a imagem')); im.src = fr.result; };
    fr.readAsDataURL(blob);
  });
  /** Desenha cada aba na largura dada, no tema claro, e guarda a imagem de cada cartão; depois volta tudo como estava. */
  async function capturar(lista, largura, aviso, minW = 760, marca = true) {
    // o tema claro é do site (as cores de base vêm dele): quem abre o painel empresta, só durante a captura
    return temaClaro ? temaClaro(() => capturarJa(lista, largura, aviso, minW, marca)) : capturarJa(lista, largura, aviso, minW, marca);
  }
  async function capturarJa(lista, largura, aviso, minW, marca) {
    const pg = raiz.querySelector('.pg'), abaAntes = V.aba, y = scrollY, larguraAntes = pg.style.maxWidth;
    const out = [];
    pg.style.maxWidth = largura + 'px';
    // (08/12/2026) as abas se desenham paradas: a imagem não pode sair com a barra pela metade ou o cartão apagado
    capturando = true;
    abrirTudo = true;
    // (30/12/2026, a etapa 13) o que estava deslizando termina na hora: a imagem não sai com a seção pela metade
    for (const { a } of DESLIZANDO.values()) a.finish();
    pararCorrida();
    try {
      for (const [aba, secao, sels] of lista) {
        if (aviso) aviso.textContent = `Montando: ${secao}…`;
        V.aba = aba;
        desenhar();
        await quadro(); await quadro();
        for (const q of sels) {
          const card = raiz.querySelector(q);
          if (!card || !card.getClientRects().length) continue;
          try { const r = await imagemDoCartao(card, { minW, marca }); out.push({ secao, titulo: r.titulo, ...(await abrirImagem(r.blob)) }); }
          catch (e) { if (!(e && e.message === 'vazio')) throw e; }
        }
      }
    } finally {
      abrirTudo = false;
      pg.style.maxWidth = larguraAntes;
      V.aba = abaAntes;
      desenhar();
      // e o recolhido das outras abas (desenhadas na captura, agora escondidas) volta ao que a pessoa deixou
      for (const c of raiz.querySelectorAll('.mais-analises')) if (c.pintarMais) c.pintarMais();
      capturando = false;
      scrollTo({ top: y });
    }
    return out;
  }
  const rotRelatorio = () => {
    const sel = periodoSel();
    return { sel, linhas: [`Período: ${sel.rot}` + (sel.rot.includes('/') ? '' : ` (${br(sel.de)} a ${br(sel.ate)})`),
      `Dados do Protheus de ${br(D.base)}` + (meta && meta.gerado_em ? ` · atualizado em ${dataHora(meta.gerado_em)}` : '') + ' · STJ e STL',
      'Filtros: ' + (filtrosTxt() || 'nenhum (todas as OS das frotas da lista do PCM)') + ' · as preventivas ficam fora da carteira, numa seção à parte', `Gerado em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`] };
  };
  async function relatorioPDF(botao, aviso) {
    botao.disabled = true;
    try {
      const JsPDF = await libPDF();
      const { sel, linhas } = rotRelatorio();
      const imgs = await capturar(REL, 860, aviso, 760, false);
      if (!imgs.length) throw new Error('nada para pôr no relatório com estes filtros');
      aviso.textContent = 'Montando o PDF…';
      const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10, larg = W - M * 2;
      const TINTA = [17, 24, 39], FRACO = [75, 85, 99], MARCA = [19, 22, 78];
      // o cabeçalho institucional: o logo à direita, o título, o período e a origem, e um fio azul-marinho embaixo
      const logo = await logoMakro();
      if (logo) doc.addImage(logo.toDataURL('image/png'), 'PNG', W - M - 38, 10, 38, (38 * logo.height) / logo.width, undefined, 'FAST');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...MARCA);
      doc.text(pdfTxt('Relatório gerencial das OS'), M, 18);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...FRACO);
      let y = 25;
      for (const l of linhas) for (const parte of doc.splitTextToSize(pdfTxt(l), larg)) { doc.text(parte, M, y); y += 5; }
      doc.setDrawColor(...MARCA); doc.setLineWidth(0.6); doc.line(M, y - 1, W - M, y - 1);
      doc.setTextColor(...TINTA);
      y += 3;
      let secao = '';
      for (const im of imgs) {
        let w = larg, h = (im.h / im.w) * w;
        if (h > H - 30) { h = H - 30; w = (im.w / im.h) * h; }
        const nova = im.secao !== secao;
        // (16/12/2026) a imagem que quase cabe no resto da folha encolhe um pouco (até 85%), em vez de ir para a folha
        // seguinte e deixar meia página em branco
        const resto = H - 12 - y - (nova ? 11 : 0);
        if (h > resto && h * 0.85 <= resto) { w *= resto / h; h = resto; }
        if (y + (nova ? 11 : 0) + h > H - 12) { doc.addPage(); y = 14; }
        if (nova) {
          secao = im.secao;
          doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...MARCA);
          doc.text(pdfTxt(secao), M, y + 4);
          doc.setDrawColor(...MARCA); doc.setLineWidth(0.5); doc.line(M, y + 6.5, W - M, y + 6.5);
          y += 11;
        }
        doc.addImage(im.url, 'PNG', M + (larg - w) / 2, y, w, h, undefined, 'FAST');
        y += h + 5;
      }
      const n = doc.getNumberOfPages();
      for (let pg = 1; pg <= n; pg++) {
        doc.setPage(pg);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120, 128, 140);
        doc.text(pdfTxt(`Painel de OS · Protheus de ${br(D.base)} · ${sel.rot}`), M, H - 6);
        doc.text(`página ${pg} de ${n}`, W - M, H - 6, { align: 'right' });
      }
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `relatorio-os-${slug(sel.rot)}-${D.base}.pdf`, data: doc.output('blob') });
      aviso.textContent = `PDF salvo · ${plural(n, 'página', 'páginas')}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }
  /** A imagem para o celular: o resumo do período, a evolução e a conferência, uma embaixo da outra. */
  async function relatorioImagem(aviso) {
    const { sel } = rotRelatorio();
    const imgs = await capturar(REL_CEL, 430, aviso, 440);
    if (!imgs.length) throw new Error('vazio');
    const larg = Math.max(...imgs.map((x) => x.w)), gap = 24, topo = 76;
    const tela = document.createElement('canvas'), c = tela.getContext('2d');
    tela.width = larg; tela.height = topo + d3.sum(imgs, (x) => x.h) + gap * imgs.length;
    c.fillStyle = '#eef1f6'; c.fillRect(0, 0, tela.width, tela.height);
    // o cabeçalho institucional, como o do PDF: o logo à direita, o título em azul-marinho e um fio embaixo
    const logo = await logoMakro(), hL = 30, wL = logo ? (hL * logo.width) / logo.height : 0;
    if (logo) c.drawImage(logo, larg - 28 - wL, 20, wL, hL);
    c.fillStyle = '#13164E'; c.font = `700 30px ${corCss()('--fonte')}`;
    c.fillText(pdfTxt('Painel de OS').replace(/-/g, '−') + ' · ' + sel.rot, 28, 46, larg - 56 - (wL ? wL + 16 : 0));
    c.fillRect(28, 62, larg - 56, 2);
    let y = topo;
    for (const im of imgs) { c.drawImage(im.im, (larg - im.w) / 2, y); y += im.h + gap; }
    aviso.textContent = '';
    return { blob: await paraPNG(tela), nome: `resumo-os-${slug(sel.rot)}-${D.base}.png`, titulo: 'Painel de OS · ' + sel.rot };
  }
  const pct1 = (v) => (v == null ? '' : String(Math.round(v * 1000) / 10).replace('.', ',') + '%');
  /** Os dados do relatório para o Excel: o resumo, a conferência, a programação, o histórico, o comparativo e as OS do período. */
  function dadosDoRelatorio() {
    const { sel, linhas: cab } = rotRelatorio();
    const todas = semSituacao().todas, base = D.base;
    const mv = movimentoDe(todas, sel.de, sel.ate);
    const pa = IND.anterior({ desde: sel.de, ate: sel.ate, base, unidade: sel.unidade });
    const mvA = movimentoDe(todas, pa.desde, pa.ate);
    const esc = escSerie(sel), serie = serieCarteira(todas, sel, esc), x = contaProg(todas, sel);
    const k = indicadoresDe(todas, sel.de, sel.ate), a = indicadoresDe(todas, pa.desde, pa.ate);
    const fim = sel.ate < base ? sel.ate : base;
    const osPer = todas.filter((o) => { const sd = IND.saidaDe(o); return (o.abertura && o.abertura >= sel.de && o.abertura <= fim) || (sd && sd >= sel.de && sd <= fim); });
    const mov = (o) => { const ent = o.abertura >= sel.de, sd = IND.saidaDe(o), saiu = !!sd && sd >= sel.de && sd <= fim; return ent && saiu ? 'Nova e encerrada no período' : ent ? 'Nova (segue em aberto)' : 'Encerrada (do backlog inicial)'; };
    return [['Relatório gerencial das OS'], ...cab.map((l) => [l]), [`Comparado com: ${br(pa.desde)} a ${br(pa.ate)}`], [],
      ['Resumo do período', 'No período', 'No anterior'],
      ['Backlog inicial', mv.inicial, mvA.inicial], ['Novas OS', mv.entradas, mvA.entradas], ['Encerradas', mv.saidas, mvA.saidas],
      ['· do backlog inicial', mv.saidasAntigas, mvA.saidasAntigas], ['· abertas no próprio período', mv.saidasNovas, mvA.saidasNovas],
      ['Backlog final', mv.final, mvA.final], ['Variação', mv.variacao, mvA.variacao], ['Variação %', pct1(mv.variacaoPct), pct1(mvA.variacaoPct)],
      ['Encerradas ÷ novas', pct1(mv.taxaEncerramento), pct1(mvA.taxaEncerramento)], [],
      ['Conferência do backlog', 'OS'], [`Backlog inicial (em aberto em ${br(mv.vespera)})`, mv.inicial], ['+ Novas OS', mv.entradas], ['− Encerradas do backlog inicial', mv.saidasAntigas],
      ['− Encerradas abertas no próprio período', mv.saidasNovas], ['= Backlog final calculado', mv.esperado], [`Backlog final encontrado (em aberto em ${br(mv.ate)})`, mv.final], ['Diferença', mv.diferenca], [],
      ['Programação', 'OS'], ['Programadas', x.n], ['Executadas', x.exec], ['Encerradas', x.prazo + x.depois], ['· no período', x.prazo], ['· depois do período', x.depois],
      [x.ate < D.base ? 'Não executadas no período' : 'Pendentes de execução', x.n - x.exec], ['Com data programada, sem executante (não contam)', x.semExec],
      ['Já tinham terminado antes do período (fora da conta)', x.antes],
      ['Encerradas no período (todas)', x.fin], ['· da programação', x.finProg], ['· extra programação', x.finFora], [],
      [`Histórico · cada ${unidDe(esc)}`, 'De', 'Até', 'Backlog inicial', 'Novas', 'Encerradas', 'Encerradas do inicial', 'Encerradas do período', 'Backlog final', 'Variação', 'Variação %', 'Encerradas ÷ novas'],
      ...serie.map((l) => [l.rot, br(l.de), br(l.ate), l.inicial, l.entradas, l.saidas, l.saidasAntigas, l.saidasNovas, l.final, l.variacao, pct1(l.variacaoPct), pct1(l.taxaEncerramento)]), [],
      ['Comparativo com o período anterior', 'No período', 'No anterior', 'Diferença', 'Variação', 'Leitura'],
      ...comparativoDe(k, a).map((l) => [l.rot, l.v1, l.v0, l.d, l.pct, l.leit]), [],
      ['As OS novas ou encerradas no período', 'Filial', 'Frota', 'Equipamento', 'Serviço', 'Aberta em', 'Encerrada em', 'Situação hoje', 'No período'],
      ...osPer.sort((p1, p2) => (p1.abertura < p2.abertura ? -1 : 1)).map((o) => [o.os, o.filial, o.frota, o.equip, o.servico, br(o.abertura), br(o.fim), SIT[o.sit], mov(o)])];
  }
  async function relatorioDados(botao, aviso) {
    botao.disabled = true;
    try {
      const linhas = dadosDoRelatorio();
      const blob = new Blob(['﻿' + linhas.map((l) => l.map(celulaCSV).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `relatorio-os-${slug(periodoSel().rot)}-${D.base}.csv`, data: blob });
      aviso.textContent = 'Dados salvos (abre no Excel).';
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }
  function abrirRelatorio() {
    voltaFoco = focado();
    const { linhas } = rotRelatorio();
    const aviso = el('span', { class: 'aviso-img', 'aria-live': 'polite' });
    const b = (rot, fn, prim = false) => { const bt = el('button', { type: 'button', class: 'botao' + (prim ? ' prim' : ''), text: rot }); bt.addEventListener('click', () => fn(bt)); return bt; };
    const fazerImg = () => relatorioImagem(aviso);
    mostrarDetalhe(
      cabDetalhe(el('p', { class: 'det-id', text: 'Para os gestores' }), 'Relatório gerencial'),
      el('ul', { class: 'rel-info' }, ...linhas.slice(0, 3).map((l) => el('li', { text: l }))),
      el('div', { class: 'resumo-acoes' }, b('Baixar o PDF', (bt) => relatorioPDF(bt, aviso), true),
        b('Baixar a imagem (celular)', () => usarImagem('baixar', fazerImg, aviso)),
        podeCompartilhar() ? b('Compartilhar a imagem…', () => usarImagem('compartilhar', fazerImg, aviso)) : null,
        b('Baixar os dados (Excel)', (bt) => relatorioDados(bt, aviso)), aviso),
      el('p', { class: 'nota', text: 'O PDF leva a Visão geral (o resumo, a evolução, as novas e encerradas e a idade das abertas), o Avanço (os números, a progressão da carteira, a conferência do backlog e o histórico), a Programação e os Indicadores (o comparativo e os gráficos) — no período e com os filtros da barra. A imagem para o celular leva o resumo, a evolução, a programação e o avanço. Os dados levam as mesmas contas e a lista das OS novas ou encerradas no período.' }));
  }
  const bRel = $('#os-relatorio');
  if (bRel) { bRel.hidden = false; bRel.addEventListener('click', abrirRelatorio); }
  raiz.querySelectorAll('.cartao[data-imagem]').forEach(prepararImagem);
  raiz.querySelectorAll('.mais-analises[data-mais]').forEach(ligarMais);

  // ── a carteira para imprimir (05/11/2026) ──
  // Um PDF A4 deitado, uma frota por página: as OS para fechar (liberadas e aguardando liberação, da mais
  // antiga para a mais nova), as fechadas nos últimos dias (para conferir o fechamento) e colunas em branco
  // para escrever a programação à mão. Os filtros da barra valem, menos a Situação e o período. O gerador
  // de PDF (jsPDF + AutoTable, em vendor/) só carrega quando alguém pede a folha.
  const URL_JSPDF = 'vendor/jspdf.umd.min.js';
  const URL_AUTOTABLE = 'vendor/jspdf.plugin.autotable.min.js';
  let pdfLib = null;
  const carregar = (src) => new Promise((ok, erro) => {
    const sc = document.createElement('script');
    sc.src = src; sc.onload = ok; sc.onerror = () => erro(new Error('não carregou o gerador de PDF'));
    document.head.append(sc);
  });
  const libPDF = () => pdfLib || (pdfLib = carregar(URL_JSPDF).then(() => carregar(URL_AUTOTABLE)).then(() => window.jspdf.jsPDF).catch((e) => { pdfLib = null; throw e; }));
  const ICONE_IMPRIMIR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6V2.5h7V6M4.5 11.5h-2v-5h11v5h-2M4.5 9.5h7v4h-7z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const FOLHA = { quais: 'uma', lib: true, pend: true, fech: 7, mao: true, porPag: true, modo: 'programar', prev: false, soSinal: false, ordem: 'antiga', novaPag: false };
  function botaoFolha(fixa = '') {
    const b = el('button', { type: 'button', class: 'botao mini', hidden: true, title: 'A carteira em PDF para imprimir: uma frota por página, com espaço para escrever a programação',
      on: { click: () => abrirFolha(fixa) } });
    b.innerHTML = ICONE_IMPRIMIR + '<span>Imprimir carteira</span>';
    downloadsP.then((d) => { if (d) b.hidden = false; });
    return b;
  }
  // o que vai na folha de cada frota
  function folhas(S, frotas) {
    const desde = iso(ref - (FOLHA.fech - 1) * DIA);
    const por = new Map(frotas.map((f) => [f, []]));
    for (const o of S.todas) if (por.has(o.frota)) por.get(o.frota).push(o);
    const antiga = (a, b) => (b.dias || 0) - (a.dias || 0) || a.os.localeCompare(b.os);
    return frotas.map((f) => {
      const l = por.get(f), ab = l.filter((o) => o.sit !== 'F');
      return { f, ab, lib: FOLHA.lib ? ab.filter((o) => o.sit === 'A').sort(antiga) : [], pend: FOLHA.pend ? ab.filter((o) => o.sit === 'P').sort(antiga) : [],
        fech: FOLHA.fech ? l.filter((o) => o.sit === 'F' && IND.saidaDe(o) >= desde && IND.saidaDe(o) <= D.base).sort((a, b) => b.fim.localeCompare(a.fim) || a.os.localeCompare(b.os)) : [] };
    }).filter((x) => x.lib.length + x.pend.length + x.fech.length);
  }
  // (19/11/2026, pedido do Mateus) a folha para conferir e limpar a carteira: todas as frotas numa lista só, frota a frota, com
  // tudo o que o painel sabe de cada OS, os sinais de que o serviço já foi feito (ou de que ela se repete) e caixas para marcar
  const sinaisDe = (o, nRep) => [
    o.fimReal ? { k: 'fim', forte: true, t: `fim real ${dma(o.fimReal)}: falta encerrar` } : null,
    o.horas > 0 ? { k: 'horas', forte: true, t: `${nh.format(o.horas)} h apontadas` } : null,
    o.inicioMan ? { k: 'inicio', forte: true, t: `início lançado ${dma(o.inicioMan)}` } : null,
    nRep > 1 ? { k: 'rep', t: `mesmo serviço em ${nRep} OS` } : null,
    o.prevEstado === 'vencida' ? { k: 'venc', t: `prevista p/ ${dma(o.prev)} (passou)` } : null,
    o.soFora ? { k: 'fora', t: 'ninguém da OS aponta há 60 dias' } : null].filter(Boolean);
  const chaveServ = (o) => o.frota + '|' + o.tipo + '|' + (o.servCod || norm(o.servico));
  function listaConferencia(S, SP, frotas) {
    const set = new Set(frotas);
    const ab = [...S.abertas.filter((o) => (o.sit === 'A' ? FOLHA.lib : FOLHA.pend)), ...(FOLHA.prev ? SP.abertas : [])].filter((o) => set.has(o.frota));
    const rep = d3.rollup(ab, (v) => v.length, chaveServ);
    const com = ab.map((o) => ({ o, s: sinaisDe(o, rep.get(chaveServ(o)) || 1) }));
    const usar = FOLHA.soSinal ? com.filter((x) => x.s.length) : com;
    const antiga = (a, b) => (b.o.dias || 0) - (a.o.dias || 0) || a.o.os.localeCompare(b.o.os);
    const ordem = FOLHA.ordem === 'servico' ? (a, b) => PT(a.o.servCod || a.o.servico, b.o.servCod || b.o.servico) || antiga(a, b)
      : FOLHA.ordem === 'os' ? (a, b) => PT_NUM(a.o.os, b.o.os) : antiga;
    const por = d3.group(usar, (x) => x.o.frota);
    return frotas.filter((f) => por.has(f)).map((f) => {
      const l = por.get(f).sort((a, b) => (a.o.tipo === b.o.tipo ? 0 : a.o.tipo === 'Corretiva' ? -1 : 1) || ordem(a, b));
      // (25/11/2026, pedido do Mateus) as preventivas são sistemáticas: vão na lista (à parte, no fim da frota), mas as contas da
      // frota (as OS, a mais antiga, as com sinal, as repetidas, as de mais de 90 dias) são só das corretivas
      const corr = l.filter((x) => x.o.tipo === 'Corretiva');
      return { f, equip: eqDe.get(f) || '', l, n: { os: corr.length, lib: corr.filter((x) => x.o.sit === 'A').length, pend: corr.filter((x) => x.o.sit === 'P').length, prev: l.length - corr.length,
        forte: corr.filter((x) => x.s.some((q) => q.forte)).length, rep: corr.filter((x) => x.s.some((q) => q.k === 'rep')).length,
        v90: corr.filter((x) => (x.o.dias || 0) > 90).length, antiga: d3.max(corr, (x) => x.o.dias || 0) || 0 } };
    });
  }
  const maisPrev = (n) => (n ? ` + ${plural(n, 'preventiva', 'preventivas')} à parte` : '');
  const contaFrota = (fl) => [(fl.n.os ? plural(fl.n.os, 'OS', 'OS') : 'nenhuma OS corretiva') + maisPrev(fl.n.prev), fl.n.lib ? plural(fl.n.lib, 'liberada', 'liberadas') : '',
    fl.n.pend ? plural(fl.n.pend, 'não liberada', 'não liberadas') : '', fl.n.os ? `a mais antiga há ${nf.format(fl.n.antiga)} dias` : '',
    fl.n.forte ? `${nf.format(fl.n.forte)} com sinal de já feita` : '', fl.n.rep ? plural(fl.n.rep, 'repetida', 'repetidas') : ''].filter(Boolean).join(' · ');
  function abrirFolha(fixa = '') {
    voltaFoco = focado();
    const S = recorte({ sem: 'sit' }), SP = recorte({ sem: 'sit', lista: OS_PREV });
    const uma = fixa || unicaFrota();
    const todasF = FROTAS.filter((f) => S.todas.some((o) => o.frota === f) || SP.abertas.some((o) => o.frota === f));
    const varias = todasF.length > 1;
    const quais = () => (uma && (FOLHA.quais === 'uma' || !varias) ? [uma] : todasF);
    const conta = {}, resumo = el('p', { class: 'folha-resumo' });
    const aviso = el('span', { class: 'aviso-img', 'aria-live': 'polite' });
    const baixar = el('button', { type: 'button', class: 'botao prim' });
    baixar.innerHTML = ICONE_BAIXAR + '<span>Baixar o PDF</span>';
    const baixarXls = el('button', { type: 'button', class: 'botao', title: 'A mesma lista, com todas as colunas, para conferir no Excel' });
    baixarXls.innerHTML = ICONE_BAIXAR + '<span>Baixar a lista (Excel)</span>';
    const soProg = [], soConf = [];
    const atualizar = () => {
      const conf = FOLHA.modo === 'conferir';
      for (const x of soProg) x.hidden = conf;
      for (const x of soConf) x.hidden = !conf;
      baixarXls.hidden = !conf;
      // os números ao lado de cada opção contam mesmo desmarcada
      const set = new Set(quais());
      conta.lib.textContent = nf.format(S.abertas.filter((o) => set.has(o.frota) && o.sit === 'A').length);
      conta.pend.textContent = nf.format(S.abertas.filter((o) => set.has(o.frota) && o.sit === 'P').length);
      conta.prev.textContent = nf.format(SP.abertas.filter((o) => set.has(o.frota)).length);
      const desde = iso(ref - ((FOLHA.fech || 7) - 1) * DIA);
      conta.fech.textContent = nf.format(S.todas.filter((o) => set.has(o.frota) && o.sit === 'F' && IND.saidaDe(o) >= desde && IND.saidaDe(o) <= D.base).length);
      if (conf) {
        const lc = listaConferencia(S, SP, quais()), n = d3.sum(lc, (x) => x.l.length), nC = d3.sum(lc, (x) => x.n.os);
        resumo.replaceChildren(n ? el('span', {}, 'Vai sair: ', el('b', { text: plural(lc.length, 'frota', 'frotas') }),
          `${lc.length > 1 ? (FOLHA.novaPag ? ' (cada uma começando numa página)' : ' numa lista só') : ''} · ${plural(nC, 'OS', 'OS')}${maisPrev(n - nC)} · ` +
          `${nf.format(d3.sum(lc, (x) => x.n.forte))} com sinal de já feita · ${nf.format(d3.sum(lc, (x) => x.n.rep))} repetidas · e o resumo por frota no fim.`) : 'Nada para imprimir com estas opções.');
        baixar.disabled = baixarXls.disabled = !n;
        return;
      }
      porPag.hidden = quais().length < 2;
      const fl = folhas(S, quais());
      const n = (k) => d3.sum(fl, (x) => x[k].length);
      resumo.replaceChildren(fl.length ? el('span', {}, 'Vai sair: ', el('b', { text: plural(fl.length, 'frota', 'frotas') }), `${fl.length > 1 ? (FOLHA.porPag ? ' (uma por página)' : ' (uma embaixo da outra)') : ''} · ${plural(n('lib') + n('pend'), 'OS aberta', 'OS abertas')}` +
        (FOLHA.fech ? ` · ${plural(n('fech'), 'encerrada', 'encerradas')} nos últimos ${FOLHA.fech} dias` : '') + '.') : 'Nada para imprimir com estas opções.');
      baixar.disabled = !fl.length;
    };
    const marca = (k, rot, sub) => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = !!FOLHA[k];
      cb.addEventListener('change', () => { FOLHA[k] = cb.checked; atualizar(); });
      if (['lib', 'pend', 'prev'].includes(k)) conta[k] = el('span', { class: 'n' });
      return el('label', { class: 'folha-op' }, cb, el('span', {}, rot, sub ? el('small', { text: sub }) : null), conta[k]);
    };
    const selFech = el('select', { 'aria-label': 'Encerradas nos últimos' }, ...[[0, 'não incluir'], [7, '7 dias'], [15, '15 dias'], [30, '30 dias']].map(([v, rot]) => {
      const o = new Option(rot, String(v)); o.selected = FOLHA.fech === v; return o; }));
    selFech.addEventListener('change', () => { FOLHA.fech = Number(selFech.value); atualizar(); });
    conta.fech = el('span', { class: 'n' });
    const porPag = marca('porPag', 'Uma frota por página', 'desmarque para economizar papel');
    const radio = (nome, v, rot, sub, chave = 'quais') => {
      const r = el('input', { type: 'radio', name: nome });
      r.checked = FOLHA[chave] === v;
      r.addEventListener('change', () => { FOLHA[chave] = v; atualizar(); });
      return el('label', { class: 'folha-op' }, r, el('span', {}, rot, sub ? el('small', { text: sub }) : null));
    };
    const selOrdem = el('select', { 'aria-label': 'A ordem dentro de cada frota' }, ...[['antiga', 'a mais antiga primeiro'], ['servico', 'por serviço (as repetidas juntas)'], ['os', 'pelo número da OS']].map(([v, rot]) => {
      const o = new Option(rot, v); o.selected = FOLHA.ordem === v; return o; }));
    selOrdem.addEventListener('change', () => { FOLHA.ordem = selOrdem.value; atualizar(); });
    const fech = el('label', { class: 'folha-op' }, el('span', {}, 'Encerradas nos últimos ', selFech, el('small', { text: 'para conferir o encerramento' })), conta.fech);
    const mao = marca('mao', 'Colunas em branco para escrever', 'programar para, executante, feita e observação');
    const prev = marca('prev', 'Preventivas em aberto', 'no fim de cada frota, à parte');
    const soSinal = marca('soSinal', 'Só as com algum sinal', 'fim real, horas apontadas, início lançado, serviço repetido, prevista vencida ou ninguém mais aponta');
    const ordem = el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'Ordem' }),
      el('label', { class: 'folha-op' }, el('span', {}, 'Dentro de cada frota: ', selOrdem)), marca('novaPag', 'Cada frota começa numa página nova', 'desmarcado, as frotas vêm uma embaixo da outra'));
    soProg.push(fech, mao, porPag);
    soConf.push(prev, soSinal, ordem);
    mostrarDetalhe(
      cabDetalhe(el('p', { class: 'det-id', text: 'PDF · A4 deitado' }), 'Imprimir a carteira'),
      el('p', { class: 'nota', text: `Dados de ${br(D.base)} · valem os filtros da barra, menos situação e período` }),
      el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'Para quê' }),
        radio('folha-modo', 'programar', 'Para programar', 'uma frota por página, as abertas e colunas para escrever a programação', 'modo'),
        radio('folha-modo', 'conferir', 'Para conferir e limpar a carteira', 'todas as frotas numa lista só, com tudo de cada OS, os sinais de que já foi feita e caixas para marcar', 'modo')),
      el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'Frotas' }),
        ...(uma && !varias ? [el('p', { class: 'nota', text: `Só a ${uma}${eqDe.get(uma) ? ' · ' + eqDe.get(uma) : ''}` })]
          : uma ? [radio('folha-quais', 'uma', `Só a ${uma}`, eqDe.get(uma) || ''), radio('folha-quais', 'todas', 'Todas as frotas com os filtros', 'cada uma com o que tiver para imprimir')]
          : [el('p', { class: 'nota', text: 'Todas as frotas com os filtros (para só algumas, marque no filtro Frota)' })])),
      el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'O que entra' }),
        marca('lib', 'Liberadas para execução', 'as OS abertas já liberadas'), marca('pend', 'Não liberadas', 'situação Pendente no Protheus'), prev, soSinal, fech, mao, porPag),
      ordem,
      resumo,
      el('div', { class: 'folha-acoes' }, baixar, baixarXls, aviso));
    atualizar();
    baixar.addEventListener('click', () => (FOLHA.modo === 'conferir' ? gerarPDFConferencia(listaConferencia(S, SP, quais()), baixar, aviso) : gerarPDF(folhas(S, quais()), baixar, aviso)));
    baixarXls.addEventListener('click', () => baixarCSVConferencia(listaConferencia(S, SP, quais()), baixarXls, aviso));
  }
  // o jsPDF escreve com as fontes do próprio PDF (Latin-1): o que não cabe nelas sai da folha
  const pdfTxt = (x) => String(x ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—−]/g, '-').replace(/…/g, '...').replace(/[^\n\x20-\x7e\xa0-\xff]/g, '');
  const LIG_PDF = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  const nomePDF = (n) => n.split(' ').filter((w) => !LIG_PDF.has(w.toLowerCase())).slice(0, 2).join(' ');
  const quemPDF = (o) => (o.grupo === 'T' ? 'Terceirizada' : o.grupo === 'S' ? '-' : o.pessoas.map((q) => nomePDF(q.nome) + (aponta(q.nome) ? '' : ' (não aponta)')).join(', '));
  // (16/12/2026, revisão visual) a faixa de grupo das folhas (a situação na carteira, a frota na conferência, o executante
  // na programação): clara, com o texto em azul-marinho — a faixa escura cheia pesava a folha. A mesma nas três folhas.
  const FAIXA_PDF = { fundo: [234, 237, 244], tinta: [19, 22, 78], fundoLeve: [244, 246, 249] };
  // (08/12/2026, pedido do Mateus: "quero que seja por padrão ter uma descrição do serviço") a descrição da OS nas folhas
  // (a observação do Protheus, já sem documento nem telefone): embaixo do serviço, em letra menor e cinza, numa linha
  // corrida cortada na palavra com "..." se passar do tamanho. `descPDF` faz o texto; `ganchosDesc` reserva o espaço dela
  // na célula do serviço (o serviço vai para o alto) no didParseCell e a escreve no didDrawCell.
  const descPDF = (o, max = 200) => { const s = pdfTxt(String(o.obs || '').replace(/\s+/g, ' ').trim());
    return s.length > max ? s.slice(0, max).replace(/\s+\S*$/, '') + '...' : s; };
  function ganchosDesc(doc, larg, cor, fs = 8) {
    const LHF = doc.getLineHeightFactor ? doc.getLineHeightFactor() : 1.15, k = doc.internal.scaleFactor, GAP = 0.9;
    return {
      parse(d) {
        if (d.section !== 'body' || d.column.dataKey !== 'serv' || !d.row.raw || !d.row.raw._desc) return;
        const p = d.cell.styles.cellPadding, pad = typeof p === 'number' ? { top: p, bottom: p, left: p, right: p } : p;
        const ls = doc.splitTextToSize(d.row.raw._desc, larg - pad.left - pad.right, { fontSize: fs, fontName: 'helvetica', fontStyle: 'normal' });
        d.cell._desc = ls;
        d.cell.styles.valign = 'top';
        d.cell.styles.cellPadding = { ...pad, bottom: pad.bottom + GAP + ls.length * (fs / k) * LHF };
      },
      draw(d) {
        if (d.section !== 'body' || d.column.dataKey !== 'serv' || !d.cell._desc) return;
        const y = d.cell.y + d.cell.padding('top') + d.cell.text.length * (d.cell.styles.fontSize / k) * LHF + GAP;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fs); doc.setTextColor(...cor(d.row.raw));
        doc.text(d.cell._desc, d.cell.x + d.cell.padding('left'), y + (fs / k) * (2 - 1.15), { lineHeightFactor: LHF });
      },
    };
  }
  async function gerarPDF(lista, botao, aviso) {
    botao.disabled = true;
    aviso.textContent = 'Montando o PDF…';
    try {
      const JsPDF = await libPDF();
      const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10;
      const mao = FOLHA.mao;
      const agora = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      const TINTA = [17, 24, 39], FRACO = [75, 85, 99], LINHA = [205, 210, 220];
      const SIT_COR = { A: [[231, 239, 255], [29, 78, 216]], P: [[255, 244, 214], [146, 64, 14]] };
      let yFim = 0;
      lista.forEach((fl, i) => {
        const nova = i && (FOLHA.porPag || yFim > H - 62);
        if (nova) doc.addPage();
        const t = !i || nova ? 14 : yFim + 13;      // a linha do título desta frota
        const inicio = doc.getNumberOfPages();
        if (t > 14) { doc.setDrawColor(...LINHA); doc.setLineWidth(0.4); doc.line(M, t - 7, W - M, t - 7); }
        const cab = (cont) => {
          doc.setFont('helvetica', 'bold'); doc.setFontSize(cont ? 10.5 : 16); doc.setTextColor(...TINTA);
          doc.text(pdfTxt(`Carteira de OS · ${fl.f}` + (cont ? ' · continuação' : '')), M, cont ? 9 : t);
          if (cont) return;
          const lib = fl.ab.filter((o) => o.sit === 'A').length, v90 = fl.ab.filter((o) => o.faixa === 3).length;
          doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...FRACO);
          doc.text(pdfTxt([eqDe.get(fl.f), 'Protheus de ' + br(D.base), 'impressa em ' + agora].filter(Boolean).join(' · ')), M, t + 5.5);
          doc.setTextColor(...TINTA);
          doc.text(pdfTxt(`${plural(fl.ab.length, 'OS aberta', 'OS abertas')}: ${plural(lib, 'liberada', 'liberadas')} · ${plural(fl.ab.length - lib, 'não liberada', 'não liberadas')} · ${nf.format(v90)} há mais de 90 dias`), M, t + 10.5);
          doc.setFontSize(8.5); doc.setTextColor(...FRACO);
          doc.text('Programado por: ______________________', W - M, t - 1, { align: 'right' });
          doc.text('Conferido por: ______________________   Data: ____/____/______', W - M, t + 5.5, { align: 'right' });
        };
        cab(false);
        const ganchos = (fixas, dsc) => ({
          didParseCell: (d) => {
            // (03/12/2026) as colunas para escrever num tom diferente do cabeçalho claro
            if (d.section === 'head' && d.column.index >= fixas) d.cell.styles.fillColor = [226, 232, 240];
            if (d.section !== 'body' || !d.row.raw || !d.row.raw._o) return;
            const o = d.row.raw._o;
            if (d.column.dataKey === 'sit' && SIT_COR[o.sit]) { d.cell.styles.fillColor = SIT_COR[o.sit][0]; d.cell.styles.textColor = SIT_COR[o.sit][1]; d.cell.styles.fontStyle = 'bold'; }
            if (d.column.dataKey === 'dias' && o.sit !== 'F' && o.dias > 90) { d.cell.styles.textColor = [180, 35, 24]; d.cell.styles.fontStyle = 'bold'; }
            dsc.parse(d);
          },
          didDrawCell: (d) => {
            if (d.section === 'body' && d.row.raw && d.row.raw._o && d.column.dataKey === 'ok') {
              doc.setDrawColor(71, 85, 105); doc.setLineWidth(0.35);
              doc.rect(d.cell.x + d.cell.width / 2 - 2.2, d.cell.y + (d.cell.height - 4.4) / 2, 4.4, 4.4);
            }
            dsc.draw(d);
          },
          didDrawPage: () => { if (doc.getCurrentPageInfo().pageNumber > inicio) cab(true); },
        });
        // (03/12/2026) o visual da folha da programação: o cabeçalho claro, a letra maior, as linhas alternadas
        const comum = { theme: 'grid', margin: { top: 14, left: M, right: M, bottom: 12 }, rowPageBreak: 'avoid',
          styles: { font: 'helvetica', fontSize: 8.3, cellPadding: 1.7, lineColor: [215, 220, 228], lineWidth: 0.12, textColor: TINTA, valign: 'middle', overflow: 'linebreak' },
          headStyles: { fillColor: [241, 243, 247], textColor: TINTA, fontStyle: 'bold', fontSize: 8, valign: 'middle' }, alternateRowStyles: { fillColor: [248, 249, 251] } };
        const grupo = (rot, n, cols) => ({ os: { content: pdfTxt(`${rot} · ${nf.format(n)}`), colSpan: cols.length,
          styles: { fillColor: FAIXA_PDF.fundo, textColor: FAIXA_PDF.tinta, fontStyle: 'bold', fontSize: 8.8, cellPadding: { top: 2, bottom: 2, left: 2.2, right: 2.2 } } } });
        let y = t + 15;
        // as para fechar
        if (fl.lib.length + fl.pend.length) {
          const cols = [{ dataKey: 'os', header: 'OS' }, { dataKey: 'serv', header: 'Serviço e descrição da OS' }, { dataKey: 'sit', header: 'Situação' }, { dataKey: 'ab', header: 'Aberta' },
            { dataKey: 'dias', header: 'Dias' }, { dataKey: 'prog', header: 'Program.' }, { dataKey: 'quem', header: 'Quem fecha' },
            ...(mao ? [{ dataKey: 'p1', header: 'Programar p/' }, { dataKey: 'p2', header: 'Executante' }, { dataKey: 'ok', header: 'Feita' }, { dataKey: 'p3', header: 'Observação' }] : [])];
          // (16/12/2026) a Situação e as datas com a largura delas: "Aguardando" e "21/09/26" quebravam no meio (e o título "Program.")
          const larg = mao ? { os: 13, serv: 65, sit: 22, ab: 16.5, dias: 10, prog: 16.5, quem: 32, p1: 22, p2: 30, ok: 10, p3: 40 } : { os: 14, serv: 145, sit: 22, ab: 16.5, dias: 11, prog: 16.5, quem: 52 };
          const linha = (o) => ({ _o: o, _desc: descPDF(o, mao ? 150 : 200), os: o.os, serv: pdfTxt(o.servico),
            sit: o.sit === 'A' ? 'Liberada' : 'Aguardando', ab: dma(o.abertura), dias: o.dias == null ? '' : String(o.dias),
            prog: o.progEm && o.progEm !== o.abertura ? dma(o.progEm) : '', quem: pdfTxt(quemPDF(o)), p1: '', p2: '', ok: '', p3: '' });
          const corpo = [];
          const dois = fl.lib.length && fl.pend.length;
          if (fl.lib.length) { if (dois) corpo.push(grupo('Liberadas para execução', fl.lib.length, cols)); corpo.push(...fl.lib.map(linha)); }
          if (fl.pend.length) { if (dois) corpo.push(grupo('Não liberadas', fl.pend.length, cols)); corpo.push(...fl.pend.map(linha)); }
          doc.autoTable({ ...comum, ...ganchos(7, ganchosDesc(doc, larg.serv, () => FRACO, 7.4)), startY: y, columns: cols, body: corpo,
            columnStyles: Object.fromEntries(Object.entries(larg).map(([k, w]) => [k, { cellWidth: w, ...(k === 'dias' ? { halign: 'right' } : {}), ...(mao && ['p1', 'p2', 'ok', 'p3'].includes(k) ? { minCellHeight: 8 } : {}) }])) });
          y = doc.lastAutoTable.finalY + 6;
        }
        // as fechadas nos últimos dias: para conferir o fechamento
        if (fl.fech.length) {
          if (y > H - 30) { doc.addPage(); cab(true); y = 14; }
          const cols = [{ dataKey: 'os', header: 'OS' }, { dataKey: 'serv', header: 'Serviço e descrição da OS' }, { dataKey: 'fim', header: 'Encerrada' }, { dataKey: 'dias', header: 'Levou (dias)' },
            { dataKey: 'quem', header: 'Quem fechou' }, { dataKey: 'h', header: 'Horas apontadas' }, ...(mao ? [{ dataKey: 'ok', header: 'Conferida' }, { dataKey: 'p3', header: 'Observação' }] : [])];
          const larg = mao ? { os: 13, serv: 110, fim: 18, dias: 16, quem: 50, h: 18, ok: 14, p3: 38 } : { os: 14, serv: 150, fim: 20, dias: 18, quem: 55, h: 20 };
          const corpo = [grupo(`Encerradas nos últimos ${FOLHA.fech} dias`, fl.fech.length, cols), ...fl.fech.map((o) => ({ _o: o, _desc: descPDF(o, mao ? 180 : 200), os: o.os, serv: pdfTxt(o.servico),
            fim: dma(o.fim), dias: o.dias == null ? '' : String(o.dias), quem: pdfTxt(quemPDF(o)), h: o.horas ? nh.format(o.horas) + ' h' : '-', ok: '', p3: '' }))];
          doc.autoTable({ ...comum, ...ganchos(6, ganchosDesc(doc, larg.serv, () => FRACO, 7.4)), startY: y, columns: cols, body: corpo,
            columnStyles: Object.fromEntries(Object.entries(larg).map(([k, w]) => [k, { cellWidth: w, ...(['dias', 'h'].includes(k) ? { halign: 'right' } : {}) }])) });
          y = doc.lastAutoTable.finalY + 6;
        }
        yFim = y - 6;
      });
      // o rodapé: de quando são os dados e a página
      const n = doc.getNumberOfPages();
      for (let p = 1; p <= n; p++) {
        doc.setPage(p);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120, 128, 140);
        doc.text(pdfTxt(`Makro · Carteira de OS · Protheus de ${br(D.base)} (STJ e STL) · confira no Protheus antes de encerrar`), M, H - 6);
        doc.text(`página ${p} de ${n}`, W - M, H - 6, { align: 'right' });
      }
      const blob = doc.output('blob');
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `carteira-${lista.length === 1 ? slug(lista[0].f) : lista.length + '-frotas'}-${D.base}.pdf`, data: blob });
      aviso.textContent = `PDF salvo · ${plural(n, 'página', 'páginas')}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }

  // a folha de conferência (19/11/2026): uma tabela só, frota a frota, com o cabeçalho de colunas em cada página
  const quemHorasPDF = (o) => (o.grupo === 'T' ? 'Terceirizada' + (o.espTxt ? '\n' + o.espTxt : '') : o.grupo === 'S' ? 'Sem executante'
    : o.pessoas.map((q) => nomePDF(q.nome) + (q.h || q.hp ? ` (${nh.format(q.h)}/${nh.format(q.hp)} h)` : '') + (aponta(q.nome) ? '' : ' - não aponta')).join('\n'));
  const linhaConf = ({ o, s }) => ({ _o: o, _s: s,
    os: pdfTxt(o.os + '\n' + o.filial + (o.tipo === 'Preventiva' ? '\nPreventiva' : '')),
    serv: pdfTxt([`${o.servCod ? o.servCod + ' · ' : ''}${o.servico}`, o.cat && o.cat !== 'Sem categoria' ? o.cat : '',
      o.obs ? o.obs.slice(0, 320) + (o.obs.length > 320 ? '...' : '') : ''].filter(Boolean).join('\n')),
    sit: pdfTxt((o.sit === 'A' ? 'Liberada' : 'Aguardando') + (o.liberada ? '\nlib. ' + dma(o.liberada) : '')),
    ab: pdfTxt(dma(o.abertura) + (o.dias != null ? `\n${o.dias} dias` : '')),
    datas: pdfTxt([o.progEm && o.progEm !== o.abertura ? 'Prog. ' + dma(o.progEm) : '', o.prev ? 'Prev. STL ' + dma(o.prev) : '', o.inicioMan ? 'Início ' + dma(o.inicioMan) : '',
      o.fimReal ? 'Fim real ' + dma(o.fimReal) : ''].filter(Boolean).join('\n') || '-'),
    quem: pdfTxt(quemHorasPDF(o)),
    outros: pdfTxt([o.contador ? 'Cont. ' + o.contador : '', o.ccusto ? 'CC ' + o.ccusto : ''].filter(Boolean).join('\n') || '-'),
    sinais: pdfTxt(s.map((q) => q.t).join('\n') || '-'), feita: '', canc: '', manter: '', nota: '' });
  async function gerarPDFConferencia(lista, botao, aviso) {
    botao.disabled = true;
    aviso.textContent = 'Montando o PDF…';
    try {
      const JsPDF = await libPDF();
      const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10;
      const agora = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      const TINTA = [17, 24, 39], FRACO = [75, 85, 99];
      const SIT_COR = { A: [[231, 239, 255], [29, 78, 216]], P: [[255, 244, 214], [146, 64, 14]] };
      const nOS = d3.sum(lista, (x) => x.n.os), nPrev = d3.sum(lista, (x) => x.n.prev);
      const cabPag = () => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...TINTA);
        doc.text('Carteira para conferência e limpeza', M, 8.5);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...FRACO);
        doc.text(pdfTxt(`Protheus de ${br(D.base)} · impressa em ${agora} · ${plural(nOS, 'OS', 'OS')}${maisPrev(nPrev)} em ${plural(lista.length, 'frota', 'frotas')}`), M + 70, 8.5);
        doc.text('Conferido por: ____________________   Data: ___/___/______', W - M, 8.5, { align: 'right' });
        // na primeira página, o que cada caixa quer dizer
        if (doc.getCurrentPageInfo().pageNumber === 1) {
          doc.setFontSize(7.4);
          doc.text(pdfTxt('Feita: o serviço já foi feito, encerrar no Protheus · Cancelar: a OS não precisa existir (repetida, não procede) · Manter: segue na carteira · ' +
            'Sinais em verde: fim real, horas apontadas ou início lançado na STJ e na STL (provável serviço feito)'), M, 13.2);
        }
      };
      const cols = [{ dataKey: 'os', header: 'OS' }, { dataKey: 'serv', header: 'Serviço, categoria e observação' }, { dataKey: 'sit', header: 'Situação' },
        { dataKey: 'ab', header: 'Aberta' }, { dataKey: 'datas', header: 'Datas' }, { dataKey: 'quem', header: 'Quem (horas apont./prev.)' }, { dataKey: 'outros', header: 'Contador e C. custo' },
        { dataKey: 'sinais', header: 'Sinais' }, { dataKey: 'feita', header: 'Feita' }, { dataKey: 'canc', header: 'Cancelar' }, { dataKey: 'manter', header: 'Manter' },
        { dataKey: 'nota', header: 'Anotação' }];
      const larg = { os: 14, serv: 62, sit: 18, ab: 16, datas: 27, quem: 36, outros: 18, sinais: 32, feita: 11, canc: 13, manter: 11, nota: 19 };
      const CAIXAS = new Set(['feita', 'canc', 'manter']);
      // (03/12/2026) a frota numa faixa, como as faixas da folha da programação; clara desde 16/12/2026 (FAIXA_PDF)
      const cabFrota = (fl) => ({ os: { content: pdfTxt(`${fl.f}${fl.equip ? ' · ' + fl.equip : ''}   ${contaFrota(fl)}`), colSpan: cols.length,
        styles: { fillColor: FAIXA_PDF.fundo, textColor: FAIXA_PDF.tinta, fontStyle: 'bold', fontSize: 8.6, cellPadding: { top: 2, bottom: 2, left: 2, right: 2 } } } });
      const tabela = (corpo, startY) => doc.autoTable({ theme: 'grid', startY, margin: { top: 13, left: M, right: M, bottom: 11 }, columns: cols, body: corpo, showHead: 'everyPage',
        rowPageBreak: 'avoid', styles: { font: 'helvetica', fontSize: 7.1, cellPadding: 1.3, lineColor: [215, 220, 228], lineWidth: 0.12, textColor: TINTA, valign: 'top', overflow: 'linebreak' },
        headStyles: { fillColor: [241, 243, 247], textColor: TINTA, fontStyle: 'bold', fontSize: 7, valign: 'middle' }, alternateRowStyles: { fillColor: [248, 249, 251] },
        columnStyles: Object.fromEntries(Object.entries(larg).map(([k, w]) => [k, { cellWidth: w, ...(CAIXAS.has(k) ? { halign: 'center' } : {}) }])),
        didParseCell: (d) => {
          if (d.section === 'head' && CAIXAS.has(d.column.dataKey)) d.cell.styles.fillColor = [226, 232, 240];
          if (d.section !== 'body' || !d.row.raw || !d.row.raw._o) return;
          const o = d.row.raw._o, k = d.column.dataKey;
          if (k === 'sit' && SIT_COR[o.sit]) { d.cell.styles.fillColor = SIT_COR[o.sit][0]; d.cell.styles.textColor = SIT_COR[o.sit][1]; d.cell.styles.fontStyle = 'bold'; }
          if (k === 'ab' && o.dias > 90) { d.cell.styles.textColor = [180, 35, 24]; d.cell.styles.fontStyle = 'bold'; }
          if (k === 'sinais' && d.row.raw._s.some((q) => q.forte)) { d.cell.styles.textColor = [22, 101, 52]; d.cell.styles.fontStyle = 'bold'; }
        },
        didDrawCell: (d) => {
          if (d.section === 'body' && d.row.raw && d.row.raw._o && CAIXAS.has(d.column.dataKey)) {
            doc.setDrawColor(71, 85, 105); doc.setLineWidth(0.35);
            doc.rect(d.cell.x + d.cell.width / 2 - 2.1, d.cell.y + 1.6, 4.2, 4.2);
          }
        },
        didDrawPage: cabPag });
      if (FOLHA.novaPag) lista.forEach((fl, i) => { if (i) doc.addPage(); tabela([cabFrota(fl), ...fl.l.map(linhaConf)], i ? 13 : 16); });
      else tabela(lista.flatMap((fl) => [cabFrota(fl), ...fl.l.map(linhaConf)]), 16);
      // o resumo por frota, para a reunião da limpeza: quantas de cada uma e onde anotar o que saiu
      let y = doc.lastAutoTable.finalY + 8;
      if (y > H - 40) { doc.addPage(); cabPag(); y = 16; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...TINTA);
      doc.text('Resumo por frota', M, y);
      const soma = (k) => d3.sum(lista, (x) => x.n[k]);
      doc.autoTable({ theme: 'grid', startY: y + 2.5, margin: { top: 13, left: M, right: M, bottom: 11 }, showHead: 'everyPage', rowPageBreak: 'avoid',
        styles: { font: 'helvetica', fontSize: 7.6, cellPadding: 1.4, lineColor: [215, 220, 228], lineWidth: 0.12, textColor: TINTA },
        headStyles: { fillColor: [241, 243, 247], textColor: TINTA, fontStyle: 'bold', fontSize: 7.4 }, alternateRowStyles: { fillColor: [248, 249, 251] },
        head: [['Frota', 'Equipamento', 'OS na lista', 'Liberadas', 'Aguardando', 'Preventivas', 'Com sinal de feita', 'Repetidas', 'Mais de 90 dias', 'Encerradas', 'Canceladas', 'Mantidas']],
        body: [...lista.map((fl) => [fl.f, pdfTxt(fl.equip), fl.n.os, fl.n.lib, fl.n.pend, fl.n.prev, fl.n.forte, fl.n.rep, fl.n.v90, '', '', '']),
          [{ content: 'Total', styles: { fontStyle: 'bold' } }, '', nOS, soma('lib'), soma('pend'), soma('prev'), soma('forte'), soma('rep'), soma('v90'), '', '', '']],
        columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 52 }, 9: { cellWidth: 22 }, 10: { cellWidth: 22 }, 11: { cellWidth: 22 } },
        didDrawPage: cabPag });
      const n = doc.getNumberOfPages();
      for (let p = 1; p <= n; p++) {
        doc.setPage(p);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120, 128, 140);
        doc.text(pdfTxt(`Makro · Carteira para conferência · Protheus de ${br(D.base)} (STJ e STL) · confira no Protheus antes de encerrar ou cancelar`), M, H - 5.5);
        doc.text(`página ${p} de ${n}`, W - M, H - 5.5, { align: 'right' });
      }
      const blob = doc.output('blob');
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `carteira-conferencia-${lista.length === 1 ? slug(lista[0].f) : lista.length + '-frotas'}-${D.base}.pdf`, data: blob });
      aviso.textContent = `PDF salvo · ${plural(n, 'página', 'páginas')} · ${plural(nOS, 'OS', 'OS')}${maisPrev(nPrev)}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }
  /** A mesma lista da conferência em CSV (abre no Excel), com as colunas para marcar. Sem o CPF de quem abriu. */
  async function baixarCSVConferencia(lista, botao, aviso) {
    botao.disabled = true;
    try {
      const hv = (v) => (v ? String(v).replace('.', ',') : '');
      const linhas = [['Frota', 'Equipamento', 'OS', 'Filial', 'Tipo', 'Código do serviço', 'Serviço', 'Categoria', 'Situação', 'Aberta em', 'Dias', 'Liberada em',
        'Programada para', 'Prevista na STL', 'Início da manutenção', 'Fim real', 'Quem fecha', 'Executantes', 'Horas previstas', 'Horas apontadas', 'Especialidade prevista',
        'Contador', 'Centro de custo', 'Observação', 'Sinais', 'Feita (encerrar)', 'Cancelar', 'Manter', 'Anotação'],
        ...lista.flatMap((fl) => fl.l.map(({ o, s }) => [o.frota, fl.equip, o.os, o.filial, o.tipo, o.servCod, o.servico, o.cat, SIT[o.sit], br(o.abertura), o.dias ?? '', br(o.liberada),
          br(IND.progEmReal(o)), br(o.prev), br(o.inicioMan), br(o.fimReal), GRUPO[o.grupo], o.quemTxt, hv(o.hPrev), hv(o.horas), o.espTxt, o.contador, o.ccusto, o.obs,
          s.map((q) => q.t).join(' · '), '', '', '', '']))];
      const blob = new Blob(['﻿' + linhas.map((l) => l.map(celulaCSV).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: `carteira-conferencia-${lista.length === 1 ? slug(lista[0].f) : lista.length + '-frotas'}-${D.base}.csv`, data: blob });
      const nC = d3.sum(lista, (x) => x.n.os);
      aviso.textContent = `Lista salva · ${plural(nC, 'OS', 'OS')}${maisPrev(linhas.length - 1 - nC)}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }

  // ── a programação da semana para imprimir (02/12/2026, pedido do Mateus: "quero poder imprimir a programação de OS da semana") ──
  // As OS são as mesmas da conta da Programação (IND.programacaoDoPeriodo: com a data na semana e executante; à parte, as
  // com data e ninguém na STL; na semana congelada, as guardadas nela), executante por executante, com a caixa para
  // marcar a feita e espaço para a observação. As preventivas vão à parte, sem contar nas OS. Valem os filtros da barra,
  // menos situação e período; o "Todas / Com executante / Sem executante" da aba, não (a folha separa as duas).
  // (03/12/2026, pedido do Mateus: "por enquanto não quero que divida as atividades diariamente; quero mostrar o que temos
  // para a semana e para cada executante") a folha é a da semana, executante por executante, sem o dia. A folha dia a dia
  // (com o resumo por executante dela) fica no código, desligada: com a programação marcando o dia de cada serviço, é ligar.
  const FOLHA_DIA_A_DIA = false;
  const IMP_PROG = { por: FOLHA_DIA_A_DIA ? 'dia' : 'exec', feitas: true, sem: true, prev: true, novaPag: false, resumo: false };
  const hojeDeVerdade = () => { const d = new Date(); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };
  function botaoProgSemana(qual = '') {
    const b = el('button', { type: 'button', class: 'botao mini imp-prog', hidden: true, title: 'A programação da semana em PDF para imprimir: dia a dia ou por executante, com a caixa para marcar a feita',
      on: { click: () => abrirProgSemana(qual) } });
    b.innerHTML = ICONE_IMPRIMIR + '<span>Imprimir a semana</span>';
    downloadsP.then((d) => { if (d) b.hidden = false; });
    return b;
  }
  /** As semanas que dá para imprimir: a passada, esta (a de hoje, ou a do export se ele for mais novo), a próxima e,
   *  se for outra, a semana escolhida na barra. */
  function semanasDaFolha() {
    const hoje = hojeDeVerdade(), seg = segundaIso(hoje > D.base ? hoje : D.base);
    const ops = [['passada', 'Semana passada', -7], ['atual', 'Esta semana', 0], ['prox', 'Próxima semana', 7]].map(([k, rot, n]) => ({ k, rot, de: iso(t(seg) + n * DIA) }));
    const sel = periodoSel();
    if (ehSemana(sel) && !ops.some((q) => q.de === sel.de)) ops.push({ k: 'barra', rot: 'A semana escolhida na barra', de: sel.de });
    return ops.map((q) => ({ ...q, ate: iso(t(q.de) + 6 * DIA), sem: semanaISO(t(q.de)) }));
  }
  const folhaDaSemana = (w, corr, prev) => ({ ...w, congelada: IND.semanaCongelada(w, IC),
    C: IND.programacaoDoPeriodo(corr, { de: w.de, ate: w.ate, ic: IC }), P: IND.programacaoDoPeriodo(prev, { de: w.de, ate: w.ate, ic: IC }) });
  const ordemFolha = (a, b) => a.dia.localeCompare(b.dia) || (a.o.tipo === b.o.tipo ? 0 : a.o.tipo === 'Corretiva' ? -1 : 1) ||
    PT_NUM(a.o.frota, b.o.frota) || PT_NUM(a.o.os, b.o.os);
  /** O que vai na folha, pelas opções: as programadas (corretivas), as preventivas à parte e as com data e sem executante. */
  function conteudoFolha(f) {
    const usar = (l) => (IMP_PROG.feitas ? l : l.filter((x) => x.estado === 'aberta'));
    return { prog: usar(f.C.prog), prev: IMP_PROG.prev ? usar(f.P.prog) : [], sem: IMP_PROG.sem ? usar([...f.C.sem, ...(IMP_PROG.prev ? f.P.sem : [])]).sort(ordemFolha) : [] };
  }
  /** Quem faz cada OS da folha: as pessoas da equipe na STL, cada uma no dia dela (a previsão dela, se cai na semana e
   *  programa — fora da semana congelada); sem ninguém da equipe, a terceirizada (a mesma regra do "Por executante"). */
  const quemDaFolha = (x, f) => (x.o.pessoas.length ? x.o.pessoas.map((q) => ({ nome: q.nome, q,
    dia: !f.congelada && q.prev >= f.de && q.prev <= f.ate && IND.programaAOS(x.o, q.prev) ? q.prev : x.dia })) : [{ nome: GRUPO[x.o.grupo], q: null, dia: x.dia }]);
  const txtProg = (l) => (l.length ? `${plural(l.length, 'OS programada', 'OS programadas')} em ${plural(new Set(l.map((x) => x.o.frota)).size, 'frota', 'frotas')}`
    : 'nenhuma OS programada com executante');
  /** "3 OS", "3 OS + 1 preventiva à parte" ou "1 preventiva": a preventiva não conta nas OS (25/11/2026). */
  const contaFolha = (l) => { const p = l.filter((x) => x.o.tipo === 'Preventiva').length, c = l.length - p;
    return !c && p ? plural(p, 'preventiva', 'preventivas') : plural(c, 'OS', 'OS') + maisPrev(p); };
  const txtSem = (sem) => (sem.length ? ` · sem executante definido: ${contaFolha(sem)}` : '');
  const nExecutantes = (l, f) => new Set(l.flatMap((x) => quemDaFolha(x, f).map((p) => p.nome))).size;
  const diaDaSemana = (d, nomes) => (d ? nomes[new Date(t(d)).getUTCDay()] || '' : '');
  const diaCurto = (d) => (d ? `${diaDaSemana(d, DIAS_SEM)} ${dm(d)}` : 'sem dia');
  const sitFolha = (x) => (x.estado === 'aberta' ? (x.o.sit === 'A' ? 'Liberada' : x.o.sit === 'P' ? 'Não liberada' : SIT[x.o.sit] || '')
    : (x.o.sit === 'F' ? 'Encerrada ' : 'Feita ') + dm(x.fim) + (x.estado === 'depois' ? '\ndepois da semana' : x.o.sit === 'F' ? '' : '\nfalta encerrar'));
  function abrirProgSemana(qual = '') {
    voltaFoco = focado();
    const corr = recorte({ sem: 'sit' }).todas, prevL = recorte({ sem: 'sit', lista: OS_PREV }).todas;
    const semanas = semanasDaFolha().map((w) => folhaDaSemana(w, corr, prevL));
    const sel = periodoSel(), daBarra = ehSemana(sel) ? semanas.find((w) => w.de === sel.de) : null;
    let f = semanas.find((w) => w.k === qual) || daBarra || semanas.find((w) => w.k === 'atual');
    const resumo = el('p', { class: 'folha-resumo' }), nota = el('p', { class: 'nota folha-cong' });
    const aviso = el('span', { class: 'aviso-img', 'aria-live': 'polite' });
    const baixar = el('button', { type: 'button', class: 'botao prim' });
    baixar.innerHTML = ICONE_BAIXAR + '<span>Baixar o PDF</span>';
    const baixarXls = el('button', { type: 'button', class: 'botao', title: 'A mesma lista para o Excel, uma linha por OS' });
    baixarXls.innerHTML = ICONE_BAIXAR + '<span>Baixar a lista (Excel)</span>';
    const conta = { feitas: el('span', { class: 'n' }), sem: el('span', { class: 'n' }), prev: el('span', { class: 'n' }) };
    const marca = (k, rot, sub) => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = !!IMP_PROG[k];
      cb.addEventListener('change', () => { IMP_PROG[k] = cb.checked; atualizar(); });
      return el('label', { class: 'folha-op' }, cb, el('span', {}, rot, el('small', { text: sub })), conta[k] || null);
    };
    const radio = (nome, marcado, rot, sub, n, fazer) => {
      const r = el('input', { type: 'radio', name: nome });
      r.checked = marcado;
      r.addEventListener('change', fazer);
      return el('label', { class: 'folha-op' }, r, el('span', {}, rot, el('small', { text: sub })), n == null ? null : el('span', { class: 'n', text: nf.format(n) }));
    };
    const novaPag = marca('novaPag', 'Uma página para cada executante', 'para entregar a folha de cada um; desmarcado, todos numa folha corrida');
    const resumoExec = marca('resumo', 'Resumo por executante no fim', 'para o PCM: quantos serviços e horas previstas de cada um, dia a dia');
    const atualizar = () => {
      novaPag.hidden = IMP_PROG.por !== 'exec';
      resumoExec.hidden = !FOLHA_DIA_A_DIA || IMP_PROG.por !== 'dia';
      conta.feitas.textContent = nf.format(f.C.prog.filter((x) => x.estado !== 'aberta').length);
      conta.sem.textContent = nf.format(f.C.sem.length);
      conta.prev.textContent = nf.format(f.P.prog.length + (IMP_PROG.sem ? f.P.sem.length : 0));
      nota.hidden = !f.congelada;
      nota.textContent = f.congelada ? `Semana fechada e congelada: as programadas são as da atualização de ${br(f.congelada.base)}; a situação e o executante são os de hoje.` : '';
      const { prog, prev, sem } = conteudoFolha(f);
      const nFeitas = prog.filter((x) => x.estado === 'feita').length, foraFeitas = IMP_PROG.feitas ? 0 : f.C.prog.length - prog.length;
      const tem = prog.length + prev.length + sem.length > 0;
      resumo.replaceChildren(tem ? el('span', {}, 'Vai sair: ', el('b', { text: `semana ${f.sem} · ${dm(f.de)} a ${dm(f.ate)}` }),
        (FOLHA_DIA_A_DIA ? ` · ${IMP_PROG.por === 'dia' ? 'dia a dia' : 'por executante'}` : '') + ` · ${txtProg(prog)}` +
        (prog.length + prev.length ? `, para ${plural(nExecutantes([...prog, ...prev], f), 'executante', 'executantes')}` : '') +
        (nFeitas ? ` (${nf.format(nFeitas)} já ${nFeitas === 1 ? 'executada' : 'executadas'})` : '') +
        maisPrev(prev.length) + txtSem(sem) +
        (foraFeitas ? ` · ${plural(foraFeitas, 'já terminada fica', 'já terminadas ficam')} de fora` : '') + '.')
        : `Nada programado na semana ${f.sem} (${dm(f.de)} a ${dm(f.ate)}) com estas opções e os filtros da barra.`);
      baixar.disabled = baixarXls.disabled = !tem;
    };
    const filtros = filtrosTxt('sit');
    mostrarDetalhe(
      cabDetalhe(el('p', { class: 'det-id', text: 'PDF · A4 deitado' }), 'Imprimir a programação da semana'),
      el('p', { class: 'nota', text: `Protheus de ${br(D.base)} · ${filtros ? 'com os filtros: ' + filtros : 'todas as frotas da lista do PCM'} (a situação e o período da barra não valem aqui)` }),
      el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'Semana' }),
        ...semanas.map((w) => radio('prog-semana', w === f, w.rot, `semana ${w.sem} · ${dm(w.de)} a ${dm(w.ate)}${w.congelada ? ' · congelada' : ''}`, w.C.prog.length,
          () => { f = w; atualizar(); }))),
      nota,
      ...(FOLHA_DIA_A_DIA ? [el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'Organizar' }),
        radio('prog-por', IMP_PROG.por === 'dia', 'Dia a dia', 'cada dia com as frotas e os serviços dela, e quem faz cada um', null, () => { IMP_PROG.por = 'dia'; atualizar(); }),
        radio('prog-por', IMP_PROG.por === 'exec', 'Por executante', 'os serviços de cada um na semana', null, () => { IMP_PROG.por = 'exec'; atualizar(); }))] : []),
      el('fieldset', { class: 'folha-grupo' }, el('legend', { text: 'O que entra' }),
        marca('feitas', 'As já executadas', 'vêm com o quadrado marcado; desmarque para só as que faltam'),
        marca('sem', 'Com data e sem executante', 'no fim, para escrever quem faz: não contam como programadas'),
        marca('prev', 'Preventivas', 'marcadas, contadas à parte'),
        novaPag, resumoExec),
      resumo,
      el('div', { class: 'folha-acoes' }, baixar, baixarXls, aviso));
    atualizar();
    baixar.addEventListener('click', () => gerarPDFProg(f, baixar, aviso));
    baixarXls.addEventListener('click', () => baixarCSVProg(f, baixarXls, aviso));
  }
  const nomeFolhaProg = (f, ext) => `programacao-semana-${f.sem}-${f.de}${FOLHA_DIA_A_DIA && IMP_PROG.por === 'exec' && ext === 'pdf' ? '-por-executante' : ''}.${ext}`;
  // (03/12/2026, pedido do Mateus: "informação demais", a folha é para a leitura dos funcionários) a folha simples: cada dia
  // numa faixa, cada frota com os serviços dela, quem faz, a OS, o quadrado para marcar e a observação para escrever. A
  // situação, as horas previstas, a filial, o código e a observação da OS ficam na lista do Excel; o resumo por
  // executante, para o PCM, é opção (desmarcada). (08/12/2026, pedido do Mateus: "os PDFs ficaram simples demais; quero
  // a descrição da OS como antes") a descrição da OS (a observação do Protheus, já sem documento nem telefone) voltou,
  // embaixo do serviço, em letra menor; a situação, as horas e o código continuam só no Excel.
  const DIA_INTEIRO = ['DOMINGO', 'SEGUNDA-FEIRA', 'TERÇA-FEIRA', 'QUARTA-FEIRA', 'QUINTA-FEIRA', 'SEXTA-FEIRA', 'SÁBADO'];
  /** "3 serviços", "3 serviços + 1 preventiva" ou "1 preventiva": a preventiva conta à parte (25/11/2026). */
  const contaServ = (l) => { const p = l.filter((x) => x.o.tipo === 'Preventiva').length, c = l.length - p;
    return [c ? plural(c, 'serviço', 'serviços') : '', p ? plural(p, 'preventiva', 'preventivas') : ''].filter(Boolean).join(' + '); };
  async function gerarPDFProg(f, botao, aviso) {
    botao.disabled = true;
    aviso.textContent = 'Montando o PDF…';
    try {
      const JsPDF = await libPDF();
      const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10;
      const TINTA = [17, 24, 39], FRACO = [90, 98, 112], LINHA = [203, 208, 216], ZEBRA = [247, 248, 250];
      const APAGADO = [120, 128, 140], VERDE = [22, 101, 52], VERMELHO = [185, 28, 28];
      const { prog, prev, sem } = conteudoFolha(f);
      const porExec = IMP_PROG.por === 'exec', filtros = filtrosTxt('sit');
      const titulo = `Programação da semana ${f.sem} · ${dm(f.de)} a ${br(f.ate)}`;
      const semC = sem.filter((x) => x.o.tipo !== 'Preventiva').length, nPrev = prev.length + sem.length - semC;
      const nFeitas = prog.filter((x) => x.estado === 'feita').length;
      const total = (prog.length ? `${plural(prog.length, 'serviço programado', 'serviços programados')} em ${plural(new Set(prog.map((x) => x.o.frota)).size, 'frota', 'frotas')}`
        : 'Nenhum serviço programado com executante') + (prog.length + prev.length ? `, para ${plural(nExecutantes([...prog, ...prev], f), 'executante', 'executantes')}` : '') +
        (nFeitas ? ` · ${plural(nFeitas, 'já feito', 'já feitos')}` : '') +
        (semC ? ` · ${plural(semC, 'sem executante definido', 'sem executante definido')}` : '') + (nPrev ? ` · + ${plural(nPrev, 'preventiva', 'preventivas')}` : '');
      // o cabeçalho: na primeira página, inteiro (o que não cabe numa linha é cortado); nas outras, só o título
      const umaLinha = (txt, larg) => { const l = doc.splitTextToSize(pdfTxt(txt), larg); return l.length > 1 ? l[0].replace(/\s*\S*$/, '') + '...' : l[0] || ''; };
      let y0 = 0;
      const cabeca = () => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...TINTA);
        doc.text(pdfTxt(titulo), M, 15);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5);
        doc.text(umaLinha(total, W - 2 * M - 75), M, 22);
        doc.setFontSize(8.5); doc.setTextColor(...FRACO);
        doc.text(umaLinha([`Atualizada com o Protheus em ${br(D.base)}`, `impressa em ${new Date().toLocaleDateString('pt-BR')}`, FOLHA_DIA_A_DIA && porExec ? 'por executante' : '',
          filtros ? 'filtro: ' + filtros : ''].filter(Boolean).join(' · '), W - 2 * M - 75), M, 27);
        doc.text('Conferido por: ________________________', W - M, 15, { align: 'right' });
        doc.text('Data: ____/____/________', W - M, 22, { align: 'right' });
        doc.setFontSize(9); doc.setTextColor(...TINTA);
        doc.text(pdfTxt('Marque o quadrado quando terminar o serviço. Na Observação, anote o que faltou (peça, ferramenta ou outro motivo).'), M, 33);
        y0 = 36.5;
        if (f.congelada) {
          doc.setFontSize(8); doc.setTextColor(...FRACO);
          doc.text(umaLinha(`Semana já fechada: os serviços que estavam programados na atualização de ${br(f.congelada.base)}.`, W - 2 * M), M, 37.5);
          y0 = 40.5;
        }
      };
      // nas outras páginas, o título e, se a página começa no meio de um dia (ou de uma pessoa), de qual ele é
      const cabCont = (prox) => {
        if (doc.getCurrentPageInfo().pageNumber === 1) return;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...TINTA);
        doc.text(pdfTxt(titulo + (FOLHA_DIA_A_DIA && porExec ? ' · por executante' : '')), M, 9);
        if (prox && !prox._bandas && prox._ctx) {
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...FRACO);
          doc.text(pdfTxt('continuação: ' + prox._ctx), W - M, 9, { align: 'right' });
        }
      };
      cabeca();
      // a preventiva vem marcada, sem repetir a palavra quando o serviço já começa com ela ("Preventiva 1 ano")
      const servTxt = (o) => pdfTxt((o.tipo === 'Preventiva' && !/^preventiva/i.test(o.servico) ? 'Preventiva: ' : '') + o.servico);
      const quemTxt = (o) => { const gente = o.pessoas.map((q) => nomePDF(q.nome));
        return pdfTxt(o.grupo === 'T' ? ['Terceirizada', ...gente].join('\n') : gente.length ? gente.join('\n') : 'A definir'); };
      const frotaTxt = (o) => pdfTxt(o.frota + (o.equip ? '\n' + o.equip.slice(0, 34) : ''));
      const cols = porExec
        ? [['ok', 'Feito', 15], ['frota', 'Frota', 42], ['serv', 'Serviço e descrição da OS', 132], ['os', 'OS', 22], ['obs', 'Observação', 66]]
        : [['ok', 'Feito', 15], ['serv', 'Serviço e descrição da OS', 124], ['quem', 'Executante', 50], ['os', 'OS', 20], ['obs', 'Observação', 68]];
      // a descrição da OS embaixo do serviço (ganchosDesc); na já feita, mais apagada
      const dsc = ganchosDesc(doc, cols.find(([k]) => k === 'serv')[2], (r) => (r._x.estado === 'feita' ? APAGADO : FRACO));
      // as faixas: o dia (ou a pessoa) na faixa da folha, com o fio azul à esquerda, e a frota numa mais leve. Vão por cima
      // da primeira linha do grupo, no espaço que ela reserva: a linha não se parte entre páginas, então a faixa nunca fica
      // sozinha no pé da página. (16/12/2026) claras: a faixa escura cheia pesava a folha (FAIXA_PDF)
      const BANDA = { dia: { cor: FAIXA_PDF.fundo, tinta: FAIXA_PDF.tinta, tam: 10.5, alt: 8, fio: FAIXA_PDF.tinta },
        frota: { cor: FAIXA_PDF.fundoLeve, tinta: TINTA, tam: 9.5, alt: 6.8 },
        sem: { cor: [254, 226, 226], tinta: VERMELHO, tam: 10, alt: 8 } };
      const banda = (tipo, rot) => ({ ...BANDA[tipo], rot: pdfTxt(rot) });
      const altBandas = (r) => (r._bandas ? d3.sum(r._bandas, (b) => b.alt) : 0);
      const linha = (x, zebra, extra = {}) => ({ _x: x, _z: zebra, _desc: descPDF(x.o), ok: '', serv: servTxt(x.o), quem: quemTxt(x.o), os: pdfTxt(x.o.os), obs: '', ...extra });
      let corpoAtual = [], ultimo = -1;   // a tabela sendo desenhada e a última linha dela já na folha
      const tabela = (corpo, startY) => { corpoAtual = corpo; ultimo = -1; return doc.autoTable({ theme: 'grid', startY, margin: { top: 13, left: M, right: M, bottom: 12 },
        columns: cols.map(([dataKey, header]) => ({ dataKey, header })), body: corpo, showHead: 'everyPage', rowPageBreak: 'avoid',
        styles: { font: 'helvetica', fontSize: 9.2, cellPadding: { top: 2, bottom: 2, left: 2.2, right: 2.2 }, lineColor: LINHA, lineWidth: 0.15, textColor: TINTA,
          valign: 'middle', overflow: 'linebreak' },
        headStyles: { fillColor: [241, 243, 247], textColor: TINTA, fontStyle: 'bold', fontSize: 8.6 },
        columnStyles: Object.fromEntries(cols.map(([k, , w]) => [k, { cellWidth: w, minCellHeight: 10, ...(k === 'ok' || k === 'os' ? { halign: 'center' } : {}),
          ...(k === 'frota' ? { fontStyle: 'bold' } : {}) }])),
        didParseCell: (d) => {
          if (d.section !== 'body' || !d.row.raw || !d.row.raw._x) return;
          const x = d.row.raw._x, a = altBandas(d.row.raw);
          if (a) { d.cell.styles.cellPadding = { top: 2 + a, bottom: 2, left: 2.2, right: 2.2 }; d.cell.styles.minCellHeight = 10 + a; }
          if (d.row.raw._z) d.cell.styles.fillColor = ZEBRA;
          if (x.estado === 'feita') d.cell.styles.textColor = APAGADO;
          if (d.column.dataKey === 'quem' && !x.o.pessoas.length && x.o.grupo !== 'T') { d.cell.styles.textColor = VERMELHO; d.cell.styles.fontStyle = 'bold'; }
          dsc.parse(d);
        },
        didDrawCell: (d) => {
          if (d.section !== 'body' || !d.row.raw || !d.row.raw._x) return;
          const r = d.row.raw, a = altBandas(r);
          ultimo = d.row.index;
          dsc.draw(d);
          if (d.column.dataKey === 'ok') {
            const L = 5, cx = d.cell.x + (d.cell.width - L) / 2, cy = d.cell.y + a + (d.cell.height - a - L) / 2;
            doc.setDrawColor(71, 85, 105); doc.setLineWidth(0.35);
            doc.rect(cx, cy, L, L);
            // o serviço feito dentro da semana (pelo Protheus) já vem marcado
            if (r._x.estado === 'feita') {
              doc.setDrawColor(...VERDE); doc.setLineWidth(0.6);
              doc.line(cx + 1, cy + 2.6, cx + 2.1, cy + 3.8); doc.line(cx + 2.1, cy + 3.8, cx + 4.1, cy + 1.1);
            }
          }
          // depois da última célula da linha, as faixas por cima dela, de ponta a ponta da tabela
          if (a && d.column.index === cols.length - 1) {
            let y = d.cell.y;
            for (const b of r._bandas) {
              doc.setFillColor(...b.cor); doc.setDrawColor(...LINHA); doc.setLineWidth(0.15);
              doc.rect(M, y, W - 2 * M, b.alt, 'FD');
              if (b.fio) { doc.setFillColor(...b.fio); doc.rect(M, y, 1.1, b.alt, 'F'); }
              doc.setFont('helvetica', 'bold'); doc.setFontSize(b.tam); doc.setTextColor(...b.tinta);
              doc.text(b.rot, M + 2.6, y + b.alt / 2, { baseline: 'middle' });
              y += b.alt;
            }
          }
        },
        willDrawPage: () => cabCont(corpoAtual[ultimo + 1]) }); };
      // dentro do dia, frota a frota (as corretivas primeiro, depois as preventivas, pelo número da OS)
      const ordemDia = (a, b) => a.dia.localeCompare(b.dia) || PT_NUM(a.o.frota, b.o.frota) ||
        (a.o.tipo === b.o.tipo ? 0 : a.o.tipo === 'Corretiva' ? -1 : 1) || PT_NUM(a.o.os, b.o.os);
      let fez = false;
      if (!porExec) {
        // dia a dia: as sem executante entram no dia delas, com "A definir" no lugar de quem faz
        const corpo = [];
        for (const [dia, l] of d3.groups([...prog, ...prev, ...sem].sort(ordemDia), (x) => x.dia)) {
          const rotDia = dia ? diaDaSemana(dia, DIA_INTEIRO) + ' · ' + dm(dia) : 'SEM DIA';
          d3.groups(l, (x) => x.o.frota).forEach(([frota, lf], j) => {
            const eq = lf[0].o.equip || eqDe.get(frota) || '', rotFrota = eq ? `${frota}  ·  ${eq}` : frota;
            lf.forEach((x, i) => corpo.push(linha(x, i % 2 === 1, { _ctx: `${rotDia} · ${rotFrota}`,
              ...(i ? {} : { _bandas: [...(j ? [] : [banda('dia', `${rotDia} · ${contaServ(l)}`)]), banda('frota', rotFrota)] }) })));
          });
        }
        if (corpo.length) { tabela(corpo, y0); fez = true; }
      } else {
        // por executante: cada um com os serviços dele na semana, frota a frota; a OS com duas pessoas aparece nas duas
        const porQuem = new Map();
        for (const x of [...prog, ...prev]) for (const p of quemDaFolha(x, f)) { if (!porQuem.has(p.nome)) porQuem.set(p.nome, []); porQuem.get(p.nome).push({ x, p }); }
        const fim = new Set([GRUPO.T, GRUPO.S]);
        const nomes = [...porQuem.keys()].sort((a, b) => (fim.has(a) - fim.has(b)) || PT(a, b));
        const extra = (x) => ({ frota: frotaTxt(x.o) });
        const ordemFrota = (a, b) => PT_NUM(a.o.frota, b.o.frota) || (a.o.tipo === b.o.tipo ? 0 : a.o.tipo === 'Corretiva' ? -1 : 1) ||
          PT_NUM(a.o.os, b.o.os);
        const blocos = nomes.map((nome) => {
          const l = porQuem.get(nome).sort((a, b) => ordemFrota(a.x, b.x));
          return l.map((y, i) => linha(y.x, i % 2 === 1, { ...extra(y.x), _ctx: nome,
            ...(i ? {} : { _bandas: [banda('dia', `${nome} · ${contaServ(l.map((z) => z.x))}`)] }) }));
        });
        if (sem.length) blocos.push([...sem].sort(ordemFrota).map((x, i) => linha(x, i % 2 === 1, { ...extra(x), _ctx: 'sem executante definido',
          ...(i ? {} : { _bandas: [banda('sem', `Sem executante definido · ${contaServ(sem)} · escreva quem faz`)] }) })));
        if (IMP_PROG.novaPag) blocos.forEach((b, i) => { if (i) doc.addPage(); tabela(b, i ? 13 : y0); });
        else if (blocos.length) tabela(blocos.flat(), y0);
        fez = blocos.length > 0;
      }
      // o resumo por executante, para o PCM (opção, desmarcada): os serviços de cada um na semana, dia a dia
      if (fez && !porExec && IMP_PROG.resumo && prog.length + prev.length) {
        const dias = Array.from({ length: 7 }, (_, i) => iso(t(f.de) + i * DIA));
        const carga = new Map();
        for (const x of [...prog, ...prev]) for (const p of quemDaFolha(x, f)) {
          if (!carga.has(p.nome)) carga.set(p.nome, { nome: p.nome, n: 0, h: 0, prev: 0, d: dias.map(() => 0) });
          const c = carga.get(p.nome);
          if (x.o.tipo === 'Preventiva') { c.prev++; continue; }
          c.n++; c.h += p.q ? p.q.hp : 0;
          const i = dias.indexOf(p.dia); if (i >= 0) c.d[i]++;
        }
        const fim = new Set([GRUPO.T, GRUPO.S]);
        const linhas = [...carga.values()].sort((a, b) => (fim.has(a.nome) - fim.has(b.nome)) || b.n - a.n || PT(a.nome, b.nome));
        let y = doc.lastAutoTable.finalY + 8;
        if (y > H - 40) { doc.addPage(); y = 18; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...TINTA);
        doc.text('Resumo por executante', M, y);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...FRACO);
        doc.text(pdfTxt('os serviços de cada um na semana, no dia dele; o serviço com duas pessoas conta nas duas · as preventivas, à parte'), M + 42, y);
        const vazio = (v) => (v ? nf.format(v) : '-');
        doc.autoTable({ theme: 'grid', startY: y + 2.5, margin: { top: 13, left: M, right: M, bottom: 12 }, showHead: 'everyPage', rowPageBreak: 'avoid',
          styles: { font: 'helvetica', fontSize: 8.4, cellPadding: 1.6, lineColor: LINHA, lineWidth: 0.15, textColor: TINTA, halign: 'center' },
          headStyles: { fillColor: [241, 243, 247], textColor: TINTA, fontStyle: 'bold', fontSize: 8.2, halign: 'center' },
          head: [['Executante', 'Serviços', 'Horas prev.', ...dias.map((d) => pdfTxt(diaCurto(d))), 'Preventivas']],
          body: linhas.map((c) => [{ content: pdfTxt(c.nome), styles: { halign: 'left' } }, nf.format(c.n), c.h ? nh.format(c.h) + ' h' : '-', ...c.d.map(vazio), vazio(c.prev)]),
          columnStyles: { 0: { cellWidth: 66 } }, willDrawPage: () => cabCont(null) });
      }
      const n = doc.getNumberOfPages();
      for (let p = 1; p <= n; p++) {
        doc.setPage(p);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120, 128, 140);
        doc.text(pdfTxt(`Makro · ${titulo} · atualizada com o Protheus em ${br(D.base)}`), M, H - 5.5);
        doc.text(`página ${p} de ${n}`, W - M, H - 5.5, { align: 'right' });
      }
      const blob = doc.output('blob');
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: nomeFolhaProg(f, 'pdf'), data: blob });
      aviso.textContent = `PDF salvo · ${plural(n, 'página', 'páginas')} · ${txtProg(prog)}${maisPrev(prev.length)}${txtSem(sem)}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }
  /** A mesma folha em CSV (abre no Excel): uma linha por OS, as programadas e depois as com data e sem executante. */
  async function baixarCSVProg(f, botao, aviso) {
    botao.disabled = true;
    try {
      const { prog, prev, sem } = conteudoFolha(f);
      const hv = (v) => (v ? String(v).replace('.', ',') : '');
      const pela = (x) => (f.congelada ? `Semana congelada (atualização de ${br(f.congelada.base)})` : x.daSTL ? 'Previsão da mão de obra na STL' : 'P. In. Man. (STJ)');
      const linha = (x, comExec) => [br(x.dia), diaDaSemana(x.dia, DIAS_LONGO), x.o.os, x.o.filial, x.o.tipo, x.o.frota, x.o.equip, x.o.servCod, x.o.servico, x.o.obs,
        sitFolha(x).replace('\n', ' · '), pela(x), comExec ? 'Sim' : 'Não', x.o.quemTxt, hv(x.o.hPrev), x.o.espTxt, x.estado === 'feita' ? 'Sim' : '', ''];
      const linhas = [['Dia', 'Dia da semana', 'OS', 'Filial', 'Tipo', 'Frota', 'Equipamento', 'Código do serviço', 'Serviço', 'Observação', 'Situação hoje', 'Data programada pela',
        'Com executante', 'Executantes', 'Horas previstas', 'Especialidade prevista', 'Feita', 'Anotação'],
        ...[...prog, ...prev].sort(ordemFolha).map((x) => linha(x, true)), ...sem.map((x) => linha(x, false))];
      const blob = new Blob(['﻿' + linhas.map((l) => l.map(celulaCSV).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const d = await downloadsP;
      if (!d) throw { code: 'unavailable' };
      await d.save({ filename: nomeFolhaProg(f, 'csv'), data: blob });
      aviso.textContent = `Lista salva · ${txtProg(prog)}${maisPrev(prev.length)}${txtSem(sem)}.`;
    } catch (e) { tratarErro(e, aviso); } finally { botao.disabled = false; }
  }

  // ── as tratativas de OS (26/11/2026, pedido do Mateus) ──
  // O supervisor marca a OS que precisa de uma tratativa no Protheus (reprogramar, finalizar, trocar, excluir); quem
  // atualiza o painel faz e confirma, ou recusa com a justificativa. A conta está em js/os/tratativas.js; os pedidos
  // moram na fita, e o banco confere quem pode o quê (sql/08_tratativas.sql). Sem `trat` (o banco ainda sem o 08, ou
  // quem não é do PCM), nada disto aparece. `trat`: { quem, podePedir, podeTratar, lista(), ouvir(fn), gravar(evs), novoId() }.
  const OS_POR_K = new Map(OS_TUDO.map((o) => [o.k, o]));
  const CANC_TRAT = new Set((D.canceladas || []).map((c) => IND.chaveOS(c[1], c[0])));
  let TRATS = trat ? trat.lista() : new Map();
  let formTrat = false;                 // um formulário de tratativa aberto: o que chega da fita espera ele fechar
  let tratEsperando = false;
  const marcadas = new Set();           // as OS marcadas nas listas para pedir tratativa (as chaves)
  const tratDa = (k) => TR.ordenar([...TRATS.values()].filter((t) => t.k === k));
  const pendentesDa = (k) => tratDa(k).filter((t) => t.situacao === 'pendente');
  const nPendentes = () => [...TRATS.values()].filter((t) => t.situacao === 'pendente').length;
  /** O número da OS nas listas, com a etiqueta da tratativa pendente. */
  function comTratativa(o) {
    const p = trat ? pendentesDa(o.k) : [];
    if (!p.length) return o.os;
    return el('span', { class: 'os-trat' }, o.os, el('small', { class: 'tag-trat', text: TR.ACOES[p[0].acao].rot + (p.length > 1 ? ` +${p.length - 1}` : ''),
      title: 'Tratativa pendente: ' + p.map((t) => TR.ACOES[t.acao].rot + (t.texto ? ' (' + t.texto + ')' : '')).join('; ') }));
  }
  /** A caixinha de marcar de cada OS nas listas, para pedir tratativa de várias de uma vez. `visiveis()`: as linhas à vista. */
  function colunaMarca(visiveis) {
    if (!trat || !trat.podePedir) return null;
    const todas = el('input', { type: 'checkbox', 'aria-label': 'Marcar todas as OS à vista para tratativa', title: 'Marcar todas à vista' });
    todas.addEventListener('change', () => {
      for (const o of visiveis()) { if (todas.checked) marcadas.add(o.k); else marcadas.delete(o.k); }
      raiz.querySelectorAll('.marca-os').forEach((cb) => { cb.checked = marcadas.has(cb.dataset.k); });
      pintarMarcadas();
    });
    return { k: 'marca', rot: '', fixa: true, cls: () => 'marca', cab: () => el('label', { class: 'marca-l', on: { click: (e) => e.stopPropagation() } }, todas),
      ver: (o) => {
        const cb = el('input', { type: 'checkbox', class: 'marca-os', 'data-k': o.k, 'aria-label': `Marcar a OS ${o.os} para tratativa` });
        cb.checked = marcadas.has(o.k);
        cb.addEventListener('change', () => { if (cb.checked) marcadas.add(o.k); else marcadas.delete(o.k); pintarMarcadas(); });
        return el('label', { class: 'marca-l', on: { click: (e) => e.stopPropagation(), keydown: (e) => e.stopPropagation() } }, cb);
      } };
  }
  // a barra das marcadas: fica no pé da tela enquanto houver OS marcada
  const barraMarcadas = el('div', { class: 'marca-barra', role: 'region', 'aria-label': 'OS marcadas para tratativa', hidden: true });
  raiz.append(barraMarcadas);
  function pintarMarcadas() {
    const n = [...marcadas].filter((k) => OS_POR_K.has(k)).length;
    barraMarcadas.hidden = !n || !trat || !trat.podePedir;
    if (barraMarcadas.hidden) return;
    barraMarcadas.replaceChildren(el('span', { class: 'marca-n', text: `${plural(n, 'OS marcada', 'OS marcadas')}` }),
      el('button', { type: 'button', class: 'botao prim', text: 'Pedir tratativa', on: { click: () => abrirPedido([...marcadas].map((k) => OS_POR_K.get(k)).filter(Boolean)) } }),
      el('button', { type: 'button', class: 'botao', text: 'Desmarcar', on: { click: () => { marcadas.clear(); raiz.querySelectorAll('.marca-os, .marca-l input').forEach((cb) => { cb.checked = false; }); pintarMarcadas(); } } }));
  }
  /** Grava e conta o que aconteceu, na mensagem dada. Devolve se gravou. */
  async function gravarTrat(evs, msg, botoes) {
    botoes.forEach((b) => { b.disabled = true; });
    msg.textContent = 'Gravando…';
    try {
      await trat.gravar(evs);
      TRATS = trat.lista();
      return true;
    } catch (e) {
      const m = (e && e.message) || String(e);
      msg.textContent = /row-level security|permission|42501|403/i.test(m) ? 'O banco recusou: este acesso não pode fazer isto (peça ao Mateus para conferir a liberação).'
        : /fetch|network|Failed|rede|conex/i.test(m) ? 'Sem conexão com o banco agora. Nada foi gravado: tente de novo quando tiver sinal.' : 'Não deu para gravar: ' + m;
      botoes.forEach((b) => { b.disabled = false; });
      return false;
    }
  }
  /** O pedido de tratativa para uma ou mais OS (as marcadas, a da ficha, ou nenhuma: aí se acrescenta pelo número). */
  function abrirPedido(oss) {
    if (!trat || !trat.podePedir) return;
    if (detalhe.hidden) voltaFoco = focado();
    formTrat = true;
    const sel = new Map(oss.map((o) => [o.k, o]));
    const listaOS = el('ul', { class: 'trat-oss' });
    const pintarOS = () => listaOS.replaceChildren(...[...sel.values()].map((o) => el('li', {}, el('b', { text: 'OS ' + o.os }), ` · ${o.frota}` + (o.servico ? ' · ' + o.servico : ''),
      el('button', { type: 'button', class: 'tira', 'aria-label': `Tirar a OS ${o.os}`, title: 'Tirar', text: '×', on: { click: () => { sel.delete(o.k); pintarOS(); } } }))));
    const numero = el('input', { type: 'text', inputmode: 'numeric', placeholder: 'Número da OS (pode ser mais de um)', 'aria-label': 'Acrescentar OS pelo número' });
    const msgOS = el('p', { class: 'trat-erro', 'aria-live': 'polite' });
    const acrescentar = () => {
      const nums = numero.value.split(/[\s,;]+/).map((x) => x.replace(/^0+(?=\d)/, '')).filter(Boolean);
      const falta = [];
      for (const n of nums) {
        const achou = OS_TUDO.filter((o) => o.os.replace(/^0+(?=\d)/, '') === n);
        if (!achou.length) falta.push(n);
        for (const o of achou) sel.set(o.k, o);
      }
      msgOS.textContent = falta.length ? `Não está no painel: ${falta.join(', ')}` : '';
      numero.value = '';
      pintarOS();
    };
    numero.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); acrescentar(); } });
    const nomeAcao = 'trat-acao-' + Math.random().toString(36).slice(2, 7);
    let acao = '';
    const data = el('input', { type: 'date', 'aria-label': 'Nova data' });
    const campoData = el('label', { class: 'trat-campo', hidden: true }, el('span', { text: 'Nova data' }), data);
    const texto = el('textarea', { rows: '3', maxlength: String(TR.MAX_TEXTO), 'aria-label': 'O que fazer' });
    const dicas = { reprogramar: 'Por que, ou para quando (se não tiver a data)', finalizar: 'O que foi feito, se quiser (opcional)', trocar: 'O que trocar e pelo quê (obrigatório)',
      excluir: 'O que excluir ou cancelar, e por quê (obrigatório)', outra: 'O que precisa ser feito (obrigatório)' };
    const opcoes = el('div', { class: 'trat-opcoes', role: 'radiogroup', 'aria-label': 'Qual tratativa' }, ...Object.entries(TR.ACOES).map(([k, a]) => {
      const r = el('input', { type: 'radio', name: nomeAcao, value: k });
      r.addEventListener('change', () => { acao = k; campoData.hidden = k !== 'reprogramar'; texto.placeholder = dicas[k]; msg.textContent = ''; });
      return el('label', { class: 'trat-opcao' }, r, el('span', {}, el('b', { text: a.rot }), el('small', { text: a.dica })));
    }));
    const msg = el('p', { class: 'trat-erro', 'aria-live': 'polite' });
    const enviar = el('button', { type: 'button', class: 'botao prim', text: 'Enviar o pedido' });
    const cancelar = el('button', { type: 'button', class: 'botao', text: 'Cancelar', on: { click: () => fecharPedido() } });
    enviar.addEventListener('click', async () => {
      const oss2 = [...sel.values()];
      const p = { acao, texto: texto.value, para: data.value };
      const falta = !oss2.length ? 'Acrescente a OS (pelo número) ou marque na lista.' : TR.faltaNoPedido(p);
      if (falta) { msg.textContent = falta; return; }
      const repetidas = oss2.filter((o) => pendentesDa(o.k).some((t) => t.acao === acao));
      if (repetidas.length) { msg.textContent = `Já tem pedido pendente de "${TR.ACOES[acao].rot}" para: ${repetidas.map((o) => o.os).join(', ')}. Tire essa OS do pedido ou cancele o outro.`; return; }
      const ok = await gravarTrat(TR.pedidos(oss2, p, oss2.map(() => trat.novoId())), msg, [enviar, cancelar]);
      if (!ok) return;
      for (const o of oss2) marcadas.delete(o.k);
      pintarMarcadas();
      formTrat = false;
      mostrarDetalhe(cabDetalhe(el('p', { class: 'det-id', text: 'Tratativa' }), 'Pedido enviado'),
        el('p', { class: 'trat-ok', text: `${plural(oss2.length, 'pedido foi gravado', 'pedidos foram gravados')}: ${TR.ACOES[acao].rot.toLowerCase()} — ${oss2.map((o) => 'OS ' + o.os).join(', ')}. Quem atualiza o painel vê na aba Tratativas.` }),
        el('div', { class: 'det-pe' }, el('button', { type: 'button', class: 'botao prim', text: 'Ver as tratativas', on: { click: () => { fecharPedido(); irPara('tratativas'); } } }),
          el('button', { type: 'button', class: 'botao', text: 'Fechar', on: { click: () => fecharPedido() } })));
      desenhar();
    });
    pintarOS();
    mostrarDetalhe(cabDetalhe(el('p', { class: 'det-id', text: 'Tratativa de OS' }), 'Pedir tratativa'),
      el('div', { class: 'det-bloco' }, el('h4', { text: 'OS' }), listaOS,
        el('div', { class: 'trat-acresc' }, numero, el('button', { type: 'button', class: 'botao', text: 'Acrescentar', on: { click: acrescentar } })), msgOS),
      el('div', { class: 'det-bloco' }, el('h4', { text: 'O que precisa' }), opcoes, campoData,
        el('label', { class: 'trat-campo' }, el('span', { text: 'Detalhe' }), texto)),
      msg, el('div', { class: 'det-pe' }, enviar, cancelar));
    if (!sel.size) numero.focus();
  }
  const fecharPedido = () => fecharDetalhe();
  /** Na ficha da OS: os pedidos de tratativa dela (o mais novo primeiro) — vazio sem as tratativas. */
  function blocoTratativas(o) {
    if (!trat) return null;
    const l = tratDa(o.k);
    if (!l.length) return null;
    return el('div', { class: 'det-bloco' }, el('h4', { text: 'Tratativas' }), el('ul', { class: 'det-trat' }, ...l.map((t) => el('li', { class: 't-' + t.situacao },
      el('b', { text: TR.ACOES[t.acao].rot }), ` · ${TR.SITUACOES[t.situacao]}` + (t.situacao === 'pendente' ? ` · pedida por ${t.pedidaPor} em ${dataHora(t.pedidaEm)}` : ` por ${t.por} em ${dataHora(t.em)}`),
      t.texto || t.para ? el('small', { text: (t.para ? 'para ' + br(t.para) + (t.texto ? ': ' : '') : '') + t.texto }) : null,
      t.resposta ? el('small', { text: (t.situacao === 'recusada' ? 'Justificativa: ' : '') + t.resposta }) : null))));
  }
  // (03/12/2026, pedido do Mateus: melhorias visuais na aba) o pedido em duas colunas: à esquerda o que foi pedido, quem
  // pediu e há quanto tempo, e o que o Protheus diz da OS; à direita os botões. Ao responder, o formulário toma a largura.
  // (30/12/2026) pelos dias do calendário, não pelas 24 horas: o pedido de ontem às 23h, visto hoje às 8h, é de ontem
  const diaDe = (t) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const idadeDe = (ts) => { const t = Date.parse(ts); if (!Number.isFinite(t)) return ''; const d = Math.round((diaDe(Date.now()) - diaDe(t)) / DIA); return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${nf.format(d)} dias`; };
  const diasDesde = (ts) => { const d = (Date.now() - Date.parse(ts)) / DIA; return Number.isFinite(d) ? d : 0; };
  /** Um pedido na aba: a OS, o que foi pedido, o que o Protheus diz dela agora, a situação e o que dá para fazer. */
  function cartaoTrat(t) {
    const o = OS_POR_K.get(t.k) || null;
    const np = TR.noProtheus(t, o, CANC_TRAT.has(t.k));
    const msg = el('p', { class: 'trat-erro', 'aria-live': 'polite' });
    const acoes = el('div', { class: 'trat-acoes' });
    const li = el('li', { class: 'trat t-' + t.situacao, 'data-id': t.id });
    const osBt = o ? el('button', { type: 'button', class: 'trat-os', text: 'OS ' + t.os, title: 'Abrir a ficha da OS', on: { click: () => abrirDetalhe(o) } })
      : el('b', { class: 'trat-os', text: 'OS ' + t.os });
    // a resposta: um formulário no próprio cartão (confirmar com a nota, recusar com a justificativa, cancelar, reabrir)
    const form = (tipo) => {
      formTrat = true;
      li.classList.add('respondendo');
      const obrig = tipo === 'trat_recusada', so = tipo === 'trat_cancelada' || tipo === 'trat_reaberta';
      const ta = so ? null : el('textarea', { rows: '2', maxlength: String(TR.MAX_TEXTO), 'aria-label': obrig ? 'Justificativa' : 'Observação',
        placeholder: obrig ? 'Por que não dá para fazer (obrigatório)' : 'O que foi feito, se quiser (opcional)' });
      const rotOk = { trat_feita: 'Confirmar: feita', trat_recusada: 'Recusar o pedido', trat_cancelada: 'Sim, cancelar o pedido', trat_reaberta: 'Sim, reabrir' }[tipo];
      const ok = el('button', { type: 'button', class: 'botao prim', text: rotOk });
      const volta = el('button', { type: 'button', class: 'botao', text: 'Voltar', on: { click: () => { formTrat = false; msg.textContent = ''; li.classList.remove('respondendo'); pintarAcoes();
        if (tratEsperando) { tratEsperando = false; desenhar(); } } } });
      ok.addEventListener('click', async () => {
        if (obrig && !ta.value.trim()) { msg.textContent = 'Escreva a justificativa da recusa.'; ta.focus(); return; }
        const gravou = await gravarTrat([TR.resposta(t.id, tipo, ta ? ta.value : '')], msg, [ok, volta]);
        if (gravou) { formTrat = false; tratEsperando = false; desenhar(); }
      });
      acoes.replaceChildren(el('div', { class: 'trat-form' }, so ? el('p', { text: tipo === 'trat_cancelada' ? 'Cancelar este pedido?' : 'Voltar este pedido para pendente?' }) : ta,
        el('div', { class: 'trat-bts' }, ok, volta)));
      (ta || ok).focus();
    };
    const bt = (rot, fn, cls = 'botao') => el('button', { type: 'button', class: cls, text: rot, on: { click: fn } });
    const pintarAcoes = () => acoes.replaceChildren(...[
      trat.podeTratar && t.situacao === 'pendente' ? bt('Confirmar: feita', () => form('trat_feita'), 'botao prim') : null,
      trat.podeTratar && t.situacao === 'pendente' ? bt('Recusar', () => form('trat_recusada')) : null,
      t.pedidaPor === trat.quem && t.situacao === 'pendente' ? bt('Cancelar o pedido', () => form('trat_cancelada'), 'botao leve') : null,
      trat.podeTratar && (t.situacao === 'feita' || t.situacao === 'recusada') ? bt('Reabrir', () => form('trat_reaberta'), 'botao leve') : null].filter(Boolean));
    pintarAcoes();
    // há quanto tempo: o pendente de 3 dias ou mais fica em destaque
    const velho = t.situacao === 'pendente' && diasDesde(t.pedidaEm) >= 3;
    const sit = t.situacao === 'pendente' ? null : el('p', { class: 'trat-sit s-' + t.situacao }, el('b', { text: `${TR.SITUACOES[t.situacao]} por ${t.por} em ${dataHora(t.em)}` }),
      t.resposta ? el('span', { class: 'trat-resp', text: (t.situacao === 'recusada' ? ' · Justificativa: ' : ' · ') + t.resposta }) : null);
    li.append(
      el('div', { class: 'trat-corpo' },
        el('div', { class: 'trat-cab' }, el('span', { class: 'trat-acao a-' + t.acao, text: TR.ACOES[t.acao].rot }), osBt,
          el('span', { class: 'trat-frota', text: [t.frota, t.servico].filter(Boolean).join(' · ') })),
        ...(t.texto || t.para ? [el('p', { class: 'trat-texto' }, t.para ? el('b', { text: 'Para ' + br(t.para) + (t.texto ? ': ' : '') }) : null, t.texto || null)] : []),
        el('p', { class: 'trat-linha' },
          el('span', { class: 'trat-quem' + (velho ? ' velho' : ''), title: 'Pedida em ' + dataHora(t.pedidaEm) },
            `Pedida por ${t.pedidaPor} ${idadeDe(t.pedidaEm)}`, el('small', { text: ` · ${dataHora(t.pedidaEm)}` })),
          el('span', { class: 'trat-protheus' + (np.feito ? ' feito' : ''), title: 'O que a última atualização com o Protheus diz desta OS' }, 'No Protheus: ' + np.txt)),
        ...(sit ? [sit] : [])),
      el('div', { class: 'trat-lado' }, acoes, msg));
    return li;
  }
  function desenharTratativas() {
    const raizT = $('#tratativas');
    if (!trat) { raizT.replaceChildren(); return; }
    // (03/12/2026) a busca e o filtro de frota da barra valem aqui; o período não (o pedido espera até ser respondido)
    const q = norm(F.q.trim());
    const daFrota = F.frota.size ? (t) => F.frota.has(t.frota) !== F.neg.has('frota') : () => true;
    const passa = (t) => daFrota(t) && (!q || norm([t.os, t.frota, t.servico, t.texto, t.pedidaPor, TR.ACOES[t.acao].rot].join(' ')).includes(q));
    const tudo = TR.ordenar([...TRATS.values()]), todas = tudo.filter(passa);
    const conta = { pendente: 0, feita: 0, recusada: 0, cancelada: 0 };
    for (const t of todas) conta[t.situacao]++;
    const est = V.trat;
    const lista = todas.filter((t) => !est.sit || t.situacao === est.sit);
    const sits = [['pendente', 'Pendentes'], ['feita', 'Feitas'], ['recusada', 'Recusadas'], ['cancelada', 'Canceladas'], ['', 'Todas']];
    const segm = el('div', { class: 'segm', role: 'group', 'aria-label': 'Quais pedidos' }, ...sits.map(([k, rot]) =>
      el('button', { type: 'button', 'aria-pressed': String(est.sit === k), on: { click: () => { est.sit = k; desenhar(); } } },
        rot, el('span', { class: 'n', text: nf.format(k ? conta[k] : todas.length) }))));
    const nota = (trat.podeTratar ? 'O que o supervisor pediu. Faça no Protheus e confirme aqui, ou recuse com a justificativa.'
      : 'Marque as OS que precisam de tratativa (a caixinha de cada OS nas listas, ou "Pedir tratativa" na ficha). Quem atualiza o painel faz no Protheus e responde aqui.') +
      ' A busca e o filtro de frota da barra valem aqui; o período, não.';
    const vazio = { pendente: 'Nenhum pedido esperando. Os pedidos novos chegam sozinhos, em alguns segundos.', feita: 'Nenhum pedido feito ainda.', recusada: 'Nenhum pedido recusado.', cancelada: 'Nenhum pedido cancelado.', '': 'Nenhum pedido ainda.' }[est.sit];
    // o resumo: quantos esperam resposta e há quanto tempo o mais antigo
    const pend = todas.filter((t) => t.situacao === 'pendente');
    const maisAntigo = pend.length ? pend.reduce((a, t) => (t.pedidaEm < a.pedidaEm ? t : a)) : null;
    const resumo = el('p', { class: 'trat-resumo' + (maisAntigo && diasDesde(maisAntigo.pedidaEm) >= 3 ? ' velho' : '') },
      ...(pend.length ? [el('b', { text: plural(pend.length, 'pedido esperando resposta', 'pedidos esperando resposta') }),
        ` · o mais antigo ${((i) => (i === 'hoje' || i === 'ontem' ? 'é de ' + i : 'espera ' + i))(idadeDe(maisAntigo.pedidaEm))}`]
        : [el('b', { text: 'Nenhum pedido esperando resposta' })]),
      ...(todas.length < tudo.length ? [el('span', { class: 'trat-filtro', text: ` · com a busca ou a frota da barra: ${nf.format(todas.length)} de ${plural(tudo.length, 'pedido', 'pedidos')}` })] : []));
    raizT.replaceChildren(el('div', { class: 'grade' }, el('article', { class: 'cartao c12', id: 'c-trat' },
      el('div', { class: 'cab' }, el('div', {}, el('h2', { text: 'Tratativas de OS' }), el('p', { class: 'nota', text: nota })),
        el('div', { class: 'acoes' }, ...(trat.podePedir ? [el('button', { type: 'button', class: 'botao prim', text: 'Nova tratativa', on: { click: () => abrirPedido([]) } })] : []))),
      resumo,
      el('div', { class: 'cart-barra' }, segm),
      lista.length ? el('ul', { class: 'trat-lista' }, ...lista.map(cartaoTrat))
        : el('div', { class: 'vazio' }, el('span', { class: 'vazio-arte ' + (est.sit === 'pendente' ? 'arte-ok' : 'arte-caixa'), 'aria-hidden': 'true' }), vazio))));
  }
  // o que chega da fita (o pedido do supervisor, a resposta): a conta e a aba se refazem — menos com um formulário aberto
  const assinatura = (m) => [...m.values()].map((t) => t.id + ':' + t.situacao).join('|');
  const sairTrat = trat ? trat.ouvir(() => {
    const nova = trat.lista();
    if (assinatura(nova) === assinatura(TRATS)) return;
    TRATS = nova;
    if (formTrat || !detalhe.hidden) { tratEsperando = true; pintarContaTrat(); return; }
    desenhar();
  }) : null;
  function pintarContaTrat() {
    const b = $('#aba-tratativas'), n = $('#n-tratativas');
    if (!b) return;
    b.hidden = !trat;
    if (n) n.textContent = trat && nPendentes() ? nf.format(nPendentes()) : '';
  }

  // ── o desenho ──
  // (03/12/2026) a Desempenho junta o Avanço e os Indicadores: as duas contas de sempre, cada uma na seção dela; aqui os
  // cartões só mudam de lugar — os números no alto (o avanço do backlog e os indicadores de PCM), a progressão e o tempo
  // para fechar; o resto num Mais análises só (desde 21/12/2026, a aderência também: é o % do gráfico da Programação).
  function desenharDesempenho(R) {
    desenharAvanco(R);
    desenharIndicadores(R);
    const ga = raiz.querySelector('#avanco > .grade'), gi = raiz.querySelector('#indicadores > .grade');
    if (!ga || !gi) return;
    const ac = (id) => raiz.querySelector('#' + id);
    if (ac('av-topo') && ac('c-ind-kpis')) ac('av-topo').after(ac('c-ind-kpis'));
    if (ac('av-progressao') && ac('c-tempo')) ac('av-progressao').after(ac('c-tempo'));
    const maisA = ga.querySelector(':scope > .mais-analises[data-mais="avanco"]'), maisI = gi.querySelector(':scope > .mais-analises[data-mais="indicadores"]');
    if (maisA) {
      const corpo = maisA.querySelector(':scope > .mais-corpo');
      if (ac('av-seq')) corpo.prepend(ac('av-seq'));
      if (maisI) corpo.append(...maisI.querySelectorAll(':scope > .mais-corpo > .cartao'));
      maisA.pintarMais();
    }
    $('#indicadores').hidden = true;
  }
  // (03/12/2026) as visões da Carteira: a lista (a Carteira de OS), as Não liberadas e as OS preventivas — cada uma a
  // seção de sempre, com a troca no alto
  function desenharCarteiraVisoes(R) {
    const v = VISOES.includes(V.visao) ? V.visao : 'carteira';
    ({ carteira: desenharCarteira, pendentes: desenharPendentes, preventivas: desenharPreventivas })[v](R);
    raiz.querySelectorAll('.visoes').forEach((x) => x.remove());
    const n = { carteira: recorte().base.length, pendentes: semSituacao().abertas.filter((o) => o.sit === 'P').length,
      preventivas: recorte({ sem: 'sit', lista: OS_PREV }).abertas.length };
    const rot = { carteira: 'Carteira de OS', pendentes: 'Não liberadas', preventivas: 'OS preventivas' };
    const dica = { carteira: 'As corretivas abertas e as encerradas no período', pendentes: 'As abertas ainda não liberadas no Protheus',
      preventivas: 'As preventivas: fora da carteira, contadas à parte' };
    $('#' + v).prepend(el('div', { class: 'visoes' }, el('span', { class: 'visoes-rot', text: 'Ver' }),
      el('div', { class: 'segm', role: 'group', 'aria-label': 'Qual parte da carteira' }, ...VISOES.map((k) =>
        el('button', { type: 'button', 'data-visao': k, 'aria-pressed': String(k === v), title: dica[k],
          on: { click: () => { V.visao = k; if (aoTrocarAba) aoTrocarAba(k === 'carteira' ? 'carteira' : k); zerarPaginas(); desenhar(); } } },
          rot[k], el('span', { class: 'n', text: nf.format(n[k]) }))))));
  }
  const DESENHO = { geral: desenharGeral, indicadores: desenharIndicadores, programacao: desenharProg, avanco: desenharAvanco, pendentes: desenharPendentes, carteira: desenharCarteiraVisoes, frotas: desenharFrotas, executantes: desenharExecutantes,
    preventivas: desenharPreventivas, auditoria: desenharAuditoria, tratativas: desenharTratativas, desempenho: desenharDesempenho };
  // (16/12/2026) O desenho refaz as seções e mede os gráficos no meio: a página encolhia nessa hora, o navegador puxava a
  // rolagem para cima e ela não voltava — no celular, tocar num filtro (Dia, Pendentes, a versão da Auditoria) jogava a
  // página para o alto, com a mesma altura de antes. A página do painel segura a altura enquanto se refaz, e a rolagem
  // fica onde estava (trocar de aba continua indo para o alto: o `irPara` faz isso depois).
  function desenhar() {
    const pg = raiz.querySelector('.pg'), y = scrollY;
    if (pg && !pg.hidden) pg.style.minHeight = pg.offsetHeight + 'px';
    try { desenharJa(); } finally {
      if (pg) pg.style.minHeight = '';
      if (scrollY !== y) scrollTo({ top: y });
    }
  }
  function desenharJa() {
    if (V.aba === 'tratativas' && !trat) V.aba = 'geral';
    esconderDica();
    sincronizarCampos();
    desenharPills();
    desenharChips();
    const vis = secoesDe(V.aba), acesa = abaNav(V.aba);
    // (08/12/2026) a entrada numa aba (ou numa visão da Carteira) tem movimento; o resto redesenha parado
    const chaveAba = V.aba + (V.aba === 'carteira' ? '|' + V.visao : ''), entrar = !capturando && chaveAba !== abaDesenhada;
    const primeiro = abaDesenhada === null;
    abaDesenhada = chaveAba;
    // (30/12/2026, a etapa 13) onde está o traço da aba de antes, para correr até a nova (não no primeiro desenho: não há
    // aba de antes); no redesenho da mesma aba, os números de antes, para contar até os novos
    const linhaDe = entrar && !primeiro && MOV.matches ? linhaDaAba() : null, traco = linhaDe ? lugarDoTraco(linhaDe) : null;
    const numsAntes = !entrar && MOV.matches && !capturando ? lerNumeros(vis) : null;
    raiz.querySelectorAll('.aba[data-aba]').forEach((b) => { const on = b.dataset.aba === acesa; b.setAttribute('aria-selected', String(on)); b.classList.toggle('on', on);
      b.tabIndex = on ? 0 : -1; });
    // os números e os gráficos contam todas as situações; a Situação da barra vale para as listas (11/11/2026)
    const R = semSituacao();
    // (12/11/2026) a versão publicada que o painel está mostrando (o nome dela está na Auditoria)
    // (08/12/2026) em duas linhas: de quando são os dados (com o ponto verde) e a versão; embaixo, o que veio. O texto todo
    // continua o mesmo de antes, com o " · " do começo da segunda linha só escondido
    const versao = meta && meta.versao_id ? ` · versão ${rotuloDaVersao(meta.versao_id)}${meta.publicado_por ? ' (' + meta.publicado_por + ')' : ''}`
      : meta && meta.gerado_em ? ` · atualizado em ${dataHora(meta.gerado_em)}` : '';
    const baseTxt = D.base_rotulo || 'Protheus de ' + br(D.base),
      resto = `${plural(OS.length, 'OS corretiva', 'OS corretivas')} e ${plural(OS_PREV.length, 'preventiva', 'preventivas')} (à parte) da STJ e STL · ${plural(D.frotas_lista.length, 'frota', 'frotas')} da lista do PCM`;
    // refeito só quando o texto muda: o ponto verde pulsa ao abrir, e não a cada letra da busca
    if ($('#sub').textContent !== baseTxt + versao + ' · ' + resto) {
      $('#sub').replaceChildren(
        el('span', { class: 'sub-linha' }, el('i', { class: 'sub-ponto', 'aria-hidden': 'true' }), el('b', { class: 'sub-base', text: baseTxt }), el('span', { class: 'sub-versao', text: versao })),
        el('span', { class: 'sub-resto' }, el('span', { class: 'sep', text: ' · ' }), resto));
    }
    $('#aviso').hidden = !D.aviso;
    $('#aviso').textContent = D.aviso || '';
    // (21/12/2026, a auditoria) o número da aba são as abertas, o mesmo do "Abertas agora" da Visão geral (o recorte sem a
    // Situação: os números contam todas as situações, e a Situação da barra vale para as listas). Antes somava as
    // encerradas no período, e o número mudava com o período mesmo com a carteira igual
    $('#n-carteira').textContent = nf.format(R.abertas.length);
    const f1 = unicaFrota();
    $('#n-frotas').textContent = f1 || (F.frota.size ? (F.neg.has('frota') ? 'sem ' : '') + nf.format(F.frota.size) : '');
    $('#n-frotas').hidden = !F.frota.size;
    // (26/11/2026) a aba das tratativas: a conta dos pendentes no botão; redesenhar fecha os formulários da aba
    if (detalhe.hidden) { formTrat = false; tratEsperando = false; }
    pintarContaTrat();
    // (30/12/2026, a etapa 14) as abas se arrumam antes de a seção nova aparecer: a medida delas obrigava o navegador a
    // montar a seção nova com o desenho velho (da última visita), que o DESENHO joga fora logo em seguida
    arrumarAbas();
    for (const a of ABAS) $('#' + a).hidden = !vis.includes(a);
    DESENHO[V.aba](R);
    arrumarCelular(vis.map((a) => $('#' + a)));
    pintarMarcadas();
    fecharMenu();
    raiz.querySelectorAll('.cartao[data-imagem]').forEach(prepararImagem);
    V.largura = larguraDoPainel();
    // (16/12/2026) no computador a barra dos filtros fica presa no alto: o que ganha o foco pelo teclado (o Shift+Tab,
    // subindo) para abaixo dela — o css/os.css usa a altura dela no scroll-margin da página do painel
    const barraF = $('.barra'), pgF = $('.pg');
    if (barraF && pgF) pgF.style.setProperty('--alto-barra', getComputedStyle(barraF).position === 'sticky' ? barraF.offsetHeight + 'px' : '0px');
    if (entrar) animarEntrada(vis.map((a) => $('#' + a))); else pararEntrada();
    if (traco) correrLinha(traco, linhaDaAba());
    if (numsAntes) contarDeAntes(vis, numsAntes);
  }
  /** O movimento de entrada (08/12/2026): cada bloco da caixa (cartão, linha de números) ganha o atraso dele, cada coluna
   *  de gráfico o seu, e a caixa a classe .entra — o css/os.css faz o resto. Sem movimento no aparelho, ou montando
   *  imagem, nada. A classe sai sozinha quando tudo acabou, ou no próximo desenho. */
  function animarEntrada(caixas) {
    const tinha = !!raiz.querySelector('.entra');
    pararEntrada();
    if (!MOV.matches || capturando) return;
    const cxs = caixas.filter(Boolean);
    // (30/12/2026, a etapa 14) primeiro as medidas, todas de uma vez — a base de cada gráfico (o eixo), de onde todas as
    // partes crescem juntas; cada parte crescendo da própria base deixava a de cima flutuando enquanto a de baixo subia —,
    // depois as escritas: medir no meio delas obrigava o navegador a refazer o estilo da aba a cada caixa
    const bases = new Map();
    for (const cx of cxs) {
      cx.querySelectorAll('.graf svg').forEach((svg) => {
        const barras = [...svg.querySelectorAll(':scope > g.col > path')];
        if (!barras.length || !svg.getClientRects().length) return;
        try {   // (o gráfico escondido não se mede: em alguns navegadores o getBBox dá erro; aí cada parte cresce da própria base)
          const q = barras.map((b) => b.getBBox());
          bases.set(svg, svg.classList.contains('horiz') ? Math.min(...q.map((r) => r.x)) : Math.max(...q.map((r) => r.y + r.height)));
        } catch (e) { /* sem a medida */ }
      });
    }
    // a classe que acabou de sair precisa de um estilo refeito no meio, para o desenho recomeçar (a medida acima já faz)
    if (tinha && !bases.size) void (raiz.host || document.documentElement).offsetWidth;
    for (const cx of cxs) {
      let i = 0;
      for (const b of [...cx.children].flatMap((c) => (c.classList.contains('grade') ? [...c.children] : [c]))) {
        if (b.hidden) continue;
        b.classList.add('ent');
        // (14/12/2026) passos curtos: a aba inteira termina de entrar em cerca de meio segundo
        b.style.setProperty('--da', Math.min(i++, 6) * 40 + 'ms');
        b.querySelectorAll('.kpis > .kpi').forEach((k, j) => k.style.setProperty('--dk', Math.min(j, 6) * 30 + 'ms'));
      }
      // cada coluna com o seu atraso
      cx.querySelectorAll('.graf svg').forEach((svg) => {
        svg.querySelectorAll(':scope > g.col').forEach((g, k) => g.style.setProperty('--d', Math.min(k * 18, 240) + 'ms'));
        if (bases.has(svg)) svg.style.setProperty('--base', bases.get(svg) + 'px');
      });
      cx.classList.add('entra');
      contarNumeros(cx.querySelectorAll('.kpi .val'));
    }
    tEntra = setTimeout(pararEntrada, 1200);
  }
  function pararEntrada() {
    clearTimeout(tEntra);
    raiz.querySelectorAll('.entra').forEach((x) => x.classList.remove('entra'));
  }
  /** O número contando até o valor (08/12/2026): só o desenho (data-conta, que o CSS pinta por cima); o texto do
   *  elemento é o valor de verdade o tempo todo — para o leitor de tela, as imagens e os testes.
   *  (30/12/2026, a etapa 13) Com `antes` (o texto de antes de cada número), conta do valor de antes até o novo — o
   *  número que mudou com o filtro, em 0,18 s; o que não mudou, ou mudou de forma (o sinal, o %), fica parado. */
  function contarNumeros(vals, antes = null, DUR = 450) {
    const ler = (txt) => /^([+±]?)([−-]?)(\d{1,3}(?:\.\d{3})*|\d+)(,\d+)?(?![\d/:])(.*)$/.exec(String(txt).trim());
    const num = (m) => Number(m[3].replace(/\./g, '') + (m[4] ? '.' + m[4].slice(1) : ''));
    const lista = [];
    for (const v of vals) {
      const m = ler(v.textContent);
      if (!m) continue;
      const alvo = num(m);
      let ini = 0;
      if (antes) {
        const a = ler(antes.get(v) ?? '');
        if (!a || a[1] !== m[1] || a[2] !== m[2] || a[5] !== m[5] || num(a) === alvo) continue;
        ini = num(a);
      } else if (!(alvo > 0)) continue;
      const dec = m[4] ? m[4].length - 1 : 0, fmt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      lista.push({ v, de: (x) => m[1] + m[2] + fmt.format(x) + m[5], ini, alvo });
    }
    if (!lista.length) return;
    const t0 = performance.now();
    const passo = (agora) => {
      const p = Math.min(1, (agora - t0) / DUR), e = 1 - (1 - p) ** 3, vivo = p < 1 && lista.some((x) => x.v.isConnected);
      for (const x of lista) { if (vivo) x.v.dataset.conta = x.de(x.ini + (x.alvo - x.ini) * e); else delete x.v.dataset.conta; }
      if (vivo) requestAnimationFrame(passo);
    };
    for (const x of lista) x.v.dataset.conta = x.de(x.ini);
    requestAnimationFrame(passo);
  }
  /** Os números à vista das seções, pela chave (o elemento com id mais perto e a ordem dentro dele): o redesenho troca
   *  os elementos, e o número novo acha o de antes pela chave. */
  function chaveNum(v) {
    const c = v.parentElement && v.parentElement.closest('[id]');
    return (c ? c.id : '') + '#' + (c ? [...c.querySelectorAll('.kpi .val')].indexOf(v) : 0);
  }
  function lerNumeros(vis) {
    const m = new Map();
    for (const a of vis) { const s = $('#' + a); if (s && !s.hidden) s.querySelectorAll('.kpi .val').forEach((v) => m.set(chaveNum(v), v.textContent)); }
    return m;
  }
  function contarDeAntes(vis, antes) {
    const de = new Map();
    for (const a of vis) {
      const s = $('#' + a);
      if (s && !s.hidden) s.querySelectorAll('.kpi .val').forEach((v) => { const t = antes.get(chaveNum(v)); if (t != null && t !== v.textContent) de.set(v, t); });
    }
    if (de.size) contarNumeros([...de.keys()], de, 180);
  }
  // ── o que desliza (30/12/2026, a etapa 13) ──
  // Abrir e fechar o recolhido (o "Mais análises", o Como é contado, o cartão do celular) muda a altura em 0,18 s, em vez
  // de pular; o traço da aba corre da aba de antes até a nova. Só a altura e o lugar se mexem (nada de opacidade: o
  // pintarSVG lê ela). Sem movimento no aparelho, ou montando imagem, muda na hora — como antes.
  function animarAltura(alvo, de, para, depois = null, margem = null, fechando = false) {
    const velha = DESLIZANDO.get(alvo), ov = velha ? velha.ov : alvo.style.overflow;
    if (velha) velha.a.cancel();
    if (Math.abs(para - de) < 2) { DESLIZANDO.delete(alvo); alvo.style.overflow = ov; if (depois) depois(); return; }
    alvo.style.overflow = 'hidden';
    const q = (h, m) => ({ height: h + 'px', visibility: 'visible', ...(margem ? { marginTop: m } : {}) });
    const a = alvo.animate([q(de, margem && margem[0]), q(para, margem && margem[1])], { duration: 180, easing: MOLA_CURTA });
    DESLIZANDO.set(alvo, { a, ov, fechando });
    const limpar = () => { if (DESLIZANDO.get(alvo) && DESLIZANDO.get(alvo).a === a) { DESLIZANDO.delete(alvo); alvo.style.overflow = ov; } };
    a.onfinish = () => { limpar(); if (depois) depois(); };
    a.oncancel = limpar;
  }
  /** Muda o estado (`mudar`, que troca a classe) com a altura deslizando da de antes até a de depois. */
  function deslizar(alvo, mudar) {
    if (!alvo || !MOV.matches || capturando || !alvo.getClientRects().length || typeof alvo.animate !== 'function') { mudar(); return; }
    const velha = DESLIZANDO.get(alvo), de = alvo.getBoundingClientRect().height, m0 = getComputedStyle(alvo).marginTop;
    if (velha) velha.a.cancel();
    mudar();
    const para = alvo.getBoundingClientRect().height, m1 = getComputedStyle(alvo).marginTop;
    animarAltura(alvo, de, para, null, m0 !== m1 ? [m0, m1] : null);
  }
  /** O <details> de explicação (o Como é contado): abre deslizando; fecha deslizando e só no fim tira o `open`. */
  function deslizarDetalhes(d) {
    const velha = DESLIZANDO.get(d), fechando = !!(velha && velha.fechando), de = d.getBoundingClientRect().height;
    if (velha) velha.a.cancel();
    if (!d.open || fechando) { d.open = true; animarAltura(d, de, d.getBoundingClientRect().height); return; }
    d.open = false;
    const para = d.getBoundingClientRect().height;
    d.open = true;
    animarAltura(d, de, para, () => { d.open = false; }, null, true);
  }
  ouvir(raiz, 'click', (e) => {
    const s = e.target && e.target.closest ? e.target.closest('details.regra-mais > summary') : null;
    if (!s || !MOV.matches || capturando || typeof s.parentElement.animate !== 'function') return;
    e.preventDefault();
    deslizarDetalhes(s.parentElement);
  });
  /** A aba que mostra o traço: a aberta, na linha; ou o "Mais", com a aberta no menu dele. */
  function linhaDaAba() {
    if (!nav || nav.hidden) return null;
    const b = [...nav.querySelectorAll(':scope > .aba[data-aba]')].find((x) => !x.hidden && x.getAttribute('aria-selected') === 'true')
      || (maisAba && !maisAba.hidden && maisAba.classList.contains('on') ? maisAba : null);
    return b && b.getClientRects().length ? b : null;
  }
  /** Onde o traço está: o x e a largura da aba que ele marca, contados da borda de dentro da barra. Com um traço ainda
   *  correndo (dois cliques seguidos), de onde ele está, para o novo sair dali sem pular. */
  function lugarDoTraco(b) {
    const rNav = nav.getBoundingClientRect(), base = rNav.left + nav.clientLeft - nav.scrollLeft;
    if (corrida) { const r = corrida.linha.getBoundingClientRect(); return { x: r.left - base - 10, w: r.width + 20 }; }
    const r = b.getBoundingClientRect();
    return { x: r.left - base, w: r.width };
  }
  /** Tira o traço que estiver correndo (só um de cada vez; a aba aberta fica com o traço dela). */
  function pararCorrida() {
    const c = corrida;
    if (!c) return;
    corrida = null;
    c.a.onfinish = c.a.oncancel = null;
    c.a.cancel();
    c.linha.remove();
    c.para.classList.remove('linha-espera');
    nav.classList.remove('correndo');
  }
  /** O traço corre de onde estava (`de`, de `lugarDoTraco`) até a aba nova: um traço só, por cima, enquanto o da aba nova
   *  espera escondido. O traço fica 10 px para dentro de cada lado da aba, como o dela. Mede antes de mexer nas classes:
   *  a medida no meio faria o traço da aba (o ::after, com transição) andar junto. */
  function correrLinha(de, para) {
    const pode = !!para && !capturando && typeof para.animate === 'function';
    const rNav = pode ? nav.getBoundingClientRect() : null, r = pode ? para.getBoundingClientRect() : null;
    pararCorrida();
    if (!pode || !r.width) return;
    const base = rNav.left + nav.clientLeft - nav.scrollLeft, x1 = r.left - base;
    if (Math.abs(x1 - de.x) < 1 && Math.abs(r.width - de.w) < 1) return;
    const w = Math.max(1, r.width - 20), linha = el('span', { class: 'aba-linha', 'aria-hidden': 'true' });
    linha.style.width = w + 'px';
    linha.style.top = (r.bottom - rNav.top - nav.clientTop + nav.scrollTop - 1.5) + 'px';
    nav.append(linha);
    nav.classList.add('correndo');
    para.classList.add('linha-espera');
    const c = { linha, para, a: null };
    c.a = linha.animate([{ transform: `translateX(${de.x + 10}px) scaleX(${Math.max(1, de.w - 20) / w})` }, { transform: `translateX(${x1 + 10}px) scaleX(1)` }],
      { duration: 180, easing: MOLA_CURTA });
    c.a.onfinish = c.a.oncancel = () => { if (corrida === c) pararCorrida(); };
    corrida = c;
  }
  /** A largura do painel: a da caixa que o guarda no site (o anfitrião da área isolada), ou a da página no os.html. */
  function larguraDoPainel() { return (raiz.host || raiz.documentElement || document.documentElement).clientWidth; }
  // (01/12/2026) só a largura muda o desenho. No tablet e no celular, o teclado que abre e a barra do navegador que some
  // ao rolar mudam só a altura — e o redesenho fechava o formulário aberto: tocar em "Confirmar: feita" ou "Recusar"
  // abria o teclado, e a resposta da tratativa sumia antes de dar para escrever ou confirmar. A largura é a do próprio
  // painel no último desenho (V.largura): a da janela não muda quando a barra lateral recolhe (que avisa com um resize),
  // e no celular ela varia enquanto a página monta.
  let redim;
  ouvir(window, 'resize', () => {
    if (larguraDoPainel() === V.largura) return;
    clearTimeout(redim);
    redim = setTimeout(desenhar, 150);
  });
  desenhar();
  return { irPara: (aba) => irPara(aba), parar: () => { fim.abort(); clearTimeout(redim); clearTimeout(espera); esconderDica(); if (sairTrat) sairTrat(); barraMarcadas.remove(); travarPagina(false); } };
}
