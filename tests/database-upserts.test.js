import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { sanitizarSegredosRecursivo } from '../build-ts/src/security/auth.js';
import { criarCofreSegredos } from '../build-ts/src/security/secretVault.js';

function fixture(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-upserts-'));
  const vault = criarCofreSegredos({ dataDir, masterKeyHex: randomBytes(32).toString('hex') });
  const banco = abrirBancoAyllu({ dataDir, vault });
  t.after(() => {
    banco.fechar();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  let agora = 1700000000000;
  t.mock.method(Date, 'now', () => agora);
  return { banco, db: banco.db, avancar: () => ++agora };
}

function linha(db, tabela, id, chave = 'id') {
  return db.prepare(`SELECT * FROM ${tabela} WHERE ${chave} = ?`).get(id);
}

function fila(db) {
  return db.prepare('SELECT * FROM sync_queue ORDER BY id').all();
}

test('atualiza somente as entidades alteradas, preserva UUID e criação e evita eventos de no-op', t => {
  const { banco, db, avancar } = fixture(t);
  const cfg = {
    porta: 4760,
    contas: [{ id: 'A', apiKey: 'chave-secreta-conta' }],
    projetos: [
      { id: 'alpha', lote: 0, nome: 'Alpha', equipes: [{ id: 'equipe-alpha', nome: 'Equipe', config: {} }],
        agentes: [{ id: 'alpha_ag', nome: 'Agente Alfa' }] },
      { id: 'beta', lote: 1, nome: 'Beta' }
    ],
    skills: [{ id: 'skill-1', titulo: 'Manual' }],
    orquestracao: { regrasRoteamento: [{ id: 'regra-1', sala: 'core', palavras: 'foo', regex: true }] },
    integracoes: { github: { token: 'segredo-github' } }
  };
  banco.salvarConfigCompleta(cfg);
  const antes = linha(db, 'projects', 'alpha');
  const agente = linha(db, 'agents', 'alpha_ag');
  const contas = linha(db, 'settings', 'contas', 'key');
  const integracao = linha(db, 'integrations', 'prov_github');
  const eventosIniciais = fila(db);
  assert.deepEqual(new Set(eventosIniciais.map(row => row.entity_type)), new Set([
    'settings', 'projects', 'teams', 'agents', 'skills', 'orchestration_rules', 'integrations'
  ]));
  assert.ok(eventosIniciais.every(row => row.operation === 'upsert' && row.synced_at === null));
  assert.doesNotMatch(JSON.stringify(eventosIniciais), /chave-secreta-conta|segredo-github/);

  avancar();
  banco.salvarConfigCompleta(structuredClone(cfg));
  assert.deepEqual(linha(db, 'projects', 'alpha'), antes);
  assert.deepEqual(linha(db, 'settings', 'contas', 'key'), contas);
  assert.deepEqual(linha(db, 'integrations', 'prov_github'), integracao);
  assert.deepEqual(fila(db), eventosIniciais);

  const atualizado = avancar();
  cfg.projetos[0].nome = 'Alpha revisado';
  cfg.projetos[0].createdAt = 1;
  cfg.projetos[0].agentes[0].nome = 'Agente revisado';
  banco.salvarConfigCompleta(cfg);
  const regravado = linha(db, 'projects', 'alpha');
  const agenteRegravado = linha(db, 'agents', 'alpha_ag');
  assert.deepEqual({ ...regravado }, { ...antes, nome: 'Alpha revisado', updated_at: atualizado });
  assert.deepEqual({ ...agenteRegravado }, { ...agente, nome: 'Agente revisado', updated_at: atualizado });
  const novosEventos = fila(db).slice(eventosIniciais.length);
  assert.deepEqual(novosEventos.map(row => [row.entity_uuid, row.operation]), [[antes.uuid, 'upsert'], [agente.uuid, 'upsert']]);
  assert.equal(JSON.parse(novosEventos[0].payload).created_at, antes.created_at);
});

test('soft-delete mantém os dados e permite trocar ou reutilizar lotes e reativar os mesmos IDs', t => {
  const { banco, db, avancar } = fixture(t);
  const alpha = { id: 'alpha', lote: 0, agentes: [{ id: 'alpha_ag' }] };
  const beta = { id: 'beta', lote: 1, agentes: [{ id: 'beta_ag' }] };
  banco.salvarConfigCompleta({ projetos: [alpha, beta] });
  const betaAntes = linha(db, 'projects', 'beta');
  const agenteAlpha = linha(db, 'agents', 'alpha_ag');
  banco.registrarMensagemChat({ projectId: 'beta', mensagem: 'Histórico preservado' });

  avancar();
  banco.salvarConfigCompleta({ projetos: [{ ...alpha, lote: 1 }, { ...beta, lote: 0 }] });
  assert.deepEqual(banco.carregarConfigCompleta().projetos.map(p => [p.id, p.lote]), [['beta', 0], ['alpha', 1]]);
  assert.equal(linha(db, 'projects', 'beta').uuid, betaAntes.uuid);

  const desde = fila(db).length;
  const removido = avancar();
  banco.salvarConfigCompleta({ projetos: [{ ...alpha, lote: 1, agentes: [] }, { id: 'gamma', lote: 0 }] });
  assert.deepEqual(banco.carregarConfigCompleta().projetos.map(p => [p.id, p.agentes.length]), [['gamma', 0], ['alpha', 0]]);
  assert.equal(banco.obterResumoBanco().tabelas.projects, 2);
  assert.equal(banco.obterResumoBanco().tabelas.agents, 0);
  assert.equal(linha(db, 'projects', 'beta').lote, 0);
  assert.equal(linha(db, 'projects', 'beta').deleted_at, removido);
  assert.equal(linha(db, 'agents', 'alpha_ag').deleted_at, removido);
  assert.equal(linha(db, 'agents', 'beta_ag').deleted_at, removido);
  assert.equal(linha(db, 'teams', 'team_beta').deleted_at, removido);
  assert.equal(banco.listarMensagensChat('beta')[0].msg, 'Histórico preservado');
  const exclusoes = fila(db).slice(desde).filter(row => row.operation === 'delete');
  assert.deepEqual(exclusoes.map(row => JSON.parse(row.payload).id).sort(), ['alpha_ag', 'beta', 'beta_ag', 'team_beta']);
  assert.ok(exclusoes.every(row => JSON.parse(row.payload).deleted_at === removido));

  const reativado = avancar();
  banco.salvarConfigCompleta({ projetos: [{ ...alpha, lote: 1 }, { ...beta, lote: 0 }] });
  const betaReativado = linha(db, 'projects', 'beta');
  assert.deepEqual({ ...betaReativado }, { ...betaAntes, lote: 0, updated_at: reativado });
  assert.deepEqual({ ...linha(db, 'agents', 'alpha_ag') }, { ...agenteAlpha, updated_at: reativado });
  assert.equal(linha(db, 'projects', 'gamma').deleted_at, reativado);
});

test('reverte configuração e fila caso uma inserção de mutação falhe', t => {
  const { banco, db, avancar } = fixture(t);
  const projeto = { id: 'alpha', nome: 'Antes', agentes: [{ id: 'alpha_ag' }] };
  banco.salvarConfigCompleta({ porta: 4760, projetos: [projeto] });
  const estado = banco.carregarConfigCompleta();
  const eventos = fila(db);
  db.exec(`
    CREATE TEMP TRIGGER falhar_fila BEFORE INSERT ON sync_queue
    WHEN NEW.entity_type = 'agents'
    BEGIN SELECT RAISE(ABORT, 'falha simulada na fila'); END;
  `);
  avancar();
  assert.throws(() => banco.salvarConfigCompleta({
    porta: 4800, projetos: [{ ...projeto, nome: 'Depois', agentes: [] }]
  }), /falha simulada na fila/);
  assert.deepEqual(banco.carregarConfigCompleta(), estado);
  assert.deepEqual(fila(db), eventos);
  assert.equal(linha(db, 'agents', 'alpha_ag').deleted_at, null);
});

test('restaura os segredos mascarados pelo ID, inclusive de entidades soft-deleted', t => {
  const { banco, db } = fixture(t);
  const cfg = {
    contas: [{ id: 'A', apiKey: 'segredo-conta' }],
    projetos: [{ id: 'alpha', agentes: [{ id: 'alpha_ag', apiKey: 'segredo-agente' }] }],
    integracoes: { github: { token: 'segredo-github' } },
    mcps: [{ id: 'mcp', env: { OPENAI_API_KEY: 'segredo-env', PORT: '8080' } }]
  };
  banco.salvarConfigCompleta(cfg);
  const snapshot = banco.carregarConfigCompleta();
  const exportado = JSON.parse(JSON.stringify(sanitizarSegredosRecursivo(snapshot)));
  assert.doesNotMatch(JSON.stringify(exportado), /segredo-(conta|agente|github|env)/);
  const uuidAgente = linha(db, 'agents', 'alpha_ag').uuid;
  banco.salvarConfigCompleta({ contas: cfg.contas, projetos: [] });
  assert.deepEqual(banco.carregarConfigCompleta().integracoes, {});
  const restaurado = banco.importarConfigBackup(exportado);
  assert.deepEqual(restaurado, snapshot);
  assert.equal(linha(db, 'agents', 'alpha_ag').uuid, uuidAgente);
  assert.doesNotMatch(JSON.stringify(fila(db)), /segredo-(conta|agente|github|env)/);

  const carteiraNova = banco.importarConfigBackup({ contas: [{ id: 'B', apiKey: '[REDACTED]' }] });
  assert.equal(carteiraNova.contas[0].apiKey, '');
});

test('aceita configurações legadas com projetos sem ID ou lote', t => {
  const { banco, db } = fixture(t);
  const restaurado = banco.importarConfigBackup({ projetos: [
    { id: 'projeto-legado', lote: 1 },
    { nome: 'Projeto sem ID', agentes: [{ nome: 'Agente sem ID' }] }
  ] });
  assert.deepEqual(restaurado.projetos.map(p => [p.id, p.lote]), [['projeto-legado', 1], ['proj-1', 2]]);
  assert.equal(restaurado.projetos[1].agentes[0].id, 'proj-1_agente-0');
  const eventos = fila(db);
  banco.salvarConfigCompleta(restaurado);
  assert.deepEqual(fila(db), eventos);
});
