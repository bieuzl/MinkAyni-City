import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import { gerarTokenSessao, montarHeaderCsp } from '../build-ts/src/security/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

// Garante nome oficial "Ayllu" para ~/Library/Application Support/Ayllu (macOS) e %APPDATA%\Ayllu (Windows)
app.setName('Ayllu');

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
    console.warn('[Ayllu Desktop] safeStorage indisponivel nesta sessao do SO; fallback seguro do secretVault sera utilizado.');
    return '';
  }
  if (fs.existsSync(vaultFile)) {
    try {
      const encBuf = fs.readFileSync(vaultFile);
      const dec = safeStorage.decryptString(encBuf).trim();
      if (/^[0-9a-fA-F]{64}$/.test(dec)) return dec;
    } catch (err) {
      console.warn('[Ayllu Desktop] Falha ao decifrar vault.key.enc; regenerando chave mestra protegida:', err.message);
    }
  }
  const novaHex = crypto.randomBytes(32).toString('hex');
  const encBuf = safeStorage.encryptString(novaHex);
  fs.writeFileSync(vaultFile, encBuf, { mode: 0o600 });
  try { fs.chmodSync(vaultFile, 0o600); } catch {}
  return novaHex;
}

async function iniciarBackendEmbutido() {
  const userDataDir = app.getPath('userData');
  portaAtiva = await encontrarPortaLivre(4760);
  origemLocalAtiva = `http://127.0.0.1:${portaAtiva}`;
  const vaultKeyHex = obterOuCriarChaveMestraVault(userDataDir);

  process.env.AYLLU_PACKAGED = '1';
  process.env.AYLLU_DATA_DIR = userDataDir;
  process.env.AYLLU_PORT = String(portaAtiva);
  process.env.AYLLU_ELECTRON_IMPORT = '1';
  delete process.env.AYLLU_SESSION_TOKEN;
  if (vaultKeyHex) process.env.AYLLU_VAULT_KEY = vaultKeyHex;
  else delete process.env.AYLLU_VAULT_KEY;

  serverModule = await import('../server.js');
  delete process.env.AYLLU_VAULT_KEY;
  const info = await serverModule.iniciarServidorAyllu(portaAtiva, { sessionToken });
  console.log(`[Ayllu Desktop] Backend pronto em ${info.url} (dados: ${info.dataDir})`);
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

  win.loadURL(urlLocal);
  win.on('closed', () => { janelaPrincipal = null; });
  return win;
}

async function encerrarTudo() {
  if (encerrando) return;
  encerrando = true;
  if (serverModule?.encerrarServidorAyllu) {
    try { await serverModule.encerrarServidorAyllu(); } catch {}
  }
}

const lockOk = app.requestSingleInstanceLock();
if (!lockOk) {
  app.quit();
} else {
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
          app.exit(0);
        }, 2500);
      }
    } catch (err) {
      console.error('[Ayllu Desktop] Erro fatal ao iniciar:', err);
      await encerrarTudo();
      app.exit(1);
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
      app.exit(0);
    }
  });

  app.on('window-all-closed', async () => {
    await encerrarTudo();
    app.quit();
  });
}
