import fs from 'node:fs';
import path from 'node:path';
import {
  execFile,
  execFileSync,
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
  type ExecException,
  type ExecFileOptions,
  type SpawnOptionsWithoutStdio
} from 'node:child_process';

function expandirDirHome(p: string, homeDir: string) {
  if (!p) return '';
  if (!homeDir) return p;
  if (p === '~') return homeDir;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(homeDir, p.slice(2));
  if (p.startsWith('$HOME/')) return path.join(homeDir, p.slice(6));
  if (/^%USERPROFILE%[\\/]/i.test(p)) return path.join(homeDir, p.slice(14));
  return p;
}
function listarBinsNvm(homeDir: string) {
  if (!homeDir || process.platform === 'win32') return [];
  const nvmDir = path.join(homeDir, '.nvm', 'versions', 'node');
  try {
    if (!fs.existsSync(nvmDir)) return [];
    return fs.readdirSync(nvmDir)
      .sort().reverse()
      .map(v => path.join(nvmDir, v, 'bin'))
      .filter(d => fs.existsSync(d));
  } catch { return []; }
}
function escaparArgCmdWin(s: string) {
  const txt = String(s ?? '');
  if (/[\r\n\0]/.test(txt)) throw new Error('Argumento contém caractere de controle inválido');
  if (!txt) return '""';
  const esc = txt.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1');
  return `"${esc.replace(/([()%!^"<>&|])/g, '^$1')}"`;
}

function montarInvocacaoSegura(bin: string, args: readonly string[] = []) {
  const listaArgs = Array.isArray(args) ? args.map(String) : [];
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(String(bin || ''))) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const cmdLine = `"${String(bin).replace(/"/g, '""')}"${listaArgs.length ? ' ' + listaArgs.map(escaparArgCmdWin).join(' ') : ''}`;
    return { cmd: comspec, args: ['/d', '/s', '/c', `"${cmdLine}"`], optsExtra: { windowsVerbatimArguments: true, windowsHide: true } };
  }
  return { cmd: bin, args: listaArgs, optsExtra: process.platform === 'win32' ? { windowsHide: true } : {} };
}

export function execFileSeguro(
  bin: string,
  args: readonly string[],
  opts: Omit<ExecFileOptions, 'encoding' | 'shell'>,
  cb: (err: (Error & Pick<ExecException, 'code'>) | null, stdout: string, stderr: string) => void
): ChildProcess | void {
  let inv;
  try {
    inv = montarInvocacaoSegura(bin, args);
  } catch (err) {
    cb(err instanceof Error ? err : new Error(String(err)), '', '');
    return;
  }
  return execFile(inv.cmd, inv.args, { ...opts, ...inv.optsExtra, encoding: 'utf8', shell: false }, cb);
}

export function ehExecutavel(arq: string) {
  try {
    if (!arq || !fs.existsSync(arq) || !fs.statSync(arq).isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(arq, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

export function criarExecutorCli({ homeDir, obterExtraPath }: {
  homeDir: string;
  obterExtraPath: () => string;
}) {
  function obterDiretoriosPath() {
    const ehWin = process.platform === 'win32';
    const extras = String(obterExtraPath() || '')
      .split(path.delimiter)
      .map(s => expandirDirHome(s.trim(), homeDir))
      .filter(d => d && !(ehWin && d.startsWith('/opt/homebrew')));
    const fixos = ehWin
      ? [
          process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'bin') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'cursor', 'resources', 'app', 'bin') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Antigravity', 'bin') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps') : '',
          homeDir ? path.join(homeDir, '.local', 'bin') : '',
          homeDir ? path.join(homeDir, '.antigravity', 'bin') : '',
          homeDir ? path.join(homeDir, '.cargo', 'bin') : '',
          homeDir ? path.join(homeDir, '.bun', 'bin') : ''
        ].filter(Boolean)
      : [
          '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin',
          homeDir ? path.join(homeDir, '.local', 'bin') : '',
          homeDir ? path.join(homeDir, '.antigravity', 'bin') : '',
          homeDir ? path.join(homeDir, '.gemini', 'antigravity', 'bin') : '',
          '/Applications/Antigravity.app/Contents/Resources/app/bin',
          homeDir ? path.join(homeDir, '.npm-global', 'bin') : '',
          homeDir ? path.join(homeDir, '.volta', 'bin') : '',
          homeDir ? path.join(homeDir, '.asdf', 'shims') : '',
          homeDir ? path.join(homeDir, '.bun', 'bin') : '',
          homeDir ? path.join(homeDir, '.cargo', 'bin') : '',
          ...listarBinsNvm(homeDir)
        ].filter(Boolean);
    const atuais = String(process.env.PATH || '').split(path.delimiter).map(s => s.trim()).filter(Boolean);
    return [...new Set([...extras, ...fixos, ...atuais])];
  }
  const montarEnvCli = (): NodeJS.ProcessEnv => ({ ...process.env, PATH: obterDiretoriosPath().join(path.delimiter) });

  function procurarBinarioNoSistema(comando: string) {
    const limpo = String(comando || '').trim();
    if (!limpo) return '';
    if (path.isAbsolute(limpo)) return ehExecutavel(limpo) ? limpo : '';
    if (/[/\\]/.test(limpo)) return '';
    // No Windows, prioriza .exe/.cmd/.bat ANTES de arquivo sem extensão (evita escolher shim POSIX sh do npm)
    const sufixos = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
    for (const dir of obterDiretoriosPath()) {
      for (const suf of sufixos) {
        const c = path.join(dir, limpo + suf);
        if (ehExecutavel(c)) return c;
      }
    }
    // Fallback nativo: where (Windows) / which (macOS/Linux)
    if (/^[a-zA-Z0-9._-]+$/.test(limpo)) {
      try {
        const finder = process.platform === 'win32' ? 'where' : 'which';
        const out = execFileSync(finder, [limpo], { encoding: 'utf8', timeout: 1200, env: montarEnvCli(), windowsHide: true });
        const linhas = String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const preferido = process.platform === 'win32'
          ? (linhas.find(l => /\.(exe|cmd|bat)$/i.test(l) && ehExecutavel(l)) || linhas.find(ehExecutavel))
          : linhas.find(ehExecutavel);
        if (preferido) return preferido;
      } catch {}
    }
    return '';
  }
  function extrairVersaoBinario(caminhoBin: string): Promise<string> {
    return new Promise(resolve => {
      execFileSeguro(caminhoBin, ['--version'], { timeout: 2500, env: montarEnvCli() }, (err, stdout, stderr) => {
        const l = String(stdout || stderr || '').trim().split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
        resolve(l ? l.slice(0, 120) : (err ? 'instalado' : ''));
      });
    });
  }
  function procurarBinarioComAliases(cmdPref: string, aliases: readonly string[] = []) {
    const cands = [...new Set([cmdPref, ...(aliases || [])].filter(Boolean))];
    for (const c of cands) {
      const p = procurarBinarioNoSistema(c);
      if (p) return { comando: c, caminho: p };
    }
    return { comando: cmdPref || aliases[0] || '', caminho: '' };
  }

  const filhos = new Set<ChildProcessWithoutNullStreams>();

  function spawnSeguro(bin: string, args: readonly string[], opts: Pick<SpawnOptionsWithoutStdio, 'cwd' | 'env'>) {
    const inv = montarInvocacaoSegura(bin, args);
    const proc = spawn(inv.cmd, inv.args, { ...opts, ...inv.optsExtra, shell: false });
    filhos.add(proc);
    const remover = () => { filhos.delete(proc); };
    proc.once('error', remover);
    proc.once('close', remover);
    return proc;
  }

  function pararFilhos({ ignorarErros = false, limpar = false } = {}) {
    for (const proc of filhos) {
      try {
        proc.kill();
      } catch (err) {
        if (!ignorarErros) throw err;
      }
    }
    if (limpar) filhos.clear();
  }

  function executarCliTexto(cwd: string, bin: string, args: readonly string[]): Promise<string> {
    return new Promise(resolve => {
      execFileSeguro(bin, args, { cwd, env: montarEnvCli() }, (err, stdout) => resolve(err ? '' : stdout));
    });
  }

  return {
    montarEnvCli,
    procurarBinarioNoSistema,
    procurarBinarioComAliases,
    extrairVersaoBinario,
    spawnSeguro,
    pararFilhos,
    executarCliTexto,
    contarFilhos: () => filhos.size
  };
}
