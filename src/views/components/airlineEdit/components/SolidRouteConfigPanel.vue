<!--
几何体航线参数。分组和取值范围对齐司空几何体编辑器里的可见照片航线项。
-->
<template>
	<div class="config-box">
		<div class="wayline-title__name">几何体航线</div>
		<div class="wayline-title__param">
			<div class="param-option">
				<div class="param-value">{{ solidConfig.area.toFixed(2) }} m²</div>
			</div>
			<div class="param-option">
				<div class="param-value">{{ solidConfig.lineLength.toFixed(1) }} m</div>
			</div>
			<div class="param-option">
				<div class="param-value">{{ solidConfig.flyTime }}</div>
			</div>
			<div class="param-option">
				<div class="param-value">{{ solidConfig.photoCount }}</div>
			</div>
		</div>
		<div class="group-area">
			<el-scrollbar>
				<div class="scrollbar-container">
					<div v-if="isTakeoffSet" class="base-box takeoff-box">
						<div>已设置参考起飞点</div>
						<p class="takeoff-action" @click="emit('update-fly-point')">{{ flyPointStatus ? '取消设置' : '重设起飞点' }}</p>
					</div>
					<div v-else class="base-box" @click="emit('update-fly-point')">
						<p class="takeoff-action">参考起飞点未设置</p>
					</div>

					<div class="base-box">
						<div class="gsd-label">GSD</div>
						<div class="step-row">
							<el-button color="#3c3c3c" class="step-btn" @click="stepGsd(-1)">-1</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepGsd(-0.1)">-0.1</el-button>
							<div class="step-value">{{ gsdText }} <span>cm/pixel</span></div>
							<el-button color="#3c3c3c" class="step-btn" @click="stepGsd(0.1)">+0.1</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepGsd(1)">+1</el-button>
						</div>
					</div>

					<div class="base-box">
						<div>相对被摄面距离</div>
						<div class="step-row">
							<el-button color="#3c3c3c" class="step-btn" @click="stepDistance(10)">+10</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepDistance(1)">+1</el-button>
							<div class="step-value">{{ solidConfig.shootDistance.toFixed(1) }} <span>m</span></div>
							<el-button color="#3c3c3c" class="step-btn" @click="stepDistance(-1)">-1</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepDistance(-10)">-10</el-button>
						</div>
					</div>

					<div class="base-box">
						<div>测区顶部高度 (ASL)</div>
						<div class="step-row">
							<el-button color="#3c3c3c" class="step-btn" @click="stepTop(10)">+10</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepTop(1)">+1</el-button>
							<div class="step-value">{{ solidConfig.topAsl.toFixed(1) }} <span>m</span></div>
							<el-button color="#3c3c3c" class="step-btn" @click="stepTop(-1)">-1</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepTop(-10)">-10</el-button>
						</div>
						<div class="field-gap">测区底部高度 (ASL)</div>
						<div class="step-row">
							<el-button color="#3c3c3c" class="step-btn" @click="stepBottom(10)">+10</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepBottom(1)">+1</el-button>
							<div class="step-value">{{ solidConfig.bottomAsl.toFixed(1) }} <span>m</span></div>
							<el-button color="#3c3c3c" class="step-btn" @click="stepBottom(-1)">-1</el-button>
							<el-button color="#3c3c3c" class="step-btn" @click="stepBottom(-10)">-10</el-button>
						</div>
					</div>

					<div class="base-box">
						<div>航线方向</div>
						<el-button-group class="full-width">
							<el-button :color="solidConfig.trajectoryType === 0 ? '#409eff' : '#3c3c3c'" class="half-btn" @click="solidConfig.trajectoryType = 0">水平方向</el-button>
							<el-button :color="solidConfig.trajectoryType === 1 ? '#409eff' : '#3c3c3c'" class="half-btn" @click="solidConfig.trajectoryType = 1">垂直方向</el-button>
						</el-button-group>
						<div class="switch-row">
							<span>是否包含顶面</span>
							<el-switch v-model="solidConfig.shootTopFace" style="--el-switch-on-color: #2d8cf0" />
						</div>
					</div>

					<div class="base-box">
						<div>侧面航线速度</div>
						<div class="step-row">
							<el-button color="#3c3c3c" class="step-btn" @click="stepSpeed(1)">+1</el-button>
							<div class="step-value">{{ solidConfig.sideSpeed.toFixed(1) }} <span>m/s</span></div>
							<el-button color="#3c3c3c" class="step-btn" @click="stepSpeed(-1)">-1</el-button>
						</div>
					</div>

					<div class="base-box">
						<div>航线起始位置</div>
						<el-select v-model="solidConfig.startPosition" class="full-select">
							<el-option label="底部" :value="0" />
							<el-option label="顶部" :value="1" />
						</el-select>
						<div class="field-gap">完成动作</div>
						<el-select v-model="solidConfig.finishAction" class="full-select">
							<el-option label="自动返航" :value="1" />
							<el-option label="返回航线起始点" :value="3" />
							<el-option label="退出航线模式" :value="0" />
							<el-option label="原地降落" :value="2" />
						</el-select>
					</div>

					<el-collapse class="advanced">
						<el-collapse-item title="高级设置" name="advanced">
							<div class="field-gap">起飞速度 {{ solidConfig.takeoffSpeed.toFixed(1) }} m/s</div>
							<el-slider v-model="solidConfig.takeoffSpeed" :min="1" :max="15" :step="1" />
							<div class="field-gap">旁向重叠率 {{ solidConfig.sideOverlap }}%</div>
							<div class="step-row">
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('sideOverlap', -10)">-10</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('sideOverlap', -5)">-5</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('sideOverlap', -1)">-1</el-button>
								<div class="step-value">{{ solidConfig.sideOverlap }}%</div>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('sideOverlap', 1)">+1</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('sideOverlap', 5)">+5</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('sideOverlap', 10)">+10</el-button>
							</div>
							<div class="field-gap">航向重叠率 {{ solidConfig.headingOverlap }}%</div>
							<div class="step-row">
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('headingOverlap', -10)">-10</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('headingOverlap', -5)">-5</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('headingOverlap', -1)">-1</el-button>
								<div class="step-value">{{ solidConfig.headingOverlap }}%</div>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('headingOverlap', 1)">+1</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('headingOverlap', 5)">+5</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepOverlap('headingOverlap', 10)">+10</el-button>
							</div>
							<div class="field-gap">航线覆盖率 {{ solidConfig.scanExtent }}%</div>
							<div class="step-row">
								<el-button color="#3c3c3c" class="step-btn" @click="stepExtent(-10)">-10</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepExtent(-5)">-5</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepExtent(-1)">-1</el-button>
								<div class="step-value">{{ solidConfig.scanExtent }}%</div>
								<el-button color="#3c3c3c" class="step-btn" @click="stepExtent(1)">+1</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepExtent(5)">+5</el-button>
								<el-button color="#3c3c3c" class="step-btn" @click="stepExtent(10)">+10</el-button>
							</div>
							<div class="field-gap">航线覆盖偏转角 {{ solidConfig.scanOffset.toFixed(1) }}°</div>
							<el-slider v-model="solidConfig.scanOffset" :min="0" :max="359.9" :step="0.1" />
							<div class="field-gap">拍照模式</div>
							<el-select v-model="solidConfig.shootType" class="full-select">
								<el-option label="等时间隔拍照" :value="0" />
								<el-option label="等距间隔拍照" :value="1" />
							</el-select>
						</el-collapse-item>
					</el-collapse>
				</div>
			</el-scrollbar>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { calculateGsdCentimeters, calculateHeightFromGsd } from '../config/cameraConfig';
import globeConfig from '../config/planarConfig';
import { getSelectedAircraft } from '../config/selectedAircraft';
import { solidConfig } from '../config/solidConfig';

defineProps<{
	flyPointStatus: boolean;
}>();

const emit = defineEmits<{
	(event: 'update-fly-point'): void;
}>();

const isTakeoffSet = computed(() => globeConfig.isSetTakeoffPoint);
const gsdText = computed(() => calculateGsdCentimeters(solidConfig.shootDistance, getSelectedAircraft().wideCamera).toFixed(2));

function stepGsd(delta: number): void {
	const lens = getSelectedAircraft().wideCamera;
	const next = calculateGsdCentimeters(solidConfig.shootDistance, lens) + delta;
	solidConfig.shootDistance = clamp(calculateHeightFromGsd(next, lens), 0.1, 1500);
}

function stepDistance(delta: number): void {
	solidConfig.shootDistance = clamp(solidConfig.shootDistance + delta, 0.1, 1500);
}

function stepTop(delta: number): void {
	solidConfig.topAsl = Math.max(solidConfig.bottomAsl + 0.5, solidConfig.topAsl + delta);
}

function stepBottom(delta: number): void {
	const height = Math.max(0.5, solidConfig.topAsl - solidConfig.bottomAsl);
	solidConfig.bottomAsl += delta;
	solidConfig.topAsl = solidConfig.bottomAsl + height;
}

function stepSpeed(delta: number): void {
	solidConfig.sideSpeed = clamp(solidConfig.sideSpeed + delta, 1, 15);
}

function stepOverlap(field: 'sideOverlap' | 'headingOverlap', delta: number): void {
	solidConfig[field] = clamp(solidConfig[field] + delta, 10, 90);
}

function stepExtent(delta: number): void {
	solidConfig.scanExtent = clamp(solidConfig.scanExtent + delta, 10, 100);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
</script>

<style scoped lang="scss">
.config-box {
	width: 400px;
	height: 100%;
	min-height: 0;
	display: flex;
	flex-direction: column;
	color: #fff;
}
.wayline-title__name {
	padding: 16px;
	font-size: 16px;
	line-height: 24px;
}
.wayline-title__param {
	display: flex;
	border-top: 1px solid rgba(255, 255, 255, 0.15);
	border-bottom: 1px solid rgba(255, 255, 255, 0.15);
}
.param-option {
	flex: 1;
	display: flex;
	align-items: center;
	justify-content: center;
	height: 48px;
	margin: 8px 0;
	border-left: 1px solid rgba(255, 255, 255, 0.1);
}
.param-value {
	font-size: 14px;
}
.group-area {
	flex: 1;
	min-height: 0;
	padding: 16px;
}
.scrollbar-container {
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.base-box {
	background: #232323;
	border-radius: 8px;
	padding: 12px;
}
.takeoff-action {
	color: #2d8cf0;
	cursor: pointer;
	margin: 8px 0 0;
}
.step-row {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 4px;
	margin-top: 8px;
}
.step-btn {
	min-width: 36px;
	padding: 4px 6px;
}
.step-value {
	min-width: 92px;
	text-align: center;
	color: #2d8cf0;
	font-size: 18px;
	span {
		color: #fff;
		font-size: 12px;
	}
}
.gsd-label,
.field-gap,
.switch-row {
	margin-top: 10px;
}
.switch-row {
	display: flex;
	justify-content: space-between;
	align-items: center;
}
.full-width,
.full-select {
	width: 100%;
	margin-top: 8px;
}
.half-btn {
	width: 50%;
}
.advanced {
	background: transparent;
	border: none;
	:deep(.el-collapse-item__header),
	:deep(.el-collapse-item__wrap) {
		background: #232323;
		color: #fff;
		border: none;
	}
	:deep(.el-collapse-item__header) {
		padding: 0 12px;
		border-radius: 8px;
	}
	:deep(.el-collapse-item__content) {
		color: #fff;
		padding: 0 12px 12px;
	}
	:deep(.el-select__wrapper) {
		background: #101010;
	}
	:deep(.el-select__placeholder),
	:deep(.el-select__selected-item),
	:deep(.el-select__caret) {
		color: #fff;
	}
}
</style>
