import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ResultadoPathGuard {
  ok: boolean;
  realRoot?: string;
  realPath?: string;
  relPath?: string;
  erro?: string;
}

export interface OpcoesPathGuard {
  blockedRoots?: string[];
  permitirRaizIgual?: boolean;
}

export interface ResultadoCwdGuard {
  ok: boolean;
  cwd?: string;
  erro?: string;
}

function normalizarParaComparacao(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

export function estaDentroDeCaminhoReal(targetReal: string, rootReal: string): boolean {
  const rel = path.relative(normalizarParaComparacao(rootReal), normalizarParaComparacao(targetReal));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function tentarRealpathOuResolve(p: string): string {
  const abs = path.resolve(p);
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

export function obterRaizesSensiveisSistema(extraDirs: string[] = []): string[] {
  const home = process.env.HOME || process.env.USERPROFILE || os.homedir() || '';
  const candidatos: string[] = [...extraDirs.filter(Boolean)];

  if (home) {
    candidatos.push(
      path.join(home, '.ssh'),
      path.join(home, '.aws'),
      path.join(home, '.gnupg'),
      path.join(home, '.kube'),
      path.join(home, '.docker')
    );
  }

  if (process.platform === 'win32') {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    candidatos.push(path.join(sysRoot, 'System32'), path.join(sysRoot, 'SysWOW64'));
  } else {
    candidatos.push('/etc', '/private/etc', '/root', '/var/run', '/private/var/run');
  }

  const unicos = new Set<string>();
  for (const c of candidatos) {
    unicos.add(path.resolve(c));
    unicos.add(tentarRealpathOuResolve(c));
  }
  return [...unicos];
}

function resolverRealpathComAncestral(candidateAbs: string): { ok: boolean; realPath?: string; erro?: string } {
  // Se o alvo existe (inclusive symlink valido), usa realpathSync diretamente.
  // Se for symlink quebrado, lstatSync detecta e bloqueia imediatamente.
  try {
    const lst = fs.lstatSync(candidateAbs);
    if (lst.isSymbolicLink()) {
      try {
        return { ok: true, realPath: fs.realpathSync(candidateAbs) };
      } catch {
        return { ok: false, erro: 'Symlink invalido ou quebrado bloqueado por seguranca.' };
      }
    }
    return { ok: true, realPath: fs.realpathSync(candidateAbs) };
  } catch {
    // Alvo ainda nao existe: sobe ate o ancestral existente mais proximo
  }

  const segmentosPendentes: string[] = [];
  let atual = candidateAbs;
  while (true) {
    const pai = path.dirname(atual);
    const seg = path.basename(atual);
    if (seg === '..' || seg.includes('\0')) {
      return { ok: false, erro: 'Segmento de caminho invalido.' };
    }
    segmentosPendentes.unshift(seg);

    try {
      const lstPai = fs.lstatSync(pai);
      if (lstPai.isSymbolicLink()) {
        const realPai = fs.realpathSync(pai);
        return { ok: true, realPath: path.join(realPai, ...segmentosPendentes) };
      }
      const realPai = fs.realpathSync(pai);
      return { ok: true, realPath: path.join(realPai, ...segmentosPendentes) };
    } catch {
      if (pai === atual) {
        return { ok: false, erro: 'Diretorio ancestral nao encontrado.' };
      }
      atual = pai;
    }
  }
}

export function resolverCaminhoSeguro(
  targetPath: string,
  rootDir: string,
  opcoes: OpcoesPathGuard = {}
): ResultadoPathGuard {
  if (typeof targetPath !== 'string' || !targetPath.trim() || targetPath.includes('\0')) {
    return { ok: false, erro: 'Caminho alvo invalido.' };
  }
  if (typeof rootDir !== 'string' || !rootDir.trim() || rootDir.includes('\0')) {
    return { ok: false, erro: 'Diretorio raiz invalido.' };
  }

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(path.resolve(rootDir));
    if (!fs.statSync(realRoot).isDirectory()) {
      return { ok: false, erro: 'Diretorio raiz autorizado nao e uma pasta.' };
    }
  } catch {
    return { ok: false, erro: 'Diretorio raiz autorizado inacessivel.' };
  }

  const candidateAbs = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(realRoot, targetPath);

  const resolvido = resolverRealpathComAncestral(candidateAbs);
  if (!resolvido.ok || !resolvido.realPath) {
    return { ok: false, erro: resolvido.erro || 'Nao foi possivel resolver o caminho real.' };
  }

  const finalReal = resolvido.realPath;
  if (!estaDentroDeCaminhoReal(finalReal, realRoot)) {
    return { ok: false, erro: 'Acesso bloqueado: caminho resolve fora do diretorio autorizado (anti-Path Traversal / anti-symlink).' };
  }

  if (!opcoes.permitirRaizIgual && normalizarParaComparacao(finalReal) === normalizarParaComparacao(realRoot)) {
    return { ok: false, erro: 'Operacao sobre a raiz do diretorio nao permitida.' };
  }

  const bloqueados = opcoes.blockedRoots ?? obterRaizesSensiveisSistema();
  for (const raizBloqueada of bloqueados) {
    if (!raizBloqueada) continue;
    // Se a raiz bloqueada estiver fora do realRoot ou for igual/ancestral do alvo, bloqueia
    if (estaDentroDeCaminhoReal(finalReal, raizBloqueada)) {
      return { ok: false, erro: 'Acesso bloqueado: caminho aponta para diretorio sensivel protegido.' };
    }
  }

  return {
    ok: true,
    realRoot,
    realPath: finalReal,
    relPath: path.relative(realRoot, finalReal)
  };
}

export function estaDentroDeSeguro(
  targetPath: string,
  rootDir: string,
  opcoes: OpcoesPathGuard = {}
): boolean {
  return resolverCaminhoSeguro(targetPath, rootDir, { permitirRaizIgual: true, ...opcoes }).ok;
}

export function validarCwdProjetoSeguro(
  wd: string | undefined | null,
  dataDir: string
): ResultadoCwdGuard {
  if (typeof wd !== 'string' || !wd.trim() || wd.includes('\0')) {
    return { ok: false, erro: 'Nenhum projeto com diretorio valido selecionado. Selecione ou funde um projeto antes de executar comandos.' };
  }

  let realWd: string;
  try {
    realWd = fs.realpathSync(path.resolve(wd));
    if (!fs.statSync(realWd).isDirectory()) {
      return { ok: false, erro: 'A pasta do projeto nao e um diretorio valido.' };
    }
  } catch {
    return { ok: false, erro: 'Diretorio do projeto nao encontrado no disco.' };
  }

  const bloqueados = obterRaizesSensiveisSistema([dataDir]);
  for (const proibido of bloqueados) {
    if (estaDentroDeCaminhoReal(realWd, proibido)) {
      return { ok: false, erro: 'Execucao bloqueada: diretorio de trabalho nao pode apontar para AYLLU_DATA_DIR ou pasta sensivel do sistema.' };
    }
  }

  return { ok: true, cwd: realWd };
}
