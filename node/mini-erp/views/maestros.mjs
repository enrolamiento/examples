// Piezas de las listas y fichas de clientes, proveedores y productos: el avatar con iniciales, el nombre
// legible de una razón social en mayúsculas, hace cuánto fue el último documento y el estado de la
// contraparte. Solo texto y clases: nada de estilos en línea (CSP); el color del avatar es una clase.
//
// Es parte de la interfaz del ejemplo, no de la integración.

import { escapar } from './layout.mjs';

// Las palabras que en una razón social van en minúscula (salvo al comienzo) y las siglas societarias, como
// se escriben.
const MINUSCULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'en', 'y', 'e', 'o', 'a', 'al', 'por', 'para', 'con']);
const SIGLAS = new Map([
  ['spa', 'SpA'],
  ['s.p.a.', 'SpA'],
  ['ltda', 'Ltda.'],
  ['ltda.', 'Ltda.'],
  ['limitada', 'Limitada'],
  ['s.a.', 'S.A.'],
  ['s.a', 'S.A.'],
  ['sa', 'S.A.'],
  ['eirl', 'EIRL'],
  ['e.i.r.l.', 'EIRL'],
  ['cia', 'Cía.'],
  ['cía', 'Cía.'],
  ['cia.', 'Cía.'],
]);

const tieneMinusculas = (texto) => /\p{Ll}/u.test(texto);

// Una razón social escrita toda en mayúsculas, como se lee: «BIOPLASTIC SPA» → «Bioplastic SpA». Si ya trae
// minúsculas, quien la escribió eligió cómo: queda igual. Una palabra con dígitos o de una letra queda en
// mayúsculas (salvo «y», «e», «o», «a»), igual que una sigla con puntos que no está en la lista.
export function nombreLegible(texto) {
  if (typeof texto !== 'string' || texto.trim() === '' || tieneMinusculas(texto)) return texto;
  return texto
    .trim()
    // «S A» y «S. A.» son la sigla de sociedad anónima.
    .replace(/(^|\s)S\.?\s+A\.?(?=\s|$)/gu, '$1S.A.')
    .split(/\s+/)
    .map((palabra, i) => {
      const baja = palabra.toLocaleLowerCase('es-CL');
      if (SIGLAS.has(baja)) return SIGLAS.get(baja);
      if (i > 0 && MINUSCULAS.has(baja)) return baja;
      if (/\d/.test(palabra) || (palabra.length === 1 && !MINUSCULAS.has(baja)) || /^(\p{L}\.){2,}$/u.test(palabra)) return palabra;
      return baja.charAt(0).toLocaleUpperCase('es-CL') + baja.slice(1);
    })
    .join(' ');
}

// Un giro en mayúsculas, como oración: «VENTA AL POR MAYOR» → «Venta al por mayor».
export function giroLegible(texto) {
  if (typeof texto !== 'string' || texto.trim() === '' || tieneMinusculas(texto)) return texto;
  const bajo = texto.trim().toLocaleLowerCase('es-CL');
  return bajo.charAt(0).toLocaleUpperCase('es-CL') + bajo.slice(1);
}

// Las iniciales de un nombre: las de las dos primeras palabras que no son de relleno ni siglas
// societarias; con una sola, sus dos primeras letras; sin ninguna, el primer carácter. Sin letras, «?».
export function iniciales(nombre) {
  const palabras = String(nombre ?? '')
    .split(/[\s,]+/)
    .filter((p) => !SIGLAS.has(p.toLocaleLowerCase('es-CL')) && !/^(\p{L}\.)+$/u.test(p))
    .map((p) => p.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((p) => p.length > 1 && !MINUSCULAS.has(p.toLocaleLowerCase('es-CL')));
  if (palabras.length === 0) {
    const primera = String(nombre ?? '').match(/[\p{L}\p{N}]/u);
    return primera ? primera[0].toLocaleUpperCase('es-CL') : '?';
  }
  const letras = palabras.length === 1 ? palabras[0].slice(0, 2) : palabras[0][0] + palabras[1][0];
  return letras.toLocaleUpperCase('es-CL');
}

// Cuántos colores de avatar hay en app.css (.avatar-0 … .avatar-7).
const COLORES = 8;

// El color de una clave (el RUT): siempre el mismo para la misma clave. FNV-1a, que reparte bien claves
// que difieren en un dígito (los RUT de una lista se parecen).
export function colorDe(clave) {
  let h = 0x811c9dc5;
  for (const c of String(clave ?? '')) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return h % COLORES;
}

// El avatar: las iniciales en un círculo de color. Decorativo: el nombre está al lado.
export function avatar(nombre, clave, { grande = false } = {}) {
  return `<span class="avatar avatar-${colorDe(clave)}${grande ? ' avatar-grande' : ''}" aria-hidden="true">${escapar(iniciales(nombre))}</span>`;
}

// Hace cuánto, en palabras, a partir de días: «hoy», «ayer», «hace 12 días», «hace 3 meses», «hace 1 año».
// null con días que no son un número; una fecha futura es «hoy».
export function haceCuanto(dias) {
  if (typeof dias !== 'number' || !Number.isFinite(dias)) return null;
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'ayer';
  if (dias < 45) return `hace ${dias} días`;
  if (dias < 365) {
    const meses = Math.round(dias / 30.44);
    return `hace ${meses} ${meses === 1 ? 'mes' : 'meses'}`;
  }
  const anios = Math.floor(dias / 365);
  return `hace ${anios} ${anios === 1 ? 'año' : 'años'}`;
}

// El estado de una contraparte en palabras (queries: activo, en_riesgo, inactivo, sin_montos).
export const ESTADO = {
  clientes: { activo: 'Activo', en_riesgo: 'En riesgo', inactivo: 'Inactivo', sin_montos: 'Sin ventas' },
  proveedores: { activo: 'Activo', en_riesgo: 'En riesgo', inactivo: 'Inactivo', sin_montos: 'Sin compras' },
};

// El punto de color del estado, con su texto para el lector de pantalla.
export function puntoDeEstado(cual, estado) {
  const texto = ESTADO[cual]?.[estado];
  if (!texto) return '';
  return `<span class="estado estado-${escapar(estado)}"><span class="estado-punto" aria-hidden="true"></span><span class="estado-texto">${escapar(texto)}</span></span>`;
}

// Un porcentaje de una fracción: «12 %», «0,4 %» bajo el 1 %, «—» sin fracción.
export function porcentaje(fraccion) {
  if (typeof fraccion !== 'number' || !Number.isFinite(fraccion) || fraccion <= 0) return '—';
  const p = fraccion * 100;
  return p < 1 ? `${p.toLocaleString('es-CL', { maximumFractionDigits: 1 })} %` : `${Math.round(p)} %`;
}

// El ícono del tipo de un producto: una caja para un producto, una llave para un servicio. Decorativo.
export function iconoDeTipo(tipo, { grande = false } = {}) {
  const servicio = tipo === 'servicio';
  const trazoHtml = servicio
    ? '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.3-.7-.7-2.3z"></path>'
    : '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"></path><path d="M3 7.5 12 12l9-4.5M12 12v9"></path>';
  return `<span class="tipo-icono tipo-icono-${servicio ? 'servicio' : 'producto'}${grande ? ' tipo-icono-grande' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${trazoHtml}</svg></span>`;
}

// El nombre de un producto sin el código que algunos catálogos le agregan al final: «Pellet (0040)» con
// código 0040 es «Pellet»; el código va al lado.
export function nombreSinCodigo(nombre, codigo) {
  if (typeof nombre !== 'string' || typeof codigo !== 'string' || codigo === '') return nombre;
  const cola = ` (${codigo})`;
  return nombre.endsWith(cola) && nombre.length > cola.length ? nombre.slice(0, -cola.length) : nombre;
}
