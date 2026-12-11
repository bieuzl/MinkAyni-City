import {
  MAP_PAD_X, MAP_PAD_Y, obterLotesCidade,
  obterCanvasInteriorPredio, obterCanvasTelhadoPredio,
  obterGeometriaPredio, desenharJanelasAcesasFachada,
  desenharDetalhesDinamicosPredio, calcularRotaNoPredio, atribuirPosicoesAgentesCidade,
  desenharSpritePersonagem, gerarRetratoDataURL,
  obterEstadoSolar, desenharSombrasDinamicasCidade, desenharIluminacaoEAnimacoesCidade
} from './world.js?v=2.0.0';
import { criarCacheMapa, desenharCamadaMapa } from './map-cache.js';
import { icone, anelProgressoSVG, injetarIcones } from './icons.js?v=2.0.0';
import { criarOnboarding } from './onboarding.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

injetarIcones(document);

const palco = $('palco'), canvas = $('c'), ctx = canvas.getContext('2d', { alpha: false });
const miniCanvas = $('c-mini'), miniCtx = miniCanvas.getContext('2d', { alpha: false });
let cidade = obterLotesCidade(0, new Map());
const cacheMapa = criarCacheMapa();
let projetosPorLote = new Map();
let geometriasPorLote = new Map();

// Estado vivo da Cidade Multi-Projeto (v0.5.0)
const ag = {};
const alphaTelhado = {}; // projId -> 0..1
let projetos = [], projetoAtivoId = '', modoVisaoCidade = false;
let recebeuCidade = false;
let contas = {}, clisDetectadas = [], agentProfiles = {}, integracoesStatus = {}, iaConectada = false, versaoAtual = 'v1.7.0';
const instalacaoCliEstado = {}; // cliId -> { estado, detalhe }
let permDdAbertoId = ''; // 'global' | cliId
let configServidor = { orquestracao: {}, simulacao: {}, ambiente: {}, confirmacoes: {}, fluxos: {}, perfisCli: {}, notificacoes: {}, aparencia: {}, sistema: {}, comandosRapidos: [] };
let dbInfoServidor = null;
let dockerProjetoSelecionadoId = '';
let dockerEstadoCache = null;
let estatisticas = { tarefasConcluidas: 0, tempoTotalMs: 0, tokensTotais: 0, passagensBastao: 0, iniciadoEm: Date.now() };
let ipLan = '127.0.0.1', hostnameLocal = 'localhost', recursosSistema = null;
let chkSelecionadoIdx = 0, projetoDetalheId = '', popUsoModo = 'detalhado', popRecTab = 'recursos';
let ws = null, revId = 0, revisaoPendente = null, promptOriginalRevisao = '';
let selecionadoId = null, agenteAlvoDireto = '';
const execucoesChat = new Map();
let modoChat = 'chat', projetoFeedChat = '', saidaChatAgendada = false;
let projetoTerminalChat = '', ultimaEntradaTerminal;
let filtroAtivo = '', termoBusca = '', somAtivo = false, audioCtx = null;
let loteHoverIdx = -1, loteConstrucaoIdx = 0, porteEscolhido = 'agencia';

// Estado da Aba de Configurações
let rascunho = null, camposFixosHidratados = false, agEditIdx = 0, autoSaveTimer = null, saveFadeTimer = null, resolverConfirm = null;
let agFiltroTexto = '', agFiltroConta = '', ultimoStatusSave = { txt: '', cls: '', visivel: false };
let inicioOculto = false;

// A câmera usa pixels CSS, independentemente da resolução dos canvases.
const cam = { x: 0, y: 0, z: 1 };
const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
let transicaoCamera = null;
const ZOOM_MAX = 2.2;
const ZOOM_ABRIR_TELHADO = 0.32;
let enquadramento = 'inicial';
let areaMapa, telaMapa, dprMapa, estadoMinimapa;
let arrastando = null, moveuDrag = false;

const projetoAtivo = () => projetos.find(p => p.id === projetoAtivoId) || projetos[0] || null;
const salasAtivas = () => projetoAtivo()?.salas || [];

function atualizarMalhaCidade() {
  const anteriores = projetosPorLote;
  projetosPorLote = new Map(projetos.map(p => [p.lote, p]));
  geometriasPorLote = new Map(projetos.map(({ lote, porte }) => {
    const anterior = geometriasPorLote.get(lote);
    return [lote, anterior && anterior.porte === porte ? anterior : obterGeometriaPredio(lote, porte)];
  }));
  const maiorLote = projetos.reduce((maior, p) => Math.max(maior, p.lote), -1);
  // Mantém o endereço dos projetos e abre outro lote quando todos estão ocupados.
  const qtd = Math.max(6, maiorLote + 1, projetos.length + 1);
  if (qtd === cidade.lotes.length && projetos.length === anteriores.size &&
      projetos.every(p => anteriores.get(p.lote)?.porte === p.porte && anteriores.has(p.lote))) return false;
  cidade = obterLotesCidade(qtd, projetosPorLote);
  return true;
}

function medirAreaMapa() {
  const r = palco.getBoundingClientRect();
  telaMapa = r;
  const esquerda = $('painel-esq').getBoundingClientRect();
  const chat = $('painel-cmd');
  const direita = chat.getBoundingClientRect();
  const atividade = $('painel-ativ').getBoundingClientRect();
  const mini = $('minimapa-card').getBoundingClientRect();
  const x = esquerda.width ? esquerda.right - r.left + 12 : 18;
  const fimX = direita.width && !chat.classList.contains('expandido') ? direita.left - r.left - 12 : r.width - 18;
  const y = mini.height ? mini.bottom - r.top + 12 : 18;
  const fimY = atividade.height ? atividade.top - r.top - 12 : r.height - 18;
  areaMapa = fimX > x && fimY > y
    ? { x, y, w: fimX - x, h: fimY - y }
    : { x: 0, y: 0, w: Math.max(1, r.width), h: Math.max(1, r.height) };
}

function obterMinZoom() {
  return Math.max(telaMapa.width / cidade.larguraTotal, telaMapa.height / cidade.alturaTotal);
}

function limitarCamera(vista = cam) {
  vista.z = Math.max(obterMinZoom(), Math.min(ZOOM_MAX, vista.z));
  const minX = telaMapa.width - (cidade.largura + MAP_PAD_X) * vista.z;
  const maxX = MAP_PAD_X * vista.z;
  const minY = telaMapa.height - (cidade.altura + MAP_PAD_Y) * vista.z;
  const maxY = MAP_PAD_Y * vista.z;
  vista.x = minX > maxX ? (minX + maxX) / 2 : Math.max(minX, Math.min(maxX, vista.x));
  vista.y = minY > maxY ? (minY + maxY) / 2 : Math.max(minY, Math.min(maxY, vista.y));
}

function ajustarCanvas() {
  dprMapa = window.devicePixelRatio || 1;
  medirAreaMapa();
  canvas.width = Math.max(1, Math.round(telaMapa.width * dprMapa));
  canvas.height = Math.max(1, Math.round(telaMapa.height * dprMapa));
  miniCanvas.width = Math.max(1, Math.round(miniCanvas.clientWidth * dprMapa));
  miniCanvas.height = Math.max(1, Math.round(miniCanvas.clientHeight * dprMapa));
  estadoMinimapa = null;
  const p = projetoAtivo();
  if (enquadramento === 'predio' && p && precisaRecolherChat(caixaPredio(p))) definirChatDirRecolhido(true);
  else reenquadrarMapa();
}

function caixaCidade() {
  return { x: 0, y: 0, w: cidade.largura, h: cidade.altura };
}

function caixaPredio(p) {
  const { predioBox: b } = geometriasPorLote.get(p.lote);
  return { x: b.x - 42, y: b.y - 104, w: b.w + 84, h: b.h + 224 };
}

function moverCamera(destino, suave) {
  if (!suave || movimentoReduzido.matches) {
    Object.assign(cam, destino);
    transicaoCamera = null;
    return;
  }
  const x = areaMapa.x + areaMapa.w / 2;
  const y = areaMapa.y + areaMapa.h / 2;
  const origemX = (x - cam.x) / cam.z, origemY = (y - cam.y) / cam.z;
  const destinoX = (x - destino.x) / destino.z, destinoY = (y - destino.y) / destino.z;
  const distancia = Math.hypot(destinoX - origemX, destinoY - origemY);
  transicaoCamera = {
    inicio: performance.now(), duracao: Math.min(900, 360 + distancia * 0.075),
    origemX, origemY, destinoX, destinoY, origemZ: cam.z, destino
  };
}

function atualizarTransicaoCamera(t) {
  if (!transicaoCamera) return;
  if (movimentoReduzido.matches) {
    moverCamera(transicaoCamera.destino, false);
    return;
  }
  const { inicio, duracao, origemX, origemY, destinoX, destinoY, origemZ, destino } = transicaoCamera;
  const p = Math.max(0, Math.min(1, (t - inicio) / duracao));
  const k = p * p * (3 - 2 * p);
  cam.z = origemZ + (destino.z - origemZ) * k;
  cam.x = areaMapa.x + areaMapa.w / 2 - (origemX + (destinoX - origemX) * k) * cam.z;
  cam.y = areaMapa.y + areaMapa.h / 2 - (origemY + (destinoY - origemY) * k) * cam.z;
  if (p === 1) moverCamera(destino, false);
}

function enquadrarMapa(limites, zoomMax, suave) {
  const { x, y, w, h } = areaMapa;
  const panorama = enquadramento === 'cidade' || enquadramento === 'inicial';
  const z = panorama ? obterMinZoom() : Math.max(obterMinZoom(), Math.min(zoomMax, 0.96 * Math.min(w / limites.w, h / limites.h)));
  const vista = {
    z,
    x: (panorama ? telaMapa.width / 2 : x + w / 2) - (limites.x + limites.w / 2) * z,
    y: (panorama ? telaMapa.height / 2 : y + h / 2) - (limites.y + limites.h / 2) * z
  };
  limitarCamera(vista);
  moverCamera(vista, suave);
}

function precisaRecolherChat(limites) {
  const chat = $('painel-cmd').classList;
  return !chat.contains('recolhido') && !chat.contains('expandido') &&
    0.96 * areaMapa.w / limites.w < 0.48;
}

function reenquadrarMapa() {
  if (enquadramento === 'cidade') enquadrarMapa(caixaCidade(), ZOOM_MAX, false);
  else if (enquadramento === 'inicial') enquadrarMapa(caixaCidade(), ZOOM_MAX, false);
  else if (enquadramento === 'predio' && projetoAtivo()) enquadrarMapa(caixaPredio(projetoAtivo()), 1.05, false);
  else limitarCamera();
}

function focarPredio(projId, suave = true) {
  const p = projetos.find(x => x.id === projId) || projetos[0];
  if (!p) return;
  modoVisaoCidade = false;
  $('btn-visao-cidade').classList.remove('ativa');
  if (projetoAtivoId !== p.id) {
    projetoAtivoId = p.id;
    selecionadoId = null;
    $('inspetor').style.display = 'none';
    sincronizarContextoProjetoUI();
  }
  medirAreaMapa();
  const limites = caixaPredio(p);
  if (precisaRecolherChat(limites)) definirChatDirRecolhido(true);
  enquadramento = 'predio';
  enquadrarMapa(limites, 1.05, suave);
}

function mostrarVisaoPanoramicaCidade(suave = true) {
  modoVisaoCidade = true;
  $('btn-visao-cidade').classList.add('ativa');
  selecionadoId = null;
  $('inspetor').style.display = 'none';
  enquadramento = 'cidade';
  medirAreaMapa();
  enquadrarMapa(caixaCidade(), ZOOM_MAX, suave);
}

function focarAgente(id) {
  const a = ag[id];
  if (!a) return;
  alternarSuperficie('campus');
  modoVisaoCidade = false;
  $('btn-visao-cidade').classList.remove('ativa');
  if (a.projetoId && a.projetoId !== projetoAtivoId) {
    projetoAtivoId = a.projetoId;
    sincronizarContextoProjetoUI();
  }
  selecionadoId = id;
  enquadramento = null;
  medirAreaMapa();
  const z = Math.max(cam.z, 0.95);
  const vista = { x: areaMapa.x + areaMapa.w / 2 - a.x * z, y: areaMapa.y + areaMapa.h / 2 - a.y * z, z };
  limitarCamera(vista);
  moverCamera(vista, true);
  abrirInspetor(id);
  renderizarSidebar();
}

window.addEventListener('resize', ajustarCanvas);
ajustarCanvas();

// Modal de confirmação
function pedirConfirmacao(titulo, mensagem) {
  return new Promise(resolve => {
    resolverConfirm = resolve;
    $('confirm-title').textContent = titulo;
    $('confirm-msg').textContent = mensagem;
    $('modal-confirm').style.display = 'grid';
  });
}
$('confirm-cancel').onclick = () => { $('modal-confirm').style.display = 'none'; resolverConfirm?.(false); resolverConfirm = null; };
$('confirm-ok').onclick = () => { $('modal-confirm').style.display = 'none'; resolverConfirm?.(true); resolverConfirm = null; };

// Alternância Cidade vs Configurações
function alternarSuperficie(qual, subPane = null, focarAgId = null) {
  const ehCfg = qual === 'config';
  $('aba-config').classList.toggle('aberta', ehCfg);
  document.body.classList.toggle('config-aberta', ehCfg);
  $('tab-btn-campus').classList.toggle('ativa', !ehCfg);
  $('tab-btn-config').classList.toggle('ativa', ehCfg);
  if (ehCfg) {
    inicializarRascunhoConfig();
    if (focarAgId && rascunho) {
      const idx = rascunho.agentes.findIndex(x => x.id === focarAgId);
      if (idx >= 0) agEditIdx = idx;
    }
    renderizarTudoConfig();
    if (subPane) ativarPaneConfig(subPane);
  }
}

$('ayllu-brand')?.addEventListener('click', () => alternarSuperficie('campus'));
$('tab-btn-campus').onclick = () => alternarSuperficie('campus');
$('tab-btn-config').onclick = () => alternarSuperficie('config');
$('btn-voltar-app').onclick = () => alternarSuperficie('campus');
$('btn-fechar-config').onclick = () => alternarSuperficie('campus');

// Ciclo solar sempre automático acompanhando o relógio real do sistema
const modoIluminacao = 'auto';
let ultimoSegundoSolar, estadoSolar;

function ativarPaneConfig(paneId) {
  if ($('cfg-busca-input').value.trim()) {
    $('cfg-busca-input').value = '';
    aplicarFiltroBuscaConfig('');
  }
  document.querySelectorAll('.cfg-nav-item').forEach(b => b.classList.toggle('ativa', b.dataset.pane === paneId));
  document.querySelectorAll('.cfg-pane').forEach(p => {
    const ativo = p.id === paneId;
    p.classList.toggle('ativa', ativo);
    if (ativo) $('cfg-bc-atual').textContent = p.dataset.titulo || 'Preferências Base';
  });
  document.querySelector('.cfg-body-scroll')?.classList.toggle('modo-split', paneId === 'pane-agentes');
  if (paneId === 'pane-workspaces') carregarDockerProjeto();
}

// Sub-abas internas (Motores IA, Skills, Geral)
document.querySelectorAll('.cfg-subtabs').forEach(bar => {
  bar.addEventListener('click', e => {
    const btn = e.target.closest('.cfg-subtab');
    if (!btn) return;
    const pane = bar.closest('.cfg-pane');
    if (!pane) return;
    bar.querySelectorAll('.cfg-subtab').forEach(b => b.classList.toggle('ativa', b === btn));
    pane.querySelectorAll('.cfg-subpane').forEach(sp => sp.classList.toggle('ativa', sp.id === btn.dataset.sub));
  });
});
document.querySelectorAll('.cfg-nav-item').forEach(btn => {
  btn.onclick = () => {
    if (rascunho) coletarCamposFixosNoRascunho();
    ativarPaneConfig(btn.dataset.pane);
  };
});

function aplicarFiltroBuscaConfig(termo) {
  const q = termo.toLowerCase().trim();
  const cont = $('cfg-container');
  if (!q) {
    cont.classList.remove('em-busca');
    document.querySelectorAll('.cfg-row, .cfg-sec-wrap, .cfg-pane').forEach(el => el.classList.remove('oculto-busca', 'sem-match'));
    const navAtiva = document.querySelector('.cfg-nav-item.ativa')?.dataset.pane || 'pane-geral';
    if ($(navAtiva)) $('cfg-bc-atual').textContent = $(navAtiva).dataset.titulo || 'Preferências Base';
    document.querySelector('.cfg-body-scroll')?.classList.toggle('modo-split', navAtiva === 'pane-agentes');
    return;
  }
  document.querySelector('.cfg-body-scroll')?.classList.remove('modo-split');
  cont.classList.add('em-busca');
  $('cfg-bc-atual').textContent = `Pesquisa: "${termo.trim()}"`;
  document.querySelectorAll('.cfg-pane').forEach(pane => {
    let paneMatch = false;
    pane.querySelectorAll('.cfg-sec-wrap').forEach(sec => {
      let secMatch = false;
      const headTxt = (sec.querySelector('.cfg-sec-title')?.textContent || '').toLowerCase();
      const rows = sec.querySelectorAll('.cfg-row');
      if (!rows.length) secMatch = sec.textContent.toLowerCase().includes(q);
      else rows.forEach(r => {
        const ok = headTxt.includes(q) || r.textContent.toLowerCase().includes(q);
        r.classList.toggle('oculto-busca', !ok);
        if (ok) secMatch = true;
      });
      sec.classList.toggle('oculto-busca', !secMatch);
      if (secMatch) paneMatch = true;
    });
    pane.classList.toggle('sem-match', !paneMatch);
  });
}
$('cfg-busca-input').oninput = e => aplicarFiltroBuscaConfig(e.target.value);

function beep(freq = 520, dur = 0.08, tipo = 'triangle', forcar = false) {
  if (!somAtivo && !forcar) return;
  const volPct = Number(configServidor.simulacao?.volumeSom ?? 50) / 100;
  if (volPct <= 0 && !forcar) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = tipo;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    g.gain.setValueAtTime(0.06 * Math.max(0.25, volPct), audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + dur);
  } catch {}
}

function tocarChime(estilo = null, forcar = false) {
  const s = estilo || configServidor.notificacoes?.som || 'triunfo';
  if (s === 'cristal') {
    beep(880, 0.09, 'sine', forcar);
    setTimeout(() => beep(1320, 0.14, 'sine', forcar), 90);
  } else if (s === 'sino') {
    beep(660, 0.14, 'triangle', forcar);
    setTimeout(() => beep(990, 0.18, 'sine', forcar), 110);
  } else if (s === 'pulso') {
    beep(440, 0.07, 'sine', forcar);
    setTimeout(() => beep(554, 0.09, 'sine', forcar), 80);
  } else {
    beep(523.25, 0.08, 'triangle', forcar);
    setTimeout(() => beep(659.25, 0.09, 'triangle', forcar), 80);
    setTimeout(() => beep(783.99, 0.14, 'triangle', forcar), 160);
  }
}

function dispararNotificacao(titulo, corpo, forcar = false) {
  const n = configServidor.notificacoes || {};
  tocarChime(n.som, forcar);
  if (!forcar && n.ativadas === false) return;
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted') {
    try { new Notification(titulo, { body: corpo }); } catch {}
  } else if (forcar && Notification.permission !== 'denied') {
    Notification.requestPermission().then(p => {
      if (p === 'granted') try { new Notification(titulo, { body: corpo }); } catch {}
      atualizarPermissaoNotifUI();
    }).catch(() => {});
  }
}

function enviar(mensagem) {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(mensagem));
  return true;
}

function atualizarIndicadorSave(txt, cls = '', persistir = false) {
  clearTimeout(saveFadeTimer);
  const el = $('cfg-save-indicator');
  const pill = $('ag-save-pill');
  // Sem toasts de "Salvo" / "Salvando…" (estética Orca silenciosa) — exibe apenas erros reais
  if (!txt || txt === 'Sincronizado' || txt === 'Salvo' || txt === 'Salvando…' || cls === 'salvo' || cls === 'pendente') {
    ultimoStatusSave = { txt: '', cls: '', visivel: false };
    if (el) { el.className = ''; el.textContent = ''; }
    if (pill) { pill.className = 'ag-save-pill'; pill.textContent = ''; }
    return;
  }
  ultimoStatusSave = { txt, cls, visivel: true };
  if (el) { el.textContent = txt; el.className = `visivel ${cls}`.trim(); }
  if (pill) { pill.textContent = txt; pill.className = `ag-save-pill visivel ${cls}`.trim(); }
  if (!persistir) {
    saveFadeTimer = setTimeout(() => {
      ultimoStatusSave.visivel = false;
      el?.classList.remove('visivel');
      pill?.classList.remove('visivel');
    }, 3200);
  }
}

function marcarAlteracaoConfig() {
  if (!rascunho) return;
  coletarCamposFixosNoRascunho();
  const auto = rascunho.ambiente?.autoSalvarConfig !== false;
  $('btn-salvar-manual').style.display = auto ? 'none' : 'inline-flex';
  if (auto) {
    atualizarIndicadorSave('Salvando…', 'pendente');
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      sincronizarJsonBruto();
      enviar({ t: 'salvarConfigCompleta', cfg: rascunho });
    }, 380);
  } else {
    atualizarIndicadorSave('Alterações não salvas', 'pendente');
  }
}

$('btn-salvar-manual').onclick = () => {
  if (!rascunho) return;
  coletarCamposFixosNoRascunho();
  sincronizarJsonBruto();
  atualizarIndicadorSave('Salvando…', 'pendente');
  enviar({ t: 'salvarConfigCompleta', cfg: rascunho });
};

// =========================================================================
// AUTENTICACAO LOCAL DE SESSAO (BRIDGE ELECTRON + FETCH / WEBSOCKET)
// =========================================================================
let tokenSessaoCache = '';
let tokenSessaoPromise = null;

if (window.aylluBridge?.isDesktop && window.aylluBridge.platform === 'darwin') {
  document.body.classList.add('electron-mac');
}

async function obterTokenSessaoAyllu() {
  if (tokenSessaoCache) return tokenSessaoCache;
  if (!tokenSessaoPromise) {
    tokenSessaoPromise = (async () => {
      if (window.aylluBridge && typeof window.aylluBridge.getSessionToken === 'function') {
        const tok = await window.aylluBridge.getSessionToken();
        if (typeof tok === 'string' && tok.trim()) {
          tokenSessaoCache = tok.trim();
          return tokenSessaoCache;
        }
      }
      const meta = document.querySelector('meta[name="ayllu-session-token"]');
      if (meta) {
        const tok = String(meta.getAttribute('content') || '').trim();
        meta.remove();
        if (tok) {
          tokenSessaoCache = tok;
          return tokenSessaoCache;
        }
      }
      return '';
    })().finally(() => { tokenSessaoPromise = null; });
  }
  return tokenSessaoPromise;
}

async function fetchApi(url, opts = {}) {
  const token = await obterTokenSessaoAyllu();
  const headers = new Headers(opts.headers || {});
  if (token) headers.set('x-ayllu-token', token);
  return fetch(url, { ...opts, headers });
}

// =========================================================================
// CONEXÃO WEBSOCKET MULTI-PROJETO
// =========================================================================
async function conecta() {
  const token = await obterTokenSessaoAyllu();
  const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  const protocolos = token ? ['ayllu-v1', `ayllu-token.${token}`] : ['ayllu-v1'];
  ws = new WebSocket(wsUrl, protocolos);
  ws.onopen = () => {
    $('st-dot')?.classList.remove('off');
    if ($('ayllu-brand')) $('ayllu-brand').title = `Servidor local conectado · ${versaoAtual}`;
  };
  ws.onclose = () => {
    onboarding.desconectar();
    for (const estado of execucoesChat.values()) {
      if (estado.execucao?.estado === 'running') estado.execucao.estado = 'desconectado';
    }
    atualizarIndicadorChat();
    agendarSaidaChat();
    $('st-dot')?.classList.add('off');
    if ($('ayllu-brand')) $('ayllu-brand').title = 'Servidor desconectado · reconectando…';
    $('modal-rev').style.display = 'none';
    setTimeout(conecta, 2000);
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (onboarding.receber(m)) return;
    if (m.t === 'snap') {
      const primeiraVez = !recebeuCidade;
      recebeuCidade = true;
      const ocupacaoAnterior = projetosPorLote;
      versaoAtual = m.versao || 'v1.7.0';
      if ($('ayllu-brand')) $('ayllu-brand').title = `Servidor local conectado · ${versaoAtual}`;
      if ($('sobre-versao-lbl')) $('sobre-versao-lbl').textContent = versaoAtual;
      iaConectada = Boolean(m.iaConectada);
      projetos = m.projetos || [];
      const malhaMudou = atualizarMalhaCidade();
      const ocupacaoMudou = ocupacaoAnterior.size !== projetosPorLote.size ||
        projetos.some(p => ocupacaoAnterior.get(p.lote)?.id !== p.id);
      if (!projetoAtivoId || !projetos.some(p => p.id === projetoAtivoId)) {
        projetoAtivoId = projetos[0]?.id || '';
      }
      contas = {};
      (m.contas || []).forEach(c => { contas[c.id] = c; });
      if (rascunho) {
        rascunho.contas = Object.values(contas).map(({ tokensUsados, chaveDefinida, ...c }) => structuredClone(c));
      }
      configServidor = m.configCompleta || configServidor;
      $('rev').checked = Boolean(configServidor.orquestracao?.revisaoPadrao);
      for (const id of execucoesChat.keys()) {
        if (!projetos.some(projeto => projeto.id === id)) execucoesChat.delete(id);
      }
      clisDetectadas = m.clisDetectadas || [];
      if (m.agentProfiles) agentProfiles = m.agentProfiles;
      integracoesStatus = m.integracoesStatus || {};
      if (m.estatisticas) estatisticas = m.estatisticas;
      if (m.dbInfo) { dbInfoServidor = m.dbInfo; renderizarInfoBancoLocal(); }
      if (m.ipLan) ipLan = m.ipLan;
      if (m.hostname) hostnameLocal = m.hostname;

      atribuirPosicoesAgentesCidade(ag, projetos);
      if (primeiraVez) {
        if (areaMapa.w < telaMapa.width / 2 && !$('painel-cmd').classList.contains('expandido')) {
          definirChatDirRecolhido(true);
        }
        if (projetoAtivoId) focarPredio(projetoAtivoId, false);
        else reenquadrarMapa();
      } else if (malhaMudou || ocupacaoMudou) {
        if (enquadramento === 'inicial' && projetoAtivoId) focarPredio(projetoAtivoId);
        else reenquadrarMapa();
      }

      sincronizarSeletorProjetosTopbar();
      atualizarTopbarCidade();
      renderizarContasTopbar();
      if ($('modal-conectar-ia') && $('modal-conectar-ia').style.display !== 'none') {
        renderizarModalConectarIaClis();
      }
      sincronizarContextoProjetoUI();
      onboarding.atualizar({
        estado: m.onboarding, projetos, projetoAtivoId, iaConectada,
        contas: Object.values(contas), clis: clisDetectadas.filter(c => c.categoria === 'agente-cli' && c.id !== 'ollama')
      });
      aplicarAparenciaGlobal();
      renderizarComandosRapidosCampus();
      atualizarStatusBarConfig();
      atualizarPopoversAbertos();

      if ($('aba-config').classList.contains('aberta') && rascunho) {
        renderizarLotesCidadeSettings();
        renderizarChecklist();
        renderizarClisDetectadas();
        renderizarContasAtivasNoCli();
        renderizarConfigAgentes();
        renderizarEstatisticas();
        renderizarSkillsDetectadas();
        renderizarIntegracoesProvedores();
        renderizarMcps();
        renderizarArtefatosPills();
        renderizarGitStatusEWorktrees();
        renderizarMobileBeta();
      }
      if (selecionadoId && ag[selecionadoId]) atualizarDadosInspetor(ag[selecionadoId]);
    } else if (m.t === 'log') {
      const p = projetos.find(x => x.id === m.projetoId);
      if (p) {
        p.logs = p.logs || [];
        p.logs.push(m);
        if (p.logs.length > 120) p.logs.shift();
      }
      if (!m.projetoId || m.projetoId === projetoAtivoId) {
        adicionarLinhaLog(m, true);
        const execucao = execucoesChat.get(projetoAtivoId)?.execucao;
        if (execucao && m.execucaoId === execucao.execucaoId) execucao.resposta = '';
        renderizarFeedChatDiretor();
      }
      if (m.tipo === 'ok') {
        if (configServidor.notificacoes?.tarefaConcluida !== false) dispararNotificacao(`Entrega concluída · ${p?.nome || 'Ayllu'}`, m.msg || 'Tarefa finalizada.');
        else beep(660, 0.08, 'triangle');
      } else if (m.msg?.includes('Bastão')) {
        if (configServidor.notificacoes?.passagemBastao) dispararNotificacao(`Passagem de Bastão · ${p?.nome || 'Ayllu'}`, m.msg);
        else { beep(440, 0.07, 'square'); setTimeout(() => beep(660, 0.11, 'triangle'), 85); }
      }
    } else if (m.t === 'execucaoIa') {
      receberExecucaoChat(m);
    } else if (m.t === 'passagem') {
      const a = ag[m.de], b = ag[m.para];
      if (a && b) {
        const proj = projetos.find(x => x.id === (m.projetoId || a.projetoId));
        const geom = proj ? obterGeometriaPredio(proj.lote, proj.porte) : null;
        const pDest = b.pontoVisita || [b.mesa[0] + (a.x < b.mesa[0] ? -24 : 24), b.mesa[1] + 4];
        a.q = [...calcularRotaNoPredio(a.x, a.y, pDest[0], pDest[1], geom), { w: 750 }];
        a.carry = m.bastao ? 2 : 1;
      }
    } else if (m.t === 'revisar') {
      revId = m.id;
      revisaoPendente = m;
      promptOriginalRevisao = m.prompt || '';
      $('rev-title').innerHTML = `${icone('crown', 16)} Aprovação Executiva · ${esc(m.projetoNome || 'Edifício')}`;
      $('rp').value = promptOriginalRevisao;
      $('modal-rev').style.display = 'grid';
      $('rp').focus();
      if (configServidor.notificacoes?.precisaAprovacao !== false) {
        dispararNotificacao(`Aprovação necessária · ${m.projetoNome || 'Edifício'}`, 'O Diretor Geral aguarda sua revisão do prompt.');
      } else beep(580, 0.09, 'sine');
    } else if (m.t === 'parado') {
      if (!revisaoPendente || revisaoPendente.projetoId === m.projetoId) {
        revisaoPendente = null;
        $('modal-rev').style.display = 'none';
      }
    } else if (m.t === 'projetoCriado') {
      if (m.ok) {
        $('modal-lote').style.display = 'none';
        alternarSuperficie('campus');
        focarPredio(m.projetoId, true);
        beep(680, 0.1, 'triangle');
      } else {
        $('lote-erro').textContent = m.erro || 'Erro ao criar edifício';
      }
    } else if (m.t === 'arquivo') {
      $('arqs-path-head').textContent = m.caminho;
      $('arqs-conteudo').textContent = m.conteudo || '(arquivo vazio)';
      if ($('cfg-viewer-path')) $('cfg-viewer-path').textContent = m.caminho;
      if ($('cfg-viewer-pre')) $('cfg-viewer-pre').textContent = m.conteudo || '(arquivo vazio)';
      if ($('cfg-viewer-md')) $('cfg-viewer-md').innerHTML = renderizarMarkdownSeguro(m.conteudo || '(arquivo vazio)');
    } else if (m.t === 'terminalSaida') {
      const sid = m.sessaoId || 'console';
      const buf = (termHistorico[sid] ||= []);
      if (m.tipo === 'done') {
        if (m.codigo !== 0) buf.push(`\x1b[31m[processo encerrou com código ${m.codigo}]\x1b[0m`);
      } else if (m.texto) {
        const linhas = String(m.texto).replace(/\r\n/g, '\n').split('\n');
        for (const l of linhas) {
          if (l || linhas.length === 1) buf.push(m.tipo === 'err' && !l.includes('\x1b[') ? `\x1b[31m${l}\x1b[0m` : l);
        }
        if (buf.length > 400) buf.splice(0, buf.length - 400);
      }
      fwAtualizarTerminalSaida(sid);
    } else if (m.t === 'aprovarComandoTerminal' && m.approvalId) {
      const titulo = m.destrutivo ? 'Confirmar comando potencialmente destrutivo' : 'Aprovar execução no terminal';
      const corpo = `${m.motivo || 'Confirmação de segurança obrigatória.'}\n\nComando:\n${m.comando}\n\nDeseja autorizar esta execução única?`;
      pedirConfirmacao(titulo, corpo).then(ok => {
        if (ok) {
          enviar({ t: 'confirmarAprovacaoComando', approvalId: m.approvalId });
        } else {
          enviar({ t: 'rejeitarAprovacaoComando', approvalId: m.approvalId });
        }
      });
    } else if (m.t === 'aprovacaoComandoResultado') {
      if (m.ok && m.approvalId && m.comando) {
        enviar({
          t: 'executarTerminal',
          projetoId: m.projetoId || projetoAtivoId,
          sessaoId: m.sessaoId || 'console',
          comando: m.comando,
          approvalId: m.approvalId
        });
      }
    } else if (m.t === 'listaNotasMd') {
      fwReceberListaNotas(m);
    } else if (m.t === 'notaMdConteudo') {
      fwReceberConteudoNota(m);
    } else if (m.t === 'notaMdSalva') {
      fwReceberNotaSalva(m);
    } else if (m.t === 'resultadoGit') {
      atualizarIndicadorSave(m.detalhe || (m.ok ? 'Git atualizado' : 'Erro Git'), m.ok ? 'salvo' : 'erro');
    } else if (m.t === 'configSalva') {
      if (m.projetoId && m.projetoId === projetoDetalheId) {
        $('prj-det-erro').textContent = m.ok ? '' : (m.erro || 'Erro ao salvar projeto');
      }
      if (m.ok) {
        atualizarIndicadorSave('Salvo', 'salvo');
      } else atualizarIndicadorSave('Erro: ' + m.erro, 'erro');
    } else if (m.t === 'contasIaAtualizadas') {
      if (!m.ok) {
        atualizarIndicadorSave('Erro ao atualizar IA: ' + (m.erro || 'falha desconhecida'), 'erro');
      }
    } else if (m.t === 'resultadoTesteConta') {
      const el = document.querySelector(`[data-teste-res="${m.id}"]`);
      if (el) {
        el.className = 'st-tag ' + (m.ok ? 'ok' : 'warn');
        el.textContent = m.ok ? `Conectado (${m.ms}ms): ${m.detalhe}` : `Falha (${m.ms}ms): ${m.detalhe}`;
      }
    } else if (m.t === 'resultadoTesteMcp') {
      const el = document.querySelector(`[data-mcp-res="${m.id}"]`);
      if (el) {
        el.className = 'st-tag ' + (m.ok ? 'ok' : 'warn');
        el.textContent = m.ok ? `OK (${m.ms}ms): ${m.detalhe}` : `Falha (${m.ms}ms): ${m.detalhe}`;
      }
    } else if (m.t === 'resultadoTesteIntegracao') {
      const box = $('integ-modal-teste-res');
      if (box) {
        box.style.display = 'block';
        box.innerHTML = `<span class="st-tag ${m.ok ? 'ok' : 'warn'}">${m.ok ? `Conectado (${m.ms}ms): ` : `Falha (${m.ms}ms): `}${esc(m.detalhe || '')}</span>`;
      }
    } else if (m.t === 'integracaoSalva') {
      if (m.ok) {
        if ($('modal-integracao')) $('modal-integracao').style.display = 'none';
      } else {
        const box = $('integ-modal-teste-res');
        if (box) { box.style.display = 'block'; box.innerHTML = `<span class="st-tag warn">Erro: ${esc(m.erro || '')}</span>`; }
      }
    } else if (m.t === 'statusInstalacaoCli' && m.id) {
      instalacaoCliEstado[m.id] = { estado: m.estado || 'idle', detalhe: m.detalhe || '' };
      if (m.estado === 'concluido') delete instalacaoCliEstado[m.id];
      renderizarClisDetectadas();
    } else if (m.t === 'clisEscaneadas') {
      atualizarIndicadorSave(`${m.total} ferramentas verificadas`, 'salvo');
    } else if (m.t === 'abertoExterno') {
      atualizarIndicadorSave(m.ok ? `Aberto em ${m.app}` : `Falha: ${m.erro}`, m.ok ? 'salvo' : 'erro');
    } else if (m.t === 'recursosSistema') {
      recursosSistema = m;
      renderizarPopoverRecursos();
    } else if (m.t === 'resultadoBuscaSessoes') {
      renderizarResultadoBuscaSessoes(m.termo || '', m.itens || []);
    } else if (m.t === 'projetoAtualizado') {
      atualizarIndicadorSave(m.ok ? 'Projeto atualizado' : ('Erro: ' + (m.erro || '')), m.ok ? 'salvo' : 'erro');
    } else if (m.t === 'avisoSistema') {
      atualizarIndicadorSave(m.mensagem || 'Ação bloqueada', 'erro');
      if (m.tipo === 'sem-ia') {
        pedirConfirmacao('Nenhuma IA conectada', m.mensagem + '\n\nDeseja abrir Motores IA agora?').then(ok => {
          if (ok) alternarSuperficie('config', 'pane-motores');
        });
      } else if (m.tipo === 'sem-projeto') {
        pedirConfirmacao('Nenhum projeto ativo', m.mensagem + '\n\nDeseja abrir Projetos agora?').then(ok => {
          if (ok) alternarSuperficie('config', 'pane-workspaces');
        });
      } else if (m.tipo === 'sem-agentes') {
        pedirConfirmacao('Equipe vazia', m.mensagem + '\n\nDeseja abrir Equipes agora?').then(ok => {
          if (ok) alternarSuperficie('config', 'pane-agentes');
        });
      }
    } else if (m.t === 'estadoResetado') {
      if (m.ok) {
        rascunho = null;
        if ($('aba-config').classList.contains('aberta')) inicializarRascunhoConfig();
        atualizarIndicadorSave('Estado limpo restaurado', 'salvo');
      } else {
        atualizarIndicadorSave('Erro ao resetar: ' + (m.erro || ''), 'erro');
      }
    }
  };
}

// =========================================================================
// SELETOR DE PROJETO, MODAL DE LOTE LIVRE & HUD CONTEXTUAL
// =========================================================================
function sincronizarSeletorProjetosTopbar() {
  const sels = [$('sel-projeto-hud'), $('sel-projeto-chat')].filter(Boolean);
  for (const sel of sels) {
    sel.innerHTML = '';
    if (!projetos.length) {
      const op = document.createElement('option');
      op.value = '';
      op.textContent = sel.id === 'sel-projeto-chat' ? 'Sem projeto' : `${cidade.visiveis.length - projetosPorLote.size} lotes livres`;
      sel.append(op);
      continue;
    }
    for (const p of projetos) {
      const op = document.createElement('option');
      op.value = p.id;
      const tagTrab = p.trabalhandoQtd > 0 ? ` (${p.trabalhandoQtd})` : '';
      op.textContent = `${p.nome}${tagTrab}`;
      if (p.id === projetoAtivoId) op.selected = true;
      sel.append(op);
    }
  }
}

$('sel-projeto-hud').onchange = e => { if (e.target.value) focarPredio(e.target.value, true); };
$('sel-projeto-chat')?.addEventListener('change', e => { if (e.target.value) focarPredio(e.target.value, true); });
$('btn-visao-cidade').onclick = () => {
  if (!modoVisaoCidade) mostrarVisaoPanoramicaCidade(true);
  else voltarDaPanoramica();
};

function voltarDaPanoramica() {
  if (!modoVisaoCidade) return;
  if (projetoAtivoId) {
    focarPredio(projetoAtivoId, true);
  } else {
    modoVisaoCidade = false;
    $('btn-visao-cidade').classList.remove('ativa');
    enquadramento = 'inicial';
    medirAreaMapa();
    reenquadrarMapa();
  }
}

function escreverTextoChat(destino, texto) {
  const partes = texto.split(/^```[^\r\n]*\r?\n|^\s*```[ \t]*(?:\r?\n|$)/m);
  const blocos = partes.map((parte, indice) => {
    if (indice % 2 === 0) return document.createTextNode(parte);
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = parte.replace(/\r?\n$/, '');
    pre.append(code);
    return pre;
  });
  destino.replaceChildren(...blocos);
}

function criarItemChat({ tipo, nome, h, ts, msg }) {
  const item = document.createElement('div');
  const hora = document.createElement('time');
  hora.className = 'mono';
  hora.textContent = h || new Date(ts).toLocaleTimeString('pt-BR');
  if (ts) hora.dateTime = new Date(ts).toISOString();
  const voce = tipo === 'chat-pedido';
  const erro = tipo === 'chat-erro';
  if (voce || erro || tipo === 'chat-resposta') {
    item.className = 'chat-msg' + (voce ? ' voce' : erro ? ' erro' : '');
    const meta = document.createElement('div');
    meta.className = 'chat-msg-meta';
    const autor = document.createElement('strong');
    autor.textContent = voce ? 'Você' : 'Diretor Geral';
    meta.append(autor);
    if (!voce && nome && nome !== 'Diretor Geral') {
      const badge = document.createElement('span');
      badge.className = 'chat-motor';
      badge.textContent = nome;
      meta.append(badge);
    }
    meta.append(hora);
    const corpo = document.createElement('div');
    corpo.className = 'chat-msg-texto';
    escreverTextoChat(corpo, String(msg || ''));
    item.append(meta, corpo);
  } else {
    item.className = 'chat-timeline';
    const linha = document.createElement('span');
    const status = tipo === 'ok' && msg?.startsWith('Entregue ao Diretor (') ? 'Entregue ao Diretor' : msg || '';
    linha.textContent = nome && nome !== 'Sistema' && !status.startsWith(nome) ? `${nome} · ${status}` : status;
    item.append(hora, linha);
  }
  return item;
}

function atualizarRespostaChat() {
  const feed = $('chat-feed');
  const execucao = execucoesChat.get(projetoAtivoId)?.execucao;
  let resposta = $('chat-resposta-ativa');
  if (!execucao?.resposta) { resposta?.remove(); return; }
  const rolar = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 50;
  if (!resposta) {
    resposta = criarItemChat({ tipo: 'chat-resposta', nome: execucao.motor, ts: execucao.inicio });
    resposta.id = 'chat-resposta-ativa';
    feed.append(resposta);
  }
  escreverTextoChat(resposta.querySelector('.chat-msg-texto'), execucao.resposta);
  if (rolar) feed.scrollTop = feed.scrollHeight;
}

function renderizarFeedChatDiretor() {
  const feed = $('chat-feed');
  const p = projetoAtivo();
  const rolar = projetoFeedChat !== projetoAtivoId || feed.scrollHeight - feed.clientHeight - feed.scrollTop < 50;
  const scroll = feed.scrollTop;
  projetoFeedChat = projetoAtivoId;
  const itens = (p?.logs || []).slice(-60);
  if (itens.length) {
    feed.replaceChildren(...itens.map(log => log.id === 'voce' && log.msg?.startsWith('Pedido recebido: ')
      ? criarItemChat({ ...log, tipo: 'chat-pedido', msg: log.msg.slice('Pedido recebido: '.length) })
      : criarItemChat(log)));
  } else {
    const vazio = document.createElement('div');
    vazio.className = 'chat-empty';
    vazio.textContent = p ? 'Faça uma pergunta ou envie uma tarefa ao Diretor Geral.' : 'Funde um projeto local para iniciar a conversa.';
    feed.replaceChildren(vazio);
  }
  atualizarRespostaChat();
  feed.scrollTop = rolar ? feed.scrollHeight : scroll;
  atualizarIndicadorChat();
  agendarSaidaChat();
}

function atualizarIndicadorChat() {
  const execucao = execucoesChat.get(projetoAtivoId)?.execucao;
  const rodando = execucao?.estado === 'running';
  $('chat-live').hidden = !rodando;
  $('chat-terminal-ativo').hidden = !rodando || modoChat === 'terminal';
  const legenda = rodando ? `${execucao.etapa === 'Refinando escopo' ? 'Refinando via' : 'Executando via'} ${execucao.motor}` : '';
  if ($('chat-live-motor').textContent !== legenda) $('chat-live-motor').textContent = legenda;
  if (rodando) $('chat-live-seg').textContent = `· ${Math.max(0, Math.floor((Date.now() - execucao.inicio) / 1000))}s`;
}

function statusExecucaoChat(execucao) {
  if (execucao.estado === 'running') return 'running';
  if (execucao.estado === 'desconectado') return 'Conexão interrompida';
  if (execucao.estado === 'cancelado') return 'Interrompido';
  if (execucao.estado === 'ok') return execucao.codigo === 0 ? 'exit 0' : 'Concluído';
  return Number.isInteger(execucao.codigo) && execucao.codigo !== 0 ? `Erro · exit ${execucao.codigo}` : 'Erro';
}

function renderizarTerminalChat() {
  if (modoChat !== 'terminal') return;
  const estado = execucoesChat.get(projetoAtivoId);
  const saida = $('chat-terminal-saida');
  const rolar = projetoTerminalChat !== projetoAtivoId || saida.scrollHeight - saida.clientHeight - saida.scrollTop < 50;
  const execucao = estado?.execucao;
  const status = execucao ? `${execucao.motor} · ${statusExecucaoChat(execucao)}` : 'Aguardando execução';
  if ($('chat-terminal-status').textContent !== status) $('chat-terminal-status').textContent = status;
  const entradas = estado?.saida || [];
  const indice = projetoTerminalChat === projetoAtivoId ? entradas.indexOf(ultimaEntradaTerminal) : -1;
  projetoTerminalChat = projetoAtivoId;
  ultimaEntradaTerminal = entradas.at(-1);
  if (indice < 0) saida.replaceChildren();
  while (saida.childElementCount > indice + 1) saida.firstElementChild.remove();
  saida.append(...entradas.slice(indice + 1).map(({ tipo, texto }) => {
    const span = document.createElement('span');
    span.className = `chat-term-${tipo}`;
    span.textContent = texto;
    return span;
  }));
  $('chat-terminal-copiar').disabled = $('chat-terminal-limpar').disabled = !entradas.length;
  if (rolar) saida.scrollTop = saida.scrollHeight;
}

function agendarSaidaChat() {
  if (saidaChatAgendada) return;
  saidaChatAgendada = true;
  queueMicrotask(() => {
    saidaChatAgendada = false;
    atualizarRespostaChat();
    renderizarTerminalChat();
  });
}

function receberExecucaoChat(evento) {
  const { projetoId, execucaoId, tipo } = evento;
  let estado = execucoesChat.get(projetoId);
  if (!estado) {
    estado = { execucao: null, saida: [], tamanho: 0 };
    execucoesChat.set(projetoId, estado);
  }
  if (estado.execucao?.execucaoId !== execucaoId) estado.execucao = { ...evento, estado: 'running', resposta: '' };
  const execucao = estado.execucao;
  const reconectou = execucao.estado === 'desconectado';
  if (reconectou) execucao.estado = 'running';
  let textoSaida = '';
  let estilo = tipo;
  if (tipo === 'inicio') textoSaida = `\n[${evento.agente} · ${evento.motor}] running\n`;
  if (tipo === 'comando') textoSaida = `$ ${evento.texto}\n`;
  if (tipo === 'stdout' || tipo === 'stderr') textoSaida = evento.texto;
  if (tipo === 'resposta') execucao.resposta += evento.texto;
  if (tipo === 'fim') {
    execucao.estado = evento.estado;
    execucao.codigo = evento.codigo;
    if (evento.estado !== 'ok') execucao.resposta = '';
    textoSaida = `\n[${statusExecucaoChat(execucao)}]${evento.estado === 'erro' ? '\n' + evento.texto : ''}\n`;
    estilo = evento.estado;
  }
  if (textoSaida) {
    const anterior = estado.saida.at(-1);
    const separador = (tipo === 'stdout' || tipo === 'stderr') && anterior &&
      anterior.tipo !== tipo && !anterior.texto.endsWith('\n') ? '\n' : '';
    const texto = separador + textoSaida.slice(-255_999);
    estado.saida.push({ tipo: estilo, texto });
    estado.tamanho += texto.length;
    while (estado.saida.length > 600 || estado.tamanho > 256_000) estado.tamanho -= estado.saida.shift().texto.length;
  }
  if (projetoAtivoId === projetoId) {
    if (tipo === 'inicio' || tipo === 'fim' || reconectou) atualizarIndicadorChat();
    agendarSaidaChat();
  }
}

function abrirModoChat(modo) {
  if (modo === 'terminal' && $('painel-cmd').classList.contains('expandido')) alternarExpandirPrompt(false);
  modoChat = modo;
  const terminal = modo === 'terminal';
  $('chat-conversa').hidden = terminal;
  $('chat-terminal').hidden = !terminal;
  $('btn-cmd-expandir').hidden = terminal;
  $('chat-modo-chat').setAttribute('aria-pressed', String(!terminal));
  $('chat-modo-terminal').setAttribute('aria-pressed', String(terminal));
  $('chat-terminal-feedback').textContent = '';
  atualizarIndicadorChat();
  renderizarTerminalChat();
  if (!terminal) $('chat-feed').scrollTop = $('chat-feed').scrollHeight;
}

function focarCompositorChat() {
  if ($('painel-cmd').classList.contains('recolhido')) definirChatDirRecolhido(false);
  if (modoChat !== 'chat') abrirModoChat('chat');
  const compositor = $('t');
  compositor.focus();
  return compositor;
}

$('chat-modo-chat').onclick = () => abrirModoChat('chat');
$('chat-modo-terminal').onclick = () => abrirModoChat('terminal');
$('chat-terminal-ativo').onclick = () => {
  abrirModoChat('terminal');
  $('chat-terminal-saida').scrollTop = $('chat-terminal-saida').scrollHeight;
  $('chat-modo-terminal').focus();
};
$('chat-terminal-limpar').onclick = () => {
  const estado = execucoesChat.get(projetoAtivoId);
  if (!estado) return;
  estado.saida.length = 0;
  estado.tamanho = 0;
  renderizarTerminalChat();
  $('chat-terminal-feedback').textContent = 'Saída limpa';
  $('chat-terminal-saida').focus();
};
$('chat-terminal-copiar').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('chat-terminal-saida').textContent);
    $('chat-terminal-feedback').textContent = 'Saída copiada';
  } catch {
    $('chat-terminal-feedback').textContent = 'Não foi possível copiar a saída.';
  }
};
setInterval(atualizarIndicadorChat, 1000);

function sincronizarContextoProjetoUI() {
  const p = projetoAtivo();
  if (!p) {
    $('painel-esq-titulo').textContent = 'Cidade vazia';
    $('cmd-titulo-txt').textContent = 'Diretor Geral';
    const selSala = $('sala-alvo');
    if (selSala) selSala.innerHTML = '<option value="auto">Sem projeto ativo</option>';
    renderizarFiltrosChips();
    renderizarSidebar();
    renderizarLogs();
    renderizarFeedChatDiretor();
    return;
  }
  $('sel-projeto-hud').value = p.id;
  $('sel-projeto-chat').value = p.id;
  $('painel-esq-titulo').textContent = p.nome;
  $('cmd-titulo-txt').textContent = 'Diretor Geral';

  // Atualizar setores disponíveis no dropdown de comando
  const selSala = $('sala-alvo');
  const valAnt = selSala.value;
  selSala.innerHTML = '<option value="auto">Roteamento automático</option>';
  for (const s of (p.salas || [])) {
    if (s.tipo !== 'trabalho') continue;
    const op = document.createElement('option');
    op.value = s.id;
    op.textContent = s.nome;
    if (s.id === valAnt) op.selected = true;
    selSala.append(op);
  }

  renderizarFiltrosChips();
  renderizarSidebar();
  renderizarLogs();
  renderizarFeedChatDiretor();
}

function motorIaConfigurado() {
  return Object.values(contas).some(conta => conta.adapter && conta.adapter !== 'demo');
}

function atualizarEstadoCaixaComando() {
  const p = projetoAtivo();
  const rodando = Boolean(p && ((p.trabalhandoQtd > 0) || (p.filaTamanho > 0) || p.revisaoAtiva));
  const podeEnviar = Boolean(p && motorIaConfigurado());
  if ($('env')) $('env').disabled = !podeEnviar;
  if ($('par')) $('par').style.display = rodando ? 'inline-flex' : 'none';
  if ($('cmd-aviso-pronto')) {
    if (!p) $('cmd-aviso-pronto').textContent = 'Funde um projeto local para enviar';
    else if (!motorIaConfigurado()) $('cmd-aviso-pronto').textContent = 'Conecte uma IA em Agentes para enviar';
    else $('cmd-aviso-pronto').textContent = '';
  }
}

function atualizarTopbarCidade() {
  const todosAg = Object.values(ag);
  const trab = todosAg.filter(a => a.estado === 'trabalhando').length;
  const prec = projetos.reduce((s, p) => s + (p.precisamDeVoce || 0), 0);
  if ($('k-resumo-cidade')) {
    $('k-resumo-cidade').textContent = `${projetos.length} ${projetos.length === 1 ? 'prédio' : 'prédios'} · ${todosAg.length} ${todosAg.length === 1 ? 'agente' : 'agentes'}`;
  }
  if ($('k-trab')) $('k-trab').textContent = trab;
  if ($('box-trab')) $('box-trab').style.display = trab > 0 ? 'inline-flex' : 'none';
  if ($('k-prec')) $('k-prec').textContent = prec;
  if ($('box-prec')) $('box-prec').style.display = prec > 0 ? 'inline-flex' : 'none';
  if ($('btn-arqs')) $('btn-arqs').style.display = projetos.length > 0 ? 'inline-grid' : 'none';
  atualizarEstadoCaixaComando();
}

function vincularSeletorPastaProjeto(botaoId, inputId, erroId) {
  const botao = $(botaoId);
  const input = $(inputId);
  const erro = $(erroId);
  const bridge = window.aylluBridge;

  input.addEventListener('input', () => { erro.textContent = ''; });
  if (!bridge?.isDesktop || typeof bridge.selecionarPastaProjeto !== 'function') return;

  botao.hidden = false;
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    try {
      const resultado = await bridge.selecionarPastaProjeto();
      if (!resultado.canceled && resultado.path) {
        input.value = resultado.path;
        erro.textContent = '';
      }
    } catch {
      erro.textContent = 'Não foi possível abrir o seletor de pastas. Digite o caminho da pasta.';
      input.focus();
    } finally {
      botao.disabled = false;
    }
  });
}

vincularSeletorPastaProjeto('btn-lote-escolher-pasta', 'lote-pasta', 'lote-erro');
vincularSeletorPastaProjeto('btn-prj-escolher-pasta', 'prj-det-pasta', 'prj-det-erro');

const onboarding = criarOnboarding({
  $, enviar, vincularSeletorPasta: vincularSeletorPastaProjeto,
  conectarCli: item => alternarCliComoConta(item, true, { onboarding: true }),
  focarProjeto: id => {
    alternarSuperficie('campus');
    focarPredio(id, true);
  }
});

// Abrir Modal de Construção em Lote Livre
function abrirModalConstruirLote(loteIdx) {
  const lt = cidade.lotes[loteIdx];
  if (!lt) return;
  loteConstrucaoIdx = loteIdx;
  $('lote-end-sub').textContent = `${lt.endereco} (Lote ${loteIdx + 1}) · Aponte para uma pasta local existente no seu computador.`;
  $('lote-nome').value = '';
  $('lote-pasta').value = '';
  $('lote-erro').textContent = '';
  if ($('lote-equipe-inicial')) $('lote-equipe-inicial').value = 'vazia';

  const selConta = $('lote-conta');
  selConta.innerHTML = '';
  const listaC = Object.values(contas);
  if (!listaC.length) {
    const op = document.createElement('option');
    op.value = '';
    op.textContent = 'Nenhuma IA conectada';
    selConta.append(op);
  } else {
    for (const c of listaC) {
      const op = document.createElement('option');
      op.value = c.id;
      op.textContent = `${c.id} — ${c.nome} (${(c.adapter || 'cli').toUpperCase()})`;
      selConta.append(op);
    }
  }
  $('modal-lote').style.display = 'grid';
  $('lote-nome').focus();
}

document.querySelectorAll('#lote-portes-grid .porte-card').forEach(btn => {
  btn.onclick = () => {
    porteEscolhido = btn.dataset.porte;
    document.querySelectorAll('#lote-portes-grid .porte-card').forEach(b => b.classList.toggle('ativo', b === btn));
  };
});

$('btn-confirmar-lote').addEventListener('click', () => {
  const nome = $('lote-nome').value.trim();
  const pasta = $('lote-pasta').value.trim();
  if (!nome) { $('lote-erro').textContent = 'Informe o nome do projeto'; return; }
  if (!pasta) { $('lote-erro').textContent = 'Informe o caminho de uma pasta local existente'; return; }
  $('lote-erro').textContent = '';
  enviar({
    t: 'criarProjetoLote',
    lote: loteConstrucaoIdx,
    nome,
    pasta,
    porte: porteEscolhido,
    equipeInicial: $('lote-equipe-inicial')?.value || 'vazia',
    contaPadrao: $('lote-conta').value
  });
});

function obterContasOficiais() {
  return Object.values(contas);
}

function contaCorrespondeCli(c, item, prefComando = '') {
  if (!c || !item) return false;
  if (item.id === 'ollama' && c.adapter === 'ollama') return true;
  if (c.adapter !== 'cli') return false;
  const cmd = String(c.comando || '').trim();
  return c.cliId === item.id || (item.comando && cmd === item.comando) || (prefComando && cmd === prefComando);
}

function persistirContasIaImediato(novaLista, agentePadrao = '', onboarding = false) {
  const payloadContas = (novaLista || []).map(({ tokensUsados, chaveDefinida, pronta, ...c }) => structuredClone(c));
  if (rascunho) {
    rascunho.contas = structuredClone(payloadContas);
    if (agentePadrao) (rascunho.agentesConfig ||= {}).agentePadrao = agentePadrao;
  }
  const msg = { t: 'salvarContasIa', contas: payloadContas, onboarding };
  if (agentePadrao) msg.agentePadrao = agentePadrao;
  return enviar(msg);
}

function renderizarContasTopbar() {
  const bar = $('contas-bar');
  if (!bar) return;
  const lista = obterContasOficiais();
  const prontas = lista.filter(c => c.pronta);
  const dots = prontas.length
    ? '<i style="background:#34d399"></i>'
    : '<i style="background:#f59e0b"></i>';
  const lbl = prontas.length
    ? `${prontas.length} ${prontas.length === 1 ? 'IA' : 'IAs'}`
    : 'Sem IA';
  bar.innerHTML = `
    <button class="ias-summary-pill" id="btn-topbar-ias" type="button" title="Ver e gerenciar IAs conectadas">
      <span class="ias-dots">${dots}</span>
      <span>${lbl}</span>
    </button>
  `;
  $('btn-topbar-ias')?.addEventListener('click', e => {
    e.stopPropagation();
    const pop = $('pop-topbar-ias');
    if (!pop) return;
    const abrir = !pop.classList.contains('aberto');
    fecharTodosPopovers();
    pop.classList.toggle('aberto', abrir);
    if (abrir) renderizarPopoverTopbarIas();
  });
  if ($('pop-topbar-ias')?.classList.contains('aberto')) renderizarPopoverTopbarIas();
}

function renderizarPopoverTopbarIas() {
  const body = $('pop-topbar-ias-body'), cnt = $('pop-ias-count');
  if (!body) return;
  const lista = obterContasOficiais();
  if (cnt) cnt.textContent = `${lista.length} ${lista.length === 1 ? 'IA' : 'IAs'}`;

  const instaladas = (clisDetectadas || []).filter(c => c.categoria === 'agente-cli' && c.instalado);
  let html = '';

  if (!lista.length) {
    html += '<div style="padding:10px 6px 8px;font-size:12px;color:var(--cfg-muted);text-align:center">Nenhuma IA conectada ainda.</div>';
  } else {
    html += lista.map(c => {
      const statusBadge = c.pronta === false
        ? `<span class="st-tag warn" style="font-size:10px;padding:1px 5px">${c.adapter === 'cli' ? 'CLI ausente' : 'Sem chave'}</span>`
        : '';
      return `
      <div class="topbar-ias-item">
        <div style="display:flex;align-items:center;gap:9px;min-width:0">
          <span class="badge-conta" style="background:${esc(c.cor || '#64748b')}">${esc(c.id)}</span>
          <div style="min-width:0">
            <div style="font-size:12.5px;font-weight:600;color:#fafafa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.nome)} <span class="badge-beta">${esc((c.adapter || 'cli').toUpperCase())}</span> ${statusBadge}</div>
            <div class="mono" style="font-size:10.5px;color:var(--cfg-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.modelo || c.comando || 'padrao')} · ${(c.tokensUsados || 0).toLocaleString('pt-BR')} tok</div>
          </div>
        </div>
        <button class="cfg-btn ghost-danger" type="button" data-action="desconectar-ia" data-ias-desconectar="${esc(c.id)}" style="padding:3px 8px;font-size:11px">Desconectar</button>
      </div>
    `;
    }).join('');
  }

  // Lista rápida apenas de CLIs de IA instaladas na máquina para ativar sem sair da Cidade
  if (instaladas.length) {
    const naoAtivas = instaladas.filter(it => {
      const pref = obterPrefAgenteCli(it);
      return !lista.some(c => contaCorrespondeCli(c, it, pref.comando));
    });
    if (naoAtivas.length) {
      html += `<div style="font-size:10.5px;color:var(--cfg-muted);padding:8px 6px 4px;border-top:1px solid rgba(255,255,255,0.06);margin-top:4px">CLIs de IA instaladas nesta máquina</div>`;
      html += naoAtivas.map(it => `
        <div class="topbar-ias-item">
          <div style="min-width:0">
            <div style="font-size:12px;font-weight:500;color:#e4e4e7">${esc(it.nome)}</div>
            <div class="mono" style="font-size:10.5px;color:var(--cfg-muted)">${esc(it.comando)}</div>
          </div>
          <button class="cfg-btn" type="button" data-action="ativar-cli" data-ias-ativar-cli="${esc(it.id)}" style="padding:3px 9px;font-size:11px">Ativar</button>
        </div>
      `).join('');
    }
  }

  body.innerHTML = html;
}

$('pop-topbar-ias')?.addEventListener('click', e => {
  e.stopPropagation();
});

$('pop-topbar-ias-body')?.addEventListener('click', e => {
  const btnAtivar = e.target.closest('[data-action="ativar-cli"]');
  if (btnAtivar) {
    e.stopPropagation();
    const idCli = btnAtivar.dataset.iasAtivarCli;
    const it = (clisDetectadas || []).find(x => x.categoria === 'agente-cli' && x.instalado && x.id === idCli);
    if (it) alternarCliComoConta(it, true);
    return;
  }
  const btnDesc = e.target.closest('[data-action="desconectar-ia"]');
  if (btnDesc) {
    e.stopPropagation();
    const idConta = btnDesc.dataset.iasDesconectar;
    const atual = obterContasOficiais();
    const novaLista = atual.filter(x => x.id !== idConta);
    if (novaLista.length !== atual.length) {
      persistirContasIaImediato(novaLista);
    }
  }
});

$('btn-pop-ias-cfg')?.addEventListener('click', () => {
  $('pop-topbar-ias')?.classList.remove('aberto');
  alternarSuperficie('config', 'pane-motores');
});
$('btn-pop-ias-add')?.addEventListener('click', () => {
  $('pop-topbar-ias')?.classList.remove('aberto');
  abrirModalConectarIA('cli');
});

function renderizarFiltrosChips() {
  const bar = $('filtros-bar');
  bar.innerHTML = '';
  for (const c of Object.values(contas)) {
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.className = 'chip' + (filtroAtivo === `conta:${c.id}` ? ' ativo' : '');
    bt.dataset.f = `conta:${c.id}`;
    const sp = document.createElement('span');
    sp.className = 'badge-sm';
    sp.style.background = c.cor || '#64748b';
    sp.textContent = c.id;
    bt.append(sp, ' ' + c.nome);
    bar.append(bt);
  }
  for (const [f, icoNome, lbl] of [['ativos', 'zap', 'Ativos'], ['dormindo', 'moon', 'Dormindo']]) {
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.className = 'chip' + (filtroAtivo === f ? ' ativo' : '');
    bt.dataset.f = f;
    bt.innerHTML = `${icone(icoNome, 12)} <span>${lbl}</span>`;
    bar.append(bt);
  }
}

function formatarTempoRelativo(a) {
  if (a.estado === 'trabalhando') return 'trabalhando';
  if (a.estado === 'dormindo' && a.acordaEm) {
    const rest = Math.max(0, Math.ceil((a.acordaEm - Date.now()) / 1000));
    return `dormindo ${String((rest / 60) | 0).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`;
  }
  const seg = Math.max(0, Math.floor((Date.now() - (a.mudancaEm || Date.now())) / 1000));
  if (seg < 60) return `${a.estado} ${seg}s`;
  const min = Math.floor(seg / 60);
  if (min < 60) return `${a.estado} ${min}m`;
  return `${a.estado} ${Math.floor(min / 60)}h ${min % 60}m`;
}

function iconePorStatusTipo(tipo) {
  if (tipo === 'ok') return icone('check', 12);
  if (tipo === 'work') return icone('zap', 12);
  if (tipo === 'warn') return icone('coffee', 12);
  if (tipo === 'sleep') return icone('moon', 12);
  return icone('clock', 12);
}

function renderizarSidebar() {
  const cont = $('lista-salas');
  const buscaBox = $('esq-busca-box');
  const filtrosBar = $('filtros-bar');
  const agenteFocado = document.activeElement?.dataset.cardAgente;
  cont.innerHTML = '';
  const p = projetoAtivo();
  if (!p) {
    if (buscaBox) buscaBox.style.display = 'none';
    if (filtrosBar) filtrosBar.style.display = 'none';
    cont.innerHTML = `
      <div class="esq-empty">
        <b>Cidade pronta</b>
        <p>Funde um projeto local em um dos lotes para montar sua equipe.</p>
        <div class="esq-empty-actions">
          <button class="cfg-btn-primary" type="button" id="btn-esq-fundar">${icone('plus', 13)} Fundar projeto</button>
          <button class="cfg-btn" type="button" id="btn-esq-agentes">Configurar agentes</button>
        </div>
      </div>
    `;
    cont.querySelector('#btn-esq-fundar')?.addEventListener('click', () => abrirModalConstruirLote(0));
    cont.querySelector('#btn-esq-agentes')?.addEventListener('click', () => alternarSuperficie('config', 'pane-motores'));
    return;
  }
  if (buscaBox) buscaBox.style.display = '';
  if (filtrosBar) filtrosBar.style.display = '';
  const q = termoBusca.toLowerCase().trim();
  const salasOrd = [...(p.salas || [])].sort((a, b) => (a.id === 'presidencia' ? -1 : b.id === 'presidencia' ? 1 : 0));

  for (const s of salasOrd) {
    const membros = Object.values(ag).filter(a => {
      if (a.projetoId !== p.id) return false;
      const salaVisual = a.estado === 'dormindo' ? 'lounge' : (a.estado === 'cansado' ? 'copa' : a.sala);
      if (salaVisual !== s.id) return false;
      if (filtroAtivo.startsWith('conta:') && a.conta !== filtroAtivo.slice(6)) return false;
      if (filtroAtivo === 'ativos' && a.estado !== 'trabalhando') return false;
      if (filtroAtivo === 'dormindo' && a.estado !== 'dormindo') return false;
      if (q && !`${a.nome} ${a.papel} ${s.nome} conta ${a.conta}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!membros.length && (q || filtroAtivo || (s.tipo !== 'trabalho' && s.id !== 'presidencia'))) continue;

    const grupo = document.createElement('div');
    grupo.className = 'grupo-sala';

    const tit = document.createElement('div');
    tit.className = 'grupo-titulo' + (s.id === 'presidencia' ? ' vip' : '');
    if (s.id === 'presidencia') tit.insertAdjacentHTML('beforeend', icone('crown', 13));
    const nomeS = document.createElement('span');
    nomeS.textContent = s.nome;
    const qtd = document.createElement('span');
    qtd.className = 'grupo-qtd';
    qtd.textContent = membros.length;
    tit.append(nomeS, qtd);

    const camS = document.createElement('div');
    camS.className = 'grupo-caminho';
    camS.textContent = s.id === 'presidencia' ? `${s.caminho} · Sala Exclusiva` : (s.caminho || '');
    grupo.append(tit, camS);

    for (const a of membros) {
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.cardAgente = a.id;
      card.className = 'card-agente' + (selecionadoId === a.id ? ' selecionado' : '');
      card.onclick = () => focarAgente(a.id);

      const rw = document.createElement('span');
      rw.className = 'retrato-wrap';
      const img = document.createElement('img');
      img.src = gerarRetratoDataURL(a.id, a.visual);
      img.alt = '';
      rw.append(img);

      if (a.limite > 0) {
        const me = document.createElement('span');
        me.className = 'mini-energia';
        const bar = document.createElement('i');
        bar.style.width = `${a.energia}%`;
        bar.style.background = a.energia > 50 ? '#34d399' : a.energia > 20 ? '#f59e0b' : '#ef4444';
        me.append(bar);
        rw.append(me);
      }

      const corpo = document.createElement('span');
      corpo.className = 'ag-corpo';

      const l1 = document.createElement('span');
      l1.className = 'ag-linha1';
      const nm = document.createElement('span');
      nm.className = 'ag-nome';
      nm.textContent = a.nome;
      const bConta = document.createElement('span');
      bConta.className = 'badge-sm';
      bConta.style.background = contas[a.conta]?.cor || '#64748b';
      bConta.textContent = a.conta || 'A';
      const tmp = document.createElement('span');
      tmp.className = 'ag-tempo';
      tmp.dataset.agTempo = a.id;
      tmp.textContent = formatarTempoRelativo(a);
      l1.append(nm, bConta, tmp);

      const l2 = document.createElement('span');
      l2.className = `ag-linha2 ${a.statusTipo || ''}`;
      l2.insertAdjacentHTML('beforeend', iconePorStatusTipo(a.statusTipo));
      const stSpan = document.createElement('span');
      stSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis';
      stSpan.textContent = a.statusTexto || 'Aguardando instruções';
      l2.append(stSpan);

      corpo.append(l1, l2);
      card.append(rw, corpo);
      grupo.append(card);
    }
    cont.append(grupo);
  }
  if (agenteFocado) cont.querySelector(`[data-card-agente="${CSS.escape(agenteFocado)}"]`)?.focus();
}

setInterval(() => {
  document.querySelectorAll('[data-ag-tempo]').forEach(el => {
    const a = ag[el.dataset.agTempo];
    if (a) el.textContent = formatarTempoRelativo(a);
  });
  if (selecionadoId && ag[selecionadoId]) atualizarDadosInspetor(ag[selecionadoId]);
}, 1000);

function renderizarLogs() {
  const el = $('log');
  el.innerHTML = '';
  const p = projetoAtivo();
  const lista = p?.logs || [];
  if ($('ativ-count-lbl')) $('ativ-count-lbl').textContent = lista.length ? `(${lista.length})` : '';
  if (!lista.length) {
    el.innerHTML = '<div style="padding:18px 12px;text-align:center;font-size:12px;color:var(--mt)">Nenhuma atividade registrada ainda.</div>';
    return;
  }
  lista.forEach(m => adicionarLinhaLog(m, false));
  el.scrollTop = el.scrollHeight;
}

function adicionarLinhaLog(m, rolar = true) {
  const temAgente = m.id && ag[m.id];
  const row = document.createElement(temAgente ? 'button' : 'div');
  row.className = 'log-row';
  if (temAgente) {
    row.type = 'button';
    row.onclick = () => focarAgente(m.id);
  }

  const h = document.createElement('span');
  h.className = 'log-hora';
  h.textContent = m.h || '';

  const quem = document.createElement('span');
  quem.className = 'log-quem';
  if (m.id && ag[m.id]) {
    const im = document.createElement('img');
    im.src = gerarRetratoDataURL(m.id, ag[m.id].visual);
    im.alt = '';
    quem.append(im);
  }
  const qTxt = document.createElement('span');
  qTxt.textContent = m.nome || m.id || 'Sistema';
  quem.append(qTxt);
  if (m.conta && contas[m.conta]) {
    const bc = document.createElement('span');
    bc.className = 'badge-sm';
    bc.style.background = contas[m.conta].cor;
    bc.textContent = m.conta;
    quem.append(bc);
  }

  const sala = document.createElement('span');
  sala.className = 'log-sala';
  sala.textContent = m.salaNome || 'Escritório';

  const msg = document.createElement('span');
  msg.className = `log-msg ${m.tipo || ''}`;
  msg.insertAdjacentHTML('beforeend', m.msg?.includes('Bastão') ? icone('flame', 12) : iconePorStatusTipo(m.tipo));
  const mSpan = document.createElement('span');
  mSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis';
  mSpan.textContent = m.msg || '';
  msg.append(mSpan);

  row.append(h, quem, sala, msg);
  $('log').append(row);
  if (rolar) $('log').scrollTop = $('log').scrollHeight;
}

function abrirInspetor(id) {
  const a = ag[id];
  if (!a) return;
  $('inspetor').style.display = 'block';
  atualizarDadosInspetor(a);
}

function atualizarDadosInspetor(a) {
  $('ins-img').src = gerarRetratoDataURL(a.id, a.visual);
  $('ins-nome').textContent = a.nome;
  $('ins-conta').textContent = a.conta || 'A';
  $('ins-conta').style.background = contas[a.conta]?.cor || '#64748b';
  const papeis = { 'lider': 'Diretor Geral · Presidência', 'engenheiro-de-prompt': 'Engenheiro de Prompt', 'codador': 'Engenheiro de Software', 'revisor': 'Engenheiro de Qualidade' };
  $('ins-papel').textContent = `${papeis[a.papel] || a.papel} · ${formatarTempoRelativo(a)}`;
  const proj = projetos.find(p => p.id === a.projetoId);
  const sNome = proj?.salas?.find(s => s.id === a.sala)?.nome || a.sala;
  $('ins-sala').textContent = `${proj?.nome || ''} · ${sNome}`;
  const limEf = a.limiteEfetivo ?? a.limite ?? 0;
  $('ins-energia-lbl').textContent = limEf ? `Energia: ${a.energia}%` : 'Sem teto fixo (cooldown apenas em 429)';
  $('ins-tokens').textContent = limEf ? `${a.usados} / ${limEf} tok` : `${a.usados} tok`;
  $('ins-barra').style.width = `${a.energia}%`;
  $('ins-barra').style.background = a.energia > 50 ? '#34d399' : a.energia > 20 ? '#f59e0b' : '#ef4444';
  $('ins-prev').textContent = a.ultimaEntrega || a.statusTexto || 'Nenhuma entrega registrada até o momento.';
  $('ins-dormir').style.display = a.papel === 'lider' ? 'none' : 'inline-flex';
  $('ins-acordar').style.display = (a.estado === 'dormindo' || a.usados > 0) && a.papel !== 'lider' ? 'inline-flex' : 'none';
}

$('ins-fechar').onclick = () => { selecionadoId = null; $('inspetor').style.display = 'none'; renderizarSidebar(); };
$('ins-dormir').onclick = () => { if (selecionadoId) enviar({ t: 'dormir', id: selecionadoId }); };
$('ins-acordar').onclick = () => { if (selecionadoId) enviar({ t: 'acordar', id: selecionadoId }); };
$('ins-editar').onclick = () => { if (selecionadoId) alternarSuperficie('config', 'pane-agentes', selecionadoId); };
$('ins-pedir').onclick = () => {
  if (!selecionadoId || !ag[selecionadoId]) return;
  const a = ag[selecionadoId];
  if (a.projetoId && a.projetoId !== projetoAtivoId) {
    projetoAtivoId = a.projetoId;
    sincronizarContextoProjetoUI();
  }
  agenteAlvoDireto = a.papel === 'codador' ? a.id : '';
  if ([...$('sala-alvo').options].some(o => o.value === a.sala)) $('sala-alvo').value = a.sala;
  $('cmd-titulo-txt').textContent = a.papel === 'codador' ? `Tarefa direta · ${a.nome}` : `${projetoAtivo()?.nome || ''} · Diretor Geral`;
  focarCompositorChat();
};

// =========================================================================
// MOTOR DE CONFIGURAÇÕES OBSIDIANA + GESTÃO DOS LOTES DA CIDADE
// =========================================================================
function inicializarRascunhoConfig() {
  const p = projetoAtivo();
  rascunho = {
    projetoEditadoId: p?.id || '',
    porta: configServidor.porta || 4760,
    checkpointGit: Boolean(p?.checkpointGit ?? configServidor.checkpointGit),
    prefixoCommit: configServidor.prefixoCommit || 'ayllu: ',
    permitirEscritaApi: configServidor.permitirEscritaApi !== false,
    orquestracao: structuredClone(configServidor.orquestracao || {}),
    simulacao: structuredClone(configServidor.simulacao || {}),
    ambiente: structuredClone(configServidor.ambiente || {}),
    confirmacoes: structuredClone(configServidor.confirmacoes || {}),
    fluxos: structuredClone(configServidor.fluxos || {}),
    perfisCli: structuredClone(configServidor.perfisCli || {}),
    notificacoes: structuredClone(configServidor.notificacoes || { ativas: true, aoConcluir: true, aoPedirAprovacao: true, aoPassarBastao: true, som: 'triunfo' }),
    aparencia: structuredClone(configServidor.aparencia || { fonteLogPx: 12, statusBarUso: true, statusBarManterAtivo: true, statusBarClis: true, statusBarRecursos: true }),
    sistema: structuredClone(configServidor.sistema || { manterAtivo: 'agente', mobileModo: 'lan', mobileAoSair: 'notificar', experimentalDiagnostico: false }),
    comandosRapidos: structuredClone(configServidor.comandosRapidos || []),
    skills: structuredClone(configServidor.skills || []),
    mcps: structuredClone(configServidor.mcps || []),
    agentesConfig: structuredClone(configServidor.agentesConfig || { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} }),
    seguranca: structuredClone(configServidor.seguranca || { restringirPastaProjeto: true, bloquearDestrutivos: true, padroesBloqueados: ['rm -rf /', 'git push --force', 'drop database'], aprovarComandosTerminal: false }),
    contas: Object.values(contas).map(({ tokensUsados, chaveDefinida, ...c }) => structuredClone(c)),
    agentes: (p?.agentes || []).map(a => ({
      id: a.id,
      nome: a.nome,
      papel: a.papel,
      especializacao: a.especializacao || '',
      sala: a.sala,
      conta: a.conta,
      adapter: a.adapterProprio || '',
      modelo: a.modeloProprio || '',
      limite: a.limite || 0,
      resetMin: a.resetMin ?? 5,
      modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
      descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
      promptSistema: a.promptSistema || '',
      skills: Array.isArray(a.skills) ? [...a.skills] : [],
      visual: structuredClone(a.visual || { pele: '#f1c29b', cabelo: '#2c221e', camisa: '#3b82f6', estilo: 0, acessorio: 'nenhum' })
    }))
  };
  if (agEditIdx >= rascunho.agentes.length) agEditIdx = 0;
  $('btn-salvar-manual').style.display = rascunho.ambiente?.autoSalvarConfig !== false ? 'none' : 'inline-flex';
  atualizarIndicadorSave('Sincronizado');
}

function renderizarLotesCidadeSettings() {
  const grp = $('cfg-lotes-cidade-group');
  if (!grp) return;
  grp.innerHTML = '';
  const nomesPorte = { estudio: 'Estúdio (4 salas · 5 agentes)', agencia: 'Agência (6 salas · 9 agentes)', sede: 'Sede (10 salas · 14 agentes)' };

  for (const lt of cidade.visiveis) {
    const p = projetosPorLote.get(lt.idx);
    const r = document.createElement('div');
    r.className = 'cfg-row';
    if (p) {
      r.innerHTML = `
        <div class="cfg-row-info">
          <div class="cfg-row-title">
            <span class="ag-proj-dot" style="background:${esc(p.cor || '#3b82f6')}"></span>
            <span class="st-tag ${p.id === projetoAtivoId ? 'ok' : ''}">Lote ${lt.idx + 1}</span>
            <span>${esc(p.nome)}</span>
            <span style="font-size:11.5px;color:var(--cfg-muted)">${esc(nomesPorte[p.porte] || p.porte)}</span>
          </div>
          <div class="cfg-row-desc mono">${esc(p.pasta)}</div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;gap:6px">
          <button class="cfg-btn" type="button" data-editar-prj="${esc(p.id)}">Editar</button>
          <button class="cfg-btn" type="button" data-ir="${esc(p.id)}">Visitar</button>
          <button class="cfg-btn ghost-danger" type="button" data-demolir="${esc(p.id)}" title="Desvincular edifício">${icone('trash', 13)}</button>
        </div>
      `;
      r.querySelector('[data-editar-prj]').onclick = () => abrirEditorInlineProjeto(p.id);
      r.querySelector('[data-ir]').onclick = () => { alternarSuperficie('campus'); focarPredio(p.id, true); };
      const bDem = r.querySelector('[data-demolir]');
      if (bDem) bDem.onclick = async () => {
        const ok = await pedirConfirmacao('Desvincular edifício do lote', `Deseja remover o edifício "${p.nome}" do Lote ${lt.idx + 1}? Os arquivos da pasta ${p.pasta} permanecerão intactos no disco.`);
        if (ok) enviar({ t: 'removerProjeto', projetoId: p.id });
      };
    } else {
      r.innerHTML = `
        <div class="cfg-row-info">
          <div class="cfg-row-title">
            <span class="st-tag">Lote ${lt.idx + 1}</span>
            <span style="color:var(--cfg-sub)">Terreno urbano disponível (${esc(lt.endereco)})</span>
          </div>
          <div class="cfg-row-desc">Pronto para receber um Estúdio, Agência ou Sede com equipe independente.</div>
        </div>
        <div class="cfg-row-ctrl">
          <button class="cfg-btn-primary" type="button">${icone('plus', 13)} Fundar edifício</button>
        </div>
      `;
      r.querySelector('button').onclick = () => abrirModalConstruirLote(lt.idx);
    }
    grp.append(r);
  }
}

function atualizarStatusBarConfig() {
  const listaContas = Object.values(contas);
  const totalTok = listaContas.reduce((s, c) => s + (c.tokensUsados || 0), 0);
  if ($('sb-uso-contas')) {
    if (!iaConectada) {
      $('sb-uso-contas').innerHTML = '<i class="sb-dot-warn"></i> Sem IA conectada';
    } else {
      const prontas = listaContas.filter(c => c.pronta).length;
      $('sb-uso-contas').innerHTML = `<i class="sb-dot-ok"></i> ${prontas} ${prontas === 1 ? 'IA conectada' : 'IAs conectadas'} · ${totalTok.toLocaleString('pt-BR')} tok`;
    }
  }
  const clisAg = clisDetectadas.filter(c => c.categoria === 'agente-cli');
  if ($('nav-cli-count')) $('nav-cli-count').textContent = `${clisAg.filter(c => c.instalado).length}/${clisAg.length || 24}`;
  const provConectados = Object.values(integracoesStatus || {}).filter(s => s?.status === 'conectado').length;
  const mcpsAtivosQtd = (rascunho?.mcps || configServidor?.mcps || []).filter(m => m.ativo).length;
  const totalInteg = provConectados + mcpsAtivosQtd;
  if ($('nav-mcp-count')) {
    $('nav-mcp-count').textContent = totalInteg > 0 ? String(totalInteg) : '';
    $('nav-mcp-count').style.display = totalInteg > 0 ? '' : 'none';
  }
  if ($('sb-clis-lbl')) $('sb-clis-lbl').textContent = `${clisDetectadas.filter(c => c.instalado).length} CLIs`;
  if ($('sb-agentes-lbl')) $('sb-agentes-lbl').textContent = `${projetos.length} ${projetos.length === 1 ? 'prédio' : 'prédios'} · ${Object.keys(ag).length} ${Object.keys(ag).length === 1 ? 'agente' : 'agentes'}`;
  const modoManter = configServidor.sistema?.manterAtivo || 'agente';
  const lblManter = { ativado: 'Ativado', agente: 'Agente', desativado: 'Desativado' }[modoManter] || 'Agente';
  if ($('sb-manter-lbl')) $('sb-manter-lbl').textContent = lblManter;
  if ($('sb-manter-dot')) $('sb-manter-dot').style.background = modoManter === 'desativado' ? '#52525b' : '#34d399';
  if ($('sb-recursos-lbl')) $('sb-recursos-lbl').textContent = `Recursos · ${configServidor.porta || 4760}`;
  renderizarChecklist();
  atualizarPopoversAbertos();
}

function renderizarChecklist() {
  const p = projetoAtivo();
  const temAgentesMd = Boolean(p && (p.instrucoesDetectadas || []).some(i => (i.arquivo === 'AGENTS.md' || i.arquivo === 'CLAUDE.md') && i.existe));
  const temProjeto = projetos.length >= 1;
  const jaEntregou = Boolean((estatisticas.tarefasConcluidas || 0) > 0);

  const itens = [
    { cat: 'PREPARAÇÃO', ok: Boolean(iaConectada), tit: 'Conectar primeiro motor de IA real', desc: 'Conecte uma CLI instalada, chave de API ou modelo local em Agentes.', pane: 'pane-motores', acao: 'Conectar IA' },
    { cat: 'PREPARAÇÃO', ok: temProjeto, tit: 'Fundar primeiro projeto local', desc: temProjeto ? `${projetos.length} projeto(s) vinculado(s) a pastas reais no disco.` : 'Escolha um lote livre e aponte para uma pasta local existente no seu computador.', pane: 'pane-workspaces', acao: 'Criar projeto' },
    { cat: 'PREPARAÇÃO', ok: Boolean(p?.gitInicializado), tit: `Inicializar Git${p ? ' em ' + p.nome : ' no projeto'}`, desc: 'Habilita checkpoints reais, histórico de commits e reversão segura no repositório do projeto.', pane: 'pane-git', acao: 'Abrir Git' },
    { cat: 'MARCOS DA CIDADE', ok: temAgentesMd, tit: `Criar AGENTS.md${p ? ' em ' + p.nome : ' no projeto'}`, desc: 'Injeta diretrizes arquiteturais reais da pasta em todos os agentes da equipe.', pane: 'pane-skills', acao: 'Ir para Skills' },
    { cat: 'MARCOS DA CIDADE', ok: jaEntregou, tit: 'Concluir primeira entrega real', desc: 'Envie um pedido real ao Diretor Geral na tela Cidade e acompanhe a execução até a entrega.', pane: null, acao: 'Ir à Cidade' }
  ];

  const concluidos = itens.filter(i => i.ok).length;
  const pct = Math.round((concluidos / itens.length) * 100);
  if ($('chk-ring-slot')) $('chk-ring-slot').innerHTML = anelProgressoSVG(concluidos, itens.length, 15);
  if ($('chk-count-lbl')) $('chk-count-lbl').textContent = `${concluidos}/${itens.length}`;
  const autoOc = Boolean($('chk-auto-ocultar')?.checked);
  if ($('chk-nav-wrap')) $('chk-nav-wrap').style.display = (inicioOculto || (autoOc && concluidos === itens.length)) ? 'none' : '';

  const hero = $('inicio-hero'), grid = $('inicio-grid');
  if (!hero || !grid) return;
  hero.innerHTML = `
    <div class="inicio-hero-top">
      <div>
        <div style="font-size:15px;font-weight:650;color:#fafafa">${concluidos} de ${itens.length} concluídos</div>
        <div style="font-size:12px;color:var(--cfg-sub);margin-top:2px">${concluidos === itens.length ? 'Cidade 100% pronta para operação em paralelo.' : 'Complete os passos abaixo para extrair o máximo do Ayllu.'}</div>
      </div>
      <span class="st-tag ${concluidos === itens.length ? 'ok' : ''} mono">${pct}%</span>
    </div>
    <div class="inicio-bar"><i style="width:${pct}%"></i></div>
  `;

  const iconesPasso = ['terminal', 'building', 'gitBranch', 'book', 'play'];
  grid.innerHTML = '';
  itens.forEach((it, idx) => {
    const card = document.createElement('div');
    card.className = 'inicio-card' + (it.ok ? ' done' : '');
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    const ico = iconesPasso[idx % iconesPasso.length];
    const btnCls = it.ok ? 'cfg-btn' : (!it.pane ? 'cfg-btn-primary' : 'cfg-btn');
    const irParaPasso = () => {
      if (!it.pane) {
        alternarSuperficie('campus');
        focarCompositorChat();
      } else {
        ativarPaneConfig(it.pane);
      }
    };
    card.innerHTML = `
      <div class="inicio-card-head">
        <span class="inicio-card-ico">${icone(it.ok ? 'check' : ico, 14)}</span>
        <span class="st-tag ${it.ok ? 'ok' : ''}">${it.ok ? 'Concluído' : 'Pendente'}</span>
      </div>
      <b style="font-size:13px;color:#fafafa">${esc(it.tit)}</b>
      <p style="margin:0;font-size:12px;color:var(--cfg-sub);line-height:1.45;flex:1">${esc(it.desc)}</p>
      <div style="margin-top:4px;display:flex;justify-content:flex-start">
        <button class="${btnCls}" type="button" data-ini-act style="padding:4px 10px;font-size:11.5px">${esc(it.acao)} ${icone('chevronRight', 12)}</button>
      </div>
    `;
    card.onclick = e => {
      if (e.target.closest('button')) return;
      irParaPasso();
    };
    card.onkeydown = e => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); irParaPasso(); } };
    card.querySelector('[data-ini-act]').onclick = e => {
      e.stopPropagation();
      irParaPasso();
    };
    grid.append(card);
  });
}

$('chk-auto-ocultar')?.addEventListener('change', () => renderizarChecklist());

$('btn-ocultar-inicio')?.addEventListener('click', () => {
  inicioOculto = true;
  if ($('chk-nav-wrap')) $('chk-nav-wrap').style.display = 'none';
  ativarPaneConfig('pane-geral');
});

function renderizarTudoConfig() {
  if (!rascunho) return;
  preencherCamposFixos();
  renderizarLotesCidadeSettings();
  renderizarChecklist();
  renderizarClisDetectadas();
  renderizarAgentesPrefsUI();
  renderizarContasAtivasNoCli();
  renderizarPerfisCli();
  renderizarConfigAgentes();
  renderizarRegrasRoteamento();
  renderizarBibliotecaSkills();
  renderizarSkillsDetectadas();
  renderizarIntegracoesProvedores();
  renderizarMcps();
  renderizarPipelineOrquestracao();
  renderizarSegurancaPadroes();
  renderizarArtefatosPills();
  renderizarGitStatusEWorktrees();
  renderizarComandosRapidosConfig();
  renderizarAtalhos($('inp-filtro-atalhos')?.value || '');
  renderizarMobileBeta();
  renderizarInfoBancoLocal();
  sincronizarSeletorDocker();
  atualizarPermissaoNotifUI();
}

function preencherCamposFixos() {
  const o = rascunho.orquestracao, s = rascunho.simulacao;
  const am = rascunho.ambiente, cf = rascunho.confirmacoes, fl = rascunho.fluxos;

  $('amb-aba-inicial').value = am.abaInicial || 'campus';
  $('amb-autosave').checked = am.autoSalvarConfig !== false;
  $('amb-editor').value = am.editorPadrao || 'vscode';
  $('amb-worktree').value = am.isolamentoWorktree || 'compartilhado';
  $('amb-ocultar-wt').checked = Boolean(am.ocultarWorktreesExternas);
  $('amb-limpeza').value = am.limpezaAutoMin ?? 0;
  $('amb-extrapath').value = am.extraPathCli || '/opt/homebrew/bin:/usr/local/bin';

  $('conf-parar').checked = cf.pararExecucaoAtiva !== false;
  $('conf-descartar').checked = cf.descartarPromptEditado !== false;
  $('conf-limpar').checked = cf.limparEstadoProjeto !== false;
  $('conf-excluir').checked = cf.excluirAgenteOuConta !== false;

  $('sim-plaquetas').checked = s.mostrarPlaquetas !== false;
  $('sim-baloes').checked = s.mostrarBaloes !== false;
  $('sim-carros').checked = s.mostrarCarros !== false;
  $('sim-vel').value = s.velocidadeBonecos ?? 1;
  $('sim-vol').value = s.volumeSom ?? 50;

  const sg = rascunho.seguranca || {};
  if ($('seg-restringir-pasta')) $('seg-restringir-pasta').checked = sg.restringirPastaProjeto !== false;
  if ($('seg-bloquear-destr')) $('seg-bloquear-destr').checked = sg.bloquearDestrutivos !== false;
  if ($('seg-aprovar-term')) $('seg-aprovar-term').checked = Boolean(sg.aprovarComandosTerminal);

  const pSel = projetoAtivo();
  $('ws-pasta-desc').textContent = pSel ? `Edifício selecionado (${pSel.nome}): ${pSel.pasta}` : 'Nenhum projeto selecionado ainda';
  $('ws-escrita').checked = rascunho.permitirEscritaApi !== false;
  $('ws-git').checked = Boolean(rascunho.checkpointGit);
  $('ws-prefixo').value = rascunho.prefixoCommit || 'ayllu: ';

  $('orq-prompter').checked = o.usarPrompter !== false;
  $('orq-revisao').checked = Boolean(o.revisaoPadrao);
  $('orq-qa').checked = o.usarQA !== false;
  $('orq-fallback').checked = o.fallbackEntreSalas !== false;
  $('orq-ctxarqs').checked = o.incluirArquivosContexto !== false;
  $('orq-ctxkb').value = o.limiteContextoKb ?? 24;
  $('orq-bfestado').checked = o.incluirEstadoBriefing !== false;
  $('orq-bfgit').checked = o.incluirGitBriefing !== false;
  $('orq-commits').value = o.commitsBriefing ?? 5;
  $('orq-timeout').value = o.timeoutExecucaoSeg ?? 180;
  $('orq-teto-padrao').value = Number(o.tetoTokensPadrao || 0);
  $('orq-cooldown-padrao').value = Number(o.cooldownMinPadrao ?? 5);
  $('orq-auto-429').checked = o.descansoAutoRateLimit !== false;
  sincronizarUiRitmoGlobal();

  $('flx-agentesmd').checked = fl.injetarAgentesMd !== false;
  $('flx-skillssetor').checked = fl.injetarSkillsSetor !== false;
  $('flx-artefatos').checked = fl.salvarArtefatosHistorico !== false;
  $('flx-verif').checked = Boolean(fl.verificacaoPosEntrega);
  $('flx-cmdpos').value = fl.comandoPosEntrega || 'npm test';

  const nt = rascunho.notificacoes || {}, ap = rascunho.aparencia || {}, si = rascunho.sistema || {};
  $('ntf-ativas').checked = nt.ativadas !== false;
  $('ntf-concluir').checked = nt.tarefaConcluida !== false;
  $('ntf-aprovacao').checked = nt.precisaAprovacao !== false;
  $('ntf-bastao').checked = nt.passagemBastao !== false;
  $('ntf-som').value = nt.som || 'triunfo';

  $('apr-fonte-log').value = ap.tamanhoFonteLog ?? 12;
  $('apr-sb-uso').checked = ap.mostrarUsoBarra !== false;
  $('apr-sb-manter').checked = ap.mostrarPortasBarra !== false;
  $('apr-sb-clis').checked = ap.mostrarClisBarra !== false;
  $('apr-sb-recursos').checked = ap.mostrarRecursosBarra !== false;

  atualizarSegmentedUI('seg-manter-ativo', si.manterAtivo || 'agente');
  atualizarSegmentedUI('seg-ag-keepawake', si.manterAtivo || 'agente');

  const ac = (rascunho.agentesConfig ||= { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} });
  if ($('ag-env-hooks')) $('ag-env-hooks').checked = ac.hooksStatus !== false;
  if ($('ag-env-trust')) $('ag-env-trust').checked = ac.confiarPastaAuto !== false;
  if ($('ag-env-titulos')) $('ag-env-titulos').checked = ac.gerarTitulosAuto !== false;
  if ($('ag-env-cache-timer')) $('ag-env-cache-timer').checked = Boolean(ac.cronometroCachePrompt);
  renderizarAgentesPrefsUI();
  camposFixosHidratados = true;
}

function coletarCamposFixosNoRascunho() {
  if (!rascunho || !camposFixosHidratados) return;
  const o = rascunho.orquestracao, s = rascunho.simulacao;
  const am = rascunho.ambiente, cf = rascunho.confirmacoes, fl = rascunho.fluxos;
  const nt = (rascunho.notificacoes ||= {}), ap = (rascunho.aparencia ||= {}), si = (rascunho.sistema ||= {});

  am.abaInicial = $('amb-aba-inicial').value;
  am.autoSalvarConfig = $('amb-autosave').checked;
  am.editorPadrao = $('amb-editor').value;
  am.isolamentoWorktree = $('amb-worktree').value;
  am.ocultarWorktreesExternas = $('amb-ocultar-wt').checked;
  am.limpezaAutoMin = Number($('amb-limpeza').value) || 0;
  am.extraPathCli = $('amb-extrapath').value.trim() || '/opt/homebrew/bin:/usr/local/bin';

  cf.pararExecucaoAtiva = $('conf-parar').checked;
  cf.descartarPromptEditado = $('conf-descartar').checked;
  cf.limparEstadoProjeto = $('conf-limpar').checked;
  cf.excluirAgenteOuConta = $('conf-excluir').checked;

  s.mostrarPlaquetas = $('sim-plaquetas').checked;
  s.mostrarBaloes = $('sim-baloes').checked;
  s.mostrarCarros = $('sim-carros').checked;
  s.velocidadeBonecos = Number($('sim-vel').value) || 1;
  s.volumeSom = Number($('sim-vol').value);

  const sg = (rascunho.seguranca ||= {});
  if ($('seg-restringir-pasta')) sg.restringirPastaProjeto = $('seg-restringir-pasta').checked;
  if ($('seg-bloquear-destr')) sg.bloquearDestrutivos = $('seg-bloquear-destr').checked;
  if ($('seg-aprovar-term')) sg.aprovarComandosTerminal = $('seg-aprovar-term').checked;

  const ac = (rascunho.agentesConfig ||= { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} });
  if ($('ag-env-hooks')) ac.hooksStatus = $('ag-env-hooks').checked;
  if ($('ag-env-trust')) ac.confiarPastaAuto = $('ag-env-trust').checked;
  if ($('ag-env-titulos')) ac.gerarTitulosAuto = $('ag-env-titulos').checked;
  if ($('ag-env-cache-timer')) ac.cronometroCachePrompt = $('ag-env-cache-timer').checked;

  rascunho.permitirEscritaApi = $('ws-escrita').checked;
  rascunho.checkpointGit = $('ws-git').checked;
  rascunho.prefixoCommit = $('ws-prefixo').value || 'ayllu: ';

  o.usarPrompter = $('orq-prompter').checked;
  o.revisaoPadrao = $('orq-revisao').checked;
  o.usarQA = $('orq-qa').checked;
  o.fallbackEntreSalas = $('orq-fallback').checked;
  o.incluirArquivosContexto = $('orq-ctxarqs').checked;
  o.limiteContextoKb = Number($('orq-ctxkb').value) || 24;
  o.incluirEstadoBriefing = $('orq-bfestado').checked;
  o.incluirGitBriefing = $('orq-bfgit').checked;
  o.commitsBriefing = Number($('orq-commits').value) || 5;
  o.timeoutExecucaoSeg = Number($('orq-timeout').value) || 180;
  o.tetoTokensPadrao = Math.max(0, Number($('orq-teto-padrao')?.value) || 0);
  o.cooldownMinPadrao = Math.max(1, Number($('orq-cooldown-padrao')?.value) || 5);
  o.descansoAutoRateLimit = $('orq-auto-429')?.checked !== false;

  fl.injetarAgentesMd = $('flx-agentesmd').checked;
  fl.injetarSkillsSetor = $('flx-skillssetor').checked;
  fl.salvarArtefatosHistorico = $('flx-artefatos').checked;
  fl.verificacaoPosEntrega = $('flx-verif').checked;
  fl.comandoPosEntrega = $('flx-cmdpos').value.trim() || 'npm test';

  nt.ativadas = $('ntf-ativas').checked;
  nt.tarefaConcluida = $('ntf-concluir').checked;
  nt.precisaAprovacao = $('ntf-aprovacao').checked;
  nt.passagemBastao = $('ntf-bastao').checked;
  nt.som = $('ntf-som').value || 'triunfo';

  ap.tamanhoFonteLog = Math.min(18, Math.max(10, Number($('apr-fonte-log').value) || 12));
  ap.mostrarUsoBarra = $('apr-sb-uso').checked;
  ap.mostrarPortasBarra = $('apr-sb-manter').checked;
  ap.mostrarClisBarra = $('apr-sb-clis').checked;
  ap.mostrarRecursosBarra = $('apr-sb-recursos').checked;
}

[
  'amb-aba-inicial', 'amb-autosave', 'amb-editor', 'amb-worktree', 'amb-ocultar-wt', 'amb-limpeza', 'amb-extrapath',
  'conf-parar', 'conf-descartar', 'conf-limpar', 'conf-excluir', 'conf-reset',
  'sim-plaquetas', 'sim-baloes', 'sim-carros', 'sim-vel', 'sim-vol', 'sim-dmin', 'sim-dmax', 'sim-dtok',
  'ws-escrita', 'ws-git', 'ws-prefixo',
  'orq-prompter', 'orq-revisao', 'orq-qa', 'orq-fallback', 'orq-ctxarqs', 'orq-ctxkb', 'orq-bfestado', 'orq-bfgit', 'orq-commits', 'orq-timeout', 'orq-teto-padrao', 'orq-cooldown-padrao', 'orq-auto-429',
  'seg-restringir-pasta', 'seg-bloquear-destr', 'seg-aprovar-term',
  'flx-agentesmd', 'flx-skillssetor', 'flx-artefatos', 'flx-verif', 'flx-cmdpos',
  'ntf-ativas', 'ntf-concluir', 'ntf-aprovacao', 'ntf-bastao', 'ntf-som',
  'apr-fonte-log', 'apr-sb-uso', 'apr-sb-manter', 'apr-sb-clis', 'apr-sb-recursos',
  'ag-env-hooks', 'ag-env-trust', 'ag-env-titulos', 'ag-env-cache-timer',
  'mob-ao-sair', 'exp-diagnostico'
].forEach(id => { $(id)?.addEventListener('change', () => { marcarAlteracaoConfig(); aplicarAparenciaGlobal(); }); });

function formatarTetoTokens(v) {
  const n = Number(v || 0);
  if (n <= 0) return 'Ilimitado';
  if (n >= 1000 && n % 1000 === 0) return `${n / 1000}k tok`;
  return `${n.toLocaleString('pt-BR')} tok`;
}

function sincronizarUiRitmoGlobal() {
  const teto = Math.max(0, Number($('orq-teto-padrao')?.value) || 0);
  const cool = Math.max(1, Number($('orq-cooldown-padrao')?.value) || 5);
  const ilim = teto === 0;
  $('orq-teto-presets')?.querySelectorAll('[data-gteto]').forEach(b => b.classList.toggle('ativo', Number(b.dataset.gteto) === teto));
  $('orq-cooldown-presets')?.querySelectorAll('[data-gcool]').forEach(b => b.classList.toggle('ativo', Number(b.dataset.gcool) === cool));
  $('orq-cooldown-wrap')?.classList.toggle('ag-field-dimmed', ilim);
  $('orq-cooldown-presets')?.classList.toggle('ag-field-dimmed', ilim);
  if ($('orq-cooldown-desc')) {
    $('orq-cooldown-desc').textContent = ilim
      ? 'Sem pausa manual — descansa apenas em caso de rate limit da CLI (fallback de cooldown em 429).'
      : `Tempo de permanência no Dormitório (${cool} min) após atingir o teto antes de iniciar o próximo ciclo.`;
  }
}

$('orq-teto-padrao')?.addEventListener('input', sincronizarUiRitmoGlobal);
$('orq-cooldown-padrao')?.addEventListener('input', sincronizarUiRitmoGlobal);
$('orq-teto-presets')?.addEventListener('click', e => {
  const b = e.target.closest('[data-gteto]');
  if (!b) return;
  $('orq-teto-padrao').value = b.dataset.gteto;
  sincronizarUiRitmoGlobal();
  marcarAlteracaoConfig();
  renderizarConfigAgentes();
});
$('orq-cooldown-presets')?.addEventListener('click', e => {
  const b = e.target.closest('[data-gcool]');
  if (!b) return;
  $('orq-cooldown-padrao').value = b.dataset.gcool;
  sincronizarUiRitmoGlobal();
  marcarAlteracaoConfig();
  renderizarConfigAgentes();
});

let cliDispExpandidaId = '';
let cliMenuAbertoId = '';

const LABELS_PERM_AGENTE = {
  ask: 'Pedir aprovação',
  approve_for_me: 'Aprovar por mim',
  full_access: 'Acesso total',
  agent_own: 'Configurações próprias'
};

function obterPerfilAgente(id) {
  return agentProfiles[id] || {
    id, nome: id, bin: id, promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: [],
    authMethods: []
  };
}

function obterPrefAgenteCli(item) {
  const ac = (rascunho?.agentesConfig || configServidor?.agentesConfig || {});
  const prefs = (ac.preferencias ||= {});
  const cur = prefs[item.id] || {};
  return {
    modo: cur.modo || (ac.abrirComo === 'terminal' ? 'cli' : 'chat'),
    comando: cur.comando || item.comando,
    modelo: cur.modelo || '',
    effort: cur.effort || '',
    authMethod: cur.authMethod || 'cli',
    extraArgs: Array.isArray(cur.extraArgs) ? [...cur.extraArgs] : [],
    permissoes: cur.permissoes || 'herdar',
    env: cur.env && typeof cur.env === 'object' ? { ...cur.env } : {}
  };
}

function calcularComandoPreviewAgente(item, pref) {
  const profile = obterPerfilAgente(item.id);
  const ac = (rascunho?.agentesConfig || configServidor?.agentesConfig || {});
  const permGlobal = ac.permissoesPadrao || 'ask';
  const permEfetiva = (pref.permissoes && pref.permissoes !== 'herdar') ? pref.permissoes : permGlobal;
  const permFlags = [...(profile.permissionFlags?.[permEfetiva] || [])];
  const modelFlags = (profile.supportsModel && profile.modelFlag && pref.modelo) ? [profile.modelFlag, pref.modelo] : [];
  const effortFlags = (profile.supportsEffort && profile.effortFlag && pref.effort) ? [profile.effortFlag, pref.effort] : [];
  const extraArgs = Array.isArray(pref.extraArgs) ? [...pref.extraArgs] : [];
  const managedFlags = [...permFlags, ...modelFlags, ...effortFlags];
  const allPreviewArgs = [...managedFlags, ...extraArgs];
  const permEnv = profile.permissionEnv?.[permEfetiva] || {};
  const envEfetivo = { ...permEnv, ...(pref.env || {}) };
  const cmdDisplay = pref.comando || item.comando || profile.bin;
  const previewLine = allPreviewArgs.length
    ? `${cmdDisplay} ${allPreviewArgs.join(' ')}`
    : (Object.keys(permEnv).length ? `${Object.entries(permEnv).map(([k, v]) => `${k}=${v}`).join(' ')} ${cmdDisplay}` : cmdDisplay);
  return { profile, permGlobal, permEfetiva, permFlags, modelFlags, effortFlags, managedFlags, extraArgs, allPreviewArgs, permEnv, envEfetivo, previewLine };
}

function salvarPrefAgenteCli(item, patch) {
  if (!rascunho) inicializarRascunhoConfig();
  if (!rascunho) return;
  const ac = (rascunho.agentesConfig ||= { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} });
  const prefs = (ac.preferencias ||= {});
  const base = obterPrefAgenteCli(item);
  prefs[item.id] = { ...base, ...patch };
  const calc = calcularComandoPreviewAgente(item, prefs[item.id]);
  const contaVinc = rascunho.contas.find(c =>
    (item.id === 'ollama' && c.adapter === 'ollama') ||
    (c.adapter === 'cli' && (c.cliId === item.id || c.comando === item.comando || c.comando === base.comando))
  );
  if (contaVinc && contaVinc.adapter === 'cli') {
    contaVinc.comando = prefs[item.id].comando || item.comando;
    contaVinc.args = [...calc.allPreviewArgs, ...(calc.profile.promptFlag || ['-p'])];
    contaVinc.modelo = prefs[item.id].modelo || `${contaVinc.comando}-cli`;
  }
  marcarAlteracaoConfig();
}

const ICO_PERM = {
  hand: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2v6M5.8 3.2v5M10.2 3.4v4.8M12.3 5.2v3.6a4.2 4.2 0 0 1-4.2 4.2H7a3.5 3.5 0 0 1-3-1.7L2.6 8.6a1 1 0 0 1 1.6-1.1l1.6 1.2"/></svg>',
  shieldAlert: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="#f59e0b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2 3 4v4c0 3.2 2.2 5.4 5 6.2 2.8-.8 5-3 5-6.2V4L8 2Z"/><path d="M8 5.6v2.8M8 10.6h.01"/></svg>',
  term: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 5 6.5 8l-3 3M8 11h4.5"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 4.8"/></svg>'
};

function rotuloHtmlPerm(modo) {
  if (modo === 'full_access') return `<span class="perm-amber">${ICO_PERM.shieldAlert} Acesso total</span>`;
  if (modo === 'approve_for_me') return `<span style="display:inline-flex;align-items:center;gap:5px">${ICO_PERM.check} Aprovar por mim</span>`;
  if (modo === 'agent_own') return `<span style="display:inline-flex;align-items:center;gap:5px">${ICO_PERM.term} Configurações próprias</span>`;
  return `<span style="display:inline-flex;align-items:center;gap:5px">${ICO_PERM.hand} Pedir aprovação</span>`;
}

function montarDropdownPermissoes({ id, valor, incluirHerdar, permGlobal, onSelect }) {
  const wrap = document.createElement('div');
  wrap.className = 'perm-dd-wrap';
  const aberto = permDdAbertoId === id;

  const btnHtml = (incluirHerdar && valor === 'herdar')
    ? `<span>Igual a todos os agentes ·</span> ${rotuloHtmlPerm(permGlobal)} ${icone('chevronDown', 12)}`
    : `${rotuloHtmlPerm(valor === 'herdar' ? permGlobal : valor)} ${icone('chevronDown', 12)}`;

  let menuHtml = '';
  if (aberto) {
    if (incluirHerdar) {
      menuHtml = `
        <div class="perm-dd-menu" role="menu">
          <button type="button" class="perm-dd-item ${valor === 'herdar' ? 'sel' : ''}" data-p-val="herdar">
            <span>Igual a todos os agentes ·</span> ${rotuloHtmlPerm(permGlobal)}
            ${valor === 'herdar' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <div class="perm-dd-sep"></div>
          <button type="button" class="perm-dd-item ${valor === 'ask' ? 'sel' : ''}" data-p-val="ask">
            ${ICO_PERM.hand} <span>Pedir aprovação</span>
            ${valor === 'ask' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <button type="button" class="perm-dd-item ${valor === 'full_access' ? 'sel' : ''}" data-p-val="full_access">
            <span class="perm-amber">${ICO_PERM.shieldAlert} Acesso total</span>
            ${valor === 'full_access' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <div class="perm-dd-sep"></div>
          <button type="button" class="perm-dd-item ${valor === 'agent_own' ? 'sel' : ''}" data-p-val="agent_own">
            ${ICO_PERM.term} <span>Usar as configurações próprias de cada agente</span>
            ${valor === 'agent_own' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
        </div>
      `;
    } else {
      menuHtml = `
        <div class="perm-dd-menu" role="menu">
          <button type="button" class="perm-dd-item ${valor === 'ask' ? 'sel' : ''}" data-p-val="ask">
            ${ICO_PERM.hand} <span>Pedir aprovação</span>
            ${valor === 'ask' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <button type="button" class="perm-dd-item ${valor === 'approve_for_me' ? 'sel' : ''}" data-p-val="approve_for_me">
            ${ICO_PERM.check} <span>Aprovar por mim</span>
            ${valor === 'approve_for_me' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <button type="button" class="perm-dd-item ${valor === 'full_access' ? 'sel' : ''}" data-p-val="full_access">
            <span class="perm-amber">${ICO_PERM.shieldAlert} Acesso total</span>
            ${valor === 'full_access' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
          <div class="perm-dd-sep"></div>
          <button type="button" class="perm-dd-item ${valor === 'agent_own' ? 'sel' : ''}" data-p-val="agent_own">
            ${ICO_PERM.term} <span>Usar as configurações próprias de cada agente</span>
            ${valor === 'agent_own' ? '<i class="perm-dd-dot"></i>' : ''}
          </button>
        </div>
      `;
    }
  }

  wrap.innerHTML = `<button type="button" class="perm-dd-btn" data-p-trig>${btnHtml}</button>${menuHtml}`;
  wrap.querySelector('[data-p-trig]').onclick = e => {
    e.stopPropagation();
    cliMenuAbertoId = '';
    permDdAbertoId = aberto ? '' : id;
    renderizarAgentesPrefsUI();
    renderizarClisDetectadas();
  };
  wrap.querySelectorAll('[data-p-val]').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      permDdAbertoId = '';
      onSelect(btn.dataset.pVal);
    };
  });
  return wrap;
}

function renderizarAgentesPrefsUI() {
  const ac = rascunho?.agentesConfig || configServidor?.agentesConfig || { abrirComo: 'chat', permissoesPadrao: 'ask' };
  const modo = ac.abrirComo === 'terminal' ? 'terminal' : 'chat';
  $('ag-open-mode-grid')?.querySelectorAll('[data-abrir-como]').forEach(card => {
    const ativo = card.dataset.abrirComo === modo;
    card.classList.toggle('ativo', ativo);
    const tag = card.querySelector('[data-open-tag]');
    if (tag) tag.style.display = ativo ? 'inline-flex' : 'none';
  });
  const slot = $('ag-perm-padrao-dd');
  if (slot) {
    slot.innerHTML = '';
    slot.append(montarDropdownPermissoes({
      id: 'global',
      valor: ac.permissoesPadrao || 'ask',
      incluirHerdar: false,
      permGlobal: ac.permissoesPadrao || 'ask',
      onSelect: val => {
        if (!rascunho) inicializarRascunhoConfig();
        if (!rascunho) return;
        (rascunho.agentesConfig ||= {}).permissoesPadrao = val;
        renderizarAgentesPrefsUI();
        renderizarClisDetectadas();
        marcarAlteracaoConfig();
      }
    }));
  }
}

$('ag-open-mode-grid')?.addEventListener('click', e => {
  const card = e.target.closest('[data-abrir-como]');
  if (!card) return;
  if (!rascunho) inicializarRascunhoConfig();
  if (!rascunho) return;
  const ac = (rascunho.agentesConfig ||= { abrirComo: 'chat', permissoesPadrao: 'ask', hooksStatus: true, confiarPastaAuto: true, gerarTitulosAuto: true, cronometroCachePrompt: false, agentePadrao: '', preferencias: {} });
  ac.abrirComo = card.dataset.abrirComo === 'terminal' ? 'terminal' : 'chat';
  renderizarAgentesPrefsUI();
  renderizarClisDetectadas();
  marcarAlteracaoConfig();
});

$('btn-ag-scroll-cat')?.addEventListener('click', () => {
  $('sec-cat-agentes')?.scrollIntoView({ behavior: movimentoReduzido.matches ? 'instant' : 'smooth', block: 'start' });
});

$('seg-ag-keepawake')?.addEventListener('click', e => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  const val = btn.dataset.val;
  atualizarSegmentedUI('seg-manter-ativo', val);
  atualizarSegmentedUI('seg-ag-keepawake', val);
  if (rascunho) { (rascunho.sistema ||= {}).manterAtivo = val; marcarAlteracaoConfig(); }
  enviar({ t: 'definirManterAtivo', valor: val });
});

$('inp-filtro-clis')?.addEventListener('input', () => renderizarClisDetectadas());

function alternarCliComoConta(item, ativar, { onboarding = false } = {}) {
  if (!item || item.categoria !== 'agente-cli') return;
  const pref = obterPrefAgenteCli(item);
  if (onboarding) pref.comando = item.comando;
  const calc = calcularComandoPreviewAgente(item, pref);
  const novaLista = obterContasOficiais().map(({ tokensUsados, chaveDefinida, pronta, ...c }) => structuredClone(c));
  const idx = novaLista.findIndex(c => contaCorrespondeCli(c, item, pref.comando));
  let agentePadrao = '';

  if (ativar) {
    if (idx >= 0 && !onboarding) return;
    const idNovo = novaLista[idx]?.id || [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(l => !novaLista.some(c => c.id === l)) || ('X' + novaLista.length);
    const cor = CORES_CONTAS_IA[novaLista.length % CORES_CONTAS_IA.length];
    if (item.id === 'ollama') {
      novaLista.push({
        id: idNovo, cliId: 'ollama', nome: 'Ollama Local', subtitulo: 'Ollama · OLLAMA (qwen2.5-coder:7b)', cor,
        adapter: 'ollama', modelo: pref.modelo || 'qwen2.5-coder:7b', chaveEnv: '', url: 'http://localhost:11434',
        comando: '', args: [], temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0
      });
    } else {
      novaLista.splice(idx < 0 ? novaLista.length : idx, idx < 0 ? 0 : 1, {
        id: idNovo, cliId: item.id, nome: item.nome, subtitulo: `${item.nome} · CLI (${pref.comando})`, cor,
        adapter: 'cli', modelo: pref.modelo || `${pref.comando}-cli`, chaveEnv: '', url: '',
        comando: pref.comando, args: [...calc.allPreviewArgs, ...(calc.profile.promptFlag || ['-p'])], temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0
      });
    }
    const padraoAtual = rascunho?.agentesConfig?.agentePadrao || configServidor?.agentesConfig?.agentePadrao || '';
    if (!padraoAtual) agentePadrao = item.id;
  } else if (idx >= 0) {
    novaLista.splice(idx, 1);
  } else {
    return;
  }

  return persistirContasIaImediato(novaLista, agentePadrao, onboarding);
}

function conectarCliComoConta(item) {
  alternarCliComoConta(item, true);
}

function iniciarInstalacaoCli(item) {
  cliDispExpandidaId = item.id;
  cliMenuAbertoId = '';
  permDdAbertoId = '';
  instalacaoCliEstado[item.id] = { estado: 'instalando', detalhe: `Instalando ${item.nome}…` };
  renderizarClisDetectadas();
  enviar({ t: 'instalarAgenteCli', id: item.id });
}

function renderizarClisDetectadas() {
  const grpIa = $('cli-ia-group'), grpSys = $('cli-sys-group');
  if (!grpIa || !grpSys) return;
  grpIa.innerHTML = '';
  grpSys.innerHTML = '';

  const termo = ($('inp-filtro-clis')?.value || '').trim().toLowerCase();
  const clisIa = clisDetectadas.filter(c => c.categoria === 'agente-cli' && (!termo || c.nome.toLowerCase().includes(termo) || c.comando.toLowerCase().includes(termo)));
  const clisSys = clisDetectadas.filter(c => c.categoria !== 'agente-cli');
  const instaladas = clisIa.filter(c => c.instalado);
  const disponiveis = clisIa.filter(c => !c.instalado);
  const contasLista = obterContasOficiais();
  const padraoId = (rascunho?.agentesConfig?.agentePadrao || configServidor?.agentesConfig?.agentePadrao || '') || instaladas[0]?.id || '';

  // =========================================================================
  // LAYOUT A: AGENTE EM "INSTALADO" (ENXUTO E FIEL À REFERÊNCIA)
  // =========================================================================
  const montarLinhaInstalado = (item) => {
    const pref = obterPrefAgenteCli(item);
    const calc = calcularComandoPreviewAgente(item, pref);
    const { profile, permGlobal, managedFlags, extraArgs, permEnv, envEfetivo, previewLine } = calc;

    const contaVinc = contasLista.find(c => contaCorrespondeCli(c, item, pref.comando));
    const ehPadrao = padraoId === item.id;
    const aberto = cliDispExpandidaId === item.id;
    const menuAb = cliMenuAbertoId === item.id;
    const envInline = Object.entries(envEfetivo).map(([k, v]) => `${k}=${v}`).join(' ');
    const modelosLista = profile.models || [];
    const ehModeloCustom = Boolean(pref.modelo && !modelosLista.includes(pref.modelo));

    const chipsHtml = [
      ...managedFlags.map((fl, fi) => `<span class="ag-flag-chip managed mono">${esc(fl)}<button type="button" data-rem-managed="${fi}" title="Remover">${icone('close', 10)}</button></span>`),
      ...extraArgs.map((fl, fi) => `<span class="ag-flag-chip mono">${esc(fl)}<button type="button" data-rem-extra="${fi}" title="Remover">${icone('close', 10)}</button></span>`)
    ].join('');

    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    r.style.gap = '6px';
    r.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;flex-wrap:wrap">
        <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px;cursor:pointer;min-width:200px;flex:1" data-cli-exp>
          <span style="width:28px;height:28px;border-radius:7px;background:#16161a;border:1px solid rgba(255,255,255,0.14);display:grid;place-items:center;color:#e4e4e7;flex-shrink:0">${icone('terminal', 14)}</span>
          <div style="min-width:0">
            <div class="cfg-row-title">
              <span>${esc(item.nome)}</span>
              ${ehPadrao ? '<span class="st-tag">Padrão</span>' : ''}
            </div>
            <div class="cfg-row-desc mono" data-cli-preview="${esc(item.id)}" style="font-size:11px">${esc(previewLine)}</div>
          </div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <div class="seg-ctrl" data-cli-modo>
            <button type="button" class="seg-btn ${pref.modo === 'chat' ? 'ativo' : ''}" data-m="chat" style="padding:3px 8px;font-size:11px">Chat</button>
            <button type="button" class="seg-btn ${pref.modo === 'cli' ? 'ativo' : ''}" data-m="cli" style="padding:3px 8px;font-size:11px">CLI</button>
          </div>
          <label class="pill-switch">
            <input type="checkbox" data-cli-switch ${contaVinc ? 'checked' : ''}><i></i>
          </label>
          <div class="ag-cli-menu-wrap">
            <button class="cfg-btn" type="button" data-cli-menu-btn style="padding:3px 7px;font-size:12px" aria-label="Opções">…</button>
            ${menuAb ? `
            <div class="ag-cli-menu">
              <button type="button" data-menu-docs>Documentação <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="margin-left:auto"><path d="M5 11 11 5M6 5h5v5"/></svg></button>
              <button type="button" data-menu-padrao>Definir como padrão</button>
            </div>` : ''}
          </div>
          <button class="cfg-btn" type="button" data-cli-exp-btn style="padding:4px 7px" aria-label="Expandir">${icone(aberto ? 'chevronDown' : 'chevronRight', 13)}</button>
        </div>
      </div>
      ${aberto ? `
      <div class="ag-cli-expand">
        <div class="ag-exp-row">
          <div class="ag-exp-lbl">
            <span>Runtime de chat</span>
            <small>Usa a sua própria cópia</small>
          </div>
        </div>

        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Comando</span></div>
          <div class="ag-exp-ctrl">
            <input class="cfg-input mono-in" data-exp-cmd value="${esc(pref.comando)}" style="width:220px">
          </div>
        </div>

        ${profile.supportsModel ? `
        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Modelo</span></div>
          <div class="ag-exp-ctrl">
            <select class="cfg-select mono-in" data-exp-modelo style="min-width:210px">
              <option value="" ${!pref.modelo ? 'selected' : ''}>Padrão do agente</option>
              ${modelosLista.map(m => `<option value="${esc(m)}" ${pref.modelo === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              <option value="__custom__" ${ehModeloCustom ? 'selected' : ''}>Personalizado…</option>
            </select>
            ${ehModeloCustom ? `<input class="cfg-input mono-in" data-exp-modelo-custom value="${esc(pref.modelo)}" placeholder="nome-do-modelo" style="width:160px">` : ''}
          </div>
        </div>` : ''}

        ${profile.supportsEffort ? `
        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Reasoning effort</span></div>
          <div class="ag-exp-ctrl">
            <select class="cfg-select" data-exp-effort style="min-width:170px">
              <option value="" ${!pref.effort ? 'selected' : ''}>Padrão</option>
              <option value="low" ${pref.effort === 'low' ? 'selected' : ''}>Baixo</option>
              <option value="medium" ${pref.effort === 'medium' ? 'selected' : ''}>Médio</option>
              <option value="high" ${pref.effort === 'high' ? 'selected' : ''}>Alto</option>
              <option value="max" ${pref.effort === 'max' ? 'selected' : ''}>Máximo</option>
            </select>
          </div>
        </div>` : ''}

        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Permissões</span></div>
          <div class="ag-exp-ctrl" data-perm-slot></div>
        </div>

        <div class="ag-exp-row stack">
          <div class="ag-exp-lbl"><span>Argumentos</span></div>
          <div class="ag-flags-wrap" data-flags-box>
            ${chipsHtml}
            <input class="ag-flag-add mono" data-add-flag placeholder="+ Adicionar argumento (Enter)">
          </div>
        </div>

        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Ambiente</span></div>
          <div class="ag-exp-ctrl" style="flex:1;max-width:340px">
            <input class="cfg-input mono-in" data-exp-env value="${esc(envInline)}" placeholder="Nenhum ambiente padrão" style="width:100%">
          </div>
        </div>

        <div class="ag-exp-foot">Substitua o caminho ou nome do binário, e edite os argumentos de inicialização padrão ou o ambiente deste agente.</div>
      </div>` : ''}
    `;

    const toggleExp = () => { cliDispExpandidaId = aberto ? '' : item.id; cliMenuAbertoId = ''; permDdAbertoId = ''; renderizarClisDetectadas(); };
    r.querySelector('[data-cli-exp]')?.addEventListener('click', toggleExp);
    r.querySelector('[data-cli-exp-btn]')?.addEventListener('click', toggleExp);

    r.querySelector('[data-cli-modo]')?.addEventListener('click', e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      salvarPrefAgenteCli(item, { modo: b.dataset.m });
      renderizarClisDetectadas();
    });
    r.querySelector('[data-cli-switch]')?.addEventListener('change', e => alternarCliComoConta(item, e.target.checked));
    r.querySelector('[data-cli-menu-btn]')?.addEventListener('click', e => {
      e.stopPropagation();
      permDdAbertoId = '';
      cliMenuAbertoId = menuAb ? '' : item.id;
      renderizarClisDetectadas();
    });
    r.querySelector('[data-menu-docs]')?.addEventListener('click', e => {
      e.stopPropagation();
      cliMenuAbertoId = '';
      if (profile.docsUrl) window.open(profile.docsUrl, '_blank', 'noopener,noreferrer');
      renderizarClisDetectadas();
    });
    r.querySelector('[data-menu-padrao]')?.addEventListener('click', e => {
      e.stopPropagation();
      if (!rascunho) inicializarRascunhoConfig();
      if (rascunho) { (rascunho.agentesConfig ||= {}).agentePadrao = item.id; marcarAlteracaoConfig(); }
      cliMenuAbertoId = '';
      renderizarClisDetectadas();
    });

    if (aberto) {
      const pSlot = r.querySelector('[data-perm-slot]');
      if (pSlot) {
        pSlot.append(montarDropdownPermissoes({
          id: item.id,
          valor: pref.permissoes || 'herdar',
          incluirHerdar: true,
          permGlobal,
          onSelect: val => {
            salvarPrefAgenteCli(item, { permissoes: val });
            renderizarClisDetectadas();
          }
        }));
      }
      r.querySelector('[data-exp-cmd]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { comando: e.target.value.trim() || profile.bin });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-modelo]')?.addEventListener('change', e => {
        const v = e.target.value;
        salvarPrefAgenteCli(item, { modelo: v === '__custom__' ? 'modelo-customizado' : v });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-modelo-custom]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { modelo: e.target.value.trim() });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-effort]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { effort: e.target.value });
        renderizarClisDetectadas();
      });
      r.querySelectorAll('[data-rem-managed]').forEach(btn => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.remManaged);
          if (idx < calc.permFlags.length) salvarPrefAgenteCli(item, { permissoes: 'agent_own' });
          else if (idx < calc.permFlags.length + calc.modelFlags.length) salvarPrefAgenteCli(item, { modelo: '' });
          else salvarPrefAgenteCli(item, { effort: '' });
          renderizarClisDetectadas();
        };
      });
      r.querySelectorAll('[data-rem-extra]').forEach(btn => {
        btn.onclick = () => {
          const novos = [...extraArgs];
          novos.splice(Number(btn.dataset.remExtra), 1);
          salvarPrefAgenteCli(item, { extraArgs: novos });
          renderizarClisDetectadas();
        };
      });
      r.querySelector('[data-add-flag]')?.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const val = e.target.value.trim();
        if (!val) return;
        salvarPrefAgenteCli(item, { extraArgs: [...extraArgs, ...val.split(/\s+/)] });
        renderizarClisDetectadas();
      });
      r.querySelector('[data-exp-env]')?.addEventListener('change', e => {
        const envObj = {};
        e.target.value.trim().split(/[\s,]+/).forEach(tok => {
          const idx = tok.indexOf('=');
          if (idx > 0) {
            const kk = tok.slice(0, idx).trim();
            const vv = tok.slice(idx + 1).trim();
            if (kk && permEnv[kk] !== vv) envObj[kk] = vv;
          }
        });
        salvarPrefAgenteCli(item, { env: envObj });
      });
    }
    return r;
  };

  // =========================================================================
  // LAYOUT B: AGENTE EM "DISPONÍVEL PARA INSTALAR" (SOMENTE 3 BLOCOS)
  // =========================================================================
  const montarLinhaDisponivel = (item) => {
    const pref = obterPrefAgenteCli(item);
    const calc = calcularComandoPreviewAgente(item, pref);
    const { profile, permGlobal, previewLine } = calc;
    const aberto = cliDispExpandidaId === item.id;
    const menuAb = cliMenuAbertoId === item.id;
    const stInst = instalacaoCliEstado[item.id] || { estado: 'idle', detalhe: '' };

    let rtLeftHtml = `<span>Runtime de chat</span><small>${esc(profile.installCmd ? `Instala a CLI oficial (${profile.installCmd})` : 'Instala a CLI oficial')}</small>`;
    let rtRightHtml = `<button class="cfg-btn-primary" type="button" data-inst-go style="padding:5px 12px;font-size:12px">Instalar</button>`;

    if (stInst.estado === 'instalando') {
      rtLeftHtml = `<span>Runtime de chat</span><small style="display:inline-flex;align-items:center;gap:7px;color:#e4e4e7"><i class="spin-mini"></i> ${esc(stInst.detalhe || 'Instalando…')}</small>`;
      rtRightHtml = `<button class="cfg-btn" type="button" data-inst-cancel style="padding:5px 12px;font-size:12px">Cancelar</button>`;
    } else if (stInst.estado === 'cancelado' || stInst.estado === 'erro') {
      const msg = stInst.estado === 'cancelado' ? 'Cancelado' : (stInst.detalhe || 'Erro na instalação');
      rtLeftHtml = `<span>Runtime de chat</span><small style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="color:${stInst.estado === 'erro' ? '#f87171' : '#a1a1aa'}">${esc(msg)}</span><button type="button" class="ag-open-link" data-inst-retry style="color:#fafafa;text-decoration:underline;font-size:11.5px">Tentar novamente</button></small>`;
      rtRightHtml = '';
    }

    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    r.style.gap = '6px';
    r.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;flex-wrap:wrap">
        <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px;cursor:pointer;min-width:200px;flex:1" data-cli-exp>
          <span style="width:28px;height:28px;border-radius:7px;background:#16161a;border:1px solid rgba(255,255,255,0.06);display:grid;place-items:center;color:#71717a;flex-shrink:0">${icone('terminal', 14)}</span>
          <div style="min-width:0">
            <div class="cfg-row-title"><span>${esc(item.nome)}</span></div>
            <div class="cfg-row-desc mono" data-cli-preview="${esc(item.id)}" style="font-size:11px">${esc(previewLine)}</div>
          </div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <div class="seg-ctrl" data-cli-modo>
            <button type="button" class="seg-btn ${pref.modo === 'chat' ? 'ativo' : ''}" data-m="chat" style="padding:3px 8px;font-size:11px">Chat</button>
            <button type="button" class="seg-btn ${pref.modo === 'cli' ? 'ativo' : ''}" data-m="cli" style="padding:3px 8px;font-size:11px">CLI</button>
          </div>
          <label class="pill-switch"><input type="checkbox" disabled><i></i></label>
          <div class="ag-cli-menu-wrap">
            <button class="cfg-btn" type="button" data-cli-menu-btn style="padding:3px 7px;font-size:12px" aria-label="Opções">…</button>
            ${menuAb ? `
            <div class="ag-cli-menu">
              <button type="button" class="disabled" disabled>Definir como padrão</button>
              <button type="button" data-menu-instalar>Instalar</button>
            </div>` : ''}
          </div>
          <button class="cfg-btn" type="button" data-cli-exp-btn style="padding:4px 7px" aria-label="Expandir">${icone(aberto ? 'chevronDown' : 'chevronRight', 13)}</button>
        </div>
      </div>
      ${aberto ? `
      <div class="ag-cli-expand">
        <!-- 1. Runtime de chat (Instalar / Cancelar / Tentar novamente) -->
        <div class="ag-exp-row">
          <div class="ag-exp-lbl">${rtLeftHtml}</div>
          <div class="ag-exp-ctrl">${rtRightHtml}</div>
        </div>

        <!-- 2. Permissões -->
        <div class="ag-exp-row">
          <div class="ag-exp-lbl"><span>Permissões</span></div>
          <div class="ag-exp-ctrl" data-perm-slot></div>
        </div>

        <!-- 3. Comando -->
        <div class="ag-exp-row stack">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
            <div class="ag-exp-lbl"><span>Comando</span></div>
            <input class="cfg-input mono-in" data-exp-cmd value="${esc(pref.comando)}" style="width:220px">
          </div>
          <small style="font-size:11px;color:var(--cfg-muted)">Se a CLI do ${esc(item.nome)} estiver instalada fora do PATH, informe o caminho completo do executável neste host.</small>
        </div>
      </div>` : ''}
    `;

    const toggleExp = () => { cliDispExpandidaId = aberto ? '' : item.id; cliMenuAbertoId = ''; permDdAbertoId = ''; renderizarClisDetectadas(); };
    r.querySelector('[data-cli-exp]')?.addEventListener('click', toggleExp);
    r.querySelector('[data-cli-exp-btn]')?.addEventListener('click', toggleExp);

    r.querySelector('[data-cli-modo]')?.addEventListener('click', e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      salvarPrefAgenteCli(item, { modo: b.dataset.m });
      renderizarClisDetectadas();
    });
    r.querySelector('[data-cli-menu-btn]')?.addEventListener('click', e => {
      e.stopPropagation();
      permDdAbertoId = '';
      cliMenuAbertoId = menuAb ? '' : item.id;
      renderizarClisDetectadas();
    });
    r.querySelector('[data-menu-instalar]')?.addEventListener('click', e => {
      e.stopPropagation();
      iniciarInstalacaoCli(item);
    });

    if (aberto) {
      r.querySelector('[data-inst-go]')?.addEventListener('click', () => iniciarInstalacaoCli(item));
      r.querySelector('[data-inst-retry]')?.addEventListener('click', () => iniciarInstalacaoCli(item));
      r.querySelector('[data-inst-cancel]')?.addEventListener('click', () => {
        enviar({ t: 'cancelarInstalacaoCli', id: item.id });
      });
      const pSlot = r.querySelector('[data-perm-slot]');
      if (pSlot) {
        pSlot.append(montarDropdownPermissoes({
          id: item.id,
          valor: pref.permissoes || 'herdar',
          incluirHerdar: true,
          permGlobal,
          onSelect: val => {
            salvarPrefAgenteCli(item, { permissoes: val });
            renderizarClisDetectadas();
          }
        }));
      }
      r.querySelector('[data-exp-cmd]')?.addEventListener('change', e => {
        salvarPrefAgenteCli(item, { comando: e.target.value.trim() || profile.bin });
        enviar({ t: 'escanearClis' });
      });
    }
    return r;
  };

  // Bloco 1: Instalado
  const lblInst = document.createElement('div');
  lblInst.className = 'cli-sub-label';
  lblInst.innerHTML = `<span>Instalado (${instaladas.length} ${instaladas.length === 1 ? 'detectado' : 'detectados'})</span>`;
  grpIa.append(lblInst);

  const boxInst = document.createElement('div');
  boxInst.className = 'cfg-group';
  if (!instaladas.length) {
    boxInst.innerHTML = '<div class="cfg-row"><div class="cfg-row-desc">Nenhuma CLI de IA encontrada para o filtro atual.</div></div>';
  } else {
    instaladas.forEach(item => boxInst.append(montarLinhaInstalado(item)));
  }
  grpIa.append(boxInst);

  // Bloco 2: Disponível para instalar
  if (disponiveis.length) {
    const lblDisp = document.createElement('div');
    lblDisp.className = 'cli-sub-label';
    lblDisp.innerHTML = `<span>Disponível para instalar (${disponiveis.length})</span>`;
    grpIa.append(lblDisp);

    const boxDisp = document.createElement('div');
    boxDisp.className = 'cfg-group';
    disponiveis.forEach(item => boxDisp.append(montarLinhaDisponivel(item)));
    grpIa.append(boxDisp);
  }

  for (const item of clisSys) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">
          <span>${esc(item.nome)}</span>
          <code class="mono" style="font-size:11px;color:var(--cfg-muted)">${esc(item.comando)}</code>
        </div>
        <div class="cfg-row-desc mono" style="font-size:11px">${esc(item.instalado ? `${item.caminho}${item.versao ? ' · ' + item.versao : ''}` : 'Não detectado no PATH')}</div>
      </div>
      <div class="cfg-row-ctrl">
        <span class="st-tag">${item.instalado ? 'Disponível' : 'Ausente'}</span>
      </div>
    `;
    grpSys.append(r);
  }
}

document.addEventListener('click', () => {
  if (cliMenuAbertoId || permDdAbertoId) {
    cliMenuAbertoId = '';
    permDdAbertoId = '';
    renderizarAgentesPrefsUI();
    renderizarClisDetectadas();
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (cliMenuAbertoId || permDdAbertoId)) {
    cliMenuAbertoId = '';
    permDdAbertoId = '';
    renderizarAgentesPrefsUI();
    renderizarClisDetectadas();
  }
});

function renderizarPerfisCli() {
  const grp = $('cli-perfis-group');
  if (!grp || !rascunho) return;
  grp.innerHTML = '';
  const perfis = rascunho.perfisCli || {};
  for (const id of ['claude', 'codex', 'gemini', 'aider']) {
    const p = perfis[id] || (perfis[id] = { comando: id, args: ['-p'], descricao: id });
    const argsStr = Array.isArray(p.args) ? p.args.join(' ') : '';
    const botoesContas = rascunho.contas.map(c =>
      `<button class="cfg-btn" type="button" data-aplicar-conta="${esc(c.id)}">Aplicar na ${esc(c.nome)}</button>`
    ).join('');
    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    r.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div>
          <div class="cfg-row-title">${esc(p.descricao || id.toUpperCase())}</div>
          <div class="cfg-row-desc">Prompt anexado diretamente sem shell.</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${botoesContas}</div>
      </div>
      <div class="cfg-grid-2">
        <div class="cfg-field"><label>Executável</label><input class="cfg-input mono-in" data-pk="comando" value="${esc(p.comando || id)}"></div>
        <div class="cfg-field"><label>Flags headless</label><input class="cfg-input mono-in" data-pk="args" value="${esc(argsStr)}"></div>
      </div>
    `;
    r.querySelectorAll('[data-pk]').forEach(inp => {
      inp.onchange = () => {
        if (inp.dataset.pk === 'args') p.args = inp.value.trim() ? inp.value.trim().split(/\s+/) : [];
        else p.comando = inp.value.trim() || id;
        marcarAlteracaoConfig();
      };
    });
    r.querySelectorAll('[data-aplicar-conta]').forEach(btn => {
      btn.onclick = () => {
        const contaAlvo = rascunho.contas.find(x => x.id === btn.dataset.aplicarConta);
        if (!contaAlvo) return;
        contaAlvo.adapter = 'cli';
        contaAlvo.comando = p.comando;
        contaAlvo.args = [...(p.args || [])];
        contaAlvo.modelo = `${p.comando}-cli`;
        contaAlvo.subtitulo = `${contaAlvo.nome} · CLI (${p.comando})`;
        marcarAlteracaoConfig();
        atualizarIndicadorSave(`Perfil ${p.comando} aplicado na ${contaAlvo.nome}`, 'salvo');
      };
    });
    grp.append(r);
  }
}

$('btn-rescan-clis').onclick = () => enviar({ t: 'escanearClis' });
$('sb-btn-refresh').onclick = () => enviar({ t: 'escanearClis' });
$('btn-abrir-editor')?.addEventListener('click', () => enviar({ t: 'abrirExterno', projetoId: projetoAtivoId, app: $('amb-editor').value }));
$('sb-btn-term').onclick = () => alternarGavetaTerminal();
$('btn-cidade-term')?.addEventListener('click', () => alternarGavetaTerminal());
$('btn-term-sistema')?.addEventListener('click', () => enviar({ t: 'abrirExterno', projetoId: projetoAtivoId, app: 'terminal' }));

const CORES_CONTAS_IA = ['#06b6d4', '#3b82f6', '#a855f7', '#f59e0b', '#10b981', '#ec4899', '#eab308', '#ef4444'];

function criarNovaContaIA(forcarAdapter = '') {
  abrirModalConectarIA(forcarAdapter ? 'api' : 'cli');
}

function renderizarContasAtivasNoCli() {
  const grp = $('cli-contas-ativas-group'), qtd = $('cli-contas-qtd');
  if (!grp) return;
  const contasAtivas = obterContasOficiais();
  if (qtd) qtd.textContent = String(contasAtivas.length);
  grp.innerHTML = '';
  const todosAgCidade = projetos.flatMap(p => p.agentes || []);

  contasAtivas.forEach((c) => {
    const emUso = todosAgCidade.filter(a => a.conta === c.id).length;
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px">
        <span class="badge-conta" style="background:${esc(c.cor || '#3b82f6')}">${esc(c.id)}</span>
        <div style="min-width:0">
          <div class="cfg-row-title">
            <span>${esc(c.nome)}</span>
            <span class="badge-beta">${esc((c.adapter || 'cli').toUpperCase())}</span>
            <span style="font-size:11px;color:var(--cfg-muted)">${emUso} agente(s)</span>
          </div>
          <div class="cfg-row-desc mono">${esc(c.adapter === 'cli' ? `${c.comando || 'cli'} ${(c.args || []).join(' ')}` : (c.modelo || 'padrao'))}</div>
        </div>
      </div>
      <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:6px">
        <button class="cfg-btn" type="button" data-cli-edit-conta style="padding:4px 9px;font-size:11.5px">Configurar</button>
        ${contasAtivas.length > 1 ? `<button class="cfg-btn ghost-danger" type="button" data-cli-rem-conta ${emUso > 0 ? 'disabled title="Há agentes usando esta conta. Reatribua-os antes de remover."' : 'title="Remover conta extra"'} style="padding:4px 8px">${icone('trash', 12)}</button>` : ''}
      </div>
    `;
    r.querySelector('[data-cli-edit-conta]')?.addEventListener('click', () => {
      const pane = $('pane-motores');
      pane?.querySelectorAll('.cfg-subtab').forEach(b => b.classList.toggle('ativa', b.dataset.sub === 'sub-mot-contas'));
      pane?.querySelectorAll('.cfg-subpane').forEach(sp => sp.classList.toggle('ativa', sp.id === 'sub-mot-contas'));
    });
    const bRem = r.querySelector('[data-cli-rem-conta]');
    if (bRem && emUso === 0) {
      bRem.addEventListener('click', async () => {
        if ((rascunho?.confirmacoes?.excluirAgenteOuConta ?? configServidor?.confirmacoes?.excluirAgenteOuConta) !== false) {
          if (!(await pedirConfirmacao('Remover conta extra', `Deseja remover ${c.nome}?`))) return;
        }
        const novaLista = obterContasOficiais().filter(x => x.id !== c.id);
        persistirContasIaImediato(novaLista);
      });
    }
    grp.append(r);
  });
}

const PRESETS_API_MODAL = {
  openai: { adapter: 'openai', nome: 'OpenAI', modelo: 'gpt-4o-mini', env: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1', exigeChave: true },
  anthropic: { adapter: 'anthropic', nome: 'Anthropic Claude', modelo: 'claude-sonnet-4-20250514', env: 'ANTHROPIC_API_KEY', url: 'https://api.anthropic.com/v1', exigeChave: true },
  gemini: { adapter: 'gemini', nome: 'Google Gemini', modelo: 'gemini-2.5-flash', env: 'GEMINI_API_KEY', url: 'https://generativelanguage.googleapis.com/v1beta', exigeChave: true },
  openrouter: { adapter: 'openai', nome: 'OpenRouter / API Compatível', modelo: 'openai/gpt-4o-mini', env: 'OPENROUTER_API_KEY', url: 'https://openrouter.ai/api/v1', exigeChave: true },
  ollama: { adapter: 'ollama', nome: 'Ollama Local', modelo: 'qwen2.5-coder:7b', env: '', url: 'http://localhost:11434', exigeChave: false }
};

function alternarAbaModalConectarIA(aba) {
  $('con-ia-tabs')?.querySelectorAll('[data-con-tab]').forEach(b => b.classList.toggle('ativo', b.dataset.conTab === aba));
  if ($('con-ia-pane-cli')) $('con-ia-pane-cli').style.display = aba === 'cli' ? 'flex' : 'none';
  if ($('con-ia-pane-api')) $('con-ia-pane-api').style.display = aba === 'api' ? 'flex' : 'none';
  if ($('btn-con-api-confirmar')) $('btn-con-api-confirmar').style.display = aba === 'api' ? 'inline-flex' : 'none';
}

function renderizarModalConectarIaClis() {
  const paneCli = $('con-ia-pane-cli');
  if (!paneCli) return;
  const instaladas = (clisDetectadas || []).filter(c => c.categoria === 'agente-cli' && c.instalado);
  const contasLista = obterContasOficiais();
  if (!instaladas.length) {
    paneCli.innerHTML = '<div class="cfg-group"><div class="cfg-row"><div class="cfg-row-desc">Nenhuma CLI de código foi detectada no PATH. Use a aba <b>Chave de API</b> ou instale uma CLI do catálogo.</div></div></div>';
    return;
  }
  const rowsHtml = instaladas.map(item => {
    const pref = obterPrefAgenteCli(item);
    const ativa = contasLista.some(c => contaCorrespondeCli(c, item, pref.comando));
    return `
      <div class="cfg-row">
        <div class="cfg-row-info">
          <div class="cfg-row-title"><span>${esc(item.nome)}</span> <code class="mono" style="font-size:11px;color:var(--cfg-muted)">${esc(item.comando)}</code></div>
          <div class="cfg-row-desc mono" style="font-size:11px">${esc(item.caminho)}${item.versao ? ' · ' + esc(item.versao) : ''}</div>
        </div>
        <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:6px">
          ${ativa
            ? `<span class="st-tag ok">Conectado</span><button class="cfg-btn ghost-danger" type="button" data-action="desconectar-modal-cli" data-cli-id="${esc(item.id)}" style="padding:4px 9px;font-size:11px">Desconectar</button>`
            : `<button class="cfg-btn-primary" type="button" data-action="conectar-modal-cli" data-cli-id="${esc(item.id)}" style="padding:4px 11px;font-size:11.5px">Conectar</button>`}
        </div>
      </div>
    `;
  }).join('');
  paneCli.innerHTML = `<div class="cfg-group">${rowsHtml}</div>`;
}

$('con-ia-pane-cli')?.addEventListener('click', e => {
  const btnCon = e.target.closest('[data-action="conectar-modal-cli"]');
  if (btnCon) {
    const item = (clisDetectadas || []).find(x => x.categoria === 'agente-cli' && x.instalado && x.id === btnCon.dataset.cliId);
    if (item) {
      alternarCliComoConta(item, true);
      if ($('modal-conectar-ia')) $('modal-conectar-ia').style.display = 'none';
    }
    return;
  }
  const btnDesc = e.target.closest('[data-action="desconectar-modal-cli"]');
  if (btnDesc) {
    const item = (clisDetectadas || []).find(x => x.categoria === 'agente-cli' && x.id === btnDesc.dataset.cliId);
    if (item) alternarCliComoConta(item, false);
  }
});

function abrirModalConectarIA(abaInicial = 'cli') {
  renderizarModalConectarIaClis();
  if ($('con-api-provedor')) $('con-api-provedor').value = '';
  if ($('con-api-nome')) $('con-api-nome').value = '';
  if ($('con-api-modelo')) $('con-api-modelo').value = '';
  if ($('con-api-key')) $('con-api-key').value = '';
  if ($('con-api-env')) $('con-api-env').value = '';
  if ($('con-api-url')) $('con-api-url').value = '';
  if ($('con-api-erro')) $('con-api-erro').textContent = '';
  alternarAbaModalConectarIA(abaInicial);
  if ($('modal-conectar-ia')) $('modal-conectar-ia').style.display = 'grid';
}

$('con-ia-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('[data-con-tab]');
  if (b) alternarAbaModalConectarIA(b.dataset.conTab);
});

$('con-api-provedor')?.addEventListener('change', e => {
  const pr = PRESETS_API_MODAL[e.target.value];
  if ($('con-api-erro')) $('con-api-erro').textContent = '';
  if (!pr) return;
  if ($('con-api-nome')) $('con-api-nome').value = pr.nome;
  if ($('con-api-modelo')) $('con-api-modelo').value = pr.modelo;
  if ($('con-api-env')) $('con-api-env').value = pr.env;
  if ($('con-api-url')) $('con-api-url').value = pr.url;
  if ($('con-api-key-wrap')) $('con-api-key-wrap').style.display = pr.exigeChave ? '' : 'none';
  if ($('con-api-env-wrap')) $('con-api-env-wrap').style.display = pr.exigeChave ? '' : 'none';
});

$('btn-con-api-confirmar')?.addEventListener('click', () => {
  const provKey = $('con-api-provedor')?.value || '';
  const pr = PRESETS_API_MODAL[provKey];
  if (!pr) {
    if ($('con-api-erro')) $('con-api-erro').textContent = 'Selecione um provedor antes de continuar.';
    return;
  }
  const novaLista = obterContasOficiais().map(({ tokensUsados, chaveDefinida, pronta, ...c }) => structuredClone(c));
  const idNovo = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(l => !novaLista.some(c => c.id === l)) || ('X' + novaLista.length);
  const cor = CORES_CONTAS_IA[novaLista.length % CORES_CONTAS_IA.length];
  const nome = $('con-api-nome')?.value.trim() || pr.nome;
  const modelo = $('con-api-modelo')?.value.trim() || pr.modelo;
  const apiKey = $('con-api-key')?.value.trim() || '';
  const chaveEnv = $('con-api-env')?.value.trim() || pr.env;
  const url = $('con-api-url')?.value.trim() || pr.url;
  novaLista.push({
    id: idNovo,
    nome,
    subtitulo: `${nome} · ${pr.adapter.toUpperCase()} (${modelo})`,
    cor,
    adapter: pr.adapter,
    modelo,
    chaveEnv,
    apiKey,
    temApiKeyLocal: Boolean(apiKey),
    url,
    comando: '',
    args: [],
    temperatura: 0.3,
    maxTokens: 8192,
    orcamentoTokens: 0
  });
  if ($('modal-conectar-ia')) $('modal-conectar-ia').style.display = 'none';
  persistirContasIaImediato(novaLista);
});

$('btn-nova-conta').onclick = () => abrirModalConectarIA('cli');
$('btn-cli-nova-conta')?.addEventListener('click', () => abrirModalConectarIA('cli'));

const PALETAS_PIXEL = {
  pele: ['#f6d2b8', '#f1c29b', '#e0ac82', '#c6865c', '#9c623e', '#6f4228'],
  cabelo: ['#181516', '#2c221e', '#5c3824', '#8c4a27', '#b4532a', '#d49b38', '#cbd5e1'],
  camisa: ['#2563eb', '#0284c7', '#059669', '#0f766e', '#7c3aed', '#db2777', '#e11d48', '#d97724', '#334155']
};
const MODELOS_SUGERIDOS = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'claude-sonnet-4-5',
  'claude-opus-4-5',
  'gpt-5-codex',
  'qwen2.5-coder:7b',
  'deepseek-r1:14b'
];
const ORDEM_SETORES = ['presidencia', 'prompt', 'core', 'frontend', 'qa', 'dados', 'entrega', 'devops'];
const ROTULO_PAPEL = {
  'lider': 'Diretor Geral',
  'engenheiro-de-prompt': 'Eng. de Prompt',
  'codador': 'Desenvolvedor',
  'revisor': 'Qualidade / QA'
};

function renderizarSidebarAgentes() {
  const roster = $('cfg-ag-roster'), chipsBox = $('ag-filtros-chips');
  if (!roster || !rascunho) return;
  if ($('ag-total-count')) $('ag-total-count').textContent = `${rascunho.agentes.length} agentes`;

  const selProj = $('ag-sel-projeto'), dotProj = $('ag-proj-dot');
  if (selProj) {
    selProj.innerHTML = '';
    for (const p of projetos) {
      const op = document.createElement('option');
      op.value = p.id;
      op.textContent = `${p.nome} (${(p.agentes || []).length} agentes)`;
      if (p.id === projetoAtivoId) op.selected = true;
      selProj.append(op);
    }
  }
  if (dotProj) dotProj.style.background = projetoAtivo()?.cor || '#eab308';

  if (chipsBox) {
    chipsBox.innerHTML = '';
    const mkChip = (val, label, cor = null) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ag-chip' + (agFiltroConta === val ? ' ativo' : '');
      b.innerHTML = `${cor ? `<i class="ag-chip-dot" style="background:${esc(cor)}"></i>` : ''}<span>${esc(label)}</span>`;
      b.onclick = () => { agFiltroConta = val; renderizarSidebarAgentes(); };
      chipsBox.append(b);
    };
    mkChip('', 'Todos');
    rascunho.contas.forEach(c => mkChip(c.id, c.nome, c.cor || '#64748b'));
  }

  const q = agFiltroTexto.toLowerCase().trim();
  const mapaSalas = Object.fromEntries(salasAtivas().map(s => [s.id, s.nome]));
  const mapaContas = Object.fromEntries(rascunho.contas.map(c => [c.id, c]));

  const filtrados = rascunho.agentes
    .map((a, idx) => ({ a, idx, salaId: a.papel === 'lider' ? 'presidencia' : (a.sala || 'core') }))
    .filter(({ a, salaId }) => {
      if (agFiltroConta && a.conta !== agFiltroConta) return false;
      if (!q) return true;
      const sNome = mapaSalas[salaId] || salaId;
      const pNome = a.especializacao || ROTULO_PAPEL[a.papel] || a.papel;
      return `${a.nome} ${pNome} ${ROTULO_PAPEL[a.papel] || ''} ${sNome} conta ${a.conta}`.toLowerCase().includes(q);
    });

  roster.innerHTML = '';
  if (!filtrados.length) {
    roster.innerHTML = `<div style="padding:20px 12px;text-align:center;font-size:12px;color:var(--cfg-muted)">Nenhum integrante corresponde ao filtro.</div>`;
    return;
  }

  const grupos = new Map();
  for (const item of filtrados) {
    if (!grupos.has(item.salaId)) grupos.set(item.salaId, []);
    grupos.get(item.salaId).push(item);
  }

  const chavesOrd = [...grupos.keys()].sort((a, b) => {
    const ia = ORDEM_SETORES.indexOf(a), ib = ORDEM_SETORES.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const salaId of chavesOrd) {
    const itens = grupos.get(salaId);
    const grp = document.createElement('div');
    grp.className = 'ag-grp';
    const nomeSala = salaId === 'presidencia' ? 'Presidência' : (mapaSalas[salaId] || salaId);
    grp.innerHTML = `<div class="ag-grp-head"><span>${esc(nomeSala)}</span><span>${itens.length}</span></div>`;

    for (const { a, idx } of itens) {
      const cObj = mapaContas[a.conta];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ag-item-btn' + (idx === agEditIdx ? ' ativo' : '');
      b.dataset.agIdx = String(idx);
      b.innerHTML = `
        <img class="ag-item-av" src="${gerarRetratoDataURL(a.id, a.visual)}" alt="">
        <div class="ag-item-info">
          <div class="ag-item-nome">${esc(a.nome)}</div>
          <div class="ag-item-sub">
            <span>${esc(a.especializacao || ROTULO_PAPEL[a.papel] || a.papel)}</span>
            <span class="ag-conta-pill"><i class="ag-chip-dot" style="background:${esc(cObj?.cor || '#64748b')}"></i>${esc(cObj?.nome || ('Conta ' + a.conta))}</span>
          </div>
        </div>
      `;
      b.onclick = () => {
        agEditIdx = idx;
        $('ag-split-sidebar')?.classList.add('recolhida-mob');
        renderizarConfigAgentes();
      };
      grp.append(b);
    }
    roster.append(grp);
  }
}

function trocarProjetoEmEdicao(novoProjId) {
  if (!novoProjId || novoProjId === projetoAtivoId) return;
  if (autoSaveTimer && rascunho) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
    coletarCamposFixosNoRascunho();
    enviar({ t: 'salvarConfigCompleta', cfg: rascunho });
  }
  projetoAtivoId = novoProjId;
  agEditIdx = 0;
  agFiltroTexto = '';
  agFiltroConta = '';
  if ($('ag-busca-input')) $('ag-busca-input').value = '';
  sincronizarSeletorProjetosTopbar();
  sincronizarContextoProjetoUI();
  inicializarRascunhoConfig();
  renderizarTudoConfig();
}

$('ag-sel-projeto')?.addEventListener('change', e => trocarProjetoEmEdicao(e.target.value));

$('ag-busca-input')?.addEventListener('input', e => {
  agFiltroTexto = e.target.value;
  renderizarSidebarAgentes();
});
$('btn-ag-mobile-list')?.addEventListener('click', () => {
  $('ag-split-sidebar')?.classList.toggle('recolhida-mob');
});

function renderizarConfigAgentes() {
  if (!rascunho) return;
  if (agEditIdx >= rascunho.agentes.length) agEditIdx = Math.max(0, rascunho.agentes.length - 1);
  renderizarSidebarAgentes();

  const editor = $('cfg-ag-editor');
  const a = rascunho.agentes[agEditIdx];
  if (!editor) return;
  if (!projetos.length) {
    editor.innerHTML = `<div style="padding:48px 24px;text-align:center;color:var(--cfg-muted)">Nenhum projeto fundado ainda. Crie um projeto na aba <b>Projetos</b> apontando para uma pasta local real.</div>`;
    return;
  }
  if (!a) {
    editor.innerHTML = `<div style="padding:48px 24px;text-align:center;color:var(--cfg-muted)">Nenhum agente neste projeto ainda. Clique em <b>+ Novo agente</b> na barra lateral para montar sua equipe.</div>`;
    return;
  }

  const ehLider = a.papel === 'lider';
  const podeExcluir = !ehLider;
  const salasTrab = salasAtivas().filter(s => s.tipo === 'trabalho');
  if (ehLider) a.sala = 'presidencia';
  else if (a.sala === 'presidencia' || !salasTrab.some(s => s.id === a.sala)) a.sala = salasTrab[0]?.id || 'core';

  const contaAtual = rascunho.contas.find(c => c.id === a.conta) || rascunho.contas[0];
  if ($('ag-mob-atual-lbl')) $('ag-mob-atual-lbl').textContent = `${a.nome} · ${projetoAtivo()?.nome || ''}`;

  const opcoesContas = rascunho.contas.length
    ? rascunho.contas.map(c => `<option value="${esc(c.id)}" ${a.conta === c.id ? 'selected' : ''}>${esc(c.id)} — ${esc(c.nome)} (${esc((c.adapter || 'cli').toUpperCase())})</option>`).join('')
    : '<option value="">Nenhuma IA conectada</option>';
  const opcoesSalas = ehLider
    ? `<option value="presidencia" selected>Sala do Diretor Geral (Exclusiva)</option>`
    : salasTrab.map(s => `<option value="${esc(s.id)}" ${a.sala === s.id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('');

  const modVal = (a.modelo || '').trim();
  const ehModCustom = Boolean(modVal && !MODELOS_SUGERIDOS.includes(modVal));
  const opcoesModelos = [
    `<option value="" ${!modVal ? 'selected' : ''}>Herdar da conta (${esc(contaAtual?.modelo || 'padrão')})</option>`,
    ...MODELOS_SUGERIDOS.map(m => `<option value="${esc(m)}" ${modVal === m ? 'selected' : ''}>${esc(m)}</option>`),
    `<option value="__custom__" ${ehModCustom ? 'selected' : ''}>Personalizado…</option>`
  ].join('');

  const promptTxt = a.promptSistema || '';
  const estTok = Math.ceil(promptTxt.length / 4);
  const avatarUrl = gerarRetratoDataURL(a.id, a.visual);

  const renderSwatches = (campo, label, paleta, atual) => {
    const cur = (atual || paleta[0]).toLowerCase();
    const btns = paleta.map(hex =>
      `<button type="button" class="ag-swatch ${cur === hex.toLowerCase() ? 'ativo' : ''}" data-sw-campo="${campo}" data-sw-cor="${hex}" style="background:${hex}" title="${hex}"></button>`
    ).join('');
    return `
      <div class="ag-swatch-group">
        <label>${label}</label>
        <div class="ag-swatch-strip">
          ${btns}
          <label class="ag-swatch-custom" title="Escolher cor personalizada">
            ${icone('plus', 13)}
            <input type="color" data-vk="${campo}" value="${esc(atual || paleta[0])}">
          </label>
        </div>
      </div>
    `;
  };

  editor.innerHTML = `
    <!-- Cabeçalho Sticky do Agente -->
    <div class="ag-ws-header">
      <div class="ag-ws-id">
        <img class="ag-ws-av" id="prev-av-img" src="${avatarUrl}" alt="Retrato de ${esc(a.nome)}">
        <div style="min-width:0">
          <div class="ag-ws-name-row">
            <h2 id="ag-ws-nome-h2">${esc(a.nome)}</h2>
            <span class="st-tag">${esc(projetoAtivo()?.nome || '')}</span>
            ${ehLider ? `<span class="st-tag warn">${icone('lock', 11)} Suíte Presidencial Exclusiva</span>` : ''}
          </div>
          <p class="ag-ws-sub">Integrante exclusivo deste edifício — não cruza filas ou workspaces com outros prédios.</p>
        </div>
      </div>
      <div class="ag-ws-actions">
        <span class="ag-save-pill ${esc(ultimoStatusSave.cls)} ${ultimoStatusSave.visivel ? 'visivel' : ''}" id="ag-save-pill">${esc(ultimoStatusSave.txt)}</span>
        <button class="cfg-btn" id="btn-dup-ag" type="button" title="Criar cópia deste agente neste edifício">${icone('copy', 13)} Duplicar</button>
        <button class="cfg-btn ghost-danger" id="btn-rem-ag" type="button" ${podeExcluir ? '' : 'disabled'} title="${podeExcluir ? 'Remover integrante do edifício' : 'Integrante exclusivo do edifício não pode ser removido'}">${icone('trash', 13)} Excluir</button>
      </div>
    </div>

    <div class="ag-ws-body">
      <!-- Bloco A: Identidade e Alocação -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('users', 14)} Identidade e Alocação</h4>
          <small>Especialização livre, papel no pipeline e setor no edifício</small>
        </div>
        <div class="ag-grid-2">
          <div class="cfg-field">
            <label>Nome</label>
            <input class="cfg-input" data-ak="nome" value="${esc(a.nome)}">
          </div>
          <div class="cfg-field">
            <label>Função / Especialização (livre ou sugerida)</label>
            <input class="cfg-input" list="dl-especializacoes" data-ak="especializacao" placeholder="${esc(ROTULO_PAPEL[a.papel] || a.papel)}" value="${esc(a.especializacao || '')}">
            <datalist id="dl-especializacoes">
              <option value="Arquiteto de Software"></option>
              <option value="Engenheiro Frontend / UI"></option>
              <option value="Engenheiro Backend / API"></option>
              <option value="Especialista em Banco de Dados"></option>
              <option value="Caçador de Bugs & QA"></option>
              <option value="Auditor de Segurança"></option>
              <option value="DevOps & Infraestrutura"></option>
              <option value="Engenheiro de Prompt"></option>
              <option value="Product Manager"></option>
              <option value="Tech Writer & Docs"></option>
              <option value="Especialista em Performance"></option>
            </datalist>
          </div>
        </div>
        <div class="ag-grid-2">
          <div class="cfg-field">
            <label>Papel no Pipeline</label>
            <select class="cfg-select" data-ak="papel" ${ehLider ? 'disabled' : ''}>
              ${ehLider ? '<option value="lider" selected>Diretor Geral (Presidência)</option>' : ''}
              <option value="engenheiro-de-prompt" ${a.papel === 'engenheiro-de-prompt' ? 'selected' : ''}>Engenheiro de Prompt</option>
              <option value="codador" ${a.papel === 'codador' ? 'selected' : ''}>Desenvolvedor (Codador)</option>
              <option value="revisor" ${a.papel === 'revisor' ? 'selected' : ''}>Qualidade & Verificação (QA)</option>
            </select>
          </div>
          <div class="cfg-field">
            <label>Setor no Edifício</label>
            <select class="cfg-select" data-ak="sala" ${ehLider ? 'disabled' : ''}>${opcoesSalas}</select>
          </div>
        </div>
      </section>

      <!-- Bloco B: Motor, Conta e Limites -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('zap', 14)} Motor, Conta e Limites</h4>
          <small>Provedor vinculado, modelo e proteção de cota</small>
        </div>
        <div class="ag-grid-2">
          <div class="cfg-field">
            <label style="display:flex;align-items:center;gap:6px">
              <i class="ag-chip-dot" style="background:${esc(contaAtual?.cor || '#64748b')}"></i>
              <span>Conta vinculada</span>
            </label>
            <select class="cfg-select" data-ak="conta">${opcoesContas}</select>
          </div>
          <div class="cfg-field">
            <label>Modelo específico</label>
            <select class="cfg-select mono-in" id="ag-modelo-sel">${opcoesModelos}</select>
            <input class="cfg-input mono-in" id="ag-modelo-custom" style="margin-top:6px;display:${ehModCustom ? 'block' : 'none'}" placeholder="Ex.: openrouter/anthropic/claude-3.7-sonnet" value="${esc(modVal)}">
          </div>
        </div>

        ${(() => {
          const modoLim = a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar';
          const gTeto = Number(rascunho.orquestracao?.tetoTokensPadrao || 0);
          const gCool = Number(rascunho.orquestracao?.cooldownMinPadrao ?? 5);
          const gAuto = rascunho.orquestracao?.descansoAutoRateLimit !== false;
          const resumoHerdar = `Teto: ${formatarTetoTokens(gTeto)}${gTeto > 0 ? ` · Descanso: ${gCool} min` : ''} · ${gAuto ? 'Cooldown automático em rate limit (429)' : 'Sem cooldown automático em 429'}`;
          const limAg = Number(a.limite || 0);
          const coolAg = Math.max(1, Number(a.resetMin ?? 5));
          const autoAg = a.descansoAutoRateLimit !== false;

          if (modoLim !== 'personalizado') {
            return `
              <div class="ag-quota-box">
                <div class="ag-quota-head">
                  <span class="ag-quota-title">${icone('shield', 13)} Proteção de Cota & Descanso</span>
                  <div class="seg-ctrl" id="ag-seg-modo-lim">
                    <button type="button" class="seg-btn ativo" data-mlim="herdar">Herdar de Ritmo & Descanso</button>
                    <button type="button" class="seg-btn" data-mlim="personalizado">Personalizado</button>
                  </div>
                </div>
                <div class="ag-herdar-bar">
                  <span>${esc(resumoHerdar)}</span>
                  <button class="cfg-btn" id="btn-ag-personalizar-lim" type="button" style="padding:3px 9px;font-size:11px">Personalizar neste agente</button>
                </div>
              </div>
            `;
          }
          return `
            <div class="ag-quota-box">
              <div class="ag-quota-head">
                <span class="ag-quota-title">${icone('shield', 13)} Proteção de Cota & Descanso</span>
                <div class="seg-ctrl" id="ag-seg-modo-lim">
                  <button type="button" class="seg-btn" data-mlim="herdar">Herdar de Ritmo & Descanso</button>
                  <button type="button" class="seg-btn ativo" data-mlim="personalizado">Personalizado</button>
                </div>
              </div>
              <div class="ag-grid-2">
                <div class="cfg-field">
                  <label>Teto de energia (proteção por ciclo)</label>
                  <div class="ag-suffix-wrap">
                    <input type="number" class="cfg-input mono-in" min="0" step="5000" data-ak="limite" id="ag-limite-inp" value="${limAg}">
                    <span class="ag-suffix-tag">tok</span>
                  </div>
                  <div class="ag-helper">Teto de segurança para evitar loops infinitos ou gasto excessivo de tokens por ciclo. 0 = sem teto.</div>
                  <div class="ag-presets">
                    ${[0, 25000, 100000, 250000].map(v => `<button type="button" class="ag-preset-btn ${limAg === v ? 'ativo' : ''}" data-preset-lim="${v}">${v === 0 ? 'Ilimitado (0)' : (v / 1000) + 'k tok'}</button>`).join('')}
                  </div>
                </div>
                <div class="cfg-field">
                  <label>Tempo de descanso / Cooldown</label>
                  <div class="ag-suffix-wrap ${limAg === 0 ? 'ag-field-dimmed' : ''}">
                    <input type="number" class="cfg-input mono-in" min="1" max="1440" data-ak="resetMin" value="${coolAg}" ${limAg === 0 ? 'disabled' : ''}>
                    <span class="ag-suffix-tag">min</span>
                  </div>
                  <div class="ag-helper">${limAg === 0 ? 'Sem pausa manual — descansa apenas em caso de rate limit da CLI.' : 'Tempo no Dormitório antes de retomar o próximo ciclo.'}</div>
                  ${limAg > 0 ? `<div class="ag-presets">${[1, 5, 15].map(m => `<button type="button" class="ag-preset-btn ${coolAg === m ? 'ativo' : ''}" data-preset-cool="${m}">${m} min</button>`).join('')}</div>` : ''}
                </div>
              </div>
              <div class="ag-rate-row">
                <div>
                  <div style="font-size:12.5px;font-weight:600;color:var(--cfg-tx)">Descanso automático em rate limit / cota (429)</div>
                  <div class="ag-helper" style="margin-top:2px">Se a CLI/API retornar limite atingido, entra em cooldown no Dormitório e sinaliza troca no bastão.</div>
                </div>
                <label class="pill-switch"><input type="checkbox" id="ag-auto-429" ${autoAg ? 'checked' : ''}><i></i></label>
              </div>
            </div>
          `;
        })()}
      </section>

      <!-- Bloco C: System Prompt (Destaque Principal) -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('book', 14)} System Prompt</h4>
          <div class="ag-prompt-meta">
            <span class="ag-prompt-count" id="ag-prompt-count">${promptTxt.length} caracteres · ~${estTok} tok</span>
            <button class="cfg-btn" id="btn-copiar-prompt" type="button" style="padding:4px 9px;font-size:11.5px">${icone('copy', 12)} Copiar</button>
            <button class="cfg-btn" id="btn-expandir-prompt" type="button" style="padding:4px 9px;font-size:11.5px">${icone('maximize', 12)} Expandir</button>
          </div>
        </div>
        <textarea class="ag-prompt-area" id="ag-prompt-textarea" data-ak="promptSistema" placeholder="Defina diretrizes técnicas, tom e responsabilidades deste agente…">${esc(promptTxt)}</textarea>
      </section>

      <!-- Bloco C2: Skills Acopladas ao Agente -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('sparkles', 14)} Skills acopladas</h4>
          <button class="cfg-btn" id="btn-ag-gerenciar-skills" type="button" style="padding:4px 10px;font-size:11.5px">${icone('plus', 12)} Gerenciar skills</button>
        </div>
        <div class="skill-chips-wrap" id="ag-skills-acopladas"></div>
      </section>

      <!-- Bloco D: Estúdio de Caracterização em Pixel Art -->
      <section class="ag-card">
        <div class="ag-card-head">
          <h4>${icone('palette', 14)} Estúdio de Caracterização em Pixel Art</h4>
          <small>Alterações refletem ao vivo no mapa da cidade</small>
        </div>
        <div class="ag-pixel-studio">
          <div class="ag-pixel-preview-col">
            <div class="ag-pixel-stage">
              <img id="prev-av-stage" src="${avatarUrl}" alt="Prévia pixel art">
            </div>
            <button class="cfg-btn" id="btn-random-av" type="button" style="width:140px;justify-content:center">${icone('sparkles', 12)} Aleatorizar</button>
          </div>
          <div class="ag-pixel-ctrls">
            ${renderSwatches('pele', 'Pele', PALETAS_PIXEL.pele, a.visual?.pele)}
            ${renderSwatches('cabelo', 'Cabelo', PALETAS_PIXEL.cabelo, a.visual?.cabelo)}
            ${renderSwatches('camisa', 'Traje', PALETAS_PIXEL.camisa, a.visual?.camisa)}
            <div class="ag-grid-2">
              <div class="cfg-field">
                <label>Penteado</label>
                <select class="cfg-select" data-vk="estilo">
                  <option value="0" ${Number(a.visual?.estilo) === 0 ? 'selected' : ''}>Clássico</option>
                  <option value="1" ${Number(a.visual?.estilo) === 1 ? 'selected' : ''}>Curto</option>
                  <option value="2" ${Number(a.visual?.estilo) === 2 ? 'selected' : ''}>Longo</option>
                  <option value="3" ${Number(a.visual?.estilo) === 3 ? 'selected' : ''}>Topete</option>
                </select>
              </div>
              <div class="cfg-field">
                <label>Acessório</label>
                <select class="cfg-select" data-vk="acessorio">
                  <option value="nenhum" ${a.visual?.acessorio === 'nenhum' ? 'selected' : ''}>Sem acessório</option>
                  <option value="oculos" ${a.visual?.acessorio === 'oculos' ? 'selected' : ''}>Óculos</option>
                  <option value="headset" ${a.visual?.acessorio === 'headset' ? 'selected' : ''}>Headset</option>
                  <option value="gravata" ${a.visual?.acessorio === 'gravata' ? 'selected' : ''}>Gravata</option>
                  <option value="bigode" ${a.visual?.acessorio === 'bigode' ? 'selected' : ''}>Bigode</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;

  const atualizarPreviewAvatar = () => {
    const novaUrl = gerarRetratoDataURL(a.id, a.visual);
    if ($('prev-av-img')) $('prev-av-img').src = novaUrl;
    if ($('prev-av-stage')) $('prev-av-stage').src = novaUrl;
    const itemImg = document.querySelector(`.ag-item-btn[data-ag-idx="${agEditIdx}"] img`);
    if (itemImg) itemImg.src = novaUrl;
  };

  editor.querySelectorAll('[data-ak]').forEach(inp => {
    const k = inp.dataset.ak;
    if (k === 'promptSistema') {
      inp.oninput = () => {
        a.promptSistema = inp.value;
        if ($('ag-prompt-count')) $('ag-prompt-count').textContent = `${inp.value.length} caracteres · ~${Math.ceil(inp.value.length / 4)} tok`;
      };
      inp.onchange = () => marcarAlteracaoConfig();
      return;
    }
    if (k === 'nome') {
      inp.oninput = () => {
        a.nome = inp.value;
        if ($('ag-ws-nome-h2')) $('ag-ws-nome-h2').textContent = inp.value || 'Sem nome';
        const nmEl = document.querySelector(`.ag-item-btn[data-ag-idx="${agEditIdx}"] .ag-item-nome`);
        if (nmEl) nmEl.textContent = inp.value || 'Sem nome';
      };
      inp.onchange = () => { marcarAlteracaoConfig(); renderizarSidebarAgentes(); };
      return;
    }
    if (k === 'especializacao') {
      inp.oninput = () => { a.especializacao = inp.value; };
      inp.onchange = () => { marcarAlteracaoConfig(); renderizarSidebarAgentes(); };
      return;
    }
    inp.onchange = () => {
      a[k] = (k === 'limite' || k === 'resetMin') ? Number(inp.value) : inp.value;
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
  });

  // Renderizar Skills acopladas do agente (Globais + Específicas)
  const skBox = $('ag-skills-acopladas');
  if (skBox) {
    const todasSk = rascunho.skills || [];
    const globais = todasSk.filter(s => s.ativa && s.global);
    const idsGlob = new Set(globais.map(s => s.id));
    a.skills = Array.isArray(a.skills) ? a.skills : [];
    const esp = todasSk.filter(s => s.ativa && a.skills.includes(s.id) && !idsGlob.has(s.id));
    skBox.innerHTML = '';
    for (const s of globais) {
      const chip = document.createElement('span');
      chip.className = 'skill-chip global';
      chip.title = 'Skill Global ativa para todos os agentes';
      chip.innerHTML = `<i class="ag-chip-dot" style="background:#71717a"></i><span>${esc(s.titulo)}</span><span style="font-size:9.5px;color:var(--cfg-muted)">Global</span>`;
      skBox.append(chip);
    }
    for (const s of esp) {
      const chip = document.createElement('span');
      chip.className = 'skill-chip';
      chip.innerHTML = `<i class="ag-chip-dot" style="background:#71717a"></i><span>${esc(s.titulo)}</span><button type="button" title="Remover skill deste agente">${icone('close', 11)}</button>`;
      chip.querySelector('button').onclick = () => {
        a.skills = a.skills.filter(id => id !== s.id);
        renderizarConfigAgentes();
        marcarAlteracaoConfig();
      };
      skBox.append(chip);
    }
    if (!globais.length && !esp.length) {
      skBox.innerHTML = '<span style="font-size:12px;color:var(--cfg-muted)">Nenhuma skill acoplada. Clique em "+ Gerenciar skills" para adicionar.</span>';
    }
  }
  $('btn-ag-gerenciar-skills')?.addEventListener('click', () => abrirModalSkillsDoAgente(a));

  // Modelo Combobox + Custom
  const modSel = $('ag-modelo-sel'), modCus = $('ag-modelo-custom');
  if (modSel && modCus) {
    modSel.onchange = () => {
      if (modSel.value === '__custom__') {
        modCus.style.display = 'block';
        modCus.focus();
      } else {
        modCus.style.display = 'none';
        a.modelo = modSel.value;
        marcarAlteracaoConfig();
      }
    };
    modCus.onchange = () => { a.modelo = modCus.value.trim(); marcarAlteracaoConfig(); };
  }

  // Presets de energia, cooldown, modo Herdar/Personalizado e toggle 429
  editor.querySelectorAll('[data-preset-lim]').forEach(b => {
    b.onclick = () => {
      a.limite = Number(b.dataset.presetLim);
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
  });
  editor.querySelectorAll('[data-preset-cool]').forEach(b => {
    b.onclick = () => {
      a.resetMin = Number(b.dataset.presetCool);
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
  });
  $('ag-seg-modo-lim')?.addEventListener('click', e => {
    const b = e.target.closest('[data-mlim]');
    if (!b) return;
    a.modoLimite = b.dataset.mlim;
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });
  $('btn-ag-personalizar-lim')?.addEventListener('click', () => {
    a.modoLimite = 'personalizado';
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });
  $('ag-auto-429')?.addEventListener('change', e => {
    a.descansoAutoRateLimit = e.target.checked;
    marcarAlteracaoConfig();
  });

  // Copiar & Expandir System Prompt
  $('btn-copiar-prompt')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(a.promptSistema || '');
      const bt = $('btn-copiar-prompt');
      if (bt) { bt.innerHTML = `${icone('check', 12)} Copiado`; setTimeout(() => { bt.innerHTML = `${icone('copy', 12)} Copiar`; }, 1400); }
    } catch {}
  });
  $('btn-expandir-prompt')?.addEventListener('click', () => {
    $('prompt-full-title').innerHTML = `${icone('book', 16)} System Prompt · ${esc(a.nome)}`;
    $('prompt-full-sub').textContent = `${projetoAtivo()?.nome || ''} · ${ROTULO_PAPEL[a.papel] || a.papel}`;
    const ta = $('prompt-full-textarea');
    ta.value = a.promptSistema || '';
    $('prompt-full-count').textContent = `${ta.value.length} caracteres · ~${Math.ceil(ta.value.length / 4)} tok`;
    $('modal-prompt-full').style.display = 'grid';
    ta.focus();
  });

  // Swatches de cor + pickers customizados + selects de penteado/acessório
  editor.querySelectorAll('[data-sw-campo]').forEach(b => {
    b.onclick = () => {
      a.visual = a.visual || {};
      const campo = b.dataset.swCampo, cor = b.dataset.swCor;
      a.visual[campo] = cor;
      editor.querySelectorAll(`[data-sw-campo="${campo}"]`).forEach(x => x.classList.toggle('ativo', x === b));
      const cInp = editor.querySelector(`input[data-vk="${campo}"]`);
      if (cInp) cInp.value = cor;
      atualizarPreviewAvatar();
      marcarAlteracaoConfig();
    };
  });
  editor.querySelectorAll('[data-vk]').forEach(inp => {
    inp.oninput = () => {
      a.visual = a.visual || {};
      const k = inp.dataset.vk;
      a.visual[k] = k === 'estilo' ? Number(inp.value) : inp.value;
      if (['pele', 'cabelo', 'camisa'].includes(k)) {
        editor.querySelectorAll(`[data-sw-campo="${k}"]`).forEach(x => x.classList.toggle('ativo', x.dataset.swCor.toLowerCase() === String(inp.value).toLowerCase()));
      }
      atualizarPreviewAvatar();
    };
    inp.onchange = () => marcarAlteracaoConfig();
  });

  // Aleatorizar visual pixel art
  $('btn-random-av')?.addEventListener('click', () => {
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    a.visual = {
      pele: pick(PALETAS_PIXEL.pele),
      cabelo: pick(PALETAS_PIXEL.cabelo),
      camisa: pick(PALETAS_PIXEL.camisa),
      estilo: Math.floor(Math.random() * 4),
      acessorio: pick(['nenhum', 'oculos', 'headset', 'gravata', 'bigode'])
    };
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });

  // Duplicar agente
  $('btn-dup-ag')?.addEventListener('click', () => {
    const p = projetoAtivo();
    const copia = structuredClone(a);
    copia.id = `${p?.id || 'p'}_ag_${Math.random().toString(36).slice(2, 6)}`;
    copia.nome = `${a.nome} (Cópia)`;
    if (copia.papel === 'lider') {
      copia.papel = 'codador';
      copia.sala = salasTrab[0]?.id || 'core';
      copia.limite = 1800;
    }
    rascunho.agentes.push(copia);
    agEditIdx = rascunho.agentes.length - 1;
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  });

  // Excluir agente
  const btnRem = $('btn-rem-ag');
  if (btnRem && podeExcluir) btnRem.onclick = async () => {
    if (rascunho.confirmacoes?.excluirAgenteOuConta !== false) {
      if (!(await pedirConfirmacao('Excluir agente', `Deseja remover ${a.nome} deste edifício?`))) return;
    }
    rascunho.agentes.splice(agEditIdx, 1);
    agEditIdx = Math.max(0, agEditIdx - 1);
    renderizarConfigAgentes();
    marcarAlteracaoConfig();
  };
}

// Modal de System Prompt Expandido
$('prompt-full-textarea')?.addEventListener('input', e => {
  const v = e.target.value;
  if ($('prompt-full-count')) $('prompt-full-count').textContent = `${v.length} caracteres · ~${Math.ceil(v.length / 4)} tok`;
});
$('btn-prompt-full-copiar')?.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('prompt-full-textarea')?.value || ''); } catch {}
});
$('btn-prompt-full-aplicar')?.addEventListener('click', () => {
  const a = rascunho?.agentes?.[agEditIdx];
  if (a && $('prompt-full-textarea')) {
    a.promptSistema = $('prompt-full-textarea').value;
    if ($('ag-prompt-textarea')) $('ag-prompt-textarea').value = a.promptSistema;
    if ($('ag-prompt-count')) $('ag-prompt-count').textContent = `${a.promptSistema.length} caracteres · ~${Math.ceil(a.promptSistema.length / 4)} tok`;
    marcarAlteracaoConfig();
  }
  $('modal-prompt-full').style.display = 'none';
});

// =========================================================================
// MODAL + NOVO AGENTE (CATÁLOGO, AUTO-DEFINIR / LACUNA E PERSONALIZADA)
// =========================================================================
const PRESETS_ESPECIALIZACOES = [
  {
    id: 'arquiteto', nome: 'Arquiteto de Software', esp: 'Arquiteto de Software', papel: 'codador', sala: 'dados',
    desc: 'Desenha contratos, módulos escaláveis e decisões arquiteturais sólidas.',
    prompt: 'Atue como Arquiteto de Software Sênior. Defina fronteiras limpas entre módulos, contratos claros e decisões sustentáveis sem complexidade acidental.',
    skills: ['planejar-antes', 'codigo-limpo', 'diff-cirurgico'],
    visual: { pele: '#e0ac82', cabelo: '#2c221e', camisa: '#4f46e5', estilo: 1, acessorio: 'oculos' }
  },
  {
    id: 'frontend', nome: 'Eng. Frontend / UI', esp: 'Engenheiro Frontend / UI', papel: 'codador', sala: 'frontend',
    desc: 'Interfaces dark premium, responsivas, acessíveis e microinterações fluidas.',
    prompt: 'Construa interfaces refinadas, responsivas e acessíveis. Priorize hierarquia visual clara, contraste preciso e interações sem travamentos.',
    skills: ['ui-ux-dark', 'performance-fluidez', 'diff-cirurgico'],
    visual: { pele: '#f6d2b8', cabelo: '#b4532a', camisa: '#db2777', estilo: 2, acessorio: 'oculos' }
  },
  {
    id: 'backend', nome: 'Eng. Backend / API', esp: 'Engenheiro Backend / API', papel: 'codador', sala: 'core',
    desc: 'Rotas HTTP/WS seguras, regras de negócio, persistência e tratamento de erros.',
    prompt: 'Implemente APIs idempotentes, validação rigorosa de entradas, tratamento explícito de falhas e persistência consistente.',
    skills: ['seguranca-boas-praticas', 'codigo-limpo', 'diff-cirurgico'],
    visual: { pele: '#c6865c', cabelo: '#181516', camisa: '#2563eb', estilo: 0, acessorio: 'headset' }
  },
  {
    id: 'banco', nome: 'Especialista em Dados', esp: 'Especialista em Banco de Dados', papel: 'codador', sala: 'dados',
    desc: 'Modelagem de schemas, consultas rápidas, migrações seguras e integridade.',
    prompt: 'Modele esquemas coerentes, índices eficientes e consultas seguras evitando gargalos N+1 e perda de integridade.',
    skills: ['performance-fluidez', 'seguranca-boas-praticas'],
    visual: { pele: '#f1c29b', cabelo: '#3b2820', camisa: '#0d9488', estilo: 3, acessorio: 'bigode' }
  },
  {
    id: 'qa', nome: 'Caçador de Bugs & QA', esp: 'Caçador de Bugs & QA', papel: 'revisor', sala: 'qa',
    desc: 'Testa cenários extremos, valida regressões e rastreia bugs até a causa raiz.',
    prompt: 'Inspecione cada entrega em busca de casos de borda, vazamentos de estado, falhas silenciosas e regressões. Sempre aponte a causa raiz.',
    skills: ['debug-causa-raiz', 'diff-cirurgico'],
    visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#16a34a', estilo: 2, acessorio: 'oculos' }
  },
  {
    id: 'seguranca', nome: 'Auditor de Segurança', esp: 'Auditor de Segurança', papel: 'revisor', sala: 'devops',
    desc: 'Audita exposição de segredos, injeções, XSS, traversal e permissões.',
    prompt: 'Realize revisão de segurança rigorosa: bloqueie vazamento de credenciais, sanitize saídas HTML, valide paths e restrinja privilégios.',
    skills: ['seguranca-boas-praticas', 'debug-causa-raiz'],
    visual: { pele: '#e0ac82', cabelo: '#181516', camisa: '#dc2626', estilo: 1, acessorio: 'headset' }
  },
  {
    id: 'devops', nome: 'DevOps & Infraestrutura', esp: 'DevOps & Infraestrutura', papel: 'codador', sala: 'devops',
    desc: 'Automação de builds, scripts, observabilidade local, CI e resiliência.',
    prompt: 'Estruture scripts reprodutíveis, automações confiáveis, logs claros e diagnósticos rápidos de processos e portas.',
    skills: ['seguranca-boas-praticas', 'performance-fluidez'],
    visual: { pele: '#f1c29b', cabelo: '#5c3824', camisa: '#0f766e', estilo: 0, acessorio: 'headset' }
  },
  {
    id: 'prompter', nome: 'Engenheiro de Prompt', esp: 'Engenheiro de Prompt', papel: 'engenheiro-de-prompt', sala: 'prompt',
    desc: 'Refina pedidos abertos em especificações técnicas inequívocas.',
    prompt: 'Converta pedidos abertos em especificações técnicas curtas, verificáveis e sem ambiguidades. Liste explicitamente o que preservar.',
    skills: ['revisao-prompt-escopo', 'planejar-antes'],
    visual: { pele: '#e0ac82', cabelo: '#4a2e1b', camisa: '#7c3aed', estilo: 1, acessorio: 'oculos' }
  },
  {
    id: 'pm', nome: 'Product Manager', esp: 'Product Manager', papel: 'engenheiro-de-prompt', sala: 'prompt',
    desc: 'Define prioridade, critérios de aceite e fluxos centrados no usuário.',
    prompt: 'Estruture entregas orientadas ao usuário final com critérios de aceite mensuráveis, prioridades claras e escopo bem delimitado.',
    skills: ['revisao-prompt-escopo', 'ui-ux-dark'],
    visual: { pele: '#f6d2b8', cabelo: '#8c4a27', camisa: '#d97724', estilo: 2, acessorio: 'gravata' }
  },
  {
    id: 'writer', nome: 'Tech Writer & Docs', esp: 'Tech Writer & Docs', papel: 'codador', sala: 'entrega',
    desc: 'Documentação clara, changelogs, guias de uso e comentários úteis.',
    prompt: 'Escreva documentação técnica concisa, precisa e fácil de escanear, alinhada com a implementação real do código.',
    skills: ['codigo-limpo', 'diff-cirurgico'],
    visual: { pele: '#c6865c', cabelo: '#2c221e', camisa: '#0284c7', estilo: 3, acessorio: 'oculos' }
  },
  {
    id: 'perf', nome: 'Especialista em Performance', esp: 'Especialista em Performance', papel: 'codador', sala: 'core',
    desc: 'Elimina gargalos de renderização, latência, memória e loops lentos.',
    prompt: 'Meça e elimine gargalos reais de CPU, memória, renderização e I/O preservando simplicidade e legibilidade do código.',
    skills: ['performance-fluidez', 'debug-causa-raiz'],
    visual: { pele: '#f1c29b', cabelo: '#d49b38', camisa: '#ca8a04', estilo: 1, acessorio: 'nenhum' }
  }
];

let naModoAtual = 'catalogo', naPresetSelId = '', naSkillsSel = new Set(), naVisualSel = null;

function resolverSalaCompativel(salaPreferida) {
  const trab = salasAtivas().filter(s => s.tipo === 'trabalho');
  if (trab.some(s => s.id === salaPreferida)) return salaPreferida;
  return trab[0]?.id || 'core';
}

function renderizarChipsSkillsNovoAgente() {
  const box = $('na-skills-chips');
  if (!box || !rascunho) return;
  box.innerHTML = '';
  for (const s of (rascunho.skills || [])) {
    if (!s.ativa) continue;
    const bt = document.createElement('button');
    bt.type = 'button';
    const ativa = s.global || naSkillsSel.has(s.id);
    bt.className = 'ag-chip' + (ativa ? ' ativo' : '');
    bt.disabled = Boolean(s.global);
    bt.title = s.global ? 'Skill Global já aplicada automaticamente' : s.descricao;
    bt.innerHTML = `<i class="ag-chip-dot" style="background:#71717a"></i><span>${esc(s.titulo)}${s.global ? ' (Global)' : ''}</span>`;
    if (!s.global) {
      bt.onclick = () => {
        if (naSkillsSel.has(s.id)) naSkillsSel.delete(s.id);
        else naSkillsSel.add(s.id);
        renderizarChipsSkillsNovoAgente();
      };
    }
    box.append(bt);
  }
}

function aplicarPresetNoModal(preset) {
  naPresetSelId = preset.id;
  naVisualSel = structuredClone(preset.visual);
  $('na-nome').value = preset.nome;
  $('na-esp').value = preset.esp;
  $('na-papel').value = preset.papel;
  $('na-sala').value = resolverSalaCompativel(preset.sala);
  $('na-prompt').value = preset.prompt;
  naSkillsSel = new Set(preset.skills || []);
  renderizarChipsSkillsNovoAgente();
  renderizarGradePresets($('na-busca-preset')?.value || '');
}

function renderizarGradePresets(filtro = '') {
  const grid = $('na-preset-grid');
  if (!grid) return;
  const q = filtro.toLowerCase().trim();
  const lista = PRESETS_ESPECIALIZACOES.filter(p => !q || `${p.nome} ${p.esp} ${p.desc}`.toLowerCase().includes(q));
  grid.innerHTML = '';
  for (const p of lista) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-card' + (naPresetSelId === p.id ? ' ativo' : '');
    b.innerHTML = `
      <div class="preset-card-head">
        <img src="${gerarRetratoDataURL('pre_' + p.id, p.visual)}" alt="">
        <b>${esc(p.esp)}</b>
      </div>
      <small>${esc(p.desc)}</small>
    `;
    b.onclick = () => aplicarPresetNoModal(p);
    grid.append(b);
  }
}

function sugerirEspecializacaoPorTexto(texto) {
  const t = texto.toLowerCase();
  const regras = [
    { re: /ui|ux|css|anima|responsiv|design|tela|layout|front|visual/, preset: 'frontend', motivo: 'Foco visual, layout responsivo e interações fluidas.' },
    { re: /segur|auth|jwt|xss|vulnerab|cripto|permiss/, preset: 'seguranca', motivo: 'Foco em defesa, autenticação e auditoria de vulnerabilidades.' },
    { re: /bug|test|qa|qualidade|regress|debug|erro/, preset: 'qa', motivo: 'Foco em depuração na causa raiz e prevenção de regressões.' },
    { re: /banco|sql|schema|dados|migra|query|db/, preset: 'banco', motivo: 'Foco em modelagem de dados e consultas eficientes.' },
    { re: /perf|lent|otimiz|fps|cache|mem[oó]ria|veloc/, preset: 'perf', motivo: 'Foco em desempenho, fluidez e eliminação de gargalos.' },
    { re: /devops|ci|cd|deploy|docker|infra|porta|log/, preset: 'devops', motivo: 'Foco em automação, infraestrutura e observabilidade.' },
    { re: /doc|readme|manual|guia|escrev|changelog/, preset: 'writer', motivo: 'Foco em documentação técnica clara e precisa.' },
    { re: /produt|requisit|escopo|hist[oó]ria|roadmap|priorid/, preset: 'pm', motivo: 'Foco em produto, escopo e critérios de aceite.' },
    { re: /prompt|especif|orquestr/, preset: 'prompter', motivo: 'Foco em engenharia de prompt e redução de ambiguidade.' },
    { re: /arquitet|modular|refactor|escala|sistema/, preset: 'arquiteto', motivo: 'Foco em arquitetura modular e decisões sustentáveis.' }
  ];
  const m = regras.find(r => r.re.test(t));
  const base = PRESETS_ESPECIALIZACOES.find(p => p.id === (m?.preset || 'backend')) || PRESETS_ESPECIALIZACOES[0];
  return {
    ...structuredClone(base),
    prompt: `${base.prompt}\nObjetivo específico solicitado: ${texto.trim()}`,
    motivo: m ? m.motivo : 'Perfil de engenharia geral adaptado ao objetivo descrito.'
  };
}

function detectarLacunaEquipeAtual() {
  const atual = rascunho?.agentes || [];
  const txtEquipe = atual.map(a => `${a.nome} ${a.especializacao || ''} ${a.papel} ${a.sala}`).join(' ').toLowerCase();
  const candidatos = [
    { teste: () => !atual.some(a => a.papel === 'revisor'), preset: 'qa', motivo: 'Este edifício ainda não possui um Revisor / QA dedicado para validar entregas antes de concluir.' },
    { teste: () => !/segur|audit|sec/.test(txtEquipe), preset: 'seguranca', motivo: 'A equipe atual não tem um Auditor de Segurança focado em validação de entradas, permissões e segredos.' },
    { teste: () => !/front|ui|ux|design/.test(txtEquipe), preset: 'frontend', motivo: 'Falta um Engenheiro Frontend / UI dedicado para acabamento visual, contraste e responsividade.' },
    { teste: () => !atual.some(a => a.papel === 'engenheiro-de-prompt'), preset: 'prompter', motivo: 'Sem um Engenheiro de Prompt, pedidos abertos chegam sem especificação refinada aos desenvolvedores.' },
    { teste: () => !/perf|otimiz/.test(txtEquipe), preset: 'perf', motivo: 'A equipe já cobre entrega base — um Especialista em Performance elimina gargalos e garante fluidez.' },
    { teste: () => !/arquitet/.test(txtEquipe), preset: 'arquiteto', motivo: 'Um Arquiteto de Software ajuda a manter contratos limpos e evitar acoplamento entre módulos.' },
    { teste: () => !/doc|writer/.test(txtEquipe), preset: 'writer', motivo: 'Um Tech Writer mantém documentação, README e guias sempre alinhados ao código entregue.' }
  ];
  const achado = candidatos.find(c => c.teste()) || candidatos[4];
  const base = PRESETS_ESPECIALIZACOES.find(p => p.id === achado.preset) || PRESETS_ESPECIALIZACOES[0];
  return { ...structuredClone(base), motivo: achado.motivo };
}

function alternarModoModalNovoAgente(modo) {
  naModoAtual = modo;
  $('na-modo-tabs')?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('ativo', b.dataset.modo === modo));
  if ($('na-sec-catalogo')) $('na-sec-catalogo').style.display = modo === 'catalogo' ? 'flex' : 'none';
  if ($('na-sec-auto')) $('na-sec-auto').style.display = modo === 'auto' ? 'flex' : 'none';
  if (modo === 'custom') {
    naPresetSelId = '';
    $('na-esp').focus();
  }
}

function abrirModalNovoAgente() {
  if (!rascunho) inicializarRascunhoConfig();
  const p = projetoAtivo();
  if ($('na-predio-badge')) $('na-predio-badge').textContent = p?.nome || 'Edifício atual';

  const selSala = $('na-sala'), selConta = $('na-conta');
  if (selSala) {
    selSala.innerHTML = salasAtivas().filter(s => s.tipo === 'trabalho')
      .map(s => `<option value="${esc(s.id)}">${esc(s.nome)}</option>`).join('');
  }
  if (selConta) {
    selConta.innerHTML = rascunho.contas
      .map(c => `<option value="${esc(c.id)}">${esc(c.id)} — ${esc(c.nome)} (${esc((c.adapter || 'cli').toUpperCase())})</option>`).join('');
  }
  if ($('na-busca-preset')) $('na-busca-preset').value = '';
  if ($('na-auto-objetivo')) $('na-auto-objetivo').value = '';
  if ($('na-auto-banner')) $('na-auto-banner').style.display = 'none';

  alternarModoModalNovoAgente('catalogo');
  aplicarPresetNoModal(PRESETS_ESPECIALIZACOES[0]);
  $('modal-novo-agente').style.display = 'grid';
}

$('btn-novo-agente').onclick = abrirModalNovoAgente;
$('na-modo-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (b) alternarModoModalNovoAgente(b.dataset.modo);
});
$('na-busca-preset')?.addEventListener('input', e => renderizarGradePresets(e.target.value));

$('btn-na-gerar-auto')?.addEventListener('click', () => {
  const txt = $('na-auto-objetivo')?.value.trim() || '';
  if (!txt) { $('na-auto-objetivo')?.focus(); return; }
  const sug = sugerirEspecializacaoPorTexto(txt);
  aplicarPresetNoModal(sug);
  const ban = $('na-auto-banner');
  if (ban) {
    ban.style.display = 'block';
    ban.textContent = `Sugestão gerada: ${sug.esp} — ${sug.motivo} Revise os campos abaixo se quiser personalizar.`;
  }
});

$('btn-na-sugerir-lacuna')?.addEventListener('click', () => {
  const sug = detectarLacunaEquipeAtual();
  aplicarPresetNoModal(sug);
  const ban = $('na-auto-banner');
  if (ban) {
    ban.style.display = 'block';
    ban.textContent = `Lacuna detectada na equipe de ${projetoAtivo()?.nome || 'edifício'}: ${sug.motivo}`;
  }
});

$('btn-na-confirmar')?.addEventListener('click', () => {
  if (!rascunho) return;
  const p = projetoAtivo();
  const nome = $('na-nome')?.value.trim() || 'Novo Especialista';
  const esp = $('na-esp')?.value.trim() || '';
  const papel = $('na-papel')?.value || 'codador';
  const sala = $('na-sala')?.value || resolverSalaCompativel('core');
  const conta = $('na-conta')?.value || rascunho.contas[0]?.id || 'A';
  const promptSistema = $('na-prompt')?.value.trim() || 'Escreva código limpo, seguro e aderente à arquitetura do projeto.';
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const visual = naVisualSel ? structuredClone(naVisualSel) : {
    pele: pick(PALETAS_PIXEL.pele), cabelo: pick(PALETAS_PIXEL.cabelo),
    camisa: pick(PALETAS_PIXEL.camisa), estilo: Math.floor(Math.random() * 4), acessorio: 'headset'
  };

  rascunho.agentes.push({
    id: `${p?.id || 'p'}_ag_${Math.random().toString(36).slice(2, 6)}`,
    nome,
    papel,
    especializacao: esp,
    sala,
    conta,
    adapter: '',
    modelo: '',
    limite: 0,
    resetMin: 5,
    modoLimite: 'herdar',
    descansoAutoRateLimit: true,
    promptSistema,
    skills: [...naSkillsSel],
    visual
  });
  agEditIdx = rascunho.agentes.length - 1;
  $('modal-novo-agente').style.display = 'none';
  renderizarConfigAgentes();
  marcarAlteracaoConfig();
});

// =========================================================================
// SISTEMA NATIVO DE SKILLS PARA VIBE CODING (BIBLIOTECA + CRUD + AGENTE)
// =========================================================================
let skillFiltroCat = 'todas', skillEditId = null;

function renderizarBibliotecaSkills() {
  const grid = $('skills-lib-grid'), chipsBox = $('skills-cat-chips');
  if (!grid || !rascunho) return;
  const lista = (rascunho.skills ||= []);
  const cats = ['todas', 'globais', ...new Set(lista.map(s => s.categoria).filter(Boolean))];

  if (chipsBox) {
    chipsBox.innerHTML = '';
    for (const c of cats) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ag-chip' + (skillFiltroCat === c ? ' ativo' : '');
      b.textContent = c === 'todas' ? 'Todas' : (c === 'globais' ? 'Globais' : c);
      b.onclick = () => { skillFiltroCat = c; renderizarBibliotecaSkills(); };
      chipsBox.append(b);
    }
  }

  const q = ($('inp-busca-skills')?.value || '').toLowerCase().trim();
  const filtradas = lista.filter(s => {
    if (skillFiltroCat === 'globais' && !s.global) return false;
    if (!['todas', 'globais'].includes(skillFiltroCat) && s.categoria !== skillFiltroCat) return false;
    if (q && !`${s.titulo} ${s.categoria} ${s.descricao} ${s.conteudo}`.toLowerCase().includes(q)) return false;
    return true;
  });

  grid.innerHTML = '';
  if (!filtradas.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;padding:24px;text-align:center;color:var(--cfg-muted);font-size:12.5px">Nenhuma skill corresponde ao filtro atual.</div>';
    return;
  }

  for (const s of filtradas) {
    const card = document.createElement('div');
    card.className = 'skill-card' + (s.ativa ? '' : ' inativa');
    card.innerHTML = `
      <div class="skill-card-head">
        <div class="skill-card-title">
          <span style="color:#a1a1aa;display:inline-flex;flex-shrink:0">${icone('book', 13)}</span>
          <span>${esc(s.titulo)}</span>
        </div>
        <label class="pill-switch" title="${s.ativa ? 'Desativar skill' : 'Ativar skill'}"><input type="checkbox" data-sk-ativa ${s.ativa ? 'checked' : ''}><i></i></label>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <span class="badge-beta">${esc(s.categoria)}</span>
        <button type="button" class="skill-global-btn ${s.global ? 'ativo' : ''}" data-sk-global title="Alternar injeção global em todos os agentes">
          ${s.global ? icone('check', 11) : ''} Global do Projeto
        </button>
      </div>
      <p class="skill-card-desc">${esc(s.descricao)}</p>
      <div class="skill-card-foot">
        <span class="mono" style="font-size:10.5px;color:var(--cfg-muted)">~${Math.ceil((s.conteudo || '').length / 4)} tok</span>
        <div style="display:flex;gap:5px">
          <button class="cfg-btn" type="button" data-sk-edit style="padding:3px 8px;font-size:11px">Editar</button>
          <button class="cfg-btn" type="button" data-sk-dup style="padding:3px 8px;font-size:11px" title="Duplicar">${icone('copy', 11)}</button>
          <button class="cfg-btn ghost-danger" type="button" data-sk-del style="padding:3px 7px;font-size:11px" title="Excluir">${icone('trash', 11)}</button>
        </div>
      </div>
    `;
    card.querySelector('[data-sk-ativa]').onchange = e => {
      s.ativa = e.target.checked;
      renderizarBibliotecaSkills();
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
    card.querySelector('[data-sk-global]').onclick = () => {
      s.global = !s.global;
      renderizarBibliotecaSkills();
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
    card.querySelector('[data-sk-edit]').onclick = () => abrirModalEditorSkill(s);
    card.querySelector('[data-sk-dup]').onclick = () => {
      const copia = structuredClone(s);
      copia.id = 'sk_' + Math.random().toString(36).slice(2, 7);
      copia.titulo = `${s.titulo} (Cópia)`;
      copia.nativa = false;
      lista.push(copia);
      renderizarBibliotecaSkills();
      marcarAlteracaoConfig();
    };
    card.querySelector('[data-sk-del]').onclick = async () => {
      if (rascunho.confirmacoes?.excluirAgenteOuConta !== false) {
        if (!(await pedirConfirmacao('Excluir Skill', `Deseja excluir a skill "${s.titulo}"?`))) return;
      }
      const idx = lista.findIndex(x => x.id === s.id);
      if (idx >= 0) lista.splice(idx, 1);
      rascunho.agentes.forEach(agItem => { if (Array.isArray(agItem.skills)) agItem.skills = agItem.skills.filter(id => id !== s.id); });
      renderizarBibliotecaSkills();
      renderizarConfigAgentes();
      marcarAlteracaoConfig();
    };
    grid.append(card);
  }
}

function abrirModalEditorSkill(skill = null) {
  skillEditId = skill ? skill.id : null;
  $('sk-modal-title').innerHTML = `${icone('book', 16)} ${skill ? 'Editar Skill' : 'Nova Skill de Vibe Coding'}`;
  $('sk-ed-titulo').value = skill?.titulo || '';
  const selCat = $('sk-ed-cat');
  const catVal = skill?.categoria || 'Fluxo';
  if (selCat && ![...selCat.options].some(o => o.value === catVal)) {
    const op = document.createElement('option');
    op.value = catVal;
    op.textContent = catVal;
    selCat.append(op);
  }
  if (selCat) selCat.value = catVal;
  $('sk-ed-desc').value = skill?.descricao || '';
  $('sk-ed-global').checked = Boolean(skill?.global);
  $('sk-ed-conteudo').value = skill?.conteudo || '';
  $('modal-skill-editor').style.display = 'grid';
  $('sk-ed-titulo').focus();
}

$('btn-nova-skill')?.addEventListener('click', () => abrirModalEditorSkill(null));
$('inp-busca-skills')?.addEventListener('input', () => renderizarBibliotecaSkills());
$('btn-sk-ed-salvar')?.addEventListener('click', () => {
  if (!rascunho) return;
  const lista = (rascunho.skills ||= []);
  const titulo = $('sk-ed-titulo').value.trim();
  if (!titulo) { $('sk-ed-titulo').focus(); return; }
  const dados = {
    titulo,
    categoria: $('sk-ed-cat')?.value?.trim() || 'Geral',
    descricao: $('sk-ed-desc').value.trim() || 'Instrução personalizada para agentes.',
    cor: '#71717a',
    global: $('sk-ed-global').checked,
    conteudo: $('sk-ed-conteudo').value.trim()
  };
  if (skillEditId) {
    const alvo = lista.find(x => x.id === skillEditId);
    if (alvo) Object.assign(alvo, dados);
  } else {
    lista.push({ id: 'sk_' + Math.random().toString(36).slice(2, 7), ...dados, ativa: true, nativa: false });
  }
  $('modal-skill-editor').style.display = 'none';
  renderizarBibliotecaSkills();
  renderizarConfigAgentes();
  marcarAlteracaoConfig();
});

function abrirModalSkillsDoAgente(a) {
  const list = $('ag-sk-picker-list');
  if (!list || !rascunho) return;
  $('ag-sk-modal-title').innerHTML = `${icone('book', 16)} Skills acopladas · ${esc(a.nome)}`;
  a.skills = Array.isArray(a.skills) ? a.skills : [];
  list.innerHTML = '';
  for (const s of (rascunho.skills || [])) {
    if (!s.ativa) continue;
    const row = document.createElement('div');
    row.className = 'skill-picker-row';
    const marcada = s.global || a.skills.includes(s.id);
    row.innerHTML = `
      <div style="min-width:0">
        <div style="display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:#fafafa">
          <i class="ag-chip-dot" style="background:#71717a"></i>
          <span>${esc(s.titulo)}</span>
          <span class="badge-beta">${esc(s.categoria)}</span>
          ${s.global ? '<span class="st-tag ok" style="font-size:10px">Global</span>' : ''}
        </div>
        <div style="font-size:11px;color:var(--cfg-sub);margin-top:2px">${esc(s.descricao)}</div>
      </div>
      <label class="pill-switch"><input type="checkbox" ${marcada ? 'checked' : ''} ${s.global ? 'disabled' : ''}><i></i></label>
    `;
    const chk = row.querySelector('input');
    if (!s.global) {
      chk.onchange = () => {
        if (chk.checked) { if (!a.skills.includes(s.id)) a.skills.push(s.id); }
        else a.skills = a.skills.filter(id => id !== s.id);
        renderizarConfigAgentes();
        marcarAlteracaoConfig();
      };
    }
    list.append(row);
  }
  $('modal-ag-skills').style.display = 'grid';
}

function renderizarPipelineOrquestracao() {
  const bar = $('orq-pipeline-diagram');
  if (!bar || !rascunho) return;
  const o = rascunho.orquestracao || {}, fl = rascunho.fluxos || {};
  const etapas = [
    { nome: 'Prompt', ativa: o.usarPrompter !== false },
    { nome: 'Aprovação', ativa: Boolean(o.revisaoPadrao) },
    { nome: 'Codificação', ativa: true },
    { nome: 'QA', ativa: o.usarQA !== false },
    { nome: 'Validação', ativa: Boolean(fl.verificacaoPosEntrega) }
  ];
  bar.innerHTML = etapas.map((et, i) =>
    `${i > 0 ? '<span class="orq-pipe-arrow">→</span>' : ''}<span class="orq-pipe-step ${et.ativa ? '' : 'off'}"><i class="ag-chip-dot" style="background:${et.ativa ? '#e4e4e7' : '#52525b'}"></i>${et.nome}</span>`
  ).join('');
}

['orq-prompter', 'orq-revisao', 'orq-qa', 'flx-verif'].forEach(id => {
  $(id)?.addEventListener('change', () => { coletarCamposFixosNoRascunho(); renderizarPipelineOrquestracao(); });
});

function renderizarRegrasRoteamento() {
  const grp = $('orq-regras-lista');
  if (!grp || !rascunho) return;
  grp.innerHTML = '';
  const modoRegex = Boolean($('orq-modo-regex')?.checked);
  const regras = rascunho.orquestracao.regrasRoteamento || (rascunho.orquestracao.regrasRoteamento = []);
  const nomesSala = { frontend: 'Frontend / UI', dados: 'Dados / API', devops: 'Infra / Sec', entrega: 'Releases', core: 'Engenharia Core' };
  const todasSalas = ['frontend', 'dados', 'devops', 'entrega', 'core'];

  regras.forEach((reg, idx) => {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    const opts = todasSalas.map(sid => `<option value="${sid}" ${reg.sala === sid ? 'selected' : ''}>${nomesSala[sid] || sid}</option>`).join('');

    if (modoRegex) {
      r.innerHTML = `
        <div style="display:flex;gap:10px;flex:1;align-items:center;flex-wrap:wrap">
          <select class="cfg-select" data-rk="sala" style="width:165px">${opts}</select>
          <input class="cfg-input mono-in" data-rk="palavras" style="flex:1;min-width:180px" value="${esc(reg.palavras || '')}">
        </div>
        <div class="cfg-row-ctrl"><button class="cfg-btn ghost-danger" type="button" data-del-regra>${icone('trash', 13)}</button></div>
      `;
      r.querySelector('[data-rk="palavras"]').onchange = e => { reg.palavras = e.target.value; marcarAlteracaoConfig(); };
    } else {
      const chips = String(reg.palavras || '').split('|').map(s => s.trim()).filter(Boolean);
      r.innerHTML = `
        <div style="display:flex;gap:10px;flex:1;align-items:center;flex-wrap:wrap">
          <select class="cfg-select" data-rk="sala" style="width:165px">${opts}</select>
          <div class="kw-chips-box" data-kw-box>
            ${chips.map((kw, ki) => `<span class="skill-chip" style="padding:2px 7px;font-size:11px"><span>${esc(kw)}</span><button type="button" data-rm-kw="${ki}">${icone('close', 10)}</button></span>`).join('')}
            <input type="text" data-add-kw placeholder="+ palavra-chave (Enter)">
          </div>
        </div>
        <div class="cfg-row-ctrl"><button class="cfg-btn ghost-danger" type="button" data-del-regra>${icone('trash', 13)}</button></div>
      `;
      r.querySelectorAll('[data-rm-kw]').forEach(btn => {
        btn.onclick = () => {
          chips.splice(Number(btn.dataset.rmKw), 1);
          reg.palavras = chips.join('|');
          renderizarRegrasRoteamento();
          marcarAlteracaoConfig();
        };
      });
      const inpKw = r.querySelector('[data-add-kw]');
      inpKw.onkeydown = e => {
        if (e.key !== 'Enter' && e.key !== ',') return;
        e.preventDefault();
        const v = inpKw.value.trim().replace(/[|,]/g, '');
        if (!v) return;
        if (!chips.includes(v)) chips.push(v);
        reg.palavras = chips.join('|');
        renderizarRegrasRoteamento();
        marcarAlteracaoConfig();
      };
    }

    r.querySelector('[data-rk="sala"]').onchange = e => { reg.sala = e.target.value; marcarAlteracaoConfig(); };
    r.querySelector('[data-del-regra]').onclick = () => { regras.splice(idx, 1); renderizarRegrasRoteamento(); marcarAlteracaoConfig(); };
    grp.append(r);
  });
}
$('orq-modo-regex')?.addEventListener('change', renderizarRegrasRoteamento);
$('btn-nova-regra').onclick = () => {
  (rascunho.orquestracao.regrasRoteamento ||= []).push({ sala: 'core', palavras: 'algoritmo|servico' });
  renderizarRegrasRoteamento(); marcarAlteracaoConfig();
};

function renderizarSkillsDetectadas() {
  const grp = $('skills-detectadas-group');
  if (!grp) return;
  grp.innerHTML = '';
  for (const it of (projetoAtivo()?.instrucoesDetectadas || [])) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title mono">${esc(it.arquivo)}</div>
        <div class="cfg-row-desc">${it.existe ? `${it.bytes} bytes em ${projetoAtivo()?.pasta}` : 'Ausente neste edifício'}</div>
      </div>
      <div class="cfg-row-ctrl">
        ${it.existe ? `<button class="cfg-btn" type="button">Inspecionar</button>` : ''}
        <span class="st-tag ${it.existe ? 'ok' : ''}"><i class="st-dot"></i> ${it.existe ? 'Ativo' : 'Ausente'}</span>
      </div>
    `;
    const btn = r.querySelector('button');
    if (btn) btn.onclick = () => {
      enviar({ t: 'lerArquivo', projetoId: projetoAtivoId, caminho: it.arquivo });
      $('modal-arqs').style.display = 'grid';
    };
    grp.append(r);
  }
}
$('btn-criar-agentesmd').onclick = () => enviar({ t: 'criarAgentesMd', projetoId: projetoAtivoId });

function renderizarMarkdownSeguro(md) {
  let s = esc(String(md || ''));
  // Blocos de código cercados ```
  s = s.replace(/```[\w-]*\n([\s\S]*?)```/g, (_, code) => `<pre><code>${code}</code></pre>`);
  // Inline code
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // Headings
  s = s.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  s = s.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  s = s.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  // Bold
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Lists & paragraphs
  const linhas = s.split('\n');
  let out = '', emLista = false;
  for (const l of linhas) {
    if (/^\s*[-*] /.test(l)) {
      if (!emLista) { out += '<ul>'; emLista = true; }
      out += `<li>${l.replace(/^\s*[-*] /, '')}</li>`;
    } else {
      if (emLista) { out += '</ul>'; emLista = false; }
      if (/^<(h[1-3]|pre)/.test(l) || !l.trim()) out += l + '\n';
      else out += `<p>${l}</p>`;
    }
  }
  if (emLista) out += '</ul>';
  return out || '<p style="color:var(--cfg-muted)">(vazio)</p>';
}

let entregaSelChave = '';

function renderizarArtefatosPills(itensBusca = null) {
  const cont = $('cfg-artefatos-pills');
  if (!cont) return;
  cont.innerHTML = '';
  const q = ($('inp-busca-sessoes')?.value || '').toLowerCase().trim();
  const p = projetoAtivo();

  const lista = [];
  if (Array.isArray(itensBusca)) {
    for (const r of itensBusca) {
      lista.push({
        chave: `${r.origem}:${r.projetoId}:${r.titulo}`,
        tipo: r.origem,
        titulo: r.titulo,
        sub: `${r.projetoNome} · ${r.trecho}`,
        onClick: () => {
          if (r.origem === 'Artefato') enviar({ t: 'lerArtefato', projetoId: r.projetoId, nome: r.titulo });
          else {
            if ($('cfg-viewer-path')) $('cfg-viewer-path').textContent = `${r.projetoNome} · ${r.titulo}`;
            if ($('cfg-viewer-md')) $('cfg-viewer-md').innerHTML = renderizarMarkdownSeguro(`### ${r.titulo}\n\n${r.trecho}`);
          }
        }
      });
    }
  } else {
    (p?.artefatosRecentes || []).forEach(art => {
      if (q && !art.nome.toLowerCase().includes(q)) return;
      lista.push({
        chave: `art:${art.nome}`,
        tipo: 'Artefato',
        titulo: art.nome,
        sub: `${p?.nome || ''} · entrega salva`,
        onClick: () => enviar({ t: 'lerArtefato', projetoId: projetoAtivoId, nome: art.nome })
      });
    });
    (p?.arquivos || []).forEach(arq => {
      if (q && !arq.toLowerCase().includes(q)) return;
      lista.push({
        chave: `arq:${arq}`,
        tipo: 'Arquivo',
        titulo: arq,
        sub: `${p?.pasta || ''}`,
        onClick: () => enviar({ t: 'lerArquivo', projetoId: projetoAtivoId, caminho: arq })
      });
    });
    (p?.logs || []).slice(-15).reverse().forEach((l, li) => {
      if (q && !`${l.nome} ${l.msg}`.toLowerCase().includes(q)) return;
      lista.push({
        chave: `log:${li}:${l.h}`,
        tipo: 'Log',
        titulo: `${l.nome || 'Sistema'} · ${l.h || ''}`,
        sub: l.msg || '',
        onClick: () => {
          if ($('cfg-viewer-path')) $('cfg-viewer-path').textContent = `${p?.nome || ''} · Log ${l.h || ''}`;
          if ($('cfg-viewer-md')) $('cfg-viewer-md').innerHTML = renderizarMarkdownSeguro(`### ${l.nome || 'Sistema'} (${l.salaNome || 'Cidade'})\n\n${l.msg || ''}`);
        }
      });
    });
  }

  if (!lista.length) {
    cont.innerHTML = `<div style="padding:18px 10px;color:var(--cfg-muted);font-size:12px">Nenhuma entrega, arquivo ou log encontrado.</div>`;
    return;
  }

  for (const it of lista) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ent-item' + (entregaSelChave === it.chave ? ' ativo' : '');
    b.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <b>${esc(it.titulo)}</b>
        <span class="badge-beta">${esc(it.tipo)}</span>
      </div>
      <small>${esc(it.sub)}</small>
    `;
    b.onclick = () => {
      entregaSelChave = it.chave;
      cont.querySelectorAll('.ent-item').forEach(x => x.classList.remove('ativo'));
      b.classList.add('ativo');
      it.onClick();
    };
    cont.append(b);
  }
}

$('inp-busca-sessoes')?.addEventListener('input', () => renderizarArtefatosPills());

function renderizarGitStatusEWorktrees() {
  const p = projetoAtivo();
  if (!p) {
    if ($('git-status-badge')) {
      $('git-status-badge').className = 'st-tag';
      $('git-status-badge').textContent = 'Sem projeto';
    }
    if ($('git-branch-badge')) $('git-branch-badge').style.display = 'none';
    if ($('git-status-desc')) $('git-status-desc').textContent = 'Funde um projeto local primeiro para gerenciar checkpoints Git.';
    if ($('btn-git-init')) $('btn-git-init').style.display = 'none';
    if ($('btn-git-reverter')) $('btn-git-reverter').disabled = true;
    if ($('btn-git-refresh')) $('btn-git-refresh').disabled = true;
    if ($('git-commits-list')) $('git-commits-list').innerHTML = '<div class="cfg-row"><div class="cfg-row-desc">Nenhum projeto vinculado ainda.</div></div>';
    if ($('git-worktrees-group')) $('git-worktrees-group').innerHTML = '<div class="cfg-row"><div class="cfg-row-desc">Nenhuma worktree ativa.</div></div>';
    return;
  }
  if ($('btn-git-refresh')) $('btn-git-refresh').disabled = false;
  const gi = p.gitInfo || { inicializado: Boolean(p.gitInicializado), branch: '', alterados: [], commits: [] };
  const gitOk = Boolean(gi.inicializado);
  if ($('git-status-badge')) {
    $('git-status-badge').className = 'st-tag ' + (gitOk ? 'ok' : 'warn');
    $('git-status-badge').textContent = gitOk ? `${gi.alterados.length} alterado(s)` : 'Sem .git';
  }
  if ($('git-branch-badge')) {
    $('git-branch-badge').style.display = gitOk ? 'inline-flex' : 'none';
    $('git-branch-badge').textContent = gi.branch || 'main';
  }
  if ($('git-status-desc')) {
    $('git-status-desc').textContent = gitOk
      ? `${p.nome} (${p.pasta}) · ${gi.alterados.length ? gi.alterados.slice(0, 3).join(', ') : 'Árvore de trabalho limpa'}`
      : `${p.nome} (${p.pasta}) · Nenhum repositório Git inicializado`;
  }
  if ($('btn-git-init')) $('btn-git-init').style.display = gitOk ? 'none' : 'inline-flex';
  if ($('btn-git-reverter')) $('btn-git-reverter').disabled = !gitOk || (gi.commits || []).length < 2;

  const listCommits = $('git-commits-list');
  if (listCommits) {
    const commits = gi.commits || [];
    listCommits.innerHTML = commits.length
      ? commits.map((c, i) => `
        <div class="git-commit-row">
          <div style="display:flex;align-items:center;gap:9px;min-width:0">
            <code class="mono" style="color:${i === 0 ? '#34d399' : 'var(--cfg-sub)'}">${esc(c.hash)}</code>
            <span style="color:var(--cfg-tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.msg)}</span>
            ${i === 0 ? '<span class="badge-beta">HEAD</span>' : ''}
          </div>
          <span style="color:var(--cfg-muted);font-size:11px;white-space:nowrap">${esc(c.tempo)}</span>
        </div>`).join('')
      : '<div class="cfg-row"><div class="cfg-row-desc">Nenhum checkpoint commitado neste edifício ainda.</div></div>';
  }

  const grp = $('git-worktrees-group');
  if (grp) grp.innerHTML = `<div class="cfg-row"><div class="cfg-row-info"><div class="cfg-row-desc">${(p?.worktrees || []).length ? `${p.worktrees.length} worktree(s) ativa(s)` : 'Nenhuma worktree extra ativa.'}</div></div></div>`;
}

$('btn-git-refresh')?.addEventListener('click', () => enviar({ t: 'atualizarGit', projetoId: projetoAtivoId }));
$('btn-git-reverter')?.addEventListener('click', async () => {
  const p = projetoAtivo();
  const head = p?.gitInfo?.commits?.[0];
  const ok = await pedirConfirmacao(
    'Reverter último checkpoint',
    `Deseja reverter o commit ${head?.hash || 'HEAD'} ("${head?.msg || ''}") em "${p?.nome || ''}"? Esta ação executa git reset --hard HEAD~1.`
  );
  if (ok) enviar({ t: 'reverterCheckpoint', projetoId: projetoAtivoId });
});

function renderizarSegurancaPadroes() {
  const box = $('seg-padroes-chips');
  if (!box || !rascunho) return;
  const lista = ((rascunho.seguranca ||= {}).padroesBloqueados ||= ['rm -rf /', 'git push --force', 'drop database']);
  box.innerHTML = '';
  lista.forEach((pad, idx) => {
    const sp = document.createElement('span');
    sp.className = 'skill-chip mono';
    sp.innerHTML = `<span>${esc(pad)}</span><button type="button" title="Remover padrão">${icone('close', 11)}</button>`;
    sp.querySelector('button').onclick = () => {
      lista.splice(idx, 1);
      renderizarSegurancaPadroes();
      marcarAlteracaoConfig();
    };
    box.append(sp);
  });
}

$('btn-seg-add-padrao')?.addEventListener('click', () => {
  const inp = $('seg-novo-padrao');
  const val = inp?.value.trim();
  if (!val || !rascunho) return;
  const lista = ((rascunho.seguranca ||= {}).padroesBloqueados ||= []);
  if (!lista.includes(val)) lista.push(val);
  inp.value = '';
  renderizarSegurancaPadroes();
  marcarAlteracaoConfig();
});
$('seg-novo-padrao')?.addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-seg-add-padrao')?.click(); });
$('btn-git-init').onclick = () => enviar({ t: 'gitInit', projetoId: projetoAtivoId });

$('btn-reset-energia').onclick = async () => {
  if (configServidor.confirmacoes?.resetarEnergiaGlobal) {
    if (!(await pedirConfirmacao('Restaurar energia', 'Restaurar 100% de energia em todos os edifícios?'))) return;
  }
  enviar({ t: 'resetarContadores' });
  atualizarIndicadorSave('Energia restaurada em toda a cidade', 'salvo');
};

$('btn-limpar-estado').onclick = async () => {
  if (configServidor.confirmacoes?.limparEstadoProjeto !== false) {
    if (!(await pedirConfirmacao('Limpar estado.md', `Apagar memória acumulada de ${projetoAtivo()?.nome || 'projeto'}?`))) return;
  }
  enviar({ t: 'limparEstadoProjeto', projetoId: projetoAtivoId });
  atualizarIndicadorSave('estado.md reiniciado', 'salvo');
};

function sincronizarJsonBruto() {}
function baixarJson(dados, nome) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

$('btn-export-json')?.addEventListener('click', async () => {
  try {
    const res = await fetchApi('/api/backup/export');
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || `HTTP ${res.status}`);
    baixarJson(dados, 'ayllu-backup.json');
  } catch (err) {
    atualizarIndicadorSave('Erro ao exportar backup: ' + err.message, 'erro');
  }
});
$('btn-export-diagnostics')?.addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const res = await fetchApi('/api/diagnostics/export');
    const dados = await res.json();
    if (!res.ok || !dados.ok) throw new Error(dados.erro || `HTTP ${res.status}`);
    baixarJson(dados, `ayllu-diagnostico-${dados.exportedAt.slice(0, 10)}.json`);
  } catch (err) {
    atualizarIndicadorSave('Erro ao exportar diagnóstico: ' + err.message, 'erro');
  } finally {
    btn.disabled = false;
  }
});
$('inp-import-json')?.addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const texto = await f.text();
    JSON.parse(texto);
    const res = await fetchApi('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: texto
    });
    const dados = await res.json().catch(() => ({}));
    if (!res.ok || !dados.ok) throw new Error(dados.erro || `HTTP ${res.status}`);
    rascunho = null;
    if ($('aba-config')?.classList.contains('aberta')) {
      inicializarRascunhoConfig();
      renderizarTudoConfig();
    }
    atualizarIndicadorSave('Backup importado com sucesso', 'salvo');
  } catch (err) {
    atualizarIndicadorSave('Erro JSON: ' + err.message, 'erro');
  } finally {
    e.target.value = '';
  }
});

// =========================================================================
// MÓDULOS v0.6.0: PROJETOS, COMANDOS RÁPIDOS, APARÊNCIA, NOTIFICAÇÕES,
// ATALHOS, ESTATÍSTICAS, BUSCA DE SESSÕES, MOBILE BETA & POPOVERS STATUSBAR
// =========================================================================
const CORES_PROJETO = ['#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#ef4444', '#14b8a6', '#eab308'];

function atualizarSegmentedUI(id, valor) {
  const el = $(id);
  if (!el) return;
  el.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('ativo', b.dataset.val === valor));
}

$('seg-manter-ativo')?.addEventListener('click', e => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  const val = btn.dataset.val;
  atualizarSegmentedUI('seg-manter-ativo', val);
  atualizarSegmentedUI('seg-ag-keepawake', val);
  if (rascunho) { (rascunho.sistema ||= {}).manterAtivo = val; marcarAlteracaoConfig(); }
  enviar({ t: 'definirManterAtivo', valor: val });
});

$('seg-mobile-modo')?.addEventListener('click', e => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  const val = btn.dataset.val;
  atualizarSegmentedUI('seg-mobile-modo', val);
  if (rascunho) { (rascunho.sistema ||= {}).mobileModo = val; marcarAlteracaoConfig(); }
  renderizarMobileBeta();
});

function aplicarAparenciaGlobal() {
  const ap = (rascunho?.aparencia) || configServidor.aparencia || {};
  const px = Math.min(18, Math.max(10, Number(ap.tamanhoFonteLog ?? 12)));
  document.documentElement.style.setProperty('--log-font-size', `${px}px`);
  if ($('log')) $('log').style.fontSize = `${px}px`;
  if ($('apr-preview-code')) $('apr-preview-code').style.fontSize = `${px}px`;

  const vis = (id, sepId, show) => {
    if ($(id)) $(id).style.display = show === false ? 'none' : '';
    if (sepId && $(sepId)) $(sepId).style.display = show === false ? 'none' : '';
  };
  vis('sb-btn-uso', 'sb-sep-uso', ap.mostrarUsoBarra);
  vis('sb-btn-manter', 'sb-sep-manter', ap.mostrarPortasBarra);
  vis('sb-btn-clis', 'sb-sep-clis', ap.mostrarClisBarra);
  vis('sb-btn-recursos', 'sb-sep-recursos', ap.mostrarRecursosBarra);
}

$('apr-fonte-log')?.addEventListener('input', e => {
  const px = Math.min(18, Math.max(10, Number(e.target.value) || 12));
  if ($('apr-preview-code')) $('apr-preview-code').style.fontSize = `${px}px`;
  if ($('log')) $('log').style.fontSize = `${px}px`;
});

function atualizarPermissaoNotifUI() {
  const el = $('notif-perm-desc');
  if (!el) return;
  if (typeof Notification === 'undefined') { el.textContent = 'Este ambiente não suporta notificações nativas do sistema.'; return; }
  const map = {
    granted: 'Permissão ativa. Alertas nativos do sistema operacional serão exibidos quando a janela estiver em segundo plano.',
    denied: 'Permissão bloqueada pelo sistema. Libere nas permissões do site para receber alertas nativos.',
    default: 'Clique em "Enviar notificação de teste" para autorizar notificações nativas do sistema.'
  };
  el.textContent = map[Notification.permission] || map.default;
}

$('btn-ouvir-som')?.addEventListener('click', () => tocarChime($('ntf-som')?.value || 'triunfo', true));
$('btn-testar-notif')?.addEventListener('click', () => {
  dispararNotificacao('Ayllu · Notificação de Teste', 'Os alertas da Cidade e o timbre sonoro selecionado estão ativos.', true);
});

// Comandos Rápidos (Settings + Campus Dock)
function renderizarComandosRapidosCampus() {
  const bar = $('campus-quick-cmds');
  if (!bar) return;
  const cmds = configServidor.comandosRapidos || [];
  bar.innerHTML = '';
  if (!cmds.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  for (const c of cmds) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quick-cmd-pill';
    b.title = c.prompt || '';
    b.innerHTML = `${icone('command', 11)} <span>${esc(c.titulo)}</span>`;
    b.onclick = () => {
      if (c.salaAlvo && [...$('sala-alvo').options].some(o => o.value === c.salaAlvo)) $('sala-alvo').value = c.salaAlvo;
      $('t').value = c.prompt || '';
      $('t').focus();
    };
    bar.append(b);
  }
}

function renderizarComandosRapidosConfig() {
  const grp = $('cfg-lista-comandos');
  if (!grp || !rascunho) return;
  const cmds = (rascunho.comandosRapidos ||= []);
  grp.innerHTML = '';
  if (!cmds.length) {
    grp.innerHTML = '<div class="cfg-row"><div class="cfg-row-info"><div class="cfg-row-desc">Nenhum comando rápido cadastrado. Clique em "Novo comando" para criar macros de 1 clique.</div></div></div>';
    return;
  }
  const salasOpts = ['auto', 'core', 'frontend', 'dados', 'entrega', 'devops'];
  cmds.forEach((c, idx) => {
    const r = document.createElement('div');
    r.className = 'cfg-row stack';
    const opts = salasOpts.map(s => `<option value="${s}" ${(c.salaAlvo || 'auto') === s ? 'selected' : ''}>${s === 'auto' ? 'Roteamento automático' : s}</option>`).join('');
    r.innerHTML = `
      <div style="display:flex;gap:8px;width:100%;align-items:center;flex-wrap:wrap">
        <input class="cfg-input" data-ck="titulo" style="width:190px" placeholder="Título curto" value="${esc(c.titulo || '')}">
        <select class="cfg-select" data-ck="salaAlvo" style="width:180px">${opts}</select>
        <div style="flex:1"></div>
        <button class="cfg-btn cfg-btn-danger" type="button">${icone('trash', 13)}</button>
      </div>
      <input class="cfg-input" data-ck="prompt" style="width:100%" placeholder="Instrução completa enviada ao Diretor Geral…" value="${esc(c.prompt || '')}">
    `;
    r.querySelector('[data-ck="titulo"]').onchange = e => { c.titulo = e.target.value.trim() || 'Comando'; marcarAlteracaoConfig(); renderizarComandosRapidosCampus(); };
    r.querySelector('[data-ck="salaAlvo"]').onchange = e => { c.salaAlvo = e.target.value; marcarAlteracaoConfig(); };
    r.querySelector('[data-ck="prompt"]').onchange = e => { c.prompt = e.target.value; marcarAlteracaoConfig(); };
    r.querySelector('button').onclick = () => { cmds.splice(idx, 1); renderizarComandosRapidosConfig(); marcarAlteracaoConfig(); };
    grp.append(r);
  });
}

$('btn-novo-cmd')?.addEventListener('click', () => {
  if (!rascunho) return;
  (rascunho.comandosRapidos ||= []).push({
    id: 'cmd_' + Math.random().toString(36).slice(2, 6),
    titulo: 'Novo Comando',
    salaAlvo: 'auto',
    prompt: 'Analise o projeto atual e proponha melhorias de qualidade e desempenho.'
  });
  renderizarComandosRapidosConfig();
  marcarAlteracaoConfig();
});

// Busca de Sessões (Full-text em toda a cidade)
function dispararBuscaSessoes() {
  const q = $('inp-busca-sessoes')?.value.trim() || '';
  const box = $('res-busca-sessoes');
  if (!box) return;
  if (!q) {
    box.innerHTML = '<div class="cfg-row-desc">Digite um termo para pesquisar nos logs e artefatos de todos os edifícios.</div>';
    return;
  }
  box.innerHTML = '<div class="cfg-row-desc">Pesquisando em todos os edifícios…</div>';
  enviar({ t: 'buscarSessoes', termo: q });
}

function renderizarResultadoBuscaSessoes(termo, resultados) {
  renderizarArtefatosPills(resultados);
  return;
  const box = $('res-busca-sessoes');
  if (!box) return;
  if (!resultados.length) {
    box.innerHTML = `<div class="cfg-row-desc">Nenhuma ocorrência encontrada para "${esc(termo)}".</div>`;
    return;
  }
  box.innerHTML = '';
  for (const r of resultados) {
    const item = document.createElement('div');
    item.className = 'cfg-row';
    item.style.cssText = 'border:1px solid var(--cfg-border);border-radius:8px;padding:10px 12px;background:rgba(255,255,255,0.02)';
    item.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">
          <span class="st-tag ${r.origem === 'Artefato' ? 'ok' : ''}">${esc(r.origem || 'Log')}</span>
          <span>${esc(r.projetoNome)}</span>
          <span style="font-size:11px;color:var(--cfg-muted)">${esc(r.titulo)}</span>
        </div>
        <div class="cfg-row-desc mono" style="margin-top:4px">${esc(r.trecho)}</div>
      </div>
      <div class="cfg-row-ctrl">
        <button class="cfg-btn" type="button">Abrir</button>
      </div>
    `;
    item.querySelector('button').onclick = () => {
      if (r.origem === 'Artefato' && r.titulo) {
        if (r.projetoId) projetoAtivoId = r.projetoId;
        ativarPaneConfig('pane-artefatos');
        enviar({ t: 'lerArtefato', projetoId: r.projetoId, nome: r.titulo });
      } else if (r.projetoId) {
        alternarSuperficie('campus');
        focarPredio(r.projetoId, true);
      }
    };
    box.append(item);
  }
}

$('btn-buscar-sessoes')?.addEventListener('click', dispararBuscaSessoes);
$('inp-busca-sessoes')?.addEventListener('keydown', e => { if (e.key === 'Enter') dispararBuscaSessoes(); });

// Atalhos (Pesquisável — adapta ⌘/⌥ no macOS vs Ctrl/Alt no Windows e Linux)
const EH_MAC = window.aylluBridge?.platform
  ? window.aylluBridge.platform === 'darwin'
  : /Mac|iPhone|iPad|iPod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
const MOD_KEY = EH_MAC ? '⌘' : 'Ctrl';
const ALT_KEY = EH_MAC ? '⌥' : 'Alt';
document.querySelectorAll('[data-mod-key]').forEach(el => { el.textContent = MOD_KEY; });
if ($('voz-ptt-kbd')) $('voz-ptt-kbd').textContent = `${ALT_KEY} Espaço`;

const LISTA_ATALHOS = [
  { id: 'ajuda', tecla: '/', keys: [MOD_KEY, '/'], alias: '?', desc: 'Abrir ou fechar atalhos', cat: 'Global', alvos: ['btn-ajuda'] },
  { id: 'panoramica', tecla: 'p', keys: [MOD_KEY, ALT_KEY, 'P'], desc: 'Alternar Panorâmica', cat: 'Cidade', alvos: ['btn-visao-cidade'] },
  { id: 'agentes', tecla: 'a', keys: [MOD_KEY, ALT_KEY, 'A'], desc: 'Buscar agentes', cat: 'Cidade', alvos: ['busca', 'btn-reabrir-esq'] },
  { id: 'diretor', tecla: 'm', keys: [MOD_KEY, ALT_KEY, 'M'], desc: 'Focar o pedido ao Diretor Geral', cat: 'Cidade', alvos: ['t', 'btn-reabrir-chat'] },
  { id: 'projeto', tecla: 'o', keys: [MOD_KEY, ALT_KEY, 'O'], desc: 'Trocar de projeto', cat: 'Cidade', alvos: ['sel-projeto-hud', 'sel-projeto-chat'] },
  { id: 'enviar', tecla: 'Enter', keys: [MOD_KEY, 'Enter'], desc: 'Enviar pedido ao Diretor Geral', cat: 'Cidade', alvos: ['env', 'onboarding-texto'] },
  { id: 'paleta', tecla: 'k', keys: [MOD_KEY, 'K'], desc: 'Abrir paleta de comandos', cat: 'Global' },
  { id: 'config', tecla: 'f', keys: [MOD_KEY, 'F'], desc: 'Buscar nas Configurações', cat: 'Configurações', alvos: ['cfg-busca-input'] },
  { id: 'fechar', keys: ['Esc'], desc: 'Fechar o modal ou voltar à Cidade', cat: 'Global', alvos: ['ajuda-fechar', 'btn-fechar-config'] }
];

function correspondeAtalho(e, atalho) {
  const semMod = !e.metaKey && !e.ctrlKey && !e.altKey;
  if (atalho.alias && e.key === atalho.alias && semMod) return true;
  const mod = EH_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const usaAlt = atalho.keys.includes(ALT_KEY);
  // Option muda o caractere digitado em alguns layouts do macOS.
  const tecla = usaAlt && EH_MAC && e.code.startsWith('Key') ? e.code[3].toLowerCase() : e.key;
  return mod && !e.shiftKey && e.altKey === usaAlt && tecla.toLowerCase() === atalho.tecla?.toLowerCase();
}

function emCampoEditavel(e) {
  return e.composedPath().some(el => el instanceof HTMLElement &&
    (el.matches('input, textarea, select') || el.isContentEditable));
}

function rotuloAtalho({ keys, alias }) {
  return alias ? `${alias} ou ${keys.join('+')}` : keys.join('+');
}

function configurarAjudaAtalhos() {
  const lista = $('ajuda-atalhos');
  for (const atalho of LISTA_ATALHOS) {
    const rotulo = rotuloAtalho(atalho);
    const termo = document.createElement('dt');
    termo.textContent = atalho.desc;
    const definicao = document.createElement('dd');
    const teclas = document.createElement('kbd');
    teclas.textContent = rotulo;
    definicao.append(teclas);
    lista.append(termo, definicao);
    const teclaAcessivel = atalho.keys.map(k => k === MOD_KEY ? (EH_MAC ? 'Meta' : 'Control') : k === ALT_KEY ? 'Alt' : k === 'Esc' ? 'Escape' : k).join('+');
    for (const id of atalho.alvos || []) {
      $(id).title = `${atalho.desc} (${rotulo})`;
      $(id).setAttribute('aria-keyshortcuts', atalho.alias ? `${atalho.alias} ${teclaAcessivel}` : teclaAcessivel);
    }
  }
}

function renderizarAtalhos(filtro = '') {
  const grp = $('cfg-lista-atalhos');
  if (!grp) return;
  const q = filtro.toLowerCase().trim();
  const lista = LISTA_ATALHOS.filter(a => !q || `${a.desc} ${a.cat} ${rotuloAtalho(a)}`.toLowerCase().includes(q));
  grp.innerHTML = '';
  if (!lista.length) {
    grp.innerHTML = '<div class="cfg-row"><div class="cfg-row-info"><div class="cfg-row-desc">Nenhum atalho corresponde ao filtro.</div></div></div>';
    return;
  }
  for (const a of lista) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">${esc(a.desc)}</div>
        <div class="cfg-row-desc">${esc(a.cat)}</div>
      </div>
      <div class="cfg-row-ctrl">
        <kbd class="kbd-badge">${esc(rotuloAtalho(a))}</kbd>
      </div>
    `;
    grp.append(r);
  }
}
$('inp-filtro-atalhos')?.addEventListener('input', e => renderizarAtalhos(e.target.value));

// Estatísticas & Uso
function renderizarEstatisticas() {
  const grid = $('stats-kpi-grid'), grp = $('stats-contas-group');
  if (!grid || !grp) return;
  const totalTok = Object.values(contas).reduce((s, c) => s + (c.tokensUsados || 0), 0);
  const segTot = Math.round((estatisticas.tempoTotalMs || 0) / 1000);
  grid.innerHTML = `
    <div class="stat-box"><span>Tarefas concluídas</span><b>${estatisticas.tarefasConcluidas || 0}</b><small>${projetos.length} edifícios na cidade</small></div>
    <div class="stat-box"><span>Tokens acumulados</span><b>${totalTok.toLocaleString('pt-BR')}</b><small>${Object.keys(contas).length} contas ativas</small></div>
    <div class="stat-box"><span>Passagens de Bastão</span><b>${estatisticas.passagensBastao || 0}</b><small>Tempo útil: ${segTot}s</small></div>
  `;
  grp.innerHTML = '';
  for (const c of Object.values(contas)) {
    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info">
        <div class="cfg-row-title">
          <span class="badge-sm" style="background:${esc(c.cor || '#64748b')}">${esc(c.id)}</span>
          <span>${esc(c.nome)}</span>
          <span class="st-tag">${esc(c.adapter || 'cli')}</span>
        </div>
        <div class="cfg-row-desc mono">${esc(c.modelo || 'padrao')}</div>
      </div>
      <div class="cfg-row-ctrl">
        <span class="mono" style="font-size:12.5px;color:var(--cfg-ink)">${(c.tokensUsados || 0).toLocaleString('pt-BR')} tok</span>
      </div>
    `;
    grp.append(r);
  }
}

// Mobile (BETA) + Matriz QR SVG determinística
function gerarQrSvgDeterministico(texto) {
  const n = 21, cell = 4, pad = 6, size = n * cell + pad * 2;
  let hash = 2166136261;
  for (let i = 0; i < texto.length; i++) { hash ^= texto.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  const rects = [];
  const finder = (ox, oy) => {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      const b = x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4);
      if (b) rects.push(`<rect x="${pad + (ox + x) * cell}" y="${pad + (oy + y) * cell}" width="${cell}" height="${cell}" fill="#09090b"/>`);
    }
  };
  finder(0, 0); finder(n - 7, 0); finder(0, n - 7);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const inF = (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
      if (inF) continue;
      hash ^= (x * 31 + y * 17); hash = Math.imul(hash, 16777619);
      if ((hash >>> 0) % 3 === 0) {
        rects.push(`<rect x="${pad + x * cell}" y="${pad + y * cell}" width="${cell}" height="${cell}" fill="#09090b"/>`);
      }
    }
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="4" fill="#ffffff"/>${rects.join('')}</svg>`;
}

function renderizarMobileBeta() {
  const porta = configServidor.porta || 4760;
  const endpointLan = `http://${ipLan}:${porta}`;
  if ($('mob-host-val')) $('mob-host-val').textContent = hostnameLocal || 'localhost';
  if ($('mob-lan-input')) $('mob-lan-input').value = endpointLan;
}

$('btn-mob-copiar-ip')?.addEventListener('click', async () => {
  const val = $('mob-lan-input')?.value || '';
  if (!val) return;
  try {
    await navigator.clipboard.writeText(val);
    const btn = $('btn-mob-copiar-ip');
    if (btn) {
      btn.innerHTML = `${icone('check', 12)} Copiado`;
      setTimeout(() => { btn.innerHTML = `${icone('copy', 12)} Copiar`; }, 1500);
    }
  } catch {}
});

$('btn-verificar-updates')?.addEventListener('click', async ({ currentTarget: btn }) => {
  const status = $('sobre-status-txt');
  const release = $('sobre-release');
  const link = $('sobre-release-link');
  const erroPadrao = 'Não foi possível verificar atualizações. Tente novamente.';
  btn.disabled = true;
  release.hidden = true;
  link.removeAttribute('href');
  status.textContent = 'Verificando...';
  try {
    const response = await fetchApi('/api/updates/check');
    const data = await response.json();
    if (!response.ok) {
      status.textContent = data.erro || erroPadrao;
      return;
    }
    if (data.updateAvailable) {
      link.href = data.releaseUrl;
      release.hidden = false;
      status.textContent = `A versão v${data.latestVersion} está disponível.`;
    } else {
      status.textContent = `Você já está na versão mais recente (v${data.currentVersion}).`;
    }
  } catch {
    status.textContent = erroPadrao;
  } finally {
    btn.disabled = false;
  }
});

// Editor Inline de Projeto dentro da aba Projetos (zero redirecionamento)
function abrirEditorInlineProjeto(projId) {
  const p = projetos.find(x => x.id === projId);
  const box = $('prj-inline-editor');
  if (!p || !box) return;
  projetoDetalheId = p.id;
  box.style.display = 'flex';
  $('prj-det-titulo').textContent = `${p.nome} · Lote ${p.lote + 1}`;
  $('prj-det-nome').value = p.nome || '';
  $('prj-det-pasta').value = p.pasta || '';
  $('prj-det-erro').textContent = '';
  $('prj-det-setup').value = p.comandoSetup || '';
  $('prj-det-pos').value = p.comandoPosEntrega || '';
  $('prj-det-git').checked = Boolean(p.checkpointGit);

  const sw = $('prj-det-swatches');
  sw.innerHTML = '';
  for (const cor of CORES_PROJETO) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch-btn' + ((p.cor || '#3b82f6') === cor ? ' ativo' : '');
    b.style.background = cor;
    b.dataset.cor = cor;
    b.onclick = () => {
      sw.querySelectorAll('.swatch-btn').forEach(x => x.classList.remove('ativo'));
      b.classList.add('ativo');
    };
    sw.append(b);
  }
  $('btn-prj-remover').style.display = projetos.length > 1 ? 'inline-flex' : 'none';
  box.scrollIntoView({ behavior: movimentoReduzido.matches ? 'instant' : 'smooth', block: 'nearest' });
}

$('btn-prj-fechar-ed')?.addEventListener('click', () => {
  if ($('prj-inline-editor')) $('prj-inline-editor').style.display = 'none';
});
$('btn-prj-docker')?.addEventListener('click', () => {
  if (projetoDetalheId) abrirDockerParaProjeto(projetoDetalheId, false);
});
$('btn-prj-vscode')?.addEventListener('click', () => {
  if (projetoDetalheId) enviar({ t: 'abrirExterno', projetoId: projetoDetalheId, app: 'vscode' });
});
$('btn-prj-cursor')?.addEventListener('click', () => {
  if (projetoDetalheId) enviar({ t: 'abrirExterno', projetoId: projetoDetalheId, app: 'cursor' });
});

$('btn-prj-salvar')?.addEventListener('click', () => {
  if (!projetoDetalheId) return;
  $('prj-det-erro').textContent = '';
  const corSel = $('prj-det-swatches')?.querySelector('.swatch-btn.ativo')?.dataset.cor || '#3b82f6';
  enviar({
    t: 'atualizarProjeto',
    projetoId: projetoDetalheId,
    nome: $('prj-det-nome').value.trim(),
    pasta: $('prj-det-pasta').value.trim(),
    cor: corSel,
    comandoSetup: $('prj-det-setup').value.trim(),
    comandoPosEntrega: $('prj-det-pos').value.trim(),
    checkpointGit: $('prj-det-git').checked
  });
});

$('btn-prj-remover')?.addEventListener('click', async () => {
  const p = projetos.find(x => x.id === projetoDetalheId);
  if (!p) return;
  const ok = await pedirConfirmacao('Demolir edifício', `Deseja desvincular "${p.nome}" da cidade? Os arquivos em ${p.pasta} permanecerão no disco.`);
  if (ok) {
    enviar({ t: 'removerProjeto', projetoId: p.id });
    if ($('prj-inline-editor')) $('prj-inline-editor').style.display = 'none';
  }
});

// =========================================================================
// SERVIDORES MCP (CATÁLOGO RÁPIDO + PERSONALIZADO + PERSISTÊNCIA + TESTE)
// =========================================================================
const CATALOGO_PROVEDORES = [
  {
    id: 'github', nome: 'GitHub', ico: 'gitBranch',
    desc: 'Pull requests, issues, status de checks e repositórios via gh CLI ou Personal Access Token.',
    sub: 'Autentique usando o GitHub CLI (gh) já instalado na máquina ou informe um Personal Access Token (PAT).',
    tabs: [
      { id: 'cli', label: 'CLI Local (gh)' },
      { id: 'token', label: 'Token de acesso (PAT)' }
    ]
  },
  {
    id: 'gitlab', nome: 'GitLab', ico: 'gitBranch',
    desc: 'Merge requests, pipelines e issues via glab CLI ou Personal Access Token.',
    sub: 'Use o GitLab CLI (glab) autenticado localmente ou informe um Personal Access Token com escopo api.',
    tabs: [
      { id: 'cli', label: 'CLI Local (glab)' },
      { id: 'token', label: 'Token de acesso (PAT)' }
    ]
  },
  {
    id: 'bitbucket', nome: 'Bitbucket', ico: 'gitBranch',
    desc: 'Repositórios, pull requests e revisões em workspaces Bitbucket Cloud.',
    sub: 'Conecte com seu e-mail Atlassian + token de API ou usando um token de acesso do repositório/workspace.',
    tabs: [
      { id: 'email-token', label: 'E-mail e token de API' },
      { id: 'token-acesso', label: 'Token de acesso' }
    ]
  },
  {
    id: 'azure', nome: 'Azure DevOps', ico: 'layers',
    desc: 'Repositórios Git, work items e pull requests na sua organização Azure DevOps.',
    sub: 'Informe o nome da sua organização (dev.azure.com/<org>) e um Personal Access Token (PAT).',
    tabs: [{ id: 'pat', label: 'Organização e PAT' }]
  },
  {
    id: 'linear', nome: 'Linear', ico: 'workflow',
    desc: 'Issues, ciclos e prioridades sincronizados como contexto para os agentes.',
    sub: 'Gere uma Personal API Key em Linear → Settings → Security & access → Personal API keys.',
    tabs: [{ id: 'apikey', label: 'Chave de API' }]
  }
];

let integModalAtual = null;
let integModalMetodo = '';

function renderizarIntegracoesProvedores() {
  const box = $('integ-provedores-box');
  if (!box) return;
  box.innerHTML = '';

  for (const prov of CATALOGO_PROVEDORES) {
    const st = integracoesStatus[prov.id] || { status: 'nao-configurado', detalhe: 'Não configurado' };
    const conectado = st.status === 'conectado';
    const naoInst = st.status === 'nao-instalado';
    const badgeCls = conectado ? 'ok' : (naoInst ? 'warn' : '');
    const badgeTxt = conectado ? 'Conectado' : (naoInst ? 'Não instalado' : 'Não configurado');

    const r = document.createElement('div');
    r.className = 'cfg-row';
    r.innerHTML = `
      <div class="cfg-row-info" style="display:flex;align-items:center;gap:11px">
        <span style="width:30px;height:30px;border-radius:8px;background:#16161a;border:1px solid rgba(255,255,255,0.09);display:grid;place-items:center;color:${conectado ? '#fafafa' : '#a1a1aa'};flex-shrink:0">${icone(prov.ico, 14)}</span>
        <div style="min-width:0">
          <div class="cfg-row-title">
            <span>${esc(prov.nome)}</span>
            <span class="st-tag ${badgeCls}">${badgeTxt}</span>
          </div>
          <div class="cfg-row-desc">${esc(conectado ? (st.detalhe || prov.desc) : prov.desc)}</div>
        </div>
      </div>
      <div class="cfg-row-ctrl" style="display:flex;align-items:center;gap:6px">
        <button class="cfg-btn" type="button" data-prov-recheck title="Verificar novamente" style="padding:5px 8px">${icone('refresh', 12)}</button>
        <button class="${conectado ? 'cfg-btn' : 'cfg-btn-primary'}" type="button" data-prov-conectar style="padding:5px 12px;font-size:12px">${conectado ? 'Configurar' : 'Conectar'}</button>
      </div>
    `;
    r.querySelector('[data-prov-recheck]').onclick = () => enviar({ t: 'verificarIntegracoes' });
    r.querySelector('[data-prov-conectar]').onclick = () => abrirModalIntegracao(prov.id);
    box.append(r);
  }
}

function renderizarCamposModalIntegracao() {
  const prov = integModalAtual;
  const fields = $('integ-modal-fields');
  const tabsEl = $('integ-auth-tabs');
  if (!prov || !fields || !tabsEl) return;
  const st = integracoesStatus[prov.id] || {};

  if (prov.tabs.length > 1) {
    tabsEl.style.display = 'flex';
    tabsEl.innerHTML = prov.tabs.map(t => `<button type="button" class="modal-auth-tab ${integModalMetodo === t.id ? 'ativo' : ''}" data-auth-tab="${t.id}">${esc(t.label)}</button>`).join('');
    tabsEl.querySelectorAll('[data-auth-tab]').forEach(b => {
      b.onclick = () => { integModalMetodo = b.dataset.authTab; renderizarCamposModalIntegracao(); };
    });
  } else {
    tabsEl.style.display = 'none';
  }

  const phTok = st.temToken ? '•••••••••••• (salvo localmente — digite para substituir)' : 'Cole o token aqui';

  const extIco = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px"><path d="M6 3h7v7M13 3 5 11"/></svg>';
  const linkCriar = (url, label = 'Criar um') => `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#d4d4d8;text-decoration:none;font-size:11.5px;display:inline-flex;align-items:center;gap:4px">${label} ${extIco}</a>`;
  const escoposHint = (texto) => `<div style="font-size:11.5px;color:var(--cfg-muted);margin-top:4px"><strong style="color:#a1a1aa;font-weight:500">Escopos necessários:</strong> ${texto}</div>`;

  if ((prov.id === 'github' || prov.id === 'gitlab') && integModalMetodo === 'cli') {
    const cliNome = prov.id === 'github' ? 'gh' : 'glab';
    fields.innerHTML = `
      <div class="cfg-group">
        <div class="cfg-row">
          <div class="cfg-row-info">
            <div class="cfg-row-title">${cliNome} CLI ${st.cliInstalada ? '<span class="st-tag ok">Instalado</span>' : '<span class="st-tag warn">Não instalado</span>'}</div>
            <div class="cfg-row-desc">${esc(st.detalhe || `Execute "${cliNome} auth login" no terminal embutido e clique em Testar conexão.`)}</div>
          </div>
        </div>
      </div>
    `;
  } else if (prov.id === 'github') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Personal Access Token (PAT)</span>${linkCriar('https://github.com/settings/tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('repo, read:user')}
      </div>
    `;
  } else if (prov.id === 'gitlab') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label>URL base / Host GitLab</label>
        <input class="cfg-input mono-in" id="integ-in-host" value="${esc(st.host || 'gitlab.com')}" placeholder="gitlab.com">
      </div>
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Personal Access Token</span>${linkCriar('https://gitlab.com/-/user_settings/personal_access_tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('api, read_user, read_repository')}
      </div>
    `;
  } else if (prov.id === 'bitbucket' && integModalMetodo === 'email-token') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label>E-mail da conta Atlassian</label>
        <input type="email" class="cfg-input" id="integ-in-email" value="${esc(st.email || '')}" placeholder="voce@empresa.com">
      </div>
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Token de API (App Password / API Token)</span>${linkCriar('https://id.atlassian.com/manage-profile/security/api-tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('repository:read, pullrequest:write')}
      </div>
    `;
  } else if (prov.id === 'bitbucket') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Token de acesso (Workspace / Repository)</span>${linkCriar('https://bitbucket.org/account/settings/app-passwords/')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('repository:read, pullrequest:write')}
      </div>
    `;
  } else if (prov.id === 'azure') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label>Organização / URL base (dev.azure.com/&lt;org&gt;)</label>
        <input class="cfg-input mono-in" id="integ-in-org" value="${esc(st.org || '')}" placeholder="minha-organizacao">
      </div>
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Personal Access Token (PAT)</span>${linkCriar('https://dev.azure.com/_usersSettings/tokens')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('Code (Read & Write), Work Items (Read)')}
      </div>
    `;
  } else if (prov.id === 'linear') {
    fields.innerHTML = `
      <div class="cfg-field">
        <label style="display:flex;justify-content:space-between;align-items:center"><span>Chave de API Linear</span>${linkCriar('https://linear.app/settings/api')}</label>
        <input type="password" autocomplete="off" class="cfg-input mono-in" id="integ-in-token" placeholder="${esc(phTok)}">
        ${escoposHint('read, write (Issues e Projetos)')}
      </div>
    `;
  }
}

function abrirModalIntegracao(provedorId) {
  const prov = CATALOGO_PROVEDORES.find(p => p.id === provedorId);
  if (!prov) return;
  integModalAtual = prov;
  const st = integracoesStatus[prov.id] || {};
  integModalMetodo = st.metodo && prov.tabs.some(t => t.id === st.metodo) ? st.metodo : prov.tabs[0].id;
  if ($('integ-modal-title')) $('integ-modal-title').innerHTML = `${icone(prov.ico, 15)} Conectar ${esc(prov.nome)}`;
  if ($('integ-modal-sub')) $('integ-modal-sub').textContent = prov.sub;
  if ($('integ-modal-teste-res')) { $('integ-modal-teste-res').style.display = 'none'; $('integ-modal-teste-res').innerHTML = ''; }
  if ($('btn-integ-desconectar')) $('btn-integ-desconectar').style.display = st.temToken ? 'inline-flex' : 'none';
  renderizarCamposModalIntegracao();
  if ($('modal-integracao')) $('modal-integracao').style.display = 'grid';
}

function coletarPayloadModalIntegracao() {
  if (!integModalAtual) return null;
  return {
    provedor: integModalAtual.id,
    metodo: integModalMetodo,
    email: $('integ-in-email')?.value.trim() || '',
    org: $('integ-in-org')?.value.trim() || '',
    host: $('integ-in-host')?.value.trim() || '',
    token: $('integ-in-token')?.value.trim() || ''
  };
}

$('btn-integ-recheck')?.addEventListener('click', () => enviar({ t: 'verificarIntegracoes' }));
$('btn-integ-testar')?.addEventListener('click', () => {
  const pay = coletarPayloadModalIntegracao();
  if (!pay) return;
  const box = $('integ-modal-teste-res');
  if (box) { box.style.display = 'block'; box.innerHTML = '<span class="st-tag">Verificando conexão real…</span>'; }
  enviar({ t: 'testarIntegracao', ...pay });
});
$('btn-integ-salvar')?.addEventListener('click', () => {
  const pay = coletarPayloadModalIntegracao();
  if (!pay) return;
  enviar({ t: 'salvarIntegracao', ...pay });
});
$('btn-integ-desconectar')?.addEventListener('click', () => {
  if (!integModalAtual) return;
  enviar({ t: 'desconectarIntegracao', provedor: integModalAtual.id });
});

$('integ-subtabs')?.addEventListener('click', e => {
  const b = e.target.closest('[data-integ-tab]');
  if (!b) return;
  const v = b.dataset.integTab;
  $('integ-subtabs').querySelectorAll('[data-integ-tab]').forEach(x => x.classList.toggle('ativa', x === b));
  if ($('sec-int-prov')) $('sec-int-prov').style.display = (v === 'todas' || v === 'provedores') ? '' : 'none';
  if ($('sec-int-mcp')) $('sec-int-mcp').style.display = (v === 'todas' || v === 'mcps') ? '' : 'none';
});

const TEMPLATES_MCP = [
  { id: 'context7', nome: 'Context7', desc: 'Documentação atualizada de bibliotecas e frameworks direto no contexto.', transporte: 'stdio', comando: 'npx', args: ['-y', '@upstash/context7-mcp'], env: {}, exigeConfig: false },
  { id: 'github', nome: 'GitHub', desc: 'Issues, PRs, branches e leitura de repositórios no GitHub.', transporte: 'stdio', comando: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: '' }, exigeConfig: true, dicaConfig: 'Requer token do GitHub' },
  { id: 'playwright', nome: 'Playwright', desc: 'Automação de navegador, inspeção visual e testes E2E.', transporte: 'stdio', comando: 'npx', args: ['-y', '@playwright/mcp@latest'], env: {}, exigeConfig: false },
  { id: 'filesystem', nome: 'Filesystem', desc: 'Leitura e manipulação estruturada de diretórios locais autorizados.', transporte: 'stdio', comando: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/caminho/da/pasta'], env: {}, exigeConfig: true, dicaConfig: 'Informe a pasta autorizada' },
  { id: 'supabase', nome: 'Supabase', desc: 'Consultas SQL, migrações, edge functions e gestão do projeto Supabase.', transporte: 'stdio', comando: 'npx', args: ['-y', '@supabase/mcp-server-supabase@latest'], env: { SUPABASE_ACCESS_TOKEN: '' }, exigeConfig: true, dicaConfig: 'Requer token do Supabase' },
  { id: 'postgres', nome: 'Postgres', desc: 'Inspeção de schema e consultas seguras em bancos PostgreSQL.', transporte: 'stdio', comando: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost:5432/db'], env: {}, exigeConfig: true, dicaConfig: 'Informe a URL do banco' }
];

let mcpEditId = null, mcpPresetSel = '';

function renderizarMcps() {
  const box = $('mcp-lista-box'), catBox = $('mcp-catalogo-box'), navCnt = $('nav-mcp-count'), qtdAtivos = $('mcp-ativos-qtd');
  if (!box || !rascunho) return;
  const lista = (rascunho.mcps ||= []);
  const provConectados = Object.values(integracoesStatus || {}).filter(s => s?.status === 'conectado').length;
  const ativosQtd = lista.filter(m => m.ativo).length;
  const totalInteg = provConectados + ativosQtd;
  if (qtdAtivos) qtdAtivos.textContent = String(ativosQtd);
  if (navCnt) {
    navCnt.textContent = totalInteg > 0 ? String(totalInteg) : '';
    navCnt.style.display = totalInteg > 0 ? '' : 'none';
  }
  box.innerHTML = '';

  if (!lista.length) {
    box.innerHTML = `
      <div class="cfg-group">
        <div class="cfg-row">
          <div class="cfg-row-desc">Nenhum servidor MCP ativo ainda — ative qualquer servidor pronto do catálogo abaixo em 1 clique.</div>
        </div>
      </div>
    `;
  } else {
    for (const m of lista) {
      const pNome = m.escopo === 'global' ? 'Global' : (projetos.find(p => p.id === m.escopo)?.nome || m.escopo);
      const resumoCmd = m.transporte === 'http' ? (m.url || 'URL não definida') : `${m.comando || ''} ${(m.args || []).join(' ')}`.trim();
      const card = document.createElement('div');
      card.className = 'mcp-card' + (m.ativo ? '' : ' inativo');
      card.innerHTML = `
        <div class="mcp-card-top">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap">
            <span class="st-tag ${m.ativo ? 'ok' : ''}"><i class="st-dot"></i> ${m.ativo ? 'Ativo' : 'Inativo'}</span>
            <b style="font-size:13.5px;color:#fafafa">${esc(m.nome)}</b>
            <span class="badge-beta">${esc(m.transporte.toUpperCase())}</span>
            <span class="badge-beta">${esc(pNome)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:7px">
            <label class="pill-switch"><input type="checkbox" data-mcp-toggle ${m.ativo ? 'checked' : ''}><i></i></label>
            <button class="cfg-btn" type="button" data-mcp-test style="padding:4px 9px;font-size:11.5px">Testar</button>
            <button class="cfg-btn" type="button" data-mcp-edit style="padding:4px 9px;font-size:11.5px">Configurar</button>
            <button class="cfg-btn ghost-danger" type="button" data-mcp-del style="padding:4px 8px">${icone('trash', 12)}</button>
          </div>
        </div>
        ${m.descricao ? `<div style="font-size:12px;color:var(--cfg-sub)">${esc(m.descricao)}</div>` : ''}
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <code class="mono" style="font-size:11px;color:var(--cfg-muted)">${esc(resumoCmd)}</code>
          <span class="st-tag" data-mcp-res="${esc(m.id)}" style="display:none"></span>
        </div>
      `;
      card.querySelector('[data-mcp-toggle]').onchange = e => {
        m.ativo = e.target.checked;
        renderizarMcps();
        marcarAlteracaoConfig();
      };
      card.querySelector('[data-mcp-test]').onclick = () => {
        const sp = card.querySelector(`[data-mcp-res="${m.id}"]`);
        if (sp) { sp.style.display = 'inline-flex'; sp.className = 'st-tag'; sp.textContent = 'Testando…'; }
        enviar({ t: 'testarMcp', mcp: m });
      };
      card.querySelector('[data-mcp-edit]').onclick = () => abrirModalMcp(m);
      card.querySelector('[data-mcp-del]').onclick = async () => {
        if (rascunho.confirmacoes?.excluirAgenteOuConta !== false) {
          if (!(await pedirConfirmacao('Excluir MCP', `Deseja remover o servidor "${m.nome}"?`))) return;
        }
        const idx = lista.findIndex(x => x.id === m.id);
        if (idx >= 0) lista.splice(idx, 1);
        renderizarMcps();
        marcarAlteracaoConfig();
      };
      box.append(card);
    }
  }

  // Seção 2: Catálogo disponível para ativar (sempre visível direto na tela)
  if (catBox) {
    catBox.innerHTML = '';
    for (const tpl of TEMPLATES_MCP) {
      const ja = lista.find(m => m.template === tpl.id || m.id === tpl.id || m.nome.toLowerCase() === tpl.nome.toLowerCase());
      const card = document.createElement('div');
      card.className = 'mcp-card';
      card.innerHTML = `
        <div class="mcp-card-top">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap">
            <b style="font-size:13.5px;color:#fafafa">${esc(tpl.nome)}</b>
            <span class="badge-beta">${esc(tpl.transporte.toUpperCase())}</span>
            ${tpl.exigeConfig ? `<span style="font-size:11px;color:var(--cfg-muted)">${esc(tpl.dicaConfig)}</span>` : '<span class="st-tag ok" style="font-size:10px;padding:1px 6px">Pronto em 1 clique</span>'}
          </div>
          <div style="display:flex;align-items:center;gap:7px">
            ${ja
              ? `<span class="st-tag ${ja.ativo ? 'ok' : ''}">${ja.ativo ? 'Conectado' : 'Adicionado'}</span><button class="cfg-btn" type="button" data-cat-cfg style="padding:4px 9px;font-size:11.5px">Configurar</button>`
              : `<button class="cfg-btn-primary" type="button" data-cat-ativar style="padding:4px 11px;font-size:11.5px">Conectar</button>`}
          </div>
        </div>
        <div style="font-size:12px;color:var(--cfg-sub)">${esc(tpl.desc)}</div>
      `;
      card.querySelector('[data-cat-cfg]')?.addEventListener('click', () => abrirModalMcp(ja));
      card.querySelector('[data-cat-ativar]')?.addEventListener('click', () => {
        if (tpl.exigeConfig) {
          abrirModalMcp(null);
          mcpPresetSel = tpl.id;
          const argsCopy = [...tpl.args];
          if (tpl.id === 'filesystem' && projetoAtivo()?.pasta) argsCopy[argsCopy.length - 1] = projetoAtivo().pasta;
          preencherFormMcp({ ...tpl, args: argsCopy });
          renderizarPresetsMcp();
        } else {
          lista.push({
            id: tpl.id,
            nome: tpl.nome,
            descricao: tpl.desc,
            transporte: tpl.transporte,
            comando: tpl.comando,
            args: [...tpl.args],
            url: '',
            env: { ...tpl.env },
            escopo: 'global',
            ativo: true,
            template: tpl.id
          });
          renderizarMcps();
          marcarAlteracaoConfig();
        }
      });
      catBox.append(card);
    }
  }
}

function alternarTransporteMcpUI(t) {
  if ($('mcp-campos-stdio')) $('mcp-campos-stdio').style.display = t === 'http' ? 'none' : 'grid';
  if ($('mcp-campos-http')) $('mcp-campos-http').style.display = t === 'http' ? 'flex' : 'none';
}

function preencherFormMcp(m) {
  $('mcp-ed-nome').value = m.nome || '';
  $('mcp-ed-desc').value = m.desc || m.descricao || '';
  $('mcp-ed-transporte').value = m.transporte || 'stdio';
  $('mcp-ed-cmd').value = m.comando || 'npx';
  $('mcp-ed-args').value = Array.isArray(m.args) ? m.args.join(' ') : '';
  $('mcp-ed-url').value = m.url || '';
  $('mcp-ed-escopo').value = m.escopo || 'global';
  const envObj = m.env || {};
  $('mcp-ed-env').value = Object.entries(envObj).map(([k, v]) => `${k}=${v}`).join('\n');
  alternarTransporteMcpUI(m.transporte || 'stdio');
}

function renderizarPresetsMcp() {
  const grid = $('mcp-preset-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const t of TEMPLATES_MCP) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-card' + (mcpPresetSel === t.id ? ' ativo' : '');
    b.innerHTML = `<b>${esc(t.nome)}</b><small>${esc(t.desc)}</small>`;
    b.onclick = () => {
      mcpPresetSel = t.id;
      preencherFormMcp(t);
      renderizarPresetsMcp();
    };
    grid.append(b);
  }
}

function abrirModalMcp(mcp = null) {
  mcpEditId = mcp ? mcp.id : null;
  mcpPresetSel = mcp?.template || '';
  $('mcp-modal-title').innerHTML = `${icone('plug', 16)} ${mcp ? 'Editar Servidor MCP' : 'Adicionar Servidor MCP'}`;
  const selEsc = $('mcp-ed-escopo');
  if (selEsc) {
    selEsc.innerHTML = `<option value="global">Global (todos os projetos)</option>` +
      projetos.map(p => `<option value="${esc(p.id)}">Projeto: ${esc(p.nome)}</option>`).join('');
  }
  const modoInicial = mcp ? 'custom' : 'catalogo';
  $('mcp-modo-tabs')?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('ativo', b.dataset.mmodo === modoInicial));
  if ($('mcp-sec-catalogo')) $('mcp-sec-catalogo').style.display = modoInicial === 'catalogo' ? 'block' : 'none';

  if (mcp) {
    preencherFormMcp(mcp);
  } else {
    mcpPresetSel = TEMPLATES_MCP[0].id;
    preencherFormMcp(TEMPLATES_MCP[0]);
    renderizarPresetsMcp();
  }
  $('modal-mcp-editor').style.display = 'grid';
}

$('btn-novo-mcp')?.addEventListener('click', () => abrirModalMcp(null));
$('mcp-modo-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (!b) return;
  const modo = b.dataset.mmodo;
  $('mcp-modo-tabs').querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('ativo', x === b));
  if ($('mcp-sec-catalogo')) $('mcp-sec-catalogo').style.display = modo === 'catalogo' ? 'block' : 'none';
  if (modo === 'custom' && !mcpEditId) {
    mcpPresetSel = '';
    preencherFormMcp({ nome: '', descricao: '', transporte: 'stdio', comando: 'npx', args: [], url: '', env: {}, escopo: 'global' });
  }
});
$('mcp-ed-transporte')?.addEventListener('change', e => alternarTransporteMcpUI(e.target.value));
$('btn-mcp-salvar')?.addEventListener('click', () => {
  if (!rascunho) return;
  const nome = $('mcp-ed-nome').value.trim();
  if (!nome) { $('mcp-ed-nome').focus(); return; }
  const env = {};
  ($('mcp-ed-env').value || '').split(/\r?\n/).forEach(l => {
    const idx = l.indexOf('=');
    if (idx > 0) env[l.slice(0, idx).trim()] = l.slice(idx + 1).trim();
  });
  const dados = {
    nome,
    descricao: $('mcp-ed-desc').value.trim(),
    transporte: $('mcp-ed-transporte').value === 'http' ? 'http' : 'stdio',
    comando: $('mcp-ed-cmd').value.trim(),
    args: $('mcp-ed-args').value.trim() ? $('mcp-ed-args').value.trim().split(/\s+/) : [],
    url: $('mcp-ed-url').value.trim(),
    env,
    escopo: $('mcp-ed-escopo').value || 'global',
    template: mcpPresetSel
  };
  const lista = (rascunho.mcps ||= []);
  if (mcpEditId) {
    const alvo = lista.find(x => x.id === mcpEditId);
    if (alvo) Object.assign(alvo, dados);
  } else {
    lista.push({ id: 'mcp_' + Math.random().toString(36).slice(2, 7), ...dados, ativo: true });
  }
  $('modal-mcp-editor').style.display = 'none';
  renderizarMcps();
  marcarAlteracaoConfig();
});

// 4 Popovers Flutuantes da Barra de Status
function fecharTodosPopovers() {
  document.querySelectorAll('.sb-popover.aberto, .topbar-ias-pop.aberto').forEach(p => p.classList.remove('aberto'));
}

function alternarPopover(popId) {
  const el = $(popId);
  if (!el) return;
  const estava = el.classList.contains('aberto');
  fecharTodosPopovers();
  if (!estava) {
    el.classList.add('aberto');
    if (popId === 'pop-uso') renderizarPopoverUso();
    else if (popId === 'pop-manter') renderizarPopoverManter();
    else if (popId === 'pop-clis') renderizarPopoverClis();
    else if (popId === 'pop-recursos') { enviar({ t: 'lerRecursos' }); renderizarPopoverRecursos(); }
  }
}

function atualizarPopoversAbertos() {
  if ($('pop-uso')?.classList.contains('aberto')) renderizarPopoverUso();
  if ($('pop-manter')?.classList.contains('aberto')) renderizarPopoverManter();
  if ($('pop-clis')?.classList.contains('aberto')) renderizarPopoverClis();
  if ($('pop-recursos')?.classList.contains('aberto')) renderizarPopoverRecursos();
}

function renderizarPopoverUso() {
  const body = $('pop-uso-body');
  if (!body) return;
  const lista = Object.values(contas);
  const totalTok = lista.reduce((s, c) => s + (c.tokensUsados || 0), 0);

  const kpisHtml = `
    <div class="pop-kpi-3">
      <div class="pop-kpi-mini"><b>${estatisticas.tarefasConcluidas || 0}</b><span>Tarefas</span></div>
      <div class="pop-kpi-mini"><b>${totalTok.toLocaleString('pt-BR')}</b><span>Tokens totais</span></div>
      <div class="pop-kpi-mini"><b>${estatisticas.passagensBastao || 0}</b><span>Bastões</span></div>
    </div>
  `;

  const contasHtml = lista.map(c => {
    const orc = Number(c.orcamentoTokens || 0);
    const pct = orc > 0 ? Math.min(100, Math.round(((c.tokensUsados || 0) / orc) * 100)) : 0;
    const statusLbl = c.pronta
      ? 'Pronto'
      : (c.adapter === 'cli' ? 'CLI ausente' : (c.chaveDefinida === false && ['gemini', 'openai'].includes(c.adapter) ? 'Sem chave' : 'Incompleto'));
    const statusCls = statusLbl === 'Pronto' ? 'ok' : 'warn';
    return `
      <div class="pop-acc-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px">
          <span style="display:flex;align-items:center;gap:6px;min-width:0">
            <span class="badge-sm" style="background:${esc(c.cor || '#64748b')}">${esc(c.id)}</span>
            <b style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.nome)}</b>
            <span class="st-tag ${statusCls}" style="font-size:10px;padding:1px 6px">${statusLbl}</span>
          </span>
          <span class="mono" style="color:var(--cfg-tx);font-size:11.5px;white-space:nowrap">${(c.tokensUsados || 0).toLocaleString('pt-BR')} tok</span>
        </div>
        ${popUsoModo === 'detalhado' ? `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:var(--cfg-muted)">
            <span class="mono">${esc(c.modelo || c.comando || 'padrao')}</span>
            <span>${orc > 0 ? `${pct}% de ${(orc / 1000).toFixed(0)}k` : 'Ilimitado'}</span>
          </div>
          ${orc > 0 ? `<div style="height:4px;border-radius:3px;background:rgba(255,255,255,0.08);overflow:hidden"><i style="display:block;height:100%;width:${pct}%;background:${esc(c.cor || '#3b82f6')}"></i></div>` : ''}
        ` : ''}
      </div>
    `;
  }).join('') || '<div style="font-size:12px;color:var(--cfg-muted);text-align:center;padding:10px 4px">Conecte uma IA para acompanhar o uso.</div>';

  body.innerHTML = kpisHtml + contasHtml;
}

$('btn-pop-uso-zerar')?.addEventListener('click', () => {
  enviar({ t: 'resetarContadores' });
  atualizarIndicadorSave('Sessão zerada', 'salvo');
});

function renderizarPopoverManter() {
  const atual = configServidor.sistema?.manterAtivo || 'agente';
  $('pop-manter-body')?.querySelectorAll('[data-check]').forEach(el => {
    const ok = el.dataset.check === atual;
    el.className = 'st-tag ' + (ok ? 'ok' : '');
    el.textContent = ok ? 'Ativo' : '';
    el.style.display = ok ? 'inline-flex' : 'none';
  });
}

function renderizarPopoverClis() {
  const body = $('pop-clis-body');
  if (!body) return;
  const clisIa = clisDetectadas.filter(c => c.categoria === 'agente-cli');
  const clisSys = clisDetectadas.filter(c => c.categoria !== 'agente-cli');

  const iaHtml = clisIa.map(c => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.05)" title="${esc(c.instalado ? (c.caminho || c.comando) : (c.installCmd ? 'Instalar: ' + c.installCmd : c.comando))}">
      <div style="min-width:0">
        <div style="font-size:12px;font-weight:600;color:var(--cfg-ink)">${esc(c.nome)}</div>
        <div class="mono" style="font-size:10px;color:var(--cfg-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.instalado ? (c.versao || c.comando) : (c.installCmd || c.comando))}</div>
      </div>
      <span class="st-tag ${c.instalado ? 'ok' : ''}" style="font-size:10px">${c.instalado ? 'Instalado' : 'Não instalado'}</span>
    </div>
  `).join('');

  const sysHtml = clisSys.map(c => `
    <span class="st-tag ${c.instalado ? 'ok' : ''}" style="font-size:10.5px" title="${esc(c.caminho || c.comando)}">${esc(c.nome)}</span>
  `).join('');

  body.innerHTML = `
    <div style="font-size:10px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:var(--cfg-muted);padding:2px 4px 4px">Motores de IA</div>
    ${iaHtml || '<div style="font-size:11.5px;color:var(--cfg-muted);padding:4px">Nenhuma CLI de IA escaneada.</div>'}
    <div style="font-size:10px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:var(--cfg-muted);padding:10px 4px 4px">Ambiente & Editores</div>
    <div class="pop-sys-pills">${sysHtml}</div>
  `;
}

function renderizarPopoverRecursos() {
  const body = $('pop-rec-body');
  if (!body) return;
  const d = recursosSistema;
  if (!d) { body.innerHTML = '<div style="font-size:12px;color:var(--cfg-muted);padding:8px 4px">Coletando telemetria do host…</div>'; return; }
  if (popRecTab === 'portas') {
    const p0 = (d.portas && d.portas[0]) || { porta: configServidor.porta || 4760, bind: '127.0.0.1' };
    const lanStr = `${d.ipLan || ipLan}:${p0.porta}`;
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 4px;font-size:12px">
        <span>Ayllu Server</span>
        <span class="st-tag ok mono">:${esc(p0.porta)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 4px;font-size:12px;color:var(--cfg-sub)">
        <span>Bind de Segurança</span>
        <span class="mono">${esc(p0.bind || '127.0.0.1')}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 4px;font-size:12px;color:var(--cfg-sub)">
        <span>IP LAN</span>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="mono" style="color:var(--cfg-tx)">${esc(lanStr)}</span>
          <button class="cfg-btn" id="btn-copiar-ip-lan" type="button" style="padding:2px 7px;font-size:10.5px">${icone('copy', 11)} Copiar</button>
        </div>
      </div>
    `;
    $('btn-copiar-ip-lan')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(`http://${lanStr}`);
        const bt = $('btn-copiar-ip-lan');
        if (bt) { bt.innerHTML = `${icone('check', 11)} Copiado`; setTimeout(() => { bt.innerHTML = `${icone('copy', 11)} Copiar`; }, 1400); }
      } catch {}
    });
  } else {
    const cpuPct = d.cpuPct ?? 0;
    const ramPct = d.ramTotalMb ? Math.round((d.ramUsadaMb / d.ramTotalMb) * 100) : 0;
    const clsPct = v => v > 92 ? 'val-crit' : (v > 80 ? 'val-warn' : '');
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:4px 0">
        <div class="stat-box"><span>CPU Load</span><b class="${clsPct(cpuPct)}">${cpuPct}%</b><small>${d.cpus ?? 1} núcleos</small></div>
        <div class="stat-box"><span>Memória RAM</span><b class="${clsPct(ramPct)}">${ramPct}%</b><small>${d.ramUsadaMb ?? 0}/${d.ramTotalMb ?? 0} MB</small></div>
        <div class="stat-box"><span>Processo Node</span><b>${d.procMb ?? 0} MB</b><small>Uptime ${d.uptimeSeg ?? 0}s</small></div>
        <div class="stat-box"><span>Subprocessos CLI</span><b>${d.filhosAtivos ?? 0}</b><small>${projetos.length} prédios</small></div>
      </div>
    `;
  }
}

$('sb-btn-uso')?.addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-uso'); });
$('sb-btn-manter')?.addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-manter'); });
$('sb-btn-clis')?.addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-clis'); });
$('sb-btn-recursos')?.addEventListener('click', e => { e.stopPropagation(); alternarPopover('pop-recursos'); });

$('pop-uso-modo')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (!b) return;
  popUsoModo = b.dataset.val;
  atualizarSegmentedUI('pop-uso-modo', popUsoModo);
  renderizarPopoverUso();
});
$('pop-manter-body')?.addEventListener('click', e => {
  const b = e.target.closest('[data-manter]');
  if (!b) return;
  const val = b.dataset.manter;
  enviar({ t: 'definirManterAtivo', valor: val });
  if (rascunho) (rascunho.sistema ||= {}).manterAtivo = val;
  atualizarSegmentedUI('seg-manter-ativo', val);
  atualizarSegmentedUI('seg-ag-keepawake', val);
  fecharTodosPopovers();
});
$('pop-clis-refresh')?.addEventListener('click', () => enviar({ t: 'escanearClis' }));
$('pop-rec-tabs')?.addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (!b) return;
  popRecTab = b.dataset.tab;
  $('pop-rec-tabs').querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('ativo', x.dataset.tab === popRecTab));
  renderizarPopoverRecursos();
});

document.addEventListener('click', e => {
  if (!e.target.closest('.sb-popover') && !e.target.closest('#cfg-statusbar') && !e.target.closest('.topbar-ias-pop') && !e.target.closest('#btn-topbar-ias')) fecharTodosPopovers();
});

// =========================================================================
// CONSOLE & TERMINAL INTEGRADO + GAVETA INFERIOR + SESSÕES (Fiel aos frames f03/f05)
// =========================================================================
let termAbaAtiva = 'console', termTabSeq = 1;
const termHistorico = {
  console: [
    `Ayllu Console · conectado em 127.0.0.1:4760`,
    'Digite "help" para listar comandos locais ou "run <pedido>" para despachar ao Diretor Geral.'
  ],
  cli: [
    '[CLI] Aguardando saídas de agentes e execuções locais…'
  ]
};

function renderizarSessoesTerminal() {
  const lista = $('term-sess-lista'), cnt = $('term-sess-count');
  if (!lista || !cnt) return;
  cnt.textContent = `Sessões (${projetos.length})`;
  lista.innerHTML = '';
  for (const p of projetos) {
    const row = document.createElement('div');
    row.className = 'term-sess-row';
    row.innerHTML = `
      <span class="term-dot-on" style="background:${p.trabalhandoQtd > 0 ? '#34d399' : '#71717a'}"></span>
      <span class="mono" style="color:var(--cfg-tx);min-width:160px">ayllu/${esc(p.id)}</span>
      <span class="mono" style="color:var(--cfg-muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.pasta)} · ${p.trabalhandoQtd > 0 ? `${p.trabalhandoQtd} ativo(s)` : 'pronto'}</span>
      <button class="sb-btn" type="button" title="Abrir console neste edifício">${icone('terminal', 12)}</button>
    `;
    row.querySelector('button').onclick = () => {
      projetoAtivoId = p.id;
      sincronizarContextoProjetoUI();
      alternarGavetaTerminal(true);
    };
    lista.append(row);
  }
}

function ansiParaHtmlSeguro(txt) {
  const cores = { 30: '#71717a', 31: '#f87171', 32: '#34d399', 33: '#fbbf24', 34: '#60a5fa', 35: '#c084fc', 36: '#22d3ee', 37: '#f4f4f5', 90: '#71717a', 91: '#fca5a5', 92: '#6ee7b7', 93: '#fde68a', 94: '#93c5fd', 96: '#67e8f9' };
  let aberto = false;
  const html = esc(String(txt || '')).replace(/\x1b\[([0-9;]*)m/g, (_, seq) => {
    const codes = seq.split(';').map(Number);
    if (codes.includes(0) || seq === '') {
      if (aberto) { aberto = false; return '</span>'; }
      return '';
    }
    const cor = codes.map(c => cores[c]).find(Boolean);
    const bold = codes.includes(1);
    const st = [cor ? `color:${cor}` : '', bold ? 'font-weight:600' : ''].filter(Boolean).join(';');
    if (!st) return '';
    const pref = aberto ? '</span>' : '';
    aberto = true;
    return `${pref}<span style="${st}">`;
  });
  return aberto ? html + '</span>' : html;
}

function renderizarSaidaTerminal() {
  const out = $('term-drawer-out');
  if (!out) return;
  if (termAbaAtiva === 'cli') {
    const p = projetoAtivo();
    const linhas = (p?.logs || []).slice(-35).map(l => `\x1b[90m[${l.h || '--:--'}]\x1b[0m \x1b[36m${l.nome || 'Sistema'}\x1b[0m (${l.salaNome || 'Cidade'}): ${l.msg}`);
    out.innerHTML = ansiParaHtmlSeguro(linhas.length ? linhas.join('\n') : termHistorico.cli.join('\n'));
  } else {
    out.innerHTML = ansiParaHtmlSeguro((termHistorico[termAbaAtiva] || []).join('\n'));
  }
  out.scrollTop = out.scrollHeight;
  if ($('term-prompt-lbl')) $('term-prompt-lbl').textContent = `ayllu@${projetoAtivo()?.id || 'cidade'} $`;
}

// =========================================================================
// JANELA FLUTUANTE PERSISTENTE (TERMINAL, NOTAS MARKDOWN, NAVEGADOR)
// =========================================================================
const fwState = {
  aberta: false,
  expandida: false,
  posInit: false,
  x: 160,
  y: 96,
  w: 680,
  h: 460,
  seq: 0,
  ativaId: null,
  tabs: [] // { id, tipo: 'launcher'|'terminal'|'markdown'|'abrir-md'|'browser', titulo, ... }
};

function fwAtualizarFabBadge() {
  const fab = $('btn-fw-toggle');
  if (!fab) return;
  const temConteudo = fwState.tabs.some(t => t.tipo !== 'launcher');
  fab.classList.toggle('tem-abas', temConteudo);
}

function fwAplicarGeometria() {
  const win = $('fw-window');
  if (!win) return;
  if (!fwState.posInit) {
    fwState.w = Math.min(680, Math.max(400, window.innerWidth - 80));
    fwState.h = Math.min(460, Math.max(280, window.innerHeight - 120));
    fwState.x = Math.max(16, Math.round((window.innerWidth - fwState.w) / 2));
    fwState.y = Math.max(54, Math.round((window.innerHeight - fwState.h) / 2));
    fwState.posInit = true;
  }
  const largura = Math.min(fwState.w, Math.max(1, window.innerWidth - 16));
  const altura = Math.min(fwState.h, Math.max(1, window.innerHeight - 56));
  const maxX = Math.max(8, window.innerWidth - largura - 8);
  const maxY = Math.max(48, window.innerHeight - altura - 8);
  fwState.x = Math.min(maxX, Math.max(8, fwState.x));
  fwState.y = Math.min(maxY, Math.max(48, fwState.y));
  win.style.left = `${fwState.x}px`;
  win.style.top = `${fwState.y}px`;
  win.style.width = `${largura}px`;
  win.style.height = `${altura}px`;
}

window.addEventListener('resize', () => {
  if (fwState.aberta) fwAplicarGeometria();
});

function fwAbrirJanela(forcar = null) {
  const win = $('fw-window');
  if (!win) return;
  const abrir = forcar === null ? !fwState.aberta : Boolean(forcar);
  const devolverFoco = !abrir && win.contains(document.activeElement);
  fwState.aberta = abrir;
  win.classList.toggle('aberta', abrir);
  win.setAttribute('aria-hidden', String(!abrir));
  $('btn-fw-toggle')?.setAttribute('aria-expanded', String(abrir));
  if (devolverFoco) $('btn-fw-toggle')?.focus();
  if (abrir) {
    fwAplicarGeometria();
    if (!fwState.tabs.length) fwCriarAbaLauncher();
    else fwRenderizarTudo();
  }
  fwAtualizarFabBadge();
}

function fwIconeAba(tipo) {
  if (tipo === 'terminal') return 'terminal';
  if (tipo === 'markdown' || tipo === 'abrir-md') return 'fileCode';
  if (tipo === 'browser') return 'globe';
  return 'plus';
}

function fwCriarAbaLauncher() {
  const existente = fwState.tabs.find(t => t.tipo === 'launcher');
  if (existente) { fwState.ativaId = existente.id; fwRenderizarTudo(); return existente; }
  fwState.seq++;
  const tab = { id: `fw_${fwState.seq}`, tipo: 'launcher', titulo: 'Nova aba' };
  fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  return tab;
}

function fwCriarAbaTerminal(substituirLauncher = true) {
  fwState.seq++;
  const num = fwState.tabs.filter(t => t.tipo === 'terminal').length + 1;
  const sid = `fw_term_${fwState.seq}`;
  termHistorico[sid] = [`Sessão Terminal ${num} em ${projetoAtivo()?.pasta || 'workspace local'}`];
  const tab = { id: sid, tipo: 'terminal', titulo: `Terminal ${num}`, hist: [], histIdx: -1 };
  const idxL = substituirLauncher ? fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher') : -1;
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  setTimeout(() => $('fw-term-input')?.focus(), 20);
  return tab;
}

function fwCriarAbaMarkdown(opts = {}) {
  fwState.seq++;
  const tab = {
    id: `fw_md_${fwState.seq}`,
    tipo: 'markdown',
    titulo: opts.nome || `nota-${fwState.seq}.md`,
    caminho: opts.caminho || '',
    nome: opts.nome || `nota-${fwState.seq}.md`,
    conteudo: opts.conteudo ?? `# Nova Nota\n\n`,
    modo: 'editar',
    status: ''
  };
  const idxL = fwState.tabs.findIndex(t => t.id === fwState.ativaId && (t.tipo === 'launcher' || t.tipo === 'abrir-md'));
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  setTimeout(() => $('fw-md-textarea')?.focus(), 20);
  return tab;
}

function fwCriarAbaAbrirMd() {
  fwState.seq++;
  const tab = { id: `fw_openmd_${fwState.seq}`, tipo: 'abrir-md', titulo: 'Abrir Markdown', itens: null, base: '' };
  const idxL = fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher');
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  enviar({ t: 'listarNotasMd', projetoId: projetoAtivoId, tabId: tab.id });
  return tab;
}

function validarUrlBrowserFlutuante(urlBruta) {
  const raw = String(urlBruta || '').trim();
  if (!raw) return { ok: false, motivo: 'Informe uma URL externa http:// ou https://.' };
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) && !/^https?:/i.test(raw)) {
    return { ok: false, motivo: 'Esquema bloqueado por seguranca (permitido apenas http:// ou https://).' };
  }
  const normalizada = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed;
  try {
    parsed = new URL(normalizada);
  } catch {
    return { ok: false, motivo: 'URL invalida.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, motivo: 'Apenas URLs http:// ou https:// sao permitidas.' };
  }
  if (parsed.origin === window.location.origin) {
    return { ok: false, motivo: 'Navegacao para a propria origem do Ayllu bloqueada por seguranca.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host.startsWith('127.') ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0.0.0.0'
  ) {
    return { ok: false, motivo: `Acesso a endereco local (${host}) bloqueado no navegador flutuante por seguranca.` };
  }
  return { ok: true, url: parsed.href, host: parsed.host };
}

function fwCriarAbaBrowser(urlInicial = '') {
  fwState.seq++;
  const valid = urlInicial ? validarUrlBrowserFlutuante(urlInicial) : { ok: false, motivo: '' };
  const tab = {
    id: `fw_web_${fwState.seq}`,
    tipo: 'browser',
    titulo: valid.ok ? valid.host : 'Navegador',
    url: valid.ok ? valid.url : '',
    erroSeguranca: urlInicial && !valid.ok ? valid.motivo : ''
  };
  const idxL = fwState.tabs.findIndex(t => t.id === fwState.ativaId && t.tipo === 'launcher');
  if (idxL >= 0) fwState.tabs[idxL] = tab;
  else fwState.tabs.push(tab);
  fwState.ativaId = tab.id;
  fwRenderizarTudo();
  return tab;
}

function fwFecharAba(tabId) {
  const idx = fwState.tabs.findIndex(t => t.id === tabId);
  if (idx < 0) return;
  fwState.tabs.splice(idx, 1);
  if (!fwState.tabs.length) {
    fwState.ativaId = null;
    fwAbrirJanela(false);
    return;
  }
  if (fwState.ativaId === tabId) {
    fwState.ativaId = fwState.tabs[Math.max(0, idx - 1)].id;
  }
  fwRenderizarTudo();
}

function fwAtualizarTerminalSaida(sid) {
  const aba = fwState.tabs.find(t => t.id === fwState.ativaId && t.tipo === 'terminal');
  if (!aba || aba.id !== sid) return;
  const out = $('fw-term-out');
  if (!out) return;
  out.innerHTML = ansiParaHtmlSeguro((termHistorico[sid] || []).join('\n'));
  out.scrollTop = out.scrollHeight;
}

function fwReceberListaNotas(m) {
  const tab = fwState.tabs.find(t => t.id === m.tabId && t.tipo === 'abrir-md') || fwState.tabs.find(t => t.tipo === 'abrir-md');
  if (!tab) return;
  tab.itens = m.itens || [];
  tab.base = m.base || 'Ayllu';
  if (fwState.ativaId === tab.id) fwRenderizarCorpo();
}

function fwReceberConteudoNota(m) {
  if (!m.ok) { atualizarIndicadorSave(m.erro || 'Erro ao abrir nota', 'erro'); return; }
  fwCriarAbaMarkdown({ caminho: m.caminho, nome: m.nome, conteudo: m.conteudo || '' });
}

function fwReceberNotaSalva(m) {
  const tab = fwState.tabs.find(t => t.id === m.tabId && t.tipo === 'markdown');
  if (!tab) return;
  if (m.ok) {
    tab.caminho = m.caminho;
    tab.nome = m.nome;
    tab.titulo = m.nome;
    tab.status = `Salvo em ${m.caminho}`;
  } else {
    tab.status = `Erro: ${m.erro || 'falha ao salvar'}`;
  }
  if (fwState.ativaId === tab.id) fwRenderizarTudo();
}

function fwRenderizarAbas() {
  const cont = $('fw-tabs');
  if (!cont) return;
  const foco = cont.contains(document.activeElement) ? document.activeElement : null;
  const idFocado = foco?.closest('[data-fw-tab]')?.dataset.fwTab;
  const seletorFoco = foco?.classList.contains('fw-tab-x') ? '.fw-tab-x' : '.fw-tab';
  cont.innerHTML = '';
  for (const t of fwState.tabs) {
    const ativa = t.id === fwState.ativaId;
    const grupo = document.createElement('div');
    grupo.className = 'fw-tab-group' + (ativa ? ' ativa' : '');
    grupo.dataset.fwTab = t.id;

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fw-tab';
    b.setAttribute('aria-pressed', String(ativa));
    b.innerHTML = `${icone(fwIconeAba(t.tipo), 12)}<span class="fw-tab-lbl">${esc(t.titulo)}</span>`;
    b.onclick = () => {
      fwState.ativaId = t.id;
      fwRenderizarTudo();
    };

    const fechar = document.createElement('button');
    fechar.type = 'button';
    fechar.className = 'fw-tab-x';
    fechar.title = 'Fechar aba';
    fechar.setAttribute('aria-label', `Fechar aba ${t.titulo}`);
    fechar.innerHTML = icone('close', 11);
    fechar.onclick = () => fwFecharAba(t.id);
    grupo.append(b, fechar);
    cont.append(grupo);
  }
  if (idFocado) {
    const mesmoControle = cont.querySelector(`[data-fw-tab="${CSS.escape(idFocado)}"] ${seletorFoco}`);
    (mesmoControle || cont.querySelector('.ativa .fw-tab'))?.focus();
  }
  fwAtualizarFabBadge();
}

function fwRenderizarCorpo() {
  const body = $('fw-body');
  if (!body) return;
  const tab = fwState.tabs.find(t => t.id === fwState.ativaId);
  if (!tab) { body.innerHTML = ''; return; }

  if (tab.tipo === 'launcher') {
    body.innerHTML = `
      <div class="fw-launcher">
        <div class="fw-launcher-head"><span>Abrir ferramenta</span><span>${esc(projetoAtivo()?.nome || 'Workspace local')}</span></div>
        <button type="button" class="fw-launcher-item" data-fw-act="terminal">
          <span class="fw-launcher-left">${icone('terminal', 14)}<span>Novo Terminal</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} T</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="new-md">
          <span class="fw-launcher-left">${icone('fileCode', 14)}<span>Nova Nota Markdown</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} M</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="open-md">
          <span class="fw-launcher-left">${icone('folder', 14)}<span>Abrir Nota Markdown</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} O</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="browser">
          <span class="fw-launcher-left">${icone('globe', 14)}<span>Novo Navegador</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} B</span>
        </button>
        <button type="button" class="fw-launcher-item" data-fw-act="minimize">
          <span class="fw-launcher-left">${icone('minus', 14)}<span>Minimizar</span></span>
          <span class="fw-launcher-kbd">${MOD_KEY} W</span>
        </button>
      </div>
    `;
    body.querySelectorAll('[data-fw-act]').forEach(btn => {
      btn.onclick = () => {
        const a = btn.dataset.fwAct;
        if (a === 'terminal') fwCriarAbaTerminal();
        else if (a === 'new-md') fwCriarAbaMarkdown();
        else if (a === 'open-md') fwCriarAbaAbrirMd();
        else if (a === 'browser') fwCriarAbaBrowser();
        else if (a === 'minimize') fwAbrirJanela(false);
      };
    });
    return;
  }

  if (tab.tipo === 'terminal') {
    const promptLbl = `ayllu@${projetoAtivo()?.id || 'cidade'} $`;
    body.innerHTML = `
      <div class="fw-subbar">
        <span class="mono" style="font-size:11px;color:#8e8e98;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(projetoAtivo()?.pasta || 'Diretório local')}</span>
        <button type="button" class="fw-quick-chip" id="fw-term-limpar">Limpar</button>
        <button type="button" class="fw-quick-chip" id="fw-term-sys">Terminal externo</button>
      </div>
      <div class="fw-term-out" id="fw-term-out"></div>
      <div class="fw-term-in">
        <span class="fw-term-prompt">${esc(promptLbl)}</span>
        <input id="fw-term-input" type="text" placeholder="Digite um comando (ex.: ls, git status, npm test) ou help…" autocomplete="off">
      </div>
    `;
    fwAtualizarTerminalSaida(tab.id);
    $('fw-term-limpar').onclick = () => { termHistorico[tab.id] = []; fwAtualizarTerminalSaida(tab.id); };
    $('fw-term-sys').onclick = () => enviar({ t: 'abrirExterno', projetoId: projetoAtivoId, app: 'terminal' });
    const inp = $('fw-term-input');
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowUp') {
        if (!tab.hist.length) return;
        e.preventDefault();
        tab.histIdx = tab.histIdx <= 0 ? tab.hist.length - 1 : tab.histIdx - 1;
        inp.value = tab.hist[tab.histIdx] || '';
        return;
      }
      if (e.key === 'ArrowDown') {
        if (!tab.hist.length) return;
        e.preventDefault();
        tab.histIdx = tab.histIdx >= tab.hist.length - 1 ? -1 : tab.histIdx + 1;
        inp.value = tab.histIdx < 0 ? '' : (tab.hist[tab.histIdx] || '');
        return;
      }
      if (e.key !== 'Enter') return;
      const cmd = inp.value.trim();
      inp.value = '';
      if (!cmd) return;
      tab.hist.push(cmd);
      tab.histIdx = -1;
      const buf = (termHistorico[tab.id] ||= []);
      buf.push(`$ ${cmd}`);
      const low = cmd.toLowerCase();
      if (low === 'clear') {
        termHistorico[tab.id] = [];
      } else if (low === 'help') {
        buf.push('Comandos internos: status · projetos · clis · clear · ou qualquer comando real do sistema.');
      } else if (low === 'status') {
        buf.push(`Ayllu: ${projetos.length} projetos · ${Object.keys(ag).length} agentes · http://127.0.0.1:${configServidor.porta || 4760}`);
      } else if (low === 'projetos') {
        projetos.forEach(p => buf.push(`  [Lote ${p.lote + 1}] ${p.nome} -> ${p.pasta}`));
      } else if (low === 'clis') {
        clisDetectadas.forEach(c => buf.push(`  ${c.instalado ? '[OK]' : '[--]'} ${c.nome} (${c.comando})`));
      } else {
        enviar({ t: 'executarTerminal', projetoId: projetoAtivoId, sessaoId: tab.id, comando: cmd });
      }
      fwAtualizarTerminalSaida(tab.id);
    });
    return;
  }

  if (tab.tipo === 'markdown') {
    body.innerHTML = `
      <div class="fw-subbar">
        <input type="text" class="fw-url-in" id="fw-md-nome" value="${esc(tab.caminho || tab.nome)}" placeholder="nota.md" style="max-width:240px">
        <button type="button" class="fw-quick-chip" id="fw-md-modo">${tab.modo === 'editar' ? 'Visualizar' : 'Editar'}</button>
        <button type="button" class="btn-primario-white" id="fw-md-salvar" style="height:24px;padding:0 10px;font-size:11px">Salvar</button>
        <span class="mono" style="font-size:10.5px;color:#8e8e98;margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(tab.status || '')}</span>
      </div>
      ${tab.modo === 'editar'
        ? `<textarea class="fw-md-editor" id="fw-md-textarea" placeholder="Escreva sua nota em Markdown…"></textarea>`
        : `<div class="fw-md-preview">${renderizarMarkdownSeguro(tab.conteudo || '')}</div>`}
    `;
    const ta = $('fw-md-textarea');
    if (ta) {
      ta.value = tab.conteudo || '';
      ta.oninput = () => { tab.conteudo = ta.value; };
    }
    $('fw-md-nome').oninput = e => {
      tab.nome = e.target.value.trim();
      tab.caminho = tab.nome.includes('/') ? tab.nome : '';
      tab.titulo = tab.nome.split('/').pop() || 'nota.md';
      fwRenderizarAbas();
    };
    $('fw-md-modo').onclick = () => {
      tab.modo = tab.modo === 'editar' ? 'preview' : 'editar';
      fwRenderizarCorpo();
    };
    $('fw-md-salvar').onclick = () => {
      enviar({ t: 'salvarNotaMd', projetoId: projetoAtivoId, tabId: tab.id, caminho: tab.caminho, nome: tab.nome, conteudo: tab.conteudo });
    };
    return;
  }

  if (tab.tipo === 'abrir-md') {
    if (tab.itens === null) {
      body.innerHTML = '<div class="chat-empty" style="margin:auto;text-align:center">Listando arquivos Markdown…</div>';
      return;
    }
    if (!tab.itens.length) {
      body.innerHTML = `
        <div class="chat-empty" style="margin:auto;text-align:center;max-width:300px">
          <b>Nenhum arquivo .md encontrado</b>
          <span>Crie sua primeira nota em ${esc(tab.base || 'Ayllu')}.</span>
          <button type="button" class="btn-primario-white" id="fw-openmd-criar" style="margin:6px auto 0">Nova Nota Markdown</button>
        </div>
      `;
      $('fw-openmd-criar')?.addEventListener('click', () => fwCriarAbaMarkdown());
      return;
    }
    body.innerHTML = `
      <div class="fw-subbar">
        <span style="font-size:11.5px;color:#a1a1aa;flex:1">Arquivos Markdown em ${esc(tab.base || 'workspace')}</span>
        <button type="button" class="fw-quick-chip" id="fw-openmd-refresh">Atualizar</button>
      </div>
      <div class="fw-md-list">
        ${tab.itens.map((it, i) => `
          <button type="button" class="fw-md-row" data-md-idx="${i}">
            <span style="display:inline-flex;align-items:center;gap:8px">${icone('fileCode', 13)}<span>${esc(it.caminho)}</span></span>
            <span class="mono" style="font-size:10.5px;color:#71717a">${esc(it.origem)}</span>
          </button>
        `).join('')}
      </div>
    `;
    $('fw-openmd-refresh').onclick = () => enviar({ t: 'listarNotasMd', projetoId: projetoAtivoId, tabId: tab.id });
    body.querySelectorAll('[data-md-idx]').forEach(b => {
      b.onclick = () => {
        const it = tab.itens[Number(b.dataset.mdIdx)];
        if (it) enviar({ t: 'lerNotaMd', projetoId: projetoAtivoId, tabId: tab.id, caminho: it.caminho });
      };
    });
    return;
  }

  if (tab.tipo === 'browser') {
    const srcInicial = tab.url ? validarUrlBrowserFlutuante(tab.url) : { ok: false };
    const iframeSrc = srcInicial.ok ? srcInicial.url : 'about:blank';
    const avisoVisivel = tab.erroSeguranca ? 'block' : 'none';
    body.innerHTML = `
      <div class="fw-subbar">
        <input type="text" class="fw-url-in" id="fw-web-url" value="${esc(tab.url || '')}" placeholder="https://github.com/bieuzl/ayllu">
        <button type="button" class="fw-icon-btn" id="fw-web-reload" title="Recarregar">${icone('refresh', 12)}</button>
        <button type="button" class="fw-icon-btn" id="fw-web-ext" title="Abrir fora">${icone('external', 12)}</button>
      </div>
      <div id="fw-web-aviso" style="display:${avisoVisivel};padding:8px 12px;font-size:11.5px;color:#fcd34d;background:rgba(245,158,11,0.1);border-bottom:1px solid rgba(245,158,11,0.28)">${esc(tab.erroSeguranca || '')}</div>
      <iframe class="fw-iframe" id="fw-web-frame" src="${esc(iframeSrc)}" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>
    `;
    const irUrl = (u) => {
      const check = validarUrlBrowserFlutuante(u);
      const fr = $('fw-web-frame');
      const aviso = $('fw-web-aviso');
      if (!check.ok) {
        tab.erroSeguranca = check.motivo;
        tab.url = '';
        tab.titulo = 'Navegador';
        if (aviso) {
          aviso.textContent = check.motivo;
          aviso.style.display = 'block';
        }
        if (fr) fr.src = 'about:blank';
        fwRenderizarAbas();
        return;
      }
      tab.erroSeguranca = '';
      tab.url = check.url;
      tab.titulo = check.host || 'Navegador';
      if (aviso) {
        aviso.textContent = '';
        aviso.style.display = 'none';
      }
      fwRenderizarAbas();
      if (fr) fr.src = check.url;
      if ($('fw-web-url')) $('fw-web-url').value = check.url;
    };
    $('fw-web-url').addEventListener('keydown', e => { if (e.key === 'Enter') irUrl(e.target.value); });
    $('fw-web-reload').onclick = () => {
      const check = validarUrlBrowserFlutuante(tab.url);
      const fr = $('fw-web-frame');
      if (fr) fr.src = check.ok ? check.url : 'about:blank';
    };
    $('fw-web-ext').onclick = () => {
      const check = validarUrlBrowserFlutuante(tab.url);
      if (check.ok) window.open(check.url, '_blank', 'noopener,noreferrer');
    };
  }
}

function fwRenderizarTudo() {
  fwRenderizarAbas();
  fwRenderizarCorpo();
}

function alternarGavetaTerminal(forcar = null) {
  const abrir = forcar === null ? !fwState.aberta : Boolean(forcar);
  if (!abrir) { fwAbrirJanela(false); return; }
  fwAbrirJanela(true);
  const abaTerm = fwState.tabs.find(t => t.tipo === 'terminal');
  if (abaTerm) { fwState.ativaId = abaTerm.id; fwRenderizarTudo(); setTimeout(() => $('fw-term-input')?.focus(), 20); }
  else fwCriarAbaTerminal();
}

$('btn-fw-toggle')?.addEventListener('click', () => fwAbrirJanela());
$('fw-btn-add')?.addEventListener('click', () => fwCriarAbaLauncher());
$('fw-btn-min')?.addEventListener('click', () => fwAbrirJanela(false));
$('fw-btn-max')?.addEventListener('click', () => {
  fwState.expandida = !fwState.expandida;
  $('fw-window')?.classList.toggle('expandida', fwState.expandida);
});
$('btn-abrir-gaveta-term')?.addEventListener('click', () => alternarGavetaTerminal(true));
$('btn-term-sess-refresh')?.addEventListener('click', () => {
  renderizarSessoesTerminal();
  atualizarIndicadorSave('Sessões sincronizadas', 'salvo');
});

// Arrastar pela barra superior da Janela Flutuante
let fwDrag = null;
$('fw-titlebar')?.addEventListener('mousedown', e => {
  if (e.target.closest('button')) return;
  if (fwState.expandida) return;
  e.preventDefault();
  fwDrag = { sx: e.clientX, sy: e.clientY, ox: fwState.x, oy: fwState.y };
});
// Redimensionar pelas 8 bordas/cantos
let fwResize = null;
$('fw-window')?.querySelectorAll('.fw-resize').forEach(h => {
  h.addEventListener('mousedown', e => {
    if (fwState.expandida) return;
    e.preventDefault();
    e.stopPropagation();
    fwResize = { dir: h.dataset.r, sx: e.clientX, sy: e.clientY, ox: fwState.x, oy: fwState.y, ow: fwState.w, oh: fwState.h };
  });
});
window.addEventListener('mousemove', e => {
  if (fwDrag) {
    fwState.x = fwDrag.ox + (e.clientX - fwDrag.sx);
    fwState.y = fwDrag.oy + (e.clientY - fwDrag.sy);
    fwAplicarGeometria();
  } else if (fwResize) {
    const dx = e.clientX - fwResize.sx, dy = e.clientY - fwResize.sy;
    const d = fwResize.dir;
    let nx = fwResize.ox, ny = fwResize.oy, nw = fwResize.ow, nh = fwResize.oh;
    if (d.includes('e')) nw = Math.max(400, fwResize.ow + dx);
    if (d.includes('s')) nh = Math.max(280, fwResize.oh + dy);
    if (d.includes('w')) { nw = Math.max(400, fwResize.ow - dx); nx = fwResize.ox + (fwResize.ow - nw); }
    if (d.includes('n')) { nh = Math.max(280, fwResize.oh - dy); ny = fwResize.oy + (fwResize.oh - nh); }
    fwState.x = nx; fwState.y = ny; fwState.w = nw; fwState.h = nh;
    fwAplicarGeometria();
  }
});
window.addEventListener('mouseup', () => { fwDrag = null; fwResize = null; });

// Atalhos de teclado da Janela Flutuante quando aberta (⌘ no macOS / Ctrl no Windows/Linux)
document.addEventListener('keydown', e => {
  if (!fwState.aberta || e.defaultPrevented || e.isComposing || emCampoEditavel(e) ||
      document.querySelector('dialog[open]') || obterModalLegadoAberto()) return;
  const mod = EH_MAC ? e.metaKey : e.ctrlKey;
  if (!mod || e.shiftKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 't') { e.preventDefault(); fwCriarAbaTerminal(); }
  else if (k === 'm') { e.preventDefault(); fwCriarAbaMarkdown(); }
  else if (k === 'o') { e.preventDefault(); fwCriarAbaAbrirMd(); }
  else if (k === 'b') { e.preventDefault(); fwCriarAbaBrowser(); }
  else if (k === 'w') { e.preventDefault(); fwAbrirJanela(false); }
});

// =========================================================================
// COMMAND PALETTE (Cmd+K / Ctrl+K)
// =========================================================================
let cmdkItens = [], cmdkIdx = 0;

function montarItensCommandPalette(filtro = '') {
  const q = filtro.toLowerCase().trim();
  const itens = [];

  // Ações rápidas
  itens.push({ grp: 'Ações Rápidas', ico: 'terminal', titulo: 'Alternar Terminal Embutido', sub: 'Abrir ou fechar gaveta de terminal', run: () => alternarGavetaTerminal() });
  itens.push({ grp: 'Ações Rápidas', ico: 'map', titulo: 'Visão Panorâmica da Cidade', sub: 'Atalho P', run: () => { alternarSuperficie('campus'); mostrarVisaoPanoramicaCidade(true); } });

  // Projetos / Edifícios
  for (const p of projetos) {
    itens.push({ grp: 'Projetos & Edifícios', ico: 'building', titulo: p.nome, sub: `Lote ${p.lote + 1} · ${p.pasta}`, run: () => { alternarSuperficie('campus'); focarPredio(p.id, true); } });
  }

  // Seções de Configuração
  document.querySelectorAll('.cfg-nav-item[data-pane]').forEach(b => {
    const tit = b.querySelector('.nav-lbl')?.textContent?.trim();
    if (!tit) return;
    itens.push({ grp: 'Configurações', ico: 'sliders', titulo: tit, sub: 'Central / ' + tit, run: () => alternarSuperficie('config', b.dataset.pane) });
  });

  // Atalhos de Prompt
  for (const c of (configServidor.comandosRapidos || [])) {
    itens.push({
      grp: 'Atalhos de Prompt', ico: 'command', titulo: c.titulo, sub: (c.prompt || '').slice(0, 60),
      run: () => {
        alternarSuperficie('campus');
        if (c.salaAlvo && [...$('sala-alvo').options].some(o => o.value === c.salaAlvo)) $('sala-alvo').value = c.salaAlvo;
        $('t').value = c.prompt || '';
        focarCompositorChat();
      }
    });
  }

  return itens.filter(it => !q || `${it.titulo} ${it.sub} ${it.grp}`.toLowerCase().includes(q));
}

function renderizarCommandPalette() {
  const list = $('cmdk-list');
  if (!list) return;
  cmdkItens = montarItensCommandPalette($('cmdk-input')?.value || '');
  if (cmdkIdx >= cmdkItens.length) cmdkIdx = 0;
  list.innerHTML = '';
  if (!cmdkItens.length) {
    list.innerHTML = '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--cfg-muted)">Nenhum comando encontrado.</div>';
    return;
  }
  let ultGrp = '';
  cmdkItens.forEach((it, idx) => {
    if (it.grp !== ultGrp) {
      ultGrp = it.grp;
      const g = document.createElement('div');
      g.className = 'cmdk-grp';
      g.textContent = it.grp;
      list.append(g);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmdk-item' + (idx === cmdkIdx ? ' ativo' : '');
    b.innerHTML = `<span class="cmdk-item-l">${icone(it.ico, 14)} <span>${esc(it.titulo)}</span></span><small>${esc(it.sub)}</small>`;
    b.onclick = () => { $('modal-cmdk').style.display = 'none'; it.run(); };
    list.append(b);
  });
}

function abrirCommandPalette() {
  const m = $('modal-cmdk');
  if (!m) return;
  m.style.display = 'grid';
  cmdkIdx = 0;
  if ($('cmdk-input')) { $('cmdk-input').value = ''; $('cmdk-input').focus(); }
  renderizarCommandPalette();
}

$('cmdk-input')?.addEventListener('input', () => { cmdkIdx = 0; renderizarCommandPalette(); });
$('cmdk-input')?.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); cmdkIdx = Math.min(cmdkItens.length - 1, cmdkIdx + 1); renderizarCommandPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); cmdkIdx = Math.max(0, cmdkIdx - 1); renderizarCommandPalette(); }
  else if (e.key === 'Enter' && cmdkItens[cmdkIdx]) { e.preventDefault(); $('modal-cmdk').style.display = 'none'; cmdkItens[cmdkIdx].run(); }
});
$('modal-cmdk')?.addEventListener('click', e => { if (e.target === $('modal-cmdk')) $('modal-cmdk').style.display = 'none'; });

// Controles segmentados do Terminal & Filtro visual de Módulos Extras
['seg-term-scroll', 'seg-term-alt', 'seg-plugin-filtro'].forEach(id => {
  $(id)?.addEventListener('click', e => {
    const b = e.target.closest('.seg-btn');
    if (!b) return;
    $(id).querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('ativo', x === b));
  });
});

document.querySelectorAll('.plugin-cat-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.plugin-cat-btn').forEach(x => x.classList.toggle('ativo', x === btn));
  });
});

$('inp-busca-plugins')?.addEventListener('input', e => {
  const q = e.target.value.toLowerCase().trim();
  document.querySelectorAll('#pane-plugins .plugin-card').forEach(card => {
    card.style.display = !q || card.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
});

// =========================================================================
// RENDERIZAÇÃO 60 FPS DA CIDADE, TELHADOS INTELIGENTES E MINIMAPA URBANO
// =========================================================================
function destinoIdeal(a) {
  if (a.estado === 'dormindo' && a.cama) return a.cama;
  if (a.estado === 'cansado' && a.postoCopa) return a.postoCopa;
  return a.mesa;
}

function passoAgente(a, t, reduzirMovimento) {
  if (a.wait && t < a.wait) { a.walk = 0; return; }
  a.wait = 0;
  let p = a.q[0];
  if (!p) {
    const d = destinoIdeal(a);
    if (d && Math.hypot(d[0] - a.x, d[1] - a.y) > 4) {
      const proj = projetos.find(x => x.id === a.projetoId);
      const geom = proj ? geometriasPorLote.get(proj.lote) : null;
      a.q = calcularRotaNoPredio(a.x, a.y, d[0], d[1], geom);
      p = a.q[0];
    } else {
      a.walk = 0; a.carry = 0; return;
    }
  }
  if (!p) return;
  if (p.w) { a.wait = t + p.w; a.q.shift(); a.carry = 0; return; }
  if (reduzirMovimento) {
    // Salta os pontos intermediários e mantém as pausas e o estado da tarefa.
    while (a.q[1] && !a.q[1].w) a.q.shift();
    [a.x, a.y] = a.q.shift();
    a.walk = 0;
    return;
  }
  const multVel = Math.max(0.4, Number(configServidor.simulacao?.velocidadeBonecos ?? 1));
  const dx = p[0] - a.x, dy = p[1] - a.y, dist = Math.hypot(dx, dy);
  const vel = (a.carry === 2 ? 3.5 : 2.8) * multVel;
  if (dist <= vel) { a.x = p[0]; a.y = p[1]; a.q.shift(); }
  else { a.x += (dx / dist) * vel; a.y += (dy / dist) * vel; a.walk = 1; }
}

function desenharCoroaPixel(c2d, x, y) {
  c2d.fillStyle = '#facc15';
  c2d.fillRect(x, y + 4, 9, 3);
  c2d.fillRect(x, y + 1, 2, 3);
  c2d.fillRect(x + 3.5, y, 2, 4);
  c2d.fillRect(x + 7, y + 1, 2, 3);
}

function desenharPlacasSalasPredio(proj, geom) {
  ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
  for (const s of (proj.salas || [])) {
    const r = geom.salasMundo[s.id];
    if (!r) continue;
    const vip = s.id === 'presidencia';
    const membros = Object.values(ag).filter(a => {
      if (a.projetoId !== proj.id) return false;
      const sv = a.estado === 'dormindo' ? 'lounge' : (a.estado === 'cansado' ? 'copa' : a.sala);
      return sv === s.id;
    });
    const ativo = membros.some(a => a.estado === 'trabalhando' || a.statusTipo === 'work');
    const padCoroa = vip ? 13 : 0;
    const wTxt = Math.ceil(ctx.measureText(`${s.nome}  ${membros.length}`).width);
    const w = wTxt + 28 + padCoroa;
    const bx = r.x + (r.w - w) / 2, by = r.y - 13;

    ctx.fillStyle = vip ? 'rgba(24, 20, 14, 0.95)' : 'rgba(18, 21, 28, 0.92)';
    ctx.beginPath(); ctx.roundRect(bx, by, w, 21, 10); ctx.fill();
    ctx.strokeStyle = vip ? '#eab308' : (ativo ? 'rgba(52, 211, 153, 0.65)' : 'rgba(255,255,255,0.16)');
    ctx.lineWidth = vip ? 1.4 : 1.1; ctx.stroke();

    ctx.fillStyle = ativo ? '#34d399' : (vip ? '#facc15' : '#64748b');
    ctx.beginPath(); ctx.arc(bx + 11, by + 10.5, 3.2, 0, Math.PI * 2); ctx.fill();

    let tx = bx + 19;
    if (vip) { desenharCoroaPixel(ctx, tx, by + 6.5); tx += 13; }
    ctx.fillStyle = vip ? '#fef08a' : '#f1f5f9';
    ctx.textAlign = 'left';
    ctx.fillText(s.nome, tx, by + 14.5);
    ctx.fillStyle = vip ? '#facc15' : '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(String(membros.length), bx + w - 9, by + 14.5);
  }
  ctx.textAlign = 'left';
}

function desenharLetreiroTelhado(proj, geom, alpha) {
  const pb = geom.predioBox;
  const cx = pb.x + pb.w / 2, cy = pb.y + pb.h / 2 - 18;
  const trab = proj.trabalhandoQtd || 0;
  const prec = proj.precisamDeVoce || 0;
  const rotuloPorte = proj.porte === 'estudio' ? 'ESTÚDIO' : proj.porte === 'agencia' ? 'AGÊNCIA' : 'SEDE';
  const statusStr = prec > 0
    ? `${prec} aprovação pendente`
    : (trab > 0 ? `${trab} trabalhando agora` : `${(proj.agentes || []).length} agentes · ocioso`);

  ctx.save();
  ctx.globalAlpha = alpha;
  if (modoVisaoCidade) {
    ctx.translate(cx, cy);
    ctx.scale(1 / cam.z, 1 / cam.z);
    ctx.font = '600 11px system-ui';
    const w = Math.min(104, Math.ceil(ctx.measureText(proj.nome).width)) + 16;
    ctx.fillStyle = '#182923';
    ctx.beginPath();
    ctx.roundRect(-w / 2, -11, w, 21, 4);
    ctx.fill();
    ctx.fillStyle = '#fff4d4';
    ctx.textAlign = 'center';
    ctx.fillText(proj.nome, 0, 4, w - 12);
    ctx.restore();
    return;
  }
  const wCard = 360, hCard = 78;
  ctx.fillStyle = 'rgba(15, 18, 25, 0.94)';
  ctx.beginPath(); ctx.roundRect(cx - wCard / 2, cy - hCard / 2, wCard, hCard, 12); ctx.fill();
  ctx.strokeStyle = prec > 0 ? '#f59e0b' : (trab > 0 ? '#34d399' : 'rgba(255,255,255,0.22)');
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(proj.nome, cx, cy - 6, wCard - 24);

  ctx.fillStyle = prec > 0 ? '#fbbf24' : (trab > 0 ? '#34d399' : '#94a3b8');
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText(`${rotuloPorte} · ${statusStr}`, cx, cy + 20);
  ctx.textAlign = 'left';
  ctx.restore();
}

function desenharTrafegoCidade(t, solar, vista) {
  if (configServidor.simulacao?.mostrarCarros === false) return;
  const night = solar.night;
  const faixas = cidade.viasHorizontais.flatMap(({ y, h }, i) => i % 2 === 0 ? [
    { y: y + h * 0.2, vel: 0.065, dir: 1, cor: '#9f2c3f', teto: '#d97789' },
    { y: y + h * 0.68, vel: 0.052, dir: -1, cor: '#2b548a', teto: '#6d98cf' }
  ] : [
    { y: y + h * 0.2, vel: 0.048, dir: 1, cor: '#a16220', teto: '#d9a45b' },
    { y: y + h * 0.68, vel: 0.041, dir: -1, cor: '#24665c', teto: '#5ea397' }
  ]);
  for (let i = 0; i < faixas.length; i++) {
    const f = faixas[i];
    if (f.y + 32 < vista.y || f.y - 14 > vista.y + vista.h) continue;
    for (const defasagem of [0, 2200, 4400]) {
      const pos = ((t * f.vel + defasagem + i * 700) % (cidade.largura + 240)) - 120;
      const cx = f.dir > 0 ? pos : (cidade.largura - pos);
      if (cx + 124 < vista.x || cx - 74 > vista.x + vista.w) continue;
      // Cones de farol branco/quente à frente no crepúsculo e à noite
      if (night > 0.06) {
        ctx.save();
        const fx = f.dir > 0 ? cx + 45 : cx + 1;
        const reach = 68 + 42 * night;
        const g = ctx.createLinearGradient(fx, f.y + 9, fx + f.dir * reach, f.y + 9);
        g.addColorStop(0, solar.corLuz);
        g.addColorStop(1, '#ffe0a300');
        ctx.globalAlpha = .39 * night;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(fx, f.y + 2);
        ctx.lineTo(fx + f.dir * reach, f.y - 8);
        ctx.lineTo(fx + f.dir * reach, f.y + 26);
        ctx.lineTo(fx, f.y + 16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // Sombra suave no asfalto
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(cx - 2, f.y + 7, 50, 17);
      // Carroceria + rodas
      ctx.fillStyle = f.cor;
      ctx.fillRect(cx, f.y, 46, 18);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(cx + 6, f.y + 16, 9, 4);
      ctx.fillRect(cx + 31, f.y + 16, 9, 4);
      // Cabine + para-brisas dianteiro e traseiro
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(cx + 9, f.y + 2, 28, 12);
      ctx.fillStyle = f.teto;
      ctx.fillRect(cx + 14, f.y + 3, 18, 10);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
      ctx.fillRect(f.dir > 0 ? cx + 32 : cx + 9, f.y + 3, 5, 10);
      // Faróis dianteiros + lanternas traseiras
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(f.dir > 0 ? cx + 44 : cx, f.y + 2, 2, 4);
      ctx.fillRect(f.dir > 0 ? cx + 44 : cx, f.y + 12, 2, 4);
      ctx.fillStyle = '#f87171';
      ctx.fillRect(f.dir > 0 ? cx : cx + 44, f.y + 3, 2, 4);
      ctx.fillRect(f.dir > 0 ? cx : cx + 44, f.y + 11, 2, 4);
    }
  }
}

function desenharAgenteNoMundo(a, t) {
  const deitado = a.estado === 'dormindo' && a.cama && Math.hypot(a.cama[0] - a.x, a.cama[1] - a.y) < 6;
  const X = a.x, Y = a.y;

  if (selecionadoId === a.id) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(X, Y + 2, 16, 7, 0, 0, Math.PI * 2); ctx.stroke();
  }

  desenharSpritePersonagem(ctx, X, Y, a.visual, {
    dormindo: deitado,
    andando: Boolean(a.walk),
    trabalhando: (a.estado === 'trabalhando' || a.statusTipo === 'work') && !a.walk,
    lider: a.papel === 'lider',
    t
  });

  if (a.carry) {
    ctx.fillStyle = a.carry === 2 ? '#eab308' : '#f8fafc';
    ctx.fillRect(X + 9, Y - 19, 9, 11);
  }

}

function desenharPlaquetaAgente(a, t) {
  const X = a.x, Y = a.y;
  const deitado = a.estado === 'dormindo' && a.cama && Math.hypot(a.cama[0] - X, a.cama[1] - Y) < 6;
  const py = deitado ? Y - 28 : Y - 56;
  if (configServidor.simulacao?.mostrarPlaquetas !== false) {
    ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
    const padLider = a.papel === 'lider' ? 12 : 0;
    const pw = Math.ceil(ctx.measureText(a.nome).width) + 24 + padLider, ph = 16, px = X - pw / 2;

    ctx.fillStyle = selecionadoId === a.id ? 'rgba(28, 36, 52, 0.96)' : 'rgba(15, 18, 25, 0.89)';
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 5); ctx.fill();
    ctx.strokeStyle = a.papel === 'lider' ? '#eab308' : (a.estado === 'trabalhando' ? 'rgba(52,211,153,0.75)' : 'rgba(255,255,255,0.14)');
    ctx.lineWidth = 1; ctx.stroke();

    ctx.fillStyle = contas[a.conta]?.cor || '#e07a38';
    ctx.fillRect(px + 2, py + 3, 2, 10);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(a.conta || 'A', px + 8.5, py + 10.8);

    let nx = px + 17;
    if (a.papel === 'lider') { desenharCoroaPixel(ctx, nx, py + 4); nx += 12; }
    ctx.fillStyle = a.papel === 'lider' ? '#fef08a' : '#f1f5f9';
    ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(a.nome, nx, py + 11.5);
  }

  if (configServidor.simulacao?.mostrarBaloes !== false) {
    let balao = '';
    if (a.carry === 2) balao = 'BASTÃO';
    else if (a.estado === 'trabalhando') balao = 'ATUAÇÃO ' + '.'.repeat(1 + ((t / 280 | 0) % 3));
    else if (deitado && a.acordaEm) {
      const r = Math.max(0, Math.ceil((a.acordaEm - Date.now()) / 1000));
      balao = `Zzz ${String((r / 60) | 0).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
    } else if (a.estado === 'exausto') balao = `${a.energia}%`;

    if (balao) {
      ctx.font = '600 9px "JetBrains Mono", monospace';
      const bw = Math.ceil(ctx.measureText(balao).width) + 10;
      ctx.fillStyle = a.carry === 2 ? '#fef08a' : 'rgba(244, 244, 246, 0.95)';
      ctx.beginPath(); ctx.roundRect(X - bw / 2, py - 17, bw, 13.5, 4); ctx.fill();
      ctx.fillStyle = '#09090b';
      ctx.textAlign = 'center';
      ctx.fillText(balao, X, py - 7.5);
      ctx.textAlign = 'left';
    }
  }
}

function obterProjecaoMinimapa() {
  const w = miniCanvas.width / dprMapa, h = miniCanvas.height / dprMapa;
  const escala = Math.min(w / cidade.largura, h / cidade.altura);
  return { w, h, escala, x: (w - cidade.largura * escala) / 2, y: (h - cidade.altura * escala) / 2 };
}

let ultimaPorcentagemZoom;
function renderizarMinimapa() {
  // A animação da cidade não suja o minimapa enquanto a vista e os projetos não mudam.
  if (estadoMinimapa && estadoMinimapa.x === cam.x && estadoMinimapa.y === cam.y &&
      estadoMinimapa.z === cam.z && estadoMinimapa.area === areaMapa &&
      estadoMinimapa.projetos === projetos && estadoMinimapa.ativo === projetoAtivoId) return;
  estadoMinimapa = { ...cam, area: areaMapa, projetos, ativo: projetoAtivoId };

  const { w, h, escala, x, y } = obterProjecaoMinimapa();
  miniCtx.setTransform(dprMapa, 0, 0, dprMapa, 0, 0);
  miniCtx.fillStyle = '#20391a';
  miniCtx.fillRect(0, 0, w, h);
  miniCtx.save();
  miniCtx.translate(x, y);
  miniCtx.beginPath();
  miniCtx.rect(0, 0, cidade.largura * escala, cidade.altura * escala);
  miniCtx.clip();
  miniCtx.fillStyle = '#2d5222';
  miniCtx.fillRect(0, 0, cidade.largura * escala, cidade.altura * escala);

  miniCtx.fillStyle = '#272b33';
  for (const via of cidade.viasHorizontais) miniCtx.fillRect(0, via.y * escala, cidade.largura * escala, via.h * escala);
  for (const via of cidade.viasVerticais) miniCtx.fillRect(via.x * escala, 0, via.w * escala, cidade.altura * escala);
  miniCtx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
  miniCtx.lineWidth = 1;
  miniCtx.setLineDash([2, 2]);
  for (const lt of cidade.visiveis) {
    if (projetosPorLote.has(lt.idx)) continue;
    const terreno = cidade.parcelas.get(lt.idx);
    miniCtx.strokeRect(terreno.x * escala, terreno.y * escala, terreno.w * escala, terreno.h * escala);
  }
  miniCtx.setLineDash([]);

  // Interseção da área visível da câmera com os limites do minimapa.
  const vx = ((areaMapa.x - cam.x) / cam.z) * escala;
  const vy = ((areaMapa.y - cam.y) / cam.z) * escala;
  const vw = (areaMapa.w / cam.z) * escala, vh = (areaMapa.h / cam.z) * escala;
  const inicioX = Math.max(0.6, vx), inicioY = Math.max(0.6, vy);
  const fimX = Math.min(cidade.largura * escala - 0.6, vx + vw);
  const fimY = Math.min(cidade.altura * escala - 0.6, vy + vh);
  miniCtx.strokeStyle = '#fde047';
  miniCtx.lineWidth = 1.2;
  if (fimX > inicioX && fimY > inicioY) miniCtx.strokeRect(inicioX, inicioY, fimX - inicioX, fimY - inicioY);
  // Os marcadores ficam acima do contorno da câmera e mantêm o tamanho em pixels CSS.
  for (const p of projetos) {
    if (p.id !== projetoAtivoId) desenharMarcadorProjeto(p, escala);
  }
  const ativo = projetoAtivo();
  if (ativo) desenharMarcadorProjeto(ativo, escala);
  miniCtx.restore();
  const pctZoom = `${Math.round(cam.z * 100)}%`;
  if (pctZoom !== ultimaPorcentagemZoom) {
    if ($('mini-zoom-lbl')) $('mini-zoom-lbl').textContent = pctZoom;
    if ($('top-zoom-pct')) $('top-zoom-pct').textContent = pctZoom;
    ultimaPorcentagemZoom = pctZoom;
  }
}

function posicaoMarcadorProjeto(lote, escala) {
  return { x: (lote.x + lote.w / 2) * escala, y: (lote.y + lote.h / 2) * escala };
}

function desenharMarcadorProjeto(projeto, escala) {
  const ativo = projeto.id === projetoAtivoId;
  const { x, y } = posicaoMarcadorProjeto(cidade.lotes[projeto.lote], escala);
  miniCtx.beginPath();
  miniCtx.arc(x, y, ativo ? 5.5 : 4.5, 0, Math.PI * 2);
  miniCtx.fillStyle = projeto.precisamDeVoce > 0 ? '#fbbf24' : projeto.trabalhandoQtd > 0 ? '#34d399' : '#bae6fd';
  miniCtx.fill();
  miniCtx.strokeStyle = '#172332';
  miniCtx.lineWidth = 2;
  miniCtx.stroke();
  if (ativo) {
    miniCtx.beginPath();
    miniCtx.arc(x, y, 7, 0, Math.PI * 2);
    miniCtx.strokeStyle = '#fff';
    miniCtx.lineWidth = 1.4;
    miniCtx.stroke();
  }
}

function loteNoMinimapa(e) {
  const r = miniCanvas.getBoundingClientRect();
  const { x, y, escala } = obterProjecaoMinimapa();
  if (escala <= 0) return;
  const mx = e.clientX - r.left - miniCanvas.clientLeft - x;
  const my = e.clientY - r.top - miniCanvas.clientTop - y;
  let maisProximo, distancia = 11;
  for (const projeto of projetos) {
    const lote = cidade.lotes[projeto.lote];
    const marcador = posicaoMarcadorProjeto(lote, escala);
    const d = Math.hypot(mx - marcador.x, my - marcador.y);
    if (d < distancia) {
      maisProximo = lote;
      distancia = d;
    }
  }
  return maisProximo || obterLoteNoPonto(mx / escala, my / escala);
}

miniCanvas.addEventListener('pointermove', e => {
  const lt = loteNoMinimapa(e);
  miniCanvas.title = lt ? projetosPorLote.get(lt.idx)?.nome || `Fundar projeto no lote ${lt.idx + 1}` : '';
});
miniCanvas.addEventListener('click', e => {
  const lt = loteNoMinimapa(e);
  if (!lt) return;
  const p = projetosPorLote.get(lt.idx);
  if (p) focarPredio(p.id, true);
  else abrirModalConstruirLote(lt.idx);
});

function obterLoteNoPonto(x, y) {
  for (const terreno of cidade.parcelas.values()) {
    if (x >= terreno.x && x <= terreno.x + terreno.w && y >= terreno.y && y <= terreno.y + terreno.h)
      return cidade.lotes[terreno.idx];
  }
}

function tick(t) {
  const reduzirMovimento = movimentoReduzido.matches;
  const tempoAnimacao = reduzirMovimento ? 0 : t;
  Object.values(ag).forEach(a => passoAgente(a, t, reduzirMovimento));

  if (!$('aba-config').classList.contains('aberta')) {
    if ((window.devicePixelRatio || 1) !== dprMapa) ajustarCanvas();
    atualizarTransicaoCamera(t);
    limitarCamera();

    const centroMundoX = (areaMapa.x + areaMapa.w / 2 - cam.x) / cam.z;
    const centroMundoY = (areaMapa.y + areaMapa.h / 2 - cam.y) / cam.z;
    const loteSobCamera = obterLoteNoPonto(centroMundoX, centroMundoY);
    const vista = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: telaMapa.width / cam.z, h: telaMapa.height / cam.z };

    const dpr = dprMapa;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#47763a';
    ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.z, cam.z);

    const segundoSolar = Math.floor(Date.now() / 1000);
    if (segundoSolar !== ultimoSegundoSolar) {
      estadoSolar = obterEstadoSolar(modoIluminacao, new Date(segundoSolar * 1000));
      ultimoSegundoSolar = segundoSolar;
    }
    const solar = estadoSolar;
    const tema = document.documentElement.dataset.tema || 'ayllu';
    const camadas = cacheMapa.obterCamadas(cidade, vista, cam.z * dpr, solar.night > 0.04, tema);

    for (const tile of camadas.base) desenharCamadaMapa(ctx, tile, vista);
    desenharSombrasDinamicasCidade(ctx, solar, camadas.meta.sombras, geometriasPorLote, vista);
    const prediosVisiveis = [];

    for (const lt of cidade.visiveis) {
      const proj = projetosPorLote.get(lt.idx);
      const visivel = lt.x <= vista.x + vista.w && lt.x + lt.w >= vista.x &&
        lt.y <= vista.y + vista.h && lt.y + lt.h >= vista.y;
      if (!proj) {
        if (visivel) cacheMapa.desenharTerrenoDisponivel(ctx, lt, loteHoverIdx === lt.idx, cam.z, solar);
        continue;
      }

      const cameraSobreEsteLote = loteSobCamera === lt;

      // Ao passear com zoom aberto para outro prédio, seleciona-o automaticamente!
      if (!arrastando && !transicaoCamera && !modoVisaoCidade && cam.z >= 0.40 && cameraSobreEsteLote && projetoAtivoId !== proj.id) {
        projetoAtivoId = proj.id;
        sincronizarContextoProjetoUI();
      }

      const deveAbrirTelhado = !modoVisaoCidade && cam.z >= ZOOM_ABRIR_TELHADO && (proj.id === projetoAtivoId || (cam.z >= 0.38 && cameraSobreEsteLote));
      const alvoAlpha = deveAbrirTelhado ? 0 : 1;
      const atualAlpha = alphaTelhado[proj.id] ?? (proj.id === projetoAtivoId ? 0 : 1);
      alphaTelhado[proj.id] = reduzirMovimento ? alvoAlpha : atualAlpha + (alvoAlpha - atualAlpha) * 0.16;

      if (!visivel) continue;
      const geom = geometriasPorLote.get(lt.idx);
      const visivelAgora = { proj, geom, agentes: [] };
      prediosVisiveis.push(visivelAgora);
      // Desenhar interior se o telhado não estiver 100% fechado
      if (alphaTelhado[proj.id] < 0.99) {
        ctx.drawImage(obterCanvasInteriorPredio(proj.porte), lt.x, lt.y);
        const agPredio = Object.values(ag).filter(a => a.projetoId === proj.id);
        desenharDetalhesDinamicosPredio(ctx, tempoAnimacao, geom, agPredio);
        agPredio.sort((a, b) => a.y - b.y).forEach(a => desenharAgenteNoMundo(a, tempoAnimacao));
        visivelAgora.agentes = agPredio;
      }

      // Sobrepor Telhado Inteligente quando fechado ou em transição
      if (alphaTelhado[proj.id] > 0.02) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, alphaTelhado[proj.id]);
        ctx.drawImage(obterCanvasTelhadoPredio(proj.porte), lt.x, lt.y);
        ctx.restore();
      }
    }

    desenharIluminacaoEAnimacoesCidade(ctx, tempoAnimacao, solar, camadas, vista);
    if (!reduzirMovimento) desenharTrafegoCidade(t, solar, vista);
    // Sinalização e fontes emissivas são compostas após a atmosfera.
    for (const { proj, geom, agentes } of prediosVisiveis) {
      const telhado = alphaTelhado[proj.id];
      if (telhado > .02 && solar.night > .04) {
        ctx.save();
        ctx.globalAlpha = telhado * solar.night * .86;
        desenharJanelasAcesasFachada(ctx, geom, proj.trabalhandoQtd || 0, solar);
        ctx.restore();
      }
      if (modoVisaoCidade || telhado > .35) {
        desenharLetreiroTelhado(proj, geom, modoVisaoCidade ? 1 : telhado);
      } else {
        desenharPlacasSalasPredio(proj, geom);
        for (const agente of agentes) desenharPlaquetaAgente(agente, tempoAnimacao);
      }
    }
    ctx.restore();
    renderizarMinimapa();
  }
  requestAnimationFrame(tick);
}

// Mouse Pan, Zoom, Hover de Terreno e Clique em Prédio/Agente
palco.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  arrastando = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y };
  moveuDrag = false;
  transicaoCamera = null;
  palco.classList.add('arrastando');
});
window.addEventListener('mousemove', e => {
  const r = palco.getBoundingClientRect();
  const wx = (e.clientX - r.left - cam.x) / cam.z;
  const wy = (e.clientY - r.top - cam.y) / cam.z;
  const lt = obterLoteNoPonto(wx, wy);
  loteHoverIdx = lt ? lt.idx : -1;

  if (!arrastando) return;
  const dx = e.clientX - arrastando.x, dy = e.clientY - arrastando.y;
  if (!moveuDrag && Math.hypot(dx, dy) <= 4) return;
  moveuDrag = true;
  enquadramento = null;
  cam.x = arrastando.camX + dx;
  cam.y = arrastando.camY + dy;
  limitarCamera();
});
window.addEventListener('mouseup', e => {
  if (!arrastando) return;
  arrastando = null;
  palco.classList.remove('arrastando');
  if (moveuDrag) return;

  const r = palco.getBoundingClientRect();
  const wx = (e.clientX - r.left - cam.x) / cam.z;
  const wy = (e.clientY - r.top - cam.y) / cam.z;

  // 1. Verificar se clicou num lote
  const lt = obterLoteNoPonto(wx, wy);
  if (lt) {
    const proj = projetosPorLote.get(lt.idx);
    if (!proj) {
      abrirModalConstruirLote(lt.idx);
      return;
    }
    // Se o telhado estava fechado, clicar no prédio voa até ele e abre o telhado!
    if ((alphaTelhado[proj.id] ?? 0) > 0.45) {
      focarPredio(proj.id, true);
      return;
    }
  }

  // 2. Verificar clique num agente de prédio aberto
  const clicado = Object.values(ag)
    .filter(a => (alphaTelhado[a.projetoId] ?? 0) < 0.5)
    .sort((a, b) => b.y - a.y)
    .find(a => Math.abs(a.x - wx) < 20 && wy <= a.y + 8 && wy >= a.y - 52);

  if (clicado) {
    if (clicado.projetoId !== projetoAtivoId) {
      projetoAtivoId = clicado.projetoId;
      sincronizarContextoProjetoUI();
    }
    selecionadoId = clicado.id;
    abrirInspetor(clicado.id);
    renderizarSidebar();
  } else {
    selecionadoId = null;
    $('inspetor').style.display = 'none';
    renderizarSidebar();
  }
});

palco.addEventListener('wheel', e => {
  e.preventDefault();
  enquadramento = null;
  transicaoCamera = null;
  const r = palco.getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : (e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY);
  const dyClamped = Math.max(-90, Math.min(90, dy));
  const fator = Math.exp(-dyClamped * (e.ctrlKey ? 0.0045 : 0.0014));
  const novoZ = Math.min(ZOOM_MAX, Math.max(obterMinZoom(), cam.z * fator));
  if (novoZ >= 0.36 && modoVisaoCidade) {
    modoVisaoCidade = false;
    $('btn-visao-cidade').classList.remove('ativa');
  }
  cam.x = mx - ((mx - cam.x) / cam.z) * novoZ;
  cam.y = my - ((my - cam.y) / cam.z) * novoZ;
  cam.z = novoZ;
  limitarCamera();
}, { passive: false });

$('btn-som').onclick = () => {
  somAtivo = !somAtivo;
  $('btn-som').innerHTML = icone(somAtivo ? 'volumeOn' : 'volumeOff', 14);
  if (somAtivo) beep(660, 0.08, 'triangle');
};
function definirSidebarEsqRecolhida(recolher) {
  const p = $('painel-esq');
  const btnReabrir = $('btn-reabrir-esq');
  if (!p) return;
  p.classList.toggle('recolhido', Boolean(recolher));
  document.body.classList.toggle('esq-recolhido', Boolean(recolher));
  if (btnReabrir) btnReabrir.style.display = recolher ? 'grid' : 'none';
  medirAreaMapa();
  reenquadrarMapa();
}
$('btn-toggle-esq').onclick = e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirSidebarEsqRecolhida(true);
  if (porTeclado) $('btn-reabrir-esq')?.focus();
};
$('btn-reabrir-esq')?.addEventListener('click', e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirSidebarEsqRecolhida(false);
  if (porTeclado) $('btn-toggle-esq')?.focus();
});

function definirChatDirRecolhido(recolher) {
  const p = $('painel-cmd');
  const btnReabrir = $('btn-reabrir-chat');
  if (!p) return;
  if (recolher && p.classList.contains('expandido')) alternarExpandirPrompt(false);
  p.classList.toggle('recolhido', Boolean(recolher));
  document.body.classList.toggle('chat-recolhido', Boolean(recolher));
  if (btnReabrir) btnReabrir.style.display = recolher ? 'grid' : 'none';
  medirAreaMapa();
  reenquadrarMapa();
}
$('btn-toggle-chat')?.addEventListener('click', e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirChatDirRecolhido(true);
  if (porTeclado) $('btn-reabrir-chat')?.focus();
});
$('btn-reabrir-chat')?.addEventListener('click', e => {
  const porTeclado = e.currentTarget.matches(':focus-visible');
  definirChatDirRecolhido(false);
  if (porTeclado) $('btn-toggle-chat')?.focus();
});

function ajustarAlturaPromptDiretor() {
  const ta = $('t');
  const card = $('painel-cmd');
  if (!ta || !card) return;
  if (card.classList.contains('expandido')) {
    ta.style.height = '';
    return;
  }
  ta.style.height = '48px';
  const nova = Math.min(280, Math.max(48, ta.scrollHeight));
  ta.style.height = `${nova}px`;
}

function alternarExpandirPrompt(forcar = null) {
  const card = $('painel-cmd');
  const bg = $('cmd-backdrop');
  const btn = $('btn-cmd-expandir');
  if (!card) return;
  const abrir = forcar !== null ? Boolean(forcar) : !card.classList.contains('expandido');
  card.classList.toggle('expandido', abrir);
  document.body.classList.toggle('cmd-expandido', abrir);
  bg?.classList.toggle('aberto', abrir);
  if (btn) {
    btn.title = abrir ? 'Restaurar tamanho' : 'Expandir editor';
    btn.innerHTML = abrir
      ? '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6h4V2M6 10H2v4M14 2l-4 4M2 14l4-4"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9"/></svg>';
  }
  ajustarAlturaPromptDiretor();
  if (abrir) $('t')?.focus();
}

$('t')?.addEventListener('input', ajustarAlturaPromptDiretor);
$('btn-cmd-expandir')?.addEventListener('click', () => alternarExpandirPrompt());
$('cmd-backdrop')?.addEventListener('click', () => alternarExpandirPrompt(false));
$('ativ-toggle').onclick = () => {
  const p = $('painel-ativ');
  const minimizado = p.classList.toggle('minimizado');
  $('ativ-toggle').setAttribute('aria-expanded', String(!minimizado));
  $('ativ-seta').innerHTML = icone(minimizado ? 'chevronUp' : 'chevronDown', 14);
  medirAreaMapa();
  reenquadrarMapa();
};
$('btn-ativ-limpar')?.addEventListener('click', e => {
  e.stopPropagation();
  const p = projetoAtivo();
  if (p) p.logs = [];
  if ($('log')) $('log').innerHTML = '';
  if ($('ativ-count-lbl')) $('ativ-count-lbl').textContent = '';
});
$('box-prec').onclick = () => {
  const pComRev = projetos.find(x => x.revisaoAtiva);
  if (pComRev) {
    focarPredio(pComRev.id, true);
    revId = pComRev.revisaoAtiva.id;
    revisaoPendente = pComRev.revisaoAtiva;
    promptOriginalRevisao = revisaoPendente.prompt || '';
    $('rp').value = promptOriginalRevisao;
    $('modal-rev').style.display = 'grid';
  }
};

$('busca').oninput = e => { termoBusca = e.target.value; renderizarSidebar(); };
$('filtros-bar').onclick = e => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  filtroAtivo = filtroAtivo === btn.dataset.f ? '' : btn.dataset.f;
  renderizarFiltrosChips();
  renderizarSidebar();
};

$('modo-pedido').addEventListener('change', () => {
  const conversa = $('modo-pedido').value === 'chat';
  $('chat-revisao').hidden = conversa;
  $('rev').disabled = conversa;
  $('sala-alvo').disabled = conversa;
});

$('rev').addEventListener('change', () => {
  const valor = $('rev').checked;
  if (enviar({ t: 'definirRevisaoPadrao', valor })) {
    if (rascunho?.orquestracao) rascunho.orquestracao.revisaoPadrao = valor;
    $('orq-revisao').checked = valor;
  } else {
    $('rev').checked = !valor;
    $('cmd-aviso-pronto').textContent = 'Reconectando ao servidor local. Tente novamente em instantes.';
  }
});

const enviarPedido = async () => {
  const texto = $('t').value.trim();
  if (!texto) return;
  if (!projetoAtivo()) {
    const ir = await pedirConfirmacao('Nenhum projeto fundado', 'Você ainda não fundou nenhum projeto local. Deseja abrir a tela Projetos para apontar para uma pasta real do seu computador?');
    if (ir) alternarSuperficie('config', 'pane-workspaces');
    return;
  }
  if (!motorIaConfigurado()) {
    const ir = await pedirConfirmacao('Nenhuma IA conectada', 'Conecte pelo menos uma IA real (CLI local, chave de API ou Ollama) antes de enviar pedidos ao Diretor Geral.\n\nDeseja abrir Motores IA agora?');
    if (ir) alternarSuperficie('config', 'pane-motores');
    return;
  }
  if (!enviar({
    t: 'comando',
    projetoId: projetoAtivoId,
    texto,
    modo: $('modo-pedido').value,
    revisarPrompt: !$('rev').disabled && $('rev').checked,
    salaAlvo: $('sala-alvo').value,
    agenteAlvo: agenteAlvoDireto
  })) {
    $('cmd-aviso-pronto').textContent = 'Reconectando ao servidor local. Tente novamente em instantes.';
    return;
  }
  $('t').value = '';
  ajustarAlturaPromptDiretor();
  if ($('painel-cmd')?.classList.contains('expandido')) alternarExpandirPrompt(false);
  agenteAlvoDireto = '';
  $('cmd-titulo-txt').textContent = `${projetoAtivo()?.nome || ''} · Diretor Geral`;
};
$('env').onclick = enviarPedido;

$('btn-resetar-estado-limpo')?.addEventListener('click', async () => {
  const ok = await pedirConfirmacao(
    'Resetar para estado limpo',
    'Esta ação limpa todos os projetos, agentes, contas e históricos salvos no banco SQLite local (ayllu.db). Os arquivos reais das suas pastas no disco não serão alterados. Continuar?'
  );
  if (ok) enviar({ t: 'resetarEstadoLimpo' });
});

// ============================================================================
// BANCO LOCAL (SQLITE) & GERENCIADOR DOCKER POR PROJETO
// ============================================================================

function renderizarInfoBancoLocal() {
  const pill = $('cfg-db-info-pill');
  const desc = $('cfg-db-info-desc');
  if (!pill || !desc || !dbInfoServidor) return;
  const modo = String(dbInfoServidor.journalMode || 'wal').toUpperCase();
  const t = dbInfoServidor.tabelas || {};
  pill.textContent = `SQLite · ${modo} · v${dbInfoServidor.schemaVersion || 1}`;
  desc.innerHTML = `<code>${esc(dbInfoServidor.path || 'ayllu.db')}</code> · ${t.projects || 0} projeto(s), ${t.agents || 0} agente(s), ${t.chat_messages || 0} mensagem(ns) e ${t.tasks_runs || 0} execução(ões).`;
}

function sincronizarSeletorDocker() {
  const sel = $('dk-proj-sel');
  if (!sel) return;
  if (!projetos.length) {
    sel.innerHTML = '<option value="">Nenhum projeto fundado</option>';
    sel.disabled = true;
    dockerProjetoSelecionadoId = '';
    return;
  }
  sel.disabled = false;
  if (!dockerProjetoSelecionadoId || !projetos.some(p => p.id === dockerProjetoSelecionadoId)) {
    dockerProjetoSelecionadoId = projetoAtivoId || projetos[0].id;
  }
  sel.innerHTML = projetos.map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('');
  sel.value = dockerProjetoSelecionadoId;
}

function atualizarBadgeDocker(st) {
  const badge = $('dk-status-badge');
  const sub = $('dk-status-sub');
  if (!badge || !sub) return;
  if (!st) {
    badge.className = 'dk-badge';
    badge.textContent = 'Verificando Docker…';
    return;
  }
  if (st.rodando) {
    badge.className = 'dk-badge ok';
    badge.textContent = `Docker ativo${st.versaoDocker ? ' · v' + st.versaoDocker : ''}`;
    const comp = st.versaoCompose ? ` · Compose ${st.versaoCompose}` : '';
    sub.textContent = `${st.containersAtivos || 0} container(s) em execução no host${comp}.`;
  } else if (st.instalado) {
    badge.className = 'dk-badge warn';
    badge.textContent = 'Docker parado';
    sub.textContent = st.mensagem || 'Docker instalado, mas o daemon não está em execução.';
  } else {
    badge.className = 'dk-badge';
    badge.textContent = 'Docker não instalado';
    sub.textContent = st.mensagem || 'Docker não instalado no sistema (opcional para usar o Ayllu).';
  }
}

function renderizarDockerProjeto(info) {
  const body = $('dk-projeto-body');
  if (!body) return;
  const st = info?.dockerStatus || null;
  atualizarBadgeDocker(st);

  if (!projetos.length || !dockerProjetoSelecionadoId) {
    body.innerHTML = '<div class="dk-empty">Funde um projeto em um lote livre para detectar <code>docker-compose.yml</code>, gerar templates de PostgreSQL/Redis ou controlar containers locais.</div>';
    return;
  }

  const proj = projetos.find(p => p.id === dockerProjetoSelecionadoId);
  const temCompose = Boolean(info?.temCompose);
  const dockerAtivo = Boolean(st?.rodando);

  if (!temCompose) {
    body.innerHTML = `
      <div class="dk-actions-row">
        <div class="dk-empty">Nenhum <code>docker-compose.yml</code> encontrado em <b>${esc(proj?.nome || 'projeto')}</b>. Gere um template pronto em 1 clique:</div>
        <div class="dk-btns">
          <button class="cfg-btn" type="button" data-dk-gen="postgres">Gerar PostgreSQL 17</button>
          <button class="cfg-btn" type="button" data-dk-gen="redis">Gerar Redis 7</button>
          <button class="cfg-btn-primary" type="button" data-dk-gen="postgres-redis">Gerar Postgres + Redis</button>
        </div>
      </div>`;
    body.querySelectorAll('[data-dk-gen]').forEach(btn => {
      btn.onclick = () => gerarComposeProjeto(dockerProjetoSelecionadoId, btn.dataset.dkGen);
    });
    return;
  }

  const containers = Array.isArray(info?.containers) ? info.containers : [];
  const disabledAttr = dockerAtivo ? '' : 'disabled title="Inicie o Docker no sistema para executar esta ação"';

  const listaHtml = !dockerAtivo
    ? '<div class="dk-empty" style="margin-top:10px">Arquivo detectado, mas o daemon Docker não está ativo neste computador. Quando o Docker estiver rodando, os containers aparecerão aqui.</div>'
    : (containers.length
        ? `<div class="dk-container-list">${containers.map(c => {
            const up = /running|up/i.test(c.estado || c.status);
            return `<div class="dk-container-row">
              <div class="dk-container-meta">
                <b>${esc(c.servico || c.nome)}</b>
                <small>${esc(c.imagem || 'imagem local')}${c.portas ? ' · ' + esc(c.portas) : ''}</small>
              </div>
              <span class="dk-badge ${up ? 'ok' : ''}">${esc(c.status || c.estado || 'parado')}</span>
            </div>`;
          }).join('')}</div>`
        : '<div class="dk-empty" style="margin-top:10px">Nenhum container criado para este compose ainda. Clique em <b>Subir (up -d)</b> para iniciar os serviços.</div>');

  body.innerHTML = `
    <div class="dk-actions-row">
      <div class="dk-empty">Compose detectado em <b>${esc(proj?.nome || '')}</b>: <code>${esc(info.arquivoCompose || 'docker-compose.yml')}</code></div>
      <div class="dk-btns">
        <button class="cfg-btn-primary" type="button" id="btn-dk-up" ${disabledAttr}>Subir (up -d)</button>
        <button class="cfg-btn" type="button" id="btn-dk-down" ${disabledAttr}>Parar (down)</button>
        <button class="cfg-btn" type="button" id="btn-dk-logs" ${disabledAttr}>Ver logs</button>
      </div>
    </div>
    ${listaHtml}`;

  $('btn-dk-up')?.addEventListener('click', () => executarAcaoDocker('up'));
  $('btn-dk-down')?.addEventListener('click', () => executarAcaoDocker('down'));
  $('btn-dk-logs')?.addEventListener('click', () => carregarLogsDocker());
}

async function carregarDockerProjeto() {
  sincronizarSeletorDocker();
  const badge = $('dk-status-badge');
  if (badge) { badge.className = 'dk-badge'; badge.textContent = 'Verificando Docker…'; }
  try {
    const qs = dockerProjetoSelecionadoId ? `?projetoId=${encodeURIComponent(dockerProjetoSelecionadoId)}` : '';
    const res = await fetchApi(`/api/docker/containers${qs}`);
    const data = await res.json();
    dockerEstadoCache = data;
    renderizarDockerProjeto(data);
  } catch (err) {
    atualizarBadgeDocker({ instalado: false, rodando: false, mensagem: 'Não foi possível consultar o status do Docker agora.' });
  }
}

async function executarAcaoDocker(acao) {
  if (!dockerProjetoSelecionadoId) return;
  const btn = $(acao === 'up' ? 'btn-dk-up' : 'btn-dk-down');
  if (btn) { btn.disabled = true; btn.textContent = acao === 'up' ? 'Subindo…' : 'Parando…'; }
  try {
    const res = await fetchApi(`/api/docker/${acao}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projetoId: dockerProjetoSelecionadoId })
    });
    const data = await res.json();
    if (!data.ok) {
      atualizarIndicadorSave(data.erro || `Falha ao executar docker compose ${acao}.`, 'erro');
    } else if ($('dk-status-sub')) {
      $('dk-status-sub').textContent = acao === 'up' ? 'Containers iniciados com sucesso.' : 'Containers encerrados.';
    }
    renderizarDockerProjeto(data);
  } catch (err) {
    atualizarIndicadorSave('Erro de comunicação ao operar Docker: ' + err.message, 'erro');
    await carregarDockerProjeto();
  }
}

async function carregarLogsDocker() {
  if (!dockerProjetoSelecionadoId) return;
  const wrap = $('dk-logs-wrap');
  const pre = $('dk-logs-pre');
  if (wrap) wrap.style.display = 'block';
  if (pre) pre.textContent = 'Carregando logs do docker compose…';
  try {
    const res = await fetchApi(`/api/docker/logs?projetoId=${encodeURIComponent(dockerProjetoSelecionadoId)}&tail=120`);
    const data = await res.json();
    if (pre) pre.textContent = data.ok ? (data.logs || '(sem logs recentes)') : (data.erro || 'Não foi possível obter logs.');
  } catch (err) {
    if (pre) pre.textContent = 'Erro ao carregar logs: ' + err.message;
  }
}

async function gerarComposeProjeto(projetoId, preset) {
  try {
    const res = await fetchApi('/api/docker/gerar-compose', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projetoId, preset })
    });
    const data = await res.json();
    if (!data.ok) {
      atualizarIndicadorSave(data.erro || 'Não foi possível gerar docker-compose.yml.', 'erro');
      return;
    }
    await carregarDockerProjeto();
    if ($('dk-status-sub')) $('dk-status-sub').textContent = `docker-compose.yml (${preset}) criado na pasta do projeto.`;
  } catch (err) {
    atualizarIndicadorSave('Erro ao gerar compose: ' + err.message, 'erro');
  }
}

function abrirDockerParaProjeto(projetoId, abrirConfig = true) {
  if (projetoId) dockerProjetoSelecionadoId = projetoId;
  if (abrirConfig) alternarSuperficie('config', 'pane-workspaces');
  else carregarDockerProjeto();
  setTimeout(() => {
    $('cfg-docker-section')?.scrollIntoView({ behavior: movimentoReduzido.matches ? 'instant' : 'smooth', block: 'center' });
  }, 80);
}

$('dk-proj-sel')?.addEventListener('change', e => {
  dockerProjetoSelecionadoId = e.target.value;
  if ($('dk-logs-wrap')) $('dk-logs-wrap').style.display = 'none';
  carregarDockerProjeto();
});
$('btn-dk-refresh')?.addEventListener('click', () => carregarDockerProjeto());
$('btn-dk-fechar-logs')?.addEventListener('click', () => {
  if ($('dk-logs-wrap')) $('dk-logs-wrap').style.display = 'none';
});
$('btn-chat-docker')?.addEventListener('click', () => {
  abrirDockerParaProjeto(projetoAtivoId || '', true);
});

$('par').onclick = async () => {
  const p = projetoAtivo();
  const haAtivo = (p?.trabalhandoQtd > 0) || p?.revisaoAtiva;
  if (haAtivo && configServidor.confirmacoes?.pararExecucaoAtiva !== false) {
    if (!(await pedirConfirmacao('Parar execução neste edifício', `Deseja interromper os processos ativos em "${p?.nome || ''}"? Os outros edifícios da cidade continuarão operando normalmente.`))) return;
  }
  enviar({ t: 'parar', projetoId: projetoAtivoId });
};

$('ok').onclick = () => {
  enviar({ t: 'aprovar', id: revId, prompt: $('rp').value });
  revisaoPendente = null;
  $('modal-rev').style.display = 'none';
};

const tentarDescartarRevisao = async () => {
  const editou = $('rp').value.trim() !== promptOriginalRevisao.trim();
  if (editou && configServidor.confirmacoes?.descartarPromptEditado !== false) {
    if (!(await pedirConfirmacao('Descartar prompt editado', 'Você editou a especificação. Deseja descartar mesmo assim?'))) return;
  }
  enviar({ t: 'descartar', id: revId });
  revisaoPendente = null;
  $('modal-rev').style.display = 'none';
};
$('no').onclick = tentarDescartarRevisao;

$('btn-arqs').onclick = () => {
  const l = $('arqs-lista');
  l.innerHTML = '';
  const p = projetoAtivo();
  const arqs = p?.arquivos || [], arts = p?.artefatosRecentes || [];
  $('arqs-path-head').textContent = `${p?.nome || 'Projeto'} (${p?.pasta || ''})`;
  if (!arqs.length && !arts.length) {
    $('arqs-conteudo').textContent = 'Nenhum arquivo ou artefato gerado neste edifício até o momento.';
  } else {
    arqs.forEach(camArq => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'viewer-pill';
      b.innerHTML = `${icone('fileCode', 12)} <span>${esc(camArq)}</span>`;
      b.onclick = () => enviar({ t: 'lerArquivo', projetoId: projetoAtivoId, caminho: camArq });
      l.append(b);
    });
    arts.forEach(art => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'viewer-pill';
      b.innerHTML = `${icone('layers', 12)} <span>${esc(art.nome)}</span>`;
      b.onclick = () => enviar({ t: 'lerArtefato', projetoId: projetoAtivoId, nome: art.nome });
      l.append(b);
    });
  }
  $('modal-arqs').style.display = 'grid';
};

const ajudaAtalhos = $('modal-ajuda');
function alternarAjudaAtalhos() {
  if (ajudaAtalhos.open) ajudaAtalhos.close();
  else ajudaAtalhos.showModal();
}

$('btn-ajuda').onclick = alternarAjudaAtalhos;
$('ajuda-fechar').onclick = () => ajudaAtalhos.close();
$('ajuda-onboarding').onclick = () => {
  ajudaAtalhos.close();
  onboarding.abrir();
};
configurarAjudaAtalhos();

document.querySelectorAll('[data-close]').forEach(b => {
  b.onclick = () => { $(b.dataset.close).style.display = 'none'; };
});

function obterModalLegadoAberto() {
  if ($('modal-confirm').style.display === 'grid') return $('modal-confirm');
  return [...document.querySelectorAll('.modal-bg')].findLast(m => m.style.display === 'grid');
}

function focarControleCidade(id) {
  alternarSuperficie('campus');
  voltarDaPanoramica();
  if (id === 'busca') definirSidebarEsqRecolhida(false);
  if (id === 't') return focarCompositorChat();
  const controle = $(id);
  controle.focus();
  return controle;
}

window.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.repeat) return;
  const dialog = document.querySelector('dialog[open]');
  const modal = obterModalLegadoAberto();
  const configAberta = $('aba-config').classList.contains('aberta');
  if (e.key === 'Escape') {
    if (dialog) return; // O navegador fecha o dialog nativo ou envia o evento cancel.
    if (modal?.id === 'modal-confirm') $('confirm-cancel').click();
    else if (modal?.id === 'modal-rev') tentarDescartarRevisao();
    else if (modal) modal.style.display = 'none';
    else if (document.querySelector('.sb-popover.aberto, .topbar-ias-pop.aberto')) fecharTodosPopovers();
    else if ($('painel-cmd').classList.contains('expandido')) alternarExpandirPrompt(false);
    else if (configAberta) alternarSuperficie('campus');
    else return;
    e.preventDefault();
    return;
  }
  if (e.key === 'Enter' && e.target === $('t') && !e.shiftKey && !e.altKey && !dialog && !modal) {
    e.preventDefault();
    enviarPedido();
    return;
  }
  const atalho = LISTA_ATALHOS.find(a => correspondeAtalho(e, a));
  if (!atalho) return;
  if (atalho.id === 'enviar') {
    if (e.target === $('onboarding-texto') && dialog?.id === 'modal-onboarding') {
      e.preventDefault();
      $('onboarding-avancar').click();
    }
    return;
  }
  if (emCampoEditavel(e) || modal || (dialog && (dialog !== ajudaAtalhos || atalho.id !== 'ajuda'))) return;
  if (atalho.id === 'config' && !configAberta) return;
  e.preventDefault();
  switch (atalho.id) {
    case 'ajuda': alternarAjudaAtalhos(); break;
    case 'paleta': abrirCommandPalette(); break;
    case 'config':
      $('cfg-busca-input').focus();
      $('cfg-busca-input').select();
      break;
    case 'panoramica':
      alternarSuperficie('campus');
      $('btn-visao-cidade').click();
      break;
    case 'agentes': focarControleCidade('busca'); break;
    case 'diretor': focarControleCidade('t'); break;
    case 'projeto': {
      const seletor = focarControleCidade('sel-projeto-hud');
      try { seletor.showPicker?.(); } catch { /* O foco permite trocar o projeto pelas setas. */ }
      break;
    }
  }
});

conecta();
requestAnimationFrame(tick);
