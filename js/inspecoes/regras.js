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
//
// A quarta etapa (16/12/2026, o que o David viu no uso; sql/12_inspecao_pecas_e_revisao.sql): a inspeção LIVRE
// registra só o que está errado — cada registro é uma irregularidade, sem o OK, e a frota sem nenhuma conclui sem
// registro (a tela pede a confirmação). A irregularidade diz se precisa de PEÇA e quais (uma quarta conta, que também
// não se mistura). A inspeção concluída muda só pela REVISÃO: a pessoa edita uma cópia, e o que mudou vai ao banco de
// uma vez (`mudancasDaRevisao`), com o antes e o depois.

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
  responsavel: 120, fornecedor: 120, os_protheus: 40, nome_modelo: 80, nome_grupo: 80, nome_componente: 120,
  // os do sql/11 e do sql/12
  peca_codigo: 60, peca_descricao: 300, peca_unidade: 20, peca_observacao: 1000, motivo_revisao: 500,
  comentario: 2000, motivo_apagar: 500, anexo_nome: 200 };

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

/** Os campos do histórico da irregularidade: o tratamento (do PCM) e, desde o sql/12, o que o inspetor registrou e
 *  muda pela revisão (a peça e a foto também). */
export const CAMPOS_HISTORICO = {
  ...CAMPOS_TRATAMENTO,
  sistema: "Sistema",
  componente: "Componente",
  descricao: "Descrição",
  observacao: "Observação técnica",
  prioridade: "Prioridade",
  precisa_peca: "Precisa de peça",
  peca: "Peça",
  foto: "Foto",
};
/** O campo é do tratamento (o PCM muda na hora) ou do registro (o inspetor registrou; muda pela revisão)? */
export const ehDoTratamento = campo => Object.prototype.hasOwnProperty.call(CAMPOS_TRATAMENTO, campo);

/** Quem mudou, pelo papel (o banco guarda o papel de quem entrou, no histórico, na revisão e na conversa). */
const PAPEIS = { pcm: "PCM", inspetor: "Inspetor", operacao: "Operação", consulta: "Consulta", banco: "Banco" };
export const rotuloPapel = p => PAPEIS[p] || "";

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

// ── as peças (sql/12) ──────────────────────────────────────────────────────

/** As unidades que a tela sugere (a pessoa escreve outra, se precisar). */
export const UNIDADES = ["un", "pç", "jg", "kit", "par", "cj", "m", "l", "kg"];

/** A quantidade como número (aceita "1,5"): maior que zero, até 99999, com até 3 casas. Null se não vale. */
export function quantidadeValida(q) {
  if (q === "" || q == null) return null;
  const n = typeof q === "number" ? q : Number(String(q).trim().replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0 || n > 99999) return null;
  return Math.round(n * 1000) / 1000;
}

/** A quantidade para ler: "1", "1,5", "0,25" (sem zero sobrando, com vírgula). */
export function textoQuantidade(q) {
  const n = quantidadeValida(q);
  return n == null ? "" : String(n).replace(".", ",");
}

/** A peça em texto curto, como o banco escreve no histórico (`insp_texto_peca`): "2 jg · PST-001 · Jogo de
 *  pastilhas"; sem código, "sem código". */
export function textoPeca(p = {}) {
  const q = textoQuantidade(p.quantidade) || "1";
  const un = limparNome(p.unidade) || "un";
  return [`${q} ${un}`, limparNome(p.codigo) || "sem código", limparNome(p.descricao)].filter(Boolean).join(" · ");
}

/** O que falta na peça para subir: o código ou a descrição (o código pode ficar para depois) e a quantidade. */
export function faltaNaPeca(p = {}) {
  const f = [];
  if (vazio(p.codigo) && vazio(p.descricao)) f.push("o código ou a descrição");
  if (quantidadeValida(p.quantidade) == null) f.push("a quantidade");
  return f;
}

/** As peças de uma irregularidade, na ordem em que entraram: pela hora; na mesma hora (duas no mesmo instante, no
 *  aparelho), na ordem da lista — o sort do JavaScript não troca os empatados de lugar. */
export const pecasDa = (irregularidadeId, pecas = []) =>
  pecas.filter(p => p.irregularidade_id === irregularidadeId)
    .sort((a, b) => texto(a.criada_em).localeCompare(texto(b.criada_em)));

/** A irregularidade precisa de peça? A marca, ou alguma peça registrada nela. */
export const precisaPeca = (irr, pecas = []) => !!(irr && (irr.precisa_peca || pecas.some(p => p.irregularidade_id === irr.id)));

/** A conta das peças, à parte das irregularidades: quantas peças, quantas sem código e quantas irregularidades
 *  precisam de peça (com a marca ou com peça). */
export function contarPecas({ irregularidades = [], pecas = [] } = {}) {
  const ids = new Set(irregularidades.map(r => r.id));
  const minhas = pecas.filter(p => ids.has(p.irregularidade_id));
  return {
    pecas: minhas.length,
    pecasSemCodigo: minhas.filter(p => vazio(p.codigo)).length,
    irregularidadesComPeca: irregularidades.filter(r => precisaPeca(r, minhas)).length,
  };
}

// ── a revisão da inspeção concluída (sql/12) ───────────────────────────────

const limpo = v => limparNome(v);
const txtLivre = v => texto(v).trim();
const mesmo = (a, b) => (a == null ? "" : String(a)) === (b == null ? "" : String(b));

/** As mudanças de uma revisão: o que a pessoa mudou na cópia (`doc`) em relação ao que abriu (`base`), no formato da
 *  função `salvar_revisao_inspecao` do banco. Só vai o que mudou (o banco guarda o antes e o depois). As duas são
 *  { itens, irregularidades, pecas, fotos, obs_gerais }, como as linhas do banco. */
export function mudancasDaRevisao(base = {}, doc = {}) {
  const m = { registros: [], irregularidades: [], pecas: [], pecas_removidas: [], fotos_novas: [], fotos: [] };
  const por = l => new Map((l || []).map(x => [x.id, x]));
  const bItens = por(base.itens), bIrr = por(base.irregularidades), bPecas = por(base.pecas), bFotos = por(base.fotos);

  // 1. os registros livres: os novos (sempre irregularidade) e os nomes mudados (o do checklist não muda)
  for (const x of doc.itens || []) {
    if (x.componente_id) continue;
    const b = bItens.get(x.id);
    if (!b) { m.registros.push({ id: x.id, novo: true, sistema: limpo(x.grupo), componente: limpo(x.componente) }); continue; }
    const r = { id: x.id };
    if (!mesmo(limpo(x.grupo), limpo(b.grupo))) r.sistema = limpo(x.grupo);
    if (!mesmo(limpo(x.componente), limpo(b.componente))) r.componente = limpo(x.componente);
    if (Object.keys(r).length > 1) m.registros.push(r);
  }
  // 2. as irregularidades: a nova (do registro novo) e a parte do inspetor das que já existiam
  for (const r of doc.irregularidades || []) {
    const b = bIrr.get(r.id);
    if (!b) {
      m.irregularidades.push({ id: r.id, novo: true, item_id: r.item_id, descricao: txtLivre(r.descricao),
        observacao: txtLivre(r.observacao), prioridade: prioridadeValida(r.prioridade), precisa_peca: !!r.precisa_peca });
      continue;
    }
    const d = { id: r.id };
    if (!mesmo(txtLivre(r.descricao), txtLivre(b.descricao))) d.descricao = txtLivre(r.descricao);
    if (!mesmo(txtLivre(r.observacao), txtLivre(b.observacao))) d.observacao = txtLivre(r.observacao);
    if (prioridadeValida(r.prioridade) !== prioridadeValida(b.prioridade)) d.prioridade = prioridadeValida(r.prioridade);
    if (!!r.precisa_peca !== !!b.precisa_peca) d.precisa_peca = !!r.precisa_peca;
    // a adicional de antes, sem registro, guarda o nome nela mesma
    if (!r.item_id && r.origem === "adicional") {
      if (!mesmo(limpo(r.grupo), limpo(b.grupo))) d.sistema = limpo(r.grupo);
      if (!mesmo(limpo(r.componente), limpo(b.componente))) d.componente = limpo(r.componente);
    }
    if (Object.keys(d).length > 1) m.irregularidades.push(d);
  }
  // 3. as peças: a nova inteira; a mudada, só o que mudou (com a irregularidade, que o banco confere)
  const CAMPOS_PECA = ["codigo", "descricao", "unidade", "observacao"];
  for (const p of doc.pecas || []) {
    const b = bPecas.get(p.id);
    const q = quantidadeValida(p.quantidade);
    if (!b) {
      m.pecas.push({ id: p.id, irregularidade_id: p.irregularidade_id, codigo: txtLivre(p.codigo), descricao: txtLivre(p.descricao),
        quantidade: q, unidade: limpo(p.unidade) || "un", observacao: txtLivre(p.observacao) });
      continue;
    }
    const d = { id: p.id, irregularidade_id: p.irregularidade_id };
    for (const k of CAMPOS_PECA) {
      const v = k === "unidade" ? (limpo(p[k]) || "un") : txtLivre(p[k]);
      const v0 = k === "unidade" ? (limpo(b[k]) || "un") : txtLivre(b[k]);
      if (!mesmo(v, v0)) d[k] = v;
    }
    if (q !== quantidadeValida(b.quantidade)) d.quantidade = q;
    if (Object.keys(d).length > 2) m.pecas.push(d);
  }
  const agoraPecas = new Set((doc.pecas || []).map(p => p.id));
  for (const id of bPecas.keys()) if (!agoraPecas.has(id)) m.pecas_removidas.push(id);
  // 4. as fotos: as novas (o arquivo sobe antes) e as que mudam (destaque, retirada ou devolvida)
  for (const f of doc.fotos || []) {
    const b = bFotos.get(f.id);
    if (!b) {
      if (f.removida_em) continue;              // pôs e tirou na mesma revisão: não vai
      m.fotos_novas.push({ id: f.id, ...(f.item_id ? { item_id: f.item_id } : { irregularidade_id: f.irregularidade_id }),
        largura: f.largura || null, altura: f.altura || null, bytes: f.bytes || null, destaque: !!f.destaque });
      continue;
    }
    const d = { id: f.id };
    if (!!f.destaque !== !!b.destaque) d.destaque = !!f.destaque;
    if (!!f.removida_em !== !!b.removida_em) d.removida = !!f.removida_em;
    if (Object.keys(d).length > 1) m.fotos.push(d);
  }
  // 5. as observações gerais
  if (!mesmo(txtLivre(doc.obs_gerais), txtLivre(base.obs_gerais))) m.obs_gerais = txtLivre(doc.obs_gerais);
  return m;
}

/** A revisão não mudou nada? */
export const revisaoVazia = (m = {}) => !("obs_gerais" in m) &&
  ["registros", "irregularidades", "pecas", "pecas_removidas", "fotos_novas", "fotos"].every(k => !(m[k] || []).length);

/** O que a revisão muda, em uma frase curta ("2 irregularidades corrigidas, 1 nova; 3 peças; 2 fotos novas"). */
export function fraseDaRevisao(m = {}) {
  const n = k => (m[k] || []).length;
  const novas = (m.irregularidades || []).filter(r => r.novo).length;
  const mudadas = n("irregularidades") - novas + (m.registros || []).filter(r => !r.novo).length;
  const partes = [];
  if (novas) partes.push(plural(novas, "irregularidade nova", "irregularidades novas"));
  if (mudadas) partes.push(plural(mudadas, "correção", "correções"));
  if (n("pecas") || n("pecas_removidas")) partes.push(plural(n("pecas") + n("pecas_removidas"), "mudança de peça", "mudanças de peça"));
  if (n("fotos_novas")) partes.push(plural(n("fotos_novas"), "foto nova", "fotos novas"));
  const retiradas = (m.fotos || []).filter(f => f.removida === true).length;
  const outras = n("fotos") - retiradas;
  if (retiradas) partes.push(plural(retiradas, "foto retirada", "fotos retiradas"));
  if (outras) partes.push(plural(outras, "foto mudada", "fotos mudadas"));
  if ("obs_gerais" in m) partes.push("as observações gerais");
  return partes.join(", ");
}

/** O que impede salvar a revisão (as mesmas regras do banco): a irregularidade sem descrição ou prioridade, o
 *  registro sem sistema ou componente, a peça sem código nem descrição. Um por linha, com o registro. */
export function faltasNaRevisao(doc = {}) {
  const faltas = [];
  const regs = registros(doc);
  for (const r of regs) {
    const onde = `${r.sistema || "Sem sistema"} · ${r.componente || "sem componente"}`;
    if (r.livre && (vazio(r.sistema) || vazio(r.componente))) {
      faltas.push({ chave: r.chave, texto: `${onde}: falta o sistema ou o componente` });
    }
    for (const irr of r.irregularidades) {
      const f = [];
      if (vazio(irr.descricao)) f.push("a descrição");
      if (!prioridadeValida(irr.prioridade)) f.push("a prioridade");
      if (f.length) faltas.push({ chave: r.chave, texto: `${onde}: falta ${f.join(" e ")} da irregularidade` });
      for (const p of pecasDa(irr.id, doc.pecas || [])) {
        const fp = faltaNaPeca(p);
        if (fp.length) faltas.push({ chave: r.chave, texto: `${onde}: falta ${fp.join(" e ")} da peça` });
      }
    }
  }
  return faltas;
}

/** Aplica as mudanças de uma revisão sobre uma inspeção (a cópia que a pessoa edita, refeita em cima do que o banco
 *  tem agora quando outra pessoa salvou antes: `rebase`). Devolve uma cópia nova; não muda a de entrada. */
export function aplicarMudancas(doc = {}, m = {}) {
  const d = JSON.parse(JSON.stringify({ itens: [], irregularidades: [], pecas: [], fotos: [], ...doc }));
  const achar = (l, id) => l.find(x => x.id === id);
  for (const r of m.registros || []) {
    if (r.novo) {
      if (!achar(d.itens, r.id)) d.itens.push({ id: r.id, componente_id: null, grupo: r.sistema, componente: r.componente,
        resultado: "irregular", justificativa: "", observacao: "", ordem_grupo: 0, ordem: 0, obrigatorio: false, criado_em: "" });
      continue;
    }
    const x = achar(d.itens, r.id);
    if (!x) continue;
    if ("sistema" in r) x.grupo = r.sistema;
    if ("componente" in r) x.componente = r.componente;
    for (const i of d.irregularidades.filter(i => i.item_id === x.id)) { i.grupo = x.grupo; i.componente = x.componente; }
  }
  for (const r of m.irregularidades || []) {
    if (r.novo) {
      const x = achar(d.itens, r.item_id);
      if (!achar(d.irregularidades, r.id)) d.irregularidades.push({ id: r.id, item_id: r.item_id, origem: "adicional",
        componente_id: null, grupo: x ? x.grupo : "", componente: x ? x.componente : "", descricao: r.descricao,
        observacao: r.observacao || "", prioridade: r.prioridade, precisa_peca: !!r.precisa_peca, situacao: "aguardando_analise", criada_em: "" });
      continue;
    }
    const i = achar(d.irregularidades, r.id);
    if (!i) continue;
    for (const k of ["descricao", "observacao", "prioridade", "precisa_peca"]) if (k in r) i[k] = r[k];
    if ("sistema" in r) i.grupo = r.sistema;
    if ("componente" in r) i.componente = r.componente;
  }
  for (const p of m.pecas || []) {
    const ja = achar(d.pecas, p.id);
    if (ja) Object.assign(ja, p);
    else d.pecas.push({ codigo: "", descricao: "", quantidade: 1, unidade: "un", observacao: "", criada_em: "", ...p });
  }
  const fora = new Set(m.pecas_removidas || []);
  d.pecas = d.pecas.filter(p => !fora.has(p.id));
  for (const f of m.fotos_novas || []) {
    if (!achar(d.fotos, f.id)) d.fotos.push({ item_id: null, irregularidade_id: null, componente_id: null, ...f, removida_em: null, criada_em: "" });
  }
  for (const f of m.fotos || []) {
    const ja = achar(d.fotos, f.id);
    if (!ja) continue;
    if ("destaque" in f) ja.destaque = !!f.destaque;
    if ("removida" in f) ja.removida_em = f.removida ? (ja.removida_em || "revisao") : null;
  }
  if ("obs_gerais" in m) d.obs_gerais = m.obs_gerais;
  return d;
}

/** Outra pessoa salvou uma revisão enquanto esta era editada: o que as duas mudaram no mesmo lugar. Para cada
 *  campo desta revisão, compara o que era (`base`) com o que o banco tem agora (`atual`): mudou lá e aqui, para
 *  valores diferentes, é conflito. [{ rotulo, campo, era, agora, minha }] */
export function conflitosDaRevisao(m = {}, base = {}, atual = {}) {
  const c = [];
  const por = l => new Map((l || []).map(x => [x.id, x]));
  const bI = por(base.itens), aI = por(atual.itens), bR = por(base.irregularidades), aR = por(atual.irregularidades);
  const bP = por(base.pecas), aP = por(atual.pecas), bF = por(base.fotos), aF = por(atual.fotos);
  const nome = (x) => x ? `${limpo(x.grupo) || "Sem sistema"} · ${limpo(x.componente) || "sem componente"}` : "";
  const ver = (rotulo, campo, era, agora, minha) => {
    if (!mesmo(era, agora) && !mesmo(agora, minha)) c.push({ rotulo, campo, era: texto(era), agora: texto(agora), minha: texto(minha) });
  };
  for (const r of m.registros || []) {
    if (r.novo) continue;
    const b = bI.get(r.id), a = aI.get(r.id);
    if (!b || !a) continue;
    if ("sistema" in r) ver(nome(b), "Sistema", limpo(b.grupo), limpo(a.grupo), r.sistema);
    if ("componente" in r) ver(nome(b), "Componente", limpo(b.componente), limpo(a.componente), r.componente);
  }
  for (const r of m.irregularidades || []) {
    if (r.novo) continue;
    const b = bR.get(r.id), a = aR.get(r.id);
    if (!b || !a) continue;
    if ("descricao" in r) ver(nome(b), "Descrição", txtLivre(b.descricao), txtLivre(a.descricao), r.descricao);
    if ("observacao" in r) ver(nome(b), "Observação técnica", txtLivre(b.observacao), txtLivre(a.observacao), r.observacao);
    if ("prioridade" in r) ver(nome(b), "Prioridade", rotuloPrioridade(b.prioridade), rotuloPrioridade(a.prioridade), rotuloPrioridade(r.prioridade));
    if ("precisa_peca" in r) ver(nome(b), "Precisa de peça", b.precisa_peca ? "sim" : "não", a.precisa_peca ? "sim" : "não", r.precisa_peca ? "sim" : "não");
    if ("sistema" in r) ver(nome(b), "Sistema", limpo(b.grupo), limpo(a.grupo), r.sistema);
    if ("componente" in r) ver(nome(b), "Componente", limpo(b.componente), limpo(a.componente), r.componente);
  }
  for (const p of m.pecas || []) {
    const b = bP.get(p.id), a = aP.get(p.id);
    if (!b) continue;                                       // peça nova: não tem como conflitar
    if (!a) { c.push({ rotulo: textoPeca(b), campo: "Peça", era: textoPeca(b), agora: "retirada por outra pessoa", minha: textoPeca({ ...b, ...p }) }); continue; }
    if (!mesmo(textoPeca(b) + txtLivre(b.observacao), textoPeca(a) + txtLivre(a.observacao))) {
      ver(textoPeca(b), "Peça", textoPeca(b), textoPeca(a), textoPeca({ ...b, ...p }));
    }
  }
  for (const id of m.pecas_removidas || []) {
    const b = bP.get(id), a = aP.get(id);
    if (b && a && !mesmo(textoPeca(b) + txtLivre(b.observacao), textoPeca(a) + txtLivre(a.observacao))) {
      c.push({ rotulo: textoPeca(b), campo: "Peça", era: textoPeca(b), agora: textoPeca(a), minha: "retirada" });
    }
  }
  for (const f of m.fotos || []) {
    const b = bF.get(f.id), a = aF.get(f.id);
    if (!b || !a) continue;
    if ("removida" in f) ver("Foto", "Foto", b.removida_em ? "retirada" : "no relatório", a.removida_em ? "retirada" : "no relatório", f.removida ? "retirada" : "no relatório");
    if ("destaque" in f) ver("Foto", "Destaque", b.destaque ? "sim" : "não", a.destaque ? "sim" : "não", f.destaque ? "sim" : "não");
  }
  if ("obs_gerais" in m) ver("Inspeção", "Observações gerais", txtLivre(base.obs_gerais), txtLivre(atual.obs_gerais), m.obs_gerais);
  return c;
}

/** A edição refeita em cima do que o banco tem agora (outra revisão entrou antes): as mudanças desta, aplicadas
 *  sobre a atual. Os conflitos ficam com o valor desta (a pessoa escolheu manter os dela). { base, doc } */
export function rebaseRevisao(m = {}, atual = {}) {
  const base = JSON.parse(JSON.stringify(atual));
  return { base, doc: aplicarMudancas(base, m) };
}

/** As linhas de uma revisão, em texto (a ficha e o relatório): "Descrição de Freios · Pastilha: «antes» → «depois»". */
export function linhasDaRevisao(rev = {}) {
  const NOMES = { descricao: "a descrição", observacao: "a observação técnica", prioridade: "a prioridade",
    precisa_peca: "a necessidade de peça", sistema: "o sistema", componente: "o componente", destaque: "o destaque",
    obs_gerais: "as observações gerais" };
  return (rev.mudancas || []).map(x => {
    const onde = texto(x.rotulo);
    const de = texto(x.de), para = texto(x.para);
    switch (`${x.tipo}:${x.acao}`) {
      case "registro:incluiu": return `Registro novo: ${onde}`;
      case "irregularidade:incluiu": return `Irregularidade nova em ${onde}${para ? `: ${para}` : ""}`;
      case "peca:incluiu": return `Peça nova${onde ? ` em ${onde}` : ""}: ${para}`;
      case "peca:alterou": return `Peça corrigida${onde ? ` em ${onde}` : ""}: ${de} → ${para}`;
      case "peca:removeu": return `Peça retirada${onde ? ` de ${onde}` : ""}: ${de}`;
      case "foto:incluiu": return `Foto nova em ${onde}`;
      case "foto:retirou": return `Foto retirada do relatório (guardada): ${onde}`;
      case "foto:devolveu": return `Foto devolvida ao relatório: ${onde}`;
      case "foto:alterou": return x.campo === "destaque" ? `Foto ${para === "sim" ? "posta em destaque" : "tirada do destaque"}: ${onde}`
        : `Corrigiu a foto de ${onde}: ${de || "(vazio)"} → ${para || "(vazio)"}`;
      default: {
        const campo = NOMES[x.campo] || texto(x.campo);
        return `Corrigiu ${campo}${onde && x.tipo !== "inspecao" ? ` de ${onde}` : ""}: ${de || "(vazio)"} → ${para || "(vazio)"}`;
      }
    }
  });
}

// ── a conversa do acompanhamento (sql/12) ──────────────────────────────────

/** A pergunta que espera resposta: o último pedido de complemento sem uma mensagem de outra pessoa depois dele (a
 *  mesma regra da vista `irregularidades_pcm`). Null quando não há. */
export function perguntaAberta(comentarios = []) {
  const l = comentarios.slice().sort((a, b) => texto(a.em).localeCompare(texto(b.em)));
  let aberta = null;
  for (const c of l) {
    if (c.pede_resposta) aberta = c;
    else if (aberta && c.autor !== aberta.autor) aberta = null;
  }
  return aberta;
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

/** A forma da inspeção, para mostrar: "Livre" ou "Checklist de referência"; a feita fora do sistema (a importada,
 *  sql/11) não tem registros, só os arquivos dela. */
export const rotuloModo = (insp) => insp && insp.origem === "importada" ? "Feita fora do sistema" : MODOS[(insp && insp.modo) || "checklist"];
/** A inspeção foi feita fora do sistema (registrada depois, com os arquivos dela)? */
export const feitaFora = (insp) => !!(insp && insp.origem === "importada");

// ── o que falta para concluir ──────────────────────────────────────────────

/** Tudo o que impede concluir, um por linha, com o registro onde está (para a tela levar até lá). As mesmas regras
 *  do banco (`insp_antes_inspecao` do sql/10 e do sql/12): no checklist, pelo menos um registro (a livre conclui sem
 *  nenhum: a frota sem irregularidade — a tela pede a confirmação, ver `semIrregularidade`); "não se aplica" com o
 *  porquê; o registro irregular com a irregularidade dele; a irregularidade com descrição e prioridade; nenhuma presa
 *  a registro que não está irregular. E as do aparelho, que o banco nem vê: o registro livre sem sistema, componente
 *  ou condição, e a peça sem código nem descrição. O checklist não precisa estar completo, e irregularidade não
 *  impede concluir. */
export function faltasParaConcluir({ itens = [], irregularidades = [], fotos = [], pecas = [], modo = "checklist" } = {}) {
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
      for (const p of pecasDa(irr.id, pecas)) {
        const fp = faltaNaPeca(p);
        if (fp.length) falta("peca_incompleta", r, `falta ${fp.join(" e ")} da peça`, { irregularidade_id: irr.id, peca_id: p.id });
      }
    }
  }
  if (!completos && (modo || "checklist") === "checklist") {
    faltas.unshift({ tipo: "sem_registro", chave: "", curto: "nenhum registro ainda", texto: "Nenhum registro ainda: registre pelo menos um componente." });
  }
  return faltas;
}

/** A inspeção livre sem nenhuma irregularidade registrada (a frota está em ordem): conclui, mas a tela confirma
 *  antes ("Nenhuma irregularidade encontrada?"). */
export function semIrregularidade({ itens = [], irregularidades = [], fotos = [], modo = "checklist" } = {}) {
  if ((modo || "checklist") !== "livre") return false;
  return !registros({ itens, irregularidades, fotos }).some(r => r.resultado === "irregular");
}

/** As faltas em uma frase, com as palavras do banco ("Ainda não dá para concluir: …"): a tela e o banco dizem o
 *  mesmo. Vazio quando dá para concluir. */
export function fraseDasFaltas(faltas = []) {
  const n = t => faltas.filter(f => f.tipo === t).length;
  const partes = [];
  const sem = n("sem_registro"), inc0 = n("registro_incompleto"), na = n("na_sem_justificativa");
  const semIrr = n("irregular_sem_registro"), inc = n("irregularidade_incompleta"), soltas = n("irregularidade_solta");
  const pecasInc = n("peca_incompleta");
  if (sem) partes.push("a inspeção ainda não tem nenhum registro");
  if (inc0) partes.push(`${plural(inc0, "registro", "registros")} sem sistema, componente ou condição`);
  if (na) partes.push(`${na} "não se aplica" sem o porquê`);
  if (semIrr) partes.push(`${semIrr} ${semIrr === 1 ? "registro irregular" : "registros irregulares"} sem a descrição da irregularidade`);
  if (inc) partes.push(`${plural(inc, "irregularidade", "irregularidades")} sem descrição ou prioridade`);
  if (soltas) partes.push(`${plural(soltas, "irregularidade", "irregularidades")} presa${soltas === 1 ? "" : "s"} a registro que não está irregular`);
  if (pecasInc) partes.push(`${plural(pecasInc, "peça", "peças")} sem o código ou a descrição (ou sem a quantidade)`);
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
