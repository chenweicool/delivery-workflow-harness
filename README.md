# Delivery Workflow V4

一个需求一个工作区。日常开发时直接说要改什么，Agent 自主选择代码、测试和验证方式。需求变化、修复缺陷和返工都可以留在当前目录继续。

## 快速开始

```powershell
dw init "导出日期修正" --owner "张三" --demand-url "https://example.internal/demand/123" --output-root "C:\code\ai-workspaces"
cd 'C:\code\ai-workspaces\导出日期修正'
```

在 Codex 或 Claude 中打开该目录，关联应用代码后直接说明目标。例如“修正导出日期错位，补一个能复现的回归测试，告诉我验证结果”。

从领域资料发现的应用只作参考，放入本需求的工作树后才纳入交付。领域资料和技术方案可选。可以用 `dw input import <文件>` 追加材料。`dw status`、`dw next` 和 `dw handoff` 按需使用。简单修改无需更新流程状态。

| 目录 | 用途 |
| --- | --- |
| `input/` | 原始需求与规范化的 request.md |
| `context/` | 当前需求背景、可选领域信息和规则 |
| `apps/` | 本需求的应用工作树，自动化测试跟随应用代码 |
| `workspace/` | 需要时保存分析、技术方案或 Review 笔记 |
| `test/` | 可复用的用例、数据、冒烟、回放与 UAT 证据 |
| `delivery/` | 正式报告与上线准备 |
| `.workflow/` | 工具维护的状态、证据索引、决策和发布确认 |

## 开发和验证

建议在能复现的场景采用测试先行。可按 `RED → GREEN → REFACTOR` 小步实现，配置或文档修改选择相应校验。无需补齐统一模板。

有外部测试时，从 `test/测试说明.md` 或已有用例开始。MCP 是否能执行回放取决于实际工具、目标环境与授权。记录本次输入、预期、实际、环境、版本和未测项，不能沿用历史通过结论。

对未明确的资金语义、数据库变更、跨应用契约、删除、共享组件、外部写入或归属不明的事项，只暂停对应操作。已确认范围内可继续工作。待决或已拒绝的事项需在交付前处理。只有确认放弃且未执行的方案才可由人关闭，保留原决定。

## 准备交付

在应用仓库运行测试与 JaCoCo 后，在需求根目录执行 `dw delivery collect`。首次采集创建可编辑草稿。补充上线清单后执行 `dw delivery validate`，就绪后由人在控制台确认发布。无需额外执行 `dw done`。也可以在控制台的“交付与确认”页采集报告和刷新核验。

| 内容 | 维护方式 |
| --- | --- |
| `delivery/单元测试报告.md` | 采集 Surefire/Failsafe XML，列出应用版本、结果与证据 |
| `delivery/字节码覆盖率报告.md` | 采集 JaCoCo XML，按 INSTRUCTION 统计字节码覆盖率 |
| `delivery/上线准备/上线清单.md` | 团队维护本次上线变更、上线验证和回滚方案。按需附 SQL、Apollo、RocketMQ、XXL-JOB 等文件 |

- 修改代码后重测受影响的应用并重新采集。重复采集保留上线清单和附件。
- 只修改清单或附件时，重新校验并人工确认即可。笔记与测试说明不影响确认。
- 校验仅覆盖本地证据一致性与清单完整性。上线内容的正确性由人复核。工具不会自动发布。

## 安装和本地开发

```bash
npm install -g delivery-workflow-harness
dw start
```

默认控制台地址为 `http://127.0.0.1:3040`。在源码目录可直接运行 `node bin/delivery-workflow.js help` 或 `npm start`。本版本适用于新建 V4 工作区。历史目录保留原结构，请用对应版本工具准备交付。

```bash
npm run check
npm run test:regression
npm pack --dry-run
```

详见[快速开始](docs/quick-start.md)、[交付指引](templates/workspace/.workflow/commands/execute-delivery.md)和[发布与维护](docs/npm-release-and-maintenance.md)。
