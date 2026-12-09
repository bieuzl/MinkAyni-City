export function objetoConfig(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' ? valor as Record<string, unknown> : {};
}
