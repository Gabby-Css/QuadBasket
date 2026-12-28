package com.gabbycss.quadbasket

import android.content.Context
import android.os.Build
import android.view.View
import android.webkit.WebView

/** A web view that can go on believing it is on screen, so the page is not slowed down while the bot runs. */
class BotWebView(context: Context) : WebView(context) {
    var keepAwake = false
        set(value) {
            field = value
            super.onWindowVisibilityChanged(if (value) View.VISIBLE else windowVisibility)
            if (Build.VERSION.SDK_INT >= 26) {
                setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !value)
            }
        }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(if (keepAwake) View.VISIBLE else visibility)
    }
}
