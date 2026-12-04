namespace Examples.Tests;

/// <summary>
/// Fija variables de entorno mientras dura y deja las de antes al liberarse; <c>null</c> borra la variable. Las pruebas que
/// lo usan van en la colección <see cref="ColeccionDelEntorno"/>, que no corre en paralelo: el entorno es del proceso.
/// </summary>
public sealed class Entorno : IDisposable
{
    private readonly Dictionary<string, string?> _anteriores = new();

    public Entorno(params (string Nombre, string? Valor)[] variables)
    {
        foreach (var (nombre, valor) in variables)
        {
            _anteriores[nombre] = Environment.GetEnvironmentVariable(nombre);
            Environment.SetEnvironmentVariable(nombre, valor);
        }
    }

    public void Dispose()
    {
        foreach (var (nombre, valor) in _anteriores) Environment.SetEnvironmentVariable(nombre, valor);
    }
}

[CollectionDefinition(Nombre, DisableParallelization = true)]
public sealed class ColeccionDelEntorno
{
    public const string Nombre = "Entorno";
}
