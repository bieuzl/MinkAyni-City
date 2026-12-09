import { execFile, execFileSync, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';

const WINDOWS = process.platform === 'win32';
const MARCADOR = 'AYLLU_CHILD_PROCESS_ID';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const PRAZO_SIGTERM = 500;

interface Identidade {
  pid: number;
  inicio: string;
}

interface Filho extends Identidade {
  marcador: string;
  hashComando?: string;
}

interface Estado {
  dono: Identidade;
  filhos: Filho[];
}

function pidValido(pid: unknown): pid is number {
  return typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 1 && pid <= 0x7fffffff;
}

function existe(pid: number) {
  try { return process.kill(pid, 0); }
  catch (erro) { return (erro as NodeJS.ErrnoException).code !== 'ESRCH'; }
}

function binWindows(arquivo: string) {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', arquivo);
}

function obterStatLinux(pid: number) {
  const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
  // O nome entre parênteses pode conter espaços e parênteses.
  return stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/);
}

function obterIdentidadeWindows(pid: number, incluirComando: boolean): Pick<Filho, 'inicio' | 'hashComando'> {
  try {
    const codigo = [
      '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
      `$proc = Get-Process -Id ${pid} -ErrorAction Stop`,
      '$inicio = [string]$proc.StartTime.ToFileTimeUtc()',
      incluirComando
        ? `$comando = (Get-CimInstance -ClassName Win32_Process -Filter 'ProcessId = ${pid}' -Property CommandLine -ErrorAction SilentlyContinue).CommandLine`
        : '$comando = $null',
      'if ($proc.HasExited) { exit 1 }',
      '[pscustomobject]@{inicio = $inicio; comando = $comando} | ConvertTo-Json -Compress'
    ].join('\n');
    const saida = execFileSync(binWindows('WindowsPowerShell/v1.0/powershell.exe'), [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(codigo, 'utf16le').toString('base64')
    ], { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const { inicio, comando } = JSON.parse(saida) as { inicio?: string; comando?: string };
    if (typeof inicio === 'string' && /^\d{16,20}$/.test(inicio)) {
      // O CIM devolve a linha original com aspas e barras. Persiste apenas o hash.
      const hashComando = comando ? createHash('sha256').update(comando).digest('hex') : undefined;
      return { inicio, hashComando };
    }
  } catch {}
  return { inicio: '' };
}

function inicioProcesso(pid: number): string {
  try {
    if (WINDOWS) return obterIdentidadeWindows(pid, false).inicio;
    if (process.platform === 'linux') {
      const inicio = obterStatLinux(pid)[19];
      if (!inicio) return '';
      const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
      return `${boot}:${inicio}`;
    }
    return execFileSync('/bin/ps', ['-p', String(pid), '-o', 'lstart=,ucomm='], {
      encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, LC_ALL: 'C' }
    }).trim();
  } catch { return ''; }
}

function grupoTemMarcador({ pid, marcador }: Filho) {
  if (!existe(-pid)) return false;
  const entrada = `${MARCADOR}=${marcador}`;
  try {
    if (process.platform === 'linux') {
      const pertence = (membro: number) => {
        try {
          const stat = obterStatLinux(membro);
          return stat[0] !== 'Z' && Number(stat[2]) === pid &&
            fs.readFileSync(`/proc/${membro}/environ`, 'utf8').split('\0').includes(entrada);
        } catch { return false; }
      };
      return pertence(pid) || fs.readdirSync('/proc').some(nome => /^\d+$/.test(nome) && pertence(Number(nome)));
    }
    const candidatos = execFileSync('/bin/ps', ['-ax', '-o', 'pid=,pgid='], {
      encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore']
    }).split('\n').flatMap(linha => {
      const [membro, grupo] = linha.trim().split(/\s+/).map(Number);
      return pidValido(membro) && grupo === pid ? [membro] : [];
    });
    if (!candidatos.length) return false;
    const linhas = execFileSync('/bin/ps', ['-wwE', '-p', candidatos.join(','), '-o', 'pgid=,command='], {
      encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore']
    }).split('\n');
    return linhas.some(linha => {
      const [grupo, ...campos] = linha.trim().split(/\s+/);
      return Number(grupo) === pid && campos.includes(entrada);
    });
  } catch { return false; }
}

function sinalizarGrupo(pid: number, sinal: NodeJS.Signals) {
  try { return process.kill(-pid, sinal); }
  catch (erro) {
    if ((erro as NodeJS.ErrnoException).code !== 'ESRCH') throw erro;
    return false;
  }
}

async function encerrarArvore(filho: Filho, ativo?: ChildProcess) {
  const raizAtiva = () => ativo?.exitCode === null && ativo.signalCode === null;
  if (WINDOWS) {
    if (!raizAtiva()) {
      if (!filho.inicio) return;
      const identidade = obterIdentidadeWindows(filho.pid, filho.hashComando !== undefined);
      if (identidade.inicio !== filho.inicio || identidade.hashComando !== filho.hashComando) return;
    }
    await new Promise<void>((resolve, reject) => {
      execFile(binWindows('taskkill.exe'), ['/PID', String(filho.pid), '/T', '/F'], {
        windowsHide: true, timeout: 3000
      }, erro => {
        if (erro && existe(filho.pid)) reject(erro);
        else resolve();
      });
    });
    return;
  }
  if (!raizAtiva() && !grupoTemMarcador(filho)) return;
  if (!sinalizarGrupo(filho.pid, 'SIGTERM')) return;
  await esperar(PRAZO_SIGTERM);
  if (raizAtiva() || grupoTemMarcador(filho)) sinalizarGrupo(filho.pid, 'SIGKILL');
}

function lerIdentidade(valor: unknown): valor is Identidade {
  if (!valor || typeof valor !== 'object') return false;
  const id = valor as Partial<Identidade>;
  return pidValido(id.pid) && typeof id.inicio === 'string';
}

function lerEstado(caminho: string): Estado | null {
  const estado = JSON.parse(fs.readFileSync(caminho, 'utf8')) as Partial<Estado> | null;
  if (!lerIdentidade(estado?.dono) || !Array.isArray(estado?.filhos)) return null;
  return {
    dono: estado.dono,
    filhos: estado.filhos.filter((filho): filho is Filho => {
      if (!lerIdentidade(filho)) return false;
      const { marcador, hashComando } = filho as Filho;
      return typeof marcador === 'string' && UUID.test(marcador) &&
        (hashComando === undefined || (typeof hashComando === 'string' && /^[0-9a-f]{64}$/.test(hashComando)));
    })
  };
}

export function criarRastreadorProcessos(dataDir?: string, avisar: (mensagem: string) => void = () => {}) {
  // Cada servidor possui seu próprio arquivo para compartilhar AYLLU_DATA_DIR sem sobrescrever outros PIDs.
  const pasta = dataDir && path.join(dataDir, 'active-pids');
  const arquivo = pasta && path.join(pasta, `${process.pid}-${randomUUID()}.json`);
  const dono = { pid: process.pid, inicio: pasta ? inicioProcesso(process.pid) : '' };
  const ativos = new Map<ChildProcess, { filho: Filho; encerrando?: Promise<void> }>();

  function persistir() {
    if (!pasta || !arquivo) return;
    try {
      if (ativos.size === 0) {
        fs.rmSync(arquivo, { force: true });
        return;
      }
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      const estado: Estado = { dono, filhos: [...ativos.values()].map(({ filho }) => filho) };
      fs.writeFileSync(arquivo + '.tmp', JSON.stringify(estado), { mode: 0o600 });
      fs.renameSync(arquivo + '.tmp', arquivo);
    } catch { avisar('Falha ao persistir PIDs ativos'); }
  }

  function remover(proc: ChildProcess) {
    ativos.delete(proc);
    persistir();
  }

  function registrar(proc: ChildProcess, marcador: string, limparDescendentes: boolean) {
    if (!pidValido(proc.pid)) return;
    const identidade = WINDOWS && pasta ? obterIdentidadeWindows(proc.pid, true) : { inicio: '' };
    const registro: { filho: Filho; encerrando?: Promise<void> } = {
      filho: { pid: proc.pid, marcador, ...identidade }
    };
    ativos.set(proc, registro);
    persistir();
    proc.once('close', () => {
      if (registro.encerrando) return;
      if (limparDescendentes && !WINDOWS && existe(-registro.filho.pid)) void parar(proc);
      else remover(proc);
    });
  }

  function parar(proc: ChildProcess): Promise<void> {
    const registro = ativos.get(proc);
    if (!registro) return Promise.resolve();
    return registro.encerrando ??= encerrarArvore(registro.filho, proc).then(() => remover(proc), () => {
      registro.encerrando = undefined;
      avisar('Falha ao encerrar árvore de processos');
    });
  }

  async function recuperarOrfaos() {
    if (!pasta) return;
    let nomes;
    try { nomes = fs.readdirSync(pasta, { withFileTypes: true }); }
    catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') avisar('Falha ao ler PIDs residuais');
      return;
    }
    await Promise.all(nomes.map(async item => {
      if (!item.isFile() || !/^\d+-[0-9a-f-]{36}\.json(?:\.tmp)?$/.test(item.name)) return;
      const caminho = path.join(pasta, item.name);
      const pidDono = Number(item.name.split('-')[0]);
      if (!pidValido(pidDono)) return;
      // Um arquivo temporário de um servidor vivo pode ainda estar sendo escrito.
      if (item.name.endsWith('.tmp') && existe(pidDono)) return;
      try {
        let estado;
        try { estado = lerEstado(caminho); }
        catch (erro) { if (!(erro instanceof SyntaxError)) throw erro; }
        if (estado && estado.dono.pid === pidDono) {
          if (existe(pidDono)) {
            const inicio = estado.dono.inicio && inicioProcesso(pidDono);
            if (!inicio || inicio === estado.dono.inicio) return;
          }
          await Promise.all(estado.filhos.filter(filho => filho.pid !== process.pid)
            .map(filho => encerrarArvore(filho).catch(() => avisar('Falha ao encerrar árvore de processos'))));
        }
        fs.rmSync(caminho, { force: true });
      } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') avisar('Falha ao ler PIDs residuais');
      }
    }));
  }

  return {
    prepararAmbiente(env: NodeJS.ProcessEnv = process.env) {
      const marcador = randomUUID();
      return { marcador, env: { ...env, [MARCADOR]: marcador } };
    },
    registrar, parar, recuperarOrfaos,
    pararTodos: () => Promise.all([...ativos.keys()].map(parar)),
    contar: () => ativos.size
  };
}
