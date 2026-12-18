const state = {
  decks: JSON.parse(localStorage.getItem("hyperdeck-monitor-decks") || "[]"),
  results: new Map(),
  expanded: new Set(),
  search: "",
  pollSeconds: Number(localStorage.getItem("hyperdeck-monitor-poll") || 2),
  pollTimer: null,
  inFlight: new Set(),
  draggingId: null,
  dropTargetId: null,
  dropPosition: null
};

const $ = id => document.getElementById(id);

function saveDecks() {
  localStorage.setItem("hyperdeck-monitor-decks", JSON.stringify(state.decks));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;"
  }[c]));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  const digits = i >= 3 ? (n >= 100 ? 0 : n >= 10 ? 1 : 2) : 1;
  return `${n.toFixed(digits)} ${units[i]}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
}

function percentFree(slot) {
  if (!Number.isFinite(slot?.totalSize) || !Number.isFinite(slot?.remainingSize) || slot.totalSize <= 0) return null;
  return Math.max(0, Math.min(100, slot.remainingSize / slot.totalSize * 100));
}

function timeLabel(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
}

function formatVideoFormat(value) {
  if (!value) return "—";

  const raw = String(value).trim();
  const match = raw.match(/^(.+?[pi])(\d+)$/i);
  if (!match) return raw;

  const prefix = match[1];
  const rate = match[2];

  const fractionalRates = {
    "2398": "23.98",
    "2997": "29.97",
    "4795": "47.95",
    "4796": "47.96",
    "5994": "59.94",
    "11988": "119.88"
  };

  return `${prefix}${fractionalRates[rate] || rate}`;
}

function statusClass(status) {
  if (status === "record") return "recording";
  if (status === "play") return "playing";
  if (status === "offline") return "offline";
  return "stopped";
}

function statusText(status, online) {
  if (!online) return "OFFLINE";
  if (status === "record") return "RECORDING";
  if (status === "play") return "PLAYING";
  return "STOPPED";
}

function activeSlot(data) {
  const id = data?.transport?.slotId;
  if (!id || id === "none") return null;
  return data.slots?.find(s => String(s.id) === String(id)) || null;
}

function storageMarkup(slot, isRecording) {
  if (!slot || !slot.present) {
    return `
      <div class="storage-value">—</div>
      <div class="storage-sub">${slot?.status === "error" ? "Media error" : "No media"}</div>
    `;
  }

  const free = percentFree(slot);
  const critical = free !== null && free <= 5;
  const low = free !== null && free <= 10;
  const barClass = critical ? "critical" : low ? "low" : isRecording ? "recording" : "idle";

  // The fill now represents USED space. Warning thresholds still use FREE space.
  const usedPercent = free === null ? 0 : Math.max(0, Math.min(100, 100 - free));

  return `
    <div class="progress ${barClass}"><div style="width:${usedPercent}%"></div></div>
    <div class="storage-value">${formatBytes(slot.remainingSize)} free${free === null ? "" : ` <span class="storage-sub">(${free.toFixed(0)}%)</span>`}</div>
    <div class="storage-sub">${formatDuration(slot.recordingTime)} remaining</div>
  `;
}

function renderSlotDetails(deck, data) {
  return `
    <div class="detail-panel">
      <div class="detail-topline">
        <div class="detail-title">SLOTS DETAIL — <span>${escapeHtml(data.name || deck.name || deck.ip)}</span> <em>(${escapeHtml(data.ip)})</em></div>
        <button class="remove-btn" data-action="remove" data-id="${deck.id}" type="button">⌫&nbsp; Remove HyperDeck</button>
      </div>

      <div class="detail-grid">
        <div class="detail-head">SLOT</div>
        <div class="detail-head">STATUS</div>
        <div class="detail-head">VOLUME NAME</div>
        <div class="detail-head">USED</div>
        <div class="detail-head">TOTAL</div>
        <div class="detail-head">FREE</div>
        <div class="detail-head">FREE %</div>
        <div class="detail-head">RECORD TIME LEFT</div>
        <div class="detail-head">FORMAT</div>

        ${data.slots.map(slot => {
          const free = percentFree(slot);
          const used = Number.isFinite(slot.totalSize) && Number.isFinite(slot.remainingSize)
            ? Math.max(0, slot.totalSize - slot.remainingSize) : null;
          const isActiveSlot = String(data.transport.slotId) === String(slot.id);
          const activeRecording = isActiveSlot && data.transport.status === "record";
          const activePlaying = isActiveSlot && data.transport.status === "play";
          const usedPercent = free === null ? 0 : Math.max(0, Math.min(100, 100 - free));

          let barClass = "idle";
          if (free !== null && free <= 5) barClass = "critical";
          else if (free !== null && free <= 10) barClass = "low";
          else if (activeRecording) barClass = "recording";

          let label = "EMPTY";
          let cls = "muted";
          if (slot.status === "mounted") {
            if (activeRecording) {
              label = "ACTIVE / RECORDING";
              cls = "active";
            } else if (activePlaying) {
              label = "ACTIVE / PLAYING";
              cls = "good";
            } else {
              label = "MEDIA PRESENT";
              cls = "good";
            }
          } else if (slot.status === "error") {
            label = "ERROR";
            cls = "active";
          } else if (slot.status === "mounting") {
            label = "MOUNTING";
          }

          return `
            <div class="detail-cell">${slot.id}</div>
            <div class="detail-cell ${cls}">${label}</div>
            <div class="detail-cell">${escapeHtml(slot.volumeName || slot.deviceName || "—")}</div>
            <div class="detail-cell">${formatBytes(used)}</div>
            <div class="detail-cell">${formatBytes(slot.totalSize)}</div>
            <div class="detail-cell">${formatBytes(slot.remainingSize)}</div>
            <div class="detail-cell">
              ${slot.present && free !== null ? `${free.toFixed(0)}% <span class="detail-bar ${barClass}"><div style="width:${usedPercent}%"></div></span>` : "—"}
            </div>
            <div class="detail-cell">${slot.present ? formatDuration(slot.recordingTime) : "—"}</div>
            <div class="detail-cell">${escapeHtml(formatVideoFormat(slot.videoFormat || data.transport.videoFormat || "—"))}</div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderRow(deck) {
  const data = state.results.get(deck.id);
  const online = Boolean(data?.online);
  const displayName = deck.name || data?.name || deck.ip;
  const status = online ? data.transport.status : "offline";
  const cls = statusClass(status);
  const slot = activeSlot(data);
  const expanded = state.expanded.has(deck.id);
  const isRecord = status === "record";
  const isPlaying = status === "play";

  if (!data) {
    return `
      <div class="deck-row offline" data-id="${deck.id}" draggable="true">
        <div class="deck-cell deck-identity">
          <div class="deck-name">${escapeHtml(displayName)}</div>
          <div class="deck-model">Connecting…</div>
          <div class="deck-ip">${escapeHtml(deck.ip)}</div>
        </div>
        <div class="deck-cell"><span class="status-badge offline">CONNECTING</span></div>
        <div class="deck-cell"><div class="timecode">— — : — — : — —</div></div>
        <div class="deck-cell"><span class="muted">&nbsp;</span></div>
        <div class="deck-cell"><span class="muted">—</span></div>
        <div class="deck-cell"><span class="muted">—</span></div>
        <div class="deck-cell"><span class="muted">—</span></div>
        <div class="deck-cell"><span class="updated offline">Waiting</span></div>
        <div class="deck-cell"><button class="more-btn" data-action="expand" data-id="${deck.id}">•••</button></div>
      </div>`;
  }

  if (!online) {
    return `
      <div class="deck-row offline" data-id="${deck.id}" draggable="true">
        <div class="deck-cell deck-identity">
          <div class="deck-name">${escapeHtml(displayName)}</div>
          <div class="deck-model">${escapeHtml(data.model || "HyperDeck")}</div>
          <div class="deck-ip">${escapeHtml(deck.ip)}</div>
        </div>
        <div class="deck-cell"><span class="status-badge offline">OFFLINE</span></div>
        <div class="deck-cell"><div class="timecode">— — : — — : — —</div></div>
        <div class="deck-cell"><span class="muted">&nbsp;</span></div>
        <div class="deck-cell"><span class="muted">—</span></div>
        <div class="deck-cell"><span class="muted">—</span></div>
        <div class="deck-cell"><span class="muted">—</span></div>
        <div class="deck-cell"><span class="updated offline">Last seen ${escapeHtml(timeLabel(deck.lastSeen))}</span></div>
        <div class="deck-cell"><button class="more-btn" data-action="expand" data-id="${deck.id}">${expanded ? `<span class="chevron-up" aria-hidden="true"></span>` : "•••"}</button></div>
        ${expanded ? renderSlotDetails(deck, data) : ""}
      </div>`;
  }

  const format = formatVideoFormat(data.transport.videoFormat || data.transport.inputVideoFormat || "—");
  const tc = data.transport.timecode || data.transport.displayTimecode || "00:00:00:00";
  const clipName = (isRecord || isPlaying) ? (data.transport.clipName || "") : "";

  return `
    <div class="deck-row ${cls}" data-id="${deck.id}" draggable="true">
      <div class="deck-cell deck-identity">
        <div class="deck-name">${escapeHtml(displayName)}</div>
        <div class="deck-model">${escapeHtml(data.model)}</div>
        <div class="deck-ip">${escapeHtml(deck.ip)}</div>
      </div>

      <div class="deck-cell">
        <span class="status-badge ${cls}">${statusText(status, true)}</span>
      </div>

      <div class="deck-cell">
        <div class="timecode">${escapeHtml(tc)}</div>
      </div>

      <div class="deck-cell clip-cell">
        ${clipName ? `<div class="clip-name" title="${escapeHtml(clipName)}">${escapeHtml(clipName)}</div>` : ""}
      </div>

      <div class="deck-cell">
        ${slot ? `
          <div class="slot-main">SLOT ${slot.id}</div>
          <div class="slot-name">${escapeHtml(slot.volumeName || slot.deviceName || slot.name)}</div>
        ` : `<span class="muted">—</span>`}
      </div>

      <div class="deck-cell">${storageMarkup(slot, isRecord)}</div>

      <div class="deck-cell"><span class="format-pill">${escapeHtml(format)}</span></div>

      <div class="deck-cell"><span class="updated">${escapeHtml(timeLabel(data.updatedAt))}</span></div>

      <div class="deck-cell"><button class="more-btn" data-action="expand" data-id="${deck.id}" aria-label="Show slot details">${expanded ? `<span class="chevron-up" aria-hidden="true"></span>` : "•••"}</button></div>

      ${expanded ? renderSlotDetails(deck, data) : ""}
    </div>
  `;
}

function render() {
  // Replacing the list mid-drag breaks the drag, so defer until it ends.
  if (state.draggingId) {
    state.renderPending = true;
    return;
  }
  state.renderPending = false;

  const q = state.search.toLowerCase().trim();
  const filtered = state.decks.filter(deck => {
    const data = state.results.get(deck.id);
    const haystack = [
      deck.name, deck.ip, data?.name, data?.model, data?.transport?.clipName,
      data?.transport?.videoFormat,
      ...(data?.slots || []).map(s => `${s.volumeName || ""} ${s.deviceName || ""}`)
    ].join(" ").toLowerCase();
    return !q || haystack.includes(q);
  });

  $("deckList").innerHTML = filtered.map(renderRow).join("");
  $("emptyState").classList.toggle("hidden", state.decks.length > 0);

  const current = state.decks.map(d => state.results.get(d.id)).filter(Boolean);
  const online = current.filter(x => x.online).length;
  const recording = current.filter(x => x.online && x.transport?.status === "record").length;
  $("summaryPill").innerHTML = `${online} / ${state.decks.length} ONLINE ${recording ? `<span class="recording-count">• ${recording} RECORDING</span>` : ""}`;
}

async function pollDeck(deck) {
  if (state.inFlight.has(deck.id)) return;
  state.inFlight.add(deck.id);
  try {
    const response = await fetch(`/api/status?ip=${encodeURIComponent(deck.ip)}`, { cache: "no-store" });
    const data = await response.json();
    // The deck may have been removed while this request was in flight.
    if (!state.decks.includes(deck)) return;
    state.results.set(deck.id, data);
    if (data.online) {
      deck.lastSeen = data.updatedAt;
      if (!deck.name && data.name) { deck.name = data.name; saveDecks(); }
    }
  } catch (error) {
    if (!state.decks.includes(deck)) return;
    state.results.set(deck.id, { online: false, ip: deck.ip, error: error.message, updatedAt: new Date().toISOString() });
  } finally {
    state.inFlight.delete(deck.id);
    const lastUpdated = $("lastUpdated");
    if (lastUpdated) {
      lastUpdated.textContent = `Last updated ${new Date().toLocaleTimeString()}`;
    }
    render();
  }
}

async function pollAll() {
  await Promise.all(state.decks.map(pollDeck));
}

function restartPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(pollAll, state.pollSeconds * 1000);
}

function openModal() {
  $("modal").classList.remove("hidden");
  $("modalError").classList.add("hidden");
  $("ipInput").value = "";
  $("nameInput").value = "";
  $("ipInput").focus();
}

function closeModal() { $("modal").classList.add("hidden"); }

function addDeck() {
  const ip = $("ipInput").value.trim();
  const name = $("nameInput").value.trim();
  if (!ip) {
    $("modalError").textContent = "Enter a HyperDeck IP address or hostname.";
    $("modalError").classList.remove("hidden");
    return;
  }

  const existing = state.decks.find(d => d.ip === ip);
  if (existing) {
    if (name) existing.name = name;
    saveDecks(); closeModal(); pollDeck(existing); showToast("HyperDeck already in the monitor — updated name."); return;
  }

  const deck = { id: crypto.randomUUID(), ip, name, lastSeen: null };
  state.decks.push(deck);
  saveDecks(); closeModal(); render(); pollDeck(deck); showToast(`${name || ip} added.`);
}

function removeDeck(id) {
  const deck = state.decks.find(d => d.id === id);
  if (!deck) return;
  state.decks = state.decks.filter(d => d.id !== id);
  state.results.delete(id);
  state.expanded.delete(id);
  saveDecks(); render(); showToast(`${deck.name || deck.ip} removed.`);
}

function reorderDeck(dragId, targetId, position) {
  if (!dragId || !targetId || dragId === targetId) return;

  const fromIndex = state.decks.findIndex(d => d.id === dragId);
  if (fromIndex < 0) return;

  const [moved] = state.decks.splice(fromIndex, 1);
  let targetIndex = state.decks.findIndex(d => d.id === targetId);

  if (targetIndex < 0) {
    state.decks.splice(fromIndex, 0, moved);
    return;
  }

  if (position === "after") targetIndex += 1;
  state.decks.splice(targetIndex, 0, moved);
  saveDecks();
  render();
}

function clearDropIndicators() {
  document.querySelectorAll(".deck-row.drop-before, .deck-row.drop-after, .deck-row.dragging")
    .forEach(row => row.classList.remove("drop-before", "drop-after", "dragging"));
  state.dropTargetId = null;
  state.dropPosition = null;
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.add("hidden"), 2200);
}


function isFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

async function toggleFullscreen() {
  try {
    if (!isFullscreen()) {
      const target = document.documentElement;
      const request = target.requestFullscreen || target.webkitRequestFullscreen;
      if (!request) {
        showToast("Fullscreen is not supported by this browser.");
        return;
      }
      await request.call(target);
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) await exit.call(document);
    }
  } catch (error) {
    showToast(`Fullscreen failed: ${error.message}`);
  }
}

function updateFullscreenButton() {
  const button = $("fullscreenBtn");
  const icon = $("fullscreenIcon");
  if (!button || !icon) return;

  const active = isFullscreen();
  button.title = active ? "Exit fullscreen" : "Enter fullscreen";
  button.setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
  icon.textContent = active ? "🗗" : "⛶";
}

$("addBtn").addEventListener("click", openModal);
$("closeModal").addEventListener("click", closeModal);
$("cancelBtn").addEventListener("click", closeModal);
$("modal").addEventListener("click", e => { if (e.target.classList.contains("modal-backdrop")) closeModal(); });
$("saveBtn").addEventListener("click", addDeck);
$("ipInput").addEventListener("keydown", e => { if (e.key === "Enter") addDeck(); });
$("nameInput").addEventListener("keydown", e => { if (e.key === "Enter") addDeck(); });

$("search").addEventListener("input", e => { state.search = e.target.value; render(); });

const pollSelect = $("pollInterval");
if (pollSelect) {
  pollSelect.value = String(state.pollSeconds);
  const pollLabel = $("pollLabel");
  if (pollLabel) pollLabel.textContent = `${state.pollSeconds}s`;
  pollSelect.addEventListener("change", e => {
    const seconds = Number(e.target.value);
    if (![1, 2, 5, 10].includes(seconds)) return;
    state.pollSeconds = seconds;
    localStorage.setItem("hyperdeck-monitor-poll", String(seconds));
    if (pollLabel) pollLabel.textContent = `${seconds}s`;
    restartPolling();
    pollAll();
  });
}

$("browserBtn").addEventListener("click", async () => {
  if (window.hyperdeckDesktop?.openInBrowser) {
    await window.hyperdeckDesktop.openInBrowser();
  } else {
    window.open("http://localhost:3000/", "_blank", "noopener");
  }
});

$("fullscreenBtn").addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", updateFullscreenButton);
document.addEventListener("webkitfullscreenchange", updateFullscreenButton);
updateFullscreenButton();

$("deckList").addEventListener("click", e => {
  const button = e.target.closest("button[data-action]");
  if (!button) return;
  const id = button.dataset.id;
  const action = button.dataset.action;

  if (action === "expand") {
    if (state.expanded.has(id)) state.expanded.delete(id); else state.expanded.add(id);
    render();
    return;
  }

  if (action === "remove") {
    const deck = state.decks.find(d => d.id === id);
    if (deck && confirm(`Remove ${deck.name || deck.ip} from the monitor?`)) removeDeck(id);
  }
});

$("deckList").addEventListener("dragstart", e => {
  const row = e.target.closest(".deck-row[data-id]");
  if (!row) return;

  state.draggingId = row.dataset.id;
  row.classList.add("dragging");

  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", state.draggingId);
  }
});

$("deckList").addEventListener("dragover", e => {
  if (!state.draggingId) return;

  const row = e.target.closest(".deck-row[data-id]");
  if (!row || row.dataset.id === state.draggingId) return;

  e.preventDefault();

  document.querySelectorAll(".deck-row.drop-before, .deck-row.drop-after")
    .forEach(el => el.classList.remove("drop-before", "drop-after"));

  const rect = row.getBoundingClientRect();
  const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";

  state.dropTargetId = row.dataset.id;
  state.dropPosition = position;
  row.classList.add(position === "before" ? "drop-before" : "drop-after");

  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
});

$("deckList").addEventListener("drop", e => {
  if (!state.draggingId) return;
  e.preventDefault();

  const dragId = state.draggingId;
  const targetId = state.dropTargetId;
  const position = state.dropPosition;

  state.draggingId = null;
  clearDropIndicators();
  reorderDeck(dragId, targetId, position);
  if (state.renderPending) render();
});

// dragend fires on the dragged row; listen on document so it is caught even
// if the row was detached, and so a drag that ends outside the list still
// clears the dragging state.
document.addEventListener("dragend", () => {
  if (!state.draggingId) return;
  state.draggingId = null;
  clearDropIndicators();
  render();
});

render();

// Start the first poll immediately, then continue at the selected interval.
pollAll();
restartPolling();
