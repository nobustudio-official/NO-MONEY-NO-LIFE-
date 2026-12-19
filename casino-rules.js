/* A casino round records its dice before presentation. The wallet is supplied by the match. */
(function (root, factory) {
    const rules = factory();
    if (typeof module === 'object' && module.exports) module.exports = rules;
    else root.CasinoRules = rules;
})(typeof window === 'undefined' ? globalThis : window, function () {
    'use strict';

    const stakeStep = 10000;
    const diceCount = 3;
    const sum = dice => dice.reduce((total, face) => total + face, 0);
    const validDice = dice => Array.isArray(dice) && dice.length === diceCount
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

    function deal(round, balance, stake, random = Math.random) {
        if (round?.stage !== 'ready' || !validStake(stake) || stake > maxStake(balance)) return null;
        const roll = () => Array.from({ length: diceCount }, () => 1 + Math.floor(random() * 6));
        return {
            balance: balance - stake,
            round: { stage: 'rolling', stake, playerDice: roll(), dealerDice: roll() }
        };
    }

    function outcome(round) {
        const playerTotal = sum(round.playerDice);
        const dealerTotal = sum(round.dealerDice);
        const result = playerTotal > dealerTotal ? 'win' : playerTotal < dealerTotal ? 'loss' : 'draw';
        const payout = { win: 2 * round.stake, loss: 0, draw: round.stake }[result];
        return { playerTotal, dealerTotal, result, payout };
    }

    function settle(round, balance) {
        if (round?.stage !== 'rolling') return null;
        return { balance: balance + outcome(round).payout, round: { ...round, stage: 'result' } };
    }

    function isValid(round) {
        if (round?.stage === 'ready' || round?.stage === 'short') return true;
        return ['rolling', 'result'].includes(round?.stage)
            && validStake(round.stake) && validDice(round.playerDice) && validDice(round.dealerDice);
    }

    return Object.freeze({ stakeStep, maxStake, diceCount, prepare, deal, settle, outcome, isValid });
});
