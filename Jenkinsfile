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
    }

    post {
        success {
            echo "Build #${env.BUILD_NUMBER} succeeded. JUnit reports published and Spring Boot JAR archived."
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
