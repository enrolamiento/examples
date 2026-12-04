using System.Net;
using System.Text;

namespace Examples.Tests;

/// <summary>
/// Una API falsa en memoria: el <see cref="HttpMessageHandler"/> que los ejemplos reciben en
/// <c>OpcionesCliente.HttpClient</c>. Anota cada pedido y responde lo que diga <see cref="Responder"/>; nada sale a la red.
/// </summary>
public sealed class ApiFalsa : HttpMessageHandler
{
    // La respuesta de ejemplo del contrato, operación certificaciones_v1_stats.
    public const string Estadisticas = """
        {
          "PorEstado": { "Completada": 3300, "Creada": 120, "EnProgreso": 410, "Error": 140 },
          "PorEtapa": { "Completada": 3300, "ConfiguracionSII": 380, "DeclaracionFinal": 80, "IngresoDatos": 150, "VerificacionSII": 60 },
          "PorPasoEnSII": { "Intercambio": 60, "MuestrasImpresas": 3300, "Ninguno": 330, "Postulacion": 40, "Prueba": 150, "Simulacion": 90 },
          "Total": 3970
        }
        """;

    public List<Pedido> Pedidos { get; } = new();

    public Func<HttpResponseMessage> Responder { get; set; } = () => Json(HttpStatusCode.OK, Estadisticas);

    public static HttpResponseMessage Json(HttpStatusCode status, string cuerpo) =>
        new(status) { Content = new StringContent(cuerpo, Encoding.UTF8, "application/json") };

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage pedido, CancellationToken ct)
    {
        Pedidos.Add(new Pedido(pedido.Method.Method, pedido.RequestUri!, pedido.Headers.Authorization?.ToString()));
        return Task.FromResult(Responder());
    }

    public sealed record Pedido(string Metodo, Uri Url, string? Autorizacion);
}
