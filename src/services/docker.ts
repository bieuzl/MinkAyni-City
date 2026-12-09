import fs from 'node:fs';
import path from 'node:path';
import { ehExecutavel, type criarExecutorCli } from './cli-runner.js';
import type { ProjetoRuntime } from './project-runtime.js';

interface ResultadoDocker {
  ok: boolean;
  instalado: boolean;
  codigo: number;
  stdout: string;
  stderr: string;
}

interface ContainerCompose {
  ID?: string;
  Id?: string;
  Name?: string;
  Service?: string;
  Image?: string;
  State?: string;
  Status?: string;
  Ports?: string;
  Publishers?: { PublishedPort?: number; TargetPort?: number; Protocol?: string }[];
}

interface DependenciasDocker {
  executorCli: Pick<ReturnType<typeof criarExecutorCli>, 'montarEnvCli' | 'procurarBinarioNoSistema' | 'execFileSeguro'>;
  root: string;
  homeDir: string;
  estaDentroDe: (alvo: string, base: string) => boolean;
}

export function criarServicoDocker({ executorCli, root, homeDir, estaDentroDe }: DependenciasDocker) {
  const { montarEnvCli, procurarBinarioNoSistema, execFileSeguro } = executorCli;

  const ARQUIVOS_COMPOSE = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];

  function encontrarBinarioDocker() {
    const encontrado = procurarBinarioNoSistema('docker');
    if (encontrado) return encontrado;
    const extras = process.platform === 'win32'
      ? [
          'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
          path.join(homeDir, 'AppData', 'Local', 'Programs', 'Docker', 'Docker', 'resources', 'bin', 'docker.exe')
        ]
      : [
          '/opt/homebrew/bin/docker',
          '/usr/local/bin/docker',
          '/usr/bin/docker',
          '/Applications/Docker.app/Contents/Resources/bin/docker'
        ];
    return extras.find(p => ehExecutavel(p)) || '';
  }

  function execDocker(args: string[], cwd = root, timeoutMs = 20000) {
    return new Promise<ResultadoDocker>(resolve => {
      const bin = encontrarBinarioDocker();
      if (!bin) {
        return resolve({ ok: false, instalado: false, codigo: -1, stdout: '', stderr: 'Docker CLI não encontrado no sistema.' });
      }
      execFileSeguro(bin, args, {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: montarEnvCli()
      }, (err, stdout = '', stderr = '') => {
        resolve({
          ok: !err,
          instalado: true,
          codigo: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || (err ? err.message : ''))
        });
      });
    });
  }

  function detectarComposeNoProjeto(wd: string) {
    if (!wd || !fs.existsSync(wd)) return null;
    for (const nome of ARQUIVOS_COMPOSE) {
      const full = path.join(wd, nome);
      if (estaDentroDe(full, wd) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        return { arquivo: nome, caminho: full };
      }
    }
    return null;
  }

  async function obterStatusDocker() {
    const bin = encontrarBinarioDocker();
    if (!bin) {
      return {
        instalado: false,
        rodando: false,
        binario: '',
        versaoDocker: '',
        versaoCompose: '',
        containersAtivos: 0,
        mensagem: 'Docker não instalado no sistema (opcional para usar o Ayllu).'
      };
    }
    const [infoRes, compRes] = await Promise.all([
      execDocker(['info', '--format', '{{json .}}'], root, 6000),
      execDocker(['compose', 'version', '--short'], root, 5000)
    ]);
    const versaoCompose = compRes.ok ? compRes.stdout.trim() : '';
    if (!infoRes.ok) {
      return {
        instalado: true,
        rodando: false,
        binario: bin,
        versaoDocker: '',
        versaoCompose,
        containersAtivos: 0,
        mensagem: 'Docker instalado, mas o daemon está parado. Abra o Docker Desktop ou inicie o serviço para gerenciar containers.'
      };
    }
    let parsed: { ServerVersion?: unknown; ContainersRunning?: unknown } = {};
    try { parsed = JSON.parse(infoRes.stdout); } catch {}
    return {
      instalado: true,
      rodando: true,
      binario: bin,
      versaoDocker: String(parsed.ServerVersion || '').trim(),
      versaoCompose,
      containersAtivos: Number(parsed.ContainersRunning || 0),
      mensagem: 'Docker ativo e pronto para gerenciar serviços dos projetos.'
    };
  }

  function parsearDockerComposePs(stdout: string): ContainerCompose[] {
    const txt = String(stdout || '').trim();
    if (!txt) return [];
    try {
      const arr: unknown = JSON.parse(txt);
      if (Array.isArray(arr)) return arr;
      if (arr && typeof arr === 'object') return [arr as ContainerCompose];
    } catch {}
    const itens: ContainerCompose[] = [];
    for (const linha of txt.split(/\r?\n/)) {
      const l = linha.trim();
      if (!l) continue;
      try { itens.push(JSON.parse(l)); } catch {}
    }
    return itens;
  }

  async function listarContainersProjeto(rt: Pick<ProjetoRuntime, 'id' | 'nome' | 'WD'>) {
    const compose = detectarComposeNoProjeto(rt.WD);
    const status = await obterStatusDocker();
    if (!compose || !status.rodando) {
      return {
        projetoId: rt.id,
        projetoNome: rt.nome,
        pasta: rt.WD,
        temCompose: Boolean(compose),
        arquivoCompose: compose ? compose.arquivo : '',
        dockerStatus: status,
        containers: []
      };
    }
    const res = await execDocker(['compose', 'ps', '-a', '--format', 'json'], rt.WD, 10000);
    const brutos = res.ok ? parsearDockerComposePs(res.stdout) : [];
    const containers = brutos.map(c => ({
      id: String(c.ID || c.Id || '').slice(0, 12),
      nome: String(c.Name || c.Service || ''),
      servico: String(c.Service || c.Name || ''),
      imagem: String(c.Image || ''),
      estado: String(c.State || c.Status || 'desconhecido'),
      status: String(c.Status || c.State || ''),
      portas: Array.isArray(c.Publishers)
        ? c.Publishers.filter(p => p.PublishedPort).map(p => `${p.PublishedPort}:${p.TargetPort}/${p.Protocol || 'tcp'}`).join(', ')
        : String(c.Ports || '')
    }));
    return {
      projetoId: rt.id,
      projetoNome: rt.nome,
      pasta: rt.WD,
      temCompose: true,
      arquivoCompose: compose.arquivo,
      dockerStatus: status,
      containers,
      erro: res.ok ? '' : (res.stderr || '').trim().slice(0, 260)
    };
  }

  return { obterStatusDocker, listarContainersProjeto, detectarComposeNoProjeto, execDocker };
}

export function gerarTemplateCompose(preset = 'postgres-redis', projetoNome = 'ayllu-projeto') {
  const slug = String(projetoNome || 'projeto').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'app';
  if (preset === 'postgres') {
    return `services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${slug}
      POSTGRES_USER: ${slug}
      POSTGRES_PASSWORD: ${slug}_dev
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${slug} -d ${slug}"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  pg_data:
`;
  }
  if (preset === 'redis') {
    return `services:
  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    ports:
      - "127.0.0.1:6379:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  redis_data:
`;
  }
  return `services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${slug}
      POSTGRES_USER: ${slug}
      POSTGRES_PASSWORD: ${slug}_dev
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${slug} -d ${slug}"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    ports:
      - "127.0.0.1:6379:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  pg_data:
  redis_data:
`;
}
