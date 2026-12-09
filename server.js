import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import packageInfo from './package.json' with { type: 'json' };
import { abrirBancoAyllu } from './db/database.js';
import { consultarAtualizacoes } from './build-ts/src/updates.js';
import {
  gerarTokenSessao,
  verificarRequisicaoHttp,
  verificarHandshakeWs,
  selecionarSubprotocoloWs,
  sanitizarSegredosRecursivo,
  montarHeaderCsp
} from './build-ts/src/security/auth.js';
import {
  dockerProjetoBodySchema,
  dockerContainersQuerySchema,
  dockerLogsQuerySchema,
  dockerGerarComposeBodySchema,
  backupImportBodySchema,
  salvarContasIaPayloadSchema,
  formatarErroZod
} from './build-ts/src/security/validators.js';
import {
  resolverCaminhoSeguro,
  estaDentroDeSeguro,
  validarCwdProjetoSeguro,
  obterRaizesSensiveisSistema
} from './build-ts/src/security/pathGuard.js';
import {
  analisarComandoDestrutivo,
  tokenizarComandoSeguro,
  GerenciadorAprovacaoComandos
} from './build-ts/src/security/commandGuard.js';
import { criarCofreSegredos } from './build-ts/src/security/secretVault.js';

const APP_VERSION = packageInfo.version;
const VERSAO = `v${APP_VERSION}`;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(ROOT, '..');
const PUB_DIR = path.join(ROOT, 'public');
const HOME_DIR = process.env.HOME || process.env.USERPROFILE || os.homedir() || '';

function resolverDiretorioDados() {
  if (process.env.AYLLU_DATA_DIR) {
    const d = path.resolve(process.env.AYLLU_DATA_DIR);
    fs.mkdirSync(d, { recursive: true });
    return d;
  }
  const raizGravavel = (() => {
    if (process.env.AYLLU_PACKAGED === '1') return false;
    try { fs.accessSync(ROOT, fs.constants.W_OK); return true; } catch { return false; }
  })();
  if (raizGravavel) return ROOT;
  const baseOs = process.platform === 'win32'
    ? path.join(process.env.APPDATA || path.join(HOME_DIR, 'AppData', 'Roaming'), 'Ayllu')
    : process.platform === 'darwin'
      ? path.join(HOME_DIR, 'Library', 'Application Support', 'Ayllu')
      : path.join(process.env.XDG_CONFIG_HOME || path.join(HOME_DIR, '.config'), 'ayllu');
  fs.mkdirSync(baseOs, { recursive: true });
  return baseOs;
}

const DATA_DIR = resolverDiretorioDados();
const CFG_PATH = path.join(DATA_DIR, 'config.json');
const RAIZES_BLOQUEADAS_PROJETO = obterRaizesSensiveisSistema([DATA_DIR]);
const RAIZES_BLOQUEADAS_NOTAS_FALLBACK = obterRaizesSensiveisSistema();

const vault = criarCofreSegredos({
  dataDir: DATA_DIR,
  masterKeyHex: process.env.AYLLU_VAULT_KEY
});
delete process.env.AYLLU_VAULT_KEY;

function estaDentroDe(alvo, base) {
  const blockedRoots = path.resolve(base) === path.resolve(PUB_DIR) ? [] : RAIZES_BLOQUEADAS_PROJETO;
  return estaDentroDeSeguro(alvo, base, { blockedRoots });
}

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

// ============================================================================
// PERFIS OFICIAIS DE AGENTES CLI (AGENT_PROFILES — FONTE ÚNICA DE VERDADE)
// ============================================================================
const AGENT_PROFILES = {
  agy: {
    id: 'agy', nome: 'Antigravity', bin: 'agy', aliases: ['agy'],
    docsUrl: 'https://antigravity.google/docs',
    installCmd: 'Instale o app Antigravity e habilite agy no PATH',
    installSpec: null,
    descricao: 'Antigravity CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: ['--mode', 'auto'], full_access: ['--dangerously-skip-permissions'], agent_own: [] },
    supportsModel: true, modelFlag: '--model', models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'claude-sonnet-4'],
    supportsEffort: true, effortFlag: '--effort', efforts: ['low', 'medium', 'high', 'max']
  },
  claude: {
    id: 'claude', nome: 'Claude Code', bin: 'claude', aliases: ['claude'],
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code',
    installCmd: 'npm install -g @anthropic-ai/claude-code',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@anthropic-ai/claude-code'] },
    descricao: 'Anthropic Claude Code CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: ['--permission-mode', 'default'], approve_for_me: ['--permission-mode', 'acceptEdits'], full_access: ['--dangerously-skip-permissions'], agent_own: [] },
    supportsModel: true, modelFlag: '--model', models: ['claude-sonnet-4-20250514', 'claude-opus-4-20250514', 'claude-3-5-haiku-latest'],
    supportsEffort: true, effortFlag: '--effort', efforts: ['low', 'medium', 'high', 'max']
  },
  codex: {
    id: 'codex', nome: 'OpenAI Codex', bin: 'codex', aliases: ['codex'],
    docsUrl: 'https://github.com/openai/codex',
    installCmd: 'npm install -g @openai/codex',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@openai/codex'] },
    descricao: 'OpenAI Codex CLI',
    promptFlag: ['exec'],
    permissionFlags: { ask: ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'], approve_for_me: ['--approve-for-me'], full_access: ['--dangerously-bypass-approvals-and-sandbox'], agent_own: [] },
    supportsModel: true, modelFlag: '--model', models: ['o3', 'o4-mini', 'gpt-4.1', 'gpt-5-codex'],
    supportsEffort: true, effortFlag: '--effort', efforts: ['low', 'medium', 'high', 'max']
  },
  gemini: {
    id: 'gemini', nome: 'Gemini CLI', bin: 'gemini', aliases: ['gemini'],
    docsUrl: 'https://github.com/google-gemini/gemini-cli',
    installCmd: 'npm install -g @google/gemini-cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@google/gemini-cli'] },
    descricao: 'Google Gemini CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: ['--approval-mode=default'], approve_for_me: ['--approval-mode=auto_edit'], full_access: ['--approval-mode=yolo'], agent_own: [] },
    supportsModel: true, modelFlag: '-m', models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  copilot: {
    id: 'copilot', nome: 'GitHub Copilot', bin: 'copilot', aliases: ['copilot'],
    docsUrl: 'https://docs.github.com/en/copilot',
    installCmd: 'brew install copilot-cli',
    installSpec: { cmd: 'brew', args: ['install', 'copilot-cli'] },
    descricao: 'GitHub Copilot CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['--yolo'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  kimi: {
    id: 'kimi', nome: 'Kimi', bin: 'kimi', aliases: ['kimi'],
    docsUrl: 'https://github.com/MoonshotAI/kimi-cli',
    installCmd: 'brew install kimi-cli',
    installSpec: { cmd: 'brew', args: ['install', 'kimi-cli'] },
    descricao: 'Kimi CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: ['--yolo'], full_access: ['--auto'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  'cursor-agent': {
    id: 'cursor-agent', nome: 'Cursor CLI', bin: 'cursor-agent', aliases: ['agent', 'cursor-agent'],
    docsUrl: 'https://docs.cursor.com/cli/overview',
    installCmd: 'curl https://cursor.com/install -fsS | bash',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@cursor/cli'] },
    descricao: 'Cursor Agent CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: ['--force', '--sandbox', 'enabled'], full_access: ['--force'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  grok: {
    id: 'grok', nome: 'Grok', bin: 'grok', aliases: ['grok'],
    docsUrl: 'https://github.com/superagent-ai/grok-cli',
    installCmd: 'npm install -g @vibe-kit/grok-cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@vibe-kit/grok-cli'] },
    descricao: 'Grok CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: ['--permission-mode', 'default'], approve_for_me: ['--yolo'], full_access: ['--permission-mode', 'bypassPermissions'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: true, effortFlag: '--effort', efforts: ['low', 'medium', 'high', 'max']
  },
  qwen: {
    id: 'qwen', nome: 'Qwen Code', bin: 'qwen', aliases: ['qwen'],
    docsUrl: 'https://github.com/QwenLM/qwen-code',
    installCmd: 'npm install -g @qwen-code/qwen-code',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@qwen-code/qwen-code'] },
    descricao: 'Qwen Code CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: ['--approval-mode', 'default'], approve_for_me: ['--approval-mode', 'auto'], full_access: ['--approval-mode', 'yolo'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  vibe: {
    id: 'vibe', nome: 'Mistral Vibe', bin: 'vibe', aliases: ['vibe'],
    docsUrl: 'https://github.com/mistralai/mistral-vibe',
    installCmd: 'pip install mistral-vibe',
    installSpec: { cmd: 'pip', args: ['install', 'mistral-vibe'] },
    descricao: 'Mistral Vibe CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: ['--approval-policy', 'ask'], approve_for_me: ['--approval-policy', 'smart-approve'], full_access: ['--auto-approve'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  aider: {
    id: 'aider', nome: 'Aider', bin: 'aider', aliases: ['aider'],
    docsUrl: 'https://aider.chat/docs/',
    installCmd: 'pip install aider-chat',
    installSpec: { cmd: 'pip', args: ['install', 'aider-chat'] },
    descricao: 'Aider CLI',
    promptFlag: ['--message'],
    permissionFlags: { ask: [], approve_for_me: ['--yes-always', '--no-suggest-shell-commands'], full_access: ['--yes-always'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  cline: {
    id: 'cline', nome: 'Cline', bin: 'cline', aliases: ['cline'],
    docsUrl: 'https://docs.cline.bot',
    installCmd: 'npm install -g cline',
    installSpec: { cmd: 'npm', args: ['install', '-g', 'cline'] },
    descricao: 'Cline CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: ['--auto-approve', 'false'], approve_for_me: [], full_access: ['--auto-approve', 'true'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  opencode: {
    id: 'opencode', nome: 'OpenCode', bin: 'opencode', aliases: ['opencode'],
    docsUrl: 'https://opencode.ai/docs',
    installCmd: 'npm install -g opencode-ai',
    installSpec: { cmd: 'npm', args: ['install', '-g', 'opencode-ai'] },
    descricao: 'OpenCode CLI',
    promptFlag: ['run'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['--yolo'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  amp: {
    id: 'amp', nome: 'Amp', bin: 'amp', aliases: ['amp'],
    docsUrl: 'https://ampcode.com/manual',
    installCmd: 'npm install -g @sourcegraph/amp',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@sourcegraph/amp'] },
    descricao: 'Amp CLI',
    promptFlag: ['-x'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['--dangerously-allow-all'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  droid: {
    id: 'droid', nome: 'Factory Droid', bin: 'droid', aliases: ['droid'],
    docsUrl: 'https://docs.factory.ai/cli',
    installCmd: 'npm install -g @factory-ai/droid',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@factory-ai/droid'] },
    descricao: 'Factory Droid CLI',
    promptFlag: ['exec'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['--skip-permissions-unsafe'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  'kiro-cli': {
    id: 'kiro-cli', nome: 'Kiro', bin: 'kiro-cli', aliases: ['kiro-cli', 'kiro'],
    docsUrl: 'https://kiro.dev/docs/cli/',
    installCmd: 'brew install kiro-cli',
    installSpec: { cmd: 'brew', args: ['install', 'kiro-cli'] },
    descricao: 'Kiro CLI',
    promptFlag: ['chat'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['chat', '--trust-all-tools'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  hermes: {
    id: 'hermes', nome: 'Hermes', bin: 'hermes', aliases: ['hermes'],
    docsUrl: 'https://github.com/NousResearch/hermes-agent',
    installCmd: 'pip install hermes-agent',
    installSpec: { cmd: 'pip', args: ['install', 'hermes-agent'] },
    descricao: 'Hermes CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['--yolo'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  mimo: {
    id: 'mimo', nome: 'MiMo Code', bin: 'mimo', aliases: ['mimo'],
    docsUrl: 'https://github.com/XiaomiMiMo/mimo-code',
    installCmd: 'npm install -g mimo-code',
    installSpec: { cmd: 'npm', args: ['install', '-g', 'mimo-code'] },
    descricao: 'MiMo Code CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: ['--dangerously-skip-permissions'], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  goose: {
    id: 'goose', nome: 'Goose', bin: 'goose', aliases: ['goose'],
    docsUrl: 'https://block.github.io/goose/',
    installCmd: 'brew install block-goose-cli',
    installSpec: { cmd: 'brew', args: ['install', 'block-goose-cli'] },
    descricao: 'Goose CLI',
    promptFlag: ['run', '-t'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    permissionEnv: { full_access: { GOOSE_MODE: 'auto' } },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  ollama: {
    id: 'ollama', nome: 'Ollama', bin: 'ollama', aliases: ['ollama'],
    docsUrl: 'https://ollama.com/download',
    installCmd: 'brew install ollama',
    installSpec: { cmd: 'brew', args: ['install', 'ollama'] },
    descricao: 'Ollama Local',
    promptFlag: ['run', 'qwen2.5-coder:7b'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  cn: {
    id: 'cn', nome: 'Continue', bin: 'cn', aliases: ['cn'],
    docsUrl: 'https://docs.continue.dev/cli',
    installCmd: 'npm install -g @continuedev/cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@continuedev/cli'] },
    descricao: 'Continue CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  qodercli: {
    id: 'qodercli', nome: 'Qoder CLI', bin: 'qodercli', aliases: ['qodercli'],
    docsUrl: 'https://qoder.com/docs',
    installCmd: 'npm install -g @qoder-ai/cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@qoder-ai/cli'] },
    descricao: 'Qoder CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  kilo: {
    id: 'kilo', nome: 'Kilo', bin: 'kilo', aliases: ['kilo'],
    docsUrl: 'https://kilocode.ai/docs',
    installCmd: 'npm install -g @kilocode/cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@kilocode/cli'] },
    descricao: 'Kilo CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  trae: {
    id: 'trae', nome: 'Trae', bin: 'trae', aliases: ['trae'],
    docsUrl: 'https://github.com/bytedance/trae-agent',
    installCmd: 'pip install trae-agent',
    installSpec: { cmd: 'pip', args: ['install', 'trae-agent'] },
    descricao: 'Trae Agent CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  codebuff: {
    id: 'codebuff', nome: 'CodeBuff', bin: 'codebuff', aliases: ['codebuff'],
    docsUrl: 'https://www.codebuff.com/docs',
    installCmd: 'npm install -g codebuff',
    installSpec: { cmd: 'npm', args: ['install', '-g', 'codebuff'] },
    descricao: 'CodeBuff CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  roo: {
    id: 'roo', nome: 'Roo Code', bin: 'roo', aliases: ['roo'],
    docsUrl: 'https://docs.roocode.com',
    installCmd: 'npm install -g @roocode/cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', '@roocode/cli'] },
    descricao: 'Roo Code CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  },
  deepseek: {
    id: 'deepseek', nome: 'DeepSeek', bin: 'deepseek', aliases: ['deepseek'],
    docsUrl: 'https://api-docs.deepseek.com',
    installCmd: 'npm install -g deepseek-cli',
    installSpec: { cmd: 'npm', args: ['install', '-g', 'deepseek-cli'] },
    descricao: 'DeepSeek CLI',
    promptFlag: ['-p'],
    permissionFlags: { ask: [], approve_for_me: [], full_access: [], agent_own: [] },
    supportsModel: false, modelFlag: '', models: [],
    supportsEffort: false, effortFlag: '', efforts: []
  }
};

const DEFAULTS_PERFIS_CLI = Object.fromEntries(
  Object.values(AGENT_PROFILES).map(p => [p.id, { comando: p.bin, args: [...p.promptFlag], modoPermissao: 'ask', descricao: p.descricao }])
);

const EDITORES_VALIDOS = new Set(['vscode', 'cursor', 'zed', 'finder', 'terminal']);
const ISOLAMENTOS_VALIDOS = new Set(['compartilhado', 'por-sala']);
const PORTES_VALIDOS = new Set(['estudio', 'agencia', 'sede']);

const DIRETRIZES_SETOR = {
  core: 'Diretrizes Técnicas do Setor (Engenharia Core): Priorize arquitetura modular, contratos claros entre módulos e tratamento explícito de erros.',
  frontend: 'Diretrizes Técnicas do Setor (Produto & UI): Construa interfaces semânticas, responsivas, acessíveis (WCAG AA) e com estados visuais bem definidos.',
  dados: 'Diretrizes Técnicas do Setor (Arquitetura & Dados): Valide entradas nas fronteiras, preserve idempotência e proteja contra injeção e path traversal.',
  qa: 'Diretrizes Técnicas do Setor (Qualidade & Verificação): Inspecione casos de borda, condições de corrida, vazamento de recursos e aderência ao pedido.',
  devops: 'Diretrizes Técnicas do Setor (Infra & Segurança): Endureça execuções locais (127.0.0.1, shell: false) e mantenha automações reprodutíveis.',
  entrega: 'Diretrizes Técnicas do Setor (Integração & Releases): Mantenha entregas coesas, changelogs objetivos e verificações limpas de build.',
  prompt: 'Diretrizes Técnicas do Setor (Prompt & Escopo): Converta objetivos em especificações acionáveis listando arquivos impactados e critérios de aceite.'
};

const MOTORES_SISTEMA_BLOQUEADOS = new Set(['git', 'gh', 'glab', 'node', 'code', 'cursor', 'zed']);

const CATALOGO_CLIS = [
  ...Object.values(AGENT_PROFILES).map(p => ({
    id: p.id,
    nome: p.nome,
    comando: p.bin,
    aliases: p.aliases || [p.bin],
    categoria: 'agente-cli',
    installCmd: p.installCmd,
    presetArgs: [...p.promptFlag],
    descricao: p.descricao
  })),
  { id: 'git', nome: 'Git', comando: 'git', aliases: ['git'], categoria: 'sistema', presetArgs: [], descricao: 'Controle de versão e isolamento por worktrees' },
  { id: 'gh', nome: 'GitHub CLI', comando: 'gh', aliases: ['gh'], categoria: 'sistema', presetArgs: [], descricao: 'Automação de PRs e repositórios GitHub' },
  { id: 'glab', nome: 'GitLab CLI', comando: 'glab', aliases: ['glab'], categoria: 'sistema', presetArgs: [], descricao: 'Automação de MRs e repositórios GitLab' },
  { id: 'node', nome: 'Node.js', comando: 'node', aliases: ['node'], categoria: 'sistema', presetArgs: [], descricao: 'Runtime JavaScript local' },
  { id: 'code', nome: 'VS Code', comando: 'code', aliases: ['code'], categoria: 'sistema', presetArgs: [], descricao: 'Visual Studio Code CLI' },
  { id: 'cursor', nome: 'Cursor', comando: 'cursor', aliases: ['cursor'], categoria: 'sistema', presetArgs: [], descricao: 'Cursor AI Editor CLI' }
];

// ============================================================================
// GERADORES DE PLANTAS E EQUIPES EXCLUSIVAS POR PORTE (ESTÚDIO, AGÊNCIA, SEDE)
// ============================================================================

export function gerarSalasPorPorte(porte = 'sede') {
  if (porte === 'estudio') {
    return [
      { id: 'copa', nome: 'Café & Copa', caminho: '/Comum/Copa', tipo: 'copa', linha: 0, col: 0 },
      { id: 'presidencia', nome: 'Sala do Diretor Geral', caminho: '/Executivo/Presidência', tipo: 'exclusiva-lider', linha: 0, col: 1 },
      { id: 'lounge', nome: 'Descanso & Lounge', caminho: '/Comum/Dormitório', tipo: 'dormitorio', linha: 1, col: 0 },
      { id: 'core', nome: 'Estúdio Full-Stack & QA', caminho: '/Estúdio/Engenharia', tipo: 'trabalho', linha: 1, col: 1 }
    ];
  }
  if (porte === 'agencia') {
    return [
      { id: 'copa', nome: 'Copa Gourmet', caminho: '/Comum/Copa', tipo: 'copa', linha: 0, col: 0 },
      { id: 'presidencia', nome: 'Sala do Diretor Geral', caminho: '/Executivo/Presidência', tipo: 'exclusiva-lider', linha: 0, col: 1 },
      { id: 'frontend', nome: 'Produto, Prompt & UI', caminho: '/Agência/Produto-UI', tipo: 'trabalho', linha: 0, col: 2 },
      { id: 'lounge', nome: 'Lounge & Dormitório', caminho: '/Comum/Dormitório', tipo: 'dormitorio', linha: 1, col: 0 },
      { id: 'core', nome: 'Engenharia & API', caminho: '/Agência/Engenharia', tipo: 'trabalho', linha: 1, col: 1 },
      { id: 'qa', nome: 'Qualidade & Releases', caminho: '/Agência/Qualidade-QA', tipo: 'trabalho', linha: 1, col: 2 }
    ];
  }
  return [
    { id: 'copa', nome: 'Copa', caminho: '/Comum/Copa', tipo: 'copa', linha: 0, col: 0 },
    { id: 'presidencia', nome: 'Sala do Diretor Geral', caminho: '/Executivo/Presidência', tipo: 'exclusiva-lider', linha: 0, col: 1 },
    { id: 'prompt', nome: 'Prompt & Escopo', caminho: '/Escritório/Prompt-Escopo', tipo: 'trabalho', linha: 0, col: 2 },
    { id: 'core', nome: 'Engenharia - Core', caminho: '/Escritório/Engenharia-Core', tipo: 'trabalho', linha: 0, col: 3 },
    { id: 'frontend', nome: 'Produto - Interface & UI', caminho: '/Escritório/Produto-UI', tipo: 'trabalho', linha: 0, col: 4 },
    { id: 'lounge', nome: 'Lounge & Dormitório', caminho: '/Comum/Dormitório', tipo: 'dormitorio', linha: 1, col: 0 },
    { id: 'qa', nome: 'Qualidade & Verificação', caminho: '/Escritório/Qualidade-QA', tipo: 'trabalho', linha: 1, col: 1 },
    { id: 'dados', nome: 'Arquitetura & Dados', caminho: '/Escritório/Dados-API', tipo: 'trabalho', linha: 1, col: 2 },
    { id: 'entrega', nome: 'Integração & Releases', caminho: '/Escritório/Releases', tipo: 'trabalho', linha: 1, col: 3 },
    { id: 'devops', nome: 'Infra & Segurança', caminho: '/Escritório/Infra-Sec', tipo: 'trabalho', linha: 1, col: 4 }
  ];
}

export function gerarEquipePorPorte(porte = 'sede', prefixoId = 'p0', contaA = 'A', contaB = 'B') {
  const pid = s => `${prefixoId}_${s}`;
  if (porte === 'estudio') {
    return [
      { id: pid('lider'), nome: 'Diretor do Estúdio', papel: 'lider', sala: 'presidencia', conta: contaA, limite: 0, resetMin: 60, promptSistema: 'Coordene entregas enxutas e diretas neste estúdio.', visual: { pele: '#f1c29b', cabelo: '#2c221e', camisa: '#b45309', estilo: 3, acessorio: 'gravata' } },
      { id: pid('pe'), nome: 'Líder de Escopo', papel: 'engenheiro-de-prompt', sala: 'core', conta: contaA, limite: 2200, resetMin: 2, promptSistema: 'Converta o pedido em um plano enxuto e acionável. Responda apenas com o prompt.', visual: { pele: '#e0ac82', cabelo: '#4a2e1b', camisa: '#7c3aed', estilo: 1, acessorio: 'oculos' } },
      { id: pid('dev1'), nome: 'Dev Full-Stack I', papel: 'codador', sala: 'core', conta: contaA, limite: 900, resetMin: 1, promptSistema: 'Construa código completo, limpo e pragmático.', visual: { pele: '#c6865c', cabelo: '#181516', camisa: '#2563eb', estilo: 0, acessorio: 'headset' } },
      { id: pid('dev2'), nome: 'Dev Full-Stack II', papel: 'codador', sala: 'core', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Assuma o bastão mantendo simplicidade e velocidade.', visual: { pele: '#f6d2b8', cabelo: '#8c4a27', camisa: '#059669', estilo: 2, acessorio: 'oculos' } },
      { id: pid('qa1'), nome: 'Inspetor QA', papel: 'revisor', sala: 'core', conta: contaB, limite: 2000, resetMin: 1, promptSistema: 'Valide casos de borda rapidamente.', visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#0d9488', estilo: 1, acessorio: 'nenhum' } }
    ];
  }
  if (porte === 'agencia') {
    return [
      { id: pid('lider'), nome: 'Diretor Executivo', papel: 'lider', sala: 'presidencia', conta: contaA, limite: 0, resetMin: 60, promptSistema: 'Coordene produto, engenharia e qualidade da agência.', visual: { pele: '#e0ac82', cabelo: '#1f1b18', camisa: '#1d4ed8', estilo: 0, acessorio: 'gravata' } },
      { id: pid('pe'), nome: 'Estrategista de Prompt', papel: 'engenheiro-de-prompt', sala: 'frontend', conta: contaA, limite: 2400, resetMin: 2, promptSistema: 'Estruture especificações técnicas claras de produto e engenharia. Responda apenas com o prompt.', visual: { pele: '#f6d2b8', cabelo: '#6e3b23', camisa: '#9333ea', estilo: 2, acessorio: 'oculos' } },
      { id: pid('ui1'), nome: 'Tech Designer UI', papel: 'codador', sala: 'frontend', conta: contaA, limite: 1400, resetMin: 1, promptSistema: 'Desenvolva interfaces refinadas, responsivas e acessíveis.', visual: { pele: '#f1c29b', cabelo: '#b4532a', camisa: '#db2777', estilo: 2, acessorio: 'oculos' } },
      { id: pid('ui2'), nome: 'Eng. Frontend', papel: 'codador', sala: 'frontend', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Implemente componentes modulares e interações fluidas.', visual: { pele: '#c6865c', cabelo: '#1a1718', camisa: '#0284c7', estilo: 1, acessorio: 'headset' } },
      { id: pid('dev1'), nome: 'Eng. Backend Alfa', papel: 'codador', sala: 'core', conta: contaA, limite: 900, resetMin: 1, promptSistema: 'Implemente APIs, regras de negócio e persistência seguras.', visual: { pele: '#8d5534', cabelo: '#181516', camisa: '#2563eb', estilo: 0, acessorio: 'oculos' } },
      { id: pid('dev2'), nome: 'Eng. Backend Beta', papel: 'codador', sala: 'core', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Continue implementações backend preservando contratos e segurança.', visual: { pele: '#f1c29b', cabelo: '#5c3824', camisa: '#059669', estilo: 3, acessorio: 'bigode' } },
      { id: pid('dev3'), nome: 'Integrador de Sistemas', papel: 'codador', sala: 'core', conta: contaA, limite: 1800, resetMin: 2, promptSistema: 'Una frontend, APIs e automações sem regressões.', visual: { pele: '#e0ac82', cabelo: '#2c221e', camisa: '#e11d48', estilo: 1, acessorio: 'headset' } },
      { id: pid('qa1'), nome: 'Analista QA', papel: 'revisor', sala: 'qa', conta: contaA, limite: 2000, resetMin: 1, promptSistema: 'Verifique qualidade funcional, acessibilidade e segurança.', visual: { pele: '#f6d2b8', cabelo: '#d49b38', camisa: '#16a34a', estilo: 2, acessorio: 'oculos' } },
      { id: pid('qa2'), nome: 'Guardião de Release', papel: 'revisor', sala: 'qa', conta: contaB, limite: 2000, resetMin: 1, promptSistema: 'Audite prontidão de entrega e casos extremos.', visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#ea580c', estilo: 3, acessorio: 'headset' } }
    ];
  }
  return [
    { id: pid('lider'), nome: 'Diretor Geral', papel: 'lider', sala: 'presidencia', conta: contaA, limite: 0, resetMin: 60, promptSistema: 'Coordene os esquadrões mantendo foco estrito no objetivo principal do projeto.', visual: { pele: '#f1c29b', cabelo: '#2c221e', camisa: '#d97724', estilo: 0, acessorio: 'gravata' } },
    { id: pid('pe'), nome: 'Arquiteto de Prompt', papel: 'engenheiro-de-prompt', sala: 'prompt', conta: contaA, limite: 2400, resetMin: 2, promptSistema: 'Reescreva o pedido como especificação técnica clara e acionável. Responda apenas com o prompt final.', visual: { pele: '#e0ac82', cabelo: '#4a2e1b', camisa: '#7c4dff', estilo: 1, acessorio: 'oculos' } },
    { id: pid('pauta'), nome: 'Curador de Escopo', papel: 'engenheiro-de-prompt', sala: 'prompt', conta: contaB, limite: 2400, resetMin: 2, promptSistema: 'Transforme o pedido em requisitos claros e critérios de aceite concisos. Responda apenas com o prompt.', visual: { pele: '#f6d2b8', cabelo: '#8c4a27', camisa: '#3b82f6', estilo: 2, acessorio: 'headset' } },
    { id: pid('dev1'), nome: 'Dev Alfa', papel: 'codador', sala: 'core', conta: contaA, limite: 600, resetMin: 1, promptSistema: 'Escreva código limpo, modular, seguro e sem dependências desnecessárias.', visual: { pele: '#c6865c', cabelo: '#1a1718', camisa: '#2563eb', estilo: 0, acessorio: 'oculos' } },
    { id: pid('dev2'), nome: 'Dev Beta', papel: 'codador', sala: 'core', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Continue o trabalho com atenção ao contexto recebido no bastão.', visual: { pele: '#f1c29b', cabelo: '#5c3824', camisa: '#059669', estilo: 3, acessorio: 'bigode' } },
    { id: pid('dev3'), nome: 'Integrador Core', papel: 'codador', sala: 'core', conta: contaA, limite: 1800, resetMin: 2, promptSistema: 'Garanta integração coesa entre módulos e tratamento de erros.', visual: { pele: '#8d5534', cabelo: '#181516', camisa: '#e11d48', estilo: 1, acessorio: 'headset' } },
    { id: pid('ui1'), nome: 'Designer de UI', papel: 'codador', sala: 'frontend', conta: contaA, limite: 1500, resetMin: 1, promptSistema: 'Priorize hierarquia visual clara, responsividade e acessibilidade WCAG.', visual: { pele: '#f6d2b8', cabelo: '#b4532a', camisa: '#db2777', estilo: 2, acessorio: 'oculos' } },
    { id: pid('ui2'), nome: 'Dev Frontend', papel: 'codador', sala: 'frontend', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Construa componentes HTML/CSS/JS semânticos e rápidos.', visual: { pele: '#e0ac82', cabelo: '#221d24', camisa: '#0284c7', estilo: 0, acessorio: 'nenhum' } },
    { id: pid('qa1'), nome: 'Verificador QA', papel: 'revisor', sala: 'qa', conta: contaA, limite: 2000, resetMin: 1, promptSistema: 'Verifique bugs de borda, segurança e aderência ao pedido.', visual: { pele: '#f1c29b', cabelo: '#d49b38', camisa: '#16a34a', estilo: 2, acessorio: 'oculos' } },
    { id: pid('qa2'), nome: 'Caçador de Bugs', papel: 'revisor', sala: 'qa', conta: contaB, limite: 2000, resetMin: 1, promptSistema: 'Inspecione falhas lógicas, vazamentos de estado e segurança.', visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#ea580c', estilo: 3, acessorio: 'headset' } },
    { id: pid('db1'), nome: 'Arquiteto de Dados', papel: 'codador', sala: 'dados', conta: contaA, limite: 1800, resetMin: 2, promptSistema: 'Modele esquemas de dados, contratos de API e validações.', visual: { pele: '#e0ac82', cabelo: '#3b2820', camisa: '#4f46e5', estilo: 1, acessorio: 'bigode' } },
    { id: pid('db2'), nome: 'Engenheiro de API', papel: 'codador', sala: 'dados', conta: contaB, limite: 1800, resetMin: 2, promptSistema: 'Implemente rotas HTTP/WebSocket seguras e idempotentes.', visual: { pele: '#f6d2b8', cabelo: '#2c221e', camisa: '#0d9488', estilo: 0, acessorio: 'nenhum' } },
    { id: pid('rel1'), nome: 'Maestro de PRs', papel: 'codador', sala: 'entrega', conta: contaA, limite: 2000, resetMin: 2, promptSistema: 'Documente mudanças claramente e estruture scripts de release.', visual: { pele: '#c6865c', cabelo: '#1f1b18', camisa: '#9333ea', estilo: 3, acessorio: 'oculos' } },
    { id: pid('sec1'), nome: 'Guardião de Infra', papel: 'codador', sala: 'devops', conta: contaB, limite: 2000, resetMin: 2, promptSistema: 'Endureça configurações, automações e observabilidade local.', visual: { pele: '#f1c29b', cabelo: '#6e3b23', camisa: '#0f766e', estilo: 2, acessorio: 'headset' } }
  ];
}

// ============================================================================
// NORMALIZAÇÃO DE CONFIGURAÇÃO GLOBAL E MULTI-PROJETO
// ============================================================================

function normalizarAmbiente(raw = {}) {
  const m = { ...DEFAULTS_AMBIENTE, ...(raw && typeof raw === 'object' ? raw : {}) };
  return {
    editorPadrao: EDITORES_VALIDOS.has(m.editorPadrao) ? m.editorPadrao : 'vscode',
    isolamentoWorktree: ISOLAMENTOS_VALIDOS.has(m.isolamentoWorktree) ? m.isolamentoWorktree : 'compartilhado',
    ocultarWorktreesExternas: Boolean(m.ocultarWorktreesExternas),
    limpezaAutoMin: Math.max(0, Math.min(1440, Math.round(Number(m.limpezaAutoMin) || 0))),
    autoSalvarConfig: m.autoSalvarConfig !== false,
    abaInicial: m.abaInicial === 'mais-recente' ? 'mais-recente' : 'campus',
    extraPathCli: String(m.extraPathCli ?? DEFAULTS_AMBIENTE.extraPathCli).slice(0, 500)
  };
}
function normalizarConfirmacoes(raw = {}) {
  const m = { ...DEFAULTS_CONFIRMACOES, ...(raw && typeof raw === 'object' ? raw : {}) };
  return {
    pararExecucaoAtiva: m.pararExecucaoAtiva !== false,
    limparEstadoProjeto: m.limparEstadoProjeto !== false,
    excluirAgenteOuConta: m.excluirAgenteOuConta !== false,
    descartarPromptEditado: m.descartarPromptEditado !== false,
    resetarEnergiaGlobal: Boolean(m.resetarEnergiaGlobal)
  };
}
function normalizarFluxos(raw = {}) {
  const m = { ...DEFAULTS_FLUXOS, ...(raw && typeof raw === 'object' ? raw : {}) };
  return {
    injetarAgentesMd: m.injetarAgentesMd !== false,
    injetarSkillsSetor: m.injetarSkillsSetor !== false,
    verificacaoPosEntrega: Boolean(m.verificacaoPosEntrega),
    comandoPosEntrega: String(m.comandoPosEntrega ?? 'npm test').trim().slice(0, 240),
    salvarArtefatosHistorico: m.salvarArtefatosHistorico !== false
  };
}
function normalizarPerfisCli(raw = {}) {
  const base = {};
  const entrada = raw && typeof raw === 'object' ? raw : {};
  for (const k of new Set([...Object.keys(DEFAULTS_PERFIS_CLI), ...Object.keys(entrada)])) {
    const id = String(k).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (!id) continue;
    const def = DEFAULTS_PERFIS_CLI[id] || { comando: id, args: ['-p'], modoPermissao: 'padrao', descricao: '' };
    const src = entrada[k] && typeof entrada[k] === 'object' ? entrada[k] : {};
    base[id] = {
      comando: String(src.comando || def.comando).trim().slice(0, 120),
      args: Array.isArray(src.args) ? src.args.map(x => String(x).slice(0, 120)).slice(0, 20) : [...def.args],
      modoPermissao: String(src.modoPermissao ?? def.modoPermissao).slice(0, 60),
      descricao: String(src.descricao ?? def.descricao).slice(0, 180)
    };
  }
  return base;
}

function criarConfigLimpa() {
  return {
    porta: 4760,
    checkpointGit: false,
    prefixoCommit: 'ayllu: ',
    permitirEscritaApi: true,
    orquestracao: {
      tetoTokensPadrao: 0,
      cooldownMinPadrao: 5,
      descansoAutoRateLimit: true,
      usarPrompter: true,
      revisaoPadrao: true,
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
    },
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

const db = abrirBancoAyllu({
  dataDir: DATA_DIR,
  legacyConfigPath: CFG_PATH,
  seedConfigPath: path.join(ROOT, 'config.json'),
  criarConfigPadrao: criarConfigLimpa,
  vault
});

let cfg = db.carregarConfigCompleta();
cfg.ambiente = normalizarAmbiente(cfg.ambiente);
cfg.confirmacoes = normalizarConfirmacoes(cfg.confirmacoes);
cfg.fluxos = normalizarFluxos(cfg.fluxos);
cfg.perfisCli = normalizarPerfisCli(cfg.perfisCli);
if (!Array.isArray(cfg.projetos)) cfg.projetos = [];
if (!Array.isArray(cfg.contas)) cfg.contas = [];
// Remove qualquer conta legada do antigo adaptador "demo"
cfg.contas = cfg.contas.filter(c => c && c.adapter && c.adapter !== 'demo');
if (cfg.simulacao) {
  delete cfg.simulacao.demoMinMs;
  delete cfg.simulacao.demoMaxMs;
  delete cfg.simulacao.demoTokensBase;
}

const orq = () => ({ tetoTokensPadrao: 0, cooldownMinPadrao: 5, descansoAutoRateLimit: true, ...(cfg.orquestracao || {}) });
const sim = () => cfg.simulacao || {};
const amb = () => cfg.ambiente || DEFAULTS_AMBIENTE;
const conf = () => cfg.confirmacoes || DEFAULTS_CONFIRMACOES;
const flux = () => cfg.fluxos || DEFAULTS_FLUXOS;
const perfis = () => cfg.perfisCli || DEFAULTS_PERFIS_CLI;
const notif = () => ({ ativadas: true, tarefaConcluida: true, precisaAprovacao: true, passagemBastao: true, som: 'triunfo', suprimirEmFoco: false, ...(cfg.notificacoes || {}) });
const apar = () => ({ tamanhoFonteLog: 12, mostrarUsoBarra: true, mostrarClisBarra: true, mostrarRecursosBarra: true, mostrarPortasBarra: true, ...(cfg.aparencia || {}) });
const sis = () => ({ manterAtivo: 'agente', mobileModo: 'lan', mobileManterTerminal: true, vozAtivada: false, vozIdioma: 'pt-BR', botsAtivados: false, automacoesBeta: false, ...(cfg.sistema || {}) });
const DEFAULTS_SKILLS_VIBE = [
  {
    id: 'planejar-antes',
    titulo: 'Planejar Antes de Codar',
    categoria: 'Fluxo',
    cor: '#3b82f6',
    descricao: 'Obriga a listar arquivos impactados e um plano objetivo antes de aplicar edições.',
    conteudo: 'Antes de alterar qualquer arquivo:\n1. Liste os arquivos exatos que serão lidos ou modificados.\n2. Descreva o plano em 3 a 5 passos objetivos.\n3. Valide riscos de regressão antes de iniciar a implementação.',
    ativa: true,
    global: true,
    nativa: true
  },
  {
    id: 'diff-cirurgico',
    titulo: 'Diff Cirúrgico (Anti-Regressão)',
    categoria: 'Qualidade',
    cor: '#10b981',
    descricao: 'Altera somente o estritamente necessário sem quebrar funcionalidades vizinhas.',
    conteudo: 'Mantenha cada alteração cirúrgica:\n- Não reescreva módulos inteiros quando um ajuste localizado resolve.\n- Preserve contratos de API, nomes de estado e fluxos já validados.\n- Evite mudanças cosméticas fora do escopo pedido.',
    ativa: true,
    global: true,
    nativa: true
  },
  {
    id: 'ui-ux-dark',
    titulo: 'UI/UX Dark Premium',
    categoria: 'Design',
    cor: '#a855f7',
    descricao: 'Garante hierarquia visual, contraste, alinhamento e responsividade sem cara de template genérico.',
    conteudo: 'Ao projetar ou ajustar interfaces:\n- Priorize hierarquia tipográfica clara, superfícies escuras com contraste legível e bordas sutis de 1px.\n- Garanta estados nítidos de hover, focus-visible e disabled.\n- Verifique alinhamento, respiro consistente e responsividade sem scroll horizontal.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'debug-causa-raiz',
    titulo: 'Debug na Causa Raiz',
    categoria: 'Debug',
    cor: '#f59e0b',
    descricao: 'Investiga logs, estado e causa real antes de propor remendos superficiais.',
    conteudo: 'Ao depurar um erro:\n- Reproduza ou rastreie o fluxo completo da origem até o sintoma.\n- Identifique a causa raiz real em vez de silenciar exceções ou aplicar workarounds frágeis.\n- Confirme a correção verificando cenários de borda.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'codigo-limpo',
    titulo: 'Código Limpo & Tipado',
    categoria: 'Engenharia',
    cor: '#06b6d4',
    descricao: 'Evita duplicação, funções gigantes e contratos ambíguos.',
    conteudo: 'Escreva código modular e legível:\n- Extraia funções coesas e evite duplicação desnecessária.\n- Use nomes claros e consistentes para variáveis, eventos e payloads.\n- Valide tipos, valores nulos e limites antes de operar sobre dados.',
    ativa: true,
    global: true,
    nativa: true
  },
  {
    id: 'seguranca-boas-praticas',
    titulo: 'Segurança & Boas Práticas',
    categoria: 'Segurança',
    cor: '#ef4444',
    descricao: 'Protege segredos, valida entradas e evita vulnerabilidades óbvias.',
    conteudo: 'Aplique defesa em profundidade:\n- Nunca exponha chaves, tokens ou segredos em código ou logs.\n- Sanitize saídas HTML, valide caminhos de arquivo contra traversal e evite shell injection.\n- Respeite limites de permissão e validação de origem.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'performance-fluidez',
    titulo: 'Performance & Fluidez',
    categoria: 'Performance',
    cor: '#eab308',
    descricao: 'Evita re-renders desnecessários, gargalos de layout e operações bloqueantes.',
    conteudo: 'Otimize responsividade e fluidez:\n- Evite reflows repetidos, loops O(n²) em listas grandes e I/O síncrono desnecessário.\n- Prefira transform/opacity em animações e debounce em buscas ao vivo.\n- Reduza trabalho redundante em ciclos de renderização.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'revisao-prompt-escopo',
    titulo: 'Revisão de Prompt & Escopo',
    categoria: 'Orquestração',
    cor: '#ec4899',
    descricao: 'Reduz ambiguidade e define critérios objetivos antes de delegar aos desenvolvedores.',
    conteudo: 'Antes de repassar uma tarefa ao setor técnico:\n- Transforme pedidos abertos em requisitos objetivos e critérios de aceite claros.\n- Destaque restrições de compatibilidade e o que NÃO deve ser alterado.\n- Mantenha a especificação concisa e imediatamente executável.',
    ativa: true,
    global: false,
    nativa: true
  }
];

function normalizarSkills(raw) {
  const base = Array.isArray(raw) && raw.length ? raw : DEFAULTS_SKILLS_VIBE;
  const vistos = new Set();
  const out = [];
  for (const s of base) {
    if (!s || typeof s !== 'object') continue;
    const id = String(s.id || `sk_${Math.random().toString(36).slice(2, 7)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    out.push({
      id,
      titulo: String(s.titulo || 'Skill sem título').trim().slice(0, 80),
      categoria: String(s.categoria || 'Geral').trim().slice(0, 32),
      cor: /^#[0-9a-f]{6}$/i.test(String(s.cor || '')) ? s.cor : '#3b82f6',
      descricao: String(s.descricao || '').trim().slice(0, 220),
      conteudo: String(s.conteudo || '').trim().slice(0, 4000),
      ativa: s.ativa !== false,
      global: Boolean(s.global),
      nativa: Boolean(s.nativa)
    });
  }
  return out.length ? out : structuredClone(DEFAULTS_SKILLS_VIBE);
}

function normalizarMcps(raw) {
  if (!Array.isArray(raw)) return [];
  const vistos = new Set();
  const out = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const id = String(m.id || `mcp_${Math.random().toString(36).slice(2, 7)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const transporte = m.transporte === 'http' ? 'http' : 'stdio';
    const envLimpo = {};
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
function normalizarSeguranca(raw = {}) {
  const m = { ...DEFAULTS_SEGURANCA, ...(raw && typeof raw === 'object' ? raw : {}) };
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
const seg = () => normalizarSeguranca(cfg.seguranca);
const aprovacoesCmd = new GerenciadorAprovacaoComandos(120_000);

function analisarComando(textoCmd) {
  return analisarComandoDestrutivo(textoCmd, seg().bloquearDestrutivos ? seg().padroesBloqueados : []);
}

function verificarComandoDestrutivo(textoCmd) {
  const analise = analisarComando(textoCmd);
  return analise.destrutivo ? (analise.motivo || analise.regra) : '';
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
function normalizarPermAgente(v, aceitarHerdar = false) {
  if (aceitarHerdar && v === 'herdar') return 'herdar';
  if (v === 'full') return 'full_access';
  if (v === 'readonly') return 'ask';
  return PERMS_AGENTES_VALIDAS.has(v) ? v : (aceitarHerdar ? 'herdar' : 'ask');
}

function normalizarAgentesCfg(raw = {}) {
  const m = { ...DEFAULTS_AGENTES_CFG, ...(raw && typeof raw === 'object' ? raw : {}) };
  const prefs = {};
  if (m.preferencias && typeof m.preferencias === 'object') {
    for (const [k, v] of Object.entries(m.preferencias)) {
      if (!v || typeof v !== 'object') continue;
      const envLimpo = {};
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

const PROVEDORES_INTEGRACAO = ['github', 'gitlab', 'bitbucket', 'azure', 'linear'];
function normalizarIntegracoes(raw = {}) {
  const out = {};
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const id of PROVEDORES_INTEGRACAO) {
    const it = src[id] && typeof src[id] === 'object' ? src[id] : {};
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

const agCfg = () => (cfg.agentesConfig = normalizarAgentesCfg(cfg.agentesConfig));
const integs = () => (cfg.integracoes = normalizarIntegracoes(cfg.integracoes));
let integracoesStatus = {};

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

function obterIpLan() {
  const ifaces = os.networkInterfaces();
  for (const lista of Object.values(ifaces)) {
    for (const it of (lista || [])) {
      if (it.family === 'IPv4' && !it.internal) return it.address;
    }
  }
  return '127.0.0.1';
}

let ramCacheMac = { ts: 0, usadaMb: 0 };
function obterRamUsadaMbReal(totalMb) {
  if (process.platform === 'darwin') {
    if (Date.now() - ramCacheMac.ts < 2000 && ramCacheMac.usadaMb > 0) return ramCacheMac.usadaMb;
    try {
      const out = execFileSync('vm_stat', [], { encoding: 'utf8', timeout: 1200 });
      const pageSz = Number(out.match(/page size of (\d+) bytes/i)?.[1] || 16384);
      const getPages = re => Number((out.match(re)?.[1] || '0').replace(/\./g, ''));
      const active = getPages(/Pages active:\s+([\d.]+)/i);
      const wired = getPages(/Pages wired down:\s+([\d.]+)/i);
      const compressed = getPages(/Pages occupied by compressor:\s+([\d.]+)/i);
      const usadaMb = Math.min(totalMb, Math.max(0, Math.round(((active + wired + compressed) * pageSz) / 1048576)));
      ramCacheMac = { ts: Date.now(), usadaMb };
      return usadaMb;
    } catch {}
  }
  const livreMb = Math.round(os.freemem() / 1048576);
  return Math.max(0, totalMb - livreMb);
}

function coletarRecursosSistema() {
  const totalMb = Math.round(os.totalmem() / 1048576);
  const ramUsadaMb = obterRamUsadaMbReal(totalMb);
  const procMb = Math.round(process.memoryUsage().rss / 1048576);
  const cpus = os.cpus()?.length || 1;
  const load1 = os.loadavg()[0] || 0;
  const cpuPct = Math.min(100, Math.round((load1 / cpus) * 100));
  return {
    hostname: os.hostname(),
    ipLan: obterIpLan(),
    cpuPct,
    cpus,
    ramUsadaMb,
    ramTotalMb: totalMb,
    procMb,
    filhosAtivos: filhos.size,
    uptimeSeg: Math.round(process.uptime()),
    portas: [{ porta: cfg.porta, processo: 'Ayllu Server', bind: '127.0.0.1', status: 'ativo' }]
  };
}

function buscarSessoesCidade(termo) {
  const q = String(termo || '').trim().toLowerCase();
  if (!q) return [];
  const res = [];
  for (const rt of PROJETOS.values()) {
    for (const l of [...rt.logs].reverse()) {
      if (`${l.nome} ${l.salaNome} ${l.msg}`.toLowerCase().includes(q)) {
        res.push({ projetoId: rt.id, projetoNome: rt.nome, origem: 'Atividade', titulo: `${l.nome} · ${l.salaNome}`, trecho: l.msg.slice(0, 180), hora: l.h });
        if (res.length >= 40) return res;
      }
    }
    for (const art of listarArtefatosProjeto(rt)) {
      const full = path.join(rt.ARQ_ARTEFATOS, art.nome);
      try {
        const txt = fs.readFileSync(full, 'utf8');
        const idx = txt.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const ini = Math.max(0, idx - 40);
          res.push({ projetoId: rt.id, projetoNome: rt.nome, origem: 'Artefato', titulo: art.nome, trecho: txt.slice(ini, ini + 180).replace(/\s+/g, ' '), hora: art.criadoEm.slice(11, 19) });
          if (res.length >= 40) return res;
        }
      } catch {}
    }
  }
  return res;
}

const CONTAS = {};
const PROJETOS = new Map(); // projId -> runtime isolado
const clients = new Set(), filhos = new Set(), pend = new Map(), instalacoesAtivas = new Map();
let revSeq = 0, clisDetectadas = [];

class Limite extends Error {
  constructor(retryAfterMin = null) {
    super('rate-limit');
    this.retryAfterMin = retryAfterMin;
  }
}
class Cancelado extends Error {}

function extrairCooldownMinDeErro(texto) {
  const s = String(texto || '');
  const mMin = s.match(/(\d+)\s*(?:min|minute)/i);
  if (mMin) return Math.max(1, Math.min(60, Number(mMin[1])));
  const mSeg = s.match(/(?:retry[- ]after|try again in|wait|in)\s*:?\s*(\d+)\s*s/i);
  if (mSeg) return Math.max(1, Math.min(60, Math.ceil(Number(mSeg[1]) / 60)));
  return null;
}

function resolverPastaReal(pastaBruta) {
  const txt = String(pastaBruta || '').trim();
  if (!txt) return '';
  const exp = (txt.startsWith('~/') || txt.startsWith('~\\')) ? path.join(HOME_DIR, txt.slice(2))
    : txt.startsWith('$HOME/') ? path.join(HOME_DIR, txt.slice(6))
    : /^%USERPROFILE%[\\/]/i.test(txt) ? path.join(HOME_DIR, txt.slice(14))
    : txt;
  return path.resolve(DATA_DIR, exp);
}

function validarPastaExistente(pastaBruta) {
  const abs = resolverPastaReal(pastaBruta);
  if (!abs) throw new Error('Informe o caminho de uma pasta local existente no computador.');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error(`Pasta não encontrada no disco: ${abs}`);
  }
  const guard = validarCwdProjetoSeguro(abs, DATA_DIR);
  if (!guard.ok) {
    throw new Error(guard.erro || 'Pasta bloqueada por política de segurança.');
  }
  return guard.cwd || abs;
}

function contaEstaPronta(c) {
  if (!c || !c.adapter || c.adapter === 'demo') return false;
  if (c.adapter === 'cli') {
    const cmd = String(c.comando || '').trim();
    if (!cmd || MOTORES_SISTEMA_BLOQUEADOS.has(cmd)) return false;
    return Boolean(procurarBinarioNoSistema(cmd));
  }
  if (c.adapter === 'gemini' || c.adapter === 'openai' || c.adapter === 'anthropic') {
    return Boolean((c.apiKey && String(c.apiKey).trim()) || (c.chaveEnv && process.env[c.chaveEnv]));
  }
  if (c.adapter === 'ollama') {
    return Boolean(c.url && c.modelo);
  }
  return false;
}

function algumaIaConectada() {
  return Object.values(CONTAS).some(contaEstaPronta);
}

function normalizarSalaNoProjeto(a, salasMap) {
  if (a.papel === 'lider') return 'presidencia';
  if (a.sala === 'presidencia' || !salasMap[a.sala]) {
    if (a.papel === 'engenheiro-de-prompt' && salasMap.prompt) return 'prompt';
    if (a.papel === 'engenheiro-de-prompt' && salasMap.frontend) return 'frontend';
    if (a.papel === 'revisor' && salasMap.qa) return 'qa';
    return 'core';
  }
  return a.sala;
}

function carregarEstadoProjeto(rt) {
  rt.estado = { objetivo: '', feitos: [], ultimo: '' };
  if (!fs.existsSync(rt.ARQ_ESTADO)) return;
  const txt = fs.readFileSync(rt.ARQ_ESTADO, 'utf8');
  rt.estado.objetivo = txt.match(/^Objetivo:\s*(.*)$/m)?.[1] ?? '';
  rt.estado.ultimo = txt.match(/^Último pedido:\s*(.*)$/m)?.[1] ?? '';
  const secao = txt.match(/## Feito\n([\s\S]*?)(?:\n## |\nÚltimo pedido:|$)/)?.[1] ?? '';
  rt.estado.feitos = secao.split('\n').filter(l => l.startsWith('- ') && l !== '- (nada ainda)').map(l => l.slice(2));
}

function sincronizarCidade() {
  // 1. Contas globais da cidade (nunca permite git/gh/node como motor de IA)
  const idsContas = new Set();
  for (const c of (cfg.contas || [])) {
    if (!c || !c.adapter || c.adapter === 'demo') continue;
    if (c.adapter === 'cli' && MOTORES_SISTEMA_BLOQUEADOS.has(String(c.comando || '').trim())) {
      continue;
    }
    idsContas.add(c.id);
    const ant = CONTAS[c.id];
    CONTAS[c.id] = { temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0, ...c, tokensUsados: ant ? ant.tokensUsados : 0 };
  }
  for (const id of Object.keys(CONTAS)) if (!idsContas.has(id)) delete CONTAS[id];

  // 2. Edifícios / Projetos independentes em cada lote (0..5)
  const lotesOcupados = new Set();
  const idsVivos = new Set();

  for (let i = 0; i < cfg.projetos.length; i++) {
    const pCfg = cfg.projetos[i];
    const id = String(pCfg.id || `proj-${i}`).replace(/[^a-zA-Z0-9_-]/g, '');
    pCfg.id = id;
    let lote = Math.max(0, Math.min(5, Math.floor(Number(pCfg.lote ?? i))));
    while (lotesOcupados.has(lote) && lote < 6) lote++;
    if (lotesOcupados.has(lote)) continue;
    lotesOcupados.add(lote);
    pCfg.lote = lote;

    const porte = PORTES_VALIDOS.has(pCfg.porte) ? pCfg.porte : 'sede';
    pCfg.porte = porte;
    pCfg.nome = String(pCfg.nome || `Projeto ${lote + 1}`).slice(0, 60);
    pCfg.pasta = String(pCfg.pasta || '').trim();

    const salasArr = gerarSalasPorPorte(porte);
    pCfg.salas = salasArr;
    if (!Array.isArray(pCfg.agentes)) pCfg.agentes = [];

    const WD = resolverPastaReal(pCfg.pasta);
    const pastaValida = Boolean(WD && fs.existsSync(WD) && fs.statSync(WD).isDirectory());
    const HB = WD ? path.join(WD, '.ayllu') : '';
    const ARQ_ESTADO = HB ? path.join(HB, 'estado.md') : '';
    const ARQ_ARTEFATOS = HB ? path.join(HB, 'artefatos') : '';
    const DIR_WORKTREES = HB ? path.join(HB, 'worktrees') : '';
    if (pastaValida && ARQ_ARTEFATOS) {
      try { fs.mkdirSync(ARQ_ARTEFATOS, { recursive: true }); } catch {}
    }

    let rt = PROJETOS.get(id);
    const mudouPasta = !rt || rt.WD !== WD;
    if (!rt) {
      rt = {
        id,
        A: {},
        SALAS: {},
        estado: { objetivo: '', feitos: [], ultimo: '' },
        logs: db.listarMensagensChat(id, pCfg.nome, 80),
        fila: [],
        rodando: false,
        abortAtual: null,
        revisaoAtiva: null,
        ultimoDev: null,
        worktreesCache: []
      };
      PROJETOS.set(id, rt);
    }

    rt.lote = lote;
    rt.nome = pCfg.nome;
    rt.cor = pCfg.cor || ['#eab308', '#3b82f6', '#10b981', '#f97316', '#ec4899', '#8b5cf6'][lote % 6];
    rt.pasta = pCfg.pasta;
    rt.pastaValida = pastaValida;
    rt.porte = porte;
    rt.comandoSetup = String(pCfg.comandoSetup || '').slice(0, 200);
    rt.comandoPosEntrega = String(pCfg.comandoPosEntrega || '').slice(0, 200);
    rt.checkpointGit = Boolean(pCfg.checkpointGit ?? cfg.checkpointGit);
    rt.WD = WD;
    rt.HB = HB;
    rt.ARQ_ESTADO = ARQ_ESTADO;
    rt.ARQ_ARTEFATOS = ARQ_ARTEFATOS;
    rt.DIR_WORKTREES = DIR_WORKTREES;

    rt.SALAS = {};
    for (const s of salasArr) rt.SALAS[s.id] = s;

    const idsAgVivos = new Set();
    let jaLider = false;
    for (const a of pCfg.agentes) {
      if (!String(a.id).startsWith(id + '_')) a.id = `${id}_${a.id}`;
      if (a.papel === 'lider') {
        if (jaLider) a.papel = 'codador';
        else jaLider = true;
      }
      a.sala = normalizarSalaNoProjeto(a, rt.SALAS);
      idsAgVivos.add(a.id);
      const ant = rt.A[a.id];
      rt.A[a.id] = {
        usados: ant ? ant.usados : 0,
        estado: ant ? ant.estado : 'ocioso',
        acordaEm: ant ? ant.acordaEm : null,
        ctrl: ant ? ant.ctrl : null,
        mudancaEm: ant ? ant.mudancaEm : Date.now(),
        duracaoUltimaMs: ant ? ant.duracaoUltimaMs : 0,
        statusTipo: ant ? ant.statusTipo : 'idle',
        statusTexto: ant ? ant.statusTexto : 'Aguardando instruções',
        ultimaEntrega: ant ? ant.ultimaEntrega : '',
        ...a,
        projetoId: id,
        sala: normalizarSalaNoProjeto(a, rt.SALAS)
      };
    }
    for (const aid of Object.keys(rt.A)) {
      if (!idsAgVivos.has(aid)) {
        rt.A[aid].ctrl?.abort();
        delete rt.A[aid];
      }
    }

    if (mudouPasta) carregarEstadoProjeto(rt);
    idsVivos.add(id);
  }

  for (const [id, rt] of PROJETOS.entries()) {
    if (!idsVivos.has(id)) {
      rt.abortAtual?.abort(new Cancelado());
      Object.values(rt.A).forEach(a => a.ctrl?.abort());
      PROJETOS.delete(id);
    }
  }
}

function persistirConfigDisco() {
  for (const pCfg of cfg.projetos) {
    const rt = PROJETOS.get(pCfg.id);
    if (!rt) continue;
    pCfg.agentes = Object.values(rt.A).map(a => ({
      id: a.id,
      nome: a.nome,
      papel: a.papel,
      especializacao: a.especializacao || '',
      sala: a.sala,
      conta: a.conta,
      adapter: a.adapter || '',
      modelo: a.modelo || '',
      limite: a.limite || 0,
      resetMin: a.resetMin ?? 5,
      modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
      descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
      promptSistema: a.promptSistema || '',
      skills: Array.isArray(a.skills) ? [...a.skills] : [],
      visual: a.visual
    }));
  }
  cfg.skills = skillsLista();
  cfg.mcps = mcpsLista();
  cfg.contas = Object.values(CONTAS).map(({ tokensUsados, ...c }) => c);
  cfg.estatisticas = {
    tarefasConcluidas: estatisticas.tarefasConcluidas,
    tempoTotalMs: estatisticas.tempoTotalMs,
    tokensTotais: estatisticas.tokensTotais,
    passagensBastao: estatisticas.passagensBastao
  };
  db.salvarConfigCompleta(cfg);
  // Exportar .ayllu/mcps.json em cada edifício para motores CLI compatíveis
  for (const rt of PROJETOS.values()) {
    try {
      const ativos = cfg.mcps.filter(m => m.ativo && (m.escopo === 'global' || m.escopo === rt.id));
      const mcpServers = {};
      for (const m of ativos) {
        mcpServers[m.id] = m.transporte === 'http'
          ? { url: m.url, env: m.env }
          : { command: m.comando, args: m.args, env: m.env };
      }
      fs.writeFileSync(path.join(rt.HB, 'mcps.json'), JSON.stringify({ mcpServers }, null, 2));
    } catch {}
  }
}

sincronizarCidade();
persistirConfigDisco();

// ============================================================================
// AUTO-DETECÇÃO DE CLIS E UTILITÁRIOS DE SISTEMA
// ============================================================================

function expandirDirHome(p) {
  if (!p) return '';
  if (!HOME_DIR) return p;
  if (p === '~') return HOME_DIR;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(HOME_DIR, p.slice(2));
  if (p.startsWith('$HOME/')) return path.join(HOME_DIR, p.slice(6));
  if (/^%USERPROFILE%[\\/]/i.test(p)) return path.join(HOME_DIR, p.slice(14));
  return p;
}
function listarBinsNvm() {
  if (!HOME_DIR || process.platform === 'win32') return [];
  const nvmDir = path.join(HOME_DIR, '.nvm', 'versions', 'node');
  try {
    if (!fs.existsSync(nvmDir)) return [];
    return fs.readdirSync(nvmDir)
      .sort().reverse()
      .map(v => path.join(nvmDir, v, 'bin'))
      .filter(d => fs.existsSync(d));
  } catch { return []; }
}
function obterDiretoriosPath() {
  const ehWin = process.platform === 'win32';
  const extras = String(amb().extraPathCli || '')
    .split(path.delimiter)
    .map(s => expandirDirHome(s.trim()))
    .filter(d => d && !(ehWin && d.startsWith('/opt/homebrew')));
  const fixos = ehWin
    ? [
        process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'bin') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'cursor', 'resources', 'app', 'bin') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Antigravity', 'bin') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps') : '',
        HOME_DIR ? path.join(HOME_DIR, '.local', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.antigravity', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.cargo', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.bun', 'bin') : ''
      ].filter(Boolean)
    : [
        '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin',
        HOME_DIR ? path.join(HOME_DIR, '.local', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.antigravity', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.gemini', 'antigravity', 'bin') : '',
        '/Applications/Antigravity.app/Contents/Resources/app/bin',
        HOME_DIR ? path.join(HOME_DIR, '.npm-global', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.volta', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.asdf', 'shims') : '',
        HOME_DIR ? path.join(HOME_DIR, '.bun', 'bin') : '',
        HOME_DIR ? path.join(HOME_DIR, '.cargo', 'bin') : '',
        ...listarBinsNvm()
      ].filter(Boolean);
  const atuais = String(process.env.PATH || '').split(path.delimiter).map(s => s.trim()).filter(Boolean);
  return [...new Set([...extras, ...fixos, ...atuais])];
}
const montarEnvCli = () => ({ ...process.env, PATH: obterDiretoriosPath().join(path.delimiter) });

function escaparArgCmdWin(s) {
  const txt = String(s ?? '');
  if (/[\r\n\0]/.test(txt)) throw new Error('Argumento contém caractere de controle inválido');
  if (!txt) return '""';
  const esc = txt.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1');
  return `"${esc.replace(/([()%!^"<>&|])/g, '^$1')}"`;
}

function montarInvocacaoSegura(bin, args = []) {
  const listaArgs = Array.isArray(args) ? args.map(String) : [];
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(String(bin || ''))) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const cmdLine = `"${String(bin).replace(/"/g, '""')}"${listaArgs.length ? ' ' + listaArgs.map(escaparArgCmdWin).join(' ') : ''}`;
    return { cmd: comspec, args: ['/d', '/s', '/c', `"${cmdLine}"`], optsExtra: { windowsVerbatimArguments: true, windowsHide: true } };
  }
  return { cmd: bin, args: listaArgs, optsExtra: process.platform === 'win32' ? { windowsHide: true } : {} };
}

function execFileSeguro(bin, args, opts, cb) {
  let inv;
  try { inv = montarInvocacaoSegura(bin, args); } catch (err) { return cb(err, '', ''); }
  return execFile(inv.cmd, inv.args, { ...opts, ...inv.optsExtra, shell: false }, cb);
}

function spawnSeguro(bin, args, opts) {
  const inv = montarInvocacaoSegura(bin, args);
  return spawn(inv.cmd, inv.args, { ...opts, ...inv.optsExtra, shell: false });
}

function ehExecutavel(arq) {
  try {
    if (!arq || !fs.existsSync(arq) || !fs.statSync(arq).isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(arq, fs.constants.X_OK);
    return true;
  } catch { return false; }
}
function procurarBinarioNoSistema(comando) {
  const limpo = String(comando || '').trim();
  if (!limpo) return '';
  if (path.isAbsolute(limpo)) return ehExecutavel(limpo) ? limpo : '';
  if (/[/\\]/.test(limpo)) return '';
  // No Windows, prioriza .exe/.cmd/.bat ANTES de arquivo sem extensão (evita escolher shim POSIX sh do npm)
  const sufixos = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of obterDiretoriosPath()) {
    for (const suf of sufixos) {
      const c = path.join(dir, limpo + suf);
      if (ehExecutavel(c)) return c;
    }
  }
  // Fallback nativo: where (Windows) / which (macOS/Linux)
  if (/^[a-zA-Z0-9._-]+$/.test(limpo)) {
    try {
      const finder = process.platform === 'win32' ? 'where' : 'which';
      const out = execFileSync(finder, [limpo], { encoding: 'utf8', timeout: 1200, env: montarEnvCli(), windowsHide: true });
      const linhas = String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const preferido = process.platform === 'win32'
        ? (linhas.find(l => /\.(exe|cmd|bat)$/i.test(l) && ehExecutavel(l)) || linhas.find(ehExecutavel))
        : linhas.find(ehExecutavel);
      if (preferido) return preferido;
    } catch {}
  }
  return '';
}
function extrairVersaoBinario(caminhoBin) {
  return new Promise(resolve => {
    execFileSeguro(caminhoBin, ['--version'], { timeout: 2500, env: montarEnvCli() }, (err, stdout, stderr) => {
      const l = String(stdout || stderr || '').trim().split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
      resolve(l ? l.slice(0, 120) : (err ? 'instalado' : ''));
    });
  });
}
function procurarBinarioComAliases(cmdPref, aliases = []) {
  const cands = [...new Set([cmdPref, ...(aliases || [])].filter(Boolean))];
  for (const c of cands) {
    const p = procurarBinarioNoSistema(c);
    if (p) return { comando: c, caminho: p };
  }
  return { comando: cmdPref || aliases[0] || '', caminho: '' };
}

async function escanearClisSistema() {
  const mapa = perfis();
  const acPrefs = agCfg().preferencias || {};
  clisDetectadas = await Promise.all(CATALOGO_CLIS.map(async item => {
    const pf = mapa[item.id];
    const pref = acPrefs[item.id];
    const cmdAlvo = pref?.comando || pf?.comando || item.comando;
    const found = procurarBinarioComAliases(cmdAlvo, item.aliases);
    const instalado = Boolean(found.caminho);
    return {
      id: item.id, nome: item.nome, comando: found.comando || cmdAlvo, categoria: item.categoria,
      installCmd: item.installCmd || '',
      instalado, caminho: found.caminho, versao: instalado ? await extrairVersaoBinario(found.caminho) : '',
      presetArgs: Array.isArray(pf?.args) ? [...pf.args] : [...item.presetArgs],
      descricao: pf?.descricao || item.descricao
    };
  }));
  return clisDetectadas;
}
async function checarCliAuth(comando, args) {
  const bin = procurarBinarioNoSistema(comando);
  if (!bin) return { instalado: false, logado: false, conta: '', detalhe: '' };
  return new Promise(resolve => {
    execFileSeguro(bin, args, { timeout: 3500, env: montarEnvCli() }, (err, out, errOut) => {
      const txt = `${out || ''}\n${errOut || ''}`.trim();
      const logado = !err && /logged in/i.test(txt);
      const mAcc = txt.match(/account\s+([^\s(]+)/i) || txt.match(/as\s+([^\s(]+)/i);
      resolve({ instalado: true, logado, conta: mAcc?.[1] || '', detalhe: txt.split(/\r?\n/)[0]?.slice(0, 100) || '' });
    });
  });
}

async function escanearIntegracoesSistema() {
  const cfgInt = integs();
  const [gh, glab] = await Promise.all([
    checarCliAuth('gh', ['auth', 'status']),
    checarCliAuth('glab', ['auth', 'status'])
  ]);
  const res = {};
  // GitHub
  if (cfgInt.github.token) {
    res.github = { status: 'conectado', via: 'token', detalhe: cfgInt.github.usuario ? `Conectado via token (${cfgInt.github.usuario})` : 'Conectado via Token de API', temToken: true, cliInstalada: gh.instalado, email: '', org: '', host: cfgInt.github.host || 'github.com', metodo: cfgInt.github.metodo || 'token' };
  } else if (gh.logado) {
    res.github = { status: 'conectado', via: 'cli', detalhe: `Autenticado via gh CLI${gh.conta ? ' (' + gh.conta + ')' : ''}`, temToken: false, cliInstalada: true, email: '', org: '', host: 'github.com', metodo: 'cli' };
  } else {
    res.github = { status: gh.instalado ? 'nao-configurado' : 'nao-instalado', via: '', detalhe: gh.instalado ? 'gh CLI instalado, mas sem autenticação' : 'gh CLI não instalado — conecte via token ou instale gh', temToken: false, cliInstalada: gh.instalado, email: '', org: '', host: 'github.com', metodo: gh.instalado ? 'cli' : 'token' };
  }
  // GitLab
  if (cfgInt.gitlab.token) {
    res.gitlab = { status: 'conectado', via: 'token', detalhe: `Conectado via token (${cfgInt.gitlab.host || 'gitlab.com'})`, temToken: true, cliInstalada: glab.instalado, email: '', org: '', host: cfgInt.gitlab.host || 'gitlab.com', metodo: cfgInt.gitlab.metodo || 'token' };
  } else if (glab.logado) {
    res.gitlab = { status: 'conectado', via: 'cli', detalhe: `Autenticado via glab CLI${glab.conta ? ' (' + glab.conta + ')' : ''}`, temToken: false, cliInstalada: true, email: '', org: '', host: 'gitlab.com', metodo: 'cli' };
  } else {
    res.gitlab = { status: glab.instalado ? 'nao-configurado' : 'nao-instalado', via: '', detalhe: glab.instalado ? 'glab CLI instalado, mas sem autenticação' : 'glab CLI não instalado — conecte via token ou instale glab', temToken: false, cliInstalada: glab.instalado, email: '', org: '', host: cfgInt.gitlab.host || 'gitlab.com', metodo: glab.instalado ? 'cli' : 'token' };
  }
  // Bitbucket
  res.bitbucket = cfgInt.bitbucket.token
    ? { status: 'conectado', via: cfgInt.bitbucket.metodo || 'email-token', detalhe: cfgInt.bitbucket.email ? `Conectado (${cfgInt.bitbucket.email})` : 'Conectado via Token de acesso', temToken: true, email: cfgInt.bitbucket.email, org: '', host: 'bitbucket.org', metodo: cfgInt.bitbucket.metodo || 'email-token' }
    : { status: 'nao-configurado', via: '', detalhe: 'Nenhum token configurado ainda', temToken: false, email: cfgInt.bitbucket.email, org: '', host: 'bitbucket.org', metodo: 'email-token' };
  // Azure DevOps
  res.azure = (cfgInt.azure.token && cfgInt.azure.org)
    ? { status: 'conectado', via: 'pat', detalhe: `Organização ${cfgInt.azure.org}`, temToken: true, email: '', org: cfgInt.azure.org, host: 'dev.azure.com', metodo: 'pat' }
    : { status: 'nao-configurado', via: '', detalhe: 'Organização e PAT não configurados', temToken: false, email: '', org: cfgInt.azure.org, host: 'dev.azure.com', metodo: 'pat' };
  // Linear
  res.linear = cfgInt.linear.token
    ? { status: 'conectado', via: 'apikey', detalhe: 'Chave de API configurada', temToken: true, email: '', org: '', host: 'api.linear.app', metodo: 'apikey' }
    : { status: 'nao-configurado', via: '', detalhe: 'Chave de API Linear não configurada', temToken: false, email: '', org: '', host: 'api.linear.app', metodo: 'apikey' };

  integracoesStatus = res;
  return res;
}

clisDetectadas = CATALOGO_CLIS.map(item => {
  const pf = perfis()[item.id];
  const cmdAlvo = pf?.comando || item.comando;
  const caminho = procurarBinarioNoSistema(cmdAlvo);
  return {
    id: item.id, nome: item.nome, comando: cmdAlvo, categoria: item.categoria,
    instalado: Boolean(caminho), caminho, versao: '',
    presetArgs: Array.isArray(pf?.args) ? [...pf.args] : [...item.presetArgs],
    descricao: pf?.descricao || item.descricao
  };
});

function listarArquivosDir(baseDir, dir = baseDir, lista = []) {
  if (!fs.existsSync(dir)) return lista;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === '.ayllu' || ent.name === 'node_modules') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) listarArquivosDir(baseDir, full, lista);
    else lista.push(path.relative(baseDir, full));
    if (lista.length >= 80) break;
  }
  return lista;
}

function listarInstrucoesProjeto(rt) {
  return ['AGENTS.md', 'CLAUDE.md', '.ayllu/estado.md'].map(arquivo => {
    const full = path.join(rt.WD, arquivo);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return { arquivo, existe: true, bytes: fs.statSync(full).size };
    } catch {}
    return { arquivo, existe: false, bytes: 0 };
  });
}

function listarArtefatosProjeto(rt) {
  if (!fs.existsSync(rt.ARQ_ARTEFATOS)) return [];
  try {
    return fs.readdirSync(rt.ARQ_ARTEFATOS, { withFileTypes: true })
      .filter(e => e.isFile() && !e.name.startsWith('.'))
      .map(e => {
        const st = fs.statSync(path.join(rt.ARQ_ARTEFATOS, e.name));
        return { nome: e.name, bytes: st.size, criadoEm: new Date(st.mtimeMs).toISOString(), _m: st.mtimeMs };
      })
      .sort((a, b) => b._m - a._m)
      .slice(0, 20)
      .map(({ _m, ...r }) => r);
  } catch { return []; }
}

// ============================================================================
// TELEMETRIA & SNAPSHOT GLOBAL DA CIDADE
// ============================================================================

const send = o => clients.forEach(c => c.readyState === 1 && c.send(JSON.stringify(o)));
const limiteEfetivo = a => (a.modoLimite === 'personalizado' ? Number(a.limite || 0) : Number(orq().tetoTokensPadrao || 0));
const cooldownEfetivoMin = a => (a.modoLimite === 'personalizado' ? Math.max(1, Number(a.resetMin ?? 5)) : Math.max(1, Number(orq().cooldownMinPadrao ?? 5)));
const autoRateLimitEfetivo = a => (a.modoLimite === 'personalizado' ? a.descansoAutoRateLimit !== false : orq().descansoAutoRateLimit !== false);
const energia = a => {
  const lim = limiteEfetivo(a);
  return lim > 0 ? Math.max(0, Math.round(100 - (a.usados / lim) * 100)) : 100;
};

const pubAgente = a => ({
  id: a.id,
  projetoId: a.projetoId,
  nome: a.nome,
  papel: a.papel,
  especializacao: a.especializacao || '',
  sala: a.sala,
  conta: a.conta,
  adapterProprio: a.adapter || '',
  modeloProprio: a.modelo || '',
  promptSistema: a.promptSistema || '',
  skills: Array.isArray(a.skills) ? [...a.skills] : [],
  estado: a.estado,
  energia: energia(a),
  usados: a.usados,
  limite: a.limite || 0,
  limiteEfetivo: limiteEfetivo(a),
  resetMin: a.resetMin ?? 5,
  modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
  descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
  acordaEm: a.acordaEm,
  visual: a.visual,
  mudancaEm: a.mudancaEm,
  duracaoUltimaMs: a.duracaoUltimaMs,
  statusTipo: a.statusTipo,
  statusTexto: a.statusTexto,
  ultimaEntrega: a.ultimaEntrega
});

function serializarProjeto(rt) {
  const agentes = Object.values(rt.A).map(pubAgente);
  return {
    id: rt.id,
    lote: rt.lote,
    nome: rt.nome,
    cor: rt.cor,
    pasta: rt.pasta,
    porte: rt.porte,
    comandoSetup: rt.comandoSetup || '',
    comandoPosEntrega: rt.comandoPosEntrega || '',
    checkpointGit: rt.checkpointGit,
    gitInicializado: fs.existsSync(path.join(rt.WD, '.git')),
    gitInfo: rt.gitInfo || { inicializado: fs.existsSync(path.join(rt.WD, '.git')), branch: '', alterados: [], commits: [] },
    worktrees: rt.worktreesCache || [],
    instrucoesDetectadas: listarInstrucoesProjeto(rt),
    artefatosRecentes: listarArtefatosProjeto(rt),
    arquivos: listarArquivosDir(rt.WD),
    salas: Object.values(rt.SALAS),
    agentes,
    logs: rt.logs.slice(-60),
    precisamDeVoce: rt.revisaoAtiva ? 1 : 0,
    revisaoAtiva: rt.revisaoAtiva,
    filaTamanho: rt.fila.length,
    trabalhandoQtd: agentes.filter(a => a.estado === 'trabalhando').length,
    dormindoQtd: agentes.filter(a => a.estado === 'dormindo').length,
    estadoProjeto: rt.estado
  };
}

const snap = () => {
  const projs = [...PROJETOS.values()].sort((a, b) => a.lote - b.lote).map(serializarProjeto);
  const primeiro = projs[0] || {};
  const contasSnap = Object.values(CONTAS).map(({ apiKey, ...c }) => ({
    ...c,
    temApiKeyLocal: Boolean(apiKey && String(apiKey).trim()),
    chaveDefinida: Boolean((apiKey && String(apiKey).trim()) || (c.chaveEnv ? Boolean(process.env[c.chaveEnv]) : true)),
    pronta: contaEstaPronta({ ...c, apiKey })
  }));
  const iaConectada = contasSnap.some(c => c.pronta);
  send({
    t: 'snap',
    versao: VERSAO,
    iaConectada,
    configCompleta: {
      porta: cfg.porta,
      pasta: primeiro.pasta || '',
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
    },
    estatisticas,
    dbInfo: db.obterResumoBanco(),
    ipLan: obterIpLan(),
    hostname: os.hostname(),
    clisDetectadas,
    agentProfiles: AGENT_PROFILES,
    integracoesStatus,
    contas: contasSnap,
    projetos: projs,
    // Compatibilidade direta para painéis que leem o 1º projeto como fallback
    salas: primeiro.salas || [],
    agentes: primeiro.agentes || [],
    logs: primeiro.logs || [],
    precisamDeVoce: projs.reduce((s, p) => s + p.precisamDeVoce, 0)
  });
};

function registrarAtividade(rt, msg, agId, tipo = 'info') {
  const ag = rt.A[agId];
  const salaNome = ag ? (rt.SALAS[ag.sala]?.nome || ag.sala) : rt.nome;
  const item = {
    projetoId: rt.id,
    projetoNome: rt.nome,
    h: new Date().toLocaleTimeString('pt-BR'),
    ts: Date.now(),
    id: agId || 'sistema',
    nome: ag ? ag.nome : (agId === 'voce' ? 'Você' : 'Sistema'),
    conta: ag ? ag.conta : '',
    salaNome,
    tipo,
    msg
  };
  rt.logs.push(item);
  if (rt.logs.length > 180) rt.logs.shift();
  db.registrarMensagemChat({
    projectId: rt.id,
    autor: item.nome,
    sala: item.salaNome,
    tipo: item.tipo,
    mensagem: item.msg,
    hora: item.h
  });
  send({ t: 'log', ...item });
}

function definirEstado(a, novoEstado, statusTipo, statusTexto) {
  if (a.estado !== novoEstado) a.mudancaEm = Date.now();
  a.estado = novoEstado;
  if (statusTipo) a.statusTipo = statusTipo;
  if (statusTexto) a.statusTexto = statusTexto;
}

function dorme(rt, a, motivo = 'recolheu-se ao Dormitório para cooldown', cooldownOverrideMin = null) {
  if (a.estado === 'dormindo') return;
  const lim = limiteEfetivo(a);
  if (lim > 0) a.usados = Math.max(a.usados, lim);
  const mins = cooldownOverrideMin ? Math.max(1, Number(cooldownOverrideMin)) : cooldownEfetivoMin(a);
  a.acordaEm = Date.now() + mins * 60000;
  definirEstado(a, 'dormindo', 'sleep', `Cooldown no Dormitório (${mins} min)`);
  registrarAtividade(rt, `${a.nome} ${motivo}`, a.id, 'sleep');
  snap();
}

function acorda(rt, a, manual = false) {
  a.usados = 0;
  a.acordaEm = null;
  definirEstado(a, 'ocioso', 'idle', 'Aguardando instruções');
  if (manual) registrarAtividade(rt, `${a.nome} foi acordado manualmente`, a.id, 'ok');
  snap();
}

const nivel = (rt, a) => {
  if (a.estado === 'dormindo' || a.estado === 'trabalhando') return;
  const e = energia(a);
  const lim = limiteEfetivo(a);
  if (lim > 0 && e <= 0) { dorme(rt, a, `atingiu o teto de segurança (${lim.toLocaleString('pt-BR')} tok) e recolheu-se ao Dormitório`); return; }
  const limEx = Number(orq().limiarExausto ?? 20);
  const limCa = Number(orq().limiarCansado ?? 50);
  const novo = e <= limEx ? 'exausto' : e <= limCa ? 'cansado' : 'ocioso';
  if (a.estado !== novo) a.mudancaEm = Date.now();
  a.estado = novo;
  if (novo === 'cansado' && a.statusTipo !== 'ok') {
    a.statusTipo = 'warn';
    a.statusTexto = `Pausa para café na Copa (${e}%)`;
  } else if (novo === 'exausto') {
    a.statusTipo = 'warn';
    a.statusTexto = `Exausto (${e}%) · prestes a dormir`;
  }
};

const cicloTimer = setInterval(() => {
  for (const rt of PROJETOS.values()) {
    for (const a of Object.values(rt.A)) {
      if (a.estado === 'dormindo' && a.acordaEm && Date.now() >= a.acordaEm) acorda(rt, a, false);
    }
    const minLimp = Number(amb().limpezaAutoMin || 0);
    if (minLimp > 0 && rt.logs.length > 10) {
      const corte = Date.now() - minLimp * 60000;
      rt.logs = rt.logs.filter(l => l.ts >= corte);
    }
  }
}, 1000);
cicloTimer.unref?.();

// ============================================================================
// ADAPTADORES DE IA (GEMINI, OPENAI-COMPAT, OLLAMA, CLI) — 100% REAIS
// ============================================================================

const cfgEfetiva = a => {
  const c = CONTAS[a.conta] || Object.values(CONTAS)[0] || {};
  const partes = [];
  if (a.promptSistema) partes.push(a.promptSistema.trim());
  const todasSkills = skillsLista();
  const globais = todasSkills.filter(s => s.ativa && s.global);
  const idsGlobais = new Set(globais.map(s => s.id));
  const idsAg = Array.isArray(a.skills) ? a.skills : [];
  const especificas = todasSkills.filter(s => s.ativa && idsAg.includes(s.id) && !idsGlobais.has(s.id));

  if (globais.length) {
    partes.push('### Skills Globais Ativas\n' + globais.map(s => `- **${s.titulo}**:\n${s.conteudo}`).join('\n\n'));
  }
  if (especificas.length) {
    partes.push('### Skills Específicas do Agente\n' + especificas.map(s => `- **${s.titulo}**:\n${s.conteudo}`).join('\n\n'));
  }
  const mcpsAtivos = mcpsLista().filter(m => m.ativo && (m.escopo === 'global' || m.escopo === a.projetoId));
  if (mcpsAtivos.length) {
    partes.push('### Servidores MCP Disponíveis\n' + mcpsAtivos.map(m => `- **${m.nome}** (${m.transporte}${m.descricao ? ' — ' + m.descricao : ''})`).join('\n'));
  }
  if (flux().injetarSkillsSetor !== false && DIRETRIZES_SETOR[a.sala]) {
    partes.push(DIRETRIZES_SETOR[a.sala]);
  }
  const promptSis = partes.join('\n\n');
  const adEf = a.adapter || c.adapter || '';
  const urlPadrao = adEf === 'gemini'
    ? 'https://generativelanguage.googleapis.com/v1beta'
    : (adEf === 'anthropic'
      ? 'https://api.anthropic.com/v1'
      : (adEf === 'openai' ? 'https://api.openai.com/v1' : 'http://localhost:11434'));
  return {
    contaId: c.id || a.conta || '',
    cliId: c.cliId || '',
    adapter: adEf,
    modelo: a.modelo || c.modelo || '',
    chaveEnv: a.chaveEnv || c.chaveEnv || (adEf === 'anthropic' ? 'ANTHROPIC_API_KEY' : (adEf === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY')),
    apiKey: String(a.apiKey || c.apiKey || '').trim(),
    url: a.url || c.url || urlPadrao,
    comando: a.comando || c.comando || '',
    args: a.args || c.args || [],
    temperatura: a.temperatura ?? c.temperatura ?? 0.3,
    maxTokens: a.maxTokens ?? c.maxTokens ?? 8192,
    promptSistema: promptSis,
    mcpsAtivos
  };
};

function montarComandoFinalCli(ef, promptFull) {
  const ac = agCfg();
  const cmdBase = String(ef.comando || '').trim();
  const profile = AGENT_PROFILES[ef.cliId]
    || Object.values(AGENT_PROFILES).find(p => p.bin === cmdBase || (p.aliases || []).includes(cmdBase))
    || null;
  const pref = profile ? (ac.preferencias?.[profile.id] || {}) : {};
  const cmdExec = String(pref.comando || cmdBase || profile?.bin || '').trim();
  const found = procurarBinarioComAliases(cmdExec, profile?.aliases || []);
  const bin = found.caminho || cmdExec;

  const permEfetiva = (pref.permissoes && pref.permissoes !== 'herdar') ? pref.permissoes : (ac.permissoesPadrao || 'ask');
  const permFlags = (profile?.permissionFlags?.[permEfetiva] || []);
  const modelVal = String(pref.modelo || (ef.modelo && !ef.modelo.endsWith('-cli') ? ef.modelo : '') || '').trim();
  const modelFlags = (profile?.supportsModel && profile.modelFlag && modelVal) ? [profile.modelFlag, modelVal] : [];
  const effortVal = String(pref.effort || '').trim();
  const effortFlags = (profile?.supportsEffort && profile.effortFlag && effortVal) ? [profile.effortFlag, effortVal] : [];
  const extraArgs = Array.isArray(pref.extraArgs) && pref.extraArgs.length ? pref.extraArgs : [];
  const promptFlags = Array.isArray(profile?.promptFlag) && profile.promptFlag.length
    ? profile.promptFlag
    : (Array.isArray(ef.args) && ef.args.length ? ef.args : ['-p']);

  // Evita duplicar subcomando (ex.: kiro-cli "chat" em full_access + promptFlag "chat")
  const managed = [...permFlags, ...modelFlags, ...effortFlags, ...extraArgs];
  const pfLimpo = promptFlags.filter(f => !(f === 'chat' && managed.includes('chat')));
  const finalArgs = [...managed, ...pfLimpo, promptFull];

  const permEnv = profile?.permissionEnv?.[permEfetiva] || {};
  const finalEnv = { ...montarEnvCli(), ...permEnv, ...(pref.env || {}) };
  if (ef.mcpsAtivos?.length) finalEnv.AYLLU_MCPS_JSON = JSON.stringify(ef.mcpsAtivos);

  return { bin, cmdExec, finalArgs, finalEnv };
}

const ad = {
  async gemini(a, p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    if (!chave) throw new Error(`Chave ausente: cole sua API Key na conta ou defina ${ef.chaveEnv || 'GEMINI_API_KEY'} no ambiente`);
    const modelo = (ef.modelo || 'gemini-2.5-flash').trim();
    const baseRaw = String(ef.url || '').trim();
    const base = (baseRaw && /^https?:\/\//i.test(baseRaw) && !baseRaw.includes('localhost:11434')
      ? baseRaw
      : 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const body = {
      contents: [{ parts: [{ text: p }] }],
      generationConfig: { temperature: Number(ef.temperatura ?? 0.3), maxOutputTokens: Number(ef.maxTokens ?? 8192) }
    };
    if (ef.promptSistema) body.systemInstruction = { parts: [{ text: ef.promptSistema }] };
    const r = await fetch(`${base}/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify(body), signal: sig
    });
    if (r.status === 429) throw new Limite();
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message ? `Gemini (${r.status}): ${j.error.message}` : `Gemini HTTP ${r.status}`);
    return { texto: j.candidates?.[0]?.content?.parts?.map(x => x.text).join('') ?? '', tokens: j.usageMetadata?.totalTokenCount ?? Math.ceil(p.length / 4) };
  },
  async openai(a, p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    const base = (ef.url && !ef.url.includes('localhost:11434') ? ef.url : 'https://api.openai.com/v1').replace(/\/+$/, '');
    const msgs = ef.promptSistema ? [{ role: 'system', content: ef.promptSistema }, { role: 'user', content: p }] : [{ role: 'user', content: p }];
    const headers = { 'content-type': 'application/json' };
    if (chave) headers.authorization = `Bearer ${chave}`;
    const r = await fetch(`${base}/chat/completions`, {
      method: 'POST', headers,
      body: JSON.stringify({ model: ef.modelo || 'gpt-4o-mini', messages: msgs, temperature: Number(ef.temperatura ?? 0.3), max_tokens: Number(ef.maxTokens ?? 4096) }),
      signal: sig
    });
    if (r.status === 429) throw new Limite();
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message ? `OpenAI (${r.status}): ${j.error.message}` : `OpenAI HTTP ${r.status}`);
    return { texto: j.choices?.[0]?.message?.content ?? '', tokens: j.usage?.total_tokens ?? Math.ceil(p.length / 4) };
  },
  async anthropic(a, p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    if (!chave) throw new Error(`Chave ausente: cole sua API Key ou defina ${ef.chaveEnv || 'ANTHROPIC_API_KEY'} no ambiente`);
    const base = (ef.url && !ef.url.includes('localhost:11434') ? ef.url : 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const body = {
      model: ef.modelo || 'claude-sonnet-4-20250514',
      max_tokens: Number(ef.maxTokens ?? 4096),
      temperature: Number(ef.temperatura ?? 0.3),
      messages: [{ role: 'user', content: p }]
    };
    if (ef.promptSistema) body.system = ef.promptSistema;
    const r = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': chave, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body), signal: sig
    });
    if (r.status === 429) throw new Limite();
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message ? `Anthropic (${r.status}): ${j.error.message}` : `Anthropic HTTP ${r.status}`);
    const txt = (j.content || []).map(x => x.text || '').join('');
    return { texto: txt, tokens: (j.usage?.input_tokens || 0) + (j.usage?.output_tokens || 0) || Math.ceil(p.length / 4) };
  },
  async ollama(a, p, sig, ef) {
    const body = { model: ef.modelo, prompt: p, stream: false, options: { temperature: Number(ef.temperatura ?? 0.3), num_predict: Number(ef.maxTokens ?? 4096) } };
    if (ef.promptSistema) body.system = ef.promptSistema;
    const r = await fetch((ef.url || 'http://localhost:11434').replace(/\/+$/, '') + '/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: sig
    });
    if (r.status === 429) throw new Limite();
    if (!r.ok) throw new Error('Ollama HTTP ' + r.status);
    const j = await r.json();
    return { texto: j.response ?? '', tokens: (j.eval_count || 0) + (j.prompt_eval_count || 0) };
  },
  cli(a, p, sig, ef, cwdAlvo) {
    return new Promise((ok, no) => {
      if (sig?.aborted) return no(sig.reason ?? new Cancelado());
      const promptFull = ef.promptSistema ? `${ef.promptSistema}\n\n${p}` : p;
      const { bin, cmdExec, finalArgs, finalEnv } = montarComandoFinalCli(ef, promptFull);
      if (MOTORES_SISTEMA_BLOQUEADOS.has(cmdExec)) {
        return no(new Error(`"${cmdExec}" é ferramenta de sistema e não pode ser usada como motor de IA`));
      }
      const cwdCheck = validarCwdProjetoSeguro(cwdAlvo, DATA_DIR);
      if (!cwdCheck.ok || !cwdCheck.cwd) {
        return no(new Error(cwdCheck.erro || 'Diretorio de trabalho do projeto invalido ou nao autorizado.'));
      }
      const bloq = verificarComandoDestrutivo(`${cmdExec} ${finalArgs.slice(0, -1).join(' ')}`);
      if (bloq) return no(new Error(`Comando bloqueado pela política de Segurança (${bloq})`));
      const c = spawnSeguro(bin, finalArgs, { cwd: cwdCheck.cwd, env: finalEnv });
      filhos.add(c);
      let o = '', e = '';
      const matar = () => c.kill();
      sig?.addEventListener('abort', matar, { once: true });
      c.stdout.on('data', d => o += d);
      c.stderr.on('data', d => e += d);
      c.on('error', err => { sig?.removeEventListener('abort', matar); filhos.delete(c); no(err); });
      c.on('close', (code, signal) => {
        sig?.removeEventListener('abort', matar);
        filhos.delete(c);
        if (sig?.aborted) return no(sig.reason ?? new Cancelado());
        if (signal) return no(new Cancelado());
        if (/quota|rate.?limit|limit reached|429/i.test(e + o.slice(-500))) return no(new Limite(extrairCooldownMinDeErro(e + o.slice(-500))));
        if (code !== 0) return no(new Error((e || o || `CLI encerrou com código ${code}`).trim().slice(-300)));
        ok({ texto: o, tokens: Math.ceil((promptFull.length + o.length) / 4) });
      });
    });
  }
};

// ============================================================================
// EXECUÇÃO PARALELA POR PRÉDIO / PROJETO
// ============================================================================

const sh = (cwd, c, args) => new Promise(r => execFileSeguro(c, args, { cwd, env: montarEnvCli() }, (e, o) => r(e ? '' : o)));

async function atualizarGitInfoProjeto(rt) {
  const init = fs.existsSync(path.join(rt.WD, '.git'));
  if (!init) {
    rt.gitInfo = { inicializado: false, branch: '', alterados: [], commits: [] };
    return rt.gitInfo;
  }
  const branch = (await sh(rt.WD, 'git', ['rev-parse', '--abbrev-ref', 'HEAD'])).trim() || 'main';
  const stRaw = await sh(rt.WD, 'git', ['status', '--short']);
  const alterados = stRaw.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 30);
  const logRaw = await sh(rt.WD, 'git', ['log', '-n', '8', '--pretty=format:%h|%s|%cr']);
  const commits = logRaw.split(/\r?\n/).filter(Boolean).map(l => {
    const [hash, msg, tempo] = l.split('|');
    return { hash: hash || '', msg: msg || '', tempo: tempo || '' };
  });
  rt.gitInfo = { inicializado: true, branch, alterados, commits };
  return rt.gitInfo;
}

async function atualizarGitInfoCidade() {
  await Promise.all([...PROJETOS.values()].map(rt => atualizarGitInfoProjeto(rt)));
}

async function rodaNoProjeto(rt, a, p, descCurta, parentSig) {
  const limEf = limiteEfetivo(a);
  if (limEf > 0 && energia(a) <= 0) {
    dorme(rt, a, `atingiu o teto de segurança (${limEf.toLocaleString('pt-BR')} tok) e recolheu-se ao Dormitório`);
    throw new Limite();
  }
  const contaObj = CONTAS[a.conta];
  if (contaObj?.orcamentoTokens > 0 && contaObj.tokensUsados >= contaObj.orcamentoTokens) {
    dorme(rt, a, `pausou pois o orçamento da ${contaObj.nome} esgotou`);
    throw new Limite();
  }

  const ctrl = new AbortController();
  const propaga = () => ctrl.abort(parentSig.reason ?? new Cancelado());
  if (parentSig?.aborted) throw (parentSig.reason ?? new Cancelado());
  parentSig?.addEventListener('abort', propaga, { once: true });

  const timeoutMs = Math.max(15, Number(orq().timeoutExecucaoSeg || 180)) * 1000;
  const timer = setTimeout(() => ctrl.abort(new Error(`Timeout (${orq().timeoutExecucaoSeg || 180}s)`)), timeoutMs);

  a.ctrl = ctrl;
  const inicio = Date.now();
  const ef = cfgEfetiva(a);
  definirEstado(a, 'trabalhando', 'work', descCurta);
  registrarAtividade(rt, descCurta, a.id, 'work');
  snap();
  try {
    const fn = ad[ef.adapter];
    if (!fn) throw new Error('Nenhuma IA real configurada para esta conta. Conecte um motor em Motores IA.');
    const r = await fn(a, p, ctrl.signal, ef, rt.WD);
    a.usados += r.tokens;
    if (contaObj) contaObj.tokensUsados += r.tokens;
    const durMs = Date.now() - inicio;
    const seg = Math.max(1, Math.round(durMs / 1000));
    a.duracaoUltimaMs = durMs;
    estatisticas.tarefasConcluidas += 1;
    estatisticas.tempoTotalMs += durMs;
    estatisticas.tokensTotais += r.tokens;
    a.ultimaEntrega = r.texto.slice(0, 1600);
    a.statusTipo = 'ok';
    a.statusTexto = `Concluiu em ${seg}s`;
    registrarAtividade(rt, `Concluiu em ${seg}s`, a.id, 'ok');
    return r.texto;
  } catch (e) {
    const motivo = ctrl.signal.aborted ? (ctrl.signal.reason ?? new Cancelado()) : e;
    if (motivo instanceof Limite) {
      if (autoRateLimitEfetivo(a)) {
        dorme(rt, a, 'entrou em cooldown automático por rate limit / cota (429)', motivo.retryAfterMin);
      } else {
        registrarAtividade(rt, `${a.nome} recebeu rate limit (429) — sinalizando troca de bastão`, a.id, 'warn');
      }
    }
    else if (motivo instanceof Cancelado) { a.statusTipo = 'idle'; a.statusTexto = 'Interrompido · aguardando instruções'; }
    else { a.statusTipo = 'warn'; a.statusTexto = 'Erro: ' + motivo.message.slice(0, 60); }
    throw motivo;
  } finally {
    clearTimeout(timer);
    parentSig?.removeEventListener('abort', propaga);
    a.ctrl = null;
    if (a.estado === 'trabalhando') {
      a.estado = 'ocioso';
      a.mudancaEm = Date.now();
      nivel(rt, a);
      if (a.estado !== 'dormindo') snap();
    }
  }
}

const INSTRUCAO_ARQ = '\n\nPara criar ou editar arquivos no projeto, inclua o conteúdo completo em blocos neste formato:\n```arquivo:caminho/relativo.ext\nconteúdo\n```';

function salvarArquivosProjeto(rt, texto) {
  if (cfg.permitirEscritaApi === false) return [];
  const salvos = [];
  for (const [, bruto, conteudo] of texto.matchAll(/```(?:arquivo|file):([^\r\n`]+)\r?\n([\s\S]*?)```/gi)) {
    const rel = bruto.trim().replace(/^[/\\]+/, '');
    if (!rel) continue;
    const guard = resolverCaminhoSeguro(rel, rt.WD, { blockedRoots: RAIZES_BLOQUEADAS_PROJETO });
    if (!guard.ok || !guard.realPath || !guard.relPath) continue;
    const raiz = guard.relPath.split(path.sep)[0];
    if (raiz === '.git' || raiz === '.ayllu') continue;
    fs.mkdirSync(path.dirname(guard.realPath), { recursive: true });
    fs.writeFileSync(guard.realPath, conteudo);
    salvos.push(guard.relPath);
  }
  return salvos;
}

function mdProjeto(rt) {
  const arqs = listarArquivosDir(rt.WD);
  return `# Projeto: ${rt.nome}\nObjetivo: ${rt.estado.objetivo}\n## Feito\n${rt.estado.feitos.map(x => '- ' + x).join('\n') || '- (nada ainda)'}\n## Arquivos atuais\n${arqs.map(x => '- ' + x).join('\n') || '- (pasta vazia)'}\nÚltimo pedido: ${rt.estado.ultimo}`;
}

function lerContextoProjeto(rt) {
  let ctxExtra = '';
  if (flux().injetarAgentesMd !== false) {
    for (const nomeArq of ['AGENTS.md', 'CLAUDE.md']) {
      const f = path.join(rt.WD, nomeArq);
      if (fs.existsSync(f)) {
        try { ctxExtra += `\n## Regras de ${nomeArq}\n${fs.readFileSync(f, 'utf8').slice(0, 8000)}\n`; } catch {}
      }
    }
  }
  if (orq().incluirArquivosContexto !== false) {
    const maxBytes = Math.max(2, Number(orq().limiteContextoKb || 24)) * 1024;
    let acum = '', usado = 0;
    for (const rel of listarArquivosDir(rt.WD)) {
      const full = path.join(rt.WD, rel);
      try {
        const st = fs.statSync(full);
        if (st.size > 32768) continue;
        const txt = fs.readFileSync(full, 'utf8');
        if (txt.includes('\0')) continue;
        const b = `\n### ${rel}\n\`\`\`\n${txt}\n\`\`\`\n`;
        if (usado + b.length > maxBytes) break;
        acum += b; usado += b.length;
      } catch {}
    }
    if (acum) ctxExtra += `\n## Arquivos existentes\n${acum}`;
  }
  return ctxExtra;
}

function sugerirSalaProjeto(rt, texto, salaAlvo) {
  if (salaAlvo && salaAlvo !== 'auto' && rt.SALAS[salaAlvo]) return salaAlvo;
  const t = texto.toLowerCase();
  for (const r of (orq().regrasRoteamento || [])) {
    if (!r.palavras || !rt.SALAS[r.sala]) continue;
    try { if (new RegExp(r.palavras, 'i').test(t)) return r.sala; } catch {}
  }
  return 'core';
}

async function codarNoProjeto(rt, p, de, textoOriginal, opcoes, sig) {
  const salaPref = sugerirSalaProjeto(rt, textoOriginal, opcoes.salaAlvo);
  const limEx = Number(orq().limiarExausto ?? 20);
  for (;;) {
    const disponiveis = Object.values(rt.A).filter(x => x.papel === 'codador' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
    if (!disponiveis.length) throw new Error(`Todos os codadores de ${rt.nome} estão dormindo`);

    let candidatos = opcoes.agenteAlvo ? disponiveis.filter(x => x.id === opcoes.agenteAlvo) : [];
    if (!candidatos.length) candidatos = disponiveis.filter(x => x.sala === salaPref);
    if (!candidatos.length) {
      if (orq().fallbackEntreSalas === false) throw new Error(`Setor ${salaPref} sem agentes acordados`);
      candidatos = disponiveis;
    }

    const a = candidatos.find(x => energia(x) > limEx) || candidatos[0];
    send({ t: 'passagem', projetoId: rt.id, de, para: a.id });
    let txt = p + lerContextoProjeto(rt);
    if (rt.ultimoDev && rt.ultimoDev !== a) {
      const partes = [];
      if (orq().incluirEstadoBriefing !== false) partes.push(mdProjeto(rt));
      if (orq().incluirGitBriefing !== false && fs.existsSync(path.join(rt.WD, '.git'))) {
        const qtd = Math.max(1, Math.min(25, Number(orq().commitsBriefing || 5)));
        partes.push('## Git recente\n' + (await sh(rt.WD, 'git', ['diff', 'HEAD', '--stat'])) + (await sh(rt.WD, 'git', ['log', `-${qtd}`, '--oneline'])));
      }
      estatisticas.passagensBastao += 1;
      registrarAtividade(rt, `Bastão repassado: ${rt.ultimoDev.nome} → ${a.nome}`, a.id, 'warn');
      send({ t: 'passagem', projetoId: rt.id, de: rt.ultimoDev.id, para: a.id, bastao: true });
      if (partes.length) txt = partes.join('\n\n') + '\n\nTarefa:\n' + txt;
    }
    const ef = cfgEfetiva(a);
    if (cfg.permitirEscritaApi !== false && ['gemini', 'openai', 'ollama'].includes(ef.adapter)) txt += INSTRUCAO_ARQ;
    rt.ultimoDev = a;
    try {
      return { a, ef, texto: await rodaNoProjeto(rt, a, txt, `Trabalhando em: ${textoOriginal.slice(0, 48)}`, sig) };
    } catch (e) {
      if (!(e instanceof Limite)) throw e;
    }
  }
}

async function executarPedidoProjeto(rt, item, sig) {
  const { texto, modo, salaAlvo, agenteAlvo } = item;
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const iniciadoEm = Date.now();
  const objAnt = rt.estado.objetivo, ultAnt = rt.estado.ultimo;
  if (!rt.estado.objetivo) rt.estado.objetivo = texto;
  rt.estado.ultimo = texto;
  registrarAtividade(rt, `Pedido recebido: ${texto}`, 'voce', 'info');
  db.registrarExecucaoTarefa({ id: runId, projectId: rt.id, prompt: texto, status: 'running', createdAt: iniciadoEm });

  const lider = Object.values(rt.A).find(x => x.papel === 'lider');
  if (lider) {
    lider.statusTipo = 'work';
    lider.statusTexto = `Coordenando: ${texto.slice(0, 38)}`;
    snap();
  }

  let prompt = texto, autorPrompt = lider ? lider.id : 'lider';
  if (orq().usarPrompter !== false) {
    const prompters = Object.values(rt.A).filter(x => x.papel === 'engenheiro-de-prompt' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
    for (const pe of prompters) {
      send({ t: 'passagem', projetoId: rt.id, de: autorPrompt, para: pe.id });
      try {
        prompt = await rodaNoProjeto(rt, pe, `${mdProjeto(rt)}\n\nPedido: ${texto}`, `Refinando escopo: ${texto.slice(0, 38)}`, sig);
        autorPrompt = pe.id;
        break;
      } catch (e) {
        if (e instanceof Cancelado) {
          if (lider) { lider.statusTipo = 'idle'; lider.statusTexto = 'Aguardando instruções'; }
          rt.estado.objetivo = objAnt; rt.estado.ultimo = ultAnt;
          throw e;
        }
        registrarAtividade(rt, `${pe.nome} indisponível; acionando alternativa`, pe.id, 'warn');
      }
    }
  }

  if (modo === 'revisar') {
    const id = ++revSeq;
    rt.revisaoAtiva = { id, projetoId: rt.id, projetoNome: rt.nome, prompt, pedidoOriginal: texto };
    if (lider) { lider.statusTipo = 'warn'; lider.statusTexto = 'Aguardando sua aprovação executiva'; }
    snap();
    send({ t: 'revisar', ...rt.revisaoAtiva });
    prompt = await new Promise(ok => pend.set(id, ok));
    rt.revisaoAtiva = null;
    snap();
    if (prompt === null) {
      rt.estado.objetivo = objAnt; rt.estado.ultimo = ultAnt;
      if (lider) { lider.statusTipo = 'idle'; lider.statusTexto = 'Aguardando instruções'; snap(); }
      db.registrarExecucaoTarefa({ id: runId, projectId: rt.id, prompt: texto, status: 'discarded', duracaoMs: Date.now() - iniciadoEm, createdAt: iniciadoEm, finishedAt: Date.now() });
      if (!sig.aborted) registrarAtividade(rt, 'Prompt descartado pelo usuário', 'voce', 'warn');
      return;
    }
  }

  try {
    const r = await codarNoProjeto(rt, prompt, autorPrompt, texto, { salaAlvo, agenteAlvo }, sig);
    const salvos = ['gemini', 'openai', 'ollama'].includes(r.ef.adapter) ? salvarArquivosProjeto(rt, r.texto) : [];
    let portadorFinal = r.a.id;
    let nomeArtSalvo = '';

    if (flux().salvarArtefatosHistorico !== false) {
      const slug = r.a.nome.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      nomeArtSalvo = `${new Date().toISOString().replace(/[:.]/g, '-')}-${slug}.md`;
      fs.writeFileSync(path.join(rt.ARQ_ARTEFATOS, nomeArtSalvo), `# Entrega · ${rt.nome}\n- Agente: ${r.a.nome}\n- Pedido: ${texto}\n\n${r.texto}`);
    }

    const cmdPosEfetivo = String(rt.comandoPosEntrega || flux().comandoPosEntrega || '').trim();
    if (flux().verificacaoPosEntrega && cmdPosEfetivo) {
      const cwdVerif = validarCwdProjetoSeguro(rt.WD, DATA_DIR);
      const analisePos = analisarComando(cmdPosEfetivo);
      if (!cwdVerif.ok || !cwdVerif.cwd) {
        registrarAtividade(rt, `Verificação pós-entrega bloqueada: ${cwdVerif.erro}`, 'sistema', 'warn');
      } else if (analisePos.destrutivo || seg().aprovarComandosTerminal) {
        const motivoPos = analisePos.destrutivo
          ? `Comando pós-entrega destrutivo bloqueado (${analisePos.motivo})`
          : 'Aprovação manual de comandos está ativada nas configurações de Segurança.';
        const pendApr = aprovacoesCmd.solicitar({
          comando: cmdPosEfetivo,
          cwd: cwdVerif.cwd,
          projetoId: rt.id,
          sessaoId: 'pos-entrega',
          origem: 'pos-entrega',
          motivo: motivoPos
        });
        registrarAtividade(rt, `[Segurança] ${motivoPos} Aguardando aprovação manual (${pendApr.approvalId}).`, 'sistema', 'warn');
        send({
          t: 'aprovarComandoTerminal',
          approvalId: pendApr.approvalId,
          projetoId: rt.id,
          sessaoId: 'pos-entrega',
          origem: 'pos-entrega',
          comando: cmdPosEfetivo,
          destrutivo: analisePos.destrutivo,
          motivo: motivoPos,
          expiresAt: pendApr.expiresAt
        });
      } else {
        const partesCmd = tokenizarComandoSeguro(cmdPosEfetivo);
        if (partesCmd.length) {
          const saidaVerif = await sh(cwdVerif.cwd, partesCmd[0], partesCmd.slice(1));
          registrarAtividade(rt, `Verificação pós-entrega (${partesCmd[0]}): ${(saidaVerif || 'concluída').trim().slice(0, 90)}`, 'sistema', 'info');
        }
      }
    }

    if (orq().usarQA !== false) {
      const revisor = Object.values(rt.A).find(x => x.papel === 'revisor' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
      if (revisor) {
        send({ t: 'passagem', projetoId: rt.id, de: r.a.id, para: revisor.id });
        try {
          await rodaNoProjeto(rt, revisor, `Revise brevemente a entrega abaixo para "${texto}":\n\n${r.texto.slice(0, 2200)}`, `Inspecionando entrega de ${r.a.nome}`, sig);
          portadorFinal = revisor.id;
        } catch (e) { if (e instanceof Cancelado) throw e; }
      }
    }

    if (lider) {
      send({ t: 'passagem', projetoId: rt.id, de: portadorFinal, para: lider.id });
      lider.statusTipo = 'ok';
      lider.statusTexto = `Recebeu entrega de ${r.a.nome}`;
    }
    const extra = salvos.length ? ` · Arquivos: ${salvos.join(', ')}` : '';
    registrarAtividade(rt, `Entregue ao Diretor (${r.a.nome})${extra}: ${r.texto.replace(/\s+/g, ' ').slice(0, 160)}`, r.a.id, 'ok');
    db.registrarExecucaoTarefa({
      id: runId,
      projectId: rt.id,
      prompt: texto,
      status: 'completed',
      agenteId: r.a.id,
      agenteNome: r.a.nome,
      duracaoMs: Date.now() - iniciadoEm,
      tokens: Number(r.tokens || 0),
      arquivos: salvos,
      entregaArquivo: nomeArtSalvo,
      createdAt: iniciadoEm,
      finishedAt: Date.now()
    });
    persistirConfigDisco();
    rt.estado.feitos.push(texto.slice(0, 80));
    fs.writeFileSync(rt.ARQ_ESTADO, mdProjeto(rt));
    if ((rt.checkpointGit || cfg.checkpointGit) && fs.existsSync(path.join(rt.WD, '.git'))) {
      await sh(rt.WD, 'git', ['add', '-A']);
      await sh(rt.WD, 'git', ['commit', '-m', (cfg.prefixoCommit || 'ayllu: ') + texto.slice(0, 60)]);
    }
    snap();
  } catch (e) {
    rt.estado.objetivo = objAnt; rt.estado.ultimo = ultAnt;
    if (lider) { lider.statusTipo = 'idle'; lider.statusTexto = 'Aguardando instruções'; snap(); }
    db.registrarExecucaoTarefa({
      id: runId,
      projectId: rt.id,
      prompt: texto,
      status: e instanceof Cancelado ? 'cancelled' : 'failed',
      duracaoMs: Date.now() - iniciadoEm,
      createdAt: iniciadoEm,
      finishedAt: Date.now()
    });
    throw e;
  }
}

async function processarFilaProjeto(rt) {
  if (rt.rodando) return;
  rt.rodando = true;
  while (rt.fila.length) {
    const item = rt.fila.shift();
    snap();
    rt.abortAtual = new AbortController();
    try { await executarPedidoProjeto(rt, item, rt.abortAtual.signal); }
    catch (e) { if (!(e instanceof Cancelado)) registrarAtividade(rt, 'Erro: ' + e.message, 'sistema', 'warn'); }
    finally { rt.abortAtual = null; }
  }
  rt.rodando = false;
  snap();
}

function localizarProjeto(projetoId) {
  if (projetoId && PROJETOS.has(projetoId)) return PROJETOS.get(projetoId);
  return PROJETOS.values().next().value;
}

function localizarAgenteGlobal(agId) {
  for (const rt of PROJETOS.values()) {
    if (rt.A[agId]) return { rt, ag: rt.A[agId] };
  }
  return null;
}

async function abrirPastaNoApp(wdAlvo, app) {
  const mapaEdit = { vscode: ['code', 'Visual Studio Code'], cursor: ['cursor', 'Cursor'], zed: ['zed', 'Zed'] };
  if (process.platform === 'win32') {
    if (app === 'finder') return sh(wdAlvo, 'explorer.exe', [wdAlvo]);
    if (app === 'terminal') {
      const wt = procurarBinarioNoSistema('wt');
      if (wt) return sh(wdAlvo, wt, ['-d', wdAlvo]);
      return sh(wdAlvo, process.env.ComSpec || 'cmd.exe', ['/c', 'start', '""', '/D', wdAlvo, 'cmd.exe']);
    }
    const info = mapaEdit[app];
    if (!info) throw new Error('Editor inválido');
    const bin = procurarBinarioNoSistema(info[0]);
    if (bin) return sh(wdAlvo, bin, [wdAlvo]);
    throw new Error(`${info[1]} não encontrado no PATH do Windows`);
  }
  if (process.platform === 'linux') {
    if (app === 'finder') return sh(wdAlvo, 'xdg-open', [wdAlvo]);
    if (app === 'terminal') {
      const termBin = procurarBinarioNoSistema('x-terminal-emulator') || procurarBinarioNoSistema('gnome-terminal') || procurarBinarioNoSistema('konsole');
      if (!termBin) throw new Error('Emulador de terminal não encontrado no PATH');
      return sh(wdAlvo, termBin, ['--working-directory', wdAlvo]);
    }
    const info = mapaEdit[app];
    if (!info) throw new Error('Editor inválido');
    const bin = procurarBinarioNoSistema(info[0]);
    if (bin) return sh(wdAlvo, bin, [wdAlvo]);
    throw new Error(`${info[1]} não encontrado no PATH`);
  }
  if (app === 'finder') return sh(wdAlvo, 'open', [wdAlvo]);
  if (app === 'terminal') return sh(wdAlvo, 'open', ['-a', 'Terminal', wdAlvo]);
  const info = mapaEdit[app];
  if (!info) throw new Error('Editor inválido');
  const bin = procurarBinarioNoSistema(info[0]);
  if (bin) return sh(wdAlvo, bin, [wdAlvo]);
  return sh(wdAlvo, 'open', ['-a', info[1], wdAlvo]);
}

// ============================================================================
// GERENCIADOR DOCKER POR PROJETO (OPCIONAL — NUNCA BLOQUEIA O APP DESKTOP)
// ============================================================================

const ARQUIVOS_COMPOSE = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];

function encontrarBinarioDocker() {
  const encontrado = procurarBinarioNoSistema('docker');
  if (encontrado) return encontrado;
  const extras = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
        path.join(HOME_DIR, 'AppData', 'Local', 'Programs', 'Docker', 'Docker', 'resources', 'bin', 'docker.exe')
      ]
    : [
        '/opt/homebrew/bin/docker',
        '/usr/local/bin/docker',
        '/usr/bin/docker',
        '/Applications/Docker.app/Contents/Resources/bin/docker'
      ];
  return extras.find(p => ehExecutavel(p)) || '';
}

function execDocker(args, cwd = ROOT, timeoutMs = 20000) {
  return new Promise(resolve => {
    const bin = encontrarBinarioDocker();
    if (!bin) {
      return resolve({ ok: false, instalado: false, codigo: -1, stdout: '', stderr: 'Docker CLI não encontrado no sistema.' });
    }
    execFileSeguro(bin, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      env: montarEnvCli()
    }, (err, stdout = '', stderr = '') => {
      resolve({
        ok: !err,
        instalado: true,
        codigo: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || (err ? err.message : ''))
      });
    });
  });
}

function detectarComposeNoProjeto(wd) {
  if (!wd || !fs.existsSync(wd)) return null;
  for (const nome of ARQUIVOS_COMPOSE) {
    const full = path.join(wd, nome);
    if (estaDentroDe(full, wd) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      return { arquivo: nome, caminho: full };
    }
  }
  return null;
}

async function obterStatusDocker() {
  const bin = encontrarBinarioDocker();
  if (!bin) {
    return {
      instalado: false,
      rodando: false,
      binario: '',
      versaoDocker: '',
      versaoCompose: '',
      containersAtivos: 0,
      mensagem: 'Docker não instalado no sistema (opcional para usar o Ayllu).'
    };
  }
  const [infoRes, compRes] = await Promise.all([
    execDocker(['info', '--format', '{{json .}}'], ROOT, 6000),
    execDocker(['compose', 'version', '--short'], ROOT, 5000)
  ]);
  const versaoCompose = compRes.ok ? compRes.stdout.trim() : '';
  if (!infoRes.ok) {
    return {
      instalado: true,
      rodando: false,
      binario: bin,
      versaoDocker: '',
      versaoCompose,
      containersAtivos: 0,
      mensagem: 'Docker instalado, mas o daemon está parado. Abra o Docker Desktop ou inicie o serviço para gerenciar containers.'
    };
  }
  let parsed = {};
  try { parsed = JSON.parse(infoRes.stdout); } catch {}
  return {
    instalado: true,
    rodando: true,
    binario: bin,
    versaoDocker: String(parsed.ServerVersion || '').trim(),
    versaoCompose,
    containersAtivos: Number(parsed.ContainersRunning || 0),
    mensagem: 'Docker ativo e pronto para gerenciar serviços dos projetos.'
  };
}

function parsearDockerComposePs(stdout) {
  const txt = String(stdout || '').trim();
  if (!txt) return [];
  try {
    const arr = JSON.parse(txt);
    if (Array.isArray(arr)) return arr;
    if (arr && typeof arr === 'object') return [arr];
  } catch {}
  const itens = [];
  for (const linha of txt.split(/\r?\n/)) {
    const l = linha.trim();
    if (!l) continue;
    try { itens.push(JSON.parse(l)); } catch {}
  }
  return itens;
}

async function listarContainersProjeto(rt) {
  const compose = detectarComposeNoProjeto(rt.WD);
  const status = await obterStatusDocker();
  if (!compose || !status.rodando) {
    return {
      projetoId: rt.id,
      projetoNome: rt.nome,
      pasta: rt.WD,
      temCompose: Boolean(compose),
      arquivoCompose: compose ? compose.arquivo : '',
      dockerStatus: status,
      containers: []
    };
  }
  const res = await execDocker(['compose', 'ps', '-a', '--format', 'json'], rt.WD, 10000);
  const brutos = res.ok ? parsearDockerComposePs(res.stdout) : [];
  const containers = brutos.map(c => ({
    id: String(c.ID || c.Id || '').slice(0, 12),
    nome: String(c.Name || c.Service || ''),
    servico: String(c.Service || c.Name || ''),
    imagem: String(c.Image || ''),
    estado: String(c.State || c.Status || 'desconhecido'),
    status: String(c.Status || c.State || ''),
    portas: Array.isArray(c.Publishers)
      ? c.Publishers.filter(p => p.PublishedPort).map(p => `${p.PublishedPort}:${p.TargetPort}/${p.Protocol || 'tcp'}`).join(', ')
      : String(c.Ports || '')
  }));
  return {
    projetoId: rt.id,
    projetoNome: rt.nome,
    pasta: rt.WD,
    temCompose: true,
    arquivoCompose: compose.arquivo,
    dockerStatus: status,
    containers,
    erro: res.ok ? '' : (res.stderr || '').trim().slice(0, 260)
  };
}

function gerarTemplateCompose(preset = 'postgres-redis', projetoNome = 'ayllu-projeto') {
  const slug = String(projetoNome || 'projeto').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'app';
  if (preset === 'postgres') {
    return `services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${slug}
      POSTGRES_USER: ${slug}
      POSTGRES_PASSWORD: ${slug}_dev
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${slug} -d ${slug}"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  pg_data:
`;
  }
  if (preset === 'redis') {
    return `services:
  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    ports:
      - "127.0.0.1:6379:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  redis_data:
`;
  }
  return `services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${slug}
      POSTGRES_USER: ${slug}
      POSTGRES_PASSWORD: ${slug}_dev
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${slug} -d ${slug}"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    ports:
      - "127.0.0.1:6379:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  pg_data:
  redis_data:
`;
}

// ============================================================================
// SERVIDOR HTTP + REST API + WEBSOCKET
// ============================================================================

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
let porta = Number(process.env.AYLLU_PORT) || cfg.porta || 4760;
let sessionToken = (() => {
  const envTok = String(process.env.AYLLU_SESSION_TOKEN || '').trim();
  return envTok.length >= 32 ? envTok : gerarTokenSessao();
})();

function verificarOrigemWs(info) {
  return verificarHandshakeWs(info, { porta, hostBind: HOST, sessionToken });
}

function responderJson(r, status, payload) {
  r.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  r.end(JSON.stringify(payload));
}

function lerJsonBody(q, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    q.on('data', c => {
      total += c.length;
      if (total > maxBytes) { reject(new Error('Payload excede o limite permitido.')); q.destroy(); return; }
      chunks.push(c);
    });
    q.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('JSON inválido no corpo da requisição.')); }
    });
    q.on('error', reject);
  });
}

async function tratarApiHttp(q, r, urlObj) {
  const pathname = urlObj.pathname;
  const metodo = (q.method || 'GET').toUpperCase();

  if (pathname === '/api/health' && metodo === 'GET') {
    return responderJson(r, 200, { ok: true });
  }

  if (pathname === '/api/db/info' && metodo === 'GET') {
    return responderJson(r, 200, {
      ok: true,
      ...db.obterResumoBanco(),
      execucoesRecentes: db.listarExecucoesTarefas('', 20)
    });
  }

  if (pathname === '/api/updates/check' && metodo === 'GET') {
    const { status, payload } = await consultarAtualizacoes(APP_VERSION);
    return responderJson(r, status, payload);
  }

  if (pathname === '/api/backup/export' && metodo === 'GET') {
    const configSanitizada = sanitizarSegredosRecursivo(db.carregarConfigCompleta());
    return responderJson(r, 200, {
      ok: true,
      versao: VERSAO,
      exportedAt: new Date().toISOString(),
      segredosMascarados: true,
      config: configSanitizada
    });
  }

  if (pathname === '/api/backup/import' && metodo === 'POST') {
    try {
      const body = await lerJsonBody(q, 2 * 1024 * 1024);
      const parsed = backupImportBodySchema.safeParse(body);
      if (!parsed.success) {
        return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
      }
      const dadosBrutos = 'config' in parsed.data && parsed.data.config ? parsed.data.config : parsed.data;
      const dados = vault.mesclarRedacted(dadosBrutos, cfg);
      cfg = { ...criarConfigLimpa(), ...dados };
      cfg.ambiente = normalizarAmbiente(cfg.ambiente);
      cfg.confirmacoes = normalizarConfirmacoes(cfg.confirmacoes);
      cfg.fluxos = normalizarFluxos(cfg.fluxos);
      cfg.perfisCli = normalizarPerfisCli(cfg.perfisCli);
      sincronizarCidade();
      persistirConfigDisco();
      snap();
      return responderJson(r, 200, { ok: true, db: db.obterResumoBanco() });
    } catch (err) {
      return responderJson(r, 400, { ok: false, erro: err.message });
    }
  }

  if (pathname === '/api/docker/status' && metodo === 'GET') {
    const status = await obterStatusDocker();
    return responderJson(r, 200, { ok: true, ...status });
  }

  if (pathname === '/api/docker/containers' && metodo === 'GET') {
    const parsed = dockerContainersQuerySchema.safeParse({
      projetoId: urlObj.searchParams.get('projetoId') || ''
    });
    if (!parsed.success) {
      return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
    }
    const projetoId = parsed.data.projetoId;
    const rt = projetoId ? PROJETOS.get(projetoId) : localizarProjeto('');
    if (!rt) {
      const status = await obterStatusDocker();
      return responderJson(r, 200, { ok: true, projetoId: '', temCompose: false, arquivoCompose: '', containers: [], dockerStatus: status });
    }
    const info = await listarContainersProjeto(rt);
    return responderJson(r, 200, { ok: true, ...info });
  }

  if (pathname === '/api/docker/up' && metodo === 'POST') {
    try {
      const body = await lerJsonBody(q);
      const parsed = dockerProjetoBodySchema.safeParse(body);
      if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
      const rt = PROJETOS.get(parsed.data.projetoId);
      if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
      const cwdDk = validarCwdProjetoSeguro(rt.WD, DATA_DIR);
      if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
      const compose = detectarComposeNoProjeto(cwdDk.cwd);
      if (!compose) return responderJson(r, 400, { ok: false, erro: 'Nenhum arquivo docker-compose.yml encontrado na pasta do projeto.' });
      const status = await obterStatusDocker();
      if (!status.rodando) return responderJson(r, 503, { ok: false, erro: status.mensagem, dockerStatus: status });
      const res = await execDocker(['compose', 'up', '-d'], cwdDk.cwd, 90000);
      const info = await listarContainersProjeto(rt);
      return responderJson(r, res.ok ? 200 : 500, {
        ok: res.ok,
        stdout: res.stdout.slice(-4000),
        stderr: res.stderr.slice(-4000),
        erro: res.ok ? '' : (res.stderr || 'Falha ao subir containers.').trim().slice(0, 400),
        ...info
      });
    } catch (err) {
      return responderJson(r, 400, { ok: false, erro: err.message });
    }
  }

  if (pathname === '/api/docker/down' && metodo === 'POST') {
    try {
      const body = await lerJsonBody(q);
      const parsed = dockerProjetoBodySchema.safeParse(body);
      if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
      const rt = PROJETOS.get(parsed.data.projetoId);
      if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
      const cwdDk = validarCwdProjetoSeguro(rt.WD, DATA_DIR);
      if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
      const compose = detectarComposeNoProjeto(cwdDk.cwd);
      if (!compose) return responderJson(r, 400, { ok: false, erro: 'Nenhum arquivo docker-compose.yml encontrado na pasta do projeto.' });
      const status = await obterStatusDocker();
      if (!status.rodando) return responderJson(r, 503, { ok: false, erro: status.mensagem, dockerStatus: status });
      const res = await execDocker(['compose', 'down'], cwdDk.cwd, 60000);
      const info = await listarContainersProjeto(rt);
      return responderJson(r, res.ok ? 200 : 500, {
        ok: res.ok,
        stdout: res.stdout.slice(-4000),
        stderr: res.stderr.slice(-4000),
        erro: res.ok ? '' : (res.stderr || 'Falha ao parar containers.').trim().slice(0, 400),
        ...info
      });
    } catch (err) {
      return responderJson(r, 400, { ok: false, erro: err.message });
    }
  }

  if (pathname === '/api/docker/logs' && metodo === 'GET') {
    const parsed = dockerLogsQuerySchema.safeParse({
      projetoId: urlObj.searchParams.get('projetoId') || '',
      tail: urlObj.searchParams.get('tail') ?? 100,
      service: urlObj.searchParams.get('service') || ''
    });
    if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
    const { projetoId, tail, service } = parsed.data;
    const rt = PROJETOS.get(projetoId);
    if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
    const cwdDk = validarCwdProjetoSeguro(rt.WD, DATA_DIR);
    if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
    const compose = detectarComposeNoProjeto(cwdDk.cwd);
    if (!compose) return responderJson(r, 400, { ok: false, erro: 'Nenhum arquivo docker-compose.yml encontrado na pasta do projeto.' });
    const status = await obterStatusDocker();
    if (!status.rodando) return responderJson(r, 503, { ok: false, erro: status.mensagem, dockerStatus: status });
    const args = ['compose', 'logs', '--no-color', '--tail', String(tail)];
    if (service) args.push(service);
    const res = await execDocker(args, cwdDk.cwd, 15000);
    return responderJson(r, res.ok ? 200 : 500, {
      ok: res.ok,
      logs: (res.stdout + (res.stderr ? '\n' + res.stderr : '')).trim().slice(-16000),
      erro: res.ok ? '' : (res.stderr || 'Falha ao ler logs.').trim().slice(0, 400)
    });
  }

  if (pathname === '/api/docker/gerar-compose' && metodo === 'POST') {
    try {
      const body = await lerJsonBody(q);
      const parsed = dockerGerarComposeBodySchema.safeParse(body);
      if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
      const { projetoId, preset, sobrescrever } = parsed.data;
      const rt = PROJETOS.get(projetoId);
      if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
      const cwdDk = validarCwdProjetoSeguro(rt.WD, DATA_DIR);
      if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
      const existente = detectarComposeNoProjeto(cwdDk.cwd);
      if (existente && !sobrescrever) {
        return responderJson(r, 409, { ok: false, erro: `Já existe ${existente.arquivo} na pasta do projeto.` });
      }
      const conteudo = gerarTemplateCompose(preset, rt.nome);
      const guardDest = resolverCaminhoSeguro('docker-compose.yml', cwdDk.cwd, { blockedRoots: RAIZES_BLOQUEADAS_PROJETO });
      if (!guardDest.ok || !guardDest.realPath) return responderJson(r, 400, { ok: false, erro: guardDest.erro || 'Caminho de destino inválido.' });
      const destino = guardDest.realPath;
      fs.writeFileSync(destino, conteudo, 'utf8');
      persistirConfigDisco();
      snap();
      return responderJson(r, 200, {
        ok: true,
        arquivo: 'docker-compose.yml',
        caminho: destino,
        preset,
        conteudo
      });
    } catch (err) {
      return responderJson(r, 400, { ok: false, erro: err.message });
    }
  }

  return responderJson(r, 404, { ok: false, erro: 'Endpoint não encontrado.' });
}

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
      const texto = String(d.texto).trim().slice(0, 4000);
      if (rt.rodando) registrarAtividade(rt, `Pedido na fila (${rt.fila.length + 1}): ${texto.slice(0, 60)}`, 'voce', 'info');
      rt.fila.push({
        texto,
        modo: d.modo === 'revisar' ? 'revisar' : 'auto',
        salaAlvo: String(d.salaAlvo || 'auto'),
        agenteAlvo: d.agenteAlvo ? String(d.agenteAlvo) : ''
      });
      snap();
      processarFilaProjeto(rt);
    } else if (d.t === 'aprovar') {
      pend.get(d.id)?.(String(d.prompt ?? '').slice(0, 8000)); pend.delete(d.id);
    } else if (d.t === 'descartar') {
      pend.get(d.id)?.(null); pend.delete(d.id);
    } else if (d.t === 'parar') {
      const alvos = d.todos ? [...PROJETOS.values()] : [localizarProjeto(d.projetoId)].filter(Boolean);
      for (const rt of alvos) {
        rt.fila.length = 0;
        rt.abortAtual?.abort(new Cancelado());
        if (rt.revisaoAtiva) { pend.get(rt.revisaoAtiva.id)?.(null); pend.delete(rt.revisaoAtiva.id); rt.revisaoAtiva = null; }
        registrarAtividade(rt, 'Execução interrompida pelo usuário', 'sistema', 'warn');
        send({ t: 'parado', projetoId: rt.id });
      }
      if (d.todos) filhos.forEach(c => c.kill());
      snap();
    } else if (d.t === 'dormir') {
      const par = localizarAgenteGlobal(d.id);
      if (!par || par.ag.papel === 'lider') return;
      if (par.ag.ctrl) par.ag.ctrl.abort(new Limite());
      else dorme(par.rt, par.ag, 'foi enviado para descansar (teste do bastão)');
    } else if (d.t === 'acordar') {
      const par = localizarAgenteGlobal(d.id);
      if (par) acorda(par.rt, par.ag, true);
    } else if (d.t === 'criarProjetoLote') {
      try {
        const lote = Math.max(0, Math.min(5, Math.floor(Number(d.lote ?? 0))));
        if ([...PROJETOS.values()].some(p => p.lote === lote)) throw new Error('Este lote já possui um edifício');
        const nome = String(d.nome || '').trim().slice(0, 60);
        if (!nome) throw new Error('Informe um nome para o projeto');
        const slug = nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `lote-${lote + 1}`;
        const id = `${slug}-${Math.random().toString(36).slice(2, 5)}`;
        const porte = PORTES_VALIDOS.has(d.porte) ? d.porte : 'agencia';
        const pastaBruta = String(d.pasta || '').trim();
        const wdValidado = validarPastaExistente(pastaBruta);
        const contaA = CONTAS[d.contaPadrao] ? d.contaPadrao : (Object.keys(CONTAS)[0] || '');
        const contaB = Object.keys(CONTAS).find(k => k !== contaA) || contaA;
        const agentesIniciais = d.equipeInicial === 'estrutura'
          ? gerarEquipePorPorte(porte, id, contaA, contaB)
          : [];

        cfg.projetos.push({
          id, lote, nome, pasta: wdValidado, porte, checkpointGit: false,
          salas: gerarSalasPorPorte(porte),
          agentes: agentesIniciais
        });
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
      cfg.projetos = cfg.projetos.filter(p => p.id !== d.projetoId);
      sincronizarCidade();
      persistirConfigDisco();
      snap();
    } else if (d.t === 'salvarConfigCompleta' && d.cfg && typeof d.cfg === 'object') {
      try {
        const nc = d.cfg;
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
          const { demoMinMs, demoMaxMs, demoTokensBase, ...visSim } = nc.simulacao;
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
        cfg.contas = (Array.isArray(nc.contas) ? nc.contas : [])
          .filter(c => c && c.adapter && c.adapter !== 'demo')
          .filter(c => !(c.adapter === 'cli' && MOTORES_SISTEMA_BLOQUEADOS.has(String(c.comando || '').trim())))
          .map(c => {
            const ant = CONTAS[c.id];
            const { temApiKeyLocal, chaveDefinida, pronta, limparApiKey, tokensUsados, ...limpo } = c;
            if (limparApiKey) limpo.apiKey = '';
            else if (!limpo.apiKey && ant?.apiKey) limpo.apiKey = ant.apiKey;
            return limpo;
          });

        if (pAlvo) {
          if (pastaValidada) pAlvo.pasta = pastaValidada;
          pAlvo.checkpointGit = Boolean(nc.checkpointGit);
          pAlvo.agentes = nc.agentes;
        }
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
        const parsed = salvarContasIaPayloadSchema.safeParse({
          contas: d.contas,
          agentePadrao: d.agentePadrao
        });
        if (!parsed.success) {
          throw new Error(formatarErroZod(parsed.error));
        }
        cfg.contas = parsed.data.contas
          .filter(c => c && typeof c === 'object' && c.adapter && c.adapter !== 'demo')
          .filter(c => !(c.adapter === 'cli' && MOTORES_SISTEMA_BLOQUEADOS.has(String(c.comando || '').trim())))
          .map(c => {
            const ant = CONTAS[c.id];
            const { temApiKeyLocal, chaveDefinida, pronta, limparApiKey, tokensUsados, ...limpo } = c;
            if (limparApiKey) limpo.apiKey = '';
            else if (!limpo.apiKey && ant?.apiKey) limpo.apiKey = ant.apiKey;
            return limpo;
          });
        if (typeof parsed.data.agentePadrao === 'string' && parsed.data.agentePadrao.trim()) {
          cfg.agentesConfig = normalizarAgentesCfg({ ...agCfg(), agentePadrao: parsed.data.agentePadrao.trim() });
        }
        sincronizarCidade();
        persistirConfigDisco();
        snap();
        ws.send(JSON.stringify({ t: 'contasIaAtualizadas', ok: true, total: Object.keys(CONTAS).length }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'contasIaAtualizadas', ok: false, erro: err.message }));
      }
    } else if (d.t === 'testarConta' && d.conta) {
      const cRaw = d.conta;
      const c = { ...cRaw, apiKey: String(cRaw.apiKey || CONTAS[cRaw.id]?.apiKey || '').trim() };
      const ini = Date.now(), ctrl = new AbortController();
      const tmr = setTimeout(() => ctrl.abort(new Error('Timeout (15s)')), 15000);
      try {
        if (c.adapter === 'cli') {
          const cmd = String(c.comando || '').trim();
          if (!cmd || MOTORES_SISTEMA_BLOQUEADOS.has(cmd)) throw new Error(`Executável CLI inválido: "${cmd}"`);
          const bin = procurarBinarioNoSistema(cmd);
          if (!bin) throw new Error(`Binário "${cmd}" não encontrado no PATH`);
          const ver = await new Promise((ok, no) => {
            execFileSeguro(bin, ['--version'], { env: montarEnvCli(), timeout: 8000 }, (err, out, errOut) => {
              if (err && !out && !errOut) return no(new Error(`Falha ao invocar ${cmd}: ${err.message}`));
              ok(String(out || errOut || '').split(/\r?\n/)[0].trim().slice(0, 80));
            });
          });
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteConta', id: c.id, ok: true, ms: Date.now() - ini, detalhe: `Conectado · ${bin}${ver ? ' (' + ver + ')' : ''}` }));
        } else if (c.adapter === 'ollama') {
          const base = (c.url || 'http://localhost:11434').replace(/\/+$/, '');
          const r = await fetch(`${base}/api/tags`, { signal: ctrl.signal });
          if (!r.ok) throw new Error(`Ollama HTTP ${r.status}`);
          const j = await r.json().catch(() => ({}));
          const qtd = Array.isArray(j.models) ? j.models.length : 0;
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteConta', id: c.id, ok: true, ms: Date.now() - ini, detalhe: `Conectado · Ollama ativo (${qtd} modelo(s) local)` }));
        } else if (c.adapter === 'gemini' || c.adapter === 'openai' || c.adapter === 'anthropic') {
          const fn = ad[c.adapter];
          const r = await fn({ nome: 'Teste', papel: 'codador' }, 'Responda apenas: CONECTADO', ctrl.signal, { ...c, maxTokens: 32 }, ROOT);
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteConta', id: c.id, ok: true, ms: Date.now() - ini, detalhe: `Conectado · ${r.texto.trim().slice(0, 90) || (c.modelo || c.adapter)}` }));
        } else {
          throw new Error('Adaptador inválido. Escolha CLI Local, Gemini, OpenAI, Anthropic ou Ollama.');
        }
      } catch (err) {
        clearTimeout(tmr);
        ws.send(JSON.stringify({ t: 'resultadoTesteConta', id: c.id, ok: false, ms: Date.now() - ini, detalhe: err.message }));
      }
    } else if (d.t === 'testarMcp' && d.mcp) {
      const m = d.mcp, ini = Date.now();
      try {
        if (m.transporte === 'http') {
          if (!/^https?:\/\//i.test(String(m.url || ''))) throw new Error('URL HTTP/HTTPS inválida');
          const ctrl = new AbortController();
          const tmr = setTimeout(() => ctrl.abort(), 3500);
          const r = await fetch(m.url, { method: 'GET', signal: ctrl.signal });
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteMcp', id: m.id, ok: r.status < 500, ms: Date.now() - ini, detalhe: `Endpoint respondeu HTTP ${r.status}` }));
        } else {
          const bin = procurarBinarioNoSistema(m.comando);
          if (!bin) throw new Error(`Binário "${m.comando}" não encontrado no PATH`);
          ws.send(JSON.stringify({ t: 'resultadoTesteMcp', id: m.id, ok: true, ms: Date.now() - ini, detalhe: `Executável pronto em ${bin}` }));
        }
      } catch (err) {
        ws.send(JSON.stringify({ t: 'resultadoTesteMcp', id: m.id, ok: false, ms: Date.now() - ini, detalhe: err.message }));
      }
    } else if (d.t === 'verificarIntegracoes') {
      await escanearIntegracoesSistema();
      snap();
    } else if (d.t === 'salvarIntegracao' && PROVEDORES_INTEGRACAO.includes(d.provedor)) {
      try {
        const atual = integs()[d.provedor] || {};
        const tokenNovo = String(d.token || '').trim();
        cfg.integracoes[d.provedor] = {
          metodo: String(d.metodo || atual.metodo || '').slice(0, 32),
          email: String(d.email ?? atual.email ?? '').trim().slice(0, 140),
          usuario: String(d.usuario ?? atual.usuario ?? '').trim().slice(0, 100),
          org: String(d.org ?? atual.org ?? '').trim().slice(0, 140),
          host: String(d.host ?? atual.host ?? '').trim().slice(0, 200),
          token: d.limparToken ? '' : (tokenNovo || atual.token || '')
        };
        persistirConfigDisco();
        await escanearIntegracoesSistema();
        snap();
        ws.send(JSON.stringify({ t: 'integracaoSalva', provedor: d.provedor, ok: true }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'integracaoSalva', provedor: d.provedor, ok: false, erro: err.message }));
      }
    } else if (d.t === 'desconectarIntegracao' && PROVEDORES_INTEGRACAO.includes(d.provedor)) {
      cfg.integracoes = integs();
      cfg.integracoes[d.provedor] = { metodo: '', email: '', usuario: '', org: '', host: '', token: '' };
      persistirConfigDisco();
      await escanearIntegracoesSistema();
      snap();
      ws.send(JSON.stringify({ t: 'integracaoSalva', provedor: d.provedor, ok: true }));
    } else if (d.t === 'testarIntegracao' && PROVEDORES_INTEGRACAO.includes(d.provedor)) {
      const ini = Date.now(), ctrl = new AbortController();
      const tmr = setTimeout(() => ctrl.abort(new Error('Timeout (10s)')), 10000);
      try {
        const cur = integs()[d.provedor] || {};
        const token = String(d.token || cur.token || '').trim();
        const email = String(d.email ?? cur.email ?? '').trim();
        const org = String(d.org ?? cur.org ?? '').trim();
        const host = String(d.host ?? cur.host ?? '').trim();
        const metodo = String(d.metodo || cur.metodo || '');
        if (d.provedor === 'github') {
          if (metodo === 'cli' && !token) {
            const gh = await checarCliAuth('gh', ['auth', 'status']);
            if (!gh.instalado) throw new Error('gh CLI não encontrado no PATH');
            if (!gh.logado) throw new Error('gh CLI não autenticado — rode "gh auth login" no terminal');
            clearTimeout(tmr);
            ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'github', ok: true, ms: Date.now() - ini, detalhe: `Conectado via gh CLI (${gh.conta || 'ativo'})` }));
            return;
          }
          if (!token) throw new Error('Informe um Personal Access Token do GitHub');
          const r = await fetch('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, 'user-agent': 'Ayllu' }, signal: ctrl.signal });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.message ? `GitHub (${r.status}): ${j.message}` : `GitHub HTTP ${r.status}`);
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'github', ok: true, ms: Date.now() - ini, detalhe: `Conectado como @${j.login || 'usuário'}` }));
        } else if (d.provedor === 'gitlab') {
          if (metodo === 'cli' && !token) {
            const gl = await checarCliAuth('glab', ['auth', 'status']);
            if (!gl.instalado) throw new Error('glab CLI não encontrado no PATH');
            if (!gl.logado) throw new Error('glab CLI não autenticado — rode "glab auth login"');
            clearTimeout(tmr);
            ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'gitlab', ok: true, ms: Date.now() - ini, detalhe: `Conectado via glab CLI (${gl.conta || 'ativo'})` }));
            return;
          }
          if (!token) throw new Error('Informe um Personal Access Token do GitLab');
          const base = (host || 'gitlab.com').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
          const r = await fetch(`https://${base}/api/v4/user`, { headers: { 'PRIVATE-TOKEN': token }, signal: ctrl.signal });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.message ? `GitLab (${r.status}): ${j.message}` : `GitLab HTTP ${r.status}`);
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'gitlab', ok: true, ms: Date.now() - ini, detalhe: `Conectado como @${j.username || 'usuário'}` }));
        } else if (d.provedor === 'bitbucket') {
          if (!token) throw new Error('Informe seu token de API ou token de acesso do Bitbucket');
          const headers = metodo === 'token-acesso'
            ? { authorization: `Bearer ${token}` }
            : { authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64') };
          const r = await fetch('https://api.bitbucket.org/2.0/user', { headers, signal: ctrl.signal });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j?.error?.message ? `Bitbucket (${r.status}): ${j.error.message}` : `Bitbucket HTTP ${r.status}`);
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'bitbucket', ok: true, ms: Date.now() - ini, detalhe: `Conectado como ${j.display_name || j.username || 'usuário'}` }));
        } else if (d.provedor === 'azure') {
          if (!org || !token) throw new Error('Informe o nome da organização e o PAT do Azure DevOps');
          const r = await fetch(`https://dev.azure.com/${encodeURIComponent(org)}/_apis/projects?api-version=7.0`, {
            headers: { authorization: 'Basic ' + Buffer.from(`:${token}`).toString('base64') }, signal: ctrl.signal
          });
          if (!r.ok) throw new Error(`Azure DevOps HTTP ${r.status} — verifique organização e PAT`);
          const j = await r.json().catch(() => ({}));
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'azure', ok: true, ms: Date.now() - ini, detalhe: `Conectado · ${org} (${j.count ?? 0} projeto(s))` }));
        } else if (d.provedor === 'linear') {
          if (!token) throw new Error('Informe sua chave de API do Linear');
          const r = await fetch('https://api.linear.app/graphql', {
            method: 'POST', headers: { 'content-type': 'application/json', authorization: token },
            body: JSON.stringify({ query: '{ viewer { id name } }' }), signal: ctrl.signal
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || j.errors?.length) throw new Error(j.errors?.[0]?.message || `Linear HTTP ${r.status}`);
          clearTimeout(tmr);
          ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: 'linear', ok: true, ms: Date.now() - ini, detalhe: `Conectado como ${j.data?.viewer?.name || 'Linear'}` }));
        }
      } catch (err) {
        clearTimeout(tmr);
        ws.send(JSON.stringify({ t: 'resultadoTesteIntegracao', provedor: d.provedor, ok: false, ms: Date.now() - ini, detalhe: err.message }));
      }
    } else if (d.t === 'instalarAgenteCli' && typeof d.id === 'string') {
      const id = String(d.id);
      const profile = AGENT_PROFILES[id];
      if (!profile) return;
      if (instalacoesAtivas.has(id)) return;
      if (!profile.installSpec) {
        send({ t: 'statusInstalacaoCli', id, estado: 'erro', detalhe: profile.installCmd || 'Instalação manual necessária.' });
        return;
      }
      const bin = procurarBinarioNoSistema(profile.installSpec.cmd);
      if (!bin) {
        send({ t: 'statusInstalacaoCli', id, estado: 'erro', detalhe: `Gerenciador "${profile.installSpec.cmd}" não encontrado no PATH.` });
        return;
      }
      send({ t: 'statusInstalacaoCli', id, estado: 'instalando', detalhe: `Instalando ${profile.nome}…` });
      try {
        const proc = spawnSeguro(bin, profile.installSpec.args, { cwd: DATA_DIR, env: montarEnvCli() });
        const rec = { proc, cancelado: false };
        instalacoesAtivas.set(id, rec);
        filhos.add(proc);
        let out = '', err = '';
        proc.stdout.on('data', chunk => { out += chunk.toString(); });
        proc.stderr.on('data', chunk => { err += chunk.toString(); });
        proc.on('error', e => {
          instalacoesAtivas.delete(id);
          filhos.delete(proc);
          if (rec.cancelado) send({ t: 'statusInstalacaoCli', id, estado: 'cancelado', detalhe: 'Cancelado' });
          else send({ t: 'statusInstalacaoCli', id, estado: 'erro', detalhe: e.message });
        });
        proc.on('close', async (code, signal) => {
          instalacoesAtivas.delete(id);
          filhos.delete(proc);
          if (rec.cancelado || signal) {
            send({ t: 'statusInstalacaoCli', id, estado: 'cancelado', detalhe: 'Cancelado' });
            return;
          }
          if (code === 0) {
            await escanearClisSistema();
            snap();
            send({ t: 'statusInstalacaoCli', id, estado: 'concluido', detalhe: 'Instalado' });
          } else {
            const ultLinha = (err || out || '').trim().split(/\r?\n/).filter(Boolean).pop() || `Falha na instalação (código ${code})`;
            send({ t: 'statusInstalacaoCli', id, estado: 'erro', detalhe: ultLinha.slice(0, 140) });
          }
        });
      } catch (e) {
        instalacoesAtivas.delete(id);
        send({ t: 'statusInstalacaoCli', id, estado: 'erro', detalhe: e.message });
      }
    } else if (d.t === 'cancelarInstalacaoCli' && typeof d.id === 'string') {
      const id = String(d.id);
      const rec = instalacoesAtivas.get(id);
      if (rec) {
        rec.cancelado = true;
        try { rec.proc.kill('SIGTERM'); } catch {}
        instalacoesAtivas.delete(id);
        send({ t: 'statusInstalacaoCli', id, estado: 'cancelado', detalhe: 'Cancelado' });
      }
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
      const arq = path.join(rt.WD, 'AGENTS.md');
      if (!fs.existsSync(arq)) {
        fs.writeFileSync(arq, `# ${rt.nome} — Diretrizes de Agentes\n\n- Mantenha código modular, legível e sem dependências desnecessárias.\n- Valide entradas e preserve compatibilidade com os arquivos existentes.\n`);
        registrarAtividade(rt, 'Arquivo AGENTS.md criado na raiz do projeto', 'sistema', 'ok');
        snap();
      }
    } else if (d.t === 'gitInit') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      await sh(rt.WD, 'git', ['init']);
      await atualizarGitInfoProjeto(rt);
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
      const gi = await atualizarGitInfoProjeto(rt);
      if (!gi.inicializado || gi.commits.length < 2) {
        ws.send(JSON.stringify({ t: 'resultadoGit', ok: false, detalhe: 'É necessário ter ao menos 2 commits no repositório para reverter o último checkpoint.' }));
        return;
      }
      const alvo = gi.commits[0];
      await sh(rt.WD, 'git', ['reset', '--hard', 'HEAD~1']);
      await atualizarGitInfoProjeto(rt);
      registrarAtividade(rt, `Checkpoint ${alvo.hash} ("${alvo.msg}") revertido com segurança`, 'sistema', 'warn');
      snap();
      ws.send(JSON.stringify({ t: 'resultadoGit', ok: true, detalhe: `Checkpoint ${alvo.hash} revertido com sucesso.` }));
    } else if (d.t === 'resetarContadores') {
      Object.values(CONTAS).forEach(c => { c.tokensUsados = 0; });
      for (const rt of PROJETOS.values()) {
        Object.values(rt.A).forEach(a => { a.usados = 0; a.acordaEm = null; if (a.estado !== 'trabalhando') definirEstado(a, 'ocioso', 'idle', 'Energia restaurada em 100%'); });
      }
      snap();
    } else if (d.t === 'limparEstadoProjeto') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt) return;
      rt.estado = { objetivo: '', feitos: [], ultimo: '' };
      if (fs.existsSync(rt.ARQ_ESTADO)) fs.unlinkSync(rt.ARQ_ESTADO);
      registrarAtividade(rt, 'Memória estado.md reiniciada', 'sistema', 'info');
      snap();
    } else if (d.t === 'lerArquivo' && typeof d.caminho === 'string') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt || !rt.pastaValida) return;
      const guard = resolverCaminhoSeguro(d.caminho, rt.WD, { blockedRoots: RAIZES_BLOQUEADAS_PROJETO });
      if (!guard.ok || !guard.realPath || !guard.relPath || !fs.existsSync(guard.realPath) || fs.statSync(guard.realPath).isDirectory()) return;
      ws.send(JSON.stringify({ t: 'arquivo', caminho: `${rt.nome}/${guard.relPath.split(path.sep).join('/')}`, conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 25000) }));
    } else if (d.t === 'lerArtefato' && typeof d.nome === 'string') {
      const rt = localizarProjeto(d.projetoId);
      if (!rt || !rt.ARQ_ARTEFATOS) return;
      const limpo = path.basename(d.nome);
      const guard = resolverCaminhoSeguro(limpo, rt.ARQ_ARTEFATOS, { blockedRoots: RAIZES_BLOQUEADAS_PROJETO });
      if (!guard.ok || !guard.realPath || !fs.existsSync(guard.realPath) || !fs.statSync(guard.realPath).isFile()) return;
      ws.send(JSON.stringify({ t: 'arquivo', caminho: `${rt.nome}/.ayllu/artefatos/${limpo}`, conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 25000) }));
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
      const sessaoId = String(d.sessaoId || 'console');
      const linha = d.comando.trim();
      if (!linha) return;

      // Falha fechado: nunca usa AYLLU_DATA_DIR como cwd quando nao ha projeto valido
      const cwdCheck = validarCwdProjetoSeguro(rt && rt.pastaValida ? rt.WD : '', DATA_DIR);
      if (!cwdCheck.ok || !cwdCheck.cwd || !rt) {
        const msgErro = cwdCheck.erro || 'Nenhum projeto valido selecionado para o terminal.';
        ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `[Segurança] ${msgErro}\n` }));
        ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'done', codigo: 1 }));
        return;
      }
      const cwdExec = cwdCheck.cwd;

      const analise = analisarComando(linha);
      const exigeAprovacao = analise.destrutivo || seg().aprovarComandosTerminal;
      if (exigeAprovacao) {
        const approvalId = typeof d.approvalId === 'string' ? d.approvalId.trim() : '';
        const autorizado = approvalId && aprovacoesCmd.consumir(approvalId, linha, cwdExec, rt.id);
        if (!autorizado) {
          const motivo = analise.destrutivo
            ? `Comando destrutivo detectado (${analise.motivo})`
            : 'Aprovação explícita de comandos no terminal está ativada.';
          const pendApr = aprovacoesCmd.solicitar({
            comando: linha,
            cwd: cwdExec,
            projetoId: rt.id,
            sessaoId,
            origem: 'terminal',
            motivo
          });
          ws.send(JSON.stringify({
            t: 'aprovarComandoTerminal',
            approvalId: pendApr.approvalId,
            projetoId: rt.id,
            sessaoId,
            origem: 'terminal',
            comando: linha,
            destrutivo: analise.destrutivo,
            motivo,
            expiresAt: pendApr.expiresAt
          }));
          ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `[Segurança] ${motivo} Confirmação obrigatória pendente (${pendApr.approvalId}).\n` }));
          ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'done', codigo: 126 }));
          return;
        }
      }

      const tokens = tokenizarComandoSeguro(linha);
      if (!tokens.length) return;
      const [cmdRaw, ...args] = tokens;
      const bin = procurarBinarioNoSistema(cmdRaw) || cmdRaw;
      registrarAtividade(rt, `Terminal: ${linha.slice(0, 90)}`, 'voce', 'info');
      try {
        const proc = spawnSeguro(bin, args, { cwd: cwdExec, env: { ...montarEnvCli(), FORCE_COLOR: '1' } });
        filhos.add(proc);
        const tmr = setTimeout(() => { try { proc.kill(); } catch {} }, 30000);
        proc.stdout.on('data', chunk => {
          if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'out', texto: chunk.toString() }));
        });
        proc.stderr.on('data', chunk => {
          if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: chunk.toString() }));
        });
        proc.on('error', err => {
          clearTimeout(tmr);
          filhos.delete(proc);
          if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `Erro ao executar "${cmdRaw}": ${err.message}\n` }));
        });
        proc.on('close', code => {
          clearTimeout(tmr);
          filhos.delete(proc);
          if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'done', codigo: code ?? 0 }));
        });
      } catch (err) {
        ws.send(JSON.stringify({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `Falha: ${err.message}\n` }));
      }
    } else if (d.t === 'lerRecursos') {
      ws.send(JSON.stringify({ t: 'recursosSistema', ...coletarRecursosSistema() }));
    } else if (d.t === 'listarNotasMd') {
      const rt = localizarProjeto(d.projetoId);
      const itens = [];
      const addSeMd = (full, rel, origem) => {
        try {
          if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return;
          const st = fs.statSync(full);
          itens.push({ caminho: rel.split(path.sep).join('/'), nome: path.basename(full), origem, bytes: st.size, atualizadoEm: st.mtimeMs });
        } catch {}
      };
      if (rt && rt.pastaValida && rt.WD) {
        for (const raizMd of ['README.md', 'AGENTS.md', 'CLAUDE.md', 'CHANGELOG.md']) {
          addSeMd(path.join(rt.WD, raizMd), raizMd, 'raiz');
        }
        const dirNotas = path.join(rt.WD, '.ayllu', 'notas');
        if (fs.existsSync(dirNotas)) {
          for (const e of fs.readdirSync(dirNotas, { withFileTypes: true })) {
            if (e.isFile() && /\.md$/i.test(e.name)) addSeMd(path.join(dirNotas, e.name), `.ayllu/notas/${e.name}`, 'nota');
          }
        }
        if (rt.ARQ_ARTEFATOS && fs.existsSync(rt.ARQ_ARTEFATOS)) {
          for (const e of fs.readdirSync(rt.ARQ_ARTEFATOS, { withFileTypes: true })) {
            if (e.isFile() && /\.md$/i.test(e.name)) addSeMd(path.join(rt.ARQ_ARTEFATOS, e.name), `.ayllu/artefatos/${e.name}`, 'entrega');
          }
        }
      } else {
        const dirNotas = path.join(DATA_DIR, 'notas');
        if (fs.existsSync(dirNotas)) {
          for (const e of fs.readdirSync(dirNotas, { withFileTypes: true })) {
            if (e.isFile() && /\.md$/i.test(e.name)) addSeMd(path.join(dirNotas, e.name), e.name, 'nota');
          }
        }
      }
      itens.sort((a, b) => b.atualizadoEm - a.atualizadoEm);
      ws.send(JSON.stringify({ t: 'listaNotasMd', tabId: String(d.tabId || ''), base: rt?.nome || 'Ayllu', itens }));
    } else if (d.t === 'lerNotaMd' && typeof d.caminho === 'string') {
      const rt = localizarProjeto(d.projetoId);
      const emProjeto = Boolean(rt && rt.pastaValida && rt.WD);
      const baseDir = emProjeto ? rt.WD : path.join(DATA_DIR, 'notas');
      if (!emProjeto) fs.mkdirSync(baseDir, { recursive: true });
      const relLimpo = emProjeto ? d.caminho : d.caminho.replace(/^notas[/\\]/, '');
      const guard = resolverCaminhoSeguro(relLimpo, baseDir, {
        blockedRoots: emProjeto ? RAIZES_BLOQUEADAS_PROJETO : RAIZES_BLOQUEADAS_NOTAS_FALLBACK
      });
      if (!guard.ok || !guard.realPath || !guard.relPath || !/\.md$/i.test(guard.realPath) || !fs.existsSync(guard.realPath) || !fs.statSync(guard.realPath).isFile()) {
        ws.send(JSON.stringify({ t: 'notaMdConteudo', tabId: String(d.tabId || ''), ok: false, erro: guard.erro || 'Arquivo Markdown não encontrado.' }));
        return;
      }
      const rel = guard.relPath.split(path.sep).join('/');
      ws.send(JSON.stringify({ t: 'notaMdConteudo', tabId: String(d.tabId || ''), ok: true, caminho: rel, nome: path.basename(guard.realPath), conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 120000) }));
    } else if (d.t === 'salvarNotaMd' && typeof d.conteudo === 'string') {
      const rt = localizarProjeto(d.projetoId);
      const emProjeto = Boolean(rt && rt.pastaValida && rt.WD);
      const baseDir = emProjeto ? rt.WD : path.join(DATA_DIR, 'notas');
      if (!emProjeto) fs.mkdirSync(baseDir, { recursive: true });
      const defaultDir = emProjeto ? path.join('.ayllu', 'notas') : '';
      let rel = String(d.caminho || '').trim();
      if (!emProjeto) rel = rel.replace(/^notas[/\\]/, '');
      if (!rel) {
        const nomeLimpo = String(d.nome || 'nota').trim().replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^-+|-+$/g, '') || 'nota';
        const comExt = /\.md$/i.test(nomeLimpo) ? nomeLimpo : `${nomeLimpo}.md`;
        rel = defaultDir ? path.join(defaultDir, comExt) : comExt;
      } else if (!/\.md$/i.test(rel)) {
        rel += '.md';
      }
      const guard = resolverCaminhoSeguro(rel, baseDir, {
        blockedRoots: emProjeto ? RAIZES_BLOQUEADAS_PROJETO : RAIZES_BLOQUEADAS_NOTAS_FALLBACK
      });
      if (!guard.ok || !guard.realPath || !guard.relPath) {
        ws.send(JSON.stringify({ t: 'notaMdSalva', tabId: String(d.tabId || ''), ok: false, erro: guard.erro || 'Caminho fora do diretório permitido.' }));
        return;
      }
      try {
        fs.mkdirSync(path.dirname(guard.realPath), { recursive: true });
        fs.writeFileSync(guard.realPath, d.conteudo, 'utf8');
        const relFinal = guard.relPath.split(path.sep).join('/');
        ws.send(JSON.stringify({ t: 'notaMdSalva', tabId: String(d.tabId || ''), ok: true, caminho: relFinal, nome: path.basename(guard.realPath) }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'notaMdSalva', tabId: String(d.tabId || ''), ok: false, erro: err.message }));
      }
    } else if (d.t === 'buscarSessoes') {
      ws.send(JSON.stringify({ t: 'resultadoBuscaSessoes', termo: String(d.termo || ''), itens: buscarSessoesCidade(d.termo) }));
    } else if (d.t === 'definirManterAtivo') {
      const v = ['ativado', 'agente', 'desativado'].includes(d.valor) ? d.valor : 'agente';
      cfg.sistema = { ...sis(), manterAtivo: v };
      persistirConfigDisco();
      snap();
    } else if (d.t === 'atualizarProjeto' && d.projetoId) {
      try {
        const pCfg = cfg.projetos.find(p => p.id === d.projetoId);
        if (!pCfg) throw new Error('Projeto não encontrado.');
        if (typeof d.pasta === 'string' && d.pasta.trim()) pCfg.pasta = validarPastaExistente(d.pasta);
        if (typeof d.nome === 'string' && d.nome.trim()) pCfg.nome = d.nome.trim().slice(0, 60);
        if (typeof d.cor === 'string' && /^#[0-9a-f]{6}$/i.test(d.cor)) pCfg.cor = d.cor;
        if (typeof d.comandoSetup === 'string') pCfg.comandoSetup = d.comandoSetup.trim().slice(0, 200);
        if (typeof d.comandoPosEntrega === 'string') pCfg.comandoPosEntrega = d.comandoPosEntrega.trim().slice(0, 200);
        if (typeof d.checkpointGit === 'boolean') pCfg.checkpointGit = d.checkpointGit;
        sincronizarCidade();
        persistirConfigDisco();
        await atualizarGitInfoCidade();
        snap();
        ws.send(JSON.stringify({ t: 'configSalva', ok: true, projetoId: pCfg.id }));
      } catch (err) {
        ws.send(JSON.stringify({ t: 'configSalva', ok: false, projetoId: d.projetoId, erro: err.message }));
      }
    } else if (d.t === 'resetarEstadoLimpo') {
      try {
        for (const rt of PROJETOS.values()) {
          rt.fila.length = 0;
          rt.abortAtual?.abort(new Cancelado());
          Object.values(rt.A).forEach(a => a.ctrl?.abort());
        }
        filhos.forEach(c => { try { c.kill(); } catch {} });
        cfg = criarConfigLimpa();
        estatisticas.tarefasConcluidas = 0;
        estatisticas.tempoTotalMs = 0;
        estatisticas.tokensTotais = 0;
        estatisticas.passagensBastao = 0;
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
    try { rt.fila.length = 0; rt.abortAtual?.abort(new Cancelado()); } catch {}
    Object.values(rt.A).forEach(a => { try { a.ctrl?.abort(); } catch {} });
  }
  for (const rec of instalacoesAtivas.values()) {
    try { rec.cancelado = true; rec.proc?.kill(); } catch {}
  }
  instalacoesAtivas.clear();
  for (const c of filhos) {
    try { c.kill(); } catch {}
  }
  filhos.clear();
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
