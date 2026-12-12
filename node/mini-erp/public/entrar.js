// La entrada al modo alojado. El portal de Enrolamiento manda al usuario a /entrar#pase=…: el pase va en el
// fragmento, que el navegador no le envía al servidor al pedir la página. Acá se lee, se borra de la barra de
// direcciones y se cambia por la sesión del ERP.
(async () => {
  const estado = document.querySelector('[data-entrar-estado]');
  const decir = (texto) => {
    if (estado) estado.textContent = texto;
  };
  const pase = new URLSearchParams(location.hash.slice(1)).get('pase');
  // El pase no queda en el historial ni se copia con la dirección.
  history.replaceState(null, '', location.pathname);
  if (!pase) return decir('Para usar la demostración, entre desde el portal de Enrolamiento: Portabilidad › En vivo.');
  try {
    const respuesta = await fetch('/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pase }) });
    if (respuesta.ok) return location.replace('/empresas');
    decir(respuesta.status === 401 ? 'El enlace ya se usó o venció. Vuelva a entrar desde el portal de Enrolamiento.' : 'No pudimos abrir la demostración. Intente de nuevo en unos minutos.');
  } catch {
    decir('No pudimos abrir la demostración. Revise su conexión e intente de nuevo.');
  }
})();
