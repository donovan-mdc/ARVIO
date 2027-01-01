import java.util.Properties
import java.net.URI
import java.security.MessageDigest
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.zip.GZIPInputStream
import java.util.zip.ZipInputStream
import com.google.firebase.crashlytics.buildtools.gradle.CrashlyticsExtension

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    // Kotlin 2.0+: Compose compiler is its own plugin, not a
    // `composeOptions.kotlinCompilerExtensionVersion` pin. Version tracks
    // Kotlin in the root build.gradle.kts.
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
    id("com.google.dagger.hilt.android")
    id("androidx.baselineprofile")
    id("com.google.android.libraries.mapsplatform.secrets-gradle-plugin")
    id("io.gitlab.arturbosch.detekt")
    kotlin("plugin.serialization")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
}

// On-device speech recognition for sync by hearing (sherpa-onnx, Apache-2.0). The AAR is ~50 MB, so it is downloaded once into libs/ (git-ignored)
// and verified instead of committed.
val sherpaOnnxVersion = "1.13.8"
val sherpaOnnxSha256 = "633c24321e06b1fe79feafa03ea16cbc0f8a286641e2da3559bac91bdb13bd96"
val sherpaOnnxAar = layout.projectDirectory.file("libs/sherpa-onnx-$sherpaOnnxVersion.aar")
val downloadSherpaOnnx = tasks.register("downloadSherpaOnnx") {
    val aar = sherpaOnnxAar.asFile
    inputs.property("version", sherpaOnnxVersion)
    inputs.property("sha256", sherpaOnnxSha256)
    outputs.file(aar)
    fun sha256(file: File): String = MessageDigest.getInstance("SHA-256")
        .digest(file.readBytes()).joinToString("") { byte -> "%02x".format(byte) }
    outputs.upToDateWhen { aar.isFile && sha256(aar) == sherpaOnnxSha256 }
    doLast {
        if (aar.isFile && sha256(aar) == sherpaOnnxSha256) return@doLast
        val url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/v$sherpaOnnxVersion/sherpa-onnx-$sherpaOnnxVersion.aar"
        logger.lifecycle("Downloading $url")
        aar.parentFile.mkdirs()
        val partial = File(aar.path + ".part")
        try {
            URI(url).toURL().openConnection().apply {
                connectTimeout = 30_000
                readTimeout = 60_000
            }.getInputStream().use { input -> partial.outputStream().use { output -> input.copyTo(output) } }
            check(sha256(partial) == sherpaOnnxSha256) { "Checksum mismatch for $url" }
            Files.move(partial.toPath(), aar.toPath(), StandardCopyOption.REPLACE_EXISTING)
        } finally {
            partial.delete()
        }
    }
}

// ARVIO+: the built-in torrent engine is seedpipe (Rust, Apache-2.0, github.com/lieranderl/seedpipe),
// the official static armeabi-v7a executable of the pinned release, shipped as an executable
// "native library" (lib/armeabi-v7a/libseedpipe.so) in the sideload flavor only; the Play flavor
// ships no torrent engine. The release tarball is downloaded once into the Gradle user home,
// checked against the release's SHA256SUMS value, and never committed. Its LICENSE, NOTICE and
// THIRD-PARTY-LICENSES go into the sideload assets under licenses/seedpipe/.
//
// The executable is then packed with UPX (pinned release, archive checked against its published
// SHA-256, `--best --lzma`): 9,892,936 -> 4,604,792 bytes, about 5 MB less on the device's disk
// once the lib is extracted. It stays an executable lib*.so in nativeLibraryDir, the one place
// Android lets an app exec from (W^X); the UPX stub unpacks in memory. UPX output is deterministic
// for a given UPX version, input and options, so the packed file must match seedpipePackedSha256
// or the build fails. UPX is GPLv2+ with an exception that leaves packed programs' licenses as-is.
// UPX ships Windows and Linux binaries only; on any other build host, or with -Parvio.upx=false,
// the stock executable is bundled instead (with a warning).
val seedpipeVersion = "1.10.1"
val seedpipeAsset = "seedpipe-$seedpipeVersion-android-armeabi-v7a.tar.gz"
val seedpipeSha256 = "9e967ad5f2e0afc98ae7c1af2c6366a1f467bb08e44f7272e3f24832df4f4e7b"
val seedpipeStockSha256 = "e920c9b952898110c33f5a6ee0582eac67e71ed0b2112f43e9c172b3d6553105"
val seedpipePackedSha256 = "b0cdf80c2210658f5befef5800b30f7bce83707a4a123be94e26ea6effcc88ed"
val upxVersion = "5.3.1"
val upxHostAsset: Pair<String, String>? = run {
    val os = System.getProperty("os.name").lowercase()
    val arch = System.getProperty("os.arch").lowercase()
    when {
        os.contains("windows") -> "upx-$upxVersion-win64.zip" to "9ff51d1646153b33e8c595b02a4f042fe76be6e7f0abcb752918373ac1f9af04"
        os.contains("linux") && (arch == "amd64" || arch == "x86_64") -> "upx-$upxVersion-amd64_linux.tar.xz" to "a559745c9de96101f77cab4a71c396556181b748fcade73e51cc5a6268dcecad"
        os.contains("linux") && (arch == "aarch64" || arch == "arm64") -> "upx-$upxVersion-arm64_linux.tar.xz" to "e227cff8f0458b9754c9fa8747d094237b34be0ad5466d6fc89d7cee542963a8"
        else -> null
    }
}
val seedpipeUpx = (findProperty("arvio.upx")?.toString() ?: "true").toBoolean() && upxHostAsset != null
val seedpipeDir = File(gradle.gradleUserHomeDir, "arvio-cache/seedpipe/$seedpipeVersion")
val seedpipeJniDir = File(seedpipeDir, if (seedpipeUpx) "jni-upx$upxVersion" else "jni")
val seedpipeAssetsDir = File(seedpipeDir, "assets")
val upxDir = File(gradle.gradleUserHomeDir, "arvio-cache/upx/$upxVersion")
val downloadSeedpipe = tasks.register("downloadSeedpipe") {
    inputs.property("version", seedpipeVersion)
    inputs.property("sha256", seedpipeSha256)
    inputs.property("upx", if (seedpipeUpx) upxVersion else "off")
    outputs.dir(seedpipeDir)
    fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { byte -> "%02x".format(byte) }
    }
    doLast {
        val exe = File(seedpipeJniDir, "armeabi-v7a/libseedpipe.so")
        val licenses = File(seedpipeAssetsDir, "licenses/seedpipe")
        val tarball = File(seedpipeDir, seedpipeAsset)
        val wanted = listOf("LICENSE", "NOTICE", "THIRD-PARTY-LICENSES.txt")
        val wantedExeSha = if (seedpipeUpx) seedpipePackedSha256 else seedpipeStockSha256
        if (!seedpipeUpx) logger.warn("downloadSeedpipe: bundling the unpacked seedpipe executable (UPX off or no UPX build for this host)")
        if (exe.isFile && sha256(exe) == wantedExeSha && wanted.all { File(licenses, it).isFile } &&
            tarball.isFile && sha256(tarball) == seedpipeSha256) return@doLast
        seedpipeDir.mkdirs()
        fun download(url: String, dest: File, expected: String) {
            logger.lifecycle("Downloading $url")
            val partial = File(dest.path + ".part")
            try {
                URI(url).toURL().openConnection().apply {
                    connectTimeout = 30_000
                    readTimeout = 120_000
                }.getInputStream().use { input -> partial.outputStream().use { output -> input.copyTo(output) } }
                check(sha256(partial) == expected) { "Checksum mismatch for $url" }
                Files.move(partial.toPath(), dest.toPath(), StandardCopyOption.REPLACE_EXISTING)
            } finally {
                partial.delete()
            }
        }
        if (!tarball.isFile || sha256(tarball) != seedpipeSha256) {
            download("https://github.com/lieranderl/seedpipe/releases/download/v$seedpipeVersion/$seedpipeAsset", tarball, seedpipeSha256)
        }
        // Minimal ustar reader: the release tarball holds one directory with the executable,
        // LICENSE, NOTICE, THIRD-PARTY-LICENSES.txt and README.md.
        exe.parentFile.mkdirs()
        licenses.mkdirs()
        var found = 0
        GZIPInputStream(tarball.inputStream().buffered()).use { tar ->
            val header = ByteArray(512)
            while (true) {
                if (tar.readNBytes(header, 0, 512) < 512 || header.all { it == 0.toByte() }) break
                val name = String(header, 0, 100, Charsets.US_ASCII).trimEnd('\u0000').substringAfterLast('/')
                val size = String(header, 124, 12, Charsets.US_ASCII).trim('\u0000', ' ').ifEmpty { "0" }.toLong(8)
                val type = header[156].toInt().toChar()
                val target = when {
                    type != '0' && type != '\u0000' -> null
                    name == "seedpipe" -> exe
                    name in wanted -> File(licenses, name)
                    else -> null
                }
                val data = tar.readNBytes(size.toInt())
                check(data.size.toLong() == size) { "Truncated $seedpipeAsset" }
                if (target != null) {
                    target.writeBytes(data)
                    found++
                }
                val pad = ((512 - size % 512) % 512).toInt()
                tar.readNBytes(pad)
            }
        }
        check(found == 1 + wanted.size) { "Unexpected contents in $seedpipeAsset" }
        check(sha256(exe) == seedpipeStockSha256) { "Unexpected seedpipe executable in $seedpipeAsset" }
        if (seedpipeUpx) {
            val (upxAsset, upxSha256) = upxHostAsset!!
            val windows = upxAsset.endsWith(".zip")
            val upx = File(upxDir, if (windows) "upx.exe" else "upx")
            val upxArchive = File(upxDir, upxAsset)
            if (!upx.isFile || !upxArchive.isFile || sha256(upxArchive) != upxSha256) {
                upxDir.mkdirs()
                if (!upxArchive.isFile || sha256(upxArchive) != upxSha256) {
                    download("https://github.com/upx/upx/releases/download/v$upxVersion/$upxAsset", upxArchive, upxSha256)
                }
                upx.delete()
                if (windows) {
                    ZipInputStream(upxArchive.inputStream().buffered()).use { zip ->
                        while (true) {
                            val entry = zip.nextEntry ?: break
                            if (entry.name.substringAfterLast('/') == "upx.exe") upx.outputStream().use { zip.copyTo(it) }
                        }
                    }
                } else {
                    // The Linux builds are .tar.xz, which the JDK cannot read; use the host's tar.
                    val tmp = File(upxDir, "x").apply { deleteRecursively(); mkdirs() }
                    val tar = ProcessBuilder("tar", "-xJf", upxArchive.path, "-C", tmp.path).inheritIO().start()
                    check(tar.waitFor() == 0) { "tar could not extract $upxAsset (needs xz)" }
                    tmp.walk().first { it.isFile && it.name == "upx" }.copyTo(upx, overwrite = true)
                    tmp.deleteRecursively()
                }
                check(upx.isFile) { "upx not found in $upxAsset" }
                upx.setExecutable(true)
            }
            val packed = File(exe.path + ".upx")
            packed.delete()
            val proc = ProcessBuilder(upx.path, "--best", "--lzma", "-q", "--no-progress", "-o", packed.path, exe.path)
                .redirectErrorStream(true).start()
            val out = proc.inputStream.bufferedReader().readText()
            check(proc.waitFor() == 0 && packed.isFile) { "UPX failed on libseedpipe.so:\n$out" }
            val packedSha = sha256(packed)
            check(packedSha == seedpipePackedSha256) {
                "UPX $upxVersion produced libseedpipe.so sha256 $packedSha, expected $seedpipePackedSha256"
            }
            Files.move(packed.toPath(), exe.toPath(), StandardCopyOption.REPLACE_EXISTING)
            logger.lifecycle("libseedpipe.so packed with UPX $upxVersion: ${exe.length()} bytes")
        }
        exe.setExecutable(true)
    }
}
tasks.named("preBuild") { dependsOn(downloadSeedpipe) }

val discordSdkAar = layout.projectDirectory.file("libs/discord_partner_sdk.aar").asFile
val hasDiscordSdk = discordSdkAar.isFile
val includeX86Abis = providers.gradleProperty("includeX86Abis")
    .orNull
    ?.toBooleanStrictOrNull() == true

// Robolectric normally downloads its Android jars from Maven Central while the tests run, with
// no retry: a single 429/5xx there failed whole test classes on CI (MusicPlaybackErrorTest, 7 Dec).
// Gradle fetches them instead (retried, and kept in the cached Gradle home), and the tests run
// Robolectric offline against that copy. Add a line here when a test asks for a new SDK level.
// One configuration per jar: these are versions of the same module, and in a single
// configuration Gradle's conflict resolution keeps only the newest (only sdk 33 arrived).
val robolectricAndroidAll: List<Configuration> = listOf(
    "9-robolectric-4913185-2-i4",   // sdk 28
    "11-robolectric-6757853-i4",    // sdk 30
    "12-robolectric-7732740-i4",    // sdk 31
    "13-robolectric-9030017-i4",    // sdk 33
    "14-robolectric-10818077-i4",   // sdk 34 (tests without an sdk in @Config)
).map { version ->
    configurations.create("robolectricAndroidAll${version.substringBefore('-')}") { isTransitive = false }.also {
        dependencies.add(it.name, "org.robolectric:android-all-instrumented:$version")
    }
}
val robolectricJarsDir = layout.buildDirectory.dir("robolectric-jars")
val syncRobolectricJars = tasks.register<Sync>("syncRobolectricJars") {
    robolectricAndroidAll.forEach { from(it) }
    into(robolectricJarsDir)
}

android {
    namespace = "com.arflix.tv"
    compileSdk = 36
    ndkVersion = "28.2.13676358"

    flavorDimensions += "distribution"

    defaultConfig {
        applicationId = "com.arvio.tv"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Fire TV devices can be as low as Android 7.1 (API 25) or lower depending on model/OS.
        minSdk = 23
        targetSdk = 36
        versionCode = 329
        versionName = "2.7"
        buildConfigField("String", "GITHUB_OWNER", "\"ProdigyV21\"")
        buildConfigField("String", "GITHUB_REPO", "\"ARVIO\"")
        buildConfigField("Boolean", "FEATURE_PLUGINS_ENABLED", "false")
        buildConfigField("Boolean", "PARTNER_MANAGEMENT_ENABLED", (providers.gradleProperty("partnerManagement").orNull == "true").toString())
        // Use the same resolution for generated values and release validation.
        buildConfigField("String", "TELEGRAM_API_ID", "\"${escapeBuildConfigString(localSecretValue("TELEGRAM_API_ID"))}\"")
        buildConfigField("String", "TELEGRAM_API_HASH", "\"${escapeBuildConfigString(localSecretValue("TELEGRAM_API_HASH"))}\"")
        // Public endpoint override for isolated preview testing; never a provider API key.
        buildConfigField("String", "SPORTS_METADATA_URL", "\"${escapeBuildConfigString(localSecretValue("SPORTS_METADATA_URL"))}\"")
        // Server that translates subtitles for ARVIO Premium accounts; it holds the AI key itself.
        buildConfigField("String", "PREMIUM_AI_URL", "\"${escapeBuildConfigString(localSecretValue("PREMIUM_AI_URL"))}\"")
        // Emergency Supabase cost guard. Keep high-volume public metadata and
        // idle realtime polling off Supabase unless explicitly re-enabled.
        buildConfigField("Boolean", "ENABLE_TMDB_EDGE_PROXY", "false")
        buildConfigField("Boolean", "ENABLE_TRAKT_EDGE_PROXY", "false")
        buildConfigField("Boolean", "ENABLE_REALTIME_CLOUD_SYNC", "true")
        buildConfigField("Boolean", "ENABLE_REALTIME_WATCH_SYNC", "false")
        buildConfigField("Boolean", "ENABLE_PERIODIC_CLOUD_PULL", "false")
        buildConfigField("Boolean", "ENABLE_NETLIFY_CLOUD_SYNC", "true")
        buildConfigField("Boolean", "ENABLE_SUPABASE_SYNC_MIRROR", "false")
        buildConfigField("Boolean", "DISCORD_RICH_PRESENCE_AVAILABLE", hasDiscordSdk.toString())
        buildConfigField(
            "String",
            "DISCORD_APPLICATION_ID",
            "\"${escapeBuildConfigString(localSecretValue("DISCORD_CLIENT_ID"))}\""
        )
        buildConfigField(
            "String",
            "NETLIFY_BACKEND_URL",
            "\"${escapeBuildConfigString(localSecretValue("NETLIFY_BACKEND_URL"))}\""
        )
        buildConfigField(
            "String",
            "APP_ANON_KEY",
            "\"${escapeBuildConfigString(localSecretValue("APP_ANON_KEY").ifBlank { localSecretValue("SUPABASE_ANON_KEY") })}\""
        )


        // Keep release downloads ARM-universal by default. Developers can add x86
        // emulator support with -PincludeX86Abis=true without changing this file.
        ndk {
            abiFilters += buildList {
                // TV-port build: Chromecast with Google TV (sabrina) runs a 32-bit userland,
                // so ship armeabi-v7a only (much smaller APK). -PincludeArm64=true adds arm64.
                add("armeabi-v7a")
                if (project.findProperty("includeArm64")?.toString() == "true") add("arm64-v8a")
                if (includeX86Abis) {
                    addAll(listOf("x86", "x86_64"))
                }
            }
        }

        if (hasDiscordSdk) {
            externalNativeBuild {
                cmake {
                    arguments += "-DANDROID_STL=c++_shared"
                    arguments += "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON"
                }
            }
        }

        vectorDrawables {
            useSupportLibrary = true
        }

        // Enable R8 full mode for better optimization
        proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
    }

    productFlavors {
        create("play") {
            dimension = "distribution"
            // Automatic Play protection requires Android 7.0 or newer.
            minSdk = 24
            buildConfigField("Boolean", "SELF_UPDATE_ENABLED", "false")
            buildConfigField("Boolean", "FEATURE_PLUGINS_ENABLED", "false")
            // The initial Sync by Hearing rollout is limited to sideload builds.
            buildConfigField("Boolean", "AUDIO_SYNC_AVAILABLE", "false")
            // Searching YouTube from Search is a sideload-only feature (YouTube API policies).
            buildConfigField("Boolean", "YOUTUBE_SEARCH_AVAILABLE", "false")
            // No data-sync foreground service on Play (needs a Play Console declaration).
            buildConfigField("Boolean", "RECORDING_FOREGROUND_SERVICE", "false")
            // Offline viewing (saving titles to the device) is sideload-only; Play has no downloader.
            buildConfigField("Boolean", "OFFLINE_DOWNLOADS_AVAILABLE", "false")
        }
        create("sideload") {
            dimension = "distribution"
            buildConfigField("Boolean", "SELF_UPDATE_ENABLED", "true")
            buildConfigField("Boolean", "FEATURE_PLUGINS_ENABLED", "true")
            buildConfigField("Boolean", "AUDIO_SYNC_AVAILABLE", "true")
            buildConfigField("Boolean", "YOUTUBE_SEARCH_AVAILABLE", "true")
            buildConfigField("Boolean", "RECORDING_FOREGROUND_SERVICE", "true")
            buildConfigField("Boolean", "OFFLINE_DOWNLOADS_AVAILABLE", "true")
            // Sideload keeps the original keep-everything R8 rules; Play optimizes app code.
            proguardFile("proguard-sideload-keep.pro")
        }
    }

    // Release signing configuration
    // To set up: create keystore.properties in project root with:
    //   storeFile=path/to/your.keystore
    //   storePassword=your_store_password
    //   keyAlias=your_key_alias
    //   keyPassword=your_key_password
    signingConfigs {
        create("release") {
            val keystorePropertiesFile = rootProject.file("keystore.properties")
            if (keystorePropertiesFile.exists()) {
                val keystoreProperties = Properties()
                keystoreProperties.load(keystorePropertiesFile.inputStream())
                storeFile = file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
            }
        }
    }


    buildTypes {
        release {
            // Full release optimization for TV smoothness.
            isMinifyEnabled = true
            isShrinkResources = true
            // Use release signing if configured, otherwise fall back to debug
            val releaseSigningConfig = signingConfigs.findByName("release")
            signingConfig = if (releaseSigningConfig?.storeFile != null) {
                releaseSigningConfig
            } else {
                signingConfigs.getByName("debug")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )

            // Optimization flags
            isDebuggable = false
            isJniDebuggable = false
            renderscriptOptimLevel = 3

            // Build config fields for release
            buildConfigField("Boolean", "ENABLE_CRASH_REPORTING", "true")
            configure<CrashlyticsExtension> {
                nativeSymbolUploadEnabled = true
            }
        }

        debug {
            isMinifyEnabled = false
            isDebuggable = true
            // applicationIdSuffix = ".debug" // Disabled to preserve settings between debug/release
            versionNameSuffix = "-debug"

            // Build config fields for debug
            buildConfigField("Boolean", "ENABLE_CRASH_REPORTING", "false")
        }

        // Isolated telemetry verification; test controls never enter a release APK.
        create("diagnostics") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".beta"
            versionNameSuffix = "-diagnostics"
            matchingFallbacks += "debug"
            buildConfigField("Boolean", "ENABLE_CRASH_REPORTING", "true")
        }

        // Beta build: release-grade optimizations in a separate package so it
        // can be tested alongside the Play Store installation.
        create("staging") {
            initWith(getByName("release"))
            applicationIdSuffix = ".beta"
            versionNameSuffix = "-beta"
            val releaseSigningConfig = signingConfigs.findByName("release")
            signingConfig = if (releaseSigningConfig?.storeFile != null) {
                releaseSigningConfig
            } else {
                signingConfigs.getByName("debug")
            }
            isDebuggable = false
            isJniDebuggable = false

            buildConfigField("Boolean", "ENABLE_CRASH_REPORTING", "true")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all { test ->
                // One test JVM runs the whole suite (3,400+ tests), and Robolectric keeps a loaded
                // Android environment per SDK level in it. Gradle's default 512 MB test heap is too
                // tight for that: CI intermittently died with an OutOfMemoryError in
                // ShadowArscApkAssets (FrameRateUtilsTest) while every other test passed.
                test.maxHeapSize = "2g"
                test.dependsOn(syncRobolectricJars)
                test.systemProperty("robolectric.offline", "true")
                test.systemProperty("robolectric.dependency.dir", robolectricJarsDir.get().asFile.absolutePath)
            }
        }
    }

    sourceSets {
        getByName("main") {
            java.srcDir("src/main/tdlib-java")
            // Vendored media3 1.9.0 Matroska extractor with Dolby Vision P7 sample hooks
            // (see dvmkv/package-info.java for the re-vendoring procedure on media3 bumps).
            java.srcDir("src/main/dvmkv-java")
            // Vendored media3 1.9.0 TS extractor that keeps every DVB subtitle stream in HLS
            // (see iptvts/package-info.java for the re-vendoring procedure on media3 bumps).
            java.srcDir("src/main/iptvts-java")
            res.srcDir("src/main/res-player")
            // The default collections (ArvioCollections), one file for the app and the web app.
            resources.srcDir(rootProject.file("web/lib/shared"))
        }
        // ARVIO+: the built-in seedpipe engine and its licenses, sideload only (see downloadSeedpipe).
        getByName("sideload") {
            jniLibs.srcDir(seedpipeJniDir)
            assets.srcDir(seedpipeAssetsDir)
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
        prefab = hasDiscordSdk
    }

    packaging {
        resources {
            excludes += "/META-INF/versions/9/OSGI-INF/MANIFEST.MF"
            excludes += setOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "/META-INF/LICENSE*",
                "/META-INF/NOTICE*",
                "META-INF/versions/9/OSGI-INF/MANIFEST.MF",
            )
        }
        jniLibs {
            // ARVIO+: libseedpipe.so is an executable, so native libs must be extracted to disk
            // (Android only lets an app exec files from its native library dir).
            useLegacyPackaging = true
            // Already stripped by the seedpipe release and UPX-packed; stripping would break the packed file.
            keepDebugSymbols += "**/libseedpipe.so"
            // sherpa-onnx's JNI library only needs libonnxruntime; its C/C++ API libraries are unused.
            excludes += setOf("lib/*/libsherpa-onnx-c-api.so", "lib/*/libsherpa-onnx-cxx-api.so")
        }
    }

    if (hasDiscordSdk) {
        externalNativeBuild {
            cmake {
                path = file("src/main/cpp/CMakeLists.txt")
                version = "3.22.1"
            }
        }
    }

    baselineProfile {
        mergeIntoMain = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

// Kotlin 2.0+ Compose compiler plugin config. The stability config file
// is the same as before — marks domain models as stable to avoid
// unnecessary recompositions — but fed through a first-class plugin
// extension instead of a raw -P freeCompilerArg.
composeCompiler {
    stabilityConfigurationFile = rootProject.layout.projectDirectory
        .file("app/compose_stability_config.conf")
}

// KSP configuration for Hilt
ksp {
    arg("dagger.fastInit", "enabled")
    arg("dagger.formatGeneratedSource", "disabled")
    arg("dagger.hilt.android.internal.disableAndroidSuperclassValidation", "true")
}

    // Kotlin 2.3.0 emits class metadata v2.3.0, which Hilt 2.57's bundled
    // kotlin-metadata-jvm (max v2.2.0) cannot read — hiltJavaCompile fails with
    // "Provided Metadata instance has version 2.3.0". Force the reader library to
    // 2.3.0 on every configuration (incl. Hilt's annotation-processor classpath) so
    // Hilt 2.57 can process Kotlin 2.3.0 metadata without moving to Hilt 2.59 (AGP 9).
    configurations.all {
        resolutionStrategy {
            force("org.jetbrains.kotlin:kotlin-metadata-jvm:2.3.0")
            force("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.10.2")
            force("org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm:1.10.2")
            force("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
        }
    }

    dependencies {
    // Discord Partner SDK is licensed separately and intentionally not committed.
    if (hasDiscordSdk) {
        implementation(files(discordSdkAar))
    } else {
        logger.warn("Discord Partner SDK AAR not found. Discord Rich Presence will be unavailable.")
    }

    // Gson explicit pin to keep `JsonParser`/AST extension API stable with current sources.
    implementation("com.google.code.gson:gson:2.10.1")

    // Cast / Chromecast support
    implementation("androidx.mediarouter:mediarouter:1.7.0")
    implementation("com.google.android.gms:play-services-cast-framework:22.2.0")

    // Core library desugaring for Java 8+ APIs
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.0.4")

    // Nullness annotations used by the vendored media3 Matroska extractor (src/main/dvmkv-java).
    compileOnly("org.checkerframework:checker-qual:3.43.0")

    // Core Android
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.core:core-splashscreen:1.0.1")  // Android 12+ Splash Screen
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    // Provides collectAsStateWithLifecycle — pauses Flow collection while the
    // screen is off so we don't drive recompositions on invisible UI.
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.activity:activity:1.10.0")
    implementation("androidx.activity:activity-ktx:1.10.0")
    implementation("androidx.activity:activity-compose:1.10.0")

    // Compose BOM. The app used to stay on 2024.06 because tv-foundation
    // 1.0.0-alpha11 crashed (invalid slot table on D-pad) with newer runtimes.
    // tv-foundation is gone now: lists are the standard Compose lazy lists with
    // TvPivotScroll (ui/focus) providing the TV pivot scrolling.
    implementation(platform("androidx.compose:compose-bom:2026.05.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.animation:animation")
    implementation("dev.chrisbanes.haze:haze:0.7.3")

    // Compose for TV - Core TV components
    // Compose for TV components (tv-foundation's lazy lists are replaced by the
    // standard ones, see TvPivotScroll).
    implementation("androidx.tv:tv-material:1.1.0")

    // Navigation
    implementation("androidx.navigation:navigation-compose:2.8.9")

    // Hilt for DI — 2.57 (last stable for AGP 8.x). 2.59's Gradle plugin demands
    // AGP 9 + Gradle 9.1 and is broken there (dagger#5099). androidx.hilt is held at
    // stable 1.2.0 below so hilt-work doesn't drag dagger back up to 2.59.
    implementation("com.google.dagger:hilt-android:2.57")
    ksp("com.google.dagger:hilt-compiler:2.57")
    implementation("androidx.hilt:hilt-navigation-compose:1.2.0")

    // Leanback (TV compliance, browse fragments if needed)
    implementation("androidx.leanback:leanback:1.1.0-rc02")
    implementation("androidx.tvprovider:tvprovider:1.1.0")

    // ExoPlayer / Media3 for video playback
    val media3Version = "1.9.0"
    implementation("androidx.media3:media3-exoplayer:$media3Version")
    implementation("androidx.media3:media3-exoplayer-hls:$media3Version")
    implementation("androidx.media3:media3-exoplayer-dash:$media3Version")
    implementation("androidx.media3:media3-datasource-okhttp:$media3Version")
    implementation("androidx.media3:media3-effect:$media3Version") {
        exclude(group = "org.jetbrains.kotlinx", module = "kotlinx-coroutines-guava")
    }
    implementation("androidx.media3:media3-inspector:$media3Version") {
        // Inspector's optional Kotlin Future adapter pulls Coroutines 1.9 into this app, while
        // ARVIO's Ktor stack is intentionally pinned to 1.7.3. FrameExtractor is Java/Guava-based
        // and does not need that adapter.
        exclude(group = "org.jetbrains.kotlinx", module = "kotlinx-coroutines-guava")
    }
    implementation("androidx.media3:media3-ui:$media3Version")
    implementation("androidx.media3:media3-session:$media3Version")
    implementation("androidx.media3:media3-common:$media3Version")
    // FFmpeg extension for software decoding of DTS/TrueHD/Atmos/HEVC/DV.
    // This version's ARM64 ELF load segments are 16 KB aligned. Both distributions need
    // software audio decoding on TVs without a compatible hardware decoder/output route.
    implementation("org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1")

    // Networking - Retrofit + OkHttp
    implementation("com.squareup.retrofit2:retrofit:2.9.0")
    implementation("com.squareup.retrofit2:converter-gson:2.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")
    // Cloudstream/NiceHttp require OkHttp 5; its Android initializer is flavor-specific.
    add("sideloadImplementation", "com.squareup.okhttp3:okhttp:5.3.2")
    add("sideloadImplementation", "com.squareup.okhttp3:logging-interceptor:5.3.2")
    add("sideloadImplementation", "com.squareup.okhttp3:okhttp-dnsoverhttps:5.3.2")
    implementation("com.squareup.moshi:moshi:1.15.1")
    implementation("com.squareup.moshi:moshi-kotlin:1.15.1")

    // HTML parsing for catalog discovery.
    implementation("org.jsoup:jsoup:1.17.2")

    // XZ-compressed XMLTV guides (.xml.xz). XZ for Java, 0BSD licence.
    implementation("org.tukaani:xz:1.10")

    // Coroutines
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")

    // Image loading - Coil
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("io.coil-kt:coil-gif:2.7.0")
    implementation("io.coil-kt:coil-svg:2.7.0")
    implementation("androidx.palette:palette-ktx:1.0.0")
    implementation("com.google.zxing:core:3.5.3")

    // Supabase (optional - for cloud sync)
    implementation("io.github.jan-tennert.supabase:postgrest-kt:2.0.4")
    implementation("io.github.jan-tennert.supabase:gotrue-kt:2.0.4")
    // Ktor 2.3.12+ removes an internal-coroutines ABI dependency that crashes
    // the Telegram proxy with the coroutines version required by Firebase Sessions.
    implementation(platform("io.ktor:ktor-bom:2.3.13"))
    implementation("io.ktor:ktor-client-android:2.3.13")
    // Ktor server modules used by Telegram streaming proxy
    implementation("io.ktor:ktor-server-core:2.3.13")
    implementation("io.ktor:ktor-server-cio:2.3.13")
    implementation("io.ktor:ktor-server-call-logging:2.3.13")
    implementation("io.ktor:ktor-server-host-common:2.3.13")

    // DataStore for preferences
    implementation("androidx.datastore:datastore-preferences:1.0.0")

    // Google Sign-In / Credential Manager for TV
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")

    // Google Play In-App Review (Play build only; the APK build has a no-op InAppReview).
    add("playImplementation", "com.google.android.play:review:2.0.2")

    // WorkManager for background sync
    implementation("androidx.work:work-runtime-ktx:2.9.0")
    // Stable 1.2.0: the 1.4.0-rc01 RC depends on dagger Hilt 2.59 and forces the whole
    // graph onto the AGP-9-only (and currently broken) 2.59. 1.2.0 works with Hilt 2.57.
    implementation("androidx.hilt:hilt-work:1.2.0")
    ksp("androidx.hilt:hilt-compiler:1.2.0")

    // Profile installer for baseline profiles
    implementation("androidx.profileinstaller:profileinstaller:1.3.1")

    // Performance instrumentation
    implementation("androidx.metrics:metrics-performance:1.0.0-alpha04")
    implementation("androidx.tracing:tracing-ktx:1.2.0")

    // Debug tools
    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")

    // Firebase Crashlytics - optional, works when google-services.json is present
    // BoM 35 raises minSdk to 24; retain support for existing API 23 sideload devices.
    implementation(platform("com.google.firebase:firebase-bom:34.14.1"))
    implementation("com.google.firebase:firebase-crashlytics")
    implementation("com.google.firebase:firebase-crashlytics-ndk")
    implementation("com.google.firebase:firebase-analytics")

    baselineProfile(project(":benchmark"))

    // YouTube player for the Home billboard trailer (official IFrame API wrapper)
    implementation("com.pierfrancescosoffritti.androidyoutubeplayer:core:13.0.0") {
        exclude(group = "androidx.lifecycle")
    }

    // NanoHTTPD – lightweight HTTP server for QR-based AI key setup
    implementation("org.nanohttpd:nanohttpd:2.3.1")

    // Plugin system dependencies (Sideload flavor only)
    add("sideloadImplementation", files("libs/quickjs-kt-android-1.0.5-arvio.aar"))
    add("sideloadImplementation", "com.fasterxml.jackson.core:jackson-databind:2.17.0")
    add("sideloadImplementation", "com.fasterxml.jackson.module:jackson-module-kotlin:2.17.0")
    add("sideloadImplementation", "com.github.Blatzar:NiceHttp:0.4.11")
    // The 2.5.3 ARM64 binary has a 4 KB RELRO boundary inside a writable segment.
    add("sideloadImplementation", "org.conscrypt:conscrypt-android:2.6.3")
    add("sideloadImplementation", "com.github.recloudstream.cloudstream:library-android:v4.7.0") {
        exclude(group = "org.mozilla", module = "rhino")
    }
    add("sideloadImplementation", "org.mozilla:rhino:1.8.1")
    add("sideloadImplementation", "com.google.re2j:re2j:1.8")
    add("sideloadImplementation", "org.webjars.npm:crypto-js:4.2.0")

    // Unit Testing
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    add("testSideloadImplementation", "com.squareup.okhttp3:mockwebserver:5.3.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
    testImplementation("io.mockk:mockk:1.13.8")
    testImplementation("app.cash.turbine:turbine:1.0.0")  // Flow testing
    testImplementation("com.google.truth:truth:1.1.5")    // Better assertions
    testImplementation("org.robolectric:robolectric:4.11.1")  // Android mocking
    // Compose UI tests on the JVM (Robolectric) for D-pad focus and scrolling.
    testImplementation(platform("androidx.compose:compose-bom:2026.05.01"))
    testImplementation("androidx.compose.ui:ui-test-junit4")
    testImplementation("androidx.compose.ui:ui-test-manifest")

    // Android Instrumented Testing
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.05.01"))
    androidTestImplementation("androidx.test.ext:junit:1.1.5")
    androidTestImplementation("androidx.test:core-ktx:1.5.0")
    androidTestImplementation("androidx.test:runner:1.5.2")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.1")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.2.0")
    androidTestImplementation("io.mockk:mockk-android:1.13.8")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:5.3.2")
    androidTestImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}

secrets {
    // Secrets file to read from
    propertiesFileName = "secrets.properties"

    // Default file with placeholder values (for CI/new developers)
    defaultPropertiesFileName = "secrets.defaults.properties"

    // Ignore missing keys to allow builds without secrets file
    ignoreList.add("sdk.*")
    ignoreList.add("APP_ANON_KEY")
    ignoreList.add("SIMKL_CLIENT_SECRET")
    ignoreList.add("SENTRY_DSN")
    ignoreList.add("TELEGRAM_API_ID")
    ignoreList.add("TELEGRAM_API_HASH")
}

fun localSecretValue(name: String): String {
    val secretsFile = rootProject.file("secrets.properties")
    if (secretsFile.exists()) {
        val properties = Properties()
        secretsFile.readText(Charsets.UTF_8).removePrefix("\uFEFF").reader().use { properties.load(it) }
        properties.getProperty(name)?.trim()?.takeIf { it.isNotBlank() }?.let { return it }
    }
    providers.gradleProperty(name).orNull?.trim()?.takeIf { it.isNotBlank() }?.let { return it }
    providers.environmentVariable(name).orNull?.trim()?.takeIf { it.isNotBlank() }?.let { return it }
    val defaultsFile = rootProject.file("secrets.defaults.properties")
    if (defaultsFile.exists()) {
        val properties = Properties()
        defaultsFile.readText(Charsets.UTF_8).removePrefix("\uFEFF").reader().use { properties.load(it) }
        properties.getProperty(name)?.trim()?.takeIf { it.isNotBlank() }?.let { return it }
    }
    return ""
}

fun escapeBuildConfigString(value: String): String =
    value
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")

val validateReleaseCloudSecrets = tasks.register("validateReleaseCloudSecrets") {
    doLast {
        val appAnonKey = localSecretValue("APP_ANON_KEY").ifBlank { localSecretValue("SUPABASE_ANON_KEY") }
        val supabaseUrl = localSecretValue("SUPABASE_URL")
        val traktClientId = localSecretValue("TRAKT_CLIENT_ID")
        val traktClientSecret = localSecretValue("TRAKT_CLIENT_SECRET")
        val telegramApiId = localSecretValue("TELEGRAM_API_ID").toIntOrNull() ?: 0
        val telegramApiHash = localSecretValue("TELEGRAM_API_HASH")
        require(telegramApiId > 0 && telegramApiHash.matches(Regex("[a-fA-F0-9]{32}"))) {
            "Release builds require valid TELEGRAM_API_ID and TELEGRAM_API_HASH values. " +
                "Refusing to ship an official build with Telegram disabled."
        }
        val supabaseHost = supabaseUrl.substringAfter("://", missingDelimiterValue = "").substringBefore('/')
        val hasValidSupabaseUrl =
            (supabaseUrl.startsWith("https://") || supabaseUrl.startsWith("http://")) &&
                supabaseHost.contains('.') &&
                '*' !in supabaseUrl
        require(hasValidSupabaseUrl) {
            "Release builds require a valid HTTP(S) SUPABASE_URL " +
                "(length=${supabaseUrl.length}, http=${supabaseUrl.startsWith("http")}, " +
                "hostPresent=${supabaseHost.isNotBlank()}, hostHasDot=${supabaseHost.contains('.')}, redacted=${'*' in supabaseUrl})."
        }
        require(
            appAnonKey.length > 40 &&
                !appAnonKey.equals("your-supabase-anon-key", ignoreCase = true) &&
                !appAnonKey.startsWith("your-", ignoreCase = true)
        ) {
            "Release builds require a real APP_ANON_KEY in secrets.properties, Gradle properties, or the environment."
        }
        require(
            traktClientId.length > 20 &&
                !traktClientId.startsWith("your-", ignoreCase = true) &&
                traktClientSecret.length > 20 &&
                !traktClientSecret.startsWith("your-", ignoreCase = true)
        ) {
            "Release builds require real TRAKT_CLIENT_ID and TRAKT_CLIENT_SECRET values."
        }
    }
}

tasks.configureEach {
    if (name in setOf(
            "prePlayReleaseBuild",
            // Personal sideload builds (no official keys) may build release; official play/staging still validate.
            "prePlayStagingBuild",
            "preSideloadStagingBuild"
        )
    ) {
        dependsOn(validateReleaseCloudSecrets)
    }
}


detekt {
    // Configuration file
    config.setFrom(files("$rootDir/config/detekt/detekt.yml"))

    // Baseline file for existing issues (generated with ./gradlew detektBaseline)
    baseline = file("$rootDir/config/detekt/baseline.xml")

    // Build upon default ruleset
    buildUponDefaultConfig = true

    // Run detekt on all source sets
    source.setFrom(
        files(
            "src/main/kotlin",
            "src/main/java"
        )
    )

    // Parallel execution
    parallel = true

    // Don't fail build on issues (use baseline instead)
    ignoreFailures = true
}


kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // Sync by hearing: on-device speech recognition (see sherpaOnnxAar above).
    // Sideload only: the Play build has no sync by hearing (see AUDIO_SYNC_AVAILABLE).
    "sideloadImplementation"(files(sherpaOnnxAar).builtBy(downloadSherpaOnnx))
    ksp("org.jetbrains.kotlin:kotlin-metadata-jvm:2.3.0")
    annotationProcessor("org.jetbrains.kotlin:kotlin-metadata-jvm:2.3.0")

    // Plugin system dependencies (Sideload flavor only)
    add("sideloadImplementation", files("libs/quickjs-kt-android-1.0.5-arvio.aar"))
    add("sideloadImplementation", "com.fasterxml.jackson.core:jackson-databind:2.17.0")
    add("sideloadImplementation", "com.fasterxml.jackson.module:jackson-module-kotlin:2.17.0")
    add("sideloadImplementation", "com.github.Blatzar:NiceHttp:0.4.11")
    add("sideloadImplementation", "com.github.recloudstream.cloudstream:library-android:v4.7.0") {
        exclude(group = "org.mozilla", module = "rhino")
    }
    add("sideloadImplementation", "org.webjars.npm:crypto-js:4.2.0")
    
    // Runtime helpers used by the sideload plugin extractor stack.
    add("sideloadImplementation", "org.mozilla:rhino:1.8.1")
    add("sideloadImplementation", "com.google.re2j:re2j:1.8")
}


