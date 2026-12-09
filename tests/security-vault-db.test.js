import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  PREFIXO_CIFRADO,
  MARCADOR_REDACTED,
  criarCofreSegredos,
  ehValorEncriptado
} from '../build-ts/src/security/secretVault.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';

describe('Cofre AES-256-GCM e Persistencia SQLite WAL (secretVault + database.ts)', () => {
  let tmpDir;
  let vaultKeyHex;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-vault-'));
    vaultKeyHex = crypto.randomBytes(32).toString('hex');
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ativa PRAGMA journal_mode = wal e grava segredos cifrados como enc:v1:... no ayllu.db', () => {
    const segredoApi = 'sk-live-secret-vault-123456';
    const tokenGithub = 'ghp_vault_token_987654';
    const vault = criarCofreSegredos({ dataDir: tmpDir, masterKeyHex: vaultKeyHex });
    const db = abrirBancoAyllu({ dataDir: tmpDir, vault });

    try {
      const resumo = db.obterResumoBanco();
      assert.equal(String(resumo.journalMode).toLowerCase(), 'wal');

      db.salvarConfigCompleta({
        porta: 4760,
        contas: [
          { id: 'A', nome: 'OpenAI', adapter: 'openai', modelo: 'gpt-4o-mini', apiKey: segredoApi }
        ],
        integracoes: {
          github: { metodo: 'token', token: tokenGithub, host: 'github.com', email: '', org: '', usuario: 'tester' }
        },
        projetos: [],
        skills: [],
        mcps: []
      });

      // Auditoria SQL bruta diretamente no arquivo ayllu.db
      const raw = new DatabaseSync(db.dbPath);
      try {
        const mode = raw.prepare('PRAGMA journal_mode').get();
        assert.equal(String(mode.journal_mode).toLowerCase(), 'wal');

        const rowContas = raw.prepare("SELECT value_json FROM settings WHERE key = 'contas'").get();
        assert.ok(rowContas && rowContas.value_json);
        assert.ok(!rowContas.value_json.includes(segredoApi), 'apiKey nunca pode estar em texto puro no SQLite');
        const contasRaw = JSON.parse(rowContas.value_json);
        assert.equal(ehValorEncriptado(contasRaw[0].apiKey), true);
        assert.ok(contasRaw[0].apiKey.startsWith(PREFIXO_CIFRADO));

        const rowInteg = raw.prepare("SELECT config_json FROM integrations WHERE id = 'prov_github'").get();
        assert.ok(rowInteg && rowInteg.config_json);
        assert.ok(!rowInteg.config_json.includes(tokenGithub), 'token de integracao nunca pode estar em texto puro');
        const integRaw = JSON.parse(rowInteg.config_json);
        assert.equal(ehValorEncriptado(integRaw.token), true);
      } finally {
        raw.close();
      }

      // Recarga via camada de banco devolve o valor decifrado em memoria
      const carregado = db.carregarConfigCompleta();
      assert.equal(carregado.contas[0].apiKey, segredoApi);
      assert.equal(carregado.integracoes.github.token, tokenGithub);
    } finally {
      db.fechar();
    }
  });

  it('migra automaticamente segredos legados em texto puro para enc:v1:... ao carregar', () => {
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-legacy-'));
    const legacySecret = 'sk-legacy-plaintext-777888';
    try {
      const vault = criarCofreSegredos({ dataDir: legacyDir, masterKeyHex: vaultKeyHex });
      const db1 = abrirBancoAyllu({ dataDir: legacyDir, vault });
      const dbPath = db1.dbPath;
      db1.fechar();

      // Simula linha legada em texto puro direto no SQLite
      const raw = new DatabaseSync(dbPath);
      raw.prepare("INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES ('contas', ?, ?)").run(
        JSON.stringify([{ id: 'A', nome: 'Legado', adapter: 'openai', apiKey: legacySecret }]),
        new Date().toISOString()
      );
      raw.close();

      // Reabre e carrega: deve migrar automaticamente para enc:v1:...
      const db2 = abrirBancoAyllu({ dataDir: legacyDir, vault });
      try {
        const cfg = db2.carregarConfigCompleta();
        assert.equal(cfg.contas[0].apiKey, legacySecret);

        const rawCheck = new DatabaseSync(dbPath);
        try {
          const row = rawCheck.prepare("SELECT value_json FROM settings WHERE key = 'contas'").get();
          assert.ok(!row.value_json.includes(legacySecret), 'Linha legada deve ter sido recifrada no SQLite');
          const parsed = JSON.parse(row.value_json);
          assert.equal(ehValorEncriptado(parsed[0].apiKey), true);
        } finally {
          rawCheck.close();
        }
      } finally {
        db2.fechar();
      }
    } finally {
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }
  });

  it('preserva segredos existentes ao importar backup com [REDACTED]', () => {
    const vault = criarCofreSegredos({ dataDir: tmpDir, masterKeyHex: vaultKeyHex });
    const atual = {
      contas: [
        { id: 'A', nome: 'OpenAI', adapter: 'openai', apiKey: 'sk-segredo-original-42' }
      ],
      integracoes: {
        linear: { token: 'lin_api_original_99' }
      }
    };
    const importado = {
      contas: [
        { id: 'A', nome: 'OpenAI Renomeado', adapter: 'openai', apiKey: MARCADOR_REDACTED }
      ],
      integracoes: {
        linear: { token: MARCADOR_REDACTED }
      }
    };

    const mesclado = vault.mesclarRedacted(importado, atual);
    assert.equal(mesclado.contas[0].nome, 'OpenAI Renomeado');
    assert.equal(mesclado.contas[0].apiKey, 'sk-segredo-original-42');
    assert.equal(mesclado.integracoes.linear.token, 'lin_api_original_99');
  });
});
