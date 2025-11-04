// qr-scanner-logic.js

// Acceder a las instancias de Firebase desde el objeto window
// Estas variables han sido adjuntadas a window por app.js
const firebaseStorage = window.firebaseStorage;
const firebaseStorageRef = window.firebaseStorageRef;
const firebaseGetDownloadURL = window.firebaseGetDownloadURL;

// Si alguna de las variables anteriores es undefined, significa que app.js no las expuso
if (!firebaseStorage || !firebaseStorageRef || !firebaseGetDownloadURL) {
    console.error("Error: Las instancias de Firebase no están disponibles globalmente. Asegúrate de que app.js las esté adjuntando a 'window' y se cargue primero.");
    // Puedes incluso mostrar una alerta al usuario si esto es crítico
    // Swal.fire('Error de Configuración', 'El sistema no pudo cargar las dependencias de Firebase. Recarga la página.', 'error');
}

// ===============================================
// Variables DOM específicas del Lector QR
// ===============================================
let qrReaderContainer;
let scannedResultTextP;
let qrReaderResultsDiv;
let qrReaderErrorDiv;
let qrErrorTextP;
let scannedResidentePhoto;
let scannedVisitantePhoto;
let scannedResidentePhotoUrlP;
let scannedVisitantePhotoUrlP;
let startScanButton;
let stopScanButton;

let html5QrCodeScanner; // Instancia de Html5QrcodeScanner

// ===============================================
// Funciones del Lector de QR
// ===============================================

/**
 * Se ejecuta cuando un código QR es escaneado con éxito.
 * @param {string} decodedText - El texto decodificado del código QR.
 * @param {Object} decodedResult - El objeto de resultado completo de la librería.
 */
async function onScanSuccess(decodedText, decodedResult) {
    console.log(`Código QR escaneado = ${decodedText}`, decodedResult);
    scannedResultTextP.textContent = `Resultado: ${decodedText}`;
    qrReaderResultsDiv.classList.remove('hidden');
    qrReaderErrorDiv.classList.add('hidden'); // Ocultar errores anteriores

    try {
        const qrData = JSON.parse(decodedText);

        // Mostrar/ocultar y cargar foto del residente
        if (qrData.residentePhotoPath) {
            // Usamos las variables accedidas desde window
            const imageRef = firebaseStorageRef(firebaseStorage, qrData.residentePhotoPath);
            try {
                const photoURL = await firebaseGetDownloadURL(imageRef);
                scannedResidentePhoto.src = photoURL;
                scannedResidentePhoto.classList.remove('hidden');
                scannedResidentePhotoUrlP.textContent = `Residente: ${photoURL.substring(0, 30)}...`;
                console.log("URL de foto de residente:", photoURL);
            } catch (error) {
                console.error("Error al obtener URL de foto de residente:", error);
                scannedResidentePhoto.classList.add('hidden');
                scannedResidentePhotoUrlP.textContent = 'Foto Residente: No disponible';
            }
        } else {
            scannedResidentePhoto.classList.add('hidden');
            scannedResidentePhotoUrlP.textContent = '';
        }

        // Mostrar/ocultar y cargar foto del visitante
        if (qrData.visitantePhotoPath) {
            // Usamos las variables accedidas desde window
            const imageRef = firebaseStorageRef(firebaseStorage, qrData.visitantePhotoPath);
            try {
                const photoURL = await firebaseGetDownloadURL(imageRef);
                scannedVisitantePhoto.src = photoURL;
                scannedVisitantePhoto.classList.remove('hidden');
                scannedVisitantePhotoUrlP.textContent = `Visitante: ${photoURL.substring(0, 30)}...`;
                console.log("URL de foto de visitante:", photoURL);
            } catch (error) {
                console.error("Error al obtener URL de foto de visitante:", error);
                scannedVisitantePhoto.classList.add('hidden');
                scannedVisitantePhotoUrlP.textContent = 'Foto Visitante: No disponible';
            }
        } else {
            scannedVisitantePhoto.classList.add('hidden');
            scannedVisitantePhotoUrlP.textContent = '';
        }

    } catch (e) {
        console.error("Error al parsear el JSON del QR o cargar fotos:", e);
        scannedResultTextP.textContent = `Resultado (JSON inválido o error de datos): ${decodedText}`;
        scannedResidentePhoto.classList.add('hidden');
        scannedVisitantePhoto.classList.add('hidden');
        scannedResidentePhotoUrlP.textContent = '';
        scannedVisitantePhotoUrlP.textContent = '';
    }
}

/**
 * Se ejecuta cuando hay un error durante el escaneo.
 * @param {string} errorMessage - Mensaje de error de la librería.
 */
function onScanError(errorMessage) {
    // console.warn(`QR Code scan error = ${errorMessage}`); // Demasiado ruidoso si no se escanea constantemente
    qrReaderResultsDiv.classList.add('hidden'); // Ocultar resultados si hay un error
    qrReaderErrorDiv.classList.remove('hidden');
    qrErrorTextP.textContent = `Error de escaneo: ${errorMessage}`;
}

/**
 * Inicia el lector de códigos QR utilizando la cámara del dispositivo.
 */
async function startQrReader() {
    // Se asegura que Html5QrcodeScanner esté disponible
    if (typeof Html5QrcodeScanner === 'undefined') {
        console.error("Html5QrcodeScanner no está definido. Asegúrate de que la librería html5-qrcode.min.js esté cargada.");
        Swal.fire('Error de Librería', 'La librería de escaneo QR no se cargó correctamente. Revisa tu consola.', 'error');
        return;
    }

    if (!html5QrCodeScanner) {
        html5QrCodeScanner = new Html5QrcodeScanner(
            "qr-reader", // ID del elemento HTML donde se renderizará el escáner
            { fps: 10, qrbox: { width: 250, height: 250 } }, // Opciones del escáner
            /* verbose= */ false
        );
    }

    try {
        await html5QrCodeScanner.start(
            { facingMode: "environment" }, // Preferir la cámara trasera
            onScanSuccess,
            onScanError
        );
        console.log("Lector QR iniciado.");
        startScanButton.classList.add('hidden');
        stopScanButton.classList.remove('hidden');
        qrReaderErrorDiv.classList.add('hidden'); // Limpiar errores al iniciar
        qrReaderResultsDiv.classList.add('hidden'); // Limpiar resultados al iniciar
    } catch (err) {
        console.error("Error al iniciar el lector QR:", err);
        Swal.fire('Error de Cámara', `No se pudo iniciar la cámara para el escaneo QR: ${err.message}`, 'error');
        qrErrorTextP.textContent = `Error de cámara: ${err.message}`;
        qrReaderErrorDiv.classList.remove('hidden');
    }
}

/**
 * Detiene el lector de códigos QR.
 */
async function stopQrReader() {
    if (html5QrCodeScanner && typeof html5QrCodeScanner.is === 'function' && html5QrCodeScanner.is().running) {
        try {
            await html5QrCodeScanner.stop();
            console.log("Lector QR detenido.");
            startScanButton.classList.remove('hidden');
            stopScanButton.classList.add('hidden');
            // Limpiar resultados y errores al detener
            qrReaderResultsDiv.classList.add('hidden');
            qrReaderErrorDiv.classList.add('hidden');
            scannedResidentePhoto.classList.add('hidden');
            scannedVisitantePhoto.classList.add('hidden');
            scannedResidentePhotoUrlP.textContent = '';
            scannedVisitantePhotoUrlP.textContent = '';
            scannedResultTextP.textContent = '';
            qrErrorTextP.textContent = '';
        } catch (err) {
            console.error("Error al detener el lector QR:", err);
            Swal.fire('Error', `No se pudo detener el escáner QR: ${err.message}`, 'error');
        }
    } else {
        console.log("El lector QR no está corriendo o no ha sido inicializado.");
    }
}

// ===============================================
// DOMContentLoaded: Inicialización de elementos y Event Listeners
// ===============================================
document.addEventListener('DOMContentLoaded', () => {
    // Referencias a elementos DOM específicos del lector QR
    qrReaderContainer = document.getElementById('qr-reader');
    scannedResultTextP = document.getElementById('scanned-result-text');
    qrReaderResultsDiv = document.getElementById('qr-reader-results');
    qrReaderErrorDiv = document.getElementById('qr-reader-error');
    qrErrorTextP = document.getElementById('qr-error-text');
    scannedResidentePhoto = document.getElementById('scanned-residente-photo');
    scannedVisitantePhoto = document.getElementById('scanned-visitante-photo');
    scannedResidentePhotoUrlP = document.getElementById('scanned-residente-photo-url');
    scannedVisitantePhotoUrlP = document.getElementById('scanned-visitante-photo-url');
    startScanButton = document.getElementById('start-scan-button');
    stopScanButton = document.getElementById('stop-scan-button');

    // Event Listeners para los botones de iniciar y detener escaneo
    if (startScanButton) {
        startScanButton.addEventListener('click', startQrReader);
    }
    if (stopScanButton) {
        stopScanButton.addEventListener('click', stopQrReader);
    }
});