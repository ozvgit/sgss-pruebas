// =======================================================
// 1. Importaciones de Firebase, configuración y Paginación
// =======================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, get, query, orderByChild, equalTo } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { firebaseConfig } from '../../scripts/sConfig.js'; 

// Importaciones de módulos locales
import { sessionManager } from '../../scripts/sesionManager.js';
import { mostrarAlerta } from '../../scripts/sUtils.js'; 
import {
    avanzarPagina,
    retrocederPagina,
    renderPagination,
    ELEMENTOS_POR_TIPO
} from '../../scripts/Paginacion.js'; // Ruta de tu archivo paginacion.js
import { interfaceImages } from '../../scripts/mainUI.js';

// Inicialización de Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app); 

const volverMenuCallback = () => {
    console.log('Volviendo al menú anterior...');
    sessionManager.manejarSesionCerrada(); 
};

// ⭐️ URL DE TU CLOUD FUNCTION DE REPORTE ⭐️
const REPORT_CLOUD_FUNCTION_URL = "https://us-central1-sgss-corporativo1616.cloudfunctions.net/generarReporteVisitas";

// =======================================================
// 2. DECLARACIÓN DE VARIABLES DE ESTADO Y DOM
// =======================================================

let currentUserId = null; 

// --- DOM Preferencias y Sesión ---
const tituloPrincipalElement = document.getElementById('tituloPrincipal');
const timerDisplay = document.getElementById('timer-value');

// --- DOM REPORTES ---
let seccionCrud;
let seccionReporte;
let formularioReporte;
let filtroFraccionamiento;
let filtroResidenteInput; // ⭐️ DOM DEL NUEVO INPUT ⭐️
let residentesList;       // ⭐️ DOM DEL NUEVO DATALIST ⭐️
let filtroFechaInicio;
let filtroFechaFin;
let reporteBody;
let btnFlotanteVolverReporte;
let btnFlotanteExportarExcel;

// --- Controles de Paginación ---
let prevPageBtn;
let nextPageBtn;

// --- Variables de Estado del Reporte ---
let currentPage = 1;
const pageSize = ELEMENTOS_POR_TIPO['reporte'] || 10; 
let totalPages = 1;
let currentReporteData = []; 
let currentReporteFilters = {}; 
let totalCounts = {}; 

let allResidentesData = {}; // ⭐️ MAPEO { Nombre de Display: ID de Firebase } ⭐️

// =======================================================
// 2.1. PREFERENCIAS DE INTERFAZ
// =======================================================
const defaultBackgroundUrl = interfaceImages.length > 0 ? interfaceImages[0].url : '';

function obtenerPreferenciasActuales() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        if (preferenciasGuardadas) {
            return { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) };
        }
    } catch (error) {
        console.error('Error al cargar preferencias de interfaz desde localStorage:', error);
    }
    return getDefaultPreferences();
}

function getDefaultPreferences() {
    return {
        temaOscuro: false,
        tamanoFuente: 'medium',
        mostrarNotificaciones: true,
        fondoImagenUrl: defaultBackgroundUrl,
        logoTitleContainerColor: 'transparent'
    };
}

function aplicarPreferencias(preferencias) {
    const body = document.body;

    if (preferencias.temaOscuro) {
        body.classList.add('tema-oscuro');
    } else {
        body.classList.remove('tema-oscuro');
    }

    body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
    body.classList.add(`fuente-${preferencias.tamanoFuente}`);

    if (preferencias.fondoImagenUrl) {
        body.style.backgroundImage = `url('${preferencias.fondoImagenUrl}')`;
        body.style.backgroundSize = 'cover';
        body.style.backgroundRepeat = 'no-repeat';
        body.style.backgroundPosition = 'center center';
        body.style.backgroundAttachment = 'fixed';
    } else {
        body.style.backgroundImage = 'none';
    }

    if (tituloPrincipalElement) {
        tituloPrincipalElement.style.backgroundColor = preferencias.logoTitleContainerColor || 'transparent';
    }
}

// =======================================================
// 3. LÓGICA DE REPORTE
// =======================================================

/**
 * Valida que el rango de fechas no exceda los 7 días (límite de retención).
 * @returns {boolean} True si el rango es válido.
 */
function validarRangoReporte() {
    // ... (Tu código de validarRangoReporte sin cambios)
    const startStr = filtroFechaInicio.value;
    const endStr = filtroFechaFin.value;

    if (!startStr || !endStr) {
        mostrarAlerta({
            title: 'Filtros Incompletos', 
            text: 'Debe seleccionar tanto la fecha de inicio como la final.', 
            icon: 'warning'
        });
        return false;
    }

    const startDate = new Date(startStr + 'T00:00:00'); 
    const endDate = new Date(endStr + 'T23:59:59'); 

    if (startDate > endDate) {
        mostrarAlerta({
            title: 'Rango Inválido', 
            text: 'La fecha de inicio no puede ser posterior a la fecha final.', 
            icon: 'error'
        });
        return false;
    }

    const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1; 
    
    if (diffDays > 7) { 
        mostrarAlerta({
            title: 'Límite Excedido', 
            text: `El periodo máximo para el reporte es de 7 días. Su rango es de ${diffDays} días.`, 
            icon: 'error'
        });
        return false;
    }
    
    return true;
}

/**
 * Carga los fraccionamientos desde Firebase y llena el select correspondiente.
 */
async function loadFraccionamientos() {
    if (!filtroFraccionamiento || !formularioReporte) {
        console.error('ERROR DOM: Elementos de filtro de fraccionamiento o formulario no encontrados.');
        return; 
    }
    
    try {
        const fraccionamientosRef = ref(database, 'sgss/catalogos/zonas_habitacionales'); 
        const snapshot = await get(fraccionamientosRef);
        
        if (snapshot.exists()) {
            const data = snapshot.val();
            filtroFraccionamiento.innerHTML = '<option value="">-- Seleccione un Fraccionamiento --</option>';
            
            Object.keys(data).forEach(key => {
                const option = document.createElement('option');
                option.value = key; 
                option.textContent = data[key].nombre || key; 
                filtroFraccionamiento.appendChild(option);
            });

            formularioReporte.style.display = 'flex'; 

        } else {
            filtroFraccionamiento.innerHTML = '<option value="">-- No hay fraccionamientos disponibles --</option>';
            formularioReporte.style.display = 'flex';
        }
        
    } catch (error) {
        console.error('Error cargando fraccionamientos:', error);
        mostrarAlerta({
            title: 'Error de Carga', 
            text: `No se pudieron obtener los fraccionamientos. Verifique su conexión y permisos. Detalles: ${error.message}`, 
            icon: 'error'
        });
    }
}

/**
 * ⭐️ FUNCIÓN NUEVA: Carga los residentes para el autocompletado, filtrados por Fraccionamiento. ⭐️
 * Se llama cuando cambia el valor de 'filtroFraccionamiento'.
 */
async function loadResidentes() {
    const fraccionamientoId = filtroFraccionamiento.value;
    residentesList.innerHTML = ''; // Limpiar opciones anteriores
    allResidentesData = {}; // Limpiar datos anteriores
    
    if (!fraccionamientoId) {
        filtroResidenteInput.disabled = true;
        filtroResidenteInput.value = '';
        filtroResidenteInput.placeholder = "Seleccione un Fraccionamiento primero";
        return;
    }

    filtroResidenteInput.disabled = false;
    filtroResidenteInput.placeholder = "Cargando Residentes...";
    filtroResidenteInput.value = ''; // Limpiar input al cambiar fraccionamiento

    try {
        // ⭐️ OPTIMIZACIÓN: Usar Query para traer SOLO los residentes de este fraccionamiento ⭐️
        const residentesRef = ref(database, 'sgss/residentes');
        const q = query(residentesRef, orderByChild('zona_habitacional_id'), equalTo(fraccionamientoId));
        const snapshot = await get(q);
        
        if (snapshot.exists()) {
            let count = 0;

            snapshot.forEach(childSnapshot => {
                    const residente = childSnapshot.val();
                    const userId = childSnapshot.key;

                    const option = document.createElement('option');
                    
                    // Formato de visualización: Nombre (Residencia)
                    const displayValue = `${residente.nombre || 'Nombre Desconocido'} (${residente.residencia || 'S/N'})`;
                    
                    option.value = displayValue; // El valor que se muestra en la lista
                    residentesList.appendChild(option);
                    
                    // Almacenamos el mapeo NombreDisplay -> ID para usarlo en el formulario
                    allResidentesData[displayValue] = userId; 
                    
                    count++;
            });

            filtroResidenteInput.placeholder = `Se encontraron ${count} residentes. Comience a teclear...`;

        } else {
            filtroResidenteInput.placeholder = "-- No se encontraron residentes en este fraccionamiento --";
        }
        
    } catch (error) {
        console.error('Error cargando residentes:', error);
        filtroResidenteInput.placeholder = "Error al cargar residentes.";
        mostrarAlerta({
            title: 'Error de Carga', 
            text: `No se pudieron obtener los residentes. Detalles: ${error.message}`, 
            icon: 'error'
        });
    }
}

/**
 * Llama a la Cloud Function para generar el reporte de una página específica.
 * @param {Object} filters - Los filtros de búsqueda.
 * @param {number} page - La página a solicitar.
 */
async function fetchReporteData(filters, page) {
    // ... (Tu código de fetchReporteData sin cambios)
    mostrarAlerta({
        title: 'Generando Reporte...',
        text: `Consultando página ${page}.`,
        icon: 'info',
        internalShowLoading: true, 
        showConfirmButton: false
    });
    
    try {
        const payload = {
            ...filters,
            page: page,
            pageSize: pageSize
        };

        const response = await fetch(REPORT_CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        Swal.close();

        if (response.ok && result.success) {
            currentReporteData = result.data || [];
            currentPage = page;
            totalPages = result.totalPages || 1;
            totalCounts = result.totalCounts || {}; 
            
            renderReporteTable(currentReporteData, totalCounts);
            updatePaginationControls(currentPage, totalPages);
            
            mostrarAlerta({
                title: 'Reporte Generado', 
                text: `Página ${currentPage} de ${totalPages} cargada.`, 
                icon: 'success', 
                timer: 2000
            });
        } else {
            const message = result.message || 'Error desconocido al generar el reporte.';
            mostrarAlerta({
                title: 'Error de Reporte', 
                text: message, 
                icon: 'error'
            });
            renderReporteTable([], {});
            updatePaginationControls(1, 1);
        }
    } catch (error) {
        Swal.close();
        console.error('Error al llamar a la Cloud Function de Reporte:', error);
        mostrarAlerta({
            title: 'Error de Comunicación', 
            text: 'No se pudo conectar con el servidor para generar el reporte.', 
            icon: 'error'
        });
        renderReporteTable([], {});
        updatePaginationControls(1, 1);
    }
}

/**
 * Dibuja los resultados en la tabla.
 * @param {Array} data - Datos de la página actual (ya agrupados por residente).
 * @param {Object} totals - Totales consolidados.
 */
function renderReporteTable(data, totals) {
    // 🛑 AJUSTADO: 6 COLUMNAS: Residente (1) + Cuentas (4) + Total Calculado (1) 🛑
    const COLUMNS_COUNT = 6; 
    reporteBody.innerHTML = '';
    
    // Usamos qrsUsados para checar si hay algún dato en la página
    if (data.length === 0 && (totals.qrsUsados === undefined || totals.qrsUsados === 0)) {
        // Colspan ajustado a 6
        reporteBody.innerHTML = `<tr><td colspan="${COLUMNS_COUNT}" style="text-align: center; color: #aaa;">No se encontraron visitas para los criterios seleccionados.</td></tr>`;
    } else {
        data.forEach(item => {
            const row = reporteBody.insertRow();
            
            // ⭐️ NUEVO: Evento para expandir/colapsar en vista móvil (Acordeón) ⭐️
            row.onclick = function() {
                this.classList.toggle('expanded');
            };
            
            // 1. Residente 
            row.insertCell().textContent = item.residente || 'N/A'; // Columna 1
            
            // --- Obtención y Creación de Celdas (Columnas 2, 3, 4, 5) ---
            
            // QR Usados
            let cellUsados = row.insertCell();
            const usados = item.qrsUsados || 0;
            cellUsados.textContent = usados;
            cellUsados.style.textAlign = 'center'; 

            // QR Sin Uso
            let cellNoUsados = row.insertCell();
            const noUsados = item.qrsNoUsados || 0;
            cellNoUsados.textContent = noUsados;
            cellNoUsados.style.textAlign = 'center';

            // QR en Proceso
            let cellEnProceso = row.insertCell();
            const enProceso = item.qrsEnProceso || 0;
            cellEnProceso.textContent = enProceso;
            cellEnProceso.style.textAlign = 'center';
            
            // ⭐️ QR Programados Futuros (Coincide con <th> QR Programados </th>) ⭐️
            let cellFuturos = row.insertCell();
            const futuros = item.qrsProgramadosFuturos || 0;
            cellFuturos.textContent = futuros; 
            cellFuturos.style.textAlign = 'center';

            // ⭐️ COLUMNA 6: TOTAL CALCULADO ⭐️
            let cellTotal = row.insertCell();
            // Suma las 4 métricas que se muestran: Usados + Sin Uso + En Proceso + Programados Futuros
            const totalCalculado = usados + noUsados + enProceso + futuros; 
            cellTotal.textContent = totalCalculado;
            cellTotal.style.textAlign = 'center';
            cellTotal.style.fontWeight = 'bold';
        });
    }

    // --- Lógica de Títulos (sin cambios) ---
    const fraccSelect = document.getElementById('filtroFraccionamiento');
    const fraccName = fraccSelect.options[fraccSelect.selectedIndex].text;
    const isFilteredByFracc = !!currentReporteFilters.fraccionamiento;
    
    // Título de Fraccionamiento
    document.getElementById('tituloFraccionamiento').textContent = 
        isFilteredByFracc ? ` (Fracc: ${fraccName.replace('-- Seleccione un Fraccionamiento --', 'Todos')})` : ' (Todos los Fraccionamientos)';

    // Título de Período de Visita
    document.getElementById('tituloPeriodo').textContent = 
        ` (${currentReporteFilters.fechaInicio} al ${currentReporteFilters.fechaFin})`;
}

/**
 * Actualiza la visualización de los controles de paginación.
 */
function updatePaginationControls(page, total) {
    // ... (Tu código de updatePaginationControls sin cambios)
    const hayPaginaAnterior = page > 1;
    const hayPaginaSiguiente = page < total;
    
    renderPagination(total, page, hayPaginaAnterior, hayPaginaSiguiente);
}

/**
 * ⭐️ FUNCIÓN CLAVE: Maneja el envío del formulario de reporte (ACTUALIZADA)
 */
async function handleReporteFormSubmit(e) {
    e.preventDefault();
    
    if (!validarRangoReporte()) return;
    
    // Obtener el valor tecleado en el input
    const residenteInputText = filtroResidenteInput.value.trim();
    let residenteId = null;

    if (residenteInputText) {
        // ⭐️ Buscar el ID real del residente usando el mapeo NombreDisplay -> ID ⭐️
        residenteId = allResidentesData[residenteInputText];
        
        if (!residenteId) {
             // Si el texto no coincide con una opción válida, se asume 'Todos' o se previene el envío.
             // Aquí optamos por notificar, pero el reporte seguirá con residenteId = null si el input es vacío.
             mostrarAlerta({
                title: 'Residente No Encontrado', 
                text: 'El nombre tecleado no coincide con un residente válido. Se buscará por todos.', 
                icon: 'info'
            });
        }
    }
    
    currentReporteFilters = {
        fraccionamiento: filtroFraccionamiento.value,
        residente: residenteId, // Envía el ID de Firebase (o null si no se seleccionó)
        fechaInicio: filtroFechaInicio.value,
        fechaFin: filtroFechaFin.value
    };
    
    currentPage = 1; 
    await fetchReporteData(currentReporteFilters, currentPage);
}

// ⭐️ FUNCIONES DE NAVEGACIÓN DE PÁGINA ⭐️
async function goToPrevPage() {
    // ... (Tu código de goToPrevPage)
    if (currentPage > 1) {
        await fetchReporteData(currentReporteFilters, currentPage - 1);
    }
}

async function goToNextPage() {
    // ... (Tu código de goToNextPage)
    if (currentPage < totalPages) {
        await fetchReporteData(currentReporteFilters, currentPage + 1);
    }
}

/**
 * Exporta los datos de la tabla a Excel (Controla el Modo Rápido vs. Background).
 */
function exportTableToExcel() {
    // ... (Tu código de exportTableToExcel)
    if (currentReporteData.length === 0 && totalCounts.qrsGenerados == 0) {
        mostrarAlerta({
            title: 'Sin Datos', 
            text: 'No hay datos de reporte para exportar.', 
            icon: 'warning'
        });
        return;
    }

    Swal.fire({
        title: 'Opciones de Exportación',
        text: '¿Desea exportar solo la **página actual** o **todos los resultados** del rango de 7 días? El reporte completo se genera en segundo plano.',
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Exportar Todo el Reporte', 
        cancelButtonText: 'Exportar Solo Página Actual', 
        showDenyButton: true,
        denyButtonText: 'Cancelar'
    }).then(async (result) => {
        if (result.isConfirmed) {
            await downloadFullReportBackground(currentReporteFilters);
        } else if (result.dismiss === Swal.DismissReason.cancel) {
            exportDataToExcel(currentReporteData, "Reporte_Pagina_Actual");
        }
    });
}

/**
 * ⭐️ FUNCIÓN MODIFICADA PARA MODO BACKGROUND ⭐️
 * Llama a la Cloud Function para iniciar el reporte completo en segundo plano (BACKGROUND).
 */
async function downloadFullReportBackground(filters) {
    // ... (Tu código de downloadFullReportBackground)
    mostrarAlerta({
        title: 'Iniciando Exportación...',
        text: 'La generación del archivo ha comenzado. Recibirás una notificación o email cuando esté listo.',
        icon: 'info',
        internalShowLoading: true,
        showConfirmButton: false 
    });

    try {
        const payload = {
            ...filters,
            userId: currentUserId,
            exportFull: true 
        };

        const response = await fetch(REPORT_CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        Swal.close();

        if ((response.status === 202 || response.ok) && result.success) {
            mostrarAlerta({
                title: 'Tarea Iniciada ⏳', 
                text: result.message || 'La exportación completa ha sido iniciada. Te avisaremos cuando esté lista.', 
                icon: 'success', 
                timer: 5000
            });
        } else {
            const message = result.message || `Error (${response.status}) al solicitar la exportación.`;
            mostrarAlerta({
                title: 'Error de Exportación', 
                text: message, 
                icon: 'error'
            });
        }
    } catch (error) {
        Swal.close();
        console.error('Error al llamar a la Cloud Function de Exportación:', error);
        mostrarAlerta({
            title: 'Error de Comunicación', 
            text: 'Fallo al solicitar la exportación al servidor.', 
            icon: 'error'
        });
    }
}

/**
 * Convierte un array de objetos a CSV y fuerza la descarga (solo 5 columnas).
 */
function exportDataToCsv(data, filename) {
    if (data.length === 0) return;

    // 🛑 Modificación de Encabezados (5 columnas: Residente y 4 Cuentas) 🛑
    const headers = ["Residente", "QR Usados", "QR Sin Uso", "QR En Proceso", "QR Programados Futuros"];
    
    // 🛑 Modificación de Claves (5 columnas: Residente y 4 Cuentas) 🛑
    const keys = ["residente", "qrsUsados", "qrsNoUsados", "qrsEnProceso", "qrsProgramadosFuturos"];
    
    let csv = headers.join(',') + '\n';
    
    data.forEach(row => {
        const rowData = keys.map(key => {
            let value = row[key] || 0;
            // Manejo básico de comas y comillas
            value = String(value).replace(/"/g, '""'); 
            if (value.includes(',')) value = `"${value}"`;
            return value;
        });
        csv += rowData.join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

/**
 * Exporta los datos a un archivo compatible con Excel (.xls) incluyendo el TOTAL.
 */
function exportDataToExcel(data, filename) {
    if (data.length === 0) return;

    // 1. Encabezados con la nueva columna "Total"
    const headers = ["Residente", "QR Usados", "QR Sin Uso", "QR En Proceso", "QR Programados Futuros", "Total General"];
    
    // 2. Construir el contenido en formato HTML Table (el truco más confiable para .xls sin librerías)
    // Esto asegura que Excel respete las celdas y los acentos perfectamente.
    let html = `
        <meta charset="utf-8">
        <table border="1">
            <thead>
                <tr style="background-color: #f2f2f2;">
                    ${headers.map(h => `<th>${h}</th>`).join('')}
                </tr>
            </thead>
            <tbody>
    `;

    data.forEach(row => {
        const usados = row.qrsUsados || 0;
        const noUsados = row.qrsNoUsados || 0;
        const enProceso = row.qrsEnProceso || 0;
        const futuros = row.qrsProgramadosFuturos || 0;
        const total = usados + noUsados + enProceso + futuros;

        html += `
            <tr>
                <td>${row.residente || 'N/A'}</td>
                <td style="text-align: center;">${usados}</td>
                <td style="text-align: center;">${noUsados}</td>
                <td style="text-align: center;">${enProceso}</td>
                <td style="text-align: center;">${futuros}</td>
                <td style="text-align: center; font-weight: bold;">${total}</td>
            </tr>
        `;
    });

    html += `</tbody></table>`;

    // 3. Crear el Blob con tipo Excel
    const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    
    // 4. Configurar la descarga con extensión .xls
    const link = document.createElement("a");
    const fecha = new Date().toISOString().slice(0, 10);
    
    link.setAttribute("href", url);
    link.setAttribute("download", `${filename}_${fecha}.xls`); // <--- Extensión Excel
    link.style.visibility = 'hidden';
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}
// =======================================================
// 4. INICIALIZACIÓN Y ASIGNACIÓN DE EVENTOS (ACTUALIZADO)
// =======================================================

function initializeDomElements() {
    // --- Reporte Elements ---
    seccionCrud = document.getElementById('seccion-crud');
    seccionReporte = document.getElementById('seccion-reporte');
    formularioReporte = document.getElementById('formularioReporte');
    filtroFraccionamiento = document.getElementById('filtroFraccionamiento');
    filtroResidenteInput = document.getElementById('filtroResidenteInput'); // ⭐️ NUEVA REFERENCIA ⭐️
    residentesList = document.getElementById('residentes-list');         // ⭐️ NUEVA REFERENCIA ⭐️
    filtroFechaInicio = document.getElementById('filtroFechaInicio');
    filtroFechaFin = document.getElementById('filtroFechaFin');
    reporteBody = document.getElementById('reporteBody');
    btnFlotanteVolverReporte = document.getElementById('btnFlotanteVolverReporte');
    btnFlotanteExportarExcel = document.getElementById('btnFlotanteExportarExcel');
    
    // ⭐️ Elementos de Paginación ⭐️
    prevPageBtn = document.getElementById('prevPageBtn');
    nextPageBtn = document.getElementById('nextPageBtn');
}

function setupEventListeners() {
    // --- Reporte Events ---
    if (formularioReporte) {
        formularioReporte.addEventListener('submit', handleReporteFormSubmit);
    }
    
    if (btnFlotanteExportarExcel) {
        btnFlotanteExportarExcel.addEventListener('click', exportTableToExcel);
    }
    
    if (btnFlotanteVolverReporte) {
        btnFlotanteVolverReporte.addEventListener('click', volverMenuCallback);
    }
    
    // ⭐️ NUEVO EVENTO: Carga los residentes al seleccionar un fraccionamiento ⭐️
    if (filtroFraccionamiento) {
        filtroFraccionamiento.addEventListener('change', loadResidentes);
    }

    // ⭐️ Eventos de Paginación ⭐️
    if (prevPageBtn) {
        prevPageBtn.addEventListener('click', goToPrevPage);
    }
    if (nextPageBtn) {
        nextPageBtn.addEventListener('click', goToNextPage);
    }
}

// =======================================================
// 5. FUNCIÓN PRINCIPAL DE INICIO
// =======================================================

function initializeReportApp() { 
    initializeDomElements();
    setupEventListeners();

    // Aplicar preferencias de interfaz
    aplicarPreferencias(obtenerPreferenciasActuales());
    
    if (seccionCrud) seccionCrud.style.display = 'none';
    if (seccionReporte) seccionReporte.style.display = 'block';

    updatePaginationControls(1, 1);
    
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            currentUserId = user.uid;
            
            // Gestión de Sesión Activa
            sessionManager.registrarSesionActiva(user.uid);

            if (timerDisplay) {
                sessionManager.iniciarTemporizador(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad'));
                document.addEventListener('mousemove', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad')));
                document.addEventListener('keydown', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad')));
            }

        } else {
            try {
                const cred = await signInAnonymously(auth);
                currentUserId = cred.user.uid;
            } catch (error) {
                console.error("Fallo la autenticación anónima:", error);
                mostrarAlerta({
                    title: 'Error de Sesión', 
                    text: 'No se pudo iniciar la sesión anónima, no se cargará el reporte.', 
                    icon: 'error'
                });
                return; 
            }
        }

        // Cargar fraccionamientos después de la autenticación
        if (filtroFraccionamiento) {
            await loadFraccionamientos(); 
        }
        
        // Inicializar el campo de residentes (deshabilitado hasta seleccionar fraccionamiento)
        filtroResidenteInput.disabled = true;
    });
}

initializeReportApp();