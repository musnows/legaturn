package top.musnow.piano

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.view.View
import android.view.View.MeasureSpec
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.FrameLayout
import android.webkit.*
import android.window.OnBackInvokedDispatcher
import java.net.URLConnection

class MainActivity : Activity() {
    private lateinit var view: WebView
    private var chooser: ValueCallback<Array<Uri>>? = null
    private var recording: PianoRecorder? = null
    private var foreground = false
    private var pendingPickup: PickupMode? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        view = WebView(this)
        view.setBackgroundColor(Color.rgb(246, 247, 243))
        view.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        val frame = LandscapeFrame()
        frame.setBackgroundColor(Color.WHITE)
        frame.addView(view)
        frame.setOnApplyWindowInsetsListener { target, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val safe = insets.getInsets(WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                target.setPadding(safe.left, safe.top, safe.right, safe.bottom)
                WindowInsets.CONSUMED
            } else {
                target.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                insets.consumeSystemWindowInsets()
            }
        }
        setContentView(frame)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest) = true

            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse {
                val uri = request.url
                val path = uri.path.orEmpty().removePrefix("/")
                if (uri.host == "appassets.androidplatform.net" && uri.scheme == "https" &&
                    !path.contains("..")) {
                    if (path == "score-download" && request.method == "GET" && !request.isForMainFrame) {
                        val url = request.requestHeaders.entries
                            .firstOrNull { it.key.equals("X-Score-URL", ignoreCase = true) }?.value
                        return ScoreDownload.fetch(url)
                    }
                    val mime = when (path.substringAfterLast('.')) {
                        "js" -> "text/javascript"
                        "musicxml" -> "application/xml"
                        else -> URLConnection.guessContentTypeFromName(path)
                    }
                    try {
                        return WebResourceResponse(mime, "UTF-8", assets.open(path))
                    } catch (_: java.io.IOException) { }
                }
                return WebResourceResponse("text/plain", "UTF-8", 404, "Not found", emptyMap(), null)
            }

            override fun onPageStarted(v: WebView, url: String, favicon: android.graphics.Bitmap?) {
                stopListening()
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, callback: ValueCallback<Array<Uri>>,
                                           params: FileChooserParams): Boolean {
                chooser?.onReceiveValue(null)
                chooser = callback
                val picker = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    // Some document providers classify .musicxml as generic binary.
                    // The importer checks both the extension and the MusicXML content.
                    putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(
                        "application/xml", "text/xml", "application/vnd.recordare.musicxml+xml",
                        "application/octet-stream"
                    ))
                }
                startActivityForResult(picker, 10)
                return true
            }
        }
        view.addJavascriptInterface(PianoBridge(), "Piano")
        view.loadUrl("https://appassets.androidplatform.net/index.html")
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, ::handleBack
            )
        }
    }

    // Some large-screen window managers ignore the requested activity orientation.
    private inner class LandscapeFrame : FrameLayout(this@MainActivity) {
        override fun onMeasure(widthSpec: Int, heightSpec: Int) {
            val width = MeasureSpec.getSize(widthSpec)
            val height = MeasureSpec.getSize(heightSpec)
            setMeasuredDimension(width, height)
            val w = (width - paddingLeft - paddingRight).coerceAtLeast(0)
            val h = (height - paddingTop - paddingBottom).coerceAtLeast(0)
            view.measure(MeasureSpec.makeMeasureSpec(maxOf(w, h), MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(minOf(w, h), MeasureSpec.EXACTLY))
        }

        override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
            val width = right - left - paddingLeft - paddingRight
            val height = bottom - top - paddingTop - paddingBottom
            val x = paddingLeft + (width - view.measuredWidth) / 2
            val y = paddingTop + (height - view.measuredHeight) / 2
            view.layout(x, y, x + view.measuredWidth, y + view.measuredHeight)
            view.rotation = if (height > width) 90f else 0f
        }
    }

    override fun onActivityResult(code: Int, result: Int, intent: Intent?) {
        super.onActivityResult(code, result, intent)
        if (code == 10) {
            val uri = intent?.data?.takeIf { result == RESULT_OK && it.scheme == "content" }
            chooser?.onReceiveValue(uri?.let { arrayOf(it) })
            chooser = null
        }
    }

    private inner class PianoBridge {
        @JavascriptInterface fun versionName(): String =
            packageManager.getPackageInfo(packageName, 0).versionName.orEmpty()

        @JavascriptInterface fun start(mode: String) = runOnUiThread {
            val pickup = PickupMode.entries.firstOrNull { it.name == mode } ?: PickupMode.GRADED
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                startListening(pickup)
            } else {
                pendingPickup = pickup
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 11)
            }
        }

        @JavascriptInterface fun stop() = runOnUiThread { stopListening() }

        @JavascriptInterface fun keepScreenOn(enabled: Boolean) = runOnUiThread {
            view.keepScreenOn = enabled && foreground
        }
    }

    override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, names, results)
        if (code != 11) return
        val pickup = pendingPickup ?: return
        pendingPickup = null
        if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) startListening(pickup)
        else emit("micState('denied')")
    }

    private fun emit(script: String) {
        if (!isDestroyed) view.evaluateJavascript("window.$script", null)
    }

    private fun startListening(pickup: PickupMode) {
        if (recording != null || !foreground) return
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val session = PianoRecorder(pickup) { source, event ->
            runOnUiThread {
                if (recording === source) {
                    emit(event)
                    if (event == "micState('error')") stopListening()
                }
            }
        }
        recording = session
        session.start()
    }

    private fun stopListening() {
        pendingPickup = null
        recording?.cancel()
        recording = null
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun onResume() {
        super.onResume()
        foreground = true
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.apply {
                systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsets.Type.systemBars())
            }
        }
    }

    override fun onStop() {
        foreground = false
        stopListening()
        view.keepScreenOn = false
        emit("pausePlayback?.()")
        emit("micState?.('off')")
        super.onStop()
    }

    override fun onBackPressed() = handleBack()

    private fun handleBack() {
        view.evaluateJavascript("window.backAction?.()") { handled ->
            if (handled != "true") finish()
        }
    }

    override fun onDestroy() {
        stopListening()
        chooser?.onReceiveValue(null)
        view.destroy()
        super.onDestroy()
    }
}
