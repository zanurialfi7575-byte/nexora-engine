import express from "express";
import fs from "fs";
import path from "path";
import P from "pino";
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";

const app = express();
app.use(express.json());

const SESSIONS_DIR = path.join(process.cwd(), "sessions");
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const logger = P({ level: "silent" });

function isValidPhone62(s) {
  return /^62\d{9,14}$/.test(s);
}

async function generatePairingCode(phone62) {
  const sessionPath = path.join(SESSIONS_DIR, phone62);
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: ["NexoraEngine", "Render", "1.0.0"],
    markOnlineOnConnect: false
  });

  sock.ev.on("creds.update", saveCreds);

  // tunggu siap (hindari 428)
  await new Promise(r => setTimeout(r, 1500));

  // sudah pernah ditautkan
  if (sock.authState?.creds?.registered) {
    try { sock.end?.(); } catch {}
    return { ok: true, alreadyLinked: true, code: null };
  }

  let code = null;
  let lastErr = null;

  for (let i = 0; i < 5; i++) {
    try {
      code = await sock.requestPairingCode(phone62);
      break;
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 1000 + i * 800));
    }
  }

  try { sock.end?.(); } catch {}

  if (!code) return { ok: false, error: lastErr?.message || "failed" };

  const pretty = String(code).replace(/-/g, "");
  const formatted = pretty.match(/.{1,4}/g)?.join("-") || code;

  return { ok: true, alreadyLinked: false, code: formatted };
}

app.get("/", (_req, res) => res.send("Nexora Engine OK"));

app.post("/paircode", async (req, res) => {
  const phone = String(req.body.phone || "").trim().replace(/\s+/g, "");
  if (!isValidPhone62(phone)) return res.status(400).json({ ok:false, error:"Nomor tidak valid (format 62xxxx)" });

  const r = await generatePairingCode(phone);
  res.json(r);
});

const PORT = process.env.PORT || 9001;
app.listen(PORT, "0.0.0.0", () => {
  console.log("✅ Nexora Engine running on port " + PORT);
});
