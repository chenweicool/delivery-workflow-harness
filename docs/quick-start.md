# Delivery Workflow V4 快速开始

## 创建需求

```powershell
dw init "导出日期修正" --owner "张三" --demand-url "https://example.internal/demand/123" --output-root "C:\code\ai-workspaces"
cd 'C:\code\ai-workspaces\导出日期修正'
```

可追加 `--context "背景与约束"`。领域资料是可选项，用 `--domain <本地目录或Git地址>` 指定。推荐的 Skill 默认关闭，只在用户显式安装并启用后可用。

按需导入本地材料。Markdown、纯文本和 DOCX 会规范化到 `input/request.md`，原件保存在 `input/source/`。

```powershell
dw input import '<文件或目录>'
```

## 日常开发

在 Codex 或 Claude 打开工作区，直接说明改动和需要验证的行为。优先使用本需求 `apps/` 中的独立 Git 工作树，避免多个需求共用一个可写目录。确认当前分支，保护已有改动。简单缺陷通常只需修改应用里的实现和测试。

`workspace/` 可放中文技术方案或排查笔记。测试需要多人复用时再增加 `test/测试说明.md`、脱敏样本或回放结果。能复现时先写回归测试。只查状态时使用 `dw next` 或 `dw status` 即可。

## 需要决策时

```powershell
dw risk report --type financial --scope "计费口径" --impact "可能影响账单金额" --rollback "还原原有规则"
dw risk list
```

只暂停该操作。支持 `database`、`financial`、`api-contract`、`deletion`、`shared-component`、`external-write` 和 `ownership-unknown`。同一待决事项按类型、范围、影响、回退方案去重。决定只适用于原范围。

人工批准可执行 `dw risk approve R-001 --note "已确认范围"`，拒绝可执行 `dw risk reject R-001 --note "保留原规则"`。仅当方案已放弃且从未执行，才由人使用 `dw risk cancel R-001 --not-executed --note "方案已移出范围"` 关闭待决或已拒绝记录。关闭不授予执行权限。

## 需要交付时

在各 Java 应用内运行项目自身的测试和覆盖率命令，确认以下 XML 来自本次代码。采集器读取应用根目录的 Maven 输出。

- `target/surefire-reports/TEST-*.xml` 或 `target/failsafe-reports/TEST-*.xml`
- `target/site/jacoco/jacoco.xml` 或 `target/site/jacoco-aggregate/jacoco.xml`

回到需求根目录执行 `dw delivery collect`。报告由工具维护，首次创建 `delivery/上线准备/上线清单.md`，已有文件和附件不会被重写。保留三个二级标题，写清本次实际执行的操作。以下为无额外配置的示例。

```markdown
## 上线变更

在目标环境灰度部署导出服务，本次无额外配置。

## 上线验证

导出一张跨日账单，核对文件日期和业务日期一致，检查导出错误率。

## 回滚方案

日期仍然不一致或错误率异常时停止灰度，将导出服务恢复到上一稳定版本。
```

有配置或脚本时放入 `delivery/上线准备/` 并用相对路径引用。详见[上线说明](../templates/workspace/.workflow/commands/execute-delivery.md)。执行 `dw delivery validate`，ready 后在控制台核对并确认，或由人明确执行 `dw release approve --note "已核对本次上线内容"`。确认只记录决定。

第一次采集无法独立证明 XML 与代码的对应关系，应由执行人核对。后续代码变化时，工具会拒绝沿用上次未刷新的测试或覆盖率文件。只改上线清单和附件时重新校验即可，已确认内容变动需再次人工确认。
