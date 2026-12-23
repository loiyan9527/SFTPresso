# SFTP Hub v0.1.0

> **【来源与致谢声明】**
>
> **本插件是以 [@jmwerk 的 SFTPresso](https://github.com/jmwerk/SFTPresso)（MIT 许可）为基础二次开发的独立 VS Code 插件，扩展 ID 为 `loiyan9527.sftp-hub`。** 上游仓库只读，不向上游提交 Issue、分支或 PR。
>
> **源作者：[@jmwerk](https://github.com/jmwerk)**（上游源自 [@Natizyskunk](https://github.com/Natizyskunk) 的 `vscode-sftp`，最初由 [@liximomo](https://github.com/liximomo) 创建）。连接、认证、Host Key 校验与传输调度等底座均来自上游，本仓库的二次开发集中在 `src/hub/` 与产品化裁剪，源作者署名与许可见 `LICENSE` 与 `contributors`。

---

SFTP Hub 是 VS Code 侧边栏中的一个统一入口：把每个工作区文件夹视为一个「仓库」，把其 `.vscode/sftp.json` 中的每一项配置视为一个「环境」，提供远程目录浏览、只读预览、文件夹上传、目录/单项下载与传输记录。支持 SFTP(SSH) 与 FTP/FTPS。

## 核心功能

- **多仓库 / 多环境**：按工作区文件夹分组，环境标题取 `sftp.json` 的 `name`；同名仓库附路径区分，同仓库重复标题给出警告；每个仓库独立记忆上次选择的环境
- **远程浏览与只读预览**：真实列目录、上下级导航、按环境切换回根目录；点击文件打开 `只读预览 · 文件名` 虚拟文档，不会修改本地或远端文件
- **文件夹上传**：资源管理器右键文件夹 →「上传到环境（SFTP Hub）」→ 选择所属仓库的环境 → 确认 → 进度/取消 → 成功/失败/跳过/取消结果清单；目录扫描与传输均可取消
- **目录/单项下载**：路径栏「⬇ 下载」下载当前目录全部内容；文件/文件夹行右键可下载单个文件或整个文件夹；先选本地路径，覆盖前确认
- **传输记录**：VS Code 原生独立折叠视图，与「传输队列」并列；记录时间、环境、源目录、远端根目录与结果统计，支持右键「重试此传输」与「清空传输记录」
- **只读模式**：每个环境可配置 `hub.readOnly`，路径栏提供「🔒 只读 / 🔓 可上传」一键切换；开启后仍可浏览、预览和下载，但禁止上传
- **锁定上传目录**：配置 `hub.uploadFolder` 后，资源管理器右键菜单只在指定文件夹出现上传按钮，避免误传源码
- **传输可靠性**：瞬时网络错误自动重试（默认 3 次，指数退避）；Hub 上传强制走临时文件原子写入并在失败/取消时清理远端 `.new`；下载先写 `.part` 成功后再改名，单文件失败重试且不中断整批

## 快速开始

### 1. 编写配置

在每个工作区文件夹的 `.vscode/sftp.json` 中写入配置（JSONC，允许注释与尾逗号）。要多个环境就写成数组：

```jsonc
[
  {
    "name": "测试环境",
    "protocol": "ftp",
    "secure": true,
    "secureOptions": { "rejectUnauthorized": false },
    "host": "203.0.113.10",
    "port": 56021,
    "username": "deploy_dev",
    "remotePath": "/",
    "hub": {
      "confirmUpload": true,
      "readOnly": false,
      "uploadFolder": "dist"
    }
  },
  {
    "name": "正式环境",
    "protocol": "ftp",
    "secure": true,
    "secureOptions": { "rejectUnauthorized": false },
    "host": "203.0.113.10",
    "port": 56021,
    "username": "deploy_prod",
    "remotePath": "/",
    "hub": {
      "confirmUpload": true,
      "readOnly": false,
      "uploadFolder": "dist"
    }
  }
]
```

`password` 建议省略，连接时输入并保存到系统凭据库；若已明文写入，用命令面板 **SFTP: 迁移明文密码** 移入凭据库。完整参数说明见 [docs/Configuration.md](docs/Configuration.md)。

### 2. 启动与验收

- **F5 调试**：用 VS Code 打开本仓库 → 按 F5 选择 **Launch Extension** → 在扩展开发宿主窗口打开含 `.vscode/sftp.json` 的项目
- **命令行启动**（可同时打开目标项目）：
  ```bash
  code --extensionDevelopmentPath="<扩展仓库路径>" "<你的项目路径>"
  ```
- **从 GitHub Release 下载安装**（推荐）：下载 [sftp-hub-0.1.0.vsix](https://github.com/loiyan9527/SFTPresso/releases/download/v0.1.0/sftp-hub-0.1.0.vsix)，在扩展视图 **⋯ → Install from VSIX…** 安装，或执行 `code --install-extension sftp-hub-0.1.0.vsix`
- **本地构建**：执行 `npm run package` 生成 `sftp-hub-0.1.0.vsix`，安装方式同上

> 扩展 ID 为 `loiyan9527.sftp-hub`。若本机此前安装过旧版 `jmwerk.sftpresso`，建议先卸载，避免两个扩展争抢 `sftp.*` 命令。

打开活动栏 **SFTP** 图标，即可看到 **SFTP Hub**、**传输记录**、**传输队列** 三个折叠视图。

安装、GitHub Release 分发与多电脑使用说明见 [docs/Publishing.md](docs/Publishing.md)。

### 3. 日常操作

1. 双击环境进入远程根目录，点击目录进入、点击文件只读预览；标题显示「仓库 / 当前环境」，左侧 SVG 按钮返回仓库列表
2. 右键资源管理器中 `hub.uploadFolder` 指定的文件夹 →「上传到环境（SFTP Hub）」→ 选环境 → 确认弹窗（显示文件数与总大小）→ 上传
3. 在浏览视图路径栏点「⬇ 下载」下载当前目录；右键文件/文件夹行可下载单项
4. 在「传输记录」视图查看历史，右键失败/取消记录可重试

## 上传与下载语义

- **上传**：所选文件夹的**内部内容直接映射到目标 `remotePath`**，不额外添加文件夹名；同名文件覆盖，远程多余文件不删除；空文件夹提示无可上传内容；确认开关由每环境的 `hub.confirmUpload` 控制（默认 `true`，仅通过配置文件修改）
- **下载**：选择本地目录后，将当前目录（含子目录）或所选文件/文件夹写入该目录；若已有同名文件会先弹确认；`hub.readOnly` 只禁止上传，不影响下载
- **V1 范围**：不做双向同步、远程直接编辑或远程删除

## 凭据安全

- 密码与私钥口令保存在 VS Code `SecretStorage`（由操作系统凭据库托管），键为 `sftp.password.<protocol>://<username>@<host>:<port>`，按连接身份与 `sftp.json` 匹配，不落明文
- 相关命令：`SFTP: 保存密码`、`SFTP: 清除密码`、`SFTP: 迁移明文密码`
- Host Key 校验沿用上游 `strictHostKeyChecking`，接受的密钥写入扩展自己的 `known_hosts`，不污染系统 `~/.ssh/known_hosts`

## 命令参考

| 命令 | 用途 |
|---|---|
| `SFTP: 配置` | 创建/编辑 `.vscode/sftp.json` |
| `SFTP: 测试连接` | 测试连接（`sftp.json` 上也有 CodeLens 入口） |
| `SFTP: 断开连接` | 断开当前连接 |
| `SFTP: 保存密码` / `清除密码` / `迁移明文密码` | 凭据管理 |
| `SFTP: 查看主机密钥指纹` / `忘记主机密钥` | Host Key 管理 |
| `SFTP: 显示/隐藏输出面板` | 查看连接与传输日志 |
| `SFTP: 取消全部传输` / `清除失败的传输` | 传输队列操作 |
| `SFTP Hub: 上传到环境` | 资源管理器右键文件夹上传 |
| `SFTP Hub: 清空传输记录` / `重试此传输` | 传输记录视图操作 |

## 开发与调试

```bash
npm ci
npm run typecheck && npm run lint && npm run compile
npm test
npm run package
```

- 源码结构：`src/hub/` 为 Hub 产品层（模型、视图、浏览/预览、上传、下载、历史记录）；`src/core/`、`src/fileHandlers/`、`src/modules/`、`src/commands/` 为复用的上游底座
- 历史背景见 [docs/HANDOFF-SFTP-HUB.md](docs/HANDOFF-SFTP-HUB.md)

## 许可与致谢

本项目遵循上游的 [MIT 许可](LICENSE)。再次感谢 **源作者 [@jmwerk](https://github.com/jmwerk)** 及其上游的 [@Natizyskunk](https://github.com/Natizyskunk)、[@liximomo](https://github.com/liximomo) 打下的连接与传输底座。
