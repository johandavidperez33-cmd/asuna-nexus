import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.asuna.nexus.admin"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.asuna.nexus.admin"
        minSdk = 26
        targetSdk = 37
        versionCode = 23
        versionName = "2.0.23"
    }

    signingConfigs {
        // Firma fija de la app (android/firma, fuera del repositorio). Debe ser SIEMPRE la misma: Android solo acepta
        // actualizaciones firmadas con la misma llave. Sin ella se compila con la llave de depuración (no actualiza).
        val props = Properties().apply { rootProject.file("firma/firma.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }
        create("nexus") {
            storeFile = rootProject.file("firma/nexus.jks")
            storePassword = props.getProperty("clave")
            keyAlias = props.getProperty("alias")
            keyPassword = props.getProperty("clave")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName(if (rootProject.file("firma/nexus.jks").exists()) "nexus" else "debug")
        }
        // Es la que se publica: sin acceso de depuración desde un computador.
        debug { isDebuggable = false; if (rootProject.file("firma/nexus.jks").exists()) signingConfig = signingConfigs.getByName("nexus") }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true; buildConfig = true }
    packaging { resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "DebugProbesKt.bin", "kotlin-tooling-metadata.json") }
    dependenciesInfo { includeInApk = false; includeInBundle = false }
}


dependencies {
    val bom = platform("androidx.compose:compose-bom:2026.12.00")
    implementation(bom)
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.biometric:biometric:1.4.0")
    implementation("androidx.core:core-ktx:1.20.0")
    debugImplementation("androidx.compose.ui:ui-tooling")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
}
