//sResidentes.js v1.1 - Email Integrated
// 1. Importaciones de Firebase y configuración
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, onValue, get, child, set, remove } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js'; // 🚨 AGREGADO 'remove'
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js';

import { firebaseConfig } from '../../scripts/sConfig.js';
// 2. Importaciones de utilidades
import {
    obtenerIdSesion,
    manejarSesionCerrada,
    iniciarTemporizador,
    actualizarActividadUsuario,
    desloguearUsuario
} from '../../scripts/sesionManager.js';

import {
    reiniciarPaginacionPorTipo,
    obtenerPaginaDeDatos,
    avanzarPagina,
    retrocederPagina,
    renderPagination
} from '../../scripts/Paginacion.js';
import { mostrarAlerta, cerrarAlerta } from '../../scripts/sUtils.js';
import { registrarLog } from '../../scripts/slogManager.js';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-storage.js';
// 3. Variables Globales
let uidCreadorActual = null;
let idEditando = null;
let _todosLosOriginales = [];
let _FiltradosActuales = [];
let _FiltradosParaExportar = [];
const TIPO_PAGINACION = 'residentes';

export let ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
export let ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
export let estatusDisponiblesCatalogo = [];
// 🚨 MODIFICADO: Agregado 'email' a la lista de encabezados requeridos
const ENCABEZADOS_REQUERIDOS_ = ['clave', 'nombre', 'residencia', 'email', 'estatus'];
let estatusLoadingPromise = null;

// 4. Referencias al DOM
const tituloPrincipalElement = document.getElementById('tituloPrincipal');
const timerDisplay = document.getElementById('timer-value');
const seccionCrud = document.getElementById('seccion-crud');
const contenedorFormulario = document.getElementById('contenedorFormulario');
const tituloFormulario = document.getElementById('tituloFormulario');
const formulario = document.getElementById('formulario');
const idInput = document.getElementById('id');
const claveInput = document.getElementById('clave');
const nombreInput = document.getElementById('nombre');
const residenciaInput = document.getElementById('residencia');
const emailInput = document.getElementById('email'); // 🚨 NUEVO: Referencia al input de email
const estatuselect = document.getElementById('estatus');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelarFormulario = document.getElementById('btnCancelarFormulario');
const contenedorResultadosBusqueda = document.querySelector('.contenedor-resultados-busqueda');
const inputBusqueda = document.getElementById('inputBusqueda');
const filtroEstatusBusqueda = document.getElementById('filtroEstatusBusqueda');
const contenedorTarjetas = document.getElementById('contenedorTarjetas');
const mensajeCargando = document.getElementById('mensajeCargando');
const mensajeSin = document.getElementById('mensajeSin');
const botonPaginaAnterior = document.getElementById('prevPageBtn');
const infoPagina = document.getElementById('infoPaginaLogs');
const botonPaginaSiguiente = document.getElementById('nextPageBtn');
let floatingButtonsContainer = document.querySelector('.floating-buttons-container');
let btnVolver = document.getElementById('btnVolver');
const btnAgregar = document.getElementById('btnAgregar');
const btnExportarExcel = document.getElementById('btnExportarExcel');
const btnCargaMasiva = document.getElementById('btnCargaMasiva');

// 5. Instancias de Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);
const functions = getFunctions(app);
const storage = getStorage(app);

// 🚨 EXPRESIÓN REGULAR para validar el email
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// 6. Cloud Functions
const CLOUD_FUNCTION_URL = 'https://us-central1-sgss-corporativo1616.cloudfunctions.net/crudResidentes';
const CLOUD_FUNCTION_CARGA_URL = 'https://us-central1-sgss-corporativo1616.cloudfunctions.net/procesarCargaMasiva';

// 7. Funciones de Carga y Renderizado (sin cambios relevantes en esta sección)
function obtenerPreferenciasActuales() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        if (preferenciasGuardadas) {
            return { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) };
        }
    } catch (error) {
        console.error('Error al cargar preferencias de interfaz:', error);
    }
    return getDefaultPreferences();
}
function getDefaultPreferences() {
    return {
        temaOscuro: false,
        tamanoFuente: 'medium',
        mostrarNotificaciones: true,
        fondoImagenUrl: 'https://firebasestorage.googleapis.com/v0/b/graduaciones-maxxicolor.firebasestorage.app/o/imagenesEmpresa%2Ffondo1.jpg?alt=media&token=a6a755c4-d4f3-4180-827c-b31bea8d20d7',
        logoTitleContainerColor: 'transparent'
    };
}
function aplicarPreferencias(preferencias) {
    const body = document.body;
    const tituloPrincipalElement = document.getElementById('tituloPrincipal');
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
async function cargarEstatusCatalogo() {
    if (estatusLoadingPromise) {
        return estatusLoadingPromise;
    }
    estatusLoadingPromise = new Promise(async (resolve, reject) => {
        try {
            const estatusRef = ref(database, 'sgss/catalogos/estatus');
            const snapshot = await get(estatusRef);
            ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
            ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
            estatusDisponiblesCatalogo = [];
            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    const estatus = childSnapshot.val();
                    const estatusId = childSnapshot.key;
                    if (estatus.tipo === 'residentes') {
                        estatusDisponiblesCatalogo.push({ id: estatusId, descripcion: estatus.descripcion });
                        ESTATUS_CATALOGO_MAP_ID_TO_DESC[estatusId] = estatus.descripcion;
                        ESTATUS_CATALOGO_MAP_DESC_TO_ID[estatus.descripcion] = estatusId;
                    }
                });
                estatusDisponiblesCatalogo.sort((a, b) => a.descripcion.localeCompare(b.descripcion));
            }
            resolve();
        } catch (error) {
            console.error("Error al cargar estatus de catálogo:", error);
            Swal.fire('Error', 'No se pudieron cargar los estatus de catálogo.', 'error');
            reject(error);
        } finally {
            estatusLoadingPromise = null;
        }
    });
    return estatusLoadingPromise;
}
function llenarFiltrosEstatus() {
    filtroEstatusBusqueda.innerHTML = '<option value="todos">Todos los Estatus</option>';
    estatusDisponiblesCatalogo.forEach(estatus => {
        const optionFiltro = document.createElement('option');
        optionFiltro.value = estatus.id;
        optionFiltro.textContent = estatus.descripcion;
        filtroEstatusBusqueda.appendChild(optionFiltro);
    });
}
async function cargarCatalogo(reiniciarPaginacionYFiltros = false) {
    mostrarMensajeCarga(true);
    mostrarMensajeSin(false);
    try {
        await cargarEstatusCatalogo();
    } catch (error) {
        mostrarMensajeCarga(false);
        return;
    }
    if (reiniciarPaginacionYFiltros || !_todosLosOriginales || _todosLosOriginales.length === 0) {
        try {
            const residentesRef = ref(database, 'sgss/residentes');
            const snapshot = await get(residentesRef);
            _todosLosOriginales = [];
            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    _todosLosOriginales.push({
                        id: childSnapshot.key,
                        ...childSnapshot.val()
                    });
                });
            } else {
                _todosLosOriginales = [];
                console.log("No se encontraron residentes en la DB.");
            }
        } catch (error) {
            console.error("Error al cargar residentes desde Firebase:", error);
            Swal.fire('Error', 'No se pudieron cargar los residentes.', 'error');
            _todosLosOriginales = [];
        }
    }
    _todosLosOriginales.sort((a, b) => a.clave.localeCompare(b.clave));
    _FiltradosActuales = aplicarFiltros(_todosLosOriginales);
    _FiltradosParaExportar = [..._FiltradosActuales];
    if (reiniciarPaginacionYFiltros) {
        reiniciarPaginacionPorTipo(TIPO_PAGINACION);
    }
    const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } =
        obtenerPaginaDeDatos(TIPO_PAGINACION, _FiltradosActuales);
    if (items.length === 0) {
        renderizarTarjetas(items);
        renderPagination(totalP, currentP, hayPaginaAnterior, hayPaginaSiguiente);
        mostrarMensajeSin(true);
        mostrarMensajeCarga(false);
        return;
    }
    renderizarTarjetas(items);
    renderPagination(totalP, currentP, hayPaginaAnterior, hayPaginaSiguiente);
    mostrarMensajeCarga(false);
}
function aplicarFiltros(residentes) {
    let filtrados = [...residentes];
    const textoBusqueda = inputBusqueda.value.toLowerCase();
    const idFiltroEstatus = filtroEstatusBusqueda.value;

    console.log('Texto de búsqueda:', textoBusqueda);
    console.log('Residente a filtrar:', residentes); 

    if (textoBusqueda) {
        filtrados = filtrados.filter(residente =>
            residente.clave.toLowerCase().includes(textoBusqueda) ||
            residente.nombre.toLowerCase().includes(textoBusqueda) ||
            (residente.email && residente.email.toLowerCase().includes(textoBusqueda)) // 🚨 FILTRO: Búsqueda por email
        );
    }
    if (idFiltroEstatus && idFiltroEstatus !== 'todos') {
        filtrados = filtrados.filter(residente => residente.id_estatus === idFiltroEstatus);
    }
    return filtrados;
}
function renderizarTarjetas(residentes) {
    contenedorTarjetas.innerHTML = '';
    if (residentes.length === 0) {
        return;
    }
    residentes.forEach(residente => {
        const card = document.createElement('div');
        card.classList.add('card');
        card.style.marginBottom = '15px';
        card.style.border = '1px solid #ddd';
        card.style.borderRadius = '8px';
        card.style.padding = '15px';
        card.style.boxShadow = '0 2px 5px rgba(0,0,0,0.1)';
        card.style.minHeight = '120px';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.justifyContent = 'space-between';
        const descripcionEstatus = ESTATUS_CATALOGO_MAP_ID_TO_DESC[residente.id_estatus] || 'Desconocido';
        const claseEstatus = descripcionEstatus.toLowerCase() === 'activo' ? 'estatus-activa' : 'estatus-inactiva';
        card.innerHTML = `
            <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                <h3 style="margin: 0;"><span class="card-clave">${residente.clave}</span> ${residente.nombre}</h3>
                <div class="card-actions-start" style="display: flex; gap: 8px;">
                    <button class="btn-editar" data-id="${residente.id}" title="Editar">
                        <i class="fas fa-pencil-alt"></i>
                    </button>
                    <button class="btn-eliminar" data-id="${residente.id}" title="Eliminar">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
            <div class="card-body">
                <p style="margin: 0;"><strong>Residencia:</strong> <span>${residente.residencia}</span></p>
                <p style="margin: 0;"><strong>Email:</strong> <span>${residente.email || 'N/A'}</span></p> <p style="margin: 0;"><strong>Estatus:</strong> <span class="card-estatus ${claseEstatus}">${descripcionEstatus}</span></p>
            </div>
        `;
        contenedorTarjetas.appendChild(card);
        const commonButtonStyle = `
            width: 36px;
            height: 36px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            border: none;
            cursor: pointer;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2);
            transition: background-color 0.3s ease, transform 0.2s ease;
            font-size: 16px;
            color: white;
        `;
        const btnEditar = card.querySelector('.btn-editar');
        const btnEliminar = card.querySelector('.btn-eliminar');
        btnEditar.style.cssText = `${commonButtonStyle} background-color: #ff9800;`;
        btnEliminar.style.cssText = `${commonButtonStyle} background-color: #f44336;`;
        btnEditar.addEventListener('mouseover', () => { btnEditar.style.backgroundColor = '#e68900'; btnEditar.style.transform = 'scale(1.05)'; });
        btnEditar.addEventListener('mouseout', () => { btnEditar.style.backgroundColor = '#ff9800'; btnEditar.style.transform = 'scale(1)'; });
        btnEliminar.addEventListener('mouseover', () => { btnEliminar.style.backgroundColor = '#d32f2f'; btnEliminar.style.transform = 'scale(1.05)'; });
        btnEliminar.addEventListener('mouseout', () => { btnEliminar.style.backgroundColor = '#f44336'; btnEliminar.style.transform = 'scale(1)'; });
        card.querySelector('.btn-editar').addEventListener('click', () => editar(residente.id));
        card.querySelector('.btn-eliminar').addEventListener('click', () => eliminar(residente.id));
    });
}
function mostrarMensajeCarga(mostrar) {
    mensajeCargando.style.display = mostrar ? 'block' : 'none';
    if (mostrar) {
        mensajeSin.style.display = 'none';
    }
}
function mostrarMensajeSin(mostrar) {
    mensajeSin.style.display = mostrar ? 'block' : 'none';
}
function mostrarFormulario(residente = null) {
    contenedorFormulario.style.display = 'block';
    seccionCrud.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'none';
    }
    contenedorFormulario.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
    contenedorFormulario.style.color = 'white';
    const formElements = formulario.querySelectorAll('label, input, select');
    formElements.forEach(element => { element.style.marginBottom = '10px'; });
    const formGroups = formulario.querySelectorAll('div');
    formGroups.forEach(group => { group.style.marginBottom = '10px'; });
    formulario.reset();
    idInput.value = '';
    idEditando = null;
    tituloFormulario.textContent = 'Agregar Nuevo Residente';
    claveInput.readOnly = false;
    claveInput.style.backgroundColor = '';
    claveInput.style.color = '';
    claveInput.style.fontWeight = '';
    residenciaInput.readOnly = false;
    residenciaInput.style.backgroundColor = '';
    estatuselect.innerHTML = '';
    estatusDisponiblesCatalogo.forEach(estatus => {
        const option = document.createElement('option');
        option.value = estatus.id;
        option.textContent = estatus.descripcion;
        estatuselect.appendChild(option);
    });
    if (floatingButtonsContainer) {
        floatingButtonsContainer.style.display = 'none';
    }
    if (residente) {
        tituloFormulario.textContent = 'Editar Residente';
        idInput.value = residente.id;
        idEditando = residente.id;
        claveInput.value = residente.clave;
        nombreInput.value = residente.nombre;
        residenciaInput.value = residente.residencia;
        emailInput.value = residente.email || ''; // 🚨 CARGA: Cargar el email
        estatuselect.value = residente.id_estatus;
        claveInput.readOnly = true;
        claveInput.style.backgroundColor = '#FFFACD';
        claveInput.style.color = 'black';
        claveInput.style.fontWeight = 'bold';
        residenciaInput.readOnly = true;
        residenciaInput.style.backgroundColor = '#FFFACD';
    } else {
        const idActivo = ESTATUS_CATALOGO_MAP_DESC_TO_ID['activo'];
        if (idActivo) {
            estatuselect.value = idActivo;
        }
    }
}
function ocultarFormulario() {
    contenedorFormulario.style.display = 'none';
    formulario.reset();
    idEditando = null;
    if (floatingButtonsContainer) {
        floatingButtonsContainer.style.display = 'flex';
    }
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'block';
    }
    contenedorFormulario.style.backgroundColor = '';
    contenedorFormulario.style.color = '';
    const formElements = formulario.querySelectorAll('label, input, select');
    formElements.forEach(element => { element.style.marginBottom = ''; });
    const formGroups = formulario.querySelectorAll('div');
    formGroups.forEach(group => { group.style.marginBottom = ''; });
}
// 8. Funciones CRUD (INVOCANDO CLOUD FUNCTIONS)
async function llamarApi(action, payload = {}) {
    try {
        const auth = getAuth();
        const user = auth.currentUser;
        
        // 1. Verificación de Usuario Autenticado
        if (!user) {
            throw new Error("No se encontró usuario autenticado. Por favor, inicie sesión nuevamente.");
        }
        
        // 2. Obtención del Token de Autorización
        const idToken = await user.getIdToken();
        
        // =======================================================
        // 🚨 ADECUACIÓN DE ENRUTAMIENTO Y PAYLOAD PARA CARGA MASIVA
        // =======================================================
        let endpoint = CLOUD_FUNCTION_URL; // Por defecto, usa el router CRUD
        let finalPayload = { ...payload };

        // Si la acción es la que el router NO reconoce, usamos el endpoint directo
        if (action === 'cargaMasiva') {
            endpoint = CLOUD_FUNCTION_CARGA_URL;
            
            // Si usamos un endpoint directo (no router), el payload NO debe tener 'action'
            // El endpoint sabe que es carga masiva por la URL
            // NOTA: El router original (crudResidentes) espera { action: 'cargaMasiva', ... }
            // Este endpoint separado solo espera: { fileName: '...', bucketName: '...' }
            // Por lo tanto, el payload ya tiene la forma correcta.
            
        } else {
            // Para todas las demás acciones (CRUD), enviamos el objeto { action: 'guardar', ...payload }
            finalPayload = { action, ...payload };
        }
        // =======================================================

        // 3. Petición al Cloud Function
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}` 
            },
            // Usamos el payload final ajustado
            body: JSON.stringify(finalPayload) 
        });

        // 4. Manejo de Errores de Respuesta (Estatus HTTP 4xx, 5xx)
        if (!response.ok) {
            let errorMessage = response.statusText;
            
            // Intenta leer el cuerpo como JSON (si el backend lo envía)
            try {
                const errorData = await response.json();
                errorMessage = errorData.message || errorMessage;
            } catch (jsonError) {
                // Intenta leer el cuerpo como texto plano
                try {
                    const textError = await response.text();
                    errorMessage = textError || errorMessage;
                } catch (textReadError) {
                    // Si falla la lectura de texto, se mantiene el statusText original.
                }
            }
            
            // Lanza el error con el mensaje de estado y el contenido del cuerpo
            throw new Error(`Error ${response.status}: ${errorMessage}`);
        }

        // 5. Retorno de Respuesta Exitosa (JSON)
        return response.json();
        
    } catch (error) {
        console.error("Error en la llamada a la API:", error);
        throw error;
    }
}

async function guardar(event) {
    event.preventDefault();
    if (!uidCreadorActual) {
        await mostrarAlerta({ title: 'Error', html: 'No se ha detectado el usuario. Por favor, inicie sesión nuevamente.', icon: 'error' });
        return;
    }
    const clave = claveInput.value.trim().toUpperCase();
    const nombre = nombreInput.value.trim();
    const residencia = residenciaInput.value.trim();
    const email = emailInput.value.trim(); // 🚨 NUEVO: Obtener el valor del email
    const id_estatus = estatuselect.value;

    // 🚨 VALIDACIÓN: Asegurar que todos los campos obligatorios estén completos
    if (!clave || !nombre || !residencia || !id_estatus || !email) {
        await mostrarAlerta({ title: 'Advertencia', html: 'Por favor, complete todos los campos obligatorios (incluyendo el email).', icon: 'warning' });
        return;
    }

    // 🚨 VALIDACIÓN: Verificar el formato del email
    if (!EMAIL_REGEX.test(email)) {
        await mostrarAlerta({ title: 'Error de Formato', html: 'Por favor, ingrese un formato de correo electrónico válido (ej: usuario@dominio.com).', icon: 'error' });
        return;
    }

    // 🚨 DATOS: Incluir el email en el payload
    const datos = {
        clave,
        nombre,
        residencia,
        email, 
        id_estatus,
        id: idEditando || null
    };
    try {
        const result = await llamarApi('guardar', { data: datos, id: idEditando || null });
        if (result.success) {
            await mostrarAlerta({ title: '¡Éxito!', html: result.message, icon: 'success' });
        } else {
            await mostrarAlerta({ title: 'Error', html: result.message, icon: 'error' });
        }
        ocultarFormulario();
        cargarCatalogo(true);
    } catch (error) {
        console.error("Error al guardar residente:", error);
        await mostrarAlerta({ title: 'Error', html: `Hubo un problema al guardar el residente: ${error.message}`, icon: 'error' });
    }
}

async function editar(id) {
    const residente = _todosLosOriginales.find(r => r.id === id);
    if (residente) {
        mostrarFormulario(residente);
    } else {
        await mostrarAlerta({ title: 'Error', html: 'No se encontró el residente para editar.', icon: 'error' });
    }
}

async function eliminar(id) {
    const residente = _todosLosOriginales.find(r => r.id === id);
    if (!residente) {
        await mostrarAlerta({ title: 'Error', html: 'El residente no existe.', icon: 'error' });
        return;
    }
    const result = await Swal.fire({
        title: '¿Está seguro?',
        html: `¿Desea eliminar el residente con clave <strong>${residente.clave}</strong> y nombre <strong>${residente.nombre}</strong>?`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar'
    });
    if (result.isConfirmed) {
        try {
            const resultCloud = await llamarApi('eliminar', { id });
            if (resultCloud.success) {
                await mostrarAlerta({ title: '¡Eliminado!', html: resultCloud.message, icon: 'success' });
            } else {
                await mostrarAlerta({ title: 'Error', html: resultCloud.message, icon: 'error' });
            }
            cargarCatalogo(true);
        } catch (error) {
            console.error("Error al eliminar residente:", error);
            await mostrarAlerta({ title: 'Error', html: `Hubo un problema al eliminar el residente: ${error.message}`, icon: 'error' });
        }
    }
}

/**
 * Gestiona todo el proceso de carga masiva: lectura local, validación,
 * subida a Storage, llamada a Cloud Function y reporte de resultados.
 */
async function procesarCargaMasiva(event) {
    const file = event.target.files[0];
    const fileInput = event.target;
    
    if (!file) {
        console.log("No se seleccionó ningún archivo.");
        return;
    }
    fileInput.value = '';
    try {
        // =========================================================
        // ETAPA 1: LECTURA Y VALIDACIÓN LOCAL DEL ARCHIVO EXCEL
        // =========================================================
        
        Swal.fire({
            title: 'Leyendo archivo...',
            text: 'Validando formato y datos. Por favor, espere.',
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            allowEscapeKey: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Lectura del archivo como ArrayBuffer para XLSX
        const { jsonData, fileReadError } = await new Promise((resolve) => {
            const reader = new FileReader();
            
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    // Asume que la librería XLSX está cargada globalmente
                    const workbook = XLSX.read(data, { type: 'array' }); 
                    const sheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[sheetName];
                    
                    // Convierte a Array de Arrays, donde la Fila 1 es jsonData[0]
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                    resolve({ jsonData, fileReadError: null });
                } catch (error) {
                    resolve({ jsonData: null, fileReadError: error });
                }
            };
            
            reader.onerror = (error) => {
                 resolve({ jsonData: null, fileReadError: new Error(`Error de lectura de archivo: ${error.message}`) });
            };
            
            reader.readAsArrayBuffer(file);
        });
        
        if (fileReadError) throw fileReadError;
        
        // Asumiendo que el primer elemento es el encabezado y el resto son datos
        const encabezados = jsonData[0] ? jsonData[0].map(h => String(h).toLowerCase().trim()) : [];
        const datosResidentes = jsonData.slice(1);
        
        Swal.close(); 
        
        // --- Validaciones Críticas Locales ---
        const limiteRegistros = 2000;
        
        if (datosResidentes.length > limiteRegistros) {
            await mostrarAlerta({
                title: 'Límite Excedido',
                html: `El archivo contiene <b>${datosResidentes.length}</b> registros. El límite es de <b>${limiteRegistros}</b>.`,
                icon: 'error'
            });
            fileInput.value = '';
            return;
        }

        if (datosResidentes.length === 0) {
            await mostrarAlerta({ title: 'Archivo Vacío', html: 'El archivo Excel no contiene datos para procesar.', icon: 'warning' });
            fileInput.value = '';
            return;
        }

        // --- Validación de Encabezados y Datos (asumiendo que existen estas funciones) ---
        const erroresEncabezados = validarEncabezados(encabezados);
        if (erroresEncabezados.length > 0) {
             await mostrarAlerta({
                 title: 'Encabezados Faltantes',
                 html: `Faltan:<br><strong>${erroresEncabezados.join(', ')}</strong>`,
                 icon: 'error'
             });
             fileInput.value = '';
             return;
        }

        const erroresDatos = validarDatosResidentes(datosResidentes, encabezados);
        if (erroresDatos.length > 0) {
             const result = await Swal.fire({ 
                 title: 'Errores en los Datos',
                 html: 'Se encontraron errores de validación en los datos. Corrija el archivo.', 
                 icon: 'error', 
                 showCancelButton: true,
                 confirmButtonText: 'Exportar Errores',
                 cancelButtonText: 'Cerrar'
             });
             if (result.isConfirmed) {
                 // Asume que tienes la función exportarErroresAExcel definida
                 exportarErroresAExcel(erroresDatos); 
             }
             fileInput.value = '';
             return;
        }
        
        // --- Confirmación del Usuario ---
        const confirmacion = await Swal.fire({
            title: '¿Deseas cargar este archivo?',
            text: `Se cargará el archivo ${file.name} con ${datosResidentes.length} registros.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, cargar archivo',
            cancelButtonText: 'Cancelar'
        });

        if (!confirmacion.isConfirmed) {
            fileInput.value = '';
            return;
        }

        // =========================================================
        // ETAPA 2: SUBIDA DEL ARCHIVO A CLOUD STORAGE
        // =========================================================

        Swal.fire({
            title: 'Subiendo archivo...',
            html: `Se subirá <b>${file.name}</b> a Cloud Storage.<br>Por favor, no cierre esta ventana.`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        const auth = getAuth(); 
        const adminUser = auth.currentUser;
        if (!adminUser) throw new Error("No se encontró usuario administrador autenticado.");

        const nombreDelArchivoSubido = file.name;
        const uploadFileName = `uploads/${nombreDelArchivoSubido}`; 
        
        // Asume que storageRef, storage y uploadBytes están definidas/importadas
        const storageReference = storageRef(storage, uploadFileName);
        const uploadResult = await uploadBytes(storageReference, file);

        const bucketName = uploadResult.ref.bucket;
        const fileNameInStorage = uploadResult.ref.name; 
        
        // =========================================================
        // ETAPA 3: LLAMADA A LA CLOUD FUNCTION DE PROCESAMIENTO
        // =========================================================
        
        Swal.fire({
            title: 'Iniciando carga...',
            html: `Llamando al servidor para iniciar el procesamiento masivo de datos.<br><span id="timer-status"></span>`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Contador de tiempo
        const startTime = performance.now(); 
        const timerElement = document.getElementById('timer-status');
        timerElement.innerHTML = 'Calculando latencia...'; 
            
        // Llamada a la Cloud Function
        const resultCloud = await llamarApi('cargaMasiva', { 
            fileName: fileNameInStorage, 
            bucketName: bucketName,
            adminUid: adminUser.uid
        });

        // Registrar tiempo de finalización
        const endTime = performance.now();
        const duration = ((endTime - startTime) / 1000).toFixed(2); // Duración en segundos


        // =========================================================
        // ETAPA 4: REPORTE FINAL DE RESULTADOS
        // =========================================================

        if (resultCloud.success) {
            const finalSummary = resultCloud.summary; 
            
            // Función auxiliar para formatear la lista de errores
            const formatExecutionErrors = (errorsArray) => {
                if (!errorsArray || errorsArray.length === 0) return '';
                
                let listHtml = '<h4 style="color: red; margin-top: 10px;">❌ Errores de Ejecución:</h4>';
                listHtml += '<ul style="text-align: left; max-height: 200px; overflow-y: auto; padding-left: 20px; font-size: 0.9em;">';
                
                errorsArray.forEach(errorMsg => {
                    listHtml += `<li style="margin-bottom: 5px;">${errorMsg}</li>`;
                });
                listHtml += '</ul>';
                return listHtml;
            };
            
            // Formatear los errores de ejecución (si existen)
            const detailedErrorsHtml = formatExecutionErrors(finalSummary.erroresDetalle);


            let htmlMessage = `
                <p style="text-align: left;">Proceso finalizado con ${finalSummary.errores > 0 ? 'Advertencias' : 'Éxito'}.</p>
                <p style="text-align: left; font-weight: bold; color: green;">⏱️ Tiempo de procesamiento: ${duration} segundos</p>
                <ul style="text-align: left; list-style-type: none; padding-left: 0;">
                    <li>✅ **Agregados:** ${finalSummary.agregar || 0}</li>
                    <li>🔄 **Actualizados:** ${finalSummary.actualizar || 0}</li>
                    <li>🗑️ **Eliminados:** ${finalSummary.eliminar || 0}</li>
                    <li style="${finalSummary.errores > 0 ? 'color: red; font-weight: bold;' : 'color: green;'}">
                        ${finalSummary.errores > 0 ? '🚨' : '✅'} **Errores Totales:** ${finalSummary.errores || 0}
                    </li>
                </ul>
                
                ${detailedErrorsHtml} `; // Inyección del detalle de errores
            
            // Determinar el ícono y título final
            const finalIcon = finalSummary.errores > 0 ? 'warning' : 'success';
            const finalTitle = finalSummary.errores > 0 ? 'Carga Finalizada con Advertencias' : '¡Carga Exitosa!';
            
            await mostrarAlerta({ 
                title: finalTitle, 
                html: htmlMessage, 
                icon: finalIcon, 
                showConfirmButton: true, // Forzar la aparición del botón "OK"
                timer: undefined        // Asegurar que no haya un temporizador                
            });

        } // <-- Cierre del IF (resultCloud.success)

    } // <-- Cierre del TRY principal

    catch (error) {
        // =========================================================
        // MANEJO DE ERRORES CRÍTICOS (General Catch)
        // =========================================================
        console.error("Error CRÍTICO en la carga masiva (Frontend):", error);
        
        let errorMessage = error.message || "Ocurrió un error desconocido. Revise los logs del navegador.";
        
        // Si el error viene de la Cloud Function (Error 400/500), se extrae el mensaje y el detalle
        if (error.apiResponse && typeof error.apiResponse === 'object') {
            
            errorMessage = error.apiResponse.message || errorMessage;
            
            if (error.apiResponse.errors && error.apiResponse.errors.length > 0) {
                 // Errores de validación previa (del bloque F en el backend)
                let detailList = error.apiResponse.errors.map(e => `- ${e.message}`).join('<br>');
                errorMessage += `<br><br><b>Detalle de Validación Previa:</b><br><ul style="text-align: left; padding-left: 20px;">${detailList}</ul>`;
            }
        }

        await mostrarAlerta({
            title: 'Error de Procesamiento',
            html: `Ocurrió un error crítico: <br><br><strong>${errorMessage}</strong>`,
            icon: 'error'
        });

        // Limpia el input de archivo para permitir una nueva selección
        if (fileInput) fileInput.value = '';
    }
} // <-- Cierre de la función procesarCargaMasiva

function validarEncabezados(encabezados) {
    const errores = [];
    ENCABEZADOS_REQUERIDOS_.forEach(encabezadoRequerido => {
        if (!encabezados.includes(encabezadoRequerido)) {
            errores.push(encabezadoRequerido);
        }
    });
    return errores;
}
function validarDatosResidentes(datos, encabezados) {
    const errores = [];
    const indexMap = {};

    // 1. Mapear índices de encabezados
    ENCABEZADOS_REQUERIDOS_.forEach(encabezado => {
        indexMap[encabezado] = encabezados.indexOf(encabezado);
    });

    datos.forEach((fila, indice) => {
        const numeroLinea = indice + 2; // +1 por el índice base 0, +1 por la fila de encabezados
        let errorEnFila = false;

        // 2. Validar campos obligatorios
        ENCABEZADOS_REQUERIDOS_.forEach(campo => {
            const index = indexMap[campo];
            // Si el índice es -1 (no se encontró) ya fue capturado por validarEncabezados, pero se revisa por precaución.
            if (index !== -1) {
                const valor = fila[index] !== undefined && fila[index] !== null ? String(fila[index]).trim() : '';
                if (!valor) {
                    errores.push({
                        tipo: 'Campo Vacío',
                        linea: numeroLinea,
                        descripcion: `El campo obligatorio '${campo.toUpperCase()}' está vacío.`
                    });
                    errorEnFila = true;
                }
            }
        });

        // Si ya hay errores de campo vacío, no se procede a validaciones de formato en esta fila para evitar redundancia
        if (errorEnFila) return; 

        // 3. Validar Estatus
        const estatusIndex = indexMap['estatus'];
        if (estatusIndex !== -1) {
            const estatusDesc = String(fila[estatusIndex] || '').toLowerCase().trim();
            if (!ESTATUS_CATALOGO_MAP_DESC_TO_ID[estatusDesc]) {
                errores.push({
                    tipo: 'Estatus Inválido',
                    linea: numeroLinea,
                    descripcion: `El estatus '${fila[estatusIndex]}' no es un estatus válido o reconocido.`
                });
            }
        }
        
        // 4. Validar Formato del Correo (email)
        const emailIndex = indexMap['email'];
        if (emailIndex !== -1) {
            const emailValor = String(fila[emailIndex] || '').trim();
            if (emailValor && !EMAIL_REGEX.test(emailValor)) {
                errores.push({
                    tipo: 'Formato Inválido',
                    linea: numeroLinea,
                    descripcion: `El valor '${emailValor}' en el campo 'EMAIL' no es un formato de correo válido.`
                });
            }
        }
    });

    return errores;
}
function exportarErroresAExcel(errores) {
    // Definir los encabezados del archivo de errores
    const encabezados = ["Tipo de Error", "Línea", "Descripción"];
    // Mapear el array de objetos a un array de arrays para el formato de Excel
    const datosParaExportar = errores.map(error => [error.tipo, error.linea, error.descripcion]);
    
    // Crear una nueva hoja de trabajo y añadir los datos
    const ws = XLSX.utils.aoa_to_sheet([encabezados, ...datosParaExportar]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Errores");

    // Descargar el archivo
    XLSX.writeFile(wb, "errores_carga_masiva.xlsx");
}
function exportarAExcel() {
    // 🚨 MODIFICADO: Agregado 'Email' a la exportación
    const datosParaExportar = _FiltradosParaExportar.map(item => ({
        Clave: item.clave,
        Nombre: item.nombre,
        Residencia: item.residencia,
        Email: item.email || 'N/A', 
        Estatus: ESTATUS_CATALOGO_MAP_ID_TO_DESC[item.id_estatus] || 'Desconocido'
    }));
    const worksheet = XLSX.utils.json_to_sheet(datosParaExportar);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Residentes");
    XLSX.writeFile(workbook, "catalogo_residentes.xlsx");
}
// 9. Eventos

let eventosConfigurados = false; 

function inicializarApp() {
    // ⭐ 1. APLICAR TRUCO DE URL LIMPIO INMEDIATAMENTE ⭐
    limpiarUrlInicial(); 
    
    // Aplicar las preferencias de tema y fondo (se mantiene aquí, aunque puedes moverla fuera del onAuthStateChanged)
    const preferencias = obtenerPreferenciasActuales();
    aplicarPreferencias(preferencias);
    
    // 2. INICIAR LISTENER DE AUTENTICACIÓN
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            uidCreadorActual = user.uid;
            
            // =========================================================================
            // === LÓGICA DE SESIÓN Y SEGURIDAD (TODA TU LÓGICA EXISTENTE) ===
            // =========================================================================
            const miSesionId = obtenerIdSesion();
            localStorage.setItem('sesionId', miSesionId);

            try {
                // Obtener y eliminar sesiones anteriores, y registrar la nueva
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
                        // 🚨 USANDO FUNCIÓN 'remove' IMPORTADA
                        if (typeof remove !== 'undefined') {
                            await remove(sesionRef); 
                        } else {
                            console.error("Función 'remove' de Firebase no definida.");
                        }
                    }
                }));

                await set(ref(database, `sesiones/${miSesionId}`), user.uid);
                console.log("Sesión registrada en la base de datos con ID:", miSesionId);

                // Listener para el cierre de sesión forzado por otra pestaña o timeout
                onValue(ref(database, `sesiones/${miSesionId}`), (snapshot) => {
                    if (!snapshot.exists()) {
                        console.log("Sesión eliminada. Cerrando sesión...");
                        manejarSesionCerrada();
                    }
                });

                // Iniciar o reiniciar el temporizador de inactividad
                // Asegúrate de que iniciarTemporizador reciba el ID del elemento y la función de deslogueo
                iniciarTemporizador(timerDisplay.id, () => desloguearUsuario());
                console.log("sali SiniciarTemporizador...");
                
                // Agrega los listeners de actividad (asegúrate de que actualizarActividadUsuario esté importada)
                document.addEventListener('mousemove', actualizarActividadUsuario);
                document.addEventListener('keydown', actualizarActividadUsuario);
                // =========================================================================
                // === FIN DE LÓGICA DE SESIÓN Y SEGURIDAD ===
                // =========================================================================
                
                // Carga de catálogos y datos
                await cargarEstatusCatalogo();
                llenarFiltrosEstatus();
                
                // ⭐ 3. CONFIGURAR EVENTOS UNA SOLA VEZ ⭐
                if (!eventosConfigurados) {
                    // Esta función debe contener el listener para btnVolver
                    configurarEventos(); 
                    eventosConfigurados = true; // Marca como configurado
                }
                
                // Carga inicial y listener de datos en tiempo real para residentes
                cargarCatalogo(true); // Carga inicial
                
                const residentesRef = ref(database, 'sgss/residentes');
                // Listener de Firebase DB para mantener el catálogo en tiempo real
                onValue(residentesRef, (snapshot) => {
                    _todosLosOriginales = [];
                    if (snapshot.exists()) {
                        snapshot.forEach(childSnapshot => {
                            _todosLosOriginales.push({
                                id: childSnapshot.key,
                                ...childSnapshot.val()
                            });
                        });
                    }
                    _todosLosOriginales.sort((a, b) => a.clave.localeCompare(b.clave));
                    _FiltradosActuales = aplicarFiltros(_todosLosOriginales);
                    _FiltradosParaExportar = [..._FiltradosActuales];
                    const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } =
                        obtenerPaginaDeDatos(TIPO_PAGINACION, _FiltradosActuales);
                    renderizarTarjetas(items);
                    renderPagination(totalPaginas, paginaActual, hayPaginaAnterior, hayPaginaSiguiente);
                });


            } catch (error) {
                console.error('Error durante la inicialización de la sesión o la carga de datos:', error);
                await desloguearUsuario(); // Desloguear si hay un problema crítico
                return;
            }
        } else {
            // Usuario no autenticado: redirigir
            manejarSesionCerrada();
        }
    });
}

document.addEventListener('DOMContentLoaded', inicializarApp);

// 9. Funciones de Navegación
function limpiarUrlInicial() {
    // URL limpia que quieres mostrar en el navegador
    const rutaLimpia = '/gestion-residentes'; 
    
    // Solo reemplazamos si el URL actual no es ya el limpio para evitar duplicados en el historial
    if (!window.location.pathname.endsWith(rutaLimpia) && window.location.pathname.includes('cResidentes.html')) {
        console.log(`URL actual: ${window.location.pathname}. Reemplazando con navegación suave: ${rutaLimpia}`);
        
        // history.replaceState(): Reemplaza la entrada actual, borrando el 'cResidentes.html' del historial
        // para que la tecla "Atrás" vaya directamente al login.
        window.history.replaceState(null, '', rutaLimpia);
        
        console.log(`URL en la barra de direcciones cambiado a: ${rutaLimpia}`);
    }
}

async function manejarVolver() {
    const result = await Swal.fire({
        title: '¿Cerrar Sesión?',
        text: "Serás redirigido a la página de acceso.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sí, cerrar sesión',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        // Llama a la función importada de sesionManager.js que maneja el deslogueo.
        if (typeof desloguearUsuario === 'function') {
            await desloguearUsuario();
        } else {
            console.error("Función desloguearUsuario no definida. Redirigiendo a mano.");
            window.location.href = '../index.html'; // Redirección de emergencia
        }
    }
}

function configurarEventos() {
    // Escuchador de Volver/Cerrar Sesión
    if (btnVolver) btnVolver.addEventListener('click', manejarVolver); 
    
    // Escuchadores de eventos CRUD
    if (btnAgregar) btnAgregar.addEventListener('click', () => mostrarFormulario(null));
    if (btnCancelarFormulario) btnCancelarFormulario.addEventListener('click', ocultarFormulario);
    if (formulario) formulario.addEventListener('submit', guardar);
    
    // Escuchadores de Busqueda y Filtro
    // Nota: Llama a cargarCatalogo(true) para reiniciar la paginación después del filtro.
    if (inputBusqueda) inputBusqueda.addEventListener('input', () => cargarCatalogo(true));
    if (filtroEstatusBusqueda) filtroEstatusBusqueda.addEventListener('change', () => cargarCatalogo(true));
    
    // Listeners de Paginación
    if (botonPaginaAnterior) botonPaginaAnterior.addEventListener('click', () => {
        retrocederPagina(TIPO_PAGINACION);
        cargarCatalogo(false); // No reiniciar filtros/paginación, solo avanzar
    });
    if (botonPaginaSiguiente) botonPaginaSiguiente.addEventListener('click', () => {
        avanzarPagina(TIPO_PAGINACION);
        cargarCatalogo(false); // No reiniciar filtros/paginación, solo avanzar
    });

    // Listeners de Carga Masiva y Exportación
    const archivoCargaMasiva = document.getElementById('archivoCargaMasiva');
    if (btnCargaMasiva) btnCargaMasiva.addEventListener('click', () => {
        if (archivoCargaMasiva) archivoCargaMasiva.click();
    });
    if (archivoCargaMasiva) archivoCargaMasiva.addEventListener('change', procesarCargaMasiva);
    
    if (btnExportarExcel) btnExportarExcel.addEventListener('click', () => {
        // Asegúrate de que 'exportarAExcel' esté definido o se importe.
        if (typeof exportarAExcel !== 'undefined') {
            exportarAExcel(_FiltradosParaExportar, 'Residentes');
        } else {
            console.error("La función exportarAExcel no está definida.");
        }
    });
    
    // Marcar que los eventos ya fueron configurados para evitar duplicados
    console.log("Todos los Eventos de la Interfaz Configurados.");
}


