// Locale data and calendar arithmetic (weeks start on Monday).
(function(CG) {
    'use strict';

    const locale = {
        eng: {
            dayName: [ 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY' ],
            monthName: [ 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December' ],
            holiday: [
                [ [ 1, "New Year", true ], [ 6, "Three Kings' Day", true ], [ 21, "Grandma's Day", false ], [ 22, "Grandpa's Day", false ] ],
                [ [ 14, "Valentine's Day", false ] ],
                [ [ 8, "Women's Day", false ], [ 21, "Spring", false ] ],
                [],
                [ [ 1, "Labour Day", true ], [ 3, "Constitution Day", true ], [ 26, "Mother's Day", false ] ],
                [ [ 1, "Children's Day", false ], [ 22, "Summer", false ], [ 23, "Father's Day", false ] ],
                [],
                [ [ 15, "The Assumption", true ] ],
                [ [ 23, "Autumn", false ] ],
                [ [ 31, "Halloween", false ] ],
                [ [ 1, "All Saints' Day", true ], [ 11, "Independence Day", true ], [ 30, "St. Andrew's Day", false ] ],
                [ [ 6, "Saint Nicholas Day", false ], [ 22, "Winter", false ], [ 24, "Christmas Eve", false ], [ 25, "Christmas Day", true ], [ 26, "Second Day of Christmas", true ], [ 31, "New Year Eve", false ] ]
            ],
            movingHoliday: [ 'Easter', 'Easter Monday', 'Green week', 'Corpus Christi' ],
            timeChange: [
                { month:  3, name: 'Summer time change' },
                { month: 10, name: 'Winter time change' }
            ]
        },
        pl: {
            dayName: [ 'PONIEDZIAŁEK', 'WTOREK', 'ŚRODA', 'CZWARTEK', 'PIĄTEK', 'SOBOTA', 'NIEDZIELA' ],
            monthName: [ 'Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień' ],
            holiday: [
                [ [ 1, 'Nowy Rok', true ], [ 6, 'Święto Trzech Króli', true ], [ 21, 'Dzień Babci', false ], [ 22, 'Dzień Dziadka', false ] ],
                [ [ 14, 'Walentynki', false ] ],
                [ [ 8, 'Dzień Kobiet', false ], [ 21, 'Wiosna', false ] ],
                [],
                [ [ 1, 'Dzień Pracy', true ], [ 3, 'Święto Konstytucji 3. maja', true ], [ 26, 'Dzień Matki', false ] ],
                [ [ 1, 'Dzień Dziecka', false ], [ 22, 'Lato', false ], [ 23, 'Dzień Ojca', false ] ],
                [],
                [ [ 15, 'Wniebowzięcie NMP', true ] ],
                [ [ 23, 'Jesień', false ] ],
                [ [ 31, 'Halloween', false ] ],
                [ [ 1, 'Wszystkich Świętych', true ], [ 2, 'Zaduszki', false ], [ 11, 'Dzień Niepodległości', true ], [ 30, 'Andrzejki', false ] ],
                [ [ 6, 'Mikołajki', false ], [ 22, 'Zima', false ], [ 24, 'Wigilia', false ], [ 25, 'Boże Narodzenie', true ], [ 26, '2. dzień Bożego Narodzenia', true ], [ 31, 'Sylwester', false ] ]
            ],
            movingHoliday: [ 'Wielkanoc', 'Poniedziałek Wielkanocny', 'Zielone Świątki', 'Boże Ciało' ],
            timeChange: [
                { month:  3, name: 'Letnia zmiana czasu' },
                { month: 10, name: 'Zimowa zmiana czasu' }
            ]
        }
    };

    // Days after Easter Sunday: Easter, Easter Monday, Pentecost, Corpus Christi.
    const movingHolidayShift = [ 0, 1, 49, 60 ];

    // Dates are created at 01:00 so that DST shifts never move them to another day.
    function createDate(y, m, d) {
        return new Date(y, m - 1, d, 1);
    }

    // 0 = Monday ... 6 = Sunday
    function getDayOfWeek(y, m, d) {
        return (createDate(y, m, d).getDay() + 13) % 7;
    }

    function isLeapYear(y) {
        return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    }

    function getMonthLength(y, m) {
        if (m === 2)
            return isLeapYear(y) ? 29 : 28;
        return 31 - (m - 1) % 7 % 2;
    }

    // Number of (partial) weeks the month spans.
    function getWeekOfMonth(y, m) {
        const firstDay = getDayOfWeek(y, m, 1);
        const lenMonth = getMonthLength(y, m);
        const firstWeek = 7 - firstDay;
        const lastWeek = (lenMonth + firstDay - 7) % 7;
        const restMonth = lenMonth - (firstWeek + lastWeek);
        return restMonth / 7 + (firstWeek !== 0) + (lastWeek !== 0);
    }

    function getLastWeekLength(y, m) {
        return (getMonthLength(y, m) + getDayOfWeek(y, m, 1) - 7) % 7;
    }

    function getLastDayOfWeek(y, m, dayOfWeek) {
        const monthLength = getMonthLength(y, m);
        let shift = dayOfWeek - getDayOfWeek(y, m, monthLength);
        if (shift > 0)
            shift -= 7;
        return createDate(y, m, monthLength + shift);
    }

    // Anonymous Gregorian algorithm (Meeus/Jones/Butcher).
    function getEasterDay(y) {
        const a = y % 19;
        const b = Math.floor(y / 100);
        const c = y % 100;
        const d = Math.floor(b / 4);
        const e = b % 4;
        const f = Math.floor((b + 8) / 25);
        const g = Math.floor((b - f + 1) / 3);
        const h = (19 * a + b - d - g + 15) % 30;
        const i = Math.floor(c / 4);
        const k = c % 4;
        const l = (32 + 2 * e + 2 * i - h - k) % 7;
        const m = Math.floor((a + 11 * h + 22 * l) / 451);
        const n = h + l - 7 * m + 114;
        return createDate(y, Math.floor(n / 31), n % 31 + 1);
    }

    function addDays(date, days) {
        date.setHours(24 * days + 1);
    }

    const holidayCache = new Map();

    // Returns [ [ day, name, isPublicHoliday ], ... ] for every month of the year.
    function getHolidays(year, lang) {
        const key = lang + ':' + year;
        if (holidayCache.has(key))
            return holidayCache.get(key);

        const loc = locale[lang];
        const dates = loc.holiday.map(month => month.slice());

        const easter = getEasterDay(year);
        movingHolidayShift.forEach((shift, i) => {
            const date = new Date(easter);
            addDays(date, shift);
            dates[date.getMonth()].push([ date.getDate(), loc.movingHoliday[i], true ]);
        });

        // Time changes happen on the last Sunday of the month.
        loc.timeChange.forEach(change => {
            const date = getLastDayOfWeek(year, change.month, 6);
            dates[date.getMonth()].push([ date.getDate(), change.name, false ]);
        });

        holidayCache.set(key, dates);
        return dates;
    }

    // Holidays falling on the given day: [ { name, special } ].
    function holidaysOn(y, m, d, lang) {
        return getHolidays(y, lang)[m - 1]
            .filter(entry => entry[0] === d)
            .map(entry => ({ name: entry[1], special: entry[2] }));
    }

    CG.locale = locale;
    CG.calendar = {
        getDayOfWeek,
        getMonthLength,
        getWeekOfMonth,
        getLastWeekLength,
        getEasterDay,
        holidaysOn
    };
})(window.CG = window.CG || {});
