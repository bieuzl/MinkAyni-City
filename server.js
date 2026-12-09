import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import packageInfo from './package.json' with { type: 'json' };
import { abrirBancoAyllu } from './db/database.js';
import { AGENT_PROFILES, MOTORES_SISTEMA_BLOQUEADOS } from './build-ts/src/config/agent-profiles.js';
import { DIRETRIZES_SETOR, PORTES_VALIDOS, gerarSalasPorPorte } from './build-ts/src/config/project-presets.js';
import { criarConfigLimpa, criarEstadoConfig, PROVEDORES_INTEGRACAO } from './build-ts/src/config/settings.js';
import { prepararArmazenamento } from './build-ts/src/config/storage.js';
import { criarExecutorCli } from './build-ts/src/services/cli-runner.js';
import { montarSnapshotCidade } from './build-ts/src/services/city-snapshot.js';
import { criarFerramentasCli } from './build-ts/src/services/cli-tools.js';
import { criarServicoConexoes } from './build-ts/src/services/connections.js';
import { criarServicoDocker, gerarTemplateCompose } from './build-ts/src/services/docker.js';
import { criarServicoIntegracoes } from './build-ts/src/services/integrations.js';
import { criarServicoNotas } from './build-ts/src/services/project-notes.js';
import { coletarRecursosSistema } from './build-ts/src/services/system-resources.js';
import { criarTerminalIntegrado } from './build-ts/src/services/terminal.js';
import { criarAdaptadoresIa } from './build-ts/src/services/ai-adapters.js';
import { criarServicoGit } from './build-ts/src/services/git.js';
import { criarOrquestradorProjetos } from './build-ts/src/services/orchestrator.js';
import {
  buscarSessoesCidade, criarAgentesMd, lerArquivoProjeto, lerArtefatoProjeto, limparEstadoProjeto
} from './build-ts/src/services/project-files.js';
import { cancelarFilaProjeto } from './build-ts/src/services/project-queue.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos } from './build-ts/src/services/project-runtime.js';
import { criarHandlerApi, responderJson } from './build-ts/src/routes/index.js';
import {
  gerarTokenSessao,
  verificarRequisicaoHttp,
  verificarHandshakeWs,
  selecionarSubprotocoloWs,
  montarHeaderCsp
} from './build-ts/src/security/auth.js';

export { gerarEquipePorPorte, gerarSalasPorPorte } from './build-ts/src/config/project-presets.js';

const APP_VERSION = packageInfo.version;
const VERSAO = `v${APP_VERSION}`;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const {
  homeDir: HOME_DIR,
  dataDir: DATA_DIR,
  cfgPath: CFG_PATH,
  publicDir: PUB_DIR,
  raizesBloqueadasProjeto: RAIZES_BLOQUEADAS_PROJETO,
  raizesBloqueadasNotasFallback: RAIZES_BLOQUEADAS_NOTAS_FALLBACK,
  vault,
  estaDentroDe
} = prepararArmazenamento(ROOT);

const db = abrirBancoAyllu({
  dataDir: DATA_DIR,
  legacyConfigPath: CFG_PATH,
  seedConfigPath: path.join(ROOT, 'config.json'),
  criarConfigPadrao: criarConfigLimpa,
  vault
});

const config = criarEstadoConfig(db.carregarConfigCompleta, vault);
const {
  obterConfig, orq, amb, flux, seg, agCfg, integs, skillsLista, mcpsLista, estatisticas,
  analisarComando, verificarComandoDestrutivo, aprovacoesCmd
} = config;
const clients = new Set();
const send = o => clients.forEach(c => c.readyState === 1 && c.send(JSON.stringify(o)));

const {
  PROJETOS,
  CONTAS,
  sincronizarCidade,
  persistirConfigDisco,
  localizarProjeto,
  localizarAgenteGlobal,
  validarPastaExistente,
  criarProjetoLote,
  removerProjeto,
  atualizarProjeto
} = criarRuntimeProjetos({
  obterConfig,
  db,
  estatisticas,
  skillsLista,
  mcpsLista,
  gerarSalasPorPorte,
  portesValidos: PORTES_VALIDOS,
  motoresBloqueados: MOTORES_SISTEMA_BLOQUEADOS,
  homeDir: HOME_DIR,
  dataDir: DATA_DIR
});

sincronizarCidade();
persistirConfigDisco();

const executorCli = criarExecutorCli({ homeDir: HOME_DIR, obterExtraPath: () => amb().extraPathCli });
const { pararFilhos, contarFilhos, executarCliTexto: sh } = executorCli;
const git = criarServicoGit(sh);
const { atualizarGitInfoProjeto, iniciarGitProjeto, reverterCheckpoint } = git;
const atualizarGitInfoCidade = () => git.atualizarGitInfoCidade(PROJETOS.values());
const {
  obterClisDetectadas, escanearClisSistema, checarCliAuth, abrirPastaNoApp,
  instalarAgenteCli, cancelarInstalacaoCli, encerrarInstalacoesCli
} = criarFerramentasCli({ executorCli, config, dataDir: DATA_DIR });
const { escanearIntegracoesSistema, testarIntegracao, obterIntegracoesStatus } = criarServicoIntegracoes(integs, checarCliAuth);
const { listarNotasMd, lerNotaMd, salvarNotaMd } = criarServicoNotas({
  dataDir: DATA_DIR,
  raizesBloqueadasProjeto: RAIZES_BLOQUEADAS_PROJETO,
  raizesBloqueadasNotasFallback: RAIZES_BLOQUEADAS_NOTAS_FALLBACK
});
const docker = criarServicoDocker({
  executorCli, root: ROOT, homeDir: HOME_DIR, estaDentroDe
});

const ad = criarAdaptadoresIa({
  executorCli,
  perfis: AGENT_PROFILES,
  obterConfigAgentes: agCfg,
  motoresBloqueados: MOTORES_SISTEMA_BLOQUEADOS,
  dataDir: DATA_DIR,
  verificarComandoDestrutivo
});

const { contaEstaPronta, algumaIaConectada, testarConta, testarMcp } = criarServicoConexoes({ executorCli, CONTAS, ad });

const {
  serializarProjeto,
  registrarAtividade,
  resetarContadores,
  acorda,
  descansarAgente,
  ciclarProjetos,
  enfileirarPedidoProjeto,
  resolverRevisao
} = criarOrquestradorProjetos({
  PROJETOS,
  CONTAS,
  obterConfig,
  orq,
  flux,
  seg,
  estatisticas,
  skillsLista,
  mcpsLista,
  DIRETRIZES_SETOR,
  ad,
  git,
  sh,
  analisarComando,
  aprovacoesCmd,
  dataDir: DATA_DIR,
  blockedRoots: RAIZES_BLOQUEADAS_PROJETO,
  persistirConfigDisco,
  db,
  send,
  snap
});

const cicloTimer = setInterval(() => ciclarProjetos(amb().limpezaAutoMin), 1000);
cicloTimer.unref?.();

const executarTerminal = criarTerminalIntegrado({ executorCli, config, dataDir: DATA_DIR, registrarAtividade });

function snap() {
  send(montarSnapshotCidade({
    PROJETOS, CONTAS, config, serializarProjeto, contaEstaPronta,
    versao: VERSAO,
    obterResumoBanco: db.obterResumoBanco,
    clisDetectadas: obterClisDetectadas(),
    integracoesStatus: obterIntegracoesStatus()
  }));
}

const MIMES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};
const HOST = process.env.AYLLU_HOST || '127.0.0.1';
let porta = Number(process.env.AYLLU_PORT) || obterConfig().porta || 4760;
let sessionToken = (() => {
  const envTok = String(process.env.AYLLU_SESSION_TOKEN || '').trim();
  return envTok.length >= 32 ? envTok : gerarTokenSessao();
})();

function verificarOrigemWs(info) {
  return verificarHandshakeWs(info, { porta, hostBind: HOST, sessionToken });
}

function importarConfigBackup(dadosBrutos) {
  config.importarConfigBackup(dadosBrutos);
  sincronizarCidade();
  persistirConfigDisco();
  snap();
}

const tratarApiHttp = criarHandlerApi({
  appVersion: APP_VERSION,
  versao: VERSAO,
  db,
  importarConfigBackup,
  docker: {
    dataDir: DATA_DIR,
    raizesBloqueadas: RAIZES_BLOQUEADAS_PROJETO,
    projetos: PROJETOS,
    localizarProjeto,
    ...docker,
    gerarTemplateCompose,
    persistirConfigDisco,
    snap
  }
});

const srv = http.createServer((q, r) => {
  let urlObj;
  try { urlObj = new URL(q.url || '/', `http://127.0.0.1:${porta}`); }
  catch { responderJson(r, 400, { ok: false, erro: 'URL inválida.' }); return; }

  const isApi = urlObj.pathname.startsWith('/api/');
  const metodo = (q.method || 'GET').toUpperCase();
  const isPublicHealth = isApi && urlObj.pathname === '/api/health' && metodo === 'GET';
  const verif = verificarRequisicaoHttp(q, { porta, hostBind: HOST, sessionToken, isApi, isPublicHealth });
  if (!verif.ok) {
    responderJson(r, verif.status, { ok: false, erro: verif.erro || 'Acesso negado.' });
    return;
  }

  if (isApi) {
    tratarApiHttp(q, r, urlObj).catch(err => {
      if (!r.headersSent) responderJson(r, 500, { ok: false, erro: err?.message || 'Erro interno.' });
    });
    return;
  }

  let urlPath = '/';
  try { urlPath = decodeURIComponent(urlObj.pathname); } catch { r.writeHead(400); r.end(); return; }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.resolve(PUB_DIR, rel);
  if (!estaDentroDe(full, PUB_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    r.writeHead(404); r.end(); return;
  }
  const headers = {
    'content-type': MIMES[path.extname(full)] || 'application/octet-stream',
    'cache-control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'pragma': 'no-cache',
    'expires': '0',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer'
  };
  if (rel === 'index.html') {
    headers['content-security-policy'] = montarHeaderCsp(porta);
    let html = fs.readFileSync(full, 'utf8');
    // No modo standalone browser (npm start), entrega o token apenas no HTML same-origin (nunca no Electron, onde o preload.ts entrega via IPC)
    if (process.env.AYLLU_ELECTRON_IMPORT !== '1') {
      html = html.replace('</head>', `  <meta name="ayllu-session-token" content="${sessionToken}">\n</head>`);
    }
    r.writeHead(200, headers);
    r.end(html);
    return;
  }
  r.writeHead(200, headers);
  r.end(fs.readFileSync(full));
});

const wss = new WebSocketServer({
  server: srv,
  verifyClient: verificarOrigemWs,
  handleProtocols: selecionarSubprotocoloWs
});
wss.on('connection', (ws, req) => {
  if (!verificarHandshakeWs({ req, origin: req.headers.origin }, { porta, hostBind: HOST, sessionToken })) {
    ws.close(1008, 'Unauthorized');
    return;
  }
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
  snap();
  for (const rt of PROJETOS.values()) {
    if (rt.revisaoAtiva) ws.send(JSON.stringify({ t: 'revisar', ...rt.revisaoAtiva }));
  }

  ws.on('message', async m => {
    let d; try { d = JSON.parse(m); } catch { return; }

    if (d.t === 'comando' && String(d.texto || '').trim()) {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) {
        ws.send(JSON.stringify({ t: 'avisoSistema', tipo: 'sem-projeto', mensagem: 'Nenhum projeto ativo. Funde um projeto em um lote apontando para uma pasta local existente.' }));
        return;
      }
      if (!Object.keys(CONTAS).length || !algumaIaConectada()) {
        ws.send(JSON.stringify({ t: 'avisoSistema', tipo: 'sem-ia', mensagem: 'Nenhuma IA conectada. Configure uma CLI local, API Key ou Ollama em Motores IA antes de enviar pedidos.' }));
        return;
      }
      if (!Object.keys(rt.A).length) {
        ws.send(JSON.stringify({ t: 'avisoSistema', tipo: 'sem-agentes', mensagem: 'Este projeto ainda não possui agentes. Crie sua equipe em Equipes antes de enviar pedidos.' }));
        return;
      }
      enfileirarPedidoProjeto(rt, {
        texto: String(d.texto).trim().slice(0, 4000),
        modo: d.modo === 'revisar' ? 'revisar' : 'auto',
        salaAlvo: String(d.salaAlvo || 'auto'),
        agenteAlvo: d.agenteAlvo ? String(d.agenteAlvo) : ''
      });
    } else if (d.t === 'aprovar') {
      resolverRevisao(d.id, String(d.prompt ?? '').slice(0, 8000));
    } else if (d.t === 'descartar') {
      resolverRevisao(d.id, null);
    } else if (d.t === 'parar') {
      const alvos = d.todos ? [...PROJETOS.values()] : [localizarProjeto(d.projetoId)].filter(Boolean);
      for (const rt of alvos) {
        cancelarFilaProjeto(rt);
        registrarAtividade(rt, 'Execução interrompida pelo usuário', 'sistema', 'warn');
        send({ t: 'parado', projetoId: rt.id });
      }
      if (d.todos) pararFilhos();
      snap();
    } else if (d.t === 'dormir') {
      const par = localizarAgenteGlobal(d.id);
      if (!par || par.ag.papel === 'lider') return;
      descansarAgente(par.rt, par.ag);
    } else if (d.t === 'acordar') {
      const par = localizarAgenteGlobal(d.id);
      if (par) acorda(par.rt, par.ag, true);
    } else if (d.t === 'criarProjetoLote') {
      try {
        const { id, lote } = criarProjetoLote(d);
        sincronizarCidade();
        persistirConfigDisco();
        const novoRt = PROJETOS.get(id);
        if (novoRt) await atualizarGitInfoProjeto(novoRt);
        snap();
        ws.send(JSON.stringify({ t: 'projetoCriado', ok: true, projetoId: id, lote }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'projetoCriado', ok: false, erro: err.message }));
      }
    } else if (d.t === 'removerProjeto' && d.projetoId) {
      removerProjeto(d.projetoId);
      sincronizarCidade();
      persistirConfigDisco();
      snap();
    } else if (d.t === 'salvarConfigCompleta' && d.cfg && typeof d.cfg === 'object') {
      try {
        config.aplicarConfigCompleta(d.cfg, CONTAS, validarPastaExistente);
        sincronizarCidade();
        persistirConfigDisco();
        await escanearClisSistema();
        await atualizarGitInfoCidade();
        snap();
        ws.send(JSON.stringify({ t: 'configSalva', ok: true }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'configSalva', ok: false, erro: err.message }));
      }
    } else if (d.t === 'salvarContasIa') {
      try {
        config.salvarContasIa(d.contas, d.agentePadrao, CONTAS);
        sincronizarCidade();
        persistirConfigDisco();
        snap();
        ws.send(JSON.stringify({ t: 'contasIaAtualizadas', ok: true, total: Object.keys(CONTAS).length }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'contasIaAtualizadas', ok: false, erro: err.message }));
      }
    } else if (d.t === 'testarConta' && d.conta) {
      ws.send(JSON.stringify({ t: 'resultadoTesteConta', ...await testarConta(d.conta) }));
    } else if (d.t === 'testarMcp' && d.mcp) {
      ws.send(JSON.stringify({ t: 'resultadoTesteMcp', ...await testarMcp(d.mcp) }));
    } else if (d.t === 'verificarIntegracoes') {
      await escanearIntegracoesSistema();
      snap();
    } else if (d.t === 'salvarIntegracao' && PROVEDORES_INTEGRACAO.includes(d.provedor)) {
      try {
        config.salvarIntegracao(d.provedor, d);
        persistirConfigDisco();
        await escanearIntegracoesSistema();
        snap();
        ws.send(JSON.stringify({ t: 'integracaoSalva', provedor: d.provedor, ok: true }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'integracaoSalva', provedor: d.provedor, ok: false, erro: err.message }));
      }
    } else if (d.t === 'desconectarIntegracao' && PROVEDORES_INTEGRACAO.includes(d.provedor)) {
      config.desconectarIntegracao(d.provedor);
      persistirConfigDisco();
      await escanearIntegracoesSistema();
      snap();
      ws.send(JSON.stringify({ t: 'integracaoSalva', provedor: d.provedor, ok: true }));
    } else if (d.t === 'testarIntegracao' && PROVEDORES_INTEGRACAO.includes(d.provedor)) {
      const resultado = await testarIntegracao(d.provedor, d);
      ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: d.provedor, ...resultado }));
    } else if (d.t === 'instalarAgenteCli' && typeof d.id === 'string') {
      instalarAgenteCli(d.id, status => send({ t: 'statusInstalacaoCli', ...status }), snap);
    } else if (d.t === 'cancelarInstalacaoCli' && typeof d.id === 'string') {
      cancelarInstalacaoCli(d.id, status => send({ t: 'statusInstalacaoCli', ...status }));
    } else if (d.t === 'escanearClis') {
      const l = await escanearClisSistema();
      snap();
      ws.send(JSON.stringify({ t: 'clisEscaneadas', total: l.length }));
    } else if (d.t === 'abrirExterno') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      try {
        await abrirPastaNoApp(rt.WD, String(d.app || amb().editorPadrao));
        ws.send(JSON.stringify({ t: 'abertoExterno', ok: true, app: d.app }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'abertoExterno', ok: false, app: d.app, erro: err.message }));
      }
    } else if (d.t === 'criarAgentesMd') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      if (criarAgentesMd(rt)) {
        registrarAtividade(rt, 'Arquivo AGENTS.md criado na raiz do projeto', 'sistema', 'ok');
        snap();
      }
    } else if (d.t === 'gitInit') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      await iniciarGitProjeto(rt);
      registrarAtividade(rt, `Repositório Git inicializado em ${rt.pasta}`, 'sistema', 'ok');
      snap();
    } else if (d.t === 'atualizarGit') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      await atualizarGitInfoProjeto(rt);
      snap();
    } else if (d.t === 'reverterCheckpoint') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      const alvo = await reverterCheckpoint(rt);
      if (!alvo) {
        ws.send(JSON.stringify({ t: 'resultadoGit', ok: false, detalhe: 'É necessário ter ao menos 2 commits no repositório para reverter o último checkpoint.' }));
        return;
      }
      registrarAtividade(rt, `Checkpoint ${alvo.hash} ("${alvo.msg}") revertido com segurança`, 'sistema', 'warn');
      snap();
      ws.send(JSON.stringify({ t: 'resultadoGit', ok: true, detalhe: `Checkpoint ${alvo.hash} revertido com sucesso.` }));
    } else if (d.t === 'resetarContadores') {
      resetarContadores();
      snap();
    } else if (d.t === 'limparEstadoProjeto') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      limparEstadoProjeto(rt);
      registrarAtividade(rt, 'Memória estado.md reiniciada', 'sistema', 'info');
      snap();
    } else if (d.t === 'lerArquivo' && typeof d.caminho === 'string') {
      const arquivo = lerArquivoProjeto(localizarProjeto(d.projetoId), d.caminho, RAIZES_BLOQUEADAS_PROJETO);
      if (arquivo) ws.send(JSON.stringify({ t: 'arquivo', ...arquivo }));
    } else if (d.t === 'lerArtefato' && typeof d.nome === 'string') {
      const arquivo = lerArtefatoProjeto(localizarProjeto(d.projetoId), d.nome, RAIZES_BLOQUEADAS_PROJETO);
      if (arquivo) ws.send(JSON.stringify({ t: 'arquivo', ...arquivo }));
    } else if (d.t === 'confirmarAprovacaoComando' && typeof d.approvalId === 'string') {
      const confirmado = aprovacoesCmd.confirmar(d.approvalId);
      if (!confirmado) {
        ws.send(JSON.stringify({ t: 'aprovacaoComandoResultado', ok: false, approvalId: d.approvalId, erro: 'Aprovacao invalida, expirada ou ja utilizada.' }));
        return;
      }
      ws.send(JSON.stringify({
        t: 'aprovacaoComandoResultado',
        ok: true,
        approvalId: confirmado.approvalId,
        projetoId: confirmado.projetoId,
        sessaoId: confirmado.sessaoId,
        origem: confirmado.origem,
        comando: confirmado.comando
      }));
    } else if (d.t === 'rejeitarAprovacaoComando' && typeof d.approvalId === 'string') {
      aprovacoesCmd.rejeitar(d.approvalId);
      ws.send(JSON.stringify({ t: 'aprovacaoComandoResultado', ok: false, rejeitada: true, approvalId: d.approvalId }));
    } else if (d.t === 'executarTerminal' && typeof d.comando === 'string') {
      const rt = d.projetoId ? PROJETOS.get(d.projetoId) : localizarProjeto('');
      executarTerminal(rt, d, evento => {
        if (ws.readyState === 1) ws.send(JSON.stringify(evento));
      });
    } else if (d.t === 'lerRecursos') {
      ws.send(JSON.stringify({ t: 'recursosSistema', ...coletarRecursosSistema(obterConfig().porta, contarFilhos()) }));
    } else if (d.t === 'listarNotasMd') {
      const resultado = listarNotasMd(localizarProjeto(d.projetoId));
      ws.send(JSON.stringify({ t: 'listaNotasMd', tabId: String(d.tabId || ''), ...resultado }));
    } else if (d.t === 'lerNotaMd' && typeof d.caminho === 'string') {
      const resultado = lerNotaMd(localizarProjeto(d.projetoId), d.caminho);
      ws.send(JSON.stringify({ t: 'notaMdConteudo', tabId: String(d.tabId || ''), ...resultado }));
    } else if (d.t === 'salvarNotaMd' && typeof d.conteudo === 'string') {
      const resultado = salvarNotaMd(localizarProjeto(d.projetoId), d);
      ws.send(JSON.stringify({ t: 'notaMdSalva', tabId: String(d.tabId || ''), ...resultado }));
    } else if (d.t === 'buscarSessoes') {
      ws.send(JSON.stringify({ t: 'resultadoBuscaSessoes', termo: String(d.termo || ''), itens: buscarSessoesCidade(PROJETOS.values(), d.termo) }));
    } else if (d.t === 'definirManterAtivo') {
      config.definirManterAtivo(d.valor);
      persistirConfigDisco();
      snap();
    } else if (d.t === 'atualizarProjeto' && d.projetoId) {
      try {
        const projetoId = atualizarProjeto(d);
        sincronizarCidade();
        persistirConfigDisco();
        await atualizarGitInfoCidade();
        snap();
        ws.send(JSON.stringify({ t: 'configSalva', ok: true, projetoId }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'configSalva', ok: false, projetoId: d.projetoId, erro: err.message }));
      }
    } else if (d.t === 'resetarEstadoLimpo') {
      try {
        for (const rt of PROJETOS.values()) cancelarExecucoesProjeto(rt);
        pararFilhos({ ignorarErros: true });
        config.restaurarConfigLimpa();
        db.limparHistorico();
        sincronizarCidade();
        persistirConfigDisco();
        await escanearClisSistema();
        snap();
        ws.send(JSON.stringify({ t: 'estadoResetado', ok: true }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'estadoResetado', ok: false, erro: err.message }));
      }
    }
  });
});

let servidorEncerrado = false;

export function iniciarServidorAyllu(portaOverride = null, opcoes = {}) {
  servidorEncerrado = false;
  if (portaOverride) porta = Number(portaOverride);
  if (typeof opcoes?.sessionToken === 'string' && opcoes.sessionToken.trim().length >= 32) {
    sessionToken = opcoes.sessionToken.trim();
  }
  return new Promise((resolve, reject) => {
    const onErr = (err) => reject(err);
    srv.once('error', onErr);
    srv.listen(porta, HOST, () => {
      srv.off('error', onErr);
      const urlExibida = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${porta}`;
      console.log(`Ayllu ${VERSAO} em ${urlExibida} (SQLite: ${db.dbPath})`);
      Promise.all([escanearClisSistema(), escanearIntegracoesSistema(), atualizarGitInfoCidade()])
        .then(() => { if (!servidorEncerrado) snap(); })
        .catch(() => {});
      resolve({ porta, host: HOST, url: urlExibida, dataDir: DATA_DIR, dbPath: db.dbPath, cfgPath: CFG_PATH });
    });
  });
}

export async function encerrarServidorAyllu() {
  servidorEncerrado = true;
  clearInterval(cicloTimer);
  for (const rt of PROJETOS.values()) {
    cancelarExecucoesProjeto(rt);
  }
  encerrarInstalacoesCli();
  pararFilhos({ ignorarErros: true, limpar: true });
  for (const ws of clients) {
    try { ws.terminate(); } catch {}
  }
  clients.clear();
  await new Promise(resolve => {
    try { wss.close(() => resolve()); } catch { resolve(); }
  });
  await new Promise(resolve => {
    if (!srv.listening) return resolve();
    try {
      srv.close(() => resolve());
      srv.closeIdleConnections?.();
      srv.closeAllConnections?.();
    } catch {
      resolve();
    }
  });
  db.fechar();
}

if (process.env.AYLLU_ELECTRON_IMPORT !== '1') {
  iniciarServidorAyllu().catch(err => {
    console.error('Falha ao iniciar servidor Ayllu:', err);
    process.exit(1);
  });
  const sairLimpo = () => encerrarServidorAyllu().finally(() => process.exit(0));
  process.on('SIGTERM', sairLimpo);
  process.on('SIGINT', sairLimpo);
}
