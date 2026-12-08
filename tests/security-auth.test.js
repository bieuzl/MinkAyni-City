import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
  compararTokenSeguro,
  gerarTokenSessao,
  montarHeaderCsp,
  sanitizarSegredosRecursivo,
  validarHostHttp,
  validarOriginHttp
} from '../build-ts/src/security/auth.js';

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

  it('rejeita WebSocket sem Origin, com Origin externa ou sem token; aceita apenas credencial valida', async () => {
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

    const valido = await conectarWs(
      wsUrl,
      [WS_SUBPROTOCOL_APP, `${WS_SUBPROTOCOL_TOKEN_PREFIX}${sessionToken}`],
      { Origin: `http://127.0.0.1:${porta}` }
    );
    assert.equal(valido.ok, true);
    assert.equal(valido.ws.protocol, WS_SUBPROTOCOL_APP);
    valido.ws.close();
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
});
