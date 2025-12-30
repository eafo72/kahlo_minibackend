const express = require('express');
const multer = require('multer');
const { parseStringPromise } = require('xml2js');
const db = require('./config/db');
const axios = require("axios");
const DigestFetch = require("digest-fetch").default;



const app = express();
const upload = multer();
const path = require('path');

//servir archivos estáticos desde la carpeta "public"
app.use(express.static(path.join(__dirname, 'public')))

// --- Configuración MinMoe ---
const MINMOE_IP = "192.168.100.92";
const MINMOE_USER = "admin";
const MINMOE_PASS = "kahlo$2025";

// --- Endpoint principal ---
app.post('/enviar-qr', upload.none(), async (req, res) => {
  try {
    const rawData = req.body.AccessControllerEvent;
    if (!rawData) {
      return res.status(400).json({ ok: false, msg: "No se encontró evento en el body" });
    }

    // Detectar si es JSON o XML 
    let event;
    if (rawData.trim().startsWith('{')) {
      event = JSON.parse(rawData);
    } else {
      event = await parseStringPromise(rawData, { explicitArray: false });
    }

    const data = event.AccessControllerEvent || event;
    const eventType = data.eventType;

    // Ignorar heartbeats
    if (eventType === 'HeartBeat') {
      return res.send({ ok: true, ignored: true });
    }

    // Extraer datos del evento
    const cardNo = data.cardNo || data.employeeNoString || data.QRString;
    const serialNo = data.serialNo;
    console.log('Número escaneado:', cardNo);
    console.log('Serial del evento:', serialNo);

    // 🔗 LLAMADA A TU API DE CHECKIN
    const response = await fetch(`https://api.museodesarrollo.info/venta/checkin`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        idReservacion: cardNo
      })
    });

    const result = await response.json();

    console.log(result);

    // ❌ Error de negocio (403, 404, etc)
    if (!response.ok || result.error) {
      console.log("❌ QR inválido:", result.msg);
      await validarAccesoRemoto(serialNo, "failed");
      return res.status(403).json(result);
    }

    // ✅ Checkin correcto
    console.log("✅ QR válido, abriendo torniquete");
    await validarAccesoRemoto(serialNo, "success");

    return res.json({
      error: false,
      msg: "Acceso permitido",
      data: result.data
    });
    
  } catch (err) {
    console.error('Error procesando evento:', err);
    res.status(500).send({ ok: false, error: err.message });
  }
});


// --- Función para validar acceso remoto (la del Postman) ---
async function validarAccesoRemoto(serialNo, resultado) {
  const url = `http://${MINMOE_IP}/ISAPI/AccessControl/remoteCheck?format=json`;
  try {
    const body = {
      RemoteCheck: {
        serialNo: Number(serialNo),
        checkResult: resultado // "success" o "failed"
      }
    };

    const client = new DigestFetch(MINMOE_USER, MINMOE_PASS);

    const response = await client.fetch(url, {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });

    const data = await response.json();
    console.log(`📡 Validación de acceso enviada` + JSON.stringify(data, null, 2));
  } catch (err) {
    console.error("⚠️ Error al validar acceso remoto:", err.message);
  }
}

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(3000, () => console.log('Servidor corriendo en puerto 3000'));
