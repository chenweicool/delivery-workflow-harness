# Delivery Workflow V4

## 工作区

一个工作区对应一个需求。代码和自动化测试留在应用仓库，`input/` 与 `context/` 提供背景，`workspace/` 和 `test/` 按需保存共享资料。工作区没有必填的过程文档。

## 开发过程中

开发者描述目标，Agent 自主验证。风险决定限制具体操作。未决和已拒绝的事项影响正式交付，其他工作可继续。取消只适用于已放弃且确认未执行的方案。模板和运行时共用 `templates/workspace/.workflow/workflow.json` 的定义。

## 交付与发布

`dw delivery collect` 从真实应用 XML 生成报告，创建缺失的上线清单草稿，并将代码和证据索引存入 `.workflow/delivery.json`。`dw delivery validate` 与工作台根据实际内容推导就绪状态，`dw done` 仅用于可选交接。

代码指纹包含应用版本、已暂存、未暂存与未跟踪的改动。发布确认还关联两份报告、已批准的风险决定和 `delivery/上线准备/` 下所有文件的路径与内容。只改配置时复用原测试证据。笔记和回放材料不会使发布确认失效。真实发布由人负责。
