package com.arflix.tv.ui.glass

import android.os.SystemClock
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/*
 * Liquid Glass, second pass: helpers that carry the look to every row, card, panel, dialog and
 * menu. All motion runs in graphicsLayer / draw lambdas (no recomposition per frame, no blur, no
 * bitmap work), snaps when the system animator scale is 0, and every helper is a no-op when the
 * Appearance > Liquid Glass switch is off, so the classic look is untouched.
 */

private val GlassItemShape = RoundedCornerShape(12.dp)

/**
 * Staggered first-show fade. A "burst" starts when items begin composing after a quiet spell
 * (a screen, section or dialog opening); its first 8 items fade and rise in, 35 ms apart. Items
 * composed later (scrolling) appear immediately.
 */
internal object GlassStagger {
    private var burstStart = 0L
    private var lastClaim = 0L
    private var count = 0

    fun claim(): Int {
        val now = SystemClock.uptimeMillis()
        if (now - lastClaim > 900L) {
            burstStart = now
            count = 0
        }
        lastClaim = now
        if (now - burstStart > 600L || count >= 8) return -1
        return count++
    }
}

fun Modifier.glassStaggerIn(): Modifier = composed {
    if (!LocalLiquidGlass.current || LocalReduceMotion.current) return@composed this
    val index = remember { GlassStagger.claim() }
    if (index < 0) return@composed this
    val p = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        delay(index * 35L)
        p.animateTo(1f, tween(220, easing = FastOutSlowInEasing))
    }
    val shift = with(LocalDensity.current) { 12.dp.toPx() }
    this.graphicsLayer {
        alpha = p.value
        translationY = (1f - p.value) * shift
    }
}

/** Dialog / menu entrance: scale from 0.94 with a fade, on a spring. */
fun Modifier.glassPopIn(): Modifier = composed {
    if (!LocalLiquidGlass.current || LocalReduceMotion.current) return@composed this
    val p = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        p.animateTo(1f, spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow))
    }
    this.graphicsLayer {
        val v = p.value
        val s = 0.94f + 0.06f * v
        scaleX = s
        scaleY = s
        alpha = v.coerceIn(0f, 1f)
    }
}

/**
 * Sub-page entrance: whenever [key] changes the content slides in from the side it came from
 * ([forward] = from the right) while fading in, 250 ms.
 */
fun Modifier.glassSlideIn(key: Any?, forward: Boolean = true): Modifier = composed {
    if (!LocalLiquidGlass.current || LocalReduceMotion.current) return@composed this
    val p = remember { Animatable(1f) }
    val dir by rememberUpdatedState(if (forward) 1f else -1f)
    LaunchedEffect(key) {
        p.snapTo(0f)
        p.animateTo(1f, tween(250, easing = FastOutSlowInEasing))
    }
    val shift = with(LocalDensity.current) { 36.dp.toPx() }
    this.graphicsLayer {
        alpha = p.value
        translationX = (1f - p.value) * shift * dir
    }
}

/**
 * Glass row / card / chip. Smoked fill behind the item's own background, specular sheen and a
 * light gradient rim over it; brighter when [focused] (or when it or a child holds real focus)
 * and a little brighter when [selected]; spring scale to [scale] on focus via graphicsLayer.
 * Also joins the first-show stagger.
 */
fun Modifier.glassItem(
    focused: Boolean = false,
    selected: Boolean = false,
    shape: Shape = GlassItemShape,
    scale: Float = 1.03f,
    smoke: Float = 0.22f,
    tv: Boolean = scale >= 1.06f,
): Modifier = composed {
    if (!LocalLiquidGlass.current) return@composed this
    val reduce = LocalReduceMotion.current
    var hasFocus by remember { mutableStateOf(false) }
    val active = focused || hasFocus
    val level = animateFloatAsState(
        if (active) 1f else if (selected) 0.45f else 0f,
        Glass.tweenOrSnap(reduce, 160), label = "glass_item_level",
    )
    val s = animateFloatAsState(if (active) scale else 1f, Glass.focusSpring(reduce), label = "glass_item_scale")
    this
        .glassStaggerIn()
        .onFocusChanged { hasFocus = it.hasFocus }
        .graphicsLayer {
            scaleX = s.value
            scaleY = s.value
        }
        .then(if (tv) Modifier.glassTvFocus(active, shape) else Modifier)
        .drawWithCache {
            val outline = shape.createOutline(size, layoutDirection, this)
            val rim = 1.dp.toPx()
            onDrawWithContent {
                val f = level.value
                // Smoke only behind the focused/selected item; resting rows stay clear.
                if (smoke > 0f && f > 0f) {
                    drawOutlineFill(outline, Brush.verticalGradient(
                        0f to Glass.Tint.copy(alpha = (smoke + 0.10f) * f),
                        1f to Glass.Tint.copy(alpha = smoke * 0.7f * f),
                    ))
                    if (f > 0f) drawOutlineFill(outline, Brush.verticalGradient(
                        0f to Color.White.copy(alpha = 0.10f * f),
                        1f to Color.White.copy(alpha = 0.03f * f),
                    ))
                }
                drawContent()
                drawGlass(outline, size, Color.Transparent, 0f, f, rim)
            }
        }
}

/** Glass edge for a panel / menu / card container: smoked fill behind, rim + sheen over it. */
fun Modifier.glassEdge(shape: Shape = GlassItemShape, popIn: Boolean = false, smoke: Float = 0.30f): Modifier = composed {
    if (!LocalLiquidGlass.current) return@composed this
    (if (popIn) Modifier.glassPopIn() else Modifier)
        .then(this)
        .drawWithCache {
            val outline = shape.createOutline(size, layoutDirection, this)
            val rim = 1.dp.toPx()
            val fill = Brush.verticalGradient(
                0f to Glass.Tint.copy(alpha = smoke + 0.06f),
                1f to Glass.Tint.copy(alpha = smoke),
            )
            onDrawWithContent {
                drawOutlineFill(outline, fill)
                drawContent()
                drawGlass(outline, size, Color.Transparent, 0f, 0.15f, rim)
            }
        }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawOutlineFill(
    outline: androidx.compose.ui.graphics.Outline,
    brush: Brush,
) {
    when (outline) {
        is androidx.compose.ui.graphics.Outline.Rounded -> drawRoundRect(
            brush = brush, cornerRadius = outline.roundRect.topLeftCornerRadius,
        )
        is androidx.compose.ui.graphics.Outline.Rectangle -> drawRect(brush = brush)
        is androidx.compose.ui.graphics.Outline.Generic -> drawPath(outline.path, brush = brush)
    }
}

/** Animated switch thumb position: glides on a spring between the track ends. */
@Composable
fun glassSwitchAlignment(checked: Boolean): Alignment {
    if (!LocalLiquidGlass.current) return if (checked) Alignment.CenterEnd else Alignment.CenterStart
    val bias by animateFloatAsState(
        if (checked) 1f else -1f,
        if (LocalReduceMotion.current) androidx.compose.animation.core.snap()
        else spring(dampingRatio = 0.62f, stiffness = Spring.StiffnessMedium),
        label = "glass_switch_thumb",
    )
    return BiasAlignment(bias, 0f)
}

/** Animated switch track colour. */
@Composable
fun glassSwitchTrack(checked: Boolean, on: Color, off: Color): Color {
    if (!LocalLiquidGlass.current) return if (checked) on else off
    val c by animateColorAsState(
        if (checked) on else off,
        Glass.tweenOrSnap(LocalReduceMotion.current, 200), label = "glass_switch_track",
    )
    return c
}

/**
 * Sliding glass highlight for a list with one focus (sidebars, menus). Items report their
 * bounds with [glassPillTarget]; the host draws one pill that glides between them on a spring.
 */
class GlassPillState {
    internal var host: LayoutCoordinates? = null
    internal var active: LayoutCoordinates? = null
    internal var version by mutableIntStateOf(0)
    internal val top = Animatable(0f)
    internal val left = Animatable(0f)
    internal val width = Animatable(0f)
    internal val height = Animatable(0f)
    internal var shown by mutableStateOf(false)
    internal var lastTarget: FloatArray? = null
    fun bump() { version++ }
}

@Composable
fun rememberGlassPillState(): GlassPillState = remember { GlassPillState() }

/** Put AFTER verticalScroll so the pill scrolls with the items. [focused] brightens it. */
fun Modifier.glassPillHost(state: GlassPillState, shape: Shape = GlassItemShape, focused: Boolean = true): Modifier = composed {
    if (!LocalLiquidGlass.current) return@composed this
    val reduce = LocalReduceMotion.current
    val level = animateFloatAsState(if (focused) 1f else 0.4f, Glass.tweenOrSnap(reduce, 160), label = "glass_pill_level")
    LaunchedEffect(state) {
        snapshotFlow { state.version }.collect {
            val h = state.host ?: return@collect
            val a = state.active ?: return@collect
            if (!h.isAttached || !a.isAttached) return@collect
            val pos = runCatching { h.localPositionOf(a, Offset.Zero) }.getOrNull() ?: return@collect
            val t = floatArrayOf(pos.y, pos.x, a.size.width.toFloat(), a.size.height.toFloat())
            val last = state.lastTarget
            if (last != null && last.contentEquals(t)) return@collect
            state.lastTarget = t
            if (!state.shown || reduce) {
                state.top.snapTo(t[0]); state.left.snapTo(t[1]); state.width.snapTo(t[2]); state.height.snapTo(t[3])
                state.shown = true
            } else {
                val spec = Glass.focusSpring<Float>(false)
                launch { state.top.animateTo(t[0], spec) }
                launch { state.left.animateTo(t[1], spec) }
                launch { state.width.animateTo(t[2], spec) }
                launch { state.height.animateTo(t[3], spec) }
            }
        }
    }
    this
        .onGloballyPositioned { state.host = it; state.bump() }
        .drawBehind {
            if (!state.shown) return@drawBehind
            val sz = Size(state.width.value, state.height.value)
            if (sz.width <= 0f || sz.height <= 0f) return@drawBehind
            val outline = shape.createOutline(sz, layoutDirection, this)
            val f = level.value
            translate(state.left.value, state.top.value) {
                drawGlass(outline, sz, Color(0xFF2A3346), 0.55f + 0.2f * f, f, 1.dp.toPx())
            }
        }
}

fun Modifier.glassPillTarget(state: GlassPillState, active: Boolean): Modifier = composed {
    if (!LocalLiquidGlass.current) return@composed this
    val coords = remember { arrayOfNulls<LayoutCoordinates>(1) }
    val isActive by rememberUpdatedState(active)
    LaunchedEffect(active) {
        if (active) coords[0]?.let { state.active = it; state.bump() }
    }
    this.onGloballyPositioned {
        coords[0] = it
        if (isActive) { state.active = it; state.bump() }
    }
}

/** Drop-in for androidx Dialog: same window, content pops in (scale 0.94 + fade, spring). */
@Composable
fun GlassDialog(
    onDismissRequest: () -> Unit,
    properties: DialogProperties = DialogProperties(),
    content: @Composable () -> Unit,
) {
    // Glass off: upstream's MotionDialog (its own enter motion, app context kept).
    if (!LocalLiquidGlass.current) {
        com.arflix.tv.ui.theme.MotionDialog(onDismissRequest = onDismissRequest, properties = properties, content = content)
        return
    }
    val appContext = androidx.compose.ui.platform.LocalContext.current
    androidx.compose.ui.window.Dialog(onDismissRequest = onDismissRequest, properties = properties) {
        // Keep the app's (localized) context inside the dialog window, as MotionDialog does.
        androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalContext provides appContext) {
            androidx.compose.foundation.layout.Box(Modifier.glassPopIn(), propagateMinConstraints = true) { content() }
        }
    }
}

/** Expanding / resizing sections: animateContentSize on a spring (plain when glass or motion is off). */
fun Modifier.glassContentSize(): Modifier = composed {
    if (!LocalLiquidGlass.current || LocalReduceMotion.current) return@composed this
    this.animateContentSize(spring(dampingRatio = 0.85f, stiffness = Spring.StiffnessMediumLow))
}

/*
 * tvOS-style focus engine feel. Lift + growing soft shadow (layer elevation, no blur pass), a
 * one-shot specular sweep on focus gain, a ~3 degree parallax lean toward the last D-pad
 * direction that springs back flat, and unfocused neighbours dimmed a little. Everything runs in
 * graphicsLayer / one draw call; dimming uses ModulateAlpha so no offscreen buffer per card.
 */
object GlassFocusEngine {
    const val NONE = 0
    const val LEFT = 1
    const val RIGHT = 2
    const val UP = 3
    const val DOWN = 4

    /** Last D-pad direction pressed (plain field, read only when focus changes). */
    @Volatile var lastDirection: Int = NONE

    /** The poster/card/pill that holds focus right now, or null. */
    internal var focusedToken by mutableStateOf<Any?>(null)

    /** 0..1, eased: how much unfocused cards are dimmed (1 while some card is focused). */
    internal val dim = Animatable(0f)
}

/** Records D-pad directions for the parallax lean. Never consumes the key. */
fun Modifier.glassDirectionTracker(): Modifier = this.onPreviewKeyEvent { e ->
    if (e.type == KeyEventType.KeyDown) {
        GlassFocusEngine.lastDirection = when (e.key) {
            Key.DirectionLeft -> GlassFocusEngine.LEFT
            Key.DirectionRight -> GlassFocusEngine.RIGHT
            Key.DirectionUp -> GlassFocusEngine.UP
            Key.DirectionDown -> GlassFocusEngine.DOWN
            else -> GlassFocusEngine.lastDirection
        }
    }
    false
}

/** Drives the neighbour dim; call once near the root. */
@Composable
fun GlassFocusDimDriver() {
    val reduce = LocalReduceMotion.current
    LaunchedEffect(reduce) {
        snapshotFlow { GlassFocusEngine.focusedToken != null }.collect { any ->
            val target = if (any) 1f else 0f
            if (reduce) GlassFocusEngine.dim.snapTo(target)
            else GlassFocusEngine.dim.animateTo(target, tween(220, easing = FastOutSlowInEasing))
        }
    }
}

fun Modifier.glassTvFocus(focused: Boolean, shape: Shape, shadow: androidx.compose.ui.unit.Dp = 16.dp): Modifier = composed {
    if (!LocalLiquidGlass.current) return@composed this
    val reduce = LocalReduceMotion.current
    val token = remember { Any() }
    val isFocused by rememberUpdatedState(focused)
    androidx.compose.runtime.SideEffect {
        if (focused) GlassFocusEngine.focusedToken = token
        else if (GlassFocusEngine.focusedToken === token) GlassFocusEngine.focusedToken = null
    }
    androidx.compose.runtime.DisposableEffect(Unit) {
        onDispose { if (GlassFocusEngine.focusedToken === token) GlassFocusEngine.focusedToken = null }
    }
    val level = animateFloatAsState(if (focused) 1f else 0f, Glass.tweenOrSnap(reduce, 200), label = "tv_focus_level")
    val tiltX = remember { Animatable(0f) }
    val tiltY = remember { Animatable(0f) }
    val sweep = remember { Animatable(2f) }
    LaunchedEffect(focused) {
        if (focused && !reduce) {
            val (rx, ry) = when (GlassFocusEngine.lastDirection) {
                GlassFocusEngine.LEFT -> 0f to -3f
                GlassFocusEngine.RIGHT -> 0f to 3f
                GlassFocusEngine.UP -> 3f to 0f
                GlassFocusEngine.DOWN -> -3f to 0f
                else -> 0f to 0f
            }
            launch { sweep.snapTo(0f); sweep.animateTo(1f, tween(650, easing = FastOutSlowInEasing)); sweep.snapTo(2f) }
            val back = spring<Float>(dampingRatio = 0.45f, stiffness = Spring.StiffnessLow)
            launch { if (rx != 0f) { tiltX.animateTo(rx, tween(110)); tiltX.animateTo(0f, back) } }
            launch { if (ry != 0f) { tiltY.animateTo(ry, tween(110)); tiltY.animateTo(0f, back) } }
        } else {
            sweep.snapTo(2f)
            tiltX.snapTo(0f)
            tiltY.snapTo(0f)
        }
    }
    val shadowPx = with(LocalDensity.current) { shadow.toPx() }
    this
        .graphicsLayer {
            val l = level.value
            rotationX = tiltX.value
            rotationY = tiltY.value
            cameraDistance = 16f * density
            if (l > 0.01f) {
                shadowElevation = l * shadowPx
                this.shape = shape
                clip = false
            }
            alpha = if (isFocused) 1f else 1f - 0.22f * GlassFocusEngine.dim.value
            compositingStrategy = androidx.compose.ui.graphics.CompositingStrategy.ModulateAlpha
        }
        .drawWithCache {
            val outline = shape.createOutline(size, layoutDirection, this)
            onDrawWithContent {
                drawContent()
                val p = sweep.value
                if (p in 0f..1f) {
                    val w = size.width
                    val h = size.height
                    val band = (w + h) * 0.22f
                    val x = -band + (w + h + 2f * band) * p
                    val brush = Brush.linearGradient(
                        0f to Color.Transparent,
                        0.5f to Color.White.copy(alpha = 0.26f * (1f - p * 0.4f)),
                        1f to Color.Transparent,
                        start = Offset(x - band, 0f),
                        end = Offset(x + band - h * 0.6f, h),
                    )
                    drawOutlineFill(outline, brush)
                }
            }
        }
}
