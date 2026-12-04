// Receptor de webhooks de Enrolamiento: verifica la firma, deduplica y responde rápido.
//
//   dotnet run --project webhook-receiver
//
// Enrolamiento solo entrega a direcciones https públicas con un certificado válido:
// publique este servidor detrás de su proxy o de un túnel https para recibir avisos reales.

using System.Collections.Concurrent;
using System.Text.Json;
using Enrolamiento;

var builder = WebApplication.CreateBuilder(args);

var secreto = builder.Configuration["ENROLAMIENTO_WEBHOOK_SECRETO"];
var textoPuerto = builder.Configuration["PUERTO"];
const int TopeBytes = 64 * 1024; // un aviso pesa menos de 1 KB

if (string.IsNullOrEmpty(secreto))
{
    Console.Error.WriteLine("Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de firma que el portal muestra una sola vez.");
    return 2;
}

var puerto = 3000;
if (!string.IsNullOrEmpty(textoPuerto) && !(int.TryParse(textoPuerto, out puerto) && puerto is >= 1 and <= 65535))
{
    Console.Error.WriteLine("PUERTO no es un puerto: use un número de 1 a 65535, o no la defina para usar el 3000.");
    return 2;
}

builder.WebHost.UseUrls($"http://*:{puerto}");
// Una línea por aviso, y ninguna por cada pedido: el registro muestra solo lo que imprime este receptor.
builder.Logging.AddSimpleConsole(opciones => opciones.SingleLine = true);
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
var app = builder.Build();

// Un aviso puede llegar más de una vez. En producción, guarde los identificadores
// en su base de datos: este diccionario se pierde al reiniciar el proceso.
var avisosVistos = new ConcurrentDictionary<string, bool>();

// Cualquier ruta: escriba en el portal la que quiera. Otro método que POST recibe 405.
app.MapPost("/{**ruta}", async (HttpContext contexto) =>
{
    var cuerpo = await LeerCuerpoCrudoAsync(contexto.Request.Body, contexto.RequestAborted);
    if (cuerpo is null)
    {
        contexto.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
        return;
    }

    // Verifique siempre antes de procesar, y sobre el cuerpo crudo: la firma cubre los bytes exactos.
    // Verificar también rechaza un aviso con más de 5 minutos de diferencia con su reloj.
    EventoWebhook evento;
    try
    {
        evento = Webhooks.Verificar(
            cuerpo, nombre => contexto.Request.Headers[nombre], new OpcionesVerificar { Secreto = secreto });
    }
    catch (ErrorDeFirma)
    {
        contexto.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }
    catch (EnrolamientoError error)
    {
        app.Logger.LogError("{Mensaje}", error.Message);
        contexto.Response.StatusCode = StatusCodes.Status500InternalServerError;
        return;
    }

    // Cualquier 2xx cuenta como entregado. Responda primero y procese después:
    // pasados 10 segundos sin respuesta, la entrega cuenta como fallida y se reintenta.
    contexto.Response.StatusCode = StatusCodes.Status204NoContent;
    await contexto.Response.CompleteAsync();

    // El id del aviso es el mismo en cada reintento.
    var id = Texto(evento.Cuerpo, "id") ?? "";
    if (!avisosVistos.TryAdd(id, true)) return;

    try
    {
        Procesar(evento);
    }
    catch (Exception error)
    {
        app.Logger.LogError("No se pudo procesar el aviso {Id}: {Mensaje}", id, error.Message);
    }
});

app.Lifetime.ApplicationStarted.Register(
    () => app.Logger.LogInformation("Receptor escuchando en el puerto {Puerto}", puerto));
app.Run();
return 0;

// El cuerpo tal como llegó, o null si pasa de TopeBytes.
static async Task<byte[]?> LeerCuerpoCrudoAsync(Stream cuerpo, CancellationToken cancelar)
{
    using var memoria = new MemoryStream();
    var trozo = new byte[8192];
    int leidos;
    while ((leidos = await cuerpo.ReadAsync(trozo, cancelar)) > 0)
    {
        if (memoria.Length + leidos > TopeBytes) return null;
        memoria.Write(trozo, 0, leidos);
    }
    return memoria.ToArray();
}

void Procesar(EventoWebhook evento)
{
    var aviso = evento.Cuerpo;
    switch (evento.Evento)
    {
        case "certificacion.finalizada":
            var respaldo = aviso.TryGetProperty("respaldo", out var r) && r.ValueKind == JsonValueKind.Object
                ? Texto(r, "estado")
                : null;
            app.Logger.LogInformation(
                "Certificación finalizada: {Rut} {Resolucion} {Respaldo}",
                Texto(aviso, "rut"),
                aviso.TryGetProperty("resolucion", out var resolucion) ? resolucion.GetRawText() : "null",
                respaldo ?? "sin respaldo");
            break;
        case "respaldo.finalizado":
            // Con "listo", respaldo.url se descarga con su usuario y su APIKey.
            var bloque = aviso.GetProperty("respaldo");
            app.Logger.LogInformation(
                "Respaldo {Estado}: {Rut} {Codigo}", Texto(bloque, "estado"), Texto(aviso, "rut"), Texto(bloque, "codigo") ?? "");
            break;
        case "prueba":
            app.Logger.LogInformation("Llegó el aviso de «Enviar prueba».");
            break;
        default:
            // La API puede agregar eventos: uno que este receptor no conoce se ignora, sin fallar.
            app.Logger.LogInformation("Evento que este receptor no conoce: {Evento}", evento.Evento);
            break;
    }
}

// El valor de texto de una propiedad, o null si falta o no es texto.
static string? Texto(JsonElement objeto, string nombre) =>
    objeto.TryGetProperty(nombre, out var valor) && valor.ValueKind == JsonValueKind.String ? valor.GetString() : null;

// Para las pruebas: WebApplicationFactory<Program> arranca este receptor en memoria.
public partial class Program;
