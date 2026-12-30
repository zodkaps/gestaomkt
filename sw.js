// Funcionar sem internet.
//
// O pátio tem canto sem sinal, e programação que só abre com rede não serve
// para dar baixa na oficina. Os arquivos do site cabem todos no cache; os dados
// nunca passam por aqui — eles moram no IndexedDB, que já é local.
//
// A estratégia é rede primeiro, cache como rede reserva: assim uma versão nova
// do site chega sem precisar de truque, e a falta de rede não trava nada.

const VERSAO = "mkt-v122";
const ARQUIVOS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/mkt.css",
  "./vendor/xlsx.mini.min.js",
  // a identidade da Makro (12/11/2026): a fonte Metropolis e o logo
  "./vendor/fontes/metropolis-400.woff2",
  "./vendor/fontes/metropolis-500.woff2",
  "./vendor/fontes/metropolis-600.woff2",
  "./vendor/fontes/metropolis-700.woff2",
  "./img/makro.svg",
  "./img/makro-branco.svg",
  "./js/app.js",
  "./js/ui.js",
  "./js/dados.js",
  "./js/eventos.js",
  "./js/modelo.js",
  "./js/texto.js",
  "./js/cores.js",
  "./js/planilha.js",
  "./js/importar.js",
  "./js/backup.js",
  "./js/fechamento.js",
  "./js/tela/comum.js",
  "./js/tela/hoje.js",
  "./js/tela/semana.js",
  "./js/tela/quadro.js",
  "./js/tela/avaliacao.js",
  "./js/tela/buscarfrota.js",
  "./js/tela/calendario.js",
  "./js/icones.js",
  "./logo.svg",
  "./js/tela/programacao.js",
  "./js/tela/grade.js",
  "./js/tela/acoes.js",
  "./js/tela/imprimir.js",
  "./js/tela/contexto.js",
  "./js/tela/decidir.js",
  "./js/tela/painel.js",
  "./js/decisoes.js",
  "./js/avaliacao.js",
  "./js/foco.js",
  "./js/vinculo.js",
  "./js/registro.js",
  "./js/pendencias.js",
  "./js/tela/colar.js",
  "./js/legado.js",
  "./js/tela/copias.js",
  "./js/tela/resultados.js",
  "./js/graficos.js",
  "./js/tela/frota.js",
  "./js/tela/indicadores.js",
  "./js/tela/historico.js",
  "./js/tela/importar.js",
  "./js/tela/entrar.js",
  "./js/tela/operacao.js",
  "./js/tela/movimentacoes.js",
  "./js/tela/preventivas.js",
  "./js/tela/prevexcel.js",
  "./js/tela/prevlote.js",
  "./js/tela/diagnostico.js",
  "./js/nuvem.js",
  "./js/pessoas.js",
  "./js/config.js",
  // o painel de OS do Protheus (05/11/2026): a página e o código. Os DADOS não
  // passam por aqui — vêm do bucket privado do Supabase, que é outro endereço.
  "./os.html",
  "./css/os.css",
  "./js/tela/os.js",
  "./js/os/painel.js",
  "./js/os/importar.js",
  "./js/os/publicar.js",
  "./js/os/tratativas.js",
  "./js/os/reprogramacoes.js",
  "./js/os/montar.js",
  "./js/os/indicadores.js",
  // as inspeções (15/12/2026, sql/09_inspecoes.sql): o inspetor preenche sem sinal, então a tela tem de abrir sem rede
  "./css/inspecoes.css",
  "./js/tela/inspecoes.js",
  "./js/tela/insp_editor.js",
  "./js/tela/insp_historico.js",
  "./js/tela/insp_pcm.js",
  "./js/inspecoes/regras.js",
  "./js/inspecoes/local.js",
  "./js/inspecoes/fotos.js",
  "./js/inspecoes/banco.js",
  "./js/inspecoes/programacao.js",
  "./js/inspecoes/relatorio.js",
  "./vendor/d3.min.js",
  "./vendor/jspdf.umd.min.js",
  "./vendor/jspdf.plugin.autotable.min.js",
  // Os arquivos SQL entram no cache porque o diagnóstico os mostra para copiar:
  // quem está consertando a instalação é justamente quem não tem o site
  // funcionando inteiro.
  "./sql/01_esquema.sql",
  "./sql/02_acesso.sql",
  "./sql/03_liberar_acessos.sql",
  "./sql/04_painel_os.sql",
  "./sql/05_endurecer.sql",
  "./sql/00_conferir_rls.sql",
];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSAO);
    // addAll falha inteiro se um arquivo falhar; um a um, o que der certo fica.
    await Promise.all(ARQUIVOS.map(a => c.add(a).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSAO) await caches.delete(k);
    self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      // `no-cache`: confere com o servidor antes de usar a cópia do navegador.
      // Sem isto, o GitHub Pages deixa cada arquivo valer 10 minutos, e logo
      // depois de uma publicação o aparelho podia montar o site com metade dos
      // arquivos novos e metade velhos.
      const resp = req.mode === "navigate"
        ? await fetch(req.url, { cache: "no-cache", credentials: "same-origin" })
        : await fetch(new Request(req, { cache: "no-cache" }));
      if (resp && resp.ok) {
        const c = await caches.open(VERSAO);
        c.put(req, resp.clone());
      } else if (resp) {
        // O servidor respondeu erro (um 404 no meio de uma publicação): a cópia
        // guardada serve melhor que a página de erro.
        const guardado = await caches.match(req);
        if (guardado) return guardado;
      }
      return resp;
    } catch (erro) {
      const guardado = await caches.match(req);
      if (guardado) return guardado;
      if (req.mode === "navigate") {
        const casca = await caches.match("./index.html");
        if (casca) return casca;
      }
      throw erro;
    }
  })());
});
