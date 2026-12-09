import { MOTORES_SISTEMA_BLOQUEADOS } from '../config/agent-profiles.js';
import type { criarAdaptadoresIa } from './ai-adapters.js';
import type { criarExecutorCli } from './cli-runner.js';
import type { ContaConfig, ContaRuntime, McpConfig } from './project-runtime.js';

interface DependenciasConexoes {
  executorCli: Pick<ReturnType<typeof criarExecutorCli>, 'montarEnvCli' | 'procurarBinarioNoSistema' | 'execFileSeguro'>;
  CONTAS: Readonly<Record<string, ContaRuntime>>;
  ad: ReturnType<typeof criarAdaptadoresIa>;
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarServicoConexoes({ executorCli, CONTAS, ad }: DependenciasConexoes) {
  const { montarEnvCli, procurarBinarioNoSistema, execFileSeguro } = executorCli;

  function contaEstaPronta(c: ContaConfig) {
    if (!c || !c.adapter || c.adapter === 'demo') return false;
    if (c.adapter === 'cli') {
      const cmd = String(c.comando || '').trim();
      if (!cmd || MOTORES_SISTEMA_BLOQUEADOS.has(cmd)) return false;
      return Boolean(procurarBinarioNoSistema(cmd));
    }
    if (c.adapter === 'gemini' || c.adapter === 'openai' || c.adapter === 'anthropic') {
      return Boolean((c.apiKey && String(c.apiKey).trim()) || (c.chaveEnv && process.env[c.chaveEnv]));
    }
    if (c.adapter === 'ollama') {
      return Boolean(c.url && c.modelo);
    }
    return false;
  }

  function algumaIaConectada() {
    return Object.values(CONTAS).some(contaEstaPronta);
  }

  async function testarConta(cRaw: Partial<ContaConfig>) {
    const c = { ...cRaw, apiKey: String(cRaw.apiKey || (cRaw.id ? CONTAS[cRaw.id]?.apiKey : undefined) || '').trim() };
    const ini = Date.now(), ctrl = new AbortController();
    const tmr = setTimeout(() => ctrl.abort(new Error('Timeout (15s)')), 15000);
    try {
      if (c.adapter === 'cli') {
        const cmd = String(c.comando || '').trim();
        if (!cmd || MOTORES_SISTEMA_BLOQUEADOS.has(cmd)) throw new Error(`Executável CLI inválido: "${cmd}"`);
        const bin = procurarBinarioNoSistema(cmd);
        if (!bin) throw new Error(`Binário "${cmd}" não encontrado no PATH`);
        const ver = await new Promise<string>((ok, no) => {
          execFileSeguro(bin, ['--version'], { env: montarEnvCli(), timeout: 8000 }, (err, out, errOut) => {
            if (err && !out && !errOut) return no(new Error(`Falha ao invocar ${cmd}: ${err.message}`));
            ok(String(out || errOut || '').split(/\r?\n/)[0]?.trim().slice(0, 80) || '');
          });
        });

        return { id: c.id, ok: true, ms: Date.now() - ini, detalhe: `Conectado · ${bin}${ver ? ' (' + ver + ')' : ''}` };
      } else if (c.adapter === 'ollama') {
        const base = (c.url || 'http://localhost:11434').replace(/\/+$/, '');
        const r = await fetch(`${base}/api/tags`, { signal: ctrl.signal });
        if (!r.ok) throw new Error(`Ollama HTTP ${r.status}`);
        const j: { models?: unknown[] } = await r.json().catch(() => ({}));
        const qtd = Array.isArray(j.models) ? j.models.length : 0;

        return { id: c.id, ok: true, ms: Date.now() - ini, detalhe: `Conectado · Ollama ativo (${qtd} modelo(s) local)` };
      } else if (c.adapter === 'gemini' || c.adapter === 'openai' || c.adapter === 'anthropic') {
        const fn = ad[c.adapter];
        if (!fn) throw new Error('Adaptador inválido. Escolha CLI Local, Gemini, OpenAI, Anthropic ou Ollama.');
        const r = await fn('Responda apenas: CONECTADO', ctrl.signal, { ...c, maxTokens: 32 });

        return { id: c.id, ok: true, ms: Date.now() - ini, detalhe: `Conectado · ${r.texto.trim().slice(0, 90) || (c.modelo || c.adapter)}` };
      } else {
        throw new Error('Adaptador inválido. Escolha CLI Local, Gemini, OpenAI, Anthropic ou Ollama.');
      }
    } catch (err) {

      return { id: c.id, ok: false, ms: Date.now() - ini, detalhe: mensagemErro(err) };
    } finally {
      clearTimeout(tmr);
    }
  }

  async function testarMcp(m: Partial<McpConfig>) {
    const ini = Date.now();
    try {
      if (m.transporte === 'http') {
        if (!/^https?:\/\//i.test(String(m.url || ''))) throw new Error('URL HTTP/HTTPS inválida');
        const ctrl = new AbortController();
        const tmr = setTimeout(() => ctrl.abort(), 3500);
        try {
          const r = await fetch(m.url ?? '', { method: 'GET', signal: ctrl.signal });
          return { id: m.id, ok: r.status < 500, ms: Date.now() - ini, detalhe: `Endpoint respondeu HTTP ${r.status}` };
        } finally {
          clearTimeout(tmr);
        }
      } else {
        const bin = procurarBinarioNoSistema(m.comando ?? '');
        if (!bin) throw new Error(`Binário "${m.comando}" não encontrado no PATH`);
        return { id: m.id, ok: true, ms: Date.now() - ini, detalhe: `Executável pronto em ${bin}` };
      }
    } catch (err) {
      return { id: m.id, ok: false, ms: Date.now() - ini, detalhe: mensagemErro(err) };
    }
  }

  return { contaEstaPronta, algumaIaConectada, testarConta, testarMcp };
}
