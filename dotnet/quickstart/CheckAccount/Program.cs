// La primera llamada: cuántas certificaciones tiene su cuenta y en qué estado están.
// Es una lectura: no cambia nada y se puede repetir sin riesgo. No necesita ningún RUT.
//
//   dotnet run --project quickstart/CheckAccount

using Enrolamiento;

namespace CheckAccount;

public static class Program
{
    public static async Task<int> Main()
    {
        using var enrolamiento = new ClienteEnrolamiento(Opciones());
        return await EjecutarAsync(enrolamiento, Console.Out, Console.Error);
    }

    // Lee ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY del entorno. ENROLAMIENTO_URL, opcional, cambia
    // la dirección de la API; por omisión, https://api.enrolamiento.cl.
    public static OpcionesCliente Opciones()
    {
        var url = Environment.GetEnvironmentVariable("ENROLAMIENTO_URL");
        return new OpcionesCliente { UrlBase = string.IsNullOrEmpty(url) ? null : url };
    }

    // Separado de Main para que las pruebas le pasen un cliente con una API falsa. Devuelve el código de salida.
    public static async Task<int> EjecutarAsync(ClienteEnrolamiento enrolamiento, TextWriter salida, TextWriter errores)
    {
        try
        {
            var estadisticas = await enrolamiento.Certificaciones.V1.StatsAsync();
            if (estadisticas?.Total is null or 0)
            {
                // Una cuenta nueva responde 200 con Total 0: la credencial funciona.
                salida.WriteLine("Su cuenta todavía no tiene certificaciones. La credencial funciona.");
            }
            else
            {
                salida.WriteLine($"Certificaciones: {estadisticas.Total}");
                var porEstado = estadisticas.PorEstado ?? new Dictionary<string, int>();
                var ancho = porEstado.Keys.Select(estado => estado.Length).DefaultIfEmpty(0).Max() + 1;
                foreach (var (estado, cantidad) in porEstado)
                {
                    salida.WriteLine($"  {(estado + ":").PadRight(ancho)} {cantidad}");
                }
            }
            return 0;
        }
        catch (ErrorDeConfiguracion error)
        {
            // Faltan las credenciales, o un parámetro tiene otra forma: no se envió nada.
            errores.WriteLine(error.Message);
            return 2;
        }
        catch (ErrorDeAutenticacion)
        {
            errores.WriteLine("401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.");
        }
        catch (ErrorDeLimite)
        {
            errores.WriteLine("409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.");
        }
        catch (ErrorDeApi error)
        {
            // Decida por el código, nunca por el status: los rechazos de negocio llegan como HTTP 500.
            errores.WriteLine(
                $"HTTP {error.Status}, código {error.Codigo ?? "-"}, reintentable {error.Reintentable ?? "-"}: {error.Mensaje}");
        }
        catch (ErrorDeConexion error)
        {
            // Sin respuesta de la API: falla de red o tiempo agotado.
            errores.WriteLine($"{error.GetType().Name}: {error.Message}");
        }
        return 1;
    }
}
