// El importador: del .zip del respaldo al almacén. Acepta solo la forma de un respaldo de Portabilidad
// y rechaza todo lo demás con ErrorDeImportacion, sin tocar lo que ya estaba importado:
//
//   mipyme-backup-<RUT>/ventas.json, compras.json, clientes.json, proveedores.json, productos.json
//   mipyme-backup-<RUT>/faltantes.json                    (solo si hubo documentos que no se pudieron bajar)
//   mipyme-backup-<RUT>/emitidos/<RUT>_<TIPO>_<FOLIO>.xml|.pdf
//   mipyme-backup-<RUT>/recibidos/<RUT_EMISOR>_<TIPO>_<FOLIO>.xml|.pdf
//
// El .zip lo arma un tercero y llega por la red: ningún nombre de archivo del .zip se usa como ruta en
// el disco. Los nombres en disco son fijos (los JSON) o salen del id de cada documento, validado.

import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { FORMA_DEL_ID, SENTIDOS } from './store.mjs';

// El respaldo de una empresa con varios años de documentos pesa cientos de MB: trae el PDF de cada uno.
// Hay dos caminos. Hasta TOPE_DE_BYTES, importarRespaldo lo lee entero en memoria. Más grande,
// importarRespaldoDeArchivo lo lee desde el disco y por partes: en memoria hay un archivo del .zip a la vez.
export const TOPE_DE_BYTES = 50 * 1024 * 1024;
// El tope del camino por partes: lo que este ejemplo acepta bajar al disco.
export const TOPE_DE_BYTES_EN_DISCO = 2 * 1024 * 1024 * 1024;
// Lo descomprimido en el camino por partes, y un solo archivo del .zip (el mayor es un JSON).
const TOPE_DESCOMPRIMIDO_EN_DISCO = 2 * TOPE_DE_BYTES_EN_DISCO;
const TOPE_DE_UNA_ENTRADA = 256 * 1024 * 1024;
// El índice de un .zip de TOPE_DE_ENTRADAS entradas no pasa de esto.
const TOPE_DEL_INDICE = 16 * 1024 * 1024;
// Lo descomprimido, por si el .zip es una bomba: los PDF casi no se comprimen, los JSON sí.
const TOPE_DESCOMPRIMIDO = 4 * TOPE_DE_BYTES;
// Entradas del .zip. Un respaldo de 50 MB, con cada documento en un XML y un PDF de al menos un par
// de KB, no llega a 40.000.
export const TOPE_DE_ENTRADAS = 50_000;

const OBLIGATORIOS = ['ventas', 'compras', 'clientes', 'proveedores', 'productos'];
const OPCIONALES = ['faltantes'];
// Regla E4 del respaldo: {RUT_EMISOR}_{TIPO}_{FOLIO}.xml|.pdf, sin subcarpetas.
const NOMBRE_DE_DOCUMENTO = /^(\d{7,8}-[0-9K])_\d+_\d+\.(xml|pdf)$/;
// Sin compresión (stored) o deflate: lo único que arma un respaldo.
const COMPRESIONES = [0, 8];

export class ErrorDeImportacion extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeImportacion';
  }
}

const rechazar = (mensaje) => {
  throw new ErrorDeImportacion(mensaje);
};

// Un nombre sacado del .zip, para un mensaje: corto y sin caracteres de control.
const citar = (nombre) => JSON.stringify(nombre.length > 80 ? `${nombre.slice(0, 80)}…` : nombre);

// rut: el de la empresa de la sesión, nunca uno que venga en el aviso o en el .zip.
// bytesEsperados: el `bytes` del aviso o, si el aviso lo trae en null, el largo que se descargó. Un .zip de otro
// tamaño se rechaza antes de abrirlo.
export async function importarRespaldo(bytes, { rut, bytesEsperados, almacen }) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('importarRespaldo: bytes debe ser un Buffer o un Uint8Array.');
  if (!rutValido(rut)) throw new TypeError('importarRespaldo: rut debe ser un RUT válido, como 11111111-1.');

  if (bytes.length > TOPE_DE_BYTES) rechazar(`El respaldo pesa ${bytes.length} bytes: este ejemplo importa hasta ${TOPE_DE_BYTES}.`);
  if (!Number.isSafeInteger(bytesEsperados)) rechazar('Falta el tamaño del respaldo que trae el aviso (bytes).');
  if (bytes.length !== bytesEsperados) rechazar(`El respaldo descargado pesa ${bytes.length} bytes y el aviso dice ${bytesEsperados}.`);

  const zip = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  const raiz = `mipyme-backup-${rut}`;
  const indice = leerIndice(zip, raiz, rut);
  const contenido = descomprimir(zip, indice);

  return guardar({ raiz, rut, almacen, tiene: (nombre) => Object.hasOwn(contenido, nombre), leer: (nombre) => contenido[nombre] });
}

// Del contenido ya revisado al almacén, igual en los dos caminos. tiene(nombre) y leer(nombre) dan un archivo
// del .zip por su nombre completo; leer puede ser asíncrona. Reemplaza todo o nada.
async function guardar({ raiz, rut, almacen, tiene, leer }) {
  const json = {};
  for (const nombre of [...OBLIGATORIOS, ...OPCIONALES]) {
    if (!tiene(`${raiz}/${nombre}.json`)) continue;
    const datos = await leer(`${raiz}/${nombre}.json`);
    json[nombre] = { datos, valor: leerJson(datos, nombre, rut) };
  }
  const documentos = Object.entries(SENTIDOS).map(([sentido, nombre]) => [sentido, idsDeDocumentos(json[nombre].valor, nombre, sentido, rut)]);
  // Los JSON ya parseados no hacen falta: quedan sus bytes para escribir.
  for (const entrada of Object.values(json)) delete entrada.valor;

  const nueva = almacen.carpetaNueva();
  try {
    for (const [nombre, { datos }] of Object.entries(json)) await writeFile(join(nueva, `${nombre}.json`), datos);
    for (const [sentido, ids] of documentos) {
      await mkdir(join(nueva, sentido));
      for (const id of ids) {
        for (const tipo of ['xml', 'pdf']) {
          // Un documento sin su archivo en el .zip queda sin él: el ERP lo muestra igual.
          const nombre = `${raiz}/${sentido}/${id}.${tipo}`;
          if (tiene(nombre)) await writeFile(join(nueva, sentido, `${id}.${tipo}`), await leer(nombre));
        }
      }
    }
    almacen.reemplazar(nueva);
  } catch (error) {
    await rm(nueva, { recursive: true, force: true });
    throw error;
  }
  return almacen.resumen();
}

// El mismo importador, para un respaldo grande: lee el .zip desde el disco, por partes. Primero el índice
// (los nombres y tamaños de todo, que se revisan igual que en importarRespaldo), después cada archivo de a
// uno. En memoria nunca hay más que un archivo del .zip.
//
// ruta: dónde está el .zip que usted descargó. No se borra ni se modifica.
export async function importarRespaldoDeArchivo(ruta, { rut, bytesEsperados, almacen }) {
  if (typeof ruta !== 'string' || ruta === '') throw new TypeError('importarRespaldoDeArchivo: ruta debe ser la ruta del .zip.');
  if (!rutValido(rut)) throw new TypeError('importarRespaldoDeArchivo: rut debe ser un RUT válido, como 11111111-1.');

  const archivo = await open(ruta, 'r');
  try {
    const { size: largo } = await archivo.stat();
    if (largo > TOPE_DE_BYTES_EN_DISCO) rechazar(`El respaldo pesa ${largo} bytes: este ejemplo importa hasta ${TOPE_DE_BYTES_EN_DISCO}.`);
    if (!Number.isSafeInteger(bytesEsperados)) rechazar('Falta el tamaño del respaldo que trae el aviso (bytes).');
    if (largo !== bytesEsperados) rechazar(`El respaldo descargado pesa ${largo} bytes y el aviso dice ${bytesEsperados}.`);

    const raiz = `mipyme-backup-${rut}`;
    const trozo = async (desde, cuantos) => {
      const bytes = Buffer.allocUnsafe(cuantos);
      const { bytesRead: leidos } = await archivo.read(bytes, 0, cuantos, desde);
      if (leidos !== cuantos) rechazar('El .zip está dañado: no se pudo descomprimir.');
      return bytes;
    };
    const indice = await leerIndiceDeArchivo(trozo, largo, raiz, rut);
    return await guardar({ raiz, rut, almacen, tiene: (nombre) => indice.has(nombre), leer: (nombre) => extraer(trozo, largo, indice.get(nombre)) });
  } finally {
    await archivo.close();
  }
}

// Las firmas del formato .zip (APPNOTE de PKWARE): fin del directorio, entrada del directorio, cabecera local.
const FIN_DEL_DIRECTORIO = 0x06054b50;
const ENTRADA_DEL_DIRECTORIO = 0x02014b50;
const CABECERA_LOCAL = 0x04034b50;

// El índice del .zip (su directorio central), que está al final: nombre -> dónde y cómo está cada archivo.
// Cada entrada se revisa al leerla, con las mismas reglas que en memoria.
async function leerIndiceDeArchivo(trozo, largo, raiz, rut) {
  const ilegible = () => rechazar('El archivo no es un .zip legible.');
  // El fin del directorio mide 22 bytes más un comentario de hasta 65.535.
  const cola = await trozo(Math.max(0, largo - 65_557), Math.min(largo, 65_557));
  let fin = -1;
  for (let i = cola.length - 22; i >= 0; i--) {
    if (cola.readUInt32LE(i) === FIN_DEL_DIRECTORIO) {
      fin = i;
      break;
    }
  }
  if (fin < 0) ilegible();
  const cuantas = cola.readUInt16LE(fin + 10);
  const tamano = cola.readUInt32LE(fin + 12);
  const desde = cola.readUInt32LE(fin + 16);
  // ZIP64 (más de 65.535 entradas o más de 4 GB) no es de un respaldo que este ejemplo acepte.
  if (cuantas === 0xffff || tamano === 0xffffffff || desde === 0xffffffff) rechazar(`El .zip trae más de ${TOPE_DE_ENTRADAS} entradas.`);
  if (tamano > TOPE_DEL_INDICE || desde + tamano > largo) ilegible();

  const directorio = await trozo(desde, tamano);
  const { revisar, exigirObligatorios } = crearRevision(raiz, rut, TOPE_DESCOMPRIMIDO_EN_DISCO);
  const indice = new Map();
  let p = 0;
  for (let n = 0; n < cuantas; n++) {
    if (p + 46 > directorio.length || directorio.readUInt32LE(p) !== ENTRADA_DEL_DIRECTORIO) ilegible();
    const banderas = directorio.readUInt16LE(p + 6);
    const largoDelNombre = directorio.readUInt16LE(p + 28);
    const siguiente = p + 46 + largoDelNombre + directorio.readUInt16LE(p + 30) + directorio.readUInt16LE(p + 32);
    if (siguiente > directorio.length) ilegible();
    const entrada = {
      nombre: directorio.toString('utf8', p + 46, p + 46 + largoDelNombre),
      // Un archivo cifrado (bit 0) no es de un respaldo: se rechaza como una compresión ajena.
      compresion: banderas & 1 ? -1 : directorio.readUInt16LE(p + 10),
      crc: directorio.readUInt32LE(p + 16),
      comprimido: directorio.readUInt32LE(p + 20),
      original: directorio.readUInt32LE(p + 24),
      desde: directorio.readUInt32LE(p + 42),
    };
    revisar({ name: entrada.nombre, originalSize: entrada.original, compression: entrada.compresion });
    indice.set(entrada.nombre, entrada);
    p = siguiente;
  }
  exigirObligatorios();
  return indice;
}

// Un archivo del .zip, descomprimido y comprobado: el tamaño y el CRC que declara el índice.
async function extraer(trozo, largo, entrada) {
  const dañado = () => rechazar(`El .zip está dañado en ${citar(entrada.nombre)}.`);
  if (entrada.original > TOPE_DE_UNA_ENTRADA || entrada.comprimido > TOPE_DE_UNA_ENTRADA) {
    rechazar(`El .zip trae un archivo de más de ${TOPE_DE_UNA_ENTRADA} bytes: ${citar(entrada.nombre)}.`);
  }
  if (entrada.desde + 30 > largo) dañado();
  const cabecera = await trozo(entrada.desde, 30);
  if (cabecera.readUInt32LE(0) !== CABECERA_LOCAL) dañado();
  const datos = entrada.desde + 30 + cabecera.readUInt16LE(26) + cabecera.readUInt16LE(28);
  if (datos + entrada.comprimido > largo) dañado();
  const comprimido = await trozo(datos, entrada.comprimido);
  let contenido = comprimido;
  if (entrada.compresion === 8) {
    try {
      // maxOutputLength: una entrada que se infla más de lo que declara se corta ahí.
      contenido = inflateRawSync(comprimido, { maxOutputLength: Math.max(entrada.original, 1) });
    } catch {
      dañado();
    }
  }
  if (contenido.length !== entrada.original || crc32(contenido) !== entrada.crc) dañado();
  return contenido;
}

// Los nombres y tamaños declarados de cada entrada, sin descomprimir nada. Cada entrada se revisa al
// leerla, no al final: el índice de un .zip dice cuántas entradas trae (hasta 2^32 - 1 con ZIP64) y
// fflate no comprueba la firma de cada cabecera, así que unos pocos bytes pueden fabricar entradas
// vacías sin fin. La primera que no es de un respaldo corta la lectura, y el tope de entradas la
// acota de todos modos.
// La revisión de cada entrada del índice, la misma en los dos caminos. Devuelve { revisar, entradas, vistos }.
function crearRevision(raiz, rut, topeDescomprimido) {
  const entradas = [];
  const vistos = new Set();
  let descomprimido = 0;
  const revisar = ({ name: nombre, originalSize, compression }) => {
    if (entradas.length >= TOPE_DE_ENTRADAS) rechazar(`El .zip trae más de ${TOPE_DE_ENTRADAS} entradas.`);
    if (vistos.has(nombre)) rechazar(`El .zip trae dos veces ${citar(nombre)}.`);
    vistos.add(nombre);
    // Lo que en algún sistema escapa de la carpeta donde se descomprime: rutas absolutas, unidades de
    // Windows, barras invertidas, bytes nulos y segmentos . o ..
    const partes = nombre.split('/');
    if (/[\\\0]/.test(nombre) || nombre.startsWith('/') || /^[A-Za-z]:/.test(nombre) || partes.some((parte) => parte === '..' || parte === '.')) {
      rechazar(`El .zip trae una ruta no permitida: ${citar(nombre)}.`);
    }
    if (partes[0] !== raiz) rechazar(`El .zip debe tener una sola carpeta raíz, ${raiz}/, y trae ${citar(partes[0])}.`);
    if (!entradaPermitida(partes.slice(1), rut)) rechazar(`El .zip trae un archivo que no va en un respaldo: ${citar(nombre)}.`);
    if (!COMPRESIONES.includes(compression)) rechazar(`El .zip usa una compresión que no es de un respaldo en ${citar(nombre)}.`);
    descomprimido += originalSize;
    if (descomprimido > topeDescomprimido) rechazar(`El .zip descomprimido pasa de ${topeDescomprimido} bytes.`);
    entradas.push({ nombre, originalSize });
  };
  const exigirObligatorios = () => {
    for (const nombre of OBLIGATORIOS) {
      if (!vistos.has(`${raiz}/${nombre}.json`)) rechazar(`Al respaldo le falta ${nombre}.json.`);
    }
  };
  return { revisar, entradas, exigirObligatorios };
}

function leerIndice(zip, raiz, rut) {
  const { revisar, entradas, exigirObligatorios } = crearRevision(raiz, rut, TOPE_DESCOMPRIMIDO);
  try {
    unzipSync(zip, {
      filter: (entrada) => {
        revisar(entrada);
        return false;
      },
    });
  } catch (error) {
    // El rechazo de una entrada sale tal cual; lo demás es fflate que no pudo leer el índice.
    if (error instanceof ErrorDeImportacion) throw error;
    rechazar('El archivo no es un .zip legible.');
  }
  exigirObligatorios();
  return entradas;
}

// Lo que va dentro de la raíz: los JSON, las carpetas emitidos/ y recibidos/, y en ellas solo
// documentos con nombre de la regla E4; en emitidos/, del RUT de la empresa. Una carpeta llega como
// una entrada que termina en / (partes con un último segmento vacío).
function entradaPermitida(partes, rut) {
  const [primera, segunda, ...resto] = partes;
  if (partes.length === 1) return primera === '' || [...OBLIGATORIOS, ...OPCIONALES].some((nombre) => primera === `${nombre}.json`);
  if (!Object.hasOwn(SENTIDOS, primera) || resto.length > 0) return false;
  if (segunda === '') return true;
  const documento = NOMBRE_DE_DOCUMENTO.exec(segunda);
  return documento !== null && rutValido(documento[1]) && (primera !== 'emitidos' || documento[1] === rut);
}

// Todo el contenido, ya revisados los nombres. Una entrada que no da el tamaño que declara está dañada.
function descomprimir(zip, indice) {
  let contenido;
  try {
    contenido = unzipSync(zip);
  } catch {
    rechazar('El .zip está dañado: no se pudo descomprimir.');
  }
  for (const { nombre, originalSize } of indice) {
    if (contenido[nombre]?.length !== originalSize) rechazar(`El .zip está dañado en ${citar(nombre)}.`);
  }
  return contenido;
}

function leerJson(datos, nombre, rut) {
  let valor;
  try {
    valor = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(datos));
  } catch {
    rechazar(`${nombre}.json no es un JSON válido.`);
  }
  if (valor === null || typeof valor !== 'object' || !Array.isArray(valor.items)) rechazar(`${nombre}.json no tiene la forma de un respaldo.`);
  // faltantes.json no trae empresa: solo schema_version y la lista de lo que no se pudo bajar, que no
  // viene vacía (sin faltantes, el archivo no va en el .zip). Los otros cinco dicen de qué empresa son.
  if (nombre === 'faltantes') {
    if (!Object.hasOwn(valor, 'schema_version') || valor.items.length === 0) rechazar('faltantes.json no tiene la forma de un respaldo.');
  } else if (valor.empresa?.rut !== rut) {
    rechazar(`${nombre}.json es de otra empresa.`);
  }
  return valor;
}

// Los id de ventas (emitidos) o compras (recibidos): con la forma {RUT}_{TIPO}_{FOLIO}, sin repetir y,
// en emitidos, del RUT de la empresa. Son los que forman los nombres en el disco.
function idsDeDocumentos(valor, nombre, sentido, rut) {
  const ids = new Set();
  for (const item of valor.items) {
    const id = item?.id;
    const valido = typeof id === 'string' && FORMA_DEL_ID.test(id) && rutValido(id.split('_')[0]) && (sentido !== 'emitidos' || id.startsWith(`${rut}_`));
    if (!valido) rechazar(`${nombre}.json trae un documento con un id que no es {RUT}_{TIPO}_{FOLIO}.`);
    if (ids.has(id)) rechazar(`${nombre}.json trae dos veces el documento ${id}.`);
    ids.add(id);
  }
  return ids;
}

// Formato 12345678-5 y dígito verificador de módulo 11.
function rutValido(rut) {
  const partes = /^(\d{7,8})-([0-9K])$/.exec(typeof rut === 'string' ? rut : '');
  if (!partes) return false;
  let suma = 0;
  let factor = 2;
  for (const digito of [...partes[1]].reverse()) {
    suma += Number(digito) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  return partes[2] === (resto === 11 ? '0' : resto === 10 ? 'K' : String(resto));
}
