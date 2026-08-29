/**
 * Realiza la navegación suave (Client-Side Routing)
 * Carga el contenido de una ruta real y actualiza el URL en el navegador a una ruta limpia.
 * * NOTA: La página principal (el shell del SPA) debe tener un contenedor con ID 'area-contenido-principal'.
 * * @param {string} rutaReal El camino real al archivo HTML (ej: '../../Catalogos/Operativos/cResidentes.html').
 * @param {string} rutaVisible La ruta limpia que se mostrará en el URL (ej: '/gestion-residentes').
 * @param {string} idContenido El ID del contenedor de contenido dentro del archivo que se va a cargar (ej: 'id-contenido-catalogo').
 */
function navegarSuavemente(rutaReal, rutaVisible, idContenido) {
    const contenedorPrincipal = document.getElementById('area-contenido-principal');
    
    if (!contenedorPrincipal) {
        console.error("Contenedor principal #area-contenido-principal no encontrado. Se forzará la redirección completa.");
        // Fallback: si no encontramos el contenedor, forzamos la navegación tradicional.
        window.location.href = rutaReal; 
        return;
    }

    console.log(`Iniciando navegación suave a: ${rutaReal}`);

    // 1. Cargar el contenido HTML mediante fetch
    fetch(rutaReal)
        .then(response => {
            if (!response.ok) throw new Error(`Fallo al cargar la URL: ${rutaReal}. Código: ${response.status}`);
            return response.text();
        })
        .then(html => {
            // 2. Analizar el HTML y extraer el contenido
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');
            
            // Buscar el div específico dentro del HTML cargado
            const nuevoContenido = doc.getElementById(idContenido); 

            if (nuevoContenido) {
                // 3. Reemplazar el contenido actual en el contenedor principal
                contenedorPrincipal.innerHTML = nuevoContenido.innerHTML;
                
                // 4. Modificar el URL sin recargar la página (History API)
                // Se usa 'null' para el objeto de estado y el título (no se necesitan en este caso simple)
                window.history.pushState(null, '', rutaVisible);
                
                console.log(`Navegación suave completada. URL visible: ${rutaVisible}`);

                // Nota: Los scripts internos del contenido cargado ('nuevoContenido') generalmente no 
                // se ejecutan al inyectar con innerHTML. Si hay scripts importantes, deben manejarse aquí.

            } else {
                contenedorPrincipal.innerHTML = `<h2>Error: Contenido con ID '${idContenido}' no encontrado.</h2>`;
                console.error(`Contenedor con ID '${idContenido}' no encontrado dentro del archivo ${rutaReal}`);
            }
        })
        .catch(error => {
            console.error('Error en la navegación suave (fetch o red):', error);
            // Fallback: si falla el fetch, redirige al URL real
            window.location.href = rutaReal; 
        });
}