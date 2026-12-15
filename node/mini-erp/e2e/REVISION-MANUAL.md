# Revisión manual del Mini ERP

Los recorridos de esta carpeta prueban el ERP en un navegador, pero hay tres cosas que una máquina no revisa
bien: cómo se oye con un lector de pantalla, cómo se ve con el zoom al 200 % y si todo calza con el widget
publicado y la API de verdad. Esta lista es para hacerlas a mano, una vez por versión que se publica.

Copie la lista en la descripción del PR o de la versión, marque cada punto y anote lo que falló con la pantalla,
el navegador y qué se esperaba.

## Antes de empezar

- [ ] La rama o la etiqueta que se revisa está anotada, con la fecha.
- [ ] `npm test` (desde `node/`) y los recorridos de esta carpeta pasan en esa versión.
- [ ] Para las partes 1 y 2 alcanza el ERP con «Simular el aviso». Para la parte 3 hace falta el `.env` con su
      usuario, su APIKey y su secreto de webhook (vea [Probarlo en su máquina](../README.md#probarlo-en-su-máquina)).
- [ ] El ERP sigue en modo prueba: `MINI_ERP_MODO` sin definir o en `prueba`, y sin `MINI_ERP_RUT`.

## 1. Con un lector de pantalla, de vacío a lleno

Con VoiceOver en Safari (macOS) o con NVDA en Firefox o Chrome (Windows). Anote cuál usó. Haga el recorrido
`de_vacio_a_lleno` solo con el teclado y el lector, sin mirar la pantalla si puede.

- [ ] En el inicio vacío, el primer elemento que se anuncia es «Saltar al contenido», y lleva al contenido.
- [ ] El título de la página se anuncia al llegar, y cambia en cada pantalla.
- [ ] Los encabezados se recorren en orden (un solo nivel 1 por página) y la navegación por encabezados
      alcanza «Cómo funciona».
- [ ] El menú se anuncia como navegación, con sus grupos y la página actual. Con datos, los conteos de cada lista
      se leen como parte del enlace («Ventas, 20»).
- [ ] El buscador del encabezado se anuncia como búsqueda, con su etiqueta.
- [ ] En Traer empresa, mientras carga el widget, se anuncia «Preparando la sesión…» y no los bloques grises.
- [ ] El widget se alcanza con el tabulador y se recorre entero. Lo que falle adentro del widget se anota aparte:
      es del widget, no del ERP.
- [ ] El avance de la copia y la salida de «Simular el aviso» se anuncian sin robar el foco.
- [ ] Al volver al inicio con `/?llego=1`, el cartel «Llegó tu empresa» se lee con los números finales (30
      documentos, 5 clientes, 4 proveedores, 12 productos), una sola vez y sin cifras a medio contar.
- [ ] Al recargar o volver atrás después del cartel, el inicio se lee sin él.
- [ ] «Cerrar» el cartel se anuncia como «Cerrar el aviso de llegada».
- [ ] Las cifras del tablero se leen con su regla y su período.
- [ ] El gráfico de ventas por mes se anuncia como imagen con su descripción, y «Ver los números» abre una tabla
      que se recorre por filas y columnas con sus encabezados.
- [ ] En una lista, cada encabezado de columna dice cómo ordena («ordenar por total, de mayor a menor»), y el
      filtro activo se anuncia como actual.
- [ ] En una fila de lista, el enlace se anuncia con el nombre del documento, la contraparte o el producto, y
      se abre con Enter.
- [ ] En una ficha y en un documento, «Copiar RUT» y «Copiar folio» anuncian «Copiado» con el valor copiado.
- [ ] El XML plegado se anuncia como contraído y se abre con Enter o Espacio.
- [ ] El diálogo del buscador (⌘K o Ctrl+K, y `/`) se anuncia como diálogo; al escribir se anuncia el estado
      de la búsqueda; las flechas recorren los resultados y Enter abre el elegido; Esc lo cierra y el foco vuelve a donde estaba.
- [ ] «Borrar los datos» abre la confirmación como diálogo, con el nombre de la empresa; Cancelar devuelve el
      foco al botón.

## 2. Con el zoom al 200 %

En un navegador de escritorio a 1280 px de ancho, con el zoom del navegador al 200 % (no el de la página del
sistema operativo). Repita con la letra más grande del navegador, si la tiene.

- [ ] Ninguna página se desplaza a lo ancho: solo las tablas, dentro de su caja.
- [ ] El menú pasa al plegable y se abre y se cierra.
- [ ] Ningún texto queda cortado, encimado o tapado: el encabezado, las cifras del tablero, el cartel de
      llegada, los filtros, el pie de las listas, la línea de tiempo del documento y las notas de las fichas.
- [ ] Las cifras grandes del tablero caben en su tarjeta o pasan a la línea siguiente, sin salirse.
- [ ] El foco se ve en todo elemento al tabular, y el elemento enfocado queda a la vista, sin quedar bajo el
      encabezado fijo de una tabla.
- [ ] El diálogo del buscador y el de confirmación caben en la pantalla, y se pueden desplazar si no.
- [ ] El PDF del documento se ve y se puede desplazar.
- [ ] En Traer empresa, el widget se ve entero o se desplaza dentro de su recuadro.

## 3. Contra una sesión de prueba real, con el widget publicado

Con el `.env` completo y sin `ENROLAMIENTO_WIDGET` ni `ENROLAMIENTO_URL`: así el ERP carga el widget publicado
y habla con la API real. La sesión es de prueba: no consulta al SII, no crea una certificación y no descuenta
cupos. No use **Probar ahora** del portal al mismo tiempo: usa el mismo RUT de prueba y su recorrido pisa al del
ERP.

- [ ] `npm run mini-erp` arranca sin avisos de variables que falten.
- [ ] En la consola del navegador no hay errores ni violaciones de la política de seguridad en ninguna
      pantalla, tampoco mientras se monta el widget.
- [ ] **Traer mi empresa** monta el widget publicado con la marca del `.env` (nombre y color).
- [ ] El recorrido del widget termina, y la página pasa a «Esperando el aviso».
- [ ] Con **Simular el aviso**: la salida del comando se ve línea por línea, sin direcciones ni el secreto, y
      termina con «El comando terminó bien».
- [ ] O, con un túnel y la suscripción de prueba (vea
      [Aviso real de prueba](../README.md#aviso-real-de-prueba)): el aviso de Enrolamiento llega solo, en uno o
      dos minutos.
- [ ] El inicio muestra «Ferretería El Faro SpA» (`11111111-1`), ventas por $2.185.049, compras por $3.770.944 e
      IVA débito $336.899 y crédito $573.344, con su período.
- [ ] Los conteos del menú y de «Lo que trajo el respaldo» son 12 productos, 5 clientes, 4 proveedores, 20 ventas
      y 10 compras.
- [ ] Buscar «robles» lleva a Constructora Los Robles SpA; de su ficha, a una factura; de la factura, a la nota de
      crédito que la corrige, y de vuelta.
- [ ] Una lista filtrada y ordenada exporta un CSV que abre en Excel o en LibreOffice con las tildes bien, una
      columna por campo y los montos como números.
- [ ] El PDF de un documento se ve dentro de la página, y «Descargar XML» y «Descargar PDF» bajan el archivo.
- [ ] Nada dice «pagado», «por cobrar» ni «utilidad».
- [ ] **Borrar los datos** pide confirmación, borra y deja el ERP como recién instalado.
- [ ] Lo mismo en un teléfono de verdad (o en el modo de teléfono del navegador, a 390 px): el menú plegable,
      las tablas con su desplazamiento y el widget.

## Lo que falló

| Punto | Navegador y lector | Qué pasó | Qué se esperaba |
|---|---|---|---|
| | | | |
