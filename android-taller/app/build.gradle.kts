import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// publicar.sh sube este número en cada publicación: -Pcodigo=N
val codigo = providers.gradleProperty("codigo").orNull?.toInt() ?: 2
val firma: File = providers.environmentVariable("TALLER_FIRMA").orNull?.let(::File) ?: rootProject.file("firma")

android {
    namespace = "com.asuna.nexus.taller"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.asuna.nexus.taller"
        minSdk = 28
        targetSdk = 37
        versionCode = codigo
        versionName = "1.1.${codigo - 2}"
    }

    signingConfigs {
        // Firma propia de esta app (carpeta TALLER_FIRMA o android-taller/firma, fuera del repositorio). Debe ser SIEMPRE la misma: Android solo acepta
        // actualizaciones firmadas con la misma llave. Sin ella se compila con la llave de depuración (no actualiza).
        val props = Properties().apply { firma.resolve("firma.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }
        create("taller") {
            storeFile = firma.resolve("taller.jks")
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
            signingConfig = signingConfigs.getByName(if (firma.resolve("taller.jks").exists()) "taller" else "debug")
        }
        // Es la que se publica: sin acceso de depuración desde un computador.
        debug { isDebuggable = false; if (firma.resolve("taller.jks").exists()) signingConfig = signingConfigs.getByName("taller") }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true; buildConfig = true }
    packaging { resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "DebugProbesKt.bin", "kotlin-tooling-metadata.json") }
    testOptions { unitTests { isIncludeAndroidResources = true; all { it.maxParallelForks = 2 } } }
    dependenciesInfo { includeInApk = false; includeInBundle = false }
}


dependencies {
    val bom = platform("androidx.compose:compose-bom:2026.12.00")
    implementation(bom)
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.biometric:biometric:1.4.0")
    implementation("androidx.core:core-ktx:1.20.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213")
    // Dibujan las pantallas sin teléfono, para revisarlas antes de publicar.
    testImplementation(bom)
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
