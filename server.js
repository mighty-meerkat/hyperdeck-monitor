const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 3000);
const HYPERDECK_PORT = 9993;
const PUBLIC = path.join(__dirname, "public");
const QUERY_TIMEOUT = 2500;
const MAX_SLOTS = 20;

function parseParams(lines) {
  const out = {};
  for (const line of lines) {
    const i = line.indexOf(":");
    if (i > -1) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

function consumeProtocolLines(parser, chunk, responses) {
  parser.buffer += chunk.toString("utf8");

  while (true) {
    const newline = parser.buffer.indexOf("\n");
    if (newline < 0) break;

    let line = parser.buffer.slice(0, newline);
    parser.buffer = parser.buffer.slice(newline + 1);
    if (line.endsWith("\r")) line = line.slice(0, -1);

    const header = line.match(/^(\d{3})\s+(.+)$/);

    if (header) {
      if (parser.current) responses.push(parser.current);
      parser.current = { code: Number(header[1]), header: header[2], params: [] };
      continue;
    }

    if (!parser.current) continue;

    if (line === "") {
      responses.push(parser.current);
      parser.current = null;
    } else {
      parser.current.params.push(line);
    }
  }
}

function queryHyperDeck(ip) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    const responses = [];
    const parser = { buffer: "", current: null };
    let timer;
    let readyTimer;
    let connected = false;
    let done = false;
    let requestedClipId = null;

    const finish = (err, data) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(readyTimer);
      socket.destroy();
      err ? reject(err) : resolve(data);
    };

    socket.setTimeout(QUERY_TIMEOUT);

    socket.on("connect", () => {
      connected = true;
      const commands = [
        "device info",
        "transport info",
        "clip info"
      ];

      // Ask for the first five slots; the device info response tells us
      // how many storage slots the unit actually has.
      for (let i = 1; i <= 5; i++) {
        commands.push(`slot info: slot id: ${i}`);
      }

      socket.write(commands.join("\r\n") + "\r\n\r\n");

      timer = setTimeout(() => {
        finish(new Error("Timed out waiting for HyperDeck response"));
      }, QUERY_TIMEOUT);
    });

    socket.on("data", chunk => {
      // Preserve partially received HyperDeck responses across TCP packets.
      consumeProtocolLines(parser, chunk, responses);

      const deviceResponse = responses.find(r => r.code === 204);
      const transportResponse = responses.find(r => r.code === 208);
      const slotResponses = responses.filter(r => r.code === 202);

      if (transportResponse) {
        const transportNow = parseParams(transportResponse.params);
        const clipId = transportNow["clip id"];

        // Non-invasive fallback for units that are more reliable when the
        // active recording clip is queried by its transport clip ID.
        if (
          (transportNow.status === "record" || transportNow.status === "play") &&
          clipId &&
          clipId !== "none" &&
          requestedClipId !== clipId
        ) {
          requestedClipId = clipId;
          socket.write(`clips get: clip id: ${clipId}\r\n`);
        }
      }

      if (deviceResponse && transportResponse && slotResponses.length >= 1) {
        const device = parseParams(deviceResponse.params);
        const slotCount = Math.min(
          Math.max(Number(device["slot count"] || slotResponses.length || 1), 1),
          MAX_SLOTS
        );

        if (slotResponses.length >= Math.min(slotCount, 5)) {
          const transportStatus = parseParams(transportResponse.params).status;
          const needsClipName = transportStatus === "record" || transportStatus === "play";
          const clipResponse = responses.find(r => r.code === 519 || r.code === 205);

          // Recording and playback both display the active clip name. Give the
          // HyperDeck a short moment to answer clip-info / clips-get.
          if (!needsClipName || clipResponse) {
            finish(null, buildStatus(ip, responses, slotCount));
          } else if (!readyTimer) {
            readyTimer = setTimeout(() => {
              finish(null, buildStatus(ip, responses, slotCount));
            }, 350);
          }
        }
      }
    });

    socket.on("timeout", () => finish(new Error("Connection timed out")));
    socket.on("error", err => {
      if (err.code === "ECONNREFUSED") {
        finish(new Error("Connection refused on TCP port 9993"));
      } else if (err.code === "EHOSTUNREACH") {
        finish(new Error("HyperDeck is unreachable from this computer"));
      } else {
        finish(new Error(err.message));
      }
    });

    socket.on("close", () => {
      if (!connected && !done) finish(new Error("Could not connect to HyperDeck"));
    });

    socket.connect(HYPERDECK_PORT, ip);
  });
}

function parseClipInfo(responses, preferredClipId) {
  const candidates = responses.filter(r => r.code === 519 || r.code === 205);

  for (const response of candidates) {
    for (const rawLine of response.params || []) {
      const line = rawLine.trim();
      const idMatch = line.match(/^(\d+)\s*:\s*(.*)$/);
      if (!idMatch) continue;

      const id = idMatch[1];
      const body = idMatch[2].trim();

      if (preferredClipId && preferredClipId !== "none" && id !== String(preferredClipId)) {
        continue;
      }

      // clip info / clips-get v2-v3:
      // id: clipInT clipDuration inT outT filename
      let match = body.match(/^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/);
      if (match) return { id, name: match[5].trim() };

      // clips-get v1:
      // id: filename startT duration
      match = body.match(/^(.+)\s+(\S+)\s+(\S+)$/);
      if (match) return { id, name: match[1].trim() };
    }
  }

  if (preferredClipId && preferredClipId !== "none") {
    return parseClipInfo(responses, null);
  }

  return null;
}

function buildStatus(ip, responses, slotCount) {
  const deviceResponse = responses.find(r => r.code === 204);
  const transportResponse = responses.find(r => r.code === 208);

  const device = parseParams(deviceResponse?.params || []);
  const transport = parseParams(transportResponse?.params || []);
  const clipInfo = parseClipInfo(responses, transport["clip id"] || null);

  const slotResponses = responses
    .filter(r => r.code === 202)
    .map(r => parseParams(r.params));

  const slotsById = new Map();
  for (const slot of slotResponses) {
    if (slot["slot id"]) slotsById.set(String(slot["slot id"]), slot);
  }

  const slots = [];
  for (let i = 1; i <= slotCount; i++) {
    slots.push(normalizeSlot(slotsById.get(String(i)), i));
  }

  return {
    ip,
    online: true,
    name: device.name || device.model || "HyperDeck",
    model: device.model || "Unknown",
    uniqueId: device["unique id"] || null,
    protocolVersion: device["protocol version"] || null,
    softwareVersion: device["software version"] || null,
    slotCount,
    transport: {
      status: transport.status || "unknown",
      slotId: transport["slot id"] || "none",
      slotName: transport["slot name"] || null,
      deviceName: transport["device name"] || null,
      clipId: transport["clip id"] || null,
      displayTimecode: transport["display timecode"] || null,
      timecode: transport.timecode || null,
      videoFormat: transport["video format"] || null,
      inputVideoFormat: transport["input video format"] || null,
      clipName: (transport.status === "record" || transport.status === "play")
        ? (clipInfo?.name || null)
        : null
    },
    slots,
    updatedAt: new Date().toISOString()
  };
}

function normalizeSlot(raw, id) {
  if (!raw) {
    return {
      id,
      name: `Slot ${id}`,
      status: "empty",
      present: false,
      volumeName: null,
      deviceName: null,
      recordingTime: 0,
      remainingSize: null,
      totalSize: null,
      videoFormat: null,
      blocked: false
    };
  }

  const remaining = Number(raw["remaining size"]);
  const total = Number(raw["total size"]);

  return {
    id,
    name: raw["slot name"] || `Slot ${id}`,
    status: raw.status || "unknown",
    present: raw.status === "mounted",
    volumeName: raw["volume name"] || null,
    deviceName: raw["device name"] || null,
    recordingTime: Number(raw["recording time"]) || 0,
    remainingSize: Number.isFinite(remaining) ? remaining : null,
    totalSize: Number.isFinite(total) ? total : null,
    videoFormat: raw["video format"] || null,
    blocked: raw.blocked === "true"
  };
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(data)
  });
  res.end(data);
}

function serve(req, res) {
  let pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  if (pathname === "/") pathname = "/index.html";

  const normalized = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const file = path.join(PUBLIC, normalized);

  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("Not found");
    }

    const ext = path.extname(file);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8"
    };

    res.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    res.end(data);
  });
}

const APP_ID = "hyperdeck-monitor";
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Only answer requests addressed to this machine by name (blocks DNS
// rebinding) and, for the API, only requests made by this app's own page
// (blocks other websites using the browser to probe the local network).
function isLocalHost(hostHeader) {
  if (!hostHeader) return false;
  try {
    const { hostname, port } = new URL(`http://${hostHeader}`);
    return LOCAL_HOSTNAMES.has(hostname) && Number(port || 80) === listeningPort;
  } catch (_) {
    return false;
  }
}

function isSameOriginRequest(req) {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;

  const origin = req.headers.origin;
  if (origin && origin !== "null") {
    try {
      if (!isLocalHost(new URL(origin).host)) return false;
    } catch (_) {
      return false;
    }
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  if (!isLocalHost(req.headers.host)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname.startsWith("/api/") && !isSameOriginRequest(req)) {
    return sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
  }

  if (req.method === "GET" && url.pathname === "/api/ping") {
    return sendJson(res, 200, { app: APP_ID });
  }

  if (req.method === "GET" && url.pathname === "/api/status") {
    const ip = (url.searchParams.get("ip") || "").trim();

    if (!/^[a-zA-Z0-9_.:-]+$/.test(ip)) {
      return sendJson(res, 400, {
        online: false,
        error: "Enter a valid IP address or hostname."
      });
    }

    try {
      const data = await queryHyperDeck(ip);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, {
        ip,
        online: false,
        error: err.message,
        updatedAt: new Date().toISOString()
      });
    }
  }

  serve(req, res);
});

let listeningPort = null;

// Resolves once listening; rejects (instead of crashing the process) if the
// port can't be used, e.g. EADDRINUSE when another app already has it.
function startServer(port = PORT) {
  const targetPort = Number(port || PORT);

  if (server.listening) {
    return Promise.resolve(server);
  }

  return new Promise((resolve, reject) => {
    const onError = err => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      listeningPort = targetPort;
      console.log(`HyperDeck Monitor running at http://localhost:${targetPort}`);
      resolve(server);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(targetPort, "127.0.0.1");
  });
}

function stopServer() {
  if (!server.listening) return;
  try {
    server.close();
  } catch (_) {}
  listeningPort = null;
}

if (require.main === module) {
  startServer(PORT).catch(err => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is already in use by another application. Set PORT to use a different one.`);
    } else {
      console.error(`Could not start HyperDeck Monitor: ${err.message}`);
    }
    process.exit(1);
  });
}

module.exports = {
  APP_ID,
  server,
  startServer,
  stopServer
};
