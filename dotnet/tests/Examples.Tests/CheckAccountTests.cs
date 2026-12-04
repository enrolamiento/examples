using System.Net;
using Enrolamiento;

namespace Examples.Tests;

/// <summary>
/// Corre CheckAccount contra una API falsa: lo que pide, lo que imprime y con qué código sale. Lee las credenciales y
/// ENROLAMIENTO_URL del entorno, como el ejemplo.
/// </summary>
[Collection(ColeccionDelEntorno.Nombre)]
public sealed class CheckAccountTests
{
    private const string UrlFalsa = "http://127.0.0.1:9";

    private readonly ApiFalsa _api = new();

    private async Task<(int Codigo, string Salida, string Errores)> CorrerAsync(
        string? usuario = "11111111-1", string? apikey = "apikey-de-prueba", string? url = UrlFalsa,
        int? maxReintentos = null)
    {
        using var entorno = new Entorno(
            ("ENROLAMIENTO_USUARIO", usuario), ("ENROLAMIENTO_APIKEY", apikey), ("ENROLAMIENTO_URL", url));
        var opciones = CheckAccount.Program.Opciones();
        opciones.HttpClient = new HttpClient(_api);
        opciones.MaxReintentos = maxReintentos;
        using var cliente = new ClienteEnrolamiento(opciones);
        var salida = new StringWriter();
        var errores = new StringWriter();
        var codigo = await CheckAccount.Program.EjecutarAsync(cliente, salida, errores);
        return (codigo, salida.ToString(), errores.ToString());
    }

    [Fact]
    public async Task ImprimeElTotalYLosEstados()
    {
        var (codigo, salida, errores) = await CorrerAsync();

        Assert.True(codigo == 0, errores);
        Assert.Contains("Certificaciones: 3970", salida);
        Assert.Contains("  Completada: 3300", salida);
        Assert.Contains("  Creada:     120", salida);
        Assert.Contains("  EnProgreso: 410", salida);
        Assert.Contains("  Error:      140", salida);
        var pedido = Assert.Single(_api.Pedidos);
        Assert.Equal("GET", pedido.Metodo);
        Assert.Equal(UrlFalsa + "/v1/certificaciones/stats", pedido.Url.ToString());
        Assert.Equal(
            "Basic " + Convert.ToBase64String("11111111-1:apikey-de-prueba"u8.ToArray()), pedido.Autorizacion);
    }

    [Fact]
    public async Task CuentaNueva()
    {
        _api.Responder = () => ApiFalsa.Json(
            HttpStatusCode.OK, """{ "Total": 0, "PorEstado": {}, "PorEtapa": {}, "PorPasoEnSII": {} }""");

        var (codigo, salida, errores) = await CorrerAsync();

        Assert.True(codigo == 0, errores);
        Assert.Equal("Su cuenta todavía no tiene certificaciones. La credencial funciona." + Environment.NewLine, salida);
    }

    [Fact]
    public async Task Status401()
    {
        _api.Responder = () => ApiFalsa.Json(
            HttpStatusCode.Unauthorized, """{ "Message": "Authorization has been denied for this request." }""");

        var (codigo, _, errores) = await CorrerAsync();

        Assert.Equal(1, codigo);
        Assert.Contains("401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.", errores);
    }

    [Fact]
    public async Task LimiteDeLlamadas()
    {
        // Un 409 sin X-Codigo-Error: la API pide esperar 60 segundos, más que la espera máxima del SDK, que no reintenta.
        _api.Responder = () => ApiFalsa.Json(HttpStatusCode.Conflict, "");

        var (codigo, _, errores) = await CorrerAsync();

        Assert.Equal(1, codigo);
        Assert.Contains("409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.", errores);
        Assert.Single(_api.Pedidos);
    }

    [Fact]
    public async Task ErrorDeNegocioConSuCodigo()
    {
        _api.Responder = () =>
        {
            var respuesta = ApiFalsa.Json(HttpStatusCode.InternalServerError, "USUARIO_BLOQUEADO:La cuenta está bloqueada.");
            respuesta.Headers.Add("X-Codigo-Error", "USUARIO_BLOQUEADO");
            respuesta.Headers.Add("X-Reintentable", "no");
            return respuesta;
        };

        var (codigo, _, errores) = await CorrerAsync();

        Assert.Equal(1, codigo);
        Assert.Contains("HTTP 500, código USUARIO_BLOQUEADO, reintentable no: La cuenta está bloqueada.", errores);
    }

    [Fact]
    public async Task SinRespuestaDeLaApi()
    {
        _api.Responder = () => throw new HttpRequestException("Connection refused");

        // Sin reintentos, para que la prueba no espere.
        var (codigo, _, errores) = await CorrerAsync(maxReintentos: 0);

        Assert.Equal(1, codigo);
        Assert.StartsWith("ErrorDeConexion: ", errores);
    }

    [Fact]
    public async Task SinCredencialesSaleConDosSinEnviarNada()
    {
        var (codigo, salida, errores) = await CorrerAsync(usuario: null, apikey: null);

        Assert.Equal(2, codigo);
        Assert.Equal("", salida);
        Assert.Contains("Faltan las credenciales de la API", errores);
        Assert.Empty(_api.Pedidos);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task SinEnrolamientoUrlLlamaALaApi(string? url)
    {
        var (codigo, _, errores) = await CorrerAsync(url: url);

        Assert.True(codigo == 0, errores);
        Assert.Equal("https://api.enrolamiento.cl/v1/certificaciones/stats", Assert.Single(_api.Pedidos).Url.ToString());
    }
}
