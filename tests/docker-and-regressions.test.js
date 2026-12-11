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

  it('WebSocket separa Chat de Tarefa e transmite stdout, stderr e resposta antes do exit', { timeout: 12000 }, async t => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-chat-projeto-'));
    t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
    const continuar = path.join(tmpDir, 'continuar-chat');
    const script = path.join(tmpDir, 'cli-chat.cjs');
    fs.writeFileSync(script, `
      const fs = require('node:fs');
      process.stdin.resume();
      process.stdin.on('end', () => {
        if (process.argv.at(-1).endsWith('Falha de teste?')) {
          process.stderr.write('401 Unauthorized: autenticação expirada\\n');
          process.exitCode = 7;
          return;
        }
        process.stdout.write('Sou a ');
        process.stderr.write('CLI em execução\\n');
        const timer = setInterval(() => {
          if (!fs.existsSync(process.argv[2])) return;
          clearInterval(timer);
          process.stdout.write('IA do teste.');
        }, 20);
      });
    `);
    const ws = new WebSocket(
      `ws://127.0.0.1:${porta}`,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { headers: { Origin: `http://127.0.0.1:${porta}` } }
    );
    t.after(() => ws.terminate());
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    const eventos = [];
    ws.on('message', raw => eventos.push(JSON.parse(String(raw))));
    async function pedir(dados, aceita) {
      const desde = eventos.length;
      const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
      ws.send(JSON.stringify(dados));
      try {
        for await (const [raw] of mensagens) {
          const msg = JSON.parse(String(raw));
          if (aceita(msg)) return msg;
        }
      } catch (erro) {
        const ultimos = eventos.slice(desde).filter(msg => msg.t !== 'snap').map(msg => [msg.t, msg.tipo, msg.agente, msg.msg]);
        throw new Error(`Resposta inesperada para ${dados.t} (${dados.modo || ''} ${dados.texto || ''}): ${JSON.stringify(ultimos)}`, { cause: erro });
      }
    }
    const conta = { id: 'A', adapter: 'cli', nome: 'CLI de teste', comando: process.execPath, args: [script, continuar, 'argumento-privado'] };
    assert.equal((await pedir({ t: 'salvarContasIa', contas: [conta] }, msg => msg.t === 'contasIaAtualizadas')).ok, true);
    assert.equal(eventos.findLast(msg => msg.t === 'snap').configCompleta.orquestracao.revisaoPadrao, false);
    const { ok, projetoId, erro } = await pedir({
      t: 'criarProjetoLote', lote: 2, porte: 'sede', equipeInicial: 'estrutura', nome: 'Chat', pasta
    }, msg => msg.t === 'projetoCriado');
    assert.equal(ok, true, erro);
    await pedir({ t: 'definirRevisaoPadrao', valor: true }, msg =>
      msg.t === 'snap' && msg.configCompleta.orquestracao.revisaoPadrao === true);

    const pedido = { t: 'comando', projetoId, modo: 'auto', revisarPrompt: true, texto: 'qual seu modelo ?' };
    const resposta = 'Sou a IA do teste.';
    const agentesChamados = turno => turno.filter(msg => msg.t === 'execucaoIa' && msg.tipo === 'inicio').map(msg => msg.agente);
    const verificarRespostaUnica = turno => {
      assert.deepEqual(turno.filter(msg => msg.t === 'log' && msg.tipo === 'chat-resposta').map(msg => msg.msg), [resposta]);
      assert.ok(!turno.some(msg => msg.t === 'log' && msg.tipo !== 'chat-resposta' && msg.msg.includes(resposta)));
    };
    const inicio = eventos.length;
    const parcial = await pedir(pedido, msg => msg.t === 'execucaoIa' && msg.tipo === 'resposta');
    assert.equal(parcial.texto, 'Sou a ');
    assert.equal(parcial.agente, 'Diretor Geral');
    const execucao = msg => msg.t === 'execucaoIa' && msg.execucaoId === parcial.execucaoId;
    assert.equal(eventos.some(msg => execucao(msg) && msg.tipo === 'fim'), false);
    const fim = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
    try {
      fs.writeFileSync(continuar, '');
      for await (const [raw] of fim) {
        const msg = JSON.parse(String(raw));
        if (execucao(msg) && msg.tipo === 'fim') { assert.equal(msg.codigo, 0); break; }
      }
    } finally {
      await fim.return();
    }
    const turno = eventos.slice(inicio);
    assert.deepEqual(agentesChamados(turno), ['Diretor Geral']);
    assert.deepEqual(turno.filter(msg => execucao(msg) && msg.tipo === 'stdout').map(msg => msg.texto), ['Sou a ', 'IA do teste.']);
    const diagnostico = turno.findIndex(msg => execucao(msg) && msg.tipo === 'stderr' && msg.texto.includes('CLI em execução'));
    assert.ok(diagnostico >= 0 && diagnostico < turno.findIndex(msg => execucao(msg) && msg.tipo === 'fim'));
    assert.doesNotMatch(turno.find(msg => execucao(msg) && msg.tipo === 'comando').texto, /argumento-privado|qual seu modelo/);
    verificarRespostaUnica(turno);
    assert.equal(turno.some(msg => msg.t === 'revisar' || msg.t === 'passagem'), false);

    for (const dados of [
      { texto: 'qual modelo é voce ?', salaAlvo: 'core' },
      { texto: 'corrija o bug no arquivo X', modo: 'chat', salaAlvo: 'core', agenteAlvo: `${projetoId}_dev1` },
      { texto: 'qual seu modelo ?', modo: 'revisar' }
    ]) {
      const desde = eventos.length;
      await pedir({ ...pedido, ...dados }, msg => msg.t === 'execucaoIa' && msg.tipo === 'fim' && msg.estado === 'ok');
      const conversa = eventos.slice(desde);
      assert.deepEqual(agentesChamados(conversa), ['Diretor Geral']);
      verificarRespostaUnica(conversa);
      assert.ok(!conversa.some(msg => msg.t === 'revisar' || msg.t === 'passagem'));
    }

    const entregue = msg => msg.t === 'log' && msg.tipo === 'ok' && msg.msg.startsWith('Entregue ao Diretor');
    for (const [dados, agenteExecucao] of [
      [{ modo: 'tarefa', texto: 'qual seu modelo ?', revisarPrompt: false }, 'Dev Alfa'],
      [{ modo: 'tarefa', texto: 'prepare a entrega', revisarPrompt: true }, 'Maestro de PRs'],
      [{ modo: 'auto', texto: 'corrija o bug no arquivo X', revisarPrompt: true, salaAlvo: 'core' }, 'Dev Alfa'],
      [{ modo: 'auto', texto: 'rode os testes', revisarPrompt: false }, 'Dev Alfa']
    ]) {
      const desde = eventos.length;
      const resultado = dados.revisarPrompt
        ? await pedir({ ...pedido, ...dados }, msg => msg.t === 'revisar')
        : await pedir({ ...pedido, ...dados }, entregue);
      if (dados.revisarPrompt) {
        assert.deepEqual(agentesChamados(eventos.slice(desde)), ['Arquiteto de Prompt']);
        await pedir({ t: 'aprovar', id: resultado.id, prompt: resultado.prompt }, entregue);
      } else {
        assert.ok(!eventos.slice(desde).some(msg => msg.t === 'revisar'));
      }
      const tarefa = eventos.slice(desde);
      assert.deepEqual(agentesChamados(tarefa), [
        ...(dados.revisarPrompt ? ['Arquiteto de Prompt'] : []), agenteExecucao, 'Verificador QA'
      ], dados.texto);
      verificarRespostaUnica(tarefa);
      assert.match(tarefa.find(entregue).msg, /^Entregue ao Diretor · Concluído em \d+s$/);
    }

    const falha = await pedir({ ...pedido, texto: 'Falha de teste?' }, msg => msg.t === 'log' && msg.tipo === 'chat-erro');
    assert.match(falha.msg, /código 7.*\nstderr\n.*401 Unauthorized: autenticação expirada/);
    assert.equal(eventos.find(msg => msg.execucaoId === falha.execucaoId && msg.tipo === 'fim').texto, falha.msg);
    assert.ok(eventos.some(msg => msg.execucaoId === falha.execucaoId && msg.tipo === 'stderr'));
    assert.doesNotMatch(falha.msg, /indisponível/i);
    await pedir({ t: 'salvarContasIa', contas: [{ ...conta, comando: 'ayllu-cli-inexistente-teste' }] }, msg => msg.t === 'contasIaAtualizadas');
    const ausente = await pedir(pedido, msg => msg.t === 'log' && msg.tipo === 'chat-erro');
    assert.match(ausente.msg, /ayllu-cli-inexistente-teste.*ENOENT/);
  });
});
