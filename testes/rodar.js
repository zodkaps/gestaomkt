// Testes do núcleo, fora do navegador.
//
//     node testes/rodar.js [caminho-da-planilha.xlsx]
//
// Roda em node porque é onde dá para conferir contra a planilha de verdade: um
// teste que só passa com dado inventado não prova que a carga funciona.

import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, "..");

// O site carrega a biblioteca de planilhas como script comum; aqui ela é
// injetada no global do mesmo jeito que o navegador faria.
const src = await readFile(resolve(RAIZ, "vendor/xlsx.mini.min.js"), "utf8");
new Function(src + "\nglobalThis.XLSX = XLSX;")();

const texto = await import("../js/texto.js");
const modelo = await import("../js/modelo.js");
const ev = await import("../js/eventos.js");
const imp = await import("../js/importar.js");
const pl = await import("../js/planilha.js");
const bk = await import("../js/backup.js");
const dados = await import("../js/dados.js");
const pessoas = await import("../js/pessoas.js");
const nuvem = await import("../js/nuvem.js");

// Entrar, nos testes, sem um Supabase de verdade: finge a sessão e a cópia
// local da tabela `pessoas` — que é exatamente o caminho que o site percorre
// quando o celular está sem sinal. Testar por aí exercita o código real em vez
// de um atalho que só existe no teste.
const ELENCO = [
  { email: "mateus@makroteste.com.br", nome: "Mateus", papel: "pcm" },
  { email: "lucas@makroteste.com.br", nome: "Lucas", papel: "pcm" },
  { email: "pedro@makroteste.com.br", nome: "Pedro", papel: "operacao" },
  { email: "joao.victor@makroteste.com.br", nome: "João Victor", papel: "operacao" },
];
async function entrarComo(nome) {
  const p = ELENCO.find(x => x.nome === nome);
  await dados.gravarMeta("elenco", ELENCO);
  await dados.gravarMeta("sessao", {
    access_token: "token-de-teste", refresh_token: "r",
    expira_em: Date.now() + 3600e3, email: p.email, nome: p.nome,
  });
  await nuvem.carregarConfig();
  await pessoas.carregar();
}

// Nenhum teste fala com a rede. O `js/config.js` aponta para o projeto de
// verdade, e `aplicar()` tenta subir em segundo plano — sem este bloqueio,
// rodar os testes mandaria evento de mentira para o banco da equipe.
globalThis.fetch = async () => { throw new Error("rede bloqueada nos testes"); };

let passou = 0, falhou = 0;
const falhas = [];

function ok(nome, cond, detalhe = "") {
  if (cond) { passou++; console.log(`  ok   ${nome}`); }
  else { falhou++; falhas.push(nome + (detalhe ? ` — ${detalhe}` : "")); console.log(`  FALHA ${nome}${detalhe ? " — " + detalhe : ""}`); }
}
function igual(nome, a, b) {
  ok(nome, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
}
function titulo(t) { console.log(`\n${t}`); }

// Arquivo fingindo ser o File do navegador.
function arquivoFalso(caminho, bytes) {
  return {
    name: caminho.split("/").pop(),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    text: async () => Buffer.from(bytes).toString("utf8"),
  };
}

// ── identidade de atividade ─────────────────────────────────────────────────
titulo("texto.js — a mesma atividade escrita de dois jeitos");

ok("'Realizar troca dos pneus' == 'Trocar pneus'",
  texto.mesmaAtividade("F-1", "Realizar troca dos pneus", "F-1", "Trocar pneus"));
ok("'Substituir amortecedor' == 'Trocar amortecedor'",
  texto.mesmaAtividade("F-1", "Substituir amortecedor", "F-1", "Trocar amortecedor"));
ok("lona LD ≠ lona LE",
  !texto.mesmaAtividade("F-1", "Substituir lona de freio dianteira LD",
    "F-1", "Substituir lona de freio dianteira LE"));
ok("2º eixo ≠ 3º eixo",
  !texto.mesmaAtividade("F-1", "Regular freio do 2 eixo", "F-1", "Regular freio do 3 eixo"));
ok("frota diferente nunca é a mesma atividade",
  !texto.mesmaAtividade("F-1", "Trocar pneus", "F-2", "Trocar pneus"));
ok("'recuperar' não é 'substituir'",
  !texto.mesmaAtividade("F-1", "Recuperar para-lama", "F-1", "Substituir para-lama"));
ok("o número de peça entre parênteses não muda a identidade",
  texto.mesmaAtividade("F-1", "Substituir farol LE avariado (peça 21035645)",
    "F-1", "Substituir farol LE avariado"));
igual("o núcleo tira o verbo de enchimento",
  texto.nucleo("Realizar troca de pneus").texto, "Trocar pneus");
igual("mas não quando quebraria a frase",
  texto.nucleo("Realizar lubrificação geral").texto, "Realizar lubrificação geral");

// ── datas e situação ────────────────────────────────────────────────────────
titulo("modelo.js — semana ISO, prazo e situação");

igual("segunda da semana 37 de 2026", modelo.iso(modelo.segundaISO(2026, 37)), "2026-09-07");
igual("semana ISO de 08/09/2026", modelo.semanaISO("2026-09-08"), { ano: 2026, semana: 37 });
igual("virada de ano: 31/12/2026 é semana 53", modelo.semanaISO("2026-12-31"), { ano: 2026, semana: 53 });
igual("01/01/2027 ainda é semana 53 de 2026", modelo.semanaISO("2027-01-01"), { ano: 2026, semana: 53 });
// (29/12/2026) andar de semana pelo calendário: a conta de 52 semanas por ano trocava a 53 de 2026 pela 1 de 2027
igual("somarSemanas: a 53 de 2026 existe nas duas direções, e 2025 (52 semanas) vira direto para 2026",
  [modelo.somarSemanas(2026, 53, 0), modelo.somarSemanas(2026, 52, 1), modelo.somarSemanas(2026, 53, 1), modelo.somarSemanas(2027, 1, -1),
    modelo.somarSemanas(2025, 52, 1), modelo.somarSemanas(2027, 52, 1), modelo.somarSemanas(2027, 2, -8)],
  [{ ano: 2026, semana: 53 }, { ano: 2026, semana: 53 }, { ano: 2027, semana: 1 }, { ano: 2026, semana: 53 },
    { ano: 2026, semana: 1 }, { ano: 2028, semana: 1 }, { ano: 2026, semana: 47 }]);

const base = { ...modelo.molde(), atividade: "X", frota: "F-1", ano: 2026, semana: 37, dia: "Qua", dias: 1 };
igual("serviço de 1 dia começa e termina no mesmo dia",
  [modelo.inicioDe(base), modelo.prazoDe(base)], ["2026-09-09", "2026-09-09"]);
igual("serviço de 3 dias termina dois dias depois",
  modelo.prazoDe({ ...base, dias: 3 }), "2026-09-11");
igual("antes de começar, Programada", modelo.situacaoDe(base, "2026-09-08"), "Programada");
igual("no último dia, Fecha hoje", modelo.situacaoDe(base, "2026-09-09"), "Fecha hoje");
igual("passou do prazo sem data, VENCIDA", modelo.situacaoDe(base, "2026-09-10"), "VENCIDA");
igual("concluída dentro do prazo",
  modelo.situacaoDe({ ...base, concluida_em: "2026-09-09" }), "Concluída");
igual("concluída depois do prazo",
  modelo.situacaoDe({ ...base, concluida_em: "2026-09-12" }), "Concluída com atraso");
igual("sem semana, está na carteira",
  modelo.situacaoDe({ ...base, semana: null, ano: null }, "2026-09-09"), "Na carteira");

// ── o log ───────────────────────────────────────────────────────────────────
titulo("eventos.js — o registro é o estado");

await dados.abrir();
await entrarComo("Mateus");
await ev.carregar();
const [criada] = await ev.aplicar(ev.criar({
  frota: "F-999", atividade: "Trocar pneus", servico: "Pneus", tipo: "Corretiva",
}));
const id = criada.alvo;
let a = ev.porId(id);
ok("criar põe a atividade na carteira", modelo.situacaoDe(a) === "Na carteira");

await ev.aplicar(ev.reprogramar(a, { ano: 2026, semana: 37, dia: "Qua", dias: 2 }));
a = ev.porId(id);
igual("primeira programação não conta como reprogramação",
  [a.semana, a.semana_orig, a.reprogramacoes], [37, 37, 0]);
igual("o evento gravado foi 'programada'", ev.historicoDe(id)[0].tipo, "programada");

let recusou = false;
try { ev.reprogramar(a, { ano: 2026, semana: 38, dia: "Seg", dias: 2 }, ""); }
catch (e) { recusou = true; }
ok("reprogramar sem motivo é recusado", recusou);

await ev.aplicar(ev.reprogramar(a, { ano: 2026, semana: 38, dia: "Seg", dias: 2 }, "Falta de peça"));
a = ev.porId(id);
igual("reprogramou: semana nova, original preservada, contador em 1",
  [a.semana, a.semana_orig, a.reprogramacoes, a.motivo], [38, 37, 1, "Falta de peça"]);
const h = ev.historicoDe(id)[0];
igual("o evento guarda de onde e para onde",
  [h.dados.de.semana, h.dados.para.semana], [37, 38]);

let recusouEdicao = false;
try { ev.editar(a, { semana: 40 }); } catch (e) { recusouEdicao = true; }
ok("editar não consegue mexer na semana pelas costas", recusouEdicao);

// A semana 38 começa em 14/09; com 2 dias, o prazo é 15/09.
await ev.aplicar(ev.concluir(a, "2026-09-15"));
a = ev.porId(id);
igual("concluída no prazo", modelo.situacaoDe(a), "Concluída");
await ev.aplicar(ev.concluir(a, "2026-09-25"));
igual("concluída depois do prazo", modelo.situacaoDe(ev.porId(id)), "Concluída com atraso");

const c = ev.conferir();
ok("tocar a fita de novo dá o mesmo estado", c.ok,
  JSON.stringify(c.divergencias.slice(0, 1)));

// ── a planilha de verdade ───────────────────────────────────────────────────
titulo("importar.js — a planilha da programação");

const caminho = process.argv[2] ||
  "/root/.claude/uploads/3a385572-107b-54f9-9b46-4352cfa98089/6f140278-Programacao_Servicos_Makro_83_1.xlsx";
let abas = null;
try {
  abas = await pl.ler(arquivoFalso(caminho, await readFile(caminho)));
} catch (e) {
  console.log(`  (pulando: não achei a planilha em ${caminho})`);
}

if (abas) {
  ok("reconheceu a planilha da Makro", imp.ehPlanilhaMakro(abas));
  const { atividades, avisos, clientes } = imp.lerPlanilhaMakro(abas, 2026);
  igual("754 atividades", atividades.length, 754);
  igual("341 com data de conclusão", atividades.filter(x => x.concluida_em).length, 341);
  igual("31 canceladas", atividades.filter(x => x.cancelada).length, 31);
  // 263 é o mesmo número que a aba Hoje da planilha dele mostra em "na carteira".
  igual("263 na carteira",
    atividades.filter(x => !x.semana && !x.concluida_em && !x.cancelada).length, 263);
  // 434, e não as 459 células preenchidas: 25 delas dizem "ABRIR OS", que é
  // recado e não ordem — o indicador de cobertura da planilha as contava.
  igual("362 com OS", atividades.filter(x => x.os).length, 362);
  igual("2 recados de 'abrir OS' separados",
    avisos.filter(x => x.tipo === "os_a_abrir").length, 2);
  ok("toda OS ficou com seis dígitos",
    atividades.every(x => [x.os, ...x.os_outras].every(o => !o || o.length === 6)));
  igual("754 IDs, todos únicos", new Set(atividades.map(x => x.id)).size, 754);
  igual("640,5 HH somados",
    Math.round(atividades.reduce((s, x) => s + x.hh, 0) * 10) / 10, 640.5);
  igual("66 na oficina terceirizada",
    atividades.filter(x => x.oficina === "Terceirizada").length, 66);
  igual("25 categorias de HH",
    new Set(atividades.map(x => x.categoria_hh).filter(Boolean)).size, 25);
  igual("173 com motivo escrito", atividades.filter(x => x.motivo).length, 173);
  igual("64 frotas", new Set(atividades.map(x => x.frota).filter(Boolean)).size, 64);
  ok("achou o cliente de alguma frota", clientes.size > 0);
  console.log(`  · avisos de 'marcada sem data': ${avisos.length}`);

  // A carga inteira entra pelo log, como na tela — do zero, para o número
  // bater com o da planilha e não com o que os testes de cima deixaram.
  await dados.apagarTudo();
  await ev.carregar();
  await ev.aplicar(
    atividades.map(x => ev.criar(x, "planilha", caminho.split("/").pop())),
    { silencioso: true });
  igual("as 754 entraram pelo log", ev.lista().length, 754);
  const c2 = ev.conferir();
  ok("com a carga real, a fita continua fechando", c2.ok);

  // ── backup ida e volta ────────────────────────────────────────────────────
  titulo("backup.js — exportar, apagar, importar");
  const antes = bk.assinatura();
  const arquivo = JSON.parse(JSON.stringify(await bk.exportar()));
  await bk.restaurar(arquivo);
  igual("o backup volta idêntico", bk.assinatura() === antes, true);
  igual("e com as mesmas atividades", ev.lista().length, 754);
  // um backup adulterado não troca o endereço do banco nem a sessão deste aparelho
  const nuvemAntes = await dados.lerMeta("nuvem", null), sessaoAntes = await dados.lerMeta("sessao", null);
  await bk.restaurar({ ...arquivo, preferencias: { ...arquivo.preferencias,
    nuvem: { url: "https://servidor-de-outra-pessoa.example", chave: "x".repeat(40) }, sessao: { access_token: "falso" } } });
  igual("restaurar só traz as preferências do backup: o banco e a sessão ficam como estavam",
    [await dados.lerMeta("nuvem", null), await dados.lerMeta("sessao", null)], [nuvemAntes, sessaoAntes]);
  igual("e a fita volta igual", bk.assinatura() === antes, true);
  // um evento com um campo "__proto__" (do banco ou de um backup) não mexe no protótipo da atividade
  {
    const alvo = ev.lista()[0];
    const mapas = ev.reconstruir([...ev.log, { id: "teste-proto", tipo: "editada", alvo: alvo.id, alvo_tipo: "atividade",
      ts: new Date().toISOString(), autor: "Teste", dados: JSON.parse('{"para": {"__proto__": {"cancelada": true}, "obs": "editada"}}') }]);
    const a = mapas.atividade.get(alvo.id);
    igual("um campo __proto__ num evento é ignorado; os outros campos entram",
      [Object.getPrototypeOf(a) === Object.prototype, a.cancelada === true && !alvo.cancelada, a.obs], [true, false, "editada"]);
  }

  // ── Protheus ──────────────────────────────────────────────────────────────
  titulo("importar.js — cruzamento com a base do Protheus");
  const atuais = ev.lista();
  // Uma OS que está aberta e cobre uma atividade só: é o caso limpo de baixa.
  const porOS = new Map();
  for (const x of atuais) if (x.os) porOS.set(x.os, (porOS.get(x.os) || 0) + 1);
  const comOS = atuais.find(x => x.os && !x.concluida_em && !x.cancelada &&
    porOS.get(x.os) === 1);
  const semOS = atuais.find(x => !x.os && !x.concluida_em && !x.cancelada &&
    x.atividade && x.frota);

  const cab = ["Ordem de Serviço", "Equipamento", "Descrição do Serviço",
    "Tipo Manutenção", "Status", "Dt Abertura", "Dt Encerramento"];
  const mapa = imp.sugerirMapa(cab);
  igual("adivinhou as colunas do export", [mapa.os, mapa.frota, mapa.atividade], [0, 1, 2]);

  const linhas = [cab,
    ["999001", "F-000", "Serviço que não existe aqui", "Corretiva", "Aberta", "01/09/2026", ""],
    [comOS.os, comOS.frota, comOS.atividade, "Corretiva", "Encerrada", "01/09/2026", "10/09/2026"],
    [comOS.os === "021188" ? "021189" : "021188", "F-XXX", "Qualquer coisa", "", "Aberta", "", ""],
    ["999002", semOS.frota, semOS.atividade, "Corretiva", "Aberta", "02/09/2026", ""],
    ["", "F-000", "Linha sem OS", "", "", "", ""],
  ];
  const regs = imp.lerProtheus(linhas, 0, mapa);
  const rec = imp.reconciliar(regs, atuais);
  ok("OS desconhecida entra como nova", rec.novas.some(x => x.os === "999001"));
  ok("OS conhecida e encerrada vira proposta de baixa",
    rec.baixas.some(x => x.reg.os === comOS.os));
  ok("mesma atividade sem OS vira proposta de vínculo",
    rec.vincular.some(x => x.reg.os === "999002" && x.atividade.id === semOS.id));
  ok("linha sem OS é separada e não some calada", rec.sem_os.length === 1);
  const div = rec.divergentes.length;
  console.log(`  · divergências de frota encontradas: ${div}`);


  // ── movimentações ─────────────────────────────────────────────────────────
  titulo("importar.js — movimentações");
  const { movimentacoes, divergencias } = imp.lerMovimentacoes(abas);
  igual("51 movimentações", movimentacoes.length, 51);
  const pt = modelo.pontualidade(movimentacoes, "2026-10-08");
  // As contas da planilha: concluída sem prazo prometido conta como no prazo.
  igual("33 concluídas, 19 no prazo (como a planilha)", [pt.concluidas, pt.no_prazo], [33, 19]);
  igual("48 dias perdidos (como a planilha)", pt.dias_perdidos, 48);
  igual("2 voltaram sem ninguém ter prometido data", pt.sem_promessa, 2);
  igual("18 ainda fora", pt.aguardando + pt.atrasadas, 18);
  igual("e a conta fecha com as 51",
    pt.concluidas + pt.aguardando + pt.atrasadas, 51);
  ok("e os dias das atrasadas em aberto aparecem à parte", pt.dias_correndo > 0);
  // A planilha traz a situação DIGITADA. Em vez de confiar ou descartar calado,
  // o importador lista o que discorda das datas — e essa lista não pode sumir.
  ok("lista o que a coluna digitada diz diferente das datas", divergencias.length > 0);
  console.log(`  · divergências entre a situação digitada e as datas: ${divergencias.length}`);

  ok("o que a planilha diz que chegou entra aprovado (é o registro do PCM)",
    movimentacoes.filter(x => x.chegou_em).every(x => x.aprovada));
  {
    // O banco de hoje tem movimentações importadas antes da aprovação existir:
    // sem o campo, a concluída na planilha também conta como aprovada.
    const velha = { ...movimentacoes.find(x => x.chegou_em) };
    delete velha.aprovada;
    const m0 = ev.reconstruir([{ id: "x1", ts: "2026-10-09T10:00:00Z", tipo: "importada",
      alvo: "M-VELHA", alvo_tipo: "movimentacao", dados: velha }]).movimentacao.get("M-VELHA");
    igual("importação antiga: concluída na planilha aparece Concluída, não 'aguardando'",
      modelo.situacaoMovimentacao(m0).startsWith("Concluída"), true);
  }
  ok("e a troca de nome não vira divergência (Entregue → Concluída)",
    !divergencias.some(d => modelo.situacaoMovNova(d.escrita) === d.calculada));

  const m1 = { ...modelo.moldeMovimentacao(), frota: "F-1",
    prometida_para: "2026-10-01", chegou_em: "2026-10-03" };
  igual("concluída e ainda não conferida", modelo.situacaoMovimentacao(m1), "Aguardando aprovação");
  igual("aprovada depois do prometido", modelo.situacaoMovimentacao({ ...m1, aprovada: true }),
    "Concluída com atraso");
  igual("aprovada no prazo", modelo.situacaoMovimentacao({ ...m1, aprovada: true,
    chegou_em: "2026-10-01" }), "Concluída");
  igual("e o atraso é de 2 dias", modelo.atrasoMovimentacao(m1), 2);
  const m2 = { ...modelo.moldeMovimentacao(), prometida_para: "2026-10-01" };
  igual("não concluiu e o prazo passou", modelo.situacaoMovimentacao(m2, "2026-10-08"), "Atrasada");
  igual("vence hoje", modelo.situacaoMovimentacao(m2, "2026-10-01"), "Vence hoje");
  igual("antes do prazo, em aberto", modelo.situacaoMovimentacao(m2, "2026-09-30"), "Em aberto");
  igual("sem data prometida, sem prazo",
    modelo.situacaoMovimentacao(modelo.moldeMovimentacao()), "Sem prazo");
  igual("o atraso cresce contra hoje", modelo.atrasoMovimentacao(m2, "2026-10-08"), 7);

  // ── preventivas ───────────────────────────────────────────────────────────
  titulo("importar.js — preventivas e o aperto de mão");
  const { preventivas: noPlano, fora: foraDoPlano, mes } = imp.lerPreventivas(abas);
  // A aba tem duas tabelas: o plano e, no pé, o quadro "FORA DO PLANO". Ler
  // tudo como uma tabela só dava 37 — com o título do quadro virando frota.
  igual("29 linhas no plano do mês", noPlano.length, 29);
  igual("e 7 frotas no quadro de fora", foraDoPlano.length, 7);
  ok("o título do quadro não vira frota",
    ![...noPlano, ...foraDoPlano].some(p => /fora do plano/i.test(p.frota)));
  const rp = modelo.resumoPreventivas([...noPlano, ...foraDoPlano], "2026-10-08");
  igual("33 preventivas a fazer, como no alto da aba", rp.preventivas, 33);
  igual("em 25 frotas", rp.frotas, 25);
  igual("8 passam para o mês seguinte (Status Reprogramada)", rp.reprogramadas, 8);
  igual("4 em andamento (Status)", rp.em_andamento, 4);
  igual("ID pela frota e pelo mês, não pela linha", noPlano[0].id, "P-Out-26-F-745");
  const preventivas = [...noPlano, ...foraDoPlano];
  igual("do mês Out-26", mes, "Out-26");
  igual("6 com 'disponível agora' separado da data",
    preventivas.filter(p => p.disponivel_agora).length, 6);
  igual("13 com data da operação",
    preventivas.filter(p => p.disponivel_em).length, 13);
  const espera = preventivas.filter(modelo.preventivaAberta)
    .reduce((m, p) => { const q = modelo.esperandoQuem(p) || "—"; m[q] = (m[q] || 0) + 1; return m; }, {});
  console.log("  · esperando:", JSON.stringify(espera));
  ok("a bola está dividida entre as duas áreas", espera["Operação"] > 0 && espera.PCM > 0);

  const p0 = { ...modelo.moldePreventiva(), frota: "F-9", vence: "2026-10-20" };
  igual("sem resposta da operação, a bola é dela", modelo.esperandoQuem(p0), "Operação");
  const p1 = { ...p0, disponivel_agora: true };
  igual("respondida, a bola passa para o PCM", modelo.esperandoQuem(p1), "PCM");
  // a parada no futuro, sempre: com data fixa o teste vencia junto com o calendário
  const p2 = { ...p1, dia_parada: modelo.somaDias(modelo.hoje(), 5) };
  igual("com parada marcada, ninguém está travando", modelo.esperandoQuem(p2), "");
  igual("e a situação é Programada, como na planilha", modelo.situacaoPreventiva(p2, "2026-10-08"), "Programada");

  // ── reimportar não duplica ────────────────────────────────────────────────
  titulo("eventos.js — reimportar a mesma planilha");
  const antesDeReimportar = ev.lista().length;
  await ev.aplicar([
    ...atividades.map(x => ev.criar(x, "planilha", "de novo", "atividade")),
    ...movimentacoes.map(x => ev.criar(x, "planilha", "de novo", "movimentacao")),
    ...preventivas.map(x => ev.criar(x, "planilha", "de novo", "preventiva")),
  ], { silencioso: true });
  igual("continua com as mesmas atividades", ev.lista().length, antesDeReimportar);
  igual("e com as mesmas movimentações", ev.lista("movimentacao").length, 51);
  igual("e com as mesmas preventivas", ev.lista("preventiva").length, 36);
  ok("a fita continua fechando depois de reimportar", ev.conferir().ok);

  // ── preventivas casam pela frota, não pela linha ──────────────────────────
  titulo("importar.js — preventiva casa pela frota");
  {
    const existentes = [...ev.estado.preventiva.values()];
    // A planilha ganha uma linha nova no TOPO do plano: tudo desce uma linha.
    const aba = abas.find(a => /^Preventivas/.test(a.nome));
    const iCab = aba.linhas.findIndex(L => (L || [])[0] === "Frota");
    const comLinhaNova = abas.map(a => a !== aba ? a : { ...a, linhas: [
      ...a.linhas.slice(0, iCab + 1), ["F-999", "Cavalo", "Matriz", "1 ano", 1],
      ...a.linhas.slice(iCab + 1)] });
    const r2 = imp.lerPreventivas(comLinhaNova, existentes);
    const idDe = f => (r2.preventivas.find(p => p.frota === f) || {}).id;
    igual("a F-745 continua com o mesmo ID", idDe("F-745"),
      existentes.find(p => p.frota === "F-745").id);
    igual("a nova ganha o seu", idDe("F-999"), "P-Out-26-F-999");
    igual("e ninguém sai do mapa", r2.sairam.length, 0);

    // O banco de hoje tem IDs pela posição (P-0001…) e a linha-título do
    // quadro de fora (P-0030) como se fosse frota.
    const velhas = [...noPlano, { ...modelo.moldePreventiva(), mes: "Out-26",
      frota: "FORA DO PLANO DE OUTUBRO  ·  não entram na conta acima" }, ...foraDoPlano]
      .map((p, i) => ({ ...p, fonte: "x.xlsx", id: `P-${String(i + 1).padStart(4, "0")}` }));
    const r3 = imp.lerPreventivas(abas, velhas);
    igual("reaproveita o ID que a F-745 já tinha", r3.preventivas[0].id, "P-0001");
    igual("a frota de fora reaproveita o dela", r3.fora.find(p => p.frota === "F-818").id,
      velhas.find(p => p.frota === "F-818").id);
    igual("só a linha-título sai do mapa", r3.sairam.map(p => p.id), ["P-0030"]);
  }

  // ── reimportar não apaga o que foi lançado no site ────────────────────────
  // Planilha e site convivem: ele reimporta a planilha enquanto a equipe
  // aponta no site. Antes, a importação mais recente passava por cima de tudo —
  // a chegada da frota e a baixa dadas no site sumiam, porque a planilha não
  // sabia delas.
  titulo("eventos.js — reimportar respeita o que foi lançado no site");
  await entrarComo("Mateus");
  const movAberta1 = ev.lista("movimentacao").find(modelo.movimentacaoAberta);
  const ativAberta = ev.lista().find(x => x.semana && modelo.aberta(x));
  const ativOutra = ev.lista().find(x => modelo.aberta(x) && x.id !== ativAberta.id);
  await ev.aplicar([ev.chegou(movAberta1, "2026-10-09"), ev.concluir(ativAberta, "2026-10-08")]);
  const planilhaMudada = atividades.map(x => x.id === ativOutra.id
    ? { ...x, atividade: x.atividade + " (corrigido na planilha)" } : x);
  await ev.aplicar([
    ...planilhaMudada.map(x => ev.criar(x, "planilha", "terceira vez", "atividade")),
    ...movimentacoes.map(x => ev.criar(x, "planilha", "terceira vez", "movimentacao")),
  ], { silencioso: true });
  igual("a chegada apontada no site continua lá",
    ev.porId(movAberta1.id, "movimentacao").chegou_em, "2026-10-09");
  igual("a baixa dada no site continua lá", ev.porId(ativAberta.id).concluida_em, "2026-10-08");
  ok("e o que mudou na planilha, e o site nunca mexeu, entra",
    ev.porId(ativOutra.id).atividade.endsWith("(corrigido na planilha)"));
  ok("a fita fecha com planilha e site misturados", ev.conferir().ok);

  // ── excluir e desfazer ────────────────────────────────────────────────────
  // Excluir é do PCM, em qualquer tipo; a exclusão some das telas, mas o
  // registro fica e o que foi excluído volta com o mesmo conteúdo.
  titulo("eventos.js — excluir e desfazer a exclusão");
  await entrarComo("Mateus");
  const alvoExcl = ev.lista().find(x => x.semana && modelo.aberta(x) && !x.cancelada);
  const antesExcl = ev.lista().length;
  await ev.aplicar(ev.excluir(alvoExcl, "teste de exclusão"));
  igual("excluída some das telas", ev.lista().length, antesExcl - 1);
  igual("mas continua no estado, marcada", ev.porId(alvoExcl.id).excluida, true);
  await ev.aplicar(ev.reincluir(alvoExcl));
  igual("desfazer a exclusão devolve a atividade", ev.lista().length, antesExcl);
  igual("e ela volta sem perder nada", ev.porId(alvoExcl.id).atividade, alvoExcl.atividade);
  await entrarComo("Pedro");
  let barrouExcl = "";
  try { ev.excluir(alvoExcl, "x", "atividade"); } catch (e) { barrouExcl = e.message; }
  ok("a operação não exclui nada", !!barrouExcl, barrouExcl);
  let barrouMov = "";
  const movExcl = ev.lista("movimentacao").find(modelo.movimentacaoAberta);
  try { ev.excluir(movExcl, "x", "movimentacao"); } catch (e) { barrouMov = e.message; }
  ok("nem exclui movimentação — só cancela", !!barrouMov, barrouMov);
  await entrarComo("Mateus");

  // ── quem pode o quê ───────────────────────────────────────────────────────
  titulo("pessoas.js — o que a operação faz e o que não faz");
  await entrarComo("Pedro");
  igual("Pedro é operação", pessoas.papel(), "operacao");

  const umaAberta = ev.lista().find(x => x.semana && !x.concluida_em && !x.cancelada);
  let barrou = "";
  try { ev.reprogramar(umaAberta, { ano: 2026, semana: 45, dia: "Seg", dias: 1 }, "qualquer"); }
  catch (e) { barrou = e.message; }
  ok("a operação não reprograma a oficina", !!barrou, barrou);
  let barrou2 = "";
  try { ev.concluir(umaAberta, "2026-10-08"); } catch (e) { barrou2 = e.message; }
  ok("nem dá baixa em serviço", !!barrou2, barrou2);

  const movAberta = ev.lista("movimentacao").find(modelo.movimentacaoAberta);
  await ev.aplicar(ev.chegou(movAberta, "2026-10-08"));
  igual("mas conclui a movimentação",
    ev.porId(movAberta.id, "movimentacao").chegou_em, "2026-10-08");
  igual("e o registro guarda que foi o Pedro",
    ev.historicoDe(movAberta.id)[0].autor, "Pedro");
  igual("concluída pela operação, espera o PCM aprovar",
    modelo.situacaoMovimentacao(ev.porId(movAberta.id, "movimentacao")), "Aguardando aprovação");
  ok("e entra na fila de aprovação",
    modelo.movimentacaoParaAprovar(ev.porId(movAberta.id, "movimentacao")));
  // Um "editada" (que a operação pode gravar) não serve de atalho para aprovar.
  await ev.aplicar({ tipo: "editada", alvo: movAberta.id, alvo_tipo: "movimentacao",
    dados: { de: {}, para: { aprovada: true, aprovada_por: "Pedro" } } });
  ok("editar não aprova — aprovar é só do PCM",
    modelo.movimentacaoParaAprovar(ev.porId(movAberta.id, "movimentacao")));
  const [criadaJa] = await ev.aplicar(ev.pedirMovimentacao({ frota: "F-ATALHO",
    chegou_em: "2026-10-08", aprovada: true }));
  ok("nem criar uma já aprovada",
    !ev.porId(criadaJa.alvo, "movimentacao").aprovada);
  // A solicitação diz o que fazer, onde e com que prioridade — e muda depois.
  const [pedida] = await ev.aplicar(ev.pedirMovimentacao({ frota: "F-EDITA", acao: "Coletar",
    destino: "Cardan Service", prioridade: "Média", para_que: "peça do câmbio" }));
  const antesEd = ev.porId(pedida.alvo, "movimentacao");
  igual("a solicitação guarda o que fazer, onde e a prioridade",
    [antesEd.acao, antesEd.destino, antesEd.prioridade], ["Coletar", "Cardan Service", "Média"]);
  await ev.aplicar(ev.editar(antesEd,
    { acao: "Realizar TOP", destino: "Box de óleo", prioridade: "Alta", para_que: "peça do câmbio" }, "movimentacao"));
  const depoisEd = ev.porId(pedida.alvo, "movimentacao");
  igual("a operação edita a solicitação depois de criada",
    [depoisEd.acao, depoisEd.destino, depoisEd.prioridade, depoisEd.para_que],
    ["Realizar TOP", "Box de óleo", "Alta", "peça do câmbio"]);
  igual("e só o que mudou vai para o registro",
    Object.keys(ev.historicoDe(pedida.alvo)[0].dados.para).sort(), ["acao", "destino", "prioridade"]);
  ok("editar sem mudar nada não grava",
    ev.editar(depoisEd, { acao: "Realizar TOP", prioridade: "Alta" }, "movimentacao") === null);
  // A justificativa: quem está no pátio diz por que a frota atrasou.
  await ev.aplicar(ev.justificar(ev.porId(movAberta.id, "movimentacao"),
    { motivo: "A frota estava em viagem para Natal", quem: "Operação", texto: "" }, "movimentacao"));
  const justificada = ev.porId(movAberta.id, "movimentacao");
  igual("a operação justifica a movimentação: por quê e quem",
    [justificada.motivo_atraso, justificada.quem_atrasou],
    ["A frota estava em viagem para Natal", "Operação"]);
  let barrouJust = "";
  try { ev.justificar(umaAberta, { motivo: "Peça não chegou" }); } catch (e) { barrouJust = e.message; }
  ok("mas não justifica atividade (OS) — isso é do PCM", !!barrouJust, barrouJust);
  let semPorque = "";
  try { ev.justificar(justificada, { quem: "Operação" }, "movimentacao"); } catch (e) { semPorque = e.message; }
  ok("justificar sem dizer por quê é recusado", !!semPorque, semPorque);

  let barrouAprovar = "";
  try { ev.aprovarMovimentacao(ev.porId(movAberta.id, "movimentacao")); }
  catch (e) { barrouAprovar = e.message; }
  ok("a operação não aprova o que ela mesma concluiu", !!barrouAprovar, barrouAprovar);

  const prevSemData = ev.lista("preventiva").find(x => modelo.esperandoQuem(x) === "Operação");
  await ev.aplicar(ev.informarDisponibilidade(prevSemData, "agora"));
  igual("e informa quando a frota fica livre",
    modelo.esperandoQuem(ev.porId(prevSemData.id, "preventiva")), "PCM");
  let barrou3 = "";
  try { ev.marcarParada(ev.porId(prevSemData.id, "preventiva"), "2026-10-20"); }
  catch (e) { barrou3 = e.message; }
  ok("mas não marca o dia da parada", !!barrou3, barrou3);

  await entrarComo("Mateus");
  await ev.aplicar(ev.aprovarMovimentacao(ev.porId(movAberta.id, "movimentacao")));
  const aprovadaMov = ev.porId(movAberta.id, "movimentacao");
  ok("o PCM aprova e ela sai da fila", !modelo.movimentacaoParaAprovar(aprovadaMov) &&
    modelo.situacaoMovimentacao(aprovadaMov).startsWith("Concluída"));
  igual("e fica dito quem aprovou", aprovadaMov.aprovada_por, "Mateus");

  const outraMov = ev.lista("movimentacao").find(modelo.movimentacaoAberta);
  await entrarComo("Pedro");
  await ev.aplicar(ev.chegou(outraMov, "2026-10-08"));
  await entrarComo("Mateus");
  let semMotivo = "";
  try { ev.devolverMovimentacao(ev.porId(outraMov.id, "movimentacao"), ""); }
  catch (e) { semMotivo = e.message; }
  ok("devolver exige o motivo", !!semMotivo, semMotivo);
  await ev.aplicar(ev.devolverMovimentacao(ev.porId(outraMov.id, "movimentacao"),
    "a frota ainda está no fornecedor"));
  const devolvida = ev.porId(outraMov.id, "movimentacao");
  ok("devolvida, volta a ficar em aberto", modelo.movimentacaoAberta(devolvida));
  igual("com o porquê à vista", devolvida.motivo_devolucao, "a frota ainda está no fornecedor");

  const terceiraMov = ev.lista("movimentacao").find(modelo.movimentacaoAberta);
  await ev.aplicar(ev.chegou(terceiraMov, "2026-10-09"));
  ok("quando o próprio PCM conclui, já vai aprovada",
    ev.porId(terceiraMov.id, "movimentacao").aprovada);

  // O PCM justifica a OS: o porquê vai para o "SE NÃO FOI, POR QUÊ", e quem
  // atrasou, quando dito, manda no "de quem é o atraso".
  const osAtrasada = ev.lista().find(x => modelo.aberta(x) && !x.motivo);
  await ev.aplicar(ev.justificar(osAtrasada, { motivo: "Peça não chegou", quem: "Terceiro",
    texto: "fornecedor atrasou a entrega" }));
  const osJust = ev.porId(osAtrasada.id);
  igual("a OS ganha o porquê, quem atrasou e o detalhe",
    [osJust.motivo, osJust.quem_atrasou, osJust.justificativa],
    ["Peça não chegou", "Terceiro", "fornecedor atrasou a entrega"]);
  ok("quem atrasou informado vale mais que o deduzido do motivo (Peça → Suprimentos)",
    modelo.atrasoPorArea([osJust]).por.Terceiro && !modelo.atrasoPorArea([osJust]).por.Suprimentos);
  const soTexto = ev.lista().find(x => modelo.aberta(x) && !x.motivo);
  await ev.aplicar(ev.justificar(soTexto, { texto: "cliente pediu para segurar" }));
  igual("sem motivo da lista, o que foi escrito é o porquê", ev.porId(soTexto.id).motivo,
    "cliente pediu para segurar");
  ok("a fita fecha com as justificativas", ev.conferir().ok);

  await ev.aplicar(ev.marcarParada(ev.porId(prevSemData.id, "preventiva"), modelo.somaDias(modelo.hoje(), 3)));
  igual("o PCM marca, e aí ninguém está travando",
    modelo.esperandoQuem(ev.porId(prevSemData.id, "preventiva")), "");
  ok("a fita fecha com os três tipos de objeto dentro", ev.conferir().ok);

  // ── de quem é o atraso ────────────────────────────────────────────────────
  titulo("modelo.js — o atraso tem endereço");
  igual("peça não chegou é de suprimentos",
    modelo.areaDoMotivo("Peça não chegou"), "Suprimentos");
  igual("frota não chegou é da operação",
    modelo.areaDoMotivo("Frota não chegou na oficina"), "Operação");
  const ar = modelo.atrasoPorArea(ev.lista());
  ok("as áreas aparecem com contagem", Object.keys(ar.por).length >= 3,
    JSON.stringify(Object.keys(ar.por)));
  console.log("  · atraso por área:",
    JSON.stringify(Object.fromEntries(Object.entries(ar.por).map(([k, v]) => [k, v.total]))));

  // ── aderência e vazão são perguntas diferentes ───────────────────────────
  titulo("modelo.js — do que planejei × do que saiu");
  const ad41 = modelo.aderencia(ev.lista(), 2026, 41);
  const fn41 = modelo.fechadasNaSemana(ev.lista(), 2026, 41);
  const fn40 = modelo.fechadasNaSemana(ev.lista(), 2026, 40);
  console.log(`  · semana 41: aderência ${ad41.pct}% (${ad41.concluidas}/${ad41.programadas}), ` +
    `fechados na semana ${fn41.total}`);
  console.log(`  · semana 40: fechados na semana ${fn40.total}, ` +
    `sendo ${fn40.extras} extras e ${fn40.de_outras_semanas} de semanas anteriores`);
  ok("a vazão conta o extra que a aderência deixa de fora", fn40.extras > 0);
  ok("e enxerga o atrasado que fechou fora da semana dele", fn40.de_outras_semanas > 0);
  ok("aderência e vazão dão números diferentes na mesma semana",
    fn40.total !== ad41.concluidas);

  // ── carga em HH ───────────────────────────────────────────────────────────
  titulo("modelo.js — HH mede carga, não prazo");
  const cg = modelo.cargaHH(ev.lista(), 2026, 41);
  ok("a semana 41 tem HH somado", cg.total > 0, JSON.stringify(cg));
  ok("a terceirizada fica fora do total da equipe",
    cg.total === Math.round((cg.feito + cg.aberto) * 10) / 10,
    `${cg.total} ≠ ${cg.feito} + ${cg.aberto}`);
  ok("e diz quantas atividades estão sem HH estimado",
    Number.isInteger(cg.sem_estimativa) && cg.sem_estimativa <= cg.atividades,
    `${cg.sem_estimativa} de ${cg.atividades}`);
  const cg36 = modelo.cargaHH(ev.lista(), 2026, 36);
  ok("numa semana antiga, há atividade sem HH estimado", cg36.sem_estimativa > 0,
    JSON.stringify(cg36));
}

// ── o fechamento da semana ──────────────────────────────────────────────────
// O pedido: o número da semana não pode subir sozinho depois que ela acaba —
// baixa dada na segunda e atividade empurrada para a frente faziam a semana
// velha virar 100%. Na planilha, a coluna amarela; aqui, o fechamento.
titulo("fechamento.js — a semana fechada não muda");
{
  const fech = await import("../js/fechamento.js");
  igual("a semana 41 fecha na sexta 09/10 às 23h59 de Mossoró",
    modelo.corteDaSemana(2026, 41), "2026-10-10T03:00:00.000Z");

  const base = { ...modelo.molde(), frota: "F-T", tipo: "Corretiva", origem: "Programada", oficina: "Interna" };
  const nova = (id, ts, atividade, dia) => ({ id: "i" + id, ts, tipo: "importada", alvo: id,
    alvo_tipo: "atividade", origem: "planilha", dados: { ...base, atividade, ano: 2026, semana: 41, dia, dias: 1 } });
  const fita = [
    nova("T1", "2026-10-05T10:00:00.000Z", "um", "Seg"),
    nova("T2", "2026-10-05T10:00:00.001Z", "dois", "Ter"),
    nova("T3", "2026-10-05T10:00:00.002Z", "três", "Qua"),
    { id: "c1", ts: "2026-10-06T12:00:00.000Z", tipo: "concluida", alvo: "T1", alvo_tipo: "atividade", dados: { em: "2026-10-05" } },
    // segunda-feira seguinte: a baixa da T2 dada atrasada, com a data de sexta…
    { id: "c2", ts: "2026-10-12T12:00:00.000Z", tipo: "concluida", alvo: "T2", alvo_tipo: "atividade", dados: { em: "2026-10-09" } },
    // …e a T3 empurrada para a semana 42
    { id: "r3", ts: "2026-10-12T12:05:00.000Z", tipo: "reprogramada", alvo: "T3", alvo_tipo: "atividade",
      motivo: "frota em viagem", dados: { de: { ano: 2026, semana: 41, dia: "Qua", dias: 1, hh: 0 },
        para: { ano: 2026, semana: 42, dia: "Seg", dias: 1, hh: 0 } } },
  ];
  const op = { fita, registrados: new Map(), agora: "2026-10-13T12:00:00.000Z", hoje: "2026-10-13" };
  const f41 = fech.fechamento(2026, 41, op);
  igual("calculada hoje, a semana 41 já deu 100%", f41.ao_vivo.aderencia, 1);
  igual("mas ninguém fechou e ela fecha sozinha", f41.modo, "automatico");
  igual("com o número da sexta: 1 de 3", [f41.numeros.concluidas_plano, f41.numeros.plano], [1, 3]);
  igual("e é esse que vale", fech.vale(f41, "aderencia"), 1 / 3);

  const durante = fech.fechamento(2026, 41, { ...op, agora: "2026-10-09T18:00:00.000Z", hoje: "2026-10-09" });
  igual("antes da sexta 23h59 a semana está em andamento", durante.modo, "em_andamento");
  ok("e não tem número congelado", durante.numeros === null);

  const f40 = fech.fechamento(2026, 40, op);
  igual("semana que acabou antes de existir a fita fica sem fechamento", f40.modo, "sem_fechamento");

  const registrados = new Map([[ev.chaveSemana(2026, 41), { aderencia: 0.84, cumprimento: 0.6292, origem: "planilha" }]]);
  const fr = fech.fechamento(2026, 41, { ...op, registrados });
  igual("o registrado vale acima do automático", [fr.modo, fech.vale(fr, "aderencia")], ["registrado", 0.84]);
  ok("e o da sexta continua à mão para comparar", fr.sexta && fr.sexta.aderencia === 1 / 3);
  // a baixa da T2 foi lançada na segunda com data de sexta: o serviço saiu na
  // semana, só a baixa atrasou. A T3, empurrada para a 42, segue contando como não feita.
  igual("na sexta com as baixas lançadas depois: 2 de 3, a reprogramada continua fora",
    [f41.sextaComBaixas.concluidas_plano, f41.sextaComBaixas.plano], [2, 3]);
  const soDepois = [...fita, { id: "c9", ts: "2026-10-13T09:00:00.000Z", tipo: "concluida", alvo: "T3",
    alvo_tipo: "atividade", dados: { em: "2026-10-13" } }];
  igual("baixa com data depois da sexta não entra",
    fech.fechamento(2026, 41, { ...op, fita: soDepois }).sextaComBaixas.concluidas_plano, 2);

  // pelo registro, como na tela
  await entrarComo("Mateus");
  await ev.aplicar(ev.fecharSemana(2026, 39, { aderencia: 0.647, cumprimento: 0.707 }, { obs: "fechada na reunião" }));
  const r39 = ev.fechamentoDe(2026, 39);
  igual("o PCM fecha a semana e o número fica", [r39.aderencia, r39.fechada_por, r39.obs], [0.647, "Mateus", "fechada na reunião"]);
  let semMotivo = "";
  try { ev.fecharSemana(2026, 39, { aderencia: 1 }); } catch (e) { semMotivo = e.message; }
  ok("fechar de novo sem motivo não passa", /motivo/i.test(semMotivo), semMotivo);
  await ev.aplicar(ev.fecharSemana(2026, 39, { aderencia: 0.7, cumprimento: 0.75 }, { motivo: "faltou a baixa da F-2118" }));
  igual("com motivo, o novo número substitui", [ev.fechamentoDe(2026, 39).aderencia, ev.fechamentoDe(2026, 39).motivo],
    [0.7, "faltou a baixa da F-2118"]);
  igual("e os dois fechamentos ficam no registro",
    ev.log.filter(e => e.alvo === ev.chaveSemana(2026, 39)).length, 2);
  ok("a fita fecha com as semanas dentro", ev.conferir().ok);
  // Com o banco ligado e a regra antiga (sem `semana`), o site não oferece
  // fechar: o lançamento seria recusado e a fila de quem fechou travaria.
  const cfgF = await import("../js/config.js");
  ok("com o banco ligado e a regra antiga, o site não oferece fechar a semana",
    !nuvem.ligada() || cfgF.BANCO_ACEITA_FECHAMENTO || !fech.podeGravarFechamento(),
    `ligada=${nuvem.ligada()} aceita=${cfgF.BANCO_ACEITA_FECHAMENTO}`);
  await entrarComo("Pedro");
  let operacao = "";
  try { ev.fecharSemana(2026, 40, { aderencia: 1 }); } catch (e) { operacao = e.message; }
  ok("a operação não fecha a semana", /permiss/i.test(operacao), operacao);
  await entrarComo("Mateus");

  const c83 = "/root/.claude/uploads/3a385572-107b-54f9-9b46-4352cfa98089/f239cce9-Programacao_Servicos_Makro_83_2.xlsx";
  let abas83 = null;
  try { abas83 = await pl.ler(arquivoFalso(c83, await readFile(c83))); } catch (e) { console.log("  (pulando a 83_2: não achei)"); }
  if (abas83) {
    const lidos = imp.lerFechamentos(abas83, 2026);
    igual("a coluna amarela da 83_2 tem as semanas 35 a 39", lidos.map(x => x.semana), [35, 36, 37, 38, 39]);
    igual("a 35 foi registrada com 84% e 62,92%", [lidos[0].ano, lidos[0].aderencia, lidos[0].cumprimento], [2026, 0.84, 0.6292]);
    ok("com a observação da reunião", /^Número apresentado na reunião: 21 de 25/.test(lidos[0].obs), lidos[0].obs);
    ok("a 40 e a 41, com a amarela vazia, ficam de fora", !lidos.some(x => x.semana >= 40));
  }
  // A linha de tendência não mostra a conta de hoje de semana que acabou sem número
  const { naTendencia } = await import("../js/fechamento.js");
  igual("na tendência: semana encerrada sem número fica em branco; registrada, automática e em andamento entram",
    [naTendencia({ modo: "sem_fechamento", numeros: null, ao_vivo: { aderencia: 1 } }, "aderencia"),
      naTendencia({ modo: "registrado", numeros: { aderencia: 0.88 }, ao_vivo: { aderencia: 1 } }, "aderencia"),
      naTendencia({ modo: "automatico", numeros: { aderencia: 0.4 }, ao_vivo: { aderencia: 1 } }, "aderencia"),
      naTendencia({ modo: "em_andamento", numeros: null, ao_vivo: { aderencia: 0.5 } }, "aderencia")],
    [null, 0.88, 0.4, 0.5]);
}

// ── preventivas: reprogramar, incluir, editar, o que mudou ─────────────────
titulo("eventos.js — preventiva: reprogramar a parada, incluir frota, registro");
{
  await entrarComo("Mateus");
  const [cr] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-PREV1", mes: "Out-26",
    plano: "15 mil km", vence: "2026-10-20", hh: 4 }));
  const id = cr.alvo;
  const p0 = () => ev.porId(id, "preventiva");
  igual("incluir frota cria a preventiva no mês, lançada no site", [cr.tipo, p0().mes, p0().fonte, p0().plano],
    ["criada", "Out-26", "", "15 mil km"]);
  igual("e ela fica aguardando a operação", modelo.esperandoQuem(p0()), "Operação");
  let semFrota = "";
  try { ev.novaPreventiva({ mes: "Out-26" }); } catch (e) { semFrota = e.message; }
  ok("sem frota não inclui", /frota/i.test(semFrota), semFrota);

  await ev.aplicar(ev.informarDisponibilidade(p0(), "2026-10-14"));
  await ev.aplicar(ev.marcarParada(p0(), "2026-10-15", "Interna"));
  igual("a primeira parada não é reprogramação", [p0().reprog_parada, p0().parada_orig], [0, "2026-10-15"]);
  let semMotivo = "";
  try { ev.marcarParada(p0(), "2026-10-17"); } catch (e) { semMotivo = e.message; }
  ok("mudar o dia da parada sem motivo não passa", /motivo/i.test(semMotivo), semMotivo);
  ok("confirmar o mesmo dia não pede motivo", !!ev.marcarParada(p0(), "2026-10-15", "Terceiro"));
  await ev.aplicar(ev.marcarParada(p0(), "2026-10-17", "", "frota em viagem"));
  igual("reprogramada: conta, guarda a primeira data e o motivo",
    [p0().dia_parada, p0().reprog_parada, p0().parada_orig, p0().motivo_parada], ["2026-10-17", 1, "2026-10-15", "frota em viagem"]);
  await ev.aplicar(ev.informarDisponibilidade(p0(), "agora", "voltou antes"));
  igual("a liberação alterada também conta", p0().reprog_liberacao, 1);

  let editaParada = "";
  try { ev.editar(p0(), { dia_parada: "2026-10-30" }, "preventiva"); } catch (e) { editaParada = e.message; }
  ok("editar não troca a parada por fora da reprogramação", /próprio/i.test(editaParada), editaParada);
  await ev.aplicar(ev.editar(p0(), { vence: "2026-10-25", hh: 6 }, "preventiva"));
  igual("editar muda o resto", [p0().vence, p0().hh], ["2026-10-25", 6]);

  const mud = ev.mudancasDe(id, "preventiva");
  const reprog = mud.find(m => m.e.tipo === "prev_parada" && m.e.motivo);
  igual("o registro sabe o antes e o depois de cada passo",
    [reprog.antes.dia_parada, reprog.depois.dia_parada], ["2026-10-15", "2026-10-17"]);
  const ed = mud.find(m => m.e.tipo === "editada");
  igual("e o que a edição mudou", ed.mudou.map(x => x.campo).sort(), ["hh", "vence"]);
  ok("a fita fecha com a preventiva incluída", ev.conferir().ok);

  // a reimportação da planilha não tira do plano o que foi incluído no site
  const sairam = imp.lerPreventivas([{ nome: "Preventivas Out-26", linhas: [["Frota", "Preventivas"], ["F-OUTRA", "1 ano"]] }],
    [...ev.estado.preventiva.values()]).sairam;
  ok("reimportar a planilha não tira a frota incluída no site", !sairam.some(x => x.id === id),
    JSON.stringify(sairam.map(x => x.frota)));

  await entrarComo("Pedro");
  let opEdita = "";
  try { ev.editar(p0(), { obs: "x" }, "preventiva"); } catch (e) { opEdita = e.message; }
  ok("a operação não edita a preventiva", /permiss/i.test(opEdita), opEdita);
  let opInclui = "";
  try { ev.novaPreventiva({ frota: "F-X", mes: "Out-26" }); } catch (e) { opInclui = e.message; }
  ok("nem inclui frota no plano", /permiss/i.test(opInclui), opInclui);
  await entrarComo("Mateus");
}

titulo("a preventiva do plano e a OS preventiva da Programação andam juntas");
{
  await entrarComo("Mateus");
  const vinc = await import("../js/vinculo.js");
  const nova = async (frota, extra = {}) => {
    const [c] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota, mes: "Out-26",
      plano: "15 mil km", vence: "2026-10-28", hh: 5, os: "", ...extra }), { silencioso: true });
    return () => ev.porId(c.alvo, "preventiva");
  };
  const osDe = p => ev.atividadeDaPreventiva(p());
  // 1. marcar a parada põe a OS preventiva no dia
  const p1 = await nova("F-VINC1", { os: "022900", onde_fazer: "Terceiro" });
  await ev.aplicar(ev.informarDisponibilidade(p1(), "agora"), { silencioso: true });
  const lote = await ev.aplicar(ev.marcarParada(p1(), "2026-10-15", "Terceiro"), { silencioso: true });
  const a1 = osDe(p1);
  igual("marcar a parada cria a OS preventiva no dia da parada, com a OS e o HH do plano",
    a1 && [a1.tipo, a1.atividade, a1.os, a1.semana, a1.dia, a1.hh, a1.oficina, a1.origem],
    ["Preventiva", "Preventiva 15 mil km", "022900", 42, "Qui", 5, "Terceirizada", "Programada"]);
  ok("os lançamentos derivados vão marcados como da ligação", lote.slice(1).every(e => e.origem === "vinculo") && lote.length === 3,
    JSON.stringify(lote.map(e => [e.tipo, e.origem])));
  // 2. reprogramar a parada move a OS, com o mesmo motivo
  await ev.aplicar(ev.marcarParada(p1(), "2026-10-19", "Terceiro", "Peça não chegou"), { silencioso: true });
  igual("reprogramar a parada move a OS para o dia novo, com o mesmo motivo",
    [osDe(p1).semana, osDe(p1).dia, osDe(p1).reprogramacoes, osDe(p1).motivo], [43, "Seg", 1, "Peça não chegou"]);
  // 3. baixa na OS = preventiva realizada; reabrir a OS reabre a preventiva
  await ev.aplicar(ev.concluir(osDe(p1), "2026-10-19"), { silencioso: true });
  igual("dar baixa na OS registra a preventiva como realizada, na mesma data e com a OS",
    [p1().realizada_em, p1().os], ["2026-10-19", "022900"]);
  await ev.aplicar(ev.reabrir(osDe(p1), "baixa errada"), { silencioso: true });
  ok("reabrir a OS reabre a preventiva", !modelo.preventivaFeita(p1()) && modelo.aberta(osDe(p1)));
  // 4. o caminho inverso: realizada na aba Preventivas dá a baixa na OS
  await ev.aplicar(ev.preventivaFeita(p1(), "2026-10-20", "022900"), { silencioso: true });
  igual("registrar a realização na aba Preventivas dá a baixa na OS", osDe(p1).concluida_em, "2026-10-20");
  // 5. a OS que já estava na carteira (mesma frota e OS) é a que vai, sem duplicar
  const [velha] = await ev.aplicar(ev.criar({ frota: "F-VINC2", atividade: "Preventiva de 15 mil km no Gilson",
    tipo: "Preventiva", os: "022446", origem: "Programada", oficina: "Interna" }), { silencioso: true });
  const p2 = await nova("F-VINC2", { os: "022446" });
  await ev.aplicar(ev.informarDisponibilidade(p2(), "agora"), { silencioso: true });
  await ev.aplicar(ev.marcarParada(p2(), "2026-10-16"), { silencioso: true });
  ok("a OS que já estava anotada é ligada e programada — nenhuma OS nova",
    osDe(p2) && osDe(p2).id === velha.alvo && osDe(p2).semana === 42 && osDe(p2).dia === "Sex" &&
    ev.lista().filter(a => a.frota === "F-VINC2").length === 1);
  // 6. adiar devolve a OS para a carteira; cancelar cancela
  await ev.aplicar(ev.adiarPreventiva(p2(), "Frota em viagem longa"), { silencioso: true });
  ok("adiar a preventiva devolve a OS para a carteira, com o motivo", osDe(p2).semana == null && /adiada/.test(osDe(p2).motivo), osDe(p2).motivo);
  const p3 = await nova("F-VINC3");
  await ev.aplicar(ev.informarDisponibilidade(p3(), "agora"), { silencioso: true });
  await ev.aplicar(ev.marcarParada(p3(), "2026-10-21"), { silencioso: true });
  await ev.aplicar(ev.cancelarPreventiva(p3(), "Frota vendida"), { silencioso: true });
  ok("cancelar a preventiva cancela a OS", osDe(p3).cancelada);
  ok("a fita continua fechando", ev.conferir().ok);

  // 7. o que já existia: conciliação
  const [jaFeita] = await ev.aplicar(ev.criar({ frota: "F-VINC4", atividade: "Preventiva de 10, 20 e 30 mil km",
    tipo: "Preventiva", os: "022447", origem: "Programada", oficina: "Interna", ano: 2026, semana: 41, dia: "Seg", dias: 1 }), { silencioso: true });
  await ev.aplicar(ev.concluir(ev.porId(jaFeita.alvo), "2026-10-06"), { silencioso: true });
  const p4 = await nova("F-VINC4", { os: "022447" });
  const p5 = await nova("F-VINC5");
  // (parada marcada antes da ligação existir: o evento sem o derivado)
  await ev.aplicar({ ...ev.marcarParada(p5(), "2026-10-22"), origem: "vinculo" }, { silencioso: true });
  const c = vinc.conciliacao([p4(), p5()], undefined, "2026-10-14");
  igual("a conciliação liga a OS já baixada e realiza a preventiva; a parada sem OS ganha a OS",
    c.map(it => it.passos.map(s => s.tipo)), [["ligar", "realizar_prev"], ["criar_os"]]);
  ok("e descreve em palavras", /realizada em 06\/10/.test(vinc.descrever(c[0])) && /cria a OS preventiva/.test(vinc.descrever(c[1])),
    vinc.descrever(c[0]) + " | " + vinc.descrever(c[1]));
  await ev.aplicar(vinc.eventosDaConciliacao(c), { silencioso: true });
  ok("aplicada: a F-VINC4 realizada em 06/10 e ligada; a F-VINC5 com a OS no dia 22/10",
    p4().realizada_em === "2026-10-06" && osDe(p4).id === jaFeita.alvo && osDe(p5) && osDe(p5).semana === 43 && osDe(p5).dia === "Qui");
  igual("e, conciliado, nada mais a fazer", vinc.conciliacao([p4(), p5()], undefined, "2026-10-14").length, 0);
}

titulo("as inspeções do mês: no mesmo plano, à parte das preventivas (07/12/2026)");
{
  await entrarComo("Mateus");
  const dec = await import("../js/decisoes.js");
  const xl = await import("../js/tela/prevexcel.js");
  const mes = "Mar-27";   // um mês só deste teste
  const doMes = t => ev.lista(t).filter(p => p.mes === mes);
  const contaAntes = modelo.resumoPreventivas(doMes("preventiva"), "2027-03-10");
  const [cp] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-INSP1", mes, plano: "15 mil km" }), { silencioso: true });
  const [ci] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-INSP1", mes, plano: "semestral", inspecao: true, os: "000777" }), { silencioso: true });
  await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-INSP2", mes, inspecao: true }), { silencioso: true });
  igual("a lista das preventivas não traz a inspeção; a das inspeções traz só elas",
    [doMes("preventiva").map(p => p.frota), doMes("inspecao").map(p => p.frota).sort()], [["F-INSP1"], ["F-INSP1", "F-INSP2"]]);
  ok("a ficha e os lançamentos acham a inspeção pelo id, como a preventiva",
    modelo.ehInspecao(ev.porId(ci.alvo, "preventiva")) && !modelo.ehInspecao(ev.porId(cp.alvo, "preventiva")));
  igual("a conta das preventivas do mês é a mesma com as inspeções lançadas",
    modelo.resumoPreventivas(doMes("preventiva"), "2027-03-10").preventivas, contaAntes.preventivas + 1);
  igual("e as inspeções têm a conta delas", modelo.resumoPreventivas(doMes("inspecao"), "2027-03-10").preventivas, 2);
  igual("o nome nas frases", [modelo.nomeDoPlano(ev.porId(ci.alvo, "preventiva")), modelo.nomeDoPlano(ev.porId(cp.alvo, "preventiva"))],
    ["inspeção", "preventiva"]);

  // a parada da inspeção vira OS de inspeção na oficina, não de preventiva
  const pi = () => ev.porId(ci.alvo, "preventiva");
  await ev.aplicar(ev.informarDisponibilidade(pi(), "agora"), { silencioso: true });
  await ev.aplicar(ev.marcarParada(pi(), "2027-03-15", "Interna"), { silencioso: true });
  const a = ev.atividadeDaPreventiva(pi());
  igual("marcar a parada da inspeção cria a OS de inspeção no dia",
    a && [a.tipo, a.atividade, a.os, a.obs], ["Inspeção", "Inspeção semestral", "000777", `Plano de inspeções ${mes}`]);
  await ev.aplicar(ev.preventivaFeita(pi(), modelo.hoje()), { silencioso: true });
  ok("a baixa da inspeção vale igual (e baixa a OS da oficina)", modelo.preventivaFeita(pi()) && modelo.feita(ev.atividadeDaPreventiva(pi())));

  // a planilha de preventivas não mexe na inspeção da mesma frota
  const r = imp.lerPreventivas([{ nome: `Preventivas ${mes}`, linhas: [["Frota", "Preventivas"], ["F-INSP1", "15 mil km"]] }],
    [...ev.estado.preventiva.values()]);
  ok("reimportar a aba Preventivas casa a linha com a preventiva, não com a inspeção da frota",
    r.preventivas.length === 1 && r.preventivas[0].id === cp.alvo, JSON.stringify(r.preventivas.map(x => x.id)));
  ok("e não tira a inspeção do mês", !r.sairam.some(x => modelo.ehInspecao(x)));

  // a cobrança, o Excel e as decisões falam de inspeção
  const so = doMes("inspecao").filter(p => !modelo.preventivaFeita(p));
  ok("a cobrança das inspeções diz inspeções", /^Inspeções aguardando a liberação/.test(dec.textoCobranca(so, "2027-03-10")));
  ok("a das preventivas continua igual", /^Preventivas aguardando a liberação/.test(dec.textoCobranca(doMes("preventiva"), "2027-03-10")));
  igual("o Excel das inspeções põe Inspeção no título da coluna", xl.linhasDaPlanilha(doMes("inspecao"), "2027-03-10", { inspecao: true }).cab1[3], "Inspeção");
  igual("e o das preventivas continua Preventivas", xl.linhasDaPlanilha(doMes("preventiva"), "2027-03-10").cab1[3], "Preventivas");
  const ds = dec.decisoesPreventivas(doMes("inspecao"), [], "2027-03-10");
  ok("o Ver da cobrança das inspeções abre a troca nas inspeções",
    ds.some(d => d.acoes && d.acoes.some(x => x.ir)) &&
    ds.filter(d => d.acoes && d.acoes.some(x => x.ir)).every(d => d.acoes.find(x => x.ir).ir[1] === "tipo=inspecoes"),
    JSON.stringify(ds.map(d => d.acoes)));
  ok("a fita fecha com as inspeções", ev.conferir().ok);
}

titulo("modelo.js — a carteira por idade e prioridade");
{
  const ref = "2026-10-14";
  const at = extra => ({ ...modelo.molde(), id: "C-" + Math.random(), frota: "F-1", ...extra });
  igual("a abertura no Protheus vale primeiro",
    modelo.desdeQuando(at({ obs: "[06/10] TOP · Aberta no Protheus em 12/09/2026", criada_em: "2026-10-09T10:00:00Z" }), ref),
    { data: "2026-09-12", fonte: "abertura no Protheus" });
  igual("depois o dia do TOP", modelo.desdeQuando(at({ obs: "[06/10] TOP: folga na porca", criada_em: "2026-10-09T10:00:00Z" }), ref),
    { data: "2026-10-06", fonte: "dia do TOP" });
  igual("TOP de dezembro lido em janeiro é do ano anterior",
    modelo.desdeQuando(at({ obs: "[20/12] TOP" }), "2027-01-05").data, "2026-12-20");
  igual("sem nenhuma das duas, o primeiro registro no site",
    modelo.desdeQuando(at({ criada_em: "2026-10-09T10:00:00Z" }), ref), { data: "2026-10-09", fonte: "primeiro registro no site" });
  igual("sem data nenhuma, sem idade — não inventa", modelo.idadeDias(at({}), ref), null);
  igual("idade em dias", modelo.idadeDias(at({ obs: "[06/10] TOP" }), ref), 8);
  const l = [
    at({ id: "velha-sem", obs: "[01/09] TOP" }),
    at({ id: "p2-nova", prioridade: "P2", obs: "[10/10] TOP" }),
    at({ id: "p1-nova", prioridade: "P1", obs: "[12/10] TOP" }),
    at({ id: "p1-velha", prioridade: "P1", obs: "[02/10] TOP" }),
    at({ id: "prev", tipo: "Preventiva", criada_em: "2026-10-13T10:00:00Z" }),
  ];
  igual("preventiva primeiro, depois P1, P2, sem prioridade — a mais velha primeiro em cada uma",
    l.sort(modelo.ordemCarteira(ref)).map(a => a.id), ["prev", "p1-velha", "p1-nova", "p2-nova", "velha-sem"]);
}

titulo("pendencias.js — a mensagem da inspeção ou do TOP vira pendências");
{
  const P = await import("../js/pendencias.js");
  const frotas = ["F-342", "F-503", "F-255", "F-742", "F-742 G", "F-738", "F-661"];
  // a mensagem da 342, como chegou no WhatsApp (com os caracteres da menção)
  const m342 = ["342", "*TEMOS PREVENTIVA PARA ESSE MES* ", "", "*PENDENCIAS IDENTIFICADAS NA INSPEÇÃO*",
    "- Soldar trincas no lastro dianteiro LD, junção com o pescoço;",
    "- Substituir lonas de freio do primeiro eixo LE e LD;",
    "- Substituir lonas de freio do segundo eixo LE;",
    "- Substituir lonas do quarto eixo LD gastas;",
    "@\u2068lukkas souza CHEFE\u2069  enviar para o fornecedor( resolvemos duas coisas) ", "", "",
    "@\u2068Dias\u2069 ", "psc", "alinhar fornecedor, já adianto que provavelmente vai ser reprovado no TOP"].join("\n");
  const [b342, ...resto342] = P.lerPendencias(m342, { frotas });
  igual("342 vira a F-342, de inspeção, com as quatro pendências", [b342.frota, b342.fonte, b342.itens.length, resto342.length],
    ["F-342", "Inspeção", 4, 0]);
  igual("sem o ';' do fim e sem o traço", b342.itens[0].texto, "Soldar trincas no lastro dianteiro LD, junção com o pescoço");
  ok("a conversa fica de fora, à vista (menções, psc, o recado do TOP)", b342.ignoradas.length === 6 &&
    b342.ignoradas.some(l => l.startsWith("@lukkas")) && b342.ignoradas.includes("psc"), JSON.stringify(b342.ignoradas));
  ok("e o aviso de que a mensagem fala em preventiva", b342.temPreventiva);

  const m503 = "Inspeção prioridades 503:\n- Realizar limpeza dos bornes das baterias;\n- Veículo está esquentando, conforme relato do motorista; ⚠️⚠️\nAinda tem essas pendências aqui do 616 adicine em carteira";
  const [b503] = P.lerPendencias(m503, { frotas });
  igual("'Inspeção prioridades 503:' é a frota; o ⚠️ marca urgente e sai do texto",
    [b503.frota, b503.itens.map(i => [i.texto, i.alerta])],
    ["F-503", [["Realizar limpeza dos bornes das baterias", false], ["Veículo está esquentando, conforme relato do motorista", true]]]);

  // o texto do PDF da folha: OS na frente, linha quebrada, TOP no fim, rodapé com a frota de novo
  const folha = ["F-255 · CAVALO TRATOR", "Pendências em aberto · 29 atividades · chegou em 06/10 · TOP: não liberado",
    "OS ATIVIDADE QUEM FEZ", "021333 Repor cortinas da cabine", "021336",
    "Substituir tomada da bomba do ARLA sem proteção (item em", "estoque)", "— Corrigir banco do passageiro solto", "—",
    "Verificar vazamento de água debaixo da cabine e completar o", "nível do radiador TOP", "F-255  ·  página 1 de 1"].join("\n");
  const bf = P.lerPendencias(folha, { frotas });
  igual("PDF da folha: uma frota só, com OS, a linha quebrada emendada e o TOP marcado",
    [bf.length, bf[0].itens.map(i => [i.os, i.texto, i.top])],
    [1, [["021333", "Repor cortinas da cabine", false],
      ["021336", "Substituir tomada da bomba do ARLA sem proteção (item em estoque)", false],
      ["", "Corrigir banco do passageiro solto", false],
      ["", "Verificar vazamento de água debaixo da cabine e completar o nível do radiador", true]]]);

  const varias = P.lerPendencias("738\n1. Trocar lâmpada do farol LD\n2. Fixar para-choque\n661:\n• Corrigir vazamento de ar\n742 G\n- Soldar suporte", { frotas });
  igual("várias frotas na mesma mensagem, com numeração e bolinha; '742 G' é a F-742 G",
    varias.map(b => [b.frota, b.itens.length]), [["F-738", 2], ["F-661", 1], ["F-742 G", 1]]);
  igual("frota que o site não conhece entra como nova", P.resolverFrota("1234", frotas), { frota: "F-1234", nova: true });
  igual("sem número de frota no texto, vale a da tela; sem marcador, cada linha é uma pendência",
    P.lerPendencias("Trocar lona de freio\nFixar para-lama LE", { frotas, frotaPadrao: "F-738" }).map(b => [b.frota, b.itens.map(i => i.texto)]),
    [["F-738", ["Trocar lona de freio", "Fixar para-lama LE"]]]);

  const abertas = [{ ...modelo.molde(), id: "X", frota: "F-342", atividade: "Substituir lona de freio do segundo eixo LE", semana: 42, dia: "Qua" }];
  const d = P.marcarDuplicadas("F-342", b342.itens, abertas);
  igual("a que a frota já tem em aberto é marcada (o mesmo serviço, no mesmo lugar); a do outro eixo não",
    d.map(i => !!i.duplicada), [false, false, true, false]);
  igual("e a repetida dentro da própria mensagem também",
    P.marcarDuplicadas("F-1", [{ texto: "Fixar descarga" }, { texto: "fixar descarga;" }], []).map(i => i.repetida), [false, true]);
  // o formato do TOP, como chegou em 14/10: frota sem traço, uma pendência por
  // linha, duas grudadas por "-", o porquê da reprovação, a situação na linha da frota
  const top = ["TOP REPROVADOS 14/10- PENDENCIAS  DO TOP ", "", "F503", "",
    "realizar limpeza dos bornes das baterias",
    "fixar base do cinto de segurança do motorista desobstruir esguicho do limpador ",
    "fixar saia lateral da cabine ( LE )-veículo esquentando ", "", "",
    "F572", "PREVENTENTIVA ", "luz de ré revisar-", "luz da placa revisar regular freios ( lona LD 1º eixo )", "", "",
    "F541", "", "revisar banco do passageiro ", "revisar banco do passageiro",
    "fixar corote-lubrificar tirantes da porta-corrigir falha no motor ( sistema NOX )-corrigir iluminação traseira LE", "",
    "Veículo nao liberado devido as seguintes observações:", "Terminal da bateria ", "Falha no sistema NOX", "", "",
    "F343 LIBERADO COM RESTRIÇÃO ", "", "vazamento na válvula distribuidora ", "sirene de ré", "", "",
    "661", "", "Verificar ar-condicionado (fraco).", "Providenciar estepe.", "",
    "Observação: Veículo em manutenção para verificar possível rompimento do trocador de calor."].join("\n");
  const bt = P.lerPendencias(top, { frotas: ["F-503", "F-572", "F-541", "F-343", "F-661"], ref: "2026-10-14" });
  igual("TOP: as cinco frotas, de TOP, do dia 14/10", bt.map(b => [b.frota, b.fonte, b.dia]),
    [["F-503", "TOP", "2026-10-14"], ["F-572", "TOP", "2026-10-14"], ["F-541", "TOP", "2026-10-14"],
      ["F-343", "TOP", "2026-10-14"], ["F-661", "TOP", "2026-10-14"]]);
  igual("as grudadas se separam: pelo '-' antes de verbo ou depois de ')', e pelo verbo que começa outra",
    bt[0].itens.map(i => i.texto), ["Realizar limpeza dos bornes das baterias", "Fixar base do cinto de segurança do motorista",
      "Desobstruir esguicho do limpador", "Fixar saia lateral da cabine (LE)", "Veículo esquentando"]);
  igual("'luz da placa revisar regular freios' são duas; o '-' do fim some; PREVENTIVA não é pendência",
    [bt[1].itens.map(i => i.texto), bt[1].temPreventiva],
    [["Luz de ré revisar", "Luz da placa revisar", "Regular freios (lona LD 1º eixo)"], true]);
  igual("quatro numa linha só; o porquê da reprovação fica à parte",
    [bt[2].itens.length, bt[2].itens.slice(2).map(i => i.texto), bt[2].motivos],
    [6, ["Fixar corote", "Lubrificar tirantes da porta", "Corrigir falha no motor (sistema NOX)", "Corrigir iluminação traseira LE"],
      ["Terminal da bateria", "Falha no sistema NOX"]]);
  igual("a situação na linha da frota; a observação não vira pendência; palavra com hífen fica inteira",
    [bt[3].situacao, bt[4].itens.map(i => i.texto), bt[4].notas.length],
    ["LIBERADO COM RESTRIÇÃO", ["Verificar ar-condicionado (fraco)", "Providenciar estepe"], 1]);
  const ja = [
    { ...modelo.molde(), id: "J1", frota: "F-503", atividade: "Veículo está esquentando, conforme relato do motorista" },
    { ...modelo.molde(), id: "J2", frota: "F-661", atividade: "Sem estepe" },
    { ...modelo.molde(), id: "J3", frota: "F-661", atividade: "Motor falhando" },
    { ...modelo.molde(), id: "J4", frota: "F-661", atividade: "Diagnosticar e sanar falha no módulo FR, acionamento do freio motor" },
    { ...modelo.molde(), id: "J5", frota: "F-661", atividade: "Revisar esguicho do limpador de parabrisa" },
    { ...modelo.molde(), id: "J6", frota: "F-661", atividade: "Revisar luz de freio (LD)" }];
  const par = (f, t) => { const [r] = P.marcarDuplicadas(f, [{ texto: t }], ja); return (r.duplicada || r.parecida || {}).id || null; };
  igual("parecidas: escrita de outro jeito é a mesma; o outro lado (LE × LD) não é",
    [par("F-503", "Veículo esquentando"), par("F-661", "Providenciar estepe"), par("F-661", "Diagnosticar falhas no motor"),
      par("F-661", "Revisar esguicho do limpador de para-brisa"), par("F-661", "Revisar luz de freio LE"), par("F-661", "Providenciar cortina")],
    ["J1", "J2", "J3", "J5", null, null]);
  igual("a observação leva o dia e a origem", P.obsDaOrigem("Inspeção", "2026-10-14"), "[14/10] Inspeção");
  igual("e a carteira conta a idade a partir do dia da inspeção",
    modelo.desdeQuando({ obs: "[14/10] Inspeção" }, "2026-10-20"), { data: "2026-10-14", fonte: "dia da inspeção" });
}

titulo("modelo.js — as categorias da movimentação");
{
  const cat = (destino, acao = "", extra = {}) => modelo.categoriaMov({ ...modelo.moldeMovimentacao(), destino, acao, ...extra });
  igual("os textos que a planilha já tinha caem na categoria certa",
    ["REALIZAR TOP", "Cardan Service — coletar", "Cardan Service", "Box de lavagem", "Operação — disponibilizar para a preventiva",
      "Operação — liberar os box", "REALIZAR TESTE DE CARGA", "Box de soldagem", "Deassis - Trazer para a matriz", "Zé da Esquina"].map(d => cat(d)),
    ["top", "buscar", "fornecedor", "lavagem", "liberar", "desocupar", "teste", "box", "buscar", "outro"]);
  igual("o 'O que fazer' conta junto com o onde", [cat("Matriz", "REALIZAR TOP"), cat("Aferir tacografo", "Levar"), cat("Dunas Diesel", "Enviar Frota")],
    ["top", "teste", "fornecedor"]);
  igual("os detalhes só contam quando o que fazer e o onde não dizem nada",
    [cat("Cardan Service — buscar", "", { para_que: "Buscar na Cardan e depois fazer o TOP" }), cat("Zé", "", { para_que: "fazer o TOP" })],
    ["buscar", "top"]);
  igual("a categoria escolhida vale mais que o texto", cat("Cardan Service", "", { categoria: "buscar" }), "buscar");
  igual("categoria desconhecida volta para o texto", cat("REALIZAR TOP", "", { categoria: "xyz" }), "top");
  ok("toda categoria tem nome e a de TOP preenche o 'O que fazer'", modelo.CATEGORIAS_MOV.every(c => c.nome) &&
    modelo.categoriaMovPorId("top").acao === "Realizar TOP");
}

titulo("calendario.js — os dias que a grade do mês mostra (30/12/2026)");
{
  // A agenda das Movimentações põe nos dias do mês vizinho (a primeira e a última linha) o que vence neles.
  const { gradeDoMes } = await import("../js/tela/calendario.js");
  igual("dezembro de 2026: de segunda 30/11 ao domingo 03/01, cinco linhas", gradeDoMes("2026-12"),
    { de: "2026-11-30", ate: "2027-01-03", semanas: 5 });
  igual("novembro de 2026 começa no domingo: seis linhas, até 06/12", gradeDoMes("2026-11"),
    { de: "2026-10-26", ate: "2026-12-06", semanas: 6 });
  igual("maio de 2026 acaba no domingo: a última linha é só do mês", gradeDoMes("2026-05").ate, "2026-05-31");
  igual("fevereiro de 2027, de segunda a domingo: quatro linhas, nenhum dia de fora", gradeDoMes("2027-02"),
    { de: "2027-02-01", ate: "2027-02-28", semanas: 4 });
  igual("janeiro de 2027 começa na linha de 28/12/2026", gradeDoMes("2027-01").de, "2026-12-28");
}

titulo("registro.js — o Registro por dia, por pessoa e pelo Painel");
{
  const reg = await import("../js/registro.js");
  const [cr] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-REG1", mes: "Out-26",
    plano: "10 mil km", vence: "2026-10-30" }), { silencioso: true });
  const pr = () => ev.porId(cr.alvo, "preventiva");
  await ev.aplicar(ev.informarDisponibilidade(pr(), "agora"), { silencioso: true });

  ev.porDecisao({ titulo: "Programar a parada da F-REG1", area: "Preventivas" });
  const lote = await ev.aplicar(ev.marcarParada(pr(), "2026-10-23", "Interna"), { silencioso: true });
  ev.porDecisao(null);
  const [parada] = lote;
  igual("o lançamento feito pela decisão do Painel leva o título dela",
    parada.dados.via, { decisao: "Programar a parada da F-REG1", area: "Preventivas" });
  ok("o derivado (a OS no dia) não leva: foi o site, não a decisão",
    lote.length > 1 && lote.slice(1).every(e => e.origem === "vinculo" && !(e.dados && e.dados.via)), JSON.stringify(lote.map(e => [e.tipo, e.origem])));
  ok("a marca não entra no estado da preventiva", !("via" in pr()) && pr().dia_parada === "2026-10-23");
  const [depois] = await ev.aplicar(ev.informarDisponibilidade(pr(), "agora", "voltou"), { silencioso: true });
  ok("encerrada a decisão, o próximo lançamento sai sem marca", !depois.dados.via);

  ev.porDecisao({ titulo: "Ver as vencidas", area: "Programação" }, "programacao");
  ok("a decisão que abriu a Programação continua valendo nela", !!ev.decisaoEmCurso("programacao"));
  const [criada] = await ev.aplicar(ev.criar({ frota: "F-REG1", atividade: "trocar lâmpada" }), { silencioso: true });
  ok("criar não leva a marca (os dados da criação viram o item)", !criada.dados.via && !("via" in ev.porId(criada.alvo)));
  ok("e sair para outra tela encerra", !ev.decisaoEmCurso("hoje") && !ev.decisaoEmCurso("programacao"));

  const achar = id => ev.achar(id);
  igual("filtro 'decisão do Painel' acha só o que saiu dela",
    reg.filtrarRegistro(ev.log, { origem: "painel" }, achar).map(e => e.id), [parada.id]);
  ok("filtro de baixas junta as três", reg.filtrarRegistro(ev.log, { tipo: "_baixas" }, achar)
    .every(e => reg.BAIXAS.has(e.tipo)));
  ok("busca acha pelo título da decisão", reg.filtrarRegistro(ev.log, { busca: "parada da f-reg1" }, achar)
    .some(e => e.id === parada.id));
  ok("filtro de pessoa e de frota", reg.filtrarRegistro(ev.log, { autor: parada.autor, frota: "F-REG1" }, achar)
    .every(e => e.autor === parada.autor && ev.achar(e.alvo).item.frota === "F-REG1"));
  ok("a frota do Registro se digita do jeito que vier", reg.filtrarRegistro(ev.log, { frota: "f reg1", frotas: ["F-REG1"] }, achar)
    .some(e => e.alvo === criada.alvo));
  igual("e a frota que ninguém lançou não acha nada", reg.filtrarRegistro(ev.log, { frota: "F-99999", frotas: ["F-REG1"] }, achar).length, 0);
  const r = reg.resumoDoDia(ev.log, reg.diaDe(parada.ts));
  ok("o resumo do dia conta o que saiu do Painel e quem lançou",
    r.painel === 1 && r.porPessoa.some(([q]) => q === parada.autor) && r.porTipo.some(([t]) => t === "prev_parada"), JSON.stringify(r));

  // o tamanho da fita: 1.285 lançamentos em 5 dias, como no banco em 14/10
  const t0 = Date.parse("2026-10-09T14:00:00Z");
  const fita = Array.from({ length: 1285 }, (_, i) => ({ ts: new Date(t0 + i * (5 * 864e5 / 1285)).toISOString() }));
  const tam = reg.tamanhoDaFita(fita, new Date("2026-10-14T14:00:00Z"));
  ok("o tamanho da fita: ~1,1 MB, 0,2% dos 500 MB, e com cinco dias de uso ainda é cedo para projetar",
    Math.abs(tam.bytes / 1048576 - 1.1) < 0.05 && tam.pct < 0.003 && Math.round(tam.porDia) === 257 && tam.dias === 5 && tam.cedo,
    JSON.stringify(tam));
  // 850 da planilha num dia e 100 por dia depois, por 20 dias: o ritmo é 100, não o da importação
  const fita2 = [...Array.from({ length: 850 }, () => ({ ts: "2026-10-01T12:00:00Z", origem: "planilha" })),
    ...Array.from({ length: 2000 }, (_, i) => ({ ts: new Date(Date.parse("2026-10-01T12:00:00Z") + i * 864e5 / 100).toISOString(), origem: "manual" }))];
  const tam2 = reg.tamanhoDaFita(fita2, new Date("2026-10-21T12:00:00Z"));
  ok("a importação da planilha não entra no ritmo: 100 por dia dá uns 15 anos até os 500 MB",
    Math.round(tam2.porDia) === 100 && !tam2.cedo && Math.floor(tam2.anos) === 15, JSON.stringify(tam2));

  // O dia é o do relógio de quem olha: 22h30 em Mossoró já é amanhã em UTC.
  const tz = process.env.TZ;
  process.env.TZ = "America/Fortaleza";
  igual("lançamento das 22h30 fica no dia em que foi feito", reg.diaDe("2026-10-15T01:30:00.000Z"), "2026-10-14");
  if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
}

titulo("decisoes.js — o que decidir agora");
{
  const dec = await import("../js/decisoes.js");
  const ref = "2026-10-13";                               // terça
  const prev = (frota, extra) => ({ ...modelo.moldePreventiva(), id: "D-" + frota, frota, mes: "Out-26", ...extra });
  const prevs = [
    prev("F-A", { disponivel_agora: true, vence: "2026-10-16" }),                       // liberada, vence em 3 dias
    prev("F-B", { dia_parada: "2026-10-09", disponivel_agora: true, vence: "2026-10-20" }), // parada passou
    prev("F-C", { vence: "2026-10-15" }),                                              // sem liberação, vence logo
    prev("F-D", { vence: "2026-10-30" }),                                              // sem liberação
    prev("F-E", { dia_parada: "2026-10-16", disponivel_agora: true, vence: "2026-10-30" }),
    prev("F-F", { dia_parada: "2026-10-16", disponivel_agora: true, vence: "2026-10-30" }),
    prev("F-G", { dia_parada: "2026-10-16", disponivel_agora: true, vence: "2026-10-30" }),
    prev("F-H", { disponivel_em: "2026-10-25", prazo_service: "2026-10-20" }),          // conflito
  ];
  const ats = [{ ...modelo.molde(), id: "X1", frota: "F-E", atividade: "trocar lâmpada" }];
  const ds = dec.decisoesPreventivas(prevs, ats, ref);
  const de = f => ds.filter(d => d.frota === f);
  igual("liberada e vencendo em 3 dias: urgente, programar a parada", [de("F-A")[0].nivel, de("F-A")[0].titulo],
    [1, "Programar a parada da F-A"]);
  ok("com a sugestão de data no botão", /\d{2}\/\d{2}/.test(de("F-A")[0].acoes[0].rotulo) && de("F-A")[0].acoes[0].prev === "parada",
    JSON.stringify(de("F-A")[0].acoes));
  igual("parada que passou sem baixa: urgente, e a primeira pergunta é se a frota chegou",
    [de("F-B")[0].nivel, de("F-B")[0].acoes.map(a => a.prev)], [1, ["entrega", "realizada", "parada"]]);
  const cobra = ds.find(d => d.titulo.startsWith("Cobrar a operação"));
  ok("as sem liberação viram uma cobrança só, urgente porque a F-C vence em 2 dias, com o texto para copiar",
    cobra && cobra.nivel === 1 && /F-C/.test(cobra.acoes[0].copiar) && /F-D/.test(cobra.acoes[0].copiar), JSON.stringify(cobra));
  ok("conflito de data aparece com a saída: negociar ou adiar", de("F-H")[0] && de("F-H")[0].nivel === 1 &&
    de("F-H")[0].acoes.some(a => a.prev === "adiar"));
  ok("três paradas no mesmo dia pedem conferir a oficina", ds.some(d => d.titulo === "16/10 tem 3 paradas programadas"));
  ok("e a parada da F-E é a hora de limpar a carteira dela", de("F-E").some(d => d.nivel === 3 && /pendência/.test(d.detalhe)));
  igual("a sugestão pula o dia cheio e o fim de semana", dec.sugerirParada(prev("F-Z", { disponivel_agora: true }),
    [...prevs, prev("F-Y", { dia_parada: "2026-10-13", disponivel_agora: true }),
      prev("F-W", { dia_parada: "2026-10-13", disponivel_agora: true })], ref), "2026-10-14");
  igual("liberada num sábado: sugere a segunda", dec.sugerirParada(prev("F-Z", { disponivel_em: "2026-10-17" }), [], ref), "2026-10-19");
  igual("o nome do mês do plano", [dec.mesDoPlano("Out-26"), dec.mesDaData("2026-10-13")], ["2026-10", "Out-26"]);
  const todas = dec.todas({ ats, movs: [], prevs, ref });
  ok("tudo junto, do urgente para a oportunidade", todas.every((d, i) => !i || todas[i - 1].nivel <= d.nivel));
  ok("dentro do mesmo nível, o prazo mais curto primeiro", ds.filter(d => d.nivel === 1 && d.vence)
    .every((d, i, l) => !i || l[i - 1].vence <= d.vence), JSON.stringify(ds.map(d => [d.nivel, d.vence])));
  const sugestoes = dec.decisoesPreventivas(["F-1", "F-2", "F-3", "F-4", "F-5"].map(f =>
    prev(f, { disponivel_agora: true, vence: "2026-10-20" })), [], ref).filter(d => d.grupo === "programar").map(d => d.acoes[0].sugestao);
  igual("cinco liberadas no mesmo dia: as sugestões se espalham, duas por dia",
    sugestoes, ["2026-10-13", "2026-10-13", "2026-10-14", "2026-10-14", "2026-10-15"]);

  // O Painel geral junta as do mesmo tipo
  const muitas = dec.decisoesPreventivas(["F-1", "F-2", "F-3", "F-4"].map(f =>
    prev(f, { disponivel_agora: true, vence: "2026-10-30" })), [], ref);
  const juntas = dec.resumir([...muitas, { area: "Movimentação", nivel: 1, titulo: "1 movimentação atrasada" }]
    .sort((a, b) => a.nivel - b.nivel));
  const linha = juntas.find(d => d.grupo === "programar");
  ok("no Painel geral, quatro 'Programar a parada' viram uma linha que leva ao painel de preventivas",
    juntas.filter(d => d.area === "Preventivas" && d.titulo.startsWith("Programar")).length === 1 && linha && linha.titulo === "Programar a parada de 4 preventivas liberadas" &&
    /F-1, F-2, F-3, F-4/.test(linha.detalhe) && linha.acoes[0].ir[0] === "preventivas", JSON.stringify(juntas));
  ok("e duas do mesmo tipo continuam separadas", dec.resumir(muitas.filter(d => d.grupo).slice(0, 2)).length === 2);
  const vig = dec.planoVigente([prev("F-1", { mes: "Set-26" }), prev("F-2", { mes: "Ago-26" })], ref);
  igual("sem plano do mês corrente, vale o mais recente", [vig.mes, vig.prevs.length], ["Set-26", 1]);
  // (30/12/2026, a etapa 10) a parada da preventiva do mês de cada frota, para a Carteira por frota do painel de OS: a
  // frota do Protheus ("0972") e a da fita ("F-972") se juntam pelo número
  igual("o número da frota: sem prefixo e sem os zeros da frente, com a letra do fim",
    ["F-972", "0972", "F616", "F-616 A", " 433 ", "SEM"].map(dec.numeroDaFrota), ["972", "972", "616", "616 A", "433", "SEM"]);
  const par = dec.paradaPorFrota([
    prev("F-433", { id: "p1", dia_parada: "2026-10-20" }),
    prev("F-433", { id: "p2" }),                                                     // a mesma frota, sem dia: fica a com dia
    prev("F-500", { id: "p3", realizada_em: "2026-10-05", dia_parada: "2026-10-05" }),
    prev("F-501", { id: "p4", cancelada: true, dia_parada: "2026-10-22" }),            // cancelada: não para
    prev("F-502", { id: "p5", adiada: true }),                                         // passou para novembro
    prev("F-503", { id: "p6", mes: "Set-26", dia_parada: "2026-09-10" }),              // de outro mês
    prev("F-504", { id: "p7" }),
  ], ref);
  igual("a parada do mês por frota: a marcada, a feita e a sem dia; a cancelada, a adiada e a de outro mês ficam fora",
    [...par.entries()].map(([k, x]) => [k, x.dia, x.feita]).sort(), [["433", "2026-10-20", false], ["500", "2026-10-05", true], ["504", "", false]]);
  igual("e a frota do Protheus acha a dela pelo número", (par.get(dec.numeroDaFrota("0433")) || {}).dia, "2026-10-20");
}

titulo("legado.js — lançamentos que caíram nas cópias antigas do aparelho");
{
  await entrarComo("Mateus");
  const leg = await import("../js/legado.js");
  const at = (id, frota, atividade, extra = {}) => ({ id: "i-" + id, ts: "2026-09-16T02:00:00.000Z", tipo: "importada",
    alvo: id, alvo_tipo: "atividade", origem: "planilha", dados: { ...modelo.molde(), frota, atividade, ano: 2026, semana: 41, dia: "Ter", dias: 4, ...extra } });
  // O que o navegador guardava de antes da sincronização (ids inventados, sem `enviado`)
  const legado = [at("mu-1", "F-255", "REPOR CORTINAS DA CABINE"), at("mu-2", "F-255", "Lavar frota"),
    at("mu-3", "F-999", "Serviço que o banco não tem"), at("mu-4", "F-255", "Trocar lâmpada", { os: "021999" })];
  // O banco: a mesma planilha com o id da planilha
  const banco = [at("A-0205", "F-255", "Repor cortinas da cabine"),
    { ...at("A-0935", "F-255", "Lavar frota"), dados: { ...at("A-0935", "F-255", "Lavar frota").dados, concluida_em: "2026-10-09" } },
    at("A-0300", "F-255", "Substituir lâmpada do farol", { os: "021999" })];
  const depois = [
    { id: "c1", ts: "2026-10-13T18:38:00.000Z", tipo: "concluida", alvo: "mu-1", alvo_tipo: "atividade", dados: { em: "2026-10-09" } },
    { id: "j1", ts: "2026-10-13T18:38:01.000Z", tipo: "justificada", alvo: "mu-1", alvo_tipo: "atividade", dados: { motivo: "Peça atrasou", quem: "Fornecedor", texto: "" } },
    { id: "c2", ts: "2026-10-13T18:38:02.000Z", tipo: "concluida", alvo: "mu-2", alvo_tipo: "atividade", dados: { em: "2026-10-13" } },
    { id: "j2", ts: "2026-10-13T18:38:02.500Z", tipo: "justificada", alvo: "mu-2", alvo_tipo: "atividade", dados: { motivo: "Frota não chegou na oficina", quem: "", texto: "" } },
    { id: "x3", ts: "2026-10-13T18:38:03.000Z", tipo: "excluida", alvo: "mu-3", alvo_tipo: "atividade", motivo: "" },
    { id: "c3", ts: "2026-10-13T18:38:03.500Z", tipo: "concluida", alvo: "mu-3", alvo_tipo: "atividade", dados: { em: "2026-10-13" } },
    { id: "x2", ts: "2026-10-13T18:38:03.700Z", tipo: "excluida", alvo: "mu-2", alvo_tipo: "atividade", motivo: "" },
    { id: "c4", ts: "2026-10-13T18:38:04.000Z", tipo: "concluida", alvo: "mu-4", alvo_tipo: "atividade", dados: { em: "2026-10-12" } },
  ];
  const fita = [...banco, ...depois];
  const atual = ev.reconstruir(fita).atividade;
  ok("a fita do banco não tem as cópias: cada atividade uma vez só",
    [...atual.values()].filter(a => a.frota === "F-255").length === 3 && !atual.has("mu-1"));
  const itens = leg.lancamentosEmCopias(legado, fita, atual);
  const de = id => itens.filter(it => it.e.id === id)[0];
  igual("acha os lançamentos que foram para cópias — exclusão de cópia não entra (era tirar a duplicata)",
    itens.map(it => it.e.id), ["c1", "j1", "c2", "j2", "c3", "c4"]);
  ok("a baixa da cópia acha a certa pela atividade, mesmo com maiúsculas diferentes",
    de("c1").certa && de("c1").certa.id === "A-0205" && de("c1").por === "atividade" && !de("c1").feito, JSON.stringify(de("c1").certa));
  ok("a certa que já tem baixa não leva de novo", de("c2").certa.id === "A-0935" && de("c2").feito);
  ok("nem a justificativa que acompanhava essa baixa (não apaga o motivo da certa)", de("j2").feito);
  ok("a que o banco não tem fica sem correspondência, dizendo por quê", !de("c3").certa && /não achei/.test(de("c3").porque));
  ok("texto diferente, mesma OS na mesma frota: acha pela OS", de("c4").certa && de("c4").certa.id === "A-0300" && de("c4").por === "OS");
  const novos = leg.levarParaAsCertas(itens);
  igual("levar faz a baixa e a justificativa na certa, com a data e o motivo da cópia",
    novos.map(e => [e.tipo, e.alvo, e.dados && (e.dados.em || e.dados.motivo)]),
    [["concluida", "A-0205", "2026-10-09"], ["justificada", "A-0205", "Peça atrasou"], ["concluida", "A-0300", "2026-10-12"]]);
  const depoisDeLevar = ev.reconstruir([...fita, ...novos.map((e, i) => ({ ...e, id: "n" + i, ts: "2026-10-13T19:00:0" + i + ".000Z" }))]).atividade;
  ok("e, levado, nada mais fica pendente", leg.lancamentosEmCopias(legado, fita, depoisDeLevar).filter(it => it.certa && !it.feito).length === 0);
  const porId = id => depois.find(e => e.id === id);
  igual("em palavras", [leg.descrever(porId("c1")), leg.descrever(porId("j1")), leg.descrever(porId("x3"))],
    ["baixa em 09/10/2026", "justificativa: Peça atrasou (Fornecedor)", "exclusão"]);
}

// ── nunca ficar trancado para fora ──────────────────────────────────────────
// Um problema de nuvem chegou a trancar a porta de um site que funciona sem
// nuvem: com o endereço no código, a única entrada era a senha do Supabase, e
// projeto fora do ar ou provedor desligado significava não entrar de jeito
// nenhum. Estas verificações cobrem as duas metades do conserto.
titulo("config.js e pessoas.js — nunca ficar trancado para fora");
const cfg = await import("../js/config.js");
igual("quem digita o e-mail entra com ele",
  cfg.emailDe("fulano.de.tal@gmail.com"), "fulano.de.tal@gmail.com");
igual("e o e-mail digitado com maiúscula e espaço também",
  cfg.emailDe("  Mateus@Gmail.com "), "mateus@gmail.com");
// A primeira versão inventava pedro@makro.local para quem digitasse "Pedro".
// O Supabase recusa domínio de teste, e foi isso que barrou a equipe.
igual("nome não vira e-mail inventado", cfg.emailDe("Pedro"), "");
ok("o domínio que barrou a equipe é reconhecido como de teste",
  cfg.dominioDeTeste("pedro@makro.local") && cfg.dominioDeTeste("a@b.test") &&
  cfg.dominioDeTeste("a@example.com"));
ok("e e-mail de verdade não é", !cfg.dominioDeTeste("lucas.souza@makroengenharia.com") &&
  !cfg.dominioDeTeste("fulano.de.tal@gmail.com"));

// Pelo nome, só num aparelho que já conhece a equipe — e sem adivinhar.
await dados.gravarMeta("elenco", [...ELENCO,
  { email: "mateus@makro.local", nome: "Mateus", papel: "pcm" },     // sobra morta
  { email: "lucas@outro.com.br", nome: "Lucas", papel: "pcm" }]);   // dois e-mails
igual("pelo nome acha o e-mail, ignorando sobra com domínio de teste",
  await pessoas.emailPorNome("mateus"), "mateus@makroteste.com.br");
igual("acento não atrapalha", await pessoas.emailPorNome("joao victor"),
  "joao.victor@makroteste.com.br");
igual("nome com dois e-mails não adivinha: pede o e-mail",
  await pessoas.emailPorNome("Lucas"), "");
igual("nome que o aparelho não conhece também não", await pessoas.emailPorNome("Fulano"), "");
await dados.gravarMeta("elenco", ELENCO);

const antesDaFila = await ev.autoresNaFila();
const naFila = (lista, n) => (lista.find(a => a.autor === n) || { quantos: 0 }).quantos;
const pedroAntes = naFila(antesDaFila, "Pedro");

await nuvem.sair();                 // é este o estado de um projeto fora do ar
await pessoas.carregar();
ok("sem sessão e sem ninguém escolhido, não há quem", !pessoas.quem());

await pessoas.entrarLocal("Pedro");
ok("quem escolhe o nome entra, mesmo sem banco", pessoas.local());
igual("e o papel vem da lista de sempre", pessoas.papel(), "operacao");
ok("a operação continua não programando a oficina", !pessoas.pode("programar"));
ok("mas aponta movimentação como sempre", pessoas.pode("movimentar"));

const movLocal = await ev.aplicar(ev.pedirMovimentacao({
  frota: "F-LOCAL", motivo_mov: "teste do modo local" }));
igual("o lançamento feito sem senha é assinado por quem o fez",
  movLocal[0].autor, "Pedro");
igual("e fica na fila, esperando a senha dele",
  naFila(await ev.autoresNaFila(), "Pedro"), pedroAntes + 1);

const tentativa = await ev.sincronizar();
ok("a fila não sobe sem senha, e a resposta diz por quê e de quem é",
  tentativa.subiram === 0 && /senha/i.test(tentativa.erro) &&
  tentativa.esperando.some(a => a.autor === "Pedro"), JSON.stringify(tentativa));

await pessoas.carregar();
ok("ao reabrir o site, continua sendo a mesma pessoa",
  pessoas.local() && pessoas.nome() === "Pedro");
igual("e o nome guardado é de quem a senha será pedida",
  await pessoas.nomeLocalGuardado(), "Pedro");

let recusouLocal = "";
try { await pessoas.entrarLocal("Fulano"); } catch (e) { recusouLocal = e.message; }
ok("nome de fora da equipe não entra nem local", !!recusouLocal, recusouLocal);

await pessoas.sair();
ok("sair apaga a escolha deste aparelho",
  !pessoas.quem() && !(await pessoas.nomeLocalGuardado()));

// ── CSV ─────────────────────────────────────────────────────────────────────
titulo("planilha.js — CSV");
igual("ponto e vírgula é reconhecido",
  pl.lerCSV("a;b;c\n1;2;3"), [["a", "b", "c"], ["1", "2", "3"]]);
igual("aspas protegem o separador",
  pl.lerCSV('a,b\n"x, y",2'), [["a", "b"], ["x, y", "2"]]);
igual("data brasileira vira ISO", pl.paraISO("26/08/2026"), "2026-08-26");
igual("data ISO fica ISO", pl.paraISO("2026-08-26"), "2026-08-26");
igual("OS curta ganha os zeros", imp.normalizarOS("7157"), "007157");
igual("OS de seis dígitos não muda", imp.normalizarOS("021188"), "021188");

// ── a frota digitada ────────────────────────────────────────────────────────
titulo("texto.js — qualquer frota se digita");
{
  igual("'F-255', 'f255', 'f 255', 'F-0255' e '255' são a mesma frota",
    ["F-255", "f255", "f 255", "F-0255", "255"].map(texto.chaveFrota), ["255", "255", "255", "255", "255"]);
  ok("mas a F-2119 G não é a F-2119", texto.chaveFrota("F-2119 G") !== texto.chaveFrota("F-2119"));
  const conhecidas = ["F-255", "F-256", "F-2550", "F-770", "Sub chassi"];
  const so = (d, l = conhecidas) => { const f = texto.filtroDeFrota(d, l); return [f.exata, l.filter(f.bate)]; };
  igual("só o número escolhe a frota inteira, não a que começa igual", so("255"), ["F-255", ["F-255"]]);
  igual("as duas grafias da mesma frota vêm juntas", so("255", ["F-255", "F 255", "F-2550"]), ["F-255", ["F-255", "F 255"]]);
  igual("um pedaço do número mostra as frotas que têm ele", so("25"), ["", ["F-255", "F-256", "F-2550"]]);
  igual("frota que ninguém lançou também se digita, e não acha nada", so("F-99999"), ["", []]);
  igual("o que não é número também", so("sub"), ["", ["Sub chassi"]]);
  ok("vazio, ou só o 'F' do começo, é todas", texto.filtroDeFrota("", conhecidas).vazio &&
    texto.filtroDeFrota("F-", conhecidas).vazio && texto.filtroDeFrota(" f ", conhecidas).bate("F-770"));
}

titulo("texto.js — a célula do CSV não vira fórmula no Excel");
{
  const c = texto.celulaCSV;
  igual("texto que começa com = + - @ ganha o apóstrofo",
    ["=HIPERLINK(\"x\")", "+1", "- Soldar trinca", "@soma", "\tx"].map(c),
    ["\"'=HIPERLINK(\"\"x\"\")\"", "'+1", "'- Soldar trinca", "'@soma", "'\tx"]);
  igual("número continua número, e vazio é vazio", [c(-3), c(1.5), c(0), c(null), c(undefined), c("")], ["-3", "1.5", "0", "", "", ""]);
  igual("; aspas e quebra de linha vão entre aspas", [c("a;b"), c('diz "oi"'), c("um\ndois"), c("a\r\nb")],
    ['"a;b"', '"diz ""oi"""', '"um\ndois"', '"a\r\nb"']);
  igual("o texto comum não muda", [c("F-255"), c("Troca de óleo"), c("342")], ["F-255", "Troca de óleo", "342"]);
}

// ── a avaliação da operação ─────────────────────────────────────────────────
titulo("eventos.js — a frota chegou para a preventiva");
{
  await entrarComo("Mateus");
  const H = modelo.hoje(), dia = n => modelo.somaDias(H, n);
  const [cr] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-ENT1", mes: "Out-26", plano: "15 mil km" }));
  const p = () => ev.porId(cr.alvo, "preventiva");
  await ev.aplicar(ev.informarDisponibilidade(p(), dia(-6)));
  await ev.aplicar(ev.marcarParada(p(), dia(-5), "Interna"));
  ok("a parada passou e a frota não chegou: está atrasando", modelo.entregaAtrasando(p(), H));
  igual("e os dias contam contra hoje", modelo.atrasoEntrega(p(), H), 5);
  let futuro = "";
  try { ev.registrarEntrega(p(), dia(1)); } catch (e) { futuro = e.message; }
  ok("chegar amanhã não passa", /depois de hoje/.test(futuro), futuro);
  let semDia = "";
  try { ev.registrarEntrega(p(), ""); } catch (e) { semDia = e.message; }
  ok("sem o dia não passa", /dia/.test(semDia), semDia);

  await ev.aplicar(ev.registrarEntrega(p(), dia(-3)));
  igual("chegou dois dias depois da parada: guarda o combinado e a preventiva fica em andamento",
    [p().entregue_em, p().entrega_combinada, p().em_andamento, modelo.atrasoEntrega(p())], [dia(-3), dia(-5), true, 2]);
  ok("e não está mais atrasando", !modelo.entregaAtrasando(p(), H));
  await ev.aplicar(ev.marcarParada(p(), dia(-2), "", "box ocupado"));
  await ev.aplicar(ev.registrarEntrega(p(), dia(-4), { motivo: " pneu furado na estrada ", quem: "Operação" }));
  igual("corrigir a chegada mantém o combinado da primeira anotação e guarda o porquê",
    [p().entregue_em, p().entrega_combinada, p().motivo_entrega, p().quem_atrasou_entrega],
    [dia(-4), dia(-5), "pneu furado na estrada", "Operação"]);

  const [cr2] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-ENT2", mes: "Out-26", plano: "1 ano" }));
  const q = () => ev.porId(cr2.alvo, "preventiva");
  await entrarComo("Pedro");
  await ev.aplicar(ev.informarDisponibilidade(q(), dia(-4)));
  let semMotivo = "";
  try { ev.informarDisponibilidade(q(), dia(-2)); } catch (e) { semMotivo = e.message; }
  ok("remarcar a liberação sem o motivo não passa", /motivo/.test(semMotivo), semMotivo);
  ok("confirmar a mesma data não pede motivo", !!ev.informarDisponibilidade(q(), dia(-4)));
  await ev.aplicar(ev.informarDisponibilidade(q(), dia(-2), "frota em viagem"));
  let opEntrega = "";
  try { ev.registrarEntrega(q(), dia(-1)); } catch (e) { opEntrega = e.message; }
  ok("a operação não anota a chegada — é do PCM", /permiss/i.test(opEntrega), opEntrega);
  await entrarComo("Mateus");

  const av = await import("../js/avaliacao.js");
  const daqui = av.ocorrencias({ movs: [], prevs: ev.lista("preventiva"), log: ev.log, de: dia(-10), ate: H })
    .filter(o => o.frota === "F-ENT1" || o.frota === "F-ENT2");
  igual("na avaliação: a chegada atrasada e a liberação remarcada, com o porquê",
    daqui.map(o => [o.tipo, o.frota, o.dias, o.motivo]).sort(),
    [["entrega", "F-ENT1", 1, "pneu furado na estrada"], ["liberacao", "F-ENT2", 2, "frota em viagem"]]);
  ok("a fita fecha com as chegadas", ev.conferir().ok);
}

titulo("avaliacao.js — as contas da avaliação da operação");
{
  const av = await import("../js/avaliacao.js");
  const ref = "2026-10-13";                               // terça
  const mov = (id, frota, extra) => ({ ...modelo.moldeMovimentacao(), id, frota, acao: "Levar", destino: "Cardan Service", aprovada: true, ...extra });
  const movs = [
    mov("M1", "F-1", { prometida_para: "2026-10-05", chegou_em: "2026-10-07", motivo_atraso: "pneu", quem_atrasou: "operação" }),
    mov("M2", "F-2", { prometida_para: "2026-10-06", chegou_em: "2026-10-06" }),
    mov("M3", "F-1", { chegou_em: "2026-10-08", acao: "Lavar", destino: "" }),                          // sem prazo
    mov("M4", "F-3", { prometida_para: "2026-10-01", chegou_em: "2026-10-12" }),                       // 11 dias, sem porquê
    mov("M5", "F-4", { prometida_para: "2026-10-10" }),                                                // atrasando agora
    mov("M6", "F-9", { prometida_para: "2026-10-01", chegou_em: "2026-10-09", cancelada: true }),
    mov("M7", "F-9", { prometida_para: "2026-09-10", chegou_em: "2026-09-20" }),                       // fora do período
  ];
  const prev = (id, frota, extra) => ({ ...modelo.moldePreventiva(), id, frota, mes: "Out-26", plano: "15 mil km", ...extra });
  const prevs = [
    prev("PA", "F-1", { entregue_em: "2026-10-09", entrega_combinada: "2026-10-08" }),
    prev("PB", "F-2", { entregue_em: "2026-10-06", entrega_combinada: "2026-10-06" }),
    prev("PC", "F-5", { dia_parada: "2026-10-10", disponivel_agora: true }),                            // não chegou
    prev("PD", "F-6", { disponivel_em: "2026-10-11" }),
  ];
  const lib = (id, de, quando, ts, motivo = "") => ({ id, tipo: "prev_disponivel", alvo: "PD", alvo_tipo: "preventiva",
    ts, motivo, autor: "Pedro", dados: { de, quando } });
  const log = [
    lib("E1", "2026-10-05", "2026-10-09", "2026-10-04T10:00:00Z", "viagem"),
    lib("E2", "2026-10-09", "agora", "2026-10-08T10:00:00Z"),                                         // antecipou
    lib("E3", "agora", "2026-10-11", "2026-10-09T10:00:00Z", "quebrou na estrada"),
    lib("E4", "", "2026-10-12", "2026-10-03T10:00:00Z"),                                              // a primeira
  ];
  const ocs = av.ocorrencias({ movs, prevs, log, de: "2026-10-01", ate: ref });
  igual("só entra o feito no período: cancelada, fora do período, antecipar e a primeira liberação ficam de fora",
    ocs.map(o => (o.evento || o.id) + ":" + o.dias).sort(), ["E1:4", "E3:2", "M1:2", "M2:0", "M3:0", "M4:11", "PA:1", "PB:0"]);
  ok("sem data prometida não é atraso nem pontual", ocs.find(o => o.id === "M3").semPrazo && !ocs.find(o => o.id === "M3").atrasou);
  igual("a liberação remarcada de 'agora' conta do dia em que remarcou",
    [ocs.find(o => o.evento === "E3").combinado, ocs.find(o => o.evento === "E3").feito, ocs.find(o => o.evento === "E3").motivo],
    ["agora", "2026-10-11", "quebrou na estrada"]);
  igual("a categoria vem da movimentação", [ocs.find(o => o.id === "M1").categoria, ocs.find(o => o.id === "M3").categoria],
    ["Levar ao fornecedor", "Lavagem"]);

  const agora = av.atrasandoAgora({ movs, prevs, ref });
  igual("atrasando agora: a movimentação vencida e a frota que não chegou para a parada",
    agora.map(o => [o.tipo, o.frota, o.dias]), [["mov", "F-4", 3], ["entrega", "F-5", 3]]);
  ok("liberada sem parada marcada não é entrega atrasada: está esperando o PCM",
    !modelo.entregaAtrasando(prevs.find(p => p.id === "PD"), ref) && !modelo.combinadoEntrega(prevs.find(p => p.id === "PD")));

  const r = av.resumo(ocs, agora);
  igual("movimentações: a pontualidade conta só as que têm prazo",
    [r.mov.total, r.mov.com_prazo, r.mov.no_prazo, r.mov.atrasadas, r.mov.sem_prazo, r.mov.pct.toFixed(3), r.mov.atraso_medio, r.mov.dias],
    [4, 3, 1, 2, 1, "0.333", 6.5, 13]);
  igual("entregas para a preventiva", [r.entrega.total, r.entrega.no_prazo, r.entrega.atrasadas, r.entrega.pct], [2, 1, 1, 0.5]);
  igual("liberações remarcadas, frotas e dias", [r.liberacao.remarcadas, r.liberacao.frotas, r.liberacao.dias], [2, 1, 6]);
  igual("o que está atrasando agora", [r.agora.total, r.agora.movs, r.agora.entregas, r.agora.dias], [2, 1, 1, 6]);
  igual("e o total do período", [r.atrasos, r.dias_perdidos], [5, 20]);
  igual("sem nada no período, a pontualidade fica em branco, não em zero", av.resumo([]).mov.pct, null);

  igual("para justificar, de qualquer período: as concluídas sem porquê, a vencida e a chegada atrasada",
    av.semJustificativa(movs, prevs, log, ref).map(o => [o.tipo, o.id, o.dias]),
    [["mov", "M4", 11], ["mov", "M7", 10], ["mov", "M5", 3], ["entrega", "PA", 1]]);

  igual("semana a semana, de segunda a domingo",
    av.porSemana(ocs, "2026-10-01", ref).map(s => [s.rotulo, s.ini, s.no_prazo, s.atrasadas, s.liberacoes]),
    [["S40", "2026-09-28", 0, 0, 1], ["S41", "2026-10-05", 2, 2, 1], ["S42", "2026-10-12", 0, 1, 0]]);

  igual("quem atrasou: a mesma pessoa escrita de dois jeitos é uma só, e o vazio vira 'Não informado'",
    av.agruparAtrasos(ocs, "quem").map(g => [g.rotulo, g.total, g.mov, g.entrega, g.liberacao, g.dias]),
    [["Operação", 3, 1, 0, 2, 8], ["Não informado", 2, 1, 1, 0, 12]]);
  igual("por frota: mais atrasos primeiro, e no empate os mais dias",
    av.porFrota(ocs).map(f => [f.frota, f.total, f.atrasos, f.dias]),
    [["F-6", 2, 2, 6], ["F-1", 3, 2, 3], ["F-3", 1, 1, 11], ["F-2", 2, 0, 0]]);
  igual("por categoria: no prazo, com atraso e sem prazo",
    av.porCategoria(ocs).map(c => [c.categoria, c.no_prazo, c.atrasadas, c.sem_prazo]),
    [["Levar ao fornecedor", 1, 2, 0], ["Lavagem", 0, 0, 1]]);
  igual("tamanho dos atrasos, em faixas", av.porFaixa(ocs).map(f => f.total), [1, 2, 1, 1, 0]);

  const per = Object.fromEntries(av.periodos(ref).map(x => [x.id, [x.de, x.ate]]));
  igual("os períodos contados de hoje", per, {
    "mes": ["2026-10-01", ref], "mes-passado": ["2026-09-01", "2026-09-30"],
    "4s": ["2026-09-21", ref], "12s": ["2026-07-27", ref], "ano": ["2026-01-01", ref] });
  igual("em janeiro, o mês passado é dezembro do ano anterior",
    av.periodos("2027-01-05").find(x => x.id === "mes-passado"), { id: "mes-passado", rotulo: "Mês passado", de: "2026-12-01", ate: "2026-12-31" });

  // o período de comparação (12/11/2026): o mesmo trecho do bloco anterior
  const antes = (p) => { const x = av.periodoAnterior(p); return [x.de, x.ate]; };
  igual("o período anterior: os mesmos dias do mês antes, o mês antes do passado, as semanas antes (mesmo dia da semana) e o ano antes",
    Object.fromEntries(av.periodos(ref).map(x => [x.id, antes(x)])), {
      "mes": ["2026-09-01", "2026-09-13"], "mes-passado": ["2026-08-01", "2026-08-31"],
      "4s": ["2026-08-24", "2026-09-15"], "12s": ["2026-05-04", "2026-07-21"], "ano": ["2025-01-01", "2025-10-13"] });
  igual("o dia que o mês anterior não tem vira o último dia dele (31/03 → 28/02; 29/02 → 28/02 do ano antes)",
    [antes(av.periodos("2026-03-31").find(x => x.id === "mes")), antes({ id: "ano", de: "2028-01-01", ate: "2028-02-29" }),
      antes(av.periodos("2027-01-05").find(x => x.id === "mes-passado"))],
    [["2026-02-01", "2026-02-28"], ["2027-01-01", "2027-02-28"], ["2026-11-01", "2026-11-30"]]);
  igual("período sem nome: o mesmo tamanho, logo antes", antes({ de: "2026-10-10", ate: "2026-10-13" }), ["2026-10-06", "2026-10-09"]);

  // as pendências (12/11/2026): a vencida sem porquê está nas duas listas e conta uma vez
  const pend = av.pendencias(agora, av.semJustificativa(movs, prevs, log, ref));
  igual("pendências: cada coisa uma vez, a mais atrasada primeiro, com as marcas de atrasando e de sem o porquê",
    pend.map(o => [o.tipo, o.id, o.dias, o.atrasando, o.semPorque]),
    [["mov", "M4", 11, false, true], ["mov", "M7", 10, false, true], ["mov", "M5", 3, true, true],
      ["entrega", "PC", 3, true, false], ["entrega", "PA", 1, false, true]]);
  ok("somar as duas listas contaria a M5 duas vezes (6); as pendências são 5", agora.length + av.semJustificativa(movs, prevs, log, ref).length === 6 && pend.length === 5);
}

// ── a sequência de etapas e os motivos prontos ─────────────────────────────
titulo("modelo.js — o porquê do atraso, com motivos prontos");
{
  const c = t => modelo.categoriaDoMotivo(t);
  igual("as frases que a equipe já escreve caem no motivo certo",
    ["Prioridade entrou na frente", "frota foi para operação", "Bate e volta no pecem", "Frota vai junto com o 621",
      "Frota vai pra Bahia buscar equipamentos", "A frota estava em viagem", "Frota esta sendo utilizada",
      "Atraso no envio da frota ao fornecedor por conta de operação e lavagem da frota", "pneu furado na estrada"].map(c),
    ["prioridade", "operacao", "operacao", "conjunto", "operacao", "operacao", "operacao", "operacao", "outro"]);
  igual("o motivo escolhido vale mais que o texto", modelo.categoriaDoMotivo("frota em viagem", "motorista"), "motorista");
  igual("sem texto e sem escolha, fica sem motivo", [modelo.categoriaDoMotivo(""), modelo.nomeMotivo("")], ["", "Sem motivo informado"]);
}

titulo("eventos.js — sequência de etapas para a mesma frota");
{
  await entrarComo("Pedro");
  const H = modelo.hoje(), dia = n => modelo.somaDias(H, n);
  const FR = "F-SEQ1";
  const evs = ev.pedirSequencia({ frota: FR, prioridade: "Alta", para_que: "antes da preventiva" },
    [{ acao: "Lavar", destino: "Lava-jato", prometida_para: dia(-2) }, { acao: "", destino: "" },
      { acao: "Levar", destino: "Cardan Service", prometida_para: dia(1) }]);
  igual("a operação pede duas etapas (a vazia sai), cada uma uma movimentação da mesma sequência",
    evs.map(e => [e.tipo, e.dados.frota, e.dados.etapa, e.dados.acao, !!e.dados.roteiro]),
    [["criada", FR, 1, "Lavar", true], ["criada", FR, 2, "Levar", true]]);
  ok("com o mesmo roteiro", evs[0].dados.roteiro === evs[1].dados.roteiro);
  await ev.aplicar(evs);
  const movs = () => ev.lista("movimentacao");
  const e1 = () => ev.porId(evs[0].alvo, "movimentacao"), e2 = () => ev.porId(evs[1].alvo, "movimentacao");
  igual("as etapas em ordem", modelo.etapasDe(e2(), movs()).map(m => m.etapa), [1, 2]);
  ok("a 2ª espera a 1ª", modelo.etapaAnteriorAberta(e2(), movs())?.id === e1().id);
  igual("cada etapa tem o seu prazo e o seu atraso", [modelo.situacaoMovimentacao(e1(), H), modelo.situacaoMovimentacao(e2(), H)],
    ["Atrasada", "Em aberto"]);
  await ev.aplicar(ev.chegou(e1(), H));
  ok("feita a 1ª, a 2ª é a da vez", !modelo.etapaAnteriorAberta(e2(), movs()));
  const so = ev.pedirSequencia({ frota: "F-SEQ2" }, [{ acao: "Realizar TOP", destino: "Box" }]);
  ok("uma etapa só é uma movimentação comum", so.length === 1 && !so[0].dados.roteiro);
  let vazia = "";
  try { ev.pedirSequencia({ frota: "F-SEQ3" }, [{ acao: "", destino: "" }]); } catch (e) { vazia = e.message; }
  ok("sem o que fazer nem onde, não passa", /fazer ou onde/.test(vazia), vazia);
  await ev.aplicar(so);
  const avulsa = ev.porId(so[0].alvo, "movimentacao");
  const mais = ev.proximaEtapa(avulsa, { acao: "Lavar", destino: "Lava-jato", prometida_para: dia(2) }, movs());
  await ev.aplicar(mais);
  igual("a movimentação avulsa vira a etapa 1 quando ganha a próxima",
    modelo.etapasDe(ev.porId(avulsa.id, "movimentacao"), movs()).map(m => [m.etapa, m.acao]), [[1, "Realizar TOP"], [2, "Lavar"]]);
  ok("e a fita fecha", ev.conferir().ok);

  // o porquê, com o motivo pronto
  const j = ev.justificar(e1(), { categoria: "prioridade", quem: "Operação" }, "movimentacao");
  igual("só o motivo pronto: o nome dele vira o porquê escrito", [j.dados.motivo, j.dados.categoria], ["Outra prioridade entrou na frente", "prioridade"]);
  await ev.aplicar(j);
  igual("e a movimentação guarda os dois", [e1().motivo_atraso, e1().motivo_cat, e1().quem_atrasou],
    ["Outra prioridade entrou na frente", "prioridade", "Operação"]);
  const av = await import("../js/avaliacao.js");
  const ocs = av.ocorrencias({ movs: movs().filter(m => m.frota === FR), prevs: [], log: [] });
  igual("na avaliação, por motivo e por quem", av.porMotivo(ocs).map(x => [x.id, x.total, x.quem[0]]),
    [["prioridade", 1, ["Operação", 1]]]);
  await entrarComo("Mateus");
}

titulo("modelo.js — a mensagem do pedido para o grupo (22/12/2026, etapa 5)");
{
  // dado inventado: frota, fornecedor e detalhes de mentira
  const base = { frota: "F-000", acao: "Levar", destino: "Fornecedor X", prometida_para: "2026-12-23",
    prioridade: "Alta", quem_prometeu: "Operação", para_que: "levar com a nota" };
  igual("o pedido inteiro: frota, o que fazer · onde, o prazo com o dia da semana, a prioridade e os detalhes",
    modelo.textoPedidoMov(base),
    "Movimentação · F-000\nLevar · Fornecedor X\nPrazo: quarta, 23/12\nPrioridade: Alta\nDetalhes: levar com a nota");
  igual("só o que foi preenchido: sem prazo, prioridade nem detalhes, nada de linha vazia",
    modelo.textoPedidoMov({ frota: "F-000", acao: "", destino: "Box", prometida_para: "", prioridade: "", para_que: "  " }),
    "Movimentação · F-000\nBox");
  igual("nem null nem undefined viram texto",
    modelo.textoPedidoMov({ frota: "F-000", acao: null, destino: "Box", prometida_para: null, prioridade: null,
      quem_prometeu: null, para_que: undefined }),
    "Movimentação · F-000\nBox");
  igual("o responsável só quando não é a operação (o grupo é dela)",
    modelo.textoPedidoMov({ ...base, quem_prometeu: "Terceiro", para_que: "" }),
    "Movimentação · F-000\nLevar · Fornecedor X\nPrazo: quarta, 23/12\nPrioridade: Alta\nResponsável: Terceiro");
  const seq = [
    { ...base, acao: "Lavar", destino: "Lava-jato", prometida_para: "2026-12-22", chegou_em: "2026-12-22",
      prioridade: "Média", roteiro: "r", etapa: 1 },
    { ...base, prioridade: "Média", roteiro: "r", etapa: 2 },
  ];
  igual("a sequência numa mensagem só, numerada; a etapa feita diz quando; o que é igual vai uma vez no fim",
    modelo.textoPedidoMov(seq),
    "Movimentação · F-000 · 2 etapas\n1. Lavar · Lava-jato — feita em 22/12\n2. Levar · Fornecedor X — prazo: quarta, 23/12" +
    "\nPrioridade: Média\nDetalhes: levar com a nota");
  igual("o que muda de uma etapa para outra vai na linha dela",
    modelo.textoPedidoMov([{ ...seq[0], chegou_em: "", para_que: "" }, { ...seq[1], prioridade: "Alta" }]),
    "Movimentação · F-000 · 2 etapas\n1. Lavar · Lava-jato — prazo: terça, 22/12 — prioridade média" +
    "\n2. Levar · Fornecedor X — prazo: quarta, 23/12 — prioridade alta\n   levar com a nota");
  igual("o dia da semana: segunda, 21/12 — e o que não é data volta como veio",
    [modelo.diaComSemana("2026-12-21"), modelo.diaComSemana(""), modelo.diaComSemana("amanhã")],
    ["segunda, 21/12", "", "amanhã"]);
  igual("sem movimentação, sem mensagem", [modelo.textoPedidoMov([]), modelo.textoPedidoMov(null)], ["", ""]);

  // do que foi lançado de verdade (o mesmo caminho do + Nova com etapas)
  const H = modelo.hoje(), dia = n => modelo.somaDias(H, n);
  const evs = ev.pedirSequencia({ frota: "F-MSG1", prioridade: "Baixa", para_que: "" },
    [{ acao: "Lavar", destino: "Lava-jato", prometida_para: dia(1) }, { acao: "Levar", destino: "Fornecedor X", prometida_para: dia(2) }]);
  await ev.aplicar(evs);
  const etapas = modelo.etapasDe(ev.porId(evs[1].alvo, "movimentacao"), ev.lista("movimentacao"));
  igual("do lançamento: as etapas da sequência, em ordem, de qualquer uma delas",
    modelo.textoPedidoMov(etapas),
    `Movimentação · F-MSG1 · 2 etapas\n1. Lavar · Lava-jato — prazo: ${modelo.diaComSemana(dia(1))}` +
    `\n2. Levar · Fornecedor X — prazo: ${modelo.diaComSemana(dia(2))}\nPrioridade: Baixa`);
  ok("e a fita fecha", ev.conferir().ok);
}

titulo("modelo.js — o passo a passo da preventiva");
{
  const H = "2026-10-23";
  const P = extra => ({ ...modelo.moldePreventiva(), frota: "F-1", vence: "2026-10-30", ...extra });
  const casos = [
    [P({}), "liberar", false],
    [P({ disponivel_agora: true }), "parada", false],
    [P({ disponivel_em: "2026-11-05", prazo_service: "2026-10-30" }), "parada", true],
    [P({ disponivel_agora: true, dia_parada: "2026-10-27" }), "chegada", false],
    [P({ disponivel_agora: true, dia_parada: "2026-10-20" }), "chegada", true],
    [P({ disponivel_agora: true, dia_parada: "2026-10-20", entregue_em: "2026-10-21" }), "baixa", false],
    [P({ em_andamento: true }), "baixa", false],
    [P({ disponivel_agora: true, dia_parada: "2026-10-20", realizada_em: "2026-10-22" }), "feita", false],
    [P({ adiada: true }), "fora", false],
    [P({ cancelada: true }), "fora", false],
  ];
  igual("o passo é o primeiro que falta, e o problema é o que passou do combinado",
    casos.map(([p]) => [modelo.passoPreventiva(p), modelo.passoAtrasado(p, H)]), casos.map(([, x, y]) => [x, y]));
  igual("os quatro passos, cada um de alguém", modelo.PASSOS_PREV.map(x => `${x.n} ${x.nome} · ${x.quem}`),
    ["1 Liberação · Operação", "2 Parada · PCM", "3 Chegada · Operação", "4 Baixa · PCM"]);
}

titulo("a planilha em blocos — fechamento e resultado");
{
  const H = "2026-10-29";
  const P = extra => ({ ...modelo.moldePreventiva(), frota: "F-1", vence: "2026-10-25", ...extra });
  igual("o resultado diz como terminou contra o vencimento", [
    P({ realizada_em: "2026-10-24" }), P({ realizada_em: "2026-10-27" }), P({ realizada_sem_data: true }),
    P({ adiada: true, motivo: "frota em viagem" }), P({ cancelada: true }), P({}), P({ vence: "2026-10-30" }), P({ vence: "" }),
  ].map(p => { const r = modelo.resultadoPreventiva(p, H); return [r.texto, r.classe]; }), [
    ["No prazo", "ok"], ["2 dias depois do vencimento", "ok-tarde"], ["Realizada, sem a data", "programada"],
    ["Adiada para o mês seguinte", "hoje"], ["Cancelada", "cancelada"], ["Vencida há 4 dias", "vencida"],
    ["Vence em 1 dia", "hoje"], ["Em aberto", "programada"]]);
  igual("e o adiamento leva o porquê", modelo.resultadoPreventiva(P({ adiada: true, motivo: "frota em viagem" }), H).motivo, "frota em viagem");
  igual("dias de oficina: da entrada à realização, ou até hoje", [
    modelo.diasNaOficina(P({ entregue_em: "2026-10-21", realizada_em: "2026-10-26" }), H),
    modelo.diasNaOficina(P({ entregue_em: "2026-10-27" }), H), modelo.diasNaOficina(P({}), H)], [5, 2, null]);

  await pessoas.entrarLocal("Mateus");
  const [cri] = await ev.aplicar(ev.novaPreventiva({ ...modelo.moldePreventiva(), frota: "F-FECHA", mes: "Out-26", id: undefined }), { silencioso: true });
  let p = ev.porId(cri.alvo, "preventiva");
  let recusa = "";
  try { ev.fecharPreventiva(p, "2026-10-20"); } catch (e) { recusa = e.message; }
  ok("fechar a OS antes de realizada é recusado", /baixa/i.test(recusa), recusa);
  await ev.aplicar(ev.preventivaFeita(p, "2026-10-20", "012345"), { silencioso: true });
  p = ev.porId(cri.alvo, "preventiva");
  recusa = "";
  try { ev.fecharPreventiva(p, "2026-10-19"); } catch (e) { recusa = e.message; }
  ok("e antes do dia da realização também", /antes da realização/.test(recusa), recusa);
  recusa = "";
  try { ev.fecharPreventiva(p, modelo.somaDias(modelo.hoje(), 1)); } catch (e) { recusa = e.message; }
  ok("e depois de hoje", /depois de hoje/.test(recusa), recusa);
  await ev.aplicar(ev.fecharPreventiva(p, "2026-10-22"), { silencioso: true });
  p = ev.porId(cri.alvo, "preventiva");
  igual("fechada: o dia fica, e a OS da realização vai junto", [p.fechada_em, p.os, ev.log[ev.log.length - 1].dados.os],
    ["2026-10-22", "012345", "012345"]);
  await ev.aplicar(ev.reabrirPreventiva(p), { silencioso: true });
  p = ev.porId(cri.alvo, "preventiva");
  ok("reabrir desfaz a realização e o fechamento", !p.realizada_em && !p.fechada_em);
  ok("e a fita tocada de novo dá o mesmo", JSON.stringify(ev.reconstruir().preventiva.get(p.id)) === JSON.stringify(p));
  await pessoas.sair();
  recusa = "";
  try { ev.fecharPreventiva({ ...p, realizada_em: "2026-10-20" }, "2026-10-22"); } catch (e) { recusa = e.message; }
  ok("sem ser do PCM, não fecha", /permissão/.test(recusa), recusa);
}

titulo("liberadas agora, e adiantar até a realização");
{
  const H = "2026-11-03";
  const P = extra => ({ ...modelo.moldePreventiva(), frota: "F-1", ...extra });
  igual("liberada agora: a operação liberou e a frota ainda não entrou", [
    P({ disponivel_agora: true }), P({ disponivel_em: "2026-11-03" }), P({ disponivel_em: "2026-11-02" }),
    P({ disponivel_em: "2026-11-04" }), P({}), P({ disponivel_agora: true, entregue_em: "2026-11-02" }),
    P({ disponivel_agora: true, em_andamento: true }), P({ disponivel_agora: true, realizada_em: "2026-11-01" }),
    P({ disponivel_agora: true, adiada: true }), P({ disponivel_agora: true, dia_parada: "2026-11-05" }),
  ].map(p => modelo.liberadaAgora(p, H)), [true, true, true, false, false, false, false, false, false, true]);
  igual("libera em breve: nos próximos 7 dias, sem contar hoje", [
    P({ disponivel_em: "2026-11-04" }), P({ disponivel_em: "2026-11-10" }), P({ disponivel_em: "2026-11-11" }),
    P({ disponivel_em: "2026-11-03" }), P({ disponivel_agora: true })].map(p => modelo.liberaEmBreve(p, H)),
  [true, true, false, false, false]);

  await pessoas.entrarLocal("Mateus");
  const criadas = await ev.aplicar(["F-ADI1", "F-ADI2"].map(frota =>
    ev.novaPreventiva({ ...modelo.moldePreventiva(), frota, mes: "Nov-26", id: undefined })), { silencioso: true });
  const ps = () => criadas.map(c => ev.porId(c.alvo, "preventiva"));
  ok("sem nenhum passo, as duas estão em Liberação", ps().every(p => modelo.passoPreventiva(p) === "liberar"));
  let recusa = "";
  try { ev.preventivaFeita(ps()[0], modelo.somaDias(modelo.hoje(), 1)); } catch (e) { recusa = e.message; }
  ok("realizada depois de hoje é recusada", /depois de hoje/.test(recusa), recusa);
  // o lote: os mesmos lançamentos de uma só, gravados juntos
  await ev.aplicar(ps().map(p => ev.informarDisponibilidade(p, "agora")), { silencioso: true });
  ok("liberadas as duas de uma vez", ps().every(p => modelo.liberadaAgora(p) && modelo.passoPreventiva(p) === "parada"));
  await ev.aplicar(ps().map((p, i) => ev.preventivaFeita(p, modelo.hoje(), i ? "" : "4321")), { silencioso: true });
  igual("adiantadas: realizadas sem parada nem chegada, cada uma com a sua OS",
    ps().map(p => [modelo.passoPreventiva(p), p.realizada_em === modelo.hoje(), p.dia_parada, p.entregue_em, p.os]),
    [["feita", true, "", "", "4321"], ["feita", true, "", "", ""]]);
  ok("e realizada não conta mais como liberada", ps().every(p => !modelo.liberadaAgora(p)));
  await pessoas.sair();
}

// ── o painel de OS do Protheus: a montagem no navegador (js/os/montar.js) ──
// As mesmas regras do montar.py do painel, com dado inventado: a conferência
// contra os exports de verdade foi feita fora do repositório (eles não entram
// aqui — o repositório é público), e bateu OS por OS em 05/11/2026.
{
  const M = await import("../js/os/montar.js");
  const igual = (nome, a, b) => ok(nome, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  const D = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  igual("datas: do Excel, dd/mm/aaaa, dd/mm/aa e AAAA-MM-DD; o resto não é data",
    [M.iso(D("2026-11-05")), M.iso("05/11/2026"), M.iso("5/11/26"), M.iso("2026-11-05"), M.iso("31/02/2026"), M.iso(46000), M.iso("")],
    ["2026-11-05", "2026-11-05", "2026-11-05", "2026-11-05", "", "", ""]);
  igual("número: do Excel, e em texto com vírgula decimal", [M.num(1.5), M.num("1.234,5"), M.num("2"), M.num(""), M.num("x")], [1.5, 1234.5, 2, 0, 0]);
  igual("categoria: as grafias juntam; a sigla sem legenda fica Outra",
    ["PROGRAMADA", "pv", "emerencial", "Dano não crítico", "PR", "", "inspeção"].map((c) => M.categoria(c)),
    [["Programada", "P"], ["Preventiva (PV)", "P"], ["Emergencial", "N"], ["Dano não crítico", "N"], ["Outra: PR", "O"], ["Sem categoria", "S"], ["Inspeção", "O"]]);
  igual("observação: CPF e telefone digitados saem; número de frota fica",
    M.semDoc("cpf 123.456.789-00 tel (84) 99999-1234 frota 9711 doc 12345678901"),
    "cpf [nº omitido] tel [nº omitido] frota 9711 doc [nº omitido]");
  igual("nome da pessoa e frota do bem", [M.nome("FULANO DA SILVA DE SOUZA"), M.frota("0342"), M.frota("X1")], ["Fulano da Silva de Souza", "F-342", "X1"]);
  const CAB_STJ = ["Filial", "Ordem Serv.", "Plano Manut.", "Dt. Original", "Bem", "Nome do Bem", "Serviço", "Nome Serviço", "Centro Custo", "Contador",
    "P. In. Man.", "R. In. Man.", "R. Fim Man.", "Término", "Situação", "Terceiro", "Categoria OS", "Obs O.S", "Dt.Liberacao"];
  const os = (o, bem, ab, term, sit, fim = null, extra = {}) => CAB_STJ.map((c) => ({ "Filial": "010101", "Ordem Serv.": o, "Plano Manut.": "000000",
    "Dt. Original": D(ab), "Bem": bem, "Nome do Bem": "CAVALO TRATOR", "Serviço": "MC", "Nome Serviço": "TROCAR LONA", "Centro Custo": "10001", "Contador": 0,
    "P. In. Man.": D(ab), "R. In. Man.": null, "R. Fim Man.": fim && D(fim), "Término": term, "Situação": sit, "Terceiro": "Não", "Categoria OS": "PROGRAMADA",
    "Obs O.S": "", "Dt.Liberacao": null, ...extra })[c]);
  // o export vem com título em cima e o cabeçalho com espaço no fim, como o do Protheus
  const stj = M.tabela([["STJ"], [" "], CAB_STJ.map((c) => c + "  "),
    os("100001", "0342", "2026-10-01", "Não", "Liberado", null, { "Obs O.S": "ligar (84) 99999-1234", "Dt.Liberacao": D("2026-10-02") }),
    os("100002", "0342", "2026-10-20", "Não", "Pendente", null, { "Categoria OS": "emergencial" }),
    os("100003", "0255", "2026-10-25", "Sim", "Liberado", "2026-11-03", { "Plano Manut.": "000123" }),
    os("100004", "0999", "2026-10-25", "Não", "Liberado"),             // frota fora da lista
    os("100005", "0255", "2026-10-26", "Não", "Cancelado"),            // cancelada
    os("100006", "0255", "2023-05-01", "Sim", "Liberado", "2023-06-01"), // finalizada antes de 2024
  ], "STJ.xlsx");
  igual("a STJ: cabeçalho achado abaixo do título, e o tipo reconhecido", [stj.cab[0], M.tipoDaTabela(stj), stj.linhas.length], ["Filial", "STJ", 6]);
  const CAB_STL = ["Filial", "Ordem", "Tipo", "Tipo Insumo", "Código", "Nome Insumo", "Quantidade", "Data Início"];
  const stl = M.tabela([CAB_STL,
    ["010101", "100001", "PLAN", "Mão de Obra", "000111", "FULANO DE TESTE", 2, D("2026-11-06")],
    ["010101", "100003", "REAL", "Mão de Obra", "000111", "FULANO DE TESTE", 1.25, D("2026-11-03")],
    ["010101", "100003", "REAL", "Mão de Obra", "000111", "FULANO DE TESTE", 0.5, D("2026-11-01")],
    ["010101", "100002", "PLAN", "Terceiro", "999", "OFICINA DE FORA", 1, D("2026-10-21")],
    ["010101", "100002", "PLAN", "Especialidade", "MEC", "MECANICO", 1, D("2026-10-21")],
    ["040101", "777777", "REAL", "Mão de Obra", "000222", "CICLANO DE OUTRA FILIAL", 1, D("2026-11-02")],   // OS de fora do painel
  ], "STL_1.xlsx");
  // a base histórica: a OS de 2025 que o export de hoje não traz mais, e uma repetida (a de hoje vale)
  const sem = M.lerSemente({ versao: 1, feito_em: "2026-11-05", corte: "2026-01-01", ate: "2026-12-31", frotas: ["342", "0255"],
    stj: { cab: CAB_STJ, linhas: [os("090001", "0255", "2025-03-01", "Sim", "Liberado", "2025-03-10").map((v) => (v instanceof Date ? M.iso(v).split("-").reverse().join("/") : v)),
      os("100001", "0342", "2026-10-01", "Sim", "Liberado", "2026-10-05").map((v) => (v instanceof Date ? M.iso(v).split("-").reverse().join("/") : v))] },
    stl: { cab: CAB_STL, linhas: [["010101", "090001", "REAL", "Mão de Obra", "000111", "FULANO DE TESTE", "3,5", "05/03/2025"]] },
    ult: { "Beltrano Antigo": { real: "2025-05-01", plan: "" } } });
  const m = M.montar({ stj: [stj, sem.stj], stl: [stl, sem.stl], frotas: sem.frotas, base: "2026-11-05", desde: "2024-01-01", ult0: sem.ult });
  const P = M.dadosDoPainel(m);
  igual("entram só as frotas da lista, sem cancelada e sem finalizada antes de 2024",
    P.os.map((a) => [a[0], a[2], a[6]]), [["090001", "F-255", "F"], ["100003", "F-255", "F"], ["100001", "F-342", "A"], ["100002", "F-342", "P"]].sort((x, y) => (x[1] + x[0] < y[1] + y[0] ? -1 : 1)));
  ok("a OS repetida entre a de hoje e a histórica conta uma vez, e vale a de hoje", m.repetidas === 1 && P.os.find((a) => a[0] === "100001")[6] === "A");
  const o1 = P.os.find((a) => a[0] === "100001"), o2 = P.os.find((a) => a[0] === "100002"), o3 = P.os.find((a) => a[0] === "100003");
  igual("a OS liberada: observação sem o telefone, liberada em, programada para", [o1[12], o1[11], o1[19]], ["ligar [nº omitido]", "2026-10-02", "2026-10-01"]);
  igual("a pendente: categoria, insumo Terceiro e a especialidade prevista na STL", [P.cats[o2[10]], o2[17], o2[18]], ["Emergencial", "S", "Mecanico"]);
  igual("a finalizada: preventiva (tem plano), fim", [o3[8], o3[7]], ["P", "2026-11-03"]);
  const fulano = P.exec["Fulano de Teste"];
  igual("mão de obra: horas apontadas somadas, a prevista e o primeiro dia de cada",
    fulano.map(([i, h, hp, prev, real]) => [P.os[i][0], h, hp, prev, real]),
    [["090001", 3.5, 0, "", "2025-03-05"], ["100003", 1.75, 0, "", "2026-11-01"], ["100001", 0, 2, "2026-11-06", ""]].sort((x, y) => P.os.findIndex((a) => a[0] === x[0]) - P.os.findIndex((a) => a[0] === y[0])));
  igual("o último dia de cada pessoa vem da STL inteira (a OS de outra filial também conta)",
    [m.ultimo["Fulano de Teste"], m.ultimo["Ciclano de Outra Filial"], m.ultimo["Beltrano Antigo"]],
    [{ real: "2026-11-03", plan: "" }, { real: "2026-11-02", plan: "" }, { real: "2025-05-01", plan: "" }]);
  ok("e o previsto para depois da data do export não conta como último dia", P.ult["Fulano de Teste"][1] === "");
  // quem abriu (10/11/2026): só a Usr Inclusao entra (o CPF, formatado); as outras colunas de usuário não. CPFs inventados.
  {
    const CAB_U = [...CAB_STJ, "Usr Inclusao", "Usuário Alt.", "Usr Altera", "Usuário Ini.", "Usuário Fim"];
    const lin = (o, inc) => [...os(o, "0342", "2026-10-01", "Não", "Liberado"), inc, "11122233344", "55566677788", "99900011122", "33344455566"];
    const tU = M.tabela([CAB_U, lin("200001", 1234567890), lin("200002", "000.000.001-91"), lin("200003", "LOGIN.TESTE")], "STJ_u.xlsx");
    const PU = M.dadosDoPainel(M.montar({ stj: [tU], stl: [stl], frotas: ["342"], base: "2026-11-05" }));
    igual("quem abriu: o CPF da Usr Inclusao, formatado (o zero que o Excel come volta); o que não é CPF vem como está",
      PU.os.map((a) => [a[0], a[20]]), [["200001", "012.345.678-90"], ["200002", "000.000.001-91"], ["200003", "LOGIN.TESTE"]]);
    const txtU = JSON.stringify(PU);
    ok("e as outras colunas de usuário (alteração, início, fim) não entram no painel", !["11122233344", "55566677788", "99900011122", "33344455566"].some((x) => txtU.includes(x)));
    igual("sem a coluna no export, quem abriu fica vazio", P.os.find((a) => a[0] === "100001")[20], "");
    igual("quem abriu: a coluna achada na STJ de hoje e quantas OS têm", [PU.auditoria.colunaQuemAbriu, PU.auditoria.stjSemQuemAbriu.length, PU.auditoria.comQuemAbriu], ["Usr Inclusao", 0, 3]);
    ok("sem a coluna, o funil diz que a STJ de hoje veio sem ela", P.auditoria.colunaQuemAbriu === "" && P.auditoria.stjSemQuemAbriu.length > 0 && P.auditoria.comQuemAbriu === 0);
    // (11/11/2026) a mesma coluna com outros nomes do export
    for (const nome of ["Usuário Inclusão", "Usr. Incl.", "USR_INCLUSAO"]) {
      const tN = M.tabela([[...CAB_STJ, nome, "Usuário Ini."], [...os("200009", "0342", "2026-10-01", "Não", "Liberado"), "000.000.001-91", "11122233344"]], "STJ_n.xlsx");
      const PN = M.dadosDoPainel(M.montar({ stj: [tN], stl: [stl], frotas: ["342"], base: "2026-11-05" }));
      igual(`a coluna "${nome}" também é a de quem abriu (e a Usuário Ini. não)`, PN.os[0][20], "000.000.001-91");
    }
  }
  // (11/11/2026) a mesma OS com e sem os zeros da frente (o Excel come os zeros) é uma só — a de hoje vale — e a STL acha ela
  {
    const tHoje = M.tabela([CAB_STJ, os(90001, "0255", "2025-03-01", "Sim", "Liberado", "2026-02-10")], "STJ_numero.xlsx");
    const tHist = { ...M.tabela([CAB_STJ, os("090001", "0255", "2025-03-01", "Não", "Liberado")], "STJ histórica"), historica: true };
    const tStl = M.tabela([CAB_STL, ["10101", "090001", "REAL", "Mão de Obra", "000111", "FULANO DE TESTE", 2, D("2026-02-10")]], "STL_z.xlsx");
    const mz = M.montar({ stj: [tHoje, tHist], stl: [tStl], frotas: ["255"], base: "2026-11-05" }), PZ = M.dadosDoPainel(mz);
    igual("a OS 90001 (Excel, sem o zero) e a 090001 (base histórica) são a mesma: entra uma vez, encerrada como hoje",
      [PZ.os.length, PZ.os[0][6], PZ.os[0][7], mz.auditoria.repetidasHist], [1, "F", "2026-02-10", 1]);
    igual("e a STL com a filial e a OS escritas de outro jeito acha o executante", Object.keys(PZ.exec), ["Fulano de Teste"]);
    // o Bem que o Excel guardou como número (255) é o 0255 da lista
    const mb = M.montar({ stj: [M.tabela([CAB_STJ, os("300009", 255, "2026-10-01", "Não", "Liberado")], "STJ_bem.xlsx")], stl: [], frotas: ["255"], base: "2026-11-05" });
    const PB = M.dadosDoPainel(mb);
    igual("o Bem como número (255) é o 0255 da lista: entra no painel", [mb.auditoria.foraDaLista, PB.os.length, PB.os[0][2]], [0, 1, "F-255"]);
    // (12/11/2026) a linha sem número de OS não tem como ser identificada: conta à parte (antes caía como repetida)
    const msn = M.montar({ stj: [M.tabela([CAB_STJ, os("", 255, "2026-10-01", "Não", "Liberado"), os("000000", 255, "2026-10-02", "Não", "Liberado"),
      os("300010", 255, "2026-10-03", "Não", "Liberado")], "STJ_sn.xlsx")], stl: [], frotas: ["255"], base: "2026-11-05" });
    igual("a linha sem número de OS (vazio ou só zeros) conta à parte, e não como repetida",
      [msn.auditoria.semNumero, msn.auditoria.repetidasHoje, M.dadosDoPainel(msn).os.length], [2, 0, 1]);
    const INDz = await import("../js/os/indicadores.js");
    igual("a chave das comparações também ignora os zeros", [M.chaveOS("010101", "090001"), INDz.chaveOS("010101", "090001"), INDz.chaveOS(10101, 90001)], ["10101|90001", "10101|90001", "10101|90001"]);
  }
  igual("o funil do Protheus ao painel: 6 linhas de hoje e 2 da base histórica; 1 de outra frota, 1 cancelada, 1 encerrada antes de 2024, 1 repetida na base",
    (({ linhasHoje, linhasHist, foraDaLista, canceladas, antesDe, repetidasHoje, repetidasHist, semFim, consideradas, daBaseHistorica }) =>
      [linhasHoje, linhasHist, foraDaLista, canceladas, antesDe, repetidasHoje, repetidasHist, semFim, consideradas, daBaseHistorica])(P.auditoria), [6, 2, 1, 1, 1, 0, 1, 0, 4, 1]);
  igual("a lista de frotas colada: por linha, espaço ou vírgula; sem os zeros; a repetida uma vez; o cabeçalho fica de fora",
    (({ frotas, repetidas, ignorados }) => [frotas, repetidas, ignorados])(M.lerFrotas("FROTA\n \n304\n0233, 405;405 F-56\n2060")), [["304", "233", "405", "56", "2060"], ["405"], ["FROTA"]]);
  igual("a cancelada vai à parte (fora da carteira), com a abertura", P.canceladas, [["100005", "010101", "F-255", "2026-10-26"]]);
  // (25/11/2026) o material saiu do painel, a pedido do Mateus: a linha de Produto da STL (o insumo Produto) fica de
  // fora, como antes de 24/11. Não vira executante, e o pacote do painel não leva produto nenhum. Dado inventado.
  {
    const CAB_P = [...CAB_STL, "Unidade", "Numero da SA", "Destino"];
    const tP = M.tabela([CAB_P,
      ["010101", "100001", "PLAN", "Produto", "PEC-001", "FILTRO DE TESTE", 2, D("2026-11-04"), "UN", "000123", "Substituição"],
      ["010101", "100003", "REAL", "Produto", "PEC-003", "CORREIA DE TESTE", 1, D("2026-11-02"), "UN", "", "Troca"],
      ["010101", "100001", "PLAN", "Mão de Obra", "000111", "FULANO DE TESTE", 2, D("2026-11-06"), "H", "", ""],
    ], "STL_p.xlsx");
    const mp = M.montar({ stj: [stj], stl: [tP], frotas: ["342", "0255"], base: "2026-11-05", desde: "2024-01-01" });
    const PP = M.dadosDoPainel(mp);
    igual("a linha de Produto da STL fica de fora: não vira executante, e o painel não leva material (saiu em 25/11)",
      [Object.keys(PP.exec), "prod" in PP, "mat" in PP, "linhasProduto" in mp.auditoria], [["Fulano de Teste"], false, false, false]);
  }
  igual("por filial: as 6 linhas da STJ de hoje — 1 de bem fora da lista, 1 cancelada, 1 encerrada antes de 2024, 2 corretivas e 1 preventiva no painel",
    P.auditoria.porFilial["010101"], { linhas: 6, fora: 1, semNumero: 0, repetidas: 0, canceladas: 1, semFim: 0, antesDe: 1, corretivas: 2, preventivas: 1 });
  igual("e os bens fora da lista do PCM, com quantas OS", [P.auditoria.foraBens.map((b) => [b.bem, b.n]), P.auditoria.foraBensTotal], [[["0999", 1]], 1]);
  igual("a origem: a OS que só veio da base histórica é marcada", [P.os.find((a) => a[0] === "090001")[21], P.os.find((a) => a[0] === "100001")[21]], ["H", ""]);
  const PF = M.dadosDoPainel(M.montar({ stj: [M.tabela([CAB_STJ, os("300001", "0342", "2026-10-01", "Não", "Liberado", "2026-11-04")], "STJ_f.xlsx")], stl: [stl], frotas: ["342"], base: "2026-11-05" }));
  igual("a OS aberta com o fim real da manutenção: serviço feito, OS não encerrada", [PF.os[0][6], PF.os[0][7], PF.os[0][22]], ["A", "", "2026-11-04"]);
  igual("a lista de frotas do PCM, com o nome do equipamento (em ordem de frota)", m.frotasRows, [{ frota: "F-255", bem: "0255", equipamento: "Cavalo trator" }, { frota: "F-342", bem: "0342", equipamento: "Cavalo trator" }]);
  // comparar: o que mudou de um dia para o outro
  const ontem = JSON.parse(JSON.stringify(P));
  ontem.os.find((a) => a[0] === "100003")[6] = "A";              // estava aberta: fechou
  ontem.os.push(["100099", "010101", "F-342", 0, "Sumiu", "2026-09-01", "P", "", "C", "N", 0, "", "", "", "", "", "", "N", "", ""]);
  const c = M.comparar(ontem, P);
  igual("comparar: fechou uma, sumiu uma (aberta), nenhuma perdeu executante",
    [c.fecharam.map((a) => a[0]), c.sumiram.map((a) => a[0]), c.sumiramAbertas.length, c.perdeuExecutante.length, c.novas.length], [["100003"], ["100099"], 1, 0, 0]);
  const semMao = M.dadosDoPainel(M.montar({ stj: [stj, sem.stj], stl: [sem.stl], frotas: sem.frotas, base: "2026-11-05", ult0: {} }));
  ok("comparar: faltando parte da STL, as OS que tinham executante aparecem", M.comparar(P, semMao).perdeuExecutante.map((a) => a[0]).sort().join() === "100001,100003");
  // os .csv do Protheus: ; de separador, vírgula decimal, quebra de linha dentro de aspas
  const csv = M.tabelaDoCSV("﻿STL\r\nFilial;Ordem;Tipo;Tipo Insumo;Código;Nome Insumo;Quantidade;Data Início\r\n010101;100001;REAL;Mão de Obra;000111;\"FULANO\r\nDE TESTE\";1,5;04/11/2026\r\n", "STL.csv");
  igual("o .csv: título, ; e o campo com quebra de linha", [M.tipoDaTabela(csv), csv.linhas.length, M.txt(csv.linhas[0][5]), M.num(csv.linhas[0][6])], ["STL", 1, "FULANO DE TESTE", 1.5]);
  // o .xlsx pelo mesmo SheetJS do site: as datas voltam como data
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["STJ"], CAB_STJ, os("100001", "0342", "2026-10-01", "Não", "Liberado")], { cellDates: true }), "STJ");
  const xl = M.tabelaDoExcel(XLSX, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), "STJ.xlsx");
  igual("o .xlsx: o cabeçalho e a data de abertura", [M.tipoDaTabela(xl), M.iso(xl.linhas[0][CAB_STJ.indexOf("Dt. Original")])], ["STJ", "2026-10-01"]);
  let recusa = "";
  try { M.montar({ stj: [M.tabela([["Filial", "Bem"], ["010101", "0342"]], "ruim.xlsx")], stl: [stl], frotas: ["342"], base: "2026-11-05" }); } catch (e) { recusa = e.message; }
  ok("STJ sem as colunas que importam é recusada, dizendo quais", /faltam as colunas Nome do Bem, Nome Serviço/.test(recusa), recusa);
  recusa = "";
  try { M.lerSemente({ qualquer: 1 }); } catch (e) { recusa = e.message; }
  ok("e um arquivo qualquer não passa por base histórica", /não é a base histórica/.test(recusa), recusa);
}

// ── os indicadores de PCM do painel de OS ───────────────────────────────────
titulo("os/indicadores.js — cada fórmula com as contas feitas à mão");
{
  const IND = await import("../js/os/indicadores.js");
  // base 09/11/2026 (segunda); período 13/10 a 09/11 = 28 dias = 4 semanas
  const OS = [
    { id: "a", abertura: "2026-10-01", sit: "A", dias: 39, grupo: "I", prevEstado: "vencida", tipo: "Corretiva", classe: "N" },
    { id: "b", abertura: "2026-11-02", sit: "P", dias: 7, grupo: "S", prevEstado: "sem", tipo: "Corretiva", classe: "S" },
    { id: "c", abertura: "2026-10-20", sit: "F", fim: "2026-10-22", dias: 2, tipo: "Preventiva", classe: "P", progEm: "2026-10-21", horas: 3, liberada: "2026-10-21", grupo: "I" },
    { id: "d", abertura: "2026-09-01", sit: "F", fim: "2026-10-30", dias: 59, tipo: "Corretiva", classe: "N", progEm: "2026-10-14", horas: 5, liberada: "2026-09-05", grupo: "I" },
    { id: "e", abertura: "2026-10-25", sit: "F", fim: "2026-10-20", dias: 3, tipo: "Corretiva", classe: "O", horas: 0, lancDepois: 5, grupo: "T" },
    { id: "f", abertura: "2026-08-01", sit: "A", dias: 100, grupo: "I", prevEstado: "futura", progEm: "2026-11-10", tipo: "Corretiva", classe: "P" },
    { id: "g", abertura: "2026-11-05", sit: "F", fim: "2026-11-06", dias: 1, tipo: "Preventiva", classe: "P", progEm: "2026-11-03", grupo: "I" },
  ];
  const k = IND.indicadores(OS, { desde: "2026-10-13", ate: "2026-11-30", base: "2026-11-09" });
  igual("carteira, aguardando, fechadas, entraram e saldo", [k.carteira, k.aguardando, k.fechadas, k.entraram, k.saldo], [3, 1, 4, 4, 0]);
  igual("o período conta até o export: 28 dias, 4 semanas", [k.periodo.ate, k.periodo.dias, k.periodo.semanas], ["2026-11-09", 28, 4]);
  igual("ritmo 1 por semana, backlog de 3 semanas, atendimento 100%", [k.ritmo, k.backlogSemanas, k.atendimento], [1, 3, 1]);
  igual("a carteira na véspera do período (abertas e as que fecharam depois)", k.noComeco, 3);
  igual("tempo para fechar: mediana 2,5 e média 16,25 dias; 75% em até 7 dias", [k.tempoMediana, k.tempoMedia, k.ate7], [2.5, 16.25, 0.75]);
  igual("idade da carteira: mediana 39 dias, 1 de 3 com mais de 90", [k.idadeMediana, k.nMais90, k.mais90], [39, 1, 1 / 3]);
  // (01/12/2026) a média, como na planilha "Carteira dos equipamentos" dos colegas: as mesmas OS da mediana
  igual("idade média da carteira: (39 + 7 + 100) ÷ 3, as mesmas abertas da mediana", k.idadeMedia, 146 / 3);
  // e por frota, como o gráfico "Idade da Carteira de OS por Frota" da planilha
  const PF = IND.idadePorFrota([
    { frota: "F-1", sit: "A", dias: 10, faixa: 0 }, { frota: "F-1", sit: "P", dias: 95, faixa: 3 }, { frota: "F-1", sit: "F", dias: 200, faixa: -1 },
    { frota: "F-2", sit: "A", dias: 70, faixa: 2 }, { frota: "F-2", sit: "A", dias: 65, faixa: 2 },
    { frota: "F-3", sit: "A", dias: 40, faixa: 1 }, { frota: "F-3", sit: "A", dias: 5, faixa: 0 }, { frota: "F-3", sit: "A", dias: 1, faixa: 0 },
    { frota: "F-4", sit: "A", dias: null, faixa: -1 },
  ]);
  igual("idade por frota: primeiro a com mais OS de mais de 60 dias (F-2: 2; F-1: 1), depois a sem nenhuma; a sem idade fica fora",
    PF.map((x) => x.frota), ["F-2", "F-1", "F-3"]);
  igual("F-1: uma de até 30 e uma de mais de 90 (a finalizada não entra); média 52,5 e a mais antiga com 95 dias",
    [PF[1].f0, PF[1].f1, PF[1].f2, PF[1].f3, PF[1].n, PF[1].media, PF[1].max], [1, 0, 0, 1, 2, 52.5, 95]);
  igual("F-3: três abertas, nenhuma de mais de 60 dias, média de 46 ÷ 3", [PF[2].n, PF[2].mais60, PF[2].media], [3, 0, 46 / 3]);
  igual("sem OS em aberto, nenhuma frota", IND.idadePorFrota([{ frota: "F-9", sit: "F", dias: 3, faixa: -1 }]).length, 0);
  // (30/12/2026, a etapa 10) a carteira de cada frota: as abertas, as não liberadas, as sem data programada, as sem
  // executante, as faixas de idade e a mais antiga
  const CF = IND.carteiraPorFrota([
    { frota: "F-1", sit: "A", dias: 10, faixa: 0, grupo: "I", abertura: "2026-10-01", progEm: "2026-11-03" },     // com data, com gente
    { frota: "F-1", sit: "P", dias: 95, faixa: 3, grupo: "S", abertura: "2026-07-01" },                           // sem data, sem ninguém
    { frota: "F-1", sit: "F", dias: 200, faixa: -1, grupo: "S", abertura: "2026-01-01" },                         // encerrada: fora
    { frota: "F-2", sit: "A", dias: 45, faixa: 1, grupo: "T", abertura: "2026-09-20", prevs: ["2026-11-04"] },    // programada pela STL
    { frota: "F-3", sit: "A", dias: null, faixa: -1, grupo: "I", abertura: "2026-11-20" },                        // data futura: sem faixa
  ]);
  igual("carteira por frota: das mais abertas para as menos; a encerrada fica fora", CF.map((x) => [x.frota, x.A, x.P]), [["F-1", 1, 1], ["F-2", 1, 0], ["F-3", 1, 0]]);
  igual("F-1: uma sem data e sem executante, uma de até 30 e uma de mais de 90, a mais antiga com 95 dias",
    [CF[0].semData, CF[0].semExec, CF[0].f0, CF[0].f1, CF[0].f2, CF[0].f3, CF[0].max], [1, 1, 1, 0, 0, 1, 95]);
  igual("F-2 programada pela STL não é sem data; a terceirizada não é sem executante", [CF[1].semData, CF[1].semExec, CF[1].f1], [0, 0, 1]);
  igual("F-3, aberta depois do export: sem faixa de idade e sem dias", [CF[2].semData, CF[2].f0 + CF[2].f1 + CF[2].f2 + CF[2].f3, CF[2].max], [1, 0, 0]);
  // (21/12/2026) a aderência é a da tela, semana a semana (IND.aderenciaDasSemanas): as semanas que começam no período e
  // já acabaram — 19/10, 26/10 e 02/11 (a de 12/10, a do d, começa antes do período). c (21/10) e g (03/11) terminaram
  // dentro da semana deles; f é do futuro. (A conta antiga, só a data da STJ e encerrada até o domingo, dava 2 de 3 com o d.)
  igual("aderência: 3 semanas já fechadas que começam no período; das 2 programadas nelas, as 2 terminaram dentro da semana",
    [k.aderSem.semanas, k.programadas, k.cumpridas, k.aderencia], [3, 2, 2, 1]);
  igual("prevista vencida: 1 das 2 abertas da equipe", [k.nEquipe, k.nVencidas, k.vencida], [2, 1, 0.5]);
  // (25/11/2026, pedido do Mateus) o índice de preventiva saiu: as preventivas são sistemáticas e não entram nos Indicadores
  igual("programado 2 de 3 (sem as outras); cobertura 2 de 3; e sem índice de preventiva", [k.programado, k.cobertura, "preventiva" in k], [2 / 3, 2 / 3, false]);
  igual("espera de liberação: mediana 1 dia (só as liberadas no período)", [k.esperaLiberacao, k.nLiberadas], [1, 1]);
  igual("horas: 8 no período, 4 por OS que apontou; aberta depois do serviço: 1 de 4", [k.horas, k.horasPorOS, k.abertasDepois], [8, 4, 0.25]);
  const vazio = IND.indicadores([], { desde: "2026-10-13", ate: "2026-11-09", base: "2026-11-09" });
  igual("sem OS: nada vira divisão por zero", [vazio.ritmo, vazio.backlogSemanas, vazio.atendimento, vazio.tempoMediana, vazio.aderencia], [0, null, null, null, null]);
  igual("o domingo da semana", [IND.domingoDe("2026-11-09"), IND.domingoDe("2026-11-15")], ["2026-11-15", "2026-11-15"]);
  igual("o período anterior, do mesmo tamanho", IND.anterior({ desde: "2026-10-13", ate: "2026-11-09", base: "2026-11-09" }), { desde: "2026-09-15", ate: "2026-10-12", base: "2026-11-09" });
  // (21/12/2026) os pedaços de segunda a domingo, como os do painel: a semana do d (12/10) teve 1 programada, que terminou
  // depois dela (0%); a do c (19/10), 1 programada e terminada dentro (100%)
  const pb = IND.porBalde(OS, [{ de: "2026-10-12", ate: "2026-10-18" }, { de: "2026-10-19", ate: "2026-10-25" }], "2026-11-09");
  igual("por semana: o tempo para fechar e a aderência de cada uma", pb.map((b) => [b.fechadas, b.tempo, b.programadas, b.aderencia]), [[0, null, 1, 0], [2, 2.5, 1, 1]]);
  // (21/12/2026) a aderência do IND.indicadores e do IND.porBalde é a mesma da tela: a previsão da STL programa, a aberta
  // com o fim real lançado na semana conta como cumprida, a que já tinha terminado antes fica fora, e a semana congelada vale
  const OS2 = [
    { k: "p1", abertura: "2026-10-01", sit: "A", grupo: "I", prevs: ["2026-11-03"], fimReal: "2026-11-04" },   // só a previsão da STL; feita, sem encerrar
    { k: "p2", abertura: "2026-10-01", sit: "F", fim: "2026-11-12", grupo: "T", progEm: "2026-11-04" },           // terminou depois da semana
    { k: "p3", abertura: "2026-10-01", sit: "F", fim: "2026-10-30", grupo: "I", progEm: "2026-11-05" },           // já tinha terminado antes
    { k: "p4", abertura: "2026-10-01", sit: "A", grupo: "I", prevs: ["2026-11-06"] },                             // só a previsão; não feita
  ];
  const k2 = IND.indicadores(OS2, { desde: "2026-11-02", ate: "2026-11-08", base: "2026-11-16" });
  igual("a previsão da STL programa e a feita sem encerrar conta: 1 de 3 (a que já tinha terminado antes fica fora; a conta antiga dava 1 de 2)",
    [k2.aderSem.semanas, k2.programadas, k2.cumpridas, k2.aderencia], [1, 3, 1, 1 / 3]);
  igual("e o IND.porBalde dá o mesmo na semana", (({ programadas, cumpridas, aderencia }) => [programadas, cumpridas, aderencia])(
    IND.porBalde(OS2, [{ de: "2026-11-02", ate: "2026-11-08" }], "2026-11-16")[0]), [3, 1, 1 / 3]);
  const ic5 = IND.indiceCongelado({ "2026-11-02": { base: "2026-11-06", c: [["p5", "2026-11-04"]], s: [] } });
  const OS5 = [{ k: "p5", abertura: "2026-10-01", sit: "F", fim: "2026-11-05", grupo: "I", progEm: "2026-11-10" }];
  igual("com a semana congelada, a OS reprogramada depois (hoje para 10/11) conta na semana em que estava: 1 de 1; sem ela, fica fora",
    [IND.indicadores(OS5, { desde: "2026-11-02", ate: "2026-11-08", base: "2026-11-16", ic: ic5 }).aderencia,
      IND.porBalde(OS5, [{ de: "2026-11-02", ate: "2026-11-08" }], "2026-11-16", ic5)[0].aderencia,
      IND.indicadores(OS5, { desde: "2026-11-02", ate: "2026-11-08", base: "2026-11-16" }).programadas], [1, 1, 0]);
  igual("a semana que ainda não acabou (o domingo depois do export) não entra", IND.aderenciaDasSemanas(OS2, { de: "2026-11-02", ate: "2026-11-08", base: "2026-11-08" }).semanas, 0);
  // programadas × finalizadas: [programadas, fechadas no período, fechadas depois, abertas, finalizadas, da programação, de fora]
  const pf = (p) => { const x = IND.progFin(OS, p); return [x.n, x.prazo, x.depois, x.ab, x.fin, x.finProg, x.finFora]; };
  igual("programadas × finalizadas, outubro: 2 programadas, as 2 fechadas nele; 3 finalizadas, 1 de fora da programação",
    pf({ de: "2026-10-01", ate: "2026-10-31" }), [2, 2, 0, 0, 3, 2, 1]);
  igual("semana de 13/10: 1 programada, fechada depois (30/10); nada finalizado nela", pf({ de: "2026-10-13", ate: "2026-10-19" }), [1, 0, 1, 0, 0, 0, 0]);
  igual("semana de 20/10: a programada fechou nela; a sem data programada conta como de fora", pf({ de: "2026-10-20", ate: "2026-10-26" }), [1, 1, 0, 0, 2, 1, 1]);
  igual("semana de 09/11: 1 programada, ainda aberta", pf({ de: "2026-11-09", ate: "2026-11-15" }), [1, 0, 0, 1, 0, 0, 0]);
  igual("com fechAte (a semana cortada pelo mês), fechar até ele ainda conta no período", pf({ de: "2026-10-14", ate: "2026-10-14", fechAte: "2026-10-30" }), [1, 1, 0, 0, 0, 0, 0]);
  const mvOS = IND.movimento(OS, { de: "2026-10-13", ate: "2026-11-30", base: "2026-11-09" });
  igual("movimento com as mesmas OS: 3 no começo, 4 entraram, 4 saíram (1 antiga, 3 do período), 3 no fim — e a conta fecha",
    [mvOS.inicial, mvOS.entradas, mvOS.saidas, mvOS.saidasAntigas, mvOS.saidasNovas, mvOS.final, mvOS.diferenca], [3, 4, 4, 1, 3, 3, 0]);
}

// ── a regra única da carteira (11/11/2026): os cenários pedidos pelo Mateus ──────────────────────────
titulo("os/indicadores.js — entrada pela abertura, saída pelo fim, e a conta que fecha");
{
  const IND = await import("../js/os/indicadores.js");
  const base = "2026-11-11", semana = { de: "2026-11-09", ate: "2026-11-15", base };   // semana 46, dados até 11/11
  const cen = [
    { id: "aberta e encerrada no período", abertura: "2026-11-09", sit: "F", fim: "2026-11-10" },
    { id: "antiga encerrada no período", abertura: "2026-10-20", sit: "F", fim: "2026-11-10" },
    { id: "aberta no período e pendente", abertura: "2026-11-10", sit: "A" },
    { id: "antiga que segue pendente", abertura: "2026-09-01", sit: "P" },
    { id: "lançada depois do serviço", abertura: "2026-11-10", sit: "F", fim: "2026-11-05" },
    { id: "encerrada antes do período", abertura: "2026-10-01", sit: "F", fim: "2026-11-02" },
    { id: "sem data de abertura", abertura: "", sit: "A" },
    { id: "encerrada sem data de fim", abertura: "2026-10-01", sit: "F", fim: "" },
  ];
  const mv = IND.movimento(cen, semana);
  igual("backlog inicial: as que estavam em aberto em 08/11 (a antiga encerrada agora e a antiga pendente)", [mv.vespera, mv.inicial], ["2026-11-08", 2]);
  igual("entradas pela abertura: a aberta e encerrada, a aberta e pendente e a lançada depois", mv.entradas, 3);
  igual("saídas pelo fim: 1 antiga e 2 do próprio período (uma delas lançada depois do serviço)", [mv.saidas, mv.saidasAntigas, mv.saidasNovas, mv.lancadasDepois], [3, 1, 2, 1]);
  igual("backlog final em 11/11 (a data do export): a antiga pendente e a nova pendente", [mv.ate, mv.final, mv.antigasAbertas, mv.novasAbertas], ["2026-11-11", 2, 1, 1]);
  igual("a conferência: 2 + 3 − 3 = 2, diferença zero; variação 0", [mv.esperado, mv.diferenca, mv.variacao], [2, 0, 0]);
  igual("sem data de abertura e encerrada sem data de fim ficam de fora, contadas à parte", [mv.semAbertura, mv.semFim], [1, 1]);
  ok("a OS lançada depois sai no dia em que entrou", IND.saidaDe(cen[4]) === "2026-11-10" && IND.saidaDe(cen[0]) === "2026-11-10" && IND.saidaDe(cen[2]) === "");
  ok("em aberto num dia: a antiga encerrada estava em aberto em 09/11 e não em 10/11", IND.emAberto(cen[1], "2026-11-09") && !IND.emAberto(cen[1], "2026-11-10"));
  // o caso do Avanço (11/11): 73 baixadas do backlog inicial e 73 abertas, mas 28 delas já encerradas — saíram 101
  const caso = [];
  for (let i = 0; i < 1237; i++) caso.push({ abertura: "2026-10-01", sit: i < 73 ? "F" : "A", fim: i < 73 ? "2026-11-10" : "" });
  for (let i = 0; i < 73; i++) caso.push({ abertura: "2026-11-10", sit: i < 28 ? "F" : "A", fim: i < 28 ? "2026-11-10" : "" });
  const mc = IND.movimento(caso, semana);
  igual("o caso do Avanço: 1.237 + 73 − (73 antigas + 28 do período) = 1.209, e a conta fecha",
    [mc.inicial, mc.entradas, mc.saidasAntigas, mc.saidasNovas, mc.saidas, mc.final, mc.diferenca], [1237, 73, 73, 28, 101, 1209, 0]);
  igual("programadas: as executadas contam o fim real da manutenção, também das ainda abertas",
    (({ n, exec, execAbertas, ab }) => [n, exec, execAbertas, ab])(IND.progFin([{ progEm: "2026-11-10", sit: "A", fimReal: "2026-11-10", abertura: "2026-11-01" },
      { progEm: "2026-11-10", sit: "A", abertura: "2026-11-01" }, { progEm: "2026-11-11", sit: "F", fim: "2026-11-11", abertura: "2026-11-01" }], semana)), [3, 2, 1, 2]);
  // (19/11/2026) executada é a que terminou dentro do período; a que já tinha terminado antes dele fica fora da conta
  const pA = IND.progFin([
    { progEm: "2026-11-10", sit: "F", fim: "2026-11-05", abertura: "2026-11-01", grupo: "I" },       // encerrada antes da semana: fora
    { progEm: "2026-11-10", sit: "A", fimReal: "2026-11-06", abertura: "2026-11-01", grupo: "I" },   // feita antes, sem encerrar: fora
    { progEm: "2026-11-10", sit: "F", fim: "2026-11-12", abertura: "2026-11-01", grupo: "I" },       // encerrada na semana
    { progEm: "2026-11-10", sit: "A", fimReal: "2026-11-13", abertura: "2026-11-01", grupo: "T" },   // feita na semana, sem encerrar
    { progEm: "2026-11-11", sit: "F", fim: "2026-11-18", abertura: "2026-11-01", grupo: "I" },       // encerrada depois
    { progEm: "2026-11-11", sit: "A", fimReal: "2026-11-17", abertura: "2026-11-01", grupo: "I" },   // feita depois, sem encerrar
    { progEm: "2026-11-12", sit: "A", abertura: "2026-11-01", grupo: "I" },                           // não feita
    { progEm: "2026-11-12", sit: "F", fim: "2026-11-02", abertura: "2026-11-11", grupo: "I" },       // lançada depois do serviço: sai no dia em que entrou
  ], { de: "2026-11-09", ate: "2026-11-15" });
  igual("executadas só as que terminaram dentro da semana (3 de 6); as 2 que já tinham terminado antes ficam fora da conta",
    [pA.antes, pA.n, pA.exec, pA.prazo, pA.execAbertas, pA.depois, pA.ab, pA.fin, pA.finProg], [2, 6, 3, 2, 1, 1, 3, 2, 2]);
  // (19/11/2026) programada é a com a data da STJ (P. In. Man.) ou uma previsão (PLAN) da STL no período, e executante
  const naSTL = { progEm: "2026-11-02", prevs: ["2026-11-12"], sit: "A", abertura: "2026-11-02", grupo: "I" };
  ok("programadaEntre: pela P. In. Man. ou por uma previsão da STL; fora das duas, não",
    IND.programadaEntre(naSTL, "2026-11-09", "2026-11-15") && IND.programadaEntre({ progEm: "2026-11-10" }, "2026-11-09", "2026-11-15") &&
    !IND.programadaEntre({ progEm: "2026-11-02", prevs: ["2026-11-20"] }, "2026-11-09", "2026-11-15") && !IND.programadaEntre({}, "2026-11-09", "2026-11-15"));
  // (02/12/2026, pedido do Mateus) a data no dia da abertura não é programação — é a que o Protheus põe sozinho quando
  // ninguém escolhe o dia, na P. In. Man. e na previsão da STL —, da semana de 23/11/2026 em diante; antes dela, a
  // programação não marcava a data no calendário, e a conta fica a de antes
  const naAbertura = { progEm: "2026-11-24", prevs: ["2026-11-24"], sit: "F", fim: "2026-11-25", abertura: "2026-11-24", grupo: "I" };
  igual("de 23/11 em diante, a data no dia da abertura não programa: nem a P. In. Man. nem a previsão da STL; outra previsão, sim",
    [IND.progEmReal(naAbertura), IND.datasProgramadas(naAbertura), IND.programadaEntre(naAbertura, "2026-11-23", "2026-11-29"), IND.contaComoProgramada(naAbertura),
      IND.datasProgramadas({ ...naAbertura, prevs: ["2026-11-24", "2026-11-26"] }), IND.progEmReal({ progEm: "2026-11-26", abertura: "2026-11-24" })],
    ["", [], false, false, ["2026-11-26"], "2026-11-26"]);
  const antesDoCorte = { ...naAbertura, progEm: "2026-11-10", prevs: ["2026-11-10"], fim: "2026-11-11", abertura: "2026-11-10" };
  igual("antes de 23/11 a data no dia da abertura ainda programa (a conta de antes)",
    [IND.ABERTURA_NAO_PROGRAMA_DESDE, IND.progEmReal(antesDoCorte), IND.programadaEntre(antesDoCorte, "2026-11-09", "2026-11-15"), IND.contaComoProgramada(antesDoCorte),
      IND.dataProgramaOS("2026-11-22", "2026-11-22"), IND.dataProgramaOS("2026-11-23", "2026-11-23")],
    ["2026-11-23", "2026-11-10", true, true, true, false]);
  const pAb = IND.progFin([naAbertura, { ...naAbertura, progEm: "2026-11-25", prevs: [] }, { ...naAbertura, grupo: "S", sit: "A", fim: "" }], { de: "2026-11-23", ate: "2026-11-29" });
  igual("na conta da semana de 23/11: a aberta e feita sem data escolhida é extra programação; com a data no dia seguinte, programada e executada; sem executante e só com a data da abertura, nem entra como 'sem executante'",
    [pAb.n, pAb.exec, pAb.fin, pAb.finProg, pAb.finFora, pAb.semExec], [1, 1, 2, 1, 1, 0]);
  const linhaAb = (dia) => ({ os: [["8", "010101", "F-TESTE", 0, "trocar", dia, "A", "", "C", "N", 0, "", "", "", "", "", "", "N", "", dia, "", "", ""]], exec: { Ana: [[0, 0, 4, dia, ""]] } });
  igual("e no plano da cópia: a P. In. Man. e a previsão no dia da abertura não põem a OS no plano de 23/11 em diante; antes, põem",
    [IND.planoDaCopia(linhaAb("2026-11-24"), { de: "2026-11-23", ate: "2026-11-29" }).length, IND.planoDaCopia(linhaAb("2026-11-10"), { de: "2026-11-09", ate: "2026-11-15" }).length], [0, 1]);
  const prog3 = { progEm: "2026-11-24", prevs: ["2026-11-24", "2026-12-01", "2026-11-26"], abertura: "2026-11-24" };
  igual("a data que a lista mostra: a da STJ ou, sem ela, a primeira previsão da STL (marcada); no período, a de dentro dele",
    [IND.dataProgramadaDe(prog3), IND.dataProgramadaDe(prog3, { de: "2026-11-30", ate: "2026-12-06" }), IND.dataProgramadaDe({ ...prog3, progEm: "2026-11-27" }),
      IND.dataProgramadaDe({ ...prog3, progEm: "2026-11-27" }, { de: "2026-11-30", ate: "2026-12-06" }), IND.dataProgramadaDe({ progEm: "2026-11-24", abertura: "2026-11-24" })],
    [{ data: "2026-11-26", daSTL: true }, { data: "2026-12-01", daSTL: true }, { data: "2026-11-27", daSTL: false }, { data: "2026-12-01", daSTL: true }, { data: "", daSTL: false }]);
  // (29/12/2026, escolha do Mateus) a data no dia da abertura conta na OS da categoria Programada — quem abre a OS como
  // Programada para o próprio dia programou; a Emergencial aberta e feita no dia continua extra programação
  const noDia = { progEm: "2026-12-29", prevs: ["2026-12-29"], abertura: "2026-12-29", liberada: "2026-12-29", sit: "F", fim: "2026-12-29", grupo: "I" };
  igual("de 29/12: no dia da abertura, a Programada conta (P. In. Man. e previsão); a Emergencial, a sem categoria e a sem executante, não",
    [IND.datasProgramadas({ ...noDia, classe: "P" }), IND.contaComoProgramada({ ...noDia, classe: "P" }), IND.datasProgramadas({ ...noDia, classe: "N" }),
      IND.contaComoProgramada({ ...noDia, classe: "N" }), IND.datasProgramadas({ ...noDia, classe: "S" }), IND.contaComoProgramada({ ...noDia, classe: "P", grupo: "S" }),
      IND.dataProgramaOS("2026-12-29", "2026-12-29", "P"), IND.dataProgramaOS("2026-12-29", "2026-12-29", "N")],
    [["2026-12-29", "2026-12-29"], true, [], false, [], false, true, false]);
  const pDia = IND.progFin([{ ...noDia, classe: "P" }, { ...noDia, classe: "N" }], { de: "2026-12-28", ate: "2027-01-03" });
  igual("na semana: a Programada aberta e feita no dia é programada e executada; a Emergencial, extra programação",
    [pDia.n, pDia.exec, pDia.fin, pDia.finProg, pDia.finFora], [1, 1, 2, 1, 1]);
  // (29/12/2026) a abertura da regra: o Protheus muda a Dt. Original quando a OS programada é reprogramada ou encerrada (põe
  // nela a data programada de antes) — a liberação não muda, e liberada antes da Dt. Original é a Dt. Original mudada
  const feitaNoDia = { abertura: "2026-12-23", liberada: "2026-12-15", progEm: "2026-12-23", prevs: ["2026-12-23"], sit: "F", fim: "2026-12-23", classe: "N", grupo: "I" };
  igual("aberturaDaRegra: a liberação, se veio antes da Dt. Original; senão, a Dt. Original (sem liberação também)",
    [IND.aberturaDaRegra(feitaNoDia), IND.aberturaDaRegra({ abertura: "2026-12-23", liberada: "2026-12-23" }), IND.aberturaDaRegra({ abertura: "2026-12-10", liberada: "2026-12-12" }),
      IND.aberturaDaRegra({ abertura: "2026-12-10" }), IND.aberturaDaRegra({})], ["2026-12-15", "2026-12-23", "2026-12-10", "2026-12-10", ""]);
  const pMud = IND.progFin([feitaNoDia, { ...feitaNoDia, liberada: "2026-12-23" }], { de: "2026-12-21", ate: "2026-12-27" });
  igual("a OS programada e feita no dia, com a Dt. Original mudada ao encerrar, continua programada e executada; aberta e feita no dia, extra programação",
    [IND.datasProgramadas(feitaNoDia), pMud.n, pMud.exec, pMud.finProg, pMud.finFora], [["2026-12-23", "2026-12-23"], 1, 1, 1, 1]);
  // e o outro lado: nessas OS o dia da liberação faz o papel do dia da abertura — a data nele deixa de contar (fora da
  // categoria Programada), como a regra de 02/12 manda para o dia da abertura
  igual("com a Dt. Original mudada, a data no dia da liberação não programa (a não ser na Programada); as outras, sim",
    [IND.datasProgramadas({ ...feitaNoDia, progEm: "2026-12-28", prevs: ["2026-12-15", "2026-12-23"] }),
      IND.datasProgramadas({ ...feitaNoDia, classe: "P", progEm: "2026-12-28", prevs: ["2026-12-15"] })],
    [["2026-12-28", "2026-12-23"], ["2026-12-28", "2026-12-15"]]);
  const linhaR = (os, ab, cat, lib, sit = "A", fim = "") => [os, "010101", "F-TESTE", 0, "trocar", ab, sit, fim, "C", "N", cat, lib, "", "", "", "", "", "N", "", ab, "", "", ""];
  const Dregra = { classe: ["P", "N"], os: [linhaR("11", "2026-12-29", 0, "2026-12-29"), linhaR("12", "2026-12-29", 1, "2026-12-29"), linhaR("13", "2026-12-30", 1, "2026-12-22", "F", "2026-12-30")],
    exec: { Ana: [[0, 0, 4, "2026-12-29", ""], [1, 0, 4, "2026-12-29", ""], [2, 0, 4, "2026-12-30", ""]] } };
  igual("no plano da cópia, a mesma regra: entram a Programada no dia da abertura e a com a Dt. Original mudada; a Emergencial aberta no dia, não",
    IND.planoDaCopia(Dregra, { de: "2026-12-28", ate: "2027-01-03" }).map((p) => [p.os, p.progEm]), [["11", "2026-12-29"], ["13", "2026-12-30"]]);
  // (29/12/2026) para conferir: a encerrada que conta como programada só pela data do serviço (o Protheus põe a data do
  // serviço na P. In. Man. ao encerrar), fora da categoria Programada — só a lista da Auditoria, nenhum número muda
  const sem52 = { de: "2026-12-21", ate: "2026-12-27" };
  const peloServ = { k: "s1", abertura: "2026-12-21", liberada: "2026-12-21", progEm: "2026-12-22", prevs: [], inicioMan: "2026-12-22", fim: "2026-12-22", sit: "F", classe: "N", grupo: "I" };
  const icServ = IND.indiceCongelado({ "2026-12-21": { base: "2026-12-26", c: [["s1", "2026-12-22"], ["s2", "2026-12-24"]], s: [] } });
  igual("programada só pelo dia do serviço: a Emergencial encerrada com a P. In. Man. no dia do serviço, sim; a Programada, a com outra data (STL), a aberta, a congelada com outra data e a fora da congelada, não",
    [IND.programadaPeloServico(peloServ, sem52.de, sem52.ate), IND.programadaPeloServico({ ...peloServ, classe: "P" }, sem52.de, sem52.ate),
      IND.programadaPeloServico({ ...peloServ, prevs: ["2026-12-23"] }, sem52.de, sem52.ate), IND.programadaPeloServico({ ...peloServ, sit: "A" }, sem52.de, sem52.ate),
      IND.programadaPeloServico(peloServ, sem52.de, sem52.ate, icServ), IND.programadaPeloServico({ ...peloServ, k: "s2" }, sem52.de, sem52.ate, icServ),
      IND.programadaPeloServico({ ...peloServ, k: "s3" }, sem52.de, sem52.ate, icServ)],
    [true, false, false, false, true, false, false]);
  const pSTL = IND.progFin([naSTL, { ...naSTL, prevs: [], grupo: "S" }, { progEm: "2026-11-02", prevs: ["2026-11-13"], sit: "F", fim: "2026-11-13", abertura: "2026-11-02", grupo: "T" }],
    { de: "2026-11-09", ate: "2026-11-15" });
  igual("a OS que só a STL põe na semana conta como programada (e a executada nela, como executada); sem data na semana, não entra",
    [pSTL.n, pSTL.exec, pSTL.semExec], [2, 1, 0]);
  const Dstl = { os: [[ "7", "010101", "F-TESTE", 0, "trocar", "2026-11-02", "A", "", "C", "N", 0, "", "", "", "", "", "", "N", "", "2026-11-02", "", "", ""]],
    exec: { Ana: [[0, 0, 4, "2026-11-11", ""]] } };
  igual("no plano da cópia também: a P. In. Man. fora da semana e a previsão da STL dentro — entra, pela data da STL",
    IND.planoDaCopia(Dstl, { de: "2026-11-09", ate: "2026-11-15" }).map((p) => [p.os, p.progEm]), [["7", "2026-11-11"]]);
  igual("abreDepois: a aberta com a abertura depois da data do export (fica fora do backlog do dia); a de hoje, a encerrada e a sem data, não",
    [{ sit: "A", abertura: "2026-11-25" }, { sit: "A", abertura: "2026-11-24" }, { sit: "F", abertura: "2026-11-25", fim: "2026-11-26" }, { sit: "P", abertura: "" }]
      .map((o) => IND.abreDepois(o, "2026-11-24")), [true, false, false, false]);
  {
    // abertas no Protheus com a abertura depois do export (dado inventado): abertas agora, mas o backlog do dia não as conta
    const l = [{ sit: "A", abertura: "2026-11-10" }, { sit: "A", abertura: "2026-11-25" }, { sit: "A", abertura: "2026-11-25" }];
    const mv = IND.movimento(l, { de: "2026-11-23", ate: "2026-11-29", base: "2026-11-24" });
    igual("as abertas com a abertura depois do export: 3 abertas agora, 1 no backlog do dia, e a conta fecha",
      [l.filter((o) => o.sit !== "F").length, mv.final, l.filter((o) => IND.abreDepois(o, "2026-11-24")).length, mv.diferenca], [3, 1, 2, 0]);
  }
  ok("terminouEm: a encerrada pela saída (nunca antes da abertura); a aberta pelo fim real; sem nenhum, vazio",
    IND.terminouEm({ sit: "F", fim: "2026-11-02", abertura: "2026-11-11" }) === "2026-11-11" && IND.terminouEm({ sit: "A", fimReal: "2026-11-06" }) === "2026-11-06" &&
    IND.terminouEm({ sit: "P" }) === "");

  // duas atualizações do Protheus: [OS, filial, frota, equipamento, serviço, abertura, situação, fim]
  const L = (os, ab, sit, fim = "") => [os, "010101", "F-1", 0, "SERVICO", ab, sit, fim];
  const A = { base: "2026-11-10", os: [L("1", "2026-10-01", "A"), L("2", "2026-09-01", "A"), L("3", "2026-10-05", "F", "2026-11-05"), L("4", "2026-10-03", "P"),
    L("5", "2026-10-04", "A"), L("9", "2026-10-01", "A"), L("10", "2026-10-02", "A")] };
  const B = { base: "2026-11-11", canceladas: [["2", "010101", "F-1", "2026-09-01"]],
    os: [L("1", "2026-10-01", "F", "2026-11-11"), L("3", "2026-10-05", "P"), L("4", "2026-10-03", "A"), L("6", "2026-11-11", "A"), L("7", "2026-10-15", "A"),
      L("8", "2026-11-01", "F", "2026-11-03"), L("9", "2026-10-01", "F", "2026-11-09"), L("10", "2026-10-02", "F", "2026-11-10")] };
  const c = IND.compararAtualizacoes(A, B);
  igual("entre duas atualizações: 6 em aberto antes, 4 depois", [c.backlogA, c.backlogB, c.variacao], [6, 4, -2]);
  igual("encerradas (1, 9, 10), cancelada (2, que veio como cancelada), reaberta (3), sumiu (5, sem dizer por quê)",
    [c.encerradas.map((o) => o.os), c.canceladas.map((o) => o.os), c.reabertas.map((o) => o.os), c.sumiram.map((o) => o.os)], [["1", "9", "10"], ["2"], ["3"], ["5"]]);
  igual("a que aparece nas duas conta uma vez (4: só mudou de aguardando para liberada); novas: 6 e 7 (7 com abertura de antes); 8 entrou já encerrada",
    [c.liberadas.map((o) => o.os), c.novas.map((o) => o.os), c.novasAntigas.map((o) => o.os), c.novasEncerradas.map((o) => o.os)], [["4"], ["6", "7"], ["7"], ["8"]]);
  igual("a conciliação: 6 + 2 novas + 1 reaberta − 3 encerradas − 1 cancelada − 1 que sumiu = 4", [c.esperado, c.diferenca], [4, 0]);
  const rr = IND.registradoReconstruido(A, B);
  igual("o backlog de 10/11: registrado 6 na atualização de 10/11, refeito 4 com a de 11/11", [rr.registrado, rr.reconstruido, rr.diferenca], [6, 4, -2]);
  igual("o porquê, OS por OS: encerrada no próprio dia (10), encerrada com fim de antes (9), sumiram (2 e 5); entraram a reaberta (3) e a incluída com abertura antiga (7)",
    [rr.encerradasNoDia.map((o) => o.os), rr.encerradasAntes.map((o) => o.os), rr.sumiram.map((o) => o.os).sort(), rr.reabertas.map((o) => o.os), rr.incluidasAntes.map((o) => o.os)],
    [["10"], ["9"], ["2", "5"], ["3"], ["7"]]);
  igual("e a soma fecha: 6 − 4 + 2 = 4", [rr.registrado - rr.saiu + rr.entrou], [rr.reconstruido]);
  // (21/12/2026, a etapa 2 da auditoria) a Dt. Original de cópia em cópia: a linha inteira (23 colunas: a P. In. Man. na
  // 19 e quem abriu na 20, que a conta não lê); a cópia velha (C0) vem sem a P. In. Man., como as de antes dela
  {
    const Lc = (os, ab, sit, fim = "", prog = "", tipo = "C") => { const a = [os, "010101", "F-1", 0, "SERVICO", ab, sit, fim, tipo];
      while (a.length < 23) a.push(""); a[19] = prog; a[20] = "ABRIU-TESTE"; return a; };
    const C0 = { base: "2026-10-28", os: [["3", "010101", "F-1", 0, "SERVICO", "2026-09-08", "F", "2026-09-15"]] };
    const C1 = { base: "2026-11-01", os: [Lc("1", "2026-10-01", "A", "", "2026-10-20"), Lc("2", "2026-10-05", "A", "", "2026-10-05"), Lc("3", "2026-09-10", "F", "2026-09-15"),
      Lc("4", "2026-10-10", "P"), Lc("5", "2026-08-01", "A", "", "2026-08-01"), Lc("7", "2026-10-01", "A", "", "", "P")] };
    const C2 = { base: "2026-11-05", os: [Lc("1", "2026-10-20", "F", "2026-11-04"), Lc("2", "2026-10-07", "A", "", "2026-10-07"), Lc("3", "2026-09-12", "F", "2026-09-15"),
      Lc("4", "2026-10-10", "P"), Lc("7", "2026-10-09", "A", "", "", "P"), Lc("8", "2026-10-01", "A", "", "2026-10-30"), Lc("10", "2026-08-05", "A", "", "2026-08-20")] };
    const C3 = { base: "2026-11-10", os: [Lc("1", "2026-10-20", "F", "2026-11-04"), Lc("2", "2026-10-01", "A", "", "2026-10-01"), Lc("3", "2026-09-12", "F", "2026-09-15"),
      Lc("4", "2026-10-10", "P"), Lc("5", "2026-08-03", "A"), Lc("6", "2026-11-08", "A"), Lc("8", "2026-10-30", "F", "2026-10-15"), Lc("9", "2026-10-20", "F", "2026-10-10"),
      Lc("10", "2026-08-20", "A", "", "2026-08-20")] };
    const ret1 = IND.retratoDaAbertura(C1);
    ok("o retrato da Dt. Original: só as corretivas (a preventiva 7 fica fora) e nada da coluna de quem abriu",
      ret1.size === 5 && !ret1.has(IND.chaveOS("010101", "7")) && !JSON.stringify([...ret1.values()]).includes("ABRIU-TESTE") &&
      IND.retratoDaAbertura(C0).get(IND.chaveOS("010101", "3"))[2] === null);
    const copias = ["2026-10-28", "2026-11-01", "2026-11-05", "2026-11-07", "2026-11-10"], pac = { "2026-10-28": C0, "2026-11-01": { D: C1 }, "2026-11-05": { D: C2 }, "2026-11-10": C3 };
    const andou = [];
    const r = await IND.aberturasDasCopias(copias, async (d) => { if (!pac[d]) throw new Error("não abriu"); return pac[d]; }, { aoAndar: (i, n) => andou.push(`${i}/${n}`) });
    const m = (k) => IND.chaveOS("010101", k);
    igual("de cópia em cópia: 4 lidas (de 28/10 a 10/11), a de 07/11 não abriu e fica de fora; o andamento passa por todas",
      [r.lidas, r.falhas, r.desde, r.ate, andou.join(" "), r.visto], [4, 1, "2026-10-28", "2026-11-10", "1/5 2/5 3/5 4/5 5/5", null]);
    igual("as mudanças, contra a última vez em que a OS foi vista: a 3 (encerrada) duas vezes; a 1 e a 8 ao encerrar, a Dt. Original virando a P. In. Man. de antes; a 2 para depois e para antes; a 5 sumiu numa cópia e voltou mudada; a 10 reprogramada em aberto",
      r.mudancas,
      [[m("3"), "2026-09-08", "2026-09-10", "2026-11-01", "fechada", null],
        [m("1"), "2026-10-01", "2026-10-20", "2026-11-05", "encerrou", 1], [m("2"), "2026-10-05", "2026-10-07", "2026-11-05", "aberta", 0], [m("3"), "2026-09-10", "2026-09-12", "2026-11-05", "fechada", 0],
        [m("2"), "2026-10-07", "2026-10-01", "2026-11-10", "aberta", 0], [m("5"), "2026-08-01", "2026-08-03", "2026-11-10", "aberta", 0], [m("8"), "2026-10-01", "2026-10-30", "2026-11-10", "encerrou", 1],
        [m("10"), "2026-08-05", "2026-08-20", "2026-11-10", "aberta", 1]]);
    igual("a primeira Dt. Original vista e o dia da cópia (a preventiva não entra)", [r.primeira.get(m("3")), r.primeira.get(m("2")), r.primeira.get(m("6")), r.primeira.has(m("7"))],
      [["2026-09-08", "2026-10-28"], ["2026-10-05", "2026-11-01"], ["2026-11-08", "2026-11-10"], false]);
    // as OS de hoje (a cópia de 10/11), como o painel as monta: o `dias` das em aberto é a idade até o export
    const hojeL = [["1", "F", "2026-10-20", "2026-11-04"], ["2", "A", "2026-10-01", "", 40], ["3", "F", "2026-09-12", "2026-09-15"], ["4", "P", "2026-10-10", "", 31], ["5", "A", "2026-08-03", "", 99],
      ["6", "A", "2026-11-08", "", 2], ["8", "F", "2026-10-30", "2026-10-15"], ["9", "F", "2026-10-20", "2026-10-10"], ["10", "A", "2026-08-20", "", 82]]
      .map(([os, sit, abertura, fim, dias = null]) => ({ k: m(os), os, sit, abertura, fim, dias }));
    ok("a primeira Dt. Original da OS, se é diferente da de hoje", IND.primeiraAbertura(r, hojeL[1]) === "2026-10-05" && IND.primeiraAbertura(r, hojeL[3]) === "" &&
      IND.primeiraAbertura(null, hojeL[1]) === "");
    const x = IND.resumoDasAberturas(r, hojeL, { de: "2026-10-15", ate: "2026-10-31", base: "2026-11-10" });
    igual("o resumo: 6 OS, 8 mudanças (2 ao encerrar, 4 em aberto, 2 depois de encerrada); 7 para depois (mediana de 2 dias) e 1 para antes; 3 de 7 viraram a P. In. Man. de antes",
      [x.os.size, x.mudancas, x.encerrou, x.aberta, x.fechada, x.reabriu, x.depois, x.antes, x.diasDepois, x.virouProg, x.comProg], [6, 8, 2, 4, 2, 0, 7, 1, 2, 3, 7]);
    igual("hoje, com a Dt. Original diferente da primeira vista: 1, 2, 3, 5, 8 e 10 (a 4 não mudou; a 6 e a 9 só apareceram na última)",
      [...x.mexidas].sort(), ["1", "2", "3", "5", "8", "10"].map(m).sort());
    igual("o peso: 2 lançadas depois do serviço, 1 com a data mudada (a 8), e ela deixaria de ser; 3 em aberto mudadas; mais de 90 dias: 1 hoje, 2 com a primeira data (a 10 passa)",
      [x.lancDepois, x.lancDepoisMexidas.size, x.deixariam.size, x.abertasMexidas.size, x.mais90, x.mais90Primeira], [2, 1, 1, 3, 1, 2]);
    igual("as OS novas de 15/10 a 31/10 (pela Dt. Original de hoje): 3; com a primeira data vista, 2 eram de antes do período (a 1 e a 8)",
      [x.novas, [...x.novasDeAntes].sort()], [3, [m("1"), m("8")].sort()]);
    igual("com os filtros (só a 2 e a 4 na tela): só as mudanças delas contam", (({ os, mudancas }) => [os.size, mudancas])(IND.resumoDasAberturas(r, [hojeL[1], hojeL[3]], { de: "2026-10-15", ate: "2026-10-31", base: "2026-11-10" })), [1, 2]);
  }
  // a comparação com o período anterior: a semana nos mesmos dias, o mês nos mesmos dias (até o fim dele)
  const ant = (x) => (({ desde, ate }) => [desde, ate])(IND.anterior(x));
  igual("a semana de agora (até quarta, o dia do export) compara com segunda a quarta da semana anterior",
    ant({ desde: "2026-11-09", ate: "2026-11-15", base: "2026-11-11", unidade: "semana" }), ["2026-11-02", "2026-11-04"]);
  igual("o mês de agora (até o dia 11) compara com os 11 primeiros dias do mês anterior",
    ant({ desde: "2026-11-01", ate: "2026-11-30", base: "2026-11-11", unidade: "mes" }), ["2026-10-01", "2026-10-11"]);
  igual("março inteiro compara com fevereiro inteiro (o mês mais curto não passa do fim)",
    ant({ desde: "2026-03-01", ate: "2026-03-31", base: "2026-04-05", unidade: "mes" }), ["2026-02-01", "2026-02-28"]);
  igual("janeiro compara com dezembro do ano anterior", ant({ desde: "2026-01-01", ate: "2026-01-31", base: "2026-04-05", unidade: "mes" }), ["2025-12-01", "2025-12-31"]);
  igual("um período livre compara com o de mesmo tamanho logo antes", ant({ desde: "2026-11-02", ate: "2026-11-04", base: "2026-11-11" }), ["2026-10-30", "2026-11-01"]);
  igual("a conta OS por OS: nenhuma OS fica fora da soma", [mv.divergentes.length, mc.divergentes.length], [0, 0]);
  // sem executante não é programada (11/11/2026): a com data e sem ninguém na STL fica à parte; encerrada, é extra programação
  const pS = IND.progFin([{ progEm: "2026-11-10", sit: "A", abertura: "2026-11-01", grupo: "S" }, { progEm: "2026-11-10", sit: "F", fim: "2026-11-10", abertura: "2026-11-01", grupo: "S" },
    { progEm: "2026-11-10", sit: "A", abertura: "2026-11-01", grupo: "I" }, { progEm: "2026-11-11", sit: "A", abertura: "2026-11-01", grupo: "T" }], semana);
  igual("sem executante não conta como programada: 2 programadas (equipe e terceiro), 2 com data sem executante; a encerrada sem executante é extra programação",
    [pS.n, pS.semExec, pS.fin, pS.finProg, pS.finFora], [2, 2, 1, 0, 1]);
  const pbS = IND.porBalde([{ progEm: "2026-11-02", sit: "F", fim: "2026-11-03", grupo: "S", abertura: "2026-11-01" },
    { progEm: "2026-11-02", sit: "F", fim: "2026-11-03", grupo: "I", abertura: "2026-11-01" }], [{ de: "2026-11-02", ate: "2026-11-08" }], "2026-11-11");
  igual("e a aderência também: só a programada com executante entra", [pbS[0].programadas, pbS[0].cumpridas], [1, 1]);

  // (19/11/2026) a aderência pelo plano de segunda: a cópia que vale, o plano dela e o que aconteceu com ele
  const cop = [{ dia: "2026-11-13", hora: "09:51" }, { dia: "2026-11-16", hora: "16:57" }, { dia: "2026-11-16", hora: "09:49" }, { dia: "2026-11-18", hora: "13:25" }];
  igual("o plano da semana de 16/11 é a primeira cópia publicada na segunda (09:49), não a última", IND.copiaDaSemana(cop, "2026-11-16"), { copia: cop[2], quando: "segunda" });
  igual("sem cópia na segunda, vale a última da semana anterior", IND.copiaDaSemana([{ dia: "2026-11-13", hora: "09:51" }, { dia: "2026-11-13", hora: "14:35" }], "2026-11-16"),
    { copia: { dia: "2026-11-13", hora: "14:35" }, quando: "antes" });
  igual("sem nenhuma antes, a primeira da própria semana; e cópia velha (de 2 semanas antes) não vale como plano",
    [IND.copiaDaSemana([{ dia: "2026-11-11", hora: "10:32" }, { dia: "2026-11-12", hora: "08:44" }], "2026-11-09").copia.dia,
      IND.copiaDaSemana([{ dia: "2026-11-01", hora: "10:00" }], "2026-11-16")], ["2026-11-11", null]);
  // a cópia de segunda 16/11: [os, filial, frota, equip, serviço, abertura, sit, fim, tipo, terceiro STJ, cat, lib, obs, cod, cont, cc, início, terceiro STL, esp, programada, quem abriu, origem, fim real]
  const linhaCop = (os, { ab = "2026-11-01", sit = "A", fim = "", tipo = "C", tSTJ = "N", tSTL = "N", prog = "", fimReal = "" } = {}) =>
    [os, "010101", "F-TESTE", 0, "trocar", ab, sit, fim, tipo, tSTJ, 0, "", "", "", "", "", "", tSTL, "", prog, "", "", fimReal];
  const Dcop = { os: [linhaCop("1", { prog: "2026-11-17" }), linhaCop("2", { prog: "2026-11-18" }), linhaCop("3", { prog: "2026-11-18" }), linhaCop("4", { prog: "2026-11-19", tSTJ: "S" }),
    linhaCop("5", { prog: "2026-11-20" }), linhaCop("6", { prog: "2026-11-23" }), linhaCop("7", { prog: "2026-11-17", sit: "F", fim: "2026-11-13" }), linhaCop("8", { prog: "2026-11-16" }),
    linhaCop("9", { prog: "2026-11-17" }), linhaCop("10", { prog: "2026-11-17", tipo: "P" }), linhaCop("11", { prog: "2026-11-18" })],
    exec: { Ana: [[0, 2, 4, "2026-11-17", ""], [1, 0, 4, "2026-11-18", ""], [4, 0, 2, "", ""], [5, 0, 1, "", ""], [6, 1, 1, "", ""], [7, 0, 1, "", ""], [8, 0, 1, "", ""], [9, 0, 1, "", ""], [10, 0, 1, "", ""]] } };
  const plano = IND.planoDaCopia(Dcop, { de: "2026-11-16", ate: "2026-11-22" });
  igual("o plano: data programada na semana e executante (a 3 não tem ninguém; a 4 é terceirizada na STJ); fora a da semana seguinte (6) e a que já tinha terminado (7)",
    plano.map((p) => p.os + p.tipo), ["1C", "2C", "4C", "5C", "8C", "9C", "10P", "11C"]);
  igual("e, à parte, as com a data na semana e ninguém na STL na cópia (fora do plano por falta de executante): a 3",
    IND.semExecutanteDaCopia(Dcop, { de: "2026-11-16", ate: "2026-11-22" }).map((p) => p.os + p.tipo), ["3C"]);
  // (19/11/2026) o plano guardado na publicação: o mesmo do planoDaCopia, curto, e a poda do índice
  igual("a segunda-feira de um dia", [IND.segundaDe("2026-11-16"), IND.segundaDe("2026-11-19"), IND.segundaDe("2026-11-22")], ["2026-11-16", "2026-11-16", "2026-11-16"]);
  const pgd = IND.planosDaCopia(Dcop, "2026-11-18");
  igual("os planos guardados de uma cópia de quarta 18/11: o da semana dela (16/11) e o da seguinte (23/11)", Object.keys(pgd), ["2026-11-16", "2026-11-23"]);
  igual("e o guardado volta igual ao plano da cópia (chave, frota e tipo)", IND.planoGuardado(pgd["2026-11-16"]), plano.map(({ k, frota, tipo }) => ({ k, frota, tipo })));
  igual("o da semana seguinte: a 6, programada para 23/11", IND.planoGuardado(pgd["2026-11-23"]).map((p) => p.k), ["10101|6"]);
  const Lv = (id, quando, extra = {}) => ({ id, tipo: "atualização", base: quando.slice(0, 10), publicado_em: quando, ...extra });
  const dois = (seg, prox) => ({ [seg]: [["1|1", "F-TESTE", "C"]], [prox]: [["1|2", "F-TESTE", "C"]] });
  const idxP = [{ base: "2026-11-10", gerado_em: "2026-11-10T12:00:00.000Z", total: 3 },
    Lv("a", "2026-11-16T12:00:00.000Z", { planos: dois("2026-11-16", "2026-11-23") }), Lv("b", "2026-11-18T12:00:00.000Z", { planos: dois("2026-11-16", "2026-11-23") }),
    Lv("c", "2026-11-20T12:00:00.000Z", { planos: dois("2026-11-16", "2026-11-23") }), Lv("v", "2026-11-21T12:00:00.000Z", { tipo: "volta", de: "a" })];
  const podado = IND.podarPlanos(idxP);
  igual("a poda: o plano da semana fica só na primeira cópia dela (a), o da seguinte só na última (c); a do meio e a volta ficam sem",
    podado.map((l) => (l.planos ? Object.keys(l.planos).join("+") : "—")), ["—", "2026-11-16", "—", "2026-11-23", "—"]);
  ok("e o resto da linha fica como estava (a linha antiga, sem id, nem é tocada)", podado[2].id === "b" && podado[2].base === "2026-11-18" && !("planos" in podado[2]) && podado[0] === idxP[0]);
  igual("a única cópia da semana é a primeira e a última: guarda os dois", Object.keys(IND.podarPlanos([Lv("x", "2026-11-25T12:00:00.000Z", { planos: dois("2026-11-23", "2026-11-30") })])[0].planos),
    ["2026-11-23", "2026-11-30"]);
  // hoje (export de 23/11, a semana acabou): o que aconteceu com cada uma
  const hoje = new Map([
    ["10101|1", { sit: "F", abertura: "2026-11-01", fim: "2026-11-18", tipo: "Corretiva", progEm: "2026-11-17", grupo: "I" }],      // cumprida
    ["10101|2", { sit: "F", abertura: "2026-11-01", fim: "2026-11-24", tipo: "Corretiva", progEm: "2026-11-18", grupo: "I" }],      // depois do domingo
    ["10101|4", { sit: "A", abertura: "2026-11-01", fimReal: "2026-11-20", tipo: "Corretiva", progEm: "2026-11-19", grupo: "T" }], // fim real na semana: cumprida
    ["10101|5", { sit: "A", abertura: "2026-11-01", tipo: "Corretiva", progEm: "2026-11-27", grupo: "I" }],                       // não feita, remarcada
    ["10101|8", { sit: "A", abertura: "2026-11-01", tipo: "Corretiva", progEm: "2026-11-16", grupo: "I" }],                       // não feita
    ["10101|9", { sit: "F", abertura: "2026-11-01", fim: "2026-11-12", tipo: "Corretiva", progEm: "2026-11-17", grupo: "I" }],      // o fim lançado depois, de antes da semana
    ["10101|10", { sit: "F", abertura: "2026-11-01", fim: "2026-11-21", tipo: "Preventiva", progEm: "2026-11-17", grupo: "I" }],    // preventiva cumprida
    // aberta na semana: incluída, feita (a data no dia da abertura, antes de 23/11/2026, ainda programa)
    ["10101|12", { sit: "F", abertura: "2026-11-18", fim: "2026-11-19", tipo: "Corretiva", progEm: "2026-11-18", grupo: "I" }],
    ["10101|13", { sit: "A", abertura: "2026-11-02", tipo: "Corretiva", progEm: "2026-11-20", grupo: "I" }],                      // ganhou a data na semana: incluída
    ["10101|14", { sit: "A", abertura: "2026-11-02", tipo: "Corretiva", progEm: "2026-11-20", grupo: "S" }],                      // sem executante: nem incluída
  ]);
  const adC = IND.aderenciaDoPlano(plano, hoje, { de: "2026-11-16", ate: "2026-11-22", base: "2026-11-23", canceladas: new Set(["10101|11"]), tipo: "C" });
  igual("corretivas: 7 no plano; 1 cancelada depois e 1 com o fim de antes da semana ficam fora da conta; das 5, 2 cumpridas (uma pelo fim real), 1 depois, 2 não feitas (1 remarcada)",
    [adC.plano, adC.canceladas, adC.antes, adC.conta, adC.cumpridas, adC.depois, adC.naoFeitas, adC.remarcadas, adC.pendentes], [7, 1, 1, 5, 2, 1, 2, 1, 0]);
  igual("e a aderência é 2 de 5; incluídas na semana: 2 (uma já feita) — a sem executante não entra", [adC.aderencia, adC.incluidas, adC.incluidasFeitas], [0.4, 2, 1]);
  const adP = IND.aderenciaDoPlano(plano, hoje, { de: "2026-11-16", ate: "2026-11-22", base: "2026-11-23", tipo: "P" });
  igual("preventivas à parte: 1 no plano, cumprida (100%)", [adP.plano, adP.conta, adP.cumpridas, adP.aderencia], [1, 1, 1, 1]);
  const emCurso = IND.aderenciaDoPlano(plano, hoje, { de: "2026-11-16", ate: "2026-11-22", base: "2026-11-19", tipo: "C" });
  igual("com a semana em curso (export de 19/11): o que ainda não terminou é pendente, não falha; o fim depois do export ainda não conta",
    [emCurso.cumpridas, emCurso.pendentes, emCurso.naoFeitas, emCurso.depois], [1, 3, 0, 1]);
  const hojeF = new Map([...hoje].map(([k, o]) => [k, { ...o, frota: k === "10101|13" ? "F-NOVA" : "F-TESTE" }]));
  const comLista = IND.aderenciaDoPlano(plano, hojeF, { de: "2026-11-16", ate: "2026-11-22", base: "2026-11-23", tipo: "C", frotas: new Set(["F-TESTE"]) });
  igual("a frota que entrou na lista depois da cópia de segunda (a F-NOVA) não conta como incluída: não tinha como estar no plano", [comLista.incluidas, comLista.cumpridas], [1, 2]);
}

// ── o que vai para o ar ─────────────────────────────────────────────────────
titulo("os/publicar.js — a atualização publica inteira ou não publica (12/11/2026)");
{
  const P = await import("../js/os/publicar.js");
  // o bucket de mentira, em memória: `falhas` faz um envio dar erro (grava), gravar e responder erro (perde),
  // gravar diferente do enviado (corrompe) ou a leitura dar erro (le)
  const balde = () => {
    const arq = new Map(), falhas = { grava: "", perde: "", corrompe: "", le: "" };
    let n = 0;
    return { arq, falhas,
      async subir(c, blob, { substituir = true } = {}) {
        if (arq.has(c) && !substituir) throw new Error('400 Bad Request — {"statusCode":"409","error":"Duplicate"}');
        if (falhas.grava && c.includes(falhas.grava)) throw new Error("500 — falha simulada ao gravar " + c);
        let b = new Uint8Array(await blob.arrayBuffer());
        if (falhas.corrompe && c.includes(falhas.corrompe)) { b = b.slice(); b[b.length - 5] ^= 1; }
        arq.set(c, { b, v: ++n });
        if (falhas.perde && c.includes(falhas.perde)) throw new Error("500 — gravou, mas a resposta se perdeu");
      },
      async baixar(c) { if (falhas.le && c.includes(falhas.le)) throw new Error("500 — falha simulada ao ler"); const a = arq.get(c); return a ? new Blob([a.b]) : null; },
      async apagar(c) { arq.delete(c); },
      async versaoNoAr() { const a = arq.get(P.ATUAL); return a ? "v" + a.v : ""; } };
  };
  const DE = (base, abertas) => ({ base, frotas_lista: ["0255"], canceladas: [],
    os: [...abertas.map((x, i) => [String(100001 + i), "010101", "F-255", "", "trocar " + x, "2026-11-01", "A", ""]), ["100900", "010101", "F-255", "", "fechada", "2026-10-01", "F", "2026-11-05"]] });
  let seg = 0;
  const pacote = async (D, quem = "Mateus") => {
    const n = { A: 0, P: 0, F: 0 }; for (const a of D.os) n[a[6]]++;
    const quando = new Date(2026, 10, 12, 14, 3, seg++);
    const p = { versao: 2, D, meta: { base: D.base, gerado_em: quando.toISOString(), resumo: { n: D.os.length, ...n }, frotas: ["255"], sha_dados: await P.shaDosDados(D),
      versao_id: P.idDaVersao(D.base, quando, () => 0.5), publicado_em: quando.toISOString(), publicado_por: quem } };
    p.meta.importacoes = [P.linhaDaVersao(p)];
    return p;
  };
  const noAr = async (io) => { const b = await io.baixar(P.ATUAL); return b ? P.deGz(b) : null; };
  const tentar = async (fn) => { try { return { ok: await fn() }; } catch (e) { return { erro: e }; } };

  const io = balde(), etapas = [];
  const p1 = await pacote(DE("2026-11-10", ["a", "b"]));
  const r1 = await P.publicar({ io, pacote: p1, quem: "Mateus", versaoAberta: "", etapa: (nome, est) => etapas.push(nome + ":" + est) });
  const a1 = await noAr(io);
  ok("publicou: o painel no ar é a versão nova, a cópia dela fica em versoes/ e a trava sai",
    a1.meta.versao_id === r1.id && io.arq.has(P.arquivoDaVersao(r1.id)) && !io.arq.has(P.TRAVA) && r1.id === "2026-11-10_140300_ssss", r1.id);
  igual("cada passo em ordem, todos ok", etapas.filter((x) => x.endsWith(":ok")).map((x) => x.split(":")[0]),
    ["conferir", "trava", "no-ar", "versao", "copia", "publicar", "fim"]);
  ok("o pacote leva a lista de frotas, a impressão digital das OS e o índice", Array.isArray(a1.meta.frotas) && a1.meta.sha_dados === await P.shaDosDados(a1.D) && a1.meta.importacoes.length === 1);

  // cada falha: não publica, o painel continua na versão anterior inteira, e a trava sai
  const antes = async () => ({ v: await io.versaoNoAr(), sha: await P.sha256(await io.baixar(P.ATUAL)) });
  const continua = async (x) => { const y = await antes(); return y.v === x.v && y.sha === x.sha && !io.arq.has(P.TRAVA); };
  for (const [nome, falha, etapa, extra] of [
    ["a base histórica não grava", { grava: "historicos/" }, "historico", { historico: true }],
    ["a versão não grava", { grava: "versoes/" }, "versao"],
    ["a cópia chega diferente do enviado", { corrompe: "versoes/" }, "copia"],
    ["a troca do painel não grava", { grava: P.ATUAL }, "publicar"],
    ["a leitura da cópia falha", { le: "versoes/" }, "copia"]]) {
    const x = await antes();
    Object.assign(io.falhas, { grava: "", perde: "", corrompe: "", le: "" }, falha);
    const p = await pacote(DE("2026-11-11", ["a", "b", "c"]));
    const hist = extra && extra.historico ? { blob: await P.gz({ base: "histórica" }), sha: "" } : null;
    if (hist) hist.sha = await P.sha256(hist.blob);
    const t = await tentar(() => P.publicar({ io, pacote: p, historico: hist, quem: "Mateus", versaoAberta: x.v }));
    ok(`${nome}: não publica (parou em ${etapa}) e o painel continua na versão anterior`, !!t.erro && t.erro.etapa === etapa && await continua(x),
      t.erro ? t.erro.etapa + " · " + t.erro.message : "publicou");
  }
  Object.assign(io.falhas, { grava: "", perde: "", corrompe: "", le: "" });

  // a resposta do envio se perde depois de gravar: a conferência acha a versão nova no ar
  io.falhas.perde = P.ATUAL;
  const p2 = await pacote(DE("2026-11-11", ["a", "b", "c"]));
  const r2 = await tentar(async () => P.publicar({ io, pacote: p2, quem: "Mateus", versaoAberta: await io.versaoNoAr() }));
  io.falhas.perde = "";
  ok("o envio dá erro mas gravou: a conferência confirma a versão nova e avisa", r2.ok && (await noAr(io)).meta.versao_id === p2.meta.versao_id &&
    /respondeu com erro/.test(r2.ok.avisos.join(" ")), r2.erro ? r2.erro.message : JSON.stringify(r2.ok.avisos));

  // outra publicação no meio (a conferência foi feita com a versão de antes): não passa por cima
  const p3 = await pacote(DE("2026-11-12", ["a"]));
  const t3 = await tentar(() => P.publicar({ io, pacote: p3, quem: "Mateus", versaoAberta: "v1" }));
  ok("se o painel mudou depois da conferência, não publica por cima", t3.erro && t3.erro.etapa === "no-ar" && (await noAr(io)).meta.versao_id === p2.meta.versao_id,
    t3.erro ? t3.erro.message : "publicou");

  // a trava: outra pessoa publicando agora barra; a tentativa que não terminou vence; a da mesma pessoa é dela
  const agora = () => new Date("2026-11-12T14:10:00Z");
  const travaDe = async (quem, desde) => io.subir(P.TRAVA, await P.gz({ quem, id: "outra", desde }), { substituir: true });
  await travaDe("Lucas", "2026-11-12T14:05:00Z");
  const t4 = await tentar(async () => P.publicar({ io, pacote: await pacote(DE("2026-11-12", ["a"])), quem: "Mateus", versaoAberta: await io.versaoNoAr(), agora }));
  ok("duas atualizações ao mesmo tempo: a segunda espera (a reserva é de outra pessoa, há 5 min)", t4.erro && t4.erro.etapa === "trava" && /Lucas/.test(t4.erro.message) &&
    io.arq.has(P.TRAVA), t4.erro ? t4.erro.message : "publicou");
  await travaDe("Lucas", "2026-11-12T13:50:00Z");
  const t5 = await tentar(async () => P.publicar({ io, pacote: await pacote(DE("2026-11-12", ["a"])), quem: "Mateus", versaoAberta: await io.versaoNoAr(), agora }));
  ok("a tentativa interrompida (a janela fechou no meio, há 20 min) não trava para sempre: a reserva vence e publica", !!t5.ok && !io.arq.has(P.TRAVA),
    t5.erro ? t5.erro.message : "");
  await travaDe("Mateus", "2026-11-12T14:09:00Z");
  const t6 = await tentar(async () => P.publicar({ io, pacote: await pacote(DE("2026-11-12", ["a", "b"])), quem: "Mateus", versaoAberta: await io.versaoNoAr(), agora }));
  ok("a reserva deixada pela mesma pessoa (a tentativa dela que não terminou) é dela: segue", !!t6.ok, t6.erro ? t6.erro.message : "");

  // a mesma versão não se grava duas vezes, e o que está em versoes/ nunca é sobrescrito
  const v6 = io.arq.get(P.arquivoDaVersao(t6.ok.id)).v;
  const t7 = await tentar(async () => P.publicar({ io, pacote: (await noAr(io)), quem: "Mateus", versaoAberta: await io.versaoNoAr() }));
  ok("publicar de novo a mesma versão: recusa, e a cópia guardada fica como estava", t7.erro && t7.erro.etapa === "versao" && io.arq.get(P.arquivoDaVersao(t6.ok.id)).v === v6,
    t7.erro ? t7.erro.etapa : "publicou");

  // o CDN do Storage (16/11/2026, nos registros do Supabase): a leitura da reserva segundos depois de gravá-la
  // veio com a de antes — a que esta publicação tinha acabado de substituir —, o destravar achou que era de outra
  // tentativa e a reserva ficou no bucket. A substituída também é desta tentativa: sai.
  const comCDN = (base) => {
    const cache = new Map();
    return { ...base, async baixar(c) {
      if (c === P.TRAVA && cache.has(c)) return cache.get(c);
      const b = await base.baixar(c);
      if (c === P.TRAVA) cache.set(c, b);
      return b;
    } };
  };
  await travaDe("Mateus", "2026-11-12T13:00:00Z");                 // a reserva que ficou de uma publicação anterior
  const tCDN = await tentar(async () => P.publicar({ io: comCDN(io), pacote: await pacote(DE("2026-11-13", ["a", "b", "c", "d"])), quem: "Mateus",
    versaoAberta: await io.versaoNoAr(), agora }));
  ok("a leitura da reserva vem do CDN com a que esta publicação substituiu: publica e a reserva sai do bucket", !!tCDN.ok && !io.arq.has(P.TRAVA),
    tCDN.erro ? tCDN.erro.message : "a reserva ficou no bucket");
  // e a reserva que já é de outra tentativa (tomada depois desta) continua não sendo apagada
  const minha = await P.travar(io, { quem: "Mateus", id: "minha", agora });
  await io.subir(P.TRAVA, await P.gz({ quem: "Lucas", id: "dele", desde: "2026-11-12T14:30:00Z" }), { substituir: true });
  const soltou = await P.destravar(io, minha);
  ok("a reserva que outra tentativa tomou depois desta fica no bucket", soltou === false && io.arq.has(P.TRAVA), String(soltou));
  await io.apagar(P.TRAVA);

  // a conferência antes de gravar: o que estiver errado no pacote não chega ao bucket
  const ruim = await pacote(DE("2026-11-12", ["a"]));
  ruim.D.os.push([...ruim.D.os[0]]);
  ruim.D.os.push(["", "010101", "", "", "sem nada", "2026-11-01", "A", ""]);
  igual("o pacote com OS repetida, sem número e sem frota, e o resumo que não bate: não passa", P.conferirPacote(ruim),
    ["1 OS sem número", "1 OS sem frota", "1 OS repetida(s) no pacote", "o resumo do pacote não bate com as OS dele"]);
  const nAntes = io.arq.size;
  const t8 = await tentar(() => P.publicar({ io, pacote: ruim, quem: "Mateus", versaoAberta: "" }));
  ok("e não grava nada", t8.erro && t8.erro.etapa === "conferir" && io.arq.size === nAntes);

  // voltar para uma versão anterior: os mesmos dados, publicados como versão nova, com a linha da volta no índice
  const publicada = await noAr(io);
  const r9 = await P.voltarPara({ io, id: r1.id, publicada, quem: "Mateus", versaoAberta: await io.versaoNoAr(), agora: () => new Date(2026, 10, 12, 15, 0, 0), sorte: () => 0.1 });
  const a9 = await noAr(io);
  ok("voltar para a primeira versão: o painel tem os dados dela de novo, como uma versão nova que diz de onde veio",
    a9.meta.sha_dados === a1.meta.sha_dados && a9.meta.volta_de === r1.id && r9.id.endsWith("-volta") && a9.meta.importacoes.at(-1).tipo === "volta", r9.id);
  // a cópia guardada que não confere: não volta para ela
  const id9 = r9.id, guardada = io.arq.get(P.arquivoDaVersao(r1.id));
  const adulterada = await P.deGz(new Blob([guardada.b]));
  adulterada.D.os.pop();
  io.arq.set(P.arquivoDaVersao(r1.id), { b: new Uint8Array(await (await P.gz(adulterada)).arrayBuffer()), v: 999 });
  const t10 = await tentar(async () => P.voltarPara({ io, id: r1.id, publicada: await noAr(io), quem: "Mateus", versaoAberta: await io.versaoNoAr() }));
  ok("a cópia guardada que não confere com a impressão digital: não volta, e o painel fica onde estava",
    t10.erro && t10.erro.etapa === "buscar" && (await noAr(io)).meta.versao_id === id9, t10.erro ? t10.erro.message : "voltou");

  // o índice: as linhas de antes (sem nome de versão) entram uma vez só
  const velhas = [{ base: "2026-11-05", gerado_em: "2026-11-05T10:00:00Z", total: 5 }, { base: "2026-11-06", gerado_em: "2026-11-06T10:00:00Z", total: 6 }];
  const m1 = P.mesclarIndice([], velhas), m2 = P.mesclarIndice([...m1, { id: "x", base: "2026-11-12", publicado_em: "2026-11-12T14:00:00Z" }], velhas);
  igual("o índice junta as linhas de antes uma vez só, em ordem", m2.map((l) => l.id || l.base), ["2026-11-05", "2026-11-06", "x"]);
  igual("o nome da versão na tela", [P.rotuloDaVersao("2026-11-12_140312_k3fz"), P.rotuloDaVersao("2026-11-12_140312_k3fz-volta")], ["12/11 14:03", "12/11 14:03"]);
}

titulo("os/tratativas.js — o supervisor pede, quem atualiza o painel trata (26/11/2026)");
{
  const TR = await import("../js/os/tratativas.js");
  // a fita inventada de três pedidos: um feito, um recusado depois de uma recusa sem motivo, um cancelado por quem pediu
  const e = (id, tipo, autor, ts, alvo, extra = {}) => ({ id, tipo, autor, ts, alvo, alvo_tipo: "tratativa", dados: {}, motivo: "", ...extra });
  const fita = [
    e("1", "trat_pedida", "Lucas", "2026-11-26T10:00:00Z", "T1", { dados: { os: "100001", filial: "010101", k: "010101|100001", frota: "F-1", servico: "TROCAR LONA", acao: "finalizar", texto: " já foi feita " } }),
    e("2", "trat_pedida", "Lucas", "2026-11-26T10:05:00Z", "T2", { dados: { os: "100002", acao: "reprogramar", para: "2026-11-28" } }),
    e("3", "trat_pedida", "Lucas", "2026-11-26T10:10:00Z", "T3", { dados: { os: "100003", acao: "nada-disso", texto: "x".repeat(900), para: "amanhã" } }),
    e("4", "trat_cancelada", "Mayra", "2026-11-26T10:20:00Z", "T3"),                       // não foi quem pediu: não vale
    e("5", "trat_recusada", "Mateus", "2026-11-26T10:30:00Z", "T2", { motivo: "   " }),     // recusa sem motivo: não vale
    e("6", "trat_feita", "Mateus", "2026-11-26T11:00:00Z", "T1"),
    e("7", "trat_recusada", "Mateus", "2026-11-26T11:05:00Z", "T1", { motivo: "atrasada" }), // já feita: o primeiro vale
    e("8", "trat_recusada", "Mateus", "2026-11-26T11:10:00Z", "T2", { motivo: "Já está programada para 28/11" }),
    e("9", "trat_cancelada", "Lucas", "2026-11-26T11:20:00Z", "T3"),
    e("10", "trat_feita", "Mateus", "2026-11-26T11:30:00Z", "T9"),                          // pedido que não está na fita
    e("11", "trat_pedida", "Lucas", "2026-11-26T12:00:00Z", "T1", { dados: { os: "999999" } }), // o mesmo pedido de novo: não muda
    { id: "12", tipo: "concluida", autor: "Mateus", ts: "2026-11-26T12:00:00Z", alvo: "A-1", alvo_tipo: "atividade", dados: {} },
  ];
  const m = TR.montarTratativas(fita);
  igual("três pedidos: o feito, o recusado (com o motivo) e o cancelado por quem pediu; o resto da fita fica de fora",
    [...m.values()].map((t) => [t.id, t.os, t.acao, t.situacao, t.por, t.resposta]),
    [["T1", "100001", "finalizar", "feita", "Mateus", ""], ["T2", "100002", "reprogramar", "recusada", "Mateus", "Já está programada para 28/11"],
      ["T3", "100003", "outra", "cancelada", "Lucas", ""]]);
  const t3 = m.get("T3");
  igual("o que vem da fita é limpo: ação desconhecida vira 'outra', o texto é cortado, a data inválida fica vazia; o texto do pedido sem os espaços da ponta não muda aqui",
    [t3.texto.length, t3.para, m.get("T2").para, m.get("T1").texto], [500, "", "2026-11-28", " já foi feita "]);
  igual("os passos de cada pedido (o que valeu)", m.get("T1").passos.map((p) => p.tipo), ["trat_pedida", "trat_feita"]);
  const reab = TR.montarTratativas([...fita, e("13", "trat_reaberta", "Mateus", "2026-11-26T13:00:00Z", "T2"), e("14", "trat_reaberta", "Mateus", "2026-11-26T13:00:00Z", "T3")]);
  igual("reabrir: o recusado volta a pendente (sem a resposta); o cancelado, não", [reab.get("T2").situacao, reab.get("T2").resposta, reab.get("T3").situacao],
    ["pendente", "", "cancelada"]);
  igual("a lista: os pendentes primeiro (o mais antigo antes), depois os respondidos (o mais recente antes)",
    TR.ordenar([...reab.values()]).map((t) => t.id), ["T2", "T3", "T1"]);
  igual("o que falta no pedido", [TR.faltaNoPedido({ acao: "" }), TR.faltaNoPedido({ acao: "finalizar" }), TR.faltaNoPedido({ acao: "reprogramar" }),
    TR.faltaNoPedido({ acao: "reprogramar", para: "2026-11-30" }), TR.faltaNoPedido({ acao: "trocar", texto: "  " }), TR.faltaNoPedido({ acao: "excluir", texto: "o insumo" })],
    ["Escolha a tratativa.", "", "Diga a nova data ou escreva para quando.", "", "Escreva o que trocar.", ""]);
  const ev2 = TR.pedidos([{ os: "100001", filial: "010101", k: "010101|100001", frota: "F-1", servico: "TROCAR LONA" }, { os: "100002", filial: "010101", k: "010101|100002", frota: "F-1", servico: "SOLDA" }],
    { acao: "finalizar", texto: "  feitas  ", para: "2026-11-30" }, ["a", "b"]);
  igual("um pedido para cada OS marcada, cada um com o seu id; a data só vai na reprogramação",
    ev2.map((x) => [x.tipo, x.alvo_tipo, x.alvo, x.dados.os, x.dados.texto, x.dados.para]), [["trat_pedida", "tratativa", "a", "100001", "feitas", ""], ["trat_pedida", "tratativa", "b", "100002", "feitas", ""]]);
  let semMotivo = "";
  try { TR.resposta("T1", "trat_recusada", "  "); } catch (x) { semMotivo = x.message; }
  igual("a recusa sem justificativa não sai; a confirmação sai com a nota", [semMotivo, TR.resposta("T1", "trat_feita", " ok ").motivo], ["A recusa precisa da justificativa.", "ok"]);
  igual("o que o Protheus diz: encerrada (feito, para finalizar), programada na data pedida, aberta, cancelada, fora do painel",
    [TR.noProtheus({ acao: "finalizar" }, { sit: "F", fim: "2026-11-27" }), TR.noProtheus({ acao: "reprogramar", para: "2026-11-28" }, { sit: "A", progEm: "2026-11-28" }),
      TR.noProtheus({ acao: "trocar" }, { sit: "P", progEm: "" }), TR.noProtheus({ acao: "excluir" }, null, true), TR.noProtheus({ acao: "finalizar" }, null)],
    [{ txt: "encerrada no Protheus em 27/11", feito: true }, { txt: "programada para 28/11 no Protheus", feito: true }, { txt: "aberta, não liberada", feito: false },
      { txt: "cancelada no Protheus", feito: true }, { txt: "não está no painel", feito: false }]);
  // (03/12/2026) a OS programada só pela previsão da STL diz a data dela, marcada — antes saía "aberta", sem data
  igual("e a OS programada só pela STL: aberta, programada para a data da previsão (STL)",
    [TR.noProtheus({ acao: "trocar" }, { sit: "A", abertura: "2026-11-20", progEm: "", prevs: ["2026-12-04"] }),
      TR.noProtheus({ acao: "trocar" }, { sit: "A", abertura: "2026-11-20", progEm: "2026-12-02", prevs: ["2026-12-04"] })],
    [{ txt: "aberta · programada para 04/12 (STL)", feito: false }, { txt: "aberta · programada para 02/12", feito: false }]);
  igual("a fita do site ignora as tratativas: nenhuma atividade nasce delas", ev.reconstruir(fita).atividade.size, 0);
  // as duas cópias da política (o 08 e o servidor de mentira) e a chave do config
  const cfgT = await import("../js/config.js");
  const sql08 = await readFile(resolve(RAIZ, "sql/08_tratativas.sql"), "utf8");
  ok("o 08 abre a tratativa para o PCM que vê o painel (pedir, cancelar) e para quem atualiza (confirmar, recusar com motivo, reabrir), e põe o alvo na lista",
    /tipo in \('trat_pedida', 'trat_cancelada'\) and public\.ve_os\(\)/.test(sql08) && /tipo in \('trat_feita', 'trat_reaberta'\) and public\.atualiza_os\(\)/.test(sql08) &&
    /tipo = 'trat_recusada' and public\.atualiza_os\(\) and length\(btrim/.test(sql08) && /'semana', 'tratativa'\)/.test(sql08));
  ok("e a chave do config diz se o banco já aceita (sem ela, a aba não aparece)", typeof cfgT.BANCO_ACEITA_TRATATIVAS === "boolean");
}

titulo("os/reprogramacoes.js — a data programada comparada a cada atualização (02/12/2026)");
{
  const RP = await import("../js/os/reprogramacoes.js");
  // a linha de uma OS no pacote: [os, filial, frota, equip, serviço, abertura (5), situação (6), fim, tipo (8), …, P. In. Man. (19), …]
  const linha = (os, abertura, sit, tipo, progEm, { semProg = false } = {}) => {
    const a = [os, "010101", "F-9001", 0, "Serviço inventado", abertura, sit, sit === "F" ? "2026-11-15" : "", tipo, "N", 0, "", "", "", "", "", "", "N", ""];
    if (!semProg) a.push(progEm, "", "", "");
    return a;
  };
  // três versões: 10/11, 16/11 e 24/11; a OS 000003 é programada pela STL (a previsão da mão de obra, D.exec); a 000001
  // tem em 10/11 uma previsão no dia da abertura (a que o Protheus põe sozinho: não é data programada)
  const v = (base, linhas, prev3, outras = {}) => ({ base, os: linhas, exec: { ...(prev3 === undefined ? {} : { "Pessoa Inventada": [[2, 0, 4, prev3, ""]] }), ...outras } });
  const v1 = v("2026-11-10", [linha("000001", "2026-10-01", "A", "C", "2026-10-01"), linha("000002", "2026-10-02", "A", "C", "2026-10-06"),
    linha("000003", "2026-10-03", "P", "C", "2026-10-03"), linha("000004", "2026-10-04", "A", "C", "2026-11-20"), linha("000005", "2026-10-05", "A", "P", "2026-11-01"),
    linha("000006", "2026-10-06", "A", "C", "2026-11-02")], "2026-11-05", { "Outra Pessoa": [[0, 0, 2, "2026-10-01", ""]] });
  const v2 = v("2026-11-16", [linha("000001", "2026-10-01", "A", "C", "2026-11-13"), linha("000002", "2026-10-02", "F", "C", "2026-11-13"),
    linha("000003", "2026-10-03", "A", "C", "2026-10-03"), linha("000004", "2026-10-04", "A", "C", "2026-11-12"), linha("000005", "2026-10-05", "A", "P", "2026-11-30")], "2026-11-20");
  const v3 = v("2026-11-24", [linha("000001", "2026-10-01", "A", "C", "2026-11-18"), linha("000002", "2026-10-02", "F", "C", "2026-11-13"),
    linha("000003", "2026-10-03", "A", "C", "2026-10-03"), linha("000004", "2026-10-04", "A", "C", "2026-11-12"), linha("000005", "2026-10-05", "A", "P", "2026-12-10")]);
  igual("a data programada: a P. In. Man. quando é diferente da abertura; se não, a previsão da STL fora do dia da abertura; se não, nenhuma",
    [RP.dataProgramada("2026-10-01", "2026-10-01", ""), RP.dataProgramada("2026-10-01", "2026-10-01", "2026-11-05"), RP.dataProgramada("2026-10-01", "2026-11-13", "2026-11-05"),
      RP.dataProgramada("2026-10-01", "", ""), RP.dataProgramada("2026-10-01", "2026-10-01", "2026-10-01")],
    ["", "2026-11-05", "2026-11-13", "", ""]);
  igual("os tipos: programada, adiada, antecipada, tirada",
    [RP.tipoDa("", "2026-11-13"), RP.tipoDa("2026-11-13", "2026-11-18"), RP.tipoDa("2026-11-20", "2026-11-12"), RP.tipoDa("2026-11-20", "")], ["programada", "adiada", "antecipada", "tirada"]);
  const r1 = RP.retrato(v1), r2 = RP.retrato(v2), r3 = RP.retrato(v3);
  igual("o retrato: só as corretivas, com a data programada e se está aberta", [r1.m.size, r1.m.get("10101|3").data, r1.m.get("10101|1").data, r2.m.get("10101|2").aberta], [5, "2026-11-05", "", false]);
  igual("de 10/11 para 16/11: a 1 ganhou data (a previsão no dia da abertura não contava), a 3 adiada pela STL, a 4 antecipada; a 2 fechou (fica de fora), a 5 é preventiva, a 6 sumiu",
    RP.mudancas(r1, r2, "2026-11-16"), [["10101|1", "", "2026-11-13", "2026-11-16"], ["10101|3", "2026-11-05", "2026-11-20", "2026-11-16"], ["10101|4", "2026-11-20", "2026-11-12", "2026-11-16"]]);
  igual("de 16/11 para 24/11: a 1 adiada 5 dias, a 3 tirada da programação (a previsão sumiu)",
    RP.mudancas(r2, r3, "2026-11-24"), [["10101|1", "2026-11-13", "2026-11-18", "2026-11-24"], ["10101|3", "2026-11-20", "", "2026-11-24"]]);
  // as cópias guardadas: uma antiga, sem a P. In. Man. (comparar com ela inventaria mudanças), uma que não baixa, e as três
  const velha = v("2026-11-05", [linha("000001", "2026-10-01", "A", "C", "", { semProg: true })]);
  const pacotes = { "2026-11-05": { D: velha }, "2026-11-10": { D: v1 }, "2026-11-16": { D: v2 }, "2026-11-24": v3 };
  const andou = [];
  const h = await RP.historicoDasCopias([{ base: "2026-11-05" }, { base: "2026-11-08" }, { base: "2026-11-10" }, { base: "2026-11-16" }, { base: "2026-11-24" }],
    async (c) => { if (c.base === "2026-11-08") throw new Error("não baixou"); return pacotes[c.base]; }, { aoAndar: (i, n) => andou.push(`${i}/${n}`) });
  igual("o histórico das cópias: a antiga (sem a P. In. Man.) e a que não baixou ficam de fora; 5 mudanças, vistas depois de 10/11",
    [h.historico.length, h.desde, h.ate, h.lidas, h.falhas, h.semProg, andou.join(" "), h.ultimo.m.get("10101|1").data], [5, "2026-11-10", "2026-11-24", 3, 1, 1, "1/5 2/5 3/5 4/5 5/5", "2026-11-18"]);
  igual("duas cópias sem a P. In. Man. não se comparam (a data programada não sai inteira)",
    RP.mudancas(RP.retrato(velha), RP.retrato(v("2026-11-06", [linha("000001", "2026-10-01", "A", "C", "", { semProg: true })], "2026-11-09")), "2026-11-06"), []);
  igual("juntar não repete a mesma mudança (a mesma atualização comparada duas vezes)", RP.juntar(h.historico, RP.mudancas(r2, r3, "2026-11-24")).length, 5);
  const por = RP.porOS(h.historico), br2 = (d) => d.slice(8, 10) + "/" + d.slice(5, 7);
  igual("o caminho da data de cada OS (só a que foi mexida depois de programada)",
    [RP.trilha(por.get("10101|1"), br2), RP.trilha(por.get("10101|3"), br2), RP.trilha(por.get("10101|4"), br2), RP.trilha([{ de: "", para: "2026-11-13", tipo: "programada" }], br2)],
    ["13/11 → 18/11", "05/11 → 20/11 → sem data", "20/11 → 12/11", ""]);
  const p = RP.doPeriodo(h.historico, { de: "2026-11-16", ate: "2026-11-30" });
  igual("o período 16 a 30/11: 2 reprogramadas (15 e 5 dias, média 10), 1 antecipada, 1 tirada, 1 programada pela 1ª vez",
    [p.adiada.size, p.adiamentos, p.diasAdiados, p.mediaDias, p.antecipada.size, p.tirada.size, p.programada.size, p.maisDeUma], [2, 2, 20, 10, 1, 1, 1, 0]);
  const so1 = RP.doPeriodo(h.historico, { de: "2026-11-20", ate: "2026-11-30", chaves: new Set(["10101|1"]) });
  igual("com os filtros (só a OS 1) e de 20/11 em diante: só o adiamento de 24/11", [so1.adiada.size, so1.tirada.size, so1.mediaDias], [1, 0, 5]);
  // a atualização: o histórico da versão no ar passa para a nova, com o que mudou de uma para a outra
  const v4 = v("2026-12-01", [linha("000001", "2026-10-01", "A", "C", "2026-11-25"), linha("000004", "2026-10-04", "A", "C", "2026-11-12")]);
  const comH = { ...v3, reprog: h.historico, reprog_desde: "2026-11-10" };
  let refez = 0;
  const conta = async () => { refez++; return null; };
  const n1 = await RP.paraAVersaoNova(comH, v4, conta);
  igual("com histórico na versão no ar: soma a mudança nova (a 1 de 18/11 para 25/11) e não refaz nada",
    [n1.historico.length, n1.novas, n1.desde, refez, n1.refeito], [6, [["10101|1", "2026-11-18", "2026-11-25", "2026-12-01"]], "2026-11-10", 0, null]);
  const n2 = await RP.paraAVersaoNova(comH, v4, conta);
  igual("a mesma atualização duas vezes dá o mesmo histórico (o 'Nada a publicar' continua valendo)", JSON.stringify(n2.historico), JSON.stringify(n1.historico));
  // a primeira atualização com isto: a versão no ar (v3) sem histórico; as cópias guardadas são a de 10/11 e a de 16/11
  const refazer = async () => RP.historicoDasCopias([{ base: "2026-11-10" }, { base: "2026-11-16" }], async (c) => pacotes[c.base]);
  const n3 = await RP.paraAVersaoNova(v3, v4, refazer);
  igual("sem histórico na versão no ar: refaz com as cópias, liga a última delas à versão no ar e soma a de agora — o mesmo de sempre",
    [JSON.stringify(n3.historico), n3.desde, n3.refeito.lidas], [JSON.stringify(n1.historico), "2026-11-10", 2]);
  const n4 = await RP.paraAVersaoNova(v3, v4, async () => { throw new Error("sem rede"); });
  igual("não deu para refazer: o histórico começa na versão no ar, e a falha fica dita", [n4.historico.length, n4.desde, n4.refeito.falhou], [1, "2026-11-24", true]);
  const n5 = await RP.paraAVersaoNova(comH, { ...v1 }, conta);
  igual("o export mais velho que o da versão no ar não compara (guarda o que havia)", [n5.historico.length, n5.novas.length], [5, 0]);
  igual("a primeira carga do painel: histórico vazio, começando nela", await RP.paraAVersaoNova(null, v4), { historico: [], desde: "2026-12-01", novas: [], refeito: null });
}

titulo("os/indicadores.js — as semanas congeladas (02/12/2026)");
{
  const IND = await import("../js/os/indicadores.js");
  // uma cópia de sexta 20/11 (semana de 16/11): a 1 programada para 18/11 e a 4 para o dia da abertura (17/11, antes de
  // 23/11: ainda programa), as duas com gente na STL; a 2 com data e ninguém na STL; a 3 para a semana seguinte
  const lc = (os, ab, prog) => [os, "010101", "F-TESTE", 0, "trocar", ab, "A", "", "C", "N", 0, "", "", "", "", "", "", "N", "", prog, "", "", ""];
  const D1 = { base: "2026-11-20", os: [lc("1", "2026-11-02", "2026-11-18"), lc("2", "2026-11-03", "2026-11-19"), lc("3", "2026-11-04", "2026-11-25"), lc("4", "2026-11-17", "2026-11-17")],
    exec: { Ana: [[0, 0, 2, "", ""], [2, 0, 1, "", ""], [3, 0, 1, "", ""]] } };
  const w47 = IND.congelarSemana(D1, "2026-11-16");
  igual("congelar a semana de 16/11 pela cópia de 20/11: com executante a 1 (18/11) e a 4 (17/11, a abertura antes de 23/11); sem executante a 2",
    w47, { base: "2026-11-20", c: [["10101|1", "2026-11-18"], ["10101|4", "2026-11-17"]], s: [["10101|2", "2026-11-19"]] });
  // hoje (02/12): a 1 foi reprogramada para 26/11; a 3 ganhou 20/11 depois de a semana fechar; a 4 fechou em 24/11
  const hoje = [
    { k: "10101|1", abertura: "2026-11-02", sit: "A", progEm: "2026-11-26", prevs: [], grupo: "I" },
    { k: "10101|2", abertura: "2026-11-03", sit: "A", progEm: "2026-11-19", prevs: [], grupo: "S" },
    { k: "10101|3", abertura: "2026-11-04", sit: "A", progEm: "2026-11-20", prevs: [], grupo: "I" },
    { k: "10101|4", abertura: "2026-11-17", sit: "F", fim: "2026-11-24", progEm: "2026-11-17", prevs: [], grupo: "I" }];
  const ic = IND.indiceCongelado({ "2026-11-16": w47 });
  const s47 = { de: "2026-11-16", ate: "2026-11-22" };
  const cg = IND.progFin(hoje, { ...s47, ic }), vivo = IND.progFin(hoje, s47);
  igual("a semana congelada: programadas a 1 (reprogramada depois, continua nela) e a 4 (fechada depois); a 3, que ganhou a data depois, não; a 2 sem executante",
    [cg.n, cg.exec, cg.depois, cg.ab, cg.semExec], [2, 0, 1, 1, 1]);
  igual("e pelas datas de hoje (sem congelar), a mesma semana teria a 3 e a 4, e não a 1", [vivo.n, IND.noPeriodo(hoje[0], s47.de, s47.ate).prog, IND.noPeriodo(hoje[2], s47.de, s47.ate).prog], [2, false, true]);
  igual("a semana seguinte, que não congelou, vai pelas datas de hoje: a 1 (26/11)", IND.progFin(hoje, { de: "2026-11-23", ate: "2026-11-29", ic }).n, 1);
  igual("no mês: a 1 conta pela semana congelada; a 3, só com a data numa semana congelada em que não estava, não",
    [IND.noPeriodo(hoje[0], "2026-11-01", "2026-11-30", ic).prog, IND.noPeriodo(hoje[2], "2026-11-01", "2026-11-30", ic).prog, IND.noPeriodo(hoje[1], "2026-11-01", "2026-11-30", ic).sem], [true, false, true]);
  igual("a semana inteira congelada diz de qual atualização; um pedaço dela ou outra semana, não",
    [IND.semanaCongelada(s47, ic), IND.semanaCongelada({ de: "2026-11-16", ate: "2026-11-20" }, ic), IND.semanaCongelada({ de: "2026-11-23", ate: "2026-11-29" }, ic), IND.semanaCongelada(s47, null)],
    [{ base: "2026-11-20" }, null, null, null]);
  // a publicação: a atualização que fecha a semana da versão no ar congela essa semana pela versão no ar
  const noAr = { ...D1, congeladas: {}, congeladas_regra: IND.REGRA_CONGELADAS };
  const a1 = await IND.congeladasParaAVersaoNova(noAr, { base: "2026-11-24" });
  const a2 = await IND.congeladasParaAVersaoNova({ ...noAr, congeladas: { "2026-11-16": { base: "2026-11-18", c: [], s: [] } } }, { base: "2026-11-24" });
  const a3 = await IND.congeladasParaAVersaoNova(noAr, { base: "2026-11-21" });
  igual("o export de 24/11 fecha a semana de 16/11: congela pela versão no ar (20/11); a semana já congelada não muda; o export de 21/11 não fecha nada",
    [Object.keys(a1.congeladas), a1.novas, a1.congeladas["2026-11-16"].base, a2.congeladas["2026-11-16"].base, a2.novas, a3.novas, a3.congeladas, a1.refeito, a1.regra],
    [["2026-11-16"], ["2026-11-16"], "2026-11-20", "2026-11-18", [], [], {}, null, IND.REGRA_CONGELADAS]);
  // (29/12/2026, pedido do Mateus) a troca de regra: as congeladas com a regra de antes se refazem com as cópias, uma vez
  const velhas = { "2026-11-09": { base: "2026-11-13", c: [["x", "2026-11-10"]], s: [] }, "2026-11-16": { base: "2026-11-20", c: [], s: [] } };
  let pediuR = 0;
  const r1 = await IND.congeladasParaAVersaoNova({ ...D1, congeladas: velhas }, { base: "2026-11-24" },
    async () => { pediuR++; return { congeladas: { "2026-11-16": { base: "2026-11-20", c: [["y", "2026-11-18"]], s: [] } }, falhas: 1 }; });
  const r2 = await IND.congeladasParaAVersaoNova({ ...D1, congeladas: velhas, congeladas_regra: "2026-12-02" }, { base: "2026-11-24" }, async () => { throw new Error("sem rede"); });
  const r3 = await IND.congeladasParaAVersaoNova({ ...D1, congeladas: velhas, congeladas_regra: IND.REGRA_CONGELADAS }, { base: "2026-11-24" }, async () => { pediuR++; return null; });
  const r4 = await IND.congeladasParaAVersaoNova({ ...D1, congeladas: velhas }, { base: "2026-11-24" }, async () => ({ congeladas: {}, falhas: 2 }));
  igual("na troca de regra, nenhuma cópia aberta conta como falha inteira: tudo fica e a regra de antes segue",
    [r4.congeladas, r4.refeito.falhou, r4.regra, r4.novas], [velhas, true, "", []]);
  // (29/12/2026, o antes e depois) as programadas de cada semana refeita, antes → depois: as corretivas da atualização nova
  // (a preventiva e a OS que saiu do export não contam, como na Programação); a semana que não estava congelada, null
  const osCmp = [["1", "01"], ["2", "01"], ["3", "01"], ["4", "01"]].map(([os, f], i) => [os, f, "F-1", 0, "S", "2026-11-01", "A", "", i === 3 ? "P" : "C"]);
  const kc = (os) => IND.chaveOS("01", os);
  const r5 = await IND.congeladasParaAVersaoNova({ ...D1, congeladas: { "2026-11-16": { base: "2026-11-20", c: [[kc("1"), "2026-11-17"], [kc("9"), "2026-11-17"]], s: [] } } },
    { base: "2026-11-24", os: osCmp }, async () => ({ congeladas: {
      "2026-11-09": { base: "2026-11-13", c: [[kc("3"), "2026-11-10"]], s: [] },
      "2026-11-16": { base: "2026-11-20", c: [[kc("1"), "2026-11-17"], [kc("2"), "2026-11-18"], [kc("4"), "2026-11-19"], [kc("9"), "2026-11-17"]], s: [] } }, falhas: 0 }));
  igual("o antes e depois de cada semana refeita: a de 16/11 ia de 1 para 2 programadas (a preventiva e a que saiu do export fora); a de 09/11 não estava congelada",
    r5.refeito.comparar, [["2026-11-09", null, 1], ["2026-11-16", 1, 2]]);
  igual("com a regra de antes: refaz com as cópias (a de 16/11 refeita; a de 09/11, cuja cópia não abriu, fica como estava) e grava a regra nova; sem rede, tudo fica e a regra de antes segue; com a regra de hoje, não refaz",
    [pediuR, r1.congeladas["2026-11-16"].c, r1.congeladas["2026-11-09"].c, r1.novas, r1.refeito.regra, r1.regra,
      r2.congeladas, r2.refeito.regra, r2.refeito.falhou, r2.regra, r3.refeito, r3.regra],
    [1, [["y", "2026-11-18"]], [["x", "2026-11-10"]], ["2026-11-16"], true, IND.REGRA_CONGELADAS,
      velhas, true, true, "2026-12-02", null, IND.REGRA_CONGELADAS]);
  let pediu = 0;
  const a4 = await IND.congeladasParaAVersaoNova(D1, { base: "2026-11-24" }, async () => { pediu++; return { congeladas: { "2026-11-09": { base: "2026-11-13", c: [], s: [] } }, falhas: 0 }; });
  const a5 = await IND.congeladasParaAVersaoNova(D1, { base: "2026-11-24" }, async () => { throw new Error("sem rede"); });
  igual("sem nada na versão no ar: refaz com as cópias (a de 09/11) e congela a de 16/11 pela versão no ar; sem rede, diz e congela só a de 16/11",
    [pediu, Object.keys(a4.congeladas), a4.novas, a5.refeito.falhou, Object.keys(a5.congeladas)], [1, ["2026-11-09", "2026-11-16"], ["2026-11-09", "2026-11-16"], true, ["2026-11-16"]]);
  igual("e a primeira carga do painel, sem versão no ar: nada congelado", await IND.congeladasParaAVersaoNova(null, { base: "2026-11-24" }),
    { congeladas: {}, novas: [], refeito: null, regra: IND.REGRA_CONGELADAS });
  igual("sem nada na versão no ar, as congeladas refeitas já vão com a regra de hoje (e, se o refazer falhou, não tenta de novo, como antes)",
    [a4.regra, a5.regra], [IND.REGRA_CONGELADAS, IND.REGRA_CONGELADAS]);
  // o refazer: de cada semana fechada, a cópia de export mais novo de dentro dela
  const baixadas = [];
  const rf = await IND.congeladasDasCopias([{ base: "2026-11-10" }, { base: "2026-11-13" }, { base: "2026-11-20" }, { base: "2026-11-24" }],
    async (c) => { baixadas.push(c.base); return { D: { ...D1, base: c.base } }; }, "2026-11-25");
  igual("com as cópias de 10, 13, 20 e 24/11 e o export novo de 25/11: congela a semana de 09/11 pela de 13/11 e a de 16/11 pela de 20/11; a de 23/11 não fechou",
    [baixadas, Object.keys(rf.congeladas), rf.congeladas["2026-11-09"].base, rf.falhas], [["2026-11-13", "2026-11-20"], ["2026-11-09", "2026-11-16"], "2026-11-13", 0]);

  // (02/12/2026, pedido do Mateus) a programação da semana para imprimir: as mesmas OS da conta, cada uma com o dia dela
  const resumo = (r) => ({ prog: r.prog.map((x) => [x.o.k, x.dia, x.daSTL, x.estado, x.fim]), sem: r.sem.map((x) => [x.o.k, x.dia, x.daSTL, x.estado]) });
  igual("na semana congelada, o dia guardado nela: a 4 (17/11, encerrada depois da semana) e a 1 (18/11, reprogramada depois, ainda aberta); a 2 sem executante; a 3 não",
    resumo(IND.programacaoDoPeriodo(hoje.map((o, i) => ({ ...o, frota: "F-TESTE", os: String(i + 1) })), { ...s47, ic })),
    { prog: [["10101|4", "2026-11-17", false, "depois", "2026-11-24"], ["10101|1", "2026-11-18", false, "aberta", ""]], sem: [["10101|2", "2026-11-19", false, "aberta"]] });
  const sem49 = [
    { k: "a", frota: "F-2", os: "10", abertura: "2026-11-20", sit: "A", progEm: "2026-12-02", prevs: [], grupo: "I" },
    { k: "b", frota: "F-10", os: "11", abertura: "2026-11-20", sit: "A", progEm: "", prevs: ["2026-12-03", "2026-12-01"], grupo: "I" },
    { k: "c", frota: "F-2", os: "9", abertura: "2026-11-25", sit: "A", progEm: "2026-12-02", prevs: [], grupo: "I", fimReal: "2026-12-01" },
    { k: "d", frota: "F-3", os: "12", abertura: "2026-11-10", sit: "F", fim: "2026-11-27", progEm: "2026-12-01", prevs: [], grupo: "I" },
    { k: "e", frota: "F-3", os: "13", abertura: "2026-12-01", sit: "A", progEm: "2026-12-01", prevs: ["2026-12-01"], grupo: "I" },
    { k: "f", frota: "F-4", os: "14", abertura: "2026-11-20", sit: "A", progEm: "2026-12-04", prevs: [], grupo: "S" },
    { k: "g", frota: "F-2", os: "15", abertura: "2026-11-20", sit: "F", fim: "2026-12-08", progEm: "2026-12-03", prevs: [], grupo: "T" }];
  const r49 = IND.programacaoDoPeriodo(sem49, { de: "2026-11-30", ate: "2026-12-06", ic });
  igual("a semana em curso, pelas datas de hoje: a b pela STL (01/12), a c feita (o fim real em 01/12) e a a no 02/12 (a frota pelo número, a OS pelo número), a g encerrada depois; a f sem executante; a d (terminou antes) e a e (só a data da abertura) fora",
    resumo(r49), { prog: [["b", "2026-12-01", true, "aberta", ""], ["c", "2026-12-02", false, "feita", "2026-12-01"], ["a", "2026-12-02", false, "aberta", ""], ["g", "2026-12-03", false, "depois", "2026-12-08"]],
      sem: [["f", "2026-12-04", false, "aberta"]] });
  const x49 = IND.progFin(sem49, { de: "2026-11-30", ate: "2026-12-06", ic });
  igual("e são as mesmas da conta da Programação: as programadas, as sem executante e as que já tinham terminado antes, de fora",
    [r49.prog.length, r49.sem.length, x49.n, x49.semExec, x49.antes], [4, 1, 4, 1, 1]);
  // (30/12/2026, a etapa 11) a semana dia a dia, no export de 02/12: cada OS uma vez, no dia dela; em cada dia, as que
  // terminaram até ele, as encerradas depois e as sem executante; o que ficou de um dia antes do export, sem terminar.
  // A h, programada para 03/12 e encerrada em 01/12 (antes do dia dela, dentro da semana), conta como executada no 03/12.
  const h49 = { k: "h", frota: "F-5", os: "16", abertura: "2026-11-20", sit: "F", fim: "2026-12-01", progEm: "2026-12-03", prevs: [], grupo: "I" };
  const sd49 = IND.semanaDiaADia([...sem49, h49], { de: "2026-11-30", base: "2026-12-02", ic });
  igual("a semana dia a dia: programadas, executadas até o dia (encerradas e com o fim real), encerradas depois e sem executante, por dia",
    sd49.dias.map((x) => [x.chave.slice(5), x.n, x.exec, x.prazo, x.execAbertas, x.depois, x.semExec]),
    [["11-30", 0, 0, 0, 0, 0, 0], ["12-01", 1, 0, 0, 0, 0, 0], ["12-02", 2, 1, 0, 1, 0, 0], ["12-03", 2, 1, 1, 0, 1, 0],
      ["12-04", 0, 0, 0, 0, 0, 1], ["12-05", 0, 0, 0, 0, 0, 0], ["12-06", 0, 0, 0, 0, 0, 0]]);
  igual("o que ficou para trás: a b, de 01/12, sem terminar; a a é do dia do export (falta hoje) e não conta", sd49.ficaram.map((p) => p.o.k), ["b"]);
  igual("e a soma dos dias é a semana: as mesmas programadas da conta e da folha, cada uma uma vez",
    [sd49.dias.reduce((s, x) => s + x.n, 0), sd49.prog.length, IND.progFin([...sem49, h49], { de: "2026-11-30", ate: "2026-12-06", ic }).n], [5, 5, 5]);

  // (21/12/2026, a etapa 4 da auditoria) o que falta programar, no export de 21/12: só as liberadas em aberto, sem o fim
  // real; os grupos não se cruzam (sem data, a data passou, com data e sem executante); as não liberadas à parte
  const ap = (k, o) => ({ k, frota: "F-TESTE", os: k, abertura: "2026-12-10", sit: "A", progEm: "", prevs: [], grupo: "I", ...o });
  const lAP = [
    ap("semNada", {}),                                                        // sem data nenhuma
    ap("soAbertura", { progEm: "2026-12-10", prevs: ["2026-12-10"] }),          // só a data do dia da abertura: não programa
    ap("semDataSemExec", { grupo: "S" }),                                     // sem data e sem ninguém: conta como sem data
    ap("passouSTJ", { progEm: "2026-12-15" }),                                // a P. In. Man. passou
    ap("passouSTL", { prevs: ["2026-12-12", "2026-12-18"], grupo: "S" }),      // as duas previsões passaram (e sem executante)
    ap("reprogSTL", { progEm: "2026-12-15", prevs: ["2026-12-23"] }),          // a STJ passou, mas a STL a pôs para 23/12: programada
    ap("noDia", { progEm: "2026-12-21" }),                                    // a data é o dia do export: ainda não passou
    ap("futSemExec", { progEm: "2026-12-28", grupo: "S" }),                    // com data, sem executante
    ap("feita", { progEm: "2026-12-15", fimReal: "2026-12-16" }),              // feita, falta encerrar: fora
    ap("encerrada", { sit: "F", fim: "2026-12-16" }),                         // encerrada: fora
    ap("naoLib", { sit: "P" }),                                               // não liberada sem data: à parte
    ap("naoLibProg", { sit: "P", progEm: "2026-12-28" }),                      // não liberada programada: nada
    ap("antiga", { abertura: "2026-11-02", progEm: "2026-11-02" }),            // antes de 23/11 a data da abertura programa: passou
  ];
  const rAP = IND.aProgramar(lAP, "2026-12-21"), ks = (l) => l.map((o) => o.k);
  igual("a programar: sem data (a da abertura não conta, sem executante junto), a data passou (STJ, STL e a antiga), com data e sem executante; a não liberada à parte",
    [ks(rAP.semData), ks(rAP.passou), ks(rAP.semExec), ks(rAP.naoLiberadas)],
    [["semNada", "soAbertura", "semDataSemExec"], ["passouSTJ", "passouSTL", "antiga"], ["futSemExec"], ["naoLib"]]);
  igual("a carga por executante: cada OS para cada pessoa da equipe (as horas dela na OS); sem ninguém, o grupo (as horas da OS); as frotas sem repetir",
    IND.cargaPorExecutante([
      { frota: "F-1", pessoas: [{ nome: "Ana", hp: 4 }, { nome: "Bia", hp: 2.5 }], hPrev: 6.5 },
      { frota: "F-1", pessoas: [{ nome: "Ana", hp: 1.25 }], hPrev: 1.25 },
      { frota: "F-2", pessoas: [{ nome: "Ana", hp: 0 }], hPrev: 0 },
      { frota: "F-3", pessoas: [], grupo: "T", hPrev: 8 },
      { frota: "F-4", pessoas: [], grupo: "S", hPrev: 0 }], (o) => ({ T: "Terceirizada", S: "Sem executante" })[o.grupo]),
    [{ chave: "Ana", os: 3, horas: 5.3, frotas: 2 }, { chave: "Bia", os: 1, horas: 2.5, frotas: 1 },
      { chave: "Terceirizada", os: 1, horas: 8, frotas: 1 }, { chave: "Sem executante", os: 1, horas: 0, frotas: 1 }]);
}

titulo("Inspeções (15/12/2026; livre desde 16/12/2026): as regras do site, as mesmas do banco (sql/09 e sql/10)");
{
  const R = await import("../js/inspecoes/regras.js");
  // as frotas: a fita e o cadastro antigo juntos, uma por frota (pelo número, como as telas), com a grafia da fita
  const fr = R.juntarFrotas([
    { frota: "F-0101", tipo: "Cavalo mecânico", na_fita: false, no_cadastro: true },
    { frota: "101", tipo: null, na_fita: true, no_cadastro: false },
    { frota: "T 9", tipo: "Implemento", na_fita: false, no_cadastro: true },
    { frota: "20", tipo: null, na_fita: true, no_cadastro: false },
    { frota: "", tipo: "Escolta", na_fita: false, no_cadastro: true },
  ]);
  igual("juntar as frotas: a 101 da fita e a F-0101 do cadastro são uma só (a grafia da fita, o tipo do cadastro); vazia não entra; em ordem de número",
    fr.map((f) => [f.frota, f.tipo, f.na_fita, f.no_cadastro]),
    [["20", "", true, false], ["101", "Cavalo mecânico", true, true], ["T 9", "Implemento", false, true]]);
  igual("achar a frota digitada na lista (\"f 101\" é a 101; a 555 não está)", [R.acharFrota("f 101", fr)?.frota, R.acharFrota("555", fr)], ["101", null]);
  igual("a frota digitada fica limpa, sem inventar: espaços e maiúsculas", R.limparFrota("  t   9a "), "T 9A");

  // o checklist de referência: o do tipo do veículo, senão o geral; o inativo não vale
  const modelos = [{ id: "g", nome: "Padrão", tipo_veiculo: null, ativo: true }, { id: "c", nome: "Cavalo", tipo_veiculo: "Cavalo mecânico", ativo: true },
    { id: "x", nome: "Antigo", tipo_veiculo: "Implemento", ativo: false }];
  igual("o modelo: Cavalo mecânico → o dele; Implemento (o dele está inativo) e sem tipo → o Padrão; sem modelo ativo → nenhum",
    [R.modeloPara(modelos, "Cavalo mecânico")?.id, R.modeloPara(modelos, "Implemento")?.id, R.modeloPara(modelos, "")?.id, R.modeloPara([modelos[2]], "Implemento")],
    ["c", "g", "g", null]);
  const grupos = [{ id: "g1", modelo_id: "g", nome: "Motor", ordem: 10, ativo: true }, { id: "g2", modelo_id: "g", nome: "Freios", ordem: 20, ativo: true },
    { id: "g3", modelo_id: "g", nome: "Velho", ordem: 5, ativo: false }, { id: "g4", modelo_id: "c", nome: "Outro modelo", ordem: 1, ativo: true }];
  const comps = [{ id: "c1", grupo_id: "g1", nome: "Sensor de fase", ordem: 20, obrigatorio: true, ativo: true },
    { id: "c2", grupo_id: "g1", nome: "Nível de óleo", ordem: 10, obrigatorio: false, ativo: true },
    { id: "c3", grupo_id: "g2", nome: "Lonas", ordem: 10, obrigatorio: true, ativo: true },
    { id: "c4", grupo_id: "g2", nome: "Desativado", ordem: 20, obrigatorio: true, ativo: false },
    { id: "c5", grupo_id: "g3", nome: "Do grupo inativo", ordem: 10, obrigatorio: true, ativo: true },
    { id: "c6", grupo_id: "g4", nome: "De outro modelo", ordem: 10, obrigatorio: true, ativo: true }];
  const itens = R.itensDoModelo("g", grupos, comps);
  igual("os itens de referência da inspeção nova: só os componentes ativos dos grupos ativos do modelo, na ordem do checklist, sem resposta",
    itens.map((x) => [x.grupo, x.componente, x.resultado]),
    [["Motor", "Nível de óleo", "pendente"], ["Motor", "Sensor de fase", "pendente"], ["Freios", "Lonas", "pendente"]]);

  // os registros: os itens do checklist que alguém olhou e os registros livres, cada um com a irregularidade e as fotos dele
  const doCk = (id, cid, grupo, og, componente, o, resultado, extra = {}) => ({ id, componente_id: cid, grupo, componente, ordem_grupo: og, ordem: o,
    obrigatorio: true, resultado, justificativa: "", observacao: "", ...extra });
  const livre = (id, grupo, componente, resultado, em, extra = {}) => ({ id, componente_id: null, grupo, componente, ordem_grupo: 0, ordem: 0,
    obrigatorio: false, resultado, justificativa: "", observacao: "", criado_em: em, ...extra });
  const doc = {
    itens: [
      doCk("c1", "k1", "Freios", 1, "Lonas", 1, "ok"),
      doCk("c2", "k2", "Freios", 1, "Tambor", 2, "pendente"),
      doCk("c3", "k3", "Elétrica", 2, "Bornes", 1, "irregular"),
      livre("l1", "Suspensão", "Amortecedor dianteiro", "irregular", "2026-12-15T10:00:00Z"),
      livre("l2", "elétrica", "Bateria", "ok", "2026-12-15T10:01:00Z", { observacao: "Saúde de 113%, CCA 950" }),
      livre("l3", "", "", "pendente", "2026-12-15T10:02:00Z"),
    ],
    irregularidades: [
      { id: "r1", item_id: "l1", origem: "adicional", grupo: "Suspensão", componente: "Amortecedor dianteiro", descricao: "Buchas com desgaste",
        observacao: "Necessária substituição", prioridade: 1 },
      { id: "r2", item_id: null, componente_id: "k3", origem: "checklist", grupo: "Elétrica", componente: "Bornes", descricao: "", observacao: "", prioridade: null },
      // a adicional de antes do registro livre (sem item): um registro sozinha
      { id: "r3", item_id: null, componente_id: null, origem: "adicional", grupo: "Carroceria", componente: "Lona", descricao: "Rasgada", observacao: "",
        prioridade: 3, criada_em: "2026-12-01" },
    ],
    fotos: [{ id: "f1", item_id: "l1" }, { id: "f2", item_id: "l1" }, { id: "f3", componente_id: "k3" }, { id: "f4", irregularidade_id: "r3" }, { id: "f5", item_id: "c1" }],
  };
  const regs = R.registros(doc);
  igual("os registros: o checklist primeiro (o item que ninguém olhou não é registro), os livres na ordem em que nasceram, a adicional de antes no fim; " +
    "cada um com a descrição dele (a da irregularidade; no OK, a observação), a prioridade e as fotos",
    regs.map((r) => [r.chave, r.sistema, r.componente, r.resultado, r.descricao, r.prioridade, r.fotos.length, r.irregularidades.length]),
    [["c:k1", "Freios", "Lonas", "ok", "", null, 1, 0], ["c:k3", "Elétrica", "Bornes", "irregular", "", null, 1, 1],
      ["i:l1", "Suspensão", "Amortecedor dianteiro", "irregular", "Buchas com desgaste", 1, 2, 1], ["i:l2", "elétrica", "Bateria", "ok", "Saúde de 113%, CCA 950", null, 0, 0],
      ["i:l3", "", "", "pendente", "", null, 0, 0], ["s:r3", "Carroceria", "Lona", "irregular", "Rasgada", 3, 1, 1]]);
  igual("em sistemas: os do checklist na ordem dele, os outros na ordem em que apareceram; \"elétrica\" e \"Elétrica\" são o mesmo sistema",
    R.emSistemas(regs).map((g) => [g.sistema, g.registros.length, g.irregularidades]),
    [["Freios", 1, 0], ["Elétrica", 2, 1], ["Suspensão", 1, 1], ["Sem sistema", 1, 0], ["Carroceria", 1, 1]]);
  igual("o número de cada irregularidade (o mesmo no relatório, na ficha e na fila do PCM): na ordem dos registros, sistema por sistema",
    [...R.numerosDasIrregularidades(doc)], [["r2", 1], ["r1", 2], ["r3", 3]]);
  const c = R.contar(doc);
  igual("as contas em três partes que não se somam: os registros (o incompleto à parte), o checklist de referência e as irregularidades",
    c, { registros: 5, registrosOk: 2, registrosIrregulares: 3, registrosNA: 0, registrosLivres: 3, incompletos: 1,
      checklistTotal: 3, checklistAvaliados: 2, checklistNA: 0, checklistNaoAvaliados: 1,
      irregularidades: 3, irrChecklist: 1, irrAdicionais: 2, p1: 1, p2: 0, p3: 1, semPrioridade: 1, fotos: 5 });
  // a vista inspecoes_resumo do sql/10 (o banco só tem o que subiu: o registro incompleto fica no aparelho)
  const doResumo = R.contarDoResumo({ registros: 4, irr_soltas: 1, itens_ok: 2, itens_irregulares: 2, itens_na: 0, registros_livres: 2,
    checklist_total: 3, checklist_avaliados: 2, irr_checklist: 1, irr_adicionais: 2, irr_p1: 1, irr_p2: 0, irr_p3: 1, fotos: 5, irr_concluidas: 0 });
  const chaves = ["registros", "registrosOk", "registrosIrregulares", "registrosNA", "registrosLivres", "checklistTotal", "checklistAvaliados",
    "irregularidades", "irrChecklist", "irrAdicionais", "p1", "p2", "p3", "semPrioridade", "fotos"];
  igual("e as mesmas contas a partir da linha da vista inspecoes_resumo (a lista do Histórico)", chaves.map((k) => doResumo[k]), chaves.map((k) => c[k]));
  const antigo = R.contarDoResumo({ itens_total: 3, itens_ok: 1, itens_irregulares: 1, itens_na: 1, itens_pendentes: 0,
    irr_checklist: 2, irr_adicionais: 1, irr_p1: 1, irr_p2: 1, irr_p3: 1, fotos: 2 });
  igual("a linha de antes do sql/10 (a inspeção do checklist inteiro): os itens respondidos e as adicionais são os registros",
    [antigo.registros, antigo.registrosLivres, antigo.checklistTotal, antigo.checklistAvaliados, antigo.irregularidades, antigo.semPrioridade],
    [4, 1, 3, 2, 3, 0]);

  // o que falta para concluir: as regras do gatilho do sql/10, e a do aparelho (o registro livre incompleto)
  const fal = R.faltasParaConcluir(doc);
  igual("o que falta: a irregularidade sem descrição e prioridade, o registro livre sem sistema, componente e condição — o item do checklist sem avaliação não impede",
    fal.map((f) => [f.tipo, f.chave, f.curto]),
    [["irregularidade_incompleta", "c:k3", "falta a descrição e a prioridade da irregularidade"], ["registro_incompleto", "i:l3", "falta o sistema, o componente e a condição"]]);
  igual("a frase é a do banco (\"Ainda não dá para concluir: …\")", R.fraseDasFaltas(fal),
    "Ainda não dá para concluir: 1 registro sem sistema, componente ou condição; 1 irregularidade sem descrição ou prioridade.");
  igual("o checklist pela metade conclui: um OK já é registro", R.faltasParaConcluir({ itens: [doCk("c1", "k1", "Freios", 1, "Lonas", 1, "ok"),
    doCk("c2", "k2", "Freios", 1, "Tambor", 2, "pendente")], irregularidades: [] }), []);
  igual("sem nenhum registro, não conclui", R.fraseDasFaltas(R.faltasParaConcluir({ itens: [doCk("c2", "k2", "Freios", 1, "Tambor", 2, "pendente")] })),
    "Ainda não dá para concluir: a inspeção ainda não tem nenhum registro.");
  igual("o \"não se aplica\" sem o porquê, o irregular sem a irregularidade e a irregularidade presa a registro que não está irregular",
    [R.faltasParaConcluir({ itens: [doCk("c1", "k1", "Freios", 1, "Lonas", 1, "na", { justificativa: "  " })] }).map((f) => f.tipo),
      R.faltasParaConcluir({ itens: [livre("l9", "Cabine", "Saia lateral", "irregular", "x")] }).map((f) => f.tipo),
      R.faltasParaConcluir({ itens: [livre("l9", "Cabine", "Saia lateral", "ok", "x")],
        irregularidades: [{ id: "r9", item_id: "l9", origem: "adicional", descricao: "Solta", prioridade: 2 }] }).map((f) => f.tipo)],
    [["na_sem_justificativa"], ["irregular_sem_registro"], ["irregularidade_solta"]]);
  igual("e no plural", R.fraseDasFaltas(["registro_incompleto", "registro_incompleto", "na_sem_justificativa", "na_sem_justificativa", "irregular_sem_registro",
    "irregular_sem_registro", "irregularidade_incompleta", "irregularidade_incompleta", "irregularidade_solta", "irregularidade_solta"].map((tipo) => ({ tipo }))),
  "Ainda não dá para concluir: 2 registros sem sistema, componente ou condição; 2 \"não se aplica\" sem o porquê; 2 registros irregulares sem a descrição da irregularidade; " +
    "2 irregularidades sem descrição ou prioridade; 2 irregularidades presas a registro que não está irregular.");
  const sql10 = await readFile(resolve(RAIZ, "sql/10_inspecao_livre.sql"), "utf8");
  const frasesDoBanco = ["Ainda não dá para concluir: %.", "a inspeção ainda não tem nenhum registro", "\"não se aplica\" sem o porquê",
    "sem a descrição da irregularidade", "'registro irregular' else 'registros irregulares'", "sem descrição ou prioridade", "a registro que não está irregular"];
  const semFrase = frasesDoBanco.filter((f) => !sql10.includes(f));
  ok("o banco diz as mesmas palavras (o gatilho do sql/10)", !semFrase.length, semFrase.join(" | "));

  // o Histórico: filtros da tela
  const linhas = [{ frota: "F-101", inspetor: "Igor", situacao: "concluida", irr_p1: 1, irr_p2: 0, irr_p3: 0, programacao_id: "P1" },
    { frota: "1010", inspetor: "Iara", situacao: "rascunho", irr_p1: 0, irr_p2: 2, irr_p3: 0, programacao_id: null },
    { frota: "T-202", inspetor: "Igor", situacao: "concluida", irr_p1: 0, irr_p2: 0, irr_p3: 0 }];
  igual("os filtros do Histórico: frota pelo número (101 acha a F-101 e a 1010), inspetor, situação, prioridade, programada ou não",
    [R.filtrarInspecoes(linhas, { frota: "101" }).length, R.filtrarInspecoes(linhas, { inspetor: "Igor" }).length,
      R.filtrarInspecoes(linhas, { situacao: "rascunho" }).length, R.filtrarInspecoes(linhas, { prioridade: "1" }).map((l) => l.frota),
      R.filtrarInspecoes(linhas, { prioridade: "2", inspetor: "Igor" }).length, R.filtrarInspecoes(linhas, { programada: "sim" }).map((l) => l.frota),
      R.filtrarInspecoes(linhas, { programada: "nao" }).length], [2, 2, 1, ["F-101"], 0, ["F-101"], 2]);
  igual("o caminho do relatório no bucket (relatorios/<inspeção>/…, como a política do Storage pede) e o nome do arquivo baixado",
    [R.caminhoRelatorio("abc", "INS-2026-0007", 2, 3), R.nomeDoPDF({ numero: "INS-2026-0007", frota: "F 101/A" }, 2)],
    ["relatorios/abc/INS-2026-0007-v2-3.pdf", "INS-2026-0007-frota-F-101-A-v2.pdf"]);
  ok("o id que nasce no aparelho é um uuid v4", /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(R.novoId()));
  igual("prioridade: só 1, 2 ou 3", [R.prioridadeValida("2"), R.prioridadeValida(0), R.prioridadeValida(null), R.prioridadeValida(4), R.rotuloPrioridade(1), R.rotuloPrioridade(null)],
    [2, null, null, null, "P1", "Sem prioridade"]);
  igual("as sete situações do tratamento, na ordem do pedido", R.SITUACOES.map((s) => s[1]),
    ["Aguardando análise", "Em tratativa", "Aguardando material", "Aguardando fornecedor", "Aguardando programação", "Concluída", "Em observação"]);
  igual("a forma da inspeção, para mostrar (a de antes do sql/10 era a do checklist)",
    [R.rotuloModo({ modo: "livre" }), R.rotuloModo({ modo: "checklist" }), R.rotuloModo({}), R.rotuloModo({ origem: "importada", modo: "livre" })],
    ["Livre", "Checklist de referência", "Checklist de referência", "Relatório antigo"]);

  // as regras do banco e as do site dizem a mesma coisa: os limites do sql/09 são os da tela
  const sql09 = await readFile(resolve(RAIZ, "sql/09_inspecoes.sql"), "utf8");
  const limiteSQL = (col) => Number((sql09.match(new RegExp(`\\b${col}\\s+text[^\\n]*length\\(([^)]*)\\)+\\s*(?:<=|between 1 and)\\s*(\\d+)`)) || [])[2]);
  const difs = ["local", "obs_gerais", "justificativa", "observacao", "descricao", "analise", "encaminhamento", "responsavel", "fornecedor", "os_protheus", "componente", "grupo", "frota"]
    .filter((k) => limiteSQL(k) !== R.LIMITES[k]).map((k) => `${k}: banco ${limiteSQL(k)}, site ${R.LIMITES[k]}`);
  ok("os limites de texto do site são os do banco (sql/09)", !difs.length, difs.join("; "));
  const sitSQL = [...(sql09.match(/situacao\s+text not null default 'aguardando_analise' check \(situacao in \(([^)]*)\)/) || ["", ""])[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  igual("as situações do tratamento são as do banco", sitSQL, R.SITUACOES.map((s) => s[0]));

  // o rascunho no aparelho (sem banco: os testes não falam com a rede)
  await entrarComo("Mateus");
  const B = await import("../js/inspecoes/banco.js");
  const lv = await B.Rascunho.nova({ frota: " f-101 ", frota_na_lista: true, data: "2026-12-15", local: "Pátio",
    programacao: { id: "P1", mes: "Dez-26", dia_parada: "2026-12-20", vence: "2026-12-31" } });
  igual("a inspeção livre nasce no aparelho: sem checklist, ligada à programação (com a data prevista dela: o dia da parada), o inspetor é quem entrou",
    [lv.doc.frota, lv.doc.modo, lv.doc.itens.length, lv.doc.inspetor, lv.doc.programacao_id, lv.doc.programacao_mes, lv.doc.programacao_dia, lv.doc.no_banco, lv.doc.situacao],
    ["F-101", "livre", 0, "Mateus", "P1", "Dez-26", "2026-12-20", false, "rascunho"]);
  const a = lv.novoRegistro({ sistema: "Suspensão", componente: "Amortecedor dianteiro", resultado: "irregular" });
  lv.mudarRegistro(a, { descricao: "Buchas com desgaste", observacaoTecnica: "Necessária substituição", prioridade: "1" });
  const b = lv.novoRegistro({ sistema: "Elétrica", componente: "Bateria", resultado: "ok" });
  lv.mudarRegistro(b, { descricao: "Saúde de 113%, CCA 950" });
  const s = lv.novoRegistro({ sistema: "Estrutura da cabine" });
  igual("os registros livres: a irregularidade com a descrição, a observação técnica e a prioridade; o OK com a descrição; o que ainda não tem componente nem condição espera no aparelho",
    [lv.registro(a).descricao, lv.registro(a).observacaoTecnica, lv.registro(a).prioridade, lv.doc.irregularidades[0].origem, lv.registro(b).descricao,
      lv.incompletos(), lv.faltas().map((f) => f.tipo)],
    ["Buchas com desgaste", "Necessária substituição", 1, "adicional", "Saúde de 113%, CCA 950", 1, ["registro_incompleto"]]);
  lv.mudarRegistro(s, { componente: "Saia lateral", resultado: "irregular" });
  lv.mudarRegistro(s, { descricao: "Fixação comprometida" });
  igual("a irregularidade sem prioridade ainda não conclui (e a tela diz o que falta dentro do registro)", lv.faltas().map((f) => [f.tipo, f.chave, f.curto]),
    [["irregularidade_incompleta", s, "falta a prioridade da irregularidade"]]);
  lv.mudarRegistro(s, { prioridade: 2 });
  igual("completos: nada falta, e as contas não misturam registros e irregularidades",
    [lv.faltas().length, lv.contas().registros, lv.contas().registrosOk, lv.contas().irregularidades, lv.contas().p1, lv.contas().p2], [0, 3, 1, 2, 1, 1]);
  let pediu = null;
  try { lv.mudarRegistro(s, { resultado: "ok" }); } catch (e) { pediu = e.precisaConfirmar; }
  igual("tirar a Irregularidade de um registro preenchido pede confirmação (a tela pergunta)", pediu, true);
  lv.mudarRegistro(s, { resultado: "ok" }, { confirmar: true });
  igual("confirmado, a irregularidade sai e a descrição fica no registro (no campo Descrição do OK)",
    [lv.registro(s).resultado, lv.registro(s).descricao, lv.doc.irregularidades.length], ["ok", "Fixação comprometida", 1]);
  lv.apagarRegistro(s);
  igual("apagar o registro livre: ele sai da inspeção", [lv.registros().length, lv.contas().registros], [2, 2]);
  let livreNA = "";
  try { lv.mudarRegistro(b, { resultado: "na" }); } catch (e) { livreNA = e.message; }
  igual("o registro livre é OK ou Irregularidade (o \"não se aplica\" é do checklist)", livreNA, "O registro livre é OK ou Irregularidade.");
  lv.mudarProgramacao(null);
  igual("desligar da programação: a inspeção fica como não programada", [lv.doc.programacao_id, lv.doc.programacao_mes, lv.doc.programacao_dia], [null, "", null]);
  await lv.soltar();

  const lc = await B.Rascunho.nova({ frota: "F-101", data: "2026-12-15", modo: "checklist" }, { modelos, grupos, componentes: comps });
  igual("com o checklist de referência: os itens do Padrão vêm sem resposta e não precisam estar todos avaliados",
    [lc.doc.modo, lc.doc.itens.length, lc.doc.programacao_id, R.fraseDasFaltas(lc.faltas())],
    ["checklist", 3, null, "Ainda não dá para concluir: a inspeção ainda não tem nenhum registro."]);
  lc.mudarRegistro("c:c3", { resultado: "ok" });
  igual("um OK no checklist já conclui (os outros ficam sem avaliação, à parte nas contas)",
    [lc.faltas().length, lc.contas().checklistAvaliados, lc.contas().checklistNaoAvaliados], [0, 1, 2]);
  lc.mudarRegistro("c:c2", { resultado: "na" });
  igual("o \"não se aplica\" sem o porquê não conclui", lc.faltas().map((f) => f.tipo), ["na_sem_justificativa"]);
  lc.mudarRegistro("c:c2", { descricao: "Sem o sensor neste modelo" });
  const fora = lc.novoRegistro({ sistema: "motor", componente: "Coxim", resultado: "irregular" });
  lc.mudarRegistro(fora, { descricao: "Coxim trincado", prioridade: 3 });
  igual("o componente que não está no checklist entra no mesmo sistema, como registro livre (\"motor\" é o Motor)",
    [lc.contas().registros, lc.contas().registrosLivres, lc.contas().irrAdicionais, R.emSistemas(lc.registros()).map((g) => [g.sistema, g.registros.length])],
    [3, 1, 1, [["Motor", 2], ["Freios", 1]]]);
  lc.mudarRegistro("c:c2", { descricao: "" });
  let falta = "";
  try { await lc.concluir(); } catch (e) { falta = e.message; }
  igual("concluir com o que falta: recusado aqui, antes do banco, com a frase dele", falta, "Ainda não dá para concluir: 1 \"não se aplica\" sem o porquê.");
  await lc.soltar();
}

titulo("Inspeções × Preventivas (16/12/2026): a programação mensal das inspeções (js/inspecoes/programacao.js)");
{
  const P = await import("../js/inspecoes/programacao.js");
  const plano = [
    { id: "P1", frota: "T-101", mes: "Dez-26", inspecao: true, dia_parada: "2026-12-10", parada_orig: "2026-12-10", reprog_parada: 0 },
    { id: "P2", frota: "T-101", mes: "Dez-26", inspecao: true, dia_parada: "2026-12-20", parada_orig: "2026-12-12", reprog_parada: 1 },
    { id: "P3", frota: "T-202", mes: "Dez-26", inspecao: true, dia_parada: "2026-12-05", reprog_parada: 0 },
    { id: "P4", frota: "T-303", mes: "Dez-26", inspecao: true, realizada_em: "2026-12-02" },
    { id: "P5", frota: "T-404", mes: "Dez-26", inspecao: true, cancelada: true },
    { id: "P6", frota: "T-505", mes: "Dez-26", inspecao: true, dia_parada: "2026-12-18" },
    { id: "P7", frota: "T-606", mes: "Dez-26", inspecao: true, adiada: true },
    { id: "PX", frota: "T-101", mes: "Dez-26", inspecao: false },
    { id: "P9", frota: "T-101", mes: "Jan-27", inspecao: true, vence: "2027-01-31" },
  ];
  const insps = [
    { id: "i1", programacao_id: "P1", situacao: "concluida", concluida_em: "2026-12-11T13:00:00Z", data: "2026-12-10" },
    { id: "i2", programacao_id: "P6", situacao: "rascunho", data: "2026-12-15" },
    { id: "i3", programacao_id: null, situacao: "concluida", data: "2026-12-14", concluida_em: "2026-12-14T12:00:00Z" },
    { id: "i4", programacao_id: "P3", situacao: "descartada" },
  ];
  const pm = P.programacaoDoMes(plano, insps, "Dez-26", "2026-12-15");
  igual("cada inspeção do plano numa situação só, na ordem da data prevista (a cancelada no fim, à parte); a prevista fica, a efetiva é à parte",
    pm.linhas.map((l) => [l.p.id, l.situacao, l.prevista, l.efetiva, l.original]),
    [["P3", "Atrasada", "2026-12-05", "", ""], ["P1", "Concluída", "2026-12-10", "2026-12-11", ""], ["P6", "Em andamento", "2026-12-18", "", ""],
      ["P2", "Reprogramada", "2026-12-20", "", "2026-12-12"], ["P4", "Concluída", "", "2026-12-02", ""], ["P7", "Reprogramada", "", "", ""], ["P5", "Cancelada", "", "", ""]]);
  igual("a conta do mês: as cinco somam o total, sem contar duas vezes; a cancelada à parte; a feita sem programação, à parte também",
    [pm.conta, pm.naoProgramadas.map((i) => i.id)],
    [{ total: 6, "Pendente": 0, "Em andamento": 1, "Concluída": 2, "Atrasada": 1, "Reprogramada": 2, canceladas: 1 }, ["i3"]]);
  igual("o vínculo é a programação, não a frota no mês: a T-101 tem duas no mês e só a ligada ficou concluída; a baixa dada à mão vem marcada sem o registro",
    [pm.linhas.find((l) => l.p.id === "P2").inspecao, pm.linhas.find((l) => l.p.id === "P4").semRegistro, pm.linhas.find((l) => l.p.id === "P1").inspecao.id],
    [null, true, "i1"]);
  igual("as programações abertas da frota para ligar a inspeção que vai começar: a do mês primeiro, depois as outras (a concluída e a de outra frota não)",
    P.abertasDaFrota(plano, insps, "t101", texto.chaveFrota, "2026-12-15").map((l) => l.p.id), ["P2", "P9"]);
  igual("a situação pelo dia: pendente antes do dia previsto, atrasada depois; o mês que acabou sem conclusão também atrasa",
    [P.situacaoDe({ mes: "Dez-26", dia_parada: "2026-12-20" }, null, "2026-12-15").situacao, P.situacaoDe({ mes: "Dez-26", dia_parada: "2026-12-20" }, null, "2026-12-21").situacao,
      P.situacaoDe({ mes: "Nov-26" }, null, "2026-12-01").situacao], ["Pendente", "Atrasada", "Atrasada"]);
  igual("a data prevista: o dia da parada; sem ele, o prazo (o do service, senão o vencimento)",
    [P.dataPrevista({ vence: "2026-12-31", prazo_service: "2026-12-28", dia_parada: "2026-12-20" }), P.dataPrevista({ vence: "2026-12-31", prazo_service: "2026-12-28" }),
      P.dataPrevista({ vence: "2026-12-31" }), P.dataPrevista(null)], ["2026-12-20", "2026-12-28", "2026-12-31", ""]);
  const sql10 = await readFile(resolve(RAIZ, "sql/10_inspecao_livre.sql"), "utf8");
  ok("o banco guarda na conclusão a mesma data prevista que a tela mostra (o dia da parada; sem ele, o prazo)",
    /coalesce\(nullif\(v_dia, ''\), nullif\(v_prazo, ''\), v_vence\)/.test(sql10));
  igual("o dia da conclusão no horário de Mossoró (UTC−3), como o banco", [P.diaLocal("2026-12-16T02:00:00Z"), P.diaLocal("")], ["2026-12-15", ""]);
  igual("com uma concluída e um rascunho na mesma programação, vale a concluída; a descartada solta a programação",
    [P.inspecoesPorProgramacao([{ id: "a", programacao_id: "P1", situacao: "rascunho" }, { id: "b", programacao_id: "P1", situacao: "concluida" },
      { id: "c", programacao_id: "P2", situacao: "descartada" }])].map((m) => [m.get("P1").id, m.has("P2")])[0], ["b", false]);
  igual("os meses do plano que têm inspeção, do mais novo para o mais antigo", P.mesesDoPlano(plano), ["Jan-27", "Dez-26"]);
}

titulo("Inspeções: o Relatório Técnico em PDF (js/inspecoes/relatorio.js), só com o que foi registrado");
{
  const M = await import("../js/inspecoes/relatorio.js");
  let seq = 0;
  const em = () => new Date(Date.UTC(2026, 11, 16, 12, 0, seq)).toISOString();
  const livre = (grupo, componente, resultado, extra = {}) => ({ id: `it-${++seq}`, componente_id: null, grupo, componente, ordem_grupo: 0, ordem: 0,
    obrigatorio: false, resultado, observacao: "", justificativa: "", criado_em: em(), ...extra });
  const doCk = (cid, grupo, og, componente, o, resultado, extra = {}) => ({ id: `it-${++seq}`, componente_id: cid, grupo, componente, ordem_grupo: og, ordem: o,
    obrigatorio: true, resultado, observacao: "", justificativa: "", criado_em: em(), ...extra });
  const irr = (item, descricao, prioridade, extra = {}) => ({ id: `ir-${++seq}`, item_id: item.id, componente_id: item.componente_id,
    origem: item.componente_id ? "checklist" : "adicional", grupo: item.grupo, componente: item.componente, descricao, observacao: "", prioridade,
    situacao: "aguardando_analise", criada_em: em(), ...extra });
  const fotos = (item, n) => Array.from({ length: n }, () => ({ id: `fo-${++seq}`, item_id: item.id, criada_em: em() }));
  const base = { situacao: "concluida", frota: "F-TESTE-1", tipo_veiculo: "Cavalo mecânico", data: "2026-12-16", local: "Pátio de teste", inspetor: "Fulano",
    concluida_em: "2026-12-16T14:20:00Z", relatorios: [] };

  // a inspeção livre com os exemplos do pedido, programada
  const a1 = livre("Suspensão", "Amortecedor dianteiro", "irregular");
  const a2 = livre("Elétrica", "Bateria", "ok", { observacao: "Saúde de 113%, CCA 950" });
  const a3 = livre("Estrutura da cabine", "Saia lateral", "irregular");
  const a4 = livre("Suspensão", "Feixe de molas", "ok");
  const A = { ...base, id: "i-a", numero: "INS-2026-0001", modo: "livre", programacao_id: "P1", programacao_mes: "Dez-26", programacao_dia: "2026-12-20",
    itens: [a1, a2, a3, a4], obs_gerais: "  Veículo vazio, no pátio.  ",
    irregularidades: [irr(a1, "Buchas com desgaste", 1, { observacao: "Necessária substituição" }), irr(a3, "Fixação comprometida", 2)],
    fotos: [...fotos(a1, 2), ...fotos(a3, 1)] };
  const gerado = "2026-12-17T12:00:00Z";
  const k = M.conteudoDoRelatorio(A, { versao: 1, geradoEm: gerado });
  igual("a identificação compacta, com a programação mensal",
    k.identificacao, [["Frota", "F-TESTE-1"], ["Tipo de veículo", "Cavalo mecânico"], ["Forma da inspeção", "Livre"], ["Data da inspeção", "16/12/2026"],
      ["Local", "Pátio de teste"], ["Inspetor", "Fulano"], ["Programação mensal", "Dez-26 · prevista para 20/12/2026"],
      ["Concluída em", M.dataHoraBR(A.concluida_em)], ["Relatório gerado em", M.dataHoraBR(gerado)]]);
  igual("os registros sistema por sistema, os OK também, com o resumo de cada sistema",
    k.sistemas.map((g) => [g.sistema, g.resumo, g.registros.map((r) => [r.componente, r.condicao, r.prioridade])]),
    [["Suspensão", "2 registros · 1 com irregularidade", [["Amortecedor dianteiro", "irregular", 1], ["Feixe de molas", "ok", null]]],
      ["Elétrica", "1 registro", [["Bateria", "ok", null]]], ["Estrutura da cabine", "1 registro · 1 com irregularidade", [["Saia lateral", "irregular", 2]]]]);
  const amort = k.sistemas[0].registros[0], bat = k.sistemas[1].registros[0];
  igual("a irregularidade com o número, a prioridade, a descrição e a observação técnica; as fotos ao lado do registro; o OK com a descrição dele",
    [amort.irregularidades.map((i) => [i.n, i.prioridade, i.descricao, i.observacao]), amort.fotos.map((f) => f.n), amort.fotosNoAnexo,
      [bat.descricao, bat.rotuloDescricao, bat.foraDoChecklist]],
    [[[1, 1, "Buchas com desgaste", "Necessária substituição"]], [1, 2], [], ["Saúde de 113%, CCA 950", "Descrição", false]]);
  igual("a síntese em frases feitas só com as contas: registros de um lado, irregularidades do outro",
    k.frases, ["Inspeção da frota F-TESTE-1 (Cavalo mecânico) em 16/12/2026, em Pátio de teste, por Fulano, na forma livre.",
      "Foram registrados 4 componentes em 3 sistemas: 2 OK e 2 com irregularidade.", "Foram registradas 2 irregularidades: 1 P1 e 1 P2.", "Foram registradas 3 fotos."]);
  igual("e as tabelas da síntese (sem a do checklist na inspeção livre)",
    k.tabelas.map((t) => [t.titulo, t.linhas.map(([r, n]) => `${r}: ${n}`)]),
    [["Componentes registrados", ["Total: 4", "OK: 2", "Com irregularidade: 2", "Não se aplica: 0"]],
      ["Irregularidades", ["Total: 2", "Prioridade 1: 1", "Prioridade 2: 1", "Prioridade 3: 0"]]]);
  igual("as prioridade 1 em destaque, com o número e onde estão", k.p1, [{ n: 1, sistema: "Suspensão", componente: "Amortecedor dianteiro", descricao: "Buchas com desgaste" }]);
  igual("sem nada do PCM ainda: sem a parte do acompanhamento; as considerações finais são as do inspetor, como ele escreveu",
    [k.acompanhamento, k.consideracoes, k.notaFinal], [[], "Veículo vazio, no pátio.", ["Este relatório reproduz os registros da inspeção, sem acrescentar diagnóstico.",
      `Versão 1, gerada em ${M.dataHoraBR(gerado)} a partir da inspeção concluída em ${M.dataHoraBR(A.concluida_em)}.`]]);
  igual("as fotos numeradas na ordem em que aparecem, com a legenda de onde são",
    k.fotos.map((f) => f.legenda), ["Foto 1 · Suspensão · Amortecedor dianteiro (Irregularidade 1)", "Foto 2 · Suspensão · Amortecedor dianteiro (Irregularidade 1)",
      "Foto 3 · Estrutura da cabine · Saia lateral (Irregularidade 2)"]);

  // com o checklist de referência, não programada: o que ficou sem avaliação à parte, e o registro fora do checklist marcado
  const bi = [doCk("c1", "Motor", 10, "Sensor de fase", 10, "ok"), doCk("c2", "Motor", 10, "Correia", 20, "irregular"),
    doCk("c3", "Freios", 20, "Maneco", 10, "na", { justificativa: "Freio elétrico" }), doCk("c4", "Freios", 20, "Lonas", 20, "pendente"),
    doCk("c5", "Hidráulico", 30, "Mangueiras", 10, "pendente"), doCk("c6", "Hidráulico", 30, "Bomba", 20, "pendente")];
  const bl = livre("freios", "Tambor traseiro", "ok");
  const kb = M.conteudoDoRelatorio({ ...base, id: "i-b", numero: "INS-2026-0002", modo: "checklist", programacao_id: null, itens: [...bi, bl],
    irregularidades: [irr(bi[1], "Trinca", 3)], fotos: [], obs_gerais: "" }, { versao: 1, geradoEm: gerado });
  igual("o checklist de referência: a forma e a não programada na identificação; a frase do checklist; o que ficou sem avaliação, por sistema",
    [kb.identificacao[2][1], kb.identificacao[6], kb.frases[1], kb.frases[2], kb.naoAvaliados],
    ["Checklist de referência", ["Programação mensal", "Não programada (extraordinária)"],
      "Foram registrados 4 componentes em 2 sistemas: 2 OK, 1 com irregularidade e 1 não se aplica.",
      "Do checklist de referência (6 componentes), 2 foram avaliados, 1 não se aplica e 3 ficaram sem avaliação. 1 componente foi registrado fora do checklist.",
      [{ sistema: "Freios", componentes: ["Lonas"] }, { sistema: "Hidráulico", componentes: ["Mangueiras", "Bomba"] }]]);
  igual("o \"não se aplica\" com a justificativa; o de fora do checklist no sistema dele, marcado",
    kb.sistemas.map((g) => [g.sistema, g.registros.map((r) => [r.componente, r.condicao, r.descricao, r.rotuloDescricao, r.foraDoChecklist])]),
    [["Motor", [["Sensor de fase", "ok", "", "Descrição", false], ["Correia", "irregular", "", "Descrição", false]]],
      ["Freios", [["Maneco", "na", "Freio elétrico", "Justificativa", false], ["Tambor traseiro", "ok", "", "Descrição", true]]]]);
  igual("a tabela do checklist, à parte da dos registros", kb.tabelas[1].linhas.map(([r, n]) => `${r}: ${n}`),
    ["No checklist: 6", "Avaliados: 2", "Não se aplica: 1", "Sem avaliação: 3"]);
  igual("a inspeção de antes do vínculo com a programação não diz nada dela", M.conteudoDoRelatorio({ ...base, itens: [a2], irregularidades: [], fotos: [] }, { versao: 1 })
    .identificacao.map(([r]) => r).includes("Programação mensal"), false);

  // muitas fotos: as 4 primeiras de cada registro ao lado dele, as outras no anexo (cada foto aparece uma vez só)
  const c1 = livre("Pneus", "Pneu dianteiro esquerdo", "irregular"), c2 = livre("Carroceria", "Para-choque", "irregular");
  const kc = M.conteudoDoRelatorio({ ...base, modo: "livre", itens: [c1, c2], irregularidades: [irr(c1, "Desgaste", 1), irr(c2, "Amassado", 3)],
    fotos: [...fotos(c1, 7), ...fotos(c2, 3)] }, { versao: 1, geradoEm: gerado });
  igual("7 fotos num registro: 4 ao lado e 3 no anexo; as do registro seguinte continuam a numeração",
    [kc.sistemas.map((g) => g.registros.map((r) => [r.fotos.map((f) => f.n), r.fotosNoAnexo])), kc.anexo.map((f) => f.n), kc.frases[3]],
    [[[[[1, 2, 3, 4], [5, 6, 7]]], [[[8, 9, 10], []]]], [5, 6, 7], "Foram registradas 10 fotos."]);

  // a versão 2, com o acompanhamento do PCM
  const kE = M.conteudoDoRelatorio({ ...A, relatorios: [{ versao: 1, situacao: "pronto" }], irregularidades: A.irregularidades.map((r, i) => i === 0
    ? { ...r, situacao: "em_tratativa", responsavel: "Lucas", encaminhamento: "Trocar na próxima parada", os_protheus: "123456", proxima_parada: true,
      tratada_por: "Lucas", tratada_em: "2026-12-17T10:00:00Z" } : r) }, { versao: 2, geradoEm: gerado });
  igual("o acompanhamento do PCM: todas as irregularidades, na ordem delas, só quando o PCM já registrou alguma coisa",
    kE.acompanhamento.map((x) => [x.n, x.sistema, x.componente, x.situacao, x.proximaParada, x.responsavel, x.encaminhamento, x.os]),
    [[1, "Suspensão", "Amortecedor dianteiro", "Em tratativa", true, "Lucas", "Trocar na próxima parada", "123456"],
      [2, "Estrutura da cabine", "Saia lateral", "Aguardando análise", false, "", "", ""]]);
  igual("a frase do acompanhamento e a nota da versão 2 (até quando vai o tratamento; a versão 1 continua guardada)",
    [kE.frases[4], kE.notaFinal], ["No acompanhamento do PCM, 0 de 2 irregularidades estão concluídas; em aberto: 1 aguardando análise e 1 em tratativa.",
      ["Este relatório reproduz os registros da inspeção e do acompanhamento do PCM, sem acrescentar diagnóstico.",
        `Versão 2, gerada em ${M.dataHoraBR(gerado)}, com o acompanhamento do PCM registrado até ${M.dataHoraBR("2026-12-17T10:00:00Z")}. A versão 1 continua guardada no Gestão MKT.`]]);
  igual("o que conta como acompanhamento: a situação de entrada sozinha não; o responsável, a próxima parada ou outra situação sim",
    [M.temAcompanhamento({ situacao: "aguardando_analise" }), M.temAcompanhamento({ situacao: "aguardando_analise", responsavel: "Lucas" }),
      M.temAcompanhamento({ proxima_parada: true }), M.temAcompanhamento({ situacao: "concluida" })], [false, true, true, true]);
  igual("os números da hora ficam na linha da versão (a ficha compara uma versão com a outra)",
    [kE.resumoJSON.registros, kE.resumoJSON.checklist, kE.resumoJSON.irregularidades.total, kE.resumoJSON.irregularidades.concluidas,
      kE.resumoJSON.irregularidades.proxima_parada, kE.resumoJSON.irregularidades.com_os, kE.resumoJSON.fotos, kE.resumoJSON.fotos_no_anexo],
    [{ total: 4, ok: 2, irregulares: 2, na: 0, livres: 4 }, null, 2, 0, 1, 1, 3, 0]);
  const uma = M.conteudoDoRelatorio({ ...base, modo: "livre", itens: [a3], fotos: [],
    irregularidades: [irr(a3, "Gasta", 3, { situacao: "aguardando_material", tratada_em: "2026-12-17T09:00:00Z" })] }, { versao: 2, geradoEm: gerado });
  igual("uma irregularidade, nenhuma foto: o singular, e a situação dela no acompanhamento",
    uma.frases.slice(1), ["Foi registrado 1 componente em 1 sistema: 0 OK e 1 com irregularidade.", "Foi registrada 1 irregularidade: 1 P3.",
      "Nenhuma foto foi registrada.", "No acompanhamento do PCM, a irregularidade está em aberto (aguardando material)."]);
  const nada = M.conteudoDoRelatorio({ ...base, modo: "livre", itens: [a4], irregularidades: [], fotos: [], obs_gerais: "" }, { versao: 1, geradoEm: gerado });
  igual("sem irregularidade: a frase diz que não houve, sem destaque de P1 nem acompanhamento",
    [nada.frases.slice(2), nada.p1, nada.acompanhamento, nada.consideracoes], [["Nenhuma irregularidade foi registrada.", "Nenhuma foto foi registrada."], [], [], ""]);
  igual("o texto da programação: a de antes do vínculo não diz nada; a não programada é extraordinária",
    [M.textoProgramacao({}), M.textoProgramacao({ programacao_id: null }), M.textoProgramacao({ programacao_id: "P", programacao_mes: "Dez-26" })],
    ["", "Não programada (extraordinária)", "Dez-26"]);

  // as versões
  const agora = Date.parse("2026-12-15T12:00:00Z");
  igual("gerando há mais de 3 minutos: parou (outro pode retomar); pronto nunca é 'parado'",
    [M.gerandoParado({ situacao: "gerando", gerado_em: "2026-12-15T11:59:00Z" }, agora), M.gerandoParado({ situacao: "gerando", gerado_em: "2026-12-15T11:56:00Z" }, agora),
      M.gerandoParado({ situacao: "gerando", gerado_em: "" }, agora), M.gerandoParado({ situacao: "pronto", gerado_em: "2026-12-14T00:00:00Z" }, agora)],
    [false, true, true, false]);
  const irrsE = [{ tratada_em: "2026-12-17T10:00:00Z" }, { tratada_em: null }];
  const vn = (rels) => { const x = M.versaoNovaCabe({ relatorios: rels, irregularidades: irrsE }); return [x.cabe, x.mudaram, x.ultima && x.ultima.versao]; };
  igual("a versão nova cabe só quando o tratamento mudou depois da última versão pronta",
    [vn([]), vn([{ versao: 1, situacao: "gerando", gerado_em: "2026-12-17T09:30:00Z" }]),
      vn([{ versao: 1, situacao: "pronto", gerado_em: "2026-12-17T09:30:00Z" }]), vn([{ versao: 1, situacao: "pronto", gerado_em: "2026-12-17T10:30:00Z" }])],
    [[false, 0, null], [false, 0, 1], [true, 1, 1], [false, 0, 1]]);
  igual("o texto do PDF fica na fonte dele (Latin-1): aspas e travessões trocados, o resto sai",
    M.pdfTxt("“Olá” – teste… • ok ✓"), "\"Olá\" - teste... · ok ");

  // o desenho, com o jsPDF e o AutoTable do vendor/ (como no navegador, numa caixa de areia do node)
  const vm = await import("node:vm");
  const caixaPDF = { navigator: { userAgent: "node" }, console, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, URL };
  caixaPDF.window = caixaPDF; caixaPDF.self = caixaPDF; caixaPDF.globalThis = caixaPDF;
  vm.createContext(caixaPDF);
  vm.runInContext(await readFile(resolve(RAIZ, "vendor/jspdf.umd.min.js"), "utf8"), caixaPDF);
  vm.runInContext(await readFile(resolve(RAIZ, "vendor/jspdf.plugin.autotable.min.js"), "utf8"), caixaPDF);
  const jsPDF = caixaPDF.jspdf.jsPDF;
  // de 1 a 60 registros em 8 sistemas, com texto curto e longo, OK e irregularidade, de 0 a 7 fotos: nenhum sistema
  // fica sozinho no pé da página (vai com o primeiro registro dele) e nenhum registro passa do pé
  const SIS = ["Motor", "Transmissão", "Freios", "Suspensão", "Direção", "Elétrica", "Cabine", "Carroceria"];
  const problemas = [];
  let paginas = 0, continuacoes = 0;
  for (const n of [1, 3, 7, 12, 20, 33, 47, 60]) {
    const its = [], irs = [], fs = [];
    for (let i = 0; i < n; i++) {
      const it = livre(SIS[i % 8], `Componente ${i + 1}`, i % 4 === 1 ? "irregular" : "ok", { observacao: i % 3 ? "" : "Texto de teste. ".repeat(1 + (i % 9)) });
      its.push(it);
      if (it.resultado === "irregular") irs.push(irr(it, "Irregularidade de teste. ".repeat(1 + (i % 5)), 1 + (i % 3), { observacao: i % 2 ? "Observação técnica de teste." : "" }));
      fs.push(...fotos(it, [0, 1, 2, 3, 0, 5, 0, 7][i % 8]));
    }
    const kk = M.conteudoDoRelatorio({ ...base, numero: "INS-2026-0099", modo: "livre", programacao_id: null, itens: its, irregularidades: irs, fotos: fs },
      { versao: 1, geradoEm: gerado });
    const ev = [];
    const doc = M.desenhar(jsPDF, kk, new Map(), null, { aoDesenhar: (e) => ev.push(e) });
    paginas = Math.max(paginas, doc.getNumberOfPages());
    const regsD = ev.filter((e) => e.tipo === "registro");
    if (regsD.length !== n) problemas.push(`${n}: ${regsD.length} registros desenhados`);
    ev.forEach((e, i) => {
      if (e.tipo === "sistema" && e.continuacao) continuacoes++;
      if (e.tipo === "sistema" && (!ev[i + 1] || ev[i + 1].tipo !== "registro" || ev[i + 1].pagina !== e.pagina)) problemas.push(`${n}: ${e.sistema} sozinho no pé da página ${e.pagina}`);
    });
    for (const e of regsD) if (e.y < 24 - 0.01 || e.y + e.h > 297 - 18 + 0.01) problemas.push(`${n}: registro fora da área na página ${e.pagina} (${e.y.toFixed(1)} + ${e.h.toFixed(1)})`);
  }
  ok("de 1 a 60 registros, com fotos ao lado e no anexo: nenhum sistema fica sozinho no pé da página, nenhum registro passa do pé, e o sistema que continua repete a faixa",
    !problemas.length && paginas > 5 && continuacoes > 0, problemas.join("; ") || `${paginas} páginas, ${continuacoes} continuações`);
  const alturas = [];
  M.desenhar(jsPDF, M.conteudoDoRelatorio({ ...base, modo: "livre", itens: [livre("Motor", "Correia", "ok"), livre("Motor", "Coxim", "ok", { observacao: "Conferido." })],
    irregularidades: [], fotos: [] }, { versao: 1 }), new Map(), null, { aoDesenhar: (e) => { if (e.tipo === "registro") alturas.push(e.h); } });
  ok("o OK sem texto e sem foto fica numa linha só (o relatório de um checklist inteiro não vira dez páginas de OK)",
    alturas.length === 2 && alturas[0] < 11 && alturas[1] > 18, alturas.map((h) => h.toFixed(1)).join(" e "));
  const saida = M.desenhar(jsPDF, kE, new Map(), null).output();
  igual("o PDF: o número e a versão no título do arquivo, a frota no assunto",
    [(saida.match(/\/Title \(([^)]*)\)/) || [])[1], (saida.match(/\/Subject \(([^)]*)\)/) || [])[1]],
    ["Relatório Técnico de Inspeção INS-2026-0001 - versão 2", "Frota F-TESTE-1"]);
}

titulo("sw.js e as páginas — o que funciona sem rede, e o que a página deixa rodar");
{
  const { readdir } = await import("node:fs/promises");
  const { existsSync } = await import("node:fs");
  const sw = await readFile(resolve(RAIZ, "sw.js"), "utf8");
  const lista = [...sw.slice(sw.indexOf("const ARQUIVOS"), sw.indexOf("];")).matchAll(/"\.\/([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
  const doSite = (await readdir(resolve(RAIZ, "js"), { recursive: true })).filter((f) => f.endsWith(".js")).map((f) => "js/" + f)
    .concat((await readdir(resolve(RAIZ, "css"))).map((f) => "css/" + f), ["index.html", "os.html"]);
  const faltam = doSite.filter((f) => !lista.includes(f));
  ok("todo arquivo de js/, css/ e as páginas estão no sw.js (sem rede, abre a versão inteira)", !faltam.length, faltam.join(", "));
  const sumidos = lista.filter((f) => !existsSync(resolve(RAIZ, f)));
  ok("e tudo o que o sw.js lista existe (um nome errado derruba a instalação inteira)", !sumidos.length, sumidos.join(", "));
  for (const pag of ["index.html", "os.html"]) {
    const h = await readFile(resolve(RAIZ, pag), "utf8");
    const csp = (h.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1] || "";
    ok(`${pag}: a política de conteúdo só deixa rodar script do próprio site, sem eval`,
      /script-src 'self';/.test(csp) && !/unsafe-eval/.test(csp) && /object-src 'none'/.test(csp), csp);
    ok(`${pag}: nenhum script escrito dentro do HTML (a política o barraria)`, !/<script(?![^>]*\bsrc=)[^>]*>/.test(h));
  }
}

titulo("o CSS — as chaves, e o :hover do painel só com mouse");
{
  const { readdir } = await import("node:fs/promises");
  // sem os comentários e sem o que está entre aspas (o content: " ↓" e os [aria-sort="..."])
  const limpo = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"]*"|'[^']*'/g, '""');
  // (24/11/2026) uma linha que sobrou de uma regra apagada, com a "}" dela, fazia o navegador jogar fora a regra seguinte
  for (const f of (await readdir(resolve(RAIZ, "css"))).filter((x) => x.endsWith(".css"))) {
    let p = 0, solta = false;
    for (const ch of limpo(await readFile(resolve(RAIZ, "css", f), "utf8"))) { if (ch === "{") p++; else if (ch === "}" && --p < 0) { solta = true; p = 0; } }
    ok(`css/${f}: toda chave que abre fecha, e nenhuma fecha sobrando (a sobra apaga a regra seguinte sem aviso)`, !solta && p === 0, `profundidade no fim: ${p}${solta ? ", uma } sobrando" : ""}`);
  }
  // (24/11/2026) no tablet o :hover prende no último lugar tocado: no painel, a barra ficava acesa e as outras apagadas
  // depois de rolar. Todo :hover do css/os.css fica dentro de @media (hover: hover); no toque o destaque é o .tocada.
  const t = limpo(await readFile(resolve(RAIZ, "css/os.css"), "utf8"));
  const pilha = [], soltos = [];
  let ini = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "{") {
      const prel = t.slice(ini, i).trim();
      if (!prel.startsWith("@") && prel.includes(":hover") && !pilha.some((q) => /^@media[^{]*\(\s*hover\s*:\s*hover\s*\)/.test(q))) soltos.push(prel.slice(0, 80));
      pilha.push(prel);
      ini = i + 1;
    } else if (t[i] === "}") { pilha.pop(); ini = i + 1; } else if (t[i] === ";") ini = i + 1;
  }
  ok("css/os.css: todo :hover fica dentro de @media (hover: hover) (no toque ele prende no último lugar tocado)", !soltos.length, soltos.join(" | "));
  ok("e o toque tem o destaque dele: a coluna e a fatia da dica aberta (.tocada)",
    /\.graf svg:has\(\.col\.tocada\) \.col:not\(\.tocada\)/.test(t) && /\.rosca svg:has\(\.fatia\.tocada\) \.fatia:not\(\.tocada\)/.test(t));
}

titulo("as cores — o contraste nos dois temas (30/12/2026, a etapa 12; js/cores.js)");
{
  const C = await import("../js/cores.js");
  igual("o contraste: o branco com o preto é 21; a cor com ela mesma, 1; o #rgb e o rgb() se leem",
    [C.contraste("#fff", "#000").toFixed(2), C.contraste("#3987e5", "#3987e5").toFixed(2), C.contraste("rgb(255, 255, 255)", "#000000").toFixed(2), C.contraste("x", "#000")],
    ["21.00", "1.00", "21.00", null]);
  igual("a tinta do número: na barra clara, a escura; na escura, a branca; a que mais contrasta das duas",
    [C.tintaDe("#f9e08c").tinta, C.tintaDe("#1d4f9c").tinta, C.tintaDe("#3987e5").tinta, C.tintaDe("#2874d0").tinta], [C.TINTA_ESCURA, C.TINTA_CLARA, C.TINTA_ESCURA, C.TINTA_CLARA]);
  // as variáveis de um bloco do CSS (só as de cor em #), com o var() resolvido no mesmo tema
  const css = (f) => readFileSync(resolve(RAIZ, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const bloco = (txt, sel) => { const i = txt.indexOf(sel + " {"); if (i < 0) throw new Error("sem o bloco " + sel); return txt.slice(i, txt.indexOf("\n}", i)); };
  const vars = (b) => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()]));
  const resolver = (V) => { const r = (v, n = 0) => { const m = /^var\(--([\w-]+)(?:,\s*([^)]+))?\)$/.exec(v || ""); return !m || n > 5 ? v : r(V[m[1]] ?? m[2], n + 1); };
    return Object.fromEntries(Object.entries(V).map(([k, v]) => [k, r(v)])); };
  const site = css("css/mkt.css"), raizV = vars(bloco(site, ":root"));
  const TEMAS = { escuro: resolver(raizV), claro: resolver({ ...raizV, ...vars(bloco(site, ':root[data-tema="claro"]')) }) };
  const SUP = ["fundo", "papel", "papel2", "papel3"];
  const abaixo = (tema, cor, fundos, min) => fundos.filter((f) => !(C.contraste(TEMAS[tema][cor], TEMAS[tema][f]) >= min))
    .map((f) => `${tema} --${cor} (${TEMAS[tema][cor]}) no --${f}: ${(C.contraste(TEMAS[tema][cor], TEMAS[tema][f]) || 0).toFixed(2)}`);
  // o texto das situações passa de 4,5:1 em toda superfície e no fundo dela (o p1 a p3 são o vermelho, o âmbar e o azul)
  const texto = [["ok", "ok-fundo"], ["vencida", "vencida-fundo"], ["hoje", "hoje-fundo"], ["andando", "andando-fundo"], ["p1", "p1-fundo"], ["p2", "p2-fundo"], ["p3", "p3-fundo"]];
  const falhaT = Object.keys(TEMAS).flatMap((tm) => texto.flatMap(([c, f]) => abaixo(tm, c, [...SUP, f], 4.5)));
  ok("o texto das situações (o verde, o vermelho, o âmbar, o azul e as prioridades) passa de 4,5:1 em toda superfície, nos dois temas", !falhaT.length, falhaT.join(" · "));
  // o ponto (--dot) é desenho: 3:1
  const ponto = [["ok-tarde", "ok-tarde-fundo"], ["programada", "programada-fundo"], ["carteira", "carteira-fundo"], ["cancelada", "cancelada-fundo"]];
  const falhaP = Object.keys(TEMAS).flatMap((tm) => ponto.flatMap(([c, f]) => abaixo(tm, c, [...SUP, f], 3)));
  ok("o ponto das situações que não são texto (o atraso, a programada, a carteira, a cancelada) passa de 3:1", !falhaP.length, falhaP.join(" · "));
  // o fundo cheio com a letra branca: o botão principal, o passo feito, o aviso ruim
  const falhaC = Object.keys(TEMAS).flatMap((tm) => ["marca-cheia", "ok-cheia", "vencida-cheia"].filter((c) => !(C.contraste("#ffffff", TEMAS[tm][c]) >= 4.5))
    .map((c) => `${tm} --${c} (${TEMAS[tm][c]}): ${(C.contraste("#ffffff", TEMAS[tm][c]) || 0).toFixed(2)}`));
  ok("e a letra branca no fundo cheio (o --marca-cheia, o --ok-cheia e o --vencida-cheia) passa de 4,5:1", !falhaC.length, falhaC.join(" · "));
  const pintaBranco = [...site.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /color:\s*#fff(fff)?\b/i.test(m[2]) && /background:\s*var\(--(ok|vencida)\)/.test(m[2])).map((m) => m[1].trim().slice(0, 60));
  ok("nenhuma regra do site põe a letra branca no --ok ou no --vencida (é o -cheia)", !pintaBranco.length, pintaBranco.join(" | "));
  // o painel: cada cor de barra tem a tinta de número dela (-n), a que mais contrasta das duas, e ela passa de 4,5:1
  const painel = css("css/os.css"), hostV = vars(bloco(painel, ":host"));
  const PT = { claro: resolver({ ...raizV, ...vars(bloco(site, ':root[data-tema="claro"]')), ...hostV }), escuro: resolver({ ...raizV, ...hostV, ...vars(bloco(painel, ':host([data-tema="escuro"])')) }) };
  const BARRAS = ["liberada", "pendente", "finalizada", "fech-depois", "prog", "nprog", "alerta", "pend1", "pend2", "pend3", "nova", "ctx", "idade0", "idade1", "idade2", "bk-baixada", "bk-pendente"];
  const falhaN = Object.keys(PT).flatMap((tm) => BARRAS.flatMap((c) => {
    const f = PT[tm][c], n = PT[tm][c + "-n"], melhor = C.tintaDe(f);
    if (!n) return [`${tm}: falta o --${c}-n`];
    const cr = C.contraste(f, n);
    return n.toLowerCase() !== melhor.tinta || !(cr >= 4.5) ? [`${tm} --${c} (${f}) com ${n}: ${(cr || 0).toFixed(2)} (a melhor: ${melhor.tinta}, ${melhor.contraste.toFixed(2)})`] : [];
  }));
  ok("painel: cada cor de barra tem a tinta de número (--<cor>-n), a que mais contrasta das duas, e ela passa de 4,5:1 nos dois temas", !falhaN.length, falhaN.join(" · "));
  // e toda cor de série do painel.js que é var(--x) de dado tem a tinta (o número dentro da barra vai na tinta da cor)
  const pj = readFileSync(resolve(RAIZ, "js/os/painel.js"), "utf8");
  const usadas = new Set([...pj.matchAll(/cor: '(var\(--[\w-]+\))'/g), ...pj.matchAll(/: '(var\(--[\w-]+\))'/g)].map((m) => m[1].slice(6, -1)));
  const semTinta = [...usadas].filter((c) => /^(liberada|pendente|finalizada|fech-depois|prog|nprog|alerta|pend\d|nova|ctx|idade\d|bk-[a-z]+)$/.test(c) && !PT.claro[c + "-n"]);
  ok("e toda cor de dado que o painel usa em série tem a tinta dela", usadas.size > 10 && !semTinta.length, semTinta.join(", "));
  ok("o número dentro da barra não tem tinta fixa: vem da cor (tintaDe), e o --idade*-t e o --fech-depois-t saíram",
    !/tinta: '#|tinta \|\| '#ffffff'|TINTA\[|TINTA_P/.test(pj) && !/--idade\d-t|--fech-depois-t/.test(painel));
  ok("o botão principal do painel como o do site: o azul cheio com a letra branca, nos dois temas",
    /\.botao\.prim \{ background: var\(--marca-cheia\)/.test(painel) && PT.escuro["marca-texto"] === "#ffffff" && PT.claro["marca-texto"] === "#ffffff");
}

titulo("as animações curtas (30/12/2026, a etapa 13): até 0,2 s, desligadas com menos movimento e na imagem");
{
  const pj = readFileSync(resolve(RAIZ, "js/os/painel.js"), "utf8"), app = readFileSync(resolve(RAIZ, "js/app.js"), "utf8");
  const mkt = readFileSync(resolve(RAIZ, "css/mkt.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  // as animações feitas no JS (Web Animations): cada uma em até 200 ms, e só a altura, a margem, a visibilidade e o lugar
  // (nada de opacidade: o pintarSVG lê a opacidade ao montar a imagem do relatório)
  const anims = [...pj.matchAll(/\.animate\(([\s\S]*?)\{ duration: (\d+)/g)].concat([...app.matchAll(/\.animate\(([\s\S]*?)\{ duration: (\d+)/g)]);
  igual("as animações do JS: as duas da etapa 13 (a altura do recolhido e o traço da aba), em 180 ms", anims.map((m) => Number(m[2])), [180, 180]);
  ok("e nenhuma mexe na opacidade nem no traçado (o pintarSVG lê os dois)", anims.every((m) => !/opacity|strokeDash/i.test(m[1])));
  // cada uma só com movimento no aparelho e fora da montagem da imagem
  const corpo = (nome) => { const i = pj.indexOf("function " + nome + "("); if (i < 0) return ""; const f = pj.indexOf("\n  }\n", i); return pj.slice(i, f); };
  ok("o deslizar e o clique do Como é contado olham o MOV e o capturando (sem movimento, ou montando imagem, muda na hora)",
    /!MOV\.matches \|\| capturando/.test(corpo("deslizar")) && /details\.regra-mais > summary'\) : null;\s*if \(!s \|\| !MOV\.matches \|\| capturando/.test(pj));
  ok("o traço da aba só corre com movimento e fora da imagem; o número só conta do de antes com movimento e fora da imagem",
    /entrar && !primeiro && MOV\.matches \? linhaDaAba\(\)/.test(pj) && /!capturando && typeof para\.animate/.test(corpo("correrLinha")) &&
    /const numsAntes = !entrar && MOV\.matches && !capturando/.test(pj));
  ok("e a imagem do relatório termina o que estava deslizando e tira o traço correndo antes de começar",
    /capturando = true;\s*abrirTudo = true;[\s\S]{0,200}for \(const \{ a \} of DESLIZANDO\.values\(\)\) a\.finish\(\);\s*pararCorrida\(\);/.test(pj));
  igual("o número que muda no redesenho conta do de antes em 180 ms (a entrada da aba continua nos 450)",
    [/contarNumeros\(\[\.\.\.de\.keys\(\)\], de, 180\)/.test(pj), /function contarNumeros\(vals, antes = null, DUR = 450\)/.test(pj)], [true, true]);
  // a tela do site: a classe só com movimento no aparelho, e não na OS Makro (que tem a entrada dela)
  ok("a tela do site entra só com movimento no aparelho, e a OS Makro fica com a dela",
    /if \(id === "os" \|\| !matchMedia\("\(prefers-reduced-motion: no-preference\)"\)\.matches\) return;/.test(app));
  // e no CSS: a animação da tela dentro do @media do movimento, em até 0,2 s
  const i = mkt.indexOf("#tela.tela-entra {"), antes = mkt.slice(0, i), media = antes.lastIndexOf("@media");
  const dur = /#tela\.tela-entra \{ animation: mkt-tela-entra \.(\d+)s/.exec(mkt);
  ok("o .tela-entra mora dentro do @media (prefers-reduced-motion: no-preference) e dura até 0,2 s",
    i > 0 && /@media \(prefers-reduced-motion: no-preference\) \{\s*$/.test(antes.slice(media)) && dur && Number("0." + dur[1]) <= 0.2,
    dur ? dur[0] : "sem o .tela-entra");
}

titulo("mais rápido (30/12/2026, a etapa 14): o que as contas guardam dá o mesmo que contar de novo");
{
  const IND = await import("../js/os/indicadores.js");
  // a segunda-feira de cada dia de 2025 a 2027 (as 53 semanas de 2026 e a virada para 2027), guardada, igual à conta direta
  const direta = (d) => { const ms = Date.parse(d + "T00:00:00Z"); return new Date(ms - ((new Date(ms).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };
  const dias = [];
  for (let ms = Date.UTC(2025, 0, 1); ms <= Date.UTC(2027, 11, 31); ms += 864e5) dias.push(new Date(ms).toISOString().slice(0, 10));
  const errados = [...dias, ...dias].filter((d) => IND.segundaDe(d) !== direta(d));
  igual("a segunda-feira de cada dia de 2025 a 2027, guardada, é a da conta direta (duas passadas: a segunda já vem da guarda)",
    [errados.length, IND.segundaDe("2026-12-31"), IND.segundaDe("2027-01-03"), IND.segundaDe("2027-01-04")], [0, "2026-12-28", "2026-12-28", "2027-01-04"]);
  igual("e as contas de data em volta continuam: o dia antes, o domingo da semana", [IND.diaAntes("2027-01-01"), IND.domingoDe("2026-12-30")], ["2026-12-31", "2027-01-03"]);
  // as datas programadas: a OS fixada guarda a conta (e a guardada não muda); a que não foi fixada conta a cada vez
  const os = (x) => ({ k: "01|1", abertura: "2026-12-01", liberada: "2026-12-01", classe: "E", progEm: "2026-12-10", prevs: ["2026-12-01", "2026-12-12"], ...x });
  const solta = os({}), fixa = os({ k: "01|2" });
  IND.fixarDatasProgramadas([fixa]);
  const antes = [IND.datasProgramadas(solta), IND.datasProgramadas(fixa)];
  solta.progEm = "2026-12-20"; fixa.progEm = "2026-12-20";
  let mudou = true;
  try { IND.datasProgramadas(fixa).push("2027-01-01"); } catch (e) { mudou = false; }
  igual("as datas programadas: a fixada guarda a conta, igual à de contar (a do dia da abertura fora), e a guardada não muda; a solta conta a cada vez",
    [antes, IND.datasProgramadas(solta), IND.datasProgramadas(fixa), mudou],
    [[["2026-12-10", "2026-12-12"], ["2026-12-10", "2026-12-12"]], ["2026-12-20", "2026-12-12"], ["2026-12-10", "2026-12-12"], false]);
  // e o painel: fixa as OS do pacote uma vez, guarda o recorte pela assinatura dos filtros e a conta da programação por
  // lista e período, e a largura dos textos só com as fontes carregadas
  const pj = readFileSync(resolve(RAIZ, "js/os/painel.js"), "utf8");
  ok("o painel fixa as datas programadas das OS do pacote, depois de montadas", /IND\.fixarDatasProgramadas\(OS_TUDO\);/.test(pj) &&
    pj.indexOf("IND.fixarDatasProgramadas(OS_TUDO);") > pj.indexOf("o.busca = norm("));
  ok("o recorte é refeito quando a assinatura dos filtros muda (o período, a busca, cada filtro, os negados e as faixas), conferida a cada pedido",
    /const assinaturaFiltros = \(\) => JSON\.stringify\(\[periodo\(\), F\.q, MULTI\.map\(\(k\) => \[\.\.\.F\[k\]\]\), \[\.\.\.F\.neg\], F\.r\]\);/.test(pj) &&
    /if \(!cacheSemSit \|\| a !== assinaturaSemSit\) \{ cacheSemSit = recorte\(\{ sem: 'sit' \}\); assinaturaSemSit = a; \}/.test(pj));
  ok("a conta da programação guardada pela lista e pelo período (de, até e o fim das encerradas), devolvida numa cópia",
    /const k = p\.de \+ '\|' \+ p\.ate \+ '\|' \+ \(p\.fechAte \|\| ''\);/.test(pj) && /return \{ \.\.\.p, \.\.\.x \};/.test(pj));
  ok("a largura do texto só fica guardada com as fontes carregadas e maior que zero",
    /if \(w > 0 && document\.fonts && document\.fonts\.status === 'loaded'\)/.test(pj));
  ok("a série do backlog (a conta de cada período) guardada por lista e período, como a da programação",
    /const serieCarteira = \(todas, sel, esc\) => janelaDe\(sel, esc\)\.map\(\(b\) => \(\{ \.\.\.movimentoDe\(todas, b\.de, b\.ate\), \.\.\.b \}\)\);/.test(pj));
  const diretas = pj.split("\n").filter((l) => /IND\.(movimento|indicadores|porBalde)\(/.test(l) && !/^\s*if \(!x\) \{ x = IND\.movimento\(lista, \{ de, ate, base: D\.base \}\); m\.set\(k, x\); \}$/.test(l)
    && !/^\s*const indicadoresDe = /.test(l) && !/\(\) => IND\.porBalde\(R\.todas, baldes, D\.base, IC\)\)/.test(l));
  ok("o backlog de cada período, os Indicadores e a série deles só pelas contas guardadas (movimentoDe, indicadoresDe, guardarConta)",
    !diretas.length, diretas.slice(0, 3).map((l) => l.trim().slice(0, 90)).join(" | "));
  // a ordem em português num comparador feito uma vez (o localeCompare com as opções faz um a cada comparação)
  const ij = readFileSync(resolve(RAIZ, "js/os/indicadores.js"), "utf8");
  const comOpcoes = [...pj.split("\n"), ...ij.split("\n")].filter((l) => /localeCompare\([^)]*['"]pt['"]/.test(l));
  ok("nenhum localeCompare com 'pt' no painel e nas contas: a ordem vem do PT e do PT_NUM (Intl.Collator, feito uma vez)",
    !comOpcoes.length && /const PT_NUM = new Intl\.Collator\('pt', \{ numeric: true \}\)\.compare, PT = new Intl\.Collator\('pt'\)\.compare;/.test(pj),
    comOpcoes.slice(0, 3).join(" | "));
  igual("e o comparador dá a mesma ordem do localeCompare (as frotas com número, os nomes com acento)",
    ["F-10", "F-2", "f-1", "Álvaro", "alberto", "Zé", "F-2A"].sort(new Intl.Collator("pt", { numeric: true }).compare),
    ["F-10", "F-2", "f-1", "Álvaro", "alberto", "Zé", "F-2A"].sort((x, y) => x.localeCompare(y, "pt", { numeric: true })));
  // o desenho: as abas se arrumam antes de a seção nova aparecer; a entrada mede tudo antes de escrever
  const dj = pj.slice(pj.indexOf("  function desenharJa() {"), pj.indexOf("  function animarEntrada("));
  ok("no desenho, as abas se arrumam antes de a seção nova aparecer (a medida não monta a seção com o desenho velho)",
    dj.indexOf("arrumarAbas();") > 0 && dj.indexOf("arrumarAbas();") < dj.indexOf("for (const a of ABAS) $('#' + a).hidden = !vis.includes(a);") &&
    dj.indexOf("for (const a of ABAS) $('#' + a).hidden = !vis.includes(a);") < dj.indexOf("DESENHO[V.aba](R);"));
  const ae = pj.slice(pj.indexOf("  function animarEntrada("), pj.indexOf("  function pararEntrada() {"));
  ok("e a entrada da aba mede a base dos gráficos antes de escrever as classes e os atrasos",
    ae.indexOf("b.getBBox()") > 0 && ae.indexOf("b.getBBox()") < ae.indexOf("b.classList.add('ent')") && !/void cx\.offsetWidth/.test(ae));
}

titulo("o JS — o append e o replaceChildren do navegador não recebem null");
{
  const { readdir } = await import("node:fs/promises");
  // (01/12/2026) o append/replaceChildren do navegador escreve "null" (e "false") na tela quando recebe null (ou false):
  // a dica dos gráficos do painel terminava em "null" com o mouse, e as etapas da publicação também. O el() pula os
  // nulos dos filhos; as chamadas do navegador não: o que é condicional entra espalhado, ...(cond ? [x] : []).
  const nulosSoltos = (texto) => {
    const t = texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
    const achados = [];
    for (const m of t.matchAll(/\.(replaceChildren|append|prepend|before|after|replaceWith)\(/g)) {
      // os argumentos da chamada, cada um com o que está no nível de topo dele (sem aspas, crases, parênteses, colchetes e chaves)
      const args = [];
      let prof = 0, aspas = "", topo = "";
      for (let i = m.index + m[0].length; i < t.length; i++) {
        const ch = t[i];
        if (aspas) { if (ch === "\\") i++; else if (ch === aspas) aspas = ""; continue; }
        if (ch === '"' || ch === "'" || ch === "`") { aspas = ch; continue; }
        if ("([{".includes(ch)) { prof++; continue; }
        if (")]}".includes(ch)) { if (!prof) break; prof--; continue; }
        if (prof) continue;
        if (ch === ",") { args.push(topo.trim()); topo = ""; } else topo += ch;
      }
      args.push(topo.trim());
      // o ternário vale um dos lados (o && na condição dele não chega à tela); fora dele, o && e o || null chegam
      const solto = (a0) => {
        if (a0.startsWith("...")) return false;
        const a = a0.replace(/\?\./g, ".");
        if (/\?\?\s*null$/.test(a)) return true;
        if (a.replace(/\?\?/g, "").includes("?")) return /:\s*null$/.test(a) || /\?\s*null\s*:/.test(a);
        return /\|\|\s*null$/.test(a) || a.includes("&&");
      };
      if (args.some(solto)) achados.push(t.slice(0, m.index).split("\n").length);
    }
    return achados;
  };
  igual("o detector acha o null e o && soltos, e deixa o espalhado, o null dentro do el() e o && na condição do ternário",
    [nulosSoltos("a.append(x ? y(1) : null);"), nulosSoltos("b.replaceChildren(p,\n q && r(2));"), nulosSoltos("c.append(...(x ? [y] : []), el('p', {}, z ? w : null));"),
      nulosSoltos("d.replaceChildren(q && n ? el('a') : el('b'), e?.f ? g : h);")], [[1], [1], [], []]);
  const achados = [];
  for (const f of (await readdir(resolve(RAIZ, "js"), { recursive: true })).filter((x) => x.endsWith(".js") && !x.startsWith("vendor"))) {
    for (const l of nulosSoltos(await readFile(resolve(RAIZ, "js", f), "utf8"))) achados.push(`js/${f}:${l}`);
  }
  ok("js/: nenhum append/replaceChildren do navegador recebe o que pode ser null ou false (vira o texto \"null\" na tela)", !achados.length, achados.join(", "));
}

console.log(`\n${passou} passaram, ${falhou} falharam`);
if (falhou) { for (const f of falhas) console.log(`  × ${f}`); process.exit(1); }
