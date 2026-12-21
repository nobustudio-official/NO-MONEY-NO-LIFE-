const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const map = require('../map.js');
const regions = require('../map-region-data.js');
const { regionAt } = require('../map-region-rules.js');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(require.resolve('../map-workshop-data.js'), 'utf8'), sandbox);
const draft = sandbox.window.MapWorkshopData.draft.nodes;

for (const [name, nodes] of [['game', map], ['workshop', draft]]) {
    test(name + ': forest jobs use wood chopping and fishing stays at the lake', () => {
        const seen = new Set();
        for (const node of nodes) {
            if (node.type !== 'job') continue;
            const area = regionAt(regions, node.x, node.y)?.id;
            seen.add(area);
            if (area === 'forest') assert.equal(node.jobId, 7, 'forest square ' + node.id);
            if (area === 'lake') assert.equal(node.jobId, 8, 'lake square ' + node.id);
            if (node.jobId === 8) assert.equal(area, 'lake', 'fishing square ' + node.id);
        }
        assert(seen.has('forest') && seen.has('lake'));
    });
}
