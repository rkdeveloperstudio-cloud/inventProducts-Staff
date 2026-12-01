
"use strict";

const CACHE_NAME = "inventory-pwa-v5";

const APP_FILES = [
    "./",
    "./index.html",
    "./app.js",
    "./manifest.json"
];


// =====================================================
// INSTALL
// =====================================================

self.addEventListener("install", event => {

    event.waitUntil(

        caches.open(CACHE_NAME).then(async cache => {

            await cache.addAll(APP_FILES);

        })

    );

    self.skipWaiting();

});


// =====================================================
// ACTIVATE
// =====================================================

self.addEventListener("activate", event => {

    event.waitUntil(

        caches.keys().then(async keys => {

            await Promise.all(

                keys.map(async key => {

                    if (
                        key.startsWith("inventory-pwa-") &&
                        key !== CACHE_NAME
                    ) {

                        await caches.delete(key);
                    }

                })

            );

        })

    );

    self.clients.claim();

});


// =====================================================
// NETWORK FIRST
// =====================================================

async function networkFirst(request, fallbackUrl) {

    const cache = await caches.open(CACHE_NAME);

    try {

        const response = await fetch(request);

        if (response.ok) {

            await cache.put(
                request,
                response.clone()
            );

        }

        return response;

    } catch (error) {

        const cached = await caches.match(request);

        if (cached) {

            return cached;
        }

        if (fallbackUrl) {

            const fallback = await caches.match(
                fallbackUrl
            );

            if (fallback) {

                return fallback;
            }
        }

        return new Response(
            "Application resource unavailable offline.",
            {
                status: 503,
                headers: {
                    "Content-Type": "text/plain"
                }
            }
        );

    }

}


// =====================================================
// CACHE FIRST
// =====================================================

async function cacheFirst(request) {

    const cached = await caches.match(request);

    if (cached) {

        return cached;
    }

    try {

        const response = await fetch(request);

        if (
            response.ok ||
            response.type === "opaque"
        ) {

            const cache = await caches.open(CACHE_NAME);

            await cache.put(
                request,
                response.clone()
            );

        }

        return response;

    } catch (error) {

        return new Response(
            "Resource unavailable offline.",
            {
                status: 503,
                headers: {
                    "Content-Type": "text/plain"
                }
            }
        );

    }

}


// =====================================================
// FETCH
// =====================================================

self.addEventListener("fetch", event => {

    const request = event.request;

    const url = new URL(request.url);


    // Only GET requests are cached.

    if (request.method !== "GET") {

        return;
    }


    // Supabase must always use network.
    // Local searches do not make Supabase requests.

    if (
        url.hostname.endsWith(".supabase.co")
    ) {

        return;
    }


    // PAGE NAVIGATION

    if (request.mode === "navigate") {

        const appUrl = new URL(
            "./index.html",
            self.registration.scope
        ).href;

        event.respondWith(

            networkFirst(
                request,
                appUrl
            )

        );

        return;
    }


    // EXTERNAL LIBRARIES
    // Includes ZXing from unpkg.com.

    if (url.origin !== self.location.origin) {

        if (
            request.destination === "script" ||
            request.destination === "style" ||
            request.destination === "image"
        ) {

            event.respondWith(
                cacheFirst(request)
            );

        }

        return;
    }


    // LOCAL APPLICATION FILES

    if (
        request.destination === "script" ||
        request.destination === "style" ||
        request.destination === "image" ||
        request.destination === "manifest"
    ) {

        event.respondWith(

            networkFirst(request)

        );

        return;
    }


    // OTHER REQUESTS

    event.respondWith(

        networkFirst(request)

    );

});
