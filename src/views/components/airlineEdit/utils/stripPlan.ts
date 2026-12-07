/**
 * 带状航线。中心线左右外扩成走廊，弓字航线沿中心线平行覆盖。
 * 字段来自司空 mappingStripInfo；航点不调用 libppe，按外扩距离和重叠率在本地生成。
 */
import * as Cesium from 'cesium';
import JSZip from 'jszip';
import { getDroneProfile, slopeLenses } from '@/wayline/aircraft.config.js';
import globeConfig from '../config/planarConfig';
import { getSelectedAircraft } from '../config/selectedAircraft';
import { StripFinish, StripVertex, stripConfig } from '../config/stripConfig';
import { roundPlanarRouteSegments } from './planarRouteTurn';

const MODEL: Record<string, string> = {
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

interface LocalPoint {
	x: number;
	y: number;
}

interface SurveyLens {
	id: string;
	label: string;
	wpmlLensIndex?: string;
	focalLengthMm: number;
	sensorWidthMm: number;
	sensorHeightMm: number;
	imageWidthPx: number;
	imageHeightPx: number;
	minShootIntervalSec: number;
	djiPayloadSubEnumValue?: number;
}

export interface StripRoutePoint {
	lng: number;
	lat: number;
}

export interface StripRoute {
	/** 拐点，导出和编号用。 */
	points: StripRoutePoint[];
	/** 倒圆角后的预览折线。 */
	preview: StripRoutePoint[];
	length: number;
	scanLength: number;
}

export interface StripPlan {
	centerLength: number;
	area: number;
	routes: StripRoute[];
	corridor: StripRoutePoint[];
	/** 每一段自己的走廊。直线切断处直角收口，拐角沿角平分线切开，外角各留半段圆弧。 */
	segments: StripRoutePoint[][];
	photoInterval: number;
	photoCount: number;
	durationSeconds: number;
	speed: number;
}

let lastPlan: { plan: StripPlan; altitude: number; takeoff: { lng: number; lat: number; altitude: number } } | null = null;

export function stripLenses(): SurveyLens[] {
	const aircraft = getSelectedAircraft();
	const model = MODEL[aircraft.id];
	const fromTable = model ? (slopeLenses(model) as SurveyLens[]) : [];
	if (fromTable.length) {
		return fromTable;
	}
	const wide = aircraft.wideCamera;
	return [
		{
			id: 'wide',
			label: '可见光',
			wpmlLensIndex: 'wide',
			focalLengthMm: wide.focalLengthMm,
			sensorWidthMm: wide.sensorWidthMm,
			sensorHeightMm: wide.sensorHeightMm,
			imageWidthPx: wide.imageWidthPx,
			imageHeightPx: wide.imageHeightPx,
			minShootIntervalSec: 0.7,
		},
	];
}

export function selectedStripLenses(): SurveyLens[] {
	const available = stripLenses();
	const selected = available.filter((lens) => stripConfig.lensIds.includes(lens.id));
	return selected.length ? selected : available.slice(0, 1);
}

/** cm/px = 航高(m) × 传感器宽(mm) / (焦距(mm) × 照片宽(px)) × 100。 */
export function stripGsdCm(lens: SurveyLens, height = stripConfig.flightHeight): number {
	return (height * lens.sensorWidthMm) / (lens.focalLengthMm * lens.imageWidthPx) * 100;
}

export function stripSpeedMax(): number {
	const model = MODEL[getSelectedAircraft().id];
	const profile = model ? getDroneProfile(model) : undefined;
	return Math.min(15, profile?.maxSpeed ?? 15);
}

export function clearStripExport(): void {
	lastPlan = null;
}

/** 只算走廊，不改规划结果。绘制过程中每一帧都会调用。 */
export function previewStripCorridor(vertices: StripVertex[]): StripRoutePoint[] {
	const center = dedupe(vertices);
	if (center.length < 2) {
		return [];
	}
	const frame = localFrame(center, false);
	return corridorRing(
		center.map((point) => frame.toLocal(point)),
		frame,
	);
}

export function planCurrentStrip(altitude: number): StripPlan | null {
	const center = dedupe(stripConfig.vertices);
	const lenses = selectedStripLenses();
	if (center.length < 2 || !lenses.length || stripConfig.flightHeight <= 0) {
		lastPlan = null;
		return null;
	}
	const spacing = Math.min(...lenses.map((lens) => lateralFootprint(lens) * (1 - stripConfig.sideOverlap / 100)));
	const photoInterval = Math.min(...lenses.map((lens) => alongFootprint(lens) * (1 - stripConfig.forwardOverlap / 100)));
	if (!(spacing > 0) || !(photoInterval > 0)) {
		lastPlan = null;
		return null;
	}
	const frame = localFrame(center);
	const local = center.map((point) => frame.toLocal(point));
	const chunks = splitPolyline(local, stripConfig.cuttingDistance);
	const routes = chunks
		.map((chunk) =>
			buildRoute(chunk, spacing, cornerNeighbor(chunk[0], local, 'start'), cornerNeighbor(chunk[chunk.length - 1], local, 'end')),
		)
		.filter((route) => route.points.length >= 2);
	if (!routes.length) {
		lastPlan = null;
		return null;
	}
	const corridor = corridorRing(local, frame);
	const length = routes.reduce((sum, route) => sum + route.length, 0) + connectorLength(routes);
	const scanLength = routes.reduce((sum, route) => sum + route.scanLength, 0);
	const intervalLimit = photoInterval / Math.max(...lenses.map((lens) => lens.minShootIntervalSec));
	const speed = Math.min(stripConfig.speed, stripSpeedMax(), intervalLimit);
	const photoCount = Math.max(1, Math.round(scanLength / photoInterval)) * lenses.length;
	const plan: StripPlan = {
		centerLength: polylineLength(local),
		area: Math.abs(shoelace(corridor.map((point) => frame.toLocal(point)))),
		routes,
		corridor,
		segments: chunks.map((chunk) =>
			corridorRing(chunk, frame, cornerNeighbor(chunk[0], local, 'start'), cornerNeighbor(chunk[chunk.length - 1], local, 'end')),
		),
		photoInterval,
		photoCount,
		durationSeconds: length / speed,
		speed,
	};
	lastPlan = { plan, altitude, takeoff: readTakeoff() };
	return plan;
}

export function formatStripDuration(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	return `${Math.floor(total / 60)} m ${total % 60} s`;
}

export async function exportCurrentStripKmz(): Promise<Blob> {
	if (!lastPlan || stripConfig.vertices.length < 2) {
		throw new Error('请设置参考起飞点并完成中心线绘制，再导出 KMZ。');
	}
	const aircraft = getSelectedAircraft();
	const lenses = selectedStripLenses();
	const { plan, altitude, takeoff: home } = lastPlan;
	const format = lenses.map((lens) => lens.wpmlLensIndex || lens.id).join(',');
	const payloadSub = lenses.some((lens) => lens.id === 'ir') ? 2 : (lenses[0]?.djiPayloadSubEnumValue ?? 0);
	const finish = FINISH[stripConfig.finish];
	const config = (withReference: boolean) =>
		missionConfig({
			withReference,
			home,
			finish,
			clearance: stripConfig.clearance,
			transitSpeed: stripConfig.transitSpeed,
			droneEnum: aircraft.droneEnumValue,
			droneSub: aircraft.droneSubEnumValue,
			payloadEnum: aircraft.payloadEnumValue,
			payloadSub,
		});
	const center = dedupe(stripConfig.vertices)
		.map((point) => `${point.lng},${point.lat},0`)
		.join(' ');
	const overlap = fields({ orthoCameraOverlapH: stripConfig.forwardOverlap, orthoCameraOverlapW: stripConfig.sideOverlap });
	const template = document(
		config(true),
		fields({
			templateType: 'mappingStrip',
			templateId: 0,
			waylineCoordinateSysParam: fields({
				coordinateMode: 'WGS84',
				heightMode: HEIGHT_MODE[stripConfig.heightMode],
				globalShootHeight: stripConfig.flightHeight,
			}),
			autoFlightSpeed: plan.speed,
			payloadParam: fields({
				payloadPositionIndex: 0,
				focusMode: 'firstPoint',
				meteringMode: 'average',
				imageFormat: format,
			}),
		}) +
			`<Placemark>${fields({
				caliFlightEnable: 0,
				elevationOptimizeEnable: stripConfig.elevationOptimize ? 1 : 0,
				singleLineEnable: stripConfig.singleLine ? 1 : 0,
				leftExtend: stripConfig.leftExtend,
				rightExtend: stripConfig.rightExtend,
				cuttingDistance: stripConfig.cuttingDistance,
				direction: stripConfig.direction,
				boundaryOptimEnable: stripConfig.boundaryOptimize ? 1 : 0,
				includeCenterEnable: stripConfig.includeCenter ? 1 : 0,
				shootType: stripConfig.shooting,
				efficiencyFlightModeEnable: 0,
				overlap,
			})}<LineString><coordinates>${center}</coordinates></LineString>${fields({
				ellipsoidHeight: altitude,
				height: stripConfig.flightHeight,
			})}</Placemark>`,
	);
	const folders = plan.routes.map((route, index) => waylineFolder(route, plan, altitude, format, index)).join('');
	const zip = new JSZip();
	zip.file('wpmz/template.kml', template);
	zip.file(
		'wpmz/waylines.wpml',
		`<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.6">
  <Document>${config(false)}${folders}</Document>
</kml>`,
	);
	return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })], {
		type: 'application/vnd.google-earth.kmz',
	});
}

function buildRoute(local: LocalPoint[], spacing: number, startNeighbor: LocalPoint | null, endNeighbor: LocalPoint | null): StripRoute {
	const lines = scanLines(local, spacing, startNeighbor, endNeighbor);
	const path: LocalPoint[] = [];
	let scanLength = 0;
	lines.forEach((line, index) => {
		const ordered = index % 2 === 0 ? line : [...line].reverse();
		scanLength += polylineLength(ordered);
		path.push(...ordered);
	});
	const preview = roundStripPath(path);
	if (stripConfig.elevationOptimize && !stripConfig.singleLine) {
		path.push(...local);
		preview.push(...local);
		scanLength += polylineLength(local);
	}
	const frame = currentFrame();
	return {
		points: path.map((point) => frame.toLngLat(point)),
		preview: preview.map((point) => frame.toLngLat(point)),
		length: polylineLength(path),
		scanLength,
	};
}

/** 地图预览用 10 米协调转弯，导出仍是拐点。 */
function roundStripPath(points: LocalPoint[]): LocalPoint[] {
	if (points.length < 3) {
		return points.map((point) => ({ ...point }));
	}
	try {
		const rounded = roundPlanarRouteSegments([{ type: 'scan', points }]);
		const preview: LocalPoint[] = [];
		for (const segment of rounded) {
			for (const point of segment.points) {
				const last = preview[preview.length - 1];
				if (last && Math.hypot(last.x - point.x, last.y - point.y) <= 1e-4) {
					continue;
				}
				preview.push(point);
			}
		}
		return preview.length >= 2 ? preview : points;
	} catch {
		return points;
	}
}

function scanLines(local: LocalPoint[], spacing: number, startNeighbor: LocalPoint | null, endNeighbor: LocalPoint | null): LocalPoint[][] {
	if (stripConfig.singleLine) {
		return [local.map((point) => ({ ...point }))];
	}
	if (stripConfig.direction === 90) {
		return perpendicularLines(local, spacing);
	}
	return scanOffsets().map((distance) => offsetChunk(local, distance, startNeighbor, endNeighbor));
}

function scanOffsets(): number[] {
	const left = stripConfig.leftExtend;
	const right = stripConfig.rightExtend;
	const width = left + right;
	const spacing = Math.min(
		...selectedStripLenses().map((lens) => lateralFootprint(lens) * (1 - stripConfig.sideOverlap / 100)),
	);
	const count = Math.max(1, Math.ceil(width / spacing));
	const start = -left + (width - (count - 1) * spacing) / 2;
	const offsets = Array.from({ length: count }, (_, index) => start + index * spacing);
	if (stripConfig.boundaryOptimize) {
		if (!offsets.some((value) => Math.abs(value + left) < 0.5)) {
			offsets.unshift(-left);
		}
		if (!offsets.some((value) => Math.abs(value - right) < 0.5)) {
			offsets.push(right);
		}
	}
	if (stripConfig.includeCenter && stripConfig.direction !== 90 && !offsets.some((value) => Math.abs(value) < 0.5)) {
		offsets.push(0);
	}
	return offsets;
}

function perpendicularLines(local: LocalPoint[], spacing: number): LocalPoint[][] {
	const lines: LocalPoint[][] = [];
	const total = polylineLength(local);
	for (let distance = 0; distance <= total + 1e-6; distance += spacing) {
		const station = pointAlong(local, Math.min(distance, total));
		if (!station) {
			continue;
		}
		lines.push([
			{
				x: station.point.x - station.normal.x * stripConfig.leftExtend,
				y: station.point.y - station.normal.y * stripConfig.leftExtend,
			},
			{
				x: station.point.x + station.normal.x * stripConfig.rightExtend,
				y: station.point.y + station.normal.y * stripConfig.rightExtend,
			},
		]);
	}
	return lines;
}

function corridorRing(local: LocalPoint[], frame: Frame, startNeighbor: LocalPoint | null = null, endNeighbor: LocalPoint | null = null): StripRoutePoint[] {
	const left = offsetChunk(local, stripConfig.leftExtend, startNeighbor, endNeighbor);
	const right = offsetChunk(local, -stripConfig.rightExtend, startNeighbor, endNeighbor);
	return [...left, ...right.reverse()].map((point) => frame.toLngLat(point));
}

/**
 * 段端点落在中心线拐点上时，和邻边做平行曲线，但只取到角平分线。
 * 外角是半段圆弧，内角收到斜接尖。直线切断处没有邻边，保持直角。
 */
function cornerNeighbor(point: LocalPoint, vertices: LocalPoint[], side: 'start' | 'end'): LocalPoint | null {
	for (let index = 1; index < vertices.length - 1; index++) {
		if (Math.hypot(point.x - vertices[index].x, point.y - vertices[index].y) > 0.05) {
			continue;
		}
		const incoming = edgeNormal(vertices[index - 1], vertices[index]);
		const outgoing = edgeNormal(vertices[index], vertices[index + 1]);
		const turn = incoming.x * outgoing.y - incoming.y * outgoing.x;
		if (Math.abs(turn) < 0.05) {
			return null;
		}
		return side === 'end' ? vertices[index + 1] : vertices[index - 1];
	}
	return null;
}

function offsetChunk(points: LocalPoint[], distance: number, startNeighbor: LocalPoint | null, endNeighbor: LocalPoint | null): LocalPoint[] {
	const line = offsetPolyline(points, distance);
	if (distance === 0 || points.length < 2) {
		return line;
	}
	if (endNeighbor) {
		joinEndpoint(line, points[points.length - 2], points[points.length - 1], endNeighbor, distance, 'end');
	}
	if (startNeighbor) {
		joinEndpoint(line, startNeighbor, points[0], points[1], distance, 'start');
	}
	return line;
}

function joinEndpoint(line: LocalPoint[], before: LocalPoint, vertex: LocalPoint, after: LocalPoint, distance: number, side: 'start' | 'end'): void {
	const incomingNormal = edgeNormal(before, vertex);
	const outgoingNormal = edgeNormal(vertex, after);
	const incoming = shift(vertex, incomingNormal, distance);
	const outgoing = shift(vertex, outgoingNormal, distance);
	const radius = Math.abs(distance);
	if (isOutside(incomingNormal, outgoingNormal, distance)) {
		if (side === 'end') {
			for (const point of arcSpan(vertex, incoming, outgoing, radius, 0, 0.5)) {
				pushDistinct(line, point);
			}
			return;
		}
		const middle = pointOnArc(vertex, incoming, outgoing, radius, 0.5);
		const arc = arcSpan(vertex, incoming, outgoing, radius, 0.5, 1);
		line.splice(0, 1, middle, ...arc);
		return;
	}
	const miter = miterPoint(vertex, incomingNormal, outgoingNormal, distance);
	if (side === 'end') {
		line[line.length - 1] = miter;
	} else {
		line[0] = miter;
	}
}

function edgeNormal(from: LocalPoint, to: LocalPoint): LocalPoint {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const length = Math.hypot(dx, dy) || 1;
	return { x: -dy / length, y: dx / length };
}

function shift(point: LocalPoint, normal: LocalPoint, distance: number): LocalPoint {
	return { x: point.x + normal.x * distance, y: point.y + normal.y * distance };
}

function isOutside(incoming: LocalPoint, outgoing: LocalPoint, distance: number): boolean {
	const turn = incoming.x * outgoing.y - incoming.y * outgoing.x;
	return turn * distance < 0;
}

function turnAngles(from: LocalPoint, center: LocalPoint, to: LocalPoint): { start: number; delta: number } | null {
	const start = Math.atan2(from.y - center.y, from.x - center.x);
	const end = Math.atan2(to.y - center.y, to.x - center.x);
	let delta = end - start;
	while (delta > Math.PI) {
		delta -= Math.PI * 2;
	}
	while (delta < -Math.PI) {
		delta += Math.PI * 2;
	}
	if (Math.abs(delta) < 0.02) {
		return null;
	}
	return { start, delta };
}

function pointOnArc(center: LocalPoint, from: LocalPoint, to: LocalPoint, radius: number, ratio: number): LocalPoint {
	const angles = turnAngles(from, center, to);
	if (!angles || radius < 0.05) {
		return { ...to };
	}
	const angle = angles.start + angles.delta * ratio;
	return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
}

function arcSpan(center: LocalPoint, from: LocalPoint, to: LocalPoint, radius: number, fromRatio: number, toRatio: number): LocalPoint[] {
	const angles = turnAngles(from, center, to);
	if (!angles || radius < 0.05) {
		return [];
	}
	const span = angles.delta * (toRatio - fromRatio);
	const step = Math.min((10 * Math.PI) / 180, 1 / radius);
	const count = Math.max(1, Math.ceil(Math.abs(span) / step));
	const fromAngle = angles.start + angles.delta * fromRatio;
	const points: LocalPoint[] = [];
	for (let index = 1; index <= count; index++) {
		const angle = fromAngle + span * (index / count);
		points.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
	}
	return points;
}

function offsetPolyline(points: LocalPoint[], distance: number): LocalPoint[] {
	if (points.length < 2 || distance === 0) {
		return points.map((point) => ({ ...point }));
	}
	const normals: LocalPoint[] = [];
	for (let index = 0; index < points.length - 1; index++) {
		const dx = points[index + 1].x - points[index].x;
		const dy = points[index + 1].y - points[index].y;
		const length = Math.hypot(dx, dy) || 1;
		normals.push({ x: -dy / length, y: dx / length });
	}
	const shifted = (index: number, normalIndex: number) => ({
		x: points[index].x + normals[normalIndex].x * distance,
		y: points[index].y + normals[normalIndex].y * distance,
	});
	const result: LocalPoint[] = [shifted(0, 0)];
	for (let index = 1; index < points.length - 1; index++) {
		const incoming = shifted(index, index - 1);
		const outgoing = shifted(index, index);
		const turn = normals[index - 1].x * normals[index].y - normals[index - 1].y * normals[index].x;
		const outside = turn * distance < 0;
		if (outside) {
			pushDistinct(result, incoming);
			for (const point of roundJoin(points[index], incoming, outgoing, Math.abs(distance))) {
				pushDistinct(result, point);
			}
		} else {
			pushDistinct(result, miterPoint(points[index], normals[index - 1], normals[index], distance));
		}
	}
	pushDistinct(result, shifted(points.length - 1, normals.length - 1));
	return result;
}

function miterPoint(point: LocalPoint, previous: LocalPoint, next: LocalPoint, distance: number): LocalPoint {
	const combined = { x: previous.x + next.x, y: previous.y + next.y };
	const magnitude = Math.hypot(combined.x, combined.y);
	if (magnitude < 0.25) {
		return { x: point.x + next.x * distance, y: point.y + next.y * distance };
	}
	const scale = (2 * distance) / (magnitude * magnitude);
	const offset = { x: combined.x * scale, y: combined.y * scale };
	const limit = Math.abs(distance) * 4;
	const miter = Math.hypot(offset.x, offset.y);
	if (miter > limit) {
		const shrink = limit / miter;
		offset.x *= shrink;
		offset.y *= shrink;
	}
	return { x: point.x + offset.x, y: point.y + offset.y };
}

/** 拐角按平行曲线倒圆，半径就是这条航线的外扩距离。 */
function roundJoin(center: LocalPoint, from: LocalPoint, to: LocalPoint, radius: number): LocalPoint[] {
	if (radius < 0.05) {
		return [to];
	}
	const start = Math.atan2(from.y - center.y, from.x - center.x);
	const end = Math.atan2(to.y - center.y, to.x - center.x);
	let delta = end - start;
	while (delta > Math.PI) {
		delta -= Math.PI * 2;
	}
	while (delta < -Math.PI) {
		delta += Math.PI * 2;
	}
	if (Math.abs(delta) < 0.02) {
		return [to];
	}
	const step = Math.min((10 * Math.PI) / 180, 1 / radius);
	const count = Math.max(1, Math.ceil(Math.abs(delta) / step));
	const points: LocalPoint[] = [];
	for (let index = 1; index <= count; index++) {
		const angle = start + delta * (index / count);
		points.push({
			x: center.x + radius * Math.cos(angle),
			y: center.y + radius * Math.sin(angle),
		});
	}
	return points;
}

function pushDistinct(points: LocalPoint[], point: LocalPoint): void {
	const last = points[points.length - 1];
	if (last && Math.hypot(last.x - point.x, last.y - point.y) <= 0.05) {
		return;
	}
	points.push(point);
}

/**
 * 一条直边长过切割距离时，等分成 ceil(长度/切割距离) 段。
 * 短边能放进当前这段就留在一起，拐角仍在同一段里。
 */
function splitPolyline(points: LocalPoint[], maxLength: number): LocalPoint[][] {
	if (points.length < 2 || !(maxLength > 0)) {
		return [points];
	}
	const parts: LocalPoint[][] = [];
	let current: LocalPoint[] = [points[0]];
	let currentLength = 0;
	const pushCurrent = () => {
		if (current.length >= 2) {
			parts.push(current);
		}
	};
	for (let index = 1; index < points.length; index++) {
		const start = points[index - 1];
		const end = points[index];
		const edge = Math.hypot(end.x - start.x, end.y - start.y);
		if (edge > maxLength) {
			pushCurrent();
			const count = Math.ceil(edge / maxLength);
			for (let piece = 0; piece < count; piece++) {
				parts.push([interpolate(start, end, piece / count), interpolate(start, end, (piece + 1) / count)]);
			}
			current = [end];
			currentLength = 0;
			continue;
		}
		if (current.length >= 2 && currentLength + edge > maxLength) {
			pushCurrent();
			current = [start];
			currentLength = 0;
		}
		current.push(end);
		currentLength += edge;
	}
	pushCurrent();
	return parts.length ? parts : [points];
}

function interpolate(start: LocalPoint, end: LocalPoint, ratio: number): LocalPoint {
	return { x: start.x + (end.x - start.x) * ratio, y: start.y + (end.y - start.y) * ratio };
}

/** 每段都顺着中心线飞到下游切断处，和下一段起点之间只留一条短连接。 */
function connectorLength(routes: StripRoute[]): number {
	const frame = currentFrame();
	let length = 0;
	for (let index = 1; index < routes.length; index++) {
		const previous = routes[index - 1].points[routes[index - 1].points.length - 1];
		const next = routes[index].points[0];
		if (!previous || !next) {
			continue;
		}
		const from = frame.toLocal(previous);
		const to = frame.toLocal(next);
		length += Math.hypot(from.x - to.x, from.y - to.y);
	}
	return length;
}

function pointAlong(points: LocalPoint[], distance: number): { point: LocalPoint; normal: LocalPoint } | null {
	let walked = 0;
	for (let index = 1; index < points.length; index++) {
		const start = points[index - 1];
		const end = points[index];
		const dx = end.x - start.x;
		const dy = end.y - start.y;
		const length = Math.hypot(dx, dy) || 1;
		if (walked + length >= distance || index === points.length - 1) {
			const ratio = Math.min(1, Math.max(0, (distance - walked) / length));
			return {
				point: { x: start.x + dx * ratio, y: start.y + dy * ratio },
				normal: { x: -dy / length, y: dx / length },
			};
		}
		walked += length;
	}
	return null;
}

function polylineLength(points: LocalPoint[]): number {
	let length = 0;
	for (let index = 1; index < points.length; index++) {
		length += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
	}
	return length;
}

function shoelace(points: LocalPoint[]): number {
	let area = 0;
	for (let index = 0; index < points.length; index++) {
		const next = points[(index + 1) % points.length];
		area += points[index].x * next.y - next.x * points[index].y;
	}
	return area / 2;
}

function lateralFootprint(lens: SurveyLens): number {
	return (stripConfig.flightHeight * lens.sensorWidthMm) / lens.focalLengthMm;
}

function alongFootprint(lens: SurveyLens): number {
	return (stripConfig.flightHeight * lens.sensorHeightMm) / lens.focalLengthMm;
}

function dedupe(points: StripVertex[]): StripVertex[] {
	const result: StripVertex[] = [];
	for (const point of points) {
		const previous = result[result.length - 1];
		if (previous && Math.abs(previous.lng - point.lng) < 1e-8 && Math.abs(previous.lat - point.lat) < 1e-8) {
			continue;
		}
		result.push(point);
	}
	return result;
}

interface Frame {
	toLocal: (point: StripRoutePoint) => LocalPoint;
	toLngLat: (point: LocalPoint) => StripRoutePoint;
}

let activeFrame: Frame | null = null;

function currentFrame(): Frame {
	if (!activeFrame) {
		throw new Error('带状航线坐标尚未建立');
	}
	return activeFrame;
}

function localFrame(points: StripVertex[], bind = true): Frame {
	const origin = points[0];
	const latScale = 111320;
	const lngScale = 111320 * Math.cos((origin.lat * Math.PI) / 180);
	const frame: Frame = {
		toLocal: (point) => ({ x: (point.lng - origin.lng) * lngScale, y: (point.lat - origin.lat) * latScale }),
		toLngLat: (point) => ({ lng: origin.lng + point.x / lngScale, lat: origin.lat + point.y / latScale }),
	};
	if (bind) {
		activeFrame = frame;
	}
	return frame;
}

function readTakeoff(): { lng: number; lat: number; altitude: number } {
	const position = globeConfig.flyPosition;
	if (!position) {
		const first = stripConfig.vertices[0];
		return { lng: first?.lng ?? 0, lat: first?.lat ?? 0, altitude: 0 };
	}
	const cartographic = Cesium.Cartographic.fromCartesian(position);
	return {
		lng: Cesium.Math.toDegrees(cartographic.longitude),
		lat: Cesium.Math.toDegrees(cartographic.latitude),
		altitude: cartographic.height,
	};
}

const FINISH: Record<StripFinish, string> = {
	goHome: 'goHome',
	gotoFirstWaypoint: 'gotoFirstWaypoint',
	noAction: 'noAction',
	autoLand: 'autoLand',
};

const HEIGHT_MODE = {
	absolute: 'EGM96',
	relative: 'relativeToStartPoint',
	agl: 'aboveGroundLevel',
};

function field(name: string, value: string | number): string {
	return `<wpml:${name}>${value}</wpml:${name}>`;
}

function fields(values: Record<string, string | number>): string {
	return Object.entries(values)
		.map(([name, value]) => field(name, value))
		.join('');
}

function documentXml(config: string, folder: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.6">
  <Document>${config}<Folder>${folder}</Folder></Document>
</kml>`;
}

const document = documentXml;

function missionConfig(input: {
	withReference: boolean;
	home: { lng: number; lat: number; altitude: number };
	finish: string;
	clearance: number;
	transitSpeed: number;
	droneEnum: number;
	droneSub: number;
	payloadEnum: number;
	payloadSub: number;
}): string {
	const reference = input.withReference
		? fields({
				takeOffRefPoint: `${input.home.lat},${input.home.lng},${input.home.altitude}`,
				takeOffRefPointAGLHeight: 0,
			})
		: '';
	return (
		field(
			'missionConfig',
			fields({
				flyToWaylineMode: stripConfig.climb === 'inclined' ? 'pointToPoint' : 'safely',
				finishAction: input.finish,
				exitOnRCLost: 'goContinue',
				executeRCLostAction: 'goBack',
				takeOffSecurityHeight: input.clearance,
			}) +
				reference +
				fields({
					globalTransitionalSpeed: input.transitSpeed,
					globalRTHHeight: Math.max(100, input.clearance),
					droneInfo: fields({ droneEnumValue: input.droneEnum, droneSubEnumValue: input.droneSub }),
					payloadInfo: fields({
						payloadEnumValue: input.payloadEnum,
						payloadSubEnumValue: input.payloadSub,
						payloadPositionIndex: 0,
					}),
				}),
		)
	);
}

function waylineFolder(route: StripRoute, plan: StripPlan, altitude: number, format: string, index: number): string {
	const last = route.points.length - 1;
	const timed = stripConfig.shooting === 'time';
	const interval = timed ? plan.photoInterval / plan.speed : plan.photoInterval;
	const trigger = timed ? 'multipleTiming' : 'multipleDistance';
	const actionName = timed ? 'startTimeLapse' : 'takePhoto';
	const placemarks = route.points
		.map((point, pointIndex) => {
			const actions =
				pointIndex === 0
					? field(
							'actionGroup',
							fields({
								actionGroupId: 0,
								actionGroupStartIndex: 0,
								actionGroupEndIndex: last,
								actionGroupMode: 'sequence',
								actionTrigger: field('actionTriggerType', trigger) + field('actionTriggerParam', interval),
							}) +
								field(
									'action',
									fields({
										actionId: 0,
										actionActuatorFunc: actionName,
										actionActuatorFuncParam: fields({
											payloadPositionIndex: 0,
											payloadLensIndex: format,
											minShootInterval: timed ? interval : 0,
										}),
									}),
								),
						)
					: '';
			return `<Placemark><Point><coordinates>${point.lng},${point.lat}</coordinates></Point>${fields({
				index: pointIndex,
				executeHeight: altitude,
				waypointSpeed: plan.speed,
				useStraightLine: 1,
			})}${actions}</Placemark>`;
		})
		.join('');
	return `<Folder>${fields({
		templateId: 0,
		waylineId: index,
		distance: route.length,
		duration: route.length / plan.speed,
		autoFlightSpeed: plan.speed,
		executeHeightMode: 'WGS84',
	})}${placemarks}</Folder>`;
}
