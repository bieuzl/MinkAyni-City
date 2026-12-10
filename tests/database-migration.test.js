import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';

const sqlV1 = fs.readFileSync(new URL('./fixtures/database-v1.sql', import.meta.url), 'utf8');
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const criacao = 1700000000000;
const atualizacao = criacao + 1000;

function criarPasta(t) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-migracao-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

function criarBancoV1(caminho, cofre) {
  const conn = new DatabaseSync(caminho);
  try {
    conn.exec(sqlV1);
    conn.exec(`
      INSERT INTO projects (id, lote, nome, pasta, created_at, updated_at)
        VALUES ('projeto-v1', 3, 'Projeto V1', '', ${criacao}, ${atualizacao});
      INSERT INTO teams (id, project_id, nome, config_json, updated_at)
        VALUES ('equipe-v1', 'projeto-v1', 'Equipe V1', '{"legado":true}', ${atualizacao});
      INSERT INTO agents (id, project_id, nome, updated_at)
        VALUES ('agente-v1', 'projeto-v1', 'Agente V1', ${atualizacao});
      INSERT INTO chat_messages (id, project_id, autor, mensagem, created_at) VALUES
        (21, 'projeto-v1', 'Você', 'Primeira mensagem', ${criacao}),
        (24, 'projeto-v1', 'Sistema', 'Segunda mensagem', ${atualizacao});
      INSERT INTO tasks_runs (id, project_id, prompt, status, arquivos_json, created_at, finished_at) VALUES
        ('tarefa-v1', 'projeto-v1', 'Tarefa encerrada', 'completed', '["entrega.md"]', ${criacao}, ${atualizacao}),
        ('tarefa-ativa-v1', 'projeto-v1', 'Tarefa em andamento', 'running', '[]', ${atualizacao}, NULL);
      INSERT INTO skills (id, titulo, updated_at) VALUES ('skill-v1', 'Skill V1', '2023-11-14T22:13:21.000Z');
      INSERT INTO orchestration_rules (id, sala, keywords_json, regex, updated_at)
        VALUES ('regra-v1', 'core', '["legado"]', 1, ${atualizacao});
    `);
    const contas = cofre.cifrarObjetoConfig([{ id: 'A', apiKey: 'chave-teste-v1' }]).valor;
    const integracao = cofre.cifrarObjetoConfig({ token: 'token-teste-v1' }).valor;
    conn.prepare("INSERT INTO settings VALUES ('contas', ?, ?)").run(JSON.stringify(contas), atualizacao);
    conn.prepare("INSERT INTO integrations VALUES ('prov_github', 'provider', 'github', 'conectado', 1, ?, ?)")
      .run(JSON.stringify(integracao), atualizacao);

    const datas = {
      settings: [[atualizacao, atualizacao]],
      projects: [[criacao, atualizacao]],
      teams: [[atualizacao, atualizacao]],
      agents: [[atualizacao, atualizacao]],
      chat_messages: [[criacao, criacao], [atualizacao, atualizacao]],
      tasks_runs: [[criacao, atualizacao], [atualizacao, atualizacao]],
      skills: [[atualizacao, '2023-11-14T22:13:21.000Z']],
      orchestration_rules: [[atualizacao, atualizacao]],
      integrations: [[atualizacao, atualizacao]]
    };
    return Object.entries(datas).map(([tabela, timestamps]) => ({
      tabela, timestamps, rows: conn.prepare(`SELECT * FROM ${tabela} ORDER BY rowid`).all()
    }));
  } finally { conn.close(); }
}

test('o servidor migra uma cópia SQLite v1 preservando IDs, histórico e dados cifrados', async t => {
  const raiz = criarPasta(t);
  const dataDir = path.join(raiz, 'copia');
  fs.mkdirSync(dataDir);
  const masterKeyHex = crypto.randomBytes(32).toString('hex');
  const vault = criarCofreSegredos({ dataDir, masterKeyHex });
  const original = path.join(raiz, 'original-v1.db');
  const antes = criarBancoV1(original, vault);
  const copia = path.join(dataDir, 'ayllu.db');
  fs.copyFileSync(original, copia);

  const env = { AYLLU_DATA_DIR: dataDir, AYLLU_ELECTRON_IMPORT: '1', AYLLU_VAULT_KEY: masterKeyHex };
  const anterior = Object.fromEntries(Object.keys(env).map(chave => [chave, process.env[chave]]));
  let servidor;
  try {
    Object.assign(process.env, env);
    servidor = await import('../server.js');
  } finally {
    for (const [chave, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[chave];
      else process.env[chave] = valor;
    }
    await servidor?.encerrarServidorAyllu();
  }

  const consultaUuid = "SELECT uuid FROM projects WHERE id = 'projeto-v1'";
  const originalMigrado = new DatabaseSync(copia);
  const uuidAntesDeReabrir = originalMigrado.prepare(consultaUuid).get().uuid;
  originalMigrado.close();

  const banco = abrirBancoAyllu({ dataDir, vault });
  try {
    const { db } = banco;
    assert.equal(banco.obterResumoBanco().schemaVersion, 4);
    assert.deepEqual(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(r => r.version), [1, 2, 3, 4]);
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    const uuids = new Set();
    for (const { tabela, rows, timestamps } of antes) {
      const migrado = db.prepare(`SELECT * FROM ${tabela} ORDER BY rowid`).all();
      assert.equal(migrado.length, rows.length, tabela);
      for (const [indice, row] of migrado.entries()) {
        for (const [campo, valor] of Object.entries(rows[indice])) assert.equal(row[campo], valor, `${tabela}.${campo}`);
        assert.match(row.uuid, UUID_V4);
        assert.ok(!uuids.has(row.uuid), tabela);
        uuids.add(row.uuid);
        assert.deepEqual([row.created_at, row.updated_at], timestamps[indice], tabela);
        assert.equal(row.deleted_at, null, tabela);
      }
    }

    const config = banco.carregarConfigCompleta();
    assert.equal(config.contas[0].apiKey, 'chave-teste-v1');
    assert.equal(config.integracoes.github.token, 'token-teste-v1');
    assert.equal(banco.listarMensagensChat('projeto-v1')[0].msg, 'Primeira mensagem');
    assert.deepEqual(banco.listarExecucoesTarefas().find(run => run.id === 'tarefa-v1').arquivos, ['entrega.md']);
    assert.equal(banco.obterResumoBanco().tabelas.sync_queue, 0);
    const projetoUuid = db.prepare(consultaUuid).get().uuid;
    assert.equal(projetoUuid, uuidAntesDeReabrir);
    const fila = db.prepare(`
      INSERT INTO sync_queue (entity_type, entity_uuid, operation, payload)
      VALUES ('projects', ?, 'upsert', '{}')
      RETURNING *
    `).get(projetoUuid);
    assert.equal(fila.entity_uuid, projetoUuid);
    assert.ok(fila.created_at >= atualizacao);
    assert.equal(fila.synced_at, null);

    banco.registrarMensagemChat({ projectId: 'projeto-v1', mensagem: 'Depois da migração' });
    const nova = db.prepare('SELECT id, uuid, created_at, updated_at FROM chat_messages ORDER BY id DESC LIMIT 1').get();
    assert.equal(nova.id, 25);
    assert.match(nova.uuid, UUID_V4);
    assert.equal(nova.updated_at, nova.created_at);
    banco.registrarExecucaoTarefa({ id: 'tarefa-ativa-v1', status: 'completed', createdAt: atualizacao, finishedAt: atualizacao + 1000 });
    assert.equal(db.prepare("SELECT updated_at FROM tasks_runs WHERE id = 'tarefa-ativa-v1'").get().updated_at, atualizacao + 1000);
  } finally { banco.fechar(); }
});

test('reverte todas as mudanças se a migração v2 falhar', t => {
  const dataDir = criarPasta(t);
  const vault = criarCofreSegredos({ dataDir, masterKeyHex: crypto.randomBytes(32).toString('hex') });
  const caminho = path.join(dataDir, 'ayllu.db');
  criarBancoV1(caminho, vault);
  const conn = new DatabaseSync(caminho);
  try {
    conn.exec('CREATE TABLE sync_queue (id INTEGER)');
    assert.throws(() => abrirBancoAyllu({ dataDir, vault }), /sync_queue/);
    assert.equal(conn.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v, 1);
    assert.equal(conn.prepare("SELECT name FROM pragma_table_info('projects') WHERE name = 'uuid'").get(), undefined);
    assert.equal(conn.prepare('SELECT id FROM projects').get().id, 'projeto-v1');
  } finally { conn.close(); }
});

test('valida o backup JSON antes de gravá-lo e aceita o formato com envelope', t => {
  const dataDir = criarPasta(t);
  const vault = criarCofreSegredos({ dataDir, masterKeyHex: crypto.randomBytes(32).toString('hex') });
  const legacyConfigPath = path.join(dataDir, 'config.json');
  fs.writeFileSync(legacyConfigPath, JSON.stringify({ config: { projetos: [{ agentes: [null] }] } }));
  let banco = abrirBancoAyllu({ dataDir, legacyConfigPath, vault });
  try {
    assert.equal(banco.migradoDeJson, false);
    assert.equal(banco.obterResumoBanco().tabelas.projects, 0);
  } finally { banco.fechar(); }

  fs.writeFileSync(legacyConfigPath, JSON.stringify({
    versao: 'v2.0.1', config: { projetos: [{ id: 'backup', lote: 1, agentes: [{ id: 'agente' }] }] }
  }));
  banco = abrirBancoAyllu({ dataDir, legacyConfigPath, vault });
  try {
    assert.equal(banco.migradoDeJson, true);
    assert.equal(banco.carregarConfigCompleta().projetos[0].id, 'backup');
    assert.throws(() => banco.salvarConfigCompleta({ projetos: [{ agentes: [null] }] }));
    assert.equal(banco.obterResumoBanco().tabelas.projects, 1);
  } finally { banco.fechar(); }
});
