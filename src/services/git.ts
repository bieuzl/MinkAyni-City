import fs from 'node:fs';
import path from 'node:path';
import type { criarExecutorCli } from './cli-runner.js';

export interface GitInfo {
  inicializado: boolean;
  branch: string;
  alterados: string[];
  commits: { hash: string; msg: string; tempo: string }[];
}

type ProjetoRuntime = { WD: string; gitInfo?: GitInfo };

export function gitInicializado(rt: Pick<ProjetoRuntime, 'WD'>) {
  return fs.existsSync(path.join(rt.WD, '.git'));
}

export function criarServicoGit(sh: ReturnType<typeof criarExecutorCli>['executarCliTexto']) {
  async function atualizarGitInfoProjeto(rt: ProjetoRuntime): Promise<GitInfo> {
    const init = gitInicializado(rt);
    if (!init) {
      rt.gitInfo = { inicializado: false, branch: '', alterados: [], commits: [] };
      return rt.gitInfo;
    }
    const branch = (await sh(rt.WD, 'git', ['rev-parse', '--abbrev-ref', 'HEAD'])).trim() || 'main';
    const stRaw = await sh(rt.WD, 'git', ['status', '--short']);
    const alterados = stRaw.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 30);
    const logRaw = await sh(rt.WD, 'git', ['log', '-n', '8', '--pretty=format:%h|%s|%cr']);
    const commits = logRaw.split(/\r?\n/).filter(Boolean).map(l => {
      const [hash, msg, tempo] = l.split('|');
      return { hash: hash || '', msg: msg || '', tempo: tempo || '' };
    });
    rt.gitInfo = { inicializado: true, branch, alterados, commits };
    return rt.gitInfo;
  }

  async function atualizarGitInfoCidade(projetos: Iterable<ProjetoRuntime>) {
    await Promise.all([...projetos].map(rt => atualizarGitInfoProjeto(rt)));
  }

  async function iniciarGitProjeto(rt: ProjetoRuntime) {
    await sh(rt.WD, 'git', ['init']);
    await atualizarGitInfoProjeto(rt);
  }

  async function reverterCheckpoint(rt: ProjetoRuntime) {
    const gi = await atualizarGitInfoProjeto(rt);
    const alvo = gi.commits[0];
    if (!gi.inicializado || !alvo || gi.commits.length < 2) return null;
    await sh(rt.WD, 'git', ['reset', '--hard', 'HEAD~1']);
    await atualizarGitInfoProjeto(rt);
    return alvo;
  }

  async function criarCheckpoint(rt: ProjetoRuntime, mensagem: string) {
    await sh(rt.WD, 'git', ['add', '-A']);
    await sh(rt.WD, 'git', ['commit', '-m', mensagem]);
  }

  async function lerGitBriefing(rt: ProjetoRuntime, qtd: number) {
    const diff = await sh(rt.WD, 'git', ['diff', 'HEAD', '--stat']);
    const log = await sh(rt.WD, 'git', ['log', `-${qtd}`, '--oneline']);
    return '## Git recente\n' + diff + log;
  }

  return {
    atualizarGitInfoProjeto,
    atualizarGitInfoCidade,
    iniciarGitProjeto,
    reverterCheckpoint,
    criarCheckpoint,
    lerGitBriefing
  };
}
