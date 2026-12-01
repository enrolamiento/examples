# Ejemplos con curl

Las mismas llamadas que los ejemplos de Node, desde la terminal y sin instalar un SDK. Cada script
muestra el pedido completo: cómo se autentica, qué ruta llama y cómo se lee un error.

## Qué necesita

- **bash**, **curl 7.76 o más nuevo**, **openssl** y **jq**.
- **Una cuenta de Enrolamiento**: su usuario y su APIKey están en el portal de clientes,
  **Mi cuenta › API**. `verify-webhook.sh` no la necesita: solo el secreto de una suscripción.

## Empezar

```bash
git clone https://github.com/enrolamiento/examples.git
cd examples/curl
cp .env.example .env    # y complete su usuario y su APIKey
bash check-account.sh
```

`.env` no se sube a git. Los scripts lo leen línea por línea, sin ejecutarlo, y solo completan lo que
no esté ya definido en el entorno: `ENROLAMIENTO_APIKEY=… bash check-account.sh` manda sobre el
archivo. Ningún script imprime la APIKey ni la cabecera `Authorization`.

## Los ejemplos

| Script | Qué hace |
|---|---|
| `check-account.sh` | La primera llamada: cuántas certificaciones tiene su cuenta y en qué estado. No pide ningún RUT. |
| `get-certification.sh <RUT>` | La certificación de una empresa por su RUT (el de la empresa que usted certifica, no el suyo). |
| `list-caf.sh <RUT> <tipo>` | Los CAF que el SII autorizó a la empresa para un tipo de documento (33, 39, 61…). |
| `verify-webhook.sh <cuerpo> <fecha> <firma>` | Verifica la firma de un aviso con openssl. |

Los tres primeros escriben la respuesta JSON en stdout. Salen con **0** si la API respondió 200,
con **1** ante un error de la API o de red, y con **2** si falta un dato o una variable: en ese
caso no se envió nada. Ante un error escriben en stderr el status, `X-Codigo-Error` y
`X-Reintentable`:

```text
HTTP 500
X-Codigo-Error: SII_ERROR_CXN
X-Reintentable: si
Respuesta: SII_ERROR_CXN:Error de comunicacion con el SII, intente nuevamente.
```

Decida por `X-Codigo-Error`, nunca por el status: los rechazos de negocio llegan como HTTP 500.
Qué significa cada código y cuándo conviene reintentar está en
[Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/).

### `list-caf.sh` y el ambiente

`list-caf.sh` exige `AMBIENTE`: **0** es homologación (certificación) y **1** es producción. La API,
si falta, opera en producción; por eso el script no supone nada y sale con 2. `.env.example` trae
`AMBIENTE=0`.

```bash
AMBIENTE=0 bash list-caf.sh 1-9 33
```

Con el RUT `1-9` la API no consulta al SII y responde un CAF de ejemplo. Para una empresa real, la
API pide el certificado digital: defina `ENROLAMIENTO_CERTIFICADO` (la ruta al `.pfx`) y
`ENROLAMIENTO_CERTIFICADO_CLAVE`. El script lo envía en el cuerpo, desde un archivo temporal, sin
pasarlo por la línea de comandos.

### `verify-webhook.sh`

```bash
ENROLAMIENTO_WEBHOOK_SECRETO=… bash verify-webhook.sh cuerpo.json \
  '2026-11-30T09:00:00-03:00' 'sha256=34e90f19…'
```

El primer argumento es un archivo con el cuerpo **exacto** que llegó; los otros dos, los valores de
las cabeceras `X-Enrolamiento-Fecha` y `X-Enrolamiento-Firma`. Si la firma es válida escribe el
evento y sale con 0; si no, sale con 1. Rechaza también una fecha a más de 5 minutos de su reloj
(cámbielo con `ENROLAMIENTO_TOLERANCIA_MS`) y un cuerpo que no sea un evento.

Sirve para probar y para entender la firma, **no para producción**: bash no compara en tiempo
constante, y openssl recibe el secreto como argumento. En su servidor, use el SDK
([`verificar`](https://github.com/enrolamiento/enrolamiento-node#readme)) o el
[receptor de webhooks de Node](../node/webhook-receiver/server.mjs).

## Otra dirección: el sandbox y un mock

| Variable | Efecto |
|---|---|
| `ENROLAMIENTO_SANDBOX=1` | Llama a `https://sandbox.enrolamiento.cl`, para probar sin cuenta. **El sandbox abre pronto**: hasta entonces, no responde. |
| `ENROLAMIENTO_URL` | Cualquier otra dirección; manda sobre `ENROLAMIENTO_SANDBOX`. Tiene que ser `https://`, salvo hacia `localhost`. |

Por omisión, los scripts llaman a `https://api.enrolamiento.cl`.

## Las pruebas

```bash
bash curl/test/run.sh    # desde la raíz del repositorio
```

Levantan [Prism](https://github.com/stoplightio/prism) con `contract/openapi.json`, el contrato de la
API, y corren cada script contra ese mock: no llaman a la API real ni necesitan una cuenta. Hacen
falta además Node (para `npx`) y python3. Con `ENROLAMIENTO_VECTORES` apuntando a la carpeta
`vectors/` de `enrolamiento/sdk-conformance` (etiqueta `vectors-v1`), `verify-webhook.sh` pasa
también todos los casos de `webhooks.json`. Para eso las pruebas fijan la hora con
`ENROLAMIENTO_AHORA_MS`: esa variable es solo para pruebas y se lee solo del entorno (en su
`.env`, los scripts la ignoran).

`contract/openapi.json` se actualiza con `node tools/pull-contract.mjs`, que lo baja de
developers.enrolamiento.cl y lo escribe con las claves ordenadas.
