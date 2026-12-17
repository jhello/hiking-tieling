# 工作状态（2026-12-17）

## 当前结论
- PG 模式云存储上传问题已定位并修复（代码已推送）。
- 免责声明签名 + 保险截图上传已在 DevTools 实测通过，DB 落库为 pgstore 公网 URL（非 `http://tmp/...`）。

## 环境/项目
- 小程序 AppID：`wxed3f5caed4104695`
- 云开发环境：`immense-bat-d4goieg2v82e991a0`（别名 `immense-bat`，`ap-shanghai`，PG 模式/pgdoc active，`nosql=false`）
- 云函数底座：SCF
- 仓库：`/run/media/jhello/6/Workspace/hiking-tieling`（`main`）

## 已完成
- 测试用例：`docs/test-cases.md`
- 自动化执行器：`tests/run.js`（备份->恢复），最新报告 `tests/results/report.md`（31 PASS / 0 FAIL / 0 SKIP）
- 手工验收前备份：`tests/results/manual-backup.json`（users=1，其余为空）
- 已部署修复：`registration.submit` 满员校验（`cloudfunctions/registration/index.js`）
- 已修复上传（PG/pgstore）：
  - `miniprogram/utils/storage.js`：通过 PG Storage HTTP API 上传到 bucket `default`
  - `miniprogram/pages/disclaimer/disclaimer.js`、`miniprogram/pages/insurance/insurance.js`：改用 `uploadToPgStorage`
  - 已去掉本地兜底（失败直接报错）
- 根因：环境是 PG 模式；`wx.cloud.uploadFile`（legacy COS）不适配，需走 pgstore HTTP API。PG 存储桶 `default` 已存在（public=true，image/*，10MB，RLS 已放行）。

## 实测证据（最新成功报名）
- registration `_id`: `af525b826b23ec5a00c00d417887bd28`
- `disclaimerAccepted=true`
- `disclaimerSignature=https://immense-bat-d4goieg2v82e991a0.api.tcloudbasegateway.com/v1/storages/object/default/signatures/af525b826b23e83900bfd66678e67777-1797516340749.png`
- `insuranceImage=https://immense-bat-d4goieg2v82e991a0.api.tcloudbasegateway.com/v1/storages/object/default/insurance/af525b826b23e83900bfd66678e67777-1797516367213.png`

## 未完成 / 待处理
1. **真机/正式发布配置**：微信公众平台后台添加 request 合法域名 `https://immense-bat-d4goieg2v82e991a0.api.tcloudbasegateway.com`（DevTools 需关闭域名校验才能测）。
2. **测试脏数据**：当前 DB 有测试活动/报名记录（含旧的本地兜底记录）。验收结束后可用 `tests/results/manual-backup.json` 恢复。
3. **清理测试后门（用户确认后再做）**：云函数 `test_seed` / `test_backup` 仍部署，且 `ALLOW_TEST_SEED=true` 仍开启；确认后需移除 env var 并删除这两个测试云函数。
4. **真实双账号端到端**仍需人工（邀请/接受/拒绝/通知真实触达）。
5. automator/DevTools 偶尔需重启后重开 9420/9421（CDP dispatch + `curl "http://127.0.0.1:9420/v2/auto?project=/run/media/jhello/6/Workspace/hiking-tieling&port=9421"`）。

## 关键文件
- `miniprogram/utils/storage.js`（PG 存储上传）
- `miniprogram/pages/disclaimer/disclaimer.js`
- `miniprogram/pages/insurance/insurance.js`
- `cloud-storage-upload-issue.txt`（发给客服的问题说明）
- `tests/results/manual-backup.json`（恢复用备份）
- `opencode.json`（CloudBase MCP 配置）
