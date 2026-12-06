# Jenkins CI/CD Pipeline (`ATM-Management-System-CI-CD`)

## 1. Job Configuration

- **Jenkins URL:** `http://localhost:8080`
- **Existing Job Name:** `ATM-Management-System-CI-CD`
- **Repository:** `https://github.com/kodaprasanthilakshmi03-cmyk/Atm-Management-System.git` (`C:\Projects\Atm_Management_System`)
- **Branch:** `*/main`
- **Definition:** `Pipeline script from SCM`
- **Script Path:** `Jenkinsfile`

## 2. Required Jenkins Credentials (Credentials Store)

Create the following credential under **Manage Jenkins → Credentials → System → Global credentials** (never hardcode passwords or tokens in `Jenkinsfile` or `application.properties`):

| Credential ID | Kind | Usage |
|---|---|---|
| `atm-db-credentials` | Username with password | Binds `DB_USERNAME` and `DB_PASSWORD` during the **Test** stage (`jdbc:mysql://localhost:3306/atm_system`). |

## 3. Pipeline Stages (`Jenkinsfile`)

1. **Checkout** — Checks out `main` using the Jenkins SCM config and prints latest commit metadata.
2. **Environment Verification** — Verifies Java 21 is available and displays the Maven version (`mvnw.cmd` if functional on the host, otherwise system `mvn`).
3. **Clean** — Executes Maven `clean`.
4. **Compile** — Executes Maven `compile`.
5. **Test** — Binds `atm-db-credentials`, runs Maven `test`, and publishes JUnit XML reports from `target/surefire-reports/*.xml` (failing the pipeline on test failure).
6. **Package** — Executes `package -DskipTests` and archives `target/*.jar`.

Docker deployment is intentionally omitted until the CI pipeline runs cleanly.
