# 安装与发布说明（GitHub Release 分发）

## 扩展身份

| 项 | 值 |
|---|---|
| 扩展 ID | `loiyan9527.sftp-hub` |
| 显示名称 | SFTP Hub |
| 当前版本 | `0.1.0` |
| 发布者 | `loiyan9527` |
| 分发渠道 | **GitHub Release 附件（VSIX）** |
| 许可证 | MIT（源作者 [@jmwerk](https://github.com/jmwerk)，见 `LICENSE`） |

本插件与上游 `jmwerk.sftpresso` 是两个不同的扩展。从旧版 VSIX 或上游 Marketplace 版迁移时，先卸载 `jmwerk.sftpresso`，避免二者争抢 `sftp.*` 命令。

## 1. 打包

```bash
cd "<扩展仓库路径>"
npm ci
npm run typecheck && npm run lint && npm run compile
npm test
npm run package
```

产物：`sftp-hub-<version>.vsix`（当前 `sftp-hub-0.1.0.vsix`）。VSIX 包含编译后的 `dist/extension.js`、`resources/hub/*`、`l10n/`、`schema/` 与 `docs/Configuration.md`。

## 2. 发布到 GitHub Release（主渠道）

### 首次发布

1. 把 0.1.0 代码推送到自己的 `main` 分支并打标签（仓库仅保留 `main` 一个分支）：
   ```bash
   git push -u origin feature/sftp-hub:main
   git tag v0.1.0
   git push origin v0.1.0
   ```
2. 打开 `https://github.com/loiyan9527/SFTPresso/releases/new`
3. 选择标签 `v0.1.0`，标题填 `SFTP Hub v0.1.0`，说明可写：
   ```markdown
   基于 @jmwerk/SFTPresso 二次开发的独立 SFTP Hub 插件（MIT）。

   - 多仓库/多环境远程浏览、只读预览
   - 文件夹上传（原子写入、确认弹窗、结果统计）、目录/单项下载
   - 传输记录与失败重试、一键只读、锁定上传目录
   安装：下载 sftp-hub-0.1.0.vsix，执行 `code --install-extension sftp-hub-0.1.0.vsix`
   ```
4. 把 `sftp-hub-0.1.0.vsix` 拖入 **Attach binaries / 附件** 区域
5. 点 **Publish release**

### 下载与安装

- 固定下载链接：
  ```
  https://github.com/loiyan9527/SFTPresso/releases/download/v0.1.0/sftp-hub-0.1.0.vsix
  ```
- 命令行安装（可直接传 URL 或本地路径）：
  ```bash
  code --install-extension "D:\path\to\sftp-hub-0.1.0.vsix"
  ```
- 图形界面：扩展视图 `Ctrl+Shift+X` → `⋯` → **Install from VSIX…**

### 后续升级

1. 改 `package.json` 的 `version`（如 `0.1.1`），重新 `npm run package`
2. 提交、打新 tag `v0.1.1` 并推送
3. 在 GitHub 创建新 Release，上传新的 `sftp-hub-0.1.1.vsix`
4. 各电脑重新下载 VSIX 覆盖安装（同扩展 ID 可直接覆盖）

> 通过 VSIX 安装的扩展默认关闭自动更新，需要手动下载新版本安装。

## 3. 多电脑使用与设置同步

VS Code 内置 Settings Sync **只从官方 Marketplace 拉扩展**，不会自动下载 GitHub Release 的 VSIX。因此：

- 把 `loiyan9527.sftp-hub` 加入用户设置的排除列表，避免同步报错：
  ```json
  "settingsSync.ignoredExtensions": ["loiyan9527.sftp-hub"]
  ```
- 每台电脑从 Release 页面下载对应版本的 VSIX 安装（可保存一份安装脚本统一执行）
- `sftp.json` 属于项目文件，随项目走；被 `.gitignore` 忽略时需在各机单独放置
- 密码与私钥口令存在各机操作系统凭据库，**不随 Settings Sync 同步**；新电脑首次连接需重新输入密码并保存

## 4. 可选：未来上架商店

如果以后希望 VS Code 设置同步自动安装，可把同一个 VSIX 再发布到：

- **VS Code Marketplace**：创建 publisher `loiyan9527`（需 Azure DevOps 组织与 Azure 订阅），在 [发布者管理页](https://marketplace.visualstudio.com/manage) 上传 VSIX
- **Open VSX**：创建 namespace `loiyan9527` 后 `npx ovsx publish sftp-hub-<version>.vsix -p <TOKEN>`（供 VSCodium / Cursor 使用）

扩展 ID 与版本号和 GitHub Release 保持一致，三个渠道可并行。

## 5. 发布前检查清单

- `package.json`、`package-lock.json` 的 `version` 已递增
- `npm run typecheck && npm run lint && npm test && npm run package` 全通过
- 在干净环境中安装 VSIX，确认 SFTP Hub、传输记录、传输队列与右键上传正常
- README 与 `docs/Configuration.md` 无过期路径或旧扩展 ID
