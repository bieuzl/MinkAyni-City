interface PerfilAgente {
  id: string;
  nome: string;
  bin: string;
  aliases: string[];
  docsUrl: string;
  installCmd: string;
  installSpec: { cmd: string; args: string[] } | null;
  descricao: string;
  promptFlag: string[];
  permissionFlags: Record<string, string[]>;
  permissionEnv?: Record<string, NodeJS.ProcessEnv>;
  supportsModel: boolean;
  modelFlag: string;
  models: string[];
  supportsEffort: boolean;
  effortFlag: string;
  efforts: string[];
}

const CODEX_EXEC_WORKSPACE = ['--sandbox', 'workspace-write', '-c', 'approval_policy="never"'];

export const AGENT_PROFILES: Record<string, PerfilAgente> = {
  agy: {
    id: 'agy', nome: 'Antigravity', bin: 'agy', aliases: ['agy'],
    docsUrl: 'https://antigravity.google/docs',
    installCmd: 'Instale o app Antigravity e habilite agy no PATH',
    installSpec: null,
    descricao: 'Antigravity CLI',
    promptFlag: ['--output-format', 'stream-json', '-p'],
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
    promptFlag: ['exec', '--json', '--color', 'never', '--skip-git-repo-check'],
    permissionFlags: {
      ask: CODEX_EXEC_WORKSPACE,
      approve_for_me: CODEX_EXEC_WORKSPACE,
      full_access: CODEX_EXEC_WORKSPACE,
      agent_own: CODEX_EXEC_WORKSPACE
    },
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

export const DEFAULTS_PERFIS_CLI = Object.fromEntries(
  Object.values(AGENT_PROFILES).map(p => [p.id, { comando: p.bin, args: [...p.promptFlag], modoPermissao: 'ask', descricao: p.descricao }])
);

export const MOTORES_SISTEMA_BLOQUEADOS = new Set(['git', 'gh', 'glab', 'node', 'code', 'cursor', 'zed']);

export const CATALOGO_CLIS: {
  id: string;
  nome: string;
  comando: string;
  aliases: string[];
  categoria: string;
  installCmd?: string;
  presetArgs: string[];
  descricao: string;
}[] = [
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
