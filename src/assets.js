// Binary resources (images, fonts) kept as content-addressed Blobs.
// Assets are deduplicated by MD5, exposed to the DOM through object URLs
// and serialized into the project archive as `assets/<md5>.<ext>`.
(function(CG) {
    'use strict';

    const EXTENSIONS = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
        'image/bmp': 'bmp',
        'image/svg+xml': 'svg',
        'font/ttf': 'ttf',
        'font/otf': 'otf',
        'font/woff': 'woff',
        'font/woff2': 'woff2',
        'font/collection': 'ttc'
    };

    const MIME_BY_EXT = Object.fromEntries(Object.entries(EXTENSIONS).map(([ mime, ext ]) => [ ext, mime ]));

    function startsWith(bytes, signature, offset = 0) {
        if (bytes.length < offset + signature.length)
            return false;
        return signature.every((value, i) => bytes[offset + i] === value);
    }

    function ascii(text) {
        return Array.from(text, c => c.charCodeAt(0));
    }

    // Content sniffing; declared MIME types in old projects are not reliable.
    function sniffType(bytes) {
        if (startsWith(bytes, [ 0xFF, 0xD8, 0xFF ])) return 'image/jpeg';
        if (startsWith(bytes, [ 0x89, 0x50, 0x4E, 0x47 ])) return 'image/png';
        if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
        if (startsWith(bytes, ascii('GIF8'))) return 'image/gif';
        if (startsWith(bytes, ascii('BM'))) return 'image/bmp';
        if (startsWith(bytes, [ 0x00, 0x01, 0x00, 0x00 ]) || startsWith(bytes, ascii('true'))) return 'font/ttf';
        if (startsWith(bytes, ascii('OTTO'))) return 'font/otf';
        if (startsWith(bytes, ascii('wOFF'))) return 'font/woff';
        if (startsWith(bytes, ascii('wOF2'))) return 'font/woff2';
        if (startsWith(bytes, ascii('ttcf'))) return 'font/collection';

        const head = new TextDecoder().decode(bytes.subarray(0, 256)).trim();
        if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg/i.test(head)) return 'image/svg+xml';
        return null;
    }

    class Asset {
        constructor(id, blob) {
            this.id = id;
            this.blob = blob;
            this.url = URL.createObjectURL(blob);
        }

        get type() {
            return this.blob.type;
        }

        get path() {
            return 'assets/' + this.id + '.' + (EXTENSIONS[this.type] || 'bin');
        }

        async bytes() {
            return new Uint8Array(await this.blob.arrayBuffer());
        }

        dataURL() {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(this.blob);
            });
        }
    }

    const registry = new Map();

    function md5(bytes) {
        const exact = bytes.byteOffset === 0 && bytes.buffer.byteLength === bytes.byteLength;
        return SparkMD5.ArrayBuffer.hash(exact ? bytes.buffer : bytes.slice().buffer);
    }

    function fromBytes(bytes, typeHint) {
        bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const id = md5(bytes);

        if (registry.has(id))
            return registry.get(id);

        const type = sniffType(bytes) || typeHint || 'application/octet-stream';
        const asset = new Asset(id, new Blob([ bytes ], { type: type }));
        registry.set(id, asset);
        return asset;
    }

    async function fromBlob(blob) {
        return fromBytes(new Uint8Array(await blob.arrayBuffer()), blob.type);
    }

    function decodeDataURL(url) {
        const comma = url.indexOf(',');
        if (!url.startsWith('data:') || comma < 0)
            throw new Error('Not a data URL');

        const meta = url.slice(5, comma);
        const payload = url.slice(comma + 1);
        if (/;base64$/i.test(meta)) {
            const binary = atob(payload.replace(/\s+/g, ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++)
                bytes[i] = binary.charCodeAt(i);
            return { bytes: bytes, type: meta.split(';')[0] };
        }

        return { bytes: new TextEncoder().encode(decodeURIComponent(payload)), type: meta.split(';')[0] };
    }

    function fromDataURL(url) {
        const decoded = decodeDataURL(url);
        return fromBytes(decoded.bytes, decoded.type);
    }

    async function fromURL(url) {
        const response = await fetch(url);
        if (!response.ok)
            throw new Error('HTTP ' + response.status + ' for ' + url);
        return fromBlob(await response.blob());
    }

    function byURL(url) {
        for (const asset of registry.values()) {
            if (asset.url === url)
                return asset;
        }
        return null;
    }

    // Image slot of a page. Empty slots render as placeholders.
    class ImageRef {
        constructor(asset) {
            this.asset = asset || null;
            this.width = 0;
            this.height = 0;
            this.loaded = this.asset == null;
        }

        get src() {
            return this.asset ? this.asset.url : '';
        }

        get empty() {
            return this.asset == null;
        }

        async load() {
            if (this.loaded)
                return;

            const img = new Image();
            img.src = this.asset.url;
            try {
                await img.decode();
            } catch (err) {
                throw new Error('Unsupported or corrupted image (' + this.asset.type + ')');
            }
            this.width = img.naturalWidth;
            this.height = img.naturalHeight;
            this.loaded = true;
        }

        clone() {
            return new ImageRef(this.asset);
        }

        toJSON() {
            return this.asset ? { src: this.asset.path } : { };
        }
    }

    function readFile(file, as) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error || new Error('Can\'t read file ' + file.name));
            if (as === 'text')
                reader.readAsText(file);
            else
                reader.readAsArrayBuffer(file);
        });
    }

    // Opens the native file dialog; resolves with the selected File.
    function chooseFile(accept) {
        return new Promise(resolve => {
            $('<input>', { type: 'file', accept: accept || '*' })
                .on('change', function() {
                    if (this.files.length)
                        resolve(this.files[0]);
                })
                .trigger('click');
        });
    }

    CG.assets = {
        Asset,
        ImageRef,
        MIME_BY_EXT,
        sniffType,
        fromBytes,
        fromBlob,
        fromDataURL,
        fromURL,
        decodeDataURL,
        md5,
        byURL,
        readFile,
        chooseFile
    };
})(window.CG = window.CG || {});
