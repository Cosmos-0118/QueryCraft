import type { ERAttribute, ERDiagram, EREntity, ERRelationship } from '@/features/er-builder/types';

/*
 * Geometry for the ER canvas. Node components size themselves with these
 * functions, so the layout knows every box exactly before anything renders.
 */

export interface Size {
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

/** Rough advance width of a label: good enough to size boxes without measuring. */
function textWidth(text: string, fontPx: number) {
  return text.length * fontPx * 0.6;
}

export function entitySize(name: string): Size {
  return { width: Math.max(136, Math.round(textWidth(name, 14) + 48)), height: 48 };
}

export function attributeSize(name: string): Size {
  return { width: Math.max(80, Math.round(textWidth(name, 12) + 32)), height: 32 };
}

export function relationshipSize(name: string): Size {
  // A diamond only has its full width on the centre line, so it needs ~1.4× the text.
  const width = Math.max(120, Math.round(textWidth(name, 12) * 1.38 + 36));
  return { width, height: Math.round(Math.min(84, Math.max(64, width * 0.42))) };
}

/* ───────────── Helpers ───────────── */

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

function overlaps(a: Box, b: Box, margin: number) {
  return Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + margin && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 + margin;
}

function centerOf(position: Point, size: Size): Point {
  return { x: position.x + size.width / 2, y: position.y + size.height / 2 };
}

function topLeft(center: Point, size: Size): Point {
  return { x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2) };
}

const TAU = Math.PI * 2;

function normAngle(a: number) {
  return ((a % TAU) + TAU) % TAU;
}

function diagramBoxes(diagram: ERDiagram, skip?: string): Box[] {
  const boxes: Box[] = [];
  const push = (id: string, position: Point, size: Size) => {
    if (id === skip) return;
    const c = centerOf(position, size);
    boxes.push({ cx: c.x, cy: c.y, w: size.width, h: size.height });
  };
  for (const e of diagram.entities) push(e.id, e.position, entitySize(e.name));
  for (const a of diagram.attributes) push(a.id, a.position, attributeSize(a.name));
  for (const r of diagram.relationships) push(r.id, r.position, relationshipSize(r.name));
  return boxes;
}

/** Where an attribute sits on the ring around its entity, for a given angle and gap. */
function ringPoint(center: Point, entity: Size, attr: Size, angle: number, gap: number): Point {
  const rx = entity.width / 2 + gap + attr.width / 2;
  const ry = entity.height / 2 + gap * 0.8 + attr.height / 2;
  return { x: center.x + Math.cos(angle) * rx, y: center.y + Math.sin(angle) * ry };
}

/**
 * Spread `count` angles through the free arcs left between `blocked` directions,
 * giving each arc a share of the attributes proportional to its size.
 */
function distributeAngles(count: number, blocked: number[]): number[] {
  if (count === 0) return [];
  if (blocked.length === 0) {
    return Array.from({ length: count }, (_, i) => -Math.PI / 2 + (TAU * i) / count);
  }

  const half = (34 * Math.PI) / 180;
  const sorted = blocked.map(normAngle).sort((a, b) => a - b);
  const gaps: { start: number; len: number }[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i];
    const to = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + TAU;
    const len = to - from - half * 2;
    if (len > 0.05) gaps.push({ start: from + half, len });
  }
  if (gaps.length === 0) {
    return Array.from({ length: count }, (_, i) => sorted[0] + (TAU * (i + 0.5)) / count);
  }

  // Largest-remainder share of the attributes per gap.
  const total = gaps.reduce((sum, g) => sum + g.len, 0);
  const exact = gaps.map((g) => (g.len / total) * count);
  const shares = exact.map(Math.floor);
  let left = count - shares.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    shares[i]++;
    left--;
  }

  const angles: number[] = [];
  gaps.forEach((g, gi) => {
    const k = shares[gi];
    for (let j = 0; j < k; j++) angles.push(g.start + (g.len * (j + 0.5)) / k);
  });
  return angles;
}

/* ───────────── Full layout ───────────── */

/** Order entities so related ones end up next to each other on the starting circle. */
function bfsOrder(ids: string[], neighbours: Map<string, string[]>) {
  const seen = new Set<string>();
  const order: string[] = [];
  const byDegree = [...ids].sort((a, b) => (neighbours.get(b)?.length ?? 0) - (neighbours.get(a)?.length ?? 0));
  for (const start of byDegree) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      for (const next of neighbours.get(id) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
  }
  return order;
}

function layoutEntities(diagram: ERDiagram, attrsByEntity: Map<string, ERAttribute[]>) {
  const entities = diagram.entities;
  const ids = entities.map((e) => e.id);
  const sizes = new Map(entities.map((e) => [e.id, entitySize(e.name)]));
  const known = new Set(ids);

  const links = diagram.relationships
    .filter((r) => r.entities[0] !== r.entities[1] && known.has(r.entities[0]) && known.has(r.entities[1]))
    .map((r) => {
      const [a, b] = r.entities;
      const length = sizes.get(a)!.width / 2 + sizes.get(b)!.width / 2 + relationshipSize(r.name).width * 0.85 + 80;
      return { a, b, length };
    });

  const neighbours = new Map<string, string[]>();
  for (const { a, b } of links) {
    neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
    neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
  }

  // How much room each entity needs around it once its attributes are placed.
  const footprint = new Map<string, number>();
  for (const e of entities) {
    const size = sizes.get(e.id)!;
    const attrs = attrsByEntity.get(e.id) ?? [];
    const widest = attrs.reduce((m, a) => Math.max(m, attributeSize(a.name).width), 0);
    footprint.set(e.id, size.width / 2 + (attrs.length ? widest + 48 + attrs.length * 6 : 24));
  }

  const order = bfsOrder(ids, neighbours);
  const n = order.length;
  const radius = n === 1 ? 0 : Math.max(260, n * 150);
  const pos = new Map<string, Point>();
  order.forEach((id, i) => {
    const angle = (TAU * i) / n;
    pos.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * 0.8 });
  });

  const ITERATIONS = 500;
  for (let it = 0; it < ITERATIONS; it++) {
    const cool = 1 - it / ITERATIONS;
    const maxStep = 2 + 36 * cool;
    const force = new Map<string, Point>(ids.map((id) => [id, { x: 0, y: 0 }]));
    const add = (id: string, fx: number, fy: number) => {
      const f = force.get(id)!;
      f.x += fx;
      f.y += fy;
    };

    // Unrelated entities push apart until their footprints clear each other.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = order[i];
        const b = order[j];
        const pa = pos.get(a)!;
        const pb = pos.get(b)!;
        let dx = pa.x - pb.x;
        let dy = pa.y - pb.y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          dx = 1;
          dy = 0.5;
          d = Math.hypot(dx, dy);
        }
        const want = footprint.get(a)! + footprint.get(b)! + 40;
        if (d < want) {
          const f = (want - d) * 0.22;
          add(a, (dx / d) * f, (dy / d) * f);
          add(b, (-dx / d) * f, (-dy / d) * f);
        }
      }
    }

    // Related entities settle at a distance that leaves room for the diamond.
    for (const { a, b, length } of links) {
      const pa = pos.get(a)!;
      const pb = pos.get(b)!;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d - length) * 0.12;
      add(a, (dx / d) * f, (dy / d) * f);
      add(b, (-dx / d) * f, (-dy / d) * f);
    }

    // Gentle pull to the middle keeps separate groups from drifting away.
    for (const id of ids) {
      const p = pos.get(id)!;
      add(id, -p.x * 0.012, -p.y * 0.016);
    }

    for (const id of ids) {
      const f = force.get(id)!;
      const len = Math.hypot(f.x, f.y);
      const scale = len > maxStep ? maxStep / len : 1;
      const p = pos.get(id)!;
      pos.set(id, { x: p.x + f.x * scale, y: p.y + f.y * scale });
    }
  }

  // Screens are wide: turn the layout so its long axis runs left to right.
  if (n > 1) {
    let mx = 0;
    let my = 0;
    for (const p of pos.values()) {
      mx += p.x;
      my += p.y;
    }
    mx /= n;
    my /= n;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of pos.values()) {
      sxx += (p.x - mx) ** 2;
      syy += (p.y - my) ** 2;
      sxy += (p.x - mx) * (p.y - my);
    }
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const cos = Math.cos(-theta);
    const sin = Math.sin(-theta);
    for (const [id, p] of pos) {
      const x = p.x - mx;
      const y = p.y - my;
      pos.set(id, { x: x * cos - y * sin, y: x * sin + y * cos });
    }
  }

  // Nearly level or plumb links read better when they are exactly so.
  for (let pass = 0; pass < 3; pass++) {
    for (const { a, b } of links) {
      const pa = pos.get(a)!;
      const pb = pos.get(b)!;
      const dx = Math.abs(pb.x - pa.x);
      const dy = Math.abs(pb.y - pa.y);
      if (dy < dx * 0.16) {
        const y = (pa.y + pb.y) / 2;
        pos.set(a, { ...pa, y });
        pos.set(b, { ...pb, y });
      } else if (dx < dy * 0.16) {
        const x = (pa.x + pb.x) / 2;
        pos.set(a, { ...pa, x });
        pos.set(b, { ...pb, x });
      }
    }
  }

  return pos;
}

interface SimNode extends Box {
  id: string;
  mass: number;
}

/** Push overlapping boxes apart, moving light nodes (attributes) more than heavy ones. */
function resolveOverlaps(nodes: SimNode[], margin: number) {
  for (let it = 0; it < 240; it++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const ox = (a.w + b.w) / 2 + margin - Math.abs(dx);
        const oy = (a.h + b.h) / 2 + margin - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        const total = a.mass + b.mass;
        const shareA = b.mass / total;
        const shareB = a.mass / total;
        if (ox < oy) {
          const s = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx);
          a.cx -= s * ox * shareA;
          b.cx += s * ox * shareB;
        } else {
          const s = dy === 0 ? (i % 2 ? 1 : -1) : Math.sign(dy);
          a.cy -= s * oy * shareA;
          b.cy += s * oy * shareB;
        }
      }
    }
    if (!moved) break;
  }
}

/** Lay out the whole diagram: entities first, then diamonds, then attribute rings. */
export function layoutDiagram(diagram: ERDiagram): ERDiagram {
  if (diagram.entities.length === 0) return diagram;

  const attrsByEntity = new Map<string, ERAttribute[]>();
  for (const a of diagram.attributes) {
    attrsByEntity.set(a.entityId, [...(attrsByEntity.get(a.entityId) ?? []), a]);
  }

  const entityCenters = layoutEntities(diagram, attrsByEntity);

  // Diamonds sit halfway between their entities; parallel ones fan out sideways.
  const relCenters = new Map<string, Point>();
  const byPair = new Map<string, ERRelationship[]>();
  for (const r of diagram.relationships) {
    const key = [...r.entities].sort().join('|');
    byPair.set(key, [...(byPair.get(key) ?? []), r]);
  }
  for (const group of byPair.values()) {
    group.forEach((r, k) => {
      const a = entityCenters.get(r.entities[0]);
      const b = entityCenters.get(r.entities[1]);
      if (!a || !b) return;
      const size = relationshipSize(r.name);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      const px = len > 1 ? -dy / len : 0;
      const py = len > 1 ? dx / len : 1;
      if (len < 1) {
        // Self-relationship: park it above the entity.
        relCenters.set(r.id, { x: a.x, y: a.y - 150 - k * (size.height + 32) });
        return;
      }
      const offset = (k - (group.length - 1) / 2) * (size.height + 36);
      relCenters.set(r.id, { x: (a.x + b.x) / 2 + px * offset, y: (a.y + b.y) / 2 + py * offset });
    });
  }

  // Attributes go into the arcs that no relationship line passes through.
  const attrCenters = new Map<string, Point>();
  for (const entity of diagram.entities) {
    const center = entityCenters.get(entity.id)!;
    const eSize = entitySize(entity.name);
    const attrs = [...(attrsByEntity.get(entity.id) ?? [])].sort(
      (a, b) => Number(b.kind === 'key') - Number(a.kind === 'key'),
    );
    if (attrs.length === 0) continue;

    const blocked: number[] = [];
    for (const r of diagram.relationships) {
      if (!r.entities.includes(entity.id)) continue;
      const rc = relCenters.get(r.id);
      if (rc) blocked.push(Math.atan2(rc.y - center.y, rc.x - center.x));
    }
    const angles = distributeAngles(attrs.length, blocked);
    const sizes = attrs.map((a) => attributeSize(a.name));

    // Widen the ring until this entity's attributes stop touching each other.
    let gap = 34;
    let points: Point[] = [];
    for (; gap < 420; gap += 10) {
      points = angles.map((angle, i) => ringPoint(center, eSize, sizes[i], angle, gap));
      const boxes = points.map((p, i) => ({ cx: p.x, cy: p.y, w: sizes[i].width, h: sizes[i].height }));
      let clash = false;
      for (let i = 0; i < boxes.length && !clash; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          if (overlaps(boxes[i], boxes[j], 10)) {
            clash = true;
            break;
          }
        }
      }
      if (!clash) break;
    }
    attrs.forEach((a, i) => attrCenters.set(a.id, points[i]));
  }

  // Settle any remaining collisions across the whole diagram.
  const sim: SimNode[] = [];
  for (const e of diagram.entities) {
    const c = entityCenters.get(e.id)!;
    const s = entitySize(e.name);
    sim.push({ id: e.id, cx: c.x, cy: c.y, w: s.width, h: s.height, mass: 8 });
  }
  for (const r of diagram.relationships) {
    const c = relCenters.get(r.id) ?? centerOf(r.position, relationshipSize(r.name));
    const s = relationshipSize(r.name);
    sim.push({ id: r.id, cx: c.x, cy: c.y, w: s.width, h: s.height, mass: 3 });
  }
  for (const a of diagram.attributes) {
    const c = attrCenters.get(a.id) ?? centerOf(a.position, attributeSize(a.name));
    const s = attributeSize(a.name);
    sim.push({ id: a.id, cx: c.x, cy: c.y, w: s.width, h: s.height, mass: 1 });
  }
  resolveOverlaps(sim, 18);

  // Shift everything so the diagram starts near the origin, on whole pixels.
  const minX = Math.min(...sim.map((s) => s.cx - s.w / 2));
  const minY = Math.min(...sim.map((s) => s.cy - s.h / 2));
  const final = new Map(sim.map((s) => [s.id, { x: s.cx - minX + 40, y: s.cy - minY + 40 }]));

  const place = <T extends EREntity | ERAttribute | ERRelationship>(node: T, size: Size): T => {
    const c = final.get(node.id);
    return c ? { ...node, position: topLeft(c, size) } : node;
  };

  return {
    entities: diagram.entities.map((e) => place(e, entitySize(e.name))),
    attributes: diagram.attributes.map((a) => place(a, attributeSize(a.name))),
    relationships: diagram.relationships.map((r) => ({
      ...place(r, relationshipSize(r.name)),
      entities: [...r.entities] as [string, string],
    })),
  };
}

/* ───────────── Placing one new node ───────────── */

/** A free spot for a new entity, as close to `near` (usually the view centre) as possible. */
export function placeNewEntity(diagram: ERDiagram, name: string, near: Point): Point {
  const size = entitySize(name);
  const boxes = diagramBoxes(diagram);
  // Leave room for this entity's attributes and a diamond between it and its neighbours.
  const fits = (c: Point) =>
    !boxes.some(
      (b) =>
        Math.abs(c.x - b.cx) < (size.width + b.w) / 2 + 190 &&
        Math.abs(c.y - b.cy) < (size.height + b.h) / 2 + 120,
    );

  if (fits(near)) return topLeft(near, size);
  for (let ring = 1; ring < 40; ring++) {
    const r = ring * 60;
    const steps = Math.max(8, ring * 6);
    // Same row first (diagrams grow sideways on wide screens), then above/below.
    const angles = Array.from({ length: steps }, (_, s) => (TAU * s) / steps).sort(
      (a, b) => Math.abs(Math.sin(a)) - Math.abs(Math.sin(b)),
    );
    for (const angle of angles) {
      const c = { x: near.x + Math.cos(angle) * r * 2.2, y: near.y + Math.sin(angle) * r };
      if (fits(c)) return topLeft(c, size);
    }
  }
  return topLeft({ x: near.x, y: near.y + 2400 }, size);
}

/** Put a new attribute in the widest free direction around its entity. */
export function placeNewAttribute(diagram: ERDiagram, entityId: string, name: string): Point {
  const entity = diagram.entities.find((e) => e.id === entityId);
  const size = attributeSize(name);
  if (!entity) return { x: 0, y: 0 };

  const eSize = entitySize(entity.name);
  const center = centerOf(entity.position, eSize);
  const directions: number[] = [];
  for (const a of diagram.attributes) {
    if (a.entityId !== entityId) continue;
    const c = centerOf(a.position, attributeSize(a.name));
    directions.push(Math.atan2(c.y - center.y, c.x - center.x));
  }
  for (const r of diagram.relationships) {
    if (!r.entities.includes(entityId)) continue;
    const c = centerOf(r.position, relationshipSize(r.name));
    directions.push(Math.atan2(c.y - center.y, c.x - center.x));
  }
  // Don't point at a neighbouring entity either.
  for (const e of diagram.entities) {
    if (e.id === entityId) continue;
    const c = centerOf(e.position, entitySize(e.name));
    if (Math.hypot(c.x - center.x, c.y - center.y) < 420) {
      directions.push(Math.atan2(c.y - center.y, c.x - center.x));
    }
  }

  // Candidate angles inside the free arcs, widest arc first.
  let candidates: number[];
  if (directions.length === 0) {
    candidates = [-Math.PI / 2, 0, Math.PI, Math.PI / 2];
  } else {
    const sorted = directions.map(normAngle).sort((a, b) => a - b);
    const arcs = sorted.map((from, i) => {
      const to = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + TAU;
      return { from, len: to - from };
    });
    candidates = arcs
      .sort((a, b) => b.len - a.len)
      .flatMap((a) => {
        const mid = a.from + a.len / 2;
        return a.len > Math.PI / 3 ? [mid, mid - a.len / 4, mid + a.len / 4] : [mid];
      });
  }

  // Prefer a close spot in any free direction over a distant one in the best direction.
  const boxes = diagramBoxes(diagram);
  for (let gap = 34; gap < 320; gap += 14) {
    for (const angle of candidates) {
      const c = ringPoint(center, eSize, size, angle, gap);
      if (!boxes.some((b) => overlaps({ cx: c.x, cy: c.y, w: size.width, h: size.height }, b, 12))) {
        return topLeft(c, size);
      }
    }
  }
  return topLeft(ringPoint(center, eSize, size, candidates[0], 320), size);
}

/** Put a new diamond between its two entities, nudged sideways if that spot is taken. */
export function placeNewRelationship(diagram: ERDiagram, entities: [string, string], name: string): Point {
  const size = relationshipSize(name);
  const a = diagram.entities.find((e) => e.id === entities[0]);
  const b = diagram.entities.find((e) => e.id === entities[1]);
  if (!a || !b) return { x: 0, y: 0 };

  const ca = centerOf(a.position, entitySize(a.name));
  const cb = centerOf(b.position, entitySize(b.name));
  const dx = cb.x - ca.x;
  const dy = cb.y - ca.y;
  const len = Math.hypot(dx, dy);
  const px = len > 1 ? -dy / len : 0;
  const py = len > 1 ? dx / len : -1;
  const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };

  const boxes = diagramBoxes(diagram);
  for (let k = 0; k < 13; k++) {
    const step = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * (size.height + 24);
    const c = { x: mid.x + px * step, y: mid.y + py * step };
    if (!boxes.some((box) => overlaps({ cx: c.x, cy: c.y, w: size.width, h: size.height }, box, 14))) {
      return topLeft(c, size);
    }
  }
  return topLeft(mid, size);
}
