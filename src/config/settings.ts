import { DEFAULTS_PERFIS_CLI, MOTORES_SISTEMA_BLOQUEADOS } from './agent-profiles.js';
import { normalizarSkills } from './skills.js';
import { objetoConfig } from './values.js';
import { analisarComandoDestrutivo, GerenciadorAprovacaoComandos } from '../security/commandGuard.js';
import type { criarCofreSegredos } from '../security/secretVault.js';
import { formatarErroZod, salvarContasIaPayloadSchema } from '../security/validators.js';
import type { ConfigCidade, ContaConfig, ContaRuntime, ProjetoConfig, McpConfig } from '../services/project-runtime.js';

const EDITORES_VALIDOS = new Set(['vscode', 'cursor', 'zed', 'finder', 'terminal']);
const ISOLAMENTOS_VALIDOS = new Set(['compartilhado', 'por-sala']);

const DEFAULTS_AMBIENTE = {
  editorPadrao: 'vscode',
  isolamentoWorktree: 'compartilhado',
  ocultarWorktreesExternas: false,
  limpezaAutoMin: 0,
  autoSalvarConfig: true,
  abaInicial: 'campus',
  extraPathCli: process.platform === 'win32' ? '' : '/opt/homebrew/bin:/usr/local/bin'
};

const DEFAULTS_CONFIRMACOES = {
  pararExecucaoAtiva: true,
  limparEstadoProjeto: true,
  excluirAgenteOuConta: true,
  descartarPromptEditado: true,
  resetarEnergiaGlobal: false
};

const DEFAULTS_FLUXOS = {
  injetarAgentesMd: true,
  injetarSkillsSetor: true,
  verificacaoPosEntrega: false,
  comandoPosEntrega: 'npm test',
  salvarArtefatosHistorico: true
};

function normalizarAmbiente(raw: unknown = {}) {
  const m = { ...DEFAULTS_AMBIENTE, ...objetoConfig(raw) };
  return {
    editorPadrao: typeof m.editorPadrao === 'string' && EDITORES_VALIDOS.has(m.editorPadrao) ? m.editorPadrao : 'vscode',
    isolamentoWorktree: typeof m.isolamentoWorktree === 'string' && ISOLAMENTOS_VALIDOS.has(m.isolamentoWorktree) ? m.isolamentoWorktree : 'compartilhado',
    ocultarWorktreesExternas: Boolean(m.ocultarWorktreesExternas),
    limpezaAutoMin: Math.max(0, Math.min(1440, Math.round(Number(m.limpezaAutoMin) || 0))),
    autoSalvarConfig: m.autoSalvarConfig !== false,
    abaInicial: m.abaInicial === 'mais-recente' ? 'mais-recente' : 'campus',
    extraPathCli: String(m.extraPathCli ?? DEFAULTS_AMBIENTE.extraPathCli).slice(0, 500)
  };
}
function normalizarConfirmacoes(raw: unknown = {}) {
  const m = { ...DEFAULTS_CONFIRMACOES, ...objetoConfig(raw) };
  return {
    pararExecucaoAtiva: m.pararExecucaoAtiva !== false,
    limparEstadoProjeto: m.limparEstadoProjeto !== false,
    excluirAgenteOuConta: m.excluirAgenteOuConta !== false,
    descartarPromptEditado: m.descartarPromptEditado !== false,
    resetarEnergiaGlobal: Boolean(m.resetarEnergiaGlobal)
  };
}
function normalizarFluxos(raw: unknown = {}) {
  const m = { ...DEFAULTS_FLUXOS, ...objetoConfig(raw) };
  return {
    injetarAgentesMd: m.injetarAgentesMd !== false,
    injetarSkillsSetor: m.injetarSkillsSetor !== false,
    verificacaoPosEntrega: Boolean(m.verificacaoPosEntrega),
    comandoPosEntrega: String(m.comandoPosEntrega ?? 'npm test').trim().slice(0, 240),
    salvarArtefatosHistorico: m.salvarArtefatosHistorico !== false
  };
}
function normalizarPerfisCli(raw: unknown = {}) {
  const base: Record<string, { comando: string; args: string[]; modoPermissao: string; descricao: string }> = {};
  const entrada = objetoConfig(raw);
  for (const k of new Set([...Object.keys(DEFAULTS_PERFIS_CLI), ...Object.keys(entrada)])) {
    const id = String(k).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (!id) continue;
    const def = DEFAULTS_PERFIS_CLI[id] || { comando: id, args: ['-p'], modoPermissao: 'padrao', descricao: '' };
    const src = objetoConfig(entrada[k]);
    base[id] = {
      comando: String(src.comando || def.comando).trim().slice(0, 120),
      args: Array.isArray(src.args) ? src.args.map(x => String(x).slice(0, 120)).slice(0, 20) : [...def.args],
      modoPermissao: String(src.modoPermissao ?? def.modoPermissao).slice(0, 60),
      descricao: String(src.descricao ?? def.descricao).slice(0, 180)
    };
  }
  return base;
}

function normalizarMcps(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  const vistos = new Set();
  const out: McpConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const m = objetoConfig(item);
    const id = String(m.id || `mcp_${Math.random().toString(36).slice(2, 7)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const transporte = m.transporte === 'http' ? 'http' : 'stdio';
    const envLimpo: Record<string, string> = {};
    if (m.env && typeof m.env === 'object') {
      for (const [k, v] of Object.entries(m.env)) {
        const kk = String(k).trim().slice(0, 64);
        if (kk) envLimpo[kk] = String(v ?? '').slice(0, 500);
      }
    }
    out.push({
      id,
      nome: String(m.nome || 'Servidor MCP').trim().slice(0, 64),
      descricao: String(m.descricao || '').trim().slice(0, 200),
      transporte,
      comando: String(m.comando || '').trim().slice(0, 120),
      args: Array.isArray(m.args) ? m.args.map(x => String(x).slice(0, 200)).slice(0, 24) : [],
      url: String(m.url || '').trim().slice(0, 300),
      env: envLimpo,
      escopo: String(m.escopo || 'global').slice(0, 64),
      ativo: m.ativo !== false,
      template: String(m.template || '').slice(0, 32)
    });
  }
  return out;
}

const DEFAULTS_SEGURANCA = {
  restringirPastaProjeto: true,
  bloquearDestrutivos: true,
  padroesBloqueados: ['rm -rf /', 'rm -rf ~', 'git push --force', 'git push -f', 'drop database', 'drop table', 'mkfs', ':(){'],
  aprovarComandosTerminal: false
};
function normalizarSeguranca(raw: unknown = {}) {
  const m = { ...DEFAULTS_SEGURANCA, ...objetoConfig(raw) };
  const padroes = Array.isArray(m.padroesBloqueados)
    ? m.padroesBloqueados.map(s => String(s || '').trim()).filter(Boolean).slice(0, 40)
    : [...DEFAULTS_SEGURANCA.padroesBloqueados];
  return {
    restringirPastaProjeto: m.restringirPastaProjeto !== false,
    bloquearDestrutivos: m.bloquearDestrutivos !== false,
    padroesBloqueados: padroes,
    aprovarComandosTerminal: Boolean(m.aprovarComandosTerminal)
  };
}

const DEFAULTS_AGENTES_CFG = {
  abrirComo: 'chat',
  permissoesPadrao: 'ask',
  hooksStatus: true,
  confiarPastaAuto: true,
  gerarTitulosAuto: true,
  cronometroCachePrompt: false,
  agentePadrao: '',
  preferencias: {}
};
const PERMS_AGENTES_VALIDAS = new Set(['ask', 'approve_for_me', 'full_access', 'agent_own']);
function normalizarPermAgente(v: unknown, aceitarHerdar = false) {
  if (aceitarHerdar && v === 'herdar') return 'herdar';
  if (v === 'full') return 'full_access';
  if (v === 'readonly') return 'ask';
  return typeof v === 'string' && PERMS_AGENTES_VALIDAS.has(v) ? v : (aceitarHerdar ? 'herdar' : 'ask');
}

function normalizarAgentesCfg(raw: unknown = {}) {
  const m = { ...DEFAULTS_AGENTES_CFG, ...objetoConfig(raw) };
  const prefs: Record<string, {
    modo: 'chat' | 'cli'; comando: string; modelo: string; effort: string;
    authMethod: string; extraArgs: string[]; permissoes: string; env: Record<string, string>;
  }> = {};
  if (m.preferencias && typeof m.preferencias === 'object') {
    for (const [k, item] of Object.entries(m.preferencias)) {
      if (!item || typeof item !== 'object') continue;
      const v = objetoConfig(item);
      const envLimpo: Record<string, string> = {};
      if (v.env && typeof v.env === 'object') {
        for (const [ek, ev] of Object.entries(v.env)) {
          const kk = String(ek).trim().slice(0, 64);
          if (kk) envLimpo[kk] = String(ev ?? '').slice(0, 500);
        }
      }
      prefs[String(k).slice(0, 40)] = {
        modo: v.modo === 'chat' ? 'chat' : 'cli',
        comando: String(v.comando || '').trim().slice(0, 120),
        modelo: String(v.modelo || '').trim().slice(0, 120),
        effort: ['', 'low', 'medium', 'high', 'max'].includes(String(v.effort || '')) ? String(v.effort || '') : '',
        authMethod: String(v.authMethod || 'cli').slice(0, 32),
        extraArgs: Array.isArray(v.extraArgs) ? v.extraArgs.map(x => String(x).slice(0, 120)).filter(Boolean).slice(0, 24) : [],
        permissoes: normalizarPermAgente(v.permissoes, true),
        env: envLimpo
      };
    }
  }
  return {
    abrirComo: m.abrirComo === 'terminal' ? 'terminal' : 'chat',
    permissoesPadrao: normalizarPermAgente(m.permissoesPadrao, false),
    hooksStatus: m.hooksStatus !== false,
    confiarPastaAuto: m.confiarPastaAuto !== false,
    gerarTitulosAuto: m.gerarTitulosAuto !== false,
    cronometroCachePrompt: Boolean(m.cronometroCachePrompt),
    agentePadrao: String(m.agentePadrao || '').slice(0, 40),
    preferencias: prefs
  };
}

export const PROVEDORES_INTEGRACAO = ['github', 'gitlab', 'bitbucket', 'azure', 'linear'] as const;
export type ProvedorIntegracao = typeof PROVEDORES_INTEGRACAO[number];

interface IntegracaoConfig {
  metodo: string;
  email: string;
  usuario: string;
  org: string;
  host: string;
  token: string;
}
function normalizarIntegracoes(raw: unknown = {}) {
  const out = {} as Record<ProvedorIntegracao, IntegracaoConfig>;
  const src = objetoConfig(raw);
  for (const id of PROVEDORES_INTEGRACAO) {
    const it = objetoConfig(src[id]);
    out[id] = {
      metodo: String(it.metodo || '').slice(0, 32),
      email: String(it.email || '').trim().slice(0, 140),
      usuario: String(it.usuario || '').trim().slice(0, 100),
      org: String(it.org || '').trim().slice(0, 140),
      host: String(it.host || '').trim().slice(0, 200),
      token: String(it.token || '').trim().slice(0, 400)
    };
  }
  return out;
}

function normalizarConfiguracaoLocal(cfg: ConfigAyllu) {
  cfg.ambiente = normalizarAmbiente(cfg.ambiente);
  cfg.confirmacoes = normalizarConfirmacoes(cfg.confirmacoes);
  cfg.fluxos = normalizarFluxos(cfg.fluxos);
  cfg.perfisCli = normalizarPerfisCli(cfg.perfisCli);
}

interface ConfigAyllu extends ConfigCidade, Record<string, unknown> {
  porta?: number;
  prefixoCommit?: string;
  permitirEscritaApi?: boolean;
  orquestracao?: Partial<ReturnType<typeof defaultsOrquestracao>>;
  simulacao?: Record<string, unknown>;
  ambiente?: ReturnType<typeof normalizarAmbiente>;
  confirmacoes?: ReturnType<typeof normalizarConfirmacoes>;
  fluxos?: ReturnType<typeof normalizarFluxos>;
  perfisCli?: ReturnType<typeof normalizarPerfisCli>;
  notificacoes?: Record<string, unknown>;
  aparencia?: Record<string, unknown>;
  sistema?: Record<string, unknown>;
  comandosRapidos?: unknown[];
  agentesConfig?: ReturnType<typeof normalizarAgentesCfg>;
  seguranca?: ReturnType<typeof normalizarSeguranca>;
  integracoes?: ReturnType<typeof normalizarIntegracoes>;
}

function defaultsOrquestracao() {
  return {
    tetoTokensPadrao: 0,
    cooldownMinPadrao: 5,
    descansoAutoRateLimit: true,
    usarPrompter: true,
    revisaoPadrao: false,
    usarQA: true,
    fallbackEntreSalas: true,
    incluirEstadoBriefing: true,
    incluirGitBriefing: true,
    commitsBriefing: 5,
    incluirArquivosContexto: true,
    limiteContextoKb: 24,
    timeoutExecucaoSeg: 180,
    limiarCansado: 50,
    limiarExausto: 20,
    regrasRoteamento: [
      { sala: 'frontend', palavras: 'tela|ui|ux|css|layout|botao|botão|visual|pagina|página|front|design|card|modal' },
      { sala: 'dados', palavras: 'api|banco|sql|dados|schema|json|endpoint|rota|auth|tabela' },
      { sala: 'devops', palavras: 'docker|ci|cd|infra|seguranca|segurança|servidor|nginx|cloud|monitor|log' },
      { sala: 'entrega', palavras: 'deploy|release|git|pr|doc|readme|entrega|build|pacote' }
    ]
  };
}

export function criarConfigLimpa(): ConfigAyllu {
  return {
    porta: 4760,
    checkpointGit: false,
    prefixoCommit: 'ayllu: ',
    permitirEscritaApi: true,
    orquestracao: defaultsOrquestracao(),
    simulacao: {
      velocidadeBonecos: 1,
      mostrarPlaquetas: true,
      mostrarBaloes: true,
      mostrarCarros: true,
      volumeSom: 50
    },
    ambiente: { ...DEFAULTS_AMBIENTE },
    confirmacoes: { ...DEFAULTS_CONFIRMACOES },
    fluxos: { ...DEFAULTS_FLUXOS },
    perfisCli: normalizarPerfisCli({}),
    notificacoes: { ativadas: true, tarefaConcluida: true, precisaAprovacao: true, passagemBastao: true, som: 'triunfo', suprimirEmFoco: false },
    aparencia: { tamanhoFonteLog: 12, mostrarUsoBarra: true, mostrarClisBarra: true, mostrarRecursosBarra: true, mostrarPortasBarra: true },
    sistema: { manterAtivo: 'agente', mobileModo: 'lan', mobileManterTerminal: true, vozAtivada: false, vozIdioma: 'pt-BR', botsAtivados: false, automacoesBeta: false },
    comandosRapidos: [],
    mcps: [],
    contas: [],
    projetos: []
  };
}

function prepararContas(valor: unknown, contas: Readonly<Record<string, ContaRuntime>>): ContaConfig[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .map(objetoConfig)
    .filter(c => c.adapter && c.adapter !== 'demo')
    .filter(c => !(c.adapter === 'cli' && MOTORES_SISTEMA_BLOQUEADOS.has(String(c.comando || '').trim())))
    .map(c => {
      const anterior = contas[String(c.id)];
      const { temApiKeyLocal, chaveDefinida, pronta, limparApiKey, tokensUsados, ...limpo } = c;
      if (limparApiKey) limpo.apiKey = '';
      else if (!limpo.apiKey && anterior?.apiKey) limpo.apiKey = anterior.apiKey;
      return limpo as unknown as ContaConfig;
    });
}

export function criarEstadoConfig(carregarConfigCompleta: () => unknown, vault: Pick<ReturnType<typeof criarCofreSegredos>, 'mesclarRedacted'>) {
  let cfg = objetoConfig(carregarConfigCompleta()) as ConfigAyllu;
  normalizarConfiguracaoLocal(cfg);
  if (!Array.isArray(cfg.projetos)) cfg.projetos = [];
  if (!Array.isArray(cfg.contas)) cfg.contas = [];
  // Remove qualquer conta legada do antigo adaptador "demo"
  cfg.contas = cfg.contas.filter(c => c && c.adapter && c.adapter !== 'demo');
  if (cfg.simulacao) {
    delete cfg.simulacao.demoMinMs;
    delete cfg.simulacao.demoMaxMs;
    delete cfg.simulacao.demoTokensBase;
  }

  const orq = () => ({ tetoTokensPadrao: 0, cooldownMinPadrao: 5, descansoAutoRateLimit: true, revisaoPadrao: false, ...(cfg.orquestracao || {}) });
  const sim = () => cfg.simulacao || {};
  const amb = () => cfg.ambiente || DEFAULTS_AMBIENTE;
  const conf = () => cfg.confirmacoes || DEFAULTS_CONFIRMACOES;
  const flux = () => cfg.fluxos || DEFAULTS_FLUXOS;
  const perfis = () => cfg.perfisCli || DEFAULTS_PERFIS_CLI;
  const notif = () => ({ ativadas: true, tarefaConcluida: true, precisaAprovacao: true, passagemBastao: true, som: 'triunfo', suprimirEmFoco: false, ...(cfg.notificacoes || {}) });
  const apar = () => ({ tamanhoFonteLog: 12, mostrarUsoBarra: true, mostrarClisBarra: true, mostrarRecursosBarra: true, mostrarPortasBarra: true, ...(cfg.aparencia || {}) });
  const sis = () => ({ manterAtivo: 'agente', mobileModo: 'lan', mobileManterTerminal: true, vozAtivada: false, vozIdioma: 'pt-BR', botsAtivados: false, automacoesBeta: false, ...(cfg.sistema || {}) });

  const seg = () => normalizarSeguranca(cfg.seguranca);
  const aprovacoesCmd = new GerenciadorAprovacaoComandos(120_000);

  function analisarComando(textoCmd: string) {
    return analisarComandoDestrutivo(textoCmd, seg().bloquearDestrutivos ? seg().padroesBloqueados : []);
  }

  function verificarComandoDestrutivo(textoCmd: string) {
    const analise = analisarComando(textoCmd);
    return analise.destrutivo ? (analise.motivo || analise.regra) : '';
  }

  const agCfg = () => (cfg.agentesConfig = normalizarAgentesCfg(cfg.agentesConfig));
  const integs = () => (cfg.integracoes = normalizarIntegracoes(cfg.integracoes));

  const cmdsRapidos = () => Array.isArray(cfg.comandosRapidos) ? cfg.comandosRapidos : [];
  const skillsLista = () => (cfg.skills = normalizarSkills(cfg.skills));
  const mcpsLista = () => (cfg.mcps = normalizarMcps(cfg.mcps));

  const estatisticas = {
    tarefasConcluidas: Number(cfg.estatisticas?.tarefasConcluidas || 0),
    tempoTotalMs: Number(cfg.estatisticas?.tempoTotalMs || 0),
    tokensTotais: Number(cfg.estatisticas?.tokensTotais || 0),
    passagensBastao: Number(cfg.estatisticas?.passagensBastao || 0),
    iniciadoEm: Date.now()
  };

  function obterConfig() { return cfg; }

  function importarConfigBackup(dadosBrutos: Record<string, unknown>) {
    const dados = vault.mesclarRedacted(dadosBrutos, cfg);
    cfg = { ...criarConfigLimpa(), ...dados } as ConfigAyllu;
    normalizarConfiguracaoLocal(cfg);
    estatisticas.tarefasConcluidas = Number(cfg.estatisticas?.tarefasConcluidas || 0);
    estatisticas.tempoTotalMs = Number(cfg.estatisticas?.tempoTotalMs || 0);
    estatisticas.tokensTotais = Number(cfg.estatisticas?.tokensTotais || 0);
    estatisticas.passagensBastao = Number(cfg.estatisticas?.passagensBastao || 0);
  }

  function restaurarConfigLimpa() {
    cfg = criarConfigLimpa();
    estatisticas.tarefasConcluidas = 0;
    estatisticas.tempoTotalMs = 0;
    estatisticas.tokensTotais = 0;
    estatisticas.passagensBastao = 0;
  }

  function aplicarConfigCompleta(nc: Record<string, unknown>, CONTAS: Readonly<Record<string, ContaRuntime>>, validarPastaExistente: (pasta: string) => string) {
    const pAlvo = nc.projetoEditadoId && Array.isArray(nc.agentes)
      ? cfg.projetos.find(p => p.id === nc.projetoEditadoId)
      : null;
    const pasta = typeof nc.pasta === 'string' ? nc.pasta.trim() : '';
    const pastaValidada = pAlvo && pasta && pasta !== pAlvo.pasta
      ? validarPastaExistente(pasta)
      : '';

    cfg.checkpointGit = Boolean(nc.checkpointGit);
    cfg.prefixoCommit = String(nc.prefixoCommit || 'ayllu: ').slice(0, 40);
    cfg.permitirEscritaApi = nc.permitirEscritaApi !== false;
    cfg.orquestracao = { ...orq(), ...(nc.orquestracao || {}) };
    if (nc.simulacao && typeof nc.simulacao === 'object') {
      const { demoMinMs, demoMaxMs, demoTokensBase, ...visSim } = objetoConfig(nc.simulacao);
      cfg.simulacao = { ...sim(), ...visSim };
    }
    cfg.ambiente = normalizarAmbiente({ ...amb(), ...(nc.ambiente || {}) });
    cfg.confirmacoes = normalizarConfirmacoes({ ...conf(), ...(nc.confirmacoes || {}) });
    cfg.fluxos = normalizarFluxos({ ...flux(), ...(nc.fluxos || {}) });
    cfg.perfisCli = normalizarPerfisCli({ ...perfis(), ...(nc.perfisCli || {}) });
    if (nc.notificacoes && typeof nc.notificacoes === 'object') cfg.notificacoes = { ...notif(), ...nc.notificacoes };
    if (nc.aparencia && typeof nc.aparencia === 'object') cfg.aparencia = { ...apar(), ...nc.aparencia };
    if (nc.sistema && typeof nc.sistema === 'object') cfg.sistema = { ...sis(), ...nc.sistema };
    if (Array.isArray(nc.comandosRapidos)) cfg.comandosRapidos = nc.comandosRapidos.slice(0, 40);
    if (Array.isArray(nc.skills)) cfg.skills = normalizarSkills(nc.skills);
    if (Array.isArray(nc.mcps)) cfg.mcps = normalizarMcps(nc.mcps);
    if (nc.agentesConfig && typeof nc.agentesConfig === 'object') cfg.agentesConfig = normalizarAgentesCfg({ ...agCfg(), ...nc.agentesConfig });
    if (nc.seguranca && typeof nc.seguranca === 'object') cfg.seguranca = normalizarSeguranca(nc.seguranca);
    cfg.contas = prepararContas(nc.contas, CONTAS);

    if (pAlvo) {
      if (pastaValidada) pAlvo.pasta = pastaValidada;
      pAlvo.checkpointGit = Boolean(nc.checkpointGit);
      pAlvo.agentes = nc.agentes as ProjetoConfig['agentes'];
    }
  }

  function salvarContasIa(contas: unknown, agentePadrao: unknown, CONTAS: Readonly<Record<string, ContaRuntime>>) {
    const parsed = salvarContasIaPayloadSchema.safeParse({
      contas, agentePadrao
    });
    if (!parsed.success) {
      throw new Error(formatarErroZod(parsed.error));
    }
    cfg.contas = prepararContas(parsed.data.contas, CONTAS);
    if (typeof parsed.data.agentePadrao === 'string' && parsed.data.agentePadrao.trim()) {
      cfg.agentesConfig = normalizarAgentesCfg({ ...agCfg(), agentePadrao: parsed.data.agentePadrao.trim() });
    }
  }

  function salvarIntegracao(provedor: ProvedorIntegracao, d: Record<string, unknown>) {
    const integracoes = integs();
    const atual = integracoes[provedor];
    const tokenNovo = String(d.token || '').trim();
    integracoes[provedor] = {
      metodo: String(d.metodo || atual.metodo || '').slice(0, 32),
      email: String(d.email ?? atual.email ?? '').trim().slice(0, 140),
      usuario: String(d.usuario ?? atual.usuario ?? '').trim().slice(0, 100),
      org: String(d.org ?? atual.org ?? '').trim().slice(0, 140),
      host: String(d.host ?? atual.host ?? '').trim().slice(0, 200),
      token: d.limparToken ? '' : (tokenNovo || atual.token || '')
    };
  }

  function desconectarIntegracao(provedor: ProvedorIntegracao) {
    const integracoes = integs();
    integracoes[provedor] = { metodo: '', email: '', usuario: '', org: '', host: '', token: '' };
  }

  function definirManterAtivo(valor: unknown) {
    const manterAtivo = valor === 'ativado' || valor === 'desativado' ? valor : 'agente';
    cfg.sistema = { ...sis(), manterAtivo };
  }

  function definirRevisaoPadrao(valor: boolean) {
    cfg.orquestracao = { ...orq(), revisaoPadrao: valor };
  }

  function montarConfigSnapshot(pasta?: string) {
    return {
      porta: cfg.porta,
      pasta: pasta || '',
      checkpointGit: Boolean(cfg.checkpointGit),
      prefixoCommit: cfg.prefixoCommit || 'ayllu: ',
      permitirEscritaApi: cfg.permitirEscritaApi !== false,
      orquestracao: orq(),
      simulacao: sim(),
      ambiente: amb(),
      confirmacoes: conf(),
      fluxos: flux(),
      perfisCli: perfis(),
      notificacoes: notif(),
      aparencia: apar(),
      sistema: sis(),
      comandosRapidos: cmdsRapidos(),
      skills: skillsLista(),
      mcps: mcpsLista(),
      agentesConfig: agCfg(),
      seguranca: seg()
    };
  }

  return {
    obterConfig, importarConfigBackup, restaurarConfigLimpa, aplicarConfigCompleta, salvarContasIa,
    salvarIntegracao, desconectarIntegracao, definirManterAtivo, definirRevisaoPadrao, montarConfigSnapshot,
    orq, amb, flux, perfis, seg, aprovacoesCmd, analisarComando, verificarComandoDestrutivo,
    agCfg, integs, skillsLista, mcpsLista, estatisticas
  };
}
