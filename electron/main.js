import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, shell } from 'electron';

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

let janelaPrincipal = null;
let serverModule = null;
let portaAtiva = 4760;
let encerrando = false;

async function iniciarBackendEmbutido() {
  const userDataDir = app.getPath('userData');
  portaAtiva = await encontrarPortaLivre(4760);

  process.env.AYLLU_PACKAGED = '1';
  process.env.AYLLU_DATA_DIR = userDataDir;
  process.env.AYLLU_PORT = String(portaAtiva);
  process.env.AYLLU_ELECTRON_IMPORT = '1';

  serverModule = await import('../server.js');
  const info = await serverModule.iniciarServidorAyllu(portaAtiva);
  console.log(`[Ayllu Desktop] Backend pronto em ${info.url} (dados: ${info.dataDir})`);
  return info;
}

function criarJanelaPrincipal(urlLocal) {
  const ehMac = process.platform === 'darwin';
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
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.once('ready-to-show', () => win.show());

  // Injeta classe para ajuste nativo da barra de título hiddenInset no macOS
  if (ehMac) {
    win.webContents.on('dom-ready', () => {
      win.webContents.executeJavaScript('document.body.classList.add("electron-mac");').catch(() => {});
    });
  }

  // Abre links externos (target="_blank", Documentação, Criar um, etc.) no navegador padrão do sistema
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(urlLocal)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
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
      janelaPrincipal = criarJanelaPrincipal(info.url);

      // Modo opcional de autoteste headless para validação automatizada de empacotamento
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
