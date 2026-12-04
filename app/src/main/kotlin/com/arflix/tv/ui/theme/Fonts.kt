package com.arflix.tv.ui.theme

import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import com.arflix.tv.R
import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * Bundled Inter font family.
 *
 * Uses these files in `app/src/main/res/font/`:
 * - `Inter-VariableFont_opsz_wght.ttf` (normal)
 * - `Inter-Italic-VariableFont_opsz_wght.ttf` (italic)
 */
val InterFontFamily = FontFamily(
    Font(R.font.inter_variablefont_opsz_wght, weight = FontWeight.Normal),
    Font(R.font.inter_variablefont_opsz_wght, weight = FontWeight.Medium),
    Font(R.font.inter_variablefont_opsz_wght, weight = FontWeight.SemiBold),
    Font(R.font.inter_variablefont_opsz_wght, weight = FontWeight.Bold),
    Font(R.font.inter_variablefont_opsz_wght, weight = FontWeight.Black),
)

/**
 * Inter with its weights drawn for real. [InterFontFamily] lists the variable font once per weight
 * without setting the weight axis, so its medium and bold look like regular. Use this one where a
 * heading has to stand out. Android 7 has no variable fonts and shows regular there.
 */
@OptIn(ExperimentalTextApi::class)
val InterHeadingFontFamily = FontFamily(
    listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold).map { weight ->
        Font(
            R.font.inter_variablefont_opsz_wght,
            weight = weight,
            variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight))
        )
    }
)

/**
 * ARVIO+ Settings > Appearance > App font: "System" (default) or "Inter". Saved per device.
 * [family] is snapshot state, so every text style built from it recomposes when it changes.
 */
object AppFontSettings {
    private const val PREFS = "arvio_font_device"
    private const val KEY = "app_font"
    @Volatile private var prefs: SharedPreferences? = null
    var isInter by mutableStateOf(false)
        private set

    fun init(context: Context) {
        if (prefs != null) return
        synchronized(this) {
            if (prefs != null) return
            val p = (context.applicationContext ?: context).getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            isInter = p.getString(KEY, "system") == "inter"
            prefs = p
        }
    }

    fun selectInter(on: Boolean) {
        prefs?.edit()?.putString(KEY, if (on) "inter" else "system")?.apply()
        isInter = on
    }

    fun toggle() = selectInter(!isInter)

    /** The app-wide font family: Inter or the system default. */
    val family: FontFamily get() = if (isInter) InterFontFamily else FontFamily.Default
}
