// Sistema de ícones vetoriais monocromáticos 16x16 do MinkAyni
// Traço uniforme 1.6px, zero emojis, mesma família geométrica em todo o produto.

const PATHS = {
  building: '<path d="M2.5 14h11"/><path d="M4 14V3.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1V14"/><path d="M6.2 5.5h1.2M8.6 5.5h1.2M6.2 8h1.2M8.6 8h1.2M6.8 14v-2.8h2.4V14"/>',
  map: '<path d="M1.8 3.8 5.8 2.2l4.4 1.8 4-1.6v9.8l-4 1.6-4.4-1.8-4 1.6V3.8Z"/><path d="M5.8 2.2v9.8M10.2 4v9.8"/>',
  sliders: '<path d="M2.4 4.8h1.5M7.1 4.8h6.5M2.4 11.2h6.5M12.1 11.2h1.5"/><circle cx="5.5" cy="4.8" r="1.6"/><circle cx="10.5" cy="11.2" r="1.6"/>',
  settings: '<circle cx="8" cy="8" r="2.2"/><path d="M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  minus: '<path d="M3.5 8h9"/>',
  maximize: '<path d="M2.8 5.5V3.4a.6.6 0 0 1 .6-.6h2.1M10.5 2.8h2.1a.6.6 0 0 1 .6.6v2.1M13.2 10.5v2.1a.6.6 0 0 1-.6.6h-2.1M5.5 13.2H3.4a.6.6 0 0 1-.6-.6v-2.1"/>',
  volumeOn: '<path d="M3 6.2h2.2L8.5 3.5v9L5.2 9.8H3a.7.7 0 0 1-.7-.7V6.9c0-.4.3-.7.7-.7Z"/><path d="M10.8 5.8a3.2 3.2 0 0 1 0 4.4M12.6 4.1a5.6 5.6 0 0 1 0 7.8"/>',
  volumeOff: '<path d="M3 6.2h2.2L8.5 3.5v9L5.2 9.8H3a.7.7 0 0 1-.7-.7V6.9c0-.4.3-.7.7-.7Z"/><path d="M10.8 6.2l3 3.6M13.8 6.2l-3 3.6"/>',
  folder: '<path d="M2.2 4.4a1 1 0 0 1 1-1h3l1.3 1.5h5.3a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H3.2a1 1 0 0 1-1-1V4.4Z"/>',
  help: '<circle cx="8" cy="8" r="5.8"/><path d="M6.4 6.3a1.7 1.7 0 1 1 2.4 1.5c-.6.3-.8.7-.8 1.3"/><circle cx="8" cy="11.4" r=".4" fill="currentColor"/>',
  arrowLeft: '<path d="M12.8 8H3.4M7 4.4 3.4 8 7 11.6"/>',
  chevronLeft: '<path d="M9.8 4.2 6 8l3.8 3.8"/>',
  chevronRight: '<path d="M6.2 4.2 10 8l-3.8 3.8"/>',
  chevronDown: '<path d="M4.2 6.2 8 10l3.8-3.8"/>',
  chevronUp: '<path d="M4.2 9.8 8 6l3.8 3.8"/>',
  close: '<path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/>',
  search: '<circle cx="7.2" cy="7.2" r="4.3"/><path d="M10.4 10.4l3 3"/>',
  refresh: '<path d="M13.2 5.2A5.5 5.5 0 0 0 3.3 6.3M2.8 2.8v3.5h3.5"/><path d="M2.8 10.8a5.5 5.5 0 0 0 9.9-1.1M13.2 13.2V9.7H9.7"/>',
  external: '<path d="M9.5 2.8h3.7v3.7M13 3 7.5 8.5"/><path d="M12.2 9.2v3.1a1 1 0 0 1-1 1H3.7a1 1 0 0 1-1-1V4.8a1 1 0 0 1 1-1h3.1"/>',
  users: '<circle cx="6.2" cy="5.5" r="2.2"/><path d="M2.4 13c.4-2.1 1.9-3.3 3.8-3.3S9.6 10.9 10 13"/><circle cx="11.2" cy="6" r="1.7"/><path d="M11.6 9.8c1.3.2 2.2 1.2 2.5 2.8"/>',
  terminal: '<rect x="2.2" y="3" width="11.6" height="10" rx="1.6"/><path d="M5 6.3 7.2 8 5 9.7M8.4 9.8h2.6"/>',
  key: '<circle cx="5.5" cy="8.5" r="2.6"/><path d="M7.6 6.9 13 3.2M11 4.6l1.6 1.5M12.6 3.5l1.2 1.2"/>',
  workflow: '<circle cx="4" cy="4" r="1.7"/><circle cx="12" cy="8" r="1.7"/><circle cx="4" cy="12" r="1.7"/><path d="M5.7 4h2.1a2 2 0 0 1 2 2v0a2 2 0 0 0 .5 1.3M5.7 12h2.1a2 2 0 0 0 2-2v0a2 2 0 0 1 .5-1.3"/>',
  layers: '<path d="M8 2.4 13.6 5.4 8 8.4 2.4 5.4 8 2.4Z"/><path d="M2.4 8.2 8 11.2l5.6-3"/><path d="M2.4 10.9 8 13.8l5.6-2.9"/>',
  zap: '<path d="M8.8 2.2 3.8 8.6h3.8l-.6 5.2 5.2-6.4H8.4l.4-5.2Z"/>',
  shield: '<path d="M8 2.2 13 4v3.8c0 3.2-2.1 5.2-5 6.2-2.9-1-5-3-5-6.2V4l5-1.8Z"/><path d="M6 8.1l1.4 1.4 2.8-2.9"/>',
  book: '<path d="M3 3.4A1.4 1.4 0 0 1 4.4 2h8.4v11.2H4.4A1.4 1.4 0 0 0 3 14.6V3.4Z"/><path d="M3 13.2h9.8M5.6 5.4h4.6M5.6 7.8h3.4"/>',
  fileCode: '<path d="M4 2.2h5.4L12.6 5.4v8.4H4a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1Z"/><path d="M9.2 2.2v3.4h3.4"/><path d="M6.4 8.4 5 9.8l1.4 1.4M9.4 8.4l1.4 1.4-1.4 1.4"/>',
  checkCircle: '<circle cx="8" cy="8" r="5.8"/><path d="M5.5 8.2l1.7 1.7 3.5-3.6"/>',
  gitBranch: '<circle cx="4.5" cy="4.2" r="1.6"/><circle cx="11.5" cy="5.5" r="1.6"/><circle cx="4.5" cy="12" r="1.6"/><path d="M4.5 5.8v4.6M11.5 7.1c0 2.3-1.8 3-4.2 3H4.5"/>',
  braces: '<path d="M5.6 3C4.4 3 4 3.6 4 4.6v1.8c0 .8-.5 1.4-1.4 1.6.9.2 1.4.8 1.4 1.6v1.8c0 1 .4 1.6 1.6 1.6"/><path d="M10.4 3c1.2 0 1.6.6 1.6 1.6v1.8c0 .8.5 1.4 1.4 1.6-.9.2-1.4.8-1.4 1.6v1.8c0 1-.4 1.6-1.6 1.6"/>',
  crown: '<path d="M2.6 12.2h10.8L14 5.4l-3.1 2.4L8 4l-2.9 3.8L2 5.4l.6 6.8Z"/>',
  flame: '<path d="M8.5 2.3c.3 2.1-1.6 3.1-1.5 4.9.1 1 .9 1.6 1.7 1.3.4-.2.7-.7.8-1.3 1.6 1 2.4 2.6 2 4.3-.4 1.6-1.8 2.7-3.6 2.7-2.2 0-3.9-1.6-3.9-3.8 0-2.4 1.8-4.2 4.5-8.1Z"/>',
  moon: '<path d="M12.8 10.2A5.2 5.2 0 0 1 5.8 3.2a5.3 5.3 0 1 0 7 7Z"/>',
  sun: '<circle cx="8" cy="8" r="2.6"/><path d="M8 2v1.4M8 12.6V14M2 8h1.4M12.6 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1"/>',
  target: '<circle cx="8" cy="8" r="5.6"/><circle cx="8" cy="8" r="2.6"/><circle cx="8" cy="8" r=".6" fill="currentColor"/>',
  coffee: '<path d="M3 5.5h7.8v4.2a3.2 3.2 0 0 1-3.2 3.2H6.2A3.2 3.2 0 0 1 3 9.7V5.5Z"/><path d="M10.8 6.4h1.3a1.6 1.6 0 0 1 0 3.2h-1.3"/><path d="M5.2 2.8v1.3M8.2 2.8v1.3"/>',
  check: '<path d="M3.2 8.4l3.1 3.1 6.5-6.6"/>',
  alert: '<path d="M8 2.6 13.8 13H2.2L8 2.6Z"/><path d="M8 6.6v3M8 11.4v.1"/>',
  clock: '<circle cx="8" cy="8" r="5.7"/><path d="M8 4.8V8l2.3 1.5"/>',
  stop: '<rect x="4" y="4" width="8" height="8" rx="1.3"/>',
  play: '<path d="M5 3.6 12.4 8 5 12.4V3.6Z"/>',
  download: '<path d="M8 2.8v7.4M5.2 7.5 8 10.3l2.8-2.8"/><path d="M3 12.8h10"/>',
  upload: '<path d="M8 10.4V3M5.2 5.7 8 2.9l2.8 2.8"/><path d="M3 12.8h10"/>',
  trash: '<path d="M3.2 4.6h9.6M6.2 4.6V3.2h3.6v1.4M4.6 4.6l.6 8.2a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.6-8.2"/>',
  plug: '<path d="M6 2.6v3M10 2.6v3M4.2 5.6h7.6v2.2a3.8 3.8 0 0 1-7.6 0V5.6ZM8 11.6v2.2"/>',
  lock: '<rect x="3.5" y="7.2" width="9" height="6.4" rx="1.3"/><path d="M5.6 7.2V5.3a2.4 2.4 0 0 1 4.8 0v1.9"/>',
  copy: '<rect x="5.4" y="5.4" width="7.6" height="7.6" rx="1.2"/><path d="M3.2 10.4V4a1.2 1.2 0 0 1 1.2-1.2h6.4"/>',
  mic: '<rect x="5.6" y="2.2" width="4.8" height="7.4" rx="2.4"/><path d="M3.6 7.8a4.4 4.4 0 0 0 8.8 0M8 12.2v2M5.8 14.2h4.4"/>',
  smartphone: '<rect x="4.4" y="2" width="7.2" height="12" rx="1.5"/><path d="M7.2 11.8h1.6"/>',
  bot: '<rect x="3" y="5" width="10" height="7.6" rx="2"/><path d="M8 2.4V5M6 8.4h.1M10 8.4h.1M6.2 10.6h3.6"/>',
  bell: '<path d="M4.2 6.8a3.8 3.8 0 0 1 7.6 0c0 2.7.9 3.8 1.5 4.4H2.7c.6-.6 1.5-1.7 1.5-4.4Z"/><path d="M6.6 13a1.5 1.5 0 0 0 2.8 0"/>',
  keyboard: '<rect x="2" y="3.8" width="12" height="8.4" rx="1.5"/><path d="M4.5 6.8h.1M7 6.8h.1M9.5 6.8h.1M11.5 6.8h.1M5.5 9.6h5"/>',
  barChart: '<path d="M3 13.4h10M4.5 13.4V9M8 13.4V5.2M11.5 13.4V7.2"/>',
  palette: '<circle cx="8" cy="8" r="5.6"/><circle cx="6.2" cy="6.2" r=".8" fill="currentColor"/><circle cx="9.6" cy="5.8" r=".8" fill="currentColor"/><circle cx="5.6" cy="9.4" r=".8" fill="currentColor"/><path d="M9.6 9.8a1.4 1.4 0 1 1 2.2 1.1"/>',
  sparkles: '<path d="M8 2.2l1.2 3.2L12.4 6.6 9.2 7.8 8 11 6.8 7.8 3.6 6.6 6.8 5.4 8 2.2Z"/><path d="M12.2 10.6l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4Z"/>',
  puzzle: '<path d="M4.5 4h2.2a1.3 1.3 0 1 1 2.6 0h2.2v2.4a1.3 1.3 0 1 1 0 2.6v2.5H9.2a1.3 1.3 0 1 1-2.4 0H4.5V9a1.3 1.3 0 1 0 0-2.6V4Z"/>',
  cpu: '<rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1.2"/><path d="M6.4 2.2v2.4M9.6 2.2v2.4M6.4 11.4v2.4M9.6 11.4v2.4M2.2 6.4h2.4M2.2 9.6h2.4M11.4 6.4h2.4M11.4 9.6h2.4"/>',
  command: '<path d="M5.6 5.6H4.2a1.4 1.4 0 1 1 1.4-1.4v7.6a1.4 1.4 0 1 1-1.4-1.4h7.6a1.4 1.4 0 1 1-1.4 1.4V4.2a1.4 1.4 0 1 1 1.4 1.4H5.6Z"/>',
  globe: '<circle cx="8" cy="8" r="5.8"/><path d="M2.4 8h11.2M8 2.2a8.2 8.2 0 0 1 0 11.6M8 2.2a8.2 8.2 0 0 0 0 11.6"/>'
};

export function icone(nome, tamanho = 16, classe = '') {
  const interno = PATHS[nome] || PATHS.settings;
  const cls = classe ? ` class="ico ${classe}"` : ' class="ico"';
  return `<svg${cls} width="${tamanho}" height="${tamanho}" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${interno}</svg>`;
}

export function anelProgressoSVG(feitos, total = 5, tamanho = 15) {
  const r = 5.8;
  const circ = +(2 * Math.PI * r).toFixed(2);
  const pct = Math.max(0, Math.min(1, total > 0 ? feitos / total : 0));
  const offset = +(circ * (1 - pct)).toFixed(2);
  const corAtiva = feitos >= total ? '#34d399' : '#e4e4e7';
  return `<svg class="ico ring-ico" width="${tamanho}" height="${tamanho}" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="${r}" stroke="#323238" stroke-width="1.7"/>
    <circle cx="8" cy="8" r="${r}" stroke="${corAtiva}" stroke-width="1.7" stroke-linecap="round"
      stroke-dasharray="${circ}" stroke-dashoffset="${offset}" transform="rotate(-90 8 8)"/>
  </svg>`;
}

export function injetarIcones(raiz = document) {
  raiz.querySelectorAll('[data-ico]').forEach(el => {
    const nome = el.getAttribute('data-ico');
    const sz = Number(el.getAttribute('data-sz') || 15);
    el.innerHTML = icone(nome, sz);
  });
}
