import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estaDentroDeSeguro, obterRaizesSensiveisSistema } from '../security/pathGuard.js';
import { criarCofreSegredos } from '../security/secretVault.js';

function resolverDiretorioDados(root: string, homeDir: string) {
  if (process.env.AYLLU_DATA_DIR) {
    const d = path.resolve(process.env.AYLLU_DATA_DIR);
    fs.mkdirSync(d, { recursive: true });
    return d;
  }
  const raizGravavel = (() => {
    if (process.env.AYLLU_PACKAGED === '1') return false;
    try { fs.accessSync(root, fs.constants.W_OK); return true; } catch { return false; }
  })();
  if (raizGravavel) return root;
  const baseOs = process.platform === 'win32'
    ? path.join(process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming'), 'Ayllu')
    : process.platform === 'darwin'
      ? path.join(homeDir, 'Library', 'Application Support', 'Ayllu')
      : path.join(process.env.XDG_CONFIG_HOME || path.join(homeDir, '.config'), 'ayllu');
  fs.mkdirSync(baseOs, { recursive: true });
  return baseOs;
}

export function prepararArmazenamento(root: string) {
  const homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir() || '';
  const dataDir = resolverDiretorioDados(root, homeDir);
  const cfgPath = path.join(dataDir, 'config.json');
  const publicDir = path.join(root, 'public');
  const raizesBloqueadasProjeto = obterRaizesSensiveisSistema([dataDir]);
  const raizesBloqueadasNotasFallback = obterRaizesSensiveisSistema();
  const vault = criarCofreSegredos({ dataDir, masterKeyHex: process.env.AYLLU_VAULT_KEY });
  delete process.env.AYLLU_VAULT_KEY;
  function estaDentroDe(alvo: string, base: string) {
    const blockedRoots = path.resolve(base) === path.resolve(publicDir) ? [] : raizesBloqueadasProjeto;
    return estaDentroDeSeguro(alvo, base, { blockedRoots });
  }

  return { homeDir, dataDir, cfgPath, publicDir, raizesBloqueadasProjeto, raizesBloqueadasNotasFallback, vault, estaDentroDe };
}
