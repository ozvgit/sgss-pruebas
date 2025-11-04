// scripts/mainUI.js

// Importar las funciones de sInterfaz.js
import { cargarPreferenciasDeInterfaz, guardarPreferenciasDeInterfaz, aplicarPreferencias, obtenerPreferenciasActuales } from './sInterfaz.js';

// Aquí debes tener tu arreglo de imágenes. Si ya lo tienes en otro archivo y lo exportas, impórtalo.
// Si no, lo defines aquí.
export const interfaceImages = [
    // Asegúrate de que esta ruta sea correcta desde la perspectiva de la página HTML
    { name: 'azul', url: '/assets/fondo_azul_c.jpg' }, 
    { name: 'gris', url: '/assets/fondo_gris_c.jpg' },
    { name: 'morado', url: '/assets/fondo_morado_c.jpg' },
    { name: 'rosa', url: '/assets/fondo_rosa_c.jpg' }
];

document.addEventListener('DOMContentLoaded', () => {
    // Referencias a los elementos del DOM
    const settingsButton = document.getElementById('settings-button');
    const preferenciasInterfazDiv = document.getElementById('preferenciasInterfaz');
    const cerrarPreferenciasButton = document.getElementById('cerrarPreferencias');
    //const temaOscuroCheckbox = document.getElementById('temaOscuroCheckbox');
    const tamanoFuenteSelect = document.getElementById('tamanoFuenteSelect');
    const fondoImagenOpcionesDiv = document.getElementById('fondoImagenOpciones');

    // Cargar y mostrar las preferencias actuales en la UI al iniciar
    const preferenciasActuales = cargarPreferenciasDeInterfaz();
    //temaOscuroCheckbox.checked = preferenciasActuales.temaOscuro;
if (tamanoFuenteSelect) {
        tamanoFuenteSelect.value = preferenciasActuales.tamanoFuente; // Línea 28 aprox. que falla
    } else {
        console.warn("Elemento 'tamanoFuenteSelect' no encontrado en el DOM. Saltando inicialización de fuente.");
    }

    // --- Lógica para el botón de ajustes (mostrar/ocultar panel) ---
    if (settingsButton) {
        settingsButton.addEventListener('click', () => {
            // Alterna la propiedad display del div de preferencias
            if (preferenciasInterfazDiv.style.display === 'none' || preferenciasInterfazDiv.style.display === '') {
                preferenciasInterfazDiv.style.display = 'block'; // Muestra el div
            } else {
                preferenciasInterfazDiv.style.display = 'none'; // Oculta el div
            }
        });
    }

    // --- Lógica para el botón de cerrar panel ---
    if (cerrarPreferenciasButton) {
        cerrarPreferenciasButton.addEventListener('click', () => {
            preferenciasInterfazDiv.style.display = 'none'; // Oculta el div
        });
    }

    // --- Generar y manejar las opciones de imagen de fondo ---
    interfaceImages.forEach(image => {
        const imgContainer = document.createElement('div');
        // Añade una clase para el estilo de selección
        imgContainer.classList.add('fondo-opcion-item'); 
        if (preferenciasActuales.fondoImagenUrl === image.url) {
            imgContainer.classList.add('selected'); // Marca la imagen actualmente seleccionada
        }

        const img = document.createElement('img');
        img.src = image.url;
        img.alt = image.name;
        
        const nameSpan = document.createElement('span');
        nameSpan.textContent = image.name;

        imgContainer.appendChild(img);
        imgContainer.appendChild(nameSpan);

        imgContainer.addEventListener('click', () => {
            const nuevasPreferencias = obtenerPreferenciasActuales();
            nuevasPreferencias.fondoImagenUrl = image.url;
            guardarPreferenciasDeInterfaz(nuevasPreferencias);
            aplicarPreferencias(nuevasPreferencias);

            // Actualizar la clase 'selected' para el borde de la imagen seleccionada
            fondoImagenOpcionesDiv.querySelectorAll('.fondo-opcion-item').forEach(container => {
                container.classList.remove('selected');
            });
            imgContainer.classList.add('selected');
        });
        fondoImagenOpcionesDiv.appendChild(imgContainer);
    });

    // --- Listeners para las preferencias existentes (Tema Oscuro, Tamaño de Fuente) ---
    /*temaOscuroCheckbox.addEventListener('change', () => {
        const nuevasPreferencias = obtenerPreferenciasActuales();
        nuevasPreferencias.temaOscuro = temaOscuroCheckbox.checked;
        guardarPreferenciasDeInterfaz(nuevasPreferencias);
        aplicarPreferencias(nuevasPreferencias);
    });*/

    tamanoFuenteSelect.addEventListener('change', () => {
        const nuevasPreferencias = obtenerPreferenciasActuales();
        nuevasPreferencias.tamanoFuente = tamanoFuenteSelect.value;
        guardarPreferenciasDeInterfaz(nuevasPreferencias);
        aplicarPreferencias(nuevasPreferencias);
    });

    // Aplicar las preferencias iniciales al cargar la página (esto ya se hace en sInterfaz.js)
    // pero es bueno que la UI refleje el estado inicial.
    aplicarPreferencias(preferenciasActuales);
});