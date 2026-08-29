// paginacion.js

// ==============================================================================
// Variables de Paginación (ajustadas para array-based pagination)
// ==============================================================================
export let paginaActual = 1; // Siempre empezamos en la página 1 por defecto

// Variables para cada elemento de la paginacion
export const ELEMENTOS_POR_TIPO = {
    zonas_habitacionales: 2,
    parametros: 2,
    logs:10,
    residentes: 10,
    estatus: 3,
    reporte: 10,
    usuarios:3
};

// Exportar un valor por defecto si no se especifica un tipo, por ejemplo, para ventas
export const ELEMENTOS_POR_PAGINA_DEFAULT = 10; // <--- Puedes cambiar esto según tu tipo de datos principal

const paginacionEstado = {}; 

export function renderPagination(totalPaginas, paginaActual, hayPaginaAnterior, hayPaginaSiguiente) {
    const infoPagina = document.getElementById('infoPaginaLogs');
    const prevPageBtn = document.getElementById('prevPageBtn');
    const nextPageBtn = document.getElementById('nextPageBtn');

    if (!infoPagina || !prevPageBtn || !nextPageBtn) {
        console.error('Elementos de paginación no encontrados. Verifique los IDs.');
        return;
    }

    // Actualiza el texto con el número de página actual y el total
    infoPagina.textContent = `Página ${paginaActual} de ${totalPaginas}`;

    // Habilita o deshabilita los botones de navegación
    prevPageBtn.disabled = !hayPaginaAnterior;
    nextPageBtn.disabled = !hayPaginaSiguiente;
}


export function reiniciarPaginacionPorTipo(tipo) {
    if (!paginacionEstado[tipo]) {
        paginacionEstado[tipo] = { paginaActual: 1, elementosPorPagina: ELEMENTOS_POR_TIPO[tipo] || ELEMENTOS_POR_PAGINA_DEFAULT };
    }
    paginacionEstado[tipo].paginaActual = 1;
    console.log(`DEPURACIÓN PAGINACION: Reiniciando paginación para tipo: ${tipo}.`);
}

export function obtenerPaginaDeDatos(tipo, datosFiltrados) {
    // Si no hay datos, devolvemos un estado por defecto.
    // Esto evita que el código intente hacer cálculos con un array vacío.

     if (!paginacionEstado[tipo]) {
        reiniciarPaginacionPorTipo(tipo);
    }
    if (!datosFiltrados || !Array.isArray(datosFiltrados) || datosFiltrados.length === 0) {
        // Reiniciamos el estado de paginación para este tipo si es necesario
        reiniciarPaginacionPorTipo(tipo);
        const estado = paginacionEstado[tipo];
        
        console.log(`PAGINACIÓN - OBTENER PÁGINA (Tipo: ${tipo}):
Total Items Filtrados: 0
Total Páginas: 0
Página Actual: 0
Items en esta página: 0
¿Hay Página Anterior?: false
¿Hay Página Siguiente?: false`);
        
        return {
            items: [],
            hayPaginaSiguiente: false,
            hayPaginaAnterior: false,
            paginaActual: 0,
            totalPaginas: 0
        };
    }

    // A partir de aquí, el código solo se ejecuta si hay al menos un dato.
    const estado = paginacionEstado[tipo];
    const elementosPorPagina = estado.elementosPorPagina;
    const totalItems = datosFiltrados.length;
    
    // Calcula el total de páginas. Si totalItems es 0, totalPaginas será 0.
    const totalPaginas = Math.ceil(totalItems / elementosPorPagina);

    // Ajusta la página actual para que nunca esté fuera de rango.
    if (estado.paginaActual < 1 || estado.paginaActual > totalPaginas) {
        estado.paginaActual = 1; // Si no es válida, la reiniciamos a 1
    }

    const startIndex = (estado.paginaActual - 1) * elementosPorPagina;
    const endIndex = startIndex + elementosPorPagina;
    const itemsEnPagina = datosFiltrados.slice(startIndex, endIndex);

    const hayPaginaAnteriorResult = estado.paginaActual > 1;
    const hayPaginaSiguienteResult = estado.paginaActual < totalPaginas;

    console.log(`PAGINACIÓN - OBTENER PÁGINA (Tipo: ${tipo}):
Total Items Filtrados: ${totalItems}
Total Páginas: ${totalPaginas}
Página Actual: ${estado.paginaActual}
Items en esta página: ${itemsEnPagina.length}
¿Hay Página Anterior?: ${hayPaginaAnteriorResult}
¿Hay Página Siguiente?: ${hayPaginaSiguienteResult}`);

    return {
        items: itemsEnPagina,
        hayPaginaAnterior: hayPaginaAnteriorResult,
        hayPaginaSiguiente: hayPaginaSiguienteResult,
        paginaActual: estado.paginaActual,
        totalPaginas: totalPaginas
    };
}

export function avanzarPagina(tipo, datosFiltrados) {
    if (!paginacionEstado[tipo]) {
        reiniciarPaginacionPorTipo(tipo);
    }
    
    // --- LÍNEA CLAVE: Validamos el array aquí. ---
    const datosValidos = Array.isArray(datosFiltrados) ? datosFiltrados : [];
    
    const estado = paginacionEstado[tipo];
    const totalItems = datosValidos.length;
    const totalPaginas = Math.ceil(totalItems / estado.elementosPorPagina);

    if (estado.paginaActual < totalPaginas) {
        estado.paginaActual++;
    }
    
    // Pasamos el array ya validado
    return obtenerPaginaDeDatos(tipo, datosValidos);
}
export function retrocederPagina(tipo, datosFiltrados) {
    if (!paginacionEstado[tipo]) {
        reiniciarPaginacionPorTipo(tipo);
    }

    // --- LÍNEA CLAVE: Validamos el array aquí. ---
    const datosValidos = Array.isArray(datosFiltrados) ? datosFiltrados : [];
    
    const estado = paginacionEstado[tipo];
    if (estado.paginaActual > 1) {
        estado.paginaActual--;
    }
    
    // Pasamos el array ya validado
    return obtenerPaginaDeDatos(tipo, datosValidos);
}