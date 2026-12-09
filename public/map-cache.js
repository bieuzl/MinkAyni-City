// Camadas estáticas do mapa urbano e alocação dos canvases auxiliares.
export function criarCanvasAuxiliar(largura, altura) {
  if (typeof OffscreenCanvas === 'function') {
    try {
      const canvas = new OffscreenCanvas(largura, altura);
      if (canvas.getContext('2d')) return canvas;
    } catch {}
  }
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  return canvas;
}

function R(ctx, cor, x, y, w, h) {
  ctx.fillStyle = cor;
  ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
}

// Pré-renderização da Base Urbana da Cidade (ruas, cruzamentos, calçadas, rotatória central e parques)
function criarCanvasCidadeBase(cidade, meta) {
  const { largura, altura, lotes, pracas, viasVerticais, viasHorizontais } = cidade;
  const escala = escalaCanvasUrbano(largura, altura, 1);
  const c = criarCanvasAuxiliar(Math.ceil(largura * escala), Math.ceil(altura * escala));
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
    meta.fontes.push({ cx, cy, r: 20 });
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
      meta.postes.push({ x: px, y: py - 22 });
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

function criarCanvasEntornoUrbano(cidade, meta) {
  const { largura, altura, larguraTotal, alturaTotal, viasVerticais, viasHorizontais } = cidade;
  const padX = (larguraTotal - largura) / 2, padY = (alturaTotal - altura) / 2;
  const S = escalaCanvasUrbano(larguraTotal, alturaTotal, 0.5);
  const W = Math.ceil(larguraTotal * S);
  const H = Math.ceil(alturaTotal * S);
  const c = criarCanvasAuxiliar(W, H);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const rect = (cor, wx, wy, ww, wh) => {
    ctx.fillStyle = cor;
    ctx.fillRect(((wx + padX) * S) | 0, ((wy + padY) * S) | 0, Math.max(1, (ww * S) | 0), Math.max(1, (wh * S) | 0));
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
    meta.predios.push({ x: wx, y: wy, w: bw, h: bh, altura: 0.72, janelas });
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

    meta.predios.push({ x: wx, y: wy, w: bw, h: bh, altura: 1.15, janelas });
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
    meta.fontes.push({ cx, cy, r: 22 });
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
      let bx0 = (viaOeste ? viaOeste.x + viaOeste.w : -padX) + 24;
      let bx1 = (vEstradas[ix]?.x ?? largura + padX) - 24;
      let by0 = (viaNorte ? viaNorte.y + viaNorte.h : -padY) + 24;
      let by1 = (hEstradas[iy]?.y ?? altura + padY) - 24;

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
    rect('#333842', x, -padY, w, alturaTotal);
    for (let y = -padY + 30; y < altura + padY; y += 72) {
      rect('rgba(226,232,240,0.45)', x + w / 2 - 2, y, 4, 34);
    }
  }
  for (const { y, h } of hEstradas) {
    rect('#333842', -padX, y, larguraTotal, h);
    rect('#282d35', -padX, y, larguraTotal, 4);
    rect('#282d35', -padX, y + h - 4, larguraTotal, 4);
    const my = y + h / 2;
    for (let x = -padX + 24; x < largura + padX; x += 72) {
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
  const margemX = Math.round(padX * S);
  const margemY = Math.round(padY * S);
  const cityW = Math.round(largura * S);
  const cityH = Math.round(altura * S);
  ctx.save();
  ctx.fillStyle = 'rgba(9, 11, 15, 0.24)';
  ctx.fillRect(0, 0, W, Math.max(0, margemY - 6));
  ctx.fillRect(0, margemY + cityH + 6, W, margemY);
  ctx.fillRect(0, Math.max(0, margemY - 6), Math.max(0, margemX - 6), cityH + 12);
  ctx.fillRect(margemX + cityW + 6, Math.max(0, margemY - 6), margemX, cityH + 12);
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.30, W / 2, H / 2, Math.max(W, H) * 0.60);
  vg.addColorStop(0, 'rgba(9, 9, 11, 0)');
  vg.addColorStop(0.72, 'rgba(9, 9, 11, 0.28)');
  vg.addColorStop(1, 'rgba(9, 9, 11, 0.64)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  return c;
}

function embalarCamada(canvas, x, y, w, h) {
  return { canvas, x, y, w, h, escalaX: canvas.width / w, escalaY: canvas.height / h };
}

export function desenharCamadaMapa(ctx, camada, vista) {
  const { canvas, x, y, w, h, escalaX, escalaY } = camada;
  const sx = Math.max(0, Math.floor((vista.x - x) * escalaX));
  const sy = Math.max(0, Math.floor((vista.y - y) * escalaY));
  const fimX = Math.min(canvas.width, Math.ceil((vista.x + vista.w - x) * escalaX));
  const fimY = Math.min(canvas.height, Math.ceil((vista.y + vista.h - y) * escalaY));
  const sw = fimX - sx, sh = fimY - sy;
  if (sw <= 0 || sh <= 0) return;
  if (sw === canvas.width && sh === canvas.height) {
    ctx.drawImage(canvas, x, y, w, h);
  } else {
    ctx.drawImage(canvas, sx, sy, sw, sh, x + sx / escalaX, y + sy / escalaY, sw / escalaX, sh / escalaY);
  }
}

function criarLuzesUrbanas(cidade, meta, x, y) {
  const w = cidade.larguraTotal, h = cidade.alturaTotal;
  const escala = escalaCanvasUrbano(w, h, 0.4);
  const janelas = criarCanvasAuxiliar(Math.ceil(w * escala), Math.ceil(h * escala));
  const postes = criarCanvasAuxiliar(janelas.width, janelas.height);
  const janelaCtx = janelas.getContext('2d'), posteCtx = postes.getContext('2d');
  for (const ctx of [janelaCtx, posteCtx]) {
    const sx = ctx.canvas.width / w, sy = ctx.canvas.height / h;
    ctx.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
  }
  for (const p of meta.predios) {
    for (const j of p.janelas) {
      if (j.seed < 0.36) continue;
      const cor = j.seed > 0.56 ? 'rgba(253, 224, 130, 0.88)' : 'rgba(186, 230, 253, 0.68)';
      R(janelaCtx, cor, j.x, j.y, j.w, j.h);
    }
  }
  for (const ps of meta.postes) {
    const r = 115;
    const g = posteCtx.createRadialGradient(ps.x, ps.y, 3, ps.x, ps.y, r);
    g.addColorStop(0, 'rgba(254, 240, 138, 0.42)');
    g.addColorStop(0.35, 'rgba(251, 191, 36, 0.18)');
    g.addColorStop(1, 'rgba(251, 191, 36, 0)');
    posteCtx.fillStyle = g;
    posteCtx.beginPath(); posteCtx.arc(ps.x, ps.y, r, 0, Math.PI * 2); posteCtx.fill();
  }
  return { janelas: embalarCamada(janelas, x, y, w, h), postes: embalarCamada(postes, x, y, w, h) };
}

export function criarCacheMapa() {
  let qtdLotes, temaAtual, faseAtual, camadas;
  const basesLotes = new Map();

  function obterCamadas(cidade, fase, tema) {
    const { lotes, largura, altura, larguraTotal, alturaTotal } = cidade;
    const x = (largura - larguraTotal) / 2, y = (altura - alturaTotal) / 2;
    if (lotes.length !== qtdLotes || tema !== temaAtual) {
      const meta = { predios: [], postes: [], fontes: [] };
      const base = criarCanvasCidadeBase(cidade, meta);
      const entorno = criarCanvasEntornoUrbano(cidade, meta);
      camadas = {
        base: embalarCamada(base, 0, 0, largura, altura),
        entorno: embalarCamada(entorno, x, y, larguraTotal, alturaTotal),
        meta,
        luzes: null
      };
      if (tema !== temaAtual) basesLotes.clear();
      qtdLotes = lotes.length;
      temaAtual = tema;
      faseAtual = undefined;
    }
    if (fase !== faseAtual) {
      camadas.luzes = fase === 'Dia' ? null : criarLuzesUrbanas(cidade, camadas.meta, x, y);
      faseAtual = fase;
    }
    return camadas;
  }

  function desenharTerrenoDisponivel(ctx, lote, focado, zoom, solar) {
    if (!basesLotes.has(focado)) {
      const base = criarCanvasAuxiliar(lote.w, lote.h);
      pintarBaseTerreno(base.getContext('2d'), lote.w, lote.h, focado);
      basesLotes.set(focado, base);
    }
    ctx.drawImage(basesLotes.get(focado), lote.x, lote.y);
    desenharSinalizacaoTerreno(ctx, lote, focado, zoom, solar);
  }

  return { obterCamadas, desenharTerrenoDisponivel };
}

function pintarBaseTerreno(ctx, largura, altura, focado) {
  const x = 210, y = 124, w = largura - 420, h = altura - 210;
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
  const cx = largura / 2, cy = altura / 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy + 26);
  ctx.stroke();

  for (const [mx, my] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    R(ctx, 'rgba(0, 0, 0, 0.34)', mx - 6, my - 3, 16, 14);
    R(ctx, focado ? '#fafafa' : '#d6d0c4', mx - 8, my - 8, 16, 16);
    R(ctx, focado ? '#09090b' : '#57534e', mx - 4, my - 4, 8, 8);
  }
}

function desenharSinalizacaoTerreno(ctx, lote, focado, zoom, solar) {
  const { night } = solar;
  const cx = lote.x + lote.w / 2, cy = lote.y + lote.h / 2;
  ctx.save();
  if (night > 0.06) {
    const x = lote.x + 210, y = lote.y + 124, w = lote.w - 420, h = lote.h - 210;
    for (const [mx, my] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
      const g = ctx.createRadialGradient(mx, my, 2, mx, my, 46);
      g.addColorStop(0, `rgba(254, 240, 138, ${(0.42 * night).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(251, 191, 36, ${(0.16 * night).toFixed(3)})`);
      g.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(mx, my, 46, 0, Math.PI * 2); ctx.fill();
      if (night > 0.15) R(ctx, '#fde68a', mx - 4, my - 4, 8, 8);
    }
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
