// La pantalla: muestra el chat, recibe fotos, guarda en el dispositivo y entrega el Excel.
{
const $ = id => document.getElementById(id), LADO = 2600, GUARDADA = 1800, XLSM = 'application/vnd.ms-excel.sheet.macroEnabled.12';
const MB = 1048576, BAJADA = 27.03e6;
const crear = (et, props = {}, ...hijos) => { const e = Object.assign(document.createElement(et), props); e.append(...hijos); return e; };

// ---------- Guardado: IndexedDB, y si el navegador no deja, solo en memoria ----------

const memoria = new Map();
const base = new Promise(ok => {
  try {
    const r = indexedDB.open('rendiciones', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('d');
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); }
});
async function dato(modo, f, k, v) {
  const b = await base;
  if (b) try {
    return await new Promise((ok, no) => {
      const t = b.transaction('d', modo), r = f(t.objectStore('d'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } catch (e) { if (modo === 'readwrite') avisar('No se pudo guardar. Revisa el espacio del dispositivo.'); console.error(e); }
  return v === undefined ? memoria.get(k) : void memoria.set(k, v);
}
const lee = async k => await dato('readonly', s => s.get(k), k) ?? memoria.get(k);
const pon = (k, v) => dato('readwrite', s => s.put(v, k), k, v);
const borra = k => { memoria.delete(k); return dato('readwrite', s => s.delete(k), k); };

// ---------- Pantalla ----------

let motor, leyendo = 0, mostrados = 0, chatMostrado = null;
const urls = new Map();
const PISTAS = { NOMBRE: 'Nombre y apellidos', RUT: '12.345.678-9', CARGO: 'Cargo', P_MONTO: 'Total en pesos', P_FECHA: 'dd-mm-aaaa', P_DOC: 'Número', MOTIVO: 'Motivo u obra' };

async function urlFoto(k) {
  if (!urls.has(k)) { const b = await lee(k); if (!b) return null; urls.set(k, URL.createObjectURL(b)); }
  return urls.get(k);
}
function burbuja(m) {
  if (!m.foto) return crear('div', { className: 'm' + (m.mio ? ' mio' : ''), textContent: m.texto });
  const img = crear('img', { alt: 'Foto de boleta' }), b = crear('button', { className: 'foto', type: 'button', ariaLabel: 'Ampliar foto' }, img);
  urlFoto(m.foto).then(u => { if (u) { img.onload = alFinal; img.src = u; } else b.remove(); });
  b.onclick = async () => ventana([crear('img', { src: await urlFoto(m.foto), alt: 'Foto de boleta ampliada' })], [['Cerrar']]);
  return b;
}
const alFinal = () => { $('rollo').scrollTop = $('rollo').scrollHeight; };

function pintar() {
  const chat = $('chat');
  chat.querySelector('.leyendo')?.remove();
  if (chatMostrado !== motor.chat) { chat.replaceChildren(); chatMostrado = motor.chat; mostrados = Math.max(0, motor.chat.length - 60); }
  for (; mostrados < motor.chat.length; mostrados++) chat.append(burbuja(motor.chat[mostrados]));
  if (leyendo) chat.append(crear('div', { className: 'leyendo', textContent: !lector.listo && !lector.error ? 'La leeré apenas termine de prepararse el lector…' : leyendo === 1 ? 'Leyendo la foto…' : `Leyendo ${leyendo} fotos…` }));

  const n = motor.boletas.length, cuantas = n + (n === 1 ? ' boleta' : ' boletas');
  $('resumen').textContent = n ? `${cuantas}, ${Texto.pesos(motor.total())}` : 'Sin boletas todavía';
  $('ver').hidden = !n;
  $('recibo').replaceChildren(crear('h2', { textContent: motor.nombre ?? 'Tu rendición' }), crear('p', { textContent: n ? cuantas : 'Aquí se suman las boletas que confirmes.' }),
    crear('ol', { hidden: !n }, ...motor.boletas.map(b => crear('li', {}, crear('span', { textContent: b.descripcion }, crear('small', { textContent: `${Texto.fechaCl(b.fecha)}, ${b.tipo}` })), Texto.pesos(b.monto)))),
    crear('div', { className: 'total' }, crear('span', { textContent: 'Total' }), crear('span', { textContent: Texto.pesos(motor.total()) })));

  $('opciones').replaceChildren(...motor.opciones().map(o => crear('button', { type: 'button', textContent: o.texto, className: o.principal ? 'principal' : '', onclick: () => tocar(o.id) })));
  const e = motor.entrada(), campo = $('campo');
  $('escribir').hidden = e === 'NADA';
  if (e !== 'NADA') {
    campo.placeholder = PISTAS[motor.estado] ?? 'Escribe aquí';
    campo.inputMode = e === 'NUMERO' ? 'numeric' : 'text';
    campo.autocapitalize = motor.estado === 'NOMBRE' ? 'words' : 'sentences';
    campo.focus({ preventScroll: true });
  }
  alFinal();
}
async function cambio() { pintar(); await pon('estado', JSON.parse(JSON.stringify(motor))); }

let reloj;
function avisar(s) {
  $('aviso').textContent = s;
  $('aviso').hidden = false;
  clearTimeout(reloj);
  reloj = setTimeout(() => { $('aviso').hidden = true; }, 5000);
}
/** botones: [texto, acción, principal] */
function ventana(contenido, botones) {
  const v = $('ventana');
  v.replaceChildren(...contenido, crear('menu', {}, ...botones.map(([t, f, p]) => crear('button', { type: 'button', textContent: t, className: p ? 'principal' : '', onclick: () => { v.close(); f?.(); } }))));
  v.showModal();
}

// ---------- Acciones ----------

// Sin formulario: algunos marcos donde se muestra la página no dejan enviarlos
function enviar() {
  const s = $('campo').value;
  if (!s.trim()) return;
  $('campo').value = '';
  motor.texto(s, Texto.hoy());
  cambio();
}
$('enviar').onclick = enviar;
$('campo').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); enviar(); } };
$('ver').onclick = () => ventana([$('recibo').cloneNode(true)], [['Cerrar']]);

function tocar(id) {
  const hoy = Texto.hoy();
  switch (id) {
    case 'camara': return tomarFoto();
    case 'galeria': return $(id).click();
    case 'calendario': {
      const f = crear('input', { type: 'date', className: 'campo', max: hoy, value: hoy, id: 'fecha', ariaLabel: 'Fecha de la boleta' });
      return ventana([crear('p', { textContent: 'Fecha de la boleta' }), f], [['Cancelar'], ['Usar esta fecha', () => { if (f.value) { motor.fechaElegida(f.value, hoy); cambio(); } }, true]]);
    }
    case 'compartir': return enviarExcel();
    case 'fotos': return enviarFotos();
    case 'terminar': if (leyendo) return avisar('Espera a que termine de leer las fotos.'); break;
    case 'nueva': return ventana([crear('p', { textContent: 'Se borrarán de este dispositivo las boletas y fotos de esta rendición. ¿Ya enviaste el Excel y las fotos?' })],
      [['Todavía no'], ['Sí, empezar otra', async () => {
        const fotos = motor.chat.map(m => m.foto).filter(Boolean);
        motor.opcion(id, hoy);
        await cambio();
        for (const k of fotos) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); await borra(k); }
      }, true]]);
  }
  motor.opcion(id, hoy);
  $('campo').value = '';
  cambio();
}

// ---------- Lectura de fotos ----------

const lector = { listo: false, error: null, espera: new Map(), w: null };
const preparado = new Promise(ok => {
  const falla = m => { if (lector.error) return; lector.error = m; console.error(m); $('carga').textContent = 'No se pudo preparar el lector automático. Revisa la conexión y recarga la página; mientras tanto puedes escribir los datos a mano.'; ok(); lector.espera.forEach(f => f({ falla: m })); if (motor) pintar(); };
  try {
    const w = lector.w = new Worker('js/lectura-worker.js');
    w.onerror = e => falla(e.message || 'El lector se detuvo');
    w.onmessage = ({ data: d }) => {
      if (d.bajado) {
        if (lector.error) return;
        $('carga').firstChild.data = `Preparando el lector de boletas, solo la primera vez: ${Math.round(d.bajado / MB)} de ${Math.round(BAJADA / MB)} MB`;
        $('carga').querySelector('b').style.width = Math.min(100, d.bajado / BAJADA * 100) + '%';
      } else if (d.listo) { lector.listo = true; $('carga').hidden = true; ok(); if (motor && leyendo) pintar(); }
      else if (d.error) falla(d.error);
      else { lector.espera.get(d.id)?.(d); lector.espera.delete(d.id); }
    };
  } catch (e) { falla(String(e)); }
});

const lienzo = (w, h) => crear('canvas', { width: w, height: h });
/** Abre el archivo ya derecho según la cámara, con el lado mayor limitado. */
async function abrir(archivo) {
  const u = URL.createObjectURL(archivo), img = new Image();
  try {
    img.src = u;
    await img.decode();
    const k = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight)), c = lienzo(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(u); }
}
function copiaGuardada(c, giro) {
  const k = Math.min(1, GUARDADA / Math.max(c.width, c.height)), w = Math.round(c.width * k), h = Math.round(c.height * k), s = giro % 2 ? lienzo(h, w) : lienzo(w, h), x = s.getContext('2d');
  x.translate(s.width / 2, s.height / 2);
  x.rotate(giro * Math.PI / 2);
  x.drawImage(c, -w / 2, -h / 2, w, h);
  return new Promise(ok => s.toBlob(ok, 'image/jpeg', .85));
}
let turno = Promise.resolve(), pedido = 0;
async function leerFoto(archivo) {
  let c;
  try { c = await abrir(archivo); } catch (e) { console.error(e); motor.fotoFallida(); return; }
  await preparado;
  let r = { trozos: [], codigos: [], giro: 0 };
  if (!lector.error) {
    const foto = await createImageBitmap(c), id = ++pedido;
    const x = await new Promise(ok => { lector.espera.set(id, ok); lector.w.postMessage({ id, foto }, [foto]); });
    if (x.falla) console.error(x.falla); else r = x;
  }
  const k = 'foto-' + Date.now() + '-' + pedido + Math.random().toString(36).slice(2, 7);
  await pon(k, await copiaGuardada(c, r.giro));
  c.width = c.height = 0; // el iPhone libera tarde la memoria de los lienzos
  motor.lectura(Lector.leer(Lector.filas(r.trozos), r.codigos, Texto.hoy()), k);
}
function recibir(fs) {
  leyendo += fs.length;
  for (const f of fs) turno = turno.then(() => leerFoto(f)).catch(e => { console.error(e); motor.fotoFallida(); }).then(() => { leyendo--; return cambio(); });
  pintar();
}
for (const id of ['camara', 'galeria']) $(id).onchange = e => {
  const fs = [...e.target.files];
  e.target.value = '';
  recibir(fs);
};

// ---------- Cámara ----------

/** En un teléfono, fuera de Claude, se usa su propia app de cámara; en los demás casos, una cámara dentro de la página. */
async function tomarFoto() {
  if (!window.claude && matchMedia('(pointer: coarse)').matches) return $('camara').click();
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
  } catch (e) {
    console.warn('Cámara:', e?.name ?? e);
    // El toque ya venció, por eso se ofrece un botón y no se abre solo
    return ventana([crear('p', { textContent: 'La cámara no está disponible aquí. Si estás en la app de Claude, abre el enlace de esta página en Safari o Chrome. Si el navegador te pide permiso para usar la cámara, acéptalo.' })],
      [['Cancelar'], ['Cámara del teléfono', () => $('camara').click()], ['Elegir fotos', () => $('galeria').click(), true]]);
  }
  const v = crear('video', { autoplay: true, muted: true, playsInline: true, srcObject: flujo });
  ventana([v], [['Cancelar'], ['Tomar foto', () => {
    if (!v.videoWidth) return avisar('La cámara todavía no estaba lista. Intenta de nuevo.');
    const c = lienzo(v.videoWidth, v.videoHeight);
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob(b => recibir([b]), 'image/jpeg', .95);
  }, true]]);
  // Al cerrar la ventana, por cualquier vía, se apaga la cámara
  $('ventana').addEventListener('close', () => flujo.getTracks().forEach(t => t.stop()), { once: true });
}

// ---------- Entrega ----------

// Dentro de Claude no se pueden publicar archivos .xlsm: ahí se usa la misma planilla sin la macro
const VISTA = !!window.claude;
const plantilla = fetch(VISTA ? 'lib/planilla.json' : 'lib/plantilla.xlsm').then(async r => {
  if (!r.ok) throw new Error('No se pudo bajar la planilla');
  return VISTA ? Excel.abrirTexto(await r.json()) : Excel.abrirXlsm(new Uint8Array(await r.arrayBuffer()));
});
plantilla.catch(console.error);
const descargas = Promise.resolve(window.claude?.use?.('downloads')).catch(() => null);

/** En un teléfono, su menú compartir; en un computador, o si el navegador no deja compartir ese archivo, descarga. */
async function entregar(archivos, comprimido) {
  const enClaude = VISTA && await descargas;
  const uno = () => archivos.length === 1 ? archivos[0] : comprimido();
  if (enClaude) { const f = await uno(); await enClaude.save({ filename: f.name, data: f }); return avisar(`Se guardó ${f.name}. Envíalo por WhatsApp o correo.`); }
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: archivos })) try {
    return await navigator.share({ files: archivos, text: motor.mensajeEnvio() });
  } catch (e) {
    if (e?.name === 'AbortError') return; // la persona cerró el menú
    console.warn('Compartir:', e?.name ?? e); // Chrome no comparte planillas con macros
  }
  const f = await uno(), u = URL.createObjectURL(f);
  crear('a', { href: u, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(u), 6e4);
  ventana([crear('p', { className: 'm', textContent: `Archivo descargado:\n${f.name}\n\nBúscalo en la carpeta Descargas y adjúntalo en WhatsApp o en un correo.` })], [['Entendido', null, true]]);
}
const conCuidado = f => async () => {
  try { await f(); } catch (e) { if (e?.name !== 'AbortError' && !/declin|cancel/i.test(e?.code ?? '')) { console.error(e); avisar('No se pudo entregar el archivo: ' + (e?.message ?? e)); } }
};
const enviarExcel = conCuidado(async () => {
  const bytes = Excel.generar(await plantilla, motor);
  await entregar([VISTA ? new File([bytes], motor.archivo.replace('.xlsm', '.xlsx'), { type: XLSM.replace(/ms-excel.*/, 'openxmlformats-officedocument.spreadsheetml.sheet') }) : new File([bytes], motor.archivo, { type: XLSM })]);
});
const enviarFotos = conCuidado(async () => {
  const fs = [];
  // El número del archivo es el N° de la planilla
  for (const [i, b] of motor.boletas.entries()) {
    const f = await lee(b.foto);
    if (f) fs.push(new File([f], `${String(i + 1).padStart(2, '0')}_${Texto.sinTildes(b.descripcion).replace(/[^A-Za-z0-9]+/g, '_')}_${b.monto}.jpg`, { type: 'image/jpeg' }));
  }
  if (!fs.length) return avisar('No hay fotos para enviar.');
  await entregar(fs, async () => {
    const z = {};
    for (const f of fs) z[f.name] = new Uint8Array(await f.arrayBuffer());
    return new File([fflate.zipSync(z, { level: 0 })], motor.archivo.replace('.xlsm', '_fotos.zip'), { type: 'application/zip' });
  });
});

lee('estado').then(g => { motor = new Motor(g); pintar(); });
}
