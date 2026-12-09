import { AGENT_PROFILES, CATALOGO_CLIS } from '../config/agent-profiles.js';
import type { criarEstadoConfig } from '../config/settings.js';
import type { criarExecutorCli } from './cli-runner.js';

interface StatusCliAuth {
  instalado: boolean;
  logado: boolean;
  conta: string;
  detalhe: string;
}

interface StatusInstalacao {
  id: string;
  estado: 'instalando' | 'cancelado' | 'concluido' | 'erro';
  detalhe: string;
}

interface DependenciasCli {
  executorCli: ReturnType<typeof criarExecutorCli>;
  config: Pick<ReturnType<typeof criarEstadoConfig>, 'perfis' | 'agCfg'>;
  dataDir: string;
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarFerramentasCli({ executorCli, config, dataDir }: DependenciasCli) {
  const { perfis, agCfg } = config;
  const {
    montarEnvCli, procurarBinarioNoSistema, procurarBinarioComAliases, extrairVersaoBinario,
    spawnSeguro, execFileSeguro, pararProcesso, executarCliTexto: sh
  } = executorCli;
  const instalacoesAtivas = new Map<string, { proc: ReturnType<typeof spawnSeguro>; cancelado: boolean }>();

  let clisDetectadas = CATALOGO_CLIS.map(item => {
    const pf = perfis()[item.id];
    const cmdAlvo = pf?.comando || item.comando;
    const caminho = procurarBinarioNoSistema(cmdAlvo);
    return {
      id: item.id, nome: item.nome, comando: cmdAlvo, categoria: item.categoria,
      instalado: Boolean(caminho), caminho, versao: '',
      presetArgs: Array.isArray(pf?.args) ? [...pf.args] : [...item.presetArgs],
      descricao: pf?.descricao || item.descricao
    };
  });

  async function escanearClisSistema() {
    const mapa = perfis();
    const acPrefs = agCfg().preferencias || {};
    clisDetectadas = await Promise.all(CATALOGO_CLIS.map(async item => {
      const pf = mapa[item.id];
      const pref = acPrefs[item.id];
      const cmdAlvo = pref?.comando || pf?.comando || item.comando;
      const found = procurarBinarioComAliases(cmdAlvo, item.aliases);
      const instalado = Boolean(found.caminho);
      return {
        id: item.id, nome: item.nome, comando: found.comando || cmdAlvo, categoria: item.categoria,
        installCmd: item.installCmd || '',
        instalado, caminho: found.caminho, versao: found.caminho ? await extrairVersaoBinario(found.caminho) : '',
        presetArgs: Array.isArray(pf?.args) ? [...pf.args] : [...item.presetArgs],
        descricao: pf?.descricao || item.descricao
      };
    }));
    return clisDetectadas;
  }
  async function checarCliAuth(comando: string, args: string[]): Promise<StatusCliAuth> {
    const bin = procurarBinarioNoSistema(comando);
    if (!bin) return { instalado: false, logado: false, conta: '', detalhe: '' };
    return new Promise(resolve => {
      execFileSeguro(bin, args, { timeout: 3500, env: montarEnvCli() }, (err, out, errOut) => {
        const txt = `${out || ''}\n${errOut || ''}`.trim();
        const logado = !err && /logged in/i.test(txt);
        const mAcc = txt.match(/account\s+([^\s(]+)/i) || txt.match(/as\s+([^\s(]+)/i);
        resolve({ instalado: true, logado, conta: mAcc?.[1] || '', detalhe: txt.split(/\r?\n/)[0]?.slice(0, 100) || '' });
      });
    });
  }

  async function abrirPastaNoApp(wdAlvo: string, app: string) {
    const mapaEdit: Record<string, [string, string]> = { vscode: ['code', 'Visual Studio Code'], cursor: ['cursor', 'Cursor'], zed: ['zed', 'Zed'] };
    if (process.platform === 'win32') {
      if (app === 'finder') return sh(wdAlvo, 'explorer.exe', [wdAlvo]);
      if (app === 'terminal') {
        const wt = procurarBinarioNoSistema('wt');
        if (wt) return sh(wdAlvo, wt, ['-d', wdAlvo]);
        return sh(wdAlvo, process.env.ComSpec || 'cmd.exe', ['/c', 'start', '""', '/D', wdAlvo, 'cmd.exe']);
      }
      const info = mapaEdit[app];
      if (!info) throw new Error('Editor inválido');
      const bin = procurarBinarioNoSistema(info[0]);
      if (bin) return sh(wdAlvo, bin, [wdAlvo]);
      throw new Error(`${info[1]} não encontrado no PATH do Windows`);
    }
    if (process.platform === 'linux') {
      if (app === 'finder') return sh(wdAlvo, 'xdg-open', [wdAlvo]);
      if (app === 'terminal') {
        const termBin = procurarBinarioNoSistema('x-terminal-emulator') || procurarBinarioNoSistema('gnome-terminal') || procurarBinarioNoSistema('konsole');
        if (!termBin) throw new Error('Emulador de terminal não encontrado no PATH');
        return sh(wdAlvo, termBin, ['--working-directory', wdAlvo]);
      }
      const info = mapaEdit[app];
      if (!info) throw new Error('Editor inválido');
      const bin = procurarBinarioNoSistema(info[0]);
      if (bin) return sh(wdAlvo, bin, [wdAlvo]);
      throw new Error(`${info[1]} não encontrado no PATH`);
    }
    if (app === 'finder') return sh(wdAlvo, 'open', [wdAlvo]);
    if (app === 'terminal') return sh(wdAlvo, 'open', ['-a', 'Terminal', wdAlvo]);
    const info = mapaEdit[app];
    if (!info) throw new Error('Editor inválido');
    const bin = procurarBinarioNoSistema(info[0]);
    if (bin) return sh(wdAlvo, bin, [wdAlvo]);
    return sh(wdAlvo, 'open', ['-a', info[1], wdAlvo]);
  }

  function instalarAgenteCli(id: string, publicar: (status: StatusInstalacao) => void, notificarAtualizacao: () => void) {
    const profile = AGENT_PROFILES[id];
    if (!profile) return;
    if (instalacoesAtivas.has(id)) return;
    if (!profile.installSpec) {
      publicar({ id, estado: 'erro', detalhe: profile.installCmd || 'Instalação manual necessária.' });
      return;
    }
    const bin = procurarBinarioNoSistema(profile.installSpec.cmd);
    if (!bin) {
      publicar({ id, estado: 'erro', detalhe: `Gerenciador "${profile.installSpec.cmd}" não encontrado no PATH.` });
      return;
    }
    publicar({ id, estado: 'instalando', detalhe: `Instalando ${profile.nome}…` });
    try {
      const proc = spawnSeguro(bin, profile.installSpec.args, { cwd: dataDir, env: montarEnvCli() });
      const rec = { proc, cancelado: false };
      instalacoesAtivas.set(id, rec);
      let out = '', err = '';
      proc.stdout.on('data', chunk => { out += chunk.toString(); });
      proc.stderr.on('data', chunk => { err += chunk.toString(); });
      const removerInstalacao = () => {
        if (instalacoesAtivas.get(id) === rec) instalacoesAtivas.delete(id);
      };
      proc.on('error', e => {
        removerInstalacao();
        if (rec.cancelado) publicar({ id, estado: 'cancelado', detalhe: 'Cancelado' });
        else publicar({ id, estado: 'erro', detalhe: e.message });
      });
      proc.on('close', async (code, signal) => {
        removerInstalacao();
        if (rec.cancelado || signal) {
          publicar({ id, estado: 'cancelado', detalhe: 'Cancelado' });
          return;
        }
        if (code === 0) {
          await escanearClisSistema();
          notificarAtualizacao();
          publicar({ id, estado: 'concluido', detalhe: 'Instalado' });
        } else {
          const ultLinha = (err || out || '').trim().split(/\r?\n/).filter(Boolean).pop() || `Falha na instalação (código ${code})`;
          publicar({ id, estado: 'erro', detalhe: ultLinha.slice(0, 140) });
        }
      });
    } catch (e) {
      instalacoesAtivas.delete(id);
      publicar({ id, estado: 'erro', detalhe: mensagemErro(e) });
    }
  }

  function cancelarInstalacaoCli(id: string, publicar: (status: StatusInstalacao) => void) {
    const rec = instalacoesAtivas.get(id);
    if (rec) {
      rec.cancelado = true;
      void pararProcesso(rec.proc);
      instalacoesAtivas.delete(id);
      publicar({ id, estado: 'cancelado', detalhe: 'Cancelado' });
    }
  }

  function encerrarInstalacoesCli() {
    for (const rec of instalacoesAtivas.values()) {
      rec.cancelado = true;
      void pararProcesso(rec.proc);
    }
    instalacoesAtivas.clear();
  }

  function obterClisDetectadas() { return clisDetectadas; }

  return { obterClisDetectadas, escanearClisSistema, checarCliAuth, abrirPastaNoApp, instalarAgenteCli, cancelarInstalacaoCli, encerrarInstalacoesCli };
}
