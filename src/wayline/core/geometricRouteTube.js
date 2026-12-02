import { Cesium } from '../cesiumRuntime.js'
/** 使用沿中心线的累计米数作为纹理坐标，使箭头经过短弯段和长直段时速度一致。 */
export function addGeometricRouteTube(scene, path, radius, opacity = 0.35) {
    const V = Cesium.Cartesian3;
    const points = [];
    for (const p of path) {
        if (!points.length || V.distance(p, points[points.length - 1]) > 1e-6)
            points.push(p);
    }
    if (points.length < 2)
        throw new Error('航线长度不足，无法显示管道');
    const sides = 12;
    const stride = sides + 1;
    const vertices = points.length * stride;
    const positions = new Float64Array(vertices * 3);
    const normals = new Float32Array(vertices * 3);
    const uv = new Float32Array(vertices * 2);
    const IndexArray = vertices > 65535 ? Uint32Array : Uint16Array;
    const indices = new IndexArray(((points.length - 1) * sides * 2 + 2 * (sides - 2)) * 3);
    let cursor = 0;
    let distance = 0;
    let axis;
    let previousDirection;
    for (const [i, center] of points.entries()) {
        const next = points[i + 1];
        const forward = next ? V.normalize(V.subtract(next, center, new V()), new V()) : previousDirection;
        const tangent = previousDirection ? V.add(previousDirection, forward, new V()) : V.clone(forward);
        if (V.magnitudeSquared(tangent) < 1e-10)
            V.clone(forward, tangent);
        V.normalize(tangent, tangent);
        if (!axis || Math.abs(V.dot(axis, tangent)) > 0.9999)
            axis = V.mostOrthogonalAxis(tangent, new V());
        const across = V.normalize(V.cross(tangent, axis, new V()), new V());
        axis = V.cross(across, tangent, new V());
        previousDirection = forward;
        if (i)
            distance += V.distance(points[i - 1], center);
        for (let j = 0; j <= sides; j++) {
            const angle = 2 * Math.PI * j / sides;
            const a = Math.cos(angle), b = Math.sin(angle);
            const x = a * axis.x + b * across.x;
            const y = a * axis.y + b * across.y;
            const z = a * axis.z + b * across.z;
            const k = i * stride + j;
            positions.set([center.x + radius * x, center.y + radius * y, center.z + radius * z], 3 * k);
            normals.set([x, y, z], 3 * k);
            uv.set([distance / (radius * 4), j / sides], 2 * k);
            if (i && j) {
                indices.set([k - stride - 1, k - stride, k, k - stride - 1, k, k - 1], cursor);
                cursor += 6;
            }
        }
    }
    const last = vertices - stride;
    for (let j = 1; j < sides - 1; j++) {
        indices.set([0, j + 1, j, last, last + j, last + j + 1], cursor);
        cursor += 6;
    }
    const attribute = (values, componentsPerAttribute) => new Cesium.GeometryAttribute({ values, componentsPerAttribute, componentDatatype: values instanceof Float64Array ? Cesium.ComponentDatatype.DOUBLE : Cesium.ComponentDatatype.FLOAT });
    const geometry = new Cesium.Geometry({
        attributes: { position: attribute(positions, 3), normal: attribute(normals, 3), st: attribute(uv, 2) },
        indices, primitiveType: Cesium.PrimitiveType.TRIANGLES, boundingSphere: Cesium.BoundingSphere.fromVertices(positions)
    });
    const translucent = opacity < 1;
    const material = new Cesium.Material({ translucent, fabric: {
            type: 'GeometricRouteChevrons', uniforms: { phase: 0, tubeOpacity: opacity },
            source: `czm_material czm_getMaterial(czm_materialInput materialInput) {
      czm_material m = czm_getDefaultMaterial(materialInput);
      vec2 uv = materialInput.st;
      float wing = abs(fract(uv.t * 3.0 + 0.5) - 0.5);
      float cycle = uv.s - phase + wing * 0.65;
      float line = abs(fract(cycle + 0.5) - 0.5);
      float aa = clamp(fwidth(cycle), 0.005, 0.25);
      float arrow = 1.0 - smoothstep(0.065 - aa, 0.065 + aa, line);
      vec3 tubeColor = vec3(0.0, 1.0, 0.48);
      m.diffuse = tubeColor * 0.72 * (1.0 - arrow);
      m.emission = mix(tubeColor * 0.28, vec3(1.0), arrow);
      m.alpha = mix(tubeOpacity, 1.0, arrow);
      return m;
    }`
        } });
    const primitive = scene.primitives.add(new Cesium.Primitive({
        geometryInstances: new Cesium.GeometryInstance({ geometry }),
        appearance: new Cesium.MaterialAppearance({ material, translucent, closed: true }),
        asynchronous: false, compressVertices: false, allowPicking: false
    }));
    const started = performance.now();
    const unsubscribe = scene.preUpdate.addEventListener(() => {
        if (!scene.canvas.clientWidth || !scene.canvas.clientHeight)
            return;
        material.uniforms.phase = ((performance.now() - started) / 1200) % 1;
        if (scene.requestRenderMode)
            scene.requestRender();
    });
    return () => {
        unsubscribe();
        if (!scene.isDestroyed())
            scene.primitives.remove(primitive);
    };
}
// Shared route tube for geometric and inclined survey previews.
