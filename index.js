/*****************************************************
 * IMPORTS
 *****************************************************/
const express = require('express');
const multer = require('multer');
const { parseStringPromise } = require('xml2js');
const DigestFetch = require('digest-fetch').default;
const axios = require('axios');
const path = require('path');

/*****************************************************
 * APP SETUP
 *****************************************************/
const app = express();
const upload = multer();

app.use(express.json());
app.use(express.text({ type: ['text/*', 'application/xml', 'application/octet-stream'] }));
app.use(upload.none());

app.use(express.static(path.join(__dirname, 'public')));

/*****************************************************
 * CONFIG
 *****************************************************/
const MINMOE_IP = '192.168.100.92';
const MINMOE_USER = 'admin';
const MINMOE_PASS = 'kahlo$2025';

// API NEGOCIO (la que ya usaban)
const CHECKIN_API_URL = 'https://api.museodesarrollo.info/venta/checkin';

/*****************************************************
 * ENDPOINT PRINCIPAL
 *****************************************************/
app.post('/enviar-qr', async (req, res) => {
  try {
    console.log('------------ EVENTO NUEVO ------------');

    /*********** EXTRAER EVENTO ***********/
    let rawData = null;

    if (req.body?.AccessControllerEvent) {
      rawData = req.body.AccessControllerEvent;
    } else if (typeof req.body === 'string') {
      rawData = req.body;
    } else if (typeof req.body === 'object') {
      for (const k in req.body) {
        if (typeof req.body[k] === 'string') {
          rawData = req.body[k];
          break;
        }
      }
    }

    if (!rawData) {
      console.log('❌ Evento vacío');
      return res.status(400).json({ ok: false });
    }

    /*********** PARSE ***********/
    let event;
    if (rawData.trim().startsWith('{')) {
      event = JSON.parse(rawData);
    } else {
      event = await parseStringPromise(rawData, { explicitArray: false });
    }

    const data = event.AccessControllerEvent || event;
    if (data.eventType === 'HeartBeat') {
      return res.json({ ok: true, ignored: true });
    }

    const cardNo = data.cardNo || data.QRString || data.employeeNoString;
    const serialNo = data.serialNo;

    if (!cardNo || !serialNo) {
      await remoteCheck(serialNo, 'failed');
      return res.json({ ok: false });
    }

    console.log('📥 QR:', cardNo);
    console.log('🔢 Serial:', serialNo);

    /*********** VALIDAR CON API ***********/
    let apiResponse;
    try {
      apiResponse = await axios.put(CHECKIN_API_URL, {
        idReservacion: cardNo
      }, {
        timeout: 5000,
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'User-Agent': 'Kahlo-Torniquete-Gateway/1.0'
        }
      });
    } catch (err) {
      console.error('❌ ERROR REAL DE LA API');

      console.error('➡️ message:', err.message);
      console.error('➡️ code:', err.code);
      console.error('➡️ config.url:', err.config?.url);
      console.error('➡️ config.method:', err.config?.method);
      console.error('➡️ request data:', err.config?.data);

      if (err.response) {
        console.error('➡️ STATUS:', err.response.status);
        console.error('➡️ RESPONSE DATA:', JSON.stringify(err.response.data, null, 2));
        console.error('➡️ HEADERS:', err.response.headers);
      } else {
        console.error('➡️ NO RESPONSE (network / SSL / timeout)');
      }

      await remoteCheck(serialNo, 'failed');
      return res.json({ ok: false });
    }

    const apiData = apiResponse.data;

    // ⛔ API decide
    if (apiData.error) {
      console.log('⛔ API rechazó:', apiData?.message);
      await remoteCheck(serialNo, 'failed');
      return res.json({ ok: false, msg: apiData?.message });
    }

    /*********** ACCESO PERMITIDO ***********/
    console.log('✅ API autorizó acceso');
    await remoteCheck(serialNo, 'success');

    return res.json({ ok: true });

  } catch (err) {
    console.error('🔥 ERROR GENERAL:', err);
    return res.status(500).json({ ok: false });
  }
});

/*****************************************************
 * REMOTE CHECK (RESPUESTA A MINMOE)
 *****************************************************/
async function remoteCheck(serialNo, result) {
  if (!serialNo) return;

  const url = `http://${MINMOE_IP}/ISAPI/AccessControl/remoteCheck?format=json`;

  try {
    const client = new DigestFetch(MINMOE_USER, MINMOE_PASS);

    await client.fetch(url, {
      method: 'PUT',
      body: JSON.stringify({
        RemoteCheck: {
          serialNo: Number(serialNo),
          checkResult: result // success | failed
        }
      }),
      headers: { 'Content-Type': 'application/json' }
    });

    console.log(`📡 RemoteCheck → ${result}`);
  } catch (err) {
    console.error('⚠️ RemoteCheck error:', err.message);
  }
}

/*****************************************************
 * START SERVER
 *****************************************************/
app.listen(3000, '0.0.0.0', () => {
  console.log('🚀 Gateway MinMoe listo en puerto 3000');
});
