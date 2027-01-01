package com.arflix.tv.p2p

import android.content.Context
import android.util.Log
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * ARVIO+ built-in torrent engine: seedpipe (Rust, Apache-2.0, github.com/lieranderl/seedpipe),
 * the official static armeabi-v7a executable shipped as lib/<abi>/libseedpipe.so in sideload
 * builds only (the Play build has no binary, so [isBundled] is false there and nothing runs).
 *
 * Runs as a child process: `seedpipe serve --listen 127.0.0.1:[PORT]` (7374: off seedpipe's own
 * default 7373, which the Seedpipe TV app uses, and off TorrServer's 8090/8091), with its state
 * in filesDir/seedpipe and a small RAM cache (tv profile, 24 MiB, no burst, 30 peers). No token:
 * it listens on loopback only, where seedpipe admits management without one. It is started only
 * while "P2P torrents" is on, restarted when it dies while wanted, and stopped when P2P is turned
 * off or the task is removed; Android kills it with the app's process group when the app is killed.
 * Readiness is GET /healthz. Licenses: assets/licenses/seedpipe/ (sideload).
 */
object SeedpipeEngine {
    const val PORT = 7374
    const val BASE_URL = "http://127.0.0.1:$PORT"
    private const val TAG = "ArvioSeedpipe"
    private const val LIB_NAME = "libseedpipe.so"
    /** RAM payload cache; the TVs have 1-2 GB RAM and little storage. */
    private const val CACHE = "24MiB"
    private const val PEERS = "30"
    private const val MAX_RESTARTS_PER_MINUTE = 5
    private const val MAX_LOG_LINES = 400

    private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "seedpipe-ctl").apply { isDaemon = true } }
    private val lock = Any()

    @Volatile private var appContext: Context? = null
    @Volatile private var process: Process? = null
    @Volatile private var wanted = false
    private val restartTimes = java.util.ArrayDeque<Long>()

    fun init(context: Context) {
        if (appContext == null) appContext = context.applicationContext ?: context
    }

    /** True when this APK carries the engine for the device's ABI (sideload, armeabi-v7a). */
    fun isBundled(): Boolean = appContext?.let { binary(it).isFile } ?: false

    private fun binary(context: Context): File = File(context.applicationInfo.nativeLibraryDir, LIB_NAME)

    /** Start the engine (no-op when it is already up). Returns at once; work runs off the main thread. */
    fun start() {
        wanted = true
        worker.execute { ensureRunning() }
    }

    /** Stop the engine and any orphan of an earlier app process still holding the port. */
    fun stop() {
        wanted = false
        worker.execute {
            val p = synchronized(lock) { process.also { process = null } }
            if (p != null) {
                Log.i(TAG, "stopping engine")
                runCatching { p.destroy() }
            }
            // An engine left over from an earlier process: ask it to exit (loopback management).
            if (healthy(400)) runCatching { httpPost("$BASE_URL/api/v1/shutdown", 1000) }
        }
    }

    /**
     * Blocking: make sure the engine is wanted and running, then wait until /healthz answers.
     * Call off the main thread. Returns false when it isn't bundled or didn't come up in time.
     */
    fun awaitReady(timeoutMs: Long): Boolean {
        if (appContext == null || !isBundled()) return false
        if (healthy(800)) return true
        start()
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            Thread.sleep(300)
            if (healthy(800)) return true
        }
        Log.w(TAG, "engine not ready after ${timeoutMs} ms")
        return false
    }

    fun isRunning(): Boolean = healthy(800)

    private fun ensureRunning() {
        if (!wanted) return
        val ctx = appContext ?: return
        synchronized(lock) {
            val running = process
            if (running != null && isAlive(running)) return
        }
        // An engine from an earlier app process may still hold the port: adopt it.
        if (healthy(600)) return
        val bin = binary(ctx)
        if (!bin.isFile) {
            Log.w(TAG, "engine not bundled for this ABI: ${bin.absolutePath}")
            return
        }
        val home = File(ctx.filesDir, "seedpipe").apply { mkdirs() }
        val state = File(home, "state").apply { mkdirs() }
        val pb = ProcessBuilder(
            bin.absolutePath, "serve",
            "--listen", "127.0.0.1:$PORT",
            "--state-dir", state.absolutePath,
            "--profile", "tv",
            "--cache", CACHE,
            "--cache-burst", "off",
            "--peer-target", PEERS,
        ).directory(home).redirectErrorStream(true)
        val env = pb.environment()
        // Keep every per-user path (config, state, logs) inside app storage.
        env["HOME"] = home.absolutePath
        env["XDG_CONFIG_HOME"] = File(home, "config").absolutePath
        env["XDG_STATE_HOME"] = state.absolutePath
        env["XDG_DATA_HOME"] = File(home, "data").absolutePath
        env["XDG_CACHE_HOME"] = ctx.cacheDir.absolutePath
        env["TMPDIR"] = ctx.cacheDir.absolutePath
        env.remove("SEEDPIPE_TOKEN")
        val p = try {
            pb.start()
        } catch (t: Throwable) {
            Log.e(TAG, "engine failed to start", t)
            return
        }
        synchronized(lock) { process = p }
        Log.i(TAG, "engine started on $BASE_URL")
        Thread({
            var lines = 0
            runCatching {
                p.inputStream.bufferedReader().forEachLine { line ->
                    if (lines++ < MAX_LOG_LINES) Log.i(TAG, line.take(300))
                }
            }
        }, "seedpipe-out").apply { isDaemon = true }.start()
        Thread({
            val code = runCatching { p.waitFor() }.getOrDefault(-1)
            onExit(p, code)
        }, "seedpipe-watch").apply { isDaemon = true }.start()
    }

    private fun onExit(p: Process, code: Int) {
        val restart = synchronized(lock) {
            if (process !== p) return
            process = null
            if (!wanted) return
            val now = System.currentTimeMillis()
            while (restartTimes.isNotEmpty() && now - restartTimes.peekFirst()!! > 60_000) restartTimes.pollFirst()
            if (restartTimes.size >= MAX_RESTARTS_PER_MINUTE) {
                Log.e(TAG, "engine exited ($code); too many restarts, waiting for the next play")
                restartTimes.clear()
                false
            } else {
                restartTimes.addLast(now)
                true
            }
        }
        Log.w(TAG, "engine exited ($code)${if (restart) ", restarting" else ""}")
        if (restart) {
            worker.execute {
                Thread.sleep(1500)
                ensureRunning()
            }
        }
    }

    private fun isAlive(p: Process): Boolean = try {
        p.exitValue()
        false
    } catch (_: IllegalThreadStateException) {
        true
    }

    private fun healthy(timeoutMs: Int): Boolean = runCatching {
        httpGet("$BASE_URL/healthz", timeoutMs)?.trim() == "ok"
    }.getOrDefault(false)

    private fun httpGet(url: String, timeoutMs: Int): String? {
        val conn = URL(url).openConnection() as HttpURLConnection
        return try {
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            if (conn.responseCode in 200..299) conn.inputStream.bufferedReader().use { it.readText() } else null
        } finally {
            conn.disconnect()
        }
    }

    private fun httpPost(url: String, timeoutMs: Int): Int {
        val conn = URL(url).openConnection() as HttpURLConnection
        return try {
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setFixedLengthStreamingMode(0)
            conn.outputStream.close()
            conn.responseCode
        } finally {
            conn.disconnect()
        }
    }
}
