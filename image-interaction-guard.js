/* Suppress browser image menus without consuming gameplay gestures or drags. */
(() => {
    'use strict';
    const images = 'img, svg, canvas, input[type="image"], .player-character-button';
    document.addEventListener('contextmenu', event => {
        if (event.target?.closest?.(images)) event.preventDefault();
        // Keep propagation: map nodes still own their detail-opening behavior.
    }, { capture: true });
})();
