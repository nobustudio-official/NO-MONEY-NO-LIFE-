/* The match records the bet and both dice before the first animation. */
(function () {
    'use strict';

    const rules = window.CasinoRules;
    const fmt = amount => amount.toLocaleString('ja-JP');
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const nextPaint = () => new Promise(resolve => requestAnimationFrame(resolve));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let active;

    function close() {
        if (!active) return;
        const view = active;
        active = null;
        view.resumeMusic?.();
        view.resumeMusic = null;
        view.observer.disconnect();
        for (const cue of Object.values(view.audio)) window.GameSE?.stop(cue);
        window.Plane02Layout.release(view.frame);
        view.screen.inert = view.wasInert;
        view.layer.remove();
    }

    function show(options) {
        close();
        const screen = document.querySelector('.game-screen');
        const layer = document.createElement('div');
        layer.id = 'casinoPresentation';
        layer.innerHTML = `
            <section class="ug-scene casino-scene" role="dialog" aria-modal="true" aria-label="丁半勝負">
            <div id="casino-scenery"><div class="casino-dealer"><img src="images/characters/npc/shops/casino-dealer.webp" alt=""></div>
            </div>
            <div id="casino-cho">
            <button class="rim" id="casino-rules" aria-haspopup="dialog">ルール</button>
            <div class="br-choices job-choices">
            <div class="br-card-slot"><button id="casino-reveal" class="job-work-button" hidden><span class="br-card-front">結果を見る</span></button><button id="casino-han" class="job-work-button"><span class="br-card-front"><strong>半</strong><span>（奇数）</span></span></button></div>
            <div class="br-card-slot"><button id="casino-leave" class="job-none-button" hidden><span class="br-card-front">店を出る</span></button><button id="casino-choBtn" class="job-none-button"><span class="br-card-front"><strong>丁</strong><span>（偶数）</span></span></button></div>
            </div>
            <section class="ponzi-amount-panel" aria-label="掛け金">
            <div class="ponzi-amount-row"><button id="casino-less" aria-label="1万G減らす">−</button><div class="stake-field"><input id="casino-money" type="text" inputmode="numeric" maxlength="21" aria-label="掛け金（G）"><span aria-hidden="true">G</span></div><button id="casino-more" aria-label="1万G増やす">＋</button></div>
            <input type="range" min="10000" step="10000" value="10000" class="ponzi-amount-slider" id="casino-slide" aria-label="掛け金の調整">
            </section>
            <div id="casino-show" hidden>
            <div id="casino-table">
            <div id="casino-tray"><div class="inlay"></div></div>
            </div>
            <div id="casino-selection" class="parity-call" hidden><span>あなたの選択</span><strong></strong></div>
            <div id="casino-unveiled">
            <canvas id="casino-dice" hidden aria-label="サイコロの出目"></canvas>
            <div id="casino-parity" class="parity-call" hidden><span>結果</span><strong></strong></div>
            </div>
            <div id="casino-cover"><div id="casino-cup" hidden>
            <svg viewBox="0 0 180 106" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
             <linearGradient id="casino-gold"><stop stop-color="#7b4220"/><stop offset=".17" stop-color="#f0ba58"/><stop offset=".33" stop-color="#fff0ad"/><stop offset=".59" stop-color="#be7628"/><stop offset=".84" stop-color="#ffe394"/><stop offset="1" stop-color="#85501c"/></linearGradient>
             <radialGradient id="casino-lacquer" cx=".32" cy=".27" r=".8"><stop stop-color="#e65f35"/><stop offset=".36" stop-color="#b82311"/><stop offset=".7" stop-color="#680e08"/><stop offset=".9" stop-color="#310705"/><stop offset="1" stop-color="#741608"/></radialGradient>
             <path id="casino-petal" d="M0 0Q-14 -17 -3 -20L0 -17L3 -20Q14 -17 0 0Z"/>
            </defs>
            <ellipse cx="90" cy="83" rx="84" ry="21" fill="#240907"/>
            <path d="M6 82Q7 30 55 17L125 17Q173 30 174 82C172 107 8 107 6 82Z" fill="url(#casino-lacquer)" stroke="url(#casino-gold)" stroke-width="2"/>
            <path d="M7 75C12 99 168 99 173 75M10 65C22 89 158 89 170 65" fill="none" stroke="url(#casino-gold)" stroke-width="1.5"/>
            <path d="M6 80C10 107 170 107 174 80" fill="none" stroke="url(#casino-gold)" stroke-width="4"/>
            <path d="M54 10V19C57 33 123 33 126 19V10Z" fill="url(#casino-lacquer)" stroke="url(#casino-gold)" stroke-width="2"/>
            <ellipse cx="90" cy="10" rx="36" ry="7.2" fill="#4b100b" stroke="url(#casino-gold)" stroke-width="3"/>
            <ellipse cx="90" cy="11" rx="27" ry="3.8" fill="#8b1b10"/>
            <path d="M23 57Q30 36 55 28Q31 45 28 60Z" fill="#ffdfac" opacity=".29"/>
            <g transform="translate(90 56)" fill="#f7cd73"><circle r="22" fill="none" stroke="#dda44f" stroke-width="1.3"/>
            <use href="#casino-petal"/><use href="#casino-petal" transform="rotate(72)"/><use href="#casino-petal" transform="rotate(144)"/><use href="#casino-petal" transform="rotate(216)"/><use href="#casino-petal" transform="rotate(288)"/><circle r="4" fill="#89200d" stroke="#fce293"/></g>
            <path d="M52 61L57 55L62 61L57 67ZM118 61L123 55L128 61L123 67Z" fill="url(#casino-gold)"/>
            </svg>
            </div>
            </div>
            </div>
            <dialog id="casino-popup" aria-labelledby="casino-title">
            <h2 id="casino-title">丁半のルール</h2>
            <div id="casino-help">
            <p>サイコロ2個の合計が奇数か偶数かを当てます。</p>
            <div class="samples"><b>半（奇数）<small>2 ＋ 3 ＝ 5</small></b><b>丁（偶数）<small>4 ＋ 4 ＝ 8</small></b></div>
            <p>掛け金は10,000G単位。的中で<strong>2倍</strong>、外れで没収。引き分けなし。</p>
            </div>
            <div class="actions"><button class="rim" id="casino-close">閉じる</button></div>
            </dialog>
            </div>
            <div class="telop-standard-frame telop-no-portrait casino-caption">
            <p class="telop-standard-copy" id="casino-dialogue" role="status">さあ、張った張った！　掛け金を決めて、半か丁かを選んでください。</p>
            </div>
            </section>`;
        const $ = id => layer.querySelector('#casino-' + id);
        const frame = layer.querySelector('.casino-scene');
        const caption = layer.querySelector('.casino-caption');
        const text = $('dialogue'), popup = $('popup'), panel = layer.querySelector('.ponzi-amount-panel');
        const cards = layer.querySelector('.job-choices'), reveal = $('reveal'), leave = $('leave');
        const revealed = $('unveiled'), cup = $('cup'), dice = $('dice');
        const selection = $('selection'), label = $('parity');
        const renderer = window.DiceAnimation.createRenderer(dice, { theme: 'cream' });
        let round = options.round, phase = round.stage;
        let amount = round.stake ?? rules.stakeStep, faces = [], zoom = 0, area = 0, unit = 0;
        const max = rules.maxStake(options.balance);
        const voice = name => new Audio('sounds/voices/マス/丁半アナウンス' + name + '.mp3');
        const audio = {
            welcome: voice('1'), start: voice('2'), 半: voice('_半'), 丁: voice('_丁'),
            shake: new Audio('sounds/丁半.mp3')
        };
        const view = active = { layer, frame, screen, wasInert: screen.inert, audio, observer: new ResizeObserver(size) };
        const current = () => active === view && layer.isConnected;
        screen.after(layer);
        screen.inert = true;
        window.Plane02Layout.apply(frame, { once: true });
        window.Plane02Layout.apply(frame);
        view.observer.observe(frame);

        function play(cue, offset = 0) {
            return window.GameSE?.playLocal(cue, Infinity, { offset }).catch(() => {});
        }

        function sayStart() {
            return new Promise(resolve => {
                const finish = () => {
                    clearTimeout(timer);
                    audio.start.removeEventListener('ended', finish);
                    audio.start.removeEventListener('error', finish);
                    resolve();
                };
                const timer = setTimeout(() => { window.GameSE?.stop(audio.start); finish(); }, 2200);
                audio.start.addEventListener('ended', finish);
                audio.start.addEventListener('error', finish);
                play(audio.start, .35);
            });
        }

        function size() {
            if (!current()) return;
            const h = frame.clientHeight, bottom = caption.offsetTop - 8;
            const cardHeight = Math.max(48, Math.min(bottom - h * .06, frame.clientWidth * .31, 2 * (bottom - h * .42)));
            cards.style.height = cardHeight + 'px';
            cards.style.top = Math.min(bottom - cardHeight, h * .42 - cardHeight / 2) + 'px';
            cards.style.bottom = 'auto';
            area = caption.offsetTop - 4;
            // Keep room for both calls on taller landscape displays.
            unit = Math.min(area, frame.clientWidth / 3.35);
            frame.style.setProperty('--area', area + 'px');
            frame.style.setProperty('--unit', unit + 'px');
            panel.style.top = (bottom - 8) + 'px';
            if (!panel.hidden) {
                const top = $('rules').offsetTop + $('rules').offsetHeight + 2;
                const dealer = layer.querySelector('.casino-dealer');
                dealer.style.top = top + 'px';
                dealer.querySelector('img').style.height = Math.max(56, (bottom - 8 - panel.offsetHeight - top) * 1.9) + 'px';
            }
            camera(zoom);
        }

        function setStake(value) {
            const step = rules.stakeStep;
            const requested = Number(String(value).normalize('NFKC').replace(/[^0-9]/g, ''));
            amount = Math.min(max, Math.max(step, Math.floor(requested / step) * step));
            $('slide').value = amount;
            $('slide').setAttribute('aria-valuetext', fmt(amount) + 'G');
            $('money').value = fmt(amount);
            $('less').disabled = amount <= step;
            $('more').disabled = amount >= max;
        }

        $('slide').max = Math.max(rules.stakeStep, max);
        $('slide').disabled = max <= rules.stakeStep;
        $('slide').oninput = e => setStake(e.target.value);
        $('less').onclick = () => setStake(amount - rules.stakeStep);
        $('more').onclick = () => setStake(amount + rules.stakeStep);
        $('money').onchange = e => setStake(e.target.value);
        $('money').onfocus = e => e.target.select();
        $('money').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
        $('rules').onclick = () => popup.showModal();
        $('close').onclick = () => popup.close();
        $('han').onclick = () => bet('半');
        $('choBtn').onclick = () => bet('丁');
        leave.onclick = () => {
            if (!current() || leave.hidden) return;
            close();
            options.onClose();
        };
        const preferred = window.players?.[options.owner]?.controlType === 'cpu' && Math.random() < .5 ? 'cho' : 'han';
        window.CpuController?.bind(layer, options.owner, () => ({
            kind: 'casino', key: phase,
            choices: window.CpuController.buttons([
                ['han', $('han'), { priority: preferred === 'han' ? 1 : 0 }],
                ['cho', $('choBtn'), { priority: preferred === 'cho' ? 1 : 0 }], ['reveal', reveal], ['next', leave]
            ])
        }));

        function camera(p) {
            zoom = p;
            const anchor = area * .806;
            const delta = (frame.clientHeight * .5 - anchor) * p;
            const scale = 1 + (reduced.matches ? .45 : 1.34) * p;
            const back = $('scenery');
            for (const plane of [$('table'), back, $('cover')]) {
                plane.style.transformOrigin = '50% ' + anchor + 'px';
                plane.style.transform = 'translateY(' + delta + 'px) scale(' + scale + ')';
            }
            back.style.filter = p ? 'brightness(' + (1 - .54 * p) + ') blur(' + p * 1.25 + 'px)' : '';
            if (!selection.hidden) {
                // Bring the calls inward on the pullback to clear the exit card.
                const style = $('show').style;
                style.setProperty('--call-offset', (16 + 16.5 * p) + '%');
                style.setProperty('--call-y', (area * .51 * (1 - p) + frame.clientHeight * .475 * p) + 'px');
                style.setProperty('--call-size', unit * (.15 + .058 * p) + 'px');
                style.setProperty('--line', (1.2 - .44 * p) + 'em');
                style.setProperty('--flower-opacity', Math.max(0, 1 - 2 * p));
            }
            if (!faces.length || dice.hidden) return;
            const spacing = unit * .318 * scale;
            renderer.draw({
                phase: 'result', count: rules.diceCount, results: faces, stationaryRotation: true,
                centerLanding: true, canvasLanding: true, showIndividualResults: false,
                landingOffsetY: anchor + delta - frame.clientHeight * .55, spacing,
                diceScale: unit * .18 * scale / (69 * Math.min(1, spacing / 110))
            }, performance.now());
        }

        function moveCamera(from, to, duration) {
            return new Promise(resolve => {
                const start = performance.now();
                function step(now) {
                    if (!current()) { resolve(); return; }
                    const progress = Math.max(0, Math.min(1, (now - start) / duration));
                    const eased = progress * progress * (3 - 2 * progress);
                    camera(from + (to - from) * eased);
                    if (progress === 1) resolve();
                    else requestAnimationFrame(step);
                }
                requestAnimationFrame(step);
            });
        }

        function hideBet() {
            $('han').hidden = $('choBtn').hidden = panel.hidden = $('rules').hidden = true;
            cards.hidden = true;
        }

        function showChoice() {
            frame.classList.add('in-play');
            $('show').hidden = selection.hidden = false;
            selection.querySelector('strong').textContent = round.pick;
        }

        function finish(message) {
            phase = 'done';
            text.textContent = message;
            cards.hidden = leave.hidden = false;
            frame.classList.remove('looking');
            leave.focus({ preventScroll: true });
        }

        function showResult() {
            const { parity, result, payout } = rules.outcome(round);
            faces = round.dice;
            revealed.style.clipPath = 'none';
            label.querySelector('strong').textContent = parity;
            dice.hidden = label.hidden = false;
            camera(0);
            finish(faces.join('と') + 'で、' + parity + '！ ' + (result === 'win'
                ? 'お見事！ 賞金 ' + fmt(payout) + 'G をどうぞ。'
                : '残念、掛け金 ' + fmt(round.stake) + 'G はいただきます。'));
        }

        async function bet(pick) {
            if (!current() || phase !== 'ready' || popup.open) return;
            const next = options.onRoll(amount, pick);
            if (!next) return;
            round = next;
            phase = 'covering';
            hideBet();
            showChoice();
            faces = [1, 1];
            dice.hidden = false;
            revealed.style.clipPath = 'none';
            camera(0);
            text.textContent = pick + 'に' + fmt(round.stake) + 'G。入ります！';
            window.GameSE?.stop(audio.welcome);
            await window.GameSE?.playAndWait('payment');
            if (!current()) return;
            await sayStart();
            if (!current()) return;
            cup.hidden = false;
            await cup.animate([
                { transform: 'translateY(-240%)', offset: 0, easing: 'cubic-bezier(.35,0,.65,1)' },
                { transform: 'translateY(0)', offset: .86, easing: 'ease-out' },
                { transform: 'translateY(-2%)', offset: .92 },
                { transform: 'translateY(0)', offset: 1 }
            ], { duration: 1000 }).finished.catch(() => {});
            if (!current()) return;
            dice.hidden = true;
            revealed.style.clipPath = '';
            await wait(110);
            if (!current()) return;
            play(audio.shake);
            const shake = [
                'translateY(-12%)', 'translate(-38%,-37%) rotate(-12deg)', 'translate(36%,-25%) rotate(10deg)',
                'translate(-31%,-32%) rotate(-10deg)', 'translate(30%,-24%) rotate(9deg)',
                'translate(-21%,-30%) rotate(-7deg)', 'translate(15%,-19%) rotate(4deg)', 'translate(0,-25%)', 'none'
            ];
            if (reduced.matches) await wait(900);
            else await cup.animate(shake.map(transform => ({ transform, easing: 'ease-in-out' })), { duration: 890 }).finished.catch(() => {});
            await wait(250);
            if (current()) waitForReveal();
        }

        function waitForReveal() {
            phase = 'waiting';
            cup.hidden = cards.hidden = reveal.hidden = false;
            text.textContent = round.pick + 'に' + fmt(round.stake) + 'G。さあ、出目をご覧ください。';
            reveal.focus({ preventScroll: true });
        }

        async function uncoverDice() {
            await moveCamera(0, 1, reduced.matches ? 240 : 880);
            await wait(230);
            if (!current()) return;
            const { parity } = rules.outcome(round);
            faces = round.dice;
            dice.hidden = false;
            camera(1);

            // Keep the dice clipped to the rising rim. The player's choice is outside this layer.
            const bounds = cup.getBoundingClientRect();
            const edge = bounds.bottom - revealed.getBoundingClientRect().top - bounds.height * .10;
            const travel = bounds.height * 1.45;
            const timing = { duration: 1500, easing: 'cubic-bezier(.42,0,.25,1)', fill: 'forwards' };
            const mask = revealed.animate([
                { clipPath: 'inset(' + edge + 'px 0 0)' },
                { clipPath: 'inset(' + (edge - travel) + 'px 0 0)' }
            ], timing);
            const lift = cup.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-145%)' }], timing);
            while (current() && lift.playState !== 'finished' &&
                cup.getBoundingClientRect().bottom > revealed.getBoundingClientRect().top + revealed.clientHeight * .20) {
                await nextPaint();
            }
            await wait(300);
            if (!current()) return;
            label.querySelector('strong').textContent = parity;
            label.hidden = false;
            await nextPaint();
            await wait(300);
            if (!current()) return;
            if (!document.hidden) play(audio[parity], parity === '半' ? .090 : .100);
            await Promise.all([lift.finished, mask.finished]);
            cup.hidden = true;
            revealed.style.clipPath = 'none';
            mask.cancel();
            lift.cancel();
            await wait(2200);
            if (current()) await moveCamera(1, 0, reduced.matches ? 240 : 860);
        }

        reveal.onclick = async () => {
            if (!current() || phase !== 'waiting') return;
            phase = 'looking';
            cards.hidden = reveal.hidden = true;
            frame.classList.add('looking');
            view.resumeMusic = window.pauseAreaBGM?.();
            try {
                await uncoverDice();
            } catch (error) {
                // If the browser cancels a transition, finish using the recorded bet.
                if (!current()) return;
                console.warn('丁半の演出を中断しました', error);
                for (const animation of revealed.getAnimations()) animation.cancel();
                cup.hidden = true;
                camera(0);
            } finally {
                view.resumeMusic?.();
                view.resumeMusic = null;
            }
            await wait(130);
            if (!current()) return;
            const next = options.onSettle();
            if (!next) return;
            round = next;
            if (rules.outcome(round).payout) window.GameSE?.play('moneyDisplay').catch(() => {});
            showResult();
        };

        size();
        if (round.stage === 'ready') {
            setStake(amount);
            play(audio.welcome);
            return;
        }
        hideBet();
        if (round.stage === 'short') {
            finish('掛け金 ' + fmt(rules.stakeStep) + 'G が足りないようですね。またのお越しを。');
        } else if (!round.dice) {
            // Resume a saved three-dice match without rolling again or charging twice.
            if (round.stage === 'rolling') round = options.onSettle();
            const { playerTotal, dealerTotal, payout } = rules.outcome(round);
            finish('前回の勝負は ' + playerTotal + ' 対 ' + dealerTotal + '。払い戻しは ' + fmt(payout) + 'G です。');
        } else {
            showChoice();
            camera(0);
            if (round.stage === 'rolling') waitForReveal();
            else showResult();
        }
    }

    window.CasinoPresentation = Object.freeze({ show });
})();
