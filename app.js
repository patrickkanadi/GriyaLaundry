const API_URL = "https://script.google.com/macros/s/AKfycbxlnwV3YcT6yxvH-tsi-EmhKx0Uofkek18xgyamYollFdrALjePua4WcLfwrQfy0bYm/exec";
const DB_NAME = "GriyaLaundry_POS";

const APP_VERSION = 39; // Naikkan angka ini bersamaan dengan app.js?v=XX di index.html
const DB_VERSION = 34;

let db;



let antreans = [

    { cart: [], profile: null, isLocked: true, phoneInput: "", nameInput: "", pendingPromoCode: null },

    { cart: [], profile: null, isLocked: true, phoneInput: "", nameInput: "", pendingPromoCode: null },

    { cart: [], profile: null, isLocked: true, phoneInput: "", nameInput: "", pendingPromoCode: null }

];

let currentAntreanIndex = 0;



let currentCashier = ""; let currentPin = ""; let currentShiftId = ""; let currentLoginTime = "";

let globalMenuData = []; let currentCategory = ""; let activeLaundryTickets = []; let currentCart = []; 

let activeNumpadItem = null; let numpadValue = "0"; let activeSettlementTicket = null;

window.masterDrawerBalance = 0; window.coinsInMachine = 0; let isLoggingOut = false; let currentVoidTarget = { type: null, id: null };

let isMenuLocked = true; let isSyncing = false; let activeCustomerProfile = null; let activeCoinPrice = 10000;

window.loyaltyTarget = 10; window.globalPromos = []; window.enableDrawerTracking = true;



// HELPER UNTUK MENDAPATKAN OUTLET SECARA AKURAT

window.getActiveOutlet = function() {

    return localStorage.getItem("selectedOutlet") || window.currentOutlet || "Pusat";

};



let btDevice = null; let btCharacteristic = null; let printShiftOnLogout = false;

window.lastActivityWrite = Date.now();

window.membersCache = [];
window.cachedMembers = window.membersCache;
window.lastUserInteraction = Date.now();
window.hasPendingLocalData = true;

window.markLocalDirty = function() {
    window.hasPendingLocalData = true;
};

window.pruneOldSyncedData = function(daysToKeep = 7) {
    if (!db) return;
    const cutoff = Date.now() - daysToKeep * 24 * 60 * 60 * 1000;
    const pruneStore = (storeName, keyField, shouldDelete) => {
        try {
            const tx = db.transaction([storeName], "readwrite");
            const store = tx.objectStore(storeName);
            store.openCursor().onsuccess = (e) => {
                const cursor = e.target.result;
                if (!cursor) return;
                const rec = cursor.value;
                const ts = new Date(rec.timestamp || 0).getTime();
                if (ts > 0 && ts < cutoff && shouldDelete(rec)) {
                    cursor.delete();
                }
                cursor.continue();
            };
        } catch (err) {}
    };

    pruneStore("orders", "orderId", o =>
        o.syncStatus === "Synced" &&
        o.orderStatus !== "Processing" &&
        o.orderStatus !== "Ready for Pickup" &&
        !(o.hotelPiutangAmount > 0) &&
        !(o.tamuPiutangAmount > 0)
    );
    pruneStore("expenses", "expenseId", ex => ex.syncStatus === "Synced");
    pruneStore("coin_retrievals", "retrievalId", cr => cr.syncStatus === "Synced");
};

window.refreshMembersCache = function() {
    if (!db) return Promise.resolve([]);
    return new Promise(resolve => {
        try {
            db.transaction(["members"], "readonly").objectStore("members").getAll().onsuccess = (e) => {
                window.membersCache = e.target.result || [];
                window.cachedMembers = window.membersCache;
                resolve(window.membersCache);
            };
        } catch (err) {
            resolve(window.membersCache || []);
        }
    });
};

function debounce(fn, delayMs) {
    let timer = null;
    return function(...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delayMs);
    };
}


// ==========================================

// 1. INISIALISASI DATABASE & PWA INSTALL

// ==========================================

function initDB() {

    return new Promise((resolve, reject) => {

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {

            db = event.target.result;

            if (!db.objectStoreNames.contains("staff")) db.createObjectStore("staff", { keyPath: "pin" });

            if (!db.objectStoreNames.contains("menu")) db.createObjectStore("menu", { keyPath: "itemId" });

            if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });

            if (!db.objectStoreNames.contains("orders")) db.createObjectStore("orders", { keyPath: "orderId" });

            if (!db.objectStoreNames.contains("active_shifts")) db.createObjectStore("active_shifts", { keyPath: "pin" }); 

            if (!db.objectStoreNames.contains("cash_drops")) db.createObjectStore("cash_drops", { keyPath: "dropId" }); 

            if (!db.objectStoreNames.contains("shift_reports")) db.createObjectStore("shift_reports", { keyPath: "shiftId" }); 

            if (!db.objectStoreNames.contains("expenses")) db.createObjectStore("expenses", { keyPath: "expenseId" });

            if (!db.objectStoreNames.contains("members")) db.createObjectStore("members", { keyPath: "phone" });

            if (!db.objectStoreNames.contains("unsynced_members")) db.createObjectStore("unsynced_members", { keyPath: "phone" });

            if (!db.objectStoreNames.contains("expense_categories")) db.createObjectStore("expense_categories", { keyPath: "name" });

            if (!db.objectStoreNames.contains("void_requests")) db.createObjectStore("void_requests", { keyPath: "id" });

            if (!db.objectStoreNames.contains("local_shift_history")) db.createObjectStore("local_shift_history", { keyPath: "shiftId" });

            if (!db.objectStoreNames.contains("coin_retrievals")) db.createObjectStore("coin_retrievals", { keyPath: "retrievalId" });

            if (!db.objectStoreNames.contains("ticket_coins")) db.createObjectStore("ticket_coins", { keyPath: "logId" });

            if (!db.objectStoreNames.contains("promo_claims")) db.createObjectStore("promo_claims", { keyPath: "claimId" });

            if (!db.objectStoreNames.contains("phone_updates")) db.createObjectStore("phone_updates", { keyPath: "id" });

        };

        request.onsuccess = (e) => { db = e.target.result; resolve(db); };

        request.onerror = (e) => { reject(e); };

    });

}



// LOGIKA PWA INSTALL

let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {

    e.preventDefault(); deferredPrompt = e; 

    const installBtn = document.getElementById('btn-install'); if(installBtn) installBtn.classList.remove('hidden'); 

    const loginInstallBtn = document.getElementById('btn-install-login'); if(loginInstallBtn) loginInstallBtn.classList.remove('hidden');

});



window.installPWA = function() { 

    if (deferredPrompt) {

        deferredPrompt.prompt(); 

        deferredPrompt.userChoice.then((choiceResult) => {

            if (choiceResult.outcome === 'accepted') {

                let btn = document.getElementById('btn-install'); if(btn) btn.classList.add('hidden');

                let loginBtn = document.getElementById('btn-install-login'); if(loginBtn) loginBtn.classList.add('hidden');

            }

            deferredPrompt = null; 

        }); 

    } 

};

// ==========================================
// 1B. VERSION BADGE & FORCE AUTO-UPDATE ENGINE
// ==========================================
window.pendingAppUpdateVersion = null;
window.isUpdatingApp = false;

window.renderAppVersionBadges = function() {
    const label = window.pendingAppUpdateVersion
        ? `🔄 Update v${window.pendingAppUpdateVersion}`
        : `App v${APP_VERSION} | DB v${DB_VERSION}`;
    const bg = window.pendingAppUpdateVersion ? "#e74c3c" : "#f39c12";

    ["app-version-badge", "login-version-badge"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.innerText = label;
            el.style.background = bg;
        }
    });
};

window.purgeBrowserCachesOnly = async function() {
    try {
        if ("serviceWorker" in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map(r => r.unregister()));
        }
    } catch (e) {}
    try {
        if ("caches" in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map(k => caches.delete(k)));
        }
    } catch (e) {}
};

window.forceAppUpdate = async function(targetVersion, isManual = false) {
    if (window.isUpdatingApp) return false;

    const verTag = String(targetVersion || APP_VERSION);
    if (!navigator.onLine) {
        window.pendingAppUpdateVersion = verTag;
        window.renderAppVersionBadges();
        if (isManual) alert("⚠️ Update ditunda karena perangkat sedang offline. Data lokal Anda tetap aman.");
        return false;
    }

    window.isUpdatingApp = true;
    ["app-version-badge", "login-version-badge"].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.innerText = "⏳ Syncing data..."; el.style.background = "#e67e22"; }
    });

    try {
        if (!db) { try { await initDB(); } catch (e) {} }

        // 1. Dorong SEMUA data pending ke server tanpa timeout potong-tengah
        if (typeof window.runBackgroundSync === "function") {
            await window.runBackgroundSync(true);
        }

        let pendingCount = typeof window.getPendingSyncItemsCount === "function"
            ? await window.getPendingSyncItemsCount()
            : 0;

        // 2. Retry 1x jika masih ada sisa pending
        if (pendingCount > 0 && navigator.onLine && typeof window.runBackgroundSync === "function") {
            await new Promise(res => setTimeout(res, 800));
            await window.runBackgroundSync(true);
            pendingCount = await window.getPendingSyncItemsCount();
        }

        // 3. STRICT ZERO-PENDING GATE: Batalkan update jika masih ada data belum tersimpan di server
        if (pendingCount > 0) {
            window.isUpdatingApp = false;
            window.pendingAppUpdateVersion = verTag;
            window.renderAppVersionBadges();
            if (isManual) {
                alert(`⚠️ UPDATE DITUNDA: Masih ada ${pendingCount} data lokal yang belum terkirim ke server.\n\nPeriksa koneksi internet Anda lalu coba lagi setelah semua data tersinkron.`);
            }
            return false;
        }

        // 4. Cek ulang apakah kasir mulai input order saat proses sync berjalan
        if (!isManual && window.isCashierBusyForUpdate()) {
            window.isUpdatingApp = false;
            window.pendingAppUpdateVersion = verTag;
            window.renderAppVersionBadges();
            return false;
        }

        // 5. Semua data 100% tersinkron -> Hapus cache lama & muat ulang versi baru
        try { sessionStorage.setItem("griya_upd_tried_" + verTag, String(Date.now())); } catch (e) {}
        ["app-version-badge", "login-version-badge"].forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.innerText = `⏳ Updating v${verTag}...`; el.style.background = "#2980b9"; }
        });

        await window.purgeBrowserCachesOnly();

        const cleanUrl = window.location.origin + window.location.pathname;
        window.location.replace(`${cleanUrl}?v=${encodeURIComponent(verTag)}&t=${Date.now()}`);
        return true;
    } catch (err) {
        window.isUpdatingApp = false;
        window.pendingAppUpdateVersion = verTag;
        window.renderAppVersionBadges();
        if (isManual) alert("⚠️ Gagal menyelesaikan sinkronisasi sebelum update. Coba lagi.");
        return false;
    }
};

window.isCashierBusyForUpdate = function() {
    const hasCurrentCart = Array.isArray(currentCart) && currentCart.length > 0;
    const hasQueuedCart = Array.isArray(antreans) && antreans.some(a => a && Array.isArray(a.cart) && a.cart.length > 0);
    const hasOpenModal = !!document.querySelector(".modal-overlay:not(.hidden), .modal-backdrop:not(.hidden)");
    return hasCurrentCart || hasQueuedCart || hasOpenModal || !!window.isOrderFinalizing || !!window.isVoidProcessing;
};

window.checkForAppUpdate = async function(isManual = false) {
    if (!navigator.onLine) {
        if (isManual) alert(`Offline. Versi saat ini: App v${APP_VERSION} | DB v${DB_VERSION}`);
        return false;
    }
    if (window.isUpdatingApp) return false;

    try {
        const checkUrl = `${window.location.origin}${window.location.pathname}?_vercheck=${Date.now()}`;
        const res = await fetch(checkUrl, { cache: "no-store" });
        if (!res.ok) return false;

        const html = await res.text();
        const match = html.match(/app\.js\?v=([0-9.]+)/i);
        if (!match) return false;

        const remoteVersion = String(match[1]).trim();
        const localVersion = String(APP_VERSION).trim();

        if (remoteVersion !== localVersion) {
            const lastAttempt = Number(sessionStorage.getItem("griya_upd_tried_" + remoteVersion)) || 0;
            if (!isManual && (Date.now() - lastAttempt < 60000)) {
                window.pendingAppUpdateVersion = remoteVersion;
                window.renderAppVersionBadges();
                return false;
            }

            if (!isManual && window.isCashierBusyForUpdate()) {
                window.pendingAppUpdateVersion = remoteVersion;
                window.renderAppVersionBadges();
                return false;
            }

            return await window.forceAppUpdate(remoteVersion, isManual);
        }

        window.pendingAppUpdateVersion = null;
        window.renderAppVersionBadges();

        if (isManual) {
            if (confirm(`Aplikasi sudah versi terbaru (App v${APP_VERSION} | DB v${DB_VERSION}).\n\nSinkronkan semua data, hapus cache lama, & muat ulang sekarang?`)) {
                return await window.forceAppUpdate(APP_VERSION, true);
            }
        }
        return false;
    } catch (err) {
        if (isManual) alert("Gagal memeriksa update. Pastikan koneksi internet stabil.");
        return false;
    }
};

window.initAppVersionSystem = async function() {
    window.renderAppVersionBadges();

    // Bersihkan parameter ?v=...&t=... di URL setelah reload selesai
    if (window.location.search && window.location.search.includes("v=")) {
        try { window.history.replaceState({}, document.title, window.location.pathname); } catch (e) {}
    }

    // Jika baru saja naik versi, pastikan cache lama benar-benar bersih
    const savedVer = localStorage.getItem("griya_last_app_version");
    if (savedVer && savedVer !== String(APP_VERSION)) {
        await window.purgeBrowserCachesOnly();
    }
    localStorage.setItem("griya_last_app_version", String(APP_VERSION));

    window.checkForAppUpdate(false);
};



// --- NEW HELPER: ROLLBACK POINTS ON VOID ---
// --- ULTIMATE PATCHED HELPER: ROLLBACK POINTS, COINS, STAMPS & PROG ---
// --- ULTIMATE PATCHED HELPER: ROLLBACK POINTS, COINS, STAMPS & PROG ---
window.rollbackOrderImpact = async function(order) {
    // 1. UPDATE LOCAL LACI & MESIN UI ONLY
    let coinsToRefund = (order.orderStatus === "Processing" || order.actualCoins === "" || order.actualCoins === undefined || order.actualCoins === null)
        ? (Number(order.expectedCoins) || 0)
        : (Number(order.actualCoins) || 0);
    if (coinsToRefund > 0 && !order.coinsRefunded) {
        let currentOutlet = order.outlet || localStorage.getItem("selectedOutlet") || window.currentOutlet || "Pusat";
        if (!window.laciStocks) window.laciStocks = {};
        if (!window.coinsInMachines) window.coinsInMachines = {};
        
        window.laciStocks[currentOutlet] = (window.laciStocks[currentOutlet] || 0) + coinsToRefund;
        window.coinsInMachines[currentOutlet] = Math.max(0, (window.coinsInMachines[currentOutlet] || 0) - coinsToRefund);
        
        let btnKoin = document.getElementById("btn-koin-top");
        if (btnKoin) btnKoin.innerHTML = `🪙 Laci: ${window.laciStocks[currentOutlet]} | Mesin: ${window.coinsInMachines[currentOutlet]}`;
        order.coinsRefunded = true; 
    }

    // -- REFUND LOKAL KOIN STAFF (PINDAHKAN KE PALING ATAS) --
    let refundedStaffCoins = 0;
    if (order.redeemedPromos && Array.isArray(order.redeemedPromos)) {
        order.redeemedPromos.forEach(p => {
            if (p.source === 'staff_coin') refundedStaffCoins += Number(p.qty);
        });
    }
    if (refundedStaffCoins > 0) {
        let txStaff = db.transaction(["staff"], "readwrite");
        txStaff.objectStore("staff").getAll().onsuccess = (e) => {
            let allStaff = e.target.result;
            let s = allStaff.find(st => st.name === order.customerName);
            if (s) {
                s.freeCoins = (s.freeCoins || 0) + refundedStaffCoins;
                txStaff.objectStore("staff").put(s);
            }
        };
    }

    // FIX: Blokir eksekusi poin untuk staf
    if (!order.customerPhone || order.customerPhone === "-" || order.customerPhone === "Walk-in" || String(order.customerPhone).toUpperCase().startsWith("STF")) {
        return new Promise((resolve) => resolve()); 
    }

    // Fetch dynamic settings safely
    const settings = await window.getDynamicSettings();
    let promoRules = {};
    let stampRules = {};
    for (let key in settings) {
        let upperKey = String(key).toUpperCase().replace(/\s+/g, ''); // Strip spaces for bulletproof matching
        if (upperKey.includes("PROMO")) {
            let valStr = String(settings[key] || "");
            if (valStr.includes(":")) {
                valStr.split(",").forEach(p => {
                    let parts = p.split(":");
                    if (parts.length === 2) {
                        let itemName = parts[0].trim().toUpperCase().replace(/\s+/g, '');
                        let reqQty = Number(parts[1].trim());
                        if (itemName && !isNaN(reqQty)) promoRules[itemName] = reqQty;
                    } else if (parts.length === 4) {
                        let itemName = parts[0].trim().toUpperCase().replace(/\s+/g, '');
                        let minQty = Number(parts[1].trim());
                        let target = Number(parts[2].trim());
                        let rewardQty = Number(parts[3].trim());
                        if (itemName && !isNaN(target)) stampRules[itemName] = { target, minQty, rewardQty, originalName: parts[0].trim() };
                    }
                });
            }
        }
    }

    return new Promise((resolve) => {
        let tx = db.transaction(["members", "unsynced_members"], "readwrite");
        let memStore = tx.objectStore("members");

        memStore.get(order.customerPhone).onsuccess = (e) => {
            let member = e.target.result;
            if (!member) { resolve(); return; }

            member.spent = Math.max(0, (member.spent || 0) - (order.grandTotal || 0));

            // -- ROLLBACK LOYALTY COINS --
            let loyaltyTarget = window.loyaltyTarget || 10;
            let currentPoints = Number(member.points) || 0;
            let currentFree = Number(member.freeCoins) || 0;
            let absolutePoints = (currentFree * loyaltyTarget) + currentPoints;
            
            absolutePoints -= (Number(order.coinsEarned) || 0);

            let redeemedLoyaltyCoins = 0;
            
            if (order.redeemedPromos && Array.isArray(order.redeemedPromos)) {
                order.redeemedPromos.forEach(p => {
                    if (p.source === 'loyalty') redeemedLoyaltyCoins += Number(p.qty);
                    if (p.source === 'staff_coin') refundedStaffCoins += Number(p.qty);
                });
            }
            
            absolutePoints += (redeemedLoyaltyCoins * loyaltyTarget);
            absolutePoints = Math.max(0, absolutePoints);

            member.freeCoins = Math.floor(absolutePoints / loyaltyTarget);
            member.points = absolutePoints % loyaltyTarget;

            // -- ROLLBACK PROMO & STAMPS & UNDIAN --
            let storedObj = {};
            try { storedObj = typeof member.storedRewards === 'string' ? JSON.parse(member.storedRewards) : member.storedRewards; }
            catch(err) { storedObj = {}; }
            if (!storedObj) storedObj = {};

            let claimedPromoMap = {};
            let claimedMap = {};

            // A. Add back Promos the customer claimed
            if (order.redeemedPromos) {
                order.redeemedPromos.forEach(p => {
                    let cleanKey = String(p.item || "").trim();
                    let ultraClean = cleanKey.toUpperCase().replace(/\s+/g, '');
                    if (p.source === 'buy_x_get_1') claimedPromoMap[ultraClean] = (claimedPromoMap[ultraClean] || 0) + p.qty;
                    if (p.source === 'stored') claimedMap[ultraClean] = (claimedMap[ultraClean] || 0) + p.qty;
                    
                    if (p.source === 'stored' || p.source === 'buy_x_get_1') {
                        storedObj[cleanKey] = (Number(storedObj[cleanKey]) || 0) + p.qty;
                    }
                });
            }

            // B. Remove Full Items the customer earned on this order
            let hasUndian = false;
            if (order.newEarnedRewards) {
                order.newEarnedRewards.forEach(r => {
                    if (r.isUndian) hasUndian = true;
                    if (r.item) {
                        let cleanKey = String(r.item).trim();
                        storedObj[cleanKey] = (Number(storedObj[cleanKey]) || 0) - r.qty;
                        if (storedObj[cleanKey] <= 0) delete storedObj[cleanKey];
                    }
                });
            }
            if (hasUndian) member.lastClaimDate = null; 

            // C. Build Cart Aggregates
            let cartAgg = {};
            if (order.items) {
                order.items.forEach(i => { 
                    let cName = String(i.name || "").trim().toUpperCase().replace(/\s+/g, '');
                    cartAgg[cName] = (cartAgg[cName] || 0) + Number(i.qty); 
                });
            }

            // D. Rollback Buy X Get 1 Progress
            for (let cartItemName in cartAgg) {
                let matchedRuleKey = null;
                let ruleQty = 0;

                for (let pk in promoRules) {
                    if (cartItemName.includes(pk) || pk.includes(cartItemName)) {
                        matchedRuleKey = pk;
                        ruleQty = promoRules[pk];
                        break;
                    }
                }

                if (ruleQty > 0 && matchedRuleKey) {
                    let cartQty = cartAgg[cartItemName];
                    let claimedQty = claimedPromoMap[cartItemName] || claimedPromoMap[matchedRuleKey] || 0;
                    let paidQty = Math.max(0, cartQty - claimedQty);
                    
                    if (paidQty > 0) {
                        let foundProgKey = null;
                        for (let sk in storedObj) {
                            if (sk.startsWith("_prog_") && sk.toUpperCase().replace(/\s+/g, '').includes(matchedRuleKey)) {
                                foundProgKey = sk;
                                break;
                            }
                        }
                        // Default back to original spacing if not found to prevent creating ugly keys
                        if (!foundProgKey) {
                            let origName = Object.keys(promoRules).find(k => k.replace(/\s+/g, '') === matchedRuleKey) || matchedRuleKey;
                            foundProgKey = "_prog_" + origName;
                        }

                        let currentProg = Number(storedObj[foundProgKey]) || 0;
                        currentProg -= paidQty; // Deduct exact quantity bought
                        
                        while (currentProg <= -0.01) {
                            currentProg += ruleQty;
                        }
                        
                        if (currentProg > 0.01) storedObj[foundProgKey] = Number(currentProg.toFixed(2));
                        else delete storedObj[foundProgKey];
                    }
                }
            }

            // E. Rollback Stamp Progress 
            for (let ruleKey in stampRules) {
                let rule = stampRules[ruleKey];
                let matchedItemName = null;

                for (let cartItemName in cartAgg) {
                    if (cartItemName.includes(ruleKey) || ruleKey.includes(cartItemName)) {
                        matchedItemName = cartItemName;
                        break;
                    }
                }

                if (matchedItemName) {
                    let claimedQty = claimedMap[matchedItemName] || claimedMap[ruleKey] || 0;
                    let paidQty = cartAgg[matchedItemName] - claimedQty;
                    
                    // FIX: Hanya rollback stamp jika waktu itu dia benar-benar DAPAT stamp (tidak ada klaim)
                    let stampsEarned = (claimedQty === 0 && paidQty >= rule.minQty) ? 1 : 0;
                    
                    if (stampsEarned > 0) {
                        let foundStampKey = null;
                        for (let sk in storedObj) {
                            if (sk.startsWith("_stamp_") && sk.toUpperCase().replace(/\s+/g, '').includes(ruleKey)) {
                                foundStampKey = sk;
                                break;
                            }
                        }
                        if (!foundStampKey) foundStampKey = "_stamp_" + rule.originalName;

                        let currentStamps = Number(storedObj[foundStampKey]) || 0;
                        currentStamps -= stampsEarned; 
                        
                        while (currentStamps < 0) {
                            currentStamps += rule.target;
                        }
                        
                        if (currentStamps > 0) storedObj[foundStampKey] = currentStamps;
                        else delete storedObj[foundStampKey];
                    }
                }
            }

            // Save clean data back to database
            member.storedRewards = storedObj;
            tx.objectStore("members").put(member);
            tx.objectStore("unsynced_members").put(member);
            tx.oncomplete = () => resolve();
        };
    });
};

function processVoidApprovals(authStatuses) {
    if (!db || !authStatuses) return;
    
    if (authStatuses.orders) {
        for (const [orderId, info] of Object.entries(authStatuses.orders)) {
            db.transaction(["orders"], "readonly").objectStore("orders").get(orderId).onsuccess = (e) => {
                let order = e.target.result;
                if (order && order.orderStatus !== info.status) {
                    order.orderStatus = info.status; 
                    order.voidAuth = info.auth; 
                    
                    // FIX: Removed rollbackOrderImpact here! 
                    // Backend code.gs already did the math perfectly, 
                    // the tablet just needs to accept the clean data.
                    db.transaction(["orders"], "readwrite").objectStore("orders").put(order); 
                }
            };
        }
    }
    if (authStatuses.expenses) {
        for (const [expenseId, info] of Object.entries(authStatuses.expenses)) {
            db.transaction(["expenses"], "readonly").objectStore("expenses").get(expenseId).onsuccess = (e) => {
                let expense = e.target.result;
                if (expense && expense.status !== info.status) { 
                    expense.status = info.status; 
                    db.transaction(["expenses"], "readwrite").objectStore("expenses").put(expense); 
                }
            };
        }
    }
}


async function hashString(str) {
    const s = String(str || "");
    if (window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === "function") {
        const msgUint8 = new TextEncoder().encode(s);
        const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgUint8);
        return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Pure-JS SHA-256 fallback untuk HP/WebView tanpa crypto.subtle
    const rightRotate = (v, a) => (v >>> a) | (v << (32 - a));
    let maxWord = Math.pow(2, 32), result = "", words = [];
    let ascii = unescape(encodeURIComponent(s)), asciiBitLength = ascii.length * 8;
    let hash = [], k = [], primeCounter = 0, isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
            hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
            k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
        }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) words[i >> 2] |= ascii.charCodeAt(i) << ((3 - i) % 4) * 8;
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength);
    for (let j = 0; j < words.length;) {
        let w = words.slice(j, j += 16), oldHash = hash.slice(0, 8);
        for (let i = 0; i < 64; i++) {
            let w15 = w[i - 15], w2 = w[i - 2];
            let a = hash[0], e = hash[4];
            let temp1 = hash[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] + (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
            let temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
            hash = [(temp1 + temp2) | 0].concat(hash);
            hash[4] = (hash[4] + temp1) | 0;
        }
        for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
        for (let j = 3; j + 1; j--) {
            let b = (hash[i] >> (j * 8)) & 255;
            result += ((b < 16) ? 0 : '') + b.toString(16);
        }
    }
    return result;
}



function formatWIB(dateString) { return new Date(dateString).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') + ' WIB'; }

function formatTimeOnlyWIB(dateString) { return new Date(dateString).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false, hour: '2-digit', minute: '2-digit' }) + ' WIB'; }



window.getDynamicSettings = function() {

    return new Promise((resolve) => {

        let settings = {};

        db.transaction(["settings"], "readonly").objectStore("settings").getAll().onsuccess = (e) => {

            if (e.target.result) { e.target.result.forEach(s => { settings[s.key] = s.value; }); }

            resolve(settings);

        };

    });

};



let lastLocalStorageTouch = 0;
function logUserActivity() {
    let now = Date.now();
    window.lastUserInteraction = now;
    if (currentPin) {
        if (now - lastLocalStorageTouch > 3000) {
            lastLocalStorageTouch = now;
            localStorage.setItem("session_last_active", now);
        }
        if (now - window.lastActivityWrite > 5 * 60 * 1000) {
            window.lastActivityWrite = now;
            let tx = db.transaction(["active_shifts"], "readwrite");
            tx.objectStore("active_shifts").get(currentPin).onsuccess = (e) => {
                let shift = e.target.result;
                if (shift) { shift.lastActiveTime = now; tx.objectStore("active_shifts").put(shift); }
            };
        }
    }
}
['click', 'touchstart', 'keydown'].forEach(evt => window.addEventListener(evt, logUserActivity, { passive: true }));



// ==========================================
// 0. BLUETOOTH THERMAL PRINTER ENGINE (AUTO-DETECT + RETRY + AUTO-RECONNECT)
// ==========================================
const THERMAL_PRINTER_PROFILES = [
    { service: '000018f0-0000-1000-8000-00805f9b34fb', char: '00002af1-0000-1000-8000-00805f9b34fb' },
    { service: 0x18F0, char: 0x2AF1 },
    { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', char: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
    { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', char: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
    { service: '0000ff00-0000-1000-8000-00805f9b34fb', char: '0000ff02-0000-1000-8000-00805f9b34fb' },
    { service: 0xFF00, char: 0xFF02 },
    { service: 0xFEE7, char: 0xFEC7 },
    { service: 0xAE30, char: 0xAE01 }
];

const ALL_PRINTER_OPTIONAL_SERVICES = [
    0x18F0, 0xFF00, 0xFEE7, 0xAE30,
    '000018f0-0000-1000-8000-00805f9b34fb',
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    '0000ff00-0000-1000-8000-00805f9b34fb',
    '0000fee7-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb'
];

// Abaikan service sistem BLE agar tidak salah memilih Device Name (0x2A00)
const IGNORED_BLE_PREFIXES = ['00001800-', '00001801-', '0000180a-', '0000180f-'];
let btForceWriteWithResponse = false;

function updatePrinterBtnUI(state, label) {
    const btn = document.getElementById("btn-printer");
    if (!btn) return;
    if (state === "connected") {
        btn.innerText = label || "🖨️ Printer: Siap";
        btn.style.background = "#27ae60";
    } else if (state === "connecting") {
        btn.innerText = label || "⏳ Menghubungkan...";
        btn.style.background = "#f39c12";
    } else {
        btn.innerText = label || "🖨️ Printer: Offline";
        btn.style.background = "#bdc3c7";
    }
}

window.tryAutoReconnectPairedPrinter = async function(silent = true) {
    if (!navigator.bluetooth || typeof navigator.bluetooth.getDevices !== "function") return false;
    try {
        const devices = await navigator.bluetooth.getDevices();
        if (!devices || devices.length === 0) return false;
        const savedName = localStorage.getItem("griya_printer_name") || "";
        const target = devices.find(d => savedName && d.name === savedName) || devices[0];
        if (!target) return false;
        btDevice = target;
        btDevice.removeEventListener('gattserverdisconnected', onDisconnected);
        btDevice.addEventListener('gattserverdisconnected', onDisconnected);
        await connectToGatt(btDevice);
        return true;
    } catch (e) {
        if (!silent) console.warn("Auto-reconnect printer gagal:", e);
        return false;
    }
};

window.connectBluetoothPrinter = async function(forceNewPicker = false) {
    if (!navigator.bluetooth) {
        return alert("Browser ini tidak mendukung Web Bluetooth. Gunakan Google Chrome di Android/Desktop.");
    }

    try {
        if (btDevice && btDevice.gatt && btDevice.gatt.connected && btCharacteristic && !forceNewPicker) {
            if (confirm(`Printer "${btDevice.name || 'Thermal Printer'}" sudah terhubung.\nKlik OK untuk ganti printer lain, atau Batal untuk tetap pakai printer ini.`)) {
                try { btDevice.gatt.disconnect(); } catch (e) {}
                btDevice = null;
                btCharacteristic = null;
            } else {
                updatePrinterBtnUI("connected");
                return;
            }
        }

        // Coba sambungkan ulang perangkat lama tanpa popup picker jika belum forceNewPicker
        if (!btDevice && !forceNewPicker) {
            const reconnected = await window.tryAutoReconnectPairedPrinter(true);
            if (reconnected) return;
        }

        if (!btDevice || forceNewPicker) {
            btDevice = await navigator.bluetooth.requestDevice({
                acceptAllDevices: true,
                optionalServices: ALL_PRINTER_OPTIONAL_SERVICES
            });
            if (btDevice && btDevice.name) {
                localStorage.setItem("griya_printer_name", btDevice.name);
            }
            btDevice.removeEventListener('gattserverdisconnected', onDisconnected);
            btDevice.addEventListener('gattserverdisconnected', onDisconnected);
        }

        await connectToGatt(btDevice);
    } catch (err) {
        if (err && err.name === "NotFoundError") return;
        btCharacteristic = null;
        updatePrinterBtnUI("offline");
        alert("Gagal terhubung ke printer Bluetooth. Pastikan printer menyala, dekat dengan tablet, & tidak sedang tersambung ke perangkat lain.");
        console.error("Bluetooth Connect Error:", err);
    }
};

function connectWithTimeout(gatt, timeoutMs = 8500) {
    return Promise.race([
        gatt.connect(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("GATT connect timeout")), timeoutMs))
    ]);
}

async function connectToGatt(device) {
    updatePrinterBtnUI("connecting");
    btForceWriteWithResponse = false;
    let server = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            if (attempt > 1 && device.gatt.connected) {
                try { device.gatt.disconnect(); } catch (e) {}
                await new Promise(r => setTimeout(r, 300));
            }
            server = await connectWithTimeout(device.gatt, 8500);
            if (server && server.connected) {
                // Jeda stabilisasi BLE wajib pada Android agar GATT tidak langsung putus
                await new Promise(r => setTimeout(r, 350));
                if (server.connected) break;
            }
        } catch (e) {
            if (attempt === 3) throw e;
            await new Promise(r => setTimeout(r, 500));
        }
    }

    let foundChar = null;

    // 1. Cek profil printer thermal standar terlebih dahulu
    for (const profile of THERMAL_PRINTER_PROFILES) {
        try {
            const service = await server.getPrimaryService(profile.service);
            const char = await service.getCharacteristic(profile.char);
            if (char && (char.properties.writeWithoutResponse || char.properties.write)) {
                foundChar = char;
                break;
            }
        } catch (e) {}
    }

    // 2. Fallback: pindai service non-sistem & utamakan writeWithoutResponse
    if (!foundChar) {
        const services = await server.getPrimaryServices();
        let backupWriteChar = null;
        for (const svc of services) {
            const svcUuid = String(svc.uuid || "").toLowerCase();
            if (IGNORED_BLE_PREFIXES.some(p => svcUuid.startsWith(p))) continue;
            try {
                const chars = await svc.getCharacteristics();
                for (const c of chars) {
                    if (c.properties.writeWithoutResponse) {
                        foundChar = c;
                        break;
                    }
                    if (!backupWriteChar && c.properties.write) {
                        backupWriteChar = c;
                    }
                }
            } catch (e) {}
            if (foundChar) break;
        }
        if (!foundChar) foundChar = backupWriteChar;
    }

    if (!foundChar) {
        throw new Error("Printer terhubung, tetapi karakteristik cetak tidak ditemukan.");
    }

    btCharacteristic = foundChar;
    updatePrinterBtnUI("connected");
}

function onDisconnected() {
    btCharacteristic = null;
    updatePrinterBtnUI("offline");
}

async function sendToPrinter(payloadUint8) {
    if (!btDevice) {
        await window.tryAutoReconnectPairedPrinter(true);
    }
    if (!btDevice) {
        alert("Printer belum dipasangkan! Klik tombol Printer di pojok kanan atas.");
        return;
    }

    if (!btDevice.gatt.connected || !btCharacteristic) {
        try {
            await connectToGatt(btDevice);
        } catch (e) {
            btCharacteristic = null;
            updatePrinterBtnUI("offline");
            alert("Koneksi printer terputus & gagal menyambung ulang. Silakan klik tombol Printer di atas.");
            return;
        }
    }

    const chunkSize = 20;
    for (let i = 0; i < payloadUint8.length; i += chunkSize) {
        const chunk = payloadUint8.slice(i, i + chunkSize);
        const canWriteNoResp = !btForceWriteWithResponse
            && Boolean(btCharacteristic.properties && btCharacteristic.properties.writeWithoutResponse)
            && typeof btCharacteristic.writeValueWithoutResponse === "function";

        try {
            if (canWriteNoResp) {
                await btCharacteristic.writeValueWithoutResponse(chunk);
            } else {
                await btCharacteristic.writeValue(chunk);
            }
        } catch (err) {
            // Jika printer menolak writeWithoutResponse, beralih permanen ke writeValue untuk sesi ini
            if (canWriteNoResp && btCharacteristic.properties && btCharacteristic.properties.write) {
                btForceWriteWithResponse = true;
                await btCharacteristic.writeValue(chunk);
            } else {
                await new Promise(r => setTimeout(r, 50));
                await btCharacteristic.writeValue(chunk);
            }
        }
        await new Promise(r => setTimeout(r, 15));
    }
}


function formatEscPosLine(left, right, isBig) {

    const maxLen = isBig ? 16 : 32; const leftStr = String(left); const rightStr = String(right);

    const spaceNeeded = maxLen - (leftStr.length + rightStr.length);

    if (spaceNeeded > 0) return leftStr + " ".repeat(spaceNeeded) + rightStr;

    return leftStr + "\n" + " ".repeat(Math.max(0, maxLen - rightStr.length)) + rightStr;

}



window.buildEscPosReceipt = async function(orderId, order, deposit, remaining, payMethod, newPoints, newFree) {
    const settings = await window.getDynamicSettings();
    let currentOutlet = order.outlet || localStorage.getItem("selectedOutlet") || window.currentOutlet || "Pusat";

    // MENGAMBIL HEADER/FOOTER SPESIFIK OUTLET (Atau gunakan yang default jika kosong)
    const h1 = settings[`Header_1_${currentOutlet}`] || settings["Header_1"] || "GRIYA LAUNDRY"; 
    const h2 = settings[`Header_2_${currentOutlet}`] || settings["Header_2"] || ""; 
    const h3 = settings[`Header_3_${currentOutlet}`] || settings["Header_3"] || ""; 
    const f1 = settings[`Footer_1_${currentOutlet}`] || settings["Footer_1"] || "TERIMA KASIH"; 
    const f2 = settings[`Footer_2_${currentOutlet}`] || settings["Footer_2"] || ""; 
    const f3 = settings[`Footer_3_${currentOutlet}`] || settings["Footer_3"] || ""; 
    const f4 = settings[`Footer_4_${currentOutlet}`] || settings["Footer_4"] || ""; 
    
    const CMD_INIT = "\x1B\x40"; const CMD_CENTER = "\x1B\x61\x01"; const CMD_LEFT = "\x1B\x61\x00";
    const CMD_BOLD_ON = "\x1B\x45\x01"; const CMD_BOLD_OFF = "\x1B\x45\x00";
    const CMD_BIG = "\x1B!\x11"; const CMD_NORMAL = "\x1B!\x00"; const CMD_CUT = "\x1D\x56\x41\x10";

    let receipt = CMD_INIT;
    receipt += CMD_CENTER + CMD_BOLD_ON + CMD_BIG + h1 + "\n" + CMD_NORMAL + CMD_BOLD_OFF;
    if(h2) receipt += h2 + "\n";
    if(h3) receipt += h3 + "\n";
    
    receipt += "--------------------------------\n" + CMD_LEFT;
    receipt += "Nota: " + orderId + "\n";

    receipt += "Tgl : " + formatWIB(order.timestamp || new Date().toISOString()) + "\n";

    receipt += "Ksr : " + order.cashier + "\n";

    receipt += "Plgn: " + order.customerName + "\n";

    receipt += "--------------------------------\n";



    let remainingPromos = [...(order.redeemedPromos || []).map(p => ({...p}))];



    order.items.forEach(item => {

        const qtyDisplay = item.qty % 1 !== 0 ? item.qty.toFixed(2) : item.qty;

        const priceDisplay = item.originalPrice.toLocaleString('id-ID');

        const lineTotal = (item.qty * item.originalPrice).toLocaleString('id-ID');

        

        receipt += CMD_BOLD_ON + item.name + CMD_BOLD_OFF + "\n";

        receipt += formatEscPosLine(`  ${qtyDisplay} x ${priceDisplay}`, lineTotal, false) + "\n";

        

        for (let i = 0; i < remainingPromos.length; i++) {

            let rp = remainingPromos[i];

            if (rp.qty > 0 && (rp.item === item.name || rp.item === item.subCategory || rp.item === item.category)) {

                let applyQty = Math.min(rp.qty, item.qty);

                if (applyQty > 0) {

                    let discountValue = applyQty * rp.price;

                    receipt += formatEscPosLine(`  >> Promo/Diskon`, "-" + discountValue.toLocaleString('id-ID'), false) + "\n";

                    rp.qty -= applyQty;

                }

            }

        }

    });



    receipt += "--------------------------------\n";

    receipt += formatEscPosLine("Subtotal", order.subtotal.toLocaleString('id-ID'), false) + "\n";

    if (order.discounts && order.discounts > 0) { receipt += formatEscPosLine("Total Diskon", "-" + order.discounts.toLocaleString('id-ID'), false) + "\n"; }

    receipt += "--------------------------------\n";

    receipt += CMD_BOLD_ON + CMD_BIG + formatEscPosLine("TOTAL", order.grandTotal.toLocaleString('id-ID'), true) + "\n" + CMD_NORMAL + CMD_BOLD_OFF + "\n";

    

    // --- BREAKDOWN PEMBAYARAN ---
    if (order.cashAmount > 0) receipt += formatEscPosLine(" - Tunai/Cash", order.cashAmount.toLocaleString('id-ID'), false) + "\n";
    if (order.qrisAmount > 0) receipt += formatEscPosLine(" - QRIS", order.qrisAmount.toLocaleString('id-ID'), false) + "\n";
    if (order.transferAmount > 0) receipt += formatEscPosLine(" - Transfer", order.transferAmount.toLocaleString('id-ID'), false) + "\n";
    if (order.freeAmount > 0) receipt += formatEscPosLine(" - Diskon/Promo", order.freeAmount.toLocaleString('id-ID'), false) + "\n";



    let piutangCount = (order.hotelPiutangAmount || 0) + (order.tamuPiutangAmount || 0);

    if (piutangCount > 0) { receipt += CMD_BOLD_ON + formatEscPosLine("SISA PIUTANG", piutangCount.toLocaleString('id-ID'), false) + "\n" + CMD_BOLD_OFF; } 

    else { receipt += CMD_BOLD_ON + formatEscPosLine("STATUS", "LUNAS", false) + "\n" + CMD_BOLD_OFF; }



    if (order.customerPhone && order.customerPhone !== "-" && order.customerPhone !== "Walk-in" && !order.customerPhone.startsWith("999") && !order.customerPhone.toUpperCase().startsWith("STF")) {
    receipt += "--------------------------------\n" + CMD_CENTER + "-- INFO LOYALTY --\n" + CMD_LEFT;
    receipt += formatEscPosLine("Sisa Poin", newPoints + " / " + window.loyaltyTarget, false) + "\n";
    receipt += formatEscPosLine("Koin Gratis", newFree, false) + "\n";

    // --- TAMBAHAN BARU: CETAK HADIAH & STAMP TERSIMPAN ---
    let storedObj = {};
    if (order.finalStoredRewards) {
        try { 
            storedObj = typeof order.finalStoredRewards === 'string' ? JSON.parse(order.finalStoredRewards) : order.finalStoredRewards; 
        } catch(e) { 
            storedObj = {}; 
        }
    }
    
    let rewardItems = [];
    let stampItems = [];
    
    for (let k in storedObj) {
        if (k.startsWith("_stamp_")) {
            let cleanName = k.replace("_stamp_", "");
            stampItems.push(cleanName + ": " + storedObj[k] + "x");
        } else if (!k.startsWith("_prog_")) {
            rewardItems.push(k + ": " + storedObj[k] + "x");
        }
    }
    
    if (rewardItems.length > 0) {
        receipt += CMD_CENTER + "- Hadiah Tersimpan -\n" + CMD_LEFT;
        rewardItems.forEach(ri => { receipt += "  " + ri + "\n"; });
    }
    
    if (stampItems.length > 0) {
        receipt += CMD_CENTER + "- Progress Stamp -\n" + CMD_LEFT;
        stampItems.forEach(si => { receipt += "  " + si + "\n"; });
    }
}



    receipt += "--------------------------------\n" + CMD_CENTER;

    receipt += CMD_BOLD_ON + f1 + "\n" + CMD_BOLD_OFF;

    receipt += "\x1B!\x01" + CMD_CENTER; 

    if(f2) receipt += f2 + "\n";

    if(f3) receipt += f3 + "\n";

    if(f4) receipt += f4 + "\n";

    receipt += CMD_NORMAL; receipt += "\n\n\n\n" + CMD_CUT;



    const encoder = new TextEncoder(); await sendToPrinter(encoder.encode(receipt));

};



window.buildShiftReportReceipt = async function(data) {
    const settings = await window.getDynamicSettings();
    let currentOutlet = data.outlet || "Pusat";
    
    const h1 = settings[`Header_1_${currentOutlet}`] || settings["Header_1"] || "GRIYA LAUNDRY";
    
    const CMD_INIT = "\x1B\x40"; const CMD_CENTER = "\x1B\x61\x01"; const CMD_LEFT = "\x1B\x61\x00"; const CMD_BOLD_ON = "\x1B\x45\x01"; const CMD_BOLD_OFF = "\x1B\x45\x00"; const CMD_BIG = "\x1B!\x11"; const CMD_NORMAL = "\x1B!\x00"; const CMD_CUT = "\x1D\x56\x41\x10";

    let r = CMD_INIT + CMD_CENTER + CMD_BOLD_ON + CMD_BIG + h1 + "\n" + CMD_NORMAL + CMD_BOLD_OFF;
    r += "LAPORAN TUTUP SHIFT\n--------------------------------\n" + CMD_LEFT;

    

    // MENAMPILKAN OUTLET DI STRUK

    let outletDisplay = data.outlet ? data.outlet : "Pusat";

    r += "ID Shift: " + data.shiftId + "\nOutlet  : " + outletDisplay + "\nKasir   : " + data.cashier + "\nLogin   : " + formatTimeOnlyWIB(data.loginTime) + "\nLogout  : " + formatTimeOnlyWIB(data.logoutTime) + "\n--------------------------------\n";

    

    r += formatEscPosLine("Total Nota", data.totalOrders, false) + "\n" + formatEscPosLine("Total Pelanggan", data.totalCustomers, false) + "\n--------------------------------\n";

    

    r += CMD_BOLD_ON + "PENERIMAAN KASIR & PIUTANG:" + CMD_BOLD_OFF + "\n";
    r += formatEscPosLine("Tunai / Cash", data.totalCash.toLocaleString('id-ID'), false) + "\n";
    r += formatEscPosLine("QRIS", data.totalQris.toLocaleString('id-ID'), false) + "\n";
    if (data.totalTransfer > 0) r += formatEscPosLine("Transfer Bank", data.totalTransfer.toLocaleString('id-ID'), false) + "\n";
    r += formatEscPosLine("Piutang Hotel", data.totalHotelPiutang.toLocaleString('id-ID'), false) + "\n";
    r += formatEscPosLine("Piutang Tamu", data.totalTamuPiutang.toLocaleString('id-ID'), false) + "\n";
    r += "--------------------------------\n";



    r += CMD_BOLD_ON + "PENGELUARAN:" + CMD_BOLD_OFF + "\n";

    r += formatEscPosLine("Pengeluaran Laci", data.totalExpenses.toLocaleString('id-ID'), false) + "\n";

    r += "--------------------------------\n";



    r += CMD_BOLD_ON + "STATISTIK KOIN FISIK:" + CMD_BOLD_OFF + "\n";
    r += formatEscPosLine("Koin Awal (Laci)", (data.initialCoins || 0) + " Koin", false) + "\n";
    r += formatEscPosLine("Koin Akhir (Laci)", (data.endCoins || 0) + " Koin", false) + "\n";
    r += formatEscPosLine("Total Terpakai", (data.totalCoinsUsed || 0) + " Koin", false) + "\n";
    if (data.coinCategorySummary) {
        for (const [cat, val] of Object.entries(data.coinCategorySummary)) {
            // FIX: Changed from (val > 0) to (val !== 0) to show negative/minus adjustments
            if (val !== 0) r += formatEscPosLine(" - " + cat.substring(0, 15), val.toFixed(1).replace(".0","") + " Koin", false) + "\n";
        }
    }
    r += formatEscPosLine("Daur Ulang (Ambil)", (data.totalCoinsRecycled || 0) + " Koin", false) + "\n";
    r += formatEscPosLine("Macet/Rusak", (data.totalCoinsJammed || 0) + " Koin", false) + "\n";
    r += "--------------------------------\n";



    r += CMD_BOLD_ON + "STATISTIK PROMO:" + CMD_BOLD_OFF + "\n";

    r += formatEscPosLine("Item Gratis", (data.totalFreeItems || 0) + " Item", false) + "\n" + formatEscPosLine("Nominal Diskon", (data.totalDiscountNominal || 0).toLocaleString('id-ID'), false) + "\n--------------------------------\n";

    

    r += CMD_BOLD_ON + "RANGKUMAN AKHIR:" + CMD_BOLD_OFF + "\n" + formatEscPosLine("Omset Kotor", data.totalOmset.toLocaleString('id-ID'), false) + "\n\n";

    let laciTitle = window.enableDrawerTracking ? "SALDO LACI" : "SETOR ADMIN";

    r += CMD_BOLD_ON + formatEscPosLine(laciTitle, data.netCash.toLocaleString('id-ID'), false) + CMD_BOLD_OFF + "\n";

    

    if (data.foodSummary && Object.keys(data.foodSummary).length > 0) {

        r += "--------------------------------\n" + CMD_CENTER + "RINGKASAN ITEM TERJUAL\n" + CMD_LEFT;

        for (const [name, qty] of Object.entries(data.foodSummary)) {

            let qtyStr = (qty % 1 !== 0) ? Number(qty).toFixed(2) : String(qty);

            r += formatEscPosLine(qtyStr + "x " + name.substring(0,25), "", false) + "\n";

        }

    }

    r += "\n\n\n\n" + CMD_CUT;

    const encoder = new TextEncoder(); await sendToPrinter(encoder.encode(r));

};

window.togglePinVisibility = function() {
    let pinInput = document.getElementById("cashier-pin");
    if (pinInput.type === "password") {
        pinInput.type = "text";
    } else {
        pinInput.type = "password";
    }
};

// ==========================================

// 3. CORE LOGIN FAST SYNC

// ==========================================

window.attemptLogin = async function() {

    if (!db) { await initDB(); }

    const pinInput = document.getElementById("cashier-pin");
    if (!pinInput) return alert("Error: Kolom PIN tidak ditemukan.");

    const rawPin = pinInput.value.trim(); 

    if (!rawPin) return alert("Masukkan PIN Kasir terlebih dahulu."); 

    let loginBtn = document.getElementById("btn-login"); 

    if(loginBtn) { loginBtn.innerText = "Memverifikasi..."; loginBtn.disabled = true; }



    try {

        const hashedPin = await hashString(rawPin);

        let staff = await new Promise(res => db.transaction(["staff"], "readonly").objectStore("staff").get(hashedPin).onsuccess = e => res(e.target.result));

        if (!staff && Array.isArray(window.globalStaffCache)) {
            staff = window.globalStaffCache.find(s => s.pin === hashedPin);
        }

        if (!staff) { 
            if (navigator.onLine) { 
                if(loginBtn) loginBtn.innerText = "Menarik Data Baru...";
                await window.syncMasterData(); 
                if (Array.isArray(window.globalStaffCache)) {
                    staff = window.globalStaffCache.find(s => s.pin === hashedPin);
                }
                if (!staff) {
                    let staffList = await new Promise(res => db.transaction(["staff"], "readonly").objectStore("staff").getAll().onsuccess = e => res(e.target.result || []));
                    staff = staffList.find(s => s.pin === hashedPin);
                }
            } 
        }



        if (staff) {

            if (!window.availableOutlets) window.availableOutlets = ["Pusat"];

            let allowedOutlets = staff.outlets ? staff.outlets.split(',').map(s=>s.trim()).filter(s=>s) : window.availableOutlets;

            let selectedOutlet = document.getElementById("outlet-select") ? document.getElementById("outlet-select").value : null;

            

            if (!selectedOutlet || !allowedOutlets.includes(selectedOutlet)) {

                selectedOutlet = allowedOutlets.length > 0 ? allowedOutlets[0] : (window.availableOutlets.length > 0 ? window.availableOutlets[0] : "Pusat");

            }

            localStorage.setItem("selectedOutlet", selectedOutlet); window.currentOutlet = selectedOutlet;

            

            let localMenu = await new Promise(res => db.transaction(["menu"], "readonly").objectStore("menu").getAll().onsuccess = e => res(e.target.result));

            window.globalMenuDataRaw = localMenu || [];

            

            // MENGHAPUS LOGIKA SORTING
            window.globalMenuData = window.globalMenuDataRaw.map(m => {
                let sJson = {}; try { sJson = JSON.parse(m.stockJson); } catch(e){}
                
                // BATASI STOK KOIN FISIK HANYA SEBATAS UANG DI LACI (BUKAN TOTAL)
                if (String(m.name).toUpperCase().includes("KOIN_FISIK") || String(m.name).toUpperCase().includes("KOIN FISIK")) {
                    m.currentStock = window.laciStocks ? (window.laciStocks[selectedOutlet] || 0) : 0;
                } else {
                    m.currentStock = Number(sJson[selectedOutlet]) || 0;
                }
                
                return m;
            }).filter(m => {

                if (!m.outlets) return true;

                let outs = m.outlets.split(',').map(s=>s.trim().toLowerCase());

                if (outs.length === 0 || outs.includes("")) return true;

                return outs.includes(selectedOutlet.toLowerCase());

            });



            db.transaction(["active_shifts"], "readwrite").objectStore("active_shifts").get(hashedPin).onsuccess = (shiftReq) => {
                    const activeShift = shiftReq.target.result; currentCashier = staff.name; currentPin = hashedPin;
                    let todayMidnight = new Date().setHours(0, 0, 0, 0);
                    let isSameDayShift = activeShift && (new Date(activeShift.loginTime).getTime() >= todayMidnight);

                    if (isSameDayShift) { 
                        currentShiftId = activeShift.shiftId; currentLoginTime = activeShift.loginTime;
                        activeShift.lastActiveTime = Date.now();
                        activeShift.outlet = selectedOutlet;
                        db.transaction(["active_shifts"], "readwrite").objectStore("active_shifts").put(activeShift);
                        // TARIK MEMORI KOIN AWAL JIKA MELANJUTKAN SHIFT
                        localStorage.setItem("session_initial_coins", activeShift.initialCoins || 0);
                    } else { 
                        if (activeShift) {
                            // Shift kemarin lupa di-logout -> tutup otomatis dengan waktu aktivitas terakhir kemarin
                            performAutoClose(activeShift);
                        }
                        currentShiftId = "SHF-" + Date.now(); currentLoginTime = new Date().toISOString();
                        // REKAM KOIN AWAL SAAT BUKA SHIFT BARU
                        let initCoin = window.laciStocks ? (window.laciStocks[selectedOutlet] || 0) : 0;
                        db.transaction(["active_shifts"], "readwrite").objectStore("active_shifts").put({
                            pin: hashedPin, shiftId: currentShiftId, loginTime: currentLoginTime, 
                            lastActiveTime: Date.now(), cashierName: currentCashier, initialCoins: initCoin,
                            outlet: selectedOutlet
                        });
                        localStorage.setItem("session_initial_coins", initCoin);
                    }
                    
                    let btnKoin = document.getElementById("btn-koin-top");

                if (btnKoin) btnKoin.innerHTML = `🪙 Laci: ${window.laciStocks ? (window.laciStocks[selectedOutlet] || 0) : 0} | Mesin: ${window.coinsInMachines ? (window.coinsInMachines[selectedOutlet] || 0) : 0}`;



                document.getElementById("login-screen").classList.add("hidden"); document.getElementById("pos-screen").classList.remove("hidden");

                document.getElementById("display-cashier").innerText = currentCashier + ` (${selectedOutlet})`;
                // SIMPAN SESI KE LOCALSTORAGE SELAMA 10 MENIT
                localStorage.setItem("session_pin", currentPin);
                localStorage.setItem("session_cashier", currentCashier);
                localStorage.setItem("session_shift", currentShiftId);
                localStorage.setItem("session_login_time", currentLoginTime);
                localStorage.setItem("session_last_active", Date.now());
                
                window.switchWorkspace('new'); window.lockMenu(); loadMenuUI();

            };

        } else { alert("PIN Kasir Salah atau Belum Terdaftar!"); }

    } catch (err) { alert("Terjadi kesalahan sistem login: " + (err && err.message ? err.message : err)); } finally { pinInput.value = ""; if(loginBtn) { loginBtn.innerText = "Masuk / Buka Shift"; loginBtn.disabled = false; } }

};



window.switchWorkspace = function(type) {

    document.querySelectorAll('.ws-tab').forEach(b => b.classList.remove('active'));

    let mainWs = document.getElementById("main-workspace-wrapper");

    let ticketWs = document.getElementById("active-tickets-workspace");

    let piutangWs = document.getElementById("piutang-workspace");

    

    if(mainWs) mainWs.classList.add("hidden");

    if(ticketWs) ticketWs.classList.add("hidden");

    if(piutangWs) piutangWs.classList.add("hidden");



    if (type === 'new') {

        document.body.classList.remove("mob-other-tab");

        let tab = document.getElementById("tab-new-order"); if(tab) tab.classList.add("active");

        if(mainWs) mainWs.classList.remove("hidden");

    } else if (type === 'tickets') {

        document.body.classList.add("mob-other-tab", "mob-header-collapsed");

        if (window.syncMobileMenuToggleBtn) window.syncMobileMenuToggleBtn();

        let tab = document.getElementById("tab-active-tickets"); if(tab) tab.classList.add("active");

        if(ticketWs) ticketWs.classList.remove("hidden");

        window.renderActiveTickets(); 

    } else if (type === 'piutang') {

        document.body.classList.add("mob-other-tab", "mob-header-collapsed");

        if (window.syncMobileMenuToggleBtn) window.syncMobileMenuToggleBtn();

        let tab = document.getElementById("tab-piutang"); if(tab) tab.classList.add("active");

        if(piutangWs) piutangWs.classList.remove("hidden");

        window.renderPiutangTickets();

    }

};



window.lockScreen = function() { 
    localStorage.removeItem("session_pin"); // Hapus sesi
    window.location.reload(); 
};



// ==========================================

// 4. ANTREAN, PELANGGAN & AUTOCOMPLETE (ANTI-BUG)

// ==========================================

window.switchAntrean = function(index) {

    if (currentAntreanIndex === index) return;

    antreans[currentAntreanIndex].cart = [...currentCart];

    antreans[currentAntreanIndex].profile = activeCustomerProfile ? {...activeCustomerProfile} : null;

    antreans[currentAntreanIndex].isLocked = isMenuLocked;

    antreans[currentAntreanIndex].mobileStep = window.mobilePosStep || 1;

    

    let cp = document.getElementById("cust-phone"); if (cp) antreans[currentAntreanIndex].phoneInput = cp.value;

    let cn = document.getElementById("cust-name"); if (cn) antreans[currentAntreanIndex].nameInput = cn.value;

    

    currentAntreanIndex = index;

    currentCart = [...antreans[currentAntreanIndex].cart]; 

    activeCustomerProfile = antreans[currentAntreanIndex].profile ? {...antreans[currentAntreanIndex].profile} : null;

    isMenuLocked = antreans[currentAntreanIndex].isLocked;

    

    if (cp) cp.value = antreans[currentAntreanIndex].phoneInput;

    if (cn) cn.value = antreans[currentAntreanIndex].nameInput;



    document.querySelectorAll(".antrean-btn").forEach((btn, i) => {

        if (i === index) { btn.classList.add("active"); btn.style.background = "#fff"; btn.style.color = "#2980b9"; } 

        else { btn.classList.remove("active"); btn.style.background = "#bdc3c7"; btn.style.color = "#fff"; }

    });



    let cis = document.getElementById("customer-input-section");

    let acb = document.getElementById("active-customer-banner");

    let gl = document.getElementById("glass-overlay");

    let pi = document.getElementById("promo-indicator");



    if (isMenuLocked) {

        if (cis) cis.classList.remove("hidden");

        if (acb) acb.classList.add("hidden");

        if (gl) { gl.style.opacity = "1"; gl.style.pointerEvents = "auto"; }

        if (pi) pi.classList.add("hidden");

    } else {

        let pName = activeCustomerProfile ? activeCustomerProfile.name : ((cn ? cn.value : "") || "Walk-in");

        let pPhone = activeCustomerProfile ? activeCustomerProfile.phone : (cp ? cp.value : "");

        let acn = document.getElementById("active-cust-name"); if (acn) acn.innerText = pName;

        let acp = document.getElementById("active-cust-phone"); if (acp) acp.innerText = (pPhone && pPhone !== "-" && !pPhone.startsWith("999")) ? `(${pPhone})` : "";

        

        if (cis) cis.classList.add("hidden");

        if (acb) acb.classList.remove("hidden");

        if (gl) { gl.style.opacity = "0"; gl.style.pointerEvents = "none"; }

        

        let d = new Date(); let todayStr = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');

        const lotteryBtn = document.getElementById("btn-trigger-lottery");

        if (lotteryBtn) {

            if (activeCustomerProfile && (activeCustomerProfile.lastClaimDate === todayStr || activeCustomerProfile.isNoWA)) {

                lotteryBtn.disabled = true; lotteryBtn.innerText = "🎫 Sudah Klaim Hari Ini";

            } else { lotteryBtn.disabled = false; lotteryBtn.innerText = "🎫 Pilih Undian"; }

        }

        window.updatePromoIndicator();

    }

    if (window.setMobilePosStep) {
        window.setMobilePosStep(isMenuLocked ? 1 : (antreans[index].mobileStep || 2));
    }

    window.renderCart();

};



window.updatePromoIndicator = function() {

    let pi = document.getElementById("promo-indicator");

    if (!pi) return;

    if (!activeCustomerProfile) { pi.classList.add("hidden"); return; }

    let promoText = `🎁 ${activeCustomerProfile.freeCoins || 0} Koin Gratis! (Poin: ${activeCustomerProfile.points || 0}/${window.loyaltyTarget})`;

    

    let storedCount = 0;

    let storedObj = {};

    if (activeCustomerProfile.storedRewards) {

        try { storedObj = typeof activeCustomerProfile.storedRewards === 'string' ? JSON.parse(activeCustomerProfile.storedRewards) : activeCustomerProfile.storedRewards; }

        catch(e) { storedObj = {}; }

    }



    let stampTexts = [];

    for (let k in storedObj) {

        if (k.startsWith("_stamp_")) {

            // Memunculkan informasi Stamp di Banner Kasir

            let cleanName = k.replace("_stamp_", "");

            stampTexts.push(`🏷️ ${cleanName}: ${storedObj[k]}x`);

        } else if (!k.startsWith("_prog_")) {

            // Menghitung total barang gratis yang siap diklaim

            storedCount += storedObj[k];

        }

    }

    

    if (stampTexts.length > 0) promoText += ` | ${stampTexts.join(" | ")}`;

    if (storedCount > 0) promoText += ` | <span style="cursor:pointer; text-decoration:underline; color:purple;" onclick="window.showStoredRewards()">🎫 ${storedCount} Hadiah Tersimpan</span>`;

    

    let pending = antreans[currentAntreanIndex].pendingPromoCode;

    if (pending) promoText += ` | ⏳ Menunggu Checkout: ${pending}`;

    

    pi.innerHTML = promoText;

    pi.classList.remove("hidden");

};



window.showStoredRewards = function() {

    if(!activeCustomerProfile) return;

    let storedObj = {};

    if (activeCustomerProfile.storedRewards) {

        try { storedObj = typeof activeCustomerProfile.storedRewards === 'string' ? JSON.parse(activeCustomerProfile.storedRewards) : activeCustomerProfile.storedRewards; }

        catch(e) { storedObj = {}; }

    }



    let items = Object.entries(storedObj).filter(([k,v]) => v > 0 && !k.startsWith("_prog_") && !k.startsWith("_stamp_"));

    if(items.length === 0) return alert("Tidak ada hadiah tersimpan.");

    let msg = "🎁 Hadiah Tersimpan (Harap masukkan item ini ke keranjang untuk klaim):\n\n"; 

    items.forEach(([k,v]) => msg += `- ${v}x ${k}\n`); 

    alert(msg);

};



window.openLotteryModal = function() {

    if (!activeCustomerProfile) return alert("Harap pilih profil pelanggan terlebih dahulu.");

    if (activeCustomerProfile.isNoWA) { return alert("⚠️ Pelanggan tanpa WhatsApp valid tidak dapat didaftarkan dalam program undian."); } 

    const select = document.getElementById("lottery-select");

    if(select) { 

        select.innerHTML = '<option value="">-- Pilih Promo Undian --</option>';

        let currentOutlet = window.getActiveOutlet();

        window.globalPromos.forEach(p => { 

            let usedInOutlet = p.usedQuotaJson ? (p.usedQuotaJson[currentOutlet] || 0) : 0;

            // Cek kuota KHUSUS per Outlet

            if(p.weeklyQuota === 0 || usedInOutlet < p.weeklyQuota) { 

                select.innerHTML += `<option value="${p.code}">${p.code} (${p.rewardItem})</option>`; 

            } 

        });

    } 

    let desc = document.getElementById("lottery-desc"); if(desc) desc.innerHTML = ""; 

    let mod = document.getElementById("lottery-modal"); if(mod) mod.classList.remove("hidden"); 

};



window.updateLotteryDesc = function() {

    let sel = document.getElementById("lottery-select"); if(!sel) return;

    let code = sel.value; let descDiv = document.getElementById("lottery-desc");

    if(!code) { if(descDiv) descDiv.innerHTML = ""; return; }

    let promo = window.globalPromos.find(p => p.code === code);

    if(promo && descDiv) { descDiv.innerHTML = `<div style="padding:10px; background:#e8f4f8; border-radius:6px; color:#2980b9; font-weight:bold; margin-bottom:15px; text-align:left;">🎁 <strong>Insentif:</strong> Mendapatkan ${promo.rewardQty}x ${promo.rewardItem}</div>`; }

};



window.submitLotteryCode = async function() {

    if (!activeCustomerProfile) return alert("Pilih pelanggan terlebih dahulu!");

    let sel = document.getElementById("lottery-select"); if(!sel) return;

    let code = sel.value; if (!code) return alert("Silakan pilih salah satu promo dari kotak dropdown!");



    let d = new Date(); let todayStr = d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,'0') + "-" + String(d.getDate()).padStart(2,'0');

    let hasPending = await new Promise(resolve => {

        db.transaction(["promo_claims"], "readonly").objectStore("promo_claims").getAll().onsuccess = e => {

            let claims = e.target.result; let found = claims.some(c => c.phone === activeCustomerProfile.phone && String(c.timestamp).startsWith(todayStr));

            resolve(found);

        };

    });



    if (activeCustomerProfile.lastClaimDate === todayStr || hasPending) {

        let mod = document.getElementById("lottery-modal"); if(mod) mod.classList.add("hidden");

        return alert("⚠️ Pelanggan ini sudah mengklaim undian hari ini. (Batas maksimal 1 klaim per hari)");

    }



    let promo = window.globalPromos.find(p => p.code === code); if (!promo) return alert("Promo tidak valid.");

    antreans[currentAntreanIndex].pendingPromoCode = code;

    let mod = document.getElementById("lottery-modal"); if(mod) mod.classList.add("hidden");

    window.updatePromoIndicator();

};



window.lockMenu = function() {

    isMenuLocked = true; activeCustomerProfile = null; 

    let promoContainer = document.getElementById("review-promo-section");

    if (promoContainer) promoContainer.innerHTML = "";

    

    let pf = document.getElementById("pay-free");

    if (pf) { if(pf.tagName === 'INPUT') pf.value = 0; else pf.innerText = 0; }



    let cis = document.getElementById("customer-input-section"); if(cis) cis.classList.remove("hidden");

    let acb = document.getElementById("active-customer-banner"); if(acb) acb.classList.add("hidden");

    let gl = document.getElementById("glass-overlay"); if(gl) { gl.style.opacity = "1"; gl.style.pointerEvents = "auto"; }

    

    let cp = document.getElementById("cust-phone"); if(cp) cp.value = ""; 

    let cn = document.getElementById("cust-name"); if(cn) cn.value = "";

    

    currentCart = []; 

    antreans[currentAntreanIndex] = { cart: [], profile: null, isLocked: true, phoneInput: "", nameInput: "", pendingPromoCode: null, mobileStep: 1 };

    window.renderCart();

    let pi = document.getElementById("promo-indicator"); if(pi) pi.classList.add("hidden");

    if (window.setMobilePosStep) window.setMobilePosStep(1);

    if (window.pendingAppUpdateVersion && !window.isCashierBusyForUpdate()) {
        window.forceAppUpdate(window.pendingAppUpdateVersion);
    }

};



function proceedToUnlock(phone, name) {

    let acn = document.getElementById("active-cust-name"); if(acn) acn.innerText = name; 

    let acp = document.getElementById("active-cust-phone"); if(acp) acp.innerText = (phone !== "-" && !phone.startsWith("999")) ? `(${phone})` : "";

    let cis = document.getElementById("customer-input-section"); if(cis) cis.classList.add("hidden");

    let acb = document.getElementById("active-customer-banner"); if(acb) acb.classList.remove("hidden");

    isMenuLocked = false; 

    let gl = document.getElementById("glass-overlay"); 

    if(gl) { gl.style.opacity = "0"; setTimeout(() => { gl.style.pointerEvents = "none"; }, 300); }



    antreans[currentAntreanIndex].isLocked = false; 

    antreans[currentAntreanIndex].phoneInput = phone; antreans[currentAntreanIndex].nameInput = name; 

    antreans[currentAntreanIndex].profile = activeCustomerProfile ? {...activeCustomerProfile} : null;

    

    let d = new Date(); let todayStr = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');

    const lotteryBtn = document.getElementById("btn-trigger-lottery");

    if (lotteryBtn) {

        if (activeCustomerProfile && (activeCustomerProfile.lastClaimDate === todayStr || activeCustomerProfile.isNoWA)) {

            lotteryBtn.disabled = true; lotteryBtn.innerText = "🎫 Sudah Klaim Hari Ini";

        } else { lotteryBtn.disabled = false; lotteryBtn.innerText = "🎫 Pilih Undian"; }

    }



    window.updatePromoIndicator(); window.renderCart();

    if (window.setMobilePosStep) window.setMobilePosStep(2);

}



function normalizeLocalPhone(p) {
    let str = String(p || "").trim();
    if (!str || str === "-") return str;
    if (str.toUpperCase().startsWith("STF")) return str.toUpperCase();
    let digits = str.replace(/[^\d]/g, "");
    if (!digits) return "";
    if (digits.startsWith("62")) digits = "0" + digits.substring(2);
    else if (digits.length > 8 && !digits.startsWith("0")) digits = "0" + digits;
    return digits;
}

window.unlockMenu = function(isGuest) {
    let phone = "-"; let name = "Walk-in";
    let cp = document.getElementById("cust-phone");
    let cn = document.getElementById("cust-name");

    if (isGuest) { 
        if(cp) cp.value = ""; if(cn) cn.value = "Walk-in"; activeCustomerProfile = null; 
        proceedToUnlock(phone, name);
    } else { 
        let rawPhone = cp ? cp.value.trim() : "";
        phone = normalizeLocalPhone(rawPhone);
        if (cp && phone) cp.value = phone;
        name = (cn ? cn.value.trim() : "") || "Pelanggan"; 
        
        if (activeCustomerProfile && (activeCustomerProfile.isStaffProfile || phone.toUpperCase().startsWith("STF"))) {
            proceedToUnlock(phone, name);
            return;
        }

        if (phone.length < 5) {
            if (confirm("Daftarkan pelanggan tanpa nomor WhatsApp?")) {
                phone = "999" + Date.now().toString().slice(-7);
                if(cp) cp.value = phone;
                if (cn && !cn.value.trim()) { name = "Pelanggan Tanpa WA"; cn.value = name; }
                activeCustomerProfile = { phone: phone, name: name, points: 0, freeCoins: 0, spent: 0, storedRewards: {}, isNoWA: true };
                window.saveMemberToDB(activeCustomerProfile);
                proceedToUnlock(phone, name);
            } else { return; }
        } else {
            db.transaction(["members"], "readonly").objectStore("members").get(phone).onsuccess = (e) => {
                activeCustomerProfile = e.target.result;
                if(!activeCustomerProfile) {
                    activeCustomerProfile = { phone: phone, name: name, points: 0, freeCoins: 0, spent: 0, storedRewards: {} };
                    window.saveMemberToDB(activeCustomerProfile);
                    alert(`✅ Member baru berhasil ditambahkan!\nNama: ${name}\nWA: ${phone}`);
                }
                proceedToUnlock(phone, name);
            };
        }
    }
};



window.selectMember = function(phone) {
    const cleanPhone = normalizeLocalPhone(phone);
    const cached = (window.membersCache || []).find(m => m.phone === cleanPhone || m.phone === phone);
    const applySelected = (member) => {
        if (!member) return;
        activeCustomerProfile = member;
        let cp = document.getElementById("cust-phone"); if(cp) cp.value = activeCustomerProfile.phone;
        let cn = document.getElementById("cust-name"); if(cn) cn.value = activeCustomerProfile.name;
        let rb = document.getElementById("autocomplete-results"); if(rb) { rb.classList.add("hidden"); rb.style.display = "none"; }
        window.updatePromoIndicator();
    };

    if (cached) {
        applySelected(cached);
    } else {
        db.transaction(["members"], "readonly").objectStore("members").get(cleanPhone).onsuccess = (e) => {
            applySelected(e.target.result);
        };
    }
};



const renderAutocompleteMatches = function(val) {
    const resBox = document.getElementById("autocomplete-results");
    if (!resBox) return;

    const matches = window.membersCache || [];
    const staffs = window.globalStaffCache || [];

    const staffMembers = staffs.map(s => {
        let stfPhone = "STF-" + String(s.name || "").toUpperCase().replace(/\s+/g, '').substring(0, 5);
        let existingMem = matches.find(m => m.phone === stfPhone);
        return existingMem
            ? { ...existingMem, isStaffProfile: true }
            : { phone: stfPhone, name: s.name, spent: 0, points: 0, freeCoins: 0, storedRewards: {}, isStaffProfile: true };
    });

    const staffPhones = new Set(staffMembers.map(s => s.phone));
    const filteredMatches = matches.filter(m => !staffPhones.has(m.phone));
    let allMatches = [...filteredMatches, ...staffMembers];

    if (val.length > 0) {
        allMatches = allMatches.filter(m =>
            String(m.phone).toLowerCase().includes(val) ||
            String(m.name).toLowerCase().includes(val)
        );
    }

    allMatches.sort((a, b) => (b.spent || 0) - (a.spent || 0));
    allMatches = allMatches.slice(0, 15);

    if (allMatches.length > 0) {
        resBox.innerHTML = allMatches.map(m => {
            let badge = m.isStaffProfile ? `<span style="background:#3498db; color:white; font-size:10px; padding:2px 4px; border-radius:3px; margin-left:5px;">Staff</span>` : "";
            let safePhone = String(m.phone || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
            let safeName = String(m.name || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
            return `
            <div class="autocomplete-item" onclick="window.selectStaffOrMember('${safePhone}', '${safeName}', ${m.isStaffProfile ? 'true' : 'false'})" style="padding: 12px 15px; border-bottom: 1px solid #eef2f3; cursor: pointer; text-align: left; background: #fff; font-size: 15px; z-index: 10000; position:relative;">
                <div style="font-weight: bold; color: #2980b9;">${m.phone} ${badge}</div>
                <div style="font-size: 13px; color: #555; margin-top:2px;">${m.name}</div>
            </div>
            `;
        }).join("");
        resBox.classList.remove("hidden");
        resBox.style.display = "block";
    } else {
        resBox.classList.add("hidden");
        resBox.style.display = "none";
    }
};

const debouncedAutocompleteRender = debounce(renderAutocompleteMatches, 110);

window.handleAutocomplete = async function(e) {
    if(!db) return;
    const val = e && e.target ? e.target.value.toLowerCase().trim() : "";

    if (activeCustomerProfile) {
        if (val !== String(activeCustomerProfile.phone || "").toLowerCase() && val !== String(activeCustomerProfile.name || "").toLowerCase()) {
            activeCustomerProfile = null;
            let pi = document.getElementById("promo-indicator"); if(pi) pi.classList.add("hidden");
        }
    } else {
        let pi = document.getElementById("promo-indicator"); if(pi) pi.classList.add("hidden");
    }

    if (!window.membersCache || window.membersCache.length === 0) {
        await window.refreshMembersCache();
    }
    if (!window.globalStaffCache || window.globalStaffCache.length === 0) {
        window.globalStaffCache = await new Promise(res => db.transaction(["staff"], "readonly").objectStore("staff").getAll().onsuccess = ev => res(ev.target.result || []));
    }

    if (val.length === 0) {
        renderAutocompleteMatches("");
    } else {
        debouncedAutocompleteRender(val);
    }
};

// --- FUNGSI HELPER BARU UNTUK MEMILIH STAFF SEBAGAI CUSTOMER ---
window.selectStaffOrMember = function(phone, name, isStaff) {
    if (isStaff) {
        db.transaction(["members"], "readonly").objectStore("members").get(phone).onsuccess = (e) => {
            let existingMem = e.target.result;
            if (existingMem) {
                activeCustomerProfile = { ...existingMem, isStaffProfile: true };
            } else {
                activeCustomerProfile = { phone: phone, name: name, points: 0, freeCoins: 0, spent: 0, storedRewards: {}, isStaffProfile: true };
            }
            
            let cp = document.getElementById("cust-phone"); if(cp) cp.value = activeCustomerProfile.phone;
            let cn = document.getElementById("cust-name"); if(cn) cn.value = activeCustomerProfile.name;
            let rb = document.getElementById("autocomplete-results"); if(rb) { rb.classList.add("hidden"); rb.style.display = "none"; }
            window.updatePromoIndicator();
        };
    } else {
        window.selectMember(phone);
    }
};

window.switchMemberModalTab = function(mode) {
    const isAdd = mode === "add";
    const panelAdd = document.getElementById("panel-mem-add");
    const panelEdit = document.getElementById("panel-mem-edit");
    if (panelAdd) panelAdd.classList.toggle("hidden", !isAdd);
    if (panelEdit) panelEdit.classList.toggle("hidden", isAdd);

    const btnAdd = document.getElementById("tab-mem-add");
    const btnEdit = document.getElementById("tab-mem-edit");
    if (btnAdd) {
        btnAdd.style.background = isAdd ? "#27ae60" : "#ecf0f1";
        btnAdd.style.color = isAdd ? "#fff" : "#2c3e50";
    }
    if (btnEdit) {
        btnEdit.style.background = !isAdd ? "#2980b9" : "#ecf0f1";
        btnEdit.style.color = !isAdd ? "#fff" : "#2c3e50";
    }
};

window.openMemberModal = async function(defaultTab = "add") {
    const modal = document.getElementById("member-manager-modal");
    if (!modal) return;

    if (!window.membersCache || window.membersCache.length === 0) {
        await window.refreshMembersCache();
    }

    const addPhone = document.getElementById("add-mem-phone");
    const addName = document.getElementById("add-mem-name");
    if (addPhone) addPhone.value = "";
    if (addName) addName.value = "";

    const isEditableActive = activeCustomerProfile
        && activeCustomerProfile.phone
        && activeCustomerProfile.phone !== "-"
        && !activeCustomerProfile.isStaffProfile
        && !String(activeCustomerProfile.phone).toUpperCase().startsWith("STF");

    const searchEl = document.getElementById("edit-mem-search");
    const resEl = document.getElementById("edit-mem-results");
    const oldEl = document.getElementById("edit-old-phone");
    const newPhoneEl = document.getElementById("edit-new-phone");
    const newNameEl = document.getElementById("edit-new-name");
    const statsEl = document.getElementById("edit-mem-stats");

    if (searchEl) searchEl.value = "";
    if (resEl) { resEl.innerHTML = ""; resEl.classList.add("hidden"); }
    if (oldEl) oldEl.value = isEditableActive ? activeCustomerProfile.phone : "";
    if (newPhoneEl) newPhoneEl.value = isEditableActive ? activeCustomerProfile.phone : "";
    if (newNameEl) newNameEl.value = isEditableActive ? (activeCustomerProfile.name || "") : "";
    if (statsEl) {
        statsEl.innerHTML = isEditableActive
            ? `<strong>${activeCustomerProfile.name}</strong> (${activeCustomerProfile.phone}) — Poin: <b>${activeCustomerProfile.points || 0}</b> | Free Koin: <b>${activeCustomerProfile.freeCoins || 0}</b>`
            : "Cari & pilih member di atas untuk mengedit nama atau nomor WA.";
    }

    window.switchMemberModalTab(isEditableActive && defaultTab !== "add" ? "edit" : defaultTab);
    modal.classList.remove("hidden");
};

window.openEditMember = function() {
    window.openMemberModal("edit");
};

window.submitAddMember = function() {
    const rawPhone = document.getElementById("add-mem-phone")?.value.trim() || "";
    const name = document.getElementById("add-mem-name")?.value.trim() || "";
    const selectCheckbox = document.getElementById("add-mem-select-active");
    const selectAfter = selectCheckbox ? selectCheckbox.checked : true;

    const phone = normalizeLocalPhone(rawPhone);
    if (!phone || phone.length < 8 || phone.startsWith("STF")) {
        return alert("Masukkan nomor WhatsApp yang valid (minimal 8 digit).");
    }
    if (!name) return alert("Nama member tidak boleh kosong.");

    db.transaction(["members"], "readonly").objectStore("members").get(phone).onsuccess = (e) => {
        const existing = e.target.result;
        if (existing) {
            if (confirm(`Nomor ${phone} sudah terdaftar atas nama "${existing.name}".\n\nBuka tab Edit Member untuk mengubah datanya?`)) {
                window.switchMemberModalTab("edit");
                window.selectMemberForEdit(existing.phone);
            }
            return;
        }

        const newMember = {
            phone: phone,
            name: name,
            points: 0,
            freeCoins: 0,
            spent: 0,
            storedRewards: {},
            localUpdateTime: Date.now()
        };

        window.saveMemberToDB(newMember);

        document.getElementById("member-manager-modal").classList.add("hidden");
        alert(`✅ Member baru berhasil didaftarkan!\nNama: ${name}\nNo. WA: ${phone}`);

        if (selectAfter) {
            activeCustomerProfile = newMember;
            const cp = document.getElementById("cust-phone");
            const cn = document.getElementById("cust-name");
            if (cp) cp.value = phone;
            if (cn) cn.value = name;
            if (typeof proceedToUnlock === "function") proceedToUnlock(phone, name);
            if (typeof window.updatePromoIndicator === "function") window.updatePromoIndicator();
        }

        window.runBackgroundSync();
    };
};

window.searchMemberForEdit = async function(query) {
    const box = document.getElementById("edit-mem-results");
    if (!box) return;
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 1) {
        box.classList.add("hidden");
        return;
    }

    if (!window.membersCache || window.membersCache.length === 0) {
        await window.refreshMembersCache();
    }

    const matches = (window.membersCache || []).filter(m =>
        !String(m.phone || "").toUpperCase().startsWith("STF") &&
        (String(m.phone || "").toLowerCase().includes(q) || String(m.name || "").toLowerCase().includes(q))
    ).slice(0, 15);

    if (matches.length === 0) {
        box.innerHTML = `<div style="padding:10px; color:#7f8c8d; font-size:13px;">Member tidak ditemukan.</div>`;
    } else {
        box.innerHTML = matches.map(m => {
            const safePhone = String(m.phone || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
            return `
            <div onclick="window.selectMemberForEdit('${safePhone}')" style="padding:12px; border-bottom:1px solid #eee; cursor:pointer; font-size:14px; background:#fff;">
                <strong style="color:#2980b9;">${m.phone}</strong> — ${m.name}
                <div style="font-size:11px; color:#7f8c8d;">Poin: ${m.points || 0} | Free Koin: ${m.freeCoins || 0}</div>
            </div>`;
        }).join("");
    }
    box.classList.remove("hidden");
};

window.selectMemberForEdit = function(phone) {
    const cleanPhone = normalizeLocalPhone(phone);
    db.transaction(["members"], "readonly").objectStore("members").get(cleanPhone).onsuccess = (e) => {
        const m = e.target.result;
        if (!m) return;
        document.getElementById("edit-old-phone").value = m.phone;
        document.getElementById("edit-new-phone").value = m.phone;
        document.getElementById("edit-new-name").value = m.name || "";
        document.getElementById("edit-mem-stats").innerHTML = `<strong>${m.name}</strong> (${m.phone}) — Poin: <b>${m.points || 0}</b> | Free Koin: <b>${m.freeCoins || 0}</b>`;
        const box = document.getElementById("edit-mem-results");
        if (box) box.classList.add("hidden");
    };
};

window.submitEditMember = function() {
    const oldPhone = normalizeLocalPhone(document.getElementById("edit-old-phone")?.value);
    const newPhone = normalizeLocalPhone(document.getElementById("edit-new-phone")?.value);
    const newName = document.getElementById("edit-new-name")?.value.trim() || "";

    if (!oldPhone) return alert("Pilih member terlebih dahulu dari kolom pencarian.");
    if (!newPhone || newPhone.length < 8 || newPhone.startsWith("STF")) {
        return alert("Nomor WA baru tidak valid (minimal 8 digit).");
    }
    if (!newName) return alert("Nama baru tidak boleh kosong.");

    const txRead = db.transaction(["members"], "readonly");
    const memStoreRead = txRead.objectStore("members");

    memStoreRead.get(oldPhone).onsuccess = (e) => {
        const member = e.target.result;
        if (!member) return alert("Data member lama tidak ditemukan di database.");

        const finalizeMemberEdit = () => {
            member.name = newName;
            member.isNoWA = false;
            member.localUpdateTime = Date.now();
            window.markLocalDirty();

            if (oldPhone === newPhone) {
                window.saveMemberToDB(member);
            } else {
                member.phone = newPhone;
                const tx = db.transaction(["members", "unsynced_members", "phone_updates"], "readwrite");
                tx.objectStore("members").delete(oldPhone);
                tx.objectStore("members").put(member);
                tx.objectStore("unsynced_members").delete(oldPhone);
                tx.objectStore("unsynced_members").put(member);
                tx.objectStore("phone_updates").add({
                    id: "UPD-" + Date.now(),
                    oldPhone: oldPhone,
                    newPhone: newPhone,
                    newName: newName,
                    syncStatus: "Pending"
                });

                window.membersCache = (window.membersCache || []).filter(m => m.phone !== oldPhone && m.phone !== newPhone);
                window.membersCache.push(member);
                window.cachedMembers = window.membersCache;
            }

            // Sinkronkan tampilan banner POS, Antrean aktif, dan tiket aktif jika sedang memakai member ini
            if (activeCustomerProfile && activeCustomerProfile.phone === oldPhone) {
                activeCustomerProfile = { ...member };
                const cp = document.getElementById("cust-phone");
                const cn = document.getElementById("cust-name");
                const acn = document.getElementById("active-cust-name");
                const acp = document.getElementById("active-cust-phone");
                if (cp) cp.value = member.phone;
                if (cn) cn.value = member.name;
                if (acn) acn.innerText = member.name;
                if (acp) acp.innerText = (member.phone !== "-" && !member.phone.startsWith("999")) ? `(${member.phone})` : "";

                if (antreans && antreans[currentAntreanIndex]) {
                    antreans[currentAntreanIndex].profile = { ...member };
                    antreans[currentAntreanIndex].phoneInput = member.phone;
                    antreans[currentAntreanIndex].nameInput = member.name;
                }
                const s2Cust = document.getElementById("mob-s2-cust");
                const s3Cust = document.getElementById("mob-s3-cust");
                if (s2Cust) s2Cust.innerText = "👤 " + member.name;
                if (s3Cust) s3Cust.innerText = "👤 " + member.name;
                if (typeof window.updatePromoIndicator === "function") window.updatePromoIndicator();
            }

            if (Array.isArray(activeLaundryTickets)) {
                activeLaundryTickets.forEach(t => {
                    if (t.customerPhone === oldPhone) {
                        t.customerPhone = newPhone;
                        t.customerName = newName;
                    }
                });
            }

            alert("✅ Data Member berhasil diperbarui!");
            document.getElementById("member-manager-modal").classList.add("hidden");
            window.runBackgroundSync();
        };

        if (oldPhone !== newPhone) {
            memStoreRead.get(newPhone).onsuccess = (evConflict) => {
                if (evConflict.target.result) {
                    return alert(`⚠️ Nomor WA ${newPhone} sudah terdaftar atas nama "${evConflict.target.result.name}". Gunakan nomor lain agar data tidak tertimpa.`);
                }
                finalizeMemberEdit();
            };
        } else {
            finalizeMemberEdit();
        }
    };
};



// ==========================================

// 5. MENU & NUMPAD & TRANSAKSI (CART)

// ==========================================

function loadMenuUI() {

    if (!globalMenuData || globalMenuData.length === 0) {

        db.transaction(["menu"], "readonly").objectStore("menu").getAll().onsuccess = (e) => {

            let rawMenu = e.target.result || [];

            let selectedOutlet = localStorage.getItem("selectedOutlet") || "Pusat";

            

            globalMenuData = rawMenu.map(m => {
                let sJson = {}; try { sJson = JSON.parse(m.stockJson); } catch(err){}
                
                // BATASI STOK KOIN FISIK HANYA SEBATAS UANG DI LACI (BUKAN TOTAL)
                if (String(m.name).toUpperCase().includes("KOIN_FISIK") || String(m.name).toUpperCase().includes("KOIN FISIK")) {
                    m.currentStock = window.laciStocks ? (window.laciStocks[selectedOutlet] || 0) : 0;
                } else {
                    m.currentStock = Number(sJson[selectedOutlet]) || 0;
                }
                
                return m;
            }).filter(m => {

                if (!m.outlets) return true;

                let outs = m.outlets.split(',').map(s=>s.trim().toLowerCase());

                if (outs.length === 0 || outs.includes("")) return true;

                return outs.includes(selectedOutlet.toLowerCase());

            });

            

            if(globalMenuData.length > 0) loadMenuUI(); 

        };

        return;

    }



    const categories = [...new Set(globalMenuData.map(i => i.category))]; 

    if(!currentCategory || !categories.includes(currentCategory)) currentCategory = categories[0];

    

    const catContainer = document.getElementById("category-container"); if(!catContainer) return;

    catContainer.innerHTML = "";

    categories.forEach(cat => {

        const btn = document.createElement("button"); btn.className = `cat-btn ${cat === currentCategory ? "active" : ""}`; btn.innerText = cat;

        btn.onclick = () => { currentCategory = cat; document.querySelectorAll(".cat-btn").forEach(b => b.classList.remove("active")); btn.classList.add("active"); renderProductGrid(); };

        catContainer.appendChild(btn);

    });

    renderProductGrid();

}



function renderProductGrid() {
    const grid = document.getElementById("product-grid"); if(!grid) return;
    const frag = document.createDocumentFragment();
    const itemsToRender = globalMenuData.filter(i => i.category === currentCategory);

    itemsToRender.forEach(item => {
        const card = document.createElement("div");
        card.className = "product-card";
        card.dataset.itemId = String(item.itemId);

        let stockHtml = "";
        if (item.trackStock) {
            let stockColor = item.currentStock <= 5 ? "color: #e74c3c;" : "color: #27ae60;";
            stockHtml = `<div style="font-size: 11px; font-weight: bold; margin-top: 5px; ${stockColor}">Sisa Stok: ${item.currentStock}</div>`;
        }

        const inCart = currentCart.find(c => c.itemId === item.itemId);
        const qtyBadgeHtml = (inCart && inCart.qty > 0)
            ? `<div class="mob-card-qty-badge">✓ ${inCart.qty % 1 !== 0 ? inCart.qty.toFixed(2) : inCart.qty} di Keranjang</div>`
            : `<div class="mob-card-qty-badge" style="display:none;"></div>`;
        card.innerHTML = `<div><h4>${item.name}</h4>${stockHtml}${qtyBadgeHtml}</div><div class="price-badge">Rp ${item.price.toLocaleString('id-ID')}</div>`;

        card.onclick = () => {
            if(!isMenuLocked) {
                if(item.inputMode === "DECIMAL") window.openNumpad(item);
                else window.addToCart(item, 1);
            }
        };
        frag.appendChild(card);
    });

    grid.innerHTML = "";
    grid.appendChild(frag);
}

window.updateProductCardBadges = function() {
    const grid = document.getElementById("product-grid");
    if (!grid) return;
    const qtyMap = new Map();
    currentCart.forEach(c => { if (c.qty > 0) qtyMap.set(String(c.itemId), c.qty); });
    grid.querySelectorAll(".product-card").forEach(card => {
        const badge = card.querySelector(".mob-card-qty-badge");
        if (!badge) return;
        const q = qtyMap.get(card.dataset.itemId) || 0;
        if (q > 0) {
            badge.style.display = "";
            badge.textContent = `✓ ${q % 1 !== 0 ? q.toFixed(2) : q} di Keranjang`;
        } else {
            badge.style.display = "none";
            badge.textContent = "";
        }
    });
};



window.openNumpad = function(item) { activeNumpadItem = item; numpadValue = "0"; let nd = document.getElementById("numpad-display"); if(nd) nd.innerText = "0"; let mod = document.getElementById("numpad-modal"); if(mod) mod.classList.remove("hidden"); };

window.closeNumpad = function() { let mod = document.getElementById("numpad-modal"); if(mod) mod.classList.add("hidden"); activeNumpadItem = null; };

window.numpadPress = function(val) {

    if (val === 'DEL') { numpadValue = numpadValue.slice(0, -1) || "0"; } else if (val === '.') { if (!numpadValue.includes('.')) numpadValue += '.'; } else { numpadValue = numpadValue === "0" ? String(val) : numpadValue + val; }

    let nd = document.getElementById("numpad-display"); if(nd) nd.innerText = numpadValue;

};

window.confirmNumpad = function() { let qty = parseFloat(numpadValue); if (qty > 0) window.addToCart(activeNumpadItem, qty); window.closeNumpad(); };



window.addToCart = function(item, qty) {

    let finalQty = qty; const existing = currentCart.find(i => i.itemId === item.itemId);

    let currentQtyInCart = existing ? existing.qty : 0;

    

    if (item.trackStock) {

        if (currentQtyInCart + finalQty > item.currentStock) {

            alert(`⚠️ Stok tidak cukup!\nSisa stok ${item.name} hanya tinggal ${item.currentStock}.`);

            finalQty = item.currentStock - currentQtyInCart;

            if (finalQty <= 0) return; 

        }

    }

    

    if (!existing && item.hasMoq && item.moqQty > 0 && finalQty < item.moqQty) { 

        alert(`⚠️ Minimum Order (MOQ) untuk ${item.name} adalah ${item.moqQty}.\nJumlah otomatis disesuaikan.`); 

        finalQty = item.moqQty; 

        if (item.trackStock && (currentQtyInCart + finalQty > item.currentStock)) {

             alert(`⚠️ Stok tidak cukup untuk memenuhi minimum order!`);

             return;

        }

    }

    

    if (existing) { existing.qty += finalQty; } 

    else { currentCart.push({ ...item, qty: finalQty, originalPrice: item.price, expectedCoins: item.expectedCoins, hasMoq: item.hasMoq, moqQty: item.moqQty }); }

    window.renderCart();

};



window.updateCartItemQty = function(itemId, delta) {

    let existing = currentCart.find(i => i.itemId === itemId);

    if (existing) {

        if (delta > 0 && existing.trackStock) {

            if (existing.qty + delta > existing.currentStock) {

                return alert(`⚠️ Maksimal stok ${existing.name} hanya ${existing.currentStock}!`);

            }

        }

        

        existing.qty += delta;

        if (existing.hasMoq && existing.moqQty > 0) { 

            if (existing.qty > 0 && existing.qty < existing.moqQty) { 

                if (delta < 0) existing.qty = 0; else existing.qty = existing.moqQty; 

            } 

        }

        if (existing.qty <= 0) currentCart = currentCart.filter(i => i.itemId !== itemId);

        window.renderCart();

    }

};



window.renderCart = function() {
    const container = document.getElementById("cart-items"); if(!container) return;
    let total = 0;
    let totalQtyCount = 0;
    const rows = [];

    currentCart.forEach(item => {
        const lineTotal = item.qty * item.price;
        total += lineTotal;
        totalQtyCount += Number(item.qty || 0);
        const qtyDisplay = item.qty % 1 !== 0 ? item.qty.toFixed(2) : item.qty;
        rows.push(`
        <div class="cart-item" style="display:flex; justify-content:space-between; align-items:center; padding:15px 0; border-bottom:1px solid #edf2f7; gap: 10px;">
            <div style="flex: 1;"><strong style="font-size: 16px; color: #2c3e50;">${item.name}</strong><br><small style="font-size: 13px; color: #7f8c8d;">Rp ${item.price.toLocaleString('id-ID')} x ${qtyDisplay}</small></div>
            <div style="display:flex; align-items:center; gap:12px; background: #f8f9fa; padding: 4px; border-radius: 8px; border: 1px solid #e2e8f0;">
                <button onclick="window.updateCartItemQty('${item.itemId}', -1)" style="background:#e74c3c; color:white; border:none; width:45px; height:45px; border-radius:6px; font-weight:bold; font-size:22px; cursor:pointer; display:flex; align-items:center; justify-content:center;">-</button>
                <span style="font-size: 18px; font-weight: bold; min-width: 30px; text-align: center;">${qtyDisplay}</span>
                <button onclick="window.updateCartItemQty('${item.itemId}', 1)" style="background:#2ecc71; color:white; border:none; width:45px; height:45px; border-radius:6px; font-weight:bold; font-size:22px; cursor:pointer; display:flex; align-items:center; justify-content:center;">+</button>
            </div>
        </div>`);
    });

    container.innerHTML = rows.join("");

    let totalContainer = document.getElementById("cart-grand-total") || document.getElementById("cart-total");
    if (totalContainer) totalContainer.innerText = `Rp ${total.toLocaleString('id-ID')}`;
    window.cartSubtotal = total; window.cartGrandTotal = total;

    const fmtQty = totalQtyCount % 1 !== 0 ? totalQtyCount.toFixed(2) : totalQtyCount;
    const f2Count = document.getElementById("mob-f2-count");
    const f2Total = document.getElementById("mob-f2-total");
    const f3Total = document.getElementById("mob-f3-total");
    if (f2Count) f2Count.innerText = `${fmtQty} Item dipilih`;
    if (f2Total) f2Total.innerText = `Rp ${total.toLocaleString('id-ID')}`;
    if (f3Total) f3Total.innerText = `Rp ${total.toLocaleString('id-ID')}`;
    if (typeof window.updateProductCardBadges === "function") window.updateProductCardBadges();
};



window.openReview = async function() {
    if (currentCart.length === 0) return alert("Keranjang masih kosong!");
    
    // --- THE NEW CODE: FETCH SALES STAFF DYNAMICALLY ---
    db.transaction(["staff"], "readonly").objectStore("staff").getAll().onsuccess = (e) => {
        let allStaff = e.target.result || [];
        // Filter only staff whose role contains the word "sales" (case-insensitive)
        let salesStaff = allStaff.filter(s => String(s.role).toLowerCase().includes("sales"));
        let sel = document.getElementById("salesperson-select");
        if (sel) {
            sel.innerHTML = '<option value="-">-- Tidak Ada / Walk-in --</option>';
            salesStaff.forEach(s => {
                sel.innerHTML += `<option value="${s.name}">${s.name}</option>`;
            });
            sel.value = "-"; // Reset to default
        }
    };
    // ---------------------------------------------------

    // TARIK PENGATURAN PROMO
    const settings = await window.getDynamicSettings();
    let promoRules = {};
    window.promoStampRules = {}; // Global untuk dipakai di finalizeOrder
    for (let key in settings) {
        if (String(key).toUpperCase().includes("PROMO")) {
            let valStr = String(settings[key] || "");
            if (valStr.includes(":")) {
                valStr.split(",").forEach(p => {
                    let parts = p.split(":");
                    if (parts.length === 2) {
                        let itemName = parts[0].trim().toUpperCase();
                        let reqQty = Number(parts[1].trim());
                        if (itemName && !isNaN(reqQty)) promoRules[itemName] = reqQty;
                    } else if (parts.length === 4) {
                        let minQty = Number(parts[1].trim()); 
                        let target = Number(parts[2].trim()); 
                        let rewardQty = Number(parts[3].trim());
                        let cleanKey = parts[0].trim().toUpperCase().replace(/\s+/g, '');
                        if (cleanKey && !isNaN(target)) window.promoStampRules[cleanKey] = { target, minQty, rewardQty, originalName: parts[0].trim() };
                    }
                });
            }
        }
    }

    let inputs = ["pay-cash", "pay-qris", "pay-transfer", "pay-hotel-piutang", "pay-tamu-piutang"];
    inputs.forEach(id => { let el = document.getElementById(id); if(el && el.tagName === 'INPUT') el.value = 0; });
    let pf = document.getElementById("pay-free"); if(pf) { if(pf.tagName === 'INPUT') pf.value = 0; else pf.innerText = 0; }
    
    window.cartSubtotal = currentCart.reduce((sum, item) => sum + (Number(item.qty) * Number(item.price)), 0);
    window.cartGrandTotal = window.cartSubtotal;
    let promoHtml = "";

    // --- CEK SALDO KOIN STAFF LOKAL ---
    let staffFreeCoins = 0;
    let selectedStaffName = activeCustomerProfile ? activeCustomerProfile.name : "";
    // Deteksi otomatis via nomor HP "STF-" atau isStaffProfile
    let isStaffProfile = activeCustomerProfile && (activeCustomerProfile.isStaffProfile || String(activeCustomerProfile.phone).toUpperCase().startsWith("STF"));

    if (isStaffProfile) {
        let allStaffList = await new Promise(res => db.transaction(["staff"], "readonly").objectStore("staff").getAll().onsuccess = e => res(e.target.result));
        let selectedStaffObj = allStaffList.find(s => s.name.toLowerCase().trim() === selectedStaffName.toLowerCase().trim());
        staffFreeCoins = selectedStaffObj ? (Number(selectedStaffObj.freeCoins) || 0) : 0;
    }
    
    // HANYA 1 KOTAK: Muncul jika profil adalah Staff dan punya koin
    if (staffFreeCoins > 0 && isStaffProfile) {
        let cartCoins = currentCart.filter(i => String(i.category).toLowerCase().includes('coin') || String(i.name).toLowerCase().includes('koin')).reduce((sum, i) => sum + Number(i.qty), 0);
        let staffMaxRedeemable = Math.min(staffFreeCoins, Math.floor(cartCoins));
        
        if (staffMaxRedeemable > 0) {
            promoHtml += `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; background:#e8f4f8; padding:8px; border-radius:6px; border:1px solid #bce8f1;">
               <div><strong style="color:#2980b9; font-size:12px;">👔 Koin Gratis Staff (${selectedStaffName})</strong><br><small style="color:#2471a3; font-size:11px;">Maks klaim: ${staffMaxRedeemable}</small></div>
               <input type="number" class="promo-input" data-type="staff_coin" data-item="Koin_Fisik" data-price="${activeCoinPrice}" value="0" max="${staffMaxRedeemable}" min="0" oninput="window.applyPromo()" style="width:60px; padding:4px; font-weight:bold; text-align:center; border:1px solid #3498db; border-radius:4px; font-size:14px;">
           </div>`;
        }
    }
    // ----------------------------------


    if (activeCustomerProfile) {
        let storedObj = {};
        if (activeCustomerProfile.storedRewards) {
            try { storedObj = typeof activeCustomerProfile.storedRewards === 'string' ? JSON.parse(activeCustomerProfile.storedRewards) : JSON.parse(JSON.stringify(activeCustomerProfile.storedRewards)); } 
            catch(e) { storedObj = {}; }
        }

        let cartCoins = currentCart.filter(i => String(i.category).toLowerCase().includes('coin') || String(i.name).toLowerCase().includes('koin')).reduce((sum, i) => sum + Number(i.qty), 0);
        let maxRedeemable = 0; let F = Number(activeCustomerProfile.freeCoins) || 0; let P = Number(activeCustomerProfile.points) || 0; let T = Number(window.loyaltyTarget) || 10;

        for (let r = Math.floor(cartCoins); r >= 0; r--) {
            let paidItems = cartCoins - r;
            let earnedFree = Math.floor((P + paidItems) / T);
            if (r <= F + earnedFree) { maxRedeemable = r; break; }
        }

        // SEMBUNYIKAN KOTAK LOYALTY JIKA PELANGGAN ADALAH STAFF
        if (maxRedeemable > 0 && !isStaffProfile) {
            promoHtml += `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; background:#fef9e7; padding:8px; border-radius:6px; border:1px solid #f9e79f;">
               <div><strong style="color:#856404; font-size:12px;">🎁 Koin Gratis (Loyalty)</strong><br><small style="color:#7d6608; font-size:11px;">Maks klaim: ${maxRedeemable}</small></div>
               <input type="number" class="promo-input" data-type="loyalty" data-item="Koin_Fisik" data-price="${activeCoinPrice}" value="0" max="${maxRedeemable}" min="0" oninput="window.applyPromo()" style="width:60px; padding:4px; font-weight:bold; text-align:center; border:1px solid #d4ac0d; border-radius:4px; font-size:14px;">
           </div>`;
        }

        let cartAgg = {};
        currentCart.forEach(item => {
            let nameKey = String(item.name).trim();
            if (!cartAgg[nameKey]) cartAgg[nameKey] = { qty: 0, price: Number(item.originalPrice || item.price) };
            cartAgg[nameKey].qty += Number(item.qty);
        });

        let promoItemsProcessed = [];

        // 2. BOX PROMO INSTAN (BUY X GET 1)
        for (let itemName in cartAgg) {
            let cartQty = cartAgg[itemName].qty;
            let price = cartAgg[itemName].price;
            let ruleKey = itemName.toUpperCase();
            
            let ruleQty = 0;
            for (let pk in promoRules) {
                if (ruleKey.includes(pk) || pk.includes(ruleKey)) { ruleQty = promoRules[pk]; break; }
            }
            
            if (ruleQty > 0) {
                promoItemsProcessed.push(itemName); 
                
                let fItem = Number(storedObj[itemName]) || 0;
                let pItem = Number(storedObj["_prog_" + itemName]) || 0;
                let tItem = ruleQty;

                let maxItemRedeemable = 0;
                for (let r = Math.floor(cartQty); r >= 0; r--) {
                    let paidItems = cartQty - r;
                    let earnedFree = Math.floor((pItem + paidItems) / tItem);
                    if (r <= fItem + earnedFree) { maxItemRedeemable = r; break; }
                }

                if (maxItemRedeemable > 0) {
                    promoHtml += `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; background:#e8f8f5; padding:8px; border-radius:6px; border:1px solid #a3e4d7;">
                       <div><strong style="color:#117a65; font-size:12px;">🎉 Promo Beli ${ruleQty} Gratis 1: ${itemName}</strong><br><small style="color:#148f77; font-size:11px;">Maks guna: ${maxItemRedeemable}</small></div>
                       <input type="number" class="promo-input" data-type="buy_x_get_1" data-item="${itemName}" data-price="${price}" value="0" max="${maxItemRedeemable}" min="0" oninput="window.applyPromo()" style="width:60px; padding:4px; font-weight:bold; text-align:center; border:1px solid #1abc9c; border-radius:4px; font-size:14px;">
                   </div>`;
                }
            }
        }

        // 3. BOX HADIAH UNDIAN REGULER / STAMP
        for (let itemName in storedObj) {
            let qtyOwned = Number(storedObj[itemName]) || 0;
            if (qtyOwned > 0 && !itemName.startsWith("_prog_") && !itemName.startsWith("_stamp_") && !promoItemsProcessed.includes(itemName)) {
                let matchedCartKey = Object.keys(cartAgg).find(k => k.toLowerCase() === itemName.toLowerCase());
                let cartItem = matchedCartKey ? cartAgg[matchedCartKey] : null;
                if (cartItem) {
                    let possibleClaim = Math.min(qtyOwned, Math.floor(cartItem.qty));
                    if (possibleClaim > 0) {
                        promoHtml += `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; background:#f9ebff; padding:8px; border-radius:6px; border:1px solid #d6b4fc;">
                           <div><strong style="color:#8e44ad; font-size:12px;">🎁 Hadiah Tersimpan: ${itemName}</strong><br><small style="color:#6c3483; font-size:11px;">Maks guna: ${possibleClaim}</small></div>
                           <input type="number" class="promo-input" data-type="stored" data-item="${itemName}" data-price="${cartItem.price}" value="0" max="${possibleClaim}" min="0" oninput="window.applyPromo()" style="width:60px; padding:4px; font-weight:bold; text-align:center; border:1px solid #9b59b6; border-radius:4px; font-size:14px;">
                       </div>`;
                    }
                }
            }
        }
    }

    let promoContainer = document.getElementById("review-promo-section");
    if (promoContainer) {
        promoContainer.innerHTML = promoHtml;
        if (promoHtml) promoContainer.classList.remove("hidden");
        else promoContainer.classList.add("hidden");
    }
 
    let rst = document.getElementById("review-subtotal"); if(rst) rst.innerText = `Rp ${window.cartSubtotal.toLocaleString('id-ID')}`;
    let rgt = document.getElementById("review-grandtotal"); if(rgt) rgt.innerText = `Rp ${window.cartGrandTotal.toLocaleString('id-ID')}`;
    window.applyPromo();
    
    let mod = document.getElementById("review-modal"); if(mod) mod.classList.remove("hidden");

    for (let i = 1; i <= 4; i++) {
        const pill = document.getElementById("mob-pill-" + i);
        if (!pill) continue;
        pill.classList.remove("active", "done");
        if (i === 4) pill.classList.add("active");
        else pill.classList.add("done");
    }

};



window.reviewOrder = window.openReview; // KUNCI TOMBOL



window.closeReview = function() {

    let reviewModal = document.getElementById("review-modal");

    if (reviewModal) { reviewModal.classList.add("hidden"); }

    if (window.setMobilePosStep) window.setMobilePosStep(window.mobilePosStep || 3);

};

window.closeReviewModal = window.closeReview;

window.cancelOrder = window.closeReview;



window.applyPromo = function() {

    let totalFreeValue = 0;

    document.querySelectorAll('.promo-input').forEach(input => {

        let max = Number(input.max) || 0; let val = Number(input.value) || 0;

        if (val > max) { val = max; input.value = val; }

        if (val < 0) { val = 0; input.value = 0; }

        totalFreeValue += (val * (Number(input.getAttribute('data-price')) || 0));

    });

 

    let pf = document.getElementById("pay-free");

    if (pf) { if (pf.tagName === 'INPUT') pf.value = totalFreeValue; else pf.innerText = totalFreeValue; }

    

    window.cartGrandTotal = Math.max(0, window.cartSubtotal - totalFreeValue);

    let rgt = document.getElementById("review-grandtotal");

    if(rgt) rgt.innerText = `Rp ${window.cartGrandTotal.toLocaleString('id-ID')}`;

    

    window.calculateRemaining(false);

};



window.calculateRemaining = function(isCashManual = false) {

    let elQ = document.getElementById("pay-qris"); let q = elQ ? Number(elQ.value) : 0;
    let elT = document.getElementById("pay-transfer"); let t = elT ? Number(elT.value) : 0;
    let elHP = document.getElementById("pay-hotel-piutang"); let hp = elHP ? Number(elHP.value) : 0;
    let elTP = document.getElementById("pay-tamu-piutang"); let tp = elTP ? Number(elTP.value) : 0;
    
    let pc = document.getElementById("pay-cash"); 
    let c = pc ? Number(pc.value) : 0;

    if (!isCashManual) {
        let autoCash = window.cartGrandTotal - (q + t + hp + tp);
        c = Math.max(0, autoCash);
        if (pc) pc.value = c;
    }

    const totalAccounted = c + q + t + hp + tp;

    const remaining = Math.max(0, window.cartGrandTotal - totalAccounted);

    

    let rr = document.getElementById("review-remaining");

    let rrContainer = document.getElementById("review-remaining-container");

    let rrLabel = document.getElementById("review-remaining-label");

    

    if(rr && rrContainer && rrLabel) {

        rr.innerText = `Rp ${remaining.toLocaleString('id-ID')}`;

        if (remaining > 0) {

            rrContainer.style.background = "#f8d7da"; rrContainer.style.border = "1px solid #f5c6cb";

            rrContainer.style.color = "#721c24"; rrLabel.innerText = "⚠️ Sisa Kurang Bayar:";

        } else {

            rrContainer.style.background = "#d4edda"; rrContainer.style.border = "1px solid #c3e6cb";

            rrContainer.style.color = "#155724"; rrLabel.innerText = "✅ Pembayaran Lunas:";

        }

    }

};



window.clearCart = function(force = false) { 

    if (currentCart.length === 0 && !force) return alert("Keranjang sudah kosong!");

    if (!force && !confirm("Apakah Anda yakin ingin membatalkan order (mengosongkan keranjang)?")) return;

    currentCart = []; window.renderCart();

    let pf = document.getElementById("pay-free"); 

    if(pf) { if(pf.tagName === 'INPUT') pf.value = 0; else pf.innerText = 0; }

    if (!force && !isMenuLocked && window.setMobilePosStep && window.mobilePosStep === 3) {
        window.setMobilePosStep(2);
    }

};


window.finalizeOrder = async function(shouldPrint) {
    // 1. KUNCI ANTI-SPAM: Cegah klik berulang saat transaksi sedang diproses
    if (window.isOrderFinalizing) return;
    window.isOrderFinalizing = true;

    // Nonaktifkan tombol bayar di modal agar tidak bisa ditekan berulang
    const payBtns = document.querySelectorAll("#review-modal button");
    payBtns.forEach(b => { b.disabled = true; });

    // Helper untuk melepas kunci jika ada validasi yang gagal
    const unlockOrder = () => {
        window.isOrderFinalizing = false;
        payBtns.forEach(b => { b.disabled = false; });
    };

    let pc = document.getElementById("pay-cash"); let cash = pc ? Number(pc.value) : 0;
    let elQ = document.getElementById("pay-qris"); let qris = elQ ? Number(elQ.value) : 0;
    let elT = document.getElementById("pay-transfer"); let transfer = elT ? Number(elT.value) : 0;
    let elHP = document.getElementById("pay-hotel-piutang"); let hotelPiutang = elHP ? Number(elHP.value) : 0;
    let elTP = document.getElementById("pay-tamu-piutang"); let tamuPiutang = elTP ? Number(elTP.value) : 0;
    let pf = document.getElementById("pay-free"); let free = pf ? Number(pf.value) : 0;
    
    const totalPiutang = hotelPiutang + tamuPiutang; 
    
    if ((window.cartGrandTotal - (cash + qris + transfer + totalPiutang)) > 0) { 
        unlockOrder();
        return alert("⚠️ Nominal Pembayaran masih kurang! Harap periksa kembali."); 
    }
    if ((cash + qris + transfer + totalPiutang) > window.cartGrandTotal) { 
        unlockOrder();
        return alert("⚠️ Nominal Pembayaran melebihi Total Akhir! Harap koreksi angka yang dimasukkan."); 
    }

    // --- RE-VERIFICATION CHECK (IF CASHIER IS UNKNOWN) ---
    if (!currentCashier || currentCashier.trim() === "Unknown" || currentCashier.trim() === "") {
        let enteredPin = prompt("⚠️ Sesi Kasir Terputus!\nSistem lupa siapa Anda! Harap masukkan PIN Kasir Anda kembali untuk menyimpan order ini:");
        
        if (enteredPin) {
            const hashedPin = await hashString(enteredPin);
            let staffList = await new Promise(res => db.transaction(["staff"], "readonly").objectStore("staff").getAll().onsuccess = e => res(e.target.result));
            let staffMatch = staffList.find(s => s.pin === hashedPin);

            if (staffMatch) {
                currentCashier = staffMatch.name;
                currentPin = hashedPin;
                alert("Verifikasi Berhasil! Kasir: " + currentCashier);
            } else {
                unlockOrder();
                alert("❌ Gagal: PIN Salah atau tidak terdaftar!");
                return;
            }
        } else {
            unlockOrder();
            return;
        }
    }
    // -----------------------------------------------------

    const targetOrderId = "ORD-" + Date.now();

    let payMethod = ""; let activeMethods = [];
    if (cash > 0) activeMethods.push("Cash");
    if (qris > 0) activeMethods.push("QRIS");
    if (transfer > 0) activeMethods.push("Transfer");
    if (hotelPiutang > 0) activeMethods.push("Piutang Hotel");
    if (tamuPiutang > 0) activeMethods.push("Piutang Tamu");
    if (free > 0) activeMethods.push("Gratis");

    if (activeMethods.length === 1) payMethod = activeMethods[0];
    else if (activeMethods.length === 0) payMethod = "Unpaid";
    else payMethod = activeMethods.join(" + ");

    let redeemedList = []; let redeemedLoyaltyCoins = 0;
    let claimedMap = {}; let claimedPromoMap = {};
    
    document.querySelectorAll('.promo-input').forEach(input => {
        let val = Number(input.value) || 0;
        if (val > 0) {
            let src = input.getAttribute('data-type');
            let item = input.getAttribute('data-item');
            redeemedList.push({ source: src, item: item, qty: val, price: Number(input.getAttribute('data-price')) });
            
            if (src === 'loyalty' || src === 'staff_coin') redeemedLoyaltyCoins += val;
            if (src === 'stored') claimedMap[item] = (claimedMap[item] || 0) + val;
            if (src === 'buy_x_get_1') claimedPromoMap[item] = (claimedPromoMap[item] || 0) + val;
        }
    });

    // POTONG SALDO LOKAL STAFF SECARA INSTAN
    let staffCoinsUsedLocal = redeemedList.filter(r => r.source === 'staff_coin').reduce((sum, r) => sum + r.qty, 0);
    if (staffCoinsUsedLocal > 0 && activeCustomerProfile && activeCustomerProfile.isStaffProfile) {
        let txStaff = db.transaction(["staff"], "readwrite");
        txStaff.objectStore("staff").getAll().onsuccess = (e) => {
            let allStaff = e.target.result;
            let targetStaff = allStaff.find(s => s.name === activeCustomerProfile.name);
            if (targetStaff) {
                targetStaff.freeCoins = Math.max(0, (targetStaff.freeCoins || 0) - staffCoinsUsedLocal);
                txStaff.objectStore("staff").put(targetStaff);
            }
        };
    }

    let cp = document.getElementById("cust-phone"); let custPhone = cp ? cp.value.trim() : "-"; if(!custPhone) custPhone = "-";
    let cn = document.getElementById("cust-name"); let custName = cn ? cn.value.trim() : "Walk-in"; if(!custName) custName = "Walk-in";
    let newPoints = 0; let newFree = 0;

    let cartCoins = currentCart.filter(i => String(i.category).toLowerCase().includes('coin') || String(i.name).toLowerCase().includes('koin')).reduce((sum, i) => sum + Number(i.qty), 0);
    let paidCoins = Math.max(0, cartCoins - redeemedLoyaltyCoins);

    const settings = await window.getDynamicSettings();
    let kesetPerBatch = Number(settings["Keset_Per_Batch"]) || 5; 
    let bantalPerBatch = Number(settings["Sarung_Bantal_Per_Batch"]) || 10;
    let kgPerCuci = Number(settings["Kilo_Per_Koin_Cuci"]) || 5;
    let kgPerKering = Number(settings["Kilo_Per_Koin_Kering"]) || 5;

    let regularWeight = 0; let kesetQty = 0; let bantalQty = 0; let otherCoins = 0; let koinSoldQty = 0;
    currentCart.forEach(item => {
        let name = String(item.name).toUpperCase();
        let iQty = Number(item.qty) || 0;
        if (name.includes("KOIN")) { koinSoldQty += iQty; } 
        else if (name.includes("KESET")) { kesetQty += iQty; } 
        else if (name.includes("BANTAL")) { bantalQty += iQty; } 
        else if (item.inputMode === "DECIMAL") { regularWeight += iQty; } 
        else { let divisor = (item.hasMoq && item.moqQty > 0) ? item.moqQty : 1; let multiplier = Math.ceil(iQty / divisor); otherCoins += ((Number(item.expectedCoins) || 0) * multiplier); }
    });

    // --- CEK PENGATURAN COIN ASSUMPTION ---
    let enableCoinAssumption = String(settings["Enable_Coin_Assumption"]).toUpperCase() !== "FALSE";

    let assumedWashingCoins = 0;
    if (enableCoinAssumption) {
        assumedWashingCoins = (regularWeight > 0 ? (Math.ceil(regularWeight / kgPerCuci) + Math.ceil(regularWeight / kgPerKering)) : 0) + (kesetQty > 0 ? Math.ceil(kesetQty / kesetPerBatch) * 3 : 0) + (bantalQty > 0 ? Math.ceil(bantalQty / bantalPerBatch) * 2 : 0) + otherCoins;
    }
    
    let expectedCoinsTotal = assumedWashingCoins + koinSoldQty;

    let currentOutlet = localStorage.getItem("selectedOutlet") || window.currentOutlet || "Pusat";
    // VALIDASI KUNCI 2: Cegah transaksi jika koin di laci tidak cukup
    let availableCoinsInDrawer = window.laciStocks ? (window.laciStocks[currentOutlet] || 0) : 0;
    if (expectedCoinsTotal > availableCoinsInDrawer) {
        unlockOrder();
        return alert(`⚠️ TRANSAKSI GAGAL: Koin di Laci Tidak Cukup!\n\nKebutuhan koin untuk order ini: ${expectedCoinsTotal} koin.\nSisa koin di Laci: ${availableCoinsInDrawer} koin.\n\nSilakan lakukan "Daur Ulang" (Tarik koin dari mesin) di menu atas terlebih dahulu.`);
    }

    // SEMUA VALIDASI LOLOS -> TUTUP MODAL SEKARANG
    let mod = document.getElementById("review-modal"); 
    if (mod) mod.classList.add("hidden");

    let newEarnedRewards = [];
    let promoRules = {};
    let stampRules = {};
    for (let key in settings) {
        let upperKey = String(key).toUpperCase();
        if (upperKey.includes("PROMO")) {
            let valStr = String(settings[key] || "");
            if (valStr.includes(":")) {
                valStr.split(",").forEach(p => {
                    let parts = p.split(":");
                    if (parts.length === 2) {
                        let itemName = parts[0].trim().toUpperCase();
                        let reqQty = Number(parts[1].trim());
                        if (itemName && !isNaN(reqQty)) promoRules[itemName] = reqQty;
                    } else if (parts.length === 4) {
                        let minQty = Number(parts[1].trim());
                        let target = Number(parts[2].trim());
                        let rewardQty = Number(parts[3].trim());
                        let cleanKey = parts[0].trim().toUpperCase().replace(/\s+/g, '');
                        if (cleanKey && !isNaN(target)) stampRules[cleanKey] = { target, minQty, rewardQty, originalName: parts[0].trim() };
                    }
                });
            }
        }
    }

    // FIX: Blokir profil STF- agar tidak masuk ke database member reguler
    if (custPhone !== "-" && !custPhone.toUpperCase().startsWith("STF")) {
        if (!activeCustomerProfile) activeCustomerProfile = { phone: custPhone, name: custName, points: 0, freeCoins: 0, spent: 0, storedRewards: {} };
        activeCustomerProfile.spent += window.cartGrandTotal;
        
        let initialPoints = Number(activeCustomerProfile.points) || 0; let initialFree = Number(activeCustomerProfile.freeCoins) || 0;
        let tLoyalty = Number(window.loyaltyTarget) || 10;
        let totalPoints = initialPoints + paidCoins; let newlyEarnedFree = Math.floor(totalPoints / tLoyalty);
        let remainingPoints = totalPoints % tLoyalty; 
        
        activeCustomerProfile.points = remainingPoints;
        activeCustomerProfile.freeCoins = Math.max(0, (initialFree + newlyEarnedFree) - redeemedLoyaltyCoins);

        let storedObj = {};
        if (activeCustomerProfile.storedRewards) {
            try { storedObj = typeof activeCustomerProfile.storedRewards === 'string' ? JSON.parse(activeCustomerProfile.storedRewards) : activeCustomerProfile.storedRewards; } 
            catch(e) { storedObj = {}; }
        }
        activeCustomerProfile.storedRewards = storedObj;

        let cartAgg = {};
        currentCart.forEach(item => { 
            let nameKey = String(item.name).trim();
            cartAgg[nameKey] = (cartAgg[nameKey] || 0) + Number(item.qty); 
        });

        // 1. PROSES MATEMATIKA BUY X GET 1
        for (let itemName in cartAgg) {
            let ruleKey = itemName.toUpperCase();
            let ruleQty = 0;
            for (let pk in promoRules) {
                if (ruleKey.includes(pk) || pk.includes(ruleKey)) { ruleQty = promoRules[pk]; break; }
            }

            if (ruleQty > 0) {
                let cartQty = cartAgg[itemName];
                let claimedQty = claimedPromoMap[itemName] || 0;
                let paidQty = Math.max(0, cartQty - claimedQty);

                let initialProg = Number(activeCustomerProfile.storedRewards["_prog_" + itemName]) || 0;
                let initialFItem = Number(activeCustomerProfile.storedRewards[itemName]) || 0;

                let totalProg = initialProg + paidQty;
                let newlyEarnedFItem = Math.floor(totalProg / ruleQty);
                let remainingProg = Number((totalProg % ruleQty).toFixed(2)); 

                let finalFItem = Math.max(0, (initialFItem + newlyEarnedFItem) - claimedQty);

                if (finalFItem > 0) activeCustomerProfile.storedRewards[itemName] = finalFItem;
                else delete activeCustomerProfile.storedRewards[itemName];

                if (remainingProg > 0) activeCustomerProfile.storedRewards["_prog_" + itemName] = remainingProg;
                else delete activeCustomerProfile.storedRewards["_prog_" + itemName];
                
                if (newlyEarnedFItem > 0) newEarnedRewards.push({ item: itemName, qty: newlyEarnedFItem, code: "BUY_X_GET_1" });
                delete claimedMap[itemName];
            }
        }

        // 1.5 PROSES STAMP PROMO
        for (let ruleKey in stampRules) {
            let rule = stampRules[ruleKey];
            let matchedItemName = null;
            for (let itemName in cartAgg) {
                let cleanItem = itemName.toUpperCase().replace(/\s+/g, '');
                if (cleanItem.includes(ruleKey) || ruleKey.includes(cleanItem)) { matchedItemName = itemName; break; }
            }
            if (matchedItemName) {
                let claimedQty = claimedMap[matchedItemName] || 0;
                let paidQty = cartAgg[matchedItemName] - claimedQty;
                
                if (claimedQty === 0 && paidQty >= rule.minQty) {
                    let stampKey = "_stamp_" + rule.originalName;
                    let currentStamps = Number(activeCustomerProfile.storedRewards[stampKey]) || 0;
                    currentStamps += 1;
                    
                    if (currentStamps >= rule.target) {
                        currentStamps -= rule.target;
                        activeCustomerProfile.storedRewards[matchedItemName] = (Number(activeCustomerProfile.storedRewards[matchedItemName]) || 0) + rule.rewardQty;
                        newEarnedRewards.push({ item: matchedItemName, qty: rule.rewardQty, code: "STAMP_REWARD" });
                    }
                    
                    if (currentStamps > 0) activeCustomerProfile.storedRewards[stampKey] = currentStamps;
                    else delete activeCustomerProfile.storedRewards[stampKey];
                }
            }
        }

        // 2. POTONG HADIAH REGULER
        for (let itemName in claimedMap) {
            let qty = claimedMap[itemName];
            if (activeCustomerProfile.storedRewards[itemName]) {
                activeCustomerProfile.storedRewards[itemName] -= qty;
                if (activeCustomerProfile.storedRewards[itemName] <= 0) delete activeCustomerProfile.storedRewards[itemName];
            }
        }

        let pendingPromoCode = antreans[currentAntreanIndex].pendingPromoCode;
        if (pendingPromoCode) {
            let promo = window.globalPromos.find(p => p.code === pendingPromoCode);
            if (promo) {
                newEarnedRewards.push({ item: promo.rewardItem, qty: promo.rewardQty, code: promo.code, isUndian: true });
                activeCustomerProfile.storedRewards[promo.rewardItem] = (Number(activeCustomerProfile.storedRewards[promo.rewardItem]) || 0) + promo.rewardQty;
                let d = new Date(); let todayStr = d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,'0') + "-" + String(d.getDate()).padStart(2,'0');
                activeCustomerProfile.lastClaimDate = todayStr; 
                db.transaction(["promo_claims"], "readwrite").objectStore("promo_claims").add({ claimId: "CLM-" + Date.now(), timestamp: todayStr + "T" + d.toLocaleTimeString('en-GB'), phone: activeCustomerProfile.phone, code: pendingPromoCode, rewardItem: promo.rewardItem, rewardQty: promo.rewardQty, cashier: currentCashier || "Unknown", shiftId: currentShiftId, orderId: targetOrderId, outlet: currentOutlet, syncStatus: "Pending" });
            }
        }
        antreans[currentAntreanIndex].pendingPromoCode = null;
        newPoints = remainingPoints; newFree = activeCustomerProfile.freeCoins; 
        window.saveMemberToDB(activeCustomerProfile);
    }

    let isLaundry = currentCart.some(i => String(i.workflow).toUpperCase() === "TICKET");
    let finalStatus = isLaundry ? "Processing" : (totalPiutang > 0 ? "Pending Debt" : "Completed");
    
    let spDropdown = document.getElementById("salesperson-select");
    let selectedSalesperson = spDropdown ? spDropdown.value : "-";

    const orderPayload = {
        orderId: targetOrderId, timestamp: new Date().toISOString(), cashier: currentCashier, shiftId: currentShiftId,
        salesperson: selectedSalesperson,
        customerName: custName, customerPhone: custPhone, orderStatus: finalStatus, items: currentCart, subtotal: window.cartSubtotal, discounts: free, grandTotal: window.cartGrandTotal,
        paymentMethod: payMethod, cashAmount: cash, qrisAmount: qris, transferAmount: transfer, hotelPiutangAmount: hotelPiutang, tamuPiutangAmount: tamuPiutang, freeAmount: free, remainingDue: 0,
        coinsEarned: paidCoins, redeemedPromos: redeemedList, newEarnedRewards: newEarnedRewards, expectedCoins: expectedCoinsTotal, washingCoins: assumedWashingCoins, instantCoins: koinSoldQty, actualCoins: isLaundry ? "" : expectedCoinsTotal,
        pendingCoinDelta: expectedCoinsTotal,
        finalStoredRewards: activeCustomerProfile ? JSON.stringify(activeCustomerProfile.storedRewards) : null,
        outlet: currentOutlet, syncStatus: "Pending" 
    };

    let tx = db.transaction(["orders"], "readwrite");
    tx.objectStore("orders").add(orderPayload);
    tx.onerror = tx.onabort = () => {
        unlockOrder();
        alert("⚠️ Gagal menyimpan order ke memori lokal. Silakan coba lagi.");
    };
    
    tx.oncomplete = async () => {
        if (expectedCoinsTotal > 0) {
            if (!window.laciStocks) window.laciStocks = {};
            if (!window.coinsInMachines) window.coinsInMachines = {};
            
            window.laciStocks[currentOutlet] = Math.max(0, (window.laciStocks[currentOutlet] || 0) - expectedCoinsTotal);
            window.coinsInMachines[currentOutlet] = (window.coinsInMachines[currentOutlet] || 0) + expectedCoinsTotal;
            
            let btnKoin = document.getElementById("btn-koin-top");
            if (btnKoin) btnKoin.innerHTML = `🪙 Laci: ${window.laciStocks[currentOutlet]} | Mesin: ${window.coinsInMachines[currentOutlet]}`;
            
            if (window.globalMenuData) {
                let koinItem = window.globalMenuData.find(m => String(m.name).toUpperCase().includes("KOIN_FISIK") || String(m.name).toUpperCase().includes("KOIN FISIK"));
                if (koinItem) { koinItem.currentStock = window.laciStocks[currentOutlet]; }
                if (typeof renderProductGrid === "function") renderProductGrid();
            }
        }

        if (finalStatus === "Processing" || hotelPiutang > 0 || tamuPiutang > 0) {
            activeLaundryTickets.push(orderPayload);
            let tc = document.getElementById("ticket-count"); if(tc) tc.innerText = activeLaundryTickets.filter(t => t.orderStatus === "Processing" || t.orderStatus === "Ready for Pickup").length;
            let pc = document.getElementById("piutang-count"); if(pc) pc.innerText = activeLaundryTickets.filter(t => t.hotelPiutangAmount > 0 || t.tamuPiutangAmount > 0).length;
        }
        
        if (shouldPrint) {
            if (typeof window.buildEscPosReceipt === "function" && (btDevice || btCharacteristic)) {
                try {
                    await window.buildEscPosReceipt(orderPayload.orderId, orderPayload, (cash + qris + transfer + totalPiutang), 0, payMethod, newPoints, newFree);
                    alert("✅ Order berhasil direkam & dicetak!");
                } catch (e) { alert("⚠️ Printer tidak merespons, namun order BERHASIL direkam."); }
            } else { alert("⚠️ Printer Bluetooth belum terhubung! Order berhasil direkam."); }
        } else { alert("✅ Order berhasil direkam!"); }

        window.clearCart(true);
        let mod = document.getElementById("review-modal"); if(mod) mod.classList.add("hidden");
        window.renderActiveTickets(); window.renderPiutangTickets(); window.switchWorkspace('new'); window.lockMenu();
        setTimeout(() => window.runBackgroundSync(false), 1500);

        // Buka kembali gembok setelah seluruh proses selesai
        window.isOrderFinalizing = false;
        payBtns.forEach(b => { b.disabled = false; });
    };
};



window.saveMemberToDB = function(profile) {
    if(!profile.phone || profile.phone === "-" || String(profile.phone).toUpperCase().startsWith("STF")) return;
    
    profile.localUpdateTime = Date.now();
    window.markLocalDirty();

    const idx = (window.membersCache || []).findIndex(m => m.phone === profile.phone);
    if (idx !== -1) window.membersCache[idx] = { ...profile };
    else {
        if (!window.membersCache) window.membersCache = [];
        window.membersCache.push({ ...profile });
    }
    window.cachedMembers = window.membersCache;
    
    const tx = db.transaction(["members", "unsynced_members"], "readwrite");
    tx.objectStore("members").put(profile);
    tx.objectStore("unsynced_members").put(profile);
};



// ==========================================

// 6. TIKET AKTIF & CUCIAN BERJALAN

// ==========================================

window.renderActiveTickets = function() {
    const grid = document.getElementById("ticket-grid-container");
    if (!grid) return;
    const currentOutlet = String(window.getActiveOutlet()).trim();
    const tickets = activeLaundryTickets.filter(t =>
        (t.orderStatus === "Processing" || t.orderStatus === "Ready for Pickup") &&
        String(t.outlet || "Pusat").trim() === currentOutlet
    );

    const tc = document.getElementById("ticket-count");
    if (tc) tc.innerText = tickets.length;

    const sig = currentOutlet + "|" + tickets.map(t => `${t.orderId}:${t.orderStatus}:${t.customerName}`).join(",");
    if (window._lastActiveTicketsSig === sig && grid.childNodes.length > 0) return;
    window._lastActiveTicketsSig = sig;

    if (tickets.length === 0) {
        grid.innerHTML = "<p>Tidak ada cucian aktif.</p>";
        return;
    }

    const html = tickets.map(ticket => {
        const isReady = ticket.orderStatus === "Ready for Pickup";
        const receiptText = ticket.readableReceipt || (ticket.items ? ticket.items.map(i => `${i.qty % 1 !== 0 ? i.qty.toFixed(2) : i.qty}x ${i.name}`).join('\n') : "");
        const expectedWashing = ticket.washingCoins || 0;
        const buttonsHtml = !isReady
            ? `<button class="ticket-btn" style="background:#f39c12;" onclick="window.markTicketReady('${ticket.orderId}', ${expectedWashing})">Tandai Selesai Cuci</button>`
            : `<button class="ticket-btn" style="background:#2ecc71;" onclick="window.openSettlement('${ticket.orderId}', 0)">Ambil & Selesai</button>`;
        return `<div class="ticket-card ${isReady ? 'ready' : ''}"><div class="ticket-header"><span>${ticket.customerName}</span> <span style="font-size:11px;">${ticket.orderId}</span></div><div style="font-size:13px; margin-bottom:10px; white-space:pre-wrap;">${receiptText}</div>${buttonsHtml}</div>`;
    });
    grid.innerHTML = html.join("");
};

window.renderPiutangTickets = function() {
    const grid = document.getElementById("piutang-grid-container");
    if (!grid) return;
    const currentOutlet = String(window.getActiveOutlet()).trim();
    const tickets = activeLaundryTickets.filter(t =>
        (t.hotelPiutangAmount > 0 || t.tamuPiutangAmount > 0) &&
        String(t.outlet || "Pusat").trim() === currentOutlet
    );

    const pc = document.getElementById("piutang-count");
    if (pc) pc.innerText = tickets.length;

    const sig = currentOutlet + "|" + tickets.map(t => `${t.orderId}:${t.hotelPiutangAmount || 0}:${t.tamuPiutangAmount || 0}:${t.customerName}`).join(",");
    if (window._lastPiutangTicketsSig === sig && grid.childNodes.length > 0) return;
    window._lastPiutangTicketsSig = sig;

    if (tickets.length === 0) {
        grid.innerHTML = "<p>Tidak ada tagihan piutang aktif.</p>";
        return;
    }

    const html = tickets.map(ticket => {
        const remaining = (ticket.hotelPiutangAmount || 0) + (ticket.tamuPiutangAmount || 0);
        return `<div class="ticket-card"><div class="ticket-header"><span>${ticket.customerName}</span> <span style="font-size:11px;">${ticket.orderId}</span></div><div style="font-size:16px; font-weight:bold; margin-top:5px; color:#c0392b;">Sisa: Rp ${remaining.toLocaleString('id-ID')}</div><button class="ticket-btn" style="background:#e74c3c;" onclick="window.openPiutangPayment('${ticket.orderId}', ${remaining})">Bayar Piutang</button></div>`;
    });
    grid.innerHTML = html.join("");
};


window.markTicketReady = function(orderId, expectedWashing) {

    window.activeDoneOrderId = orderId;

    let elExpected = document.getElementById("done-expected-coins"); if (elExpected) elExpected.innerText = expectedWashing; // Tampilkan khusus koin cuci

    let elActual = document.getElementById("done-actual-coins"); if (elActual) elActual.value = expectedWashing; 

    let modal = document.getElementById("ticket-done-modal"); if (modal) modal.classList.remove("hidden");

};



window.submitTicketDone = function() {
    let actualWashingInput = Number(document.getElementById("done-actual-coins").value) || 0;
    let expectedWashing = Number(document.getElementById("done-expected-coins").innerText) || 0;
    if (actualWashingInput < 0) return alert("Jumlah koin tidak valid.");

    let ticket = activeLaundryTickets.find(t => t.orderId === window.activeDoneOrderId);
    if (ticket) {
        let instantC = Number(ticket.instantCoins) || 0;
        let prevCharged = Number(ticket.expectedCoins) || 0;
        let newActual = actualWashingInput + instantC;
        let coinDelta = newActual - prevCharged;
        let ticketOutlet = ticket.outlet || window.getActiveOutlet();

        if (coinDelta > 0) {
            let availLaci = window.laciStocks ? (window.laciStocks[ticketOutlet] || 0) : 0;
            if (coinDelta > availLaci) {
                return alert(`⚠️ Koin di Laci tidak cukup untuk tambahan ${coinDelta} koin! (Sisa Laci: ${availLaci}). Lakukan Daur Ulang terlebih dahulu.`);
            }
        }

        ticket.orderStatus = "Ready for Pickup";
        ticket.actualCoins = newActual;
        if (actualWashingInput !== expectedWashing) { ticket.coinDiscrepancy = true; }
        ticket.syncStatus = "Pending";
        ticket.pendingCoinDelta = (Number(ticket.pendingCoinDelta) || 0) + coinDelta;

        // Optimistic update Laci & Mesin agar angka top bar langsung sinkron
        if (coinDelta !== 0) {
            if (!window.laciStocks) window.laciStocks = {};
            if (!window.coinsInMachines) window.coinsInMachines = {};
            window.laciStocks[ticketOutlet] = Math.max(0, (window.laciStocks[ticketOutlet] || 0) - coinDelta);
            window.coinsInMachines[ticketOutlet] = Math.max(0, (window.coinsInMachines[ticketOutlet] || 0) + coinDelta);
            let btnKoin = document.getElementById("btn-koin-top");
            if (btnKoin && ticketOutlet === window.getActiveOutlet()) {
                btnKoin.innerHTML = `🪙 Laci: ${window.laciStocks[ticketOutlet]} | Mesin: ${window.coinsInMachines[ticketOutlet]}`;
            }
        }

        // MERGE DATA LOCALLY INSTEAD OF OVERWRITING
        let tx = db.transaction(["orders"], "readwrite");
        tx.objectStore("orders").get(ticket.orderId).onsuccess = (e) => {
            let localTicket = e.target.result;
            if (localTicket) {
                localTicket.orderStatus = ticket.orderStatus;
                localTicket.actualCoins = ticket.actualCoins;
                localTicket.pendingCoinDelta = (Number(localTicket.pendingCoinDelta) || 0) + coinDelta;
                localTicket.syncStatus = "Pending";
                tx.objectStore("orders").put(localTicket);
            } else {
                tx.objectStore("orders").put(ticket);
            }
        };

        window.renderActiveTickets(); window.runBackgroundSync();
    }
    document.getElementById("ticket-done-modal").classList.add("hidden");
};



window.openSettlement = function(orderId, remainingDue) {
    activeSettlementTicket = activeLaundryTickets.find(t => t.orderId === orderId);
    
    if (remainingDue <= 0) {
        if(confirm("Cucian ini sudah LUNAS. Tandai sudah diambil pelanggan?")) {
            activeSettlementTicket.orderStatus = "Completed"; 
            activeSettlementTicket.syncStatus = "Pending";
            
            // --> MERGE LOCAL DATA FIX FOR FAST-PATH <--
            let tx = db.transaction(["orders"], "readwrite");
            tx.objectStore("orders").get(activeSettlementTicket.orderId).onsuccess = (e) => {
                let localTicket = e.target.result;
                if (localTicket) {
                    localTicket.orderStatus = "Completed";
                    localTicket.syncStatus = "Pending";
                    tx.objectStore("orders").put(localTicket);
                } else {
                    tx.objectStore("orders").put(activeSettlementTicket);
                }
            };

            let hasDebt = (Number(activeSettlementTicket.hotelPiutangAmount) || 0) > 0 || (Number(activeSettlementTicket.tamuPiutangAmount) || 0) > 0;
            if (!hasDebt) {
                activeLaundryTickets = activeLaundryTickets.filter(t => t.orderId !== activeSettlementTicket.orderId);
            }
            window.renderActiveTickets(); 
            window.renderPiutangTickets();
            window.runBackgroundSync();
            activeSettlementTicket = null;
        }
        return;
    }

    let elAmt = document.getElementById("settle-amount"); if(elAmt) elAmt.innerText = `Rp ${remainingDue.toLocaleString('id-ID')}`;
    let elCash = document.getElementById("settle-cash"); if(elCash) elCash.value = remainingDue;
    let elQris = document.getElementById("settle-qris"); if(elQris) elQris.value = 0;
    document.getElementById("settlement-modal").classList.remove("hidden");
};

window.confirmSettlement = function() {
    if (!activeSettlementTicket) return;
    const c = Number(document.getElementById("settle-cash").value) || 0; 
    const q = Number(document.getElementById("settle-qris").value) || 0; 
    
    activeSettlementTicket.cashAmount += c; 
    activeSettlementTicket.qrisAmount += q; 
    activeSettlementTicket.orderStatus = "Completed"; 
    activeSettlementTicket.syncStatus = "Pending";
    
    // MERGE DATA LOCALLY
    let tx = db.transaction(["orders"], "readwrite");
    tx.objectStore("orders").get(activeSettlementTicket.orderId).onsuccess = (e) => {
        let localTicket = e.target.result;
        if (localTicket) {
            localTicket.cashAmount = activeSettlementTicket.cashAmount;
            localTicket.qrisAmount = activeSettlementTicket.qrisAmount;
            localTicket.orderStatus = "Completed";
            localTicket.syncStatus = "Pending";
            tx.objectStore("orders").put(localTicket);
        } else {
            tx.objectStore("orders").put(activeSettlementTicket);
        }
    };

    activeLaundryTickets = activeLaundryTickets.filter(t => t.orderId !== activeSettlementTicket.orderId);
    document.getElementById("settlement-modal").classList.add("hidden"); 
    window.renderActiveTickets(); window.runBackgroundSync();
};



window.openPiutangPayment = function(orderId, remainingDue) {

    activeSettlementTicket = activeLaundryTickets.find(t => t.orderId === orderId);

    document.getElementById("piutang-settle-amount").innerText = `Rp ${remainingDue.toLocaleString('id-ID')}`;

    document.getElementById("piutang-settle-cash").value = remainingDue;

    document.getElementById("piutang-settle-qris").value = 0;

    let elPtTf = document.getElementById("piutang-settle-transfer"); if (elPtTf) elPtTf.value = 0;

    document.getElementById("piutang-payment-modal").classList.remove("hidden");

};



window.confirmPiutangPayment = function() {
    if (!activeSettlementTicket) return;
    const c = Number(document.getElementById("piutang-settle-cash")?.value) || 0; 
    const q = Number(document.getElementById("piutang-settle-qris")?.value) || 0;
    const t = Number(document.getElementById("piutang-settle-transfer")?.value) || 0;
    const remaining = (Number(activeSettlementTicket.hotelPiutangAmount) || 0) + (Number(activeSettlementTicket.tamuPiutangAmount) || 0);

    if ((c + q + t) <= 0 || (c + q + t) !== remaining) {
        return alert(`⚠️ Nominal pelunasan harus tepat Rp ${remaining.toLocaleString('id-ID')}!`);
    }

    let paidMethods = [];
    if (c > 0) paidMethods.push("Cash");
    if (q > 0) paidMethods.push("QRIS");
    if (t > 0) paidMethods.push("Transfer");
    let oldPm = String(activeSettlementTicket.paymentMethod || "").trim();
    let newPm = oldPm ? `${oldPm} + Pelunasan ${paidMethods.join('/')}` : paidMethods.join(" + ");

    activeSettlementTicket.cashAmount = (Number(activeSettlementTicket.cashAmount) || 0) + c; 
    activeSettlementTicket.qrisAmount = (Number(activeSettlementTicket.qrisAmount) || 0) + q;
    activeSettlementTicket.transferAmount = (Number(activeSettlementTicket.transferAmount) || 0) + t;
    activeSettlementTicket.paymentMethod = newPm;
    let isStillWashing = (activeSettlementTicket.orderStatus === "Processing" || activeSettlementTicket.orderStatus === "Ready for Pickup");
    activeSettlementTicket.hotelPiutangAmount = 0;
    activeSettlementTicket.tamuPiutangAmount = 0;
    if (!isStillWashing) activeSettlementTicket.orderStatus = "Completed";
    activeSettlementTicket.piutangPaidDate = new Date().toISOString(); 
    activeSettlementTicket.syncStatus = "Pending";
    
    // MERGE DATA LOCALLY
    let tx = db.transaction(["orders"], "readwrite");
    tx.objectStore("orders").get(activeSettlementTicket.orderId).onsuccess = (e) => {
        let localTicket = e.target.result;
        if (localTicket) {
            localTicket.cashAmount = activeSettlementTicket.cashAmount;
            localTicket.qrisAmount = activeSettlementTicket.qrisAmount;
            localTicket.transferAmount = activeSettlementTicket.transferAmount;
            localTicket.paymentMethod = newPm;
            localTicket.hotelPiutangAmount = 0;
            localTicket.tamuPiutangAmount = 0;
            if (!isStillWashing) localTicket.orderStatus = "Completed";
            localTicket.piutangPaidDate = activeSettlementTicket.piutangPaidDate;
            localTicket.syncStatus = "Pending";
            tx.objectStore("orders").put(localTicket);
        } else {
            tx.objectStore("orders").put(activeSettlementTicket);
        }
    };
    
    if (!isStillWashing) {
        activeLaundryTickets = activeLaundryTickets.filter(t => t.orderId !== activeSettlementTicket.orderId);
    }
    document.getElementById("piutang-payment-modal").classList.add("hidden"); 
    window.renderPiutangTickets(); window.runBackgroundSync();
};



// ==========================================

// 7. OPERASIONAL PENGELUARAN LACI

// ==========================================

window.openExpenseModal = function() { 

    document.getElementById("expense-modal").classList.remove("hidden"); 

    const list = document.getElementById("expense-category-list");

    if(list && window.expenseCategories) { 

        list.innerHTML = ""; 

        window.expenseCategories.forEach(cat => { 

            const opt = document.createElement("option"); opt.value = cat; list.appendChild(opt); 

        }); 

    } 

};



window.saveExpense = function() { 

    const amount = Number(document.getElementById("exp-amount").value); 

    const category = document.getElementById("exp-category").value.trim();

    if (amount <= 0 || !category) return alert("Harap masukkan jumlah dan kategori yang benar."); 

    db.transaction(["expense_categories"], "readwrite").objectStore("expense_categories").put({ name: category });

    

    const payload = { expenseId: "EXP-" + Date.now(), timestamp: new Date().toISOString(), cashier: currentCashier, shiftId: currentShiftId, category: category, description: document.getElementById("exp-desc").value || "-", amount: amount, status: "Active", outlet: window.getActiveOutlet(), syncStatus: "Pending" }; 

    db.transaction(["expenses"], "readwrite").objectStore("expenses").add(payload); 

    document.getElementById("expense-modal").classList.add("hidden"); 

    document.getElementById("exp-amount").value = ""; document.getElementById("exp-category").value = ""; document.getElementById("exp-desc").value = ""; 

    alert("Pengeluaran Berhasil Dicatat!"); window.runBackgroundSync(); 

};



// ==========================================

// 8. MODUL RINGKASAN HISTORI & VOID TRANSAKSI

// ==========================================

window.openHistoryModal = async function() {
    document.getElementById("history-modal").classList.remove("hidden");
    const container = document.getElementById("history-container"); 
    
    // Show loading spinner immediately
    if(container) container.innerHTML = `<div style="padding:20px; text-align:center; font-weight:bold; color:#2980b9;">⏳ Menarik data kasir dari server...</div>`;
    
    // Fetch ONLY ONCE when opening the modal
    if (navigator.onLine) {
        try {
            let res = await fetch(API_URL, {
                method: 'POST',
                mode: 'cors',
                body: JSON.stringify({ action: "fetchHistory", cashier: currentCashier })
            });
            let result = await res.json();
            if (result.status === "Success") {
                window.serverHistoryCache = result.data; // Save it to cache!
            }
        } catch(err) {
            console.log("Gagal menarik riwayat server", err);
        }
    }
    
    // Render the list instantly using the cache
    window.renderHistoryList('orders');
};



window.renderHistoryList = function(type) {

    const container = document.getElementById("history-container"); if(!container) return;

    container.innerHTML = "";

    if (type === 'orders') {
        const container = document.getElementById("history-container"); if(!container) return;
        
        // INSTANT RENDER: Read directly from cache instead of fetching!
        let serverOrders = window.serverHistoryCache || [];
        
        if(serverOrders.length === 0) return container.innerHTML = `<div style="padding:20px; text-align:center;">Belum ada riwayat transaksi Anda di server.</div>`;

        container.innerHTML = serverOrders.map(o => {
            let badge = o.orderStatus === "Voided" ? `<span class="status-badge status-voided">Dibatalkan</span>` : o.orderStatus === "Void Pending" ? `<span class="status-badge status-pending">Menunggu Admin</span>` : `<span class="status-badge status-paid">${o.orderStatus}</span>`;
            let btn = (o.orderStatus !== "Voided" && o.orderStatus !== "Void Pending") ? `<button onclick="window.requestVoid('orders', '${o.orderId}')" style="background:#e74c3c; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:10px; cursor:pointer;">Batalkan</button>` : '';
            let detailBtn = `<button onclick="window.viewOrderDetails('${o.orderId}')" style="background:#f39c12; color:white; border:none; padding:4px 8px; border-radius:4px; cursor:pointer;">👁️</button>`;
            
            return `<div class="history-row"><div style="flex:1;"><strong>${o.orderId}</strong><br><small>${o.customerName}</small><br><span style="margin-top:4px; display:inline-block;">${badge}</span></div><div style="text-align:right;"><strong>Rp ${o.grandTotal.toLocaleString('id-ID')}</strong><br><div style="margin-top:4px; display:flex; gap:4px; justify-content:flex-end;">${detailBtn} ${btn}</div></div></div>`;
        }).join('');
    
    }else if (type === 'expenses') {

        db.transaction(["expenses"], "readonly").objectStore("expenses").getAll().onsuccess = (e) => {

            const shiftExpenses = e.target.result.filter(o => o.shiftId === currentShiftId).reverse();

            if(shiftExpenses.length === 0) return container.innerHTML = `<div style="padding:20px; text-align:center;">Belum ada pengeluaran di shift ini.</div>`;

            container.innerHTML = shiftExpenses.map(o => {

                let badge = o.status === 'Active' ? `<span class="status-badge status-paid">Aktif</span>` : `<span class="status-badge status-voided">${o.status}</span>`;

                let btn = (o.status === 'Active') ? `<button onclick="window.requestVoid('expenses', '${o.expenseId}')" style="background:#e74c3c; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:10px;">Batalkan</button>` : '';

                return `<div class="history-row"><div style="flex:1;"><strong>${o.category}</strong><br><small>${o.description}</small><br><span style="margin-top:4px; display:inline-block;">${badge}</span></div><div style="text-align:right;"><strong>Rp ${o.amount.toLocaleString('id-ID')}</strong><br><div style="margin-top:4px;">${btn}</div></div></div>`;

            }).join('');

        };

    } else if (type === 'aruskas') {

        Promise.all([

            new Promise(res => db.transaction(["orders"], "readonly").objectStore("orders").getAll().onsuccess = e => res(e.target.result)),

            new Promise(res => db.transaction(["expenses"], "readonly").objectStore("expenses").getAll().onsuccess = e => res(e.target.result))

        ]).then(([orders, expenses]) => {

            let shiftOrders = orders.filter(o => o.shiftId === currentShiftId && o.orderStatus !== "Voided" && o.orderStatus !== "Void Pending");

            let shiftExpenses = expenses.filter(e => e.shiftId === currentShiftId && e.status === "Active");

            let combined = [];

            shiftOrders.forEach(o => { let totalIn = (o.cashAmount || 0) + (o.qrisAmount || 0) + (o.transferAmount || 0); if (totalIn > 0) combined.push({ type: 'in', time: new Date(o.timestamp), desc: `Nota: ${o.orderId}`, amount: totalIn }); });

            shiftExpenses.forEach(e => { combined.push({ type: 'out', time: new Date(e.timestamp), desc: `Pengeluaran: ${e.category}`, amount: e.amount }); });

            

            // 1. Sort Waktu dari Awal ke Akhir untuk kalkulasi Saldo Berjalan

            combined.sort((a, b) => a.time - b.time);

            

            let totalIn = 0; let totalOut = 0; let currentBalance = 0;

            combined.forEach(log => {

                if (log.type === 'in') { currentBalance += log.amount; totalIn += log.amount; }

                else { currentBalance -= log.amount; totalOut += log.amount; }

                log.balance = currentBalance;

            });

            

            // 2. Putar urutan (Reverse) agar transaksi terbaru tampil di atas

            combined.reverse();

            

            // 3. Render Panel Net Debit & Net Credit

            let summaryHtml = `

            <div style="display:flex; justify-content:space-between; margin-bottom:15px; padding:12px; background:#e8f4f8; border-radius:8px; border:1px solid #bce8f1; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">

                <div style="text-align:center; flex:1;"><span style="font-size:11px; color:#7f8c8d; text-transform:uppercase;">Net Debit (Masuk)</span><br><strong style="color:#27ae60; font-size:15px;">Rp ${totalIn.toLocaleString('id-ID')}</strong></div>

                <div style="text-align:center; flex:1; border-left:1px solid #bdc3c7; border-right:1px solid #bdc3c7;"><span style="font-size:11px; color:#7f8c8d; text-transform:uppercase;">Net Credit (Keluar)</span><br><strong style="color:#e74c3c; font-size:15px;">Rp ${totalOut.toLocaleString('id-ID')}</strong></div>

                <div style="text-align:center; flex:1;"><span style="font-size:11px; color:#7f8c8d; text-transform:uppercase;">Saldo Saat Ini</span><br><strong style="color:#2980b9; font-size:15px;">Rp ${(totalIn - totalOut).toLocaleString('id-ID')}</strong></div>

            </div>`;



            if(combined.length === 0) {

                container.innerHTML = summaryHtml + `<div style="padding:20px; text-align:center;">Belum ada arus kas tunai di shift ini.</div>`;

                return;

            }



            let listHtml = "";

            combined.forEach(log => {

                let color = log.type === 'in' ? '#27ae60' : '#e74c3c'; let sign = log.type === 'in' ? '+' : '-';

                listHtml += `<div class="history-row" style="align-items:flex-start;">

                    <div style="flex:1;"><strong>${log.desc}</strong><br><small style="color:#7f8c8d;">${formatTimeOnlyWIB(log.time.toISOString())}</small></div>

                    <div style="text-align:right;">

                        <div style="font-weight:bold; font-size:15px; color:${color}; margin-bottom:4px;">${sign}Rp ${log.amount.toLocaleString('id-ID')}</div>

                        <div style="font-size:11px; color:#34495e; background:#ecf0f1; padding:3px 6px; border-radius:4px; display:inline-block; font-weight:bold;">Saldo: Rp ${log.balance.toLocaleString('id-ID')}</div>

                    </div>

                </div>`;

            });

            

            container.innerHTML = summaryHtml + listHtml;

        });

    } else if (type === 'shifts') {

        const renderShiftsHTML = (shiftsData) => {

            const filtered = shiftsData.filter(s => s.cashier === currentCashier).slice(0, 6);

            if(filtered.length === 0) return container.innerHTML = `<div style="padding:20px; text-align:center;">Belum ada histori shift Anda di sistem.</div>`;

            filtered.forEach(s => {

                let detailBtn = `<button onclick="window.viewShiftDetails('${s.shiftId}')" style="background:#f39c12; color:white; border:none; padding:6px 10px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px;">👁️ Detail</button>`;
                let printBtn = `<button onclick="window.printShiftReportFromHistory('${s.shiftId}')" style="background:#3498db; color:white; border:none; padding:6px 10px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px;">🖨️ Cetak</button>`;
                let itemsStr = "Tidak ada item"; if (s.foodSummary && Object.keys(s.foodSummary).length > 0) itemsStr = Object.entries(s.foodSummary).map(([k,v]) => `${v}x ${k}`).join(', ');
                let outletStr = s.outlet ? ` (${s.outlet})` : "";
                
                // BARU: Buat string Koin
                let coinsStr = `<span style="color:#e67e22; font-weight:bold; font-size:11px; margin-top:4px; display:block;">🪙 Koin Laci: ${s.initialCoins || 0} → ${s.endCoins || 0}</span>`;
                
                container.innerHTML += `<div class="history-row" style="align-items:flex-start; display:flex; gap:10px;"><div style="flex:2;"><strong>Shift: ${s.shiftId}${outletStr}</strong><br><small style="color:#7f8c8d;">Keluar: ${formatWIB(s.logoutTime)}</small>${coinsStr}<small style="color:#2980b9; display:block; margin-top:4px; line-height:1.4;">📦 <strong>Item:</strong> ${itemsStr}</small></div><div style="flex:1; text-align:right;"><strong style="color:#27ae60; display:block; margin-bottom:6px; font-size:14px;">Rp ${(s.totalOmset || 0).toLocaleString('id-ID')}</strong><div style="display:flex; justify-content:flex-end; gap:5px;">${detailBtn} ${printBtn}</div></div></div>`;
                
            });

        };

        db.transaction(["local_shift_history"], "readonly").objectStore("local_shift_history").getAll().onsuccess = (e) => {
            let localShifts = e.target.result.reverse();
            let onlineShifts = window.globalRecentShifts || [];
            
            // FIX: Gabungkan data lokal & cloud. Laporan yang baru ditutup akan selalu muncul!
            let merged = [...localShifts];
            onlineShifts.forEach(os => {
                if (!merged.find(m => m.shiftId === os.shiftId)) merged.push(os);
            });
            
            renderShiftsHTML(merged);
        };

    }

};



window.viewOrderDetails = function(orderId) {
    db.transaction(["orders"], "readonly").objectStore("orders").get(orderId).onsuccess = (e) => {
        let order = e.target.result; 
        
        // If not in local memory, grab it from the server cache we just downloaded
        if (!order && window.serverHistoryCache) {
            order = window.serverHistoryCache.find(o => o.orderId === orderId);
        }
        
        if(!order) return alert("Order tidak ditemukan.");
        
        let itemsHtml = ""; 
        
        // If it's a local order, format the items array
        if (order.items && order.items.length > 0) {
            order.items.forEach(item => {
                let lineTotal = item.qty * (item.originalPrice || item.price);
                itemsHtml += `<div style="display:flex; justify-content:space-between; margin-top:8px;"><div style="font-weight:bold;">${item.qty}x ${item.name}</div><div style="font-weight:bold;">Rp ${lineTotal.toLocaleString('id-ID')}</div></div>`;
            });
        } 
        // If it's a server order, just print the readable text receipt
        else if (order.readableReceipt) {
            itemsHtml = `<pre style="font-family:inherit; margin:0; white-space:pre-wrap; font-size:14px; color:#2c3e50;">${order.readableReceipt}</pre>`;
        }
        
        document.getElementById("detail-items").innerHTML = itemsHtml;
        document.getElementById("detail-subtotal").innerText = `Rp ${(order.subtotal || 0).toLocaleString('id-ID')}`;
        document.getElementById("detail-discount").innerText = `-Rp ${(order.discounts || 0).toLocaleString('id-ID')}`;
        document.getElementById("detail-grandtotal").innerText = `Rp ${(order.grandTotal || 0).toLocaleString('id-ID')}`;
        document.getElementById("detail-paymethod").innerText = order.paymentMethod || "-";
        
        document.getElementById("order-detail-modal").classList.remove("hidden");
    };
};



window.reprintOrder = async function(orderId) { 

    if (!btDevice && !btCharacteristic) await window.tryAutoReconnectPairedPrinter(true);
    if (!btDevice && !btCharacteristic) return alert("Printer belum terhubung! Silakan hubungkan dari menu atas.");

    db.transaction(["orders"], "readonly").objectStore("orders").get(orderId).onsuccess = async (e) => {

        const order = e.target.result;

        if (!order) return alert("Data order tidak ditemukan di memori lokal.");

        const deposit = (order.cashAmount || 0) + (order.qrisAmount || 0) + (order.transferAmount || 0) + (order.freeAmount || 0) + (order.hotelPiutangAmount || 0) + (order.tamuPiutangAmount || 0);

        if (order.customerPhone && order.customerPhone !== "-" && order.customerPhone !== "Walk-in" && !order.customerPhone.startsWith("999")) {

            db.transaction(["members"], "readonly").objectStore("members").get(order.customerPhone).onsuccess = async (me) => {

                let mem = me.target.result; let pts = mem ? mem.points : 0; let fre = mem ? mem.freeCoins : 0;

                if (typeof window.buildEscPosReceipt === "function") await window.buildEscPosReceipt(order.orderId + " (COPY)", order, deposit, 0, order.paymentMethod, pts, fre);

            };

        } else { if (typeof window.buildEscPosReceipt === "function") await window.buildEscPosReceipt(order.orderId + " (COPY)", order, deposit, 0, order.paymentMethod, 0, 0); }

    };

};



window.printShiftReportFromHistory = async function(shiftId) { 

    if (!btDevice && !btCharacteristic) await window.tryAutoReconnectPairedPrinter(true);
    if (!btDevice && !btCharacteristic) return alert("Printer belum terhubung! Silakan hubungkan dari menu atas.");

    const onlineShift = (window.globalRecentShifts || []).find(s => s.shiftId === shiftId);

    if (onlineShift) {

        if (typeof window.buildShiftReportReceipt === "function") await window.buildShiftReportReceipt(onlineShift);

    } else {

        db.transaction(["local_shift_history"], "readonly").objectStore("local_shift_history").get(shiftId).onsuccess = async (e) => {

            let shiftData = e.target.result;

            if (!shiftData) return alert("Data laporan shift ini tidak ditemukan di memori lokal tablet ini.");

            if (typeof window.buildShiftReportReceipt === "function") await window.buildShiftReportReceipt(shiftData);

        };

    }

};



window.viewShiftDetails = function(shiftId) { 

    const onlineShift = (window.globalRecentShifts || []).find(s => s.shiftId === shiftId);

    if (onlineShift) {

        window.currentShiftData = onlineShift; 

        window.openShiftReport(onlineShift); 

    } else {

        db.transaction(["local_shift_history"], "readonly").objectStore("local_shift_history").get(shiftId).onsuccess = (e) => {

            let s = e.target.result; if (!s) return alert("Data riwayat shift tidak ditemukan.");

            window.currentShiftData = s;

            window.openShiftReport(s);

        };

    }

};



window.requestVoid = function(type, id) {
    // Prevent duplicate requests by checking if one is already pending
    db.transaction(["void_requests"], "readonly").objectStore("void_requests").get(id).onsuccess = (e) => {
        if (e.target.result) {
            return alert("⚠️ Permintaan void untuk transaksi ini sudah diajukan dan sedang menunggu persetujuan Admin.");
        }
        
        currentVoidTarget = { type: type, id: id };
        let pinInput = document.getElementById("admin-void-pin");
        if (pinInput) pinInput.value = "";
        let modal = document.getElementById("admin-void-modal");
        if (modal) modal.classList.remove("hidden");
    };
};

// Fungsi untuk mengirim permintaan Void ke Admin
window.submitRemoteVoid = function() {
    if (!currentVoidTarget.id || window.isVoidProcessing) return;
    window.isVoidProcessing = true; // Lock double click
    
    const payload = { 
        id: currentVoidTarget.id, 
        type: currentVoidTarget.type, 
        status: currentVoidTarget.type === 'orders' ? "Void Pending" : "Void Pending", // Sesuaikan dengan status
        authName: "Waiting",
        cashier: currentCashier // <-- INJEKSI NAMA KASIR DISINI
    };
    db.transaction(["void_requests"], "readwrite").objectStore("void_requests").add(payload);
    
    // Update local status instantly to "Void Pending" so the button disappears
    let storeName = currentVoidTarget.type; 
    db.transaction([storeName], "readwrite").objectStore(storeName).get(currentVoidTarget.id).onsuccess = (e) => {
         let item = e.target.result;
         if(item) {
             if(storeName === 'orders') item.orderStatus = "Void Pending";
             else item.status = "Void Pending";
             db.transaction([storeName], "readwrite").objectStore(storeName).put(item);
         }
    };

    // Update local cache so screen refreshes instantly
    if (window.serverHistoryCache && currentVoidTarget.type === 'orders') {
        let cached = window.serverHistoryCache.find(o => o.orderId === currentVoidTarget.id);
        if (cached) cached.orderStatus = "Void Pending";
    }

    document.getElementById("admin-void-modal").classList.add("hidden");
    alert("✅ Permintaan Void berhasil dikirim ke Admin!");
    window.runBackgroundSync();
    
    // Slight delay ensures IndexedDB saves before UI re-renders
    setTimeout(() => { window.renderHistoryList(currentVoidTarget.type); window.isVoidProcessing = false; }, 150);
};

// Fungsi untuk Insta-Void (Jika Kasir memasukkan PIN Admin yang sah)
window.confirmAdminVoid = async function() {
    if (window.isVoidProcessing) return;
    window.isVoidProcessing = true; // Lock double click

    let pinInput = document.getElementById("admin-void-pin");
    let pinVal = pinInput ? pinInput.value.trim() : "";
    if (!pinVal) { window.isVoidProcessing = false; return alert("Masukkan PIN Admin!"); }
    
    const settings = await window.getDynamicSettings();
    const hashedInput = await hashString(pinVal);
    
    if (hashedInput !== settings["Master_PIN"]) { 
         window.isVoidProcessing = false;
         return alert("PIN Admin salah!");
    }

    const payload = { 
        id: currentVoidTarget.id, 
        type: currentVoidTarget.type, 
        status: "Voided", 
        authName: "Admin Insta-Void",
        cashier: currentCashier // <-- INJEKSI KASIR
    };
    db.transaction(["void_requests"], "readwrite").objectStore("void_requests").add(payload);
    
    // Rollback koin & loyalty SEBELUM ubah status agar deteksi status Processing tetap akurat
    let storeName = currentVoidTarget.type; 
    db.transaction([storeName], "readwrite").objectStore(storeName).get(currentVoidTarget.id).onsuccess = async (e) => {
         let item = e.target.result;
         if(item) {
             if (storeName === 'orders' && item.orderStatus !== "Voided") {
                 await window.rollbackOrderImpact(item);
                 item.orderStatus = "Voided";
                 activeLaundryTickets = activeLaundryTickets.filter(t => t.orderId !== item.orderId);
                 window.renderActiveTickets();
                 window.renderPiutangTickets();
             }
             else if (storeName === 'expenses') {
                 item.status = "Voided";
             }
             db.transaction([storeName], "readwrite").objectStore(storeName).put(item);
         }
    };

    // Update local cache so screen refreshes instantly
    if (window.serverHistoryCache && currentVoidTarget.type === 'orders') {
        let cached = window.serverHistoryCache.find(o => o.orderId === currentVoidTarget.id);
        if (cached) cached.orderStatus = "Voided";
    }

    document.getElementById("admin-void-modal").classList.add("hidden");
    alert("✅ Void Instan Berhasil dieksekusi!");
    window.runBackgroundSync();
    setTimeout(() => { window.renderHistoryList(currentVoidTarget.type); window.isVoidProcessing = false; }, 150);
};


// ==========================================

// 9. MANAGEMENT KOIN & SETORAN TUNAI

// ==========================================

window.openCashDrop = function() {
    const modal = document.getElementById("cash-drop-modal") || document.getElementById("cashdrop-modal");
    if (!modal) return;
    const out = window.getActiveOutlet();
    const currentDrawer = (window.drawerBalances && window.drawerBalances[out] !== undefined)
        ? Number(window.drawerBalances[out])
        : (Number(window.masterDrawerBalance) || 0);
    const liveDisp = document.getElementById("live-drawer-display");
    if (liveDisp) {
        liveDisp.innerText = "Rp " + currentDrawer.toLocaleString('id-ID');
    }
    const amtEl = document.getElementById("drop-amount");
    const noteEl = document.getElementById("drop-notes");
    if (amtEl) amtEl.value = "";
    if (noteEl) noteEl.value = "";
    modal.classList.remove("hidden");
};

window.submitCashDrop = function() {
    const out = window.getActiveOutlet();
    const currentDrawer = (window.drawerBalances && window.drawerBalances[out] !== undefined)
        ? Number(window.drawerBalances[out])
        : (Number(window.masterDrawerBalance) || 0);
    const amtEl = document.getElementById("drop-amount");
    const destEl = document.getElementById("drop-destination");
    let admin = 0, bank = 0, drawer = 0;

    if (amtEl) {
        const amt = Number(amtEl.value) || 0;
        const dest = destEl ? String(destEl.value).trim() : "Admin";
        if (amt <= 0) return alert("Masukkan nominal setor uang.");
        if (dest === "Bank") bank = amt;
        else admin = amt;
        drawer = Math.max(0, currentDrawer - amt);
    } else {
        admin = Number(document.getElementById("drop-admin")?.value) || 0;
        bank = Number(document.getElementById("drop-bank")?.value) || 0;
        drawer = Number(document.getElementById("drop-drawer")?.value) || 0;
        if (admin === 0 && bank === 0) return alert("Masukkan nominal setor uang.");
    }

    const notes = document.getElementById("drop-notes")?.value.trim() || "-";
    const payload = {
        dropId: "DRP-" + Date.now(),
        timestamp: new Date().toISOString(),
        cashier: currentCashier,
        shiftId: currentShiftId,
        toAdmin: admin,
        toBank: bank,
        leftInDrawer: drawer,
        notes: notes,
        outlet: out,
        syncStatus: "Pending"
    };

    db.transaction(["cash_drops"], "readwrite").objectStore("cash_drops").add(payload);
    if (!window.drawerBalances) window.drawerBalances = {};
    window.drawerBalances[out] = Math.max(0, currentDrawer - (admin + bank));
    window.masterDrawerBalance = window.drawerBalances[out];

    const modal = document.getElementById("cash-drop-modal") || document.getElementById("cashdrop-modal");
    if (modal) modal.classList.add("hidden");
    if (amtEl) amtEl.value = "";
    if (document.getElementById("drop-notes")) document.getElementById("drop-notes").value = "";

    alert("Setoran berhasil dicatat!");
    window.runBackgroundSync();
};



window.openCoinManagement = function() {

    document.getElementById("coin-management-modal").classList.remove("hidden");

};



window.submitCoinManagement = function() {
    const actionType = document.getElementById("coin-action-type").value;
    const qty = Number(document.getElementById("manage-coin-qty").value);
    let note = document.getElementById("manage-coin-note").value.trim();
    if (qty <= 0) return alert("Jumlah koin tidak valid.");

    let prefix = actionType === "jammed" ? "JAM-" : "RET-";
    if (!note) { note = actionType === "jammed" ? "Mesin Macet / Tertelan" : "Daur Ulang Koin Fisik"; }

    // KUNCI GANDA: Tarik dari localStorage pada detik terakhir tombol dipencet
    let currentOutlet = localStorage.getItem("selectedOutlet") || window.currentOutlet || "Pusat";
    
    // VALIDASI KUNCI 1: Cegah Daur Ulang melebihi isi mesin & cegah Macet melebihi isi laci
    let maxMachine = window.coinsInMachines ? (window.coinsInMachines[currentOutlet] || 0) : 0;
    let maxLaci = window.laciStocks ? (window.laciStocks[currentOutlet] || 0) : 0;
    if (actionType === "recycle" && qty > maxMachine) {
        return alert(`⚠️ Gagal Daur Ulang: Anda mencoba menarik ${qty} koin, tapi koin di mesin saat ini hanya ${maxMachine}.`);
    }
    if (actionType === "jammed" && qty > maxLaci) {
        return alert(`⚠️ Gagal Catat Koin Macet: Penggantian ${qty} koin melebihi sisa koin di Laci (${maxLaci}).`);
    }
    
    const payload = { retrievalId: prefix + Date.now(), timestamp: new Date().toISOString(), cashier: currentCashier, qty: qty, notes: note, outlet: currentOutlet, syncStatus: "Pending" };
    db.transaction(["coin_retrievals"], "readwrite").objectStore("coin_retrievals").add(payload);
    
    // Update stok laci & mesin secara instan (baik Daur Ulang maupun Macet)
    if (!window.laciStocks) window.laciStocks = {};
    if (!window.coinsInMachines) window.coinsInMachines = {};
    if (actionType === "recycle") {
        window.laciStocks[currentOutlet] = (window.laciStocks[currentOutlet] || 0) + qty;
        window.coinsInMachines[currentOutlet] = Math.max(0, (window.coinsInMachines[currentOutlet] || 0) - qty);
    } else if (actionType === "jammed") {
        window.laciStocks[currentOutlet] = Math.max(0, (window.laciStocks[currentOutlet] || 0) - qty);
        window.coinsInMachines[currentOutlet] = (window.coinsInMachines[currentOutlet] || 0) + qty;
    }

    let btnKoin = document.getElementById("btn-koin-top");
    if (btnKoin) btnKoin.innerHTML = `🪙 Laci: ${window.laciStocks[currentOutlet]} | Mesin: ${window.coinsInMachines[currentOutlet]}`;

    if (window.globalMenuData) {
        let koinItem = window.globalMenuData.find(m => String(m.name).toUpperCase().includes("KOIN_FISIK") || String(m.name).toUpperCase().includes("KOIN FISIK"));
        if (koinItem) { koinItem.currentStock = window.laciStocks[currentOutlet]; }
        if (typeof renderProductGrid === "function") renderProductGrid();
    }
    // -------------------------------------------------------------------------------------
    
    document.getElementById("manage-coin-qty").value = ""; document.getElementById("manage-coin-note").value = "";
    document.getElementById("coin-management-modal").classList.add("hidden");
    alert("Laporan koin berhasil dicatat di outlet: " + currentOutlet); window.runBackgroundSync();
};



window.saveCoinRetrieval = function() { 

    const qty = Number(document.getElementById("coin-retrieval-qty").value); 

    if (qty <= 0) return alert("Jumlah koin tidak valid.");

    let currentOutlet = localStorage.getItem("selectedOutlet") || "Pusat";

    const payload = { retrievalId: "RET-" + Date.now(), timestamp: new Date().toISOString(), cashier: currentCashier, qty: qty, notes: "Daur Ulang Koin Fisik", outlet: currentOutlet, syncStatus: "Pending" };

    db.transaction(["coin_retrievals"], "readwrite").objectStore("coin_retrievals").add(payload); 

    document.getElementById("coin-retrieval-qty").value = ""; alert("Pengambilan koin tercatat (Menunggu Approval)"); window.runBackgroundSync(); 

};



window.saveCoinJammed = function() { 

    const qty = Number(document.getElementById("coin-jammed-qty").value); 

    if (qty <= 0) return alert("Jumlah koin tidak valid.");

    let currentOutlet = localStorage.getItem("selectedOutlet") || "Pusat";

    const payload = { retrievalId: "JAM-" + Date.now(), timestamp: new Date().toISOString(), cashier: currentCashier, qty: qty, notes: "Mesin Macet / Tertelan", outlet: currentOutlet, syncStatus: "Pending" };

    db.transaction(["coin_retrievals"], "readwrite").objectStore("coin_retrievals").add(payload); 

    document.getElementById("coin-jammed-qty").value = ""; alert("Koin macet tercatat!"); window.runBackgroundSync(); 

};



// ==========================================

// 10. SINKRONISASI INTI (FAST PIN SYNC)

// ==========================================

window.syncMasterData = async function(isSilent = false) {

    let nTxt = document.getElementById("network-text"); let nDot = document.getElementById("network-dot");

    if (!navigator.onLine) { if(nTxt) nTxt.innerText = "Mode Offline"; if(nDot) nDot.style.backgroundColor = "#e74c3c"; return; }

    try {

        const response = await fetch(API_URL, { method: 'GET', mode: 'cors' });

        const result = await response.json();

        

        if (result.status === "Success") {

            window.drawerBalances = result.drawerBalances || {};
            let curOutDrawer = window.getActiveOutlet();
            window.masterDrawerBalance = (window.drawerBalances[curOutDrawer] !== undefined)
                ? window.drawerBalances[curOutDrawer]
                : (result.masterDrawerBalance || 0);

            window.loyaltyTarget = result.data.loyaltyTarget || 10; 

            window.globalPromos = result.data.promos || [];

            window.globalRecentShifts = result.recentShifts || [];

            window.expenseCategories = result.data.expenseCategories || [];

            

            // KODE ASLI ANDA UNTUK LACI (CARI BAGIAN INI)
            window.enableDrawerTracking = String(result.data.settings["Enable_Drawer_Tracking"]).toUpperCase() !== "FALSE";
            document.querySelectorAll("button[onclick*='openCashDrop'], #btn-drawer, #btn-cashdrop").forEach(btn => {
                if(btn) btn.style.display = window.enableDrawerTracking ? "" : "none";
            });

           // --- PENGATURAN PIUTANG (TAB & INPUT DIPISAH) ---
            
            // 1. Baca pengaturan untuk TAB (Menu Atas)
            window.enablePiutangTab = String(result.data.settings["Enable_Piutang_Tab"]).toUpperCase() !== "FALSE";
            
            // 2. Baca pengaturan untuk INPUT (Saat Checkout)
            window.enablePiutangInput = String(result.data.settings["Enable_Piutang_Input"]).toUpperCase() !== "FALSE";
            
            // 3. Terapkan pada Tab Piutang
            let piutangTabBtn = document.getElementById("tab-piutang");
            if (piutangTabBtn) {
                piutangTabBtn.style.display = window.enablePiutangTab ? "" : "none";
            }

            // 4. Terapkan pada Input Pembayaran (Hotel & Tamu)
            let hotelPiutangInput = document.getElementById("pay-hotel-piutang");
            let tamuPiutangInput = document.getElementById("pay-tamu-piutang");
            
            // Sembunyikan parent (bungkusan/label) dari input tersebut agar rapi
            if (hotelPiutangInput && hotelPiutangInput.parentElement) {
                hotelPiutangInput.parentElement.style.display = window.enablePiutangInput ? "" : "none";
            }
            if (tamuPiutangInput && tamuPiutangInput.parentElement) {
                tamuPiutangInput.parentElement.style.display = window.enablePiutangInput ? "" : "none";
            }
            // ------------------------------------------------



            window.availableOutlets = (result.data.settings["Available_Outlets"] || "Pusat").split(",").map(s => s.trim());

            // Gabungkan saldo server dengan order & laporan koin lokal yang masih Pending agar angka tidak loncat balik
            let pendingDeltasByOutlet = {};
            try {
                let [pOrders, pCoinRets] = await Promise.all([
                    new Promise(res => db.transaction(["orders"], "readonly").objectStore("orders").getAll().onsuccess = e => res(e.target.result || [])),
                    new Promise(res => db.transaction(["coin_retrievals"], "readonly").objectStore("coin_retrievals").getAll().onsuccess = e => res(e.target.result || []))
                ]);
                pOrders.filter(o => o.syncStatus === "Pending" && o.pendingCoinDelta).forEach(o => {
                    let out = o.outlet || "Pusat";
                    pendingDeltasByOutlet[out] = (pendingDeltasByOutlet[out] || 0) + (Number(o.pendingCoinDelta) || 0);
                });
                pCoinRets.filter(cr => cr.syncStatus === "Pending").forEach(cr => {
                    let out = cr.outlet || "Pusat";
                    let sign = String(cr.retrievalId || "").startsWith("JAM-") ? 1 : -1;
                    pendingDeltasByOutlet[out] = (pendingDeltasByOutlet[out] || 0) + (sign * (Number(cr.qty) || 0));
                });
            } catch (e) {}

            window.laciStocks = {};
            window.coinsInMachines = {};
            let allCoinOutlets = new Set([...window.availableOutlets, ...Object.keys(result.laciStock || {}), ...Object.keys(result.coinsInMachine || {})]);
            allCoinOutlets.forEach(out => {
                let pendingDelta = pendingDeltasByOutlet[out] || 0;
                window.laciStocks[out] = Math.max(0, (Number(result.laciStock?.[out]) || 0) - pendingDelta);
                window.coinsInMachines[out] = Math.max(0, (Number(result.coinsInMachine?.[out]) || 0) + pendingDelta);
            });

            

            let outletSel = document.getElementById("outlet-select");

            let savedOutlet = localStorage.getItem("selectedOutlet") || "Pusat";

            if (outletSel) {
                const outSig = window.availableOutlets.join("|") + "::" + savedOutlet;
                if (outletSel.dataset.outSig !== outSig) {
                    outletSel.dataset.outSig = outSig;
                    outletSel.innerHTML = window.availableOutlets
                        .map(out => `<option value="${out}" ${out === savedOutlet ? "selected" : ""}>${out}</option>`)
                        .join("");
                    if (!outletSel.dataset.boundChange) {
                        outletSel.dataset.boundChange = "1";
                        outletSel.onchange = (e) => {
                            let newOutlet = e.target.value;
                            localStorage.setItem("selectedOutlet", newOutlet);
                            window.currentOutlet = newOutlet;
                            window.renderActiveTickets();
                            window.renderPiutangTickets();
                        };
                    }
                }
            }
                    let newOutlet = e.target.value;
                    localStorage.setItem("selectedOutlet", newOutlet);
                    window.currentOutlet = newOutlet;
                    
                    let tCount = activeLaundryTickets.filter(t => (t.orderStatus === "Processing" || t.orderStatus === "Ready for Pickup") && t.outlet === newOutlet).length;
                    let pCount = activeLaundryTickets.filter(t => (t.hotelPiutangAmount > 0 || t.tamuPiutangAmount > 0) && t.outlet === newOutlet).length;
                    
                    let tc = document.getElementById("ticket-count"); if(tc) tc.innerText = tCount;
                    let pc = document.getElementById("piutang-count"); if(pc) pc.innerText = pCount;
                    
                    if (!document.getElementById("pos-screen").classList.contains("hidden")) { 
                        window.renderActiveTickets(); window.renderPiutangTickets(); 
                    }
                };

            }



            // AUTO UPDATE ANGKA LACI & MESIN DI LAYAR KASIR SETIAP SYNC

            let btnKoin = document.getElementById("btn-koin-top");

            if (btnKoin) btnKoin.innerHTML = `🪙 Laci: ${window.laciStocks[savedOutlet] || 0} | Mesin: ${window.coinsInMachines[savedOutlet] || 0}`;



            // Menambahkan kode untuk menyimpan Settings agar Promo Rules bisa dibaca tablet

            if (result.data.settings) {
                const setSig = JSON.stringify(result.data.settings);
                if (window._lastSettingsSig !== setSig) {
                    window._lastSettingsSig = setSig;
                    let txSet = db.transaction(["settings"], "readwrite");
                    for (let k in result.data.settings) { txSet.objectStore("settings").put({ key: k, value: result.data.settings[k] }); }
                }
            }
            if (result.data.staff) {
                const staffSig = JSON.stringify(result.data.staff);
                if (window._lastStaffSig !== staffSig) {
                    window._lastStaffSig = staffSig;
                    let txStaff = db.transaction(["staff"], "readwrite");
                    result.data.staff.forEach(s => txStaff.objectStore("staff").put(s));
                }
            }

            if (result.data.menu) { 
                window.globalMenuDataRaw = result.data.menu; 
                let txMenu = db.transaction(["menu"], "readwrite"); 
                
                // --- FIX: HAPUS MEMORI MENU LAMA SEBELUM MENYIMPAN YANG BARU ---
                txMenu.objectStore("menu").clear(); 
                
                result.data.menu.forEach(m => txMenu.objectStore("menu").put(m));
                
                // Live update ke menu yang sedang tampil agar stok laci otomatis menyesuaikan
                if (!document.getElementById("pos-screen").classList.contains("hidden")) {
                    window.globalMenuData = window.globalMenuDataRaw.map(m => {
                        let sJson = {}; try { sJson = JSON.parse(m.stockJson); } catch(e){}
                        if (String(m.name).toUpperCase().includes("KOIN_FISIK") || String(m.name).toUpperCase().includes("KOIN FISIK")) {
                            m.currentStock = window.laciStocks ? (window.laciStocks[savedOutlet] || 0) : 0;
                        } else {
                            m.currentStock = Number(sJson[savedOutlet]) || 0;
                        }
                        return m;
                    }).filter(m => {
                        if (!m.outlets) return true;
                        let outs = m.outlets.split(',').map(s=>s.trim().toLowerCase());
                        if (outs.length === 0 || outs.includes("")) return true;
                        return outs.includes(savedOutlet.toLowerCase());
                    });
                    if (typeof renderProductGrid === "function") renderProductGrid();
                }
            }

           if (result.data.members) { 
                let txMem = db.transaction(["members"], "readwrite"); 
                let memStore = txMem.objectStore("members");
                
                memStore.getAll().onsuccess = (e) => {
                    let localMembers = e.target.result || [];
                    let now = Date.now();
                    
                    result.data.members.forEach(serverMem => {
                        let localMem = localMembers.find(m => m.phone === serverMem.phone);
                        
                        // YIELD LOGIC: Percaya data LOKAL untuk 30 detik pertama setelah transaksi.
                        // Setelah 30 detik, tablet harus percaya data SERVER sepenuhnya.
                        if (localMem && localMem.localUpdateTime && (now - localMem.localUpdateTime < 30000)) {
                            // Waktu < 30 detik: Abaikan data server yang basi, pertahankan memori lokal
                        } else {
                            // Waktu > 30 detik: Waktunya percaya Server, timpa memori lokal!
                            memStore.put(serverMem);
                        }
                    });
                    
                    txMem.oncomplete = () => {
                        if (window.refreshMembersCache) window.refreshMembersCache();
                    };

                    // Segarkan layar profil jika pelanggan sedang aktif di layar
                    if (activeCustomerProfile) {
                        memStore.get(activeCustomerProfile.phone).onsuccess = (ev) => {
                            if (ev.target.result) {
                                activeCustomerProfile = ev.target.result;
                                window.updatePromoIndicator();
                            }
                        };
                    }
                };
            }



            let txOthers = db.transaction(["unsynced_members"], "readonly");
            txOthers.objectStore("unsynced_members").getAll().onsuccess = (e) => {
                let unsynced = e.target.result;
                if (unsynced.length > 0) { let txPut = db.transaction(["members"], "readwrite"); unsynced.forEach(m => txPut.objectStore("members").put(m)); }
                
                // PERBAIKAN FLICKER: Update layar profil dari data lokal yang 100% akurat (Setelah digabung/merge)
                if (activeCustomerProfile) {
                    db.transaction(["members"], "readonly").objectStore("members").get(activeCustomerProfile.phone).onsuccess = (ev) => {
                        if (ev.target.result) {
                            activeCustomerProfile = ev.target.result;
                            window.updatePromoIndicator();
                        }
                    };
                }

                // --- THE FIX: MERGE LOCAL PENDING TICKETS WITH STALE SERVER TICKETS ---
                
                // --- THE FIX: MERGE LOCAL PENDING TICKETS WITH STALE SERVER TICKETS ---
                let txOrders = db.transaction(["orders"], "readonly");
                txOrders.objectStore("orders").getAll().onsuccess = (ev) => {
                    let localOrders = ev.target.result;
                    
                    // 1. Get all orders that haven't been successfully pushed to the server yet
                    let localPending = localOrders.filter(o => o.syncStatus === "Pending");
                    let serverTickets = result.data.activeLaundryOrders || [];
                    
                    // 2. Keep server tickets ONLY IF the tablet doesn't have a pending local change for them
                    let safeServerTickets = serverTickets.filter(st => !localPending.some(lp => lp.orderId === st.orderId));
                    
                    // 3. Keep local pending tickets ONLY IF they still belong in the active views
                    let activePending = localPending.filter(o => o.orderStatus === "Processing" || o.orderStatus === "Ready for Pickup" || o.hotelPiutangAmount > 0 || o.tamuPiutangAmount > 0);
                    
                    // Combine them! Local pending changes now successfully override stale server data.
                    activeLaundryTickets = [...safeServerTickets, ...activePending];
                    
                    let activeOutlet = String(window.getActiveOutlet()).trim();
                    let tCount = activeLaundryTickets.filter(t => (t.orderStatus === "Processing" || t.orderStatus === "Ready for Pickup") && String(t.outlet || "Pusat").trim() === activeOutlet).length;
                    let pCount = activeLaundryTickets.filter(t => (t.hotelPiutangAmount > 0 || t.tamuPiutangAmount > 0) && String(t.outlet || "Pusat").trim() === activeOutlet).length;
                    
                    let tc = document.getElementById("ticket-count"); if(tc) tc.innerText = tCount;
                    let pc = document.getElementById("piutang-count"); if(pc) pc.innerText = pCount;
                    
                    if (!document.getElementById("pos-screen").classList.contains("hidden")) { 
                        window.renderActiveTickets(); window.renderPiutangTickets(); 
                    }
                    if (result.data.authStatuses) processVoidApprovals(result.data.authStatuses);
                };
            };

            if (window.getPendingSyncItemsCount && window.updatePendingSyncBadge) {
                window.getPendingSyncItemsCount().then(window.updatePendingSyncBadge);
            }
        }

    } catch (error) {}

};



window.manualPushSync = async function() {
    if (!navigator.onLine) return alert("Anda sedang offline!");
    
    let nTxt = document.getElementById("network-text"); 
    let nDot = document.getElementById("network-dot");
    if(nTxt) nTxt.innerText = "Mengirim Data..."; 
    if(nDot) nDot.style.backgroundColor = "#f39c12";
    
    let lTxt = document.getElementById("login-network-text"); 
    let lDot = document.getElementById("login-network-dot");
    if(lTxt) lTxt.innerText = "Mendorong Data Lokal..."; 
    if(lDot) lDot.style.backgroundColor = "#f39c12";

    // 1. Dorong transaksi yang benar-benar baru/pending saja
    await window.runBackgroundSync();
    
    if(nTxt) nTxt.innerText = "Menarik Data..."; 
    if(lTxt) lTxt.innerText = "Sinkronisasi Server...";
    
    // 2. Tarik update terbaru dari Google Sheets
    await window.syncMasterData(); 
    
    // 3. Cek apakah ada versi aplikasi baru
    const updated = await window.checkForAppUpdate(false);
    if (!updated) alert("Sinkronisasi Manual Berhasil!");
};

window.updatePendingSyncBadge = function(pendingCount) {
    let nTxt = document.getElementById("network-text");
    let nDot = document.getElementById("network-dot");
    let lTxt = document.getElementById("login-network-text");
    let lDot = document.getElementById("login-network-dot");
    if (!navigator.onLine) {
        let msg = pendingCount > 0 ? `Offline (${pendingCount} Pending)` : "Mode Offline";
        if (nTxt) nTxt.innerText = msg;
        if (nDot) nDot.style.backgroundColor = "#e74c3c";
        if (lTxt) lTxt.innerText = msg;
        if (lDot) lDot.style.backgroundColor = "#e74c3c";
        return;
    }
    if (pendingCount > 0) {
        let msg = `Menyinkronkan (${pendingCount})...`;
        if (nTxt) nTxt.innerText = msg;
        if (nDot) nDot.style.backgroundColor = "#f39c12";
        if (lTxt) lTxt.innerText = msg;
        if (lDot) lDot.style.backgroundColor = "#f39c12";
    } else {
        if (nTxt) nTxt.innerText = "Online ✅";
        if (nDot) nDot.style.backgroundColor = "#2ecc71";
        if (lTxt) lTxt.innerText = "Online ✅";
        if (lDot) lDot.style.backgroundColor = "#2ecc71";
    }
};

window.getPendingSyncItemsCount = async function() {
    if (!db) return 0;
    const countPending = (storeName, filterFn) => new Promise(res => {
        try {
            db.transaction([storeName], "readonly").objectStore(storeName).getAll().onsuccess = e => {
                let items = e.target.result || [];
                res(filterFn ? items.filter(filterFn).length : items.length);
            };
        } catch (err) { res(0); }
    });
    const [o, sr, pc, ex, cd, vr, um, cr, pu] = await Promise.all([
        countPending("orders", x => x.syncStatus === "Pending"),
        countPending("shift_reports"),
        countPending("promo_claims"),
        countPending("expenses", x => x.syncStatus === "Pending"),
        countPending("cash_drops"),
        countPending("void_requests"),
        countPending("unsynced_members"),
        countPending("coin_retrievals", x => x.syncStatus === "Pending"),
        countPending("phone_updates")
    ]);
    return o + sr + pc + ex + cd + vr + um + cr + pu;
};

window.runBackgroundSync = async function(waitForAll = false) {
    if (!waitForAll && !window.hasPendingLocalData) {
        return true;
    }

    if (!navigator.onLine) {
        let pCount = await window.getPendingSyncItemsCount();
        window.hasPendingLocalData = pCount > 0;
        window.updatePendingSyncBadge(pCount);
        return false;
    }

    if (isSyncing && window.activeSyncPromise) {
        await window.activeSyncPromise;
        if (!waitForAll) return true;
    }

    if (isSyncing) return false;
    isSyncing = true;

    window.activeSyncPromise = (async () => {
        try {

        let orders = await new Promise(res => db.transaction(["orders"], "readonly").objectStore("orders").getAll().onsuccess = e => res(e.target.result));

        for (const order of orders) {

            if (order.syncStatus === "Pending") {

                try {

                    let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "syncOrder", data: order }) });

                    if ((await r.json()).status === "Success") { order.syncStatus = "Synced"; order.pendingCoinDelta = 0; db.transaction(["orders"], "readwrite").objectStore("orders").put(order); }

                } catch(e) {}

            }

        }

        let reports = await new Promise(res => db.transaction(["shift_reports"], "readonly").objectStore("shift_reports").getAll().onsuccess = e => res(e.target.result));

        for (const report of reports) {

            try {

                let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "syncShiftReport", data: report }) });

                if ((await r.json()).status === "Success") db.transaction(["shift_reports"], "readwrite").objectStore("shift_reports").delete(report.shiftId);

            } catch(e) {}

        }

        let promoClaims = await new Promise(res => db.transaction(["promo_claims"], "readonly").objectStore("promo_claims").getAll().onsuccess = e => res(e.target.result));

        for (const claim of promoClaims) {

            try {

                let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "syncPromoClaim", data: claim }) });

                if ((await r.json()).status === "Success") db.transaction(["promo_claims"], "readwrite").objectStore("promo_claims").delete(claim.claimId);

            } catch(e) {}

        }

        let expenses = await new Promise(res => db.transaction(["expenses"], "readonly").objectStore("expenses").getAll().onsuccess = e => res(e.target.result));

        for (const exp of expenses) {

            if (exp.syncStatus === "Pending") {

                try {

                    let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "syncExpense", data: exp }) });

                    if ((await r.json()).status === "Success") { exp.syncStatus = "Synced"; db.transaction(["expenses"], "readwrite").objectStore("expenses").put(exp); }

                } catch(e) {}

            }

        }

        let cashDrops = await new Promise(res => db.transaction(["cash_drops"], "readonly").objectStore("cash_drops").getAll().onsuccess = e => res(e.target.result));

        for (const drop of cashDrops) {

            try {

                let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "syncCashDrop", data: drop }) });

                if ((await r.json()).status === "Success") db.transaction(["cash_drops"], "readwrite").objectStore("cash_drops").delete(drop.dropId);

            } catch(e) {}

        }

        let voids = await new Promise(res => db.transaction(["void_requests"], "readonly").objectStore("void_requests").getAll().onsuccess = e => res(e.target.result));

        for (const req of voids) {

            try {

                const actionType = req.type === 'orders' ? "requestOrderVoid" : "requestExpenseVoid"; const payload = req.type === 'orders' ? { orderId: req.id, status: req.status, authName: req.authName, cashier: req.cashier } : { expenseId: req.id, status: req.status, authName: req.authName, cashier: req.cashier };

                let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: actionType, ...payload }) });

                if ((await r.json()).status === "Success") db.transaction(["void_requests"], "readwrite").objectStore("void_requests").delete(req.id);

            } catch(e) {}

        }

        let members = await new Promise(res => db.transaction(["unsynced_members"], "readonly").objectStore("unsynced_members").getAll().onsuccess = e => res(e.target.result));
        for (const mem of members) {
            try {
                let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "syncMember", data: mem }) });
                if ((await r.json()).status === "Success") db.transaction(["unsynced_members"], "readwrite").objectStore("unsynced_members").delete(mem.phone);
            } catch(e) {}
        }

        let coinRets = await new Promise(res => db.transaction(["coin_retrievals"], "readonly").objectStore("coin_retrievals").getAll().onsuccess = e => res(e.target.result));

        for (const cr of coinRets) {

            if (cr.syncStatus === "Pending") {

                try {

                    let actionCode = String(cr.retrievalId).startsWith("JAM-") ? "syncCoinJammed" : "syncCoinRetrieval";

                    let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: actionCode, data: cr }) });

                    if ((await r.json()).status === "Success") { cr.syncStatus = "Synced"; db.transaction(["coin_retrievals"], "readwrite").objectStore("coin_retrievals").put(cr); }

                } catch(e) {}

            }

        }

        let phoneUpds = await new Promise(res => db.transaction(["phone_updates"], "readonly").objectStore("phone_updates").getAll().onsuccess = e => res(e.target.result));

        for (const pu of phoneUpds) {

            try {

                let r = await fetch(API_URL, { method: 'POST', mode: 'cors', body: JSON.stringify({ action: "updateMemberPhone", data: pu }) });

                if ((await r.json()).status === "Success") db.transaction(["phone_updates"], "readwrite").objectStore("phone_updates").delete(pu.id);

            } catch(e) {}

        }

        let remaining = await window.getPendingSyncItemsCount();
        window.hasPendingLocalData = remaining > 0;
        window.updatePendingSyncBadge(remaining);
        return remaining === 0;
    } finally {
        isSyncing = false;
        window.activeSyncPromise = null;
    }
    })();

    const allSynced = await window.activeSyncPromise;
    if (allSynced && window.pendingAppUpdateVersion && !window.isUpdatingApp && !window.isCashierBusyForUpdate()) {
        setTimeout(() => {
            if (window.pendingAppUpdateVersion && !window.isUpdatingApp && !window.isCashierBusyForUpdate()) {
                window.forceAppUpdate(window.pendingAppUpdateVersion, false);
            }
        }, 300);
    }
    return allSynced;
};



// ==========================================

// 11. SHIFT REPORT & PENUTUPAN (AKHIRI SHIFT)

// ==========================================

window.openShiftReport = function(historyData = null) {
    if (historyData) {
        populateShiftModal(historyData, false);
        return;
    }

    if (!currentCashier) return alert("Anda belum membuka shift kasir.");

    // Tampilkan modal langsung dengan indikator loading
    let modal = document.getElementById("shift-detail-modal");
    if (modal) modal.classList.remove("hidden");
    let shiftScroll = document.getElementById("mob-shift-scroll-body");
    if (shiftScroll) shiftScroll.scrollTop = 0;
    if (document.getElementById("sd-food")) document.getElementById("sd-food").innerHTML = "<div style='text-align:center; padding:15px; color:#2980b9;'>⏳ Mengambil & mengalkulasi data shift dari server...</div>";

    let runLocalCalculation = () => {
        let tx = db.transaction(["orders", "expenses", "coin_retrievals"], "readonly");
        let activeOrders = []; let activeExpenses = []; let activeCoinRets = [];

        tx.objectStore("orders").getAll().onsuccess = (ev) => { activeOrders = ev.target.result || []; };
        tx.objectStore("expenses").getAll().onsuccess = (ev) => { activeExpenses = ev.target.result || []; };
        tx.objectStore("coin_retrievals").getAll().onsuccess = (ev) => { activeCoinRets = ev.target.result || []; };

        tx.oncomplete = async () => {
            let shiftOrders = activeOrders.filter(o => o.shiftId === currentShiftId && o.orderStatus !== "Voided" && o.orderStatus !== "Void Pending");
            let shiftExpenses = activeExpenses.filter(e => e.shiftId === currentShiftId && e.status === "Active");
            let loginTimeMs = new Date(currentLoginTime || Date.now()).getTime();
            let shiftCoinRets = activeCoinRets.filter(cr => cr.cashier === currentCashier && new Date(cr.timestamp).getTime() >= loginTimeMs);

            let tCust = 0, tOrders = 0, tOmset = 0, tCash = 0, tQris = 0, tTransfer = 0;
            let hPiu = 0, tPiu = 0, tFree = 0, tExpense = 0, foodSummary = {}, freeItemsSummary = {};
            let tFreeItems = 0, tDiscountNom = 0, tCoinsUsed = 0, tCoinsRecycled = 0, tCoinsJammed = 0;
            let coinCategorySummary = {};

            const settings = await window.getDynamicSettings();
            let kesetPerBatch = Number(settings["Keset_Per_Batch"]) || 5; 
            let bantalPerBatch = Number(settings["Sarung_Bantal_Per_Batch"]) || 10;
            let kgPerCuci = Number(settings["Kilo_Per_Koin_Cuci"]) || 5;
            let kgPerKering = Number(settings["Kilo_Per_Koin_Kering"]) || 5;
            let enableCoinAssumption = String(settings["Enable_Coin_Assumption"]).toUpperCase() !== "FALSE";

            shiftOrders.forEach(o => {
                tOrders++;
                if (o.customerPhone && o.customerPhone !== "-") tCust++;
                tOmset += (Number(o.grandTotal) || 0);
                tCash += (Number(o.cashAmount) || 0);
                tQris += (Number(o.qrisAmount) || 0);
                tTransfer += (Number(o.transferAmount) || 0);
                hPiu += (Number(o.hotelPiutangAmount) || 0);
                tPiu += (Number(o.tamuPiutangAmount) || 0);
                tFree += (Number(o.freeAmount) || 0);
                tDiscountNom += (Number(o.discounts) || 0);

                if (o.redeemedPromos && o.redeemedPromos.length > 0) {
                    o.redeemedPromos.forEach(rp => { 
                        tFreeItems += (Number(rp.qty) || 0); 
                        let cleanItemName = String(rp.item).replace(/_/g, ' '); 
                        freeItemsSummary[cleanItemName] = (freeItemsSummary[cleanItemName] || 0) + (Number(rp.qty) || 0);
                    });
                }

                let orderExpectedCoins = 0;
                let orderCoinBreakdown = {};

                if (o.items) {
                    o.items.forEach(i => { 
                        foodSummary[i.name] = (foodSummary[i.name] || 0) + i.qty; 
                        let cat = i.category || "Lainnya"; 
                        let name = String(i.name).toUpperCase();
                        let itemCoins = 0;

                        if (name.includes("KOIN")) {
                            itemCoins = Number(i.qty) || 0;
                        } else if (enableCoinAssumption) {
                            if (name.includes("KESET")) { itemCoins = Math.ceil(i.qty / kesetPerBatch) * 3; } 
                            else if (name.includes("BANTAL")) { itemCoins = Math.ceil(i.qty / bantalPerBatch) * 2; } 
                            else if (i.inputMode === "DECIMAL") { itemCoins = Math.ceil(i.qty / kgPerCuci) + Math.ceil(i.qty / kgPerKering); } 
                            else { let divisor = (i.hasMoq && i.moqQty > 0) ? i.moqQty : 1; let multiplier = Math.ceil(i.qty / divisor); itemCoins = (i.expectedCoins || 0) * multiplier; }
                        }

                        if (itemCoins > 0) { orderExpectedCoins += itemCoins; orderCoinBreakdown[cat] = (orderCoinBreakdown[cat] || 0) + itemCoins; }
                    });
                }

                let hasExplicitActual = (o.orderStatus !== "Processing" && o.actualCoins !== "" && o.actualCoins !== undefined && o.actualCoins !== null);
                let orderTotalCoins = hasExplicitActual ? Number(o.actualCoins) : (o.expectedCoins || orderExpectedCoins);
                tCoinsUsed += orderTotalCoins;
                for (let cat in orderCoinBreakdown) { coinCategorySummary[cat] = (coinCategorySummary[cat] || 0) + orderCoinBreakdown[cat]; }

                let diff = orderTotalCoins - orderExpectedCoins;
                if (diff !== 0) { coinCategorySummary["Penyesuaian Manual"] = (coinCategorySummary["Penyesuaian Manual"] || 0) + diff; }
            });

            shiftExpenses.forEach(exp => { tExpense += (Number(exp.amount) || 0); });
            shiftCoinRets.forEach(cr => {
                if (cr.notes && cr.notes.includes("Macet")) tCoinsJammed += cr.qty;
                else tCoinsRecycled += cr.qty;
            });

            let netCash = Math.max(0, tCash - tExpense);
            let initialC = Number(localStorage.getItem("session_initial_coins")) || 0;
            let endC = window.laciStocks ? (window.laciStocks[window.getActiveOutlet()] || 0) : 0;

            window.currentShiftData = { 
                shiftId: currentShiftId, loginTime: currentLoginTime || new Date().toISOString(), logoutTime: new Date().toISOString(), cashier: currentCashier, 
                totalCustomers: tCust, totalOrders: tOrders, totalOmset: tOmset, totalCash: tCash, totalQris: tQris, totalTransfer: tTransfer,
                totalHotelPiutang: hPiu, totalTamuPiutang: tPiu, totalFree: tFree, totalExpenses: tExpense, netCash: netCash, foodSummary: foodSummary, freeItemsSummary: freeItemsSummary,
                totalFreeItems: tFreeItems, totalDiscountNominal: tDiscountNom, totalCoinsUsed: tCoinsUsed, totalCoinsRecycled: tCoinsRecycled, totalCoinsJammed: tCoinsJammed,
                coinCategorySummary: coinCategorySummary, 
                outlet: window.getActiveOutlet(),
                initialCoins: initialC,
                endCoins: endC
            };
            
            populateShiftModal(window.currentShiftData, true);
        };
    };

    // JIKA ONLINE: Dorong data pending dan ambil kalkulasi riil dari Spreadsheet
    if (navigator.onLine) {
        (async () => {
            try {
                await window.runBackgroundSync(true);

                let allLocalOrders = await new Promise(res => db.transaction(["orders"], "readonly").objectStore("orders").getAll().onsuccess = e => res(e.target.result || []));
                let shiftLocalOrders = allLocalOrders.filter(o => o.shiftId === currentShiftId && o.orderStatus !== "Voided" && o.orderStatus !== "Void Pending");

                let res = await fetch(API_URL, {
                    method: 'POST',
                    mode: 'cors',
                    body: JSON.stringify({
                        action: "getShiftReportFromSheet",
                        data: {
                            cashier: currentCashier,
                            outlet: window.getActiveOutlet(),
                            shiftId: currentShiftId || ("SHF-" + Date.now()),
                            fallbackLoginTime: currentLoginTime || localStorage.getItem("session_login_time"),
                            localOrders: shiftLocalOrders
                        }
                    })
                });
                let result = await res.json();
                if (result.status === "Success" && result.data) {
                    window.currentShiftData = result.data;
                    currentLoginTime = result.data.loginTime;
                    localStorage.setItem("session_login_time", currentLoginTime);
                    populateShiftModal(window.currentShiftData, true);
                    return;
                }
            } catch (err) {
                console.warn("Gagal mengambil data dari server, beralih ke kalkulasi lokal.", err);
            }
            runLocalCalculation();
        })();
    } else {
        runLocalCalculation();
    }
};



function populateShiftModal(data, isActive) {

    let foodHtml = "";

    if (data.foodSummary) {

        for (const [name, qty] of Object.entries(data.foodSummary)) {

            let qtyStr = (qty % 1 !== 0) ? Number(qty).toFixed(2) : qty;

            foodHtml += `<div style="display:flex; justify-content:space-between; border-bottom:1px dashed #eee; padding:4px 0;"><span>${name}</span> <strong>${qtyStr}x</strong></div>`;

        }

    }

    

    let catHtml = "";
    
    if (data.coinCategorySummary) {

        for (const [cat, val] of Object.entries(data.coinCategorySummary)) {

            if (val !== 0) catHtml += `<div style="display:flex; justify-content:space-between; border-bottom:1px dashed #eee; padding:2px 0;"><span>${cat}</span> <strong style="color:#17a589;">${val.toFixed(1).replace('.0', '')} Koin</strong></div>`;

        }

    }

    if (document.getElementById("sd-categories")) document.getElementById("sd-categories").innerHTML = catHtml || "-";



    // Outlet Ditampilkan di Samping ID Shift

    let displayedOutlet = data.outlet || localStorage.getItem("selectedOutlet") || window.currentOutlet || "Pusat";

    if (document.getElementById("sd-id")) document.getElementById("sd-id").innerText = data.shiftId + ` (${displayedOutlet})`;

    

    if (document.getElementById("sd-login")) document.getElementById("sd-login").innerText = formatWIB(data.loginTime);

    if (document.getElementById("sd-logout")) document.getElementById("sd-logout").innerText = isActive ? "Saat Ini" : formatWIB(data.logoutTime);

    if (document.getElementById("sd-cash")) document.getElementById("sd-cash").innerText = "Rp " + (data.totalCash || 0).toLocaleString('id-ID');

    if (document.getElementById("sd-qris")) document.getElementById("sd-qris").innerText = "Rp " + (data.totalQris || 0).toLocaleString('id-ID');

    if (document.getElementById("sd-transfer")) document.getElementById("sd-transfer").innerText = "Rp " + (data.totalTransfer || 0).toLocaleString('id-ID');

    if (document.getElementById("sd-hotel-piutang")) document.getElementById("sd-hotel-piutang").innerText = "Rp " + (data.totalHotelPiutang || 0).toLocaleString('id-ID');

    if (document.getElementById("sd-tamu-piutang")) document.getElementById("sd-tamu-piutang").innerText = "Rp " + (data.totalTamuPiutang || 0).toLocaleString('id-ID');

    if (document.getElementById("sd-expenses")) document.getElementById("sd-expenses").innerText = "Rp " + (data.totalExpenses || 0).toLocaleString('id-ID');

    if (document.getElementById("sd-omset")) document.getElementById("sd-omset").innerText = "Rp " + (data.totalOmset || 0).toLocaleString('id-ID');

    

    if (document.getElementById("sd-net")) {
        document.getElementById("sd-net").innerText = "Rp " + (data.netCash || 0).toLocaleString('id-ID');
        document.getElementById("sd-net").parentElement.style.display = "flex"; 
    }
    
    if (document.getElementById("sd-free-items")) document.getElementById("sd-free-items").innerText = (data.totalFreeItems || 0) + " Item";
    if (document.getElementById("sd-discount-nom")) document.getElementById("sd-discount-nom").innerText = "Rp " + (data.totalDiscountNominal || 0).toLocaleString('id-ID');
    
    // ✅ TAMBAHKAN DUA BARIS INI DI SINI:
    if (document.getElementById("sd-initial-coins")) document.getElementById("sd-initial-coins").innerText = (data.initialCoins || 0) + " Koin";
    if (document.getElementById("sd-end-coins")) document.getElementById("sd-end-coins").innerText = (data.endCoins || 0) + " Koin";
    
    // (Ini adalah kode asli Anda di bawahnya)
    if (document.getElementById("sd-coins-used")) document.getElementById("sd-coins-used").innerText = (data.totalCoinsUsed || 0) + " Koin";
    if (document.getElementById("sd-coins-recycled")) document.getElementById("sd-coins-recycled").innerText = (data.totalCoinsRecycled || 0) + " Koin";
    if (document.getElementById("sd-coins-jammed")) document.getElementById("sd-coins-jammed").innerText = (data.totalCoinsJammed || 0) + " Koin";

    if (document.getElementById("sd-food")) document.getElementById("sd-food").innerHTML = foodHtml || "Belum ada item terjual";



    let mt = document.getElementById("meter-token");

    if (mt) { mt.value = data.meterToken || 0; mt.readOnly = !isActive; mt.style.backgroundColor = isActive ? "#fff" : "#e9ecef"; }

    let mp = document.getElementById("meter-pasca");

    if (mp) { mp.value = data.meterPasca || 0; mp.readOnly = !isActive; mp.style.backgroundColor = isActive ? "#fff" : "#e9ecef"; }



    let endBtn = document.getElementById("btn-end-shift-modal");

    if (endBtn) { endBtn.style.display = isActive ? "block" : "none"; }



    let modal = document.getElementById("shift-detail-modal"); if (modal) modal.classList.remove("hidden");
    let shiftScroll = document.getElementById("mob-shift-scroll-body");
    if (shiftScroll) shiftScroll.scrollTop = 0;

}



window.printCurrentShiftReport = async function() {

    const data = window.currentShiftData;

    if (!data) return alert("Data ringkasan shift tidak tersedia untuk dicetak.");

    

    let mt = document.getElementById("meter-token"); data.meterToken = mt ? (parseFloat(mt.value) || 0) : (data.meterToken || 0);

    let mp = document.getElementById("meter-pasca"); data.meterPasca = mp ? (parseFloat(mp.value) || 0) : (data.meterPasca || 0);

    

    if (data.meterToken <= 0 && data.meterPasca <= 0) {

        return alert("⚠️ Harap isi Meteran Listrik (Sisa Token atau Total Pasca) terlebih dahulu sebelum mencetak!");

    }

    

    try {

        if (typeof window.buildShiftReportReceipt === "function") {

            await window.buildShiftReportReceipt(data);

            alert("Laporan penutupan shift berhasil dikirim ke printer!");

        } else {

            alert("⚠️ Modul printer belum terhubung. Silakan nyalakan bluetooth dan klik Printer di menu atas.");

        }

    } catch (e) { alert("Gagal mencetak laporan: " + e.toString()); }

};



window.triggerEndShift = async function() {
    const data = window.currentShiftData; if (!data) return alert("Gagal mengambil data shift kasir.");
    
    // --- FITUR BARU: ABAIKAN SHIFT KOSONG DI BAWAH 30 MENIT ---
    let loginMs = new Date(currentLoginTime).getTime();
    let shiftDurationMins = (Date.now() - loginMs) / (1000 * 60);
    
    if (shiftDurationMins <= 30 && data.totalOrders === 0 && data.totalExpenses === 0) {
        // Hapus sesi lokal tanpa mem-push laporan ke server
        let txW = db.transaction(["active_shifts"], "readwrite");
        txW.objectStore("active_shifts").delete(currentPin);
        txW.oncomplete = () => {
            localStorage.removeItem("session_pin");
            let mod = document.getElementById("shift-detail-modal"); if(mod) mod.classList.add("hidden");
            alert("✅ Sesi Berakhir!\n(Shift berdurasi di bawah 30 menit tanpa transaksi, laporan tidak dikirim ke server).");
            window.location.reload();
        };
        return; // Hentikan eksekusi disini
    }
    
    let mt = document.getElementById("meter-token"); let meterT = mt ? (parseFloat(mt.value) || 0) : 0;
    let mp = document.getElementById("meter-pasca"); let meterP = mp ? (parseFloat(mp.value) || 0) : 0;
    if (meterT <= 0 && meterP <= 0) return alert("⚠️ Harap isi Meteran Listrik!");
    if (!confirm("Apakah Anda yakin ingin MENGAKHIRI SHIFT dan mengunci data keuangan Anda sekarang?")) return;

    // ATURAN BARU: Wajib Online untuk hitung shift dari Server
    if (!navigator.onLine) {
        return alert("⚠️ GAGAL TUTUP SHIFT: Anda sedang offline.\nTutup shift sekarang diwajibkan menggunakan internet agar data dihitung akurat dari server pusat. Harap sambungkan internet terlebih dahulu!");
    }

    // Tampilkan Loading Native (Ubah teks tombol)
    let endBtn = document.getElementById("btn-end-shift-modal");
    let originalBtnText = endBtn ? endBtn.innerText : "Akhiri Shift";
    if (endBtn) { 
        endBtn.innerText = "⏳ Sedang Merekap di Server..."; 
        endBtn.disabled = true; 
    }

    try {
        // 1. DORONG SEMUA DATA OFFLINE DULU KE SPREADSHEET (TUNGGU HINGGA SELESAI)
        await window.runBackgroundSync(true);

        // 1B. VERIFIKASI ZERO-PENDING: Pastikan order, pengeluaran, & jurnal koin semua sudah masuk server
        const readPendingShiftItems = async () => {
            let [allO, allE, allC] = await Promise.all([
                new Promise(res => db.transaction(["orders"], "readonly").objectStore("orders").getAll().onsuccess = e => res(e.target.result || [])),
                new Promise(res => db.transaction(["expenses"], "readonly").objectStore("expenses").getAll().onsuccess = e => res(e.target.result || [])),
                new Promise(res => db.transaction(["coin_retrievals"], "readonly").objectStore("coin_retrievals").getAll().onsuccess = e => res(e.target.result || []))
            ]);
            let shiftOrders = allO.filter(o => o.shiftId === currentShiftId && o.orderStatus !== "Voided" && o.orderStatus !== "Void Pending");
            return {
                shiftLocalOrders: shiftOrders,
                pendingOrders: shiftOrders.filter(o => o.syncStatus === "Pending"),
                pendingExpenses: allE.filter(e => e.shiftId === currentShiftId && e.syncStatus === "Pending"),
                pendingCoins: allC.filter(c => c.syncStatus === "Pending")
            };
        };

        let check = await readPendingShiftItems();
        if (check.pendingOrders.length > 0 || check.pendingExpenses.length > 0 || check.pendingCoins.length > 0) {
            await window.runBackgroundSync(true);
            check = await readPendingShiftItems();
        }

        let shiftLocalOrders = check.shiftLocalOrders;
        let totalPendingBlockers = check.pendingOrders.length + check.pendingExpenses.length + check.pendingCoins.length;
        if (totalPendingBlockers > 0) {
            if (endBtn) { endBtn.innerText = originalBtnText; endBtn.disabled = false; }
            return alert(`⚠️ TUTUP SHIFT DITAHAN: Masih ada data lokal yang belum masuk ke server (${check.pendingOrders.length} Order, ${check.pendingExpenses.length} Pengeluaran, ${check.pendingCoins.length} Jurnal Koin).\n\nPeriksa koneksi internet Anda lalu tekan "Akhiri Shift" kembali.`);
        }

        // 2. MINTA SPREADSHEET MENGHITUNG SHIFT REPORT + VERIFIKASI MANIFEST ORDER
        let initialC = Number(localStorage.getItem("session_initial_coins")) || 0;
        let endC = window.laciStocks ? (window.laciStocks[window.getActiveOutlet()] || 0) : 0;

        const payload = {
            shiftId: currentShiftId, cashier: currentCashier, loginTime: currentLoginTime, logoutTime: new Date().toISOString(),
            meterToken: meterT, meterPasca: meterP, closeNote: "Manual Shift Closure by Cashier", 
            tabletCoinCategories: data.coinCategorySummary || {}, 
            outlet: window.getActiveOutlet(),
            initialCoins: initialC, // INJEKSI KOIN AWAL
            endCoins: endC,         // INJEKSI KOIN AKHIR
            localOrders: shiftLocalOrders // MANIFEST ORDER UNTUK AUTO-HEAL JIKA ADA YANG TERLEWAT
        };

        let res = await fetch(API_URL, {
            method: 'POST', mode: 'cors',
            body: JSON.stringify({ action: "generateShiftReport", data: payload })
        });
        
        let result = await res.json();
        
        if (result.status === "Success" && result.data) {
            let finalServerReport = result.data;
            
            // 3. CETAK HASIL PERHITUNGAN SERVER KE PRINTER
            if (typeof btCharacteristic !== 'undefined' && btCharacteristic && typeof window.buildShiftReportReceipt === "function") {
                try { await window.buildShiftReportReceipt(finalServerReport); } catch (e) {}
            }

            // 4. BERSIHKAN TABLET
            let txW = db.transaction(["local_shift_history", "active_shifts"], "readwrite");
            txW.objectStore("local_shift_history").put(finalServerReport);
            txW.objectStore("active_shifts").delete(currentPin);
            
            txW.oncomplete = async () => {
                localStorage.removeItem("session_pin");
                let mod = document.getElementById("shift-detail-modal"); if(mod) mod.classList.add("hidden");
                alert("✅ Shift Ditutup!\nData shift berhasil dikunci secara akurat di server pusat.");
                window.location.reload(); 
            };
        } else {
            alert("❌ Error: Gagal memproses shift di server. Coba lagi.");
            if (endBtn) { endBtn.innerText = originalBtnText; endBtn.disabled = false; }
        }
    } catch (e) {
        alert("⚠️ Koneksi Terputus: Gagal menghubungi server. Pastikan internet stabil dan coba lagi.");
        if (endBtn) { endBtn.innerText = originalBtnText; endBtn.disabled = false; }
    }
};



function performAutoClose(shift) {
    let tx = db.transaction(["orders", "expenses", "coin_retrievals"], "readonly");
    let allOrders = [];
    let allExpenses = [];
    let allCoinRets = [];

    tx.objectStore("orders").getAll().onsuccess = (e) => { allOrders = e.target.result || []; };
    tx.objectStore("expenses").getAll().onsuccess = (e) => { allExpenses = e.target.result || []; };
    tx.objectStore("coin_retrievals").getAll().onsuccess = (e) => { allCoinRets = e.target.result || []; };

    tx.oncomplete = () => {
        let vOrders = allOrders.filter(o => o.shiftId === shift.shiftId && o.orderStatus !== "Voided" && o.orderStatus !== "Void Pending");
        let vExpenses = allExpenses.filter(ex => ex.shiftId === shift.shiftId && ex.status === "Active");

        let loginMs = new Date(shift.loginTime).getTime();
        let lastActivityMs = Math.max(loginMs, Number(shift.lastActiveTime) || 0);
        let loginDateObj = new Date(loginMs);
        let endOfLoginDayMs = new Date(loginDateObj.getFullYear(), loginDateObj.getMonth(), loginDateObj.getDate(), 23, 59, 59, 999).getTime();

        let tCust = 0, tOrders = vOrders.length, tOmset = 0, tCash = 0, tQris = 0, tTransfer = 0;
        let hPiu = 0, tPiu = 0, tFree = 0, tExpense = 0, tFreeItems = 0;
        let tCoinsUsed = 0, tCoinsRecycled = 0, tCoinsJammed = 0;
        let foodSummary = {}, freeItemsSummary = {};

        vOrders.forEach(o => {
            let oTs = new Date(o.timestamp).getTime();
            if (!isNaN(oTs) && oTs > lastActivityMs) lastActivityMs = oTs;

            if (o.customerPhone && o.customerPhone !== "-" && o.customerPhone !== "Walk-in") tCust++;
            tOmset += (Number(o.grandTotal) || 0);
            tCash += (Number(o.cashAmount) || 0);
            tQris += (Number(o.qrisAmount) || 0);
            tTransfer += (Number(o.transferAmount) || 0);
            hPiu += (Number(o.hotelPiutangAmount) || 0);
            tPiu += (Number(o.tamuPiutangAmount) || 0);
            tFree += (Number(o.freeAmount) || 0);

            let hasExpAct = (o.orderStatus !== "Processing" && o.actualCoins !== "" && o.actualCoins !== undefined && o.actualCoins !== null);
            tCoinsUsed += hasExpAct ? Number(o.actualCoins) : (Number(o.expectedCoins) || 0);

            if (o.items) {
                o.items.forEach(i => { foodSummary[i.name] = (foodSummary[i.name] || 0) + Number(i.qty); });
            }
            if (o.redeemedPromos) {
                o.redeemedPromos.forEach(rp => {
                    tFreeItems += (Number(rp.qty) || 0);
                    let cleanName = String(rp.item).replace(/_/g, ' ');
                    freeItemsSummary[cleanName] = (freeItemsSummary[cleanName] || 0) + (Number(rp.qty) || 0);
                });
            }
        });

        vExpenses.forEach(ex => {
            let eTs = new Date(ex.timestamp).getTime();
            if (!isNaN(eTs) && eTs > lastActivityMs) lastActivityMs = eTs;
            tExpense += (Number(ex.amount) || 0);
        });

        allCoinRets.forEach(cr => {
            let cTs = new Date(cr.timestamp).getTime();
            if (cr.cashier === shift.cashierName && cTs >= loginMs && cTs <= endOfLoginDayMs) {
                if (cTs > lastActivityMs) lastActivityMs = cTs;
                if (String(cr.retrievalId || "").startsWith("JAM-") || (cr.notes && cr.notes.includes("Macet"))) tCoinsJammed += (Number(cr.qty) || 0);
                else tCoinsRecycled += (Number(cr.qty) || 0);
            }
        });

        let effectiveLogoutMs = Math.min(lastActivityMs, endOfLoginDayMs);
        let shiftOutlet = shift.outlet || window.getActiveOutlet();
        let netCash = Math.max(0, tCash - tExpense);
        let initialC = Number(shift.initialCoins || localStorage.getItem("session_initial_coins")) || 0;
        let endC = Math.max(0, initialC - tCoinsUsed - tCoinsJammed + tCoinsRecycled);

        const report = { 
            shiftId: shift.shiftId, cashier: shift.cashierName, loginTime: shift.loginTime, logoutTime: new Date(effectiveLogoutMs).toISOString(), 
            totalCustomers: tCust, totalOrders: tOrders, totalOmset: tOmset, totalCash: tCash, totalQris: tQris, totalTransfer: tTransfer, 
            totalHotelPiutang: hPiu, totalTamuPiutang: tPiu, totalFree: tFree, totalExpenses: tExpense, netCash: netCash, 
            foodSummary: foodSummary, freeItemsSummary: freeItemsSummary, totalFreeItems: tFreeItems,
            totalCoinsUsed: tCoinsUsed, totalCoinsRecycled: tCoinsRecycled, totalCoinsJammed: tCoinsJammed,
            closeNote: "System Auto-Closed (Kasir Lupa Tutup Shift)", 
            outlet: shiftOutlet, syncStatus: "Pending",
            initialCoins: initialC, endCoins: endC
        };

        let txW = db.transaction(["local_shift_history", "shift_reports", "active_shifts"], "readwrite");
        txW.objectStore("local_shift_history").put(report); 
        txW.objectStore("shift_reports").put(report);
        // Anti-race condition: hanya hapus active_shifts jika shiftId masih milik shift lama
        let activeStore = txW.objectStore("active_shifts");
        activeStore.get(shift.pin).onsuccess = (ev) => {
            if (ev.target.result && ev.target.result.shiftId === shift.shiftId) {
                activeStore.delete(shift.pin);
            }
        };

        txW.oncomplete = () => {
            if (window.runBackgroundSync) window.runBackgroundSync();
            if (shift.shiftId === currentShiftId) { 
                localStorage.removeItem("session_pin");
                alert("Shift sebelumnya yang lupa ditutup telah otomatis direkap & ditutup!"); 
                window.location.reload(); 
            }
        };
    };
}



function checkExpiredShifts() {
    if (!db) return;
    db.transaction(["active_shifts"], "readonly").objectStore("active_shifts").getAll().onsuccess = (e) => {
        let activeShifts = e.target.result; 
        let now = Date.now();
        let todayMidnight = new Date().setHours(0, 0, 0, 0); // Titik potong jam 00:00 hari ini
        
        activeShifts.forEach(shift => {
            let loginTime = new Date(shift.loginTime).getTime();
            let lastActive = shift.lastActiveTime || loginTime;
            
            let hoursSinceLogin = (now - loginTime) / (1000 * 60 * 60);
            let hoursSinceActive = (now - lastActive) / (1000 * 60 * 60);
            
            // Cek apakah shift ini dimulai sebelum jam 00:00 hari ini
            let crossedMidnight = loginTime < todayMidnight;
            
            // Shift tetap aktif sepanjang hari (termasuk shift Full Day saat rekan libur).
            // Auto-close HANYA JIKA kasir benar-benar lupa logout:
            // 1. Melewati jam 00:00 (ganti hari / shift kemarin lupa ditutup)
            // 2. ATAU Sudah login >= 16 jam (melebihi durasi Full Day) DAN tidak ada aktivitas >= 3 jam
            if (crossedMidnight || (hoursSinceLogin >= 16 && hoursSinceActive >= 3)) {
                performAutoClose(shift);
            }
        });
    };
}


window.onload = async () => { 

    await initDB(); 
    if (window.initMobilePosWizard) window.initMobilePosWizard();
    if (window.initAppVersionSystem) window.initAppVersionSystem();
    
    // --- AUTO-RESTORE SESSION (10 MINUTE TIMEOUT) ---
    let savedPin = localStorage.getItem("session_pin");
    let lastActive = Number(localStorage.getItem("session_last_active")) || 0;
    
    // Jika ada sesi dan belum lewat 10 menit (600.000 ms), bypass login!
    if (savedPin && (Date.now() - lastActive < 10 * 60 * 1000)) {
        currentPin = savedPin;
        currentCashier = localStorage.getItem("session_cashier") || "Kasir";
        currentShiftId = localStorage.getItem("session_shift");
        currentLoginTime = localStorage.getItem("session_login_time") || new Date().toISOString();
        
        localStorage.setItem("session_last_active", Date.now()); // Reset timer
        
        document.getElementById("login-screen").classList.add("hidden"); 
        document.getElementById("pos-screen").classList.remove("hidden");
        let selectedOutlet = window.getActiveOutlet();
        window.currentOutlet = selectedOutlet;
        document.getElementById("display-cashier").innerText = currentCashier + ` (${selectedOutlet})`;
        
        window.switchWorkspace('new'); window.lockMenu(); loadMenuUI();
    } else {
        localStorage.removeItem("session_pin"); // Sesi expired, bersihkan memori
    }
    // ------------------------------------------------

    window.refreshMembersCache();
    checkExpiredShifts();
    window.syncMasterData();
    if (window.tryAutoReconnectPairedPrinter) {
        window.tryAutoReconnectPairedPrinter(true);
    }
    
    document.addEventListener("mousedown", function(e) {
        let resBox = document.getElementById('autocomplete-results');
        if (resBox && !e.target.closest('#autocomplete-results') && e.target.id !== 'cust-phone' && e.target.id !== 'cust-name') { 
            resBox.classList.add('hidden'); resBox.style.display = "none"; 
        }
    });

    window.setInterval(() => window.runBackgroundSync(false), 5000); 
    window.setInterval(() => {
        if (document.visibilityState === "visible" && Date.now() - (window.lastUserInteraction || 0) >= 5000) {
            window.syncMasterData(true);
        }
    }, 180000);
    setTimeout(() => { if (window.pruneOldSyncedData) window.pruneOldSyncedData(7); }, 8000);
    window.setInterval(checkExpiredShifts, 60000);
    window.setInterval(() => window.checkForAppUpdate(false), 60000);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") window.checkForAppUpdate(false);
    });
    
    // LOOP: Mengunci layar otomatis jika tablet dibiarkan menyala tanpa disentuh selama 10 menit
    window.setInterval(() => {
        if (currentPin) {
            let lastAct = Number(localStorage.getItem("session_last_active")) || 0;
            if (Date.now() - lastAct > 10 * 60 * 1000) {
                window.lockScreen();
            }
        }
    }, 60000);
};

// =========================================================================
// 📱 GRIYA LAUNDRY MOBILE POS WIZARD & RESPONSIVE ENGINE (<= 768px)
// =========================================================================
window.MOBILE_POS_CONFIG = {
    defaultPinnedKeywords: ["printer", "sync", "riwayat"],
    loginScreenId: "login-screen",
    posScreenId: "pos-screen",
    custPhoneId: "cust-phone",
    custNameId: "cust-name",
    autocompleteId: "autocomplete-results",
    activeBannerId: "active-customer-banner",
    glassOverlayId: "glass-overlay",
    categoryContainerId: "category-container",
    productGridId: "product-grid",
    cartItemsId: "cart-items",
    secondarySectionIds: ["active-tickets-workspace", "piutang-workspace"],
    mainTabButtonIds: ["tab-new-order", "tab-active-tickets", "tab-piutang"],
    reviewModalId: "review-modal",
    shiftModalId: "shift-detail-modal",
    endShiftBtnId: "btn-end-shift-modal",
    historyModalId: "history-modal",
    historyContainerId: "history-container"
};

window.mobilePosStep = 1;

window.initMobilePosWizard = function() {
    if (document.getElementById("mobile-pos-wizard-style")) return;
    const CFG = window.MOBILE_POS_CONFIG;

    const secondarySelectors = CFG.secondarySectionIds.map(id => `#${id}`).join(", ");
    const mainTabSelectors = CFG.mainTabButtonIds.map(id => `#${id}`).join(", ");

    const style = document.createElement("style");
    style.id = "mobile-pos-wizard-style";
    style.textContent = `
        button, .product-card, .cat-btn, .antrean-btn, .ws-tab, .mob-step-pill, .autocomplete-item {
            touch-action: manipulation;
        }
        #mobile-wizard-stepper, #mobile-step2-footer, #mobile-step3-footer,
        #mobile-step2-custbar, #mobile-step3-header, #mobile-step1-nextbar,
        #mobile-step3-emptybar, .mob-card-qty-badge, #mob-menu-toggle-btn { display: none; }

        .mob-status-line { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }

        /* Clean Left-Aligned Customer Autocomplete */
        #${CFG.autocompleteId} .autocomplete-item {
            display: block !important;
            text-align: left !important;
            padding: 10px 14px !important;
            border-bottom: 1px solid #e5e8e8 !important;
            cursor: pointer !important;
        }
        #${CFG.autocompleteId} .autocomplete-item:hover { background: #f0f7ff !important; }

        @media (max-width: 768px) {
            /* 1. Lock Login Screen vs. Unlock Full Page Scroll After Login */
            html.mob-login-html, body.mob-login-open {
                position: fixed !important;
                inset: 0 !important;
                width: 100% !important;
                height: 100dvh !important;
                max-height: 100dvh !important;
                overflow: hidden !important;
            }
            #${CFG.loginScreenId}:not(.hidden) {
                height: 100dvh !important;
                max-height: 100dvh !important;
                overflow-y: auto !important;
                -webkit-overflow-scrolling: touch !important;
                justify-content: flex-start !important;
                padding: 16px 14px 40px 14px !important;
            }
            #${CFG.loginScreenId}:not(.hidden) .login-box {
                padding: 20px 16px !important;
                margin: auto 0 !important;
                max-height: none !important;
                overflow: visible !important;
            }
            #${CFG.posScreenId}.hidden { display: none !important; }

            html:not(.mob-login-html), body:not(.mob-login-open) {
                height: auto !important;
                min-height: 100% !important;
                max-height: none !important;
                overflow-x: hidden !important;
                overflow-y: auto !important;
                -webkit-overflow-scrolling: touch !important;
                touch-action: pan-y !important;
                max-width: 100vw !important;
                position: static !important;
            }
            #${CFG.posScreenId}:not(.hidden) {
                display: block !important;
                height: auto !important;
                min-height: 100vh !important;
                max-height: none !important;
                overflow: visible !important;
                padding-bottom: 115px !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId}:not(.hidden) {
                padding-bottom: 45vh !important;
            }
            #${CFG.posScreenId} #main-workspace-wrapper,
            #${CFG.posScreenId} #${CFG.productGridId},
            #${CFG.posScreenId} #${CFG.cartItemsId},
            ${secondarySelectors},
            #${CFG.posScreenId} .mob-main-workspace,
            #${CFG.posScreenId} .mob-left-panel,
            #${CFG.posScreenId} .mob-right-panel,
            #${CFG.posScreenId} .mob-scroll-unlock {
                height: auto !important;
                min-height: 0 !important;
                max-height: none !important;
                overflow: visible !important;
                touch-action: pan-y !important;
            }
            ${secondarySelectors} { padding: 12px !important; }

            /* 2. Compact 2-Row Mobile Top Bar (Kasir + Outlet | Menu | Permanent Koin) */
            #${CFG.posScreenId} .mob-top-bar {
                display: flex !important;
                flex-direction: column !important;
                align-items: stretch !important;
                gap: 6px !important;
                padding: 7px 8px !important;
                height: auto !important;
                max-height: none !important;
                overflow: visible !important;
            }
            #${CFG.posScreenId} .mob-top-bar > div:first-child {
                display: flex !important;
                flex-direction: row !important;
                align-items: center !important;
                justify-content: space-between !important;
                width: 100% !important;
                gap: 5px !important;
            }
            #${CFG.posScreenId} .mob-top-bar > div:first-child > div {
                display: flex !important;
                flex-wrap: wrap !important;
                align-items: center !important;
                gap: 1px 4px !important;
                flex: 1 1 auto !important;
                min-width: 0 !important;
                font-size: 11.5px !important;
                line-height: 1.2 !important;
            }
            #${CFG.posScreenId} #mob-menu-toggle-btn {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                flex: 0 0 auto !important;
                width: auto !important;
                margin: 0 0 0 auto !important;
                padding: 5px 9px !important;
                font-size: 11.5px !important;
                line-height: 1.15 !important;
                font-weight: bold !important;
                border-radius: 5px !important;
                background: #e67e22 !important;
                color: #ffffff !important;
                border: 1px solid #f39c12 !important;
                cursor: pointer !important;
                white-space: nowrap !important;
            }
            body:not(.mob-header-collapsed) #${CFG.posScreenId} #mob-menu-toggle-btn {
                background: #34495e !important;
                border-color: #95a5a6 !important;
            }
            #${CFG.posScreenId} #btn-koin-top {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                flex: 0 0 auto !important;
                width: auto !important;
                min-width: 0 !important;
                margin: 0 !important;
                padding: 5px 8px !important;
                font-size: 10.5px !important;
                line-height: 1.15 !important;
                font-weight: bold !important;
                border-radius: 5px !important;
                white-space: nowrap !important;
            }
            #${CFG.posScreenId} .mob-status-line {
                width: 100% !important;
                flex: 1 0 100% !important;
                display: flex !important;
                align-items: center !important;
                gap: 6px !important;
                font-size: 11.5px !important;
                margin-bottom: 2px !important;
            }
            #${CFG.shiftModalId} input {
                font-size: 16px !important;
                min-height: 40px !important;
            }
            #${CFG.posScreenId} .mob-top-bar > div:first-child button:not(#mob-menu-toggle-btn):not(#btn-koin-top) {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                flex: 0 0 auto !important;
                width: auto !important;
                margin: 0 !important;
                padding: 5px 8px !important;
                font-size: 11px !important;
                line-height: 1.15 !important;
                border-radius: 5px !important;
                white-space: nowrap !important;
            }
            #${CFG.posScreenId} .mob-top-bar .mob-top-row2 {
                display: flex !important;
                flex-wrap: wrap !important;
                align-items: center !important;
                justify-content: flex-start !important;
                width: 100% !important;
                gap: 6px !important;
                padding-top: 6px !important;
                border-top: 1px solid rgba(255,255,255,0.16) !important;
            }
            #${CFG.posScreenId} .mob-top-bar .mob-top-row2 .status-indicator {
                width: 100% !important;
                display: flex !important;
                align-items: center !important;
                gap: 5px !important;
                margin-bottom: 2px !important;
                font-size: 11.5px !important;
            }
            body.mob-header-collapsed #${CFG.posScreenId} .mob-top-bar .mob-top-row2 button.mob-collapsible-btn,
            #${CFG.posScreenId} .mob-top-bar .mob-top-row2 button.hidden,
            #${CFG.posScreenId} .mob-top-bar .mob-top-row2 button[style*="display: none"] {
                display: none !important;
            }
            #${CFG.posScreenId} .mob-top-bar .mob-top-row2 button {
                flex: 1 1 30% !important;
                min-width: 0 !important;
                min-height: 36px !important;
                padding: 7px 6px !important;
                font-size: 11.5px !important;
                font-weight: bold !important;
                margin: 0 !important;
                border-radius: 6px !important;
                text-align: center !important;
                white-space: nowrap !important;
            }
            body:not(.mob-header-collapsed) #${CFG.posScreenId} .mob-top-bar .mob-top-row2 button {
                flex: 1 1 46% !important;
                min-height: 38px !important;
                font-size: 12px !important;
            }

            /* 3. Main Tabs, Queue Tabs & 4-Step Wizard Stepper */
            #${CFG.posScreenId} .mob-main-tabs-bar { display: flex !important; flex-wrap: nowrap !important; gap: 0 !important; }
            ${mainTabSelectors} {
                min-width: 0 !important;
                flex: 1 1 0 !important;
                font-size: 11.5px !important;
                padding: 9px 4px !important;
                white-space: normal !important;
                line-height: 1.2 !important;
            }
            #${CFG.posScreenId} .mob-cart-tab-bar {
                display: flex !important;
                width: 100% !important;
                background: #34495e !important;
                border-bottom: 1px solid #1e272e !important;
            }
            #${CFG.posScreenId} .antrean-btn { min-width: 0 !important; flex: 1 !important; font-size: 12px !important; padding: 9px 4px !important; }

            #mobile-wizard-stepper {
                display: flex !important;
                align-items: center;
                justify-content: space-between;
                background: #1e272e;
                padding: 6px 8px;
                gap: 4px;
                position: sticky;
                top: 0;
                z-index: 90;
                border-bottom: 2px solid #3498db;
            }
            body.mob-other-tab #mobile-wizard-stepper,
            body.mob-other-tab #${CFG.posScreenId} .mob-cart-tab-bar { display: none !important; }

            .mob-step-pill {
                flex: 1; min-width: 0; text-align: center;
                padding: 8px 2px; border-radius: 6px;
                font-size: 11px; font-weight: bold;
                color: #95a5a6; background: #2f3640;
                border: 1px solid transparent; cursor: pointer;
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .mob-step-pill.active { background: #3498db; color: #ffffff; border-color: #74b9ff; }
            .mob-step-pill.done { background: #1e8449; color: #eafaf1; }

            #${CFG.posScreenId} .mob-main-workspace { display: block !important; width: 100% !important; }
            #${CFG.posScreenId} .mob-left-panel,
            #${CFG.posScreenId} .mob-right-panel {
                width: 100% !important; max-width: 100% !important; min-width: 0 !important;
                border: none !important; margin: 0 !important;
            }
            #${CFG.posScreenId} .mob-hidden-panel { display: none !important; }

            /* LAYER 1: Customer / Member / Walk-in (Keranjang & Menu Completely Hidden) */
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} .mob-right-panel,
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.categoryContainerId},
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.productGridId},
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.glassOverlayId},
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} .mob-menu-wrapper { display: none !important; }

            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} .mob-command-bar {
                display: block !important; padding: 10px !important; width: 100% !important; box-sizing: border-box !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #customer-input-section:not(.hidden),
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #customer-input-section:not(.hidden) > div {
                display: flex !important; flex-direction: column !important; gap: 8px !important; width: 100% !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #customer-input-section input,
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #customer-input-section button {
                width: 100% !important; min-height: 44px !important; font-size: 16px !important;
                margin: 0 !important; box-sizing: border-box !important; border-radius: 8px !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.autocompleteId}:not(.hidden) {
                position: static !important; width: 100% !important; max-width: 100% !important;
                max-height: none !important; overflow: visible !important;
                border: 2px solid #3498db !important; border-radius: 8px !important; margin-top: 6px !important;
                box-shadow: 0 2px 8px rgba(0,0,0,0.08) !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.activeBannerId}:not(.hidden) {
                display: flex !important; flex-direction: column !important; gap: 8px !important;
                padding: 12px !important; border-radius: 8px !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.activeBannerId}:not(.hidden) > div {
                display: flex !important; flex-wrap: wrap !important; gap: 8px !important; width: 100% !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.activeBannerId}:not(.hidden) button {
                flex: 1 1 45% !important; min-height: 40px !important; font-size: 13px !important; border-radius: 7px !important;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.activeBannerId}:not(.hidden) #mobile-step1-nextbar {
                display: block !important; margin-top: 4px; width: 100%;
            }
            body.mob-step-1:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.activeBannerId}:not(.hidden) #mobile-step1-nextbar button {
                flex: 1 1 100% !important; width: 100% !important; min-height: 46px !important; font-size: 15px !important;
            }

            /* LAYER 2: Choosing Menu (Keranjang & Search Inputs Completely Hidden, Full Scroll) */
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .mob-right-panel,
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} #customer-input-section,
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.activeBannerId},
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.glassOverlayId} { display: none !important; }

            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .mob-left-panel {
                display: block !important;
            }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .mob-command-bar {
                display: block !important; padding: 6px 8px !important;
            }
            body.mob-step-2:not(.mob-other-tab) #mobile-step2-custbar {
                display: flex !important; justify-content: space-between; align-items: center; gap: 8px;
                background: #eafaf1; border: 1px solid #a9dfbf; padding: 7px 10px;
                border-radius: 7px; font-size: 12.5px; color: #1e8449;
            }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.categoryContainerId} {
                display: flex !important; overflow-x: auto !important; -webkit-overflow-scrolling: touch !important;
                white-space: nowrap !important; padding: 8px 10px !important; gap: 6px !important;
            }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .cat-btn {
                padding: 8px 14px !important; font-size: 12.5px !important; flex-shrink: 0 !important;
            }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.productGridId} {
                display: grid !important; grid-template-columns: repeat(2, 1fr) !important;
                gap: 8px !important; padding: 10px !important;
            }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .product-card {
                min-height: 94px !important; padding: 10px !important;
                display: flex !important; flex-direction: column !important; justify-content: space-between !important;
            }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .product-card h4 { font-size: 13.5px !important; line-height: 1.25 !important; }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .price-badge { font-size: 12px !important; padding: 4px 10px !important; margin-top: 6px !important; }
            body.mob-step-2:not(.mob-other-tab) #${CFG.posScreenId} .mob-card-qty-badge {
                display: inline-block !important; margin-top: 5px; background: #27ae60;
                color: white; padding: 2px 8px; border-radius: 10px; font-size: 10.5px; font-weight: bold;
            }
            body.mob-step-2:not(.mob-other-tab) #mobile-step2-footer {
                display: flex !important; position: fixed; bottom: 0; left: 0; right: 0;
                background: #2c3e50; color: #fff; padding: 9px 12px calc(9px + env(safe-area-inset-bottom, 0px)) 12px;
                justify-content: space-between; align-items: center; z-index: 95;
                box-shadow: 0 -3px 12px rgba(0,0,0,0.25);
            }

            /* LAYER 3: Keranjang (Left Menu Panel Completely Hidden, Full Scroll) */
            body.mob-step-3:not(.mob-other-tab) #${CFG.posScreenId} .mob-left-panel { display: none !important; }
            body.mob-step-3:not(.mob-other-tab) #${CFG.posScreenId} .mob-right-panel {
                display: flex !important; flex-direction: column !important; padding: 10px !important; box-sizing: border-box !important;
            }
            body.mob-step-3:not(.mob-other-tab) #mobile-step3-header {
                display: flex !important; justify-content: space-between; align-items: center; gap: 8px;
                background: #ecf0f1; padding: 8px 10px; border-radius: 8px; margin-bottom: 8px; border: 1px solid #bdc3c7;
            }
            body.mob-step-3:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.cartItemsId} button { width: 36px !important; height: 36px !important; font-size: 18px !important; }
            body.mob-step-3:not(.mob-other-tab) #${CFG.posScreenId} .mob-cart-desktop-footer { display: none !important; }
            body.mob-step-3:not(.mob-other-tab) #${CFG.posScreenId} #${CFG.cartItemsId}:empty + #mobile-step3-emptybar { display: block !important; }
            body.mob-step-3:not(.mob-other-tab) #mobile-step3-footer {
                display: flex !important; position: fixed; bottom: 0; left: 0; right: 0;
                background: #2c3e50; color: #fff; padding: 9px 12px calc(9px + env(safe-area-inset-bottom, 0px)) 12px;
                justify-content: space-between; align-items: center; gap: 8px; z-index: 95;
                box-shadow: 0 -3px 12px rgba(0,0,0,0.25);
            }

            body.mob-other-tab #${CFG.posScreenId} .mob-right-panel { display: none !important; }

            /* 4. Secondary Tabs Card Alignment (Cucian Aktif & Piutang) */
            .ticket-card {
                display: flex !important;
                flex-wrap: nowrap !important;
                justify-content: space-between !important;
                align-items: center !important;
                gap: 10px !important;
            }
            .ticket-card .ticket-card-info {
                flex: 1 !important;
                min-width: 0 !important;
                word-break: break-word !important;
            }
            .ticket-card .ticket-btn {
                flex-shrink: 0 !important;
                white-space: nowrap !important;
                width: auto !important;
                margin-top: 0 !important;
            }

            /* 5. Layer 4 (Payment Modal) & All Popups Proportional Mobile Styling */
            .modal-overlay {
                z-index: 250 !important;
                align-items: flex-start !important;
                justify-content: center !important;
                padding: 10px 10px calc(115px + env(safe-area-inset-bottom, 0px)) 10px !important;
                overflow-y: auto !important;
                -webkit-overflow-scrolling: touch !important;
            }
            .modal-overlay > .modal-content,
            .modal-overlay > div {
                width: 100% !important; max-width: 100% !important;
                min-height: auto !important; max-height: none !important;
                height: auto !important;
                margin: 0 auto !important; padding: 16px 14px 20px 14px !important;
                border-radius: 12px !important; overflow: visible !important;
                box-sizing: border-box !important; font-size: 13.5px !important;
            }
            .modal-overlay h2 { font-size: 17px !important; line-height: 1.3 !important; margin: 0 0 10px 0 !important; }
            .modal-overlay h3 { font-size: 14.5px !important; line-height: 1.3 !important; margin: 0 0 8px 0 !important; }
            .modal-overlay p { font-size: 12.5px !important; line-height: 1.4 !important; margin-bottom: 10px !important; }
            .modal-overlay .form-box { margin-bottom: 12px !important; }
            .modal-overlay .form-box label, .modal-overlay label { font-size: 12.5px !important; margin-bottom: 5px !important; display: block !important; }
            .modal-overlay input, .modal-overlay select, .modal-overlay textarea {
                font-size: 16px !important; padding: 10px 12px !important;
                min-height: 44px !important; border-radius: 8px !important; box-sizing: border-box !important;
            }
            .modal-overlay input.promo-input {
                width: 72px !important; min-width: 72px !important;
                padding: 8px 4px !important; text-align: center !important;
            }
            .modal-overlay input[type="date"] { font-size: 13.5px !important; padding: 8px 8px !important; }
            .modal-overlay button {
                font-size: 13.5px !important; padding: 11px 12px !important;
                min-height: 44px !important; border-radius: 8px !important; line-height: 1.25 !important;
            }

            /* Checkout Modal Buttons Wrap Cleanly on Narrow Phones */
            #${CFG.reviewModalId} > .modal-content > div:last-child {
                display: flex !important; flex-wrap: wrap !important; gap: 8px !important;
            }
            #${CFG.reviewModalId} > .modal-content > div:last-child button {
                flex: 1 1 45% !important;
            }
            #${CFG.reviewModalId} > .modal-content > div:last-child button:last-child {
                flex: 1 1 100% !important; min-height: 48px !important; font-size: 14.5px !important;
            }

            /* History Modal Tab Buttons Fit Cleanly on Narrow Phones */
            #${CFG.historyModalId} button[onclick*="renderHistoryList"] {
                flex: 1 1 22% !important; min-width: 0 !important;
                padding: 8px 4px !important; font-size: 11.5px !important;
                min-height: 38px !important; white-space: nowrap !important;
            }

            /* Numpad Modal 3-Column Grid Protection */
            #numpad-modal .numpad-grid,
            #numpad-modal div[style*="grid-template-columns"] {
                display: grid !important;
                grid-template-columns: repeat(3, 1fr) !important;
                gap: 8px !important;
            }
            #numpad-modal button { min-height: 48px !important; font-size: 18px !important; }

            /* Shift Report Modal: Pinned Header + Scrollable Middle + Pinned Footer */
            #${CFG.shiftModalId} {
                position: fixed !important;
                top: 0 !important;
                right: 0 !important;
                bottom: 0 !important;
                left: 0 !important;
                width: 100% !important;
                height: auto !important;
                max-height: 100% !important;
                padding: 8px !important;
                align-items: stretch !important;
                justify-content: center !important;
                overflow: hidden !important;
                box-sizing: border-box !important;
            }
            #${CFG.shiftModalId}.hidden {
                display: none !important;
            }
            #${CFG.shiftModalId} > .modal-content,
            #${CFG.shiftModalId} > div {
                display: flex !important;
                flex-direction: column !important;
                width: 100% !important;
                max-width: 100% !important;
                height: 100% !important;
                max-height: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow: hidden !important;
                border-radius: 12px !important;
                box-sizing: border-box !important;
            }
            #${CFG.shiftModalId} .mob-shift-header {
                flex: 0 0 auto !important;
                padding: 12px 14px !important;
                margin: 0 !important;
                background: #2c3e50 !important;
                color: #ffffff !important;
                font-size: 16px !important;
                border-bottom: 1px solid #1a252f !important;
            }
            #${CFG.shiftModalId} #mob-shift-scroll-body {
                flex: 1 1 auto !important;
                min-height: 0 !important;
                overflow-y: auto !important;
                -webkit-overflow-scrolling: touch !important;
                overscroll-behavior: contain !important;
                touch-action: pan-y !important;
                padding: 10px 12px 24px 12px !important;
            }
            #${CFG.shiftModalId} .stats-grid {
                display: grid !important; grid-template-columns: 1fr !important; gap: 6px !important;
                background: #f8f9fa !important; padding: 10px 12px !important;
                border-radius: 8px !important; border: 1px solid #e2e8f0 !important; margin-bottom: 10px !important;
            }
            #${CFG.shiftModalId} .stat-box {
                display: flex !important; justify-content: space-between !important; align-items: center !important;
                padding: 4px 0 !important; border-bottom: 1px dashed #e2e8f0 !important; text-align: left !important;
            }
            #${CFG.shiftModalId} .stat-box:last-child { border-bottom: none !important; }
            #${CFG.shiftModalId} .stat-label { font-size: 12px !important; margin: 0 !important; }
            #${CFG.shiftModalId} .stat-value { font-size: 13.5px !important; font-weight: bold !important; }
            #${CFG.shiftModalId} div[style*="grid-template-columns"]:not(.stats-grid) {
                display: grid !important; grid-template-columns: 1fr !important; gap: 10px !important; margin-bottom: 10px !important;
            }
            #${CFG.shiftModalId} .revenue-breakdown {
                padding: 11px 12px !important; margin-bottom: 10px !important; border-radius: 8px !important;
            }
            #${CFG.shiftModalId} .revenue-row {
                font-size: 13px !important; padding: 6px 0 !important; gap: 10px !important;
                display: flex !important; justify-content: space-between !important; align-items: center !important;
            }
            #${CFG.shiftModalId} .revenue-row span:last-child,
            #${CFG.shiftModalId} .revenue-row strong:last-child { white-space: nowrap !important; flex-shrink: 0 !important; }
            #${CFG.shiftModalId} #sd-food,
            #${CFG.shiftModalId} #sd-categories {
                max-height: none !important; overflow: visible !important; font-size: 13px !important; line-height: 1.45 !important;
            }
            #${CFG.shiftModalId} .mob-shift-footer {
                flex: 0 0 auto !important;
                position: static !important;
                display: flex !important;
                flex-wrap: wrap !important;
                gap: 8px !important;
                margin: 0 !important;
                padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px)) 12px !important;
                background: #ffffff !important;
                border-top: 1px solid #dcdde1 !important;
                box-shadow: 0 -3px 10px rgba(0,0,0,0.06) !important;
            }
            #${CFG.shiftModalId} .mob-shift-footer button {
                flex: 1 1 46% !important; white-space: nowrap !important; padding: 11px 10px !important; min-height: 42px !important;
            }
            #${CFG.shiftModalId} #${CFG.endShiftBtnId} {
                flex: 1 1 100% !important; width: 100% !important; font-size: 14px !important;
                font-weight: bold !important; min-height: 46px !important; margin-top: 2px !important;
            }

            /* History Lists */
            #${CFG.historyContainerId} { max-height: 52dvh !important; }
            .history-row { padding: 10px !important; font-size: 13px !important; flex-wrap: wrap !important; gap: 6px !important; }
            .history-row > div:last-child { width: 100% !important; display: flex !important; flex-wrap: wrap !important; justify-content: flex-start !important; gap: 6px !important; text-align: left !important; }
            .history-row button { padding: 7px 10px !important; font-size: 12px !important; min-height: 36px !important; }
        }
    `;
    document.head.appendChild(style);

    const custInputSection = document.getElementById("customer-input-section");
    const cartItems = document.getElementById(CFG.cartItemsId);
    const productGrid = document.getElementById(CFG.productGridId);
    const posScreen = document.getElementById(CFG.posScreenId);
    if (!cartItems || !productGrid) return;

    // Deterministically locate Left Panel, Right Panel, and Main Workspace
    let leftPanel = productGrid;
    while (leftPanel && leftPanel.parentElement && !leftPanel.parentElement.contains(cartItems)) {
        leftPanel = leftPanel.parentElement;
    }
    let rightPanel = cartItems;
    while (rightPanel && rightPanel.parentElement && !rightPanel.parentElement.contains(productGrid)) {
        rightPanel = rightPanel.parentElement;
    }
    const mainWorkspace = leftPanel ? leftPanel.parentElement : null;
    if (!leftPanel || !rightPanel || !mainWorkspace) return;

    window.mobLeftPanelEl = leftPanel;
    window.mobRightPanelEl = rightPanel;

    mainWorkspace.classList.add("mob-main-workspace");
    leftPanel.classList.add("mob-left-panel");
    rightPanel.classList.add("mob-right-panel");

    // Unlock scroll on every intermediate wrapper between productGrid/cartItems and posScreen
    [productGrid, cartItems, custInputSection].forEach(el => {
        let curr = el ? el.parentElement : null;
        while (curr && curr !== posScreen && curr !== document.body) {
            curr.classList.add("mob-scroll-unlock");
            curr = curr.parentElement;
        }
    });

    if (productGrid.parentElement !== leftPanel) {
        productGrid.parentElement.classList.add("mob-menu-wrapper");
    }

    const commandBar = document.getElementById("command-bar") || (custInputSection ? custInputSection.parentElement : null);
    if (commandBar && commandBar !== leftPanel) {
        commandBar.classList.add("mob-command-bar");
    }

    // Mark desktop cart footer so Step 3 hides only the desktop footer bar
    const totalEl = document.getElementById("cart-grand-total") || document.getElementById("cart-total");
    if (totalEl) {
        let footerBlock = totalEl;
        while (footerBlock && footerBlock.parentElement !== rightPanel) {
            footerBlock = footerBlock.parentElement;
        }
        if (footerBlock && footerBlock !== cartItems) {
            footerBlock.classList.add("mob-cart-desktop-footer");
        }
    }

    const tabNewOrder = document.getElementById("tab-new-order");
    if (tabNewOrder && tabNewOrder.parentElement) {
        tabNewOrder.parentElement.classList.add("mob-main-tabs-bar");
    }

    // 1. Inject 4-Step Wizard Bar
    const stepper = document.createElement("div");
    stepper.id = "mobile-wizard-stepper";
    stepper.innerHTML = `
        <div class="mob-step-pill active" id="mob-pill-1" onclick="window.setMobilePosStep(1)">1. Pelanggan</div>
        <div class="mob-step-pill" id="mob-pill-2" onclick="window.setMobilePosStep(2)">2. Menu</div>
        <div class="mob-step-pill" id="mob-pill-3" onclick="window.setMobilePosStep(3)">3. Keranjang</div>
        <div class="mob-step-pill" id="mob-pill-4" onclick="window.reviewOrder()">4. Bayar</div>
    `;
    mainWorkspace.parentNode.insertBefore(stepper, mainWorkspace);

    // 2. Compact 2-Row Top Bar + [☰ Menu] Toggle Button + Permanent Top-Right Koin Button
    const cashierEl = document.getElementById("display-cashier");
    const topBar = document.getElementById("top-bar") || (cashierEl ? cashierEl.closest(".top-bar, header, #pos-screen > div") : null);
    const koinBtn = document.getElementById("btn-koin-top");
    const koinOrigParent = koinBtn ? koinBtn.parentElement : null;
    const koinOrigNext = koinBtn ? koinBtn.nextSibling : null;

    if (topBar) {
        topBar.classList.add("mob-top-bar");
        const topRow1 = topBar.children[0];
        let topRow2 = topBar.children[1];
        if (!topRow2) {
            topRow2 = document.createElement("div");
            topBar.appendChild(topRow2);
        }
        topRow2.classList.add("mob-top-row2");

        // Group network dot & status text on their own clean line above Row 2 buttons
        const netDot = document.getElementById("network-dot");
        const netTxt = document.getElementById("network-text");
        if (netDot && netTxt && !document.getElementById("mob-status-line")) {
            const statusLine = document.createElement("div");
            statusLine.id = "mob-status-line";
            statusLine.className = "mob-status-line";
            topRow2.insertBefore(statusLine, topRow2.firstChild);
            statusLine.appendChild(netDot);
            statusLine.appendChild(netTxt);
        }

        // Gather ALL action buttons across topBar into topRow2 so none are ever hidden in extra containers
        Array.from(topBar.querySelectorAll("button")).forEach(btn => {
            if (btn.id !== "mob-menu-toggle-btn" && btn.id !== "btn-koin-top" && btn.parentElement !== topRow2) {
                topRow2.appendChild(btn);
            }
        });

        if (topRow1 && !document.getElementById("mob-menu-toggle-btn")) {
            const toggleBtn = document.createElement("button");
            toggleBtn.type = "button";
            toggleBtn.id = "mob-menu-toggle-btn";
            toggleBtn.className = "btn-top";
            toggleBtn.innerText = "☰ Menu";
            toggleBtn.onclick = (ev) => { ev.stopPropagation(); window.toggleMobileTopMenu(); };
            topRow1.appendChild(toggleBtn);
        }

        const syncTopBarPlacement = () => {
            if (!topRow1 || !koinBtn) return;
            if (window.innerWidth <= 768) {
                if (koinBtn.parentNode !== topRow1) {
                    topRow1.appendChild(koinBtn);
                }
            } else if (koinOrigParent && koinBtn.parentNode !== koinOrigParent) {
                koinOrigParent.insertBefore(koinBtn, koinOrigNext);
            }
        };
        syncTopBarPlacement();
        window.addEventListener("resize", syncTopBarPlacement);
    }

    window.refreshMobileTopBarLayout = function() {
        const pinnedKeywords = Array.isArray(window.mobilePinnedButtons)
            ? window.mobilePinnedButtons
            : CFG.defaultPinnedKeywords;

        const isPinnedBtn = (btn) => {
            if (!btn || btn.id === "mob-menu-toggle-btn" || btn.id === "btn-koin-top") return true;
            let clean = String(btn.innerText || "").toLowerCase().trim();
            return pinnedKeywords.some(kw => kw && (clean.includes(kw) || (btn.id && btn.id.toLowerCase().includes(kw))));
        };

        const row2 = document.querySelector(".mob-top-bar .mob-top-row2");
        if (row2) {
            const btns = Array.from(row2.querySelectorAll("button")).filter(b => b.id !== "mob-menu-toggle-btn" && b.id !== "btn-koin-top");
            const pinnedBtns = [], extraBtns = [];
            btns.forEach(btn => {
                if (isPinnedBtn(btn)) { btn.classList.remove("mob-collapsible-btn"); pinnedBtns.push(btn); }
                else { btn.classList.add("mob-collapsible-btn"); extraBtns.push(btn); }
            });
            pinnedBtns.forEach(btn => row2.appendChild(btn));
            extraBtns.forEach(btn => row2.appendChild(btn));
        }
    };

    window.syncMobileMenuToggleBtn = function() {
        const btn = document.getElementById("mob-menu-toggle-btn");
        if (btn) btn.innerText = document.body.classList.contains("mob-header-collapsed") ? "☰ Menu" : "▲ Tutup";
    };

    window.toggleMobileTopMenu = function() {
        document.body.classList.toggle("mob-header-collapsed");
        window.syncMobileMenuToggleBtn();
    };

    // 3. Login Screen Scroll Lock Sync
    const syncLoginLockClass = () => {
        const loginEl = document.getElementById(CFG.loginScreenId);
        const isLoginVisible = loginEl && !loginEl.classList.contains("hidden");
        document.documentElement.classList.toggle("mob-login-html", !!isLoginVisible);
        document.body.classList.toggle("mob-login-open", !!isLoginVisible);
    };
    syncLoginLockClass();
    const loginElObs = document.getElementById(CFG.loginScreenId);
    if (loginElObs) new MutationObserver(syncLoginLockClass).observe(loginElObs, { attributes: true, attributeFilter: ["class"] });

    new MutationObserver(() => {
        if (window.syncMobileMenuToggleBtn) window.syncMobileMenuToggleBtn();
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    document.body.classList.add("mob-header-collapsed");
    window.refreshMobileTopBarLayout();
    window.syncMobileMenuToggleBtn();

    // 4. Relocate Queue Tabs (Antrean 1-3) Above Stepper on Mobile
    const firstAntreanBtn = document.querySelector(".antrean-btn");
    const cartTabBar = firstAntreanBtn ? firstAntreanBtn.parentElement : null;
    const cartTabOrigParent = cartTabBar ? cartTabBar.parentElement : null;
    const cartTabOrigNext = cartTabBar ? cartTabBar.nextSibling : null;
    if (cartTabBar) {
        cartTabBar.classList.add("mob-cart-tab-bar");
        const syncCartTabPlacement = () => {
            if (window.innerWidth <= 768) {
                if (cartTabBar.parentNode !== mainWorkspace.parentNode) mainWorkspace.parentNode.insertBefore(cartTabBar, stepper);
            } else if (cartTabOrigParent && cartTabBar.parentNode !== cartTabOrigParent) {
                cartTabOrigParent.insertBefore(cartTabBar, cartTabOrigNext);
            }
            window.syncMobilePanelVisibility();
        };
        syncCartTabPlacement();
        window.addEventListener("resize", syncCartTabPlacement);
    }

    // 5. Step Navigation Bars & Sticky Footers
    const activeBanner = document.getElementById(CFG.activeBannerId);
    if (activeBanner) {
        const nextBar = document.createElement("div");
        nextBar.id = "mobile-step1-nextbar";
        nextBar.innerHTML = `<button type="button" onclick="window.setMobilePosStep(2)" style="width:100%; background:#27ae60; color:white; border:none; padding:13px; border-radius:8px; font-weight:bold; font-size:15px; cursor:pointer;">Lanjut Pilih Menu ➔</button>`;
        activeBanner.appendChild(nextBar);
    }

    const step2CustBar = document.createElement("div");
    step2CustBar.id = "mobile-step2-custbar";
    step2CustBar.innerHTML = `
        <span id="mob-s2-cust" style="font-weight:bold; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">👤 Pelanggan</span>
        <button type="button" onclick="window.setMobilePosStep(1)" style="background:#2980b9; color:white; border:none; padding:5px 10px; border-radius:5px; font-weight:bold; font-size:11.5px; cursor:pointer; flex-shrink:0;">Ganti / Detail</button>
    `;
    if (commandBar && commandBar !== leftPanel) {
        commandBar.appendChild(step2CustBar);
    } else {
        leftPanel.insertBefore(step2CustBar, leftPanel.firstChild);
    }

    const step2Footer = document.createElement("div");
    step2Footer.id = "mobile-step2-footer";
    step2Footer.innerHTML = `
        <div>
            <div id="mob-f2-count" style="font-size:12px; color:#bdc3c7;">0 Item dipilih</div>
            <div id="mob-f2-total" style="font-size:17px; font-weight:bold; color:#2ecc71;">Rp 0</div>
        </div>
        <button type="button" id="mob-f2-next-btn" onclick="window.goToMobileCartStep()" style="background:#27ae60; color:white; border:none; padding:12px 18px; border-radius:8px; font-weight:bold; font-size:14px; cursor:pointer;">Keranjang ➔</button>
    `;
    document.body.appendChild(step2Footer);

    const step3EmptyBar = document.createElement("div");
    step3EmptyBar.id = "mobile-step3-emptybar";
    step3EmptyBar.innerHTML = `
        <div style="text-align:center; padding:30px 15px; background:#fff; border-radius:10px; border:1px dashed #bdc3c7;">
            <div style="font-size:14px; color:#7f8c8d; margin-bottom:12px;">Keranjang masih kosong.</div>
            <button type="button" onclick="window.setMobilePosStep(2)" style="background:#3498db; color:white; border:none; padding:11px 18px; border-radius:8px; font-weight:bold; font-size:14px; cursor:pointer;">⬅ Kembali Pilih Menu</button>
        </div>
    `;
    cartItems.parentNode.insertBefore(step3EmptyBar, cartItems.nextSibling);

    const step3Footer = document.createElement("div");
    step3Footer.id = "mobile-step3-footer";
    step3Footer.innerHTML = `
        <div>
            <div style="font-size:11px; color:#bdc3c7;">Total Keranjang</div>
            <div id="mob-f3-total" style="font-size:17px; font-weight:bold; color:#2ecc71;">Rp 0</div>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
            <button type="button" onclick="window.clearCart()" style="background:#e74c3c; color:white; border:none; padding:12px; border-radius:8px; font-weight:bold; font-size:13px; cursor:pointer;">🗑️ Hapus</button>
            <button type="button" id="mob-f3-pay-btn" onclick="window.reviewOrder()" style="background:#27ae60; color:white; border:none; padding:12px 18px; border-radius:8px; font-weight:bold; font-size:14px; cursor:pointer;">Lanjut Bayar ➔</button>
        </div>
    `;
    document.body.appendChild(step3Footer);

    const step3Header = document.createElement("div");
    step3Header.id = "mobile-step3-header";
    step3Header.innerHTML = `
        <button type="button" onclick="window.setMobilePosStep(2)" style="background:#3498db; color:white; border:none; padding:8px 12px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">⬅ Tambah Menu</button>
        <div id="mob-s3-cust" style="font-size:13px; font-weight:bold; color:#2c3e50; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">👤 Pelanggan</div>
    `;
    rightPanel.insertBefore(step3Header, rightPanel.firstChild);

    // 6. Wrap Shift Report Middle Sections into a Dedicated Scrollable Container
    const shiftModal = document.getElementById(CFG.shiftModalId);
    if (shiftModal) {
        const modalCard = shiftModal.querySelector(".modal-content") || shiftModal.firstElementChild;
        if (modalCard && !document.getElementById("mob-shift-scroll-body")) {
            const children = Array.from(modalCard.children);
            if (children.length >= 3) {
                const headerEl = children[0];
                const footerEl = children[children.length - 1];
                const middleEls = children.slice(1, children.length - 1);

                headerEl.classList.add("mob-shift-header");
                footerEl.classList.add("mob-shift-footer");

                const scrollBody = document.createElement("div");
                scrollBody.id = "mob-shift-scroll-body";
                middleEls.forEach(el => scrollBody.appendChild(el));

                modalCard.insertBefore(scrollBody, footerEl);
            } else if (children.length === 2) {
                const headerEl = children[0];
                const bodyEl = children[1];
                headerEl.classList.add("mob-shift-header");
                bodyEl.id = "mob-shift-scroll-body";

                const lastChildInBody = bodyEl.lastElementChild;
                if (lastChildInBody && lastChildInBody.querySelector("button")) {
                    lastChildInBody.classList.add("mob-shift-footer");
                    modalCard.appendChild(lastChildInBody);
                }
            }
        }
    }

    window.setMobilePosStep(1);
};

window.syncMobilePanelVisibility = function() {
    const lp = window.mobLeftPanelEl;
    const rp = window.mobRightPanelEl;
    if (!lp || !rp) return;

    if (window.innerWidth > 768) {
        lp.classList.remove("mob-hidden-panel");
        rp.classList.remove("mob-hidden-panel");
        return;
    }

    const step = window.mobilePosStep || 1;
    if (step === 1 || step === 2) {
        lp.classList.remove("mob-hidden-panel");
        rp.classList.add("mob-hidden-panel");
    } else if (step === 3) {
        lp.classList.add("mob-hidden-panel");
        rp.classList.remove("mob-hidden-panel");
    }
};

window.goToMobileCartStep = function() {
    if (!currentCart || currentCart.length === 0) {
        return alert("Keranjang masih kosong! Silakan pilih menu terlebih dahulu.");
    }
    window.setMobilePosStep(3);
};

window.setMobilePosStep = function(step) {
    if (step >= 2 && isMenuLocked) step = 1;
    if (step >= 2) document.body.classList.add("mob-header-collapsed");
    window.mobilePosStep = step;
    if (typeof antreans !== "undefined" && antreans[currentAntreanIndex]) {
        antreans[currentAntreanIndex].mobileStep = step;
    }

    document.body.classList.remove("mob-step-1", "mob-step-2", "mob-step-3");
    document.body.classList.add("mob-step-" + step);
    window.syncMobilePanelVisibility();

    for (let i = 1; i <= 4; i++) {
        const pill = document.getElementById("mob-pill-" + i);
        if (!pill) continue;
        pill.classList.remove("active", "done");
        if (i === step) pill.classList.add("active");
        else if (i < step) pill.classList.add("done");
    }

    const prof = activeCustomerProfile;
    const cName = (prof && prof.name) || document.getElementById(window.MOBILE_POS_CONFIG.custNameId)?.value || "Walk-in";
    const s2Cust = document.getElementById("mob-s2-cust");
    if (s2Cust) s2Cust.innerText = "👤 " + cName;
    const s3Cust = document.getElementById("mob-s3-cust");
    if (s3Cust) s3Cust.innerText = "👤 " + cName;

    window.scrollTo({ top: 0, behavior: "smooth" });
};
