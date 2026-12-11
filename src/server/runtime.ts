import { AGENT_PROFILES, MOTORES_SISTEMA_BLOQUEADOS } from '../config/agent-profiles.js';
import { DIRETRIZES_SETOR, PORTES_VALIDOS, gerarSalasPorPorte } from '../config/project-presets.js';
import { criarEstadoConfig } from '../config/settings.js';
import type { prepararArmazenamento } from '../config/storage.js';
import type { BancoAyllu } from '../db/database.js';
import type { criarLogger } from '../logging/logger.js';
import { criarHandlerApi } from '../routes/index.js';
import { criarAdaptadoresIa } from '../services/ai-adapters.js';
import { montarSnapshotCidade } from '../services/city-snapshot.js';
import { criarExecutorCli } from '../services/cli-runner.js';
import { criarFerramentasCli } from '../services/cli-tools.js';
import { criarServicoConexoes } from '../services/connections.js';
import { criarServicoDocker, gerarTemplateCompose } from '../services/docker.js';
import { criarServicoGit } from '../services/git.js';
import { criarServicoIntegracoes } from '../services/integrations.js';
import { criarOrquestradorProjetos } from '../services/orchestrator.js';
import { criarServicoNotas } from '../services/project-notes.js';
import { cancelarExecucoesProjeto, criarRuntimeProjetos } from '../services/project-runtime.js';
import { coletarRecursosSistema } from '../services/system-resources.js';
import { criarTerminalIntegrado } from '../services/terminal.js';

type BancoRuntime = Parameters<typeof criarHandlerApi>[0]['db']
  & Parameters<typeof criarRuntimeProjetos>[0]['db']
  & Parameters<typeof criarOrquestradorProjetos>[0]['db']
  & Pick<BancoAyllu, 'limparHistorico' | 'importarConfigBackup' | 'obterOnboarding' | 'salvarOnboarding'>;

interface DependenciasServidor {
  appVersion: string;
  versao: string;
  root: string;
  armazenamento: ReturnType<typeof prepararArmazenamento>;
  db: BancoRuntime;
  send: Parameters<typeof criarOrquestradorProjetos>[0]['send'];
  logger: Pick<ReturnType<typeof criarLogger>, 'warn'>;
}

export function criarRuntimeServidor({ appVersion, versao, root, armazenamento, db, send, logger }: DependenciasServidor) {
  const { dataDir, homeDir, vault, raizesBloqueadasProjeto, raizesBloqueadasNotasFallback, estaDentroDe } = armazenamento;
  const config = criarEstadoConfig(db.carregarConfigCompleta, vault);
  const {
    obterConfig, orq, amb, flux, seg, agCfg, integs, skillsLista, mcpsLista, estatisticas,
    analisarComando, verificarComandoDestrutivo, aprovacoesCmd
  } = config;

  const projetos = criarRuntimeProjetos({
    obterConfig, db, estatisticas, skillsLista, mcpsLista, gerarSalasPorPorte,
    portesValidos: PORTES_VALIDOS,
    motoresBloqueados: MOTORES_SISTEMA_BLOQUEADOS,
    homeDir,
    dataDir
  });
  const { PROJETOS, CONTAS, sincronizarCidade, persistirConfigDisco, localizarProjeto } = projetos;
  sincronizarCidade();
  projetos.sincronizarArquivosMcp();

  const executorCli = criarExecutorCli({ homeDir, dataDir, avisar: logger.warn, obterExtraPath: () => amb().extraPathCli });
  const { pararFilhos, contarFilhos, executarCliTexto: sh } = executorCli;
  const git = criarServicoGit(sh);
  const cli = criarFerramentasCli({ executorCli, config, dataDir });
  const integracoes = criarServicoIntegracoes(integs, cli.checarCliAuth);
  const notas = criarServicoNotas({ dataDir, raizesBloqueadasProjeto, raizesBloqueadasNotasFallback });
  const docker = criarServicoDocker({ executorCli, root, homeDir, estaDentroDe });

  const ad = criarAdaptadoresIa({
    executorCli,
    perfis: AGENT_PROFILES,
    obterConfigAgentes: agCfg,
    motoresBloqueados: MOTORES_SISTEMA_BLOQUEADOS,
    dataDir,
    verificarComandoDestrutivo
  });
  const conexoesIa = criarServicoConexoes({ executorCli, CONTAS, ad });

  const orquestrador = criarOrquestradorProjetos({
    PROJETOS, CONTAS, obterConfig, orq, flux, seg, estatisticas, skillsLista, mcpsLista,
    DIRETRIZES_SETOR, ad, contaEstaPronta: conexoesIa.contaEstaPronta, git, sh, analisarComando, aprovacoesCmd, dataDir,
    blockedRoots: raizesBloqueadasProjeto, persistirConfigDisco, db, send, snap
  });
  const cicloTimer = setInterval(() => orquestrador.ciclarProjetos(amb().limpezaAutoMin), 1000);
  cicloTimer.unref?.();

  const executarTerminal = criarTerminalIntegrado({
    executorCli, config, dataDir, registrarAtividade: orquestrador.registrarAtividade
  });

  function snap() {
    send(montarSnapshotCidade({
      PROJETOS, CONTAS, config, versao,
      serializarProjeto: orquestrador.serializarProjeto,
      contaEstaPronta: conexoesIa.contaEstaPronta,
      onboarding: db.obterOnboarding(),
      obterResumoBanco: db.obterResumoBanco,
      clisDetectadas: cli.obterClisDetectadas(),
      integracoesStatus: integracoes.obterIntegracoesStatus()
    }));
  }

  const tratarApiHttp = criarHandlerApi({
    appVersion, versao, dataDir, config, db,
    importarConfigBackup: dadosBrutos => {
      config.importarConfigBackup(db.importarConfigBackup(dadosBrutos));
      sincronizarCidade();
      projetos.sincronizarArquivosMcp();
      snap();
    },
    docker: {
      dataDir,
      raizesBloqueadas: raizesBloqueadasProjeto,
      projetos: PROJETOS,
      localizarProjeto,
      ...docker,
      gerarTemplateCompose,
      persistirConfigDisco,
      snap
    }
  });

  function atualizarGitInfoCidade() {
    return git.atualizarGitInfoCidade(PROJETOS.values());
  }

  function atualizarEstadoInicial() {
    return Promise.all([cli.escanearClisSistema(), integracoes.escanearIntegracoesSistema(), atualizarGitInfoCidade()]);
  }

  function lerRecursos() {
    return coletarRecursosSistema(obterConfig().porta, contarFilhos());
  }

  async function resetarEstadoLimpo() {
    for (const rt of PROJETOS.values()) cancelarExecucoesProjeto(rt);
    const limpeza = pararFilhos();
    config.restaurarConfigLimpa();
    db.limparHistorico();
    sincronizarCidade();
    persistirConfigDisco();
    await limpeza;
    return cli.escanearClisSistema();
  }

  function encerrarProcessos() {
    clearInterval(cicloTimer);
    for (const rt of PROJETOS.values()) cancelarExecucoesProjeto(rt);
    cli.encerrarInstalacoesCli();
    return executorCli.encerrarFilhos();
  }

  return {
    config, projetos, git, cli, integracoes, notas, conexoesIa, orquestrador,
    salvarOnboarding: db.salvarOnboarding,
    executarTerminal, tratarApiHttp, pararFilhos, snap, atualizarGitInfoCidade,
    atualizarEstadoInicial, lerRecursos, resetarEstadoLimpo, encerrarProcessos,
    recuperarOrfaos: executorCli.recuperarOrfaos,
    raizesBloqueadasProjeto
  };
}
