import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AGENT_PROFILES } from '../config/agent-profiles.js';
import type { BancoAyllu } from '../db/database.js';
import { sanitizarTexto } from '../logging/logger.js';
import { Cancelado, Limite, type EventoCli, type criarAdaptadoresIa } from './ai-adapters.js';
import type { criarServicoConexoes } from './connections.js';
import type { criarExecutorCli } from './cli-runner.js';
import { gitInicializado, type criarServicoGit } from './git.js';
import { tokenizarComandoSeguro, type analisarComandoDestrutivo, type GerenciadorAprovacaoComandos } from '../security/commandGuard.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import {
  INSTRUCAO_ARQ, lerContextoProjeto, listarArquivosDir, listarArtefatosProjeto,
  listarInstrucoesProjeto, mdProjeto, salvarArquivosProjeto
} from './project-files.js';
import { criarFilaProjeto, type PedidoProjeto } from './project-queue.js';
import type { AgenteRuntime, ContaRuntime, EstatisticasProjetos, McpConfig, ProjetoRuntime, Skill } from './project-runtime.js';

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
  contaEstaPronta: ReturnType<typeof criarServicoConexoes>['contaEstaPronta'];
  git: ReturnType<typeof criarServicoGit>;
  sh: ReturnType<typeof criarExecutorCli>['executarCliTexto'];
  analisarComando: (comando: string) => ReturnType<typeof analisarComandoDestrutivo>;
  aprovacoesCmd: Pick<GerenciadorAprovacaoComandos, 'solicitar'>;
  dataDir: string;
  blockedRoots: string[];
  persistirConfigDisco: () => void;
  db: Pick<BancoAyllu, 'registrarMensagemChat' | 'registrarExecucaoTarefa'>;
  send: (evento: { t: string } & Record<string, unknown>) => void;
  snap: () => void;
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

const aberturaPedido = /^(?:(?:oi|opa|ola|bom dia|boa tarde|boa noite|hey|hi|hello|por favor|please|(?:voce )?(?:pode|poderia|consegue)|preciso que(?: voce)?|quero que(?: voce)?|precisamos|vamos|could you|can you|would you|(?:i )?need you to)[!,.?:\s]+)+/;
const alteraProjeto = /^(?:implement(?:e|a|ar)?|corrij[ae]|corrigir|consert[ea]r?|ajust[ea]r?|cri[ea]r?|adicion[ea]r?|remov[ea]r?|alter[ea]r?|atualiz[ea]r?|edit[ea]r?|refator[ea]r?|configur[ea]r?|renome[ie]|renomear|delet[ea]r?|exclu[ai]|excluir|migr[ea]r?|instal[ea]r?|fix|create|add|remove|edit|change|update|refactor|rename|delete|migrate|install)\b/;
const inspecionaProjeto = /^(?:rod[ea]r?|execut[ea]r?|test[ea]r?|investigue|investigar|revis[ea]r?|analis[ea]r?|verifique|verificar|explor[ea]r?|list[ea]r?|faca|fazer|run|test|review|check|explore|list)\b/;
const alvoProjeto = /\b(?:projetos?|repos?(?:itorio)?s?|workspaces?|arquivos?|pastas?|codigo|code|files?|dirs?|functions?|fun(?:cao|coes)|componentes?|components?|modulos?|modules?|classes?|bugs?|tests?|testes?|specs?|suites?|lint|typecheck|build|scripts?|comandos?|commands?|pr|pull requests?|diff|commits?|branches?|logs?|pipeline|api|endpoints?|rotas?|readme|npm|pnpm|yarn|pytest|git)\b|\b[\w-]+\.[a-z]{1,8}\b|\b[\w.-]+\/[\w.-]+/;
const pedidoDidatico = /^\S+\s+(?:(?:um|uma|uns|umas|o|a|os|as|an|some|the)\s+)?(?:exemplos?|examples?|demonstracao|demo|comparacao|comparison|resumo|summary|diferencas entre|differences between)\b/;
const mencionaDestinoProjeto = /\b(?:no|na|em|in|into)\s+(?:(?:um|uma|the)\s+)?(?:arquivos?|pastas?|projetos?|repos?(?:itorio)?s?|files?|folders?|projects?|[\w-]+\.[a-z]{1,8})\b/;

export function resolverModoPedido({ modo, texto, agenteAlvo }: Pick<PedidoProjeto, 'modo' | 'texto' | 'agenteAlvo'>) {
  if (modo !== 'auto') return modo;
  if (agenteAlvo) return 'tarefa';
  const pedido = texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(aberturaPedido, '');
  if (pedidoDidatico.test(pedido) && !mencionaDestinoProjeto.test(pedido)) return 'chat';
  return alteraProjeto.test(pedido) || (inspecionaProjeto.test(pedido) && alvoProjeto.test(pedido)) ? 'tarefa' : 'chat';
}

export function criarOrquestradorProjetos({
  PROJETOS, CONTAS, obterConfig, orq, flux, seg, estatisticas, skillsLista, mcpsLista,
  DIRETRIZES_SETOR, ad, contaEstaPronta, git, sh, analisarComando, aprovacoesCmd, dataDir, blockedRoots,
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
      pastaValida: rt.pastaValida,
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

  function registrarAtividade(rt: ProjetoRuntime, msg: string, agId: string, tipo = 'info', chat?: { motor: string; execucaoId: string }) {
    const ag = rt.A[agId];
    const salaNome = ag ? (rt.SALAS[ag.sala]?.nome || ag.sala) : rt.nome;
    const item = {
      projetoId: rt.id,
      projetoNome: rt.nome,
      h: new Date().toLocaleTimeString('pt-BR'),
      ts: Date.now(),
      id: agId || 'sistema',
      nome: chat?.motor || (ag ? ag.nome : (agId === 'voce' ? 'Você' : 'Sistema')),
      conta: ag ? ag.conta : '',
      salaNome,
      tipo,
      msg,
      ...(chat ? { execucaoId: chat.execucaoId } : {})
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

  const instrucoesProjeto = (a: AgenteRuntime) => {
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
    return { promptSistema: partes.join('\n\n'), mcpsAtivos };
  };

  const cfgEfetiva = (a: AgenteRuntime, conta?: ContaRuntime, conversa = false) => {
    const c: Partial<ContaRuntime> = conta || CONTAS[a.conta] || Object.values(CONTAS)[0] || {};
    const instrucoes = conversa
      ? { promptSistema: 'Responda em poucas frases, no idioma do pedido, sem usar ferramentas.', mcpsAtivos: [] }
      : instrucoesProjeto(a);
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
      ...instrucoes
    };
  };

  const motorDaConta = (ef: ReturnType<typeof cfgEfetiva>) => {
    const perfil = ef.adapter === 'cli' ? (AGENT_PROFILES[ef.cliId] || AGENT_PROFILES[ef.comando]) : undefined;
    return perfil?.nome || CONTAS[ef.contaId]?.nome || (ef.adapter === 'cli' ? ef.comando : ef.adapter) || 'Diretor Geral';
  };

  async function rodaNoProjeto(rt: ProjetoRuntime, a: AgenteRuntime, p: string, descCurta: string, parentSig: AbortSignal, {
    exibirResposta = false, conversa = false, ef = cfgEfetiva(a)
  } = {}) {
    const ctrl = new AbortController();
    const propaga = () => ctrl.abort(parentSig.reason ?? new Cancelado());
    if (parentSig.aborted) throw (parentSig.reason ?? new Cancelado());
    parentSig.addEventListener('abort', propaga, { once: true });

    const limiteSeg = Math.max(15, Number(orq().timeoutExecucaoSeg || 180));
    const timeoutSeg = conversa ? Math.min(limiteSeg, 30) : limiteSeg;
    const timer = setTimeout(() => ctrl.abort(new Error(`Tempo limite de execução excedido (${timeoutSeg}s).`)), timeoutSeg * 1000);

    a.ctrl = ctrl;
    const inicio = Date.now();
    const execucaoId = randomUUID();
    const motor = motorDaConta(ef);
    const chat = { motor, execucaoId };
    const meta = { t: 'execucaoIa', projetoId: rt.id, execucaoId, agente: conversa ? 'Diretor Geral' : a.nome,
      motor, inicio, etapa: descCurta, exibirResposta };
    const contaObj = CONTAS[ef.contaId];
    send({ ...meta, tipo: 'inicio' });
    try {
      const limEf = limiteEfetivo(a);
      if (limEf > 0 && energia(a) <= 0) {
        dorme(rt, a, `atingiu o teto de segurança (${limEf.toLocaleString('pt-BR')} tok) e recolheu-se ao Dormitório`);
        throw new Limite(null, 'O agente atingiu o teto de tokens configurado.');
      }
      if (contaObj?.orcamentoTokens && contaObj.orcamentoTokens > 0 && contaObj.tokensUsados >= contaObj.orcamentoTokens) {
        dorme(rt, a, `pausou pois o orçamento da ${contaObj.nome} esgotou`);
        throw new Limite(null, 'A conta atingiu o orçamento de tokens configurado.');
      }
      definirEstado(a, 'trabalhando', 'work', descCurta);
      registrarAtividade(rt, descCurta, a.id, 'work');
      snap();
      const fn = ad[ef.adapter];
      if (!fn) throw new Error('Nenhuma IA real configurada para esta conta. Conecte um motor em Motores IA.');
      const observar = (evento: EventoCli) => {
        if (evento.tipo !== 'resposta' || exibirResposta) send({ ...meta, ...evento });
      };
      const r = await fn(p, ctrl.signal, { ...ef, conversa, observar }, rt.WD);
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
      if (exibirResposta) registrarAtividade(rt, sanitizarTexto(r.texto), a.id, 'chat-resposta', chat);
      send({ ...meta, tipo: 'fim', estado: 'ok', ...(ef.adapter === 'cli' ? { codigo: 0 } : {}) });
      registrarAtividade(rt, `Concluiu em ${seg}s`, a.id, 'ok');
      return r.texto;
    } catch (e) {
      const motivo: unknown = ctrl.signal.aborted && ef.adapter !== 'cli' ? (ctrl.signal.reason ?? new Cancelado()) : e;
      const cancelado = motivo instanceof Cancelado;
      const texto = sanitizarTexto(mensagemErro(motivo));
      const codigo = motivo instanceof Error && 'codigo' in motivo ? motivo.codigo : undefined;
      send({ ...meta, tipo: 'fim', estado: cancelado ? 'cancelado' : 'erro', texto, codigo });
      if (!cancelado) registrarAtividade(rt, texto, a.id, 'chat-erro', chat);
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
    const tentados = new Set<string>();
    let limite: Limite | undefined;
    for (;;) {
      const disponiveis = Object.values(rt.A).filter(x => x.papel === 'codador' && !tentados.has(x.id) && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
      if (!disponiveis.length) throw limite || new Error(`Não há codadores disponíveis em ${rt.nome}`);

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
        return { a, ef, texto: await rodaNoProjeto(rt, a, txt, 'Executando no projeto', sig, { exibirResposta: true, ef }) };
      } catch (e) {
        if (!(e instanceof Limite)) throw e;
        tentados.add(a.id);
        limite = e;
      }
    }
  }

  async function executarPedidoProjeto(rt: ProjetoRuntime, item: PedidoProjeto, sig: AbortSignal) {
    const { texto, revisarPrompt, salaAlvo, agenteAlvo } = item;
    const lider = Object.values(rt.A).find(x => x.papel === 'lider');
    if (resolverModoPedido(item) === 'chat') {
      const agente = lider || Object.values(rt.A)[0];
      if (!agente) throw new Error('Este projeto ainda não possui agentes.');
      const contas = Object.values(CONTAS);
      const preferida = CONTAS[agente.conta];
      const elegiveis = [...new Set([...(preferida ? [preferida] : []), ...contas])];
      const conta = elegiveis.find(c => c.adapter === 'cli' && contaEstaPronta(c))
        || elegiveis.find(contaEstaPronta) || elegiveis.find(c => c.adapter && c.adapter !== 'demo');
      const base = cfgEfetiva(agente, conta, true);
      const ef = {
        ...base,
        ...(conta && {
          ...conta, contaId: conta.id, modelo: conta.modelo || '', cliId: conta.cliId || '',
          comando: conta.comando || '', args: conta.args || [], apiKey: conta.apiKey || '',
          chaveEnv: conta.chaveEnv || base.chaveEnv, url: conta.url || base.url
        })
      };
      await rodaNoProjeto(rt, agente, texto, 'Respondendo', sig, { exibirResposta: true, conversa: true, ef });
      return;
    }
    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const iniciadoEm = Date.now();
    const objAnt = rt.estado.objetivo, ultAnt = rt.estado.ultimo;
    if (!rt.estado.objetivo) rt.estado.objetivo = texto;
    rt.estado.ultimo = texto;
    db.registrarExecucaoTarefa({ id: runId, projectId: rt.id, prompt: texto, status: 'running', createdAt: iniciadoEm });

    if (lider) {
      lider.statusTipo = 'work';
      lider.statusTexto = `Coordenando: ${texto.slice(0, 38)}`;
      snap();
    }

    try {
      let prompt = texto, autorPrompt = lider ? lider.id : 'lider';
      if (revisarPrompt && orq().usarPrompter !== false) {
        const prompters = Object.values(rt.A).filter(x => x.papel === 'engenheiro-de-prompt' && x.estado !== 'dormindo' && (!x.limite || energia(x) > 0));
        for (const pe of prompters) {
          send({ t: 'passagem', projetoId: rt.id, de: autorPrompt, para: pe.id });
          try {
            prompt = await rodaNoProjeto(rt, pe, `${mdProjeto(rt)}\n\nPedido: ${texto}`, 'Refinando escopo', sig);
            autorPrompt = pe.id;
            break;
          } catch (e) {
            if (e instanceof Cancelado) throw e;
            registrarAtividade(rt, `Tentativa de refinamento com ${pe.nome} encerrada`, pe.id, 'warn');
          }
        }
      }

      if (revisarPrompt) {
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
      const duracaoMs = Date.now() - iniciadoEm;
      registrarAtividade(rt, `Entregue ao Diretor · Concluído em ${Math.max(1, Math.round(duracaoMs / 1000))}s`, r.a.id, 'ok');
      db.registrarExecucaoTarefa({
        id: runId,
        projectId: rt.id,
        prompt: texto,
        status: 'completed',
        agenteId: r.a.id,
        agenteNome: r.a.nome,
        duracaoMs,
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
    registrarAtividade(rt, item.texto, 'voce', 'chat-pedido');
    if (rt.rodando) registrarAtividade(rt, `Pedido na fila (${rt.fila.length + 1})`, 'sistema', 'info');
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
