// js/svisor_log.js

// ===========================================
// 1. Importaciones de Firebase y configuración
// ===========================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, onValue, remove, get, set } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';

import { firebaseConfig } from '../scripts/sConfig.js';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);

// Importaciones de sesionManager.js y Paginacion.js
import {
    obtenerIdSesion,
    manejarSesionCerrada,
    iniciarTemporizador,
    actualizarActividadUsuario,
    desloguearUsuario
} from '../scripts/sesionManager.js';
import {
    reiniciarPaginacionPorTipo,
    obtenerPaginaDeDatos,
    avanzarPagina,
    retrocederPagina,
    renderPagination
} from '../scripts/Paginacion.js';
import { mostrarAlerta } from '../scripts/sUtils.js';

// --- Variables Globales y Referencias al DOM ---
let uidCreadorActual = null;
let todosLosLogs = [];
let logsFiltrados = [];

let sortState = {
    column: 'fecha',
    direction: 'desc'
};

const tbodyLogs = document.getElementById('tbodyLogs');
const exportarLogsBtn = document.getElementById('exportarLogs');
const refrescarLogsBtn = document.getElementById('refrescarLogs');
const volverPaginaBtn = document.getElementById('volverPagina');
const filtroFechaInicioInput = document.getElementById('filtroFechaInicio');
const filtroFechaFinInput = document.getElementById('filtroFechaFin');
const aplicarFiltrosBtn = document.getElementById('aplicarFiltros');
const eliminarSeleccionadosBtn = document.getElementById('eliminarSeleccionados');
const eliminarTodosBtn = document.getElementById('eliminarTodos');

// Elementos de paginación
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const pageNumbersContainer = document.getElementById('pageNumbers'); // Contenedor para la info de paginación
const infoPaginaLogs = document.getElementById('infoPaginaLogs');

// Elemento para mostrar el temporizador
const timerDisplay = document.getElementById('timer-value');

//filtros de búsqueda
const filtroOperacionInput = document.getElementById('filtroOperacion');
const filtroEstadoSelect = document.getElementById('filtroEstado');

// --- Manejo de Autenticación ---
onAuthStateChanged(auth, async (user) => {
    if (user) {
        uidCreadorActual = user.uid;
        console.log('UID del usuario actual:', uidCreadorActual);

        // Lógica de gestión de sesión (similar a sBancos.js)
        const miSesionId = obtenerIdSesion();
        localStorage.setItem('sesionId', miSesionId);

        const sesionesRef = ref(database, 'sesiones');
        const sesionesSnapshot = await get(sesionesRef);
        let sesionesUsuario = [];
        if (sesionesSnapshot.exists()) {
            sesionesSnapshot.forEach((childSnapshot) => {
                if (childSnapshot.val() === user.uid) {
                    sesionesUsuario.push(childSnapshot.key);
                }
            });
        }
        await Promise.all(sesionesUsuario.map(async (sesionId) => {
            if (sesionId !== miSesionId) {
                const sesionRef = ref(database, `sesiones/${sesionId}`);
                await remove(sesionRef);
            }
        }));
        await set(ref(database, `sesiones/${miSesionId}`), user.uid);
        onValue(ref(database, `sesiones/${miSesionId}`), (snapshot) => {
            if (!snapshot.exists()) {
                manejarSesionCerrada();
            }
        });


        iniciarTemporizador(timerDisplay.id, () => desloguearUsuario());
        document.addEventListener('mousemove', actualizarActividadUsuario);
        document.addEventListener('keydown', actualizarActividadUsuario);
        // Inicia la carga de logs
        const logsRef = ref(database, 'sgss/logs/operaciones');
        onValue(logsRef, (snapshot) => {
            // Si snapshot.val() es null, usa un objeto vacío {} en su lugar.
            const data = snapshot.val() || {}; 
            reiniciarPaginacionPorTipo('logs');
            renderizarLogs(data); // Ahora 'data' nunca será null.
        });

       const preferenciasIniciales = obtenerPreferenciasActuales();
       aplicarPreferencias(preferenciasIniciales);
    } else {
        uidCreadorActual = null;
        console.log('Usuario no autenticado.');
        await manejarSesionCerrada();
    }
});


function obtenerPreferenciasActuales() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        if (preferenciasGuardadas) {
            // Fusiona con valores predeterminados para asegurar que todas las claves existan.
            // Esto es útil si en el futuro añades nuevas preferencias.
            return { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) };
        }
    } catch (error) {
        console.error('Error al cargar preferencias de interfaz desde localStorage:', error);
    }
    // Si no hay preferencias guardadas o hay un error, devuelve las predeterminadas.
    return getDefaultPreferences();
}

function getDefaultPreferences() {
    return {
        temaOscuro: false,
        tamanoFuente: 'medium',
        mostrarNotificaciones: true,
        // URL de la imagen de fondo por defecto
        fondoImagenUrl: 'https://firebasestorage.googleapis.com/v0/b/graduaciones-maxxicolor.firebasestorage.app/o/imagenesEmpresa%2Ffondo1.jpg?alt=media&token=a6a755c4-d4f3-4180-827c-b31bea8d20d7',
        // Color del contenedor del logo/título por defecto
        logoTitleContainerColor: 'transparent'
    };
}

function aplicarPreferencias(preferencias) {
    const body = document.body;
    // Ahora apuntamos directamente al H1 con id="tituloPrincipal"
    const tituloPrincipalElement = document.getElementById('tituloPrincipal'); 

    // Aplicar tema oscuro
    if (preferencias.temaOscuro) {
        body.classList.add('tema-oscuro');
    } else {
        body.classList.remove('tema-oscuro');
    }

    // Aplicar tamaño de fuente
    body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
    body.classList.add(`fuente-${preferencias.tamanoFuente}`);

    // Aplicar imagen de fondo al body
    if (preferencias.fondoImagenUrl) {
        body.style.backgroundImage = `url('${preferencias.fondoImagenUrl}')`;
        body.style.backgroundSize = 'cover';
        body.style.backgroundRepeat = 'no-repeat';
        body.style.backgroundPosition = 'center center';
        body.style.backgroundAttachment = 'fixed';
    } else {
        body.style.backgroundImage = 'none';
    }

    // Aplicar color al #tituloPrincipal
    if (tituloPrincipalElement) {
        tituloPrincipalElement.style.backgroundColor = preferencias.logoTitleContainerColor || 'transparent';
    }
    console.log('Preferencias de interfaz aplicadas desde sBancos.js:', preferencias);
}

// ---
// Funciones de Lógica
// ---
function renderizarLogs(logs) {
    // 1. Limpiamos el cuerpo de la tabla.
    tbodyLogs.innerHTML = '';

    // 2. Manejamos el caso en que no haya logs.
    if (!logs || Object.keys(logs).length === 0) {
        todosLosLogs = [];
        logsFiltrados = [];
        tbodyLogs.innerHTML = '<tr><td colspan="8">No se encontraron logs.</td></tr>';
        renderPagination(0, 0, false, false);
        return; 
    }

    // 3. Procesamos el objeto de logs a un array.
    todosLosLogs = Object.entries(logs).map(([key, value]) => {
        return { id: key, ...(value || {}) };
    });

    // 4. Filtramos los logs.
    const fechaInicio = filtroFechaInicioInput.value ? new Date(filtroFechaInicioInput.value) : null;
    const fechaFin = filtroFechaFinInput.value ? new Date(filtroFechaFinInput.value) : null;
    const operacionQuery = filtroOperacionInput.value.toLowerCase();
    const estadoQuery = filtroEstadoSelect.value;

    logsFiltrados = todosLosLogs.filter(log => {
        if (!log || !log.fecha) return false; // Evitamos errores si falta la fecha.
        const logDate = new Date(log.fecha);
        const cumpleFechaInicio = !fechaInicio || logDate >= fechaInicio;
        const cumpleFechaFin = !fechaFin || logDate <= fechaFin;
        const cumpleOperacion = !operacionQuery || (log.operacion && log.operacion.toLowerCase().includes(operacionQuery));
        const cumpleEstado = !estadoQuery || (log.estado && log.estado.trim().toLowerCase() === estadoQuery.trim().toLowerCase());
 
       return cumpleFechaInicio && cumpleFechaFin && cumpleOperacion && cumpleEstado;
    });

    if (logsFiltrados.length === 0) {
        tbodyLogs.innerHTML = '<tr><td colspan="8">No se encontraron logs que coincidan con los filtros.</td></tr>';
        renderPagination(0, 0, false, false);
        return;
    }

    // 5. Ordenamos los logs filtrados.
    logsFiltrados.sort((a, b) => {
        const aValue = a[sortState.column];
        const bValue = b[sortState.column];
        let comparison = 0;
        if (sortState.column === 'fecha') {
            comparison = new Date(a.fecha) - new Date(b.fecha);
        } else if (typeof aValue === 'string') {
            comparison = (aValue || '').localeCompare(bValue || '');
        } else if (typeof aValue === 'number') {
            comparison = aValue - bValue;
        }
        return sortState.direction === 'asc' ? comparison : -comparison;
    });

    // 6. Obtenemos los datos paginados.
    const { items: logsParaMostrar, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = obtenerPaginaDeDatos('logs', logsFiltrados);
    console.log("logsParaMostrar:", logsParaMostrar);
    // 7. Renderizamos solo los registros de la página actual.
    // **VERIFICACIÓN CRUCIAL:** Agregamos una comprobación para cada `log`.
    logsParaMostrar.forEach(log => {
        if (!log) {
            console.error("Se encontró un log nulo en la lista. Se omitirá.");
            return; // Saltamos a la siguiente iteración.
        }

        const row = tbodyLogs.insertRow();
        const checkboxCell = row.insertCell();
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'select-log';
        checkbox.value = log.id;
        checkboxCell.appendChild(checkbox);
        row.insertCell().textContent = new Date(log.fecha).toLocaleString();
        row.insertCell().textContent = log.operacion;
        row.insertCell().textContent = log.estado || 'N/A'; 
        row.insertCell().textContent = log.idUsuario || 'N/A';
        row.insertCell().textContent = log.pagina || 'N/A';  
        row.insertCell().textContent = log.dispositivo || 'N/A';       
        row.insertCell().textContent = log.idTransaccion;
        row.insertCell().textContent = JSON.stringify(log.detalles) || 'N/A';
        row.cells[1].setAttribute('data-label', 'Fecha');
        row.cells[2].setAttribute('data-label', 'Operación');
        row.cells[3].setAttribute('data-label', 'Estado');
        row.cells[4].setAttribute('data-label', 'Usuario');
        row.cells[5].setAttribute('data-label', 'Página');
        row.cells[6].setAttribute('data-label', 'Dispositivo');
        row.cells[7].setAttribute('data-label', 'ID Transacción');
        row.cells[8].setAttribute('data-label', 'Detalles');
        const accionesCell = row.insertCell();
        const eliminarBtn = document.createElement('button');
        eliminarBtn.textContent = 'Eliminar';
        eliminarBtn.addEventListener('click', () => eliminarLog(log.id));
        accionesCell.appendChild(eliminarBtn);
    });

    // 8. Actualizamos la paginación y los iconos de ordenamiento.
    renderPagination(totalPaginas, paginaActual, hayPaginaAnterior, hayPaginaSiguiente);
    actualizarIconosSort();
}

function actualizarIconosSort() {
    document.querySelectorAll('.sortable').forEach(header => {
        header.classList.remove('sorted', 'asc', 'desc');
        if (header.dataset.sort === sortState.column) {
            header.classList.add('sorted', sortState.direction);
        }
    });
}
// ---
// Manejadores de Eventos
// ---
if (prevPageBtn) {
    prevPageBtn.addEventListener('click', () => {
        // 1. Llama a 'retrocederPagina' para que el sistema de paginación
        //    sepa que debe mostrar la página anterior. Solo necesita el 'tipo'.
        retrocederPagina('logs', logsFiltrados);

        // 2. Llama a 'renderizarLogs' para que redibuje la tabla.
        //    Pasarle el conjunto completo de datos es crucial
        //    para que los filtros y el ordenamiento se apliquen correctamente
        //    en la nueva página.
        renderizarLogs(todosLosLogs.reduce((acc, log) => ({ ...acc, [log.id]: log }), {}));
    });
}

if (nextPageBtn) {
    nextPageBtn.addEventListener('click', () => {
        // 1. Llama a 'avanzarPagina' para que el sistema de paginación
        //    sepa que debe mostrar la siguiente página.
        avanzarPagina('logs', logsFiltrados);

        // 2. Llama a 'renderizarLogs' con el conjunto completo de datos.
        renderizarLogs(todosLosLogs.reduce((acc, log) => ({ ...acc, [log.id]: log }), {}));
    });
}

if (aplicarFiltrosBtn) {
    aplicarFiltrosBtn.addEventListener('click', () => {
        reiniciarPaginacionPorTipo('logs');
        renderizarLogs(todosLosLogs.reduce((acc, log) => ({ ...acc, [log.id]: log }), {}));
    });
}
if (eliminarSeleccionadosBtn) {
    eliminarSeleccionadosBtn.addEventListener('click', eliminarLogsSeleccionados);
}
if (eliminarTodosBtn) {
    eliminarTodosBtn.addEventListener('click', eliminarTodosLosLogs);
}
if (exportarLogsBtn) {
    exportarLogsBtn.addEventListener('click', exportarLogsCSV);
}
if (refrescarLogsBtn) {
    refrescarLogsBtn.addEventListener('click', () => {
        window.location.reload();
    });
}
if (volverPaginaBtn) {
    volverPaginaBtn.addEventListener('click', () => {
        window.history.back();
    });
}
document.querySelectorAll('.sortable').forEach(header => {
    header.addEventListener('click', () => {
        const column = header.dataset.sort;
        if (sortState.column === column) {
            sortState.direction = sortState.direction === 'asc' ? 'desc' : 'asc';
        } else {
            sortState.column = column;
            sortState.direction = 'asc';
        }
        reiniciarPaginacionPorTipo('logs');
        renderizarLogs(todosLosLogs.reduce((acc, log) => ({ ...acc, [log.id]: log }), {}));
    });
});

// ---
// Funciones Auxiliares (eliminar, exportar, etc.)
// ---

function eliminarLog(logId) {
    Swal.fire({
        title: '¿Estás seguro?',
        text: `Esta acción eliminará el log con ID: ${logId}. ¡No se puede revertir!`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar'
    }).then((result) => {
        if (result.isConfirmed) {
            const logToRemoveRef = ref(database, `sgss/logs/operaciones/${logId}`);
            remove(logToRemoveRef)
                .then(() => {
                    mostrarAlerta({
                        title: '¡Eliminado!',
                        html: `El log con ID ${logId} ha sido eliminado.`,
                        icon: 'success'
                    });
                })
                .catch((error) => {
                    console.error(`Error al eliminar el log con ID ${logId}:`, error);
                    mostrarAlerta({
                        title: 'Error',
                        html: `Hubo un problema al eliminar el log: ${error.message}`,
                        icon: 'error'
                    });
                });
        }
    });
}

function eliminarLogsSeleccionados() {
    const seleccionados = Array.from(document.querySelectorAll('input.select-log:checked'))
        .map(checkbox => checkbox.value);
    if (seleccionados.length === 0) {
        mostrarAlerta({
            title: 'Advertencia',
            html: 'No hay logs seleccionados para eliminar.',
            icon: 'warning'
        });
        return;
    }
    Swal.fire({
        title: '¿Estás seguro?',
        text: `Se eliminarán ${seleccionados.length} log(s) seleccionado(s). ¡No se puede revertir!`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar'
    }).then((result) => {
        if (result.isConfirmed) {
            const promesas = seleccionados.map(logId => remove(ref(database, `sgss/logs/operaciones/${logId}`)));
            Promise.all(promesas)
                .then(() => {
                    mostrarAlerta({
                        title: '¡Eliminados!',
                        html: 'Logs seleccionados eliminados correctamente.',
                        icon: 'success'
                    });
                })
                .catch(error => {
                    console.error('Error al eliminar logs seleccionados:', error);
                    mostrarAlerta({
                        title: 'Error',
                        html: `Hubo un problema al eliminar los logs seleccionados: ${error.message}`,
                        icon: 'error'
                    });
                });
        }
    });
}

function eliminarTodosLosLogs() {
    Swal.fire({
        title: 'ADVERTENCIA',
        text: '¿Estás seguro de que quieres eliminar TODOS los logs? Esta acción es irreversible.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        cancelButtonColor: '#3085d6',
        confirmButtonText: 'Sí, eliminar todos',
        cancelButtonText: 'Cancelar'
    }).then((result) => {
        if (result.isConfirmed) {
            const logsRef = ref(database, 'sgss/logs/operaciones');
            remove(logsRef)
                .then(() => {
                    mostrarAlerta({
                        title: '¡Eliminados!',
                        html: 'Todos los logs han sido eliminados.',
                        icon: 'success'
                    });
                })
                .catch(error => {
                    console.error('Error al eliminar todos los logs:', error);
                    mostrarAlerta({
                        title: 'Error',
                        html: `Hubo un problema al eliminar todos los logs: ${error.message}`,
                        icon: 'error'
                    });
                });
        }
    });
}

function exportarLogsCSV() {
    const logsParaExportar = logsFiltrados;

    if (logsParaExportar.length === 0) {
        mostrarAlerta({
            title: 'Advertencia',
            html: 'No hay logs para exportar.',
            icon: 'warning'
        });
        return;
    }

    const headers = Object.keys(logsParaExportar[0]).join(',');
    const rows = logsParaExportar.map(log => Object.values(log).map(value => {
        if (typeof value === 'object' && value !== null) {
            return JSON.stringify(JSON.stringify(value));
        }
        return JSON.stringify(value);
    }).join(',')).join('\n');
    const csvData = headers + '\n' + rows;
    const blob = new Blob([csvData], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('download', 'logs_filtrados.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
}
