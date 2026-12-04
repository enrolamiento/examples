# Ejemplos en .NET

Tres ejemplos sobre el SDK oficial, [`Enrolamiento`](https://www.nuget.org/packages/Enrolamiento). Corren con
el SDK de .NET 8 o más nuevo (también .NET 9 y 10).

| Ejemplo | Proyecto | Necesita |
|---|---|---|
| Probar sin cuenta, contra el sandbox | [`quickstart/TrySandbox`](quickstart/TrySandbox/Program.cs) | Nada |
| Primera llamada: las certificaciones de su cuenta | [`quickstart/CheckAccount`](quickstart/CheckAccount/Program.cs) | Su usuario y su APIKey |
| Recibir webhooks | [`webhook-receiver`](webhook-receiver/Program.cs) | Un secreto de firma |

Todos los comandos se corren desde esta carpeta. La primera vez, `dotnet run` baja `Enrolamiento` de NuGet.

## Probar sin cuenta

```bash
dotnet run --project quickstart/TrySandbox
```

Hace la misma lectura que la primera llamada, contra el sandbox público (`ClienteEnrolamiento.URL_DEL_SANDBOX`,
del SDK). El sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve ninguna
cuenta real: no necesita variables de entorno. La salida esperada es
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
dotnet run --project quickstart/CheckAccount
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
ejemplo el que da este comando. En bash:

```bash
export ENROLAMIENTO_WEBHOOK_SECRETO=$(openssl rand -hex 32)
```

En PowerShell 7:

```powershell
$env:ENROLAMIENTO_WEBHOOK_SECRETO = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

En esa terminal, arranque el receptor. Escucha en el puerto 3000; `PUERTO` lo cambia:

```bash
dotnet run --project webhook-receiver
```

Si tiene Node, pruébelo desde otra terminal con la línea de comandos del SDK de Node, con el mismo secreto en
`ENROLAMIENTO_WEBHOOK_SECRETO`:

```bash
npx enrolamiento webhooks probar --url http://localhost:3000/
```

Le envía 15 avisos firmados como los firma Enrolamiento: los que el receptor debe aceptar, uno por
evento y por estado del respaldo, y cuatro que debe rechazar (firmado con otro secreto, con el cuerpo
alterado, con una fecha vencida y sin firma). Termina con `15 de 15 casos respondieron como se
esperaba.`, y el receptor imprime una línea por cada aviso válido.

Sin Node, las pruebas del receptor le envían avisos bien y mal firmados con `Webhooks.Firmar`, del SDK
(vea [Pruebas](#pruebas)).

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
| Lee el cuerpo crudo y se lo pasa a `Webhooks.Verificar` | La firma cubre los bytes exactos: un cuerpo reescrito ya no coincide |
| Rechaza un aviso de hace más de 5 minutos (lo hace `Verificar`) | Protege contra la repetición de un aviso capturado |
| Compara la firma en tiempo constante (lo hace `Verificar`) | Una comparación común filtra información por el tiempo que tarda |
| Responde 204 antes de procesar | Pasados 10 segundos sin respuesta, la entrega cuenta como fallida y se reintenta |
| Ignora un aviso ya visto, por su `id` | Un aviso puede llegar más de una vez, con el mismo `id` |
| Deja una rama `default` al leer `Evento` | La API puede agregar eventos que esta versión no conoce |

El receptor guarda los avisos vistos en memoria. En su sistema, guárdelos en su base de datos.

## Pruebas

[`tests/Examples.Tests`](tests/Examples.Tests) corre los tres ejemplos contra una API falsa y arranca el
receptor en memoria para enviarle avisos bien y mal firmados. No sale a la red:

```bash
dotnet test
```

## Si algo falla

| Qué ve | Causa | Qué hacer |
|---|---|---|
| `dotnet: command not found`, o `NETSDK1045` | Falta el SDK de .NET, o es anterior al 8 | Instale el SDK de .NET 8 o más nuevo |
| `Faltan las credenciales de la API` | Las variables no están definidas en esta terminal | Defínalas como en [Empezar](#empezar), en la misma terminal donde corre el ejemplo |
| `401: revise ENROLAMIENTO_USUARIO…` | La API no aceptó la credencial | Escriba el usuario como lo muestra el portal (con guion, y `K` mayúscula si corresponde). Si generó una APIKey nueva, la anterior dejó de servir |
| `409: se alcanzó el límite de llamadas` | Más de 120 llamadas por minuto | Espere al menos 60 segundos antes de reintentar |
| `429: el sandbox está ocupado` | El sandbox es compartido y admite 5 llamadas por segundo | Espere unos segundos y vuelva a intentarlo |
| `Falta ENROLAMIENTO_WEBHOOK_SECRETO` | El receptor no encontró el secreto | Defínalo en la terminal donde arranca el receptor |
| `address already in use` | Otro programa usa el puerto 3000 | Arranque el receptor con otro puerto en `PUERTO` |
| `PUERTO no es un puerto` | `PUERTO` no es un número de 1 a 65535 | Corríjala, o bórrela para usar el 3000 |
| El receptor responde 401 | La firma no coincide | Revise que el secreto sea el del portal, que el reloj del servidor esté en hora y que su proxy no modifique el cuerpo |

## Llevarlo a su sistema

Instale el SDK en su proyecto con `dotnet add package Enrolamiento`. Trae lo que toda integración necesita: la
credencial, los errores con su código, los reintentos y la verificación de webhooks. Su
[README](https://github.com/enrolamiento/enrolamiento-dotnet#readme) lo explica entero.

- **Decida por el código de error, no por el status.** Los rechazos de negocio llegan como HTTP 500
  ([Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/)).
- **Fije `Ambiente` al crear el cliente**:
  `new ClienteEnrolamiento(new OpcionesCliente { Ambiente = Ambiente.Homologacion })`. La API corre en producción
  si `ambiente` falta o no se reconoce; el SDK no envía una operación que lo recibe sin él
  ([Ambientes](https://developers.enrolamiento.cl/docs/ambientes/)).
- **Cree un solo `ClienteEnrolamiento` y reutilícelo** en toda la aplicación.
- **Deje `RollForward` en su valor por omisión.** Estos proyectos usan `LatestMajor` para que el ejemplo corra en
  cualquier .NET 8 o más nuevo; en su aplicación, el de omisión (`Minor`) la mantiene en el runtime para el que la
  compiló y probó.
- **No ponga la APIKey en código que corra en el navegador.**
