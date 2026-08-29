// firebase-messaging-sw.js
// Este script se ejecuta en el contexto del Service Worker.

console.log('[SW] Service Worker de Firebase Messaging está iniciando.');

// --- Importa las bibliotecas de Firebase (versión 9.23.0 compatible) ---
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js');
// --- Fin de la importación ---

// Tu objeto de configuración de Firebase (DEBE SER EL MISMO QUE EN sConfig.js)
const firebaseConfig = {
  apiKey: "AIzaSyDe0VDTS8_u-KjbZnY-Q792jXX1plzzNqw",
  authDomain: "sgss-corporativo1616.firebaseapp.com",
  databaseURL: "https://sgss-corporativo1616-default-rtdb.firebaseio.com",
  projectId: "sgss-corporativo1616",
  storageBucket: "sgss-corporativo1616.firebasestorage.app",
  messagingSenderId: "50114140188",
  appId: "1:50114140188:web:4ae75ebf97b075f86327d9"
  //vapidKey: "BHirN4zp0FgcS8U3qk1xuekBVmFBIBYAPr9cchoI3e0VE3wGU_m_nDDBYsQcaL7HmFfHoBtadGh15uEzrpMPz6g" // <--- ¡AÑADIDO!
};

// Inicializar Firebase App en el contexto del Service Worker
firebase.initializeApp(firebaseConfig);

// Obtener la instancia de Firebase Messaging
const messaging = firebase.messaging();

// --- Manejador de mensajes en segundo plano ---
messaging.onBackgroundMessage((payload) => {
    console.log('[firebase-messaging-sw.js] Received background message ', payload);

    const title = payload.data?.title || payload.notification?.title || 'Mensaje';
    const body = payload.data?.body || payload.notification?.body || 'Contenido del mensaje.';
    const icon = payload.data?.icon || payload.notification?.icon || '/imagenes/logo_mempresa.png';
    const image = payload.data?.image || payload.notification?.image || undefined;

    const NOTIFICATION_TAG = 'fcm-custom-notification'; 

    const notificationOptions = {
        body: body,
        icon: icon,
        image: image,
        data: payload.data || {},
        tag: NOTIFICATION_TAG,
        renotify: true
    };

    return self.registration.getNotifications({ tag: NOTIFICATION_TAG })
        .then(notifications => {
            notifications.forEach(notification => notification.close());
        })
        .then(() => {
            return self.registration.showNotification(title, notificationOptions);
        });
});

// Opcional: Manejar el clic en la notificación (en segundo plano)
self.addEventListener('notificationclick', (event) => {
    console.log('[SW] Clic en notificación detectado.', event.notification.data);
    event.notification.close();

    if (event.notification.data?.url) {
        event.waitUntil(clients.openWindow(event.notification.data.url));
    } else {
        event.waitUntil(clients.openWindow('/menu/menu.html'));
    }
});