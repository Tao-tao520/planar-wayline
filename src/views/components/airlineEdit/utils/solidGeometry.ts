/**
 * 几何体测区面积。
 * 司空顶部面积 = 侧面面积 × 航线覆盖率 + 开启顶面时的底面积。
 */
import * as turf from '@turf/turf';
import { SolidConfig } from '../config/solidConfig';

export function calculateSolidSurveyArea(config: Pick<SolidConfig, 'mode' | 'coordinates' | 'radius' | 'bottomAsl' | 'topAsl' | 'scanExtent' | 'shootTopFace'>): number {
	const height = Math.max(0, config.topAsl - config.bottomAsl);
	const extent = Math.min(100, Math.max(0, config.scanExtent)) / 100;
	if (config.mode === 'cylinder') {
		const radius = Math.max(0, config.radius);
		if (radius <= 0 || height <= 0) {
			return 0;
		}
		const side = 2 * Math.PI * radius * height;
		const top = Math.PI * radius * radius;
		return side * extent + (config.shootTopFace ? top : 0);
	}
	if (config.coordinates.length < 3 || height <= 0) {
		return 0;
	}
	const ring = toRing(config.coordinates);
	const side = turf.length(turf.lineString(ring), { units: 'kilometers' }) * 1000 * height;
	const top = turf.area(turf.polygon([ring]));
	return side * extent + (config.shootTopFace ? top : 0);
}

function toRing(coordinates: SolidConfig['coordinates']): number[][] {
	const ring = coordinates.map((point) => [point.longitude, point.latitude]);
	const first = ring[0];
	const last = ring[ring.length - 1];
	if (first[0] !== last[0] || first[1] !== last[1]) {
		ring.push([first[0], first[1]]);
	}
	return ring;
}
