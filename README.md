# 拾光 · Shiguang

**回车记一条，点开日历看一天。** 拾光是 DeepSeek Harness 的本地随手记。写代码时冒出的灵感、开会时敲定的决定、今天修好的 bug，都能记在同一本日历里，不必给每条笔记起标题。

[下载拾光 ZIP](https://github.com/504615302/dsh-shiguang/archive/refs/heads/main.zip) · [安装步骤](#安装) · [反馈问题](https://github.com/504615302/dsh-shiguang/issues)

## 从一句话到一份周报素材

在侧栏打开拾光，试着输入下面两句话，每句按一次 Enter：

```text
把首页加载时间从 3 秒降到了 1 秒 #周报
下次写篇文章，讲讲怎么定位慢请求 #选题
```

周五点一下 **#周报**，就能跨天找出带这个标签的记录，导出为 Markdown。想找某天的灵感？月历上有圆点的日期都写过东西，点一下就能重读当天的记录。

## 安装

1. [下载 ZIP](https://github.com/504615302/dsh-shiguang/archive/refs/heads/main.zip) 并解压。已包含编译好的客户端，无需运行构建命令。
2. 在 DeepSeek Harness 的「插件 → 添加插件」中选择本地目录，选中解压后包含 `package.json` 的那一层。安装后保留该目录。
3. 按提示启用或重启，从侧栏打开「拾光」。

适配目标：DSH 0.3.0-rc.5。不用单独安装 SQLite。宿主缺少 `node:sqlite` 时，插件自动使用同目录的 `notes.json`。已有 SQLite 数据不会被覆盖；兼容模式只能显示、搜索和备份 JSON 中的记录。恢复 SQLite 后首次加载自动按 ID 合并，成功后保留 JSON 的 `.bak` 副本。同 ID 内容冲突时暂停合并。数据库损坏或权限错误不会触发降级。

## 使用技巧

- Enter 保存一条，Shift + Enter 换行。中文输入法选字不提交。未提交草稿暂存于当前浏览器标签页。
- 点击月历查看历史。顶部日期独立于日历，默认写入今天，选择补录日期只生效一次。
- 点击 #标签 跨天查找。可搜索正文、收藏、编辑和修改日期；删除的记录进入回收站，支持恢复。
- 「备份」下载包含回收站的完整 JSON；导入按 ID 补充缺失条目，不覆盖已有条目。误删请直接从回收站恢复。「导出当前列表」下载筛选后的 Markdown。

## 数据与限制

同一 DSH 配置下跨会话共享，仅 owner 可调用读写接口。SQLite 位于 `$DSH_PROFILE_DIR/data/dsh-shiguang/notes.sqlite`，本地数据与导出文件未加密，请定期手动备份并妥善保管。首版按整本快照读写，适合个人文字记录；多窗口版本冲突时请重新加载后重试。没有云同步、附件或 AI 访问工具。

## 开发

Node 24.8+，运行 `npm ci`、`npm test`。修改 view.jsx 或 styles.css 后通过 `npm run build` 生成 client.js。组件测试模拟 DSH 插槽和传输层，调用真实 Host 处理器和临时 SQLite，不修改实际用户数据。
