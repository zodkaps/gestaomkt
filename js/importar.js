// Trazer dados de fora: a planilha que roda hoje, e a base do Protheus.
//
// A regra que manda em tudo aqui é uma só: **não inventar associação**. O
// importador casa por número de OS e por identidade de atividade; quando as
// duas fontes discordam, ele mostra a divergência e não escolhe sozinho. Nada
// é gravado antes da prévia.

import { acharCabecalho, texto, numero, paraISO } from "./planilha.js";
import { chave, indexarPorChave } from "./texto.js";
import { molde, moldeMovimentacao, moldePreventiva, situacaoMovimentacao,
  situacaoMovNova, DIAS, semanaISO } from "./modelo.js";

/** OS do Protheus é campo de seis dígitos. A planilha acumulou OS digitadas
 *  com quatro e cinco — é a mesma ordem, escrita curta. Comparar sem completar
 *  os zeros trataria "7157" e "007157" como duas ordens diferentes. */
export function normalizarOS(v) {
  const d = texto(v).replace(/\D+/g, "");
  if (!d) return "";
  return d.length < 6 ? d.padStart(6, "0") : d;
}

/** Uma célula de OS nem sempre traz uma OS só: há atividade que cobre três
 *  ordens ("007381,007382,007383"). Juntar os dígitos daria a OS inventada
 *  007381007382007383, que não existe em lugar nenhum. */
export function normalizarOSLista(v) {
  const s = texto(v);
  if (!s) return [];
  return [...new Set(s.split(/[^\d]+/).filter(Boolean).map(normalizarOS))];
}

/** A célula tem texto mas nenhum número: é recado, não ordem. "ABRIR OS" e
 *  "PENDENTE ABRIR OS" aparecem 25 vezes na planilha de hoje — e o indicador
 *  de cobertura de OS as contava como OS aberta, inflando o número. Aqui elas
 *  não viram OS, mas também não somem: o recado vai para a observação. */
export function recadoDeOS(v) {
  const s = texto(v);
  return (s && !/\d/.test(s)) ? s : "";
}

// ── a planilha da programação ───────────────────────────────────────────────

/** Acha a coluna pelo título, tolerando prefixo. O cabeçalho cresceu com o
 *  tempo — "Motivo" virou "Motivo do atraso / da mudança" — e a busca exata
 *  devolvia vazio calado, apagando a coluna inteira sem avisar. */
function localizador(cab) {
  const ix = new Map();
  cab.forEach((t, i) => {
    // Cabeçalho com quebra de linha dentro ("Prazo do\nService") é comum em
    // planilha feita à mão. Sem achatar o espaço em branco, a busca por
    // prefixo não casa e a coluna some calada.
    const s = texto(t).replace(/\s+/g, " ");
    if (s && !ix.has(s)) ix.set(s, i);
  });
  return titulo => {
    if (ix.has(titulo)) return ix.get(titulo);
    for (const [t, i] of ix) if (t.startsWith(titulo)) return i;
    return -1;
  };
}

export function ehPlanilhaMakro(abas) {
  return abas.some(a => a.nome === "Programação");
}

/** Lê a aba Programação e devolve { atividades, avisos, clientes }. */
export function lerPlanilhaMakro(abas, ano) {
  const aba = abas.find(a => a.nome === "Programação");
  if (!aba) throw new Error("Não achei a aba Programação neste arquivo.");
  const iCab = acharCabecalho(aba.linhas);
  const achar = localizador(aba.linhas[iCab] || []);
  const col = {};
  for (const t of ["ID", "OS", "Frota", "Serviço", "Atividade", "Tipo", "Origem",
    "Executante 1", "Executante 2", "Executante 3", "Semana", "Dia",
    "HH prev.", "Início", "Prazo", "FOI FEITO EM", "Concluída em",
    "Marcar", "Semana orig.", "SE NÃO FOI, POR QUÊ", "Motivo",
    "Obs.", "Prioridade", "Cliente", "Oficina", "Categoria HH"]) col[t] = achar(t);

  const clientes = clientesPorFrota(abas);
  const atividades = [], avisos = [];

  for (let r = iCab + 1; r < aba.linhas.length; r++) {
    const L = aba.linhas[r] || [];
    const v = t => (col[t] >= 0 ? L[col[t]] : null);
    const ativ = texto(v("Atividade"));
    const frota = texto(v("Frota"));
    if (!ativ && !frota) continue;

    const marcar = texto(v("Marcar"));
    // A coluna mudou de nome entre versões da planilha ("Concluída em" virou
    // "FOI FEITO EM"); ler as duas evita perder 341 datas por causa de um
    // cabeçalho reescrito.
    const concluida = paraISO(v("FOI FEITO EM")) || paraISO(v("Concluída em"));
    const semana = numero(v("Semana"));
    const semOrig = numero(v("Semana orig."));
    const oss = normalizarOSLista(v("OS"));
    const recado = recadoDeOS(v("OS"));
    if (recado) avisos.push({ tipo: "os_a_abrir", frota, atividade: ativ, texto: recado, linha: r + 1 });

    // Marcada "Concluída" sem a data. A planilha conta como feita (coluna
    // "Concl."), e o site agora conta igual — senão a aderência do site sai
    // 0% onde a da planilha dá 37%. A data continua faltando e ninguém a
    // inventa: o aviso lista quais são, para quem quiser completar.
    const semData = marcar === "Concluída" && !concluida;
    if (semData) {
      avisos.push({ tipo: "marcada_sem_data", frota, atividade: ativ, linha: r + 1 });
    }

    // HH mede CARGA (horas × pessoas); a duração em dias continua vindo das
    // datas que a planilha já calculou. Não derivo uma da outra: nos dados
    // reais, 548 das 754 atividades estão com HH zerado e as de mesmo HH
    // ocupam de um a cinco dias — a relação simplesmente não existe, e inventá-la
    // mudaria prazo de serviço que já está programado.
    const ini = paraISO(v("Início")), pz = paraISO(v("Prazo"));
    let dias = null;
    if (ini && pz) {
      const d = Math.round((Date.parse(pz) - Date.parse(ini)) / 86400000) + 1;
      if (d >= 1 && d <= 60) dias = d;
    }

    const a = {
      ...molde(),
      // O ID da planilha é a identidade: reimportar passa a ATUALIZAR em vez de
      // duplicar, que é o que deixa planilha e site conviverem na transição.
      id: texto(v("ID")),
      os: oss[0] || "",
      os_outras: oss.slice(1),
      frota,
      cliente: clientes.get(frota) || texto(v("Cliente")),
      servico: texto(v("Serviço")),
      atividade: ativ,
      tipo: texto(v("Tipo")) || "Corretiva",
      origem: texto(v("Origem")) || "Programada",
      oficina: texto(v("Oficina")) === "Terceirizada" ? "Terceirizada" : "Interna",
      categoria_hh: texto(v("Categoria HH")),
      prioridade: texto(v("Prioridade")).toUpperCase(),
      obs: texto(v("Obs.")),
      ano: semana ? ano : (concluida ? Number(concluida.slice(0, 4)) : null),
      semana: semana || null,
      dia: DIAS.includes(texto(v("Dia"))) ? texto(v("Dia")) : "",
      dias,
      hh: Number(v("HH prev.")) || 0,
      executantes: ["Executante 1", "Executante 2", "Executante 3"]
        .map(t => texto(v(t))).filter(Boolean),
      concluida_em: concluida,
      feita_sem_data: semData,
      cancelada: marcar === "Cancelada",
      motivo: texto(v("SE NÃO FOI, POR QUÊ")) || texto(v("Motivo")),
      semana_orig: (semOrig && semOrig !== semana) ? semOrig : null,
      reprogramacoes: (semOrig && semOrig !== semana) ? 1 : 0,
    };
    if (a.concluida_em && !a.ano) a.ano = Number(a.concluida_em.slice(0, 4));
    atividades.push(a);
  }
  return { atividades, avisos, clientes };
}

// ── movimentações ───────────────────────────────────────────────────────────

export function lerMovimentacoes(abas) {
  const aba = abas.find(a => a.nome === "Movimentações");
  if (!aba) return { movimentacoes: [], divergencias: [] };
  const iCab = acharCabecalho(aba.linhas);
  const achar = localizador(aba.linhas[iCab] || []);
  const col = {};
  for (const t of ["Frota", "Destino", "Pedida em", "Prometida para", "Chegou em",
    "Situação", "Para quê", "Quem prometeu", "Obs"]) col[t] = achar(t);

  const movimentacoes = [], divergencias = [];
  let n = 0;
  for (let r = iCab + 1; r < aba.linhas.length; r++) {
    const L = aba.linhas[r] || [];
    const v = t => (col[t] >= 0 ? L[col[t]] : null);
    const frota = texto(v("Frota"));
    const destino = texto(v("Destino"));
    if (!frota || frota === "Frota") continue;
    if (!destino && !texto(v("Pedida em"))) continue;

    const m = {
      ...moldeMovimentacao(),
      id: `M-${String(++n).padStart(4, "0")}`,
      frota,
      destino,
      para_que: texto(v("Para quê")),
      pedida_em: paraISO(v("Pedida em")),
      prometida_para: paraISO(v("Prometida para")),
      chegou_em: paraISO(v("Chegou em")),
      quem_prometeu: texto(v("Quem prometeu")) || "Operação",
      obs: texto(v("Obs")),
    };
    // A planilha é o registro do próprio PCM: o que ela diz que chegou já foi
    // conferido por ele. Só o que a operação concluir NO SITE espera aprovação.
    m.aprovada = !!m.chegou_em;

    // A situação da planilha é digitada à mão. Em vez de confiar nela ou
    // descartá-la calado, comparo com o que as datas dizem e guardo a
    // diferença para ele ver — é como se descobre que a coluna vinha mentindo.
    const escrita = texto(v("Situação"));
    const calculada = situacaoMovimentacao(m);
    if (escrita && situacaoMovNova(escrita).toLowerCase() !== calculada.toLowerCase()) {
      divergencias.push({ frota, destino, escrita, calculada, linha: r + 1 });
    }
    movimentacoes.push(m);
  }
  return { movimentacoes, divergencias };
}

// ── fechamento das semanas ──────────────────────────────────────────────────
//
// O quadro "FECHAMENTO DAS SEMANAS" da aba Resultados: na sexta, o PCM digitava
// na coluna amarela o número da semana, e a partir daí ele não mudava mais.
// Só o REGISTRADO interessa aqui — o calculado ao vivo o site calcula sozinho.

export function lerFechamentos(abas, anoPadrao) {
  const aba = abas.find(a => /^resultados$/i.test(String(a.nome).trim()));
  if (!aba) return [];
  const L = aba.linhas;
  const iTit = L.findIndex(l => (l || []).some(c => /FECHAMENTO DAS SEMANAS/i.test(texto(c))));
  if (iTit < 0) return [];
  const norm = c => texto(c).replace(/\s+/g, " ").toLowerCase();
  let iCab = -1;
  for (let r = iTit + 1; r < Math.min(L.length, iTit + 8); r++) {
    const l = (L[r] || []).map(norm);
    if (l.includes("semana") && l.some(c => c.includes("registrad"))) { iCab = r; break; }
  }
  if (iCab < 0) return [];
  const cab = (L[iCab] || []).map(norm);
  const col = {
    semana: cab.indexOf("semana"),
    de: cab.indexOf("de"),
    aderencia: cab.findIndex(c => c.includes("aderência registrada") || c.includes("aderencia registrada")),
    cumprimento: cab.findIndex(c => c.includes("cumprimento registrado")),
    obs: cab.findIndex(c => c.startsWith("observa")),
  };
  const pct = v => {
    if (v == null || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const n = Number(String(v).replace("%", "").replace(",", ".").trim());
    if (!Number.isFinite(n)) return null;
    return /%/.test(String(v)) || n > 1 ? n / 100 : n;
  };

  const lidos = [];
  for (let r = iCab + 1; r < L.length; r++) {
    const l = L[r] || [];
    const semana = typeof l[col.semana] === "number" ? l[col.semana] : numero(l[col.semana]);
    if (!semana) break;                      // acabou a tabela
    const aderencia = col.aderencia >= 0 ? pct(l[col.aderencia]) : null;
    const cumprimento = col.cumprimento >= 0 ? pct(l[col.cumprimento]) : null;
    if (aderencia == null && cumprimento == null) continue;   // amarela vazia: não fechada
    const de = col.de >= 0 ? paraISO(l[col.de]) : "";
    const ano = de ? semanaISO(de).ano : anoPadrao;
    lidos.push({ ano, semana, aderencia, cumprimento, obs: col.obs >= 0 ? texto(l[col.obs]) : "" });
  }
  return lidos;
}

// ── preventivas do mês ──────────────────────────────────────────────────────
//
// A aba tem DUAS tabelas: o plano do mês, em cima, e no pé o quadro "FORA DO
// PLANO", com frotas que estão no mapa mas não entram na conta (já realizada,
// sem preventiva, vence no mês seguinte). Ler a aba até o fim como uma tabela
// só trazia o título do quadro e as frotas de fora como preventivas a fazer —
// era o 37 no lugar de 29 linhas. Aqui cada tabela é lida com o seu cabeçalho.

const FORA_DO_PLANO = /^fora do plano/i;

// O Status da planilha é lista fechada. O que vier diferente é texto livre de
// versão antiga da aba: vira observação, como antes.
const STATUS_PREV = {
  "em andamento": { em_andamento: true },
  "realizada": { realizada: true },
  "reprogramada": { adiada: true },
  "cancelada": { cancelada: true },
};

const chaveFrota = f => texto(f).toUpperCase().replace(/\s+/g, " ").trim();

/** Lê a aba Preventivas.
 *
 *  `existentes` são as preventivas que o site já tem. Cada linha casa com a
 *  do MESMO mês e da MESMA frota (a aba tem uma linha por frota), e reaproveita
 *  o ID dela: inserir uma linha no meio da planilha não pode fazer a
 *  disponibilidade que a operação deu para a F-745 cair na F-695. Devolve
 *  também as do mês que vieram de planilha e não estão mais na aba (`sairam`):
 *  a tela mostra antes de tirar. */
export function lerPreventivas(abas, existentes = []) {
  const aba = abas.find(a => /^Preventivas/i.test(a.nome));
  if (!aba) return { preventivas: [], fora: [], sairam: [], mes: "" };
  const mes = (aba.nome.match(/([A-Za-zçÇ]{3})-?(\d{2})/) || [, "", ""]).slice(1).join("-");
  const iCab = acharCabecalho(aba.linhas);
  const iFora = aba.linhas.findIndex((L, i) => i > iCab &&
    (L || []).some(v => FORA_DO_PLANO.test(texto(v))));
  const fimPlano = iFora >= 0 ? iFora : aba.linhas.length;

  // a inspeção do mês (07/12/2026) não é linha desta aba: a frota que tem as
  // duas não pode ter a inspeção atualizada (ou tirada) pela planilha
  const doMes = existentes.filter(p => p.mes === mes && !p.excluida && !p.inspecao);
  const porFrota = new Map();
  for (const p of doMes) if (!porFrota.has(chaveFrota(p.frota))) porFrota.set(chaveFrota(p.frota), p.id);
  const todosIds = new Set(existentes.map(p => p.id));
  const usados = new Set();
  const idDe = frota => {
    const ja = porFrota.get(chaveFrota(frota));
    if (ja && !usados.has(ja)) { usados.add(ja); return ja; }
    const base = `P-${mes}-${texto(frota).replace(/\s+/g, "")}`;
    let id = base, n = 2;
    while (usados.has(id) || todosIds.has(id)) id = `${base}-${n++}`;
    usados.add(id);
    return id;
  };

  // ── o plano do mês
  const achar = localizador(aba.linhas[iCab] || []);
  const col = {};
  for (const t of ["Frota", "Equipamento", "Local", "Preventivas", "Qtd.", "Vence",
    "Prazo do Service", "Disponível em", "Dia da parada", "Onde fazer",
    "Situação", "Status", "Realizada em", "OS", "Pendências", "HH prev.",
    "Se não sair", "Observação"]) col[t] = achar(t);

  const preventivas = [];
  for (let r = iCab + 1; r < fimPlano; r++) {
    const L = aba.linhas[r] || [];
    const v = t => (col[t] >= 0 ? L[col[t]] : null);
    const frota = texto(v("Frota"));
    if (!frota || frota === "Frota") continue;

    // "Agora" e uma data moram na mesma coluna da planilha, e por isso ela não
    // pode ser ordenada nem comparada. Aqui viram duas coisas: uma marca e uma
    // data.
    const disp = v("Disponível em");
    const dispTexto = texto(disp);
    const dispData = paraISO(disp);
    const agora = !dispData && /agora|dispon|livre|j[áa]/i.test(dispTexto);

    const statusTexto = texto(v("Status"));
    const status = STATUS_PREV[statusTexto.toLowerCase()] || {};
    const obs = [texto(v("Observação"))].filter(Boolean);
    if (statusTexto && !STATUS_PREV[statusTexto.toLowerCase()]) obs.push(statusTexto);

    const prazo = v("Prazo do Service");
    const realizada = paraISO(v("Realizada em"));

    preventivas.push({
      ...moldePreventiva(),
      id: idDe(frota),
      frota,
      equipamento: texto(v("Equipamento")),
      local: texto(v("Local")),
      plano: texto(v("Preventivas")),
      qtd: numero(v("Qtd.")) || 1,
      vence: paraISO(v("Vence")),
      prazo_service: paraISO(prazo),
      prazo_service_texto: paraISO(prazo) ? "" : texto(prazo),
      mes,
      disponivel_agora: agora,
      disponivel_em: dispData,
      dia_parada: paraISO(v("Dia da parada")),
      onde_fazer: texto(v("Onde fazer")),
      os: normalizarOS(v("OS")),
      hh: Number(v("HH prev.")) || 0,
      pendencias: numero(v("Pendências")) || 0,
      realizada_em: realizada,
      // "Realizada" no Status sem a data: conta como feita, como na planilha,
      // e a data continua faltando — ninguém a inventa.
      realizada_sem_data: !!status.realizada && !realizada,
      em_andamento: !!status.em_andamento,
      adiada: !!status.adiada,
      cancelada: !!status.cancelada,
      motivo: texto(v("Se não sair")),
      obs: obs.join(" · "),
    });
  }

  // ── o quadro do pé: está no mapa, não entra na conta
  const fora = [];
  if (iFora >= 0) {
    let iCabFora = -1;
    for (let r = iFora + 1; r < aba.linhas.length; r++) {
      if ((aba.linhas[r] || []).some(v => texto(v) === "Frota")) { iCabFora = r; break; }
    }
    if (iCabFora >= 0) {
      const acharF = localizador(aba.linhas[iCabFora] || []);
      const cf = {};
      for (const t of ["Frota", "Equipamento", "Local", "Preventivas", "Qtd.",
        "Por que está fora", "Observação"]) cf[t] = acharF(t);
      for (let r = iCabFora + 1; r < aba.linhas.length; r++) {
        const L = aba.linhas[r] || [];
        const v = t => (cf[t] >= 0 ? L[cf[t]] : null);
        const frota = texto(v("Frota"));
        if (!frota || frota === "Frota") continue;
        fora.push({
          ...moldePreventiva(),
          id: idDe(frota),
          frota,
          equipamento: texto(v("Equipamento")),
          local: texto(v("Local")),
          plano: texto(v("Preventivas")),
          qtd: numero(v("Qtd.")) || 1,
          mes,
          fora: true,
          por_que_fora: texto(v("Por que está fora")),
          obs: texto(v("Observação")),
        });
      }
    }
  }

  const sairam = doMes.filter(p => p.fonte && !usados.has(p.id));
  return { preventivas, fora, sairam, mes };
}

function clientesPorFrota(abas) {
  const m = new Map();
  const aba = abas.find(a => a.nome === "Listas");
  if (!aba) return m;
  const iCab = acharCabecalho(aba.linhas);
  const cab = aba.linhas[iCab] || [];
  let cf = -1, cc = -1;
  cab.forEach((t, i) => {
    const s = texto(t);
    if (s === "Frotas") cf = i;
    if (s.startsWith("Cliente")) cc = i;
  });
  if (cf < 0 || cc < 0) return m;
  for (let r = iCab + 1; r < aba.linhas.length; r++) {
    const L = aba.linhas[r] || [];
    const f = texto(L[cf]), c = texto(L[cc]);
    if (f && c) m.set(f, c);
  }
  return m;
}

// ── a base do Protheus ──────────────────────────────────────────────────────

/** Os campos que o sistema entende. O export do Protheus chama cada um de um
 *  jeito; a tela de mapeamento liga um ao outro e guarda a ligação. */
export const CAMPOS_PROTHEUS = [
  { k: "os", rotulo: "Número da OS", obrigatorio: true,
    pistas: ["os", "ordem", "numero os", "num os", "ordem de servico", "ordem servico"] },
  { k: "frota", rotulo: "Frota / equipamento", obrigatorio: true,
    pistas: ["frota", "equipamento", "bem", "veiculo", "placa", "tag"] },
  { k: "atividade", rotulo: "Descrição do serviço", obrigatorio: true,
    pistas: ["descricao", "servico", "atividade", "ocorrencia", "observacao"] },
  { k: "servico", rotulo: "Grupo / sistema", obrigatorio: false,
    pistas: ["grupo", "sistema", "conjunto", "familia", "classe"] },
  { k: "tipo", rotulo: "Tipo de manutenção", obrigatorio: false,
    pistas: ["tipo", "natureza", "manutencao"] },
  { k: "situacao", rotulo: "Situação no Protheus", obrigatorio: false,
    pistas: ["situacao", "status", "estado"] },
  { k: "abertura", rotulo: "Data de abertura", obrigatorio: false,
    pistas: ["abertura", "emissao", "data abertura", "dt abertura", "inicio"] },
  { k: "fechamento", rotulo: "Data de encerramento", obrigatorio: false,
    pistas: ["fechamento", "encerramento", "conclusao", "termino", "fim", "baixa"] },
];

const SEM_ACENTO = s => texto(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Chute inicial do mapeamento, olhando o cabeçalho. É sugestão: a tela mostra
 *  cada ligação e ele confirma. */
export function sugerirMapa(cab) {
  const nomes = cab.map(SEM_ACENTO);
  const mapa = {};
  for (const campo of CAMPOS_PROTHEUS) {
    let achou = -1;
    for (const pista of campo.pistas) {
      achou = nomes.findIndex(n => n && (n === pista || n.includes(pista)));
      if (achou >= 0) break;
    }
    if (achou >= 0 && !Object.values(mapa).includes(achou)) mapa[campo.k] = achou;
  }
  return mapa;
}

// Palavras com que um export costuma dizer que a ordem acabou. Fica curta de
// propósito: na dúvida a OS entra como ABERTA, porque propor baixa de serviço
// que não saiu é pior do que deixar de propor.
const ENCERRADA = /\b(encerrad|fechad|conclu|finalizad|baixad|realizad)/i;

export function lerProtheus(linhas, iCab, mapa) {
  const registros = [];
  for (let r = iCab + 1; r < linhas.length; r++) {
    const L = linhas[r] || [];
    const v = k => (mapa[k] >= 0 && mapa[k] != null ? L[mapa[k]] : null);
    const os = normalizarOS(v("os"));
    const frota = texto(v("frota"));
    const ativ = texto(v("atividade"));
    if (!os && !frota && !ativ) continue;
    const situacao = texto(v("situacao"));
    const fechamento = paraISO(v("fechamento"));
    registros.push({
      linha: r + 1, os, frota, atividade: ativ,
      servico: texto(v("servico")),
      tipo: texto(v("tipo")),
      situacao,
      abertura: paraISO(v("abertura")),
      fechamento,
      encerrada: !!fechamento || ENCERRADA.test(situacao),
    });
  }
  return registros;
}

/** O cruzamento. Não grava nada — devolve o que faria, para a prévia mostrar.
 *
 *  Casa primeiro pela OS, que é o único identificador que as duas pontas
 *  compartilham. Quando a OS é nova, ainda procura a MESMA atividade na mesma
 *  frota sem OS: é o caso real de serviço já anotado aqui e aberto no Protheus
 *  depois, e criar linha nova ali duplicaria o trabalho em vez de completá-lo. */
export function reconciliar(registros, atividades) {
  // Uma OS cobre várias atividades: na planilha de hoje há ordem com três
  // linhas embaixo dela. Por isso o índice guarda lista, e não a primeira que
  // aparecer — pegar só a primeira daria baixa em uma e deixaria as outras
  // abertas sem ninguém notar.
  const porOS = new Map();
  const guardar = (os, a) => {
    if (!os) return;
    if (!porOS.has(os)) porOS.set(os, []);
    porOS.get(os).push(a);
  };
  for (const a of atividades) {
    guardar(a.os, a);
    for (const o of a.os_outras || []) guardar(o, a);
  }
  const porChave = indexarPorChave(atividades.filter(a => !a.os));

  const r = { novas: [], vincular: [], divergentes: [], baixas: [],
    conhecidas: [], sem_os: [] };

  for (const reg of registros) {
    if (!reg.os) { r.sem_os.push(reg); continue; }

    const iguais = porOS.get(reg.os) || [];
    if (iguais.length) {
      // Frota diferente com a mesma OS é contradição entre as duas fontes.
      // Avisa e não sobrescreve: quem decide qual está certa é ele.
      const batem = iguais.filter(a => !reg.frota || !a.frota ||
        SEM_ACENTO(reg.frota) === SEM_ACENTO(a.frota));
      if (!batem.length) {
        r.divergentes.push({ reg, atividades: iguais, campo: "frota",
          aqui: [...new Set(iguais.map(a => a.frota))].join(", "), la: reg.frota });
        continue;
      }
      const abertas = batem.filter(a => !a.concluida_em && !a.cancelada);
      if (reg.encerrada && abertas.length) {
        for (const a of abertas) {
          r.baixas.push({ reg, atividade: a, em: reg.fechamento || "" });
        }
        continue;
      }
      r.conhecidas.push({ reg, atividades: batem });
      continue;
    }

    // OS que não existe aqui, mas cuja atividade talvez exista sem OS: é o
    // serviço anotado antes e aberto no Protheus depois. Criar linha nova
    // duplicaria o trabalho em vez de completá-lo.
    const candidatas = (porChave.get(chave(reg.frota, reg.atividade)) || [])
      .filter(a => !a.concluida_em && !a.cancelada);
    if (candidatas.length) {
      r.vincular.push({ reg, atividade: candidatas[0], candidatas });
      continue;
    }
    r.novas.push(reg);
  }
  return r;
}

/** Os registros novos viram atividades — sem semana, sem executante, sem data.
 *  Entram na carteira, que é onde trabalho não programado tem de estar. */
export function registroParaAtividade(reg, clientes) {
  const a = {
    ...molde(),
    os: reg.os,
    frota: reg.frota,
    cliente: (clientes && clientes.get(reg.frota)) || "",
    servico: reg.servico,
    atividade: reg.atividade,
    tipo: normalizarTipo(reg.tipo),
    origem: "Programada",
    obs: reg.abertura ? `Aberta no Protheus em ${brl(reg.abertura)}` : "",
  };
  if (reg.encerrada && reg.fechamento) {
    a.concluida_em = reg.fechamento;
    const s = semanaISO(reg.fechamento);
    if (s) { a.ano = s.ano; a.semana = s.semana; }
  }
  return a;
}

function normalizarTipo(t) {
  const s = SEM_ACENTO(t);
  if (!s) return "Corretiva";
  if (s.includes("prevent")) return "Preventiva";
  if (s.includes("corret")) return "Corretiva";
  if (s.includes("inspe")) return "Inspeção";
  if (s.includes("predit")) return "Preditiva";
  if (s.includes("borrach") || s.includes("pneu")) return "Borracharia";
  if (s.includes("melhor")) return "Melhoria";
  return "Não classificado";
}

export function brl(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}
