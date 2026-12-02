/**
 * 几何体航线。水平层距、垂直条带间距和转弯缓冲来自已登录司空的生成结果：
 * 旁向 70% 时，水平层距是竖向覆盖的 0.142678，垂直条带间距是横向覆盖的 0.13400，
 * 都只随旁向重叠变化。航线在被摄面外一个拍摄距离，矩形转角是这个距离上的圆弧。
 * 水平方向一层层绕、相邻层反向；垂直方向沿立面上下走。圆柱的水平轨迹是这个距离上的圆。
 */
import * as Cesium from 'cesium';
import { MappingLens, fieldOfViewFromLens } from '../config/cameraConfig';
import { CartesianRouteSegment, createLocalCoordinateFrame } from './planarTerrain';
import { roundPlanarRouteSegments } from './planarRouteTurn';
import { calculateMaximumLineSpacing, calculatePhotoDistance, calculatePlanarRoute, LocalPoint } from './wayLineCalc';

const CAPTURED_WALL_STEP_RATIO = 0.142678;
const CAPTURED_VERTICAL_STEP_RATIO = 0.134;
const CAPTURED_SIDE_OVERLAP = 70;
const MAX_WALL_RINGS = 120;
const MAX_VERTICAL_COLUMNS = 400;
const CLIMB_DAMPING_DISTANCE = 10;
const CLIMB_MIN_DAMPING_DISTANCE = 0.4;
const CLIMB_EDGE_DAMPING_RATIO = 0.5;
const CLIMB_ARC_STEP = 1;
const CLIMB_ARC_ANGLE_STEP = (10 * Math.PI) / 180;

export interface SolidRouteInput {
	mode: 'prism' | 'cylinder';
	trajectoryType: 0 | 1;
	coordinates: Array<{ longitude: number; latitude: number }>;
	radius: number;
	scanOffset: number;
	bottomAsl: number;
	topAsl: number;
	shootDistance: number;
	sideOverlap: number;
	headingOverlap: number;
	sideSpeed: number;
	startPosition: 0 | 1;
	shootTopFace: boolean;
	lens: MappingLens;
}

export interface SolidRoutePlan {
	segments: CartesianRouteSegment[];
	length: number;
	photoCount: number;
	durationSeconds: number;
}

/**
 * 按实测航线生成预览。
 */
export function buildSolidRoute(input: SolidRouteInput): SolidRoutePlan | null {
	if (input.shootDistance <= 0 || input.sideSpeed <= 0) {
		return null;
	}
	if (!isOverlap(input.sideOverlap) || !isOverlap(input.headingOverlap)) {
		return null;
	}
	const bodyHeight = input.topAsl - input.bottomAsl;
	if (bodyHeight < 0.5) {
		return null;
	}
	const shape = buildSurveyShape(input);
	if (!shape) {
		return null;
	}

	const fieldOfView = fieldOfViewFromLens(input.lens);
	const verticalFootprint = 2 * input.shootDistance * Math.tan((fieldOfView.verticalDegrees * Math.PI) / 360);
	const horizontalFootprint = 2 * input.shootDistance * Math.tan((fieldOfView.horizontalDegrees * Math.PI) / 360);
	const sideFactor = (1 - input.sideOverlap / 100) / (1 - CAPTURED_SIDE_OVERLAP / 100);
	const photoDistance = calculatePhotoDistance(input.shootDistance, fieldOfView.horizontalDegrees, input.headingOverlap);
	const wall =
		input.trajectoryType === 1
			? buildVerticalColumns(shape.frame, shape.flightRing, input.bottomAsl, input.topAsl, Math.max(0.5, horizontalFootprint * CAPTURED_VERTICAL_STEP_RATIO * sideFactor), input.startPosition)
			: buildWallRings(
					shape.frame,
					shape.flightRing,
					input.bottomAsl,
					input.topAsl,
					Math.max(0.5, verticalFootprint * CAPTURED_WALL_STEP_RATIO * sideFactor),
					input.startPosition,
				);
	const top = input.shootTopFace
		? buildTopFace(shape.frame, shape.roof, input.topAsl + input.shootDistance, input.shootDistance, fieldOfView.horizontalDegrees, input.sideOverlap)
		: null;

	const segments: CartesianRouteSegment[] = [];
	if (input.startPosition === 1 && top) {
		segments.push(...top.segments);
		appendTransit(segments, top.segments, wall.segments);
		segments.push(...wall.segments);
	} else {
		segments.push(...wall.segments);
		if (top) {
			appendTransit(segments, wall.segments, top.segments);
			segments.push(...top.segments);
		}
	}
	if (segments.length === 0) {
		return null;
	}

	const length = totalLength(segments);
	const wallScan = totalLength(wall.segments.filter((segment) => segment.type === 'scan'));
	const topScan = top ? totalLength(top.segments.filter((segment) => segment.type === 'scan')) : 0;
	let photoCount = 0;
	if (wallScan > 0) {
		photoCount += Math.floor(wallScan / photoDistance) + 1;
	}
	if (topScan > 0) {
		photoCount += Math.floor(topScan / photoDistance) + 1;
	}
	return {
		segments,
		length,
		photoCount,
		durationSeconds: length / input.sideSpeed,
	};
}

function buildSurveyShape(input: SolidRouteInput): { frame: ReturnType<typeof createLocalCoordinateFrame>; roof: LocalPoint[]; flightRing: LocalPoint[] } | null {
	if (input.mode === 'cylinder') {
		if (!(input.radius > 0) || input.coordinates.length < 1) {
			return null;
		}
		const center = input.coordinates[0];
		const frame = createLocalCoordinateFrame(cylinderFramePositions(center, input.bottomAsl, input.radius));
		return {
			frame,
			roof: circlePoints(input.radius, 24, input.scanOffset),
			flightRing: circlePoints(input.radius + input.shootDistance, 36, input.scanOffset),
		};
	}
	if (input.coordinates.length < 3) {
		return null;
	}
	const positions = input.coordinates.map((point) => Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude, input.bottomAsl));
	const frame = createLocalCoordinateFrame(positions);
	const roof = positions.map((position) => frame.toLocal(position));
	const flightRing = roundOffset(roof, input.shootDistance);
	return flightRing ? { frame, roof, flightRing } : null;
}

function cylinderFramePositions(center: { longitude: number; latitude: number }, height: number, radius: number): Cesium.Cartesian3[] {
	const meters = Math.max(radius, 10);
	const latitudeOffset = meters / 111320;
	const longitudeOffset = meters / (111320 * Math.cos((center.latitude * Math.PI) / 180));
	return [
		Cesium.Cartesian3.fromDegrees(center.longitude + longitudeOffset, center.latitude, height),
		Cesium.Cartesian3.fromDegrees(center.longitude - longitudeOffset, center.latitude, height),
		Cesium.Cartesian3.fromDegrees(center.longitude, center.latitude + latitudeOffset, height),
		Cesium.Cartesian3.fromDegrees(center.longitude, center.latitude - latitudeOffset, height),
	];
}

function circlePoints(radius: number, count: number, scanOffset: number): LocalPoint[] {
	const points: LocalPoint[] = [];
	const offset = (scanOffset * Math.PI) / 180;
	for (let index = 0; index < count; index++) {
		const angle = offset + (index / count) * Math.PI * 2;
		points.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
	}
	return points;
}

function buildWallRings(
	frame: ReturnType<typeof createLocalCoordinateFrame>,
	ring: LocalPoint[],
	bottomAsl: number,
	topAsl: number,
	step: number,
	startPosition: 0 | 1,
): { segments: CartesianRouteSegment[] } {
	const heights: number[] = [];
	for (let height = bottomAsl; height <= topAsl - step + 1e-4 && heights.length < MAX_WALL_RINGS; height += step) {
		heights.push(height);
	}
	if (heights.length === 0) {
		heights.push(bottomAsl);
	}
	if (startPosition === 1) {
		heights.reverse();
	}

	const rounded = [...ring, ring[0]];
	const segments: CartesianRouteSegment[] = [];
	for (let index = 0; index < heights.length; index++) {
		const points = index % 2 === 0 ? rounded : [...rounded].reverse();
		const positions = points.map((point) => frame.toCartesian(point, heights[index]));
		const previousScan = lastScan(segments);
		if (previousScan) {
			const climb = connectClimb(previousScan.positions, positions);
			const previous = lastPosition(segments);
			const next = positions[0];
			if (climb) {
				segments.push({ type: 'transit', positions: climb });
			} else if (previous && next) {
				segments.push({ type: 'transit', positions: [previous, next] });
			}
		}
		segments.push({ type: 'scan', positions });
	}
	return { segments };
}

function buildVerticalColumns(
	frame: ReturnType<typeof createLocalCoordinateFrame>,
	ring: LocalPoint[],
	bottomAsl: number,
	topAsl: number,
	step: number,
	startPosition: 0 | 1,
): { segments: CartesianRouteSegment[] } {
	const stations = stationsAlong(ring, step).slice(0, MAX_VERTICAL_COLUMNS);
	const segments: CartesianRouteSegment[] = [];
	for (let index = 0; index < stations.length; index++) {
		const low = frame.toCartesian(stations[index], bottomAsl);
		const high = frame.toCartesian(stations[index], topAsl);
		const goingUp = startPosition === 1 ? index % 2 === 1 : index % 2 === 0;
		const positions = goingUp ? [low, high] : [high, low];
		const previousScan = lastScan(segments);
		if (previousScan) {
			const climb = connectClimb(previousScan.positions, positions);
			const previous = lastPosition(segments);
			if (climb) {
				segments.push({ type: 'transit', positions: climb });
			} else if (previous) {
				segments.push({ type: 'transit', positions: [previous, positions[0]] });
			}
		}
		segments.push({ type: 'scan', positions });
	}
	return { segments };
}

function stationsAlong(ring: LocalPoint[], step: number): LocalPoint[] {
	if (ring.length < 2 || !(step > 0)) {
		return [...ring];
	}
	const stations: LocalPoint[] = [ring[0]];
	let sinceStation = 0;
	for (let index = 0; index < ring.length; index++) {
		const start = ring[index];
		const end = ring[(index + 1) % ring.length];
		const edge = Math.hypot(end.x - start.x, end.y - start.y);
		if (edge < 1e-6) {
			continue;
		}
		let walked = 0;
		while (sinceStation + edge - walked >= step - 1e-6) {
			walked += step - sinceStation;
			if (walked >= edge - 1e-3) {
				sinceStation = 0;
				if (index + 1 < ring.length) {
					stations.push(end);
				}
				walked = edge;
				break;
			}
			const ratio = walked / edge;
			stations.push({
				x: start.x + (end.x - start.x) * ratio,
				y: start.y + (end.y - start.y) * ratio,
			});
			sinceStation = 0;
		}
		sinceStation += edge - walked;
	}
	const first = stations[0];
	const last = stations[stations.length - 1];
	if (last && stations.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) < step * 0.5) {
		stations.pop();
	}
	return stations;
}

function buildTopFace(
	frame: ReturnType<typeof createLocalCoordinateFrame>,
	footprint: LocalPoint[],
	height: number,
	shootDistance: number,
	horizontalFov: number,
	sideOverlap: number,
): { segments: CartesianRouteSegment[] } | null {
	try {
		const lineSpacing = calculateMaximumLineSpacing(shootDistance, horizontalFov, sideOverlap);
		const halfFov = (horizontalFov * Math.PI) / 360;
		const plan = calculatePlanarRoute({
			polygon: footprint,
			maximumLineSpacing: lineSpacing,
			footprintWidth: 2 * shootDistance * Math.tan(halfFov),
		});
		const preview = roundPlanarRouteSegments(plan.segments);
		const segments: CartesianRouteSegment[] = preview.map((segment) => ({
			type: segment.type,
			positions: segment.points.map((point) => frame.toCartesian(point, height)),
		}));
		return segments.length > 0 ? { segments } : null;
	} catch {
		return null;
	}
}

/**
 * 层与层之间的上升转角用和水平转角同一套缓冲圆弧，避免直角爬升。
 * 圆弧吃进前后两层的水平边，也吃进中间的竖边。
 */
function connectClimb(previous: Cesium.Cartesian3[], next: Cesium.Cartesian3[]): Cesium.Cartesian3[] | null {
	if (previous.length < 2 || next.length < 2) {
		return null;
	}
	const before = previous[previous.length - 2];
	const bottom = previous[previous.length - 1];
	const top = next[0];
	const after = next[1];
	const vertical = Cesium.Cartesian3.distance(bottom, top);
	const incoming = Cesium.Cartesian3.distance(before, bottom);
	const outgoing = Cesium.Cartesian3.distance(top, after);
	if (vertical < CLIMB_MIN_DAMPING_DISTANCE * 2) {
		return null;
	}
	let dampIn = Math.min(CLIMB_DAMPING_DISTANCE, incoming * CLIMB_EDGE_DAMPING_RATIO, vertical * CLIMB_EDGE_DAMPING_RATIO);
	let dampOut = Math.min(CLIMB_DAMPING_DISTANCE, outgoing * CLIMB_EDGE_DAMPING_RATIO, vertical * CLIMB_EDGE_DAMPING_RATIO);
	if (dampIn + dampOut > vertical * 0.9) {
		const scale = (vertical * 0.9) / (dampIn + dampOut);
		dampIn *= scale;
		dampOut *= scale;
	}
	if (dampIn < CLIMB_MIN_DAMPING_DISTANCE || dampOut < CLIMB_MIN_DAMPING_DISTANCE) {
		return null;
	}
	const lower = filletCorner(before, bottom, top, dampIn);
	const upper = filletCorner(bottom, top, after, dampOut);
	if (!lower || !upper) {
		return null;
	}
	previous.pop();
	previous.push(lower[0]);
	next[0] = upper[upper.length - 1];
	const climb = [...lower];
	for (let index = 1; index < upper.length; index++) {
		climb.push(upper[index]);
	}
	return climb;
}

/** 在拐点处切一段相切圆弧，端点落在两条边上。 */
function filletCorner(previous: Cesium.Cartesian3, corner: Cesium.Cartesian3, next: Cesium.Cartesian3, damping: number): Cesium.Cartesian3[] | null {
	const incoming = Cesium.Cartesian3.subtract(previous, corner, new Cesium.Cartesian3());
	const outgoing = Cesium.Cartesian3.subtract(next, corner, new Cesium.Cartesian3());
	if (Cesium.Cartesian3.magnitude(incoming) < 1e-3 || Cesium.Cartesian3.magnitude(outgoing) < 1e-3) {
		return null;
	}
	Cesium.Cartesian3.normalize(incoming, incoming);
	Cesium.Cartesian3.normalize(outgoing, outgoing);
	const cornerAngle = Math.acos(Cesium.Math.clamp(Cesium.Cartesian3.dot(incoming, outgoing), -1, 1));
	const turnAngle = Math.PI - cornerAngle;
	if (turnAngle < Math.PI / 180 || cornerAngle < Math.PI / 180) {
		return null;
	}
	const cosineHalf = Math.cos(cornerAngle / 2);
	if (cosineHalf < 1e-4) {
		return null;
	}
	const entry = Cesium.Cartesian3.add(corner, Cesium.Cartesian3.multiplyByScalar(incoming, damping, new Cesium.Cartesian3()), new Cesium.Cartesian3());
	const exit = Cesium.Cartesian3.add(corner, Cesium.Cartesian3.multiplyByScalar(outgoing, damping, new Cesium.Cartesian3()), new Cesium.Cartesian3());
	const bisector = Cesium.Cartesian3.add(incoming, outgoing, new Cesium.Cartesian3());
	if (Cesium.Cartesian3.magnitude(bisector) < 1e-4) {
		return null;
	}
	Cesium.Cartesian3.normalize(bisector, bisector);
	const center = Cesium.Cartesian3.add(corner, Cesium.Cartesian3.multiplyByScalar(bisector, damping / cosineHalf, new Cesium.Cartesian3()), new Cesium.Cartesian3());
	const from = Cesium.Cartesian3.subtract(entry, center, new Cesium.Cartesian3());
	const to = Cesium.Cartesian3.subtract(exit, center, new Cesium.Cartesian3());
	const axis = Cesium.Cartesian3.cross(from, to, new Cesium.Cartesian3());
	if (Cesium.Cartesian3.magnitude(axis) < 1e-4) {
		return null;
	}
	Cesium.Cartesian3.normalize(axis, axis);
	const fromUnit = Cesium.Cartesian3.normalize(from, new Cesium.Cartesian3());
	const toUnit = Cesium.Cartesian3.normalize(to, new Cesium.Cartesian3());
	const angle = Math.acos(Cesium.Math.clamp(Cesium.Cartesian3.dot(fromUnit, toUnit), -1, 1));
	const radius = Cesium.Cartesian3.magnitude(from);
	const sampleCount = Math.max(2, Math.ceil(Math.max(angle / CLIMB_ARC_ANGLE_STEP, (angle * radius) / CLIMB_ARC_STEP)));
	const points: Cesium.Cartesian3[] = [];
	const rotation = new Cesium.Quaternion();
	const matrix = new Cesium.Matrix3();
	for (let index = 0; index <= sampleCount; index++) {
		Cesium.Quaternion.fromAxisAngle(axis, angle * (index / sampleCount), rotation);
		const rotated = Cesium.Matrix3.multiplyByVector(Cesium.Matrix3.fromQuaternion(rotation, matrix), from, new Cesium.Cartesian3());
		points.push(Cesium.Cartesian3.add(center, rotated, new Cesium.Cartesian3()));
	}
	points[0] = entry;
	points[points.length - 1] = exit;
	return points;
}

function lastScan(segments: CartesianRouteSegment[]): CartesianRouteSegment | null {
	for (let index = segments.length - 1; index >= 0; index--) {
		if (segments[index].type === 'scan' && segments[index].positions.length >= 2) {
			return segments[index];
		}
	}
	return null;
}

function appendTransit(segments: CartesianRouteSegment[], from: CartesianRouteSegment[], to: CartesianRouteSegment[]): void {
	const start = lastPosition(from);
	const end = to[0]?.positions[0];
	if (start && end) {
		segments.push({ type: 'transit', positions: [start, end] });
	}
}

/** 墙外一个拍摄距离，凸角用同样半径的圆弧连上，矩形因此接近圆。 */
function roundOffset(points: LocalPoint[], distance: number): LocalPoint[] | null {
	const count = points.length;
	if (count < 3 || !(distance > 0)) {
		return null;
	}
	let area = 0;
	for (let index = 0; index < count; index++) {
		const next = points[(index + 1) % count];
		area += points[index].x * next.y - next.x * points[index].y;
	}
	if (Math.abs(area) < 1e-4) {
		return null;
	}
	const outwardSign = area >= 0 ? 1 : -1;
	const ring: LocalPoint[] = [];
	for (let index = 0; index < count; index++) {
		const previous = points[(index - 1 + count) % count];
		const current = points[index];
		const next = points[(index + 1) % count];
		const incoming = unitVector(previous, current);
		const outgoing = unitVector(current, next);
		if (!incoming || !outgoing) {
			return null;
		}
		const inNormal = { x: outwardSign * incoming.y, y: -outwardSign * incoming.x };
		const outNormal = { x: outwardSign * outgoing.y, y: -outwardSign * outgoing.x };
		const startAngle = Math.atan2(inNormal.y, inNormal.x);
		const endAngle = Math.atan2(outNormal.y, outNormal.x);
		let sweep = endAngle - startAngle;
		while (sweep > Math.PI) {
			sweep -= Math.PI * 2;
		}
		while (sweep < -Math.PI) {
			sweep += Math.PI * 2;
		}
		const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 12)));
		for (let step = 0; step <= steps; step++) {
			const angle = startAngle + (sweep * step) / steps;
			pushDistinct(ring, {
				x: current.x + distance * Math.cos(angle),
				y: current.y + distance * Math.sin(angle),
			});
		}
	}
	return ring.length >= 3 ? ring : null;
}

function unitVector(start: LocalPoint, end: LocalPoint): LocalPoint | null {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const length = Math.hypot(dx, dy);
	if (length < 1e-6) {
		return null;
	}
	return { x: dx / length, y: dy / length };
}

function pushDistinct(points: LocalPoint[], point: LocalPoint): void {
	const previous = points[points.length - 1];
	if (!previous || Math.hypot(previous.x - point.x, previous.y - point.y) > 1e-3) {
		points.push(point);
	}
}

function lastPosition(segments: CartesianRouteSegment[]): Cesium.Cartesian3 | null {
	for (let index = segments.length - 1; index >= 0; index--) {
		const positions = segments[index].positions;
		if (positions.length > 0) {
			return positions[positions.length - 1];
		}
	}
	return null;
}

function totalLength(segments: CartesianRouteSegment[]): number {
	let length = 0;
	for (const segment of segments) {
		for (let index = 1; index < segment.positions.length; index++) {
			length += Cesium.Cartesian3.distance(segment.positions[index - 1], segment.positions[index]);
		}
	}
	return length;
}

function isOverlap(value: number): boolean {
	return Number.isFinite(value) && value >= 0 && value < 100;
}
