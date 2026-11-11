package expo.modules.bruxanalyzer

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

private const val TAG = "BruxAnalyzer"

class JobService : Service() {
  companion object {
    const val EXTRA_JOB_ID = "jobId"
    const val EXTRA_URI = "uri"
    const val EXTRA_FILE_NAME = "fileName"

    private const val CHANNEL_ID = "brux_jobs"
    private const val ONGOING_ID = 4101
    private const val COMPLETE_ID = 4102
    private const val WAKE_LOCK_TIMEOUT_MS = 3L * 60 * 60 * 1000
    private const val NOTIFICATION_INTERVAL_MS = 500L
    private const val TIMEOUT_MESSAGE = "Android stopped the analysis because it ran too long."
  }

  private val finished = AtomicBoolean(false)
  @Volatile private var cancelled = false
  @Volatile private var worker: Thread? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var jobId = ""
  private var fileName = ""
  private var lastNotifyMs = 0L
  private var lastNotifyStage = ""

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val id = intent?.getStringExtra(EXTRA_JOB_ID)
    val name = intent?.getStringExtra(EXTRA_FILE_NAME)
    val uri = intent?.getStringExtra(EXTRA_URI) ?: ""
    if (id == null || name == null || worker != null) {
      if (worker == null) stopSelf()
      return START_NOT_STICKY
    }
    jobId = id
    fileName = name

    createChannel()
    try {
      startForegroundWithType(progressNotification("uploading", 0.0))
    } catch (e: Exception) {
      Log.e(TAG, "startForeground failed: ${e.javaClass.simpleName}: ${e.message}", e)
      finished.set(true)
      JobStore.complete(
        applicationContext,
        JobResult.failure(id, name, "Could not start the analysis service.")
      )
      stopSelf()
      return START_NOT_STICKY
    }

    acquireWakeLock()
    val t = Thread({ runJob(id, uri, name) }, "brux-job")
    worker = t
    t.start()
    return START_NOT_STICKY
  }

  // Android 14 (dataSync) timeout
  override fun onTimeout(startId: Int) {
    handleTimeout()
  }

  // Android 15+ timeout (mediaProcessing / dataSync)
  override fun onTimeout(startId: Int, fgsType: Int) {
    handleTimeout()
  }

  override fun onDestroy() {
    cancelled = true
    worker?.interrupt()
    if (finished.compareAndSet(false, true)) {
      JobStore.failCurrent(applicationContext, "The analysis was interrupted.")
      releaseWakeLock()
    }
    super.onDestroy()
  }

  // ---- job (Phase 4: import, decode, resample, features) ----

  private fun report(id: String, stage: String, progress: Float) {
    val p = if (progress < 0f) -1.0 else progress.toDouble().coerceIn(0.0, 1.0)
    JobStore.update(id, stage, p)
    maybeNotify(stage, p)
  }

  private fun runJob(id: String, uri: String, name: String) {
    var copy: File? = null
    try {
      if (!AudioDecoder.isSupported(name)) throw AnalysisException(AudioDecoder.ERR_TYPE)

      // 1. "Uploading": copy into app storage
      report(id, "uploading", 0f)
      copy = Importer.copy(applicationContext, uri, name, id, { cancelled }) { p ->
        report(id, "uploading", p)
      }

      // 2. "Analyzing": decode + resample to 16 kHz + feature extraction
      report(id, "analyzing", 0f)
      val features = FeatureExtractor()
      var resampler: Resampler? = null
      val sink = object : SampleSink {
        override fun onFormat(sampleRate: Int) {
          resampler = Resampler(sampleRate) { buf, n -> features.push(buf, n) }
        }

        override fun onSamples(samples: FloatArray, count: Int) {
          resampler?.process(samples, count)
        }
      }
            AudioDecoder.decode(copy, name, sink, { cancelled }) { p -> report(id, "analyzing", p) }
      resampler?.finish()

      // Detector can take a while on long files: show an indeterminate bar.
      report(id, "analyzing", -1f)
      val det = Detector.detect(
        features.h.data, features.m.data, features.l.data, features.h.size,
        features.e.data, features.e.size
      )

      val durationSec = (resampler?.outputSamples ?: 0L) / Resampler.OUT_RATE.toDouble()
      Log.i(TAG, "Analyzed $name: durationSec=$durationSec count=${det.count}")
      finish(
        JobResult(
          id, name, "done", null, det.count, det.episodes, det.possible,
          durationSec, JobResult.nowIso()
        )
      )
    } catch (e: InterruptedException) {
      Log.i(TAG, "Job interrupted")
    } catch (e: JobCancelledException) {
      Log.i(TAG, "Job cancelled")
    } catch (e: AnalysisException) {
      Log.w(TAG, "Job failed: ${e.message}")
      finish(JobResult.failure(id, name, e.message ?: "Analysis failed."))
    } catch (t: Throwable) {
      Log.e(TAG, "Job failed", t)
      finish(JobResult.failure(id, name, t.message ?: "Analysis failed."))
    } finally {
      copy?.delete()
    }
  }

  // ---- finish / timeout ----

  private fun finish(result: JobResult) {
    if (!finished.compareAndSet(false, true)) return
    val accepted = JobStore.complete(applicationContext, result)
    releaseWakeLock()
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    if (accepted) postCompletionNotification(result)
    stopSelf()
  }

  private fun handleTimeout() {
    Log.w(TAG, "Foreground service timed out")
    cancelled = true
    worker?.interrupt()
    finish(JobResult.failure(jobId, fileName, TIMEOUT_MESSAGE))
  }

  // ---- wake lock ----

  private fun acquireWakeLock() {
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BruxAnalyzer:job").apply {
      setReferenceCounted(false)
      acquire(WAKE_LOCK_TIMEOUT_MS)
    }
  }

  private fun releaseWakeLock() {
    try {
      wakeLock?.let { if (it.isHeld) it.release() }
    } catch (e: Exception) {
      Log.w(TAG, "Wake lock release failed", e)
    }
    wakeLock = null
  }

  // ---- notifications ----

  private fun foregroundType(): Int =
    if (Build.VERSION.SDK_INT >= 35) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING
    else ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC

  private fun startForegroundWithType(notification: Notification) {
    val type = foregroundType()
    Log.i(TAG, "Starting foreground service: sdk=${Build.VERSION.SDK_INT}, type=0x${type.toString(16)}")
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(ONGOING_ID, notification, type)
    } else {
      startForeground(ONGOING_ID, notification)
    }
  }

  private fun notificationManager(): NotificationManager =
    getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  private fun createChannel() {
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(
        CHANNEL_ID, "Analysis progress", NotificationManager.IMPORTANCE_LOW
      )
      notificationManager().createNotificationChannel(channel)
    }
  }

  private fun launchIntent(): PendingIntent? {
    val intent = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    return PendingIntent.getActivity(
      this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }

  private fun progressNotification(stage: String, progress: Double): Notification {
    val label = if (stage == "uploading") "Uploading recording…" else "Analyzing…"
    val determinate = progress >= 0
    val pct = (progress.coerceIn(0.0, 1.0) * 100).toInt()
    val title = if (determinate) "$label $pct%" else label
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_upload)
      .setContentTitle(title)
      .setContentText(fileName)
      .setProgress(100, pct, !determinate)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(launchIntent())
      .build()
  }

  /** Updates the ongoing notification at most every 500 ms (always on stage change). */
  private fun maybeNotify(stage: String, progress: Double) {
    val now = SystemClock.elapsedRealtime()
    if (stage == lastNotifyStage && now - lastNotifyMs < NOTIFICATION_INTERVAL_MS) return
    if (finished.get()) return
    lastNotifyStage = stage
    lastNotifyMs = now
    notificationManager().notify(ONGOING_ID, progressNotification(stage, progress))
  }

  private fun postCompletionNotification(r: JobResult) {
    val ok = r.status == "done"
    val title = if (ok) "Analysis complete" else "Analysis failed"
    val text = if (ok) {
      "Analysis complete: ${r.count} grinding events in ${r.fileName}. Open the app to save."
    } else {
      "Analysis failed: ${r.error ?: "unknown error"}"
    }
    val n = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setContentIntent(launchIntent())
      .setAutoCancel(true)
      .build()
    notificationManager().notify(COMPLETE_ID, n)
  }
}