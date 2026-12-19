/* Casino presentation. Checkpoints and gold changes are owned by the active match. */
(function () {
    'use strict';

    const rules = window.CasinoRules;
    const gold = amount => amount.toLocaleString('ja-JP') + 'G';
    let active = null;

    function show(options) {
        close();
        const screen = document.querySelector('.game-screen');
        const layer = document.createElement('div');
        layer.id = 'casinoPresentation';
        layer.innerHTML = `
            <section class="ug-scene casino-scene" role="dialog" aria-modal="true" aria-labelledby="casinoTitle">
                <div class="casino-dealer"><img src="images/characters/npc/shops/casino-dealer.webp" alt=""></div>
                <header class="casino-header">
                    <h2 id="casinoTitle">カジノ</h2>
                    <div class="casino-stake">
                        <div class="casino-stake-summary">
                            <span>掛け金 <strong data-casino-stake></strong></span>
                            <span>勝利時の賞金 <strong data-casino-prize></strong></span>
                        </div>
                        <div class="casino-stake-picker" hidden>
                            <button type="button" data-step="-1" aria-label="掛け金を減らす">−</button>
                            <input type="range" aria-label="掛け金を調整">
                            <button type="button" data-step="1" aria-label="掛け金を増やす">＋</button>
                        </div>
                    </div>
                </header>
                <div class="ug-dice casino-dice">
                    <div class="casino-side">
                        <div class="casino-participant"><b></b><output aria-label="プレイヤーの合計" hidden></output></div>
                        <canvas aria-label="プレイヤーのサイコロ3個"></canvas>
                    </div>
                    <div class="casino-side">
                        <div class="casino-participant"><b>ディーラー</b><output aria-label="ディーラーの合計" hidden></output></div>
                        <canvas aria-label="ディーラーのサイコロ3個"></canvas>
                    </div>
                </div>
                <div class="telop-standard-frame telop-no-portrait telop-has-speaker casino-caption">
                    <p class="telop-standard-speaker">ディーラー</p>
                    <p class="telop-standard-copy" role="status"></p>
                </div>
                <button class="ug-roll casino-action" type="button"></button>
            </section>`;
        const frame = layer.querySelector('.casino-scene');
        const dialogue = layer.querySelector('.telop-standard-copy');
        const button = layer.querySelector('.casino-action');
        layer.querySelector('.casino-participant b').textContent = options.name;
        const sides = Array.from(layer.querySelectorAll('.casino-side'), (element, index) => {
            const canvas = element.querySelector('canvas');
            return {
                element, canvas, score: element.querySelector('output'), faces: index ? [4, 2, 6] : [3, 5, 1],
                renderer: window.DiceAnimation.createRenderer(canvas, {
                    theme: index ? 'black' : 'cream', stopMotion: window.DiceStopMotion.sample
                })
            };
        });

        let round = options.round;
        let animating = false;
        let selectedStake = round.stake ?? rules.stakeStep;
        const maxStake = rules.maxStake(options.balance);
        const picker = layer.querySelector(".casino-stake-picker");
        const slider = picker.querySelector("input");
        const less = picker.querySelector("[data-step='-1']");
        const more = picker.querySelector("[data-step='1']");
        const stakeAmount = layer.querySelector("[data-casino-stake]");
        const prizeAmount = layer.querySelector("[data-casino-prize]");

        function renderStake() {
            stakeAmount.textContent = gold(selectedStake);
            prizeAmount.textContent = gold(selectedStake * 2);
            slider.value = String(selectedStake);
            slider.setAttribute("aria-valuetext", gold(selectedStake));
            less.disabled = selectedStake <= rules.stakeStep;
            more.disabled = selectedStake >= maxStake;
        }

        function setStake(amount) {
            selectedStake = Math.max(rules.stakeStep, Math.min(maxStake, amount));
            renderStake();
        }

        slider.min = String(rules.stakeStep);
        slider.step = String(rules.stakeStep);
        slider.max = String(Math.max(rules.stakeStep, maxStake));
        slider.disabled = maxStake <= rules.stakeStep;
        slider.oninput = () => setStake(slider.valueAsNumber);
        less.onclick = () => setStake(selectedStake - rules.stakeStep);
        more.onclick = () => setStake(selectedStake + rules.stakeStep);
        picker.hidden = round.stage !== "ready";
        renderStake();
        const view = active = { layer, frame, screen, wasInert: screen.inert, raf: 0 };
        const isCurrent = () => active === view && layer.isConnected;
        screen.after(layer);
        screen.inert = true;
        window.Plane02Layout.apply(frame, { once: true });
        window.Plane02Layout.apply(frame);

        function draw(side, phase, now, began = 0, stopped = 0) {
            const height = side.canvas.getBoundingClientRect().height;
            return height > 0 && side.renderer.draw({
                phase, began, stopped, count: rules.diceCount, results: side.faces,
                centerLanding: true, canvasLanding: true, cornerLaunch: true, showIndividualResults: false,
                landingOffsetY: height * .12, diceScale: Math.min(window.DiceAnimation.gameplayScale, height / 165)
            }, now);
        }

        function playDiceSound(file) {
            window.GameSE?.playLocal(new Audio('sounds/' + file)).catch(() => {});
        }

        function animate(side, phase, duration, began, complete) {
            const started = performance.now();
            const tick = now => {
                if (!isCurrent()) return;
                draw(side, phase, now, began ?? started, started);
                if (now - started >= duration) complete();
                else view.raf = requestAnimationFrame(tick);
            };
            view.raf = requestAnimationFrame(tick);
            return started;
        }

        function reveal(side, total) {
            side.score.textContent = '合計 ' + total;
            side.score.hidden = false;
        }

        function roll(side, faces, total, complete) {
            playDiceSound('サイコロ.wav');
            const began = animate(side, 'rolling', 740, null, () => {
                side.faces = faces;
                animate(side, 'stopping', window.DiceAnimation.duration(rules.diceCount), began, () => {
                    playDiceSound('サイコロ停止.mp3');
                    reveal(side, total);
                    complete();
                });
            });
        }

        function renderResult() {
            const { result, payout, playerTotal, dealerTotal } = rules.outcome(round);
            for (const [index, side] of sides.entries()) {
                side.faces = index ? round.dealerDice : round.playerDice;
                reveal(side, index ? dealerTotal : playerTotal);
                draw(side, 'result', performance.now());
            }
            if (result === 'win') sides[0].element.classList.add('is-winner');
            if (result === 'loss') sides[1].element.classList.add('is-winner');
            dialogue.textContent = {
                win: 'お見事、あなたの勝ちです！ 賞金 ' + gold(payout) + ' をお受け取りください。',
                loss: '今回は、こちらの勝ちです。掛け金 ' + gold(round.stake) + ' は没収です。',
                draw: '引き分けです。掛け金 ' + gold(payout) + ' をお返しします。'
            }[result];
            button.textContent = '次へ▶';
            button.disabled = false;
        }

        function playRound() {
            picker.hidden = true;
            animating = true;
            button.textContent = '勝負中…';
            button.disabled = true;
            dialogue.textContent = 'まずは、あなたの番です。';
            const { playerTotal, dealerTotal } = rules.outcome(round);
            roll(sides[0], round.playerDice, playerTotal, () => {
                dialogue.textContent = 'それでは、こちらも振りましょう。';
                roll(sides[1], round.dealerDice, dealerTotal, () => {
                    const result = options.onSettle();
                    if (!result) return;
                    round = result;
                    animating = false;
                    renderResult();
                    const { payout } = rules.outcome(round);
                    if (payout) window.GameSE?.play('rewardDisplay').catch(() => {});
                });
            });
        }

        button.onclick = () => {
            if (!isCurrent() || button.disabled) return;
            if (round.stage === 'result' || round.stage === 'short') {
                button.disabled = true;
                close();
                options.onClose();
            } else if (round.stage === 'ready') {
                const next = options.onRoll(selectedStake);
                if (!next) return;
                round = next;
                playRound();
            }
        };
        window.CpuController?.bind(layer, options.owner, () => ({
            kind: 'casino', key: round.stage,
            choices: window.CpuController.buttons([[round.stage === 'ready' ? 'roll' : 'next', button]])
        }));

        view.observer = new ResizeObserver(() => {
            if (!animating) for (const side of sides) draw(side, 'result', performance.now());
        });
        view.observer.observe(frame);
        for (const side of sides) draw(side, 'result', performance.now());
        if (round.stage === 'rolling') playRound();
        else if (round.stage === 'result') renderResult();
        else if (round.stage === 'short') {
            dialogue.textContent = '掛け金 ' + gold(rules.stakeStep) + ' が足りないようですね。またのお越しを。';
            button.textContent = '次へ▶';
        } else {
            dialogue.textContent = 'ようこそ。掛け金を選び、サイコロ3つの合計で勝負しましょう。';
            button.textContent = 'サイコロを振る';
        }
    }

    function close() {
        if (!active) return;
        cancelAnimationFrame(active.raf);
        active.observer?.disconnect();
        window.Plane02Layout.release(active.frame);
        active.screen.inert = active.wasInert;
        active.layer.remove();
        active = null;
    }
    window.CasinoPresentation = Object.freeze({ show });
})();
