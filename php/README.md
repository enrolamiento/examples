# Ejemplos en PHP

Tres ejemplos sobre el SDK oficial, [`enrolamiento/enrolamiento`](https://packagist.org/packages/enrolamiento/enrolamiento).
Corren con PHP 8.1 o más nuevo, con las extensiones `curl` y `json`, y necesitan [Composer](https://getcomposer.org).

| Ejemplo | Archivo | Necesita |
|---|---|---|
| Probar sin cuenta, contra el sandbox | [`quickstart/try-sandbox.php`](quickstart/try-sandbox.php) | Nada |
| Primera llamada: las certificaciones de su cuenta | [`quickstart/check-account.php`](quickstart/check-account.php) | Su usuario y su APIKey |
| Recibir webhooks | [`webhook-receiver/index.php`](webhook-receiver/index.php) | Un secreto de firma |

Todos los comandos se corren desde esta carpeta. La primera vez, `composer install` baja el SDK de Packagist, en la
versión que fija `composer.lock`.

## Probar sin cuenta

```bash
composer install
php quickstart/try-sandbox.php
```

Hace la misma lectura que la primera llamada, contra el sandbox público (`ClienteEnrolamiento::URL_DEL_SANDBOX`, del
SDK). El sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve ninguna cuenta
real: no necesita variables de entorno. La salida esperada es
`El sandbox respondió 200: 3970 certificaciones de ejemplo.`

## Empezar

Los ejemplos leen su configuración de variables de entorno:

| Variable | Qué es | Dónde se obtiene |
|---|---|---|
| `ENROLAMIENTO_USUARIO` | El RUT de su empresa, con guion y dígito verificador | El mismo con el que entra al portal de clientes |
| `ENROLAMIENTO_APIKEY` | Su «Llave de acceso» | Portal de clientes: **Mi cuenta › API** |
| `ENROLAMIENTO_WEBHOOK_SECRETO` | El secreto de firma de los webhooks | Portal de clientes: **Mi cuenta › Webhooks**. Se muestra una sola vez |

Defínalas en la terminal donde corre el ejemplo. En bash:

```bash
export ENROLAMIENTO_USUARIO='<su RUT, con guion>'
export ENROLAMIENTO_APIKEY='<su APIKey>'
```

En PowerShell:

```powershell
$env:ENROLAMIENTO_USUARIO = '<su RUT, con guion>'
$env:ENROLAMIENTO_APIKEY = '<su APIKey>'
```

Valen solo para esa terminal. No escriba la APIKey en el código ni la suba a un repositorio.

### La primera llamada

```bash
php quickstart/check-account.php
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

## Recibir webhooks

### Probarlo en su máquina

No hace falta publicar nada. Use cualquier secreto de prueba en `ENROLAMIENTO_WEBHOOK_SECRETO`, por
ejemplo el que da PHP. En bash:

```bash
export ENROLAMIENTO_WEBHOOK_SECRETO=$(php -r "echo bin2hex(random_bytes(32)), PHP_EOL;")
```

En PowerShell:

```powershell
$env:ENROLAMIENTO_WEBHOOK_SECRETO = php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
```

En esa terminal, arranque el receptor con el servidor que trae PHP. Escucha en el puerto 3000; para otro, cámbielo en
el comando:

```bash
php -d display_errors=0 -d log_errors=1 -S 127.0.0.1:3000 webhook-receiver/index.php
```

`index.php` atiende todos los pedidos, en cualquier ruta, y no sirve ningún otro archivo de la carpeta.
`display_errors=0` deja las advertencias de PHP fuera de la respuesta (sin `php.ini`, un cuerpo de más de 8 MB recibiría
un 200 con la advertencia y la ruta del servidor); `log_errors=1` las manda a la terminal.

Si tiene Node, pruébelo desde otra terminal con la línea de comandos del SDK de Node, con el mismo secreto en
`ENROLAMIENTO_WEBHOOK_SECRETO`:

```bash
npx enrolamiento webhooks probar --url http://127.0.0.1:3000/
```

Le envía 15 avisos firmados como los firma Enrolamiento: los que el receptor debe aceptar, uno por
evento y por estado del respaldo, y cuatro que debe rechazar (firmado con otro secreto, con el cuerpo
alterado, con una fecha vencida y sin firma). Termina con `15 de 15 casos respondieron como se
esperaba.`, y el receptor imprime una línea por cada aviso válido, con la hora delante, entre las que `php -S`
imprime por cada conexión.

Sin Node, las pruebas del receptor le envían avisos bien y mal firmados con `Webhooks::firmar()`, del SDK
(vea [Pruebas](#pruebas)).

### Recibir avisos reales

Enrolamiento entrega solo a direcciones `https` públicas, en el puerto 443 y con un certificado
válido.

1. Publique el receptor detrás de su proxy o de un túnel `https`. `php -S` es un servidor de desarrollo: en
   producción, sirva `index.php` con PHP-FPM o con el servidor que ya usa. PHP-FPM, con `clear_env = yes` (su valor
   por omisión), no pasa las variables de entorno: defina el secreto en el pool, con
   `env[ENROLAMIENTO_WEBHOOK_SECRETO]`, o con `fastcgi_param` en nginx; si no, cada aviso recibe un 500.
2. En el portal de clientes, **Mi cuenta › Webhooks**, en el grupo **Reales**, escriba esa dirección en el
   evento que quiere recibir y marque **Activa**.
3. Guarde y copie el secreto de firma a `ENROLAMIENTO_WEBHOOK_SECRETO`. Reinicie el receptor.
4. Pulse **Enviar prueba**.

Los eventos, sus campos y los reintentos están en la guía de
[Webhooks](https://developers.enrolamiento.cl/docs/webhooks/).

### Qué hace el receptor, y por qué

| Paso | Por qué |
|---|---|
| Lee el cuerpo crudo de `php://input` y se lo pasa a `Webhooks::verificar()` | La firma cubre los bytes exactos: un cuerpo reescrito ya no coincide |
| Rechaza un aviso de hace más de 5 minutos (lo hace `verificar`) | Protege contra la repetición de un aviso capturado |
| Compara la firma en tiempo constante (lo hace `verificar`) | Una comparación común filtra información por el tiempo que tarda |
| Responde 204 antes de procesar | Pasados 10 segundos sin respuesta, la entrega cuenta como fallida y se reintenta |
| Ignora un aviso ya visto, por su `id` | Un aviso puede llegar más de una vez, con el mismo `id` |
| Deja una rama `default` al leer `evento` | La API puede agregar eventos que esta versión no conoce |

Para responder antes de procesar, el receptor llama a `ignore_user_abort(true)` (si no, PHP corta el script cuando se
cierra la conexión) y después a `fastcgi_finish_request()` con PHP-FPM, o a `flush()` con `php -S`. Si su
procesamiento tarda, mándelo a una cola.

PHP arranca cada pedido desde cero, así que los avisos vistos no pueden quedar en memoria: el receptor los anota como
archivos vacíos en una carpeta `enrolamiento-avisos-vistos-…` de la carpeta temporal del sistema, propia de esta copia
del receptor. La carpeta crece en un archivo por aviso y nadie la limpia. En su sistema, guárdelos en una tabla de su
base de datos, con un índice único, y borre los viejos con una tarea periódica.

## Pruebas

[`tests/`](tests) corre los dos quickstarts contra una API falsa, un cliente PSR-18
([`php-http/mock-client`](https://packagist.org/packages/php-http/mock-client)) que llega al SDK por la opción
`clienteHttp`, y le envía al receptor avisos bien y mal firmados con `Webhooks::firmar()`: primero a sus funciones y
después a `php -S`, en `127.0.0.1`, y a `php-cgi` si está instalado. No sale a internet:

```bash
composer test
```

## Si algo falla

| Qué ve | Causa | Qué hacer |
|---|---|---|
| `php: command not found`, o `Your Composer dependencies require a PHP version ">= 8.1.0"` | Falta PHP, o es anterior al 8.1 | Instale PHP 8.1 o más nuevo |
| `composer: command not found` | Falta Composer | Instálelo como dice [getcomposer.org](https://getcomposer.org/download/) |
| `requires ext-curl * -> it is missing from your system` | La extensión `curl` no está activa | Actívela en su `php.ini` (en Windows, quite el `;` de `extension=curl`) |
| `ErrorDeConexion: … no se pudo verificar el certificado TLS de la API` | PHP no tiene un paquete de certificados de CA (pasa en Windows) | Configure `curl.cainfo` y `openssl.cafile` en su `php.ini`, como explica el [README del SDK](https://github.com/enrolamiento/enrolamiento-php#compatibilidad) |
| `Faltan las credenciales de la API` | Las variables no están definidas en esta terminal | Defínalas como en [Empezar](#empezar), en la misma terminal donde corre el ejemplo |
| `401: revise ENROLAMIENTO_USUARIO…` | La API no aceptó la credencial | Escriba el usuario como lo muestra el portal (con guion, y `K` mayúscula si corresponde). Si generó una APIKey nueva, la anterior dejó de servir |
| `409: se alcanzó el límite de llamadas` | Más de 120 llamadas por minuto | Espere al menos 60 segundos antes de reintentar |
| `429: el sandbox está ocupado` | El sandbox es compartido y admite 5 llamadas por segundo | Espere unos segundos y vuelva a intentarlo |
| El receptor responde 500 y registra `Falta ENROLAMIENTO_WEBHOOK_SECRETO` | PHP no encontró el secreto | Con `php -S`, defínalo en la terminal donde arranca el receptor y vuelva a arrancarlo. Con PHP-FPM, vea [Recibir avisos reales](#recibir-avisos-reales) |
| `Failed to listen on 127.0.0.1:3000 (reason: Address already in use)` | Otro programa usa el puerto 3000 | Arranque el receptor con otro puerto en el comando |
| El receptor responde 401 | La firma no coincide | Revise que el secreto sea el del portal, que el reloj del servidor esté en hora y que su proxy no modifique el cuerpo |

## Llevarlo a su sistema

Instale el SDK en su proyecto con `composer require enrolamiento/enrolamiento`. Trae lo que toda integración
necesita: la credencial, los errores con su código, los reintentos y la verificación de webhooks. Su
[README](https://github.com/enrolamiento/enrolamiento-php#readme) lo explica entero, con Laravel y Symfony.

- **Decida por el código de error, no por el status.** Los rechazos de negocio llegan como HTTP 500
  ([Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/)).
- **Fije `ambiente` al crear el cliente**, como entero: `new ClienteEnrolamiento(['ambiente' => 0])`. La API corre
  en producción si `ambiente` falta o no se reconoce; el SDK no envía una operación que lo recibe sin él, y rechaza
  el texto `'0'` que devuelven `getenv()` y `env()` ([Ambientes](https://developers.enrolamiento.cl/docs/ambientes/)).
- **Cree un solo `ClienteEnrolamiento` por proceso y reutilícelo**: mantiene abierta la conexión entre pedidos.
- **Corra las operaciones de CAF fuera del request web**, en una cola o un cron: hablan con el SII y pueden tardar
  más que el tiempo de espera de nginx o de PHP-FPM.
- **No ponga la APIKey en código que corra en el navegador.**
