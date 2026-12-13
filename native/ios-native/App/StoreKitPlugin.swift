//
//  StoreKitPlugin.swift
//  POWALIFTA — Capacitor plugin exposing StoreKit 2 coach subscriptions to the web app.
//
//  JS name: "PowaIAP". The web app calls, feature-detected:
//      window.Capacitor.Plugins.PowaIAP.getProducts()
//      window.Capacitor.Plugins.PowaIAP.purchase({ productId, appAccountToken })
//      window.Capacitor.Plugins.PowaIAP.restore()
//      window.Capacitor.Plugins.PowaIAP.getEntitlements()
//      window.Capacitor.Plugins.PowaIAP.manageSubscriptions()
//  and for marketplace programs (one-off, non-consumable; apple-programs.js in the web app):
//      .getProgramProducts({ productIds })      .purchaseProgram({ productId, appAccountToken })
//      .finishProgramTransaction({ transactionId })   .getProgramEntitlements()   .restorePrograms()
//      event "iapProgramTransaction" { jws, productId, transactionId }
//
//  Design notes:
//  - StoreKit 2 only (iOS 15+). On anything older every method rejects with
//    "unavailable" and the web layer keeps the tier-blind UI (no paywall).
//  - `purchase` accepts the caller's Supabase user id as appAccountToken (a UUID).
//    Apple embeds it in the signed transaction, so the server can verify that the
//    JWS being redeemed belongs to the authenticated caller — a replayed JWS from
//    another account fails the check server-side.
//  - Every success path returns the raw `jwsRepresentation` (Apple-signed JWS).
//    The web layer POSTs it to the `apple-iap` edge function, which verifies the
//    certificate chain + signature server-side and writes subscription_tier.
//    The client NEVER writes tier itself (profiles privilege guard blocks it anyway).
//  - Transactions are finished immediately after we hand the JWS to JS: the
//    entitlement lives on Apple's side (currentEntitlements), and the web app
//    syncs the highest current entitlement on every launch and resume
//    (app.js syncAppleEntitlements), so a failed server sync is retried: nothing is lost.
//  - Renewals/upgrades arrive via Transaction.updates while the app runs; we
//    notify the webview ("iapTransaction" event) so it can re-sync. Those that land
//    during launch, before the page is listening, are retained until it is.
//
//  Registered via CAPBridgedPlugin (Capacitor 6) — no ObjC .m file needed.
//  Injected into the Xcode project by native/scripts/inject-iap.rb (cap sync
//  regenerates the project config and would otherwise drop the registration).
//
import Foundation
import UIKit
import Capacitor
import StoreKit

@objc(StoreKitPlugin)
public class StoreKitPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StoreKitPlugin"
    public let jsName = "PowaIAP"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getEntitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manageSubscriptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise),
        // Marketplace programs (non-consumables, com.powalifta.app.program.*), 13 Dec 2026:
        CAPPluginMethod(name: "getProgramProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchaseProgram", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishProgramTransaction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getProgramEntitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restorePrograms", returnType: CAPPluginReturnPromise)
    ]

    // Marketplace programs: each listing that sells in the app has its own non-consumable product, named
    // com.powalifta.app.program.<slug> (marketplace_programs.apple_product_id; the database refuses any other
    // shape). The ids are not listed here: the web app reads them from the published listings and asks for them.
    // Unlike a plan, a program transaction is NOT finished on arrival: the web app sends it to apple-iap, and only
    // when the server has recorded the sale (or answered for good) does it call finishProgramTransaction. Until
    // then StoreKit hands it back through Transaction.updates at every launch, so a purchase whose first sync
    // failed is sent again. The program stays the buyer's either way (currentEntitlements), and restorePrograms
    // re-sends every one.
    static let programPrefix = "com.powalifta.app.program."
    static func isProgramId(_ id: String) -> Bool {
        guard id.hasPrefix(programPrefix), id.count > programPrefix.count, id.count <= 100 else { return false }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789._-")
        return id.unicodeScalars.allSatisfy { allowed.contains($0) }
    }

    // The coach auto-renewable subscriptions (App Store Connect product ids): each plan monthly
    // and yearly, all in the "Coach Plans" group. Yearly ones that don't exist in App Store
    // Connect yet are simply not returned. Keep in sync with PRODUCT_TIERS in
    // supabase/functions/apple-iap + apple-notifications and IAP_TIER_META in app.js.
    static let productIds = [
        "com.powalifta.app.coach.basic",
        "com.powalifta.app.coach.pro",
        "com.powalifta.app.coach.premium",
        "com.powalifta.app.coach.basic.yearly",
        "com.powalifta.app.coach.pro.yearly",
        "com.powalifta.app.coach.premium.yearly"
    ]

    private var updatesTask: Task<Void, Never>?

    override public func load() {
        // Listen for renewals / Ask-to-Buy approvals / upgrades that finish while
        // the app is running, and let the web layer know so it re-syncs the tier.
        if #available(iOS 15.0, *) {
            updatesTask = Task.detached { [weak self] in
                for await update in Transaction.updates {
                    guard case .verified(let txn) = update else { continue }
                    let jws = update.jwsRepresentation
                    if StoreKitPlugin.isProgramId(txn.productID) {
                        // A program (an Ask to Buy approval, a purchase made elsewhere, or one left unfinished last
                        // time): kept unfinished until the server has recorded it (see programPrefix above).
                        self?.notifyListeners("iapProgramTransaction", data: [
                            "jws": jws, "productId": txn.productID, "transactionId": String(txn.id)
                        ], retainUntilConsumed: true)
                        continue
                    }
                    await txn.finish()
                    self?.notifyListeners("iapTransaction", data: ["jws": jws], retainUntilConsumed: true)
                }
            }
        }
    }

    deinit { updatesTask?.cancel() }

    // Ask for an App Store rating (app.js maybeAskForRating calls this after a PR
    // or a plate milestone, at most once every four months). iOS decides whether
    // the prompt actually shows: three times a year at most, never in TestFlight.
    // iOS 16+: StoreKit 2's AppStore.requestReview(in:); iOS 15: SKStoreReviewController's
    // scene version (the scene-less one is deprecated since iOS 14). Both show in a window
    // scene: the foreground-active one, else any connected one. With none (the app left the
    // screen in the 3.5 s app.js waits) nothing is asked and it resolves { shown: false },
    // so app.js keeps the ask for another day. Otherwise { requested: true }: iOS never says
    // whether the prompt appeared.
    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else {
                call.resolve(["shown": false, "requested": false])
                return
            }
            if #available(iOS 16.0, *) {
                AppStore.requestReview(in: scene)
            } else {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve(["requested": true])
        }
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        if #available(iOS 15.0, *) { call.resolve(["supported": true]) }
        else { call.resolve(["supported": false]) }
    }

    // Resolves with the products plus what the paywall needs to tell an empty answer apart
    // from a failed one: the ids asked for and returned, the store environment (Production,
    // Sandbox or Xcode), the storefront country and whether this iPhone allows purchases.
    // A failed request resolves too, with `error` set, so the web layer can say which it was.
    // Products are asked for FIRST: the environment (AppTransaction.shared, which can put up an
    // Apple ID sheet on development and TestFlight builds) and the storefront are only worked out
    // when the answer is empty or the request throws, which is the only time the paywall shows
    // them (app.js iapDiagnosticText). A good answer carries them empty.
    @objc func getProducts(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        Task {
            var info: [String: Any] = [
                "requested": Self.productIds,
                "canMakePayments": AppStore.canMakePayments,
                "storefront": "",
                "environment": ""
            ]
            var failure: String? = nil
            var products: [Product] = []
            do {
                products = try await Product.products(for: Self.productIds)
            } catch {
                failure = "products_failed: \(error.localizedDescription)"
            }
            info["products"] = products.map { p -> [String: Any] in
                [
                    "id": p.id,
                    "displayName": p.displayName,
                    "displayPrice": p.displayPrice,   // localized, e.g. "$49.99"
                    "description": p.description,
                    "price": NSDecimalNumber(decimal: p.price).doubleValue,   // for "save 17%"
                    "period": p.subscription?.subscriptionPeriod.unit == .year ? "year" : "month"
                ]
            }
            info["returned"] = products.map { $0.id }
            if products.isEmpty {
                info["storefront"] = await Storefront.current?.countryCode ?? ""
                info["environment"] = await Self.storeEnvironment()
            }
            if let failure = failure { info["error"] = failure }
            call.resolve(info)
        }
    }

    // "Production", "Sandbox" (TestFlight, a sandbox tester) or "Xcode" (a StoreKit
    // configuration file). Unknown before iOS 16 or when the app transaction isn't there.
    @available(iOS 15.0, *)
    static func storeEnvironment() async -> String {
        guard #available(iOS 16.0, *) else { return "unknown" }
        if let result = try? await AppTransaction.shared, case .verified(let app) = result {
            return app.environment.rawValue
        }
        return "unknown"
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        guard let productId = call.getString("productId") else {
            call.reject("productId required"); return
        }
        // The token binds the receipt to THIS account server-side; without it the buyer would
        // pay and get no plan. And only our three products are ever bought here.
        guard let token = call.getString("appAccountToken").flatMap({ UUID(uuidString: $0) }) else {
            call.reject("appAccountToken required"); return
        }
        guard Self.productIds.contains(productId) else { call.reject("unknown_product"); return }
        Task {
            do {
                guard let product = try await Product.products(for: [productId]).first else {
                    call.reject("unknown_product"); return
                }
                var options: Set<Product.PurchaseOption> = []
                options.insert(.appAccountToken(token))
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    guard case .verified(let txn) = verification else {
                        call.reject("unverified"); return
                    }
                    let jws = verification.jwsRepresentation
                    await txn.finish()
                    call.resolve(["state": "purchased", "jws": jws, "productId": productId])
                case .userCancelled:
                    call.resolve(["state": "cancelled"])
                case .pending:
                    // Ask to Buy — completes later via Transaction.updates.
                    call.resolve(["state": "pending"])
                @unknown default:
                    call.reject("unknown_state")
                }
            } catch {
                call.reject("purchase_failed: \(error.localizedDescription)")
            }
        }
    }

    // Re-sync with the App Store (required "Restore Purchases" affordance), then
    // return current entitlements exactly like getEntitlements.
    // `synced` is false when the App Store sign-in was cancelled or failed, so the web layer
    // doesn't report "no subscription" for an Apple ID it never reached.
    @objc func restore(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        Task {
            var extra: [String: Any] = ["synced": true]
            do {
                try await AppStore.sync()
            } catch StoreKitError.userCancelled {
                extra = ["synced": false, "syncError": "userCancelled"]
            } catch {
                extra = ["synced": false, "syncError": error.localizedDescription]
            }
            await self.collectEntitlements(call, extra: extra)
        }
    }

    @objc func getEntitlements(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        Task { await self.collectEntitlements(call) }
    }

    // Apple's manage-subscriptions sheet, inside the app (iOS 15+): switch or cancel
    // an App Store plan without leaving POWALIFTA. Resolves when the sheet closes; the
    // web layer then re-syncs, and any change also arrives through Transaction.updates.
    @objc func manageSubscriptions(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        Task { @MainActor in
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else {
                call.reject("unavailable")
                return
            }
            do {
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve()
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    // ---- Marketplace programs ------------------------------------------------------------------------------
    // The App Store's localized price for each program product the web app asks for (ids read from the published
    // listings). Only well-formed program ids are asked for, at most 200; only non-consumables come back.
    // Resolves like getProducts: { products, requested, returned, canMakePayments, storefront, environment, error? }.
    @objc func getProgramProducts(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        let asked = (call.getArray("productIds", String.self) ?? []).filter { Self.isProgramId($0) }
        let ids = Array(Set(asked)).prefix(200).map { $0 }
        Task {
            var info: [String: Any] = [
                "requested": ids,
                "canMakePayments": AppStore.canMakePayments,
                "storefront": "",
                "environment": ""
            ]
            var products: [Product] = []
            if !ids.isEmpty {
                do {
                    products = try await Product.products(for: ids).filter { $0.type == .nonConsumable }
                } catch {
                    info["error"] = "products_failed: \(error.localizedDescription)"
                }
            }
            info["products"] = products.map { p -> [String: Any] in
                [
                    "id": p.id,
                    "displayName": p.displayName,
                    "displayPrice": p.displayPrice,   // localized by the App Store, e.g. "$49.99", "49,99 €"
                    "price": NSDecimalNumber(decimal: p.price).doubleValue
                ]
            }
            info["returned"] = products.map { $0.id }
            if products.isEmpty && !ids.isEmpty {
                info["storefront"] = await Storefront.current?.countryCode ?? ""
                info["environment"] = await Self.storeEnvironment()
            }
            call.resolve(info)
        }
    }

    // Buy one program. As purchase: the caller's POWALIFTA user id rides along as appAccountToken (the server
    // refuses a transaction signed for another account). The transaction is NOT finished here.
    // Resolves { state: 'purchased', jws, productId, transactionId } | { state: 'cancelled' } | { state: 'pending' }.
    // Buying a program this Apple ID already owns: the App Store says so in its own sheet and hands back the
    // existing transaction (state 'purchased'); the server answers duplicate and the app says "You already own it".
    @objc func purchaseProgram(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        guard let productId = call.getString("productId"), Self.isProgramId(productId) else {
            call.reject("unknown_product"); return
        }
        guard let token = call.getString("appAccountToken").flatMap({ UUID(uuidString: $0) }) else {
            call.reject("appAccountToken required"); return
        }
        Task {
            do {
                guard let product = try await Product.products(for: [productId]).first, product.type == .nonConsumable else {
                    call.reject("unknown_product"); return
                }
                var options: Set<Product.PurchaseOption> = []
                options.insert(.appAccountToken(token))
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    guard case .verified(let txn) = verification else {
                        call.reject("unverified"); return
                    }
                    call.resolve([
                        "state": "purchased", "jws": verification.jwsRepresentation,
                        "productId": productId, "transactionId": String(txn.id)
                    ])
                case .userCancelled:
                    call.resolve(["state": "cancelled"])
                case .pending:
                    // Ask to Buy: arrives later through Transaction.updates ("iapProgramTransaction").
                    call.resolve(["state": "pending"])
                @unknown default:
                    call.reject("unknown_state")
                }
            } catch {
                call.reject("purchase_failed: \(error.localizedDescription)")
            }
        }
    }

    // Called by the web app once apple-iap has recorded the sale (or answered for good). Only a program
    // transaction is ever finished here. { finished: false } = nothing unfinished with that id (already done).
    @objc func finishProgramTransaction(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        guard let idText = call.getString("transactionId"), let id = UInt64(idText) else {
            call.reject("transactionId required"); return
        }
        Task {
            for await result in Transaction.unfinished {
                guard case .verified(let txn) = result else { continue }
                if txn.id == id && Self.isProgramId(txn.productID) {
                    await txn.finish()
                    call.resolve(["finished": true])
                    return
                }
            }
            call.resolve(["finished": false])
        }
    }

    // The programs this Apple ID owns (currentEntitlements: refunded ones are not there), each with its JWS.
    @objc func getProgramEntitlements(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        Task { await self.collectProgramEntitlements(call) }
    }

    // "Restore purchases" for programs: sync with the App Store (it may ask for the Apple ID password), then the
    // same list. `synced` false when the sign-in was cancelled or failed.
    @objc func restorePrograms(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else { call.reject("unavailable"); return }
        Task {
            var extra: [String: Any] = ["synced": true]
            do {
                try await AppStore.sync()
            } catch StoreKitError.userCancelled {
                extra = ["synced": false, "syncError": "userCancelled"]
            } catch {
                extra = ["synced": false, "syncError": error.localizedDescription]
            }
            await self.collectProgramEntitlements(call, extra: extra)
        }
    }

    @available(iOS 15.0, *)
    private func collectProgramEntitlements(_ call: CAPPluginCall, extra: [String: Any] = [:]) async {
        var out: [[String: Any]] = []
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let txn) = entitlement else { continue }
            guard Self.isProgramId(txn.productID), txn.revocationDate == nil else { continue }
            out.append(["productId": txn.productID, "jws": entitlement.jwsRepresentation, "transactionId": String(txn.id)])
        }
        var result = extra
        result["entitlements"] = out
        call.resolve(result)
    }

    @available(iOS 15.0, *)
    private func collectEntitlements(_ call: CAPPluginCall, extra: [String: Any] = [:]) async {
        var out: [[String: Any]] = []
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let txn) = entitlement else { continue }
            guard Self.productIds.contains(txn.productID) else { continue }
            out.append(["productId": txn.productID, "jws": entitlement.jwsRepresentation])
        }
        var result = extra
        result["entitlements"] = out
        call.resolve(result)
    }
}
