// Interpreta el texto y los códigos de una boleta chilena. Lo que no es claro queda en null para preguntarlo.
// Mismas reglas que la app Android (Texto, Filas y Lector).
{
const sinTildes = s => s.normalize('NFD').replace(/\p{Mn}+/gu, '');
const norm = s => s == null ? '' : sinTildes(s).toLowerCase().trim().replace(/\s+/g, ' ');
const pesos = n => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const dos = n => String(n).padStart(2, '0');
const fechaCl = f => f ? `${f.slice(8)}-${f.slice(5, 7)}-${f.slice(0, 4)}` : 'sin fecha';
/** Días desde 1970 de una fecha AAAA-MM-DD, sin horas ni zonas. */
const dia = f => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8)) / 864e5;
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`; };
const titulo = s => s.trim().toLowerCase().split(/\s+/).filter(Boolean)
  .map((p, i) => i && /^(de|del|y|e)$/.test(p) ? p : p[0].toUpperCase() + p.slice(1)).join(' ');

/** Devuelve el RUT como 12.345.678-9, o null si el dígito verificador no calza. */
function rut(s) {
  const x = s.toUpperCase().replace(/[^0-9K]/g, '');
  if (!/^\d{7,8}[0-9K]$/.test(x)) return null;
  const n = x.slice(0, -1);
  let suma = 0, m = 2;
  for (let i = n.length - 1; i >= 0; i--, m = m === 7 ? 2 : m + 1) suma += n[i] * m;
  const d = 11 - suma % 11, dv = d === 11 ? '0' : d === 10 ? 'K' : String(d);
  return dv === x.at(-1) ? pesos(+n).slice(1) + '-' + dv : null;
}

/** Junta los trozos {texto, x, y, alto, angulo} que están a la misma altura del papel, aunque la foto esté inclinada. */
function filas(trozos) {
  if (!trozos.length) return [];
  const ang = trozos.map(t => t.angulo).sort((a, b) => a - b), a = -ang[ang.length >> 1] * Math.PI / 180;
  const p = trozos.map(t => ({ t, y: t.x * Math.sin(a) + t.y * Math.cos(a), x: t.x * Math.cos(a) - t.y * Math.sin(a) })).sort((u, v) => u.y - v.y);
  const out = [];
  let fila = [], y = 0;
  const cerrar = () => out.push(fila.sort((u, v) => u.x - v.x).map(q => q.t.texto).join('  '));
  for (const q of p) {
    if (fila.length && q.y - y > 0.55 * Math.min(q.t.alto, fila[0].t.alto)) { cerrar(); fila = []; }
    fila.push(q);
    y = fila.reduce((s, f) => s + f.y, 0) / fila.length;
  }
  cerrar();
  return out;
}

const PEAJE = 'Peaje', COMIDA = 'Viaticos Alimentación', OTROS = 'Otros';
/** Nombres exactos de la hoja Datos y su cuenta. */
const TIPOS = [[PEAJE, '30403'], [COMIDA, '30303'], ['Estacionamientos', '30402'], ['Combustible Maquinaria', '30304'],
  ['Materiales Eléctricos', '30202'], ['Mantención Vehículos', '30411'], ['Mantenimiento', '30880'],
  ['Fletes y Encomiendas de Proyectos', '30316'], ['Finiquito', '20150'], [OTROS, '0']];

const MONTO = /(?<![\d.,])([1-9]\d{0,2}(?:[.,] ?\d{3})+|[1-9]\d{1,6})(?:[.,]00)?(?![\d]|[.,]\d)/g;
const F_NUM = /(?<![\d./-])([0-3]?\d)\s?([/.-])\s?([01]?\d)\s?\2\s?(20\d\d|\d\d)(?![\d./-])/g;
const F_ISO = /(?<!\d)(20\d\d)[/.-]([01]?\d)[/.-]([0-3]?\d)(?!\d)/g;
const F_MES = /(?<!\d)([0-3]?\d)\s*(?:[/.-]|de)?\s*(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*\.?\s*(?:[/.-]|del?)?\s*(20\d\d|\d\d)(?!\d)/g;
const MESES = 'enefebmarabrmayjunjulagosepoctnovdic';

/** codigos: [{texto, pdf417}]. Devuelve {boleta, variasBoletas, puntaje, filas}. */
function leer(fs, codigos, hoy) {
  const n = fs.map(f => sinTildes(f).toLowerCase().trim()), todo = n.join('\n');
  const numeros = new Set(), timbres = new Set();
  for (const c of codigos) {
    if (c.pdf417 && c.texto.includes('<TED')) timbres.add(c.texto);
    else if (!c.pdf417 && /^\d{10,30}$/.test(c.texto)) numeros.add(c.texto);
  }
  const plazas = n.filter(f => /\b(plaza|estacion)\s*:/.test(f)).length;
  const peaje = /\bplaza\s*:|\b(peaje|concesionaria|concesion)\b|\bvia\s*:|ruta de los lagos|ruta de la araucania/.test(todo);
  const b = { descripcion: peaje ? plaza(fs) : comercio(fs, n), fecha: fecha(n, hoy), nDoc: documento(n, numeros),
    tipo: peaje ? PEAJE : tipo(todo), monto: comprobar(monto(n), n), foto: null, cheque: /pago\s*:?\s*cheque/.test(todo),
    montoManual: false, sinDoc: false, sinFecha: false, docDeTexto: false };
  // Número largo leído del texto y no de un código de barras: conviene compararlo
  b.docDeTexto = b.nDoc != null && b.nDoc.length > 10 && !numeros.size;
  if (timbres.size === 1) timbre([...timbres][0], b, hoy);
  // Si no se entendió ni la fecha ni el número, la foto está borrosa: tampoco se confía en el monto
  if (!timbres.size && b.fecha == null && b.nDoc == null && fs.length >= 6) b.monto = null;
  return { boleta: b, filas: fs, variasBoletas: numeros.size > 1 || timbres.size > 1 || plazas > 1,
    puntaje: (b.fecha ? 3 : 0) + (b.monto ? 3 : 0) + (b.nDoc ? 1 : 0) + (b.tipo ? 1 : 0) };
}

/** Timbre electrónico del SII: trae folio, fecha y monto exactos. */
function timbre(x, b, hoy) {
  const et = e => x.match(new RegExp(`<${e}>([^<]+)</${e}>`))?.[1].trim();
  const folio = et('F'), fe = et('FE'), mnt = et('MNT'), rs = et('RS');
  if (/^\d{1,12}$/.test(folio ?? '')) { b.nDoc = folio; b.docDeTexto = false; }
  if (/^\d{4}-\d\d-\d\d$/.test(fe ?? '')) b.fecha = valida(+fe.slice(0, 4), +fe.slice(5, 7), +fe.slice(8), hoy) ?? b.fecha;
  if (/^[1-9]\d{1,7}$/.test(mnt ?? '')) b.monto = +mnt;
  if (rs && b.descripcion == null) b.descripcion = titulo(rs);
}

function valida(a, m, d, hoy) {
  if (a < 100) a += 2000;
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  const t = f / 864e5, h = dia(hoy);
  return t > h || t < h - 400 ? null : `${a}-${dos(m)}-${dos(d)}`;
}
/** Una fecha leída de hace más de cuatro meses suele ser un año mal leído: mejor preguntarla. */
function leida(a, m, d, hoy) {
  const f = valida(a, m, d, hoy);
  return f && dia(f) < dia(hoy) - 120 ? null : f;
}

function fechas(s, hoy) {
  const out = [];
  s = s.replace(/(?<=[\d/.-])[ol](?=[\d/.-])/g, '0');
  for (const m of s.matchAll(F_ISO)) out.push(leida(+m[1], +m[2], +m[3], hoy));
  // "1/12/26" en vez de "11/12/26": al día le falta un dígito
  for (const m of s.matchAll(F_NUM)) if (!(m[1].length === 1 && m[3].length === 2)) out.push(leida(+m[4], +m[3], +m[1], hoy));
  for (const m of s.matchAll(F_MES)) out.push(leida(+m[3], MESES.indexOf(m[2]) / 3 + 1, +m[1], hoy));
  return out.filter(Boolean);
}
function fecha(n, hoy) {
  const conPalabra = new Set(), otras = new Set();
  for (const f of n) {
    if (/\bd\.?\s?s\.?\s|\bmop\b|m\.o\.p|\bres\b|resolucion|decreto|vence|vigencia/.test(f)) continue;
    const s = /fecha|emision|paytime/.test(f) ? conPalabra : otras;
    fechas(f, hoy).forEach(x => s.add(x));
  }
  const s = conPalabra.size ? conPalabra : otras;
  return s.size === 1 ? [...s][0] : null; // con fechas distintas no se elige ninguna
}

function montoEn(s) {
  // Un punto o coma seguido de uno o dos dígitos es un monto cortado, no un número entero
  for (const m of s.replace(/(?<=\d)[.,]00(?!\d)/g, '').matchAll(MONTO)) {
    const v = +m[1].replace(/\D/g, '');
    if (v >= 50 && v <= 9999999) return v;
  }
  return null;
}
/** Contrasta el total con el IVA impreso. Si no calza, o si nada respalda un total poco común, se pregunta. */
function comprobar(m, n) {
  if (m == null) return null;
  for (const f of n) {
    const k = f.match(/\biva\b.*?([1-9]\d{0,2}(?:[.,]\d{3})+|[1-9]\d{1,6})\s*$/);
    if (!k || f.includes('incluid') && !f.includes('$')) continue;
    return Math.abs(Math.round(m * 19 / 119) - k[1].replace(/\D/g, '')) <= 2 ? m : null;
  }
  return m % 10 ? null : m;
}
function monto(n) {
  const claves = [/\btotal\b(?!\s*(neto|iva|items|articulos))/, /\b(tarifa?|importe|valor)\b/, /\bmonto\b(?!\s*(neto|iva|exento))/, /\b(cobrar|pago|pagado|precio)\s*:/];
  for (const [c, k] of claves.entries()) {
    const v = new Set();
    let ilegible = false;
    n.forEach((f, i) => {
      const m = f.match(k);
      if (!m || /\bsub\s?total\b|\bneto\b/.test(f)) return;
      if (/\b(iva|descuento)\b/.test(f) && !/\btotal\b.*\d/.test(f)) return;
      const resto = f.slice(m.index + m[0].length);
      let x = montoEn(resto);
      if (x == null && /\d/.test(resto)) { if (!c) ilegible = true; }
      else if (x == null && /^[$sclp:\s]*[\d.,]+$/.test(n[i + 1] ?? '')) x = montoEn(n[i + 1]);
      if (x != null) v.add(x);
    });
    if (v.size === 1) return [...v][0];
    if (v.size > 1 || ilegible) return null; // montos distintos o cortados: se pregunta
  }
  // Sin palabra clave legible: sirve si en toda la boleta hay un único monto con signo $
  const v = new Set();
  for (const f of n) {
    if (/\b(iva|neto|descuento)\b/.test(f)) return null;
    for (const s of f.split('$').slice(1)) {
      const x = montoEn(s);
      if (x == null) return null;
      v.add(x);
    }
  }
  return v.size === 1 ? [...v][0] : null;
}

function documento(n, barras) {
  if (barras.size === 1) return [...barras][0];
  for (const f of n) {
    const m = f.match(/\b[i1l]d\s*[:;.]\s*(\d[\d ]{11,30})$/);
    if (m) return m[1].replace(/ /g, '');
  }
  for (let i = 0; i < n.length; i++) {
    if (!/\b(boleta|folio|factura)\b/.test(n[i]) || n[i].includes('valido como')) continue;
    for (const f of n.slice(i, i + 3)) {
      const m = f.match(/(?:\bn\s?[°ºo*.]{0,2}\s?:?|folio\s*:?|electronica\s*:?)\s*(\d{2,10})\b(?![.,/-]\d)/);
      if (m) return m[1];
    }
  }
  for (const f of n) {
    const m = f.match(/(?:aprobacion|autorizacion|cod\.? ?aut[a-z]*\.?)\s*[:.]?\s*(\d{4,8})\b/);
    if (m) return m[1];
  }
  for (const f of n) if (/^[\d ]{15,45}$/.test(f) && /^\d{15,24}$/.test(f.replace(/ /g, ''))) return f.replace(/ /g, '');
  return null;
}

const REGLAS = [
  ['Estacionamientos', /estacionamiento|parking|parquimetro/],
  ['Combustible Maquinaria', /\bcopec\b|\bshell\b|petrobras|aramco|diesel|gasolina|combustible/],
  ['Fletes y Encomiendas de Proyectos', /encomienda|starken|chilexpress|correos ?chile|blue ?express|\bflete/],
  ['Mantención Vehículos', /neumatic|vulcaniz|lubricent|repuestos|lavado de auto/],
  [COMIDA, /restaura|rotiser|panader|pasteler|supermerc|almacen|cafeteria|\bcafe\b|sandwich|colacion|alimento|minimarket|unimarc|\blider\b|\bjumbo\b|santa isabel|mcdonald|pizz|sushi|comida|empanada|cocineria|completos/],
  ['Materiales Eléctricos', /electric(?:os|idad)\b|ferreteria electrica|\brexel\b|\bdartel\b|\bvitel\b/]];
function tipo(t) {
  const h = REGLAS.filter(r => r[1].test(t));
  return h.length === 1 ? h[0][0] : null; // si calza con dos, se pregunta
}

/** Plazas ya vistas: corrige letras mal leídas y unifica el nombre. */
const PLAZAS = [['launion', 'La Unión'], ['launionriobueno', 'La Unión-Río Bueno'], ['lanco', 'Lanco'], ['quepe', 'Quepe'],
  ['osornopilauco', 'Osorno Pilauco'], ['cuatrovientos', 'Cuatro Vientos'], ['bypassmontt', 'Bypass Puerto Montt'],
  ['bypasspuertomontt', 'Bypass Puerto Montt'], ['troncal', 'Troncal']];
function plaza(fs) {
  for (const f of fs) {
    const m = f.match(/(?:plaza|estaci[oó]n)[\s:;]*([\p{L}0][\p{L}0 ._\-]*?)(?=\s+v[ií1l]a(?![\p{L}\d])|\s*[:;]|\s*\d|$)/iu);
    if (!m) continue;
    const t = titulo(m[1].replace(/_/g, ' ').replace(/0/g, 'o').replace(/\s+v[ií1l]a$/i, '').replace(/[\s.-]+$/, '')), c = norm(t).replace(/[ .-]+/g, '');
    if (c.length < 3) return null;
    const k = PLAZAS.find(p => distancia(c, p[0]) <= (c.length < 7 ? 1 : 2));
    return 'Peaje ' + (k ? k[1] : t);
  }
  return null;
}
function distancia(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(Math.min(d[j], d[j - 1]) + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = t;
    }
  }
  return d[b.length];
}

const RUIDO = /getnet|transbank|compra|valido|\brut\b|r\.u\.t|comprobante|bci|pagos|boleta|copia|cliente|\btuu\b|venta|tarjeta|visa|debito|credito|\bsii\b|fecha|hora|total|\biva\b|\baid\b|terminal|serie|calle|\bs\/n\b|av\.|avenida|pasaje|telefono|fono|www|name|code|paytime|\bcif\b|duplicado|emisor|giro|\bchile\b|monto|efectivo|gracias|verifique|cajer|^n[°ºo]/;
const RUBRO = /panader|supermerc|rotiser|restaura|almacen|minimarket|pasteler|cafe|ferreter|estacionamiento|comercial|farmacia|servicentro|sandwich|hotel|hostal|mall/;
function comercio(fs, n) {
  let primero = null;
  for (let i = 0; i < Math.min(n.length, 14); i++) {
    const f = n[i];
    if (RUIDO.test(f) || f.replace(/[^a-z]/g, '').length < 4 || f.replace(/\D/g, '').length > 3) continue;
    const limpio = titulo(fs[i].replace(/[^\p{L}\d&.' \-]/gu, ' '));
    if (RUBRO.test(f) && !f.includes('por menor')) return limpio;
    if (primero == null && /[a-z]{5,}/.test(f)) primero = limpio;
  }
  return primero;
}

globalThis.Texto = { sinTildes, norm, pesos, fechaCl, dia, hoy, titulo, rut };
globalThis.Lector = { PEAJE, COMIDA, OTROS, TIPOS, filas, leer, valida };
}
