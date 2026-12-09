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
import packageInfo from '../package.json' with { type: 'json' };
import { consultarAtualizacoes } from '../build-ts/src/updates.js';
import {
  HEADER_TOKEN_AYLLU,
  WS_SUBPROTOCOL_APP,
  WS_SUBPROTOCOL_TOKEN_PREFIX,
  compararTokenSeguro,
  gerarTokenSessao,
  montarHeaderCsp,
  sanitizarSegredosRecursivo,
  validarHostHttp,
  validarOriginHttp
} from '../build-ts/src/security/auth.js';

const releaseUrl = 'https://github.com/bieuzl/ayllu/releases/tag/v2.0.1';
const publishedAt = '2026-12-08T12:00:00Z';

function respostaRelease(tag = 'v2.0.1', url = releaseUrl) {
  return Response.json({ tag_name: tag, html_url: url, published_at: publishedAt });
}

describe('Serviço de atualizações', () => {
  it('compara versões, pré-releases e metadados segundo SemVer', async t => {
    const casos = [
      ['2.0.0', 'v2.0.1', true],
      ['2.9.0', 'v2.10.0', true],
      ['2.0.1', 'v2.0.0', false],
      ['2.0.1', 'v2.0.1', false],
      ['2.0.1-rc.2', 'v2.0.1-rc.10', true],
      ['2.0.1-rc.1', 'v2.0.1', true],
      ['2.0.1', 'v2.0.1-rc.1', false],
      ['2.0.1+local', 'v2.0.1+github', false]
    ];
    const fetchMock = t.mock.method(globalThis, 'fetch');
    for (const [currentVersion, tag, updateAvailable] of casos) {
      fetchMock.mock.mockImplementation(async () => respostaRelease(tag));
      assert.deepEqual(await consultarAtualizacoes(currentVersion), {
        status: 200,
        payload: { currentVersion, latestVersion: tag.slice(1), updateAvailable, releaseUrl, publishedAt }
      });
    }
  });

  it('rejeita tags inválidas e links fora das releases do repositório', async t => {
    const fetchMock = t.mock.method(globalThis, 'fetch');
    for (const [tag, url] of [
      ['v2', releaseUrl],
      ['v2.0.1', 'https://github.com/outro/ayllu/releases/tag/v2.0.1'],
      ['v2.0.1', 'https://github.com/bieuzl/ayllu/releases-falsas/tag/v2.0.1'],
      ['v2.0.1', 'https://github.com/bieuzl/ayllu/releases/../../outro']
    ]) {
      fetchMock.mock.mockImplementation(async () => respostaRelease(tag, url));
      assert.equal((await consultarAtualizacoes('2.0.0')).status, 502);
    }
  });

  it('trata a expiração da consulta após o limite de cinco segundos', async t => {
    const reason = new DOMException('Timeout', 'TimeoutError');
    t.mock.method(AbortSignal, 'timeout', ms => {
      assert.equal(ms, 5000);
      return AbortSignal.abort(reason);
    });
    const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
      signal.throwIfAborted();
    });
    const resultado = await consultarAtualizacoes('2.0.0');
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.equal(resultado.status, 504);
    assert.match(resultado.payload.erro, /demorou para responder/);
  });
});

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

function requisicaoHttpRaw({ port, method = 'GET', path: reqPath = '/', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body: data, json });
      });
    });
    req.once('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function conectarWs(url, protocols, headers = {}) {
  return new Promise(resolve => {
    const ws = new WebSocket(url, protocols, { headers });
    let resolvido = false;
    const finalizar = res => {
      if (resolvido) return;
      resolvido = true;
      resolve(res);
    };
    ws.once('open', () => finalizar({ ok: true, ws }));
    ws.once('unexpected-response', (_req, res) => {
      ws.terminate();
      finalizar({ ok: false, status: res.statusCode });
    });
    ws.once('error', err => {
      finalizar({ ok: false, error: err.message });
    });
  });
}

describe('Seguranca HTTP, WebSocket e CSP (auth.ts + server.js)', () => {
  let tmpDir;
  let porta;
  let sessionToken;
  let serverMod;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-auth-'));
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

  it('valida helpers unitarios de auth.ts (token timing-safe, Host, Origin, CSP e sanitizacao)', () => {
    assert.equal(compararTokenSeguro(sessionToken, sessionToken), true);
    assert.equal(compararTokenSeguro('token-invalido', sessionToken), false);
    assert.equal(compararTokenSeguro('', sessionToken), false);

    assert.equal(validarHostHttp(`127.0.0.1:${porta}`, porta, '127.0.0.1'), true);
    assert.equal(validarHostHttp(`localhost:${porta}`, porta, '127.0.0.1'), true);
    assert.equal(validarHostHttp(`evil.com:${porta}`, porta, '127.0.0.1'), false);

    assert.equal(validarOriginHttp(`http://127.0.0.1:${porta}`, porta, '127.0.0.1'), true);
    assert.equal(validarOriginHttp('https://evil.example', porta, '127.0.0.1'), false);

    const csp = montarHeaderCsp(porta);
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(!csp.includes("'unsafe-eval'"));
    assert.ok(csp.includes("object-src 'none'"));

    const masked = sanitizarSegredosRecursivo({
      contas: [{ id: 'A', apiKey: 'sk-super-secret-123', nome: 'OpenAI' }],
      integracoes: { github: { token: 'ghp_secret_abc' } }
    });
    assert.equal(masked.contas[0].apiKey, '[REDACTED]');
    assert.equal(masked.contas[0].nome, 'OpenAI');
    assert.equal(masked.integracoes.github.token, '[REDACTED]');
  });

  it('GET /api/health responde 200 exclusivamente com { ok: true } sem exigir token', async () => {
    const res = await requisicaoHttpRaw({
      port: porta,
      path: '/api/health',
      headers: { Host: `127.0.0.1:${porta}` }
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: true });
  });

  it('retorna 401 sem token nas rotas privadas de API', async () => {
    const r1 = await requisicaoHttpRaw({
      port: porta,
      path: '/api/db/info',
      headers: { Host: `127.0.0.1:${porta}` }
    });
    assert.equal(r1.status, 401);

    const r2 = await requisicaoHttpRaw({
      port: porta,
      path: '/api/backup/export',
      headers: { Host: `127.0.0.1:${porta}` }
    });
    assert.equal(r2.status, 401);
  });

  it('autentica a consulta antes de buscar a última release no GitHub', async t => {
    const urlAtual = `https://github.com/bieuzl/ayllu/releases/tag/v${packageInfo.version}`;
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => respostaRelease(`v${packageInfo.version}`, urlAtual));
    const headers = { Host: `127.0.0.1:${porta}` };
    const req = { port: porta, path: '/api/updates/check', headers };
    assert.equal((await requisicaoHttpRaw(req)).status, 401);
    assert.equal(fetchMock.mock.callCount(), 0);

    headers[HEADER_TOKEN_AYLLU] = sessionToken;
    const res = await requisicaoHttpRaw(req);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, {
      currentVersion: packageInfo.version,
      latestVersion: packageInfo.version,
      updateAvailable: false,
      releaseUrl: urlAtual,
      publishedAt
    });
    assert.equal(fetchMock.mock.callCount(), 1);
    const [url, options] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, 'https://api.github.com/repos/bieuzl/ayllu/releases/latest');
    assert.equal(options.headers['User-Agent'], 'Ayllu');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
  });

  it('mantém o servidor disponível após limite do GitHub, falha de rede ou JSON inválido', async t => {
    const fetchMock = t.mock.method(globalThis, 'fetch');
    const req = {
      port: porta,
      path: '/api/updates/check',
      headers: { Host: `127.0.0.1:${porta}`, [HEADER_TOKEN_AYLLU]: sessionToken }
    };
    for (const status of [403, 429]) {
      fetchMock.mock.mockImplementation(async () => new Response(null, { status }));
      const limitada = await requisicaoHttpRaw(req);
      assert.equal(limitada.status, 503);
      assert.match(limitada.json.erro, /limitou a consulta/);
    }

    fetchMock.mock.mockImplementation(async () => { throw new TypeError('fetch failed'); });
    const offline = await requisicaoHttpRaw(req);
    assert.equal(offline.status, 503);
    assert.match(offline.json.erro, /Verifique a conexão/);

    fetchMock.mock.mockImplementation(async () => new Response('JSON inválido'));
    const invalida = await requisicaoHttpRaw(req);
    assert.equal(invalida.status, 502);
    assert.match(invalida.json.erro, /dados inválidos/);

    fetchMock.mock.mockImplementation(async () => respostaRelease());
    assert.equal((await requisicaoHttpRaw(req)).status, 200);
  });

  it('retorna 403 contra DNS Rebinding (Host invalido) e Origin externa', async () => {
    const badHost = await requisicaoHttpRaw({
      port: porta,
      path: '/api/health',
      headers: { Host: `attacker.evil:${porta}` }
    });
    assert.equal(badHost.status, 403);

    const badOrigin = await requisicaoHttpRaw({
      port: porta,
      path: '/api/db/info',
      headers: {
        Host: `127.0.0.1:${porta}`,
        Origin: 'https://attacker.evil',
        [HEADER_TOKEN_AYLLU]: sessionToken
      }
    });
    assert.equal(badOrigin.status, 403);
  });

  it('valida Host, Origin e token no handshake WebSocket', async () => {
    const wsUrl = `ws://127.0.0.1:${porta}`;

    const semOrigin = await conectarWs(wsUrl, [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`], {});
    assert.equal(semOrigin.ok, false);

    const originExterna = await conectarWs(
      wsUrl,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { Origin: 'https://evil.example' }
    );
    assert.equal(originExterna.ok, false);

    const semToken = await conectarWs(wsUrl, [WS_SUBPROTOCOL_APP], {
      Origin: `http://127.0.0.1:${porta}`
    });
    assert.equal(semToken.ok, false);

    const hostExterno = await conectarWs(wsUrl, [WS_SUBPROTOCOL_APP], {
      Host: `evil.example:${porta}`,
      Origin: `http://127.0.0.1:${porta}`,
      [HEADER_TOKEN_AYLLU]: sessionToken
    });
    assert.equal(hostExterno.ok, false);

    const valido = await conectarWs(
      wsUrl,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { Origin: `http://127.0.0.1:${porta}` }
    );
    assert.equal(valido.ok, true);
    assert.equal(valido.ws.protocol, WS_SUBPROTOCOL_APP);
    valido.ws.close();
  });

  it('preserva CSP no HTML servido com a porta ativa', async () => {
    const res = await requisicaoHttpRaw({ port: porta, path: '/', headers: { Host: `127.0.0.1:${porta}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-security-policy'], montarHeaderCsp(porta));
    const botao = res.body.match(/<button[^>]*id="btn-export-diagnostics"[^>]*>/)?.[0];
    assert.ok(botao);
    assert.doesNotMatch(botao, /\son\w+\s*=/i);
  });

  it('GET /api/backup/export com token valido mascara segredos com [REDACTED]', async () => {
    const segredoReal = 'sk-ayllu-test-secret-99887766';
    const payloadImport = JSON.stringify({
      contas: [
        {
          id: 'A',
          nome: 'OpenAI Teste',
          adapter: 'openai',
          modelo: 'gpt-4o-mini',
          apiKey: segredoReal,
          url: 'https://api.openai.com/v1'
        }
      ]
    });

    const imp = await requisicaoHttpRaw({
      port: porta,
      method: 'POST',
      path: '/api/backup/import',
      headers: {
        Host: `127.0.0.1:${porta}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payloadImport),
        [HEADER_TOKEN_AYLLU]: sessionToken
      },
      body: payloadImport
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.json.ok, true);

    const exp = await requisicaoHttpRaw({
      port: porta,
      path: '/api/backup/export',
      headers: {
        Host: `127.0.0.1:${porta}`,
        [HEADER_TOKEN_AYLLU]: sessionToken
      }
    });
    assert.equal(exp.status, 200);
    assert.equal(exp.json.ok, true);
    assert.equal(exp.json.segredosMascarados, true);
    assert.ok(!exp.body.includes(segredoReal), 'Export nunca deve conter segredo em texto puro');
    assert.equal(exp.json.config.contas[0].apiKey, '[REDACTED]');
  });

  it('reimporta o envelope exportado e recupera configuração e segredos locais', async () => {
    const headers = { Host: `127.0.0.1:${porta}`, [HEADER_TOKEN_AYLLU]: sessionToken };
    const importar = dados => {
      const body = JSON.stringify(dados);
      return requisicaoHttpRaw({
        port: porta, path: '/api/backup/import', method: 'POST', body,
        headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
      });
    };
    const exportar = () => requisicaoHttpRaw({ port: porta, path: '/api/backup/export', headers });
    const config = {
      contas: [{ id: 'conta-backup', nome: 'Conta', adapter: 'openai', apiKey: 'credencial-conta-backup' }],
      projetos: [{
        id: 'restauravel', nome: 'Projeto salvo', lote: 3,
        equipes: [{ id: 'equipe-legada', nome: 'Equipe salva', config: { personalizado: true } }],
        agentes: [{ id: 'restauravel_ag', nome: 'Agente salvo', permissoes: 'full_access',
          comandoCustom: 'cli-fixture', apiKey: 'credencial-agente-backup' }]
      }],
      skills: [{ id: 'manual-backup', titulo: 'Manual', conteudo: 'Conteúdo do manual' }],
      orquestracao: { regrasRoteamento: [{ id: 'regra-legada', sala: 'core', palavras: 'foo|bar', regex: true }] },
      integracoes: { github: { token: 'credencial-integracao-backup' } },
      mcps: [{ id: 'mcp-backup', nome: 'Servidor', env: { GITHUB_TOKEN: 'credencial-mcp-backup', MODO: 'teste' } }],
      estatisticas: { tarefasConcluidas: 12, tempoTotalMs: 30, tokensTotais: 40, passagensBastao: 1 }
    };
    assert.equal((await importar(config)).status, 200);
    const original = await exportar();
    assert.equal(original.status, 200);
    assert.doesNotMatch(original.body, /credencial-(conta|agente|integracao|mcp)-backup/);
    assert.equal(original.json.config.projetos[0].equipes[0].id, 'equipe-legada');
    assert.equal(original.json.config.projetos[0].agentes[0].comandoCustom, 'cli-fixture');
    assert.deepEqual(original.json.config.orquestracao.regrasRoteamento, config.orquestracao.regrasRoteamento);
    assert.equal(original.json.config.mcps[0].env.GITHUB_TOKEN, '[REDACTED]');
    assert.equal(original.json.config.estatisticas.tarefasConcluidas, 12);

    assert.equal((await importar({ contas: config.contas, projetos: [], skills: [], integracoes: {}, mcps: [] })).status, 200);
    assert.deepEqual((await exportar()).json.config.projetos, []);
    assert.equal((await importar(original.json)).status, 200);
    const restaurado = await exportar();
    assert.equal(restaurado.status, 200);
    assert.deepEqual(restaurado.json.config, original.json.config);
  });

  it('autentica a exportação de diagnóstico e exclui segredos da configuração e dos logs', async () => {
    const headers = { Host: `127.0.0.1:${porta}` };
    const req = { port: porta, path: '/api/diagnostics/export', headers };
    assert.equal((await requisicaoHttpRaw(req)).status, 401);
    headers[HEADER_TOKEN_AYLLU] = 'token-incorreto';
    assert.equal((await requisicaoHttpRaw(req)).status, 401);
    headers[HEADER_TOKEN_AYLLU] = sessionToken;

    const chave = 'chave-configuracao-sem-prefixo';
    const token = 'token-integracao-sem-prefixo';
    const caminhoCli = 'texto-livre-configuracao';
    const payload = JSON.stringify({
      contas: [{ id: 'A', nome: 'Provedor', adapter: 'openai', apiKey: chave }],
      integracoes: { github: { token } },
      ambiente: { extraPathCli: caminhoCli, autoSalvarConfig: false },
      seguranca: { aprovarComandosTerminal: true }
    });
    const imp = await requisicaoHttpRaw({
      port: porta, method: 'POST', path: '/api/backup/import', body: payload,
      headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    });
    assert.equal(imp.status, 200);

    const antes = await requisicaoHttpRaw(req);
    assert.equal(antes.status, 200);
    assert.deepEqual(antes.json.logs['electron.log'], { status: 'ausente', linhas: [] });
    const timestamp = '2026-12-09T12:00:00.000Z';
    const registro = JSON.stringify({
      timestamp, nivel: 'error', mensagem: 'Falha fatal no processo',
      metadados: {
        evento: 'startup',
        erro: { name: 'Error', code: 'EACCES', message: `x-ayllu-token: ${sessionToken}` },
        nested: { apiKey: chave, cookie: 'cookie-secreto' }
      }
    });
    const logs = path.join(tmpDir, 'logs');
    fs.appendFileSync(path.join(logs, 'ayllu.log'), (registro + '\n').repeat(81));
    fs.writeFileSync(path.join(logs, 'electron.log'), [
      JSON.stringify({ timestamp, nivel: 'warn', mensagem: 'credencial-livre-sem-rotulo' }),
      'JSON inválido com chave PEM-privada',
      JSON.stringify({ timestamp, nivel: 'error', mensagem: 'Renderer encerrado inesperadamente',
        metadados: { evento: 'render-process-gone', reason: 'crashed', exitCode: 1, sessionToken }
      })
    ].join('\n'));

    const res = await requisicaoHttpRaw(req);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.json.ambiente.ayllu, packageInfo.version);
    assert.equal(res.json.ambiente.node, process.versions.node);
    assert.equal(res.json.ambiente.plataforma, process.platform);
    assert.equal(res.json.banco.status, 'ok');
    assert.equal(res.json.banco.engine, 'node:sqlite');
    assert.equal(res.json.config.ambiente.autoSalvarConfig, false);
    assert.equal(res.json.config.seguranca.aprovarComandosTerminal, true);
    assert.equal(res.json.logs['ayllu.log'].linhas.length, 80);
    assert.deepEqual(res.json.logs['ayllu.log'].linhas.at(-1), {
      timestamp, nivel: 'error', mensagem: 'Falha fatal no processo', evento: 'startup',
      classeErro: 'Error', codigoErro: 'EACCES'
    });
    assert.deepEqual(res.json.logs['electron.log'].linhas, [
      { timestamp, nivel: 'warn', mensagem: '[REDACTED]' },
      { mensagem: '[REDACTED]' },
      { timestamp, nivel: 'error', mensagem: 'Renderer encerrado inesperadamente',
        evento: 'render-process-gone', motivo: 'crashed', codigoSaida: 1 }
    ]);
    for (const segredo of [sessionToken, chave, token, caminhoCli, tmpDir, 'cookie-secreto',
      'credencial-livre-sem-rotulo', 'PEM-privada', 'apiKey', 'x-ayllu-token', 'sessionToken']) {
      assert.ok(!res.body.includes(segredo), 'O pacote contém um campo ou valor sensível');
    }
  });

  it('aceita token por cabeçalho, ignora mensagens inválidas e encerra a conexão ativa', { timeout: 5000 }, async t => {
    const { ok, ws } = await conectarWs(`ws://127.0.0.1:${porta}`, [WS_SUBPROTOCOL_APP], {
      Origin: `http://127.0.0.1:${porta}`,
      [HEADER_TOKEN_AYLLU]: sessionToken
    });
    assert.equal(ok, true);
    t.after(() => ws.terminate());
    assert.equal(ws.protocol, WS_SUBPROTOCOL_APP);

    const mensagens = on(ws, 'message', { signal: AbortSignal.timeout(4000) });
    ws.send('{');
    ws.send('null');
    ws.send(JSON.stringify({ t: 'lerRecursos' }));
    for await (const [raw] of mensagens) {
      const evento = JSON.parse(String(raw));
      if (evento.t !== 'recursosSistema') continue;
      assert.equal(typeof evento.filhosAtivos, 'number');
      break;
    }

    const fechou = once(ws, 'close', { signal: AbortSignal.timeout(4000) });
    await Promise.all([fechou, serverMod.encerrarServidorAyllu()]);
    serverMod = undefined;
    assert.equal(ws.readyState, WebSocket.CLOSED);
  });
});
