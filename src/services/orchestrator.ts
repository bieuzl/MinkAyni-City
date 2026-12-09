import fs from 'node:fs';
import path from 'node:path';
import { Cancelado, Limite, type criarAdaptadoresIa } from './ai-adapters.js';
import type { criarExecutorCli } from './cli-runner.js';
import { gitInicializado, type criarServicoGit } from './git.js';
import { tokenizarComandoSeguro, type analisarComandoDestrutivo, type GerenciadorAprovacaoComandos } from '../security/commandGuard.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import {
  INSTRUCAO_ARQ, lerContextoProjeto, listarArquivosDir, listarArtefatosProjeto,
  listarInstrucoesProjeto, mdProjeto, salvarArquivosProjeto
} from './project-files.js';
import { criarFilaProjeto, type PedidoProjeto } from './project-queue.js';
import type { AgenteRuntime, ContaRuntime, EstatisticasProjetos, LogProjeto, McpConfig, ProjetoRuntime, Skill } from './project-runtime.js';

interface OpcoesOrquestracao {
  tetoTokensPadrao: number;
  cooldownMinPadrao: number;
  descansoAutoRateLimit: boolean;
  limiarExausto?: number;
  limiarCansado?: number;
  timeoutExecucaoSeg?: number;
  incluirArquivosContexto?: boolean;
  limiteContextoKb?: number;
  regrasRoteamento?: { palavras: string; sala: string }[];
  fallbackEntreSalas?: boolean;
  incluirEstadoBriefing?: boolean;
  incluirGitBriefing?: boolean;
  commitsBriefing?: number;
  usarPrompter?: boolean;
  usarQA?: boolean;
}

interface OpcoesFluxo {
  injetarAgentesMd?: boolean;
  injetarSkillsSetor?: boolean;
  salvarArtefatosHistorico?: boolean;
  comandoPosEntrega?: string;
  verificacaoPosEntrega?: boolean;
}

interface ExecucaoTarefa {
  id: string;
  projectId: string;
  prompt: string;
  status: 'running' | 'discarded' | 'completed' | 'cancelled' | 'failed';
  createdAt: number;
  finishedAt?: number;
  duracaoMs?: number;
  agenteId?: string;
  agenteNome?: string;
  arquivos?: string[];
  entregaArquivo?: string;
}

interface DependenciasOrquestrador {
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  CONTAS: Readonly<Record<string, ContaRuntime>>;
  obterConfig: () => { permitirEscritaApi?: boolean; checkpointGit?: boolean; prefixoCommit?: string };
  orq: () => OpcoesOrquestracao;
  flux: () => OpcoesFluxo;
  seg: () => { aprovarComandosTerminal: boolean };
  estatisticas: EstatisticasProjetos;
  skillsLista: () => Skill[];
  mcpsLista: () => McpConfig[];
  DIRETRIZES_SETOR: Readonly<Record<string, string>>;
  ad: ReturnType<typeof criarAdaptadoresIa>;
  git: ReturnType<typeof criarServicoGit>;
  sh: ReturnType<typeof criarExecutorCli>['executarCliTexto'];
  analisarComando: (comando: string) => ReturnType<typeof analisarComandoDestrutivo>;
  aprovacoesCmd: Pick<GerenciadorAprovacaoComandos, 'solicitar'>;
  dataDir: string;
  blockedRoots: string[];
  persistirConfigDisco: () => void;
  db: {
    registrarMensagemChat: (item: { projectId: string; autor: string; sala: string; tipo: string; mensagem: string; hora: string }) => void;
    registrarExecucaoTarefa: (execucao: ExecucaoTarefa) => void;
  };
  send: (evento: { t: string } & Record<string, unknown>) => void;
  snap: () => void;
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarOrquestradorProjetos({
  PROJETOS, CONTAS, obterConfig, orq, flux, seg, estatisticas, skillsLista, mcpsLista,
  DIRETRIZES_SETOR, ad, git, sh, analisarComando, aprovacoesCmd, dataDir, blockedRoots,
  persistirConfigDisco, db, send, snap
}: DependenciasOrquestrador) {
  let revSeq = 0;
  const pend = new Map<number, (prompt: string | null) => void>();

  function resolverRevisao(id: number, prompt: string | null) {
    pend.get(id)?.(prompt);
    pend.delete(id);
  }

  const limiteEfetivo = (a: AgenteRuntime) => (a.modoLimite === 'personalizado' ? Number(a.limite || 0) : Number(orq().tetoTokensPadrao || 0));
  const cooldownEfetivoMin = (a: AgenteRuntime) => (a.modoLimite === 'personalizado' ? Math.max(1, Number(a.resetMin ?? 5)) : Math.max(1, Number(orq().cooldownMinPadrao ?? 5)));
  const autoRateLimitEfetivo = (a: AgenteRuntime) => (a.modoLimite === 'personalizado' ? a.descansoAutoRateLimit !== false : orq().descansoAutoRateLimit !== false);
  const energia = (a: AgenteRuntime) => {
    const lim = limiteEfetivo(a);
    return lim > 0 ? Math.max(0, Math.round(100 - (a.usados / lim) * 100)) : 100;
  };

  const pubAgente = (a: AgenteRuntime) => ({
    id: a.id,
    projetoId: a.projetoId,
    nome: a.nome,
    papel: a.papel,
    especializacao: a.especializacao || '',
    sala: a.sala,
    conta: a.conta,
    adapterProprio: a.adapter || '',
    modeloProprio: a.modelo || '',
    promptSistema: a.promptSistema || '',
    skills: Array.isArray(a.skills) ? [...a.skills] : [],
    estado: a.estado,
    energia: energia(a),
    usados: a.usados,
    limite: a.limite || 0,
    limiteEfetivo: limiteEfetivo(a),
    resetMin: a.resetMin ?? 5,
    modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
    descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
    acordaEm: a.acordaEm,
    visual: a.visual,
    mudancaEm: a.mudancaEm,
    duracaoUltimaMs: a.duracaoUltimaMs,
    statusTipo: a.statusTipo,
    statusTexto: a.statusTexto,
    ultimaEntrega: a.ultimaEntrega
  });

  function serializarProjeto(rt: ProjetoRuntime) {
    const agentes = Object.values(rt.A).map(pubAgente);
    return {
      id: rt.id,
      lote: rt.lote,
      nome: rt.nome,
      cor: rt.cor,
      pasta: rt.pasta,
      porte: rt.porte,
      comandoSetup: rt.comandoSetup || '',
      comandoPosEntrega: rt.comandoPosEntrega || '',
      checkpointGit: rt.checkpointGit,
      gitInicializado: gitInicializado(rt),
      gitInfo: rt.gitInfo || { inicializado: gitInicializado(rt), branch: '', alterados: [], commits: [] },
      worktrees: rt.worktreesCache || [],
      instrucoesDetectadas: listarInstrucoesProjeto(rt),
      artefatosRecentes: listarArtefatosProjeto(rt),
      arquivos: listarArquivosDir(rt.WD),
      salas: Object.values(rt.SALAS),
      agentes,
      logs: rt.logs.slice(-60),
      precisamDeVoce: rt.revisaoAtiva ? 1 : 0,
      revisaoAtiva: rt.revisaoAtiva,
      filaTamanho: rt.fila.length,
      trabalhandoQtd: agentes.filter(a => a.estado === 'trabalhando').length,
      dormindoQtd: agentes.filter(a => a.estado === 'dormindo').length,
      estadoProjeto: rt.estado
    };
  }

  function registrarAtividade(rt: ProjetoRuntime, msg: string, agId: string, tipo = 'info') {
    const ag = rt.A[agId];
    const salaNome = ag ? (rt.SALAS[ag.sala]?.nome || ag.sala) : rt.nome;
    const item = {
      projetoId: rt.id,
      projetoNome: rt.nome,
      h: new Date().toLocaleTimeString('pt-BR'),
      ts: Date.now(),
      id: agId || 'sistema',
      nome: ag ? ag.nome : (agId === 'voce' ? 'Você' : 'Sistema'),
      conta: ag ? ag.conta : '',
      salaNome,
      tipo,
      msg
    };
    rt.logs.push(item);
    if (rt.logs.length > 180) rt.logs.shift();
    db.registrarMensagemChat({
      projectId: rt.id,
      autor: item.nome,
      sala: item.salaNome,
      tipo: item.tipo,
      mensagem: item.msg,
      hora: item.h
    });
    send({ t: 'log', ...item });
  }

  function definirEstado(a: AgenteRuntime, novoEstado: string, statusTipo: string, statusTexto: string) {
    if (a.estado !== novoEstado) a.mudancaEm = Date.now();
    a.estado = novoEstado;
    if (statusTipo) a.statusTipo = statusTipo;
    if (statusTexto) a.statusTexto = statusTexto;
  }

  function dorme(rt: ProjetoRuntime, a: AgenteRuntime, motivo = 'recolheu-se ao Dormitório para cooldown', cooldownOverrideMin: number | null = null) {
    if (a.estado === 'dormindo') return;
    const lim = limiteEfetivo(a);
    if (lim > 0) a.usados = Math.max(a.usados, lim);
    const mins = cooldownOverrideMin ? Math.max(1, Number(cooldownOverrideMin)) : cooldownEfetivoMin(a);
    a.acordaEm = Date.now() + mins * 60000;
    definirEstado(a, 'dormindo', 'sleep', `Cooldown no Dormitório (${mins} min)`);
    registrarAtividade(rt, `${a.nome} ${motivo}`, a.id, 'sleep');
    snap();
  }

  function acorda(rt: ProjetoRuntime, a: AgenteRuntime, manual = false) {
    a.usados = 0;
    a.acordaEm = null;
    definirEstado(a, 'ocioso', 'idle', 'Aguardando instruções');
    if (manual) registrarAtividade(rt, `${a.nome} foi acordado manualmente`, a.id, 'ok');
    snap();
  }

  function atualizarEnergiaAposExecucao(rt: ProjetoRuntime, a: AgenteRuntime) {
    const e = energia(a);
    const lim = limiteEfetivo(a);
    if (lim > 0 && e <= 0) {
      dorme(rt, a, `atingiu o teto de segurança (${lim.toLocaleString('pt-BR')} tok) e recolheu-se ao Dormitório`);
      return;
    }
    const limEx = Number(orq().limiarExausto ?? 20);
    const limCa = Number(orq().limiarCansado ?? 50);
    const novo = e <= limEx ? 'exausto' : e <= limCa ? 'cansado' : 'ocioso';
    if (a.estado !== novo) a.mudancaEm = Date.now();
    a.estado = novo;
    if (novo === 'cansado' && a.statusTipo !== 'ok') {
      a.statusTipo = 'warn';
      a.statusTexto = `Pausa para café na Copa (${e}%)`;
    } else if (novo === 'exausto') {
      a.statusTipo = 'warn';
      a.statusTexto = `Exausto (${e}%) · prestes a dormir`;
    }
    snap();
  }

  function ciclarProjetos(limpezaAutoMin: number) {
    for (const rt of PROJETOS.values()) {
      for (const a of Object.values(rt.A)) {
        if (a.estado === 'dormindo' && a.acordaEm && Date.now() >= a.acordaEm) acorda(rt, a, false);
      }
      const minLimp = Number(limpezaAutoMin || 0);
      if (minLimp > 0 && rt.logs.length > 10) {
        const corte = Date.now() - minLimp * 60000;
        rt.logs = rt.logs.filter(l => l.ts >= corte);
      }
    }
  }

  const cfgEfetiva = (a: AgenteRuntime) => {
    const c: Partial<ContaRuntime> = CONTAS[a.conta] || Object.values(CONTAS)[0] || {};
    const partes = [];
    if (a.promptSistema) partes.push(a.promptSistema.trim());
    const todasSkills = skillsLista();
    const globais = todasSkills.filter(s => s.ativa && s.global);
    const idsGlobais = new Set(globais.map(s => s.id));
    const idsAg = Array.isArray(a.skills) ? a.skills : [];
    const especificas = todasSkills.filter(s => s.ativa && idsAg.includes(s.id) && !idsGlobais.has(s.id));

    if (globais.length) {
      partes.push('### Skills Globais Ativas\n' + globais.map(s => `- **${s.titulo}**:\n${s.conteudo}`).join('\n\n'));
    }
    if (especificas.length) {
      partes.push('### Skills Específicas do Agente\n' + especificas.map(s => `- **${s.titulo}**:\n${s.conteudo}`).join('\n\n'));
    }
    const mcpsAtivos = mcpsLista().filter(m => m.ativo && (m.escopo === 'global' || m.escopo === a.projetoId));
    if (mcpsAtivos.length) {
      partes.push('### Servidores MCP Disponíveis\n' + mcpsAtivos.map(m => `- **${m.nome}** (${m.transporte}${m.descricao ? ' — ' + m.descricao : ''})`).join('\n'));
    }
    const diretriz = DIRETRIZES_SETOR[a.sala];
    if (flux().injetarSkillsSetor !== false && diretriz) {
      partes.push(diretriz);
    }
    const promptSis = partes.join('\n\n');
    const adEf = a.adapter || c.adapter || '';
    const urlPadrao = adEf === 'gemini'
      ? 'https://generativelanguage.googleapis.com/v1beta'
      : (adEf === 'anthropic'
        ? 'https://api.anthropic.com/v1'
        : (adEf === 'openai' ? 'https://api.openai.com/v1' : 'http://localhost:11434'));
    return {
      contaId: c.id || a.conta || '',
      cliId: c.cliId || '',
      adapter: adEf,
      modelo: a.modelo || c.modelo || '',
      chaveEnv: a.chaveEnv || c.chaveEnv || (adEf === 'anthropic' ? 'ANTHROPIC_API_KEY' : (adEf === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY')),
      apiKey: String(a.apiKey || c.apiKey || '').trim(),
      url: a.url || c.url || urlPadrao,
      comando: a.comando || c.comando || '',
      args: a.args || c.args || [],
      temperatura: a.temperatura ?? c.temperatura ?? 0.3,
      maxTokens: a.maxTokens ?? c.maxTokens ?? 8192,
      promptSistema: promptSis,
      mcpsAtivos
    };
  };

  async function rodaNoProjeto(rt: ProjetoRuntime, a: AgenteRuntime, p: string, descCurta: string, parentSig: AbortSignal) {
    const limEf = limiteEfetivo(a);
    if (limEf > 0 && energia(a) <= 0) {
      dorme(rt, a, `atingiu o teto de segurança (${limEf.toLocaleString('pt-BR')} tok) e recolheu-se ao Dormitório`);
      throw new Limite();
    }
    const contaObj = CONTAS[a.conta];
    if (contaObj?.orcamentoTokens && contaObj.orcamentoTokens > 0 && contaObj.tokensUsados >= contaObj.orcamentoTokens) {
      dorme(rt, a, `pausou pois o orçamento da ${contaObj.nome} esgotou`);
      throw new Limite();
    }

    const ctrl = new AbortController();
    const propaga = () => ctrl.abort(parentSig.reason ?? new Cancelado());
    if (parentSig.aborted) throw (parentSig.reason ?? new Cancelado());
    parentSig.addEventListener('abort', propaga, { once: true });

    const timeoutMs = Math.max(15, Number(orq().timeoutExecucaoSeg || 180)) * 1000;
    const timer = setTimeout(() => ctrl.abort(new Error(`Timeout (${orq().timeoutExecucaoSeg || 180}s)`)), timeoutMs);

    a.ctrl = ctrl;
    const inicio = Date.now();
    try {
      const ef = cfgEfetiva(a);
      definirEstado(a, 'trabalhando', 'work', descCurta);
      registrarAtividade(rt, descCurta, a.id, 'work');
      snap();
      const fn = ad[ef.adapter];
      if (!fn) throw new Error('Nenhuma IA real configurada para esta conta. Conecte um motor em Motores IA.');
      const r = await fn(p, ctrl.signal, ef, rt.WD);
      ctrl.signal.throwIfAborted();
      a.usados += r.tokens;
      if (contaObj) contaObj.tokensUsados += r.tokens;
      const durMs = Date.now() - inicio;
      const seg = Math.max(1, Math.round(durMs / 1000));
      a.duracaoUltimaMs = durMs;
      estatisticas.tarefasConcluidas += 1;
      estatisticas.tempoTotalMs += durMs;
      estatisticas.tokensTotais += r.tokens;
      a.ultimaEntrega = r.texto.slice(0, 1600);
      a.statusTipo = 'ok';
      a.statusTexto = `Concluiu em ${seg}s`;
      registrarAtividade(rt, `Concluiu em ${seg}s`, a.id, 'ok');
      return r.texto;
    } catch (e) {
      const motivo: unknown = ctrl.signal.aborted ? (ctrl.signal.reason ?? new Cancelado()) : e;
      if (motivo instanceof Limite) {
        if (autoRateLimitEfetivo(a)) {
          dorme(rt, a, 'entrou em cooldown automático por rate limit / cota (429)', motivo.retryAfterMin);
        } else {
          registrarAtividade(rt, `${a.nome} recebeu rate limit (429) — sinalizando troca de bastão`, a.id, 'warn');
        }
      }
      else if (motivo instanceof Cancelado) { a.statusTipo = 'idle'; a.statusTexto = 'Interrompido · aguardando instruções'; }
      else { a.statusTipo = 'warn'; a.statusTexto = 'Erro: ' + mensagemErro(motivo).slice(0, 60); }
      throw motivo;
    } finally {
      clearTimeout(timer);
      parentSig.removeEventListener('abort', propaga);
      a.ctrl = null;
      if (a.estado === 'trabalhando') {
        a.estado = 'ocioso';
        a.mudancaEm = Date.now();
        atualizarEnergiaAposExecucao(rt, a);
      }
    }
  }

  function sugerirSalaProjeto(rt: ProjetoRuntime, texto: string, salaAlvo: string) {
    if (salaAlvo && salaAlvo !== 'auto' && rt.SALAS[salaAlvo]) return salaAlvo;
    const t = texto.toLowerCase();
    for (const r of (orq().regrasRoteamento || [])) {
      if (!r.palavras || !rt.SALAS[r.sala]) continue;
      try { if (new RegExp(r.palavras, 'i').test(t)) return r.sala; } catch {}
    }
    return 'core';
  }

  async function codarNoProjeto(rt: ProjetoRuntime, p: string, de: string, textoOriginal: string, opcoes: Pick<PedidoProjeto, 'salaAlvo' | 'agenteAlvo'>, sig: AbortSignal) {
    const salaPref = sugerirSalaProjeto(rt, textoOriginal, opcoes.salaAlvo);
    const limEx = Number(orq().limiarExausto ?? 20);
    for (;;) {
      const disponiveis = Object.values(rt.A).filter(x => x.papel === 'codador' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
      if (!disponiveis.length) throw new Error(`Todos os codadores de ${rt.nome} estão dormindo`);

      let candidatos = opcoes.agenteAlvo ? disponiveis.filter(x => x.id === opcoes.agenteAlvo) : [];
      if (!candidatos.length) candidatos = disponiveis.filter(x => x.sala === salaPref);
      if (!candidatos.length) {
        if (orq().fallbackEntreSalas === false) throw new Error(`Setor ${salaPref} sem agentes acordados`);
        candidatos = disponiveis;
      }

      const a = candidatos.find(x => energia(x) > limEx) || candidatos[0]!;
      send({ t: 'passagem', projetoId: rt.id, de, para: a.id });
      let txt = p + lerContextoProjeto(rt, flux(), orq());
      if (rt.ultimoDev && rt.ultimoDev !== a) {
        const partes = [];
        if (orq().incluirEstadoBriefing !== false) partes.push(mdProjeto(rt));
        if (orq().incluirGitBriefing !== false && gitInicializado(rt)) {
          const qtd = Math.max(1, Math.min(25, Number(orq().commitsBriefing || 5)));
          partes.push(await git.lerGitBriefing(rt, qtd));
        }
        estatisticas.passagensBastao += 1;
        registrarAtividade(rt, `Bastão repassado: ${rt.ultimoDev.nome} → ${a.nome}`, a.id, 'warn');
        send({ t: 'passagem', projetoId: rt.id, de: rt.ultimoDev.id, para: a.id, bastao: true });
        if (partes.length) txt = partes.join('\n\n') + '\n\nTarefa:\n' + txt;
      }
      const ef = cfgEfetiva(a);
      if (obterConfig().permitirEscritaApi !== false && ['gemini', 'openai', 'ollama'].includes(ef.adapter)) txt += INSTRUCAO_ARQ;
      rt.ultimoDev = a;
      try {
        return { a, ef, texto: await rodaNoProjeto(rt, a, txt, `Trabalhando em: ${textoOriginal.slice(0, 48)}`, sig) };
      } catch (e) {
        if (!(e instanceof Limite)) throw e;
      }
    }
  }

  async function executarPedidoProjeto(rt: ProjetoRuntime, item: PedidoProjeto, sig: AbortSignal) {
    const { texto, modo, salaAlvo, agenteAlvo } = item;
    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const iniciadoEm = Date.now();
    const objAnt = rt.estado.objetivo, ultAnt = rt.estado.ultimo;
    if (!rt.estado.objetivo) rt.estado.objetivo = texto;
    rt.estado.ultimo = texto;
    registrarAtividade(rt, `Pedido recebido: ${texto}`, 'voce', 'info');
    db.registrarExecucaoTarefa({ id: runId, projectId: rt.id, prompt: texto, status: 'running', createdAt: iniciadoEm });

    const lider = Object.values(rt.A).find(x => x.papel === 'lider');
    if (lider) {
      lider.statusTipo = 'work';
      lider.statusTexto = `Coordenando: ${texto.slice(0, 38)}`;
      snap();
    }

    let prompt = texto, autorPrompt = lider ? lider.id : 'lider';
    if (orq().usarPrompter !== false) {
      const prompters = Object.values(rt.A).filter(x => x.papel === 'engenheiro-de-prompt' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
      for (const pe of prompters) {
        send({ t: 'passagem', projetoId: rt.id, de: autorPrompt, para: pe.id });
        try {
          prompt = await rodaNoProjeto(rt, pe, `${mdProjeto(rt)}\n\nPedido: ${texto}`, `Refinando escopo: ${texto.slice(0, 38)}`, sig);
          autorPrompt = pe.id;
          break;
        } catch (e) {
          if (e instanceof Cancelado) {
            if (lider) { lider.statusTipo = 'idle'; lider.statusTexto = 'Aguardando instruções'; }
            rt.estado.objetivo = objAnt; rt.estado.ultimo = ultAnt;
            throw e;
          }
          registrarAtividade(rt, `${pe.nome} indisponível; acionando alternativa`, pe.id, 'warn');
        }
      }
    }

    if (modo === 'revisar') {
      const id = ++revSeq;
      rt.revisaoAtiva = { id, projetoId: rt.id, projetoNome: rt.nome, prompt, pedidoOriginal: texto };
      if (lider) { lider.statusTipo = 'warn'; lider.statusTexto = 'Aguardando sua aprovação executiva'; }
      snap();
      send({ t: 'revisar', ...rt.revisaoAtiva });
      const cancelarRevisao = () => {
        resolverRevisao(id, null);
        rt.revisaoAtiva = null;
      };
      const resposta = await new Promise<string | null>(resolve => {
        pend.set(id, resolve);
        if (sig.aborted) cancelarRevisao();
        else sig.addEventListener('abort', cancelarRevisao, { once: true });
      });
      sig.removeEventListener('abort', cancelarRevisao);
      rt.revisaoAtiva = null;
      snap();
      if (resposta === null) {
        rt.estado.objetivo = objAnt; rt.estado.ultimo = ultAnt;
        if (lider) { lider.statusTipo = 'idle'; lider.statusTexto = 'Aguardando instruções'; snap(); }
        db.registrarExecucaoTarefa({ id: runId, projectId: rt.id, prompt: texto, status: 'discarded', duracaoMs: Date.now() - iniciadoEm, createdAt: iniciadoEm, finishedAt: Date.now() });
        if (!sig.aborted) registrarAtividade(rt, 'Prompt descartado pelo usuário', 'voce', 'warn');
        return;
      }
      prompt = resposta;
    }

    try {
      const r = await codarNoProjeto(rt, prompt, autorPrompt, texto, { salaAlvo, agenteAlvo }, sig);
      sig.throwIfAborted();
      const salvos = ['gemini', 'openai', 'ollama'].includes(r.ef.adapter) ? salvarArquivosProjeto(rt, r.texto, obterConfig().permitirEscritaApi, blockedRoots) : [];
      let portadorFinal = r.a.id;
      let nomeArtSalvo = '';

      if (flux().salvarArtefatosHistorico !== false) {
        const slug = r.a.nome.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        nomeArtSalvo = `${new Date().toISOString().replace(/[:.]/g, '-')}-${slug}.md`;
        fs.writeFileSync(path.join(rt.ARQ_ARTEFATOS, nomeArtSalvo), `# Entrega · ${rt.nome}\n- Agente: ${r.a.nome}\n- Pedido: ${texto}\n\n${r.texto}`);
      }

      const cmdPosEfetivo = String(rt.comandoPosEntrega || flux().comandoPosEntrega || '').trim();
      if (flux().verificacaoPosEntrega && cmdPosEfetivo) {
        const cwdVerif = validarCwdProjetoSeguro(rt.WD, dataDir);
        const analisePos = analisarComando(cmdPosEfetivo);
        if (!cwdVerif.ok || !cwdVerif.cwd) {
          registrarAtividade(rt, `Verificação pós-entrega bloqueada: ${cwdVerif.erro}`, 'sistema', 'warn');
        } else if (analisePos.destrutivo || seg().aprovarComandosTerminal) {
          const motivoPos = analisePos.destrutivo
            ? `Comando pós-entrega destrutivo bloqueado (${analisePos.motivo})`
            : 'Aprovação manual de comandos está ativada nas configurações de Segurança.';
          const pendApr = aprovacoesCmd.solicitar({
            comando: cmdPosEfetivo,
            cwd: cwdVerif.cwd,
            projetoId: rt.id,
            sessaoId: 'pos-entrega',
            origem: 'pos-entrega',
            motivo: motivoPos
          });
          registrarAtividade(rt, `[Segurança] ${motivoPos} Aguardando aprovação manual (${pendApr.approvalId}).`, 'sistema', 'warn');
          send({
            t: 'aprovarComandoTerminal',
            approvalId: pendApr.approvalId,
            projetoId: rt.id,
            sessaoId: 'pos-entrega',
            origem: 'pos-entrega',
            comando: cmdPosEfetivo,
            destrutivo: analisePos.destrutivo,
            motivo: motivoPos,
            expiresAt: pendApr.expiresAt
          });
        } else {
          const [bin, ...args] = tokenizarComandoSeguro(cmdPosEfetivo);
          if (bin) {
            const saidaVerif = await sh(cwdVerif.cwd, bin, args);
            registrarAtividade(rt, `Verificação pós-entrega (${bin}): ${(saidaVerif || 'concluída').trim().slice(0, 90)}`, 'sistema', 'info');
          }
        }
      }

      sig.throwIfAborted();
      if (orq().usarQA !== false) {
        const revisor = Object.values(rt.A).find(x => x.papel === 'revisor' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
        if (revisor) {
          send({ t: 'passagem', projetoId: rt.id, de: r.a.id, para: revisor.id });
          try {
            await rodaNoProjeto(rt, revisor, `Revise brevemente a entrega abaixo para "${texto}":\n\n${r.texto.slice(0, 2200)}`, `Inspecionando entrega de ${r.a.nome}`, sig);
            portadorFinal = revisor.id;
          } catch (e) { if (e instanceof Cancelado) throw e; }
        }
      }

      if (lider) {
        send({ t: 'passagem', projetoId: rt.id, de: portadorFinal, para: lider.id });
        lider.statusTipo = 'ok';
        lider.statusTexto = `Recebeu entrega de ${r.a.nome}`;
      }
      const extra = salvos.length ? ` · Arquivos: ${salvos.join(', ')}` : '';
      registrarAtividade(rt, `Entregue ao Diretor (${r.a.nome})${extra}: ${r.texto.replace(/\s+/g, ' ').slice(0, 160)}`, r.a.id, 'ok');
      db.registrarExecucaoTarefa({
        id: runId,
        projectId: rt.id,
        prompt: texto,
        status: 'completed',
        agenteId: r.a.id,
        agenteNome: r.a.nome,
        duracaoMs: Date.now() - iniciadoEm,
        arquivos: salvos,
        entregaArquivo: nomeArtSalvo,
        createdAt: iniciadoEm,
        finishedAt: Date.now()
      });
      persistirConfigDisco();
      rt.estado.feitos.push(texto.slice(0, 80));
      fs.writeFileSync(rt.ARQ_ESTADO, mdProjeto(rt));
      const cfg = obterConfig();
      if ((rt.checkpointGit || cfg.checkpointGit) && gitInicializado(rt)) {
        await git.criarCheckpoint(rt, (cfg.prefixoCommit || 'ayllu: ') + texto.slice(0, 60));
      }
      snap();
    } catch (e) {
      rt.estado.objetivo = objAnt; rt.estado.ultimo = ultAnt;
      if (lider) { lider.statusTipo = 'idle'; lider.statusTexto = 'Aguardando instruções'; snap(); }
      db.registrarExecucaoTarefa({
        id: runId,
        projectId: rt.id,
        prompt: texto,
        status: e instanceof Cancelado ? 'cancelled' : 'failed',
        duracaoMs: Date.now() - iniciadoEm,
        createdAt: iniciadoEm,
        finishedAt: Date.now()
      });
      throw e;
    }
  }

  const processarFilaProjeto = criarFilaProjeto({
    executar: executarPedidoProjeto,
    aoAtualizar: snap,
    aoFalhar: (rt, erro) => registrarAtividade(rt, 'Erro: ' + mensagemErro(erro), 'sistema', 'warn')
  });

  function enfileirarPedidoProjeto(rt: ProjetoRuntime, item: PedidoProjeto) {
    if (rt.rodando) registrarAtividade(rt, `Pedido na fila (${rt.fila.length + 1}): ${item.texto.slice(0, 60)}`, 'voce', 'info');
    rt.fila.push(item);
    snap();
    return processarFilaProjeto(rt);
  }

  function descansarAgente(rt: ProjetoRuntime, a: AgenteRuntime) {
    if (a.ctrl) a.ctrl.abort(new Limite());
    else dorme(rt, a, 'foi enviado para descansar (teste do bastão)');
  }

  function resetarContadores() {
    for (const conta of Object.values(CONTAS)) conta.tokensUsados = 0;
    for (const rt of PROJETOS.values()) {
      for (const agente of Object.values(rt.A)) {
        agente.usados = 0;
        agente.acordaEm = null;
        if (agente.estado !== 'trabalhando') definirEstado(agente, 'ocioso', 'idle', 'Energia restaurada em 100%');
      }
    }
  }

  return {
    serializarProjeto,
    registrarAtividade,
    resetarContadores,
    acorda,
    descansarAgente,
    ciclarProjetos,
    enfileirarPedidoProjeto,
    resolverRevisao
  };
}
