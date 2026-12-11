import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as esperar } from 'node:timers/promises';
import { test } from 'node:test';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';

const programaRastreador = new URL('../build-ts/src/services/process-tracker.js', import.meta.url).href;
function programaArvore(aoFicarPronta = 'console.log(neto.pid)') {
  return `
    const { spawn } = require('node:child_process');
    const codigo = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('pronto');";
    const neto = spawn(process.execPath, ['-e', codigo], { stdio: ['ignore', 'pipe', 'inherit'] });
    neto.stdout.once('data', () => { ${aoFicarPronta} });
  `;
}

function criarFixture(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-test-pids-'));
  const opcoes = { dataDir, homeDir: dataDir, obterExtraPath: () => '' };
  const executor = criarExecutorCli(opcoes);
  const pasta = path.join(dataDir, 'active-pids');
  const arquivos = () => {
    try {
      return fs.readdirSync(pasta);
    } catch (erro) {
      if (erro.code === 'ENOENT') return [];
      throw erro;
    }
  };
  t.after(async () => {
    await executor.encerrarFilhos();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return { dataDir, executor, opcoes, pasta, arquivos };
}

function ativo(pid) {
  try {
    process.kill(pid, 0);
    // Alguns ambientes Linux demoram para recolher netos já encerrados.
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      return stat[stat.lastIndexOf(')') + 2] !== 'Z';
    }
    return true;
  } catch (erro) {
    if (erro.code === 'ESRCH' || erro.code === 'ENOENT') return false;
    throw erro;
  }
}

async function esperarEncerrar(pid) {
  for (let tentativa = 0; tentativa < 40 && ativo(pid); tentativa++) await esperar(50);
  assert.equal(ativo(pid), false, `Processo ${pid} permaneceu ativo`);
}

async function lerProntidao(proc) {
  const linhas = createInterface({ input: proc.stdout });
  try {
    for await (const linha of linhas) return linha.trim().split(/\s+/).map(Number);
    assert.fail('Processo de teste encerrou antes de ficar pronto.');
  } finally { linhas.close(); }
}

function protegerFixture(t, pid) {
  t.after(() => {
    if (ativo(pid)) process.kill(pid, 'SIGKILL');
  });
}

test('registra o PID em memória e em disco e remove o registro ao finalizar', { timeout: 15000 }, async t => {
  const { executor, pasta, arquivos, opcoes } = criarFixture(t);
  const proc = executor.spawnSeguro(process.execPath, ['-e', 'process.stdin.resume()'], {});
  protegerFixture(t, proc.pid);
  const fechado = once(proc, 'close');
  assert.equal(executor.contarFilhos(), 1);
  assert.equal(arquivos().length, 1);
  const estado = JSON.parse(fs.readFileSync(path.join(pasta, arquivos()[0]), 'utf8'));
  assert.equal(estado.dono.pid, process.pid);
  assert.deepEqual(estado.filhos.map(filho => filho.pid), [proc.pid]);
  await criarExecutorCli(opcoes).recuperarOrfaos();
  assert.equal(ativo(proc.pid), true);
  assert.equal(arquivos().length, 1);
  proc.stdin.end();
  assert.deepEqual(await fechado, [0, null]);
  assert.equal(executor.contarFilhos(), 0);
  assert.deepEqual(arquivos(), []);
});

test('encerra a árvore no cancelamento e aguarda a limpeza no shutdown', { timeout: 20000 }, async t => {
  const { executor, arquivos } = criarFixture(t);
  for (const acao of ['cancelar', 'shutdown']) {
    const proc = executor.spawnSeguro(process.execPath, ['-e', programaArvore()], {});
    protegerFixture(t, proc.pid);
    const [pidNeto] = await lerProntidao(proc);
    assert.ok(pidNeto > 1);
    protegerFixture(t, pidNeto);
    if (acao === 'cancelar') await executor.pararProcesso(proc);
    else await executor.encerrarFilhos();
    await Promise.all([esperarEncerrar(proc.pid), esperarEncerrar(pidNeto)]);
    assert.equal(executor.contarFilhos(), 0);
    assert.deepEqual(arquivos(), []);
  }
  assert.throws(() => executor.spawnSeguro(process.execPath, ['--version'], {}), /encerramento/);
});

test('recupera a árvore após crash e descarta registros sem identidade correspondente', { timeout: 20000 }, async t => {
  const { dataDir, executor, pasta, arquivos } = criarFixture(t);
  const caminhoFilho = path.join(dataDir, 'árvore com espaço.cjs');
  const pronto = path.join(dataDir, 'pronto.json');
  const caminhoServidor = path.join(dataDir, 'servidor de teste.mjs');
  const argLiteral = String.raw`pasta com espaço\subpasta\ "aspas"`;
  fs.writeFileSync(caminhoFilho, `
    const fs = require('node:fs');
    const assert = require('node:assert/strict');
    assert.equal(process.argv[3], ${JSON.stringify(argLiteral)});
    ${programaArvore(`
      fs.writeFileSync(process.argv[2] + '.tmp', JSON.stringify([process.pid, neto.pid]));
      fs.renameSync(process.argv[2] + '.tmp', process.argv[2]);
    `)}
  `);
  fs.writeFileSync(caminhoServidor, `
    import { spawn } from 'node:child_process';
    import { criarRastreadorProcessos } from ${JSON.stringify(programaRastreador)};
    const [dataDir, filho, pronto, literal] = process.argv.slice(2);
    const rastreador = criarRastreadorProcessos(dataDir);
    const { marcador, env } = rastreador.prepararAmbiente();
    // Isola a árvore do console e dos pipes do servidor no Windows.
    const proc = spawn(process.execPath, [filho, pronto, literal], {
      detached: true, stdio: 'ignore', env
    });
    rastreador.registrar(proc, marcador, true);
    proc.unref();
    setInterval(() => {}, 1000);
  `);
  const servidor = spawn(process.execPath, [caminhoServidor, dataDir, caminhoFilho, pronto, argLiteral], {
    stdio: ['ignore', 'ignore', 'inherit']
  });
  protegerFixture(t, servidor.pid);
  const arvorePronta = () => fs.existsSync(pronto) && arquivos().some(nome => nome.endsWith('.json'));
  for (let tentativa = 0; tentativa < 120 && !arvorePronta() && ativo(servidor.pid); tentativa++) {
    await esperar(50);
  }
  assert.ok(arvorePronta(), 'A árvore de teste não sinalizou prontidão ou não foi registrada');
  const [pidFilho, pidNeto] = JSON.parse(fs.readFileSync(pronto, 'utf8'));
  assert.ok(pidFilho > 1 && pidNeto > 1);
  protegerFixture(t, pidFilho);
  protegerFixture(t, pidNeto);
  const encerrado = once(servidor, 'close');
  servidor.kill('SIGKILL');
  await encerrado;
  assert.equal(ativo(pidFilho), true, 'Somente o servidor deve morrer no crash simulado');
  assert.equal(ativo(pidNeto), true);
  const caminho = path.join(pasta, arquivos()[0]);
  const estado = JSON.parse(fs.readFileSync(caminho, 'utf8'));
  fs.writeFileSync(caminho, JSON.stringify({
    ...estado, filhos: estado.filhos.map(filho => ({ ...filho, inicio: 'outro-inicio', marcador: randomUUID() }))
  }));

  await executor.recuperarOrfaos();
  assert.equal(ativo(pidFilho), true);
  assert.equal(ativo(pidNeto), true);
  assert.deepEqual(arquivos(), []);

  if (process.platform === 'win32') {
    const [filho] = estado.filhos;
    assert.match(filho.hashComando, /^[0-9a-f]{64}$/);
    fs.writeFileSync(caminho, JSON.stringify({
      ...estado, filhos: [{ ...filho, hashComando: '0'.repeat(64) }]
    }));
    await executor.recuperarOrfaos();
    assert.equal(ativo(pidFilho), true);
    assert.equal(ativo(pidNeto), true);
    assert.deepEqual(arquivos(), []);
  }

  fs.writeFileSync(caminho, JSON.stringify(estado));
  if (process.platform !== 'win32') {
    process.kill(pidFilho, 'SIGTERM');
    await esperarEncerrar(pidFilho);
    assert.equal(ativo(pidNeto), true);
  }
  await executor.recuperarOrfaos();
  await Promise.all([esperarEncerrar(pidFilho), esperarEncerrar(pidNeto)]);
  assert.deepEqual(arquivos(), []);
});
