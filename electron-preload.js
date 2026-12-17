const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("hyperdeckDesktop", {
  isDesktopApp: true,
  openInBrowser: () => ipcRenderer.invoke("hyperdeck-open-browser")
});
