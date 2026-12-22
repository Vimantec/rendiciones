// Llena la planilla de la empresa cambiando solo las celdas necesarias; macros, listas y logo quedan igual.
{
const { norm, sinTildes, dia } = Texto, F1 = 11, N = 44;
const HOJA = 'xl/worksheets/sheet1.xml', DATOS = 'xl/worksheets/sheet2.xml', CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml',
  REG = 'xl/pivotCache/pivotCacheRecords1.xml', TABLA = 'xl/pivotTables/pivotTable1.xml';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function nombreArchivo(nombre, f) {
  const p = sinTildes(nombre).replace(/[^A-Za-z ]/g, '').trim().split(/\s+/);
  return `${f}_Rendición_Caja_${p.length > 2 ? p[0] + '_' + p.at(-2) : p.join('_')}_${MESES[+f.slice(5, 7) - 1]}.xlsm`;
}
const serial = f => String(dia(f) - dia('1899-12-30'));
// XML 1.0 no admite caracteres de control
const esc = s => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function cambiar(x, patron, nuevo) {
  const m = x.match(patron);
  if (!m) throw new Error('La plantilla cambió: ' + patron);
  return x.slice(0, m.index) + nuevo + x.slice(m.index + m[0].length);
}
/** Cambia el valor de una celda conservando su estilo y su fórmula. */
function celda(x, ref, valor, texto) {
  const m = x.match(new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>(.*?)</c>)`, 's'));
  if (!m) throw new Error('La plantilla no tiene la celda ' + ref);
  const at = m[1].replace(/ t="\w+"/g, ''), f = m[2]?.match(/<f[^>]*?(?:\/>|>.*?<\/f>)/s)?.[0] ?? '';
  const c = `<c r="${ref}"${at}` + (valor == null ? (f ? `>${f}</c>` : '/>') : !texto ? `>${f}<v>${valor}</v></c>`
    : f ? ` t="str">${f}<v>${esc(valor)}</v></c>` : ` t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`);
  return x.slice(0, m.index) + c + x.slice(m.index + m[0].length);
}

/** Partes de la planilla, desde los bytes del .xlsm o desde el texto de planilla.json (sin macro). */
const abrirXlsm = bytes => fflate.unzipSync(bytes);
const abrirTexto = partes => Object.fromEntries(Object.entries(partes).map(([n, t]) => [n, n.endsWith('.png') ? Uint8Array.from(atob(t), c => c.charCodeAt(0)) : fflate.strToU8(t)]));

/** Devuelve los bytes de la rendición. */
function generar(partes, m) {
  const z = { ...partes }, lee = n => fflate.strFromU8(z[n]), pon = (n, s) => { z[n] = fflate.strToU8(s); };
  let h = lee(HOJA), d = lee(DATOS);
  for (const [c, v] of [['B5', m.nombre], ['C5', m.rut], ['D5', m.cargo], ['G5', m.rut], ['H5', m.nombre], ['I5', m.cargo]]) d = celda(d, c, v, true);
  for (const [c, v] of [['C5', m.rut], ['A5', m.nombre], ['D5', m.cargo]]) h = celda(h, c, v, true);
  h = celda(h, 'D7', serial(m.fechaRendicion), false);
  for (let i = 0; i < N; i++) {
    const b = m.boletas[i], r = F1 + i;
    const cuenta = b && Lector.TIPOS.find(t => t[0] === b.tipo)[1];
    h = celda(h, 'B' + r, b?.descripcion, true);
    h = celda(h, 'C' + r, b && m.motivo, true);
    h = celda(h, 'D' + r, b?.fecha ? serial(b.fecha) : null, false);
    h = celda(h, 'E' + r, b?.nDoc, true);
    h = celda(h, 'F' + r, b?.tipo, true);
    h = celda(h, 'G' + r, b?.monto, false);
    h = celda(h, 'H' + r, b ? cuenta : '', !b);
  }
  h = celda(h, 'G55', m.total(), false);
  pon(HOJA, tablaDinamica(lee, pon, h, m));
  pon(DATOS, d);
  return fflate.zipSync(z);
}

/** Deja la tabla dinámica con los totales por tipo; además Excel la recalcula al abrir. */
function tablaDinamica(lee, pon, h, m) {
  const tipos = [...Lector.TIPOS.map(t => t[0]), '']; // en el orden de la plantilla; '' es la fila vacía
  const orden = (a, b) => !a ? 1 : !b ? -1 : norm(a) < norm(b) ? -1 : 1, vacias = m.boletas.length < N;
  const usados = tipos.filter(t => t && m.boletas.some(b => b.tipo === t)).sort(orden), usado = t => t ? usados.includes(t) : vacias;
  const montos = m.boletas.map(b => b.monto);

  let c = cambiar(lee(CACHE), /<sharedItems containsBlank="1" count="\d+">.*?<\/sharedItems>/s, `<sharedItems containsBlank="1" count="${tipos.length}">`
    + tipos.map(t => (t ? `<s v="${esc(t)}"` : '<m') + (usado(t) ? '/>' : ' u="1"/>')).join('') + '</sharedItems>');
  c = cambiar(c, /<sharedItems contains(?:SemiMixedTypes|String)="0"[^>]*\/>/, `<sharedItems ${vacias ? 'containsString="0" containsBlank="1"' : 'containsSemiMixedTypes="0" containsString="0"'}`
    + ` containsNumber="1" containsInteger="1" minValue="${Math.min(...montos)}" maxValue="${Math.max(...montos)}"/>`);
  pon(CACHE, c);
  const r = lee(REG), ini = r.indexOf('>', r.indexOf('<pivotCacheRecords')) + 1;
  pon(REG, r.slice(0, ini) + m.boletas.map(b => `<r><x v="${tipos.indexOf(b.tipo)}"/><n v="${b.monto}"/></r>`).join('')
    + `<r><x v="${tipos.length - 1}"/><m/></r>`.repeat(N - m.boletas.length) + '</pivotCacheRecords>');

  const lista = [...tipos].sort(orden);
  let t = cambiar(lee(TABLA), /<items count=.*?<\/items>/s, `<items count="${lista.length + 1}">`
    + lista.map(t => `<item${t ? '' : ' h="1"'}${usado(t) ? '' : ' m="1"'} x="${tipos.indexOf(t)}"/>`).join('') + '<item t="default"/></items>');
  t = cambiar(t, /<rowItems.*?<\/rowItems>/s, `<rowItems count="${usados.length + 1}">`
    + usados.map(u => lista.indexOf(u)).map(i => i ? `<i><x v="${i}"/></i>` : '<i><x/></i>').join('') + '<i t="grand"><x/></i></rowItems>');
  pon(TABLA, cambiar(t, /ref="K1:L\d+"/, `ref="K1:L${usados.length + 2}"`));

  const eK = h.match(/<c r="K2" s="(\d+)"/)[1], eL = h.match(/<c r="L2" s="(\d+)"/)[1];
  const filas = usados.map(u => [u, m.boletas.reduce((s, b) => s + (b.tipo === u ? b.monto : 0), 0)]);
  [...filas, ['Total general', m.total()]].forEach(([nombre, suma], i) => {
    const celdaRe = l => new RegExp(`<c r="${l}${i + 2}"[^>]*?(?:/>|>.*?</c>)`, 's');
    h = cambiar(h, celdaRe('K'), `<c r="K${i + 2}" s="${eK}" t="inlineStr"><is><t>${esc(nombre)}</t></is></c>`);
    h = cambiar(h, celdaRe('L'), `<c r="L${i + 2}" s="${eL}"><v>${suma}</v></c>`);
  });
  return h;
}

globalThis.Excel = { nombreArchivo, abrirXlsm, abrirTexto, generar };
}
