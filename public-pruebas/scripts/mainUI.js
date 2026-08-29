// mainUI.js - Módulo central para elementos de UI compartidos

import { aplicarPreferencias, guardarPreferencia, obtenerPreferenciasActuales, interfaceImages } from './sInterfaz.js';

// Re-exportamos 'interfaceImages' para que otros módulos que importen mainUI.js también puedan usarla.
export { interfaceImages };

/**
 * Plantilla HTML para el panel de preferencias.
 * Usar una plantilla de texto aquí nos permite inyectarla dinámicamente en cualquier página.
 */
const panelPreferenciasHTML = `
    <div id="preferenciasInterfaz" class="preferencias-interfaz-panel" style="display: none;">
        <h2>Preferencias de Interfaz</h2>
        <div>
            <input type="checkbox" id="temaOscuroCheckbox">
            <label for="temaOscuroCheckbox">Activar Tema Oscuro</label>
        </div>
        <div>
            <label for="tamanoFuenteSelect">Tamaño de Fuente:</label>
            <select id="tamanoFuenteSelect">
                <option value="small">Pequeño</option>
                <option value="medium">Mediano</option>
                <option value="large">Grande</option>
            </select>
        </div>
        <h3>Seleccionar Fondo de Pantalla:</h3>
        <div id="fondoImagenOpciones" class="fondo-imagen-opciones"></div>
        <button id="cerrarPreferencias">Cerrar</button>
    </div>
`;

/**
 * Inyecta el panel de preferencias en el body y configura sus eventos.
 */
function inicializarPanelPreferencias() {
    // 1. Inyectar el HTML en el body
    document.body.insertAdjacentHTML('beforeend', panelPreferenciasHTML);

    // 2. Obtener referencias a los elementos recién creados
    const settingsButton = document.getElementById('settings-button');
    const panel = document.getElementById('preferenciasInterfaz');
    const cerrarPreferenciasBtn = document.getElementById('cerrarPreferencias');
    const temaOscuroCheckbox = document.getElementById('temaOscuroCheckbox');
    const tamanoFuenteSelect = document.getElementById('tamanoFuenteSelect');
    const fondoImagenOpciones = document.getElementById('fondoImagenOpciones');

    // 3. Lógica para mostrar/ocultar el panel
    if (settingsButton && panel) {
        settingsButton.addEventListener('click', () => {
            panel.style.display = 'block';
        });
    }
    if (cerrarPreferenciasBtn) {
        cerrarPreferenciasBtn.addEventListener('click', () => {
            panel.style.display = 'none';
        });
    }

    // 4. Cargar y aplicar preferencias actuales a los controles del panel
    const preferencias = obtenerPreferenciasActuales();
    if (temaOscuroCheckbox) temaOscuroCheckbox.checked = preferencias.temaOscuro;
    if (tamanoFuenteSelect) tamanoFuenteSelect.value = preferencias.tamanoFuente;

    // 5. Configurar eventos para guardar cambios
    if (temaOscuroCheckbox) {
        temaOscuroCheckbox.addEventListener('change', (e) => {
            guardarPreferencia('temaOscuro', e.target.checked);
        });
    }
    if (tamanoFuenteSelect) {
        tamanoFuenteSelect.addEventListener('change', (e) => {
            guardarPreferencia('tamanoFuente', e.target.value);
        });
    }

    // 6. Llenar opciones de fondo de pantalla
    if (fondoImagenOpciones) {
        interfaceImages.forEach(image => {
            const img = document.createElement('img');
            img.src = image.url;
            img.classList.add('fondo-opcion');
            img.dataset.name = image.name; // Guardar el nombre para referencia
            if (image.url === preferencias.fondoImagenUrl) {
                img.classList.add('seleccionado');
            }
            img.addEventListener('click', () => {
                guardarPreferencia('fondoImagenUrl', image.url);
                document.querySelectorAll('.fondo-opcion').forEach(i => i.classList.remove('seleccionado'));
                img.classList.add('seleccionado');
            });
            fondoImagenOpciones.appendChild(img);
        });
    }
}

// Inicializamos todo cuando el DOM esté listo.
document.addEventListener('DOMContentLoaded', () => {
    const preferencias = obtenerPreferenciasActuales();
    aplicarPreferencias(preferencias);
    inicializarPanelPreferencias();
});