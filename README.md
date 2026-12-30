# 唯手熟尔 · WeiShouShuEr

> 无他，但手熟尔。 —— 欧阳修《卖油翁》

唯手熟尔是一个给程序员练代码肌肉记忆的桌面应用。它把常用的写法、语言特性和算法套路拆成一段段很短的练习，跟着敲、逐字校验，敲错了马上标出来，写完可以直接运行看结果。名字取自卖油翁那句话：看会不算会，手熟了才算。

技术栈是 Tauri v2（Rust）+ React 18 + TypeScript，数据保存在本地 SQLite 里，不依赖网络。

## 功能

- **跟敲练习**：语法高亮、行号、逐字符校验、自动缩进；带虚拟键盘、指法分区提示和下一键高亮
- **挑战模式**：30 秒极速、3 分钟专注、Perfect Run、Combo Rush，本地排行榜，成绩可以导出分享卡
- **实战课程**：写代码自动判题，带隐藏用例；执行器支持 JS、TS、Python、Java、C++（g++ 或 zig）
- **代码审查与调优**：在真实源码里注入缺陷让你找问题，也有结构、可读性、复杂度优化题
- **全栈与算法**：LeetCode 常见题型，TypeScript 接口层、中间件、后端数据层、Nginx / DevOps，以及 Transformer、CUDA 算子等
- **入学诊断**：20 题五维诊断，给出起点建议，也可以跳过直接选课
- **成长记录**：WPM、准确率、Combo、Flow Score，以及模式熟练度、薄弱 token、连续训练天数、语言分布
- **GitHub 导入**：导入真实仓库，自动生成可练习的代码审查题
- **界面**：纸面墨色主题，支持亮色 / 暗色切换；无边框窗口；自带键盘音效

## 课程

`courses/` 下目前有 165 门课程、1299 个步骤，分为跟敲（`typing`）和实战（`coding`）两类：

| 语言 | 跟敲 | 实战 |
|---|---:|---:|
| JavaScript | 11 | 1 |
| TypeScript | 7 | 2 |
| Python | 54 | 40 |
| Java | 21 | 17 |
| C++ | 9 | 1 |
| SQL | 1 | — |
| Vim | 1 | — |
| 合计 | 104 | 61 |

## 运行

需要 Node.js 18+、Rust stable，以及 [Tauri v2 的系统依赖](https://tauri.app/start/prerequisites/)。如果要跑 Java / C++ 的实战判题，另外需要 JDK 和 g++ 或 zig，路径可以在应用里配置。

```bash
git clone https://github.com/MouYuc/WeiShouShuEr.git
cd WeiShouShuEr
npm install

npm run tauri dev      # 开发
npm run tauri build    # 打包 .msi / .exe

npm run typecheck      # TS 类型检查
npm test               # 单元测试
npm run audit:courses  # 课程资产检查
```

## 目录

```
courses/         课程数据，typing/ 与 coding/
  typing/<语言>/<课程>/    course.json + steps/*.json
  coding/<语言>/<课程>/
src/             前端
  components/    editor（编辑器、虚拟键盘）、learn（学习页）、courses、layout、user
  pages/         Welcome、Courses、Diagnostic、Learn、Complete、Import、UserCenter、About
  stores/        Zustand 状态
  services/      Tauri 后端调用
  utils/         音效、判题、统计、诊断、调优
  assets/        图标、背景、字体、音效
src-tauri/       桌面后端（Rust）
  src/commands/  课程、进度、挑战、成长、技能、导入、分享、工具链等命令
  src/executor/  代码沙箱执行（JS/TS/Python/Java/C++/zig）
  src/db/        SQLite schema 与迁移
docs/            文档（更新日志、发布流程、贡献指南等）
scripts/         课程审计、Web 课程构建
```

## 许可

MIT，见 [LICENSE](LICENSE)。

项目源自上游 [CodeStep](https://github.com/ynzz-j/code-step)（MIT），保留其纸面墨色设计语言和课程积累，现在作为独立仓库维护。

---

## English

WeiShouShuEr is a desktop app for building code muscle memory. It turns everyday code patterns, language features and algorithm templates into short typing and coding drills with per-character validation, real execution and instant feedback. The name comes from Ouyang Xiu's *The Oil Peddler*: "nothing special, just practiced hands."

Built with Tauri v2, React 18 and TypeScript. Progress is stored locally in SQLite. Courses cover JavaScript, TypeScript, Python, Java, C++, SQL and Vim, including LeetCode-style problems, code review, optimization and full-stack tasks.

```bash
git clone https://github.com/MouYuc/WeiShouShuEr.git
cd WeiShouShuEr
npm install && npm run tauri dev
```

MIT licensed. Evolved from [CodeStep](https://github.com/ynzz-j/code-step) (MIT).
