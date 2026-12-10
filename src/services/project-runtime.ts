import fs from 'node:fs';
import path from 'node:path';
import { gerarEquipePorPorte } from '../config/project-presets.js';
import type { BancoAyllu } from '../db/database.js';
import type { GitInfo } from './git.js';
import { carregarEstadoProjeto, criarPastaProjeto, resolverPastaReal, validarPastaExistente } from './project-files.js';
import { cancelarFilaProjeto, type EstadoFilaProjeto } from './project-queue.js';

interface ConfigMotor {
  adapter?: string;
  modelo?: string;
  chaveEnv?: string;
  apiKey?: string;
  url?: string;
  comando?: string;
  args?: string[];
  temperatura?: number;
  maxTokens?: number;
}

export interface ContaConfig extends ConfigMotor {
  id: string;
  nome?: string;
  cliId?: string;
  orcamentoTokens?: number;
}

export interface ContaRuntime extends ContaConfig {
  tokensUsados: number;
}

interface AgenteConfig extends ConfigMotor {
  id: string;
  nome: string;
  papel: string;
  sala: string;
  conta: string;
  especializacao?: string;
  limite?: number;
  resetMin?: number;
  modoLimite?: string;
  descansoAutoRateLimit?: boolean;
  promptSistema?: string;
  skills?: string[];
  visual?: unknown;
}

export interface AgenteRuntime extends AgenteConfig {
  projetoId: string;
  usados: number;
  estado: string;
  acordaEm: number | null;
  ctrl: AbortController | null;
  mudancaEm: number;
  duracaoUltimaMs: number;
  statusTipo: string;
  statusTexto: string;
  ultimaEntrega: string;
}

interface Sala {
  id: string;
  nome: string;
}

export interface LogProjeto {
  execucaoId?: string;
  projetoId: string;
  projetoNome: string;
  h: string;
  ts: number;
  id: string;
  nome: string;
  conta: string;
  salaNome: string;
  tipo: string;
  msg: string;
}

interface RevisaoProjeto {
  id: number;
  projetoId: string;
  projetoNome: string;
  prompt: string;
  pedidoOriginal: string;
}

export interface ProjetoRuntime extends EstadoFilaProjeto {
  id: string;
  lote: number;
  nome: string;
  cor: string | undefined;
  pasta: string;
  pastaValida: boolean;
  porte: string;
  comandoSetup: string;
  comandoPosEntrega: string;
  checkpointGit: boolean;
  WD: string;
  HB: string;
  ARQ_ESTADO: string;
  ARQ_ARTEFATOS: string;
  DIR_WORKTREES: string;
  A: Record<string, AgenteRuntime>;
  SALAS: Record<string, Sala>;
  estado: { objetivo: string; feitos: string[]; ultimo: string };
  logs: LogProjeto[];
  revisaoAtiva: RevisaoProjeto | null;
  ultimoDev: AgenteRuntime | null;
  gitInfo?: GitInfo;
  worktreesCache: unknown[];
}

export interface Skill {
  id: string;
  titulo: string;
  conteudo: string;
  categoria?: string;
  cor?: string;
  descricao?: string;
  nativa?: boolean;
  ativa: boolean;
  global: boolean;
}

export interface McpConfig {
  id: string;
  nome: string;
  descricao: string;
  transporte: 'http' | 'stdio';
  comando: string;
  args: string[];
  url: string;
  env: Record<string, string>;
  escopo: string;
  ativo: boolean;
  template?: string;
}

type McpExportado = { url: string; env: McpConfig['env'] }
  | { command: string; args: string[]; env: McpConfig['env'] };

export interface EstatisticasProjetos {
  tarefasConcluidas: number;
  tempoTotalMs: number;
  tokensTotais: number;
  passagensBastao: number;
}

export interface ProjetoConfig {
  id?: string;
  lote?: number;
  nome?: string;
  pasta?: string;
  porte?: string;
  cor?: string;
  salas?: Sala[];
  agentes?: AgenteConfig[];
  comandoSetup?: string;
  comandoPosEntrega?: string;
  checkpointGit?: boolean;
}

export interface ConfigCidade {
  contas?: ContaConfig[];
  projetos: ProjetoConfig[];
  skills?: Skill[];
  mcps?: McpConfig[];
  estatisticas?: EstatisticasProjetos;
  checkpointGit?: boolean;
}

interface DependenciasRuntime {
  obterConfig: () => ConfigCidade;
  db: Pick<BancoAyllu, 'listarMensagensChat' | 'salvarConfigCompleta'>;
  estatisticas: EstatisticasProjetos;
  skillsLista: () => Skill[];
  mcpsLista: () => McpConfig[];
  gerarSalasPorPorte: (porte: string) => Sala[];
  portesValidos: ReadonlySet<string>;
  motoresBloqueados: ReadonlySet<string>;
  homeDir: string;
  dataDir: string;
}

const CORES_PROJETOS = ['#eab308', '#3b82f6', '#10b981', '#f97316', '#ec4899', '#8b5cf6'];

function normalizarSalaNoProjeto(a: AgenteConfig, salasMap: Record<string, Sala>) {
  if (a.papel === 'lider') return 'presidencia';
  if (a.sala === 'presidencia' || !salasMap[a.sala]) {
    if (a.papel === 'engenheiro-de-prompt' && salasMap.prompt) return 'prompt';
    if (a.papel === 'engenheiro-de-prompt' && salasMap.frontend) return 'frontend';
    if (a.papel === 'revisor' && salasMap.qa) return 'qa';
    return 'core';
  }
  return a.sala;
}

export function cancelarExecucoesProjeto(rt: ProjetoRuntime) {
  cancelarFilaProjeto(rt);
  for (const a of Object.values(rt.A)) a.ctrl?.abort();
}

export function criarRuntimeProjetos({
  obterConfig, db, estatisticas, skillsLista, mcpsLista, gerarSalasPorPorte,
  portesValidos, motoresBloqueados, homeDir, dataDir
}: DependenciasRuntime) {
  const PROJETOS = new Map<string, ProjetoRuntime>();
  const CONTAS: Record<string, ContaRuntime> = {};

  function sincronizarCidade() {
    const cfg = obterConfig();
    // 1. Contas globais da cidade (nunca permite git/gh/node como motor de IA)
    const idsContas = new Set();
    for (const c of (cfg.contas || [])) {
      if (!c || !c.adapter || c.adapter === 'demo') continue;
      if (c.adapter === 'cli' && motoresBloqueados.has(String(c.comando || '').trim())) {
        continue;
      }
      idsContas.add(c.id);
      const ant = CONTAS[c.id];
      CONTAS[c.id] = { temperatura: 0.3, maxTokens: 8192, orcamentoTokens: 0, ...c, tokensUsados: ant ? ant.tokensUsados : 0 };
    }
    for (const id of Object.keys(CONTAS)) if (!idsContas.has(id)) delete CONTAS[id];

    // 2. Preserva os endereços explícitos ao atribuir lotes aos projetos legados.
    const lotesDeclarados = new Set(cfg.projetos.flatMap(p => p.lote == null ? [] : [Number(p.lote)]));
    const lotesOcupados = new Set<number>();
    const idsVivos = new Set();

    for (const [i, pCfg] of cfg.projetos.entries()) {
      const id = String(pCfg.id || `proj-${i}`).replace(/[^a-zA-Z0-9_-]/g, '');
      pCfg.id = id;
      let lote = Number(pCfg.lote);
      if (pCfg.lote == null || !Number.isSafeInteger(lote) || lote < 0 || lotesOcupados.has(lote)) {
        lote = i;
        while (lotesDeclarados.has(lote) || lotesOcupados.has(lote)) lote++;
      }
      lotesOcupados.add(lote);
      pCfg.lote = lote;

      const porte = pCfg.porte && portesValidos.has(pCfg.porte) ? pCfg.porte : 'sede';
      pCfg.porte = porte;
      pCfg.nome = String(pCfg.nome || `Projeto ${lote + 1}`).slice(0, 60);
      pCfg.pasta = String(pCfg.pasta || '').trim();

      const salasArr = gerarSalasPorPorte(porte);
      pCfg.salas = salasArr;
      if (!Array.isArray(pCfg.agentes)) pCfg.agentes = [];

      const WD = resolverPastaReal(pCfg.pasta, homeDir, dataDir);
      const pastaValida = Boolean(WD && fs.existsSync(WD) && fs.statSync(WD).isDirectory());
      const HB = WD ? path.join(WD, '.ayllu') : '';
      const ARQ_ESTADO = HB ? path.join(HB, 'estado.md') : '';
      const ARQ_ARTEFATOS = HB ? path.join(HB, 'artefatos') : '';
      const DIR_WORKTREES = HB ? path.join(HB, 'worktrees') : '';
      if (pastaValida && ARQ_ARTEFATOS) {
        try { fs.mkdirSync(ARQ_ARTEFATOS, { recursive: true }); } catch {}
      }

      const dadosProjeto = {
        lote,
        nome: pCfg.nome,
        cor: pCfg.cor || CORES_PROJETOS[lote % CORES_PROJETOS.length],
        pasta: pCfg.pasta,
        pastaValida,
        porte,
        comandoSetup: String(pCfg.comandoSetup || '').slice(0, 200),
        comandoPosEntrega: String(pCfg.comandoPosEntrega || '').slice(0, 200),
        checkpointGit: Boolean(pCfg.checkpointGit ?? cfg.checkpointGit),
        WD,
        HB,
        ARQ_ESTADO,
        ARQ_ARTEFATOS,
        DIR_WORKTREES
      };
      const anterior = PROJETOS.get(id);
      const mudouPasta = !anterior || anterior.WD !== WD;
      const rt: ProjetoRuntime = anterior ?? {
        ...dadosProjeto,
        id,
        A: {},
        SALAS: {},
        estado: { objetivo: '', feitos: [], ultimo: '' },
        logs: db.listarMensagensChat(id, pCfg.nome, 80),
        fila: [],
        rodando: false,
        abortAtual: null,
        revisaoAtiva: null,
        ultimoDev: null,
        worktreesCache: []
      };
      if (anterior) Object.assign(rt, dadosProjeto);
      else PROJETOS.set(id, rt);

      rt.SALAS = {};
      for (const s of salasArr) rt.SALAS[s.id] = s;

      const idsAgVivos = new Set();
      let jaLider = false;
      for (const a of pCfg.agentes) {
        if (!String(a.id).startsWith(id + '_')) a.id = `${id}_${a.id}`;
        if (a.papel === 'lider') {
          if (jaLider) a.papel = 'codador';
          else jaLider = true;
        }
        a.sala = normalizarSalaNoProjeto(a, rt.SALAS);
        idsAgVivos.add(a.id);
        const ant = rt.A[a.id];
        rt.A[a.id] = {
          usados: ant ? ant.usados : 0,
          estado: ant ? ant.estado : 'ocioso',
          acordaEm: ant ? ant.acordaEm : null,
          ctrl: ant ? ant.ctrl : null,
          mudancaEm: ant ? ant.mudancaEm : Date.now(),
          duracaoUltimaMs: ant ? ant.duracaoUltimaMs : 0,
          statusTipo: ant ? ant.statusTipo : 'idle',
          statusTexto: ant ? ant.statusTexto : 'Aguardando instruções',
          ultimaEntrega: ant ? ant.ultimaEntrega : '',
          ...a,
          projetoId: id,
          sala: normalizarSalaNoProjeto(a, rt.SALAS)
        };
      }
      for (const aid of Object.keys(rt.A)) {
        if (!idsAgVivos.has(aid)) {
          rt.A[aid]?.ctrl?.abort();
          delete rt.A[aid];
        }
      }

      if (mudouPasta) carregarEstadoProjeto(rt);
      idsVivos.add(id);
    }

    for (const [id, rt] of PROJETOS.entries()) {
      if (!idsVivos.has(id)) {
        cancelarExecucoesProjeto(rt);
        PROJETOS.delete(id);
      }
    }
  }

  function persistirConfigDisco() {
    const cfg = obterConfig();
    for (const pCfg of cfg.projetos) {
      const rt = PROJETOS.get(pCfg.id ?? '');
      if (!rt) continue;
      const agentesConfigurados = new Map(pCfg.agentes?.map(agente => [agente.id, agente]));
      pCfg.agentes = Object.values(rt.A).map(a => ({
        ...agentesConfigurados.get(a.id),
        id: a.id,
        nome: a.nome,
        papel: a.papel,
        especializacao: a.especializacao || '',
        sala: a.sala,
        conta: a.conta,
        adapter: a.adapter || '',
        modelo: a.modelo || '',
        limite: a.limite || 0,
        resetMin: a.resetMin ?? 5,
        modoLimite: a.modoLimite === 'personalizado' ? 'personalizado' : 'herdar',
        descansoAutoRateLimit: a.descansoAutoRateLimit !== false,
        promptSistema: a.promptSistema || '',
        skills: Array.isArray(a.skills) ? [...a.skills] : [],
        visual: a.visual
      }));
    }
    cfg.skills = skillsLista();
    cfg.mcps = mcpsLista();
    cfg.contas = Object.values(CONTAS).map(({ tokensUsados, ...c }) => c);
    cfg.estatisticas = {
      tarefasConcluidas: estatisticas.tarefasConcluidas,
      tempoTotalMs: estatisticas.tempoTotalMs,
      tokensTotais: estatisticas.tokensTotais,
      passagensBastao: estatisticas.passagensBastao
    };
    db.salvarConfigCompleta(cfg);
    sincronizarArquivosMcp(cfg.mcps);
  }

  function sincronizarArquivosMcp(mcps = mcpsLista()) {
    // Exportar .ayllu/mcps.json em cada edifício para motores CLI compatíveis
    for (const rt of PROJETOS.values()) {
      if (!rt.pastaValida || !rt.HB) continue;
      try {
        const ativos = mcps.filter(m => m.ativo && (m.escopo === 'global' || m.escopo === rt.id));
        const mcpServers: Record<string, McpExportado> = {};
        for (const m of ativos) {
          mcpServers[m.id] = m.transporte === 'http'
            ? { url: m.url, env: m.env }
            : { command: m.comando, args: m.args, env: m.env };
        }
        fs.writeFileSync(path.join(rt.HB, 'mcps.json'), JSON.stringify({ mcpServers }, null, 2));
      } catch {}
    }
  }

  function localizarProjeto(projetoId: string | undefined) {
    return (projetoId ? PROJETOS.get(projetoId) : undefined) ?? PROJETOS.values().next().value;
  }

  function localizarAgenteGlobal(agId: string) {
    for (const rt of PROJETOS.values()) {
      const ag = rt.A[agId];
      if (ag) return { rt, ag };
    }
    return null;
  }

  function validarPasta(pasta: unknown) {
    return validarPastaExistente(pasta, homeDir, dataDir);
  }

  function criarProjetoLote(d: { lote?: unknown; nome?: unknown; pasta?: unknown; porte?: unknown; contaPadrao?: unknown; equipeInicial?: unknown; criarPasta?: boolean }) {
    const cfg = obterConfig();
    const lote = Number(d.lote ?? 0);
    const maiorLote = cfg.projetos.reduce((maior, p) => Math.max(maior, p.lote ?? -1), -1);
    if (!Number.isSafeInteger(lote) || lote < 0 || lote > Math.max(5, maiorLote, cfg.projetos.length)) {
      throw new Error('Lote indisponível na cidade');
    }
    if (cfg.projetos.some(p => p.lote === lote)) throw new Error('Este lote já possui um edifício');
    const nome = String(d.nome || '').trim().slice(0, 60);
    if (!nome) throw new Error('Informe um nome para o projeto');
    const slug = nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `lote-${lote + 1}`;
    const id = `${slug}-${Math.random().toString(36).slice(2, 5)}`;
    const porte = typeof d.porte === 'string' && portesValidos.has(d.porte) ? d.porte : 'agencia';
    const pastaBruta = String(d.pasta || '').trim();
    const wdValidado = d.criarPasta
      ? criarPastaProjeto(pastaBruta, homeDir, dataDir)
      : validarPasta(pastaBruta);
    const contaA = typeof d.contaPadrao === 'string' && CONTAS[d.contaPadrao] ? d.contaPadrao : (Object.keys(CONTAS)[0] || '');
    const contaB = Object.keys(CONTAS).find(k => k !== contaA) || contaA;
    const agentesIniciais = d.equipeInicial === 'estrutura'
      ? gerarEquipePorPorte(porte, id, contaA, contaB)
      : [];

    cfg.projetos.push({
      id, lote, nome, pasta: wdValidado, porte, checkpointGit: false,
      salas: gerarSalasPorPorte(porte),
      agentes: agentesIniciais
    });
    return { id, lote };
  }

  function removerProjeto(projetoId: unknown) {
    const cfg = obterConfig();
    cfg.projetos = cfg.projetos.filter(p => p.id !== projetoId);
  }

  function atualizarProjeto(d: {
    projetoId: unknown; pasta?: unknown; nome?: unknown; cor?: unknown;
    comandoSetup?: unknown; comandoPosEntrega?: unknown; checkpointGit?: unknown;
  }) {
    const pCfg = obterConfig().projetos.find(p => p.id === d.projetoId);
    if (!pCfg) throw new Error('Projeto não encontrado.');
    if (typeof d.pasta === 'string' && d.pasta.trim()) pCfg.pasta = validarPasta(d.pasta);
    if (typeof d.nome === 'string' && d.nome.trim()) pCfg.nome = d.nome.trim().slice(0, 60);
    if (typeof d.cor === 'string' && /^#[0-9a-f]{6}$/i.test(d.cor)) pCfg.cor = d.cor;
    if (typeof d.comandoSetup === 'string') pCfg.comandoSetup = d.comandoSetup.trim().slice(0, 200);
    if (typeof d.comandoPosEntrega === 'string') pCfg.comandoPosEntrega = d.comandoPosEntrega.trim().slice(0, 200);
    if (typeof d.checkpointGit === 'boolean') pCfg.checkpointGit = d.checkpointGit;
    return pCfg.id;
  }

  return {
    criarProjetoLote,
    removerProjeto,
    atualizarProjeto,
    PROJETOS,
    CONTAS,
    sincronizarCidade,
    sincronizarArquivosMcp,
    persistirConfigDisco,
    localizarProjeto,
    localizarAgenteGlobal,
    validarPastaExistente: validarPasta
  };
}
