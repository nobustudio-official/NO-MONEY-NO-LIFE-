/* A casino round records its dice before presentation. The wallet is supplied by the match. */
(function (root, factory) {
    const rules = factory();
    if (typeof module === 'object' && module.exports) module.exports = rules;
    else root.CasinoRules = rules;
})(typeof window === 'undefined' ? globalThis : window, function () {
    'use strict';

    const stakeStep = 10000;
    const diceCount = 2;
    const validPick = value => value === '半' || value === '丁';
    const sum = dice => dice.reduce((total, face) => total + face, 0);
    const validDice = (dice, count) => Array.isArray(dice) && dice.length === count
        && dice.every(face => Number.isInteger(face) && face >= 1 && face <= 6);

    function prepare(balance) {
        return { stage: maxStake(balance) >= stakeStep ? 'ready' : 'short' };
    }

    function maxStake(balance) {
        return Number.isFinite(balance) ? Math.floor(Math.max(0, balance) / stakeStep) * stakeStep : 0;
    }

    function validStake(stake) {
        return Number.isSafeInteger(stake) && stake >= stakeStep && stake % stakeStep === 0;
    }

    function deal(round, balance, stake, pick, random = (globalThis.RoomMatch ? () => globalThis.RoomMatch.random(19) : Math.random)) {
        if (round?.stage !== 'ready' || !validPick(pick) || !validStake(stake) || stake > maxStake(balance)) return null;
        const dice = Array.from({ length: diceCount }, () => 1 + Math.floor(random() * 6));
        return {
            balance: balance - stake,
            round: { stage: 'rolling', stake, pick, dice }
        };
    }

    function outcome(round) {
        if (round.dice) {
            const parity = sum(round.dice) % 2 ? '半' : '丁';
            const win = parity === round.pick;
            return { parity, result: win ? 'win' : 'loss', payout: win ? 2 * round.stake : 0 };
        }

        // Pre-丁半 checkpoints have two sets of three dice. Honor the original bet.
        const playerTotal = sum(round.playerDice);
        const dealerTotal = sum(round.dealerDice);
        const result = playerTotal > dealerTotal ? 'win' : playerTotal < dealerTotal ? 'loss' : 'draw';
        const payout = { win: 2 * round.stake, loss: 0, draw: round.stake }[result];
        return { playerTotal, dealerTotal, result, payout };
    }

    function settle(round, balance) {
        if (round?.stage !== 'rolling' || !isValid(round)) return null;
        return { balance: balance + outcome(round).payout, round: { ...round, stage: 'result' } };
    }

    function isValid(round) {
        if (round?.stage === 'ready' || round?.stage === 'short') return true;
        if (!['rolling', 'result'].includes(round?.stage) || !validStake(round.stake)) return false;
        if ('pick' in round || 'dice' in round) return validPick(round.pick) && validDice(round.dice, diceCount);
        return validDice(round.playerDice, 3) && validDice(round.dealerDice, 3);
    }

    return Object.freeze({ stakeStep, maxStake, diceCount, prepare, deal, settle, outcome, isValid });
});
