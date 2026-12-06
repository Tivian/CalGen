// Context menus of the editor (jQuery contextMenu). The menu is chosen by
// hit-testing the click against element selectors of the current page type.
(function(CG) {
    'use strict';

    const SPECTRUM_DEFAULTS = {
        preferredFormat: 'hex',
        showInitial: true,
        showInput: true
    };

    function create(app) {
        const { ImageRef, chooseFile } = CG.assets;
        const { Cover, Rear, Page } = CG.pages;
        const { FontRef } = CG.fonts;

        let clipboard = null;   // Asset or null
        let menuTrigger = [];   // DOM nodes hit by the last right click
        let redrawFlag = false;

        const page = () => app.getCurrentPage().config;
        const cover = () => app.config.cover.config;
        const rear = () => app.config.rear.config;

        function redrawOnHide() {
            if (redrawFlag) {
                redrawFlag = false;
                app.render();
            }
        }

        // Edit / Load / Cut / Copy / Paste / Remove for one image slot.
        // slot(): { get() -> ImageRef, set(ImageRef) } or null when unresolved.
        function imageItems(slot, overrides) {
            const withSlot = fx => function() {
                const target = slot();
                if (target == null)
                    return false;
                return fx(target);
            };
            const replace = (target, asset) => {
                target.set(new ImageRef(asset));
                app.render();
            };

            return $.extend({
                edit: {
                    name: 'Edit',
                    icon: 'fa-edit',
                    callback: withSlot(() => {
                        $.snackbar('show', 'Image editor is not implemented yet.');
                        return true;
                    })
                },
                load: {
                    name: 'Load image',
                    icon: 'fa-file-image-o',
                    callback: withSlot(target => {
                        chooseFile('image/*').then(file => {
                            $.overlay('show');
                            return CG.assets.fromBlob(file).then(asset => replace(target, asset));
                        }).catch(app.reportError);
                    })
                },
                sep0: '----',
                cut: {
                    name: 'Cut',
                    icon: 'fa-cut',
                    callback: withSlot(target => {
                        clipboard = target.get().asset;
                        replace(target, null);
                    })
                },
                copy: {
                    name: 'Copy',
                    icon: 'fa-copy',
                    callback: withSlot(target => {
                        clipboard = target.get().asset;
                    })
                },
                paste: {
                    name: 'Paste',
                    icon: 'fa-paste',
                    callback: withSlot(target => replace(target, clipboard))
                },
                sep1: '----',
                remove: {
                    name: 'Remove',
                    icon: 'fa-times',
                    callback: withSlot(target => replace(target, null))
                }
            }, overrides);
        }

        // pickers: [ { id, label, get() -> color, set(tinycolor), alpha } ]
        function colorMenu(pickers, items, events) {
            const pickerItems = { };
            pickers.forEach(picker => {
                pickerItems[picker.id] = {
                    type: 'html',
                    html: '<span class="mr-2">' + picker.label + '</span>' +
                          '<input class="picker-placeholder" id="' + picker.id + '" type="text"></input>'
                };
            });

            events = events || { };
            return {
                events: {
                    show: function(opt) {
                        pickers.forEach(picker => {
                            $('#' + picker.id).on('change', function() {
                                picker.set($(this).spectrum('get'));
                            });
                        });
                        if (events.show)
                            events.show.call(this, opt);
                    },
                    activated: function(opt) {
                        pickers.forEach(picker => {
                            $('#' + picker.id).spectrum($.extend({ }, SPECTRUM_DEFAULTS, {
                                showAlpha: !!picker.alpha,
                                color: picker.get()
                            }));
                        });
                    },
                    hide: function(opt) {
                        pickers.forEach(picker => $('#' + picker.id).spectrum('hide'));
                        redrawOnHide();
                    }
                },
                items: $.extend(pickerItems, items)
            };
        }

        function setPickers(values) {
            Object.keys(values).forEach(id => {
                $('#' + id).spectrum('set', values[id]).trigger('change');
            });
            return false;
        }

        function titleMenu(type) {
            const own = type === 'cover' ? cover : rear;
            const other = type === 'cover' ? rear : cover;
            const defaults = type === 'cover' ? Cover.defaults : Rear.defaults;
            const selector = '.' + type + '-title';

            return colorMenu([
                { id: 'title-color-picker', label: 'Title color', get: () => own().titleColor,
                  set: color => SVG.select(selector).fill(own().titleColor = color.toHexString()) },
                { id: 'shadow-color-picker', label: 'Shadow color', get: () => own().strokeColor,
                  set: color => SVG.select(selector).stroke(own().strokeColor = color.toHexString()) }
            ], {
                sep: '----',
                match: {
                    name: type === 'cover' ? 'Match with back cover' : 'Match with front cover',
                    icon: 'fa-exchange',
                    callback: () => setPickers({
                        'title-color-picker': other().titleColor,
                        'shadow-color-picker': other().strokeColor
                    })
                },
                restore: {
                    name: 'Restore defaults',
                    icon: 'fa-undo',
                    callback: () => setPickers({
                        'title-color-picker': defaults.titleColor,
                        'shadow-color-picker': defaults.strokeColor
                    })
                }
            });
        }

        function subtitleMenu(type) {
            const own = type === 'cover' ? cover : rear;
            const other = type === 'cover' ? rear : cover;
            const defaults = type === 'cover' ? Cover.defaults : Rear.defaults;
            const selector = '.' + type + '-subtitle';

            return colorMenu([
                { id: 'subtitle-color-picker', label: 'Subtitle color', get: () => own().subtitleColor,
                  set: color => SVG.select(selector).fill(own().subtitleColor = color.toHexString()) }
            ], {
                sep: '----',
                match: {
                    name: type === 'cover' ? 'Match with back cover' : 'Match with front cover',
                    icon: 'fa-exchange',
                    callback: () => setPickers({ 'subtitle-color-picker': other().subtitleColor })
                },
                restore: {
                    name: 'Restore defaults',
                    icon: 'fa-undo',
                    callback: () => setPickers({ 'subtitle-color-picker': defaults.subtitleColor })
                }
            });
        }

        function rgbaPicker(id, label, target, apply) {
            return {
                id: id,
                label: label,
                alpha: true,
                get: () => tinycolor(target().color).setAlpha(target().opacity),
                set: color => {
                    target().color = color.toRgbString();
                    target().opacity = color.getAlpha();
                    apply(target());
                }
            };
        }

        // Artwork tile under the cursor, resolved from its 'art-no-<i>' class.
        function artworkSlot() {
            const node = menuTrigger.find(node => /\bart-no-\d\b/.test(node.getAttribute('class')));
            if (node == null)
                return null;
            const index = parseInt(/\bart-no-(\d)\b/.exec(node.getAttribute('class'))[1], 10);
            return {
                get: () => page().artwork.images[index],
                set: ref => { page().artwork.images[index] = ref; }
            };
        }

        function buildOptions(select, obj) {
            select.empty();
            obj.forEach((name, index) => select.append($('<option>', { value: index, text: name })));
        }

        const artworkMenu = colorMenu([
            rgbaPicker('artwork-background-picker', 'Background', () => page().artwork.background,
                value => SVG.select('.artwork-background').fill(value)),
            rgbaPicker('border-color-picker', 'Border', () => page().artwork.border,
                value => SVG.select('.artwork-border').stroke(value))
        ], { }, {
            show: function(opt) {
                const artwork = page().artwork;
                buildOptions(opt.inputs.style.$input, CG.layouts.styles.map(style => style[0]));
                opt.inputs.style.$input.val(artwork.style);
                buildOptions(opt.inputs.variant.$input, CG.layouts.styles[artwork.style][1]);
                opt.inputs.variant.$input.val(artwork.variant);

                const handle = $('#custom-handle');
                $('#border-width-slider').slider({
                    min: 0, max: 10,
                    value: artwork.border.width,
                    create: function() { handle.text($(this).slider('value')) },
                    slide: (event, ui) => handle.text(ui.value),
                    change: (event, ui) => {
                        artwork.border.width = ui.value;
                        SVG.select('.artwork-border').stroke(artwork.border);
                    }
                });
            }
        });
        const artworkPickers = artworkMenu.items;
        artworkMenu.items = imageItems(artworkSlot, {
            change: {
                name: 'Settings',
                icon: 'fa-cog',
                items: {
                    style: {
                        name: '<label class="mb-1">Style</label>',
                        type: 'select',
                        isHtmlName: true,
                        events: {
                            change: function(ev) {
                                const artwork = page().artwork;
                                artwork.style = parseInt($(this).val(), 10);
                                artwork.variant = 0;
                                app.render();
                                buildOptions(ev.data.inputs.variant.$input, CG.layouts.styles[artwork.style][1]);
                            }
                        }
                    },
                    variant: {
                        name: '<label class="mb-1">Variant</label>',
                        type: 'select',
                        isHtmlName: true,
                        events: {
                            change: function() {
                                page().artwork.variant = parseInt($(this).val(), 10);
                                app.render();
                            }
                        }
                    },
                    sep1: '----',
                    background: artworkPickers['artwork-background-picker'],
                    borderColor: artworkPickers['border-color-picker'],
                    borderWidth: {
                        type: 'html',
                        html: '<div id="border-width-slider" class="mt-0"><div id="custom-handle" class="ui-slider-handle"></div></div>'
                    },
                    sep2: '----',
                    restore: {
                        name: 'Restore defaults',
                        icon: 'fa-undo',
                        callback: function() {
                            setPickers({
                                'artwork-background-picker': tinycolor('#00000000'),
                                'border-color-picker': tinycolor('#00000000')
                            });
                            $('#border-width-slider').slider('value', 0);
                            $('#custom-handle').text('0');
                            return false;
                        }
                    }
                }
            }
        });
        // Keep the original item order: Edit, Load, Settings, ----, Cut, ...
        artworkMenu.items = reorder(artworkMenu.items, [ 'edit', 'load', 'change' ]);

        function omit(items, keys) {
            keys.forEach(key => delete items[key]);
            return items;
        }

        function reorder(items, first) {
            const result = { };
            first.forEach(key => { result[key] = items[key]; });
            Object.keys(items).forEach(key => {
                if (!(key in result))
                    result[key] = items[key];
            });
            return result;
        }

        const menus = {
            page: {
                mainImg: {
                    include: [ '.page-image' ],
                    exclude: [ '.page-ribbon-bkg' ],
                    options: {
                        items: imageItems(() => ({
                            get: () => page().mainImg,
                            set: ref => { page().mainImg = ref; }
                        }))
                    }
                },
                ribbon: {
                    include: [ '.page-ribbon-bkg' ],
                    options: {
                        events: { hide: redrawOnHide },
                        items: reorder(omit(imageItems(() => ({
                            get: () => page().ribbon.background,
                            set: ref => { page().ribbon.background = ref; }
                        }), {
                            text: {
                                name: 'Change text',
                                type: 'text',
                                value: () => page().ribbon.text,
                                events: {
                                    keyup: function(ev) {
                                        page().ribbon.text = $(ev.target).val();
                                        redrawFlag = true;
                                    }
                                }
                            },
                            load: {
                                name: 'Load background',
                                icon: 'fa-file-image-o',
                                callback: function() {
                                    chooseFile('image/*').then(file => {
                                        $.overlay('show');
                                        return CG.assets.fromBlob(file).then(asset => {
                                            page().ribbon.background = new ImageRef(asset);
                                            app.render();
                                        });
                                    }).catch(app.reportError);
                                }
                            },
                            font: {
                                name: 'Change font',
                                icon: 'fa-font',
                                callback: function() {
                                    app.changeFont(font => {
                                        page().ribbon.font = font;
                                        app.render();
                                    });
                                }
                            },
                            remove: {
                                name: 'Remove',
                                icon: 'fa-times',
                                callback: function() {
                                    const ribbon = page().ribbon;
                                    ribbon.background = new ImageRef();
                                    ribbon.text = null;
                                    ribbon.font = new FontRef(Page.defaultFont.ribbon, 'built-in');
                                    app.render();
                                }
                            }
                        }), [ 'edit' ]), [ 'text', 'load', 'font' ])
                    }
                },
                artwork: {
                    include: [ '.artwork' ],
                    options: artworkMenu
                }
            },
            cover: {
                image: {
                    include: [ '.cover-image' ],
                    options: {
                        items: imageItems(() => ({
                            get: () => cover().image,
                            set: ref => { cover().image = ref; }
                        }))
                    }
                },
                title: {
                    include: [ '.cover-title' ],
                    options: titleMenu('cover')
                },
                subtitle: {
                    include: [ '.cover-subtitle' ],
                    options: subtitleMenu('cover')
                }
            },
            rear: {
                qrcode: {
                    include: [ '.qrcode' ],
                    options: colorMenu([
                        { id: 'code-bkg-picker', label: 'Code color', get: () => rear().qrColor,
                          set: color => $('.qrcode > .fg').css('fill', rear().qrColor = color.toHexString()) }
                    ], {
                        edit_url: {
                            name: 'Change QR code content',
                            type: 'text',
                            value: () => rear().url,
                            events: {
                                keyup: function(ev) {
                                    if (rear().url != $(ev.target).val()) {
                                        rear().url = $(ev.target).val();
                                        redrawFlag = true;
                                    }
                                }
                            }
                        },
                        sep: '----',
                        restore: {
                            name: 'Restore defaults',
                            icon: 'fa-undo',
                            callback: function() {
                                setPickers({ 'code-bkg-picker': Rear.defaults.qrColor });
                                if (rear().url != Rear.HOME_URL) {
                                    rear().url = Rear.HOME_URL;
                                    redrawFlag = true;
                                }
                                return false;
                            }
                        }
                    })
                },
                background: {
                    include: [ '.rear-outline' ],
                    options: colorMenu([
                        { id: 'outline-color-picker', label: 'Outline color', get: () => rear().outlineColor,
                          set: color => SVG.select('.rear-outline').fill(rear().outlineColor = color.toHexString()) },
                        { id: 'separating-color-picker', label: 'Separating color', get: () => rear().separatingColor,
                          set: color => SVG.select('.rear-separator').fill(rear().separatingColor = color.toHexString()) }
                    ], {
                        sep: '----',
                        restore: {
                            name: 'Restore defaults',
                            icon: 'fa-undo',
                            callback: () => setPickers({
                                'outline-color-picker': Rear.defaults.outlineColor,
                                'separating-color-picker': Rear.defaults.separatingColor
                            })
                        }
                    })
                },
                title: {
                    include: [ '.rear-title' ],
                    exclude: [ '.rear-subtitle' ],
                    options: titleMenu('rear')
                },
                subtitle: {
                    include: [ '.rear-subtitle' ],
                    options: subtitleMenu('rear')
                }
            }
        };
        // The QR code menu lists the URL field first.
        menus.rear.qrcode.options.items = reorder(menus.rear.qrcode.options.items, [ 'edit_url' ]);

        function hits(ev) {
            return function(selector) {
                return SVG.select(selector).members.some(elem => {
                    const point = elem.point(ev.pageX, ev.pageY);
                    const inside = elem.inside(point.x, point.y);
                    if (inside && !menuTrigger.includes(elem.node))
                        menuTrigger.push(elem.node);
                    return inside;
                });
            };
        }

        function attach() {
            $.contextMenu({
                selector: '.page',
                className: 'contextmenu',
                hideOnSecondTrigger: true,
                build: function($trigger, ev) {
                    menuTrigger = [];
                    const hit = hits(ev);
                    const active = menus[app.getCurrentType()];
                    const menu = Object.values(active).find(menu =>
                        (menu.include || [ ]).some(hit) && !(menu.exclude || [ ]).some(hit));
                    return menu ? menu.options : false;
                }
            });
        }

        return { menus, attach };
    }

    CG.menus = { create };
})(window.CG = window.CG || {});
