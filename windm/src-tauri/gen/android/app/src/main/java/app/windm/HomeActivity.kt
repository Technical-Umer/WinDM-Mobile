package app.windm

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * WinDM's main screen as Android knows it: [MainActivity] under another name, so that `.MainActivity`, the name the
 * home screen's icon is saved under, can go through [LauncherActivity] (AndroidManifest) without the icon disappearing.
 */
class HomeActivity : MainActivity()

/**
 * WinDM's icon. Nothing to see: WinDM open already (its main screen, or the browser over it) comes back as it was left;
 * else its main screen starts. The main screen can't be the icon itself: it is singleTask, so opening it closes what
 * lies over it, the browser and its page (owner, 2026-12-27), and a window of its own for the browser showed up as a
 * second app in Recents (owner, 2027-01-01).
 */
class LauncherActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (isTaskRoot) startActivity(Intent(this, HomeActivity::class.java))
    finish()
  }
}
