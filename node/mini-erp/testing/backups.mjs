// La fábrica de respaldos de las pruebas: arma en memoria el .zip de un respaldo de Portabilidad a partir
// de una descripción corta. Es solo para las pruebas: no hace falta para integrar ni se copia a su sistema.
//
//   const zip = armarRespaldo({ ventas: [{ folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento', 2, 5000)] }] });
//
// De las ventas y las compras salen los otros tres JSON, con las reglas del respaldo real: clientes son los
// receptores de las ventas y proveedores los emisores de las compras; en `monto_total` las notas de crédito
// (61 y 112) restan y todo lo demás suma; cada línea de venta lleva el código de su producto.
//
// El azar tiene semilla: la misma semilla da el mismo respaldo, y una prueba que falla dice cuál usó.

import { strToU8, zipSync } from 'fflate';

export const RUT = '11111111-1';
// Las notas de crédito: lo único que resta en el `monto_total` de un cliente o un proveedor.
export const NOTAS_DE_CREDITO = [61, 112];

const NOMBRES_DE_TIPOS = {
  33: 'Factura Electrónica',
  34: 'Factura No Afecta o Exenta Electrónica',
  39: 'Boleta Electrónica',
  52: 'Guía de Despacho Electrónica',
  56: 'Nota de Débito Electrónica',
  61: 'Nota de Crédito Electrónica',
  110: 'Factura de Exportación Electrónica',
  112: 'Nota de Crédito de Exportación Electrónica',
};
// Los que no llevan IVA.
const EXENTOS = [34, 110, 112];

// Un generador de azar con semilla (mulberry32).
export function azar(semilla) {
  let a = semilla >>> 0;
  const siguiente = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    siguiente,
    entre: (minimo, maximo) => minimo + Math.floor(siguiente() * (maximo - minimo + 1)),
    elegir: (lista) => lista[Math.floor(siguiente() * lista.length)],
  };
}

// El RUT con su dígito verificador (módulo 11), como 12345678-5.
export function rutDe(numero) {
  let suma = 0;
  let factor = 2;
  for (const digito of [...String(numero)].reverse()) {
    suma += Number(digito) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  return `${numero}-${resto === 11 ? '0' : resto === 10 ? 'K' : resto}`;
}

export const contraparte = (numero, razon_social, giro = 'Comercio') => ({ rut: rutDe(numero), razon_social, giro });
export const linea = (nombre, cantidad, precio, extras = {}) => ({ nombre, cantidad, precio, ...extras });

export const CLIENTES = [
  contraparte(22222222, 'Constructora Los Robles SpA', 'Construcción de edificios'),
  contraparte(33333333, 'Inmobiliaria Puerto Claro Ltda.', 'Actividades inmobiliarias'),
  contraparte(44444444, 'Almacén Doña Rosa EIRL', 'Comercio al por menor'),
];
export const PROVEEDORES = [
  contraparte(77777777, 'Distribuidora Ferretera Los Andes Ltda.', 'Venta al por mayor'),
  contraparte(88888888, 'Pinturas Cordillera S.A.', 'Fabricación de pinturas'),
];
const ARTICULOS = [
  ['Cemento 25 kg', 5290],
  ['Martillo carpintero 16 oz', 9490],
  ['Pintura látex blanca 1 galón', 16490],
  ['Guantes de cabritilla', 2990],
  ['Despacho a domicilio', 5000],
];

const esNota = (tipo) => NOTAS_DE_CREDITO.includes(tipo);
const signo = (tipo) => (esNota(tipo) ? -1 : 1);
// El neto de una lista de documentos como lo suma el respaldo: las notas de crédito restan.
export const netoComoElRespaldo = (documentos) => documentos.reduce((suma, d) => suma + signo(d.tipo_dte) * (d.totales?.total ?? 0), 0);

// Del documento descrito al ítem de ventas.json o compras.json.
function armarDocumento(descrito, sentido, empresa, codigoDe) {
  const tipo = descrito.tipo ?? 33;
  const emisor = sentido === 'emitidos' ? empresa : descrito.contraparte;
  const receptor = sentido === 'emitidos' ? descrito.contraparte : empresa;
  const detalle = (descrito.lineas ?? []).map((l, i) => ({
    linea: i + 1,
    codigos: [],
    nombre: l.nombre,
    descripcion: l.descripcion ?? null,
    cantidad: l.cantidad,
    unidad: l.unidad ?? null,
    precio_unitario: l.precio,
    descuento_pct: null,
    descuento_monto: null,
    exento: EXENTOS.includes(tipo),
    monto: l.cantidad * l.precio,
    // Regla P4 del respaldo: las líneas de las compras no traen el código del producto.
    ...(sentido === 'emitidos' ? { codigo_producto: codigoDe(l) } : {}),
  }));
  const bruto = detalle.reduce((suma, l) => suma + l.monto, 0);
  const exento = EXENTOS.includes(tipo);
  const iva = exento ? null : Math.round(bruto * 0.19);
  const totales =
    descrito.totales !== undefined
      ? descrito.totales
      : { neto: exento ? null : bruto, exento: exento ? bruto : null, tasa_iva: exento ? null : 19, iva, otros_impuestos: [], total: bruto + (iva ?? 0) };
  const id = `${emisor.rut}_${tipo}_${descrito.folio}`;
  return {
    id,
    tipo_dte: tipo,
    tipo_dte_nombre: descrito.tipoNombre !== undefined ? descrito.tipoNombre : (NOMBRES_DE_TIPOS[tipo] ?? null),
    folio: descrito.folio,
    fecha_emision: descrito.fecha ?? '2026-06-15',
    fecha_vencimiento: descrito.vencimiento ?? null,
    forma_pago: descrito.formaPago ?? 1,
    medio_pago: null,
    moneda: descrito.moneda ?? 'CLP',
    emisor: { direccion: 'Avenida Costanera 1450', comuna: 'Valparaíso', ciudad: 'Valparaíso', email: null, telefono: null, acteco: [], ...emisor },
    receptor: { direccion: 'Calle Los Aromos 230', comuna: 'Viña del Mar', ciudad: 'Viña del Mar', email: null, contacto: null, ...receptor },
    totales,
    referencias: descrito.referencias ?? [],
    detalle,
    descuentos_recargos_globales: [],
    estado_sii: 'Aceptado',
    digest_verificado: false,
    reparacion: null,
    archivos: { xml: `${sentido}/${id}.xml`, pdf: `${sentido}/${id}.pdf` },
  };
}

// Clientes o proveedores, como los arma el respaldo: uno por RUT, con el nombre del documento más nuevo.
function armarContrapartes(documentos, lado) {
  const porRut = new Map();
  for (const d of documentos) porRut.set(d[lado].rut, [...(porRut.get(d[lado].rut) ?? []), d]);
  return [...porRut.entries()].map(([rut, suyos]) => {
    const fechas = suyos.map((d) => d.fecha_emision).sort();
    const reciente = suyos.reduce((a, b) => (b.fecha_emision >= a.fecha_emision ? b : a));
    return {
      rut,
      razon_social: reciente[lado].razon_social,
      giro: reciente[lado].giro ?? null,
      direccion: reciente[lado].direccion,
      comuna: reciente[lado].comuna,
      ciudad: reciente[lado].ciudad,
      contacto: null,
      email: null,
      otros_contactos: [],
      otros_emails: [],
      primer_documento: fechas[0],
      ultimo_documento: fechas.at(-1),
      cantidad_documentos: suyos.length,
      monto_total: netoComoElRespaldo(suyos),
    };
  });
}

const xmlDe = (d, latin1) => {
  const texto = `<?xml version="1.0" encoding="${latin1 ? 'ISO-8859-1' : 'UTF-8'}"?>\n<DTE version="1.0"><Documento><Encabezado><IdDoc><TipoDTE>${d.tipo_dte}</TipoDTE><Folio>${d.folio}</Folio><FchEmis>${d.fecha_emision}</FchEmis></IdDoc><Emisor><RUTEmisor>${d.emisor.rut}</RUTEmisor><RznSoc>Señor Ñandú</RznSoc></Emisor><Receptor><RUTRecep>${d.receptor.rut}</RUTRecep></Receptor><Totales><MntTotal>${d.totales?.total ?? 0}</MntTotal></Totales></Encabezado></Documento></DTE>\n`;
  return latin1 ? new Uint8Array(Buffer.from(texto, 'latin1')) : strToU8(texto);
};
const PDF = strToU8('%PDF-1.4\n% respaldo de prueba, sin contenido\n%%EOF\n');

// Lo descrito, a los archivos del respaldo (los cinco JSON, faltantes si hay, y el XML y el PDF de cada documento).
//
// ventas, compras: [{ tipo, folio, fecha, vencimiento, formaPago, moneda, contraparte, lineas, referencias, totales, tipoNombre }]
// faltantes: [{ id, sentido, tipo_dte, folio, motivo }]
// catalogo: 'normalizado' (un producto por `producto` de la línea, o su nombre, con sus alias) o 'sin_normalizar'
//   (un producto por nombre, sin reunir nada)
// sinPdf, xmlLatin1: cómo van los archivos de los documentos
export function archivosDelRespaldo({ rut = RUT, razonSocial = 'Ferretería El Faro SpA', ventas = [], compras = [], faltantes = [], sinPdf = false, xmlLatin1 = false, catalogo = 'normalizado' } = {}) {
  const empresa = { rut, razon_social: razonSocial, giro: 'Venta al por menor de artículos de ferretería' };
  // Sin normalizar, como el catálogo sin IA del generador: un producto por nombre tal como vino, sin
  // reunir los nombres distintos de un mismo producto, con códigos PRD-0001… y todos como servicio.
  const sinNormalizar = catalogo === 'sin_normalizar';
  const codigos = new Map();
  const codigoDe = (l) => {
    const clave = sinNormalizar ? l.nombre : (l.producto ?? l.nombre);
    if (!codigos.has(clave)) codigos.set(clave, { codigo: sinNormalizar ? `PRD-${String(codigos.size + 1).padStart(4, '0')}` : (l.codigo ?? `PRD-${String(codigos.size + 1).padStart(3, '0')}`), nombres: new Set(), precios: [], unidad: l.unidad ?? null });
    const producto = codigos.get(clave);
    producto.nombres.add(l.nombre);
    producto.precios.push(l.precio);
    return producto.codigo;
  };
  const emitidos = ventas.map((d) => armarDocumento(d, 'emitidos', empresa, codigoDe));
  const recibidos = compras.map((d) => armarDocumento(d, 'recibidos', empresa, codigoDe));
  const productos = [...codigos.entries()].map(([nombre, p]) => ({
    codigo: p.codigo,
    nombre,
    tipo: sinNormalizar ? 'servicio' : 'producto',
    unidad: p.unidad,
    exento: false,
    precio: { ultimo: p.precios.at(-1), minimo: Math.min(...p.precios), maximo: Math.max(...p.precios) },
    monedas: ['CLP'],
    alias: [...p.nombres].sort(),
    codigos_origen: [],
  }));

  const cabecera = { schema_version: '1.0', generado_en: '2026-11-01T00:00:00Z', empresa: { rut, razon_social: razonSocial } };
  const raiz = `mipyme-backup-${rut}`;
  const json = (items) => strToU8(JSON.stringify({ ...cabecera, items }));
  const archivos = {
    [`${raiz}/ventas.json`]: json(emitidos),
    [`${raiz}/compras.json`]: json(recibidos),
    [`${raiz}/clientes.json`]: json(armarContrapartes(emitidos, 'receptor')),
    [`${raiz}/proveedores.json`]: json(armarContrapartes(recibidos, 'emisor')),
    [`${raiz}/productos.json`]: json(productos),
  };
  if (faltantes.length > 0) archivos[`${raiz}/faltantes.json`] = strToU8(JSON.stringify({ schema_version: '1.0', items: faltantes }));
  for (const [sentido, documentos] of [['emitidos', emitidos], ['recibidos', recibidos]]) {
    for (const d of documentos) {
      archivos[`${raiz}/${sentido}/${d.id}.xml`] = xmlDe(d, xmlLatin1);
      if (!sinPdf) archivos[`${raiz}/${sentido}/${d.id}.pdf`] = PDF;
    }
  }
  return archivos;
}

// La fecha de cada entrada va fija: si no, fflate pone la de ahora, y dos armados del mismo respaldo
// a ambos lados de un cambio de segundo (el .zip guarda de a 2 s) dan bytes distintos.
const FECHA_DEL_ZIP = new Date(2026, 5, 15, 12, 0, 0);
export const armarRespaldo = (descripcion) => Buffer.from(zipSync(archivosDelRespaldo(descripcion), { level: 1, mtime: FECHA_DEL_ZIP }));

// Un respaldo al azar: `documentos` ventas y la mitad de compras, repartidas en `meses` meses desde `desde`,
// con una nota de crédito cada tanto, que refiere a una factura anterior del mismo cliente.
export function descripcionAlAzar(semilla, { documentos = 30, meses = 6, desde = '2026-05' } = {}) {
  const r = azar(semilla);
  const [anio, mes] = desde.split('-').map(Number);
  const fecha = () => {
    const corrido = mes - 1 + r.entre(0, meses - 1);
    return `${anio + Math.floor(corrido / 12)}-${String((corrido % 12) + 1).padStart(2, '0')}-${String(r.entre(1, 28)).padStart(2, '0')}`;
  };
  const lineas = () => Array.from({ length: r.entre(1, 3) }, () => {
    const [nombre, precio] = r.elegir(ARTICULOS);
    return linea(nombre, r.entre(1, 20), precio);
  });
  const ventas = [];
  for (let i = 0; i < documentos; i++) {
    const cliente = r.elegir(CLIENTES);
    const anterior = ventas.findLast((v) => v.tipo === 33 && v.contraparte === cliente);
    if (anterior && r.entre(1, 8) === 1) {
      ventas.push({ tipo: 61, folio: 50 + i, fecha: fecha(), contraparte: cliente, lineas: [anterior.lineas[0]], referencias: [{ tipo_doc: '33', folio: String(anterior.folio), fecha: anterior.fecha, codigo: 3, razon: 'Devolución' }] });
    } else {
      ventas.push({ tipo: 33, folio: 1000 + i, fecha: fecha(), formaPago: r.entre(1, 2), contraparte: cliente, lineas: lineas() });
    }
  }
  const compras = Array.from({ length: Math.floor(documentos / 2) }, (_, i) => ({ tipo: 33, folio: 8000 + i, fecha: fecha(), contraparte: r.elegir(PROVEEDORES), lineas: lineas() }));
  return { ventas, compras };
}

// Texto que no debe llegar crudo a ninguna pantalla. Cada uno lleva una marca que se busca en el HTML.
export const HOSTILES = {
  etiqueta: '<script>hostil1()</script>',
  atributo: '"><img src=x onerror=hostil2()>',
  comilla: "'-hostil3()-'",
  entidad: '&lt;b&gt;hostil4',
  formula: '=HYPERLINK("http://hostil5.example")',
};
// Lo que delata a cada uno si sale sin escapar.
export const CRUDOS = ['<script>hostil1', '<img src=x onerror=hostil2', "'-hostil3()-'", '&lt;b&gt;hostil4', '"http://hostil5'];

const hostil = (n) => Object.values(HOSTILES)[n % 5];

// Los respaldos con nombre. Cada uno es una función, para no armar los grandes si no se usan.
export const CASOS = {
  // Sin ventas ni compras: los cinco JSON, vacíos.
  vacio: () => ({}),
  un_documento: () => ({ ventas: [{ folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 2, 5290)] }] }),
  // Un cliente cuyo neto es negativo: la nota de crédito pesa más que su factura.
  solo_notas_de_credito: () => ({
    ventas: [
      { folio: 1, fecha: '2026-05-02', contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 1, 5290)] },
      { tipo: 61, folio: 2, fecha: '2026-05-09', contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 3, 5290)], referencias: [{ tipo_doc: '33', folio: '1', fecha: '2026-05-02', codigo: 3, razon: 'Devolución' }] },
    ],
  }),
  // La nota de crédito refiere a una factura que el respaldo no trae.
  nc_a_folio_ausente: () => ({
    ventas: [{ tipo: 61, folio: 7, contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 1, 9490)], referencias: [{ tipo_doc: '33', folio: '99999', fecha: '2020-01-01', codigo: 1, razon: 'Anula' }] }],
  }),
  varias_monedas: () => ({
    ventas: [
      { folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 10, 5290)] },
      { tipo: 110, folio: 2, moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 100, 12.5)] },
      { tipo: 112, folio: 3, moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 4, 12.5)] },
    ],
  }),
  varios_anios: () => descripcionAlAzar(5, { documentos: 120, meses: 60, desde: '2022-01' }),
  con_faltantes: () => ({
    ...descripcionAlAzar(6, { documentos: 8 }),
    faltantes: [
      { id: `${RUT}_33_4001`, sentido: 'emitidos', tipo_dte: 33, folio: 4001, motivo: 'El SII no entregó el documento.' },
      { id: `${PROVEEDORES[0].rut}_33_9001`, sentido: 'recibidos', tipo_dte: 33, folio: 9001, motivo: HOSTILES.etiqueta },
    ],
  }),
  // Un tipo que la tabla de tipos no conoce, y sin nombre.
  tipo_desconocido: () => ({ ventas: [{ tipo: 999, tipoNombre: null, folio: 1, contraparte: CLIENTES[0], lineas: [linea('Guantes de cabritilla', 2, 2990)] }] }),
  // Una guía de despacho tiene total y no es una venta.
  con_guias: () => ({
    ventas: [
      { tipo: 52, folio: 10, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 40, 5290)] },
      { folio: 11, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 40, 5290)] },
    ],
  }),
  sin_pdf: () => ({ ...descripcionAlAzar(7, { documentos: 4 }), sinPdf: true }),
  xml_latin1: () => ({ ...descripcionAlAzar(8, { documentos: 4 }), xmlLatin1: true }),
  // Un documento que llegó sin totales.
  totales_nulos: () => ({ ventas: [{ folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 1, 5290)], totales: { neto: null, exento: null, tasa_iva: null, iva: null, otros_impuestos: [], total: null } }] }),
  // Dos clientes distintos con la misma razón social, y el mismo producto con dos nombres.
  nombres_repetidos: () => ({
    ventas: [
      { folio: 1, contraparte: contraparte(12345678, 'Comercial Sur Ltda.'), lineas: [linea('CEMENTO SACO 25KG', 1, 5190, { producto: 'Cemento 25 kg' })] },
      { folio: 2, contraparte: contraparte(23456789, 'Comercial Sur Ltda.'), lineas: [linea('Cemento 25 kg', 1, 5290)] },
    ],
  }),
  // El catálogo llegó sin normalizar: los dos nombres del cemento quedan como dos productos.
  catalogo_sin_normalizar: () => ({
    catalogo: 'sin_normalizar',
    ventas: [
      { folio: 1, fecha: '2026-05-04', contraparte: CLIENTES[0], lineas: [linea('CEMENTO SACO 25KG', 4, 5190, { producto: 'Cemento 25 kg' }), linea('Despacho a domicilio', 1, 5000)] },
      { folio: 2, fecha: '2026-06-11', contraparte: CLIENTES[1], lineas: [linea('Cemento 25 kg', 2, 5290)] },
    ],
  }),
  // Texto hostil en cada campo que se muestra: empresa, contrapartes, giro, tipo, productos, líneas y referencias.
  hostil: () => ({
    razonSocial: HOSTILES.etiqueta,
    ventas: Array.from({ length: 5 }, (_, i) => ({
      folio: 100 + i,
      tipoNombre: hostil(i + 1),
      contraparte: contraparte(22222222 + i, hostil(i), hostil(i + 2)),
      lineas: [linea(hostil(i + 3), 1, 1000, { descripcion: hostil(i + 4), unidad: hostil(i) })],
      referencias: [{ tipo_doc: hostil(i), folio: hostil(i + 1), fecha: hostil(i + 2), codigo: 1, razon: hostil(i + 3) }],
    })),
    compras: Array.from({ length: 5 }, (_, i) => ({
      folio: 200 + i,
      tipoNombre: hostil(i),
      contraparte: contraparte(77777777 + i, hostil(i + 1), hostil(i + 3)),
      lineas: [linea(hostil(i + 2), 1, 1000, { descripcion: hostil(i) })],
    })),
  }),
  // 20.000 documentos: la escala de una empresa con varios años.
  grande: () => ({ ...descripcionAlAzar(9, { documentos: 13334, meses: 48, desde: '2023-01' }), sinPdf: true }),
};

// El .zip de un caso con nombre.
export const respaldoDe = (caso) => armarRespaldo(CASOS[caso]());
