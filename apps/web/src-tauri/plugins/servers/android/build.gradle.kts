// The servers plugin's Android library: the foreground service that keeps the servers running, what
// the Rust side asks of Android (`src/main/java`), proot as native libraries (`src/main/jniLibs`,
// made by `apps/web/scripts/android-proot.sh`) and, in a build that carries it, the system a server is
// made of (`src/main/assets`, put there by `apps/web/scripts/android-system.sh --carry`, not kept in git). Built with the app by Tauri's Gradle project.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ai.localix.code.servers"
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
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.appcompat:appcompat:1.6.0")
    implementation(project(":tauri-android"))
}
