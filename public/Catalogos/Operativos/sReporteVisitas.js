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
    ELEMENTOS_POR_TIPO,
    obtenerPaginaDeDatos,
    reiniciarPaginacionPorTipo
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
const VISITAS_EN_CURSO_URL = "https://us-central1-sgss-corporativo1616.cloudfunctions.net/obtenerVisitasEnCurso";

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
let filtroTipoReporte; // ⭐️ NUEVO FILTRO ⭐️
let filtroFraccionamiento;
let filtroResidenteInput; // ⭐️ DOM DEL NUEVO INPUT ⭐️
let residentesList;       // ⭐️ DOM DEL NUEVO DATALIST ⭐️
let filtroFechaInicio;
let filtroFechaFin;
let reporteBody;
let btnFlotanteVolverReporte;
let btnFlotanteExportarExcel;
let tableHeadRow;      // ⭐️ REFERENCIA AL ENCABEZADO DE LA TABLA ⭐️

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
    if (filtroTipoReporte && filtroTipoReporte.value === 'en_curso') {
        return true; // No validar fechas para reporte en curso
    }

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
    const endDate = new Date(endStr + 'T00:00:00'); 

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
*/
async function loadFraccionamientos() {
    if (!filtroFraccionamiento || !formularioReporte) return;
    
    try {
        const fraccionamientosRef = ref(database, 'sgss/catalogos/zonas_habitacionales'); 
        const snapshot = await get(fraccionamientosRef);
        
        if (snapshot.exists()) {
            const data = snapshot.val();
            filtroFraccionamiento.innerHTML = '<option value="">-- Seleccione un Fraccionamiento --</option>';
            
            Object.keys(data).forEach(key => {
                const fracc = data[key];
                const option = document.createElement('option');
                
                // ✅ CORRECCIÓN: Usamos la KEY (ID) como valor para que coincida con el backend y la carga de residentes
                option.value = key; 
                option.textContent = fracc.nombre; 
                
                filtroFraccionamiento.appendChild(option);
            });
            formularioReporte.style.display = 'flex'; 
        }
    } catch (error) {
        console.error('Error cargando fraccionamientos:', error);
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
/*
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

        // ⭐️ SELECCIÓN DINÁMICA DE URL SEGÚN EL TIPO DE REPORTE ⭐️
        const url = (filters.tipoReporte === 'en_curso') ? VISITAS_EN_CURSO_URL : REPORT_CLOUD_FUNCTION_URL;

        const response = await fetch(url, {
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
async function fetchReporteData(filters, page) {
    currentReporteData = [];
    reporteBody.innerHTML = '<tr><td colspan="6" style="text-align: center;">Cargando datos...</td></tr>';
    
    mostrarAlerta({
        title: 'Generando Reporte...',
        text: `Consultando datos del servidor...`,
        icon: 'info',
        internalShowLoading: true, 
        showConfirmButton: false
    });
    
    try {
        // ⭐️ CORRECCIÓN: Preparar payload específico.
        // Si es 'en_curso', el backend espera el NOMBRE del fraccionamiento, no el ID.
        let payloadFilters = { ...filters };

        if (filters.tipoReporte === 'en_curso' && filters.fraccionamiento) {
            const selectElement = document.getElementById('filtroFraccionamiento');
            if (selectElement) {
                const option = Array.from(selectElement.options).find(o => o.value === filters.fraccionamiento);
                if (option) {
                    payloadFilters.fraccionamiento = option.textContent.trim();
                }
            }
        }

        const payload = { ...payloadFilters, page: page, pageSize: pageSize };
        const url = (filters.tipoReporte === 'en_curso') ? VISITAS_EN_CURSO_URL : REPORT_CLOUD_FUNCTION_URL;

        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        Swal.close();

        if (response.ok && result.success) {
            let datosProcesados = [];
            const rawData = result.data || [];

            // ⭐️ LÓGICA DIFERENCIADA SEGÚN EL REPORTE ⭐️
            if (filters.tipoReporte === 'en_curso') {
                // APLANAR: El JSON que me mostraste viene agrupado por residente {r0: {...}, rg2: {...}}
                if (rawData && typeof rawData === 'object' && !Array.isArray(rawData)) {
                    Object.keys(rawData).forEach(residenteKey => {
                        const visitasDelResidente = rawData[residenteKey];
                        Object.keys(visitasDelResidente).forEach(visitaId => {
                            const v = visitasDelResidente[visitaId];
                            // Agregamos a la lista solo si coincide con el fraccionamiento
                            // Esto arregla tu problema de que "Villas" se cole en "Real Granada"
                            if (!filters.fraccionamiento || v.fraccionamiento === filters.fraccionamiento) {
                                datosProcesados.push({
                                    ...v,
                                    qrId: visitaId
                                });
                            }
                        });
                    });
                } else {
                    datosProcesados = rawData;
                }
            } else {
                // REPORTE NORMAL (Resumen por residente)
                // Aquí el servidor suele mandar ya un Array de estadísticas. 
                // No lo aplanamos, solo lo asignamos.
                datosProcesados = Array.isArray(rawData) ? rawData : Object.values(rawData);
            }

            // 2. Paginación Local
            const resultadoPaginado = obtenerPaginaDeDatos('reporte', datosProcesados);

            // 3. Estado Global
            currentReporteData = datosProcesados; 
            currentPage = resultadoPaginado.paginaActual;
            totalPages = resultadoPaginado.totalPaginas;
            totalCounts = result.totalCounts || {}; 
            
            // 4. Render
            renderReporteTable(resultadoPaginado.items, totalCounts);
            
            renderPagination(
                resultadoPaginado.totalPaginas, 
                resultadoPaginado.paginaActual, 
                resultadoPaginado.hayPaginaAnterior, 
                resultadoPaginado.hayPaginaSiguiente
            );
            
            mostrarAlerta({
                title: 'Reporte Generado', 
                text: `Mostrando ${datosProcesados.length} resultados.`, 
                icon: 'success', 
                timer: 2000
            });
        } else {
            // ... maneja el error igual que antes
        }
    } catch (error) {
        // ... maneja el catch igual que antes
    }
}
*/
async function fetchReporteData(filters, page) {
    currentReporteData = [];
    reporteBody.innerHTML = '<tr><td colspan="6" style="text-align: center;">Cargando...</td></tr>';
    
    try {
        const payload = { ...filters, page: page, pageSize: pageSize };
        const url = (filters.tipoReporte === 'en_curso') ? VISITAS_EN_CURSO_URL : REPORT_CLOUD_FUNCTION_URL;

        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await response.json();

        if (response.ok && result.success) {
            let datosProcesados = [];
            const rawData = result.data || [];
            const filtroActivo = filters.fraccionamiento ? String(filters.fraccionamiento).trim() : null;

            if (filters.tipoReporte === 'en_curso') {
                // 1. RECORRIDO PLANO (El backend devuelve un array para 'en_curso')
                
                // ✅ CORRECCIÓN: Para 'en_curso', necesitamos el NOMBRE del fraccionamiento para filtrar localmente,
                // ya que 'filtroActivo' ahora es un ID.
                let nombreFraccionamientoFiltro = null;
                if (filtroActivo) {
                    const selectElement = document.getElementById('filtroFraccionamiento');
                    if (selectElement) {
                        const option = Array.from(selectElement.options).find(o => o.value === filtroActivo);
                        if (option) nombreFraccionamientoFiltro = option.textContent.trim();
                    }
                }
                
                // rawData es un Array de objetos visita
                if (Array.isArray(rawData)) {
                    rawData.forEach(v => {
                        // Normalizamos para comparar
                        const vFracc = v.fraccionamiento ? String(v.fraccionamiento).trim() : "";

                        // FILTRADO: Usamos el nombre obtenido del select si hay filtro activo
                        if (!filtroActivo || vFracc === nombreFraccionamientoFiltro) {
                            datosProcesados.push(v);
                        }
                    });
                }
            } else {
                // Reporte Histórico (Suele venir como Array plano)
                // ✅ CORRECCIÓN: El backend ya filtra por ID, así que no filtramos localmente por nombre.
                datosProcesados = Array.isArray(rawData) ? rawData : Object.values(rawData);
            }

            console.log(`✅ Filtrado completado. Encontrados ${datosProcesados.length} para ${filtroActivo || 'Todos'}`);

            // 2. Aplicar Paginación Local
            const resultadoPaginado = obtenerPaginaDeDatos('reporte', datosProcesados);
            currentReporteData = datosProcesados;
            
            // 3. Renderizado
            renderReporteTable(resultadoPaginado.items, result.totalCounts || {});
            renderPagination(
                resultadoPaginado.totalPaginas, 
                resultadoPaginado.paginaActual, 
                resultadoPaginado.hayPaginaAnterior, 
                resultadoPaginado.hayPaginaSiguiente
            );
            
            if (typeof Swal !== 'undefined') Swal.close();
            
        } else {
            throw new Error(result.message || "Respuesta fallida");
        }
    } catch (error) {
        console.error('Error en reporte:', error);
        reporteBody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: red;">Error al procesar datos.</td></tr>';
        if (typeof Swal !== 'undefined') Swal.close();
    }
}

/**
 * Dibuja los resultados en la tabla.
 * @param {Array} data - Datos de la página actual (ya agrupados por residente).
 * @param {Object} totals - Totales consolidados.
 */
function renderReporteTable(data, totals) {
    const isEnCurso = currentReporteFilters.tipoReporte === 'en_curso';
    let COLUMNS_COUNT;

    if (isEnCurso) {
        // ⭐️ ENCABEZADOS PARA REPORTE EN CURSO ⭐️
        if (tableHeadRow) {
            tableHeadRow.innerHTML = `
                <th>Fecha/Hora Entrada</th>
                <th>Visitante</th>
                <th>Auto (Placas/Modelo/Color)</th>
                <th>Autoriza (Residente)</th>
            `;
        }
        COLUMNS_COUNT = 4;
    } else {
        // ⭐️ RESTAURAR ENCABEZADOS ORIGINALES ⭐️
        if (tableHeadRow) {
            tableHeadRow.innerHTML = `
                <th>Residente</th>
                <th>QR Usados</th>
                <th>QR Sin Uso</th>
                <th>QR En Proceso</th>
                <th>QR Programados</th>
                <th>Total General</th>
            `;
        }
        COLUMNS_COUNT = 6;
    }

    reporteBody.innerHTML = '';
    
    // Usamos qrsUsados para checar si hay algún dato en la página
    const hasData = data.length > 0;
    if (!hasData) {
        // Colspan ajustado a 6
        reporteBody.innerHTML = `<tr><td colspan="${COLUMNS_COUNT}" style="text-align: center; color: #aaa;">No se encontraron visitas para los criterios seleccionados.</td></tr>`;
    } else {
        data.forEach(item => {
            const row = reporteBody.insertRow();
            
            // ⭐️ NUEVO: Evento para expandir/colapsar en vista móvil (Acordeón) ⭐️
            row.onclick = function() {
                this.classList.toggle('expanded');
            };

            if (isEnCurso) {
                // Columna 1: Fecha/Hora
                row.insertCell().textContent = item.fechaHoraRegistro || item.fechaEntrada || 'N/A';
                
                // Columna 2: Visitante
                row.insertCell().textContent = item.nombreVisitante || 'N/A';
                
                // Columna 3: Auto
                let autoDisplay = 'N/A';
                if (item.auto && typeof item.auto === 'object') {
                    autoDisplay = `${item.auto.modelo || ''} ${item.auto.color || ''} ${item.auto.placas || ''}`.trim();
                } else {
                    autoDisplay = item.auto || 'N/A';
                }
                row.insertCell().textContent = autoDisplay;
                
                // Columna 4: Autoriza
                row.insertCell().textContent = item.autoriza || 'N/A';
            } else {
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
            }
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
/*
async function handleReporteFormSubmit(e) {
    e.preventDefault();
    
    if (!validarRangoReporte()) return;

    reiniciarPaginacionPorTipo('reporte');
    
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
        fechaFin: filtroFechaFin.value,
        tipoReporte: filtroTipoReporte.value
    };
    
    currentPage = 1; 
    await fetchReporteData(currentReporteFilters, currentPage);
}
*/
async function handleReporteFormSubmit(e) {
    e.preventDefault();
    
    if (!validarRangoReporte()) return;

    // 1. Reiniciar paginación local y vaciar datos viejos YA
    reiniciarPaginacionPorTipo('reporte');
    currentReporteData = []; // Vaciamos el array global inmediatamente
    
    // 2. Obtener el ID del residente
    const residenteInputText = filtroResidenteInput.value.trim();
    let residenteId = null;

    if (residenteInputText) {
        residenteId = allResidentesData[residenteInputText];
        if (!residenteId) {
             mostrarAlerta({
                title: 'Residente No Encontrado', 
                text: 'Se buscará por todos los residentes del fraccionamiento.', 
                icon: 'info'
            });
        }
    }
    
    // 3. CAPTURA FRESCA: Aseguramos que tomamos el valor actual del SELECT
    const idFraccionamientoActual = filtroFraccionamiento.value;

    currentReporteFilters = {
        fraccionamiento: idFraccionamientoActual, // <-- ID de Real Granada o Villas
        residente: residenteId,
        fechaInicio: filtroFechaInicio.value,
        fechaFin: filtroFechaFin.value,
        tipoReporte: filtroTipoReporte.value
    };
    
    // DEBUG: Abre la consola (F12) y verifica que este ID cambie al elegir otro fracc.
    console.log("📡 Petición enviada con filtros:", currentReporteFilters);

    currentPage = 1; 
    // Pasamos los filtros recién creados directamente
    await fetchReporteData(currentReporteFilters, 1);
}
// ⭐️ FUNCIONES DE NAVEGACIÓN DE PÁGINA ⭐️
/*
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
*/
// ⭐️ FUNCIONES DE NAVEGACIÓN DE PÁGINA (CORREGIDAS PARA PAGINACIÓN LOCAL) ⭐️

async function goToPrevPage() {
    // 1. Usamos la función del archivo paginacion.js que ya importaste
    // Pasamos 'reporte' y el array completo currentReporteData
    const resultado = retrocederPagina('reporte', currentReporteData);
    
    // 2. Actualizamos las variables globales con el nuevo estado
    currentPage = resultado.paginaActual;
    
    // 3. Renderizamos la tabla con los 10 registros que corresponden a esta página
    renderReporteTable(resultado.items, totalCounts);
    
    // 4. Actualizamos el texto "Página X de Y" y los botones
    renderPagination(
        resultado.totalPaginas, 
        resultado.paginaActual, 
        resultado.hayPaginaAnterior, 
        resultado.hayPaginaSiguiente
    );
}

async function goToNextPage() {
    // 1. Avanzamos la página en el motor local
    const resultado = avanzarPagina('reporte', currentReporteData);
    
    // 2. Actualizamos el estado global
    currentPage = resultado.paginaActual;
    
    // 3. Renderizamos los siguientes 10 registros
    renderReporteTable(resultado.items, totalCounts);
    
    // 4. Refrescamos visualmente el paginador (aquí es donde cambiará el texto)
    renderPagination(
        resultado.totalPaginas, 
        resultado.paginaActual, 
        resultado.hayPaginaAnterior, 
        resultado.hayPaginaSiguiente
    );
}
/**
 * Exporta los datos de la tabla a Excel (Controla el Modo Rápido vs. Background).
 */
function exportTableToExcel() {
    // ... (Tu código de exportTableToExcel)
    if (currentReporteData.length === 0) {
        mostrarAlerta({
            title: 'Sin Datos', 
            text: 'No hay datos de reporte para exportar.', 
            icon: 'warning'
        });
        return;
    }

    // ⭐️ LÓGICA DIFERENCIADA POR TIPO DE REPORTE ⭐️
    if (currentReporteFilters.tipoReporte === 'en_curso') {
        // Para visitas en curso, exportamos directamente lo que tenemos (ya que trae todo)
        // y usamos el formato de columnas correcto.
        exportDataToExcel(currentReporteData, "Reporte_Visitas_En_Curso");
    } else {
        // Para reportes históricos, mantenemos la opción de background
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

    let headers = [];
    let htmlRows = '';
    const isEnCurso = currentReporteFilters.tipoReporte === 'en_curso';

    if (isEnCurso) {
        // ⭐️ ENCABEZADOS Y DATOS PARA VISITAS EN CURSO ⭐️
        headers = ["Fecha/Hora Entrada", "Visitante", "Auto (Placas/Modelo/Color)", "Autoriza (Residente)"];
        
        data.forEach(item => {
            let autoDisplay = 'N/A';
            if (item.auto && typeof item.auto === 'object') {
                autoDisplay = `${item.auto.modelo || ''} ${item.auto.color || ''} ${item.auto.placas || ''}`.trim();
            } else {
                autoDisplay = item.auto || 'N/A';
            }

            htmlRows += `
                <tr>
                    <td>${item.fechaHoraRegistro || item.fechaEntrada || 'N/A'}</td>
                    <td>${item.nombreVisitante || 'N/A'}</td>
                    <td>${autoDisplay}</td>
                    <td>${item.autoriza || 'N/A'}</td>
                </tr>
            `;
        });
    } else {
        // ⭐️ ENCABEZADOS Y DATOS PARA HISTÓRICO (AGREGADO) ⭐️
        headers = ["Residente", "QR Usados", "QR Sin Uso", "QR En Proceso", "QR Programados Futuros", "Total General"];
        
        data.forEach(row => {
            const usados = row.qrsUsados || 0;
            const noUsados = row.qrsNoUsados || 0;
            const enProceso = row.qrsEnProceso || 0;
            const futuros = row.qrsProgramadosFuturos || 0;
            const total = usados + noUsados + enProceso + futuros;

            htmlRows += `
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
    }
    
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
            ${htmlRows}
            </tbody>
        </table>
    `;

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
    filtroTipoReporte = document.getElementById('filtroTipoReporte');
    filtroFraccionamiento = document.getElementById('filtroFraccionamiento');
    filtroResidenteInput = document.getElementById('filtroResidenteInput'); // ⭐️ NUEVA REFERENCIA ⭐️
    residentesList = document.getElementById('residentes-list');         // ⭐️ NUEVA REFERENCIA ⭐️
    filtroFechaInicio = document.getElementById('filtroFechaInicio');
    filtroFechaFin = document.getElementById('filtroFechaFin');
    reporteBody = document.getElementById('reporteBody');
    btnFlotanteVolverReporte = document.getElementById('btnFlotanteVolverReporte');
    btnFlotanteExportarExcel = document.getElementById('btnFlotanteExportarExcel');
    
    // Intentar obtener la fila de encabezados para modificarla dinámicamente
    if (reporteBody && reporteBody.parentElement) {
        tableHeadRow = reporteBody.parentElement.querySelector('thead tr');
    }
    
    // ⭐️ Elementos de Paginación ⭐️
    prevPageBtn = document.getElementById('prevPageBtn');
    nextPageBtn = document.getElementById('nextPageBtn');
}

/**
 * Muestra u oculta los filtros de fecha según el tipo de reporte seleccionado.
 * Si es 'en_curso', se ocultan porque el backend usa un rango predefinido.
 */
function toggleDateFiltersVisibility() {
    if (!filtroTipoReporte) return;

    const isEnCurso = filtroTipoReporte.value === 'en_curso';
    const displayStyle = isEnCurso ? 'none' : 'block';

    if (filtroFechaInicio && filtroFechaInicio.parentElement) {
        filtroFechaInicio.parentElement.style.display = displayStyle;
        if (isEnCurso) {
            filtroFechaInicio.removeAttribute('required');
        } else {
            filtroFechaInicio.setAttribute('required', 'true');
        }
    }

    if (filtroFechaFin && filtroFechaFin.parentElement) {
        filtroFechaFin.parentElement.style.display = displayStyle;
        if (isEnCurso) {
            filtroFechaFin.removeAttribute('required');
        } else {
            filtroFechaFin.setAttribute('required', 'true');
        }
    }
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
    
    // ⭐️ NUEVO EVENTO: Controlar visibilidad de fechas según tipo de reporte ⭐️
    if (filtroTipoReporte) {
        filtroTipoReporte.addEventListener('change', toggleDateFiltersVisibility);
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

    // Inicializar visibilidad de filtros al cargar
    toggleDateFiltersVisibility();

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