import os from 'node:os';
import { AGENT_PROFILES } from '../config/agent-profiles.js';
import type { criarEstadoConfig } from '../config/settings.js';
import type { criarFerramentasCli } from './cli-tools.js';
import type { criarServicoConexoes } from './connections.js';
import type { criarServicoIntegracoes } from './integrations.js';
import type { criarOrquestradorProjetos } from './orchestrator.js';
import type { ContaRuntime, ProjetoRuntime } from './project-runtime.js';
import { obterIpLan } from './system-resources.js';

interface DependenciasSnapshot {
  PROJETOS: ReadonlyMap<string, ProjetoRuntime>;
  CONTAS: Readonly<Record<string, ContaRuntime>>;
  config: Pick<ReturnType<typeof criarEstadoConfig>, 'montarConfigSnapshot' | 'estatisticas'>;
  serializarProjeto: ReturnType<typeof criarOrquestradorProjetos>['serializarProjeto'];
  contaEstaPronta: ReturnType<typeof criarServicoConexoes>['contaEstaPronta'];
  onboarding: 'pendente' | 'concluido' | 'pulado' | null;
  versao: string;
  obterResumoBanco: () => object;
  clisDetectadas: ReturnType<ReturnType<typeof criarFerramentasCli>['obterClisDetectadas']>;
  integracoesStatus: ReturnType<ReturnType<typeof criarServicoIntegracoes>['obterIntegracoesStatus']>;
}

export function montarSnapshotCidade({
  PROJETOS, CONTAS, config, serializarProjeto, contaEstaPronta, versao,
  obterResumoBanco, clisDetectadas, integracoesStatus, onboarding
}: DependenciasSnapshot) {
  const projs = [...PROJETOS.values()].sort((a, b) => a.lote - b.lote).map(serializarProjeto);
  const primeiro = projs[0];
  const contasSnap = Object.values(CONTAS).map(({ apiKey, ...c }) => ({
    ...c,
    temApiKeyLocal: Boolean(apiKey && String(apiKey).trim()),
    chaveDefinida: Boolean((apiKey && String(apiKey).trim()) || (c.chaveEnv ? Boolean(process.env[c.chaveEnv]) : true)),
    pronta: contaEstaPronta({ ...c, apiKey })
  }));
  const iaConectada = contasSnap.some(c => c.pronta);
  return {
    t: 'snap',
    versao,
    iaConectada,
    onboarding,
    configCompleta: config.montarConfigSnapshot(primeiro?.pasta),
    estatisticas: config.estatisticas,
    dbInfo: obterResumoBanco(),
    ipLan: obterIpLan(),
    hostname: os.hostname(),
    clisDetectadas,
    agentProfiles: AGENT_PROFILES,
    integracoesStatus,
    contas: contasSnap,
    projetos: projs,
    // Compatibilidade direta para painéis que leem o 1º projeto como fallback
    salas: primeiro?.salas || [],
    agentes: primeiro?.agentes || [],
    logs: primeiro?.logs || [],
    precisamDeVoce: projs.reduce((s, p) => s + p.precisamDeVoce, 0)
  };
}
