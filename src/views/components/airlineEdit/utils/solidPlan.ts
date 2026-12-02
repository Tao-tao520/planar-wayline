/**
 * 几何体航线只调用 wayline-sdk。圆柱按圆周取样后走同一套棱柱侧扫。
 */
import * as Cesium from 'cesium';
import { planGeometricRoute } from '@wayline/useGeometric.js';
import globeConfig from '../config/planarConfig';
import { getSelectedAircraft } from '../config/selectedAircraft';
import { solidConfig } from '../config/solidConfig';
import { CartesianRouteSegment } from './planarTerrain';
import { useWaylineCesium } from './slopePlan';

const CYLINDER_SIDES = 24;

export interface SolidRoutePlan {
	segments: CartesianRouteSegment[];
	length: number;
	photoCount: number;
	durationSeconds: number;
}

export function planCurrentSolid(): SolidRoutePlan | null {
	const box = currentBox();
	if (!box || solidConfig.shootDistance <= 0 || solidConfig.sideSpeed <= 0) {
		return null;
	}
	useWaylineCesium(Cesium);
	const lens = getSelectedAircraft().wideCamera;
	const takeoff = takeoffPoint();
	const route = planGeometricRoute(box, {
		surfaceDistanceM: solidConfig.shootDistance,
		sideOverlapPct: solidConfig.sideOverlap,
		headingOverlapPct: solidConfig.headingOverlap,
		direction: solidConfig.trajectoryType === 1 ? 'vertical' : 'horizontal',
		includeTop: solidConfig.shootTopFace,
		speedMps: solidConfig.sideSpeed,
		transitSpeedMps: solidConfig.takeoffSpeed,
		coveragePct: solidConfig.scanExtent,
		offsetDeg: solidConfig.scanOffset,
		startPosition: solidConfig.startPosition === 1 ? 'top' : 'bottom',
		shootType: solidConfig.shootType === 1 ? 'distance' : 'time',
		lens: { ...lens, minShootIntervalSec: 0.7 },
		takeoff,
		clearanceM: 20,
		climb: 'vertical',
	}) as {
		distanceM: number;
		durationSec: number;
		photos: number;
		entry: Array<{ lng: number; lat: number; ellipsoidHeightM: number }>;
		waypoints: Array<{ lng: number; lat: number; ellipsoidHeightM: number }>;
	};
	const positions = [...route.entry, ...route.waypoints].map((point) => Cesium.Cartesian3.fromDegrees(point.lng, point.lat, point.ellipsoidHeightM));
	if (positions.length < 2) {
		return null;
	}
	return {
		segments: [{ type: 'scan', positions }],
		length: route.distanceM,
		photoCount: route.photos,
		durationSeconds: route.durationSec,
	};
}

/** 用当前几何体参数导出司空 mappingPrism KMZ。 */
export async function exportCurrentSolidKmz(): Promise<Blob> {
	const box = currentBox();
	const takeoff = takeoffPoint();
	if (!box || !takeoff) {
		throw new Error('请设置参考起飞点并完成几何体绘制，再导出 KMZ。');
	}
	useWaylineCesium(Cesium);
	const aircraft = getSelectedAircraft();
	const lens = aircraft.wideCamera;
	const plan = planGeometricRoute(box, {
		surfaceDistanceM: solidConfig.shootDistance,
		sideOverlapPct: solidConfig.sideOverlap,
		headingOverlapPct: solidConfig.headingOverlap,
		direction: solidConfig.trajectoryType === 1 ? 'vertical' : 'horizontal',
		includeTop: solidConfig.shootTopFace,
		speedMps: solidConfig.sideSpeed,
		transitSpeedMps: solidConfig.takeoffSpeed,
		coveragePct: solidConfig.scanExtent,
		offsetDeg: solidConfig.scanOffset,
		startPosition: solidConfig.startPosition === 1 ? 'top' : 'bottom',
		shootType: solidConfig.shootType === 1 ? 'distance' : 'time',
		lens: { ...lens, minShootIntervalSec: 0.7 },
		takeoff,
		clearanceM: 20,
		climb: 'vertical',
	});
	const finish = solidConfig.finishAction === 0 ? 'noAction' : solidConfig.finishAction === 2 ? 'autoLand' : solidConfig.finishAction === 3 ? 'gotoFirstWaypoint' : 'goHome';
	const { exportGeometricKmz } = await import('@wayline/core/djiGeometricExport.js');
	return exportGeometricKmz({
		waypointAircraftModel: aircraft.name,
		geometricMission: {
			base: box.baseCorners,
			takeoff,
			plan,
			lensId: 'wide',
			finish,
			clearance: 20,
			coverage: solidConfig.scanExtent,
			offset: solidConfig.scanOffset,
			climb: 'vertical',
			direction: solidConfig.trajectoryType === 1 ? 'vertical' : 'horizontal',
			startPosition: solidConfig.startPosition === 1 ? 'top' : 'bottom',
			includeTop: solidConfig.shootTopFace,
			side: solidConfig.sideOverlap,
			forward: solidConfig.headingOverlap,
		},
	});
}

function currentBox(): { baseCorners: Array<{ lng: number; lat: number; altitude: number }>; heightMeters: number } | null {
	const heightMeters = solidConfig.topAsl - solidConfig.bottomAsl;
	if (heightMeters < 0.5) {
		return null;
	}
	if (solidConfig.mode === 'cylinder') {
		const center = solidConfig.coordinates[0];
		if (!center || solidConfig.radius < 1) {
			return null;
		}
		const baseCorners = [];
		for (let index = 0; index < CYLINDER_SIDES; index++) {
			const angle = (index / CYLINDER_SIDES) * Math.PI * 2;
			const east = solidConfig.radius * Math.cos(angle);
			const north = solidConfig.radius * Math.sin(angle);
			baseCorners.push({
				lng: center.longitude + east / (111320 * Math.cos((center.latitude * Math.PI) / 180)),
				lat: center.latitude + north / 111320,
				altitude: solidConfig.bottomAsl,
			});
		}
		return { baseCorners, heightMeters };
	}
	if (solidConfig.coordinates.length < 3) {
		return null;
	}
	const corners = solidConfig.coordinates.filter((point, index, all) => {
		const previous = all[index - 1];
		return !previous || Math.abs(previous.longitude - point.longitude) > 1e-7 || Math.abs(previous.latitude - point.latitude) > 1e-7;
	});
	if (corners.length > 1) {
		const first = corners[0];
		const last = corners[corners.length - 1];
		if (Math.abs(first.longitude - last.longitude) < 1e-7 && Math.abs(first.latitude - last.latitude) < 1e-7) {
			corners.pop();
		}
	}
	if (corners.length < 3) {
		return null;
	}
	return {
		baseCorners: corners.map((point) => ({ lng: point.longitude, lat: point.latitude, altitude: solidConfig.bottomAsl })),
		heightMeters,
	};
}

function takeoffPoint(): { lng: number; lat: number; altitude: number } | undefined {
	if (!globeConfig.isSetTakeoffPoint || !globeConfig.flyPosition) {
		return undefined;
	}
	const cartographic = Cesium.Cartographic.fromCartesian(globeConfig.flyPosition);
	return {
		lng: Cesium.Math.toDegrees(cartographic.longitude),
		lat: Cesium.Math.toDegrees(cartographic.latitude),
		altitude: cartographic.height,
	};
}
