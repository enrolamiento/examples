# Ejemplos en Python

Tres ejemplos sobre el SDK oficial, [`enrolamiento`](https://pypi.org/project/enrolamiento/). Corren con Python 3.11 o
más nuevo y no suman otras dependencias: el receptor de webhooks usa `http.server`, de la biblioteca estándar. Las
dependencias se instalan con [uv](https://docs.astral.sh/uv/), o con `pip` (vea [Sin uv](#sin-uv)).

| Ejemplo | Archivo | Necesita |
|---|---|---|
| Probar sin cuenta, contra el sandbox | [`quickstart/try_sandbox.py`](quickstart/try_sandbox.py) | Nada |
| Primera llamada: las certificaciones de su cuenta | [`quickstart/check_account.py`](quickstart/check_account.py) | Su usuario y su APIKey |
| Recibir webhooks | [`webhook-receiver/server.py`](webhook-receiver/server.py) | Un secreto de firma |

Todos los comandos se corren desde esta carpeta. La primera vez, `uv run` crea el entorno virtual `.venv` y baja el SDK
de PyPI, en la versión que fija `uv.lock`.

## Probar sin cuenta

```bash
uv run quickstart/try_sandbox.py
```

Hace la misma lectura que la primera llamada, contra el sandbox público (`ClienteEnrolamiento.URL_DEL_SANDBOX`, del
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
uv run quickstart/check_account.py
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

Sale con 0 si la API respondió, con 1 si respondió un error o no respondió, y con 2 si faltan las credenciales (en ese
caso no envía nada).

## Recibir webhooks

### Probarlo en su máquina

No hace falta publicar nada. Use cualquier secreto de prueba en `ENROLAMIENTO_WEBHOOK_SECRETO`, por
ejemplo el que da Python. En bash:

```bash
export ENROLAMIENTO_WEBHOOK_SECRETO=$(python3 -c "import secrets; print(secrets.token_hex(32))")
```

En PowerShell:

```powershell
$env:ENROLAMIENTO_WEBHOOK_SECRETO = python -c "import secrets; print(secrets.token_hex(32))"
```

En esa terminal, arranque el receptor:

```bash
uv run webhook-receiver/server.py
```

Escucha en `127.0.0.1`, en el puerto 3000, y atiende todos los pedidos, en cualquier ruta; no sirve ningún archivo de
la carpeta. Para otro puerto, defina `PUERTO` antes de arrancarlo (`export PUERTO=3001`, o `$env:PUERTO = '3001'` en
PowerShell). Sin el secreto, o con un `PUERTO` que no es un número de 1 a 65535, no arranca y sale con 2. Se detiene
con Ctrl+C.

Si tiene Node, pruébelo desde otra terminal con la línea de comandos del SDK de Node, con el mismo secreto en
`ENROLAMIENTO_WEBHOOK_SECRETO`:

```bash
npx enrolamiento webhooks probar --url http://127.0.0.1:3000/
```

Le envía 15 avisos firmados como los firma Enrolamiento: los que el receptor debe aceptar, uno por
evento y por estado del respaldo, y cuatro que debe rechazar (firmado con otro secreto, con el cuerpo
alterado, con una fecha vencida y sin firma). Termina con `15 de 15 casos respondieron como se
esperaba.`, y el receptor imprime una línea por cada aviso válido.

Sin Node, las pruebas del receptor le envían avisos bien y mal firmados con `webhooks.firmar()`, del SDK
(vea [Pruebas](#pruebas)).

### Recibir avisos reales

Enrolamiento entrega solo a direcciones `https` públicas, en el puerto 443 y con un certificado
válido.

1. Publique el receptor detrás de su proxy o de un túnel `https`, en la misma máquina: escucha solo en `127.0.0.1`.
   `http.server` es un servidor de desarrollo: en producción, lleve `verificar()` y `procesar_una_vez()` a la
   aplicación que ya sirve. El [README del SDK](https://github.com/enrolamiento/enrolamiento-python#webhooks) muestra
   cómo leer el cuerpo crudo en Django, Flask y FastAPI.
2. En el portal de clientes, **Mi cuenta › Webhooks**, en el grupo **Reales**, escriba esa dirección en el
   evento que quiere recibir y marque **Activa**.
3. Guarde y copie el secreto de firma a `ENROLAMIENTO_WEBHOOK_SECRETO`. Reinicie el receptor.
4. Pulse **Enviar prueba**.

Los eventos, sus campos y los reintentos están en la guía de
[Webhooks](https://developers.enrolamiento.cl/docs/webhooks/).

### Qué hace el receptor, y por qué

| Paso | Por qué |
|---|---|
| Lee el cuerpo crudo, como `bytes`, y se lo pasa a `webhooks.verificar()` | La firma cubre los bytes exactos: un cuerpo reescrito ya no coincide |
| Rechaza un aviso de hace más de 5 minutos (lo hace `verificar`) | Protege contra la repetición de un aviso capturado |
| Compara la firma en tiempo constante (lo hace `verificar`) | Una comparación común filtra información por el tiempo que tarda |
| Responde 204 antes de procesar | Pasados 10 segundos sin respuesta, la entrega cuenta como fallida y se reintenta |
| Ignora un aviso ya visto, por su `id` | Un aviso puede llegar más de una vez, con el mismo `id` |
| Deja una rama por omisión (`case otro`) al leer `evento` | La API puede agregar eventos que esta versión no conoce |

`http.server` atiende cada pedido en su propio hilo. El receptor envía el 204 con `Connection: close` y procesa el
aviso después, en el mismo hilo: Enrolamiento ya recibió la respuesta. Si su procesamiento tarda, mándelo a una cola.

Los avisos vistos quedan en un conjunto en memoria, con un candado para que dos entregas a la vez del mismo aviso no
pasen las dos, y se pierden al reiniciar el receptor. En su sistema, guárdelos en una tabla de su base de datos, con un
índice único, y borre los viejos con una tarea periódica.

## Pruebas

[`tests/`](tests) corre los dos quickstarts contra una API falsa, un transporte que llega al SDK por la opción
`transporte`, y `check_account.py` entero contra una API falsa en `127.0.0.1`, con `ENROLAMIENTO_URL`. Al receptor le
envía avisos bien y mal firmados con `webhooks.firmar()`: primero a sus funciones y después al receptor corriendo, en
`127.0.0.1`. No sale a internet:

```bash
uv run pytest
```

## Sin uv

Con `pip`, en un entorno virtual. En bash:

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install enrolamiento==0.1.0 pytest
python quickstart/try_sandbox.py
```

En PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install enrolamiento==0.1.0 pytest
python quickstart/try_sandbox.py
```

Después, cada `uv run` de este README es `python` en ese entorno: `python quickstart/check_account.py`,
`python webhook-receiver/server.py` y `python -m pytest`.

## Si algo falla

| Qué ve | Causa | Qué hacer |
|---|---|---|
| `uv: command not found` | Falta uv | Instálelo como dice [docs.astral.sh/uv](https://docs.astral.sh/uv/getting-started/installation/), o siga [Sin uv](#sin-uv) |
| `No interpreter found for Python >=3.11`, o `requires a different Python` | Falta Python, o es anterior al 3.11 | `uv python install 3.11` lo instala; sin uv, instale Python 3.11 o más nuevo |
| `ModuleNotFoundError: No module named 'enrolamiento'` | Corrió el ejemplo con `python` fuera del entorno virtual | Use `uv run`, o active el entorno como en [Sin uv](#sin-uv) |
| `ErrorDeConexion: … no se pudo verificar el certificado TLS de la API` | Python no encuentra los certificados de CA (pasa con el Python de python.org en macOS) | Ejecute «Install Certificates.command», como explica el [README del SDK](https://github.com/enrolamiento/enrolamiento-python#compatibilidad) |
| `Faltan las credenciales de la API` | Las variables no están definidas en esta terminal | Defínalas como en [Empezar](#empezar), en la misma terminal donde corre el ejemplo |
| `401: revise ENROLAMIENTO_USUARIO…` | La API no aceptó la credencial | Escriba el usuario como lo muestra el portal (con guion, y `K` mayúscula si corresponde). Si generó una APIKey nueva, la anterior dejó de servir |
| `409: se alcanzó el límite de llamadas` | Más de 120 llamadas por minuto | Espere al menos 60 segundos antes de reintentar |
| `429: el sandbox está ocupado` | El sandbox es compartido y admite 5 llamadas por segundo | Espere unos segundos y vuelva a intentarlo |
| El receptor no arranca: `Falta ENROLAMIENTO_WEBHOOK_SECRETO` | El secreto no está definido en esta terminal | Defínalo en la terminal donde arranca el receptor y vuelva a arrancarlo |
| `OSError: [Errno 98] Address already in use` (en Windows, `[WinError 10048]`) | Otro programa usa el puerto 3000 | Arranque el receptor con otro `PUERTO` |
| El receptor responde 401 | La firma no coincide | Revise que el secreto sea el del portal, que el reloj del servidor esté en hora y que su proxy no modifique el cuerpo |

## Llevarlo a su sistema

Instale el SDK en su proyecto con `uv add enrolamiento` o `pip install enrolamiento`. Trae lo que toda integración
necesita: la credencial, los errores con su código, los reintentos y la verificación de webhooks. Su
[README](https://github.com/enrolamiento/enrolamiento-python#readme) lo explica entero, con Django, Flask y FastAPI.

- **Decida por el código de error, no por el status.** Los rechazos de negocio llegan como HTTP 500
  ([Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/)).
- **Fije `ambiente` al crear el cliente**, como entero: `ClienteEnrolamiento(ambiente=0)`. La API corre en producción
  si `ambiente` falta o no se reconoce; el SDK no envía una operación que lo recibe sin él, y rechaza el texto `"0"`
  que devuelve `os.environ` ([Ambientes](https://developers.enrolamiento.cl/docs/ambientes/)).
- **Cree un solo `ClienteEnrolamiento` por proceso y reutilícelo**: se comparte entre hilos. No se copia ni se
  serializa: en un worker de Celery o RQ, créelo dentro del worker.
- **Corra las operaciones de CAF fuera del request web**, en una cola o un cron: hablan con el SII y pueden tardar
  más que el tiempo de espera de su servidor.
- **No ponga la APIKey en código que corra en el navegador.**
