/**
 * networkMonitor.js
 * Módulo para monitorear el estado de la conexión a Internet y la latencia,
 * usando APIs del navegador y Firebase Realtime Database (.info/connected).
 */
import { getDatabase, ref, onValue } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

class NetworkMonitor {
    /**
     * Inicializa el monitor.
     * @param {object} databaseInstance - La instancia de la base de datos RTDB del SDK Modular.
     * @param {string} statusElementId - ID del elemento HTML para mostrar el estado.
     * @param {function} onDisconnectedCallback - Función a llamar cuando el navegador pasa a OFFLINE (Desconexión Total).
     * @param {function} onInestableCallback - Función a llamar cuando Firebase se desconecta (Red Lenta/Inestable).
     */
    constructor(databaseInstance, statusElementId = 'network-status-message', onDisconnectedCallback = () => {}, onInestableCallback = () => {}) {
        this.database = databaseInstance;
        this.statusElement = document.getElementById(statusElementId);
        this.isOnline = navigator.onLine;
        
        // Almacena los callbacks para los eventos de red
        this.onDisconnected = onDisconnectedCallback; 
        this.onInestable = onInestableCallback; 

        // Variable de estado interna para evitar que el callback inestable se ejecute repetidamente
        this.isAppBlocked = false; 

        this.setupBrowserListeners();

        if (this.database) {
            this.setupFirebaseListener();
        } else {
            console.warn('NetworkMonitor: No se proporcionó la instancia de Firebase Database. Solo se monitoreará la conexión del navegador.');
        }
        
        // Ejecuta la verificación inicial del estado
        this.checkInitialStatus();
    }

    /**
     * Revisa el estado inicial y ejecuta el callback si se inicia offline.
     */
    checkInitialStatus() {
        if (!this.isOnline) {
            this.handleStatusChange(false, '⛔ Desconectado. Intenta recargar cuando la red esté mejor.');
        } else {
            this.updateStatusDisplay('Conectado.', '#4CAF50', true);
        }
    }

    /**
     * Configura los listeners de eventos del navegador (online/offline).
     */
    setupBrowserListeners() {
        // Ejecuta handleStatusChange cuando el navegador pasa a online o offline
        window.addEventListener('online', () => this.handleStatusChange(true, '✅ Reconexión exitosa.'));
        window.addEventListener('offline', () => this.handleStatusChange(false, '⛔ Desconexión Total. Intenta recargar cuando la red esté mejor.'));
    }

    /**
     * Configura el listener de conectividad de Firebase Realtime Database.
     */
    setupFirebaseListener() {
        try {
            const connectedRef = ref(this.database, '.info/connected');

            onValue(connectedRef, (snapshot) => {
                const isFirebaseConnected = snapshot.val();
                
                // Solo actúo si el navegador está online (para no sobrescribir el estado ROJO/Total)
                if (this.isOnline) { 
                    if (!isFirebaseConnected) {
                        // Navegador online, pero Firebase desconectado -> INESTABLE
                        this.updateStatusDisplay('⚠️ Conexión inestable. Los datos pueden no estar actualizados.', '#FF9800');
                        
                        // Si no está bloqueada, ejecuta el callback de inestabilidad
                        if (!this.isAppBlocked) {
                            this.isAppBlocked = true;
                            this.onInestable(); 
                        }
                    } else {
                        // Firebase y navegador conectados -> ÓPTIMO
                        this.updateStatusDisplay('Conectado.', '#4CAF50', true); 
                        // Si la app estaba bloqueada por inestabilidad, la desbloqueamos
                        this.isAppBlocked = false; 
                    }
                }
            });
        } catch (e) {
            console.error('Error al configurar el monitor de Firebase DB. Asegúrate de que la instancia sea correcta.', e);
        }
    }

    /**
     * Actualiza el estado interno, la interfaz de usuario y ejecuta el callback de DESCONEXIÓN TOTAL.
     * @param {boolean} newIsOnline - Nuevo estado de conexión del navegador.
     * @param {string} message - Mensaje a mostrar.
     */
    handleStatusChange(newIsOnline, message) {
        this.isOnline = newIsOnline;
        
        if (newIsOnline) {
            // Reconexión
            this.updateStatusDisplay(message, '#4CAF50', true);
            this.isAppBlocked = false; // Desbloquea la app al volver a estar online
            // Al reconectarse, FirebaseListener se activará solo y confirmará el estado óptimo.
        } else {
            // Desconexión Total del Navegador (OFICIALMENTE OFFLINE)
            this.updateStatusDisplay(message, '#F44336', false); // Mensaje ROJO
            
            // Ejecuta la acción de desconexión solicitada (handleAppDisconnection)
            if (!this.isAppBlocked) {
                this.isAppBlocked = true; // Bloquea la app
                this.onDisconnected(); 
            }
        }
    }

    /**
     * Muestra/oculta el mensaje de estado en la UI.
     */
    updateStatusDisplay(message, color, hideIfOptimal = false) {
        if (!this.statusElement) return;

        // Ocultar solo si se pide y la conexión es óptima
        if (hideIfOptimal && this.isOnline && !this.isAppBlocked) {
            this.statusElement.style.display = 'none';
        } else {
            this.statusElement.textContent = message;
            this.statusElement.style.backgroundColor = color;
            this.statusElement.style.color = 'white';
            this.statusElement.style.padding = '10px';
            this.statusElement.style.textAlign = 'center';
            this.statusElement.style.position = 'fixed';
            this.statusElement.style.top = '0';
            this.statusElement.style.width = '100%';
            this.statusElement.style.zIndex = '10000';
            this.statusElement.style.display = 'block';
        }
    }

    get connectionStatus() {
        return this.isOnline;
    }
}

// Exportar la clase
export { NetworkMonitor };