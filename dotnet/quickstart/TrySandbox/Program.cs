// Pruebe el SDK sin cuenta: la misma primera llamada que CheckAccount, contra el sandbox público.
// El sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve
// ninguna cuenta real. No necesita variables de entorno.
//
//   dotnet run --project quickstart/TrySandbox

using Enrolamiento;

namespace TrySandbox;

public static class Program
{
    public static async Task<int> Main()
    {
        using var enrolamiento = new ClienteEnrolamiento(Opciones());
        return await EjecutarAsync(enrolamiento, Console.Out, Console.Error);
    }

    public static OpcionesCliente Opciones()
    {
        // ENROLAMIENTO_URL solo existe para las pruebas de este repositorio: déjela vacía.
        var url = Environment.GetEnvironmentVariable("ENROLAMIENTO_URL");
        return new OpcionesCliente
        {
            UrlBase = string.IsNullOrEmpty(url) ? ClienteEnrolamiento.URL_DEL_SANDBOX : url,
            Usuario = "11111111-1",
            Apikey = "cualquiera",
        };
    }

    // Separado de Main para que las pruebas le pasen un cliente con una API falsa. Devuelve el código de salida.
    public static async Task<int> EjecutarAsync(ClienteEnrolamiento enrolamiento, TextWriter salida, TextWriter errores)
    {
        try
        {
            var estadisticas = await enrolamiento.Certificaciones.V1.StatsAsync();
            salida.WriteLine($"El sandbox respondió 200: {estadisticas?.Total ?? 0} certificaciones de ejemplo.");
            salida.WriteLine("Con su cuenta, la misma llamada está en quickstart/CheckAccount.");
            return 0;
        }
        catch (ErrorDeApi error) when (error.Status == 429)
        {
            // El sandbox acepta 5 llamadas por segundo, compartidas entre todos los que lo prueban.
            errores.WriteLine("429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.");
        }
        catch (ErrorDeApi error)
        {
            errores.WriteLine($"HTTP {error.Status}, código {error.Codigo ?? "-"}: {error.Mensaje}");
        }
        catch (ErrorDeConexion error)
        {
            // Sin respuesta del sandbox: falla de red o tiempo agotado.
            errores.WriteLine($"{error.GetType().Name}: {error.Message}");
        }
        return 1;
    }
}
