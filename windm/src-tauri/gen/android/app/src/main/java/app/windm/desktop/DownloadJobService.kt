package app.windm.desktop

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Android 14+: keeps WinDM's process alive for downloads the user started, as a "user-initiated data transfer" job.
 * Unlike the foreground service (type dataSync, about 6 hours a day on Android 15+), such a job has no daily limit;
 * it shows the same "Downloading…" notification. It can only be started while WinDM is on screen; otherwise, and on
 * older Android, [DownloadService] does the job. The engine drives both through [DownloadService.update].
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
class DownloadJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    current = params
    instance = this
    requested = false
    running = true
    setNotification(
      params,
      DownloadService.NOTIFICATION_ID,
      DownloadService.build(this, lastTitle, lastText, lastProgress),
      JOB_END_NOTIFICATION_POLICY_REMOVE
    )
    return true // keeps running until finish()
  }

  /** The system stopped the job (network lost, user stopped it in Task Manager, …): the engine starts it again. */
  override fun onStopJob(params: JobParameters): Boolean {
    running = false
    current = null
    instance = null
    return false
  }

  companion object {
    private const val JOB_ID = 4703

    @Volatile var running = false
      private set

    /** Scheduled, not started yet: scheduling again would replace (restart) it. */
    @Volatile private var requested = false
    @Volatile private var current: JobParameters? = null
    @Volatile private var instance: DownloadJobService? = null
    @Volatile private var lastTitle = "Downloading"
    @Volatile private var lastText = ""
    @Volatile private var lastProgress = -1

    val active: Boolean get() = running || requested

    /** Asks for the job; false when the system won't run one now (WinDM not on screen, the user turned it off). */
    fun start(ctx: Context, title: String, text: String, progress: Int): Boolean {
      if (active) return true
      lastTitle = title
      lastText = text
      lastProgress = progress
      return try {
        val js = ctx.getSystemService(JobScheduler::class.java) ?: return false
        if (!js.canRunUserInitiatedJobs()) return false
        val info = JobInfo.Builder(JOB_ID, ComponentName(ctx, DownloadJobService::class.java))
          .setUserInitiated(true)
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
          .build()
        val ok = js.schedule(info) == JobScheduler.RESULT_SUCCESS
        requested = ok
        ok
      } catch (_: Exception) {
        false
      }
    }

    fun remember(title: String, text: String, progress: Int) {
      lastTitle = title
      lastText = text
      lastProgress = progress
    }

    /** Nothing downloads any more: end the job (its notification goes with it). */
    fun finish(ctx: Context) {
      val svc = instance
      val params = current
      running = false
      requested = false
      current = null
      instance = null
      try {
        if (svc != null && params != null) svc.jobFinished(params, false)
        else ctx.getSystemService(JobScheduler::class.java)?.cancel(JOB_ID)
      } catch (_: Exception) {}
    }
  }
}
