import UIKit
import Capacitor

/// El controlador de la app: el de Capacitor más los plugins que viven DENTRO
/// del proyecto (no en node_modules), que Capacitor no descubre solo.
///
/// Lo usan SceneDelegate.swift y Main.storyboard.
class TentareBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(SignInWithApplePlugin())
        // Las próximas clases para el widget de la pantalla de inicio.
        bridge?.registerPluginInstance(ProximaClasePlugin())
        // «Tu clase empieza en 15 minutos», programado en el propio iPhone.
        bridge?.registerPluginInstance(AvisosLocalesPlugin())
        // Bloqueo opcional con Face ID / código del iPhone (Preferencias).
        bridge?.registerPluginInstance(BloqueoPlugin())
        // El diálogo oficial de Apple para valorar la app en el App Store.
        bridge?.registerPluginInstance(ValoracionPlugin())
        // Abrir el alta web en el Safari del iPhone (app Manager).
        bridge?.registerPluginInstance(SafariExternoPlugin())
        // Deslizar desde el borde izquierdo para volver, como en cualquier app
        // del iPhone. La web navega con `history.pushState`, así que cada
        // pantalla deja su entrada y el gesto vuelve a la anterior (Next lo
        // recibe como un `popstate`). La transición de la web NO se anima en
        // este caso (lib/student/transiciones.ts): WebKit ya anima el gesto.
        webView?.allowsBackForwardNavigationGestures = true
    }
}

/// Abre una dirección de Tentare en Safari, fuera de la app. Solo https y solo hosts propios.
@objc(SafariExternoPlugin)
public class SafariExternoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SafariExternoPlugin"
    public let jsName = "SafariExterno"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "abrir", returnType: CAPPluginReturnPromise)
    ]

    private static let hosts: Set<String> = ["www.tentare.app", "tentare.app", "admin.tentare.app"]

    @objc func abrir(_ call: CAPPluginCall) {
        guard let texto = call.getString("url"), let url = URL(string: texto), url.scheme == "https",
              let host = url.host, Self.hosts.contains(host) else {
            call.reject("Dirección no permitida", "URL_NO_PERMITIDA")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { abierta in
                if abierta { call.resolve() } else { call.reject("No se ha podido abrir Safari") }
            }
        }
    }
}
