CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
INSERT INTO schema_migrations VALUES (1, 1700000000000);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  lote INTEGER UNIQUE,
  nome TEXT NOT NULL,
  pasta TEXT NOT NULL,
  porte TEXT NOT NULL DEFAULT 'sede',
  cor TEXT DEFAULT '#3b82f6',
  stack_json TEXT DEFAULT '[]',
  comando_setup TEXT DEFAULT '',
  comando_pos_entrega TEXT DEFAULT '',
  checkpoint_git INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  nome TEXT NOT NULL,
  config_json TEXT DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  nome TEXT NOT NULL,
  papel TEXT DEFAULT 'codador',
  sala TEXT DEFAULT 'core',
  conta TEXT DEFAULT '',
  ativo INTEGER DEFAULT 1,
  permissoes TEXT DEFAULT 'ask',
  modelo TEXT DEFAULT '',
  comando_custom TEXT DEFAULT '',
  prompt TEXT DEFAULT '',
  skills_json TEXT DEFAULT '[]',
  visual_json TEXT DEFAULT '{}',
  extra_json TEXT DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  autor TEXT NOT NULL,
  sala TEXT DEFAULT '',
  tipo TEXT DEFAULT 'info',
  mensagem TEXT NOT NULL,
  hora TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_project ON chat_messages(project_id, id DESC);

CREATE TABLE IF NOT EXISTS tasks_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL,
  agente_id TEXT DEFAULT '',
  agente_nome TEXT DEFAULT '',
  duracao_ms INTEGER DEFAULT 0,
  tokens INTEGER DEFAULT 0,
  arquivos_json TEXT DEFAULT '[]',
  entrega_arquivo TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_runs_project ON tasks_runs(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  titulo TEXT NOT NULL,
  categoria TEXT DEFAULT 'Geral',
  descricao TEXT DEFAULT '',
  cor TEXT DEFAULT '#71717a',
  global INTEGER DEFAULT 0,
  ativa INTEGER DEFAULT 1,
  nativa INTEGER DEFAULT 0,
  conteudo TEXT DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orchestration_rules (
  id TEXT PRIMARY KEY,
  sala TEXT NOT NULL,
  keywords_json TEXT NOT NULL,
  regex INTEGER DEFAULT 0,
  prioridade INTEGER DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  nome TEXT NOT NULL,
  status TEXT DEFAULT '',
  ativo INTEGER DEFAULT 1,
  config_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
