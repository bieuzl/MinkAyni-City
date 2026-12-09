import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import packageInfo from './package.json' with { type: 'json' };
import { abrirBancoAyllu } from './build-ts/src/db/database.js';
import { criarConfigLimpa } from './build-ts/src/config/settings.js';
import { prepararArmazenamento } from './build-ts/src/config/storage.js';
import { criarLogger } from './build-ts/src/logging/logger.js';
import { registrarFalhasFatais } from './build-ts/src/logging/fatal-errors.js';
import { responderJson } from './build-ts/src/routes/index.js';
import { criarRuntimeServidor } from './build-ts/src/server/runtime.js';
import {
  gerarTokenSessao,
  verificarRequisicaoHttp,
  verificarHandshakeWs,
  selecionarSubprotocoloWs,
  montarHeaderCsp
} from './build-ts/src/security/auth.js';
import { criarConexoesWs } from './build-ts/src/ws/connections.js';
import { criarHandlersWs } from './build-ts/src/ws/handlers.js';

export { gerarEquipePorPorte, gerarSalasPorPorte } from './build-ts/src/config/project-presets.js';

const APP_VERSION = packageInfo.version;
const VERSAO = `v${APP_VERSION}`;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
let logger = criarLogger({ dataDir: process.env.AYLLU_DATA_DIR || ROOT });
let encerrarNoProcesso;
const falhaFatal = process.env.AYLLU_ELECTRON_IMPORT !== '1' ? registrarFalhasFatais({
  logger: { error: (mensagem, metadados) => logger.error(mensagem, metadados) },
  encerrar: async () => encerrarNoProcesso?.(),
  sair: codigo => process.exit(codigo)
}) : null;
const armazenamento = prepararArmazenamento(ROOT);
const {
  dataDir: DATA_DIR,
  cfgPath: CFG_PATH,
  publicDir: PUB_DIR,
  vault,
  estaDentroDe
} = armazenamento;
logger = criarLogger({ dataDir: DATA_DIR });

const db = abrirBancoAyllu({
  dataDir: DATA_DIR,
  legacyConfigPath: CFG_PATH,
  seedConfigPath: path.join(ROOT, 'config.json'),
  criarConfigPadrao: criarConfigLimpa,
  vault
});
encerrarNoProcesso = db.fechar;

const conexoes = criarConexoesWs();
const runtime = criarRuntimeServidor({
  appVersion: APP_VERSION, versao: VERSAO, root: ROOT, armazenamento, db, send: conexoes.send, logger
});
const { tratarApiHttp } = runtime;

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
let porta = Number(process.env.AYLLU_PORT) || runtime.config.obterConfig().porta || 4760;
let sessionToken = (() => {
  const envTok = String(process.env.AYLLU_SESSION_TOKEN || '').trim();
  return envTok.length >= 32 ? envTok : gerarTokenSessao();
})();

const obterSessao = () => ({ porta, hostBind: HOST, sessionToken });

const srv = http.createServer((q, r) => {
  let urlObj;
  try { urlObj = new URL(q.url || '/', `http://127.0.0.1:${porta}`); }
  catch { responderJson(r, 400, { ok: false, erro: 'URL inválida.' }); return; }

  const isApi = urlObj.pathname.startsWith('/api/');
  const metodo = (q.method || 'GET').toUpperCase();
  const isPublicHealth = isApi && urlObj.pathname === '/api/health' && metodo === 'GET';
  const verif = verificarRequisicaoHttp(q, { ...obterSessao(), isApi, isPublicHealth });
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
  verifyClient: info => verificarHandshakeWs(info, obterSessao()),
  handleProtocols: selecionarSubprotocoloWs
});
wss.on('connection', criarHandlersWs({ runtime, conexoes, obterSessao }));

let servidorEncerrado = false;
let encerramentoServidor;

export async function iniciarServidorAyllu(portaOverride = null, opcoes = {}) {
  servidorEncerrado = false;
  if (portaOverride) porta = Number(portaOverride);
  if (typeof opcoes?.sessionToken === 'string' && opcoes.sessionToken.trim().length >= 32) {
    sessionToken = opcoes.sessionToken.trim();
  }
  await runtime.recuperarOrfaos();
  if (servidorEncerrado) throw new Error('Servidor Ayllu em encerramento.');
  return new Promise((resolve, reject) => {
    const onErr = (err) => reject(err);
    srv.once('error', onErr);
    srv.listen(porta, HOST, () => {
      srv.off('error', onErr);
      const urlExibida = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${porta}`;
      console.log(`Ayllu ${VERSAO} em ${urlExibida} (SQLite: ${db.dbPath})`);
      logger.info('Servidor iniciado', { host: HOST, porta });
      runtime.atualizarEstadoInicial()
        .then(() => { if (!servidorEncerrado) runtime.snap(); })
        .catch(() => {});
      resolve({ porta, host: HOST, url: urlExibida, dataDir: DATA_DIR, dbPath: db.dbPath, cfgPath: CFG_PATH });
    });
  });
}

export async function encerrarServidorAyllu() {
  return encerramentoServidor ??= encerrarRecursos();
}

async function encerrarRecursos() {
  servidorEncerrado = true;
  const encerrarProcessos = runtime.encerrarProcessos();
  conexoes.encerrar();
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
  await encerrarProcessos;
  db.fechar();
}

if (falhaFatal) {
  encerrarNoProcesso = encerrarServidorAyllu;
  iniciarServidorAyllu().catch(err => falhaFatal('startup', err));
  const sairLimpo = () => encerrarServidorAyllu()
    .then(() => process.exit(process.exitCode ?? 0), err => falhaFatal('uncaughtException', err));
  process.on('SIGTERM', sairLimpo);
  process.on('SIGINT', sairLimpo);
}
