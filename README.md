# 小菲桌宠
适用于 Windows x64 和 macOS 的独立桌宠，含侦探服、1883、偶像服和兔女郎四套形象。

## 下载
[Windows 便携版 v1.1.1（重复双击唤回小菲）](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/download/v1.1.1/Xiaofei-Desktop-Portable-x64.zip)。从旧版切换时，先从托盘退出旧版。安装版和 macOS 用户可打开 [下载页](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/latest)，在 **Assets** 中按操作系统和芯片选择下表中的安装包。

[夸克网盘](https://pan.quark.cn/s/b78cce3593f3) · [1440p 桌面实录（300%）](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/download/v1.0.0/Xiaofei-Desktop-Guide-1440p-300pct-zh-CN.mp4) · [中文字幕](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/download/v1.0.0/Xiaofei-Desktop-Guide-1440p-300pct-zh-CN.srt)

| 文件 | 使用方式 |
| --- | --- |
| `Xiaofei-Desktop-Setup-x64.exe` | 双击安装，完成后从开始菜单打开「小菲桌宠」。 |
| `Xiaofei-Desktop-Portable-x64.zip` | 完整解压，双击「小菲桌宠.exe」，保留同目录下的 runtime 文件夹。v1.1.1 支持再次双击唤回。 |
| `Xiaofei-Desktop-macOS-arm64.zip` | Apple 芯片（M 系列）。解压后把「小菲桌宠.app」拖入「应用程序」。 |
| `Xiaofei-Desktop-macOS-x64.zip` | Intel Mac。解压后把「小菲桌宠.app」拖入「应用程序」。 |

Mac 版使用临时签名，尚未经过 Apple 公证。遇到首次启动拦截时，可在尝试打开后前往「系统设置 → 隐私与安全性」查看打开选项。Mac 上的 AI 朗读请在语音设置中选择已运行的本机 GPT-SoVITS API v2。

Windows 便携版启动无反应时，请先完整解压，再打开「小菲桌宠.exe」。如果已经运行，可在托盘右键检查「显示桌宠」。v1.1.0 的 Windows 启动器尚未签名，系统可能显示「未知发布者」。[下载便携版自检](https://github.com/BestTianqi/xiaofei-desktop-pet/releases/download/v1.1.0/Xiaofei-Portable-Check-v1.1.0.zip)，将其中的自检文件放到启动器旁边运行，可查看关键文件校验和近期崩溃记录。

## 自动更新

1.1.0 起支持自动更新。1.0.0 用户先手动下载一次新版。此后默认在启动后和运行期间定时检查 GitHub 正式版，自动下载、校验更新包，下次启动生效。托盘菜单「软件更新」提供立即检查和开关。安装包与演示视频分开下载。

## 操作
- 空闲时，小菲会自己换动作。打开碎碎念时，偶尔还会冒出台词气泡。
- 右键小菲可随机触发动作或语音。拖进工作台、松手，再右键工作台，可选动作、服装和尺寸。
- 在工作台「名场面」中点台词播放原声。「小菲动作」里可点播四人副歌。
- 聊天时，在工作台的 AI 设置填入自己的 DeepSeek 密钥，再启用并保存。纯文字聊天只需配置 DeepSeek，在语音设置中关闭「朗读小菲的 AI 回复」并保存即可。启用朗读则需要另行配置 GPT-SoVITS 服务与语音模型。配置方法和素材署名随包提供。

GPT-SoVITS 片尾入口：[花儿不哭的 B 站演示](https://www.bilibili.com/video/BV12g4y1m7Uw/) · [当前主仓库](https://github.com/bilibili/GPT-SoVITS) · [中文安装说明](https://github.com/bilibili/GPT-SoVITS/blob/main/docs/cn/README.md) · [视频简介所列原发布地址](https://github.com/RVC-Boss/GPT-SoVITS)。
