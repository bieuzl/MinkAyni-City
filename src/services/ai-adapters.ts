import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarExecutorCli } from './cli-runner.js';

interface ConfiguracaoAdaptador {
  apiKey?: string;
  chaveEnv?: string;
  modelo?: string;
  url?: string;
  temperatura?: number;
  maxTokens?: number;
  promptSistema?: string;
  cliId?: string;
  comando?: string;
  args?: readonly string[];
  mcpsAtivos?: readonly object[];
}

type Adaptador = (
  prompt: string,
  signal: AbortSignal | undefined,
  config: ConfiguracaoAdaptador,
  cwd?: string
) => Promise<{ texto: string; tokens: number }>;

interface PerfilCli {
  id: string;
  bin: string;
  aliases?: readonly string[];
  promptFlag?: readonly string[];
  permissionFlags?: Readonly<Record<string, readonly string[]>>;
  permissionEnv?: Readonly<Record<string, NodeJS.ProcessEnv>>;
  supportsModel?: boolean;
  modelFlag?: string;
  supportsEffort?: boolean;
  effortFlag?: string;
}

interface PreferenciasCli {
  comando?: string;
  permissoes?: string;
  modelo?: string;
  effort?: string;
  extraArgs?: readonly string[];
  env?: NodeJS.ProcessEnv;
}

interface DependenciasAdaptadores {
  executorCli: Pick<ReturnType<typeof criarExecutorCli>, 'montarEnvCli' | 'procurarBinarioComAliases' | 'spawnSeguro' | 'pararProcesso'>;
  perfis: Readonly<Record<string, PerfilCli>>;
  obterConfigAgentes: () => {
    permissoesPadrao?: string;
    preferencias?: Readonly<Record<string, PreferenciasCli>>;
  };
  motoresBloqueados: ReadonlySet<string>;
  dataDir: string;
  verificarComandoDestrutivo: (comando: string) => string;
}

interface RespostaComErro {
  error?: { message?: string };
}

interface RespostaGemini extends RespostaComErro {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { totalTokenCount?: number };
}

interface RespostaOpenAI extends RespostaComErro {
  choices?: { message?: { content?: string } }[];
  usage?: { total_tokens?: number };
}

interface RespostaAnthropic extends RespostaComErro {
  content?: { text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

interface RespostaOllama {
  response?: string;
  eval_count?: number;
  prompt_eval_count?: number;
}

export class Limite extends Error {
  constructor(readonly retryAfterMin: number | null = null) {
    super('rate-limit');
  }
}
export class Cancelado extends Error {}

function extrairCooldownMinDeErro(texto: string) {
  const s = String(texto || '');
  const mMin = s.match(/(\d+)\s*(?:min|minute)/i);
  if (mMin) return Math.max(1, Math.min(60, Number(mMin[1])));
  const mSeg = s.match(/(?:retry[- ]after|try again in|wait|in)\s*:?\s*(\d+)\s*s/i);
  if (mSeg) return Math.max(1, Math.min(60, Math.ceil(Number(mSeg[1]) / 60)));
  return null;
}

const adaptadoresHttp: Record<'gemini' | 'openai' | 'anthropic' | 'ollama', Adaptador> = {
  async gemini(p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    if (!chave) throw new Error(`Chave ausente: cole sua API Key na conta ou defina ${ef.chaveEnv || 'GEMINI_API_KEY'} no ambiente`);
    const modelo = (ef.modelo || 'gemini-2.5-flash').trim();
    const baseRaw = String(ef.url || '').trim();
    const base = (baseRaw && /^https?:\/\//i.test(baseRaw) && !baseRaw.includes('localhost:11434')
      ? baseRaw
      : 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const body = {
      contents: [{ parts: [{ text: p }] }],
      generationConfig: { temperature: Number(ef.temperatura ?? 0.3), maxOutputTokens: Number(ef.maxTokens ?? 8192) },
      ...(ef.promptSistema ? { systemInstruction: { parts: [{ text: ef.promptSistema }] } } : {})
    };
    const r = await fetch(`${base}/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify(body), signal: sig
    });
    if (r.status === 429) throw new Limite();
    const j = await r.json().catch(() => ({})) as RespostaGemini;
    if (!r.ok) throw new Error(j?.error?.message ? `Gemini (${r.status}): ${j.error.message}` : `Gemini HTTP ${r.status}`);
    return { texto: j.candidates?.[0]?.content?.parts?.map(x => x.text).join('') ?? '', tokens: j.usageMetadata?.totalTokenCount ?? Math.ceil(p.length / 4) };
  },
  async openai(p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    const base = (ef.url && !ef.url.includes('localhost:11434') ? ef.url : 'https://api.openai.com/v1').replace(/\/+$/, '');
    const msgs = ef.promptSistema ? [{ role: 'system', content: ef.promptSistema }, { role: 'user', content: p }] : [{ role: 'user', content: p }];
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (chave) headers.authorization = `Bearer ${chave}`;
    const r = await fetch(`${base}/chat/completions`, {
      method: 'POST', headers,
      body: JSON.stringify({ model: ef.modelo || 'gpt-4o-mini', messages: msgs, temperature: Number(ef.temperatura ?? 0.3), max_tokens: Number(ef.maxTokens ?? 4096) }),
      signal: sig
    });
    if (r.status === 429) throw new Limite();
    const j = await r.json().catch(() => ({})) as RespostaOpenAI;
    if (!r.ok) throw new Error(j?.error?.message ? `OpenAI (${r.status}): ${j.error.message}` : `OpenAI HTTP ${r.status}`);
    return { texto: j.choices?.[0]?.message?.content ?? '', tokens: j.usage?.total_tokens ?? Math.ceil(p.length / 4) };
  },
  async anthropic(p, sig, ef) {
    const chave = String(ef.apiKey || (ef.chaveEnv ? process.env[ef.chaveEnv] : '') || '').trim();
    if (!chave) throw new Error(`Chave ausente: cole sua API Key ou defina ${ef.chaveEnv || 'ANTHROPIC_API_KEY'} no ambiente`);
    const base = (ef.url && !ef.url.includes('localhost:11434') ? ef.url : 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const body = {
      model: ef.modelo || 'claude-sonnet-4-20250514',
      max_tokens: Number(ef.maxTokens ?? 4096),
      temperature: Number(ef.temperatura ?? 0.3),
      messages: [{ role: 'user', content: p }],
      ...(ef.promptSistema ? { system: ef.promptSistema } : {})
    };
    const r = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': chave, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body), signal: sig
    });
    if (r.status === 429) throw new Limite();
    const j = await r.json().catch(() => ({})) as RespostaAnthropic;
    if (!r.ok) throw new Error(j?.error?.message ? `Anthropic (${r.status}): ${j.error.message}` : `Anthropic HTTP ${r.status}`);
    const txt = (j.content || []).map(x => x.text || '').join('');
    return { texto: txt, tokens: (j.usage?.input_tokens || 0) + (j.usage?.output_tokens || 0) || Math.ceil(p.length / 4) };
  },
  async ollama(p, sig, ef) {
    const body = {
      model: ef.modelo, prompt: p, stream: false,
      options: { temperature: Number(ef.temperatura ?? 0.3), num_predict: Number(ef.maxTokens ?? 4096) },
      ...(ef.promptSistema ? { system: ef.promptSistema } : {})
    };
    const r = await fetch((ef.url || 'http://localhost:11434').replace(/\/+$/, '') + '/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: sig
    });
    if (r.status === 429) throw new Limite();
    if (!r.ok) throw new Error('Ollama HTTP ' + r.status);
    const j = await r.json() as RespostaOllama;
    return { texto: j.response ?? '', tokens: (j.eval_count || 0) + (j.prompt_eval_count || 0) };
  },
};

export function criarAdaptadoresIa({
  executorCli,
  perfis,
  obterConfigAgentes,
  motoresBloqueados,
  dataDir,
  verificarComandoDestrutivo
}: DependenciasAdaptadores): Record<string, Adaptador | undefined> {
  function montarComandoFinalCli(ef: ConfiguracaoAdaptador, promptFull: string) {
    const ac = obterConfigAgentes();
    const cmdBase = String(ef.comando || '').trim();
    const profile = perfis[ef.cliId || '']
      || Object.values(perfis).find(p => p.bin === cmdBase || (p.aliases || []).includes(cmdBase))
      || null;
    const pref = profile ? (ac.preferencias?.[profile.id] || {}) : {};
    const cmdExec = String(pref.comando || cmdBase || profile?.bin || '').trim();
    const found = executorCli.procurarBinarioComAliases(cmdExec, profile?.aliases || []);
    const bin = found.caminho || cmdExec;

    const permEfetiva = (pref.permissoes && pref.permissoes !== 'herdar') ? pref.permissoes : (ac.permissoesPadrao || 'ask');
    const permFlags = (profile?.permissionFlags?.[permEfetiva] || []);
    const modelVal = String(pref.modelo || (ef.modelo && !ef.modelo.endsWith('-cli') ? ef.modelo : '') || '').trim();
    const modelFlags = (profile?.supportsModel && profile.modelFlag && modelVal) ? [profile.modelFlag, modelVal] : [];
    const effortVal = String(pref.effort || '').trim();
    const effortFlags = (profile?.supportsEffort && profile.effortFlag && effortVal) ? [profile.effortFlag, effortVal] : [];
    const extraArgs = Array.isArray(pref.extraArgs) && pref.extraArgs.length ? pref.extraArgs : [];
    const promptFlags = Array.isArray(profile?.promptFlag) && profile.promptFlag.length
      ? profile.promptFlag
      : (Array.isArray(ef.args) && ef.args.length ? ef.args : ['-p']);

    // Evita duplicar subcomando (ex.: kiro-cli "chat" em full_access + promptFlag "chat")
    const managed = [...permFlags, ...modelFlags, ...effortFlags, ...extraArgs];
    const pfLimpo = promptFlags.filter(f => !(f === 'chat' && managed.includes('chat')));
    const finalArgs = [...managed, ...pfLimpo, promptFull];

    const permEnv = profile?.permissionEnv?.[permEfetiva] || {};
    const finalEnv = { ...executorCli.montarEnvCli(), ...permEnv, ...(pref.env || {}) };
    if (ef.mcpsAtivos?.length) finalEnv.AYLLU_MCPS_JSON = JSON.stringify(ef.mcpsAtivos);

    return { bin, cmdExec, finalArgs, finalEnv };
  }

  const cli: Adaptador = (p, sig, ef, cwdAlvo) => {
    return new Promise((ok, no) => {
      if (sig?.aborted) return no(sig.reason ?? new Cancelado());
      const promptFull = ef.promptSistema ? `${ef.promptSistema}\n\n${p}` : p;
      const { bin, cmdExec, finalArgs, finalEnv } = montarComandoFinalCli(ef, promptFull);
      if (motoresBloqueados.has(cmdExec)) {
        return no(new Error(`"${cmdExec}" é ferramenta de sistema e não pode ser usada como motor de IA`));
      }
      const cwdCheck = validarCwdProjetoSeguro(cwdAlvo, dataDir);
      if (!cwdCheck.ok || !cwdCheck.cwd) {
        return no(new Error(cwdCheck.erro || 'Diretorio de trabalho do projeto invalido ou nao autorizado.'));
      }
      const bloq = verificarComandoDestrutivo(`${cmdExec} ${finalArgs.slice(0, -1).join(' ')}`);
      if (bloq) return no(new Error(`Comando bloqueado pela política de Segurança (${bloq})`));
      const c = executorCli.spawnSeguro(bin, finalArgs, { cwd: cwdCheck.cwd, env: finalEnv });
      let o = '', e = '';
      let encerramento: Promise<void> | undefined;
      const matar = () => { encerramento = executorCli.pararProcesso(c); };
      sig?.addEventListener('abort', matar, { once: true });
      c.stdout.on('data', d => o += d);
      c.stderr.on('data', d => e += d);
      c.on('error', err => { sig?.removeEventListener('abort', matar); no(err); });
      c.on('close', async (code, signal) => {
        sig?.removeEventListener('abort', matar);
        if (sig?.aborted) {
          await encerramento;
          return no(sig.reason ?? new Cancelado());
        }
        if (signal) return no(new Cancelado());
        if (/quota|rate.?limit|limit reached|429/i.test(e + o.slice(-500))) return no(new Limite(extrairCooldownMinDeErro(e + o.slice(-500))));
        if (code !== 0) return no(new Error((e || o || `CLI encerrou com código ${code}`).trim().slice(-300)));
        ok({ texto: o, tokens: Math.ceil((promptFull.length + o.length) / 4) });
      });
    });
  };

  return { ...adaptadoresHttp, cli };
}
