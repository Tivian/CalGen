// Artwork tile layouts. Index = style; a style draws max(1, style) tiles.
// Offsets are relative to the artwork origin (1400, 1990) in page units.
(function(CG) {
    'use strict';

    const tiles = [
        { size: [ 520, 760 ], shift: [
            [ [   0,   0 ] ]
        ] },
        { size: 520, shift: [
            [ [   0, 120 ] ]
        ] },
        { size: 365, shift: [
            [ [  77,  10 ], [ 155, 385 ] ],
            [ [   0,   0 ], [ 155, 395 ] ]
        ] },
        { size: 250, shift: [
            [ [   8,  90 ], [ 262, 255 ], [   8, 420 ] ],
            [ [   8, 128 ], [ 262, 255 ], [   8, 382 ] ],
            [ [   0,   2 ], [   0, 255 ], [   0, 508 ] ],
            [ [ 135,   2 ], [ 135, 255 ], [ 135, 508 ] ],
            [ [ 270,   2 ], [ 270, 255 ], [ 270, 508 ] ]
        ] },
        { size: 250, shift: [
            [ [   7,  30 ], [ 267, 200 ], [   7, 310 ], [ 267, 480 ] ],
            [ [   8, 128 ], [ 262, 128 ], [   8, 382 ], [ 262, 382 ] ],
            [ [   0, 120 ], [ 270, 120 ], [   0, 390 ], [ 270, 390 ] ],
            [ [   0,   0 ], [ 270,   0 ], [   0, 510 ], [ 270, 510 ] ]
        ] },
        { size: 250, shift: [
            [ [   5,   2 ], [ 265,  85 ], [   5, 255 ], [ 265, 426 ], [   5, 508 ] ],
            [ [   5,   2 ], [ 265, 128 ], [   5, 255 ], [ 265, 381 ], [   5, 508 ] ],
            [ [   0,   0 ], [ 270,   0 ], [ 135, 255 ], [   0, 510 ], [ 270, 510 ] ],
            [ [   8,   0 ], [ 262,   0 ], [ 135, 255 ], [   8, 510 ], [ 262, 510 ] ]
        ] },
        { size: 250, shift: [
            [ [   8,   2 ], [ 262,   2 ], [   8, 255 ], [ 262, 255 ], [   8, 508 ], [ 262, 508 ] ],
            [ [   8,   1 ], [ 262,   1 ], [   8, 255 ], [ 262, 255 ], [   8, 509 ], [ 262, 509 ] ],
            [ [   0,   0 ], [ 270,   0 ], [   0, 255 ], [ 270, 255 ], [   0, 510 ], [ 270, 510 ] ]
        ] }
    ];

    // [ style name, [ variant names ] ], same order as `tiles`.
    const styles = [
        [ 'One rectangle', [ 'Filling' ] ],
        [ 'One square',    [ 'Centered' ] ],
        [ 'Two squares',   [ 'Shifted', 'Distanced' ] ],
        [ 'Three squares', [ 'Spread', 'Adjacent', 'Left column', 'Middle column', 'Right column' ] ],
        [ 'Four squares',  [ 'Shifted', 'Adjacent', 'Adjacent with margin', 'Spread' ] ],
        [ 'Five squares',  [ 'Shifted', 'Adjacent', 'Arranged in letter X', 'Adjacent arranged in letter X' ] ],
        [ 'Six squares',   [ 'Adjacent', 'Adjacent with little margin', 'Spread' ] ]
    ];

    const MAX_TILES = 6;

    // Absolute rectangles of the tiles for the given style/variant.
    function tileRects(style, variant) {
        const tile = tiles[style];
        const size = Array.isArray(tile.size) ?
            { width: tile.size[0], height: tile.size[1] } :
            { width: tile.size, height: tile.size };
        const count = Math.max(1, style);

        return tile.shift[variant].slice(0, count).map(shift => ({
            x: 1400 + shift[0],
            y: 1990 + shift[1],
            width: size.width,
            height: size.height
        }));
    }

    CG.layouts = { styles, tileRects, MAX_TILES };
})(window.CG = window.CG || {});
