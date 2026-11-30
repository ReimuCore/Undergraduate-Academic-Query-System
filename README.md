# 学业审核助手

导入专业培养方案和教务成绩单，查看学分、成绩统计、课程完成情况与毕业条件。培养方案由 LLM 提取，成绩单解析与审核计算由程序完成。

## 网站如何使用

1. 打开 [测试网站](https://49.233.206.235/)，输入组内提供的访问账号和密码。
2. 首次使用进入 **档案导入**，选择培养方案（.docx / .pdf）和成绩单（.xlsx / .dbf / .txt），点击 **解析并预览**。
3. 如果识别到多套方案，选择自己的专业和培养类型。核对黄色圆点提示、待归类课程及选修方向，需要时调整对应课程或计入类别。
4. 点击 **确认并保存档案**，即可使用左侧其他页面。已有档案时，可以沿用当前方案导入新成绩单。
5. 在 **当前档案** 中切换、重命名或删除档案。保存前的解析预览在当前标签页切页、刷新后可恢复。

档案保存在当前浏览器中，换浏览器、换设备或清除浏览器数据后不会自动同步。网站结果用于学业安排参考，最终以学校认定为准。

## 整个项目的简要结构

| 目录或文件 | 内容 |
| --- | --- |
| src/views/ | 五个业务页面 |
| src/components/ | 导入弹窗、课程对应提示、分类树、规则树等组件 |
| src/stores/ | 正式档案状态、未保存的导入草稿 |
| src/services/ | 文件解析、课程对应、统计、审核和本地存储 |
| src/types/、src/config/ | 数据类型及总课与分项等业务配置 |
| scripts/llm/ | Word/PDF 提取、提示词、JSON Schema、模型接口 |
| scripts/server.mjs | 线上网页服务、访问保护和解析接口 |
| scripts/transcript/ | 成绩单及课程对应的自动测试 |
| 测试数据/、docs/ | 可手动导入的测试文件、模块及部署说明 |

整体流程：文件导入 → 提取和校验 → 用户核对 → 保存档案 → 各页读取同一套数据并计算。

## 每个板块实现什么

| 板块 | 功能 |
| --- | --- |
| 学业概览 | 展示学分、已通过课程均分、绩点和主要待完成事项 |
| 学业档案 | 查看全部考试记录，筛选未通过、待确认等课程；支持编辑和导入成绩 |
| 培养方案 | 查看课程分类、课程详情、学分规则树，选择修读方向 |
| 毕业审核 | 对照当前学年查看往年必修待完成、选修额度和总学分进度，导出报告 |
| 档案导入 | 导入文件、预览结果、调整课程对应与类别，保存和管理多个档案 |

没有导入完整档案时，仅开放“档案导入”。网站没有预装学生或默认培养方案。

## 关键数据结构的设计

**培养方案、原始考试记录和计算结果分别保存。** 一门课程可以有多次考试，不能用课程代码代替考试记录的唯一标识。

| 对象 | 关键字段 | 设计目的 |
| --- | --- | --- |
| StudentProfile | id、name、studentNumber、enrollmentYear、selectedPlanId | 身份与所选方案；姓名、学号从成绩单读取 |
| CurriculumPlan | categories[]、courses[]、rules[]、structured | 前端使用的方案，保留模型原始结构 |
| CourseCategory | id、parentId、requiredCredits、countsTowardTotal | 分类树；避免父子额度重复累加 |
| PlanCourse | id、code、name、credits、categoryId、suggestedSemester | 课程目录；课号可以缺失，内部引用仍用 id |
| CourseAttempt | id、courseCode、semester、gradeDisplay、outcome、recognizedCourseId、recognitionStatus | 每次考试独立保存，关联方案时不覆盖原始课号和成绩 |
| StructuredRule | scope、modality、expression、sourceIds | 规则适用范围、递归表达式与原文依据 |

模型返回顶层为 { schemaVersion: 3, plans: [...] }。每套方案还包含课程池 coursePools[]、跨方向抵用许可 creditTransfers[] 和待核对问题 issues[]。

规则树常见节点：AND 全部条件、OR 任一分支、CHOOSE 指定数量、CREDITS 学分额度、COURSE 指定课程；无法可靠表达的条件用 REVIEW 保留待核对。

课程汇总、均分、绩点和审核结论从上述数据派生，重复考试不重复计学分。详见 [模块与数据说明](docs/implementation.md)。

## 需要注意的问题

- **LLM 结果需要核对。** 校验能发现结构和引用错误，不能保证课程无遗漏或完全理解原文；原文件矛盾也不能自动替学校解释。
- **课程对应有边界。** 唯一同课号且学分一致时允许名称差异；唯一同名异码也可自动对应，并用黄点提示。候选不唯一、学分冲突等情况需人工处理。
- **通识选修通常没有完整目录。** 明确的原分类可用于归类；缺少依据时保留待归类，不能凭名称猜定公共艺术或五史资格。
- **重复考试取最高有效成绩。** 作废记录不计；同课后续已有实际成绩时，旧缓考不再阻塞计算。真实零分仍算未通过。
- **绩点沿用教务导出值。** 缺少绩点就不展示数值，不用统一公式从百分制换算；文字成绩也不擅自换成分数。
- **阶段目标不是毕业结论。** 按当前学年和建议修读时间计算；缺少建议学期的要求可能未纳入阶段目标，但仍需核对毕业条件。总学分够不代表必修与分类条件都满足。
- **暂未完整支持转专业和复杂替代认定。** 可人工对应课程，但不能自动推断学校批准的替代规则。
- **文件与配置。** 培养方案上限 10 MB，同一服务实例同时处理一个解析任务；扫描件需有可提取文字。密钥只放服务端，不放前端代码或 VITE_ 变量。

## 本地运行

使用 Node.js 24。先执行 npm ci，再把 llm.config.example.json 复制为 llm.config.local.json，填写 baseUrl、model、apiKey。该配置文件已被 Git 忽略。

运行 npm run dev，打开终端提示的地址，默认是 http://localhost:5173/。仅导入成绩单、查看已有档案不需要调用模型。

| 命令 | 用途 |
| --- | --- |
| npm run build | TypeScript 检查与构建 |
| npm run test:transcript | 成绩解析、对应与统计测试 |
| npm run test:application | 档案保存、迁移和草稿恢复测试 |
| npm run test:curriculum | 结构化规则及接口校验测试 |
| npm run test:server | 网页服务、访问保护和路由测试 |

这些测试使用本地数据或假接口，不调用真实 LLM。llm:check、llm:refine 和网页首次解析新方案会调用已配置的 API。

## 更多说明

- [模块实现、计算规则与接口](docs/implementation.md)
- [导入字段来源与缺失原因](docs/import-field-coverage.md)
- [泛化检查记录](docs/import-generalization-review.md)
- [服务器部署与配置](docs/deployment.md)
- [项目分工表](docs/分工表.md)
- [三组跨学院测试数据](测试数据/多学院测试/说明.md)
