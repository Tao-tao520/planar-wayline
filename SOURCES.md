# 逆向方法

航线算法以 [REA](https://github.com/morluto/rea) 对大疆司空 2 的逆向结果为准，不在本地另写一套。

做法是抓 `fh.dji.com` 的航线编辑请求，把航线 JS 和 wasm 下载到本地做静态分析，再用 TypeScript 按分析结果重写。抓取文件只留在本地研究目录，不放进页面代码，也不提交。

几何体航点由 `libppe.wasm` 的 `_generate_waylines_json` 生成。页面上的圆弧轨迹由 `libwpmz.wasm` 的 `_WebGenerateWaylineTrajectory` 生成。前端脚本里只有表单字段和测区面积，没有 S 形爬升公式。没有登录后的生成结果之前，页面不画推测航线。

# 资源与数据来源参考

- 大疆司空2网站：https://fh.dji.com/organization/fb1d4a20-4b63-4f57-9f7f-af4b574d1013/project/2c0d38fa-294b-4073-8074-e0aa12184fce#/wayline
- kmz 航线格式: https://github.com/dji-sdk/Cloud-API-Doc/tree/master/docs/cn/60.api-reference/00.dji-wpml
- 大疆机场2参数：https://enterprise.dji.com/cn/dock-2/specs
- 大疆机场3参数：https://enterprise.dji.com/cn/dock-3/specs
- 大疆机场4参数：https://enterprise.dji.com/cn/dock-4/specs

# 设备说明
- 大疆机场2对应无人机为M3TD/M3D
- 大疆机场3对应无人机为M4TD/M4D
- 大疆机场4对应无人机为M5TD


# 页面说明

- 参考大疆司空2，绘制航线前需要选择设备及航线类型
<p align="center">
  <img src="docs/images/create_line.png" alt="新建航线" width="900" />
</p>