plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val qbVersion = (findProperty("qbVersion") as String?) ?: "1.0.0"
val qbCode = (findProperty("qbCode") as String?)?.toInt() ?: 1
fun env(name: String): String? = System.getenv(name)?.takeIf { it.isNotEmpty() }
val keystore = env("QB_KEYSTORE")
val keystorePass = env("QB_KEYSTORE_PASS")
val signingAlias = env("QB_KEY_ALIAS")
val canSign = keystore != null && keystorePass != null && signingAlias != null

android {
    namespace = "com.gabbycss.quadbasket"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.gabbycss.quadbasket"
        minSdk = 24
        targetSdk = 35
        versionCode = qbCode
        versionName = qbVersion
    }

    signingConfigs {
        if (canSign) {
            create("release") {
                storeFile = file(keystore!!)
                storePassword = keystorePass
                keyAlias = signingAlias
                keyPassword = keystorePass
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (canSign) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    lint { checkReleaseBuilds = false }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
}
