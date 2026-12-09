import fs from 'node:fs';
import { resolverCaminhoSeguro, validarCwdProjetoSeguro } from '../security/pathGuard.js';
import {
  dockerContainersQuerySchema,
  dockerGerarComposeBodySchema,
  dockerLogsQuerySchema,
  dockerProjetoBodySchema,
  formatarErroZod
} from '../security/validators.js';
import { lerJsonBody, responderJson, type RotasApi } from './http.js';

interface ProjetoDocker {
  id: string;
  nome: string;
  WD: string;
  pastaValida: boolean;
}

interface StatusDocker {
  instalado: boolean;
  rodando: boolean;
  binario: string;
  versaoDocker: string;
  versaoCompose: string;
  containersAtivos: number;
  mensagem: string;
}

interface ResultadoDocker {
  ok: boolean;
  stdout: string;
  stderr: string;
}

type PresetCompose = 'postgres' | 'redis' | 'postgres-redis';

export interface DependenciasDocker {
  dataDir: string;
  raizesBloqueadas: string[];
  projetos: ReadonlyMap<string, ProjetoDocker>;
  localizarProjeto: (id: string) => ProjetoDocker | undefined;
  obterStatusDocker: () => Promise<StatusDocker>;
  listarContainersProjeto: (projeto: ProjetoDocker) => Promise<object>;
  detectarComposeNoProjeto: (pasta: string) => { arquivo: string } | null;
  execDocker: (args: string[], cwd: string, timeoutMs: number) => Promise<ResultadoDocker>;
  gerarTemplateCompose: (preset: PresetCompose, nome: string) => string;
  persistirConfigDisco: () => void;
  snap: () => void;
}

export function criarRotasDocker({
  dataDir,
  raizesBloqueadas,
  projetos,
  localizarProjeto,
  obterStatusDocker,
  listarContainersProjeto,
  detectarComposeNoProjeto,
  execDocker,
  gerarTemplateCompose,
  persistirConfigDisco,
  snap
}: DependenciasDocker): RotasApi {
  return {
    'GET /api/docker/status': async (_q, r) => {
      const status = await obterStatusDocker();
      return responderJson(r, 200, { ok: true, ...status });
    },

    'GET /api/docker/containers': async (_q, r, urlObj) => {
      const parsed = dockerContainersQuerySchema.safeParse({
        projetoId: urlObj.searchParams.get('projetoId') || ''
      });
      if (!parsed.success) {
        return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
      }
      const projetoId = parsed.data.projetoId;
      const rt = projetoId ? projetos.get(projetoId) : localizarProjeto('');
      if (!rt) {
        const status = await obterStatusDocker();
        return responderJson(r, 200, { ok: true, projetoId: '', temCompose: false, arquivoCompose: '', containers: [], dockerStatus: status });
      }
      const info = await listarContainersProjeto(rt);
      return responderJson(r, 200, { ok: true, ...info });
    },

    'POST /api/docker/up': async (q, r) => {
      try {
        const body = await lerJsonBody(q);
        const parsed = dockerProjetoBodySchema.safeParse(body);
        if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
        const rt = projetos.get(parsed.data.projetoId);
        if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
        const cwdDk = validarCwdProjetoSeguro(rt.WD, dataDir);
        if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
        const compose = detectarComposeNoProjeto(cwdDk.cwd);
        if (!compose) return responderJson(r, 400, { ok: false, erro: 'Nenhum arquivo docker-compose.yml encontrado na pasta do projeto.' });
        const status = await obterStatusDocker();
        if (!status.rodando) return responderJson(r, 503, { ok: false, erro: status.mensagem, dockerStatus: status });
        const res = await execDocker(['compose', 'up', '-d'], cwdDk.cwd, 90000);
        const info = await listarContainersProjeto(rt);
        return responderJson(r, res.ok ? 200 : 500, {
          ok: res.ok,
          stdout: res.stdout.slice(-4000),
          stderr: res.stderr.slice(-4000),
          erro: res.ok ? '' : (res.stderr || 'Falha ao subir containers.').trim().slice(0, 400),
          ...info
        });
      } catch (err) {
        return responderJson(r, 400, { ok: false, erro: (err as Error).message });
      }
    },

    'POST /api/docker/down': async (q, r) => {
      try {
        const body = await lerJsonBody(q);
        const parsed = dockerProjetoBodySchema.safeParse(body);
        if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
        const rt = projetos.get(parsed.data.projetoId);
        if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
        const cwdDk = validarCwdProjetoSeguro(rt.WD, dataDir);
        if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
        const compose = detectarComposeNoProjeto(cwdDk.cwd);
        if (!compose) return responderJson(r, 400, { ok: false, erro: 'Nenhum arquivo docker-compose.yml encontrado na pasta do projeto.' });
        const status = await obterStatusDocker();
        if (!status.rodando) return responderJson(r, 503, { ok: false, erro: status.mensagem, dockerStatus: status });
        const res = await execDocker(['compose', 'down'], cwdDk.cwd, 60000);
        const info = await listarContainersProjeto(rt);
        return responderJson(r, res.ok ? 200 : 500, {
          ok: res.ok,
          stdout: res.stdout.slice(-4000),
          stderr: res.stderr.slice(-4000),
          erro: res.ok ? '' : (res.stderr || 'Falha ao parar containers.').trim().slice(0, 400),
          ...info
        });
      } catch (err) {
        return responderJson(r, 400, { ok: false, erro: (err as Error).message });
      }
    },

    'GET /api/docker/logs': async (_q, r, urlObj) => {
      const parsed = dockerLogsQuerySchema.safeParse({
        projetoId: urlObj.searchParams.get('projetoId') || '',
        tail: urlObj.searchParams.get('tail') ?? 100,
        service: urlObj.searchParams.get('service') || ''
      });
      if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
      const { projetoId, tail, service } = parsed.data;
      const rt = projetos.get(projetoId);
      if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
      const cwdDk = validarCwdProjetoSeguro(rt.WD, dataDir);
      if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
      const compose = detectarComposeNoProjeto(cwdDk.cwd);
      if (!compose) return responderJson(r, 400, { ok: false, erro: 'Nenhum arquivo docker-compose.yml encontrado na pasta do projeto.' });
      const status = await obterStatusDocker();
      if (!status.rodando) return responderJson(r, 503, { ok: false, erro: status.mensagem, dockerStatus: status });
      const args = ['compose', 'logs', '--no-color', '--tail', String(tail)];
      if (service) args.push(service);
      const res = await execDocker(args, cwdDk.cwd, 15000);
      return responderJson(r, res.ok ? 200 : 500, {
        ok: res.ok,
        logs: (res.stdout + (res.stderr ? '\n' + res.stderr : '')).trim().slice(-16000),
        erro: res.ok ? '' : (res.stderr || 'Falha ao ler logs.').trim().slice(0, 400)
      });
    },

    'POST /api/docker/gerar-compose': async (q, r) => {
      try {
        const body = await lerJsonBody(q);
        const parsed = dockerGerarComposeBodySchema.safeParse(body);
        if (!parsed.success) return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
        const { projetoId, preset, sobrescrever } = parsed.data;
        const rt = projetos.get(projetoId);
        if (!rt || !rt.pastaValida) return responderJson(r, 404, { ok: false, erro: 'Projeto não encontrado ou pasta inválida.' });
        const cwdDk = validarCwdProjetoSeguro(rt.WD, dataDir);
        if (!cwdDk.ok || !cwdDk.cwd) return responderJson(r, 403, { ok: false, erro: cwdDk.erro });
        const existente = detectarComposeNoProjeto(cwdDk.cwd);
        if (existente && !sobrescrever) {
          return responderJson(r, 409, { ok: false, erro: `Já existe ${existente.arquivo} na pasta do projeto.` });
        }
        const conteudo = gerarTemplateCompose(preset, rt.nome);
        const guardDest = resolverCaminhoSeguro('docker-compose.yml', cwdDk.cwd, { blockedRoots: raizesBloqueadas });
        if (!guardDest.ok || !guardDest.realPath) return responderJson(r, 400, { ok: false, erro: guardDest.erro || 'Caminho de destino inválido.' });
        const destino = guardDest.realPath;
        fs.writeFileSync(destino, conteudo, 'utf8');
        persistirConfigDisco();
        snap();
        return responderJson(r, 200, {
          ok: true,
          arquivo: 'docker-compose.yml',
          caminho: destino,
          preset,
          conteudo
        });
      } catch (err) {
        return responderJson(r, 400, { ok: false, erro: (err as Error).message });
      }
    }
  };
}
