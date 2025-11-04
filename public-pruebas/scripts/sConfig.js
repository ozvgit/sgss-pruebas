// scripts/sConfig.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";

// !!! ESTA ES LA CONFIGURACIÓN COMPLETA DE TU PROYECTO FIREBASE !!!
// Se obtiene directamente de la consola de Firebase -> Configuración del proyecto -> Tus aplicaciones (Web) -> Config
export const firebaseConfig = {
  apiKey: "AIzaSyDe0VDTS8_u-KjbZnY-Q792jXX1plzzNqw",
  authDomain: "sgss-corporativo1616.firebaseapp.com",
  databaseURL: "https://sgss-corporativo1616-default-rtdb.firebaseio.com",
  projectId: "sgss-corporativo1616",
  storageBucket: "sgss-corporativo1616.firebasestorage.app",
  messagingSenderId: "50114140188",
  appId: "1:50114140188:web:4ae75ebf97b075f86327d9"
  //vapidKey: "BHirN4zp0FgcS8U3qk1xuekBVmFBIBYAPr9cchoI3e0VE3wGU_m_nDDBYsQcaL7HmFfHoBtadGh15uEzrpMPz6g" // <--- ¡AÑADIDO!
};


function initializeFirebase() {
    // Asegúrate de que la aplicación solo se inicialice una vez
    if (!getApps().length) {
        const app = initializeApp(firebaseConfig);
        console.log("Firebase app initialized for the first time with complete config.");
        return { auth: getAuth(app), database: getDatabase(app), app };
    } else {
        const app = getApp();
        console.log("Firebase app already initialized, returning existing instance.");
        return { auth: getAuth(app), database: getDatabase(app), app };
    }
}

// ¡Elimina completamente la función loadFullConfig y cualquier llamada a ella!
// La información de configuración NO ES un secreto y debe estar disponible para el SDK desde el inicio.
// La seguridad se logra con las reglas de seguridad.

export { initializeFirebase }; // Exporta solo esta función