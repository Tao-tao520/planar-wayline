/**
 * 斜面航线计算只调用 wayline-sdk。广角焦距、传感器和分辨率用机型表，红外与拍照间隔用 sdk。
 */
import * as Cesium from 'cesium';
import { getDroneProfile, slopeLenses, supportsSpatialSurvey } from '@wayline/aircraft.config.js';
import { configureCesium } from '@wayline/cesiumRuntime.js';
import { planInclinedRoute, slopeCaptureSpacing, inclinedGsdFactor } from '@wayline/useSlope.js';
import { createRoute } from '@wayline/useRoute.js';
import { getSelectedAircraft } from '../config/selectedAircraft';
import { SlopeFinish, SlopeVertex, slopeConfig } from '../config/slopeConfig';

const SDK_MODEL: Record<string, string> = {
	m30: 'Matrice 30',
	m30t: 'Matrice 30T',
	m3e: 'Mavic 3E',
	m3t: 'Mavic 3T',
	m3d: 'Matrice 3D',
	m3td: 'Matrice 3TD',
	m4e: 'Matrice 4E',
	m4t: 'Matrice 4T',
	m4d: 'Matrice 4D',
	m4td: 'Matrice 4TD',
	m5t: 'Matrice 5T',
	m5td: 'Matrice 5TD',
};

let cesiumReady = false;
let lastSlopeRoute: { slopeMission: unknown } | null = null;

export function useWaylineCesium(namespace: unknown): void {
	if (cesiumReady) {
		return;
	}
	configureCesium(namespace);
	cesiumReady = true;
}

export function currentSlopeModel(): string | null {
	const model = SDK_MODEL[getSelectedAircraft().id];
	if (!model || !supportsSpatialSurvey(model)) {
		return null;
	}
	return model;
}

export function slopeLensChoices(): Array<{ id: string; name: string }> {
	const model = currentSlopeModel();
	if (!model) {
		return [];
	}
	return slopeLenses(model).map((lens) => ({ id: lens.id, name: lens.id === 'ir' ? '红外' : '可见光' }));
}

export function slopeSpeedMax(): number {
	const model = currentSlopeModel();
	const profile = model ? getDroneProfile(model) : undefined;
	const maxSpeed = profile?.maxSpeed ?? 15;
	return model === 'Matrice 5TD' ? Math.min(15, maxSpeed) : maxSpeed;
}

export function slopeGsdFactor(lensId = slopeConfig.lensIds[0] ?? 'wide'): number | null {
	const model = currentSlopeModel();
	if (!model) {
		return null;
	}
	const lens = slopeLenses(model).find((item) => item.id === lensId) ?? slopeLenses(model)[0];
	if (!lens) {
		return null;
	}
	const factor = inclinedGsdFactor(lens.id === 'wide' ? wideOptics(lens) : lens);
	return Number.isFinite(factor) && factor > 0 ? factor : null;
}

/** 1 cm/px 对应的相对被摄面距离，并限制在司空的 3–100 m。 */
export function defaultSlopeDistance(): number {
	const factor = slopeGsdFactor('wide');
	if (!factor) {
		return 30;
	}
	return clamp(Math.round((1 / factor) * 10) / 10, 3, 100);
}

export function ensureSlopeDistance(): void {
	if (slopeConfig.distance >= 3) {
		return;
	}
	slopeConfig.distance = defaultSlopeDistance();
}

export interface SlopeGeometry {
	face: unknown[];
	frame: unknown;
	path: unknown[];
	strips: unknown[][];
	spacing: number;
	area: number;
	distance: number;
	duration: number;
	photos: number;
}

export function planCurrentSlope(vertices: unknown[], home: unknown, takeoff: SlopeVertex): SlopeGeometry {
	const model = currentSlopeModel();
	if (!model) {
		throw new Error('该机型不支持斜面航线');
	}
	const available = slopeLenses(model);
	const selected = available.filter((lens) => slopeConfig.lensIds.includes(lens.id));
	const lenses = selected.length ? selected : available.slice(0, 1);
	if (!lenses.length) {
		throw new Error('请至少选择一个镜头');
	}
	if (selected.length !== lenses.length) {
		slopeConfig.lensIds = lenses.map((lens) => lens.id);
	}
	const cameras = lenses.map((lens) => (lens.id === 'wide' ? wideOptics(lens) : lens));
	const maxSpeed = getDroneProfile(model)?.maxSpeed ?? slopeConfig.speed;
	const draft = {
		distance: slopeConfig.distance,
		side: slopeConfig.sideOverlap,
		forward: slopeConfig.forwardOverlap,
		speed: Math.min(slopeConfig.speed, maxSpeed),
		transitSpeed: slopeConfig.transitSpeed,
		clearance: slopeConfig.clearance,
		vertical: slopeConfig.direction === 90,
		climb: slopeConfig.climb,
		shooting: slopeConfig.shooting,
		finish: slopeConfig.finish,
		east: slopeConfig.east,
		north: slopeConfig.north,
		up: slopeConfig.up,
		x: slopeConfig.x,
		y: slopeConfig.y,
		z: slopeConfig.z,
		flip: false,
		cameras,
	};
	const auto = homeSideSign(vertices as Cesium.Cartesian3[], home as Cesium.Cartesian3);
	const sign = slopeConfig.routeSign === 1 || slopeConfig.routeSign === -1 ? slopeConfig.routeSign : slopeConfig.flip ? (auto === 1 ? -1 : 1) : auto;
	draft.flip = sign !== auto;
	const { photo } = slopeCaptureSpacing(draft);
	const intervalLimit = photo / Math.max(...lenses.map((lens) => lens.minShootIntervalSec));
	const limit = Math.min(maxSpeed, intervalLimit);
	draft.speed = Math.min(draft.speed, Math.floor(limit * 10 + 1e-8) / 10 || limit);
	const geometry = planInclinedRoute(vertices, home, draft);
	slopeConfig.flip = draft.flip;
	if (slopeConfig.routeSign !== sign) {
		slopeConfig.routeSign = sign;
	}
	const route = createRoute('SLOPE', {
		name: '斜面航线',
		model,
		takeoffPoint: takeoff,
	});
	lastSlopeRoute = { ...route, slopeMission: geometry.mission };
	return geometry;
}

export async function exportCurrentSlopeKmz(): Promise<Blob> {
	if (!lastSlopeRoute?.slopeMission) {
		throw new Error('请设置参考起飞点并完成斜面绘制，再导出 KMZ。');
	}
	const { exportSlopeKmz } = await import('@wayline/core/djiSlopeExport.js');
	return exportSlopeKmz(lastSlopeRoute);
}

export function clearSlopeExport(): void {
	lastSlopeRoute = null;
}

/** 算法在 flip 为 false 时把航线放在起飞点所在的一侧。返回该侧相对顶点法线的符号。 */
function homeSideSign(vertices: Cesium.Cartesian3[], home: Cesium.Cartesian3): 1 | -1 {
	const center = new Cesium.Cartesian3();
	vertices.forEach((point) => Cesium.Cartesian3.add(center, point, center));
	Cesium.Cartesian3.multiplyByScalar(center, 1 / vertices.length, center);
	const inverse = Cesium.Matrix4.inverseTransformation(Cesium.Transforms.eastNorthUpToFixedFrame(center), new Cesium.Matrix4());
	const local = (point: Cesium.Cartesian3) => Cesium.Matrix4.multiplyByPoint(inverse, point, new Cesium.Cartesian3());
	const raw = vertices.map(local);
	const normal = Cesium.Cartesian3.cross(
		Cesium.Cartesian3.subtract(raw[2], raw[0], new Cesium.Cartesian3()),
		Cesium.Cartesian3.subtract(raw[3], raw[1], new Cesium.Cartesian3()),
		new Cesium.Cartesian3(),
	);
	if (Cesium.Cartesian3.magnitude(normal) < 0.01) {
		return 1;
	}
	const n0 = Cesium.Cartesian3.normalize(normal, normal);
	const rotation = Cesium.Matrix3.multiply(
		Cesium.Matrix3.fromRotationZ(Cesium.Math.toRadians(slopeConfig.up)),
		Cesium.Matrix3.multiply(
			Cesium.Matrix3.fromRotationY(Cesium.Math.toRadians(slopeConfig.north)),
			Cesium.Matrix3.fromRotationX(Cesium.Math.toRadians(slopeConfig.east)),
			new Cesium.Matrix3(),
		),
		new Cesium.Matrix3(),
	);
	const n = Cesium.Matrix3.multiplyByVector(rotation, n0, new Cesium.Cartesian3());
	const homeLocal = local(home);
	homeLocal.x -= slopeConfig.x;
	homeLocal.y -= slopeConfig.y;
	homeLocal.z -= slopeConfig.z;
	return Cesium.Cartesian3.dot(n, homeLocal) < 0 ? -1 : 1;
}

function wideOptics<T extends { id: string }>(lens: T): T {
	const wide = getSelectedAircraft().wideCamera;
	return {
		...lens,
		focalLengthMm: wide.focalLengthMm,
		sensorWidthMm: wide.sensorWidthMm,
		sensorHeightMm: wide.sensorHeightMm,
		imageWidthPx: wide.imageWidthPx,
		imageHeightPx: wide.imageHeightPx,
	};
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export type { SlopeFinish };
