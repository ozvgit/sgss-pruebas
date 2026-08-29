// c:\Personal\Proyectos\Sistemas\SGSS\Sistema\public-pruebas\scripts\sessionSync.js

/**
 * Módulo para sincronización de sesiones entre pestañas del mismo navegador.
 * Utiliza BroadcastChannel para detectar duplicados.
 */
export const SessionSync = {
    channel: null,
    channelName: 'sgss_session_sync',
    isResponderAttached: false,

    /**
     * Inicializa el canal y el listener para responder a otras pestañas.
     * Se llama automáticamente al usar check().
     * @param {boolean} isResponder - Si es true, responde a las verificaciones de otras pestañas.
     */
    init: function(isResponder = true) {
        if (!this.channel) {
            try {
                this.channel = new BroadcastChannel(this.channelName);
                console.log("[SessionSync] Canal de sincronización inicializado.");
            } catch (e) {
                console.warn("[SessionSync] BroadcastChannel no soportado en este navegador.", e);
                return;
            }
        }

        // CORRECCIÓN: Permitir activar el modo responder aunque el canal ya exista
        if (isResponder && !this.isResponderAttached && this.channel) {
            this.channel.addEventListener('message', (event) => {
                if (event.data === 'CHECK_SESSION_ACTIVE') {
                    this.channel.postMessage('SESSION_ALREADY_ACTIVE');
                }
            });
            this.isResponderAttached = true;
            console.log("[SessionSync] Listener de respuesta activado.");
        }
    },

    /**
     * Verifica si existe otra sesión activa en otra pestaña.
     * Envía una señal y espera respuesta por un breve periodo.
     * @param {boolean} isResponder - Si es true, esta pestaña también responderá a futuras verificaciones.
     * @returns {Promise<boolean>} true si hay duplicado, false si no.
     */
    check: function(isResponder = true) {
        return new Promise((resolve) => {
            // Aseguramos que el canal esté inicializado (y actualizamos responder si es necesario)
            this.init(isResponder);
            
            // Si el navegador no soporta BroadcastChannel, asumimos false para no bloquear
            if (!this.channel) {
                resolve(false);
                return;
            }

            let isDuplicated = false;
            
            // Handler temporal para escuchar la respuesta inmediata
            const responseHandler = (event) => {
                if (event.data === 'SESSION_ALREADY_ACTIVE') {
                    isDuplicated = true;
                }
            };

            this.channel.addEventListener('message', responseHandler);
            
            // 1. Preguntar a la red de pestañas
            this.channel.postMessage('CHECK_SESSION_ACTIVE');

            // 2. Esperar respuestas (300ms es suficiente para comunicación local)
            setTimeout(() => {
                this.channel.removeEventListener('message', responseHandler);
                resolve(isDuplicated);
            }, 300);
        });
    }
};
