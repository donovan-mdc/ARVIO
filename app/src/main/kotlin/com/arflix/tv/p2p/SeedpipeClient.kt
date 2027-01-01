package com.arflix.tv.p2p

import android.util.Log
import com.arflix.tv.data.repository.TorrentSwarmStats
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * ARVIO+ native client for the built-in seedpipe engine ([SeedpipeEngine], 127.0.0.1:7374).
 *
 * One call turns a torrent link into a playable URL: POST /api/v1/play {"link":...,"file":n}
 * registers the torrent (waiting for a magnet's metadata), picks the file (the given Stremio
 * fileIdx, else seedpipe's own choice: the film / next episode, or the largest file) and starts
 * warming it. The returned signed `url` is a plain byte-range HTTP stream for the player.
 * Swarm stats for the loading screen come from GET /api/v1/torrents/{ih}/status.
 * Loopback only, so no token is sent (seedpipe admits management on loopback without one).
 */
object SeedpipeClient {
    private const val TAG = "ArvioSeedpipe"
    private val JSON = "application/json".toMediaType()

    /** The play result the player needs. */
    data class Play(val url: String, val infoHash: String, val fileIndex: Int, val fileName: String)

    private val HEX40 = Regex("^[0-9a-fA-F]{40}$")
    private val B32 = Regex("^[A-Za-z2-7]{32}$")

    /** A 40-hex info hash for a hex or base32 btih, else null. */
    fun toHexInfoHash(raw: String?): String? {
        val h = raw?.trim()?.removePrefix("urn:btih:")?.removePrefix("btih:").orEmpty()
        if (HEX40.matches(h)) return h.lowercase()
        if (!B32.matches(h)) return null
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val out = StringBuilder(40)
        var buffer = 0L
        var bits = 0
        for (c in h.uppercase()) {
            buffer = (buffer shl 5) or alphabet.indexOf(c).toLong()
            bits += 5
            while (bits >= 8) {
                bits -= 8
                out.append(String.format("%02x", ((buffer shr bits) and 0xff).toInt()))
            }
        }
        return out.toString().takeIf { it.length == 40 }
    }

    /**
     * Blocking (call on an IO thread). POST /api/v1/play, retrying a 503 (magnet still resolving,
     * the retry joins the same add) while [budgetMs] lasts, then spends what is left of the budget
     * (at most [prebufferMaxMs]) waiting for the start of the file to be warm so playback starts
     * without an immediate stall. Null when seedpipe could not play it in time.
     */
    fun play(
        baseClient: OkHttpClient,
        link: String,
        fileIdx: Int?,
        budgetMs: Long,
        prebufferMaxMs: Long = 20_000L,
    ): Play? {
        val deadline = System.currentTimeMillis() + budgetMs
        val body = JSONObject().apply {
            put("link", link)
            if (fileIdx != null && fileIdx >= 0) put("file", fileIdx)
            put("prebuffer_seconds", "auto")
        }
        var play: Play? = null
        var attempts = 0
        while (play == null && attempts < 3) {
            val left = deadline - System.currentTimeMillis()
            if (left < 3_000L) break
            attempts++
            // wait_seconds: how long seedpipe itself waits for a magnet's metadata (max 120).
            val waitSeconds = ((left - 2_000L) / 1000L).coerceIn(1L, 60L)
            body.put("wait_seconds", waitSeconds)
            val client = baseClient.newBuilder()
                .connectTimeout(1500, TimeUnit.MILLISECONDS)
                .readTimeout(waitSeconds + 10, TimeUnit.SECONDS)
                .callTimeout(waitSeconds + 12, TimeUnit.SECONDS)
                .build()
            val request = Request.Builder()
                .url("${SeedpipeEngine.BASE_URL}/api/v1/play")
                .post(body.toString().toRequestBody(JSON))
                .build()
            val result = runCatching {
                client.newCall(request).execute().use { resp ->
                    val text = resp.body?.string().orEmpty()
                    when {
                        resp.isSuccessful -> parsePlay(text)
                        resp.code == 503 -> {
                            Log.i(TAG, "play: still resolving (503), retrying")
                            null
                        }
                        else -> {
                            Log.w(TAG, "play failed ${resp.code}: ${text.take(300)}")
                            return null
                        }
                    }
                }
            }.onFailure { Log.w(TAG, "play request failed: ${it.message}") }.getOrNull()
            play = result
            if (play == null) Thread.sleep(500)
        }
        val p = play ?: return null
        // The P2P resolve budget covers the prebuffer too: wait for the file's start to be warm.
        val warmUntil = minOf(deadline - 500L, System.currentTimeMillis() + prebufferMaxMs)
        val pollClient = baseClient.newBuilder()
            .connectTimeout(1000, TimeUnit.MILLISECONDS)
            .callTimeout(3, TimeUnit.SECONDS)
            .build()
        while (System.currentTimeMillis() < warmUntil) {
            val ready = runCatching {
                pollClient.newCall(
                    Request.Builder()
                        .url("${SeedpipeEngine.BASE_URL}/api/v1/torrents/${p.infoHash}/files/${p.fileIndex}/prebuffer")
                        .get().build()
                ).execute().use { resp ->
                    if (!resp.isSuccessful) return@use true // no session (ended/absent): just play
                    JSONObject(resp.body?.string().orEmpty()).optBoolean("ready", true)
                }
            }.getOrDefault(true)
            if (ready) break
            Thread.sleep(700)
        }
        return p
    }

    private fun parsePlay(text: String): Play? {
        val json = runCatching { JSONObject(text) }.getOrNull() ?: return null
        val raw = json.optString("url").trim()
        val ih = json.optString("info_hash").trim().lowercase()
        if (raw.isEmpty() || ih.isEmpty()) return null
        val url = when {
            raw.startsWith("http://", true) || raw.startsWith("https://", true) -> raw
            raw.startsWith("/") -> SeedpipeEngine.BASE_URL + raw
            else -> "${SeedpipeEngine.BASE_URL}/$raw"
        }
        return Play(url, ih, json.optInt("file_index", 0), json.optString("file_name"))
    }

    /** The info hash in a seedpipe stream URL (/stream/<ih>/<file>...), else null. */
    fun infoHashFromStreamUrl(url: String?): String? {
        val u = url?.trim().orEmpty()
        if (!u.startsWith(SeedpipeEngine.BASE_URL)) return null
        return Regex("/stream/([0-9a-fA-F]{40})(?:[/?]|$)").find(u)?.groupValues?.get(1)?.lowercase()
            ?: Regex("[?&](?:ih|link)=([0-9a-fA-F]{40})").find(u)?.groupValues?.get(1)?.lowercase()
    }

    /** Blocking. Connected peers / seeders and download speed, or null (not loaded yet, engine down). */
    fun swarmStats(baseClient: OkHttpClient, infoHash: String): TorrentSwarmStats? {
        val client = baseClient.newBuilder()
            .connectTimeout(1000, TimeUnit.MILLISECONDS)
            .callTimeout(3, TimeUnit.SECONDS)
            .build()
        return runCatching {
            client.newCall(
                Request.Builder().url("${SeedpipeEngine.BASE_URL}/api/v1/torrents/${infoHash.lowercase()}/status").get().build()
            ).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val json = JSONObject(resp.body?.string().orEmpty())
                val peers = json.optJSONObject("peers") ?: return@use null
                val transfer = json.optJSONObject("transfer")
                TorrentSwarmStats(
                    peers = peers.optInt("connected", 0),
                    seeds = peers.optInt("seeders", 0),
                    downloadBytesPerSec = transfer?.optDouble("download_bytes_per_sec", 0.0)?.takeUnless { it.isNaN() } ?: 0.0
                )
            }
        }.getOrNull()
    }
}
