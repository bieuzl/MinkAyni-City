import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Cancelado } from '../build-ts/src/services/ai-adapters.js';
import { backupImportBodySchema } from '../build-ts/src/security/validators.js';
import { criarServicoGit } from '../build-ts/src/services/git.js';
import { criarOrquestradorProjetos } from '../build-ts/src/services/orchestrator.js';
import { cancelarFilaProjeto, criarFilaProjeto } from '../build-ts/src/services/project-queue.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos } from '../build-ts/src/services/project-runtime.js';
import { obterGeometriaPredio, obterLotesCidade } from '../public/world.js';

const pedido = (texto, modo = 'auto') => ({ texto, modo, salaAlvo: 'auto', agenteAlvo: '' });
const fila = (...itens) => ({ fila: itens, rodando: false, abortAtual: null });

test('fila executa em ordem por projeto e continua depois de uma falha', async () => {
  const a = fila(pedido('a1'), pedido('a2'), pedido('a3'));
  const b = fila(pedido('b1'));
  const chamadas = [];
  const erros = [];
  const bloqueio = Promise.withResolvers();
  const processar = criarFilaProjeto({
    aoAtualizar: () => {},
    aoFalhar: (rt, erro) => erros.push([rt, erro.message]),
    executar: async (_rt, item) => {
      chamadas.push(item.texto);
      if (item.texto === 'a1') await bloqueio.promise;
      if (item.texto === 'a2') throw new Error('falhou');
    }
  });

  const execucao = processar(a);
  await processar(a);
  await processar(b);
  assert.deepEqual(chamadas, ['a1', 'b1']);
  assert.equal(a.rodando, true);
  assert.equal(b.rodando, false);

  bloqueio.resolve();
  await execucao;
  assert.deepEqual(chamadas, ['a1', 'b1', 'a2', 'a3']);
  assert.deepEqual(erros, [[a, 'falhou']]);
  assert.deepEqual(a, fila());
});

test('cancelar a fila aborta o pedido ativo, descarta os pendentes e permite novos pedidos', async () => {
  const rt = fila(pedido('ativo'), pedido('pendente'));
  const chamadas = [];
  const processar = criarFilaProjeto({
    aoAtualizar: () => {},
    aoFalhar: (_rt, erro) => assert.fail(erro),
    executar: async (_rt, item, sig) => {
      chamadas.push(item.texto);
      if (item.texto === 'ativo') {
        await new Promise((_, reject) => sig.addEventListener('abort', () => reject(sig.reason), { once: true }));
      }
    }
  });

  const execucao = processar(rt);
  const { signal } = rt.abortAtual;
  cancelarFilaProjeto(rt);
  await execucao;
  assert.ok(signal.reason instanceof Cancelado);
  assert.deepEqual(rt, fila());

  rt.fila.push(pedido('novo'));
  await processar(rt);
  assert.deepEqual(chamadas, ['ativo', 'novo']);
});

function criarFixtureProjetos(t, mcps = []) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-project-services-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const a = fs.mkdirSync(path.join(raiz, 'a'), { recursive: true });
  const b = fs.mkdirSync(path.join(raiz, 'b'), { recursive: true });
  const cfg = {
    projetos: [{ id: 'a', pasta: a }, { id: 'b', pasta: b }],
    contas: [{ id: 'teste', adapter: 'openai', apiKey: 'chave-de-teste' }]
  };
  const persistencias = [];
  const db = {
    listarMensagensChat: () => [],
    salvarConfigCompleta: dados => persistencias.push(structuredClone(dados))
  };
  const estatisticas = { tarefasConcluidas: 0, tempoTotalMs: 0, tokensTotais: 0, passagensBastao: 0 };
  const runtime = criarRuntimeProjetos({
    obterConfig: () => cfg, db, estatisticas, skillsLista: () => [], mcpsLista: () => mcps,
    gerarSalasPorPorte: () => [{ id: 'core', nome: 'Core' }],
    portesValidos: new Set(['sede']), motoresBloqueados: new Set(['git']),
    homeDir: raiz, dataDir: path.join(raiz, 'dados')
  });
  runtime.sincronizarCidade();
  return { runtime, cfg, db, estatisticas, persistencias };
}

test('malha urbana mantém os endereços e expande ruas e quadras de 6 a 12 lotes', () => {
  const seis = obterLotesCidade(6);
  const nove = obterLotesCidade(9);
  const doze = obterLotesCidade(12);
  assert.deepEqual(seis.lotes.map(({ x, y }) => [x, y]), [
    [96, 80], [2322, 80], [4548, 80], [96, 1136], [2322, 1136], [4548, 1136]
  ]);
  assert.deepEqual([seis.largura, seis.altura], [6740, 2120]);
  assert.deepEqual(nove.lotes.slice(0, 6), seis.lotes);
  assert.equal(nove.largura, seis.largura);
  assert.ok(nove.altura > seis.altura);
  assert.deepEqual(doze.lotes.slice(0, 9), nove.lotes);
  assert.ok(doze.largura > nove.largura);
  assert.equal(doze.altura, nove.altura);
  assert.equal(obterLotesCidade(1).lotes.length, 6);
  assert.equal(obterLotesCidade(7).pracas.length, 2);

  for (const qtd of [6, 7, 9, 10, 12]) {
    const cidade = obterLotesCidade(qtd);
    assert.equal(cidade.lotes.length, qtd);
    const quadras = [...cidade.lotes, ...cidade.pracas];
    for (const [i, lt] of quadras.entries()) {
      assert.ok(lt.x >= 0 && lt.y >= 0 && lt.x + lt.w <= cidade.largura && lt.y + lt.h <= cidade.altura);
      for (const via of cidade.viasVerticais) {
        assert.ok(lt.x + lt.w + 24 <= via.x || via.x + via.w + 24 <= lt.x);
      }
      for (const via of cidade.viasHorizontais) {
        assert.ok(lt.y + lt.h + 26 <= via.y || via.y + via.h + 22 <= lt.y);
      }
      for (const outra of quadras.slice(i + 1)) {
        assert.ok(lt.x + lt.w <= outra.x || outra.x + outra.w <= lt.x ||
          lt.y + lt.h <= outra.y || outra.y + outra.h <= lt.y);
      }
    }
  }

  const larguraPorPorte = ['estudio', 'agencia', 'sede'].map(porte => {
    const { lote, predioBox, salasMundo } = obterGeometriaPredio(11, porte);
    assert.deepEqual(lote, doze.lotes[11]);
    assert.ok(predioBox.y + predioBox.h < lote.y + lote.h - 60);
    assert.ok(salasMundo.presidencia.portaY > predioBox.y);
    return predioBox.w;
  });
  assert.ok(larguraPorPorte[0] < larguraPorPorte[1] && larguraPorPorte[1] < larguraPorPorte[2]);
});

test('fundação e sincronização do runtime preservam lotes expandidos e permitem reocupar índices livres', t => {
  const { runtime, cfg } = criarFixtureProjetos(t);
  const pasta = cfg.projetos[0].pasta;
  assert.throws(() => runtime.criarProjetoLote({ lote: 6, nome: 'Prematuro', pasta }), /Lote indisponível/);

  for (let lote = 2; lote <= 12; lote++) {
    assert.equal(runtime.criarProjetoLote({ lote, nome: `Projeto ${lote}`, pasta }).lote, lote);
  }
  runtime.sincronizarCidade();
  assert.deepEqual([...runtime.PROJETOS.values()].map(p => p.lote), Array.from({ length: 13 }, (_, i) => i));
  assert.equal(backupImportBodySchema.parse({ config: cfg }).config.projetos.length, 13);
  assert.throws(() => runtime.criarProjetoLote({ lote: 12, nome: 'Duplicado', pasta }), /já possui/);

  runtime.removerProjeto('b');
  const { id } = runtime.criarProjetoLote({ lote: 1, nome: 'Novo no lote 2', pasta });
  runtime.sincronizarCidade();
  assert.equal(runtime.localizarProjeto(id).lote, 1);
  assert.equal(cfg.projetos.find(p => p.nome === 'Projeto 12').lote, 12);
});

test('cancelar o projeto libera aprovação pendente sem despachar o agente', { timeout: 2000 }, async t => {
  const { runtime, cfg, db, estatisticas } = criarFixtureProjetos(t);
  const rt = runtime.localizarProjeto('a');
  const eventos = [];
  const execucoes = [];
  const orquestrador = criarOrquestradorProjetos({
    ...runtime,
    obterConfig: () => cfg,
    orq: () => ({ usarPrompter: false }),
    estatisticas,
    db: {
      ...db,
      registrarMensagemChat: () => {},
      registrarExecucaoTarefa: item => execucoes.push(item)
    },
    send: evento => eventos.push(evento),
    snap: () => {}
  });

  const execucao = orquestrador.enfileirarPedidoProjeto(rt, pedido('para revisar', 'revisar'));
  const revisao = rt.revisaoAtiva;
  assert.equal(eventos.find(e => e.t === 'revisar').id, revisao.id);
  orquestrador.enfileirarPedidoProjeto(rt, pedido('na fila'));
  cancelarExecucoesProjeto(rt);
  assert.equal(rt.revisaoAtiva, null);
  await execucao;

  orquestrador.resolverRevisao(revisao.id, 'aprovação atrasada');
  assert.deepEqual(execucoes.map(x => x.status), ['running', 'discarded']);
  assert.equal(rt.rodando, false);
  assert.equal(rt.abortAtual, null);
  assert.deepEqual(rt.fila, []);
  assert.deepEqual(rt.estado, { objetivo: '', feitos: [], ultimo: '' });
  assert.ok(!eventos.some(e => e.t === 'passagem'));
});

test('persistência mantém o formato e o escopo do mcps.json por projeto', t => {
  const mcps = [
    { id: 'global', ativo: true, escopo: 'global', transporte: 'http', url: 'https://mcp.example.test', env: {} },
    { id: 'local', ativo: true, escopo: 'a', transporte: 'stdio', comando: 'mcp', args: ['--local'], env: { MODO: 'local' } },
    { id: 'inativo', ativo: false, escopo: 'global', transporte: 'stdio', comando: 'mcp', args: [], env: {} }
  ];
  const { runtime, persistencias } = criarFixtureProjetos(t, mcps);
  runtime.CONTAS.teste.tokensUsados = 25;
  runtime.persistirConfigDisco();

  assert.deepEqual(persistencias[0].mcps, mcps);
  assert.ok(!Object.hasOwn(persistencias[0].contas[0], 'tokensUsados'));
  assert.equal(runtime.CONTAS.teste.tokensUsados, 25);
  const lerMcp = id => JSON.parse(fs.readFileSync(path.join(runtime.localizarProjeto(id).HB, 'mcps.json'), 'utf8'));
  const global = { url: 'https://mcp.example.test', env: {} };
  assert.deepEqual(lerMcp('a'), {
    mcpServers: { global, local: { command: 'mcp', args: ['--local'], env: { MODO: 'local' } } }
  });
  assert.deepEqual(lerMcp('b'), { mcpServers: { global } });
});

test('Git consulta o projeto e só reverte quando o histórico tem dois commits', async t => {
  const WD = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-project-git-'));
  t.after(() => fs.rmSync(WD, { recursive: true, force: true }));
  const rt = { WD };
  const chamadas = [];
  let historico = 'abc|Checkpoint|há 1 minuto';
  const git = criarServicoGit(async (cwd, bin, args) => {
    assert.equal(cwd, WD);
    assert.equal(bin, 'git');
    chamadas.push(args);
    if (args[0] === 'status') return ' M arquivo.txt\r\n?? novo.txt\n';
    if (args[0] === 'log') return historico;
    if (args[0] === 'reset') historico = 'def|Base|há 1 hora';
    return '';
  });

  assert.equal(await git.reverterCheckpoint(rt), null);
  assert.deepEqual(chamadas, []);
  fs.mkdirSync(path.join(WD, '.git'));
  assert.equal(await git.reverterCheckpoint(rt), null);
  assert.deepEqual(rt.gitInfo, {
    inicializado: true, branch: 'main', alterados: ['M arquivo.txt', '?? novo.txt'],
    commits: [{ hash: 'abc', msg: 'Checkpoint', tempo: 'há 1 minuto' }]
  });
  assert.ok(!chamadas.some(([cmd]) => cmd === 'reset'));

  historico += '\ndef|Base|há 1 hora';
  assert.deepEqual(await git.reverterCheckpoint(rt), { hash: 'abc', msg: 'Checkpoint', tempo: 'há 1 minuto' });
  assert.deepEqual(chamadas.slice(-4), [
    ['reset', '--hard', 'HEAD~1'], ['rev-parse', '--abbrev-ref', 'HEAD'],
    ['status', '--short'], ['log', '-n', '8', '--pretty=format:%h|%s|%cr']
  ]);
  assert.deepEqual(rt.gitInfo.commits, [{ hash: 'def', msg: 'Base', tempo: 'há 1 hora' }]);
});
