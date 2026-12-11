# 航线规划

纯前端、可独立部署的航线规划工具。在浏览器中绘制测区或中心线，生成**面状航线**、**斜面航线**、**几何体航线**、**带状航线**，并导出符合公开 **WPML** 规范的 KMZ（WPMZ）。文件可被支持该格式的地面站与行业无人机读取。

无后端、无账号体系；航线保存为本地下载 KMZ。

<p align="center">
  <img src="docs/images/create_line.png" alt="新建航线：选择航线类型与机型" width="900" />
</p>

<p align="center">
  <em>新建航线时选择面状、带状、斜面或几何体，并指定飞行器系列与型号</em>
</p>

## 声明

本项目由开发者独立实现，仅供参考。

DJI、大疆、司空、FlightHub、Pilot、经纬、Mavic、Matrice 等名称与标识归各自权利人所有。正文提及这些名称，只为说明导出的 KMZ 遵循公开的 [WPML 文件格式](https://github.com/dji-sdk/Cloud-API-Doc/tree/master/docs/cn/60.api-reference/00.dji-wpml)，以及哪些机型参数被用于规划计算。

航线能否执行、照片数量和飞行安全，以执行端固件和现场条件为准。

---

## 支持的航线

四种航线共用同一张三维地图，在界面中切换。绘制前先设置参考起飞点。

### 面状航线

<p align="center">
  <img src="docs/images/planar-route.png" alt="面状航线规划界面" width="900" />
</p>

<p align="center">
  <em>多边形测区上的正射或倾斜扫描航线</em>
</p>

- **自由多边形测区**：在三维地球上点击绘制，支持不规则边界
- **正射采集**：单组下视航线，适合正射影像与二维建图
- **倾斜采集**：生成倾斜摄影航线，可查看各组长度、预计时间与照片数
- **自动弓字形扫描**：按主航线角度、航高、重叠率计算航线间距与拍照间距
- **主航线角度**：0°～179° 可调，实时重算覆盖路径
- **高度模式**：海拔高度（ASL）、相对起飞点高度（ALT）、相对地形高度（AGL / 仿地）
- **交叉面检测**：测区自相交时提示无法生成航线
- 可导入、导出面状航线 KMZ

### 斜面航线

<p align="center">
  <img src="docs/images/slope-route.png" alt="斜面航线规划界面" width="900" />
</p>

<p align="center">
  <em>立面或斜面测区上的贴面扫描航线</em>
</p>

- 先点基准线两端，再移动鼠标调整斜面角度和高度，单击确认
- **相对被摄面距离**与 **GSD** 联动航线
- 航线方向、旁向重叠率、航向重叠率可调
- 可翻转测区
- 可导入、导出斜面航线 KMZ

### 几何体航线

<p align="center">
  <img src="docs/images/geometric-route.png" alt="多边形棱柱几何体航线" width="900" />
</p>

<p align="center">
  <em>多边形棱柱：底面闭合后拉高度，沿立面和顶面环绕扫描</em>
</p>

<p align="center">
  <img src="docs/images/geometric-route2.png" alt="圆柱几何体航线" width="900" />
</p>

<p align="center">
  <em>圆柱：指定半径和高度后，沿柱面和顶面环绕扫描</em>
</p>

- **多边形棱柱**：底面按多边形绘制，闭合后上下移动鼠标拉高度
- **圆柱**：指定底面中心和半径后拉高度
- 航线方向可选水平或垂直，可选是否包含顶面
- 相对被摄面距离，以及测区顶部、底部海拔（ASL）
- 可导入、导出几何体航线 KMZ

### 带状航线

<p align="center">
  <img src="docs/images/strip-route.png" alt="带状航线规划界面" width="900" />
</p>

<p align="center">
  <em>沿中心线外扩形成的走廊航线</em>
</p>

- 沿中心线逐点绘制，右键结束后再生成航线
- **弓字航线**或**单航线**
- 左、右外扩距离与切割距离可调，可翻转测区
- 航点高度支持海拔、相对起飞点、相对地形三种模式
- 可导出带状航线 KMZ

---

## 航线文件

| 能力 | 说明 |
| --- | --- |
| **WPMZ / WPML 导出** | 四种航线均可生成本地 `.kmz`，内含 `template.kml` 与 `waylines.wpml` |
| **KMZ 导入** | 面状、斜面、几何体可导入对应结构的 KMZ，回填测区与参数后继续编辑 |
| **高度模式** | 面状与带状支持海拔（ASL）、相对起飞点（ALT）、相对地形（仿地 / AGL） |
| **转弯与执行语义** | 导出折线航点，转弯使用 WPML 的 `coordinateTurn`，由执行端平滑过点 |
| **重叠与限速** | 旁向 / 航向重叠率参与航线间距；建议限速与拍照间隔按航向间距计算 |

支持的机型系列（规划侧可选）：**经纬 M30 系列**、**Mavic 3 行业系列**、**Matrice 3D 系列**、**Matrice 4 行业系列**、**Matrice 4D 系列**、**Matrice 5D 系列**、**Matrice 5T**。

> 导出的 KMZ 可导入支持 WPML 的航线库，或拷贝到遥控器执行。具体机型与载荷能力以飞行器厂家公开规格和机端固件为准。斜面、几何体是否可执行，还取决于所选机型是否支持对应航线。

---

## 飞行与地图

- **参考起飞点**：地图点选。仅用于规划预览与过渡段；执行时以飞机真实起飞点为准
- **全局航线速度**、起飞速度、过渡速度可按航线类型分别调节
- **旁向重叠率 / 航向重叠率**驱动航线间距与拍照间距
- **实时统计**：测区面积或走廊范围、航线总长、预计飞行时间、照片数量
- 基于 **CesiumJS** 的三维地球与世界地形；仿地依赖世界地形采样
- 不依赖外部宿主地图注入，开箱即用

---

## 技术栈

- Vue 3 + TypeScript + Vite
- CesiumJS（影像 + 世界地形）
- Element Plus
- Turf.js（测区几何）
- JSZip（KMZ 打包）

---

## 快速开始

**环境要求：** Node.js 18+，推荐使用 [pnpm](https://pnpm.io/)。

```bash
pnpm install
pnpm dev
```

浏览器打开控制台提示的地址（默认 `http://localhost:5180`）。

### 环境变量

复制并编辑 `.env.env.local`（或按需新建本地 env）：

| 变量 | 说明 |
| --- | --- |
| `VITE_CESIUM_TOKEN` | Cesium Ion Token，用于默认影像与世界地形（仿地能力依赖地形） |
| `VITE_PORT` | 开发端口，默认 `5180` |

未配置 Token 时，地图 / 地形可能无法正常加载。可在 [Cesium Ion](https://ion.cesium.com/) 免费申请。

---

## 构建部署

```bash
pnpm build
# 或生产模式
pnpm build:prod
```

产物在 `dist/`。Vite 使用相对路径 `base: './'`，可直接放到 Nginx、OSS 或任意静态托管。

---

## 典型工作流

1. 选择航线类型：面状、斜面、几何体或带状
2. 设置参考起飞点，绘制测区或中心线
3. 调整高度、重叠率、航速等参数，确认面积 / 航程 / 照片数
4. 点击**保存航线**，下载 KMZ
5. 将 KMZ 导入支持 WPML 的航线库，或同步到遥控器执行

反向流程：导入已有的面状、斜面或几何体 KMZ → 继续编辑后再导出。

---

## 目录说明

```
planar-wayline/
├── docs/images/                 # README 截图
│   ├── create_line.png          # 封面：新建航线
│   ├── planar-route.png         # 面状航线
│   ├── slope-route.png          # 斜面航线
│   ├── geometric-route.png      # 几何体航线（多边形棱柱）
│   ├── geometric-route2.png     # 几何体航线（圆柱）
│   └── strip-route.png          # 带状航线
├── public/
├── src/
│   ├── views/components/airlineEdit/
│   │   ├── PlanarRoute.vue      # 航线编辑主界面
│   │   ├── components/          # 四种航线的参数面板
│   │   ├── utils/               # 测区绘制、规划与 KMZ
│   │   └── wpml/                # WPML 动作与常量
│   ├── wayline/                 # 斜面、几何体规划与导出
│   ├── utils/CesiumMap.ts       # Cesium Viewer 初始化
│   └── ...
├── .env.env.local
├── package.json
└── README.md
```

---

## 说明与边界

- 本仓库为**独立前端工程**：不包含航线库云同步、账号权限与后端 API
- 「参考起飞点」仅用于规划预览；机端执行以飞机真实起飞点为准
- 仿地依赖 Cesium 世界地形精度；复杂地形建议在执行端再核对安全高度
- 几何体导出面向平顶直壁一类测区；机型或镜头未适配时无法导出
- 红外拍照等部分 UI 能力可能仍为占位，以当前可导出、可执行为准
