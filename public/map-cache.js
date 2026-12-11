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

export const TAMANHO_TILE_MAPA = 1024;
const LIMITE_TILES = 20;
const RAIO_POSTE = 102;
const MARGEM_SOMBRA = 210;

function registrarSombra(meta, vista, x, y, w, h, altura) {
  const sombra = { x, y, w, h, altura };
  if (intersecta(sombra, vista, MARGEM_SOMBRA)) meta.sombras.push(sombra);
}

function intersecta(a, b, margem = 0) {
  return a.x + a.w + margem > b.x && a.x - margem < b.x + b.w &&
    a.y + a.h + margem > b.y && a.y - margem < b.y + b.h;
}

function pintarLotes(ctx, lotes, vista, meta, detalhado) {
  // Árvore detalhada top-down com 3 variações de copa + sombra suave
  const desenharArvoreTopDown = (tx, ty, variacao = 0) => {
    registrarSombra(meta, vista, tx - 14, ty - 10, 28, 19, .38);
    ctx.fillStyle = 'rgba(10, 22, 12, 0.19)';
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

  // Calçadas ladrilhadas, meio-fio e gramado dos lotes
  for (const lt of lotes) {
    if (!intersecta(lt, vista, 28)) continue;
    // Sombra/meio-fio externo
    R(ctx, '#7e786e', lt.x - 24, lt.y - 22, lt.w + 48, lt.h + 48);
    R(ctx, '#c8c2b6', lt.x - 20, lt.y - 18, lt.w + 40, lt.h + 40);
    // Juntas discretas de ladrilho na calçada
    ctx.fillStyle = 'rgba(80, 74, 66, 0.16)';
    for (let sx = lt.x - 16; detalhado && sx < lt.x + lt.w + 18; sx += 28) {
      ctx.fillRect(sx, lt.y - 18, 1, 18);
      ctx.fillRect(sx, lt.y + lt.h, 1, 22);
    }
    for (let sy = lt.y - 14; detalhado && sy < lt.y + lt.h + 18; sy += 28) {
      ctx.fillRect(lt.x - 20, sy, 20, 1);
      ctx.fillRect(lt.x + lt.w, sy, 20, 1);
    }
    // Borda interna do canteiro
    R(ctx, '#8e887d', lt.x - 2, lt.y - 2, lt.w + 4, lt.h + 4);
    // Gramado natural do terreno (3 tons suaves + tufinhos + florzinhas pontuais)
    R(ctx, '#4d7745', lt.x, lt.y, lt.w, lt.h);
    for (let ly = lt.y + Math.max(0, Math.floor((vista.y - lt.y) / 28)) * 28; detalhado && ly < vista.y + vista.h && ly < lt.y + lt.h; ly += 28) {
      for (let lx = lt.x + Math.max(0, Math.floor((vista.x - lt.x) / 28)) * 28; lx < vista.x + vista.w && lx < lt.x + lt.w; lx += 28) {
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

  // Postes delicados + aglomerados orgânicos de vegetação nos cantos dos quarteirões (zero "fila de soldados")
  for (const lt of lotes) {
    if (!intersecta(lt, vista, MARGEM_SOMBRA)) continue;
    for (let px = lt.x + 220; px < lt.x + lt.w - 160; px += 440) {
      const py = lt.y + lt.h - 4;
      R(ctx, 'rgba(0,0,0,0.24)', px + 2, py - 2, 12, 4);
      R(ctx, '#272c38', px - 2, py - 24, 4, 26);
      R(ctx, '#fef3c7', px - 4, py - 27, 8, 4);
      meta.postes.push({ x: px, y: py - 22 });
      registrarSombra(meta, vista, px - 2, py - 5, 4, 7, .30);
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
      if (!intersecta({ x: tx, y: ty, w: 0, h: 0 }, vista, MARGEM_SOMBRA)) continue;
      desenharArvoreTopDown(tx, ty, v);
    }
    const arbustos = [
      [lt.x + 148, lt.y + 52], [lt.x + lt.w - 156, lt.y + 52],
      [lt.x + 116, lt.y + lt.h - 46], [lt.x + lt.w - 118, lt.y + lt.h - 46]
    ];
    for (const [ax, ay] of arbustos) {
      if (!intersecta({ x: ax, y: ay, w: 0, h: 0 }, vista, 18)) continue;
      ctx.fillStyle = 'rgba(10, 22, 12, 0.24)';
      ctx.beginPath(); ctx.ellipse(ax + 2, ay + 4, 13, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2d5830';
      ctx.beginPath(); ctx.arc(ax, ay, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#477c45';
      ctx.beginPath(); ctx.arc(ax - 2, ay - 2, 6, 0, Math.PI * 2); ctx.fill();
    }
  }

}

function pintarEntorno(ctx, cidade, vista, meta, detalhado) {
  const { quadras, viasVerticais, viasHorizontais } = cidade;
  const { x, y, w, h } = vista;
  const rect = (cor, wx, wy, ww, wh) => R(ctx, cor, wx, wy, ww, wh);

  R(ctx, '#72946a', x, y, w, h);
  // A textura se ancora nas coordenadas do mundo para casar nas bordas dos tiles.
  if (detalhado) {
    for (let wy = Math.floor(y / 32) * 32; wy < y + h; wy += 32) {
      for (let wx = Math.floor(x / 32) * 32; wx < x + w; wx += 32) {
        const tom = ((wx / 32 * 17 + wy / 32 * 31) ^ (wx >> 7)) & 15;
        if (tom === 0 || tom === 5) rect('#6e9167', wx, wy, 32, 32);
        else if (tom === 2) rect('#849e6e', wx + 6, wy + 8, 12, 6);
        else if (tom === 9) rect('#61865e', wx + 16, wy + 18, 8, 6);
      }
    }
  }

  // Função determinística pseudo-aleatória
  const hash = (a, b, k = 1) => {
    let n = (a * 374761393 + b * 668265263 + k * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };

  // Silhuetas em degraus e luz do noroeste, na mesma escala dos edifícios visitáveis.
  const poligono = (cor, pontos) => {
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.moveTo(...pontos[0]);
    for (let i = 1; i < pontos.length; i++) ctx.lineTo(...pontos[i]);
    ctx.closePath();
    ctx.fill();
  };

  const arvore = (x, y, r, tom) => {
    registrarSombra(meta, vista, x - r * .68, y - r * .46, r * 1.36, r * .58, r / 103);
    const paletas = [
      ['#345847', '#477657', '#659658', '#8bae67'],
      ['#3d5d48', '#5e8050', '#88a85d', '#b0bd76'],
      ['#355a55', '#49796c', '#65977b', '#89ae83'],
      ['#795750', '#ad7168', '#d69887', '#f0bd9f']
    ];
    const [sombra, base, luz, brilho] = paletas[tom];
    rect('#547454', x - r * .65 + 12, y - 2, r * 1.7, r * .42);
    rect('#6b5140', x - r * .12, y - r * .65, r * .25, r * .93);
    // Copas escalonadas com três massas de folhas sobrepostas.
    for (const [dx, dy, k, cor] of [[0, -.7, 1, sombra], [-.18, -.98, .86, base], [-.37, -1.17, .55, luz]]) {
      const cx = x + dx * r, cy = y + dy * r, a = r * k;
      rect(cor, cx - a * .53, cy - a * .88, a * 1.05, a * 1.76);
      rect(cor, cx - a * .83, cy - a * .61, a * 1.66, a * 1.22);
      rect(cor, cx - a, cy - a * .31, a * 2, a * .62);
    }
    rect(brilho, x - r * .66, y - r * 1.46, r * .36, r * .13);
    rect(luz, x + r * .33, y - r * .76, r * .31, r * .14);
  };

  const bosque = (bx, by, bw, bh, passo = 115) => {
    for (let gy = Math.max(by, by + Math.floor((vista.y - by - MARGEM_SOMBRA) / passo) * passo); gy < Math.min(by + bh, vista.y + vista.h + 210); gy += passo) {
      for (let gx = Math.max(bx, bx + Math.floor((vista.x - bx - MARGEM_SOMBRA) / passo) * passo); gx < Math.min(bx + bw, vista.x + vista.w + MARGEM_SOMBRA); gx += passo) {
        const n = hash(gx, gy);
        arvore(gx + passo * (.2 + .55 * n), gy + passo * (.24 + .56 * hash(gy, gx)), passo * (.42 + .27 * n), Math.floor(n * 3));
      }
    }
  };
  const margemX = (cidade.larguraTotal - cidade.largura) / 2;
  const margemY = (cidade.alturaTotal - cidade.altura) / 2;
  bosque(-margemX, -margemY, cidade.larguraTotal, margemY);
  bosque(-margemX, 0, margemX, cidade.altura);
  bosque(cidade.largura, 0, margemX, cidade.altura);
  bosque(-margemX, cidade.altura, cidade.larguraTotal, margemY);

  // A margem varia em passos de 32 unidades. O mesmo perfil atravessa quadras e pontes.
  function orla(wx, wy, bw, bh) {
    bosque(wx + 14, wy + 60, bw - 40, bh * .16, 135);
    const centro = wy + bh * .5;
    for (let sx = Math.max(wx, wx + Math.floor((vista.x - wx) / 32) * 32); sx < Math.min(wx + bw, vista.x + vista.w + 32); sx += 32) {
      const ondula = Math.sin(sx / 690) * bh * .10 + Math.sin(sx / 270) * bh * .035;
      const raio = bh * (.14 + .07 * (1 + Math.cos(sx / 530)));
      const norte = Math.round((centro + ondula - raio) / 10) * 10;
      const sul = Math.round((centro + ondula + raio) / 10) * 10;
      rect('#dbc793', sx, norte - 20, 32, sul - norte + 42);
      rect('#93c7ae', sx, norte, 32, sul - norte);
      rect('#579fa2', sx, norte + 14, 32, sul - norte - 27);
      rect('#438998', sx, norte + 42, 32, sul - norte - 78);
      const n = hash(sx, wy);
      if (n > .35) rect('#6eb1b2', sx, norte + 26 + n * (sul - norte - 60), 18 + n * 37, 4);
      if (n > .7 && (sx - wx) % 96 === 0 && Math.abs(sx - (wx + bw * .55)) > 125)
        meta.reflexos.push({ x: sx, y: norte + 42 + n * (sul - norte - 85), w: 36 + n * 34 });
    }
    const temPonte = bw > 1200 && Math.floor(wx / 1000) % 3 !== 1;
    const ponte = wx + bw * .55;
    if (temPonte) {
      registrarSombra(meta, vista, ponte - 42, wy + bh * .12, 84, bh * .76, .52);
      rect('#8b6850', ponte - 42, wy + bh * .12, 84, bh * .76);
      for (let dy = bh * .12; dy < bh * .87; dy += 18) rect('#d5aa76', ponte - 36, wy + dy, 72, 14);
      rect('#74513f', ponte - 43, wy + bh * .12, 7, bh * .76);
      rect('#74513f', ponte + 36, wy + bh * .12, 7, bh * .76);
    }
    for (const sy of [wy + bh * .09, wy + bh * .92]) {
      rect('#cdbb94', wx, sy, bw, 32);
      for (let ax = wx + 68; ax < wx + bw - 40; ax += 138) {
        if (Math.abs(ax - ponte) > 95) arvore(ax, sy + 28, 46 + hash(ax, sy) * 20, hash(sy, ax) > .78 ? 3 : 1);
      }
    }
  }

  function edificio(px, py, pw, ph, bairro, seed) {
    const n = hash(px, py, seed);
    const casa = bairro === 0, cafe = bairro === 1;
    const bw = Math.round(pw * (.68 + n * .20)), bh = Math.round(ph * (.64 + .17 * hash(py, px)));
    const wx = Math.round(px + (pw - bw) / 2), wy = Math.round(py + (ph - bh) * .46);
    const rodape = wy + bh, fh = Math.round(bh * (casa ? .37 : cafe ? .48 : .55)), frente = rodape - fh;
    const idx = Math.floor(n * 5);
    const telha = ['#a85b4d', '#588482', '#b17b50', '#757391', '#6b849d'][idx];
    const clara = ['#d48768', '#85aba0', '#d6a574', '#a398b0', '#97b0bd'][idx];
    const parede = ['#ead0a1', '#dfb394', '#efdaa9', '#d8c7bb', '#d3d9c4'][idx];
    rect(casa ? '#91aa73' : cafe ? '#cbb599' : '#a9b5aa', px, py, pw, ph);
    rect('#cabd9e', wx + bw * .44, rodape - 4, bw * .14, py + ph - rodape + 5);
    rect('#809075', wx + 15, wy + 20, bw + 5, bh);
    rect('#846f61', wx, wy, bw, bh);
    rect(parede, wx + 6, frente, bw - 12, fh - 8);
    rect('#ae9279', wx + bw - 14, frente, 10, fh);
    const janelas = [];
    const porta = wx + bw * .50;
    const corVidro = casa ? '#4b7276' : '#416976';
    for (let piso = 0; piso < (bairro === 2 ? 2 : 1); piso++) {
      const jy = frente + fh * (piso === 0 ? .19 : .56);
      for (let jx = wx + 24; jx < wx + bw - 38; jx += casa ? 74 : 59) {
        if (Math.abs(jx - porta) < 39) continue;
        const jw = casa ? 33 : 40, jh = Math.min(43, fh * .31);
        rect('#87796a', jx - 4, jy - 4, jw + 8, jh + 9);
        rect(corVidro, jx, jy, jw, jh);
        rect('#93b5ad', jx + 3, jy + 3, jw * .36, jh * .55);
        rect('#e3cfaf', jx + jw * .49, jy, 4, jh);
        rect('#f3dfbb', jx - 6, jy + jh, jw + 12, 5);
        janelas.push({ x: jx + 2, y: jy + 3, w: jw * .40, h: jh - 5, seed: hash(jx, jy) });
      }
    }
    rect('#5b5148', porta - 21, rodape - 62, 42, 60);
    rect('#67868a', porta - 14, rodape - 56, 28, 31);
    rect('#ead8ae', porta - 28, rodape - 4, 56, 8);
    if (casa) {
      // Telhado de quatro águas com cumeeira e chaminé.
      const gauche = wx - 8, droite = wx + bw + 8, ridge = wy + (frente - wy) * .37;
      poligono(telha, [[gauche + 22, wy], [droite - 22, wy], [droite, frente], [gauche, frente]]);
      poligono(clara, [[gauche + 22, wy], [droite - 22, wy], [droite - 62, ridge], [gauche + 62, ridge]]);
      poligono('#0002', [[droite - 22, wy], [droite, frente], [droite - 62, ridge]]);
      for (let sy = ridge + 16; sy < frente - 6; sy += 18) rect('#ffffff22', gauche + 14, sy, bw - 12, 3);
      rect('#f1cea2', gauche + 60, ridge, bw - 104, 5);
      if (idx % 2 === 0 && bw > 220) {
        const dx = wx + bw * .35, dy = frente - bh * .09;
        rect('#ead3b0', dx - 31, dy - 34, 62, 36);
        poligono('#674f49', [[dx - 41, dy - 32], [dx, dy - 78], [dx + 41, dy - 32]]);
        poligono(clara, [[dx - 39, dy - 38], [dx, dy - 83], [dx + 41, dy - 38]]);
        rect('#567b81', dx - 14, dy - 26, 28, 21);
        rect('#e6d4b7', dx - 2, dy - 25, 4, 21);
      }
      rect('#69473e', wx + bw * .72, wy - 8, 24, 37);
      rect('#bb8166', wx + bw * .72 - 4, wy - 12, 30, 9);
      rect('#765545', gauche, frente, bw + 16, 8);
    } else {
      rect('#525f65', wx - 5, wy - 5, bw + 10, frente - wy + 9);
      rect(cafe ? telha : '#738b94', wx + 5, wy + 4, bw - 10, frente - wy - 8);
      rect(cafe ? clara : '#b2c3bd', wx - 5, wy - 6, bw + 10, 8);
      rect('#4d6064', wx + 22, wy + 18, bw * .28, (frente - wy) * .36);
      rect('#90b7bd', wx + 27, wy + 22, bw * .28 - 10, (frente - wy) * .36 - 9);
      if (cafe) {
        const sy = frente + fh * .51;
        for (let ax = wx - 4, i = 0; ax < wx + bw; ax += 24, i++) {
          const aw = Math.min(24, wx + bw + 4 - ax);
          rect(i % 2 ? '#f5e1bc' : telha, ax, sy, aw, 21);
          rect(i % 2 ? '#d8c6a1' : '#8f614f', ax, sy + 21, aw, 7);
        }
        rect('#594b42', porta - 50, frente + 10, 100, 30);
        ctx.fillStyle = '#ffedc7'; ctx.textAlign = 'center'; ctx.font = 'bold 21px monospace';
        ctx.fillText(['CAFÉ', 'FLORA', 'PÃO', 'FEIRA', 'LIVROS'][idx], porta, frente + 32);
      } else {
        for (let ax = wx + bw * .53; ax < wx + bw - 42; ax += 48) {
          rect('#3d606e', ax, wy + 19, 42, 39);
          rect('#7ba9af', ax + 3, wy + 24, 36, 3);
          rect('#7ba9af', ax + 19, wy + 20, 3, 37);
        }
      }
    }
    if (cafe && pw > 380) {
      for (const dx of [.23, .77]) {
        const tx = px + pw * dx, ty = rodape + Math.min(35, (py + ph - rodape) * .53);
        rect('#8b705c', tx - 2, ty - 20, 5, 23);
        poligono('#cf795c', [[tx - 23, ty - 16], [tx - 15, ty - 30], [tx + 11, ty - 30], [tx + 23, ty - 16], [tx + 12, ty - 9], [tx - 15, ty - 9]]);
        poligono('#f4d09a', [[tx, ty - 25], [tx + 11, ty - 30], [tx + 23, ty - 16], [tx + 9, ty - 17]]);
      }
    }
    meta.predios.push({ x: wx, y: wy, w: bw, h: bh, janelas });
    registrarSombra(meta, vista, wx, wy, bw, bh, casa ? .74 : 1.1);
    arvore(px + 24, py + ph - 15, Math.min(49, pw * .10), casa && n > .7 ? 3 : idx % 3);
    if (pw > 420) arvore(px + pw - 25, py + ph - 20, 39, idx % 3);
  }

  function praca(x, y, w, h, bairro) {
    const cx = x + w / 2, cy = y + h / 2;
    rect('#aabd88', x, y, w, h);
    rect('#d7c7a5', cx - 31, y, 62, h);
    rect('#d7c7a5', x, cy - 29, w, 58);
    const r = Math.min(96, w * .22, h * .24);
    const octogono = (cor, raio, dy) => poligono(cor, [
      [cx - raio * .55, cy - raio * .74 + dy], [cx + raio * .55, cy - raio * .74 + dy],
      [cx + raio, cy - raio * .36 + dy], [cx + raio, cy + raio * .36 + dy],
      [cx + raio * .55, cy + raio * .74 + dy], [cx - raio * .55, cy + raio * .74 + dy],
      [cx - raio, cy + raio * .36 + dy], [cx - raio, cy - raio * .36 + dy]
    ]);
    octogono('#b39e80', r + 15, 9);
    octogono('#ecd9af', r + 10, 0);
    if (bairro === 1) {
      // Coreto octogonal, piso elevado e cobertura de cobre patinado.
      octogono('#b27d58', r - 4, 0);
      for (const dx of [-.75, -.4, .4, .75]) rect('#f0dab1', cx + r * dx, cy - r * .9, 7, r * 1.33);
      octogono('#497773', r + 4, -r * .83);
      poligono('#86b09a', [[cx - r, cy - r * .8], [cx, cy - r * 2], [cx, cy - r * .65]]);
      poligono('#649383', [[cx, cy - r * 2], [cx + r, cy - r * .8], [cx, cy - r * .65]]);
      rect('#e2bd79', cx - 3, cy - r * 2 - 12, 6, 17);
    } else {
      octogono('#59999e', r - 6, 0);
      octogono('#87c2b7', r * .61, -2);
      rect('#e6e2c2', cx - 10, cy - 41, 20, 52);
      rect('#b6dada', cx - 29, cy - 40, 58, 9);
      rect('#f3f0ce', cx - 5, cy - 63, 10, 23);
      meta.fontes.push({ cx, cy, r: r * .6 });
    }
    for (const dx of [.12, .87]) {
      for (const dy of [.2, .86]) arvore(x + w * dx, y + h * dy, Math.min(54, h * .12), bairro === 0 ? 3 : 1);
      registrarSombra(meta, vista, x + w * dx - 22, cy + 43, 44, 16, .23);
      rect('#91694e', x + w * dx - 22, cy + 47, 44, 12);
      rect('#dbb07e', x + w * dx - 22, cy + 43, 44, 5);
    }
  }

  for (const q of quadras) {
    if (!intersecta(q, vista, MARGEM_SOMBRA)) continue;
    const { x: bx, y: by, w: bw, h: bh } = q;
    const lote = q.lote && cidade.parcelas.get(q.lote.idx);
    const bairro = (Math.floor(q.col / 2) + Math.floor(q.linha / 2)) % 3;
    rect('#8d9383', bx, by, bw, bh);
    rect('#d5c7ac', bx + 4, by + 4, bw - 8, bh - 8);
    rect('#91a876', bx + 29, by + 29, bw - 58, bh - 58);
    if (q.linha % 4 === 2) {
      orla(bx, by, bw, bh);
    } else {
      const areas = lote ? [
        [bx + 30, by + 30, bw - 60, lote.y - by - 55],
        [bx + 30, lote.y + lote.h + 26, bw - 60, by + bh - lote.y - lote.h - 56],
        [bx + 30, lote.y, lote.x - bx - 56, lote.h],
        [lote.x + lote.w + 26, lote.y, bx + bw - lote.x - lote.w - 56, lote.h]
      ] : [[bx + 30, by + 30, bw - 60, bh - 60]];
      for (const [ax, ay, aw, ah] of areas) {
        if (aw < 210 || ah < 185) {
          if (aw > 62 && ah > 50) {
            for (let yy = ay + Math.min(ah * .8, 110); yy < ay + ah; yy += 145)
              for (let xx = ax + Math.min(aw * .5, 75); xx < ax + aw - 15; xx += 148)
                arvore(xx, yy, Math.min(48, aw * .27, ah * .37), bairro);
          }
          continue;
        }
        const cols = Math.max(1, Math.round(aw / 630)), rows = Math.max(1, Math.round(ah / 480));
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const px = ax + c * aw / cols + 14, py = ay + r * ah / rows + 12;
          const pw = aw / cols - 28, ph = ah / rows - 24;
          if (!intersecta({ x: px, y: py, w: pw, h: ph }, vista, MARGEM_SOMBRA)) continue;
          if (hash(px, py, 41) < .22 && ph > 240) praca(px, py, pw, ph, bairro);
          else edificio(px, py, pw, ph, bairro, c + r);
        }
      }
    }
    if (lote && q.lote === cidade.livre) {
      const cx = lote.x + lote.w / 2, cy = lote.y + lote.h / 2;
      rect('#9eb382', lote.x, lote.y, lote.w, lote.h);
      rect('#d6c59d', lote.x, cy - 24, lote.w, 48);
      for (const sy of [cy - 100, cy + 155]) {
        for (let sx = lote.x + 85; sx < lote.x + lote.w - 50; sx += 159)
          arvore(sx, sy + hash(sx, sy) * 60, 58 + hash(sy, sx) * 22, hash(sx, sy) > .53 ? 3 : 1);
      }
      rect('#d6c59d', cx - 58, cy - 72, 116, 144);
    }
    for (let px = bx + 92; px < bx + bw - 40; px += 310) {
      const py = by + bh - 15;
      rect('#425953', px, py - 27, 5, 29);
      rect('#635c4d', px - 5, py - 31, 15, 6);
      rect('#ffdfa3', px - 3, py - 26, 11, 8);
      meta.postes.push({ x: px + 2, y: py - 25 });
      registrarSombra(meta, vista, px, py - 5, 5, 7, .37);
    }
  }

  const verticais = viasVerticais.filter(via => via.x + via.w > x - 24 && via.x < x + w + 24);
  const horizontais = viasHorizontais.filter(via => via.y + via.h > y - 24 && via.y < y + h + 24);
  for (const via of verticais) {
    rect('#565d61', via.x, -margemY, via.w, cidade.alturaTotal);
    rect('#2a2f38', via.x, 0, 3, cidade.altura);
    for (let wy = Math.max(28, 28 + Math.floor((y - 28) / 72) * 72); wy < Math.min(y + h, cidade.altura - 36); wy += 72) {
      rect('rgba(226,232,240,0.57)', via.x + via.w / 2 - 2, wy, 4, 34);
    }
  }
  for (const via of horizontais) {
    rect('#565d61', -margemX, via.y, cidade.larguraTotal, via.h);
    rect('#282d35', 0, via.y, cidade.largura, 4);
    rect('#282d35', 0, via.y + via.h - 4, cidade.largura, 4);
    const meio = via.y + via.h / 2;
    for (let wx = Math.max(24, 24 + Math.floor((x - 24) / 72) * 72); wx < Math.min(x + w, cidade.largura - 36); wx += 72) {
      rect('rgba(250,204,21,0.64)', wx, meio - 2, 36, 4);
      if (via.h >= 120) rect('rgba(250,204,21,0.55)', wx, meio + 5, 36, 3);
    }
  }
  for (const q of quadras) {
    if (q.col !== 0 || q.linha % 4 !== 2 || q.y > y+h || q.y+q.h < y) continue;
    for (const via of verticais) {
      for (const rx of [via.x-6,via.x+via.w-3]) {
        registrarSombra(meta, vista, rx, q.y + 48, 9, q.h - 96, .36);
        rect('#807b6b',rx,q.y+48,9,q.h-96);
        rect('#e2d6b6',rx,q.y+48,5,q.h-96);
      }
    }
  }
  for (const v of verticais) {
    for (const horizontal of horizontais) {
      rect('#565d61', v.x, horizontal.y, v.w, horizontal.h);
      for (let d = 12; d < v.w - 12; d += 14) {
        rect('rgba(241,245,249,0.65)', v.x + d, horizontal.y - 16, 8, 12);
        rect('rgba(241,245,249,0.65)', v.x + d, horizontal.y + horizontal.h + 4, 8, 12);
      }
    }
  }
}

function criarTelaTile(limites, escala) {
  const canvas = criarCanvasAuxiliar(Math.ceil(limites.w * escala), Math.ceil(limites.h * escala));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(escala, 0, 0, escala, -limites.x * escala, -limites.y * escala);
  return { ...limites, canvas, ctx, escala };
}

export function desenharCamadaMapa(ctx, camada, vista) {
  if (!intersecta(camada, vista)) return;
  const { canvas, x, y, w, h, escala } = camada;
  ctx.drawImage(canvas, 0, 0, w * escala, h * escala, x, y, w, h);
}

function criarLuzesTile(tile) {
  const { x, y, w, h, escala, meta } = tile;
  const luzes = criarTelaTile({ x, y, w, h }, Math.min(0.5, escala));
  const { ctx } = luzes;
  for (const p of meta.predios) {
    for (const j of p.janelas) {
      if (j.seed < 0.36 || !intersecta(j, tile)) continue;
      const cor = j.seed > 0.56 ? 'rgba(255, 224, 157, 0.77)' : 'rgba(195, 225, 234, 0.64)';
      R(ctx, cor, j.x, j.y, j.w, j.h);
    }
  }
  for (const ps of meta.postes) {
    if (!intersecta({ ...ps, w: 0, h: 0 }, tile, RAIO_POSTE)) continue;
    const g = ctx.createRadialGradient(ps.x, ps.y, 3, ps.x, ps.y, RAIO_POSTE);
    g.addColorStop(0, 'rgba(255, 223, 163, 0.43)');
    g.addColorStop(0.35, 'rgba(251, 185, 113, 0.19)');
    g.addColorStop(1, 'rgba(251, 185, 113, 0)');
    R(ctx, '#ffe4b3', ps.x - 4, ps.y - 3, 8, 6);
    ctx.fillStyle = g;
    ctx.fillRect(ps.x - RAIO_POSTE, ps.y - RAIO_POSTE, RAIO_POSTE * 2, RAIO_POSTE * 2);
  }
  return luzes;
}

export function criarCacheMapa() {
  let cidadeAtual, temaAtual, limites, selecaoAtual, camadas;
  const tiles = new Map();


  function obterCamadas(cidade, vista, densidade, comLuzes, tema) {
    if (cidade !== cidadeAtual || tema !== temaAtual) {
      tiles.clear();
      selecaoAtual = null;
      limites = {
        x: (cidade.largura - cidade.larguraTotal) / 2,
        y: (cidade.altura - cidade.alturaTotal) / 2,
        w: cidade.larguraTotal,
        h: cidade.alturaTotal
      };
      cidadeAtual = cidade;
      temaAtual = tema;
    }

    // A visão panorâmica usa tiles de menor resolução e cobre um pedaço maior do mundo.
    const escala = Math.min(1, 2 ** Math.ceil(Math.log2(densidade)),
      2 ** Math.floor(Math.log2(3 * TAMANHO_TILE_MAPA / Math.max(vista.w, vista.h))));
    const passo = TAMANHO_TILE_MAPA / escala;
    const inicioX = Math.max(0, Math.floor((vista.x - limites.x) / passo));
    const inicioY = Math.max(0, Math.floor((vista.y - limites.y) / passo));
    const fimX = Math.ceil((Math.min(vista.x + vista.w, limites.x + limites.w) - limites.x) / passo);
    const fimY = Math.ceil((Math.min(vista.y + vista.h, limites.y + limites.h) - limites.y) / passo);
    const selecao = `${escala}:${inicioX}:${inicioY}:${fimX}:${fimY}:${comLuzes}`;
    if (selecao === selecaoAtual) return camadas;

    const base = [], luzes = [];
    const predios = new Map(), fontes = new Map(), sombras = new Map(), reflexos = new Map();
    for (let linha = inicioY; linha < fimY; linha++) {
      for (let col = inicioX; col < fimX; col++) {
        const chave = `${escala}:${linha}:${col}`;
        let tile = tiles.get(chave);
        if (tile) {
          tiles.delete(chave);
        } else {
          const x = limites.x + col * passo, y = limites.y + linha * passo;
          const w = Math.min(passo, limites.x + limites.w - x), h = Math.min(passo, limites.y + limites.h - y);
          tile = criarTelaTile({ x, y, w, h }, escala);
          tile.meta = { predios: [], postes: [], fontes: [], sombras: [], reflexos: [] };
          const detalhado = escala >= 0.25;
          pintarEntorno(tile.ctx, cidade, tile, tile.meta, detalhado);
          pintarLotes(tile.ctx, Array.from(cidade.parcelas.values()).filter(lt => lt.idx !== cidade.livre?.idx), tile, tile.meta, detalhado);
        }
        tiles.set(chave, tile);
        base.push(tile);
        if (comLuzes) luzes.push(tile.luzes ??= criarLuzesTile(tile));
        for (const sombra of tile.meta.sombras) {
          if (sombra.w * escala >= 1.5) sombras.set(`${sombra.x}:${sombra.y}`, sombra);
        }
        for (const r of tile.meta.reflexos) reflexos.set(`${r.x}:${r.y}`, r);
        for (const p of tile.meta.predios) predios.set(`${p.x}:${p.y}`, p);
        for (const f of tile.meta.fontes) fontes.set(`${f.cx}:${f.cy}`, f);
      }
    }
    while (tiles.size > LIMITE_TILES) tiles.delete(tiles.keys().next().value);
    selecaoAtual = selecao;
    camadas = { base, luzes, meta: { predios: [...predios.values()], fontes: [...fontes.values()], sombras: [...sombras.values()], reflexos: [...reflexos.values()] } };
    return camadas;
  }

  function desenharTerrenoDisponivel(ctx, lote, focado, zoom) {
    const cx = lote.x + lote.w / 2, cy = lote.y + lote.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1 / zoom, 1 / zoom);
    ctx.fillStyle = focado ? '#fff0bd' : '#f1dfb8';
    ctx.fillRect(-31, -10, 62, 20);
    ctx.fillStyle = '#644b34';
    ctx.fillRect(-21, 10, 4, 6);
    ctx.fillRect(17, 10, 4, 6);
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('+ Fundar', 0, 4);
    ctx.restore();
  }

  return { obterCamadas, desenharTerrenoDisponivel };
}
