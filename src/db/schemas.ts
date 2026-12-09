import { z } from 'zod';

const texto = z.string();
const numero = z.number();
const textoOuNulo = texto.nullable();
const numeroOuNulo = numero.nullable();

export const settingsRows = z.array(z.object({ key: texto, value_json: texto }));

export const projectRows = z.array(z.object({
  id: texto, lote: numeroOuNulo, nome: texto, pasta: texto, porte: texto,
  cor: textoOuNulo, stack_json: textoOuNulo, comando_setup: textoOuNulo,
  comando_pos_entrega: textoOuNulo, checkpoint_git: numeroOuNulo, created_at: numero
}));

export const agentRows = z.array(z.object({
  id: texto, project_id: texto, nome: texto, papel: textoOuNulo, sala: textoOuNulo,
  conta: textoOuNulo, ativo: numeroOuNulo, permissoes: textoOuNulo, modelo: textoOuNulo,
  comando_custom: textoOuNulo, prompt: textoOuNulo, skills_json: textoOuNulo,
  visual_json: textoOuNulo, extra_json: textoOuNulo
}));

export const teamRows = z.array(z.object({
  id: texto, project_id: texto, nome: texto, config_json: textoOuNulo
}));

export const skillRows = z.array(z.object({
  id: texto, titulo: texto, categoria: textoOuNulo, descricao: textoOuNulo, cor: textoOuNulo,
  global: numeroOuNulo, ativa: numeroOuNulo, nativa: numeroOuNulo, conteudo: textoOuNulo
}));

export const ruleRows = z.array(z.object({ id: texto, sala: texto, keywords_json: texto, regex: numeroOuNulo }));

export const integrationRows = z.array(z.object({
  tipo: texto, nome: texto, ativo: numeroOuNulo, config_json: texto
}));

export const chatRows = z.array(z.object({
  project_id: texto, autor: texto, sala: textoOuNulo, tipo: textoOuNulo,
  mensagem: texto, hora: textoOuNulo, created_at: numero
}));

export const taskRows = z.array(z.object({
  id: texto, project_id: texto, prompt: texto, status: texto, agente_id: textoOuNulo,
  agente_nome: textoOuNulo, duracao_ms: numeroOuNulo, tokens: numeroOuNulo,
  arquivos_json: textoOuNulo, entrega_arquivo: textoOuNulo, created_at: numero, finished_at: numeroOuNulo
}));

export const chatInput = z.object({
  projectId: texto.min(1), autor: texto.optional(), sala: texto.optional(),
  tipo: texto.optional(), mensagem: texto.min(1), hora: texto.optional()
});

export const taskInput = z.object({
  id: texto.min(1), projectId: texto.optional(), prompt: texto.optional(), status: texto.optional(),
  agenteId: texto.optional(), agenteNome: texto.optional(), duracaoMs: numero.optional(),
  tokens: numero.optional(), arquivos: z.array(texto).optional(), entregaArquivo: texto.optional(),
  createdAt: numero.optional(), finishedAt: numero.nullish()
});

export const limiteConsulta = z.number().int().nonnegative();
export const countRow = z.object({ n: z.number().int().nonnegative() });
export const journalRow = z.object({ journal_mode: texto });
