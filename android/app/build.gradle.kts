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

val signingStoreFile = System.getenv("KEYSTORE_PATH")
val signingStorePassword = System.getenv("KEYSTORE_PASSWORD")
val signingKeyAlias = System.getenv("KEY_ALIAS")
val signingKeyPassword = System.getenv("KEY_PASSWORD")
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
        versionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()
        versionName = "1.0"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("permanent") {
                storeFile = file(signingStoreFile!!)
                storePassword = signingStorePassword
                keyAlias = signingKeyAlias
                keyPassword = signingKeyPassword
            }
        }
    }

    buildTypes {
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

// Release artifacts must never be published with an implicit/debug signing key.
// Keep debug builds usable on developer machines without release secrets.
val validateReleaseSigning = tasks.register("validateReleaseSigning") {
    group = "verification"
    description = "Verifies that permanent release signing is configured."
    doLast {
        val missing = buildList {
            if (signingStoreFile.isNullOrBlank()) add("KEYSTORE_PATH")
            if (signingStorePassword.isNullOrBlank()) add("KEYSTORE_PASSWORD")
            if (signingKeyAlias.isNullOrBlank()) add("KEY_ALIAS")
            if (signingKeyPassword.isNullOrBlank()) add("KEY_PASSWORD")
        }
        if (missing.isNotEmpty()) {
            throw GradleException("Release signing is not configured. Missing: ${missing.joinToString()}")
        }
        if (!file(signingStoreFile!!).isFile) {
            throw GradleException("KEYSTORE_PATH does not point to an existing keystore file.")
        }
    }
}

tasks.configureEach {
    if ((name.startsWith("assemble") || name.startsWith("bundle")) && name.contains("Release", ignoreCase = true)) {
        dependsOn(validateReleaseSigning)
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
    debugImplementation("androidx.compose.ui:ui-tooling")
}
