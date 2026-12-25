import java.util.Properties

// Page the shell loads. Release always points at the deployed site;
// debug defaults to the LAN dev server over HTTPS — getUserMedia needs a
// secure context, so plain http:// would leave navigator.mediaDevices
// undefined. Override per build:
//   ./gradlew assembleDebug -Photmic.web.url=https://192.168.1.50:4200
val pagesUrl = "https://audrysbut.github.io/hotmic/"
val lanUrl =
    (findProperty("hotmic.web.url") as String?) ?: "https://192.168.1.189:4200"

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.hotmic.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.hotmic.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "0.1.2"
    }

    buildTypes {
        debug {
            buildConfigField("String", "WEB_URL", "\"$lanUrl\"")
            // LAN dev server is plain HTTP — release stays cleartext-free.
            manifestPlaceholders["usesCleartext"] = "true"
        }
        release {
            buildConfigField("String", "WEB_URL", "\"$pagesUrl\"")
            manifestPlaceholders["usesCleartext"] = "false"
            // Signed with the SAME debug keystore so `pm install -r` upgrades
            // debug ↔ release seamlessly (key persists in the
            // hotmic-android-home volume) — release assets are sideloaded,
            // never played on a store, so a store key isn't needed.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    // Native QR scanner: CameraX preview + ML Kit barcode model (the
    // standalone artifact bundles its own model — no Google Play Services,
    // which the emulator image doesn't have). activity provides the
    // LifecycleOwner CameraX binds to (and the modern permission API).
    val camera = "1.3.4"
    implementation("androidx.activity:activity:1.9.2")
    implementation("androidx.camera:camera-core:$camera")
    implementation("androidx.camera:camera-camera2:$camera")
    implementation("androidx.camera:camera-lifecycle:$camera")
    implementation("androidx.camera:camera-view:$camera")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
}
