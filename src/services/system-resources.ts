import os from 'node:os';
import { execFileSync } from 'node:child_process';

export function obterIpLan() {
  const ifaces = os.networkInterfaces();
  for (const lista of Object.values(ifaces)) {
    for (const it of (lista || [])) {
      if (it.family === 'IPv4' && !it.internal) return it.address;
    }
  }
  return '127.0.0.1';
}

let ramCacheMac = { ts: 0, usadaMb: 0 };
function obterRamUsadaMbReal(totalMb: number) {
  if (process.platform === 'darwin') {
    if (Date.now() - ramCacheMac.ts < 2000 && ramCacheMac.usadaMb > 0) return ramCacheMac.usadaMb;
    try {
      const out = execFileSync('vm_stat', [], { encoding: 'utf8', timeout: 1200 });
      const pageSz = Number(out.match(/page size of (\d+) bytes/i)?.[1] || 16384);
      const getPages = (re: RegExp) => Number((out.match(re)?.[1] || '0').replace(/\./g, ''));
      const active = getPages(/Pages active:\s+([\d.]+)/i);
      const wired = getPages(/Pages wired down:\s+([\d.]+)/i);
      const compressed = getPages(/Pages occupied by compressor:\s+([\d.]+)/i);
      const usadaMb = Math.min(totalMb, Math.max(0, Math.round(((active + wired + compressed) * pageSz) / 1048576)));
      ramCacheMac = { ts: Date.now(), usadaMb };
      return usadaMb;
    } catch {}
  }
  const livreMb = Math.round(os.freemem() / 1048576);
  return Math.max(0, totalMb - livreMb);
}

export function coletarRecursosSistema(porta: number | undefined, filhosAtivos: number) {
  const totalMb = Math.round(os.totalmem() / 1048576);
  const ramUsadaMb = obterRamUsadaMbReal(totalMb);
  const procMb = Math.round(process.memoryUsage().rss / 1048576);
  const cpus = os.cpus()?.length || 1;
  const load1 = os.loadavg()[0] || 0;
  const cpuPct = Math.min(100, Math.round((load1 / cpus) * 100));
  return {
    hostname: os.hostname(),
    ipLan: obterIpLan(),
    cpuPct,
    cpus,
    ramUsadaMb,
    ramTotalMb: totalMb,
    procMb,
    filhosAtivos,
    uptimeSeg: Math.round(process.uptime()),
    portas: [{ porta, processo: 'Ayllu Server', bind: '127.0.0.1', status: 'ativo' }]
  };
}
