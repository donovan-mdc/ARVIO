package com.arflix.tv.p2p

import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder

/**
 * ARVIO+: keeps the built-in seedpipe engine running while the app is in use and P2P torrents is on.
 * Removing the app from recents stops the engine; killing the app kills it with the process group.
 */
class SeedpipeService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        P2pSettings.init(this)
        SeedpipeEngine.init(this)
        if (P2pSettings.isEnabled) {
            SeedpipeEngine.start()
        } else {
            SeedpipeEngine.stop()
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        SeedpipeEngine.stop()
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    companion object {
        /** Follow the switch: start the engine when on, stop it when off. Safe from any thread. */
        fun sync(context: Context, enabled: Boolean) {
            val app = context.applicationContext ?: context
            SeedpipeEngine.init(app)
            val intent = Intent(app, SeedpipeService::class.java)
            if (enabled) {
                // startService is refused while the app is in the background (Android 8+);
                // the engine itself still starts, and the next play waits for it either way.
                runCatching { app.startService(intent) }.onFailure { SeedpipeEngine.start() }
            } else {
                SeedpipeEngine.stop()
                runCatching { app.stopService(intent) }
            }
        }
    }
}
