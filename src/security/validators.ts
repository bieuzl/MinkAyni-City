import { z } from 'zod';
import { configPersistidaSchema, projetoPersistidoSchema, registroConfigSchema } from '../config/persistence-schema.js';

const idProjetoSchema = z
  .string()
  .trim()
  .min(1, 'projetoId obrigatorio.')
  .max(80, 'projetoId excede o limite.')
  .regex(/^[a-zA-Z0-9_-]+$/, 'projetoId contem caracteres invalidos.');

export const dockerProjetoBodySchema = z.object({
  projetoId: idProjetoSchema
}).strict();

export const dockerContainersQuerySchema = z.object({
  projetoId: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-zA-Z0-9_-]*$/, 'projetoId contem caracteres invalidos.')
    .optional()
    .default('')
});

export const dockerLogsQuerySchema = z.object({
  projetoId: idProjetoSchema,
  tail: z.coerce.number().int().min(10).max(500).default(100),
  service: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-zA-Z0-9._-]*$/, 'Nome de servico Docker invalido.')
    .optional()
    .default('')
});

export const dockerGerarComposeBodySchema = z.object({
  projetoId: idProjetoSchema,
  preset: z.enum(['postgres', 'redis', 'postgres-redis']).default('postgres-redis'),
  sobrescrever: z.boolean().optional().default(false)
}).strict();

const configBackupObjSchema = configPersistidaSchema.extend({
  porta: z.number().int().min(1024).max(65535).optional(),
  checkpointGit: z.boolean().optional(),
  prefixoCommit: z.string().max(120).optional(),
  permitirEscritaApi: z.boolean().optional(),
  contas: z.array(registroConfigSchema).max(50).optional(),
  projetos: z.array(projetoPersistidoSchema).max(12).optional(),
  skills: z.array(registroConfigSchema).max(100).optional(),
  mcps: z.array(registroConfigSchema).max(100).optional()
});

const backupEnvelopeSchema = z.object({
  versao: z.string().max(40).optional(),
  exportedAt: z.string().max(64).optional(),
  ok: z.boolean().optional(),
  segredosMascarados: z.boolean().optional(),
  config: configBackupObjSchema
}).strict();

export const backupImportBodySchema = z.union([
  backupEnvelopeSchema,
  configBackupObjSchema.extend({ config: z.never().optional() })
]);

export const salvarContasIaPayloadSchema = z.object({
  contas: z.array(z.record(z.string(), z.unknown())).max(50),
  agentePadrao: z.string().max(80).optional()
});

export function formatarErroZod(err: z.ZodError): string {
  const primeiro = err.issues[0];
  if (!primeiro) return 'Payload invalido.';
  const caminho = primeiro.path.length ? `${primeiro.path.join('.')}: ` : '';
  return `${caminho}${primeiro.message}`;
}
