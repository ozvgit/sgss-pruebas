// sQR.js

// =======================================================
// 1. Importaciones de Firebase y configuración
// =======================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, push, set, onValue, update, remove, query, orderByChild, equalTo, get, child } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { firebaseConfig } from '../../scripts/sConfig.js'; 

// Importaciones de módulos locales (adaptadas a tu lista)
import {
    obtenerIdSesion,
    manejarSesionCerrada,
    iniciarTemporizador,
    actualizarActividadUsuario,
    desloguearUsuario
} from '../../scripts/sesionManager.js';
import { sessionManager } from '../../scripts/sesionManager.js';
import { mostrarAlerta, cerrarAlerta } from '../../scripts/sUtils.js'; 
import { registrarLog } from '../../scripts/slogManager.js';
//import { interfaceImages } from '../../scripts/mainUI.js'; // Importado pero no usado aquí
import {
    reiniciarPaginacionPorTipo,
    obtenerPaginaDeDatos,
    avanzarPagina,
    retrocederPagina
} from '../../scripts/Paginacion.js'; // Importado pero no usado aquí
import { interfaceImages } from '../../scripts/mainUI.js';

// Inicialización de Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app); 

// Acceso a la librería global de compresión (asumimos que está en el HTML)
const imageCompression = window.imageCompression; 

const volverMenuCallback = () => {
    // Lógica para redirigir al usuario al menú principal
    console.log('Volviendo al menú anterior...');
    manejarSesionCerrada(); 
    sessionManager.manejarSesionCerrada(); 
};

// =======================================================
// 2. DECLARACIÓN DE VARIABLES DE ESTADO Y DOM
// =======================================================

let currentUserId = null; 
let capturedResidenteBlob = null; // Blob COMPRIMIDO de la imagen final
let residenteStream = { stream: null, videoTrack: null }; // Objeto para controlar el stream
let btnFlotanteVolver;
let idToken = null;
const defaultBackgroundUrl = interfaceImages.length > 0 ? interfaceImages[0].url : '';
let qrGenerado = false; // Flag para controlar si ya se generó un QR

// Elementos del DOM (Se inicializarán en initializeDomElements)
let idResidenteFotoInput;
let residenteCameraPreview;
let residentePhotoPreview; 
let residenteCanvas;
let residentePhotoDataURLInput;
let residenteCameraStatus;
let startResidenteCameraButton;
let captureResidentePhotoButton;
let stopResidenteCameraButton;
let btnFlotanteSeleccionar; 
let idResidenteFileNameDisplay;
let qrCodeContainer; 
let btnFlotanteDescargar;
let btnFlotanteNuevoQR; 
let qrForm; 
let fechaRegistroInput;
let diaVisitaInput;
//let btnFlotanteVolver;
//let placasInput; // 
//let modeloInput; // 
let placasInput; 
let modeloInput; 
let colorInput;  
let tipoVisitaVehiculoInput;
let tipoVisitaPieInput;
let camposVehiculoContainer;
const timerDisplay = document.getElementById('timer-value'); 
const tituloPrincipalElement = document.getElementById('tituloPrincipal'); 

// =======================================================
// 3. FUNCIONES DE CÁMARA, ARCHIVO Y COMPRESIÓN
// =======================================================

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

async function compressImage(imageFile) {
    if (!imageCompression) {
        console.error("browser-image-compression no está disponible.");
        mostrarAlerta('Error', 'Fallo al cargar la librería de compresión.', 'error');
        return imageFile; 
    }

    const options = {
        maxSizeMB: 0.5, // 500 KB
        maxWidthOrHeight: 800, 
        useWebWorker: true,
        fileType: 'image/jpeg',
        initialQuality: 0.8,
    };
    try {
        console.log(`Comprimiendo imagen (Original: ${(imageFile.size / 1024 / 1024).toFixed(2)} MB)`);
        const compressedFile = await imageCompression(imageFile, options);
        console.log(`Comprimida a: ${(compressedFile.size / 1024 / 1024).toFixed(2)} MB`);
        return compressedFile;
    } catch (error) {
        console.error('Error durante la compresión de la imagen:', error);
        registrarLog(`Error en compresión de imagen: ${error.message}`, 'error');
        mostrarAlerta('Error de Compresión', `No se pudo comprimir la imagen: ${error.message}`, 'error');
        return imageFile; 
    }
}

function stopCamera() {
    // 1. Detiene el stream
    if (residenteStream.stream) {
        residenteStream.stream.getTracks().forEach(track => track.stop());
        residenteStream.stream = null;
        residenteStream.videoTrack = null;
    }
    
    // 2. OCULTA EL <VIDEO> (Cámara en vivo)
    residenteCameraPreview.srcObject = null;
    residenteCameraPreview.style.display = 'none'; 
    residenteCameraPreview.classList.remove('hidden'); 

    // 3. OCULTA Y LIMPIA EL <img> de previsualización (manteniendo la foto si fue capturada/seleccionada)
    // NOTA: Si queremos mantener la foto previa a la detención (para el envío), no limpiaríamos aquí el src.
    // Pero como se usa para CANCELAR, lo mantenemos como estaba:
    if (residentePhotoPreview) {
        // Solo ocultamos la previsualización de la foto, su contenido se limpia al resetear el formulario.
        residentePhotoPreview.style.display = 'none'; 
        residentePhotoPreview.classList.remove('hidden'); 
        residentePhotoPreview.src = ''; // Limpiar el src para asegurar que no muestre nada
    }
    
    residenteCameraStatus.textContent = 'Cámara detenida.';

    // 4. Restaura botones y habilita input de archivo
    startResidenteCameraButton.style.display = 'flex';       // Muestra: Iniciar Cámara
    captureResidentePhotoButton.style.display = 'none';     // Oculta: Capturar Foto
    btnFlotanteSeleccionar.style.display = 'flex';          // Muestra: Seleccionar Archivo
    
    // ⭐️ AJUSTE CLAVE: Ocultar el nuevo botón de Detener/Cancelar ⭐️
    if (stopResidenteCameraButton) {
        stopResidenteCameraButton.style.display = 'none';
    }
    
    idResidenteFotoInput.disabled = false;
}

async function startCamera() {
    if (residenteStream.stream) stopCamera(); // Llama a stopCamera para limpiar vistas

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        
        // ⭐️ Mostrar <video>, ocultar <img> de previsualización ⭐️
        residenteCameraPreview.srcObject = stream;
        residenteCameraPreview.style.display = 'block'; // HACE VISIBLE EL VIDEO
        if (residentePhotoPreview) residentePhotoPreview.style.display = 'none'; // OCULTA LA IMAGEN ESTÁTICA
        
        // Control de botones flotantes 
        startResidenteCameraButton.style.display = 'none';      // Oculta: Iniciar Cámara
        captureResidentePhotoButton.style.display = 'flex';     // Muestra: Capturar Foto
        btnFlotanteSeleccionar.style.display = 'none';          // Oculta: Seleccionar Archivo
        
        // ⭐️ AJUSTE CLAVE: Mostrar el botón de Detener/Cancelar ⭐️
        if (stopResidenteCameraButton) {
            stopResidenteCameraButton.style.display = 'flex'; 
        }
        
        residenteCameraStatus.textContent = 'Cámara iniciada.';
        residenteStream.stream = stream;
        residenteStream.videoTrack = stream.getVideoTracks()[0]; 
        
        // Limpiar estado
        idResidenteFotoInput.value = '';
        idResidenteFotoInput.disabled = true; 
        idResidenteFileNameDisplay.textContent = '';
        residentePhotoDataURLInput.value = ''; 
        capturedResidenteBlob = null; 
        
    } catch (err) {
        console.error("Error al iniciar la cámara:", err);
        registrarLog(`Error al iniciar la cámara: ${err.message}`, 'error');
        residenteCameraStatus.textContent = 'Error: No se pudo iniciar la cámara.';
        residenteCameraPreview.style.display = 'none'; // Asegura que el video se oculte si hay error
        
        // Restaurar controles si falla
        startResidenteCameraButton.style.display = 'flex';
        captureResidentePhotoButton.style.display = 'none';
        btnFlotanteSeleccionar.style.display = 'flex';
        
        // ⭐️ AJUSTE CLAVE: Ocultar el botón de Detener/Cancelar en caso de fallo ⭐️
        if (stopResidenteCameraButton) {
            stopResidenteCameraButton.style.display = 'none'; 
        }
        
        idResidenteFotoInput.disabled = false;
        
        mostrarAlerta('Error de Cámara', 'No se pudo iniciar la cámara. Verifica permisos.', 'error');
    }
}

async function capturePhoto() {
    if (!residenteStream.stream) {
        mostrarAlerta('Error', 'La cámara no está activa para capturar.', 'error');
        return null;
    }

    if (residenteCameraPreview.readyState < 2) { 
        await new Promise(resolve => residenteCameraPreview.onloadeddata = resolve);
    }

    residenteCanvas.width = residenteCameraPreview.videoWidth;
    residenteCanvas.height = residenteCameraPreview.videoHeight;
    const context = residenteCanvas.getContext('2d');
    context.drawImage(residenteCameraPreview, 0, 0, residenteCanvas.width, residenteCanvas.height);
    const imageDataURL = residenteCanvas.toDataURL('image/jpeg', 0.9);

    stopCamera(); // Detiene el stream y OCULTA AMBOS (VIDEO E IMAGEN)

    try {
        const response = await fetch(imageDataURL);
        const originalBlob = await response.blob();
        
        // Compresión
        const imageFile = new File([originalBlob], "residente_temp_capture.jpeg", {type: 'image/jpeg'});
        const compressedBlob = await compressImage(imageFile);
        capturedResidenteBlob = compressedBlob; 

        // ⭐️ CORRECCIÓN CLAVE: Leer y MOSTRAR el BLOB COMPRIMIDO ⭐️
        const reader = new FileReader();
        reader.onload = function(e) {
            const finalDataURL = e.target.result;
            residentePhotoDataURLInput.value = finalDataURL;
            idResidenteFileNameDisplay.textContent = `Foto de cámara (${(compressedBlob.size / 1024).toFixed(1)} KB)`;
            
            if (residentePhotoPreview) {
                residentePhotoPreview.src = finalDataURL;
                residentePhotoPreview.style.display = 'block'; // ⭐️ MOSTRAR SOLO LA IMAGEN
            }
        };
        reader.readAsDataURL(compressedBlob); 
        
        residenteCameraStatus.textContent = 'Foto capturada y comprimida.';
        return compressedBlob;
    } catch (error) {
        console.error("Error al procesar Data URL:", error);
        registrarLog(`Error al procesar Data URL de foto: ${error.message}`, 'error');
        residenteCameraStatus.textContent = 'Error al procesar la foto.';
        capturedResidenteBlob = null;
        mostrarAlerta('Error', 'No se pudo procesar la foto capturada.', 'error');
        return null;
    }
}

async function handleFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;

    stopCamera(); // Detiene cámara y OCULTA AMBOS (VIDEO E IMAGEN)

    idResidenteFileNameDisplay.textContent = file.name;
    residenteCameraStatus.textContent = 'Archivo seleccionado.';

    try {
        // Compresión
        if (!file.type.startsWith('image/')) {
            mostrarAlerta('Advertencia', 'El archivo no parece ser una imagen.', 'warning');
        }
        const compressedFile = await compressImage(file);
        capturedResidenteBlob = compressedFile; 
        residenteCameraStatus.textContent = `Archivo seleccionado y comprimido (${(compressedFile.size / 1024).toFixed(1)} KB).`;

        // ⭐️ CORRECCIÓN CLAVE: Leer y MOSTRAR el BLOB COMPRIMIDO ⭐️
        const reader = new FileReader();
        reader.onload = function(e) {
            const finalDataURL = e.target.result;
            residentePhotoDataURLInput.value = finalDataURL;

            if (residentePhotoPreview) {
                residentePhotoPreview.src = finalDataURL; 
                residentePhotoPreview.style.display = 'block'; // ⭐️ MOSTRAR SOLO LA IMAGEN
            }
        };
        reader.readAsDataURL(capturedResidenteBlob); 
        
    } catch (error) {
        console.error("Error al manejar archivo seleccionado:", error);
        registrarLog(`Error al manejar archivo seleccionado: ${error.message}`, 'error');
        mostrarAlerta('Error', 'No se pudo procesar el archivo.', 'error');
    }
}


function validarRangoDiaVisita(registroDateStr, visitaDateStr) {
    
    // Función robusta para convertir la cadena de fecha a objeto Date a medianoche (00:00:00)
    const parseDateRobust = (dateStr) => {
        let parts;
        let day, month, year;

        // ⭐️ 1. VERIFICACIÓN DE INTEGRIDAD Y FORMATO ⭐️
        if (!dateStr) {
            throw new Error(`Cadena de fecha vacía.`);
        }

        if (dateStr.includes('-')) {
            // Caso 1: Formato YYYY-MM-DD (de input type="date")
            parts = dateStr.split('-'); 
            year = parts[0];
            month = parts[1]; // El mes en este formato ya es el valor que queremos
            day = parts[2];
        } else if (dateStr.includes('/')) {
            // Caso 2: Formato DD/MM/YYYY (de input type="text")
            parts = dateStr.split('/');
            day = parts[0];
            month = parts[1];
            year = parts[2];
        } else {
            throw new Error(`Formato de fecha no reconocido: ${dateStr}`);
        }
        
        // ⭐️ 2. CREACIÓN DEL OBJETO DATE ⭐️
        // new Date(year, monthIndex, day) - monthIndex es (mes - 1)
        const dateObj = new Date(year, month - 1, day);
        dateObj.setHours(0, 0, 0, 0); 

        // Verificación de validez (evita el RangeError)
        if (isNaN(dateObj.getTime())) {
            throw new Error(`Valores de fecha inválidos para: ${dateStr}`);
        }
        
        console.log(`LOG VALIDATE: Parsed ${dateStr} into Date (Robust): ${dateObj.toISOString()}`); 
        return dateObj;
    };

    try {
        console.log(`LOG VALIDATE: Iniciando validación. Registro: ${registroDateStr}, Visita: ${visitaDateStr}`);
        
        const fechaRegistro = parseDateRobust(registroDateStr);
        const fechaVisita = parseDateRobust(visitaDateStr);
        
        const timeRegistro = fechaRegistro.getTime();
        const timeVisita = fechaVisita.getTime();

        // 1. Límite Mínimo: La fecha de visita no puede ser anterior a la de registro
        if (timeVisita < timeRegistro) {
            console.warn("LOG VALIDATE: FALLO - Visita anterior al Registro.");
            mostrarAlerta({ title: 'Fecha Inválida', text: 'La fecha de visita no puede ser anterior a la fecha de registro.', icon: 'warning' });
            return false;
        }

        // 2. Límite Máximo: No debe exceder los 3 días siguientes (4to día NO permitido)
        const MILLISECONDS_IN_THREE_DAYS = 3 * 24 * 60 * 60 * 1000;
        
        // ⭐️ CORRECCIÓN: La declaración y asignación debe ser secuencial ⭐️
        const timeLimiteMaximo = timeRegistro + MILLISECONDS_IN_THREE_DAYS;
        
        const fechaLimite = new Date(timeLimiteMaximo);
        console.log(`LOG VALIDATE: Límite Máximo calculado (3 días después): ${fechaLimite.toISOString()}`);
        
        if (timeVisita > timeLimiteMaximo) {
            console.warn("LOG VALIDATE: FALLO - Visita excede el límite de 3 días.");
            
            // Calculamos la fecha límite para el mensaje de alerta
            const formatter = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const limiteStr = formatter.format(fechaLimite);
            
            mostrarAlerta({ title: 'Fecha Inválida', 
                            text: `La visita no puede ser programada más allá de 3 días (Máx: ${limiteStr}).`, 
                            icon: 'warning' });
            return false;
        }
        
        console.log("LOG VALIDATE: Validación de rango EXITOSA.");
        return true; 

    } catch (error) {
        // Captura el error de formato si la cadena de entrada es mala
        console.error("ERROR VALIDATE: Fallo al procesar fechas.", error.message);
        mostrarAlerta({ title: 'Error de Validación', 
                        text: `Error al procesar el formato de fecha. Asegúrese de que el formato sea correcto. (Detalle: ${error.message})`, 
                        icon: 'error' });
        return false;
    }
}

function getCurrentCSTDateFormatted() {
    console.log("LOG: 1. Iniciando getCurrentCSTDateFormatted (Mexico_City)...");
    try {
        const now = new Date();
        
        // 1. Obtener la fecha en formato YYYY-MM-DD para asegurar que el día es correcto en CST (CDMX)
        const cstDateStr = now.toLocaleDateString('en-CA', { 
            year: 'numeric', 
            month: '2-digit', 
            day: '2-digit', 
            timeZone: 'America/Mexico_City' // ⭐️ ZONA HORARIA CDMX ⭐️
        }).replace(/\//g, '-'); 

        // 2. Extraer los componentes: cstDateStr será, por ejemplo, "2025-10-23"
        const [year, month, day] = cstDateStr.split('-'); 
        
        // 3. Formatear directamente como DD/MM/YYYY
        const formattedDate = `${day}/${month}/${year}`;
        
        console.log(`LOG: 2. Fecha CST (CDMX) corregida y formateada: ${formattedDate}`);
        return formattedDate;
    } catch (e) {
        console.error("ERROR: Fallo al calcular la fecha CST (CDMX).", e);
        return '';
    }
}


function embedQrIdInImage(qrBase64, qrId, userId) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        
        img.onload = function() {
            // =======================================================
            // 1. Configuración de Dimensiones y Lienzo
            // =======================================================
            const ORIGINAL_QR_SIZE = img.width; 
            
            // Valores ajustados (manteniendo el área grande, pero ajustaremos la fuente)
            const SCALED_QR_DISPLAY_SIZE = 400; // Tamaño fijo para el QR dentro del Canvas
            const PADDING = 20; 
            const TEXT_HEIGHT_AREA = 100; // Área designada para el texto de los dos IDs
            
            const totalWidth = SCALED_QR_DISPLAY_SIZE;
            const totalHeight = SCALED_QR_DISPLAY_SIZE + PADDING + TEXT_HEIGHT_AREA;
            
            // Crear el lienzo (Canvas)
            const canvas = document.createElement('canvas');
            canvas.width = totalWidth;
            canvas.height = totalHeight;
            const ctx = canvas.getContext('2d');
            
            // Fondo blanco para todo el canvas
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, totalWidth, totalHeight); 
            
            // 2. Dibujar la imagen del QR escalada
            ctx.drawImage(img, 
                          0, 0, ORIGINAL_QR_SIZE, ORIGINAL_QR_SIZE, // Fuente
                          0, 0, SCALED_QR_DISPLAY_SIZE, SCALED_QR_DISPLAY_SIZE); // Destino
            
            // =======================================================
            // 3. Dibujar el Texto de los IDs
            // =======================================================
            
            ctx.fillStyle = 'black';
            ctx.textAlign = 'center';
            const xPosition = totalWidth / 2;
            
            // --- ID del Residente (Línea superior) ---
            // ⭐️ CAMBIO: Fuente más pequeña (de 22px a 16px) ⭐️
            ctx.font = '16px sans-serif'; 
            const yPositionUser = SCALED_QR_DISPLAY_SIZE + PADDING + 10; 
            ctx.fillText(`RESIDENTE ID: ${userId}`, xPosition, yPositionUser);
            
            // --- ID de la Visita (Línea inferior y más destacada) ---
            // ⭐️ CAMBIO: Fuente más pequeña (de 30px a 24px) ⭐️
            ctx.font = 'bold 16px sans-serif'; 
            const yPositionQr = SCALED_QR_DISPLAY_SIZE + PADDING + 55; // Ajuste vertical
            ctx.fillText(`VISITA ID: ${qrId}`, xPosition, yPositionQr);
            
            // 4. Devolver el nuevo DataURL
            resolve(canvas.toDataURL('image/png'));
        };

        img.onerror = function() {
            reject(new Error("Error al cargar la imagen QR Base64."));
        };

        img.src = qrBase64;
    });
}

function generarShortId(length = 8) {
    // Caracteres seguros: mayúsculas y números (evita 0, O, 1, L)
    const characters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; 
    let result = '';
    for (let i = 0; i < length; i++) {
        result += characters.charAt(Math.floor(Math.random() * characters.length));
    }
    return result;
}

/*
window.iniciarGeneracionQRAsincrona = async (data) => {
    // ⭐️ IMPORTANTE: Reemplaza ESTA URL con la URL REAL de tu función desplegada
    const cloudFunctionUrl = "https://us-central1-sgss-corporativo1616.cloudfunctions.net/generateAndSaveQr"; 
        
    try {
        // Mostrar alerta de carga
        Swal.fire({
            title: 'Creando Registro...',
            html: 'Enviando datos y esperando QR.',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Llamada a la Cloud Function
        const response = await fetch(cloudFunctionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        const result = await response.json();
        Swal.close();

        if (response.ok && result.success) {
            
            const qrCodeDataURL = result.qrCodeDataURL; 
            const qrId = result.qrId; 
            const shortId = data.shortId;
            const userId = data.userId;
            let finalQrDataURL = qrCodeDataURL;

            // ⭐️ NUEVA LÓGICA: INCRUSTAR EL ID EN LA IMAGEN ⭐️
            try {
                if (qrCodeDataURL && shortId && userId) {
                    finalQrDataURL = await embedQrIdInImage(qrCodeDataURL, shortId, userId);
                }
            } catch (canvasError) {
                console.warn("Error al incrustar el ID en el Canvas. Usando QR original.", canvasError);
                // Si falla el Canvas, usamos el QR puro recibido del servidor.
            }
            
            // Mostrar el QR final (con o sin ID incrustado) en la UI
            if (window.qrCodeContainer && finalQrDataURL) {
                window.qrCodeContainer.innerHTML = `
                    <img src="${finalQrDataURL}" 
                         alt="Código QR de Visita" 
                         class="mx-auto w-64 h-auto border p-2 rounded-lg shadow-lg">
                `;
            }

            // ⭐️ HABILITAR EL BOTÓN DE DESCARGA (Ahora debe usar finalQrDataURL) ⭐️
            // Si la función toggleDescargaButton recibe el URL:
            // toggleDescargaButton(true, finalQrDataURL); 
            // Si solo habilita el botón y tú manejas el URL globalmente:
            window.qrDataUrlParaDescarga = finalQrDataURL; // Variable global para la descarga
            window.toggleDescargaButton(true);

            Swal.fire('Proceso Iniciado', result.message, 'success');
            
        } else {
            // Manejo de errores de servidor (incluyendo el 429 Límite Diario)
            window.toggleDescargaButton(false);
            const message = result.message || 'Error desconocido al crear la visita.';
            Swal.fire('Error de Servidor', message, 'error');
        }
        return result;

    } catch (error) {
        Swal.close();
        window.toggleDescargaButton(false);
        console.error("Error al llamar a la función HTTP:", error);
        Swal.fire('Error de Comunicación', `No se pudo conectar con el servidor: ${error.message}`, 'error');
        return { success: false, message: error.message };
    }
};*/

window.iniciarGeneracionQRAsincrona = async (data) => {
    // ⭐️ Referencia al botón usando su ID ⭐️
    const generateQrBtn = document.getElementById('generateQrBtn');
    
    // 1. DESHABILITAR el botón inmediatamente para prevenir doble clic
    if (generateQrBtn) {
        generateQrBtn.disabled = true;
        //generateQrBtn.textContent = 'Generando...'; 
        generateQrBtn.classList.remove('bg-green-500', 'hover:bg-green-600'); // Asume color original
        generateQrBtn.classList.add('bg-gray-400', 'cursor-not-allowed'); // Aplica color de deshabilitado
    }
    
    // ⭐️ IMPORTANTE: Reemplaza ESTA URL con la URL REAL de tu función desplegada
    const cloudFunctionUrl = "https://us-central1-sgss-corporativo1616.cloudfunctions.net/generateAndSaveQr"; 
        
    try {
        // Mostrar alerta de carga
        Swal.fire({
            title: 'Creando Registro...',
            html: 'Enviando datos y esperando QR.',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Llamada a la Cloud Function
        const response = await fetch(cloudFunctionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        const result = await response.json();
        Swal.close();

        if (response.ok && result.success) {
            
            // ... (Lógica de incrustación y visualización del QR, sin cambios) ...
            const qrCodeDataURL = result.qrCodeDataURL; 
            const qrId = result.qrId; 
            const shortId = data.shortId;
            const userId = data.userId;
            let finalQrDataURL = qrCodeDataURL;

            try {
                if (qrCodeDataURL && shortId && userId) {
                    finalQrDataURL = await embedQrIdInImage(qrCodeDataURL, shortId, userId);
                }
            } catch (canvasError) {
                console.warn("Error al incrustar el ID en el Canvas. Usando QR original.", canvasError);
            }
            
            if (window.qrCodeContainer && finalQrDataURL) {
                window.qrCodeContainer.innerHTML = `
                    <img src="${finalQrDataURL}" 
                         alt="Código QR de Visita" 
                         class="mx-auto w-64 h-auto border p-2 rounded-lg shadow-lg">
                `;
            }

            window.qrDataUrlParaDescarga = finalQrDataURL;
            window.toggleDescargaButton(true);

            // 2. ✅ TRAS ÉXITO: Re-habilitar el botón y activar el flag.
            // Esto permite que el siguiente clic muestre la alerta en lugar de no hacer nada.
            qrGenerado = true;
            if (generateQrBtn) {
                generateQrBtn.disabled = false;
                generateQrBtn.classList.remove('bg-gray-400', 'cursor-not-allowed');
                generateQrBtn.classList.add('bg-green-500', 'hover:bg-green-600');
            }
            
            Swal.fire('¡QR Generado!', result.message, 'success');
            
        } else {
            // Manejo de errores de servidor (incluyendo duplicados)
            window.toggleDescargaButton(false);
            const message = result.message || 'Error desconocido al crear la visita.';
            Swal.fire('Error de Servidor', message, 'error');

            // 3. 🛑 TRAS ERROR: REHABILITAR EL BOTÓN 🛑
            if (generateQrBtn) {
                generateQrBtn.disabled = false;
                //generateQrBtn.textContent = 'Generar QR'; // O el texto original
                generateQrBtn.classList.remove('bg-gray-400', 'cursor-not-allowed');
                generateQrBtn.classList.add('bg-green-500', 'hover:bg-green-600');
            }
        }
        return result;

    } catch (error) {
        Swal.close();
        window.toggleDescargaButton(false);
        console.error("Error al llamar a la función HTTP:", error);
        Swal.fire('Error de Comunicación', `No se pudo conectar con el servidor: ${error.message}`, 'error');
        
        // 4. 🛑 TRAS FALLO DE COMUNICACIÓN: REHABILITAR EL BOTÓN 🛑
        if (generateQrBtn) {
            generateQrBtn.disabled = false;
            //generateQrBtn.textContent = 'Generar QR'; // O el texto original
            generateQrBtn.classList.remove('bg-gray-400', 'cursor-not-allowed');
            generateQrBtn.classList.add('bg-green-500', 'hover:bg-green-600');
        }
        return { success: false, message: error.message };
    }
};

window.guardarVisitaYGenerarQR = async () => {
    // ⭐️ NUEVA VALIDACIÓN: Si ya se generó un QR, mostrar alerta y detener.
    if (qrGenerado) {
        mostrarAlerta({
            title: 'Acción Requerida',
            text: 'Para crear otro QR, primero debes hacer clic en el botón "Crear Otro QR" (el ícono de rehacer).',
            icon: 'info'
        });
        return;
    }

    const fechaRegistro = fechaRegistroInput.value;
    const nombreVisitante = document.getElementById('nombreVisitante').value;
    const diaVisita = diaVisitaInput.value;

    const esVisitaVehicular = tipoVisitaVehiculoInput.checked;
    let placas = '';
    let modelo = '';
    let color = '';

    if (esVisitaVehicular) {
        placas = placasInput.value.trim();
        modelo = modeloInput.value.trim();
        color = colorInput.value.trim();

        if (!placas || !modelo || !color) {
            mostrarAlerta({ title: 'Datos Faltantes', text: 'Para visitas en vehículo, los campos Placas, Modelo y Color son obligatorios.', icon: 'warning' });
            return;
        }
    }

    // 2. Obtener la DataURL Base64 de la foto del Residente
    // La fuente de verdad para el Base64 final debe ser el input oculto
    const residentePhotoBase64 = residentePhotoDataURLInput.value; 

    // 3. Validar datos críticos
    if (!currentUserId) {
        mostrarAlerta({ title: 'Error de Sesión', 
                       text: 'El ID de usuario no está disponible.', 
                       icon: 'error' });
        return;
    }
    
    if (!fechaRegistro || !nombreVisitante || !diaVisita) {
        mostrarAlerta({ title: 'Datos Faltantes', 
                       text: 'Por favor, completa la Fecha de Registro, Nombre del Visitante y Día de la Visita.', 
                       icon: 'warning' });
        return;
    }

    if (!validarRangoDiaVisita(fechaRegistro, diaVisita)) {
        return; // Detiene la ejecución si la fecha no es válida
    }
    
    if (!residentePhotoBase64) { 
        mostrarAlerta({ title: 'Foto Requerida', 
                       text: 'Debes capturar o seleccionar la foto del residente.', 
                       icon: 'warning' });
        return;
    }

    const shortId = generarShortId();

    // 4. Crear el objeto de datos para enviar
    const visitaData = {
        userId: currentUserId, 
        fechaRegistro,
        nombreVisitante,
        diaVisita,
        placas, 
        modelo, 
        color,
        residentePhotoBase64: residentePhotoBase64, // Base64 de la foto comprimida
        shortId: shortId
    };

    // 5. Llamar a la Cloud Function HTTP para el procesamiento
    const result = await window.iniciarGeneracionQRAsincrona(visitaData);

    if (result.success) {
        // ⭐️ CORRECCIÓN CLAVE: SOLO DETENER LA CÁMARA ⭐️
        // Si hay éxito, detenemos la cámara para liberar recursos, pero NO limpiamos
        // el formulario ni el estado de la foto. Eso lo hace 'resetFormAndQrDisplay'.
        stopCamera(); 
    }
};

window.descargarImagenQR = () => {
    // El contenedor QR debe contener un elemento <img> con la DataURL
    const qrImage = qrCodeContainer ? qrCodeContainer.querySelector('img') : null;

    if (!qrImage) {
        mostrarAlerta({
            title: 'Error de Descarga', 
            text: 'No hay ninguna imagen de código QR visible para descargar.', 
            icon: 'warning'
        });
        return;
    }

    const dataURL = qrImage.src;
    // Creamos un enlace temporal (<a>) para forzar la descarga
    const a = document.createElement('a');
    a.href = dataURL;
    
    // Asignamos un nombre al archivo (usamos el nombre del visitante si está disponible)
    const nombreVisitante = document.getElementById('nombreVisitante')?.value || 'Visita';
    const diaVisita = document.getElementById('diaVisita')?.value || 'FechaDesconocida';
    
    a.download = `QR_${nombreVisitante}_${diaVisita}.png`;
    
    // Forzamos el click en el enlace y luego lo eliminamos
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

window.toggleDescargaButton = (enable) => { 
    if (btnFlotanteDescargar) {
        btnFlotanteDescargar.disabled = !enable;
        // Opcional: Remover o agregar clases para indicar disponibilidad
    }
}

/*
function resetFormAndQrDisplay(showAlert = true) {
    // 1. Limpiar el formulario y DataURL global
    
    // Al usar qrForm.reset(), SE BORRAN TODOS LOS CAMPOS.
    if (qrForm) {
        qrForm.reset();
    }
    
    // ⭐️ CORRECCIÓN CLAVE: REPOBLAR la fecha de registro ⭐️
    // Usamos la variable global/módulo. La función getCurrentCSTDateFormatted() 
    // debe estar disponible para obtener la fecha actual (CDMX).
    if (fechaRegistroInput) {
        try {
            // Obtenemos la fecha actual para el nuevo registro
            fechaRegistroInput.value = getCurrentCSTDateFormatted(); 
            // Aseguramos que el campo quede bloqueado para edición
            fechaRegistroInput.readOnly = true; 
        } catch (e) {
             console.error("Error al repoblar fecha de registro:", e);
        }
    }
    
    window.qrDataUrlParaDescarga = null;
    toggleDescargaButton(false);
    
    // 2. Limpiar el estado de la Foto y la Cámara
    
    // 🔴 CORRECCIÓN: Usamos la función stopCamera, que es más completa.
    stopCamera(); 
    
    capturedResidenteBlob = null; // LIMPIEZA ADICIONAL DE LA VARIABLE GLOBAL
    
    // 🔴 Ocultar elementos de previsualización y limpiar inputs ocultos
    if (residentePhotoPreview) residentePhotoPreview.style.display = 'none';
    if (residenteCameraPreview) residenteCameraPreview.style.display = 'none';
    if (residentePhotoDataURLInput) residentePhotoDataURLInput.value = ''; 
    if (idResidenteFileNameDisplay) idResidenteFileNameDisplay.textContent = 'Ningún archivo/foto seleccionada.'; // LIMPIEZA DE TEXTO

    // 🔴 Reestablecer estado visual de los botones de cámara/selección
    // Esto ya lo hace stopCamera(), pero no está mal repetirlo.
    if (captureResidentePhotoButton) captureResidentePhotoButton.style.display = 'none';
    if (startResidenteCameraButton) startResidenteCameraButton.style.display = 'flex'; 
    
    // 3. Limpiar el área de visualización del QR
    if (qrCodeContainer) {
        qrCodeContainer.innerHTML = `
            <div style="text-align: center; color: #aaa; padding: 20px; border: 2px dashed #333; border-radius: 8px;">
                El Código QR aparecerá aquí. Haz clic en el botón <i class="fas fa-qrcode"></i> para generarlo.
            </div>
        `;
    }
    
    // 4. Mostrar alerta de éxito
    if (showAlert) {
        Swal.fire({
            icon: 'info',
            title: 'Listo para Crear',
            text: 'Formulario limpiado. La fecha de registro actual se ha mantenido.',
            showConfirmButton: false,
            timer: 2000
        });
    }
}
*/
function resetFormAndQrDisplay(showAlert = true) {
    // ⭐️ Resetear el flag para permitir una nueva generación de QR
    qrGenerado = false;
    
    // ⭐️ Nuevo Paso 0: Referencia al Botón de Generar QR y Resetear su Estado ⭐️
    const generateQrBtn = document.getElementById('generateQrBtn');
    if (generateQrBtn) {
        generateQrBtn.disabled = false; // HABILITAR el botón
        //generateQrBtn.textContent = 'Generar QR'; // Restaurar el texto original
        generateQrBtn.classList.remove('bg-gray-400', 'cursor-not-allowed');
        generateQrBtn.classList.add('bg-green-500', 'hover:bg-green-600');
    }
    
    // 1. Limpiar el formulario y DataURL global
    if (qrForm) {
        qrForm.reset();
    }
    
    // ⭐️ CORRECCIÓN CLAVE: REPOBLAR la fecha de registro ⭐️
    if (fechaRegistroInput) {
        try {
            // Obtenemos la fecha actual para el nuevo registro
            fechaRegistroInput.value = getCurrentCSTDateFormatted(); 
            // Aseguramos que el campo quede bloqueado para edición
            fechaRegistroInput.readOnly = true; 
        } catch (e) {
            console.error("Error al repoblar fecha de registro:", e);
        }
    }
    
    window.qrDataUrlParaDescarga = null;
    toggleDescargaButton(false);

    // ⭐️ CORRECCIÓN: Llamar a la función que ajusta la visibilidad de los campos del vehículo.
    toggleCamposVehiculo();
    
    // 2. Limpiar el estado de la Foto y la Cámara
    stopCamera(); 
    
    capturedResidenteBlob = null; // LIMPIEZA ADICIONAL DE LA VARIABLE GLOBAL
    
    // 🔴 Ocultar elementos de previsualización y limpiar inputs ocultos
    if (residentePhotoPreview) {
        residentePhotoPreview.style.display = 'none';
        residentePhotoPreview.removeAttribute('src'); // ⭐️ CORRECCIÓN: Asegura que la imagen se elimine visualmente.
    }
    if (residenteCameraPreview) {
        residenteCameraPreview.style.display = 'none';
        residenteCameraPreview.srcObject = null;
    }
    if (residentePhotoDataURLInput) residentePhotoDataURLInput.value = ''; 
    if (idResidenteFileNameDisplay) idResidenteFileNameDisplay.textContent = 'Ningún archivo/foto seleccionada.'; // LIMPIEZA DE TEXTO
    if (idResidenteFotoInput) idResidenteFotoInput.value = ''; // ⭐️ CORRECCIÓN: Limpieza explícita del input de archivo.

    // 🔴 Reestablecer estado visual de los botones de cámara/selección
    if (captureResidentePhotoButton) captureResidentePhotoButton.style.display = 'none';
    if (startResidenteCameraButton) startResidenteCameraButton.style.display = 'flex'; 
    
    // 3. Limpiar el área de visualización del QR
    if (qrCodeContainer) {
        qrCodeContainer.innerHTML = `
            <div style="text-align: center; color: #aaa; padding: 20px; border: 2px dashed #333; border-radius: 8px;">
                El Código QR aparecerá aquí. Haz clic en el botón <i class="fas fa-qrcode"></i> para generarlo.
            </div>
        `;
    }
    
    // 4. Mostrar alerta de éxito
    if (showAlert) {
        Swal.fire({
            icon: 'info',
            title: 'Listo para Crear',
            text: 'Formulario limpiado. La fecha de registro actual se ha mantenido.',
            showConfirmButton: false,
            timer: 2000
        });
    }
}
// =======================================================
// 4. INICIALIZACIÓN Y ASIGNACIÓN DE EVENTOS
// =======================================================

function initializeDomElements() {

    residenteCameraPreview = document.getElementById('residenteCameraPreview');
    residentePhotoPreview = document.getElementById('residentePhotoPreview'); // <--- NUEVA ASIGNACIÓN
    residenteCanvas = document.getElementById('residenteCanvas');
    residentePhotoDataURLInput = document.getElementById('residentePhotoDataURL');
    residenteCameraStatus = document.getElementById('residenteCameraStatus');
    idResidenteFileNameDisplay = document.getElementById('idResidenteFileNameDisplay');

    startResidenteCameraButton = document.getElementById('startResidenteCamera');
    captureResidentePhotoButton = document.getElementById('captureResidentePhoto');
    stopResidenteCameraButton = document.getElementById('stopResidenteCamera');
    idResidenteFotoInput = document.getElementById('idResidenteFoto'); 
    btnFlotanteSeleccionar = document.getElementById('btnFlotanteSeleccionar'); 

    qrCodeContainer = document.getElementById('qrCodeContainer'); 
    btnFlotanteDescargar = document.getElementById('btnFlotanteDescargar');
    btnFlotanteNuevoQR = document.getElementById('btnFlotanteNuevoQR');
    qrForm = document.getElementById('formularioCRUD');
    fechaRegistroInput = document.getElementById('fechaRegistro');
    diaVisitaInput = document.getElementById('diaVisita');
    btnFlotanteVolver = document.getElementById('btnFlotanteVolver');
    placasInput = document.getElementById('placas');
    modeloInput = document.getElementById('modelo');
    colorInput = document.getElementById('color');
    tipoVisitaVehiculoInput = document.getElementById('tipoVisitaVehiculo');
    tipoVisitaPieInput = document.getElementById('tipoVisitaPie');
    camposVehiculoContainer = document.getElementById('camposVehiculo');

    if (!startResidenteCameraButton || !captureResidentePhotoButton || !idResidenteFotoInput || !residentePhotoPreview || !qrCodeContainer || !btnFlotanteDescargar || !btnFlotanteNuevoQR || !qrForm || !fechaRegistroInput || !diaVisitaInput || !tipoVisitaVehiculoInput || !tipoVisitaPieInput || !camposVehiculoContainer) {
         console.error("Faltan elementos críticos del DOM (botones flotantes, inputs o previsualización).");
         mostrarAlerta('Error de Inicialización', 'Faltan elementos HTML clave para la cámara.', 'error');
         return false;
    }
    // Aseguramos que el botón de captura esté oculto al inicio
    captureResidentePhotoButton.style.display = 'none';
    stopResidenteCameraButton.style.display = 'none';

    return true;
}

function toggleCamposVehiculo() {
    if (tipoVisitaPieInput.checked) {
        camposVehiculoContainer.style.display = 'none';
        // Limpiar valores por si acaso
        placasInput.value = '';
        modeloInput.value = '';
        colorInput.value = '';
    } else {
        camposVehiculoContainer.style.display = 'block';
    }
}

function setupEventListeners() {

    // 1. Inicializa los elementos del DOM. Si falla, detenemos la ejecución.
    if (!initializeDomElements()) return;

    // 2. Eventos de la cámara y selección de archivo
    
    // Inicia el stream de la cámara
    startResidenteCameraButton.addEventListener('click', startCamera);
    
    // Captura la foto del stream de la cámara
    captureResidentePhotoButton.addEventListener('click', capturePhoto);

    //Detiene el stream de la cámara (Cancelación) 
    stopResidenteCameraButton.addEventListener('click', stopCamera);
    
    // Maneja la selección de archivo (input hidden)
    idResidenteFotoInput.addEventListener('change', handleFileSelect);

    // Manejo de tipo de visita (vehículo/a pie)
    tipoVisitaVehiculoInput.addEventListener('change', toggleCamposVehiculo);
    tipoVisitaPieInput.addEventListener('change', toggleCamposVehiculo);

    // 3. Evento principal de envío de datos
    
    // Identificamos el botón principal que inicia el guardado
    const generateQrBtn = document.getElementById('generateQrBtn');
    
    if (generateQrBtn) {
        // ⭐️ ASIGNAMOS LA FUNCIÓN DE ENVÍO DE DATOS AL BOTÓN DE GENERAR QR ⭐️
        generateQrBtn.addEventListener('click', window.guardarVisitaYGenerarQR);
        console.log("Evento 'Guardar Visita y Generar QR' asignado al botón generateQrBtn.");
    } else {
        console.error("No se encontró el botón 'generateQrBtn'. La función de guardado no se activará.");
    }
    
    // 4. Inicializa la vista (oculta la previsualización estática al inicio)
    if (residentePhotoPreview) residentePhotoPreview.classList.add('hidden');

    if (btnFlotanteDescargar) {
        btnFlotanteDescargar.addEventListener('click', descargarImagenQR);
        console.log("Evento 'Descargar Imagen QR' asignado.");
    }
    if (btnFlotanteNuevoQR) {
        btnFlotanteNuevoQR.addEventListener('click', resetFormAndQrDisplay);
        console.log("Evento 'Crear Otro QR' asignado al botón flotante.");
    }

    if (fechaRegistroInput) { 
        console.log("LOG: 7. Intentando asignar valor a fechaRegistroInput.");
        try {
            const fechaHoy = getCurrentCSTDateFormatted();
            
            // ⭐️ 1. ELIMINAR CUALQUIER BLOQUEO ANTERIOR (Solo por seguridad) ⭐️
            fechaRegistroInput.readOnly = false;
            
            // ⭐️ 2. ASIGNAR EL VALOR ⭐️
            fechaRegistroInput.value = fechaHoy; 

            // ⭐️ 3. BLOQUEAR LA EDICIÓN (DESPUÉS DE LA ASIGNACIÓN) ⭐️
            fechaRegistroInput.readOnly = true; 
            
            console.log(`LOG: 8. Valor de fecha asignado (Interno): ${fechaRegistroInput.value}`);
            console.log(`Fecha de registro populada en setupEventListeners: ${fechaRegistroInput.value}`);
        } catch (e) {
            console.error("ERROR: 7. Fallo CRÍTICO al asignar el valor.", e);
        }
    }
    if (btnFlotanteVolver) {
        btnFlotanteVolver.addEventListener('click', volverMenuCallback);
        console.log("Evento 'Volver al Menú' asignado al botón btnFlotanteVolver.");
    }

    window.history.pushState(null, null, window.location.href);

    // 2. Escucha el evento 'popstate' (disparado por el botón 'Atrás').
    window.addEventListener('popstate', function(event) {
        // Camino 2: Botón 'Atrás' del navegador
        console.log("Detectado intento de ir atrás. Mandando a llamar a volverMenuCallback.");
        manejarSesionCerrada(); 
        sessionManager.manejarSesionCerrada(); 
    });

    // Llamada inicial para establecer la visibilidad correcta de los campos del vehículo
    toggleCamposVehiculo();

}

// =======================================================
// 5. LÓGICA DE AUTENTICACIÓN (Punto de entrada)
// =======================================================

onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUserId = user.uid;
        sessionManager.registrarSesionActiva(user.uid);

        if (timerDisplay) {
            const callbackCierre = () => sessionManager.desloguearUsuario('cierre_por_inactividad');
            sessionManager.iniciarTemporizador(timerDisplay.id, callbackCierre);
            document.addEventListener('mousemove', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, callbackCierre));
            document.addEventListener('keydown', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, callbackCierre));
        }

        registrarLog('Residente', 'SESION_ACTIVA_QR', `Sesión activa para el usuario ${user.uid} en Generación QR.`);
        console.log("Usuario autenticado:", currentUserId);
    } else {
        console.log("No hay usuario autenticado, iniciando sesión anónima...");
        signInAnonymously(auth).then((userCredential) => {
            currentUserId = userCredential.user.uid;
            console.log("Sesión anónima iniciada:", currentUserId);
        }).catch((error) => {
            console.error("Error al iniciar sesión anónima:", error);
            registrarLog(`Fallo en autenticación anónima: ${error.message}`, 'fatal');
            mostrarAlerta('Error de Autenticación', `No se pudo iniciar sesión en Firebase: ${error.message}`, 'error');
        });
        signInAnonymously(auth)
            .then(() => {
                registrarLog('Sistema', 'LOGIN_ANONIMO_QR', 'Iniciando sesión anónima para generación de QR.');
            })
            .catch((error) => {
                console.error("Error al iniciar sesión anónima:", error);
                registrarLog(`Fallo en autenticación anónima: ${error.message}`, 'fatal');
                mostrarAlerta('Error de Autenticación', `No se pudo iniciar sesión en Firebase: ${error.message}`, 'error');
            });
    }

    // Aplicar preferencias de interfaz al cargar el DOM o cambiar de usuario
    aplicarPreferencias(obtenerPreferenciasActuales());

    // Configura los eventos del DOM después de la autenticación
    setupEventListeners();
});