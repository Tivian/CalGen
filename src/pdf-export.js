// Vector PDF export (A3) via PDFKit + svg-to-pdfkit.
//
// Pages are converted from their SVG; text stays text with embedded font
// subsets, shapes stay vectors and photos are embedded unchanged (JPEG
// streams are passed through, PNGs keep full resolution). The only raster
// content created here are the soft shadows (SVG gaussian blur filters),
// which PDF cannot express as vectors; they are rendered at SHADOW_DPI.
(function(CG) {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const XLINK_NS = 'http://www.w3.org/1999/xlink';
    const MM_TO_PT = 72 / 25.4;
    const SHADOW_DPI = 300;

    // A3 portrait; the main image (88,114 - 1920,2750 in page units) is
    // centred with equal side margins.
    const A3 = { width: 297, height: 420 };
    const SIDE_MARGIN = 12.95;
    const CONTENT = { x: 88, y: 114, width: 1832, height: 2636 };
    const SCALE = (A3.width - 2 * SIDE_MARGIN) / CONTENT.width;     // mm per page unit
    const ORIGIN = {
        x: SIDE_MARGIN - CONTENT.x * SCALE,
        y: (A3.height - CONTENT.height * SCALE) / 2 - CONTENT.y * SCALE
    };

    function hrefOf(node) {
        return node.getAttribute('href') || node.getAttributeNS(XLINK_NS, 'href') || '';
    }

    function loadImage(src) {
        const img = new Image();
        img.src = src;
        return img.decode().then(() => img);
    }

    function canvasToPNG(canvas) {
        return new Promise((resolve, reject) => canvas.toBlob(blob => blob ?
            blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)), reject) :
            reject(new Error('Can\'t encode PNG')), 'image/png'));
    }

    // Lossless re-encoding as decoded by the browser (orientation applied).
    async function toPNG(blob) {
        const url = URL.createObjectURL(blob);
        try {
            const img = await loadImage(url);
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            canvas.getContext('2d').drawImage(img, 0, 0);
            return canvasToPNG(canvas);
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    // EXIF orientation of a JPEG (1 = none).
    function jpegOrientation(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let offset = 2;
        while (offset + 4 < view.byteLength && view.getUint8(offset) === 0xFF) {
            const marker = view.getUint8(offset + 1);
            const length = view.getUint16(offset + 2);
            if (marker === 0xE1 && view.getUint32(offset + 4) === 0x45786966) {     // 'Exif'
                const tiff = offset + 10;
                const little = view.getUint16(tiff) === 0x4949;
                const ifd = tiff + view.getUint32(tiff + 4, little);
                const entries = view.getUint16(ifd, little);
                for (let i = 0; i < entries; i++) {
                    const entry = ifd + 2 + i * 12;
                    if (view.getUint16(entry, little) === 0x0112)
                        return view.getUint16(entry + 8, little);
                }
                return 1;
            }
            if (marker === 0xDA)
                break;
            offset += 2 + length;
        }
        return 1;
    }

    // Bytes PDFKit can embed as-is (JPEG/PNG) or a lossless PNG conversion.
    async function embeddableBytes(asset) {
        const bytes = await asset.bytes();
        const type = CG.assets.sniffType(bytes);
        if (type === 'image/jpeg' && jpegOrientation(bytes) <= 1)
            return bytes;
        // Interlaced PNGs can't be passed through to PDF.
        if (type === 'image/png' && bytes[28] === 0)
            return bytes;
        return toPNG(asset.blob);
    }

    // ---- per-page SVG preprocessing ----------------------------------------

    function filterRegion(filter, bbox) {
        const units = filter.getAttribute('filterUnits') || 'objectBoundingBox';
        const read = (name, fallback) => {
            const value = filter.getAttribute(name);
            if (value == null)
                return fallback;
            return value.endsWith('%') ? parseFloat(value) / 100 : parseFloat(value);
        };
        const x = read('x', -0.1), y = read('y', -0.1), w = read('width', 1.2), h = read('height', 1.2);
        if (units === 'userSpaceOnUse')
            return { x: x, y: y, width: w, height: h };
        return {
            x: bbox.x + x * bbox.width,
            y: bbox.y + y * bbox.height,
            width: w * bbox.width,
            height: h * bbox.height
        };
    }

    // Replaces `filter` (source + blurred alpha shadow) by a raster image of
    // the shadow alone placed under the untouched vector source.
    async function rasterizeShadow(root, node, pxPerUnit) {
        const filterId = /url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(node.getAttribute('filter'));
        const filter = filterId && root.querySelector('[id="' + filterId[1] + '"]');
        node.removeAttribute('filter');
        if (!filter)
            return;

        const bbox = node.getBBox();
        if (!bbox.width || !bbox.height)
            return;

        const region = filterRegion(filter, bbox);
        const ctm = root.getScreenCTM().inverse().multiply(node.getScreenCTM());
        const scale = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) * pxPerUnit;
        const width = Math.max(1, Math.ceil(region.width * scale));
        const height = Math.max(1, Math.ceil(region.height * scale));

        const shadowFilter = filter.cloneNode(true);
        shadowFilter.setAttribute('id', 'shadow');
        Array.from(shadowFilter.children).forEach(primitive => {
            if ([ primitive.getAttribute('in'), primitive.getAttribute('in2') ].includes('SourceGraphic'))
                primitive.remove();
        });

        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', width);
        svg.setAttribute('height', height);
        svg.setAttribute('viewBox', [ region.x, region.y, region.width, region.height ].join(' '));
        svg.setAttribute('preserveAspectRatio', 'none');
        const defs = document.createElementNS(SVG_NS, 'defs');
        defs.appendChild(shadowFilter);
        svg.appendChild(defs);
        const source = node.cloneNode(true);
        source.removeAttribute('transform');
        source.setAttribute('filter', 'url(#shadow)');
        svg.appendChild(source);

        const markup = await CG.io.standaloneSVG(svg);
        const img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        const png = await canvasToPNG(canvas);

        const image = document.createElementNS(SVG_NS, 'image');
        [ 'x', 'y', 'width', 'height' ].forEach(key => image.setAttribute(key, region[key]));
        image.setAttribute('preserveAspectRatio', 'none');
        if (node.hasAttribute('transform'))
            image.setAttribute('transform', node.getAttribute('transform'));
        const key = 'shadow:' + CG.assets.md5(png);
        // Browsers fetch <image> hrefs even in detached trees; the key becomes
        // the href only in the markup handed to the converter.
        image.setAttribute('data-pdf-href', key);
        return { key: key, bytes: png, insert: () => node.parentNode.insertBefore(image, node) };
    }

    // SVG images (placeholders, vector artwork) become nested <svg> to stay vector.
    async function inlineSvgImage(node) {
        const href = hrefOf(node);
        let markup = null;
        if (href.startsWith('data:image/svg+xml')) {
            markup = new TextDecoder().decode(CG.assets.decodeDataURL(href).bytes);
        } else {
            const asset = CG.assets.byURL(href);
            if (asset && asset.type === 'image/svg+xml')
                markup = await asset.blob.text();
        }
        if (markup == null)
            return false;

        const inner = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
        if (inner.namespaceURI !== SVG_NS)
            return false;

        if (!inner.hasAttribute('viewBox')) {
            const w = parseFloat(inner.getAttribute('width')), h = parseFloat(inner.getAttribute('height'));
            if (w > 0 && h > 0)
                inner.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
        }
        [ 'x', 'y', 'width', 'height', 'preserveAspectRatio', 'transform', 'opacity' ].forEach(key => {
            if (node.hasAttribute(key))
                inner.setAttribute(key, node.getAttribute(key));
            else if (key !== 'preserveAspectRatio' && key !== 'transform' && key !== 'opacity')
                inner.removeAttribute(key);
        });
        node.parentNode.replaceChild(document.importNode(inner, true), node);
        return true;
    }

    // Writes the paints resolved by the browser (CSS rules, inheritance) as
    // attributes, so the converter needn't support CSS selectors.
    function bakeComputedPaints(root) {
        root.querySelectorAll('*').forEach(node => {
            if (!(node instanceof SVGGeometryElement || node instanceof SVGTextContentElement))
                return;
            const style = getComputedStyle(node);
            [ 'fill', 'stroke' ].forEach(paint => {
                const value = style.getPropertyValue(paint).trim();
                if (/^(rgba?\(|none$)/.test(value)) {
                    node.setAttribute(paint, value);
                    node.setAttribute(paint + '-opacity', style.getPropertyValue(paint + '-opacity'));
                }
            });
        });
        root.querySelectorAll('style').forEach(style => style.remove());
    }

    // Converts dominant-baseline into an explicit alphabetic-baseline y using
    // the browser's layout, since converters derive it from different metrics.
    function bakeBaselines(root) {
        root.querySelectorAll('text[dominant-baseline]').forEach(node => {
            const shifted = node.getBBox().y;
            node.setAttribute('dominant-baseline', 'alphabetic');
            const alphabetic = node.getBBox().y;
            node.setAttribute('y', parseFloat(node.getAttribute('y') || '0') + shifted - alphabetic);
            node.removeAttribute('dominant-baseline');
        });
    }

    // Paints are resolved by the browser's own CSS colour parser (names are
    // case-insensitive there, e.g. 'Crimson') into #rrggbb + opacity.
    function normalizeColors(root) {
        const ctx = document.createElement('canvas').getContext('2d');
        const PAINTS = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity' };
        Object.keys(PAINTS).forEach(paint => {
            root.querySelectorAll('[' + paint + ']').forEach(node => {
                const value = node.getAttribute(paint).trim();
                if (/^(none|currentColor|inherit|url\()/i.test(value))
                    return;
                ctx.fillStyle = '#000';
                ctx.fillStyle = value;
                const color = ctx.fillStyle;
                const rgba = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(color);
                if (!rgba) {
                    node.setAttribute(paint, color);
                    return;
                }
                const hex = '#' + rgba.slice(1, 4).map(c => ('0' + parseInt(c).toString(16)).slice(-2)).join('');
                const opacity = parseFloat(node.getAttribute(PAINTS[paint]) || '1') * parseFloat(rgba[4]);
                node.setAttribute(paint, hex);
                node.setAttribute(PAINTS[paint], opacity);
            });
        });
    }

    function firstFamily(value) {
        return (value || '').split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2');
    }

    // ---- document -----------------------------------------------------------

    class PdfWriter {
        constructor(title) {
            this.doc = new PDFDocument({
                size: [ A3.width * MM_TO_PT, A3.height * MM_TO_PT ],
                margin: 0,
                autoFirstPage: false,
                pdfVersion: '1.7',
                info: { Title: title, Creator: 'CalGen' }
            });
            this.chunks = [ ];
            this.done = new Promise((resolve, reject) => {
                this.doc.on('data', chunk => this.chunks.push(chunk));
                this.doc.on('end', () => resolve(new Blob(this.chunks, { type: 'application/pdf' })));
                this.doc.on('error', reject);
            });

            this.fonts = new Map();     // family -> registered PDF font name
            this.images = new Map();    // href -> PDFImage (each image embedded once)
            this.pending = new Map();   // href -> bytes awaiting first use

            const openImage = this.doc.openImage.bind(this.doc);
            this.doc.openImage = src => {
                if (typeof src !== 'string' || !this.pending.has(src) && !this.images.has(src))
                    return openImage(src);
                if (!this.images.has(src))
                    this.images.set(src, openImage(this.pending.get(src)));
                return this.images.get(src);
            };
        }

        async registerFonts(root) {
            const families = new Set([ 'serif' ]);
            root.querySelectorAll('[font-family]').forEach(node => families.add(firstFamily(node.getAttribute('font-family'))));

            for (const family of families) {
                if (this.fonts.has(family))
                    continue;
                const name = 'F' + this.fonts.size;
                this.doc.registerFont(name, await CG.fonts.bytesForFamily(family));
                this.fonts.set(family, name);
            }
        }

        async registerImages(root) {
            for (const node of root.querySelectorAll('image')) {
                const href = hrefOf(node);
                if (this.images.has(href) || this.pending.has(href))
                    continue;
                const asset = CG.assets.byURL(href);
                if (!asset)
                    throw new Error('Unknown image ' + href.substr(0, 64));
                let bytes = await embeddableBytes(asset);
                try {
                    this.images.set(href, this.doc.openImage(bytes));
                } catch (err) {
                    console.warn('Re-encoding image for PDF:', err);
                    bytes = await toPNG(asset.blob);
                    this.images.set(href, this.doc.openImage(bytes));
                }
            }
        }

        async addPage(svgDoc, host) {
            const root = svgDoc.node;
            const shadows = [ ];
            host.appendChild(root);
            try {
                bakeComputedPaints(root);
                bakeBaselines(root);
                const pxPerUnit = SCALE / 25.4 * SHADOW_DPI;
                for (const node of Array.from(root.querySelectorAll('[filter]'))) {
                    const shadow = await rasterizeShadow(root, node, pxPerUnit);
                    if (shadow)
                        shadows.push(shadow);
                }
            } finally {
                host.removeChild(root);
            }

            for (const node of Array.from(root.querySelectorAll('image')))
                await inlineSvgImage(node);
            normalizeColors(root);
            await this.registerFonts(root);
            await this.registerImages(root);
            shadows.forEach(shadow => {
                this.pending.set(shadow.key, shadow.bytes);
                shadow.insert();
            });

            const { width, height } = CG.pages.PAGE_SIZE;
            root.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
            root.setAttribute('width', width * SCALE * MM_TO_PT);
            root.setAttribute('height', height * SCALE * MM_TO_PT);

            const warnings = [ ];
            this.doc.addPage();
            const markup = new XMLSerializer().serializeToString(root).replace(/ data-pdf-href="/g, ' href="');
            SVGtoPDF(this.doc, markup, ORIGIN.x * MM_TO_PT, ORIGIN.y * MM_TO_PT, {
                assumePt: true,
                width: width * SCALE * MM_TO_PT,
                height: height * SCALE * MM_TO_PT,
                fontCallback: family => this.fonts.get(firstFamily(family)) || this.fonts.get('serif'),
                warningCallback: message => warnings.push(message)
            });
            if (warnings.length)
                console.warn('PDF conversion warnings:', warnings);
        }

        finish() {
            this.doc.end();
            return this.done;
        }
    }

    // Renders cover, months and rear into an A3 PDF Blob.
    async function exportProject(app, onProgress) {
        const writer = new PdfWriter(app.toString());
        const host = document.createElement('div');
        host.style.cssText = 'position:absolute;left:-100000px;top:0;visibility:hidden;';
        document.body.appendChild(host);
        try {
            await app.renderAll(async (svgDoc, page, done, total) => {
                await writer.addPage(svgDoc, host);
                if (onProgress)
                    onProgress(done, total);
            });
        } finally {
            host.remove();
        }
        return writer.finish();
    }

    CG.pdf = {
        exportProject,
        geometry: { A3, SCALE, ORIGIN, CONTENT }
    };
})(window.CG = window.CG || {});
