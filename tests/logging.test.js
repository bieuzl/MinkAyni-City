import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { criarLogger } from '../build-ts/src/logging/logger.js';

function criarPasta(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-logging-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  return dataDir;
}

function lerRegistros(dataDir, arquivo = 'ayllu.log') {
  return fs.readFileSync(path.join(dataDir, 'logs', arquivo), 'utf8').trim().split('\n').map(JSON.parse);
}

test('logger grava JSON e mascara chaves, tokens, campos aninhados e stacks', t => {
  const dataDir = criarPasta(t);
  const logger = criarLogger({ dataDir });
  const credenciais = [
    'session-fixture', 'bearer.fixture', 'sk-proj-test-fixture', 'AIzaFixtureKey123',
    'key-fixture', 'token-fixture', 'secret-fixture', 'password with spaces',
    'authorization-fixture', 'trace.fixture', 'cause-fixture', 'proto-fixture', 'list-one', 'list-two'
  ];
  const [sessao, bearer, openai, google, apiKey, token, secret, password, authorization, trace, cause, proto, one, two] = credenciais;
  const erro = new Error('Falha da API Bearer ' + trace, { cause: { token: cause } });
  const metadados = {
    tentativa: 2,
    detalhes: [{ apiKey, token }, { headers: { Authorization: authorization } }],
    secret,
    mensagem: 'password="' + password + '"',
    erro,
    mensagemInspecionada: "'x-ayllu-token': ['" + one + "', '" + two + "']"
  };
  metadados.referencia = metadados;
  metadados.toJSON = () => assert.fail('O logger não deve invocar toJSON do payload');

  logger.error('x-ayllu-token: ' + sessao + ', Bearer ' + bearer + ' ' + openai + ' ' + google + ' ayllu-token.' + proto, metadados);

  const bruto = fs.readFileSync(path.join(dataDir, 'logs', 'ayllu.log'), 'utf8');
  for (const credencial of credenciais) assert.ok(!bruto.includes(credencial));
  const registro = JSON.parse(bruto);
  assert.equal(registro.nivel, 'error');
  assert.equal(registro.origem, 'ayllu');
  assert.match(registro.timestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(registro.mensagem, /^x-ayllu-token: \[REDACTED\]/);
  assert.equal(registro.metadados.tentativa, 2);
  assert.equal(registro.metadados.detalhes[0].apiKey, '[REDACTED]');
  assert.equal(registro.metadados.detalhes[1].headers.Authorization, '[REDACTED]');
  assert.equal(registro.metadados.referencia, '[Circular]');
  assert.equal(registro.metadados.erro.message, 'Falha da API [REDACTED]');
  assert.match(registro.metadados.erro.stack, /Error: Falha da API \[REDACTED\]\n +at /);
  assert.equal(registro.metadados.erro.cause.token, '[REDACTED]');
});

test('rotaciona pelo tamanho em bytes e mantém os três logs anteriores por origem', t => {
  const dataDir = criarPasta(t);
  const logger = criarLogger({ dataDir, limiteBytes: 240 });
  const desktop = criarLogger({ dataDir, arquivo: 'electron' });
  desktop.info('Desktop iniciado');

  for (let i = 0; i < 6; i++) logger.info(i + ' ' + 'á'.repeat(50));

  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'logs')).sort(), [
    'ayllu.1.log', 'ayllu.2.log', 'ayllu.3.log', 'ayllu.log', 'electron.log'
  ]);
  for (const [arquivo, indice] of [['ayllu.log', 5], ['ayllu.1.log', 4], ['ayllu.2.log', 3], ['ayllu.3.log', 2]]) {
    const registros = lerRegistros(dataDir, arquivo);
    assert.deepEqual(registros.map(r => r.mensagem), [indice + ' ' + 'á'.repeat(50)]);
    assert.ok(fs.statSync(path.join(dataDir, 'logs', arquivo)).size <= 240);
  }
  assert.equal(lerRegistros(dataDir, 'electron.log')[0].origem, 'electron');
});

test('falha de escrita cai no console com o registro sanitizado e sem lançar', t => {
  const dataDir = criarPasta(t);
  fs.writeFileSync(path.join(dataDir, 'logs'), 'Existe um arquivo no lugar do diretório');
  const consoleError = t.mock.method(console, 'error', () => {});
  const logger = criarLogger({ dataDir, arquivo: 'electron' });

  assert.doesNotThrow(() => logger.error('Bearer fallback.fixture', { password: 'outro-segredo' }));
  assert.equal(consoleError.mock.callCount(), 1);
  const registro = JSON.parse(consoleError.mock.calls[0].arguments[1]);
  assert.equal(registro.mensagem, '[REDACTED]');
  assert.equal(registro.metadados.password, '[REDACTED]');
});

test('falhas globais registram detalhes sanitizados e aguardam o encerramento antes de sair', async t => {
  const loggerUrl = new URL('../build-ts/src/logging/logger.js', import.meta.url).href;
  const fatalUrl = new URL('../build-ts/src/logging/fatal-errors.js', import.meta.url).href;
  for (const [evento, disparo] of [
    ['uncaughtException', 'setImmediate(() => { throw new Error("Bearer fatal.fixture"); });'],
    ['unhandledRejection', 'Promise.reject(new Error("Bearer fatal.fixture"));']
  ]) {
    await t.test(evento, async sub => {
      const dataDir = criarPasta(sub);
      const fonte = [
        'import { criarLogger } from ' + JSON.stringify(loggerUrl) + ';',
        'import { registrarFalhasFatais } from ' + JSON.stringify(fatalUrl) + ';',
        'const logger = criarLogger({ dataDir: ' + JSON.stringify(dataDir) + ' });',
        'registrarFalhasFatais({ logger, sair: codigo => process.exit(codigo),',
        '  encerrar: async () => { await new Promise(ok => setTimeout(ok, 20)); logger.info("Encerrado"); } });',
        disparo
      ].join('\n');
      await assert.rejects(promisify(execFile)(process.execPath, ['--input-type=module', '-e', fonte], { timeout: 7000 }), erro => {
        assert.equal(erro.code, 1);
        assert.ok(!erro.stderr.includes('fatal.fixture'));
        return true;
      });

      const [falha, encerramento] = lerRegistros(dataDir);
      assert.equal(falha.metadados.evento, evento);
      assert.match(falha.metadados.erro.stack, /Error: \[REDACTED\]/);
      assert.equal(encerramento.mensagem, 'Encerrado');
    });
  }
});
