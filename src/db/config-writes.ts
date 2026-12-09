import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { configPersistidaSchema } from '../config/persistence-schema.js';
import type { CofreSegredos } from '../security/secretVault.js';
import { ruleRows } from './schemas.js';

const celula = z.union([z.string(), z.number(), z.null()]);
const linhaPersistida = z.object({
  chave: z.string(), uuid: z.string(), created_at: z.number(), deleted_at: z.number().nullable()
}).catchall(celula);

type Valor = z.infer<typeof celula>;
type LinhaNova<Campo extends string> = Record<Campo, Valor> & { id: string; criadoEm?: number };
type Config = z.infer<typeof configPersistidaSchema>;
type ProjetoNormalizado = NonNullable<Config['projetos']>[number] & { id: string; lote: number };

export const TABELAS_CONFIG = [
  'settings', 'projects', 'teams', 'agents', 'skills', 'orchestration_rules', 'integrations'
] as const;
type TabelaConfig = typeof TABELAS_CONFIG[number];

const CHAVES_SETTINGS = [
  'porta', 'checkpointGit', 'prefixoCommit', 'permitirEscritaApi', 'modoRevisaoPadrao', 'notificacoesAtivas',
  'contas', 'ambiente', 'confirmacoes', 'fluxos', 'aparencia', 'notificacoes',
  'sistema', 'seguranca', 'simulacao', 'orquestracao', 'agentesConfig', 'perfisCli',
  'comandosRapidos', 'estatisticas'
];

export function prepararGravacaoConfig(db: DatabaseSync, cofre: CofreSegredos, detectarStack: (dir: string) => string[]) {
  const enfileirar = db.prepare(`
    INSERT INTO sync_queue (entity_type, entity_uuid, operation, payload, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  function manterValorJson(anterior: Valor | undefined, novo: Valor) {
    if (typeof anterior !== 'string' || typeof novo !== 'string' || anterior === novo) return novo;
    try {
      const anteriorDecifrado = cofre.decifrarObjetoConfig<unknown>(JSON.parse(anterior));
      const novoDecifrado = cofre.decifrarObjetoConfig<unknown>(JSON.parse(novo));
      if (!anteriorDecifrado.encontrouTextoPuro && isDeepStrictEqual(anteriorDecifrado.valor, novoDecifrado.valor)) {
        return anterior;
      }
    } catch {}
    return novo;
  }

  function prepararTabela<Campo extends string>(tabela: TabelaConfig, campos: readonly Campo[], chave = 'id') {
    const listar = db.prepare(`SELECT ${chave} AS chave, * FROM ${tabela} WHERE deleted_at IS NULL`);
    const buscar = db.prepare(`SELECT ${chave} AS chave, * FROM ${tabela} WHERE ${chave} = ?`);
    const marcarRemovido = db.prepare(`UPDATE ${tabela} SET deleted_at = ?, updated_at = ? WHERE ${chave} = ?`);
    const colunas = [chave, ...campos, 'uuid', 'created_at', 'updated_at', 'deleted_at'];
    const upsert = db.prepare(`
      INSERT INTO ${tabela} (${colunas.join(', ')})
      VALUES (${colunas.map(() => '?').join(', ')})
      ON CONFLICT(${chave}) DO UPDATE SET
        ${[...campos, 'updated_at', 'deleted_at'].map(c => `${c} = excluded.${c}`).join(', ')}
    `);
    const liberarLote = tabela === 'projects' ? db.prepare('UPDATE projects SET lote = NULL WHERE id = ?') : undefined;

    return (linhas: readonly LinhaNova<Campo>[], agora: number) => {
      const novas = new Map(linhas.map(linha => [linha.id, linha]));
      if (novas.size !== linhas.length) throw new Error(`Configuração contém IDs duplicados em ${tabela}.`);
      const ativos = new Map(z.array(linhaPersistida).parse(listar.all()).map(linha => [linha.chave, linha]));
      for (const [id, anterior] of ativos) {
        const nova = novas.get(id);
        if (!nova) {
          marcarRemovido.run(agora, agora, id);
          enfileirar.run(tabela, anterior.uuid, 'delete', JSON.stringify({
            [chave]: id, uuid: anterior.uuid, updated_at: agora, deleted_at: agora
          }), agora);
        } else if (liberarLote && 'lote' in nova && anterior.lote !== nova.lote) {
          // Libera os lotes que trocarão de dono antes dos upserts, inclusive em trocas A ↔ B.
          liberarLote.run(id);
        }
      }

      for (const [id, linha] of novas) {
        const existente = ativos.get(id) ?? linhaPersistida.optional().parse(buscar.get(id));
        const valores = campos.map(campo => campo.endsWith('_json')
          ? manterValorJson(existente?.[campo], linha[campo]) : linha[campo]);
        if (existente?.deleted_at === null && campos.every((campo, i) => existente[campo] === valores[i])) continue;

        const uuid = existente?.uuid ?? randomUUID();
        const criadoEm = existente?.created_at ?? linha.criadoEm ?? agora;
        upsert.run(id, ...valores, uuid, criadoEm, agora, null);
        const dados = Object.fromEntries(campos.map((c, i) => [c, valores[i]]));
        // Os valores JSON já passaram pelo cofre. A fila usa a mesma representação cifrada do banco.
        enfileirar.run(tabela, uuid, 'upsert', JSON.stringify({
          [chave]: id, ...dados, uuid, created_at: criadoEm, updated_at: agora, deleted_at: null
        }), agora);
      }
    };
  }

  const salvarSettings = prepararTabela('settings', ['value_json'], 'key');
  const salvarProjetos = prepararTabela('projects', [
    'lote', 'nome', 'pasta', 'porte', 'cor', 'stack_json', 'comando_setup', 'comando_pos_entrega', 'checkpoint_git'
  ]);
  const salvarEquipes = prepararTabela('teams', ['project_id', 'nome', 'config_json']);
  const salvarAgentes = prepararTabela('agents', [
    'project_id', 'nome', 'papel', 'sala', 'conta', 'ativo', 'permissoes', 'modelo',
    'comando_custom', 'prompt', 'skills_json', 'visual_json', 'extra_json'
  ]);
  const salvarSkills = prepararTabela('skills', ['titulo', 'categoria', 'descricao', 'cor', 'global', 'ativa', 'nativa', 'conteudo']);
  const salvarRegras = prepararTabela('orchestration_rules', ['sala', 'keywords_json', 'regex', 'prioridade']);
  const salvarIntegracoes = prepararTabela('integrations', ['tipo', 'nome', 'status', 'ativo', 'config_json']);
  const lerRegrasAtivas = db.prepare('SELECT * FROM orchestration_rules WHERE deleted_at IS NULL ORDER BY prioridade');

  function mapearRegras(cfg: Config) {
    const regras = (cfg.orquestracao?.regrasRoteamento ?? cfg.regrasRoteamento ?? []).map((r, prioridade) => ({
      id: String(r.id || ''), sala: String(r.sala || 'core'),
      keywords_json: JSON.stringify(r.palavras !== undefined ? r.palavras : r.keywords ?? ''),
      regex: r.regex ? 1 : 0, prioridade
    }));
    if (regras.every(r => r.id)) return regras;

    // Backups antigos não trazem ID. Reserve os equivalentes antes de associar edições por posição.
    const anteriores = ruleRows.parse(lerRegrasAtivas.all());
    const usados = new Set(regras.map(r => r.id).filter(Boolean));
    for (const regra of regras.filter(r => !r.id)) {
      const igual = anteriores.find(r => !usados.has(r.id) &&
        r.sala === regra.sala && r.keywords_json === regra.keywords_json && Number(r.regex) === regra.regex);
      if (!igual) continue;
      regra.id = igual.id;
      usados.add(igual.id);
    }
    for (const regra of regras.filter(r => !r.id)) {
      const anterior = anteriores[regra.prioridade];
      regra.id = anterior && !usados.has(anterior.id) ? anterior.id : randomUUID();
      usados.add(regra.id);
    }
    return regras;
  }

  return (cfg: Config, agora: number) => {
    const settings = CHAVES_SETTINGS.flatMap(id => {
      const valor = cfg[id];
      if (valor === undefined) return [];
      if (id === 'orquestracao' && cfg.orquestracao) {
        const { regrasRoteamento, ...opcoes } = cfg.orquestracao;
        return [{ id, value_json: JSON.stringify(opcoes) }];
      }
      return [{ id, value_json: JSON.stringify(valor) }];
    });

    const projetosBrutos = cfg.projetos ?? [];
    const lotes = new Set(projetosBrutos.filter(p => p.lote != null).map(p => Number(p.lote)));
    const projetos = projetosBrutos.map<ProjetoNormalizado>((p, indice) => {
      let lote = Number(p.lote ?? indice);
      if (p.lote == null) {
        while (lotes.has(lote)) lote++;
        lotes.add(lote);
      }
      if (!Number.isSafeInteger(lote)) throw new Error('Lote de projeto inválido.');
      return { ...p, id: String(p.id || `proj-${indice}`), lote };
    });
    salvarSettings(settings, agora);
    salvarProjetos(projetos.map(p => {
      const pasta = String(p.pasta || '');
      const criacao = Number(p.createdAt);
      return {
        id: p.id, lote: p.lote, nome: String(p.nome || 'Projeto'),
        pasta, porte: String(p.porte || 'sede'), cor: String(p.cor || '#3b82f6'),
        stack_json: JSON.stringify(p.stack ?? detectarStack(pasta)),
        comando_setup: String(p.comandoSetup || ''), comando_pos_entrega: String(p.comandoPosEntrega || ''),
        checkpoint_git: p.checkpointGit === false ? 0 : 1,
        criadoEm: Number.isSafeInteger(criacao) && criacao > 0 ? criacao : undefined
      };
    }), agora);
    salvarEquipes(projetos.flatMap(p => {
      const equipes = p.equipes ?? [{ id: `team_${p.id}`, nome: `Equipe ${p.nome || p.id}`, config: { porte: p.porte || 'sede' } }];
      return equipes.map(equipe => ({
        id: equipe.id, nome: equipe.nome, project_id: p.id, config_json: JSON.stringify(equipe.config)
      }));
    }), agora);
    salvarAgentes(projetos.flatMap(p => (p.agentes ?? []).map((a, indice) => {
      const { id, nome, papel, sala, conta, prompt, promptSistema, skills, visual, permissoes, modelo, comandoCustom, ativo, ...resto } = a;
      return {
        id: String(id || `${p.id}_agente-${indice}`), project_id: p.id, nome: String(nome || 'Agente'), papel: String(papel || 'codador'),
        sala: String(sala || 'core'), conta: String(conta || ''), ativo: ativo === false ? 0 : 1,
        permissoes: String(permissoes || 'ask'), modelo: String(modelo || ''),
        comando_custom: String(comandoCustom || ''), prompt: String(promptSistema || prompt || ''),
        skills_json: JSON.stringify(Array.isArray(skills) ? skills : []),
        visual_json: JSON.stringify(visual || {}), extra_json: JSON.stringify(resto)
      };
    })), agora);
    salvarSkills((cfg.skills ?? []).map(s => ({
      id: String(s.id), titulo: String(s.titulo || 'Skill'), categoria: String(s.categoria || 'Geral'),
      descricao: String(s.descricao || ''), cor: String(s.cor || '#71717a'), global: s.global ? 1 : 0,
      ativa: s.ativa === false ? 0 : 1, nativa: s.nativa ? 1 : 0, conteudo: String(s.conteudo || '')
    })), agora);
    salvarRegras(mapearRegras(cfg), agora);
    salvarIntegracoes([
      ...Object.entries(cfg.integracoes ?? {}).map(([id, p]) => ({
        id: `prov_${id}`, tipo: 'provider', nome: id, status: p?.token ? 'conectado' : '', ativo: 1,
        config_json: JSON.stringify(p ?? {})
      })),
      ...(cfg.mcps ?? []).map(m => ({
        id: `mcp_${m.id}`, tipo: 'mcp', nome: String(m.nome || m.id), status: '', ativo: m.ativo === false ? 0 : 1,
        config_json: JSON.stringify(m)
      }))
    ], agora);
  };
}
