import fs from 'node:fs';
import path from 'node:path';
import { resolverCaminhoSeguro } from '../security/pathGuard.js';
import type { ProjetoRuntime } from './project-runtime.js';

interface NotaListada {
  caminho: string;
  nome: string;
  origem: 'raiz' | 'nota' | 'entrega';
  bytes: number;
  atualizadoEm: number;
}

interface DependenciasNotas {
  dataDir: string;
  raizesBloqueadasProjeto: string[];
  raizesBloqueadasNotasFallback: string[];
}

export function criarServicoNotas({ dataDir, raizesBloqueadasProjeto, raizesBloqueadasNotasFallback }: DependenciasNotas) {
  function prepararBase(rt: ProjetoRuntime | undefined) {
    const emProjeto = Boolean(rt?.pastaValida && rt.WD);
    const baseDir = emProjeto && rt ? rt.WD : path.join(dataDir, 'notas');
    if (!emProjeto) fs.mkdirSync(baseDir, { recursive: true });
    return {
      emProjeto,
      baseDir,
      blockedRoots: emProjeto ? raizesBloqueadasProjeto : raizesBloqueadasNotasFallback
    };
  }

  function listarNotasMd(rt: ProjetoRuntime | undefined) {
    const itens: NotaListada[] = [];
    const addSeMd = (full: string, rel: string, origem: NotaListada['origem']) => {
      try {
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return;
        const st = fs.statSync(full);
        itens.push({ caminho: rel.split(path.sep).join('/'), nome: path.basename(full), origem, bytes: st.size, atualizadoEm: st.mtimeMs });
      } catch {}
    };
    if (rt && rt.pastaValida && rt.WD) {
      for (const raizMd of ['README.md', 'AGENTS.md', 'CLAUDE.md', 'CHANGELOG.md']) {
        addSeMd(path.join(rt.WD, raizMd), raizMd, 'raiz');
      }
      const dirNotas = path.join(rt.WD, '.ayllu', 'notas');
      if (fs.existsSync(dirNotas)) {
        for (const e of fs.readdirSync(dirNotas, { withFileTypes: true })) {
          if (e.isFile() && /\.md$/i.test(e.name)) addSeMd(path.join(dirNotas, e.name), `.ayllu/notas/${e.name}`, 'nota');
        }
      }
      if (rt.ARQ_ARTEFATOS && fs.existsSync(rt.ARQ_ARTEFATOS)) {
        for (const e of fs.readdirSync(rt.ARQ_ARTEFATOS, { withFileTypes: true })) {
          if (e.isFile() && /\.md$/i.test(e.name)) addSeMd(path.join(rt.ARQ_ARTEFATOS, e.name), `.ayllu/artefatos/${e.name}`, 'entrega');
        }
      }
    } else {
      const dirNotas = path.join(dataDir, 'notas');
      if (fs.existsSync(dirNotas)) {
        for (const e of fs.readdirSync(dirNotas, { withFileTypes: true })) {
          if (e.isFile() && /\.md$/i.test(e.name)) addSeMd(path.join(dirNotas, e.name), e.name, 'nota');
        }
      }
    }
    itens.sort((a, b) => b.atualizadoEm - a.atualizadoEm);
    return { base: rt?.nome || 'Ayllu', itens };
  }

  function lerNotaMd(rt: ProjetoRuntime | undefined, caminho: string) {
    const { emProjeto, baseDir, blockedRoots } = prepararBase(rt);
    const relLimpo = emProjeto ? caminho : caminho.replace(/^notas[/\\]/, '');
    const guard = resolverCaminhoSeguro(relLimpo, baseDir, { blockedRoots });
    if (!guard.ok || !guard.realPath || !guard.relPath || !/\.md$/i.test(guard.realPath) || !fs.existsSync(guard.realPath) || !fs.statSync(guard.realPath).isFile()) {
      return { ok: false, erro: guard.erro || 'Arquivo Markdown não encontrado.' };
    }
    const rel = guard.relPath.split(path.sep).join('/');
    return { ok: true, caminho: rel, nome: path.basename(guard.realPath), conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 120000) };
  }

  function salvarNotaMd(rt: ProjetoRuntime | undefined, d: { caminho?: unknown; nome?: unknown; conteudo: string }) {
    const { emProjeto, baseDir, blockedRoots } = prepararBase(rt);
    const defaultDir = emProjeto ? path.join('.ayllu', 'notas') : '';
    let rel = String(d.caminho || '').trim();
    if (!emProjeto) rel = rel.replace(/^notas[/\\]/, '');
    if (!rel) {
      const nomeLimpo = String(d.nome || 'nota').trim().replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^-+|-+$/g, '') || 'nota';
      const comExt = /\.md$/i.test(nomeLimpo) ? nomeLimpo : `${nomeLimpo}.md`;
      rel = defaultDir ? path.join(defaultDir, comExt) : comExt;
    } else if (!/\.md$/i.test(rel)) {
      rel += '.md';
    }
    const guard = resolverCaminhoSeguro(rel, baseDir, { blockedRoots });
    if (!guard.ok || !guard.realPath || !guard.relPath) {
      return { ok: false, erro: guard.erro || 'Caminho fora do diretório permitido.' };
    }
    try {
      fs.mkdirSync(path.dirname(guard.realPath), { recursive: true });
      fs.writeFileSync(guard.realPath, d.conteudo, 'utf8');
      const relFinal = guard.relPath.split(path.sep).join('/');
      return { ok: true, caminho: relFinal, nome: path.basename(guard.realPath) };
    } catch (err) {
      return { ok: false, erro: err instanceof Error ? err.message : String(err) };
    }
  }

  return { listarNotasMd, lerNotaMd, salvarNotaMd };
}
