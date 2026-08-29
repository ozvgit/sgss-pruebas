// sUtils.js

// Bloque auto-ejecutable para inyectar estilos CSS para SweetAlert2
(function() {
    // Comprobamos si el estilo ya existe para no duplicarlo
    if (!document.getElementById('customSwalStyles')) {
        const style = document.createElement('style');
        style.id = 'customSwalStyles'; // Asignar un ID para futuras comprobaciones
        style.textContent = `
            /* --- INICIO DE TUS NUEVOS ESTILOS SweetAlert2 --- */

            /* Estilos generales para el POPUP */
            .mi-alerta-fondo-rojo.swal2-popup {
                background-color: rgba(0, 0, 0, 0.8) !important; /* Negro (0,0,0) con 0.8 de opacidad */
                border: 1px solid #333 !important; /* Borde gris oscuro para que se vea en el fondo negro */
            }

            /* Estilos para el TÍTULO */
            .mi-alerta-fondo-rojo .swal2-title {
                color: #c0392b !important; /* Un rojo más oscuro para el título */
                font-size: 1.8em !important; /* Tamaño de fuente más grande */
                font-weight: bold !important; /* Negrita */
                text-shadow: 1px 1px 2px rgba(0,0,0,0.1); /* Sombra de texto ligera */
            }

            /* Estilos para el TEXTO del Mensaje */
            .mi-alerta-fondo-rojo .swal2-html-container { /* Esta es la clase para el contenedor del texto/html */
                color: #DDDDDD !important; /* Color más claro para mejor legibilidad en fondo oscuro */
                font-size: 1.1em !important; /* Tamaño de fuente ligeramente más grande */
                line-height: 1.4 !important; /* Espaciado entre líneas */
            }

            /* Estilos para los ICONOS */
            .mi-alerta-fondo-rojo .swal2-warning { /* Específico para el icono 'warning' */
                color: #e67e22 !important; /* Un naranja más vibrante para el icono de warning */
                border-color: #e67e22 !important; /* Cambia el color del borde del icono */
            }
            .mi-alerta-fondo-rojo .swal2-error { /* Añadido/Modificado: Estilo para icono de error */
                color: #e74c3c !important; /* Rojo para el icono de error */
                border-color: #e74c3c !important;
            }
            .mi-alerta-fondo-rojo .swal2-success { /* Añadido/Modificado: Estilo para icono de éxito */
                color: #27ae60 !important; /* Verde para el icono de éxito */
                border-color: #27ae60 !important;
            }
            .mi-alerta-fondo-rojo .swal2-icon {
                transform: scale(1.2); /* Hace el icono un poco más grande */
            }

            /* Estilos para el BOTÓN DE CONFIRMACIÓN */
            .mi-alerta-fondo-rojo .swal2-confirm {
                background-color: #e74c3c !important; /* Un rojo más fuerte para el botón de confirmar (default para acciones peligrosas) */
                color: white !important; /* Texto del botón blanco */
                font-weight: bold !important;
                border-radius: 5px !important; /* Bordes ligeramente redondeados */
                padding: 10px 20px !important; /* Más padding para hacerlo más grande */
                box-shadow: 0 2px 5px rgba(0,0,0,0.2); /* Sombra en el botón */
            }

            /* Estilo para el botón de confirmación al pasar el mouse (hover) */
            .mi-alerta-fondo-rojo .swal2-confirm:hover {
                background-color: #c0392b !important; /* Color más oscuro al pasar el mouse */
            }

            /* Añadido: Estilos para el BOTÓN DE CANCELAR */
            .mi-alerta-fondo-rojo .swal2-cancel {
                background-color: #3085d6 !important; /* Azul para el botón de cancelar (default para acciones seguras) */
                color: white !important;
                font-weight: bold !important;
                border-radius: 5px !important;
                padding: 10px 20px !important;
                box-shadow: 0 2px 5px rgba(0,0,0,0.2);
            }
            /* Estilo para el botón de cancelar al pasar el mouse (hover) */
            .mi-alerta-fondo-rojo .swal2-cancel:hover {
                background-color: #256bb8 !important;
            }

            /* --- FIN DE TUS NUEVOS ESTILOS SweetAlert2 --- */
        `;
        document.head.appendChild(style);
    }
})();

/**
 * Muestra una alerta personalizada usando SweetAlert2,
 * con opciones flexibles y manejo de callbacks.
 *
 * @param {object} options - Objeto de configuración para la alerta.
 * @param {string} [options.title='Mensaje'] - El título de la alerta.
 * @param {string} [options.text=''] - El texto principal de la alerta.
 * @param {string} [options.html=null] - Contenido HTML personalizado para la alerta. Si se usa, 'text' se ignora.
 * @param {'success'|'error'|'warning'|'info'|'question'} [options.icon='info'] - El icono de la alerta.
 * @param {boolean} [options.showConfirmButton=true] - Si mostrar el botón de confirmar.
 * @param {string} [options.confirmButtonText='Aceptar'] - Texto del botón de confirmar.
 * @param {number|null} [options.timer=null] - Duración en ms para que la alerta se cierre automáticamente.
 * @param {boolean} [options.showCancelButton=false] - Si mostrar el botón de cancelar.
 * @param {string} [options.cancelButtonText='Cancelar'] - Texto del botón de cancelar.
 * @param {string} [options.confirmButtonColor='#4CAF50'] - Color de fondo del botón de confirmar.
 * @param {string} [options.cancelButtonColor='#3085d6'] - Color de fondo del botón de cancelar.
 * @param {boolean} [options.allowOutsideClick=true] - Si la alerta se puede cerrar haciendo clic fuera.
 * @param {boolean} [options.allowEscapeKey=true] - Si la alerta se puede cerrar presionando ESC.
 * @param {object} [options.customClass] - Clases CSS personalizadas para elementos de SweetAlert2.
 * @param {boolean} [options.timerProgressBar=false] - Si mostrar una barra de progreso para el temporizador.
 * @param {function} [options.didOpen=null] - Función callback que se ejecuta cuando la alerta está visible.
 * @param {function} [options.didClose=null] - Función callback que se ejecuta cuando la alerta se cierra.
 * @param {boolean} [options.internalShowLoading=false] - **Propiedad interna para controlar el spinner de carga.**
 * @returns {Promise<SweetAlertResult>} Una promesa que se resuelve con el resultado de la interacción del usuario.
 */
export function mostrarAlerta(options = {}) {
    const defaultOptions = {
        title: 'Mensaje',
        text: '',
        html: null,
        icon: 'info',
        showConfirmButton: true,
        confirmButtonText: 'Aceptar',
        timer: null,
        showCancelButton: false,
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#4CAF50',
        cancelButtonColor: '#3085d6',
        allowOutsideClick: true,
        allowEscapeKey: true,
        customClass: {
            popup: 'mi-alerta-fondo-rojo'
        },
        timerProgressBar: false,
        didOpen: null,
        didClose: null,
        internalShowLoading: false // Renombramos la propiedad para evitar el warning
    };

    // Crear una copia de las opciones para no modificar directamente el objeto original de 'options'
    const finalOptions = { ...defaultOptions, ...options };

    // Extraer la propiedad interna antes de pasar las opciones a Swal.fire
    const shouldShowLoading = finalOptions.internalShowLoading;
    delete finalOptions.internalShowLoading; // Quitarla para que Swal.fire no la vea como un parámetro desconocido

    // Lógica para establecer el temporizador y el click fuera por defecto, etc.
    if (options.timer === undefined || options.timer === null) {
        if (finalOptions.icon === 'success' && !finalOptions.showCancelButton && !shouldShowLoading) {
            finalOptions.timer = 2500;
            finalOptions.allowOutsideClick = true;
            finalOptions.allowEscapeKey = true;
        } else if (
            finalOptions.icon === 'error' ||
            finalOptions.icon === 'warning' ||
            finalOptions.icon === 'info' || // <-- ¡AÑADE ESTO AQUÍ!
            finalOptions.showCancelButton ||
            shouldShowLoading
        ) {
            finalOptions.timer = null;
            finalOptions.allowOutsideClick = false;
            finalOptions.allowEscapeKey = false;
        }
    }

    finalOptions.timerProgressBar = finalOptions.timer !== null;

    if (finalOptions.icon === 'warning' && finalOptions.showCancelButton) {
        if (options.confirmButtonColor === undefined) {
             finalOptions.confirmButtonColor = '#d33';
        }
    }

    // Ajustar el `didOpen` para manejar el `Swal.showLoading()`
    const originalDidOpen = finalOptions.didOpen;
    finalOptions.didOpen = (modalElement) => {
        if (shouldShowLoading) { // Usamos la bandera interna extraída
            Swal.showLoading();
        }
        if (originalDidOpen && typeof originalDidOpen === 'function') {
            originalDidOpen(modalElement);
        }
    };

    const originalDidClose = finalOptions.didClose;
    finalOptions.didClose = () => {
        // Solo oculta si el spinner de Swal está realmente activo
        if (Swal.isLoading()) {
            Swal.hideLoading();
        }
        if (originalDidClose && typeof originalDidClose === 'function') {
            originalDidClose();
        }
    };
    return Swal.fire(finalOptions);
}

/**
 * Cierra cualquier alerta de SweetAlert2 que esté actualmente abierta.
 */
export function cerrarAlerta() {
    Swal.close();
}

/**
 * Muestra una alerta de confirmación (pregunta) usando SweetAlert2
 * y devuelve una Promesa con el resultado de la interacción del usuario.
 *
 * @param {string} title - El título de la confirmación.
 * @param {string} text - El texto de la pregunta.
 * @param {'success'|'error'|'warning'|'info'|'question'} [icon='question'] - El icono de la alerta.
 * @param {string} [confirmButtonText='Sí'] - Texto del botón de confirmar.
 * @returns {Promise<SweetAlertResult>} Una promesa que se resuelve con el resultado de la interacción.
 */
export async function mostrarConfirmacion(title, text, icon = 'question', confirmButtonText = 'Sí') {
    // Usamos mostrarAlerta, pero sobrescribiendo las opciones necesarias para la confirmación.
    // **NOTA**: Ya que mostrarAlerta usa Swal.fire y devuelve su Promise, esto funcionará.
    return mostrarAlerta({
        title: title,
        text: text,
        icon: icon,
        showConfirmButton: true,
        confirmButtonText: confirmButtonText,
        showCancelButton: true, // CLAVE: Activa el botón de cancelar
        cancelButtonText: 'Cancelar',
        allowOutsideClick: false,
        allowEscapeKey: false,
        timer: null, // Deshabilita el temporizador
        // Sobreescribir colores si el icono es 'warning' para que coincidan con la lógica que ya tienes
        confirmButtonColor: (icon === 'warning') ? '#e74c3c' : '#4CAF50', 
        cancelButtonColor: '#3085d6',
    });
}