// El HTML de cada pantalla del Mini ERP, reunido: cada pantalla vive en views/, y este archivo las reexporta
// para quien las usa (app.mjs y las pruebas).
//
// Todo valor que se interpola pasa por `escapar` (views/layout.mjs): el nombre de la marca sale del .env y
// los datos salen del respaldo de la empresa, que arma un tercero. Un trozo de HTML ya armado se nombra
// …Html; la guarda G8 (escape.test.mjs) lo revisa en cada vista. Las páginas no traen scripts ni estilos
// en línea: la política de seguridad (CSP) de app.mjs no los deja correr.

export { escapar, fecha, hojaDeMarca, monto, numero } from './views/layout.mjs';
export { paginaInicio } from './views/home.mjs';
export { columnasCsv, paginaContrapartes, paginaDocumentos, paginaProductos } from './views/lists.mjs';
export { paginaBuscar } from './views/search.mjs';
export { paginaDocumento } from './views/document.mjs';
export { claveDeFicha, hrefDeFicha, paginaFichaContraparte, paginaFichaProducto } from './views/records.mjs';
export { paginaNoEncontrada, paginaRecorrido } from './views/journey.mjs';
export { paginaConfiguracion } from './views/settings.mjs';
export { mensajeEnClaro } from './views/reasons.mjs';
