import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { configPersistidaSchema, registroConfigSchema } from '../config/persistence-schema.js';
import { objetoConfig } from '../config/values.js';
import { criarCofreSegredos, type CofreSegredos } from '../security/secretVault.js';
import { backupImportBodySchema, formatarErroZod } from '../security/validators.js';
import { prepararGravacaoConfig, TABELAS_CONFIG } from './config-writes.js';
import { aplicarMigracoes } from './migrations.js';
import {
  agentRows, chatInput, chatRows, countRow, integrationRows, journalRow, limiteConsulta,
  projectRows, ruleRows, settingsRows, skillRows, taskInput, taskRows, teamRows
} from './schemas.js';

const json = z.json();
const listaJson = z.array(json);
const estadoOnboarding = z.enum(['pendente', 'concluido', 'pulado']);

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

const TABELAS = [...TABELAS_CONFIG, 'chat_messages', 'tasks_runs', 'sync_queue', 'onboarding'] as const;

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
  const gravarConfig = prepararGravacaoConfig(db, cofre, detectarStackProjeto);

  function gravarConfigEmTransacao(cfgBruta: unknown, restaurarBackup: boolean) {
    const entrada = configPersistidaSchema.parse(cfgBruta);
    db.exec('BEGIN IMMEDIATE');
    try {
      const cfg = restaurarBackup
        ? cofre.mesclarRedacted({ ...criarConfigPadrao?.(), ...entrada }, lerConfigPersistida(true))
        : entrada;
      gravarConfig(cofre.cifrarObjetoConfig(cfg).valor, Date.now());
      db.exec('COMMIT');
    } catch (erro) {
      db.exec('ROLLBACK');
      throw erro;
    }
  }

  function salvarConfigCompleta(cfgBruta: unknown) {
    gravarConfigEmTransacao(cfgBruta, false);
  }

  function importarConfigBackup(dados: unknown) {
    gravarConfigEmTransacao(dados, true);
    return carregarConfigCompleta();
  }

  function lerConfigPersistida(incluirRemovidos = false) {
    const base = registroConfigSchema.parse(criarConfigPadrao?.() ?? {});
    const filtro = incluirRemovidos ? '' : ' WHERE deleted_at IS NULL';
    const rowsSet = settingsRows.parse(db.prepare('SELECT key, value_json FROM settings' + filtro).all());
    for (const r of rowsSet) {
      base[r.key] = lerJson(r.value_json, json, base[r.key]);
    }

    // Projetos + agentes
    const rowsProj = projectRows.parse(db.prepare(`SELECT * FROM projects${filtro} ORDER BY lote ASC`).all());
    const rowsAg = agentRows.parse(db.prepare('SELECT * FROM agents' + filtro).all());
    const equipesPorProjeto = new Map<string, Array<{ id: string; nome: string; config: Record<string, unknown> }>>();
    for (const equipe of teamRows.parse(db.prepare('SELECT * FROM teams' + filtro).all())) {
      const equipes = equipesPorProjeto.get(equipe.project_id) ?? [];
      equipes.push({ id: equipe.id, nome: equipe.nome, config: lerJson(equipe.config_json, registroConfigSchema, {}) });
      equipesPorProjeto.set(equipe.project_id, equipes);
    }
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
      equipes: equipesPorProjeto.get(p.id) ?? [],
      agentes: agPorProj.get(p.id) || []
    }));

    // Skills
    const rowsSk = skillRows.parse(db.prepare('SELECT * FROM skills' + filtro).all());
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

    // Regras de orquestração
    const rowsRegras = ruleRows.parse(db.prepare(`SELECT * FROM orchestration_rules${filtro} ORDER BY prioridade ASC`).all());
    const opcoesOrquestracao = objetoConfig(base.orquestracao);
    if (rowsRegras.length || contar('orchestration_rules', true) ||
        (base.orquestracao && !Object.hasOwn(opcoesOrquestracao, 'regrasRoteamento'))) {
      base.orquestracao = {
        ...opcoesOrquestracao,
        regrasRoteamento: rowsRegras.map(r => ({
          id: r.id, sala: r.sala, palavras: lerJson(r.keywords_json, json, ''), regex: Boolean(r.regex)
        }))
      };
    }

    // Integrações e MCPs
    const rowsInt = integrationRows.parse(db.prepare('SELECT * FROM integrations' + filtro).all());
    const provs: Record<string, unknown> = {};
    const mcps: Record<string, unknown>[] = [];
    for (const row of rowsInt) {
      const data = lerJson(row.config_json, registroConfigSchema, {});
      if (row.tipo === 'provider') provs[row.nome] = data;
      else if (row.tipo === 'mcp') mcps.push({ ...data, ativo: Boolean(row.ativo) });
    }
    base.integracoes = provs;
    base.mcps = mcps;
    return base;
  }

  function carregarConfigCompleta() {
    const { valor: decifrada, encontrouTextoPuro } = cofre.decifrarObjetoConfig(lerConfigPersistida());
    if (encontrouTextoPuro) {
      try {
        salvarConfigCompleta(decifrada);
      } catch (err) {
        console.warn('[Ayllu SecretVault] Aviso ao reencriptar segredos legados no ayllu.db:', err instanceof Error ? err.message : String(err));
      }
    }
    return decifrada;
  }

  function contar(tabela: typeof TABELAS[number], incluirRemovidos = false) {
    const filtro = incluirRemovidos || tabela === 'sync_queue' || tabela === 'onboarding' ? '' : ' WHERE deleted_at IS NULL';
    return countRow.parse(db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}${filtro}`).get()).n;
  }

  // Uma tabela settings vazia não implica que o banco inteiro possa receber o seed.
  let migradoDeJson = false;
  if (TABELAS.every(tabela => contar(tabela, true) === 0)) {
    const fonteJson = [legacyConfigPath, seedConfigPath].find(p => p && fs.existsSync(p));
    if (fonteJson) {
      try {
        const parsed = backupImportBodySchema.safeParse(JSON.parse(fs.readFileSync(fonteJson, 'utf8')));
        if (!parsed.success) throw new Error(formatarErroZod(parsed.error));
        gravarConfigEmTransacao(parsed.data.config ?? parsed.data, true);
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

  function obterOnboarding() {
    return estadoOnboarding.optional().parse(db.prepare('SELECT estado FROM onboarding WHERE id = 1').get()?.estado) ?? null;
  }

  function salvarOnboarding(estado: z.infer<typeof estadoOnboarding>) {
    db.prepare(`
      INSERT INTO onboarding (id, estado) VALUES (1, ?)
      ON CONFLICT(id) DO UPDATE SET estado = excluded.estado
      WHERE onboarding.estado = 'pendente' OR excluded.estado = 'concluido'
    `).run(estado);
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
    importarConfigBackup,
    registrarMensagemChat,
    listarMensagensChat,
    registrarExecucaoTarefa,
    listarExecucoesTarefas,
    limparHistorico,
    obterOnboarding,
    salvarOnboarding,
    obterResumoBanco,
    fechar
  };
}

export type BancoAyllu = ReturnType<typeof abrirBancoAyllu>;
