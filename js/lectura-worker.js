// Lee las fotos fuera de la pantalla, dentro del propio dispositivo: encuentra las líneas de texto, las reconoce y busca códigos.
// Modelos PP-OCR (Apache-2.0) con ONNX Runtime Web; códigos con ZXing.
importScripts('../lib/ort.wasm.min.js', '../lib/zxing.js');
const LIB = new URL('../lib/', self.location.href).href;
const PESOS = { 'det.json': 0, 'rec.json': 0, 'ort-wasm-simd-threaded.wasm': 0, 'zxing_reader.wasm': 0 };
let det, rec, dic, listo;

async function bajar(nombre, avance) {
  const r = await fetch(LIB + nombre);
  if (!r.ok) throw new Error(`No se pudo bajar ${nombre} (${r.status})`);
  const partes = [], l = r.body.getReader();
  let n = 0;
  for (let p; !(p = await l.read()).done;) { partes.push(p.value); n += p.value.length; avance(nombre, n); }
  const todo = new Uint8Array(n);
  let i = 0;
  for (const p of partes) { todo.set(p, i); i += p.length; }
  return todo;
}

async function preparar() {
  let ultimo = 0;
  const avance = (f, n) => {
    PESOS[f] = n;
    if (Date.now() - ultimo > 150) { ultimo = Date.now(); postMessage({ bajado: Object.values(PESOS).reduce((a, b) => a + b) }); }
  };
  const [d, r, w, z] = await Promise.all(Object.keys(PESOS).map(f => bajar(f, avance)));
  const deJson = b => JSON.parse(new TextDecoder().decode(b)), bytes = s => { const x = atob(s), u = new Uint8Array(x.length); for (let i = 0; i < u.length; i++) u[i] = x.charCodeAt(i); return u; };
  const jr = deJson(r);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = LIB;
  ort.env.wasm.wasmBinary = w;
  ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: z.buffer } });
  const o = { executionProviders: ['wasm'] };
  det = await ort.InferenceSession.create(bytes(deJson(d).onnx), o);
  rec = await ort.InferenceSession.create(bytes(jr.onnx), o);
  dic = jr.letras; // la primera es "nada"
}

/** Foto a tensor en orden azul, verde, rojo, como se entrenaron los modelos. */
function tensor(ctx, w, h, media, desv) {
  const p = ctx.getImageData(0, 0, w, h).data, n = w * h, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (p[i * 4 + 2 - c] / 255 - media[c]) / desv[c];
  return new ort.Tensor('float32', x, [1, 3, h, w]);
}
const lienzo = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });

/** Rectángulo de menor área que encierra los puntos: centro, largo, alto y ángulo en radianes. */
function rectangulo(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const media = ps => { const h = []; for (const p of ps) { while (h.length > 1 && cruz(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const borde = [...media(pts), ...media([...pts].reverse())];
  let mejor = null;
  borde.forEach((p, i) => {
    const q = borde[(i + 1) % borde.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), s = Math.sin(a);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of borde) {
      const u = x * c + y * s, v = y * c - x * s;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (!mejor || w * h < mejor.w * mejor.h) { const u = (x0 + x1) / 2, v = (y0 + y1) / 2; mejor = { x: u * c - v * s, y: u * s + v * c, w, h, a }; }
  });
  return mejor;
}

/** Líneas de texto de la foto, en píxeles de la foto. */
async function detectar(foto, lado) {
  const k = lado / Math.max(foto.width, foto.height), m = v => Math.max(32, Math.round(v * k / 32) * 32);
  const w = m(foto.width), h = m(foto.height), ctx = lienzo(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(foto, 0, 0, w, h);
  const r = await det.run({ [det.inputNames[0]]: tensor(ctx, w, h, [.485, .456, .406], [.229, .224, .225]) });
  const p = r[det.outputNames[0]].data, visto = new Uint8Array(w * h), out = [], pila = new Int32Array(w * h);
  for (let i = 0; i < p.length; i++) {
    if (visto[i] || p[i] <= .3) continue;
    let n = 1, suma = 0, area = 0;
    const pts = [];
    pila[0] = i; visto[i] = 1;
    while (n) {
      const j = pila[--n], x = j % w, y = j / w | 0;
      area++; suma += p[j];
      let orilla = false;
      for (const [q, ok] of [[j - 1, x > 0], [j + 1, x < w - 1], [j - w, y > 0], [j + w, y < h - 1]]) {
        if (!ok || p[q] <= .3) { orilla = true; continue; }
        if (!visto[q]) { visto[q] = 1; pila[n++] = q; }
      }
      if (orilla) pts.push([x, y]);
    }
    if (area < 20 || suma / area < .5 || pts.length < 4) continue;
    const c = rectangulo(pts);
    if (!c || Math.min(c.w, c.h) < 3) continue;
    const crece = 1.6 * c.w * c.h / (c.w + c.h); // el modelo marca el centro de la línea, más angosto que las letras
    const kx = foto.width / w, ky = foto.height / h;
    out.push({ x: c.x * kx, y: c.y * ky, w: (c.w + crece) * kx, h: (c.h + crece) * ky, a: c.a });
  }
  return out;
}

/** Deja el largo de la línea apuntando hacia la derecha de una foto girada g cuartos de vuelta. */
function orientar(c, g) {
  let { w, h, a } = c;
  if (h > w) { [w, h] = [h, w]; a += Math.PI / 2; }
  const ref = -g * Math.PI / 2;
  while (a - ref > Math.PI / 2) a -= Math.PI;
  while (a - ref <= -Math.PI / 2) a += Math.PI;
  return { ...c, w, h, a };
}

async function reconocer(foto, c) {
  const alto = 48, ancho = Math.min(1600, Math.max(48, Math.ceil(c.w / c.h * alto / 8) * 8)), ctx = lienzo(ancho, alto), k = alto / c.h;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(ancho / 2, alto / 2);
  ctx.scale(ancho / c.w, k);
  ctx.rotate(-c.a);
  ctx.drawImage(foto, -c.x, -c.y);
  const r = (await rec.run({ [rec.inputNames[0]]: tensor(ctx, ancho, alto, [.5, .5, .5], [.5, .5, .5]) }))[rec.outputNames[0]];
  const [, T, C] = r.dims, d = r.data;
  let s = '', antes = 0, suma = 0, n = 0;
  for (let t = 0; t < T; t++) {
    let mejor = 0, v = d[t * C];
    for (let i = 1; i < C; i++) if (d[t * C + i] > v) { v = d[t * C + i]; mejor = i; }
    if (mejor && mejor !== antes) { s += dic[mejor]; suma += v; n++; }
    antes = mejor;
  }
  return { texto: s.trim(), seguro: n ? suma / n : 0 };
}

/** Cuartos de vuelta que hay que girar la foto para que el texto quede derecho. */
async function giro(foto, cajas) {
  const largas = cajas.filter(c => Math.max(c.w, c.h) > 2.5 * Math.min(c.w, c.h)).sort((a, b) => b.w * b.h - a.w * a.h);
  if (largas.length < 2) return 0;
  const parada = largas.filter(c => { const o = c.w > c.h ? c.a : c.a + Math.PI / 2; return Math.abs(Math.sin(o)) > .71; }).length > largas.length / 2;
  let mejor = 0, puntos = -1;
  for (const g of parada ? [1, 3] : [0, 2]) {
    let s = 0;
    for (const c of largas.slice(0, 8)) { const r = await reconocer(foto, orientar(c, g)); s += r.seguro * Math.min(r.texto.length, 20); }
    if (s > puntos) { puntos = s; mejor = g; }
  }
  return mejor;
}

async function leer(foto) {
  await listo;
  const ctx = lienzo(foto.width, foto.height);
  ctx.drawImage(foto, 0, 0);
  const cods = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, foto.width, foto.height),
    { formats: ['Code128', 'Code39', 'ITF', 'PDF417'], tryHarder: true, maxNumberOfSymbols: 8 });
  const cajas = await detectar(foto, Math.min(1280, Math.max(960, Math.max(foto.width, foto.height))));
  const g = await giro(foto, cajas), trozos = [];
  for (const c0 of cajas) {
    const c = orientar(c0, g), { texto, seguro } = await reconocer(foto, c);
    if (!texto || seguro < .5) continue;
    // Coordenadas en la foto ya girada
    const t = g * Math.PI / 2, x = c.x * Math.cos(t) - c.y * Math.sin(t), y = c.x * Math.sin(t) + c.y * Math.cos(t);
    trozos.push({ texto, x, y, alto: c.h * .7, angulo: (c.a + t) * 180 / Math.PI });
  }
  return { trozos, giro: g, codigos: cods.filter(c => c.isValid !== false && c.text).map(c => ({ texto: c.text, pdf417: c.format === 'PDF417' })) };
}

listo = preparar();
listo.then(() => postMessage({ listo: true }), e => postMessage({ error: String(e?.message ?? e) }));
onmessage = async ({ data: { id, foto } }) => {
  try { postMessage({ id, ...await leer(foto) }); }
  catch (e) { postMessage({ id, falla: String(e?.message ?? e) }); }
  foto.close();
};
