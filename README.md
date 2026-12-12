# 本地科研文献管理器

> 完全跑在本机的 PDF 文献管理器：导入 PDF → AI 抽取元数据与译名摘要 → 主题标签、年份与期刊分区 → 本地阅读器一键打开。

![platform](https://img.shields.io/badge/platform-Windows-0078D4)
![python](https://img.shields.io/badge/python-3.10%2B-3776AB)
![local only](https://img.shields.io/badge/network-127.0.0.1%20only-2E7D6E)

- **纯本地运行**：服务仅监听 `127.0.0.1:8765`，无云端数据库和账号体系。
- **不上传 PDF 原文**：仅发送文件名与首页文本给所选模型，不发送 PDF 文件、截图或全文。
- **支持整体搬迁**：数据库保存相对路径，移动目录或换盘符后记录依然可用。

---

## 主要功能

- **导入与 AI 识别**：选取 PDF 后自动读取首页信息，抽取标题、作者、单位、出版时间、DOI，生成中文题名与摘要，并按标题重命名归档到 `library_files/`（支持关联 `_sp` 补充文件）。
- **标签体系**：AI 优先复用已有主题标签，新提议进入「待确认区」；支持别名归并与自动生成年份标签，自动过滤 XPS/SEM/XRD/CV 等常规测试方法词。
- **期刊分区**：自动查询 **2025 中科院分区** 与 **2026 新锐分区**，支持单篇重查与设置页批量补查。
- **阅读与文件管理**：支持自定义本机 PDF 阅读器，支持重名冲突处理、失效文件重新链接，以及移除记录时可选将文件移入回收站。

---

## 快速开始

### 环境要求

- **Python 3.10+**（唯一必需项；仓库已自带构建好的前端 `frontend/dist`，普通使用无需 Node.js）
  - **未安装 Python？** 前往官网下载安装：<https://www.python.org/downloads/>（推荐 Python 3.12），安装界面底部务必勾选 **`Add python.exe to PATH`**；或直接在 PowerShell 运行 `winget install Python.Python.3.12`。安装完成后再双击 **`一键安装并启动.bat`**。
- **Node.js 22.19.0+**（可选：仅在使用 ChatGPT / Claude / Copilot 订阅登录或修改前端源码时需要，官网 <https://nodejs.org/>）

### 方式一：双击一键安装并启动（Windows 推荐）

1. 下载并解压项目（或 `git clone https://github.com/zhangsanbase/paper-management.git`），建议放在**纯英文路径**下。
2. 双击根目录 **`一键安装并启动.bat`**：
   - 自动创建 `.venv` 并安装依赖（默认 PyPI 超时时自动回退国内镜像源）
   - 自动生成桌面「科研文献管理器」快捷方式
   - 启动托盘服务并在浏览器打开 <http://127.0.0.1:8765>
3. 停止后台服务：双击 **`停止服务.bat`**，或右键系统托盘图标选择「停止服务 / 退出托盘」。

### 方式二：命令行 / 开发模式

```powershell
# 启动与停止
.\start.ps1
.\stop.ps1

# 仅准备环境（含 pip 国内源兜底）
python .\prepare_environment.py

# 前端热更新开发（两个终端分别运行）
$env:PAPER_MANAGER_SKIP_BROWSER='1'; .\.venv\Scripts\python.exe -m backend.app
npm run dev   # 访问 http://127.0.0.1:5173
```

---

## 首次使用

1. 打开 <http://127.0.0.1:8765>，按首页引导点击 **设置 → 模型配置**，添加兼容 OpenAI 的 API 配置或订阅账号，保存测试后「设为当前配置」。
2. 点击右上角 **导入 PDF**，等待后台解析完成。
3. 在右侧详情页确认 AI 建议的主题标签与分区候选项，按 `Ctrl+S` 保存手动修改。
4. 可在 **设置** 中调整默认排序、列表密度、PDF 阅读器及执行分区批量补查。

---

## 常见配置与打包分享

- **更换端口**（默认 `8765`）：设置环境变量 `PAPER_MANAGER_PORT` 后重启即可，例如 `$env:PAPER_MANAGER_PORT = '9000'`。
- **指定 pip 镜像**：设置 `PAPER_MANAGER_PIP_INDEX` 后运行准备脚本。
- **导出干净分享包**：运行 `powershell -ExecutionPolicy Bypass -File .\scripts\export_release.ps1`，会在 `backups/` 生成不含本机文献与密钥的发布压缩包。

---

## 备份与安全提示

- **日常备份**：定期备份 `library_files/`（PDF 实体）与 `data/library.sqlite3`（文献记录与标签）即可。
- **隐私注意**：`data/config.json` 与 `data/model_auth.json` 含本机 API Key 与 OAuth 凭据，**不要将整个项目目录直接同步到公网云盘或打包外传**。

---

## 测试与许可

```powershell
.\.venv\Scripts\python.exe -m pytest -q   # 后端测试
npm run typecheck                        # 前端类型检查
pwsh scripts/check-secrets.ps1           # 提交前密钥检查
```

[MIT](LICENSE) © 2026 zhangsanbase
