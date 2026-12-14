import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Keep source builds usable before the Firebase project file has been added.
// CI and local builds enable the plugin automatically when the file exists.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

val localProperties = Properties().apply {
    val localPropertiesFile = rootProject.file("local.properties")
    if (localPropertiesFile.exists()) {
        localPropertiesFile.inputStream().use { load(it) }
    }
}

val signingStoreFile = System.getenv("KEYSTORE_PATH")
    ?: providers.gradleProperty("KEYSTORE_PATH").orNull
    ?: localProperties.getProperty("KEYSTORE_PATH")
val signingStorePassword = System.getenv("KEYSTORE_PASSWORD")
    ?: providers.gradleProperty("KEYSTORE_PASSWORD").orNull
    ?: localProperties.getProperty("KEYSTORE_PASSWORD")
val signingKeyAlias = System.getenv("KEY_ALIAS")
    ?: providers.gradleProperty("KEY_ALIAS").orNull
    ?: localProperties.getProperty("KEY_ALIAS")
val signingKeyPassword = System.getenv("KEY_PASSWORD")
    ?: providers.gradleProperty("KEY_PASSWORD").orNull
    ?: localProperties.getProperty("KEY_PASSWORD")
val hasReleaseSigning = listOf(
    signingStoreFile,
    signingStorePassword,
    signingKeyAlias,
    signingKeyPassword
).all { !it.isNullOrBlank() }

android {
    namespace = "za.co.hyperproduction.hpsamail"
    compileSdk = 36

    defaultConfig {
        applicationId = "za.co.hyperproduction.hpsamail"
        minSdk = 26
        targetSdk = 36
        versionCode = (providers.gradleProperty("versionCode").orNull
            ?: localProperties.getProperty("versionCode")
            ?: "1").toInt()
        versionName = providers.gradleProperty("versionName").orNull
            ?: localProperties.getProperty("versionName")
            ?: "1.0.0"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("permanent") {
                storeFile = file(signingStoreFile)
                storePassword = signingStorePassword
                keyAlias = signingKeyAlias
                keyPassword = signingKeyPassword
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("permanent")
            }
        }
        getByName("release") {
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("permanent")
            }
        }
    }

    buildFeatures {
        compose = true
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
    implementation(platform("com.google.firebase:firebase-bom:35.2.0"))
    implementation("com.google.firebase:firebase-messaging")
    implementation(platform("androidx.compose:compose-bom:2025.10.00"))
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("io.coil-kt:coil-compose:2.7.0")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
