const REFRESH_SECONDS = 15;
let countdown = REFRESH_SECONDS;
const charts = {};

function fmtBytesMB(bytes) {
  if (bytes == null || Number.isNaN(bytes)) return "—";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function fmtUptime(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return "—";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0 ? `${h}h ${m}m ${rem}s` : `${m}m ${rem}s`;
}

function fmtMs(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return "—";
  return (seconds * 1000).toFixed(1) + " ms";
}

function fmtNum(val, digits = 0) {
  if (val == null || Number.isNaN(val)) return "—";
  return Number(val).toFixed(digits);
}

function setBadge(el, text, cls) {
  el.textContent = text;
  el.className = `status-badge ${cls}`;
}

function createLineChart(canvasId, datasets) {
  const ctx = document.getElementById(canvasId).getContext("2d");
  charts[canvasId] = new Chart(ctx, {
    type: "line",
    data: { labels: [], datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { color: "#94a3b8", boxWidth: 12 } } },
      scales: {
        x: { ticks: { color: "#64748b", maxTicksLimit: 6 }, grid: { color: "rgba(148,163,184,0.08)" } },
        y: { beginAtZero: true, ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.08)" } }
      }
    }
  });
}

function initCharts() {
  createLineChart("jvmMemoryChart", [
    { label: "Heap Used (MB)", borderColor: "#00e5ff", backgroundColor: "rgba(0,229,255,0.12)", fill: true, data: [], tension: 0.3, pointRadius: 0 },
    { label: "Non-Heap Used (MB)", borderColor: "#8b5cf6", backgroundColor: "rgba(139,92,246,0.1)", fill: true, data: [], tension: 0.3, pointRadius: 0 }
  ]);
  createLineChart("cpuChart", [
    { label: "Process CPU (%)", borderColor: "#00e5ff", data: [], tension: 0.3, pointRadius: 0 },
    { label: "System CPU (%)", borderColor: "#f59e0b", data: [], tension: 0.3, pointRadius: 0 }
  ]);
  createLineChart("hikariChart", [
    { label: "Active", borderColor: "#00e5ff", data: [], tension: 0.25, pointRadius: 0 },
    { label: "Idle", borderColor: "#22c55e", data: [], tension: 0.25, pointRadius: 0 }
  ]);
  createLineChart("apiChart", [
    { label: "Requests/sec", borderColor: "#00e5ff", data: [], tension: 0.3, pointRadius: 0 },
    { label: "p95 Latency (ms)", borderColor: "#8b5cf6", data: [], tension: 0.3, pointRadius: 0 }
  ]);
}

async function fetchRange(metric) {
  const res = await fetch(`/api/monitor/range?metric=${encodeURIComponent(metric)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.values || [];
}

function toChartLabels(values) {
  return values.map(([ts]) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
}

async function updateCharts() {
  try {
    const [heap, nonheap, cpuP, cpuS, hActive, hIdle, rps, latP95] = await Promise.all([
      fetchRange("heap_used"),
      fetchRange("nonheap_used"),
      fetchRange("cpu_process"),
      fetchRange("cpu_system"),
      fetchRange("hikari_active"),
      fetchRange("hikari_idle"),
      fetchRange("rps"),
      fetchRange("latency_p95")
    ]);

    if (heap.length) {
      charts.jvmMemoryChart.data.labels = toChartLabels(heap);
      charts.jvmMemoryChart.data.datasets[0].data = heap.map(([, v]) => +(Number(v) / (1024 * 1024)).toFixed(2));
      charts.jvmMemoryChart.data.datasets[1].data = nonheap.map(([, v]) => +(Number(v) / (1024 * 1024)).toFixed(2));
      charts.jvmMemoryChart.update();
    }
    if (cpuP.length) {
      charts.cpuChart.data.labels = toChartLabels(cpuP);
      charts.cpuChart.data.datasets[0].data = cpuP.map(([, v]) => +Number(v).toFixed(2));
      charts.cpuChart.data.datasets[1].data = cpuS.map(([, v]) => +Number(v).toFixed(2));
      charts.cpuChart.update();
    }
    if (hActive.length) {
      charts.hikariChart.data.labels = toChartLabels(hActive);
      charts.hikariChart.data.datasets[0].data = hActive.map(([, v]) => Number(v));
      charts.hikariChart.data.datasets[1].data = hIdle.map(([, v]) => Number(v));
      charts.hikariChart.update();
    }
    if (rps.length) {
      charts.apiChart.data.labels = toChartLabels(rps);
      charts.apiChart.data.datasets[0].data = rps.map(([, v]) => +Number(v).toFixed(3));
      charts.apiChart.data.datasets[1].data = latP95.map(([, v]) => Number.isNaN(Number(v)) ? 0 : +(Number(v) * 1000).toFixed(2));
      charts.apiChart.update();
    }
  } catch (err) {
    console.warn("Chart update failed:", err);
  }
}

function renderOverview(data) {
  const atm = data.atmHealth || {};
  const prom = data.prometheus || {};
  const jenkins = data.jenkins || {};

  const appUp = atm.status === "UP";
  setBadge(document.getElementById("overallBadge"), appUp ? "SYSTEM UP" : "DEGRADED / DOWN", appUp ? "up" : "down");

  document.getElementById("ovAppStatus").textContent = atm.status || "DOWN";
  document.getElementById("ovAppStatus").style.color = appUp ? "#86efac" : "#fca5a5";
  document.getElementById("ovUptime").textContent = `Uptime: ${fmtUptime(prom.uptimeSeconds)}`;

  document.getElementById("ovDbStatus").textContent = atm.dbStatus || "UNKNOWN";
  document.getElementById("ovDbStatus").style.color = atm.dbStatus === "UP" ? "#86efac" : "#fca5a5";
  document.getElementById("ovPoolSub").textContent = `Hikari Active: ${fmtNum(prom.hikariActive)} / Max ${fmtNum(prom.hikariMax)}`;

  document.getElementById("ovPromStatus").textContent = prom.reachable ? (prom.scrapeTargetHealth || "UP").toUpperCase() : "DOWN";
  document.getElementById("ovPromSub").textContent = prom.lastScrape ? `Scraped: ${new Date(prom.lastScrape).toLocaleTimeString()}` : (prom.error || "Not scraped yet");

  document.getElementById("ovCpu").textContent = prom.cpuProcessPct != null ? `${fmtNum(prom.cpuProcessPct, 2)}%` : "—";
  document.getElementById("ovSysCpu").textContent = `System CPU: ${prom.cpuSystemPct != null ? fmtNum(prom.cpuSystemPct, 1) + "%" : "—"}`;

  document.getElementById("ovHeap").textContent = fmtBytesMB(prom.heapUsedBytes);
  document.getElementById("ovHeapMax").textContent = `Max Heap: ${fmtBytesMB(prom.heapMaxBytes)}`;

  document.getElementById("ovRequests").textContent = fmtNum(prom.httpTotal);
  document.getElementById("ovErrors").textContent = `4xx: ${fmtNum(prom.http4xx || 0)} | 5xx: ${fmtNum(prom.http5xx || 0)}`;

  document.getElementById("ovLatency").textContent = `${fmtMs(prom.avgResponseSeconds)} / ${fmtMs(prom.p95ResponseSeconds)}`;
  document.getElementById("ovRps").textContent = `RPS: ${fmtNum(prom.rps, 2)} req/s`;

  document.getElementById("ovJenkins").textContent = jenkins.status === "CONNECTED" ? (jenkins.latestBuildResult || "IDLE") : (jenkins.status || "UNAVAILABLE");
  document.getElementById("ovJenkinsSub").textContent = jenkins.latestBuildNumber ? `Build #${jenkins.latestBuildNumber}` : "Proxy status";
}

function renderHealth(atm) {
  const badge = document.getElementById("healthBadge");
  setBadge(badge, atm.status || "DOWN", atm.status === "UP" ? "up" : "down");

  const items = [
    ["Application", atm.status || "DOWN"],
    ["Database (MySQL)", atm.dbStatus || "UNKNOWN"],
    ["Disk Space", atm.diskStatus || "UNKNOWN"],
    ["Liveness Probe", atm.liveness || "UNKNOWN"],
    ["Readiness Probe", atm.readiness || "UNKNOWN"]
  ];
  document.getElementById("healthComponents").innerHTML = items.map(([label, st]) => {
    const cls = st === "UP" ? "up" : (st === "DOWN" ? "down" : "pending");
    return `<div class="glass-card"><div class="kpi-label">${label}</div><div style="margin-top:8px"><span class="status-badge ${cls}">${st}</span></div></div>`;
  }).join("");
}

function renderJvmStats(prom) {
  document.getElementById("jvmThreadBadge").textContent = `Live Threads: ${fmtNum(prom.threadsLive)} (Daemon: ${fmtNum(prom.threadsDaemon)})`;
  const cards = [
    ["Heap Used", fmtBytesMB(prom.heapUsedBytes)],
    ["Non-Heap Used", fmtBytesMB(prom.nonHeapUsedBytes)],
    ["Max Heap", fmtBytesMB(prom.heapMaxBytes)],
    ["GC Pause Count", fmtNum(prom.gcCount)],
    ["GC Total Duration", fmtMs(prom.gcDurationSeconds)],
    ["Live Threads", fmtNum(prom.threadsLive)]
  ];
  document.getElementById("jvmStatsRow").innerHTML = cards.map(([k, v]) =>
    `<div class="glass-card"><div class="kpi-label">${k}</div><div class="kpi-value mono" style="font-size:1.15rem">${v}</div></div>`
  ).join("");
}

function renderDatabase(atm, prom) {
  const badge = document.getElementById("dbBadge");
  setBadge(badge, atm.dbStatus || "UNKNOWN", atm.dbStatus === "UP" ? "up" : "down");
  const utilPct = (prom.hikariActive != null && prom.hikariMax) ? ((prom.hikariActive / prom.hikariMax) * 100).toFixed(1) + "%" : "—";
  const rows = [
    ["MySQL Availability (Actuator)", atm.dbStatus || "UNKNOWN"],
    ["Active Connections", fmtNum(prom.hikariActive)],
    ["Idle Connections", fmtNum(prom.hikariIdle)],
    ["Max Pool Size", fmtNum(prom.hikariMax)],
    ["Pool Utilization", utilPct],
    ["Pending Threads", fmtNum(prom.hikariPending)],
    ["Avg Acquire Time", fmtMs(prom.hikariAcquireSeconds)],
    ["Connection Timeouts", fmtNum(prom.hikariTimeouts || 0)]
  ];
  document.getElementById("dbDetailsCard").innerHTML = `<h3>HikariCP Pool Metrics (Host MySQL :3306)</h3>` +
    rows.map(([k, v]) => `<div class="kv-row"><span>${k}</span><span class="kv-val mono">${v}</span></div>`).join("");
}

function renderApiTable(prom) {
  document.getElementById("apiLatencyBadge").textContent = `Avg: ${fmtMs(prom.avgResponseSeconds)} | p95: ${fmtMs(prom.p95ResponseSeconds)}`;
  const tbody = document.getElementById("endpointsTableBody");
  const list = prom.endpoints || [];
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="muted">No endpoint metrics scraped yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map(ep =>
    `<tr><td class="mono">${ep.method}</td><td class="mono">${ep.uri}</td><td class="mono">${ep.status}</td><td class="mono">${ep.count}</td></tr>`
  ).join("");
}

function renderIntegrations(data) {
  const j = data.jenkins || {};
  const jBadge = document.getElementById("jenkinsBadge");
  if (j.status === "CONNECTED") {
    setBadge(jBadge, j.latestBuildResult || "CONNECTED", j.latestBuildResult === "FAILURE" ? "down" : "up");
    document.getElementById("jenkinsContent").innerHTML = `
      <div class="kv-row"><span>Job</span><span class="kv-val mono">${j.jobName}</span></div>
      <div class="kv-row"><span>Latest Build</span><span class="kv-val mono">#${j.latestBuildNumber ?? "—"} (${j.latestBuildResult})</span></div>
      <div class="kv-row"><span>Duration</span><span class="kv-val mono">${j.latestBuildDurationMs != null ? (j.latestBuildDurationMs / 1000).toFixed(1) + " s" : "—"}</span></div>
      <div class="kv-row"><span>Last Successful</span><span class="kv-val mono">#${j.lastSuccessfulBuildNumber ?? "—"}</span></div>
      <div class="kv-row"><span>Recent Failed Builds</span><span class="kv-val mono">${j.recentFailedCount ?? 0}</span></div>`;
  } else {
    setBadge(jBadge, j.status === "AUTH_REQUIRED" ? "NOT CONFIGURED" : "UNAVAILABLE", "warn");
    document.getElementById("jenkinsContent").innerHTML = `<p>${j.message || "Jenkins API unavailable."}</p>`;
  }

  const d = data.docker || {};
  document.getElementById("dockerContent").innerHTML = `
    <div class="kv-row"><span>Runtime Mode</span><span class="kv-val">${d.runtimeMode || "Native Java 21"}</span></div>
    <p style="margin-top:10px">${d.message || "Docker container metrics not applicable to native host Java runtime."}</p>`;

  const s = data.security || {};
  const sBadge = document.getElementById("securityBadge");
  if (s.available) {
    setBadge(sBadge, s.scanStatus, s.criticalCount > 0 ? "down" : "up");
    document.getElementById("securityContent").innerHTML = `
      <div class="kv-row"><span>Report File</span><span class="kv-val mono">${s.reportFile}</span></div>
      <div class="kv-row"><span>Last Scan</span><span class="kv-val mono">${s.lastScanTimestamp}</span></div>
      <div class="kv-row"><span>CRITICAL</span><span class="kv-val mono">${s.criticalCount}</span></div>
      <div class="kv-row"><span>HIGH</span><span class="kv-val mono">${s.highCount}</span></div>`;
  } else {
    setBadge(sBadge, "NOT AVAILABLE", "warn");
    document.getElementById("securityContent").innerHTML = `<p>${s.message || "No Trivy scan report found."}</p>`;
  }
}

async function refreshAll() {
  const icon = document.getElementById("refreshIcon");
  const alertEl = document.getElementById("globalAlert");
  icon.classList.add("spin");
  try {
    const res = await fetch("/api/monitor/overview");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    alertEl.classList.add("hidden");
    renderOverview(data);
    renderHealth(data.atmHealth || {});
    renderJvmStats(data.prometheus || {});
    renderDatabase(data.atmHealth || {}, data.prometheus || {});
    renderApiTable(data.prometheus || {});
    renderIntegrations(data);
    document.getElementById("lastUpdated").textContent = `Last updated: ${new Date().toLocaleTimeString()}`;
    await updateCharts();
  } catch (err) {
    alertEl.textContent = `Monitoring backend error: ${err.message}. Retrying automatically.`;
    alertEl.classList.remove("hidden");
  } finally {
    icon.classList.remove("spin");
    countdown = REFRESH_SECONDS;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initCharts();
  refreshAll();
  document.getElementById("refreshBtn").addEventListener("click", refreshAll);
  setInterval(() => {
    countdown--;
    if (countdown <= 0) {
      refreshAll();
    } else {
      document.getElementById("refreshCountdown").textContent = `Auto: ${countdown}s`;
    }
  }, 1000);
});
