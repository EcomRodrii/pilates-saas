import Foundation
import StoreKit
import UIKit
import Capacitor

/// Pide a iOS su diálogo oficial de valoración en el App Store.
///
/// Lo llama `pedirValoracionAppStore()` (lib/nativo/puente.ts) con los momentos que se cumplen.
/// Aquí se decide si toca: cada momento una sola vez, 120 días entre peticiones y «semanas»
/// solo a partir de 21 días desde que se abrió la app. Apple decide después si lo enseña.
@objc(ValoracionPlugin)
public class ValoracionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ValoracionPlugin"
    public let jsName = "Valoracion"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pedir", returnType: CAPPluginReturnPromise)
    ]

    private static let origenes: Set<String> = ["www.tentare.app", "tentare.app"]
    private static let claveInicio = "valoracion.primerUso"
    private static let claveUltima = "valoracion.ultima"
    private static let claveHechos = "valoracion.momentos"
    private static let dia: TimeInterval = 86_400

    override public func load() {
        let d = UserDefaults.standard
        if d.object(forKey: Self.claveInicio) == nil { d.set(Date(), forKey: Self.claveInicio) }
    }

    /// `{ momentos: string[] }` → `{ pedida: boolean, motivo?: string }`. `pedida` = se ha solicitado, no que se haya visto.
    @objc func pedir(_ call: CAPPluginCall) {
        let momentos = call.getArray("momentos", String.self) ?? []
        DispatchQueue.main.async {
            guard let url = self.bridge?.webView?.url, url.scheme == "https",
                  let host = url.host, Self.origenes.contains(host) else {
                call.reject("Origen no permitido", "ORIGEN_NO_PERMITIDO")
                return
            }
            let d = UserDefaults.standard
            let ahora = Date()
            if let ultima = d.object(forKey: Self.claveUltima) as? Date, ahora.timeIntervalSince(ultima) < 120 * Self.dia {
                call.resolve(["pedida": false, "motivo": "pedida-hace-menos-de-120-dias"])
                return
            }
            var hechos = d.stringArray(forKey: Self.claveHechos) ?? []
            let inicio = d.object(forKey: Self.claveInicio) as? Date ?? ahora
            let momento = momentos.first { m in
                guard !hechos.contains(m) else { return false }
                switch m {
                case "primera-clase", "primer-objetivo": return true
                case "semanas": return ahora.timeIntervalSince(inicio) >= 21 * Self.dia
                default: return false
                }
            }
            guard let momento else {
                call.resolve(["pedida": false, "motivo": "sin-momento-pendiente"])
                return
            }
            guard let escena = self.bridge?.viewController?.view.window?.windowScene,
                  escena.activationState == .foregroundActive else {
                call.resolve(["pedida": false, "motivo": "sin-escena-activa"])
                return
            }
            hechos.append(momento)
            d.set(hechos, forKey: Self.claveHechos)
            d.set(ahora, forKey: Self.claveUltima)
            if #available(iOS 16.0, *) {
                Task { @MainActor in AppStore.requestReview(in: escena) }
            } else {
                SKStoreReviewController.requestReview(in: escena)
            }
            call.resolve(["pedida": true])
        }
    }
}
