# Welkin · 玻璃档案与纸页

Welkin 是一款 Hexo 主题，**视觉设计参考《明日方舟》的档案与界面风格**：以玻璃档案展示文章，用纸页呈现正文，搭配安静的光照、细边框和档案切换动效。

An Arknights-inspired Hexo theme with interactive glass archives and paper reading pages.

[☕ 请作者喝咖啡](SUPPORT.md)

本项目是独立的社区主题。部分动效公式参考并改编自 RhineLabUI，已保留其 MIT 版权声明。主题包不包含游戏立绘、标志、音频或字体。

## 特性

- Three.js 玻璃档案首页，支持滚轮、触摸滑动与按钮切换。
- 文章正文静态生成，可直接打开，关闭 JavaScript 仍可阅读。
- 分类、标签、归档、分页、搜索、目录与深色阅读。
- 自动整理已发布文章的索引；本地封面直接使用，远程 HTTPS 封面在构建时准备受大小限制的 WebP 副本。
- 文章页和归档页不加载 WebGL；遵循系统减少动态效果偏好。
- 支持部署到根目录或子目录，所有主题资源随包提供。

## 浏览与交互

玻璃档案保留封面的长宽比。光源固定在档案架旁。鼠标移动时，玻璃和镜头保持静止。稍作停留会浮现黄铜标记，侧排还会显示标题。翻选、抽出和放回时，反光随玻璃的角度和相邻档案的遮挡变化。拖动或滑动可预览相邻档案，松手时可继续翻选或回位。点选档案查看摘要，点展开的封面或「阅读全文」进入文章。

抽出途中可以按 `Esc` 或点击空白处放回。放回途中再点同一片玻璃或标题，档案会从当前位置重新展开。构建时准备的远程封面会预留画幅，慢网下图片渐显时标题和编号保持原位。

按方向键翻选，按 `Esc` 收回档案。按 `/` 在文章列表按标题、标签、分类或日期搜索，多个词以空格分隔。列表会记住当前标签页的筛选与位置，不将关键词写进网址。开启系统的「减少动态效果」可跳过场景过渡。

### 外观

首页、正文和归档默认跟随系统。可以在页顶的外观菜单选择「跟随系统」「浅色」或「深色」。窄屏时点页顶最右侧的圆形图标。文章作者旁的按钮可直接切换明暗，同时固定当前选择。

浏览器曾保存过手动选择时，会继续使用该设置。在页顶选回「跟随系统」即可恢复自动切换。设置保存在本机，能在同一站点的标签页之间同步。若浏览器限制存储，当前页仍可切换。关闭脚本后，阅读页的基础配色仍跟随系统。

## 安装

最低支持 Node.js **20.19.0**。新站推荐使用 Node.js 24 或 26 LTS。本主题已用 Hexo 8.1.2 验证。

在现有 Hexo 站点根目录执行：

```sh
git clone https://github.com/ZenithSeraph/hexo-theme-welkin.git themes/welkin
npm install hexo-renderer-ejs hexo-generator-index hexo-generator-archive hexo-generator-category hexo-generator-tag
npm ci --prefix themes/welkin --omit=dev
```

也可以从仓库的 **Code → Download ZIP** 下载源码，将顶层文件夹解压并改名为 `themes/welkin`，再执行上面的两个 npm 命令。站点还需要可渲染 Markdown 的插件，例如 `hexo-renderer-marked`。

更新主题后，保留随源码提供的 `package-lock.json`，重新执行 `npm ci --prefix themes/welkin --omit=dev`。该命令只重装主题目录里的依赖。请保留可选依赖，sharp 和 esbuild 需要其中的平台组件。

主题使用 `hexo-front-matter` 5 读取标签顺序，文章日期和永久链接仍交给 Hexo 处理。独立安装会把解析器固定引用的 `yaml` 2.7.1 更新到 2.9.1。若自行把主题并入站点的依赖树，npm 只读取根项目的 `overrides`。请将主题 `package.json` 中的 `overrides.hexo-front-matter` 合并到站点根配置的同一位置，保留 Hexo 自己声明的解析器版本。

在**站点根目录**的 `_config.yml` 设置自己的信息：

```yaml
theme: welkin
title: My Site
subtitle: ''
author: Your Name
language: zh-CN
url: https://example.com
root: /
archive_dir: archives
category_dir: categories
tag_dir: tags
```

若部署到子目录，请将 `url` 和 `root` 设置为对应路径，例如 `https://example.com/blog` 与 `/blog/`。站点原有文章链接规则可继续使用。

### 日期与永久链接

使用含年月日的链接时，请让本地和 CI 构建进程的 `TZ` 与站点 `_config.yml` 中的 `timezone` 一致，例如都设为 `Asia/Hong_Kong`。Hexo 8.1.2 会按站点时区解析未标时区的日期，再按构建机时区生成日期路径。两者不同，午夜附近的文章可能落到相邻日期。已有站点更换构建环境前，请先对照旧链接。

## 分类与标签索引

分别创建 `source/categories/index.md` 和 `source/tags/index.md`：

```yaml
---
title: 分类
type: categories
layout: page
---
```

```yaml
---
title: 标签
type: tags
layout: page
---
```

## 文章配置

普通 Hexo 文章即可使用。以下为可选的 front matter 字段示例：

```yaml
title: Example
date: 2026-01-01 12:00:00
categories:
  - Notes
tags:
  - Travel
  - Photos
cover: /images/cover.webp
description: A short description.
toc: true
```

`cover` 可使用本地图片或 HTTPS 地址；`mp3` 可指定文章页的音频地址；`toc: false` 可关闭单篇目录。主题目录的 `_config.yml` 可设置全局 `toc`。

远程封面会在构建时请求原地址，缓存位于**使用者站点**的 `.cache/welkin-covers/`。无封面或封面加载失败时，首页仍可显示和打开文章。正文图片继续使用文章中的原地址。

## 构建

在 Hexo 站点根目录运行：

```sh
npx hexo clean
npx hexo generate
npx hexo server
```

将生成的 `public/` 部署到静态托管平台即可。

构建时，主题使用 esbuild 将玻璃场景及其 Three.js 依赖合并、去除未使用代码并压缩为一个 `assets/welkin/glass-scene.js`。动画、材质和渲染质量设置保持不变；`source/` 中的可读源文件和第三方许可证保留。esbuild 随主题依赖安装，无需额外命令或在线脚本服务。

默认构建会给脚本、样式与纸纹 SVG 生成带内容指纹的路径，格式为 `assets/welkin/v/名称.散列值.扩展名`。部署时可以长期缓存这些文件，并保留旧地址供已打开的页面使用。HTML 和文章索引 `assets/welkin/posts.js` 应及时更新。主题不会更改站点的服务器或 CDN 配置。

排查构建问题时，可以在站点 `_config.yml` 中关闭打包。

```yaml
theme_config:
  optimize_assets: false
```

此时使用原始模块加载方式。默认启用优化时，依赖缺失或打包失败会中止构建，修复依赖后重新运行 `hexo generate` 即可。

## 开发与验证

在主题仓库根目录执行 `npm ci`，再运行 `npm test`。GitHub Actions 在主分支推送和拉取请求时使用 Node.js 20.19.0、22、24 和 26 运行测试，并在 Node.js 24 下检查打包清单和已知漏洞。

测试只在 `work/tmp/` 构建虚构站点。用相反的标签顺序、跨年午夜前后的文章和不同构建时区，核对文章页、索引、归档、时间戳和永久链接。其他用例覆盖空站、根路径和子目录、分页、草稿排除、资源指纹、触摸与滚轮、动效衔接、档案排版、历史返回、系统外观、打包体积、许可证和原始模块回退。

主题脚本、样式和 WebGL 资源位于 `source/assets/welkin/`，模板位于 `layout/`。该仓库仅提供主题及文档，不包含作者的网站文章、图片、站点配置、部署凭据或原站点的 Git 历史。

## 请作者喝咖啡

如果 Welkin 正好合你心意，可以请我喝杯咖啡。谢谢你的喜欢，也谢谢你愿意支持我继续打磨它。

<img src="alipay-qr.png" alt="支付宝收款二维码" width="240" height="240">

用支付宝扫一扫，或保存图片后从相册识别。金额随意，完全自愿。

[打开打赏页面](SUPPORT.md)

## 版权

Copyright (c) 2026 ZenithSeraph. 本主题代码使用 [MIT 许可证](LICENSE)。使用和分发时请保留许可证及相关版权声明。

第三方代码归属与《明日方舟》设计参考说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
