import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const SCHEMA_VERSION = 4;

function criarSchemaV1(db: DatabaseSync) {
  db.exec(`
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
  `);
}

// Cada coluna adicionada aproveita a data mais próxima disponível no schema v1.
const DATAS_NOVAS = {
  settings: { created_at: 'updated_at' },
  projects: {},
  teams: { created_at: 'updated_at' },
  agents: { created_at: 'updated_at' },
  chat_messages: { updated_at: 'created_at' },
  tasks_runs: { updated_at: 'COALESCE(finished_at, created_at)' },
  skills: { created_at: 'updated_at' },
  orchestration_rules: { created_at: 'updated_at' },
  integrations: { created_at: 'updated_at' }
};

const AGORA_SQL = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
// Os INSERTs antigos omitem as colunas novas. A geração no SQLite também funciona em outras conexões.
const UUID_SQL = `
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2)
    || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(hex(randomblob(2)), 2)
    || '-' || hex(randomblob(6)))
`;

function criarGatilhoMetadados(db: DatabaseSync, tabela: string, atribuicoesDatas = '') {
  db.exec(`
    CREATE TRIGGER preencher_metadados_${tabela} AFTER INSERT ON ${tabela}
    BEGIN
      UPDATE ${tabela} SET uuid = COALESCE(uuid, ${UUID_SQL})${atribuicoesDatas}
      WHERE rowid = NEW.rowid;
    END;
  `);
}

function migrarParaV2(db: DatabaseSync) {
  db.function('ayllu_random_uuid', () => randomUUID());
  for (const [tabela, datas] of Object.entries(DATAS_NOVAS)) {
    const atribuicoesDatas = Object.entries(datas).map(([coluna, origem]) => {
      db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} INTEGER`);
      // Algumas instalações v1 gravavam datas ISO em colunas de afinidade INTEGER.
      const dataMs = `CASE WHEN typeof(${origem}) IN ('integer', 'real') THEN CAST(${origem} AS INTEGER)
        ELSE COALESCE(CAST(unixepoch(${origem}, 'subsec') * 1000 AS INTEGER), ${AGORA_SQL}) END`;
      return `, ${coluna} = COALESCE(${coluna}, ${dataMs})`;
    }).join('');
    db.exec(`
      ALTER TABLE ${tabela} ADD COLUMN uuid TEXT;
      ALTER TABLE ${tabela} ADD COLUMN deleted_at INTEGER;
      UPDATE ${tabela} SET uuid = ayllu_random_uuid()${atribuicoesDatas};
      CREATE UNIQUE INDEX idx_${tabela}_uuid ON ${tabela}(uuid);
    `);
    criarGatilhoMetadados(db, tabela, atribuicoesDatas);
  }
  db.exec(`
    CREATE TABLE sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_uuid TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload TEXT,
      created_at INTEGER NOT NULL DEFAULT (${AGORA_SQL}),
      synced_at INTEGER
    );
    CREATE INDEX idx_sync_queue_pending ON sync_queue(id) WHERE synced_at IS NULL;
  `);
}

function migrarParaV3(db: DatabaseSync) {
  // O SQLite exige reconstruir a tabela para substituir o UNIQUE de lote por um índice parcial.
  db.exec(`
    CREATE TABLE projects_v3 (
      id TEXT PRIMARY KEY,
      lote INTEGER,
      nome TEXT NOT NULL,
      pasta TEXT NOT NULL,
      porte TEXT NOT NULL DEFAULT 'sede',
      cor TEXT DEFAULT '#3b82f6',
      stack_json TEXT DEFAULT '[]',
      comando_setup TEXT DEFAULT '',
      comando_pos_entrega TEXT DEFAULT '',
      checkpoint_git INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      uuid TEXT,
      deleted_at INTEGER
    );
    INSERT INTO projects_v3 (
      rowid, id, lote, nome, pasta, porte, cor, stack_json, comando_setup, comando_pos_entrega,
      checkpoint_git, created_at, updated_at, uuid, deleted_at
    )
    SELECT rowid, id, lote, nome, pasta, porte, cor, stack_json, comando_setup, comando_pos_entrega,
      checkpoint_git, created_at, updated_at, uuid, deleted_at FROM projects;
    DROP TABLE projects;
    ALTER TABLE projects_v3 RENAME TO projects;
    CREATE UNIQUE INDEX idx_projects_uuid ON projects(uuid);
    CREATE UNIQUE INDEX idx_projects_lote_ativo ON projects(lote) WHERE deleted_at IS NULL;
  `);
  criarGatilhoMetadados(db, 'projects');
}

const versaoSchema = z.object({ versao: z.number().int().nonnegative() });

export function aplicarMigracoes(db: DatabaseSync) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);
    const { versao } = versaoSchema.parse(db.prepare(
      'SELECT COALESCE(MAX(version), 0) AS versao FROM schema_migrations'
    ).get());
    if (versao > SCHEMA_VERSION) throw new Error(`Versão SQLite ${versao} incompatível com esta versão do Ayllu.`);
    const registrar = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)');
    if (versao < 1) {
      criarSchemaV1(db);
      registrar.run(1, Date.now());
    }
    if (versao < 2) {
      migrarParaV2(db);
      registrar.run(2, Date.now());
    }
    if (versao < 3) {
      migrarParaV3(db);
      registrar.run(3, Date.now());
    }
    if (versao < 4) {
      db.exec(`
        CREATE TABLE onboarding (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          estado TEXT NOT NULL CHECK (estado IN ('pendente', 'concluido', 'pulado'))
        );
      `);
      registrar.run(4, Date.now());
    }
    db.exec('COMMIT');
    return SCHEMA_VERSION;
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
