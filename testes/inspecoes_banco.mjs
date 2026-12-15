// A camada de dados das inspeções (js/inspecoes/banco.js) contra as regras de verdade do sql/09_inspecoes.sql, fora
// do navegador (15/12/2026): o rascunho que nasce sem sinal e sobe depois, as respostas, as irregularidades, as fotos,
// a conclusão com o número, o descarte, e quem não pode o quê.
//
//     bash testes/banco_local.sh --novo                           # o Postgres local, LIMPO (o número começa no 0001)
//     PG_LOCAL=<socket> node testes/supabase_falso.mjs &          # o servidor de mentira, com o 09 de verdade
//     node testes/inspecoes_banco.mjs
//
// Nenhuma chamada sai da máquina: tudo o que não for 127.0.0.1 é recusado aqui mesmo.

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

console.log("\nQuem vê as inspeções");
await entrar("Pedro");
igual("a operação não vê (o menu nem aparece)", await nuvem.veInspecoes(), false);
igual("e o banco não mostra nada a ela", await linhas("inspecoes_resumo?select=id"), []);
await entrar("Igor");
igual("o inspetor vê", await nuvem.veInspecoes(), true);
igual("o inspetor não é quem cuida do checklist", await B.souAdmin(), false);
igual("e não lê a fita nem a equipe (só a própria linha)", [(await nuvem.baixarDesde(0)).length, (await nuvem.lerPessoas()).map((p) => p.nome)], [0, ["Igor"]]);

console.log("\nO checklist e as frotas");
const ck = await B.checklist();
igual("o checklist de partida: 1 modelo, 19 grupos, 42 componentes", [ck.modelos.length, ck.grupos.length, ck.componentes.length], [1, 19, 42]);
const frs = await B.frotas();
igual("as frotas: as da fita e as do cadastro antigo, juntas, com o tipo quando se sabe",
  frs.map((f) => [f.frota, f.tipo, f.na_fita, f.no_cadastro]),
  [["F-TESTE-1", "Cavalo mecânico", true, true], ["F-TESTE-2", "Implemento", false, true], ["F-TESTE-3", "", true, false]]);

console.log("\nO rascunho: nasce sem sinal, sobe depois");
semSinal = true;
const r = await B.Rascunho.nova({ frota: "F-TESTE-1", frota_na_lista: true, tipo_veiculo: "Cavalo mecânico", data: "2026-12-15", local: "Pátio" }, ck);
const comps = r.doc.itens.map((x) => x.componente_id);
for (const c of comps.slice(0, 40)) r.responder(c, { resultado: "ok" });
const irr = r.responder(comps[40], { resultado: "irregular" });
r.mudarIrregularidade(irr.id, { descricao: "Bornes oxidados", prioridade: 2 });
r.responder(comps[41], { resultado: "na", justificativa: "Veículo sem esse componente" });
const ad = r.novaAdicional({ grupo: "Cabine e acessórios", componente: "Para-brisa", descricao: "Trinca no canto inferior", prioridade: 1 });
const f1 = await r.anexarFoto(null, { irregularidadeId: irr.id }, { preparada: foto() });
const f2 = await r.anexarFoto(null, { irregularidadeId: ad.id }, { preparada: foto(5000) });
let st = await r.subir();
igual("sem sinal: nada sobe, tudo fica guardado, e a tela sabe que é falta de sinal", [st.ok, st.semRede, r.doc.no_banco, r.pendentes() > 40], [false, true, false, true]);
semSinal = false;
st = await r.subir();
igual("com sinal: tudo sobe numa passada (a inspeção, as 42 respostas, 2 irregularidades, 2 fotos)", [st.ok, st.erro, r.pendentes(), r.doc.no_banco], [true, "", 0, true]);
const [srv] = await linhas(`inspecoes_resumo?id=eq.${r.doc.id}&select=*`);
igual("no banco: o resumo bate com o do aparelho",
  [srv.itens_total, srv.itens_ok, srv.itens_irregulares, srv.itens_na, srv.itens_pendentes, srv.irr_checklist, srv.irr_adicionais, srv.irr_p1, srv.irr_p2, srv.fotos, srv.inspetor, srv.situacao],
  [42, 40, 1, 1, 0, 1, 1, 1, 1, 2, "Igor", "rascunho"]);
igual("e as contas do aparelho são as mesmas que o banco faz", (({ total, ok, irregulares, na, irrChecklist, irrAdicionais, fotos }) => [total, ok, irregulares, na, irrChecklist, irrAdicionais, fotos])(R.contarDoResumo(srv)),
  (({ total, ok, irregulares, na, irrChecklist, irrAdicionais, fotos }) => [total, ok, irregulares, na, irrChecklist, irrAdicionais, fotos])(r.contas()));
const arq = await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(r.doc.id, f1.id));
igual("a foto está no bucket, inteira", arq ? arq.size : null, 3000);
st = await r.subir();
igual("subir de novo sem mudança não faz nada (nem duplica)", [st.ok, (await linhas(`inspecao_fotos?inspecao_id=eq.${r.doc.id}&select=id`)).length], [true, 2]);

console.log("\nMudar depois de subir");
r.mudarIrregularidade(irr.id, { descricao: "Bornes oxidados e cabo ressecado" });
r.apagarFoto(f2.id);
r.mudarCabecalho({ local: "Oficina", obs_gerais: "Chuva forte durante a inspeção" });
st = await r.subir();
const [irrSrv] = await linhas(`inspecao_irregularidades?id=eq.${irr.id}&select=descricao,componente,grupo`);
igual("a irregularidade mudou no banco (o componente continua o do checklist)", [st.ok, irrSrv.descricao, irrSrv.componente === r.item(comps[40]).componente], [true, "Bornes oxidados e cabo ressecado", true]);
igual("a foto apagada saiu da tabela e do bucket", [(await linhas(`inspecao_fotos?id=eq.${f2.id}&select=id`)).length, await nuvem.baixarArquivo("inspecoes", B.caminhoFoto(r.doc.id, f2.id))], [0, null]);
igual("e o cabeçalho também", (await linhas(`inspecoes?id=eq.${r.doc.id}&select=local,obs_gerais`))[0], { local: "Oficina", obs_gerais: "Chuva forte durante a inspeção" });

console.log("\nOutra pessoa não mexe no rascunho de ninguém");
await entrar("Iara");
const daIara = await B.Rascunho.abrir(r.doc.id);
igual("a Iara abre o rascunho do Igor só para ver", [daIara.somenteLeitura, daIara.ehMeu], [true, false]);
await recusa("e a tela não deixa mudar", () => daIara.responder(comps[0], { resultado: "na" }), "só quem começou");
igual("nem pelo banco direto (a RLS esconde a linha: 0 mudadas)",
  await nuvem.rest(`inspecao_itens?inspecao_id=eq.${r.doc.id}&componente_id=eq.${comps[0]}&select=componente_id`, { metodo: "PATCH", prefer: "return=representation", corpo: { resultado: "na" } }), []);
await recusa("nem subir foto na pasta do rascunho dele", () => nuvem.subirArquivo("inspecoes", `fotos/${r.doc.id}/intrusa.jpg`, foto().blob, "image/jpeg", { substituir: false, cru: true }), "row-level security");
await entrar("Igor");

console.log("\nConcluir");
const r2 = await B.Rascunho.abrir(r.doc.id);
ok("o Igor reabre o rascunho dele (o mesmo objeto, que ainda está aberto)", r2 === r);
r.responder(comps[0], { resultado: "pendente" });
await recusa("com obrigatório sem resposta, nem chega ao banco", () => r.concluir(), "1 item obrigatório sem resposta");
await r.subir();
let doBanco = "";
try { await nuvem.rest(`inspecoes?id=eq.${r.doc.id}&select=id`, { metodo: "PATCH", prefer: "return=representation", corpo: { situacao: "concluida" } }); } catch (e) { doBanco = e.message; }
igual("e o banco, se alguém passar direto, recusa com a mesma frase do site", doBanco, R.fraseDasFaltas(r.faltas()));
r.responder(comps[0], { resultado: "ok" });
const concl = await r.concluir();
ok("concluída: o número sai do banco (INS-ano-0001)", /^INS-\d{4}-0001$/.test(concl.numero), concl.numero);
igual("e daí em diante não muda mais", [r.somenteLeitura, r.doc.situacao], [true, "concluida"]);
await recusa("nem pela tela", () => r.responder(comps[1], { resultado: "na" }), "já foi concluída");
igual("nem pelo banco direto (a RLS: 0 mudadas)",
  await nuvem.rest(`inspecao_itens?inspecao_id=eq.${r.doc.id}&componente_id=eq.${comps[1]}&select=componente_id`, { metodo: "PATCH", prefer: "return=representation", corpo: { resultado: "na" } }), []);
const hist = await linhas(`irregularidade_historico?select=irregularidade_id,campo,para,autor`);
igual("as duas irregularidades entraram na fila do PCM (o histórico abre com a entrada)", hist.map((h) => [h.campo, h.para, h.autor]).sort(), [["entrada", "aguardando_analise", "Igor"], ["entrada", "aguardando_analise", "Igor"]]);

console.log("\nDescartar");
const r3 = await B.Rascunho.nova({ frota: "f-teste-9", frota_na_lista: false, data: "2026-12-15" }, ck);
await r3.anexarFoto(null, { componenteId: r3.doc.itens[0].componente_id }, { preparada: foto() });
st = await r3.subir();
igual("a frota fora da lista sobe marcada para o PCM conferir", [st.ok, (await linhas(`inspecoes?id=eq.${r3.doc.id}&select=frota,frota_na_lista`))[0]], [true, { frota: "F-TESTE-9", frota_na_lista: false }]);
const caminho3 = r3.doc.fotos[0].caminho;
await r3.descartar();
igual("descartada: fica no banco como descartada (a história não some), sem as fotos (nem a linha, nem o arquivo)",
  [(await linhas(`inspecoes?id=eq.${r3.doc.id}&select=situacao`))[0].situacao, (await linhas(`inspecao_fotos?inspecao_id=eq.${r3.doc.id}&select=id`)).length,
    await nuvem.baixarArquivo("inspecoes", caminho3)], ["descartada", 0, null]);
igual("e a lista dos meus rascunhos não tem nenhuma das duas", (await B.meusRascunhos()).map((x) => x.id).filter((x) => [r.doc.id, r3.doc.id].includes(x)), []);

console.log("\nO PCM vê tudo, e a lista do Histórico");
await entrar("Lucas");
const lista = await B.listar({ de: "2026-12-01", ate: "2026-12-31" });
igual("a lista do período: a concluída (a descartada fica de fora)", lista.map((l) => [l.numero, l.frota, l.situacao]), [[concl.numero, "F-TESTE-1", "concluida"]]);
const completa = await B.inspecaoCompleta(r.doc.id);
igual("e a inspeção completa, para o relatório: 42 itens, 2 irregularidades, 1 foto, nenhum relatório ainda",
  [completa.itens.length, completa.irregularidades.length, completa.fotos.length, completa.relatorios.length], [42, 2, 1, 0]);
const blob = await B.blobDaFoto(completa.fotos[0]);
igual("o PCM baixa a foto do bucket (privado: com o token dele)", blob ? blob.size : null, 3000);
igual("o PCM não é quem cuida do checklist (o Lucas não tem a marca)", await B.souAdmin(), false);
await entrar("Mateus");
igual("o Mateus tem a marca", await B.souAdmin(), true);

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
