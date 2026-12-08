# 小菲桌宠
适用于 Windows x64 和 macOS 的独立桌宠，含侦探服、1883、偶像服和兔女郎四套形象。

## 下载
从 [GitHub 最新正式版](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/latest) 下载，在 **Assets** 中按操作系统和芯片选择下表中的文件。首次从旧版本手动切换时，先从托盘退出桌宠。

[夸克网盘](https://pan.quark.cn/s/b78cce3593f3) · [1440p 桌面实录（300%）](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/latest/download/Xiaofei-Desktop-Guide-1440p-300pct-zh-CN.mp4) · [中文字幕](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/latest/download/Xiaofei-Desktop-Guide-1440p-300pct-zh-CN.srt)

| 文件 | 使用方式 |
| --- | --- |
| `Xiaofei-Desktop-Setup-x64.exe` | 双击安装，完成后从开始菜单打开「小菲桌宠」。 |
| `Xiaofei-Desktop-Portable-x64.zip` | 完整解压，双击「小菲桌宠.exe」，保留同目录下的 runtime 文件夹。v1.1.1 支持再次双击唤回。 |
| `Xiaofei-Desktop-macOS-arm64.zip` | Apple 芯片（M 系列）。解压后把「小菲桌宠.app」拖入「应用程序」。 |
| `Xiaofei-Desktop-macOS-x64.zip` | Intel Mac。解压后把「小菲桌宠.app」拖入「应用程序」。 |

Mac 版使用临时签名，尚未经过 Apple 公证。遇到首次启动拦截时，可在尝试打开后前往「系统设置 → 隐私与安全性」查看打开选项。Mac 上的 AI 朗读请在语音设置中选择已运行的本机 GPT-SoVITS API v2。

Windows 便携版启动无反应时，请先完整解压，再打开「小菲桌宠.exe」。如果已经运行，可在托盘右键检查「显示桌宠」。

## 自动更新

1.1.0 起支持自动更新。1.0.0 用户需要先手动下载新版。默认在启动时和运行期间检查 GitHub 正式版，按系统和芯片下载并校验完整应用包。1.2.0 起，启动时发现并校验新版后直接进入新版，离线时启动本机版本。托盘菜单「软件更新」提供立即检查和开关。

## 操作
- 空闲时，小菲会自己换动作，也会更常展示原配布表情。在工作台的「表情」页选好表情后可勾选「待机时持续使用所选表情」。每套服装会记住各自的选择。打开碎碎念时，偶尔还会冒出台词气泡。
- 右键小菲可随机触发动作或语音。拖进工作台、松手，再右键工作台，可选动作、服装和尺寸。
- 拖动工作台边缘或四角可调整并记住窗口大小。切换到其他窗口后，工作台保留对话和草稿。
- 在工作台「名场面」中点台词播放原声。新增《一口气看完塔菲所有名场面》35 条，目前共 81 条。「小菲动作」里可点播四人副歌。
- 工作台使用 DeepSeek V4 Flash（`deepseek-v4-flash`）进行实用问答和识图。用同一密钥即可提文字或图片问题。可以选图、粘贴截图或拖入图片，每次最多 4 张，合计不超过 8 MiB。图片按聊天窗口保存，重启桌宠后也可以回到原窗口继续追问。
- 在对话页点击“＋ 新聊天”可为不同话题打开各自的窗口，再用下拉列表重开已有聊天。小菲会根据当前窗口的对话记忆回答。 点击「管理」，选择聊天后可修改名称并点「保存名称」。点「删除聊天…」并确认后，该聊天的记录、草稿、图片和记忆会一并清除。其他聊天仍保留。
- 对话页支持直接开关语音朗读。开启后，模型输出完整首句时便开始合成，音频就绪即可播放。后续句子按顺序朗读，文字随每句音频显示。关闭后跳过语音合成，文字会随模型生成逐步显示。
- 聊天时，在工作台的 AI 设置填入自己的 DeepSeek 密钥，再启用并保存。纯文字聊天只需配置 DeepSeek，在语音设置中关闭「朗读小菲的 AI 回复」并保存即可。Windows 和 macOS 应用包均附带小菲专用 GPT、SoVITS 权重及参考音频。Windows x64 打开“工作台 → 对话 → 语音设置”，点击“一键安装并启动”。桌宠优先复用已有环境，需要安装时再下载约 6.75 GB 的官方 GPT-SoVITS 整合包，支持断点续传。首次安装建议在用户数据所在磁盘预留 21 GB 空间，整合包解压后约占 12.55 GB。服务启动并成功合成试听后，会自动启用小菲的 AI 回复朗读。macOS 用户可连接已运行的本机 API v2，在语音设置中试听并开启朗读。配置方法和素材署名随包提供。

GPT-SoVITS 片尾入口：[花儿不哭的 B 站演示](https://www.bilibili.com/video/BV12g4y1m7Uw/) · [当前主仓库](https://github.com/bilibili/GPT-SoVITS) · [中文安装说明](https://github.com/bilibili/GPT-SoVITS/blob/main/docs/cn/README.md) · [视频简介所列原发布地址](https://github.com/RVC-Boss/GPT-SoVITS)。

## 维护与发布

每次修改桌宠后，把相应的产品源码和说明同步到本仓库。影响使用体验的改动同时递增 `desktop-version.json` 的版本，使用与源码提交对应的版本标签，发布 Windows 安装版、Windows 便携版和两个芯片架构的 macOS 版。启动更新使用 GitHub 的最新正式版。发布列表只保留最新正式版本，历史提交和版本标签继续保留。

仓库保存桌宠改造源码和打包工具。制作 Windows 发行包还需要已构建的桌宠运行目录、对应的服装与动作源素材、Python 3.11 或更高版本、Pillow、requests、.NET Framework 的 C# 编译器和 Unicode NSIS 3。应用所需的运行资源随正式版分发。

1. 在制作环境执行 `python release/sync_source.py <公开仓库检出目录>`，检查并提交源码、说明和本次增删的文件。把提交推送到 main，并将该提交标记为 `v主版本.次版本.修订号` 后推送标签。
2. 在制作环境完成桌宠测试后，执行 `python release/package.py --payload <桌宠目录> --output <发行目录> --makensis <编译器路径>`，核对版本并验证 Windows 成品。
3. 依次执行 `python release/github.py draft <标签> --notes <更新说明文件>`、`python release/github.py upload <标签> --output <发行目录>`、`python release/github.py guides <标签> --output <发行目录>`、`python release/github.py dispatch <标签> --output <发行目录>`。脚本通过本机 Git 凭据管理器或环境变量 `GH_TOKEN` 访问 GitHub。
4. 使用 `python release/github.py status <标签>` 查看两个原生 Mac 构建、签名验证、启动和更新交接测试结果。四个包齐备且测试通过后，执行 `python release/github.py publish <标签> --output <发行目录>`。脚本将草稿设为 Latest，核对公开更新接口、四个下载入口及 SHA-256。再次复查可运行 `python release/github.py verify <标签>`。

5. 最新版公开后，运行 `python release/prune.py <标签>` 查看待清理的历史发布和草稿。核对清单后添加 `--apply` 执行清理。教程与字幕应已随新版单独发布。对于只适用于历史版本的工具，可通过 `--archive <存档目录>` 指向已保存的原文件以供校验。清理完成后核对公开列表、含草稿的发布列表和下载入口。
