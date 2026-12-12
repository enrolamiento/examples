# Mini ERP

Un software ficticio, «Andes ERP», que trae a una empresa con el
[widget de Portabilidad](https://developers.enrolamiento.cl/docs/portabilidad/) y termina con sus datos
adentro: productos, clientes, proveedores, ventas y compras, cada documento con su XML y su PDF.

Muestra la integración completa, de punta a punta:

1. su servidor crea la sesión con su APIKey;
2. la página monta el widget con la marca de su software;
3. Enrolamiento avisa con un webhook firmado que la certificación terminó y que el respaldo está listo;
4. su servidor descarga el respaldo y lo importa.

En una prueba el camino es el mismo que en producción. Solo cambia de dónde sale el aviso: en la prueba lo
manda la línea de comandos del SDK, o Enrolamiento por un túnel ([Aviso real de prueba](#aviso-real-de-prueba)),
y en producción, Enrolamiento.

## Probarlo en su máquina

Necesita Node 22.12 o más nuevo, y su usuario y su APIKey del portal de clientes (**Mi cuenta › API**). Es una
sesión de prueba: no hace falta contratar nada.

Todos los comandos se corren desde la carpeta `node/`.

```bash
git clone https://github.com/enrolamiento/examples.git
cd examples/node
npm install
cp .env.example .env    # ENROLAMIENTO_USUARIO, ENROLAMIENTO_APIKEY y ENROLAMIENTO_WEBHOOK_SECRETO
npm run mini-erp        # http://localhost:3000
```

Para `ENROLAMIENTO_WEBHOOK_SECRETO`, genere uno al azar:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

En la prueba sirve cualquier texto, porque el aviso lo firma el CLI con ese mismo secreto, el que verifica el
ERP. Pero uno de menos de 8 caracteres aparece tal cual en la salida de «Simular el aviso». Para recibir el aviso
de Enrolamiento, es el secreto de su suscripción de prueba ([Aviso real de prueba](#aviso-real-de-prueba)).

1. Abra `http://localhost:3000`. El ERP está vacío: «Trae tu empresa desde el facturador gratuito». Pulse
   **Traer mi empresa**.
2. Recorra el widget, como en el ejemplo `portability-widget`. Suba cualquier archivo `.pfx` o `.p12` de hasta
   75 KB, escriba cualquier contraseña y acepte el uso del certificado. Confirme los datos de ejemplo. Si el
   widget pide productos o servicios, agregue uno de cada uno con su precio en números. En cerca de un minuto el
   recorrido termina.
3. La página pasa a **Esperando el aviso**. Pulse **Simular el aviso**: debajo aparecen el comando y su salida,
   línea por línea.
4. Cuando el respaldo queda importado, la página vuelve al inicio con la empresa, «Ferretería El Faro SpA»
   (`11111111-1`), y cuántos productos, clientes, proveedores, ventas y compras trajo. Cada lista se abre desde
   ahí. El detalle de una venta o una compra trae el encabezado, las líneas, los totales, el PDF y el XML, con
   botones para descargar los dos.
5. Para repetir la demo, pulse **Borrar los datos**, en «Empezar de nuevo», al pie del inicio.

La sesión de prueba no consulta al SII, no crea una certificación y no descuenta cupos.

### Qué hace «Simular el aviso»

El servidor del ERP corre el CLI del SDK como un proceso aparte:

```text
enrolamiento webhooks enviar certificacion.finalizada --url http://localhost:3000/webhooks/certificacion
```

El CLI firma un aviso `certificacion.finalizada` con `ENROLAMIENTO_WEBHOOK_SECRETO`, con el respaldo en
`listo`, y se lo manda al ERP. Deja el respaldo de ejemplo del paquete para descargar desde un servidor en
`127.0.0.1`, que imita la descarga de la API, y espera hasta 120 segundos a que el ERP lo baje. Del lado del
ERP pasa lo mismo que con un aviso real: verifica la firma, responde, pide la URL firmada con su usuario y su
APIKey, baja el archivo y lo importa.

- **Existe solo en modo prueba.** En modo real, la ruta `POST /simular` responde 404.
- **No recibe nada del navegador.** Los argumentos son siempre los mismos y el comando corre sin shell, de a uno:
  una segunda pulsación mientras corre no lanza otro.
- **La página no ve direcciones ni el secreto.** La salida llega con `[dirección]` en lugar de cada URL y
  `[secreto]` en lugar del secreto, si tiene 8 caracteres o más. Uno más corto no se cambia: con un secreto
  `a`, cada «a» de la salida sería `[secreto]`.
- Si el comando no termina en 150 segundos, el servidor lo corta y la página lo dice.

El mismo comando se puede correr a mano, en otra terminal:

```bash
npm run mini-erp:aviso
```

Es un script de `package.json` con el comando completo, `node --env-file=.env node_modules/enrolamiento/dist/cli.js
webhooks enviar certificacion.finalizada --url http://localhost:3000/webhooks/certificacion`: lee el secreto del
mismo `.env` que el ERP. El secreto no va en una opción del comando, porque quedaría en el historial de la
consola. El script apunta al puerto 3000. Si usted cambió `PUERTO`, la página muestra el comando con el suyo.

El respaldo de ejemplo es de «Ferretería El Faro SpA», un RUT sintético, con 20 ventas y 10 compras, su XML y su
PDF, en el formato del respaldo real. Los documentos no tienen firma ni validez tributaria.

El ERP importa un aviso solo si antes se creó una sesión, es decir, si ya pulsó **Traer mi empresa** y no borró
los datos desde entonces, y si el RUT del aviso es el de la sesión. Otro aviso se responde con 200 y se ignora.

### Probar el aviso `respaldo.finalizado`

El CLI firma siempre con `ENROLAMIENTO_WEBHOOK_SECRETO`. Para probar la segunda ruta, defina
`ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO` con el mismo valor, reinicie el ERP, recorra el widget y corra:

```bash
node --env-file=.env node_modules/enrolamiento/dist/cli.js webhooks enviar respaldo.finalizado --url http://localhost:3000/webhooks/respaldo
```

## Aviso real de prueba

«Simular el aviso» prueba el ERP sin salir de su máquina. El paso siguiente es recibir el aviso que manda
Enrolamiento. Una sesión de prueba con un RUT sintético, como la del ERP (`11111111-1`), avisa al terminar su
recorrido a las suscripciones **de prueba** de su cuenta. El aviso tiene la misma firma y el mismo cuerpo que uno
real, con `"prueba": true` como segunda clave:

```json
{"evento":"certificacion.finalizada","prueba":true,"id":"…","fecha":"…","rut":"11111111-1","resolucion":{…},"respaldo":{"estado":"listo","url":"https://api.enrolamiento.cl/v1/respaldos/<id>/descargar",…,"bytes":221994,"catalogo":"normalizado",…}}
```

`respaldo.url` es de la API real. El ERP pide la URL firmada con su usuario y su APIKey, baja el respaldo de
ejemplo de ese RUT y lo importa, igual que con uno real. Sigue en modo prueba: no cambie `MINI_ERP_MODO` ni defina
`MINI_ERP_RUT`. La sesión de prueba no descuenta cupos.

`respaldo.bytes` es el tamaño del `.zip` de ejemplo. La guía lo define como entero o `null`: si llega en `null`, el
ERP toma el tamaño del `Content-Length` del archivo, con el mismo [tope](#el-tope-de-tamaño).

1. Abra un túnel `https` hacia el puerto del ERP, con uno de estos comandos (cambie 3000 por su `PUERTO`, si lo
   cambió):

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ngrok http 3000
   ```

   `ngrok` pide antes, una sola vez, `ngrok config add-authtoken <token>`, con el token de su cuenta de ngrok. El
   comando muestra la dirección `https` del túnel.

   El túnel publica todo el ERP, y no hace falta un proxy que filtre rutas: desde afuera, el ERP atiende solo
   `POST /webhooks/…` y responde 403 a todo lo demás. Vea [Por el túnel llegan solo los avisos](#por-el-túnel-llegan-solo-los-avisos).
2. En el portal de clientes, **Mi cuenta › Webhooks**, en el grupo **De prueba**, registre
   `https://<su túnel>/webhooks/certificacion` para `certificacion.finalizada` y guarde. Copie el secreto de esa
   suscripción a `ENROLAMIENTO_WEBHOOK_SECRETO` y reinicie el ERP. La dirección sigue las reglas de una real:
   `https` pública, en el puerto 443.
3. Pulse **Traer mi empresa** y recorra el widget. No pulse **Simular el aviso**. Uno o dos minutos después de
   terminar el recorrido, Enrolamiento manda el aviso por el túnel, y la página pasa de **Esperando el aviso** al
   inicio con la empresa.

- **Un aviso de prueba nunca va a una suscripción real**, ni uno real a una de prueba.
- **El CLI sigue sirviendo.** Firma con `ENROLAMIENTO_WEBHOOK_SECRETO`, que ahora es el de la suscripción de
  prueba: «Simular el aviso» y `npm run mini-erp:aviso` funcionan igual.
- **No hace falta suscribir `respaldo.finalizado`.** El ERP pide siempre el escenario `camino_feliz`, y el
  respaldo llega listo en `certificacion.finalizada`.
- **Con el escenario `respaldo_en_curso`, el respaldo llega en otro aviso, por otra ruta.** `certificacion.finalizada`
  llega a `/webhooks/certificacion` con el respaldo `en_proceso`, y unos dos minutos después llega
  `respaldo.finalizado`, `listo`. Ese segundo aviso es otra suscripción, con su propio secreto: en el grupo
  **De prueba**, registre `https://<su túnel>/webhooks/respaldo` para `respaldo.finalizado`, copie su secreto a
  `ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO` y reinicie el ERP. Sin esa variable, `/webhooks/respaldo` responde 404.
- **«Probar ahora», en Portabilidad › Instalación del portal, usa el mismo RUT, `11111111-1`, y empieza su guion
  de cero.** Si lo usa mientras el ERP espera el aviso, puede pisar el recorrido del ERP, y sus avisos llegan
  también al ERP, que los importa porque son del mismo RUT. No use los dos a la vez. Si pasó, pulse **Borrar los
  datos** y recorra el widget de nuevo.
- **Si el túnel no estaba arriba**, Enrolamiento reintenta la entrega: el último intento sale unas 32,6 horas después
  del primero. Los avisos de prueba tienen un tope aproximado de 60 por cuenta y hora, con los reintentos.
- **En su sistema, mire `prueba`.** Un aviso con `"prueba": true` viene de una sesión de prueba: no active nada
  real con él. Un aviso real no trae el campo. El ERP de ejemplo no lo mira: en modo prueba todo es de prueba.

## Su marca

El ERP y el widget llevan la marca del `.env`, sin tocar código. Sirve para ver su propia marca y para una
demo de venta.

| Variable | Qué es | Por omisión |
|---|---|---|
| `MINI_ERP_NOMBRE` | El nombre del software, hasta 60 caracteres. Uno más largo se corta | `Andes ERP` |
| `MINI_ERP_COLOR` | El color principal, como `#RRGGBB`. Otro valor se ignora | `#1D4ED8` |

Escriba el color entre comillas, `MINI_ERP_COLOR="#0F766E"`: sin ellas, `node --env-file` lee el `#` como el
comienzo de un comentario y el color queda vacío. El texto sobre el color es blanco o negro, el que más
contrasta.

El ejemplo le pasa al widget solo las claves básicas de `appearance`, `nombre` y `variables.colorPrimary`
([`public/journey.js`](public/journey.js)).

El logo se publica en el portal de clientes, en **Portabilidad › Apariencia del widget**. El widget no lo toma de
`appearance`.

## Por qué hay dos rutas de aviso

En **Mi cuenta › Webhooks**, cada evento es una suscripción aparte, con su dirección y su propio
secreto de firma. Por eso el ERP tiene una ruta por evento, y cada una verifica con el secreto de su suscripción:

| Ruta | Evento | Secreto |
|---|---|---|
| `POST /webhooks/certificacion` | `certificacion.finalizada` | `ENROLAMIENTO_WEBHOOK_SECRETO` |
| `POST /webhooks/respaldo` | `respaldo.finalizado` | `ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO`, opcional |

`certificacion.finalizada` llega siempre, con el bloque `respaldo`. El ERP decide por `respaldo.estado`:

| `respaldo` | Qué hace el ERP |
|---|---|
| `listo` | Descarga e importa |
| `en_proceso` | Muestra «El respaldo sigue armándose» y espera el aviso `respaldo.finalizado` |
| `fallido` | Muestra el código del motivo, sin importar |
| `vencido` | Muestra que el respaldo venció, sin importar |
| `null` | Muestra que la certificación terminó sin respaldo: la cuenta no lo tiene contratado o la empresa no es MiPyme |

`respaldo.finalizado` trae el mismo bloque, cuando el respaldo termina después de la certificación. Para
recibirlo, el ERP necesita `ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO`. Sin esa variable, su ruta responde 404, y
con `en_proceso` el ERP le recuerda que la defina.

Las dos rutas importan con la misma función. Un respaldo que llega por las dos se importa una vez.

## Qué hace el receptor, y por qué

| Paso | Por qué |
|---|---|
| Verifica con `webhooks.verificar` del SDK, sobre el cuerpo crudo y con el secreto de esa ruta | La firma cubre los bytes exactos. Una firma mala recibe 400 |
| Sin el secreto de `certificacion.finalizada`, responde 503 y dice qué variable falta | Así el ERP arranca igual y el motivo queda a la vista |
| Responde 200 enseguida y descarga después | La API espera 10 segundos, y el respaldo tarda más |
| Ignora un aviso ya visto, por su `id` | Un aviso puede llegar más de una vez |
| Con un respaldo importado o importándose, ignora todo aviso que no sea otro respaldo `listo`, de otro `id` | Una entrega se reintenta hasta unas 32,6 horas después de creada: un aviso viejo o desordenado no pisa lo importado, y el mismo respaldo no se importa dos veces |
| Ignora el aviso de otro RUT, o si no se creó una sesión | El RUT es el de la sesión, nunca el que trae el aviso |
| Responde 200 a un evento que no conoce, y lo ignora | La API puede agregar eventos. También ignora el de **Enviar prueba** |
| Pide `respaldo.url` con `?formato=json` y `Authorization: Basic`, y baja la URL firmada con otro GET, sin `Authorization` | El almacenamiento rechaza un pedido con las dos firmas |
| Pide la URL firmada a mano, con `fetch` | Solo porque en modo prueba el CLI sirve la descarga en `127.0.0.1`, y no en la API. En su sistema, use `enrolamiento.respaldos.descargar({ id })` del SDK, con el `id` de `respaldo.url` (`/v1/respaldos/{id}/descargar`): manda `?formato=json`, habla solo con su `urlBase`, reintenta y deja `X-Codigo-Error` en `ErrorDeApi.codigo`. Devuelve `{ url, vence }`, y el archivo se baja de esa `url` igual que acá |
| No sigue redirecciones | Un cliente HTTP que las sigue puede reenviar su credencial a otro host |
| Manda su usuario y su APIKey solo a la API configurada, por `https`. En modo prueba, también a `localhost` y `127.0.0.1` | La URL del aviso no decide a quién se le entregan las credenciales |
| Compara el archivo con `respaldo.bytes` y corta lo que pase de ese tamaño. Si `bytes` llega en `null`, toma el tamaño del `Content-Length` del archivo; sin `Content-Length`, lee hasta el tope y corta ahí | Un archivo de otro tamaño no es el respaldo del aviso. La guía define `bytes` como entero o `null` |
| Abre el `.zip` y acepta solo la forma de un respaldo (abajo) | El `.zip` llega por la red: ningún nombre de adentro se usa como ruta en el disco |
| Reemplaza lo importado todo o nada | Un `.zip` dañado o rechazado deja intactos los datos que ya había |

El importador ([`import.mjs`](import.mjs)) acepta una sola carpeta raíz, `mipyme-backup-<RUT>/`, con el RUT de la
sesión. Adentro, solo los JSON del respaldo y las carpetas `emitidos/` y `recibidos/`, con documentos
`<RUT>_<TIPO>_<FOLIO>.xml` o `.pdf`. Los cinco JSON de siempre traen la `empresa` de la sesión. `faltantes.json`
va solo si hubo documentos que no se pudieron bajar, y no trae `empresa`: trae `schema_version` y una lista
`items` que no viene vacía. Rechaza `..`, las rutas absolutas, las barras invertidas, las entradas
repetidas y las compresiones que un respaldo no usa. También topa las entradas (50.000) y lo descomprimido
(200 MB). Los archivos en el disco toman el nombre del `id` de cada documento, ya validado.

### El tope de tamaño

El ERP descarga e importa respaldos de hasta 50 MB (`TOPE_DE_BYTES`, en [`import.mjs`](import.mjs)). Uno más
grande se rechaza antes de descargarlo, con el mensaje `El respaldo pesa … bytes: este ejemplo importa hasta
52428800.` El tamaño sale de `respaldo.bytes` o, si llega en `null`, del `Content-Length` del archivo. Sin ninguno
de los dos, el ERP lee hasta el tope y, si el archivo lo pasa, corta la descarga con `El respaldo pasa el tope de
52428800 bytes.`

El respaldo de ejemplo pesa unos 220 KB. El de una empresa con varios años de documentos puede pesar cientos de
MB. Este ejemplo lo lee entero en memoria. **Antes de llevarlo a producción, ajuste el tope** y procese el
archivo por partes, desde el disco.

## Modo real

Con `MINI_ERP_MODO=real` el código es el mismo. Cambia esto:

- la sesión es real, de la empresa de `MINI_ERP_RUT`: se pide con `prueba: false` y sin escenario. Consulta al
  SII, crea la certificación y descuenta cupos;
- los avisos se procesan solo si son de `MINI_ERP_RUT`. Sin un `MINI_ERP_RUT` válido, el ERP arranca igual, pero
  el recorrido no monta el widget y dice qué falta;
- «Simular el aviso» no existe: `POST /simular` responde 404;
- el ERP manda su usuario y su APIKey solo a la API configurada, por `https`. Un aviso con una URL de
  `localhost`, como el del CLI, se rechaza.

Para recibir un aviso de verdad hace falta:

- el respaldo activo en **Mi plan**;
- sesiones reales habilitadas para su cuenta: complete **Portabilidad › Pasar a producción**, en el portal;
- una dirección `https` pública que llegue al puerto del ERP, por ejemplo un túnel. Regístrela en **Mi cuenta ›
  Webhooks**, en el grupo **Reales**, para `certificacion.finalizada`, con su secreto en `ENROLAMIENTO_WEBHOOK_SECRETO`. Si
  quiere, regístrela también para `respaldo.finalizado`, con su secreto en `ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO`;
- el RUT de una empresa real en `MINI_ERP_RUT`, con guion y dígito verificador.

Los comandos del túnel son los de [Aviso real de prueba](#aviso-real-de-prueba).

### Por el túnel llegan solo los avisos

Las rutas del ERP no piden inicio de sesión. Si llegaran desde afuera, cualquiera crearía sesiones con su APIKey
(en modo real, `POST /sesion` entrega un `client_secret` real), vería las listas, los XML y los PDF de la empresa,
o borraría los datos. Por eso el ERP responde 403 a todo pedido que no sea `POST /webhooks/…` y no llegue con el
`Host` del propio ERP, `localhost:<PUERTO>` o `127.0.0.1:<PUERTO>`. Un túnel manda el `Host` de su dirección
pública, así que por él solo pasan los avisos, y no hace falta un proxy que filtre rutas. La misma guarda lo
protege de una página que hace DNS rebinding contra su máquina. Los avisos se aceptan con cualquier `Host`,
porque se verifican por su firma.

No le pida al túnel que cambie el `Host` por `localhost` (`--http-host-header` en `cloudflared`, `--host-header`
en `ngrok`): con eso, todo lo que llega por el túnel parecería abierto en su máquina, y la guarda dejaría de
servir.

## Modo alojado

`npm run mini-erp:alojado` arranca [`hosted.mjs`](hosted.mjs): este mismo ERP, para muchos clientes a la vez. Es el
que corre en «Portabilidad en vivo», la prueba de la Portabilidad con empresas reales que se abre desde el portal
de Enrolamiento. **Para integrar no lo necesita**: su sistema ya sabe quién es el usuario y cuál es su empresa.

Lo que resuelve, y nada más:

| Qué | Cómo |
|---|---|
| Quién es el cliente | Entra desde el portal con un pase de un solo uso, en `/entrar#pase=…`. El ERP lo cambia por una llave de la prueba y deja una sesión en una cookie `HttpOnly`, `Secure`, `SameSite=Lax` |
| Cuál es la empresa | La elige en `/empresas`. Cada empresa de cada cliente tiene su propio ERP y su carpeta de datos |
| A quién le llega un aviso | A `POST /webhooks/enrolamiento/<id del cliente>`, firmado con el secreto de ese cliente |

Crear la sesión del widget, recibir el aviso, descargar el respaldo e importarlo es el mismo código que en su
máquina: [`app.mjs`](app.mjs), [`notices.mjs`](notices.mjs) e [`import.mjs`](import.mjs). Una prueba falla si el
modo alojado suma su propia copia. La única diferencia es la credencial: con la llave de la prueba, la sesión y
la descarga van con la cabecera `X-Enrolamiento-Trial` en vez de su usuario y su APIKey.

Necesita `MINI_ERP_ORIGEN`, el origen público del ERP (`https://su-dominio`), y escucha en `MINI_ERP_ESCUCHA`
(por omisión `127.0.0.1`: delante va un proxy con TLS). No usa `ENROLAMIENTO_USUARIO`, `ENROLAMIENTO_APIKEY`,
`MINI_ERP_MODO`, `MINI_ERP_RUT` ni los secretos de aviso del `.env`. En `MINI_ERP_DATOS` queda, por cliente, su
llave y su secreto de avisos: cuide esa carpeta como cuida una credencial.

Lo que todavía no hace: usar la marca de cada cliente (todos ven la de `MINI_ERP_NOMBRE` y `MINI_ERP_COLOR`) y
borrar los datos de un cliente cuando termina su prueba.

## Variables

Además de las de [`node/README.md`](../README.md#configuración):

| Variable | Qué es | Por omisión |
|---|---|---|
| `ENROLAMIENTO_WEBHOOK_SECRETO` | El secreto de la suscripción a `certificacion.finalizada`. Con «Simular el aviso», cualquier texto; con el [aviso real de prueba](#aviso-real-de-prueba), el de la suscripción de prueba | Ninguno: sin él, el ERP arranca y el aviso dice qué falta |
| `ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO` | El secreto de la suscripción a `respaldo.finalizado` | Ninguno: la ruta `/webhooks/respaldo` responde 404 |
| `MINI_ERP_NOMBRE`, `MINI_ERP_COLOR` | La marca. Vea [Su marca](#su-marca) | `Andes ERP`, `#1D4ED8` |
| `MINI_ERP_MODO` | `prueba` o `real`. Cualquier otro valor es `prueba` | `prueba` |
| `MINI_ERP_RUT` | Solo en modo real: el RUT de la empresa, como `12345678-5`. Se revisa el dígito verificador. En modo prueba se ignora | Ninguno. En modo prueba, la empresa es `11111111-1`, la del respaldo de ejemplo |
| `PUERTO` | El puerto del ERP | `3000` |
| `MINI_ERP_DATOS` | La carpeta donde se guarda lo importado | `mini-erp/datos/`, en `.gitignore` |
| `ENROLAMIENTO_WIDGET` | Opcional: otro origen del script del widget | `https://widget.enrolamiento.cl` |
| `ENROLAMIENTO_URL` | Opcional: otra dirección de la API | `https://api.enrolamiento.cl` |

## Los archivos, y cuáles copiar

| Archivo | Qué hace | ¿Lo copia a su sistema? |
|---|---|---|
| [`notices.mjs`](notices.mjs) | Verifica el aviso, decide por el estado del respaldo, descarga | Sí. Es el centro de la integración |
| [`import.mjs`](import.mjs) | Abre y valida el `.zip`, y guarda su contenido | Sí, con su almacenamiento y su tope |
| [`public/journey.js`](public/journey.js) | Monta el widget con la marca, renueva la sesión vencida y espera el aviso | La parte del widget, sí |
| [`app.mjs`](app.mjs) | Reparte las rutas y pone las cabeceras. Crea la sesión en `POST /sesion` | La creación de la sesión y las cabeceras, adaptadas a su servidor |
| [`server.mjs`](server.mjs) | Arranca el servidor en su máquina: lee el `.env` y arma el ERP de su empresa | No: su servidor ya arranca |
| [`config.mjs`](config.mjs) | Lee el entorno: modo, marca, secretos, puerto y carpeta de datos | No: use su configuración |
| [`store.mjs`](store.mjs) | El almacén de archivos en `datos/` | No: en su sistema, su base de datos |
| [`simulate.mjs`](simulate.mjs) | Corre el CLI para «Simular el aviso» | No: en producción el aviso lo manda Enrolamiento |
| [`views.mjs`](views.mjs), [`public/app.css`](public/app.css) | Las pantallas del ERP ficticio | No |
| [`hosted.mjs`](hosted.mjs), [`trial.mjs`](trial.mjs), [`hosted-views.mjs`](hosted-views.mjs), [`public/entrar.js`](public/entrar.js) | El [modo alojado](#modo-alojado) | No |
| `*.test.mjs` | Las pruebas, junto a cada archivo | Como guía para las suyas |

Las páginas traen la política de seguridad `default-src 'self'; script-src 'self' <widget>; frame-src 'self'
<widget>; object-src 'none'`, sin scripts ni estilos en línea. El XML se muestra siempre escapado y nunca se
parsea. El PDF se sirve desde el mismo origen con `Content-Type: application/pdf` y `X-Content-Type-Options:
nosniff`.

Las pruebas corren en su máquina, sin salir a la red: una API falsa, y el CLI contra el ERP con un secreto de
prueba. Una imita el aviso de prueba de Enrolamiento, con `respaldo.url` en `https://api.enrolamiento.cl`: el
`fetch` de esa prueba lleva la API y el almacenamiento `https` a la API falsa.

```bash
npm test                                  # todos los ejemplos
node --test 'mini-erp/**/*.test.mjs'      # solo el Mini ERP
```

La prueba `Importa_cada_respaldo_sintetico` importa el respaldo de ejemplo de cada RUT sintético. Esos `.zip` no
vienen en el paquete de npm: están en el repositorio del SDK. Sin `ENROLAMIENTO_RESPALDOS`, la prueba se salta:

```bash
ENROLAMIENTO_RESPALDOS=<repositorio del SDK>/assets/respaldos-de-ejemplo node --test mini-erp/import.test.mjs
```

## Qué no es

- **No es un ERP.** No emite documentos, no edita datos y no tiene usuarios.
- **Las rutas no piden inicio de sesión.** En su sistema, crear una sesión y borrar datos exigen la sesión de su
  usuario.
- **La empresa sale del `.env`.** En modo prueba es la del respaldo de ejemplo; en modo real, `MINI_ERP_RUT`. En
  su sistema sale de lo que ya sabe del usuario, nunca del navegador.
- **Guarda una sola empresa.** Importar de nuevo reemplaza lo anterior.
- **Recuerda los avisos vistos en memoria.** Se olvidan al reiniciar. En su sistema, guárdelos en su base de datos.
- **No se expone a la red.** Escucha solo en `127.0.0.1` y, salvo los avisos (`POST /webhooks/…`), responde solo
  a pedidos con el `Host` del propio ERP. El aviso de Enrolamiento, de prueba o real, llega por el túnel.

## Si algo falla

| Qué ve | Causa | Qué hacer |
|---|---|---|
| `No se pudo crear la sesión. Faltan las credenciales en el servidor…` | Falta `ENROLAMIENTO_USUARIO` o `ENROLAMIENTO_APIKEY` | Complete el `.env` y reinicie el ERP |
| `No se pudo crear la sesión. La API rechazó las credenciales…` | La API no aceptó su usuario o su APIKey (401) | Escriba el usuario como lo muestra el portal. Si generó una APIKey nueva, la anterior dejó de servir. Reinicie el ERP |
| `No se pudo crear la sesión. La API respondió PORTABILIDAD_NO_HABILITADA…` | La Portabilidad no está habilitada para su cuenta (403). La consola dice `La Portabilidad no está habilitada para su cuenta…` | Escriba a soporte, como dice el mensaje. No lo reintente |
| `No se pudo crear la sesión. La API respondió PRODUCCION_NO_HABILITADA…` | Modo real, y su cuenta todavía no crea sesiones reales (403). La consola dice `Su cuenta todavía no crea sesiones reales. Complete Portabilidad › Pasar a producción…` | Complete **Portabilidad › Pasar a producción** en el portal. Mientras tanto, vuelva a `MINI_ERP_MODO=prueba` y reinicie el ERP |
| `No se pudo crear la sesión. La API respondió …` | La API rechazó el pedido | La consola del servidor trae el código y el mensaje |
| `No cargó el script del widget (enrolamiento.js)…` | El navegador no pudo bajar el script del widget | Revise su conexión, los bloqueadores de contenido y `ENROLAMIENTO_WIDGET`, si la definió |
| `Falta MINI_ERP_RUT en el .env, o no es un RUT válido…` | Modo real sin el RUT de la empresa, o con un dígito verificador que no corresponde | Defina `MINI_ERP_RUT` y reinicie el ERP |
| `El comando terminó con el código 2.` | Falta `ENROLAMIENTO_WEBHOOK_SECRETO`, o el comando está mal escrito | La salida dice cuál. Complete el `.env` y reinicie el ERP |
| El comando espera 120 s y termina con el código 1 | El ERP ignoró el aviso: no se había creado una sesión | Pulse **Traer mi empresa** y recorra el widget antes de mandar el aviso |
| `No está instalado el paquete enrolamiento…` | Falta instalar el SDK | `npm install`, desde `node/` |
| `El respaldo pesa … bytes: este ejemplo importa hasta 52428800.` o `El respaldo pasa el tope de 52428800 bytes.` | El respaldo pasa el tope del ejemplo | Vea [El tope de tamaño](#el-tope-de-tamaño) |
| Con la suscripción de prueba, la página sigue en **Esperando el aviso** más de dos minutos después del recorrido | El aviso no llegó al ERP: el túnel no está arriba, la dirección registrada no termina en `/webhooks/certificacion`, o la suscripción no está en el grupo **De prueba**. Si llegó con otro secreto, la consola dice `Aviso rechazado en /webhooks/certificacion` | Revise el túnel, la dirección y `ENROLAMIENTO_WEBHOOK_SECRETO`, y reinicie el ERP. Enrolamiento reintenta la entrega: el último intento sale unas 32,6 horas después del primero |
| `La url del respaldo no es de la API configurada…` | En modo real llegó un aviso con una URL local, como el del CLI | En modo real, el aviso lo manda Enrolamiento |
| `Abra el ERP en http://localhost:3000.` (403) | El pedido llegó con otro `Host`: por un túnel, o con un nombre que no es `localhost` ni `127.0.0.1` | Abra el ERP en `http://localhost:3000` o `http://127.0.0.1:3000`, con su `PUERTO` si lo cambió. Por el túnel solo llegan los avisos |
| `Solo se borran los datos desde el propio ERP.` o `Solo se crea la sesión desde el propio ERP.` | La página se abrió desde otra dirección | Abra el ERP en `http://localhost:3000` o `http://127.0.0.1:3000`, con su `PUERTO` si lo cambió |
| `EADDRINUSE` al arrancar | Otro programa usa el puerto 3000 | Defina otro en `PUERTO` |

Una versión anterior de la API respondía 404 sin cuerpo en lugar de `PORTABILIDAD_NO_HABILITADA`. El ERP lo muestra
como `No se pudo crear la sesión. El widget no está habilitado para su cuenta.`: tampoco se reintenta.
