const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../dividend-presentation.js'), 'utf8');
const tickStart = source.indexOf(' function selectHistoryTicks(');
const tickEnd = source.indexOf(' function mount(root, options)', tickStart);
assert.ok(tickStart >= 0 && tickEnd > tickStart);
const tickCode = source.slice(tickStart, tickEnd);
const selectTicks = vm.runInNewContext(tickCode + '\nselectHistoryTicks');

test('automatic history labels match all eight approved previews and keep both endpoints', () => {
    const examples = new Map([
        [6, [0,1,2,3,4,5,6]], [10, [0,2,4,6,8,10]],
        [25, [0,5,10,15,20,25]], [29, [0,5,10,15,20,25,29]],
        [30, [0,5,10,15,20,25,30]], [50, [0,10,20,30,40,50]],
        [100, [0,20,40,60,80,100]], [200, [0,50,100,150,200]]
    ]);
    for (const [turns, expected] of examples) {
        const values = Array.from({length:turns+1}, (_,i)=>i);
        const result = Array.from(selectTicks(values, i=>600*i/turns, 600, text=>text.length*8));
        assert.deepEqual(result.map(i=>values[i]), expected);
        assert.deepEqual(values, Array.from({length:turns+1}, (_,i)=>i), 'selection must not mutate history');
    }
});

test('history labels recalculate for usable width and actual glyph widths without colliding', () => {
    const values = Array.from({length:201}, (_,i)=>i);
    for (const width of [180,320,600,1100]) for (const glyph of [7,11,18]) {
        const x=i=>width*i/200, measure=text=>text.length*glyph;
        const indices=Array.from(selectTicks(values,x,width,measure));
        assert.equal(indices[0],0); assert.equal(indices.at(-1),200); assert.ok(indices.length<=10);
        const boxes=indices.map(i=>i===200?{left:x(i)-measure(String(i)),right:x(i)}
            :{left:x(i)-measure(String(i))/2,right:x(i)+measure(String(i))/2});
        for(let i=1;i<boxes.length;i++)assert.ok(boxes[i].left-boxes[i-1].right>=12-1e-9);
    }
    const turns=Array.from({length:31},(_,i)=>i);
    assert.ok(selectTicks(turns,i=>160*i/30,160,s=>s.length*8).length
        <selectTicks(turns,i=>600*i/30,600,s=>s.length*8).length);
});

test('last turn wins over a nearby regular label; sparse and short histories retain real turn numbers', () => {
    const values=Array.from({length:32},(_,i)=>i);
    const result=Array.from(selectTicks(values,i=>600*i/31,600,s=>s.length*8));
    assert.equal(result.at(-1),31); assert.ok(!result.includes(30));
    const sparse=[0,6,12,18,24,29];
    assert.deepEqual(Array.from(selectTicks(sparse,i=>600*i/5,600,s=>s.length*8)).map(i=>sparse[i]),sparse);
    assert.deepEqual(Array.from(selectTicks([],()=>0,600,()=>8)),[]);
    assert.deepEqual(Array.from(selectTicks([29],()=>0,600,()=>8)),[0]);
});
const start = source.indexOf('  function draw() {');
const end = source.indexOf('  function fitLegendItems()', start);
assert.ok(start >= 0 && end > start);

function chart(stage, width = 700, history = null, positiveCash = false) {
    const plot = {
        getBoundingClientRect: () => ({width, height: 240}),
        querySelectorAll: () => [], querySelector: () => null, innerHTML: ''
    };
    const context = {
        stage, body: {querySelector: selector => selector === '.dp-plot' ? plot : {style: {setProperty() {}}}, querySelectorAll: () => []},
        window: {innerWidth: 852}, document: {createElement: () => ({getContext: () => ({measureText: text => ({width: text.length * 8, actualBoundingBoxAscent:10, actualBoundingBoxDescent:0})})})},
        root: {}, getComputedStyle: () => ({fontFamily: 'sans-serif'}),
        data: [
            {name: 'A', property: 30, cash: 70, history: [-20, 0, 100], color: '#f00'},
            {name: 'B', property: 20, cash: -50, history: [10, 20, 80], color: '#0f0'}
        ],
        options: {historyTurns: [0, 1, 2]}, stages: ['', '', 'assets', 'history'],
        format: n => String(n), total: p => p.property + p.cash,
        stackedBarMarkup: () => '', updateChart() {}, fitLegendItems() {}, performance: {now: () => 0}
    };
    if (positiveCash) context.data[1].cash = 50;
    if (history) context.data.forEach((player, index) => { player.history = history[index]; });
    vm.runInNewContext(tickCode + source.slice(start, end) + '\ndraw();', context);
    const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    return {
        axes: [...plot.innerHTML.matchAll(/<line class="dp-axis-line"[^>]*>/g)].map(m => attributes(m[0])),
        ticks: [...plot.innerHTML.matchAll(/<text class="dp-x-tick"[^>]*>/g)].map(m => attributes(m[0]))
    };
}

test('history turn labels sit fully below the bottom axis, including negative balances', () => {
    for (const width of [360, 700]) {
        const {axes, ticks} = chart(3, width);
        const x = axes.find(axis => axis['data-axis'] === 'x'), y = axes.find(axis => axis['data-axis'] === 'y');
        assert.equal(x.y1, y.y2);
        assert.equal(x.y1, x.y2);
        assert.ok(ticks.length > 0);
        for (const tick of ticks) {
            assert.equal(Number(tick.y) - 10, Number(x.y1) + 2, 'numeric glyphs clear the axis line by 2px');
            assert.equal(Number(tick.y), 248, 'turn labels fit below the shared 236px floor');
        }
    }
});

test('stacked bars keep their zero axis and graph height when balances are negative', () => {
    const {axes, ticks} = chart(2);
    assert.ok(Number(axes.find(axis => axis['data-axis'] === 'x').y1) < Number(axes.find(axis => axis['data-axis'] === 'y').y2));
    assert.equal(Number(axes.find(axis => axis['data-axis'] === 'y').y2), 236);
    assert.equal(ticks.length, 0);
});

test('line and bar horizontal axes share the same floor without moving either SVG viewport', () => {
    for (const width of [360,700]) {
        const bar = chart(2,width,null,true).axes.find(axis=>axis['data-axis']==='x');
        const line = chart(3,width,null,true).axes.find(axis=>axis['data-axis']==='x');
        assert.equal(line.y1,bar.y1);
        assert.equal(Number(line.y1),236);
        assert.equal(line.y2,bar.y2);
    }
});

test('bar and line graphs keep the same horizontal origin when history has a different range', () => {
    for (const width of [360, 700]) {
        const history = [[-1000000, 0, 100], [10, 100000000, 80]];
        const bar = chart(2, width, history).axes.find(axis => axis['data-axis'] === 'y');
        const line = chart(3, width, history).axes.find(axis => axis['data-axis'] === 'y');
        assert.equal(bar.x1, line.x1);
        assert.equal(bar.x2, line.x2);
    }
});

test('opaque white axes are scoped to dividend and ending overlays', () => {
    const css = fs.readFileSync(require.resolve('../dividend-presentation.css'), 'utf8');
    const whiteAxes = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector, body]) => selector.includes('.dp-axis-line') && /stroke:#fff(?:;|$)/.test(body));
    assert.equal(whiteAxes.length, 1);
    assert.equal(whiteAxes[0][1].trim(), ':is(#dividendPresentationOverlay, #endingPresentationOverlay) #nmnl-dividend-lab .dp-axis-line');
});

test('graph icons retain their four-player baseline and shrink to fit narrower player columns', () => {
    const begin = source.indexOf('  function fitLegendItems() {');
    const finish = source.indexOf('  function fitReceiptText()', begin);
    const code = source.slice(begin, finish) + '\nfitLegendItems();';
    for (const count of [2, 3, 4, 8, 12]) {
        const slotWidth = (420 - (count - 1) * 8) / count;
        const variables = new Map(), writes = [];
        const image = {style: {getPropertyValue: key => variables.get(key), setProperty: (key, value) => {variables.set(key, value); writes.push(value);}}};
        const label = {clientWidth: slotWidth, getBoundingClientRect: () => ({width: slotWidth}), querySelector: () => image};
        const name = {parentElement: label, style: {}, scrollWidth: 40};
        const context = {root: {closest: () => ({})}, body: {querySelectorAll: () => [name]}, getComputedStyle: element => element === image ? {width: '31.44px'} : {fontSize: '12px'}};
        vm.runInNewContext(code, context);
        const visibleWidth = 31.44 * Number(variables.get('--dp-axis-icon-scale'));
        if (count <= 4) assert.ok(Math.abs(visibleWidth - 36) < 1e-9);
        assert.ok(visibleWidth <= slotWidth - 4 + 1e-9);
        assert.deepEqual([...Object.keys(image.style)].sort(), ['getPropertyValue', 'setProperty']);
        vm.runInNewContext('fitLegendItems();', context);
        assert.equal(writes.length, 1, 'unchanged dimensions do not repeat the icon style write');
    }
});

test('legend fitting outside dividend and ending overlays does not change icon scaling', () => {
    const begin = source.indexOf('  function fitLegendItems() {'), finish = source.indexOf('  function fitReceiptText()', begin);
    const name = {parentElement: {clientWidth: 20, getBoundingClientRect: () => ({width: 20}), querySelector: () => {throw new Error('Unrelated icon accessed');}}, style: {}, scrollWidth: 40};
    vm.runInNewContext(source.slice(begin, finish) + '\nfitLegendItems();', {root: {closest: () => null}, body: {querySelectorAll: () => [name]}, getComputedStyle: () => ({fontSize: '12px'})});
    assert.equal(name.style.fontSize, '6px');
});
