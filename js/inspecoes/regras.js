// As regras das inspeções do lado do site (15/12/2026, pedido do Mateus): os nomes, as contas e o que falta para
// concluir. O banco confere tudo de novo (sql/09_inspecoes.sql) — o que está aqui é para a pessoa saber antes de
// tentar, e com as mesmas palavras. Puro: sem tela e sem rede, o teste roda em node (testes/rodar.js).
//
// Duas contas que não se misturam (regra do Mateus): os COMPONENTES avaliados (cada linha do checklist, com uma
// resposta só) e as IRREGULARIDADES registradas (um componente pode ter mais de uma, e as adicionais não são do
// checklist). Uma tela que soma as duas está errada.

import { chaveFrota } from "../texto.js";

export const RESULTADOS = {
  pendente: "Não inspecionado",
  ok: "OK",
  irregular: "Irregularidade",
  na: "Não se aplica",
};

/** As situações do tratamento, na ordem do pedido (a mesma do banco). */
export const SITUACOES = [
  ["aguardando_analise", "Aguardando análise"],
  ["em_tratativa", "Em tratativa"],
  ["aguardando_material", "Aguardando material"],
  ["aguardando_fornecedor", "Aguardando fornecedor"],
  ["aguardando_programacao", "Aguardando programação"],
  ["concluida", "Concluída"],
  ["em_observacao", "Em observação"],
];
const NOME_SITUACAO = Object.fromEntries(SITUACOES);
export const rotuloSituacao = s => NOME_SITUACAO[s] || s || "—";
/** Em aberto para o PCM: tudo menos a concluída. "Em observação" continua na fila (alguém acompanha). */
export const tratamentoAberto = s => s !== "concluida";

export const SITUACOES_INSPECAO = { rascunho: "Rascunho", concluida: "Concluída", descartada: "Descartada" };

/** Prioridade 1, 2 ou 3, como no resto do site (P1 é a mais urgente). */
export const PRIORIDADES = [1, 2, 3];
export const prioridadeValida = p => { const n = Number(p); return n === 1 || n === 2 || n === 3 ? n : null; };
export const rotuloPrioridade = p => prioridadeValida(p) ? "P" + prioridadeValida(p) : "Sem prioridade";

/** Os tamanhos que o banco aceita (os `check` do sql/09): a tela corta antes, para o banco não recusar. */
export const LIMITES = { frota: 40, tipo_veiculo: 60, local: 120, obs_gerais: 4000, justificativa: 1000,
  observacao: 2000, descricao: 2000, componente: 120, grupo: 80, analise: 4000, encaminhamento: 200,
  responsavel: 120, fornecedor: 120, os_protheus: 40, nome_modelo: 80, nome_grupo: 80, nome_componente: 120 };

/** Os campos do tratamento que o histórico registra, com o nome que a tela mostra. */
export const CAMPOS_TRATAMENTO = {
  entrada: "Entrou na fila",
  situacao: "Situação",
  analise: "Análise",
  encaminhamento: "Encaminhamento",
  responsavel: "Responsável",
  fornecedor: "Fornecedor",
  os_protheus: "OS do Protheus",
  proxima_parada: "Na próxima parada",
};

/** Um identificador novo para o que nasce no aparelho (inspeção, irregularidade, foto, relatório): o reenvio sem
 *  sinal não duplica, porque o banco já conhece o id. */
export function novoId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const texto = v => String(v == null ? "" : v);
const vazio = v => !texto(v).trim();

/** A frota como a pessoa digitou, limpa: sem espaço sobrando, letras em maiúsculas. Não completa nem troca nada. */
export const limparFrota = t => texto(t).trim().replace(/\s+/g, " ").toUpperCase();

/** As frotas da Nova inspeção (a função `frotas_inspecao` do banco: a fita e o cadastro antigo `veiculos`), uma
 *  por frota: o banco junta pela grafia sem pontuação, e aqui ainda pelo número sem o F e os zeros da frente
 *  (`chaveFrota`, a mesma das telas). Fica a grafia da fita (é a que a equipe usa) e o tipo do cadastro. */
export function juntarFrotas(linhas = []) {
  const por = new Map();
  for (const l of linhas) {
    const frota = texto(l && l.frota).trim();
    const k = chaveFrota(frota);
    if (!k) continue;
    const ja = por.get(k);
    if (!ja) { por.set(k, { frota, tipo: texto(l.tipo).trim(), na_fita: !!l.na_fita, no_cadastro: !!l.no_cadastro }); continue; }
    if (l.na_fita && !ja.na_fita) ja.frota = frota;
    ja.na_fita = ja.na_fita || !!l.na_fita;
    ja.no_cadastro = ja.no_cadastro || !!l.no_cadastro;
    if (!ja.tipo && texto(l.tipo).trim()) ja.tipo = texto(l.tipo).trim();
  }
  return [...por.values()].sort((a, b) => a.frota.localeCompare(b.frota, "pt-BR", { numeric: true }));
}

/** A frota digitada está na lista? Devolve a da lista (com o tipo) ou null. */
export function acharFrota(digitada, lista = []) {
  const k = chaveFrota(digitada);
  return k ? lista.find(f => chaveFrota(f.frota) === k) || null : null;
}

// ── o checklist ────────────────────────────────────────────────────────────

/** O modelo de checklist da inspeção, como o banco escolhe (sql/09, `insp_antes_inspecao`): o ativo do tipo do
 *  veículo, se houver; senão o geral (sem tipo). Empate: pelo nome. */
export function modeloPara(modelos = [], tipoVeiculo = "") {
  const tipo = texto(tipoVeiculo).trim();
  const cands = modelos.filter(m => m.ativo && (m.tipo_veiculo == null || (tipo && m.tipo_veiculo === tipo)));
  cands.sort((a, b) => (Number(b.tipo_veiculo != null) - Number(a.tipo_veiculo != null)) ||
    texto(a.nome).localeCompare(texto(b.nome)));
  return cands[0] || null;
}

/** Os itens de uma inspeção nova: os componentes ativos dos grupos ativos do modelo, como o banco copia. */
export function itensDoModelo(modeloId, grupos = [], componentes = []) {
  const gs = new Map(grupos.filter(g => g.modelo_id === modeloId && g.ativo).map(g => [g.id, g]));
  return ordenarItens(componentes.filter(c => c.ativo && gs.has(c.grupo_id)).map(c => {
    const g = gs.get(c.grupo_id);
    return { componente_id: c.id, grupo: g.nome, componente: c.nome, ordem_grupo: g.ordem, ordem: c.ordem,
      obrigatorio: c.obrigatorio !== false, resultado: "pendente", justificativa: "", observacao: "" };
  }));
}

export function ordenarItens(itens) {
  return itens.slice().sort((a, b) => (a.ordem_grupo - b.ordem_grupo) || texto(a.grupo).localeCompare(texto(b.grupo)) ||
    (a.ordem - b.ordem) || texto(a.componente).localeCompare(texto(b.componente)));
}

/** Os itens em grupos, na ordem do checklist: [{ grupo, itens, total, respondidos, irregulares, faltam }]. `faltam`
 *  são os obrigatórios sem resposta. Um grupo sem componente não aparece (não há o que responder). */
export function emGrupos(itens = []) {
  const grupos = [];
  let atual = null;
  for (const x of ordenarItens(itens)) {
    if (!atual || atual.grupo !== x.grupo) {
      atual = { grupo: x.grupo, itens: [], total: 0, respondidos: 0, irregulares: 0, faltam: 0 };
      grupos.push(atual);
    }
    atual.itens.push(x);
    atual.total++;
    if (x.resultado !== "pendente") atual.respondidos++;
    if (x.resultado === "irregular") atual.irregulares++;
    if (x.resultado === "pendente" && x.obrigatorio) atual.faltam++;
  }
  return grupos;
}

// ── as contas ──────────────────────────────────────────────────────────────

/** Os números de uma inspeção. Componentes: `total` do checklist; `avaliados` = OK + com irregularidade (os que
 *  foram olhados); `na` e `naoInspecionados` à parte; `respondidos` (avaliados + N/A) é só o andamento da tela.
 *  Irregularidades: os registros, do checklist e adicionais, e por prioridade. */
export function contar({ itens = [], irregularidades = [], fotos = [] } = {}) {
  const c = { total: itens.length, ok: 0, irregulares: 0, na: 0, naoInspecionados: 0, obrigatoriosPendentes: 0,
    avaliados: 0, respondidos: 0,
    irregularidades: irregularidades.length, irrChecklist: 0, irrAdicionais: 0, p1: 0, p2: 0, p3: 0, semPrioridade: 0,
    fotos: fotos.length };
  for (const x of itens) {
    if (x.resultado === "ok") c.ok++;
    else if (x.resultado === "irregular") c.irregulares++;
    else if (x.resultado === "na") c.na++;
    else { c.naoInspecionados++; if (x.obrigatorio) c.obrigatoriosPendentes++; }
  }
  c.avaliados = c.ok + c.irregulares;
  c.respondidos = c.avaliados + c.na;
  for (const r of irregularidades) {
    if (r.origem === "adicional") c.irrAdicionais++; else c.irrChecklist++;
    if (r.prioridade === 1) c.p1++;
    else if (r.prioridade === 2) c.p2++;
    else if (r.prioridade === 3) c.p3++;
    else c.semPrioridade++;
  }
  return c;
}

/** Os mesmos números a partir de uma linha da vista `inspecoes_resumo` (a lista do Histórico). */
export function contarDoResumo(l = {}) {
  const n = k => Number(l[k]) || 0;
  const c = { total: n("itens_total"), ok: n("itens_ok"), irregulares: n("itens_irregulares"), na: n("itens_na"),
    naoInspecionados: n("itens_pendentes"), obrigatoriosPendentes: n("itens_obrigatorios_pendentes"),
    irrChecklist: n("irr_checklist"), irrAdicionais: n("irr_adicionais"),
    p1: n("irr_p1"), p2: n("irr_p2"), p3: n("irr_p3"), fotos: n("fotos"), irrConcluidas: n("irr_concluidas") };
  c.avaliados = c.ok + c.irregulares;
  c.respondidos = c.avaliados + c.na;
  c.irregularidades = c.irrChecklist + c.irrAdicionais;
  c.semPrioridade = Math.max(0, c.irregularidades - c.p1 - c.p2 - c.p3);
  return c;
}

// ── o que falta para concluir ──────────────────────────────────────────────

/** Tudo o que impede concluir, um por linha, com onde está (para a tela levar até lá). As mesmas regras do banco
 *  (`insp_antes_inspecao`): obrigatório sem resposta; "não se aplica" sem justificativa; item irregular sem o
 *  registro da irregularidade; irregularidade sem descrição ou sem prioridade; irregularidade do checklist presa a
 *  um item que não está irregular. Irregularidade não impede concluir — é para isso que a inspeção existe. */
export function faltasParaConcluir({ itens = [], irregularidades = [] } = {}) {
  const faltas = [];
  const comRegistro = new Set(irregularidades.filter(r => r.origem === "checklist").map(r => r.componente_id));
  const irregulares = new Set(itens.filter(x => x.resultado === "irregular").map(x => x.componente_id));
  for (const x of ordenarItens(itens)) {
    const onde = `${x.grupo} · ${x.componente}`;
    if (x.resultado === "pendente" && x.obrigatorio) {
      faltas.push({ tipo: "sem_resposta", componente_id: x.componente_id, texto: `${onde}: sem resposta` });
    } else if (x.resultado === "na" && vazio(x.justificativa)) {
      faltas.push({ tipo: "na_sem_justificativa", componente_id: x.componente_id,
        texto: `${onde}: "não se aplica" sem justificativa` });
    } else if (x.resultado === "irregular" && !comRegistro.has(x.componente_id)) {
      faltas.push({ tipo: "irregular_sem_registro", componente_id: x.componente_id,
        texto: `${onde}: marcado com irregularidade, sem o registro dela` });
    }
  }
  for (const r of irregularidades) {
    const onde = r.origem === "adicional" ? `Adicional · ${texto(r.componente).trim() || "sem componente"}` :
      `${r.grupo} · ${r.componente}`;
    const falta = [];
    if (vazio(r.descricao)) falta.push("a descrição");
    if (!(r.prioridade === 1 || r.prioridade === 2 || r.prioridade === 3)) falta.push("a prioridade");
    if (falta.length) {
      faltas.push({ tipo: "irregularidade_incompleta", irregularidade_id: r.id, componente_id: r.componente_id || null,
        texto: `${onde}: falta ${falta.join(" e ")}` });
    }
    if (r.origem === "checklist" && !irregulares.has(r.componente_id)) {
      faltas.push({ tipo: "irregularidade_solta", irregularidade_id: r.id, componente_id: r.componente_id,
        texto: `${onde}: a irregularidade está registrada, mas o item não está marcado como irregular` });
    }
  }
  return faltas;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** As faltas em uma frase, com as palavras do banco ("Ainda não dá para concluir: …"): a tela e o banco dizem o
 *  mesmo. Vazio quando dá para concluir. */
export function fraseDasFaltas(faltas = []) {
  const n = t => faltas.filter(f => f.tipo === t).length;
  const partes = [];
  const pend = n("sem_resposta"), na = n("na_sem_justificativa"), sem = n("irregular_sem_registro");
  const inc = n("irregularidade_incompleta"), soltas = n("irregularidade_solta");
  if (pend) partes.push(`${plural(pend, "item", "itens")} obrigatório${pend === 1 ? "" : "s"} sem resposta`);
  if (na) partes.push(`${na} "não se aplica" sem justificativa`);
  if (sem) partes.push(`${plural(sem, "item", "itens")} com irregularidade sem o registro dela`);
  if (inc) partes.push(`${plural(inc, "irregularidade", "irregularidades")} sem descrição ou prioridade`);
  if (soltas) partes.push(`${plural(soltas, "irregularidade", "irregularidades")} presa${soltas === 1 ? "" : "s"} a item que não está irregular`);
  return partes.length ? `Ainda não dá para concluir: ${partes.join("; ")}.` : "";
}

// ── a lista de inspeções ───────────────────────────────────────────────────

/** Os filtros do Histórico sobre as linhas da vista `inspecoes_resumo` (o banco já trouxe as do período). `frota`
 *  acha pelo número como as outras telas; `prioridade` é "tem alguma irregularidade dessa prioridade". */
export function filtrarInspecoes(linhas = [], { frota = "", inspetor = "", situacao = "", prioridade = "" } = {}) {
  const k = chaveFrota(frota);
  return linhas.filter(l => {
    if (k && !chaveFrota(l.frota).includes(k)) return false;
    if (inspetor && l.inspetor !== inspetor) return false;
    if (situacao && l.situacao !== situacao) return false;
    if (prioridade && !(Number(l["irr_p" + prioridade]) > 0)) return false;
    return true;
  });
}

/** Quem tem rascunho aberto há mais de `dias` dias (a lista avisa: rascunho esquecido não vai para o PCM). */
export function rascunhoParado(insp, agora = Date.now(), dias = 3) {
  if (!insp || insp.situacao !== "rascunho") return false;
  const em = Date.parse(insp.atualizado_em || insp.iniciada_em || "");
  return Number.isFinite(em) && agora - em > dias * 86400e3;
}

/** O nome do arquivo do relatório: o número, a versão e a tentativa (a tentativa nova não passa por cima de um
 *  arquivo que talvez tenha subido pela metade: o Storage recusa gravar por cima). */
export function caminhoRelatorio(inspecaoId, numero, versao, tentativa = 1) {
  const base = texto(numero).replace(/[^0-9A-Za-z-]/g, "") || "inspecao";
  return `relatorios/${inspecaoId}/${base}-v${versao}-${tentativa}.pdf`;
}

/** O nome com que o PDF é baixado: o número, a frota e a versão. */
export function nomeDoPDF(insp, versao) {
  const frota = texto(insp && insp.frota).replace(/[^0-9A-Za-z-]+/g, "-").replace(/^-|-$/g, "");
  return `${texto(insp && insp.numero) || "inspecao"}${frota ? "-frota-" + frota : ""}-v${versao}.pdf`;
}
