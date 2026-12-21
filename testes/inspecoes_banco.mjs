// A camada de dados das inspeções (js/inspecoes/banco.js) contra as regras de verdade do sql/09_inspecoes.sql ao
// sql/12_inspecao_pecas_e_revisao.sql, fora do navegador (15/12/2026; refeito em 16/12/2026 para a inspeção livre): o
// rascunho que nasce sem sinal e sobe depois, os registros livres e os do checklist de referência, as fotos, o
// registro que espera no aparelho, a conclusão com o número, o vínculo com a programação do mês (a baixa que a
// conclusão lança, a reprogramação, duas da mesma frota no mês), a inspeção de antes do sql/10, o descarte, e quem
// não pode o quê. Da quarta etapa (o 11 e o 12): a peça, a livre sem registro, a revisão da concluída (com duas
// pessoas editando ao mesmo tempo e sem sinal), a conversa do acompanhamento, a feita fora com os arquivos e apagar.
//
//     bash testes/banco_local.sh --novo                           # o Postgres local, LIMPO (o número começa no 0001)
//     PG_LOCAL=<socket> node testes/supabase_falso.mjs &          # o servidor de mentira, com o 09 ao 12 de verdade
//     node testes/inspecoes_banco.mjs
//
// Nenhuma chamada sai da máquina: tudo o que não for 127.0.0.1 é recusado aqui mesmo. Dados inventados (F-TESTE-*).

const NUVEM = process.env.NUVEM_FALSA || "http://127.0.0.1:8124";
const fetchDeVerdade = globalThis.fetch;
let semSinal = false;
let perderResposta = "";          // o pedido chega ao banco, mas a resposta se perde no caminho (o sinal caiu)
globalThis.fetch = async (url, op) => {
  if (!String(url).startsWith(NUVEM)) throw new Error("teste: rede de fora bloqueada — " + url);
  if (semSinal) throw new TypeError("Failed to fetch");
  if (perderResposta && String(url).includes(perderResposta)) { await fetchDeVerdade(url, op); throw new TypeError("Failed to fetch"); }
  return fetchDeVerdade(url, op);
};

const nuvem = await import("../js/nuvem.js");
const pessoas = await import("../js/pessoas.js");
const dados = await import("../js/dados.js");
const R = await import("../js/inspecoes/regras.js");
const B = await import("../js/inspecoes/banco.js");
const P = await import("../js/inspecoes/programacao.js");
const { moldePreventiva } = await import("../js/modelo.js");
const { EQUIPE_TESTE } = await import("./sitefalso.mjs");

let passou = 0, falhou = 0;
const ok = (nome, cond, detalhe = "") => {
  if (cond) { passou++; console.log(`  ok   ${nome}`); } else { falhou++; console.log(`  FALHA ${nome}${detalhe ? " — " + detalhe : ""}`); }
};
const igual = (nome, a, b) => ok(nome, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const recusa = async (nome, fn, trecho = "") => {
  try { await fn(); ok(nome, false, "passou"); } catch (e) { ok(nome, !trecho || String(e.message).includes(trecho), e.message); }
};

await dados.abrir();
await nuvem.configurar(NUVEM, "chave-de-teste-publishable-0000000000");
const email = (nome) => EQUIPE_TESTE.find((p) => p.nome === nome).email;
async function entrar(nome) {
  await nuvem.sair().catch(() => {});
  try { await nuvem.criarAcesso(email(nome), "makro2026", nome); } catch (e) { /* já existe */ }
  await nuvem.sair().catch(() => {});
  await nuvem.entrar(email(nome), "makro2026");
  await pessoas.carregar();
}
const linhas = (q) => nuvem.rest(q);
// uma "foto" pronta (fora do navegador não há canvas para reduzir)
const foto = (n = 3000) => ({ blob: new Blob([new Uint8Array(n).fill(7)], { type: "image/jpeg" }), largura: 1600, altura: 1200, bytes: n });
let nEv = 0;
const lancar = (nome, tipo, alvo, dadosEv, motivo = "") => nuvem.enviar([{ id: `teste-banco-${Date.now()}-${++nEv}`, ts: new Date().toISOString(),
  autor: nome, tipo, alvo_tipo: "preventiva", alvo, origem: "manual", motivo, dados: dadosEv }]);
const HOJE = "2026-12-15";

console.log("\nQuem vê as inspeções");
await entrar("Pedro");
igual("a operação não vê (o menu nem aparece)", await nuvem.veInspecoes(), false);
igual("e o banco não mostra nada a ela", await linhas("inspecoes_resumo?select=id"), []);
await entrar("Igor");
igual("o inspetor vê", await nuvem.veInspecoes(), true);
igual("o inspetor não é quem cuida do checklist", await B.souAdmin(), false);
igual("e não lê a fita nem a equipe (só a própria linha)", [(await nuvem.baixarDesde(0)).length, (await nuvem.lerPessoas()).map((p) => p.nome)], [0, ["Igor"]]);

console.log("\nO checklist de referência e as frotas");
const ck = await B.checklist();
igual("o checklist de partida: 1 modelo, 19 grupos, 42 componentes", [ck.modelos.length, ck.grupos.length, ck.componentes.length], [1, 19, 42]);
const frs = await B.frotas();
igual("as frotas: as da fita e as do cadastro antigo, juntas, com o tipo quando se sabe",
  frs.map((f) => [f.frota, f.tipo, f.na_fita, f.no_cadastro]),
  [["F-TESTE-1", "Cavalo mecânico", true, true], ["F-TESTE-2", "Implemento", false, true], ["F-TESTE-3", "", true, false]]);

console.log("\nA inspeção livre: nasce sem sinal, sobe depois");
semSinal = true;
const r = await B.Rascunho.nova({ frota: "F-TESTE-1", frota_na_lista: true, tipo_veiculo: "Cavalo mecânico", data: HOJE, local: "Pátio", modo: "livre" });
const a = r.novoRegistro({ sistema: "Suspensão", componente: "Amortecedor dianteiro", resultado: "irregular" });
r.mudarRegistro(a, { descricao: "Buchas com desgaste", observacaoTecnica: "Necessária substituição", prioridade: 1 });
const b = r.novoRegistro({ sistema: "Elétrica", componente: "Bateria", resultado: "ok" });
r.mudarRegistro(b, { descricao: "Saúde de 113%, CCA 950" });
const c = r.novoRegistro({ sistema: "Estrutura da cabine", componente: "Saia lateral", resultado: "irregular" });
r.mudarRegistro(c, { descricao: "Fixação comprometida", prioridade: 2 });
const d = r.novoRegistro({ sistema: "Pneus" });            // sem componente nem condição: espera no aparelho
const fa1 = await r.anexarFoto(null, a, { preparada: foto() });
const fa2 = await r.anexarFoto(null, a, { preparada: foto(5000) });
await r.anexarFoto(null, c, { preparada: foto(4000) });
let st = await r.subir();
igual("sem sinal: nada sobe, tudo fica guardado, e a tela sabe que é falta de sinal", [st.ok, st.semRede, r.doc.no_banco, r.pendentes() > 5], [false, true, false, true]);
semSinal = false;
st = await r.subir();
igual("com sinal: sobe numa passada (a inspeção, 3 registros, 2 irregularidades, 3 fotos); o registro sem componente nem condição fica esperando",
  [st.ok, st.erro, r.doc.no_banco, r.pendentes(), r.incompletos()], [true, "", true, 1, 1]);
const [srv] = await linhas(`inspecoes_resumo?id=eq.${r.doc.id}&select=*`);
igual("no banco: o resumo bate com o do aparelho (registros livres, irregularidades por prioridade, fotos)",
  [srv.modo, srv.registros, srv.registros_livres, srv.itens_ok, srv.itens_irregulares, srv.irr_adicionais, srv.irr_p1, srv.irr_p2, srv.fotos, srv.checklist_total, srv.programacao_id],
  ["livre", 3, 3, 1, 2, 2, 1, 1, 3, 0, null]);
const chaves = ["registros", "registrosOk", "registrosIrregulares", "registrosLivres", "irregularidades", "p1", "p2", "fotos"];
igual("e as contas do aparelho são as mesmas que o banco faz", chaves.map((k) => R.contarDoResumo(srv)[k]), chaves.map((k) => r.contas()[k]));
const irrsSrv = await linhas(`inspecao_irregularidades?inspecao_id=eq.${r.doc.id}&select=item_id,origem,grupo,componente,descricao,observacao,prioridade&order=prioridade.asc`);
igual("cada irregularidade presa ao registro dela (item_id), com o sistema e o componente do registro",
  irrsSrv.map((x) => [!!x.item_id, x.origem, x.grupo, x.componente, x.descricao, x.observacao, x.prioridade]),
  [[true, "adicional", "Suspensão", "Amortecedor dianteiro", "Buchas com desgaste", "Necessária substituição", 1],
    [true, "adicional", "Estrutura da cabine", "Saia lateral", "Fixação comprometida", "", 2]]);
const fotosSrv = await linhas(`inspecao_fotos?inspecao_id=eq.${r.doc.id}&select=id,item_id,irregularidade_id`);
igual("as fotos presas ao registro (item_id), não à irregularidade", [fotosSrv.length, fotosSrv.every((f) => f.item_id && !f.irregularidade_id)], [3, true]);
const arq = await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(r.doc.id, fa1.id));
igual("a foto está no bucket, inteira (o banco só guarda o caminho)", arq ? arq.size : null, 3000);
st = await r.subir();
igual("subir de novo sem mudança não faz nada (nem duplica irregularidade ou foto)",
  [st.ok, (await linhas(`inspecao_fotos?inspecao_id=eq.${r.doc.id}&select=id`)).length, (await linhas(`inspecao_irregularidades?inspecao_id=eq.${r.doc.id}&select=id`)).length],
  [true, 3, 2]);

console.log("\nMudar depois de subir");
r.mudarRegistro(a, { descricao: "Buchas com desgaste acentuado" });
r.mudarRegistro(c, { componente: "Saia lateral esquerda" });
r.apagarFoto(fa2.id);
r.mudarCabecalho({ local: "Oficina", obs_gerais: "Chuva forte durante a inspeção" });
r.mudarRegistro(d, { componente: "Pneu dianteiro", resultado: "ok" });
st = await r.subir();
const irrA = (await linhas(`inspecao_irregularidades?inspecao_id=eq.${r.doc.id}&prioridade=eq.1&select=descricao`))[0];
const irrC = (await linhas(`inspecao_irregularidades?inspecao_id=eq.${r.doc.id}&prioridade=eq.2&select=componente`))[0];
igual("a descrição mudou no banco, e o componente renomeado vale também para a irregularidade dele",
  [st.ok, irrA.descricao, irrC.componente], [true, "Buchas com desgaste acentuado", "Saia lateral esquerda"]);
igual("a foto apagada saiu da tabela e do bucket", [(await linhas(`inspecao_fotos?id=eq.${fa2.id}&select=id`)).length, await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(r.doc.id, fa2.id))], [0, null]);
igual("o cabeçalho também, e o registro que esperava subiu quando ficou completo",
  [(await linhas(`inspecoes?id=eq.${r.doc.id}&select=local,obs_gerais`))[0], (await linhas(`inspecao_itens?inspecao_id=eq.${r.doc.id}&select=id`)).length, r.pendentes()],
  [{ local: "Oficina", obs_gerais: "Chuva forte durante a inspeção" }, 4, 0]);
r.apagarRegistro(d);
st = await r.subir();
igual("apagar o registro livre depois de subir: ele sai do banco também", [st.ok, (await linhas(`inspecao_itens?inspecao_id=eq.${r.doc.id}&select=id`)).length], [true, 3]);

console.log("\nContinuar em outro aparelho");
B.esquecer(r.doc.id);
const outro = await B.Rascunho.abrir(r.doc.id);
igual("aberto do banco (sem a cópia deste objeto): os mesmos registros, as mesmas fotos, sem nada duplicado",
  [outro !== r, outro.registros().map((x) => [x.sistema, x.componente, x.resultado, x.descricao, x.fotos.length]), outro.doc.irregularidades.length],
  [true, [["Suspensão", "Amortecedor dianteiro", "irregular", "Buchas com desgaste acentuado", 1], ["Elétrica", "Bateria", "ok", "Saúde de 113%, CCA 950", 0],
    ["Estrutura da cabine", "Saia lateral esquerda", "irregular", "Fixação comprometida", 1]], 2]);
const lista0 = await B.meusRascunhos();
igual("e está na lista dos meus rascunhos", lista0.some((x) => x.id === r.doc.id), true);

console.log("\nOutra pessoa não mexe no rascunho de ninguém");
await entrar("Iara");
const daIara = await B.Rascunho.abrir(r.doc.id);
igual("a Iara abre o rascunho do Igor só para ver", [daIara.somenteLeitura, daIara.ehMeu], [true, false]);
await recusa("e a tela não deixa mudar", async () => daIara.mudarRegistro(a, { descricao: "x" }), "só quem começou");
igual("nem pelo banco direto (a RLS esconde a linha: 0 mudadas)",
  await nuvem.rest(`inspecao_itens?inspecao_id=eq.${r.doc.id}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo: { observacao: "x" } }), []);
await recusa("nem subir foto na pasta do rascunho dele", () => nuvem.subirArquivo("inspecoes", `fotos/${r.doc.id}/intrusa.jpg`, foto().blob, "image/jpeg", { substituir: false, cru: true }), "row-level security");
await entrar("Igor");

console.log("\nConcluir");
const ri = await B.Rascunho.abrir(r.doc.id);
const e = ri.novoRegistro({ sistema: "Cabine", componente: "Retrovisor", resultado: "irregular" });   // a irregularidade nasce em branco
await ri.subir();
await recusa("com a irregularidade sem descrição e prioridade, nem chega ao banco", () => ri.concluir(), "1 irregularidade sem descrição ou prioridade");
let doBanco = "";
try { await nuvem.rest(`inspecoes?id=eq.${r.doc.id}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo: { situacao: "concluida" } }); } catch (x) { doBanco = x.message; }
igual("e o banco, se alguém passar direto, recusa com a mesma frase do site", doBanco, R.fraseDasFaltas(ri.faltas()));
ri.apagarRegistro(e);
const concl = await ri.concluir();
ok("concluída sem checklist nenhum: o número sai do banco (INS-ano-0001)", /^INS-\d{4}-0001$/.test(concl.numero), concl.numero);
igual("e daí em diante não muda mais", [ri.somenteLeitura, ri.doc.situacao], [true, "concluida"]);
await recusa("nem pela tela", async () => ri.mudarRegistro(b, { descricao: "x" }), "já foi concluída");
igual("nem pelo banco direto (a RLS: 0 mudadas)",
  await nuvem.rest(`inspecao_itens?inspecao_id=eq.${r.doc.id}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo: { observacao: "x" } }), []);
const hist = await linhas(`irregularidade_historico?select=campo,para,autor`);
igual("as duas irregularidades entraram na fila do PCM (o histórico abre com a entrada)", hist.map((h) => [h.campo, h.para, h.autor]).sort(),
  [["entrada", "aguardando_analise", "Igor"], ["entrada", "aguardando_analise", "Igor"]]);

console.log("\nCom o checklist de referência: avaliar só o que precisa, e registrar o que não está nele");
const rc = await B.Rascunho.nova({ frota: "F-TESTE-2", tipo_veiculo: "Implemento", data: HOJE, modo: "checklist" }, ck);
const ckItens = rc.doc.itens.map((x) => R.chaveDoItem(x));
rc.mudarRegistro(ckItens[0], { resultado: "ok" });
rc.mudarRegistro(ckItens[1], { resultado: "irregular" });
rc.mudarRegistro(ckItens[1], { descricao: "Vazamento no retentor", prioridade: 2 });
rc.mudarRegistro(ckItens[2], { resultado: "na", descricao: "Sem esse componente neste implemento" });
const foraCk = rc.novoRegistro({ sistema: rc.doc.itens[0].grupo, componente: "Componente fora do checklist (teste)", resultado: "ok" });
await rc.anexarFoto(null, ckItens[1], { preparada: foto() });
st = await rc.subir();
const [srvC] = await linhas(`inspecoes_resumo?id=eq.${rc.doc.id}&select=*`);
igual("o banco copiou o checklist (42) e guardou as respostas, o registro de fora e a foto do item",
  [st.ok, srvC.modo, srvC.checklist_total, srvC.checklist_avaliados, srvC.itens_na, srvC.registros, srvC.registros_livres, srvC.irr_checklist, srvC.fotos],
  [true, "checklist", 42, 2, 1, 4, 1, 1, 1]);
igual("o item do checklist ganhou o id do banco, e a foto e a irregularidade ficaram nele",
  [!!rc.doc.itens.find((x) => R.chaveDoItem(x) === ckItens[1]).id, rc.registro(ckItens[1]).fotos.length, rc.registro(ckItens[1]).irregularidades.length], [true, 1, 1]);
const conclC = await rc.concluir();
igual("conclui com 39 do checklist sem avaliação (o checklist é referência, não obrigação)", [/^INS-\d{4}-0002$/.test(conclC.numero), rc.contas().checklistNaoAvaliados], [true, 39]);
igual("o registro de fora do checklist ficou no sistema dele", rc.registro(foraCk).sistema, rc.doc.itens[0].grupo);

console.log("\nA programação do mês (o plano das inspeções, na fita)");
await entrar("Mateus");
const plano = (id, frota, vence) => lancar("Mateus", "criada", id, { ...moldePreventiva(), frota, mes: "Dez-26", inspecao: true, vence, fonte: "" });
await plano("P-TESTE-A", "F-TESTE-1", "2026-12-20");
await plano("P-TESTE-B", "F-TESTE-1", "2026-12-28");
await plano("P-TESTE-C", "F-TESTE-3", "2026-12-18");
await plano("P-TESTE-D", "F-TESTE-2", "2026-12-10");
await entrar("Igor");
const pl = await B.planoDasInspecoes();
igual("o inspetor lê o plano das inspeções pelo banco (sem ler a fita)", pl.map((p) => [p.id, p.frota, p.vence]).sort(),
  [["P-TESTE-A", "F-TESTE-1", "2026-12-20"], ["P-TESTE-B", "F-TESTE-1", "2026-12-28"], ["P-TESTE-C", "F-TESTE-3", "2026-12-18"], ["P-TESTE-D", "F-TESTE-2", "2026-12-10"]]);
const pA = pl.find((p) => p.id === "P-TESTE-A"), pB = pl.find((p) => p.id === "P-TESTE-B"), pC = pl.find((p) => p.id === "P-TESTE-C");
const r1 = await B.Rascunho.nova({ frota: "F-TESTE-1", data: HOJE, modo: "livre", programacao: pA });
r1.mudarRegistro(r1.novoRegistro({ sistema: "Motor", componente: "Correia", resultado: "ok" }), {});
st = await r1.subir();
igual("ligada à programação: o banco guarda o vínculo, o mês e a data prevista", [st.ok, (await linhas(`inspecoes?id=eq.${r1.doc.id}&select=programacao_id,programacao_mes,programacao_dia`))[0]],
  [true, { programacao_id: "P-TESTE-A", programacao_mes: "Dez-26", programacao_dia: "2026-12-20" }]);
const r2 = await B.Rascunho.nova({ frota: "F-TESTE-1", data: HOJE, modo: "livre", programacao: pA });
r2.novoRegistro({ sistema: "Motor", componente: "Coxim", resultado: "ok" });
st = await r2.subir();
igual("outra inspeção na mesma programação: o banco recusa (sem duplicar), com a frase que diz o que fazer",
  [st.ok, /já tem outra inspeção ligada/.test(st.erro)], [false, true]);
r2.mudarProgramacao(pB);
st = await r2.subir();
igual("ligada à outra programação da mesma frota no mês, sobe", [st.ok, (await linhas(`inspecoes?id=eq.${r2.doc.id}&select=programacao_id`))[0].programacao_id], [true, "P-TESTE-B"]);
const r3 = await B.Rascunho.nova({ frota: "F-TESTE-2", data: HOJE, modo: "livre", programacao: pC });
r3.novoRegistro({ sistema: "Motor", componente: "Coxim", resultado: "ok" });
st = await r3.subir();
igual("a programação de outra frota é recusada", [st.ok, st.erro], [false, "Essa programação é da frota F-TESTE-3, não da F-TESTE-2."]);
r3.mudarProgramacao(null);
st = await r3.subir();
igual("como não programada (extraordinária), sobe", [st.ok, (await linhas(`inspecoes?id=eq.${r3.doc.id}&select=programacao_id`))[0].programacao_id], [true, null]);

// a reprogramação: o PCM marca a parada da F-TESTE-3 para outro dia depois que a inspeção começou
const r4 = await B.Rascunho.nova({ frota: "F-TESTE-3", data: HOJE, modo: "livre", programacao: pC });
r4.novoRegistro({ sistema: "Freios", componente: "Lonas", resultado: "ok" });
st = await r4.subir();
await entrar("Mateus");
await lancar("Mateus", "prev_parada", "P-TESTE-C", { dia: "2026-12-22", onde: "", de: "" });
await entrar("Igor");
await B.Rascunho.abrir(r1.doc.id).then((x) => x.concluir());
const c4 = await (await B.Rascunho.abrir(r4.doc.id)).concluir();
const c2 = await (await B.Rascunho.abrir(r2.doc.id)).concluir();
igual("concluídas: cada uma com a sua programação; a reprogramada guarda a data prevista nova (a parada), e o vínculo ficou",
  (await linhas(`inspecoes?id=in.(${[r1.doc.id, r2.doc.id, r4.doc.id].join(",")})&select=frota,programacao_id,programacao_dia&order=programacao_id.asc`)),
  [{ frota: "F-TESTE-1", programacao_id: "P-TESTE-A", programacao_dia: "2026-12-20" }, { frota: "F-TESTE-1", programacao_id: "P-TESTE-B", programacao_dia: "2026-12-28" },
    { frota: "F-TESTE-3", programacao_id: "P-TESTE-C", programacao_dia: "2026-12-22" }]);
igual("os números seguem a ordem da conclusão (a 3ª, a 4ª e a 5ª do ano)", [c4.numero.slice(-4), c2.numero.slice(-4)], ["0004", "0005"]);
await entrar("Mateus");
const fita = await nuvem.baixarDesde(0);
const baixas = fita.filter((x) => x.tipo === "prev_realizada" && x.origem === "inspecao");
igual("a conclusão lançou a baixa de cada programação na fita (uma por inspeção, com o id da inspeção)",
  baixas.map((x) => [x.alvo, x.id.startsWith("insp-")]).sort(), [["P-TESTE-A", true], ["P-TESTE-B", true], ["P-TESTE-C", true]]);
const { reconstruir } = await import("../js/eventos.js");
const prevs = [...reconstruir(fita).preventiva.values()].filter((p) => p.inspecao);
const insps = await B.listar({ de: "2026-12-01", ate: "2026-12-31" });
const pm = P.programacaoDoMes(prevs, insps, "Dez-26", HOJE);
igual("a programação do mês: as três concluídas pela inspeção ligada, a da F-TESTE-2 atrasada; a extraordinária à parte, sem contar duas vezes",
  [pm.linhas.map((l) => [l.p.id, l.situacao, l.prevista, l.semRegistro]), pm.conta.total, pm.conta["Concluída"], pm.naoProgramadas.length],
  [[["P-TESTE-D", "Atrasada", "2026-12-10", false], ["P-TESTE-A", "Concluída", "2026-12-20", false], ["P-TESTE-C", "Concluída", "2026-12-22", false],
    ["P-TESTE-B", "Concluída", "2026-12-28", false]], 4, 3, 3]);

console.log("\nA inspeção de antes do sql/10 (a irregularidade adicional sem registro, a foto presa a ela)");
await entrar("Igor");
const rv = await B.Rascunho.nova({ frota: "F-TESTE-2", data: HOJE, modo: "checklist" }, ck);
rv.mudarRegistro(R.chaveDoItem(rv.doc.itens[0]), { resultado: "ok" });
await rv.subir();
const idVelha = R.novoId(), idFotoVelha = R.novoId();
await nuvem.rest("inspecao_irregularidades", { metodo: "POST", prefer: "return=minimal", corpo: [{ id: idVelha, inspecao_id: rv.doc.id, origem: "adicional",
  componente_id: null, item_id: null, grupo: "Cabine e acessórios", componente: "Para-brisa", descricao: "Trinca no canto inferior", prioridade: 1 }] });
await nuvem.subirArquivo("inspecoes", B.caminhoFoto(rv.doc.id, idFotoVelha), foto().blob, "image/jpeg", { substituir: false, cru: true });
await nuvem.rest("inspecao_fotos", { metodo: "POST", prefer: "return=minimal", corpo: [{ id: idFotoVelha, inspecao_id: rv.doc.id, irregularidade_id: idVelha,
  largura: 1600, altura: 1200, bytes: 3000, autor: "Igor" }] });
B.esquecer(rv.doc.id);
const rv2 = await B.Rascunho.abrir(rv.doc.id);
const solta = rv2.registros().find((x) => x.solto);
igual("aberta de novo: a adicional de antes é um registro sozinha, com a foto dela", solta ? [solta.sistema, solta.componente, solta.resultado, solta.prioridade, solta.fotos.length] : null,
  ["Cabine e acessórios", "Para-brisa", "irregular", 1, 1]);
const conclV = await rv2.concluir();
const completaV = await B.inspecaoCompleta(rv.doc.id);
const { conteudoDoRelatorio } = await import("../js/inspecoes/relatorio.js");
const kV = conteudoDoRelatorio(completaV, { versao: 1 });
igual("conclui, e o relatório mostra a de antes no sistema dela, com a foto ao lado", [!!conclV.numero, kV.sistemas.map((g) => [g.sistema, g.registros.map((x) => [x.componente, x.fotos.length])])],
  [true, [[rv.doc.itens[0].grupo, [[rv.doc.itens[0].componente, 0]]], ["Cabine e acessórios", [["Para-brisa", 1]]]]]);

console.log("\nDescartar");
const r5 = await B.Rascunho.nova({ frota: "f-teste-9", frota_na_lista: false, data: HOJE, modo: "livre" });
const k5 = r5.novoRegistro({ sistema: "Motor", componente: "Correia", resultado: "ok" });
await r5.anexarFoto(null, k5, { preparada: foto() });
st = await r5.subir();
igual("a frota fora da lista sobe marcada para o PCM conferir", [st.ok, (await linhas(`inspecoes?id=eq.${r5.doc.id}&select=frota,frota_na_lista`))[0]], [true, { frota: "F-TESTE-9", frota_na_lista: false }]);
const caminho5 = r5.doc.fotos[0].caminho;
await r5.descartar();
igual("descartada: fica no banco como descartada (a história não some), sem as fotos (nem a linha, nem o arquivo)",
  [(await linhas(`inspecoes?id=eq.${r5.doc.id}&select=situacao`))[0].situacao, (await linhas(`inspecao_fotos?inspecao_id=eq.${r5.doc.id}&select=id`)).length,
    await nuvem.baixarArquivo("inspecoes", caminho5)], ["descartada", 0, null]);
igual("e a lista dos meus rascunhos não tem nenhuma das concluídas nem a descartada",
  (await B.meusRascunhos()).map((x) => x.id).filter((x) => [r.doc.id, rc.doc.id, r5.doc.id, r1.doc.id].includes(x)), []);

console.log("\nO PCM vê tudo, e a lista do Histórico");
await entrar("Lucas");
const lista = await B.listar({ de: "2026-12-01", ate: "2026-12-31" });
igual("a lista do período: as concluídas e o rascunho extraordinário (a descartada fica de fora)",
  [lista.filter((l) => l.situacao === "concluida").length, lista.filter((l) => l.situacao === "rascunho").map((l) => l.id), lista.some((l) => l.id === r5.doc.id)],
  [6, [r3.doc.id], false]);
const completa = await B.inspecaoCompleta(r.doc.id);
igual("e a inspeção completa, para o relatório: 3 registros, 2 irregularidades, 2 fotos, nenhum relatório ainda",
  [completa.itens.length, completa.irregularidades.length, completa.fotos.length, completa.relatorios.length], [3, 2, 2, 0]);
const blob = await B.blobDaFoto(completa.fotos.find((f) => f.id === fa1.id));
igual("o PCM baixa a foto do bucket (privado: com o token dele)", blob ? blob.size : null, 3000);
const fila = await linhas("irregularidades_pcm?inspecao_situacao=eq.concluida&select=frota,componente,modo,item_id,programacao_id&order=frota.asc,componente.asc");
igual("a fila do PCM junta as irregularidades das livres, das do checklist e a de antes",
  fila.map((x) => [x.frota, x.componente, x.modo, !!x.item_id]).sort((m, n) => String(m).localeCompare(String(n))),
  [["F-TESTE-1", "Amortecedor dianteiro", "livre", true], ["F-TESTE-1", "Saia lateral esquerda", "livre", true],
    ["F-TESTE-2", "Para-brisa", "checklist", false], ["F-TESTE-2", ck.componentes.find((x) => x.id === rc.doc.itens[1].componente_id).nome, "checklist", true]]
    .sort((m, n) => String(m).localeCompare(String(n))));
igual("o PCM não é quem cuida do checklist (o Lucas não tem a marca)", await B.souAdmin(), false);
await entrar("Mateus");
igual("o Mateus tem a marca", await B.souAdmin(), true);

console.log("\nO que o banco já tem (o 11 e o 12)");
await entrar("Igor");
const rec = await B.recursos({ deNovo: true });
igual("o banco diz o que tem (a tela esconde o que ainda não rodou)",
  [rec.versao, rec.apagar, rec.de_fora, rec.pecas, rec.revisao, rec.comentarios, rec.destaque, rec.livre_sem_registro], [12, true, true, true, true, true, true, true]);

console.log("\nA peça, no rascunho");
const rp = await B.Rascunho.nova({ frota: "F-TESTE-3", data: HOJE, modo: "livre" });
const kp = rp.novoRegistro({ sistema: "Freios", componente: "Pastilha", resultado: "irregular" });
rp.mudarRegistro(kp, { descricao: "Pastilha no fim", prioridade: 2 });
const fp = await rp.anexarFoto(null, kp, { preparada: foto(2000) });
const p1 = rp.novaPeca(kp, { descricao: "Jogo de pastilhas", quantidade: "2", unidade: "jg" });
const p2 = rp.novaPeca(kp);                                                  // em branco: espera no aparelho
const p3 = rp.novaPeca(kp, { codigo: "GRX-3", descricao: "Graxa", quantidade: "0,5", unidade: "kg" });
st = await rp.subir();
const pecasSrv = (id) => linhas(`irregularidade_pecas?inspecao_id=eq.${id}&select=id,codigo,descricao,quantidade,unidade,criada_por,revisao&order=criada_em.asc,id.asc`);
igual("sobem as completas, na ordem em que entraram; a em branco espera no aparelho; a irregularidade fica marcada (precisa de peça)",
  [st.ok, (await pecasSrv(rp.doc.id)).map((x) => [x.codigo, x.descricao, Number(x.quantidade), x.unidade, x.criada_por, x.revisao]), rp.pendentes(), rp.incompletos(),
    (await linhas(`inspecao_irregularidades?inspecao_id=eq.${rp.doc.id}&select=precisa_peca`))[0].precisa_peca],
  [true, [["", "Jogo de pastilhas", 2, "jg", "Igor", null], ["GRX-3", "Graxa", 0.5, "kg", "Igor", null]], 1, 1, true]);
await recusa("a peça em branco não conclui (ficaria só no aparelho)", () => rp.concluir(), "1 peça sem o código ou a descrição");
rp.mudarPeca(p2, { codigo: "PST-9" });
rp.apagarPeca(p1);
rp.destacarFoto(fp.id, true);
st = await rp.subir();
igual("completa, sobe; a apagada sai do banco; a foto em destaque (a do relatório inteira na largura)",
  [st.ok, (await pecasSrv(rp.doc.id)).map((x) => x.codigo), rp.pendentes(), (await linhas(`inspecao_fotos?id=eq.${fp.id}&select=destaque`))[0].destaque],
  [true, ["GRX-3", "PST-9"], 0, true]);
B.esquecer(rp.doc.id);
const rp2 = await B.Rascunho.abrir(rp.doc.id);
igual("aberto em outro aparelho: as mesmas peças, na mesma ordem, e o destaque",
  [rp2.pecasDoRegistro(rp2.registros()[0].chave).map((x) => R.textoPeca(x)), rp2.doc.fotos.map((f) => f.destaque)],
  [["0,5 kg · GRX-3 · Graxa", "1 un · PST-9"], [true]]);
const conclP = await rp2.concluir();
igual("concluída com as peças: o resumo e a lista do PCM contam à parte (2 peças, 1 sem código; 1 irregularidade com peça)",
  [/^INS-\d{4}-0007$/.test(conclP.numero), (await linhas(`inspecoes_resumo?id=eq.${rp.doc.id}&select=irr_com_peca,pecas,pecas_sem_codigo`))[0]],
  [true, { irr_com_peca: 1, pecas: 2, pecas_sem_codigo: 0 }]);
igual("depois de concluída, a peça não muda pela tabela (só pela revisão: a RLS esconde, 0 mudadas)",
  await nuvem.rest(`irregularidade_pecas?inspecao_id=eq.${rp.doc.id}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo: { quantidade: 9 } }).catch((x) => x.message),
  []);

console.log("\nA livre sem nenhum registro (a frota em ordem)");
const rz = await B.Rascunho.nova({ frota: "F-TESTE-1", data: HOJE, modo: "livre" });
igual("nada para concluir além da confirmação da tela", [rz.faltas(), rz.semIrregularidade()], [[], true]);
const cz = await rz.concluir();
igual("o banco conclui e dá o número, sem registro e sem irregularidade",
  [/^INS-\d{4}-0008$/.test(cz.numero), (await linhas(`inspecoes_resumo?id=eq.${rz.doc.id}&select=situacao,registros,itens_irregulares`))[0]],
  [true, { situacao: "concluida", registros: 0, itens_irregulares: 0 }]);
const rck = await B.Rascunho.nova({ frota: "F-TESTE-2", data: HOJE, modo: "checklist" }, ck);
await recusa("a do checklist sem nenhum registro, não", () => rck.concluir(), "nenhum registro");
await rck.descartar();

console.log("\nEditar a inspeção concluída (a revisão)");
const ed = await B.Revisao.abrir(rp.doc.id, { nova: true });
const kR = ed.registros()[0].chave;
const pGraxa = ed.pecasDoRegistro(kR).find((x) => x.codigo === "GRX-3");
ed.mudarRegistro(kR, { descricao: "Pastilha no fim, disco riscado" });
ed.novaPeca(kR, { codigo: "DSC-1", descricao: "Disco de freio", quantidade: 2 });
ed.mudarPeca(pGraxa.id, { quantidade: "1" });
const kN = ed.novoRegistro({ sistema: "Diferencial", componente: "Retentor", descricao: "Vazamento", prioridade: 3 });
const fN = await ed.anexarFoto(null, kN, { preparada: foto(2500) });
ed.retirarFoto(fp.id);
ed.mudarMotivo("Faltou o disco");
perderResposta = "rpc/salvar_revisao_inspecao";
const perdida = await ed.salvar().catch((x) => x);
perderResposta = "";
const nRevs = async () => (await linhas(`inspecao_revisoes?inspecao_id=eq.${rp.doc.id}&select=numero`)).length;
igual("a resposta se perdeu no caminho (o banco salvou): a edição fica guardada aqui, com a foto nova, para mandar de novo",
  [!!perdida.semRede, (await B.revisoesGuardadas()).map((x) => [x.inspecao_id, x.pendente]), await nRevs()], [true, [[rp.doc.id, true]], 1]);
igual("mandada de novo, o banco devolve a mesma revisão, sem repetir nada (o id da revisão nasce no aparelho)",
  [await B.subirRevisoes(), (await B.revisoesGuardadas()).length, await nRevs()], [1, 0, 1]);
const [insR] = await linhas(`inspecoes?id=eq.${rp.doc.id}&select=revisao,numero,situacao`);
const revs = await linhas(`inspecao_revisoes?inspecao_id=eq.${rp.doc.id}&select=numero,autor,papel,motivo,mudancas&order=numero.asc`);
igual("salva de uma vez: a revisão 1, com o número e a situação de antes; quem, o papel e o motivo",
  [insR, revs.map((v) => [v.numero, v.autor, v.papel, v.motivo])],
  [{ revisao: 1, numero: conclP.numero, situacao: "concluida" }, [[1, "Igor", "inspetor", "Faltou o disco"]]]);
igual("cada mudança com o antes e o depois, em palavras",
  R.linhasDaRevisao(revs[0]),
  ["Registro novo: Diferencial › Retentor", "Corrigiu a descrição de Freios › Pastilha: Pastilha no fim → Pastilha no fim, disco riscado",
    "Irregularidade nova em Diferencial › Retentor: Vazamento",
    "Peça corrigida em Freios › Pastilha: 0,5 kg · GRX-3 · Graxa → 1 kg · GRX-3 · Graxa", "Peça nova em Freios › Pastilha: 2 un · DSC-1 · Disco de freio",
    "Foto nova em Diferencial › Retentor", "Foto retirada do relatório (guardada): Freios › Pastilha"]);
const fotosR = await linhas(`inspecao_fotos?inspecao_id=eq.${rp.doc.id}&select=id,removida_em,removida_por&order=criada_em.asc`);
igual("a foto retirada fica guardada (marcada, com quem retirou); a nova está no bucket",
  [fotosR.map((f) => [f.id === fp.id, !!f.removida_em, f.removida_por]), (await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(rp.doc.id, fN.id)))?.size,
    (await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(rp.doc.id, fp.id)))?.size],
  [[[true, true, "Igor"], [false, false, ""]], 2500, 2000]);
const histR = await linhas(`irregularidade_historico?select=campo,de,para,autor,papel,revisao&revisao=eq.1&order=em.asc,campo.asc`);
ok("o histórico da irregularidade guarda o que a revisão mudou, com o papel de quem mudou e o número da revisão",
  histR.some((h) => h.campo === "descricao" && h.de === "Pastilha no fim" && h.papel === "inspetor") && histR.some((h) => h.campo === "peca") &&
  histR.some((h) => h.campo === "foto" && h.para === "retirada") && histR.some((h) => h.campo === "entrada") && histR.every((h) => h.autor === "Igor"),
  JSON.stringify(histR));
const resumoR = (await linhas(`inspecoes_resumo?id=eq.${rp.doc.id}&select=registros,itens_irregulares,fotos,pecas,revisao`))[0];
igual("o resumo conta o registro novo, a peça nova e só as fotos à vista", resumoR, { registros: 2, itens_irregulares: 2, fotos: 1, pecas: 3, revisao: 1 });
const baixasDepois = (await (async () => { await entrar("Mateus"); return nuvem.baixarDesde(0); })()).filter((x) => x.tipo === "prev_realizada").length;
igual("editar não mexe na programação (a baixa do mês continua uma só por inspeção)", baixasDepois, 3);

console.log("\nDuas pessoas editando ao mesmo tempo");
const edPCM = await B.Revisao.abrir(rp.doc.id, { nova: true });          // o Mateus (PCM) abre na revisão 1
await entrar("Igor");
const edIgor = await B.Revisao.abrir(rp.doc.id, { nova: true });         // o Igor também
const kPast = (rv_) => rv_.registros().find((x) => x.componente === "Pastilha").chave;
edIgor.mudarRegistro(kPast(edIgor), { observacaoTecnica: "Trocar na próxima parada" });
igual("o Igor salva primeiro: revisão 2", (await edIgor.salvar()).numero, 2);
await entrar("Mateus");
edPCM.mudarRegistro(kPast(edPCM), { prioridade: 1 });
const s3 = await edPCM.salvar();
const irrPast = (await linhas(`inspecao_irregularidades?inspecao_id=eq.${rp.doc.id}&componente=eq.Pastilha&select=observacao,prioridade`))[0];
igual("o Mateus mudou outra coisa: a edição dele é refeita em cima da do Igor (sem perder nenhuma) e vira a revisão 3",
  [s3.numero, irrPast], [3, { observacao: "Trocar na próxima parada", prioridade: 1 }]);
const edA = await B.Revisao.abrir(rp.doc.id, { nova: true });
await entrar("Igor");
const edB = await B.Revisao.abrir(rp.doc.id, { nova: true });
edB.mudarRegistro(kPast(edB), { descricao: "Pastilha gasta (Igor)" });
await edB.salvar();
await entrar("Mateus");
edA.mudarRegistro(kPast(edA), { descricao: "Pastilha gasta (Mateus)" });
let conflito = null;
try { await edA.salvar(); } catch (x) { conflito = x; }
igual("os dois mudaram a mesma descrição: nada é salvo por cima, e o conflito volta para quem salvou depois decidir",
  [!!conflito, conflito && conflito.conflitos.map((c) => [c.campo, c.agora, c.minha]),
    (await linhas(`inspecao_irregularidades?inspecao_id=eq.${rp.doc.id}&componente=eq.Pastilha&select=descricao`))[0].descricao, edA.e.erro],
  [true, [["Descrição", "Pastilha gasta (Igor)", "Pastilha gasta (Mateus)"]], "Pastilha gasta (Igor)", "conflito"]);
edA.refazerSobre(await B.inspecaoCompleta(rp.doc.id));
edA.mudarRegistro(kPast(edA), { descricao: "Pastilha gasta (Igor e Mateus)" });
igual("refeita em cima da de agora, a pessoa decide e salva: revisão 5", (await edA.salvar()).numero, 5);

console.log("\nA revisão sem sinal");
await entrar("Igor");
const edOff = await B.Revisao.abrir(rp.doc.id, { nova: true });
edOff.mudarObs("Revisada no pátio, sem sinal");
semSinal = true;
const off = await edOff.salvar().catch((x) => x);
semSinal = false;
igual("sem sinal: fica guardada neste aparelho (a tela avisa) e sobe sozinha quando o sinal volta",
  [!!off.semRede, (await B.revisoesGuardadas()).map((x) => x.inspecao_id), await B.subirRevisoes(), (await B.revisoesGuardadas()).length,
    (await linhas(`inspecoes?id=eq.${rp.doc.id}&select=revisao,obs_gerais`))[0]],
  [true, [rp.doc.id], 1, 0, { revisao: 6, obs_gerais: "Revisada no pátio, sem sinal" }]);

console.log("\nQuem pode editar a concluída");
await entrar("Iara");
await recusa("a Iara não edita a inspeção do Igor", () => B.Revisao.abrir(rp.doc.id, { nova: true }), "de quem fez a inspeção e do PCM");
const forjada = new B.Revisao({ ...edOff.e, id: R.novoId(), dono: nuvem.emailAtual(), quem: "Iara", pendente: false, erro: "",
  base: { ...edOff.e.base, revisao: 6 }, doc: { ...edOff.e.base, revisao: 6, obs_gerais: "da Iara" } });
await recusa("nem pelo banco direto", () => forjada.salvar(), "de quem fez a inspeção e do PCM");
const irrDaIara = (await linhas(`inspecao_irregularidades?inspecao_id=eq.${rp.doc.id}&select=id&limit=1`))[0].id;
await recusa("nem a peça pela tabela", () => nuvem.rest("irregularidade_pecas", { metodo: "POST", prefer: "return=minimal",
  corpo: [{ id: R.novoId(), inspecao_id: rp.doc.id, irregularidade_id: irrDaIara, codigo: "X", quantidade: 1 }] }), "");

console.log("\nA conversa do acompanhamento");
await entrar("Mateus");
const irrP = (await linhas(`inspecao_irregularidades?inspecao_id=eq.${rp.doc.id}&componente=eq.Pastilha&select=id`))[0].id;
await B.comentar({ inspecao_id: rp.doc.id, irregularidade_id: irrP, texto: "O disco precisa de usinagem ou troca?", pede_resposta: true });
await entrar("Igor");
const filaIgor = (await linhas(`irregularidades_pcm?id=eq.${irrP}&select=comentarios,pergunta_de,pergunta_papel`))[0];
igual("a pergunta do PCM aparece para o inspetor, esperando a resposta", filaIgor, { comentarios: 1, pergunta_de: "Mateus", pergunta_papel: "pcm" });
const idResp = R.novoId();
await B.comentar({ id: idResp, inspecao_id: rp.doc.id, irregularidade_id: irrP, texto: "Troca: está abaixo da espessura mínima." });
await B.comentar({ id: idResp, inspecao_id: rp.doc.id, irregularidade_id: irrP, texto: "Troca: está abaixo da espessura mínima." });
const conv = await B.comentarios({ irregularidade_id: irrP });
igual("o inspetor responde (mandar de novo não repete); a pergunta fecha; cada mensagem assinada pelo banco, com o papel",
  [conv.map((c) => [c.autor, c.papel, c.pede_resposta]), R.perguntaAberta(conv),
    (await linhas(`irregularidades_pcm?id=eq.${irrP}&select=comentarios,pergunta_de`))[0]],
  [[["Mateus", "pcm", true], ["Igor", "inspetor", false]], null, { comentarios: 2, pergunta_de: null }]);
await recusa("a conversa não se reescreve", () => nuvem.rest(`irregularidade_comentarios?id=eq.${idResp}`, { metodo: "PATCH", prefer: "return=representation",
  corpo: { texto: "outra coisa" } }).then((x) => { if (!x || !x.length) throw new Error("nada mudou"); }), "");
igual("e o inspetor continua sem tratar (o tratamento é do PCM: 0 mudadas)",
  await nuvem.rest(`inspecao_irregularidades?id=eq.${irrP}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo: { situacao: "resolvida" } })
    .catch((x) => x.message).then((x) => Array.isArray(x) ? x.length : x), 0);

console.log("\nA inspeção feita fora do sistema");
const pD = pl.find((p) => p.id === "P-TESTE-D");
const fora = await B.registrarDeFora({ frota: "F-TESTE-2", data: "2026-12-09", inspetor: "Igor", obs: "Feita em papel, antes do sistema", programacao: pD });
igual("nasce concluída, com o número, na data em que foi feita, ligada à programação",
  [/^INS-\d{4}-0009$/.test(fora.numero), fora.situacao, fora.origem, fora.data, fora.programacao_id, fora.registrada_por], [true, "concluida", "importada", "2026-12-09", "P-TESTE-D", "Igor"]);
const pdf = new File([new Uint8Array(4096).fill(37)], "inspecao-em-papel.pdf", { type: "application/pdf" });
const anexo = await B.anexarArquivo(fora.id, pdf);
igual("o arquivo de fora: a linha (o caminho montado pelo banco) e o arquivo no bucket",
  [anexo.nome, anexo.tipo, anexo.bytes, anexo.caminho, (await B.baixarAnexo(anexo)).size], ["inspecao-em-papel.pdf", "application/pdf", 4096, `anexos/${fora.id}/${anexo.id}.pdf`, 4096]);
await recusa("a feita fora não se edita pela revisão (não tem registros)", () => B.Revisao.abrir(fora.id, { nova: true }), "feita fora do sistema");
await entrar("Mateus");
const fitaFora = (await nuvem.baixarDesde(0)).filter((x) => x.tipo === "prev_realizada" && x.alvo === "P-TESTE-D");
igual("a baixa da programação, uma só, no dia em que foi feita (marcada como de fora)", fitaFora.map((x) => [x.origem, x.dados.em, x.dados.de_fora, x.dados.inspecao_numero]),
  [["inspecao", "2026-12-09", true, fora.numero]]);
const prevsF = [...reconstruir(await nuvem.baixarDesde(0)).preventiva.values()].filter((p) => p.inspecao);
const pmF = P.programacaoDoMes(prevsF, await B.listar({ de: "2026-12-01", ate: "2026-12-31" }), "Dez-26", HOJE);
igual("e a programação do mês: a da F-TESTE-2 concluída na data da feita fora (não no dia em que foi lançada)",
  pmF.linhas.filter((l) => l.p.id === "P-TESTE-D").map((l) => [l.situacao, l.efetiva, l.semRegistro]), [["Concluída", "2026-12-09", false]]);
await B.tirarAnexo(anexo);
igual("o PCM tira o arquivo: a linha e o arquivo saem", [(await linhas(`inspecao_anexos?inspecao_id=eq.${fora.id}&select=id`)).length,
  await nuvem.baixarArquivo("inspecoes", anexo.caminho)], [0, null]);

console.log("\nApagar (só o PCM, de vez)");
await entrar("Igor");
await recusa("o inspetor não apaga", () => B.apagarInspecao(fora.id, "Lançada por engano"), "");
await entrar("Mateus");
const ap = await B.apagarInspecao(fora.id, "Lançada por engano no teste");
igual("o PCM apaga: a função diz o que era, desfaz a baixa da programação e os arquivos saem",
  [ap.numero, ap.frota, ap.baixa, ap.ficaram, (await linhas(`inspecoes?id=eq.${fora.id}&select=id`)).length],
  [fora.numero, "F-TESTE-2", "desfeita", [], 0]);
const apagadas = await B.listarApagadas();
igual("fica só a linha do porquê (quem, o motivo), sem dado da inspeção", apagadas.filter((x) => x.id === fora.id).map((x) => [x.numero, x.apagada_por, x.motivo]),
  [[fora.numero, "Mateus", "Lançada por engano no teste"]]);
const pmA = P.programacaoDoMes([...reconstruir(await nuvem.baixarDesde(0)).preventiva.values()].filter((p) => p.inspecao),
  await B.listar({ de: "2026-12-01", ate: "2026-12-31" }), "Dez-26", HOJE);
igual("e a programação volta a ficar em aberto (atrasada: o dia previsto passou)", pmA.linhas.filter((l) => l.p.id === "P-TESTE-D").map((l) => l.situacao), ["Atrasada"]);
const apR = await B.apagarInspecao(rp.doc.id, "Teste de apagar com revisão, peça, conversa e foto");
igual("a concluída com revisões, peças, conversa e fotos também sai inteira (nada fica preso no banco nem no bucket)",
  [apR.baixa, apR.ficaram, (await pecasSrv(rp.doc.id)).length, (await linhas(`inspecao_revisoes?inspecao_id=eq.${rp.doc.id}&select=id`)).length,
    (await B.comentarios({ inspecao_id: rp.doc.id })).length, await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(rp.doc.id, fp.id))],
  ["sem", [], 0, 0, 0, null]);

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
