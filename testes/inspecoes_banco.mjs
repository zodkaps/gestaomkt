// A camada de dados das inspeções (js/inspecoes/banco.js) contra as regras de verdade do sql/09_inspecoes.sql e do
// sql/10_inspecao_livre.sql, fora do navegador (15/12/2026; refeito em 16/12/2026 para a inspeção livre): o rascunho
// que nasce sem sinal e sobe depois, os registros livres e os do checklist de referência, as fotos, o registro que
// espera no aparelho, a conclusão com o número, o vínculo com a programação do mês (a baixa que a conclusão lança, a
// reprogramação, duas da mesma frota no mês), a inspeção de antes do sql/10, o descarte, e quem não pode o quê.
//
//     bash testes/banco_local.sh --novo                           # o Postgres local, LIMPO (o número começa no 0001)
//     PG_LOCAL=<socket> node testes/supabase_falso.mjs &          # o servidor de mentira, com o 09 e o 10 de verdade
//     node testes/inspecoes_banco.mjs
//
// Nenhuma chamada sai da máquina: tudo o que não for 127.0.0.1 é recusado aqui mesmo. Dados inventados (F-TESTE-*).

const NUVEM = process.env.NUVEM_FALSA || "http://127.0.0.1:8124";
const fetchDeVerdade = globalThis.fetch;
let semSinal = false;
globalThis.fetch = async (url, op) => {
  if (!String(url).startsWith(NUVEM)) throw new Error("teste: rede de fora bloqueada — " + url);
  if (semSinal) throw new TypeError("Failed to fetch");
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

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
