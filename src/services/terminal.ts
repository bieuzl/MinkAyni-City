import type { criarEstadoConfig } from '../config/settings.js';
import { tokenizarComandoSeguro } from '../security/commandGuard.js';
import { validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { criarExecutorCli } from './cli-runner.js';
import type { criarOrquestradorProjetos } from './orchestrator.js';
import type { ProjetoRuntime } from './project-runtime.js';

type EventoTerminal =
  | { t: 'terminalSaida'; sessaoId: string; tipo: 'err' | 'out'; texto: string }
  | { t: 'terminalSaida'; sessaoId: string; tipo: 'done'; codigo: number }
  | {
      t: 'aprovarComandoTerminal';
      approvalId: string;
      projetoId: string;
      sessaoId: string;
      origem: 'terminal';
      comando: string;
      destrutivo: boolean;
      motivo: string;
      expiresAt: number;
    };

interface DependenciasTerminal {
  executorCli: Pick<ReturnType<typeof criarExecutorCli>, 'montarEnvCli' | 'procurarBinarioNoSistema' | 'spawnSeguro' | 'pararProcesso'>;
  config: Pick<ReturnType<typeof criarEstadoConfig>, 'analisarComando' | 'seg' | 'aprovacoesCmd'>;
  dataDir: string;
  registrarAtividade: ReturnType<typeof criarOrquestradorProjetos>['registrarAtividade'];
}

export function criarTerminalIntegrado({ executorCli, config, dataDir, registrarAtividade }: DependenciasTerminal) {
  const { montarEnvCli, procurarBinarioNoSistema, spawnSeguro, pararProcesso } = executorCli;
  const { analisarComando, seg, aprovacoesCmd } = config;

  return function executarTerminal(
    rt: ProjetoRuntime | undefined,
    d: { comando: string; sessaoId?: unknown; approvalId?: unknown },
    emitir: (evento: EventoTerminal) => void
  ) {
    const sessaoId = String(d.sessaoId || 'console');
    const linha = d.comando.trim();
    if (!linha) return;

    // Falha fechado: nunca usa AYLLU_DATA_DIR como cwd quando não há projeto válido.
    const cwdCheck = validarCwdProjetoSeguro(rt && rt.pastaValida ? rt.WD : '', dataDir);
    if (!cwdCheck.ok || !cwdCheck.cwd || !rt) {
      const msgErro = cwdCheck.erro || 'Nenhum projeto valido selecionado para o terminal.';
      emitir({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `[Segurança] ${msgErro}\n` });
      emitir({ t: 'terminalSaida', sessaoId, tipo: 'done', codigo: 1 });
      return;
    }
    const cwdExec = cwdCheck.cwd;

    const analise = analisarComando(linha);
    const exigeAprovacao = analise.destrutivo || seg().aprovarComandosTerminal;
    if (exigeAprovacao) {
      const approvalId = typeof d.approvalId === 'string' ? d.approvalId.trim() : '';
      const autorizado = approvalId && aprovacoesCmd.consumir(approvalId, linha, cwdExec, rt.id);
      if (!autorizado) {
        const motivo = analise.destrutivo
          ? `Comando destrutivo detectado (${analise.motivo})`
          : 'Aprovação explícita de comandos no terminal está ativada.';
        const pendApr = aprovacoesCmd.solicitar({
          comando: linha,
          cwd: cwdExec,
          projetoId: rt.id,
          sessaoId,
          origem: 'terminal',
          motivo
        });
        emitir({
          t: 'aprovarComandoTerminal',
          approvalId: pendApr.approvalId,
          projetoId: rt.id,
          sessaoId,
          origem: 'terminal',
          comando: linha,
          destrutivo: analise.destrutivo,
          motivo,
          expiresAt: pendApr.expiresAt
        });
        emitir({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `[Segurança] ${motivo} Confirmação obrigatória pendente (${pendApr.approvalId}).\n` });
        emitir({ t: 'terminalSaida', sessaoId, tipo: 'done', codigo: 126 });
        return;
      }
    }

    const [cmdRaw, ...args] = tokenizarComandoSeguro(linha);
    if (cmdRaw === undefined) return;
    const bin = procurarBinarioNoSistema(cmdRaw) || cmdRaw;
    registrarAtividade(rt, `Terminal: ${linha.slice(0, 90)}`, 'voce', 'info');
    try {
      const proc = spawnSeguro(bin, args, { cwd: cwdExec, env: { ...montarEnvCli(), FORCE_COLOR: '1' } });
      const tmr = setTimeout(() => { void pararProcesso(proc); }, 30000);
      proc.stdout.on('data', chunk => {
        emitir({ t: 'terminalSaida', sessaoId, tipo: 'out', texto: chunk.toString() });
      });
      proc.stderr.on('data', chunk => {
        emitir({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: chunk.toString() });
      });
      proc.on('error', err => {
        clearTimeout(tmr);
        emitir({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `Erro ao executar "${cmdRaw}": ${err.message}\n` });
      });
      proc.on('close', code => {
        clearTimeout(tmr);
        emitir({ t: 'terminalSaida', sessaoId, tipo: 'done', codigo: code ?? 0 });
      });
    } catch (err) {
      emitir({ t: 'terminalSaida', sessaoId, tipo: 'err', texto: `Falha: ${err instanceof Error ? err.message : String(err)}\n` });
    }
  };
}
