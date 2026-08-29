const admin = require("firebase-admin");
const db = admin.database();
const cors = require('cors')({origin: true});

const DEFAULT_PASSWORD = 'sgss.123'; // Contraseña unificada para residentes

/**
 * Módulo para manejar las operaciones CRUD (Crear, Leer, Actualizar, Eliminar)
 * de los residentes a través de una función HTTP (onRequest).
 */
exports.manejarResidentes = async (request, response) => {
    // 1. Manejo de CORS (Permite solicitudes de diferentes dominios)
    cors(request, response, async () => {
        
        if (request.method !== 'POST') {
            response.status(405).send('Método no permitido. Solo se acepta POST.');
            return;
        }

        const { action, data, id } = request.body;

        // 2. Verificar el Token de Autenticación del usuario administrador
        const idToken = request.get('Authorization')?.split('Bearer ')[1];
        if (!idToken) {
            response.status(401).send('No autorizado: Token de autenticación no proporcionado.');
            return;
        }

        let uid;
        try {
            const decodedToken = await admin.auth().verifyIdToken(idToken);
            uid = decodedToken.uid;
        } catch (error) {
            console.error("Error al verificar ID Token:", error);
            response.status(401).send('No autorizado: Token inválido.');
            return;
        }
        
        try {
            switch (action) {
                // FUNCIÓN EN EL BACKEND (Cloud Function: crudResidentes)
                case 'asignarZonaAdmin':
                    // 🛑 CORRECCIÓN: Leer el ID de zona directamente de request.body.
                    // Asumimos que request.body contiene: { action: 'asignarZonaAdmin', zona_habitacional_id: '...' }
                    // En lugar de usar la variable 'data' extraída del cuerpo, usamos el cuerpo completo.
                    
                    // Si tu router de Cloud Function extrae 'data' del cuerpo antes del switch,
                    // usamos el cuerpo completo para asegurar que no se pierda la zona_habitacional_id
                    
                    // Forma más segura para capturar el valor de la zona:
                    const idDeZona = request.body.zona_habitacional_id;
                    
                    // Si tu router aún mantiene la estructura original del payload:
                    // const idDeZona = (data && data.zona_habitacional_id) || request.body.zona_habitacional_id;


                    // 1. Validar la Zona ID
                    if (!idDeZona) {
                        return response.status(400).json({ success: false, message: 'ID de zona no proporcionado para la asignación.' });
                    }

                    // 2. Obtener la referencia al perfil del administrador (en el nodo de usuarios)
                    const adminRef = db.ref(`sgss/catalogos/usuarios/${uid}`);
                    
                    // 3. Crear el objeto de actualización
                    const updatePayload = { 
                        // Usamos la variable local 'idDeZona' corregida
                        zona_habitacional_id: idDeZona, 
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP 
                    };

                    // 4. Ejecutar la actualización en Realtime Database
                    await adminRef.update(updatePayload);

                    return response.status(200).json({ success: true, message: 'Zona asignada correctamente.' });
                case 'zonas':
                    const zonasRef = db.ref('sgss/catalogos/zonas_habitacionales'); // 👈 RUTA CRÍTICA
                    const zonasSnapshot = await zonasRef.once('value');
                    
                    const zonas = [];
                    if (zonasSnapshot.exists()) {
                        zonasSnapshot.forEach(childSnapshot => {
                            zonas.push({
                                id: childSnapshot.key,
                                ...childSnapshot.val()
                            });
                        });
                    }

                    // Devolver la lista de zonas, aunque esté vacía
                    response.status(200).json({ success: true, data: zonas });
                    return;                
                
                case 'listar':
                    // 1. Obtener la zona habitacional del administrador logueado (uid)
                    const adminSnapshot = await db.ref(`sgss/catalogos/usuarios/${uid}`).once('value');
                    if (!adminSnapshot.exists()) {
                        response.status(404).json({ success: false, message: 'No se encontró la información del administrador.' });
                        return;
                    }
                    const zonaAdminId = adminSnapshot.val().zona_habitacional_id;

                    if (!zonaAdminId || zonaAdminId === 'TBD') {
                        response.status(400).json({ success: false, message: 'El administrador no tiene una zona asignada.' });
                        return;
                    }

                    // 2. Filtrar residentes por zona
                    const residentesSnapshot = await db.ref('sgss/residentes')
                        .orderByChild('zona_habitacional_id') 
                        .equalTo(zonaAdminId)                
                        .once('value');
                    
                    // 3. Formatear y devolver la lista
                    const residentes = [];
                    residentesSnapshot.forEach(childSnapshot => {
                        residentes.push({
                            id: childSnapshot.key,
                            ...childSnapshot.val()
                        });
                    });

                    response.status(200).json({ success: true, data: residentes });
                    return;
                // =========================================================
                // 2.1. GUARDAR (Crear o Actualizar Residente)
                // =========================================================
                case 'guardar':
                    // VALIDACIÓN INICIAL: Campos obligatorios básicos
                    if (!data || !data.clave || !data.nombre || !data.residencia || !data.id_estatus || !data.email) {
                        response.status(400).json({ success: false, message: 'Datos incompletos. Clave, Nombre, Residencia, Estatus y Correo Electrónico (email) son obligatorios.' });
                        return;
                    }
                    
                    const { clave, nombre, residencia, id_estatus, email, qrs_permitidos } = data; 
                    let { password } = data; // La contraseña se toma de 'data' pero se puede modificar
                    const residenteId = id || null; // 'id' debe ser el UID de Auth si es una actualización
                    
                    let finalQrs = 5;
                    if (qrs_permitidos !== undefined) {
                        finalQrs = parseInt(qrs_permitidos, 10);
                        if (isNaN(finalQrs) || finalQrs < 1 || finalQrs > 20) {
                            finalQrs = 5; 
                        }
                    }

                    if (residenteId) {
                        // --- A. ACTUALIZACIÓN (Sincronizada con Auth) ---
                        // 1. Preparar datos para RTDB
                        const updates = {
                            clave, nombre, residencia, id_estatus, email, qrs_permitidos: finalQrs,
                            actualizadoPor: uid,
                            fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                        };
                        
                        // 🚨 2. COMPARAR Y ACTUALIZAR EMAIL Y NOMBRE EN FIREBASE AUTH
                        try {
                            // Cargar la información actual del usuario de Auth usando el residenteId (que es el UID)
                            const userRecord = await admin.auth().getUser(residenteId);
                            const emailActualAuth = userRecord.email;
                            const updatesAuth = {};
                            let authUpdated = false;

                            // Verificar cambio de EMAIL
                            if (emailActualAuth !== email) {
                                updatesAuth.email = email;
                                authUpdated = true;
                            }
                            // Verificar cambio de NOMBRE (displayName)
                            if (userRecord.displayName !== nombre) {
                                updatesAuth.displayName = nombre;
                                authUpdated = true;
                            }

                            if (authUpdated) {
                                // Si hay cambios en email o nombre, se actualizan en Firebase Auth
                                await admin.auth().updateUser(residenteId, updatesAuth);
                            }

                        } catch (error) {
                            console.error("Error al actualizar usuario en Authentication:", error);
                            
                            // Manejar error si el nuevo email ya está en uso
                            if (error.code === 'auth/email-already-in-use') {
                                response.status(409).json({ success: false, message: `El nuevo correo electrónico (${email}) ya está en uso por otra cuenta.` });
                                return;
                            }
                            // Manejar error si el UID no existe en Auth
                            if (error.code === 'auth/user-not-found') {
                                response.status(404).json({ success: false, message: `No se encontró el usuario de acceso para el residente a actualizar.` });
                                return;
                            }
                            throw error; 
                        }

                        // 3. ACTUALIZAR REALTIME DATABASE
                        await db.ref(`sgss/residentes/${residenteId}`).update(updates);
                        
                        response.status(200).json({ success: true, message: 'Residente actualizado correctamente.' });

                    } else {
                        // --- B. CREACIÓN DE NUEVO RESIDENTE ---
                        
                        // 🚨 MODIFICACIÓN 1: Asignar Contraseña por Defecto si no existe
                        if (!password) {
                            password = DEFAULT_PASSWORD; 
                            console.log(`Advertencia: Usando contraseña por defecto para el email: ${email}`);
                        }
                        
                        // 🚨 MODIFICACIÓN 2: Validar que la contraseña cumpla el mínimo de Firebase (6 caracteres)
                        if (password.length < 6) { 
                            response.status(400).json({ success: false, message: 'La contraseña inicial debe tener al menos 6 caracteres.' });
                            return;
                        }

                        // =======================================================
                        // 🟢 NUEVO: B0. OBTENER ZONA HABITACIONAL DEL ADMINISTRADOR CREADOR
                        // =======================================================
                        const adminSnapshot = await db.ref(`sgss/catalogos/usuarios/${uid}`).once('value');
                        if (!adminSnapshot.exists()) {
                            response.status(404).json({ success: false, message: 'No se encontró la información del administrador creador.' });
                            return;
                        }
                        
                        const zonaAdminId = adminSnapshot.val().zona_habitacional_id;

                        if (!zonaAdminId || zonaAdminId === 'TBD') {
                            response.status(400).json({ success: false, message: 'El administrador no tiene una zona habitacional asignada. No se puede crear el residente.' });
                            return;
                        }
                        // =======================================================
                        // B1. Verificar duplicidad de la clave del residente en RTDB
                        const snapshot = await db.ref('sgss/residentes')
                                                .orderByChild('clave')
                                                .equalTo(clave)
                                                .once('value');
                        if (snapshot.exists()) {
                            response.status(409).json({ success: false, message: 'La clave ya existe en el catálogo.' });
                            return;
                        }

                        // B2.0. Verificar si el email ya existe en Firebase Authentication (Pre-check)
                        try {
                            await admin.auth().getUserByEmail(email); 
                            
                            response.status(409).json({ 
                                success: false, 
                                message: 'El correo electrónico ya está en uso por otra cuenta de acceso. Por favor, use otro email.' 
                            });
                            return; 
                        } catch (error) {
                            if (error.code !== 'auth/user-not-found') {
                                throw error; 
                            }
                        }
                        
                        // B2. CREAR USUARIO EN FIREBASE AUTHENTICATION (Habilitado y con Contraseña)
                        let uidAuth;
                        try {
                            const userProps = {
                                uid: clave,
                                email: email, 
                                displayName: nombre,
                                disabled: false, // Habilitado porque SIEMPRE hay una contraseña
                                password: password // Usa la contraseña proporcionada o la por defecto
                            };
                            
                            const userRecord = await admin.auth().createUser(userProps);
                            uidAuth = userRecord.uid; 
                            
                        } catch (authError) {
                            console.error("Error al crear usuario en Authentication:", authError);
                            const status = (authError.code === 'auth/uid-already-exists' || authError.code === 'auth/email-already-in-use') ? 409 : 500;
                            response.status(status).json({ success: false, message: `Error al crear el usuario de acceso: ${authError.message}` });
                            return; 
                        }

                        // B3. GUARDAR EN REALTIME DATABASE (Estructura Plana y Unificada)
                        await db.ref(`sgss/residentes/${uidAuth}`).set({
                            clave: clave, 
                            nombre: nombre, 
                            residencia: residencia, 
                            id_estatus: id_estatus, 
                            email: email,
                            qrs_permitidos: finalQrs,
                            creadoPor: uid,
                            fechaCreacion: admin.database.ServerValue.TIMESTAMP,
                            zona_habitacional_id: zonaAdminId ,
                            roles: [
                                {
                                    key: '-Nvz6XHQFlF_WoInt1aR' 
                                }
                            ]
                        });
                        
                        response.status(200).json({ success: true, message: 'Residente y usuario de acceso creados correctamente.', residenteId: uidAuth });
                    }
                    break;
              // =========================================================
                // 2.2. ELIMINAR RESIDENTE
                // =========================================================
                case 'eliminar':
                    if (!id) {
                        response.status(400).json({ success: false, message: 'ID del residente no proporcionado.' });
                        return;
                    }
                    
                    // A. Eliminar de Realtime Database
                    await db.ref(`sgss/residentes/${id}`).remove();
                    
                    // B. Eliminar de Firebase Authentication 
                    try {
                        await admin.auth().deleteUser(id);
                        console.log(`Usuario de Auth ${id} eliminado.`);
                    } catch (authError) {
                        console.warn(`Advertencia: Error al eliminar usuario ${id} de Auth. Puede que no existiera.`);
                    }

                    response.status(200).json({ success: true, message: 'El residente ha sido eliminado.' });
                    break;
                
                // =========================================================
                // 2.3. Carga Masiva (Se manejará con otra función asíncrona)
                // =========================================================
                case 'cargaMasiva':
                    response.status(400).json({ success: false, message: 'La carga masiva debe realizarse subiendo un archivo a Cloud Storage, no por esta API.' });
                    break;

                default:
                    response.status(400).json({ success: false, message: 'Acción no reconocida.' });
            }

        } catch (error) {
            console.error("Error CRÍTICO en el CRUD de residentes:", error);
            response.status(500).json({ success: false, message: 'Ocurrió un error interno en el servidor.' });
        }
    });
};