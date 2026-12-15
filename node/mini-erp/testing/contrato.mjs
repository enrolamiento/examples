// La suite de contrato de queries.mjs: lo que cualquier implementación de las consultas tiene que cumplir,
// hoy sobre los JSON del respaldo y mañana sobre SQLite. Es solo para las pruebas.
//
//   probarContrato('JSON', async (zip) => ({ consultas, leer, cerrar }));
//
// abrir(zip) importa el respaldo y devuelve las consultas, una forma de leer los JSON del respaldo tal como
// llegaron (para calcular a mano lo esperado) y cómo cerrar. Las propiedades se prueban con azar con semilla:
// un fallo dice la semilla y se repite igual.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { azar, armarRespaldo, descripcionAlAzar } from './backups.mjs';

const NOTAS = [61, 112];
const SEMILLAS = [11, 12, 13, 14, 15, 16];
const ORDENES = {
  documentos: ['fecha', 'folio', 'total', 'tipo', 'contraparte'],
  clientes: ['razon_social', 'monto', 'documentos', 'ultimo', 'rut'],
  productos: ['nombre', 'codigo', 'monto', 'precio'],
};

// Todas las filas de una lista, página por página, con los mismos parámetros.
function todasLasPaginas(consultas, libro, params = {}) {
  const primera = consultas.listar(libro, params);
  const filas = [...primera.filas];
  for (let pagina = 2; pagina <= primera.paginas; pagina++) filas.push(...consultas.listar(libro, { ...params, pagina: String(pagina) }).filas);
  return { primera, filas };
}

const claveDe = (libro) => (libro === 'productos' ? 'codigo' : libro === 'clientes' || libro === 'proveedores' ? 'rut' : 'id');

export function probarContrato(nombre, abrir) {
  const conSemilla = async (semilla, prueba) => {
    const zip = armarRespaldo(descripcionAlAzar(semilla, { documentos: 140, meses: 16, desde: '2025-08' }));
    const abierto = await abrir(zip);
    try {
      await prueba(abierto, azar(semilla));
    } catch (error) {
      error.message = `semilla ${semilla}: ${error.message}`;
      throw error;
    } finally {
      await abierto.cerrar();
    }
  };

  test(`${nombre}: los conteos de cada filtro suman el total de la lista con los otros filtros`, async () => {
    for (const semilla of SEMILLAS) {
      await conSemilla(semilla, ({ consultas }, r) => {
        for (const libro of ['ventas', 'compras']) {
          const entera = consultas.listar(libro, {});
          for (const dimension of ['tipo', 'contraparte', 'mes']) {
            assert.equal(entera.filtros.opciones[dimension].reduce((s, o) => s + o.cuantos, 0), entera.total, `${libro} ${dimension}`);
          }
          // Con un filtro elegido, los conteos de los demás suman lo filtrado, y el elegido cuenta lo que se ve.
          for (const dimension of ['tipo', 'contraparte', 'mes']) {
            const valor = r.elegir(entera.filtros.opciones[dimension]).valor;
            const filtrada = consultas.listar(libro, { [dimension]: valor });
            assert.deepEqual(filtrada.filtros.activos, { [dimension]: valor });
            for (const otra of ['tipo', 'contraparte', 'mes'].filter((d) => d !== dimension)) {
              assert.equal(filtrada.filtros.opciones[otra].reduce((s, o) => s + o.cuantos, 0), filtrada.total, `${libro} ${dimension}=${valor}, conteos de ${otra}`);
            }
            assert.equal(filtrada.filtros.opciones[dimension].find((o) => o.valor === valor).cuantos, filtrada.total);
            // Las opciones del filtro elegido siguen siendo todas: se puede cambiar de valor sin quitarlo.
            assert.deepEqual(filtrada.filtros.opciones[dimension].map((o) => o.valor), entera.filtros.opciones[dimension].map((o) => o.valor));
          }
        }
      });
    }
  });

  test(`${nombre}: las páginas juntas son la lista entera, sin repetidos ni faltantes, y el pie suma lo filtrado`, async () => {
    for (const semilla of SEMILLAS) {
      await conSemilla(semilla, ({ consultas, leer }, r) => {
        for (const libro of ['ventas', 'compras']) {
          const lado = libro === 'ventas' ? 'receptor' : 'emisor';
          const items = leer(libro);
          const entera = consultas.listar(libro, {});
          // Filtros al azar, cada uno elegido o no.
          for (let vuelta = 0; vuelta < 6; vuelta++) {
            const params = {};
            for (const dimension of ['tipo', 'contraparte', 'mes']) if (r.entre(0, 1) === 1) params[dimension] = r.elegir(entera.filtros.opciones[dimension]).valor;
            const { primera, filas } = todasLasPaginas(consultas, libro, params);
            const esperados = items.filter(
              (d) =>
                (params.tipo === undefined || String(d.tipo_dte) === params.tipo) &&
                (params.contraparte === undefined || d[lado].rut === params.contraparte) &&
                (params.mes === undefined || d.fecha_emision.startsWith(params.mes)),
            );
            const ids = filas.map((f) => f.id);
            assert.equal(new Set(ids).size, ids.length, `${libro} ${JSON.stringify(params)}: repetidos`);
            assert.deepEqual([...ids].sort(), esperados.map((d) => d.id).sort(), `${libro} ${JSON.stringify(params)}`);
            assert.equal(primera.total, esperados.length);
            assert.equal(primera.paginas, Math.max(1, Math.ceil(esperados.length / 50)));
            assert.ok(primera.filas.length <= 50);
            // El pie suma lo filtrado (no la página), con las notas de crédito restando.
            const suma = esperados.reduce((s, d) => s + (NOTAS.includes(d.tipo_dte) ? -1 : 1) * d.totales.total, 0);
            assert.equal(primera.pie.monto, suma, `${libro} ${JSON.stringify(params)}: pie`);
          }
        }
      });
    }
  });

  test(`${nombre}: combinar filtros es la intersección de cada uno`, async () => {
    for (const semilla of SEMILLAS) {
      await conSemilla(semilla, ({ consultas }, r) => {
        for (const libro of ['ventas', 'compras']) {
          const entera = consultas.listar(libro, {});
          const params = Object.fromEntries(['tipo', 'contraparte', 'mes'].map((d) => [d, r.elegir(entera.filtros.opciones[d]).valor]));
          const ids = (p) => new Set(todasLasPaginas(consultas, libro, p).filas.map((f) => f.id));
          const juntos = ids(params);
          const cadaUno = Object.entries(params).map(([d, v]) => ids({ [d]: v }));
          const interseccion = [...cadaUno[0]].filter((id) => cadaUno.every((s) => s.has(id)));
          assert.deepEqual([...juntos].sort(), interseccion.sort());
        }
      });
    }
  });

  test(`${nombre}: el orden es estable y total, en cada campo y sentido`, async () => {
    await conSemilla(SEMILLAS[0], ({ consultas }) => {
      for (const libro of ['ventas', 'compras', 'clientes', 'proveedores', 'productos']) {
        const campos = ORDENES[libro === 'ventas' || libro === 'compras' ? 'documentos' : libro === 'productos' ? 'productos' : 'clientes'];
        const clave = claveDe(libro);
        for (const campo of campos) {
          for (const sentido of ['asc', 'desc']) {
            const params = { orden: campo, sentido };
            const una = todasLasPaginas(consultas, libro, params);
            const otra = todasLasPaginas(consultas, libro, params);
            assert.deepEqual(una.primera.orden, { campo, sentido });
            assert.deepEqual(una.filas.map((f) => f[clave]), otra.filas.map((f) => f[clave]), `${libro} ${campo} ${sentido}: estable`);
            assert.equal(new Set(una.filas.map((f) => f[clave])).size, una.filas.length, `${libro} ${campo} ${sentido}: total`);
          }
          // Los dos sentidos ven los mismos elementos.
          const asc = todasLasPaginas(consultas, libro, { orden: campo, sentido: 'asc' }).filas.map((f) => f[clave]);
          const desc = todasLasPaginas(consultas, libro, { orden: campo, sentido: 'desc' }).filas.map((f) => f[clave]);
          assert.deepEqual([...asc].sort(), [...desc].sort());
        }
      }
      // Fecha descendente es el orden por omisión de ventas y compras, y de verdad va de la más nueva a la más vieja.
      const fechas = todasLasPaginas(consultas, 'ventas').filas.map((f) => f.fecha_emision);
      assert.deepEqual(fechas, [...fechas].sort().reverse());
      const totales = todasLasPaginas(consultas, 'compras', { orden: 'total', sentido: 'asc' }).filas.map((f) => f.total);
      assert.deepEqual(totales, [...totales].sort((a, b) => a - b));
    });
  });

  test(`${nombre}: parámetros basura: página inválida se corrige, lo desconocido se ignora`, async () => {
    await conSemilla(SEMILLAS[1], ({ consultas }) => {
      const entera = consultas.listar('ventas', {});
      const ultima = entera.paginas;
      assert.ok(ultima >= 2, 'la lista tiene que tener más de una página');
      const casos = [
        [{ pagina: '0' }, 1],
        [{ pagina: '-3' }, 1],
        [{ pagina: '1.6' }, 2],
        [{ pagina: '1.4' }, 1],
        [{ pagina: 'dos' }, 1],
        [{ pagina: '' }, 1],
        [{ pagina: '   ' }, 1],
        [{ pagina: '999999999999' }, ultima],
        [{ pagina: 'Infinity' }, ultima],
        [{ pagina: '-Infinity' }, 1],
        [{ pagina: '1e400' }, ultima],
        [{ pagina: 2 }, 2],
        [{ pagina: ['2', '9'] }, 2],
        [{ pagina: { a: 1 } }, 1],
        [new URLSearchParams('pagina=2&pagina=9'), 2],
        [new URLSearchParams('pagina=%00'), 1],
      ];
      for (const [params, esperada] of casos) assert.equal(consultas.listar('ventas', params).pagina, esperada, JSON.stringify(params));

      // Un filtro que la lista no tiene, un parámetro que no existe y un orden inválido: como si no estuvieran.
      for (const params of [
        { tipo: '999' },
        { tipo: 'abc' },
        { tipo: '33 OR 1=1' },
        { contraparte: '99999999-9' },
        { contraparte: '../../etc' },
        { mes: '2026-13' },
        { mes: '1999-01' },
        { otro: 'x', __proto__: { tipo: '33' } },
        { orden: '__proto__' },
        { orden: 'constructor', sentido: 'arriba' },
        { orden: 'toString' },
        new URLSearchParams('tipo=&contraparte=&mes='),
        null,
        undefined,
        'texto',
      ]) {
        const lista = consultas.listar('ventas', params);
        assert.deepEqual(lista.filtros.activos, {}, JSON.stringify(params));
        assert.equal(lista.total, entera.total);
        assert.deepEqual(lista.orden, { campo: 'fecha', sentido: 'desc' });
        assert.deepEqual(lista.filas.map((f) => f.id), entera.filas.map((f) => f.id));
      }
      // Un RUT con puntos o la k en minúscula es el mismo; un tipo con ceros a la izquierda, también.
      const rut = entera.filtros.opciones.contraparte[0].valor;
      const conPuntos = rut.replace(/^(\d{2})(\d{3})(\d{3})/, '$1.$2.$3').toLowerCase();
      assert.deepEqual(consultas.listar('ventas', { contraparte: conPuntos }).filtros.activos, { contraparte: rut });
      assert.deepEqual(consultas.listar('ventas', { tipo: '033' }).filtros.activos, { tipo: '33' });
      // Un libro que no existe no es una lista.
      for (const libro of ['otro', '__proto__', 'constructor', '', null]) assert.equal(consultas.listar(libro, {}), null, String(libro));
    });
  });

  test(`${nombre}: clientes, proveedores y productos: paginados, con su pie`, async () => {
    await conSemilla(SEMILLAS[2], ({ consultas, leer }) => {
      for (const [libro, documentos, lado] of [['clientes', 'ventas', 'receptor'], ['proveedores', 'compras', 'emisor']]) {
        const { primera, filas } = todasLasPaginas(consultas, libro);
        assert.deepEqual(filas.map((f) => f.rut).sort(), leer(libro).map((c) => c.rut).sort());
        // El filtro por estado: sin pedirlo no hay activos, y sus opciones cuentan a todas.
        assert.deepEqual(primera.filtros.activos, {});
        assert.equal(primera.filtros.opciones.estado.reduce((s, o) => s + o.cuantos, 0), filas.length);
        for (const o of primera.filtros.opciones.estado) {
          const filtrada = consultas.listar(libro, { estado: o.valor, por_pagina: 500 });
          assert.equal(filtrada.total, o.cuantos, o.valor);
          assert.deepEqual(filtrada.filtros.activos, { estado: o.valor });
        }
        assert.deepEqual(consultas.listar(libro, { estado: 'otro' }).filtros.activos, {});
        assert.equal(primera.pie.monto, filas.reduce((s, f) => s + f.monto, 0));
        // Todo en pesos y de tipos que suman: el monto es el monto_total del respaldo.
        for (const f of filas) assert.equal(f.monto, leer(libro).find((c) => c.rut === f.rut).monto_total);
        assert.equal(primera.pie.monto, leer(documentos).reduce((s, d) => s + (NOTAS.includes(d.tipo_dte) ? -1 : 1) * d.totales.total, 0));
        assert.ok(filas.every((f) => typeof f[lado] === 'undefined'));
      }
      const { primera, filas } = todasLasPaginas(consultas, 'productos');
      assert.deepEqual(filas.map((p) => p.codigo).sort(), leer('productos').map((p) => p.codigo).sort());
      assert.equal(primera.pie.monto, filas.reduce((s, p) => s + p.monto, 0));
    });
  });

  test(`${nombre}: fichas y documentos, y lo que no está es null`, async () => {
    await conSemilla(SEMILLAS[3], ({ consultas, leer }) => {
      for (const [cual, libro, lado] of [['clientes', 'ventas', 'receptor'], ['proveedores', 'compras', 'emisor']]) {
        for (const c of leer(cual)) {
          const ficha = consultas.ficha(cual, c.rut);
          const suyos = leer(libro).filter((d) => d[lado].rut === c.rut);
          assert.equal(ficha.contraparte.rut, c.rut);
          assert.equal(ficha.cifras.documentos, suyos.length);
          assert.equal(ficha.cifras.monto, c.monto_total);
          assert.equal(ficha.documentos.total, suyos.length);
          assert.equal(ficha.porMes.length, 12);
          assert.equal(ficha.periodo.hasta, suyos.map((d) => d.fecha_emision.slice(0, 7)).sort().at(-1));
          // Sus documentos, de todas las páginas, son los suyos.
          const ids = [];
          for (let pagina = 1; pagina <= ficha.documentos.paginas; pagina++) ids.push(...consultas.ficha(cual, c.rut, { pagina }).documentos.filas.map((d) => d.id));
          assert.deepEqual(ids.sort(), suyos.map((d) => d.id).sort());
          assert.ok(ficha.productos.length > 0);
        }
        // De la otra lista, inventado o con forma de ruta: no está.
        const delOtro = leer(cual === 'clientes' ? 'proveedores' : 'clientes')[0].rut;
        for (const clave of [delOtro, '99999999-9', '../store.mjs', '%2F', '..', '', '__proto__', 'constructor', null, 7]) assert.equal(consultas.ficha(cual, clave), null, `${cual} ${clave}`);
      }
      for (const p of leer('productos')) {
        const ficha = consultas.ficha('productos', p.codigo);
        assert.equal(ficha.producto.codigo, p.codigo);
        assert.ok(ficha.precios.length > 0);
        assert.ok(ficha.movimientos.total > 0);
        assert.ok(ficha.movimientos.filas.length <= 50);
        assert.equal(ficha.clientes.reduce((s, c) => s + c.monto, 0), ficha.cifras.monto);
      }
      for (const clave of ['NO-EXISTE', '../x', '__proto__', '']) assert.equal(consultas.ficha('productos', clave), null);
      assert.equal(consultas.ficha('otra', 'x'), null);
      assert.equal(consultas.ficha('__proto__', 'x'), null);

      for (const [libro, items] of [['ventas', leer('ventas')], ['compras', leer('compras')]]) {
        for (const d of items) {
          const doc = consultas.documento(libro, d.id);
          assert.equal(doc.documento.id, d.id);
          assert.equal(doc.refiereA.length, d.referencias.length);
          for (const r of doc.refiereA) if (r.existe) assert.ok(consultas.documento(libro, r.id).referidoPor.some((x) => x.id === d.id));
        }
        for (const id of ['11111111-1_33_0', '../../etc/passwd', '__proto__', '', null]) assert.equal(consultas.documento(libro, id), null, String(id));
      }
      // Un documento de compras no está en ventas.
      assert.equal(consultas.documento('ventas', leer('compras')[0].id), null);
      assert.equal(consultas.documento('otro', leer('ventas')[0].id), null);
    });
  });

  test(`${nombre}: el resumen dice su período, y el año elegido lo cambia`, async () => {
    await conSemilla(SEMILLAS[4], ({ consultas }) => {
      const resumen = consultas.resumen();
      assert.equal(resumen.porMes.length, 12);
      assert.equal(resumen.periodo.hasta, resumen.porMes.at(-1).mes);
      assert.deepEqual(resumen.periodo.anios, [2025, 2026]);
      const de2025 = consultas.resumen({ anio: '2025' });
      assert.equal(de2025.periodo.anio, 2025);
      assert.deepEqual([de2025.porMes[0].mes, de2025.porMes.at(-1).mes], ['2025-01', '2025-12']);
      assert.equal(consultas.resumen({ anio: '1990' }).periodo.anio, null);
      assert.deepEqual(resumen.conteos, consultas.conteos());
      assert.ok(resumen.mejoresClientes.length > 0 && resumen.masVendidos.length > 0);
    });
  });

  // --- Oleada 2: el CSV, el pie y el buscador -------------------------------------------------------

  test(`${nombre}: todas() trae las mismas filas que las páginas de listar, en el mismo orden`, async () => {
    await conSemilla(SEMILLAS[5], ({ consultas }, r) => {
      for (const libro of ['ventas', 'compras', 'clientes', 'proveedores', 'productos']) {
        const entera = consultas.listar(libro, {});
        for (let vuelta = 0; vuelta < 12; vuelta++) {
          const params = { orden: r.elegir(libro === 'productos' ? ORDENES.productos : libro === 'ventas' || libro === 'compras' ? ORDENES.documentos : ORDENES.clientes), sentido: r.elegir(['asc', 'desc']) };
          for (const [dimension, opciones] of Object.entries(entera.filtros.opciones)) if (r.entre(0, 1) === 1) params[dimension] = r.elegir(opciones).valor;
          const { primera, filas } = todasLasPaginas(consultas, libro, params);
          const todas = consultas.todas(libro, params);
          assert.equal(todas.length, primera.total, `${libro} ${JSON.stringify(params)}`);
          assert.deepEqual(todas.map((f) => f[claveDe(libro)]), filas.map((f) => f[claveDe(libro)]), `${libro} ${JSON.stringify(params)}`);
        }
      }
      for (const libro of ['otro', '__proto__', '', null]) assert.equal(consultas.todas(libro, {}), null, String(libro));
    });
  });

  test(`${nombre}: el pie de ventas y compras cuenta lo filtrado y dice qué no entra en el monto`, async () => {
    await conSemilla(SEMILLAS[0], ({ consultas }, r) => {
      for (const libro of ['ventas', 'compras']) {
        const entera = consultas.listar(libro, {});
        for (let vuelta = 0; vuelta < 10; vuelta++) {
          const params = {};
          for (const dimension of ['tipo', 'contraparte', 'mes']) if (r.entre(0, 1) === 1) params[dimension] = r.elegir(entera.filtros.opciones[dimension]).valor;
          const lista = consultas.listar(libro, params);
          const todas = consultas.todas(libro, params);
          assert.equal(lista.pie.documentos, lista.total);
          assert.equal(lista.pie.fuera, todas.filter((d) => !d.enSuma).length);
          assert.equal(lista.pie.fuera, [...lista.pie.otrasMonedas, ...lista.pie.fueraDeSuma].reduce((s, f) => s + f.documentos, 0));
        }
      }
    });
  });

  test(`${nombre}: buscar encuentra cada contraparte por su razón social y cada documento por su folio`, async () => {
    await conSemilla(SEMILLAS[1], ({ consultas, leer }) => {
      for (const [cual, grupo] of [['clientes', 'clientes'], ['proveedores', 'proveedores']]) {
        for (const c of leer(cual)) {
          const hallado = consultas.buscar(c.razon_social, { tope: 50 }).grupos.find((g) => g.grupo === grupo);
          assert.ok(hallado?.resultados.some((x) => x.href === `/${cual}/${encodeURIComponent(c.rut)}`), `${cual} ${c.razon_social}`);
        }
      }
      const venta = leer('ventas')[0];
      const porFolio = consultas.buscar(String(venta.folio), { tope: 50 }).grupos.find((g) => g.grupo === 'ventas');
      assert.ok(porFolio.resultados.some((x) => x.href === `/ventas/${encodeURIComponent(venta.id)}`));
      // Lo vacío no busca, y el tope corta cada grupo pero no su total.
      assert.deepEqual(consultas.buscar('', {}), { q: '', grupos: [], total: 0 });
      assert.deepEqual(consultas.buscar('   ', {}).grupos, []);
      const amplio = consultas.buscar('a', { tope: 2 });
      for (const g of amplio.grupos) assert.ok(g.resultados.length <= 2 && g.total >= g.resultados.length, g.grupo);
    });
  });

  test(`${nombre}: productos se filtran por tipo, y un tipo que no existe se ignora`, async () => {
    await conSemilla(SEMILLAS[2], ({ consultas, leer }) => {
      const entera = consultas.listar('productos', {});
      assert.equal(entera.filtros.opciones.tipo.reduce((s, o) => s + o.cuantos, 0), entera.total);
      for (const { valor, cuantos } of entera.filtros.opciones.tipo) {
        const filtrada = consultas.listar('productos', { tipo: valor });
        assert.deepEqual(filtrada.filtros.activos, { tipo: valor });
        assert.equal(filtrada.total, cuantos);
        assert.equal(cuantos, leer('productos').filter((p) => p.tipo === valor).length);
      }
      for (const tipo of ['otro', '', '__proto__']) assert.deepEqual(consultas.listar('productos', { tipo }).filtros.activos, {}, tipo);
    });
  });
}
