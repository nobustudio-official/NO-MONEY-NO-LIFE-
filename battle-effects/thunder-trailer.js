/* The original 1920px trailer lightning, anchored to the target in battle. */
(function (effects) {
    "use strict";
    const { clamp } = effects.paint;
    const noise = n => {
        const v = Math.sin(n * 472.632 + 714.1) * 15738.552;
        return v - Math.floor(v);
    };
    const fade = n => {
        const p = clamp(n);
        return 1 - p * p * (3 - 2 * p);
    };
    const strokes = [["#5866ff64", 62], ["#87bfff9e", 25], ["#fffdfb", 7]];

    function strike(ctx, p, height) {
        const tick = Math.floor(p * .68 * 16);
        ctx.globalAlpha *= fade((p - .62) / .38);
        for (let i = 0; i < 6; i++) {
            const offset = i * 60 - 150;
            let x = offset, y = -height;
            for (let j = 1; j <= 18; j++) {
                const jitter = (noise(i * 273 + j + tick * 176) - .5) * 340;
                const nextX = (jitter + offset) * (1 - j / 18) + 15 * Math.sin(j);
                const nextY = height * (j / 18 - 1);
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(nextX, nextY);
                // Layer each joint separately so the corners flare white.
                for (const [color, width] of strokes) {
                    ctx.strokeStyle = color;
                    ctx.lineWidth = width * (i === 2 ? 1 : .46);
                    ctx.stroke();
                }
                x = nextX;
                y = nextY;
            }
        }
    }

    function discharge(ctx, p, floorRoom = Infinity) {
        // Project the glow onto the ground when the lower HUD is close.
        // Transparent ellipse edges and fading forward sparks avoid a hard cut.
        const room = Number.isFinite(floorRoom) ? Math.max(4, floorRoom * .75) : Infinity;
        const floorScale = Math.min(1, room / 430);
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 430);
        glow.addColorStop(0, "#bddaff");
        glow.addColorStop(.33, "#bddaff60");
        glow.addColorStop(1, "#bddaff00");
        ctx.save();
        ctx.globalAlpha *= .8;
        ctx.scale(1, floorScale);
        ctx.fillStyle = glow;
        ctx.fillRect(-430, -430, 860, 860);
        ctx.restore();
        // Keep a small round flash at the actual landing point.
        if (floorScale < 1) {
            const radius = Math.min(42, room);
            const core = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
            core.addColorStop(0, "#fffdfb");
            core.addColorStop(.3, "#bddaff");
            core.addColorStop(1, "#bddaff00");
            ctx.save(); ctx.globalAlpha *= .8; ctx.fillStyle = core;
            ctx.fillRect(-radius, -radius, radius * 2, radius * 2); ctx.restore();
        }
        ctx.globalAlpha *= fade((p - .38) / .62);
        const sparkOpacity = ctx.globalAlpha;
        const projectY = y => y <= room * .5 ? y : room * .5 + room * .5 * (1 - Math.exp(-(y - room * .5) / (room * .5)));
        ctx.strokeStyle = "#bfeaff";
        const spread = 42 + (1 - (1 - p) ** 3) * 912;
        for (let i = 0; i < 51; i++) {
            const angle = noise(i + 12) * Math.PI * 2;
            const x = Math.cos(angle), y = Math.sin(angle);
            const distance = (.15 + noise(i + 561)) * spread;
            const end = distance + noise(i * 17 + 13) * 98 * (1 - p) + 6;
            const startY = projectY(y * distance), endY = projectY(y * end);
            ctx.globalAlpha = sparkOpacity * (Number.isFinite(room) ? fade((Math.max(startY, endY) - room * .4) / (room * .6)) : 1);
            ctx.lineWidth = 2 + noise(i + 31) * 5;
            ctx.beginPath();
            ctx.moveTo(x * distance, startY);
            ctx.lineTo(x * end, endY);
            ctx.stroke();
        }
    }

    effects.effects["thunder-trailer"] = function (ctx, scene, time, spell, timing) {
        const p = (time - timing.impact) / spell.tailMs;
        if (p < 0 || p >= 1) return;
        const scale = scene.unit / 48 * (spell.size / 100);
        const impact = scene.targetGround || scene.to;
        // Restore the low foot-level strike; adapt the discharge, not its anchor.
        const footLift = scene.targetGround ? scene.unit * .75 : 0;
        const bottom = scene.thunderImpactBottom ?? scene.height;
        const limit = Number.isFinite(bottom) ? bottom - scene.unit : Infinity;
        const y = Math.max(0, Math.min(impact.y - footLift, limit));
        const floorRoom = Number.isFinite(bottom) ? Math.max(0, bottom - y) / scale : Infinity;
        ctx.save();
        try {
            ctx.translate(impact.x, y);
            ctx.scale(scale, scale);
            ctx.globalCompositeOperation = "lighter";
            const opacity = ctx.globalAlpha;
            // Retain the visible proportion of the original 1170px bolt above the hit.
            strike(ctx, p, (y / scale) * (1170 / 751));
            ctx.globalAlpha = opacity;
            discharge(ctx, p, floorRoom);
        } finally {
            ctx.restore();
        }
    };
})(window.BattleEffects);
