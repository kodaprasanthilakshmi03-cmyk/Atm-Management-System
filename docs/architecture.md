# ATM Management System — DevOps & Monitoring Architecture

## 1. System Overview

The **ATM Management System** runs as two clearly separated responsibilities:

1. **Core Banking Application (`C:\Projects\AtmManagementSystem`)**:
   - Java 21, Spring Boot 3.5.14, Spring Security, Spring Data JPA, Hibernate, MySQL 9.7 (`localhost:3306/atm_system`).
   - Serves the Nexora Bank customer & admin UI and REST APIs on **port `8082`**.
   - Exposes **only** `/actuator/health` and `/actuator/prometheus` via Spring Boot Actuator + Micrometer Prometheus registry (`health.show-components=always`, `health.show-details=never`, Mail health disabled to avoid SMTP polling, sensitive endpoints such as `/actuator/env`, `/actuator/beans`, `/actuator/heapdump` remain disabled/restricted).

2. **Observability & DevOps Stack (`C:\Projects\Atm_Management_System`)**:
   - **Prometheus (`:9090`)** (`atm-prometheus`): Scrapes `http://host.docker.internal:8082/actuator/prometheus` every `10s` and Prometheus self-metrics every `15s`.
   - **Grafana (`:3001`)** (`atm-grafana`): Auto-provisioned with Prometheus datasource and the **ATM Management System – DevOps Monitoring Center** dashboard.
   - **Monitoring Portal (`:3002`)** (`atm-monitoring-portal`): Standalone dark-themed observability webpage with Chart.js graphs and a secure server-side backend proxy (`/api/monitor/overview`, `/api/monitor/range`) querying Prometheus, Actuator `/actuator/health`, Jenkins (`localhost:8080`), and local Trivy JSON reports.
   - **Jenkins (`:8080`)**: Existing native Windows Jenkins service for CI/CD automation.

## 2. Port Allocation

| Port | Service | Status / Owner |
|---|---|---|
| `8082` | Nexora ATM Management System (Active) | Native Java 21 (`C:\Projects\AtmManagementSystem`) |
| `3306` | MySQL 9.7 Database (`atm_system`) | Host MySQL server |
| `9090` | Prometheus | Docker container `atm-prometheus` |
| `3001` | Grafana UI (`3001 -> 3000`) | Docker container `atm-grafana` |
| `3002` | DevOps Monitoring Portal | Docker container `atm-monitoring-portal` |
| `8080` | Jenkins CI/CD | Native Windows service |
| `3000`, `3307`, `5000` | TaskFlow stack | Unrelated project preserved intact |

## 3. Architecture Flow

```text
  Nexora ATM App (:8082) ──> Host MySQL (:3306 / atm_system)
         │
         ├── GET /actuator/health
         └── GET /actuator/prometheus
                   │
                   ▼ (10s scrape)
           Prometheus (:9090)
             │          │
             ▼          ▼
     Grafana (:3001)   Monitoring Portal Proxy + UI (:3002)
                              ├── Jenkins API (:8080) [optional server-side creds]
                              └── Trivy JSON reports (/reports)
```

## 4. Docker Compose Isolation

The monitoring stack uses its own dedicated Compose file (`devops/docker/docker-compose.monitoring.yml`, project name `atm-monitoring`) so starting, stopping, or restarting Prometheus, Grafana, and the Monitoring Portal never starts obsolete application containers or touches MySQL volumes (`atm_mysql_data`, `taskflow_mysql_data`).
