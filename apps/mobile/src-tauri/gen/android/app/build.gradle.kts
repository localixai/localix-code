import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 37
    namespace = "ai.localix.code"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "ai.localix.code"
        // The build's channel (`LOCALIX_CODE_CHANNEL`, as `build.rs` reads it for the Rust side): a
        // dev build is another app, its own id and name, so it installs beside the real one, never
        // over it, and never takes a real release's updates.
        when (val channel = System.getenv("LOCALIX_CODE_CHANNEL") ?: "prod") {
            "prod" -> manifestPlaceholders["appLabel"] = "@string/app_name"
            "dev" -> {
                applicationIdSuffix = ".test"
                manifestPlaceholders["appLabel"] = "Localix Code Test"
            }
            else -> throw GradleException("LOCALIX_CODE_CHANNEL is prod or dev, not $channel")
        }
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
    // proot and the libraries it links, shipped as native libraries (`src/main/proot`, made by
    // `apps/mobile/scripts/android-proot.sh`): Android lets an app start a program only from its
    // native library folder, so they are unpacked there on install, not kept in the APK.
    sourceSets.getByName("main").jniLibs.directories.add("src/main/proot")
    packaging {
        jniLibs.useLegacyPackaging = true
        // Built and stripped already; proot's loader is a program, which a strip must not touch.
        jniLibs.keepDebugSymbols.add("**/libproot.so")
        jniLibs.keepDebugSymbols.add("**/libproot-loader.so")
        jniLibs.keepDebugSymbols.add("**/libtalloc.so")
        jniLibs.keepDebugSymbols.add("**/libandroid-shmem.so")
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
