/**
 * 带状中心线。先设参考起飞点，再逐点绘制；右键结束才生成航线。
 * 绘制和拖动时走廊跟着鼠标，航线要等确认后才出现。
 */
import * as Cesium from 'cesium';
import { watch, WatchStopHandle } from 'vue';
import globeConfig from '../config/planarConfig';
import { stripConfig } from '../config/stripConfig';
import { drawFlyStartLine, setStartPointCursor } from './planarLine';
import { getImg } from './comm';
import { clearStripExport, formatStripDuration, planCurrentStrip, previewStripCorridor, StripRoute } from './stripPlan';

const FILL = Cesium.Color.DODGERBLUE.withAlpha(0.3);
const EDGE = Cesium.Color.DODGERBLUE;

export class StripMapController {
	private viewer: Cesium.Viewer;
	private dataSource: Cesium.CustomDataSource;
	private handler: Cesium.ScreenSpaceEventHandler;
	private stopWatch: WatchStopHandle;
	private onDelete: (position: Cesium.Cartesian2) => void;
	private onRoute: (ready: boolean) => void;
	private onTakeoff: (position: Cesium.Cartesian3) => void;
	private points: Cesium.Cartesian3[] = [];
	private preview: Cesium.Cartesian3 | null = null;
	private vertexEntities: Cesium.Entity[] = [];
	private lineEntity: Cesium.Entity | null = null;
	private fillEntity: Cesium.Entity | null = null;
	private routeEntities: Cesium.Entity[] = [];
	private markerEntities: Cesium.Entity[] = [];
	private edgeEntity: Cesium.Entity | null = null;
	private segmentEntities: Cesium.Entity[] = [];
	private followLine: Cesium.Entity | null = null;
	private followFill: Cesium.Entity | null = null;
	private followEdge: Cesium.Entity | null = null;
	private pendingPointer: Cesium.Cartesian2 | null = null;
	private pointerQueued = false;
	private editing = true;
	private drag: { index: number; origin: Cesium.Cartesian3; anchor: Cesium.Cartesian3 } | null = null;
	private cameraInputsBeforeDrag = true;
	private ignoreClickUntil = 0;
	private takeoffCursorOn = false;
	private suspended = false;
	private shift = false;
	private keydown: (event: KeyboardEvent) => void;
	private keyup: (event: KeyboardEvent) => void;

	constructor(
		viewer: Cesium.Viewer,
		onDelete: (position: Cesium.Cartesian2) => void,
		onRoute: (ready: boolean) => void,
		onTakeoff: (position: Cesium.Cartesian3) => void,
	) {
		this.viewer = viewer;
		this.onDelete = onDelete;
		this.onRoute = onRoute;
		this.onTakeoff = onTakeoff;
		this.dataSource = new Cesium.CustomDataSource('stripDataSource');
		void viewer.dataSources.add(this.dataSource);
		viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_CLICK);
		this.handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
		this.keydown = (event) => {
			this.shift = event.shiftKey;
		};
		this.keyup = (event) => {
			this.shift = event.shiftKey;
		};
		window.addEventListener('keydown', this.keydown);
		window.addEventListener('keyup', this.keyup);
		this.bindMap();
		this.stopWatch = watch(
			() => [
				stripConfig.singleLine,
				stripConfig.leftExtend,
				stripConfig.rightExtend,
				stripConfig.cuttingDistance,
				stripConfig.direction,
				stripConfig.flightHeight,
				stripConfig.heightMode,
				stripConfig.speed,
				stripConfig.sideOverlap,
				stripConfig.forwardOverlap,
				stripConfig.elevationOptimize,
				stripConfig.boundaryOptimize,
				stripConfig.includeCenter,
				stripConfig.lensIds.join(','),
				stripConfig.activeRoute,
				stripConfig.vertices.map((point) => `${point.lng.toFixed(7)},${point.lat.toFixed(7)}`).join('|'),
				globeConfig.isSetTakeoffPoint,
			],
			() => this.publish(),
		);
		this.publish();
	}

	replan(): void {
		this.publish();
	}

	beginCenterline(): void {
		this.points = [];
		this.preview = null;
		this.releaseDrag();
		this.editing = true;
		stripConfig.stage = 'draw';
		stripConfig.vertices = [];
		stripConfig.planError = '';
		this.clearGraphics();
		this.ensureGraphics();
		this.publish();
	}

	suspend(): void {
		this.suspended = true;
		this.releaseDrag();
		if (!this.handler.isDestroyed()) {
			this.handler.destroy();
		}
	}

	resume(): void {
		this.suspended = false;
		if (this.handler.isDestroyed()) {
			this.handler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);
			this.bindMap();
		}
		this.publish();
	}

	destroy(): void {
		this.releaseDrag();
		this.stopWatch();
		window.removeEventListener('keydown', this.keydown);
		window.removeEventListener('keyup', this.keyup);
		if (!this.handler.isDestroyed()) {
			this.handler.destroy();
		}
		this.clearGraphics();
		this.syncTakeoffCursor(false);
		void this.viewer.dataSources.remove(this.dataSource, true);
		stripConfig.tip = '';
		clearStripExport();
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
		if (this.drag || this.suspended) {
			return;
		}
		if (!globeConfig.isSetTakeoffPoint) {
			this.placeTakeoff(position);
			return;
		}
		if (performance.now() < this.ignoreClickUntil) {
			return;
		}
		if (stripConfig.stage === 'done') {
			if (this.hitVertex(position) >= 0 || this.hitRoute(position) || this.hitMarker(position)) {
				return;
			}
			this.editing = this.hitCorridor(position);
			this.syncVertices();
			this.publish();
			return;
		}
		const ground = this.pickGround(position);
		if (!ground) {
			return;
		}
		const last = this.points[this.points.length - 1];
		if (last && Cesium.Cartesian3.distance(last, ground) < 1) {
			return;
		}
		if (this.shift) {
			this.points.unshift(ground);
		} else {
			this.points.push(ground);
		}
		this.preview = null;
		this.syncConfigFromPoints();
		this.redrawVertices();
	}

	private onMove(position: Cesium.Cartesian2): void {
		if (this.suspended) {
			return;
		}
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

	/** 一帧只跟手更新一次，避免每次鼠标移动都重建贴地图形。 */
	private flushPointer(position: Cesium.Cartesian2): void {
		if (this.suspended) {
			return;
		}
		if (this.drag) {
			const ground = this.pickGround(position);
			if (!ground) {
				return;
			}
			const next = new Cesium.Cartesian3();
			Cesium.Cartesian3.add(this.drag.origin, Cesium.Cartesian3.subtract(ground, this.drag.anchor, next), next);
			this.points[this.drag.index] = next;
			const vertex = this.vertexEntities[this.drag.index];
			if (vertex) {
				vertex.position = new Cesium.ConstantPositionProperty(next);
			}
			this.viewer.scene.requestRender();
			return;
		}
		if (stripConfig.stage !== 'draw' || !globeConfig.isSetTakeoffPoint || !this.points.length) {
			return;
		}
		const ground = this.pickGround(position);
		if (!ground) {
			return;
		}
		this.preview = ground;
		this.viewer.scene.requestRender();
	}

	private onRightClick(position: Cesium.Cartesian2): void {
		if (this.suspended || !globeConfig.isSetTakeoffPoint) {
			return;
		}
		if (stripConfig.stage === 'draw') {
			if (this.points.length >= 2) {
				this.preview = null;
				stripConfig.stage = 'done';
				this.editing = true;
				this.syncConfigFromPoints();
				this.publish();
			}
			return;
		}
		if (this.hitCorridor(position)) {
			this.onDelete(position);
		}
	}

	private onLeftDown(position: Cesium.Cartesian2): void {
		if (this.suspended || stripConfig.stage !== 'done' || !this.editing) {
			return;
		}
		const index = this.hitVertex(position);
		const anchor = this.pickGround(position);
		if (index < 0 || !anchor) {
			return;
		}
		this.drag = { index, origin: Cesium.Cartesian3.clone(this.points[index]), anchor };
		this.cameraInputsBeforeDrag = this.viewer.scene.screenSpaceCameraController.enableInputs;
		this.viewer.scene.screenSpaceCameraController.enableInputs = false;
		this.clearRoute();
	}

	private onLeftUp(): void {
		if (!this.drag) {
			return;
		}
		this.releaseDrag();
		this.ignoreClickUntil = performance.now() + 300;
		this.syncConfigFromPoints();
		this.publish();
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
		this.publish();
	}

	private publish(): void {
		this.syncTakeoffCursor(!globeConfig.isSetTakeoffPoint && !this.suspended);
		if (!globeConfig.isSetTakeoffPoint) {
			stripConfig.tip = '';
			this.onRoute(false);
			return;
		}
		this.adoptConfigVertices();
		if (stripConfig.stage === 'draw') {
			stripConfig.tip = '点击地图绘制航带，右键结束';
			this.clearRoute();
			this.ensureGraphics();
			this.redrawVertices();
			this.refreshSurvey();
			this.onRoute(false);
			return;
		}
		stripConfig.tip = this.editing ? '正在编辑中心线' : '';
		this.ensureGraphics();
		this.redrawVertices();
		this.refreshSurvey();
		this.renderRoute();
	}

	private renderRoute(): void {
		const plan = planCurrentStrip(this.routeAltitude());
		if (!plan) {
			stripConfig.planError = '中心线至少需要两个点';
			stripConfig.centerLength = 0;
			stripConfig.area = 0;
			stripConfig.lineLength = 0;
			stripConfig.photoCount = 0;
			stripConfig.flyTime = '0 m 0 s';
			this.clearRoute();
			this.onRoute(false);
			return;
		}
		stripConfig.planError = '';
		stripConfig.centerLength = plan.centerLength;
		stripConfig.area = plan.area;
		stripConfig.lineLength = plan.routes.reduce((sum, route) => sum + route.length, 0);
		stripConfig.photoCount = plan.photoCount;
		stripConfig.flyTime = formatStripDuration(plan.durationSeconds);
		if (stripConfig.activeRoute >= plan.routes.length) {
			stripConfig.activeRoute = 0;
		}
		const altitude = this.routeAltitude();
		this.clearRoute();
		const positions: Cesium.Cartesian3[] = [];
		plan.routes.forEach((route) => {
			const drawn = route.preview.length >= 2 ? route.preview : route.points;
			drawn.forEach((point) => {
				positions.push(Cesium.Cartesian3.fromDegrees(point.lng, point.lat, altitude));
			});
		});
		if (positions.length >= 2) {
			this.routeEntities.push(
				this.dataSource.entities.add({
					name: 'strip-route',
					polyline: {
						positions,
						material: Cesium.Color.PALEGREEN,
						width: 2,
						arcType: Cesium.ArcType.GEODESIC,
					},
				}),
			);
		}
		this.drawMarkers(plan.routes, altitude);
		this.onRoute(true);
		this.viewer.scene.requestRender();
	}

	private routeAltitude(): number {
		const takeoff = globeConfig.flyPosition ? Cesium.Cartographic.fromCartesian(globeConfig.flyPosition).height : 0;
		if (stripConfig.heightMode === 'absolute') {
			return stripConfig.flightHeight;
		}
		return takeoff + stripConfig.flightHeight;
	}

	/** 绘制和拖动时不贴地，避免每帧重建 GroundPrimitive。 */
	private isFollowing(): boolean {
		return this.drag != null || (stripConfig.stage === 'draw' && this.preview != null);
	}

	private ensureGraphics(): void {
		if (!this.lineEntity) {
			this.lineEntity = this.dataSource.entities.add({
				polyline: {
					show: new Cesium.CallbackProperty(() => !this.isFollowing() && this.centerPositions().length >= 2, false),
					positions: [],
					material: EDGE,
					width: 5,
					clampToGround: true,
				},
			});
		}
		if (!this.fillEntity) {
			this.fillEntity = this.dataSource.entities.add({
				name: 'strip-corridor',
				polygon: {
					show: new Cesium.CallbackProperty(() => !this.isFollowing() && this.corridorPositions().length >= 3, false),
					hierarchy: new Cesium.PolygonHierarchy([]),
					material: FILL,
					outline: false,
					heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
					perPositionHeight: false,
				},
			});
		}
		if (!this.edgeEntity) {
			this.edgeEntity = this.dataSource.entities.add({
				name: 'strip-edge',
				polyline: {
					show: new Cesium.CallbackProperty(() => !this.isFollowing() && this.corridorPositions().length >= 3, false),
					positions: [],
					material: EDGE,
					width: 3,
					clampToGround: true,
				},
			});
		}
		if (!this.followLine) {
			this.followLine = this.dataSource.entities.add({
				polyline: {
					show: new Cesium.CallbackProperty(() => this.isFollowing() && this.centerPositions().length >= 2, false),
					positions: new Cesium.CallbackProperty(() => this.centerPositions(), false),
					material: EDGE,
					width: 5,
				},
			});
		}
		if (!this.followFill) {
			this.followFill = this.dataSource.entities.add({
				polygon: {
					show: new Cesium.CallbackProperty(() => this.isFollowing() && this.followRing().length >= 3, false),
					hierarchy: new Cesium.CallbackProperty(() => new Cesium.PolygonHierarchy(this.followRing()), false),
					material: FILL,
					perPositionHeight: true,
					outline: false,
				},
			});
		}
		if (!this.followEdge) {
			this.followEdge = this.dataSource.entities.add({
				polyline: {
					show: new Cesium.CallbackProperty(() => this.isFollowing() && this.followRing().length >= 3, false),
					positions: new Cesium.CallbackProperty(() => {
						const ring = this.followRing();
						return ring.length >= 3 ? [...ring, ring[0]] : [];
					}, false),
					material: EDGE,
					width: 3,
				},
			});
		}
	}

	/** 松手或落点后才更新贴地测区。跟手的那一份由 CallbackProperty 每帧读取。 */
	private refreshSurvey(): void {
		this.ensureGraphics();
		if (this.isFollowing()) {
			this.clearSegmentCorridors();
			this.viewer.scene.requestRender();
			return;
		}
		const center = this.centerPositions();
		if (this.lineEntity?.polyline) {
			this.lineEntity.polyline.positions = new Cesium.ConstantProperty(center);
		}
		const corridor = this.corridorPositions();
		const split = this.drawSegmentCorridors();
		if (this.fillEntity) {
			this.fillEntity.show = !split;
		}
		if (this.edgeEntity) {
			this.edgeEntity.show = !split;
		}
		if (this.fillEntity?.polygon && corridor.length >= 3) {
			this.fillEntity.polygon.hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(corridor));
		}
		if (this.edgeEntity?.polyline && corridor.length >= 3) {
			this.edgeEntity.polyline.positions = new Cesium.ConstantProperty([...corridor, corridor[0]]);
		}
		this.viewer.scene.requestRender();
	}

	/** 多段时每段单独闭合，切断处和拐角才对得上司空。 */
	private drawSegmentCorridors(): boolean {
		this.clearSegmentCorridors();
		if (stripConfig.stage !== 'done') {
			return false;
		}
		const plan = planCurrentStrip(this.routeAltitude());
		if (!plan || plan.segments.length < 2) {
			return false;
		}
		for (const ring of plan.segments) {
			if (ring.length < 3) {
				continue;
			}
			const positions = ring.map((point) => Cesium.Cartesian3.fromDegrees(point.lng, point.lat));
			this.segmentEntities.push(
				this.dataSource.entities.add({
					name: 'strip-corridor',
					polygon: {
						hierarchy: new Cesium.PolygonHierarchy(positions),
						material: FILL,
						outline: false,
						heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
						perPositionHeight: false,
					},
				}),
			);
			this.segmentEntities.push(
				this.dataSource.entities.add({
					name: 'strip-edge',
					polyline: {
						positions: [...positions, positions[0]],
						material: EDGE,
						width: 3,
						clampToGround: true,
					},
				}),
			);
		}
		return this.segmentEntities.length > 0;
	}

	private clearSegmentCorridors(): void {
		this.segmentEntities.forEach((entity) => this.removeEntity(entity));
		this.segmentEntities = [];
	}

	private centerPositions(): Cesium.Cartesian3[] {
		const positions = this.points.map((point) => Cesium.Cartesian3.clone(point));
		if (stripConfig.stage === 'draw' && this.preview) {
			positions.push(this.preview);
		}
		return positions;
	}

	private corridorPositions(): Cesium.Cartesian3[] {
		return this.corridorRing(0);
	}

	/** 跟手时抬到当前地形高度，不走贴地重建。 */
	private followRing(): Cesium.Cartesian3[] {
		const source = this.preview ?? this.points[this.points.length - 1];
		const height = source ? Cesium.Cartographic.fromCartesian(source).height : 0;
		return this.corridorRing(height);
	}

	private corridorRing(height: number): Cesium.Cartesian3[] {
		const current = this.centerPositions().map((point) => {
			const cartographic = Cesium.Cartographic.fromCartesian(point);
			return { lng: Cesium.Math.toDegrees(cartographic.longitude), lat: Cesium.Math.toDegrees(cartographic.latitude) };
		});
		return previewStripCorridor(current).map((point) => Cesium.Cartesian3.fromDegrees(point.lng, point.lat, height));
	}

	private redrawVertices(): void {
		this.vertexEntities.forEach((entity) => this.dataSource.entities.remove(entity));
		this.vertexEntities = [];
		if (stripConfig.stage === 'done' && !this.editing) {
			return;
		}
		this.points.forEach((point, index) => {
			const entity = this.dataSource.entities.add({
				name: 'stripVertex',
				position: point,
				point: {
					pixelSize: 12,
					color: Cesium.Color.WHITE,
					outlineColor: EDGE,
					outlineWidth: 2,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
				},
			});
			(entity as Cesium.Entity & { customData?: number }).customData = index;
			this.vertexEntities.push(entity);
		});
	}

	private syncVertices(): void {
		this.vertexEntities.forEach((entity) => {
			entity.show = stripConfig.stage !== 'done' || this.editing;
		});
		this.viewer.scene.requestRender();
	}

	private adoptConfigVertices(): void {
		if (this.drag || this.configMatches(stripConfig.vertices)) {
			return;
		}
		const reversed = [...stripConfig.vertices].reverse();
		if (this.configMatches(reversed)) {
			this.points.reverse();
			return;
		}
		this.points = stripConfig.vertices.map((vertex) => Cesium.Cartesian3.fromDegrees(vertex.lng, vertex.lat));
	}

	private configMatches(vertices: { lng: number; lat: number }[]): boolean {
		if (vertices.length !== this.points.length) {
			return false;
		}
		return vertices.every((vertex, index) => {
			const cartographic = Cesium.Cartographic.fromCartesian(this.points[index]);
			return Math.abs(Cesium.Math.toDegrees(cartographic.longitude) - vertex.lng) < 1e-8 && Math.abs(Cesium.Math.toDegrees(cartographic.latitude) - vertex.lat) < 1e-8;
		});
	}

	private syncConfigFromPoints(): void {
		stripConfig.vertices = this.points.map((point) => {
			const cartographic = Cesium.Cartographic.fromCartesian(point);
			return {
				lng: Cesium.Math.toDegrees(cartographic.longitude),
				lat: Cesium.Math.toDegrees(cartographic.latitude),
			};
		});
	}

	private drawMarkers(routes: StripRoute[], altitude: number): void {
		this.markerEntities.forEach((entity) => this.removeEntity(entity));
		this.markerEntities = [];
		routes.forEach((route, index) => {
			const start = route.points[0];
			if (index === 0 && start) {
				this.markerEntities.push(
					this.dataSource.entities.add({
						name: 'strip-marker',
						position: Cesium.Cartesian3.fromDegrees(start.lng, start.lat, altitude),
						billboard: {
							image: getImg(1),
							width: 30,
							height: 30,
							pixelOffset: new Cesium.Cartesian2(0, -15),
							disableDepthTestDistance: Number.POSITIVE_INFINITY,
						},
					}),
				);
			}
			if (!route.points.length) {
				return;
			}
			const lng = route.points.reduce((sum, point) => sum + point.lng, 0) / route.points.length;
			const lat = route.points.reduce((sum, point) => sum + point.lat, 0) / route.points.length;
			this.markerEntities.push(
				this.dataSource.entities.add({
					name: 'strip-marker',
					position: Cesium.Cartesian3.fromDegrees(lng, lat, altitude),
					label: {
						text: String(index + 1),
						font: '16px sans-serif',
						fillColor: Cesium.Color.fromCssColorString('#19BE6B'),
						outlineColor: Cesium.Color.WHITE,
						outlineWidth: 2,
						style: Cesium.LabelStyle.FILL_AND_OUTLINE,
						disableDepthTestDistance: Number.POSITIVE_INFINITY,
						pixelOffset: new Cesium.Cartesian2(0, -8),
					},
				}),
			);
		});
	}

	private clearRoute(): void {
		this.routeEntities.forEach((entity) => this.removeEntity(entity));
		this.routeEntities = [];
		this.markerEntities.forEach((entity) => this.removeEntity(entity));
		this.markerEntities = [];
	}

	private clearGraphics(): void {
		this.clearRoute();
		this.vertexEntities.forEach((entity) => this.removeEntity(entity));
		this.vertexEntities = [];
		if (this.lineEntity) {
			this.removeEntity(this.lineEntity);
			this.lineEntity = null;
		}
		if (this.fillEntity) {
			this.removeEntity(this.fillEntity);
			this.fillEntity = null;
		}
		if (this.edgeEntity) {
			this.removeEntity(this.edgeEntity);
			this.edgeEntity = null;
		}
		this.clearSegmentCorridors();
		if (this.followLine) {
			this.removeEntity(this.followLine);
			this.followLine = null;
		}
		if (this.followFill) {
			this.removeEntity(this.followFill);
			this.followFill = null;
		}
		if (this.followEdge) {
			this.removeEntity(this.followEdge);
			this.followEdge = null;
		}
	}

	private removeEntity(entity: Cesium.Entity): void {
		entity.entityCollection?.remove(entity);
	}

	private hitMarker(position: Cesium.Cartesian2): boolean {
		const picked = this.viewer.scene.pick(position) as { id?: Cesium.Entity } | undefined;
		return picked?.id?.name === 'strip-marker';
	}

	private hitRoute(position: Cesium.Cartesian2): boolean {
		const picked = this.viewer.scene.pick(position) as { id?: Cesium.Entity } | undefined;
		return !!picked?.id && this.routeEntities.includes(picked.id);
	}

	private hitVertex(position: Cesium.Cartesian2): number {
		const picked = this.viewer.scene.drillPick(position, 12) as Array<{ id?: Cesium.Entity & { customData?: number } }>;
		for (const item of picked) {
			if (item?.id?.name === 'stripVertex' && typeof item.id.customData === 'number') {
				return item.id.customData;
			}
		}
		if (stripConfig.stage === 'done' && !this.editing) {
			return -1;
		}
		let best = -1;
		let bestDistance = 14;
		for (const entity of this.vertexEntities) {
			const index = (entity as Cesium.Entity & { customData?: number }).customData;
			const current = entity.position?.getValue(this.viewer.clock.currentTime);
			if (typeof index !== 'number' || !current) {
				continue;
			}
			const screen = this.viewer.scene.cartesianToCanvasCoordinates(current);
			if (!screen) {
				continue;
			}
			const distance = Math.hypot(screen.x - position.x, screen.y - position.y);
			if (distance <= bestDistance) {
				bestDistance = distance;
				best = index;
			}
		}
		return best;
	}

	private releaseDrag(): void {
		if (this.drag) {
			this.viewer.scene.screenSpaceCameraController.enableInputs = this.cameraInputsBeforeDrag;
		}
		this.drag = null;
	}

	private hitCorridor(position: Cesium.Cartesian2): boolean {
		const ground = this.pickGround(position);
		const ring = this.corridorPositions();
		if (!ground || ring.length < 3) {
			return false;
		}
		const cartographic = Cesium.Cartographic.fromCartesian(ground);
		const x = Cesium.Math.toDegrees(cartographic.longitude);
		const y = Cesium.Math.toDegrees(cartographic.latitude);
		const polygon = ring.map((point) => {
			const item = Cesium.Cartographic.fromCartesian(point);
			return { x: Cesium.Math.toDegrees(item.longitude), y: Cesium.Math.toDegrees(item.latitude) };
		});
		let inside = false;
		for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
			const current = polygon[index];
			const other = polygon[previous];
			const crosses = current.y > y !== other.y > y && x < ((other.x - current.x) * (y - current.y)) / (other.y - current.y) + current.x;
			if (crosses) {
				inside = !inside;
			}
		}
		return inside;
	}

	private pickGround(position: Cesium.Cartesian2): Cesium.Cartesian3 | null {
		const ray = this.viewer.camera.getPickRay(position);
		if (!ray) {
			return null;
		}
		return this.viewer.scene.globe.pick(ray, this.viewer.scene) ?? null;
	}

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
}
