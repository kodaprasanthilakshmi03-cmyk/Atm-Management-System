# ATM Management System — Monitoring Guide

## 1. Access URLs

| Component | URL | Notes |
|---|---|---|
| Nexora ATM Application | `http://localhost:8082` | Active ATM web application & APIs |
| Actuator Health | `http://localhost:8082/actuator/health` | Public component UP/DOWN summary (`show-details=never`) |
| Actuator Prometheus Metrics | `http://localhost:8082/actuator/prometheus` | Micrometer exposition for Prometheus |
| Custom Monitoring Webpage | `http://localhost:3002` | **ATM Management System – DevOps Monitoring Center** (`15s` auto-refresh) |
| Grafana | `http://localhost:3001` | Default login `admin` / `admin` (override via `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`) |
| Prometheus | `http://localhost:9090` | Scrape targets: `/targets` (`atm-management-system`, `prometheus`) |
| Jenkins | `http://localhost:8080` | Native Windows CI/CD service |

## 2. Metrics Collected (Real Data Only)

- **Application Health & Availability:** `up{job="atm-management-system"}`, `process_uptime_seconds`, and `/actuator/health` (`db`, `diskSpace`, `livenessState`, `readinessState`).
- **API Performance:** `http_server_requests_seconds_count`, `http_server_requests_seconds_sum`, and `http_server_requests_seconds_bucket` (enabling real RPS, 4xx/5xx error counts, average latency, and 95th percentile latency).
- **JVM & CPU:** `jvm_memory_used_bytes` (`heap` / `nonheap`), `jvm_memory_max_bytes`, `jvm_gc_pause_seconds_count`, `jvm_gc_pause_seconds_sum`, `jvm_threads_live_threads`, `jvm_threads_daemon_threads`, `process_cpu_usage`, `system_cpu_usage`.
- **Database Pool (HikariCP -> MySQL :3306):** `hikaricp_connections_active`, `hikaricp_connections_idle`, `hikaricp_connections_max`, `hikaricp_connections_pending`, `hikaricp_connections_acquire_seconds_*`, `hikaricp_connections_timeout_total`.
- **Jenkins & Trivy:**
  - The Monitoring Portal (`:3002`) queries Jenkins via its backend proxy (`/api/monitor/overview`). Set `JENKINS_USER` and `JENKINS_API_TOKEN` in your monitoring environment to display live build stats; if unset, the dashboard honestly reports `NOT CONFIGURED`.
  - Trivy findings are parsed from JSON files placed in `C:\Projects\Atm_Management_System\reports\`. If none exist, the UI reports `NOT AVAILABLE`.
  - Because the retained `8082` ATM app runs natively on Java 21 (not in Docker), Docker container metrics are marked not applicable to the native runtime.

## 3. Starting & Stopping the Monitoring Stack (PowerShell)

Run from `C:\Projects\Atm_Management_System`:

```powershell
# Start Prometheus (:9090), Grafana (:3001), and Monitoring Portal (:3002)
docker compose -f devops/docker/docker-compose.monitoring.yml up -d --build

# Check running monitoring containers
docker compose -f devops/docker/docker-compose.monitoring.yml ps

# Stop monitoring containers WITHOUT deleting Prometheus/Grafana volumes
docker compose -f devops/docker/docker-compose.monitoring.yml down
```

Never run `docker compose down -v`, as `-v` removes persistent volumes.

## 4. Troubleshooting

1. **Prometheus shows `atm-management-system` target DOWN:**
   - Verify `http://localhost:8082/actuator/prometheus` returns HTTP `200` on the host.
   - Confirm `host.docker.internal` resolves inside Docker Desktop (`extra_hosts: host.docker.internal:host-gateway` is already configured).
2. **Grafana dashboard shows "No data" initially:**
   - Prometheus scrapes every `10s`; rate/quantile charts (`rate(...[1m])`) need ~2–3 scrapes (`20s–30s`) before curves render. Click a few ATM pages (e.g., `/login.html`) to generate HTTP traffic.
3. **Jenkins card says `NOT CONFIGURED` on `:3002`:**
   - Jenkins requires authentication (`403` without credentials). Supply `JENKINS_USER` and `JENKINS_API_TOKEN` environment variables to `atm-monitoring-portal` (never place tokens in `static/app.js`).
4. **Port conflict on `3001`, `3002`, or `9090`:**
   - Run `netstat -ano -p TCP | findstr ":3001 :3002 :9090"` before starting Docker Compose.
