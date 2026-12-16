// As regras das inspeções do lado do site (15/12/2026, pedido do Mateus): os nomes, as contas e o que falta para
// concluir. O banco confere tudo de novo (sql/09_inspecoes.sql e sql/10_inspecao_livre.sql) — o que está aqui é para
// a pessoa saber antes de tentar, e com as mesmas palavras. Puro: sem tela e sem rede, o teste roda em node
// (testes/rodar.js).
//
// A inspeção é feita de REGISTROS (a segunda etapa, 15/12/2026): cada componente que o inspetor olhou, com a
// condição (OK, Irregularidade ou, no checklist, Não se aplica), a descrição, a observação técnica, a prioridade e
// as fotos. O registro é livre (o sistema e o componente que a pessoa escreve) ou vem do checklist de referência
// (o componente cadastrado). O checklist não obriga nada: o que não foi olhado fica "não avaliado".
//
// Três contas que não se misturam (regra do Mateus): os REGISTROS, os COMPONENTES do checklist avaliados (quando a
// inspeção usa o checklist) e as IRREGULARIDADES registradas (a fila do PCM). Uma tela que soma duas está errada.

import { chaveFrota, busca } from "../texto.js";

export const RESULTADOS = {
  pendente: "Não avaliado",
  ok: "OK",
  irregular: "Irregularidade",
  na: "Não se aplica",
};

/** A forma da inspeção: livre (o inspetor escreve o que olhou) ou com o checklist de referência. */
export const MODOS = { livre: "Livre", checklist: "Checklist de referência" };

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

/** Um identificador novo para o que nasce no aparelho (inspeção, registro, irregularidade, foto, relatório): o
 *  reenvio sem sinal não duplica, porque o banco já conhece o id. */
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
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** A frota como a pessoa digitou, limpa: sem espaço sobrando, letras em maiúsculas. Não completa nem troca nada. */
export const limparFrota = t => texto(t).trim().replace(/\s+/g, " ").toUpperCase();

/** Um nome de sistema ou componente como a pessoa digitou, sem espaço sobrando (o banco limpa igual). */
export const limparNome = t => texto(t).trim().replace(/\s+/g, " ");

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

// ── o checklist de referência ──────────────────────────────────────────────

/** O modelo de checklist da inspeção, como o banco escolhe (sql/09, `insp_antes_inspecao`): o ativo do tipo do
 *  veículo, se houver; senão o geral (sem tipo). Empate: pelo nome. */
export function modeloPara(modelos = [], tipoVeiculo = "") {
  const tipo = texto(tipoVeiculo).trim();
  const cands = modelos.filter(m => m.ativo && (m.tipo_veiculo == null || (tipo && m.tipo_veiculo === tipo)));
  cands.sort((a, b) => (Number(b.tipo_veiculo != null) - Number(a.tipo_veiculo != null)) ||
    texto(a.nome).localeCompare(texto(b.nome)));
  return cands[0] || null;
}

/** Os itens de uma inspeção nova no modo checklist: os componentes ativos dos grupos ativos do modelo, como o banco
 *  copia. O `id` de cada um vem do banco, quando a inspeção chega lá. */
export function itensDoModelo(modeloId, grupos = [], componentes = []) {
  const gs = new Map(grupos.filter(g => g.modelo_id === modeloId && g.ativo).map(g => [g.id, g]));
  return ordenarItens(componentes.filter(c => c.ativo && gs.has(c.grupo_id)).map(c => {
    const g = gs.get(c.grupo_id);
    return { id: null, componente_id: c.id, grupo: g.nome, componente: c.nome, ordem_grupo: g.ordem, ordem: c.ordem,
      obrigatorio: c.obrigatorio !== false, resultado: "pendente", justificativa: "", observacao: "", criado_em: "" };
  }));
}

/** O checklist primeiro (na ordem dele), os registros livres depois (na ordem em que nasceram). */
export function ordenarItens(itens) {
  const livre = x => !x.componente_id;
  return itens.slice().sort((a, b) => (Number(livre(a)) - Number(livre(b))) ||
    (livre(a) ? texto(a.criado_em).localeCompare(texto(b.criado_em)) :
      (a.ordem_grupo - b.ordem_grupo) || texto(a.grupo).localeCompare(texto(b.grupo)) ||
      (a.ordem - b.ordem) || texto(a.componente).localeCompare(texto(b.componente))));
}

/** Os itens do checklist em grupos, na ordem do checklist: [{ grupo, itens, total, avaliados, respondidos,
 *  irregulares }] (o painel de referência; os registros livres não entram). */
export function emGrupos(itens = []) {
  const grupos = [];
  let atual = null;
  for (const x of ordenarItens(itens.filter(x => x.componente_id))) {
    if (!atual || atual.grupo !== x.grupo) {
      atual = { grupo: x.grupo, itens: [], total: 0, avaliados: 0, respondidos: 0, irregulares: 0 };
      grupos.push(atual);
    }
    atual.itens.push(x);
    atual.total++;
    if (x.resultado !== "pendente") atual.respondidos++;
    if (x.resultado === "ok" || x.resultado === "irregular") atual.avaliados++;
    if (x.resultado === "irregular") atual.irregulares++;
  }
  return grupos;
}

/** Os nomes que a tela sugere: os sistemas (os grupos do checklist e os já usados nesta inspeção) e, por sistema, os
 *  componentes cadastrados. Só sugere: a pessoa escreve o que quiser. */
export function sugestoes(ck = {}, itens = []) {
  const ativos = new Map((ck.grupos || []).filter(g => g.ativo).map(g => [g.id, g]));
  const porSistema = new Map();
  const juntar = (sis, comp) => {
    const s = limparNome(sis);
    if (!s) return;
    if (!porSistema.has(s)) porSistema.set(s, new Set());
    if (limparNome(comp)) porSistema.get(s).add(limparNome(comp));
  };
  const ordemGrupo = new Map();
  for (const g of [...ativos.values()].sort((a, b) => (a.ordem - b.ordem) || texto(a.nome).localeCompare(texto(b.nome)))) {
    if (!ordemGrupo.has(g.nome)) ordemGrupo.set(g.nome, ordemGrupo.size);
    juntar(g.nome, "");
  }
  for (const c of (ck.componentes || []).filter(c => c.ativo && ativos.has(c.grupo_id))) juntar(ativos.get(c.grupo_id).nome, c.nome);
  for (const x of itens) juntar(x.grupo, x.componente);
  const sistemas = [...porSistema.keys()].sort((a, b) => ((ordemGrupo.has(a) ? ordemGrupo.get(a) : 1e6) -
    (ordemGrupo.has(b) ? ordemGrupo.get(b) : 1e6)) || a.localeCompare(b, "pt-BR"));
  return {
    sistemas,
    componentes: (sistema) => [...(porSistema.get(limparNome(sistema)) || [])].sort((a, b) => a.localeCompare(b, "pt-BR")),
  };
}

// ── os registros ───────────────────────────────────────────────────────────

/** A chave do registro de um item: o do checklist pelo componente (o id do item vem do banco depois que a inspeção
 *  chega lá), o livre pelo id (que nasce no aparelho). */
export const chaveDoItem = x => x.componente_id ? "c:" + x.componente_id : "i:" + x.id;

/** O registro de uma irregularidade: o item dela (`item_id`); a do checklist de antes, pelo componente; a adicional
 *  de antes, sem item, é um registro sozinha ("s:"). */
export function chaveDaIrregularidade(r, itens = []) {
  if (r.item_id) {
    const x = itens.find(i => i.id === r.item_id);
    return x ? chaveDoItem(x) : "i:" + r.item_id;
  }
  if (r.componente_id) return "c:" + r.componente_id;
  return "s:" + r.id;
}

/** O registro de uma foto: o item (`item_id`), a irregularidade (a de antes) ou o componente do checklist. */
export function chaveDaFoto(f, itens = [], irregularidades = []) {
  if (f.item_id) {
    const x = itens.find(i => i.id === f.item_id);
    return x ? chaveDoItem(x) : "i:" + f.item_id;
  }
  if (f.irregularidade_id) {
    const r = irregularidades.find(r => r.id === f.irregularidade_id);
    return r ? chaveDaIrregularidade(r, itens) : "s:" + f.irregularidade_id;
  }
  if (f.componente_id) return "c:" + f.componente_id;
  return "";
}

/** O item do checklist que ninguém olhou não é registro; com texto, foto ou irregularidade presa, é (e falta a
 *  condição dele). */
const ehRegistro = (x, irrs, fotos) => !x.componente_id || x.resultado !== "pendente" ||
  !vazio(x.observacao) || !vazio(x.justificativa) || irrs > 0 || fotos > 0;

/** Os registros da inspeção, cada um com o que é dele: [{ chave, item, livre, doChecklist, solto, sistema,
 *  componente, resultado, descricao, observacaoTecnica, prioridade, obsItem, irregularidades, fotos }].
 *  `descricao` é o texto principal: na irregularidade, a descrição dela; no OK, a observação do item; no "não se
 *  aplica", o porquê. `solto` é a irregularidade adicional de antes (sem registro). Na ordem: o checklist primeiro,
 *  os livres depois. */
export function registros({ itens = [], irregularidades = [], fotos = [] } = {}) {
  const irrPor = new Map(), fotoPor = new Map();
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const r of irregularidades) add(irrPor, chaveDaIrregularidade(r, itens), r);
  for (const f of fotos) add(fotoPor, chaveDaFoto(f, itens, irregularidades), f);
  const lista = [];
  for (const x of ordenarItens(itens)) {
    const k = chaveDoItem(x);
    const irrs = irrPor.get(k) || [], fs = fotoPor.get(k) || [];
    if (!ehRegistro(x, irrs.length, fs.length)) continue;
    lista.push(montarRegistro(k, x, irrs, fs));
  }
  // as adicionais de antes, sem item: um registro cada, depois dos outros
  const soltas = irregularidades.filter(r => chaveDaIrregularidade(r, itens).startsWith("s:"))
    .sort((a, b) => texto(a.criada_em).localeCompare(texto(b.criada_em)));
  for (const r of soltas) {
    const k = "s:" + r.id;
    lista.push(montarRegistro(k, null, [r], fotoPor.get(k) || []));
  }
  return lista;
}

function montarRegistro(chave, x, irrs, fotos) {
  const r0 = irrs[0] || null;
  const resultado = x ? x.resultado : "irregular";
  const descricao = resultado === "irregular" ? texto(r0 && r0.descricao)
    : resultado === "na" ? texto(x && x.justificativa) : texto(x && x.observacao);
  return {
    chave, item: x, livre: !x || !x.componente_id, doChecklist: !!(x && x.componente_id), solto: !x,
    sistema: limparNome(x ? x.grupo : r0.grupo), componente: limparNome(x ? x.componente : r0.componente),
    resultado, descricao,
    observacaoTecnica: resultado === "irregular" ? texto(r0 && r0.observacao) : "",
    prioridade: resultado === "irregular" ? prioridadeValida(r0 && r0.prioridade) : null,
    // o que o item guardou além da descrição (a observação de antes, num item irregular do checklist)
    obsItem: x && resultado === "irregular" ? texto(x.observacao) : "",
    irregularidades: irrs, fotos,
  };
}

/** O registro está completo para subir? (O livre precisa do sistema, do componente e da condição.) */
export function faltaNoRegistro(x) {
  const f = [];
  if (!x.componente_id) {
    if (vazio(x.grupo)) f.push("o sistema");
    if (vazio(x.componente)) f.push("o componente");
  }
  if (x.resultado === "pendente") f.push("a condição");
  return f;
}

/** Os registros em sistemas, para a tela e o relatório: os sistemas do checklist na ordem dele, os outros na ordem
 *  em que apareceram. "suspensão" e "Suspensão" são o mesmo sistema (como na tela do rascunho); o nome é o do
 *  primeiro registro. [{ sistema, registros, irregularidades }] */
export function emSistemas(regs = []) {
  const por = new Map();
  for (const r of regs) {
    const s = r.sistema || "Sem sistema", k = busca(s);
    if (!por.has(k)) por.set(k, { sistema: s, registros: [], irregularidades: 0, ordem: Infinity, primeiro: por.size });
    const g = por.get(k);
    g.registros.push(r);
    if (r.resultado === "irregular") g.irregularidades += Math.max(1, r.irregularidades.length);
    if (r.item && r.item.componente_id) g.ordem = Math.min(g.ordem, Number(r.item.ordem_grupo) || 0);
  }
  return [...por.values()].sort((a, b) => (a.ordem - b.ordem) || (a.primeiro - b.primeiro))
    .map(({ sistema, registros, irregularidades }) => ({ sistema, registros, irregularidades }));
}

/** O número de cada irregularidade na inspeção (o mesmo no relatório, na ficha e na fila do PCM): na ordem em que
 *  aparecem os registros, sistema por sistema. Map id → 1, 2, 3… */
export function numerosDasIrregularidades(doc = {}) {
  const m = new Map();
  let n = 0;
  for (const g of emSistemas(registros(doc))) for (const r of g.registros) for (const i of r.irregularidades) m.set(i.id, ++n);
  return m;
}

// ── as contas ──────────────────────────────────────────────────────────────

/** Os números de uma inspeção, em três contas que não se somam:
 *  - registros: o que o inspetor registrou (OK, irregular, não se aplica; livres e do checklist);
 *  - checklist: os componentes da referência e quantos foram avaliados (OK + irregularidade), à parte o N/A;
 *  - irregularidades: os registros de irregularidade (a fila do PCM), por origem e por prioridade. */
export function contar({ itens = [], irregularidades = [], fotos = [] } = {}) {
  const c = {
    registros: 0, registrosOk: 0, registrosIrregulares: 0, registrosNA: 0, registrosLivres: 0, incompletos: 0,
    checklistTotal: 0, checklistAvaliados: 0, checklistNA: 0, checklistNaoAvaliados: 0,
    irregularidades: irregularidades.length, irrChecklist: 0, irrAdicionais: 0, p1: 0, p2: 0, p3: 0, semPrioridade: 0,
    fotos: fotos.length,
  };
  for (const r of registros({ itens, irregularidades, fotos })) {
    if (r.resultado === "pendente") { c.incompletos++; continue; }
    if (r.item && !r.item.componente_id && faltaNoRegistro(r.item).length) { c.incompletos++; continue; }
    c.registros++;
    if (r.resultado === "ok") c.registrosOk++;
    else if (r.resultado === "irregular") c.registrosIrregulares++;
    else if (r.resultado === "na") c.registrosNA++;
    if (r.livre) c.registrosLivres++;
  }
  for (const x of itens.filter(x => x.componente_id)) {
    c.checklistTotal++;
    if (x.resultado === "ok" || x.resultado === "irregular") c.checklistAvaliados++;
    else if (x.resultado === "na") c.checklistNA++;
    else c.checklistNaoAvaliados++;
  }
  for (const r of irregularidades) {
    if (r.origem === "adicional") c.irrAdicionais++; else c.irrChecklist++;
    if (r.prioridade === 1) c.p1++;
    else if (r.prioridade === 2) c.p2++;
    else if (r.prioridade === 3) c.p3++;
    else c.semPrioridade++;
  }
  return c;
}

/** Os mesmos números a partir de uma linha da vista `inspecoes_resumo` (o Histórico). Linha de antes do 10 (sem as
 *  colunas novas) conta como checklist inteiro. */
export function contarDoResumo(l = {}) {
  const n = k => Number(l[k]) || 0;
  const tem10 = "registros" in l;
  const c = {
    registros: tem10 ? n("registros") + n("irr_soltas") : n("itens_ok") + n("itens_irregulares") + n("itens_na") + n("irr_adicionais"),
    registrosOk: n("itens_ok"), registrosIrregulares: n("itens_irregulares") + n("irr_soltas"), registrosNA: n("itens_na"),
    registrosLivres: tem10 ? n("registros_livres") + n("irr_soltas") : n("irr_adicionais"), incompletos: 0,
    checklistTotal: tem10 ? n("checklist_total") : n("itens_total"),
    checklistAvaliados: tem10 ? n("checklist_avaliados") : n("itens_ok") + n("itens_irregulares"),
    irrChecklist: n("irr_checklist"), irrAdicionais: n("irr_adicionais"),
    p1: n("irr_p1"), p2: n("irr_p2"), p3: n("irr_p3"), fotos: n("fotos"), irrConcluidas: n("irr_concluidas"),
  };
  c.irregularidades = c.irrChecklist + c.irrAdicionais;
  c.semPrioridade = Math.max(0, c.irregularidades - c.p1 - c.p2 - c.p3);
  return c;
}

/** A forma da inspeção, para mostrar: "Livre" ou "Checklist de referência" (a importada não tem nenhuma). */
export const rotuloModo = (insp) => insp && insp.origem === "importada" ? "Relatório antigo" : MODOS[(insp && insp.modo) || "checklist"];

// ── o que falta para concluir ──────────────────────────────────────────────

/** Tudo o que impede concluir, um por linha, com o registro onde está (para a tela levar até lá). As mesmas regras
 *  do banco (`insp_antes_inspecao` do sql/10): pelo menos um registro; "não se aplica" com o porquê; o registro
 *  irregular com a irregularidade dele; a irregularidade com descrição e prioridade; nenhuma presa a registro que
 *  não está irregular. E as do aparelho, que o banco nem vê: o registro livre sem sistema, componente ou condição.
 *  O checklist não precisa estar completo, e irregularidade não impede concluir. */
export function faltasParaConcluir({ itens = [], irregularidades = [], fotos = [] } = {}) {
  const faltas = [];
  const regs = registros({ itens, irregularidades, fotos });
  const onde = r => `${r.sistema || "Sem sistema"} · ${r.componente || "sem componente"}`;
  // `curto` é o que falta, sem o lugar (a tela mostra dentro do próprio registro); `texto` diz onde
  const falta = (tipo, r, curto, extra = {}) => faltas.push({ tipo, chave: r.chave, curto, texto: `${onde(r)}: ${curto}`, ...extra });
  let completos = 0;
  for (const r of regs) {
    const f0 = r.item ? faltaNoRegistro(r.item) : [];
    if (f0.length) {
      falta("registro_incompleto", r, `falta ${f0.join(", ").replace(/, ([^,]*)$/, " e $1")}`);
      continue;
    }
    completos++;
    if (r.resultado === "na" && vazio(r.item.justificativa)) falta("na_sem_justificativa", r, `"não se aplica" sem o porquê`);
    else if (r.resultado === "irregular" && r.item && !r.irregularidades.length) falta("irregular_sem_registro", r, "irregular, sem a descrição da irregularidade");
    for (const irr of r.irregularidades) {
      const f = [];
      if (vazio(irr.descricao)) f.push("a descrição");
      if (!prioridadeValida(irr.prioridade)) f.push("a prioridade");
      if (f.length) falta("irregularidade_incompleta", r, `falta ${f.join(" e ")} da irregularidade`, { irregularidade_id: irr.id });
      if (r.item && r.item.resultado !== "irregular") {
        falta("irregularidade_solta", r, `tem irregularidade registrada, mas a condição não é "Irregularidade"`, { irregularidade_id: irr.id });
      }
    }
  }
  if (!completos) faltas.unshift({ tipo: "sem_registro", chave: "", curto: "nenhum registro ainda", texto: "Nenhum registro ainda: registre pelo menos um componente." });
  return faltas;
}

/** As faltas em uma frase, com as palavras do banco ("Ainda não dá para concluir: …"): a tela e o banco dizem o
 *  mesmo. Vazio quando dá para concluir. */
export function fraseDasFaltas(faltas = []) {
  const n = t => faltas.filter(f => f.tipo === t).length;
  const partes = [];
  const sem = n("sem_registro"), inc0 = n("registro_incompleto"), na = n("na_sem_justificativa");
  const semIrr = n("irregular_sem_registro"), inc = n("irregularidade_incompleta"), soltas = n("irregularidade_solta");
  if (sem) partes.push("a inspeção ainda não tem nenhum registro");
  if (inc0) partes.push(`${plural(inc0, "registro", "registros")} sem sistema, componente ou condição`);
  if (na) partes.push(`${na} "não se aplica" sem o porquê`);
  if (semIrr) partes.push(`${semIrr} ${semIrr === 1 ? "registro irregular" : "registros irregulares"} sem a descrição da irregularidade`);
  if (inc) partes.push(`${plural(inc, "irregularidade", "irregularidades")} sem descrição ou prioridade`);
  if (soltas) partes.push(`${plural(soltas, "irregularidade", "irregularidades")} presa${soltas === 1 ? "" : "s"} a registro que não está irregular`);
  return partes.length ? `Ainda não dá para concluir: ${partes.join("; ")}.` : "";
}

// ── a lista de inspeções ───────────────────────────────────────────────────

/** Os filtros do Histórico sobre as linhas da vista `inspecoes_resumo` (o banco já trouxe as do período). `frota`
 *  acha pelo número como as outras telas; `prioridade` é "tem alguma irregularidade dessa prioridade";
 *  `programada` é "sim" (ligada a uma programação do mês) ou "nao" (não programada). */
export function filtrarInspecoes(linhas = [], { frota = "", inspetor = "", situacao = "", prioridade = "", programada = "" } = {}) {
  const k = chaveFrota(frota);
  return linhas.filter(l => {
    if (k && !chaveFrota(l.frota).includes(k)) return false;
    if (inspetor && l.inspetor !== inspetor) return false;
    if (situacao && l.situacao !== situacao) return false;
    if (prioridade && !(Number(l["irr_p" + prioridade]) > 0)) return false;
    if (programada === "sim" && !l.programacao_id) return false;
    if (programada === "nao" && l.programacao_id) return false;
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
