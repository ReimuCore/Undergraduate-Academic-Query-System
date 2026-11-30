# 模块与数据说明

## 培养方案导入

`src/services/imports/parseFiles.ts` 请求 `POST /api/curriculum/import`。开发环境由 Vite 插件提供接口，线上由 `scripts/server.mjs` 提供。

服务端依次完成文件检查、Word/PDF 文本提取、模型请求、结果规范化、JSON Schema 与引用校验。提示词在 `scripts/llm/prompt.txt`，返回定义在 `scripts/llm/schema.json`。每次新解析请求一次模型。

`StructuredPlan` 保留模型结果，`llmPlan.ts` 将其转换为前端的 `CurriculumPlan`。`sourceIds` 中的 `word:t5.r21`、`pdf:p2` 等位置用于追溯。原始空值不视为已知零学分，未支持条件保留待核对。

分类层级放在 `categories[]`，目录放在 `courses[]`，选课逻辑放在 `rules[].expression`。例如“两个方向任选一个，各修满 17.5 学分”：

```json
{
  "op": "OR",
  "label": "专业方向任选一个",
  "children": [
    { "op": "CREDITS", "label": "方向一", "min": 17.5, "selector": { "kind": "set", "categoryIds": ["direction_1"], "courseIds": [], "poolIds": [] } },
    { "op": "CREDITS", "label": "方向二", "min": 17.5, "selector": { "kind": "set", "categoryIds": ["direction_2"], "courseIds": [], "poolIds": [] } }
  ]
}
```

上述 ID 仅为示例。`selector.kind=set` 选取所列课程、分类后代及课程池的并集；`all` 选取全部课程。跨方向抵用由 `creditTransfers` 表达，同一课程学分只分配一次。`CHOOSE` 限制用于满足条件的分支数量，不禁止额外选课。

主修必需规则参与毕业审核；辅修、第二专业、建议和方案设计要求保留其适用范围。未知范围、原文歧义、抵用去向不明确时不能自动判为通过。

## 成绩单解析与课程对应

两处成绩导入入口共用 `parseGradeFile → createTranscriptState → saveImportedProfile`。

| 文件（src/services 下） | 职责 |
| --- | --- |
| imports/gradeParser.ts | 读取 Excel、DBF、TXT，统一表头并校验原始字段 |
| imports/personalState.ts | 创建档案、调整课程对应及人工类别 |
| imports/classification.ts | 同课号、同名异码和开放选修归类，保留人工选择 |
| imports/physicalEducation.ts | 将明确体育项目按首次正常修读时间对应连续体育课 |
| imports/courseComposition.ts | 建立总课与必修分项的目录、关联和规则 |
| transcript.ts | 保存原始考试，派生最高成绩、缓考及合成课程结果 |

Excel 读取有效成绩工作表；DBF 按字节宽度读取 GBK 字段；TXT 支持 UTF-8、UTF-16 及 GBK/GB18030 制表符文本。必需表头为学年、学期、课程代码、课程名称、学分、成绩，并兼容常见别名。

`PersonalRecord` 是解析中间记录，包含课程、学期、成绩、绩点、分类、作废标记及 `rawFields`。转换后的 `CourseAttempt` 增加修读结果、认定状态、方案关联等应用字段。

`id` 标识一次考试，`courseCode` 是原课程代码，`recognizedCourseId` 指向方案课程。多个原课号可对应同一方案课程，因此汇总优先按关联后的课程合并，不能只按原课号统计。

`outcome` 区分通过、未通过、在修、待出分；`recognitionStatus` 区分已认定、待确认、不计入、未提供。两者相互独立。黄点表示匹配差异，不等同于未对应；自动对应后的课程可参与试算。

同一学生沿用方案重导时继承已确认的对应和人工分类。导入保存为新档案，原档案保留；旧成绩单中本次未提供的记录不会自动拼入。

## 统计与审核

- 每次考试保留原值，汇总采用最高有效成绩，同一对应课程只计一次学分。文字与数值无法比较时不猜测换算。
- 均分采用已通过、数值成绩且学分大于零的记录，按学分加权。GPA 使用最高成绩记录的教务绩点，按学分加权；应计课程有绩点缺失或成绩无法比较时不输出整体 GPA。
- 作废记录不参与计算。缓考表示未出分；同课已有后续实际成绩时忽略旧缓考的计算影响，原记录仍保留。真实数值零分仍算未通过。
- 未通过清单按已对应课程合并；同课有有效通过成绩时不再列入，失败历史仍在全部记录中。
- 体育顺序、学分或目录有歧义时留待核对，不用文件行序猜测。
- “形势与政策教育”默认配置 8 项必修分项，全部通过才完成总课。配置在 `src/config/courseCompositions.ts`，总课课号和学分读取方案。不增加虚构考试，不推算总评分数或绩点。
- `academicAudit.ts` 计算阶段目标、必修待修和选修额度；`auditCalculator.ts`、`structuredAudit.ts` 计算毕业规则及递归表达式。先修检查使用首次通过时间，成绩汇总仍取最高分。
- 建议学期缺失时不编造时间。总学分、分类额度和必修课程分别检查，不能相互替代。

## 状态和存储

正式档案存在 `localStorage` 的 `uaqs.academic.profiles.v1` 中，包含学生、方案、全部考试和报告等快照；`selectedId` 指向当前档案。没有独立的用户数据库和跨设备同步。

`importDraft.ts` 使用 `sessionStorage` 的 `uaqs.import.draft.v1` 保存未确认草稿。切页或刷新可恢复解析、方向选择和核对修改，不保存原始文件字节；关闭标签页后的恢复不在保证范围内。

相同内容的方案按 SHA-256 复用当前导入结果。更换成绩单保留方案解析；更换方案内容清除相关预览；保存成功或清空导入后清理草稿。

## 服务端与后续扩展

模型配置仅由服务端读取。本地使用 `llm.config.local.json`，线上使用服务端环境变量或 `UAQS_LLM_CONFIG_FILE`。解析存档在服务端私有目录，个人档案仍在各自浏览器。

服务端提供 Basic Auth、同源检查、格式与大小限制、单实例解析锁及 `/api/health`。日常网站入口与独立调试查看器不同。

如需数据库与正式账号，可替换 `repository.ts` 及业务 service 的本地读写。迁移审核到后端时，应保留方案与考试标识、规则表达式和原始记录。运维配置见 [部署说明](deployment.md)。
