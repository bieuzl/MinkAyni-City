import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';

const SCHEMA_VERSION = 1;

function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function detectarStackProjeto(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const tags = [];
  const tem = f => fs.existsSync(path.join(dir, f));
  if (tem('package.json')) tags.push('node');
  if (tem('tsconfig.json')) tags.push('typescript');
  if (tem('pyproject.toml') || tem('requirements.txt')) tags.push('python');
  if (tem('Cargo.toml')) tags.push('rust');
  if (tem('go.mod')) tags.push('go');
  if (tem('docker-compose.yml') || tem('docker-compose.yaml') || tem('compose.yml') || tem('compose.yaml')) tags.push('docker');
  return tags;
}

export function abrirBancoAyllu({ dataDir, legacyConfigPath, seedConfigPath, criarConfigPadrao, vault = null }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const cofre = vault || criarCofreSegredos({ dataDir });
  const dbPath = path.join(dataDir, 'ayllu.db');
  const db = new DatabaseSync(dbPath);

  // Modo WAL para leituras concorrentes rápidas e escrita segura
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  // Versionamento de schema (migrations)
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const versaoAtual = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get()?.v || 0;

  if (versaoAtual < 1) {
    db.exec('BEGIN');
    try {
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
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(SCHEMA_VERSION, Date.now());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const stmtSetSetting = db.prepare(`
    INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `);
  const stmtGetAllSettings = db.prepare('SELECT key, value_json FROM settings');

  function salvarConfigCompleta(cfgBruta) {
    const { valor: cfg } = cofre.cifrarObjetoConfig(cfgBruta || {});
    const now = Date.now();
    const chavesSettings = [
      'porta', 'checkpointGit', 'prefixoCommit', 'permitirEscritaApi', 'modoRevisaoPadrao', 'notificacoesAtivas',
      'contas', 'ambiente', 'confirmacoes', 'fluxos', 'aparencia', 'notificacoes',
      'sistema', 'seguranca', 'simulacao', 'orquestracao', 'agentesConfig', 'perfisCli',
      'comandosRapidos', 'estatisticas'
    ];

    db.exec('BEGIN');
    try {
      // 1. Settings gerais
      for (const k of chavesSettings) {
        if (cfg[k] !== undefined) {
          stmtSetSetting.run(k, JSON.stringify(cfg[k]), now);
        }
      }

      // 2. Projects, Teams e Agents
      db.exec('DELETE FROM agents; DELETE FROM teams; DELETE FROM projects;');
      const insProj = db.prepare(`
        INSERT INTO projects (id, lote, nome, pasta, porte, cor, stack_json, comando_setup, comando_pos_entrega, checkpoint_git, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insTeam = db.prepare(`
        INSERT INTO teams (id, project_id, nome, config_json, updated_at) VALUES (?, ?, ?, ?, ?)
      `);
      const insAg = db.prepare(`
        INSERT INTO agents (id, project_id, nome, papel, sala, conta, ativo, permissoes, modelo, comando_custom, prompt, skills_json, visual_json, extra_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const p of (Array.isArray(cfg.projetos) ? cfg.projetos : [])) {
        const stack = Array.isArray(p.stack) ? p.stack : detectarStackProjeto(p.pasta);
        insProj.run(
          String(p.id),
          Number(p.lote ?? 0),
          String(p.nome || 'Projeto'),
          String(p.pasta || ''),
          String(p.porte || 'sede'),
          String(p.cor || '#3b82f6'),
          JSON.stringify(stack),
          String(p.comandoSetup || ''),
          String(p.comandoPosEntrega || ''),
          p.checkpointGit === false ? 0 : 1,
          Number(p.createdAt || now),
          now
        );
        insTeam.run(`team_${p.id}`, String(p.id), `Equipe ${p.nome || p.id}`, JSON.stringify({ porte: p.porte || 'sede' }), now);
        for (const a of (Array.isArray(p.agentes) ? p.agentes : [])) {
          const { id, nome, papel, sala, conta, prompt, promptSistema, skills, visual, permissoes, modelo, comandoCustom, ativo, ...resto } = a;
          insAg.run(
            String(id),
            String(p.id),
            String(nome || 'Agente'),
            String(papel || 'codador'),
            String(sala || 'core'),
            String(conta || ''),
            ativo === false ? 0 : 1,
            String(permissoes || 'ask'),
            String(modelo || ''),
            String(comandoCustom || ''),
            String(promptSistema || prompt || ''),
            JSON.stringify(Array.isArray(skills) ? skills : []),
            JSON.stringify(visual || {}),
            JSON.stringify(resto || {}),
            now
          );
        }
      }

      // 3. Skills
      db.exec('DELETE FROM skills;');
      const insSk = db.prepare(`
        INSERT INTO skills (id, titulo, categoria, descricao, cor, global, ativa, nativa, conteudo, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of (Array.isArray(cfg.skills) ? cfg.skills : [])) {
        insSk.run(
          String(s.id),
          String(s.titulo || 'Skill'),
          String(s.categoria || 'Geral'),
          String(s.descricao || ''),
          String(s.cor || '#71717a'),
          s.global ? 1 : 0,
          s.ativa === false ? 0 : 1,
          s.nativa ? 1 : 0,
          String(s.conteudo || ''),
          now
        );
      }

      // 4. Regras de Orquestração
      db.exec('DELETE FROM orchestration_rules;');
      const insRegra = db.prepare(`
        INSERT INTO orchestration_rules (id, sala, keywords_json, regex, prioridade, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const regras = Array.isArray(cfg.orquestracao?.regrasRoteamento)
        ? cfg.orquestracao.regrasRoteamento
        : (Array.isArray(cfg.regrasRoteamento) ? cfg.regrasRoteamento : []);
      regras.forEach((r, idx) => {
        const kw = r.palavras !== undefined ? r.palavras : (r.keywords !== undefined ? r.keywords : '');
        insRegra.run(String(r.id || `regra_${idx}_${r.sala || 'core'}`), String(r.sala || 'core'), JSON.stringify(kw), r.regex ? 1 : 0, idx, now);
      });

      // 5. Integrations (Provedores + Servidores MCP)
      db.exec('DELETE FROM integrations;');
      const insInt = db.prepare(`
        INSERT INTO integrations (id, tipo, nome, status, ativo, config_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      if (cfg.integracoes && typeof cfg.integracoes === 'object') {
        for (const [provId, provCfg] of Object.entries(cfg.integracoes)) {
          insInt.run(`prov_${provId}`, 'provider', provId, provCfg?.token ? 'conectado' : '', 1, JSON.stringify(provCfg || {}), now);
        }
      }
      for (const m of (Array.isArray(cfg.mcps) ? cfg.mcps : [])) {
        insInt.run(`mcp_${m.id}`, 'mcp', String(m.nome || m.id), '', m.ativo === false ? 0 : 1, JSON.stringify(m), now);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function carregarConfigCompleta() {
    const base = criarConfigPadrao ? criarConfigPadrao() : {};
    const rowsSet = stmtGetAllSettings.all();
    for (const r of rowsSet) {
      base[r.key] = safeJsonParse(r.value_json, base[r.key]);
    }

    // Projetos + agentes
    const rowsProj = db.prepare('SELECT * FROM projects ORDER BY lote ASC').all();
    const rowsAg = db.prepare('SELECT * FROM agents').all();
    const agPorProj = new Map();
    for (const a of rowsAg) {
      const lista = agPorProj.get(a.project_id) || [];
      const extra = safeJsonParse(a.extra_json, {});
      lista.push({
        ...extra,
        id: a.id,
        nome: a.nome,
        papel: a.papel,
        sala: a.sala,
        conta: a.conta,
        ativo: Boolean(a.ativo),
        permissoes: a.permissoes,
        modelo: a.modelo,
        comandoCustom: a.comando_custom,
        promptSistema: a.prompt,
        skills: safeJsonParse(a.skills_json, []),
        visual: safeJsonParse(a.visual_json, {})
      });
      agPorProj.set(a.project_id, lista);
    }
    base.projetos = rowsProj.map(p => ({
      id: p.id,
      lote: p.lote,
      nome: p.nome,
      pasta: p.pasta,
      porte: p.porte,
      cor: p.cor,
      stack: safeJsonParse(p.stack_json, []),
      comandoSetup: p.comando_setup,
      comandoPosEntrega: p.comando_pos_entrega,
      checkpointGit: Boolean(p.checkpoint_git),
      createdAt: p.created_at,
      agentes: agPorProj.get(p.id) || []
    }));

    // Skills
    const rowsSk = db.prepare('SELECT * FROM skills').all();
    if (rowsSk.length) {
      base.skills = rowsSk.map(s => ({
        id: s.id,
        titulo: s.titulo,
        categoria: s.categoria,
        descricao: s.descricao,
        cor: s.cor,
        global: Boolean(s.global),
        ativa: Boolean(s.ativa),
        nativa: Boolean(s.nativa),
        conteudo: s.conteudo
      }));
    }

    // Regras de orquestração
    const rowsRegras = db.prepare('SELECT * FROM orchestration_rules ORDER BY prioridade ASC').all();
    if (rowsRegras.length) {
      if (!base.orquestracao || typeof base.orquestracao !== 'object') base.orquestracao = {};
      base.orquestracao.regrasRoteamento = rowsRegras.map(r => ({
        sala: r.sala,
        palavras: safeJsonParse(r.keywords_json, '')
      }));
    }

    // Integrações e MCPs
    const rowsInt = db.prepare('SELECT * FROM integrations').all();
    const provs = {};
    const mcps = [];
    for (const row of rowsInt) {
      const data = safeJsonParse(row.config_json, {});
      if (row.tipo === 'provider') provs[row.nome] = data;
      else if (row.tipo === 'mcp') mcps.push({ ...data, ativo: Boolean(row.ativo) });
    }
    if (Object.keys(provs).length) base.integracoes = provs;
    base.mcps = mcps;

    const { valor: decifrada, encontrouTextoPuro } = cofre.decifrarObjetoConfig(base);
    if (encontrouTextoPuro) {
      try {
        salvarConfigCompleta(decifrada);
      } catch (err) {
        console.warn('[Ayllu SecretVault] Aviso ao reencriptar segredos legados no ayllu.db:', err.message);
      }
    }
    return decifrada;
  }

  // Migração automática sem perda de dados: se banco está vazio e há config.json legado, importa tudo!
  const qtdSettings = db.prepare('SELECT COUNT(*) AS n FROM settings').get()?.n || 0;
  let migradoDeJson = false;
  if (qtdSettings === 0) {
    const fonteJson = [legacyConfigPath, seedConfigPath].find(p => p && fs.existsSync(p));
    if (fonteJson) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fonteJson, 'utf8'));
        salvarConfigCompleta(parsed);
        migradoDeJson = true;
      } catch (err) {
        console.warn('[Ayllu SQLite] Aviso ao migrar config.json legado:', err.message);
      }
    } else if (criarConfigPadrao) {
      salvarConfigCompleta(criarConfigPadrao());
    }
  }

  const stmtInsChat = db.prepare(`
    INSERT INTO chat_messages (project_id, autor, sala, tipo, mensagem, hora, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtListChat = db.prepare(`
    SELECT id, project_id, autor, sala, tipo, mensagem, hora, created_at
    FROM chat_messages WHERE project_id = ? ORDER BY id DESC LIMIT ?
  `);

  function registrarMensagemChat({ projectId, autor, sala = '', tipo = 'info', mensagem, hora = '' }) {
    if (!projectId || !mensagem) return;
    try {
      stmtInsChat.run(String(projectId), String(autor || 'sistema'), String(sala || ''), String(tipo || 'info'), String(mensagem), String(hora || ''), Date.now());
    } catch {}
  }

  function listarMensagensChat(projectId, projectNome = '', limite = 80) {
    if (!projectId) return [];
    try {
      return stmtListChat.all(String(projectId), Number(limite)).reverse().map(r => ({
        projetoId: r.project_id,
        projetoNome: projectNome || r.project_id,
        h: r.hora || new Date(r.created_at).toLocaleTimeString('pt-BR'),
        ts: r.created_at,
        id: r.autor === 'Você' ? 'voce' : (r.autor === 'Sistema' ? 'sistema' : r.autor),
        nome: r.autor,
        conta: '',
        salaNome: r.sala || projectNome || '',
        tipo: r.tipo,
        msg: r.mensagem
      }));
    } catch { return []; }
  }

  const stmtInsRun = db.prepare(`
    INSERT INTO tasks_runs (id, project_id, prompt, status, agente_id, agente_nome, duracao_ms, tokens, arquivos_json, entrega_arquivo, created_at, finished_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      agente_id = excluded.agente_id,
      agente_nome = excluded.agente_nome,
      duracao_ms = excluded.duracao_ms,
      tokens = excluded.tokens,
      arquivos_json = excluded.arquivos_json,
      entrega_arquivo = excluded.entrega_arquivo,
      finished_at = excluded.finished_at
  `);

  function registrarExecucaoTarefa(run) {
    if (!run || !run.id) return;
    try {
      stmtInsRun.run(
        String(run.id),
        String(run.projectId || ''),
        String(run.prompt || ''),
        String(run.status || 'running'),
        String(run.agenteId || ''),
        String(run.agenteNome || ''),
        Number(run.duracaoMs || 0),
        Number(run.tokens || 0),
        JSON.stringify(Array.isArray(run.arquivos) ? run.arquivos : []),
        String(run.entregaArquivo || ''),
        Number(run.createdAt || Date.now()),
        run.finishedAt ? Number(run.finishedAt) : null
      );
    } catch {}
  }

  function listarExecucoesTarefas(projectId = '', limite = 40) {
    try {
      const rows = projectId
        ? db.prepare('SELECT * FROM tasks_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?').all(String(projectId), Number(limite))
        : db.prepare('SELECT * FROM tasks_runs ORDER BY created_at DESC LIMIT ?').all(Number(limite));
      return rows.map(r => ({
        ...r,
        arquivos: safeJsonParse(r.arquivos_json, [])
      }));
    } catch { return []; }
  }

  function obterResumoBanco() {
    const cnt = tbl => db.prepare(`SELECT COUNT(*) AS n FROM ${tbl}`).get()?.n || 0;
    const wal = db.prepare('PRAGMA journal_mode').get()?.journal_mode || 'unknown';
    return {
      path: dbPath,
      engine: 'node:sqlite',
      journalMode: wal,
      schemaVersion: SCHEMA_VERSION,
      migradoDeJson,
      tabelas: {
        settings: cnt('settings'),
        projects: cnt('projects'),
        teams: cnt('teams'),
        agents: cnt('agents'),
        chat_messages: cnt('chat_messages'),
        tasks_runs: cnt('tasks_runs'),
        skills: cnt('skills'),
        orchestration_rules: cnt('orchestration_rules'),
        integrations: cnt('integrations')
      }
    };
  }

  function limparHistorico() {
    try {
      db.exec('DELETE FROM chat_messages; DELETE FROM tasks_runs;');
    } catch {}
  }

  function fechar() {
    try { db.close(); } catch {}
  }

  return {
    db,
    dbPath,
    vault: cofre,
    migradoDeJson,
    carregarConfigCompleta,
    salvarConfigCompleta,
    registrarMensagemChat,
    listarMensagensChat,
    registrarExecucaoTarefa,
    listarExecucoesTarefas,
    limparHistorico,
    obterResumoBanco,
    fechar
  };
}
