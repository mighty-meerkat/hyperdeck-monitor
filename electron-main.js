const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require("electron");
const path = require("path");

const APP_URL = "http://localhost:3000/";
const PING_URL = "http://localhost:3000/api/ping";
const APP_ID = "hyperdeck-monitor";
let mainWindow = null;
let serverModule = null;
let ownsServer = false;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForServer(timeoutMs = 8000) {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    try {
      // Only accept a server that identifies itself as HyperDeck Monitor,
      // not whatever else might be answering on port 3000.
      const response = await fetch(PING_URL, { cache: "no-store" });
      if (response.ok) {
        const body = await response.json();
        if (body?.app === APP_ID) return true;
      }
    } catch (_) {}
    await sleep(150);
  }

  return false;
}

function installMenu() {
  const template = [
    {
      label: "HyperDeck Monitor",
      submenu: [
        { role: "about" },
        { type: "separator" },
        {
          label: "Open in Web Browser",
          accelerator: "CmdOrCtrl+Shift+B",
          click: () => shell.openExternal(APP_URL)
        },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" }
      ]
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" }
      ]
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "togglefullscreen" }
      ]
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        { type: "separator" },
        { role: "front" }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  // If localhost:3000 is already serving HyperDeck Monitor, reuse it instead
  // of attempting a second listen() and throwing EADDRINUSE. This is useful
  // during upgrades and if a previous browser/server session is still active.
  let ready = await waitForServer(700);

  if (!ready) {
    serverModule = require("./server.js");
    try {
      await serverModule.startServer(3000);
    } catch (err) {
      dialog.showErrorBox(
        "HyperDeck Monitor",
        err.code === "EADDRINUSE"
          ? "Port 3000 is already being used by another application.\n\nQuit that application and open HyperDeck Monitor again."
          : `The internal monitor server could not start.\n\n${err.message}`
      );
      app.quit();
      return;
    }
    ownsServer = true;
    ready = await waitForServer();
  }

  if (!ready) {
    dialog.showErrorBox(
      "HyperDeck Monitor",
      "The internal monitor server did not start on http://localhost:3000/."
    );
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1500,
    height: 930,
    show: false,
    minWidth: 1050,
    minHeight: 650,
    backgroundColor: "#070a0d",
    title: "HyperDeck Monitor",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "electron-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    mainWindow.focus();
  });

  await mainWindow.loadURL(APP_URL);

  // If ready-to-show fired unusually early, make sure the window is visible.
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.show();
  }

  // Links that request a new window should go to the user's default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

ipcMain.handle("hyperdeck-open-browser", async () => {
  await shell.openExternal(APP_URL);
  return true;
});

app.whenReady().then(async () => {
  installMenu();

  try {
    await createWindow();
  } catch (err) {
    console.error("Failed to create HyperDeck Monitor window:", err);
    dialog.showErrorBox(
      "HyperDeck Monitor",
      `The app window could not be opened.\n\n${err?.message || err}`
    );
  }

  app.on("activate", async () => {
    try {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createWindow();
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    } catch (err) {
      console.error("Failed to restore HyperDeck Monitor window:", err);
    }
  });
});

app.on("before-quit", () => {
  try {
    if (ownsServer && serverModule?.stopServer) {
      serverModule.stopServer();
    }
  } catch (_) {}
});

app.on("window-all-closed", () => {
  app.quit();
});
