// Browser-compatibility repair of OpenType/CFF fonts.
// Firefox validates web fonts with OTS, which rejects a Type 2 `cntrmask`
// that follows `hintmask` or a moveto in the same glyph. Older fonts
// (e.g. HelveticaNeueCE) contain such charstrings. Turning the operator into
// `hintmask` has the same length and the same mask bytes and only affects
// hinting, so outlines and metrics are untouched.
(function(CG) {
    'use strict';

    const OP_HINTMASK = 19, OP_CNTRMASK = 20, OP_CALLSUBR = 10, OP_RETURN = 11,
          OP_ENDCHAR = 14, OP_CALLGSUBR = 29, OP_ESCAPE = 12;
    const HINT_STEMS = 0, HINT_MASKED = 1;
    const MAX_SUBR_DEPTH = 10;

    function u16(b, o) { return (b[o] << 8) | b[o + 1]; }
    function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

    function offset(b, o, size) {
        let value = 0;
        for (let i = 0; i < size; i++)
            value = value * 256 + b[o + i];
        return value;
    }

    // CFF INDEX at `pos`: returns absolute [start, end) ranges of its items.
    function readIndex(b, pos) {
        const count = u16(b, pos);
        if (count === 0)
            return { items: [ ], end: pos + 2 };
        const size = b[pos + 2];
        const base = pos + 3 + (count + 1) * size - 1;
        const items = [ ];
        for (let i = 0; i < count; i++)
            items.push([ base + offset(b, pos + 3 + i * size, size), base + offset(b, pos + 3 + (i + 1) * size, size) ]);
        return { items, end: base + offset(b, pos + 3 + count * size, size) };
    }

    // CFF DICT -> { operator: [operands] }; two-byte operators are keyed 1200 + n.
    function readDict(b, start, end) {
        const dict = { };
        let operands = [ ];
        for (let i = start; i < end;) {
            const v = b[i];
            if (v <= 21) {
                const op = v === OP_ESCAPE ? 1200 + b[i + 1] : v;
                i += v === OP_ESCAPE ? 2 : 1;
                dict[op] = operands;
                operands = [ ];
            } else if (v === 28) {
                operands.push((u16(b, i + 1) << 16) >> 16);
                i += 3;
            } else if (v === 29) {
                operands.push(u32(b, i + 1) | 0);
                i += 5;
            } else if (v === 30) {
                i++;
                while (i < end && (b[i] & 0x0F) !== 0x0F && (b[i] >> 4) !== 0x0F)
                    i++;
                operands.push(0);
                i++;
            } else if (v >= 32 && v <= 246) {
                operands.push(v - 139);
                i++;
            } else if (v >= 247 && v <= 250) {
                operands.push((v - 247) * 256 + b[i + 1] + 108);
                i += 2;
            } else if (v >= 251 && v <= 254) {
                operands.push(-(v - 251) * 256 - b[i + 1] - 108);
                i += 2;
            } else {
                throw new Error('Bad DICT');
            }
        }
        return dict;
    }

    function localSubrs(b, cff, privateOperands) {
        if (!privateOperands)
            return [ ];
        const [ size, at ] = privateOperands;
        const priv = readDict(b, cff + at, cff + at + size);
        return priv[19] ? readIndex(b, cff + at + priv[19][0]).items : [ ];
    }

    function bias(count) {
        return count < 1240 ? 107 : count < 33900 ? 1131 : 32768;
    }

    // Walks one glyph like OTS does; records cntrmask operators to rewrite.
    function scanGlyph(b, range, gsubrs, lsubrs, patches) {
        const ctx = { stack: [ ], stems: 0, state: HINT_STEMS, widthSeen: false, done: false };

        function clear() {
            ctx.stack.length = 0;
        }

        function run(start, end, depth) {
            if (depth > MAX_SUBR_DEPTH)
                throw new Error('Subroutine nesting too deep');
            let i = start;
            while (i < end && !ctx.done) {
                const v = b[i];
                if (v === 28) {
                    ctx.stack.push((u16(b, i + 1) << 16) >> 16);
                    i += 3;
                } else if (v >= 32 && v <= 246) {
                    ctx.stack.push(v - 139);
                    i++;
                } else if (v >= 247 && v <= 250) {
                    ctx.stack.push((v - 247) * 256 + b[i + 1] + 108);
                    i += 2;
                } else if (v >= 251 && v <= 254) {
                    ctx.stack.push(-(v - 251) * 256 - b[i + 1] - 108);
                    i += 2;
                } else if (v === 255) {
                    ctx.stack.push(NaN);
                    i += 5;
                } else if (v === OP_ESCAPE) {
                    escaped(b[i + 1]);
                    i += 2;
                } else if (v === OP_CALLSUBR || v === OP_CALLGSUBR) {
                    const subrs = v === OP_CALLSUBR ? lsubrs : gsubrs;
                    const index = ctx.stack.pop() + bias(subrs.length);
                    if (!(index >= 0 && index < subrs.length))
                        throw new Error('Bad subroutine');
                    run(subrs[index][0], subrs[index][1], depth + 1);
                    i++;
                } else if (v === OP_RETURN) {
                    return;
                } else if (v === OP_ENDCHAR) {
                    ctx.done = true;
                    return;
                } else if (v === 1 || v === 3 || v === 18 || v === 23) {
                    // hstem, vstem, hstemhm, vstemhm
                    ctx.stems += ctx.stack.length >> 1;
                    ctx.widthSeen = true;
                    clear();
                    i++;
                } else if (v === OP_HINTMASK || v === OP_CNTRMASK) {
                    const n = ctx.stack.length;
                    if (n > 0 && !(!ctx.widthSeen && n === 1))
                        ctx.stems += n >> 1;
                    if (v === OP_CNTRMASK && ctx.state === HINT_MASKED)
                        patches.push(i);
                    if (v === OP_HINTMASK || ctx.state === HINT_MASKED)
                        ctx.state = HINT_MASKED;
                    ctx.widthSeen = true;
                    clear();
                    i += 1 + ((ctx.stems + 7) >> 3);
                } else if (v === 4 || v === 21 || v === 22) {
                    // vmoveto, rmoveto, hmoveto
                    ctx.state = HINT_MASKED;
                    ctx.widthSeen = true;
                    clear();
                    i++;
                } else if (v <= 31) {
                    clear();
                    i++;
                } else {
                    throw new Error('Bad charstring');
                }
            }
        }

        function escaped(op) {
            const s = ctx.stack;
            switch (op) {
                case 3: case 4: case 15: case 10: case 11: case 12: case 24:  // and or eq add sub div mul
                    s.pop(); s.pop(); s.push(NaN); break;
                case 5: case 9: case 14: case 26:                              // not abs neg sqrt
                    s.pop(); s.push(NaN); break;
                case 18: s.pop(); break;                                       // drop
                case 27: s.push(s[s.length - 1]); break;                       // dup
                case 28: s.push(s.pop(), s.pop()); break;                      // exch
                case 23: s.push(NaN); break;                                   // random
                case 22: s.length -= 3; break;                                 // ifelse
                case 20: case 21: case 29: case 30:                            // put get index roll
                    throw new Error('Unsupported charstring operator');
                default: clear();                                              // dotsection, flex family
            }
        }

        run(range[0], range[1], 0);
    }

    // Returns absolute offsets of the cntrmask bytes to rewrite in a CFF table at `cff`.
    function findPatches(b, cff) {
        const nameIndex = readIndex(b, cff + b[cff + 2]);
        const topIndex = readIndex(b, nameIndex.end);
        const stringIndex = readIndex(b, topIndex.end);
        const gsubrs = readIndex(b, stringIndex.end).items;
        const top = readDict(b, topIndex.items[0][0], topIndex.items[0][1]);
        if (!top[17])
            return [ ];

        const glyphs = readIndex(b, cff + top[17][0]).items;
        let subrsFor;
        if (top[1236] && top[1237]) {
            // CID-keyed: FDArray + FDSelect choose the Private DICT per glyph.
            const fdLocal = readIndex(b, cff + top[1236][0]).items
                .map(([ s, e ]) => localSubrs(b, cff, readDict(b, s, e)[18]));
            const fdOf = new Array(glyphs.length).fill(0);
            const sel = cff + top[1237][0];
            if (b[sel] === 0) {
                for (let g = 0; g < glyphs.length; g++)
                    fdOf[g] = b[sel + 1 + g];
            } else if (b[sel] === 3) {
                const ranges = u16(b, sel + 1);
                for (let r = 0; r < ranges; r++) {
                    const first = u16(b, sel + 3 + r * 3), fd = b[sel + 5 + r * 3];
                    const next = u16(b, sel + 6 + r * 3);
                    for (let g = first; g < next && g < glyphs.length; g++)
                        fdOf[g] = fd;
                }
            } else {
                throw new Error('Unsupported FDSelect');
            }
            subrsFor = g => fdLocal[fdOf[g]] || [ ];
        } else {
            const lsubrs = localSubrs(b, cff, top[18]);
            subrsFor = () => lsubrs;
        }

        const patches = [ ];
        glyphs.forEach((range, g) => scanGlyph(b, range, gsubrs, subrsFor(g), patches));
        return Array.from(new Set(patches));
    }

    function tableChecksum(b, start, length) {
        let sum = 0;
        for (let i = 0; i < length; i += 4) {
            const word = ((b[start + i] << 24) | ((b[start + i + 1] || 0) << 16) |
                          ((b[start + i + 2] || 0) << 8) | (b[start + i + 3] || 0)) >>> 0;
            sum = (sum + word) >>> 0;
        }
        return sum;
    }

    // Returns bytes accepted by strict browser font sanitizers; the input is
    // returned unchanged when nothing needs fixing or the font is not parseable.
    function forBrowser(bytes) {
        try {
            if (u32(bytes, 0) !== 0x4F54544F)   // 'OTTO' (OpenType with CFF outlines)
                return bytes;
            const tables = u16(bytes, 4);
            for (let t = 0; t < tables; t++) {
                const record = 12 + t * 16;
                if (u32(bytes, record) !== 0x43464620)   // 'CFF '
                    continue;
                const start = u32(bytes, record + 8), length = u32(bytes, record + 12);
                const patches = findPatches(bytes, start);
                if (!patches.length)
                    return bytes;

                const out = bytes.slice();
                patches.forEach(at => { out[at] = OP_HINTMASK; });
                const sum = tableChecksum(out, start, length);
                out[record + 4] = sum >>> 24; out[record + 5] = (sum >>> 16) & 0xFF;
                out[record + 6] = (sum >>> 8) & 0xFF; out[record + 7] = sum & 0xFF;
                return out;
            }
        } catch (err) {
            console.warn('Font repair skipped:', err.message);
        }
        return bytes;
    }

    CG.fontRepair = { forBrowser };
})(window.CG = window.CG || {});
