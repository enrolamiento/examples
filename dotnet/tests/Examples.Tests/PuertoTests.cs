using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Examples.Tests;

/// <summary>
/// El receptor con un PUERTO que no es un puerto: imprime el motivo y termina sin arrancar, como sin el secreto. En la
/// colección del entorno, que no corre en paralelo: la prueba lee Console.Error, que es del proceso.
/// </summary>
[Collection(ColeccionDelEntorno.Nombre)]
public sealed class PuertoTests
{
    private sealed class ReceptorConPuerto(string puerto) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("ENROLAMIENTO_WEBHOOK_SECRETO", new string('a', 64));
            builder.UseSetting("PUERTO", puerto);
        }
    }

    [Theory]
    [InlineData("tres mil")]
    [InlineData("0")]
    [InlineData("70000")]
    public void UnPuertoQueNoEsUnPuertoTerminaSinArrancar(string puerto)
    {
        var anterior = Console.Error;
        var errores = new StringWriter();
        Console.SetError(errores);
        try
        {
            using var receptor = new ReceptorConPuerto(puerto);

            // El programa sale antes de construir la aplicación: WebApplicationFactory no tiene qué arrancar.
            Assert.Throws<InvalidOperationException>(() => receptor.CreateClient());
        }
        finally
        {
            Console.SetError(anterior);
        }
        Assert.Contains("PUERTO no es un puerto: use un número de 1 a 65535, o no la defina para usar el 3000.", errores.ToString());
    }
}
