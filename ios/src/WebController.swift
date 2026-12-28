import UIKit
import WebKit
import UserNotifications

/// The single full-screen web view and the bridge to the page.
final class WebController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate,
                           UIScrollViewDelegate {
    static let background = UIColor(red: 0x14 / 255.0, green: 0x12 / 255.0, blue: 0x2B / 255.0, alpha: 1)

    private var web: WKWebView!
    private var barStyle = UIStatusBarStyle.lightContent
    private var ready = false
    private var active = true

    override var preferredStatusBarStyle: UIStatusBarStyle { barStyle }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = WebController.background

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(SchemeHandler(), forURLScheme: "qb")
        config.userContentController.add(self, name: "qb")

        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"
        let shell = """
        window.QB_SHELL = { platform: "ios", version: \(WebController.json(version)) };
        window.QBNative = { post: function (s) { window.webkit.messageHandlers.qb.postMessage(String(s)); } };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: shell, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let lockZoom = """
        (function () {
          var m = document.querySelector('meta[name=viewport]');
          if (!m) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
          m.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: lockZoom, injectionTime: .atDocumentEnd, forMainFrameOnly: true))

        web = WKWebView(frame: view.bounds, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = WebController.background
        web.scrollView.backgroundColor = WebController.background
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.delegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        loadPage()
    }

    private func loadPage() {
        ready = false
        if let url = URL(string: "qb://app/index.html") { web.load(URLRequest(url: url)) }
    }

    func setActive(_ on: Bool) {
        active = on
        sendState()
    }

    // MARK: page -> app

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.`protocol` == "qb",
              let text = message.body as? String, let data = text.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        let string: (String) -> String = { object[$0] as? String ?? "" }

        switch string("type") {
        case "ready":
            ready = true
            sendState()
        case "theme":
            applyTheme(dark: object["dark"] as? Bool ?? true, bar: string("bar"))
        case "notify":
            notify(id: string("id"), title: string("title"), body: string("body"))
        case "askNotify":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in
                DispatchQueue.main.async { self.sendState() }
            }
        case "open":
            if let url = URL(string: string("url")) { openOutside(url) }
        case "save":
            if let url = exportURL(string("name")),
               (try? Data(string("text").utf8).write(to: url, options: .atomic)) != nil {
                share(url)
            }
        case "copyAsset":
            var path = string("path")
            if path.hasPrefix("./") { path.removeFirst(2) }
            if !path.hasPrefix("/"), let source = SchemeHandler.bundled(path), let url = exportURL(string("name")),
               let bytes = try? Data(contentsOf: source), (try? bytes.write(to: url, options: .atomic)) != nil {
                share(url)
            }
        case "haptic":
            haptic(string("kind"))
        case "http":
            Broker.http(object) { [weak self] answer in self?.send(answer) }
        case "secret":
            send(Broker.secret(object))
        default:
            break // "background" does not apply on iOS
        }
    }

    // MARK: app -> page

    private func send(_ event: [String: Any]) {
        guard ready else { return }
        web.evaluateJavaScript("window.qbEvent && window.qbEvent(\(WebController.json(event)))", completionHandler: nil)
    }

    private static func json(_ value: Any) -> String {
        // Wrapped in an array because older systems only serialise arrays and objects.
        guard let data = try? JSONSerialization.data(withJSONObject: [value]),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return String(text.dropFirst().dropLast())
    }

    private func sendState() {
        guard ready else { return }
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let notify: String
            switch settings.authorizationStatus {
            case .notDetermined: notify = "ask"
            case .denied: notify = "denied"
            default: notify = "granted"
            }
            DispatchQueue.main.async {
                let event: [String: Any] = ["type": "state", "notify": notify, "active": self.active]
                self.web.evaluateJavaScript("window.qbEvent && window.qbEvent(\(WebController.json(event)))",
                                            completionHandler: nil)
            }
        }
    }

    // MARK: actions

    private func applyTheme(dark: Bool, bar: String) {
        guard bar.count == 7, bar.hasPrefix("#"), let value = UInt32(bar.dropFirst(), radix: 16) else { return }
        let color = UIColor(red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255,
                            blue: CGFloat(value & 0xFF) / 255, alpha: 1)
        view.backgroundColor = color
        view.window?.backgroundColor = color
        web.backgroundColor = color
        web.scrollView.backgroundColor = color
        barStyle = dark ? .lightContent : .darkContent
        setNeedsStatusBarAppearanceUpdate()
    }

    private func notify(id: String, title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        // The same identifier replaces the earlier notification.
        let request = UNNotificationRequest(identifier: id.isEmpty ? "quadbasket" : id, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
    }

    private func haptic(_ kind: String) {
        switch kind {
        case "win": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "loss": UINotificationFeedbackGenerator().notificationOccurred(.error)
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }

    private func exportURL(_ name: String) -> URL? {
        var safe = name.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "\\", with: "_")
        while safe.hasPrefix(".") { safe.removeFirst() }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("exports", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent(safe.isEmpty ? "file.txt" : String(safe.suffix(100)))
    }

    private func share(_ url: URL) {
        guard presentedViewController == nil else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        // iPad shows the sheet as a popover and needs a place to point at.
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        present(sheet, animated: true)
    }

    private func openOutside(_ url: URL) {
        if ["https", "mailto"].contains(url.scheme?.lowercased() ?? "") {
            UIApplication.shared.open(url)
        }
    }

    // MARK: web view delegates

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { nil }

    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        scrollView.pinchGestureRecognizer?.isEnabled = false
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == "qb" && url.host == "app" {
            decisionHandler(.allow)
        } else {
            openOutside(url)
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { openOutside(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loadPage()
    }

    #if DEBUG
    /// Simulator test: writes what the page reports to Documents/smoke.txt.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard ProcessInfo.processInfo.environment["QB_SMOKE"] == "1" else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
            let probe = "[document.querySelector('#app')?.getAttribute('data-ready'), window.QB_SHELL?.platform, document.title].join('|')"
            webView.evaluateJavaScript(probe) { result, _ in
                var report = String(describing: result ?? "none")
                let write = {
                    let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                    try? report.write(to: folder.appendingPathComponent("smoke.txt"), atomically: true, encoding: .utf8)
                }
                // scripts/broker-check.js, handed in by the test
                guard let check = ProcessInfo.processInfo.environment["QB_CHECK"] else { return write() }
                let code = "return await " + check.replacingOccurrences(of: "(?m)^//.*$", with: "", options: .regularExpression)
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                webView.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { outcome in
                    switch outcome {
                    case .success(let value): report += "|" + String(describing: value)
                    case .failure(let error): report += "|" + error.localizedDescription
                    }
                    write()
                }
            }
        }
    }
    #endif
}
