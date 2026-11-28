package dev.pear.remote.app.playback

import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import android.os.Looper
import androidx.annotation.OptIn
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media3.common.Player
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import dev.pear.remote.app.PearRemoteApp
import dev.pear.remote.app.R
import dev.pear.remote.app.ui.MainActivity
import dev.pear.remote.app.ui.decodeCover
import dev.pear.remote.client.ConnectionStatus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/**
 * Hosts the media session: notification, lock-screen controls, media
 * buttons. It runs as a foreground service (type mediaPlayback) while the
 * desktop has a track, playing or paused, so the connection survives the app
 * going to the background. It stops itself when the connection ends while the
 * app isn't visible.
 */
@OptIn(UnstableApi::class)
class RemoteMediaService : MediaSessionService() {
    private var session: MediaSession? = null
    private var player: RemotePlayer? = null
    private val jobs = mutableListOf<Job>()

    override fun onCreate() {
        super.onCreate()
        val app = application as PearRemoteApp
        val placeholder = buildPlaceholderArt()
        val bitmapLoader = InMemoryBitmapLoader(placeholder)
        val p = RemotePlayer(Looper.getMainLooper(), app.controller, app.scope, placeholder?.first)
        // Seed initial state before registering the session so the notification
        // can appear immediately when a track is already loaded on the desktop.
        p.update(app.controller.player.value)
        player = p
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val s = MediaSession.Builder(this, p)
            .setSessionActivity(open)
            .setBitmapLoader(bitmapLoader)
            .build()
        session = s
        // Register with MediaSessionService explicitly: the service is started
        // via startService() without a bound MediaController, so onGetSession()
        // is not invoked automatically and MediaNotificationManager would never
        // observe the session or post the notification without addSession().
        addSession(s)

        jobs += app.scope.launch { app.controller.player.collect { p.update(it) } }
        // Now-playing cover for the notification and lock screen, fetched over the paired connection.
        jobs += app.scope.launch {
            app.controller.player.map { it?.state?.track?.thumb }.distinctUntilChanged().collectLatest { ref ->
                bitmapLoader.setCover(null)
                p.setCover(null)
                if (ref == null) return@collectLatest
                val bytes = app.controller.thumbnails.load(ref) ?: return@collectLatest
                val bmp = withContext(Dispatchers.Default) { decodeCover(bytes) }
                if (bmp != null) {
                    bitmapLoader.setCover(bytes to bmp)
                    p.setCover(bytes)
                } else {
                    app.controller.thumbnails.reportBad(ref)
                }
            }
        }
        // If playback started on the desktop while the app was in the background
        // (when Android 12+ forbids a new foreground start), promote to foreground
        // as soon as the app becomes visible again.
        jobs += app.scope.launch {
            app.policy.visible.collect { visible ->
                val cur = session ?: return@collect
                if (visible && !isPlaybackOngoing && cur.player.playbackState != Player.STATE_IDLE) {
                    onUpdateNotification(cur, true)
                }
            }
        }
        jobs += app.scope.launch {
            combine(app.policy.visible, app.controller.status) { v, st ->
                v || st is ConnectionStatus.Connected ||
                    st is ConnectionStatus.Connecting || st is ConnectionStatus.Retrying
            }.collect { keep -> if (!keep) stopSelfCleanly() }
        }
    }

    /** Renders the neutral cover placeholder (a music note on grey) as PNG + Bitmap. */
    private fun buildPlaceholderArt(): Pair<ByteArray, Bitmap>? = try {
        val size = 256
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawColor(0xFF616161.toInt())
        ContextCompat.getDrawable(this, R.drawable.ic_art_placeholder)?.apply {
            setBounds(size / 4, size / 4, size * 3 / 4, size * 3 / 4)
            draw(canvas)
        }
        val bytes = ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        bytes to bmp
    } catch (_: Exception) {
        null
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    /**
     * Keeps the service in the foreground (and the notification pinned) for as
     * long as there is a track, also while paused. By default media3 only does
     * that while playing, which lets Android cache or freeze the process when
     * the app is in the background and paused, killing the socket. On Android
     * 12+ we only request foreground promotion when the app is visible or the
     * service is already in the foreground, avoiding
     * ForegroundServiceStartNotAllowedException. [ConnectionPolicy] ends the
     * connection, and with it the service and the notification, after the idle
     * period.
     */
    override fun onUpdateNotification(session: MediaSession, startInForegroundRequired: Boolean) {
        val hasTrack = session.player.playbackState != Player.STATE_IDLE
        val app = application as PearRemoteApp
        val canStartForeground = Build.VERSION.SDK_INT < 31 || isPlaybackOngoing || app.policy.visible.value
        super.onUpdateNotification(session, (startInForegroundRequired || hasTrack) && canStartForeground)
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val app = application as PearRemoteApp
        val playing = isPlaybackOngoing && (
            player?.let {
                it.playWhenReady && (it.playbackState == Player.STATE_READY || it.playbackState == Player.STATE_BUFFERING)
            } ?: false
            )
        app.policy.onTaskRemoved(playing)
        if (!playing) stopSelfCleanly()
    }

    /** Stops without sending anything to the desktop (never pauses its music). */
    private fun stopSelfCleanly() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        session?.let { s ->
            if (isSessionAdded(s)) removeSession(s)
            s.release()
        }
        session = null
        player?.release()
        player = null
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        session?.let { s ->
            if (isSessionAdded(s)) removeSession(s)
            s.release()
        }
        session = null
        player?.release()
        player = null
        super.onDestroy()
    }

    /**
     * Synchronous in-memory [BitmapLoader]. Returning an already-completed
     * future ensures DefaultMediaNotificationProvider attaches the cover
     * immediately without scheduling an async callback (which in media3
     * bypasses [onUpdateNotification] and drops foreground state while paused).
     * Also refuses URI loads so the service never touches the network.
     */
    @OptIn(UnstableApi::class)
    private class InMemoryBitmapLoader(
        private val placeholder: Pair<ByteArray, Bitmap>?,
    ) : BitmapLoader {
        @Volatile
        private var cover: Pair<ByteArray, Bitmap>? = null

        fun setCover(pair: Pair<ByteArray, Bitmap>?) {
            cover = pair
        }

        override fun supportsMimeType(mimeType: String): Boolean =
            mimeType == "image/jpeg" || mimeType == "image/png" || mimeType == "image/webp"

        override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> {
            val cached = cover?.takeIf { it.first === data || it.first.contentEquals(data) }?.second
                ?: placeholder?.takeIf { it.first === data || it.first.contentEquals(data) }?.second
            val bmp = cached ?: decodeCover(data)
            return if (bmp != null) {
                Futures.immediateFuture(bmp)
            } else {
                Futures.immediateFailedFuture(IllegalArgumentException("Invalid artwork bytes"))
            }
        }

        override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> =
            Futures.immediateFailedFuture(UnsupportedOperationException("Remote artwork URIs are not loaded"))
    }
}
