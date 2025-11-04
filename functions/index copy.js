// functions/index.js
const { onCall, HttpsError } = require('firebase-functions/v2/https'); // Necesario para las funciones 2FA
const admin = require('firebase-admin');
const { getDatabase } = require('firebase-admin/database'); // Necesario para guardar el código
const { getAuth } = require('firebase-admin/auth'); // Necesario para buscar el usuario por email
const nodemailer = require('nodemailer'); // Necesario para enviar el correo

if (admin.apps.length === 0) {
    admin.initializeApp();
}

const auth = getAuth();
const db = getDatabase();

const REQUIRED_SECRETS = ["GMAIL_USER_EMAIL", "GMAIL_USER_PASSWORD"]; 

// Función para generar un código de acceso único y aleatorio
function generateAccessCode() {
    const min = 100000;
    const max = 999999;
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

exports.request2FACode = onCall(
    { secrets: REQUIRED_SECRETS, region: 'us-central1' }, // Asegura la región y carga los secretos
    async (request) => {
        const { email, password } = request.data;
        
        if (!email || !password) {
            throw new HttpsError('invalid-argument', 'Correo y contraseña son obligatorios.');
        }

        // 1. Acceso a Secretos y Credenciales
        const emailUser = process.env.GMAIL_USER_EMAIL;
        const emailPass = process.env.GMAIL_USER_PASSWORD;
        
        // Comprobación de seguridad/debug
        if (!emailUser || !emailPass) {
            console.error("Error: Las credenciales de correo (Secretos) no se cargaron.");
            throw new HttpsError('internal', 'Error de configuración del servidor de correo.');
        }

        // 2. Inicializar Nodemailer DENTRO DE LA FUNCIÓN
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: emailUser,
                pass: emailPass
            }
        });

        // 3. Generar y Guardar Código
        const accessCode = generateAccessCode();
        const expiresAt = Date.now() + (5 * 60 * 1000); // 5 minutos de expiración
        
        let uid;
        try {
             // Esto realmente debería verificar la contraseña si se recibe, pero para el 2FA
             // simplemente verifica que el usuario exista
             const userRecord = await auth.getUserByEmail(email);
             uid = userRecord.uid;
        } catch (error) {
             console.error("Usuario no encontrado para 2FA:", error);
             throw new HttpsError('unauthenticated', 'Credenciales no válidas.');
        }

        await db.ref(`2fa_codes/${uid}`).set({
            code: String(accessCode), // Guardar como string
            expiresAt: expiresAt 
        });

        // 4. Definir y Enviar Correo
        const mailOptions = {
            from: emailUser,
            to: email,
            subject: 'Tu Código de Verificación de Acceso',
            html: `<h1>Tu Código: ${accessCode}</h1>
                   <p>Este código expira en 5 minutos. No lo compartas con nadie.</p>`
        };
        
        try {
            await transporter.sendMail(mailOptions);
            return { success: true, message: "Código enviado correctamente." };
        } catch (mailError) {
            console.error("Error al enviar el correo:", mailError); 
            throw new HttpsError("internal", "Error al enviar el código de verificación por correo.");
        }
    }
);


exports.verify2FACode = onCall(async (request) => {
    const { email, code } = request.data;

    if (!email || !code) {
        throw new HttpsError('invalid-argument', 'El correo y el código son obligatorios.');
    }

    let userRecord;
    try {
        userRecord = await auth.getUserByEmail(email);
    } catch (error) {
        throw new HttpsError('unauthenticated', 'Usuario no encontrado.');
    }

    const uid = userRecord.uid;

    // 1. Leer Código Guardado
    const snapshot = await db.ref(`2fa_codes/${uid}`).once('value');
    const storedData = snapshot.val();

    if (!storedData) {
        throw new HttpsError('unauthenticated', 'Código no solicitado o ha expirado.');
    }

    // 2. Verificar Código y Expiración
    if (storedData.code !== code) {
        // No borramos el código para permitir reintentos
        return { success: false, error: "Código incorrecto." };
    }

    if (Date.now() > storedData.expiresAt) {
        await db.ref(`2fa_codes/${uid}`).remove(); // Limpiar código expirado
        throw new HttpsError('unauthenticated', 'El código ha expirado. Intente iniciar sesión de nuevo.');
    }

    // 3. Éxito: Limpiar el código para que no pueda ser usado de nuevo.
    await db.ref(`2fa_codes/${uid}`).remove();
    
    console.log(`[2FA] Verificación exitosa para ${email}.`);
    return { success: true };
});
// Asegúrate de que tienes 'admin' inicializado en la parte superior de tu archivo
// const admin = require('firebase-admin');
/*
exports.verify2FACode = onCall(async (request) => {
    const { email, code } = request.data;

    if (!email || !code) {
        throw new HttpsError('invalid-argument', 'El correo y el código son obligatorios.');
    }

    let userRecord;
    try {
        // Usamos el SDK de Admin para obtener el usuario
        userRecord = await auth.getUserByEmail(email); 
    } catch (error) {
        // En un flujo real, es mejor dar un error genérico para no revelar si el usuario existe o no.
        throw new HttpsError('unauthenticated', 'Credenciales no válidas.'); 
    }

    const uid = userRecord.uid;

    // 1. Leer Código Guardado
    const snapshot = await db.ref(`2fa_codes/${uid}`).once('value');
    const storedData = snapshot.val();

    if (!storedData) {
        // Esto puede ocurrir si ya expiró y fue limpiado o nunca fue solicitado.
        return { success: false, error: 'Código no solicitado, expirado o ya usado.' }; 
    }

    // 2. Verificar Expiración antes de verificar el código para dar un mensaje más específico.
    if (Date.now() > storedData.expiresAt) {
        await db.ref(`2fa_codes/${uid}`).remove(); // Limpiar código expirado
        return { success: false, error: 'El código ha expirado. Intente iniciar sesión de nuevo.' }; 
    }
    
    // 3. Verificar Código
    if (storedData.code !== code) {
        // No borramos el código para permitir reintentos (si está dentro del tiempo de expiración)
        return { success: false, error: "Código incorrecto." };
    }

    // 4. Éxito: Generar Custom Token
    try {
        // Genera el Custom Token que será usado por el cliente para iniciar sesión
        const customToken = await auth.createCustomToken(uid); 

        // 5. Limpiar el código para que no pueda ser usado de nuevo.
        await db.ref(`2fa_codes/${uid}`).remove();
        
        console.log(`[2FA] Verificación exitosa para ${email}. Generando token.`);
        
        // Retorna el token al cliente
        return { success: true, customToken: customToken }; 
        
    } catch (tokenError) {
        console.error("Error al generar el Custom Token:", tokenError);
        throw new HttpsError("internal", "Error de servidor al finalizar la sesión.");
    }
});
*/
