# LabNotes · AI 移动生物实验记录与 SOP 助手

[![Try Web PWA](https://img.shields.io/badge/Try_Web_PWA-在线体验-0D7A6F?logo=googlechrome&logoColor=white)](https://labnotes.153345.xyz)
[![Download Android APK](https://img.shields.io/github/v/release/ProgrammerAyaka/LabNotes?label=Download%20APK&color=0E7C6B&logo=android)](https://github.com/ProgrammerAyaka/LabNotes/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)
[![Expo](https://img.shields.io/badge/Expo-~58.1-000020.svg)](https://expo.dev/)
[![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB.svg)](https://reactnative.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6.svg)](https://www.typescriptlang.org/)

**LabNotes** 是一款面向生物湿实验新手与科研人员的开源移动端实验助手（支持 iOS / Android / Web）。它帮助你在实验台前把零碎的口头交代、随手拍摄的过程/结果照片和碎片备注，实时转化为结构化的规范实验报告，并逐步沉淀为可复用、可分享的个人标准 SOP。

> **隐私优先 · 本地存储**：所有实验记录与实验照片均仅保存在你自己的设备本地（原生端存储于应用私有目录与 `expo-secure-store`，Web/PWA 端经压缩存于浏览器 IndexedDB），支持随时导出 `.json` / `.zip` 备份并在手机与网页间无损迁移；在线体验版已内置免费体验 AI，也随时支持切换为自带密钥（BYOK）或离线演示模式（Mock）。

---

## 在线体验与下载

### 方式一：免安装在线体验（Web / PWA · 支持 iPhone / Android / 电脑）

不想下载安装包或暂时没有配置自己的 API Key？直接用浏览器打开即可零门槛体验全部核心功能：

* **[点击立即体验 LabNotes 在线版（https://labnotes.153345.xyz）](https://labnotes.153345.xyz)**

> **Web / PWA 使用提示**：
> - **开箱即用**：已内置免费体验 AI（含每日体验额度，日常实验充裕），无需注册账号、无需填 Key；重度使用可随时在底栏 **AI 设置** 中切换为你自己的 API Key。
> - **添加到手机主屏幕（强烈推荐）**：
>   - **iPhone / iPad（Safari）**：打开后点击底部「分享 📤 → 添加到主屏幕」，即可全屏运行如原生 App；
>   - **Android（Chrome / Edge）**：打开后点击顶部提示条「立即安装」即可添加到桌面；
>   - **微信内打开**：建议点击右上角「⋯ → 在浏览器中打开」，可获得最佳拍照、PDF 导出与桌面安装体验。
> - **数据互通**：Web 端导出的 `.zip` 完整备份包（含全部实验照片）可直接导入 Android APK，反之亦然。

### 方式二：下载 Android 安装包（`.apk`）

需要离线原生体验或后台锁屏强提醒？前往 Releases 页面下载最新 Android 安装包：

* **[点击下载最新 Android APK（GitHub Releases）](https://github.com/ProgrammerAyaka/LabNotes/releases/latest)**

> **安装与升级提示**：
> - 首次安装：下载 `.apk` 后在手机上允许「安装未知来源应用」即可安装。
> - 覆盖升级：若手机上已安装旧版 LabNotes，**请勿卸载**，直接安装新版 APK 即可无损保留原有 SOP 与实验记录。
> - iOS 用户推荐使用上方 **Web / PWA（添加到主屏幕）**，或自行通过源码 / EAS Build 构建安装（见下方「快速开始」）。

---

## 界面预览

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/01-home-plan.jpg" width="240" alt="实验台与拍照识别 SOP" /><br />
      <sub><b>1. 实验台规划与 SOP 识图导入</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/02-step-execution.jpg" width="240" alt="步骤防坑提醒与快捷倒计时" /><br />
      <sub><b>2. 步骤指引、防坑提醒与倒计时</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/03-ai-photo-caption.jpg" width="240" alt="AI 识图图注与规范记录补全" /><br />
      <sub><b>3. AI 识图图注与胶图质检排错</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/04-recipe-calculator.jpg" width="240" alt="配液与稀释计算器" /><br />
      <sub><b>4. 配液缩放与溶液稀释计算器</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/05-structured-report.jpg" width="240" alt="结构化实验报告与导出" /><br />
      <sub><b>5. 结构化实验报告与 MD/PDF 导出</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/06-personal-sop.jpg" width="240" alt="个人标准 SOP 沉淀与迭代" /><br />
      <sub><b>6. 个人标准 SOP 沉淀、分享与升级</b></sub>
    </td>
  </tr>
</table>

---

## 核心功能

### 1. 动前规划：从模糊想法或纸质 Protocol 到可执行清单
* **AI 步骤规划与必拍打卡点**：只需输入模糊的实验标题（如“跑蛋白胶”）及零碎补充，AI 自动生成 5–7 步清晰操作清单、避坑提醒与 2–3 个关键“必拍照片打卡点”。
* **大项目上下文衔接**：支持创建科研大项目并归类历史实验，AI 规划今日步骤时自动衔接该项目近期的实验进展与遗留建议。
* **拍照/文本导入 SOP**：直接拍摄白板笔记、手写实验注意事项或粘贴冗长文本 Protocol，由视觉/语言模型拆解为标准分步清单。

### 2. 动中记录：适配实验台双手受限场景
* **拍照绑定步骤 + 自动生成规范图注**：在对应步骤下随手拍照并附上几个碎字备注（如泳道顺序、温度、异常现象），AI 结合视觉内容与步骤上下文自动补全规范图注与标准实验描述。
* **实验结果质检与排错诊断**：针对蛋白胶图、菌落、细胞状态等结果照片，由 AI 识别常见图像特征（如条带拖尾、弥散、空白等），输出可能原因排查与下次优化建议。
* **步骤倒计时与灵活调整**：支持按步骤启动离心/孵育/电泳倒计时提醒，支持实时增删改步骤及调整步骤顺序。
* **试剂配方比例换算器**：直接调用已沉淀 SOP 中的试剂配方（如琼脂糖凝胶、LB 培养基、缓冲液），输入目标总体积即可自动按比例换算各组分用量并一键同步回当前实验。

### 3. 动后沉淀：规范归档、SOP 演进与一键分享
* **一键生成结构化实验报告**：点击结束实验后，自动汇总实验目的、操作流程回顾、结果图集、异常备注与下一步建议，并按时间轴归档。
* **个人专属 SOP 持续沉淀**：自动提炼同类历史实验中的成功关键参数、避坑经验与配方，沉淀并迭代升级个人 SOP，下次实验一键复用。
* **SOP 跨人分享与导入**：支持将 SOP 生成**专属口令**、**双模 Markdown（人眼可读 + 机器可还原）**或 JSON 文件分享给课题组同学，对方一键粘贴即可导入。
* **Markdown / PDF 导出**：归档报告与 SOP 均支持一键导出为带图 PDF 或 Markdown 文件，直接用于组会汇报、实验记录本留档或文档库整理。

---

## 技术栈与项目结构

* **框架**：Expo (`~58.1`) + React Native (`0.88`) + React Native Web (`0.21`) + React (`19.3`) + TypeScript (`6.0`)
* **本地存储**：`@react-native-async-storage/async-storage`、`expo-secure-store`、`expo-file-system`、浏览器 IndexedDB + HTML5 Canvas 无裁剪压缩（PWA 端）
* **多媒体与导出**：`expo-image-picker`、`expo-print`、`expo-sharing`、`expo-clipboard`、`expo-document-picker`、`fflate`（跨端 ZIP 备份）
* **AI 接入**：兼容 OpenAI Chat Completions 标准接口（支持内置代理模式、自定义 API Key 及离线 Mock 模式）

```text
LabNotes/
├── App.tsx                     # 应用主入口与页面状态管理
├── app.json                    # Expo 应用配置、权限与 PWA 元数据
├── eas.json                    # EAS 云端构建配置
├── assets/                     # 应用图标与启动图资源
├── public/                     # PWA 模板（index.html、manifest.webmanifest、sw.js、图标）
├── scripts/                    # PWA 图标生成与静态包精简脚本
├── web-server/                 # 可选零依赖 Node.js PWA 静态托管与安全 AI 代理网关
└── src/
    ├── components/             # 弹窗与交互组件（新手引导、PWA 安装引导、配液换算、SOP 分享等）
    ├── data/                   # 开箱湿实验示例数据包（一键载入体验）
    ├── screens/                # 主界面（实验台、归档列表、报告详情、SOP 库、设置等）
    ├── services/               # AI 调用、Web IndexedDB 图片库、备份还原、Markdown/PDF 导出
    ├── storage/                # 本地持久化与图片归档存储
    ├── theme/                  # 色彩与间距主题定义
    ├── types/                  # 核心数据结构与类型定义
    └── utils/                  # 格式化、倒计时、环境检测与弹窗工具
```

---

## 快速开始

### 环境要求
* Node.js >= 20
* npm（或兼容包管理器）
* 移动设备安装 **Expo Go**，或本地配置 iOS Simulator / Android Emulator

### 1. 安装依赖并启动

```bash
git clone https://github.com/ProgrammerAyaka/LabNotes.git
cd LabNotes
npm install
npx expo start
```

按终端提示选择运行目标：
* 扫描二维码在真机（Expo Go）预览
* 按 `i` 启动 iOS 模拟器 / 按 `a` 启动 Android 模拟器 / 按 `w` 启动 Web 预览

### 2. 配置 AI 模型（可选）
1. 应用默认开启 **本地演示模式（Mock）**，无需配置任何 Key 即可完整试用界面与流程。
2. 进入底部 **设置（Settings）** 页面，填写任意兼容 OpenAI 格式的 `Base URL`、`API Key` 与模型名称（支持单独指定视觉模型），关闭“本地演示模式”并点击测试连通即可启用真实 AI 能力。

### 3. 类型检查

```bash
npx tsc --noEmit
```

### 4. Web / PWA 生产构建与自托管部署

如果你希望为课题组自建一个免配置 API Key 的内部 Web / PWA 版本：

```bash
# 1. 生成 PWA 图标并构建静态产物到 dist/
npm run web:build

# 2. 复制并填写服务端网关环境变量（上游中转地址、密钥、模型、限流等）
cp web-server/.env.example web-server/.env

# 3. 零依赖启动网关（Node 20+，也支持 Docker Compose）
npm run web:server
```

详见 [web-server/README.md](./web-server/README.md)（内含 Docker Compose、Caddy 与 Nginx 反代模板）。

### 5. 自行打包移动端（Fork / 二次构建说明）
如需使用你自己的 Expo 账号通过 EAS Build 打包 APK / IPA，请先修改 [app.json](./app.json) 中的以下字段：
* `expo.ios.bundleIdentifier`（替换为你的反向域名）
* `expo.android.package`（替换为你的包名）
* `expo.extra.eas.projectId`（删除后运行 `npx eas-cli init` 绑定你自己的 EAS 项目）

---

## 开源协议

Copyright © 2026 Ayaka.

本项目采用 [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE) 协议开源。如需闭源商用授权，请联系版权所有者。

---

## 参与贡献

欢迎提交 Issue 反馈实验场景需求或 Bug！如果你打算提交 Pull Request，请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)（包含贡献者许可声明）。
