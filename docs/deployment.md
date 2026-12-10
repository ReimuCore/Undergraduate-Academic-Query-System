# 在线测试部署

网页和培养方案解析 API 由同一个 Node 服务提供，浏览器使用原有的 `/api/curriculum/import`。
成绩单仍在浏览器中解析，学业档案仍保存在各自浏览器中，不会因上线自动变成共享档案。

## 托管配置

- 类型：Web Service（不是 Static Site）；也可以直接使用根目录 Dockerfile。
- Node：24。
- 安装及构建：`npm ci --include=dev && npm run build`。
- 启动：`npm start`。
- 健康检查：`/api/health`。
- 服务监听平台分配的 `PORT` 和 `0.0.0.0`；公网使用平台提供的 HTTPS 地址。

在平台的服务端环境变量中配置：

| 变量 | 用途 |
| --- | --- |
| `UAQS_ACCESS_USER` | 测试访问账号，默认 `team` |
| `UAQS_ACCESS_PASSWORD` | 至少 6 位的访问密码，作为 secret 设置 |
| `UAQS_LLM_CONFIG_JSON` | 本地 `llm.config.local.json` 的完整 JSON，作为 secret 设置 |
| `UAQS_LLM_API_KEY` | 可选，覆盖 JSON 中的 apiKey |
| `UAQS_IMPORT_DIRECTORY` | 可选，服务端解析存档目录 |

这些变量都不会打包进前端。不要添加 `VITE_` 前缀，也不要提交本地配置文件。
首次访问会弹出浏览器自带的登录框，组员输入共用测试账号和密码即可。密码保护也覆盖解析接口。

服务器也可通过 `UAQS_LLM_CONFIG_FILE` 指向单独挂载的服务端配置文件；不配置 JSON 或路径时沿用根目录本地配置。

## 数据与发布

Docker 构建上下文仅包含运行所需的代码，不包含 `.local`、真实密钥、成绩单参考、测试数据、Git 记录或队友的独立项目。
托管平台应使用专门部署分支或经过筛选的代码目录，不要直接上传整个工作文件夹。
解析中间文件保存在服务端目录；使用临时磁盘的平台会在重启后清除这些中间文件，浏览器中已保存的档案不受影响。
当前服务有单实例解析锁；组内测试维持一个实例即可，不要启用多实例自动扩容。

## 当前服务器部署

- 公网入口：`https://49.233.206.235/`，HTTP 自动跳转 HTTPS。
- 应用服务：`uaqs.service`，以独立 `uaqs` 用户运行，监听 `127.0.0.1:3010`。
- 代码入口：`/opt/uaqs/current`；独立 Node 24：`/opt/uaqs/node`。
- 模型配置：`/etc/uaqs/llm.config.json`；访问凭据：`/etc/uaqs/service.env`。
- 解析存档：`/var/lib/uaqs/imports`，不对公网提供文件访问。
- Nginx：`/etc/nginx/sites-available/uaqs`；原配置备份：`/var/backups/uaqs`。
- JS、CSS 与 SVG 通过 Nginx gzip 压缩传输；保持访问保护，浏览器接收到的解压内容与构建文件一致。
- IP 证书有效期较短，`uaqs-cert-renew.timer` 每天检查两次，续期后自动重载 Nginx。80 端口需继续放行证书验证路径。

查看状态：`sudo systemctl status uaqs`；查看日志：`sudo journalctl -u uaqs -n 50`。
本地修改不会自动同步到服务器，后续需要重新构建并部署。

浏览器及历史内核复测记录见 [浏览器兼容性检查](browser-compatibility.md)。
