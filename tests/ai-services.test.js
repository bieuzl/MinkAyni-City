import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarAdaptadoresIa, Limite } from '../build-ts/src/services/ai-adapters.js';
import { criarExecutorCli } from '../build-ts/src/services/cli-runner.js';
import { AGENT_PROFILES } from '../build-ts/src/config/agent-profiles.js';

function criarFixture(t, perfis = {}, preferencias = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-ai-services-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const dataDir = path.join(raiz, 'dados');
  const cwd = path.join(raiz, 'projeto');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(cwd);
  const executorCli = criarExecutorCli({ homeDir: raiz, obterExtraPath: () => '' });
  const comandosVerificados = [];
  const ad = criarAdaptadoresIa({
    executorCli,
    perfis,
    obterConfigAgentes: () => ({ preferencias }),
    motoresBloqueados: new Set(['git']),
    dataDir,
    verificarComandoDestrutivo: comando => {
      comandosVerificados.push(comando);
      return comando.endsWith(' --bloqueado') ? 'regra do teste' : '';
    }
  });
  return { ad, cwd, dataDir, executorCli, comandosVerificados };
}

test('adaptadores HTTP preservam endpoint, parâmetros, sinal e leitura da resposta', async t => {
  const { ad } = criarFixture(t);
  const { signal } = new AbortController();
  const casos = [
    ['gemini', '/models/modelo%2Fteste:generateContent', { 'x-goog-api-key': 'segredo' },
      { contents: [{ parts: [{ text: 'Pergunta' }] }], generationConfig: { temperature: 0.5, maxOutputTokens: 120 },
        systemInstruction: { parts: [{ text: 'Sistema' }] } },
      { candidates: [{ content: { parts: [{ text: 'O' }, { text: 'i' }] } }], usageMetadata: { totalTokenCount: 7 } }],
    ['openai', '/chat/completions', { authorization: 'Bearer segredo' },
      { model: 'modelo/teste', messages: [{ role: 'system', content: 'Sistema' }, { role: 'user', content: 'Pergunta' }],
        temperature: 0.5, max_tokens: 120 },
      { choices: [{ message: { content: 'Oi' } }], usage: { total_tokens: 7 } }],
    ['anthropic', '/messages', { 'x-api-key': 'segredo', 'anthropic-version': '2023-06-01' },
      { model: 'modelo/teste', max_tokens: 120, temperature: 0.5, messages: [{ role: 'user', content: 'Pergunta' }], system: 'Sistema' },
      { content: [{ text: 'Oi' }], usage: { input_tokens: 3, output_tokens: 4 } }],
    ['ollama', '/api/generate', {},
      { model: 'modelo/teste', prompt: 'Pergunta', stream: false, options: { temperature: 0.5, num_predict: 120 }, system: 'Sistema' },
      { response: 'Oi', prompt_eval_count: 3, eval_count: 4 }]
  ];
  for (const [provedor, endpoint, headers, body, resposta] of casos) {
    await t.test(provedor, async sub => {
      const fetchMock = sub.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url, 'https://ia.example.test' + endpoint);
        assert.equal(options.method, 'POST');
        assert.equal(options.signal, signal);
        assert.deepEqual(options.headers, { 'content-type': 'application/json', ...headers });
        assert.deepEqual(JSON.parse(options.body), body);
        return new Response(JSON.stringify(resposta));
      });
      const resultado = await ad[provedor]('Pergunta', signal, {
        url: 'https://ia.example.test/', apiKey: ' segredo ',
        modelo: 'modelo/teste', promptSistema: 'Sistema', temperatura: 0.5, maxTokens: 120
      });
      assert.deepEqual(resultado, { texto: 'Oi', tokens: 7 });
      assert.equal(fetchMock.mock.callCount(), 1);
    });
  }
});

test('adaptador HTTP propaga o motivo do abort e mantém o erro de rate limit', async t => {
  const { ad } = criarFixture(t);
  const ctrl = new AbortController();
  const timeout = new Error('Timeout (15s)');
  const fetchMock = t.mock.method(globalThis, 'fetch', (_url, { signal }) => {
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const rejeicao = assert.rejects(ad.openai('Pergunta', ctrl.signal, {}), err => err === timeout);
  ctrl.abort(timeout);
  await rejeicao;

  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(ad.openai('Pergunta', undefined, {}), Limite);
});

test('adaptador CLI valida o projeto e o comando, e passa o prompt como argumento literal', async t => {
  const { ad, cwd, dataDir, executorCli, comandosVerificados } = criarFixture(t);
  const script = 'process.stdout.write(process.argv[1])';
  const config = { comando: process.execPath, args: ['-e', script, '--'], promptSistema: 'Sistema' };
  await assert.rejects(ad.cli('Pergunta', undefined, config, dataDir), /diretorio de trabalho nao pode apontar/);
  await assert.rejects(ad.cli('Pergunta', undefined, { comando: 'git' }, cwd), /ferramenta de sistema/);
  await assert.rejects(ad.cli('Pergunta', undefined, { ...config, args: ['--bloqueado'] }, cwd), /regra do teste/);
  assert.equal(executorCli.contarFilhos(), 0);

  const texto = 'Sistema\n\nPergunta "com aspas" & barra | espaço';
  assert.deepEqual(await ad.cli(texto.split('\n\n')[1], undefined, config, cwd), {
    texto, tokens: Math.ceil(texto.length * 2 / 4)
  });
  assert.equal(comandosVerificados.at(-1), `${process.execPath} -e ${script} --`);
  assert.equal(executorCli.contarFilhos(), 0);
});

test('adaptador CLI encerra o filho por AbortController e mantém o motivo original', async t => {
  const { ad, cwd, executorCli } = criarFixture(t);
  const ctrl = new AbortController();
  const timeout = new Error('Timeout (15s)');
  const config = { comando: process.execPath, args: ['-e', 'setTimeout(() => {}, 5000)', '--'] };
  const rejeicao = assert.rejects(ad.cli('Pergunta', ctrl.signal, config, cwd), err => err === timeout);
  const filhosAntesDoAbort = executorCli.contarFilhos();
  ctrl.abort(timeout);
  await rejeicao;
  assert.equal(filhosAntesDoAbort, 1);
  assert.equal(executorCli.contarFilhos(), 0);

  await assert.rejects(ad.cli('Pergunta', ctrl.signal, config, cwd), err => err === timeout);
  assert.equal(executorCli.contarFilhos(), 0);
});

test('timeout da CLI mantém o diagnóstico já recebido de stderr', async t => {
  const { ad, cwd } = criarFixture(t);
  const ctrl = new AbortController();
  const comando = process.execPath;
  await assert.rejects(ad.cli('Pergunta', ctrl.signal, {
    comando,
    args: ['-e', 'process.stderr.write("Aguardando conexão"); setInterval(() => {}, 1000)', '--'],
    observar(evento) {
      if (evento.tipo === 'stderr') ctrl.abort(new Error('Tempo limite excedido'));
    }
  }, cwd), /Tempo limite excedido\nstderr\nAguardando conexão/);
});

test('Codex recebe o prompt em stdin e Codex e Antigravity publicam somente respostas no Chat', async t => {
  const codexPrefs = {
    effort: 'high',
    permissoes: 'agent_own',
    extraArgs: [
      '--ask-for-approval', 'on-request', '--sandbox=danger-full-access',
      '--approve-for-me', '-c', 'approval_policy="on-request"',
      '-c', 'mcp_servers.exemplo.enabled=true', '--strict-config'
    ]
  };
  const { ad, cwd, executorCli } = criarFixture(t, AGENT_PROFILES, { codex: codexPrefs });
  const spawn = executorCli.spawnSeguro;
  const entradas = [];
  const simulacoes = {
    codex: [
      { type: 'item.completed', item: { type: 'reasoning', text: 'raciocínio' } },
      { type: 'item.completed', item: { type: 'agent_message', text: 'Olá, Codex!' } }
    ],
    agy: [
      { event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Olá, ' } },
      { event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Antigravity!' } },
      { event: 'result', result: { status: 'SUCCESS', response: 'Olá, Antigravity!' } }
    ]
  };
  t.mock.method(executorCli, 'spawnSeguro', (bin, args, opts) => {
    const codex = args.includes('exec');
    const linhas = simulacoes[codex ? 'codex' : 'agy'].map(evento => JSON.stringify(evento)).join('\n');
    const script = [
      'let entrada = ""; process.stdin.setEncoding("utf8").on("data", parte => entrada += parte);',
      'process.stdin.on("end", () => {',
      'process.stderr.write(entrada);',
      'const json = process.argv[1]; process.stdout.write(json.slice(0, 13));',
      'setTimeout(() => process.stdout.write(json.slice(13)), 30); });'
    ].join(' ');
    entradas.push({ args, entrada: opts.entrada });
    return spawn(bin, ['-e', script, '--', linhas], opts);
  });
  for (const [cliId, esperado] of [['codex', 'Olá, Codex!'], ['agy', 'Olá, Antigravity!']]) {
    const eventos = [];
    const resultado = await ad.cli('Qual IA é você?', undefined, {
      cliId, comando: process.execPath, conversa: true, observar: evento => eventos.push(evento)
    }, cwd);
    assert.equal(resultado.texto, esperado);
    assert.equal(eventos.filter(e => e.tipo === 'resposta').map(e => e.texto).join(''), esperado);
    assert.ok(eventos.filter(e => e.tipo === 'stdout').length >= 2);
    assert.equal(eventos.some(e => e.tipo === 'comando' && e.texto.includes('Qual IA')), false);
  }
  assert.equal(entradas[0].args.at(-1), '-');
  assert.equal(entradas[0].entrada, 'Qual IA é você?');
  assert.deepEqual(entradas[0].args.slice(0, 4), ['--sandbox', 'read-only', '-c', 'approval_policy="never"']);
  assert.ok(entradas[0].args.includes('model_reasoning_effort="low"'));
  assert.ok(entradas[0].args.includes('--strict-config'));
  assert.ok(!entradas[0].args.some(arg => /on-request|--ask-for-approval|--approve-for-me|danger-full-access|^mcp_servers\./.test(arg)));
  assert.deepEqual(entradas[0].args.slice(entradas[0].args.indexOf('--ephemeral'), -1), [
    '--ephemeral', '--ignore-user-config',
    '--disable', 'plugins', '--disable', 'apps',
    '--disable', 'shell_tool', '--disable', 'unified_exec',
    '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0'
  ]);
  assert.equal(entradas[1].args.at(-1), 'Qual IA é você?');
  assert.equal(entradas[1].entrada, '');

  for (const permissoes of ['herdar', 'ask', 'approve_for_me', 'full_access', 'agent_own']) {
    codexPrefs.permissoes = permissoes;
    await ad.cli('Corrija o bug', undefined, { cliId: 'codex', comando: process.execPath }, cwd);
    const { args } = entradas.at(-1);
    assert.deepEqual(args.slice(0, 4), ['--sandbox', 'workspace-write', '-c', 'approval_policy="never"'], permissoes);
    assert.ok(!args.some(arg => /on-request|--ask-for-approval|--approve-for-me|danger-full-access/.test(arg)), permissoes);
    assert.ok(args.includes('model_reasoning_effort="high"'), permissoes);
    assert.ok(args.includes('mcp_servers.exemplo.enabled=true'), permissoes);
    assert.ok(!args.includes('--ephemeral') && !args.includes('--ignore-user-config') && !args.includes('--disable'), permissoes);
  }
});
