# 闲鱼虚拟商品管理台 V2.0（云端部署起步包）

## 已包含
- 账号密码登录（bcrypt 密码哈希、JWT 会话、登录限流）
- PostgreSQL 云端数据库结构
- 商品 CRUD、订单录入、订单状态更新
- 任意合法网盘分享 URL 字段（系统只保存链接和提取码，不依赖特定网盘 SDK）
- 手机/电脑响应式网页
- 按用户 ID 隔离数据
- Docker Compose 部署配置

## 重要边界
这是可部署的 V2.0 起步项目，不代表已经上线到公网。上线需要你自己的云服务器/容器平台、域名（建议）、HTTPS 和数据库备份策略。本项目不自动登录闲鱼、不抓取非公开接口、不模拟买家付款，也不自动发送闲鱼消息。订单仍需商家在闲鱼核实后手动确认，系统负责生成可复制交付话术。
仅销售你拥有版权或明确分发授权的内容。不得将未经授权的影视、游戏、软件、课程或账号资料作为商品分发。

## 本机测试（需安装 Node.js 22+ 和 PostgreSQL）
1. 复制 `.env.example` 为 `.env`。
2. 创建 PostgreSQL 数据库，并修改 `DATABASE_URL`。
3. 设置强随机 `JWT_SECRET`、`ADMIN_USERNAME`、`ADMIN_PASSWORD`。
4. `npm install`
5. `npm start`
6. 浏览器打开 `http://localhost:3000`

## Docker Compose 部署
1. 复制 `.env.example` 为 `.env`，设置 `DB_PASSWORD`（Postgres 专用强密码）。
2. 修改 `JWT_SECRET` 为至少 32 位随机值；设置独立强管理员密码。
3. `docker compose up -d --build`
4. 打开 `http://服务器IP:3000` 登录。
5. 正式公网使用前，必须配置 HTTPS 反向代理（例如 Caddy/Nginx）、防火墙和数据库定期备份。不要直接把数据库端口暴露到公网。

## 首次管理员
首次启动时，如果 `ADMIN_USERNAME` 不存在，服务会按环境变量创建管理员。初始化完成后建议从运行环境移除 `ADMIN_PASSWORD`，避免长期保留明文初始化密码。当前版本没有公开注册接口和找回密码页面。

## 数据与安全说明
- 数据保存在 PostgreSQL；JWT 仅存当前浏览器 sessionStorage，关闭浏览器会话后需重新登录。
- 所有商品/订单 API 均按登录用户隔离。
- 当前版本不提供多员工角色、审计日志、自动网盘校验、自动发货。
- 商品授权说明为必填字段，属于业务提醒，不构成法律审查。
- 请先在测试环境验证备份与恢复流程。


## Railway 云端部署（适合无服务器用户）
1. 将本项目文件夹中的内容（不要上传 `.env`）推送到你自己的 GitHub 私有仓库。
2. 在 Railway 新建 Project，选择 Deploy from GitHub Repo，连接该仓库。
3. 在项目中添加 PostgreSQL 服务。
4. 在应用服务 Variables 中设置：
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`（如果数据库服务名称不是 Postgres，请按实际服务名修改引用）
   - `JWT_SECRET` = 一段至少 32 字符的高强度随机字符串
   - `ADMIN_USERNAME` = 你自己的管理员用户名
   - `ADMIN_PASSWORD` = 一段唯一且足够强的管理员密码
   - `PGSSL` = `false`（使用 Railway 项目内的私有网络连接数据库时）
5. 确认部署使用仓库根目录的 Dockerfile，等待部署完成。
6. 在应用服务 Settings / Networking 中生成 Railway 域名，打开 `/api/health` 应看到 `{"ok":true}`，然后打开根网址登录。
7. 确认可登录、创建测试商品和订单、重启后数据仍在，再录入真实业务数据。

注意：Railway 的项目服务名可能不同，`${{Postgres.DATABASE_URL}}` 中的 `Postgres` 必须与数据库服务名称一致。不要把数据库公网地址或密码发到聊天中。
