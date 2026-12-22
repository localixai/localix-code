package ai.localix.code.phone

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/**
 * The menu under a long press on the app's icon: New Session, there from the app's first start,
 * then the last chats as the page tells them. Each opens the app by its own link (`app-links.ts`),
 * so an icon pressed with the app closed comes to the same place. New Session is set here and not
 * in the app's resources: Android closes a running app's window to open a shortcut from those.
 */
class Shortcuts(private val context: Context) {
  /** Shows New Session and `chats`, the last ones first. */
  fun show(chats: List<RecentArg>) {
    val fresh = shortcut(NEW, "New Session", R.drawable.ic_shortcut_new, NEW_LINK, 0)
    val rest = chats.mapIndexed { at, chat ->
      shortcut("chat:${chat.id}", chat.title, R.drawable.ic_shortcut_chat, chat.link, at + 1)
    }
    val room = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)
    ShortcutManagerCompat.setDynamicShortcuts(context, (listOf(fresh) + rest).take(room))
  }

  /** New Session alone, where the app has shown no chats yet. */
  fun begin() {
    if (ShortcutManagerCompat.getDynamicShortcuts(context).isEmpty()) show(emptyList())
  }

  private fun shortcut(id: String, title: String, icon: Int, link: String, at: Int) =
    ShortcutInfoCompat.Builder(context, id)
      .setShortLabel(title)
      .setIcon(IconCompat.createWithResource(context, icon))
      .setRank(at)
      .setIntent(
        Intent(Intent.ACTION_VIEW, Uri.parse(link))
          .setPackage(context.packageName)
          .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      )
      .build()

  private companion object {
    const val NEW = "new"
    const val NEW_LINK = "ai.localix.code://new"
  }
}
