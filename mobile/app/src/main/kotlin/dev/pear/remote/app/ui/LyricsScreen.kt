package dev.pear.remote.app.ui

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Translate
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import dev.pear.remote.app.R
import dev.pear.remote.client.PlayerSnapshot
import dev.pear.remote.protocol.LyricsLine
import dev.pear.remote.protocol.PlaybackStatus
import dev.pear.remote.protocol.ServerMessage
import kotlinx.coroutines.delay

private val LyricsLineHeightStyle = LineHeightStyle(
    alignment = LineHeightStyle.Alignment.Center,
    trim = LineHeightStyle.Trim.None,
)

private val SyncedLyricTextStyle = TextStyle(
    fontFamily = FontFamily.SansSerif,
    fontWeight = FontWeight.Bold,
    fontSize = 24.sp,
    lineHeight = 32.sp,
    letterSpacing = (-0.5).sp,
    lineHeightStyle = LyricsLineHeightStyle,
)

private val SyncedRomanizedTextStyle = TextStyle(
    fontFamily = FontFamily.SansSerif,
    fontWeight = FontWeight.Medium,
    fontStyle = FontStyle.Italic,
    fontSize = 14.sp,
    lineHeight = 20.sp,
    letterSpacing = 0.25.sp,
    lineHeightStyle = LyricsLineHeightStyle,
)

private val PlainLyricTextStyle = TextStyle(
    fontFamily = FontFamily.SansSerif,
    fontWeight = FontWeight.SemiBold,
    fontSize = 21.sp,
    lineHeight = 31.sp,
    letterSpacing = (-0.3).sp,
    lineHeightStyle = LyricsLineHeightStyle,
)

private val PlainRomanizedTextStyle = TextStyle(
    fontFamily = FontFamily.SansSerif,
    fontWeight = FontWeight.Medium,
    fontStyle = FontStyle.Italic,
    fontSize = 14.sp,
    lineHeight = 20.sp,
    letterSpacing = 0.25.sp,
    lineHeightStyle = LyricsLineHeightStyle,
)

private sealed interface LyricsViewTarget {
    data object NothingPlaying : LyricsViewTarget
    data object NotSupported : LyricsViewTarget
    data object Loading : LyricsViewTarget
    data class Error(val videoId: String, @StringRes val messageRes: Int) : LyricsViewTarget
    data class Synced(val lyrics: ServerMessage.Lyrics) : LyricsViewTarget
    data class Plain(val lyrics: ServerMessage.Lyrics) : LyricsViewTarget
    data object Empty : LyricsViewTarget
}

/**
 * Synced or plain lyrics for the currently playing track (protocol 1.2,
 * romanization 1.3). Synced lines highlight in real time using local position
 * interpolation (no network ticks) and support tapping any line to seek.
 * Playback and volume controls stay pinned at the bottom.
 */
@Composable
fun LyricsScreen(vm: RemoteViewModel, modifier: Modifier = Modifier) {
    val snap by vm.player.collectAsState()
    val track = snap?.state?.track
    val videoId = track?.videoId
    val lyricsState = vm.lyricsState

    LaunchedEffect(videoId, vm.lyricsSupported, vm.lyricsSupportKnown) {
        if (videoId != null) vm.loadLyrics(videoId)
    }

    var autoFollow by remember(videoId) { mutableStateOf(true) }
    val loaded = (lyricsState as? LyricsState.Loaded)?.lyrics?.takeIf { it.videoId == videoId }
    val hasSynced = loaded?.lines != null
    val hasRomanization = loaded?.lines?.any { !it.romanized.isNullOrBlank() } == true ||
        !loaded?.plainRomanized.isNullOrBlank()

    val currentSnap = snap
    val viewTarget = when {
        track == null || currentSnap == null -> LyricsViewTarget.NothingPlaying
        lyricsState is LyricsState.NotSupported -> LyricsViewTarget.NotSupported
        lyricsState is LyricsState.Loading || (lyricsState is LyricsState.Loaded && lyricsState.lyrics.videoId != videoId) ->
            LyricsViewTarget.Loading
        lyricsState is LyricsState.Error && lyricsState.videoId == videoId ->
            LyricsViewTarget.Error(lyricsState.videoId, lyricsState.messageRes)
        loaded != null && loaded.lines != null -> LyricsViewTarget.Synced(loaded)
        loaded != null && loaded.plain != null -> LyricsViewTarget.Plain(loaded)
        loaded != null -> LyricsViewTarget.Empty
        else -> LyricsViewTarget.Loading
    }

    Column(modifier.fillMaxSize()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp),
        ) {
            IconButton(onClick = { vm.back() }) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
            }
            Column(Modifier.weight(1f).padding(end = 8.dp)) {
                Text(
                    track?.title ?: stringResource(R.string.lyrics_title),
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = (-0.2).sp,
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (track != null && track.artist.isNotBlank()) {
                    Text(
                        track.artist,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (hasRomanization) {
                IconToggleButton(
                    checked = vm.showRomanization,
                    onCheckedChange = { vm.toggleRomanization() },
                ) {
                    Icon(
                        Icons.Filled.Translate,
                        contentDescription = stringResource(
                            if (vm.showRomanization) R.string.lyrics_romanize_on else R.string.lyrics_romanize_off,
                        ),
                        tint = if (vm.showRomanization) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                    )
                }
            }
            AnimatedVisibility(
                visible = hasSynced && !autoFollow,
                enter = fadeIn(tween(200)) + slideInHorizontally(tween(220)) { it / 2 },
                exit = fadeOut(tween(160)) + slideOutHorizontally(tween(180)) { it / 2 },
            ) {
                TextButton(onClick = { autoFollow = true }) {
                    Text(stringResource(R.string.lyrics_sync))
                }
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            Crossfade(
                targetState = viewTarget,
                animationSpec = tween(durationMillis = 260, easing = FastOutSlowInEasing),
                label = "lyrics-content",
            ) { target ->
                when (target) {
                    LyricsViewTarget.NothingPlaying -> CenteredMessage(stringResource(R.string.remote_nothing_playing))
                    LyricsViewTarget.NotSupported -> CenteredMessage(stringResource(R.string.lyrics_update_desktop))
                    LyricsViewTarget.Loading -> {
                        val loadingLabel = stringResource(R.string.loading)
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(Modifier.semantics { contentDescription = loadingLabel })
                        }
                    }
                    is LyricsViewTarget.Error -> {
                        CenteredMessage(
                            text = stringResource(target.messageRes),
                            onRetry = { vm.loadLyrics(target.videoId, force = true) },
                        )
                    }
                    is LyricsViewTarget.Synced -> {
                        if (currentSnap != null) {
                            SyncedLyricsView(
                                lyrics = target.lyrics,
                                snap = currentSnap,
                                autoFollow = autoFollow,
                                showRomanization = vm.showRomanization,
                                onUserScroll = { autoFollow = false },
                                onSeek = { sec ->
                                    autoFollow = true
                                    vm.command { seek(sec) }
                                },
                            )
                        }
                    }
                    is LyricsViewTarget.Plain -> {
                        PlainLyricsView(
                            text = target.lyrics.plain.orEmpty(),
                            plainRomanized = target.lyrics.plainRomanized,
                            showRomanization = vm.showRomanization,
                            source = target.lyrics.source,
                        )
                    }
                    LyricsViewTarget.Empty -> CenteredMessage(stringResource(R.string.lyrics_empty))
                }
            }
        }

        snap?.let { s ->
            HorizontalDivider()
            Surface(tonalElevation = 3.dp) {
                Column(Modifier.padding(8.dp)) {
                    Controls(s, vm, compact = true)
                    VolumeRow(s, vm)
                }
            }
        }
    }
}

@Composable
private fun SyncedLyricsView(
    lyrics: ServerMessage.Lyrics,
    snap: PlayerSnapshot,
    autoFollow: Boolean,
    showRomanization: Boolean,
    onUserScroll: () -> Unit,
    onSeek: (Double) -> Unit,
) {
    val lines = lyrics.lines.orEmpty()
    val listState = rememberLazyListState()
    val isPlaying = snap.state.playback.status == PlaybackStatus.PLAYING

    var now by remember { mutableLongStateOf(System.nanoTime()) }
    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(snap, lifecycleOwner) {
        // Not while the app is in the background: `delay` would keep ticking there.
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (snap.state.playback.status == PlaybackStatus.PLAYING) {
                now = System.nanoTime()
                delay(150)
            }
            now = System.nanoTime()
        }
    }
    // Derived, so a tick recomposes the list only when the active line changes.
    val activeIndex by remember(snap, lines) {
        derivedStateOf { activeLyricIndex(lines, snap.positionAt(now)) }
    }

    LaunchedEffect(listState) {
        listState.interactionSource.interactions.collect { interaction ->
            if (interaction is DragInteraction.Start) onUserScroll()
        }
    }

    LaunchedEffect(activeIndex, autoFollow) {
        if (autoFollow && activeIndex >= 0) {
            val viewport = listState.layoutInfo.viewportSize.height
            val offset = -(viewport / 3)
            listState.animateScrollToItem(activeIndex, scrollOffset = offset)
        }
    }

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize().verticalEdgeFade(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 44.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        itemsIndexed(lines, key = { i, l -> "$i-${l.startSeconds}" }) { index, line ->
            val isActive = index == activeIndex
            val isPast = activeIndex >= 0 && index < activeIndex
            val distance = if (activeIndex >= 0) abs(index - activeIndex) else 0
            SyncedLyricRow(
                line = line,
                isActive = isActive,
                isPast = isPast,
                distance = distance,
                hasActiveLine = activeIndex >= 0,
                isPlaying = isPlaying,
                autoFollow = autoFollow,
                showRomanization = showRomanization,
                onSeek = { onSeek(line.startSeconds) },
            )
        }
        lyrics.source?.let { src ->
            item(key = "source") {
                Text(
                    text = src,
                    style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.5.sp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.65f),
                    modifier = Modifier.padding(start = 14.dp, top = 24.dp),
                )
            }
        }
    }
}

@Composable
private fun SyncedLyricRow(
    line: LyricsLine,
    isActive: Boolean,
    isPast: Boolean,
    distance: Int,
    hasActiveLine: Boolean,
    isPlaying: Boolean,
    autoFollow: Boolean,
    showRomanization: Boolean,
    onSeek: () -> Unit,
) {
    val colorScheme = MaterialTheme.colorScheme
    val seekLabel = stringResource(R.string.lyrics_seek_line, formatTime(line.startSeconds))

    val activeProgressRaw by animateFloatAsState(
        targetValue = if (isActive) 1f else 0f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioNoBouncy,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "lyric-active",
    )
    val activeProgress = activeProgressRaw.coerceIn(0f, 1f)
    val scale by animateFloatAsState(
        targetValue = when {
            isActive -> 1.0f
            !autoFollow -> 0.94f
            distance == 1 -> 0.92f
            else -> 0.88f
        },
        animationSpec = spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow),
        label = "lyric-scale",
    )
    val verticalShiftDp by animateFloatAsState(
        targetValue = when {
            isActive || !hasActiveLine || !autoFollow -> 0f
            isPast -> -3f
            else -> 3f
        },
        animationSpec = spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow),
        label = "lyric-shift",
    )
    val contentAlpha by animateFloatAsState(
        targetValue = when {
            isActive -> 1f
            !autoFollow -> 0.78f
            !hasActiveLine -> 0.75f
            isPast -> 0.36f
            distance == 1 -> 0.72f
            distance == 2 -> 0.56f
            else -> 0.44f
        },
        animationSpec = tween(durationMillis = 340, easing = FastOutSlowInEasing),
        label = "lyric-alpha",
    )
    val textColor by animateColorAsState(
        targetValue = when {
            isActive -> colorScheme.primary
            isPast -> colorScheme.onSurfaceVariant
            else -> colorScheme.onSurface
        },
        animationSpec = tween(durationMillis = 340, easing = FastOutSlowInEasing),
        label = "lyric-color",
    )
    val romanizedColor by animateColorAsState(
        targetValue = if (isActive) colorScheme.primary.copy(alpha = 0.85f) else colorScheme.onSurfaceVariant,
        animationSpec = tween(durationMillis = 340, easing = FastOutSlowInEasing),
        label = "lyric-rom-color",
    )

    val accentColor = colorScheme.primary
    val highlightColor = colorScheme.primary.copy(alpha = 0.08f * activeProgress)
    val activeShadow = if (activeProgress > 0.05f) {
        Shadow(
            color = accentColor.copy(alpha = 0.24f * activeProgress),
            offset = Offset.Zero,
            blurRadius = 16f * activeProgress,
        )
    } else {
        null
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(highlightColor)
            .clickable(onClickLabel = seekLabel, role = Role.Button, onClick = onSeek)
            .drawBehind {
                if (activeProgress > 0.01f) {
                    val barWidth = 3.5.dp.toPx()
                    val inset = 10.dp.toPx()
                    val maxBarHeight = (size.height - inset * 2f).coerceAtLeast(16.dp.toPx())
                    val barHeight = maxBarHeight * activeProgress
                    val top = (size.height - barHeight) / 2f
                    drawRoundRect(
                        color = accentColor.copy(alpha = activeProgress),
                        topLeft = Offset(x = 4.dp.toPx(), y = top),
                        size = Size(width = barWidth, height = barHeight),
                        cornerRadius = CornerRadius(barWidth / 2f, barWidth / 2f),
                    )
                }
            }
            .padding(start = 16.dp, end = 12.dp, top = 8.dp, bottom = 8.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                transformOrigin = TransformOrigin(0f, 0.5f)
                translationY = verticalShiftDp.dp.toPx()
                alpha = contentAlpha
            },
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (line.text.isBlank()) {
            InstrumentalDots(
                active = isActive && isPlaying,
                color = textColor,
            )
        } else {
            Text(
                text = line.text,
                style = SyncedLyricTextStyle.copy(shadow = activeShadow),
                color = textColor,
            )
        }
        val romanized = line.romanized?.takeIf { it.isNotBlank() }
        if (romanized != null) {
            AnimatedVisibility(
                visible = showRomanization,
                enter = fadeIn(tween(220)) + expandVertically(tween(260, easing = FastOutSlowInEasing)),
                exit = fadeOut(tween(180)) + shrinkVertically(tween(220, easing = FastOutSlowInEasing)),
            ) {
                Text(
                    text = romanized,
                    style = SyncedRomanizedTextStyle,
                    color = romanizedColor,
                )
            }
        }
    }
}

@Composable
private fun InstrumentalDots(active: Boolean, color: Color) {
    if (active) {
        val transition = rememberInfiniteTransition(label = "instrumental-dots")
        val phase = transition.animateFloat(
            initialValue = 0f,
            targetValue = (2.0 * PI).toFloat(),
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1400, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "dot-phase",
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .padding(vertical = 8.dp)
                .semantics(mergeDescendants = true) { contentDescription = "…" },
        ) {
            for (i in 0..2) {
                Box(
                    modifier = Modifier
                        .size(9.dp)
                        .graphicsLayer {
                            // Read here, not in composition: frames only update the layer.
                            val wave = (sin(phase.value - i * 0.9f) + 1f) / 2f
                            val s = 0.72f + 0.43f * wave
                            scaleX = s
                            scaleY = s
                            translationY = (-3).dp.toPx() * wave
                            alpha = 0.42f + 0.58f * wave
                        }
                        .clip(CircleShape)
                        .background(color),
                )
            }
        }
    } else {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .padding(vertical = 8.dp)
                .semantics(mergeDescendants = true) { contentDescription = "…" },
        ) {
            for (i in 0..2) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(color.copy(alpha = 0.55f)),
                )
            }
        }
    }
}

@Composable
private fun PlainLyricsView(
    text: String,
    plainRomanized: String?,
    showRomanization: Boolean,
    source: String?,
) {
    val origLines = remember(text) { text.split('\n') }
    val romLines = remember(plainRomanized) {
        plainRomanized?.takeIf { it.isNotBlank() }?.split('\n')
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalEdgeFade()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        origLines.forEachIndexed { idx, line ->
            if (line.isBlank()) {
                Spacer(Modifier.height(14.dp))
            } else {
                val rom = romLines?.getOrNull(idx)?.takeIf { it.isNotBlank() }
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(
                        text = line,
                        style = PlainLyricTextStyle,
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.92f),
                    )
                    if (rom != null) {
                        AnimatedVisibility(
                            visible = showRomanization,
                            enter = fadeIn(tween(220)) + expandVertically(tween(260, easing = FastOutSlowInEasing)),
                            exit = fadeOut(tween(180)) + shrinkVertically(tween(220, easing = FastOutSlowInEasing)),
                        ) {
                            Text(
                                text = rom,
                                style = PlainRomanizedTextStyle,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
        source?.let { src ->
            Text(
                text = src,
                style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.5.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.65f),
                modifier = Modifier.padding(top = 20.dp),
            )
        }
    }
}

private fun Modifier.verticalEdgeFade(): Modifier = this
    .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
    .drawWithContent {
        drawContent()
        drawRect(
            brush = Brush.verticalGradient(
                0f to Color.Transparent,
                0.06f to Color.Black,
                0.90f to Color.Black,
                1f to Color.Transparent,
            ),
            blendMode = BlendMode.DstIn,
        )
    }

@Composable
private fun CenteredMessage(text: String, onRetry: (() -> Unit)? = null) {
    Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(text, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
            if (onRetry != null) {
                OutlinedButton(onClick = onRetry, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.retry))
                }
            }
        }
    }
}

internal fun activeLyricIndex(lines: List<LyricsLine>, positionSeconds: Double): Int {
    if (lines.isEmpty()) return -1
    var active = -1
    for (i in lines.indices) {
        if (lines[i].startSeconds <= positionSeconds + 0.15) {
            active = i
        } else {
            break
        }
    }
    if (active >= 0) {
        val end = lines[active].endSeconds
        if (end != null && positionSeconds > end + 0.5) return -1
    }
    return active
}
