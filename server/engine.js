/**
 * FlowAI — Flow execution engine.
 * Walks the node graph from the trigger node, honouring condition branches,
 * recording a step log for every node.
 */
const { types } = require('./nodes');
const db = require('./db');

function preview(v) {
  if (v == null) return null;
  let s = typeof v === 'string' ? v : JSON.stringify(v);
  if (s.length > 300) s = s.slice(0, 300) + '…';
  return s;
}

/**
 * Run a flow.
 * @param {object} flow  flow document {id,name,nodes,edges}
 * @param {object} input trigger payload
 * @returns {Promise<{ok:boolean, result:object, steps:Array, error?:string}>}
 */
async function runFlow(flow, input) {
  const steps = [];
  const state = {};
  const ctx = { flowId: flow.id, state, vars: {} };
  const nodes = new Map(flow.nodes.map(n => [n.id, n]));
  const outEdges = new Map(); // nodeId -> [{edge}]
  const inEdges = new Map();  // nodeId -> [{edge}]
  for (const e of flow.edges) {
    if (!nodes.has(e.from) || !nodes.has(e.to)) continue;
    if (!outEdges.has(e.from)) outEdges.set(e.from, []);
    if (!inEdges.has(e.to)) inEdges.set(e.to, []);
    outEdges.get(e.from).push(e);
    inEdges.get(e.to).push(e);
  }

  const triggerNode = flow.nodes.find(n => n.type && n.type.startsWith('trigger.'));
  if (!triggerNode) return { ok: false, result: null, steps, error: 'Flow tidak memiliki trigger node' };

  const executed = new Set();
  const skipped = new Set();
  const edgeState = new Map(); // edgeId -> 'active' | 'inactive' | 'pending'
  const inputs = new Map();    // nodeId -> merged input

  function edgeActive(e) { return edgeState.get(e.id) === 'active'; }
  function edgeInactive(e) { return edgeState.get(e.id) === 'inactive'; }

  function markInactiveFrom(nodeId) {
    for (const e of outEdges.get(nodeId) || []) {
      if (edgeState.get(e.id) == null) {
        edgeState.set(e.id, 'inactive');
        markInactiveFrom(e.to);
      }
    }
  }

  // seed trigger
  let current = triggerNode;
  let triggerInput = input || {};
  let guard = 0;

  while (current && guard++ < 500) {
    const typeDef = types[current.type];
    const step = { nodeId: current.id, type: current.type, name: typeDef ? typeDef.label : current.type, status: 'ok', startedAt: Date.now() };
    if (!typeDef) {
      step.status = 'error'; step.error = 'Tipe node tidak dikenal: ' + current.type;
      steps.push(step);
      return { ok: false, result: null, steps, error: step.error };
    }
    let merged = triggerInput;
    if (current.id !== triggerNode.id) {
      merged = {};
      let any = false;
      for (const e of inEdges.get(current.id) || []) {
        if (!edgeActive(e)) continue;
        const up = state[e.from];
        if (up) { Object.assign(merged, up); any = true; }
      }
      if (!any) {
        skipped.add(current.id);
        markInactiveFrom(current.id);
        step.status = 'skipped'; step.duration = 0;
        steps.push(step);
        current = pickNext(nodes, outEdges, executed, skipped, edgeActive, edgeInactive, current.id, inEdges);
        continue;
      }
    }
    inputs.set(current.id, merged);
    try {
      const out = await typeDef.run(current.config || {}, merged, ctx);
      state[current.id] = out;
      executed.add(current.id);
      step.duration = Date.now() - step.startedAt;
      step.output = preview(out);
      if (out && out.__branch) {
        for (const e of outEdges.get(current.id) || []) {
          // branch ports: condition node edges carry fromPort
          const port = e.fromPort || 'main';
          const active = (port === out.__branch);
          edgeState.set(e.id, active ? 'active' : 'inactive');
        }
      } else {
        for (const e of outEdges.get(current.id) || []) edgeState.set(e.id, 'active');
      }
    } catch (e) {
      step.status = 'error'; step.error = e.message; step.duration = Date.now() - step.startedAt;
      steps.push(step);
      db.logActivity('error', `Flow "${flow.name}" gagal di node ${step.name}: ${e.message}`, { flowId: flow.id });
      return { ok: false, result: state, steps, error: e.message };
    }
    steps.push(step);
    current = pickNext(nodes, outEdges, executed, skipped, edgeActive, edgeInactive, current.id, inEdges);
  }

  // final result = last executed output.respond, else last executed node output
  let result = null;
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (s.status === 'ok' && state[s.nodeId]) {
      result = state[s.nodeId];
      if (result.response) break;
    }
  }
  return { ok: true, result, steps, state };
}

/** Choose the next node to run: the first node (in flow order) whose in-edges are
 *  all resolved and at least one is active. Scanning globally so sibling branches
 *  (fan-out) are all visited, not just descendants of the last executed node. */
function pickNext(nodes, outEdges, executed, skipped, edgeActive, edgeInactive, fromId, inEdges) {
  for (const id of nodes.keys()) {
    if (executed.has(id) || skipped.has(id)) continue;
    const ins = inEdges.get(id) || [];
    if (ins.length === 0) continue; // non-trigger roots never start on their own
    let allResolved = true, anyActive = false;
    for (const e of ins) {
      const st = edgeActive(e) ? 'active' : edgeInactive(e) ? 'inactive' : 'pending';
      if (st === 'pending') { allResolved = false; break; }
      if (st === 'active') anyActive = true;
    }
    if (allResolved && anyActive) return nodes.get(id);
    if (allResolved && !anyActive) skipped.add(id);
  }
  return null;
}

/** Persist run history (bounded). */
function recordRun(flow, run) {
  const rec = {
    id: db.uid('run'), flowId: flow.id, flowName: flow.name,
    at: Date.now(), ok: run.ok, error: run.error || null,
    steps: run.steps, resultPreview: run.result ? preview(run.result.response || run.result.text || run.result) : null
  };
  db.data.runs.unshift(rec);
  if (db.data.runs.length > 100) db.data.runs.length = 100;
  db.save();
  return rec;
}

module.exports = { runFlow, recordRun };
