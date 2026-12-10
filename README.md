# Ejemplos de la API de Enrolamiento

Código listo para clonar y correr contra la [API de Enrolamiento](https://developers.enrolamiento.cl):
la certificación SII para emisores de DTE.

| Ejemplo | Qué muestra | Código |
|---|---|---|
| Probar sin cuenta | La primera llamada contra el sandbox público, sin credenciales | [`node/quickstart`](node/quickstart/try-sandbox.mjs) |
| Primera llamada | Autenticarse y leer las certificaciones de su cuenta, sin ningún RUT | [`node/quickstart`](node/quickstart/check-account.mjs) |
| Consultar una certificación | Leer la certificación de una empresa por su RUT, y leer un error | [`node/quickstart`](node/quickstart/get-certification.mjs) |
| Recibir webhooks | Verificar la firma, deduplicar y responder a tiempo | [`node/webhook-receiver`](node/webhook-receiver/server.mjs) |
| Widget de Portabilidad | Crear la sesión en el servidor y montar el widget en una página propia | [`node/portability-widget`](node/portability-widget/server.mjs) |
| Mini ERP | De punta a punta: el widget con su marca, el aviso firmado, la descarga del respaldo y la empresa con sus datos | [`node/mini-erp`](node/mini-erp/README.md) |
| Probar sin cuenta, en .NET | La primera llamada contra el sandbox público, sin credenciales | [`dotnet/quickstart/TrySandbox`](dotnet/quickstart/TrySandbox/Program.cs) |
| Primera llamada, en .NET | Autenticarse y leer las certificaciones de su cuenta, sin ningún RUT | [`dotnet/quickstart/CheckAccount`](dotnet/quickstart/CheckAccount/Program.cs) |
| Recibir webhooks, en .NET | Verificar la firma, deduplicar y responder a tiempo, con ASP.NET Core | [`dotnet/webhook-receiver`](dotnet/webhook-receiver/Program.cs) |
| Probar sin cuenta, en PHP | La primera llamada contra el sandbox público, sin credenciales | [`php/quickstart`](php/quickstart/try-sandbox.php) |
| Primera llamada, en PHP | Autenticarse y leer las certificaciones de su cuenta, sin ningún RUT | [`php/quickstart`](php/quickstart/check-account.php) |
| Recibir webhooks, en PHP | Verificar la firma, deduplicar y responder a tiempo, en PHP sin framework | [`php/webhook-receiver`](php/webhook-receiver/index.php) |
| Probar sin cuenta, en Python | La primera llamada contra el sandbox público, sin credenciales | [`python/quickstart`](python/quickstart/try_sandbox.py) |
| Primera llamada, en Python | Autenticarse y leer las certificaciones de su cuenta, sin ningún RUT | [`python/quickstart`](python/quickstart/check_account.py) |
| Recibir webhooks, en Python | Verificar la firma, deduplicar y responder a tiempo, con `http.server` de la biblioteca estándar | [`python/webhook-receiver`](python/webhook-receiver/server.py) |
| curl | La primera llamada, una certificación, los CAF de una empresa y la firma de un webhook, desde la terminal y sin instalar un SDK | [`curl`](curl/README.md) |
| Postman | Todas las operaciones de la API en una colección, con un entorno de homologación y uno del sandbox | [`postman`](postman/README.md) |

## Qué necesita

- **Node 22.12 o más nuevo.** Los ejemplos usan el SDK oficial,
  [`enrolamiento`](https://www.npmjs.com/package/enrolamiento). El Mini ERP suma
  [`fflate`](https://www.npmjs.com/package/fflate), para abrir el `.zip` del respaldo.
- **O el SDK de .NET 8 o más nuevo**, para los ejemplos de [`dotnet/`](dotnet/README.md). Usan el SDK oficial
  para .NET, [`Enrolamiento`](https://www.nuget.org/packages/Enrolamiento).
- **O PHP 8.1 o más nuevo, con Composer**, para los ejemplos de [`php/`](php/README.md). Usan el SDK oficial para
  PHP, [`enrolamiento/enrolamiento`](https://packagist.org/packages/enrolamiento/enrolamiento).
- **O Python 3.11 o más nuevo, con [uv](https://docs.astral.sh/uv/) o `pip`**, para los ejemplos de
  [`python/`](python/README.md). Usan el SDK oficial para Python, [`enrolamiento`](https://pypi.org/project/enrolamiento/).
- **Una cuenta de Enrolamiento**, para el ejemplo que llama a la API: su usuario y su APIKey están en
  el portal de clientes, **Mi cuenta › API**. Si todavía no tiene cuenta, créela en
  [www.enrolamiento.cl](https://www.enrolamiento.cl).

El receptor de webhooks se puede probar sin cuenta, en su máquina. Los ejemplos de [`curl/`](curl/README.md)
no usan Node: necesitan bash, curl, openssl y jq.

## Empezar

```bash
git clone https://github.com/enrolamiento/examples.git
cd examples/node
```

¿Todavía no tiene cuenta? `npm install` y `node quickstart/try-sandbox.mjs` hacen la primera llamada
contra el sandbox público, sin credenciales. Con su cuenta:

1. `npm install`
2. `cp .env.example .env`, y complete en `.env` su usuario y su APIKey.
3. `npm run doctor`: comprueba su versión de Node, que la API acepte sus credenciales y la hora de
   su reloj, sin escribir nada.
4. `node --env-file=.env quickstart/check-account.mjs`: la primera respuesta 200, con el total de
   certificaciones de su cuenta y cuántas hay en cada estado. No pide ningún RUT.

Después, consulte una certificación por su RUT:
`node --env-file=.env quickstart/get-certification.mjs <RUT de la empresa>`. El RUT es el de la
empresa cliente que usted certifica, no el suyo. La salida esperada, la configuración de cada
ejemplo y qué hacer si algo falla están en [`node/README.md`](node/README.md).

¿Usa .NET? Desde `examples/dotnet`, `dotnet run --project quickstart/TrySandbox` hace la primera llamada contra
el sandbox, sin credenciales. Con su cuenta, defina `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY` en el entorno
y corra `dotnet run --project quickstart/CheckAccount`. Los pasos, en bash y en PowerShell, están en
[`dotnet/README.md`](dotnet/README.md).

¿Usa PHP? Desde `examples/php`, `composer install` y `php quickstart/try-sandbox.php` hacen la primera llamada contra
el sandbox, sin credenciales. Con su cuenta, defina `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY` en el entorno y
corra `php quickstart/check-account.php`. Los pasos, en bash y en PowerShell, están en
[`php/README.md`](php/README.md).

¿Usa Python? Desde `examples/python`, `uv run quickstart/try_sandbox.py` hace la primera llamada contra el sandbox, sin
credenciales. Con su cuenta, defina `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY` en el entorno y corra
`uv run quickstart/check_account.py`. Los pasos, en bash y en PowerShell, y cómo correrlos con `pip` en vez de uv,
están en [`python/README.md`](python/README.md).

## Documentación

| | |
|---|---|
| [Quickstart](https://developers.enrolamiento.cl/docs/quickstart/) | De las credenciales a la primera respuesta |
| [Referencia](https://developers.enrolamiento.cl/docs/referencia/) | Cada operación, con sus parámetros, respuestas y errores |
| [Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/) | Cómo leer un error y cuándo es seguro reintentar |
| [Webhooks](https://developers.enrolamiento.cl/docs/webhooks/) | Los eventos, la firma y los reintentos |
| [Widget de Portabilidad](https://developers.enrolamiento.cl/docs/portabilidad/) | De la sesión al widget andando, y qué pasa cuando la empresa vuelve otro día |
| [Changelog](https://developers.enrolamiento.cl/docs/changelog/) | Qué cambió en cada versión de la API |
| [SDK de Node](https://github.com/enrolamiento/enrolamiento-node#readme) | El paquete que usan estos ejemplos: errores, reintentos, `ambiente` y webhooks |
| [SDK de .NET](https://github.com/enrolamiento/enrolamiento-dotnet#readme) | El paquete que usan los ejemplos de `dotnet/`: errores, reintentos, `Ambiente` y webhooks, en .NET 8 y .NET Framework |
| [SDK de PHP](https://github.com/enrolamiento/enrolamiento-php#readme) | El paquete que usan los ejemplos de `php/`: errores, reintentos, `ambiente` y webhooks, en PHP 8.1 o más nuevo, con Laravel y Symfony |
| [SDK de Python](https://github.com/enrolamiento/enrolamiento-python#readme) | El paquete que usan los ejemplos de `python/`: errores, reintentos, `ambiente` y webhooks, en Python 3.11 o más nuevo, con Django, Flask y FastAPI |

## Compatibilidad

Los ejemplos de Node usan la versión 0.8 del SDK; los de .NET, la 0.3 de `Enrolamiento`; los de PHP, la 0.2 de
`enrolamiento/enrolamiento`, y los de Python, la 0.1 de `enrolamiento`: los cuatro SDK hablan con la versión 1 de la
API (`/v1/…`). Un cambio incompatible de la API sube su versión mayor y se anuncia en el
[changelog](https://developers.enrolamiento.cl/docs/changelog/).

## Soporte

- **Dudas de integración, o un ejemplo que no funciona:** en las
  [Discussions](https://github.com/orgs/enrolamiento/discussions) de la organización.
- **Un error del SDK:** abra un issue en el repositorio del SDK, el de
  [Node](https://github.com/enrolamiento/enrolamiento-node/issues/new/choose), el de
  [.NET](https://github.com/enrolamiento/enrolamiento-dotnet/issues/new/choose), el de
  [PHP](https://github.com/enrolamiento/enrolamiento-php/issues/new/choose) o el de
  [Python](https://github.com/enrolamiento/enrolamiento-python/issues/new/choose).
- **Algo de su cuenta** (credenciales, cobros, una certificación o una empresa en particular): escriba a
  soporte@enrolamiento.cl.
- **Una vulnerabilidad:** repórtela en privado, como dice la
  [política de seguridad](https://github.com/enrolamiento/.github/blob/main/SECURITY.md).

Las discusiones son públicas: no pegue su APIKey, certificados ni RUT de clientes.

## Licencia

[MIT](LICENSE).
