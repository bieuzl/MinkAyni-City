import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { on, once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import {
  HEADER_TOKEN_AYLLU,
  WS_SUBPROTOCOL_APP,
  WS_SUBPROTOCOL_TOKEN_PREFIX,
  gerarTokenSessao
} from '../build-ts/src/security/auth.js';
import {
  backupImportBodySchema,
  dockerContainersQuerySchema,
  dockerGerarComposeBodySchema,
  dockerLogsQuerySchema,
  dockerProjetoBodySchema,
  salvarContasIaPayloadSchema
} from '../build-ts/src/security/validators.js';

function encontrarPortaLivre() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const porta = s.address().port;
      s.close(() => resolve(porta));
    });
  });
}

function getJson({ port, reqPath, token }) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: 'GET',
      path: reqPath,
      headers: {
        Host: `127.0.0.1:${port}`,
        [HEADER_TOKEN_AYLLU]: token
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(data) }));
    });
    req.once('error', reject);
    req.end();
  });
}

describe('Schemas Zod, Docker execDocker e Regressao do Hotfix P0 (salvarContasIa)', () => {
  let tmpDir;
  let porta;
  let sessionToken;
  let serverMod;
  let pastaDocker;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-reg-'));
    pastaDocker = path.join(tmpDir, 'docker-fixture');
    fs.mkdirSync(pastaDocker);
    fs.writeFileSync(path.join(tmpDir, 'config.json'), JSON.stringify({
      ambiente: { extraPathCli: pastaDocker }
    }));
    porta = await encontrarPortaLivre();
    sessionToken = gerarTokenSessao();
    process.env.AYLLU_DATA_DIR = tmpDir;
    process.env.AYLLU_ELECTRON_IMPORT = '1';
    process.env.AYLLU_VAULT_KEY = crypto.randomBytes(32).toString('hex');
    process.env.AYLLU_HOST = '127.0.0.1';

    serverMod = await import('../server.js');
    await serverMod.iniciarServidorAyllu(porta, { sessionToken });
  });

  after(async () => {
    if (serverMod?.encerrarServidorAyllu) {
      await serverMod.encerrarServidorAyllu();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('schemas Zod rejeitam payloads invalidos e aceitam payloads conformes', () => {
    assert.equal(dockerProjetoBodySchema.safeParse({ projetoId: '../etc' }).success, false);
    assert.equal(dockerProjetoBodySchema.safeParse({ projetoId: 'proj_1', extra: true }).success, false);
    assert.equal(dockerProjetoBodySchema.safeParse({ projetoId: 'proj_1' }).success, true);

    assert.equal(dockerContainersQuerySchema.safeParse({ projetoId: 'bad;rm' }).success, false);
    assert.equal(dockerContainersQuerySchema.safeParse({ projetoId: 'proj-1' }).success, true);

    assert.equal(dockerLogsQuerySchema.safeParse({ projetoId: 'proj-1', tail: 9999 }).success, false);
    assert.equal(dockerLogsQuerySchema.safeParse({ projetoId: 'proj-1', service: '$(whoami)' }).success, false);
    assert.equal(dockerLogsQuerySchema.safeParse({ projetoId: 'proj-1', tail: '80', service: 'postgres' }).success, true);

    assert.equal(dockerGerarComposeBodySchema.safeParse({ projetoId: 'proj-1', preset: 'mysql' }).success, false);
    assert.equal(dockerGerarComposeBodySchema.safeParse({ projetoId: 'proj-1', preset: 'postgres-redis' }).success, true);

    assert.equal(backupImportBodySchema.safeParse({
      ok: true,
      versao: 'v2.0.0',
      segredosMascarados: true,
      config: { contas: [] }
    }).success, true);

    assert.equal(salvarContasIaPayloadSchema.safeParse({ contas: 'nao-e-array' }).success, false);
    assert.equal(salvarContasIaPayloadSchema.safeParse({ contas: [{ id: 'A', adapter: 'cli' }] }).success, true);
  });

  it('GET /api/docker/status passa o PATH configurado aos processos de Docker e Compose', async t => {
    const nomeVariavelNode = 'AYLLU_TEST_DOCKER_NODE';
    const valorAnterior = process.env[nomeVariavelNode];
    process.env[nomeVariavelNode] = process.execPath;
    t.after(() => {
      if (valorAnterior === undefined) delete process.env[nomeVariavelNode];
      else process.env[nomeVariavelNode] = valorAnterior;
    });
    assert.ok(!String(process.env.PATH).split(path.delimiter).includes(pastaDocker));

    fs.writeFileSync(path.join(pastaDocker, 'docker-fixture.cjs'), `
      const fs = require('node:fs');
      const path = require('node:path');
      const comando = process.argv[2];
      if (comando !== 'info' && comando !== 'compose') process.exit(1);
      fs.writeFileSync(path.join(__dirname, comando + '.path'), process.env.PATH || '');
      console.log(comando === 'info'
        ? JSON.stringify({ ServerVersion: '26.0.0-fixture', ContainersRunning: 2 })
        : '2.0.0-fixture');
    `);
    const windows = process.platform === 'win32';
    const executavel = path.join(pastaDocker, windows ? 'docker.cmd' : 'docker');
    fs.writeFileSync(executavel, windows
      ? '@"%AYLLU_TEST_DOCKER_NODE%" "%~dp0docker-fixture.cjs" %*\r\n'
      : '#!/bin/sh\nexec "$AYLLU_TEST_DOCKER_NODE" "${0%/*}/docker-fixture.cjs" "$@"\n',
    { mode: 0o755 });

    const res = await getJson({ port: porta, reqPath: '/api/docker/status', token: sessionToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.binario, executavel);
    assert.equal(res.json.instalado, true);
    assert.equal(res.json.rodando, true);
    assert.equal(res.json.versaoDocker, '26.0.0-fixture');
    assert.equal(res.json.versaoCompose, '2.0.0-fixture');
    assert.equal(res.json.containersAtivos, 2);
    for (const comando of ['info', 'compose']) {
      const pathRecebido = fs.readFileSync(path.join(pastaDocker, comando + '.path'), 'utf8');
      assert.equal(pathRecebido.split(path.delimiter)[0], pastaDocker);
    }
  });

  it('Regressao Hotfix P0: salvarContasIa rejeita git/motores de sistema e persiste CLI de IA sem corromper autoSalvarConfig', async () => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );

    const resposta = await new Promise((resolve, reject) => {
      const tmr = setTimeout(() => reject(new Error('Timeout aguardando contasIaAtualizadas')), 5000);
      ws.once('error', err => { clearTimeout(tmr); reject(err); });
      ws.once('open', () => {
        ws.send(JSON.stringify({
          t: 'salvarContasIa',
          agentePadrao: 'claude',
          contas: [
            { id: 'G', cliId: 'git', nome: 'Git', adapter: 'cli', comando: 'git', args: [] },
            { id: 'N', cliId: 'node', nome: 'Node.js', adapter: 'cli', comando: 'node', args: [] },
            { id: 'A', cliId: 'claude', nome: 'Claude Code', adapter: 'cli', comando: 'claude', args: ['-p'] }
          ]
        }));
      });
      ws.on('message', raw => {
        const msg = JSON.parse(String(raw));
        if (msg.t === 'contasIaAtualizadas') {
          clearTimeout(tmr);
          resolve(msg);
        }
      });
    });
    ws.close();

    assert.equal(resposta.ok, true);
    assert.equal(resposta.total, 1, 'Apenas Claude Code deve ser salvo; git e node devem ser filtrados');

    const exp = await getJson({ port: porta, reqPath: '/api/backup/export', token: sessionToken });
    assert.equal(exp.status, 200);
    assert.equal(exp.json.config.contas.length, 1);
    assert.equal(exp.json.config.contas[0].cliId, 'claude');
    assert.equal(exp.json.config.ambiente.autoSalvarConfig, true, 'autoSalvarConfig deve permanecer true');
  });

  it('WebSocket preserva a busca por artefatos e as barreiras de notas e terminal', async t => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-projeto-'));
    t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );
    t.after(() => ws.terminate());
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });

    async function pedir(dados, aceita) {
      const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
      ws.send(JSON.stringify(dados));
      for await (const [raw] of mensagens) {
        const msg = JSON.parse(String(raw));
        if (aceita(msg)) return msg;
      }
    }

    const projeto = await pedir({ t: 'criarProjetoLote', nome: 'Projeto teste', pasta }, msg => msg.t === 'projetoCriado');
    assert.equal(projeto.ok, true);
    const { projetoId } = projeto;
    fs.writeFileSync(path.join(pasta, '.ayllu', 'artefatos', 'entrega.md'), 'Entrega pesquisável');
    const busca = await pedir({ t: 'buscarSessoes', termo: 'pesquisável' }, msg => msg.t === 'resultadoBuscaSessoes');
    assert.ok(busca.itens.some(item => item.projetoId === projetoId && item.titulo === 'entrega.md'));

    const nota = await pedir({
      t: 'salvarNotaMd', projetoId, caminho: '../fora-do-projeto.md', conteudo: 'Bloqueado', tabId: 'aba-teste'
    }, msg => msg.t === 'notaMdSalva');
    assert.equal(nota.tabId, 'aba-teste');
    assert.equal(nota.ok, false);
    assert.match(nota.erro, /fora do diretorio autorizado/);

    const terminal = await pedir({
      t: 'executarTerminal', projetoId: 'inexistente', comando: 'echo teste', sessaoId: 'terminal-teste'
    }, msg => msg.t === 'terminalSaida' && msg.tipo === 'done');
    assert.deepEqual(terminal, { t: 'terminalSaida', sessaoId: 'terminal-teste', tipo: 'done', codigo: 1 });
  });
});
