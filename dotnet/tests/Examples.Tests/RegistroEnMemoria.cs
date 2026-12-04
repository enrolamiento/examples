using System.Collections.Concurrent;
using Microsoft.Extensions.Logging;

namespace Examples.Tests;

/// <summary>Guarda en memoria cada línea que registra el receptor, para que las pruebas lean lo que imprimió.</summary>
public sealed class RegistroEnMemoria : ILoggerProvider, ILogger
{
    private readonly ConcurrentQueue<string> _lineas = new();

    public IReadOnlyCollection<string> Lineas => _lineas;

    /// <summary>Espera hasta 5 segundos a que alguna línea contenga <paramref name="texto"/>: el receptor procesa después de responder.</summary>
    public async Task EsperarAsync(string texto)
    {
        for (var intento = 0; intento < 100 && !_lineas.Any(linea => linea.Contains(texto)); intento++)
        {
            await Task.Delay(50);
        }
        Assert.Contains(_lineas, linea => linea.Contains(texto));
    }

    public ILogger CreateLogger(string categoria) => this;

    public IDisposable? BeginScope<TState>(TState estado) where TState : notnull => null;

    public bool IsEnabled(LogLevel nivel) => true;

    public void Log<TState>(
        LogLevel nivel, EventId id, TState estado, Exception? excepcion, Func<TState, Exception?, string> formato) =>
        _lineas.Enqueue(formato(estado, excepcion));

    public void Dispose()
    {
    }
}
