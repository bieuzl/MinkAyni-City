import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { gerarTokenSessao } from '../build-ts/src/security/auth.js';
import { criarRuntimeServidor } from '../build-ts/src/server/runtime.js';
import { criarConexoesWs } from '../build-ts/src/ws/connections.js';
import { criarHandlersWs } from '../build-ts/src/ws/handlers.js';

function criarFixture(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-onboarding-'));
  const dataDir = path.join(raiz, 'dados');
  const abrirBanco = () => abrirBancoAyllu({ dataDir, criarConfigPadrao: criarConfigLimpa });
  const banco = abrirBanco();
  const conexoes = criarConexoesWs();
  const runtime = criarRuntimeServidor({
    appVersion: '2.0.1', versao: 'v2.0.1', root: raiz, db: banco, send: conexoes.send,
    armazenamento: { dataDir, homeDir: raiz, vault: banco.vault, raizesBloqueadasProjeto: [dataDir] },
    logger: { warn() {} }
  });
  t.after(async () => {
    conexoes.encerrar();
    await runtime.encerrarProcessos();
    banco.fechar();
    fs.rmSync(raiz, { recursive: true, force: true });
  });
  const sessionToken = gerarTokenSessao();
  const conectar = criarHandlersWs({ runtime, conexoes, obterSessao: () => ({ porta: 4760, hostBind: '127.0.0.1', sessionToken }) });

  function cliente() {
    const eventos = [];
    const ws = Object.assign(new EventEmitter(), {
      readyState: 1,
      send: dados => eventos.push(JSON.parse(dados)),
      terminate() { this.readyState = 3; this.emit('close'); },
      close() { this.terminate(); }
    });
    conectar(ws, {
      headers: { host: '127.0.0.1:4760', origin: 'http://127.0.0.1:4760', 'x-ayllu-token': sessionToken }
    });
    return {
      snapshot: () => eventos.findLast(e => e.t === 'snap'),
      async enviar(dados, resposta) {
        const inicio = eventos.length;
        ws.emit('message', JSON.stringify(dados));
        for (let i = 0; i < 200; i++) {
          const evento = eventos.slice(inicio).find(e => e.t === resposta);
          if (evento) return evento;
          await esperar(10);
        }
        assert.fail(`Sem resposta ${resposta} para ${dados.t}`);
      }
    };
  }
  return { banco, abrirBanco, cliente, raiz, runtime };
}

test('onboarding valida a pasta, retoma após recarregar e aceita o primeiro pedido pelo Diretor', async t => {
  const { banco, abrirBanco, cliente, raiz, runtime } = criarFixture(t);
  const app = cliente();
  assert.equal(app.snapshot().onboarding, null);
  assert.deepEqual(app.snapshot().projetos, []);
  const pasta = path.join(raiz, 'novo projeto');
  const criar = { t: 'criarProjetoLote', onboarding: true, nome: 'Meu projeto', pasta };
  assert.equal((await app.enviar(criar, 'projetoCriado')).ok, false);
  assert.equal(fs.existsSync(pasta), false);
  const protegida = path.join(raiz, 'dados', 'diretorio');
  assert.equal((await app.enviar({ ...criar, pasta: protegida, criarPasta: true }, 'projetoCriado')).ok, false);
  assert.equal(fs.existsSync(protegida), false);
  const { projetoId, ok } = await app.enviar({ ...criar, criarPasta: true }, 'projetoCriado');
  assert.equal(ok, true);
  assert.ok(fs.statSync(pasta).isDirectory());

  const recarregado = cliente().snapshot();
  assert.equal(recarregado.onboarding, 'pendente');
  const [projeto] = recarregado.projetos;
  assert.equal(projeto.id, projetoId);
  assert.equal(projeto.pastaValida, true);
  assert.ok(projeto.agentes.some(a => a.papel === 'lider'));

  const pedido = { t: 'comando', onboarding: true, projetoId, texto: 'Explore o projeto', modo: 'revisar' };
  assert.equal((await app.enviar(pedido, 'onboardingPedido')).ok, false);
  assert.equal(banco.obterOnboarding(), 'pendente');
  const conta = { id: 'A', adapter: 'cli', comando: process.execPath, nome: 'Executável de teste' };
  assert.equal((await app.enviar({ t: 'testarConta', onboarding: true, conta }, 'resultadoTesteConta')).ok, true);
  assert.equal((await app.enviar({ t: 'salvarContasIa', onboarding: true, contas: [conta] }, 'contasIaAtualizadas')).ok, true);
  assert.equal(app.snapshot().iaConectada, true);

  // Exercita a fila e a revisão de uma tarefa sem pedir que um motor externo gere código.
  runtime.config.obterConfig().orquestracao.usarPrompter = false;
  assert.equal((await app.enviar({ ...pedido, projetoId: 'inexistente' }, 'onboardingPedido')).ok, false);
  assert.equal((await app.enviar(pedido, 'onboardingPedido')).ok, true);
  assert.equal(banco.listarExecucoesTarefas(projetoId)[0].prompt, pedido.texto);
  assert.equal(cliente().snapshot().onboarding, 'concluido');
  const reaberto = abrirBanco();
  try {
    assert.equal(reaberto.obterOnboarding(), 'concluido');
  } finally {
    reaberto.fechar();
  }
  const revisaoId = app.snapshot().projetos[0].revisaoAtiva.id;
  await app.enviar({ t: 'descartar', id: revisaoId }, 'snap');
  assert.equal(banco.listarExecucoesTarefas(projetoId)[0].status, 'discarded');
});

test('pular onboarding persiste no SQLite sem projetos e sobrevive a uma gravação de configuração', async t => {
  const { banco, abrirBanco, cliente } = criarFixture(t);
  const app = cliente();
  assert.equal((await app.enviar({ t: 'pularOnboarding' }, 'onboardingPulado')).ok, true);
  banco.salvarConfigCompleta(criarConfigLimpa());
  assert.equal(cliente().snapshot().onboarding, 'pulado');
  const reaberto = abrirBanco();
  try {
    assert.equal(reaberto.obterOnboarding(), 'pulado');
    assert.deepEqual(reaberto.carregarConfigCompleta().projetos, []);
  } finally {
    reaberto.fechar();
  }
});

test('revisão de prompt começa desmarcada e persiste ao ser marcada no Chat', async t => {
  const { cliente, abrirBanco } = criarFixture(t);
  const app = cliente();
  assert.equal(app.snapshot().configCompleta.orquestracao.revisaoPadrao, false);
  const alterado = await app.enviar({ t: 'definirRevisaoPadrao', valor: true }, 'snap');
  assert.equal(alterado.configCompleta.orquestracao.revisaoPadrao, true);
  const reaberto = abrirBanco();
  try {
    assert.equal(reaberto.carregarConfigCompleta().orquestracao.revisaoPadrao, true);
  } finally {
    reaberto.fechar();
  }
});
