<div align="center">

<img src="app-icon.png" width="96" alt="唯手熟尔" />

# 唯手熟尔 · WeiShouShuEr

**把高频代码敲成手指本能。**

编程肌肉记忆训练器 —— 30 秒微练习、逐字符校验、真实代码执行与即时反馈

[![License](https://img.shields.io/badge/license-MIT-2b2b2b?style=flat-square)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-v2-2b2b2b?style=flat-square)](https://tauri.app)
[![React](https://img.shields.io/badge/React-18-2b2b2b?style=flat-square)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-2b2b2b?style=flat-square)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-2021-2b2b2b?style=flat-square)](https://www.rust-lang.org)

</div>

> 陈康肃公善射，当世无双，公亦以此自矜。尝射于家圃，有卖油翁释担而立，睨之久而不去。见其发矢十中八九，但微颔之。
> 康肃问曰：「汝亦知射乎？吾射不亦精乎？」翁曰：「无他，**但手熟尔**。」
> —— 欧阳修《卖油翁》

**唯手熟尔**（WeiShouShuEr）是一个面向程序员的代码肌肉记忆训练器：把日常高频写法、语言特性与算法套路拆成一段段可跟敲的短练习，用逐字符校验、虚拟键盘、连击反馈和真实执行环境，把「看懂了」练成「不用想也能写出来」。

---

## ✨ 核心特性

### ⌨️ 跟敲训练
- **逐字符校验**：关键字、字符串、数字分色高亮，行号与墨色光标随行；敲错即时砖红提示
- **智能缩进**：IDE 式自动对齐，缩进与对齐空格自动补齐，只敲有效字符
- **虚拟键盘**：下一键反白提示、物理按键同步、指法分区参考，敲对绿闪 / 敲错红抖，三套键帽皮肤
- **挑战模式**：`30 秒极速` / `3 分钟专注` / `Perfect Run` / `Combo Rush`，本地排行榜与可分享成绩卡

### 🧭 课程体系
- **双轨入口**：入学诊断卷（20 题五维诊断）推荐起点轨道，也可以直接自由选课
- **跟敲课程**（`typing`）：从语言基础到高频写法、React Hooks、SQL、Vim，单段 30 秒内可完成
- **实战课程**（`coding`）：在真实项目语境里写代码，自动判题 + 隐藏用例，覆盖：
  - **LeetCode 算法**：数组哈希、双指针、滑动窗口、链表、二叉树、二分、贪心区间、动态规划
  - **从零手写**：基础语法、集合、项目实战
  - **代码审查**：真实源码注入缺陷，训练边界、安全、逻辑与代码品味
  - **代码调优**：结构、可读性、双指针、前缀和 / 二分优化
  - **全栈实战**：TypeScript 接口层、中间件、后端数据层、Nginx / DevOps
  - **前沿方向**：Transformer 算子、CUDA 算子基础、FastAPI 后端任务

### ⚙️ 真实执行底座
- **多语言执行器**：JavaScript / TypeScript / Python / Java / C++（支持 zig 与 g++ 工具链）
- **批量判题**：逐用例运行、隐藏用例判定、TS 类型检查
- **环境预检与工具链配置**：JDK、C++ 编译器、TypeScript 运行时一键检测与路径配置
- **GitHub 导入拆解**：导入真实仓库，自动生成可练习的代码审查 / 拆解实战题

### 📈 反馈与成长
- **实时指标**：WPM、准确率、Combo、Flow Score，结算卡展示历史最佳差值、亮点与弱点
- **成长面板**：模式熟练度、薄弱 token 统计、最佳纪录、连续训练天数、语言分布
- **纸面墨色视觉**：暖白纸面 + 1px 细线 + 等宽小标签，暗色纸面一键切换，克制的动效与提示音

### 🖥️ 桌面体验
- **无边框窗口**：自定义标题栏（最小化 / 最大化 / 退出）融入页头，整条可拖拽
- **本地优先**：SQLite 存储进度、设置与成长数据；音效资源本地打包，离线可用

---

## 📚 课程一览

共 **165 门课程 / 1299 个练习步骤**（`courses/` 目录）：

| 语言 | 跟敲课程 | 实战课程 |
|---|---:|---:|
| JavaScript | 11 | 1 |
| TypeScript | 7 | 2 |
| Python | 54 | 40 |
| Java | 21 | 17 |
| C++ | 9 | 1 |
| SQL | 1 | — |
| Vim | 1 | — |
| **合计** | **104** | **61** |

---

## 🛠 技术栈

| 层 | 选型 |
|---|---|
| 桌面框架 | Tauri v2（Rust） |
| 前端 | React 18 + TypeScript + React Router |
| 状态 | Zustand |
| 编辑器 / 跟敲面 | 自研字符渲染器 + CodeMirror 6 |
| 虚拟键盘 | react-simple-keyboard |
| 样式 | Tailwind CSS + 语义化设计令牌 |
| 构建 | Vite 5 |
| 存储 | SQLite（`rusqlite`）+ localStorage |
| 音频 | Web Audio API |

---

## 📁 项目结构

```text
├── courses/                  # 课程资产（typing 跟敲 + coding 实战）
│   ├── typing/<语言>/<课程>/  # course.json + steps/*.json
│   └── coding/<语言>/<课程>/
├── src/                      # 前端
│   ├── components/           # editor（编辑器/虚拟键盘）· learn（学习面）· courses · layout · user
│   ├── pages/                # Welcome · Courses · Diagnostic · Learn · Complete · Import · UserCenter · About
│   ├── stores/               # Zustand 状态（会话 / 跟敲 / 连击 / 成长 / 挑战 …）
│   ├── services/             # Tauri 后端桥接
│   ├── utils/                # 音效 / 判题 / 统计 / 诊断 / 调优
│   └── assets/               # 图标、背景、字体、音效包
├── src-tauri/                # 桌面后端（Rust）
│   └── src/
│       ├── commands/         # 课程、进度、挑战、成长、技能、导入、分享、工具链…
│       ├── executor/         # 沙箱代码执行（JS/TS/Py/Java/C++/zig）
│       ├── db/               # SQLite schema 与迁移
│       └── models/           # 数据模型
└── scripts/                  # 课程审计 / Web 课程构建脚本
```

---

## 🚀 快速开始

### 环境要求
- Node.js 18+
- Rust（stable）与 [Tauri v2 系统依赖](https://tauri.app/start/prerequisites/)
- 可选：JDK 21、zig / g++（用于 Java / C++ 实战判题，可在应用内配置）

### 开发与构建

```bash
git clone https://github.com/MouYuc/WeiShouShuEr.git
cd WeiShouShuEr
npm install

npm run tauri dev      # 开发模式
npm run tauri build    # 打包桌面安装包（.msi / .exe）

npm run typecheck      # TypeScript 检查
npm test               # 单元测试（Vitest）
npm run audit:courses  # 课程资产审计
```

> 重新生成应用图标：`python generate_icon_v4.py master && npx tauri icon app-icon.png && python generate_icon_v4.py all`

---

## 📄 许可与致谢

- 本项目以 [MIT License](LICENSE) 开源。
- 源自上游 [CodeStep](https://github.com/ynzz-j/code-step)（MIT）：保留了其纸面墨色设计语言与课程积累，并在此基础上独立演化。
- 设计语言参考 XiangHua 设计系统。

<div align="center">

**无他，但手熟尔。**

</div>

---

## English

**WeiShouShuEr** (*"Nothing special — just practiced hands"*, from Ouyang Xiu's *The Oil Peddler*) is a code muscle-memory trainer for developers. It breaks everyday code patterns, language features and algorithm templates into 30-second micro-drills with per-character validation, real execution, and instant feedback — until syntax becomes finger instinct.

- **Typing drills** — syntax-highlighted typing surface, smart indentation, virtual keyboard with next-key hints and finger zones, four challenge modes, shareable result cards.
- **Practice courses** — placement diagnostic with dual-track entry; 165 courses / 1299 steps across JavaScript, TypeScript, Python, Java, C++, SQL and Vim, including LeetCode algorithms, code review, optimization, full-stack tasks and from-scratch projects.
- **Real execution** — sandboxed runners for JS / TS / Python / Java / C++ (g++ or zig), hidden test cases, TS type-checking, toolchain auto-detection.
- **Growth tracking** — WPM, accuracy, combo, Flow Score, pattern mastery, weak tokens, streaks and language distribution, stored locally in SQLite.
- **Desktop** — Tauri v2 + React 18 + TypeScript + Vite 5, frameless paper-and-ink UI with light/dark themes and bundled sound pack.

```bash
git clone https://github.com/MouYuc/WeiShouShuEr.git
cd WeiShouShuEr
npm install && npm run tauri dev
```

MIT licensed. Evolved independently from [CodeStep](https://github.com/ynzz-j/code-step) (MIT).
