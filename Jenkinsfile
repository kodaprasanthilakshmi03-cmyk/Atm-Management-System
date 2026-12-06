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
