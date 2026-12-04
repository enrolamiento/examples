using System.Net;
using System.Text;
using Enrolamiento;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Logging;

namespace Examples.Tests;

/// <summary>
/// Arranca el receptor en memoria (sin abrir un puerto) y le envía avisos como lo haría Enrolamiento, firmados con
/// <see cref="Webhooks.Firmar"/>.
/// </summary>
public sealed class WebhookReceiverTests : IClassFixture<WebhookReceiverTests.Receptor>
{
    private const string Secreto = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    private readonly Receptor _receptor;
    private readonly HttpClient _http;

    public WebhookReceiverTests(Receptor receptor)
    {
        _receptor = receptor;
        _http = receptor.CreateClient();
    }

    public sealed class Receptor : WebApplicationFactory<Program>
    {
        public RegistroEnMemoria Registro { get; } = new();

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("ENROLAMIENTO_WEBHOOK_SECRETO", Secreto);
            // Solo el registro en memoria: sin la consola, la salida de las pruebas queda limpia.
            builder.ConfigureLogging(registro => registro.ClearProviders().AddProvider(Registro));
        }
    }

    private static string Aviso(string id, string evento = "prueba") =>
        $$"""{"evento":"{{evento}}","id":"{{id}}","fecha":"{{DateTimeOffset.UtcNow:O}}"}""";

    private Task<HttpResponseMessage> EnviarAsync(
        string cuerpo, IReadOnlyDictionary<string, string>? cabeceras, string ruta = "/")
    {
        var pedido = new HttpRequestMessage(HttpMethod.Post, ruta)
        {
            Content = new StringContent(cuerpo, Encoding.UTF8, "application/json"),
        };
        foreach (var (nombre, valor) in cabeceras ?? new Dictionary<string, string>())
        {
            pedido.Headers.Add(nombre, valor);
        }
        return _http.SendAsync(pedido);
    }

    private static IReadOnlyDictionary<string, string> Firmar(string cuerpo, string secreto = Secreto, string? fecha = null) =>
        Webhooks.Firmar(Encoding.UTF8.GetBytes(cuerpo), secreto, fecha);

    [Fact]
    public async Task AceptaUnAvisoBienFirmadoYSuRepeticionSeProcesaUnaVez()
    {
        var cuerpo = """{"evento":"certificacion.finalizada","id":"5a7e9d10-2b3c-4f6a-8d1e-7c9b0a4e6f21","fecha":"2026-11-14T15:04:05-03:00","rut":"22222222-2","resolucion":null,"respaldo":null}""";
        var firma = Firmar(cuerpo);

        Assert.Equal(HttpStatusCode.NoContent, (await EnviarAsync(cuerpo, firma)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await EnviarAsync(cuerpo, firma)).StatusCode);

        // Otro aviso detrás: cuando se procesa, la repetición del primero ya pasó por el receptor.
        var otro = Aviso("8f14e45f-ceea-467f-a0e6-1b2c3d4e5f60", "evento.nuevo");
        Assert.Equal(HttpStatusCode.NoContent, (await EnviarAsync(otro, Firmar(otro))).StatusCode);
        await _receptor.Registro.EsperarAsync("Evento que este receptor no conoce: evento.nuevo");
        Assert.Single(_receptor.Registro.Lineas, linea => linea.StartsWith("Certificación finalizada: 22222222-2 "));
    }

    [Fact]
    public async Task AceptaEnCualquierRuta()
    {
        var cuerpo = Aviso("1b4e28ba-2fa1-41d2-883f-0016d3cca427");

        Assert.Equal(HttpStatusCode.NoContent, (await EnviarAsync(cuerpo, Firmar(cuerpo), "/webhooks/enrolamiento")).StatusCode);
    }

    [Fact]
    public async Task ProcesaCadaEvento()
    {
        var certificacion = """{"evento":"certificacion.finalizada","id":"0b6f1c2e-5d4a-4c1e-9a52-3e7d8f1a2b3c","fecha":"2026-11-14T15:04:05-03:00","rut":"1-9","resolucion":{"numero":80,"fecha":"2026-11-13"},"respaldo":null}""";
        var respaldo = """{"evento":"respaldo.finalizado","id":"7c9e6679-7425-40de-944b-e07fc1f90ae7","fecha":"2026-11-17T10:30:00-03:00","rut":"11111111-1","respaldo":{"estado":"fallido","codigo":"SIN_ACCESO_MIPYME","url":null}}""";
        var prueba = Aviso("9b2d5c4a-6f1e-4a3b-8c7d-0e9f8a7b6c5d");

        foreach (var cuerpo in new[] { certificacion, respaldo, prueba })
        {
            Assert.Equal(HttpStatusCode.NoContent, (await EnviarAsync(cuerpo, Firmar(cuerpo))).StatusCode);
        }

        await _receptor.Registro.EsperarAsync("""Certificación finalizada: 1-9 {"numero":80,"fecha":"2026-11-13"} sin respaldo""");
        await _receptor.Registro.EsperarAsync("Respaldo fallido: 11111111-1 SIN_ACCESO_MIPYME");
        await _receptor.Registro.EsperarAsync("Llegó el aviso de «Enviar prueba».");
    }

    [Fact]
    public async Task RechazaUnCuerpoCambiadoOtroSecretoYUnAvisoSinFirma()
    {
        var cuerpo = Aviso("0b6f1c2e-5d4a-4c1e-9a52-3e7d8f1a2b3c");

        Assert.Equal(HttpStatusCode.Unauthorized, (await EnviarAsync(cuerpo.Replace("prueba", "otro"), Firmar(cuerpo))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await EnviarAsync(cuerpo, Firmar(cuerpo, new string('b', 64)))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await EnviarAsync(cuerpo, null)).StatusCode);
    }

    [Fact]
    public async Task RechazaUnAvisoFirmadoHaceUnaHora()
    {
        var cuerpo = Aviso("7c9e6679-7425-40de-944b-e07fc1f90ae7");
        var vieja = DateTimeOffset.UtcNow.AddHours(-1).ToString("O");

        Assert.Equal(HttpStatusCode.Unauthorized, (await EnviarAsync(cuerpo, Firmar(cuerpo, fecha: vieja))).StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{\"evento\":")]
    [InlineData("[1, 2]")]
    public async Task RechazaUnCuerpoVacioOQueNoEsUnEventoAunqueVengaFirmado(string cuerpo)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await EnviarAsync(cuerpo, Firmar(cuerpo))).StatusCode);
    }

    [Fact]
    public async Task RechazaUnCuerpoDeMasDe64KB()
    {
        var cuerpo = Aviso(new string('x', 64 * 1024));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await EnviarAsync(cuerpo, Firmar(cuerpo))).StatusCode);
    }

    [Fact]
    public async Task SoloAceptaPost()
    {
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await _http.GetAsync("/")).StatusCode);
    }
}
