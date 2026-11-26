import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  tecproMap: THREE.CanvasTexture;
  catchFenceMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  paintedRunoffMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  sandMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  vergeMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  wheelSpokeMap: THREE.CanvasTexture;
  startFinishMap: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  pitBuildingMap: THREE.CanvasTexture;
  cityFacadeMap: THREE.CanvasTexture;
  tireSidewallMap: THREE.CanvasTexture;
  tireGroovedMap: THREE.CanvasTexture;
  board150Map: THREE.CanvasTexture;
  board100Map: THREE.CanvasTexture;
  board50Map: THREE.CanvasTexture;
  drsBoardMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  particleMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const textures: THREE.Texture[] = [];
  const aniso = Math.min(maxAnisotropy, 16);

  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeatX = 1, repeatY = 1) => {
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  };

  // Deterministic pseudo-random generator for sharp repeatable surface grain
  let seed = 1337;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Asphalt Albedo Map (multi-tone granite aggregate + subtle rubber racing line + crisp white track limits)
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#2d3035';
  actx.fillRect(0, 0, 512, 512);

  // Darker worn racing groove down center + rubbered entry zones
  const lineGrad = actx.createLinearGradient(0, 0, 512, 0);
  lineGrad.addColorStop(0, 'rgba(18, 20, 24, 0.25)');
  lineGrad.addColorStop(0.18, 'rgba(26, 29, 34, 0.03)');
  lineGrad.addColorStop(0.5, 'rgba(12, 13, 16, 0.36)');
  lineGrad.addColorStop(0.82, 'rgba(26, 29, 34, 0.03)');
  lineGrad.addColorStop(1, 'rgba(18, 20, 24, 0.25)');
  actx.fillStyle = lineGrad;
  actx.fillRect(0, 0, 512, 512);

  // Mineral aggregate speckle (warm & cool stone chips)
  for (let i = 0; i < 34000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const shade = 34 + Math.floor(rng() * 48);
    const warm = rng() > 0.72 ? 4 : 0;
    actx.fillStyle = `rgba(${shade + warm}, ${shade + 1}, ${shade + 3 - warm}, 0.28)`;
    actx.fillRect(x, y, rng() > 0.65 ? 2 : 1.3, 1.8);
  }

  // Subtle longitudinal tire marbles near outer edges
  for (let i = 0; i < 700; i++) {
    const edge = rng() > 0.5 ? 22 + rng() * 52 : 438 + rng() * 52;
    actx.fillStyle = 'rgba(10, 11, 13, 0.3)';
    actx.fillRect(edge, rng() * 512, 2, 5);
  }

  // Crisp FIA-style white track-limit lines
  actx.fillStyle = '#f8fafc';
  actx.fillRect(8, 0, 11, 512);
  actx.fillRect(493, 0, 11, 512);
  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas), true, 1, 1);

  // 1b. Asphalt Normal Map (Sobel height gradient for realistic specular glints)
  const normCanvas = document.createElement('canvas');
  normCanvas.width = 256;
  normCanvas.height = 256;
  const nctx = normCanvas.getContext('2d')!;
  const heightBuf = new Float32Array(256 * 256);
  for (let i = 0; i < heightBuf.length; i++) {
    heightBuf[i] = rng();
  }
  const nImg = nctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const hL = heightBuf[y * 256 + ((x - 1 + 256) & 255)];
      const hR = heightBuf[y * 256 + ((x + 1) & 255)];
      const hU = heightBuf[((y - 1 + 256) & 255) * 256 + x];
      const hD = heightBuf[((y + 1) & 255) * 256 + x];
      const dx = (hL - hR) * 1.45;
      const dy = (hU - hD) * 1.45;
      const len = Math.hypot(dx, dy, 1);
      const idx = (y * 256 + x) * 4;
      nImg.data[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);
  const asphaltNormalMap = register(new THREE.CanvasTexture(normCanvas), false, 1, 1);

  // 1c. Asphalt Roughness Map (linear)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, 256, 256);
  // Polished rubber line slightly glossier
  const rGrad = rctx.createLinearGradient(0, 0, 256, 0);
  rGrad.addColorStop(0, 'rgba(220,220,220,0.2)');
  rGrad.addColorStop(0.5, 'rgba(135,135,135,0.45)');
  rGrad.addColorStop(1, 'rgba(220,220,220,0.2)');
  rctx.fillStyle = rGrad;
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 148 + Math.floor(rng() * 82);
    rctx.fillStyle = `rgb(${v},${v},${v})`;
    rctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const asphaltRoughnessMap = register(new THREE.CanvasTexture(roughCanvas), false, 1, 1);

  // 2. Red & White Painted Sawtooth Apex Curbs with rubber skid streaks
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cctx = curbCanvas.getContext('2d')!;
  cctx.fillStyle = '#d92121';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#f1f5f9';
  cctx.fillRect(0, 128, 128, 128);
  // Sawtooth curb bevel groove shading
  for (let y = 0; y < 256; y += 32) {
    cctx.fillStyle = 'rgba(0,0,0,0.22)';
    cctx.fillRect(0, y + 26, 128, 6);
    cctx.fillStyle = 'rgba(255,255,255,0.14)';
    cctx.fillRect(0, y, 128, 3);
  }
  // Tire scrub marks across curb face
  for (let i = 0; i < 950; i++) {
    cctx.fillStyle = 'rgba(18, 20, 23, 0.18)';
    cctx.fillRect(rng() * 116, rng() * 256, 12, 3);
  }
  const curbMap = register(new THREE.CanvasTexture(curbCanvas), true, 1, 1);

  // 3. Galvanized Steel Triple-Beam Armco + Blue/White Motorsport Accent
  const barrierCanvas = document.createElement('canvas');
  barrierCanvas.width = 256;
  barrierCanvas.height = 128;
  const bctx = barrierCanvas.getContext('2d')!;
  bctx.fillStyle = '#9aa3ad';
  bctx.fillRect(0, 0, 256, 128);
  // Steel ribs
  for (const ry of [12, 52, 92]) {
    bctx.fillStyle = '#cbd5e1';
    bctx.fillRect(0, ry, 256, 18);
    bctx.fillStyle = '#475569';
    bctx.fillRect(0, ry + 18, 256, 6);
  }
  // Motorsport red/white upper safety stripe
  bctx.fillStyle = '#dc2626';
  bctx.fillRect(0, 0, 128, 16);
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(128, 0, 128, 16);
  // Subtle post bolts & weathering
  bctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  for (let bx = 16; bx < 256; bx += 64) {
    bctx.fillRect(bx, 18, 4, 96);
  }
  const barrierMap = register(new THREE.CanvasTexture(barrierCanvas), true, 1, 1);

  // 3b. Red & White Tecpro Corner Impact Barrier
  const tecCanvas = document.createElement('canvas');
  tecCanvas.width = 256;
  tecCanvas.height = 128;
  const tpctx = tecCanvas.getContext('2d')!;
  tpctx.fillStyle = '#dc2626';
  tpctx.fillRect(0, 0, 128, 128);
  tpctx.fillStyle = '#f8fafc';
  tpctx.fillRect(128, 0, 128, 128);
  tpctx.fillStyle = 'rgba(0,0,0,0.22)';
  tpctx.fillRect(124, 0, 8, 128);
  tpctx.fillRect(248, 0, 8, 128);
  tpctx.fillStyle = 'rgba(255,255,255,0.12)';
  tpctx.fillRect(0, 6, 256, 8);
  const tecproMap = register(new THREE.CanvasTexture(tecCanvas), true, 1, 1);

  // 3c. Transparent Alpha-Tested Circuit Catch-Fence Mesh
  const fenceCanvas = document.createElement('canvas');
  fenceCanvas.width = 128;
  fenceCanvas.height = 128;
  const fctx = fenceCanvas.getContext('2d')!;
  fctx.clearRect(0, 0, 128, 128);
  fctx.strokeStyle = 'rgba(148, 163, 184, 0.85)';
  fctx.lineWidth = 2;
  for (let i = -128; i < 256; i += 16) {
    fctx.beginPath();
    fctx.moveTo(i, 0);
    fctx.lineTo(i + 128, 128);
    fctx.stroke();
    fctx.beginPath();
    fctx.moveTo(i + 128, 0);
    fctx.lineTo(i, 128);
    fctx.stroke();
  }
  // Horizontal tension cables
  fctx.fillStyle = '#64748b';
  fctx.fillRect(0, 24, 128, 3);
  fctx.fillRect(0, 64, 128, 3);
  fctx.fillRect(0, 104, 128, 3);
  const catchFenceMap = register(new THREE.CanvasTexture(fenceCanvas), true, 1, 1);

  // 3d. Sharp Corner Chevron Marker Sign
  const chevCanvas = document.createElement('canvas');
  chevCanvas.width = 256;
  chevCanvas.height = 128;
  const chctx = chevCanvas.getContext('2d')!;
  chctx.fillStyle = '#0f172a';
  chctx.fillRect(0, 0, 256, 128);
  chctx.fillStyle = '#ef4444';
  for (let cx = 16; cx < 240; cx += 64) {
    chctx.beginPath();
    chctx.moveTo(cx, 16);
    chctx.lineTo(cx + 30, 64);
    chctx.lineTo(cx, 112);
    chctx.lineTo(cx + 24, 112);
    chctx.lineTo(cx + 54, 64);
    chctx.lineTo(cx + 24, 16);
    chctx.closePath();
    chctx.fill();
  }
  const chevronMap = register(new THREE.CanvasTexture(chevCanvas), true, 1, 1);

  // 3e. High-Grip Asphalt Corner Runoff Apron (Dark slate + crimson/cobalt abrasion stripes)
  const runoffCanvas = document.createElement('canvas');
  runoffCanvas.width = 256;
  runoffCanvas.height = 256;
  const roctx = runoffCanvas.getContext('2d')!;
  roctx.fillStyle = '#2b313a';
  roctx.fillRect(0, 0, 256, 256);
  for (let i = -256; i < 512; i += 48) {
    roctx.fillStyle = (Math.floor(i / 48) & 1) === 0 ? '#1e3a8a' : '#b91c1c';
    roctx.beginPath();
    roctx.moveTo(0, i);
    roctx.lineTo(256, i + 128);
    roctx.lineTo(256, i + 152);
    roctx.lineTo(0, i + 24);
    roctx.closePath();
    roctx.fill();
  }
  for (let i = 0; i < 3800; i++) {
    roctx.fillStyle = 'rgba(255,255,255,0.06)';
    roctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const paintedRunoffMap = register(new THREE.CanvasTexture(runoffCanvas), true, 1, 1);

  // 4. Natural Organic Circuit Grass & Turf Texture (neutral luminance for vertex color biomes)
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 512;
  grassCanvas.height = 512;
  const gctx = grassCanvas.getContext('2d')!;
  gctx.fillStyle = '#a3b393';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const rad = 12 + rng() * 34;
    gctx.fillStyle = rng() > 0.5 ? 'rgba(220, 232, 204, 0.14)' : 'rgba(92, 108, 78, 0.14)';
    gctx.beginPath();
    gctx.arc(px, py, rad, 0, Math.PI * 2);
    gctx.fill();
  }
  for (let i = 0; i < 16000; i++) {
    const shade = rng() > 0.5 ? 'rgba(72, 86, 62, 0.2)' : 'rgba(235, 242, 224, 0.16)';
    gctx.fillStyle = shade;
    gctx.fillRect(rng() * 512, rng() * 512, 2.2, 2.2);
  }
  const grassMap = register(new THREE.CanvasTexture(grassCanvas), true, 140, 140);

  // 4a-desert. Wind-rippled desert sand & limestone grain texture
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = 512;
  sandCanvas.height = 512;
  const sctx = sandCanvas.getContext('2d')!;
  sctx.fillStyle = '#d4c19c';
  sctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 16) {
    sctx.fillStyle = 'rgba(165, 138, 96, 0.12)';
    sctx.fillRect(0, y, 512, 6);
  }
  for (let i = 0; i < 14000; i++) {
    const v = 165 + Math.floor(rng() * 68);
    sctx.fillStyle = `rgba(${v}, ${v - 16}, ${v - 42}, 0.24)`;
    sctx.fillRect(rng() * 512, rng() * 512, 2.2, 2);
  }
  const sandMap = register(new THREE.CanvasTexture(sandCanvas), true, 140, 140);

  // 4b. Raked Pebble Gravel Trap Bed Texture
  const gravCanvas = document.createElement('canvas');
  gravCanvas.width = 256;
  gravCanvas.height = 256;
  const grctx = gravCanvas.getContext('2d')!;
  grctx.fillStyle = '#b9ad99';
  grctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 14) {
    grctx.fillStyle = 'rgba(78, 68, 56, 0.12)';
    grctx.fillRect(0, y, 256, 5);
  }
  for (let i = 0; i < 8500; i++) {
    const shade = 115 + Math.floor(rng() * 98);
    grctx.fillStyle = `rgb(${shade}, ${shade - 7}, ${shade - 19})`;
    grctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const gravelMap = register(new THREE.CanvasTexture(gravCanvas), true, 1, 1);

  // 4c. Astroturf + Asphalt Runoff Verge Texture
  const vergeCanvas = document.createElement('canvas');
  vergeCanvas.width = 256;
  vergeCanvas.height = 256;
  const vctx = vergeCanvas.getContext('2d')!;
  vctx.fillStyle = '#477236';
  vctx.fillRect(0, 0, 256, 256);
  vctx.fillStyle = '#333840';
  vctx.fillRect(0, 0, 74, 256);
  // Subtle red/blue runoff painted chevrons on paved inner apron
  vctx.fillStyle = '#3d6330';
  for (let y = 0; y < 256; y += 32) {
    vctx.fillRect(74, y, 182, 16);
  }
  for (let i = 0; i < 4000; i++) {
    vctx.fillStyle = 'rgba(255,255,255,0.045)';
    vctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const vergeMap = register(new THREE.CanvasTexture(vergeCanvas), true, 1, 1);

  // 4d. Fine 2x2 Twill Woven Carbon Fiber Texture
  const carbCanvas = document.createElement('canvas');
  carbCanvas.width = 128;
  carbCanvas.height = 128;
  const cbctx = carbCanvas.getContext('2d')!;
  cbctx.fillStyle = '#14161a';
  cbctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      cbctx.fillStyle = (x + y) % 16 === 0 ? '#20242b' : '#101216';
      cbctx.fillRect(x, y, 6, 4);
      cbctx.fillStyle = (x + y) % 16 === 0 ? '#2b303a' : '#17191e';
      cbctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const carbonMap = register(new THREE.CanvasTexture(carbCanvas), true, 6, 6);

  // 4e. Radial Multi-Spoke Forged Wheel Rim & Centerlock Texture
  const rimCanvas = document.createElement('canvas');
  rimCanvas.width = 256;
  rimCanvas.height = 256;
  const rmctx = rimCanvas.getContext('2d')!;
  rmctx.fillStyle = '#111318';
  rmctx.fillRect(0, 0, 256, 256);
  rmctx.save();
  rmctx.translate(128, 128);
  for (let s = 0; s < 10; s++) {
    rmctx.rotate((Math.PI * 2) / 10);
    rmctx.fillStyle = '#475569';
    rmctx.fillRect(-6, 18, 12, 102);
    rmctx.fillStyle = '#94a3b8';
    rmctx.fillRect(-2, 22, 4, 96);
  }
  rmctx.restore();
  // Outer bead lip & anodized center lock nut
  rmctx.strokeStyle = '#64748b';
  rmctx.lineWidth = 8;
  rmctx.beginPath();
  rmctx.arc(128, 128, 120, 0, Math.PI * 2);
  rmctx.stroke();
  rmctx.fillStyle = '#dc2626';
  rmctx.beginPath();
  rmctx.arc(128, 128, 22, 0, Math.PI * 2);
  rmctx.fill();
  const wheelSpokeMap = register(new THREE.CanvasTexture(rimCanvas), true, 1, 1);
  wheelSpokeMap.wrapS = THREE.ClampToEdgeWrapping;
  wheelSpokeMap.wrapT = THREE.ClampToEdgeWrapping;

  // 5. Checkered Start/Finish Strip
  const sfCanvas = document.createElement('canvas');
  sfCanvas.width = 512;
  sfCanvas.height = 128;
  const sfctx = sfCanvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      sfctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#141619';
      sfctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const startFinishMap = register(new THREE.CanvasTexture(sfCanvas), true, 1, 1);
  startFinishMap.wrapS = THREE.ClampToEdgeWrapping;
  startFinishMap.wrapT = THREE.ClampToEdgeWrapping;

  // 6. Trackside Hoarding Banner ("jack race")
  const banCanvas = document.createElement('canvas');
  banCanvas.width = 512;
  banCanvas.height = 128;
  const bnctx = banCanvas.getContext('2d')!;
  bnctx.fillStyle = '#0f172a';
  bnctx.fillRect(0, 0, 512, 128);
  bnctx.fillStyle = '#dc2626';
  bnctx.fillRect(0, 0, 512, 12);
  bnctx.fillRect(0, 116, 512, 12);
  bnctx.fillStyle = 'rgba(248,250,252,0.94)';
  bnctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  bnctx.textAlign = 'center';
  bnctx.textBaseline = 'middle';
  bnctx.fillText('JACK RACE', 128, 66);
  bnctx.fillText('JACK RACE', 384, 66);
  const bannerMap = register(new THREE.CanvasTexture(banCanvas), true, 2, 1);

  // 7. Architectural Pit Complex Facade (hospitality glass + garage doors + team fascia)
  const pitCanvas = document.createElement('canvas');
  pitCanvas.width = 512;
  pitCanvas.height = 256;
  const pctx = pitCanvas.getContext('2d')!;
  pctx.fillStyle = '#1e293b';
  pctx.fillRect(0, 0, 512, 256);
  // Aluminum composite parapet
  pctx.fillStyle = '#cbd5e1';
  pctx.fillRect(0, 0, 512, 24);
  // Glass hospitality suite windows with mullions
  pctx.fillStyle = '#0f172a';
  pctx.fillRect(14, 34, 484, 62);
  for (let x = 22; x < 488; x += 48) {
    const gWin = pctx.createLinearGradient(x, 38, x, 92);
    gWin.addColorStop(0, 'rgba(186, 230, 253, 0.55)');
    gWin.addColorStop(1, 'rgba(56, 189, 248, 0.16)');
    pctx.fillStyle = gWin;
    pctx.fillRect(x, 38, 38, 52);
  }
  // Red/charcoal fascia stripe
  pctx.fillStyle = '#dc2626';
  pctx.fillRect(0, 102, 512, 8);
  // Recessed dark pit garage bays + LED pit-bay strips
  for (const gx of [20, 184, 348]) {
    pctx.fillStyle = '#090d14';
    pctx.fillRect(gx, 122, 144, 134);
    pctx.fillStyle = '#f8fafc';
    pctx.fillRect(gx + 14, 130, 116, 4);
    pctx.fillStyle = '#334155';
    pctx.fillRect(gx + 10, 142, 124, 8);
  }
  const pitBuildingMap = register(new THREE.CanvasTexture(pitCanvas), true, 3, 1);

  // 7b. Street-Circuit City Skyscraper Window Grid Facade
  const cityCanvas = document.createElement('canvas');
  cityCanvas.width = 256;
  cityCanvas.height = 512;
  const cictx = cityCanvas.getContext('2d')!;
  cictx.fillStyle = '#1e293b';
  cictx.fillRect(0, 0, 256, 512);
  for (let y = 14; y < 500; y += 22) {
    for (let x = 12; x < 244; x += 28) {
      const lit = rng() > 0.36;
      cictx.fillStyle = lit
        ? rng() > 0.5
          ? 'rgba(186, 230, 253, 0.72)'
          : 'rgba(253, 224, 150, 0.65)'
        : 'rgba(15, 23, 42, 0.85)';
      cictx.fillRect(x, y, 20, 14);
    }
  }
  const cityFacadeMap = register(new THREE.CanvasTexture(cityCanvas), true, 1, 1);

  // 8. IP-Safe Racing Tire Sidewall Texture
  const tireCanvas = document.createElement('canvas');
  tireCanvas.width = 512;
  tireCanvas.height = 512;
  const tctx = tireCanvas.getContext('2d')!;
  tctx.fillStyle = '#141518';
  tctx.fillRect(0, 0, 512, 512);
  tctx.strokeStyle = 'rgba(255,255,255,0.07)';
  tctx.lineWidth = 3;
  tctx.beginPath();
  tctx.arc(256, 256, 214, 0, Math.PI * 2);
  tctx.stroke();
  tctx.beginPath();
  tctx.arc(256, 256, 152, 0, Math.PI * 2);
  tctx.stroke();
  tctx.strokeStyle = '#ffffff';
  tctx.lineWidth = 20;
  tctx.beginPath();
  tctx.arc(256, 256, 184, 0.34, Math.PI - 0.34);
  tctx.stroke();
  tctx.beginPath();
  tctx.arc(256, 256, 184, Math.PI + 0.34, Math.PI * 2 - 0.34);
  tctx.stroke();
  tctx.fillStyle = '#ffffff';
  tctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
  tctx.textAlign = 'center';
  tctx.textBaseline = 'middle';
  tctx.fillText('JACK', 256, 70);
  tctx.fillText('GRIP', 256, 442);
  const tireSidewallMap = register(new THREE.CanvasTexture(tireCanvas), true, 1, 1);
  tireSidewallMap.wrapS = THREE.ClampToEdgeWrapping;
  tireSidewallMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8b. Classic 4-Groove Tire Tread Texture (2000-2005 Era)
  const grooveCanvas = document.createElement('canvas');
  grooveCanvas.width = 256;
  grooveCanvas.height = 256;
  const grv = grooveCanvas.getContext('2d')!;
  grv.fillStyle = '#18191c';
  grv.fillRect(0, 0, 256, 256);
  grv.fillStyle = '#090a0c';
  for (const gx of [46, 98, 150, 202]) {
    grv.fillRect(gx, 0, 10, 256);
  }
  const tireGroovedMap = register(new THREE.CanvasTexture(grooveCanvas), true, 1, 2);

  // 8c. Braking Distance Marker Boards (150m, 100m, 50m)
  const makeBoard = (label: string) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 118, 118);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 54px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 64, 66);
    const tex = register(new THREE.CanvasTexture(c), true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };
  const board150Map = makeBoard('150');
  const board100Map = makeBoard('100');
  const board50Map = makeBoard('50');

  const drsCanvas = document.createElement('canvas');
  drsCanvas.width = 128;
  drsCanvas.height = 128;
  const dctx = drsCanvas.getContext('2d')!;
  dctx.fillStyle = '#064e3b';
  dctx.fillRect(0, 0, 128, 128);
  dctx.strokeStyle = '#34d399';
  dctx.lineWidth = 6;
  dctx.strokeRect(5, 5, 118, 118);
  dctx.fillStyle = '#ecfdf5';
  dctx.font = '700 40px "JetBrains Mono", monospace';
  dctx.textAlign = 'center';
  dctx.textBaseline = 'middle';
  dctx.fillText('DRS', 64, 66);
  const drsBoardMap = register(new THREE.CanvasTexture(drsCanvas), true, 1, 1);
  drsBoardMap.wrapS = THREE.ClampToEdgeWrapping;
  drsBoardMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Soft Radial Contact Shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const shctx = shCanvas.getContext('2d')!;
  const radGrad = shctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  radGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  radGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.42)');
  radGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shctx.fillStyle = radGrad;
  shctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = register(new THREE.CanvasTexture(shCanvas), true, 1, 1);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Soft Particle Sprite (Tire Smoke / Sparks / Spray)
  const ptCanvas = document.createElement('canvas');
  ptCanvas.width = 64;
  ptCanvas.height = 64;
  const ptctx = ptCanvas.getContext('2d')!;
  const ptGrad = ptctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  ptGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  ptGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.55)');
  ptGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ptctx.fillStyle = ptGrad;
  ptctx.fillRect(0, 0, 64, 64);
  const particleMap = register(new THREE.CanvasTexture(ptCanvas), true, 1, 1);
  particleMap.wrapS = THREE.ClampToEdgeWrapping;
  particleMap.wrapT = THREE.ClampToEdgeWrapping;

  return {
    asphaltMap,
    asphaltNormalMap,
    asphaltRoughnessMap,
    curbMap,
    barrierMap,
    tecproMap,
    catchFenceMap,
    chevronMap,
    paintedRunoffMap,
    grassMap,
    sandMap,
    gravelMap,
    vergeMap,
    carbonMap,
    wheelSpokeMap,
    startFinishMap,
    bannerMap,
    pitBuildingMap,
    cityFacadeMap,
    tireSidewallMap,
    tireGroovedMap,
    board150Map,
    board100Map,
    board50Map,
    drsBoardMap,
    contactShadowMap,
    particleMap,
    dispose: () => {
      textures.forEach((t) => t.dispose());
    },
  };
}
