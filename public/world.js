// Motor gráfico 2D em Pixel Art 16-bit Artesanal da Cidade Ayllu
// 10 Setores Temáticos Exclusivos · Suíte Executiva da Presidência · Iluminação & Detalhes Dinâmicos

export const WORLD_W = 2096;
export const WORLD_H = 960;
const CORREDOR_Y = 458;

// Geometria das 10 salas (2 linhas x 5 colunas) — coordenadas e portas preservadas
export const LAYOUT_SALAS = {
  copa:        { x: 130,  y: 155, w: 276, h: 265, portaX: 268,  portaY: 420, linha: 0 },
  presidencia: { x: 420,  y: 155, w: 374, h: 265, portaX: 607,  portaY: 420, linha: 0 },
  prompt:      { x: 808,  y: 155, w: 374, h: 265, portaX: 995,  portaY: 420, linha: 0 },
  core:        { x: 1196, y: 155, w: 374, h: 265, portaX: 1383, portaY: 420, linha: 0 },
  frontend:    { x: 1584, y: 155, w: 374, h: 265, portaX: 1771, portaY: 420, linha: 0 },

  lounge:      { x: 130,  y: 496, w: 276, h: 265, portaX: 268,  portaY: 496, linha: 1 },
  qa:          { x: 420,  y: 496, w: 374, h: 265, portaX: 607,  portaY: 496, linha: 1 },
  dados:       { x: 808,  y: 496, w: 374, h: 265, portaX: 995,  portaY: 496, linha: 1 },
  entrega:     { x: 1196, y: 496, w: 374, h: 265, portaX: 1383, portaY: 496, linha: 1 },
  devops:      { x: 1584, y: 496, w: 374, h: 265, portaX: 1771, portaY: 496, linha: 1 }
};

const SLOTS_MESA = [
  { dx: 112, dy: 122 },
  { dx: 256, dy: 122 },
  { dx: 112, dy: 198 },
  { dx: 256, dy: 198 },
  { dx: 184, dy: 160 },
  { dx: 184, dy: 105 }
];

const SLOTS_COPA = [
  { x: 195, y: 292 }, { x: 245, y: 292 }, { x: 310, y: 292 },
  { x: 195, y: 362 }, { x: 245, y: 362 }, { x: 310, y: 362 }
];

const SLOTS_CAMA = [
  { x: 176, y: 565 }, { x: 176, y: 625 }, { x: 176, y: 688 },
  { x: 244, y: 565 }, { x: 244, y: 625 }, { x: 244, y: 688 }
];

const ARVORES = [
  [58, 65], [155, 58], [285, 80], [420, 52], [565, 74], [715, 55], [870, 78],
  [1025, 54], [1185, 72], [1340, 55], [1500, 76], [1660, 56], [1815, 74], [1960, 58], [2040, 82],
  [55, 220], [72, 360], [52, 520], [70, 675],
  [2025, 215], [2042, 375], [2022, 535], [2040, 690]
];

// ============================================================================
// PRIMITIVAS DE PIXEL ART & ILUMINAÇÃO
// ============================================================================

function R(ctx, cor, x, y, w, h) {
  ctx.fillStyle = cor;
  ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
}

function haloLuz(ctx, cx, cy, raio, corRgba) {
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, raio);
  g.addColorStop(0, corRgba);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect((cx - raio) | 0, (cy - raio) | 0, (raio * 2) | 0, (raio * 2) | 0);
}

const cacheTons = new Map();
function ajustarTom(hex, delta) {
  const ch = hex + ':' + delta;
  if (cacheTons.has(ch)) return cacheTons.get(ch);
  let s = String(hex || '#888888').trim();
  if (s[0] === '#') s = s.slice(1);
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const n = parseInt(s, 16);
  if (Number.isNaN(n)) return hex;
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + delta));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + delta));
  const b = Math.max(0, Math.min(255, (n & 255) + delta));
  const res = `rgb(${r},${g},${b})`;
  cacheTons.set(ch, res);
  return res;
}

// ============================================================================
// PISOS EXCLUSIVOS POR SETOR (10 TEXTURAS DISTINTAS)
// ============================================================================

// 1. Copa: Ladrilho travertino/terracota quente com rejunte fino e losangos de cerâmica
function desenharPisoTravertinoTerracota(ctx, r) {
  R(ctx, '#ead7c3', r.x, r.y, r.w, r.h);
  const tam = 20;
  for (let py = r.y; py < r.y + r.h; py += tam) {
    for (let px = r.x; px < r.x + r.w; px += tam) {
      const tw = Math.min(tam, r.x + r.w - px);
      const th = Math.min(tam, r.y + r.h - py);
      const idx = (((px - r.x) / tam) | 0) + (((py - r.y) / tam) | 0);
      const cor = idx % 3 === 0 ? '#dfc5aa' : (idx % 2 === 0 ? '#ead7c3' : '#e4cdb4');
      R(ctx, cor, px, py, tw, th);
      if (tw > 6 && th > 6) R(ctx, 'rgba(255,250,240,0.22)', px + 1, py + 1, tw - 2, 1);
    }
  }
  ctx.strokeStyle = 'rgba(138, 88, 54, 0.25)';
  ctx.lineWidth = 1;
  for (let px = r.x; px <= r.x + r.w; px += tam) {
    ctx.beginPath(); ctx.moveTo(px + 0.5, r.y); ctx.lineTo(px + 0.5, r.y + r.h); ctx.stroke();
  }
  for (let py = r.y; py <= r.y + r.h; py += tam) {
    ctx.beginPath(); ctx.moveTo(r.x, py + 0.5); ctx.lineTo(r.x + r.w, py + 0.5); ctx.stroke();
  }
  // Cabochões de terracota queimada nos cruzamentos
  for (let py = r.y + tam; py < r.y + r.h - 4; py += tam) {
    for (let px = r.x + tam; px < r.x + r.w - 4; px += tam) {
      R(ctx, '#9a4326', px - 2, py - 2, 4, 4);
      R(ctx, '#c25e38', px - 1, py - 1, 2, 2);
    }
  }
}

// 2. Presidência: Parquet espinha-de-peixe (herringbone) em carvalho escuro envernizado
function desenharPisoParquetHerringbone(ctx, r) {
  R(ctx, '#583820', r.x, r.y, r.w, r.h);
  const tons = ['#684327', '#4e311b', '#744b2c', '#5e3c23'];
  const passoX = 16, passoY = 8;
  for (let py = r.y + 28; py < r.y + r.h - 4; py += passoY) {
    const lin = ((py - r.y) / passoY) | 0;
    for (let px = r.x + 4; px < r.x + r.w - 12; px += passoX) {
      const col = ((px - r.x) / passoX) | 0;
      const cA = tons[(lin + col) % 4];
      const cB = tons[(lin + col + 2) % 4];
      // Asa esquerda da espinha-de-peixe (descendo)
      R(ctx, cA, px, py, 8, 4);
      R(ctx, '#3d2513', px, py + 4, 8, 1);
      // Asa direita da espinha-de-peixe (subindo em V)
      R(ctx, cB, px + 8, py + 2, 8, 4);
      R(ctx, '#3d2513', px + 8, py + 6, 8, 1);
      // Reflexo sutil de verniz acetinado
      if ((col + lin) % 5 === 0) R(ctx, 'rgba(255, 226, 180, 0.12)', px + 1, py + 1, 6, 1);
    }
  }
}

// 3, 5, 6. Tábuas de madeira artesanal (Mel clara para Prompt, Bétula nórdica para Frontend, Nogueira para Lounge)
function desenharPisoTabuasMadeira(ctx, r, corBase, corAlt, corEscura, corJunta, alturaTabua = 11) {
  R(ctx, corBase, r.x, r.y, r.w, r.h);
  let fila = 0;
  for (let py = r.y; py < r.y + r.h; py += alturaTabua, fila++) {
    const h = Math.min(alturaTabua, r.y + r.h - py);
    const offset = (fila * 29) % 54;
    for (let px = r.x - offset; px < r.x + r.w; px += 54) {
      const x0 = Math.max(r.x, px);
      const x1 = Math.min(r.x + r.w, px + 54);
      if (x1 > x0) {
        const tom = ((fila + ((px / 54) | 0)) % 3 === 0) ? corAlt : (((fila + px) % 4 === 0) ? corEscura : corBase);
        R(ctx, tom, x0, py, x1 - x0, h);
        if (px > r.x && px < r.x + r.w) R(ctx, corJunta, px, py, 1, h);
      }
    }
    R(ctx, corJunta, r.x, py + h - 1, r.w, 1);
  }
}

// 4. Core: Piso técnico cinza-grafite claro elevado
function desenharPisoTecnicoGrafite(ctx, r) {
  R(ctx, '#ced5df', r.x, r.y, r.w, r.h);
  const tam = 24;
  for (let py = r.y; py < r.y + r.h; py += tam) {
    for (let px = r.x; px < r.x + r.w; px += tam) {
      const tw = Math.min(tam, r.x + r.w - px);
      const th = Math.min(tam, r.y + r.h - py);
      const par = ((((px - r.x) / tam) | 0) + (((py - r.y) / tam) | 0)) % 2 === 0;
      R(ctx, par ? '#d3dae3' : '#c6ced9', px, py, tw, th);
      R(ctx, 'rgba(255,255,255,0.28)', px + 1, py + 1, Math.max(0, tw - 2), 1);
      if (tw > 8 && th > 8) R(ctx, '#94a3b8', px + 2, py + 2, 1, 1);
    }
  }
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
  ctx.lineWidth = 1;
  for (let px = r.x; px <= r.x + r.w; px += tam) {
    ctx.beginPath(); ctx.moveTo(px + 0.5, r.y); ctx.lineTo(px + 0.5, r.y + r.h); ctx.stroke();
  }
  for (let py = r.y; py <= r.y + r.h; py += tam) {
    ctx.beginPath(); ctx.moveTo(r.x, py + 0.5); ctx.lineTo(r.x + r.w, py + 0.5); ctx.stroke();
  }
}

// 7. QA: Piso cerâmico branco-gelo de laboratório de precisão
function desenharPisoLaboratorioQA(ctx, r) {
  R(ctx, '#eff5fa', r.x, r.y, r.w, r.h);
  const tam = 22;
  for (let py = r.y; py < r.y + r.h; py += tam) {
    for (let px = r.x; px < r.x + r.w; px += tam) {
      const tw = Math.min(tam, r.x + r.w - px);
      const th = Math.min(tam, r.y + r.h - py);
      if (((((px - r.x) / tam) | 0) + (((py - r.y) / tam) | 0)) % 2 === 1) {
        R(ctx, '#e5eef6', px, py, tw, th);
      }
    }
  }
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1;
  for (let px = r.x; px <= r.x + r.w; px += tam) {
    ctx.beginPath(); ctx.moveTo(px + 0.5, r.y); ctx.lineTo(px + 0.5, r.y + r.h); ctx.stroke();
  }
  for (let py = r.y; py <= r.y + r.h; py += tam) {
    ctx.beginPath(); ctx.moveTo(r.x, py + 0.5); ctx.lineTo(r.x + r.w, py + 0.5); ctx.stroke();
  }
}

// 8. Dados: Piso técnico perfurado grafite de Data Center
function desenharPisoPerfuradoDados(ctx, r) {
  R(ctx, '#323a48', r.x, r.y, r.w, r.h);
  const tam = 22;
  for (let py = r.y; py < r.y + r.h; py += tam) {
    for (let px = r.x; px < r.x + r.w; px += tam) {
      const tw = Math.min(tam, r.x + r.w - px);
      const th = Math.min(tam, r.y + r.h - py);
      const par = ((((px - r.x) / tam) | 0) + (((py - r.y) / tam) | 0)) % 2 === 0;
      R(ctx, par ? '#384152' : '#2f3746', px, py, tw, th);
      // Placas perfuradas de refrigeração perto dos racks e bordas
      if (py < r.y + 74 && tw >= 16 && th >= 16) {
        for (let gy = py + 4; gy < py + th - 3; gy += 4) {
          for (let gx = px + 4; gx < px + tw - 3; gx += 4) {
            R(ctx, '#1b222e', gx, gy, 2, 2);
          }
        }
      }
    }
  }
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 1;
  for (let px = r.x; px <= r.x + r.w; px += tam) {
    ctx.beginPath(); ctx.moveTo(px + 0.5, r.y); ctx.lineTo(px + 0.5, r.y + r.h); ctx.stroke();
  }
  for (let py = r.y; py <= r.y + r.h; py += tam) {
    ctx.beginPath(); ctx.moveTo(r.x, py + 0.5); ctx.lineTo(r.x + r.w, py + 0.5); ctx.stroke();
  }
}

// 9. Entrega: Pedra calcária clara quente em amarração arquitetônica
function desenharPisoPedraQuente(ctx, r, corA = '#e8e0d3', corB = '#dfd5c5', corC = '#ede6db') {
  R(ctx, corA, r.x, r.y, r.w, r.h);
  const hBloco = 18, wBloco = 32;
  let lin = 0;
  for (let py = r.y; py < r.y + r.h; py += hBloco, lin++) {
    const h = Math.min(hBloco, r.y + r.h - py);
    const shift = (lin % 2) * 16;
    for (let px = r.x - shift; px < r.x + r.w; px += wBloco) {
      const x0 = Math.max(r.x, px);
      const x1 = Math.min(r.x + r.w, px + wBloco);
      if (x1 > x0) {
        const idx = (lin + ((px / wBloco) | 0)) % 3;
        R(ctx, idx === 0 ? corA : (idx === 1 ? corB : corC), x0, py, x1 - x0, h);
        R(ctx, 'rgba(255,255,255,0.22)', x0, py, x1 - x0, 1);
        if (px > r.x && px < r.x + r.w) R(ctx, 'rgba(120, 108, 92, 0.24)', px, py, 1, h);
      }
    }
    R(ctx, 'rgba(120, 108, 92, 0.24)', r.x, py + h - 1, r.w, 1);
  }
}

// 10. DevOps: Piso escuro tático de Centro de Operações NOC/SOC
function desenharPisoNOC(ctx, r) {
  R(ctx, '#272d38', r.x, r.y, r.w, r.h);
  const tam = 24;
  for (let py = r.y; py < r.y + r.h; py += tam) {
    for (let px = r.x; px < r.x + r.w; px += tam) {
      const tw = Math.min(tam, r.x + r.w - px);
      const th = Math.min(tam, r.y + r.h - py);
      if (((((px - r.x) / tam) | 0) + (((py - r.y) / tam) | 0)) % 2 === 1) {
        R(ctx, '#2f3744', px, py, tw, th);
      }
    }
  }
  ctx.strokeStyle = 'rgba(15, 18, 26, 0.55)';
  ctx.lineWidth = 1;
  for (let px = r.x; px <= r.x + r.w; px += tam) {
    ctx.beginPath(); ctx.moveTo(px + 0.5, r.y); ctx.lineTo(px + 0.5, r.y + r.h); ctx.stroke();
  }
  for (let py = r.y; py <= r.y + r.h; py += tam) {
    ctx.beginPath(); ctx.moveTo(r.x, py + 0.5); ctx.lineTo(r.x + r.w, py + 0.5); ctx.stroke();
  }
  // Trilho tático âmbar embutido nas laterais
  R(ctx, 'rgba(217, 119, 6, 0.35)', r.x + 8, r.y + 38, 2, r.h - 48);
  R(ctx, 'rgba(217, 119, 6, 0.35)', r.x + r.w - 10, r.y + 38, 2, r.h - 48);
}

// ============================================================================
// ARQUITETURA DE PAREDES, BOISERIE E PORTAS
// ============================================================================

function desenharParedesSetor(ctx, r, tema) {
  const {
    borda = '#363d4d',
    topoEscuro = '#525b6e',
    painel = '#737d92',
    rodape = '#454d5e',
    soleira = '#ddd6c8',
    batente = '#475569',
    boiserie = false,
    ripado = false,
    azulejo = false
  } = tema;

  // Sombra interna suave das paredes no piso
  R(ctx, 'rgba(0,0,0,0.09)', r.x + 2, r.y + 31, r.w - 4, 6);
  R(ctx, 'rgba(0,0,0,0.06)', r.x + 2, r.y + 2, 5, r.h - 4);
  R(ctx, 'rgba(0,0,0,0.06)', r.x + r.w - 7, r.y + 2, 5, r.h - 4);

  // Parede superior em perspectiva 2.5D
  R(ctx, topoEscuro, r.x + 2, r.y + 2, r.w - 4, 29);
  R(ctx, painel, r.x + 2, r.y + 7, r.w - 4, 21);

  if (boiserie) {
    // Boiserie clássica em mogno com almofadas entalhadas e friso de ouro velho
    for (let bx = r.x + 8; bx < r.x + r.w - 28; bx += 36) {
      R(ctx, '#3d1d11', bx, r.y + 9, 30, 16);
      R(ctx, '#5c2d1c', bx + 2, r.y + 11, 26, 12);
      R(ctx, '#b8860b', bx + 3, r.y + 12, 24, 1);
    }
    R(ctx, '#d4a017', r.x + 2, r.y + 6, r.w - 4, 2);
    R(ctx, '#d4a017', r.x + 2, r.y + 28, r.w - 4, 3);
  } else if (ripado) {
    // Painel acústico de madeira ripada quente
    for (let lx = r.x + 4; lx < r.x + r.w - 4; lx += 4) {
      R(ctx, '#4a2f1d', lx, r.y + 7, 2, 21);
      R(ctx, '#7c5134', lx + 2, r.y + 7, 2, 21);
    }
    R(ctx, rodape, r.x + 2, r.y + 28, r.w - 4, 3);
  } else if (azulejo) {
    // Azulejaria artesanal de bistrô na parede da copa
    for (let ax = r.x + 4; ax < r.x + r.w - 4; ax += 10) {
      R(ctx, '#efe8dc', ax, r.y + 8, 9, 9);
      R(ctx, '#e5dccb', ax, r.y + 18, 9, 9);
    }
    R(ctx, rodape, r.x + 2, r.y + 28, r.w - 4, 3);
  } else {
    R(ctx, rodape, r.x + 2, r.y + 28, r.w - 4, 3);
  }

  // Contorno estrutural da sala
  ctx.strokeStyle = borda;
  ctx.lineWidth = 4;
  ctx.strokeRect(r.x, r.y, r.w, r.h);

  // Porta (na parede inferior para linha 0, na parede superior para linha 1)
  if (r.linha === 0) {
    const py = r.y + r.h - 4;
    R(ctx, soleira, r.portaX - 32, py - 1, 64, 9);
    R(ctx, batente, r.portaX - 36, py - 2, 5, 8);
    R(ctx, batente, r.portaX + 31, py - 2, 5, 8);
    if (boiserie) {
      // Folhas duplas de mogno abertas com puxadores de latão
      R(ctx, '#4a1d0d', r.portaX - 34, py - 10, 8, 10);
      R(ctx, '#4a1d0d', r.portaX + 26, py - 10, 8, 10);
      R(ctx, '#facc15', r.portaX - 28, py - 6, 2, 3);
      R(ctx, '#facc15', r.portaX + 26, py - 6, 2, 3);
    }
  } else {
    // Em salas da linha 1 a porta fica no topo: abrimos o vão arquitetônico limpo na parede superior!
    R(ctx, soleira, r.portaX - 32, r.y - 2, 64, 34);
    R(ctx, 'rgba(0,0,0,0.08)', r.portaX - 32, r.y + 30, 64, 3);
    R(ctx, batente, r.portaX - 36, r.y - 2, 5, 33);
    R(ctx, batente, r.portaX + 31, r.y - 2, 5, 33);
  }
}

// ============================================================================
// MOBILIÁRIO E VEGETAÇÃO ARTESANAL COMPARTILHADOS
// ============================================================================

function desenharArvore(ctx, cx, cy) {
  // Sombra elíptica orgânica no gramado
  ctx.fillStyle = 'rgba(16, 40, 15, 0.30)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 23, 24, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Raízes e tronco texturizado
  R(ctx, '#4a2e19', cx - 7, cy + 18, 14, 4);
  R(ctx, '#5c3a21', cx - 5, cy + 3, 10, 18);
  R(ctx, '#784d2c', cx - 3, cy + 4, 4, 16);
  R(ctx, '#3d2514', cx + 3, cy + 6, 2, 14);

  // Copa volumétrica rica em 4 tons de verde
  const tom1 = '#1e4d24'; // sombra profunda
  const tom2 = '#2d6e32'; // massa média-escura
  const tom3 = '#469649'; // folhagem iluminada
  const tom4 = '#74c66e'; // brilho solar no topo

  R(ctx, tom1, cx - 22, cy - 8, 44, 20);
  R(ctx, tom1, cx - 17, cy - 19, 34, 14);
  R(ctx, tom2, cx - 20, cy - 12, 40, 18);
  R(ctx, tom2, cx - 15, cy - 23, 30, 15);
  R(ctx, tom2, cx - 9, cy - 28, 18, 8);
  R(ctx, tom3, cx - 16, cy - 15, 30, 13);
  R(ctx, tom3, cx - 12, cy - 25, 22, 12);
  R(ctx, tom4, cx - 10, cy - 24, 14, 6);
  R(ctx, tom4, cx - 14, cy - 14, 8, 5);
  R(ctx, tom4, cx + 4, cy - 16, 7, 4);
}

function desenharPalmeiraCachepoDourado(ctx, x, y) {
  R(ctx, 'rgba(0,0,0,0.22)', x - 8, y + 7, 16, 4);
  R(ctx, '#92400e', x - 7, y - 1, 14, 10);
  R(ctx, '#d4a017', x - 6, y, 12, 8);
  R(ctx, '#fef08a', x - 8, y - 2, 16, 2);
  R(ctx, '#5c3a21', x - 2, y - 9, 4, 8);
  // Frondes arqueadas de palmeira imperial
  R(ctx, '#166534', x - 12, y - 14, 24, 6);
  R(ctx, '#15803d', x - 14, y - 11, 10, 4);
  R(ctx, '#15803d', x + 4, y - 11, 10, 4);
  R(ctx, '#22c55e', x - 9, y - 18, 18, 6);
  R(ctx, '#4ade80', x - 5, y - 20, 10, 4);
}

function desenharOliveiraCeramica(ctx, x, y) {
  R(ctx, 'rgba(0,0,0,0.2)', x - 9, y + 8, 18, 5);
  // Vaso artesanal de terracota esmaltada
  R(ctx, '#9a4326', x - 8, y - 2, 16, 12);
  R(ctx, '#c25e38', x - 6, y, 12, 8);
  R(ctx, '#e7c8a9', x - 9, y - 4, 18, 3);
  // Tronco retorcido mediterrâneo + copa verde-oliva prateada
  R(ctx, '#6b4c35', x - 2, y - 13, 4, 10);
  R(ctx, '#4d6b45', x - 12, y - 22, 24, 10);
  R(ctx, '#67895d', x - 10, y - 26, 20, 10);
  R(ctx, '#8fb084', x - 6, y - 27, 12, 5);
  R(ctx, '#364d30', x - 7, y - 18, 2, 2); // azeitonas
  R(ctx, '#364d30', x + 4, y - 21, 2, 2);
}

function desenharMonstera(ctx, x, y) {
  R(ctx, 'rgba(0,0,0,0.18)', x - 8, y + 7, 16, 4);
  R(ctx, '#e2e8f0', x - 7, y - 2, 14, 11);
  R(ctx, '#cbd5e1', x - 7, y + 5, 14, 4);
  R(ctx, '#14532d', x - 13, y - 15, 26, 13);
  R(ctx, '#16a34a', x - 11, y - 19, 10, 9);
  R(ctx, '#16a34a', x + 1, y - 18, 11, 9);
  R(ctx, '#4ade80', x - 5, y - 22, 10, 8);
  // Recortes fenestrados típicos da Costela-de-Adão
  R(ctx, '#efeae1', x - 8, y - 14, 2, 2);
  R(ctx, '#efeae1', x + 6, y - 13, 2, 2);
}

function desenharPlantaEscultural(ctx, x, y, vasoEscuro = false) {
  R(ctx, 'rgba(0,0,0,0.18)', x - 7, y + 7, 14, 4);
  R(ctx, vasoEscuro ? '#1e293b' : '#8c5233', x - 6, y - 1, 12, 10);
  R(ctx, vasoEscuro ? '#334155' : '#ab6844', x - 7, y - 3, 14, 3);
  // Espada-de-São-Jorge / Ficus escultural
  R(ctx, '#166534', x - 5, y - 16, 3, 14);
  R(ctx, '#15803d', x - 1, y - 20, 3, 18);
  R(ctx, '#22c55e', x + 3, y - 15, 3, 13);
  R(ctx, '#86efac', x, y - 19, 1, 12);
}

function desenharEstanteAlta(ctx, x, y, w = 56, h = 28, mogno = false) {
  R(ctx, 'rgba(0,0,0,0.22)', x + 2, y + h, w, 4);
  R(ctx, mogno ? '#3b180c' : '#4a301d', x, y, w, h);
  R(ctx, mogno ? '#592715' : '#6e472b', x + 2, y + 2, w - 4, h - 4);
  if (mogno) R(ctx, '#d4a017', x + 1, y + 1, w - 2, 1);
  const cores = ['#b91c1c', '#1d4ed8', '#d97706', '#15803d', '#6d28d9', '#0f766e', '#be185d', '#e2e8f0'];
  const prateleiras = h >= 28 ? [y + 4, y + 12, y + 20] : [y + 4, y + 13];
  for (const py of prateleiras) {
    R(ctx, mogno ? '#2a1007' : '#332012', x + 3, py + 6, w - 6, 2);
    for (let lx = x + 4, k = 0; lx < x + w - 7; lx += 5, k++) {
      const alt = (k % 3 === 0) ? 6 : 5;
      R(ctx, cores[(k + py) % cores.length], lx, py + (6 - alt), 4, alt);
    }
  }
}

// ============================================================================
// 1. COPA & CAFÉ GOURMET
// ============================================================================

function desenharCopa(ctx, r) {
  desenharPisoTravertinoTerracota(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#573b2a', topoEscuro: '#6b4732', painel: '#dfd3c3',
    rodape: '#8c583a', soleira: '#ead7c3', batente: '#6b4732', azulejo: true
  });

  // Lousa de menu bistrô na parede
  R(ctx, '#5c3a21', r.x + 150, r.y + 8, 56, 18);
  R(ctx, '#1c2421', r.x + 152, r.y + 10, 52, 14);
  R(ctx, '#fde68a', r.x + 156, r.y + 13, 22, 2);
  R(ctx, '#cbd5e1', r.x + 156, r.y + 17, 34, 1);
  R(ctx, '#cbd5e1', r.x + 156, r.y + 20, 28, 1);

  // Geladeira inox escovado French-Door (canto superior esquerdo)
  const gx = r.x + 12, gy = r.y + 14;
  R(ctx, 'rgba(0,0,0,0.22)', gx + 2, gy + 48, 36, 5);
  R(ctx, '#64748b', gx, gy, 36, 48);
  R(ctx, '#cbd5e1', gx + 2, gy + 2, 15, 30);
  R(ctx, '#dce4ee', gx + 19, gy + 2, 15, 30);
  R(ctx, '#94a3b8', gx + 2, gy + 34, 32, 12);
  R(ctx, '#1e293b', gx + 6, gy + 12, 6, 9); // dispenser de água/gelo
  R(ctx, '#38bdf8', gx + 8, gy + 15, 2, 3);
  R(ctx, '#475569', gx + 15, gy + 8, 1, 18);
  R(ctx, '#475569', gx + 20, gy + 8, 1, 18);

  // Balcão em L de nogueira escura com tampo de mármore Carrara e friso em latão dourado
  const bx = r.x + 54, by = r.y + 26;
  // Braço horizontal do L
  R(ctx, 'rgba(0,0,0,0.20)', bx + 2, by + 28, 206, 5);
  R(ctx, '#3d2516', bx, by, 206, 28);
  R(ctx, '#d4a017', bx, by + 15, 206, 2); // friso de latão dourado
  R(ctx, '#f8fafc', bx + 2, by + 2, 202, 13); // tampo de mármore claro
  R(ctx, '#cbd5e1', bx + 18, by + 5, 22, 1); // veios do mármore
  R(ctx, '#cbd5e1', bx + 95, by + 9, 28, 1);
  // Retorno vertical do L à direita
  const lx = bx + 174, ly = by + 15;
  R(ctx, 'rgba(0,0,0,0.18)', lx + 32, ly + 4, 4, 72);
  R(ctx, '#3d2516', lx, ly, 32, 72);
  R(ctx, '#f8fafc', lx + 2, ly, 28, 66);
  R(ctx, '#d4a017', lx, ly + 66, 32, 2);

  // Máquina de Espresso Dupla Italiana Cromada (em x ~ 206..236 -> vapor em 214..222)
  const mx = r.x + 74, my = r.y + 14;
  R(ctx, '#475569', mx, my + 2, 32, 22);
  R(ctx, '#e2e8f0', mx + 2, my + 4, 28, 10); // topo cromado
  R(ctx, '#94a3b8', mx + 4, my, 24, 4); // aquecedor de xícaras superior
  R(ctx, '#ffffff', mx + 6, my + 1, 4, 3);
  R(ctx, '#ffffff', mx + 12, my + 1, 4, 3);
  R(ctx, '#0f172a', mx + 5, my + 14, 22, 8); // grupo duplo e bandeja
  R(ctx, '#d4a017', mx + 14, my + 7, 4, 4); // manômetro de latão
  R(ctx, '#ef4444', mx + 7, my + 7, 3, 3);
  R(ctx, '#cbd5e1', mx + 9, my + 15, 3, 5); // porta-filtro 1
  R(ctx, '#cbd5e1', mx + 20, my + 15, 3, 5); // porta-filtro 2

  // Vitrine de vidro iluminada com croissants e doces finos
  const vx = r.x + 122, vy = r.y + 18;
  R(ctx, '#334155', vx, vy, 54, 20);
  R(ctx, '#bae6fd', vx + 2, vy + 2, 50, 15);
  R(ctx, 'rgba(255,255,255,0.48)', vx + 3, vy + 3, 48, 4);
  // Prateleira de croissants dourados e tortinhas de frutas vermelhas
  R(ctx, '#d97706', vx + 6, vy + 11, 8, 4);
  R(ctx, '#f59e0b', vx + 7, vy + 10, 6, 3);
  R(ctx, '#d97706', vx + 18, vy + 11, 8, 4);
  R(ctx, '#f43f5e', vx + 31, vy + 10, 6, 5); // tartlet
  R(ctx, '#fde047', vx + 41, vy + 11, 7, 4); // éclair

  // Filtro de barro brasileiro artesanal com torneirinha de latão no retorno do balcão
  const fx = lx + 9, fy = ly + 18;
  R(ctx, '#7c2d12', fx, fy + 10, 14, 14);
  R(ctx, '#9a3412', fx + 1, fy, 12, 12);
  R(ctx, '#c2410c', fx + 3, fy + 2, 5, 16);
  R(ctx, '#431407', fx + 2, fy - 2, 10, 3);
  R(ctx, '#facc15', fx - 2, fy + 17, 4, 2); // torneirinha dourada

  // 6 Mesas Bistrô (alternando redondas em mármore/latão e quadradas em nogueira) alinhadas a SLOTS_COPA
  const mesasBistro = [
    { cx: 195, cy: 274, redonda: true },
    { cx: 245, cy: 274, redonda: false },
    { cx: 310, cy: 274, redonda: true },
    { cx: 195, cy: 344, redonda: false },
    { cx: 245, cy: 344, redonda: true },
    { cx: 310, cy: 344, redonda: false }
  ];
  for (const m of mesasBistro) {
    // Cadeiras bistrô (acima e no assento do agente)
    R(ctx, '#4a2e1b', m.cx - 7, m.cy - 16, 14, 6);
    R(ctx, '#4a2e1b', m.cx - 7, m.cy + 14, 14, 7);
    R(ctx, '#b45309', m.cx - 5, m.cy + 15, 10, 5);

    if (m.redonda) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath(); ctx.arc(m.cx + 1, m.cy + 3, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d4a017';
      ctx.beginPath(); ctx.arc(m.cx, m.cy, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(m.cx, m.cy, 12, 0, Math.PI * 2); ctx.fill();
    } else {
      R(ctx, 'rgba(0,0,0,0.18)', m.cx - 13, m.cy - 10, 28, 25);
      R(ctx, '#4a2c18', m.cx - 14, m.cy - 12, 28, 24);
      R(ctx, '#7c4d2b', m.cx - 12, m.cy - 10, 24, 20);
    }
    // Xícara de café expresso com pires + pratinho com croissant
    R(ctx, '#cbd5e1', m.cx - 6, m.cy - 3, 6, 5);
    R(ctx, '#ffffff', m.cx - 5, m.cy - 4, 4, 4);
    R(ctx, '#451a03', m.cx - 4, m.cy - 3, 2, 2);
    R(ctx, '#fef3c7', m.cx + 3, m.cy - 2, 6, 5);
    R(ctx, '#d97706', m.cx + 4, m.cy - 1, 4, 3);
  }

  // Oliveira mediterrânea em vaso de cerâmica no canto ensolarado
  desenharOliveiraCeramica(ctx, r.x + r.w - 26, r.y + r.h - 24);

  // Iluminação quente acolhedora de pendentes bistrô
  haloLuz(ctx, r.x + 115, r.y + 52, 68, 'rgba(251, 191, 36, 0.14)');
  haloLuz(ctx, 245, 310, 95, 'rgba(251, 191, 36, 0.10)');
}

// ============================================================================
// 2. PRESIDÊNCIA (SUÍTE EXECUTIVA DO DIRETOR GERAL)
// ============================================================================

function desenharSalaDiretorGeral(ctx, r) {
  desenharPisoParquetHerringbone(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#78350f', topoEscuro: '#2e1309', painel: '#4c2112',
    rodape: '#d4a017', soleira: '#f5d08a', batente: '#b45309', boiserie: true
  });

  // Tapete de boas-vindas bordô e ouro junto à entrada dupla interna
  R(ctx, '#d4a017', r.portaX - 30, r.y + r.h - 24, 60, 18);
  R(ctx, '#6b1220', r.portaX - 28, r.y + r.h - 22, 56, 14);
  R(ctx, '#d4a017', r.portaX - 18, r.y + r.h - 17, 36, 4);

  // Tapete Persa Imperial Azul-Meia-Noite com bordas em ouro velho e medalhão central
  const rx = r.x + 48, ry = r.y + 54, rw = r.w - 96, rh = r.h - 86;
  // Franjas laterais em linho dourado
  for (let fy = ry + 3; fy < ry + rh - 3; fy += 4) {
    R(ctx, '#e7d39a', rx - 3, fy, 3, 2);
    R(ctx, '#e7d39a', rx + rw, fy, 3, 2);
  }
  R(ctx, '#15294a', rx, ry, rw, rh);
  R(ctx, '#d4a017', rx + 4, ry + 4, rw - 8, rh - 8);
  R(ctx, '#7c2d12', rx + 7, ry + 7, rw - 14, rh - 14);
  R(ctx, '#1e3a6e', rx + 11, ry + 11, rw - 22, rh - 22);
  ctx.strokeStyle = 'rgba(212, 160, 23, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(rx + 16, ry + 16, rw - 32, rh - 32);
  // Cantoneiras persas e medalhão central imperial
  for (const [cx0, cy0] of [[rx + 17, ry + 17], [rx + rw - 27, ry + 17], [rx + 17, ry + rh - 27], [rx + rw - 27, ry + rh - 27]]) {
    R(ctx, '#d4a017', cx0, cy0, 10, 10);
    R(ctx, '#15294a', cx0 + 2, cy0 + 2, 6, 6);
  }
  const mcx = rx + (rw >> 1), mcy = ry + (rh >> 1) + 12;
  R(ctx, '#d4a017', mcx - 22, mcy - 12, 44, 24);
  R(ctx, '#7f1d1d', mcx - 18, mcy - 9, 36, 18);
  R(ctx, '#d4a017', mcx - 10, mcy - 5, 20, 10);
  R(ctx, '#15294a', mcx - 5, mcy - 2, 10, 4);

  // Parede superior: Estantes nobres em mogno + Quadro Estratégico Panorâmico
  desenharEstanteAlta(ctx, r.x + 16, r.y + 7, 78, 26, true);
  desenharEstanteAlta(ctx, r.x + r.w - 94, r.y + 7, 78, 26, true);

  const qx = r.x + 112, qy = r.y + 8, qw = 150, qh = 22;
  R(ctx, '#d4a017', qx, qy, qw, qh);
  R(ctx, '#0b1324', qx + 2, qy + 2, qw - 4, qh - 4);
  // Mapa estratégico global + KPIs executivos
  R(ctx, '#1e3a8a', qx + 8, qy + 5, 58, 12);
  R(ctx, '#38bdf8', qx + 14, qy + 8, 14, 5);
  R(ctx, '#38bdf8', qx + 34, qy + 7, 18, 7);
  R(ctx, '#34d399', qx + 76, qy + 12, 12, 5);
  R(ctx, '#f59e0b', qx + 92, qy + 9, 12, 8);
  R(ctx, '#38bdf8', qx + 108, qy + 6, 12, 11);
  R(ctx, '#facc15', qx + 124, qy + 5, 16, 12);

  // Lounge executivo lateral esquerdo: Sofá Chesterfield em couro escuro capitonê + Mesa Carrara
  const sx = r.x + 12, sy = r.y + 88;
  R(ctx, 'rgba(0,0,0,0.28)', sx + 3, sy + 6, 28, 86);
  R(ctx, '#26140e', sx, sy, 28, 84); // estrutura Chesterfield
  R(ctx, '#3e2117', sx + 4, sy + 6, 20, 72);
  R(ctx, '#542f22', sx + 8, sy + 8, 14, 68);
  // Botões capitonê no encosto de couro
  for (let by = sy + 12; by < sy + 72; by += 14) {
    R(ctx, '#1a0c08', sx + 5, by, 2, 2);
    R(ctx, '#6e3f2e', sx + 10, by + 2, 10, 1);
  }
  // Mesa de centro em mármore Carrara com bandeja de cristal/café
  const mcx2 = sx + 35, mcy2 = sy + 18;
  R(ctx, 'rgba(0,0,0,0.22)', mcx2 + 2, mcy2 + 4, 22, 48);
  R(ctx, '#d4a017', mcx2, mcy2, 22, 48);
  R(ctx, '#f8fafc', mcx2 + 2, mcy2 + 2, 18, 44);
  R(ctx, '#cbd5e1', mcx2 + 5, mcy2 + 8, 10, 2);
  R(ctx, '#cbd5e1', mcx2 + 7, mcy2 + 28, 9, 2);
  R(ctx, '#d4a017', mcx2 + 6, mcy2 + 17, 10, 12); // bandeja dourada
  R(ctx, '#38bdf8', mcx2 + 8, mcy2 + 19, 5, 5); // decanter de cristal

  // Aparador iluminado à direita com troféus e Globo Terrestre Imperial
  const ax = r.x + r.w - 38, ay = r.y + 92;
  R(ctx, 'rgba(0,0,0,0.26)', ax + 2, ay + 6, 24, 78);
  R(ctx, '#3b180c', ax, ay, 24, 76);
  R(ctx, '#5c2814', ax + 2, ay + 2, 20, 72);
  R(ctx, '#d4a017', ax + 2, ay + 2, 20, 2);
  // Globo terrestre antigo em arco de latão
  R(ctx, '#d4a017', ax + 6, ay + 12, 12, 14);
  R(ctx, '#1d4ed8', ax + 7, ay + 13, 10, 10);
  R(ctx, '#22c55e', ax + 9, ay + 15, 5, 4);
  R(ctx, '#92400e', ax + 8, ay + 25, 8, 3);
  // Troféus dourados iluminados
  R(ctx, '#facc15', ax + 7, ay + 40, 10, 10);
  R(ctx, '#fef08a', ax + 9, ay + 41, 4, 5);
  R(ctx, '#fbbf24', ax + 8, ay + 56, 8, 11);
  haloLuz(ctx, ax + 12, ay + 38, 36, 'rgba(250, 204, 21, 0.14)');

  // Poltrona Presidente em couro conhaque atrás da mesa (mesa = [r.x + 187, r.y + 118])
  const cx = r.x + 187, cy = r.y + 118;
  R(ctx, '#1c1917', cx - 15, cy - 16, 30, 24);
  R(ctx, '#9a3412', cx - 13, cy - 14, 26, 20);
  R(ctx, '#c2410c', cx - 10, cy - 12, 20, 15);
  R(ctx, '#d4a017', cx - 12, cy - 15, 24, 2);

  // Grande Mesa Presidencial Escultural em Mogno com tampo de couro verde-inglês
  const mx = cx - 64, my = cy + 6;
  R(ctx, 'rgba(0,0,0,0.32)', mx + 4, my + 32, 128, 8);
  R(ctx, '#3b1508', mx, my, 128, 34);
  R(ctx, '#692912', mx + 3, my + 3, 122, 28);
  R(ctx, '#d4a017', mx + 2, my + 2, 124, 2);
  // Sub-tampo central em couro verde-inglês com filete dourado
  R(ctx, '#14532d', mx + 18, my + 6, 92, 20);
  R(ctx, '#166534', mx + 20, my + 8, 88, 16);
  // Plaqueta de ouro maciço na frente da mesa
  R(ctx, '#d4a017', cx - 22, my + 27, 44, 6);
  R(ctx, '#fef08a', cx - 19, my + 29, 38, 2);

  // Monitores executivos curvos duplos + conjunto de caneta-tinteiro
  R(ctx, '#0f172a', cx - 36, my + 5, 32, 13);
  R(ctx, '#1e293b', cx - 34, my + 7, 28, 9);
  R(ctx, '#0f172a', cx + 4, my + 5, 32, 13);
  R(ctx, '#1e293b', cx + 6, my + 7, 28, 9);
  R(ctx, '#f8fafc', cx - 7, my + 20, 14, 5); // bloco de despacho assinado
  R(ctx, '#d4a017', cx + 9, my + 21, 3, 4);

  // Abajur Banqueiro Clássico de Latão com cúpula de vidro esmeralda
  R(ctx, '#d4a017', mx + 104, my + 14, 10, 6);
  R(ctx, '#059669', mx + 102, my + 8, 14, 7);
  R(ctx, '#34d399', mx + 104, my + 9, 10, 3);
  haloLuz(ctx, mx + 109, my + 13, 42, 'rgba(253, 224, 71, 0.18)');

  // 2 Poltronas de couro conhaque/mogno para interlocutores (pontoVisita = [r.x + 187, r.y + 184])
  for (const ix of [cx - 38, cx + 16]) {
    R(ctx, 'rgba(0,0,0,0.22)', ix + 1, my + 49, 22, 5);
    R(ctx, '#3b180c', ix, my + 40, 22, 14);
    R(ctx, '#9a3412', ix + 2, my + 42, 18, 10);
    R(ctx, '#c2410c', ix + 4, my + 43, 14, 6);
  }

  // Palmeiras imperiais em cachepôs dourados nos 4 cantos
  desenharPalmeiraCachepoDourado(ctx, r.x + 24, r.y + 52);
  desenharPalmeiraCachepoDourado(ctx, r.x + r.w - 24, r.y + 52);
  desenharPalmeiraCachepoDourado(ctx, r.x + 24, r.y + r.h - 20);
  desenharPalmeiraCachepoDourado(ctx, r.x + r.w - 24, r.y + r.h - 20);
}

// ============================================================================
// 3. PROMPT & ESCOPO (BIBLIOTECA EDITORIAL & ARQUITETURA)
// ============================================================================

function desenharEstacaoPrompt(ctx, cx, cy) {
  const x = cx - 34, y = cy - 22;
  // Poltrona editorial em tecido oliva/conhaque
  R(ctx, '#3f3024', cx - 9, cy + 4, 18, 12);
  R(ctx, '#854d0e', cx - 7, cy + 6, 14, 9);
  // Mesa de madeira carvalho-mel de arquitetura/redação
  R(ctx, 'rgba(0,0,0,0.15)', x + 2, y + 22, 68, 5);
  R(ctx, '#784c27', x, y, 68, 24);
  R(ctx, '#b07d4b', x + 2, y + 2, 64, 18);
  R(ctx, '#c69360', x + 2, y + 2, 64, 3);
  // Monitor editorial + Caderno de escopo aberto com caneta tinteiro
  R(ctx, '#1e293b', cx - 23, y + 3, 24, 12);
  R(ctx, '#293548', cx - 21, y + 5, 20, 8);
  R(ctx, '#fef9ee', cx + 4, y + 6, 16, 11); // caderno Moleskine aberto
  R(ctx, '#cbd5e1', cx + 11, y + 6, 1, 11);
  R(ctx, '#94a3b8', cx + 6, y + 9, 4, 1);
  R(ctx, '#94a3b8', cx + 13, y + 9, 5, 1);
  // Luminária articulada quente de arquiteto em latão
  R(ctx, '#b45309', x + 56, y + 4, 7, 5);
  R(ctx, '#f59e0b', x + 54, y + 7, 6, 4);
  R(ctx, '#fde68a', x + 55, y + 10, 4, 2);
  haloLuz(ctx, x + 56, y + 12, 22, 'rgba(251, 191, 36, 0.14)');
}

function desenharSalaPrompt(ctx, r) {
  // Piso de madeira mel clara
  desenharPisoTabuasMadeira(ctx, r, '#dfc092', '#d5b382', '#cca672', 'rgba(120, 82, 40, 0.24)', 11);
  desenharParedesSetor(ctx, r, {
    borda: '#4a3525', topoEscuro: '#573d28', painel: '#78563a',
    rodape: '#3e2b1c', soleira: '#e8dcc8', batente: '#573d28'
  });

  // Tapete tecido verde-sálvia escuro com borda creme
  const rx = r.x + 50, ry = r.y + 62, rw = r.w - 100, rh = r.h - 96;
  R(ctx, '#f5efe0', rx, ry, rw, rh);
  R(ctx, '#264e3e', rx + 5, ry + 5, rw - 10, rh - 10);
  R(ctx, '#336652', rx + 10, ry + 10, rw - 20, rh - 20);
  ctx.strokeStyle = 'rgba(245, 239, 224, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 13, ry + 13, rw - 26, rh - 26);

  // Estantes de livros do chão ao teto ladeando o quadro de ideação
  desenharEstanteAlta(ctx, r.x + 12, r.y + 6, 98, 30, false);
  desenharEstanteAlta(ctx, r.x + r.w - 110, r.y + 6, 98, 30, false);
  // Estante lateral adicional de biblioteca
  R(ctx, '#4a301d', r.x + r.w - 26, r.y + 56, 16, 86);
  R(ctx, '#6e472b', r.x + r.w - 24, r.y + 60, 12, 78);
  for (let by = r.y + 64; by < r.y + 134; by += 10) {
    R(ctx, '#d97706', r.x + r.w - 23, by, 10, 4);
    R(ctx, '#2563eb', r.x + r.w - 23, by + 5, 10, 3);
  }

  // Quadro de Ideação cheio de Post-its coloridos e Mapa Mental de Fluxos
  const qx = r.x + 120, qy = r.y + 8, qw = 134, qh = 24;
  R(ctx, '#5c3d28', qx, qy, qw, qh);
  R(ctx, '#d6b588', qx + 2, qy + 2, qw - 4, qh - 4); // cortiça editorial
  // Linhas de conexão de mapa mental
  R(ctx, '#475569', qx + 36, qy + 11, 62, 1);
  R(ctx, '#475569', qx + 66, qy + 7, 1, 10);
  // Post-its coloridos
  const postits = [
    ['#fde047', 8, 5], ['#fb7185', 20, 6], ['#38bdf8', 32, 9],
    ['#4ade80', 60, 5], ['#fde047', 60, 14], ['#c084fc', 92, 8],
    ['#fb923c', 106, 5], ['#fde047', 108, 14], ['#38bdf8', 120, 9]
  ];
  for (const [cor, dx, dy] of postits) R(ctx, cor, qx + dx, qy + dy, 8, 6);

  // Canto de Leitura: Poltrona aconchegante + mesinha lateral redonda + luminária de piso
  const px = r.x + 22, py = r.y + 214;
  R(ctx, 'rgba(0,0,0,0.18)', px - 8, py + 12, 26, 5);
  R(ctx, '#7c2d12', px - 8, py - 4, 24, 18);
  R(ctx, '#b45309', px - 5, py - 2, 18, 13);
  // Mesinha lateral com livro aberto
  R(ctx, '#5c3a21', px + 20, py + 3, 14, 12);
  R(ctx, '#f8fafc', px + 22, py + 5, 9, 6);
  haloLuz(ctx, px + 8, py, 44, 'rgba(251, 191, 36, 0.14)');

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharEstacaoPrompt(ctx, r.x + s.dx, r.y + s.dy);
  }
  desenharPlantaEscultural(ctx, r.x + r.w - 22, r.y + r.h - 20);
}

// ============================================================================
// 4. ENGENHARIA - CORE (FUNDIÇÃO DE SOFTWARE)
// ============================================================================

function desenharEstacaoCore(ctx, cx, cy) {
  const x = cx - 34, y = cy - 22;
  // Cadeira ergonômica carbono/grafite
  R(ctx, '#1e293b', cx - 9, cy + 4, 18, 13);
  R(ctx, '#334155', cx - 7, cy + 6, 14, 9);
  // Mesa em carvalho escuro/carbono
  R(ctx, 'rgba(0,0,0,0.18)', x + 2, y + 22, 68, 5);
  R(ctx, '#1e2430', x, y, 68, 24);
  R(ctx, '#3b2d23', x + 2, y + 2, 64, 18);
  R(ctx, '#4f3d30', x + 2, y + 2, 64, 3);
  // Monitores ultrawide duplos curvos
  R(ctx, '#0f172a', cx - 25, y + 2, 23, 12);
  R(ctx, '#1e293b', cx - 23, y + 4, 19, 8);
  R(ctx, '#0f172a', cx + 1, y + 2, 23, 12);
  R(ctx, '#1e293b', cx + 3, y + 4, 19, 8);
  // Teclado mecânico dividido
  R(ctx, '#0f172a', cx - 8, y + 15, 16, 4);
  R(ctx, '#38bdf8', cx - 7, y + 16, 14, 1);
  // Gabinete Workstation com lateral de vidro temperado à direita
  R(ctx, '#0f172a', x + 57, y + 5, 9, 16);
  R(ctx, '#1e3a8a', x + 59, y + 7, 5, 10);
  R(ctx, '#38bdf8', x + 60, y + 9, 3, 4);
}

function desenharSalaCore(ctx, r) {
  desenharPisoTecnicoGrafite(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#27303f', topoEscuro: '#334155', painel: '#475569',
    rodape: '#1e293b', soleira: '#cbd5e1', batente: '#334155'
  });

  // Tapete índigo-ardósia com linhas geométricas sutis de arquitetura
  const rx = r.x + 48, ry = r.y + 62, rw = r.w - 96, rh = r.h - 94;
  R(ctx, '#1e293b', rx, ry, rw, rh);
  R(ctx, '#283750', rx + 5, ry + 5, rw - 10, rh - 10);
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 11, ry + 11, rw - 22, rh - 22);
  R(ctx, 'rgba(96, 165, 250, 0.16)', rx + 12, ry + (rh >> 1), rw - 24, 1);
  R(ctx, 'rgba(96, 165, 250, 0.16)', rx + (rw >> 1), ry + 12, 1, rh - 24);

  // Rack compacto de build local à esquerda
  const kx = r.x + 16, ky = r.y + 10;
  R(ctx, '#0f172a', kx, ky, 34, 38);
  R(ctx, '#1e293b', kx + 3, ky + 3, 28, 32);
  for (let sy = ky + 6; sy < ky + 32; sy += 6) {
    R(ctx, '#090d16', kx + 5, sy, 24, 4);
    R(ctx, '#34d399', kx + 7, sy + 1, 3, 2);
    R(ctx, '#38bdf8', kx + 12, sy + 1, 2, 2);
  }

  // Grande Quadro Branco de Arquitetura de Sistemas (caixas e setas de microsserviços)
  const qx = r.x + 88, qy = r.y + 8, qw = 198, qh = 23;
  R(ctx, '#334155', qx, qy, qw, qh);
  R(ctx, '#f8fafc', qx + 2, qy + 2, qw - 4, qh - 4);
  // Nós e setas do diagrama distribuído
  R(ctx, '#2563eb', qx + 12, qy + 6, 26, 10);
  R(ctx, '#64748b', qx + 40, qy + 10, 18, 2);
  R(ctx, '#0f766e', qx + 60, qy + 5, 30, 12);
  R(ctx, '#64748b', qx + 92, qy + 8, 18, 2);
  R(ctx, '#64748b', qx + 92, qy + 14, 18, 2);
  R(ctx, '#7c3aed', qx + 112, qy + 4, 28, 7);
  R(ctx, '#d97706', qx + 112, qy + 13, 28, 6);
  R(ctx, '#e11d48', qx + 154, qy + 6, 30, 11);

  // Estação auxiliar de café dos engenheiros à direita
  const cfX = r.x + r.w - 58, cfY = r.y + 16;
  R(ctx, '#334155', cfX, cfY + 8, 42, 20);
  R(ctx, '#475569', cfX + 2, cfY + 10, 38, 8);
  R(ctx, '#0f172a', cfX + 6, cfY + 1, 14, 13); // cafeteira batch brew
  R(ctx, '#ef4444', cfX + 9, cfY + 4, 3, 2);
  R(ctx, '#f8fafc', cfX + 25, cfY + 6, 5, 5);
  R(ctx, '#f8fafc', cfX + 32, cfY + 6, 5, 5);

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharEstacaoCore(ctx, r.x + s.dx, r.y + s.dy);
  }
  desenharPlantaEscultural(ctx, r.x + 22, r.y + r.h - 20, true);
  desenharPlantaEscultural(ctx, r.x + r.w - 22, r.y + r.h - 20, true);
}

// ============================================================================
// 5. PRODUTO - INTERFACE & UI (ATELIER DE DESIGN)
// ============================================================================

function desenharEstacaoFrontend(ctx, cx, cy) {
  const x = cx - 34, y = cy - 22;
  // Cadeira design escandinavo terracota/creme
  R(ctx, '#9a3412', cx - 9, cy + 4, 18, 12);
  R(ctx, '#c2410c', cx - 7, cy + 6, 14, 8);
  // Mesa branca com borda em bétula clara
  R(ctx, 'rgba(0,0,0,0.12)', x + 2, y + 22, 68, 5);
  R(ctx, '#d6c7b2', x, y, 68, 24);
  R(ctx, '#f8fafc', x + 2, y + 2, 64, 18);
  // Monitor vertical de UI (portrait) à esquerda + Monitor 5K central
  R(ctx, '#1e293b', cx - 25, y - 3, 13, 17);
  R(ctx, '#334155', cx - 23, y - 1, 9, 13);
  R(ctx, '#1e293b', cx - 10, y + 1, 21, 12);
  R(ctx, '#334155', cx - 8, y + 3, 17, 8);
  // Tablet digital Wacom inclinado com caneta stylus
  R(ctx, '#0f172a', cx + 13, y + 7, 16, 11);
  R(ctx, '#38bdf8', cx + 15, y + 9, 12, 7);
  R(ctx, '#f8fafc', cx + 29, y + 10, 2, 7); // stylus
}

function desenharSalaFrontend(ctx, r) {
  // Piso nórdico em bétula clara (tábuas horizontais suaves)
  desenharPisoTabuasMadeira(ctx, r, '#efeae0', '#e7dfd2', '#f4f0e8', 'rgba(168, 154, 134, 0.24)', 10);
  desenharParedesSetor(ctx, r, {
    borda: '#475569', topoEscuro: '#cbd5e1', painel: '#f8fafc',
    rodape: '#d6c7b2', soleira: '#efeae0', batente: '#64748b'
  });

  // Tapete Bauhaus assimétrico em terracota, ocre, marfim e carvão
  const rx = r.x + 48, ry = r.y + 62, rw = r.w - 96, rh = r.h - 94;
  R(ctx, '#f5efe4', rx, ry, rw, rh);
  R(ctx, '#9a3412', rx + 8, ry + 8, 126, rh - 16);
  R(ctx, '#d97706', rx + 134, ry + 8, rw - 142, 74);
  R(ctx, '#c2410c', rx + 152, ry + 82, rw - 160, rh - 90);
  R(ctx, '#1e293b', rx + 116, ry + 58, 36, 44);
  ctx.fillStyle = '#f5efe4';
  ctx.beginPath(); ctx.arc(rx + 84, ry + 86, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d97706';
  ctx.beginPath(); ctx.arc(rx + 84, ry + 86, 14, 0, Math.PI * 2); ctx.fill();

  // Parede com Mural de Amostras de Cores (Pantone Swatches) + Pôsteres Emoldurados
  const px = r.x + 18, py = r.y + 8;
  R(ctx, '#e2e8f0', px, py, 96, 20);
  const swatches = ['#9a3412', '#ea580c', '#f59e0b', '#10b981', '#0ea5e9', '#6366f1', '#ec4899', '#1e293b'];
  for (let i = 0; i < swatches.length; i++) {
    R(ctx, '#ffffff', px + 4 + i * 11, py + 3, 9, 14);
    R(ctx, swatches[i], px + 5 + i * 11, py + 4, 7, 9);
  }
  // Pôsteres tipográficos/geométricos emoldurados
  for (const [fx, corArte] of [[r.x + 242, '#c2410c'], [r.x + 282, '#1d4ed8'], [r.x + 322, '#0f172a']]) {
    R(ctx, '#1e293b', fx, r.y + 7, 28, 20);
    R(ctx, '#fafaf9', fx + 2, r.y + 9, 24, 16);
    R(ctx, corArte, fx + 6, r.y + 12, 12, 10);
    R(ctx, '#eab308', fx + 14, r.y + 15, 6, 6);
  }

  // Cavalete de madeira com protótipo de interface à esquerda
  const ex = r.x + 16, ey = r.y + 86;
  R(ctx, '#92400e', ex + 3, ey + 24, 3, 18);
  R(ctx, '#92400e', ex + 18, ey + 24, 3, 18);
  R(ctx, '#b45309', ex, ey, 24, 28);
  R(ctx, '#ffffff', ex + 2, ey + 2, 20, 23);
  R(ctx, '#0ea5e9', ex + 4, ey + 4, 16, 5);
  R(ctx, '#f97316', ex + 4, ey + 11, 7, 10);
  R(ctx, '#cbd5e1', ex + 13, ey + 11, 7, 10);

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharEstacaoFrontend(ctx, r.x + s.dx, r.y + s.dy);
  }

  // Costela-de-Adão (Monstera) frondosa em vaso cerâmico
  desenharMonstera(ctx, r.x + r.w - 24, r.y + r.h - 22);
  desenharMonstera(ctx, r.x + 24, r.y + r.h - 22);
}

// ============================================================================
// 6. LOUNGE & DORMITÓRIO (SANTUÁRIO DE DESCANSO)
// ============================================================================

function desenharLoungeDormitorio(ctx, r) {
  // Piso em nogueira aconchegante
  desenharPisoTabuasMadeira(ctx, r, '#784e33', '#6d452c', '#84573a', 'rgba(42, 24, 12, 0.35)', 12);
  desenharParedesSetor(ctx, r, {
    borda: '#3d281a', topoEscuro: '#3b2416', painel: '#69442c',
    rodape: '#2c1b10', soleira: '#84573a', batente: '#4a2f1d', ripado: true
  });

  // Tapete macio sob a ala das 6 cabines de descanso à esquerda
  R(ctx, '#1e293b', r.x + 12, r.y + 44, 148, 206);
  R(ctx, '#283548', r.x + 16, r.y + 48, 140, 198);

  // 6 Cabines/Camas de descanso com divisórias acústicas ripadas, roupa azul-petróleo/linho e luzinha suave
  for (const c of SLOTS_CAMA) {
    const bx = c.x - 25, by = c.y - 18;
    // Divisória acústica superior/cabeceira em madeira ripada
    R(ctx, '#3b2314', bx - 2, by - 4, 56, 4);
    for (let rx0 = bx; rx0 < bx + 52; rx0 += 4) R(ctx, '#8c5a38', rx0, by - 4, 2, 3);
    R(ctx, '#3b2314', bx - 2, by - 4, 4, 36);

    // Colchão de linho natural + edredom azul-petróleo
    R(ctx, 'rgba(0,0,0,0.28)', bx + 2, by + 28, 52, 5);
    R(ctx, '#4a2f1d', bx, by, 52, 29);
    R(ctx, '#f1f5f9', bx + 3, by + 3, 16, 23); // lençol/travesseiro de linho
    R(ctx, '#ffffff', bx + 4, by + 5, 11, 19);
    R(ctx, '#155e75', bx + 18, by + 3, 31, 23); // edredom azul-petróleo
    R(ctx, '#0e7490', bx + 22, by + 3, 25, 23);
    R(ctx, '#cbd5e1', bx + 18, by + 3, 5, 23); // dobra de linho

    // Luzinha de cabeceira âmbar suave
    R(ctx, '#fde68a', bx + 1, by - 2, 3, 3);
    haloLuz(ctx, bx + 3, by, 20, 'rgba(251, 191, 36, 0.16)');
  }

  // Área de Descompressão à Direita: Fliperama Retrô + Estante com Vitrola
  const arcX = r.x + 178, arcY = r.y + 10;
  R(ctx, 'rgba(0,0,0,0.28)', arcX + 2, arcY + 38, 28, 5);
  R(ctx, '#1e1b4b', arcX, arcY, 26, 40);
  R(ctx, '#ec4899', arcX + 2, arcY + 2, 22, 5); // marquee neon retrô
  R(ctx, '#090d16', arcX + 3, arcY + 8, 20, 14); // tela CRT
  R(ctx, '#38bdf8', arcX + 6, arcY + 11, 14, 8);
  R(ctx, '#312e81', arcX + 2, arcY + 23, 22, 5); // painel joystick
  R(ctx, '#ef4444', arcX + 6, arcY + 24, 3, 2);
  R(ctx, '#facc15', arcX + 15, arcY + 24, 3, 2);

  // Aparador de vinis e Vitrola Clássica
  const vx = r.x + 212, vy = r.y + 14;
  R(ctx, '#3b2314', vx, vy, 50, 32);
  R(ctx, '#5c3822', vx + 2, vy + 2, 46, 28);
  R(ctx, '#1e293b', vx + 5, vy + 4, 18, 13); // base da vitrola
  R(ctx, '#090d16', vx + 7, vy + 5, 11, 11); // disco LP
  R(ctx, '#ef4444', vx + 11, vy + 9, 3, 3); // selo central do vinil
  R(ctx, '#cbd5e1', vx + 19, vy + 6, 2, 8); // braço da agulha
  // Coleção de capas de LPs coloridas na prateleira inferior
  for (let lx = vx + 6, i = 0; lx < vx + 44; lx += 4, i++) {
    R(ctx, ['#f59e0b', '#38bdf8', '#f43f5e', '#a855f7', '#eab308'][i % 5], lx, vy + 20, 3, 8);
  }

  // Mesa de Sinuca em Feltro Azul-Safira com caçapas de latão e tacos
  const sx = r.x + 178, sy = r.y + 66;
  R(ctx, 'rgba(0,0,0,0.28)', sx + 4, sy + 6, 76, 108);
  R(ctx, '#4a2511', sx, sy, 76, 108); // borda de mogno
  R(ctx, '#d4a017', sx + 2, sy + 2, 5, 5); // caçapas de latão
  R(ctx, '#d4a017', sx + 69, sy + 2, 5, 5);
  R(ctx, '#d4a017', sx + 2, sy + 52, 4, 5);
  R(ctx, '#d4a017', sx + 70, sy + 52, 4, 5);
  R(ctx, '#d4a017', sx + 2, sy + 101, 5, 5);
  R(ctx, '#d4a017', sx + 69, sy + 101, 5, 5);
  R(ctx, '#1e40af', sx + 6, sy + 6, 64, 96); // feltro azul-safira escuro
  R(ctx, '#2563eb', sx + 9, sy + 9, 58, 90); // feltro azul-safira vivo
  // Bolas e tacos apoiados
  R(ctx, '#ffffff', sx + 36, sy + 30, 4, 4);
  R(ctx, '#facc15', sx + 31, sy + 68, 4, 4);
  R(ctx, '#ef4444', sx + 38, sy + 72, 4, 4);
  R(ctx, '#111827', sx + 35, sy + 64, 4, 4);
  R(ctx, '#d97706', sx + 60, sy + 16, 2, 72); // taco 1
  R(ctx, '#fde68a', sx + 60, sy + 16, 2, 6);
  R(ctx, '#b45309', sx + 81, sy + 22, 2, 68); // suporte de taco lateral

  // Sofá em L aconchegante no canto inferior direito
  const lfx = r.x + 174, lfy = r.y + 194;
  R(ctx, 'rgba(0,0,0,0.24)', lfx + 2, lfy + 4, 88, 52);
  R(ctx, '#334155', lfx, lfy + 28, 86, 26);
  R(ctx, '#334155', lfx + 62, lfy, 24, 54);
  R(ctx, '#475569', lfx + 3, lfy + 31, 78, 18);
  R(ctx, '#475569', lfx + 65, lfy + 4, 17, 44);
  R(ctx, '#d97706', lfx + 8, lfy + 33, 12, 10); // almofada mostarda
  R(ctx, '#0ea5e9', lfx + 67, lfy + 34, 12, 10);

  haloLuz(ctx, r.x + 215, r.y + 120, 80, 'rgba(251, 191, 36, 0.10)');
}

// ============================================================================
// 7. QUALIDADE & VERIFICAÇÃO (LABORATÓRIO DE PRECISÃO)
// ============================================================================

function desenharEstacaoQA(ctx, cx, cy) {
  const x = cx - 34, y = cy - 22;
  R(ctx, '#0f766e', cx - 9, cy + 4, 18, 12);
  R(ctx, '#14b8a6', cx - 7, cy + 6, 14, 8);
  // Bancada branca de laboratório com perfil de alumínio
  R(ctx, 'rgba(0,0,0,0.12)', x + 2, y + 22, 68, 5);
  R(ctx, '#94a3b8', x, y, 68, 24);
  R(ctx, '#f8fafc', x + 2, y + 2, 64, 18);
  // Monitores duplos de verificação
  R(ctx, '#1e293b', cx - 23, y + 3, 20, 11);
  R(ctx, '#0f172a', cx - 21, y + 5, 16, 7);
  R(ctx, '#1e293b', cx + 2, y + 3, 20, 11);
  R(ctx, '#0f172a', cx + 4, y + 5, 16, 7);
  // Lupa articulada de precisão com anel de LED branco + celular em dock
  R(ctx, '#64748b', x + 6, y + 5, 3, 10);
  R(ctx, '#e2e8f0', x + 4, y + 3, 8, 6);
  R(ctx, '#bae6fd', x + 5, y + 4, 6, 4);
  R(ctx, '#0f172a', x + 56, y + 10, 6, 9);
  R(ctx, '#34d399', x + 57, y + 11, 4, 6);
}

function desenharSalaQA(ctx, r) {
  desenharPisoLaboratorioQA(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#334155', topoEscuro: '#94a3b8', painel: '#e2e8f0',
    rodape: '#0f766e', soleira: '#eff5fa', batente: '#475569'
  });

  // Tapete antiestático verde-esmeralda profundo
  const rx = r.x + 54, ry = r.y + 62, rw = r.w - 104, rh = r.h - 92;
  R(ctx, '#115e59', rx, ry, rw, rh);
  R(ctx, '#0f766e', rx + 5, ry + 5, rw - 10, rh - 10);
  ctx.strokeStyle = 'rgba(153, 246, 228, 0.40)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 10, ry + 10, rw - 20, rh - 20);

  // Painel de parede "CI / TEST MATRIX" (ala superior esquerda, livre da porta central!)
  const mx = r.x + 14, my = r.y + 6, mw = 134, mh = 23;
  R(ctx, '#0f172a', mx, my, mw, mh);
  R(ctx, '#1e293b', mx + 2, my + 2, mw - 4, mh - 4);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 10; col++) {
      const ambar = (row === 1 && col === 7) || (row === 0 && col === 4);
      R(ctx, ambar ? '#f59e0b' : '#10b981', mx + 6 + col * 12, my + 5 + row * 7, 9, 5);
    }
  }

  // Quadro de Triagem de Bugs (ala superior direita)
  const bx = r.x + 226, by = r.y + 6, bw = 132, bh = 23;
  R(ctx, '#334155', bx, by, bw, bh);
  R(ctx, '#f8fafc', bx + 2, by + 2, bw - 4, bh - 4);
  R(ctx, '#ef4444', bx + 6, by + 4, 36, 3);
  R(ctx, '#f59e0b', bx + 48, by + 4, 36, 3);
  R(ctx, '#10b981', bx + 90, by + 4, 36, 3);
  for (let k = 0; k < 3; k++) {
    R(ctx, '#fecaca', bx + 8 + k * 11, by + 10, 9, 6);
    R(ctx, '#fde68a', bx + 50 + k * 11, by + 10, 9, 6);
    R(ctx, '#bbf7d0', bx + 92 + k * 11, by + 10, 9, 6);
  }

  // Bancada lateral de dispositivos de teste (celulares, tablets e notebooks alinhados)
  const dx = r.x + 10, dy = r.y + 58;
  R(ctx, 'rgba(0,0,0,0.14)', dx + 2, dy + 4, 28, 152);
  R(ctx, '#94a3b8', dx, dy, 26, 150);
  R(ctx, '#f8fafc', dx + 2, dy + 2, 22, 146);
  // Fileira de smartphones, tablets e notebooks em docks USB
  for (let py = dy + 10, idx = 0; py < dy + 138; py += 22, idx++) {
    if (idx % 3 === 0) {
      // Notebook aberto de teste
      R(ctx, '#1e293b', dx + 5, py, 16, 12);
      R(ctx, '#38bdf8', dx + 7, py + 2, 12, 7);
    } else if (idx % 3 === 1) {
      // Tablet em suporte
      R(ctx, '#0f172a', dx + 6, py, 14, 10);
      R(ctx, '#34d399', dx + 8, py + 2, 10, 6);
    } else {
      // Par de celulares alinhados
      R(ctx, '#0f172a', dx + 5, py + 1, 6, 10);
      R(ctx, '#38bdf8', dx + 6, py + 2, 4, 7);
      R(ctx, '#0f172a', dx + 14, py + 1, 6, 10);
      R(ctx, '#f59e0b', dx + 15, py + 2, 4, 7);
    }
  }

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharEstacaoQA(ctx, r.x + s.dx, r.y + s.dy);
  }
  desenharPlantaEscultural(ctx, r.x + r.w - 22, r.y + r.h - 20);
}

// ============================================================================
// 8. ARQUITETURA & DADOS (SALA DE COMANDO DE DADOS)
// ============================================================================

function desenharEstacaoDados(ctx, cx, cy) {
  const x = cx - 34, y = cy - 22;
  R(ctx, '#1e3a8a', cx - 9, cy + 4, 18, 12);
  R(ctx, '#2563eb', cx - 7, cy + 6, 14, 8);
  R(ctx, 'rgba(0,0,0,0.26)', x + 2, y + 22, 68, 5);
  R(ctx, '#1e293b', x, y, 68, 24);
  R(ctx, '#334155', x + 2, y + 2, 64, 18);
  R(ctx, '#3b82f6', x + 2, y + 19, 64, 1);
  // Monitores duplos de telemetria SQL/Grafos
  R(ctx, '#090d16', cx - 23, y + 2, 21, 12);
  R(ctx, '#172554', cx - 21, y + 4, 17, 8);
  R(ctx, '#090d16', cx + 2, y + 2, 21, 12);
  R(ctx, '#172554', cx + 4, y + 4, 17, 8);
  R(ctx, '#0f172a', cx - 7, y + 15, 14, 3);
}

function desenharSalaDados(ctx, r) {
  desenharPisoPerfuradoDados(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#1e293b', topoEscuro: '#0f172a', painel: '#1e293b',
    rodape: '#1d4ed8', soleira: '#384152', batente: '#1e3a8a'
  });

  // Tapete azul-cobalto profundo
  const rx = r.x + 48, ry = r.y + 64, rw = r.w - 96, rh = r.h - 94;
  R(ctx, '#1e3a8a', rx, ry, rw, rh);
  R(ctx, '#1d4ed8', rx + 6, ry + 6, rw - 12, rh - 12);
  R(ctx, '#1e3a8a', rx + 10, ry + 10, rw - 20, rh - 20);
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 14, ry + 14, rw - 28, rh - 28);

  // 2 Racks de Banco de Dados com portas de vidro fumê na ala superior esquerda
  for (const rkX of [r.x + 18, r.x + 84]) {
    const rkY = r.y + 6;
    R(ctx, 'rgba(0,0,0,0.35)', rkX + 2, rkY + 42, 54, 5);
    R(ctx, '#090d16', rkX, rkY, 54, 42);
    // Lâminas de servidor internas
    for (let sy = rkY + 5; sy < rkY + 37; sy += 6) {
      R(ctx, '#1e293b', rkX + 5, sy, 44, 4);
      R(ctx, '#38bdf8', rkX + 8, sy + 1, 4, 2);
      R(ctx, '#34d399', rkX + 42, sy + 1, 3, 2);
    }
    // Porta de vidro fumê translúcida com reflexo diagonal
    R(ctx, 'rgba(30, 58, 138, 0.28)', rkX + 3, rkY + 3, 48, 36);
    R(ctx, 'rgba(186, 230, 253, 0.22)', rkX + 6, rkY + 4, 8, 34);
  }

  // Telão de Topologia de Grafos e Tabelas ER na ala superior direita
  const tx = r.x + 224, ty = r.y + 6, tw = 136, th = 25;
  R(ctx, '#090d16', tx, ty, tw, th);
  R(ctx, '#0f172a', tx + 2, ty + 2, tw - 4, th - 4);
  // Linhas de chaves estrangeiras e arestas de grafos
  R(ctx, '#38bdf8', tx + 24, ty + 10, 44, 1);
  R(ctx, '#38bdf8', tx + 46, ty + 10, 1, 9);
  R(ctx, '#60a5fa', tx + 68, ty + 14, 38, 1);
  // Tabelas ER e nós de cluster
  R(ctx, '#2563eb', tx + 8, ty + 6, 20, 10);
  R(ctx, '#93c5fd', tx + 8, ty + 6, 20, 3);
  R(ctx, '#0ea5e9', tx + 58, ty + 6, 22, 10);
  R(ctx, '#bae6fd', tx + 58, ty + 6, 22, 3);
  R(ctx, '#34d399', tx + 38, ty + 16, 18, 6);
  R(ctx, '#8b5cf6', tx + 104, ty + 8, 22, 12);

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharEstacaoDados(ctx, r.x + s.dx, r.y + s.dy);
  }

  haloLuz(ctx, r.x + 78, r.y + 30, 65, 'rgba(56, 189, 248, 0.14)');
  desenharPlantaEscultural(ctx, r.x + 20, r.y + r.h - 20, true);
  desenharPlantaEscultural(ctx, r.x + r.w - 20, r.y + r.h - 20, true);
}

// ============================================================================
// 9. INTEGRAÇÃO & RELEASES (PONTE DE LANÇAMENTO)
// ============================================================================

function desenharEstacaoEntrega(ctx, cx, cy) {
  const x = cx - 34, y = cy - 22;
  R(ctx, '#4a1d35', cx - 9, cy + 4, 18, 12);
  R(ctx, '#701a45', cx - 7, cy + 6, 14, 8);
  R(ctx, 'rgba(0,0,0,0.16)', x + 2, y + 22, 68, 5);
  R(ctx, '#5c3a24', x, y, 68, 24);
  R(ctx, '#85583a', x + 2, y + 2, 64, 18);
  R(ctx, '#d4a017', x + 2, y + 19, 64, 1);
  R(ctx, '#1e293b', cx - 22, y + 3, 20, 11);
  R(ctx, '#2b3548', cx - 20, y + 5, 16, 7);
  R(ctx, '#1e293b', cx + 2, y + 3, 20, 11);
  R(ctx, '#2b3548', cx + 4, y + 5, 16, 7);
  // Deck de deploy com botão verde iluminado
  R(ctx, '#0f172a', x + 55, y + 11, 8, 6);
  R(ctx, '#22c55e', x + 57, y + 12, 4, 4);
}

function desenharSalaEntrega(ctx, r) {
  desenharPisoPedraQuente(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#4a353b', topoEscuro: '#4c2638', painel: '#6e3f52',
    rodape: '#581c87', soleira: '#e8e0d3', batente: '#581c87'
  });

  // Tapete ameixa/vinho nobre com borda champagne/ouro-rosé
  const rx = r.x + 48, ry = r.y + 62, rw = r.w - 96, rh = r.h - 92;
  R(ctx, '#581c87', rx, ry, rw, rh);
  R(ctx, '#e7c8a0', rx + 4, ry + 4, rw - 8, rh - 8);
  R(ctx, '#701a45', rx + 7, ry + 7, rw - 14, rh - 14);
  ctx.strokeStyle = 'rgba(245, 208, 254, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 12, ry + 12, rw - 24, rh - 24);

  // Painel de parede de Pipeline de Release (BUILD → STAGE → PROD) na ala superior esquerda
  const px = r.x + 14, py = r.y + 6, pw = 136, ph = 24;
  R(ctx, '#1e1b2e', px, py, pw, ph);
  R(ctx, '#0f172a', px + 2, py + 2, pw - 4, ph - 4);
  // Estágios conectados: BUILD -> STAGE -> PROD
  R(ctx, '#64748b', px + 36, py + 11, 64, 2);
  R(ctx, '#2563eb', px + 8, py + 6, 30, 12);   // BUILD
  R(ctx, '#93c5fd', px + 12, py + 10, 22, 3);
  R(ctx, '#d97706', px + 53, py + 6, 30, 12);  // STAGE
  R(ctx, '#fde68a', px + 57, py + 10, 22, 3);
  R(ctx, '#059669', px + 98, py + 6, 30, 12);  // PROD
  R(ctx, '#6ee7b7', px + 102, py + 10, 22, 3);

  // Quadro de Changelogs & Tags de Versão na ala superior direita
  const cx0 = r.x + 224, cy0 = r.y + 6, cw = 134, ch = 24;
  R(ctx, '#3b2532', cx0, cy0, cw, ch);
  R(ctx, '#faf8f5', cx0 + 2, cy0 + 2, cw - 4, ch - 4);
  R(ctx, '#701a45', cx0 + 6, cy0 + 5, 28, 5);
  R(ctx, '#10b981', cx0 + 38, cy0 + 6, 12, 3);
  R(ctx, '#64748b', cx0 + 6, cy0 + 13, 86, 2);
  R(ctx, '#64748b', cx0 + 6, cy0 + 17, 68, 2);
  R(ctx, '#eab308', cx0 + 104, cy0 + 6, 22, 13);

  // Pedestal Cerimonial com Sino Dourado de Deploy Bem-Sucedido!
  const bx = r.x + 184, by = r.y + 224;
  R(ctx, 'rgba(0,0,0,0.22)', bx - 9, by + 18, 20, 5);
  R(ctx, '#4a2c18', bx - 8, by + 4, 16, 16); // coluna de nogueira/mármore
  R(ctx, '#f8fafc', bx - 9, by + 2, 18, 4);
  R(ctx, '#b45309', bx - 5, by - 11, 10, 3); // suporte do sino
  R(ctx, '#facc15', bx - 6, by - 8, 12, 9);  // sino dourado
  R(ctx, '#fef08a', bx - 3, by - 7, 4, 6);
  R(ctx, '#d97706', bx - 8, by - 1, 16, 3);  // borda do sino
  haloLuz(ctx, bx, by - 4, 28, 'rgba(250, 204, 21, 0.18)');

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharEstacaoEntrega(ctx, r.x + s.dx, r.y + s.dy);
  }
  desenharPlantaEscultural(ctx, r.x + 22, r.y + r.h - 20);
  desenharPlantaEscultural(ctx, r.x + r.w - 22, r.y + r.h - 20);
}

// ============================================================================
// 10. INFRA & SEGURANÇA (CENTRO NOC / SOC)
// ============================================================================

function desenharConsoleNOC(ctx, cx, cy) {
  const x = cx - 35, y = cy - 22;
  R(ctx, '#111827', cx - 9, cy + 4, 18, 13);
  R(ctx, '#d97706', cx - 7, cy + 5, 14, 2);
  R(ctx, '#1f2937', cx - 7, cy + 7, 14, 8);
  // Console tático blindado com 3 telas anguladas
  R(ctx, 'rgba(0,0,0,0.32)', x + 2, y + 22, 70, 5);
  R(ctx, '#111827', x, y, 70, 24);
  R(ctx, '#1f2937', x + 2, y + 2, 66, 18);
  R(ctx, '#d97706', x + 2, y + 19, 66, 1);
  // 3 monitores SOC (esquerda, centro, direita)
  R(ctx, '#090d16', cx - 28, y + 3, 16, 10);
  R(ctx, '#172033', cx - 26, y + 5, 12, 6);
  R(ctx, '#090d16', cx - 10, y + 2, 20, 11);
  R(ctx, '#172033', cx - 8, y + 4, 16, 7);
  R(ctx, '#090d16', cx + 12, y + 3, 16, 10);
  R(ctx, '#172033', cx + 14, y + 5, 12, 6);
}

function desenharSalaDevops(ctx, r) {
  desenharPisoNOC(ctx, r);
  desenharParedesSetor(ctx, r, {
    borda: '#111827', topoEscuro: '#0f141d', painel: '#1e2533',
    rodape: '#d97706', soleira: '#2f3744', batente: '#1f2937'
  });

  // Tapete carbono com friso âmbar-tático
  const rx = r.x + 48, ry = r.y + 62, rw = r.w - 96, rh = r.h - 92;
  R(ctx, '#d97706', rx, ry, rw, rh);
  R(ctx, '#181c24', rx + 3, ry + 3, rw - 6, rh - 6);
  ctx.strokeStyle = 'rgba(217, 119, 6, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 9, ry + 9, rw - 18, rh - 18);

  // Mural NOC Triplo na parede superior:
  // Painel 1 (Latência/Tráfego) + Painel 2 (Mapa Global de Rede) na ala superior esquerda
  const n1x = r.x + 12, ny = r.y + 6;
  R(ctx, '#090d16', n1x, ny, 66, 24);
  R(ctx, '#111827', n1x + 2, ny + 2, 62, 20);
  R(ctx, '#22c55e', n1x + 6, ny + 14, 54, 2);
  R(ctx, '#38bdf8', n1x + 6, ny + 9, 42, 2);

  const n2x = r.x + 82;
  R(ctx, '#090d16', n2x, ny, 68, 24);
  R(ctx, '#0f172a', n2x + 2, ny + 2, 64, 20);
  R(ctx, '#1e3a8a', n2x + 8, ny + 6, 22, 10);
  R(ctx, '#1e3a8a', n2x + 36, ny + 7, 24, 11);
  R(ctx, '#f59e0b', n2x + 16, ny + 10, 30, 1);
  R(ctx, '#34d399', n2x + 15, ny + 9, 3, 3);
  R(ctx, '#ef4444', n2x + 46, ny + 10, 3, 3);

  // Painel 3 (Radar SOC / Firewall) na ala superior direita
  const n3x = r.x + 224;
  R(ctx, '#090d16', n3x, ny, 80, 24);
  R(ctx, '#111827', n3x + 2, ny + 2, 76, 20);
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(n3x + 20, ny + 12, 7, 0, Math.PI * 2); ctx.stroke();
  R(ctx, '#f59e0b', n3x + 36, ny + 6, 36, 3);
  R(ctx, '#10b981', n3x + 36, ny + 12, 30, 3);
  R(ctx, '#38bdf8', n3x + 36, ny + 17, 24, 2);

  // Cofre / Armário Blindado de Chaves Criptográficas (HSM Vault) à direita do mural NOC
  const vx = r.x + 312, vy = r.y + 6;
  R(ctx, 'rgba(0,0,0,0.4)', vx + 2, vy + 40, 46, 5);
  R(ctx, '#374151', vx, vy, 46, 40);
  R(ctx, '#4b5563', vx + 3, vy + 3, 40, 34);
  R(ctx, '#1f2937', vx + 6, vy + 6, 34, 28);
  // Volante de aço de 4 pontas + painel biométrico
  R(ctx, '#cbd5e1', vx + 15, vy + 15, 10, 10);
  R(ctx, '#94a3b8', vx + 19, vy + 12, 2, 16);
  R(ctx, '#94a3b8', vx + 12, vy + 19, 16, 2);
  R(ctx, '#090d16', vx + 30, vy + 12, 6, 9);
  R(ctx, '#10b981', vx + 32, vy + 14, 2, 2);

  // Racks de Firewall nas laterais
  for (const fy of [r.y + 72, r.y + 126]) {
    R(ctx, '#090d16', r.x + 12, fy, 24, 42);
    R(ctx, '#1f2937', r.x + 14, fy + 3, 20, 36);
    for (let ly = fy + 7; ly < fy + 35; ly += 7) {
      R(ctx, '#111827', r.x + 16, ly, 16, 4);
      R(ctx, '#f59e0b', r.x + 18, ly + 1, 3, 2);
      R(ctx, '#22c55e', r.x + 27, ly + 1, 3, 2);
    }
  }

  for (let i = 0; i < 4; i++) {
    const s = SLOTS_MESA[i];
    desenharConsoleNOC(ctx, r.x + s.dx, r.y + s.dy);
  }
  haloLuz(ctx, r.x + 115, r.y + 28, 60, 'rgba(56, 189, 248, 0.10)');
  haloLuz(ctx, r.x + 264, r.y + 28, 55, 'rgba(245, 158, 11, 0.10)');
}

// ============================================================================
// CONSTRUÇÃO DO CAMPUS ESTÁTICO COMPLETO (CORREDOR, JARDINS, AVENIDA)
// ============================================================================

function desenharCanteiroFlores(ctx, x, y, w, h) {
  R(ctx, '#8c8273', x - 2, y - 2, w + 4, h + 4); // meio-fio de pedra
  R(ctx, '#4a321f', x, y, w, h); // terra fértil escura
  const coresFlores = ['#fb7185', '#facc15', '#c084fc', '#38bdf8', '#f97316', '#ffffff'];
  for (let fx = x + 4, i = 0; fx < x + w - 6; fx += 11, i++) {
    R(ctx, '#226b29', fx - 2, y + 2, 8, h - 4);
    R(ctx, '#3ca344', fx - 1, y + 3, 6, h - 6);
    R(ctx, coresFlores[i % coresFlores.length], fx + 1, y + 3, 3, 3);
    if (h >= 12) R(ctx, coresFlores[(i + 2) % coresFlores.length], fx + 3, y + h - 6, 3, 3);
  }
}

// ============================================================================
// MALHA URBANA DA CIDADE AYLLU
// ============================================================================

export const LOTE_W = 2096;
export const LOTE_H = 824;
export const MAP_PAD_X = 1600;
export const MAP_PAD_Y = 1040;
const COLUNAS_INICIAIS = 3;
const LINHAS_INICIAIS = 2;
const PASSO_X = 2226;
const PASSO_Y = 1056;

function obterQuadra(linha, col) {
  return { x: 96 + col * PASSO_X, y: 80 + linha * PASSO_Y, w: LOTE_W, h: LOTE_H, linha, col };
}

export function obterLoteCidade(idx) {
  // A cidade acrescenta uma fileira ao sul e depois uma coluna a leste,
  // mantendo as coordenadas dos endereços que já existem.
  let colunas = COLUNAS_INICIAIS, linhas = LINHAS_INICIAIS;
  let restante = idx - colunas * linhas;
  let linha = Math.floor(idx / colunas), col = idx % colunas;
  while (restante >= 0) {
    if (restante < colunas) {
      linha = linhas;
      col = restante;
      break;
    }
    restante -= colunas;
    linhas++;
    if (restante < linhas) {
      linha = restante;
      col = colunas;
      break;
    }
    restante -= linhas;
    colunas++;
  }
  const via = ['Av. Norte', 'Blvd. Sul'][linha] || `Av. Sul ${linha}`;
  return { idx, ...obterQuadra(linha, col), endereco: `${via} · Quadra ${idx + 1}` };
}

export function obterLotesCidade(qtdProjetos) {
  const qtd = Math.max(COLUNAS_INICIAIS * LINHAS_INICIAIS, qtdProjetos);
  const lotes = Array.from({ length: qtd }, (_, idx) => obterLoteCidade(idx));
  const colunas = lotes.reduce((total, lt) => Math.max(total, lt.col + 1), 0);
  const linhas = lotes.reduce((total, lt) => Math.max(total, lt.linha + 1), 0);
  const largura = 6740 + (colunas - COLUNAS_INICIAIS) * PASSO_X;
  const altura = 2120 + (linhas - LINHAS_INICIAIS) * PASSO_Y;
  const viasVerticais = Array.from({ length: colunas - 1 }, (_, col) => ({
    x: obterQuadra(0, col).x + LOTE_W + 24, w: PASSO_X - LOTE_W - 48
  }));
  const viasHorizontais = Array.from({ length: linhas }, (_, linha) => ({
    y: 952 + linha * PASSO_Y, h: linha === 0 ? 136 : 96
  }));
  const pracas = Array.from({ length: linhas * colunas - qtd }, (_, i) => obterLoteCidade(qtd + i));
  return {
    lotes, pracas, largura, altura, viasVerticais, viasHorizontais,
    larguraTotal: largura + MAP_PAD_X * 2, alturaTotal: altura + MAP_PAD_Y * 2
  };
}

// Especificação local de cada porte dentro de um Lote (2096 x 824)
const SPECS_PORTE = {
  estudio: {
    offsetX: 584,
    offsetY: -42,
    predioW: 664,
    salasLocais: {
      copa:        { x: 130, y: 155, w: 276, h: 265, portaX: 268, portaY: 420, linha: 0, render: 'copa' },
      presidencia: { x: 420, y: 155, w: 374, h: 265, portaX: 607, portaY: 420, linha: 0, render: 'presidencia' },
      lounge:      { x: 130, y: 496, w: 276, h: 265, portaX: 268, portaY: 496, linha: 1, render: 'lounge' },
      core:        { x: 420, y: 496, w: 374, h: 265, portaX: 607, portaY: 496, linha: 1, render: 'core' }
    }
  },
  agencia: {
    offsetX: 390,
    offsetY: -30,
    predioW: 1052,
    salasLocais: {
      copa:        { x: 130, y: 155, w: 276, h: 265, portaX: 268, portaY: 420, linha: 0, render: 'copa' },
      presidencia: { x: 420, y: 155, w: 374, h: 265, portaX: 607, portaY: 420, linha: 0, render: 'presidencia' },
      frontend:    { x: 808, y: 155, w: 374, h: 265, portaX: 995, portaY: 420, linha: 0, render: 'frontend' },
      lounge:      { x: 130, y: 496, w: 276, h: 265, portaX: 268, portaY: 496, linha: 1, render: 'lounge' },
      core:        { x: 420, y: 496, w: 374, h: 265, portaX: 607, portaY: 496, linha: 1, render: 'core' },
      qa:          { x: 808, y: 496, w: 374, h: 265, portaX: 995, portaY: 496, linha: 1, render: 'qa' }
    }
  },
  sede: {
    offsetX: 0,
    offsetY: -18,
    predioW: 1828,
    salasLocais: {
      copa:        { ...LAYOUT_SALAS.copa, render: 'copa' },
      presidencia: { ...LAYOUT_SALAS.presidencia, render: 'presidencia' },
      prompt:      { ...LAYOUT_SALAS.prompt, render: 'prompt' },
      core:        { ...LAYOUT_SALAS.core, render: 'core' },
      frontend:    { ...LAYOUT_SALAS.frontend, render: 'frontend' },
      lounge:      { ...LAYOUT_SALAS.lounge, render: 'lounge' },
      qa:          { ...LAYOUT_SALAS.qa, render: 'qa' },
      dados:       { ...LAYOUT_SALAS.dados, render: 'dados' },
      entrega:     { ...LAYOUT_SALAS.entrega, render: 'entrega' },
      devops:      { ...LAYOUT_SALAS.devops, render: 'devops' }
    }
  }
};

export function obterGeometriaPredio(loteIdx = 0, porte = 'sede') {
  const lote = obterLoteCidade(loteIdx);
  const sp = SPECS_PORTE[porte] || SPECS_PORTE.sede;
  const ox = lote.x + sp.offsetX, oy = lote.y + sp.offsetY;
  const salasMundo = {};
  for (const [id, r] of Object.entries(sp.salasLocais)) {
    salasMundo[id] = {
      id,
      x: ox + r.x,
      y: oy + r.y,
      w: r.w,
      h: r.h,
      portaX: ox + r.portaX,
      portaY: oy + r.portaY,
      linha: r.linha,
      render: r.render
    };
  }
  return {
    lote,
    porte,
    offsetX: sp.offsetX,
    offsetY: sp.offsetY,
    corredorY: oy + CORREDOR_Y,
    predioBox: { x: ox + 122, y: oy + 147, w: sp.predioW + 16, h: 620 },
    salasMundo
  };
}

// Metadados estáticos coletados 1 vez para iluminação dinâmica 60fps (sombras, janelas, postes, fontes)
export const CIDADE_ILUM_META = {
  predios: [],
  postes: [],
  fontes: []
};

// Pré-renderização da Base Urbana da Cidade (ruas, cruzamentos, calçadas, rotatória central e parques)
export function criarCanvasCidadeBase(cidade = obterLotesCidade(0)) {
  CIDADE_ILUM_META.postes = [];
  CIDADE_ILUM_META.fontes = [];
  const c = document.createElement('canvas');
  const { largura, altura, lotes, pracas, viasVerticais, viasHorizontais } = cidade;
  const escala = escalaCanvasUrbano(largura, altura, 1);
  c.width = Math.ceil(largura * escala);
  c.height = Math.ceil(altura * escala);
  const ctx = c.getContext('2d');
  ctx.scale(c.width / largura, c.height / altura);

  // Gramado base em tons naturais de prado (agradável em tela dark)
  R(ctx, '#43693d', 0, 0, largura, altura);
  for (let y = 0; y < altura; y += 32) {
    for (let x = 0; x < largura; x += 32) {
      const h = (x * 13 + y * 29) % 13;
      if (h === 0 || h === 4) R(ctx, '#3c6037', x, y, 32, 32);
      else if (h === 7) R(ctx, '#4b7344', x + 6, y + 8, 10, 4);
      else if (h === 11) R(ctx, '#537d4b', x + 12, y + 14, 4, 3);
    }
  }

  // Árvore detalhada top-down com 3 variações de copa + sombra suave
  const desenharArvoreTopDown = (tx, ty, variacao = 0) => {
    ctx.fillStyle = 'rgba(10, 22, 12, 0.30)';
    ctx.beginPath(); ctx.ellipse(tx + 5, ty + 10, 24, 15, 0, 0, Math.PI * 2); ctx.fill();
    // Tronco sutil
    R(ctx, '#5a3f28', tx - 3, ty + 2, 6, 10);
    if (variacao === 1) {
      // Pinheiro / cipreste em camadas
      ctx.fillStyle = '#254a2b';
      ctx.beginPath(); ctx.arc(tx, ty - 2, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#316036';
      ctx.beginPath(); ctx.arc(tx - 3, ty - 5, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#477e48';
      ctx.beginPath(); ctx.arc(tx - 5, ty - 8, 8, 0, Math.PI * 2); ctx.fill();
    } else if (variacao === 2) {
      // Copa oliva / outono suave
      ctx.fillStyle = '#3b572d';
      ctx.beginPath(); ctx.arc(tx - 5, ty - 1, 16, 0, Math.PI * 2); ctx.arc(tx + 7, ty, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#57783e';
      ctx.beginPath(); ctx.arc(tx - 3, ty - 6, 13, 0, Math.PI * 2); ctx.arc(tx + 5, ty - 4, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#759652';
      ctx.beginPath(); ctx.arc(tx - 5, ty - 9, 6, 0, Math.PI * 2); ctx.fill();
    } else {
      // Carvalho frondoso com sub-copas
      ctx.fillStyle = '#2a522c';
      ctx.beginPath(); ctx.arc(tx - 7, ty, 16, 0, Math.PI * 2); ctx.arc(tx + 8, ty + 1, 15, 0, Math.PI * 2); ctx.arc(tx, ty - 7, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3c6e3a';
      ctx.beginPath(); ctx.arc(tx - 5, ty - 4, 13, 0, Math.PI * 2); ctx.arc(tx + 5, ty - 3, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#568d4e';
      ctx.beginPath(); ctx.arc(tx - 6, ty - 8, 7, 0, Math.PI * 2); ctx.arc(tx + 3, ty - 7, 5, 0, Math.PI * 2); ctx.fill();
    }
  };

  // Calçadas ladrilhadas, meio-fio e gramado dos lotes e praças
  const quadras = [...lotes, ...pracas];
  for (const lt of quadras) {
    // Sombra/meio-fio externo
    R(ctx, '#7e786e', lt.x - 24, lt.y - 22, lt.w + 48, lt.h + 48);
    R(ctx, '#c8c2b6', lt.x - 20, lt.y - 18, lt.w + 40, lt.h + 40);
    // Juntas discretas de ladrilho na calçada
    ctx.fillStyle = 'rgba(80, 74, 66, 0.16)';
    for (let sx = lt.x - 16; sx < lt.x + lt.w + 18; sx += 28) {
      ctx.fillRect(sx, lt.y - 18, 1, 18);
      ctx.fillRect(sx, lt.y + lt.h, 1, 22);
    }
    for (let sy = lt.y - 14; sy < lt.y + lt.h + 18; sy += 28) {
      ctx.fillRect(lt.x - 20, sy, 20, 1);
      ctx.fillRect(lt.x + lt.w, sy, 20, 1);
    }
    // Borda interna do canteiro
    R(ctx, '#8e887d', lt.x - 2, lt.y - 2, lt.w + 4, lt.h + 4);
    // Gramado natural do terreno (3 tons suaves + tufinhos + florzinhas pontuais)
    R(ctx, '#4d7745', lt.x, lt.y, lt.w, lt.h);
    for (let ly = lt.y; ly < lt.y + lt.h; ly += 28) {
      for (let lx = lt.x; lx < lt.x + lt.w; lx += 28) {
        const h = ((lx * 7 + ly * 17 + lt.idx * 31) >>> 0) % 23;
        if (h === 0 || h === 5) R(ctx, '#466e3f', lx, ly, Math.min(28, lt.x + lt.w - lx), Math.min(28, lt.y + lt.h - ly));
        else if (h === 9) R(ctx, '#56834d', lx + 6, ly + 10, 7, 3);
        else if (h === 14) { R(ctx, '#3e6338', lx + 12, ly + 14, 3, 4); R(ctx, '#5e8c54', lx + 15, ly + 13, 3, 3); }
        else if (h === 21) {
          // Florzinha minúscula pontual
          const corFlor = ((lx + ly) % 3 === 0) ? '#fef3c7' : (((lx + ly) % 3 === 1) ? '#f8fafc' : '#fbcfe8');
          R(ctx, corFlor, lx + 10, ly + 12, 3, 3);
        }
      }
    }
  }

  // Asfalto das avenidas horizontais e verticais com leve textura
  for (const { x, w } of viasVerticais) {
    R(ctx, '#353a44', x, 0, w, altura);
    R(ctx, '#2a2f38', x, 0, 3, altura);
    R(ctx, '#2a2f38', x + w - 3, 0, 3, altura);
    for (let y = 30; y < altura; y += 64) R(ctx, 'rgba(226, 232, 240, 0.72)', x + w / 2 - 2, y, 4, 30);
  }
  for (const { y, h } of viasHorizontais) {
    R(ctx, '#353a44', 0, y, largura, h);
    R(ctx, '#282d36', 0, y, largura, 4);
    R(ctx, '#282d36', 0, y + h - 4, largura, 4);
    const cy = y + h / 2;
    if (h === 136) {
      for (let x = 24; x < largura; x += 68) {
        R(ctx, 'rgba(250, 204, 21, 0.78)', x, cy - 5, 36, 3);
        R(ctx, 'rgba(250, 204, 21, 0.78)', x, cy + 3, 36, 3);
      }
    } else {
      for (let x = 24; x < largura; x += 68) R(ctx, 'rgba(250, 204, 21, 0.74)', x, cy - 2, 34, 4);
    }
  }

  // Faixas de pedestres limpas nos cruzamentos e entradas dos lotes
  for (const lt of quadras) {
    const fx = lt.x + (lt.w >> 1) - 22;
    const via = viasHorizontais[lt.linha];
    for (let py = via.y + 12; py < via.y + via.h - 14; py += 14) {
      R(ctx, 'rgba(241, 245, 249, 0.85)', fx, py, 44, 7);
    }
  }

  const desenharFonte = (cx, cy) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath(); ctx.arc(cx + 3, cy + 4, 39, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8b8579';
    ctx.beginPath(); ctx.arc(cx, cy, 38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#cfc9bc';
    ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#477341';
    ctx.beginPath(); ctx.arc(cx, cy, 31, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0369a1';
    ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
    CIDADE_ILUM_META.fontes.push({ cx, cy, r: 20 });
  };

  for (const { y, h } of viasHorizontais.slice(0, -1)) {
    for (const { x, w } of viasVerticais) desenharFonte(x + w / 2, y + h / 2);
  }
  for (const lt of pracas) {
    const cx = lt.x + lt.w / 2, cy = lt.y + lt.h / 2;
    R(ctx, '#b2aca0', cx - 242, cy - 100, 484, 200);
    R(ctx, '#446b3c', cx - 226, cy - 84, 452, 168);
    R(ctx, '#c8c2b6', cx - 240, cy - 18, 480, 36);
    for (const dx of [-168, 168]) {
      desenharArvoreTopDown(cx + dx, cy - 52);
      desenharArvoreTopDown(cx + dx, cy + 48, 2);
    }
    desenharFonte(cx, cy);
  }

  // Postes delicados + aglomerados orgânicos de vegetação nos cantos dos quarteirões (zero "fila de soldados")
  for (const lt of quadras) {
    for (let px = lt.x + 220; px < lt.x + lt.w - 160; px += 440) {
      const py = lt.y + lt.h - 4;
      R(ctx, 'rgba(0,0,0,0.24)', px + 2, py - 2, 12, 4);
      R(ctx, '#272c38', px - 2, py - 24, 4, 26);
      R(ctx, '#fef3c7', px - 4, py - 27, 8, 4);
      CIDADE_ILUM_META.postes.push({ x: px, y: py - 22 });
    }
    const clusters = [
      [lt.x + 68, lt.y + 56, lt.idx % 3],
      [lt.x + 114, lt.y + 42, (lt.idx + 1) % 3],
      [lt.x + 84, lt.y + 98, (lt.idx + 2) % 3],
      [lt.x + lt.w - 76, lt.y + 54, (lt.idx + 1) % 3],
      [lt.x + lt.w - 122, lt.y + 42, (lt.idx + 2) % 3],
      [lt.x + lt.w - 86, lt.y + 96, lt.idx % 3],
      [lt.x + 74, lt.y + lt.h - 56, (lt.idx + 2) % 3],
      [lt.x + lt.w - 78, lt.y + lt.h - 56, (lt.idx + 1) % 3]
    ];
    for (const [tx, ty, v] of clusters) {
      desenharArvoreTopDown(tx, ty, v);
    }
    const arbustos = [
      [lt.x + 148, lt.y + 52], [lt.x + lt.w - 156, lt.y + 52],
      [lt.x + 116, lt.y + lt.h - 46], [lt.x + lt.w - 118, lt.y + lt.h - 46]
    ];
    for (const [ax, ay] of arbustos) {
      ctx.fillStyle = 'rgba(10, 22, 12, 0.24)';
      ctx.beginPath(); ctx.ellipse(ax + 2, ay + 4, 13, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2d5830';
      ctx.beginPath(); ctx.arc(ax, ay, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#477c45';
      ctx.beginPath(); ctx.arc(ax - 2, ay - 2, 6, 0, Math.PI * 2); ctx.fill();
    }
  }

  return c;
}

// ============================================================================
// ENTORNO URBANO DECORATIVO EM PIXEL ART
// ============================================================================
function escalaCanvasUrbano(largura, altura, preferida) {
  // Limita o tamanho das camadas auxiliares à medida que a malha cresce.
  return Math.min(preferida, 8192 / Math.max(largura, altura), Math.sqrt(16000000 / (largura * altura)));
}

export function criarCanvasEntornoUrbano(cidade = obterLotesCidade(0)) {
  CIDADE_ILUM_META.predios = [];
  const { largura, altura, larguraTotal, alturaTotal, viasVerticais, viasHorizontais } = cidade;
  const S = escalaCanvasUrbano(larguraTotal, alturaTotal, 0.5);
  const W = Math.ceil(larguraTotal * S);
  const H = Math.ceil(alturaTotal * S);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const rect = (cor, wx, wy, ww, wh) => {
    ctx.fillStyle = cor;
    ctx.fillRect(((wx + MAP_PAD_X) * S) | 0, ((wy + MAP_PAD_Y) * S) | 0, Math.max(1, (ww * S) | 0), Math.max(1, (wh * S) | 0));
  };

  // 1. Terreno / gramado texturizado pixel art (dessaturado para destacar o centro)
  ctx.fillStyle = '#47763a';
  ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 16) {
    for (let x = 0; x < W; x += 16) {
      const h = ((x * 17 + y * 31) ^ (x >> 2)) & 15;
      if (h === 0 || h === 5) { ctx.fillStyle = '#406c34'; ctx.fillRect(x, y, 16, 16); }
      else if (h === 2) { ctx.fillStyle = '#508241'; ctx.fillRect(x + 3, y + 4, 6, 3); }
      else if (h === 9) { ctx.fillStyle = '#3b6530'; ctx.fillRect(x + 8, y + 9, 4, 3); }
    }
  }

  // Malha viária estendida (coordenadas de mundo)
  const vEstradas = [
    { x: -1340, w: 96 }, { x: -116, w: 96 }, ...viasVerticais,
    { x: largura + 16, w: 96 }, { x: largura + 1220, w: 96 }
  ];
  const hEstradas = [
    { y: -860, h: 96 }, { y: -112, h: 96 }, ...viasHorizontais,
    { y: altura + 790, h: 96 }
  ];

  // Função determinística pseudo-aleatória
  const hash = (a, b, k = 1) => {
    let n = (a * 374761393 + b * 668265263 + k * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };

  const desenharArvoreDecor = (wx, wy, escala = 1) => {
    const r = Math.round(22 * escala);
    rect('rgba(10,22,12,0.28)', wx - r + 4, wy + 6, r * 2, r * 0.9);
    rect('#5c4028', wx - 4, wy - 2, 8, 16);
    rect('#2f5e2c', wx - r, wy - r, r * 2, r * 1.45);
    rect('#3d7536', wx - r + 5, wy - r + 3, r * 1.6, r * 1.05);
    rect('#528c45', wx - r + 9, wy - r + 5, r * 0.9, r * 0.55);
  };

  const desenharCarroEstacionado = (wx, wy, horiz, cor) => {
    if (horiz) {
      rect('rgba(0,0,0,0.26)', wx + 2, wy + 4, 34, 16);
      rect(cor, wx, wy, 34, 16);
      rect('rgba(255,255,255,0.22)', wx + 8, wy + 2, 16, 12);
    } else {
      rect('rgba(0,0,0,0.26)', wx + 3, wy + 4, 16, 34);
      rect(cor, wx, wy, 16, 34);
      rect('rgba(255,255,255,0.22)', wx + 2, wy + 8, 12, 16);
    }
  };

  const desenharCasa = (wx, wy, bw, bh, seed) => {
    const telhados = ['#7c4a3a', '#4e5d70', '#6d5843', '#49665c', '#5e5068', '#7b5839'];
    const corT = telhados[Math.floor(hash(wx, wy, seed) * telhados.length)];
    const corFach = '#3a404c';
    const fachH = Math.min(44, Math.max(30, Math.round(bh * 0.30)));
    const roofH = bh - fachH;
    rect('#3d6436', wx - 16, wy - 14, bw + 32, bh + 28);
    // Fachada frontal 2.5D (perspectiva 3/4) + base térrea
    rect(corFach, wx, wy + roofH, bw, fachH);
    rect('#2a2f3a', wx, wy + bh - 8, bw, 8);
    rect('rgba(0,0,0,0.22)', wx, wy + roofH, bw, 4);
    // Telhado 2 águas com volume e cumeeira
    rect('#252a34', wx - 2, wy - 2, bw + 4, roofH + 4);
    rect(corT, wx, wy, bw, roofH);
    rect('rgba(255,255,255,0.12)', wx + 6, wy + 6, bw - 12, Math.max(8, (roofH >> 1) - 6));
    rect('rgba(0,0,0,0.18)', wx + 4, wy + (roofH >> 1), bw - 8, 4);
    rect('#4b5563', wx + bw - 26, wy + 12, 14, 14);
    const portaX = wx + (bw >> 1) - 10;
    rect('#1f2937', portaX, wy + bh - 20, 20, 20);
    rect('#7f4f24', portaX - 4, wy + bh - 24, 28, 5);
    const janelas = [];
    for (let jx = wx + 14; jx < wx + bw - 24; jx += 34) {
      if (Math.abs(jx - portaX) < 22) continue;
      const jy = wy + roofH + 10;
      rect('#161d29', jx, jy, 16, 12);
      rect('#334155', jx + 2, jy + 2, 12, 8);
      rect('#64748b', jx, jy + 12, 16, 2);
      janelas.push({ x: jx + 2, y: jy + 2, w: 12, h: 8, seed: hash(jx, jy, seed + 19) });
    }
    CIDADE_ILUM_META.predios.push({ x: wx, y: wy, w: bw, h: bh, altura: 0.72, janelas });
  };

  const desenharPredioComercial = (wx, wy, bw, bh, seed) => {
    const tonsRoof = ['#313743', '#39404e', '#2f3942', '#3c3a46', '#353d4a'];
    const tonsFach = ['#282e39', '#2f3644', '#263038', '#312f3b', '#2b3340'];
    const idxCor = Math.floor(hash(wx, wy, seed + 5) * tonsRoof.length);
    const corRoof = tonsRoof[idxCor];
    const corFach = tonsFach[idxCor];
    const fachH = Math.min(72, Math.max(46, Math.round(bh * 0.36)));
    const roofH = bh - fachH;

    // 1. Fachada Frontal 2.5D (perspectiva 3/4 com múltiplos andares + térreo)
    rect(corFach, wx, wy + roofH, bw, fachH);
    rect('rgba(0,0,0,0.28)', wx, wy + roofH, bw, 5);
    rect('#1c212b', wx, wy + bh - 12, bw, 12);

    const andares = fachH >= 60 ? 2 : 1;
    const janelas = [];
    for (let and = 0; and < andares; and++) {
      const jy = wy + roofH + 10 + and * 22;
      if (and > 0) rect('rgba(255,255,255,0.06)', wx + 4, jy - 4, bw - 8, 2);
      for (let jx = wx + 16; jx < wx + bw - 26; jx += 28) {
        rect('#111827', jx, jy, 18, 13);
        rect('#273549', jx + 2, jy + 2, 14, 9);
        rect('rgba(255,255,255,0.08)', jx, jy + 13, 18, 2);
        janelas.push({ x: jx + 2, y: jy + 2, w: 14, h: 9, seed: hash(jx, jy, seed + 31) });
      }
    }
    const entX = wx + (bw >> 1) - 18;
    rect('#0f172a', entX, wy + bh - 16, 36, 16);
    rect('#334155', entX + 4, wy + bh - 13, 28, 13);
    rect('#475569', entX - 6, wy + bh - 20, 48, 4);

    // 2. Cobertura / Telhado 2.5D com platibanda e detalhes técnicos
    rect('#1e232d', wx - 1, wy - 1, bw + 2, roofH + 2);
    rect(corRoof, wx + 7, wy + 7, bw - 14, Math.max(18, roofH - 14));
    rect('rgba(255,255,255,0.09)', wx + 7, wy + 7, bw - 14, 3);
    rect('#1a202b', wx + 18, wy + 18, 38, 24);
    rect('#475569', wx + 22, wy + 22, 30, 16);
    rect('#0f172a', wx + 28, wy + 26, 9, 9);
    if (bw > 170) {
      rect('#1e293b', wx + bw - 78, wy + 18, 52, 30);
      rect('#2d5a78', wx + bw - 73, wy + 23, 42, 20);
      rect('rgba(255,255,255,0.16)', wx + bw - 71, wy + 25, 16, 16);
    }
    if (roofH > 72 && hash(wx, wy, seed + 13) > 0.42) {
      rect('#0f172a', wx + 20, wy + 52, 56, 26);
      rect('#1e3a5f', wx + 23, wy + 55, 50, 20);
      rect('#3b6fa0', wx + 23, wy + 64, 50, 2);
    }
    rect('#64748b', wx + bw - 18, wy + 12, 3, 16);
    rect('#94a3b8', wx + bw - 22, wy + 14, 11, 2);

    CIDADE_ILUM_META.predios.push({ x: wx, y: wy, w: bw, h: bh, altura: 1.15, janelas });
  };

  const desenharEstacionamento = (wx, wy, bw, bh, seed) => {
    rect('#3c4149', wx, wy, bw, bh);
    rect('#2f343b', wx, wy, bw, 4);
    rect('#2f343b', wx, wy + bh - 4, bw, 4);
    const coresCar = ['#64748b', '#7c5353', '#4e6b85', '#7d7452', '#527060', '#94a3b8'];
    for (let vx = wx + 18; vx < wx + bw - 34; vx += 34) {
      rect('rgba(226,232,240,0.45)', vx, wy + 12, 2, 42);
      rect('rgba(226,232,240,0.45)', vx, wy + bh - 54, 2, 42);
      if (hash(vx, wy, seed) > 0.42) {
        desenharCarroEstacionado(vx + 8, wy + 16, false, coresCar[Math.floor(hash(vx, wy, 3) * coresCar.length)]);
      }
      if (hash(vx, wy + 80, seed + 2) > 0.48) {
        desenharCarroEstacionado(vx + 8, wy + bh - 50, false, coresCar[Math.floor(hash(vx, wy, 7) * coresCar.length)]);
      }
    }
  };

  const desenharPraca = (wx, wy, bw, bh) => {
    rect('#446b3c', wx, wy, bw, bh);
    // Caminhos em cruz de pedra clara suave
    const cx = wx + (bw >> 1), cy = wy + (bh >> 1);
    rect('#9f9a8e', cx - 18, wy + 8, 36, bh - 16);
    rect('#9f9a8e', wx + 8, cy - 18, bw - 16, 36);
    // Canteiros simétricos de flores ao redor da fonte
    rect('#355730', cx - 46, cy - 46, 18, 18);
    rect('#fef3c7', cx - 40, cy - 40, 6, 6);
    rect('#355730', cx + 28, cy - 46, 18, 18);
    rect('#fbcfe8', cx + 34, cy - 40, 6, 6);
    rect('#355730', cx - 46, cy + 28, 18, 18);
    rect('#fbcfe8', cx - 40, cy + 34, 6, 6);
    rect('#355730', cx + 28, cy + 28, 18, 18);
    rect('#fef3c7', cx + 34, cy + 34, 6, 6);
    // Bancos de madeira nos caminhos
    rect('#6b4c32', cx - 28, wy + 26, 8, 22);
    rect('#6b4c32', cx + 20, bh + wy - 48, 8, 22);
    // Chafariz central (registrado para animação de água 60fps)
    rect('#8a8579', cx - 30, cy - 30, 60, 60);
    rect('#2f6e91', cx - 22, cy - 22, 44, 44);
    rect('#67c2ee', cx - 10, cy - 10, 20, 20);
    rect('#e0f2fe', cx - 4, cy - 4, 8, 8);
    CIDADE_ILUM_META.fontes.push({ cx, cy, r: 22 });
    // Árvores nos 4 quadrantes
    desenharArvoreDecor(wx + 50, wy + 50, 1.05);
    desenharArvoreDecor(wx + bw - 54, wy + 50, 0.95);
    desenharArvoreDecor(wx + 54, wy + bh - 52, 0.95);
    desenharArvoreDecor(wx + bw - 50, wy + bh - 52, 1.05);
  };

  // 2. Quadras vizinhas entre as vias, com espaço para as calçadas fora da cidade.
  for (let iy = 0; iy <= hEstradas.length; iy++) {
    const viaNorte = hEstradas[iy - 1];
    for (let ix = 0; ix <= vEstradas.length; ix++) {
      const viaOeste = vEstradas[ix - 1];
      let bx0 = (viaOeste ? viaOeste.x + viaOeste.w : -MAP_PAD_X) + 24;
      let bx1 = (vEstradas[ix]?.x ?? largura + MAP_PAD_X) - 24;
      let by0 = (viaNorte ? viaNorte.y + viaNorte.h : -MAP_PAD_Y) + 24;
      let by1 = (hEstradas[iy]?.y ?? altura + MAP_PAD_Y) - 24;

      if (bx0 < 0) bx1 = Math.min(bx1, -16);
      else if (bx1 > largura) bx0 = Math.max(bx0, largura + 16);
      else if (by0 < 0) by1 = Math.min(by1, -16);
      else if (by1 > altura) by0 = Math.max(by0, altura + 16);
      else continue;

      const bw = bx1 - bx0, bh = by1 - by0;
      if (bw < 180 || bh < 160) continue;

      // Calçada do quarteirão decorativo
      rect('#7b766c', bx0 - 16, by0 - 16, bw + 32, bh + 32);
      rect('#b2aca0', bx0 - 12, by0 - 12, bw + 24, bh + 24);
      rect('#4c7b3d', bx0, by0, bw, bh);

      // Subdividir o quarteirão em células urbanas variadas (casas, prédios, praças, estacionamentos)
      const cols = Math.max(1, Math.floor(bw / 320));
      const rows = Math.max(1, Math.floor(bh / 260));
      const cw = bw / cols, ch = bh / rows;
      for (let r = 0; r < rows; r++) {
        for (let cl = 0; cl < cols; cl++) {
          const px = bx0 + cl * cw + 22;
          const py = by0 + r * ch + 22;
          const pw = cw - 44;
          const ph = ch - 44;
          if (pw < 100 || ph < 90) continue;
          const rnd = hash(ix * 13 + cl, iy * 19 + r, 11);
          if (rnd < 0.16) {
            desenharPraca(px, py, pw, ph);
          } else if (rnd < 0.30) {
            desenharEstacionamento(px, py, pw, ph, ix + iy + cl);
          } else if (rnd < 0.62) {
            desenharPredioComercial(px, py, pw, ph, ix * 7 + r);
          } else {
            desenharCasa(px, py, pw, ph, cl * 5 + iy);
          }
        }
      }
    }
  }

  // 3. Asfalto das estradas estendidas + faixas + cruzamentos
  for (const { x, w } of vEstradas) {
    rect('#333842', x, -MAP_PAD_Y, w, alturaTotal);
    for (let y = -MAP_PAD_Y + 30; y < altura + MAP_PAD_Y; y += 72) {
      rect('rgba(226,232,240,0.45)', x + w / 2 - 2, y, 4, 34);
    }
  }
  for (const { y, h } of hEstradas) {
    rect('#333842', -MAP_PAD_X, y, larguraTotal, h);
    rect('#282d35', -MAP_PAD_X, y, larguraTotal, 4);
    rect('#282d35', -MAP_PAD_X, y + h - 4, larguraTotal, 4);
    const my = y + h / 2;
    for (let x = -MAP_PAD_X + 24; x < largura + MAP_PAD_X; x += 72) {
      rect('rgba(250,204,21,0.55)', x, my - 2, 36, 4);
    }
  }

  // Faixas de pedestres nos cruzamentos externos
  for (const { x, w } of vEstradas) {
    for (const { y, h } of hEstradas) {
      if (x > 0 && x < largura && y > 0 && y < altura) continue;
      for (let s = 12; s < w - 12; s += 14) {
        rect('rgba(241,245,249,0.55)', x + s, y - 14, 8, 12);
        rect('rgba(241,245,249,0.55)', x + s, y + h + 4, 8, 12);
      }
    }
  }

  // 4. Dessaturação nas quadras externas e vinheta nas bordas.
  const padX = Math.round(MAP_PAD_X * S);
  const padY = Math.round(MAP_PAD_Y * S);
  const cityW = Math.round(largura * S);
  const cityH = Math.round(altura * S);
  ctx.save();
  ctx.fillStyle = 'rgba(9, 11, 15, 0.24)';
  ctx.fillRect(0, 0, W, Math.max(0, padY - 6));
  ctx.fillRect(0, padY + cityH + 6, W, padY);
  ctx.fillRect(0, Math.max(0, padY - 6), Math.max(0, padX - 6), cityH + 12);
  ctx.fillRect(padX + cityW + 6, Math.max(0, padY - 6), padX, cityH + 12);
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.30, W / 2, H / 2, Math.max(W, H) * 0.60);
  vg.addColorStop(0, 'rgba(9, 9, 11, 0)');
  vg.addColorStop(0.72, 'rgba(9, 9, 11, 0.28)');
  vg.addColorStop(1, 'rgba(9, 9, 11, 0.64)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  return c;
}

// Cache de Interiores por Porte (Estúdio 4 salas, Agência 6 salas, Sede 10 salas)
const cacheInteriorPorte = new Map();
export function obterCanvasInteriorPredio(porte = 'sede') {
  const chave = SPECS_PORTE[porte] ? porte : 'sede';
  if (cacheInteriorPorte.has(chave)) return cacheInteriorPorte.get(chave);

  const sp = SPECS_PORTE[chave];
  const c = document.createElement('canvas');
  c.width = LOTE_W;
  c.height = LOTE_H;
  const ctx = c.getContext('2d');

  desenharJardinsPredio(ctx, sp);
  ctx.save();
  ctx.translate(sp.offsetX, sp.offsetY);

  // Fundação e sombra do edifício
  const bw = sp.predioW;
  R(ctx, 'rgba(14, 30, 12, 0.34)', 124, 160, bw + 20, 612);
  R(ctx, '#2b313f', 122, 147, bw + 16, 620);
  R(ctx, '#3e4658', 124, 149, bw + 12, 616);

  // Corredor central proporcional ao porte
  desenharPisoPedraQuente(ctx, { x: 130, y: 420, w: bw, h: 76 }, '#e3dcd0', '#d8d0c2', '#eae4da');
  R(ctx, '#9a7b4f', 146, 445, bw - 32, 26);
  R(ctx, '#475569', 148, 447, bw - 36, 22);
  R(ctx, '#334155', 148, 450, bw - 36, 16);

  // Tapete imperial na porta da Sala do Diretor Geral
  R(ctx, '#d4a017', 573, 420, 68, 24);
  R(ctx, '#881322', 576, 420, 62, 21);
  R(ctx, '#b91c1c', 580, 420, 54, 17);

  // Desenhar cada sala do porte usando nossos renderizadores artesanais!
  const mapaRender = {
    copa: desenharCopa,
    presidencia: desenharSalaDiretorGeral,
    prompt: desenharSalaPrompt,
    core: desenharSalaCore,
    frontend: desenharSalaFrontend,
    lounge: desenharLoungeDormitorio,
    qa: desenharSalaQA,
    dados: desenharSalaDados,
    entrega: desenharSalaEntrega,
    devops: desenharSalaDevops
  };
  for (const r of Object.values(sp.salasLocais)) {
    const fn = mapaRender[r.render] || desenharSalaCore;
    fn(ctx, r);
  }

  // Marquise de entrada frontal centralizada no prédio
  const mqX = 130 + (bw >> 1) - 44, mqY = 758;
  R(ctx, '#1e293b', mqX, mqY, 88, 22);
  R(ctx, '#38bdf8', mqX + 4, mqY + 3, 80, 16);
  R(ctx, '#d4a017', mqX, mqY + 19, 88, 3);
  for (let sy = 780; sy < 802; sy += 11) {
    R(ctx, '#dfd9cd', mqX + 22, sy, 44, 8);
  }

  ctx.restore();
  cacheInteriorPorte.set(chave, c);
  return c;
}

function desenharJardinsPredio(ctx, sp) {
  const recuoLateral = sp.offsetX + 120;
  if (recuoLateral < 300) return;

  const largura = Math.min(240, recuoLateral - 260);
  const x = Math.round((recuoLateral - largura) / 2);
  for (const gx of [recuoLateral / 2, LOTE_W - recuoLateral / 2]) {
    desenharArvore(ctx, gx - 36, 260);
    desenharArvore(ctx, gx + 36, 560);
  }
  R(ctx, '#cfc8ba', x, 360, largura, 128);
  desenharCanteiroFlores(ctx, x + 10, 344, largura - 20, 12);
  desenharCanteiroFlores(ctx, x + 10, 492, largura - 20, 12);
}

// Cache de Telhados Arquitetônicos ("Telhado Inteligente" estilo SimCity / The Sims)
const cacheTelhadoPorte = new Map();
export function obterCanvasTelhadoPredio(porte = 'sede') {
  const chave = SPECS_PORTE[porte] ? porte : 'sede';
  if (cacheTelhadoPorte.has(chave)) return cacheTelhadoPorte.get(chave);

  const sp = SPECS_PORTE[chave];
  const c = document.createElement('canvas');
  c.width = LOTE_W;
  c.height = LOTE_H;
  const ctx = c.getContext('2d');

  desenharJardinsPredio(ctx, sp);
  ctx.save();
  ctx.translate(sp.offsetX, sp.offsetY);
  const bx = 120, by = 144, bw = sp.predioW + 20, bh = 624;

  // Sombra externa profunda do volume arquitetônico
  R(ctx, 'rgba(10, 20, 12, 0.42)', bx + 10, by + 14, bw, bh);

  if (chave === 'estudio') {
    // Telhado de telha cerâmica terracota artesanal + claraboia de vidro
    R(ctx, '#7c2d12', bx, by, bw, bh - 44);
    R(ctx, '#9a3412', bx + 8, by + 8, bw - 16, bh - 60);
    for (let ty = by + 12; ty < by + bh - 56; ty += 16) {
      R(ctx, ty % 32 === 0 ? '#b45309' : '#c2410c', bx + 12, ty, bw - 24, 10);
      R(ctx, 'rgba(0,0,0,0.18)', bx + 12, ty + 10, bw - 24, 3);
    }
    // Cumeeira central e claraboia zenital azul-celeste
    R(ctx, '#fde68a', bx + 20, by + ((bh - 50) >> 1) - 4, bw - 40, 8);
    R(ctx, '#1e293b', bx + 370, by + 90, 220, 120);
    R(ctx, '#38bdf8', bx + 378, by + 98, 204, 104);
    R(ctx, 'rgba(255,255,255,0.35)', bx + 388, by + 106, 60, 88);
    // Fachada frontal de tijolinho aparente
    R(ctx, '#5c2818', bx, by + bh - 48, bw, 48);
    R(ctx, '#7c3622', bx + 4, by + bh - 44, bw - 8, 40);
  } else if (chave === 'agencia') {
    // Telhado contemporâneo em zinco grafite + átrio de vidro longitudinal + painéis solares
    R(ctx, '#27303f', bx, by, bw, bh - 46);
    R(ctx, '#334155', bx + 10, by + 10, bw - 20, bh - 66);
    for (let sx = bx + 18; sx < bx + bw - 18; sx += 26) {
      R(ctx, '#1e293b', sx, by + 12, 3, bh - 70);
    }
    // Grande claraboia longitudinal sobre o corredor e salas
    R(ctx, '#0f172a', bx + 80, by + 235, bw - 160, 110);
    R(ctx, '#0284c7', bx + 88, by + 243, bw - 176, 94);
    for (let gx = bx + 120; gx < bx + bw - 100; gx += 52) R(ctx, '#0f172a', gx, by + 243, 4, 94);
    // Painéis solares na ala norte
    for (let px = bx + 520; px < bx + bw - 80; px += 96) {
      R(ctx, '#0f172a', px, by + 56, 82, 110);
      R(ctx, '#1d4ed8', px + 4, by + 60, 74, 102);
      R(ctx, '#60a5fa', px + 4, by + 110, 74, 2);
    }
    // Fachada moderna de concreto e vidro
    R(ctx, '#3f4756', bx, by + bh - 48, bw, 48);
    R(ctx, '#525c6e', bx + 4, by + bh - 44, bw - 8, 40);
  } else {
    // Sede Corporativa Monumental: ardósia imperial, Cúpula Dourada sobre a Presidência + Jardim Suspenso
    R(ctx, '#1e2433', bx, by, bw, bh - 48);
    R(ctx, '#2b3448', bx + 12, by + 12, bw - 24, bh - 72);
    ctx.strokeStyle = '#d4a017';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx + 8, by + 8, bw - 16, bh - 64);

    // Átrio envidraçado central
    R(ctx, '#0f172a', bx + 110, by + 248, bw - 220, 88);
    R(ctx, '#0369a1', bx + 118, by + 256, bw - 236, 72);
    for (let gx = bx + 160; gx < bx + bw - 140; gx += 64) R(ctx, '#0f172a', gx, by + 256, 4, 72);

    // Cúpula Dourada Executiva sobre a Sala do Diretor Geral (x ≈ 420..794)
    const domX = 607, domY = 285;
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath(); ctx.arc(domX + 5, domY + 7, 78, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.arc(domX, domY, 76, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#eab308';
    ctx.beginPath(); ctx.arc(domX, domY, 66, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(domX, domY, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.arc(domX, domY, 14, 0, Math.PI * 2); ctx.fill();

    // Terraço verde / Sky-garden na ala leste
    R(ctx, '#784828', bx + 1320, by + 44, 420, 165);
    R(ctx, '#4d8c3a', bx + 1332, by + 56, 396, 141);
    desenharArvore(ctx, bx + 1390, by + 115);
    desenharArvore(ctx, bx + 1660, by + 115);

    // Fachada frontal nobre
    R(ctx, '#2a3140', bx, by + bh - 50, bw, 50);
    R(ctx, '#3c4559', bx + 4, by + bh - 46, bw - 8, 42);
    R(ctx, '#d4a017', bx, by + bh - 50, bw, 4);
  }

  // Janelas da fachada frontal (apagadas por padrão; brilham dinamicamente quando há agentes trabalhando!)
  for (let wx = bx + 38; wx < bx + bw - 56; wx += 64) {
    if (Math.abs(wx - (bx + (bw >> 1))) < 55) continue; // espaço da porta principal
    R(ctx, '#111827', wx, by + bh - 36, 38, 22);
    R(ctx, '#1e293b', wx + 2, by + bh - 34, 34, 18);
  }

  // Porta dupla principal na fachada
  const px = bx + (bw >> 1) - 34;
  R(ctx, '#0f172a', px, by + bh - 40, 68, 40);
  R(ctx, '#38bdf8', px + 6, by + bh - 34, 26, 34);
  R(ctx, '#38bdf8', px + 36, by + bh - 34, 26, 34);

  ctx.restore();
  cacheTelhadoPorte.set(chave, c);
  return c;
}


export function desenharJanelasAcesasFachada(ctx, geom, trabalhandoQtd, t) {
  if (trabalhandoQtd <= 0) return;
  const { lote, offsetX, offsetY, porte } = geom;
  const sp = SPECS_PORTE[porte] || SPECS_PORTE.sede;
  const bx = lote.x + offsetX + 120, by = lote.y + offsetY + 144, bw = sp.predioW + 20, bh = 624;
  let k = 0;
  for (let wx = bx + 38; wx < bx + bw - 56; wx += 64, k++) {
    if (Math.abs(wx - (bx + (bw >> 1))) < 55) continue;
    const acesa = ((k + ((t / 600) | 0)) % Math.max(1, 4 - Math.min(3, trabalhandoQtd))) === 0 || k < trabalhandoQtd * 2;
    if (acesa) {
      R(ctx, '#fde68a', wx + 2, by + bh - 34, 34, 18);
      R(ctx, '#fef9c3', wx + 5, by + bh - 31, 14, 12);
    }
  }
}

export function desenharTerrenoDisponivel(ctx, lote, focado = false, zoom = 1, solar = null) {
  const x = lote.x + 210, y = lote.y + 124, w = lote.w - 420, h = lote.h - 210;
  const night = solar?.night || 0;

  ctx.save();
  // Base arquitetônica discreta + filete perimetral de pedra clara
  R(ctx, focado ? 'rgba(255, 255, 255, 0.085)' : 'rgba(255, 255, 255, 0.025)', x, y, w, h);
  ctx.strokeStyle = 'rgba(214, 208, 196, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 12, y - 12, w + 24, h + 24);

  // Marcação arquitetônica tracejada + brilho sutil no hover
  if (focado) {
    ctx.shadowColor = 'rgba(255, 255, 255, 0.45)';
    ctx.shadowBlur = 18;
  }
  ctx.strokeStyle = focado ? 'rgba(255, 255, 255, 0.90)' : 'rgba(255, 255, 255, 0.30)';
  ctx.lineWidth = focado ? 3.5 : 2.2;
  ctx.setLineDash([16, 12]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  ctx.shadowColor = 'transparent';

  // Mira arquitetônica sutil no centro do terreno
  const cx = lote.x + (lote.w >> 1), cy = lote.y + (lote.h >> 1);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy + 26);
  ctx.stroke();

  // 4 Balizadores arquitetônicos baixos nas quinas (emitem luz quente sutil no crepúsculo/noite)
  const marcos = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
  for (const [mx, my] of marcos) {
    if (night > 0.06) {
      const g = ctx.createRadialGradient(mx, my, 2, mx, my, 46);
      g.addColorStop(0, `rgba(254, 240, 138, ${(0.42 * night).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(251, 191, 36, ${(0.16 * night).toFixed(3)})`);
      g.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(mx, my, 46, 0, Math.PI * 2); ctx.fill();
    }
    R(ctx, 'rgba(0, 0, 0, 0.34)', mx - 6, my - 3, 16, 14);
    R(ctx, focado ? '#fafafa' : '#d6d0c4', mx - 8, my - 8, 16, 16);
    R(ctx, night > 0.15 ? '#fde68a' : (focado ? '#09090b' : '#57534e'), mx - 4, my - 4, 8, 8);
  }

  // Pill translúcida monocromática legível em qualquer zoom ("Lote X · + Fundar")
  const esc = Math.min(3.0, Math.max(0.95, 1 / Math.max(0.28, zoom)));
  const pw = 172 * esc;
  const ph = 36 * esc;
  const rad = 18 * esc;
  const px = cx - pw / 2;
  const py = cy - ph / 2 - (focado ? 3 * esc : 0);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 16 * esc;
  ctx.shadowOffsetY = 4 * esc;

  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, rad);
  ctx.fillStyle = focado ? 'rgba(250, 250, 250, 0.96)' : 'rgba(10, 10, 12, 0.72)';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.3 * esc;
  ctx.strokeStyle = focado ? '#ffffff' : 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();

  ctx.fillStyle = focado ? '#09090b' : '#fafafa';
  ctx.font = `600 ${Math.round(13 * esc)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Lote ${lote.idx + 1} · + Fundar`, cx, py + ph / 2 + 0.5 * esc);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

// Retrocompatibilidade
export const criarCanvasMundoEstatico = criarCanvasCidadeBase;

// ============================================================================
// DETALHES DINÂMICOS POR EDIFÍCIO ABERTO (60 FPS)
// ============================================================================

export function desenharDetalhesDinamicosPredio(ctx, t = 0, geom, agentesDoPredio = []) {
  if (!geom) return;
  const tick = (t / 160) | 0;
  const sm = geom.salasMundo;

  if (sm.copa) {
    const rc = sm.copa;
    for (let i = 0; i < 3; i++) {
      const fase = ((t / 95) + i * 4.2) % 13;
      const vy = rc.y + 15 - fase;
      const vx = rc.x + 84 + i * 6 + Math.sin(t / 240 + i) * 1.5;
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0.08, 0.48 - fase * 0.032).toFixed(2)})`;
      ctx.fillRect(vx | 0, vy | 0, 3, 4);
    }
    R(ctx, (tick % 4 === 0) ? '#fde047' : '#ef4444', rc.x + 81, rc.y + 21, 3, 3);
  }

  if (sm.lounge) {
    const rl = sm.lounge;
    const arcX = rl.x + 181, arcY = rl.y + 18;
    R(ctx, (tick % 2 === 0) ? '#0ea5e9' : '#2563eb', arcX + 3, arcY + 3, 14, 8);
    R(ctx, '#fde047', arcX + 5 + ((tick + 2) % 9), arcY + 8, 3, 2);
  }

  if (sm.qa) {
    const rq = sm.qa, colAtiva = (tick >> 1) % 10;
    for (let row = 0; row < 2; row++) R(ctx, '#6ee7b7', rq.x + 20 + colAtiva * 12, rq.y + 11 + row * 7, 9, 5);
  }

  if (sm.dados) {
    const rd = sm.dados;
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const rkX = rd.x + 18 + rIdx * 66;
      for (let s = 0; s < 5; s++) {
        R(ctx, (((tick + s * 3 + rIdx * 2) % 5) !== 0) ? '#38bdf8' : '#1e3a8a', rkX + 8, rd.y + 12 + s * 6, 4, 2);
      }
    }
  }

  if (sm.entrega) {
    const re = sm.entrega, estagio = ((t / 650) | 0) % 3;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    ctx.strokeRect([re.x + 22, re.x + 67, re.x + 112][estagio] - 1, re.y + 11, 32, 14);
  }

  if (sm.devops) {
    const rv = sm.devops;
    for (let wx = 0; wx < 52; wx += 4) {
      const hOnda = 12 + Math.round(Math.sin(t / 180 + wx * 0.25) * 5);
      R(ctx, '#34d399', rv.x + 18 + wx, rv.y + 6 + hOnda, 3, 2);
    }
  }

  const coresCodigo = ['#34d399', '#38bdf8', '#fbbf24', '#c084fc', '#fb7185'];
  for (const a of agentesDoPredio) {
    const ativo = (a.estado === 'trabalhando' || a.statusTipo === 'work') && !a.walk;
    if (!ativo || !a.mesa || Math.hypot(a.mesa[0] - a.x, a.mesa[1] - a.y) > 14) continue;
    const cx = a.mesa[0], passo = ((t / 190) + cx) | 0;
    if (a.papel === 'lider' || a.sala === 'presidencia') {
      const my = a.mesa[1] + 6;
      R(ctx, '#38bdf8', cx - 32, my + 8, 10 + (passo % 12), 2);
      R(ctx, '#34d399', cx + 8, my + 8, 12 + ((passo + 5) % 10), 2);
    } else {
      const deskY = a.mesa[1] - 34;
      R(ctx, coresCodigo[passo % coresCodigo.length], cx - 19, deskY + 5, 7 + (passo % 8), 2);
      R(ctx, coresCodigo[(passo + 2) % coresCodigo.length], cx + 5, deskY + 5, 6 + ((passo + 3) % 9), 2);
    }
  }
}

export const desenharDetalhesDinamicosSetores = desenharDetalhesDinamicosPredio;

// ============================================================================
// NAVEGAÇÃO POR PORTAS E POSICIONAMENTO MULTI-PRÉDIO
// ============================================================================

export function calcularRotaNoPredio(x1, y1, x2, y2, geom) {
  if (Math.hypot(x2 - x1, y2 - y1) < 8 || !geom) return [[x2, y2]];
  const salas = Object.values(geom.salasMundo);
  const achar = (px, py) => salas.find(r => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) || null;
  const salaDe = achar(x1, y1), salaPara = achar(x2, y2);
  if (salaDe && salaDe === salaPara) return [[x2, y2]];

  const cy = geom.corredorY;
  const pts = [];
  if (salaDe) {
    pts.push([salaDe.portaX, salaDe.linha === 0 ? salaDe.portaY - 14 : salaDe.portaY + 18]);
    pts.push([salaDe.portaX, cy]);
  } else {
    pts.push([x1, cy]);
  }
  if (salaPara) {
    pts.push([salaPara.portaX, cy]);
    pts.push([salaPara.portaX, salaPara.linha === 0 ? salaPara.portaY - 14 : salaPara.portaY + 18]);
  }
  pts.push([x2, y2]);
  return pts;
}

export const calcularRota = calcularRotaNoPredio;

export function atribuirPosicoesAgentesCidade(agentesMap, listaProjetos = []) {
  const idsVivos = new Set();

  for (const proj of listaProjetos) {
    const geom = obterGeometriaPredio(proj.lote, proj.porte);
    const ox = geom.lote.x + geom.offsetX, oy = geom.lote.y + geom.offsetY;
    const contadoresSala = {};
    let idxCopa = 0, idxCama = 0;

    for (const s of (proj.agentes || [])) {
      idsVivos.add(s.id);
      const r = geom.salasMundo[s.sala] || geom.salasMundo.core || Object.values(geom.salasMundo)[0];
      let mesa;
      if (s.papel === 'lider' || s.sala === 'presidencia') {
        mesa = [r.x + 187, r.y + 118];
      } else {
        const idx = contadoresSala[s.sala] || 0;
        contadoresSala[s.sala] = idx + 1;
        const slot = SLOTS_MESA[idx % SLOTS_MESA.length];
        mesa = [r.x + slot.dx, r.y + slot.dy + 12];
      }
      const copa = SLOTS_COPA[idxCopa++ % SLOTS_COPA.length];
      const cama = SLOTS_CAMA[idxCama++ % SLOTS_CAMA.length];

      let a = agentesMap[s.id];
      if (!a) {
        a = agentesMap[s.id] = { x: mesa[0], y: mesa[1], q: [], wait: 0, carry: 0, walk: 0 };
      } else if ((a.sala !== s.sala || a.lote !== proj.lote) && !a.walk) {
        a.x = mesa[0]; a.y = mesa[1]; a.q = [];
      }
      Object.assign(a, s);
      a.projetoId = proj.id;
      a.lote = proj.lote;
      a.mesa = mesa;
      a.pontoVisita = (s.papel === 'lider' || s.sala === 'presidencia') ? [r.x + 187, r.y + 184] : null;
      a.postoCopa = [ox + copa.x, oy + copa.y];
      a.cama = [ox + cama.x, oy + cama.y];
    }
  }

  for (const id of Object.keys(agentesMap)) {
    if (!idsVivos.has(id)) delete agentesMap[id];
  }
}

export const atribuirPosicoesAgentes = atribuirPosicoesAgentesCidade;

// ============================================================================
// SPRITES DE PERSONAGENS EM PIXEL ART 16-BIT COM SOMBREAMENTO REFINADO
// ============================================================================

export function desenharSpritePersonagem(ctx, X, Y, v = {}, op = {}) {
  const pele = v.pele || '#f1c29b';
  const peleEscura = ajustarTom(pele, -22);
  const cabelo = v.cabelo || '#2c221e';
  const cabeloClaro = ajustarTom(cabelo, 34);
  const cabeloEscuro = ajustarTom(cabelo, -22);
  const camisa = v.camisa || '#3b82f6';
  const camisaClara = ajustarTom(camisa, 28);
  const camisaEscura = ajustarTom(camisa, -26);
  const estilo = Number(v.estilo ?? 0);
  const acessorio = v.acessorio || 'nenhum';
  const { dormindo = false, andando = false, trabalhando = false, lider = false, t = 0 } = op;

  if (dormindo) {
    R(ctx, camisa, X - 4, Y - 6, 22, 12);
    R(ctx, camisaClara, X - 4, Y - 6, 20, 2);
    R(ctx, camisaEscura, X - 4, Y + 4, 22, 2);
    R(ctx, pele, X - 16, Y - 8, 13, 13);
    R(ctx, peleEscura, X - 6, Y - 8, 2, 13);
    R(ctx, cabelo, X - 18, Y - 9, 8, 14);
    R(ctx, cabeloClaro, X - 17, Y - 7, 2, 8);
    R(ctx, '#1e1b18', X - 11, Y - 3, 4, 1);
    return;
  }

  const passo = andando ? Math.sin(t / 85) * 2.5 : 0;
  const digita = trabalhando ? Math.sin(t / 70) * 1.5 : 0;

  // Sombra elíptica suave no chão
  ctx.fillStyle = 'rgba(0,0,0,0.26)';
  ctx.beginPath();
  ctx.ellipse(X, Y + 3, 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Calça de alfaiataria + Sapatos com brilho na ponta
  R(ctx, '#252b3b', X - 6, Y - 5 + passo, 5, 5);
  R(ctx, '#1b202e', X - 3, Y - 5 + passo, 2, 5);
  R(ctx, '#141720', X - 6, Y + passo, 5, 2);
  R(ctx, '#3f475c', X - 5, Y + passo, 2, 1);

  R(ctx, '#252b3b', X + 1, Y - 5 - passo, 5, 5);
  R(ctx, '#1b202e', X + 1, Y - 5 - passo, 2, 5);
  R(ctx, '#141720', X + 1, Y - passo, 5, 2);
  R(ctx, '#3f475c', X + 3, Y - passo, 2, 1);

  // Tronco / Camisa ou Blazer com luz de ombro, sombra lateral e gola
  R(ctx, camisa, X - 8, Y - 19, 16, 15);
  R(ctx, camisaClara, X - 8, Y - 19, 14, 2);
  R(ctx, camisaEscura, X + 5, Y - 17, 3, 13);
  R(ctx, camisaEscura, X - 8, Y - 6, 16, 2);
  // Gola de camisa social branca
  R(ctx, '#f8fafc', X - 3, Y - 19, 6, 3);
  if (lider) {
    // Lapela executiva sutil + broche dourado
    R(ctx, camisaEscura, X - 4, Y - 17, 2, 7);
    R(ctx, camisaEscura, X + 2, Y - 17, 2, 7);
    R(ctx, '#fde047', X + 4, Y - 15, 2, 2);
  }
  if (acessorio === 'gravata' || lider) {
    R(ctx, lider ? '#ca8a04' : '#991b1b', X - 1, Y - 17, 2, 2);
    R(ctx, lider ? '#facc15' : '#ef4444', X - 1, Y - 15, 2, 7);
  }

  // Braços e mãos articulados
  R(ctx, camisa, X - 11, Y - 18 + digita, 3, 10);
  R(ctx, camisaClara, X - 11, Y - 18 + digita, 2, 2);
  R(ctx, camisaEscura, X + 8, Y - 18 - digita, 3, 10);
  R(ctx, camisa, X + 8, Y - 18 - digita, 2, 8);
  R(ctx, pele, X - 11, Y - 9 + digita, 3, 3);
  R(ctx, pele, X + 8, Y - 9 - digita, 3, 3);

  // Pescoço sombreado e rosto
  R(ctx, peleEscura, X - 3, Y - 20, 6, 2);
  R(ctx, pele, X - 8, Y - 34, 16, 15);
  R(ctx, peleEscura, X + 6, Y - 32, 2, 12);
  R(ctx, peleEscura, X - 8, Y - 21, 16, 1);
  // Orelhas sutis
  R(ctx, peleEscura, X - 9, Y - 28, 1, 3);
  R(ctx, peleEscura, X + 8, Y - 28, 1, 3);

  // Cabelo com volume, sombra na base e highlight de 1-2px
  R(ctx, cabelo, X - 9, Y - 37, 18, 6);
  R(ctx, cabeloEscuro, X - 8, Y - 32, 16, 1);
  R(ctx, cabeloClaro, X - 5, Y - 36, 8, 2);

  if (estilo === 0) {
    R(ctx, cabelo, X - 9, Y - 34, 3, 6);
    R(ctx, cabelo, X + 6, Y - 34, 3, 5);
    R(ctx, cabeloClaro, X - 7, Y - 35, 3, 1);
  } else if (estilo === 1) {
    R(ctx, cabelo, X - 7, Y - 40, 5, 3);
    R(ctx, cabelo, X + 1, Y - 40, 5, 3);
    R(ctx, cabeloClaro, X - 6, Y - 39, 3, 1);
    R(ctx, cabeloClaro, X + 2, Y - 39, 3, 1);
    R(ctx, cabelo, X - 9, Y - 34, 2, 6);
  } else if (estilo === 2) {
    R(ctx, cabelo, X - 10, Y - 35, 4, 14);
    R(ctx, cabelo, X + 6, Y - 35, 4, 14);
    R(ctx, cabeloEscuro, X - 10, Y - 24, 4, 3);
    R(ctx, cabeloEscuro, X + 6, Y - 24, 4, 3);
    R(ctx, cabeloClaro, X - 9, Y - 33, 2, 5);
  } else {
    R(ctx, cabelo, X - 8, Y - 40, 14, 4);
    R(ctx, cabeloClaro, X - 5, Y - 39, 8, 2);
    R(ctx, cabelo, X - 9, Y - 34, 3, 7);
  }

  // Olhos expressivos com brilho ocular 1px
  const pisca = ((t + X * 17) % 3800) < 110;
  if (pisca) {
    R(ctx, '#1e1b18', X - 5, Y - 26, 3, 1);
    R(ctx, '#1e1b18', X + 2, Y - 26, 3, 1);
  } else {
    R(ctx, '#1e1b18', X - 5, Y - 27, 3, 3);
    R(ctx, '#1e1b18', X + 2, Y - 27, 3, 3);
    R(ctx, '#ffffff', X - 5, Y - 27, 1, 1);
    R(ctx, '#ffffff', X + 2, Y - 27, 1, 1);
  }

  // Acessórios 100% compatíveis
  if (acessorio === 'oculos') {
    R(ctx, 'rgba(186, 230, 253, 0.38)', X - 6, Y - 28, 4, 4);
    R(ctx, 'rgba(186, 230, 253, 0.38)', X + 2, Y - 28, 4, 4);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(X - 6.5, Y - 28.5, 5, 5);
    ctx.strokeRect(X + 1.5, Y - 28.5, 5, 5);
    R(ctx, '#111827', X - 1, Y - 27, 2, 1);
  } else if (acessorio === 'bigode') {
    R(ctx, cabelo, X - 4, Y - 22, 8, 2);
    R(ctx, cabeloEscuro, X - 3, Y - 21, 6, 1);
  } else if (acessorio === 'headset') {
    R(ctx, '#1e293b', X - 9, Y - 38, 18, 2);
    R(ctx, '#111827', X - 10, Y - 31, 2, 8);
    R(ctx, '#111827', X + 8, Y - 31, 2, 8);
    R(ctx, '#38bdf8', X - 10, Y - 28, 1, 3);
    R(ctx, '#38bdf8', X + 9, Y - 28, 1, 3);
    R(ctx, '#38bdf8', X + 5, Y - 23, 4, 2);
  }
}

const cacheRetratos = new Map();
export function gerarRetratoDataURL(id, visual) {
  const chave = id + ':' + JSON.stringify(visual || {});
  if (cacheRetratos.has(chave)) return cacheRetratos.get(chave);
  const c = document.createElement('canvas');
  c.width = 36;
  c.height = 36;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  R(ctx, '#1e2536', 0, 0, 36, 36);
  R(ctx, '#283248', 2, 2, 32, 32);
  ctx.save();
  ctx.translate(18, 41);
  ctx.scale(1.08, 1.08);
  desenharSpritePersonagem(ctx, 0, 0, visual, { t: 500 });
  ctx.restore();
  const url = c.toDataURL();
  cacheRetratos.set(chave, url);
  return url;
}

// ============================================================================
// CICLO REAL DO SOL & ILUMINAÇÃO DIA/NOITE CONTÍNUA (5 FASES · 60 FPS)
// ============================================================================

function lerp(a, b, t) { return a + (b - a) * Math.max(0, Math.min(1, t)); }
function lerpRgba(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  return `rgba(${Math.round(lerp(c1[0], c2[0], k))},${Math.round(lerp(c1[1], c2[1], k))},${Math.round(lerp(c1[2], c2[2], k))},${lerp(c1[3], c2[3], k).toFixed(3)})`;
}

export function obterEstadoSolar(modo = 'auto', agora = new Date()) {
  let horaNum = agora.getHours() + agora.getMinutes() / 60 + agora.getSeconds() / 3600;
  if (modo === 'manha') horaNum = 8.25;
  else if (modo === 'tarde') horaNum = 17.25;
  else if (modo === 'noite') horaNum = 21.75;

  const hh = String(Math.floor(horaNum) % 24).padStart(2, '0');
  const mm = String(Math.floor((horaNum % 1) * 60)).padStart(2, '0');
  const horaFmt = `${hh}:${mm}`;

  // Sombras solares: longas para oeste de manhã, curtas ao meio-dia, longas para leste no fim de tarde
  const diaProgresso = Math.max(0, Math.min(1, (horaNum - 5.5) / 13.5)); // 05:30 -> 19:00
  const ehDiaSol = horaNum >= 5.5 && horaNum <= 19.25;
  const sunDx = ehDiaSol ? lerp(-34, 38, diaProgresso) : 14;
  const sunDy = ehDiaSol ? lerp(20, 10, Math.sin(diaProgresso * Math.PI)) : 16;

  // 5 fases contínuas
  const cNoite = [10, 15, 34, 0.56];
  const cAmanhecer = [251, 146, 120, 0.16];
  const cDia = [15, 23, 42, 0.03];
  const cTarde = [245, 130, 56, 0.22];
  const cCrepusculo = [30, 34, 82, 0.42];

  let fase = 'Noite', tintColor = lerpRgba(cNoite, cNoite, 0), night = 1, golden = 0, shadowAlpha = 0.22;

  if (horaNum >= 5.5 && horaNum < 7.5) {
    // 1. Amanhecer (05:30 - 07:30)
    const k = (horaNum - 5.5) / 2.0;
    fase = 'Amanhecer';
    tintColor = k < 0.5 ? lerpRgba(cNoite, cAmanhecer, k * 2) : lerpRgba(cAmanhecer, cDia, (k - 0.5) * 2);
    night = Math.max(0, 1 - k * 1.6);
    golden = Math.sin(k * Math.PI) * 0.75;
    shadowAlpha = lerp(0.24, 0.34, k);
  } else if (horaNum >= 7.5 && horaNum < 15.5) {
    // 2. Dia (07:30 - 15:30)
    fase = 'Dia';
    tintColor = lerpRgba(cDia, cDia, 0);
    night = 0;
    golden = 0;
    shadowAlpha = 0.32;
  } else if (horaNum >= 15.5 && horaNum < 18.25) {
    // 3. Fim de Tarde / Golden Hour (15:30 - 18:15)
    const k = (horaNum - 15.5) / 2.75;
    fase = 'Fim de tarde';
    tintColor = lerpRgba(cDia, cTarde, k);
    night = Math.max(0, (k - 0.65) * 0.45);
    golden = Math.sin(k * Math.PI * 0.85);
    shadowAlpha = lerp(0.32, 0.42, k);
  } else if (horaNum >= 18.25 && horaNum < 19.5) {
    // 4. Crepúsculo (18:15 - 19:30)
    const k = (horaNum - 18.25) / 1.25;
    fase = 'Crepúsculo';
    tintColor = k < 0.5 ? lerpRgba(cTarde, cCrepusculo, k * 2) : lerpRgba(cCrepusculo, cNoite, (k - 0.5) * 2);
    night = lerp(0.16, 1, k);
    golden = Math.max(0, (1 - k * 1.8) * 0.65);
    shadowAlpha = lerp(0.40, 0.24, k);
  } else {
    // 5. Noite (19:30 - 05:30)
    fase = 'Noite';
    tintColor = lerpRgba(cNoite, cNoite, 0);
    night = 1;
    golden = 0;
    shadowAlpha = 0.22;
  }

  return { fase, horaFmt, horaNum, sunDx, sunDy, shadowAlpha, tintColor, night, golden };
}

export function desenharSombrasDinamicasCidade(ctx, solar, projetos = []) {
  if (!solar) return;
  ctx.save();
  ctx.fillStyle = `rgba(6, 10, 18, ${solar.shadowAlpha.toFixed(3)})`;
  for (const p of CIDADE_ILUM_META.predios) {
    const dx = solar.sunDx * p.altura;
    const dy = solar.sunDy * p.altura;
    ctx.fillRect(p.x + dx, p.y + dy, p.w, p.h);
  }
  for (const proj of projetos) {
    const geom = obterGeometriaPredio(proj.lote, proj.porte);
    const b = geom.predioBox;
    ctx.fillRect(b.x + solar.sunDx * 1.4, b.y + solar.sunDy * 1.4, b.w, b.h);
  }
  ctx.restore();
}

export function desenharIluminacaoEAnimacoesCidade(ctx, t, solar, cidade) {
  if (!solar) return;

  // 1. Animação suave de água nas fontes das praças e rotatórias (60fps)
  ctx.save();
  for (let i = 0; i < CIDADE_ILUM_META.fontes.length; i++) {
    const f = CIDADE_ILUM_META.fontes[i];
    const phase = ((t * 0.0008 + i * 0.37) % 1);
    ctx.strokeStyle = `rgba(224, 242, 254, ${(0.55 * (1 - phase)).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(f.cx, f.cy, 4 + phase * (f.r - 4), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Realce quente nos telhados no Amanhecer / Golden Hour
  if (solar.golden > 0.05) {
    ctx.save();
    ctx.fillStyle = `rgba(253, 186, 116, ${(0.18 * solar.golden).toFixed(3)})`;
    for (const p of CIDADE_ILUM_META.predios) {
      ctx.fillRect(p.x + 6, p.y + 6, p.w - 12, 4);
    }
    ctx.restore();
  }

  // 3. Banho atmosférico contínuo do horário (Amanhecer / Dia / Golden Hour / Crepúsculo / Noite)
  ctx.save();
  ctx.fillStyle = solar.tintColor;
  ctx.fillRect(-MAP_PAD_X, -MAP_PAD_Y, cidade.larguraTotal, cidade.alturaTotal);
  ctx.restore();

  // 4. Luzes urbanas noturnas e de crepúsculo (janelas orgânicas estáveis + halos aditivos dos postes)
  if (solar.night > 0.04) {
    const n = solar.night;
    ctx.save();
    // Janelas acesas de forma orgânica (seed fixa por janela — nunca piscam)
    for (const p of CIDADE_ILUM_META.predios) {
      for (const j of p.janelas) {
        if (j.seed < 0.36) continue; // ~36% ficam apagadas para naturalidade
        const quente = j.seed > 0.56;
        ctx.fillStyle = quente
          ? `rgba(253, 224, 130, ${(0.88 * n).toFixed(3)})`
          : `rgba(186, 230, 253, ${(0.68 * n).toFixed(3)})`;
        ctx.fillRect(j.x, j.y, j.w, j.h);
      }
    }
    // Halos radiais quentes nos postes iluminando calçadas e faixas
    ctx.globalCompositeOperation = 'lighter';
    for (const ps of CIDADE_ILUM_META.postes) {
      const r = 115;
      const g = ctx.createRadialGradient(ps.x, ps.y, 3, ps.x, ps.y, r);
      g.addColorStop(0, `rgba(254, 240, 138, ${(0.42 * n).toFixed(3)})`);
      g.addColorStop(0.35, `rgba(251, 191, 36, ${(0.18 * n).toFixed(3)})`);
      g.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ps.x, ps.y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
