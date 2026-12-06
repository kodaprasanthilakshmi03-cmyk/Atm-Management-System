# Stage 1: Build Spring Boot application with cached Maven dependencies
FROM maven:3.9.9-eclipse-temurin-21-alpine AS builder
WORKDIR /build

# Cache dependencies separately before copying source
COPY pom.xml .
RUN mvn -B dependency:go-offline

COPY src ./src
RUN mvn -B clean package -DskipTests

# Stage 2: Minimal non-root JRE runtime
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

RUN apk add --no-cache curl \
    && addgroup -S atmgroup \
    && adduser -S atmuser -G atmgroup \
    && mkdir -p /app/uploads \
    && chown -R atmuser:atmgroup /app

COPY --from=builder --chown=atmuser:atmgroup /build/target/*.jar /app/app.jar

USER atmuser

EXPOSE 8081

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD curl -fsS "http://localhost:${SERVER_PORT:-8081}/index.html" || exit 1

ENTRYPOINT ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]
