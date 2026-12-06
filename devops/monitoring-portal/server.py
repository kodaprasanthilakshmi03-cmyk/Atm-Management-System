import base64
import glob
import json
import mimetypes
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "3002"))
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
ATM_HEALTH_URL = os.environ.get("ATM_HEALTH_URL", "http://host.docker.internal:8082/actuator/health")
PROMETHEUS_URL = os.environ.get("PROMETHEUS_URL", "http://atm-prometheus:9090")
JENKINS_URL = os.environ.get("JENKINS_URL", "http://host.docker.internal:8080")
JENKINS_JOB = os.environ.get("JENKINS_JOB", "ATM-Management-System-CI-CD")
JENKINS_USER = os.environ.get("JENKINS_USER", "")
JENKINS_API_TOKEN = os.environ.get("JENKINS_API_TOKEN", "")
REPORTS_DIR = os.environ.get("REPORTS_DIR", "/reports")

RANGE_QUERIES = {
    "heap_used": 'sum(jvm_memory_used_bytes{job="atm-management-system",area="heap"})',
    "heap_max": 'sum(jvm_memory_max_bytes{job="atm-management-system",area="heap"})',
    "nonheap_used": 'sum(jvm_memory_used_bytes{job="atm-management-system",area="nonheap"})',
    "cpu_process": 'process_cpu_usage{job="atm-management-system"} * 100',
    "cpu_system": 'system_cpu_usage{job="atm-management-system"} * 100',
    "rps": 'sum(rate(http_server_requests_seconds_count{job="atm-management-system"}[1m]))',
    "latency_avg": 'sum(rate(http_server_requests_seconds_sum{job="atm-management-system"}[5m])) / clamp_min(sum(rate(http_server_requests_seconds_count{job="atm-management-system"}[5m])), 0.001)',
    "latency_p95": 'histogram_quantile(0.95, sum(rate(http_server_requests_seconds_bucket{job="atm-management-system"}[5m])) by (le))',
    "hikari_active": 'hikaricp_connections_active{job="atm-management-system"}',
    "hikari_idle": 'hikaricp_connections_idle{job="atm-management-system"}',
    "jvm_threads": 'jvm_threads_live_threads{job="atm-management-system"}'
}


def http_get_json(url, headers=None, timeout=4):
    req = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "ignore")
        try:
            data = json.loads(raw) if raw else {}
        except Exception:
            data = {"raw": raw[:300]}
        return e.code, data
    except Exception as e:
        return None, {"error": str(e)}


def prom_instant(expr):
    qs = urllib.parse.urlencode({"query": expr})
    status, data = http_get_json(f"{PROMETHEUS_URL}/api/v1/query?{qs}")
    if status != 200 or data.get("status") != "success":
        return None
    results = data.get("data", {}).get("result", [])
    return results


def prom_scalar(expr):
    res = prom_instant(expr)
    if not res:
        return None
    try:
        val = float(res[0]["value"][1])
        if val != val:  # NaN
            return None
        return val
    except Exception:
        return None


def fetch_atm_health():
    status, data = http_get_json(ATM_HEALTH_URL, timeout=3)
    if status == 200 and isinstance(data, dict):
        comps = data.get("components", {})
        return {
            "reachable": True,
            "status": data.get("status", "UNKNOWN"),
            "dbStatus": comps.get("db", {}).get("status", "UNKNOWN"),
            "diskStatus": comps.get("diskSpace", {}).get("status", "UNKNOWN"),
            "liveness": comps.get("livenessState", {}).get("status", "UNKNOWN"),
            "readiness": comps.get("readinessState", {}).get("status", "UNKNOWN"),
        }
    return {
        "reachable": False,
        "status": "DOWN",
        "dbStatus": "UNKNOWN",
        "error": data.get("error", f"HTTP {status}") if isinstance(data, dict) else "Unreachable",
    }


def fetch_prometheus_summary():
    status, targets_data = http_get_json(f"{PROMETHEUS_URL}/api/v1/targets", timeout=3)
    if status != 200:
        return {
            "reachable": False,
            "error": targets_data.get("error", f"HTTP {status}") if isinstance(targets_data, dict) else "Prometheus unreachable",
        }

    active_targets = targets_data.get("data", {}).get("activeTargets", [])
    atm_target = next((t for t in active_targets if t.get("labels", {}).get("job") == "atm-management-system"), None)

    endpoints = []
    ep_res = prom_instant('sum by (method, uri, status) (http_server_requests_seconds_count{job="atm-management-system"})') or []
    for item in ep_res:
        m = item.get("metric", {})
        try:
            count = float(item["value"][1])
        except Exception:
            count = 0.0
        endpoints.append({
            "method": m.get("method", ""),
            "uri": m.get("uri", ""),
            "status": m.get("status", ""),
            "count": round(count, 2),
        })
    endpoints.sort(key=lambda x: x["count"], reverse=True)

    return {
        "reachable": True,
        "scrapeTargetHealth": atm_target.get("health", "unknown") if atm_target else "missing",
        "lastScrape": atm_target.get("lastScrape") if atm_target else None,
        "lastError": atm_target.get("lastError", "") if atm_target else "",
        "appUp": prom_scalar('up{job="atm-management-system"}'),
        "uptimeSeconds": prom_scalar('process_uptime_seconds{job="atm-management-system"}'),
        "cpuProcessPct": prom_scalar('process_cpu_usage{job="atm-management-system"} * 100'),
        "cpuSystemPct": prom_scalar('system_cpu_usage{job="atm-management-system"} * 100'),
        "heapUsedBytes": prom_scalar('sum(jvm_memory_used_bytes{job="atm-management-system",area="heap"})'),
        "heapMaxBytes": prom_scalar('sum(jvm_memory_max_bytes{job="atm-management-system",area="heap"})'),
        "nonHeapUsedBytes": prom_scalar('sum(jvm_memory_used_bytes{job="atm-management-system",area="nonheap"})'),
        "gcCount": prom_scalar('sum(jvm_gc_pause_seconds_count{job="atm-management-system"})'),
        "gcDurationSeconds": prom_scalar('sum(jvm_gc_pause_seconds_sum{job="atm-management-system"})'),
        "threadsLive": prom_scalar('jvm_threads_live_threads{job="atm-management-system"}'),
        "threadsDaemon": prom_scalar('jvm_threads_daemon_threads{job="atm-management-system"}'),
        "httpTotal": prom_scalar('sum(http_server_requests_seconds_count{job="atm-management-system"})'),
        "httpSuccess": prom_scalar('sum(http_server_requests_seconds_count{job="atm-management-system",status=~"2..|3.."})'),
        "http4xx": prom_scalar('sum(http_server_requests_seconds_count{job="atm-management-system",status=~"4.."})'),
        "http5xx": prom_scalar('sum(http_server_requests_seconds_count{job="atm-management-system",status=~"5.."})'),
        "rps": prom_scalar('sum(rate(http_server_requests_seconds_count{job="atm-management-system"}[1m]))'),
        "avgResponseSeconds": prom_scalar('sum(rate(http_server_requests_seconds_sum{job="atm-management-system"}[5m])) / clamp_min(sum(rate(http_server_requests_seconds_count{job="atm-management-system"}[5m])), 0.001)'),
        "p95ResponseSeconds": prom_scalar('histogram_quantile(0.95, sum(rate(http_server_requests_seconds_bucket{job="atm-management-system"}[5m])) by (le))'),
        "hikariActive": prom_scalar('hikaricp_connections_active{job="atm-management-system"}'),
        "hikariIdle": prom_scalar('hikaricp_connections_idle{job="atm-management-system"}'),
        "hikariMax": prom_scalar('hikaricp_connections_max{job="atm-management-system"}'),
        "hikariPending": prom_scalar('hikaricp_connections_pending{job="atm-management-system"}'),
        "hikariTimeouts": prom_scalar('hikaricp_connections_timeout_total{job="atm-management-system"}'),
        "hikariAcquireSeconds": prom_scalar('rate(hikaricp_connections_acquire_seconds_sum{job="atm-management-system"}[5m]) / clamp_min(rate(hikaricp_connections_acquire_seconds_count{job="atm-management-system"}[5m]), 0.001)'),
        "endpoints": endpoints[:12],
    }


def fetch_jenkins_status():
    headers = {}
    if JENKINS_USER and JENKINS_API_TOKEN:
        token = base64.b64encode(f"{JENKINS_USER}:{JENKINS_API_TOKEN}".encode("utf-8")).decode("ascii")
        headers["Authorization"] = f"Basic {token}"

    job_url = f"{JENKINS_URL}/job/{urllib.parse.quote(JENKINS_JOB)}/api/json?tree=name,color,url,lastBuild[number,result,duration,timestamp,building],lastSuccessfulBuild[number,timestamp],builds[number,result,duration,timestamp]{{0,10}}"
    status, data = http_get_json(job_url, headers=headers, timeout=3)
    if status == 200 and isinstance(data, dict):
        last_build = data.get("lastBuild") or {}
        last_ok = data.get("lastSuccessfulBuild") or {}
        builds = data.get("builds") or []
        failed_count = sum(1 for b in builds if b.get("result") == "FAILURE")
        return {
            "status": "CONNECTED",
            "reachable": True,
            "jobName": data.get("name", JENKINS_JOB),
            "latestBuildNumber": last_build.get("number"),
            "latestBuildResult": "BUILDING" if last_build.get("building") else (last_build.get("result") or "NONE"),
            "latestBuildDurationMs": last_build.get("duration"),
            "lastSuccessfulBuildNumber": last_ok.get("number"),
            "recentFailedCount": failed_count,
            "recentBuildsCount": len(builds),
        }
    if status in (401, 403):
        return {
            "status": "AUTH_REQUIRED",
            "reachable": True,
            "jobName": JENKINS_JOB,
            "message": "Jenkins is running on :8080; API authentication credentials are not configured in the monitoring backend proxy (JENKINS_USER / JENKINS_API_TOKEN).",
        }
    if status == 404:
        return {
            "status": "JOB_NOT_FOUND",
            "reachable": True,
            "jobName": JENKINS_JOB,
            "message": f"Jenkins job '{JENKINS_JOB}' not found or no builds executed yet.",
        }
    return {
        "status": "UNAVAILABLE",
        "reachable": False,
        "jobName": JENKINS_JOB,
        "message": data.get("error", "Jenkins unreachable") if isinstance(data, dict) else "Jenkins unreachable",
    }


def fetch_security_reports():
    if not os.path.isdir(REPORTS_DIR):
        return {"available": False, "message": "Reports directory not mounted."}
    candidates = sorted(
        glob.glob(os.path.join(REPORTS_DIR, "*trivy*.json")) + glob.glob(os.path.join(REPORTS_DIR, "*.json")),
        key=os.path.getmtime,
        reverse=True,
    )
    if not candidates:
        return {
            "available": False,
            "message": "No Trivy scan report found yet. Run Trivy security scan to populate findings.",
        }
    latest = candidates[0]
    try:
        with open(latest, "r", encoding="utf-8") as f:
            report = json.load(f)
        high = 0
        critical = 0
        total = 0
        for res in report.get("Results", []):
            for vuln in res.get("Vulnerabilities") or []:
                sev = (vuln.get("Severity") or "").upper()
                total += 1
                if sev == "HIGH":
                    high += 1
                elif sev == "CRITICAL":
                    critical += 1
        return {
            "available": True,
            "reportFile": os.path.basename(latest),
            "lastScanTimestamp": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(os.path.getmtime(latest))),
            "highCount": high,
            "criticalCount": critical,
            "totalFindings": total,
            "scanStatus": "FAIL" if critical > 0 else "PASS",
        }
    except Exception as e:
        return {
            "available": False,
            "reportFile": os.path.basename(latest),
            "message": f"Unable to parse report: {e}",
        }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/monitor/health":
            return self.send_json(200, {"status": "UP"})

        if path == "/api/monitor/overview":
            atm = fetch_atm_health()
            prom = fetch_prometheus_summary()
            jenkins = fetch_jenkins_status()
            security = fetch_security_reports()
            docker_info = {
                "runtimeMode": "Native Java 21 Host Process (http://localhost:8082)",
                "containerMetricsApplicable": False,
                "message": "Retained ATM application runs natively on port 8082; Docker container metrics are not applicable to the native Java runtime.",
            }
            return self.send_json(200, {
                "timestamp": int(time.time() * 1000),
                "atmHealth": atm,
                "prometheus": prom,
                "jenkins": jenkins,
                "docker": docker_info,
                "security": security,
                "links": {
                    "atm": "http://localhost:8082",
                    "actuatorHealth": "http://localhost:8082/actuator/health",
                    "prometheus": "http://localhost:9090",
                    "grafana": "http://localhost:3001",
                    "jenkins": "http://localhost:8080",
                },
            })

        if path == "/api/monitor/range":
            qs = urllib.parse.parse_qs(parsed.query)
            metric_key = (qs.get("metric") or [""])[0]
            expr = RANGE_QUERIES.get(metric_key)
            if not expr:
                return self.send_json(400, {"error": "Unknown metric key"})
            now = int(time.time())
            start = now - 1800
            params = urllib.parse.urlencode({"query": expr, "start": start, "end": now, "step": 15})
            status, data = http_get_json(f"{PROMETHEUS_URL}/api/v1/query_range?{params}", timeout=4)
            if status != 200 or data.get("status") != "success":
                return self.send_json(502, {"error": "Prometheus range query failed", "metric": metric_key})
            results = data.get("data", {}).get("result", [])
            series = results[0].get("values", []) if results else []
            return self.send_json(200, {"metric": metric_key, "values": series})

        # Serve static files strictly within STATIC_DIR
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        safe_path = os.path.normpath(os.path.join(STATIC_DIR, rel))
        if not safe_path.startswith(STATIC_DIR) or not os.path.isfile(safe_path):
            self.send_error(404, "Not Found")
            return
        mime, _ = mimetypes.guess_type(safe_path)
        with open(safe_path, "rb") as f:
            content = f.read()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)


if __name__ == "__main__":
    httpd = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"ATM DevOps Monitoring Portal listening on port {PORT}", flush=True)
    httpd.serve_forever()
