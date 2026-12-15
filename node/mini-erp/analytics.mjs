// Las cuentas del Mini ERP sobre el respaldo: cifras, ventas por mes, mejores clientes, lo más vendido,
// referencias entre documentos y lo que no entra en las sumas. Es parte de la interfaz del ejemplo, no de
// la integración: no hace falta copiarlo para integrar.
//
// Todo acá es puro: recibe los `items` de los JSON del respaldo y devuelve números y listas. No lee el
// disco ni el reloj: el «hoy» entra por parámetro, como texto AAAA-MM-DD. Los meses salen de cortar el
// texto AAAA-MM de `fecha_emision`; no se construye ningún Date, así no hay errores de zona horaria.

// El signo y el alcance de cada tipo de DTE, en una tabla y no en un if.
//
//   signo  cómo cuenta el documento en el `monto_total` de clientes.json y proveedores.json. Es la regla del
//          generador del respaldo: las notas de crédito (61 y 112) restan; todo lo demás suma,
//          las notas de débito (56 y 111) incluidas. La prueba de consistencia compara contra ese monto.
//   suma   si el documento entra en las cifras del negocio (ventas, compras, IVA, mejores clientes). Lo que
//          no entra se cuenta aparte, con su tipo, para que la cifra nunca afirme más de lo que es.
//
// Un tipo que la tabla no conoce suma en el `monto_total` del respaldo (el generador no lo distingue), pero
// acá no entra en las cifras: se cuenta aparte, como la guía.
export const TIPOS_DE_DTE = {
  33: { nombre: 'Factura Electrónica', signo: 1, suma: true },
  34: { nombre: 'Factura No Afecta o Exenta Electrónica', signo: 1, suma: true },
  39: { nombre: 'Boleta Electrónica', signo: 1, suma: true },
  41: { nombre: 'Boleta Exenta Electrónica', signo: 1, suma: true },
  43: { nombre: 'Liquidación-Factura Electrónica', signo: 1, suma: true },
  // La emite quien compra, no quien vende: en el libro donde aparece no es lo que el libro dice
  // (una 46 emitida es una compra). No se suma; se cuenta aparte.
  46: { nombre: 'Factura de Compra Electrónica', signo: 1, suma: false },
  // Traslada mercadería; la venta es la factura que viene después. Tiene total y no es una venta.
  52: { nombre: 'Guía de Despacho Electrónica', signo: 1, suma: false },
  56: { nombre: 'Nota de Débito Electrónica', signo: 1, suma: true },
  61: { nombre: 'Nota de Crédito Electrónica', signo: -1, suma: true },
  110: { nombre: 'Factura de Exportación Electrónica', signo: 1, suma: true },
  111: { nombre: 'Nota de Débito de Exportación Electrónica', signo: 1, suma: true },
  112: { nombre: 'Nota de Crédito de Exportación Electrónica', signo: -1, suma: true },
};

// Lo que dice la tabla de un tipo; uno desconocido suma en el respaldo y no entra en las cifras.
export const tipoDe = (tipo) => TIPOS_DE_DTE[tipo] ?? { nombre: null, signo: 1, suma: false };
// Las guías de despacho trasladan mercadería: no son venta ni compra. El ERP las lleva en su propio libro.
export const TIPOS_DE_GUIA = [52];
export const esGuia = (d) => TIPOS_DE_GUIA.includes(d?.tipo_dte);

// La moneda de un documento. Sin moneda, el DTE es en pesos (el SII solo la pide en otra moneda). El
// respaldo copia TpoMoneda del XML, y en una factura de exportación en pesos ese texto es «PESO CL», de la
// tabla de monedas del SII: son pesos, y suman.
const PESOS = new Set(['CLP', 'PESO CL', 'PESO CHILENO']);
export const monedaDe = (d) => {
  if (typeof d.moneda !== 'string' || d.moneda.trim() === '') return 'CLP';
  return PESOS.has(d.moneda.trim().toUpperCase()) ? 'CLP' : d.moneda;
};

// Un total que no es número cuenta 0, como en el generador del respaldo (un total null cuenta 0).
const numeroO0 = (valor) => (typeof valor === 'number' && Number.isFinite(valor) ? valor : 0);
const totalDe = (d) => numeroO0(d.totales?.total);
const ivaDe = (d) => numeroO0(d.totales?.iva);

// Con su signo, como en el monto_total del respaldo.
export const totalConSigno = (d) => tipoDe(d.tipo_dte).signo * totalDe(d);

// Si el documento entra en las cifras: un tipo que suma, en pesos.
export const entraEnLaSuma = (d) => tipoDe(d.tipo_dte).suma && monedaDe(d) === 'CLP';

// AAAA-MM de una fecha AAAA-MM-DD, o null si el texto no tiene esa forma.
export function mesDe(fecha) {
  if (typeof fecha !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])(-|$)/.test(fecha)) return null;
  return fecha.slice(0, 7);
}

// El mes que sigue o el anterior, sobre el texto AAAA-MM.
export function sumarMeses(mes, cuantos) {
  const corrido = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + cuantos;
  return `${String(Math.floor(corrido / 12)).padStart(4, '0')}-${String((corrido % 12) + 1).padStart(2, '0')}`;
}

// Los meses de desde a hasta, ambos incluidos.
export function mesesEntre(desde, hasta) {
  const meses = [];
  for (let mes = desde; mes <= hasta; mes = sumarMeses(mes, 1)) meses.push(mes);
  return meses;
}

const NOMBRES_DE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// «mayo de 2026».
export const nombreDelMes = (mes) => `${NOMBRES_DE_MES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;

// El período de las cifras. Por omisión, los 12 meses que terminan en el mes del documento más nuevo (sin
// documentos, en el mes de hoy). Con un año que tiene documentos, ese año de enero a diciembre. Un año que
// no tiene documentos se ignora: no es un error.
//
//   → { desde, hasta, anios, anio }   anios: los años con documentos, del más antiguo al más nuevo
export function periodoDe(documentos, { anio = null, hoy } = {}) {
  const meses = new Set();
  for (const d of documentos) {
    const mes = mesDe(d.fecha_emision);
    if (mes) meses.add(mes);
  }
  const anios = [...new Set([...meses].map((mes) => Number(mes.slice(0, 4))))].sort((a, b) => a - b);
  const pedido = Number(anio);
  if (anio !== null && anio !== '' && anios.includes(pedido)) return { desde: `${pedido}-01`, hasta: `${pedido}-12`, anios, anio: pedido };
  const hasta = meses.size > 0 ? [...meses].sort().at(-1) : (mesDe(hoy) ?? '1970-01');
  return { desde: sumarMeses(hasta, -11), hasta, anios, anio: null };
}

// El mismo período un año antes, para comparar, solo si los documentos lo cubren entero: si la historia
// empieza a mitad de ese período, la comparación sería contra meses sin datos y exageraría el cambio.
export function periodoAnteriorDe(documentos, periodo) {
  const anterior = { desde: sumarMeses(periodo.desde, -12), hasta: sumarMeses(periodo.hasta, -12) };
  let primero = null;
  for (const d of documentos) {
    const mes = mesDe(d.fecha_emision);
    if (mes !== null && (primero === null || mes < primero)) primero = mes;
  }
  return primero !== null && primero <= anterior.desde ? anterior : null;
}

// Cuánto cambió una cifra respecto de la anterior, como fracción (0,12 es +12 %). null si la anterior es
// cero o negativa: un porcentaje sobre eso no se puede leer.
export function variacion(actual, anterior) {
  if (!Number.isFinite(actual) || !Number.isFinite(anterior) || anterior <= 0) return null;
  return (actual - anterior) / anterior;
}

const enElPeriodo = (periodo) => (d) => {
  const mes = mesDe(d.fecha_emision);
  return mes !== null && mes >= periodo.desde && mes <= periodo.hasta;
};

// Si una venta cuenta como vendida a crédito. Una factura o nota de débito, por su forma de pago (2). Una
// nota de crédito casi nunca trae forma de pago: resta de lo vendido a crédito si corrige una venta a
// crédito; si no se encuentra la venta que corrige, por su propia forma de pago. Antes una nota de crédito
// restaba de las ventas y no de lo vendido a crédito, y lo vendido a crédito podía pasar a las ventas.
function aCreditoDe(ventas) {
  const porId = new Map(ventas.map((d) => [d.id, d]));
  return (d) => {
    if (tipoDe(d.tipo_dte).signo > 0) return d.forma_pago === 2;
    const corregidas = (Array.isArray(d.referencias) ? d.referencias : []).map((r) => porId.get(idReferido(d, r))).filter(Boolean);
    return corregidas.length > 0 ? corregidas.some((v) => v.forma_pago === 2) : d.forma_pago === 2;
  };
}

// Cifras de un período: ventas y compras netas de notas de crédito, IVA débito y crédito, lo vendido a
// crédito (forma de pago 2, neto de las notas de crédito que lo corrigen) y cuántos documentos hay en el
// período. Solo suman los documentos que entran en la suma (tabla de tipos, en pesos).
export function cifrasDe({ ventas, compras }, periodo) {
  const cifras = { ventas: 0, compras: 0, ivaDebito: 0, ivaCredito: 0, aCredito: 0, documentos: 0 };
  const dentro = enElPeriodo(periodo);
  const esACredito = aCreditoDe(ventas);
  for (const [lista, total, iva] of [[ventas, 'ventas', 'ivaDebito'], [compras, 'compras', 'ivaCredito']]) {
    for (const d of lista) {
      if (!dentro(d)) continue;
      cifras.documentos += 1;
      if (!entraEnLaSuma(d)) continue;
      const signo = tipoDe(d.tipo_dte).signo;
      cifras[total] += signo * totalDe(d);
      cifras[iva] += signo * ivaDe(d);
      if (total === 'ventas' && esACredito(d)) cifras.aCredito += signo * totalDe(d);
    }
  }
  return cifras;
}

// Ventas y compras de cada mes del período, con los meses sin documentos en cero.
export function porMesDe({ ventas = [], compras = [] }, periodo) {
  const meses = new Map(mesesEntre(periodo.desde, periodo.hasta).map((mes) => [mes, { mes, ventas: 0, compras: 0 }]));
  for (const [lista, clave] of [[ventas, 'ventas'], [compras, 'compras']]) {
    for (const d of lista) {
      const fila = meses.get(mesDe(d.fecha_emision));
      if (fila && entraEnLaSuma(d)) fila[clave] += totalConSigno(d);
    }
  }
  return [...meses.values()];
}

// Por contraparte: el monto que entra en las cifras, el que queda fuera (otro tipo u otra moneda) y la
// cantidad de documentos. `monto + fuera` es el `monto_total` del respaldo: la prueba de consistencia lo
// verifica en cada caso de la fábrica.
//
// lado: 'receptor' para las ventas (clientes), 'emisor' para las compras (proveedores).
export function porContraparte(documentos, lado) {
  const porRut = new Map();
  for (const d of documentos) {
    const rut = d[lado]?.rut;
    if (typeof rut !== 'string') continue;
    if (!porRut.has(rut)) porRut.set(rut, { rut, razon_social: null, monto: 0, fuera: 0, documentos: 0, primero: null, ultimo: null, ultimaFecha: '' });
    const c = porRut.get(rut);
    c.documentos += 1;
    if (entraEnLaSuma(d)) c.monto += totalConSigno(d);
    else c.fuera += totalConSigno(d);
    const fecha = typeof d.fecha_emision === 'string' ? d.fecha_emision : null;
    if (fecha && (c.primero === null || fecha < c.primero)) c.primero = fecha;
    if (fecha && (c.ultimo === null || fecha > c.ultimo)) c.ultimo = fecha;
    // El nombre, el del documento más nuevo que lo trae (la misma regla del respaldo).
    if (d[lado].razon_social && (fecha ?? '') >= c.ultimaFecha) {
      c.razon_social = d[lado].razon_social;
      c.ultimaFecha = fecha ?? '';
    }
  }
  for (const c of porRut.values()) delete c.ultimaFecha;
  return porRut;
}

// Orden de los primeros: el mayor monto primero; a igual monto, por la clave, para que sea total.
const porMontoYClave = (clave) => (a, b) => b.monto - a.monto || String(a[clave]).localeCompare(String(b[clave]));

// Los mejores clientes del período: los que más compraron (neto de notas de crédito, en pesos).
// nombres: rut → razón social de clientes.json, que manda sobre la del documento.
export function mejoresClientesDe(ventas, periodo, opciones) {
  return mejoresDe(ventas, 'receptor', periodo, opciones);
}

// Los mejores proveedores del período: a los que más se les compró (neto de notas de crédito, en pesos).
export function mejoresProveedoresDe(compras, periodo, opciones) {
  return mejoresDe(compras, 'emisor', periodo, opciones);
}

function mejoresDe(documentos, lado, periodo, { tope = 5, nombres = new Map() } = {}) {
  const suyos = porContraparte(documentos.filter(enElPeriodo(periodo)).filter(entraEnLaSuma), lado);
  return [...suyos.values()]
    .filter((c) => c.monto > 0)
    .sort(porMontoYClave('rut'))
    .slice(0, tope)
    .map((c) => ({ rut: c.rut, razon_social: nombres.get(c.rut) ?? c.razon_social, monto: c.monto, documentos: c.documentos }));
}

// Por producto: lo vendido según las líneas de venta con código de producto. Las líneas de una nota de
// crédito restan, con el signo de la tabla. Solo las líneas de documentos que entran en la suma.
export function porProducto(ventas) {
  const porCodigo = new Map();
  for (const d of ventas) {
    if (!entraEnLaSuma(d)) continue;
    const signo = tipoDe(d.tipo_dte).signo;
    for (const linea of d.detalle ?? []) {
      const codigo = linea.codigo_producto;
      if (typeof codigo !== 'string' || codigo === '') continue;
      if (!porCodigo.has(codigo)) porCodigo.set(codigo, { codigo, monto: 0, cantidad: 0, documentos: new Set() });
      const p = porCodigo.get(codigo);
      p.monto += signo * numeroO0(linea.monto);
      p.cantidad += signo * numeroO0(linea.cantidad);
      p.documentos.add(d.id);
    }
  }
  return porCodigo;
}

// Los más vendidos del período, por monto. nombres: código → nombre de productos.json.
export function masVendidosDe(ventas, periodo, { tope = 5, nombres = new Map() } = {}) {
  return [...porProducto(ventas.filter(enElPeriodo(periodo))).values()]
    .filter((p) => p.monto > 0)
    .sort(porMontoYClave('codigo'))
    .slice(0, tope)
    .map((p) => ({ codigo: p.codigo, nombre: nombres.get(p.codigo) ?? p.codigo, monto: p.monto, cantidad: p.cantidad }));
}

// Lo que no entra en las cifras del período (o de toda la historia, sin período), para decirlo aparte:
//   otrasMonedas  documentos de un tipo que suma, en otra moneda: [{ moneda, documentos, monto }] (monto en la suya)
//   fueraDeSuma   documentos de un tipo que no suma (guías, facturas de compra, tipos desconocidos), en
//                 cualquier moneda: [{ tipo, nombre, documentos }]
// Cada documento cae en una sola de las dos.
export function fueraDeLasCifras(documentos, periodo = null) {
  const monedas = new Map();
  const tipos = new Map();
  for (const d of periodo === null ? documentos : documentos.filter(enElPeriodo(periodo))) {
    if (!tipoDe(d.tipo_dte).suma) {
      if (!tipos.has(d.tipo_dte)) tipos.set(d.tipo_dte, { tipo: d.tipo_dte, nombre: TIPOS_DE_DTE[d.tipo_dte]?.nombre ?? d.tipo_dte_nombre ?? null, documentos: 0 });
      tipos.get(d.tipo_dte).documentos += 1;
    } else if (monedaDe(d) !== 'CLP') {
      const moneda = monedaDe(d);
      if (!monedas.has(moneda)) monedas.set(moneda, { moneda, documentos: 0, monto: 0 });
      monedas.get(moneda).documentos += 1;
      monedas.get(moneda).monto += totalConSigno(d);
    }
  }
  return {
    otrasMonedas: [...monedas.values()].sort((a, b) => a.moneda.localeCompare(b.moneda)),
    fueraDeSuma: [...tipos.values()].sort((a, b) => String(a.tipo).localeCompare(String(b.tipo), 'es', { numeric: true })),
  };
}

// El id que tendría el documento al que apunta una referencia: los dos son del mismo emisor (una nota de
// crédito de un proveedor refiere a una factura de ese proveedor). null si la referencia no tiene tipo y
// folio numéricos: puede apuntar a una orden de compra u otro papel que no es un DTE del respaldo.
export function idReferido(documento, referencia) {
  const tipo = String(referencia?.tipo_doc ?? '').trim();
  const folio = String(referencia?.folio ?? '').trim();
  const rut = documento?.emisor?.rut;
  if (!/^\d{1,4}$/.test(tipo) || !/^\d{1,18}$/.test(folio) || typeof rut !== 'string') return null;
  return `${rut}_${Number(tipo)}_${folio.replace(/^0+(?=\d)/, '')}`;
}

// Las referencias en los dos sentidos, dentro de un libro (ventas o compras).
//   refiereA:    id → [{ tipo, folio, fecha, razon, codigo, id, existe }]  a qué apunta cada documento
//   referidoPor: id → [id, …]                                              quiénes lo apuntan
// Una referencia a un folio que el respaldo no trae queda con existe: false; no rompe nada.
export function referencias(documentos) {
  const ids = new Set(documentos.map((d) => d.id));
  const refiereA = new Map();
  const referidoPor = new Map();
  for (const d of documentos) {
    const suyas = (Array.isArray(d.referencias) ? d.referencias : []).map((r) => {
      const id = idReferido(d, r);
      const existe = id !== null && ids.has(id) && id !== d.id;
      if (existe) referidoPor.set(id, [...(referidoPor.get(id) ?? []), d.id]);
      return { tipo: r?.tipo_doc ?? null, folio: r?.folio ?? null, fecha: r?.fecha ?? null, razon: r?.razon ?? null, codigo: r?.codigo ?? null, id: existe ? id : null, existe };
    });
    refiereA.set(d.id, suyas);
  }
  return { refiereA, referidoPor };
}

// Un texto para comparar nombres: sin mayúsculas, tildes, puntuación ni espacios de más.
export const textoComparable = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// El catálogo: cuántos productos y cuántos nombres de más reunió.
//
// El respaldo no dice si el catálogo salió normalizado o sin normalizar: eso viaja en el aviso
// (`respaldo.catalogo`), no en productos.json. El criterio, entonces, es lo que se ve en el archivo: el
// catálogo está normalizado si algún producto reúne nombres que, comparados sin mayúsculas, tildes ni
// puntuación, son distintos («MARTILLO 16OZ» y «Martillo carpintero 16 oz»). Si ninguno reúne nada, no hay
// nada ordenado que mostrar, y el bloque del catálogo no se muestra. Quien sabe el modo por el aviso lo pasa
// en `modo`, y eso manda.
//
//   → { normalizado, productos, alias, reunidos }
//      alias:    los nombres de más (los que no son el primero de cada producto)
//      reunidos: los productos que reúnen más de un nombre
export function catalogoDe(productos, { modo = null } = {}) {
  let alias = 0;
  let reunidos = 0;
  for (const p of productos) {
    const distintos = new Set([p.nombre, ...(Array.isArray(p.alias) ? p.alias : [])].map(textoComparable).filter(Boolean));
    if (distintos.size > 1) {
      reunidos += 1;
      alias += distintos.size - 1;
    }
  }
  const normalizado = modo === 'normalizado' ? true : modo === 'sin_normalizar' ? false : reunidos > 0;
  return { normalizado, productos: productos.length, alias, reunidos };
}

// Dónde queda una fecha de vencimiento respecto de hoy: 'pasada', 'hoy' o 'futura'; null sin fecha. Es
// solo la fecha del documento: el respaldo no dice si se pagó.
export function plazoDe(fechaVencimiento, hoy) {
  if (typeof fechaVencimiento !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fechaVencimiento) || typeof hoy !== 'string') return null;
  const dia = hoy.slice(0, 10);
  return fechaVencimiento < dia ? 'pasada' : fechaVencimiento === dia ? 'hoy' : 'futura';
}

// Las ventas a crédito según su fecha de vencimiento respecto de hoy, en pesos y con su signo.
//   → { pasada: { documentos, monto }, hoy: {…}, futura: {…} }
export function vencimientosDe(ventas, hoy) {
  const plazos = { pasada: { documentos: 0, monto: 0 }, hoy: { documentos: 0, monto: 0 }, futura: { documentos: 0, monto: 0 } };
  for (const d of ventas) {
    if (d.forma_pago !== 2 || !entraEnLaSuma(d)) continue;
    const plazo = plazoDe(d.fecha_vencimiento, hoy);
    if (!plazo) continue;
    plazos[plazo].documentos += 1;
    plazos[plazo].monto += totalConSigno(d);
  }
  return plazos;
}

// --- Maestros: actividad, participación y ventas por mes de cada producto ---------------------------

// Días desde el 1970-01-01 de una fecha AAAA-MM-DD, sin el reloj ni Date (el algoritmo de días civiles de
// Howard Hinnant). null si no es una fecha.
function diaCivil(fecha) {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(fecha)) return null;
  let y = Number(fecha.slice(0, 4));
  const m = Number(fecha.slice(5, 7));
  const d = Number(fecha.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

// Días entre dos fechas AAAA-MM-DD (hasta − desde), o null.
export function diasEntre(desde, hasta) {
  const a = diaCivil(desde);
  const b = diaCivil(hasta);
  return a === null || b === null ? null : b - a;
}

// Hasta cuántos días sin documentos una contraparte sigue activa, y desde cuántos está inactiva.
export const DIAS_ACTIVO = 90;
export const DIAS_INACTIVO = 365;

// El estado de un cliente o proveedor respecto de hoy: 'sin_montos' si nada suyo entra en la suma (un
// proveedor que solo despachó guías), 'activo' con un documento en los últimos 90 días, 'en_riesgo' entre
// 91 y 365, 'inactivo' después. Mira el último documento de cualquier tipo.
export function estadoDeActividad({ monto, ultimo }, hoy) {
  if (!monto) return 'sin_montos';
  const dias = diasEntre(ultimo, hoy);
  if (dias === null || dias > DIAS_INACTIVO) return 'inactivo';
  return dias <= DIAS_ACTIVO ? 'activo' : 'en_riesgo';
}

// Cuánto suman los primeros `tope` montos positivos respecto del total positivo, como fracción; null si
// no hay montos positivos.
export function concentracion(montos, tope = 5) {
  const positivos = montos.filter((m) => Number.isFinite(m) && m > 0).sort((a, b) => b - a);
  const total = positivos.reduce((s, m) => s + m, 0);
  return total > 0 ? positivos.slice(0, tope).reduce((s, m) => s + m, 0) / total : null;
}

// Lo vendido de cada producto en cada mes del período, neto de notas de crédito y solo en pesos:
// código → [monto del primer mes, …, del último]. Un producto sin ventas en el período no está.
export function ventasPorMesDeProducto(ventas, periodo) {
  const meses = mesesEntre(periodo.desde, periodo.hasta);
  const posicion = new Map(meses.map((mes, i) => [mes, i]));
  const porCodigo = new Map();
  for (const d of ventas) {
    if (!entraEnLaSuma(d)) continue;
    const i = posicion.get(mesDe(d.fecha_emision));
    if (i === undefined) continue;
    const signo = tipoDe(d.tipo_dte).signo;
    for (const linea of d.detalle ?? []) {
      const codigo = linea.codigo_producto;
      if (typeof codigo !== 'string' || codigo === '') continue;
      if (!porCodigo.has(codigo)) porCodigo.set(codigo, meses.map(() => 0));
      porCodigo.get(codigo)[i] += signo * numeroO0(linea.monto);
    }
  }
  return porCodigo;
}

// Un cuantil (0 a 1) de números ya ordenados, interpolando entre los dos vecinos.
function cuantil(ordenados, q) {
  const pos = (ordenados.length - 1) * q;
  const abajo = Math.floor(pos);
  const arriba = Math.ceil(pos);
  return ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (pos - abajo);
}

// El rango habitual de unos precios y cuáles quedan fuera de él. Atípico es un precio fuera de
// [Q1 − 1,5·RIC, Q3 + 1,5·RIC] (la regla de Tukey) que además se aleja más de la mitad de la mediana: con
// precios casi todos iguales el RIC es cero, y un 850 entre puros 800 no es un error de tipeo; un $1 sí.
// Con menos de cuatro precios no hay atípicos.
//   precios: [número]  →  { minimo, maximo, atipicos: [índices de precios] }  (null sin precios)
export function rangoHabitual(precios) {
  const validos = (Array.isArray(precios) ? precios : []).map((p, i) => [p, i]).filter(([p]) => typeof p === 'number' && Number.isFinite(p));
  if (validos.length === 0) return null;
  const ordenados = validos.map(([p]) => p).sort((a, b) => a - b);
  let atipico = () => false;
  if (ordenados.length >= 4) {
    const q1 = cuantil(ordenados, 0.25);
    const q3 = cuantil(ordenados, 0.75);
    const ric = q3 - q1;
    const mediana = cuantil(ordenados, 0.5);
    atipico = (p) => (p < q1 - 1.5 * ric || p > q3 + 1.5 * ric) && Math.abs(p - mediana) > Math.abs(mediana) / 2;
  }
  const habituales = validos.filter(([p]) => !atipico(p)).map(([p]) => p);
  return {
    minimo: Math.min(...habituales),
    maximo: Math.max(...habituales),
    atipicos: validos.filter(([p]) => atipico(p)).map(([, i]) => i),
  };
}

// Cada cuántos días, en promedio, hay un documento: del primer al último día con documentos, dividido por
// los intervalos entre días distintos. null con menos de dos días distintos.
export function frecuenciaEnDias(fechas) {
  const dias = [...new Set((Array.isArray(fechas) ? fechas : []).filter((f) => diasEntre(f, f) === 0).map((f) => f.slice(0, 10)))].sort();
  if (dias.length < 2) return null;
  return Math.round(diasEntre(dias[0], dias.at(-1)) / (dias.length - 1));
}
