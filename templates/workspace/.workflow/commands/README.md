# V3 命令说明

正常交付只有一个 Agent 命令：`execute-delivery.md`。测试优先被集成在 Work Run 内部，不增加新的命令、阶段或人工确认点。

```text
准备输入
  -> 自主交付 Work Run（按单个行为循环 RED、GREEN、REFACTOR，并持续 Review、修复）
  -> 三份正式交付物
  -> 人工发布确认
```

高风险不是固定阶段，而是 Work Run 中按条件触发的决策 Seam。需求变动和缺陷修复默认留在当前 Work Run 内处理。
