// scripts/sInterfaz.js

/**
 * Lista de imágenes de fondo y sus nombres clave.
 * La URL debe coincidir con el valor guardado en preferencias.
 */
export const interfaceImages = [
    { name: 'azul', url: '/assets/fondo_azul_c.jpg' }, 
    { name: 'gris', url: '/assets/fondo_gris_c.jpg' },
    { name: 'morado', url: '/assets/fondo_morado_c.jpg' },
    { name: 'rosa', url: '/assets/fondo_rosa_c.jpg' }
];

/**
 * Carga las preferencias de interfaz guardadas en el almacenamiento local.
 * Si no hay preferencias guardadas, devuelve un objeto con valores predeterminados.
 * @returns {object} Un objeto con las preferencias de interfaz.
 */
export function cargarPreferenciasDeInterfaz() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        if (preferenciasGuardadas) {
            return JSON.parse(preferenciasGuardadas);
        }
    } catch (error) {
        console.error('Error al cargar preferencias de interfaz desde localStorage:', error);
    }
    // Preferencias predeterminadas si no hay nada guardado o hay un error
    return {
        tamanoFuente: 'medium',
        mostrarNotificaciones: true,
        // URL de la imagen de fondo predeterminada (debe coincidir con interfaceImages)
        fondoImagenUrl: '/assets/fondo_azul_c.jpg'
    };
}

/**
 * Guarda las preferencias de interfaz en el almacenamiento local.
 * @param {object} preferencias - El objeto de preferencias a guardar.
 */
export function guardarPreferencia(clave, valor) {
    const preferencias = obtenerPreferenciasActuales();
    preferencias[clave] = valor;
    try {
        localStorage.setItem('interfazPreferencias', JSON.stringify(preferencias));
        aplicarPreferencias(preferencias); // Aplicar inmediatamente el cambio
    } catch (error) {
        console.error('Error al guardar preferencias de interfaz en localStorage:', error);
    }
}

/**
 * Obtiene las preferencias de interfaz actuales (cargándolas si es necesario).
 * @returns {object} Las preferencias de interfaz actuales.
 */
export function obtenerPreferenciasActuales() {
    return cargarPreferenciasDeInterfaz();
}

/**
 * Obtiene el nombre corto de la imagen de fondo ('azul', 'gris', etc.) a partir de su URL.
 * @param {string} url - La URL completa de la imagen.
 * @returns {string|null} El nombre de la imagen o null si no se encuentra.
 */
function obtenerNombreDeFondo(url) {
    const imagen = interfaceImages.find(img => img.url === url);
    return imagen ? imagen.name : null;
}


/**
 * Aplica las preferencias de interfaz al DOM.
 * @param {object} preferencias - El objeto de preferencias a aplicar.
 */
export function aplicarPreferencias(preferencias) {
    const body = document.body;
    const fondoActualUrl = preferencias.fondoImagenUrl;
    
    // Eliminar todas las clases de fondo anteriores para preparar el cambio
    interfaceImages.forEach(img => {
        body.classList.remove(`fondo-${img.name}`);
    });

    // Aplicar tamaño de fuente
    body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
    body.classList.add(`fuente-${preferencias.tamanoFuente}`);

    // Aplicar imagen de fondo y clase de contraste
    if (fondoActualUrl) {
        body.style.backgroundImage = `url('${fondoActualUrl}')`;
        body.style.backgroundSize = 'cover';
        body.style.backgroundRepeat = 'no-repeat';
        body.style.backgroundPosition = 'center center';
        body.style.backgroundAttachment = 'fixed'; 

        // 🔑 CLAVE: Obtener el nombre del fondo y aplicar la clase al body
        const nombreDeFondo = obtenerNombreDeFondo(fondoActualUrl);
        if (nombreDeFondo) {
            body.classList.add(`fondo-${nombreDeFondo}`);
        }
    } else {
        body.style.backgroundImage = 'none'; // Quitar imagen si no hay URL
    }

    console.log('Preferencias de interfaz aplicadas:', preferencias);
}

// Auto-carga y aplicación de preferencias al cargar la página
document.addEventListener('DOMContentLoaded', () => {
    const preferenciasIniciales = cargarPreferenciasDeInterfaz();
    aplicarPreferencias(preferenciasIniciales);
});