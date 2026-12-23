# SFTP Hub 配置参考（v0.1.0）

> 本仓库为 [@jmwerk/SFTPresso](https://github.com/jmwerk/SFTPresso)（MIT）的自用 Fork，源作者 **[@jmwerk](https://github.com/jmwerk)**。详见 [README](../README.md) 开头的完整声明。

## 配置文件位置

配置写在**每个工作区文件夹**的 `.vscode/sftp.json`（JSONC，允许注释与尾逗号）：

- 一个 VS Code 工作区文件夹 = SFTP Hub 中的一个「仓库」
- 该文件中的**每一项配置** = 一个「环境」，标题取 `name`；数组配置时 `name` 必填且同仓库内不可重复
- 省略 `name` 时退化为 `host` 或「环境 N」

多环境示例：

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
    "hub": { "confirmUpload": true, "readOnly": false, "uploadFolder": "dist" }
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
    "hub": { "confirmUpload": true, "readOnly": false, "uploadFolder": "dist" }
  }
]
```

## Hub 专属配置 `hub`

写在单个环境配置对象内，仅影响 SFTP Hub 的行为。

| 参数 | 类型 | 默认值 | 含义 |
|---|---|---|---|
| `hub.confirmUpload` | boolean | `true` | 文件夹上传前的确认弹窗开关。**仅通过配置文件修改**，无 UI 切换按钮；建议生产环境保持 `true` |
| `hub.readOnly` | boolean | `false` | 环境只读：远程浏览、预览、下载可用，禁止上传；可通过路径栏「🔒 只读 / 🔓 可上传」或环境右键菜单一键切换（原位写回本字段） |
| `hub.uploadFolder` | string | — | 相对工作区的目录路径，如 `"dist"`。配置后资源管理器右键菜单只在右键该目录时显示「上传到环境（SFTP Hub）」，且环境选择器只列出未锁定或锁定到该目录的环境 |

```jsonc
"hub": {
  "confirmUpload": true,
  "readOnly": false,
  "uploadFolder": "dist"
}
```

## 连接与认证

| 参数 | 默认值 | 含义 |
|---|---|---|
| `protocol` | `"sftp"` | `"sftp"`（SSH）或 `"ftp"`（FTP/FTPS） |
| `host` | — | 服务器地址或 IP |
| `port` | 22 / 21 | 端口（SFTP 22，FTP 21，隐式 FTPS 990） |
| `username` | — | 登录用户名 |
| `password` | — | **建议省略**，连接时输入并保存到系统凭据库；明文写入会触发告警 |
| `warnPlaintextPassword` | `true` | 检测到明文密码时弹提醒 |
| `agent` | — | ssh-agent socket 路径；Windows 可填 `pageant` |
| `privateKeyPath` | — | 私钥文件绝对路径 |
| `passphrase` | — | 私钥口令；填 `true` 表示弹窗输入、不写入配置 |
| `interactiveAuth` | `false` | 键盘交互认证（如 2FA）；`true` 弹窗或给预设回答数组 |
| `sshConfigPath` | `~/.ssh/config` | 读取 OpenSSH config（HostName/Port/User/IdentityFile/ConnectTimeout 等），`sftp.json` 优先 |
| `hop` | — | 跳板机配置，对象或数组，每项同样支持 host/auth 参数 |
| `strictHostKeyChecking` | `"accept-new"` | Host Key 校验：`accept-new` 首次信任/变更拒绝、`ask` 询问指纹、`true` 仅信任已知、`false` 全部放行 |
| `algorithms` | 内置列表 | 覆盖 SSH kex / cipher / serverHostKey / hmac，用于老服务器 |
| `keepaliveInterval` | `30000` | SSH keepalive 间隔（毫秒），`0` 关闭 |
| `keepaliveCountMax` | `2` | 连续多少次 keepalive 无应答判定断开 |
| `secure` | `false` | FTP 加密：`true` 显式 FTPS、`"control"` 只加密控制通道、`"implicit"` 隐式 FTPS(990) |
| `secureOptions` | — | 透传给 Node `tls.connect()`，如 `{ "rejectUnauthorized": false }`（自签名证书场景） |
| `ftpTransferType` | `"binary"` | `"binary"` 按字节传输；`"ascii"` 文本转换（会损坏二进制文件，慎用） |

## 路径与传输

| 参数 | 默认值 | 含义 |
|---|---|---|
| `context` | 工作区根目录 | 本地子目录相对路径，Hub 上传以右键文件夹为准，其它命令按 `context` 映射 |
| `remotePath` | `/` | Hub 上传的目标根目录；所选文件夹内部内容直接映射到此处 |
| `ignore` | `[]` | gitignore 风格排除规则，相对 `context` |
| `ignoreFile` | — | 指向一个 ignore 文件（如 `.gitignore`） |
| `maxFileSize` | `0` | 批量传输单文件大小上限（MB），超出跳过；`0` 不限 |
| `concurrency` | `4` | 最大并发传输/目录列举数；FTP 恒为 1 |
| `connectTimeout` | `10000` | 建连超时（毫秒）；可被 `~/.ssh/config` 的 `ConnectTimeout` 填充 |
| `retry` | `{ "attempts": 3, "delay": 1000 }` | 瞬时网络错误自动重试次数与退避基数（指数退避 2s/4s/8s，上限 15s）；`attempts: 0` 关闭 |
| `idleTimeout` | `0` | 连接空闲多久后复用前做健康检查（毫秒），`0` 不检查 |
| `stallTimeout` | `30000` | 传输中多少毫秒无字节移动判定卡死，`0` 不限制 |
| `operationTimeout` | `60000` | 单次远端请求无应答超时（毫秒，仅 SFTP） |
| `useTempFile` | `false` | 先传临时文件再改名；**Hub 上传强制开启**，以保证原子写入 |
| `filePerm` / `dirPerm` | — | 新建远端文件/目录的八进制权限，如 `644` / `750` |
| `afterUpload` | — | 上传成功后在服务器执行的命令（仅 SFTP） |

## 凭据与匹配规则

- 密码与私钥口令存在 VS Code `SecretStorage`（由操作系统凭据库托管），键格式为：
  ```
  sftp.password.<protocol>://<username>@<host>:<port>
  sftp.passphrase.<protocol>://<username>@<host>:<port>
  ```
- 连接时从 `sftp.json` 取 **`protocol`、`host`、`port`、`username`** 四项拼出同名键读取；不依赖 `name`、`context`、`remotePath`。`port` 省略时按协议补默认值（FTP 21，SFTP 22）
- **优先级**：文件内明文 `password` > SecretStorage > 弹窗输入（成功后询问是否记住）
- 明文密码迁移：**命令面板 → SFTP: 迁移明文密码**；删除已存密码：**SFTP: 清除密码**
- Hub 接受的主机密钥写入扩展自己的 `known_hosts`（位于 VS Code 全局存储目录），不影响系统 `~/.ssh/known_hosts`

## VS Code 全局设置

位于用户 `settings.json`，不属于 `sftp.json`：

| 设置 | 默认值 | 含义 |
|---|---|---|
| `sftp.showManualUploadNotifications` | `false` | 手动上传单个文件时显示进度与完成通知 |
| `sftp.debug` | `false` | 向「SFTPresso」输出通道打印调试日志（修改后需重载窗口） |

## 传输行为说明

- **上传**：所选文件夹内部内容直接映射到 `remotePath`；同名文件覆盖，远程多余文件不删；空文件夹提示无可上传内容；失败/取消时清理远端临时文件
- **下载**：先选择本地目录，若会覆盖已有同名文件则弹确认；逐文件写入 `.part` 临时文件，成功后改名，失败自动重试并清理残留
- **传输记录**：最多保留最近 50 条，存在 `workspaceState`（重载窗口后保留），支持右键重试
