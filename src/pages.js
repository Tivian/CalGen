// Calendar pages. Each page renders to a detached SVG document of
// PAGE_SIZE units; layouts are a direct port of the original designs.
//
// `project` passed to render() provides: lang, title, subtitle, start, pages.
(function(CG) {
    'use strict';

    const PAGE_SIZE = Object.freeze({ width: 2000, height: 2828 });
    const DEFAULT_FONT_SIZE = 100;
    const HOME_URL = 'https://tivian.github.io/CalGen/';

    const { FontRef, measureText } = CG.fonts;
    const { ImageRef } = CG.assets;

    function toFont(value, defaultName) {
        if (value instanceof FontRef)
            return value;
        value = value || { };
        return new FontRef(value.name || defaultName, value.src);
    }

    function toImage(value) {
        if (value instanceof ImageRef)
            return value;
        return new ImageRef(value && value.src instanceof CG.assets.Asset ? value.src : null);
    }

    function blankPage() {
        const draw = SVG(document.createElement('div'))
            .addClass('page')
            .size(PAGE_SIZE.width, PAGE_SIZE.height);
        draw.rect(PAGE_SIZE.width, PAGE_SIZE.height).fill('#fff');
        return draw;
    }

    function text(draw, str, family, size) {
        return draw.plain(str).attr({
            'font-family': '"' + family + '"',
            'font-size': size
        });
    }

    function image(draw, ref, width, height) {
        return draw.image(ref.failed ? '' : ref.src)
            .size(width, height)
            .orElse('dummy');
    }

    // Loads fonts and images; failures are reported and rendering continues.
    async function loadResources(resources) {
        const results = await Promise.allSettled(resources.map(res => res.load()));
        results.forEach((result, i) => {
            if (result.status === 'fulfilled')
                return;
            const res = resources[i];
            if (res instanceof ImageRef)
                res.failed = true;
            console.error(result.reason);
            $.snackbar('show', $('<span>').text('Can\'t load resource ' +
                (res instanceof FontRef ? res.name : '') + ': ' + result.reason.message).html(), 'danger');
        });
    }

    // Title fitted to 1730 units, with an outlined, blurred shadow.
    function drawTitle(draw, title, fontName, config, cssClass) {
        const width = 1730;
        const natural = measureText(title, fontName, DEFAULT_FONT_SIZE).width;
        if (!natural)
            return 200;

        const fontSize = width * DEFAULT_FONT_SIZE / natural;
        const y = 200 + measureText(title, fontName, fontSize).height;
        text(draw, title, fontName, fontSize)
            .addClass(cssClass)
            .stroke({ color: config.strokeColor, width: config.strokeWidth + config.shadowBlur / 2 })
            .fill(config.titleColor)
            .attr({ x: (PAGE_SIZE.width - width) / 2 - 15, y: y })
            .gaussianBlur(config.shadowBlur);
        return y;
    }

    class Cover {
        constructor(options) {
            this.config = $.extend(true, { }, Cover.defaults, options);
            this.config.image = toImage(options && options.image);
            this.config.font = toFont(options && options.font, Cover.defaultFont);
        }

        async render(project) {
            await loadResources([ this.config.image, this.config.font ]);

            const draw = blankPage();
            const img = this.config.image;
            const fontName = this.config.font.name;

            const width = 1500;
            const height = width * ((img.height / img.width) || 1);
            image(draw, img, width, height)
                .addClass('cover-image')
                .attr({ x: (PAGE_SIZE.width - width) / 2, y: (PAGE_SIZE.height - height) / 2 });

            drawTitle(draw, project.title || '', fontName, this.config, 'cover-title');

            const subtitle = project.subtitle || '';
            const measure = measureText(subtitle, fontName, DEFAULT_FONT_SIZE);
            text(draw, subtitle, fontName, DEFAULT_FONT_SIZE)
                .addClass('cover-subtitle')
                .fill(this.config.subtitleColor)
                .attr({ x: 1000 - 0.5 * measure.width, y: 2490 - measure.height });

            return draw;
        }

        toString() {
            return '_Cover';
        }

        toJSON() {
            return { config: this.config };
        }
    }

    Cover.defaults = {
        image: null,
        font: null,
        shadowBlur: 7,
        strokeWidth: 8,
        strokeColor: 'Black',
        titleColor: 'Crimson',
        subtitleColor: 'Crimson'
    };
    Cover.defaultFont = 'Palatino Linotype';

    class Rear {
        constructor(options) {
            this.config = $.extend(true, { }, Rear.defaults, options);
            this.config.font = toFont(options && options.font, Rear.defaultFont);
            if (this.config.url == null)
                this.config.url = HOME_URL;
        }

        // onProgress(i, total) is called after each page thumbnail.
        async render(project, onProgress) {
            await loadResources([ this.config.font ]);

            const draw = blankPage();
            const fontName = this.config.font.name;

            const titleY = drawTitle(draw, project.title || '', fontName, this.config, 'rear-title');

            const subtitle = project.subtitle || '';
            const natural = measureText(subtitle, fontName, DEFAULT_FONT_SIZE).width;
            if (natural) {
                const fontSize = 800 * DEFAULT_FONT_SIZE / natural;
                text(draw, subtitle, fontName, fontSize)
                    .addClass('rear-subtitle')
                    .fill(this.config.subtitleColor)
                    .attr({ x: 1050, y: titleY + 1.3 * measureText(subtitle, fontName, fontSize).height });
            }

            draw.rect(1354, 1418)
                .addClass('rear-outline')
                .fill(this.config.outlineColor)
                .attr({ x: 323, y: 881 });
            draw.rect(1340, 1404)
                .addClass('rear-separator')
                .fill(this.config.separatingColor)
                .attr({ x: 330, y: 888 });

            // 4 x 3 grid of month thumbnails.
            const scale = 0.16;
            const count = Math.min(12, project.pages.length);
            for (let i = 0; i < count; i++) {
                const thumb = await project.pages[i].render(project);
                thumb.attr({
                    viewBox: '0 0 ' + PAGE_SIZE.width + ' ' + PAGE_SIZE.height,
                    width: PAGE_SIZE.width * scale,
                    height: PAGE_SIZE.height * scale
                });
                draw.nested().svg(thumb.svg())
                    .attr({ x: 342 + (i % 4) * 332, y: 900 + Math.floor(i / 4) * 464 });
                if (onProgress)
                    onProgress(i + 1, count);
            }

            if (this.config.url) {
                const qrCode = draw.nested()
                    .svg(QRCode.generateSVG(this.config.url, {
                        ecclevel: 'Q',
                        fillcolor: '#fff',
                        textcolor: this.config.qrColor,
                        margin: 4,
                        modulesize: 8
                    }).outerHTML)
                    .size(300, 300)
                    .attr({ x: 1500, y: 2500 });
                qrCode.children()[0].addClass('qrcode');
            }

            return draw;
        }

        toString() {
            return 'Rear';
        }

        toJSON() {
            return { config: this.config };
        }
    }

    Rear.defaults = {
        font: null,
        shadowBlur: 7,
        strokeWidth: 8,
        strokeColor: 'Black',
        titleColor: 'Crimson',
        subtitleColor: 'Crimson',
        outlineColor: 'Black',
        separatingColor: 'Red',
        url: null,
        qrColor: 'Black'
    };
    Rear.defaultFont = 'Palatino Linotype';
    Rear.HOME_URL = HOME_URL;

    class Page {
        constructor(options) {
            options = options || { };
            this.config = $.extend(true, { }, Page.defaults, options);
            const config = this.config;
            const font = options.font || { };
            const ribbon = options.ribbon || { };
            const images = (options.artwork && options.artwork.images) || [ ];

            config.font.month = toFont(font.month, Page.defaultFont.month);
            config.font.day = toFont(font.day, Page.defaultFont.day);
            config.font.holiday = toFont(font.holiday, Page.defaultFont.holiday);
            config.mainImg = toImage(options.mainImg);
            config.ribbon.font = toFont(ribbon.font, Page.defaultFont.ribbon);
            config.ribbon.background = toImage(ribbon.background);
            config.artwork.style = parseInt(config.artwork.style, 10) || 0;
            config.artwork.variant = parseInt(config.artwork.variant, 10) || 0;
            config.artwork.images = Object.seal(Array.from({ length: CG.layouts.MAX_TILES }, (_, i) => toImage(images[i])));
        }

        async render(project) {
            const config = this.config;
            await loadResources([
                config.mainImg, MONTH_NAME_FONT, config.font.day, config.font.holiday,
                config.ribbon.font, config.ribbon.background
            ].concat(config.artwork.images));

            const draw = blankPage();
            drawImages(draw, config);
            drawMonth(draw, config, project);
            drawArtwork(draw, config);
            return draw;
        }

        toString() {
            return this.config.year + '_' + this.config.month;
        }

        toJSON() {
            return { config: this.config };
        }
    }

    Page.defaults = {
        year: null,
        month: null,
        font: {
            month: null,
            day: null,
            holiday: null
        },
        mainImg: null,
        ribbon: {
            font: null,
            text: null,
            background: null,
            shadowColor: 'Black',
            shadowBlur: 15
        },
        artwork: {
            style: 0,
            variant: 0,
            background: { color: '#000', opacity: 0 },
            border: { color: '#000', opacity: 0, width: 0 },
            images: null
        },
        color: {
            month: 'Black',
            day: 'Black',
            holiday: {
                date: 'Crimson',
                normal: 'Black',
                special: 'DarkRed'
            },
            fade: {
                day: { color: '#808080', opacity: 0.3 },
                holiday: { color: '#DC0000', opacity: 0.3 }
            }
        }
    };
    Page.defaultFont = {
        month: 'Georgia',
        day: 'Georgia',
        holiday: 'Helvetica',
        ribbon: 'Arial'
    };

    // The original month style ('80px Georgia small-caps') parsed as the
    // unknown family "Georgia small-caps", so browsers fell back to their
    // default serif (Times). That look is kept explicitly.
    const MONTH_NAME_FONT = new FontRef('Times New Roman', 'built-in');

    function drawImages(draw, config) {
        image(draw, config.mainImg, 1832, 1832)
            .addClass('page-image')
            .attr({ x: 88, y: 114 });

        const ribbon = image(draw, config.ribbon.background, 814, 257)
            .addClass('page-ribbon-bkg')
            .attr({ x: 1107, y: 1680 })
            .gaussianBlur(config.ribbon.shadowBlur);

        if (typeof config.ribbon.text === 'string' && config.ribbon.text !== '') {
            draw.centeredText(config.ribbon.text, ribbon, { x: 10, y: 10 })
                .font(config.ribbon.font.name);
        }
    }

    function drawMonth(draw, config, project) {
        const { year, month, color } = config;
        const cal = CG.calendar;
        const loc = CG.locale[project.lang];
        const dayFont = config.font.day.name;
        const holidayFont = config.font.holiday.name;

        text(draw, loc.monthName[month - 1] + (project.start.year != year ? ' ' + year : ''), MONTH_NAME_FONT.name, 80)
            .fill(color.month)
            .attr({ x: 70, y: 2034 });

        for (let weekDay = 0; weekDay < 7; weekDay++) {
            const name = loc.dayName[weekDay];
            text(draw, name, dayFont, 20)
                .fill(weekDay >= 5 ? color.holiday.date : color.day)
                .attr({ x: 179 + weekDay * 182 - 0.5 * measureText(name, dayFont, 20).width, y: 2080 });
        }

        // The grid starts on the Monday of the first week (possibly in the previous month).
        let day, monthLength;
        const dayOfWeek = cal.getDayOfWeek(year, month, 1);
        if (dayOfWeek == 0) {
            day = 1;
            monthLength = cal.getMonthLength(year, month);
        } else {
            monthLength = month == 1 ? cal.getMonthLength(year - 1, 12) : cal.getMonthLength(year, month - 1);
            day = monthLength - dayOfWeek + 1;
        }

        // Six-week months: the days of the 6th week share cells with the 5th week.
        const hasSixthWeek = cal.getWeekOfMonth(year, month) > 5;
        const lastWeekLength = cal.getLastWeekLength(year, month);

        for (let week = 0; week < 5; week++) {
            for (let weekDay = 0; weekDay < 7; weekDay++) {
                if (day > monthLength) {
                    day = 1;
                    monthLength = cal.getMonthLength(year, month);
                }

                const isFade = (week == 0 && day > 7) || (week == 4 && day <= 7);
                const isExtraDays = week == 4 && hasSixthWeek && weekDay < lastWeekLength;
                const baseFill = weekDay <= 4 ?
                    (isFade ? color.fade.day : color.day) :
                    (isFade ? color.fade.holiday : color.holiday.date);
                // [0] = this day, [1] = the 6th-week day drawn in the same cell
                const fillStyle = [ baseFill, baseFill ];

                if (!isFade) {
                    const cellHolidays = [ cal.holidaysOn(year, month, day, project.lang) ];
                    if (isExtraDays)
                        cellHolidays.push(cal.holidaysOn(year, month, day + 7, project.lang));

                    cellHolidays.forEach((holidays, i) => {
                        holidays.forEach((holiday, j) => {
                            const label = holiday.name.toUpperCase();
                            const width = measureText(label, holidayFont, 10).width;

                            fillStyle[i] = (holiday.special || weekDay > 4 || fillStyle[i] == color.holiday.date) ?
                                color.holiday.date : color.day;
                            text(draw, label, holidayFont, 10)
                                .fill(holiday.special ? color.holiday.special : color.holiday.normal)
                                .attr({
                                    x: (i == 0 ? 105 : 258 - width) + weekDay * 182,
                                    y: (isExtraDays && i == 0 ? 2150 : 2215) + week * 130 - (holidays.length - j - 1) * 11
                                });
                        });
                    });
                }

                text(draw, (day++).toString(), dayFont, 40)
                    .fill(fillStyle[0])
                    .attr({ x: 250 + weekDay * 182, y: 2140 + week * 130, 'text-anchor': 'end' });

                draw.rect(165, 1.1)
                    .fill('#000')
                    .attr({ x: 99 + weekDay * 182, y: 2225 + week * 130 });

                if (isExtraDays) {
                    text(draw, (day + 6).toString(), dayFont, 40)
                        .fill(fillStyle[1])
                        .attr({ x: 110 + weekDay * 182, y: 2725 });

                    draw.rect(165, 1.1)
                        .fill('#000')
                        .attr({ x: 99 + weekDay * 182, y: 2680 });
                }

                if (weekDay != 6) {
                    draw.rect(1.1, 119)
                        .fill('#000')
                        .attr({ x: 272 + weekDay * 182, y: 2100 + week * 130 });
                }
            }
        }
    }

    function drawArtwork(draw, config) {
        const artwork = config.artwork;

        draw.rect(540, 780)
            .addClass('artwork-background')
            .fill(artwork.background)
            .attr({ x: 1390, y: 1980 });

        CG.layouts.tileRects(artwork.style, artwork.variant).forEach((rect, i) => {
            draw.rect(rect.width, rect.height)
                .addClass('artwork-border')
                .stroke(artwork.border).fill({ opacity: 0 })
                .attr({ x: rect.x, y: rect.y });

            image(draw, artwork.images[i], rect.width, rect.height)
                .addClass('artwork art-no-' + i)
                .attr({ x: rect.x, y: rect.y });
        });
    }

    CG.pages = { PAGE_SIZE, Cover, Rear, Page };
})(window.CG = window.CG || {});
