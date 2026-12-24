# 拾光 · Shiguang

DeepSeek Harness 的日历式记录本。下载并解压仓库，在「插件 → 添加插件」选择包含 package.json 的目录，按提示启用后从侧栏打开拾光。仓库已包含编译好的客户端，无需单独构建。面向 DSH 0.3.0-rc.5，宿主需要支持 node:sqlite。

- Enter 保存一条，Shift + Enter 换行。中文输入法选字不提交。未提交草稿暂存于当前浏览器标签页。
- 点击月历查看历史。顶部日期独立于日历，默认写入今天，选择补录日期只生效一次。
- 点击 #标签 跨天查找。可搜索正文、收藏、编辑和修改日期；删除的记录进入回收站，支持恢复。
- 「备份」下载包含回收站的完整 JSON；导入按 ID 补充缺失条目，不覆盖已有条目。误删请直接从回收站恢复。「导出当前列表」下载筛选后的 Markdown。

## 数据与限制

同一 DSH 配置下跨会话共享，仅 owner 可调用读写接口。SQLite 位于 `$DSH_PROFILE_DIR/data/dsh-shiguang/notes.sqlite`，本地数据与导出文件未加密，请定期手动备份并妥善保管。首版按整本快照读写，适合个人文字记录；多窗口版本冲突时请重新加载后重试。没有云同步、附件或 AI 访问工具。

## 开发

Node 24.8+，运行 `npm ci`、`npm test`。修改 view.jsx 或 styles.css 后通过 `npm run build` 生成 client.js。组件测试模拟 DSH 插槽和传输层，调用真实 Host 处理器和临时 SQLite，不修改实际用户数据。
