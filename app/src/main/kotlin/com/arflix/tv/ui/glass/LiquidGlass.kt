package com.arflix.tv.ui.glass

import android.content.Context
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.provider.Settings
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * ARVIO+ "Liquid Glass" look (Settings > Appearance). Saved per device, ON by default.
 *
 * Built for weak TV GPUs (Mali-G31): nothing here blurs live content. Panels fake glass with a
 * tinted translucent fill, a specular top highlight, a thin light gradient rim and an inner glow,
 * all drawn as plain gradients in one draw pass (no offscreen layer). The only "blur" is the
 * static backdrop behind full-screen panels, made once per image by downscaling the bitmap
 * ([FrostedBackdropTransformation]) and drawn as one texture quad afterwards.
 */
object GlassSettings {
    private const val PREFS = "arvio_glass_device"
    private const val KEY_ENABLED = "liquid_glass_enabled"

    @Volatile
    private var prefs: SharedPreferences? = null
    private val _enabled = MutableStateFlow(true)
    val enabled: StateFlow<Boolean> = _enabled.asStateFlow()

    fun init(context: Context) {
        if (prefs != null) return
        synchronized(this) {
            if (prefs != null) return
            val p = (context.applicationContext ?: context).getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            _enabled.value = p.getBoolean(KEY_ENABLED, true)
            prefs = p
        }
    }

    val isEnabled: Boolean get() = _enabled.value

    fun setEnabled(on: Boolean) {
        prefs?.edit()?.putBoolean(KEY_ENABLED, on)?.apply()
        _enabled.value = on
    }

    fun toggle() = setEnabled(!isEnabled)
}

val LocalLiquidGlass = staticCompositionLocalOf { false }

/** True when the system "Remove animations" setting (animator duration scale 0) is on. */
val LocalReduceMotion = staticCompositionLocalOf { false }

fun systemAnimationsOff(context: Context): Boolean = runCatching {
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
}.getOrDefault(false)

@Composable
fun ProvideLiquidGlass(content: @Composable () -> Unit) {
    val context = LocalContext.current
    remember(context) { GlassSettings.init(context) }
    val enabled by GlassSettings.enabled.collectAsState()
    val reduceMotion = remember(context) { systemAnimationsOff(context) }
    CompositionLocalProvider(
        LocalLiquidGlass provides enabled,
        LocalReduceMotion provides reduceMotion,
    ) {
        // tvOS feel: remember the last D-pad direction (parallax lean) and ease the neighbour dim.
        GlassFocusDimDriver()
        androidx.compose.foundation.layout.Box(
            Modifier.glassDirectionTracker(),
            propagateMinConstraints = true,
        ) { content() }
    }
}

object Glass {
    /** Cool dark tint: reads as smoked glass over any artwork. */
    val Tint = Color(0xFF161B26)
    val PillShapeRadius = 999.dp

    val isOn: Boolean
        @Composable @ReadOnlyComposable get() = LocalLiquidGlass.current

    val reduceMotion: Boolean
        @Composable @ReadOnlyComposable get() = LocalReduceMotion.current

    /** Focus spring: a little overshoot, settles fast (dampingRatio 0.7, medium-low stiffness). */
    fun <T> focusSpring(reduceMotion: Boolean): AnimationSpec<T> =
        if (reduceMotion) snap() else spring(dampingRatio = 0.7f, stiffness = Spring.StiffnessMediumLow)

    fun <T> tweenOrSnap(reduceMotion: Boolean, ms: Int): AnimationSpec<T> =
        if (reduceMotion) snap() else tween(ms)
}

/**
 * Draws the glass rim, specular highlight and inner glow for [shape]. [fillAlpha] 0 = rim only
 * (used on top of artwork cards). [focus] 0..1 brightens the highlight.
 */
fun DrawScope.drawGlass(
    outline: Outline,
    size: Size,
    tint: Color,
    fillAlpha: Float,
    focus: Float,
    rimPx: Float,
) {
    val radius = (outline as? Outline.Rounded)?.roundRect?.topLeftCornerRadius ?: CornerRadius.Zero
    if (fillAlpha > 0f) {
        // Tinted body: a touch lighter at the top, like light passing through thick glass.
        drawRoundRect(
            brush = Brush.verticalGradient(
                0f to lerpWhite(tint, 0.10f + 0.06f * focus).copy(alpha = (fillAlpha + 0.06f).coerceAtMost(1f)),
                1f to tint.copy(alpha = fillAlpha),
            ),
            cornerRadius = radius,
        )
    }
    // Specular sheen across the top ~40% only (keeps overdraw down). Skipped on resting cards.
    if (fillAlpha > 0f || focus > 0f) {
        val sheenH = size.height * 0.4f
        drawRoundRect(
            brush = Brush.verticalGradient(
                0f to Color.White.copy(alpha = 0.08f + 0.10f * focus),
                1f to Color.Transparent,
                endY = sheenH,
            ),
            size = Size(size.width, sheenH),
            cornerRadius = radius,
        )
    }
    // Inner glow: a soft wide stroke just inside the rim.
    val glowW = rimPx * 4f
    drawRoundRect(
        color = Color.White.copy(alpha = 0.035f + 0.04f * focus),
        topLeft = Offset(glowW / 2f, glowW / 2f),
        size = Size(size.width - glowW, size.height - glowW),
        cornerRadius = CornerRadius((radius.x - glowW / 2f).coerceAtLeast(0f), (radius.y - glowW / 2f).coerceAtLeast(0f)),
        style = Stroke(width = glowW),
    )
    // Thin light rim: brighter on the top edge (35%) fading to 5% at the bottom.
    drawRoundRect(
        brush = Brush.verticalGradient(
            0f to Color.White.copy(alpha = 0.30f + 0.40f * focus),
            1f to Color.White.copy(alpha = 0.05f + 0.10f * focus),
        ),
        topLeft = Offset(rimPx / 2f, rimPx / 2f),
        size = Size(size.width - rimPx, size.height - rimPx),
        cornerRadius = CornerRadius((radius.x - rimPx / 2f).coerceAtLeast(0f), (radius.y - rimPx / 2f).coerceAtLeast(0f)),
        style = Stroke(width = rimPx),
    )
}

private fun lerpWhite(c: Color, t: Float) = Color(
    red = c.red + (1f - c.red) * t,
    green = c.green + (1f - c.green) * t,
    blue = c.blue + (1f - c.blue) * t,
    alpha = c.alpha,
)

/**
 * Glass panel background. With Liquid Glass off it falls back to [fallback] (the screen's
 * original fill) so the classic look is unchanged.
 */
fun Modifier.glassPanel(
    shape: Shape,
    fallback: Color,
    fallbackBorder: Color? = null,
    tint: Color = Glass.Tint,
    fillAlpha: Float = 0.58f,
    focused: Boolean = false,
    elevation: Dp = 0.dp,
): Modifier = composed {
    if (!LocalLiquidGlass.current) {
        var m = this.background(fallback, shape)
        if (fallbackBorder != null) m = m.then(Modifier.drawWithCache {
            val o = shape.createOutline(size, layoutDirection, this)
            val r = (o as? Outline.Rounded)?.roundRect?.topLeftCornerRadius ?: CornerRadius.Zero
            val w = 1.dp.toPx()
            onDrawBehind {
                drawRoundRect(fallbackBorder, Offset(w / 2, w / 2), Size(size.width - w, size.height - w), r, style = Stroke(w))
            }
        })
        return@composed m
    }
    val reduce = LocalReduceMotion.current
    val focus by animateFloatAsState(if (focused) 1f else 0f, Glass.tweenOrSnap(reduce, 180), label = "glass_focus")
    this
        .then(if (elevation > 0.dp) Modifier.shadow(elevation, shape, clip = false,
            ambientColor = Color.Black, spotColor = Color.Black) else Modifier)
        .drawWithCache {
            val outline = shape.createOutline(size, layoutDirection, this)
            val rim = 1.dp.toPx()
            onDrawBehind { drawGlass(outline, size, tint, fillAlpha, focus, rim) }
        }
}

/** Rim + sheen drawn OVER content (artwork cards), brightening with [focus]. */
fun Modifier.glassRimOverlay(shape: Shape, focus: () -> Float): Modifier = drawWithCache {
    val outline = shape.createOutline(size, layoutDirection, this)
    val rim = 1.dp.toPx()
    onDrawWithContent {
        drawContent()
        drawGlass(outline, size, Color.Transparent, 0f, focus(), rim)
    }
}

/** Spring focus scale 1.0 -> [target] via graphicsLayer (no relayout). */
fun Modifier.glassFocusScale(focused: Boolean, target: Float = 1.06f): Modifier = composed {
    if (!LocalLiquidGlass.current) return@composed this
    val reduce = LocalReduceMotion.current
    val s by animateFloatAsState(if (focused) target else 1f, Glass.focusSpring(reduce), label = "glass_scale")
    this.graphicsLayer { scaleX = s; scaleY = s }
}

/** Gentle shimmer for loading placeholders; static when animations are off. */
@Composable
fun glassShimmerBrush(base: Color = Color.White.copy(alpha = 0.06f)): Brush {
    if (LocalReduceMotion.current) return Brush.linearGradient(listOf(base, base))
    val t = rememberInfiniteTransition(label = "glass_shimmer")
    val x by t.animateFloat(
        initialValue = -600f,
        targetValue = 1600f,
        animationSpec = infiniteRepeatable(tween(1600, easing = LinearEasing), RepeatMode.Restart),
        label = "glass_shimmer_x",
    )
    return Brush.linearGradient(
        colors = listOf(base, Color.White.copy(alpha = 0.13f), base),
        start = Offset(x, 0f),
        end = Offset(x + 420f, 180f),
    )
}

/**
 * Coil transformation that frosts a backdrop ONCE: two filtered downscales and one upscale make a
 * smooth wide blur at 1/16 size, dimmed. The result is a tiny bitmap drawn as one quad, so it costs
 * nothing per frame (unlike RenderEffect, which re-filters the full-screen layer on every redraw).
 */
class FrostedBackdropTransformation(private val dim: Float = 0.45f) : coil.transform.Transformation {
    override val cacheKey: String = "frosted-backdrop-$dim"

    override suspend fun transform(input: Bitmap, size: coil.size.Size): Bitmap {
        val w = input.width.coerceAtLeast(1)
        val h = input.height.coerceAtLeast(1)
        val tw = 48
        val th = (48f * h / w).toInt().coerceAtLeast(1)
        val src = if (input.config == Bitmap.Config.HARDWARE) input.copy(Bitmap.Config.ARGB_8888, false) else input
        val mid = Bitmap.createScaledBitmap(src, (tw * 4).coerceAtMost(w), (th * 4).coerceAtMost(h), true)
        val tiny = Bitmap.createScaledBitmap(mid, tw, th, true)
        val out = Bitmap.createScaledBitmap(tiny, tw * 4, th * 4, true).copy(Bitmap.Config.ARGB_8888, true)
        android.graphics.Canvas(out).drawColor(android.graphics.Color.argb((dim * 255).toInt(), 8, 10, 16))
        if (mid !== src) mid.recycle()
        tiny.recycle()
        return out
    }
}
