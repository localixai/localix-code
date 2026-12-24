// The phone plugin's Android library: the window's edge-to-edge drawing and its bridge for the
// page, the foreground service that keeps its link alive and the web pages inside the window
// (`src/main/java`). Built with the app by Tauri's Gradle project; it links `tauri-android`.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ai.localix.code.phone"
    compileSdk = 36

    defaultConfig {
        minSdk = 24
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

dependencies {
    // The live notification of Android 16 (`KeepAliveService.kt`) is in 1.17 and later.
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.appcompat:appcompat:1.6.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    // Web pages inside the window (`PageView.kt`): the pick's listener scoped to a page, and a
    // profile of the pages' own, where the phone's web view has them.
    implementation("androidx.webkit:webkit:1.14.0")
    implementation(project(":tauri-android"))
}
