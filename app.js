
"use strict";

console.log("Inventory PWA Loaded");


// =====================================================
// 1. SUPABASE CONFIGURATION
// =====================================================

const SUPABASE_URL =
    "https://zswoqjzlmudgjbwiczgd.supabase.co";

const SUPABASE_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpzd29xanpsbXVkZ2pid2ljemdkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzMDY5MzcsImV4cCI6MjEwNDg4MjkzN30.bT28_Y1RuEfkdhmN_kmA5ZXi_a9i-fKkT1iOYglhLUk";


// =====================================================
// 2. DATABASE CONFIGURATION
// =====================================================

const DB_NAME = "InventoryDB";
const DB_VERSION = 2;

const PAGE_SIZE = 500;
const MAX_SEARCH_RESULTS = 100;


// =====================================================
// 3. GLOBAL VARIABLES
// =====================================================

let db = null;
let codeReader = null;

let appAuthorized = false;
let syncRunning = false;
let scanHandled = false;


// =====================================================
// 4. SUPABASE REQUEST HEADERS
// =====================================================

function getSupabaseHeaders(extraHeaders = {}) {

    return {

        apikey: SUPABASE_KEY,

        Authorization: "Bearer " + SUPABASE_KEY,

        ...extraHeaders

    };

}


// =====================================================
// 5. DEVICE ID
// =====================================================

function getDeviceId() {

    let id = localStorage.getItem("device_id");

    if (!id) {

        if (
            window.crypto &&
            typeof window.crypto.randomUUID === "function"
        ) {

            id = window.crypto.randomUUID();

        } else {

            const bytes = new Uint8Array(16);

            crypto.getRandomValues(bytes);

            id = Array.from(bytes)
                .map(b => b.toString(16).padStart(2, "0"))
                .join("");

        }

        localStorage.setItem("device_id", id);

    }

    return id;

}


// =====================================================
// 6. DEVICE AUTHORIZATION
// =====================================================

async function checkDeviceAuthorization() {

    const deviceId = getDeviceId();

    const deviceName = navigator.userAgent;

    const checkUrl =
        `${SUPABASE_URL}/rest/v1/authorized_devices` +
        `?device_id=eq.${encodeURIComponent(deviceId)}` +
        `&select=device_id,allowed`;


    // ---------------------------------------------
    // CHECK EXISTING DEVICE
    // ---------------------------------------------

    const response = await fetch(checkUrl, {

        method: "GET",

        headers: getSupabaseHeaders()

    });


    if (!response.ok) {

        const errorText = await response.text();

        console.error(
            "Supabase Authorization Error:",
            response.status,
            errorText
        );

        throw new Error(
            `Authorization failed (${response.status}): ${errorText}`
        );

    }


    const data = await response.json();


    // ---------------------------------------------
    // REGISTER NEW DEVICE
    // ---------------------------------------------

    if (!data || data.length === 0) {

        const insertResponse = await fetch(
            `${SUPABASE_URL}/rest/v1/authorized_devices`,
            {

                method: "POST",

                headers: getSupabaseHeaders({

                    "Content-Type": "application/json",

                    Prefer: "return=representation"

                }),

                body: JSON.stringify({

                    device_id: deviceId,

                    device_name: deviceName,

                    allowed: true

                })

            }
        );


        if (!insertResponse.ok) {

            const errorText = await insertResponse.text();

            console.error(
                "Device Registration Error:",
                insertResponse.status,
                errorText
            );

            throw new Error(
                `Device registration failed (${insertResponse.status}): ${errorText}`
            );

        }


        localStorage.setItem(
            "device_authorized",
            "true"
        );

        console.log("New device registered successfully.");

        return true;

    }


    // ---------------------------------------------
    // BLOCKED DEVICE
    // ---------------------------------------------

    if (data[0].allowed === false) {

        localStorage.removeItem(
            "device_authorized"
        );

        const error = new Error("Device blocked.");

        error.code = "DEVICE_BLOCKED";

        throw error;

    }


    // ---------------------------------------------
    // AUTHORIZED DEVICE
    // ---------------------------------------------

    localStorage.setItem(
        "device_authorized",
        "true"
    );

    console.log("Device authorization successful.");

    return true;

}


// =====================================================
// 7. APPLICATION INITIALIZATION
// =====================================================

window.addEventListener("load", async function () {

    const previouslyAuthorized =
        localStorage.getItem("device_authorized") === "true";


    // ---------------------------------------------
    // DEVICE AUTHORIZATION
    // ---------------------------------------------

    if (navigator.onLine) {

        try {

            await checkDeviceAuthorization();

            appAuthorized = true;

        } catch (error) {

            console.warn(
                "Authorization error:",
                error.message
            );


            if (error.code === "DEVICE_BLOCKED") {

                showAccessDenied();

                return;

            }


            if (!previouslyAuthorized) {

                document.body.textContent =
                    "Internet connection required for first-time authorization.";

                return;

            }


            // Previously authorized device:
            // Allow offline operation.

            appAuthorized = true;

            console.log(
                "Using previously authorized offline access."
            );

        }

    } else {

        if (!previouslyAuthorized) {

            document.body.textContent =
                "Connect to internet for first-time device authorization.";

            return;

        }

        appAuthorized = true;

        console.log(
            "Offline mode: previously authorized device."
        );

    }


    // ---------------------------------------------
    // INITIALIZE INDEXEDDB
    // ---------------------------------------------

    try {

        await initDB();

        console.log("IndexedDB Ready");

        await updateOfflineInfo();

    } catch (error) {

        console.error(
            "Database initialization failed:",
            error
        );

        const element =
            document.getElementById("offlineInfo");

        if (element) {

            element.textContent =
                "Local database initialization failed.";

        }

    }

});


// =====================================================
// 8. ACCESS DENIED
// =====================================================

function showAccessDenied() {

    appAuthorized = false;

    document.body.replaceChildren();

    const message = document.createElement("h2");

    message.textContent = "Access Denied";

    message.style.cssText =
        "text-align:center;margin-top:50%;color:white;";

    document.body.appendChild(message);

}


// =====================================================
// 9. INDEXEDDB INITIALIZATION
// =====================================================

function initDB() {

    return new Promise((resolve, reject) => {

        const request = indexedDB.open(
            DB_NAME,
            DB_VERSION
        );


        request.onupgradeneeded = function (event) {

            const database = event.target.result;


            // -------------------------------------
            // PRODUCTS STORE
            // -------------------------------------

            if (
                !database.objectStoreNames.contains("products")
            ) {

                const productStore =
                    database.createObjectStore(
                        "products",
                        {
                            keyPath: "barcode"
                        }
                    );

                productStore.createIndex(
                    "description",
                    "description",
                    {
                        unique: false
                    }
                );

            }


            // -------------------------------------
            // SETTINGS STORE
            // -------------------------------------

            if (
                !database.objectStoreNames.contains("settings")
            ) {

                database.createObjectStore(
                    "settings",
                    {
                        keyPath: "key"
                    }
                );

            }

        };


        request.onsuccess = function (event) {

            db = event.target.result;

            db.onversionchange = function () {

                db.close();

                db = null;

                console.warn(
                    "Database closed because another tab requested an upgrade."
                );

            };

            resolve(db);

        };


        request.onerror = function () {

            reject(request.error);

        };


        request.onblocked = function () {

            console.warn(
                "Database upgrade blocked by another open tab."
            );

        };

    });

}


// =====================================================
// 10. SAVE PRODUCTS INTO INDEXEDDB
// =====================================================

function saveProducts(products) {

    return new Promise((resolve, reject) => {

        if (!db) {

            reject(
                new Error("IndexedDB is not initialized.")
            );

            return;

        }


        const tx = db.transaction(
            "products",
            "readwrite"
        );

        const store = tx.objectStore("products");


        tx.oncomplete = function () {

            resolve();

        };


        tx.onerror = function () {

            reject(
                tx.error ||
                new Error("Product database transaction failed.")
            );

        };


        tx.onabort = function () {

            reject(
                tx.error ||
                new Error("Product database transaction aborted.")
            );

        };


        for (const product of products) {

            if (
                product.barcode === null ||
                product.barcode === undefined ||
                String(product.barcode).trim() === ""
            ) {

                tx.abort();

                reject(
                    new Error("Product barcode is empty.")
                );

                return;

            }


            const item = {

                barcode: String(product.barcode),

                description: String(
                    product.description || ""
                ),

                qty_on_hand: product.qty_on_hand,

                latest_purchase_date:
                    product.latest_purchase_date

            };


            store.put(item);

        }

    });

}


// =====================================================
// 11. MANUAL PRODUCT DOWNLOAD / SYNC
// =====================================================

async function downloadOfflineData() {

    if (!appAuthorized) {

        alert("Device is not authorized.");

        return;

    }


    if (!db) {

        alert("Local database is not ready.");

        return;

    }


    if (!navigator.onLine) {

        alert(
            "Internet connection required for synchronization."
        );

        return;

    }


    if (syncRunning) return;


    syncRunning = true;


    const button = document.querySelector(
        'button[onclick="downloadOfflineData()"]'
    );

    const status =
        document.getElementById("syncStatus");


    if (button) {

        button.disabled = true;

    }


    let totalDownloaded = 0;

    let expectedTotal = null;


    try {

        // -----------------------------------------
        // VERIFY DEVICE AUTHORIZATION
        // -----------------------------------------

        if (status) {

            status.textContent =
                "Checking device authorization...";

        }

        await checkDeviceAuthorization();


        // -----------------------------------------
        // CONNECT TO SUPABASE
        // -----------------------------------------

        if (status) {

            status.textContent =
                "Connecting to Supabase...";

        }


        let offset = 0;


        // -----------------------------------------
        // PAGINATED PRODUCT DOWNLOAD
        // -----------------------------------------

        while (true) {

            const url = new URL(
                `${SUPABASE_URL}/rest/v1/products`
            );


            url.searchParams.set(
                "select",
                "barcode,description,qty_on_hand,latest_purchase_date"
            );


            url.searchParams.set(
                "order",
                "barcode.asc"
            );


            const response = await fetch(url, {

                method: "GET",

                headers: getSupabaseHeaders({

                    "Range-Unit": "items",

                    "Range":
                        `${offset}-${offset + PAGE_SIZE - 1}`,

                    Prefer: "count=exact"

                })

            });


            // -------------------------------------
            // CHECK RESPONSE
            // -------------------------------------

            if (!response.ok) {

                const errorText = await response.text();

                throw new Error(
                    `Product download failed (${response.status}): ${errorText}`
                );

            }


            // -------------------------------------
            // READ TOTAL RECORD COUNT
            // -------------------------------------

            const contentRange =
                response.headers.get("Content-Range");


            if (contentRange) {

                const match =
                    contentRange.match(/\/(\d+)$/);

                if (match) {

                    expectedTotal = Number(match[1]);

                }

            }


            const products = await response.json();


            if (
                !Array.isArray(products) ||
                products.length === 0
            ) {

                break;

            }


            // -------------------------------------
            // SAVE CURRENT PAGE
            // -------------------------------------

            await saveProducts(products);


            totalDownloaded += products.length;

            offset += products.length;


            // -------------------------------------
            // UPDATE PROGRESS
            // -------------------------------------

            if (status) {

                if (expectedTotal !== null) {

                    status.textContent =
                        `Downloading: ${totalDownloaded.toLocaleString()} / ${expectedTotal.toLocaleString()}`;

                } else {

                    status.textContent =
                        `Downloaded: ${totalDownloaded.toLocaleString()} products`;

                }

            }


            // -------------------------------------
            // STOP WHEN ALL RECORDS ARE DOWNLOADED
            // -------------------------------------

            if (
                expectedTotal !== null &&
                offset >= expectedTotal
            ) {

                break;

            }


            // -------------------------------------
            // FALLBACK IF TOTAL COUNT IS UNAVAILABLE
            // -------------------------------------

            if (
                expectedTotal === null &&
                products.length < PAGE_SIZE
            ) {

                break;

            }

        }


        // -----------------------------------------
        // SAVE SYNCHRONIZATION INFORMATION
        // -----------------------------------------

        await saveSetting(
            "lastSync",
            new Date().toISOString()
        );


        await saveSetting(
            "lastDownloadedCount",
            totalDownloaded
        );


        // -----------------------------------------
        // SYNCHRONIZATION COMPLETED
        // -----------------------------------------

        if (status) {

            status.textContent =
                `✔ Synchronization completed: ${totalDownloaded.toLocaleString()} products`;

        }


        await updateOfflineInfo();


        console.log(
            "Synchronization completed:",
            totalDownloaded,
            "products"
        );


    } catch (error) {

        console.error(
            "Synchronization failed:",
            error
        );


        if (error.code === "DEVICE_BLOCKED") {

            showAccessDenied();

            if (status) {

                status.textContent = "Access Denied";

            }

            return;

        }


        if (status) {

            status.textContent =
                "❌ Sync failed: " + error.message;

        }


        alert(
            "Synchronization failed.\n\n" +
            error.message +
            "\n\nPreviously downloaded products are preserved."
        );

    } finally {

        syncRunning = false;

        if (button) {

            button.disabled = false;

        }

    }

}


// =====================================================
// 12. SAVE SETTINGS
// =====================================================

function saveSetting(key, value) {

    return new Promise((resolve, reject) => {

        if (!db) {

            reject(
                new Error("IndexedDB is not initialized.")
            );

            return;

        }


        const tx = db.transaction(
            "settings",
            "readwrite"
        );

        const store = tx.objectStore("settings");


        store.put({

            key: key,

            value: value

        });


        tx.oncomplete = function () {

            resolve();

        };


        tx.onerror = function () {

            reject(
                tx.error ||
                new Error("Failed to save setting.")
            );

        };


        tx.onabort = function () {

            reject(
                tx.error ||
                new Error("Settings transaction aborted.")
            );

        };

    });

}


// =====================================================
// 13. GET SETTINGS
// =====================================================

function getSetting(key) {

    return new Promise((resolve, reject) => {

        if (!db) {

            reject(
                new Error("IndexedDB is not initialized.")
            );

            return;

        }


        const tx = db.transaction(
            "settings",
            "readonly"
        );

        const request =
            tx.objectStore("settings").get(key);


        request.onsuccess = function () {

            resolve(
                request.result
                    ? request.result.value
                    : null
            );

        };


        request.onerror = function () {

            reject(request.error);

        };

    });

}


// =====================================================
// 14. UPDATE LOCAL DATABASE INFORMATION
// =====================================================

async function updateOfflineInfo() {

    if (!db) return;


    const element =
        document.getElementById("offlineInfo");


    if (!element) return;


    const count = await new Promise((resolve, reject) => {

        const tx = db.transaction(
            "products",
            "readonly"
        );

        const request =
            tx.objectStore("products").count();


        request.onsuccess = function () {

            resolve(request.result);

        };


        request.onerror = function () {

            reject(request.error);

        };

    });


    const lastSync = await getSetting("lastSync");


    element.textContent =
        `Local Products: ${count.toLocaleString()} | ` +
        `Last Sync: ${
            lastSync
                ? new Date(lastSync).toLocaleString()
                : "Never"
        }`;

}


// =====================================================
// 15. BARCODE SEARCH - LOCAL DATABASE ONLY
// =====================================================

async function searchByBarcode() {

    if (!db) {

        alert("Database not ready.");

        return;

    }


    const barcode = document
        .getElementById("barcodeBox")
        .value.trim();


    if (!barcode) return;


    const tx = db.transaction(
        "products",
        "readonly"
    );

    const store = tx.objectStore("products");

    const request = store.get(barcode);


    request.onsuccess = function () {

        const product = request.result;

        showResults(
            product ? [product] : []
        );

    };


    request.onerror = function () {

        console.error(request.error);

        alert("Barcode search failed.");

    };

}


// =====================================================
// 16. KEYWORD SEARCH - LOCAL DATABASE ONLY
// =====================================================

async function searchByKeyword() {

    if (!db) {

        alert("Database not ready.");

        return;

    }


    const keyword = document
        .getElementById("keywordBox")
        .value.trim()
        .toLowerCase();


    if (!keyword) return;


    const tx = db.transaction(
        "products",
        "readonly"
    );

    const store = tx.objectStore("products");

    const request = store.openCursor();


    const results = [];


    request.onsuccess = function (event) {

        const cursor = event.target.result;


        if (!cursor) {

            showResults(results);

            return;

        }


        const product = cursor.value;


        if (
            product.description &&
            String(product.description)
                .toLowerCase()
                .includes(keyword)
        ) {

            results.push(product);

        }


        if (
            results.length >= MAX_SEARCH_RESULTS
        ) {

            showResults(results);

            return;

        }


        cursor.continue();

    };


    request.onerror = function () {

        console.error(request.error);

        alert("Keyword search failed.");

    };

}


// =====================================================
// 17. DATE FORMAT
// =====================================================

function formatDate(value) {

    if (!value) return "-";


    const date = new Date(value);


    if (isNaN(date.getTime())) {

        return "-";

    }


    return date.toLocaleDateString(
        "en-GB",
        {

            day: "2-digit",

            month: "short",

            year: "numeric"

        }
    );

}


// =====================================================
// 18. DISPLAY SEARCH RESULTS
// =====================================================

function showResults(data) {

    const div = document.getElementById("results");

    if (!div) return;

    div.replaceChildren();


    if (!data || data.length === 0) {

        const message = document.createElement("p");

        message.textContent = "No results found.";

        div.appendChild(message);

        return;

    }


    data.forEach(product => {

        const card = document.createElement("div");

        card.className = "product";


        // -----------------------------------------
        // BARCODE
        // -----------------------------------------

        const barcode = document.createElement("div");

        barcode.style.cssText =
            "font-size:15px;font-weight:bold;color:#1565c0;";

        barcode.textContent =
            product.barcode || "";


        // -----------------------------------------
        // DESCRIPTION
        // -----------------------------------------

        const description = document.createElement("div");

        description.style.cssText =
            "font-size:18px;font-weight:bold;margin:8px 0;";

        description.textContent =
            product.description || "";


        // -----------------------------------------
        // SEPARATOR
        // -----------------------------------------

        const hr = document.createElement("hr");


        // -----------------------------------------
        // QUANTITY
        // -----------------------------------------

        const quantity = Number(
            product.qty_on_hand || 0
        );

        const safeQuantity =
            Number.isFinite(quantity) ? quantity : 0;


        const qtyColor =
            safeQuantity < 0 ? "red" :
            safeQuantity === 0 ? "gray" :
            "green";


        const qtyRow = document.createElement("div");

        const qtyLabel = document.createElement("b");

        qtyLabel.textContent = "Qty : ";


        const qtyValue = document.createElement("span");

        qtyValue.style.cssText =
            `color:${qtyColor};font-weight:bold;`;

        qtyValue.textContent =
            String(safeQuantity);


        qtyRow.append(
            qtyLabel,
            qtyValue
        );


        // -----------------------------------------
        // LATEST PURCHASE
        // -----------------------------------------

        const dateRow = document.createElement("div");

        const dateLabel = document.createElement("b");

        dateLabel.textContent = "Latest Purchase : ";


        const dateValue = document.createElement("span");

        dateValue.textContent =
            formatDate(product.latest_purchase_date);


        dateRow.append(
            dateLabel,
            dateValue
        );


        // -----------------------------------------
        // ADD CARD CONTENT
        // -----------------------------------------

        card.append(
            barcode,
            description,
            hr,
            qtyRow,
            dateRow
        );


        div.appendChild(card);

    });

}


// =====================================================
// 19. OPEN CAMERA SCANNER
// =====================================================

async function openScanner() {

    try {

        scanHandled = false;


        // -----------------------------------------
        // CHECK ZXING LIBRARY
        // -----------------------------------------

        if (!window.ZXing) {

            alert(
                "ZXing library is not available. " +
                "Connect to internet once and reload the PWA."
            );

            return;

        }


        // -----------------------------------------
        // CHECK CAMERA SUPPORT
        // -----------------------------------------

        if (
            !navigator.mediaDevices ||
            !navigator.mediaDevices.getUserMedia
        ) {

            alert(
                "Camera requires HTTPS and browser camera support."
            );

            return;

        }


        document.getElementById(
            "scannerContainer"
        ).style.display = "block";


        // -----------------------------------------
        // INITIALIZE ZXING
        // -----------------------------------------

        codeReader =
            new ZXing.BrowserMultiFormatReader();


        const devices =
            await codeReader.listVideoInputDevices();


        if (!devices.length) {

            alert("No camera found.");

            closeScanner();

            return;

        }


        // -----------------------------------------
        // FIND BACK CAMERA
        // -----------------------------------------

        const back = devices.find(device => {

            const label =
                device.label.toLowerCase();

            return (
                label.includes("back") ||
                label.includes("rear") ||
                label.includes("environment")
            );

        });


        const deviceId =
            back ? back.deviceId : devices[0].deviceId;


        // -----------------------------------------
        // START SCANNING
        // -----------------------------------------

        codeReader.decodeFromVideoDevice(

            deviceId,

            "scannerVideo",

            (result, error) => {

                if (result && !scanHandled) {

                    scanHandled = true;


                    document.getElementById(
                        "barcodeBox"
                    ).value = result.text;


                    closeScanner();

                    searchByBarcode();

                }

            }

        );

    } catch (error) {

        console.error(
            "Camera error:",
            error
        );

        alert(
            "Camera error: " + error.message
        );

        closeScanner();

    }

}


// =====================================================
// 20. CLOSE CAMERA SCANNER
// =====================================================

function closeScanner() {

    if (codeReader) {

        codeReader.reset();

        codeReader = null;

    }


    const scanner =
        document.getElementById("scannerContainer");


    if (scanner) {

        scanner.style.display = "none";

    }

}
