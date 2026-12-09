import type { Skill } from '../services/project-runtime.js';
import { objetoConfig } from './values.js';

const DEFAULTS_SKILLS_VIBE = [
  {
    id: 'planejar-antes',
    titulo: 'Planejar Antes de Codar',
    categoria: 'Fluxo',
    cor: '#3b82f6',
    descricao: 'Obriga a listar arquivos impactados e um plano objetivo antes de aplicar edições.',
    conteudo: 'Antes de alterar qualquer arquivo:\n1. Liste os arquivos exatos que serão lidos ou modificados.\n2. Descreva o plano em 3 a 5 passos objetivos.\n3. Valide riscos de regressão antes de iniciar a implementação.',
    ativa: true,
    global: true,
    nativa: true
  },
  {
    id: 'diff-cirurgico',
    titulo: 'Diff Cirúrgico (Anti-Regressão)',
    categoria: 'Qualidade',
    cor: '#10b981',
    descricao: 'Altera somente o estritamente necessário sem quebrar funcionalidades vizinhas.',
    conteudo: 'Mantenha cada alteração cirúrgica:\n- Não reescreva módulos inteiros quando um ajuste localizado resolve.\n- Preserve contratos de API, nomes de estado e fluxos já validados.\n- Evite mudanças cosméticas fora do escopo pedido.',
    ativa: true,
    global: true,
    nativa: true
  },
  {
    id: 'ui-ux-dark',
    titulo: 'UI/UX Dark Premium',
    categoria: 'Design',
    cor: '#a855f7',
    descricao: 'Garante hierarquia visual, contraste, alinhamento e responsividade sem cara de template genérico.',
    conteudo: 'Ao projetar ou ajustar interfaces:\n- Priorize hierarquia tipográfica clara, superfícies escuras com contraste legível e bordas sutis de 1px.\n- Garanta estados nítidos de hover, focus-visible e disabled.\n- Verifique alinhamento, respiro consistente e responsividade sem scroll horizontal.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'debug-causa-raiz',
    titulo: 'Debug na Causa Raiz',
    categoria: 'Debug',
    cor: '#f59e0b',
    descricao: 'Investiga logs, estado e causa real antes de propor remendos superficiais.',
    conteudo: 'Ao depurar um erro:\n- Reproduza ou rastreie o fluxo completo da origem até o sintoma.\n- Identifique a causa raiz real em vez de silenciar exceções ou aplicar workarounds frágeis.\n- Confirme a correção verificando cenários de borda.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'codigo-limpo',
    titulo: 'Código Limpo & Tipado',
    categoria: 'Engenharia',
    cor: '#06b6d4',
    descricao: 'Evita duplicação, funções gigantes e contratos ambíguos.',
    conteudo: 'Escreva código modular e legível:\n- Extraia funções coesas e evite duplicação desnecessária.\n- Use nomes claros e consistentes para variáveis, eventos e payloads.\n- Valide tipos, valores nulos e limites antes de operar sobre dados.',
    ativa: true,
    global: true,
    nativa: true
  },
  {
    id: 'seguranca-boas-praticas',
    titulo: 'Segurança & Boas Práticas',
    categoria: 'Segurança',
    cor: '#ef4444',
    descricao: 'Protege segredos, valida entradas e evita vulnerabilidades óbvias.',
    conteudo: 'Aplique defesa em profundidade:\n- Nunca exponha chaves, tokens ou segredos em código ou logs.\n- Sanitize saídas HTML, valide caminhos de arquivo contra traversal e evite shell injection.\n- Respeite limites de permissão e validação de origem.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'performance-fluidez',
    titulo: 'Performance & Fluidez',
    categoria: 'Performance',
    cor: '#eab308',
    descricao: 'Evita re-renders desnecessários, gargalos de layout e operações bloqueantes.',
    conteudo: 'Otimize responsividade e fluidez:\n- Evite reflows repetidos, loops O(n²) em listas grandes e I/O síncrono desnecessário.\n- Prefira transform/opacity em animações e debounce em buscas ao vivo.\n- Reduza trabalho redundante em ciclos de renderização.',
    ativa: true,
    global: false,
    nativa: true
  },
  {
    id: 'revisao-prompt-escopo',
    titulo: 'Revisão de Prompt & Escopo',
    categoria: 'Orquestração',
    cor: '#ec4899',
    descricao: 'Reduz ambiguidade e define critérios objetivos antes de delegar aos desenvolvedores.',
    conteudo: 'Antes de repassar uma tarefa ao setor técnico:\n- Transforme pedidos abertos em requisitos objetivos e critérios de aceite claros.\n- Destaque restrições de compatibilidade e o que NÃO deve ser alterado.\n- Mantenha a especificação concisa e imediatamente executável.',
    ativa: true,
    global: false,
    nativa: true
  }
];

export function normalizarSkills(raw: unknown) {
  const base = Array.isArray(raw) && raw.length ? raw : DEFAULTS_SKILLS_VIBE;
  const vistos = new Set();
  const out: Skill[] = [];
  for (const item of base) {
    if (!item || typeof item !== 'object') continue;
    const s = objetoConfig(item);
    const id = String(s.id || `sk_${Math.random().toString(36).slice(2, 7)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    out.push({
      id,
      titulo: String(s.titulo || 'Skill sem título').trim().slice(0, 80),
      categoria: String(s.categoria || 'Geral').trim().slice(0, 32),
      cor: /^#[0-9a-f]{6}$/i.test(String(s.cor || '')) ? s.cor as string : '#3b82f6',
      descricao: String(s.descricao || '').trim().slice(0, 220),
      conteudo: String(s.conteudo || '').trim().slice(0, 4000),
      ativa: s.ativa !== false,
      global: Boolean(s.global),
      nativa: Boolean(s.nativa)
    });
  }
  return out.length ? out : structuredClone(DEFAULTS_SKILLS_VIBE);
}
