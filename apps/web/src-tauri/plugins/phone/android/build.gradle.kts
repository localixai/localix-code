// The phone plugin's Android library: the window's edge-to-edge drawing and its bridge for the
// page, the servers' foreground service and the web pages inside the window (`src/main/java`),
// and proot as native libraries (`src/main/jniLibs`, made by `apps/web/scripts/android-proot.sh`).
// Built with the app by Tauri's Gradle project; it links `tauri-android`. The app unpacks the
// libraries on install (`gen/android/app/build.gradle.kts`, `useLegacyPackaging`).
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

    // proot's loader is a program: no strip may touch the libraries, which come stripped already.
    packaging {
        jniLibs.keepDebugSymbols.add("**/libproot.so")
        jniLibs.keepDebugSymbols.add("**/libproot-loader.so")
        jniLibs.keepDebugSymbols.add("**/libtalloc.so")
        jniLibs.keepDebugSymbols.add("**/libandroid-shmem.so")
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
