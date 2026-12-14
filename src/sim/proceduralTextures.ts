import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTex(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  isColor = true,
  repeat = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a subtle procedural tangent-space normal map from deterministic height noise
 * so asphalt, gravel, dirt, and wet puddles catch headlights and low sunlight crisply.
 */
export function createSurfaceNormalMap(
  size = 256,
  strength = 1.6,
  scale = 1,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h =
        Math.sin((x * 0.37 + y * 0.19) * scale) * 0.25 +
        Math.cos((x * 0.61 - y * 0.43) * scale) * 0.25 +
        Math.sin(x * 1.37 * scale) * Math.cos(y * 1.41 * scale) * 0.35 +
        (((x * 73856093) ^ (y * 19349663)) & 255) / 255.0 * 0.45;
      heights[y * size + x] = h;
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTex(canvas, maxAnisotropy, false, true);
}

/**
 * Generates a wet-asphalt puddle roughness map (dark = mirror-smooth puddle, light = damp rough aggregate).
 */
export function createWetRoughnessMap(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#9c9c9c';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 22; i++) {
    const px = ((i * 89) % 236) + 10;
    const py = ((i * 151) % 236) + 10;
    const r = 16 + (i % 5) * 8;
    const grad = ctx.createRadialGradient(px, py, 2, px, py, r);
    grad.addColorStop(0, '#0a0a0a');
    grad.addColorStop(0.65, '#1e1e1e');
    grad.addColorStop(1, 'rgba(156,156,156,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return configureTex(canvas, maxAnisotropy, false, true);
}

export function createAsphaltTexture(maxAnisotropy = 4, wet = false): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = wet ? '#171b22' : '#262930';
  ctx.fillRect(0, 0, 512, 512);

  // Fine mineral aggregate speckle + subtle aggregate wear streaks
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = wet ? 18 + Math.random() * 26 : 30 + Math.random() * 36;
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  if (wet) {
    for (let i = 0; i < 18; i++) {
      const px = Math.random() * 512;
      const py = Math.random() * 512;
      const r = 24 + Math.random() * 54;
      const grad = ctx.createRadialGradient(px, py, 2, px, py, r);
      grad.addColorStop(0, 'rgba(8,12,20,0.62)');
      grad.addColorStop(1, 'rgba(8,12,20,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTex(canvas, maxAnisotropy, true, true);
}

export function createRoadTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#25282f';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 28 + Math.random() * 34;
    ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  // Subtle dark tire-wear tracks in both lanes
  const laneCenters = [138, 374];
  for (const cx of laneCenters) {
    for (const offset of [-36, 36]) {
      const g = ctx.createLinearGradient(cx + offset - 22, 0, cx + offset + 22, 0);
      g.addColorStop(0, 'rgba(15,17,22,0)');
      g.addColorStop(0.5, 'rgba(15,17,22,0.22)');
      g.addColorStop(1, 'rgba(15,17,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx + offset - 22, 0, 44, 512);
    }
  }

  // Crisp white edge shoulder lines (slightly toned down for filmic sunlight balance)
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(488, 0, 10, 512);

  // Dashed amber center divider with reflective cat-eye dots
  ctx.fillStyle = '#d97706';
  for (let y = 16; y < 512; y += 96) {
    ctx.fillRect(250, y, 12, 52);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(253, y + 60, 6, 6);
    ctx.fillStyle = '#d97706';
  }

  return configureTex(canvas, maxAnisotropy, true, true);
}

export function createCrosswalkTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(218, 226, 236, 0.78)';
  for (let x = 14; x < 242; x += 38) {
    ctx.fillRect(x, 12, 22, 232);
  }
  return configureTex(canvas, maxAnisotropy, true, false);
}

export function createCarbonFiberTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(64, 64);
  ctx.fillStyle = '#111419';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const shift = (y / 8) % 2 === 0 ? 0 : 4;
      ctx.fillStyle = '#1f242d';
      ctx.fillRect((x + shift) % 64, y, 4, 4);
      ctx.fillStyle = '#29303b';
      ctx.fillRect((x + shift + 2) % 64, y + 4, 4, 4);
    }
  }
  const tex = configureTex(canvas, maxAnisotropy, true, true);
  tex.repeat.set(10, 10);
  return tex;
}

export function createGravelTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#6e685f';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 2.4;
    const shade = 78 + Math.floor(Math.random() * 82);
    ctx.fillStyle = `rgb(${shade},${shade - 4},${shade - 10})`;
    ctx.fillRect(x, y, r, r);
  }
  return configureTex(canvas, maxAnisotropy, true, true);
}

export function createDirtTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#5a412c';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 3.2;
    const tone = Math.random() * 38;
    ctx.fillStyle = `rgb(${76 + tone},${54 + tone * 0.7},${34 + tone * 0.5})`;
    ctx.fillRect(x, y, r, r);
  }
  return configureTex(canvas, maxAnisotropy, true, true);
}

export function createGrassTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#385831';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 70 + Math.floor(Math.random() * 54);
    ctx.fillStyle = `rgb(${Math.floor(g * 0.56)},${g},${Math.floor(g * 0.44)})`;
    ctx.fillRect(x, y, 2, 2);
  }
  return configureTex(canvas, maxAnisotropy, true, true);
}

export function createBuildingFacadeTexture(
  baseHex: string,
  litWindowRatio: number,
  rows = 9,
  cols = 5,
  modernGlass = false
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle floor slab lines + vertical mullions
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let x = 0; x < 256; x += 256 / cols) {
    ctx.fillRect(x, 0, 4, 512);
  }
  for (let y = 0; y < 512; y += 512 / rows) {
    ctx.fillRect(0, y, 256, 4);
  }

  const padX = modernGlass ? 5 : 10;
  const padY = modernGlass ? 8 : 14;
  const cellW = 256 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = Math.random() < litWindowRatio;
      if (lit) {
        ctx.fillStyle = modernGlass
          ? Math.random() > 0.4
            ? '#bae6fd'
            : '#fef08a'
          : '#fde68a';
      } else {
        ctx.fillStyle = modernGlass ? '#0f172a' : '#1e293b';
      }
      ctx.fillRect(
        c * cellW + padX,
        r * cellH + padY,
        cellW - padX * 2,
        cellH - padY * 2
      );
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        c * cellW + padX,
        r * cellH + padY,
        cellW - padX * 2,
        cellH - padY * 2
      );
    }
  }

  return configureTex(canvas, 4, true, false);
}

export function createSignTexture(kind: 'stop' | 'speed' | 'curve' | 'wet'): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);

  if (kind === 'stop') {
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    const r = 56;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = 64 + Math.cos(a) * r;
      const py = 64 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', 64, 65);
  } else if (kind === 'speed') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(10, 6, 108, 116);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 6, 108, 116);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LIMIT', 64, 34);
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText('60', 64, 92);
  } else if (kind === 'wet') {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(14, 14, 100, 100);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, 100, 100);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WET', 64, 54);
    ctx.fillText('SKID', 64, 84);
  } else {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(14, 14, 100, 100);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, 100, 100);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(42, 95);
    ctx.quadraticCurveTo(42, 48, 86, 40);
    ctx.stroke();
  }

  return configureTex(canvas, 4, true, false);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return configureTex(canvas, 1, true, false);
}

/**
 * Hexagonal honeycomb radiator grille pattern for front bumper intakes.
 */
export function createGrilleTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(64, 64);
  ctx.fillStyle = '#07090e';
  ctx.fillRect(0, 0, 64, 64);

  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 2.2;
  const r = 8;
  const h = r * Math.sqrt(3);
  for (let row = -1; row < 6; row++) {
    for (let col = -1; col < 6; col++) {
      const cx = col * r * 1.5;
      const cy = row * h + (col % 2 === 0 ? 0 : h * 0.5);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = cx + Math.cos(a) * (r * 0.9);
        const py = cy + Math.sin(a) * (r * 0.9);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = configureTex(canvas, maxAnisotropy, true, true);
  tex.repeat.set(8, 2.5);
  return tex;
}

/**
 * Ventilated cross-drilled & slotted steel brake disc face texture.
 */
export function createBrakeRotorTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 256);

  // Brushed concentric steel disc surface
  const grad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 124);
  grad.addColorStop(0, '#334155');
  grad.addColorStop(0.35, '#94a3b8');
  grad.addColorStop(0.75, '#cbd5e1');
  grad.addColorStop(1, '#64748b');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fill();

  // Concentric lathe turn rings
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.lineWidth = 1;
  for (let r = 56; r < 118; r += 4) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark inner hat
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 0, Math.PI * 2);
  ctx.fill();

  // Cross-drilled cooling holes + curved slots
  ctx.fillStyle = '#090d14';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    for (let ring = 0; ring < 3; ring++) {
      const rr = 64 + ring * 18;
      const ra = a + ring * 0.08;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ra) * rr, cy + Math.sin(ra) * rr, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }
    if (i % 2 === 0) {
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
      ctx.lineTo(cx + Math.cos(a + 0.16) * 114, cy + Math.sin(a + 0.16) * 114);
      ctx.stroke();
    }
  }

  return configureTex(canvas, maxAnisotropy, true, false);
}

/**
 * Directional performance tire tread texture.
 */
export function createTireTreadTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  ctx.fillStyle = '#14161b';
  ctx.fillRect(0, 0, 128, 128);

  // Circumferential water channels
  ctx.fillStyle = '#090a0d';
  for (const x of [24, 52, 76, 104]) {
    ctx.fillRect(x - 3, 0, 6, 128);
  }

  // Angled shoulder tread blocks
  ctx.strokeStyle = '#090a0d';
  ctx.lineWidth = 4;
  for (let y = -16; y < 144; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(48, y + 12);
    ctx.moveTo(128, y);
    ctx.lineTo(80, y + 12);
    ctx.stroke();
  }

  const tex = configureTex(canvas, maxAnisotropy, true, true);
  tex.repeat.set(1, 14);
  return tex;
}

/**
 * Crisp embossed vehicle license plate texture.
 */
export function createLicensePlateTexture(
  plateText = 'APEX GT',
  bgHex = '#f8fafc',
  accentHex = '#0284c7'
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 64);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 28, 64);

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('AD', 14, 38);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateText, 142, 34);

  return configureTex(canvas, 4, true, false);
}

/**
 * Illuminated Apex Fuel canopy fascia banner texture.
 */
export function createGasCanopySignTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 96);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 96);

  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 84, 512, 12);

  // Diagonal racing accent badge
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(28, 18);
  ctx.lineTo(74, 18);
  ctx.lineTo(54, 78);
  ctx.lineTo(8, 78);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 38px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX FUEL', 96, 48);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('98 · 95 · DIESEL', 490, 48);

  return configureTex(canvas, 4, true, false);
}

/**
 * Detailed dual-grade fuel pump LCD & selector faceplate texture.
 */
export function createFuelPumpFaceTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 256);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 128, 256);

  // Header brand bar
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(6, 6, 116, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX FUEL', 64, 25);

  // Digital LCD price & liters display
  ctx.fillStyle = '#090d14';
  ctx.fillRect(12, 44, 104, 62);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 44, 104, 62);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('$ 00.00', 108, 68);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('00.00 L', 108, 92);

  // Octane / fuel grade selector buttons
  const grades = [
    { label: '98', color: '#dc2626' },
    { label: '95', color: '#0284c7' },
    { label: 'DSL', color: '#eab308' },
  ];
  grades.forEach((g, idx) => {
    const bx = 12 + idx * 36;
    ctx.fillStyle = g.color;
    ctx.fillRect(bx, 118, 32, 34);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(g.label, bx + 16, 139);
  });

  // Card payment keypad + stainless lower panel
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(16, 164, 96, 36);
  ctx.fillStyle = '#64748b';
  ctx.fillRect(22, 172, 26, 18);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(58, 174, 44, 14);

  ctx.fillStyle = '#334155';
  ctx.fillRect(10, 210, 108, 38);

  return configureTex(canvas, 4, true, false);
}

/**
 * Tall roadside digital price pylon sign texture.
 */
export function createPricePylonTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(160, 320);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 160, 320);

  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 160, 72);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX', 80, 32);
  ctx.font = 'bold 18px sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText('FUEL & MART', 80, 56);

  const rows = [
    { grade: '98 OCT', price: '1.89', col: '#ef4444' },
    { grade: '95 SUP', price: '1.69', col: '#38bdf8' },
    { grade: 'DIESEL', price: '1.55', col: '#f59e0b' },
  ];
  rows.forEach((r, i) => {
    const ry = 88 + i * 64;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(10, ry, 140, 52);
    ctx.fillStyle = r.col;
    ctx.fillRect(10, ry, 10, 52);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(r.grade, 28, ry + 20);
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(r.price, 142, ry + 38);
  });

  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 286, 160, 34);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OPEN 24 HRS', 80, 308);

  return configureTex(canvas, 4, true, false);
}

/**
 * Modern convenience store glass & masonry storefront texture ("APEX MART").
 */
export function createStorefrontTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  // Textured charcoal brick / panel wall
  ctx.fillStyle = '#27303f';
  ctx.fillRect(0, 0, 512, 256);

  // Header fascia band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 54);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 48, 512, 6);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX MART  ·  COFFEE & SERVICE', 256, 33);

  // Warm illuminated storefront windows (left & right)
  for (const wx of [24, 324]) {
    const grad = ctx.createLinearGradient(0, 74, 0, 214);
    grad.addColorStop(0, '#bae6fd');
    grad.addColorStop(0.55, '#fde68a');
    grad.addColorStop(1, '#334155');
    ctx.fillStyle = grad;
    ctx.fillRect(wx, 74, 164, 140);

    // Interior shelf silhouettes
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(wx + 12, 130, 140, 12);
    ctx.fillRect(wx + 12, 162, 140, 12);

    // Window mullions
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.strokeRect(wx, 74, 164, 140);
    ctx.beginPath();
    ctx.moveTo(wx + 82, 74);
    ctx.lineTo(wx + 82, 214);
    ctx.stroke();
  }

  // Center double automatic glass doors
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(208, 76, 96, 178);
  ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
  ctx.fillRect(214, 84, 39, 164);
  ctx.fillRect(259, 84, 39, 164);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(247, 152, 4, 32);
  ctx.fillRect(261, 152, 4, 32);

  return configureTex(canvas, 4, true, false);
}


