import fs from 'node:fs';
import path from 'node:path';
import { obterRaizesSensiveisSistema, resolverCaminhoSeguro, validarCwdProjetoSeguro } from '../security/pathGuard.js';
import type { ProjetoRuntime } from './project-runtime.js';

type FluxoContexto = { injetarAgentesMd?: boolean };
type OpcoesContexto = { incluirArquivosContexto?: boolean; limiteContextoKb?: number };

export function resolverPastaReal(pastaBruta: unknown, homeDir: string, dataDir: string) {
  const txt = String(pastaBruta || '').trim();
  if (!txt) return '';
  const exp = (txt.startsWith('~/') || txt.startsWith('~\\')) ? path.join(homeDir, txt.slice(2))
    : txt.startsWith('$HOME/') ? path.join(homeDir, txt.slice(6))
    : /^%USERPROFILE%[\\/]/i.test(txt) ? path.join(homeDir, txt.slice(14))
    : txt;
  return path.resolve(dataDir, exp);
}

export function validarPastaExistente(pastaBruta: unknown, homeDir: string, dataDir: string) {
  const abs = resolverPastaReal(pastaBruta, homeDir, dataDir);
  if (!abs) throw new Error('Informe o caminho de uma pasta local existente no computador.');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error(`Pasta não encontrada no disco: ${abs}`);
  }
  const guard = validarCwdProjetoSeguro(abs, dataDir);
  if (!guard.ok) {
    throw new Error(guard.erro || 'Pasta bloqueada por política de segurança.');
  }
  return guard.cwd || abs;
}

export function criarPastaProjeto(pasta: string, homeDir: string, dataDir: string) {
  const abs = resolverPastaReal(pasta, homeDir, dataDir);
  const guard = resolverCaminhoSeguro(abs, path.parse(abs).root, {
    blockedRoots: obterRaizesSensiveisSistema([dataDir])
  });
  if (!guard.realPath) throw new Error(guard.erro || 'Informe um caminho válido para a pasta.');
  fs.mkdirSync(guard.realPath, { recursive: true });
  return validarPastaExistente(guard.realPath, homeDir, dataDir);
}

export function carregarEstadoProjeto(rt: ProjetoRuntime) {
  rt.estado = { objetivo: '', feitos: [], ultimo: '' };
  if (!fs.existsSync(rt.ARQ_ESTADO)) return;
  const txt = fs.readFileSync(rt.ARQ_ESTADO, 'utf8');
  rt.estado.objetivo = txt.match(/^Objetivo:\s*(.*)$/m)?.[1] ?? '';
  rt.estado.ultimo = txt.match(/^Último pedido:\s*(.*)$/m)?.[1] ?? '';
  const secao = txt.match(/## Feito\n([\s\S]*?)(?:\n## |\nÚltimo pedido:|$)/)?.[1] ?? '';
  rt.estado.feitos = secao.split('\n').filter(l => l.startsWith('- ') && l !== '- (nada ainda)').map(l => l.slice(2));
}

export function limparEstadoProjeto(rt: ProjetoRuntime) {
  rt.estado = { objetivo: '', feitos: [], ultimo: '' };
  if (fs.existsSync(rt.ARQ_ESTADO)) fs.unlinkSync(rt.ARQ_ESTADO);
}

export function listarArquivosDir(baseDir: string, dir = baseDir, lista: string[] = []) {
  if (!fs.existsSync(dir)) return lista;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === '.ayllu' || ent.name === 'node_modules') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) listarArquivosDir(baseDir, full, lista);
    else lista.push(path.relative(baseDir, full));
    if (lista.length >= 80) break;
  }
  return lista;
}

export function listarInstrucoesProjeto(rt: ProjetoRuntime) {
  return ['AGENTS.md', 'CLAUDE.md', '.ayllu/estado.md'].map(arquivo => {
    const full = path.join(rt.WD, arquivo);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return { arquivo, existe: true, bytes: fs.statSync(full).size };
    } catch {}
    return { arquivo, existe: false, bytes: 0 };
  });
}

export function listarArtefatosProjeto(rt: ProjetoRuntime) {
  if (!fs.existsSync(rt.ARQ_ARTEFATOS)) return [];
  try {
    return fs.readdirSync(rt.ARQ_ARTEFATOS, { withFileTypes: true })
      .filter(e => e.isFile() && !e.name.startsWith('.'))
      .map(e => {
        const st = fs.statSync(path.join(rt.ARQ_ARTEFATOS, e.name));
        return { nome: e.name, bytes: st.size, criadoEm: new Date(st.mtimeMs).toISOString(), _m: st.mtimeMs };
      })
      .sort((a, b) => b._m - a._m)
      .slice(0, 20)
      .map(({ _m, ...r }) => r);
  } catch { return []; }
}

export const INSTRUCAO_ARQ = '\n\nPara criar ou editar arquivos no projeto, inclua o conteúdo completo em blocos neste formato:\n```arquivo:caminho/relativo.ext\nconteúdo\n```';

export function salvarArquivosProjeto(rt: ProjetoRuntime, texto: string, permitirEscritaApi: boolean | undefined, blockedRoots: string[]) {
  if (permitirEscritaApi === false) return [];
  const salvos: string[] = [];
  for (const [, bruto, conteudo] of texto.matchAll(/```(?:arquivo|file):([^\r\n`]+)\r?\n([\s\S]*?)```/gi)) {
    const rel = (bruto ?? '').trim().replace(/^[/\\]+/, '');
    if (!rel) continue;
    const guard = resolverCaminhoSeguro(rel, rt.WD, { blockedRoots });
    if (!guard.ok || !guard.realPath || !guard.relPath) continue;
    const raiz = guard.relPath.split(path.sep)[0];
    if (raiz === '.git' || raiz === '.ayllu') continue;
    fs.mkdirSync(path.dirname(guard.realPath), { recursive: true });
    fs.writeFileSync(guard.realPath, conteudo ?? '');
    salvos.push(guard.relPath);
  }
  return salvos;
}

export function mdProjeto(rt: ProjetoRuntime) {
  const arqs = listarArquivosDir(rt.WD);
  return `# Projeto: ${rt.nome}\nObjetivo: ${rt.estado.objetivo}\n## Feito\n${rt.estado.feitos.map(x => '- ' + x).join('\n') || '- (nada ainda)'}\n## Arquivos atuais\n${arqs.map(x => '- ' + x).join('\n') || '- (pasta vazia)'}\nÚltimo pedido: ${rt.estado.ultimo}`;
}

export function lerContextoProjeto(rt: ProjetoRuntime, fluxo: FluxoContexto, opcoes: OpcoesContexto) {
  let ctxExtra = '';
  if (fluxo.injetarAgentesMd !== false) {
    for (const nomeArq of ['AGENTS.md', 'CLAUDE.md']) {
      const f = path.join(rt.WD, nomeArq);
      if (fs.existsSync(f)) {
        try { ctxExtra += `\n## Regras de ${nomeArq}\n${fs.readFileSync(f, 'utf8').slice(0, 8000)}\n`; } catch {}
      }
    }
  }
  if (opcoes.incluirArquivosContexto !== false) {
    const maxBytes = Math.max(2, Number(opcoes.limiteContextoKb || 24)) * 1024;
    let acum = '', usado = 0;
    for (const rel of listarArquivosDir(rt.WD)) {
      const full = path.join(rt.WD, rel);
      try {
        const st = fs.statSync(full);
        if (st.size > 32768) continue;
        const txt = fs.readFileSync(full, 'utf8');
        if (txt.includes('\0')) continue;
        const b = `\n### ${rel}\n\`\`\`\n${txt}\n\`\`\`\n`;
        if (usado + b.length > maxBytes) break;
        acum += b; usado += b.length;
      } catch {}
    }
    if (acum) ctxExtra += `\n## Arquivos existentes\n${acum}`;
  }
  return ctxExtra;
}

export function buscarSessoesCidade(projetos: Iterable<ProjetoRuntime>, termo: unknown) {
  const q = String(termo || '').trim().toLowerCase();
  if (!q) return [];
  const res = [];
  for (const rt of projetos) {
    for (const l of [...rt.logs].reverse()) {
      if (`${l.nome} ${l.salaNome} ${l.msg}`.toLowerCase().includes(q)) {
        res.push({ projetoId: rt.id, projetoNome: rt.nome, origem: 'Atividade', titulo: `${l.nome} · ${l.salaNome}`, trecho: l.msg.slice(0, 180), hora: l.h });
        if (res.length >= 40) return res;
      }
    }
    for (const art of listarArtefatosProjeto(rt)) {
      const full = path.join(rt.ARQ_ARTEFATOS, art.nome);
      try {
        const txt = fs.readFileSync(full, 'utf8');
        const idx = txt.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const ini = Math.max(0, idx - 40);
          res.push({ projetoId: rt.id, projetoNome: rt.nome, origem: 'Artefato', titulo: art.nome, trecho: txt.slice(ini, ini + 180).replace(/\s+/g, ' '), hora: art.criadoEm.slice(11, 19) });
          if (res.length >= 40) return res;
        }
      } catch {}
    }
  }
  return res;
}

export function criarAgentesMd(rt: ProjetoRuntime) {
  const arq = path.join(rt.WD, 'AGENTS.md');
  if (!fs.existsSync(arq)) {
    fs.writeFileSync(arq, `# ${rt.nome} — Diretrizes de Agentes\n\n- Mantenha código modular, legível e sem dependências desnecessárias.\n- Valide entradas e preserve compatibilidade com os arquivos existentes.\n`);
    return true;
  }
  return false;
}

export function lerArquivoProjeto(rt: ProjetoRuntime | undefined, caminho: string, blockedRoots: string[]) {
  if (!rt || !rt.pastaValida) return;
  const guard = resolverCaminhoSeguro(caminho, rt.WD, { blockedRoots });
  if (!guard.ok || !guard.realPath || !guard.relPath || !fs.existsSync(guard.realPath) || fs.statSync(guard.realPath).isDirectory()) return;
  return { caminho: `${rt.nome}/${guard.relPath.split(path.sep).join('/')}`, conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 25000) };
}

export function lerArtefatoProjeto(rt: ProjetoRuntime | undefined, nome: string, blockedRoots: string[]) {
  if (!rt || !rt.ARQ_ARTEFATOS) return;
  const limpo = path.basename(nome);
  const guard = resolverCaminhoSeguro(limpo, rt.ARQ_ARTEFATOS, { blockedRoots });
  if (!guard.ok || !guard.realPath || !fs.existsSync(guard.realPath) || !fs.statSync(guard.realPath).isFile()) return;
  return { caminho: `${rt.nome}/.ayllu/artefatos/${limpo}`, conteudo: fs.readFileSync(guard.realPath, 'utf8').slice(0, 25000) };
}
