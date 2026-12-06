// Font handling. Every font used by a project is registered through the
// FontFace API, so the same font file drives the screen, text measuring,
// SVG export and the PDF. "Built-in" fonts are mapped to metric-compatible
// open fonts served from CDNs, which makes output independent of the OS.
(function(CG) {
    'use strict';

    const OPEN_FONTS = {
        gelasio: { label: 'Gelasio', url: 'https://fonts.gstatic.com/s/gelasio/v14/cIfiMaFfvUQxTTqS3iKJkLGbI41wQL8Ilycs.ttf' },
        arimo:   { label: 'Arimo',   url: 'https://fonts.gstatic.com/s/arimo/v36/P5sfzZCDf9_T_3cV7NCUECyoxNk37cxsBw.ttf' },
        tinos:   { label: 'Tinos',   url: 'https://fonts.gstatic.com/s/tinos/v26/buE4poGnedXvwgX8.ttf' },
        p052:    { label: 'P052',    url: 'https://cdn.jsdelivr.net/gh/ArtifexSoftware/urw-base35-fonts@20200910/fonts/P052-Roman.otf' }
    };

    // Font names stored in projects -> open replacement.
    const BUILTIN = {
        'Georgia': 'gelasio',
        'Arial': 'arimo',
        'Helvetica': 'arimo',
        'Times New Roman': 'tinos',
        'Times': 'tinos',
        'Palatino Linotype': 'p052',
        'Palatino': 'p052'
    };

    // Replacement for names that are neither built-in nor project fonts.
    const FALLBACK = 'Times New Roman';

    const fileCache = new Map();
    const projectFonts = new Map();     // family name -> loaded FontRef with an embedded file
    const faceCache = new Map();

    function fetchOpenFont(key) {
        if (!fileCache.has(key)) {
            const promise = fetch(OPEN_FONTS[key].url)
                .then(response => {
                    if (!response.ok)
                        throw new Error('HTTP ' + response.status);
                    return response.arrayBuffer();
                })
                .then(buffer => new Uint8Array(buffer));
            promise.catch(() => fileCache.delete(key));
            fileCache.set(key, promise);
        }
        return fileCache.get(key);
    }

    function registerFace(family, cacheKey, getBytes) {
        if (!faceCache.has(cacheKey)) {
            // Only the browser copy is repaired; stored and PDF-embedded bytes stay original.
            const promise = getBytes().then(bytes => {
                const face = new FontFace(family, CG.fontRepair.forBrowser(bytes));
                return face.load().then(() => {
                    document.fonts.add(face);
                    return face;
                });
            });
            promise.catch(() => faceCache.delete(cacheKey));
            faceCache.set(cacheKey, promise);
        }
        return faceCache.get(cacheKey);
    }

    function isBuiltIn(name) {
        return Object.prototype.hasOwnProperty.call(BUILTIN, name);
    }

    function loadBuiltIn(name) {
        const key = BUILTIN[isBuiltIn(name) ? name : FALLBACK];
        return registerFace(name, 'builtin:' + name, () => fetchOpenFont(key));
    }

    // Picks the @font-face of a stylesheet that covers Latin text.
    function pickFontFaceURL(css, baseURL) {
        const faces = Array.from(css.matchAll(/@font-face\s*{([^}]*)}/g), match => match[1]);
        const face = faces.find(body => !/unicode-range/i.test(body)) ||
                     faces.find(body => /unicode-range\s*:[^;]*U\+0000/i.test(body)) ||
                     faces[0];
        const src = face && /url\(\s*(['"]?)([^'")]+)\1\s*\)/.exec(face);
        if (!src)
            throw new Error('No @font-face found in ' + baseURL);
        return new URL(src[2], baseURL).href;
    }

    // Downloads a remote font (font file or stylesheet) and embeds it.
    async function fetchRemoteFont(url) {
        const response = await fetch(url);
        if (!response.ok)
            throw new Error('HTTP ' + response.status + ' for ' + url);

        const type = response.headers.get('content-type') || '';
        if (/css/i.test(type) || (!/font|octet-stream/i.test(type) && /css/i.test(url)))
            return CG.assets.fromURL(pickFontFaceURL(await response.text(), response.url || url));

        return CG.assets.fromBlob(await response.blob());
    }

    class FontRef {
        // src: 'built-in', an Asset with the font file, or a remote URL (embedded on load)
        constructor(name, src) {
            this.name = name;
            this.src = src == null ? 'built-in' : src;
        }

        get builtIn() {
            return this.src === 'built-in';
        }

        async load() {
            if (this.builtIn) {
                if (!isBuiltIn(this.name))
                    console.warn('Unsupported built-in font \'' + this.name + '\', using ' + FALLBACK);
                await loadBuiltIn(this.name);
                return;
            }

            if (typeof this.src === 'string')
                this.src = await fetchRemoteFont(this.src);

            const asset = this.src;
            await registerFace(this.name, 'asset:' + this.name + ':' + asset.id, () => asset.bytes());
            projectFonts.set(this.name, this);
        }

        // Font file used for embedding (PDF, SVG export).
        async bytes() {
            if (!this.builtIn)
                return this.src.bytes();
            return fetchOpenFont(BUILTIN[isBuiltIn(this.name) ? this.name : FALLBACK]);
        }

        toJSON() {
            return {
                name: this.name,
                src: this.builtIn ? 'built-in' :
                     this.src instanceof CG.assets.Asset ? this.src.path : this.src
            };
        }

        toString() {
            return this.name;
        }
    }

    FontRef.isSupportedFile = function(fileName) {
        return /\.(ttf|otf|woff2?)$/i.test(fileName || '');
    };

    // Font file for a CSS family name as used in page SVGs; unknown
    // families resolve to the fallback so that output never depends on the OS.
    function bytesForFamily(family) {
        family = family.trim().replace(/^(['"])(.*)\1$/, '$2');
        if (projectFonts.has(family))
            return projectFonts.get(family).bytes();
        return fetchOpenFont(BUILTIN[isBuiltIn(family) ? family : FALLBACK]);
    }

    // Ink bounding box of rendered text, measured on a canvas.
    function measureText(text, fontFamily, fontSize) {
        if (text == null || text === '' || fontFamily == null || !(fontSize > 0) || !isFinite(fontSize))
            return { width: 0, height: 0, margin: { x: 0, y: 0 } };

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        canvas.width = Math.ceil(fontSize * text.length);
        canvas.height = Math.ceil(2 * fontSize);

        ctx.font = fontSize + 'px "' + fontFamily + '"';
        ctx.fillStyle = 'White';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'Black';
        ctx.textBaseline = 'top';
        ctx.fillText(text, 0, 0);

        const min = { x: canvas.width, y: canvas.height }, max = { x: 0, y: 0 };
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
                if (data[4 * (y * canvas.width + x)] !== 255) {
                    if (min.x > x) min.x = x;
                    if (min.y > y) min.y = y;
                    if (max.x < x) max.x = x;
                    if (max.y < y) max.y = y;
                }
            }
        }

        return {
            width: max.x - min.x + 1,
            height: max.y - min.y + 1,
            margin: { x: min.x, y: min.y }
        };
    }

    CG.fonts = {
        FontRef,
        BUILTIN_NAMES: Object.keys(BUILTIN),
        FALLBACK,
        isBuiltIn,
        loadBuiltIn,
        openFontLabel: name => isBuiltIn(name) ? OPEN_FONTS[BUILTIN[name]].label : null,
        bytesForFamily,
        measureText
    };
})(window.CG = window.CG || {});
