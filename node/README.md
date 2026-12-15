# Ejemplos en Node

Seis ejemplos sobre el SDK oficial, [`enrolamiento`](https://www.npmjs.com/package/enrolamiento). Corren con
Node 22.12 o más nuevo.

| Ejemplo | Archivo | Necesita |
|---|---|---|
| Probar sin cuenta, contra el sandbox | [`quickstart/try-sandbox.mjs`](quickstart/try-sandbox.mjs) | Nada |
| Primera llamada: las certificaciones de su cuenta | [`quickstart/check-account.mjs`](quickstart/check-account.mjs) | Su usuario y su APIKey |
| Consultar una certificación | [`quickstart/get-certification.mjs`](quickstart/get-certification.mjs) | Su usuario y su APIKey |
| Recibir webhooks | [`webhook-receiver/server.mjs`](webhook-receiver/server.mjs) | Un secreto de firma |
| Widget de Portabilidad | [`portability-widget/server.mjs`](portability-widget/server.mjs) | Su usuario y su APIKey |
| Mini ERP: la empresa entra por el widget y termina con sus datos | [`mini-erp/`](mini-erp/README.md) | Su usuario, su APIKey y un secreto de prueba |

## Probar sin cuenta

```bash
npm install
node quickstart/try-sandbox.mjs
```

Hace la misma lectura que la primera llamada, contra el sandbox público (`URL_DEL_SANDBOX`, del SDK). El
sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve ninguna cuenta
real: no necesita `.env`. La salida esperada es `El sandbox respondió 200: 3970 certificaciones de ejemplo.`

## Empezar

Todos los comandos se corren desde esta carpeta.

1. `npm install`
2. `cp .env.example .env`, y complete en `.env` las variables de la tabla.
3. `npm run doctor`
4. `node --env-file=.env quickstart/check-account.mjs`

| Variable | Qué es | Dónde se obtiene |
|---|---|---|
| `ENROLAMIENTO_USUARIO` | El RUT de su empresa, con guion y dígito verificador | El mismo con el que entra al portal de clientes |
| `ENROLAMIENTO_APIKEY` | Su «Llave de acceso» | Portal de clientes: **Mi cuenta › API** |
| `ENROLAMIENTO_WEBHOOK_SECRETO` | El secreto de firma de los webhooks | Portal de clientes: **Mi cuenta › Webhooks**. Se muestra una sola vez |

`.env` está en `.gitignore`: no lo suba a un repositorio.

### Comprobar la configuración

`npm run doctor` corre `enrolamiento doctor`, del SDK, con las variables de `.env`. Revisa su versión de
Node, que estén las credenciales, que la API las acepte (con una lectura, sin escribir nada), la hora de su
reloj y la forma del secreto de los webhooks. No imprime ninguna credencial. Termina con `Todo en orden.`
o con cuántas comprobaciones fallaron, y cada línea `FALLA` dice qué revisar. Sin
`ENROLAMIENTO_WEBHOOK_SECRETO` esa comprobación queda `omitida`: hace falta solo para recibir webhooks.

### La primera llamada

```bash
node --env-file=.env quickstart/check-account.mjs
```

Lee cuántas certificaciones tiene su cuenta y en qué estado están. No pide ningún RUT, no cambia nada y
se puede repetir. La salida tiene esta forma:

```text
Certificaciones: 3970
  Completada: 3300
  Creada:     120
  EnProgreso: 410
  Error:      140
```

Una cuenta nueva responde `Su cuenta todavía no tiene certificaciones. La credencial funciona.` Esa
respuesta también es un 200: la integración ya habla con la API.

## Consultar una certificación

El segundo paso: leer la certificación de una empresa por su RUT.

```bash
node --env-file=.env quickstart/get-certification.mjs <RUT de la empresa>
```

El RUT es el de la empresa cliente que usted certifica, no el suyo. Es una lectura: no cambia nada y
se puede repetir.

Con una certificación en curso, la salida tiene esta forma:

```text
RUT:        11111111-1
Estado:     1 (en progreso)
Etapa:      2
Comentario: Set de prueba enviado al SII.
```

Si usted todavía no creó una certificación para ese RUT, la API responde 404 y el ejemplo lo dice.
No es una falla de su integración:

```text
No hay certificación para 11111111-1: No existe una certificación…
```

Qué significa cada valor de `Estado` y `Etapa` está en
[Ciclo de vida de una certificación](https://developers.enrolamiento.cl/docs/ciclo-de-vida/).

## Recibir webhooks

### Probarlo en su máquina

No hace falta publicar nada. Use cualquier secreto de prueba en `ENROLAMIENTO_WEBHOOK_SECRETO`, por
ejemplo el que da este comando:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

En una terminal, arranque el receptor:

```bash
node --env-file=.env webhook-receiver/server.mjs
```

En otra, pruébelo con la línea de comandos del SDK, que lee ese mismo secreto de `.env`:

```bash
npm run webhooks:probar
```

Le envía 15 avisos firmados como los firma Enrolamiento: los que el receptor debe aceptar, uno por
evento y por estado del respaldo, y cuatro que debe rechazar (firmado con otro secreto, con el cuerpo
alterado, con una fecha vencida y sin firma). Termina con `15 de 15 casos respondieron como se
esperaba.`, y el receptor imprime una línea por cada aviso válido.

El mismo comando prueba un receptor escrito en cualquier lenguaje: `npx enrolamiento webhooks probar
--url http://localhost:8080/su-ruta`, con `ENROLAMIENTO_WEBHOOK_SECRETO` en el entorno.

### Recibir avisos reales

Enrolamiento entrega solo a direcciones `https` públicas, en el puerto 443 y con un certificado
válido.

1. Publique el receptor detrás de su proxy o de un túnel `https`.
2. En el portal de clientes, **Mi cuenta › Webhooks**, en el grupo **Reales**, escriba esa dirección en el
   evento que quiere recibir y marque **Activa**.
3. Guarde y copie el secreto de firma a `ENROLAMIENTO_WEBHOOK_SECRETO`. Reinicie el receptor.
4. Pulse **Enviar prueba**.

Los eventos, sus campos y los reintentos están en la guía de
[Webhooks](https://developers.enrolamiento.cl/docs/webhooks/).

### Qué hace el receptor, y por qué

| Paso | Por qué |
|---|---|
| Lee el cuerpo crudo y se lo pasa a `webhooks.verificar` | La firma cubre los bytes exactos: un cuerpo reescrito ya no coincide |
| Rechaza un aviso de hace más de 5 minutos (lo hace `verificar`) | Protege contra la repetición de un aviso capturado |
| Compara la firma en tiempo constante (lo hace `verificar`) | Una comparación común filtra información por el tiempo que tarda |
| Responde 204 antes de procesar | Pasados 10 segundos sin respuesta, la entrega cuenta como fallida y se reintenta |
| Ignora un aviso ya visto, por su `id` | Un aviso puede llegar más de una vez, con el mismo `id` |
| Deja una rama `default` al leer `evento` | La API puede agregar eventos que esta versión no conoce |

El receptor guarda los avisos vistos en memoria. En su sistema, guárdelos en su base de datos.

[`webhook-receiver/receiver.test.mjs`](webhook-receiver/receiver.test.mjs) arranca el receptor y le envía avisos
bien y mal firmados. Corre en su máquina, sin salir a la red:

```bash
npm test
```

## Si algo falla

| Qué ve | Causa | Qué hacer |
|---|---|---|
| `Cannot find package 'enrolamiento'` | Falta instalar el SDK | `npm install`, desde esta carpeta |
| `npm run doctor` termina con `comprobación falló` o `comprobaciones fallaron` | Cada línea `FALLA` dice qué falló | Corrija lo que dice esa línea y repita `npm run doctor` hasta ver `Todo en orden.` |
| `Faltan las credenciales de la API` | `.env` no se cargó o está incompleto | Corra el comando desde esta carpeta, con `--env-file=.env` |
| `node: .env: not found` o `No se pudo leer el archivo de entorno.` | No existe `.env` | `cp .env.example .env` |
| `node: bad option: --env-file=.env` | Node anterior a 20.6 | Instale Node 22.12 o más nuevo |
| `401: revise ENROLAMIENTO_USUARIO…` | La API no aceptó la credencial | Escriba el usuario como lo muestra el portal (con guion, y `K` mayúscula si corresponde). Si generó una APIKey nueva, la anterior dejó de servir |
| `No hay certificación para…` | No hay una certificación para ese RUT | Es la respuesta esperada para un RUT que todavía no certificó |
| `409: se alcanzó el límite de llamadas` | Más de 120 llamadas por minuto | Espere al menos 60 segundos antes de reintentar |
| El receptor responde 401 | La firma no coincide | Revise que el secreto sea el del portal, que el reloj del servidor esté en hora y que su proxy no modifique el cuerpo |

## Llevarlo a su sistema

Instale el SDK en su proyecto con `npm install enrolamiento`. Trae lo que toda integración necesita: la
credencial, los errores con su código, los reintentos y la verificación de webhooks. Su
[README](https://github.com/enrolamiento/enrolamiento-node#readme) lo explica entero.

- **Decida por el código de error, no por el status.** Los rechazos de negocio llegan como HTTP 500
  ([Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/)).
- **Fije `ambiente` al crear el cliente**: `new Enrolamiento({ ambiente: Ambiente.Homologacion })`. La API corre
  en producción si `ambiente` falta o no se reconoce; el SDK no envía una operación que lo recibe sin él
  ([Ambientes](https://developers.enrolamiento.cl/docs/ambientes/)).
- **No ponga la APIKey en código que corra en el navegador.**

## Widget de Portabilidad

El recorrido con el que una empresa deja el facturador gratuito del SII y pasa a su sistema, dentro
de una página suya. El ejemplo hace las dos mitades de la integración:

| Archivo | Dónde corre | Qué hace |
|---|---|---|
| [`server.mjs`](portability-widget/server.mjs) | Su servidor | Crea la sesión con su APIKey y entrega solo el `client_secret` |
| [`index.html`](portability-widget/index.html) | El navegador | El contenedor y el script del widget |
| [`page.js`](portability-widget/page.js) | El navegador | Monta el widget y anota los eventos que recibe |

```bash
node --env-file=.env portability-widget/server.mjs
```

Abra `http://localhost:3000`. Aparece el widget pidiendo el certificado digital: suba cualquier
archivo `.pfx` o `.p12` de hasta 75 KB, escriba cualquier contraseña y acepte el uso del certificado.
En una sesión de prueba el contenido no se valida ni se guarda. Confirme los datos de ejemplo. Si el
widget pide productos o servicios, agregue uno de cada uno con su precio en números. Desde ahí, en cerca
de un minuto el recorrido llega a la pantalla de cierre, y debajo quedan los eventos: `ready`, varios
`step_change` y `completed`.

- **Es una sesión de prueba.** No consulta al SII, no crea una certificación y no descuenta cupos.
  No hace falta contratar nada: alcanza con una cuenta.
- **El selector cambia el escenario** y «Reiniciar» empieza el guion de cero. Los cinco están en la
  [guía](https://developers.enrolamiento.cl/docs/portabilidad/#probar).
- **Desde `localhost` no hay que registrar el origen.** En cualquier otro dominio, regístrelo antes
  en el portal de clientes, **Portabilidad › Instalación**.
- **Una sesión de prueba avisa solo a las suscripciones de prueba.** Con un RUT sintético, como el de este
  ejemplo, uno o dos minutos después de terminar el recorrido manda sus avisos a las suscripciones del grupo
  **De prueba** (**Mi cuenta › Webhooks**), con `"prueba": true` en el cuerpo. Sin una suscripción de prueba no manda nada. Para probar su
  receptor en su máquina, use `npm run webhooks:probar`. Para ver el camino completo, con el aviso, la descarga
  del respaldo y la importación, pruebe el [Mini ERP](#mini-erp).

Si la página dice que no pudo crear la sesión, la consola del servidor trae el motivo:

| Motivo | Qué significa |
|---|---|
| `PORTABILIDAD_NO_HABILITADA` | La Portabilidad no está habilitada para su cuenta (403). Escriba a soporte, como dice el mensaje. No lo reintente |
| `PRODUCCION_NO_HABILITADA` | Se pidió una sesión real y su cuenta todavía no crea sesiones reales (403). Se habilita en **Portabilidad › Pasar a producción**. Este ejemplo pide siempre una de prueba |
| `FUNCION_NO_CONTRATADA` | Se pidió una sesión real sin el respaldo activo. Este ejemplo pide siempre una de prueba |
| `DATOS_INVALIDOS` | Un campo del pedido no es válido; el mensaje dice cuál |

Una versión anterior de la API respondía 404 sin cuerpo en lugar de `PORTABILIDAD_NO_HABILITADA`. El ejemplo lo
muestra como `WIDGET_NO_HABILITADO`.

Lo que este ejemplo simplifica, y que su sistema tiene que hacer:

- La ruta `/sesion` no pide que el usuario haya iniciado sesión. La suya, sí.
- El RUT es fijo. El suyo sale de lo que su sistema ya sabe del usuario, nunca del navegador.
- Nada se activa al recibir `completed`: la confirmación es el webhook `certificacion.finalizada`,
  que llega una vez por cada certificación de la empresa.
- Un `error` no es el fin del recorrido: también llega por un rechazo que la empresa corrige en el
  mismo widget, como en el escenario `certificado_no_administrador`.

La explicación de cada paso está en
[Widget de Portabilidad](https://developers.enrolamiento.cl/docs/portabilidad/), y cada método,
evento y opción, en la [referencia del widget](https://developers.enrolamiento.cl/docs/widget/).

## Mini ERP

Un software ficticio, «Andes ERP», con la integración completa de Portabilidad: la empresa entra por el
widget con la marca del software y termina dentro del ERP con sus productos, clientes, proveedores, ventas y
compras, cada documento con su XML y su PDF.

```bash
npm run mini-erp
```

Abra `http://localhost:3000`, pulse **Traer mi empresa** y recorra el widget. Al terminar, **Simular el aviso**
corre `webhooks enviar` del SDK: un aviso firmado con el respaldo de ejemplo listo para descargar. El ERP lo
verifica, descarga el respaldo y lo importa, como lo haría con uno real. Después muestra la empresa: un tablero
con sus cifras, las listas con filtros y exportación a CSV, la ficha de cada cliente, proveedor y producto, cada
documento con sus referencias, y un buscador.

Con una suscripción de prueba y un túnel `https` (`cloudflared tunnel --url http://localhost:3000` o
`ngrok http 3000`), el aviso lo manda Enrolamiento uno o dos minutos después de terminar el recorrido, firmado
como uno real y con `"prueba": true`. `ngrok` pide antes, una sola vez, `ngrok config add-authtoken <token>`,
con el token de su cuenta de ngrok. Por el túnel, el ERP atiende solo `POST /webhooks/…` y responde 403 a lo
demás, sin un proxy propio. El ERP sigue en modo prueba y descarga el respaldo de ejemplo desde la API real.
Los pasos están en [Aviso real de prueba](mini-erp/README.md#aviso-real-de-prueba).

Cómo cambiar la marca, qué archivos copiar a su sistema (la integración, no las pantallas) y qué exige el modo
real están en [`mini-erp/README.md`](mini-erp/README.md).
