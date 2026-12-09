import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { configPersistidaSchema, registroConfigSchema } from '../config/persistence-schema.js';
import { objetoConfig } from '../config/values.js';
import { criarCofreSegredos, type CofreSegredos } from '../security/secretVault.js';
import { backupImportBodySchema, formatarErroZod } from '../security/validators.js';
import { aplicarMigracoes } from './migrations.js';
import {
  agentRows, chatInput, chatRows, countRow, integrationRows, journalRow, limiteConsulta,
  projectRows, ruleRows, settingsRows, skillRows, taskInput, taskRows
} from './schemas.js';

const json = z.json();
const listaJson = z.array(json);

function lerJson<T, F>(raw: string | null, schema: z.ZodType<T>, fallback: F): T | F {
  if (!raw?.trim()) return fallback;
  try {
    const resultado = schema.safeParse(JSON.parse(raw));
    return resultado.success ? resultado.data : fallback;
  } catch { return fallback; }
}

function detectarStackProjeto(dir: string) {
  if (!dir || !fs.existsSync(dir)) return [];
  const tags = [];
  const tem = (f: string) => fs.existsSync(path.join(dir, f));
  if (tem('package.json')) tags.push('node');
  if (tem('tsconfig.json')) tags.push('typescript');
  if (tem('pyproject.toml') || tem('requirements.txt')) tags.push('python');
  if (tem('Cargo.toml')) tags.push('rust');
  if (tem('go.mod')) tags.push('go');
  if (tem('docker-compose.yml') || tem('docker-compose.yaml') || tem('compose.yml') || tem('compose.yaml')) tags.push('docker');
  return tags;
}

interface OpcoesBanco {
  dataDir: string;
  legacyConfigPath?: string;
  seedConfigPath?: string;
  criarConfigPadrao?: () => Record<string, unknown>;
  vault?: CofreSegredos | null;
}

const TABELAS = [
  'settings', 'projects', 'teams', 'agents', 'chat_messages', 'tasks_runs',
  'skills', 'orchestration_rules', 'integrations', 'sync_queue'
] as const;

export function abrirBancoAyllu({ dataDir, vault, ...opcoes }: OpcoesBanco) {
  fs.mkdirSync(dataDir, { recursive: true });
  const cofre = vault || criarCofreSegredos({ dataDir });
  const dbPath = path.join(dataDir, 'ayllu.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    const schemaVersion = aplicarMigracoes(db);
    return criarRepositorio(db, dbPath, schemaVersion, cofre, opcoes);
  } catch (erro) {
    db.close();
    throw erro;
  }
}

function criarRepositorio(
  db: DatabaseSync,
  dbPath: string,
  schemaVersion: number,
  cofre: CofreSegredos,
  { legacyConfigPath, seedConfigPath, criarConfigPadrao }: Omit<OpcoesBanco, 'dataDir' | 'vault'>
) {
  const stmtSetSetting = db.prepare(`
    INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `);
  const stmtGetAllSettings = db.prepare('SELECT key, value_json FROM settings');

  function salvarConfigCompleta(cfgBruta: unknown) {
    const { valor: cfg } = cofre.cifrarObjetoConfig(configPersistidaSchema.parse(cfgBruta));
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

      for (const p of cfg.projetos ?? []) {
        const stack = p.stack ?? detectarStackProjeto(String(p.pasta || ''));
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
        for (const a of p.agentes ?? []) {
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
      for (const s of cfg.skills ?? []) {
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
      const regras = cfg.orquestracao?.regrasRoteamento ?? cfg.regrasRoteamento ?? [];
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
      if (cfg.integracoes) {
        for (const [provId, provCfg] of Object.entries(cfg.integracoes)) {
          insInt.run(`prov_${provId}`, 'provider', provId, provCfg?.token ? 'conectado' : '', 1, JSON.stringify(provCfg || {}), now);
        }
      }
      for (const m of cfg.mcps ?? []) {
        insInt.run(`mcp_${m.id}`, 'mcp', String(m.nome || m.id), '', m.ativo === false ? 0 : 1, JSON.stringify(m), now);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function carregarConfigCompleta() {
    const base = registroConfigSchema.parse(criarConfigPadrao?.() ?? {});
    const rowsSet = settingsRows.parse(stmtGetAllSettings.all());
    for (const r of rowsSet) {
      base[r.key] = lerJson(r.value_json, json, base[r.key]);
    }

    // Projetos + agentes
    const rowsProj = projectRows.parse(db.prepare('SELECT * FROM projects ORDER BY lote ASC').all());
    const rowsAg = agentRows.parse(db.prepare('SELECT * FROM agents').all());
    const agPorProj = new Map<string, Record<string, unknown>[]>();
    for (const a of rowsAg) {
      const lista = agPorProj.get(a.project_id) || [];
      const extra = lerJson(a.extra_json, registroConfigSchema, {});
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
        skills: lerJson(a.skills_json, listaJson, []),
        visual: lerJson(a.visual_json, json, {})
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
      stack: lerJson(p.stack_json, listaJson, []),
      comandoSetup: p.comando_setup,
      comandoPosEntrega: p.comando_pos_entrega,
      checkpointGit: Boolean(p.checkpoint_git),
      createdAt: p.created_at,
      agentes: agPorProj.get(p.id) || []
    }));

    // Skills
    const rowsSk = skillRows.parse(db.prepare('SELECT * FROM skills').all());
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
    const rowsRegras = ruleRows.parse(db.prepare('SELECT * FROM orchestration_rules ORDER BY prioridade ASC').all());
    if (rowsRegras.length) {
      base.orquestracao = {
        ...objetoConfig(base.orquestracao),
        regrasRoteamento: rowsRegras.map(r => ({ sala: r.sala, palavras: lerJson(r.keywords_json, json, '') }))
      };
    }

    // Integrações e MCPs
    const rowsInt = integrationRows.parse(db.prepare('SELECT * FROM integrations').all());
    const provs: Record<string, unknown> = {};
    const mcps: Record<string, unknown>[] = [];
    for (const row of rowsInt) {
      const data = lerJson(row.config_json, registroConfigSchema, {});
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
        console.warn('[Ayllu SecretVault] Aviso ao reencriptar segredos legados no ayllu.db:', err instanceof Error ? err.message : String(err));
      }
    }
    return decifrada;
  }

  function contar(tabela: typeof TABELAS[number]) {
    return countRow.parse(db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get()).n;
  }

  // Uma tabela settings vazia não implica que o banco inteiro possa receber o seed.
  let migradoDeJson = false;
  if (TABELAS.every(tabela => contar(tabela) === 0)) {
    const fonteJson = [legacyConfigPath, seedConfigPath].find(p => p && fs.existsSync(p));
    if (fonteJson) {
      try {
        const parsed = backupImportBodySchema.safeParse(JSON.parse(fs.readFileSync(fonteJson, 'utf8')));
        if (!parsed.success) throw new Error(formatarErroZod(parsed.error));
        salvarConfigCompleta(parsed.data.config ?? parsed.data);
        migradoDeJson = true;
      } catch (err) {
        console.warn('[Ayllu SQLite] Aviso ao migrar config.json legado:', err instanceof Error ? err.message : String(err));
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

  function registrarMensagemChat(item: z.input<typeof chatInput>) {
    const entrada = chatInput.safeParse(item);
    if (!entrada.success) return;
    const { projectId, autor, sala, tipo, mensagem, hora } = entrada.data;
    try {
      stmtInsChat.run(projectId, autor || 'sistema', sala || '', tipo || 'info', mensagem, hora || '', Date.now());
    } catch {}
  }

  function listarMensagensChat(projectId: string, projectNome = '', limite = 80) {
    if (!projectId) return [];
    try {
      return chatRows.parse(stmtListChat.all(projectId, limiteConsulta.parse(limite))).reverse().map(r => ({
        projetoId: r.project_id,
        projetoNome: projectNome || r.project_id,
        h: r.hora || new Date(r.created_at).toLocaleTimeString('pt-BR'),
        ts: r.created_at,
        id: r.autor === 'Você' ? 'voce' : (r.autor === 'Sistema' ? 'sistema' : r.autor),
        nome: r.autor,
        conta: '',
        salaNome: r.sala || projectNome || '',
        tipo: r.tipo ?? 'info',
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
      finished_at = excluded.finished_at,
      updated_at = MAX(tasks_runs.updated_at, COALESCE(excluded.finished_at, excluded.created_at))
  `);

  function registrarExecucaoTarefa(item: z.input<typeof taskInput>) {
    const entrada = taskInput.safeParse(item);
    if (!entrada.success) return;
    const run = entrada.data;
    try {
      stmtInsRun.run(
        run.id,
        run.projectId || '',
        run.prompt || '',
        run.status || 'running',
        run.agenteId || '',
        run.agenteNome || '',
        run.duracaoMs || 0,
        run.tokens || 0,
        JSON.stringify(run.arquivos ?? []),
        run.entregaArquivo || '',
        run.createdAt || Date.now(),
        run.finishedAt || null
      );
    } catch {}
  }

  function listarExecucoesTarefas(projectId = '', limite = 40) {
    try {
      const maximo = limiteConsulta.parse(limite);
      const rows = projectId
        ? db.prepare('SELECT * FROM tasks_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?').all(projectId, maximo)
        : db.prepare('SELECT * FROM tasks_runs ORDER BY created_at DESC LIMIT ?').all(maximo);
      return taskRows.parse(rows).map(r => ({
        ...r,
        arquivos: lerJson(r.arquivos_json, listaJson, [])
      }));
    } catch { return []; }
  }

  function obterResumoBanco() {
    const wal = journalRow.parse(db.prepare('PRAGMA journal_mode').get()).journal_mode;
    return {
      path: dbPath,
      engine: 'node:sqlite',
      journalMode: wal,
      schemaVersion,
      migradoDeJson,
      tabelas: Object.fromEntries(TABELAS.map(tabela => [tabela, contar(tabela)]))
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

export type BancoAyllu = ReturnType<typeof abrirBancoAyllu>;
