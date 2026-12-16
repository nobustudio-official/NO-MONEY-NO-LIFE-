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

    function discharge(ctx, p) {
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 430);
        glow.addColorStop(0, "#bddaff");
        glow.addColorStop(.33, "#bddaff60");
        glow.addColorStop(1, "#bddaff00");
        ctx.save();
        ctx.globalAlpha *= .8;
        ctx.fillStyle = glow;
        ctx.fillRect(-430, -430, 860, 860);
        ctx.restore();
        ctx.globalAlpha *= fade((p - .38) / .62);
        ctx.strokeStyle = "#bfeaff";
        const spread = 42 + (1 - (1 - p) ** 3) * 912;
        for (let i = 0; i < 51; i++) {
            const angle = noise(i + 12) * Math.PI * 2;
            const x = Math.cos(angle), y = Math.sin(angle);
            const distance = (.15 + noise(i + 561)) * spread;
            const end = distance + noise(i * 17 + 13) * 98 * (1 - p) + 6;
            ctx.lineWidth = 2 + noise(i + 31) * 5;
            ctx.beginPath();
            ctx.moveTo(x * distance, y * distance);
            ctx.lineTo(x * end, y * end);
            ctx.stroke();
        }
    }

    effects.effects["thunder-trailer"] = function (ctx, scene, time, spell, timing) {
        const p = (time - timing.impact) / spell.tailMs;
        if (p < 0 || p >= 1) return;
        const scale = scene.unit / 48 * (spell.size / 100);
        const impact = scene.targetGround || scene.to;
        // The specification aims near the target's body center. Reserve room
        // for the round landing glow, not just the point where the bolts meet.
        const preferredY = scene.to?.y ?? impact.y;
        const bottom = scene.thunderImpactBottom ?? scene.height;
        const glowClearance = 430 * scale * .45 + scene.unit * .5;
        const limit = Number.isFinite(bottom) ? bottom - glowClearance : Infinity;
        const y = Math.max(0, Math.min(preferredY, limit));
        ctx.save();
        try {
            ctx.translate(impact.x, y);
            ctx.scale(scale, scale);
            ctx.globalCompositeOperation = "lighter";
            const opacity = ctx.globalAlpha;
            // Retain the visible proportion of the original 1170px bolt above the hit.
            strike(ctx, p, (y / scale) * (1170 / 751));
            ctx.globalAlpha = opacity;
            discharge(ctx, p);
        } finally {
            ctx.restore();
        }
    };
})(window.BattleEffects);
