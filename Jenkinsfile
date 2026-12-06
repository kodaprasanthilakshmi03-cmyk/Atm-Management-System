pipeline {
    agent any

    options {
        timestamps()
        buildDiscarder(logRotator(numToKeepStr: '15'))
        disableConcurrentBuilds()
    }

    environment {
        DB_URL = 'jdbc:mysql://localhost:3306/atm_system'
        MAIL_HOST = 'smtp.gmail.com'
        MAIL_PORT = '587'
        DOCKER_IMAGE = 'atm-management-system'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
                bat 'git log -n 1 --pretty=format:"Commit: %H | Author: %an | Date: %ad | Subject: %s"'
            }
        }

        stage('Environment Verification') {
            steps {
                script {
                    def javaOut = bat(script: '@java -version 2>&1', returnStdout: true).trim()
                    echo javaOut
                    if (!javaOut.contains('21')) {
                        error("Java 21 is required on the Jenkins host, but detected:\n${javaOut}")
                    }
                    runMaven('-version')
                }
            }
        }

        stage('Clean') {
            steps {
                script {
                    runMaven('clean')
                }
            }
        }

        stage('Compile') {
            steps {
                script {
                    runMaven('compile')
                }
            }
        }

        stage('Test') {
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'atm-db-credentials',
                        usernameVariable: 'DB_USERNAME',
                        passwordVariable: 'DB_PASSWORD'
                    )
                ]) {
                    script {
                        runMaven('test')
                    }
                }
            }
            post {
                always {
                    junit allowEmptyResults: false, testResults: 'target/surefire-reports/*.xml'
                }
            }
        }

        stage('Package') {
            steps {
                script {
                    runMaven('package -DskipTests')
                }
                archiveArtifacts artifacts: 'target/*.jar', fingerprint: true
            }
        }

        stage('Docker Verification') {
            steps {
                script {
                    def cliRc = bat(script: '@docker --version >nul 2>&1', returnStatus: true)
                    if (cliRc != 0) {
                        error('Docker CLI was not found on the Jenkins PATH. Install Docker Desktop or add Docker CLI bin to SYSTEM PATH.')
                    }

                    bat 'docker version'

                    def infoRc = bat(script: '@docker info >nul 2>&1', returnStatus: true)
                    if (infoRc != 0) {
                        bat 'docker info'
                        error('''Docker Engine is not accessible from the Jenkins service account (LocalSystem).
Possible causes:
1. Docker Desktop Linux engine is stopped.
2. Jenkins runs under LocalSystem and cannot reach the desktop-linux named pipe (//./pipe/dockerDesktopLinuxEngine or //./pipe/docker_engine).
Recommended fix: Start Docker Desktop or configure an inbound Jenkins agent / approved service account in the docker-users group.''')
                    }
                    echo 'Docker CLI and Docker Engine verified successfully.'
                }
            }
        }

        stage('Docker Image Build') {
            steps {
                bat "docker build -t ${DOCKER_IMAGE}:${env.BUILD_NUMBER} -t ${DOCKER_IMAGE}:latest -f devops/docker/Dockerfile ."
                bat "docker images ${DOCKER_IMAGE}"
            }
        }

        stage('Deploy to Docker') {
            steps {
                script {
                    def envFile = '.env'
                    if (!fileExists(envFile)) {
                        def hostEnv = 'C:\\Projects\\Atm_Management_System\\.env'
                        def hostEnvRc = bat(script: "@if exist \"${hostEnv}\" (exit /b 0) else (exit /b 1)", returnStatus: true)
                        if (hostEnvRc != 0) {
                            error("Environment file not found in workspace (.env) or at ${hostEnv}.")
                        }
                        envFile = hostEnv
                    }

                    def prevImage = ''
                    def inspectRc = bat(script: '@docker inspect atm-app >nul 2>&1', returnStatus: true)
                    if (inspectRc == 0) {
                        prevImage = bat(script: '@docker inspect --format "{{.Config.Image}}" atm-app', returnStdout: true).trim()
                    }
                    def prevTag = ''
                    if (prevImage && prevImage.contains(':')) {
                        prevTag = prevImage.substring(prevImage.lastIndexOf(':') + 1)
                    }
                    echo "Current atm-app image before deploy: ${prevImage ?: 'none'} (rollback tag: ${prevTag ?: 'none'})"

                    def deployFailed = false
                    def failureReason = ''
                    try {
                        withEnv(["APP_IMAGE_TAG=${env.BUILD_NUMBER}"]) {
                            bat "docker compose --env-file \"${envFile}\" -f devops/docker/docker-compose.yml up -d --no-deps --no-build --force-recreate atm-app"
                        }
                        if (!waitForContainerHealthy('atm-app', 420)) {
                            deployFailed = true
                            failureReason = "Container atm-app did not become healthy within 7 minutes for tag ${env.BUILD_NUMBER}."
                        } else {
                            echo "Deployment succeeded: atm-app is healthy with ${DOCKER_IMAGE}:${env.BUILD_NUMBER} on host port 8083."
                        }
                    } catch (Exception ex) {
                        deployFailed = true
                        failureReason = "Deployment step failed: ${ex.getMessage()}"
                    }

                    if (deployFailed) {
                        echo "WARNING: ${failureReason}"
                        if (prevTag) {
                            echo "Initiating automatic rollback of atm-app to previous tag: ${prevTag}"
                            withEnv(["APP_IMAGE_TAG=${prevTag}"]) {
                                bat "docker compose --env-file \"${envFile}\" -f devops/docker/docker-compose.yml up -d --no-deps --no-build --force-recreate atm-app"
                            }
                            def rollbackHealthy = waitForContainerHealthy('atm-app', 420)
                            echo "Rollback status for ${DOCKER_IMAGE}:${prevTag}: ${rollbackHealthy ? 'HEALTHY' : 'FAILED'}"
                        } else {
                            echo 'Rollback skipped: no previous atm-app image tag detected.'
                        }
                        error("Deployment verification failed: ${failureReason}")
                    }
                }
            }
        }
    }

    post {
        success {
            echo "Build #${env.BUILD_NUMBER} succeeded. JUnit reports published, Spring Boot JAR archived, and Docker image ${DOCKER_IMAGE}:${env.BUILD_NUMBER} built."
        }
        failure {
            echo "Build #${env.BUILD_NUMBER} failed. Check the failing stage console output and JUnit report."
        }
    }
}

def runMaven(String goals) {
    def useWrapper = false
    if (fileExists('mvnw.cmd')) {
        def rc = bat(script: '@call mvnw.cmd -B -version >nul 2>&1', returnStatus: true)
        useWrapper = (rc == 0)
    }
    def cmd = useWrapper ? "call mvnw.cmd -B ${goals}" : "call mvn -B ${goals}"
    echo "Executing: ${cmd}"
    bat cmd
}

boolean waitForContainerHealthy(String containerName, int timeoutSeconds) {
    int intervalSeconds = 10
    int maxAttempts = timeoutSeconds.intdiv(intervalSeconds)
    for (int i = 1; i <= maxAttempts; i++) {
        def state = bat(
            script: "@docker inspect --format \"{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}\" ${containerName} 2>nul",
            returnStdout: true
        ).trim()
        echo "Health check [${i}/${maxAttempts}] for ${containerName}: ${state ?: 'unknown'}"
        if (state == 'healthy') {
            return true
        }
        if (state == 'unhealthy' || state == 'exited' || state == 'dead') {
            return false
        }
        sleep(time: intervalSeconds, unit: 'SECONDS')
    }
    return false
}
