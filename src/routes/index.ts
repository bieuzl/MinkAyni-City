import type { IncomingMessage, ServerResponse } from 'node:http';
import type { BancoAyllu } from '../db/database.js';
import { consultarAtualizacoes } from '../updates.js';
import { criarRotasBackup, type DependenciasBackup } from './backup.js';
import { criarRotasDiagnostico } from './diagnostics.js';
import { criarRotasDocker, type DependenciasDocker } from './docker.js';
import { responderJson, type RotasApi } from './http.js';

export { responderJson } from './http.js';

interface DependenciasApi extends DependenciasBackup {
  appVersion: string;
  dataDir: string;
  config: Parameters<typeof criarRotasDiagnostico>[0]['config'];
  db: DependenciasBackup['db'] & Pick<BancoAyllu, 'listarExecucoesTarefas'>;
  docker: DependenciasDocker;
}

export function criarHandlerApi({ appVersion, versao, dataDir, config, db, importarConfigBackup, docker }: DependenciasApi) {
  const rotas: RotasApi = {
    'GET /api/health': (_q, r) => {
      return responderJson(r, 200, { ok: true });
    },

    'GET /api/db/info': (_q, r) => {
      return responderJson(r, 200, {
        ok: true,
        ...db.obterResumoBanco(),
        execucoesRecentes: db.listarExecucoesTarefas('', 20)
      });
    },

    'GET /api/updates/check': async (_q, r) => {
      const { status, payload } = await consultarAtualizacoes(appVersion);
      return responderJson(r, status, payload);
    },
    ...criarRotasBackup({ versao, db, importarConfigBackup }),
    ...criarRotasDiagnostico({ appVersion, dataDir, obterResumoBanco: db.obterResumoBanco, config }),
    ...criarRotasDocker(docker)
  };

  return async function tratarApiHttp(q: IncomingMessage, r: ServerResponse, urlObj: URL): Promise<void> {
    const metodo = (q.method || 'GET').toUpperCase();
    const rota = rotas[`${metodo} ${urlObj.pathname}`];
    if (rota) return rota(q, r, urlObj);

    responderJson(r, 404, { ok: false, erro: 'Endpoint não encontrado.' });
  };
}
