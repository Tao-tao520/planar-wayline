/**
 * 斜面测区：先点基准线两端，再移动鼠标调整角度和高度，单击确认。
 * 交互文案来自司空 draw_facade_tips1 / draw_facade_tips2。航线和坐标轴用 wayline-sdk。
 */
import * as Cesium from 'cesium';
import { watch, WatchStopHandle } from 'vue';
import { createInclinedAxes } from '@wayline/core/inclinedAxes.js';
import { inclinedRectangle } from '@wayline/useSlope.js';
import globeConfig from '../config/planarConfig';
import { slopeConfig, SlopeVertex } from '../config/slopeConfig';
import { drawFlyStartLine, drawStartPoint, setStartPointCursor } from './planarLine';
import { clearSlopeExport, ensureSlopeDistance, planCurrentSlope, useWaylineCesium } from './slopePlan';

const FILL = Cesium.Color.DODGERBLUE.withAlpha(0.22);
const EDGE = Cesium.Color.DODGERBLUE;

export class SlopeMapController {
	private viewer: Cesium.Viewer;
	private dataSource: Cesium.CustomDataSource;
	private handler: Cesium.ScreenSpaceEventHandler;
	private axes: ReturnType<typeof createInclinedAxes>;
	private stopWatch: WatchStopHandle;
	private onDelete: (position: Cesium.Cartesian2) => void;
	private onRoute: (ready: boolean) => void;
	private onTakeoff: (position: Cesium.Cartesian3) => void;
	private baseline: Cesium.Cartesian3[] = [];
	private preview: Cesium.Cartesian3[] | null = null;
	private faceEntities: Cesium.Entity[] = [];
	private outlineEntity: Cesium.Entity | null = null;
	private fillEntity: Cesium.Entity | null = null;
	private surface = { ring: [] as Cesium.Cartesian3[], fill: [] as Cesium.Cartesian3[] };
	private guideGeom = {
		show: false,
		ray: [] as Cesium.Cartesian3[],
		arc: [] as Cesium.Cartesian3[],
		text: '',
		at: Cesium.Cartesian3.ZERO,
	};
	private guideEntities: Cesium.Entity[] = [];
	private dropLines: Cesium.Cartesian3[][] = [[], [], [], []];
	private dropEntities: Cesium.Entity[] = [];
	private routeEntity: Cesium.Entity | null = null;
	private pendingPointer: Cesium.Cartesian2 | null = null;
	private pointerQueued = false;
	private shift = false;
	private drag: { axis: 'east' | 'north' | 'up'; kind: 'rotate' | 'translate'; direction: { x: number; y: number } } | null = null;
	private dragAxis: Cesium.Cartesian3 | null = null;
	private liveCorners: Cesium.Cartesian3[] | null = null;
	private faceCorners: Cesium.Cartesian3[] | null = null;
	private adjusting = false;
	private normalHint: Cesium.Cartesian3 | null = null;
	private tangentHint: Cesium.Cartesian3 | null = null;
	/** 调节器的朝向。旋转时绕它自己的轴转，不再按测区重新取水平方向。 */
	private gizmoFrame: Cesium.Matrix4 | null = null;
	private takeoffCursorOn = false;
	/** 完成后默认在编辑。点测区外退出，只留测区和航线。 */
	private editing = true;
	private ignoreClickUntil = 0;
	private stretch: { angle: number; width: number; end: Cesium.Cartesian3; raised: Cesium.Cartesian3; across: Cesium.Cartesian3 } | null = null;
	private lastX: number | undefined;
	private lastY: number | undefined;
	private routeEnds: [Cesium.Cartesian3, Cesium.Cartesian3] | null = null;
	private keydown: (event: KeyboardEvent) => void;
	private keyup: (event: KeyboardEvent) => void;

	constructor(
		viewer: Cesium.Viewer,
		onDelete: (position: Cesium.Cartesian2) => void,
		onRoute: (ready: boolean) => void,
		onTakeoff: (position: Cesium.Cartesian3) => void,
	) {
		useWaylineCesium(Cesium);
		ensureSlopeDistance();
		this.viewer = viewer;
		this.onDelete = onDelete;
		this.onRoute = onRoute;
		this.onTakeoff = onTakeoff;
		this.dataSource = new Cesium.CustomDataSource('slopeDataSource');
		void viewer.dataSources.add(this.dataSource);
		this.axes = createInclinedAxes(viewer);
		this.handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
		this.keydown = (event) => {
			this.shift = event.shiftKey;
			if (event.key === 'Escape') {
				this.cancelDraft();
			}
		};
		this.keyup = (event) => {
			this.shift = event.shiftKey;
		};
		window.addEventListener('keydown', this.keydown);
		window.addEventListener('keyup', this.keyup);
		this.bindMap();
		this.stopWatch = watch(
			() => [
				slopeConfig.distance,
				slopeConfig.direction,
				slopeConfig.climb,
				slopeConfig.clearance,
				slopeConfig.speed,
				slopeConfig.transitSpeed,
				slopeConfig.sideOverlap,
				slopeConfig.forwardOverlap,
				slopeConfig.shooting,
				slopeConfig.finish,
				slopeConfig.lensIds.join(','),
				slopeConfig.east,
				slopeConfig.north,
				slopeConfig.up,
				slopeConfig.x,
				slopeConfig.y,
				slopeConfig.z,
				slopeConfig.routeSign,
				slopeConfig.flip,
				slopeConfig.reversePath,
				slopeConfig.vertices.map((point) => `${point.lng.toFixed(7)},${point.lat.toFixed(7)},${point.altitude.toFixed(2)}`).join('|'),
				globeConfig.isSetTakeoffPoint,
				globeConfig.flyPosition ? `${globeConfig.flyPosition.x},${globeConfig.flyPosition.y},${globeConfig.flyPosition.z}` : '',
			],
			() => {
				if (this.adjusting) {
					return;
				}
				this.publishTip();
				if (slopeConfig.stage === 'done') {
					this.replan();
				}
			},
		);
		this.publishTip();
	}

	beginBaseline(): void {
		this.baseline = [];
		this.preview = null;
		this.stretch = null;
		this.faceCorners = null;
		this.gizmoFrame = null;
		this.editing = true;
		this.normalHint = null;
		this.tangentHint = null;
		slopeConfig.stage = 'baseline';
		slopeConfig.vertices = [];
		slopeConfig.routeSign = null;
		slopeConfig.flip = false;
		slopeConfig.pickingStart = false;
		slopeConfig.planError = '';
		slopeConfig.area = 0;
		slopeConfig.lineLength = 0;
		slopeConfig.photoCount = 0;
		slopeConfig.flyTime = '0 m 0 s';
		this.clearRoute();
		this.clearFace();
		this.publishTip();
		this.onRoute(false);
	}

	suspend(): void {
		this.handler.destroy();
	}

	resume(): void {
		if (this.handler.isDestroyed()) {
			this.handler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);
			this.bindMap();
		}
	}

	destroy(): void {
		this.stopWatch();
		window.removeEventListener('keydown', this.keydown);
		window.removeEventListener('keyup', this.keyup);
		if (!this.handler.isDestroyed()) {
			this.handler.destroy();
		}
		this.clearRoute();
		this.syncTakeoffCursor(false);
		this.axes.destroy();
		void this.viewer.dataSources.remove(this.dataSource, true);
		slopeConfig.tip = '';
		slopeConfig.shiftTip = '';
		clearSlopeExport();
		this.onRoute(false);
	}

	private bindMap(): void {
		this.handler.setInputAction((click: { position: Cesium.Cartesian2 }) => this.onLeftClick(click.position), Cesium.ScreenSpaceEventType.LEFT_CLICK);
		this.handler.setInputAction((move: { endPosition: Cesium.Cartesian2 }) => this.onMove(move.endPosition), Cesium.ScreenSpaceEventType.MOUSE_MOVE);
		this.handler.setInputAction((click: { position: Cesium.Cartesian2 }) => this.onRightClick(click.position), Cesium.ScreenSpaceEventType.RIGHT_CLICK);
		this.handler.setInputAction((down: { position: Cesium.Cartesian2 }) => this.onLeftDown(down.position), Cesium.ScreenSpaceEventType.LEFT_DOWN);
		this.handler.setInputAction(() => this.onLeftUp(), Cesium.ScreenSpaceEventType.LEFT_UP);
	}

	private onLeftClick(position: Cesium.Cartesian2): void {
		if (this.drag) {
			return;
		}
		if (!globeConfig.isSetTakeoffPoint) {
			this.placeTakeoff(position);
			return;
		}
		if (slopeConfig.pickingStart && slopeConfig.stage === 'done') {
			this.pickStart(position);
			return;
		}
		if (slopeConfig.stage === 'done') {
			if (performance.now() < this.ignoreClickUntil) {
				return;
			}
			if (this.axes.pick(position)) {
				return;
			}
			this.setEditing(this.hitSurvey(position));
			return;
		}
		const ground = this.pickGround(position);
		if (!ground) {
			return;
		}
		if (this.baseline.length === 0) {
			this.baseline = [ground];
			this.redrawFace(this.baseline);
			this.publishTip();
			return;
		}
		if (this.baseline.length === 1) {
			if (Cesium.Cartesian3.distance(this.baseline[0], ground) < 1) {
				return;
			}
			this.baseline = [this.baseline[0], ground];
			slopeConfig.stage = 'height';
			this.redrawFace(this.baseline, false);
			this.publishTip();
			return;
		}
		if (!this.preview || this.preview.length !== 4) {
			return;
		}
		this.stretch = null;
		this.editing = true;
		slopeConfig.vertices = this.preview.map((point) => toVertex(point));
		slopeConfig.stage = 'done';
		slopeConfig.pickingStart = false;
		this.baseline = [];
		this.publishTip();
		this.replan();
	}

	private onMove(position: Cesium.Cartesian2): void {
		if (!this.pendingPointer) {
			this.pendingPointer = new Cesium.Cartesian2();
		}
		this.pendingPointer.x = position.x;
		this.pendingPointer.y = position.y;
		if (this.pointerQueued) {
			return;
		}
		this.pointerQueued = true;
		requestAnimationFrame(() => {
			this.pointerQueued = false;
			if (this.pendingPointer) {
				this.flushPointer(this.pendingPointer);
			}
		});
	}

	/** 一帧只跟手更新一次测区。航线留到单击确认或松开调节器之后再算。 */
	private flushPointer(position: Cesium.Cartesian2): void {
		if (this.drag) {
			this.applyDrag(position);
			return;
		}
		if (slopeConfig.stage === 'done') {
			this.axes.hover(this.axes.pick(position));
			return;
		}
		if (slopeConfig.stage === 'baseline' && this.baseline.length === 1) {
			const ground = this.pickGround(position);
			this.redrawFace(ground ? [this.baseline[0], ground] : this.baseline);
			return;
		}
		if (slopeConfig.stage !== 'height' || this.baseline.length !== 2) {
			return;
		}
		const rectangle = this.rectangleFromPointer(position);
		if (!rectangle) {
			return;
		}
		this.preview = rectangle;
		this.redrawFace(rectangle);
	}

	private placeTakeoff(position: Cesium.Cartesian2): void {
		const ground = this.pickGround(position);
		if (!ground) {
			return;
		}
		drawFlyStartLine(this.viewer, ground);
		const cartographic = Cesium.Cartographic.fromCartesian(ground);
		const height = this.viewer.scene.globe.getHeight(cartographic) || 0;
		const fly = Cesium.Cartesian3.fromDegrees(Cesium.Math.toDegrees(cartographic.longitude), Cesium.Math.toDegrees(cartographic.latitude), height);
		globeConfig.flyPosition = fly;
		this.onTakeoff(fly);
		this.publishTip();
	}

	private onRightClick(position: Cesium.Cartesian2): void {
		if (slopeConfig.stage !== 'done') {
			return;
		}
		const picked = this.viewer.scene.pick(position) as { id?: Cesium.Entity } | undefined;
		if (picked?.id?.name === 'slope-face') {
			this.onDelete(position);
		}
	}

	/** 导入的斜面直接进入查看：不画角点、不显示调节器，也不再接着点选测区。 */
	viewFinished(): void {
		this.baseline = [];
		this.preview = null;
		this.stretch = null;
		this.gizmoFrame = null;
		this.editing = false;
		this.axes.hover(undefined);
		this.axes.setFrame();
		slopeConfig.stage = 'done';
		slopeConfig.pickingStart = false;
		this.replan();
	}

	private setEditing(editing: boolean): void {
		if (this.editing === editing) {
			return;
		}
		this.editing = editing;
		if (!editing) {
			this.axes.hover(undefined);
			this.axes.setFrame();
		}
		if (this.faceCorners) {
			this.redrawFace(this.faceCorners, true);
			if (editing) {
				this.placeGizmo(this.faceCorners);
			}
		}
	}

	private hitSurvey(position: Cesium.Cartesian2): boolean {
		const picked = this.viewer.scene.drillPick(position) as { id?: Cesium.Entity }[];
		return picked.some((item) => {
			const entity = item?.id;
			return !!entity && (entity.name === 'slope-face' || this.faceEntities.includes(entity));
		});
	}

	private onLeftDown(position: Cesium.Cartesian2): void {
		if (slopeConfig.stage !== 'done' || !this.editing || !this.faceCorners) {
			return;
		}
		const handle = this.axes.pick(position);
		if (!handle) {
			return;
		}
		if (!this.gizmoFrame) {
			this.gizmoFrame = this.faceFrame(this.faceCorners);
		}
		this.drag = handle;
		this.dragAxis = this.axisVector(handle.axis, this.gizmoFrame);
		this.liveCorners = this.faceCorners.map((point) => Cesium.Cartesian3.clone(point));
		this.adjusting = true;
		this.clearRouteLine();
		this.onRoute(false);
		this.axes.hover(handle);
		this.lastX = position.x;
		this.lastY = position.y;
		this.viewer.scene.screenSpaceCameraController.enableRotate = false;
	}

	private onLeftUp(): void {
		if (this.drag && this.pendingPointer) {
			this.flushPointer(this.pendingPointer);
		}
		if (!this.drag || !this.liveCorners) {
			return;
		}
		this.ignoreClickUntil = performance.now() + 80;
		const corners = this.liveCorners;
		this.drag = null;
		this.dragAxis = null;
		this.liveCorners = null;
		this.lastX = undefined;
		this.lastY = undefined;
		this.axes.hover(undefined);
		this.viewer.scene.screenSpaceCameraController.enableRotate = true;
		slopeConfig.east = 0;
		slopeConfig.north = 0;
		slopeConfig.up = 0;
		slopeConfig.x = 0;
		slopeConfig.y = 0;
		slopeConfig.z = 0;
		this.adjusting = false;
		slopeConfig.vertices = corners.map((point) => toVertex(point));
	}

	private applyDrag(position: Cesium.Cartesian2): void {
		const frame = this.gizmoFrame;
		if (!this.drag || !this.dragAxis || !this.liveCorners || !frame || this.lastX === undefined || this.lastY === undefined) {
			return;
		}
		const dx = position.x - this.lastX;
		const dy = position.y - this.lastY;
		this.lastX = position.x;
		this.lastY = position.y;
		const center = average(this.liveCorners);
		const rotation = Cesium.Matrix4.getMatrix3(frame, new Cesium.Matrix3());
		if (this.drag.kind === 'translate') {
			const along = dx * this.drag.direction.x + dy * this.drag.direction.y;
			const shift = Cesium.Cartesian3.multiplyByScalar(this.dragAxis, along * this.metersPerPixel(center), new Cesium.Cartesian3());
			this.liveCorners = this.liveCorners.map((point) => Cesium.Cartesian3.add(point, shift, new Cesium.Cartesian3()));
			this.gizmoFrame = Cesium.Matrix4.fromRotationTranslation(rotation, Cesium.Cartesian3.add(center, shift, new Cesium.Cartesian3()));
		} else {
			const turn = dx * -this.drag.direction.y + dy * this.drag.direction.x;
			const spin = Cesium.Matrix3.fromQuaternion(Cesium.Quaternion.fromAxisAngle(this.dragAxis, turn * 0.006));
			this.liveCorners = this.liveCorners.map((point) => {
				const offset = Cesium.Cartesian3.subtract(point, center, new Cesium.Cartesian3());
				return Cesium.Cartesian3.add(center, Cesium.Matrix3.multiplyByVector(spin, offset, new Cesium.Cartesian3()), new Cesium.Cartesian3());
			});
			this.gizmoFrame = Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.multiply(spin, rotation, new Cesium.Matrix3()), center);
		}
		this.redrawFace(this.liveCorners, true);
		this.axes.setFrame(this.gizmoFrame);
	}

	private rectangleFromPointer(position: Cesium.Cartesian2): Cesium.Cartesian3[] | null {
		const [start, end] = this.baseline;
		const axis = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(end, start, new Cesium.Cartesian3()), new Cesium.Cartesian3());
		const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(start);
		let across = Cesium.Cartesian3.cross(axis, up, new Cesium.Cartesian3());
		if (Cesium.Cartesian3.magnitude(across) < 1e-6) {
			across = Cesium.Cartesian3.cross(axis, Cesium.Cartesian3.mostOrthogonalAxis(axis, new Cesium.Cartesian3()), across);
		}
		Cesium.Cartesian3.normalize(across, across);
		const raised = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(across, axis, new Cesium.Cartesian3()), new Cesium.Cartesian3());
		const components = this.faceComponents(position, end, axis, raised, across);
		if (!components) {
			return null;
		}
		let angle = Math.atan2(components.across, components.raised);
		const width = Math.hypot(components.raised, components.across);
		if (width < 1) {
			return null;
		}
		if (this.shift) {
			angle = Math.round((angle * 180) / Math.PI) * (Math.PI / 180);
		}
		this.stretch = { angle, width, end, raised, across };
		return inclinedRectangle(start, end, angle, width) as Cesium.Cartesian3[];
	}

	/**
	 * 第二个基准点所在、垂直于基准线的平面上取落点，顶角就停在鼠标射线上。
	 * 射线贴着平面滑过时改用屏幕分解，避免交点被甩到很远。
	 */
	private faceComponents(
		position: Cesium.Cartesian2,
		end: Cesium.Cartesian3,
		axis: Cesium.Cartesian3,
		raised: Cesium.Cartesian3,
		across: Cesium.Cartesian3,
	): { raised: number; across: number } | null {
		const meters = this.metersPerPixel(end);
		const ray = this.viewer.camera.getPickRay(position);
		const endPx = this.viewer.scene.cartesianToCanvasCoordinates(end);
		if (ray && endPx) {
			const hit = Cesium.IntersectionTests.rayPlane(ray, Cesium.Plane.fromPointNormal(end, axis));
			const pullPx = Math.hypot(position.x - endPx.x, position.y - endPx.y);
			const screen = hit ? this.viewer.scene.cartesianToCanvasCoordinates(hit) : undefined;
			if (
				hit
				&& screen
				&& Cesium.Cartesian3.distance(hit, end) <= Math.max(80, pullPx) * meters * 2.2
				&& Math.hypot(screen.x - position.x, screen.y - position.y) < 24
			) {
				const offset = Cesium.Cartesian3.subtract(hit, end, new Cesium.Cartesian3());
				return {
					raised: Cesium.Cartesian3.dot(offset, raised),
					across: Cesium.Cartesian3.dot(offset, across),
				};
			}
		}
		return this.screenStretch(position, end, raised, across);
	}

	/** 屏幕上朝上、侧向分得开时按像素换算；挤在一条线上时只拉高度，避免把面甩飞。 */
	private screenStretch(
		position: Cesium.Cartesian2,
		origin: Cesium.Cartesian3,
		raised: Cesium.Cartesian3,
		across: Cesium.Cartesian3,
	): { raised: number; across: number } | null {
		const originPx = this.viewer.scene.cartesianToCanvasCoordinates(origin);
		if (!originPx) {
			return null;
		}
		const meters = this.metersPerPixel(origin);
		const probe = Math.max(meters * 80, 1);
		const raisedPx = this.viewer.scene.cartesianToCanvasCoordinates(
			Cesium.Cartesian3.add(origin, Cesium.Cartesian3.multiplyByScalar(raised, probe, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
		);
		const acrossPx = this.viewer.scene.cartesianToCanvasCoordinates(
			Cesium.Cartesian3.add(origin, Cesium.Cartesian3.multiplyByScalar(across, probe, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
		);
		if (!raisedPx || !acrossPx) {
			return null;
		}
		let rx = raisedPx.x - originPx.x;
		let ry = raisedPx.y - originPx.y;
		const raisedLength = Math.hypot(rx, ry);
		if (raisedLength < 6) {
			rx = 0;
			ry = -1;
		} else {
			rx /= raisedLength;
			ry /= raisedLength;
		}
		let ax = acrossPx.x - originPx.x;
		let ay = acrossPx.y - originPx.y;
		const alongRaised = ax * rx + ay * ry;
		ax -= alongRaised * rx;
		ay -= alongRaised * ry;
		const acrossLength = Math.hypot(ax, ay);
		const mx = position.x - originPx.x;
		const my = position.y - originPx.y;
		return {
			raised: (mx * rx + my * ry) * meters,
			across: acrossLength < 6 ? 0 : ((mx * ax + my * ay) / acrossLength) * meters,
		};
	}

	private replan(preview?: Cesium.Cartesian3[]): void {
		const vertices = preview ?? slopeConfig.vertices.map((point) => Cesium.Cartesian3.fromDegrees(point.lng, point.lat, point.altitude));
		if (vertices.length !== 4 || !globeConfig.flyPosition || !globeConfig.isSetTakeoffPoint) {
			this.clearRoute();
			if (!preview) {
				this.faceCorners = vertices.length === 4 ? vertices.map((point) => Cesium.Cartesian3.clone(point)) : null;
				this.redrawFace(vertices);
			}
			slopeConfig.planError = '';
			this.onRoute(false);
			clearSlopeExport();
			return;
		}
		try {
			const home = globeConfig.flyPosition;
			const homeVertex = toVertex(home);
			const geometry = planCurrentSlope(vertices, home, homeVertex);
			const path = slopeConfig.reversePath ? [...geometry.path].reverse() : geometry.path;
			slopeConfig.area = geometry.area;
			slopeConfig.lineLength = geometry.distance;
			slopeConfig.photoCount = geometry.photos;
			slopeConfig.flyTime = formatDuration(geometry.duration);
			slopeConfig.planError = '';
			const face = (geometry.face as Cesium.Cartesian3[]).map((point) => Cesium.Cartesian3.clone(point));
			this.faceCorners = face;
			this.redrawFace(face, true);
			const strips = geometry.strips as Cesium.Cartesian3[][];
			const scanStart = slopeConfig.reversePath ? strips[strips.length - 1]?.[1] ?? strips[strips.length - 1]?.[0] : strips[0]?.[0];
			this.drawRoute(path as Cesium.Cartesian3[], scanStart);
			if (slopeConfig.stage === 'done' && this.editing) {
				this.placeGizmo(face);
			} else {
				this.axes.setFrame();
			}
			this.onRoute(true);
		} catch (error) {
			this.clearRoute();
			slopeConfig.planError = error instanceof Error ? error.message : '斜面航线无法生成';
			slopeConfig.lineLength = 0;
			slopeConfig.photoCount = 0;
			slopeConfig.flyTime = '0 m 0 s';
			this.onRoute(false);
			clearSlopeExport();
		}
		this.viewer.scene.requestRender();
	}

	private pickStart(position: Cesium.Cartesian2): void {
		const ends = this.routeEnds;
		slopeConfig.pickingStart = false;
		this.publishTip();
		if (!ends) {
			return;
		}
		const startPx = this.viewer.scene.cartesianToCanvasCoordinates(ends[0]);
		const endPx = this.viewer.scene.cartesianToCanvasCoordinates(ends[1]);
		if (!startPx || !endPx) {
			return;
		}
		if (Cesium.Cartesian2.distance(position, endPx) < Cesium.Cartesian2.distance(position, startPx)) {
			slopeConfig.reversePath = !slopeConfig.reversePath;
		}
	}

	private cancelDraft(): void {
		if (slopeConfig.stage === 'done') {
			slopeConfig.pickingStart = false;
			this.publishTip();
			return;
		}
		this.beginBaseline();
	}

	/** 未设置起飞点时用和面状航线相同的起飞点光标。重设起飞点由按钮自己切换，这里不打断。 */
	private syncTakeoffCursor(picking: boolean): void {
		if (picking === this.takeoffCursorOn) {
			return;
		}
		this.takeoffCursorOn = picking;
		setStartPointCursor(this.viewer, picking);
		const widget = this.viewer.canvas.parentElement;
		if (widget) {
			widget.style.cursor = picking ? this.viewer.canvas.style.cursor : '';
		}
		const mapContainer = document.querySelector('.wayMap');
		if (mapContainer instanceof HTMLElement) {
			mapContainer.classList.toggle('map-menu-panel', picking);
		}
	}

	private publishTip(): void {
		this.syncTakeoffCursor(!globeConfig.isSetTakeoffPoint);
		if (!globeConfig.isSetTakeoffPoint) {
			slopeConfig.tip = '';
			slopeConfig.shiftTip = '';
			return;
		}
		if (slopeConfig.pickingStart) {
			slopeConfig.tip = '点击航点设置航线起始点';
			slopeConfig.shiftTip = '';
			return;
		}
		if (slopeConfig.stage === 'height') {
			slopeConfig.tip = '调整被测面角度及高度，再次点击以确定被测区域';
			slopeConfig.shiftTip = '吸附刻度调整角度';
			return;
		}
		if (slopeConfig.stage === 'baseline') {
			slopeConfig.tip = '点击地图确认被测面的基准线';
			slopeConfig.shiftTip = '';
			return;
		}
		slopeConfig.tip = '';
		slopeConfig.shiftTip = '';
	}

	private pickGround(position: Cesium.Cartesian2): Cesium.Cartesian3 | null {
		const ray = this.viewer.camera.getPickRay(position);
		if (!ray) {
			return null;
		}
		const hit = this.viewer.scene.globe.pick(ray, this.viewer.scene);
		return hit ?? null;
	}

	private clearFace(): void {
		this.faceEntities.forEach((entity) => this.dataSource.entities.remove(entity));
		this.faceEntities = [];
		this.surface.ring = [];
		this.surface.fill = [];
		if (this.outlineEntity) {
			this.dataSource.entities.remove(this.outlineEntity);
			this.outlineEntity = null;
		}
		if (this.fillEntity) {
			this.dataSource.entities.remove(this.fillEntity);
			this.fillEntity = null;
		}
		this.guideGeom.show = false;
		this.dropLines = [[], [], [], []];
		this.guideEntities.forEach((entity) => this.dataSource.entities.remove(entity));
		this.guideEntities = [];
		this.dropEntities.forEach((entity) => this.dataSource.entities.remove(entity));
		this.dropEntities = [];
		this.viewer.scene.requestRender();
	}

	/** 边框和填充保持同一个实体，用回调读最新顶点。每帧删掉重建的话，线和面的几何来不及生成。 */
	private ensureSurface(): void {
		if (!this.outlineEntity) {
			this.outlineEntity = this.dataSource.entities.add({
				name: 'slope-face',
				polyline: {
					show: new Cesium.CallbackProperty(() => this.surface.ring.length >= 2, false),
					positions: new Cesium.CallbackProperty(() => (this.surface.ring.length >= 2 ? this.surface.ring.map((point) => Cesium.Cartesian3.clone(point)) : undefined), false),
					width: 3,
					arcType: Cesium.ArcType.NONE,
					material: EDGE,
				},
			});
		}
		if (!this.fillEntity) {
			this.fillEntity = this.dataSource.entities.add({
				name: 'slope-face',
				polygon: {
					show: new Cesium.CallbackProperty(() => this.surface.fill.length >= 3, false),
					hierarchy: new Cesium.CallbackProperty(() => {
						const fill = this.surface.fill.length >= 3
							? this.surface.fill
							: [Cesium.Cartesian3.ZERO, Cesium.Cartesian3.UNIT_X, Cesium.Cartesian3.UNIT_Y];
						return new Cesium.PolygonHierarchy(fill.map((point) => Cesium.Cartesian3.clone(point)));
					}, false),
					perPositionHeight: true,
					material: FILL,
				},
			});
		}
	}

	private redrawFace(positions: Cesium.Cartesian3[], closed = positions.length > 2): void {
		const clones = positions.map((point) => Cesium.Cartesian3.clone(point));
		const shaped = closed && clones.length > 2;
		this.surface.fill = shaped ? clones : [];
		this.surface.ring = shaped ? [...clones, clones[0]] : clones;
		this.ensureSurface();
		this.faceEntities.forEach((entity) => this.dataSource.entities.remove(entity));
		this.faceEntities = [];
		if (positions.length < 2) {
			positions.forEach((point) => this.addCorner(point));
			this.syncDrops(positions, false);
			this.syncGuide();
			this.viewer.scene.requestRender();
			return;
		}
		const showHandles = slopeConfig.stage !== 'done' || this.editing;
		if (showHandles) {
			positions.forEach((point) => this.addCorner(point));
		}
		this.syncDrops(positions, showHandles && shaped && slopeConfig.stage === 'done');
		if (showHandles && shaped) {
			this.addEdgeLabels(positions);
		}
		this.syncGuide();
		this.viewer.scene.requestRender();
	}

	private addCorner(position: Cesium.Cartesian3): void {
		this.faceEntities.push(this.dataSource.entities.add({
			position,
			point: {
				pixelSize: 10,
				color: Cesium.Color.WHITE,
				outlineColor: Cesium.Color.WHITE,
				outlineWidth: 1,
				disableDepthTestDistance: Number.POSITIVE_INFINITY,
			},
		}));
	}

	private syncDrops(positions: Cesium.Cartesian3[], drop: boolean): void {
		const lines: Cesium.Cartesian3[][] = [[], [], [], []];
		if (drop) {
			positions.slice(0, 4).forEach((position, index) => {
				const cartographic = Cesium.Cartographic.fromCartesian(position);
				const groundHeight = this.viewer.scene.globe.getHeight(cartographic);
				if (groundHeight === undefined || Math.abs(groundHeight - cartographic.height) < 0.4) {
					return;
				}
				const ground = Cesium.Cartesian3.fromRadians(cartographic.longitude, cartographic.latitude, groundHeight);
				lines[index] = [Cesium.Cartesian3.clone(position), ground];
				this.faceEntities.push(this.dataSource.entities.add({
					position: ground,
					point: { pixelSize: 7, color: Cesium.Color.WHITE, disableDepthTestDistance: Number.POSITIVE_INFINITY },
				}));
			});
		}
		this.dropLines = lines;
		if (this.dropEntities.length === 4) {
			return;
		}
		this.dropEntities = lines.map((_, index) => this.dataSource.entities.add({
			polyline: {
				show: new Cesium.CallbackProperty(() => this.dropLines[index].length >= 2, false),
				positions: new Cesium.CallbackProperty(() => (this.dropLines[index].length >= 2 ? this.dropLines[index].map((point) => Cesium.Cartesian3.clone(point)) : undefined), false),
				width: 1.5,
				arcType: Cesium.ArcType.NONE,
				material: Cesium.Color.WHITE.withAlpha(0.85),
			},
		}));
	}

	private syncGuide(): void {
		const guide = slopeConfig.stage === 'height' ? this.stretch : null;
		if (!guide) {
			this.guideGeom.show = false;
			return;
		}
		const radius = Math.min(guide.width * 0.42, Math.max(guide.width * 0.16, 76 * this.metersPerPixel(guide.end)));
		const samples: Cesium.Cartesian3[] = [];
		const steps = 28;
		for (let index = 0; index <= steps; index += 1) {
			const angle = (guide.angle * index) / steps;
			const offset = Cesium.Cartesian3.add(
				Cesium.Cartesian3.multiplyByScalar(guide.raised, radius * Math.cos(angle), new Cesium.Cartesian3()),
				Cesium.Cartesian3.multiplyByScalar(guide.across, radius * Math.sin(angle), new Cesium.Cartesian3()),
				new Cesium.Cartesian3(),
			);
			samples.push(Cesium.Cartesian3.add(guide.end, offset, new Cesium.Cartesian3()));
		}
		const mid = guide.angle * 0.5;
		const labelOffset = Cesium.Cartesian3.add(
			Cesium.Cartesian3.multiplyByScalar(guide.raised, radius * 1.35 * Math.cos(mid), new Cesium.Cartesian3()),
			Cesium.Cartesian3.multiplyByScalar(guide.across, radius * 1.35 * Math.sin(mid), new Cesium.Cartesian3()),
			new Cesium.Cartesian3(),
		);
		this.guideGeom.ray = [Cesium.Cartesian3.clone(guide.end), Cesium.Cartesian3.add(guide.end, Cesium.Cartesian3.multiplyByScalar(guide.raised, radius, new Cesium.Cartesian3()), new Cesium.Cartesian3())];
		this.guideGeom.arc = samples;
		this.guideGeom.text = `${Math.abs((guide.angle * 180) / Math.PI).toFixed(1)}°`;
		this.guideGeom.at = Cesium.Cartesian3.add(guide.end, labelOffset, new Cesium.Cartesian3());
		this.guideGeom.show = true;
		if (this.guideEntities.length === 3) {
			return;
		}
		this.guideEntities = [
			this.dataSource.entities.add({
				polyline: {
					show: new Cesium.CallbackProperty(() => this.guideGeom.show && this.guideGeom.ray.length >= 2, false),
					positions: new Cesium.CallbackProperty(() => (this.guideGeom.ray.length >= 2 ? this.guideGeom.ray.map((point) => Cesium.Cartesian3.clone(point)) : undefined), false),
					width: 2,
					arcType: Cesium.ArcType.NONE,
					material: Cesium.Color.WHITE,
				},
			}),
			this.dataSource.entities.add({
				polyline: {
					show: new Cesium.CallbackProperty(() => this.guideGeom.show && this.guideGeom.arc.length >= 2, false),
					positions: new Cesium.CallbackProperty(() => (this.guideGeom.arc.length >= 2 ? this.guideGeom.arc.map((point) => Cesium.Cartesian3.clone(point)) : undefined), false),
					width: 2,
					arcType: Cesium.ArcType.NONE,
					material: Cesium.Color.LIME,
				},
			}),
			this.dataSource.entities.add({
				position: new Cesium.CallbackPositionProperty(() => (this.guideGeom.show ? Cesium.Cartesian3.clone(this.guideGeom.at) : undefined), false),
				label: {
					show: new Cesium.CallbackProperty(() => this.guideGeom.show, false),
					text: new Cesium.CallbackProperty(() => this.guideGeom.text, false),
					font: '16px sans-serif',
					fillColor: Cesium.Color.LIME,
					outlineColor: Cesium.Color.BLACK,
					outlineWidth: 2,
					style: Cesium.LabelStyle.FILL_AND_OUTLINE,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
				},
			}),
		];
	}

	/** 第一次出现测区时按测区摆好调节器。之后只平移中心，朝向留给旋转手势。 */
	private placeGizmo(face: Cesium.Cartesian3[]): void {
		const center = average(face);
		if (!this.gizmoFrame) {
			this.gizmoFrame = this.faceFrame(face);
		} else {
			const rotation = Cesium.Matrix4.getMatrix3(this.gizmoFrame, new Cesium.Matrix3());
			this.gizmoFrame = Cesium.Matrix4.fromRotationTranslation(rotation, center);
		}
		this.axes.setFrame(this.gizmoFrame);
	}

	private faceFrame(corners: Cesium.Cartesian3[]): Cesium.Matrix4 {
		const center = average(corners);
		const rawNormal = Cesium.Cartesian3.cross(
			Cesium.Cartesian3.subtract(corners[2], corners[0], new Cesium.Cartesian3()),
			Cesium.Cartesian3.subtract(corners[3], corners[1], new Cesium.Cartesian3()),
			new Cesium.Cartesian3(),
		);
		if (Cesium.Cartesian3.magnitude(rawNormal) < 1e-4) {
			return Cesium.Transforms.eastNorthUpToFixedFrame(center);
		}
		let normal = Cesium.Cartesian3.normalize(rawNormal, rawNormal);
		if (this.normalHint && Cesium.Cartesian3.dot(normal, this.normalHint) < 0) {
			Cesium.Cartesian3.negate(normal, normal);
		}
		this.normalHint = Cesium.Cartesian3.clone(normal);
		const localUp = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(center, new Cesium.Cartesian3());
		const horizontal = Cesium.Cartesian3.cross(localUp, normal, new Cesium.Cartesian3());
		let tangent = Cesium.Cartesian3.magnitude(horizontal) < 1e-6
			? Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(corners[1], corners[0], new Cesium.Cartesian3()), new Cesium.Cartesian3())
			: Cesium.Cartesian3.normalize(horizontal, horizontal);
		if (this.tangentHint && Cesium.Cartesian3.dot(tangent, this.tangentHint) < 0) {
			Cesium.Cartesian3.negate(tangent, tangent);
		}
		let slope = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(normal, tangent, new Cesium.Cartesian3()), new Cesium.Cartesian3());
		if (Cesium.Cartesian3.dot(slope, localUp) < 0) {
			Cesium.Cartesian3.negate(slope, slope);
			Cesium.Cartesian3.negate(tangent, tangent);
		}
		this.tangentHint = Cesium.Cartesian3.clone(tangent);
		const rotation = new Cesium.Matrix3();
		Cesium.Matrix3.setColumn(rotation, 0, tangent, rotation);
		Cesium.Matrix3.setColumn(rotation, 1, normal, rotation);
		Cesium.Matrix3.setColumn(rotation, 2, slope, rotation);
		return Cesium.Matrix4.fromRotationTranslation(rotation, center);
	}

	private axisVector(axis: 'east' | 'north' | 'up', frame: Cesium.Matrix4): Cesium.Cartesian3 {
		const index = axis === 'east' ? 0 : axis === 'north' ? 1 : 2;
		const column = Cesium.Matrix4.getColumn(frame, index, new Cesium.Cartesian4());
		return Cesium.Cartesian3.normalize(new Cesium.Cartesian3(column.x, column.y, column.z), new Cesium.Cartesian3());
	}

	private metersPerPixel(origin: Cesium.Cartesian3): number {
		const distance = Cesium.Cartesian3.distance(this.viewer.camera.position, origin);
		const fovy = (this.viewer.camera.frustum as Cesium.PerspectiveFrustum).fovy;
		return (2 * distance * Math.tan(fovy / 2)) / this.viewer.scene.canvas.clientHeight;
	}

	private addEdgeLabels(positions: Cesium.Cartesian3[]): void {
		positions.forEach((start, index) => {
			const end = positions[(index + 1) % positions.length];
			const middle = Cesium.Cartesian3.midpoint(start, end, new Cesium.Cartesian3());
			const meters = Cesium.Cartesian3.distance(start, end);
			this.faceEntities.push(this.dataSource.entities.add({
				position: middle,
				label: {
					text: `${meters.toFixed(1)} m`,
					font: '14px sans-serif',
					fillColor: Cesium.Color.WHITE,
					showBackground: true,
					backgroundColor: Cesium.Color.BLACK.withAlpha(0.45),
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
				},
			}));
		});
	}

	private drawRoute(path: Cesium.Cartesian3[], scanStart?: Cesium.Cartesian3): void {
		this.routeEnds = path.length > 1 ? [path[0], path[path.length - 1]] : null;
		if (!this.routeEntity) {
			this.routeEntity = this.dataSource.entities.add({
				name: 'slope-route',
				polyline: {
					positions: path,
					width: 2,
					material: Cesium.Color.PALEGREEN,
					arcType: Cesium.ArcType.GEODESIC,
				},
			});
		} else if (this.routeEntity.polyline) {
			this.routeEntity.polyline.positions = new Cesium.ConstantProperty(path);
		}
		if (scanStart) {
			drawStartPoint(scanStart);
		}
	}

	private clearRouteLine(): void {
		if (this.routeEntity) {
			this.dataSource.entities.remove(this.routeEntity);
			this.routeEntity = null;
		}
		this.viewer.entities.removeById('air_start_point');
		this.routeEnds = null;
	}

	private clearRoute(): void {
		this.clearRouteLine();
		this.axes.setFrame();
	}
}

function toVertex(point: Cesium.Cartesian3): SlopeVertex {
	const cartographic = Cesium.Cartographic.fromCartesian(point);
	return {
		lng: Cesium.Math.toDegrees(cartographic.longitude),
		lat: Cesium.Math.toDegrees(cartographic.latitude),
		altitude: cartographic.height,
	};
}

function formatDuration(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const remain = total % 60;
	if (hours > 0) {
		return `${hours} h ${minutes} m ${remain} s`;
	}
	return `${minutes} m ${remain} s`;
}

function average(points: Cesium.Cartesian3[]): Cesium.Cartesian3 {
	const center = new Cesium.Cartesian3();
	points.forEach((point) => Cesium.Cartesian3.add(center, point, center));
	return Cesium.Cartesian3.multiplyByScalar(center, 1 / points.length, center);
}
