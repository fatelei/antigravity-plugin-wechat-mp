---
name: wechat-mp-draft
description: 编写微信公众号文章（图文/图片消息）、插入微信小店商品卡片，并通过 wechat-mp MCP 工具管理草稿箱（新增、查看、修改、删除、列举草稿及上传封面与正文图片）。当用户要求写公众号文章、存草稿、管理公众号草稿箱或插入商品卡片时使用。
---

# 微信公众号草稿与商品卡片工作流

本技能配合 `wechat-mp` MCP 服务器使用，帮助用户完成从写作排版、图片上传、商品卡片插入到推送草稿箱的全流程。

## 1. 标准发文到草稿箱流程

1. **撰写与 HTML 排版**：
   - 公众号正文 `content` 必须是**内联 CSS 样式的 HTML**（微信会过滤 `<style>` 标签、外部样式表和 `<script>`）。
   - 使用 `<section>`、`<p>`、`<h2>`、`<blockquote>`、`<ul>`/`<li>` 等标准标签，字体大小建议正文 `15px`–`16px`、行高 `1.75`–`1.8`、字间距 `0.5px`、主色 `#333333`、左右留白舒适。
   - 标题 `title` 不超过 32 字，作者 `author` 不超过 16 字，摘要 `digest` 不超过 120 字；直接传中文，不要做 Unicode 转义。
   - 正文字符数须少于 2 万字符、体积小于 1MB。

2. **处理图片（如有）**：
   - **正文插图**：外部图片 URL 会被微信过滤！必须先调用 `wechat_upload_article_image` 上传本地图片（jpg/png，<1MB），拿到返回的微信 `url` 后填入 `<img src="..." style="max-width:100%;height:auto;border-radius:6px;" />`。
   - **封面图**：调用 `wechat_upload_cover_image` 上传本地封面图，获取 `media_id` 作为 `thumb_media_id`。如果用户未提供封面图，且需要封面，可先询问用户提供图片路径或用 `image-generator` 生成一张后再上传。

3. **插入商品卡片（如需要）**：
   - 调用 `wechat_product_card_info`，传入 `product_id`、`article_type`（`news` 或 `newspic`）和 `card_type`：
     - `0` = 大卡（仅 `news` 支持）
     - `1` = 小卡（`news` / `newspic` 均支持）
     - `2` = 文字链接（`news` / `newspic` 均支持）
     - `3` = 条卡（仅 `newspic` 支持）
   - 将返回的 `DOM` 字符串直接拼接到 `content` HTML 中合适的位置；如为 `newspic` 且返回了 `product_key`，按需填入 `product_info`。

4. **推送草稿**：
   - 调用 `wechat_draft_add` 创建草稿，返回 `media_id` 后告知用户已保存到公众号草稿箱，可在微信公众平台后台预览和发布。

## 2. 管理已有草稿

- **查看列表 / 总数**：调用 `wechat_draft_list`（默认 `no_content: 1` 节省上下文）或 `wechat_draft_count`。
- **查看单篇详情**：调用 `wechat_draft_get` 传入 `media_id`。
- **修改草稿**：先用 `wechat_draft_get` 读取原内容，修改后再调用 `wechat_draft_update`（注意 `articles` 需传入该篇完整字段，不能只传增量）。
- **删除草稿**：调用 `wechat_draft_delete` 前务必向用户确认，因为删除不可恢复。

## 3. 常见错误排查

- **40164（IP 不在白名单）**：提醒用户将报错信息里显示的出口 IP 添加到「微信公众平台 -> 设置与开发 -> 基本配置 -> IP白名单」。
- **45166（正文非法内容/外部图片）**：检查 HTML 中是否混入了未通过 `wechat_upload_article_image` 上传的外部图片链接或不支持的标签。
