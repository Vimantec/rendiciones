// Conversación con quien rinde: pide lo que falta, confirma cada boleta y cierra la rendición.
// Mismas preguntas que la app Android. No conoce la pantalla: esta muestra chat, opciones() y entrada().
{
const { norm, pesos, fechaCl, rut } = Texto, MAX = 44;
const TEXTO = ['NOMBRE', 'RUT', 'CARGO', 'P_DESC', 'P_DOC', 'P_FECHA', 'MOTIVO'];
const cuantas = n => n + (n === 1 ? ' boleta' : ' boletas');
const op = (id, texto, principal = false) => ({ id, texto, principal });

/** Dos boletas con la misma clave son probablemente la misma. */
const clave = b => {
  const n = (b.nDoc ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return n ? `doc|${n}|${b.monto}` : `sin|${norm(b.descripcion)}|${b.fecha}|${b.monto}`;
};
const ficha = b => `\n• ${b.descripcion}\n• Total: ${pesos(b.monto)}\n• Fecha: ${fechaCl(b.fecha)}\n• N° Doc.: ${b.nDoc ?? 'no trae'}`
  + `${b.docDeTexto ? ' (compara cada dígito)' : ''}\n• Tipo: ${b.tipo}\n`;

function leerFecha(s, hoy) {
  const x = s.split(/[^0-9]+/).filter(Boolean).map(Number), a = +hoy.slice(0, 4);
  if (x.length < 2 || !/^[0-9 ./-]+$/.test(s)) return null;
  if (x.length > 2) return Lector.valida(x[2], x[1], x[0], hoy);
  return Lector.valida(a, x[1], x[0], hoy) ?? Lector.valida(a - 1, x[1], x[0], hoy);
}

class Motor {
  estado = 'NOMBRE';
  nombre = null; rut = null; cargo = null; motivo = null; archivo = null; fechaRendicion = null;
  boletas = []; chat = []; historial = []; cola = [];
  actual = null;
  /** Posición de la boleta que se edita, o -1 si es nueva. */
  editando = -1;
  corrigiendo = false; repetidaAceptada = false;

  constructor(guardado) {
    if (guardado) { Object.assign(this, guardado); return; }
    this.bot('¡Hola! Te ayudo a preparar tu rendición de gastos. Primero, tus datos: quedan guardados solo en este dispositivo.');
    this.bot('¿Cuál es tu nombre completo?');
  }

  // ---------- Lo que muestra la pantalla ----------

  entrada() { return this.estado === 'P_MONTO' ? 'NUMERO' : TEXTO.includes(this.estado) ? 'TEXTO' : 'NADA'; }

  opciones() {
    const b = this.boletas;
    switch (this.estado) {
      case 'LISTO': return [
        ...b.length < MAX ? [op('camara', 'Tomar foto', true), op('galeria', 'Elegir fotos')] : [],
        ...b.length ? [op('editar', 'Ver o corregir'), op('terminar', 'Terminar', b.length >= MAX)] : [],
        op('datos', 'Cambiar mis datos')];
      case 'P_MONTO': return [op('descartar', 'No se lee, descartar')];
      case 'P_FECHA': return [op('calendario', 'Elegir en calendario', true), op('sinfecha', 'No se lee')];
      case 'P_TIPO': return Lector.TIPOS.map(([t]) => op('tipo:' + t, t === Lector.OTROS ? 'Otro / no sé' : t));
      case 'P_DOC': return [op('sindoc', 'No trae número')];
      case 'REPETIDA': return [op('descartar', 'Es la misma, descartar', true), op('esotra', 'Es otra boleta')];
      case 'CONFIRMAR': return [op('ok', 'Está bien', true), op('corregir', 'Corregir'), op('descartar', this.editando >= 0 ? 'Eliminar' : 'Descartar')];
      case 'CORREGIR': return [op('c:P_MONTO', 'Monto'), op('c:P_FECHA', 'Fecha'), op('c:P_TIPO', 'Tipo de gasto'),
        op('c:P_DESC', 'Descripción'), op('c:P_DOC', 'N° de documento'), op('volver', 'Volver')];
      case 'ELEGIR': return [...b.map((x, i) => op('b:' + i, `${i + 1}. ${x.descripcion}, ${pesos(x.monto)}`)), op('volver', 'Volver', true)];
      case 'MOTIVO': return [op('sinmotivo', 'Sin motivo')];
      case 'TERMINADA': return [op('compartir', 'Enviar Excel', true), op('fotos', 'Enviar fotos'), op('reabrir', 'Corregir algo'), op('nueva', 'Nueva rendición')];
      default: return [];
    }
  }

  total() { return this.boletas.reduce((t, b) => t + b.monto, 0); }

  // ---------- Lo que hace la persona ----------

  texto(s, hoy) {
    s = s.trim().replace(/\s+/g, ' ');
    if (!s || this.entrada() === 'NADA') return;
    this.yo(this.estado === 'P_MONTO' && /^\d+$/.test(s) ? pesos(+s.slice(0, 9)) : s);
    const a = this.actual;
    switch (this.estado) {
      case 'NOMBRE':
        if (!s.includes(' ')) return this.bot('Escribe tu nombre y apellidos, por favor.');
        this.nombre = s;
        this.estado = 'RUT';
        return this.bot('¿Cuál es tu RUT?');
      case 'RUT': {
        const r = rut(s);
        if (!r) return this.bot('Ese RUT no es válido. Revísalo y escríbelo con su dígito verificador.');
        this.rut = r;
        this.estado = 'CARGO';
        return this.bot('¿Cuál es tu cargo?');
      }
      case 'CARGO':
        this.cargo = s;
        this.estado = 'LISTO';
        return this.bot(`${this.boletas.length ? 'Datos actualizados' : 'Listo'}, ${this.nombre.split(' ')[0]}. Toma una foto por boleta, de cerca, derecha y con buena luz. Yo la leo y te pregunto lo que falte.`);
      case 'P_MONTO': {
        const d = s.replace(/[$.\s]/g, ''), m = /^\d{1,7}$/.test(d) ? +d : 0;
        if (!m) return this.bot('Escribe solo el total en pesos, por ejemplo 3600.');
        a.monto = m;
        a.montoManual = true;
        break;
      }
      case 'P_FECHA': return this.#fecha(leerFecha(s, hoy), hoy);
      case 'P_DESC': a.descripcion = s; break;
      case 'P_DOC': Object.assign(a, { nDoc: s, docDeTexto: false, sinDoc: false }); break;
      case 'MOTIVO': return this.#cerrar(s, hoy);
    }
    this.#seguir();
  }

  /** Fecha AAAA-MM-DD elegida en el calendario. */
  fechaElegida(f, hoy) {
    if (this.estado !== 'P_FECHA') return;
    this.yo(fechaCl(f));
    this.#fecha(Lector.valida(+f.slice(0, 4), +f.slice(5, 7), +f.slice(8), hoy), hoy);
  }
  #fecha(f, hoy) {
    if (!f) return this.bot(`Esa fecha no me sirve. Debe ser del último año y no puede ser futura. Ejemplo: ${fechaCl(hoy)}.`);
    this.actual.fecha = f;
    this.actual.sinFecha = false;
    this.#seguir();
  }

  opcion(id, hoy) {
    const o = this.opciones().find(o => o.id === id), a = this.actual;
    if (!o) return; // toque atrasado sobre una opción que ya no corresponde
    if (id !== 'compartir' && id !== 'fotos') this.yo(o.texto);
    if (id.startsWith('tipo:')) { a.tipo = id.slice(5); return this.#seguir(); }
    if (id.startsWith('c:')) { this.corrigiendo = true; return this.#preguntar(id.slice(2)); }
    if (id.startsWith('b:')) {
      this.editando = +id.slice(2);
      this.actual = { ...this.boletas[this.editando] };
      this.repetidaAceptada = true;
      return this.#confirmar();
    }
    const edita = this.editando >= 0;
    switch (id) {
      case 'sinfecha': a.fecha = null; a.sinFecha = true; return this.#seguir();
      case 'sindoc': a.nDoc = null; a.sinDoc = true; return this.#seguir();
      case 'esotra': this.repetidaAceptada = true; return this.#seguir();
      case 'descartar':
        if (edita) this.boletas.splice(this.editando, 1);
        this.bot(edita ? 'Eliminada. ' + this.#resumen() : 'Descartada.');
        return this.#soltar();
      case 'ok':
        if (edita) this.boletas[this.editando] = a; else this.boletas.push(a);
        this.bot((edita ? 'Corregida. ' : 'Agregada. ') + this.#resumen());
        if (this.boletas.length >= MAX) this.bot(`Llegaste a las ${MAX} boletas que caben en el formato. Termina esta rendición y empieza otra para las demás.`);
        return this.#soltar();
      case 'corregir': this.estado = 'CORREGIR'; return this.bot('¿Qué corrijo?');
      case 'volver':
        if (this.estado === 'CORREGIR') this.#confirmar(); else this.estado = 'LISTO';
        return;
      case 'datos': this.estado = 'NOMBRE'; return this.bot('¿Cuál es tu nombre completo?');
      case 'editar': this.estado = 'ELEGIR'; return this.bot(this.#resumen() + ' Elige la que quieras revisar.');
      case 'terminar': this.estado = 'MOTIVO'; return this.bot('¿Cuál es el motivo u obra de estos gastos? Si no corresponde, toca Sin motivo.');
      case 'sinmotivo': return this.#cerrar(null, hoy);
      case 'reabrir': {
        const claves = this.boletas.map(clave);
        this.historial = this.historial.filter(c => !claves.includes(c));
        this.archivo = null;
        this.estado = 'LISTO';
        return this.bot('Puedes corregir o agregar boletas. Cuando termines, se generará el Excel de nuevo y debes enviarlo otra vez.');
      }
      case 'nueva':
        Object.assign(this, { boletas: [], chat: [], archivo: null, motivo: null, estado: 'LISTO' });
        return this.bot(`Nueva rendición de ${this.nombre}. Toma una foto por boleta.`);
      // camara, galeria, calendario, compartir y fotos los atiende la pantalla
    }
  }

  // ---------- Fotos ----------

  lectura(l, foto) {
    if (l.variasBoletas) {
      this.chat.push({ mio: true, foto });
      return this.bot('Veo más de una boleta en esta foto. Toma una foto por cada una para no mezclar los datos.');
    }
    this.cola.push({ ...l.boleta, foto });
    if (this.estado === 'LISTO') this.#siguiente();
  }
  fotoFallida() { this.bot('No pude abrir esa foto. Prueba con otra.'); }

  #siguiente() {
    if (!this.cola.length) return;
    if (this.boletas.length >= MAX) {
      this.bot(`No agregué ${this.cola.length} foto(s) porque el formato ya está completo.`);
      this.cola = [];
      return;
    }
    const a = this.actual = this.cola.shift();
    this.editando = -1;
    this.repetidaAceptada = false;
    // La foto se muestra al llegar su turno, para que quede junto a sus preguntas
    this.chat.push({ mio: true, foto: a.foto });
    if (a.monto == null && a.fecha == null && a.nDoc == null && a.tipo == null)
      this.bot('No pude leer esta foto. Puedes descartarla y tomarla de nuevo más cerca, o escribir los datos.');
    this.#seguir();
  }
  #soltar() {
    Object.assign(this, { actual: null, editando: -1, corrigiendo: false, repetidaAceptada: false, estado: 'LISTO' });
    this.#siguiente();
  }

  /** Pregunta el siguiente dato que falte o muestra la boleta para confirmarla. */
  #seguir() {
    const a = this.actual;
    this.corrigiendo = false;
    if (a.monto == null) this.#preguntar('P_MONTO');
    else if (a.fecha == null && !a.sinFecha) this.#preguntar('P_FECHA');
    else if (a.tipo == null) this.#preguntar('P_TIPO');
    else if (a.descripcion == null) this.#preguntar('P_DESC');
    else if (a.nDoc == null && !a.sinDoc) this.#preguntar('P_DOC');
    else if (!this.repetidaAceptada && this.#repetida()) this.estado = 'REPETIDA';
    else this.#confirmar();
  }
  #repetida() {
    const c = clave(this.actual), i = this.boletas.findIndex((b, i) => i !== this.editando && clave(b) === c);
    if (i >= 0) this.bot(`Esta boleta parece la misma que la ${i + 1}: ${ficha(this.actual)}`);
    else if (this.historial.includes(c)) this.bot(`Esta boleta parece estar en una rendición anterior: ${ficha(this.actual)}`);
    else return false;
    return true;
  }
  #preguntar(e) {
    this.estado = e;
    const c = this.corrigiendo, m = this.actual.monto;
    this.bot({
      P_MONTO: c ? '¿Cuál es el total, con IVA?' : 'No pude leer el total con seguridad. ¿Cuánto dice la boleta, con IVA?',
      P_FECHA: (c ? '¿Cuál es la fecha?' : 'No pude leer la fecha con seguridad. ¿Cuál es?') + ' Ejemplo: 05-12-2026.',
      P_TIPO: `¿Qué tipo de gasto es${m != null ? ' el de ' + pesos(m) : ''}?`,
      P_DESC: '¿Qué compraste o en qué lugar fue?',
      P_DOC: c ? '¿Cuál es el número de documento?' : 'No encontré el número de documento. Escríbelo o indica que no trae.',
    }[e]);
  }
  #confirmar() {
    this.estado = 'CONFIRMAR';
    this.bot(`Esto es lo que tengo:\n${ficha(this.actual)}\nCompáralo con el papel. ¿Está bien?`);
  }
  #resumen() { return `Llevas ${cuantas(this.boletas.length)} por ${pesos(this.total())}.`; }

  // ---------- Cierre ----------

  #cerrar(motivo, hoy) {
    this.motivo = motivo;
    this.fechaRendicion = hoy;
    const f = b => b.fecha ?? '9999';
    this.boletas.sort((a, b) => f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);
    this.historial = [...new Set([...this.historial, ...this.boletas.map(clave)])];
    this.archivo = Excel.nombreArchivo(this.nombre, hoy);
    this.estado = 'TERMINADA';
    const av = this.avisos();
    this.bot(`Tu rendición está lista: ${cuantas(this.boletas.length)} por ${pesos(this.total())}.${av && '\n\nPara quien la revise:\n' + av}\n\nEnvía el Excel y después las fotos.`);
  }

  /** Lo que debe mirar quien aprueba; los números son los de la planilla. */
  avisos() {
    const mes = this.fechaRendicion.slice(0, 7), claves = this.boletas.map(clave);
    return [
      ['Posible repetida', (b, i) => claves.indexOf(claves[i]) < i],
      ['Tipo Otros, sin cuenta contable', b => b.tipo === Lector.OTROS],
      ['Monto escrito a mano', b => b.montoManual],
      ['De un mes anterior', b => b.fecha && b.fecha.slice(0, 7) !== mes],
      ['Sin fecha legible', b => !b.fecha],
      ['Sin N° de documento', b => b.nDoc == null],
      ['Dice pago con cheque', b => b.cheque],
    ].map(([t, f]) => [t, this.boletas.flatMap((b, i) => f(b, i) ? [i + 1] : [])])
      .filter(([, n]) => n.length).map(([t, n]) => `• ${t}: N° ${n.join(', ')}`).join('\n');
  }
  mensajeEnvio() {
    const av = this.avisos();
    return `Rendición de ${this.nombre}, ${fechaCl(this.fechaRendicion)}: ${cuantas(this.boletas.length)} por ${pesos(this.total())}.${av && '\nPor revisar:\n' + av}`;
  }

  bot(s) { this.chat.push({ mio: false, texto: s.trim() }); }
  yo(s) { this.chat.push({ mio: true, texto: s }); }
}
Motor.MAX = MAX;
globalThis.Motor = Motor;
}
