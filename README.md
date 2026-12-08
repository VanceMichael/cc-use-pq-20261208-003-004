# 科研观测资料存档与再利用服务

这是一个运行在本机的资料存档 HTTP 服务。使用合成数据检查资料入库、审阅、发布、受控下载和撤下。目录保存每次发布的版本标识和内容摘要，读取原文件后可以核验下载凭据。

## 运行

依赖使用 Node.js 22 及锁定的 TypeScript 开发工具。依赖已就绪时执行：

```sh
npm test
npm run build
npm run acceptance
npm start
```

默认监听 `127.0.0.1:4175`。环境变量 `PORT` 可指定端口，`DEPOSIT_STATE` 指定状态文件，`DEPOSIT_ACTORS` 指定岗位登记 JSON。默认使用 `sample/actors.json`。此本地合成环境用 X-Actor 选择操作人。需要验证身份时设置 `DEPOSIT_CREDENTIALS`，指向有效操作人的 ID 和令牌 SHA-256 列表，并使用 Authorization Bearer 头提交匹配的随机令牌。示例配置适用于可信的本机环境。状态目录一次只允许一个服务进程打开。若进程被强制终止留下锁，先核对锁里的 PID 和服务实际状态，确认没有写入者后再移走遗留锁文件。

`GET /health` 检查服务，`GET /api` 列出操作。其余接口用 JSON 请求体。查询走 `POST /api/read/{操作}`，改动走 `POST /api/write/{操作}` 并带 Idempotency-Key。下载每次均检查当下权限并追加独立回执。其他同人同键同内容回放返回原决定，键冲突会拒绝，失败不会登记成功回执。

## 办理顺序

研究人员先登记资料集，再交存档稿。文件含材料编号、用途、文件名称、媒体类型、Base64 字节、大小和 SHA-256。存档要求观测材料和方法说明。提交后带摘要接收资料员和复核员的决定，再按已批准摘要发布。开放许可可设置日期，限定用途许可需申请指定版本和文件。已经批准的旧版在未撤下且权限有效时仍可查，已撤下版本保留可引用记录，文件停止访问。

| 操作 | 操作目标 |
| --- | --- |
| dataset、deposit、amend、submit | 登记资料、提交或修订存档稿 |
| inbox、review-file、verdict、publish | 查看材料并完成审阅、正式发布 |
| catalog、cite、manifest、compare | 从公开目录查询版次、核对摘要 |
| access-guide、apply、decide、download、verify-reads | 查用途、审批、下载以及验证回执 |
| set-list、reading-list、freeze-list、archived-list | 制作并保留引用目录 |
| report-issue、decide-issue、issues、audit | 办理纠错、回查处理记录 |
| withdraw、changes-feed、version-references | 撤下材料及追踪旧版本的引用 |

`tests/acceptance.ts` 启动独立的 HTTP 服务并完成实际存档、审阅、审批、下载和撤下。 `tests/fixtures.ts` 给出文书字段和合成字节的例子。
