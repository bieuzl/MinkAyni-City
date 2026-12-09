import { sanitizarSegredosRecursivo } from '../security/auth.js';
import { backupImportBodySchema, formatarErroZod } from '../security/validators.js';
import { lerJsonBody, responderJson, type RotasApi } from './http.js';

export interface DependenciasBackup {
  versao: string;
  db: {
    carregarConfigCompleta: () => unknown;
    obterResumoBanco: () => object;
  };
  importarConfigBackup: (dadosBrutos: unknown) => void;
}

export function criarRotasBackup({ versao, db, importarConfigBackup }: DependenciasBackup): RotasApi {
  return {
    'GET /api/backup/export': (_q, r) => {
      const configSanitizada = sanitizarSegredosRecursivo(db.carregarConfigCompleta());
      return responderJson(r, 200, {
        ok: true,
        versao,
        exportedAt: new Date().toISOString(),
        segredosMascarados: true,
        config: configSanitizada
      });
    },

    'POST /api/backup/import': async (q, r) => {
      try {
        const body = await lerJsonBody(q, 2 * 1024 * 1024);
        const parsed = backupImportBodySchema.safeParse(body);
        if (!parsed.success) {
          return responderJson(r, 400, { ok: false, erro: formatarErroZod(parsed.error) });
        }
        const dadosBrutos = 'config' in parsed.data && parsed.data.config ? parsed.data.config : parsed.data;
        importarConfigBackup(dadosBrutos);
        return responderJson(r, 200, { ok: true, db: db.obterResumoBanco() });
      } catch (err) {
        return responderJson(r, 400, { ok: false, erro: (err as Error).message });
      }
    }
  };
}
