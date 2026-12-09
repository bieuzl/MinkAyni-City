import { z } from 'zod';

export const registroConfigSchema = z.record(z.string(), z.unknown());

export const projetoPersistidoSchema = z.object({
  agentes: z.array(registroConfigSchema).nullish(),
  equipes: z.array(z.object({
    id: z.string().min(1), nome: z.string(), config: registroConfigSchema
  })).nullish(),
  stack: z.array(z.unknown()).nullish()
}).passthrough();

const regras = z.array(registroConfigSchema).nullish();

export const configPersistidaSchema = z.object({
  projetos: z.array(projetoPersistidoSchema).nullish(),
  contas: z.array(registroConfigSchema).nullish(),
  skills: z.array(registroConfigSchema).nullish(),
  mcps: z.array(registroConfigSchema).nullish(),
  orquestracao: z.object({ regrasRoteamento: regras }).passthrough().nullish(),
  regrasRoteamento: regras,
  integracoes: z.record(z.string(), registroConfigSchema.nullable()).nullish()
}).passthrough();
