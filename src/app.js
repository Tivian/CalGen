// Application controller: project state, navigation, rendering and file actions.
var CalGen = (function(CG) {
    'use strict';

    const { Cover, Rear, Page, PAGE_SIZE } = CG.pages;
    const GITHUB_URL = 'https://github.com/tivian';
    const TWITTER_URL = 'https://twitter.com/tivian13';

    function defaults() {
        const date = new Date();
        return {
            projectName: null,
            createDate: null,
            title: null,
            subtitle: null,
            year: date.getFullYear(),
            start: {
                year: date.getFullYear(),
                month: date.getMonth() + 1
            },
            end: {
                year: date.getFullYear() + (date.getMonth() != 0 ? 1 : 0),
                month: ((date.getMonth() + 11) % 12) + 1
            },
            lang: 'eng',
            cover: null,
            rear: null,
            pages: null
        };
    }

    function escapeHTML(text) {
        return $('<span>').text(text).html();
    }

    class CalGen {
        constructor(options) {
            this.config = $.extend(true, defaults(), options);
            this.pageIndex = -1;
            this.lastSave = null;
            this.renderToken = 0;
            this.reportError = this.reportError.bind(this);

            this.reset();
            this.init();
            CG.io.storage.has()
                .catch(() => false)
                .then(saved => saved ? this.load() : this.welcome());
        }

        init() {
            $(document).prevent('contextmenu', ev => $(ev.target).is('input'));
            $('#octicon').openOnClick(GITHUB_URL);
            $('#twitter').openOnClick(TWITTER_URL);

            const root = SVG('screen').size('100%', '100%');
            this.draw = root.nested().size(PAGE_SIZE.width, PAGE_SIZE.height);
            this.draw.panZoom({ zoomMin: 0.1, zoomMax: 5.0, zoomFactor: 0.1 });
            this.draw.zoom((root.viewbox().height * 0.85) / PAGE_SIZE.height, { x: 0, y: 0 });

            const center = () => {
                const rv = root.viewbox(), dv = this.draw.viewbox();
                this.draw.move(
                    (rv.width - dv.width * Math.pow(dv.zoom, 2)) / 2 + dv.x * dv.zoom,
                    (rv.height - dv.height * Math.pow(dv.zoom, 2)) / 2 + dv.y * dv.zoom);
            };
            center();
            $(root.node).dblclick(center);

            const toolbarPosition = { my: 'center bottom', at: 'center bottom-1%', of: window };
            $('#toolbar')
                .draggable({ handle: '#drag-handle', appendTo: 'body', containment: 'window', scroll: false })
                .position(toolbarPosition);
            $(window).resize(() => $('#toolbar').position(toolbarPosition));

            $('#new-proj').click(() => this.new());
            $('#open-proj').click(() => this.open());
            $('.save-as').click(ev => {
                ev.preventDefault();
                this.saveAs($(ev.currentTarget).attr('format'));
            });
            $('#print-proj').click(() => this.exportPdf());
            $('#settings-proj').click(() => this.settings());
            $('#close-proj').click(() => this.close());
            $('#prev-page').click(() => this.backward());
            $('#next-page').click(() => this.forward());
            $.tooltip('enable');

            $(window).keydown(ev => {
                if ($.overlay('visibility') || $(ev.target).is('input, textarea, select'))
                    return;
                if (ev.which == 39)
                    this.forward();
                else if (ev.which == 37)
                    this.backward();
            });

            CG.menus.create(this).attach();
        }

        // Rebuilds page objects for the configured month range.
        reset() {
            const config = this.config;
            this.pageIndex = -1;

            if (!(config.cover instanceof Cover))
                config.cover = new Cover($.isPlainObject(config.cover) ? config.cover.config : { });
            if (!(config.rear instanceof Rear))
                config.rear = new Rear($.isPlainObject(config.rear) ? config.rear.config : { });

            const previous = config.pages || [ ];
            const pages = [ ];
            for (let y = config.start.year; y <= config.end.year; y++) {
                const first = y == config.start.year ? config.start.month : 1;
                const last = y == config.end.year ? config.end.month : 12;

                for (let m = first; m <= last; m++) {
                    const old = previous[pages.length];
                    let page;
                    if (old instanceof Page) {
                        page = old;
                        page.config.year = y;
                        page.config.month = m;
                    } else if ($.isPlainObject(old) && $.isPlainObject(old.config)) {
                        page = new Page(old.config);
                    } else {
                        page = new Page({ year: y, month: m });
                    }
                    pages.push(page);
                }
            }
            config.pages = pages;
        }

        clear() {
            this.config = $.extend(true, defaults(), { });
            this.lastSave = null;
            this.reset();
            this.renderToken++;
            this.draw.clear();
            $('#page-number').text('');
        }

        // ---- project actions ----------------------------------------------

        welcome() {
            CG.dialogs.welcome(this);
        }

        new() {
            CG.dialogs.confirmDiscard(this, () => {
                this.clear();
                this.settings('New project', 'Create');
            });
        }

        open() {
            CG.dialogs.confirmDiscard(this, () => {
                CG.assets.chooseFile('.cgp')
                    .then(file => this.loadFrom(file))
                    .catch(err => this.reportError(err, 'Can\'t load project!'));
            });
        }

        load() {
            return CG.io.storage.load()
                .then(data => {
                    if (data == null)
                        throw new Error('Nothing saved in browser storage');
                    return this.loadFrom(data);
                })
                .catch(err => {
                    this.reportError(err, 'Can\'t load project!');
                    this.welcome();
                });
        }

        // source: File/Blob (.cgp) or legacy localStorage string
        async loadFrom(source) {
            $.overlay('show');
            try {
                const result = await CG.io.parse(source);
                this.config = $.extend(true, defaults(), result.config);
                delete this.config.version;
                delete this.config.fileFormat;
                this.reset();
                this.markSaved();
                result.warnings.forEach(warning => $.snackbar('show', escapeHTML(warning), 'warning'));
                await this.render();
            } catch (err) {
                $.overlay('hide');
                throw err;
            }
        }

        settings(title, confirm) {
            CG.dialogs.settings(this, title, confirm);
        }

        close() {
            CG.dialogs.confirmDiscard(this, () => {
                CG.io.storage.remove().catch(this.reportError);
                this.clear();
                this.welcome();
            });
        }

        changeFont(callback) {
            if (!(this.getCurrentPage() instanceof Page))
                return false;
            CG.dialogs.chooseFont(callback);
            return true;
        }

        markSaved() {
            this.lastSave = { time: new Date(), hash: this.hashCode() };
        }

        hasUnsavedChanges() {
            return this.config.title != null && (this.lastSave == null || this.lastSave.hash != this.hashCode());
        }

        async saveAs(format) {
            const busy = $.snackbar.bind($, 'show');
            try {
                switch (format) {
                    case 'cgp': {
                        busy('Saving project into .cgp file... <i class="fa fa-circle-o-notch fa-spin ml-2"></i>', { destroy: false });
                        const hash = this.hashCode();
                        const blob = await CG.io.serialize(this.config);
                        saveAs(new File([ blob ], this.toString() + '.cgp', { type: 'application/zip' }));
                        this.lastSave = { time: new Date(), hash: hash };
                        $.snackbar('hide');
                        break;
                    }

                    case 'zip':
                        await this.exportSvgZip();
                        break;

                    case 'storage': {
                        const hash = this.hashCode();
                        await CG.io.storage.save(await CG.io.serialize(this.config));
                        this.lastSave = { time: new Date(), hash: hash };
                        $.snackbar('Saved in browser storage!', 'info');
                        break;
                    }

                    default:
                        console.error('Unknown format \'' + format + '\'');
                }
            } catch (err) {
                $.snackbar('hide');
                this.reportError(err, 'Can\'t save project!');
            }
        }

        // Renders every page; fx(svgDoc, page, index) is awaited for each.
        async renderAll(fx) {
            const count = this.config.pages.length + 2;
            for (let i = -1; i <= this.config.pages.length; i++) {
                const page = this.getPage(i);
                await fx(await page.render(this.config), page, i + 1, count);
            }
        }

        async exportSvgZip() {
            $.progressModal('show', 'Saving as ZIP...');
            try {
                const zip = new JSZip();
                const host = $('<div>').css({ position: 'absolute', left: -10000, top: 0, visibility: 'hidden' })
                    .appendTo(document.body);
                await this.renderAll(async (doc, page, index, count) => {
                    host.empty().append(doc.node);
                    zip.file(page.toString() + '.svg', await CG.io.standaloneSVG(doc.node));
                    $.progressModal('update', 100 / count);
                });
                host.remove();
                saveAs(await zip.generateAsync({ type: 'blob' }), this.toString() + '.zip');
            } finally {
                $.progressModal('hide');
            }
        }

        async exportPdf() {
            if (this.config.title == null)
                return;

            $.progressModal('show', 'Creating PDF (A3)...');
            try {
                const blob = await CG.pdf.exportProject(this, (done, total) => $.progressModal('update', 100 / total));
                saveAs(blob, this.toString() + '.pdf');
            } catch (err) {
                this.reportError(err, 'Can\'t create PDF!');
            } finally {
                $.progressModal('hide');
            }
        }

        reportError(err, prefix) {
            console.error(err);
            $.overlay('hide');
            const message = (err && err.message) || String(err);
            $.snackbar('show', escapeHTML((typeof prefix === 'string' ? prefix + ' ' : '') + '(' + message + ')'), 'danger');
        }

        // ---- navigation -----------------------------------------------------

        firstPage() {
            this.pageIndex = -1;
            return this.render();
        }

        lastPage() {
            this.pageIndex = this.config.pages.length;
            return this.render();
        }

        forward() {
            if (this.pageIndex < this.config.pages.length) {
                this.pageIndex++;
                return this.render();
            }
        }

        backward() {
            if (this.pageIndex > -1) {
                this.pageIndex--;
                return this.render();
            }
        }

        getCurrentIndex() {
            return this.pageIndex;
        }

        getPage(index) {
            return index <= -1 ? this.config.cover :
                   index >= this.config.pages.length ? this.config.rear : this.config.pages[index];
        }

        getCurrentPage() {
            return this.getPage(this.pageIndex);
        }

        getCurrentType() {
            return this.pageIndex == -1 ? 'cover' : this.pageIndex == this.config.pages.length ? 'rear' : 'page';
        }

        getPageName() {
            return this.pageIndex == -1 ? 'Cover' :
                   this.pageIndex == this.config.pages.length ? 'Rear' : (this.pageIndex + 1).toString();
        }

        updateNavigation() {
            const toggle = (selector, enabled) => {
                const $button = $(selector);
                $button.children('i').fadeTo(0, enabled ? 1 : 0);
                $button.tooltip(enabled ? 'enable' : 'disable');
            };
            toggle('#prev-page', this.pageIndex > -1);
            toggle('#next-page', this.pageIndex < this.config.pages.length);
            $('#page-number').text(this.getPageName());
        }

        // Renders the current page; a newer render request supersedes older ones.
        async render() {
            const token = ++this.renderToken;
            $.overlay('show');
            this.updateNavigation();

            try {
                const doc = await this.getCurrentPage().render(this.config);
                if (token != this.renderToken)
                    return;
                this.draw.clear();
                this.draw.svg(doc.svg());
            } catch (err) {
                if (token == this.renderToken)
                    this.reportError(err, 'Can\'t render page!');
            } finally {
                if (token == this.renderToken)
                    $.overlay('hide');
            }
        }

        hashCode() {
            return SparkMD5.hash(JSON.stringify(this.config));
        }

        toString() {
            return this.config.projectName != null && this.config.projectName != '' ?
                this.config.projectName : this.hashCode().substr(0, 8).toUpperCase();
        }
    }

    CalGen.__version__ = CG.io.VERSION;
    return CalGen;
})(window.CG);
