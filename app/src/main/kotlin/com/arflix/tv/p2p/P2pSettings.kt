package com.arflix.tv.p2p

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * "P2P torrents" switch. Saved per device (plain SharedPreferences, never cloud-synced),
 * OFF by default. On: torrents play through the built-in seedpipe engine. Off: torrents play
 * only through an external TorrServer the user set up (its URL in Settings); with neither,
 * torrent sources are hidden and no torrent engine is called.
 */
object P2pSettings {
    private const val PREFS = "arvio_p2p_device"
    private const val KEY_ENABLED = "p2p_torrents_enabled"

    @Volatile
    private var prefs: SharedPreferences? = null
    private val _enabled = MutableStateFlow(false)
    val enabled: StateFlow<Boolean> = _enabled.asStateFlow()

    fun init(context: Context) {
        if (prefs != null) return
        synchronized(this) {
            if (prefs != null) return
            val p = (context.applicationContext ?: context).getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            _enabled.value = p.getBoolean(KEY_ENABLED, false)
            prefs = p
        }
    }

    val isEnabled: Boolean get() = _enabled.value

    /** The active profile has an external TorrServer URL set (kept current by StreamRepository). */
    @Volatile
    var externalTorrServerConfigured: Boolean = false

    /** Torrent sources are kept and playable: built-in engine on, or an external TorrServer set. */
    val torrentsAllowed: Boolean get() = _enabled.value || externalTorrServerConfigured

    fun setEnabled(on: Boolean) {
        prefs?.edit()?.putBoolean(KEY_ENABLED, on)?.apply()
        _enabled.value = on
    }

    fun toggle() = setEnabled(!isEnabled)
}
