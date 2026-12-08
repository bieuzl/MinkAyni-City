import crypto from 'node:crypto';

export interface ResultadoAnaliseComando {
  destrutivo: boolean;
  regra: string;
  motivo: string;
}

export interface AprovacaoPendente {
  approvalId: string;
  comando: string;
  cwd: string;
  projetoId: string;
  sessaoId: string;
  origem: 'terminal' | 'pos-entrega';
  motivo: string;
  expiresAt: number;
  aprovado: boolean;
  usado: boolean;
}

export interface SolicitacaoAprovacaoInput {
  comando: string;
  cwd: string;
  projetoId: string;
  sessaoId: string;
  origem: 'terminal' | 'pos-entrega';
  motivo: string;
}

export function tokenizarComandoSeguro(linha: string): string[] {
  const matches = String(linha || '').trim().match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  return matches.map(s => s.replace(/^["']|["']$/g, ''));
}

function extrairNomeBinario(token: string): string {
  const limpo = token.trim().replace(/^["']|["']$/g, '').toLowerCase();
  const partes = limpo.split(/[/\\]/);
  return (partes[partes.length - 1] || limpo).replace(/\.(exe|cmd|bat)$/i, '');
}

function detectarRmRecursivoForcado(tokens: string[]): boolean {
  for (let i = 0; i < tokens.length; i++) {
    const bin = extrairNomeBinario(tokens[i] || '');
    if (bin !== 'rm') continue;
    let temRec = false;
    let temForce = false;
    for (let j = i + 1; j < tokens.length; j++) {
      const arg = tokens[j] || '';
      if (arg === '--' || arg === '&&' || arg === ';' || arg === '|') break;
      if (arg === '--recursive') temRec = true;
      else if (arg === '--force') temForce = true;
      else if (/^-[a-zA-Z]+$/.test(arg)) {
        if (/[rR]/.test(arg)) temRec = true;
        if (/f/.test(arg)) temForce = true;
      }
    }
    if (temRec && temForce) return true;
  }
  return false;
}

function detectarGitDestrutivo(tokens: string[]): { regra: string; motivo: string } | null {
  for (let i = 0; i < tokens.length; i++) {
    if (extrairNomeBinario(tokens[i] || '') !== 'git') continue;
    const sub = (tokens[i + 1] || '').toLowerCase();
    const resto = tokens.slice(i + 2);
    if (sub === 'push') {
      for (const arg of resto) {
        if (arg === '--' || arg === '&&' || arg === ';') break;
        if (arg === '-f' || arg === '--force' || arg.startsWith('--force-with-lease') || arg.startsWith('--force-if-includes')) {
          return { regra: 'git-push-force', motivo: 'git push com force pode sobrescrever historico remoto.' };
        }
      }
    }
    if (sub === 'reset') {
      if (resto.some(a => a === '--hard')) {
        return { regra: 'git-reset-hard', motivo: 'git reset --hard descarta alteracoes locais permanentemente.' };
      }
    }
    if (sub === 'clean') {
      let temF = false;
      let temD = false;
      for (const arg of resto) {
        if (arg === '--' || arg === '&&' || arg === ';') break;
        if (arg === '--force') temF = true;
        else if (/^-[a-zA-Z]+$/.test(arg)) {
          if (/f/.test(arg)) temF = true;
          if (/d/.test(arg)) temD = true;
        }
      }
      if (temF && temD) {
        return { regra: 'git-clean-fd', motivo: 'git clean -fd remove arquivos e diretorios nao rastreados permanentemente.' };
      }
    }
  }
  return null;
}

const REGRAS_REGEX_DESTRUTIVAS: Array<{ regra: string; re: RegExp; motivo: string }> = [
  {
    regra: 'pipe-remote-exec',
    re: /\b(?:curl|wget)\b[^|;\n]*\|\s*(?:sudo\s+)?(?:\/[a-z0-9/_-]*\/)?(?:sh|bash|zsh|dash|ksh|pwsh|powershell)\b/i,
    motivo: 'Pipeline de execucao remota (curl/wget | shell) detectado.'
  },
  {
    regra: 'chmod-recursive-777',
    re: /\bchmod\b(?=.*(?:-R|--recursive))(?=.*\b0?777\b)/i,
    motivo: 'chmod recursivo 777 expoe permissoes totais no sistema de arquivos.'
  },
  {
    regra: 'mkfs',
    re: /(?:^|[\s;&|/])mkfs(?:\.[a-z0-9]+)?(?:\s|$)/i,
    motivo: 'Comando de formatacao de sistema de arquivos (mkfs) detectado.'
  },
  {
    regra: 'dd-if',
    re: /\bdd\b[^;\n]*\bif=/i,
    motivo: 'Gravacao de disco de baixo nivel (dd if=) detectada.'
  },
  {
    regra: 'shutdown-reboot',
    re: /(?:^|[\s;&|/])(?:shutdown|reboot|poweroff|halt)\b/i,
    motivo: 'Comando de desligamento/reinicio do sistema detectado.'
  },
  {
    regra: 'win-del-sq',
    re: /\b(?:del|erase)\b(?=.*\/s\b)(?=.*\/q\b)/i,
    motivo: 'Exclusao recursiva silenciosa do Windows (del /s /q) detectada.'
  },
  {
    regra: 'win-rd-sq',
    re: /\b(?:rd|rmdir)\b(?=.*\/s\b)(?=.*\/q\b)/i,
    motivo: 'Remocao recursiva silenciosa do Windows (rd /s /q) detectada.'
  },
  {
    regra: 'ps-remove-item',
    re: /\bremove-item\b(?=.*-recurse\b)(?=.*-force\b)/i,
    motivo: 'Remove-Item -Recurse -Force (PowerShell) detectado.'
  },
  {
    regra: 'sql-drop',
    re: /\b(?:drop\s+(?:database|schema|table)|truncate\s+table)\b/i,
    motivo: 'Operacao destrutiva de banco de dados (DROP/TRUNCATE) detectada.'
  }
];

export function analisarComandoDestrutivo(
  linha: string,
  padroesCustom: string[] = []
): ResultadoAnaliseComando {
  const texto = String(linha || '').trim();
  if (!texto) return { destrutivo: false, regra: '', motivo: '' };

  const tokens = tokenizarComandoSeguro(texto);

  if (detectarRmRecursivoForcado(tokens)) {
    return {
      destrutivo: true,
      regra: 'rm-recursive-force',
      motivo: 'Comando rm recursivo e forcado (rm -rf / rm -r -f) detectado.'
    };
  }

  const gitHit = detectarGitDestrutivo(tokens);
  if (gitHit) {
    return { destrutivo: true, regra: gitHit.regra, motivo: gitHit.motivo };
  }

  for (const r of REGRAS_REGEX_DESTRUTIVAS) {
    if (r.re.test(texto)) {
      return { destrutivo: true, regra: r.regra, motivo: r.motivo };
    }
  }

  const low = texto.toLowerCase();
  for (const padrao of padroesCustom) {
    const p = String(padrao || '').trim().toLowerCase();
    if (p && low.includes(p)) {
      return { destrutivo: true, regra: `custom:${p}`, motivo: `Comando corresponde ao padrao bloqueado "${padrao}".` };
    }
  }

  return { destrutivo: false, regra: '', motivo: '' };
}

export class GerenciadorAprovacaoComandos {
  private readonly pendentes = new Map<string, AprovacaoPendente>();
  private readonly ttlMs: number;

  constructor(ttlMs = 120_000) {
    this.ttlMs = ttlMs;
  }

  private limparExpiradas(): void {
    const agora = Date.now();
    for (const [id, item] of this.pendentes.entries()) {
      if (item.usado || agora > item.expiresAt) {
        this.pendentes.delete(id);
      }
    }
  }

  solicitar(input: SolicitacaoAprovacaoInput): AprovacaoPendente {
    this.limparExpiradas();
    const approvalId = `apr_${crypto.randomBytes(16).toString('hex')}`;
    const item: AprovacaoPendente = {
      approvalId,
      comando: input.comando.trim(),
      cwd: input.cwd,
      projetoId: input.projetoId,
      sessaoId: input.sessaoId,
      origem: input.origem,
      motivo: input.motivo,
      expiresAt: Date.now() + this.ttlMs,
      aprovado: false,
      usado: false
    };
    this.pendentes.set(approvalId, item);
    return { ...item };
  }

  confirmar(approvalId: string): AprovacaoPendente | null {
    this.limparExpiradas();
    const item = this.pendentes.get(String(approvalId || '').trim());
    if (!item || item.usado || Date.now() > item.expiresAt) {
      return null;
    }
    item.aprovado = true;
    return { ...item };
  }

  rejeitar(approvalId: string): boolean {
    return this.pendentes.delete(String(approvalId || '').trim());
  }

  consumir(approvalId: string, comando: string, cwd: string, projetoId?: string): boolean {
    this.limparExpiradas();
    const id = String(approvalId || '').trim();
    if (!id) return false;
    const item = this.pendentes.get(id);
    if (!item || !item.aprovado || item.usado || Date.now() > item.expiresAt) {
      return false;
    }
    if (item.comando !== comando.trim() || item.cwd !== cwd) {
      return false;
    }
    if (projetoId !== undefined && item.projetoId !== projetoId) {
      return false;
    }
    item.usado = true;
    this.pendentes.delete(id);
    return true;
  }
}
