package dev.pear.remote.app.ui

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.pear.remote.app.R
import dev.pear.remote.client.PlayerSnapshot
import dev.pear.remote.protocol.LyricsLine
import dev.pear.remote.protocol.PlaybackStatus
import dev.pear.remote.protocol.ServerMessage
import kotlinx.coroutines.delay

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
                    style = MaterialTheme.typography.titleMedium,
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
            if (hasSynced && !autoFollow) {
                TextButton(onClick = { autoFollow = true }) {
                    Text(stringResource(R.string.lyrics_sync))
                }
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            val currentSnap = snap
            val syncedLines = loaded?.lines
            val plainText = loaded?.plain
            if (track == null || currentSnap == null) {
                CenteredMessage(stringResource(R.string.remote_nothing_playing))
            } else {
                when {
                    lyricsState is LyricsState.NotSupported -> CenteredMessage(stringResource(R.string.lyrics_update_desktop))
                    lyricsState is LyricsState.Loading || (lyricsState is LyricsState.Loaded && lyricsState.lyrics.videoId != videoId) -> {
                        val loadingLabel = stringResource(R.string.loading)
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(Modifier.semantics { contentDescription = loadingLabel })
                        }
                    }
                    lyricsState is LyricsState.Error && lyricsState.videoId == videoId -> {
                        CenteredMessage(
                            text = stringResource(lyricsState.messageRes),
                            onRetry = { vm.loadLyrics(lyricsState.videoId, force = true) },
                        )
                    }
                    loaded != null && syncedLines != null -> {
                        SyncedLyricsView(
                            lyrics = loaded,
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
                    loaded != null && plainText != null -> {
                        PlainLyricsView(
                            text = plainText,
                            plainRomanized = loaded.plainRomanized,
                            showRomanization = vm.showRomanization,
                            source = loaded.source,
                        )
                    }
                    loaded != null -> CenteredMessage(stringResource(R.string.lyrics_empty))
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

    var now by remember { mutableLongStateOf(System.nanoTime()) }
    LaunchedEffect(snap) {
        while (snap.state.playback.status == PlaybackStatus.PLAYING) {
            now = System.nanoTime()
            delay(150)
        }
        now = System.nanoTime()
    }
    val pos = snap.positionAt(now)
    val activeIndex = activeLyricIndex(lines, pos)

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
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        itemsIndexed(lines, key = { i, l -> "$i-${l.startSeconds}" }) { index, line ->
            val isActive = index == activeIndex
            val isPast = activeIndex >= 0 && index < activeIndex
            val displayText = line.text.ifBlank { "•••" }
            val romanized = if (showRomanization) line.romanized?.takeIf { it.isNotBlank() } else null
            val seekLabel = stringResource(R.string.lyrics_seek_line, formatTime(line.startSeconds))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(onClickLabel = seekLabel, role = Role.Button) { onSeek(line.startSeconds) }
                    .padding(horizontal = 4.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = displayText,
                    style = if (isActive) {
                        MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold, lineHeight = 32.sp)
                    } else {
                        MaterialTheme.typography.titleMedium.copy(lineHeight = 26.sp)
                    },
                    color = when {
                        isActive -> MaterialTheme.colorScheme.primary
                        isPast -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.55f)
                        else -> MaterialTheme.colorScheme.onSurface.copy(alpha = 0.85f)
                    },
                )
                if (romanized != null) {
                    Text(
                        text = romanized,
                        style = if (isActive) {
                            MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Medium, lineHeight = 22.sp)
                        } else {
                            MaterialTheme.typography.bodyMedium.copy(lineHeight = 20.sp)
                        },
                        color = when {
                            isActive -> MaterialTheme.colorScheme.primary.copy(alpha = 0.85f)
                            isPast -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.45f)
                            else -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f)
                        },
                    )
                }
            }
        }
        lyrics.source?.let { src ->
            item(key = "source") {
                Text(
                    text = src,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 20.dp),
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
    val romLines = if (showRomanization && !plainRomanized.isNullOrBlank()) {
        plainRomanized.split('\n')
    } else {
        null
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(if (romLines != null) 8.dp else 20.dp),
    ) {
        if (romLines == null) {
            Text(
                text = text,
                style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 28.sp),
            )
        } else {
            val origLines = text.split('\n')
            origLines.forEachIndexed { idx, line ->
                if (line.isBlank()) {
                    Spacer(Modifier.height(8.dp))
                } else {
                    val rom = romLines.getOrNull(idx)?.takeIf { it.isNotBlank() }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = line,
                            style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 26.sp),
                        )
                        if (rom != null) {
                            Text(
                                text = rom,
                                style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 20.sp),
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
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = if (romLines != null) Modifier.padding(top = 12.dp) else Modifier,
            )
        }
    }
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
