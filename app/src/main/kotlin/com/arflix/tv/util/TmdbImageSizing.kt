package com.arflix.tv.util

import kotlin.math.ceil

/**
 * Picks the TMDB image size a load site actually needs.
 *
 * Stored URLs keep the size they were built with (backdrops are `original`, 1–2 MB each); only
 * the load sites rewrite them, so the data model, the cloud state and the Home cache stay as
 * they are. The rule is the smallest official TMDB width that still covers the slot, `original`
 * only above the largest one — the idea comes from Moviebase's `TmdbImageSize`
 * (MoviebaseApp/tmdb-kotlin, Apache 2.0).
 *
 * Only `image.tmdb.org/t/p/<width or original>/…` is touched. Addon posters, Plex/Jellyfin art,
 * channel logos and any other host come back unchanged, and a URL is never rewritten to a
 * larger size than the one it already carries.
 */
object TmdbImageSizing {

    /** Official TMDB widths per image type; [aspect] is width / height of the source image. */
    enum class Kind(internal val widths: IntArray, internal val aspect: Float) {
        /** Backdrops and episode stills (both 16:9). */
        BACKDROP(intArrayOf(300, 780, 1280), 16f / 9f),
        POSTER(intArrayOf(92, 154, 185, 342, 500, 780), 2f / 3f),
        /** Clear logos (transparent PNG, drawn with Fit, so only the width matters). */
        LOGO(intArrayOf(92, 154, 185, 300, 500), 0f),
        /** Cast/crew profile photos. */
        PROFILE(intArrayOf(45, 185), 2f / 3f),
    }

    /**
     * Picks a kind for a URL when the call site did not say: transparent PNG/SVG → logo,
     * a portrait slot → poster, anything else → backdrop.
     */
    fun guessKind(url: String, slotWidthPx: Int, slotHeightPx: Int): Kind = when {
        url.endsWith(".png", ignoreCase = true) -> Kind.LOGO
        slotHeightPx > 0 && slotHeightPx > slotWidthPx -> Kind.POSTER
        else -> Kind.BACKDROP
    }

    /**
     * Coil interceptor applied to every image request: rewrites TMDB URLs to the smallest bucket
     * covering the size Coil resolved for the target (on-screen px). Call sites that already sized
     * the URL are unaffected (a URL is never upsized). [maxWidthPx] caps TV requests at w1280.
     */
    class CoilInterceptor(private val maxWidthPx: Int) : coil.intercept.Interceptor {
        override suspend fun intercept(chain: coil.intercept.Interceptor.Chain): coil.request.ImageResult {
            val request = chain.request
            val url = when (val d = request.data) {
                is String -> d
                is android.net.Uri -> d.toString()
                else -> null
            }
            if (url == null || !url.contains("image.tmdb.org/t/p/") || url.endsWith(".svg", true)) {
                return chain.proceed(request)
            }
            val w = (chain.size.width as? coil.size.Dimension.Pixels)?.px ?: 0
            val h = (chain.size.height as? coil.size.Dimension.Pixels)?.px ?: 0
            val kind = guessKind(url, w, h)
            val sized = if (w > 0 || h > 0) {
                forSlot(url, if (w > 0) w else ceil(h * kind.aspect).toInt().coerceAtLeast(1), h, kind, maxWidthPx)
            } else {
                // Unknown target size: default per kind instead of `original`.
                forSlot(url, when (kind) { Kind.LOGO -> 500; Kind.PROFILE -> 185; Kind.POSTER -> 500; else -> 1280 }, 0, kind, maxWidthPx)
            }
            return chain.proceed(if (sized == url) request else request.newBuilder().data(sized).build())
        }
    }

    /**
     * Kind of the artwork a card slot shows. Without a poster, `MediaItem.image` carries the
     * backdrop file (`MediaRepository.toMediaItem`), so a portrait slot can hold a 16:9 image.
     * A landscape slot is sized as a backdrop either way: a poster there is cropped by its width.
     */
    fun cardArtworkKind(imageUrl: String, backdropUrl: String?, landscapeSlot: Boolean): Kind {
        if (landscapeSlot) return Kind.BACKDROP
        val isBackdropFile = backdropUrl != null &&
            imageUrl.substringAfterLast('/') == backdropUrl.substringAfterLast('/')
        return if (isBackdropFile) Kind.BACKDROP else Kind.POSTER
    }

    private val tmdbImageUrl = Regex("""^(https?://image\.tmdb\.org/t/p/)(original|w\d+)(/.+)$""")

    /**
     * Returns [url] with the smallest [kind] size that fills a [slotWidthPx] × [slotHeightPx] slot
     * drawn with a crop scale. Pass `0` for [slotHeightPx] when only the width is known.
     *
     * [maxWidthPx] caps the width asked for. Full-screen heroes on low-RAM TV boxes pass 1280 so
     * they get `w1280` (~150-300 KB, a 3.7 MB bitmap) instead of `original` (often a 3840 px,
     * 1-3 MB JPEG decoded on a slow CPU into an 8 MB bitmap) every time focus moves the hero.
     */
    fun forSlot(
        url: String,
        slotWidthPx: Int,
        slotHeightPx: Int,
        kind: Kind,
        maxWidthPx: Int = Int.MAX_VALUE,
    ): String {
        if (slotWidthPx <= 0) return url
        val match = tmdbImageUrl.matchEntire(url) ?: return url
        val (prefix, currentSize, path) = match.destructured

        // A crop fills the slot on its tighter axis, so a wide image in a tall slot needs more width.
        val neededWidth = minOf(
            maxOf(slotWidthPx, if (kind.aspect > 0f) ceil(slotHeightPx.coerceAtLeast(0) * kind.aspect).toInt() else 0),
            maxWidthPx.coerceAtLeast(1)
        )
        val chosenWidth = kind.widths.firstOrNull { it >= neededWidth }
        val currentWidth = currentSize.removePrefix("w").toIntOrNull()

        // Never ask for more than the stored URL already carries.
        if (currentWidth != null && (chosenWidth == null || chosenWidth >= currentWidth)) return url
        return if (chosenWidth == null) url else "${prefix}w$chosenWidth$path"
    }
}
