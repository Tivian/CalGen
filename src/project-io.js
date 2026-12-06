// Project persistence.
//
// .cgp (format 2) is a ZIP archive:
//   project.json          project configuration; binary data referenced by path
//   assets/<md5>.<ext>    images and font files, stored once each
//
// Format 1 (legacy) was JSON -> LZUTF8 -> XOR 0x89 with images and fonts
// inlined as data URLs; it is still readable.
(function(CG) {
    'use strict';

    const FORMAT = 2;
    const VERSION = '0.9';
    const PROJECT_JSON = 'project.json';
    const { Asset, ImageRef } = CG.assets;
    const { FontRef } = CG.fonts;

    // ---- assets referenced by a live project -------------------------------

    function collectAssets(root) {
        const found = new Map();
        const seen = new Set();
        (function walk(value) {
            if (value == null || typeof value !== 'object' || seen.has(value))
                return;
            seen.add(value);

            if (value instanceof Asset) {
                found.set(value.id, value);
                return;
            }
            if (value instanceof ImageRef) {
                if (value.asset)
                    found.set(value.asset.id, value.asset);
                return;
            }
            if (value instanceof FontRef) {
                if (value.src instanceof Asset)
                    found.set(value.src.id, value.src);
                return;
            }
            Object.keys(value).forEach(key => walk(value[key]));
        })(root);
        return Array.from(found.values());
    }

    // ---- loading: resolve src strings in parsed JSON to Assets ------------

    // Fonts are { name, src }, images { src }; anything else is left alone.
    function resolveSources(config, resolve, warnings) {
        (function walk(value, key) {
            if (value == null || typeof value !== 'object')
                return;

            if (!Array.isArray(value) && 'src' in value) {
                const isFont = 'name' in value;
                const src = value.src;
                if (typeof src === 'string' && (src.startsWith('assets/') || src.startsWith('data:'))) {
                    value.src = resolve(src);
                } else if (isFont && typeof src !== 'string') {
                    // Format 1 could store a File's metadata here instead of the font.
                    warnings.push('Font "' + value.name + '" has no data and was replaced by a default font');
                    value.src = 'built-in';
                    value.name = null;
                } else if (!isFont) {
                    delete value.src;
                }
                return;
            }

            Object.keys(value).forEach(k => walk(value[k], k));
        })(config);
        return config;
    }

    async function parseZip(data) {
        const zip = await JSZip.loadAsync(data);
        const entry = zip.file(PROJECT_JSON);
        if (!entry)
            throw new Error('Missing ' + PROJECT_JSON);

        const config = JSON.parse(await entry.async('string'));
        const paths = new Set();
        resolveSources(config, src => { paths.add(src); return src; }, [ ]);

        const assets = new Map();
        await Promise.all(Array.from(paths).map(async path => {
            const file = zip.file(path);
            if (!file)
                throw new Error('Missing ' + path);
            assets.set(path, CG.assets.fromBytes(await file.async('uint8array')));
        }));

        const warnings = [ ];
        resolveSources(config, src => assets.get(src), warnings);
        return { config, warnings };
    }

    function decodeLegacy(text) {
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++)
            bytes[i] = text.charCodeAt(i) ^ 0x89;

        return new Promise((resolve, reject) => {
            LZUTF8.decompressAsync(bytes, { useWebWorker: false }, (result, error) => {
                if (error)
                    reject(error);
                else
                    resolve(result);
            });
        });
    }

    async function parseLegacy(text) {
        const config = JSON.parse(await decodeLegacy(text));
        const warnings = [ ];
        resolveSources(config, src => src.startsWith('data:') ? CG.assets.fromDataURL(src) : null, warnings);
        return { config, warnings };
    }

    function isZip(bytes) {
        return bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04;
    }

    // Accepts a Blob/File (.cgp of any format) or a legacy string from localStorage.
    async function parse(source) {
        if (typeof source === 'string')
            return parseLegacy(source);

        const bytes = new Uint8Array(await source.arrayBuffer());
        if (isZip(bytes))
            return parseZip(bytes);
        // Format 1 files are UTF-8 text.
        return parseLegacy(new TextDecoder().decode(bytes));
    }

    // ---- saving -----------------------------------------------------------

    async function serialize(config) {
        const json = JSON.stringify($.extend({ }, config, { version: VERSION, fileFormat: FORMAT }));
        const assets = collectAssets(config);

        const zip = new JSZip();
        zip.file(PROJECT_JSON, json, { compression: 'DEFLATE' });
        assets.forEach(asset => zip.file(asset.path, asset.blob, { compression: 'STORE' }));
        const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });

        await verify(blob, json, assets);
        return blob;
    }

    // Re-reads the generated archive; a project is reported as saved only if it can be opened again.
    async function verify(blob, json, assets) {
        const zip = await JSZip.loadAsync(blob);
        const stored = await zip.file(PROJECT_JSON).async('string');
        if (stored !== json)
            throw new Error('Verification failed: project data mismatch');

        await Promise.all(assets.map(async asset => {
            const file = zip.file(asset.path);
            const bytes = file && await file.async('uint8array');
            if (!bytes || bytes.length !== asset.blob.size || CG.assets.md5(bytes) !== asset.id)
                throw new Error('Verification failed: ' + asset.path);
        }));
    }

    // ---- browser storage (IndexedDB; format 1 used localStorage) --------

    const DB_NAME = 'CalGen', STORE = 'projects', KEY = 'save', LEGACY_KEY = 'save';

    function openDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async function transact(mode, fx) {
        const db = await openDB();
        try {
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, mode);
                const request = fx(tx.objectStore(STORE));
                tx.oncomplete = () => resolve(request.result);
                tx.onerror = tx.onabort = () => reject(tx.error || request.error);
            });
        } finally {
            db.close();
        }
    }

    const storage = {
        async save(blob) {
            await transact('readwrite', store => store.put(blob, KEY));
            localStorage.removeItem(LEGACY_KEY);
        },
        async load() {
            const blob = await transact('readonly', store => store.get(KEY));
            return blob || localStorage.getItem(LEGACY_KEY);
        },
        async has() {
            if (localStorage.getItem(LEGACY_KEY) != null)
                return true;
            return (await transact('readonly', store => store.count(KEY))) > 0;
        },
        async remove() {
            localStorage.removeItem(LEGACY_KEY);
            await transact('readwrite', store => store.delete(KEY));
        }
    };

    // ---- standalone SVG (fonts and images embedded) ---------------------

    function families(root) {
        const names = new Set();
        root.querySelectorAll('[font-family]').forEach(node => {
            names.add(node.getAttribute('font-family').trim().replace(/^(['"])(.*)\1$/, '$2'));
        });
        names.delete('serif');
        return Array.from(names);
    }

    function bytesToDataURL(bytes) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(new Blob([ bytes ], { type: CG.assets.sniffType(bytes) || 'application/octet-stream' }));
        });
    }

    // Serializes an SVG element so that it renders identically anywhere:
    // object-URL images become data URLs and used fonts are embedded.
    async function standaloneSVG(svgNode) {
        const clone = svgNode.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

        await Promise.all(Array.from(clone.querySelectorAll('image')).map(async img => {
            const href = img.getAttribute('href') || img.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
            if (href && href.startsWith('blob:')) {
                const asset = CG.assets.byURL(href);
                if (asset)
                    img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', await asset.dataURL());
            }
        }));

        const faces = await Promise.all(families(clone).map(async family =>
            '@font-face { font-family: "' + family + '"; src: url(' +
                await bytesToDataURL(await CG.fonts.bytesForFamily(family)) + '); }'));
        if (faces.length) {
            const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
            style.textContent = faces.join('\n');
            clone.insertBefore(style, clone.firstChild);
        }

        return new XMLSerializer().serializeToString(clone);
    }

    CG.io = { VERSION, FORMAT, parse, serialize, storage, standaloneSVG, collectAssets };
})(window.CG = window.CG || {});
