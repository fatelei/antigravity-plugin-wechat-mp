#!/usr/bin/env node
/**
 * WeChat Official Account (微信公众号) MCP Server
 * Zero-dependency stdio JSON-RPC 2.0 MCP server supporting:
 * - Draft Management (草稿管理): add, get, update, delete, batchget, count, switch
 * - Product Card (商品卡片): getcardinfo
 * - Media Upload helpers: uploadimg (article body image), add_material (cover image)
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const API_BASE = "https://api.weixin.qq.com";
const SERVER_INFO = {
  name: "wechat-mp",
  version: "0.1.0",
};
const PROTOCOL_VERSION = "2024-11-05";

// Token cache
let cachedToken = null;
let tokenExpiresAt = 0;

function getCredentials() {
  const appId = process.env.WECHAT_APP_ID?.trim();
  const appSecret = process.env.WECHAT_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    throw new Error(
      "Missing WECHAT_APP_ID or WECHAT_APP_SECRET environment variables. Please configure them in mcp_config.json."
    );
  }
  return { appId, appSecret };
}

function formatWeChatError(data) {
  const code = data?.errcode;
  const msg = data?.errmsg || "Unknown WeChat API error";
  const hints = {
    40001: "AppSecret 错误或 access_token 无效，请检查配置。",
    40007: "无效的 media_id，请确认封面或草稿 media_id 正确。",
    40164: "当前服务器出口 IP 不在公众号 IP 白名单中。请登录微信公众平台 -> 设置与开发 -> 基本配置 -> IP白名单，将报错信息中的 IP 加入白名单。",
    42001: "access_token 超时。",
    45009: "接口调用超过当日限制。",
    45166: "正文内容包含不支持的标签或外部图片链接（正文图片必须先通过 wechat_upload_article_image 上传）。",
    10170001: "不合法的商品 ID（product_id），请检查微信小店商品 ID 是否正确。",
    10170002: "不支持的文章类型（article_type），仅支持 news 或 newspic。",
    10170003: "不支持的卡片类型（card_type）：图文消息(news)支持 0/1/2，图片消息(newspic)支持 1/2/3。",
  };
  const hint = hints[code] ? ` 提示：${hints[code]}` : "";
  return `WeChat API Error [${code}]: ${msg}${hint}`;
}

async function getAccessToken(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedToken && now < tokenExpiresAt) {
    return cachedToken;
  }

  const { appId, appSecret } = getCredentials();
  const res = await fetch(`${API_BASE}/cgi-bin/stable_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credential",
      appid: appId,
      secret: appSecret,
      force_refresh: forceRefresh,
    }),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching stable_token: ${await res.text()}`);
  }

  const data = await res.json();
  if (data.errcode && data.errcode !== 0) {
    throw new Error(formatWeChatError(data));
  }
  if (!data.access_token) {
    throw new Error(`Unexpected stable_token response: ${JSON.stringify(data)}`);
  }

  cachedToken = data.access_token;
  const expiresIn = Number(data.expires_in || 7200);
  // Refresh 5 minutes before actual expiry
  tokenExpiresAt = Date.now() + Math.max(60, expiresIn - 300) * 1000;
  return cachedToken;
}

async function callWeChatJson(endpoint, body = {}, queryParams = {}, retry = true) {
  const token = await getAccessToken(false);
  const url = new URL(`${API_BASE}${endpoint}`);
  url.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(queryParams)) {
    if (v !== undefined && v !== null) {
      url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} calling ${endpoint}: ${await res.text()}`);
  }

  const data = await res.json();
  if (data.errcode && data.errcode !== 0) {
    if (retry && [40001, 40014, 42001].includes(data.errcode)) {
      await getAccessToken(true);
      return callWeChatJson(endpoint, body, queryParams, false);
    }
    throw new Error(formatWeChatError(data));
  }
  return data;
}

function guessMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
    ".webp": "image/webp",
  };
  return map[ext] || "application/octet-stream";
}

async function callWeChatUpload(endpoint, filePath, queryParams = {}, retry = true) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const token = await getAccessToken(false);
  const url = new URL(`${API_BASE}${endpoint}`);
  url.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(queryParams)) {
    if (v !== undefined && v !== null) {
      url.searchParams.set(k, String(v));
    }
  }

  const fileBuffer = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);
  const mimeType = guessMimeType(filePath);
  const form = new FormData();
  form.append("media", new Blob([fileBuffer], { type: mimeType }), fileName);

  const res = await fetch(url.toString(), {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} uploading to ${endpoint}: ${await res.text()}`);
  }

  const data = await res.json();
  if (data.errcode && data.errcode !== 0) {
    if (retry && [40001, 40014, 42001].includes(data.errcode)) {
      await getAccessToken(true);
      return callWeChatUpload(endpoint, filePath, queryParams, false);
    }
    throw new Error(formatWeChatError(data));
  }
  return data;
}

const ARTICLE_SCHEMA = {
  type: "object",
  properties: {
    article_type: {
      type: "string",
      enum: ["news", "newspic"],
      description: "文章类型：news（图文消息，默认）或 newspic（图片消息）。",
    },
    title: {
      type: "string",
      description: "标题，不超过32个字，直接传中文字符串即可（不要做 Unicode 转义）。",
    },
    author: {
      type: "string",
      description: "作者，不超过16个字。",
    },
    digest: {
      type: "string",
      description: "图文消息摘要，不超过120个字（仅单图文有效，不填默认抓取正文前54字）。",
    },
    content: {
      type: "string",
      description:
        "图文消息具体内容，支持 HTML 标签（内联样式），少于2万字符、小于1MB。正文图片 URL 必须先通过 wechat_upload_article_image 上传获得。",
    },
    content_source_url: {
      type: "string",
      description: "图文消息的原文地址（点击“阅读原文”跳转的 URL），不超过 1KB。",
    },
    thumb_media_id: {
      type: "string",
      description: "封面图片素材 media_id（可通过 wechat_upload_cover_image 上传获得）。",
    },
    need_open_comment: {
      type: "integer",
      enum: [0, 1],
      description: "是否打开评论：0 不打开（默认），1 打开。",
    },
    only_fans_can_comment: {
      type: "integer",
      enum: [0, 1],
      description: "是否仅粉丝可评论：0 所有人可评论（默认），1 仅粉丝可评论。",
    },
    pic_crop_235_1: {
      type: "string",
      description: "图文消息封面裁剪为 2.35:1 规格的坐标字段，格式 X1_Y1_X2_Y2。",
    },
    pic_crop_1_1: {
      type: "string",
      description: "图文消息封面裁剪为 1:1 规格的坐标字段，格式 X1_Y1_X2_Y2。",
    },
    image_info: {
      type: "object",
      description: "图片消息（newspic）时的图片列表信息，包含 image_list 数组。",
    },
    cover_info: {
      type: "object",
      description: "图片消息（newspic）时的封面裁剪信息。",
    },
    product_info: {
      type: "object",
      description: "商品信息（如图片消息底部商品卡片配置）。",
    },
  },
  required: ["title", "content"],
};

const TOOLS = [
  {
    name: "wechat_draft_add",
    description:
      "新增微信公众号草稿（POST /cgi-bin/draft/add）。支持单图文或多图文（articles 数组），以及图文消息(news)与图片消息(newspic)。返回新建草稿的 media_id。",
    inputSchema: {
      type: "object",
      properties: {
        articles: {
          type: "array",
          minItems: 1,
          items: ARTICLE_SCHEMA,
          description: "草稿文章列表（1篇为单图文，多篇为多图文）。",
        },
      },
      required: ["articles"],
    },
  },
  {
    name: "wechat_draft_get",
    description: "获取指定 media_id 的草稿详情（POST /cgi-bin/draft/get）。",
    inputSchema: {
      type: "object",
      properties: {
        media_id: {
          type: "string",
          description: "要获取的草稿 media_id。",
        },
      },
      required: ["media_id"],
    },
  },
  {
    name: "wechat_draft_update",
    description:
      "修改指定草稿中的某篇文章（POST /cgi-bin/draft/update）。注意：需要传入该篇完整的文章对象。",
    inputSchema: {
      type: "object",
      properties: {
        media_id: {
          type: "string",
          description: "要修改的草稿 media_id。",
        },
        index: {
          type: "integer",
          minimum: 0,
          default: 0,
          description: "要更新的文章在图文消息中的位置（多图文第一篇为 0，单图文为 0）。",
        },
        articles: ARTICLE_SCHEMA,
      },
      required: ["media_id", "articles"],
    },
  },
  {
    name: "wechat_draft_delete",
    description: "删除指定 media_id 的草稿（POST /cgi-bin/draft/delete）。此操作不可恢复。",
    inputSchema: {
      type: "object",
      properties: {
        media_id: {
          type: "string",
          description: "要删除的草稿 media_id。",
        },
      },
      required: ["media_id"],
    },
  },
  {
    name: "wechat_draft_list",
    description: "分页获取草稿箱列表（POST /cgi-bin/draft/batchget）。",
    inputSchema: {
      type: "object",
      properties: {
        offset: {
          type: "integer",
          minimum: 0,
          default: 0,
          description: "从全部草稿的该偏移位置开始返回，0 表示从第一个草稿开始。",
        },
        count: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 10,
          description: "返回草稿的数量，取值在 1 到 20 之间。",
        },
        no_content: {
          type: "integer",
          enum: [0, 1],
          default: 1,
          description: "1 表示不返回 content 正文字段（推荐，减少体积），0 表示返回完整内容。",
        },
      },
    },
  },
  {
    name: "wechat_draft_count",
    description: "获取草稿箱中的草稿总数（POST /cgi-bin/draft/count）。",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "wechat_draft_switch",
    description:
      "查询或开启草稿箱开关状态（POST /cgi-bin/draft/switch）。默认 checkonly=1 仅查询状态。",
    inputSchema: {
      type: "object",
      properties: {
        checkonly: {
          type: "integer",
          enum: [0, 1],
          default: 1,
          description: "1 表示仅查询开关状态（不修改），0 表示开启草稿箱（不可逆）。",
        },
      },
    },
  },
  {
    name: "wechat_product_card_info",
    description:
      "获取商品卡片的 DOM 结构与 product_key（POST /channels/ec/service/product/getcardinfo），用于在公众号文章正文或图片消息中插入微信小店商品卡片。",
    inputSchema: {
      type: "object",
      properties: {
        product_id: {
          type: "string",
          description: "商品 ID。",
        },
        article_type: {
          type: "string",
          enum: ["news", "newspic"],
          default: "news",
          description: "文章类型：news（图文消息）或 newspic（图片消息）。",
        },
        card_type: {
          type: "integer",
          enum: [0, 1, 2, 3],
          description:
            "卡片类型：0=大卡，1=小卡，2=文字链接，3=条卡。注意：news 支持 0/1/2；newspic 支持 1/2/3。",
        },
      },
      required: ["product_id", "article_type", "card_type"],
    },
  },
  {
    name: "wechat_upload_article_image",
    description:
      "上传图文消息正文内使用的图片（POST /cgi-bin/media/uploadimg），返回微信内部图片 url（不占用永久素材库额度）。仅支持 jpg/png，小于 1MB。",
    inputSchema: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "本地图片文件的绝对路径。",
        },
      },
      required: ["file_path"],
    },
  },
  {
    name: "wechat_upload_cover_image",
    description:
      "上传永久图片素材作为图文封面（POST /cgi-bin/material/add_material?type=image），返回可用于 thumb_media_id 的 media_id 和 url。",
    inputSchema: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "本地封面图片文件的绝对路径（支持 jpg/png/gif/bmp，小于 10MB）。",
        },
      },
      required: ["file_path"],
    },
  },
];

async function handleToolCall(name, args = {}) {
  switch (name) {
    case "wechat_draft_add":
      return await callWeChatJson("/cgi-bin/draft/add", {
        articles: args.articles,
      });

    case "wechat_draft_get":
      return await callWeChatJson("/cgi-bin/draft/get", {
        media_id: args.media_id,
      });

    case "wechat_draft_update":
      return await callWeChatJson("/cgi-bin/draft/update", {
        media_id: args.media_id,
        index: args.index ?? 0,
        articles: args.articles,
      });

    case "wechat_draft_delete":
      return await callWeChatJson("/cgi-bin/draft/delete", {
        media_id: args.media_id,
      });

    case "wechat_draft_list":
      return await callWeChatJson("/cgi-bin/draft/batchget", {
        offset: args.offset ?? 0,
        count: args.count ?? 10,
        no_content: args.no_content ?? 1,
      });

    case "wechat_draft_count":
      return await callWeChatJson("/cgi-bin/draft/count", {});

    case "wechat_draft_switch":
      return await callWeChatJson(
        "/cgi-bin/draft/switch",
        {},
        args.checkonly === 0 ? {} : { checkonly: 1 }
      );

    case "wechat_product_card_info":
      return await callWeChatJson("/channels/ec/service/product/getcardinfo", {
        product_id: String(args.product_id),
        article_type: args.article_type,
        card_type: Number(args.card_type),
      });

    case "wechat_upload_article_image":
      return await callWeChatUpload("/cgi-bin/media/uploadimg", args.file_path);

    case "wechat_upload_cover_image":
      return await callWeChatUpload("/cgi-bin/material/add_material", args.file_path, {
        type: "image",
      });

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function sendMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  sendMessage({ jsonrpc: "2.0", id, error: err });
}

async function handleRequest(req) {
  const { id, method, params } = req;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === "initialize") {
      sendResult(id, {
        protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
        capabilities: {
          tools: {},
        },
        serverInfo: SERVER_INFO,
      });
      return;
    }

    if (method === "ping") {
      sendResult(id, {});
      return;
    }

    if (method === "tools/list") {
      sendResult(id, { tools: TOOLS });
      return;
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await handleToolCall(toolName, toolArgs);
        sendResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
          isError: false,
        });
      } catch (toolErr) {
        sendResult(id, {
          content: [
            {
              type: "text",
              text: toolErr instanceof Error ? toolErr.message : String(toolErr),
            },
          ],
          isError: true,
        });
      }
      return;
    }

    sendError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    sendError(id, -32603, err instanceof Error ? err.message : String(err));
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch (err) {
    sendError(null, -32700, `Parse error: ${err.message}`);
    return;
  }
  handleRequest(req).catch((err) => {
    if (req?.id !== undefined) {
      sendError(req.id, -32603, err instanceof Error ? err.message : String(err));
    }
  });
});
