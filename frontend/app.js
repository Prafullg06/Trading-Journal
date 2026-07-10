// Application State
let trades = [];
let activeSource = "all"; // "all", "delta", "manual"
let selectedMistakes = new Set();
let charts = {
    equity: null,
    daily: null,
    mistakes: null,
    deltaHourly: null,
    deltaSessions: null
};

// --- DOM ELEMENTS ---
const tabButtons = document.querySelectorAll(".nav-item");
const tabPanels = document.querySelectorAll(".tab-panel");
const pageTitle = document.getElementById("page-title");
const pageSubtitle = document.getElementById("page-subtitle");

// Modals
const tradeModal = document.getElementById("trade-modal");
const formTrade = document.getElementById("form-trade");
const btnAddTrade = document.getElementById("btn-add-trade");
const btnCloseModal = document.getElementById("btn-close-modal");
const btnCancelTrade = document.getElementById("btn-cancel-trade");
const modalTitle = document.getElementById("modal-title");

// Inputs
const inputTradeId = document.getElementById("input-trade-id");
const inputAsset = document.getElementById("input-asset");
const inputDirection = document.getElementById("input-direction");
const inputEntryTime = document.getElementById("input-entry-time");
const inputExitTime = document.getElementById("input-exit-time");
const inputEntryPrice = document.getElementById("input-entry-price");
const inputExitPrice = document.getElementById("input-exit-price");
const inputSize = document.getElementById("input-size");
const inputPnl = document.getElementById("input-pnl");
const inputFees = document.getElementById("input-fees");
const inputMistakes = document.getElementById("input-mistakes");
const inputNotes = document.getElementById("input-notes");
const mistakeTagsContainer = document.getElementById("mistake-tags-container");

// Dashboard Elements
const statNetPnl = document.getElementById("stat-net-pnl");
const statFees = document.getElementById("stat-fees");
const statWinRate = document.getElementById("stat-win-rate");
const statWinRateBar = document.getElementById("stat-win-rate-bar");
const statProfitFactor = document.getElementById("stat-profit-factor");
const statTotalTrades = document.getElementById("stat-total-trades");
const statEv = document.getElementById("stat-ev");

const skewLongWr = document.getElementById("skew-long-wr");
const skewLongWrBar = document.getElementById("skew-long-wr-bar");
const skewLongPnl = document.getElementById("skew-long-pnl");
const skewShortWr = document.getElementById("skew-short-wr");
const skewShortWrBar = document.getElementById("skew-short-wr-bar");
const skewShortPnl = document.getElementById("skew-short-pnl");

// Journal Table Elements
const journalTableBody = document.getElementById("journal-table-body");
const journalEmptyState = document.getElementById("journal-empty-state");
const filterSearch = document.getElementById("filter-search");
const filterDirection = document.getElementById("filter-direction");
const filterOutcome = document.getElementById("filter-outcome");
const filterMistakesInput = document.getElementById("filter-mistakes");

// Coach Elements
const coachMonthSelect = document.getElementById("coach-month-select");
const cstatPnl = document.getElementById("cstat-pnl");
const cstatWinrate = document.getElementById("cstat-winrate");
const cstatTrades = document.getElementById("cstat-trades");
const cstatRatio = document.getElementById("cstat-ratio");
const aiInsightsContainer = document.getElementById("ai-insights-container");
const coachMistakesTableBody = document.getElementById("coach-mistakes-table-body");

// Settings Elements
const formSettings = document.getElementById("form-settings");
const inputApiKey = document.getElementById("input-api-key");
const inputApiSecret = document.getElementById("input-api-secret");
const selectApiUrl = document.getElementById("select-api-url");
const inputCorsProxy = document.getElementById("input-cors-proxy");
const dbParamTrades = document.getElementById("db-param-trades");

const btnExportDb = document.getElementById("btn-export-db");
const btnImportDbTrigger = document.getElementById("btn-import-db-trigger");
const dbImportFileInput = document.getElementById("db-import-file-input");
const btnClearDb = document.getElementById("btn-clear-db");
const btnSyncNow = document.getElementById("btn-sync-now");
const btnDownloadTemplate = document.getElementById("btn-download-template");

// CSV Upload Drag/Drop
const csvDropzone = document.getElementById("csv-dropzone");
const csvFileInput = document.getElementById("csv-file-input");

// --- INITIALIZATION ---
document.addEventListener("DOMContentLoaded", () => {
    // Load local storage data
    loadAllData();
    
    // Wire up events
    setupEventHandlers();
    
    // Create generic CSV template download link
    setupTemplateDownload();
});

// --- BACKEND API LOAD/SAVE ---

async function loadAllData() {
    try {
        // Load Settings
        const settingsRes = await fetch("/api/settings");
        const settingsData = await settingsRes.json();
        if (settingsData.success) {
            inputApiKey.value = settingsData.apiKey || "";
            inputApiSecret.value = settingsData.apiSecret || "";
            selectApiUrl.value = settingsData.apiUrl || "https://api.india.delta.exchange";
            inputCorsProxy.value = settingsData.corsProxy || "";
        }

        // Load Trades
        const tradesRes = await fetch("/api/trades");
        const tradesData = await tradesRes.json();
        if (tradesData.success) {
            trades = tradesData.trades || [];
        }

        // Check Health and DB Status Connection
        const healthRes = await fetch("/api/health");
        const healthData = await healthRes.json();
        
        const statusDot = document.getElementById("db-status-dot");
        const statusText = document.getElementById("db-status-text");
        const mysqlStatusText = document.getElementById("mysql-status-text");
        
        if (healthData.status === "healthy") {
            statusDot.className = "status-indicator online";
            statusText.textContent = "MySQL Database Connected";
            if (mysqlStatusText) {
                mysqlStatusText.textContent = "Connected";
                mysqlStatusText.style.color = "var(--color-profit)";
            }
        } else {
            statusDot.className = "status-indicator offline";
            statusText.textContent = "MySQL Database Disconnected";
            if (mysqlStatusText) {
                mysqlStatusText.textContent = "Disconnected";
                mysqlStatusText.style.color = "var(--color-loss)";
            }
        }
        
        // Populate DB metadata
        dbParamTrades.textContent = `${trades.length} trades`;
        
        // Re-render UI
        updateDashboardView();
        populateCoachPeriodSelector();
        updateCoachView(coachMonthSelect.value);
        filterAndRenderJournal();
        updateDeltaView();
    } catch (err) {
        console.error("Failed loading data from server:", err);
        showToast("Backend connection failed.", "error");
    }
}

// --- EVENT HANDLERS SETUP ---
function setupEventHandlers() {
    // Source Buttons Toggle
    const sourceButtons = document.querySelectorAll(".btn-source");
    sourceButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            sourceButtons.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            activeSource = btn.getAttribute("data-source");
            
            // Refresh currently visible screens
            const currentTab = document.querySelector(".nav-item.active").getAttribute("data-tab");
            if (currentTab === "dashboard") {
                updateDashboardView();
            } else if (currentTab === "journal") {
                filterAndRenderJournal();
            } else if (currentTab === "coach") {
                updateCoachView(coachMonthSelect.value);
            }
        });
    });

    // Tabs Navigation
    tabButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const targetTab = btn.getAttribute("data-tab");
            switchTab(targetTab);
        });
    });

    // Modal Control
    btnAddTrade.addEventListener("click", () => openTradeModal());
    btnCloseModal.addEventListener("click", closeTradeModal);
    btnCancelTrade.addEventListener("click", closeTradeModal);
    
    // Mistake Tags Toggle
    const tagOptions = mistakeTagsContainer.querySelectorAll(".tag-option");
    tagOptions.forEach(opt => {
        opt.addEventListener("click", () => {
            const tag = opt.getAttribute("data-tag");
            if (selectedMistakes.has(tag)) {
                selectedMistakes.delete(tag);
                opt.classList.remove("selected");
            } else {
                selectedMistakes.add(tag);
                opt.classList.add("selected");
            }
            // Sync with hidden input
            inputMistakes.value = Array.from(selectedMistakes).join(",");
        });
    });

    // Form Trade Submission
    formTrade.addEventListener("submit", handleTradeSubmit);

    // Filter Listeners
    filterSearch.addEventListener("input", filterAndRenderJournal);
    filterDirection.addEventListener("change", filterAndRenderJournal);
    filterOutcome.addEventListener("change", filterAndRenderJournal);
    filterMistakesInput.addEventListener("change", filterAndRenderJournal);

    // Settings Submit
    formSettings.addEventListener("submit", handleSettingsSubmit);

    // Database Management Buttons
    btnExportDb.addEventListener("click", exportDatabaseBackup);
    btnImportDbTrigger.addEventListener("click", () => dbImportFileInput.click());
    dbImportFileInput.addEventListener("change", importDatabaseBackup);
    btnClearDb.addEventListener("click", wipeDatabase);

    // Sync Button
    btnSyncNow.addEventListener("click", triggerDeltaSync);
    const btnDeltaSyncNow = document.getElementById("btn-delta-sync-now");
    if (btnDeltaSyncNow) {
        btnDeltaSyncNow.addEventListener("click", triggerDeltaSync);
    }

    // CSV Dropzone Events
    csvDropzone.addEventListener("click", () => csvFileInput.click());
    csvFileInput.addEventListener("change", handleCsvFileSelect);
    
    csvDropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        csvDropzone.style.borderColor = "var(--color-blue)";
    });
    csvDropzone.addEventListener("dragleave", () => {
        csvDropzone.style.borderColor = "var(--border-color)";
    });
    csvDropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        csvDropzone.style.borderColor = "var(--border-color)";
        if (e.dataTransfer.files.length) {
            parseCsvFile(e.dataTransfer.files[0]);
        }
    });

    // Period selection in Coach page
    coachMonthSelect.addEventListener("change", () => {
        updateCoachView(coachMonthSelect.value);
    });

    }

// --- TAB SWITCHER ---
function switchTab(tabId) {
    tabButtons.forEach(btn => {
        if (btn.getAttribute("data-tab") === tabId) {
            btn.classList.add("active");
        } else {
            btn.classList.remove("active");
        }
    });

    tabPanels.forEach(panel => {
        if (panel.id === `panel-${tabId}`) {
            panel.classList.add("active");
        } else {
            panel.classList.remove("active");
        }
    });

    // Header Updates
    const subtitles = {
        dashboard: "Analyze your trade statistics and progression.",
        journal: "Log and filter trade history details.",
        coach: "Personalized advice derived from behavioral trading habits.",
        delta: "Delta Exchange performance metrics and time-based analytics.",
        settings: "Integrate Delta Exchange API and manage settings."
    };
    
    const titles = {
        dashboard: "Dashboard Overview",
        journal: "Trade Journal Logs",
        coach: "AI Performance Coach",
        delta: "Delta Exchange Analytics",
        settings: "API Sync & Settings"
    };

    pageTitle.textContent = titles[tabId];
    pageSubtitle.textContent = subtitles[tabId];

    // Trigger redraws if switching back to tabs
    if (tabId === "dashboard") {
        updateDashboardView();
    } else if (tabId === "journal") {
        filterAndRenderJournal();
    } else if (tabId === "coach") {
        populateCoachPeriodSelector();
        updateCoachView(coachMonthSelect.value);
    } else if (tabId === "delta") {
        updateDeltaView();
    }
    
    // Recreate Lucide Icons
    lucide.createIcons();
}

// --- MODAL UTILS ---
function openTradeModal(trade = null) {
    formTrade.reset();
    selectedMistakes.clear();
    mistakeTagsContainer.querySelectorAll(".tag-option").forEach(opt => opt.classList.remove("selected"));
    
    if (trade) {
        modalTitle.textContent = "Edit Trade Details";
        inputTradeId.value = trade.id;
        inputAsset.value = trade.asset;
        inputDirection.value = trade.direction;
        
        if (trade.entry_time) {
            inputEntryTime.value = trade.entry_time.slice(0, 16).replace(" ", "T");
        }
        if (trade.exit_time) {
            inputExitTime.value = trade.exit_time.slice(0, 16).replace(" ", "T");
        }
        
        inputEntryPrice.value = trade.entry_price;
        inputExitPrice.value = trade.exit_price || "";
        inputSize.value = trade.size;
        inputPnl.value = trade.realized_pnl !== null ? trade.realized_pnl : "";
        inputFees.value = trade.fees || 0.00;
        inputNotes.value = trade.notes || "";
        
        if (trade.mistakes) {
            const tags = trade.mistakes.split(",");
            tags.forEach(t => {
                const tag = t.trim();
                if (tag) {
                    selectedMistakes.add(tag);
                    const opt = mistakeTagsContainer.querySelector(`[data-tag="${tag}"]`);
                    if (opt) opt.classList.add("selected");
                }
            });
            inputMistakes.value = trade.mistakes;
        }
    } else {
        modalTitle.textContent = "Log Trade Entry";
        inputTradeId.value = "";
        inputFees.value = "0.00";
        const now = new Date();
        now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
        inputEntryTime.value = now.toISOString().slice(0, 16);
    }
    
    tradeModal.classList.add("active");
}

function closeTradeModal() {
    tradeModal.classList.remove("active");
}

// --- SUBMISSIONS ---

async function handleTradeSubmit(e) {
    e.preventDefault();
    
    const id = inputTradeId.value || 'mt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    
    const entry = parseFloat(inputEntryPrice.value);
    const exit = inputExitPrice.value ? parseFloat(inputExitPrice.value) : null;
    const size = parseFloat(inputSize.value);
    const fees = parseFloat(inputFees.value) || 0.0;
    const dir = inputDirection.value;
    
    // Autocalculate P&L if empty and exit price exists
    let pnl = inputPnl.value ? parseFloat(inputPnl.value) : null;
    if (pnl === null && exit !== null) {
        if (dir === "LONG") {
            pnl = (exit - entry) * size - fees;
        } else {
            pnl = (entry - exit) * size - fees;
        }
    }
    
    const tradeData = {
        id: id,
        asset: inputAsset.value.trim().toUpperCase(),
        direction: dir,
        entry_time: inputEntryTime.value.replace("T", " "),
        exit_time: inputExitTime.value ? inputExitTime.value.replace("T", " ") : null,
        entry_price: entry,
        exit_price: exit,
        size: size,
        realized_pnl: pnl,
        fees: fees,
        mistakes: Array.from(selectedMistakes).join(","),
        notes: inputNotes.value.trim(),
        external_ref_id: null
    };
    
    const idx = trades.findIndex(t => t.id === id);
    if (idx !== -1) {
        tradeData.external_ref_id = trades[idx].external_ref_id;
    }
    
    try {
        const res = await fetch("/api/trades", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(tradeData)
        });
        const data = await res.json();
        if (data.success) {
            showToast("Trade saved successfully.", "success");
        } else {
            showToast("Failed to save: " + data.error, "error");
        }
    } catch (err) {
        console.error("Trade submit error:", err);
        showToast("Error connecting to backend API.", "error");
    }
    
    closeTradeModal();
    loadAllData();
}

async function handleSettingsSubmit(e) {
    e.preventDefault();
    
    const settings = {
        apiKey: inputApiKey.value.trim(),
        apiSecret: inputApiSecret.value.trim(),
        apiUrl: selectApiUrl.value,
        corsProxy: inputCorsProxy.value.trim()
    };
    
    try {
        const res = await fetch("/api/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(settings)
        });
        const data = await res.json();
        if (data.success) {
            showToast("API Credentials saved successfully.", "success");
        } else {
            showToast("Failed to save API config: " + data.error, "error");
        }
    } catch (err) {
        console.error("Settings save error:", err);
        showToast("Failed to connect to backend API.", "error");
    }
    
    loadAllData();
}

async function deleteTrade(tradeId) {
    if (!confirm("Are you sure you want to delete this trade record?")) return;
    try {
        const res = await fetch(`/api/trades/${tradeId}`, {
            method: "DELETE"
        });
        const data = await res.json();
        if (data.success) {
            showToast("Trade deleted successfully.", "success");
        } else {
            showToast("Failed to delete trade: " + data.error, "error");
        }
    } catch (err) {
        console.error("Delete trade error:", err);
        showToast("Failed to connect to backend API.", "error");
    }
    loadAllData();
}

// --- DATABASE BACKUP MANAGEMENT ---

function exportDatabaseBackup() {
    if (trades.length === 0) {
        showToast("No trades logged yet. Database is empty.", "warning");
        return;
    }
    
    const backupObj = {
        version: "1.0",
        exportDate: new Date().toISOString(),
        settings: {
            apiKey: inputApiKey.value.trim(),
            apiSecret: inputApiSecret.value.trim(),
            apiUrl: selectApiUrl.value,
            corsProxy: inputCorsProxy.value.trim()
        },
        trades: trades
    };
    
    const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `DeltaJournal_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast("Database backup downloaded successfully.", "success");
}

function importDatabaseBackup(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async function (evt) {
        try {
            const data = JSON.parse(evt.target.result);
            if (!data.trades || !Array.isArray(data.trades)) {
                showToast("Invalid backup file format. Missing trades list.", "error");
                return;
            }
            
            if (confirm(`Import backup will merge ${data.trades.length} trades with your current history. Proceed?`)) {
                const res = await fetch("/api/db/import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(data)
                });
                const responseData = await res.json();
                if (responseData.success) {
                    showToast(`Restore complete. Merged ${responseData.imported} new trades successfully.`, "success");
                } else {
                    showToast("Failed to import database content: " + responseData.error, "error");
                }
                loadAllData();
            }
        } catch (err) {
            showToast("Failed to read JSON backup file.", "error");
            console.error(err);
        }
    };
    reader.readAsText(file);
    dbImportFileInput.value = "";
}

async function wipeDatabase() {
    if (!confirm("🚨 WARNING: This will permanently delete ALL logged trades in your MySQL database. This action CANNOT be undone! Are you sure?")) return;
    
    try {
        const res = await fetch("/api/db/clear", {
            method: "POST"
        });
        const data = await res.json();
        if (data.success) {
            showToast("All trading records wiped successfully.", "success");
        } else {
            showToast("Failed to wipe database: " + data.error, "error");
        }
    } catch (err) {
        console.error("Wipe DB error:", err);
        showToast("Failed to connect to backend API.", "error");
    }
    loadAllData();
}

// --- DELTA EXCHANGE API SYNC ---

async function triggerDeltaSync() {
    const buttons = [btnSyncNow, document.getElementById("btn-delta-sync-now")].filter(Boolean);
    const originalTextMap = new Map();
    
    buttons.forEach(btn => {
        btn.disabled = true;
        const textSpan = btn.querySelector("span");
        if (textSpan) {
            originalTextMap.set(btn, textSpan.textContent);
            textSpan.textContent = "Syncing...";
        }
        const icon = btn.querySelector("i") || btn.querySelector("svg");
        if (icon) {
            icon.classList.add("spin-animation");
        }
    });
    
    try {
        showToast("Connecting to Delta Exchange...", "info");
        
        const res = await fetch("/api/sync", {
            method: "POST"
        });
        const data = await res.json();
        
        if (data.success) {
            showToast(`Sync successful. Grouped fills into ${data.synced_count} trades (${data.imported_count} new imported).`, "success");
        } else {
            showToast("Sync failed: " + data.error, "error");
        }
    } catch (err) {
        console.error("Sync error:", err);
        showToast("Sync connection failed.", "error");
    } finally {
        buttons.forEach(btn => {
            btn.disabled = false;
            const textSpan = btn.querySelector("span");
            if (textSpan && originalTextMap.has(btn)) {
                textSpan.textContent = originalTextMap.get(btn);
            }
            const icon = btn.querySelector("i") || btn.querySelector("svg");
            if (icon) {
                icon.classList.remove("spin-animation");
            }
        });
        loadAllData();
    }
}

// --- DELTA EXCHANGE VIEW HANDLERS ---
function updateDeltaView() {
    const deltaPanel = document.getElementById("panel-delta");
    if (!deltaPanel || !deltaPanel.classList.contains("active")) return;

    const deltaTrades = trades.filter(t => t.external_ref_id !== null && t.external_ref_id !== undefined && t.external_ref_id !== "");
    
    // Top summary stats
    const total = deltaTrades.length;
    const wins = deltaTrades.filter(t => t.realized_pnl !== null && t.realized_pnl > 0);
    const net = deltaTrades.reduce((acc, t) => acc + (t.realized_pnl || 0), 0);
    const feesVal = deltaTrades.reduce((acc, t) => acc + (t.fees || 0), 0);
    const wr = total > 0 ? (wins.length / total) * 100 : 0;
    
    const deltaStatNetPnl = document.getElementById("delta-stat-net-pnl");
    const deltaStatFees = document.getElementById("delta-stat-fees");
    const deltaStatWinRate = document.getElementById("delta-stat-win-rate");
    const deltaStatWinRateBar = document.getElementById("delta-stat-win-rate-bar");
    const deltaStatTotalTrades = document.getElementById("delta-stat-total-trades");
    const deltaStatLastSync = document.getElementById("delta-stat-last-sync");

    if (deltaStatNetPnl) {
        deltaStatNetPnl.textContent = formatCurrency(net);
        deltaStatNetPnl.className = `metric-value ${net >= 0 ? "profit-text" : "loss-text"}`;
    }
    if (deltaStatFees) {
        deltaStatFees.textContent = `Fees: ${formatCurrency(feesVal)}`;
    }
    if (deltaStatWinRate) {
        deltaStatWinRate.textContent = `${wr.toFixed(1)}%`;
    }
    if (deltaStatWinRateBar) {
        deltaStatWinRateBar.style.width = `${wr}%`;
        deltaStatWinRateBar.style.backgroundColor = wr >= 50 ? "var(--color-profit)" : "var(--color-loss)";
    }
    if (deltaStatTotalTrades) {
        deltaStatTotalTrades.textContent = total;
    }
    if (deltaStatLastSync) {
        if (total > 0) {
            // Find latest exit_time or entry_time
            let latestTime = "";
            deltaTrades.forEach(t => {
                const tTime = t.exit_time || t.entry_time;
                if (tTime && tTime > latestTime) {
                    latestTime = tTime;
                }
            });
            deltaStatLastSync.textContent = latestTime ? `Last trade: ${formatDateString(latestTime)}` : "Last synced: N/A";
        } else {
            deltaStatLastSync.textContent = "Last synced: Never";
        }
    }

    // Render detailed table
    const tableBody = document.getElementById("delta-trades-table-body");
    const emptyState = document.getElementById("delta-trades-empty-state");
    
    if (tableBody) {
        tableBody.innerHTML = "";
        if (total === 0) {
            if (emptyState) emptyState.style.display = "flex";
        } else {
            if (emptyState) emptyState.style.display = "none";
            deltaTrades.forEach(trade => {
                const tr = document.createElement("tr");
                const dirClass = trade.direction.toUpperCase() === "LONG" ? "tag-long" : "tag-short";
                
                let pnlCell = '<span class="neutral-text">-</span>';
                if (trade.realized_pnl !== null) {
                    const isWin = trade.realized_pnl >= 0;
                    pnlCell = `<span class="pnl-text ${isWin ? "profit-text" : "loss-text"}">${isWin ? "+" : ""}${formatCurrency(trade.realized_pnl)}</span>`;
                }
                
                const duration = getHoldingDuration(trade.entry_time, trade.exit_time);
                
                tr.innerHTML = `
                    <td><strong>${trade.asset}</strong></td>
                    <td><span class="trade-tag ${dirClass}">${trade.direction}</span></td>
                    <td>${formatDateString(trade.entry_time)}</td>
                    <td>${trade.exit_time ? formatDateString(trade.exit_time) : "-"}</td>
                    <td><span class="neutral-text" style="font-weight: 500;">${duration}</span></td>
                    <td>${formatCurrencyRaw(trade.entry_price)}</td>
                    <td>${trade.exit_price ? formatCurrencyRaw(trade.exit_price) : "-"}</td>
                    <td>${trade.size}</td>
                    <td>${formatCurrency(trade.fees)}</td>
                    <td>${pnlCell}</td>
                `;
                tableBody.appendChild(tr);
            });
        }
    }

    // Render charts
    renderDeltaCharts(deltaTrades);
}

function getHoldingDuration(entryStr, exitStr) {
    if (!entryStr || !exitStr) return "-";
    try {
        const entry = new Date(entryStr.replace(" ", "T"));
        const exit = new Date(exitStr.replace(" ", "T"));
        const diffMs = exit - entry;
        if (diffMs <= 0 || isNaN(diffMs)) return "-";
        
        const diffMins = Math.floor(diffMs / 60000);
        const hrs = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        const days = Math.floor(hrs / 24);
        const remainingHrs = hrs % 24;
        
        if (days > 0) {
            return `${days}d ${remainingHrs}h`;
        }
        if (hrs > 0) {
            return `${hrs}h ${mins}m`;
        }
        return `${mins}m`;
    } catch {
        return "-";
    }
}

function renderDeltaCharts(deltaTrades) {
    // 1. Hourly P&L Chart
    if (charts.deltaHourly) charts.deltaHourly.destroy();
    
    const hourlyPnl = Array(24).fill(0);
    deltaTrades.forEach(t => {
        if (!t.entry_time || t.realized_pnl === null) return;
        try {
            const hour = new Date(t.entry_time.replace(" ", "T")).getHours();
            hourlyPnl[hour] += parseFloat(t.realized_pnl);
        } catch (e) {
            console.error("Hourly group error:", e);
        }
    });

    const hourlyLabels = Array.from({ length: 24 }, (_, i) => `${i.toString().padStart(2, '0')}:00`);
    const hourlyBackgroundColors = hourlyPnl.map(val => val >= 0 ? "rgba(16, 185, 129, 0.25)" : "rgba(244, 63, 94, 0.25)");
    const hourlyBorderColors = hourlyPnl.map(val => val >= 0 ? "#10b981" : "#f43f5e");
    
    const hourlyCanvas = document.getElementById("chart-delta-hourly");
    if (hourlyCanvas) {
        const ctx = hourlyCanvas.getContext("2d");
        charts.deltaHourly = new Chart(ctx, {
            type: "bar",
            data: {
                labels: hourlyLabels,
                datasets: [{
                    label: "Realized P&L",
                    data: hourlyPnl,
                    backgroundColor: hourlyBackgroundColors,
                    borderColor: hourlyBorderColors,
                    borderWidth: 1.5,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { 
                        grid: { display: false }, 
                        ticks: { color: "#9ca3af", font: { size: 10 } } 
                    },
                    y: { 
                        grid: { color: "rgba(255,255,255,0.03)" }, 
                        ticks: { color: "#9ca3af" } 
                    }
                }
            }
        });
    }

    // 2. Session P&L Chart
    if (charts.deltaSessions) charts.deltaSessions.destroy();

    const sessionLabels = ["Asian Session (00:00 - 08:00)", "London Session (08:00 - 16:00)", "New York Session (16:00 - 24:00)"];
    const sessionPnl = [0, 0, 0]; // Index 0: Asian (0-8), Index 1: London (8-16), Index 2: NY (16-24)

    deltaTrades.forEach(t => {
        if (!t.entry_time || t.realized_pnl === null) return;
        try {
            const hour = new Date(t.entry_time.replace(" ", "T")).getHours();
            if (hour >= 0 && hour < 8) {
                sessionPnl[0] += parseFloat(t.realized_pnl);
            } else if (hour >= 8 && hour < 16) {
                sessionPnl[1] += parseFloat(t.realized_pnl);
            } else {
                sessionPnl[2] += parseFloat(t.realized_pnl);
            }
        } catch (e) {
            console.error("Session group error:", e);
        }
    });

    const sessionBackgroundColors = sessionPnl.map(val => val >= 0 ? "rgba(16, 185, 129, 0.25)" : "rgba(244, 63, 94, 0.25)");
    const sessionBorderColors = sessionPnl.map(val => val >= 0 ? "#10b981" : "#f43f5e");

    const sessionCanvas = document.getElementById("chart-delta-sessions");
    if (sessionCanvas) {
        const ctx = sessionCanvas.getContext("2d");
        charts.deltaSessions = new Chart(ctx, {
            type: "bar",
            data: {
                labels: sessionLabels,
                datasets: [{
                    label: "Session Net P&L",
                    data: sessionPnl,
                    backgroundColor: sessionBackgroundColors,
                    borderColor: sessionBorderColors,
                    borderWidth: 1.5,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { 
                        grid: { display: false }, 
                        ticks: { color: "#9ca3af", font: { size: 10 } } 
                    },
                    y: { 
                        grid: { color: "rgba(255,255,255,0.03)" }, 
                        ticks: { color: "#9ca3af" } 
                    }
                }
            }
        });
    }
}

// --- STATS & AI COACH CALCULATORS ---

function calculateSummaryStats(tradeList) {
    const total = tradeList.length;
    const wins = tradeList.filter(t => t.realized_pnl !== null && t.realized_pnl > 0);
    const losses = tradeList.filter(t => t.realized_pnl !== null && t.realized_pnl <= 0);
    
    const wr = total > 0 ? (wins.length / total) * 100 : 0;
    const net = tradeList.reduce((acc, t) => acc + (t.realized_pnl || 0), 0);
    const feesVal = tradeList.reduce((acc, t) => acc + (t.fees || 0), 0);
    
    const grossW = wins.reduce((acc, t) => acc + (t.realized_pnl || 0), 0);
    const grossL = Math.abs(losses.reduce((acc, t) => acc + (t.realized_pnl || 0), 0));
    
    const pf = grossL > 0 ? grossW / grossL : (grossW > 0 ? grossW : 1.0);
    
    const avgW = wins.length > 0 ? grossW / wins.length : 0;
    const avgL = losses.length > 0 ? grossL / losses.length : 0;
    const rr = avgL > 0 ? avgW / avgL : 0;
    
    const wrDec = wr / 100;
    const evVal = (wrDec * avgW) - ((1 - wrDec) * avgL);
    
    // Mistakes Leaderboard
    const mistakes = getMistakesLeaderboard(tradeList);
    
    // Long vs Short Skew
    const longs = tradeList.filter(t => t.direction.toUpperCase() === "LONG");
    const shorts = tradeList.filter(t => t.direction.toUpperCase() === "SHORT");
    
    const longWins = longs.filter(t => t.realized_pnl > 0);
    const shortWins = shorts.filter(t => t.realized_pnl > 0);
    
    const longWr = longs.length > 0 ? (longWins.length / longs.length) * 100 : 0;
    const shortWr = shorts.length > 0 ? (shortWins.length / shorts.length) * 100 : 0;
    
    const longPnl = longs.reduce((acc, t) => acc + (t.realized_pnl || 0), 0);
    const shortPnl = shorts.reduce((acc, t) => acc + (t.realized_pnl || 0), 0);
    
    // Calendar grouping (Mon-Sun)
    const daysNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const dayPnl = {0: 0.0, 1: 0.0, 2: 0.0, 3: 0.0, 4: 0.0, 5: 0.0, 6: 0.0};
    tradeList.forEach(t => {
        if (!t.entry_time || t.realized_pnl === null) return;
        try {
            const dtStr = t.entry_time.replace(" ", "T");
            const dt = new Date(dtStr);
            const dayIdx = (dt.getDay() + 6) % 7; // Convert Sun (0) -> Sun (6), Mon (1) -> Mon (0)
            dayPnl[dayIdx] += parseFloat(t.realized_pnl);
        } catch (e) {
            console.error("Day parse error in stats:", e);
        }
    });
    
    const dayAnalysis = {};
    daysNames.forEach((name, i) => {
        dayAnalysis[name] = dayPnl[i];
    });
    
    // Actionable insights
    const insights = [];
    
    if (mistakes.length > 0 && mistakes[0].pnl < 0) {
        const leak = mistakes[0];
        const cost = Math.abs(leak.pnl);
        insights.push(
            `⚠️ Your largest behavioral leak is **'${leak.tag}'**, which cost you a net loss of **${formatCurrency(cost)}** across ${leak.count} trades. ` +
            `Eliminating this single mistake would increase your net P&L from **${formatCurrency(net)}** to **${formatCurrency(net + cost)}**.`
        );
    }
    
    if (longs.length > 0 && shorts.length > 0) {
        const diff = Math.abs(longWr - shortWr);
        if (diff > 15) {
            const betterDir = longPnl > shortPnl ? "LONG" : "SHORT";
            const worseDir = betterDir === "LONG" ? "SHORT" : "LONG";
            const betterWr = betterDir === "LONG" ? longWr : shortWr;
            const worseWr = betterDir === "LONG" ? shortWr : longWr;
            const betterPnl = betterDir === "LONG" ? longPnl : shortPnl;
            const worsePnl = betterDir === "LONG" ? shortPnl : longPnl;
            
            insights.push(
                `📈 **Directional Bias:** You exhibit significantly better performance on **${betterDir}** positions (Win Rate: ${betterWr.toFixed(1)}%, Net: ${formatCurrency(betterPnl)}) ` +
                `compared to **${worseDir}** positions (Win Rate: ${worseWr.toFixed(1)}%, Net: ${formatCurrency(worsePnl)}). ` +
                `Consider adjusting your risk sizing accordingly.`
            );
        }
    }
    
    if (rr < 1.0 && total >= 3) {
        insights.push(
            `⚖️ **Negative Risk-to-Reward:** Your average win size (**${formatCurrency(avgW)}**) is smaller than your average loss size (**${formatCurrency(avgL)}**), ` +
            `resulting in a Risk-Reward ratio of **${rr.toFixed(2)}**. Cut losses quicker at predetermined thresholds.`
        );
    } else if (rr >= 1.5) {
        insights.push(
            `✅ **Healthy Risk-Reward:** You have a solid Risk-to-Reward ratio of **${rr.toFixed(2)}** (Avg Win: ${formatCurrency(avgW)} vs Avg Loss: ${formatCurrency(avgL)}). Keep up the discipline!`
        );
    }
    
    // Find worst day
    let worstDay = 0;
    let worstDayVal = 0;
    for (let i = 0; i < 7; i++) {
        if (dayPnl[i] < worstDayVal) {
            worstDayVal = dayPnl[i];
            worstDay = i;
        }
    }
    if (worstDayVal < 0) {
        insights.push(
            `📅 **Calendar Leak:** **${daysNames[worstDay]}** is your most unprofitable day with a net loss of **${formatCurrency(Math.abs(worstDayVal))}**. ` +
            `Review trades taken on this day; you might be forcing setups during low-liquidity phases.`
        );
    }
    
    if (insights.length === 0) {
        insights.push("🌟 Good baseline performance! Continue logging more trades to reveal deeper behavioral patterns.");
    }
    
    return {
        total_trades: total,
        win_rate: wr,
        net_pnl: net,
        fees: feesVal,
        profit_factor: pf,
        avg_win: avgW,
        avg_loss: avgL,
        rr_ratio: rr,
        expected_value: evVal,
        mistakes: mistakes,
        long_win_rate: longWr,
        short_win_rate: shortWr,
        long_pnl: longPnl,
        short_pnl: shortPnl,
        day_analysis: dayAnalysis,
        insights: insights
    };
}

function getFilteredTradesBySource() {
    if (activeSource === "delta") {
        return trades.filter(t => t.external_ref_id !== null && t.external_ref_id !== undefined && t.external_ref_id !== "");
    } else if (activeSource === "manual") {
        return trades.filter(t => t.external_ref_id === null || t.external_ref_id === undefined || t.external_ref_id === "");
    }
    return trades;
}

// --- RENDER VIEWS HANDLERS ---

async function updateDashboardView() {
    try {
        const sourceTrades = getFilteredTradesBySource();
        const summary = calculateSummaryStats(sourceTrades);
        
        // Set metrics text
        statNetPnl.textContent = formatCurrency(summary.net_pnl);
        statNetPnl.className = `metric-value ${summary.net_pnl >= 0 ? "profit-text" : "loss-text"}`;
        statFees.textContent = `Fees: ${formatCurrency(summary.fees || 0)}`;
        
        statWinRate.textContent = `${summary.win_rate.toFixed(1)}%`;
        statWinRateBar.style.width = `${summary.win_rate}%`;
        statWinRateBar.style.backgroundColor = summary.win_rate >= 50 ? "var(--color-profit)" : "var(--color-loss)";
        
        statProfitFactor.textContent = summary.profit_factor.toFixed(2);
        statTotalTrades.textContent = summary.total_trades;
        statEv.textContent = `Expected Value: ${formatCurrency(summary.expected_value)}`;
        
        // Long vs Short Skew panel
        skewLongWr.textContent = `${summary.long_win_rate.toFixed(0)}%`;
        skewLongWrBar.style.width = `${summary.long_win_rate}%`;
        skewLongPnl.textContent = formatCurrency(summary.long_pnl);
        skewLongPnl.className = summary.long_pnl >= 0 ? "profit-text" : "loss-text";
        
        skewShortWr.textContent = `${summary.short_win_rate.toFixed(0)}%`;
        skewShortWrBar.style.width = `${summary.short_win_rate}%`;
        skewShortPnl.textContent = formatCurrency(summary.short_pnl);
        skewShortPnl.className = summary.short_pnl >= 0 ? "profit-text" : "loss-text";
        
        // Draw Charts
        renderEquityChart(sourceTrades);
        renderDailyChart(summary.day_analysis);
        renderMistakesChart(summary.mistakes);
        
    } catch (err) {
        console.error("Dashboard render error:", err);
    }
}

function filterAndRenderJournal() {
    const q = filterSearch.value.toUpperCase().trim();
    const dir = filterDirection.value;
    const outcome = filterOutcome.value;
    const mistakesFilter = filterMistakesInput.value;
    
    const sourceTrades = getFilteredTradesBySource();
    
    const filtered = sourceTrades.filter(t => {
        if (q && !t.asset.includes(q)) return false;
        if (dir && t.direction !== dir) return false;
        
        if (outcome) {
            const isWin = t.realized_pnl > 0;
            if (outcome === "WIN" && !isWin) return false;
            if (outcome === "LOSS" && isWin) return false;
        }
        
        if (mistakesFilter) {
            const hasMistakes = t.mistakes && t.mistakes.trim().length > 0;
            if (mistakesFilter === "clean" && hasMistakes) return false;
            if (mistakesFilter === "any" && !hasMistakes) return false;
        }
        
        return true;
    });
    
    renderJournalTable(filtered);
}

function renderJournalTable(dataList) {
    journalTableBody.innerHTML = "";
    
    if (dataList.length === 0) {
        journalEmptyState.style.display = "flex";
        return;
    }
    journalEmptyState.style.display = "none";
    
    dataList.forEach(trade => {
        const tr = document.createElement("tr");
        const dirClass = trade.direction.toUpperCase() === "LONG" ? "tag-long" : "tag-short";
        
        let pnlCell = '<span class="neutral-text">-</span>';
        if (trade.realized_pnl !== null) {
            const isWin = trade.realized_pnl >= 0;
            pnlCell = `<span class="pnl-text ${isWin ? "profit-text" : "loss-text"}">${isWin ? "+" : ""}${formatCurrency(trade.realized_pnl)}</span>`;
        }
        
        let mistakeBadges = "";
        if (trade.mistakes) {
            const tags = trade.mistakes.split(",");
            tags.forEach(tag => {
                const cleanTag = tag.trim();
                if (cleanTag) {
                    const isSuccessTag = cleanTag === "Proper Execution";
                    const tagClass = isSuccessTag ? "trade-tag tag-long" : "trade-tag tag-mistake";
                    mistakeBadges += `<span class="${tagClass}">${cleanTag}</span> `;
                }
            });
        }
        
        tr.innerHTML = `
            <td><strong>${trade.asset}</strong></td>
            <td><span class="trade-tag ${dirClass}">${trade.direction}</span></td>
            <td>${formatDateString(trade.entry_time)}</td>
            <td>${formatCurrencyRaw(trade.entry_price)}</td>
            <td>${trade.exit_price ? formatCurrencyRaw(trade.exit_price) : "-"}</td>
            <td>${trade.size}</td>
            <td>${pnlCell}</td>
            <td>${formatCurrency(trade.fees)}</td>
            <td><div class="mistake-wrap">${mistakeBadges}</div></td>
            <td>
                <div class="btn-actions">
                    <button class="btn-icon-only btn-edit" title="Edit Trade"><i data-lucide="edit-3"></i></button>
                    <button class="btn-icon-only btn-delete" title="Delete Trade"><i data-lucide="trash-2"></i></button>
                </div>
            </td>
        `;
        
        tr.querySelector(".btn-edit").addEventListener("click", () => openTradeModal(trade));
        tr.querySelector(".btn-delete").addEventListener("click", () => deleteTrade(trade.id));
        
        journalTableBody.appendChild(tr);
    });
    
    lucide.createIcons();
}

function populateCoachPeriodSelector() {
    const sourceTrades = getFilteredTradesBySource();
    const periods = new Set();
    sourceTrades.forEach(t => {
        if (t.entry_time) {
            const yyyymm = t.entry_time.slice(0, 7);
            periods.add(yyyymm);
        }
    });
    
    const sortedPeriods = Array.from(periods).sort((a, b) => b.localeCompare(a));
    const prevSelect = coachMonthSelect.value;
    
    coachMonthSelect.innerHTML = '<option value="all">All-Time Performance</option>';
    sortedPeriods.forEach(p => {
        const dateObj = new Date(p + "-02");
        const label = dateObj.toLocaleDateString("en-US", { month: "long", year: "numeric" });
        coachMonthSelect.innerHTML += `<option value="${p}">${label}</option>`;
    });
    
    if (prevSelect && coachMonthSelect.querySelector(`option[value="${prevSelect}"]`)) {
        coachMonthSelect.value = prevSelect;
    }
}

async function updateCoachView(period = "all") {
    try {
        const sourceTrades = getFilteredTradesBySource();
        let periodTrades = sourceTrades;
        
        if (period !== "all") {
            periodTrades = sourceTrades.filter(t => t.entry_time && t.entry_time.startsWith(period));
        }
        
        const summary = calculateSummaryStats(periodTrades);
        
        cstatPnl.textContent = formatCurrency(summary.net_pnl);
        cstatPnl.className = `pstat-value ${summary.net_pnl >= 0 ? "profit-text" : "loss-text"}`;
        cstatWinrate.textContent = `${summary.win_rate.toFixed(1)}%`;
        cstatTrades.textContent = summary.total_trades;
        cstatRatio.textContent = `+${formatCurrencyRaw(summary.avg_win)} / -${formatCurrencyRaw(summary.avg_loss)}`;
        
        // Populate Insights List
        aiInsightsContainer.innerHTML = "";
        summary.insights.forEach(insight => {
            const div = document.createElement("div");
            div.className = "insight-bubble";
            div.innerHTML = parseMarkdownBold(insight);
            aiInsightsContainer.appendChild(div);
        });
        
        // Populate Period Mistakes List
        coachMistakesTableBody.innerHTML = "";
        
        if (summary.mistakes.length === 0) {
            coachMistakesTableBody.innerHTML = '<tr><td colspan="3" class="neutral-text" style="text-align: center; padding: 20px;">No mistake tags logged during this period. Well done!</td></tr>';
            return;
        }
        
        summary.mistakes.forEach(item => {
            const tr = document.createElement("tr");
            const isProfit = item.pnl >= 0;
            const impactClass = isProfit ? "profit-text" : "loss-text";
            
            tr.innerHTML = `
                <td><span class="trade-tag tag-mistake">${item.tag}</span></td>
                <td><strong>${item.count}</strong> trades</td>
                <td class="pnl-text ${impactClass}">${isProfit ? "+" : ""}${formatCurrency(item.pnl)}</td>
            `;
            coachMistakesTableBody.appendChild(tr);
        });
        
    } catch (err) {
        console.error("Coach render error:", err);
    }
}

function getMistakesLeaderboard(tradeList) {
    const map = {};
    tradeList.forEach(t => {
        if (!t.mistakes) return;
        const tags = t.mistakes.split(",");
        tags.forEach(tag => {
            const clean = tag.trim();
            if (!clean) return;
            if (!map[clean]) map[clean] = { count: 0, pnl: 0 };
            map[clean].count++;
            if (t.realized_pnl !== null) {
                map[clean].pnl += t.realized_pnl;
            }
        });
    });
    
    return Object.keys(map).map(k => ({
        tag: k,
        count: map[k].count,
        pnl: map[k].pnl
    })).sort((a, b) => a.pnl - b.pnl);
}

// --- CHART RENDERING (CHART.JS) ---

function renderEquityChart(tradeList) {
    if (charts.equity) charts.equity.destroy();
    
    const chronologicalTrades = [...tradeList]
        .filter(t => t.realized_pnl !== null && t.entry_time)
        .sort((a, b) => a.entry_time.localeCompare(b.entry_time));
        
    const labels = ["Start"];
    const pnlData = [0];
    let runningPnl = 0;
    
    chronologicalTrades.forEach((t) => {
        runningPnl += t.realized_pnl;
        labels.push(formatDateStringShort(t.entry_time));
        pnlData.push(runningPnl);
    });
    
    const ctx = document.getElementById("chart-equity").getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, "rgba(139, 92, 246, 0.25)");
    gradient.addColorStop(1, "rgba(59, 130, 246, 0.00)");

    charts.equity = new Chart(ctx, {
        type: "line",
        data: {
            labels: labels,
            datasets: [{
                label: "Cumulative P&L",
                data: pnlData,
                borderColor: runningPnl >= 0 ? "#10b981" : "#f43f5e",
                borderWidth: 3,
                pointBackgroundColor: runningPnl >= 0 ? "#10b981" : "#f43f5e",
                pointBorderColor: "#fff",
                pointHoverRadius: 6,
                fill: true,
                backgroundColor: gradient,
                tension: 0.2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#9ca3af", font: { size: 11 } }
                },
                y: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#9ca3af", font: { size: 11 } }
                }
            }
        }
    });
}

function renderDailyChart(dayDataMap) {
    if (charts.daily) charts.daily.destroy();
    
    const labels = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const values = labels.map(day => dayDataMap ? (dayDataMap[day] || 0) : 0);
    const backgroundColors = values.map(val => val >= 0 ? "rgba(16, 185, 129, 0.25)" : "rgba(244, 63, 94, 0.25)");
    const borderColors = values.map(val => val >= 0 ? "#10b981" : "#f43f5e");
    
    const ctx = document.getElementById("chart-daily").getContext("2d");
    
    charts.daily = new Chart(ctx, {
        type: "bar",
        data: {
            labels: labels.map(d => d.slice(0, 3)),
            datasets: [{
                data: values,
                backgroundColor: backgroundColors,
                borderColor: borderColors,
                borderWidth: 1.5,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { color: "#9ca3af" } },
                y: { grid: { color: "rgba(255,255,255,0.03)" }, ticks: { color: "#9ca3af" } }
            }
        }
    });
}

function renderMistakesChart(mistakesList) {
    if (charts.mistakes) charts.mistakes.destroy();
    
    const sortedLeaks = (mistakesList || [])
        .filter(item => item.pnl < 0)
        .sort((a, b) => a.pnl - b.pnl)
        .slice(0, 5);
        
    const labels = sortedLeaks.map(item => item.tag);
    const values = sortedLeaks.map(item => Math.abs(item.pnl));
    const ctx = document.getElementById("chart-mistakes").getContext("2d");
    
    if (values.length === 0) {
        charts.mistakes = new Chart(ctx, {
            type: "doughnut",
            data: {
                labels: ["No Mistakes"],
                datasets: [{
                    data: [1],
                    backgroundColor: ["rgba(255,255,255,0.03)"],
                    borderColor: ["rgba(255,255,255,0.05)"]
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
            }
        });
        return;
    }
    
    const palette = [
        "rgba(244, 63, 94, 0.85)",   
        "rgba(245, 158, 11, 0.85)",  
        "rgba(139, 92, 246, 0.85)",  
        "rgba(59, 130, 246, 0.85)",   
        "rgba(107, 114, 128, 0.85)"  
    ];

    charts.mistakes = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: labels,
            datasets: [{
                data: values,
                backgroundColor: palette.slice(0, values.length),
                borderColor: "#131924",
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    position: "right",
                    labels: { color: "#9ca3af", font: { size: 10 } }
                }
            },
            cutout: "70%"
        }
    });
}

// --- CSV PARSING ---

function handleCsvFileSelect(e) {
    if (e.target.files.length) {
        parseCsvFile(e.target.files[0]);
    }
}

async function parseCsvFile(file) {
    const reader = new FileReader();
    reader.onload = async function (e) {
        const text = e.target.result;
        try {
            const rows = csvToArray(text);
            if (rows.length < 2) {
                showToast("CSV file is empty or invalid.", "error");
                return;
            }
            
            const headers = rows[0].map(h => h.toLowerCase().trim().replace(/[^a-z0-9]/g, ""));
            
            // Check if this is a Delta Exchange Fills CSV
            const isDeltaFillsCsv = headers.includes("contract") && headers.includes("fillid") && headers.includes("execprice");
            
            if (isDeltaFillsCsv) {
                const fills = [];
                for (let i = 1; i < rows.length; i++) {
                    const row = rows[i];
                    if (row.length < 2 || !row[0]) continue;
                    
                    const fill = {};
                    row.forEach((val, idx) => {
                        const header = headers[idx];
                        if (!header) return;
                        
                        if (header === "contract") fill.symbol = val.toUpperCase().trim();
                        else if (header === "execprice") fill.price = parseFloat(val);
                        else if (header === "filledqty") fill.size = parseFloat(val);
                        else if (header === "fillid") fill.id = val.trim();
                        else if (header === "side") fill.side = val.toUpperCase().trim();
                        else if (header === "feespaid") fill.fee = parseFloat(val) || 0.0;
                        else if (header === "time") {
                            let cleanTime = val.trim();
                            if (cleanTime.includes("+")) cleanTime = cleanTime.split("+")[0];
                            if (cleanTime.includes(".")) cleanTime = cleanTime.split(".")[0];
                            fill.time = cleanTime.trim();
                        }
                    });
                    
                    if (fill.symbol && !isNaN(fill.price) && !isNaN(fill.size) && fill.id && fill.side && fill.time) {
                        fills.push(fill);
                    }
                }
                
                const parsedTrades = matchFillsToTrades(fills);
                if (parsedTrades.length === 0) {
                    showToast("No completed trades could be matched from the fills CSV.", "warning");
                    return;
                }
                
                // Send parsed trades to server import
                const res = await fetch("/api/db/import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ trades: parsedTrades })
                });
                const data = await res.json();
                
                if (data.success) {
                    showToast(`Successfully imported ${data.imported} new trades from Delta Fills CSV.`, "success");
                } else {
                    showToast("Failed to import Delta CSV: " + data.error, "error");
                }
                loadAllData();
                return;
            }
            
            const parsedTrades = [];
            
            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                if (row.length < 2 || !row[0]) continue;
                
                const trade = {
                    id: 'ct_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
                    external_ref_id: null
                };
                
                row.forEach((val, idx) => {
                    const header = headers[idx];
                    if (!header) return;
                    
                    if (header === "asset" || header === "symbol") trade.asset = val.toUpperCase().trim();
                    else if (header === "direction" || header === "type" || header === "side") {
                        const cleanDir = val.toUpperCase().trim();
                        trade.direction = (cleanDir.startsWith("S") || cleanDir.includes("SHORT")) ? "SHORT" : "LONG";
                    }
                    else if (header === "entrytime" || header === "date") trade.entry_time = val.trim();
                    else if (header === "exittime") trade.exit_time = val ? val.trim() : null;
                    else if (header === "entryprice") trade.entry_price = parseFloat(val);
                    else if (header === "exitprice") trade.exit_price = val ? parseFloat(val) : null;
                    else if (header === "size" || header === "qty" || header === "quantity") trade.size = parseFloat(val);
                    else if (header === "realizedpnl" || header === "pnl") trade.realized_pnl = val ? parseFloat(val) : null;
                    else if (header === "fees") trade.fees = val ? parseFloat(val) : 0.0;
                    else if (header === "mistakes" || header === "tags") trade.mistakes = val.trim();
                    else if (header === "notes" || header === "comment") trade.notes = val.trim();
                });
                
                // Enforce required fields
                if (trade.asset && trade.direction && trade.entry_time && !isNaN(trade.entry_price) && !isNaN(trade.size)) {
                    parsedTrades.push(trade);
                }
            }
            
            if (parsedTrades.length === 0) {
                showToast("No valid trades parsed from CSV.", "warning");
                return;
            }
            
            // Send parsed trades to server import
            const res = await fetch("/api/db/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ trades: parsedTrades })
            });
            const data = await res.json();
            
            if (data.success) {
                showToast(`Successfully imported ${data.imported} new trades from CSV.`, "success");
            } else {
                showToast("Failed to import CSV: " + data.error, "error");
            }
            loadAllData();
            
        } catch (err) {
            showToast("Failed to parse CSV file structure.", "error");
            console.error(err);
        }
    };
    reader.readAsText(file);
}

function csvToArray(text) {
    let p = '', row = [''], ret = [row], i = 0, r = 0, s = !0, l;
    for (l of text) {
        if ('"' === l) {
            if (s && l === p) row[i] += l;
            s = !s;
        } else if (',' === l && s) {
            l = row[++i] = '';
        } else if ('\n' === l && s) {
            if ('\r' === p) row[i] = row[i].slice(0, -1);
            row = ret[++r] = [l = ''];
            i = 0;
        } else {
            row[i] += l;
        }
        p = l;
    }
    return ret.filter(row => row.some(cell => cell !== ''));
}

function setupTemplateDownload() {
    const csvContent = "Asset,Direction,Entry Time,Exit Time,Entry Price,Exit Price,Size,Realized PnL,Fees,Mistakes,Notes\n" +
                       "BTCUSDT,LONG,2026-06-10 14:30:00,2026-06-10 16:15:00,67500,68300,0.5,400,2.5,Proper Execution,Clean breakout entry\n" +
                       "ETHUSDT,SHORT,2026-06-11 08:20:00,2026-06-11 11:00:00,3500,3550,2.0,-100,1.2,FOMO,Revenge shorting\n";
                       
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    btnDownloadTemplate.setAttribute("href", url);
    btnDownloadTemplate.setAttribute("download", "TradingJournal_Template.csv");
}

// --- UTILITIES & TOASTS ---

function showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    
    let icon = "info";
    if (type === "success") icon = "check-circle-2";
    if (type === "error") icon = "alert-triangle";
    if (type === "warning") icon = "alert-circle";
    
    toast.innerHTML = `
        <i data-lucide="${icon}"></i>
        <span class="toast-message">${message}</span>
    `;
    container.appendChild(toast);
    lucide.createIcons();
    
    setTimeout(() => {
        toast.classList.add("toast-out");
        toast.addEventListener("animationend", () => toast.remove());
    }, 4000);
}

function formatCurrency(val) {
    if (val === null || val === undefined) return "₹0.00";
    const num = parseFloat(val);
    const sign = num < 0 ? "-" : "";
    return `${sign}₹${Math.abs(num).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Full decimal scale support for crypto
function formatCurrencyRaw(val) {
    if (val === null || val === undefined) return "0.00";
    const num = parseFloat(val);
    return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 }).replace(/(\.[0-9]*[1-9])0+$/g, "$1");
}

function formatDateString(str) {
    if (!str) return "-";
    try {
        const dt = new Date(str.replace(" ", "T"));
        return dt.toLocaleString("en-US", { 
            month: "short", 
            day: "numeric", 
            hour: "2-digit", 
            minute: "2-digit", 
            hour12: true 
        });
    } catch {
        return str;
    }
}

function formatDateStringShort(str) {
    if (!str) return "";
    try {
        const dt = new Date(str.replace(" ", "T"));
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    } catch {
        return str;
    }
}

function parseMarkdownBold(text) {
    return text.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
}

function matchFillsToTrades(fills) {
    if (!fills || fills.length === 0) return [];
    
    // Group fills by symbol
    const fillsBySymbol = {};
    fills.forEach(fill => {
        const sym = fill.symbol;
        if (!sym) return;
        if (!fillsBySymbol[sym]) {
            fillsBySymbol[sym] = [];
        }
        fillsBySymbol[sym].push(fill);
    });
    
    const completedTrades = [];
    
    for (const sym in fillsBySymbol) {
        const symFills = fillsBySymbol[sym];
        // Sort chronologically by time string
        symFills.sort((a, b) => a.time.localeCompare(b.time));
        
        const positionQueue = [];
        let currentDirection = null; // "LONG" or "SHORT"
        
        symFills.forEach(fill => {
            const side = fill.side.toUpperCase(); // "BUY" or "SELL"
            const price = parseFloat(fill.price || 0);
            const size = parseFloat(fill.size || 0);
            const fee = parseFloat(fill.fee || 0);
            const fillId = fill.id;
            const fillTime = fill.time;
            const fillDir = (side === "BUY" || side === "LONG") ? "LONG" : "SHORT";
            
            if (positionQueue.length === 0) {
                positionQueue.push({
                    price: price,
                    size: size,
                    original_size: size,
                    fee: fee,
                    time: fillTime,
                    id: fillId
                });
                currentDirection = fillDir;
                return;
            }
            
            if (fillDir === currentDirection) {
                // Scale in
                positionQueue.push({
                    price: price,
                    size: size,
                    original_size: size,
                    fee: fee,
                    time: fillTime,
                    id: fillId
                });
            } else {
                // Close / scale out
                let remainingCloseSize = size;
                const closeSizeForFees = size;
                
                while (positionQueue.length > 0 && remainingCloseSize > 0) {
                    const openFill = positionQueue[0];
                    const openSize = openFill.size;
                    let matchedSize = 0.0;
                    
                    if (openSize <= remainingCloseSize) {
                        matchedSize = openSize;
                        positionQueue.shift();
                        remainingCloseSize -= matchedSize;
                    } else {
                        matchedSize = remainingCloseSize;
                        openFill.size -= matchedSize;
                        remainingCloseSize = 0;
                    }
                    
                    // PnL Calculation
                    const entryPrice = openFill.price;
                    const exitPrice = price;
                    let pnl = 0.0;
                    
                    if (currentDirection === "LONG") {
                        pnl = (exitPrice - entryPrice) * matchedSize;
                    } else {
                        pnl = (entryPrice - exitPrice) * matchedSize;
                    }
                    
                    // Proportional fees distribution
                    const propOpenFee = openFill.original_size > 0 ? openFill.fee * (matchedSize / openFill.original_size) : 0.0;
                    const propCloseFee = closeSizeForFees > 0 ? fee * (matchedSize / closeSizeForFees) : 0.0;
                    const totalFees = propOpenFee + propCloseFee;
                    const netPnl = pnl - totalFees;
                    
                    const refId = `delta_${openFill.id}_${fillId}_${matchedSize}`;
                    const randSuffix = Math.random().toString(36).substr(2, 5);
                    const tradeId = `dt_${Date.now()}_${randSuffix}`;
                    
                    completedTrades.push({
                        id: tradeId,
                        asset: sym,
                        direction: currentDirection,
                        entry_time: openFill.time,
                        exit_time: fillTime,
                        entry_price: entryPrice,
                        exit_price: exitPrice,
                        size: matchedSize,
                        realized_pnl: netPnl,
                        fees: totalFees,
                        mistakes: "",
                        notes: `Imported via Delta Fills CSV (Fills: ${openFill.id} -> ${fillId})`,
                        external_ref_id: refId
                    });
                }
                
                if (remainingCloseSize > 0) {
                    positionQueue.push({
                        price: price,
                        size: remainingCloseSize,
                        original_size: remainingCloseSize,
                        fee: closeSizeForFees > 0 ? fee * (remainingCloseSize / closeSizeForFees) : 0.0,
                        time: fillTime,
                        id: fillId
                    });
                    currentDirection = fillDir;
                }
            }
        });
    }
    
    return completedTrades;
}

