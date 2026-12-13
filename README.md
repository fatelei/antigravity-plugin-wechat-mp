# Antigravity WeChat Official Account Plugin (`wechat-mp`)

A zero-dependency [Antigravity](https://antigravity.google) plugin for **WeChat Official Accounts (微信公众号)** that lets you write, format, and manage drafts directly from Antigravity, including WeChat Shop product card embedding and image uploads.

## Features

- **Zero external dependencies**: Built on Node.js native `fetch`, `FormData`, and `Blob` (requires Node.js 18+).
- **Automatic `access_token` management**: Uses WeChat's `POST /cgi-bin/stable_token` endpoint with in-memory caching and automatic refresh on expiry.
- **Draft Management (草稿管理)**:
  - `wechat_draft_add` — Create a new draft (`news` or `newspic`, single or multi-article).
  - `wechat_draft_get` — Get full details of a draft by `media_id`.
  - `wechat_draft_update` — Update an article inside an existing draft.
  - `wechat_draft_delete` — Permanently delete a draft by `media_id`.
  - `wechat_draft_list` — Paginate through drafts in the draft box (`batchget`).
  - `wechat_draft_count` — Get total draft count.
  - `wechat_draft_switch` — Check or enable the draft box switch.
- **Product Cards (商品卡片)**:
  - `wechat_product_card_info` — Fetch the `DOM` and `product_key` for a WeChat Shop product (`POST /channels/ec/service/product/getcardinfo`), supporting large card (`0`), small card (`1`), text link (`2`), and bar card (`3`).
- **Media Upload Helpers**:
  - `wechat_upload_article_image` — Upload an inline article image (`jpg`/`png`, <1MB) to get a WeChat-hosted URL (`POST /cgi-bin/media/uploadimg`, does not consume permanent material quota).
  - `wechat_upload_cover_image` — Upload a permanent image material (`POST /cgi-bin/material/add_material?type=image`) to get a `thumb_media_id` for article covers.
- **Bundled Skill (`wechat-mp-draft`)**: Guides Antigravity on WeChat-compatible inline-CSS HTML formatting, image handling, product card insertion, and draft management workflows.

## Installation

1. Clone this repository into your Antigravity plugins directory:

   ```bash
   git clone git@github.com:fatelei/antigravity-plugin-wechat-mp.git ~/.gemini/config/plugins/wechat-mp
   ```

2. Edit `~/.gemini/config/plugins/wechat-mp/mcp_config.json`:
   - Replace `/ABSOLUTE/PATH/TO/.gemini/config/plugins/wechat-mp/server/index.mjs` with the actual absolute path on your machine.
   - Set `WECHAT_APP_ID` and `WECHAT_APP_SECRET` to your Official Account credentials.

3. **Configure WeChat IP Whitelist (Required)**:
   - Log in to the [WeChat Official Accounts Platform](https://mp.weixin.qq.com/).
   - Go to **Settings & Development (设置与开发) -> Basic Configuration (基本配置) -> IP Whitelist (IP白名单)**.
   - Add your machine's public egress IP address. (Without this, WeChat returns error `40164`.)

## Project Structure

```text
.
├── plugin.json                     # Antigravity plugin manifest
├── mcp_config.json                 # MCP server configuration template
├── server/
│   └── index.mjs                   # Zero-dependency stdio JSON-RPC 2.0 MCP server
└── skills/
    └── wechat-mp-draft/
        └── SKILL.md                # Drafting, formatting & product card workflow skill
```

## Requirements

- Node.js 18 or later
- A WeChat Official Account (公众号 / 服务号) with API access and IP whitelist configured

## License

MIT
