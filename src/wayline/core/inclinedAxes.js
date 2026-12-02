import { Cesium } from '../cesiumRuntime.js'
// 控件画在地图画布上方。按屏幕像素计算大小和命中距离，模型遮挡及缩放不影响拾取。
export function createInclinedAxes(viewer) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3';
    svg.setAttribute('aria-hidden', 'true');
    viewer.canvas.parentElement.appendChild(svg);
    const colors = { east: '#b1da25', north: '#24cbbd', up: '#eb4350' };
    const handles = Object.keys(colors).map(axis => {
        const group = document.createElementNS(ns, 'g');
        const ring = document.createElementNS(ns, 'path');
        const arrow = document.createElementNS(ns, 'path');
        const tip = document.createElementNS(ns, 'polygon');
        for (const path of [ring, arrow]) {
            path.setAttribute('stroke', colors[axis]);
            path.setAttribute('fill', 'none');
        }
        tip.setAttribute('fill', colors[axis]);
        group.append(ring, arrow, tip);
        svg.appendChild(group);
        return { axis, ring, arrow, tip, lines: [], direction: { x: 0, y: 0 } };
    });
    let frame;
    let enabled = true;
    let lastProjection = '';
    function highlight(handle) {
        for (const h of handles) {
            h.ring.setAttribute('stroke-width', h.axis === handle?.axis && handle.kind === 'rotate' ? '5' : '3');
            h.arrow.setAttribute('stroke-width', h.axis === handle?.axis && handle.kind === 'translate' ? '7' : '5');
        }
    }
    highlight();
    function draw() {
        if (!enabled || !frame || !viewer.canvas.clientWidth) {
            svg.style.display = 'none';
            return;
        }
        const V = Cesium.Cartesian3;
        const center = Cesium.Matrix4.getTranslation(frame, new V());
        const camera = viewer.camera;
        const delta = V.subtract(center, camera.positionWC, new V());
        if (V.dot(delta, camera.directionWC) <= 0) {
            svg.style.display = 'none';
            return;
        }
        const origin = viewer.scene.cartesianToCanvasCoordinates(center);
        if (!origin) {
            svg.style.display = 'none';
            return;
        }
        svg.style.display = 'block';
        const radius = Math.min(82, viewer.canvas.clientWidth * .15, viewer.canvas.clientHeight * .15);
        const basis = [V.UNIT_X, V.UNIT_Y, V.UNIT_Z].map(unit => {
            const dir = Cesium.Matrix4.multiplyByPointAsVector(frame, unit, new V());
            return { x: V.dot(dir, camera.rightWC) * radius, y: -V.dot(dir, camera.upWC) * radius };
        });
        const projection = [origin, ...basis].map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join('/');
        if (projection === lastProjection)
            return;
        lastProjection = projection;
        for (const [i, h] of handles.entries()) {
            const u = basis[(i + 1) % 3], v = basis[(i + 2) % 3], d = basis[i];
            const points = Array.from({ length: 65 }, (_, j) => {
                const a = Math.cos(j * Math.PI / 32), b = Math.sin(j * Math.PI / 32);
                return { x: origin.x + a * u.x + b * v.x, y: origin.y + a * u.y + b * v.y };
            });
            const end = { x: origin.x + 1.35 * d.x, y: origin.y + 1.35 * d.y };
            const len = Math.hypot(d.x, d.y) || 1;
            const x = d.x / len, y = d.y / len;
            h.direction = { x: d.x / radius, y: d.y / radius };
            h.lines = [points, ...(len > 8 ? [[{ x: origin.x + 12 * x, y: origin.y + 12 * y }, { x: end.x + 4 * x, y: end.y + 4 * y }]] : [])];
            h.ring.setAttribute('d', 'M' + points.map(p => p.x + ',' + p.y).join(' L'));
            h.arrow.setAttribute('d', `M${origin.x},${origin.y} L${end.x},${end.y}`);
            h.tip.setAttribute('points', `${end.x + 4 * x},${end.y + 4 * y} ${end.x - 12 * x + 6 * y},${end.y - 12 * y - 6 * x} ${end.x - 12 * x - 6 * y},${end.y - 12 * y + 6 * x}`);
        }
    }
    const off = viewer.scene.postRender.addEventListener(draw);
    function pick(pixel) {
        if (!frame || svg.style.display === 'none')
            return;
        let best = 14 ** 2;
        let selected;
        for (const h of handles)
            for (const [index, line] of h.lines.entries())
                for (let i = 1; i < line.length; i++) {
                    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y;
                    const t = Math.max(0, Math.min(1, ((pixel.x - a.x) * dx + (pixel.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
                    const dist = (pixel.x - a.x - t * dx) ** 2 + (pixel.y - a.y - t * dy) ** 2;
                    if (dist < best) {
                        best = dist;
                        selected = { axis: h.axis, kind: index === 0 ? 'rotate' : 'translate', direction: h.direction };
                    }
                }
        return selected;
    }
    return { pick, hover: highlight, setFrame(value) { frame = value; draw(); },
        center() { return Cesium.Matrix4.getTranslation(frame, new Cesium.Cartesian3()); },
        setEnabled(value) { enabled = value; draw(); },
        destroy() { off(); svg.remove(); } };
}
