import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { sanitizarTexto } from '../logging/logger.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarExecutorCli } from './cli-runner.js';

export type EventoCli = { tipo: 'comando' | 'stdout' | 'stderr' | 'resposta'; texto: string };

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
  conversa?: boolean;
  observar?: (evento: EventoCli) => void;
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
  constructor(readonly retryAfterMin: number | null = null, detalhe = 'Limite de uso ou cota atingida.', readonly codigo?: number) {
    super(detalhe);
  }
}
export class Cancelado extends Error {}

// O Codex mescla tabelas TOML. Ignorar a camada do usuário evita carregar seus MCPs.
const CODEX_CHAT_FLAGS = [
  '--ephemeral', '--ignore-user-config',
  '--disable', 'plugins', '--disable', 'apps',
  '--disable', 'shell_tool', '--disable', 'unified_exec',
  '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0'
];

function filtrarOpcoesCodex(args: readonly string[], conversa: boolean) {
  const filtrados: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (/^(?:--ask-for-approval|--sandbox|-a|-s)$/.test(arg)) {
      i++;
      continue;
    }
    if (/^(?:--(?:ask-for-approval|sandbox)=|-[as].)/.test(arg)
      || ['--approve-for-me', '--dangerously-bypass-approvals-and-sandbox', '--full-auto', '--yolo'].includes(arg)) continue;

    const configSeparada = arg === '-c' || arg === '--config';
    const config = configSeparada ? args[i + 1] : /^(?:--config=|-c=?)(.+)$/.exec(arg)?.[1];
    const chave = config?.split('=', 1)[0]?.trim();
    if (chave === 'approval_policy' || chave === 'sandbox_mode'
      || (conversa && (chave === 'mcp_servers' || chave?.startsWith('mcp_servers.')))) {
      if (configSeparada) i++;
      continue;
    }
    filtrados.push(arg);
    if (configSeparada && config !== undefined) filtrados.push(args[++i]!);
  }
  return filtrados;
}

export function descreverFalhaCli(motivo: string, stderr: string, stdout = '') {
  const diagnostico = sanitizarTexto(stripVTControlCharacters(stderr || stdout)).trim();
  const linhas = diagnostico.split(/\r?\n/).filter(linha => linha.trim());
  const erro = linhas.findIndex(linha => /\b(?:error|fatal|failed|quota|unauthorized)\b/i.test(linha));
  const trecho = erro >= 0 ? linhas[erro] : linhas.slice(-3).join('\n');
  return trecho ? `${motivo}\n${stderr.trim() ? 'stderr' : 'stdout'}\n${trecho.slice(0, 900)}` : motivo;
}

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
}: DependenciasAdaptadores) {
  function resolverCli(ef: ConfiguracaoAdaptador) {
    const ac = obterConfigAgentes();
    const cmdBase = String(ef.comando || '').trim();
    const nomeBin = path.basename(cmdBase).replace(/\.(?:exe|cmd|bat)$/i, '');
    const profile = perfis[ef.cliId || '']
      || Object.values(perfis).find(p => p.bin === nomeBin || (p.aliases || []).includes(nomeBin));
    const pref = profile ? (ac.preferencias?.[profile.id] || {}) : {};
    const cmdExec = String(pref.comando || cmdBase || profile?.bin || '').trim();
    const bloqueado = motoresBloqueados.has(cmdExec);
    const bin = bloqueado ? '' : executorCli.procurarBinarioComAliases(cmdExec, profile?.aliases || []).caminho;
    return { bin, cmdExec, bloqueado, profile, pref, ac };
  }

  function montarComandoFinalCli(ef: ConfiguracaoAdaptador, promptFull: string, cli: ReturnType<typeof resolverCli>) {
    const { bin, profile, pref, ac } = cli;
    const permEfetiva = (pref.permissoes && pref.permissoes !== 'herdar') ? pref.permissoes : (ac.permissoesPadrao || 'ask');
    const codex = profile?.id === 'codex';
    const codexChat = codex && ef.conversa === true;
    const agy = profile?.id === 'agy';
    const permFlags = codexChat ? ['--sandbox', 'read-only', '-c', 'approval_policy="never"']
      : ef.conversa && agy ? ['--mode', 'plan', '--disable-slash-commands']
      : (profile?.permissionFlags?.[permEfetiva] || []);
    const modelVal = String(pref.modelo || (ef.modelo && !ef.modelo.endsWith('-cli') ? ef.modelo : '') || '').trim();
    const modelFlags = (profile?.supportsModel && profile.modelFlag && modelVal) ? [profile.modelFlag, modelVal] : [];
    const effortVal = ef.conversa && (codex || agy) ? 'low' : String(pref.effort || '').trim();
    const effortFlags = codex
      ? (effortVal ? ['-c', `model_reasoning_effort=${JSON.stringify(effortVal)}`] : [])
      : (profile?.supportsEffort && profile.effortFlag && effortVal) ? [profile.effortFlag, effortVal] : [];
    const argsConfigurados = Array.isArray(pref.extraArgs) ? pref.extraArgs : [];
    const extraArgs = codex ? filtrarOpcoesCodex(argsConfigurados, codexChat) : argsConfigurados;
    const chatFlags = codexChat ? CODEX_CHAT_FLAGS : [];
    const promptFlags = Array.isArray(profile?.promptFlag) && profile.promptFlag.length
      ? profile.promptFlag
      : (Array.isArray(ef.args) && ef.args.length ? ef.args : ['-p']);

    // Evita duplicar subcomando (ex.: kiro-cli "chat" em full_access + promptFlag "chat")
    const managed = [...permFlags, ...modelFlags, ...effortFlags, ...extraArgs];
    const pfLimpo = promptFlags.filter(f => !(f === 'chat' && managed.includes('chat')));
    const finalArgs = [...managed, ...pfLimpo, ...chatFlags, codex ? '-' : promptFull];

    const permEnv = profile?.permissionEnv?.[permEfetiva] || {};
    const finalEnv = { ...executorCli.montarEnvCli(), ...permEnv, ...(pref.env || {}) };
    if (ef.mcpsAtivos?.length) finalEnv.AYLLU_MCPS_JSON = JSON.stringify(ef.mcpsAtivos);

    const comando = [
      path.basename(bin),
      ...permFlags,
      ...(modelFlags.length ? [modelFlags[0], '<modelo>'] : []),
      ...(effortFlags.length ? [effortFlags[0], '<esforço>'] : []),
      ...(extraArgs.length || !profile ? ['<opções configuradas>'] : []),
      ...(profile ? pfLimpo : []),
      ...chatFlags,
      codex ? '- [prompt via stdin]' : '<prompt>'
    ].join(' ');
    return { finalArgs, finalEnv, comando };
  }

  const cli: Adaptador = (p, sig, ef, cwdAlvo) => {
    return new Promise((ok, no) => {
      if (sig?.aborted) return no(sig.reason ?? new Cancelado());
      const promptFull = ef.promptSistema ? `${ef.promptSistema}\n\n${p}` : p;
      const resolvida = resolverCli(ef);
      const { bin, cmdExec, bloqueado, profile } = resolvida;
      if (bloqueado) {
        return no(new Error(`"${cmdExec}" é ferramenta de sistema e não pode ser usada como motor de IA`));
      }
      if (!bin) return no(new Error(`Binário "${cmdExec || 'CLI'}" não encontrado no PATH configurado (ENOENT).`));
      const cwdCheck = validarCwdProjetoSeguro(cwdAlvo, dataDir);
      if (!cwdCheck.ok || !cwdCheck.cwd) {
        return no(new Error(cwdCheck.erro || 'Diretorio de trabalho do projeto invalido ou nao autorizado.'));
      }
      const { finalArgs, finalEnv, comando } = montarComandoFinalCli(ef, promptFull, resolvida);
      const bloq = verificarComandoDestrutivo(`${cmdExec} ${finalArgs.slice(0, -1).join(' ')}`);
      if (bloq) return no(new Error(`Comando bloqueado pela política de Segurança (${bloq})`));
      ef.observar?.({ tipo: 'comando', texto: comando });
      const c = executorCli.spawnSeguro(bin, finalArgs, {
        cwd: cwdCheck.cwd, env: finalEnv, entrada: profile?.id === 'codex' ? promptFull : ''
      });
      const estruturado = profile?.id === 'codex' || profile?.id === 'agy';
      const limiteResposta = 512 * 1024;
      let resposta = '', respostaFinal = '', stderr = '', stdout = '', pendente = '', erroProtocolo = '';
      let erroSpawn: Error | undefined;
      const acrescentarResposta = (texto: string) => {
        const parte = texto.slice(0, limiteResposta - resposta.length);
        resposta += parte;
        if (parte) ef.observar?.({ tipo: 'resposta', texto: sanitizarTexto(stripVTControlCharacters(parte)) });
      };
      const lerEvento = (linha: string) => {
        try {
          const evento = JSON.parse(linha);
          if (evento.type === 'item.completed' && evento.item?.type === 'agent_message' && typeof evento.item.text === 'string') {
            respostaFinal = evento.item.text.slice(0, limiteResposta);
            acrescentarResposta((resposta ? '\n\n' : '') + evento.item.text);
          } else if (evento.event === 'step_update' && evento.step_update?.step_type === 'agent_response' && typeof evento.step_update.text_delta === 'string') {
            acrescentarResposta(evento.step_update.text_delta);
          } else if (evento.event === 'result') {
            if (evento.result?.status === 'ERROR') erroProtocolo = String(evento.result.error || 'Falha reportada pelo Antigravity.');
            else if (typeof evento.result?.response === 'string') {
              respostaFinal = evento.result.response.slice(0, limiteResposta);
              if (!resposta) acrescentarResposta(respostaFinal);
            }
          } else if (evento.type === 'turn.failed' || evento.type === 'error') {
            erroProtocolo = String(evento.error?.message || evento.message || 'Falha reportada pelo Codex.');
          } else if (evento.type === 'turn.completed') {
            erroProtocolo = ''; // O Codex pode reportar erros transitórios durante reconexões.
          }
        } catch { /* Diagnósticos fora do protocolo continuam visíveis no terminal. */ }
      };
      let encerramento: Promise<void> | undefined;
      const matar = () => { encerramento = executorCli.pararProcesso(c); };
      sig?.addEventListener('abort', matar, { once: true });
      c.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        ef.observar?.({ tipo: 'stdout', texto: sanitizarTexto(stripVTControlCharacters(chunk)) });
        stdout = (stdout + chunk).slice(-4000);
        if (!estruturado) { acrescentarResposta(chunk); return; }
        const linhas = (pendente + chunk).split('\n');
        pendente = (linhas.pop() || '').slice(-limiteResposta);
        for (const linha of linhas) if (linha.trim()) lerEvento(linha);
      });
      c.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-8000);
        ef.observar?.({ tipo: 'stderr', texto: sanitizarTexto(stripVTControlCharacters(chunk)) });
      });
      c.once('error', err => { erroSpawn = err; });
      c.on('close', async (code, signal) => {
        sig?.removeEventListener('abort', matar);
        if (pendente.trim()) lerEvento(pendente);
        if (sig?.aborted) {
          await encerramento;
          const motivo = sig.reason ?? new Cancelado();
          if (motivo instanceof Cancelado || motivo instanceof Limite || !stderr.trim()) return no(motivo);
          return no(new Error(descreverFalhaCli(String(motivo.message || motivo), stderr)));
        }
        const codigo = code ?? undefined;
        if (erroSpawn || code !== 0 || signal || erroProtocolo) {
          const causa = erroSpawn?.message || (signal ? `CLI encerrada por ${signal}.` : code ? `CLI encerrou com código ${code}.` : '');
          const mensagemProtocolo = sanitizarTexto(erroProtocolo).trim();
          const detalhe = [causa, mensagemProtocolo && !stderr.includes(mensagemProtocolo) ? mensagemProtocolo : ''].filter(Boolean).join(' ');
          const diagnostico = stderr + '\n' + (erroProtocolo || stdout);
          const falha = descreverFalhaCli(detalhe, stderr, estruturado && erroProtocolo ? '' : stdout);
          if (/\b429\b|(?:exceeded|exhausted|insufficient) quota|quota|rate.?limit|limit reached/i.test(diagnostico)) {
            return no(new Limite(extrairCooldownMinDeErro(diagnostico), falha, codigo));
          }
          return no(Object.assign(new Error(falha), { codigo }));
        }
        const texto = stripVTControlCharacters(respostaFinal || resposta);
        if (!texto.trim()) return no(new Error(descreverFalhaCli('A CLI terminou sem enviar uma resposta.', stderr, stdout)));
        ok({ texto, tokens: Math.ceil((promptFull.length + resposta.length) / 4) });
      });
    });
  };

  const adaptadores: Record<string, Adaptador | undefined> = { ...adaptadoresHttp, cli };
  return Object.assign(adaptadores, { resolverCli });
}
