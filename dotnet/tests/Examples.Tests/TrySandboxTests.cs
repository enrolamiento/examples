using System.Net;
using Enrolamiento;

namespace Examples.Tests;

/// <summary>Corre TrySandbox contra una API falsa: sin credenciales en el entorno, con la del sandbox.</summary>
[Collection(ColeccionDelEntorno.Nombre)]
public sealed class TrySandboxTests
{
    private readonly ApiFalsa _api = new();

    private async Task<(int Codigo, string Salida, string Errores)> CorrerAsync(
        string? url = "http://127.0.0.1:9", int? maxReintentos = null)
    {
        // Sin las credenciales de su cuenta: el ejemplo no las necesita.
        using var entorno = new Entorno(
            ("ENROLAMIENTO_USUARIO", null), ("ENROLAMIENTO_APIKEY", null), ("ENROLAMIENTO_URL", url));
        var opciones = TrySandbox.Program.Opciones();
        opciones.HttpClient = new HttpClient(_api);
        opciones.MaxReintentos = maxReintentos;
        using var cliente = new ClienteEnrolamiento(opciones);
        var salida = new StringWriter();
        var errores = new StringWriter();
        var codigo = await TrySandbox.Program.EjecutarAsync(cliente, salida, errores);
        return (codigo, salida.ToString(), errores.ToString());
    }

    [Fact]
    public async Task SinCredencialesConLaDelSandbox()
    {
        var (codigo, salida, errores) = await CorrerAsync();

        Assert.True(codigo == 0, errores);
        Assert.Contains("El sandbox respondió 200: 3970 certificaciones de ejemplo.", salida);
        Assert.Contains("Con su cuenta, la misma llamada está en quickstart/CheckAccount.", salida);
        var pedido = Assert.Single(_api.Pedidos);
        Assert.Equal("http://127.0.0.1:9/v1/certificaciones/stats", pedido.Url.ToString());
        Assert.Equal("Basic " + Convert.ToBase64String("11111111-1:cualquiera"u8.ToArray()), pedido.Autorizacion);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task SinEnrolamientoUrlLlamaAlSandbox(string? url)
    {
        var (codigo, _, errores) = await CorrerAsync(url);

        Assert.True(codigo == 0, errores);
        Assert.Equal("https://sandbox.enrolamiento.cl/v1/certificaciones/stats", Assert.Single(_api.Pedidos).Url.ToString());
    }

    [Fact]
    public async Task SandboxOcupado()
    {
        _api.Responder = () => ApiFalsa.Json(HttpStatusCode.TooManyRequests, """{ "message": "Too Many Requests" }""");

        var (codigo, _, errores) = await CorrerAsync();

        Assert.Equal(1, codigo);
        Assert.Contains("429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.", errores);
    }

    [Fact]
    public async Task OtroErrorDeLaApi()
    {
        _api.Responder = () => ApiFalsa.Json(HttpStatusCode.NotFound, """{ "Message": "No HTTP resource was found." }""");

        var (codigo, _, errores) = await CorrerAsync();

        Assert.Equal(1, codigo);
        Assert.Contains("HTTP 404, código -: No HTTP resource was found.", errores);
    }

    [Fact]
    public async Task SinRespuestaDelSandbox()
    {
        _api.Responder = () => throw new HttpRequestException("Connection refused");

        // Sin reintentos, para que la prueba no espere.
        var (codigo, _, errores) = await CorrerAsync(maxReintentos: 0);

        Assert.Equal(1, codigo);
        Assert.StartsWith("ErrorDeConexion: ", errores);
    }
}
