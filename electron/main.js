import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import { criarLogger } from '../build-ts/src/logging/logger.js';
import { registrarFalhasFatais } from '../build-ts/src/logging/fatal-errors.js';
import { gerarTokenSessao, montarHeaderCsp } from '../build-ts/src/security/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

// Garante nome oficial "Ayllu" para ~/Library/Application Support/Ayllu (macOS) e %APPDATA%\Ayllu (Windows)
app.setName('Ayllu');
const dataDir = process.env.AYLLU_DATA_DIR ? path.resolve(process.env.AYLLU_DATA_DIR) : app.getPath('userData');
const logger = criarLogger({ dataDir, arquivo: 'electron' });

function encontrarPortaLivre(portaInicial = 4760, maxTentativas = 60) {
  return new Promise((resolve, reject) => {
    let atual = portaInicial;
    const testar = () => {
      const s = net.createServer();
      s.unref();
      s.once('error', () => {
        if (atual - portaInicial >= maxTentativas) {
          return reject(new Error('Nenhuma porta local livre encontrada entre 4760 e 4820'));
        }
        atual++;
        testar();
      });
      s.listen(atual, '127.0.0.1', () => {
        const escolhida = s.address().port;
        s.close(() => resolve(escolhida));
      });
    };
    testar();
  });
}

function extrairUrlHttpSegura(urlBruta) {
  if (typeof urlBruta !== 'string' || !urlBruta.trim()) return null;
  try {
    const parsed = new URL(urlBruta.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed;
    return null;
  } catch {
    return null;
  }
}

let janelaPrincipal = null;
let serverModule = null;
let portaAtiva = 4760;
let origemLocalAtiva = 'http://127.0.0.1:4760';
let encerrando = false;
let encerramento;
let cspRegistrada = false;
const sessionToken = gerarTokenSessao();

function registrarCspSessao(porta) {
  if (cspRegistrada) return;
  cspRegistrada = true;
  const cspHeader = montarHeaderCsp(porta);
  const filtro = {
    urls: [`http://127.0.0.1:${porta}/*`, `http://localhost:${porta}/*`]
  };
  session.defaultSession.webRequest.onHeadersReceived(filtro, (details, callback) => {
    const headers = { ...(details.responseHeaders || {}) };
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete headers[key];
      }
    }
    headers['Content-Security-Policy'] = [cspHeader];
    callback({ responseHeaders: headers });
  });
}

function validarEventoIpcLocal(event) {
  if (!janelaPrincipal || event.sender !== janelaPrincipal.webContents) {
    throw new Error('Origem IPC nao autorizada.');
  }
  const frameUrl = event.senderFrame?.url || '';
  const parsed = extrairUrlHttpSegura(frameUrl);
  if (!parsed || parsed.origin !== origemLocalAtiva) {
    throw new Error('Frame IPC fora da origem autorizada.');
  }
}

function registrarIpcSeguranca() {
  ipcMain.removeHandler('ayllu:get-session-token');
  ipcMain.handle('ayllu:get-session-token', (event) => {
    validarEventoIpcLocal(event);
    return sessionToken;
  });

  ipcMain.removeHandler('ayllu:selecionar-pasta');
  ipcMain.handle('ayllu:selecionar-pasta', async (event) => {
    validarEventoIpcLocal(event);
    const res = await dialog.showOpenDialog(janelaPrincipal, {
      title: 'Selecionar pasta do projeto',
      properties: ['openDirectory']
    });
    if (res.canceled || !Array.isArray(res.filePaths) || !res.filePaths[0]) {
      return { canceled: true, path: null };
    }
    return { canceled: false, path: res.filePaths[0] };
  });
}

function obterOuCriarChaveMestraVault(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const vaultFile = path.join(userDataDir, 'vault.key.enc');
  if (!safeStorage.isEncryptionAvailable()) {
    logger.warn('safeStorage indisponível; usando o fallback do cofre local');
    return '';
  }
  if (fs.existsSync(vaultFile)) {
    try {
      const encBuf = fs.readFileSync(vaultFile);
      const dec = safeStorage.decryptString(encBuf).trim();
      if (/^[0-9a-fA-F]{64}$/.test(dec)) return dec;
    } catch (err) {
      logger.warn('Falha ao decifrar vault.key.enc; regenerando chave mestra protegida', { erro: err });
    }
  }
  const novaHex = crypto.randomBytes(32).toString('hex');
  const encBuf = safeStorage.encryptString(novaHex);
  fs.writeFileSync(vaultFile, encBuf, { mode: 0o600 });
  try { fs.chmodSync(vaultFile, 0o600); } catch {}
  return novaHex;
}

async function iniciarBackendEmbutido() {
  portaAtiva = await encontrarPortaLivre(4760);
  origemLocalAtiva = `http://127.0.0.1:${portaAtiva}`;
  const vaultKeyHex = obterOuCriarChaveMestraVault(dataDir);

  process.env.AYLLU_PACKAGED = '1';
  process.env.AYLLU_DATA_DIR = dataDir;
  process.env.AYLLU_PORT = String(portaAtiva);
  process.env.AYLLU_ELECTRON_IMPORT = '1';
  delete process.env.AYLLU_SESSION_TOKEN;
  if (vaultKeyHex) process.env.AYLLU_VAULT_KEY = vaultKeyHex;
  else delete process.env.AYLLU_VAULT_KEY;

  serverModule = await import('../server.js');
  delete process.env.AYLLU_VAULT_KEY;
  const info = await serverModule.iniciarServidorAyllu(portaAtiva, { sessionToken });
  console.log(`[Ayllu Desktop] Backend pronto em ${info.url} (dados: ${info.dataDir})`);
  logger.info('Backend embarcado iniciado', { porta: info.porta });
  return info;
}

function criarJanelaPrincipal(urlLocal) {
  const ehMac = process.platform === 'darwin';
  const origemAutorizada = new URL(urlLocal).origin;
  const preloadPath = path.join(APP_ROOT, 'build-ts', 'electron', 'preload.js');

  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#09090b',
    title: 'Ayllu',
    icon: path.join(APP_ROOT, 'build', 'icon.png'),
    titleBarStyle: ehMac ? 'hiddenInset' : 'default',
    trafficLightPosition: ehMac ? { x: 14, y: 14 } : undefined,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  win.once('ready-to-show', () => win.show());

  let recuperandoRenderer = false;
  async function recuperarJanela() {
    if (encerrando || recuperandoRenderer || win.isDestroyed()) return;
    recuperandoRenderer = true;
    try {
      win.show();
      const { response } = await dialog.showMessageBox(win, {
        type: 'error',
        title: 'Ayllu',
        message: 'A interface do Ayllu foi interrompida.',
        detail: 'Recarregue a janela para continuar ou feche o aplicativo.',
        buttons: ['Recarregar', 'Fechar'],
        defaultId: 0,
        cancelId: 1
      });
      if (encerrando || win.isDestroyed()) return;
      if (response === 0) await win.loadURL(urlLocal);
      else win.close();
    } catch (erro) {
      logger.error('Falha ao recuperar a janela do Ayllu', { erro });
    } finally {
      recuperandoRenderer = false;
    }
  }

  win.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    if (reason === 'clean-exit') return;
    logger.error('Renderer encerrado inesperadamente', { evento: 'render-process-gone', reason, exitCode });
    void recuperarJanela();
  });

  // Abre apenas URLs http/https validas no navegador padrao do sistema; sempre nega novas janelas Electron
  win.webContents.setWindowOpenHandler(({ url }) => {
    const parsed = extrairUrlHttpSegura(url);
    if (parsed) {
      shell.openExternal(parsed.href);
    }
    return { action: 'deny' };
  });

  // Comparacao estrita de origem contra bypass de prefixo (ex.: http://127.0.0.1:4760.evil.com)
  win.webContents.on('will-navigate', (event, url) => {
    const parsed = extrairUrlHttpSegura(url);
    if (!parsed) {
      event.preventDefault();
      return;
    }
    if (parsed.origin !== origemAutorizada) {
      event.preventDefault();
      shell.openExternal(parsed.href);
    }
  });

  win.loadURL(urlLocal).catch(erro => {
    if (encerrando || win.isDestroyed()) return;
    logger.error('Falha ao carregar a janela do Ayllu', { erro });
    return recuperarJanela();
  });
  win.on('closed', () => { janelaPrincipal = null; });
  return win;
}

async function encerrarTudo() {
  encerrando = true;
  return encerramento ??= Promise.resolve().then(() => serverModule?.encerrarServidorAyllu())
    .catch(erro => logger.error('Falha ao encerrar backend embarcado', { erro }));
}

const lockOk = app.requestSingleInstanceLock();
if (!lockOk) {
  app.quit();
} else {
  const falhaFatal = registrarFalhasFatais({ logger, encerrar: encerrarTudo, sair: codigo => app.exit(codigo) });
  app.on('second-instance', () => {
    if (janelaPrincipal) {
      if (janelaPrincipal.isMinimized()) janelaPrincipal.restore();
      janelaPrincipal.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const info = await iniciarBackendEmbutido();
      registrarCspSessao(info.porta);
      registrarIpcSeguranca();
      janelaPrincipal = criarJanelaPrincipal(info.url);

      // Modo opcional de autoteste headless para validacao automatizada de empacotamento
      if (process.env.AYLLU_SMOKE_TEST === '1') {
        setTimeout(async () => {
          await encerrarTudo();
          app.exit(process.exitCode ?? 0);
        }, 2500);
      }
    } catch (err) {
      falhaFatal('startup', err);
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverModule) {
      janelaPrincipal = criarJanelaPrincipal(`http://127.0.0.1:${portaAtiva}`);
    }
  });

  app.on('before-quit', async (e) => {
    if (!encerrando) {
      e.preventDefault();
      await encerrarTudo();
      app.exit(process.exitCode ?? 0);
    }
  });

  app.on('window-all-closed', async () => {
    await encerrarTudo();
    app.quit();
  });
}
