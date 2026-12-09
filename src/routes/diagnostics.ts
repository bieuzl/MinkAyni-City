import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { criarEstadoConfig } from '../config/settings.js';
import { objetoConfig } from '../config/values.js';
import { sanitizarRegistroLog } from '../logging/logger.js';
import { responderJson, type RotasApi } from './http.js';

const LIMITE_BYTES = 128 * 1024;
const LIMITE_LINHAS = 80;
const MENSAGENS_FIXAS = new Set([
  'Servidor iniciado',
  'Backend embarcado iniciado',
  'safeStorage indisponível; usando o fallback do cofre local',
  'Falha ao decifrar vault.key.enc; regenerando chave mestra protegida',
  'Falha ao recuperar a janela do Ayllu',
  'Renderer encerrado inesperadamente',
  'Falha ao carregar a janela do Ayllu',
  'Falha ao encerrar backend embarcado',
  'Falha fatal no processo',
  'Prazo para encerramento gracioso excedido',
  'Falha durante encerramento',
  'Falha ao persistir PIDs ativos',
  'Falha ao encerrar árvore de processos',
  'Falha ao ler PIDs residuais'
]);
const EVENTOS = new Set(['startup', 'uncaughtException', 'unhandledRejection', 'render-process-gone']);
const MOTIVOS_RENDERER = new Set(['abnormal-exit', 'killed', 'crashed', 'oom', 'launch-failed', 'integrity-failure', 'memory-eviction']);
const NIVEIS = new Set(['info', 'warn', 'error']);
const ERROS = new Set(['Error', 'TypeError', 'SyntaxError', 'RangeError', 'ReferenceError', 'AggregateError']);
const CODIGOS_ERRO = new Set(['EACCES', 'EADDRINUSE', 'ECONNREFUSED', 'ENOENT', 'ENOSPC', 'EPERM', 'ETIMEDOUT', 'ERR_SQLITE_ERROR']);
const MODOS_SQLITE = new Set(['delete', 'truncate', 'persist', 'memory', 'wal', 'off']);

function valorPermitido(valor: unknown, permitidos: ReadonlySet<string>) {
  return typeof valor === 'string' && permitidos.has(valor) ? valor : undefined;
}

function inteiro(valor: unknown) {
  return typeof valor === 'number' && Number.isSafeInteger(valor) ? valor : undefined;
}

function lerLinhaSanitizada(linha: string) {
  // Logs antigos podem conter valores arbitrários sem rótulo. Só os campos previstos entram no pacote.
  try {
    const registro = objetoConfig(sanitizarRegistroLog(JSON.parse(linha)));
    const metadados = objetoConfig(registro.metadados);
    const erro = objetoConfig(metadados.erro);
    const timestamp = typeof registro.timestamp === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(registro.timestamp) ? registro.timestamp : undefined;
    return {
      timestamp,
      nivel: valorPermitido(registro.nivel, NIVEIS),
      mensagem: valorPermitido(registro.mensagem, MENSAGENS_FIXAS) ?? '[REDACTED]',
      evento: valorPermitido(metadados.evento, EVENTOS),
      motivo: valorPermitido(metadados.reason, MOTIVOS_RENDERER),
      codigoSaida: inteiro(metadados.exitCode),
      classeErro: valorPermitido(erro.name, ERROS),
      codigoErro: valorPermitido(erro.code, CODIGOS_ERRO)
    };
  } catch { return { mensagem: '[REDACTED]' }; }
}

async function lerLog(dataDir: string, arquivo: 'ayllu.log' | 'electron.log') {
  try {
    const handle = await open(path.join(dataDir, 'logs', arquivo),
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return { status: 'indisponivel', linhas: [] };
      const inicio = Math.max(0, stat.size - LIMITE_BYTES);
      const dados = Buffer.alloc(stat.size - inicio);
      const { bytesRead } = await handle.read(dados, 0, dados.length, inicio);
      const linhas = dados.toString('utf8', 0, bytesRead).split('\n');
      if (inicio) linhas.shift();
      return { status: 'ok', linhas: linhas.filter(linha => linha.trim()).slice(-LIMITE_LINHAS).map(lerLinhaSanitizada) };
    } finally { await handle.close(); }
  } catch (erro) {
    return { status: (erro as NodeJS.ErrnoException).code === 'ENOENT' ? 'ausente' : 'indisponivel', linhas: [] };
  }
}

function resumirBanco(obterResumo: () => object) {
  try {
    const resumo = objetoConfig(obterResumo());
    return {
      status: 'ok', engine: 'node:sqlite',
      journalMode: valorPermitido(resumo.journalMode, MODOS_SQLITE),
      schemaVersion: inteiro(resumo.schemaVersion),
      migradoDeJson: resumo.migradoDeJson === true
    };
  } catch { return { status: 'indisponivel', engine: 'node:sqlite' }; }
}

interface DependenciasDiagnostico {
  appVersion: string;
  dataDir: string;
  obterResumoBanco: () => object;
  config: Pick<ReturnType<typeof criarEstadoConfig>, 'amb' | 'flux' | 'seg'>;
}

export function criarRotasDiagnostico({ appVersion, dataDir, obterResumoBanco, config }: DependenciasDiagnostico): RotasApi {
  return {
    'GET /api/diagnostics/export': async (_q, r) => {
      const [ayllu, electron] = await Promise.all([lerLog(dataDir, 'ayllu.log'), lerLog(dataDir, 'electron.log')]);
      const ambiente = config.amb();
      const fluxos = config.flux();
      const seguranca = config.seg();
      return responderJson(r, 200, {
        ok: true,
        exportedAt: new Date().toISOString(),
        ambiente: {
          ayllu: appVersion,
          plataforma: process.platform,
          arquitetura: process.arch,
          versaoSO: /^\d+(?:\.\d+)*/.exec(os.release())?.[0] ?? null,
          node: process.versions.node,
          electron: process.versions.electron ?? null
        },
        banco: resumirBanco(obterResumoBanco),
        config: {
          ambiente: { isolamentoWorktree: ambiente.isolamentoWorktree, autoSalvarConfig: ambiente.autoSalvarConfig },
          fluxos: { verificacaoPosEntrega: fluxos.verificacaoPosEntrega, salvarArtefatosHistorico: fluxos.salvarArtefatosHistorico },
          seguranca: {
            restringirPastaProjeto: seguranca.restringirPastaProjeto,
            bloquearDestrutivos: seguranca.bloquearDestrutivos,
            aprovarComandosTerminal: seguranca.aprovarComandosTerminal
          }
        },
        logs: { 'ayllu.log': ayllu, 'electron.log': electron }
      });
    }
  };
}
